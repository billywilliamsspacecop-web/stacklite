// Starter items for game design: simple low-poly meshes built in code, in
// millimetres (real-world sizes), with Z up. Each item keeps its settings on
// the object (o.gen), so size, bevel, detail and seed can be changed and the
// item rebuilt. Colours are a list per item; faces point at them by index.

const TAU = Math.PI * 2;

/** A random number source that repeats for the same seed. */
function rng(seed) {
  let s = (seed | 0) * 2654435761 >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Collects triangles. Polygons are wound so they face away from `inside`. */
class Builder {
  constructor() { this.pos = []; this.tri = []; this.col = []; }
  v(x, y, z) { this.pos.push(x, y, z); return this.pos.length / 3 - 1; }
  /** A convex polygon of points [x,y,z]; `out` is a point it should face away from (or a normal [nx,ny,nz] with dir=true). */
  poly(pts, c, inside, dir = false) {
    pts = pts.filter((p, i) => { const q = pts[(i + pts.length - 1) % pts.length]; return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 1e-6; });
    const n = pts.length; if (n < 3) return;
    const [a, b, d] = [pts[0], pts[1], pts[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    let flip;
    if (dir) flip = nx * inside[0] + ny * inside[1] + nz * inside[2] < 0;
    else {
      const cx = pts.reduce((s, p) => s + p[0], 0) / n, cy = pts.reduce((s, p) => s + p[1], 0) / n, cz = pts.reduce((s, p) => s + p[2], 0) / n;
      flip = nx * (cx - inside[0]) + ny * (cy - inside[1]) + nz * (cz - inside[2]) < 0;
    }
    const ids = pts.map((p) => this.v(p[0], p[1], p[2]));
    if (flip) ids.reverse();
    for (let i = 1; i < n - 1; i++) { this.tri.push(ids[0], ids[i], ids[i + 1]); this.col.push(c); }
  }
  /** A box from (x0,y0,z0) to (x1,y1,z1) with its edges cut at 45° by `b` mm. */
  box(x0, y0, z0, x1, y1, z1, c, b = 0) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, hz = (z1 - z0) / 2;
    b = Math.max(0, Math.min(b, hx * 0.49, hy * 0.49, hz * 0.49));
    const C = [cx, cy, cz];
    const P = (sx, sy, sz, ax) => [cx + sx * (ax === 0 ? hx : hx - b), cy + sy * (ax === 1 ? hy : hy - b), cz + sz * (ax === 2 ? hz : hz - b)];
    const S = [-1, 1];
    if (b <= 0) {
      for (const s of S) {
        this.poly([[cx + s * hx, cy - hy, cz - hz], [cx + s * hx, cy + hy, cz - hz], [cx + s * hx, cy + hy, cz + hz], [cx + s * hx, cy - hy, cz + hz]], c, C);
        this.poly([[cx - hx, cy + s * hy, cz - hz], [cx + hx, cy + s * hy, cz - hz], [cx + hx, cy + s * hy, cz + hz], [cx - hx, cy + s * hy, cz + hz]], c, C);
        this.poly([[cx - hx, cy - hy, cz + s * hz], [cx + hx, cy - hy, cz + s * hz], [cx + hx, cy + hy, cz + s * hz], [cx - hx, cy + hy, cz + s * hz]], c, C);
      }
      return;
    }
    for (const s of S) {
      this.poly([P(s, -1, -1, 0), P(s, 1, -1, 0), P(s, 1, 1, 0), P(s, -1, 1, 0)], c, C);
      this.poly([P(-1, s, -1, 1), P(1, s, -1, 1), P(1, s, 1, 1), P(-1, s, 1, 1)], c, C);
      this.poly([P(-1, -1, s, 2), P(1, -1, s, 2), P(1, 1, s, 2), P(-1, 1, s, 2)], c, C);
    }
    // the 12 cut edges and 8 cut corners
    for (const i of S) for (const j of S) {
      this.poly([P(i, j, -1, 0), P(i, j, -1, 1), P(i, j, 1, 1), P(i, j, 1, 0)], c, C); // along z
      this.poly([P(i, -1, j, 0), P(i, -1, j, 2), P(i, 1, j, 2), P(i, 1, j, 0)], c, C); // along y
      this.poly([P(-1, i, j, 1), P(-1, i, j, 2), P(1, i, j, 2), P(1, i, j, 1)], c, C); // along x
      for (const k of S) this.poly([P(i, j, k, 0), P(i, j, k, 1), P(i, j, k, 2)], c, C);
    }
  }
  /** A tapered cylinder (a cone when r1 is 0) standing on z0, with `n` sides. */
  cyl(cx, cy, z0, z1, r0, r1, n, c, { top = true, bottom = true, twist = 0 } = {}) {
    const C = [cx, cy, (z0 + z1) / 2];
    const ring = (r, z, t) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + t; return [cx + r * Math.cos(a), cy + r * Math.sin(a), z]; });
    const A = ring(r0, z0, 0), B = ring(r1, z1, twist);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (r1 > 1e-6) this.poly([A[i], A[j], B[j], B[i]], c, C); else this.poly([A[i], A[j], [cx, cy, z1]], c, C);
    }
    if (bottom && r0 > 1e-6) this.poly(A, c, [0, 0, -1], true);
    if (top && r1 > 1e-6) this.poly(B, c, [0, 0, 1], true);
  }
  /** A lumpy ball: an icosphere pushed in and out by a seeded noise, flattened below `flat`. */
  rock(cx, cy, cz, rx, ry, rz, sub, c, rand, rough = 0.22, flat = -Infinity) {
    const t = (1 + Math.sqrt(5)) / 2;
    let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => { const l = Math.hypot(...p); return p.map((v) => v / l); });
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) {
      const mid = new Map(), m = (a, b) => { const k = a < b ? a + "_" + b : b + "_" + a; if (mid.has(k)) return mid.get(k); const p = V[a].map((v, i) => (v + V[b][i]) / 2), l = Math.hypot(...p); V.push(p.map((v) => v / l)); mid.set(k, V.length - 1); return V.length - 1; };
      F = F.flatMap(([a, b, d]) => { const ab = m(a, b), bd = m(b, d), da = m(d, a); return [[a, ab, da], [b, bd, ab], [d, da, bd], [ab, bd, da]]; });
    }
    // a few random bumps, so neighbouring points move together
    const bumps = Array.from({ length: 7 }, () => { const u = rand() * 2 - 1, a = rand() * TAU, s = Math.sqrt(1 - u * u); return [[s * Math.cos(a), s * Math.sin(a), u], (rand() - 0.5) * 2 * rough]; });
    const P = V.map((p) => {
      let k = 1;
      for (const [d, h] of bumps) { const dot = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; k += h * Math.max(0, dot) ** 3; }
      const z = Math.max(flat, cz + p[2] * rz * k);
      return [cx + p[0] * rx * k, cy + p[1] * ry * k, z];
    });
    const base = this.pos.length / 3;
    for (const p of P) this.v(p[0], p[1], p[2]);
    for (const [a, b, d] of F) { this.tri.push(base + a, base + b, base + d); this.col.push(c); }
  }
  /** A bevelled base: a box whose top is pulled in by ix, iy, so its sides slope like a plinth. */
  plinth(x0, y0, x1, y1, z0, z1, ix, iy, c) {
    const C = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const B = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]];
    const T = [[x0 + ix, y0 + iy, z1], [x1 - ix, y0 + iy, z1], [x1 - ix, y1 - iy, z1], [x0 + ix, y1 - iy, z1]];
    this.poly(B, c, C); if (x1 - x0 - 2 * ix > 1e-6 && y1 - y0 - 2 * iy > 1e-6) this.poly(T, c, C);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.poly([B[i], B[j], T[j], T[i]], c, C); }
  }
  /**
   * Raised bricks in running bond on one wall face. face: "x" or "y" (the axis the face
   * looks along), at: where the face sits, s: +1/-1 which way it looks. The bricks run
   * from a0 to a1 along the face and z0 to z1 up it, standing t proud. holes: [a0,a1,z0,z1]
   * areas to leave clear (windows, doors).
   */
  bricks(face, at, s, a0, a1, z0, z1, rows, per, t, c, holes = [], b = 0) {
    const bh = (z1 - z0) / rows, bw = (a1 - a0) / per, g = Math.min(bh, bw) * 0.14;
    for (let r = 0; r < rows; r++) {
      const zb = z0 + r * bh + g / 2, zt = z0 + (r + 1) * bh - g / 2, off = r % 2 ? bw / 2 : 0;
      for (let k = -1; k <= per; k++) {
        let u0 = a0 + k * bw + off + g / 2, u1 = u0 + bw - g;
        u0 = Math.max(a0, u0); u1 = Math.min(a1, u1);
        if (u1 - u0 < bw * 0.25) continue;
        if (holes.some(([h0, h1, hz0, hz1]) => u1 > h0 && u0 < h1 && zt > hz0 && zb < hz1)) continue;
        const d0 = at, d1 = at + s * t;
        if (face === "y") this.box(u0, Math.min(d0, d1), zb, u1, Math.max(d0, d1), zt, c, b);
        else this.box(Math.min(d0, d1), u0, zb, Math.max(d0, d1), u1, zt, c, b);
      }
    }
  }
  /** Stone corner blocks (quoins) up a wall corner at (cx, cy), facing out along sx and sy: long and short in turn. */
  quoins(cx, cy, sx, sy, z0, z1, n, L, S, t, c, b = 0) {
    const ch = (z1 - z0) / n, g = ch * 0.12;
    for (let k = 0; k < n; k++) {
      const a = k % 2 ? S : L, e = k % 2 ? L : S;
      const xa = cx - sx * a, xb = cx + sx * t, ya = cy - sy * e, yb = cy + sy * t;
      this.box(Math.min(xa, xb), Math.min(ya, yb), z0 + k * ch + g / 2, Math.max(xa, xb), Math.max(ya, yb), z0 + (k + 1) * ch - g / 2, c, b);
    }
  }
  /** A pitched roof: a solid prism with its ridge along X (or Y when alongY), eaves at z0, ridge at z1. */
  gable(x0, y0, x1, y1, z0, z1, c, alongY = false) {
    const C = [(x0 + x1) / 2, (y0 + y1) / 2, z0 + (z1 - z0) / 3];
    if (!alongY) {
      const ym = (y0 + y1) / 2, end = (x) => [[x, y0, z0], [x, y1, z0], [x, ym, z1]];
      const A = end(x0), B = end(x1);
      this.poly(A, c, C); this.poly(B, c, C);
      this.poly([A[0], B[0], B[2], A[2]], c, C); this.poly([A[1], B[1], B[2], A[2]], c, C); this.poly([A[0], B[0], B[1], A[1]], c, C);
    } else {
      const xm = (x0 + x1) / 2, end = (y) => [[x0, y, z0], [x1, y, z0], [xm, y, z1]];
      const A = end(y0), B = end(y1);
      this.poly(A, c, C); this.poly(B, c, C);
      this.poly([A[0], B[0], B[2], A[2]], c, C); this.poly([A[1], B[1], B[2], A[2]], c, C); this.poly([A[0], B[0], B[1], A[1]], c, C);
    }
  }
  /** A cylinder lying along Y (a wheel or a log), centred on (cx, cz), from y0 to y1. */
  wheel(cx, y0, y1, cz, r, n, c) {
    if (y0 > y1) [y0, y1] = [y1, y0];
    const C = [cx, (y0 + y1) / 2, cz];
    const ring = (y) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)]; });
    const A = ring(y0), B = ring(y1);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.poly([A[i], A[j], B[j], B[i]], c, C); }
    this.poly(A, c, [0, -1, 0], true); this.poly(B, c, [0, 1, 0], true);
  }
  /** box() with its corners in any order. */
  bx(x0, y0, z0, x1, y1, z1, c, b = 0) { this.box(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), c, b); }
  result(colors) {
    return { pos: Float32Array.from(this.pos), tri: Uint32Array.from(this.tri), tcol: Uint8Array.from(this.col), colors };
  }
}

