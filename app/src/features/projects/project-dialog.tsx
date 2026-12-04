import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { projectNameLimit } from "./project-store";

export function ProjectDialog({ action, name, onCancel, onConfirm }: {
  action: "rename" | "delete";
  name: string;
  onCancel: () => void;
  onConfirm: (value: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rename = action === "rename";

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (rename) input.current?.select();
    else cancel.current?.focus();
  }, [rename]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onConfirm(value);
    } catch {
      setError(rename ? "Could not rename this project." : "Could not delete this project.");
      setSaving(false);
    }
  }

  return (
    <dialog
      className="project-dialog"
      ref={dialog}
      aria-labelledby="project-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
    >
      <form onSubmit={(event) => void submit(event)}>
        <h2 id="project-dialog-title">{rename ? "Rename project" : "Delete project?"}</h2>
        {rename ? (
          <label className="field">
            <span>Project name</span>
            <input
              ref={input}
              required
              maxLength={projectNameLimit}
              value={value}
              onChange={(event) => setValue(event.currentTarget.value)}
              disabled={saving}
            />
          </label>
        ) : (
          <p>The saved video and edits for <strong>{name}</strong> will be removed from Veilframe.</p>
        )}
        {error && <p className="import-error" role="alert">{error}</p>}
        <div className="project-dialog-buttons">
          <button className="editor-button quiet-button" type="button" ref={cancel} onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button
            className={rename ? "editor-button primary-button" : "editor-button quiet-button project-confirm project-danger"}
            type="submit"
            disabled={saving || (rename && (!value.trim() || value.trim().length > projectNameLimit))}
          >
            {rename ? "Save" : "Delete"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
