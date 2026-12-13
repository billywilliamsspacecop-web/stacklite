// Imported 3D models (STL, OBJ, 3MF) kept at full detail.
//
// A model is stored once, welded, and never changed in place: colours,
// deleted faces and movable parts are separate arrays over its triangles, so
// faces nobody touched export exactly as they came in. Editing works on
// triangle sets: pick a piece, a smooth area, a colour or brush over it, then
// paint it, move it as a part, split it off or delete it. Heavy models are
// drawn from a lighter preview; export always uses every triangle.
import { unzipSync, strFromU8 } from "../vendor/fflate.js";
import { nearestFilament } from "./colors.js?v=20261213c";

// ---------------- small hash table on three int32 keys ----------------
class Hash3 {
  constructor(n) { let cap = 1024; while (cap < n * 2) cap <<= 1; this._alloc(cap); }
  _alloc(cap) { this.mask = cap - 1; this.k = new Int32Array(cap * 3); this.v = new Int32Array(cap).fill(-1); this.n = 0; }
  _h(a, b, c) { let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return h & this.mask; }
  /** The value stored for (a, b, c), or -1. */
  get(a, b, c) {
    const K = this.k, V = this.v; let h = this._h(a, b, c);
    while (V[h] !== -1) { const j = 3 * h; if (K[j] === a && K[j + 1] === b && K[j + 2] === c) return V[h]; h = (h + 1) & this.mask; }
    return -1;
  }
  /** Store `val` unless (a, b, c) is there; returns the stored value either way. */
  put(a, b, c, val) {
    if (this.n * 10 > this.v.length * 6) this._grow();
    const K = this.k, V = this.v; let h = this._h(a, b, c);
    while (V[h] !== -1) { const j = 3 * h; if (K[j] === a && K[j + 1] === b && K[j + 2] === c) return V[h]; h = (h + 1) & this.mask; }
    K[3 * h] = a; K[3 * h + 1] = b; K[3 * h + 2] = c; V[h] = val; this.n++;
    return val;
  }
  _grow() {
    const K = this.k, V = this.v;
    this._alloc(V.length * 2);
    for (let i = 0; i < V.length; i++) if (V[i] !== -1) this.put(K[3 * i], K[3 * i + 1], K[3 * i + 2], V[i]);
  }
}

// ---------------- welding ----------------
/**
 * Merge vertices closer than `tol` mm and drop triangles that collapse.
 * `pos` Float32Array (xyz), `tri` Uint32Array or null for a triangle soup.
 * Returns {pos, tri, keep} where keep[i] is the source triangle of tri i.
 */
export function weld(pos, tri, tol = 1e-4) {
  const nv = pos.length / 3, q = 1 / tol;
  const nt = tri ? tri.length / 3 : nv / 3;
  const table = new Hash3(Math.min(nv, nt + 16));
  const remap = new Int32Array(nv);
  const out = [];
  let count = 0;
  for (let i = 0; i < nv; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2];
    const id = table.put(Math.round(x * q), Math.round(y * q), Math.round(z * q), count);
    if (id === count) { out.push(x, y, z); count++; }
    remap[i] = id;
  }
  const T = new Uint32Array(nt * 3), keep = new Uint32Array(nt);
  let k = 0;
  for (let t = 0; t < nt; t++) {
    const a = remap[tri ? tri[3 * t] : 3 * t], b = remap[tri ? tri[3 * t + 1] : 3 * t + 1], c = remap[tri ? tri[3 * t + 2] : 3 * t + 2];
    if (a === b || b === c || a === c) continue;
    T[3 * k] = a; T[3 * k + 1] = b; T[3 * k + 2] = c; keep[k] = t; k++;
  }
  return { pos: Float32Array.from(out), tri: T.slice(0, 3 * k), keep: keep.slice(0, k) };
}

/** Move a model so it sits centred on X/Y 0 with its lowest point at Z 0. */
export function settle(pos) {
  const b = boxOf(pos);
  const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, z0 = b[2];
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) { out[i] = pos[i] - cx; out[i + 1] = pos[i + 1] - cy; out[i + 2] = pos[i + 2] - z0; }
  return out;
}
export function boxOf(pos) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < b[k]) b[k] = v; if (v > b[k + 3]) b[k + 3] = v; }
  return b;
}

// ---------------- per-model caches ----------------
const adjCache = new WeakMap(), normCache = new WeakMap();
/** For each triangle edge, the triangle across it (-1 for an open edge). */
export function adjacency(geo) {
  let nb = adjCache.get(geo.tri); if (nb) return nb;
  const T = geo.tri, nt = T.length / 3;
  nb = new Int32Array(nt * 3).fill(-1);
  const table = new Hash3(nt * 2);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = T[3 * t + k], b = T[3 * t + (k + 1) % 3];
    const lo = a < b ? a : b, hi = a < b ? b : a, he = 3 * t + k;
    const other = table.put(lo, hi, 0, he);
    if (other === he) continue;
    if (nb[other] === -1 && nb[he] === -1) { nb[other] = t; nb[he] = (other / 3) | 0; }
  }
  adjCache.set(geo.tri, nb);
  return nb;
}
/** Unit normal and area of every triangle: {n: Float32Array(3t), a: Float32Array(t)}. */
export function triNormals(geo) {
  const key = geo.tri; let c = normCache.get(key);
  if (c && c.pos === geo.pos) return c;
  const P = geo.pos, T = geo.tri, nt = T.length / 3;
  const n = new Float32Array(nt * 3), a = new Float32Array(nt);
  for (let t = 0; t < nt; t++) {
    const i = 3 * T[3 * t], j = 3 * T[3 * t + 1], k = 3 * T[3 * t + 2];
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2];
    const wx = P[k] - P[i], wy = P[k + 1] - P[i + 1], wz = P[k + 2] - P[i + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z);
    a[t] = l / 2; if (l > 0) { n[3 * t] = x / l; n[3 * t + 1] = y / l; n[3 * t + 2] = z / l; }
  }
  c = { pos: geo.pos, n, a };
  normCache.set(key, c);
  return c;
}

