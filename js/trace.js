// Picture -> colour layers. A logo is read into a small canvas, its colours
// are grouped (k-means in Lab, or snapped to a palette you give it), stray
// specks are cleaned up, and each colour's area is traced into outlines with
// holes. SVGs skip all that: their own shapes are grouped by fill colour.
import { SVGLoader } from "../vendor/SVGLoader.js";
import * as P from "./clip.js?v=20261213c";
import { hexToRgb, rgbToHex, rgbToLab, deltaE, nearestFilament } from "./colors.js?v=20261213c";

const yieldUI = () => new Promise((r) => setTimeout(r, 0));

export async function fileToImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
}

/** Pixels of `img`, long side capped at `maxSide`. */
export function readPixels(img, maxSide) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(iw, ih));
  const w = Math.max(8, Math.round(iw * k)), h = Math.max(8, Math.round(ih * k));
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, w, h);
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}

// ---------- colour grouping ----------
function kmeans(samples, k, iters = 14) {
  const n = samples.length / 3;
  const cent = new Float64Array(k * 3);
  // k-means++ seeding (deterministic: first pick = most common-ish, rest farthest-weighted)
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let first = Math.floor(rnd() * n);
  cent.set(samples.subarray(first * 3, first * 3 + 3), 0);
  const d2 = new Float64Array(n).fill(Infinity);
  for (let c = 1; c < k; c++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const dx = samples[3 * i] - cent[3 * (c - 1)], dy = samples[3 * i + 1] - cent[3 * (c - 1) + 1], dz = samples[3 * i + 2] - cent[3 * (c - 1) + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < d2[i]) d2[i] = d;
      sum += d2[i];
    }
    let t = rnd() * sum, pick = 0;
    for (let i = 0; i < n; i++) { t -= d2[i]; if (t <= 0) { pick = i; break; } }
    cent.set(samples.subarray(pick * 3, pick * 3 + 3), c * 3);
  }
  const lab = new Int32Array(n);
  const counts = new Float64Array(k);
  for (let it = 0; it < iters; it++) {
    const acc = new Float64Array(k * 3);
    counts.fill(0);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const dx = samples[3 * i] - cent[3 * c], dy = samples[3 * i + 1] - cent[3 * c + 1], dz = samples[3 * i + 2] - cent[3 * c + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = c; }
      }
      lab[i] = best; counts[best]++;
      acc[3 * best] += samples[3 * i]; acc[3 * best + 1] += samples[3 * i + 1]; acc[3 * best + 2] += samples[3 * i + 2];
    }
    for (let c = 0; c < k; c++) if (counts[c]) { cent[3 * c] = acc[3 * c] / counts[c]; cent[3 * c + 1] = acc[3 * c + 1] / counts[c]; cent[3 * c + 2] = acc[3 * c + 2] / counts[c]; }
  }
  const out = [];
  for (let c = 0; c < k; c++) if (counts[c]) out.push({ lab: [cent[3 * c], cent[3 * c + 1], cent[3 * c + 2]], count: counts[c] });
  return out;
}

/** Merge centres closer than `de` (ΔE) and drop ones under `minShare` of the picture. */
function tidyCentres(cents, de, minShare) {
  cents = cents.map((c) => ({ ...c }));
  let merged = true;
  while (merged && cents.length > 1) {
    merged = false;
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < cents.length; i++) for (let j = i + 1; j < cents.length; j++) {
      const d = deltaE(cents[i].lab, cents[j].lab);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    if (bd < de) {
      const a = cents[bi], b = cents[bj], t = a.count + b.count;
      a.lab = a.lab.map((v, k) => (v * a.count + b.lab[k] * b.count) / t);
      a.count = t; cents.splice(bj, 1); merged = true;
    }
  }
  const total = cents.reduce((s, c) => s + c.count, 0);
  const keep = cents.filter((c) => c.count / total >= minShare);
  return keep.length ? keep : cents;
}

