// Text layers: typed words become outlines (Clipper paths in mm) using real
// font outlines from opentype.js, so letters stay crisp at any size. The
// parser is loaded the first time text is used. Built-in fonts are OFL
// licensed (vendor/fonts/OFL.txt); people can also load their own TTF/OTF/WOFF.
import * as P from "./clip.js?v=20261213e";

export const FONTS = [
  { id: "archivo", label: "Archivo Black (bold)", file: "vendor/fonts/archivo-black.woff" },
  { id: "fredoka", label: "Fredoka (rounded)", file: "vendor/fonts/fredoka-bold.woff" },
  { id: "shoulders", label: "Big Shoulders (narrow)", file: "vendor/fonts/big-shoulders-black.woff" },
  { id: "bebas", label: "Bebas Neue (caps)", file: "vendor/fonts/bebas-neue.woff" },
  { id: "slab", label: "Roboto Slab (serif)", file: "vendor/fonts/roboto-slab-bold.woff" },
  { id: "pacifico", label: "Pacifico (script)", file: "vendor/fonts/pacifico.woff" },
];

export const defaultText = (over = {}) => ({ str: "Your text", font: "archivo", size: 10, spacing: 0, lineSpacing: 1.4, align: "center", arc: 0, ...over });

let otPromise = null;
function loadParser() {
  if (window.opentype) return Promise.resolve(window.opentype);
  otPromise ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "vendor/opentype.min.js";
    s.onload = () => (window.opentype ? res(window.opentype) : rej(new Error("the font reader didn't start")));
    s.onerror = () => { otPromise = null; rej(new Error("couldn't load the font reader")); };
    document.head.appendChild(s);
  });
  return otPromise;
}

const fonts = new Map(); // id -> Promise<Font>
/** Fonts people loaded themselves live on the project: {id: {name, data(base64)}}. */
export function fontLabel(id, project) {
  return FONTS.find((f) => f.id === id)?.label || project?.fonts?.[id]?.name || "Missing font";
}
export function loadFont(id, project) {
  if (fonts.has(id)) return fonts.get(id);
  const builtin = FONTS.find((f) => f.id === id);
  const custom = project?.fonts?.[id];
  const p = (async () => {
    const ot = await loadParser();
    let buf;
    if (builtin) {
      const r = await fetch(builtin.file);
      if (!r.ok) throw new Error(`couldn't load ${builtin.label}`);
      buf = await r.arrayBuffer();
    } else if (custom?.data) buf = b64ToBuf(custom.data);
    else throw new Error("that font isn't in this project any more");
    return ot.parse(buf);
  })();
  p.catch(() => fonts.delete(id));
  fonts.set(id, p);
  return p;
}
/** Read a font file people picked; returns {id, name, data} ready to keep on the project. */
export async function readFontFile(file) {
  const ot = await loadParser();
  const buf = await file.arrayBuffer();
  if (/\.woff2$/i.test(file.name)) throw new Error("WOFF2 isn't supported; use a TTF, OTF or WOFF file");
  const font = ot.parse(buf); // throws on files that aren't fonts
  const name = font.names?.fullName?.en || file.name.replace(/\.[^.]+$/, "");
  const id = "u" + Math.abs(hash(name + buf.byteLength)).toString(36);
  fonts.set(id, Promise.resolve(font));
  return { id, name, data: buf.byteLength < 3_000_000 ? bufToB64(buf) : null };
}

/**
 * Lay out the text and return its outline as paths centred on (0,0), y up.
 * size = height of a capital letter in mm; spacing = extra mm between
 * letters; lineSpacing = line pitch as a multiple of size; arc = degrees
 * the line bends through (+ curves up like a smile's top, − curves down).
 */
