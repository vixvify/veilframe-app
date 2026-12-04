import hashlib
import shutil
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

from app.redaction.schemas import Kind
from app.settings import DEFAULT_OBJECT_MODEL, MODEL_ENV, Settings


@dataclass(frozen=True)
class ModelAsset:
    filename: str
    url: str
    digest: str


MODEL_NAMES: dict[Kind, str] = {"face": "Face", "plate": "License plate", "object": "Object"}
DESKTOP_MODELS: dict[Kind, ModelAsset] = {
    "face": ModelAsset(
        "yolov8n-face.pt",
        "https://github.com/akanametov/yolo-face/releases/download/1.0.0/yolov8n-face.pt",
        "d545bf1add5aa736a4febac4f4f9245a6d596cd0fe70d5d57989fe0cb9e626ca",
    ),
    "plate": ModelAsset(
        "yolov8n-plate.pt",
        "https://huggingface.co/Koushim/yolov8-license-plate-detection/resolve/83c98fb/best.pt",
        "2d95861825bb4184404344c9cf809f40fd31dba785fe54e8ba5b9a3583789822",
    ),
    "object": ModelAsset(
        DEFAULT_OBJECT_MODEL,
        "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt",
        "0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1",
    ),
}

DOWNLOAD_TIMEOUT_SECONDS = 20
ModelSource = Path | ModelAsset | str


def configured_models(kinds: frozenset[Kind], settings: Settings) -> tuple[dict[Kind, ModelSource], dict[Kind, str]]:
    models: dict[Kind, ModelSource] = {}
    unavailable: dict[Kind, str] = {}
    for kind, variable in MODEL_ENV.items():
        if kind not in kinds:
            continue
        override = settings.model_overrides.get(kind)
        if settings.desktop and override is None:
            models[kind] = DESKTOP_MODELS[kind]
            continue

        default = DEFAULT_OBJECT_MODEL if kind == "object" else ""
        source = default if override is None else override
        if kind == "object" and source == DEFAULT_OBJECT_MODEL:
            models[kind] = source
        elif source and (path := Path(source)).is_file():
            models[kind] = path
        else:
            unavailable[kind] = f"{MODEL_NAMES[kind]} model is unavailable. Check {variable}."
    return models, unavailable


def matches_digest(path: Path, digest: str) -> bool:
    if not path.is_file():
        return False
    checksum = hashlib.sha256()
    with path.open("rb") as data:
        for chunk in iter(lambda: data.read(1024**2), b""):
            checksum.update(chunk)
    return checksum.hexdigest() == digest


def download_asset(asset: ModelAsset, cache: Path) -> Path:
    destination = cache / asset.filename
    if matches_digest(destination, asset.digest):
        return destination

    pending = None
    try:
        with NamedTemporaryFile(dir=cache, suffix=".download", delete=False) as temp:
            pending = Path(temp.name)
            with urlopen(asset.url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
                shutil.copyfileobj(response, temp)

        if not matches_digest(pending, asset.digest):
            raise OSError("The downloaded model failed its SHA-256 check.")
        pending.replace(destination)
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)
    return destination


def model_path(source: ModelSource, cache: Path) -> str:
    if isinstance(source, Path):
        return str(source)
    cache.mkdir(parents=True, exist_ok=True)
    if isinstance(source, ModelAsset):
        return str(download_asset(source, cache))

    from ultralytics.utils.downloads import attempt_download_asset

    return str(attempt_download_asset(cache / source))
