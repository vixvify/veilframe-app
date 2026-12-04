import { readProjectCover, readProjectVideo, saveProjectCover } from "./project-store";

const maxCoverEdge = 384;
const coverTimeoutMs = 6_000;
let coverQueue = Promise.resolve();

function captureFrame(source: Blob, signal: AbortSignal): Promise<Blob | null> {
  signal.throwIfAborted();
  const video = document.createElement("video");
  const url = URL.createObjectURL(source);
  video.preload = "auto";
  video.muted = true;

  let cleanup = () => {};
  return new Promise<Blob | null>((resolve) => {
    function drawFrame() {
      if (!video.videoWidth || !video.videoHeight || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        resolve(null);
        return;
      }
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, maxCoverEdge / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      try {
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(resolve, "image/jpeg", 0.8);
      } catch {
        resolve(null);
      }
    }

    const timer = window.setTimeout(drawFrame, coverTimeoutMs);
    function abort() { resolve(null); }
    signal.addEventListener("abort", abort, { once: true });

    video.onloadeddata = () => {
      video.onloadeddata = null;
      const time = Math.min(2, video.duration * 0.15);
      if (Number.isFinite(video.duration) && time > 0.05) {
        video.onseeked = drawFrame;
        try {
          video.currentTime = time;
        } catch {
          drawFrame();
        }
      } else {
        drawFrame();
      }
    };
    video.onerror = abort;
    video.src = url;

    cleanup = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }).finally(() => cleanup());
}

export async function loadProjectCover(id: string, signal: AbortSignal): Promise<Blob | null> {
  const existing = await readProjectCover(id);
  if (existing) return existing;

  const work = coverQueue.then(async () => {
    signal.throwIfAborted();
    const source = await readProjectVideo(id);
    const cover = source && await captureFrame(source, signal);
    if (cover && !signal.aborted) await saveProjectCover(id, cover).catch(() => {});
    return cover;
  });
  coverQueue = work.then(() => {}, () => {});
  return work;
}
