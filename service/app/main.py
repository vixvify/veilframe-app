from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.api.redaction import router as redaction_router
from app.redaction.jobs import Jobs
from app.settings import Settings


@asynccontextmanager
async def lifespan(app: FastAPI):
    with TemporaryDirectory(prefix="veilframe-") as folder:
        jobs = Jobs(Path(folder), app.state.settings)
        app.state.jobs = jobs
        try:
            yield
        finally:
            jobs.executor.shutdown(wait=True)


app = FastAPI(title="Veilframe API", version="0.1.0", lifespan=lifespan)
app.state.settings = Settings.from_env()
app.add_middleware(
    CORSMiddleware,
    allow_origins=app.state.settings.cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.include_router(health_router, prefix="/api")
app.include_router(redaction_router, prefix="/api")
