import { useState } from "react";
import { BlurSettings } from "./blur-settings";
import { VideoPreview } from "./video-preview";
import { initialTargets, isSupportedVideo } from "../redaction";
import type { BlurTarget } from "../redaction";
import "./redaction-workspace.css";

export function RedactionWorkspace() {
  const [video, setVideo] = useState<File | null>(null);
  const [targets, setTargets] = useState(initialTargets);
  const [strength, setStrength] = useState(60);
  const [fileError, setFileError] = useState("");
  const [engineNotice, setEngineNotice] = useState(false);

  function selectVideo(file: File) {
    if (!isSupportedVideo(file)) {
      setFileError("Choose a non-empty MP4, MOV, or WebM video.");
      return;
    }

    setVideo(file);
    setFileError("");
    setEngineNotice(false);
  }

  function clearVideo() {
    setVideo(null);
    setFileError("");
    setEngineNotice(false);
  }

  function setTarget(target: BlurTarget, selected: boolean) {
    setTargets((current) => ({ ...current, [target]: selected }));
    setEngineNotice(false);
  }

  return (
    <div className="workspace">
      <VideoPreview
        video={video}
        error={fileError}
        onSelect={selectVideo}
        onClear={clearVideo}
      />
      <BlurSettings
        targets={targets}
        strength={strength}
        canStart={video !== null && Object.values(targets).some(Boolean)}
        engineNotice={engineNotice}
        onTargetChange={setTarget}
        onStrengthChange={setStrength}
        onStart={() => setEngineNotice(true)}
      />
    </div>
  );
}
