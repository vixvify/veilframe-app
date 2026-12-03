import { useEffect, useState } from "react";
import { RedactionEditor } from "./redaction-editor";
import { VideoImport } from "./video-import";
import type { AnalysisMode } from "../redaction";
import "./redaction-editor.css";

export function RedactionWorkspace() {
  const [video, setVideo] = useState<{ file: File; mode: AnalysisMode } | null>(null);

  useEffect(() => {
    function preventFileNavigation(event: DragEvent) {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    }

    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  return video
    ? <RedactionEditor file={video.file} initialMode={video.mode} onClose={() => setVideo(null)} />
    : <VideoImport onOpen={(file, mode) => setVideo({ file, mode })} />;
}
