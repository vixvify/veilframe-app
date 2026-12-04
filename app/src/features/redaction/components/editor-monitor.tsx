import { Eye, EyeOff, LoaderCircle, Pause, Play, Scan, SkipBack, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject } from "react";
import { clamp, scaleBlurBox, formatTime, getRegionBox, isBlurEnabled, isInRange } from "../redaction";
import type { BlurRegion, RegionBox } from "../redaction";

type Point = { x: number; y: number };
type Bounds = { width: number; height: number };
type Gesture = {
  pointer: number;
  mode: "draw" | "move" | "resize";
  from: Point;
  region?: { id: string; box: RegionBox };
};

type EditorMonitorProps = {
  file: File;
  player: RefObject<HTMLVideoElement | null>;
  time: number;
  duration: number;
  drawing: boolean;
  original: boolean;
  regions: BlurRegion[];
  selectedId: string | null;
  hiddenOutlines: ReadonlySet<string>;
  analysis: { subject: string; progress: number | null } | null;
  onDuration: (duration: number) => void;
  onTime: (time: number) => void;
  onSeek: (time: number) => void;
  onOriginal: () => void;
  onSelect: (id: string) => void;
  onDraw: (box: RegionBox) => void;
  onAdjust: (id: string, box: RegionBox) => void;
};

const minimumSize = 0.015;
const durationProbe = 1e10;

function positionBox(box: RegionBox): CSSProperties {
  return {
    left: `${box.x * 100}%`,
    top: `${box.y * 100}%`,
    width: `${box.width * 100}%`,
    height: `${box.height * 100}%`,
  };
}

function boxFromPoints(from: Point, to: Point): RegionBox {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
}

function adjustBox(box: RegionBox, dx: number, dy: number, resize: boolean): RegionBox {
  return resize
    ? {
        ...box,
        width: clamp(box.width + dx, minimumSize, 1 - box.x),
        height: clamp(box.height + dy, minimumSize, 1 - box.y),
      }
    : {
        ...box,
        x: clamp(box.x + dx, 0, 1 - box.width),
        y: clamp(box.y + dy, 0, 1 - box.height),
      };
}

