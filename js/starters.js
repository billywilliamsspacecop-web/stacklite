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
  result(colors) {
    return { pos: Float32Array.from(this.pos), tri: Uint32Array.from(this.tri), tcol: Uint8Array.from(this.col), colors };
  }
}

/** Sides on a round thing for a detail level (1 coarse … 4 fine). */
const sides = (detail, base) => Math.max(5, Math.round(base * [0, 0.5, 1, 1.6, 2.4][Math.max(1, Math.min(4, detail | 0))]));

export const STARTERS = {
  crate: {
    name: "Crate", size: [600, 600, 600], colors: ["#B98552", "#5B3A23"],
    note: "A wooden crate: planks with a darker frame.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), f = Math.min(w, d, h) * 0.1, x = w / 2, y = d / 2;
      B.box(-x + f * 0.3, -y + f * 0.3, f * 0.3, x - f * 0.3, y - f * 0.3, h - f * 0.3, 0, bevel * 0.5);
      const bar = (x0, y0, z0, x1, y1, z1) => B.box(x0, y0, z0, x1, y1, z1, 1, bevel);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) bar(sx * x - (sx > 0 ? f : 0), sy * y - (sy > 0 ? f : 0), 0, sx * x + (sx < 0 ? f : 0), sy * y + (sy < 0 ? f : 0), h);
      for (const z of [0, h - f]) {
        for (const sy of [-1, 1]) bar(-x + f, sy > 0 ? y - f : -y, z, x - f, sy > 0 ? y : -y + f, z + f);
        for (const sx of [-1, 1]) bar(sx > 0 ? x - f : -x, -y + f, z, sx > 0 ? x : -x + f, y - f, z + f);
      }
      // a plank line across each side
      if (detail >= 2) for (const sy of [-1, 1]) bar(-x + f, sy > 0 ? y - f * 0.6 : -y, h / 2 - f / 2, x - f, sy > 0 ? y : -y + f * 0.6, h / 2 + f / 2);
      return B;
    },
  },
  rock: {
    name: "Rock", size: [700, 550, 420], colors: ["#6B6B73"],
    note: "A lumpy boulder. Change the seed for a new shape.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder();
      B.rock(0, 0, h * 0.42, w / 2, d / 2, h * 0.58, Math.min(4, 1 + (detail | 0)), 0, rng(seed), 0.35, 0);
      return B;
    },
  },
  tree: {
    name: "Tree", size: [1400, 1400, 3200], colors: ["#5B3A23", "#3E6B35", "#2F8F4E"],
    note: "A low-poly pine: trunk and three tiers of needles.",
    build({ size: [w, d, h], detail, seed }) {
      const B = new Builder(), n = sides(detail, 9), r = rng(seed), R = Math.min(w, d) / 2;
      B.cyl(0, 0, 0, h * 0.28, R * 0.14, R * 0.11, n, 0);
      for (let i = 0; i < 3; i++) {
        const z0 = h * (0.2 + i * 0.22), z1 = z0 + h * (0.42 - i * 0.04), rr = R * (1 - i * 0.24);
        B.cyl(0, 0, z0, z1, rr, 0, n, i % 2 ? 2 : 1, { twist: r() * 0.3 });
      }
      return B;
    },
  },
  platform: {
    name: "Platform", size: [1500, 1500, 400], colors: ["#7F7F87", "#7FC25C"],
    note: "A stone block with a grass top, for level layouts.",
    build({ size: [w, d, h], bevel }) {
      const B = new Builder(), x = w / 2, y = d / 2, top = Math.min(h * 0.2, 80);
      B.box(-x, -y, 0, x, y, h - top, 0, bevel);
      B.box(-x - 10, -y - 10, h - top, x + 10, y + 10, h, 1, Math.min(bevel, top / 2));
      return B;
    },
  },
  wall: {
    name: "Wall tile", size: [1000, 200, 1000], colors: ["#A04A3A", "#D9CFC0"],
    note: "Bricks on mortar, 1 m wide so tiles line up.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), x = w / 2, y = d / 2, rows = Math.max(3, Math.round(4 * Math.max(1, detail))), bh = h / rows, gap = Math.min(bh, w) * 0.08;
      B.box(-x + gap, -y + gap, 0, x - gap, y - gap, h, 1); // mortar core
      const per = Math.max(2, Math.round(rows / 2));
      for (let i = 0; i < rows; i++) {
        const bw = w / per, off = i % 2 ? bw / 2 : 0;
        for (let k = -1; k <= per; k++) {
          let x0 = -x + k * bw + off + gap / 2, x1 = x0 + bw - gap;
          x0 = Math.max(-x, x0); x1 = Math.min(x, x1);
          if (x1 - x0 < gap) continue;
          B.box(x0, -y, i * bh + gap / 2, x1, y, (i + 1) * bh - gap / 2, 0, Math.min(bevel, gap));
        }
      }
      return B;
    },
  },
  floor: {
    name: "Floor tile", size: [1000, 1000, 60], colors: ["#A7A7AE", "#3A3A40"],
    note: "Four stone slabs in a grout bed, 1 m square.",
    build({ size: [w, d, h], bevel, detail }) {
      const B = new Builder(), x = w / 2, y = d / 2, n = detail >= 3 ? 3 : 2, g = Math.min(w, d) * 0.015;
      B.box(-x, -y, 0, x, y, h * 0.6, 1);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const x0 = -x + (i * w) / n + g, x1 = -x + ((i + 1) * w) / n - g, y0 = -y + (j * d) / n + g, y1 = -y + ((j + 1) * d) / n - g;
        B.box(x0, y0, 0, x1, y1, h, 0, Math.min(bevel, h / 3));
      }
      return B;
    },
  },
  character: {
    name: "Character", size: [600, 300, 1800], colors: ["#E9E9EC", "#6B6B73"],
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

/** Settings for a new starter item. */
export function starterGen(type) {
  const S = STARTERS[type];
  return { type, size: S.size.slice(), bevel: type === "rock" ? 0 : Math.round(Math.min(...S.size) * 0.03), detail: 2, seed: 1 };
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
