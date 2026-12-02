import logging
import shutil
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Callable, Literal
from uuid import uuid4

from app.redaction.schemas import Region

log = logging.getLogger(__name__)
Phase = Literal["ready", "detecting", "review", "exporting", "complete", "failed"]
BUSY = {"detecting", "exporting"}
TTL = 2 * 60 * 60


class ProcessingError(RuntimeError):
    """A processing error that can be displayed in the editor."""


@dataclass
class Job:
    id: str
    folder: Path
    phase: Phase = "ready"
    progress: int = 0
    regions: list[Region] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    error: str | None = None
    touched_at: float = field(default_factory=monotonic)

    @property
    def source(self) -> Path:
        return self.folder / "source"

    @property
    def output(self) -> Path:
        return self.folder / "veilframe.mp4"


Progress = Callable[[int], None]
Action = Callable[[Job, Progress], tuple[list[Region], list[str]] | None]


class Jobs:
    def __init__(self, root: Path):
        self.root = root
        self.lock = Lock()
        self.jobs: dict[str, Job] = {}
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="redaction")

    def begin_upload(self) -> Job:
        now = monotonic()
        with self.lock:
            expired = [
                self.jobs.pop(job_id)
                for job_id, job in list(self.jobs.items())
                if job.phase not in BUSY and now - job.touched_at > TTL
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

    def snapshot(self, job_id: str) -> dict | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None:
                return None
            job.touched_at = monotonic()
            return {
                "id": job.id, "phase": job.phase, "progress": job.progress,
                "regions": job.regions if job.phase == "review" else [],
                "warnings": job.warnings, "error": job.error,
            }

    def start(self, job_id: str, phase: Literal["detecting", "exporting"], action: Action) -> bool:
        with self.lock:
            job = self.jobs[job_id]
            if job.phase in BUSY:
                return False
            job.phase = phase
            job.progress = 0
            job.error = None
            self.executor.submit(self._run, job, phase, action)
            return True

    def _run(self, job: Job, phase: str, action: Action) -> None:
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
            if result is not None:
                job.regions, job.warnings = result
            job.phase = "review" if phase == "detecting" else "complete"
            job.progress = 100
            job.touched_at = monotonic()

    def download(self, job_id: str) -> Path | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None or job.phase != "complete":
                return None
            job.touched_at = monotonic()
            return job.output
