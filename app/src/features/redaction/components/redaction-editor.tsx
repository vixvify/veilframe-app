import {
  ArrowLeft,
  Download,
  LoaderCircle,
  LockKeyhole,
  ScanLine,
  SquareDashed,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import type {
  OpenProject,
  ProjectEditorState,
} from "@/features/projects/project-store";
import { useProjectAutosave } from "@/features/projects/use-project-autosave";
import { BrandMark } from "@/shared/components/brand-mark";
import { EditorMonitor } from "./editor-monitor";
import { EditorTimeline } from "./editor-timeline";
import { RegionInspector } from "./region-inspector";
import {
  analysisModes,
  clamp,
  defaultBlurStrength,
  getRegionBox,
  isBlurEnabled,
  isInRange,
  keyframeTimeTolerance,
  minimumRegionDuration,
  putKeyframe,
  updateRegionBox,
} from "../redaction";
import type {
  AnalysisMode,
  BlurRegion,
  RegionBox,
  RegionKind,
} from "../redaction";
import { analysisModeSchema } from "../redaction.schemas";
import type { ModelWarnings } from "../redaction.schemas";
import { useVideoProcessing } from "../use-video-processing";

const centeredBox = { x: 0.38, y: 0.34, width: 0.24, height: 0.32 };

export function RedactionEditor({
  project,
  onClose,
}: {
  project: OpenProject;
  onClose: () => void;
}) {
  const { file, editor } = project;
  const player = useRef<HTMLVideoElement>(null);
  const nextRegion = useRef(
    editor.regions.reduce(
      (next, region) =>
        /^\d+$/.test(region.id) ? Math.max(next, Number(region.id) + 1) : next,
      1,
    ),
  );
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [allRegions, setRegions] = useState(editor.regions);
  const [mode, setMode] = useState(editor.mode);
  const [hiddenOutlines, setHiddenOutlines] = useState(
    () => new Set(editor.hiddenOutlines),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [original, setOriginal] = useState(false);
  const [checkedKinds, setCheckedKinds] = useState(
    () => new Set(editor.checkedKinds),
  );
  const [modelWarnings, setModelWarnings] = useState(editor.modelWarnings);
  const [closing, setClosing] = useState(false);
  const initialKinds = useMemo(
    () =>
      analysisModes[editor.mode].kinds.filter(
        (kind) => !editor.checkedKinds.includes(kind),
      ),
    [editor],
  );
  const snapshot = useMemo<ProjectEditorState>(
    () => ({
      mode,
      regions: allRegions,
      hiddenOutlines: [...hiddenOutlines],
      checkedKinds: [...checkedKinds],
      modelWarnings,
    }),
    [mode, allRegions, hiddenOutlines, checkedKinds, modelWarnings],
  );
  const { flush, saveError } = useProjectAutosave(project, snapshot);

  const onDetection = useCallback(
    (
      kinds: readonly RegionKind[],
      detected: BlurRegion[],
      warnings: ModelWarnings,
    ) => {
      const refreshedKinds = kinds.filter((kind) => !warnings[kind]);
      const candidates = detected
        .filter((region) => refreshedKinds.includes(region.kind))
        .map((region) => ({ ...region, detectedKind: region.kind }));
      setRegions((current) => [
        ...current.filter(
          (region) =>
            !region.detectedKind ||
            !refreshedKinds.includes(region.detectedKind),
        ),
        ...candidates,
      ]);
      setCheckedKinds((current) => new Set([...current, ...kinds]));
      setModelWarnings((current) => {
        const next = { ...current };
        for (const kind of kinds) {
          if (warnings[kind]) next[kind] = warnings[kind];
          else delete next[kind];
        }
        return next;
      });
    },
    [],
  );

  const { task, taskError, downloadUrl, runProcessing, clearResult, cancel } =
    useVideoProcessing(file, initialKinds, onDetection);
  const modeConfig = analysisModes[mode];
  const regions = allRegions.filter(
    (region) =>
      !region.detectedKind || modeConfig.kinds.includes(region.detectedKind),
  );
  const selected = regions.find((region) => region.id === selectedId);
  const canExport = regions.some(isBlurEnabled);
  const pendingKinds = modeConfig.kinds.filter(
    (kind) => !checkedKinds.has(kind),
  );
  const retryKinds = modeConfig.kinds.filter(
    (kind) => !checkedKinds.has(kind) || Boolean(modelWarnings[kind]),
  );
  const warnings = modeConfig.kinds.flatMap(
    (kind) => modelWarnings[kind] ?? [],
  );
  const detectedCount = regions.filter((region) => region.detectedKind).length;
  const summary = detectedCount
    ? `${detectedCount} detected. Enable blur on the targets you want to hide.`
    : warnings.length
      ? ""
      : "No targets were detected.";
  const detectionNotice = pendingKinds.length
    ? ""
    : [summary, ...warnings].filter(Boolean).join(" ");

  async function closeProject() {
    setClosing(true);
    cancel();
    try {
      await flush();
      onClose();
    } catch {
      setClosing(false);
    }
  }

  function changeMode(next: AnalysisMode) {
    const missing = analysisModes[next].kinds.filter(
      (kind) => !checkedKinds.has(kind),
    );
    setMode(next);
    setSelectedId(null);
    clearResult();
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
    setRegions((current) =>
      current.map((region) => (region.id === id ? update(region) : region)),
    );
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
    setRegions((current) => [
      ...current,
      {
        id,
        name: `Region ${index}`,
        kind: modeConfig.kinds[0],
        enabled: true,
        strength: defaultBlurStrength,
        start: 0,
        end: duration,
        keyframes: [{ time: 0, box }],
      },
    ]);
    setSelectedId(id);
    setDrawing(false);
    setOriginal(false);
  }

  function trim(id: string, edge: "start" | "end", value: number) {
    if (!duration) return;
    const minSpan = Math.min(minimumRegionDuration, duration);
    editRegion(id, (region) => {
      const next =
        edge === "start"
          ? clamp(value, 0, Math.max(0, region.end - minSpan))
          : clamp(value, Math.min(duration, region.start + minSpan), duration);
      return { ...region, [edge]: next };
    });
  }

  function toggleKeyframe() {
    if (!selected || !isInRange(selected, time)) return;
    player.current?.pause();
    const existing = selected.keyframes.find(
      (frame) => Math.abs(frame.time - time) < keyframeTimeTolerance,
    );
    if (existing && selected.keyframes.length > 1) {
      editRegion(selected.id, (region) => ({
        ...region,
        keyframes: region.keyframes.filter((frame) => frame !== existing),
      }));
    } else if (!existing) {
      editRegion(selected.id, (region) =>
        putKeyframe(region, time, getRegionBox(region, time)),
      );
    }
  }

  return (
    <div className="editor-screen">
      <header className="editor-topbar">
        <div className="editor-brand">
          <BrandMark />
          Veilframe
        </div>
        <div className="project-title">
          <button
            className="icon-control close-editor"
            aria-label="Back to projects"
            title="Back to projects"
            disabled={closing}
            onClick={() => void closeProject()}
          >
            <ArrowLeft size={17} />
          </button>
          <h1 title={project.summary.name}>{project.summary.name}</h1>
        </div>
        <div className="private-label">
          <LockKeyhole size={14} />
          On this device
        </div>
      </header>
      <main className="editor-main" inert={closing}>
        <div className="editing-toolbar" aria-label="Editing tools">
          <label className="editor-mode">
            <span>Analysis mode</span>
            <select
              value={mode}
              disabled={Boolean(task)}
              onChange={(event) =>
                changeMode(analysisModeSchema.parse(event.currentTarget.value))
              }
            >
              {analysisModeSchema.options.map((option) => (
                <option key={option} value={option}>
                  {analysisModes[option].label}
                </option>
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
          {!task &&
            retryKinds.length > 0 &&
            (taskError || warnings.length > 0) && (
              <button
                className="editor-button quiet-button"
                onClick={() =>
                  void runProcessing({ type: "detect", kinds: retryKinds })
                }
              >
                <ScanLine size={16} />
                Retry analysis
              </button>
            )}
          <button
            className="editor-button quiet-button"
            disabled={!canExport || Boolean(task)}
            onClick={() =>
              void runProcessing({
                type: "export",
                regions,
                sourceName: file.name,
              })
            }
          >
            <Download size={16} />
            Export MP4
          </button>
          {downloadUrl && (
            <a
              className="editor-button quiet-button download-button"
              href={downloadUrl}
              download
            >
              Download MP4
            </a>
          )}
          {task?.type === "export" && (
            <div className="processing-state">
              <span className="processing-message" role="status">
                <LoaderCircle
                  size={15}
                  className="loading-spinner"
                  aria-hidden="true"
                />
                {task.progress === null
                  ? "Uploading video…"
                  : `Exporting MP4… ${task.progress}%`}
              </span>
              <progress
                max={100}
                value={task.progress ?? undefined}
                aria-label="Export progress"
              />
            </div>
          )}
          {saveError && (
            <span className="processing-message processing-error" role="alert">
              {saveError}
            </span>
          )}
          {taskError && (
            <span className="processing-message processing-error" role="alert">
              {taskError}
            </span>
          )}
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
            analysis={
              task?.type === "detect"
                ? { subject: modeConfig.subject, progress: task.progress }
                : null
            }
            onDuration={setDuration}
            onTime={setTime}
            onSeek={seek}
            onOriginal={() => {
              setDrawing(false);
              setOriginal(!original);
            }}
            onSelect={selectRegion}
            onDraw={addRegion}
            onAdjust={(id, box) =>
              editRegion(id, (region) => updateRegionBox(region, time, box))
            }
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
            onToggle={(id) =>
              editRegion(id, (region) => ({
                ...region,
                enabled: !region.enabled,
              }))
            }
            onChange={(changes) => {
              if (selected)
                editRegion(selected.id, (region) => ({
                  ...region,
                  ...changes,
                }));
            }}
            onTrim={(edge, value) => {
              if (selected) trim(selected.id, edge, value);
            }}
            onKeyframe={toggleKeyframe}
            onDelete={() => {
              setRegions((current) =>
                current.filter((region) => region.id !== selectedId),
              );
              setHiddenOutlines((current) => new Set([...current].filter((id) => id !== selectedId)));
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
