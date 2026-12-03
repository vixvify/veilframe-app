import type { BlurRegion, RegionKind } from "./redaction";

export type VideoOperation =
  | { type: "detect"; kinds: readonly RegionKind[] }
  | { type: "export"; regions: readonly BlurRegion[]; sourceName: string };

declare const __VEILFRAME_SERVICE_PORT__: string;

type JobStatus = {
  phase: "ready" | "detecting" | "review" | "exporting" | "complete" | "failed";
  progress: number;
  regions: BlurRegion[];
  unavailable_models?: Partial<Record<RegionKind, string>>;
  error: string | null;
};

const isPackagedApp =
  window.location.hostname === "tauri.localhost" || window.location.protocol === "tauri:";
const origin = isPackagedApp ? `http://127.0.0.1:${__VEILFRAME_SERVICE_PORT__}` : "";
const jobsPath = `${origin}/api/redaction/jobs`;

class JobRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error("Can’t reach the local Veilframe service. Start FastAPI and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : "The service could not process this request.";
    throw new JobRequestError(detail, response.status);
  }
  return response.json();
}

export function uploadVideo(file: File, signal: AbortSignal) {
  return request<{ id: string }>(jobsPath, {
    method: "POST", signal, headers: { "Content-Type": "application/octet-stream" }, body: file,
  });
}

export async function processVideo(
  id: string,
  operation: VideoOperation,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
) {
  const job = `${jobsPath}/${id}`;
  const payload = operation.type === "detect"
    ? { kinds: operation.kinds }
    : {
        regions: operation.regions.filter((region) => region.enabled && region.strength > 0),
        source_name: operation.sourceName,
      };
  const completedPhase = operation.type === "detect" ? "review" : "complete";

  try {
    await request(`${job}/${operation.type}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    while (true) {
      const status = await request<JobStatus>(job, { signal });
      onProgress(status.progress);
      if (status.phase === completedPhase) return status;
      if (status.phase === "failed") throw new Error(status.error ?? "Video processing failed.");
      await new Promise((resolve) => window.setTimeout(resolve, 600));
    }
  } catch (error) {
    if (error instanceof JobRequestError && error.status === 404) {
      throw new Error("The video job expired. Try again to upload it again.", { cause: error });
    }
    throw error;
  }
}

export function isExpiredJob(error: unknown) {
  return error instanceof Error && error.cause instanceof JobRequestError && error.cause.status === 404;
}

export function getDownloadUrl(id: string) {
  return `${jobsPath}/${id}/download`;
}
