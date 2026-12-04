import re
import shutil
from pathlib import PurePosixPath
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.redaction.jobs import DEFAULT_DOWNLOAD_NAME, Action, DetectionResult, Job, Jobs, Progress
from app.redaction.pipeline import export_video
from app.redaction.schemas import ActivePhase, DetectRequest, ExportRequest, JobReference, JobStatus
from app.redaction.yolo import detect_video

router = APIRouter(prefix="/redaction/jobs", tags=["redaction"])
BINARY_CONTENT_TYPE = "application/octet-stream"
JOB_EXPIRED = "This video job has expired or the service restarted."
UPLOAD_TOO_LARGE = "The video exceeds the upload limit."


def get_jobs(request: Request) -> Jobs:
    return request.app.state.jobs


JobStore = Annotated[Jobs, Depends(get_jobs)]


@router.post(
    "",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {BINARY_CONTENT_TYPE: {"schema": {"type": "string", "format": "binary"}}},
        },
    },
)
async def upload_video(request: Request, jobs: JobStore) -> JobReference:
    if request.headers.get("content-type") != BINARY_CONTENT_TYPE:
        raise HTTPException(415, "Send the video as application/octet-stream.")
    limit = jobs.settings.max_upload_bytes
    length = request.headers.get("content-length")
    if length and (not length.isdecimal() or int(length) > limit):
        raise HTTPException(413, UPLOAD_TOO_LARGE)

    job = await run_in_threadpool(jobs.begin_upload)
    size = 0
    try:
        with job.source.open("wb") as video:
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, UPLOAD_TOO_LARGE)
                if chunk:
                    await run_in_threadpool(video.write, chunk)
        if not size:
            raise HTTPException(422, "The uploaded video is empty.")
        jobs.publish(job)
    except BaseException:
        await run_in_threadpool(shutil.rmtree, job.folder, True)
        raise
    return JobReference(id=job.id)


@router.get("/{job_id}")
def status(job_id: str, jobs: JobStore) -> JobStatus:
    job = jobs.snapshot(job_id)
    if job is None:
        raise HTTPException(404, JOB_EXPIRED)
    return job


def start_job(job_id: str, jobs: Jobs, phase: ActivePhase, action: Action) -> JobReference:
    try:
        started = jobs.start(job_id, phase, action)
    except KeyError as error:
        raise HTTPException(404, JOB_EXPIRED) from error
    if not started:
        raise HTTPException(409, "This video already has a processing task.")
    return JobReference(id=job_id)


@router.post("/{job_id}/detect", status_code=202)
def detect(job_id: str, jobs: JobStore, payload: DetectRequest | None = None) -> JobReference:
    kinds = frozenset((payload or DetectRequest()).kinds)

    def analyze(job: Job, progress: Progress) -> DetectionResult:
        return detect_video(job, progress, kinds, jobs.settings)

    return start_job(job_id, jobs, "detecting", analyze)


def export_filename(source_name: str | None) -> str:
    if not source_name:
        return DEFAULT_DOWNLOAD_NAME

    stem = PurePosixPath(source_name.replace("\\", "/")).stem
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", stem)
    suffix = "-blur.mp4"
    stem = stem.encode("utf-8", errors="replace")[:255 - len(suffix)].decode("utf-8", errors="ignore")
    return f"{stem if stem.strip(' .') else 'video'}{suffix}"


@router.post("/{job_id}/export", status_code=202)
def export(job_id: str, payload: ExportRequest, jobs: JobStore) -> JobReference:
    selected = [region for region in payload.regions if region.has_blur]
    if not selected:
        raise HTTPException(422, "Enable at least one region before exporting.")

    def render(job: Job, progress: Progress) -> str:
        export_video(job, selected, progress)
        return export_filename(payload.source_name)

    return start_job(job_id, jobs, "exporting", render)


@router.get("/{job_id}/download")
def download(job_id: str, jobs: JobStore) -> FileResponse:
    result = jobs.download(job_id)
    if result is None:
        raise HTTPException(404, "An export is not available for this video.")
    file, filename = result
    return FileResponse(file, media_type="video/mp4", filename=filename)
