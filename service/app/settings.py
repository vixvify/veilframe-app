import os
from pathlib import Path
from tempfile import gettempdir

from pydantic import BaseModel, Field

from app.redaction.schemas import Kind

DEFAULT_OBJECT_MODEL = "yolo11n.pt"
MODEL_ENV: dict[Kind, str] = {
    "face": "VEILFRAME_FACE_MODEL",
    "plate": "VEILFRAME_PLATE_MODEL",
    "object": "VEILFRAME_OBJECT_MODEL",
}
BYTES_PER_MIB = 1024**2


class Settings(BaseModel):
    cors_origins: tuple[str, ...] = ("http://tauri.localhost", "tauri://localhost")
    max_upload_mb: int = Field(default=512, gt=0)
    job_ttl_seconds: int = Field(default=7200, gt=0)
    detection_fps: float = Field(default=8, gt=0, allow_inf_nan=False)
    yolo_device: str = Field(default="cpu", min_length=1)
    model_cache: Path = Field(default_factory=lambda: Path(gettempdir()) / "veilframe-models")
    model_overrides: dict[Kind, str] = Field(default_factory=dict)
    desktop: bool = False

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * BYTES_PER_MIB

    @classmethod
    def from_env(cls) -> "Settings":
        values = {}
        for field, variable in (
            ("max_upload_mb", "VEILFRAME_MAX_UPLOAD_MB"),
            ("job_ttl_seconds", "VEILFRAME_JOB_TTL_SECONDS"),
            ("detection_fps", "VEILFRAME_DETECTION_FPS"),
            ("yolo_device", "VEILFRAME_YOLO_DEVICE"),
            ("model_cache", "VEILFRAME_MODEL_CACHE"),
            ("desktop", "VEILFRAME_DESKTOP"),
        ):
            if variable in os.environ:
                values[field] = os.environ[variable].strip()
        if "VEILFRAME_CORS_ORIGINS" in os.environ:
            origins = os.environ["VEILFRAME_CORS_ORIGINS"].split(",")
            values["cors_origins"] = [origin.strip() for origin in origins if origin.strip()]
        values["model_overrides"] = {
            kind: os.environ[variable].strip()
            for kind, variable in MODEL_ENV.items()
            if variable in os.environ
        }
        return cls.model_validate(values)