// ---------------- parts (groups) ----------------
/** Which part each triangle belongs to: Int16Array, -1 for none. */
export function groupIndex(m) {
  const nt = m.geo.tri.length / 3;
  const c = m._gidx;
  if (c && c.groups.length === m.groups.length && c.groups.every((g, i) => g === m.groups[i].tris)) return c.gid;
  const gid = new Int16Array(nt).fill(-1);
  m.groups.forEach((g, i) => { for (const t of g.tris) gid[t] = i; });
  m._gidx = { groups: m.groups.map((g) => g.tris), gid };
  return gid;
}
const centreCache = new WeakMap();
/** The point a part turns and resizes around: its middle in X/Y, its bottom in Z. */
export function groupCentre(m, g) {
  const c = centreCache.get(g.tris);
  if (c && c.pos === m.geo.pos) return c.c;
  const P = m.geo.pos, T = m.geo.tri;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of g.tris) for (let k = 0; k < 3; k++) {
    const i = 3 * T[3 * t + k];
    if (P[i] < x0) x0 = P[i]; if (P[i] > x1) x1 = P[i]; if (P[i + 1] < y0) y0 = P[i + 1]; if (P[i + 1] > y1) y1 = P[i + 1]; if (P[i + 2] < z0) z0 = P[i + 2];
  }
  const out = [(x0 + x1) / 2, (y0 + y1) / 2, isFinite(z0) ? z0 : 0];
  centreCache.set(g.tris, { pos: m.geo.pos, c: out });
  return out;
}
const isMoved = (g) => (+g.dx || 0) || (+g.dy || 0) || (+g.dz || 0) || (+g.rot || 0) || (g.scale > 0 && +g.scale !== 1);

// ---------------- the printable mesh ----------------
const bakeCache = new WeakMap();
/**
 * The model as it prints: parts moved, hidden parts and deleted faces left
 * out, mirrored if asked. In the object's own frame (before plate position,
 * turn and scale). Cached until something changes.
 */
export function bakeMesh(o) {
  const m = o.mesh;
  const sig = JSON.stringify([!!o.mirror, m.groups.map((g) => [g.dx, g.dy, g.dz, g.rot, g.scale, g.visible !== false])]);
  const c = bakeCache.get(m.geo.tri);
  if (c && c.pos === m.geo.pos && c.tcol === m.tcol && c.tdel === m.tdel && c.sig === sig && c.groups.length === m.groups.length && c.groups.every((t, i) => t === m.groups[i].tris)) return c.out;
  const P = m.geo.pos, T = m.geo.tri, nt = T.length / 3, nv = P.length / 3;
  const gid = groupIndex(m);
  const G = m.groups;
  const hidden = G.map((g) => g.visible === false);
  const moved = G.map(isMoved);
  const del = m.tdel;
  const simple = !del && !o.mirror && !hidden.some(Boolean) && !moved.some(Boolean);
  let pos, tri, tcol, src;
  if (simple) { pos = P; tri = T; tcol = m.tcol; src = null; }
  else {
    // a vertex used by a moved part gets its own copy there, so the part comes away cleanly
    const base = new Int32Array(nv).fill(-1);
    const extra = new Map();
    const out = [];
    const xf = G.map((g, i) => {
      if (!moved[i]) return null;
      const [cx, cy, cz] = groupCentre(m, g), r = ((+g.rot || 0) * Math.PI) / 180, k = g.scale > 0 ? +g.scale : 1;
      return { cx, cy, cz, c: Math.cos(r) * k, s: Math.sin(r) * k, k, dx: +g.dx || 0, dy: +g.dy || 0, dz: +g.dz || 0 };
    });
    const mir = o.mirror ? -1 : 1;
    const vert = (v, g) => {
      const f = g >= 0 ? xf[g] : null;
      if (!f) {
        if (base[v] >= 0) return base[v];
        base[v] = out.length / 3; out.push(P[3 * v] * mir, P[3 * v + 1], P[3 * v + 2]); return base[v];
      }
      const key = v * 65536 + g;
      let id = extra.get(key);
      if (id !== undefined) return id;
      const x = P[3 * v] - f.cx, y = P[3 * v + 1] - f.cy, z = P[3 * v + 2] - f.cz;
      id = out.length / 3;
      out.push((f.cx + f.dx + x * f.c - y * f.s) * mir, f.cy + f.dy + x * f.s + y * f.c, f.cz + f.dz + z * f.k);
      extra.set(key, id);
      return id;
    };
    const keepT = [];
    for (let t = 0; t < nt; t++) {
      if (del && del[t]) continue;
      const g = gid[t];
      if (g >= 0 && hidden[g]) continue;
      keepT.push(t);
    }
    tri = new Uint32Array(keepT.length * 3); tcol = new Uint8Array(keepT.length); src = Uint32Array.from(keepT);
    keepT.forEach((t, i) => {
      const g = gid[t];
      const a = vert(T[3 * t], g), b = vert(T[3 * t + 1], g), cc = vert(T[3 * t + 2], g);
      tri[3 * i] = a;
      if (o.mirror) { tri[3 * i + 1] = cc; tri[3 * i + 2] = b; } else { tri[3 * i + 1] = b; tri[3 * i + 2] = cc; }
      tcol[i] = m.tcol[t];
    });
    pos = Float32Array.from(out);
  }
  const out = { pos, tri, tcol, src, ...measure(pos, tri, tcol, m.colors.length) };
  bakeCache.set(m.geo.tri, { pos: P, tcol: m.tcol, tdel: m.tdel, sig, groups: m.groups.map((g) => g.tris), out });
  return out;
}
/** Bounding box, footprint extremes, and per-colour area and height range. */
function measure(pos, tri, tcol, nc) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const used = new Uint8Array(pos.length / 3);
  for (let i = 0; i < tri.length; i++) used[tri[i]] = 1;
  const D = 48, dirs = [];
  for (let i = 0; i < D; i++) dirs.push([Math.cos((i * Math.PI) / D), Math.sin((i * Math.PI) / D)]);
  const best = new Float64Array(D * 2).fill(-Infinity), ext = new Float32Array(D * 4);
  for (let v = 0; v < used.length; v++) {
    if (!used[v]) continue;
    const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2];
    if (x < box[0]) box[0] = x; if (x > box[3]) box[3] = x; if (y < box[1]) box[1] = y; if (y > box[4]) box[4] = y; if (z < box[2]) box[2] = z; if (z > box[5]) box[5] = z;
    for (let d = 0; d < D; d++) {
      const p = x * dirs[d][0] + y * dirs[d][1];
      if (p > best[2 * d]) { best[2 * d] = p; ext[4 * d] = x; ext[4 * d + 1] = y; }
      if (-p > best[2 * d + 1]) { best[2 * d + 1] = -p; ext[4 * d + 2] = x; ext[4 * d + 3] = y; }
    }
  }
  const area = new Float64Array(nc), z0 = new Float64Array(nc).fill(Infinity), z1 = new Float64Array(nc).fill(-Infinity);
  let vol = 0, total = 0;
  for (let t = 0; t < tri.length / 3; t++) {
    const i = 3 * tri[3 * t], j = 3 * tri[3 * t + 1], k = 3 * tri[3 * t + 2];
    const ax = pos[i], ay = pos[i + 1], az = pos[i + 2], bx = pos[j], by = pos[j + 1], bz = pos[j + 2], cx = pos[k], cy = pos[k + 1], cz = pos[k + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    const a = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const c = tcol[t]; area[c] += a; total += a;
    const lo = Math.min(az, bz, cz), hi = Math.max(az, bz, cz);
    if (lo < z0[c]) z0[c] = lo; if (hi > z1[c]) z1[c] = hi;
  }
  if (!isFinite(box[0])) box.fill(0);
  return { box, ext, area, z0, z1, vol: Math.abs(vol), totalArea: total };
}

