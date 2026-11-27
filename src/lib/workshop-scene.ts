/** Fondo del modo prueba: una pared de taller, no una foto de stock. */
export function paintWorkshop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#141510";
  ctx.fillRect(0, 0, w, h);

  const cols = 5;
  for (let i = 0; i < cols; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#1b1d17" : "#171910";
    ctx.fillRect(Math.floor((w / cols) * i), 0, Math.ceil(w / cols) + 1, h);
  }

  ctx.strokeStyle = "#31342c";
  ctx.lineWidth = Math.max(2, Math.round(w * 0.004));
  const fx = w * 0.16;
  const fy = h * 0.14;
  const fw = w * 0.68;
  const fh = h * 0.4;
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.fillStyle = "#20231c";
  ctx.fillRect(fx + ctx.lineWidth * 3, fy + ctx.lineWidth * 3, fw - ctx.lineWidth * 6, fh - ctx.lineWidth * 6);

  ctx.fillStyle = "#2a2d25";
  ctx.fillRect(w * 0.1, h * 0.68, w * 0.8, Math.max(6, h * 0.018));

  ctx.fillStyle = "#10110e";
  ctx.fillRect(0, h * 0.84, w, h * 0.16);

  ctx.fillStyle = "#3a332c";
  const leg = Math.max(8, w * 0.03);
  ctx.fillRect(w * 0.18, h * 0.84, leg, h * 0.16);
  ctx.fillRect(w * 0.78, h * 0.84, leg, h * 0.16);
}

export function paintLaserDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frameW: number,
  color: "red" | "green",
) {
  const radius = Math.max(5, frameW * 0.014);
  const reach = radius * 2.6;
  const mid = color === "green" ? "#3dff52" : "#ff2a20";
  const fade = color === "green" ? "rgba(40,255,70,0.6)" : "rgba(255,32,24,0.6)";
  const glow = ctx.createRadialGradient(x, y, 0, x, y, reach);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(0.28, mid);
  glow.addColorStop(0.62, fade);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, reach, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x, y, Math.max(2, radius * 0.34), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = mid;
  ctx.lineWidth = Math.max(3, radius * 0.55);
  ctx.beginPath();
  ctx.arc(x, y, radius * 0.85, 0, Math.PI * 2);
  ctx.stroke();
}
