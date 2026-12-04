import { useEffect, useRef, useState } from "react";
import { saveProject } from "./project-store";
import type { OpenProject, ProjectEditorState } from "./project-store";

const autosaveDelayMs = 250;

export function useProjectAutosave(project: OpenProject, editor: ProjectEditorState) {
  const saved = useRef<ProjectEditorState | null>(null);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (saved.current === null) {
      saved.current = editor;
      return;
    }
    if (saved.current === editor) return;

    const timer = window.setTimeout(() => {
      void flush().catch(() => {});
    }, autosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [editor]);

  async function flush() {
    const operation = pending.current.catch(() => {}).then(async () => {
      if (saved.current === editor) return;
      await saveProject(project.summary.id, editor);
      saved.current = editor;
    });
    pending.current = operation;
    try {
      await operation;
      setSaveError("");
    } catch (error) {
      setSaveError("Your changes could not be saved. Check available storage and try again.");
      throw error;
    }
  }

  return { flush, saveError };
}
