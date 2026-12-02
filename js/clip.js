// Polygon maths on top of Clipper (vendor/clipper.js, loaded as a classic
// script). Everything is stored in integer micrometres: a "path" is
// [{X,Y}...], "paths" an array of them. Saved projects keep rings as flat
// integer arrays [x0,y0,x1,y1,...] (µm), which is compact JSON.
const C = window.ClipperLib;
export const S = 1000; // units per mm

const FT = () => C.PolyFillType;
function run(type, subj, clip, fill) {
  const c = new C.Clipper();
  c.AddPaths(subj, C.PolyType.ptSubject, true);
  if (clip && clip.length) c.AddPaths(clip, C.PolyType.ptClip, true);
  const out = [];
  c.Execute(type, out, fill, fill);
  return out;
}
/** Clean up any set of rings: even-odd fill, so traced outlines and holes
 *  come out right whatever way round they were drawn. */
export const normalize = (p) => run(C.ClipType.ctUnion, p, null, FT().pftEvenOdd);
export const union = (a, b = []) => run(C.ClipType.ctUnion, a, b, FT().pftNonZero);
export const diff = (a, b) => (b && b.length ? run(C.ClipType.ctDifference, a, b, FT().pftNonZero) : a);
export const inter = (a, b) => run(C.ClipType.ctIntersection, a, b, FT().pftNonZero);

export function offset(paths, mm, join = "round") {
  if (!mm || !paths.length) return paths;
  const co = new C.ClipperOffset(2, 0.03 * S);
  co.AddPaths(paths, join === "miter" ? C.JoinType.jtMiter : join === "square" ? C.JoinType.jtSquare : C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = [];
  co.Execute(out, mm * S);
  return out;
}
/** Thick line along open polylines (SVG strokes). */
export function stroke(paths, widthMm, closed = false) {
  const co = new C.ClipperOffset(2, 0.03 * S);
  co.AddPaths(paths, C.JoinType.jtRound, closed ? C.EndType.etClosedLine : C.EndType.etOpenRound);
  const out = [];
  co.Execute(out, (widthMm / 2) * S);
  return out;
}
export const area = (paths) => paths.reduce((s, p) => s + C.Clipper.Area(p), 0) / (S * S);
export const clean = (paths, mm = 0.02) => C.Clipper.CleanPolygons(paths, mm * S);

/** Outline + holes, nested: [{outer:[[x,y]..], holes:[[[x,y]..]..]}] in mm. */
export function shapes(paths) {
  const c = new C.Clipper();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, FT().pftNonZero, FT().pftNonZero);
  const out = [];
  const mm = (path) => path.map((q) => [q.X / S, q.Y / S]);
  const walk = (node) => {
    for (const ch of node.Childs()) {
      const holes = ch.Childs();
      out.push({ outer: mm(ch.Contour()), holes: holes.map((h) => mm(h.Contour())) });
      for (const h of holes) walk(h); // islands inside holes
    }
  };
  walk(tree);
  return out;
}
/** Only the outside edges, with every hole filled in (a silhouette). */
export function outers(paths) {
  const c = new C.Clipper();
  c.AddPaths(paths, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, FT().pftNonZero, FT().pftNonZero);
  return tree.Childs().map((n) => n.Contour());
}
export function bounds(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const q of p) {
    if (q.X < x0) x0 = q.X; if (q.X > x1) x1 = q.X;
    if (q.Y < y0) y0 = q.Y; if (q.Y > y1) y1 = q.Y;
  }
  if (x0 === Infinity) return null;
  return { x0: x0 / S, y0: y0 / S, x1: x1 / S, y1: y1 / S, w: (x1 - x0) / S, h: (y1 - y0) / S };
}
export function transform(paths, fn) {
  return paths.map((p) => p.map((q) => { const [x, y] = fn(q.X / S, q.Y / S); return { X: Math.round(x * S), Y: Math.round(y * S) }; }));
}
/** mm rings [[x,y]..] -> paths */
export const fromMM = (rings) => rings.map((r) => r.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })));
/** paths <-> flat int arrays for saving */
export const pack = (paths) => paths.map((p) => { const a = new Array(p.length * 2); p.forEach((q, i) => { a[2 * i] = q.X; a[2 * i + 1] = q.Y; }); return a; });
export const unpack = (flat) => flat.map((a) => { const p = []; for (let i = 0; i < a.length; i += 2) p.push({ X: a[i], Y: a[i + 1] }); return p; });

/** Thin-feature check: how much of these paths is narrower than `widthMm`
 *  (what a morphological opening removes). */
export function thinArea(paths, widthMm) {
  const r = widthMm / 2 * 0.98;
  const opened = offset(offset(paths, -r), r);
  return Math.max(0, area(paths) - area(opened));
}
export const opening = (paths, widthMm) => { const r = widthMm / 2; return offset(offset(paths, -r), r); };

// ---- simple shapes (mm, centred on 0,0) ----
export function circlePath(r, cx = 0, cy = 0, n = 0) {
  n = n || Math.max(24, Math.min(160, Math.round(r * 4)));
  const p = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; p.push({ X: Math.round((cx + Math.cos(a) * r) * S), Y: Math.round((cy + Math.sin(a) * r) * S) }); }
  return p;
}
export function rectPath(w, h, cx = 0, cy = 0) {
  const x0 = (cx - w / 2) * S, x1 = (cx + w / 2) * S, y0 = (cy - h / 2) * S, y1 = (cy + h / 2) * S;
  return [{ X: Math.round(x0), Y: Math.round(y0) }, { X: Math.round(x1), Y: Math.round(y0) }, { X: Math.round(x1), Y: Math.round(y1) }, { X: Math.round(x0), Y: Math.round(y1) }];
}
export function roundRect(w, h, r, cx = 0, cy = 0) {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  if (r <= 0.01) return [rectPath(w, h, cx, cy)];
  return offset([rectPath(w - 2 * r, h - 2 * r, cx, cy)], r);
}
export function polyPath(n, r, rot = Math.PI / 2, inner = 0) {
  const p = [];
  const k = inner ? n * 2 : n;
  for (let i = 0; i < k; i++) {
    const rr = inner && i % 2 ? inner : r;
    const a = rot + (i / k) * Math.PI * 2;
    p.push({ X: Math.round(Math.cos(a) * rr * S), Y: Math.round(Math.sin(a) * rr * S) });
  }
  return p;
}
export function heartPath(size) {
  const p = [];
  for (let i = 0; i < 120; i++) {
    const t = (i / 120) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    p.push({ X: Math.round((x / 34) * size * S), Y: Math.round(((y + 2) / 34) * size * S) });
  }
  return p;
}
