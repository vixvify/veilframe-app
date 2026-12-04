export type RegionKind = "face" | "plate" | "object";
export type AnalysisMode = "faces" | "objects" | "plates" | "mixed";

export const defaultAnalysisMode: AnalysisMode = "faces";

export const analysisModes: Record<AnalysisMode, {
  label: string;
  subject: string;
  kinds: readonly RegionKind[];
}> = {
  faces: { label: "Faces", subject: "faces", kinds: ["face"] },
  objects: { label: "Objects", subject: "objects", kinds: ["object"] },
  plates: { label: "License plates", subject: "license plates", kinds: ["plate"] },
  mixed: { label: "Mixed", subject: "faces, objects, and plates", kinds: ["face", "object", "plate"] },
};

export type RegionBox = { x: number; y: number; width: number; height: number };

type Keyframe = { time: number; box: RegionBox };

export type BlurRegion = {
  id: string;
  name: string;
  kind: RegionKind;
  detectedKind?: RegionKind;
  enabled: boolean;
  strength: number;
  padding?: number;
  width_scale?: number | null;
  height_scale?: number | null;
  start: number;
  end: number;
  keyframes: Keyframe[];
};

export const regionKinds: Record<RegionKind, string> = {
  face: "Face",
  plate: "License plate",
  object: "Object",
};

const videoExtensions = [".mp4", ".mov", ".webm"];

export const videoAccept = videoExtensions.join(",");

export function isSupportedVideo(file: File) {
  const name = file.name.toLowerCase();
  return file.size > 0 && videoExtensions.some((extension) => name.endsWith(extension));
}

export function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

export function formatTime(seconds: number, fractions = false) {
  const centiseconds = Math.floor(seconds * 100 + 0.00001);
  const minutes = Math.floor(centiseconds / 6000);
  const wholeSeconds = Math.floor(centiseconds / 100) % 60;
  const clock = `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}`;
  return fractions ? `${clock}.${String(centiseconds % 100).padStart(2, "0")}` : clock;
}

export function isInRange(region: BlurRegion, time: number) {
  return time >= region.start && time <= region.end;
}

export function getRegionBox(region: BlurRegion, time: number): RegionBox {
  const frames = region.keyframes;
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].time < time) low = middle + 1;
    else high = middle;
  }
  const rightIndex = low;
  if (rightIndex === frames.length) return frames[frames.length - 1].box;
  if (rightIndex === 0) return frames[0].box;

  const left = frames[rightIndex - 1];
  const right = frames[rightIndex];
  const fraction = (time - left.time) / (right.time - left.time);
  const interpolate = (from: number, to: number) => from + (to - from) * fraction;

  return {
    x: interpolate(left.box.x, right.box.x),
    y: interpolate(left.box.y, right.box.y),
    width: interpolate(left.box.width, right.box.width),
    height: interpolate(left.box.height, right.box.height),
  };
}

export function blurScale(region: BlurRegion, axis: "width_scale" | "height_scale") {
  return region[axis] ?? 100 + (region.padding ?? 0);
}

export function scaleBlurBox(box: RegionBox, region: BlurRegion): RegionBox {
  const padX = box.width * (blurScale(region, "width_scale") - 100) / 200;
  const padY = box.height * (blurScale(region, "height_scale") - 100) / 200;
  if (!padX && !padY) return box;
  const x = Math.max(0, box.x - padX);
  const y = Math.max(0, box.y - padY);
  return {
    x,
    y,
    width: Math.min(1, box.x + box.width + padX) - x,
    height: Math.min(1, box.y + box.height + padY) - y,
  };
}

export function putKeyframe(region: BlurRegion, time: number, box: RegionBox): BlurRegion {
  const prior = region.keyframes.find((frame) => Math.abs(frame.time - time) < 0.01);
  const keyframes = [...region.keyframes.filter((frame) => frame !== prior), { time, box }];
  keyframes.sort((first, second) => first.time - second.time);
  return { ...region, keyframes };
}

export function updateRegionBox(region: BlurRegion, time: number, box: RegionBox) {
  const frameTime = region.keyframes.length === 1 ? region.keyframes[0].time : time;
  return putKeyframe(region, frameTime, box);
}
