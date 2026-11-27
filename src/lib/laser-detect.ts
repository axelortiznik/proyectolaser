export type LaserMode = "auto" | "red" | "green";

export type LaserHit = {
  x: number;
  y: number;
  area: number;
  peak: number;
  kind: "red" | "green" | "white";
};

export type LaserDetectOptions = {
  mode: LaserMode;
  /** 0 detecta fácil, 1 solo un punto muy saturado. */
  strictness: number;
};

function clamp01(n: number) {
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/**
 * Busca un punto de láser: un manchón chico, muy brillante, rojo o verde
 * (el centro a veces se quema a blanco). Ignora lámparas y superficies grandes.
 */
export function findLaserDot(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: LaserDetectOptions,
): LaserHit | null {
  if (width < 2 || height < 2) return null;
  const pixels = width * height;
  if (data.length < pixels * 4) return null;

  const ease = 1 - clamp01(options.strictness);
  const colorCut = 230 - ease * 50;
  const gap = 40 - ease * 12;
  const whiteCut = 250 - ease * 12;
  const wantRed = options.mode !== "green";
  const wantGreen = options.mode !== "red";

  const hot = new Uint8Array(pixels);
  let hotCount = 0;

  for (let i = 0, p = 0; i < pixels; i++, p += 4) {
    const r = data[p] ?? 0;
    const g = data[p + 1] ?? 0;
    const b = data[p + 2] ?? 0;
    const min = Math.min(r, g, b);
    let kind = 0;
    if (min >= whiteCut && r >= whiteCut) kind = 3;
    else if (wantRed && r >= colorCut && r >= g + gap && r >= b + gap) kind = 1;
    else if (wantGreen && g >= colorCut && g >= r + gap * 0.8 && g >= b + gap) kind = 2;
    if (kind) {
      hot[i] = kind;
      hotCount++;
    }
  }

  if (hotCount === 0 || hotCount > pixels * 0.08) return null;

  const seen = new Uint8Array(pixels);
  const maxArea = Math.max(40, Math.round(pixels * 0.0012));
  let best: (LaserHit & { score: number }) | null = null;

  for (let start = 0; start < pixels; start++) {
    if (!hot[start] || seen[start]) continue;

    const stack = [start];
    seen[start] = 1;
    let area = 0;
    let weight = 0;
    let sumX = 0;
    let sumY = 0;
    let peak = 0;
    let reds = 0;
    let greens = 0;
    let whites = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let tooBig = false;

    while (stack.length) {
      const cur = stack.pop() as number;
      const x = cur % width;
      const y = (cur / width) | 0;
      const p = cur * 4;
      const r = data[p] ?? 0;
      const g = data[p + 1] ?? 0;
      const b = data[p + 2] ?? 0;
      const lum = r + g + b;
      const k = hot[cur] ?? 0;
      area++;
      if (area > maxArea) tooBig = true;
      weight += lum;
      sumX += x * lum;
      sumY += y * lum;
      if (lum > peak) peak = lum;
      if (k === 1) reds++;
      else if (k === 2) greens++;
      else whites++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (seen[ni] || !hot[ni]) continue;
          seen[ni] = 1;
          stack.push(ni);
        }
      }
    }

    if (tooBig || area < 1 || weight <= 0) continue;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw > bh * 4.5 || bh > bw * 4.5) continue;

    const colored = reds + greens;
    if (colored === 0 && !hasColorHalo(data, width, height, minX, minY, maxX, maxY)) {
      continue;
    }

    const kind: LaserHit["kind"] = reds >= greens && reds > 0 ? "red" : greens > 0 ? "green" : "white";
    const hit: LaserHit & { score: number } = {
      x: (sumX / weight + 0.5) / width,
      y: (sumY / weight + 0.5) / height,
      area,
      peak,
      kind,
      score: peak + colored * 8 - whites * 0.25 - area,
    };
    if (!best || hit.score > best.score) best = hit;
  }

  if (!best) return null;
  return { x: best.x, y: best.y, area: best.area, peak: best.peak, kind: best.kind };
}

function hasColorHalo(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
) {
  const x0 = Math.max(0, minX - 4);
  const y0 = Math.max(0, minY - 4);
  const x1 = Math.min(width - 1, maxX + 4);
  const y1 = Math.min(height - 1, maxY + 4);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) continue;
      const p = (y * width + x) * 4;
      const r = data[p] ?? 0;
      const g = data[p + 1] ?? 0;
      const b = data[p + 2] ?? 0;
      if (r > 150 && r > g + 18 && r > b + 18) return true;
      if (g > 150 && g > r + 14 && g > b + 14) return true;
    }
  }
  return false;
}