/** Printable parts of a model object, one per colour, for the plate maths. */
const solveCache = new WeakMap();
export function solveMesh(o) {
  const b = bakeMesh(o);
  const m = o.mesh;
  const k = o.scale || 1;
  const key = m.colors.join(",") + "|" + k;
  const c = solveCache.get(b);
  if (c && c.key === key) return c.out;
  const parts = [];
  const spans = colourSpans(b, m.colors.length);
  // a colour used twice in the palette counts once
  const byHex = new Map();
  m.colors.forEach((hex, i) => {
    if (!(b.area[i] > 0)) return;
    const h = hex.toUpperCase();
    const p = byHex.get(h) || { kind: "mesh", layerId: null, name: nearestFilament(h).name, color: h, paths: [], z0: Infinity, top: -Infinity, area: 0, vol: 0, spans: [] };
    p.z0 = Math.min(p.z0, b.z0[i] * k); p.top = Math.max(p.top, b.z1[i] * k); p.area += b.area[i];
    p.vol += b.totalArea > 0 ? (b.vol * b.area[i]) / b.totalArea : 0;
    for (const [lo, hi] of spans[i]) p.spans.push([lo * k, hi * k]);
    byHex.set(h, p);
  });
  for (const p of byHex.values()) { p.z0 = Math.max(0, p.z0); p.h = Math.max(0.01, p.top - p.z0); delete p.top; p.spans = mergeSpans(p.spans, 0.05); parts.push(p); }
  parts.sort((a, b2) => a.z0 - b2.z0);
  const [x0, y0, , x1, y1] = b.box;
  const out = { parts, bounds: { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, d: b.box[5] }, baseTop: 0, mesh: b };
  solveCache.set(b, { key, out });
  return out;
}

/**
 * Heights where each colour actually shows: the z range of its sloped and
 * upright faces, plus a skin just under a flat top or over a flat bottom.
 * A colour that is only a cap on top doesn't count as running all the way up.
 */
function colourSpans(b, nc) {
  const { pos, tri, tcol } = b;
  const skin = 0.2;
  const per = Array.from({ length: nc }, () => []);
  for (let t = 0; t < tri.length / 3; t++) {
    const i = 3 * tri[3 * t], j = 3 * tri[3 * t + 1], q = 3 * tri[3 * t + 2];
    const az = pos[i + 2], bz = pos[j + 2], cz = pos[q + 2];
    let lo = Math.min(az, bz, cz), hi = Math.max(az, bz, cz);
    if (hi - lo < 1e-4) {
      const nz = (pos[j] - pos[i]) * (pos[q + 1] - pos[i + 1]) - (pos[j + 1] - pos[i + 1]) * (pos[q] - pos[i]);
      if (nz > 0) lo = hi - skin; else hi = lo + skin;
    }
    per[tcol[t]].push([lo, hi]);
  }
  return per.map((a) => mergeSpans(a, 1e-3));
}
function mergeSpans(a, gap) {
  if (a.length < 2) return a;
  a.sort((x, y) => x[0] - y[0]);
  const out = [a[0].slice()];
  for (let n = 1; n < a.length; n++) {
    const L = out[out.length - 1];
    if (a[n][0] <= L[1] + gap) { if (a[n][1] > L[1]) L[1] = a[n][1]; } else out.push(a[n].slice());
  }
  return out;
}

/** Plate footprint and height of a model object. */
export function meshWorldBounds(o, b) {
  const c = Math.cos((o.rot * Math.PI) / 180), s = Math.sin((o.rot * Math.PI) / 180), k = o.scale;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const E = b.ext;
  for (let i = 0; i < E.length; i += 2) {
    const X = o.x + (E[i] * c - E[i + 1] * s) * k, Y = o.y + (E[i] * s + E[i + 1] * c) * k;
    if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1, z1: b.box[5] * k, zmin: b.box[2] * k };
}

// ---------------- lighter preview for drawing ----------------
const prevCache = new WeakMap();
/**
 * What the view draws: the baked mesh itself, or above `max` triangles a
 * vertex-clustered copy. `rep[i]` is a baked triangle that display triangle
 * i stands for (null when they are the same).
 */
