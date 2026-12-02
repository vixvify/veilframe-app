import { ArrowLeft, Download, LoaderCircle, LockKeyhole, ScanLine, SquareDashed } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandMark } from "@/shared/components/brand-mark";
import { EditorMonitor } from "./editor-monitor";
import { EditorTimeline } from "./editor-timeline";
import { RegionInspector } from "./region-inspector";
import { clamp, getRegionBox, isInRange, putKeyframe, updateRegionBox } from "../redaction";
import type { BlurRegion, RegionBox } from "../redaction";
import { getDownloadUrl, isExpiredJob, processVideo, uploadVideo } from "../redaction.api";

const centeredBox = { x: 0.38, y: 0.34, width: 0.24, height: 0.32 };

type Task = { stage: "upload" | "detect" | "export"; progress?: number };

const taskLabels: Record<Task["stage"], string> = {
  upload: "Uploading video",
  detect: "Analyzing video",
  export: "Exporting MP4",
};

function startDownload(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = "veilframe-redacted.mp4";
  document.body.append(link);
  link.click();
  link.remove();
}

export function RedactionEditor({ file, onClose }: { file: File; onClose: () => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const nextRegion = useRef(1);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [regions, setRegions] = useState<BlurRegion[]>([]);
  const [hiddenOutlines, setHiddenOutlines] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [original, setOriginal] = useState(false);
  const job = useRef<string | null>(null);
  const activeTask = useRef<AbortController | null>(null);
  const [hasDetected, setHasDetected] = useState(false);
  const [detectionNotice, setDetectionNotice] = useState("");
  const [task, setTask] = useState<Task | null>({ stage: "upload" });
  const [taskError, setTaskError] = useState("");
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const selected = regions.find((region) => region.id === selectedId);
  const canExport = regions.some((region) => region.enabled && region.strength > 0);

  const runProcessing = useCallback(async (operation: "detect" | "export", selection: BlurRegion[] = []) => {
    if (activeTask.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeTask.current = controller;
    setTaskError("");
    setDownloadUrl(null);

    try {
      if (!job.current) {
        setTask({ stage: "upload" });
        const upload = await uploadVideo(file, signal);
        job.current = upload.id;
      }

      const id = job.current;
      setTask({ stage: operation, progress: 0 });
      const result = await processVideo(id, operation, selection, signal, (progress) => {
        setTask({ stage: operation, progress });
      });
      if (signal.aborted) return;
      if (operation === "detect") {
        setRegions((current) => [...current, ...result.regions]);
        setHasDetected(true);
        const summary = result.regions.length
          ? `${result.regions.length} detected. Enable blur on the targets you want to hide.`
          : "No targets were detected.";
        setDetectionNotice([summary, ...result.warnings].join(" "));
      } else {
        const url = getDownloadUrl(id);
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
  }, [file]);

  useEffect(() => {
    // Defer the request so the Strict Mode effect probe can cancel it before uploading.
    const kickoff = window.setTimeout(() => void runProcessing("detect"), 0);
    return () => {
      window.clearTimeout(kickoff);
      activeTask.current?.abort();
    };
  }, [runProcessing]);

  function toggleOutline(id: string) {
    setHiddenOutlines((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function seek(value: number) {
    const video = player.current;
    if (!video || !duration) return;
    const next = clamp(value, 0, duration);
    video.pause();
    video.currentTime = next;
    setTime(next);
  }

  function editRegion(id: string, update: (region: BlurRegion) => BlurRegion) {
    setRegions((current) => current.map((region) => region.id === id ? update(region) : region));
  }

  function selectRegion(id: string) {
    const region = regions.find((entry) => entry.id === id);
    if (!region) return;
    setSelectedId(id);
    if (!isInRange(region, time)) seek(region.start);
  }

  function addRegion(box: RegionBox) {
    if (!duration) return;
    player.current?.pause();
    const index = nextRegion.current++;
    const id = String(index);
    setRegions((current) => [...current, {
      id,
      name: `Region ${index}`,
      kind: "face",
      enabled: true,
      strength: 60,
      start: 0,
      end: duration,
      keyframes: [{ time: 0, box }],
    }]);
    setSelectedId(id);
    setDrawing(false);
    setOriginal(false);
  }

  function trim(edge: "start" | "end", value: number) {
    if (!selected) return;
    const minSpan = Math.min(0.01, duration);
    const next = edge === "start"
      ? clamp(value, 0, selected.end - minSpan)
      : clamp(value, selected.start + minSpan, duration);
    editRegion(selected.id, (region) => ({ ...region, [edge]: next }));
  }

  function toggleKeyframe() {
    if (!selected || !isInRange(selected, time)) return;
    player.current?.pause();
    const existing = selected.keyframes.find((frame) => Math.abs(frame.time - time) < 0.01);
    if (existing && selected.keyframes.length > 1) {
      editRegion(selected.id, (region) => ({ ...region, keyframes: region.keyframes.filter((frame) => frame !== existing) }));
    } else if (!existing) {
      editRegion(selected.id, (region) => putKeyframe(region, time, getRegionBox(region, time)));
    }
  }

  return (
    <div className="editor-screen">
      <header className="editor-topbar">
        <div className="editor-brand"><BrandMark />Veilframe</div>
        <div className="project-title">
          <button
            className="icon-control close-editor"
            aria-label="Close video"
            title="Close video"
            onClick={() => {
              if (!regions.length || window.confirm("Close this video and discard its regions?")) onClose();
            }}
          >
            <ArrowLeft size={17} />
          </button>
          <h1 title={file.name}>{file.name}</h1>
        </div>
        <div className="private-label"><LockKeyhole size={14} />On this device</div>
      </header>
      <main className="editor-main">
        <div className="editing-toolbar" aria-label="Editing tools">
          <button
            className="editor-button primary-button"
            disabled={!duration}
            aria-pressed={drawing}
            onClick={() => {
              player.current?.pause();
              setOriginal(false);
              setDrawing(!drawing);
            }}
          >
            <SquareDashed size={16} />
            {drawing ? "Cancel drawing" : "Draw region"}
          </button>
          {!task && !hasDetected && taskError && (
            <button className="editor-button quiet-button" onClick={() => void runProcessing("detect")}>
              <ScanLine size={16} />
              Retry analysis
            </button>
          )}
          <button
            className="editor-button quiet-button"
            disabled={!canExport || Boolean(task)}
            onClick={() => void runProcessing("export", regions)}
          >
            <Download size={16} />
            Export MP4
          </button>
          {downloadUrl && (
            <a className="editor-button quiet-button download-button" href={downloadUrl} download>
              Download MP4
            </a>
          )}
          {task && (
            <div className="processing-state">
              <span className="processing-message" role="status">
                <LoaderCircle size={15} className="loading-spinner" aria-hidden="true" />
                {taskLabels[task.stage]}{task.progress === undefined ? "…" : `… ${task.progress}%`}
              </span>
              <progress max={100} value={task.progress} aria-label={taskLabels[task.stage]} />
            </div>
          )}
          {taskError && <span className="processing-message processing-error" role="alert">{taskError}</span>}
        </div>
        <div className="editor-columns">
          <EditorMonitor
            file={file}
            player={player}
            time={time}
            duration={duration}
            drawing={drawing}
            original={original}
            regions={regions}
            selectedId={selectedId}
            hiddenOutlines={hiddenOutlines}
            onDuration={setDuration}
            onTime={setTime}
            onSeek={seek}
            onOriginal={() => {
              setDrawing(false);
              setOriginal(!original);
            }}
            onSelect={selectRegion}
            onDraw={addRegion}
            onAdjust={(id, box) => editRegion(id, (region) => updateRegionBox(region, time, box))}
          />
          <RegionInspector
            regions={regions}
            selected={selected}
            time={time}
            duration={duration}
            detectionNotice={detectionNotice}
            hiddenOutlines={hiddenOutlines}
            onToggleOutline={toggleOutline}
            onAdd={() => addRegion(centeredBox)}
            onSelect={selectRegion}
            onToggle={(id) => editRegion(id, (region) => ({ ...region, enabled: !region.enabled }))}
            onChange={(changes) => {
              if (selected) editRegion(selected.id, (region) => ({ ...region, ...changes }));
            }}
            onTrim={trim}
            onKeyframe={toggleKeyframe}
            onDelete={() => {
              setRegions((current) => current.filter((region) => region.id !== selectedId));
              setSelectedId(null);
            }}
          />
        </div>
        <EditorTimeline
          name={file.name}
          regions={regions}
          selectedId={selectedId}
          duration={duration}
          time={time}
          onSeek={seek}
          onSelect={selectRegion}
        />
      </main>
    </div>
  );
}
