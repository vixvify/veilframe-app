import logging
import subprocess
from fractions import Fraction
from math import ceil, floor
from pathlib import Path

import av
from imageio_ffmpeg import get_ffmpeg_exe
from PIL import Image, ImageFilter

from app.redaction.jobs import Job, ProcessingError, Progress
from app.redaction.schemas import Region

log = logging.getLogger(__name__)
DEFAULT_FRAME_RATE = 30
PREPARED_PROGRESS = 8
RENDER_PROGRESS_RANGE = 84
VIDEO_CODEC = "libx264"
PIXEL_FORMAT = "yuv420p"
ENCODING_PRESET = "fast"
ENCODING_CRF = "18"
BLUR_RADIUS_DIVISOR = 2000


def ffmpeg(arguments: list[str], failure_message: str) -> None:
    try:
        subprocess.run(
            [get_ffmpeg_exe(), "-nostdin", "-hide_banner", "-v", "error", "-y", *arguments],
            check=True, capture_output=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.CalledProcessError as error:
        log.error("FFmpeg failed: %s", error.stderr.decode(errors="replace")[-2500:])
        raise ProcessingError(failure_message) from error


def prepare_video(job: Job) -> Path:
    """Normalize rotation, aspect ratio, and frame timing for both detection and export."""
    prepared = job.folder / "prepared.mp4"
    if prepared.is_file():
        return prepared

    pending = job.folder / "prepare.tmp.mp4"
    try:
        ffmpeg([
            "-protocol_whitelist", "file",
            "-format_whitelist", "mov,matroska,webm",
            "-i", str(job.source),
            "-map", "0:v:0", "-map", "0:a:0?",
            "-map_metadata", "-1",
            "-vf", "scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1",
            "-fps_mode", "cfr", "-pix_fmt", PIXEL_FORMAT,
            "-c:v", VIDEO_CODEC, "-preset", ENCODING_PRESET, "-crf", ENCODING_CRF,
            "-c:a", "aac", "-b:a", "160k",
            str(pending),
        ], "This video could not be decoded. Try a playable MP4, MOV, or WebM file.")
        with av.open(str(pending)) as video:
            if not video.streams.video or not video.streams.video[0].frames:
                raise ProcessingError("The uploaded video has no video frames.")
        pending.replace(prepared)
    finally:
        pending.unlink(missing_ok=True)
    return prepared


def blur_frame(frame: av.VideoFrame, regions: list[Region], seconds: float) -> av.VideoFrame:
    active = [region for region in regions if region.start <= seconds <= region.end]
    if not active:
        return frame

    image = Image.fromarray(frame.to_ndarray(format="rgb24"))
    for region in active:
        box = region.blur_box_at(seconds)
        bounds = (
            max(0, floor(box.x * image.width)),
            max(0, floor(box.y * image.height)),
            min(image.width, ceil((box.x + box.width) * image.width)),
            min(image.height, ceil((box.y + box.height) * image.height)),
        )
        radius = max(0.1, region.strength * image.width / BLUR_RADIUS_DIVISOR)
        image.paste(image.crop(bounds).filter(ImageFilter.GaussianBlur(radius)), bounds)
    return av.VideoFrame.from_image(image)


def export_video(job: Job, regions: list[Region], progress: Progress) -> None:
    prepared = prepare_video(job)
    rendered = job.folder / "render.tmp.mp4"
    pending = job.folder / "output.tmp.mp4"
    progress(PREPARED_PROGRESS)

    try:
        with av.open(str(prepared)) as source, av.open(str(rendered), "w") as output:
            source_stream = source.streams.video[0]
            rate = source_stream.average_rate or Fraction(DEFAULT_FRAME_RATE)
            time_base = Fraction(1, 1) / rate
            frame_count = source_stream.frames
            duration = float(frame_count * time_base)
            if all(region.start >= duration for region in regions):
                raise ProcessingError("The selected regions start after the end of the video.")
            video = output.add_stream(VIDEO_CODEC, rate=rate)
            video.width = source_stream.width
            video.height = source_stream.height
            video.pix_fmt = PIXEL_FORMAT
            video.codec_context.time_base = time_base
            video.options = {"crf": ENCODING_CRF, "preset": ENCODING_PRESET}

            for index, frame in enumerate(source.decode(source_stream)):
                seconds = float(index * time_base)
                redacted = blur_frame(frame, regions, seconds)
                redacted.pts = index
                redacted.time_base = time_base
                output.mux(video.encode(redacted))
                progress(PREPARED_PROGRESS + int(RENDER_PROGRESS_RANGE * (index + 1) / frame_count))

            output.mux(video.encode())

        ffmpeg([
            "-i", str(rendered), "-i", str(prepared),
            "-map", "0:v:0", "-map", "1:a:0?",
            "-c", "copy", "-movflags", "+faststart", str(pending),
        ], "The edited video could not be packaged for download.")
        pending.replace(job.output)
    finally:
        rendered.unlink(missing_ok=True)
        pending.unlink(missing_ok=True)