export function displayMesh(b, max) {
  if (!max || b.tri.length / 3 <= max) return { pos: b.pos, tri: b.tri, tcol: b.tcol, rep: null, preview: false };
  const c = prevCache.get(b);
  if (c && c.max === max) return c.out;
  const target = max * 0.9;
  let s = Math.sqrt((2 * b.totalArea) / target) || 1;
  let res = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    res = cluster(b, s);
    const n = res.tri.length / 3;
    if (n <= max) break;
    s *= Math.sqrt(n / target) * 1.04;
  }
  const out = { ...res, preview: true };
  prevCache.set(b, { max, out });
  return out;
}
function cluster(b, s) {
  const P = b.pos, T = b.tri, nv = P.length / 3, nt = T.length / 3, q = 1 / s;
  const cells = new Hash3(Math.min(nv, nt));
  const cid = new Int32Array(nv);
  const sum = [];
  let n = 0;
  for (let v = 0; v < nv; v++) {
    const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
    const id = cells.put(Math.floor(x * q), Math.floor(y * q), Math.floor(z * q), n);
    if (id === n) { sum.push(0, 0, 0, 0); n++; }
    cid[v] = id; sum[4 * id] += x; sum[4 * id + 1] += y; sum[4 * id + 2] += z; sum[4 * id + 3]++;
  }
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const w = sum[4 * i + 3] || 1; pos[3 * i] = sum[4 * i] / w; pos[3 * i + 1] = sum[4 * i + 1] / w; pos[3 * i + 2] = sum[4 * i + 2] / w; }
  const seen = new Hash3(nt / 2 + 16);
  const tri = [], rep = [], tcol = [];
  for (let t = 0; t < nt; t++) {
    const a = cid[T[3 * t]], bb = cid[T[3 * t + 1]], c = cid[T[3 * t + 2]];
    if (a === bb || bb === c || a === c) continue;
    // same three corners in any order (and either facing) draw once
    const lo = Math.min(a, bb, c), hi = Math.max(a, bb, c), mid = a + bb + c - lo - hi;
    if (seen.put(lo, mid, hi, t) !== t) continue;
    tri.push(a, bb, c); rep.push(t); tcol.push(b.tcol[t]);
  }
  return { pos, tri: Uint32Array.from(tri), tcol: Uint8Array.from(tcol), rep: Uint32Array.from(rep) };
}

// ---------------- picking faces ----------------
/**
 * Grow a set of triangles from `seed` over shared edges.
 * mode "piece": anything connected; "smooth": while neighbouring faces turn
 * less than `angle` degrees; "colour": the same colour.
 */
export function selectFrom(m, seed, mode, angle = 30) {
  const nb = adjacency(m.geo), nt = m.geo.tri.length / 3;
  const del = m.tdel, col = m.tcol;
  const N = mode === "smooth" ? triNormals(m.geo).n : null, lim = Math.cos((angle * Math.PI) / 180);
  const seen = new Uint8Array(nt), stack = [seed], out = [];
  seen[seed] = 1;
  while (stack.length) {
    const t = stack.pop(); out.push(t);
    for (let k = 0; k < 3; k++) {
      const u = nb[3 * t + k];
      if (u < 0 || seen[u] || (del && del[u])) continue;
      if (mode === "colour" && col[u] !== col[t]) continue;
      if (N && N[3 * t] * N[3 * u] + N[3 * t + 1] * N[3 * u + 1] + N[3 * t + 2] * N[3 * u + 2] < lim) continue;
      seen[u] = 1; stack.push(u);
    }
  }
  return out;
}
/** Every face of one palette colour. */
export function selectColour(m, idx) {
  const out = [];
  for (let t = 0; t < m.tcol.length; t++) if (m.tcol[t] === idx && !(m.tdel && m.tdel[t])) out.push(t);
  return out;
}
/** Faces pointing up (dir 1) or down (dir -1) within `angle` degrees. */
export function selectFacing(m, dir, angle = 20) {
  const N = triNormals(m.geo).n, lim = Math.cos((angle * Math.PI) / 180), out = [];
  for (let t = 0; t < N.length / 3; t++) if (N[3 * t + 2] * dir >= lim && !(m.tdel && m.tdel[t])) out.push(t);
  return out;
}
/** Add every face that shares an edge with the set. */
export function growSet(m, set) {
  const nb = adjacency(m.geo), add = [];
  for (let t = 0; t < set.length; t++) if (set[t]) for (let k = 0; k < 3; k++) { const u = nb[3 * t + k]; if (u >= 0 && !set[u] && !(m.tdel && m.tdel[u])) add.push(u); }
  for (const u of add) set[u] = 1;
  return add.length;
}
/** Faces whose middle is within `r` mm of a point (object frame, as printed). */
export function brushPick(o, point, r) {
  const b = bakeMesh(o);
  let C = b._cent;
  if (!C) {
    const P = b.pos, T = b.tri, n = T.length / 3;
    C = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) C[3 * t + k] = (P[3 * T[3 * t] + k] + P[3 * T[3 * t + 1] + k] + P[3 * T[3 * t + 2] + k]) / 3;
    b._cent = C;
  }
  const r2 = r * r, out = [];
  for (let t = 0; t < C.length / 3; t++) {
    const dx = C[3 * t] - point.x, dy = C[3 * t + 1] - point.y, dz = C[3 * t + 2] - point.z;
    if (dx * dx + dy * dy + dz * dz <= r2) out.push(b.src ? b.src[t] : t);
  }
  return out;
}
/** True when some face in the set shares an edge with a face outside it. */
export function attached(m, tris) {
  const nb = adjacency(m.geo), inSet = new Uint8Array(m.geo.tri.length / 3);
  for (const t of tris) inSet[t] = 1;
  for (const t of tris) for (let k = 0; k < 3; k++) { const u = nb[3 * t + k]; if (u >= 0 && !inSet[u] && !(m.tdel && m.tdel[u])) return true; }
  return false;
}
/** Area-weighted average normal of a set of faces. */
export function averageNormal(m, tris) {
  const { n, a } = triNormals(m.geo);
  let x = 0, y = 0, z = 0;
  for (const t of tris) { x += n[3 * t] * a[t]; y += n[3 * t + 1] * a[t]; z += n[3 * t + 2] * a[t]; }
  const l = Math.hypot(x, y, z);
  return l > 0 ? [x / l, y / l, z / l] : null;
}

