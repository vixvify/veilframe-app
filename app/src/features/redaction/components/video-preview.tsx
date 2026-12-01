import { Film, FolderOpen, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { formatVideoSize, videoAccept } from "../redaction";

type VideoPreviewProps = {
  video: File | null;
  error: string;
  onSelect: (file: File) => void;
  onClear: () => void;
};

function LocalPlayer({ file }: { file: File }) {
  const player = useRef<HTMLVideoElement>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);

  useEffect(() => {
    const element = player.current;
    if (!element) return;

    const url = URL.createObjectURL(file);
    element.src = url;

    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <>
      <video
        ref={player}
        controls
        playsInline
        preload="metadata"
        aria-label="Video preview"
        onError={() => setFailedFile(file)}
      />
      {failedFile === file && (
        <p className="player-error" role="status">
          This video can’t be previewed on this device.
        </p>
      )}
    </>
  );
}

export function VideoPreview({ video, error, onSelect, onClear }: VideoPreviewProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    function preventFileNavigation(event: globalThis.DragEvent) {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    }

    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  function enterStage(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }

  function leaveStage(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function dropVideo(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);

    const file = event.dataTransfer.files[0];
    if (file) onSelect(file);
  }

  function clearAndFocus() {
    onClear();
    requestAnimationFrame(() => document.getElementById("choose-video")?.focus());
  }

  return (
    <section className="workspace-card preview-card" aria-labelledby="preview-heading">
      <div className="card-heading">
        <h2 id="preview-heading">Preview</h2>
        {video && (
          <button className="text-button" type="button" onClick={() => fileInput.current?.click()}>
            Replace video
          </button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept={videoAccept}
        aria-label="Choose video file"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onSelect(file);
        }}
      />
      <div
        className={video ? "preview-stage has-video" : "preview-stage"}
        data-dragging={dragging || undefined}
        onDragEnter={enterStage}
        onDragLeave={leaveStage}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={dropVideo}
      >
        {video ? (
          <LocalPlayer file={video} />
        ) : (
          <div className="drop-content">
            <div className="drop-icon">
              <Upload size={24} strokeWidth={1.65} aria-hidden="true" />
            </div>
            <p className="drop-title">Drop a video here</p>
            <p className="drop-formats">MP4, MOV, or WebM</p>
            <button
              id="choose-video"
              className="choose-button"
              type="button"
              onClick={() => fileInput.current?.click()}
            >
              <FolderOpen size={16} aria-hidden="true" />
              Choose video
            </button>
          </div>
        )}
        {video && dragging && <div className="drop-overlay">Drop to replace video</div>}
      </div>
      {video && (
        <div className="file-row">
          <Film size={18} aria-hidden="true" />
          <span className="file-name" title={video.name}>{video.name}</span>
          <span className="file-size">{formatVideoSize(video.size)}</span>
          <button className="icon-button" type="button" onClick={clearAndFocus} aria-label="Remove video">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {error && <p className="file-error" role="alert">{error}</p>}
    </section>
  );
}
