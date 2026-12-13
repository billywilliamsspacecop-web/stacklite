// Back plate: line art on the underside of a print, from the Print-Brick
// back-plate designer (vendor/backplate-art.js, copied as-is from HueLite so a
// newer copy can drop in). 196 procedural drawings in millimetres on a
// 200 x 200 mm canvas; StackLite uses the one-ink ones.
//
// The art prints in the first layer or two, in its own filament, inlaid into
// the base plate, so the plate side shows it when the print is turned over
// left to right. Lines keep their real widths (they are printable mm): a base
// bigger than 200 mm scales the design up, so lines only get thicker.
import * as P from "./clip.js?v=20261213d";
import { traceLabel, smoothRing } from "./trace.js?v=20261213d";

const A = globalThis.PBArt;
const CANVAS_MM = A ? A.W : 200;

/** One-ink designs [{id, name, note, group}] in the designer's order. */
export const DESIGNS = A ? A.designs.filter((d) => !d.multi).map(({ id, name, note, group }) => ({ id, name, note, group })) : [];
export const GROUPS = [...new Set(DESIGNS.map((d) => d.group))];
export const WEIGHT_MIN = 0.6, WEIGHT_MAX = 2.2, ZOOM_MIN = 0.05, ZOOM_MAX = 3, SHIFT_MAX = 100;

const indexOf = (id) => (A ? A.designs.findIndex((d) => d.id === id) : -1);
export const designById = (id) => DESIGNS.find((d) => d.id === id) || null;

const THICKEN_TO = 0.6; // mm: the finest back line that comes out of a first layer whole
export const BACK_DEFAULTS = { on: false, design: DESIGNS[0]?.id || "", seed: 1, weight: 1.2, zoom: 1, sx: 0, sy: 0, color: "#F5F5F0", layers: 1, edge: 1.6, border: true,
  // print info block (HueLite's title block): logo + brand, the print's name, maker, email
  info: false, infoTitle: "", maker: "Bryce Fimreite", email: "printbrick3d@gmail.com", brand: "PRINT-BRICK" };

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
  const min = renderArt(ctx, idx, { seed: seed | 0, ls: weight, ink, bg, step: 1.6, margin: 5, zoom, px: sx, py: sy });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return min;
}

/**
 * Draw a design. At 1x and up this is the plain renderer. Zoomed out below 1x the
 * 200 mm design would leave bare edges, so it is drawn once and laid out as mirrored
 * copies (each neighbour flipped, so lines run on across the joins) to fill the back.
 */
function renderArt(ctx, idx, o) {
  const z = o.zoom || 1;
  if (z >= 1) return A.render(ctx, idx, o);
  const W = CANVAS_MM, M = o.margin == null ? 5 : o.margin, px = o.px || 0, py = o.py || 0;
  const T = ctx.getTransform(), perUnit = Math.hypot(T.a, T.b) * z; // canvas pixels per design unit
  const S = Math.max(16, Math.min(2048, Math.ceil(W * perUnit)));
  const one = document.createElement("canvas"); one.width = one.height = S;
  const oc = one.getContext("2d");
  oc.setTransform(S / W, 0, 0, S / W, 0, 0);
  const min = A.render(oc, idx, { ...o, zoom: 1, px: 0, py: 0, margin: 0, step: Math.min(1.6, (o.step || 0.5) / z) });
  const quad = document.createElement("canvas"); quad.width = quad.height = S * 2;
  const qc = quad.getContext("2d");
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    qc.setTransform(fx ? -1 : 1, 0, 0, fy ? -1 : 1, fx ? 2 * S : 0, fy ? 2 * S : 0);
    qc.drawImage(one, 0, 0);
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(M, M, W - 2 * M, W - 2 * M); ctx.clip();
  ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, W);
  ctx.translate(W / 2 + px, W / 2 + py); ctx.scale(z, z); ctx.translate(-W / 2, -W / 2);
  const u0 = W / 2 + (-W / 2 - px) / z, u1 = W / 2 + (W / 2 - px) / z, v0 = W / 2 + (-W / 2 - py) / z, v1 = W / 2 + (W / 2 - py) / z;
  for (let i = Math.floor(u0 / (2 * W)); i * 2 * W < u1; i++) for (let j = Math.floor(v0 / (2 * W)); j * 2 * W < v1; j++) ctx.drawImage(quad, i * 2 * W, j * 2 * W, 2 * W, 2 * W);
  ctx.restore();
  return min * z;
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
  const opts = { seed: seed | 0, ls: weight, ink: "#fff", bg: "#000", step, margin: 0, zoom, px: sx, py: sy };
  let min = renderArt(ctx, idx, opts);
  // zoomed out, every line shrinks with the design. Widen each by the same amount, so the
  // finest comes back to 0.6 mm and still prints, without bloating the bold ones.
  if (zoom < 1 && min * k > 0 && min * k < THICKEN_TO) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
    ctx.setTransform(k / px, 0, 0, k / px, ox / px, oy / px);
    min = renderArt(ctx, idx, { ...opts, lwAdd: (THICKEN_TO - min * k) / (zoom * k) });
  }
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < cov.length; i++) cov[i] = data[i * 4] >= 128 ? 1 : 0;
  return { cov, thinnest: min * k };
}