/**
 * Split a picture into colour labels.
 * opts: { colors: 'auto' | n, palette: [hex]|null, removeBg: 'auto'|true|false, detail: px, clean: 0..3, minSpeck: px }
 * returns { w, h, labels:Int16Array (-1 = empty), colours:[{hex, count}] }
 */
export function quantize(px, opts) {
  const { w, h, data } = px;
  const N = w * h;
  const alpha = new Uint8Array(N);
  let transparent = 0;
  for (let i = 0; i < N; i++) { alpha[i] = data[4 * i + 3]; if (alpha[i] < 128) transparent++; }
  const hasAlpha = transparent > N * 0.01;

  // Lab of every opaque pixel (composited on white when half-transparent)
  const labs = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = alpha[i] / 255;
    const r = data[4 * i] * a + 255 * (1 - a), g = data[4 * i + 1] * a + 255 * (1 - a), b = data[4 * i + 2] * a + 255 * (1 - a);
    const L = rgbToLab([r, g, b]);
    labs[3 * i] = L[0]; labs[3 * i + 1] = L[1]; labs[3 * i + 2] = L[2];
  }

  let cents;
  if (opts.palette && opts.palette.length) {
    cents = opts.palette.map((hx) => ({ lab: rgbToLab(hexToRgb(hx)), count: 0, fixed: hx }));
  } else {
    // sample up to 60k opaque pixels
    const step = Math.max(1, Math.floor(N / 60000));
    const s = [];
    for (let i = 0; i < N; i += step) if (alpha[i] >= 128) s.push(labs[3 * i], labs[3 * i + 1], labs[3 * i + 2]);
    const samples = Float64Array.from(s);
    if (opts.colors === "auto") {
      cents = tidyCentres(kmeans(samples, 14), 14, 0.004);
    } else {
      const k = Math.max(1, Math.min(24, opts.colors | 0));
      cents = tidyCentres(kmeans(samples, Math.min(k + 4, 28)), 4, 0.0005);
      // too many: merge the closest until k remain
      while (cents.length > k) {
        let bi = 0, bj = 1, bd = Infinity;
        for (let i = 0; i < cents.length; i++) for (let j = i + 1; j < cents.length; j++) {
          // weight small clusters toward merging first so real colours survive
          const d = deltaE(cents[i].lab, cents[j].lab) * Math.sqrt(Math.min(cents[i].count, cents[j].count));
          if (d < bd) { bd = d; bi = i; bj = j; }
        }
        const a = cents[bi], b = cents[bj], t = a.count + b.count;
        a.lab = a.lab.map((v, q) => (v * a.count + b.lab[q] * b.count) / t); a.count = t;
        cents.splice(bj, 1);
      }
    }
  }

  // label every pixel
  const K = cents.length;
  const labels = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    if (alpha[i] < 128) { labels[i] = -1; continue; }
    let best = 0, bd = Infinity;
    for (let c = 0; c < K; c++) {
      const dx = labs[3 * i] - cents[c].lab[0], dy = labs[3 * i + 1] - cents[c].lab[1], dz = labs[3 * i + 2] - cents[c].lab[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    labels[i] = best;
  }

  // background: the colour that owns most of the border, if it owns most of it
  let bgLabel = -2;
  if (!hasAlpha && opts.removeBg !== false) {
    const cnt = new Map(); let total = 0;
    const take = (i) => { cnt.set(labels[i], (cnt.get(labels[i]) || 0) + 1); total++; };
    for (let x = 0; x < w; x++) { take(x); take((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { take(y * w); take(y * w + w - 1); }
    let best = -1, bc = 0;
    for (const [l, c] of cnt) if (c > bc) { bc = c; best = l; }
    if (best >= 0 && (opts.removeBg === true || bc / total > 0.6)) bgLabel = best;
  }
  if (bgLabel >= 0) for (let i = 0; i < N; i++) if (labels[i] === bgLabel) labels[i] = -1;

  // clean-up: majority filter passes, then drop specks
  for (let pass = 0; pass < (opts.clean ?? 1); pass++) majority(labels, w, h);
  despeckle(labels, w, h, opts.minSpeck ?? Math.max(6, Math.round(N * 0.0002)));

  const colours = cents.map((c, i) => ({ hex: c.fixed || rgbToHex(labToRgbSafe(c.lab)), count: 0, idx: i }));
  for (let i = 0; i < N; i++) if (labels[i] >= 0) colours[labels[i]].count++;
  return { w, h, labels, colours, bgRemoved: bgLabel >= 0 || hasAlpha, bgCluster: bgLabel >= 0 };
}

import { labToRgb } from "./colors.js?v=20261213c";
const labToRgbSafe = (lab) => labToRgb(lab).map((v) => Math.max(0, Math.min(255, Math.round(v))));

function majority(labels, w, h) {
  const src = labels.slice();
  const cnt = new Map();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    cnt.clear();
    let best = src[y * w + x], bc = 0;
    for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue;
        const l = src[yy * w + xx]; const c = (cnt.get(l) || 0) + 1; cnt.set(l, c); if (c > bc) { bc = c; best = l; } } }
    if (bc >= 5) labels[y * w + x] = best;
  }
}

