from bisect import bisect_right
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

Kind = Literal["face", "plate", "object"]
Phase = Literal["ready", "detecting", "review", "exporting", "complete", "failed"]
ActivePhase = Literal["detecting", "exporting"]
DEFAULT_BLUR_STRENGTH = 60
Unit = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Seconds = Annotated[float, Field(ge=0, allow_inf_nan=False)]
Scale = Annotated[float, Field(ge=25, le=300, allow_inf_nan=False)]


class Box(BaseModel):
    x: Unit
    y: Unit
    width: Annotated[Unit, Field(gt=0)]
    height: Annotated[Unit, Field(gt=0)]

    @model_validator(mode="after")
    def inside_video(self) -> "Box":
        if self.x + self.width > 1.000001 or self.y + self.height > 1.000001:
            raise ValueError("Region must fit within the video.")
        return self

    def scaled(self, width: float, height: float) -> "Box":
        if width == height == 100:
            return self

        pad_x = self.width * (width - 100) / 200
        pad_y = self.height * (height - 100) / 200
        x = max(0.0, self.x - pad_x)
        y = max(0.0, self.y - pad_y)
        return Box.model_construct(
            x=x,
            y=y,
            width=min(1.0, self.x + self.width + pad_x) - x,
            height=min(1.0, self.y + self.height + pad_y) - y,
        )


class Keyframe(BaseModel):
    time: Seconds
    box: Box


class Region(BaseModel):
    id: str
    name: str
    kind: Kind
    enabled: bool
    strength: Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
    padding: Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)] = 0
    width_scale: Scale | None = None
    height_scale: Scale | None = None
    start: Seconds
    end: Seconds
    keyframes: Annotated[list[Keyframe], Field(min_length=1, max_length=100_000)]

    @model_validator(mode="after")
    def validate_timeline(self) -> "Region":
        if self.end <= self.start:
            raise ValueError("Region end must be after its start.")
        if any(left.time >= right.time for left, right in zip(self.keyframes, self.keyframes[1:])):
            raise ValueError("Keyframes must have unique, increasing times.")
        return self

    @property
    def has_blur(self) -> bool:
        return self.enabled and self.strength > 0

    def blur_box_at(self, seconds: float) -> Box:
        default = 100 + self.padding
        return self.box_at(seconds).scaled(self.width_scale or default, self.height_scale or default)

    def box_at(self, seconds: float) -> Box:
        frames = self.keyframes
        index = bisect_right(frames, seconds, key=lambda frame: frame.time)
        if index == 0:
            return frames[0].box
        if index == len(frames):
            return frames[-1].box
        left, right = frames[index - 1], frames[index]
        weight = (seconds - left.time) / (right.time - left.time)
        return Box.model_construct(
            x=left.box.x + (right.box.x - left.box.x) * weight,
            y=left.box.y + (right.box.y - left.box.y) * weight,
            width=left.box.width + (right.box.width - left.box.width) * weight,
            height=left.box.height + (right.box.height - left.box.height) * weight,
        )


class JobReference(BaseModel):
    id: str


class JobStatus(JobReference):
    phase: Phase
    progress: int
    regions: list[Region]
    warnings: list[str]
    unavailable_models: dict[Kind, str]
    error: str | None


class DetectRequest(BaseModel):
    kinds: Annotated[tuple[Kind, ...], Field(min_length=1, max_length=3)] = ("face", "plate", "object")


class ExportRequest(BaseModel):
    regions: Annotated[list[Region], Field(min_length=1, max_length=500)]
    source_name: Annotated[str | None, Field(max_length=255)] = None
