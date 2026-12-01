export type BlurTarget = "faces" | "plates" | "objects";

export type BlurTargets = Record<BlurTarget, boolean>;

export const initialTargets: BlurTargets = {
  faces: true,
  plates: true,
  objects: false,
};

const videoExtensions = [".mp4", ".mov", ".webm"];

export const videoAccept = videoExtensions.join(",");

export function isSupportedVideo(file: File) {
  const name = file.name.toLowerCase();
  return file.size > 0 && videoExtensions.some((extension) => name.endsWith(extension));
}

export function formatVideoSize(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(bytes / 1_000_000)} MB`;
}
