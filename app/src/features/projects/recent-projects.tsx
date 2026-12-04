import { Film } from "lucide-react";
import { useEffect, useState } from "react";
import { listProjects } from "./project-store";
import type { ProjectSummary } from "./project-store";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function RecentProjects({
  onOpen,
  disabled,
}: {
  onOpen: (id: string) => void;
  disabled: boolean;
}) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState(false);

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
          {projects?.map(({ id, name, updatedAt }) => (
            <li key={id}>
              <button
                className="project-card"
                title={name}
                onClick={() => onOpen(id)}
                disabled={disabled}
              >
                <Film size={22} aria-hidden="true" />
                <span className="project-card-details">
                  <strong>{name}</strong>
                  <time dateTime={new Date(updatedAt).toISOString()}>
                    {dateFormat.format(updatedAt)}
                  </time>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