// ---------------- changing the model ----------------
/** A copy of the model's points turned so `from` points along `to`, then settled on the plate. */
export function rotateGeo(geo, from, to) {
  const [ax, ay, az] = from, [bx, by, bz] = to;
  let kx = ay * bz - az * by, ky = az * bx - ax * bz, kz = ax * by - ay * bx;
  const s = Math.hypot(kx, ky, kz), c = ax * bx + ay * by + az * bz;
  let R;
  if (s < 1e-9) {
    if (c > 0) R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    else { // half turn about any axis at right angles
      const p = Math.abs(ax) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      kx = ay * p[2] - az * p[1]; ky = az * p[0] - ax * p[2]; kz = ax * p[1] - ay * p[0];
      const l = Math.hypot(kx, ky, kz); kx /= l; ky /= l; kz /= l;
      R = [2 * kx * kx - 1, 2 * kx * ky, 2 * kx * kz, 2 * ky * kx, 2 * ky * ky - 1, 2 * ky * kz, 2 * kz * kx, 2 * kz * ky, 2 * kz * kz - 1];
    }
  } else {
    kx /= s; ky /= s; kz /= s;
    const C = 1 - c;
    R = [c + kx * kx * C, kx * ky * C - kz * s, kx * kz * C + ky * s,
      ky * kx * C + kz * s, c + ky * ky * C, ky * kz * C - kx * s,
      kz * kx * C - ky * s, kz * ky * C + kx * s, c + kz * kz * C];
  }
  const P = geo.pos, out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    out[i] = R[0] * x + R[1] * y + R[2] * z; out[i + 1] = R[3] * x + R[4] * y + R[5] * z; out[i + 2] = R[6] * x + R[7] * y + R[8] * z;
  }
  return { pos: settle(out), tri: geo.tri };
}
/** A new model holding only the given faces (for splitting a piece off). */
export function subMesh(m, tris) {
  const P = m.geo.pos, T = m.geo.tri, map = new Map(), pos = [], tri = new Uint32Array(tris.length * 3), tcol = new Uint8Array(tris.length);
  tris.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const v = T[3 * t + k];
      let id = map.get(v);
      if (id === undefined) { id = pos.length / 3; map.set(v, id); pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); }
      tri[3 * i + k] = id;
    }
    tcol[i] = m.tcol[t];
  });
  return compactColours({ geo: { pos: Float32Array.from(pos), tri }, colors: m.colors.slice(), tcol });
}
/** Drop palette entries no face uses. */
export function compactColours(m) {
  const used = new Uint8Array(m.colors.length);
  for (let t = 0; t < m.tcol.length; t++) used[m.tcol[t]] = 1;
  if (used.every(Boolean)) return m;
  const map = new Uint8Array(m.colors.length), colors = [];
  m.colors.forEach((c, i) => { if (used[i]) { map[i] = colors.length; colors.push(c); } });
  const tcol = new Uint8Array(m.tcol.length);
  for (let t = 0; t < tcol.length; t++) tcol[t] = map[m.tcol[t]] || 0;
  return { ...m, colors: colors.length ? colors : ["#BFBFBF"], tcol };
}

// ---------------- 3MF paint codes ----------------
/** Bambu Studio's per-triangle colour code for a whole triangle on filament `n` (1-based). */
export function paintCode(n) {
  if (n <= 0) return "";
  if (n === 1) return "4";
  if (n === 2) return "8";
  return (n - 3).toString(16).toUpperCase() + "C";
}
/** The filament (1-based, 0 = the part's own) most of a painted triangle uses. */
export function decodePaint(hex) {
  if (!hex) return 0;
  let pos = hex.length - 1, cur = 0, bits = 0, bad = false;
  const read = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (!bits) { if (pos < 0) { bad = true; return v; } cur = parseInt(hex[pos--], 16); if (isNaN(cur)) { bad = true; cur = 0; } bits = 4; }
      v |= (cur & 1) << i; cur >>= 1; bits--;
    }
    return v;
  };
  const w = new Float64Array(24);
  let guard = 0;
  const node = (weight) => {
    if (bad || ++guard > 20000) return;
    const split = read(2);
    if (split === 0) { let s = read(2); if (s === 3) s = read(4) + 3; if (s < w.length) w[s] += weight; return; }
    read(2);
    const n = split + 1;
    for (let i = 0; i < n; i++) node(weight / n);
  };
  node(1);
  let best = 0;
  for (let i = 1; i < w.length; i++) if (w[i] > w[best]) best = i;
  return best;
}

// ---------------- palettes ----------------
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();
export const rgbHex = (r, g, b) => "#" + hex2(r) + hex2(g) + hex2(b);
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})/i.exec(h || ""); const v = m ? parseInt(m[1], 16) : 0xbfbfbf; return [v >> 16, (v >> 8) & 255, v & 255]; };
/** Merge the closest colours (by how much of the model they cover) until at most `max` remain. Returns a map old -> new index and the new list. */
export function reducePalette(colors, weight, max) {
  let list = colors.map((c, i) => ({ c, w: weight[i] || 0, ids: [i] }));
  while (list.length > max) {
    let bi = 0, bj = 1, bd = Infinity;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = hexRgb(list[i].c), b = hexRgb(list[j].c);
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * Math.sqrt(Math.min(list[i].w, list[j].w) + 1);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    const A = list[bi], B = list[bj], keep = A.w >= B.w ? A : B;
    list[bi] = { c: keep.c, w: A.w + B.w, ids: [...A.ids, ...B.ids] };
    list.splice(bj, 1);
  }
  const map = new Uint8Array(colors.length);
  list.forEach((x, k) => x.ids.forEach((i) => (map[i] = k)));
  return { map, colors: list.map((x) => x.c) };
}

// ---------------- reading files ----------------
const DEFAULT_GREY = "#BFBFBF";
/**
 * Read a model file. `files` may hold a matching .mtl for an OBJ.
 * Returns {geo:{pos, tri}, colors, tcol, info:{format, triangles, note}}.
 */
