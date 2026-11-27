import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  Aperture,
  Download,
  Images,
  SlidersHorizontal,
  SwitchCamera,
  Trash2,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import { coverMap, frameToView, pointVisible, viewToFrame, type CoverMap } from "@/lib/cover-map";
import { findLaserDot, type LaserMode } from "@/lib/laser-detect";
import { renderMarkedFrame, shareOrDownload, shotFilename, type NormPoint } from "@/lib/render-shot";
import { addShot, deleteShot, listShots, type Shot } from "@/lib/shots-db";
import { paintLaserDot, paintWorkshop } from "@/lib/workshop-scene";

type Phase = "gate" | "live" | "demo";
type Facing = "environment" | "user";
type Mark = NormPoint & { id: string };
type Candidate = { x: number; y: number; p: number };

const HOLD_MS = 620;
const GAP_MS = 200;
const MODES: { id: LaserMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "red", label: "Rojo" },
  { id: "green", label: "Verde" },
];
const LEVELS: { id: string; label: string; strictness: number }[] = [
  { id: "alta", label: "Alta", strictness: 0.15 },
  { id: "media", label: "Media", strictness: 0.45 },
  { id: "baja", label: "Baja", strictness: 0.72 },
];

const EMPTY_MAP: CoverMap = { renderW: 0, renderH: 0, offsetX: 0, offsetY: 0 };

type ExtraCaps = {
  torch?: boolean;
  focusMode?: string[];
  pointsOfInterest?: boolean;
};

function capsOf(track: MediaStreamTrack): ExtraCaps {
  const reader = (track as MediaStreamTrack & { getCapabilities?: () => ExtraCaps }).getCapabilities;
  if (!reader) return {};
  try {
    return reader.call(track) ?? {};
  } catch {
    return {};
  }
}

function cameraError(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Permiso de cámara bloqueado. Habilitalo en el navegador y volvé a intentar.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "No encontré una cámara para usar.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "No se pudo abrir la cámara.";
}

