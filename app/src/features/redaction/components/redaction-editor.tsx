import { ArrowLeft, Download, LoaderCircle, LockKeyhole, ScanLine, SquareDashed } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandMark } from "@/shared/components/brand-mark";
import { EditorMonitor } from "./editor-monitor";
import { EditorTimeline } from "./editor-timeline";
import { RegionInspector } from "./region-inspector";
import { analysisModes, clamp, getRegionBox, isInRange, putKeyframe, updateRegionBox } from "../redaction";
import type { AnalysisMode, BlurRegion, RegionBox, RegionKind } from "../redaction";
import { getDownloadUrl, isExpiredJob, processVideo, uploadVideo } from "../redaction.api";
import type { VideoOperation } from "../redaction.api";

const centeredBox = { x: 0.38, y: 0.34, width: 0.24, height: 0.32 };

type Task = { type: VideoOperation["type"]; progress: number | null };

function startDownload(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}

export function RedactionEditor({ file, initialMode, onClose }: {
  file: File;
  initialMode: AnalysisMode;
  onClose: () => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const nextRegion = useRef(1);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [allRegions, setRegions] = useState<BlurRegion[]>([]);
  const [mode, setMode] = useState(initialMode);
  const [hiddenOutlines, setHiddenOutlines] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [original, setOriginal] = useState(false);
  const job = useRef<string | null>(null);
  const activeTask = useRef<AbortController | null>(null);
  const [checkedKinds, setCheckedKinds] = useState<ReadonlySet<RegionKind>>(() => new Set());
  const [modelWarnings, setModelWarnings] = useState<Partial<Record<RegionKind, string>>>({});
  const [task, setTask] = useState<Task | null>({ type: "detect", progress: null });
  const [taskError, setTaskError] = useState("");
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const modeConfig = analysisModes[mode];
  const regions = allRegions.filter((region) => !region.detectedKind || modeConfig.kinds.includes(region.detectedKind));
  const selected = regions.find((region) => region.id === selectedId);
  const canExport = regions.some((region) => region.enabled && region.strength > 0);
  const pendingKinds = modeConfig.kinds.filter((kind) => !checkedKinds.has(kind));
  const retryKinds = modeConfig.kinds.filter((kind) => !checkedKinds.has(kind) || Boolean(modelWarnings[kind]));
  const warnings = modeConfig.kinds.flatMap((kind) => modelWarnings[kind] ?? []);
  const detectedCount = regions.filter((region) => region.detectedKind).length;
  const summary = detectedCount
    ? `${detectedCount} detected. Enable blur on the targets you want to hide.`
    : warnings.length ? "" : "No targets were detected.";
  const detectionNotice = pendingKinds.length ? "" : [summary, ...warnings].filter(Boolean).join(" ");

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
        const candidates = result.regions
          .filter((region) => operation.kinds.includes(region.kind))
          .map((region) => ({ ...region, detectedKind: region.kind }));
        setRegions((current) => [...current, ...candidates]);
        setCheckedKinds((current) => new Set([...current, ...operation.kinds]));
        setModelWarnings((current) => {
          const next = { ...current };
          for (const kind of operation.kinds) next[kind] = result.unavailable_models?.[kind];
          return next;
        });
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
  }, [file]);

  useEffect(() => {
    // Defer the request so the Strict Mode effect probe can cancel it before uploading.
    const kickoff = window.setTimeout(() => {
      void runProcessing({ type: "detect", kinds: analysisModes[initialMode].kinds });
    }, 0);
    return () => {
      window.clearTimeout(kickoff);
      activeTask.current?.abort();
    };
  }, [initialMode, runProcessing]);

  function changeMode(next: AnalysisMode) {
    const missing = analysisModes[next].kinds.filter((kind) => !checkedKinds.has(kind));
    setMode(next);
    setSelectedId(null);
    setTaskError("");
    setDownloadUrl(null);
    if (missing.length) void runProcessing({ type: "detect", kinds: missing });
  }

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

  function trim(id: string, edge: "start" | "end", value: number) {
    if (!duration) return;
    const minSpan = Math.min(0.01, duration);
    editRegion(id, (region) => {
      const next = edge === "start"
        ? clamp(value, 0, Math.max(0, region.end - minSpan))
        : clamp(value, Math.min(duration, region.start + minSpan), duration);
      return { ...region, [edge]: next };
    });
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
              if (!allRegions.length || window.confirm("Close this video and discard its regions?")) onClose();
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
          <label className="editor-mode">
            <span>Analysis mode</span>
            <select value={mode} disabled={Boolean(task)} onChange={(event) => changeMode(event.currentTarget.value as AnalysisMode)}>
              {(Object.keys(analysisModes) as AnalysisMode[]).map((option) => (
                <option key={option} value={option}>{analysisModes[option].label}</option>
              ))}
            </select>
          </label>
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
          {!task && retryKinds.length > 0 && (taskError || warnings.length > 0) && (
            <button className="editor-button quiet-button" onClick={() => void runProcessing({ type: "detect", kinds: retryKinds })}>
              <ScanLine size={16} />
              Retry analysis
            </button>
          )}
          <button
            className="editor-button quiet-button"
            disabled={!canExport || Boolean(task)}
            onClick={() => void runProcessing({ type: "export", regions, sourceName: file.name })}
          >
            <Download size={16} />
            Export MP4
          </button>
          {downloadUrl && (
            <a className="editor-button quiet-button download-button" href={downloadUrl} download>
              Download MP4
            </a>
          )}
          {task?.type === "export" && (
            <div className="processing-state">
              <span className="processing-message" role="status">
                <LoaderCircle size={15} className="loading-spinner" aria-hidden="true" />
                {task.progress === null ? "Uploading video…" : `Exporting MP4… ${task.progress}%`}
              </span>
              <progress max={100} value={task.progress ?? undefined} aria-label="Export progress" />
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
            analysis={task?.type === "detect" ? { subject: modeConfig.subject, progress: task.progress } : null}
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
            key={mode}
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
            onTrim={(edge, value) => { if (selected) trim(selected.id, edge, value); }}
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
          onTrim={trim}
        />
      </main>
    </div>
  );
}