export async function readModel(file, files = []) {
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  let raw;
  if (name.endsWith(".stl")) raw = parseStl(buf);
  else if (name.endsWith(".obj")) {
    const mtlFile = files.find((f) => /\.mtl$/i.test(f.name));
    raw = parseObj(strFromU8(buf), mtlFile ? await mtlFile.text() : "");
  } else if (name.endsWith(".3mf")) raw = parse3mf(buf);
  else throw new Error("that file type isn't a 3D model StackLite reads (STL, OBJ or 3MF)");
  if (!raw.tri.length && !raw.soup) throw new Error("no triangles in that file");
  const w = weld(raw.pos, raw.soup ? null : raw.tri);
  if (!w.tri.length) throw new Error("no usable triangles in that file");
  const tcol = new Uint8Array(w.keep.length);
  if (raw.tcol) for (let i = 0; i < w.keep.length; i++) tcol[i] = raw.tcol[w.keep[i]];
  let colors = raw.colors && raw.colors.length ? raw.colors : [DEFAULT_GREY];
  // keep the palette to what fits a byte, merging the closest
  if (colors.length > 64) {
    const cnt = new Float64Array(colors.length); for (const c of tcol) cnt[c]++;
    const r = reducePalette(colors, cnt, 64); colors = r.colors;
    for (let i = 0; i < tcol.length; i++) tcol[i] = r.map[tcol[i]];
  }
  const m = compactColours({ geo: { pos: settle(w.pos), tri: w.tri }, colors, tcol });
  return { ...m, info: { format: raw.format, triangles: w.tri.length / 3, note: raw.note || "", up: raw.up || "z" } };
}

export function parseStl(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = buf.length >= 84 ? dv.getUint32(80, true) : 0;
  const head = strFromU8(buf.subarray(0, Math.min(400, buf.length)));
  const isBinary = buf.length === 84 + n * 50 || !/^\s*solid[\s\S]*facet/i.test(head);
  if (isBinary) {
    if (buf.length < 84 + n * 50) throw new Error("that STL file looks cut short");
    const pos = new Float32Array(n * 9);
    const attr = new Uint16Array(n);
    let o = 84;
    for (let t = 0; t < n; t++) {
      o += 12;
      for (let k = 0; k < 9; k++) { pos[9 * t + k] = dv.getFloat32(o, true); o += 4; }
      attr[t] = dv.getUint16(o, true); o += 2;
    }
    // some programs (VisCAM, SolidView) keep a colour in the spare two bytes
    const magics = /COLOR=/.test(head);
    const colors = [], tcol = new Uint8Array(n), idx = new Map();
    let coloured = 0;
    for (let t = 0; t < n; t++) {
      const a = attr[t];
      const valid = magics ? !(a & 0x8000) : !!(a & 0x8000);
      if (!valid || !a) { tcol[t] = 0; continue; }
      const r5 = magics ? a & 31 : (a >> 10) & 31, g5 = (a >> 5) & 31, b5 = magics ? (a >> 10) & 31 : a & 31;
      const hex = rgbHex(r5 * 8.226, g5 * 8.226, b5 * 8.226);
      let i = idx.get(hex);
      if (i === undefined) { i = colors.length + 1; idx.set(hex, i); colors.push(hex); }
      tcol[t] = Math.min(255, i); coloured++;
    }
    if (coloured > n * 0.5 && colors.length > 1 && colors.length < 64) return { pos, soup: true, tri: [], colors: [DEFAULT_GREY, ...colors], tcol, format: "STL" };
    return { pos, soup: true, tri: [], format: "STL" };
  }
  const text = strFromU8(buf);
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  const v = [];
  let m;
  while ((m = re.exec(text))) v.push(+m[1], +m[2], +m[3]);
  const nt = Math.floor(v.length / 9);
  return { pos: Float32Array.from(v.slice(0, nt * 9)), soup: true, tri: [], format: "STL (text)" };
}

export function parseObj(text, mtlText = "") {
  const kd = new Map();
  if (mtlText) {
    let cur = null;
    for (const line of mtlText.split(/\r?\n/)) {
      const p = line.trim().split(/\s+/);
      if (p[0] === "newmtl") cur = p.slice(1).join(" ");
      else if (p[0] === "Kd" && cur) kd.set(cur, rgbHex(+p[1] * 255, +p[2] * 255, +p[3] * 255));
    }
  }
  const pos = [], vcol = [], tri = [], tmat = [];
  let hasVc = false;
  const mats = []; const matIdx = new Map(); let cur = -1;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const c0 = line.charCodeAt(0);
    if (c0 === 118 && line.charCodeAt(1) === 32) { // "v "
      const p = line.trim().split(/\s+/);
      pos.push(+p[1], +p[2], +p[3]);
      if (p.length >= 7) { vcol.push(+p[4], +p[5], +p[6]); hasVc = true; } else vcol.push(-1, -1, -1);
    } else if (c0 === 102 && line.charCodeAt(1) === 32) { // "f "
      const p = line.trim().split(/\s+/).slice(1).map((s) => { const i = parseInt(s, 10); return i < 0 ? pos.length / 3 + i : i - 1; });
      for (let k = 1; k + 1 < p.length; k++) { tri.push(p[0], p[k], p[k + 1]); tmat.push(cur); }
    } else if (line.startsWith("usemtl")) {
      const nm = line.slice(6).trim();
      if (!matIdx.has(nm)) { matIdx.set(nm, mats.length); mats.push(nm); }
      cur = matIdx.get(nm);
    }
  }
  const nt = tri.length / 3;
  // OBJ files are usually Y-up; turn them Z-up like the printer
  const P = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) { P[i] = pos[i]; P[i + 1] = -pos[i + 2]; P[i + 2] = pos[i + 1]; }
  const colors = [], tcol = new Uint8Array(nt), idx = new Map();
  const add = (hex) => { let i = idx.get(hex); if (i === undefined) { i = colors.length; idx.set(hex, i); colors.push(hex); } return i; };
  const FALLBACK = ["#BFBFBF", "#C12E1F", "#0A2989", "#3F8E43", "#FEC600", "#F5F5F5", "#1A1A1A", "#E8789B"];
  const vcolOk = hasVc && vcol.some((x) => x >= 0 && x < 0.98);
  for (let t = 0; t < nt; t++) {
    let hex;
    if (vcolOk) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < 3; k++) { const v = tri[3 * t + k]; r += vcol[3 * v]; g += vcol[3 * v + 1]; b += vcol[3 * v + 2]; }
      const s = (x) => Math.round(Math.max(0, Math.min(1, x / 3)) * 15) * 17; // 16 levels a channel
      hex = rgbHex(s(r), s(g), s(b));
    } else if (tmat[t] >= 0) hex = kd.get(mats[tmat[t]]) || FALLBACK[tmat[t] % FALLBACK.length];
    else hex = DEFAULT_GREY;
    tcol[t] = Math.min(255, add(hex));
  }
  let colorsOut = colors, tcolOut = tcol;
  if (colors.length > 16) {
    const cnt = new Float64Array(colors.length); for (const c of tcol) cnt[c]++;
    const r = reducePalette(colors, cnt, 16); colorsOut = r.colors; tcolOut = tcol.map((c) => r.map[c]);
  }
  const note = !vcolOk && mats.length && !mtlText ? "Pick the .mtl file together with the .obj to get its real colours." : "";
  return { pos: P, tri: Uint32Array.from(tri), colors: colorsOut, tcol: tcolOut, format: "OBJ", note, up: "y" };
}