// ---------------- print info block (from HueLite's engine/backart.js) ----------------
// A framed block in the bottom-right corner of the back, as seen: the three-bar
// logo and brand, the print's name, the maker and an email. Sizes follow what
// the Print-Brick business-card test prints taught: text under ~3 mm em height
// turns to dots, so it is set large and thickened.
const LOOK = { border: 1.0, gap: 1.4, emb: 0.14 };
const BLOCK = {
  pad: 2.4,
  logo: { w: 9.0, barH: 1.7, gap: 0.6, ratios: [309, 273, 237] },
  brand: 3.4, title: 4.4, minTitle: 3.2, maker: 3.6, email: 3.2,
  rowGap: 2.0,
  goodScale: 1.125,     // email at 3.6 mm: the smallest that comes out of a first layer cleanly
  minScale: 0.94,       // email at 3.0 mm: only on prints too small for more
};
const CAP = 0.73, DESC = 0.22;    // JetBrains Mono cap height / descender, in em
let FONT = "bold {px}px monospace", fontVersion = 0, fontLoading = null;
/** The card font (JetBrains Mono ExtraBold, as on the HueLite cards). Resolves true once it is in. */
export function loadBackFont() {
  if (!fontLoading) fontLoading = (async () => {
    try {
      const face = new FontFace("PB Mono", `url(${new URL("../assets/JetBrainsMono-ExtraBold.woff", import.meta.url)})`, { weight: "800" });
      document.fonts.add(await face.load());
      FONT = '800 {px}px "PB Mono", monospace'; fontVersion++; memo.clear();
      return true;
    } catch (err) { console.warn("back-plate font failed, using monospace", err); return false; }
  })();
  return fontLoading;
}
export const backFontVersion = () => fontVersion;