/** Sides on a round thing for a detail level (1 coarse … 4 fine). */
const sides = (detail, base) => Math.max(5, Math.round(base * [0, 0.5, 1, 1.6, 2.4][Math.max(1, Math.min(4, detail | 0))]));

// The toy look: overscaled trim, stone corner blocks standing proud of the walls,
// heavy stepped roof slabs, bevelled plinths, raised brick, big inset windows and a
// few flat colours per item, each its own colour piece so a print still stacks well.
const TRIM = "#A8A69E", BRICK = "#7B5548", GLASS = "#A9D4F2";

/** Boxes on one wall face: u runs along the face, o out from it (negative goes into the wall). */
function face(B, ax, at, s) {
  return (u0, u1, o0, o1, z0, z1, c, b = 0) => ax === "y" ? B.bx(u0, at + s * o0, z0, u1, at + s * o1, z1, c, b) : B.bx(at + s * o0, u0, z0, at + s * o1, u1, z1, c, b);
}
/** A window or door: an inset fill, chunky jambs, a stepped lintel and (for windows) a sill. Returns the area to keep clear of bricks. */
function opening(F, a0, a1, z0, z1, t, fw, trim, fill, { sill = true, b = 0, mullion = false } = {}) {
  F(a0, a1, -t * 0.2, t * 0.35, z0, z1, fill);
  F(a0 - fw, a0, -t * 0.1, t * 1.4, z0, z1, trim, b);
  F(a1, a1 + fw, -t * 0.1, t * 1.4, z0, z1, trim, b);
  F(a0 - fw * 1.8, a1 + fw * 1.8, -t * 0.1, t * 2.0, z1, z1 + fw * 1.2, trim, b);
  F(a0 - fw * 1.4, a1 + fw * 1.4, -t * 0.1, t * 1.6, z1 + fw * 1.2, z1 + fw * 1.8, trim, b);
  if (sill) F(a0 - fw * 1.5, a1 + fw * 1.5, -t * 0.1, t * 1.9, z0 - fw * 0.9, z0, trim, b);
  if (mullion) F((a0 + a1) / 2 - fw * 0.3, (a0 + a1) / 2 + fw * 0.3, -t * 0.1, t * 0.8, z0, z1, trim);
  return [a0 - fw * 1.9, a1 + fw * 1.9, z0 - fw, z1 + fw * 1.9];
}
/** The four faces of a box-shaped building of half-size X by Y: front looks to −Y. */
const faces = (B, X, Y) => ({
  front: { F: face(B, "y", -Y, -1), ax: "y", at: -Y, s: -1, half: X },
  back: { F: face(B, "y", Y, 1), ax: "y", at: Y, s: 1, half: X },
  left: { F: face(B, "x", -X, -1), ax: "x", at: -X, s: -1, half: Y },
  right: { F: face(B, "x", X, 1), ax: "x", at: X, s: 1, half: Y },
});
/** A heavy roof: a cornice band, an overhanging slab and a stepped top, from z. Returns the top. */
function roofSlab(B, X, Y, z, h, c, b) {
  B.box(-X * 0.86, -Y * 0.86, z, X * 0.86, Y * 0.86, z + h * 0.3, c, b);
  B.box(-X, -Y, z + h * 0.3, X, Y, z + h * 0.75, c, b);
  B.box(-X * 0.9, -Y * 0.9, z + h * 0.75, X * 0.9, Y * 0.9, z + h, c, b);
  return z + h;
}
const brickRows = (detail, n) => Math.max(4, Math.round(n * [0, 0.6, 1, 1.4, 1.8][Math.max(1, Math.min(4, detail | 0))]));

