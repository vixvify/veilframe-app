import { useEffect, useState } from "react";
import { createProject, openProject } from "@/features/projects/project-store";
import type { OpenProject } from "@/features/projects/project-store";
import { RedactionEditor } from "./redaction-editor";
import { VideoImport } from "./video-import";
import type { AnalysisMode } from "../redaction";
import "./redaction-editor.css";

export function RedactionWorkspace() {
  const [project, setProject] = useState<OpenProject | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");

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

  async function loadProject(load: () => Promise<OpenProject>, errorMessage: string) {
    if (opening) return;
    setOpening(true);
    setError("");
    try {
      setProject(await load());
    } catch {
      setError(errorMessage);
    } finally {
      setOpening(false);
    }
  }

  function addVideo(file: File, mode: AnalysisMode) {
    void loadProject(() => createProject(file, mode), "Could not save this video. Check available local storage and try again.");
  }

  function selectProject(id: string) {
    void loadProject(() => openProject(id), "Could not open this project or its source video.");
  }

  return project
    ? <RedactionEditor key={project.summary.id} project={project} onClose={() => setProject(null)} />
    : <VideoImport onOpen={addVideo} onSelectProject={selectProject} opening={opening} projectError={error} />;
}
