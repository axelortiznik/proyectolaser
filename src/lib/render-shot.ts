export type NormPoint = { x: number; y: number };

const MAX_EDGE = 1600;

export function shotFilename(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `punto-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  const outer = Math.max(8, radius);
  ctx.lineWidth = Math.max(2, outer * 0.14);
  ctx.strokeStyle = "#f4f0e6";
  ctx.beginPath();
  ctx.arc(x, y, outer, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#ff3a2e";
  ctx.lineWidth = Math.max(2, outer * 0.16);
  ctx.beginPath();
  ctx.arc(x, y, outer * 0.68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ff3a2e";
  ctx.beginPath();
  ctx.arc(x, y, Math.max(2, outer * 0.14), 0, Math.PI * 2);
  ctx.fill();
}

export async function renderMarkedFrame(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  marks: NormPoint[],
): Promise<Blob> {
  const scale = Math.min(1, MAX_EDGE / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo armar la imagen");
  ctx.drawImage(source, 0, 0, w, h);
  const radius = Math.max(10, Math.round(Math.min(w, h) * 0.03));
  for (const mark of marks) {
    drawMark(ctx, mark.x * w, mark.y * h, radius);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("No se pudo exportar la foto");
  return blob;
}

export async function shareOrDownload(blob: Blob, filename: string): Promise<"shared" | "downloaded" | "abort"> {
  const file = new File([blob], filename, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (typeof nav.canShare === "function" && nav.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Punto" });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "abort";
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