export const STARTERS = {
  shop: {
    name: "Shop", cat: "buildings", size: [1800, 1500, 2600], bevel: 20, colors: [TRIM, BRICK, GLASS, "#C8553D", "#F1ECE2"],
    note: "A chunky little shop: raised brick, stone corners, a heavy roof and a blank sign to letter.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, pz = h * 0.07, WX = X * 0.8, WY = Y * 0.8, wt = h * 0.8;
      const t = Math.min(w, d) * 0.03, fw = Math.min(w, d) * 0.035, bb = Math.min(bevel, t * 0.6);
      B.plinth(-X * 0.97, -Y * 0.97, X * 0.97, Y * 0.97, 0, pz, pz * 0.9, pz * 0.9, 0);
      B.box(-WX, -WY, pz, WX, WY, wt, 1, bevel * 0.3);
      const L = Math.min(WX, WY) * 0.26, S = L * 0.6;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) B.quoins(sx * WX, sy * WY, sx, sy, pz, wt, 6, L, S, t * 1.2, 0, bb);
      const f = faces(B, WX, WY), rows = brickRows(detail, 11);
      // front: a big shop window, a door, and a sign band over both
      const hf = [opening(f.front.F, -0.66 * WX, 0.08 * WX, pz + h * 0.1, h * 0.56, t, fw, 0, 2, { b: bb, mullion: true }),
        opening(f.front.F, 0.28 * WX, 0.62 * WX, pz, h * 0.56, t, fw, 0, 3, { sill: false, b: bb })];
      f.front.F(0.36 * WX, 0.54 * WX, t * 0.3, t * 0.55, h * 0.38, h * 0.52, 2);
      f.front.F(0.32 * WX, 0.36 * WX, t * 0.3, t * 0.9, h * 0.3, h * 0.33, 0);
      f.front.F(-0.78 * WX, 0.78 * WX, -t * 0.1, t * 1.0, h * 0.62, h * 0.72, 4, bb);
      f.front.F(-0.82 * WX, 0.82 * WX, -t * 0.1, t * 2.2, h * 0.72, h * 0.75, 0, bb);
      hf.push([-0.84 * WX, 0.84 * WX, h * 0.6, h * 0.8]);
      const hs = [opening(f.left.F, -0.42 * WY, 0.42 * WY, h * 0.26, h * 0.56, t, fw, 0, 2, { b: bb })];
      const hr = [opening(f.right.F, -0.42 * WY, 0.42 * WY, h * 0.26, h * 0.56, t, fw, 0, 2, { b: bb })];
      const hb = [opening(f.back.F, -0.25 * WX, 0.25 * WX, h * 0.38, h * 0.6, t, fw, 0, 2, { b: bb })];
      for (const [k, holes] of [["front", hf], ["back", hb], ["left", hs], ["right", hr]]) {
        const q = f[k]; B.bricks(q.ax, q.at, q.s, -q.half + S, q.half - S, pz, wt, rows, Math.max(4, Math.round(q.half / (h * 0.06))), t * 0.35, 1, holes);
      }
      const top = roofSlab(B, X, Y, wt, h * 0.14, 0, bevel);
      B.box(X * 0.36, Y * 0.12, top - h * 0.02, X * 0.62, Y * 0.46, top + h * 0.1, 1, bb);
      B.box(X * 0.32, Y * 0.08, top + h * 0.1, X * 0.66, Y * 0.5, top + h * 0.13, 0, bb);
      return B;
    },
  },
  cottage: {
    name: "Cottage", cat: "buildings", size: [2400, 2000, 2800], bevel: 20, colors: [TRIM, "#E6D8B8", GLASS, "#9C3B2E", "#4F7CAC"],
    note: "A plaster cottage with a pitched roof, stone corners and a front door.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, pz = h * 0.06, WX = X * 0.84, WY = Y * 0.8, wt = h * 0.56;
      const t = Math.min(w, d) * 0.028, fw = Math.min(w, d) * 0.032, bb = Math.min(bevel, t * 0.6);
      B.plinth(-X * 0.95, -Y * 0.95, X * 0.95, Y * 0.95, 0, pz, pz * 0.9, pz * 0.9, 0);
      B.box(-WX, -WY, pz, WX, WY, wt, 1, bevel * 0.3);
      const L = Math.min(WX, WY) * 0.22, S = L * 0.6;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) B.quoins(sx * WX, sy * WY, sx, sy, pz, wt, 5, L, S, t * 1.2, 0, bb);
      const f = faces(B, WX, WY);
      opening(f.front.F, -0.15 * WX, 0.15 * WX, pz, h * 0.42, t, fw, 0, 4, { sill: false, b: bb });
      f.front.F(0.08 * WX, 0.11 * WX, t * 0.3, t * 0.8, h * 0.22, h * 0.25, 0);
      for (const a of [-1, 1]) opening(f.front.F, a > 0 ? 0.34 * WX : -0.66 * WX, a > 0 ? 0.66 * WX : -0.34 * WX, h * 0.2, h * 0.42, t, fw, 0, 2, { b: bb, mullion: detail >= 2 });
      for (const k of ["left", "right"]) opening(f[k].F, -0.3 * WY, 0.3 * WY, h * 0.2, h * 0.42, t, fw, 0, 2, { b: bb, mullion: detail >= 2 });
      for (const a of [-1, 1]) opening(f.back.F, a > 0 ? 0.3 * WX : -0.6 * WX, a > 0 ? 0.6 * WX : -0.3 * WX, h * 0.2, h * 0.42, t, fw, 0, 2, { b: bb });
      B.plinth(-0.26 * WX, -WY - t * 5, 0.26 * WX, -WY, 0, pz * 1.2, pz * 0.4, pz * 0.4, 0); // door step
      B.box(-X * 0.94, -Y * 0.92, wt, X * 0.94, Y * 0.92, wt + h * 0.045, 0, bevel);
      B.gable(-X, -Y, X, Y, wt + h * 0.045, h * 0.94, 3);
      B.box(X * 0.34, Y * 0.04, wt + h * 0.1, X * 0.58, Y * 0.36, h * 0.97, 0, bb);
      B.box(X * 0.3, 0, h * 0.97, X * 0.62, Y * 0.4, h, 0, bb);
      return B;
    },
  },
  apartment: {
    name: "Apartment block", cat: "buildings", size: [1800, 1800, 4800], bevel: 20, colors: [TRIM, "#9A5E46", GLASS, "#3D5A73"],
    note: "A brick block, a few floors tall, with floor bands, a heavy cornice and a water tank.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, pz = h * 0.035, WX = X * 0.82, WY = Y * 0.82, wt = h * 0.84;
      const t = Math.min(w, d) * 0.028, fw = Math.min(w, d) * 0.03, bb = Math.min(bevel, t * 0.6);
      const floors = detail >= 3 ? 4 : 3, fh = (wt - pz) / floors;
      B.plinth(-X * 0.96, -Y * 0.96, X * 0.96, Y * 0.96, 0, pz, pz * 0.8, pz * 0.8, 0);
      B.box(-WX, -WY, pz, WX, WY, wt, 1, bevel * 0.3);
      const L = Math.min(WX, WY) * 0.24, S = L * 0.6;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) B.quoins(sx * WX, sy * WY, sx, sy, pz, wt, floors * 3, L, S, t * 1.2, 0, bb);
      for (let i = 1; i < floors; i++) B.box(-WX - t * 0.8, -WY - t * 0.8, pz + i * fh - fh * 0.04, WX + t * 0.8, WY + t * 0.8, pz + i * fh + fh * 0.04, 0, bb);
      const f = faces(B, WX, WY);
      for (const k of ["front", "back", "left", "right"]) {
        const q = f[k], holes = [];
        for (let i = 0; i < floors; i++) {
          const z0 = pz + i * fh;
          if (k === "front" && i === 0) { holes.push(opening(q.F, -0.2 * q.half, 0.2 * q.half, z0, z0 + fh * 0.72, t, fw, 0, 3, { sill: false, b: bb })); continue; }
          for (const a of [-1, 1]) holes.push(opening(q.F, a > 0 ? 0.18 * q.half : -0.58 * q.half, a > 0 ? 0.58 * q.half : -0.18 * q.half, z0 + fh * 0.24, z0 + fh * 0.7, t, fw, 0, 2, { b: bb }));
        }
        for (let i = 0; i < floors; i++) B.bricks(q.ax, q.at, q.s, -q.half + S, q.half - S, pz + i * fh + fh * 0.05, pz + (i + 1) * fh - fh * 0.05, brickRows(detail, 4), 6, t * 0.35, 1, holes);
      }
      const top = roofSlab(B, X, Y, wt, h * 0.08, 0, bevel), n = sides(detail, 10), r = Math.min(X, Y) * 0.22;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) B.box(-X * 0.2 + sx * r * 0.6 - r * 0.08, Y * 0.2 + sy * r * 0.6 - r * 0.08, top, -X * 0.2 + sx * r * 0.6 + r * 0.08, Y * 0.2 + sy * r * 0.6 + r * 0.08, top + h * 0.04, 0);
      B.cyl(-X * 0.2, Y * 0.2, top + h * 0.04, top + h * 0.1, r, r, n, 3);
      B.cyl(-X * 0.2, Y * 0.2, top + h * 0.1, top + h * 0.13, r * 1.05, r * 0.3, n, 0);
      return B;
    },
  },
  car: {
    name: "Car", cat: "vehicles", size: [2200, 1100, 900], bevel: 70, colors: ["#D9483B", GLASS, "#2B2B2E", "#B9B9B2", "#F5E6A8"],
    note: "A chunky toy car: rounded body, big wheels, glass all round.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, n = sides(detail, 14), g = Math.min(w, d) * 0.015, r = h * 0.26;
      B.box(-X, -Y * 0.86, h * 0.24, X, Y * 0.86, h * 0.56, 0, bevel);
      B.box(-X * 0.98, -Y * 0.84, h * 0.17, X * 0.98, Y * 0.84, h * 0.26, 3, bevel * 0.5);
      B.box(-X * 0.5, -Y * 0.78, h * 0.5, X * 0.28, Y * 0.78, h * 0.94, 0, bevel);
      for (const sy of [-1, 1]) {
        const y0 = sy * Y * 0.78, y1 = sy * (Y * 0.78 + g);
        B.bx(-X * 0.44, y0, h * 0.62, -X * 0.12, y1, h * 0.86, 1);
        B.bx(-X * 0.06, y0, h * 0.62, X * 0.2, y1, h * 0.86, 1);
        for (const sx of [-1, 1]) {
          B.wheel(sx * X * 0.56, sy * Y * 0.6, sy * Y, r, r, n, 2);
          B.wheel(sx * X * 0.56, sy * Y, sy * Y * 1.04, r, r * 0.55, n, 3);
        }
      }
      B.bx(X * 0.28, -Y * 0.66, h * 0.62, X * 0.28 + g, Y * 0.66, h * 0.88, 1);
      B.bx(-X * 0.5 - g, -Y * 0.66, h * 0.62, -X * 0.5, Y * 0.66, h * 0.88, 1);
      for (const sx of [-1, 1]) {
        B.bx(sx * X * 0.95, -Y * 0.86, h * 0.16, sx * X * 1.04, Y * 0.86, h * 0.3, 3, bevel * 0.4);
        for (const sy of [-1, 1]) B.bx(sx * X * 0.97, sy * Y * 0.52, h * 0.38, sx * X * 1.02, sy * Y * 0.78, h * 0.5, 4, bevel * 0.2);
      }
      B.bx(X * 0.97, -Y * 0.36, h * 0.34, X * 1.02, Y * 0.36, h * 0.46, 3, bevel * 0.2);
      return B;
    },
  },
  tree: {
    name: "Pine tree", cat: "nature", bevel: 0, size: [1500, 1500, 3400], colors: ["#5B3A23", "#3E6B35", "#2F8F4E"],
    note: "A chunky pine: a flared trunk under four stepped tiers, each with a thick rim.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder(), n = Math.max(8, sides(detail, 9)), r = rng(seed), R = Math.min(w, d) / 2;
      B.cyl(0, 0, 0, h * 0.05, R * 0.24, R * 0.16, n, 0);
      B.cyl(0, 0, h * 0.05, h * 0.3, R * 0.16, R * 0.13, n, 0);
      const T = 4;
      for (let i = 0; i < T; i++) {
        const z0 = h * (0.16 + i * 0.18), rr = R * (1 - i * 0.2), c = i % 2 ? 2 : 1, tw = r() * 0.4;
        B.cyl(0, 0, z0, z0 + h * 0.05, rr * 0.9, rr, n, c, { twist: tw });
        B.cyl(0, 0, z0 + h * 0.05, i === T - 1 ? h : z0 + h * 0.27, rr, i === T - 1 ? 0 : rr * 0.34, n, c, { twist: tw });
      }
      return B;
    },
  },
  oak: {
    name: "Oak tree", cat: "nature", size: [2000, 2000, 3200], bevel: 0, colors: ["#6B4A2F", "#4E9A3E", "#6DB54F"],
    note: "A round, puffy tree: a stout trunk under lumpy leaf clumps. Shuffle for a new shape.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder(), R = Math.min(w, d) / 2, n = sides(detail, 9), r = rng(seed), sub = Math.min(3, detail | 0), j = () => (r() - 0.5) * R * 0.15;
      B.cyl(0, 0, 0, h * 0.06, R * 0.26, R * 0.15, n, 0);
      B.cyl(0, 0, h * 0.06, h * 0.5, R * 0.15, R * 0.11, n, 0);
      B.rock(j(), j(), h * 0.62, R * 0.78, R * 0.78, h * 0.22, sub, 1, r, 0.18);
      B.rock(-R * 0.4 + j(), R * 0.2 + j(), h * 0.52, R * 0.5, R * 0.5, h * 0.16, sub, 2, r, 0.18);
      B.rock(R * 0.42 + j(), -R * 0.18 + j(), h * 0.55, R * 0.48, R * 0.48, h * 0.15, sub, 2, r, 0.18);
      B.rock(j(), j(), h * 0.82, R * 0.46, R * 0.46, h * 0.16, sub, 1, r, 0.18);
      return B;
    },
  },
  cypress: {
    name: "Cypress tree", cat: "nature", size: [900, 900, 3400], bevel: 0, colors: ["#6B4A2F", "#2E6B3A", "#3F8A47"],
    note: "A tall, narrow tree of puffy stacked tufts. Shuffle for a new shape.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder(), R = Math.min(w, d) / 2, n = sides(detail, 8), r = rng(seed), sub = Math.min(3, detail | 0);
      B.cyl(0, 0, 0, h * 0.04, R * 0.3, R * 0.2, n, 0);
      B.cyl(0, 0, h * 0.04, h * 0.2, R * 0.2, R * 0.16, n, 0);
      const T = 5;
      for (let i = 0; i < T; i++) {
        const k = 1 - i / T * 0.62, zc = h * (0.24 + i * 0.15);
        B.rock((r() - 0.5) * R * 0.08, (r() - 0.5) * R * 0.08, zc, R * k, R * k, h * 0.1, sub, i % 2 ? 2 : 1, r, 0.14);
      }
      B.cyl(0, 0, h * 0.88, h, R * 0.24, 0, n, 1);
      return B;
    },
  },
  bush: {
    name: "Bush", cat: "nature", size: [1000, 1000, 650], bevel: 0, colors: ["#4E9A3E", "#E86A8A"],
    note: "A round shrub with a few flowers. Shuffle for a new shape.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder(), R = Math.min(w, d) / 2, r = rng(seed), sub = Math.min(3, detail | 0);
      B.rock(0, 0, h * 0.42, R * 0.7, R * 0.7, h * 0.48, sub, 0, r, 0.2, 0);
      B.rock(-R * 0.4, R * 0.25, h * 0.3, R * 0.5, R * 0.5, h * 0.34, sub, 0, r, 0.2, 0);
      B.rock(R * 0.38, -R * 0.22, h * 0.3, R * 0.5, R * 0.5, h * 0.32, sub, 0, r, 0.2, 0);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + r() * 0.5, u = 0.25 + r() * 0.55, s = Math.sqrt(1 - u * u), f = R * 0.15;
        B.rock(Math.cos(a) * s * R * 0.7 * 1.1, Math.sin(a) * s * R * 0.7 * 1.1, h * 0.42 + u * h * 0.48 * 1.08, f, f, f * 0.7, 1, 1, r, 0);
      }
      return B;
    },
  },
  rock: {
    name: "Rock", cat: "nature", bevel: 0, size: [700, 550, 420], colors: ["#6B6B73"],
    note: "A lumpy boulder. Change the seed for a new shape.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder();
      B.rock(0, 0, h * 0.42, w / 2, d / 2, h * 0.58, Math.min(4, 1 + (detail | 0)), 0, rng(seed), 0.35, 0);
      return B;
    },
  },
  crate: {
    name: "Crate", cat: "props", size: [600, 600, 600], bevel: 24, colors: ["#C08A55", "#6E4428", "#9A9A94"],
    note: "A toy crate: chunky frame, raised planks and metal corner caps.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), f = Math.min(w, d, h) * 0.14, x = w / 2, y = d / 2, ci = f * 0.6;
      B.box(-x + ci, -y + ci, ci, x - ci, y - ci, h - ci, 0, bevel * 0.4);
      // raised planks on each side and the top
      const k = detail >= 3 ? 4 : 3, span = h - 2 * f, pg = span * 0.06, pt = f * 0.3;
      for (let i = 0; i < k; i++) {
        const z0 = f + (i * span) / k + pg / 2, z1 = f + ((i + 1) * span) / k - pg / 2;
        for (const s of [-1, 1]) {
          B.bx(-x + f, s * (y - ci), z0, x - f, s * (y - ci + pt), z1, 0, bevel * 0.25);
          B.bx(s * (x - ci), -y + f, z0, s * (x - ci + pt), y - f, z1, 0, bevel * 0.25);
        }
        const y0 = -y + f + (i * (d - 2 * f)) / k + pg / 2, y1 = -y + f + ((i + 1) * (d - 2 * f)) / k - pg / 2;
        B.box(-x + f, y0, h - ci, x - f, y1, h - ci + pt, 0, bevel * 0.25);
      }
      const bar = (x0, y0, z0, x1, y1, z1) => B.box(x0, y0, z0, x1, y1, z1, 1, bevel);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) bar(sx * x - (sx > 0 ? f : 0), sy * y - (sy > 0 ? f : 0), 0, sx * x + (sx < 0 ? f : 0), sy * y + (sy < 0 ? f : 0), h);
      for (const z of [0, h - f]) {
        for (const sy of [-1, 1]) bar(-x + f, sy > 0 ? y - f : -y, z, x - f, sy > 0 ? y : -y + f, z + f);
        for (const sx of [-1, 1]) bar(sx > 0 ? x - f : -x, -y + f, z, sx > 0 ? x : -x + f, y - f, z + f);
      }
      const c = f * 1.45, o = f * 0.12;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [0, 1]) B.bx(sx * (x + o), sy * (y + o), sz ? h + o : -o * 0, sx * (x - c), sy * (y - c), sz ? h - c : c, 2, bevel);
      return B;
    },
  },
  lamp: {
    name: "Lamp post", cat: "props", size: [520, 520, 3400], bevel: 10, colors: ["#2F3A40", TRIM, "#F6E7A1"],
    note: "A street lamp on a stone plinth: a stout fluted post and a big lantern under a heavy cap.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), R = Math.min(w, d) / 2, n = sides(detail, 10);
      B.plinth(-R, -R, R, R, 0, h * 0.05, R * 0.22, R * 0.22, 1);
      B.box(-R * 0.66, -R * 0.66, h * 0.05, R * 0.66, R * 0.66, h * 0.14, 1, bevel);
      B.cyl(0, 0, h * 0.14, h * 0.2, R * 0.52, R * 0.36, n, 0);
      B.cyl(0, 0, h * 0.2, h * 0.74, R * 0.36, R * 0.26, n, 0);
      for (const z of [0.2, 0.42]) B.cyl(0, 0, h * z, h * (z + 0.03), R * 0.44, R * 0.44, n, 0);
      B.cyl(0, 0, h * 0.74, h * 0.78, R * 0.26, R * 0.44, n, 0);
      B.box(-R * 0.6, -R * 0.6, h * 0.78, R * 0.6, R * 0.6, h * 0.81, 1, bevel);
      B.box(-R * 0.46, -R * 0.46, h * 0.81, R * 0.46, R * 0.46, h * 0.92, 2);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) B.bx(sx * R * 0.42, sy * R * 0.42, h * 0.81, sx * R * 0.56, sy * R * 0.56, h * 0.92, 0, bevel * 0.5);
      B.box(-R * 0.74, -R * 0.74, h * 0.92, R * 0.74, R * 0.74, h * 0.95, 1, bevel);
      B.plinth(-R * 0.6, -R * 0.6, R * 0.6, R * 0.6, h * 0.95, h * 0.985, R * 0.46, R * 0.46, 0);
      B.cyl(0, 0, h * 0.98, h, R * 0.12, R * 0.08, n, 0);
      return B;
    },
  },
  bench: {
    name: "Bench", cat: "props", size: [1600, 650, 850], bevel: 12, colors: ["#B07A48", "#3A3D42"],
    note: "A park bench: wooden slats on chunky iron ends.",
    build({ size: [w, d, h], bevel }) {
      const B = new Builder(), X = w / 2, Y = d / 2;
      for (const sx of [-1, 1]) {
        B.bx(sx * X * 0.78, -Y * 0.9, 0, sx * X * 0.92, -Y * 0.7, h * 0.5, 1, bevel);
        B.bx(sx * X * 0.78, Y * 0.62, 0, sx * X * 0.92, Y * 0.82, h, 1, bevel);
        B.bx(sx * X * 0.78, -Y, h * 0.46, sx * X * 0.92, Y * 0.82, h * 0.52, 1, bevel);
        B.bx(sx * X * 0.76, -Y, h * 0.6, sx * X * 0.94, Y * 0.3, h * 0.66, 1, bevel);
        B.bx(sx * X * 0.78, -Y * 0.9, h * 0.52, sx * X * 0.92, -Y * 0.78, h * 0.6, 1);
      }
      for (let i = 0; i < 3; i++) B.box(-X, -Y * 0.92 + i * Y * 0.52, h * 0.52, X, -Y * 0.92 + i * Y * 0.52 + Y * 0.44, h * 0.58, 0, bevel);
      for (const z of [0.66, 0.84]) B.box(-X, Y * 0.5, h * z, X, Y * 0.62, h * (z + 0.12), 0, bevel);
      return B;
    },
  },
  fence: {
    name: "Fence", cat: "props", size: [1000, 120, 900], bevel: 8, colors: ["#E2D6BC", "#8A6A44"],
    note: "Pointed pickets on two rails, 1 m long so sections line up.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, k = detail >= 3 ? 6 : 4, pw = (w / k) * 0.62;
      for (const z of [0.24, 0.62]) B.box(-X, Y * 0.3, h * z, X, Y, h * (z + 0.1), 1, bevel);
      for (let i = 0; i < k; i++) {
        const cx = -X + (i + 0.5) * (w / k);
        B.box(cx - pw / 2, -Y, 0, cx + pw / 2, Y * 0.3, h * 0.82, 0, bevel);
        B.plinth(cx - pw / 2, -Y, cx + pw / 2, Y * 0.3, h * 0.82, h, pw / 2, 0, 0);
      }
      return B;
    },
  },
  platform: {
    name: "Platform", cat: "ground", size: [1500, 1500, 500], bevel: 30, colors: ["#8E8E96", "#7FC25C", "#6A6A72"],
    note: "A stone block on a bevelled plinth, with a thick grass slab on top.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, t = Math.min(w, d) * 0.032;
      B.plinth(-X * 0.96, -Y * 0.96, X * 0.96, Y * 0.96, 0, h * 0.12, X * 0.06, Y * 0.06, 2);
      B.box(-X * 0.86, -Y * 0.86, h * 0.12, X * 0.86, Y * 0.86, h * 0.7, 0, bevel * 0.5);
      const rows = detail >= 3 ? 3 : 2, per = detail >= 3 ? 5 : 4;
      for (const [ax, at, s, half] of [["y", -Y * 0.86, -1, X * 0.86], ["y", Y * 0.86, 1, X * 0.86], ["x", -X * 0.86, -1, Y * 0.86], ["x", X * 0.86, 1, Y * 0.86]])
        B.bricks(ax, at, s, -half, half, h * 0.14, h * 0.68, rows, per, t, 0, [], Math.min(bevel, t));
      B.box(-X * 0.92, -Y * 0.92, h * 0.68, X * 0.92, Y * 0.92, h * 0.76, 2, bevel * 0.5);
      B.box(-X, -Y, h * 0.76, X, Y, h * 0.92, 1, bevel);
      B.box(-X * 0.93, -Y * 0.93, h * 0.92, X * 0.93, Y * 0.93, h, 1, bevel);
      return B;
    },
  },
  wall: {
    name: "Wall tile", cat: "ground", size: [1000, 260, 1000], bevel: 12, colors: ["#8A5A48", "#CFC6B8", TRIM],
    note: "Raised brick between half pillars, 1 m wide: two tiles side by side make a full pillar.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), x = w / 2, y = d / 2, pz = h * 0.08, ct = h * 0.86, core = y * 0.56, t = y * 0.16;
      B.plinth(-x, -y, x, y, 0, pz, 0, y * 0.22, 2);
      B.box(-x, -core, pz, x, core, ct, 1);
      const P = w * 0.1, S = P * 0.6, n = 5;
      for (const sx of [-1, 1]) {
        const ch = (ct - pz) / n;
        for (let k = 0; k < n; k++) { const a = k % 2 ? S : P; B.bx(sx * x, -core - t * 1.6, pz + k * ch + ch * 0.06, sx * (x - a), core + t * 1.6, pz + (k + 1) * ch - ch * 0.06, 2, Math.min(bevel, t)); }
      }
      for (const s of [-1, 1]) B.bricks("y", s * core, s, -x + S, x - S, pz, ct, brickRows(detail, 6), 4, t, 0, [], Math.min(bevel, t * 0.5));
      B.box(-x, -y * 0.92, ct, x, y * 0.92, ct + h * 0.07, 2, bevel);
      B.box(-x, -y * 0.7, ct + h * 0.07, x, y * 0.7, h, 2, bevel);
      return B;
    },
  },
  floor: {
    name: "Floor tile", cat: "ground", size: [1000, 1000, 100], bevel: 14, colors: ["#B4B4AE", "#4A4A50", "#8E8E88"],
    note: "Chunky bevelled pavers in a grout bed, 1 m square.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), x = w / 2, y = d / 2, n = detail >= 3 ? 3 : 2, g = Math.min(w, d) * 0.02;
      B.box(-x, -y, 0, x, y, h * 0.5, 1);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x0 = -x + (i * w) / n + g, x1 = -x + ((i + 1) * w) / n - g, y0 = -y + (j * d) / n + g, y1 = -y + ((j + 1) * d) / n - g, c = (i + j) % 2 ? 2 : 0;
        B.box(x0, y0, 0, x1, y1, h * 0.78, c, Math.min(bevel, h * 0.3));
        const pad = Math.min(x1 - x0, y1 - y0) * 0.12;
        B.box(x0 + pad, y0 + pad, h * 0.78, x1 - pad, y1 - pad, h, c, Math.min(bevel, h * 0.18));
      }
      return B;
    },
  },
  road: {
    name: "Road tile", cat: "ground", size: [2000, 2000, 120], bevel: 10, colors: ["#3B3B40", TRIM, "#F2D45C"],
    note: "Asphalt between kerbs with a dashed centre line, 2 m long so sections line up.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), X = w / 2, Y = d / 2, k = detail >= 3 ? 3 : 2;
      B.box(-X, -Y * 0.74, 0, X, Y * 0.74, h * 0.6, 0);
      for (const s of [-1, 1]) { B.bx(-X, s * Y, 0, X, s * Y * 0.74, h, 1, bevel); B.bx(-X, s * Y * 0.74, h * 0.6, X, s * Y * 0.78, h * 0.85, 1, bevel * 0.5); }
      for (let i = 0; i < k; i++) { const c = -X + (i + 0.5) * (w / k), L = (w / k) * 0.25; B.box(c - L, -Y * 0.03, h * 0.6, c + L, Y * 0.03, h * 0.66, 2); }
      return B;
    },
  },
  character: {
    name: "Character", cat: "people", hidden: true, size: [600, 300, 1800], colors: ["#E9E9EC", "#6B6B73"],
    note: "A blank mannequin, 1.8 m tall, to pose or build on.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), u = h / 18, bw = w / 6, n = sides(detail, 10), b = Math.min(bevel, u * 0.4);
      const dd = d / 2;
      // legs, hips, torso, shoulders, arms, neck, head
      for (const s of [-1, 1]) B.box(s * u * 0.25, -dd * 0.55, 0, s * u * 2.1, dd * 0.55, u * 8.2, 1, b);
      B.box(-u * 2.3, -dd * 0.65, u * 7.8, u * 2.3, dd * 0.65, u * 9.4, 1, b);
      B.box(-u * 2.5, -dd * 0.7, u * 9.3, u * 2.5, dd * 0.7, u * 14.4, 0, b);
      for (const s of [-1, 1]) B.box(s * u * 2.7, -dd * 0.45, u * 7.6, s * (u * 2.7 + bw), dd * 0.45, u * 14.2, 0, b);
      B.cyl(0, 0, u * 14.4, u * 15.2, u * 0.6, u * 0.6, n, 0);
      B.rock(0, 0, u * 16.5, u * 1.25, u * 1.15, u * 1.5, Math.min(3, detail | 0), 0, rng(1), 0, u * 15.1);
      return B;
    },
  },
};
export const STARTER_IDS = Object.keys(STARTERS);
/** Starter items sorted into the Add menu's groups. */
export const STARTER_CATS = [["buildings", "Buildings"], ["vehicles", "Vehicles"], ["nature", "Nature"], ["props", "Street props"], ["ground", "Ground and walls"]];