/** Regions smaller than minPx take the label most of their neighbours have. */
function despeckle(labels, w, h, minPx) {
  const N = w * h;
  const comp = new Int32Array(N).fill(-1);
  const stack = new Int32Array(N);
  const sizes = [];
  let id = 0;
  for (let s = 0; s < N; s++) {
    if (comp[s] !== -1) continue;
    const L = labels[s];
    let sp = 0, size = 0;
    stack[sp++] = s; comp[s] = id;
    while (sp) {
      const i = stack[--sp]; size++;
      const x = i % w, y = (i - x) / w;
      if (x > 0 && comp[i - 1] === -1 && labels[i - 1] === L) { comp[i - 1] = id; stack[sp++] = i - 1; }
      if (x < w - 1 && comp[i + 1] === -1 && labels[i + 1] === L) { comp[i + 1] = id; stack[sp++] = i + 1; }
      if (y > 0 && comp[i - w] === -1 && labels[i - w] === L) { comp[i - w] = id; stack[sp++] = i - w; }
      if (y < h - 1 && comp[i + w] === -1 && labels[i + w] === L) { comp[i + w] = id; stack[sp++] = i + w; }
    }
    sizes.push(size); id++;
  }
  const neigh = new Map();
  for (let i = 0; i < N; i++) {
    const c = comp[i];
    if (sizes[c] >= minPx) continue;
    const x = i % w;
    const look = (j) => { const cj = comp[j]; if (cj === c) return; let m = neigh.get(c); if (!m) neigh.set(c, (m = new Map())); const l = labels[j]; m.set(l, (m.get(l) || 0) + 1); };
    if (x > 0) look(i - 1); if (x < w - 1) look(i + 1); if (i >= w) look(i - w); if (i < N - w) look(i + w);
  }
  const to = new Map();
  for (const [c, m] of neigh) { let best = null, bc = 0; for (const [l, n] of m) if (n > bc) { bc = n; best = l; } if (best !== null) to.set(c, best); }
  for (let i = 0; i < N; i++) { const t = to.get(comp[i]); if (t !== undefined) labels[i] = t; }
}

// ---------- tracing ----------
/** Outlines of every pixel whose label is L, as rings of pixel corners. */
export function traceLabel(labels, w, h, L) {
  const W1 = w + 1;
  const head = new Int32Array(W1 * (h + 1)).fill(-1);
  const from = [], to = [], next = [];
  const add = (a, b) => { const e = from.length; from.push(a); to.push(b); next.push(head[a]); head[a] = e; };
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === L;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (labels[y * w + x] !== L) continue;
    const v00 = y * W1 + x, v10 = v00 + 1, v01 = v00 + W1, v11 = v01 + 1;
    if (!inside(x, y - 1)) add(v00, v10);
    if (!inside(x + 1, y)) add(v10, v11);
    if (!inside(x, y + 1)) add(v11, v01);
    if (!inside(x - 1, y)) add(v01, v00);
  }
  const used = new Uint8Array(from.length);
  const rings = [];
  for (let e0 = 0; e0 < from.length; e0++) {
    if (used[e0]) continue;
    const ring = [];
    let e = e0;
    while (e !== -1 && !used[e]) {
      used[e] = 1;
      const v = from[e];
      ring.push(v % W1, (v - (v % W1)) / W1);
      // next unused edge leaving our end vertex
      let n = head[to[e]];
      while (n !== -1 && used[n]) n = next[n];
      e = n;
    }
    if (ring.length >= 8) rings.push(ring);
  }
  return rings;
}

