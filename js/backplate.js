// Back plate: line art on the underside of a print, from the Print-Brick
// back-plate designer (vendor/backplate-art.js, copied as-is from HueLite so a
// newer copy can drop in). 196 procedural drawings in millimetres on a
// 200 x 200 mm canvas; StackLite uses the one-ink ones.
//
// The art prints in the first layer or two, in its own filament, inlaid into
// the base plate, so the plate side shows it when the print is turned over
// left to right. Lines keep their real widths (they are printable mm): a base
// bigger than 200 mm scales the design up, so lines only get thicker.
import * as P from "./clip.js";
import { traceLabel, smoothRing } from "./trace.js";

const A = globalThis.PBArt;
const CANVAS_MM = A ? A.W : 200;

/** One-ink designs [{id, name, note, group}] in the designer's order. */
export const DESIGNS = A ? A.designs.filter((d) => !d.multi).map(({ id, name, note, group }) => ({ id, name, note, group })) : [];
export const GROUPS = [...new Set(DESIGNS.map((d) => d.group))];
export const WEIGHT_MIN = 0.6, WEIGHT_MAX = 2.2, ZOOM_MIN = 0.5, ZOOM_MAX = 3, SHIFT_MAX = 100;

const indexOf = (id) => (A ? A.designs.findIndex((d) => d.id === id) : -1);
export const designById = (id) => DESIGNS.find((d) => d.id === id) || null;

export const BACK_DEFAULTS = { on: false, design: DESIGNS[0]?.id || "", seed: 1, weight: 1.2, zoom: 1, sx: 0, sy: 0, color: "#F5F5F0", layers: 1, edge: 1.6, border: true };

/** How printable the thinnest line is: 0.6 mm is what survives a first layer (the HueLite card test prints). */
export function thinnestVerdict(mm) {
  if (!(mm < Infinity)) return { level: "ok", text: "prints clean" };
  if (mm < 0.4) return { level: "bad", text: "thinner than the nozzle: the finest lines won't print. Raise the line weight." };
  if (mm < 0.6) return { level: "warn", text: "under 0.6 mm: may break up in the first layer. Raise the line weight a little." };
  return { level: "ok", text: "prints clean" };
}

/** A whole design, square, for a gallery tile. Returns the thinnest line in mm. */
export function drawThumb(canvas, id, { seed = 1, weight = 1, ink = "#F5F5F0", bg = "#1A1A18", zoom = 1, sx = 0, sy = 0 } = {}) {
  const idx = indexOf(id);
  const ctx = canvas.getContext("2d");
  if (idx < 0) { ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height); return Infinity; }
  ctx.setTransform(canvas.width / CANVAS_MM, 0, 0, canvas.height / CANVAS_MM, 0, 0);
  const min = A.render(ctx, idx, { seed: seed | 0, ls: weight, ink, bg, step: 1.6, margin: 5, zoom, px: sx, py: sy });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return min;
}

/** The design as ink coverage on a w x h grid of px-mm pixels, as the back is seen. */
function designCoverage(id, { w, h, px, widthMm, heightMm, seed, weight, zoom, sx, sy }) {
  const idx = indexOf(id);
  const cov = new Uint8Array(w * h);
  if (idx < 0) return { cov, thinnest: Infinity };
  const k = Math.max(1, widthMm / CANVAS_MM, heightMm / CANVAS_MM);
  const ox = (widthMm - CANVAS_MM * k) / 2, oy = (heightMm - CANVAS_MM * k) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
  ctx.setTransform(k / px, 0, 0, k / px, ox / px, oy / px);
  const step = Math.min(1.6, Math.max(0.25, (2 * px) / k / Math.max(1, zoom / 1.5)));
  const min = A.render(ctx, idx, { seed: seed | 0, ls: weight, ink: "#fff", bg: "#000", step, margin: 0, zoom, px: sx, py: sy });
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < cov.length; i++) cov[i] = data[i * 4] >= 128 ? 1 : 0;
  return { cov, thinnest: min * k };
}

const memo = new Map(); // last few traced designs, keyed by settings and footprint
/**
 * The back art for a base outline (object frame, mm), as Clipper paths in
 * model coordinates: the design is laid out as the back is seen (turned over
 * left to right), so it is mirrored here. Returns { art, thinnest }.
 */
export function backArt(basePaths, back) {
  const bb = P.bounds(basePaths);
  if (!A || !bb || !back.design) return { art: [], thinnest: Infinity };
  const key = JSON.stringify([back.design, back.seed, back.weight, back.zoom, back.sx, back.sy, back.edge, back.border, P.pack(basePaths)]);
  if (memo.has(key)) return memo.get(key);
  const W = bb.w, H = bb.h;
  const px = Math.min(0.25, Math.max(0.08, Math.max(W, H) / 1500));
  const w = Math.max(8, Math.ceil(W / px)), h = Math.max(8, Math.ceil(H / px));
  const { cov, thinnest } = designCoverage(back.design, { w, h, px, widthMm: W, heightMm: H, seed: back.seed, weight: back.weight, zoom: back.zoom, sx: back.sx, sy: back.sy });
  const rings = [];
  for (const r of traceLabel(cov, w, h, 1)) {
    const pts = smoothRing(r, 1);
    if (pts.length < 3) continue;
    // seen from the back: viewer column u is model x = right edge - u; rows run down from the top edge
    rings.push(pts.map(([x, y]) => [bb.x1 - x * px, bb.y1 - y * px]));
  }
  let art = P.clean(P.normalize(P.fromMM(rings)), 0.01);
  // keep off the rim (the first layer spreads), with an optional border line that follows the outline
  const inner = P.offset(basePaths, -Math.max(0.4, +back.edge || 0));
  const bw = 1.0, gap = 1.4;
  art = P.inter(art, back.border ? P.offset(inner, -(bw + gap)) : inner);
  if (back.border) art = P.union(art, P.diff(inner, P.offset(inner, -bw, "miter")));
  // specks under 0.4 mm² don't survive a first layer
  art = art.filter((p) => Math.abs(P.area([p])) >= 0.4);
  const out = { art, thinnest };
  memo.set(key, out);
  if (memo.size > 6) memo.delete(memo.keys().next().value);
  return out;
}