export function PuntoApp() {
  const [phase, setPhase] = useState<Phase>("gate");
  const [facing, setFacing] = useState<Facing>("environment");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [status, setStatus] = useState("Apuntá el láser");
  const [mode, setMode] = useState<LaserMode>("auto");
  const [level, setLevel] = useState("media");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [shots, setShots] = useState<Shot[]>([]);
  const [torchOn, setTorchOn] = useState(false);
  const [torchOk, setTorchOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);
  const [focus, setFocus] = useState<{ x: number; y: number; key: number } | null>(null);
  const [map, setMap] = useState<CoverMap>(EMPTY_MAP);
  const [stageBox, setStageBox] = useState({ w: 0, h: 0 });
  const [videoReady, setVideoReady] = useState(false);
  const [streamToken, setStreamToken] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const laserRef = useRef({ on: false, x: 0.5, y: 0.5 });
  const marksRef = useRef<Mark[]>([]);
  const optionsRef = useRef({ mode: "auto" as LaserMode, strictness: 0.45 });
  const phaseRef = useRef<Phase>("gate");
  const statusRef = useRef(status);
  const noticeUntil = useRef(0);

  marksRef.current = marks;
  phaseRef.current = phase;
  statusRef.current = status;
  optionsRef.current = {
    mode,
    strictness: LEVELS.find((item) => item.id === level)?.strictness ?? 0.45,
  };

  useEffect(() => {
    let cancel = false;
    listShots()
      .then((rows) => {
        if (!cancel) setShots(rows);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || phase === "gate") return;

    const fit = () => {
      const elW = stage.clientWidth;
      const elH = stage.clientHeight;
      if (phase === "demo") {
        const canvas = canvasRef.current;
        if (canvas && elW > 0 && elH > 0) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const bw = Math.max(1, Math.round(elW * dpr));
          const bh = Math.max(1, Math.round(elH * dpr));
          if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw;
            canvas.height = bh;
            const bg = bgRef.current ?? document.createElement("canvas");
            bg.width = bw;
            bg.height = bh;
            const ctx = bg.getContext("2d");
            if (ctx) paintWorkshop(ctx, bw, bh);
            bgRef.current = bg;
            const view = canvas.getContext("2d");
            if (view) view.drawImage(bg, 0, 0);
          }
        }
      }
      const video = videoRef.current;
      const srcW = phase === "live" && video?.videoWidth ? video.videoWidth : elW;
      const srcH = phase === "live" && video?.videoHeight ? video.videoHeight : elH;
      setStageBox({ w: elW, h: elH });
      setMap(coverMap(elW, elH, srcW || 1, srcH || 1));
    };

    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    const video = videoRef.current;
    video?.addEventListener("loadedmetadata", fit);
    return () => {
      ro.disconnect();
      video?.removeEventListener("loadedmetadata", fit);
    };
  }, [phase]);

  useEffect(() => {
    if (phase === "gate") return;
    const buf = document.createElement("canvas");
    const bufCtx = buf.getContext("2d", { willReadFrequently: true });
    if (!bufCtx) return;

    let raf = 0;
    let last = 0;
    let track: { x: number; y: number; since: number; lastSeen: number; n: number } | null = null;
    let cooldown: { x: number; y: number } | null = null;
    let stopped = false;

    const say = (next: string) => {
      if (Date.now() < noticeUntil.current) return;
      if (statusRef.current !== next) setStatus(next);
    };

    const sample = (source: CanvasImageSource, sw: number, sh: number) => {
      if (sw < 2 || sh < 2) return null;
      const scale = Math.min(1, 1280 / Math.max(sw, sh));
      const targetW = Math.max(2, Math.round(sw * scale));
      const targetH = Math.max(2, Math.round(sh * scale));
      if (buf.width !== targetW || buf.height !== targetH) {
        buf.width = targetW;
        buf.height = targetH;
      }
      bufCtx.imageSmoothingEnabled = scale < 1;
      bufCtx.drawImage(source, 0, 0, targetW, targetH);
      const image = bufCtx.getImageData(0, 0, targetW, targetH);
      return findLaserDot(image.data, targetW, targetH, optionsRef.current);
    };

    const frame = (now: number) => {
      if (stopped) return;
      raf = window.requestAnimationFrame(frame);
      if (now - last < 90) return;
      last = now;
      if (document.hidden) return;

      let hit: { x: number; y: number } | null = null;
      if (phaseRef.current === "demo") {
        const canvas = canvasRef.current;
        const bg = bgRef.current;
        if (canvas && bg) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
            const laser = laserRef.current;
            if (laser.on) {
              paintLaserDot(
                ctx,
                laser.x * canvas.width,
                laser.y * canvas.height,
                canvas.width,
                optionsRef.current.mode === "green" ? "green" : "red",
              );
            }
            hit = sample(canvas, canvas.width, canvas.height);
          }
        }
      } else {
        const video = videoRef.current;
        if (video && video.videoWidth > 0) hit = sample(video, video.videoWidth, video.videoHeight);
      }

      if (cooldown) {
        if (!hit || Math.hypot(hit.x - cooldown.x, hit.y - cooldown.y) > 0.055) cooldown = null;
        else {
          setCandidate(null);
          return;
        }
      }

      if (!hit) {
        if (track && now - track.lastSeen < GAP_MS) {
          const p = Math.min(1, (now - track.since) / HOLD_MS);
          setCandidate({ x: track.x, y: track.y, p });
          say("Sostené el láser");
          return;
        }
        track = null;
        setCandidate(null);
        say(marksRef.current.length ? "Listo para guardar" : "Buscando láser");
        return;
      }

      if (!track || Math.hypot(hit.x - track.x, hit.y - track.y) > 0.04) {
        track = { x: hit.x, y: hit.y, since: now, lastSeen: now, n: 1 };
      } else {
        track.x = track.x * 0.55 + hit.x * 0.45;
        track.y = track.y * 0.55 + hit.y * 0.45;
        track.lastSeen = now;
        track.n += 1;
      }

      const p = Math.min(1, (now - track.since) / HOLD_MS);
      setCandidate({ x: track.x, y: track.y, p });
      say("Sostené el láser");

      if (p >= 1 && track.n >= 4) {
        const x = track.x;
        const y = track.y;
        const dup = marksRef.current.some((mark) => Math.hypot(mark.x - x, mark.y - y) < 0.03);
        cooldown = { x, y };
        track = null;
        setCandidate(null);
        if (!dup) {
          setMarks((prev) => [...prev, { id: crypto.randomUUID(), x, y }]);
          noticeUntil.current = Date.now() + 900;
          setStatus("Marcado");
          navigator.vibrate?.(28);
        }
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
    };
  }, [phase]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (phase !== "live" || !video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
    return () => {
      video.srcObject = null;
    };
  }, [phase, streamToken]);

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setTorchOn(false);
    setTorchOk(false);
    setVideoReady(false);
  }

  async function tune(stream: MediaStream) {
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    const caps = capsOf(track);
    setTorchOk(Boolean(caps.torch));
    if (caps.focusMode?.includes("continuous")) {
      try {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] });
      } catch {
        /* el navegador sigue con el enfoque que ya tenía */
      }
    }
  }

  async function openCamera(nextFacing: Facing) {
    setError(null);
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      setStreamToken((token) => token + 1);
      setFacing(nextFacing);
      setTorchOn(false);
      setMarks([]);
      setCandidate(null);
      noticeUntil.current = 0;
      setStatus("Buscando láser");
      setPhase("live");
      await tune(stream);
    } catch (err) {
      setError(cameraError(err));
    } finally {
      setBusy(false);
    }
  }

  function startDemo() {
    stopStream();
    setError(null);
    setMarks([]);
    setCandidate(null);
    setStatus("Mantené presionado");
    setPhase("demo");
  }

  function closeTool() {
    stopStream();
    laserRef.current = { on: false, x: 0.5, y: 0.5 };
    setMarks([]);
    setCandidate(null);
    setSettingsOpen(false);
    setPhase("gate");
  }

  function announce(text: string, ms = 1800) {
    noticeUntil.current = Date.now() + ms;
    setStatus(text);
  }

  function setLaser(event: ReactPointerEvent, on: boolean) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    laserRef.current = {
      on,
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  }

  async function focusAt(event: ReactPointerEvent) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    setFocus({ x: localX, y: localY, key: Date.now() });
    const norm = viewToFrame(localX, localY, map);
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const caps = capsOf(track);
    const advanced: Record<string, unknown>[] = [];
    const x = Math.min(1, Math.max(0, norm.x));
    const y = Math.min(1, Math.max(0, norm.y));
    if (caps.pointsOfInterest) advanced.push({ pointsOfInterest: [{ x, y }] });
    if (caps.focusMode?.includes("single-shot")) advanced.push({ focusMode: "single-shot" });
    else if (caps.focusMode?.includes("continuous")) advanced.push({ focusMode: "continuous" });
    if (!advanced.length) return;
    try {
      await track.applyConstraints({ advanced } as MediaTrackConstraints);
      announce("Enfocando", 900);
    } catch {
      announce("La cámara no dejó enfocar ahí", 1400);
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      announce("Linterna no disponible", 1400);
    }
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const current = marksRef.current;
      let blob: Blob;
      if (phase === "demo") {
        const bg = bgRef.current;
        if (!bg) throw new Error("Nada para guardar");
        blob = await renderMarkedFrame(bg, bg.width, bg.height, current);
      } else {
        const video = videoRef.current;
        if (!video || !video.videoWidth) throw new Error("La cámara todavía no tiene imagen");
        blob = await renderMarkedFrame(video, video.videoWidth, video.videoHeight, current);
      }
      const shot: Shot = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        blob,
        markCount: current.length,
      };
      try {
        await addShot(shot);
        setShots((prev) => [shot, ...prev].slice(0, 24));
      } catch {
        announce("Guardé el archivo, no la galería", 2200);
      }
      const how = await shareOrDownload(blob, shotFilename());
      setFlash(true);
      window.setTimeout(() => setFlash(false), 160);
      if (how === "downloaded") announce("Foto guardada y descargada");
      else if (how === "shared") announce("Foto lista para guardar en el teléfono");
      else announce("Foto guardada en la app");
    } catch (err) {
      announce(err instanceof Error ? err.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  async function removeShot(id: string) {
    setShots((prev) => prev.filter((shot) => shot.id !== id));
    try {
      await deleteShot(id);
    } catch {
      announce("No se pudo borrar la foto", 1600);
    }
  }

  const canSave = phase === "demo" || videoReady;

  return (
    <main className="relative mx-auto flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-bg text-fg">
      {phase === "gate" ? (
        <Gate
          busy={busy}
          error={error}
          shotCount={shots.length}
          onOpen={() => void openCamera("environment")}
          onDemo={startDemo}
          onGallery={() => setGalleryOpen(true)}
        />
      ) : (
        <div className="relative min-h-0 flex-1">
          <div
            ref={stageRef}
            data-testid="stage"
            className="absolute inset-0 touch-none select-none"
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => {
              if (phase === "demo") {
                event.currentTarget.setPointerCapture(event.pointerId);
                setLaser(event, true);
              } else {
                void focusAt(event);
              }
            }}
            onPointerMove={(event) => {
              if (phase === "demo" && laserRef.current.on) setLaser(event, true);
            }}
            onPointerUp={(event) => {
              if (phase === "demo") setLaser(event, false);
            }}
            onPointerCancel={(event) => {
              if (phase === "demo") setLaser(event, false);
            }}
          >
            {phase === "live" ? (
              <video
                ref={videoRef}
                className="absolute inset-0 h-full w-full object-cover"
                autoPlay
                muted
                playsInline
                disablePictureInPicture
                onLoadedData={() => setVideoReady(true)}
              />
            ) : (
              <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-bg/55 via-transparent to-bg/75" />
            {marks.map((mark) => {
              if (!pointVisible(mark.x, mark.y, map, stageBox.w, stageBox.h)) return null;
              const pos = frameToView(mark.x, mark.y, map);
              return (
                <span
                  key={mark.id}
                  data-testid="mark"
                  className="mark-in pointer-events-none absolute size-7 rounded-full border-2 border-fg"
                  style={{ left: pos.x, top: pos.y }}
                >
                  <span className="absolute inset-1 rounded-full border-2 border-laser" />
                  <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-laser" />
                </span>
              );
            })}
            {candidate ? (
              <CandidatePin candidate={candidate} map={map} />
            ) : null}
            {focus && phase === "live" ? (
              <span key={focus.key} className="focus-ring pointer-events-none absolute size-16 rounded-full border border-fg" style={{ left: focus.x, top: focus.y }} />
            ) : null}
          </div>

          <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 px-4">
            <button type="button" onClick={closeTool} className="pointer-events-auto h-11 rounded-full bg-surface/90 px-4 text-sm text-fg">
              Cerrar
            </button>
            <p aria-live="polite" className="pointer-events-none max-w-40 pt-2 text-center font-mono text-xs uppercase tracking-widest text-fg">
              {status}
            </p>
            <div className="pointer-events-auto flex gap-2">
              {phase === "live" && torchOk ? (
                <IconButton label={torchOn ? "Apagar linterna" : "Linterna"} pressed={torchOn} onClick={() => void toggleTorch()}>
                  <Zap />
                </IconButton>
              ) : null}
              {phase === "live" ? (
                <IconButton
                  label="Cambiar cámara"
                  onClick={() => void openCamera(facing === "environment" ? "user" : "environment")}
                >
                  <SwitchCamera />
                </IconButton>
              ) : (
                <span className="flex h-11 items-center rounded-full bg-surface/90 px-3 font-mono text-xs uppercase tracking-widest text-muted">
                  Prueba
                </span>
              )}
            </div>
          </div>

          {settingsOpen ? (
            <section className="absolute inset-x-4 bottom-36 z-20 rounded-3xl border border-line bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium">Lectura del láser</h2>
                <button type="button" aria-label="Cerrar ajustes" onClick={() => setSettingsOpen(false)} className="flex size-11 items-center justify-center text-muted">
                  <X className="size-5" />
                </button>
              </div>
              <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">Color</p>
              <div className="mb-4 flex gap-2">
                {MODES.map((item) => (
                  <Chip key={item.id} selected={mode === item.id} onClick={() => setMode(item.id)}>
                    {item.label}
                  </Chip>
                ))}
              </div>
              <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">Sensibilidad</p>
              <div className="flex gap-2">
                {LEVELS.map((item) => (
                  <Chip key={item.id} selected={level === item.id} onClick={() => setLevel(item.id)}>
                    {item.label}
                  </Chip>
                ))}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Alta marca más fácil. Baja ignora brillos. Mejor sobre una superficie que no sea del color del láser.
              </p>
            </section>
          ) : null}

          <div className="safe-bottom absolute inset-x-0 bottom-0 z-10 px-4">
            <p className="mb-3 text-center text-sm text-fg">
              <span data-testid="mark-count">{marks.length}</span>
              {marks.length === 1 ? " marca" : " marcas"}
              {phase === "demo" ? " · mantené el dedo quieto" : " · tocá para enfocar"}
            </p>
            <div className="flex items-center justify-between gap-2 pb-2">
              <IconButton label="Galería" onClick={() => setGalleryOpen(true)}>
                <Images />
              </IconButton>
              <IconButton label="Deshacer marca" disabled={marks.length === 0} onClick={() => setMarks((prev) => prev.slice(0, -1))}>
                <Undo2 />
              </IconButton>
              <button
                type="button"
                data-testid="shutter"
                aria-label="Guardar foto"
                disabled={!canSave || saving}
                onClick={() => void save()}
                className="flex size-16 items-center justify-center rounded-full border-2 border-fg disabled:opacity-40"
              >
                <span className="size-12 rounded-full bg-fg" />
              </button>
              <IconButton label="Borrar marcas" disabled={marks.length === 0} onClick={() => setMarks([])}>
                <Trash2 />
              </IconButton>
              <IconButton label="Ajustes" pressed={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
                <SlidersHorizontal />
              </IconButton>
            </div>
          </div>

          {flash ? <div className="pointer-events-none absolute inset-0 z-30 bg-fg/80" /> : null}
        </div>
      )}

      {galleryOpen ? (
        <Gallery
          shots={shots}
          onClose={() => setGalleryOpen(false)}
          onDelete={(id) => void removeShot(id)}
        />
      ) : null}
    </main>
  );
}

function Gate({
  busy,
  error,
  shotCount,
  onOpen,
  onDemo,
  onGallery,
}: {
  busy: boolean;
  error: string | null;
  shotCount: number;
  onOpen: () => void;
  onDemo: () => void;
  onGallery: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col px-6">
      <header className="safe-top">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">Medición visual</p>
        <h1 className="mt-2 text-5xl font-semibold tracking-tight">Punto</h1>
        <p className="mt-3 max-w-sm text-base leading-relaxed text-muted">
          Apuntá el láser un instante. Queda un círculo en ese lugar y la foto se guarda con la marca.
        </p>
      </header>

      <div className="relative mx-auto my-6 w-full min-h-0 max-w-xs flex-1">
        <div className="absolute inset-0 overflow-hidden rounded-3xl border border-line bg-surface">
          <div className="absolute inset-x-8 top-8 bottom-16 border border-line" />
          <span className="laser-glow absolute left-1/2 top-[46%] size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-laser" />
          <span className="absolute left-[62%] top-[52%] size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-laser" />
          <Corners />
          <p className="absolute inset-x-0 bottom-4 text-center font-mono text-xs uppercase tracking-widest text-muted">
            El círculo queda
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mb-3 text-sm leading-relaxed text-laser">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={onOpen}
          disabled={busy}
          className="flex h-14 items-center justify-center gap-2 rounded-full bg-fg text-base font-semibold text-bg disabled:opacity-60"
        >
          <Aperture className="size-5" />
          {busy ? "Abriendo cámara…" : "Abrir cámara"}
        </button>
        <button
          type="button"
          onClick={onDemo}
          className="h-12 rounded-full border border-line text-base text-fg"
        >
          Probar sin cámara
        </button>
        {shotCount > 0 ? (
          <button type="button" onClick={onGallery} className="h-11 text-sm text-muted">
            Ver {shotCount} {shotCount === 1 ? "foto guardada" : "fotos guardadas"}
          </button>
        ) : null}
      </div>
      <p className="safe-bottom mt-4 text-center text-xs leading-relaxed text-muted">
        Cámara trasera. Tocá la imagen para enfocar. El círculo se traba cuando el láser queda quieto.
      </p>
    </div>
  );
}

function Gallery({
  shots,
  onClose,
  onDelete,
}: {
  shots: Shot[];
  onClose: () => void;
  onDelete: (id: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = shots.find((shot) => shot.id === openId) ?? null;

  return (
    <section className="absolute inset-0 z-40 flex flex-col bg-bg">
      <header className="safe-top flex items-center justify-between px-4">
        <h2 className="text-lg font-semibold">Fotos</h2>
        <button type="button" onClick={onClose} className="h-11 rounded-full px-3 text-sm text-muted">
          Cerrar
        </button>
      </header>
      {shots.length === 0 ? (
        <p className="px-6 pt-16 text-base leading-relaxed text-muted">Todavía no hay fotos. Marcá un punto y tocá el disparador.</p>
      ) : (
        <ul className="grid min-h-0 flex-1 grid-cols-3 gap-1 overflow-y-auto p-1">
          {shots.map((shot) => (
            <li key={shot.id}>
              <ShotThumb shot={shot} onOpen={() => setOpenId(shot.id)} />
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <div className="absolute inset-0 z-10 flex flex-col bg-bg">
          <header className="safe-top flex items-center justify-between px-4">
            <button type="button" onClick={() => setOpenId(null)} className="h-11 text-sm text-muted">
              Volver
            </button>
            <p className="font-mono text-xs text-muted">
              {open.markCount} {open.markCount === 1 ? "marca" : "marcas"}
            </p>
          </header>
          <ShotImage shot={open} className="min-h-0 flex-1 object-contain" />
          <div className="safe-bottom flex gap-3 px-4">
            <button
              type="button"
              onClick={() => void shareOrDownload(open.blob, shotFilename(new Date(open.createdAt)))}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-fg font-medium text-bg"
            >
              <Download className="size-4" />
              Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                onDelete(open.id);
                setOpenId(null);
              }}
              className="h-12 rounded-full border border-line px-5 text-fg"
            >
              Borrar
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ShotThumb({ shot, onOpen }: { shot: Shot; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="block aspect-square w-full overflow-hidden bg-surface">
      <ShotImage shot={shot} className="h-full w-full object-cover" />
    </button>
  );
}

function ShotImage({ shot, className }: { shot: Shot; className: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(shot.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [shot]);
  if (!url) return <span className={`block bg-surface ${className}`} />;
  return <img src={url} alt="Foto con la marca del láser" className={className} />;
}

function CandidatePin({ candidate, map }: { candidate: Candidate; map: CoverMap }) {
  const pos = frameToView(candidate.x, candidate.y, map);
  return (
    <span className="hud-pin pointer-events-none absolute" style={{ left: pos.x, top: pos.y }}>
      <LockRing progress={candidate.p} />
    </span>
  );
}

function LockRing({ progress }: { progress: number }) {
  const radius = 15;
  const turn = 2 * Math.PI * radius;
  const dash = Math.max(0, Math.min(1, progress)) * turn;
  return (
    <svg viewBox="0 0 36 36" className="size-14" aria-hidden="true">
      <circle cx="18" cy="18" r={radius} fill="none" className="stroke-line" strokeWidth="1.5" />
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        className="stroke-laser"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${turn}`}
        transform="rotate(-90 18 18)"
      />
    </svg>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-12 items-center justify-center rounded-full [&_svg]:size-5 ${pressed ? "bg-laser text-bg" : "bg-surface text-fg"} disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`h-11 flex-1 rounded-full text-sm ${selected ? "bg-fg font-medium text-bg" : "border border-line text-fg"}`}
    >
      {children}
    </button>
  );
}

function Corners() {
  const tick = "absolute size-5 border-fg";
  return (
    <>
      <span className={`${tick} left-3 top-3 border-l-2 border-t-2`} />
      <span className={`${tick} right-3 top-3 border-r-2 border-t-2`} />
      <span className={`${tick} bottom-3 left-3 border-b-2 border-l-2`} />
      <span className={`${tick} bottom-3 right-3 border-b-2 border-r-2`} />
    </>
  );
}