function layoutBlock({ title, maker, email, brand }, s, measure) {
  const B = BLOCK, frame = LOOK.border, sz = (em) => em * s;
  const L = B.logo, barH = sz(L.barH), barGap = sz(L.gap), logoW = sz(L.w), logoH = 3 * barH + 2 * barGap;
  const brandW = brand ? measure(brand, sz(B.brand)) : 0;
  const lines = [{ text: maker, em: sz(B.maker) }, { text: email, em: sz(B.email) }].filter((l) => l.text);
  const innerW = Math.max(logoW + (brand ? sz(2.2) + brandW : 0), ...lines.map((l) => measure(l.text, l.em)));
  let tEm = sz(B.title), tText = title || "";
  while (tText && measure(tText, tEm) > innerW && tEm > sz(B.minTitle)) tEm = Math.max(sz(B.minTitle), tEm - 0.1);
  if (tText && measure(tText, tEm) > innerW) {
    while (tText.length > 1 && measure(tText + "…", tEm) > innerW) tText = tText.slice(0, -1);
    tText = tText.trimEnd() + "…";
  }
  const rows = [{ kind: "head", h: Math.max(logoH, sz(B.brand) * CAP) }];
  if (tText) rows.push({ kind: "text", text: tText, em: tEm, h: tEm * CAP });
  for (const l of lines) rows.push({ kind: "text", ...l, h: l.em * CAP });
  const lastDesc = rows[rows.length - 1].em ? rows[rows.length - 1].em * DESC : 0;
  const pad = sz(B.pad) + frame;
  const innerH = rows.reduce((a, r) => a + r.h, 0) + (rows.length - 1) * sz(B.rowGap) + lastDesc;
  const w = innerW + 2 * pad, h = innerH + 2 * pad;
  return {
    w, h,
    draw(ctx, px) {
      const Q = (mm) => mm / px;
      ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineJoin = "round"; ctx.lineWidth = Q(2 * LOOK.emb);
      const fw = Q(frame);
      ctx.fillRect(0, 0, Q(w), fw); ctx.fillRect(0, Q(h) - fw, Q(w), fw);
      ctx.fillRect(0, 0, fw, Q(h)); ctx.fillRect(Q(w) - fw, 0, fw, Q(h));
      let y = pad;
      const x = pad;
      for (const r of rows) {
        if (r.kind === "head") {
          const by = y + (r.h - logoH) / 2, maxR = Math.max(...L.ratios);
          L.ratios.forEach((ratio, i) => { const bw = logoW * ratio / maxR; ctx.fillRect(Q(x + (logoW - bw) / 2), Q(by + i * (barH + barGap)), Q(bw), Q(barH)); });
          if (brand) {
            ctx.font = FONT.replace("{px}", Q(sz(B.brand)).toFixed(2));
            const base = y + r.h / 2 + sz(B.brand) * CAP / 2;
            ctx.strokeText(brand, Q(x + logoW + sz(2.2)), Q(base)); ctx.fillText(brand, Q(x + logoW + sz(2.2)), Q(base));
          }
        } else {
          ctx.font = FONT.replace("{px}", Q(r.em).toFixed(2));
          ctx.strokeText(r.text, Q(x), Q(y + r.h)); ctx.fillText(r.text, Q(x), Q(y + r.h));
        }
        y += r.h + sz(B.rowGap);
      }
    },
  };
}

