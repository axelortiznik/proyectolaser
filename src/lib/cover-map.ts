export type CoverMap = {
  renderW: number;
  renderH: number;
  offsetX: number;
  offsetY: number;
};

/** object-fit: cover. Convierte el cuadro de la cámara al rectángulo visible. */
export function coverMap(elW: number, elH: number, srcW: number, srcH: number): CoverMap {
  if (elW <= 0 || elH <= 0 || srcW <= 0 || srcH <= 0) {
    return { renderW: Math.max(elW, 0), renderH: Math.max(elH, 0), offsetX: 0, offsetY: 0 };
  }
  const scale = Math.max(elW / srcW, elH / srcH);
  const renderW = srcW * scale;
  const renderH = srcH * scale;
  return {
    renderW,
    renderH,
    offsetX: (elW - renderW) / 2,
    offsetY: (elH - renderH) / 2,
  };
}

export function frameToView(nx: number, ny: number, map: CoverMap) {
  return {
    x: map.offsetX + nx * map.renderW,
    y: map.offsetY + ny * map.renderH,
  };
}

export function viewToFrame(px: number, py: number, map: CoverMap) {
  return {
    x: map.renderW ? (px - map.offsetX) / map.renderW : 0,
    y: map.renderH ? (py - map.offsetY) / map.renderH : 0,
  };
}

export function pointVisible(x: number, y: number, map: CoverMap, elW: number, elH: number) {
  const px = map.offsetX + x * map.renderW;
  const py = map.offsetY + y * map.renderH;
  return px >= -24 && py >= -24 && px <= elW + 24 && py <= elH + 24;
}
