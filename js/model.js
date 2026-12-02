// The project: objects on the plate, each a stack of colour layers over an
// optional base plate. solveObject() turns the editable settings into the
// printable parts (outlines + heights) that the viewport draws and the
// exporters write. All sizes are millimetres.
import * as P from "./clip.js";
import { nearestFilament, luminance } from "./colors.js";

export const APP_NAME = "StackLite";

export const PLATES = {
  a1: { label: "Bambu A1 · 250 mm work area", w: 250, d: 250, h: 250, bed: 256 },
  a1full: { label: "Bambu A1 · full 256 mm bed", w: 256, d: 256, h: 256, bed: 256 },
  a1mini: { label: "Bambu A1 mini · 180 mm", w: 180, d: 180, h: 180, bed: 180 },
  x1: { label: "Bambu X1 / P1 · 256 mm", w: 256, d: 256, h: 256, bed: 256 },
  big: { label: "Large · 300 mm", w: 300, d: 300, h: 300, bed: 300 },
  custom: { label: "Custom", w: 250, d: 250, h: 250, bed: 250 },
};

let uid = Date.now() % 100000;
export const newId = (p = "o") => p + (++uid).toString(36);

export function newProject() {
  return {
    v: 1, name: "Untitled",
    plate: { preset: "a1", w: 250, d: 250, h: 250 },
    print: { layer: 0.12, first: 0.2, nozzle: 0.4, snap: true, density: 1.24 },
    objects: [],
  };
}

export function newLayer(over = {}) {
  return { id: newId("l"), name: "Layer", color: "#FFFFFF", visible: true, paths: [], h: 1.2, z: 0, grow: 0, edge: "none", edgeSize: 0.4, outline: 0, ...over };
}

/** A new object from imported layers. `style` picks starting heights. */
export function newObject(name, layers, plate, over = {}) {
  const darkest = layers.length ? layers.reduce((a, b) => (luminance(a.color) < luminance(b.color) ? a : b)).color : "#1A1A1A";
  const obj = {
    id: newId("o"), name, visible: true,
    x: plate.w / 2, y: plate.d / 2, rot: 0, scale: 1, mirror: false,
    knockout: true, gap: 0.15,
    base: { on: true, shape: "silhouette", margin: 3, height: 1.6, color: luminance(darkest) < 0.05 ? darkest : "#1A1A1A", radius: 4, loop: false, loopD: 5 },
    layers: layers.map((l) => newLayer({ name: l.name, color: l.color, paths: l.paths })),
    ...over,
  };
  applyStackStyle(obj, "stepped");
  return obj;
}

/** Height presets for the whole stack. */
export function applyStackStyle(obj, style) {
  const n = obj.layers.length;
  obj.layers.forEach((l, i) => {
    l.z = 0;
    if (style === "flat") l.h = 1.0;
    else if (style === "stepped") l.h = +(0.6 + 0.4 * i).toFixed(2);
    else if (style === "tall") l.h = +(1.2 + 0.8 * i).toFixed(2);
  });
  if (style === "flat") { obj.base.on = true; obj.base.height = Math.max(obj.base.height, 1.2); }
  obj.stackStyle = style;
  return n;
}

export function snapper(print) {
  const L = print.layer, F = print.first;
  return (z) => {
    if (!print.snap) return z;
    if (z <= F + 1e-6) return F;
    return +(F + Math.max(1, Math.round((z - F) / L)) * L).toFixed(4);
  };
}

const cache = new WeakMap();
/**
 * Printable parts of one object, in the object's own frame (centred, before
 * its rotate/scale/move). Cached per settings signature.
 */
