// The project: objects on the plate, each a stack of colour layers over an
// optional base plate. solveObject() turns the editable settings into the
// printable parts (outlines + heights) that the viewport draws and the
// exporters write. All sizes are millimetres.
import * as P from "./clip.js?v=20261213f";
import { nearestFilament, luminance } from "./colors.js?v=20261213f";
import { solveMesh, meshWorldBounds, packMesh, unpackMesh } from "./mesh.js?v=20261213f";
import { backArt, BACK_DEFAULTS, backFontVersion } from "./backplate.js?v=20261213f";

export const APP_NAME = "StackLite";

export const PLATES = {
  a1: { label: "Bambu A1 · 250 mm work area", w: 250, d: 250, h: 250, bed: 256 },
  a1full: { label: "Bambu A1 · full 256 mm bed", w: 256, d: 256, h: 256, bed: 256 },
  a1mini: { label: "Bambu A1 mini · 180 mm", w: 180, d: 180, h: 180, bed: 180 },
  x1: { label: "Bambu X1 / P1 · 256 mm", w: 256, d: 256, h: 256, bed: 256 },
  big: { label: "Large · 300 mm", w: 300, d: 300, h: 300, bed: 300 },
  custom: { label: "Custom", w: 250, d: 250, h: 250, bed: 250 },
  game: { label: "Game plane", w: 25000, d: 25000, h: 10000, bed: 25000, game: true },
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
  return { id: newId("l"), name: "Layer", color: "#FFFFFF", visible: true, paths: [], h: 1.2, z: 0, grow: 0, edge: "none", edgeSize: 0.4, outline: 0, dx: 0, dy: 0, rot: 0, scale: 1, ...over };
}

/** A new object from imported layers. `style` picks starting heights. */
export function newObject(name, layers, plate, over = {}) {
  const bottom = layers.length ? layers[0].color : "#1A1A1A";
  const obj = {
    id: newId("o"), name, visible: true,
    x: plate.w / 2, y: plate.d / 2, rot: 0, scale: 1, mirror: false,
    knockout: true, gap: 0.15, stackMode: "bands",
    base: { on: true, shape: "silhouette", margin: 3, height: 1.6, color: bottom, radius: 4, loop: false, loopD: 5 },
    back: { ...BACK_DEFAULTS },
    layers: layers.map((l) => newLayer({ name: l.name, color: l.color, paths: l.paths })),
    ...over,
  };
  applyStackStyle(obj, "stepped");
  return obj;
}

/** Band thickness for each height preset when colours stack in bands. */
export const BAND_MM = { thin: 0.24, stepped: 0.4, tall: 0.8 };
export const isBands = (obj) => obj.stackMode === "bands";

