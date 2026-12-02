import { ArrowLeft, Download, LockKeyhole, ScanLine, SquareDashed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/shared/components/brand-mark";
import { EditorMonitor } from "./editor-monitor";
import { EditorTimeline } from "./editor-timeline";
import { RegionInspector } from "./region-inspector";
import { clamp, getRegionBox, isInRange, putKeyframe, updateRegionBox } from "../redaction";
import type { BlurRegion, RegionBox } from "../redaction";
import { getDownloadUrl, isExpiredJob, processVideo, uploadVideo } from "../redaction.api";

const centeredBox = { x: 0.38, y: 0.34, width: 0.24, height: 0.32 };

export function RedactionEditor({ file, onClose }: { file: File; onClose: () => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const nextRegion = useRef(1);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [regions, setRegions] = useState<BlurRegion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [original, setOriginal] = useState(false);
  const job = useRef<string | null>(null);
  const activeTask = useRef<AbortController | null>(null);
  const [hasDetected, setHasDetected] = useState(false);
  const [detectionNotice, setDetectionNotice] = useState("");
  const [taskMessage, setTaskMessage] = useState("");
  const [taskError, setTaskError] = useState("");
  const [download, setDownload] = useState<{ id: string; selection: BlurRegion[] } | null>(null);
  const selected = regions.find((region) => region.id === selectedId);
  const canExport = regions.some((region) => region.enabled && region.strength > 0);

  useEffect(() => () => activeTask.current?.abort(), []);

  async function runProcessing(operation: "detect" | "export") {
    if (activeTask.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeTask.current = controller;
    setTaskError("");
    if (operation === "export") setDownload(null);

    try {
      if (!job.current) {
        setTaskMessage("Uploading video…");
        const upload = await uploadVideo(file, signal);
        job.current = upload.id;
      }

      const id = job.current;
      const label = operation === "detect" ? "Detecting targets" : "Exporting video";
      setTaskMessage(`${label}…`);
      const result = await processVideo(id, operation, regions, signal, (progress) => {
        setTaskMessage(`${label}… ${progress}%`);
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
        setDownload({ id, selection: regions });
      }
    } catch (error) {
      if (!signal.aborted) {
        if (isExpiredJob(error)) job.current = null;
        setTaskError(error instanceof Error ? error.message : "Video processing failed.");
      }
    } finally {
      activeTask.current = null;
      if (!signal.aborted) setTaskMessage("");
    }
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
          <button
            className="editor-button quiet-button"
            disabled={!duration || Boolean(taskMessage) || hasDetected}
            onClick={() => void runProcessing("detect")}
          >
            <ScanLine size={16} />
            Detect targets
          </button>
          <button
            className="editor-button quiet-button"
            disabled={!canExport || Boolean(taskMessage)}
            onClick={() => void runProcessing("export")}
          >
            <Download size={16} />
            Export MP4
          </button>
          {download && download.selection === regions && (
            <a className="editor-button primary-button download-button" href={getDownloadUrl(download.id)} download>
              Download MP4
            </a>
          )}
          {taskMessage && <span className="processing-message" role="status">{taskMessage}</span>}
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
