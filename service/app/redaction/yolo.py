import hashlib
import os
from collections import defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile, gettempdir
from urllib.request import urlopen

import av

from app.redaction.jobs import DetectionResult, Job, ProcessingError, Progress
from app.redaction.pipeline import prepare_video
from app.redaction.schemas import Box, Keyframe, Kind, Region

DEFAULT_OBJECT_MODEL = "yolo11n.pt"
MODEL_NAMES: dict[Kind, str] = {"face": "Face", "plate": "License plate", "object": "Object"}
DESKTOP_MODELS: dict[Kind, tuple[str, str, str]] = {
    "face": (
        "yolov8n-face.pt",
        "https://github.com/akanametov/yolo-face/releases/download/1.0.0/yolov8n-face.pt",
        "d545bf1add5aa736a4febac4f4f9245a6d596cd0fe70d5d57989fe0cb9e626ca",
    ),
    "plate": (
        "yolov8n-plate.pt",
        "https://huggingface.co/Koushim/yolov8-license-plate-detection/resolve/83c98fb/best.pt",
        "2d95861825bb4184404344c9cf809f40fd31dba785fe54e8ba5b9a3583789822",
    ),
    "object": (
        DEFAULT_OBJECT_MODEL,
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt",
        "0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1",
    ),
}
DESKTOP_DEFAULT = "desktop-default"


def matches_digest(path: Path, digest: str) -> bool:
    if not path.is_file():
        return False
    sha256 = hashlib.sha256()
    with path.open("rb") as data:
        for chunk in iter(lambda: data.read(1 << 20), b""):
            sha256.update(chunk)
    return sha256.hexdigest() == digest


def desktop_model(kind: Kind) -> str:
    filename, url, digest = DESKTOP_MODELS[kind]
    cache = Path(os.environ["VEILFRAME_MODEL_CACHE"])
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / filename
    if matches_digest(path, digest):
        return str(path)

    with NamedTemporaryFile(dir=cache, suffix=".download", delete=False) as temp:
        temp_path = Path(temp.name)
        try:
            with temp, urlopen(url, timeout=20) as source:
                for chunk in iter(lambda: source.read(1 << 20), b""):
                    temp.write(chunk)
            if not matches_digest(temp_path, digest):
                raise OSError("The downloaded model failed its SHA-256 check.")
            temp_path.replace(path)
        finally:
            temp_path.unlink(missing_ok=True)
    return str(path)


def configured_models(kinds: frozenset[Kind]) -> tuple[dict[Kind, str], dict[Kind, str]]:
    models: dict[Kind, str] = {}
    unavailable: dict[Kind, str] = {}
    settings: dict[Kind, tuple[str, str]] = {
        "face": ("VEILFRAME_FACE_MODEL", ""),
        "plate": ("VEILFRAME_PLATE_MODEL", ""),
        "object": ("VEILFRAME_OBJECT_MODEL", DEFAULT_OBJECT_MODEL),
    }
    for kind, (variable, default) in settings.items():
        if kind not in kinds:
            continue
        if os.getenv("VEILFRAME_DESKTOP") == "1" and variable not in os.environ:
            models[kind] = DESKTOP_DEFAULT
            continue
        source = os.getenv(variable, default).strip()
        is_default_object = kind == "object" and source == DEFAULT_OBJECT_MODEL
        if not source or (not is_default_object and not Path(source).is_file()):
            unavailable[kind] = f"{MODEL_NAMES[kind]} model is unavailable. Check {variable}."
        else:
            models[kind] = source
    return models, unavailable


def model_path(kind: Kind, name: str) -> str:
    if kind != "object" or name != DEFAULT_OBJECT_MODEL:
        return name
    cache = Path(os.getenv("VEILFRAME_MODEL_CACHE", str(Path(gettempdir()) / "veilframe-models")))
    cache.mkdir(parents=True, exist_ok=True)
    from ultralytics.utils.downloads import attempt_download_asset

    return str(attempt_download_asset(cache / name))


