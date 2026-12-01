import { useEffect, useState } from "react";
import { RedactionEditor } from "./redaction-editor";
import { VideoImport } from "./video-import";
import "./redaction-editor.css";

export function RedactionWorkspace() {
  const [file, setFile] = useState<File | null>(null);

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

  return file
    ? <RedactionEditor file={file} onClose={() => setFile(null)} />
    : <VideoImport onOpen={setFile} />;
}
