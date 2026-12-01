import { ArrowLeft, LockKeyhole, ScanLine, SquareDashed } from "lucide-react";
import { useRef, useState } from "react";
import { BrandMark } from "@/shared/components/brand-mark";
import { EditorMonitor } from "./editor-monitor";
import { EditorTimeline } from "./editor-timeline";
import { RegionInspector } from "./region-inspector";
import { clamp, getRegionBox, isInRange, putKeyframe, updateRegionBox } from "../redaction";
import type { BlurRegion, RegionBox } from "../redaction";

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
  const [detectionNotice, setDetectionNotice] = useState(false);
  const selected = regions.find((region) => region.id === selectedId);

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
            disabled={!duration}
            onClick={() => setDetectionNotice(!detectionNotice)}
            aria-expanded={detectionNotice}
          >
            <ScanLine size={16} />
            Detect targets
          </button>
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