def padded_box(x0: float, y0: float, x1: float, y1: float) -> Box | None:
    if x1 <= x0 or y1 <= y0:
        return None
    horizontal = (x1 - x0) * 0.08
    vertical = (y1 - y0) * 0.08
    left, top = max(0.0, x0 - horizontal), max(0.0, y0 - vertical)
    right, bottom = min(1.0, x1 + horizontal), min(1.0, y1 + vertical)
    if right <= left or bottom <= top:
        return None
    return Box(x=left, y=top, width=right - left, height=bottom - top)


def detect_video(job: Job, progress: Progress, kinds: frozenset[Kind]) -> DetectionResult:
    configs, unavailable = configured_models(kinds)
    if not configs:
        return DetectionResult(unavailable_models=unavailable)

    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise ProcessingError("Install the service with the inference extra to use YOLO.") from error

    prepared = prepare_video(job)
    progress(8)
    device = os.getenv("VEILFRAME_YOLO_DEVICE", "cpu")
    detection_fps = float(os.getenv("VEILFRAME_DETECTION_FPS", "8"))
    if detection_fps <= 0:
        raise ProcessingError("VEILFRAME_DETECTION_FPS must be positive.")
    tracks: dict[tuple[Kind, int], list[list[Keyframe]]] = defaultdict(list)
    labels: dict[tuple[Kind, int], str] = {}

    for model_index, (kind, name) in enumerate(configs.items()):
        if name == DESKTOP_DEFAULT:
            try:
                name = desktop_model(kind)
            except OSError:
                unavailable[kind] = f"Could not download the {MODEL_NAMES[kind].lower()} model. Check your connection and retry."
                continue
        try:
            model = YOLO(model_path(kind, name), task="detect")
        except Exception as error:
            raise ProcessingError(f"Could not load the {MODEL_NAMES[kind].lower()} model weights.") from error

        with av.open(str(prepared)) as video:
            stream = video.streams.video[0]
            rate = float(stream.average_rate or 30)
            stride = max(1, round(rate / detection_fps))
            interval = stride / rate
            duration = stream.frames / rate
            for index, frame in enumerate(video.decode(stream)):
                if index % stride:
                    continue
                seconds = index / rate
                result = model.track(
                    frame.to_ndarray(format="bgr24"), persist=True,
                    tracker="bytetrack.yaml", device=device, verbose=False,
                )[0]
                progress(8 + int(90 * (model_index + (index + 1) / stream.frames) / len(configs)))
                boxes = result.boxes
                if boxes is None or boxes.id is None:
                    continue
                for track_id, class_id, coordinates in zip(
                    boxes.id.int().tolist(), boxes.cls.int().tolist(), boxes.xyxyn.tolist()
                ):
                    box = padded_box(*coordinates)
                    if box is None:
                        continue
                    key = kind, track_id
                    segments = tracks[key]
                    if not segments or seconds - segments[-1][-1].time > max(0.45, interval * 2.5):
                        segments.append([])
                    segments[-1].append(Keyframe(time=seconds, box=box))
                    labels[key] = MODEL_NAMES[kind] if kind != "object" else str(result.names[class_id]).capitalize()

    candidates: list[Region] = []
    counts: dict[tuple[Kind, str], int] = defaultdict(int)
    kind_counts: dict[Kind, int] = defaultdict(int)
    for key, segments in tracks.items():
        kind, _ = key
        label = labels[key]
        for frames in segments:
            counts[kind, label] += 1
            kind_counts[kind] += 1
            candidates.append(Region(
                id=f"detected-{kind}-{kind_counts[kind]}",
                name=f"{label} {counts[kind, label]}",
                kind=kind,
                enabled=False,
                strength=60,
                start=frames[0].time,
                end=min(duration, frames[-1].time + interval),
                keyframes=frames,
            ))
    return DetectionResult(regions=candidates, unavailable_models=unavailable)