/** Settings for a new starter item. */
export function starterGen(type) {
  const S = STARTERS[type];
  return { type, size: S.size.slice(), bevel: S.bevel ?? Math.round(Math.min(...S.size) * 0.03), detail: 2, seed: 1 };
}

/** Build a starter item's mesh from its settings. Returns {pos, tri, tcol, colors}. */
export function buildStarter(gen, colors) {
  const S = STARTERS[gen.type];
  const B = S.build({ size: gen.size.map((v) => Math.max(1, +v || 1)), bevel: Math.max(0, +gen.bevel || 0), detail: Math.max(1, Math.min(4, +gen.detail || 2)), seed: gen.seed | 0 });
  const r = B.result(colors && colors.length === S.colors.length ? colors.slice() : S.colors.slice());
  // bumps, overhangs and arms can poke past the nominal box: fit it so Width/Depth/Height read true
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = r.pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const want = gen.size.map((v) => Math.max(1, +v || 1));
  const f = [0, 1, 2].map((k) => (hi[k] - lo[k] > 1e-6 ? want[k] / (hi[k] - lo[k]) : 1));
  for (let i = 0; i < r.pos.length; i += 3) for (let k = 0; k < 3; k++) r.pos[i + k] = k === 2 ? (r.pos[i + k] - lo[2]) * f[2] : (r.pos[i + k] - (lo[k] + hi[k]) / 2) * f[k];
  return r;
}
