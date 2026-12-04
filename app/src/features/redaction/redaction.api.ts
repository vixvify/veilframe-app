import { invoke } from "@tauri-apps/api/core";
import type { ZodType } from "zod";
import { isBlurEnabled } from "./redaction";
import { jobReferenceSchema, jobStatusSchema } from "./redaction.schemas";
import type { BlurRegion, RegionKind } from "./redaction";

export type VideoOperation =
  | { type: "detect"; kinds: readonly RegionKind[] }
  | { type: "export"; regions: readonly BlurRegion[]; sourceName: string };

declare const __VEILFRAME_SERVICE_PORT__: string;

const startupTimeoutMs = 30_000;
const healthTimeoutMs = 1_000;
const healthRetryMs = 250;
const jobPollMs = 600;

function delay(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    function cancel() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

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
  const deadline = performance.now() + startupTimeoutMs;
  while (performance.now() < deadline) {
    signal.throwIfAborted();
    const response = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(healthTimeoutMs)]),
    }).catch(() => null);
    if (response?.ok) return;
    await delay(healthRetryMs, signal);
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

async function request<T>(schema: ZodType<T>, path: string, options: RequestInit): Promise<T> {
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
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("The local service returned an invalid response.");
  return parsed.data;
}

export async function uploadVideo(file: File, signal: AbortSignal) {
  const service = await getService();
  if (service.bundled) await waitForService(service.origin, signal);
  return request(jobReferenceSchema, await jobsPath(), {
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
        regions: operation.regions.filter(isBlurEnabled),
        source_name: operation.sourceName,
      };
  const completedPhase = operation.type === "detect" ? "review" : "complete";

  try {
    await request(jobReferenceSchema, `${job}/${operation.type}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    while (true) {
      const status = await request(jobStatusSchema, job, { signal });
      onProgress(status.progress);
      if (status.phase === completedPhase) return status;
      if (status.phase === "failed") throw new Error(status.error ?? "Video processing failed.");
      await delay(jobPollMs, signal);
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
