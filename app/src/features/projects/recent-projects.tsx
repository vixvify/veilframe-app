import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { ProjectCover } from "./project-cover";
import { ProjectDialog } from "./project-dialog";
import { useEffect, useState } from "react";
import { deleteProject, listProjects, renameProject } from "./project-store";
import type { ProjectSummary } from "./project-store";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

type ProjectAction = { type: "rename" | "delete"; project: ProjectSummary };

export function RecentProjects({
  onOpen,
  disabled,
}: {
  onOpen: (id: string) => void;
  disabled: boolean;
}) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [action, setAction] = useState<ProjectAction | null>(null);

  useEffect(() => {
    let current = true;
    listProjects()
      .then((items) => {
        if (current) setProjects(items);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, []);

  async function applyAction(value: string) {
    if (!action) return;
    const id = action.project.id;
    if (action.type === "rename") {
      const name = await renameProject(id, value);
      setProjects((items) => items?.map((project) => project.id === id ? { ...project, name } : project) ?? null);
    } else {
      await deleteProject(id);
      setProjects((items) => items?.filter((project) => project.id !== id) ?? null);
    }
    setAction(null);
  }

  return (
    <section
      className="recent-projects"
      aria-labelledby="recent-projects-title"
      aria-busy={!projects && !error}
    >
      <h2 id="recent-projects-title">Recent projects</h2>
      {error && <p role="alert">Could not load local projects.</p>}
      {!projects && !error && <p role="status">Loading projects…</p>}
      {projects?.length === 0 && <p>No projects yet.</p>}
      {Boolean(projects?.length) && (
        <ul className="project-list">
          {projects?.map((project) => {
            const { id, name, updatedAt } = project;
            return (
              <li key={id} className="project-list-item">
                <button
                  className="project-card"
                  title={name}
                  onClick={() => onOpen(id)}
                  disabled={disabled}
                >
                  <ProjectCover id={id} />
                  <span className="project-card-details">
                    <strong>{name}</strong>
                    <time dateTime={new Date(updatedAt).toISOString()}>
                      {dateFormat.format(updatedAt)}
                    </time>
                  </span>
                </button>
                <details
                  className="project-actions"
                  name="project-actions"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                  }}
                >
                  <summary
                    className="icon-control project-actions-toggle"
                    aria-label={`Actions for ${name}`}
                    title="Project actions"
                    aria-disabled={disabled || undefined}
                    onClick={(event) => { if (disabled) event.preventDefault(); }}
                  >
                    <Ellipsis size={18} aria-hidden="true" />
                  </summary>
                  <div className="project-actions-list">
                    <button type="button" onClick={(event) => {
                      event.currentTarget.closest("details")?.removeAttribute("open");
                      setAction({ type: "rename", project });
                    }}>
                      <Pencil size={15} />Rename
                    </button>
                    <button type="button" className="project-danger" onClick={(event) => {
                      event.currentTarget.closest("details")?.removeAttribute("open");
                      setAction({ type: "delete", project });
                    }}>
                      <Trash2 size={15} />Delete
                    </button>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {action && (
        <ProjectDialog
          action={action.type}
          name={action.project.name}
          onCancel={() => setAction(null)}
          onConfirm={applyAction}
        />
      )}
    </section>
  );
}
