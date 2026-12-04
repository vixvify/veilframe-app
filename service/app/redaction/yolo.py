from collections import defaultdict

import av

from app.redaction.jobs import DetectionResult, Job, ProcessingError, Progress
from app.redaction.models import MODEL_NAMES, configured_models, model_path
from app.redaction.pipeline import DEFAULT_FRAME_RATE, PREPARED_PROGRESS, prepare_video
from app.redaction.schemas import DEFAULT_BLUR_STRENGTH, Box, Keyframe, Kind, Region
from app.settings import Settings

DETECTION_PROGRESS_RANGE = 90
DETECTION_BOX_PADDING = 0.08
TRACKER_CONFIG = "bytetrack.yaml"
MIN_TRACK_GAP_SECONDS = 0.45
TRACK_GAP_SAMPLES = 2.5


def padded_box(x0: float, y0: float, x1: float, y1: float) -> Box | None:
    if x1 <= x0 or y1 <= y0:
        return None
    horizontal = (x1 - x0) * DETECTION_BOX_PADDING
    vertical = (y1 - y0) * DETECTION_BOX_PADDING
    left, top = max(0.0, x0 - horizontal), max(0.0, y0 - vertical)
    right, bottom = min(1.0, x1 + horizontal), min(1.0, y1 + vertical)
    if right <= left or bottom <= top:
        return None
    return Box(x=left, y=top, width=right - left, height=bottom - top)


def detect_video(job: Job, progress: Progress, kinds: frozenset[Kind], settings: Settings) -> DetectionResult:
    configs, unavailable = configured_models(kinds, settings)
    if not configs:
        return DetectionResult(unavailable_models=unavailable)

    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise ProcessingError("Install the service with the inference extra to use YOLO.") from error

    prepared = prepare_video(job)
    progress(PREPARED_PROGRESS)
    tracks: dict[tuple[Kind, int], list[list[Keyframe]]] = defaultdict(list)
    labels: dict[tuple[Kind, int], str] = {}

    for model_index, (kind, name) in enumerate(configs.items()):
        try:
            path = model_path(name, settings.model_cache)
        except OSError:
            unavailable[kind] = f"Could not download the {MODEL_NAMES[kind].lower()} model. Check your connection and retry."
            continue
        try:
            model = YOLO(path, task="detect")
        except Exception as error:
            raise ProcessingError(f"Could not load the {MODEL_NAMES[kind].lower()} model weights.") from error

        with av.open(str(prepared)) as video:
            stream = video.streams.video[0]
            rate = float(stream.average_rate or DEFAULT_FRAME_RATE)
            stride = max(1, round(rate / settings.detection_fps))
            interval = stride / rate
            track_gap = max(MIN_TRACK_GAP_SECONDS, interval * TRACK_GAP_SAMPLES)
            duration = stream.frames / rate
            for index, frame in enumerate(video.decode(stream)):
                if index % stride:
                    continue
                seconds = index / rate
                result = model.track(
                    frame.to_ndarray(format="bgr24"), persist=True,
                    tracker=TRACKER_CONFIG, device=settings.yolo_device, verbose=False,
                )[0]
                progress(PREPARED_PROGRESS + int(DETECTION_PROGRESS_RANGE * (model_index + (index + 1) / stream.frames) / len(configs)))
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
                    if not segments or seconds - segments[-1][-1].time > track_gap:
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
                strength=DEFAULT_BLUR_STRENGTH,
                start=frames[0].time,
                end=min(duration, frames[-1].time + interval),
                keyframes=frames,
            ))
    return DetectionResult(regions=candidates, unavailable_models=unavailable)

