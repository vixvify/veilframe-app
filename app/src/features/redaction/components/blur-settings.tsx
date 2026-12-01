import { Box, RectangleEllipsis, ScanFace, WandSparkles } from "lucide-react";
import type { BlurTarget, BlurTargets } from "../redaction";

const targetOptions = [
  { id: "faces", label: "Faces", Icon: ScanFace },
  { id: "plates", label: "License plates", Icon: RectangleEllipsis },
  { id: "objects", label: "Objects", Icon: Box },
] satisfies { id: BlurTarget; label: string; Icon: typeof Box }[];

type BlurSettingsProps = {
  targets: BlurTargets;
  strength: number;
  canStart: boolean;
  engineNotice: boolean;
  onTargetChange: (target: BlurTarget, selected: boolean) => void;
  onStrengthChange: (strength: number) => void;
  onStart: () => void;
};

export function BlurSettings({
  targets,
  strength,
  canStart,
  engineNotice,
  onTargetChange,
  onStrengthChange,
  onStart,
}: BlurSettingsProps) {
  return (
    <section className="workspace-card settings-card" aria-labelledby="settings-heading">
      <div className="card-heading">
        <h2 id="settings-heading">Blur settings</h2>
      </div>
      <div className="settings-content">
        <fieldset className="targets">
          <legend>Detect and blur</legend>
          {targetOptions.map(({ id, label, Icon }) => (
            <label className="target-row" key={id}>
              <span className="target-icon"><Icon size={17} strokeWidth={1.75} aria-hidden="true" /></span>
              <span className="target-name">{label}</span>
              <input
                className="target-toggle"
                type="checkbox"
                role="switch"
                checked={targets[id]}
                onChange={(event) => onTargetChange(id, event.currentTarget.checked)}
              />
              <span className="toggle-track" aria-hidden="true" />
            </label>
          ))}
        </fieldset>
        <div className="strength">
          <div className="strength-heading">
            <label htmlFor="blur-strength">Blur strength</label>
            <output htmlFor="blur-strength">{strength}%</output>
          </div>
          <input
            id="blur-strength"
            type="range"
            min={10}
            max={100}
            step={5}
            value={strength}
            aria-valuetext={`${strength}%`}
            onChange={(event) => onStrengthChange(event.currentTarget.valueAsNumber)}
          />
        </div>
        <div className="settings-action">
          <button className="process-button" type="button" disabled={!canStart} onClick={onStart}>
            <WandSparkles size={17} aria-hidden="true" />
            Blur video
          </button>
          {engineNotice && (
            <p className="engine-notice" role="status">The processing engine isn’t connected yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
