import { Film, Layers } from "lucide-react";
import { useRef } from "react";
import { formatTime, minimumRegionDuration, regionKinds } from "../redaction";
import type { BlurRegion } from "../redaction";
import { regionIcons } from "./region-inspector";

type EditorTimelineProps = {
  name: string;
  regions: BlurRegion[];
  selectedId: string | null;
  duration: number;
  time: number;
  onSeek: (time: number) => void;
  onSelect: (id: string) => void;
  onTrim: (id: string, edge: "start" | "end", time: number) => void;
};

export function EditorTimeline({ name, regions, selectedId, duration, time, onSeek, onSelect, onTrim }: EditorTimelineProps) {
  const drag = useRef<{ pointerId: number; x: number; time: number } | null>(null);
  const percent = (value: number) => `${duration ? Math.min(100, value / duration * 100) : 0}%`;
  const tickCount = duration <= 4 ? 3 : 6;
  const ticks = Array.from({ length: tickCount }, (_, index) => duration * index / (tickCount - 1));

  return (
    <section className="editor-panel timeline-panel" aria-label="Timeline">
      <div className="panel-bar">
        <h2><Layers size={16} />Timeline</h2>
        <span className="timeline-duration">{formatTime(duration, true)}</span>
      </div>
      <div className="timeline-grid">
        <span className="timeline-labels-header">Tracks</span>
        <div className="timeline-ruler">
          {ticks.map((tick, index) => <span key={index}>{formatTime(tick, duration <= 4)}</span>)}
          <input
            className="timeline-seek"
            type="range"
            aria-label="Playhead"
            aria-valuetext={formatTime(time, true)}
            min={0}
            max={duration || 1}
            step="any"
            value={Math.min(time, duration)}
            disabled={!duration}
            onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
          />
        </div>
        <div className="track-label" title={name}><Film size={15} /><span>{name}</span></div>
        <div className="track-rail">
          <div className="source-clip">Video</div>
          <span className="track-playhead" style={{ left: percent(time) }} />
        </div>
        {regions.map((region) => {
          const name = region.name || regionKinds[region.kind];
          const Icon = regionIcons[region.kind];
          return (
            <div className="track-row" key={region.id}>
              <button
                className="track-label track-label-button"
                title={name}
                aria-label={`Select ${name} track`}
                onClick={() => onSelect(region.id)}
              >
                <Icon size={15} />
                <span>{name}</span>
              </button>
              <div className="track-rail">
                <button
                  className="region-clip"
                  data-kind={region.kind}
                  data-selected={region.id === selectedId || undefined}
                  data-disabled={!region.enabled || undefined}
                  style={{ left: percent(region.start), width: percent(region.end - region.start) }}
                  title={`${name} · ${formatTime(region.start, true)}–${formatTime(region.end, true)}`}
                  aria-label={`Select ${name} clip`}
                  aria-pressed={region.id === selectedId}
                  onClick={() => onSelect(region.id)}
                >
                  <span>{name}</span>
                </button>
                {duration > 0 && (["start", "end"] as const).map((edge) => {
                  const value = region[edge];
                  const minSpan = Math.min(minimumRegionDuration, duration);
                  const min = edge === "start" ? 0 : Math.min(duration, region.start + minSpan);
                  const max = edge === "start" ? Math.max(0, region.end - minSpan) : duration;
                  return (
                    <button
                      key={edge}
                      type="button"
                      className="clip-trim"
                      data-edge={edge}
                      data-kind={region.kind}
                      data-selected={region.id === selectedId || undefined}
                      style={{ left: percent(value) }}
                      role="slider"
                      aria-label={`Trim ${name} ${edge}`}
                      aria-valuemin={min}
                      aria-valuemax={max}
                      aria-valuenow={value}
                      aria-valuetext={formatTime(value, true)}
                      onPointerDown={(event) => {
                        if (event.button !== 0 || drag.current) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = { pointerId: event.pointerId, x: event.clientX, time: value };
                        if (region.id !== selectedId) onSelect(region.id);
                      }}
                      onPointerMove={(event) => {
                        if (drag.current?.pointerId !== event.pointerId) return;
                        const width = event.currentTarget.parentElement?.getBoundingClientRect().width;
                        if (width) onTrim(region.id, edge, drag.current.time + (event.clientX - drag.current.x) * duration / width);
                      }}
                      onLostPointerCapture={(event) => {
                        if (drag.current?.pointerId === event.pointerId) drag.current = null;
                      }}
                      onKeyDown={(event) => {
                        const step = event.shiftKey ? 1 : 0.1;
                        const next = {
                          ArrowLeft: value - step, ArrowDown: value - step,
                          ArrowRight: value + step, ArrowUp: value + step, Home: min, End: max,
                        }[event.key];
                        if (next === undefined) return;
                        event.preventDefault();
                        if (region.id !== selectedId) onSelect(region.id);
                        onTrim(region.id, edge, next);
                      }}
                    />
                  );
                })}
                {region.id === selectedId && region.keyframes.map((frame, index) => {
                  const stride = Math.ceil(region.keyframes.length / 80);
                  if (index % stride || frame.time < region.start || frame.time > region.end) return null;
                  return <span key={frame.time} className="track-keyframe" style={{ left: percent(frame.time) }} />;
                })}
                <span className="track-playhead" style={{ left: percent(time) }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