export function EditorMonitor({
  file, player, time, duration, drawing, original, regions, selectedId, hiddenOutlines, analysis,
  onDuration, onTime, onSeek, onOriginal, onSelect, onDraw, onAdjust,
}: EditorMonitorProps) {
  const monitor = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const probing = useRef(false);
  const [viewport, setViewport] = useState<Bounds | null>(null);
  const [videoSize, setVideoSize] = useState<Bounds | null>(null);
  const [draft, setDraft] = useState<RegionBox | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const element = monitor.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setViewport({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = player.current;
    if (!element) return;
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, player]);

  useEffect(() => {
    if (!playing) return;
    let animation: number;
    function sync() {
      if (player.current) onTime(player.current.currentTime);
      animation = requestAnimationFrame(sync);
    }
    animation = requestAnimationFrame(sync);
    return () => cancelAnimationFrame(animation);
  }, [playing, player, onTime]);

  const togglePlayback = useCallback(() => {
    const video = player.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => setError("This video couldn’t be played."));
    } else {
      video.pause();
    }
  }, [player]);

  function coordinates(event: { clientX: number; clientY: number }): Point | null {
    const rect = layer.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return null;
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function begin(
    event: PointerEvent<HTMLElement>,
    mode: Gesture["mode"],
    region?: Gesture["region"],
  ) {
    if (event.button !== 0 || gesture.current) return;
    const from = coordinates(event);
    if (!from) return;
    event.stopPropagation();
    player.current?.pause();
    if (region) onSelect(region.id);
    gesture.current = { pointer: event.pointerId, mode, from, region };
    layer.current?.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (active?.pointer !== event.pointerId) return;
    const point = coordinates(event);
    if (!point) return;

    if (active.region) {
      const box = adjustBox(
        active.region.box,
        point.x - active.from.x,
        point.y - active.from.y,
        active.mode === "resize",
      );
      onAdjust(active.region.id, box);
    } else {
      setDraft(boxFromPoints(active.from, point));
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const active = gesture.current;
    if (active?.pointer !== event.pointerId) return;
    gesture.current = null;
    setDraft(null);
    const point = coordinates(event);
    if (!commit || !point || active.mode !== "draw") return;
    const box = boxFromPoints(active.from, point);
    if (box.width >= minimumSize && box.height >= minimumSize) onDraw(box);
  }

  function adjustWithKeys(event: KeyboardEvent<HTMLButtonElement>, region: BlurRegion, box: RegionBox) {
    if (!["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    player.current?.pause();
    onSelect(region.id);
    const step = 0.01;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    onAdjust(region.id, adjustBox(box, dx, dy, event.shiftKey));
  }

  const scale = videoSize && viewport
    ? Math.min(viewport.width / videoSize.width, viewport.height / videoSize.height)
    : 0;
  const frame = videoSize && scale
    ? { width: videoSize.width * scale, height: videoSize.height * scale }
    : undefined;
  const canPlay = Boolean(frame);

  useEffect(() => {
    if (!canPlay) return;

    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== " " || event.defaultPrevented || event.isComposing) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest("input, textarea, select, [role='textbox'], [role='combobox']") ||
        (!target.closest(".timeline-panel") && target.closest("button:focus-visible, a[href]:focus-visible, summary:focus-visible"))
      )) return;

      event.preventDefault();
      if (!event.repeat) togglePlayback();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canPlay, togglePlayback]);

  const visibleRegions = original ? [] : regions.filter((region) => isInRange(region, time));
  const boxes = visibleRegions.map((region) => {
    const box = getRegionBox(region, time);
    return { region, box, mask: scaleBlurBox(box, region) };
  });
  const outlines = boxes.filter(({ region }) => !hiddenOutlines.has(region.id));

  return (
    <section className="editor-panel monitor-panel" aria-label="Video preview">
      <div className="panel-bar">
        <h2>Preview</h2>
        <button className="editor-button quiet-button" aria-pressed={original} onClick={onOriginal}>
          {original ? <EyeOff size={16} /> : <Eye size={16} />}
          {original ? "Original" : "Edited"}
        </button>
      </div>
      <div className="monitor-stage" ref={monitor}>
        <div className="video-frame" style={frame} data-ready={Boolean(frame)}>
          <video
            ref={player}
            preload="auto"
            playsInline
            muted={muted}
            aria-label="Source video"
            onLoadedMetadata={({ currentTarget: video }) => {
              setVideoSize({ width: video.videoWidth, height: video.videoHeight });
              if (Number.isFinite(video.duration)) {
                onDuration(video.duration);
              } else if (video.duration === Infinity) {
                probing.current = true;
                video.currentTime = durationProbe;
              }
            }}
            onDurationChange={({ currentTarget: video }) => {
              if (!probing.current && Number.isFinite(video.duration)) onDuration(video.duration);
            }}
            onSeeked={({ currentTarget: video }) => {
              if (probing.current) {
                probing.current = false;
                const length = Number.isFinite(video.duration) ? video.duration : video.currentTime;
                if (length > 0 && length < durationProbe) onDuration(length);
                video.currentTime = 0;
                return;
              }
              onTime(video.currentTime);
            }}
            onTimeUpdate={({ currentTarget: video }) => {
              if (!probing.current) onTime(video.currentTime);
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setError("This video can’t be previewed on this device.")}
          />
          {frame && (
            <div
              ref={layer}
              className="region-layer"
              data-drawing={drawing || undefined}
              onPointerDown={(event) => { if (drawing) begin(event, "draw"); }}
              onPointerMove={move}
              onPointerUp={(event) => finish(event, true)}
              onPointerCancel={(event) => finish(event, false)}
              onLostPointerCapture={(event) => finish(event, false)}
            >
              {boxes.map(({ region, mask }) => isBlurEnabled(region) && (
                <div
                  key={region.id}
                  className="region-blur"
                  data-region-id={region.id}
                  style={{ ...positionBox(mask), backdropFilter: `blur(${region.strength * (frame?.width ?? 0) / 2000}px)` }}
                />
              ))}
              {outlines.map(({ region, box, mask }) => box !== mask && (
                <div
                  className="region-padding-outline"
                  data-kind={region.kind}
                  key={region.id}
                  style={positionBox(mask)}
                />
              ))}
              {outlines.map(({ region, box }) => (
                <div
                  className="region-outline"
                  data-kind={region.kind}
                  data-selected={region.id === selectedId || undefined}
                  key={region.id}
                  style={positionBox(box)}
                >
                  <button
                    className="region-hitbox"
                    aria-label={`Select ${region.name || "region"} in preview`}
                    title="Drag to move. Use arrow keys to move or Shift + arrow keys to resize."
                    tabIndex={drawing ? -1 : 0}
                    onPointerDown={(event) => { if (!drawing) begin(event, "move", { id: region.id, box }); }}
                    onClick={() => onSelect(region.id)}
                    onKeyDown={(event) => adjustWithKeys(event, region, box)}
                  />
                  {region.id === selectedId && !drawing && (
                    <span
                      className="region-resize"
                      aria-hidden="true"
                      onPointerDown={(event) => begin(event, "resize", { id: region.id, box })}
                    />
                  )}
                </div>
              ))}
              {draft && <div className="region-draft" style={positionBox(draft)} />}
            </div>
          )}
        </div>
        {drawing && <p className="monitor-message" role="status">Drag a box around the target.</p>}
        {analysis && (
          <div className="analysis-overlay">
            <div className="analysis-card">
              <span className="analysis-spinner">
                <LoaderCircle size={26} className="loading-spinner" aria-hidden="true" />
              </span>
              <div className="analysis-status" role="status">
                <strong>{analysis.progress === null ? "Uploading video" : `Analyzing ${analysis.subject}`}</strong>
                <span>
                  {analysis.progress === null
                    ? `Preparing to analyze ${analysis.subject}`
                    : analysis.progress === 0 ? "Preparing video and models" : `${analysis.progress}% complete`}
                </span>
              </div>
              <progress value={analysis.progress || undefined} max={100} aria-label="Analysis progress" />
            </div>
          </div>
        )}
        {!frame && !error && !analysis && <p className="monitor-message" role="status">Loading video…</p>}
        {error && <p className="monitor-message" role="alert">{error}</p>}
      </div>
      <div className="transport">
        <span className="timecode">{formatTime(time, true)} <span>/ {formatTime(duration, true)}</span></span>
        <div className="transport-controls">
          <button className="icon-control" aria-label="Go to start" disabled={!duration} onClick={() => onSeek(0)}>
            <SkipBack size={16} />
          </button>
          <button
            className="icon-control play-control"
            aria-label={playing ? "Pause" : "Play"}
            aria-keyshortcuts="Space"
            disabled={!canPlay}
            onClick={togglePlayback}
          >
            {playing ? <Pause size={17} /> : <Play size={17} />}
          </button>
          <button className="icon-control" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
        </div>
        <span className="frame-size">{videoSize ? `${videoSize.width} × ${videoSize.height}` : <Scan size={16} />}</span>
      </div>
    </section>
  );
}
