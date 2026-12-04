import { Box, Diamond, Eye, EyeOff, Plus, RectangleEllipsis, ScanFace, SquareDashed, Trash2 } from "lucide-react";
import { useState } from "react";
import { blurScale, formatTime, keyframeTimeTolerance, isInRange, regionKinds } from "../redaction";
import { blurScaleLimits, regionKindSchema } from "../redaction.schemas";
import type { BlurRegion, RegionKind } from "../redaction";

type RegionChanges = Partial<Pick<BlurRegion, "name" | "kind" | "strength" | "width_scale" | "height_scale" | "enabled">>;

export const regionIcons = { face: ScanFace, plate: RectangleEllipsis, object: Box };

type RegionInspectorProps = {
  regions: BlurRegion[];
  selected?: BlurRegion;
  time: number;
  duration: number;
  detectionNotice: string;
  hiddenOutlines: ReadonlySet<string>;
  onToggleOutline: (id: string) => void;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onChange: (changes: RegionChanges) => void;
  onTrim: (edge: "start" | "end", value: number) => void;
  onKeyframe: () => void;
  onDelete: () => void;
};

function TimeField({ label, value, max, onCommit }: {
  label: string;
  value: number;
  max: number;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <label className="field time-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step="any"
        value={draft ?? String(Number(value.toFixed(3)))}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => {
          if (draft?.trim() && Number.isFinite(Number(draft))) onCommit(Number(draft));
          setDraft(null);
        }}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      />
    </label>
  );
}

export function RegionInspector({
  regions, selected, time, duration, detectionNotice, hiddenOutlines, onToggleOutline,
  onAdd, onSelect, onToggle, onChange,
  onTrim, onKeyframe, onDelete,
}: RegionInspectorProps) {
  const [filter, setFilter] = useState<RegionKind | "all">("all");
  const kinds = new Set(regions.map((region) => region.kind));
  const activeFilter = kinds.size > 1 && filter !== "all" && kinds.has(filter) ? filter : "all";
  const visible = regions.filter((region) => activeFilter === "all" || region.kind === activeFilter);
  const hasKeyframe = selected?.keyframes.some((frame) => Math.abs(frame.time - time) < keyframeTimeTolerance);
  const removableKeyframe = hasKeyframe && selected && selected.keyframes.length > 1;

  return (
    <aside className="editor-panel inspector-panel" aria-label="Blur targets">
      <div className="panel-bar">
        <h2>Targets <span className="panel-count">{regions.length}</span></h2>
        <button
          className="icon-control"
          aria-label="Add centered region"
          title="Add centered region"
          disabled={!duration}
          onClick={() => {
            setFilter("all");
            onAdd();
          }}
        >
          <Plus size={19} />
        </button>
      </div>
      {detectionNotice && (
        <p className="inspector-notice" role="status">{detectionNotice}</p>
      )}
      {kinds.size > 1 && (
        <div className="target-filters" role="group" aria-label="Filter by target type">
          {([
            ["all", "All"], ["face", "Faces"], ["plate", "Plates"], ["object", "Objects"],
          ] as const).filter(([id]) => id === "all" || kinds.has(id)).map(([id, label]) => (
            <button
              key={id}
              className="filter-button"
              aria-pressed={activeFilter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {visible.length ? (
        <ul className="region-list">
          {visible.map((region) => {
            const Icon = regionIcons[region.kind];
            const name = region.name || regionKinds[region.kind];
            const outlineVisible = !hiddenOutlines.has(region.id);
            const outlineAction = outlineVisible ? "Hide outline" : "Show outline";
            return (
              <li className="region-row" data-selected={region.id === selected?.id || undefined} key={region.id}>
                <button
                  className="region-select"
                  aria-pressed={region.id === selected?.id}
                  onClick={() => onSelect(region.id)}
                >
                  <span className="region-kind" data-kind={region.kind}><Icon size={15} /></span>
                  <span>{name}</span>
                </button>
                <button
                  className="icon-control region-outline-control"
                  aria-label={`${outlineAction} for ${name}`}
                  title={outlineAction}
                  data-hidden={!outlineVisible || undefined}
                  onClick={() => onToggleOutline(region.id)}
                >
                  <SquareDashed size={16} />
                </button>
                <button
                  className="icon-control region-visibility"
                  aria-label={`${region.enabled ? "Disable" : "Enable"} blur for ${name}`}
                  title={region.enabled ? "Disable blur" : "Enable blur"}
                  onClick={() => onToggle(region.id)}
                >
                  {region.enabled ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="targets-empty">{regions.length ? "No targets in this category." : "Draw a region in the preview to add a target."}</div>
      )}
      {selected && (
        <div className="region-properties" key={selected.id}>
          <div className="properties-heading">
            <h3>Region settings</h3>
            <button className="icon-control delete-control" aria-label="Delete selected region" onClick={onDelete}>
              <Trash2 size={16} />
            </button>
          </div>
          <div className="properties-fields">
            <label className="field">
              <span>Name</span>
              <input
                value={selected.name}
                maxLength={60}
                placeholder={regionKinds[selected.kind]}
                onChange={(event) => onChange({ name: event.currentTarget.value })}
              />
            </label>
            <label className="field">
              <span>Type</span>
              <select
                value={selected.kind}
                onChange={(event) => onChange({ kind: regionKindSchema.parse(event.currentTarget.value) })}
              >
                {Object.entries(regionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label className="field intensity-field">
            <span><span>Blur strength</span><output>{selected.strength}%</output></span>
            <input
              type="range"
              min={0}
              max={100}
              value={selected.strength}
              onChange={(event) => onChange({ strength: event.currentTarget.valueAsNumber })}
            />
          </label>
          {([["width_scale", "Blur width"], ["height_scale", "Blur height"]] as const).map(([axis, label]) => {
            const value = blurScale(selected, axis);
            return (
              <label className="field intensity-field" key={axis}>
                <span><span>{label}</span><output>{value}%</output></span>
                <input
                  type="range"
                  aria-label={label}
                  aria-valuetext={`${value}%`}
                  min={blurScaleLimits.min}
                  max={blurScaleLimits.max}
                  value={value}
                  onChange={(event) => onChange({ [axis]: event.currentTarget.valueAsNumber })}
                />
              </label>
            );
          })}
          <div className="properties-fields">
            <TimeField label="Start (s)" value={selected.start} max={duration} onCommit={(value) => onTrim("start", value)} />
            <TimeField label="End (s)" value={selected.end} max={duration} onCommit={(value) => onTrim("end", value)} />
          </div>
          <div className="keyframe-control">
            <button
              className="editor-button quiet-button"
              disabled={!isInRange(selected, time) || Boolean(hasKeyframe && !removableKeyframe)}
              onClick={onKeyframe}
              title={`At ${formatTime(time, true)}`}
            >
              <Diamond size={15} />
              {removableKeyframe ? "Remove keyframe" : "Add keyframe"}
            </button>
            <span aria-label={`${selected.keyframes.length} keyframes`}>{selected.keyframes.length}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