/** Height presets for the whole stack. */
export function applyStackStyle(obj, style) {
  const n = obj.layers.length;
  if (isBands(obj) && style === "flat") style = "thin";
  if (!isBands(obj) && style === "thin") style = "flat";
  obj.layers.forEach((l, i) => {
    l.z = 0;
    if (isBands(obj)) l.h = +((i + 1) * BAND_MM[style]).toFixed(2);
    else if (style === "flat") l.h = 1.0;
    else if (style === "stepped") l.h = +(0.6 + 0.4 * i).toFixed(2);
    else if (style === "tall") l.h = +(1.2 + 0.8 * i).toFixed(2);
  });
  if (style === "flat" && !isBands(obj)) { obj.base.on = true; obj.base.height = Math.max(obj.base.height, 1.2); }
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
  if (obj.kind === "mesh") return solveMesh(obj);
  const sig = JSON.stringify([obj.mirror, obj.knockout, obj.gap, obj.stackMode, obj.base, obj.back && obj.back.on ? [obj.back, obj.back.info ? [obj.name, backFontVersion()] : 0] : 0, print, obj.outerWalls || false, obj.wallW || 0,
    obj.layers.map((l) => [l.id, l.visible, l.h, l.z, l.grow, l.edge, l.edgeSize, l.outline, l.color, l.dx, l.dy, l.rot, l.scale, l._v || 0])]);
  const c = cache.get(obj);
  if (c && c.sig === sig) return c.out;
  const snap = snapper(print);
  const vis = obj.layers.filter((l) => l.visible && l.paths.length);
  const shaped = vis.map((l) => {
    let p = movedPaths(l);
    if (obj.mirror) p = P.normalize(P.transform(p, (x, y) => [-x, y]));
    if (l.grow) p = P.offset(p, l.grow);
    if (l.outline > 0) p = P.diff(P.offset(p, l.outline), p);
    return p;
  });
  const bands = isBands(obj);
  // bands: neighbouring layers of one colour and height (pieces of one colour) share a band
  const groups = [];
  vis.forEach((l, i) => {
    const g = groups.at(-1), q = g && vis[g[0]];
    if (bands && q && q.color.toUpperCase() === l.color.toUpperCase() && +q.h === +l.h && +q.z === +l.z) g.push(i); else groups.push([i]);
  });
  const groupOf = new Array(vis.length);
  groups.forEach((g, gi) => g.forEach((i) => (groupOf[i] = gi)));
  const finals = bands ? (() => {
    // each colour also runs under every colour above it, so every print layer holds one colour;
    // the first piece of a band carries that support, the others only their own shape
    const out = new Array(shaped.length);
    // a 5 µm close fuses rings that only touch, and dropping in-line points keeps the caps free of flat slivers
    const tidy = (p) => P.clean(P.offset(P.offset(p, 0.005, "miter"), -0.005, "miter"), 0.002);
    let above = [];
    for (let gi = groups.length - 1; gi >= 0; gi--) {
      const g = groups[gi];
      const first = tidy(P.union(shaped[g[0]], above));
      out[g[0]] = first;
      for (const i of g.slice(1)) out[i] = tidy(P.diff(shaped[i], first));
      above = P.union(above, g.flatMap((i) => shaped[i]));
    }
    return out;
  })() : shaped.map((p, i) => {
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
  let baseTop = 0, backThin = Infinity, backInfo = null;
  if (obj.base.on && bb) {
    const B = obj.base;
    const m = Math.max(0, B.margin);
    let paths;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    // grow 0.6 mm to bridge small gaps, then come back to the margin asked for
    // (a 0 mm margin used to leave a 0.6 mm lip round the bottom)
    if (B.shape === "silhouette") paths = P.offset(P.outers(P.offset(all, 0.6)), m - 0.6);
    else if (B.shape === "rect") paths = [P.rectPath(bb.w + 2 * m, bb.h + 2 * m, cx, cy)];
    else if (B.shape === "square") { const side = Math.max(bb.w, bb.h) + 2 * m; paths = [P.rectPath(side, side, cx, cy)]; }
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
      // back plate: line art inlaid into the bottom of the base, in its own filament
      const K = obj.back;
      const d = K && K.on ? snap(print.first + Math.max(0, (K.layers | 0) - 1) * print.layer) : 0;
      const ba = K && K.on && h - d >= print.layer - 1e-6 ? backArt(paths, K, obj.name) : null;
      const art = ba ? ba.art : [];
      backThin = ba ? ba.thinnest : Infinity; backInfo = ba ? ba.info : null;
      if (art.length) {
        const under = P.diff(paths, art);
        if (under.length) parts.push({ kind: "base", name: "Base under the art", color: B.color, paths: under, z0: 0, h: d, edge: "none", edgeSize: 0 });
        parts.push({ kind: "back", name: "Back art", color: K.color, paths: art, z0: 0, h: d, edge: "none", edgeSize: 0 });
        parts.push({ kind: "base", name: "Base", color: B.color, paths, z0: d, h: +(h - d).toFixed(4), edge: "none", edgeSize: 0 });
      } else parts.push({ kind: "base", name: "Base", color: B.color, paths, z0: 0, h, edge: "none", edgeSize: 0 });
      baseTop = h;
    }
  }
  let prevTop = baseTop;
  const bandAt = []; // group -> {z0, top}
  vis.forEach((l, i) => {
    const p = finals[i];
    if (bands) {
      // a band starts where the one below ends and is at least one print layer thick
      const gi = groupOf[i];
      if (!bandAt[gi]) {
        const z0 = prevTop;
        const top = Math.max(snap(baseTop + Math.max(0, l.z) + Math.max(0.05, l.h)), snap(z0 + print.layer));
        bandAt[gi] = { z0, top };
        if (groups[gi].some((j) => finals[j].length)) prevTop = top;
      }
      const { z0, top } = bandAt[gi];
      if (!p.length) return;
      parts.push({ kind: "layer", layerId: l.id, name: l.name, color: l.color, paths: p, z0, h: Math.max(print.layer, +(top - z0).toFixed(4)), edge: l.edge, edgeSize: l.edgeSize, band: true, gi: groupOf[i] });
      return;
    }
    if (!p.length) return;
    const z0 = baseTop + Math.max(0, l.z);
    const top = snap(z0 + Math.max(0.05, l.h));
    parts.push({ kind: "layer", layerId: l.id, name: l.name, color: l.color, paths: p, z0, h: Math.max(print.layer, top - z0), edge: l.edge, edgeSize: l.edgeSize });
  });
  // coloured outer walls (bands only): each upper colour also runs down its own
  // outside edge to the base, as a thin ring, so the side of a bar shows its own
  // colour and not the bands under it. The inside stays the lower colours, so
  // only the layers that hold a wall ring pick up extra swaps.
  if (bands && obj.outerWalls && groups.length > 1 && bandAt[0]) {
    const w = Math.max(print.nozzle, +obj.wallW || 0.8);
    const U = P.union(shaped.flat());
    const ring = P.diff(U, P.offset(U, -w, "miter"));
    const tidy = (p) => P.clean(P.offset(P.offset(p, 0.005, "miter"), -0.005, "miter"), 0.002);
    const z0 = bandAt[0].z0;
    for (let gi = 1; gi < groups.length; gi++) {
      if (!bandAt[gi]) continue;
      const top = bandAt[gi].z0;
      if (top - z0 < print.layer - 1e-6) continue;
      const own = P.union(groups[gi].flatMap((i) => shaped[i]));
      const wall = tidy(P.inter(ring, own));
      if (!wall.length) continue;
      for (const part of parts) if (part.band && part.gi < gi) part.paths = P.diff(part.paths, wall);
      const l = vis[groups[gi][0]];
      parts.push({ kind: "layer", layerId: l.id, name: `${l.name} edge`, color: l.color, paths: wall, z0, h: +(top - z0).toFixed(4), edge: "none", edgeSize: 0, wall: true });
    }
  }
  const out = { parts, bounds: bb, baseTop, backThin, backInfo };
  cache.set(obj, { sig, out });
  return out;
}
/** A layer's outline after its own move, turn and resize (about its own centre). */
export function movedPaths(l) {
  const dx = +l.dx || 0, dy = +l.dy || 0, rot = +l.rot || 0, k = l.scale > 0 ? +l.scale : 1;
  if (!dx && !dy && !rot && k === 1) return l.paths;
  const b = P.bounds(l.paths); if (!b) return l.paths;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, c = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180);
  return P.transform(l.paths, (x, y) => { const u = (x - cx) * k, v = (y - cy) * k; return [cx + dx + u * c - v * s, cy + dy + u * s + v * c]; });
}
export const touch = (layer) => { layer._v = (layer._v || 0) + 1; };

