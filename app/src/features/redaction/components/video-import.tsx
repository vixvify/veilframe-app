import { FolderOpen, LockKeyhole, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { BrandMark } from "@/shared/components/brand-mark";
import { isSupportedVideo, videoAccept } from "../redaction";

export function VideoImport({ onOpen }: { onOpen: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function openFile(file?: File) {
    if (!file) return;
    if (isSupportedVideo(file)) {
      onOpen(file);
      return;
    }
    setError("Choose a non-empty MP4, MOV, or WebM video.");
  }

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  return (
    <div className="import-screen">
      <header className="import-header">
        <div className="editor-brand"><BrandMark />Veilframe</div>
        <div className="private-label"><LockKeyhole size={14} />On this device</div>
      </header>
      <main className="import-main">
        <h1>Video redaction</h1>
        <input
          ref={input}
          type="file"
          accept={videoAccept}
          aria-label="Choose video file"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            openFile(file);
          }}
        />
        <div
          className="import-drop"
          data-dragging={dragging || undefined}
          onDragEnter={onDragEnter}
          onDragLeave={onDragLeave}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            openFile(event.dataTransfer.files[0]);
          }}
        >
          <span className="import-icon"><Upload size={24} strokeWidth={1.6} /></span>
          <h2>Drop a video here</h2>
          <p>MP4, MOV, or WebM</p>
          <button className="editor-button primary-button" onClick={() => input.current?.click()}>
            <FolderOpen size={16} />
            Choose video
          </button>
        </div>
        {error && <p className="import-error" role="alert">{error}</p>}
      </main>
    </div>
  );
}
