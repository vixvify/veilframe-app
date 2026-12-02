import { Film, Layers } from "lucide-react";
import { formatTime, regionKinds } from "../redaction";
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
};

export function EditorTimeline({ name, regions, selectedId, duration, time, onSeek, onSelect }: EditorTimelineProps) {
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
