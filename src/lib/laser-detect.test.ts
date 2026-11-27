import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findLaserDot } from "./laser-detect.ts";

function blank(w: number, h: number) {
  return new Uint8ClampedArray(w * h * 4);
}

function fill(data: Uint8ClampedArray, w: number, x: number, y: number, r: number, g: number, b: number) {
  const p = (y * w + x) * 4;
  data[p] = r;
  data[p + 1] = g;
  data[p + 2] = b;
  data[p + 3] = 255;
}

function cluster(
  data: Uint8ClampedArray,
  w: number,
  cx: number,
  cy: number,
  rad: number,
  rgb: [number, number, number],
) {
  for (let y = cy - rad; y <= cy + rad; y++) {
    for (let x = cx - rad; x <= cx + rad; x++) {
      fill(data, w, x, y, rgb[0], rgb[1], rgb[2]);
    }
  }
}

describe("findLaserDot", () => {
  it("ignora un cuadro oscuro", () => {
    const w = 96;
    const h = 72;
    assert.equal(findLaserDot(blank(w, h), w, h, { mode: "auto", strictness: 0.45 }), null);
  });

  it("encuentra un punto rojo chico", () => {
    const w = 96;
    const h = 72;
    const data = blank(w, h);
    cluster(data, w, 40, 30, 1, [255, 18, 16]);
    const hit = findLaserDot(data, w, h, { mode: "auto", strictness: 0.45 });
    assert.ok(hit);
    assert.equal(hit.kind, "red");
    assert.ok(Math.abs(hit.x * w - 40.5) < 2);
    assert.ok(Math.abs(hit.y * h - 30.5) < 2);
  });

  it("rechaza una superficie roja grande", () => {
    const w = 96;
    const h = 72;
    const data = blank(w, h);
    for (let y = 10; y < 60; y++) {
      for (let x = 10; x < 70; x++) fill(data, w, x, y, 255, 20, 20);
    }
    assert.equal(findLaserDot(data, w, h, { mode: "auto", strictness: 0.45 }), null);
  });

  it("rechaza un blanco sin halo de color", () => {
    const w = 80;
    const h = 60;
    const data = blank(w, h);
    cluster(data, w, 20, 20, 3, [255, 255, 255]);
    assert.equal(findLaserDot(data, w, h, { mode: "auto", strictness: 0.45 }), null);
  });

  it("acepta un núcleo blanco con anillo rojo", () => {
    const w = 80;
    const h = 60;
    const data = blank(w, h);
    cluster(data, w, 30, 24, 2, [255, 30, 24]);
    cluster(data, w, 30, 24, 1, [255, 255, 255]);
    const hit = findLaserDot(data, w, h, { mode: "auto", strictness: 0.45 });
    assert.ok(hit);
    assert.ok(hit.kind === "red" || hit.kind === "white");
  });

  it("separa rojo y verde según el modo", () => {
    const w = 80;
    const h = 60;
    const data = blank(w, h);
    cluster(data, w, 18, 20, 1, [20, 255, 40]);
    assert.equal(findLaserDot(data, w, h, { mode: "red", strictness: 0.4 }), null);
    const hit = findLaserDot(data, w, h, { mode: "green", strictness: 0.4 });
    assert.ok(hit);
    assert.equal(hit.kind, "green");
  });

  it("no marca un rojo apagado", () => {
    const w = 64;
    const h = 48;
    const data = blank(w, h);
    cluster(data, w, 20, 16, 1, [150, 20, 20]);
    assert.equal(findLaserDot(data, w, h, { mode: "auto", strictness: 0.45 }), null);
  });
});