export function layoutText(font, t) {
  const lines = String(t.str || "").replace(/\r/g, "").split("\n");
  const upm = font.unitsPerEm || 1000;
  const cap = font.tables?.os2?.sCapHeight || font.charToGlyph("H")?.getBoundingBox?.().y2 || upm * 0.7;
  const k = Math.max(0.5, +t.size || 10) / cap; // mm per font unit
  const pitch = Math.max(0.5, +t.size || 10) * Math.max(0.5, +t.lineSpacing || 1.4);
  const step = Math.max(0.15, (+t.size || 10) / 40); // curve flattening, mm
  const rows = [];
  lines.forEach((line, li) => {
    const glyphs = font.stringToGlyphs(line);
    let x = 0;
    const rings = [];
    glyphs.forEach((g, i) => {
      const cmds = g.getPath(0, 0, upm).commands; // font units, y down
      rings.push(...flatten(cmds, (px, py) => [x + px * k, -li * pitch - py * k], step));
      let adv = (g.advanceWidth || 0) * k;
      if (i < glyphs.length - 1) adv += font.getKerningValue(g, glyphs[i + 1]) * k;
      x += adv + (+t.spacing || 0);
    });
    if (glyphs.length) x -= +t.spacing || 0;
    rows.push({ rings, w: x });
  });
  const W = Math.max(0, ...rows.map((r) => r.w));
  const all = [];
  for (const r of rows) {
    const dx = t.align === "left" ? 0 : t.align === "right" ? W - r.w : (W - r.w) / 2;
    for (const ring of r.rings) all.push(ring.map(([x, y]) => [x + dx - W / 2, y]));
  }
  if (!all.length) return [];
  // centre vertically on the ink
  let y0 = Infinity, y1 = -Infinity;
  for (const ring of all) for (const [, y] of ring) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const cy = (y0 + y1) / 2;
  let out = all.map((ring) => ring.map(([x, y]) => [x, y - cy]));
  const a = (+t.arc || 0) * Math.PI / 180;
  if (Math.abs(a) > 0.01 && W > 0) {
    const R = W / Math.abs(a);
    out = out.map((ring) => densify(ring, step * 2).map(([x, y]) => {
      const th = x / R;
      return a > 0 ? [(R + y) * Math.sin(th), (R + y) * Math.cos(th) - R] : [(R - y) * Math.sin(th), R - (R - y) * Math.cos(th)];
    }));
    let b0 = Infinity, b1 = -Infinity;
    for (const ring of out) for (const [, y] of ring) { if (y < b0) b0 = y; if (y > b1) b1 = y; }
    const c2 = (b0 + b1) / 2;
    out = out.map((ring) => ring.map(([x, y]) => [x, y - c2]));
  }
  // non-zero fill keeps letter counters (the hole in o, e, a) open and joins overlapping script letters
  return P.union(P.fromMM(out.filter((r) => r.length > 2)));
}

function flatten(cmds, map, step) {
  const rings = [];
  let ring = null, cx = 0, cy = 0, sx = 0, sy = 0;
  const push = (x, y) => ring.push(map(x, y));
  for (const c of cmds) {
    if (c.type === "M") { if (ring && ring.length > 2) rings.push(ring); ring = []; cx = sx = c.x; cy = sy = c.y; push(cx, cy); }
    else if (c.type === "L") { cx = c.x; cy = c.y; push(cx, cy); }
    else if (c.type === "Q" || c.type === "C") {
      const p0 = map(cx, cy), p3 = map(c.x, c.y);
      const n = Math.max(2, Math.min(32, Math.ceil(Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) / step) + 2));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        let x, y;
        if (c.type === "Q") { x = u * u * cx + 2 * u * t * c.x1 + t * t * c.x; y = u * u * cy + 2 * u * t * c.y1 + t * t * c.y; }
        else { x = u * u * u * cx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x; y = u * u * u * cy + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y; }
        push(x, y);
      }
      cx = c.x; cy = c.y;
    } else if (c.type === "Z") { if (ring && ring.length > 2) rings.push(ring); ring = null; cx = sx; cy = sy; }
  }
  if (ring && ring.length > 2) rings.push(ring);
  return rings;
}
function densify(ring, maxLen) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
    out.push([x0, y0]);
    const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / maxLen);
    for (let j = 1; j <= n; j++) out.push([x0 + ((x1 - x0) * j) / (n + 1), y0 + ((y1 - y0) * j) / (n + 1)]);
  }
  return out;
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
function bufToB64(buf) { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
function b64ToBuf(s) { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b.buffer; }
