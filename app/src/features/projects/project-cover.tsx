import { Film } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadProjectCover } from "./project-thumbnail";

export function ProjectCover({ id }: { id: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void loadProjectCover(id, controller.signal).then((image) => {
        if (!image || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(image);
        setUrl(objectUrl);
      }).catch(() => {});
    });
    observer.observe(target);

    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  return (
    <span className="project-cover" ref={element} aria-hidden="true">
      {url ? <img src={url} alt="" /> : <Film size={24} />}
    </span>
  );
}