/** Pixel staircase -> clean outline. level 0 keeps the pixels, 1 straightens
 *  diagonals, 2-3 add rounding while keeping real corners sharp. */
export function smoothRing(flat, level) {
  // corners only (drop straight-through points)
  let pts = [];
  const n0 = flat.length / 2;
  for (let i = 0; i < n0; i++) {
    const ax = flat[2 * ((i - 1 + n0) % n0)], ay = flat[2 * ((i - 1 + n0) % n0) + 1];
    const bx = flat[2 * i], by = flat[2 * i + 1];
    const cx = flat[2 * ((i + 1) % n0)], cy = flat[2 * ((i + 1) % n0) + 1];
    if ((bx - ax) * (cy - by) - (by - ay) * (cx - bx) !== 0) pts.push([bx, by]);
  }
  if (level <= 0 || pts.length < 4) return pts;
  // de-stair: long sides keep their ends, short steps become their midpoint
  const m = pts.length, out = [];
  for (let i = 0; i < m; i++) {
    const a = pts[i], b = pts[(i + 1) % m];
    const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (len >= 3) { out.push(a, b); } else out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  pts = dedupe(out);
  pts = rdp(pts, 0.55);
  for (let k = 1; k < level; k++) pts = chaikin(pts);
  return pts;
}
function dedupe(p) {
  const o = [];
  for (const q of p) { const l = o[o.length - 1]; if (!l || Math.abs(l[0] - q[0]) > 1e-6 || Math.abs(l[1] - q[1]) > 1e-6) o.push(q); }
  if (o.length > 1) { const a = o[0], b = o[o.length - 1]; if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) o.pop(); }
  return o;
}
function rdp(pts, eps) {
  if (pts.length < 5) return pts;
  // split the closed ring at its two farthest points, simplify both halves
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const a = simplify(pts.slice(0, far + 1), eps), b = simplify([...pts.slice(far), pts[0]], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [s, e] = st.pop();
    const [ax, ay] = pts[s], [bx, by] = pts[e];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    let md = -1, mi = -1;
    for (let i = s + 1; i < e; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([s, mi], [mi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function chaikin(pts) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    const cos = (ux * vx + uy * vy) / ((lu * lv) || 1);
    if (cos < 0.35 && lu > 2.5 && lv > 2.5) { out.push(p); continue; } // a real corner: keep it
    out.push([p[0] - ux * 0.25, p[1] - uy * 0.25], [p[0] + vx * 0.25, p[1] + vy * 0.25]);
  }
  return out;
}

/**
 * The whole raster import. Returns { layers:[{name,color,paths,area}], widthMm, heightMm, info }.
 */
export async function imageToLayers(img, opts) {
  const px = readPixels(img, opts.detail || 700);
  await yieldUI();
  let q = quantize(px, opts);
  await yieldUI();
  // keep within the colour limit (4 = one AMS lite): auto may find more
  const used = q.colours.filter((c) => c.count).length;
  if (opts.colors === "auto" && opts.maxColors && used > opts.maxColors) {
    q = quantize(px, { ...opts, colors: opts.maxColors + (q.bgCluster ? 1 : 0) });
    await yieldUI();
  }
  const { w, h, labels } = q;
  const mmPerPx = (opts.widthMm || 100) / w;
  const layers = [];
  const minA = Math.max(4, opts.minSpeck ?? Math.round(w * h * 0.0002));
  for (const c of q.colours) {
    if (!c.count) continue;
    const rings = traceLabel(labels, w, h, c.idx);
    const mm = [];
    for (const r of rings) {
      const pts = smoothRing(r, opts.smooth ?? 2);
      if (pts.length < 3) continue;
      let a = 0;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q2 = pts[(i + 1) % pts.length]; a += p[0] * q2[1] - q2[0] * p[1]; }
      if (Math.abs(a / 2) < minA * 0.5) continue;
      mm.push(pts.map(([x, y]) => [(x - w / 2) * mmPerPx, (h / 2 - y) * mmPerPx]));
    }
    let paths = P.normalize(P.fromMM(mm));
    paths = P.clean(paths, 0.01);
    if (!paths.length) continue;
    const f = nearestFilament(c.hex);
    layers.push({ name: f.name, color: c.hex, paths, area: P.area(paths) });
    await yieldUI();
  }
  layers.sort((a, b) => b.area - a.area); // largest at the bottom of the stack
  return { layers, widthMm: w * mmPerPx, heightMm: h * mmPerPx, info: { w, h, colours: q.colours.length, bgRemoved: q.bgRemoved } };
}

/** SVG text -> layers grouped by fill colour, in paint order. */
export function svgToLayers(text, opts) {
  const data = new SVGLoader().parse(text);
  const groups = new Map(); // hex -> {paths: [], order}
  let order = 0;
  const group = (hex) => { let g = groups.get(hex); if (!g) { g = { parts: [], order: 0, n: 0 }; groups.set(hex, g); } g.order += order; g.n++; return g; };
  for (const path of data.paths) {
    order++;
    const st = path.userData?.style || {};
    const fillNone = st.fill === "none" || st.fillOpacity === 0 || st.opacity === 0;
    if (!fillNone) {
      const g = group(st.fill && st.fill !== "none" ? colorOf(st.fill, path.color) : "#000000");
      for (const s of SVGLoader.createShapes(path)) {
        const rings = [s.getPoints(48).map((v) => [v.x, v.y]), ...s.holes.map((hl) => hl.getPoints(48).map((v) => [v.x, v.y]))];
        g.parts.push(...P.normalize(P.fromMM(rings)));
      }
    }
    if (st.stroke && st.stroke !== "none" && (st.strokeWidth ?? 1) > 0 && st.strokeOpacity !== 0) {
      const g = group(colorOf(st.stroke, null));
      const sw = st.strokeWidth || 1;
      for (const sp of path.subPaths) {
        const pts = sp.getPoints(48).map((v) => [v.x, v.y]);
        if (pts.length < 2) continue;
        const closed = sp.autoClose || (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1e-3);
        g.parts.push(...P.stroke(P.fromMM([pts]), sw, closed));
      }
    }
  }
  const all = [];
  const built = [];
  for (const [hex, g] of groups) {
    const paths = P.union(g.parts);
    if (!paths.length) continue;
    built.push({ hex, paths, order: g.order / Math.max(1, g.n) });
    all.push(...paths);
  }
  const b = P.bounds(all);
  if (!b) return { layers: [], widthMm: 0, heightMm: 0 };
  const k = (opts.widthMm || 100) / Math.max(b.w, 1e-6);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  built.sort((a, c) => a.order - c.order);
  const layers = built.map(({ hex, paths }) => {
    const p = P.normalize(P.transform(paths, (x, y) => [(x - cx) * k, (cy - y) * k]));
    return { name: nearestFilament(hex).name, color: hex, paths: p, area: P.area(p) };
  }).filter((l) => l.area > 0.01);
  return { layers, widthMm: b.w * k, heightMm: b.h * k, info: { colours: layers.length } };
}
function colorOf(css, fallback) {
  try {
    if (fallback && fallback.getHexString) return "#" + fallback.getHexString();
  } catch {}
  const cv = document.createElement("canvas").getContext("2d");
  cv.fillStyle = "#000"; cv.fillStyle = css;
  const v = cv.fillStyle;
  return v.startsWith("#") ? v : "#000000";
}
