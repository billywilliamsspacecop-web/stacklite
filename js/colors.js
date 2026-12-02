// Colour helpers and the filament library. Filament colours are close
// approximations of Bambu Lab PLA Basic spools, for naming layers and
// snapping a logo to colours you can actually load.
export const FILAMENTS = [
  ["Jade White", "#FFFFFF"], ["Black", "#000000"], ["Light Gray", "#D1D3D5"], ["Gray", "#8E9089"],
  ["Dark Gray", "#545454"], ["Silver", "#A6A9AA"], ["Red", "#C12E1F"], ["Maroon Red", "#9D2235"],
  ["Hot Pink", "#F5547C"], ["Magenta", "#EC008C"], ["Orange", "#FF6A13"], ["Pumpkin Orange", "#FF8E16"],
  ["Yellow", "#F4EE2A"], ["Sunflower Yellow", "#FEC600"], ["Gold", "#E4BD68"], ["Beige", "#F7E6DE"],
  ["Bright Green", "#BECF00"], ["Bambu Green", "#00AE42"], ["Mistletoe Green", "#3F8E43"], ["Turquoise", "#00B1B7"],
  ["Cyan", "#0086D6"], ["Cobalt Blue", "#0056B8"], ["Blue", "#0A2989"], ["Blue Gray", "#5B6579"],
  ["Purple", "#5E43B7"], ["Indigo Purple", "#482960"], ["Brown", "#9D432C"], ["Cocoa Brown", "#6F5034"],
].map(([name, hex]) => ({ name, hex }));

export const hexToRgb = (h) => {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbToHex = ([r, g, b]) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const gam = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const fwd = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
export function rgbToLab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = fwd(x), fy = fwd(y), fz = fwd(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function labToRgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
  const R = x * 3.2406 + y * -1.5372 + z * -0.4986;
  const G = x * -0.9689 + y * 1.8758 + z * 0.0415;
  const B = x * 0.0557 + y * -0.204 + z * 1.057;
  return [gam(Math.max(0, R)), gam(Math.max(0, G)), gam(Math.max(0, B))];
}
export const deltaE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const hexDelta = (h1, h2) => deltaE(rgbToLab(hexToRgb(h1)), rgbToLab(hexToRgb(h2)));

export function nearestFilament(hex, list = FILAMENTS) {
  const lab = rgbToLab(hexToRgb(hex));
  let best = list[0], bd = Infinity;
  for (const f of list) { const d = deltaE(lab, rgbToLab(hexToRgb(f.hex))); if (d < bd) { bd = d; best = f; } }
  return { ...best, delta: bd };
}
export const luminance = (hex) => { const [r, g, b] = hexToRgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };

/** Hex colours out of any text: "#ff0000, 00ff00\nblue" style lists or a .json array. */
export function parsePalette(text) {
  const out = [];
  const re = /#?\b([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
  let m;
  while ((m = re.exec(text))) out.push("#" + (m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1]).toUpperCase());
  return [...new Set(out)];
}