/** Per-part numbers for the Print tab. */
export function partStats(part, print) {
  if (part.kind === "mesh") return { area: part.area, vol: part.vol, grams: (part.vol / 1000) * print.density, thinPct: 0 };
  const a = P.area(part.paths);
  const vol = a * part.h; // mm3 (edges ignored)
  const thin = P.thinArea(part.paths, print.nozzle);
  return { area: a, vol, grams: (vol / 1000) * print.density, thinPct: a > 0 ? (thin / a) * 100 : 0 };
}

/** World-space footprint of an object (plate coordinates) for bounds checks. */
export function worldBounds(obj, solved) {
  if (obj.kind === "mesh") return meshWorldBounds(obj, solved.mesh);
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
  const first = new Map(); // hex -> lowest z it prints at
  for (const o of project.objects) {
    if (!o.visible) continue;
    for (const part of solveObject(o, project.print).parts) {
      const k = part.color.toUpperCase();
      if (!first.has(k) || part.z0 < first.get(k)) first.set(k, part.z0);
    }
  }
  // slot 1 is the colour printed first, so the AMS lite is loaded bottom to top
  const order = [...first.entries()].map(([hex, z], i) => ({ hex, z, i })).sort((a, b) => a.z - b.z || a.i - b.i);
  const slots = order.map(({ hex }) => ({ hex, name: nearestFilament(hex).name }));
  const idx = new Map(slots.map((s, i) => [s.hex, i + 1]));
  return { slots, slotOf: (hex) => idx.get(hex.toUpperCase()) || 1 };
}

/**
 * How the print runs colour by colour: which colours sit on each print
 * layer, how many filament swaps that takes, the loading order, and for
 * more colours than the AMS lite holds, when to swap a spool by hand.
 * `mode` forces every object to "bands" or "inlay" for comparisons.
 */