// 3MF: core triangles, base materials and colour groups, Bambu Studio and
// PrusaSlicer painted colours, and the filament each part is set to.
const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const attrRe = /([\w:]+)\s*=\s*"([^"]*)"/g;
function attrs(s) { const o = {}; let m; attrRe.lastIndex = 0; while ((m = attrRe.exec(s))) o[m[1]] = m[2]; return o; }
const localName = (n) => n.replace(/^.*:/, "");
function mul(a, b) { // 3x4 row-vector transforms: p' = p * a, then * b
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
    a[9] * b[0] + a[10] * b[3] + a[11] * b[6] + b[9], a[9] * b[1] + a[10] * b[4] + a[11] * b[7] + b[10], a[9] * b[2] + a[10] * b[5] + a[11] * b[8] + b[11],
  ];
}
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseXf = (s) => { if (!s) return IDENT; const v = s.trim().split(/\s+/).map(Number); return v.length === 12 && v.every(isFinite) ? v : IDENT; };
const normHex = (c) => { const m = /^#?([0-9a-f]{6})/i.exec(c || ""); return m ? "#" + m[1].toUpperCase() : null; };

export function parse3mf(buf) {
  let zip;
  try { zip = unzipSync(buf); } catch { throw new Error("that 3MF file couldn't be opened (it should be a zip)"); }
  const files = {};
  for (const [k, v] of Object.entries(zip)) files[k.replace(/^\/+/, "").toLowerCase()] = v;
  const text = (p) => { const f = files[p.replace(/^\/+/, "").toLowerCase()]; return f ? strFromU8(f) : null; };
  let rootPath = "3d/3dmodel.model";
  const rels = text("_rels/.rels");
  if (rels) { const m = /Target="([^"]+\.model)"/i.exec(rels); if (m) rootPath = m[1].replace(/^\/+/, "").toLowerCase(); }
  if (!files[rootPath]) rootPath = Object.keys(files).find((k) => k.endsWith(".model"));
  if (!rootPath) throw new Error("no model inside that 3MF file");

  // filament colours and part filaments written by Bambu Studio / OrcaSlicer
  let filament = [];
  const ps = text("metadata/project_settings.config");
  if (ps) { try { const j = JSON.parse(ps); if (Array.isArray(j.filament_colour)) filament = j.filament_colour.map(normHex); } catch { /* not JSON */ } }
  const extruderOf = new Map(); // object id (as text) -> filament
  const ms = text("metadata/model_settings.config");
  if (ms) {
    const re = /<(object|part)\b([^>]*)>([\s\S]*?)(?=<(?:object|part|\/object)\b)/g;
    let m;
    while ((m = re.exec(ms))) {
      const a = attrs(m[2]); const e = /key="extruder"\s+value="(\d+)"/.exec(m[3]);
      if (a.id && e) extruderOf.set((m[1] === "part" ? "p" : "o") + a.id, +e[1]);
    }
  }

  // read every model file the build uses
  const docs = new Map();
  const loadDoc = (path) => {
    path = path.replace(/^\/+/, "").toLowerCase();
    if (docs.has(path)) return docs.get(path);
    const src = text(path); if (src == null) { docs.set(path, null); return null; }
    const unit = UNITS[(/<model\b[^>]*\bunit="(\w+)"/.exec(src) || [])[1]] || 1;
    const mats = new Map(); // resource id -> [hex]
    const resRe = /<((?:\w+:)?(?:basematerials|colorgroup))\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let r;
    while ((r = resRe.exec(src))) {
      const id = attrs(r[2]).id; const list = [];
      const itemRe = /<(?:\w+:)?(?:base|color)\b([^>]*)\/?>/g; let it;
      while ((it = itemRe.exec(r[3]))) { const a = attrs(it[1]); list.push(normHex(a.displaycolor || a.color) || DEFAULT_GREY); }
      mats.set(id, list);
    }
    const objects = new Map();
    const objRe = /<((?:\w+:)?object)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let o;
    while ((o = objRe.exec(src))) objects.set(attrs(o[2]).id, { a: attrs(o[2]), body: o[3] });
    const doc = { path, unit, mats, objects, src };
    docs.set(path, doc);
    return doc;
  };
  const root = loadDoc(rootPath);
  const items = [];
  { const re = /<(?:\w+:)?item\b([^>]*)\/?>/g; let m; while ((m = re.exec(root.src))) items.push(attrs(m[1])); }
  if (!items.length) for (const id of root.objects.keys()) items.push({ objectid: id });

  const pos = [], tcolHex = [];
  let painted = 0, triCount = 0;
  const emit = (doc, ob, xf, ext) => {
    const body = ob.body, k = doc.unit;
    const vs = [];
    const vRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/g; let m;
    while ((m = vRe.exec(body))) { const a = attrs(m[1]); vs.push(+a.x, +a.y, +a.z); }
    const X = new Float32Array(vs.length);
    for (let i = 0; i < vs.length; i += 3) {
      const x = vs[i], y = vs[i + 1], z = vs[i + 2];
      X[i] = (x * xf[0] + y * xf[3] + z * xf[6] + xf[9]) * k;
      X[i + 1] = (x * xf[1] + y * xf[4] + z * xf[7] + xf[10]) * k;
      X[i + 2] = (x * xf[2] + y * xf[5] + z * xf[8] + xf[11]) * k;
    }
    const det = xf[0] * (xf[4] * xf[8] - xf[5] * xf[7]) - xf[1] * (xf[3] * xf[8] - xf[5] * xf[6]) + xf[2] * (xf[3] * xf[7] - xf[4] * xf[6]);
    const opid = ob.a.pid, opix = ob.a.pindex != null ? +ob.a.pindex : 0;
    const partHex = filament[ext - 1] || null;
    const tRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/g;
    while ((m = tRe.exec(body))) {
      const a = attrs(m[1]);
      const v1 = +a.v1, v2 = +a.v2, v3 = +a.v3;
      const order = det < 0 ? [v1, v3, v2] : [v1, v2, v3];
      for (const v of order) pos.push(X[3 * v], X[3 * v + 1], X[3 * v + 2]);
      let hex = null;
      const code = a.paint_color || a["slic3rpe:mmu_segmentation"];
      if (code) { const s = decodePaint(code); if (s > 0) { hex = filament[s - 1] || FILAMENT_GUESS[(s - 1) % FILAMENT_GUESS.length]; painted++; } }
      if (!hex) {
        const pid = a.pid || opid;
        if (pid && doc.mats.has(pid)) { const list = doc.mats.get(pid); hex = list[a.p1 != null ? +a.p1 : opix] || list[0]; }
      }
      if (!hex) hex = partHex || (ext ? FILAMENT_GUESS[(ext - 1) % FILAMENT_GUESS.length] : DEFAULT_GREY);
      tcolHex.push(hex); triCount++;
    }
  };
  const walk = (doc, id, xf, ext, depth) => {
    if (!doc || depth > 16) return;
    const ob = doc.objects.get(id); if (!ob) return;
    const own = extruderOf.get("p" + id) || extruderOf.get("o" + id) || ext;
    if (/<(?:\w+:)?mesh\b/.test(ob.body)) emit(doc, ob, xf, own);
    const cRe = /<(?:\w+:)?component\b([^>]*)\/?>/g; let m;
    while ((m = cRe.exec(ob.body))) {
      const a = attrs(m[1]);
      const path = a["p:path"] || Object.entries(a).find(([key]) => localName(key) === "path")?.[1];
      const sub = path ? loadDoc(path) : doc;
      const cx = parseXf(a.transform);
      const childExt = extruderOf.get("p" + a.objectid) || own;
      walk(sub, a.objectid, mul(cx, xf), childExt, depth + 1);
    }
  };
  for (const it of items) {
    const ext = extruderOf.get("o" + it.objectid) || 0;
    walk(root, it.objectid, parseXf(it.transform), ext, 0);
  }
  if (!triCount) throw new Error("no triangles in that 3MF file");
  const colors = [], idx = new Map(), tcol = new Uint8Array(triCount);
  tcolHex.forEach((h, t) => { let i = idx.get(h); if (i === undefined) { i = colors.length; idx.set(h, i); colors.push(h); } tcol[t] = Math.min(255, i); });
  return { pos: Float32Array.from(pos), soup: true, tri: [], colors, tcol, format: painted ? "3MF (painted colours)" : "3MF" };
}
// colours for filament numbers when a 3MF names a filament but not its colour
const FILAMENT_GUESS = ["#F5F5F5", "#1A1A1A", "#C12E1F", "#0A2989", "#FEC600", "#3F8E43", "#E8789B", "#F99963"];

