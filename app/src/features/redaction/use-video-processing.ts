import { useCallback, useEffect, useRef, useState } from "react";
import { getDownloadUrl, isExpiredJob, processVideo, uploadVideo } from "./redaction.api";
import type { VideoOperation } from "./redaction.api";
import type { BlurRegion, ModelWarnings, RegionKind } from "./redaction.schemas";

type Task = { type: VideoOperation["type"]; progress: number | null };
type DetectionHandler = (kinds: readonly RegionKind[], regions: BlurRegion[], warnings: ModelWarnings) => void;

function startDownload(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}

export function useVideoProcessing(file: File, initialKinds: readonly RegionKind[], onDetection: DetectionHandler) {
  const job = useRef<string | null>(null);
  const activeTask = useRef<AbortController | null>(null);
  const [task, setTask] = useState<Task | null>(initialKinds.length ? { type: "detect", progress: null } : null);
  const [taskError, setTaskError] = useState("");
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const runProcessing = useCallback(async (operation: VideoOperation) => {
    if (activeTask.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeTask.current = controller;
    setTaskError("");
    setDownloadUrl(null);

    async function ensureUpload() {
      if (!job.current) {
        setTask({ type: operation.type, progress: null });
        const upload = await uploadVideo(file, signal);
        job.current = upload.id;
      }
      return job.current;
    }

    function runJob(id: string) {
      setTask({ type: operation.type, progress: 0 });
      return processVideo(id, operation, signal, (progress) => {
        setTask({ type: operation.type, progress });
      });
    }

    try {
      let id = await ensureUpload();
      let result;
      try {
        result = await runJob(id);
      } catch (error) {
        if (!isExpiredJob(error)) throw error;
        job.current = null;
        id = await ensureUpload();
        result = await runJob(id);
      }

      if (signal.aborted) return;
      if (operation.type === "detect") {
        onDetection(operation.kinds, result.regions, result.unavailable_models ?? {});
      } else {
        const url = await getDownloadUrl(id);
        setDownloadUrl(url);
        startDownload(url);
      }
    } catch (error) {
      if (!signal.aborted) {
        if (isExpiredJob(error)) job.current = null;
        setTaskError(error instanceof Error ? error.message : "Video processing failed.");
      }
    } finally {
      activeTask.current = null;
      if (!signal.aborted) setTask(null);
    }
  }, [file, onDetection]);

  useEffect(() => {
    // Strict Mode can clean up its first effect before the upload starts.
    const kickoff = window.setTimeout(() => {
      if (initialKinds.length) void runProcessing({ type: "detect", kinds: initialKinds });
    });
    return () => {
      window.clearTimeout(kickoff);
      activeTask.current?.abort();
    };
  }, [initialKinds, runProcessing]);

  function clearResult() {
    setTaskError("");
    setDownloadUrl(null);
  }

  function cancel() {
    activeTask.current?.abort();
    setTask(null);
  }

  return { task, taskError, downloadUrl, runProcessing, clearResult, cancel };
}