export function swapPlan(project, { mode = null, ams = 4 } = {}) {
  const pr = project.print;
  const parts = [];
  for (const o of project.objects) {
    if (!o.visible) continue;
    const src = mode && mode !== (o.stackMode || "inlay") ? { ...o, stackMode: mode, knockout: true } : o;
    for (const p of solveObject(src, pr).parts) {
      if (p.spans) for (const [z0, z1] of p.spans) parts.push({ hex: p.color.toUpperCase(), z0, z1 });
      else parts.push({ hex: p.color.toUpperCase(), z0: p.z0, z1: p.z0 + p.h });
    }
  }
  const maxZ = parts.reduce((m, p) => Math.max(m, p.z1), 0);
  const layers = [];
  // sweep up through the layers keeping only the spans that are live, so tall game-size
  // models (tens of thousands of print layers) stay quick
  parts.sort((a, b) => a.z0 - b.z0);
  let live = [], nextPart = 0;
  for (let zb = 0, k = 0; zb < maxZ - 1e-6; k++) {
    const zt = k === 0 ? pr.first : +(zb + pr.layer).toFixed(4);
    const zm = (zb + zt) / 2;
    while (nextPart < parts.length && parts[nextPart].z0 < zm) live.push(parts[nextPart++]);
    live = live.filter((p) => p.z1 > zm);
    const set = new Set(live.filter((p) => p.z0 < zm).map((p) => p.hex));
    layers.push({ zb, zt, set });
    zb = zt;
  }
  // swaps: each layer starts with the colour already loaded when it can, and ends on one the next layer needs
  let swaps = 0, cur = null;
  const use = new Map(); // hex -> {from, to} (layer tops)
  layers.forEach((L, k) => {
    const cols = [...L.set];
    if (!cols.length) return;
    for (const c of cols) { const u = use.get(c); if (u) u.to = L.zt; else use.set(c, { from: L.zb, to: L.zt }); }
    swaps += cols.length - 1 + (cur && !L.set.has(cur) ? 1 : 0);
    const next = layers[k + 1]?.set;
    const ends = cols.filter((c) => c !== cur || cols.length === 1);
    cur = (next && ends.find((c) => next.has(c))) || ends[0] || cur;
  });
  const order = [...use.entries()].map(([hex, u]) => ({ hex, name: nearestFilament(hex).name, from: u.from, to: u.to })).sort((a, b) => a.from - b.from);
  // spool plan for the AMS lite: reuse a slot once its colour is finished
  const slots = []; // {hex, to}
  const loads = [];
  let conflict = null;
  for (const c of order) {
    let s = slots.findIndex((x) => !x);
    if (s < 0 && slots.length < ams) s = slots.length;
    if (s < 0) s = slots.findIndex((x) => x.to <= c.from + 1e-6);
    if (s < 0) { conflict ||= { z: c.from, hex: c.hex }; continue; }
    const out = slots[s];
    slots[s] = { hex: c.hex, to: c.to };
    loads.push({ slot: s + 1, hex: c.hex, name: c.name, at: c.from, replaces: out ? out.hex : null, replacesName: out ? nearestFilament(out.hex).name : null });
  }
  return { swaps, layers: layers.length, maxZ, order, loads, conflict, colours: order.length };
}

/** How an object's weight follows its scale: models scale in Z too. */
export const massScale = (o) => (o.kind === "mesh" ? o.scale ** 3 : o.scale ** 2);
export const isMesh = (o) => o && o.kind === "mesh";

// ---- saving ----
/** `inline` writes model data into the text (files); otherwise undo keeps references. */
export function serialize(project, inline = false) {
  return JSON.stringify({
    ...project,
    objects: project.objects.map((o) => o.kind === "mesh" ? { ...o, mesh: packMesh(o.mesh, inline) } : ({ ...o, src: o.src && o.src.dataURL && o.src.dataURL.length < 2_500_000 ? o.src : o.src ? { ...o.src, dataURL: null } : null,
      layers: o.layers.map((l) => ({ ...l, paths: P.pack(l.paths), _v: undefined })) })),
  });
}
export function deserialize(text) {
  const p = JSON.parse(text);
  if (!p || !Array.isArray(p.objects)) throw new Error("That file isn't a StackLite project.");
  const base = newProject();
  return {
    ...base, ...p, plate: { ...base.plate, ...p.plate }, print: { ...base.print, ...p.print },
    objects: p.objects.map((o) => o.kind === "mesh" ? { ...o, layers: [], base: { ...newObject("x", [], base.plate).base, on: false }, mesh: unpackMesh(o.mesh) } : ({ ...o, base: { ...newObject("x", [], base.plate).base, ...o.base }, back: { ...BACK_DEFAULTS, ...o.back }, layers: o.layers.map((l) => ({ ...newLayer(), ...l, paths: P.unpack(l.paths || []) })) })),
  };
}