export function solveObject(obj, print) {
  const sig = JSON.stringify([obj.mirror, obj.knockout, obj.gap, obj.base, print,
    obj.layers.map((l) => [l.id, l.visible, l.h, l.z, l.grow, l.edge, l.edgeSize, l.outline, l.color, l._v || 0])]);
  const c = cache.get(obj);
  if (c && c.sig === sig) return c.out;
  const snap = snapper(print);
  const vis = obj.layers.filter((l) => l.visible && l.paths.length);
  const shaped = vis.map((l) => {
    let p = l.paths;
    if (obj.mirror) p = P.normalize(P.transform(p, (x, y) => [-x, y]));
    if (l.grow) p = P.offset(p, l.grow);
    if (l.outline > 0) p = P.diff(P.offset(p, l.outline), p);
    return p;
  });
  const finals = shaped.map((p, i) => {
    if (!obj.knockout) return p;
    const above = [];
    for (let j = i + 1; j < shaped.length; j++) above.push(...shaped[j]);
    const grown = obj.gap > 0 && i < shaped.length - 1 ? P.offset(p, obj.gap) : p;
    return above.length ? P.diff(grown, P.union(above)) : grown;
  });
  const parts = [];
  const all = P.union(finals.flat());
  const bb = P.bounds(all);
  // base plate
  let baseTop = 0;
  if (obj.base.on && bb) {
    const B = obj.base;
    const m = Math.max(0, B.margin);
    let paths;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    if (B.shape === "silhouette") paths = P.offset(P.outers(P.offset(all, 0.6)), Math.max(0.01, m - 0.6));
    else if (B.shape === "rect") paths = [P.rectPath(bb.w + 2 * m, bb.h + 2 * m, cx, cy)];
    else if (B.shape === "rounded") paths = P.roundRect(bb.w + 2 * m, bb.h + 2 * m, B.radius, cx, cy);
    else if (B.shape === "circle") paths = [P.circlePath(Math.hypot(bb.w, bb.h) / 2 + m, cx, cy)];
    else if (B.shape === "hexagon") paths = [P.transform([P.polyPath(6, Math.hypot(bb.w, bb.h) / 2 / Math.cos(Math.PI / 6) + m, 0)], (x, y) => [x + cx, y + cy])[0]];
    if (paths && B.loop) {
      const bt = P.bounds(paths);
      const r = B.loopD / 2, ring = r + 2.2;
      const ly = bt.y1 + r * 0.9;
      paths = P.diff(P.union(paths, [P.circlePath(ring, cx, ly)]), [P.circlePath(r, cx, ly)]);
    }
    if (paths && paths.length) {
      const h = snap(B.height);
      parts.push({ kind: "base", name: "Base", color: B.color, paths, z0: 0, h, edge: "none", edgeSize: 0 });
      baseTop = h;
    }
  }
  vis.forEach((l, i) => {
    const p = finals[i];
    if (!p.length) return;
    const z0 = baseTop + Math.max(0, l.z);
    const top = snap(z0 + Math.max(0.05, l.h));
    parts.push({ kind: "layer", layerId: l.id, name: l.name, color: l.color, paths: p, z0, h: Math.max(print.layer, top - z0), edge: l.edge, edgeSize: l.edgeSize });
  });
  const out = { parts, bounds: bb, baseTop };
  cache.set(obj, { sig, out });
  return out;
}
export const touch = (layer) => { layer._v = (layer._v || 0) + 1; };

/** Per-part numbers for the Print tab. */
export function partStats(part, print) {
  const a = P.area(part.paths);
  const vol = a * part.h; // mm3 (edges ignored)
  const thin = P.thinArea(part.paths, print.nozzle);
  return { area: a, vol, grams: (vol / 1000) * print.density, thinPct: a > 0 ? (thin / a) * 100 : 0 };
}

/** World-space footprint of an object (plate coordinates) for bounds checks. */
export function worldBounds(obj, solved) {
  const pts = [];
  for (const part of solved.parts) for (const p of part.paths) for (const q of p) pts.push([q.X / P.S, q.Y / P.S]);
  if (!pts.length) return null;
  const c = Math.cos((obj.rot * Math.PI) / 180), s = Math.sin((obj.rot * Math.PI) / 180);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = 0;
  for (const [x, y] of pts) {
    const X = obj.x + (x * c - y * s) * obj.scale, Y = obj.y + (x * s + y * c) * obj.scale;
    if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
  }
  for (const part of solved.parts) z1 = Math.max(z1, part.z0 + part.h);
  return { x0, y0, x1, y1, z1 };
}

/** Distinct filament slots across visible objects: [{hex, name}], plus a lookup. */
export function slotsFor(project) {
  const slots = [];
  const idx = new Map();
  for (const o of project.objects) {
    if (!o.visible) continue;
    for (const part of solveObject(o, project.print).parts) {
      const k = part.color.toUpperCase();
      if (!idx.has(k)) { idx.set(k, slots.length + 1); slots.push({ hex: k, name: nearestFilament(k).name }); }
    }
  }
  return { slots, slotOf: (hex) => idx.get(hex.toUpperCase()) || 1 };
}

// ---- saving ----
export function serialize(project) {
  return JSON.stringify({
    ...project,
    objects: project.objects.map((o) => ({ ...o, src: o.src && o.src.dataURL && o.src.dataURL.length < 2_500_000 ? o.src : o.src ? { ...o.src, dataURL: null } : null,
      layers: o.layers.map((l) => ({ ...l, paths: P.pack(l.paths), _v: undefined })) })),
  });
}
export function deserialize(text) {
  const p = JSON.parse(text);
  if (!p || !Array.isArray(p.objects)) throw new Error("That file isn't a StackLite project.");
  const base = newProject();
  return {
    ...base, ...p, plate: { ...base.plate, ...p.plate }, print: { ...base.print, ...p.print },
    objects: p.objects.map((o) => ({ ...o, base: { ...newObject("x", [], base.plate).base, ...o.base }, layers: o.layers.map((l) => ({ ...newLayer(), ...l, paths: P.unpack(l.paths || []) })) })),
  };
}