/** Viewer pixel grid -> model: seen from the back, column u is model x = right edge - u. */
function infoBlock(basePaths, bb, back, title, px, w, h, edge) {
  const texts = { title: (title || "").trim(), maker: (back.maker || "").trim(), email: (back.email || "").trim(), brand: (back.brand || "").trim() };
  // where the block may sit: inside the outline, off the rim
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.fillStyle = "#fff";
  const path = new Path2D();
  for (const ring of P.offset(basePaths, -edge)) ring.forEach((q, j) => { const u = (bb.x1 - q.X / P.S) / px, v = (bb.y1 - q.Y / P.S) / px; j ? path.lineTo(u, v) : path.moveTo(u, v); });
  g.fill(path, "evenodd");
  const reg = g.getImageData(0, 0, w, h).data;
  const W1 = w + 1, sat = new Int32Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) { let run = 0; for (let x = 0; x < w; x++) { run += reg[(y * w + x) * 4] >= 128 ? 0 : 1; sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + run; } }
  const fits = (x0, y0, bw, bh) => {
    const x1 = x0 + bw, y1 = y0 + bh;
    if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) return false;
    return sat[y1 * W1 + x1] - sat[y0 * W1 + x1] - sat[y1 * W1 + x0] + sat[y0 * W1 + x0] === 0;
  };
  const place = (lay) => {
    const bw = Math.ceil(lay.w / px), bh = Math.ceil(lay.h / px), step = Math.max(1, Math.round(0.5 / px));
    let best = null, bestD = Infinity;
    for (let y0 = h - bh; y0 >= 0; y0 -= step) {
      const dy = h - (y0 + bh); if (dy * dy >= bestD) break;
      for (let x0 = w - bw; x0 >= 0; x0 -= step) {
        const dx = w - (x0 + bw), d = dx * dx + dy * dy; if (d >= bestD) break;
        if (fits(x0, y0, bw, bh)) { best = [x0, y0]; bestD = d; break; }
      }
    }
    if (best) for (let moved = true; moved;) { moved = false; if (fits(best[0] + 1, best[1], bw, bh)) { best[0]++; moved = true; } if (fits(best[0], best[1] + 1, bw, bh)) { best[1]++; moved = true; } }
    return best;
  };
  g.font = FONT.replace("{px}", "100");
  const measure = (text, em) => g.measureText(text).width / 100 * em + 2 * LOOK.emb;
  const W = bb.w, H = bb.h;
  const maxScale = Math.min(1.5, Math.max(BLOCK.goodScale, Math.min(W, H) / 90));
  let block = null, spot = null, scale = maxScale;
  for (; scale >= BLOCK.minScale - 1e-9; scale -= 0.04) { block = layoutBlock(texts, scale, measure); spot = place(block); if (spot) break; }
  const cramped = !spot;
  if (cramped) { scale = BLOCK.minScale; block = layoutBlock(texts, scale, measure); spot = [Math.round((w - block.w / px) / 2), Math.round((h - block.h / px) / 2)]; }
  // draw the block and trace it
  const bw = Math.ceil(block.w / px) + 2, bh = Math.ceil(block.h / px) + 2;
  const bc = document.createElement("canvas"); bc.width = bw; bc.height = bh;
  const bx = bc.getContext("2d", { willReadFrequently: true });
  block.draw(bx, px);
  const img = bx.getImageData(0, 0, bw, bh).data, cov = new Uint8Array(bw * bh);
  for (let i = 0; i < cov.length; i++) cov[i] = img[i * 4 + 3] >= 128 ? 1 : 0;
  const rings = [];
  for (const r of traceLabel(cov, bw, bh, 1)) {
    const pts = smoothRing(r, 1); if (pts.length < 3) continue;
    rings.push(pts.map(([x, y]) => [bb.x1 - (spot[0] + x) * px, bb.y1 - (spot[1] + y) * px]));
  }
  const paths = P.clean(P.normalize(P.fromMM(rings)), 0.01);
  // the design keeps clear of the block by the same gap as the border
  const u0 = spot[0] * px - LOOK.gap, v0 = spot[1] * px - LOOK.gap, u1 = spot[0] * px + block.w + LOOK.gap, v1 = spot[1] * px + block.h + LOOK.gap;
  const keep = P.fromMM([[[bb.x1 - u0, bb.y1 - v0], [bb.x1 - u1, bb.y1 - v0], [bb.x1 - u1, bb.y1 - v1], [bb.x1 - u0, bb.y1 - v1]]]);
  return { paths, keep: P.normalize(keep), scale, cramped, small: scale < BLOCK.goodScale - 1e-9, size: [block.w, block.h] };
}

const memo = new Map(); // last few traced designs, keyed by settings and footprint
/**
 * The back art for a base outline (object frame, mm), as Clipper paths in
 * model coordinates: the design is laid out as the back is seen (turned over
 * left to right), so it is mirrored here. Returns { art, thinnest }.
 */
export function backArt(basePaths, back, title = "") {
  const bb = P.bounds(basePaths);
  if (!A || !bb || !back.design) return { art: [], thinnest: Infinity, info: null };
  const infoKey = back.info ? [back.infoTitle || title, back.maker, back.email, back.brand, fontVersion] : 0;
  const key = JSON.stringify([back.design, back.seed, back.weight, back.zoom, back.sx, back.sy, back.edge, back.border, infoKey, P.pack(basePaths)]);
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
  // the print info block, in the bottom-right corner as seen; its frame may sit on the border line
  let info = null;
  if (back.info) {
    info = infoBlock(basePaths, bb, back, back.infoTitle || title, px, w, h, Math.max(0.4, +back.edge || 0));
    art = P.union(P.diff(art, info.keep), P.inter(info.paths, inner));
    info = { scale: info.scale, cramped: info.cramped, small: info.small, size: info.size };
  }
  // specks under 0.4 mm² don't survive a first layer
  art = art.filter((p) => Math.abs(P.area([p])) >= 0.4);
  const out = { art, thinnest, info };
  memo.set(key, out);
  if (memo.size > 6) memo.delete(memo.keys().next().value);
  return out;
}
