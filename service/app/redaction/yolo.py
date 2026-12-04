from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Callable

import av

from app.redaction.jobs import DetectionResult, Job, ProcessingError, Progress
from app.redaction.models import MODEL_NAMES, configured_models, model_path
from app.redaction.pipeline import DEFAULT_FRAME_RATE, PREPARED_PROGRESS, prepare_video
from app.redaction.schemas import DEFAULT_BLUR_STRENGTH, Box, Keyframe, Kind, Region
from app.settings import Settings

if TYPE_CHECKING:
    from ultralytics import YOLO

DETECTION_PROGRESS_RANGE = 90
DETECTION_BOX_PADDING = 0.08
TRACKER_CONFIG = "bytetrack.yaml"
MIN_TRACK_GAP_SECONDS = 0.45
TRACK_GAP_SAMPLES = 2.5


@dataclass
class Track:
    label: str
    segments: list[list[Keyframe]] = field(default_factory=list)

    def append(self, frame: Keyframe, gap: float) -> None:
        if not self.segments or frame.time - self.segments[-1][-1].time > gap:
            self.segments.append([frame])
        elif frame.time == self.segments[-1][-1].time:
            self.segments[-1][-1] = frame
        else:
            self.segments[-1].append(frame)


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


def track_video(
    model: YOLO, video_path: Path, kind: Kind, settings: Settings, progress: Callable[[float], None],
) -> list[Region]:
    tracks: dict[int, Track] = {}
    with av.open(str(video_path)) as video:
        stream = video.streams.video[0]
        rate = float(stream.average_rate or DEFAULT_FRAME_RATE)
        stride = max(1, round(rate / settings.detection_fps))
        interval = stride / rate
        duration = stream.frames / rate
        track_gap = max(MIN_TRACK_GAP_SECONDS, interval * TRACK_GAP_SAMPLES)

        for index, frame in enumerate(video.decode(stream)):
            if index % stride:
                continue
            seconds = index / rate
            result = model.track(
                frame.to_ndarray(format="bgr24"), persist=True,
                tracker=TRACKER_CONFIG, device=settings.yolo_device, verbose=False,
            )[0]
            progress((index + 1) / stream.frames)
            boxes = result.boxes
            if boxes is None or boxes.id is None:
                continue
            for track_id, class_id, coordinates in zip(
                boxes.id.int().tolist(), boxes.cls.int().tolist(), boxes.xyxyn.tolist()
            ):
                box = padded_box(*coordinates)
                if box is None:
                    continue
                label = str(result.names[class_id]).capitalize() if kind == "object" else MODEL_NAMES[kind]
                track = tracks.get(track_id)
                if track is None:
                    track = tracks[track_id] = Track(label)
                track.label = label
                track.append(Keyframe(time=seconds, box=box), track_gap)

    candidates: list[Region] = []
    counts: dict[str, int] = defaultdict(int)
    for track in tracks.values():
        for frames in track.segments:
            counts[track.label] += 1
            candidates.append(Region(
                id=f"detected-{kind}-{len(candidates) + 1}",
                name=f"{track.label} {counts[track.label]}",
                kind=kind,
                enabled=False,
                strength=DEFAULT_BLUR_STRENGTH,
                start=frames[0].time,
                end=min(duration, frames[-1].time + interval),
                keyframes=frames,
            ))
    return candidates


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
    candidates: list[Region] = []
    for model_index, (kind, source) in enumerate(configs.items()):
        subject = MODEL_NAMES[kind].lower()
        try:
            path = model_path(source, settings.model_cache)
        except OSError:
            unavailable[kind] = f"Could not download the {subject} model. Check your connection and retry."
            continue
        try:
            model = YOLO(path, task="detect")
        except Exception as error:
            raise ProcessingError(f"Could not load the {subject} model weights.") from error

        def report_model_progress(fraction: float) -> None:
            progress(PREPARED_PROGRESS + int(DETECTION_PROGRESS_RANGE * (model_index + fraction) / len(configs)))

        candidates.extend(track_video(model, prepared, kind, settings, report_model_progress))
    return DetectionResult(regions=candidates, unavailable_models=unavailable)


