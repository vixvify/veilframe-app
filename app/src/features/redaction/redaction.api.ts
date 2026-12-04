import { invoke } from "@tauri-apps/api/core";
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
let serviceOrigin: Promise<{ origin: string; bundled: boolean }> | undefined;

function getService() {
  if (!isPackagedApp) return Promise.resolve({ origin: "", bundled: false });
  return serviceOrigin ??= invoke<number | null>("service_port").then((port) => ({
    origin: `http://127.0.0.1:${port ?? __VEILFRAME_SERVICE_PORT__}`,
    bundled: port !== null,
  }));
}

async function waitForService(origin: string, signal: AbortSignal) {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    signal.throwIfAborted();
    const response = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]),
    }).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  throw new Error("The local Veilframe service could not start. Reopen Veilframe and try again.");
}

async function jobsPath() {
  return `${(await getService()).origin}/api/redaction/jobs`;
}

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

export async function uploadVideo(file: File, signal: AbortSignal) {
  const service = await getService();
  if (service.bundled) await waitForService(service.origin, signal);
  return request<{ id: string }>(await jobsPath(), {
    method: "POST", signal, headers: { "Content-Type": "application/octet-stream" }, body: file,
  });
}

export async function processVideo(
  id: string,
  operation: VideoOperation,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
) {
  const job = `${await jobsPath()}/${id}`;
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

export async function getDownloadUrl(id: string) {
  return `${await jobsPath()}/${id}/download`;
}
