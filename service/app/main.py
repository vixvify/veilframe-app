import os
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.api.redaction import router as redaction_router
from app.redaction.jobs import Jobs


@asynccontextmanager
async def lifespan(app: FastAPI):
    with TemporaryDirectory(prefix="veilframe-") as folder:
        jobs = Jobs(Path(folder))
        app.state.jobs = jobs
        try:
            yield
        finally:
            jobs.executor.shutdown(wait=True)


app = FastAPI(title="Veilframe API", version="0.1.0", lifespan=lifespan)
origins = os.getenv("VEILFRAME_CORS_ORIGINS", "http://tauri.localhost,tauri://localhost").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in origins if origin.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.include_router(health_router, prefix="/api")
app.include_router(redaction_router, prefix="/api")
