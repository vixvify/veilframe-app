import os
from collections import defaultdict
from pathlib import Path
from tempfile import gettempdir

import av

from app.redaction.jobs import Job, ProcessingError, Progress
from app.redaction.pipeline import prepare_video
from app.redaction.schemas import Box, Keyframe, Kind, Region

DEFAULT_OBJECT_MODEL = "yolo11n.pt"
MODEL_NAMES: dict[Kind, str] = {"face": "Face", "plate": "License plate", "object": "Object"}


def configured_models() -> tuple[dict[Kind, str], list[str]]:
    models: dict[Kind, str] = {}
    warnings = []
    for kind, variable, default in (
        ("face", "VEILFRAME_FACE_MODEL", ""),
        ("plate", "VEILFRAME_PLATE_MODEL", ""),
        ("object", "VEILFRAME_OBJECT_MODEL", DEFAULT_OBJECT_MODEL),
    ):
        source = os.getenv(variable, default).strip()
        if not source or (source != DEFAULT_OBJECT_MODEL and not Path(source).is_file()):
            warnings.append(f"{MODEL_NAMES[kind]} model is unavailable. You can draw these regions manually.")
        else:
            models[kind] = source
    return models, warnings


def model_path(name: str) -> str:
    if name != DEFAULT_OBJECT_MODEL:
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


def detect_video(job: Job, progress: Progress) -> tuple[list[Region], list[str]]:
    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise ProcessingError("Install the service with the inference extra to use YOLO.") from error

    configs, warnings = configured_models()
    if not configs:
        raise ProcessingError("There are no configured YOLO models.")
    prepared = prepare_video(job)
    progress(8)
    device = os.getenv("VEILFRAME_YOLO_DEVICE", "cpu")
    detection_fps = float(os.getenv("VEILFRAME_DETECTION_FPS", "8"))
    if detection_fps <= 0:
        raise ProcessingError("VEILFRAME_DETECTION_FPS must be positive.")
    tracks: dict[tuple[Kind, int], list[list[Keyframe]]] = defaultdict(list)
    labels: dict[tuple[Kind, int], str] = {}

    for model_index, (kind, name) in enumerate(configs.items()):
        try:
            model = YOLO(model_path(name), task="detect")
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
    counts: dict[str, int] = defaultdict(int)
    for key, segments in tracks.items():
        kind, _ = key
        label = labels[key]
        for frames in segments:
            counts[label] += 1
            candidates.append(Region(
                id=f"detected-{len(candidates) + 1}",
                name=f"{label} {counts[label]}",
                kind=kind,
                enabled=False,
                strength=60,
                start=frames[0].time,
                end=min(duration, frames[-1].time + interval),
                keyframes=frames,
            ))
    return candidates, warnings

