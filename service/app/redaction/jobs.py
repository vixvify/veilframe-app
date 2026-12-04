import logging
import shutil
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Callable
from uuid import uuid4

from app.redaction.schemas import ActivePhase, JobStatus, Kind, Phase, Region
from app.settings import Settings

log = logging.getLogger(__name__)
BUSY = {"detecting", "exporting"}
DEFAULT_DOWNLOAD_NAME = "veilframe-redacted.mp4"


class ProcessingError(RuntimeError):
    """A processing error that can be displayed in the editor."""


@dataclass
class DetectionResult:
    regions: list[Region] = field(default_factory=list)
    unavailable_models: dict[Kind, str] = field(default_factory=dict)


@dataclass
class Job:
    id: str
    folder: Path
    phase: Phase = "ready"
    progress: int = 0
    detection: DetectionResult = field(default_factory=DetectionResult)
    error: str | None = None
    download_name: str = DEFAULT_DOWNLOAD_NAME
    touched_at: float = field(default_factory=monotonic)

    @property
    def source(self) -> Path:
        return self.folder / "source"

    @property
    def output(self) -> Path:
        return self.folder / "veilframe.mp4"


Progress = Callable[[int], None]
Action = Callable[[Job, Progress], DetectionResult | str]


class Jobs:
    def __init__(self, root: Path, settings: Settings):
        self.root = root
        self.settings = settings
        self.lock = Lock()
        self.jobs: dict[str, Job] = {}
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="redaction")

    def begin_upload(self) -> Job:
        now = monotonic()
        with self.lock:
            expired = [
                self.jobs.pop(job_id)
                for job_id, job in list(self.jobs.items())
                if job.phase not in BUSY and now - job.touched_at > self.settings.job_ttl_seconds
            ]
        for job in expired:
            shutil.rmtree(job.folder, ignore_errors=True)
        job_id = uuid4().hex
        folder = self.root / job_id
        folder.mkdir()
        return Job(job_id, folder)

    def publish(self, job: Job) -> None:
        with self.lock:
            self.jobs[job.id] = job

    def snapshot(self, job_id: str) -> JobStatus | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None:
                return None
            job.touched_at = monotonic()
            return JobStatus(
                id=job.id, phase=job.phase, progress=job.progress,
                regions=job.detection.regions if job.phase == "review" else [],
                warnings=list(job.detection.unavailable_models.values()),
                unavailable_models=job.detection.unavailable_models,
                error=job.error,
            )

    def start(self, job_id: str, phase: ActivePhase, action: Action) -> bool:
        with self.lock:
            job = self.jobs[job_id]
            if job.phase in BUSY:
                return False
            job.phase = phase
            job.progress = 0
            job.error = None
            self.executor.submit(self._run, job, phase, action)
            return True

    def _run(self, job: Job, phase: ActivePhase, action: Action) -> None:
        def progress(value: int) -> None:
            with self.lock:
                job.progress = max(job.progress, min(value, 99))

        try:
            result = action(job, progress)
        except Exception as error:
            log.exception("Video job %s failed during %s", job.id, phase)
            with self.lock:
                job.phase = "failed"
                job.error = str(error) if isinstance(error, ProcessingError) else "Video processing failed."
                job.touched_at = monotonic()
            return
        with self.lock:
            if isinstance(result, DetectionResult):
                job.detection = result
            else:
                job.download_name = result
            job.phase = "review" if phase == "detecting" else "complete"
            job.progress = 100
            job.touched_at = monotonic()

    def download(self, job_id: str) -> tuple[Path, str] | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None or job.phase != "complete":
                return None
            job.touched_at = monotonic()
            return job.output, job.download_name