// ---------------- saving models in projects ----------------
// Undo keeps references to the (never changed) arrays; files hold them as base64.
const BLOBS = new Map(), IDS = new WeakMap();
let blobN = 0;
const TYPES = { f32: Float32Array, u32: Uint32Array, u8: Uint8Array, i16: Int16Array };
const typeName = (a) => a instanceof Float32Array ? "f32" : a instanceof Uint32Array ? "u32" : a instanceof Int16Array ? "i16" : "u8";
function b64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
export function packArr(a, inline) {
  if (!a) return null;
  if (inline) return { $t: typeName(a), b64: b64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)) };
  let id = IDS.get(a);
  if (!id) { id = "b" + (++blobN).toString(36); IDS.set(a, id); BLOBS.set(id, a); }
  return { $b: id };
}
export function unpackArr(x) {
  if (!x) return null;
  if (x.$b) { const a = BLOBS.get(x.$b); if (!a) throw new Error("a model's data is no longer in memory"); return a; }
  if (x.$t) { const u8 = unb64(x.b64); const T = TYPES[x.$t] || Uint8Array; return new T(u8.buffer, 0, u8.byteLength / T.BYTES_PER_ELEMENT); }
  return null;
}
export function packMesh(m, inline) {
  return {
    geo: { pos: packArr(m.geo.pos, inline), tri: packArr(m.geo.tri, inline) },
    colors: m.colors, tcol: packArr(m.tcol, inline), tdel: packArr(m.tdel, inline),
    groups: m.groups.map((g) => ({ ...g, tris: packArr(g.tris, inline) })),
    info: m.info,
  };
}
export function unpackMesh(p) {
  return {
    geo: { pos: unpackArr(p.geo.pos), tri: unpackArr(p.geo.tri) },
    colors: p.colors || [DEFAULT_GREY], tcol: unpackArr(p.tcol), tdel: unpackArr(p.tdel),
    groups: (p.groups || []).map((g) => ({ ...g, tris: unpackArr(g.tris) })),
    info: p.info || {},
  };
}
/** Forget arrays that no undo step or the current project refers to any more. */
export function pruneBlobs(texts, live) {
  if (BLOBS.size < 8) return;
  const keep = new Set();
  for (const t of texts) { const re = /"\$b":"(b[0-9a-z]+)"/g; let m; while ((m = re.exec(t))) keep.add(m[1]); }
  for (const a of live) { const id = IDS.get(a); if (id) keep.add(id); }
  for (const id of [...BLOBS.keys()]) if (!keep.has(id)) BLOBS.delete(id);
}
/** Arrays the project uses right now. */
export function liveArrays(project) {
  const out = [];
  for (const o of project.objects) if (o.mesh) { const m = o.mesh; out.push(m.geo.pos, m.geo.tri, m.tcol); if (m.tdel) out.push(m.tdel); for (const g of m.groups) out.push(g.tris); }
  return out;
}
