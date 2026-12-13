// Files out: a Bambu Studio project (.3mf) with one part per colour layer and
// each part already on its filament slot, binary STLs (all together, and one
// per colour), an SVG of the layers and a slot list. The 3MF layout and the
// A1 config follow HueLite's writer, which Studio is known to accept.
import * as THREE from "../vendor/three.module.min.js";
import { zipSync, strToU8 } from "../vendor/fflate.js";
import { A1_COMMON, A1_PER_FILAMENT, STUDIO_VERSION } from "./bambu_a1.js?v=20261213e";
import { partGeometry, weld } from "./geometry.js?v=20261213e";
import { solveObject, slotsFor, swapPlan, PLATES, APP_NAME } from "./model.js?v=20261213e";
import { paintCode } from "./mesh.js?v=20261213e";
import * as P from "./clip.js?v=20261213e";
import { gameFiles } from "./gameexport.js?v=20261213e";

const NS_CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const NS_BBL = "http://schemas.bambulab.com/package/2021";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (v) => { const s = (+v).toFixed(4).replace(/0+$/, "").replace(/\.$/, ""); return s === "" || s === "-0" ? "0" : s; };
const safeName = (s) => (String(s || "stacklite").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "stacklite").slice(0, 60);

/** Every printable part of every visible object, as welded meshes in bed
 *  coordinates (mm, origin at the bed's front-left corner). */
export function collect(project) {
  const bed = (PLATES[project.plate.preset] || {}).bed || Math.max(project.plate.w, project.plate.d);
  const offX = bed / 2 - project.plate.w / 2, offY = bed / 2 - project.plate.d / 2;
  const { slots, slotOf } = slotsFor(project);
  const objects = [];
  for (const o of project.objects) {
    if (!o.visible) continue;
    const solved = solveObject(o, project.print);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(o.x + offX, o.y + offY, 0),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(o.rot)),
      new THREE.Vector3(o.scale, o.scale, o.kind === "mesh" ? o.scale : 1));
    if (o.kind === "mesh") {
      const part = meshPart(o, solved, m, slotOf);
      if (part) objects.push({ name: o.name, parts: [part], box: meshBox([part]), mesh: true });
      continue;
    }
    const parts = [];
    for (const part of solved.parts) {
      const geo = partGeometry(part);
      if (!geo) continue;
      const mesh = weld(geo, m);
      geo.dispose();
      if (!mesh.triangles.length) continue;
      parts.push({ name: part.name, color: part.color.toUpperCase(), slot: slotOf(part.color), mesh, kind: part.kind });
    }
    if (parts.length) objects.push({ name: o.name, parts, box: meshBox(parts) });
  }
  return { bed, objects, slots };
}
/** A model object as one part at full detail; faces in other colours carry
 *  Bambu Studio paint codes for their filament slot. */
function meshPart(o, solved, matrix, slotOf) {
  const b = solved.mesh;
  if (!b.tri.length) return null;
  const e = matrix.elements, P = b.pos, n = P.length / 3;
  const V = new Float32Array(P.length);
  for (let i = 0; i < n; i++) {
    const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
    V[3 * i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    V[3 * i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    V[3 * i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  // drop points no face uses (deleted faces, hidden parts)
  const used = new Int32Array(n).fill(-1);
  let k = 0;
  for (let i = 0; i < b.tri.length; i++) if (used[b.tri[i]] < 0) used[b.tri[i]] = k++;
  const vertices = new Float32Array(k * 3);
  for (let i = 0; i < n; i++) if (used[i] >= 0) vertices.set(V.subarray(3 * i, 3 * i + 3), 3 * used[i]);
  const triangles = new Uint32Array(b.tri.length);
  for (let i = 0; i < b.tri.length; i++) triangles[i] = used[b.tri[i]];
  // the part's own filament is the colour covering most of it
  const cols = o.mesh.colors;
  const slotArea = new Map();
  cols.forEach((hex, i) => { const s = slotOf(hex); slotArea.set(s, (slotArea.get(s) || 0) + (b.area[i] || 0)); });
  const main = [...slotArea.entries()].sort((a, c) => c[1] - a[1])[0][0];
  const slotOfIdx = cols.map((hex) => slotOf(hex));
  let paint = null;
  for (let t = 0; t < b.tcol.length; t++) {
    const s = slotOfIdx[b.tcol[t]];
    if (s === main) continue;
    paint ||= new Array(b.tcol.length).fill("");
    paint[t] = paintCode(s);
  }
  const hex = cols[b.tcol.findIndex((c) => slotOfIdx[c] === main)] || cols[0];
  return { name: o.name, color: hex.toUpperCase(), slot: main, mesh: { vertices, triangles }, paint, kind: "mesh" };
}
function meshBox(parts) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const V = p.mesh.vertices;
    for (let i = 0; i < V.length; i += 3) for (let k = 0; k < 3; k++) { if (V[i + k] < b[k]) b[k] = V[i + k]; if (V[i + k] > b[k + 3]) b[k + 3] = V[i + k]; }
  }
  return b;
}

// prime tower: Studio prints a ~33 mm wide tower that grows ~45 mm back from
// wipe_tower_y. Find a corner of the bed that is clear of every object.
// HueLite learned on a real A1 that the tower needs 60 mm of room behind
// wipe_tower_y plus the 3 mm edge, or Studio's send-to-printer check refuses
// the file ("G-code outside of the printable area"); the back row starts there.
const TOWER_W = 33, TOWER_D = 45, TOWER_ROOM = 60, TOWER_GAP = 11, EDGE = 3;
export function towerSpot(objects, bed) {
  const boxes = objects.map((o) => o.box);
  const clear = (x, y) => boxes.every((b) => x + TOWER_W + TOWER_GAP < b[0] || x - TOWER_GAP > b[3] || y + TOWER_D + TOWER_GAP < b[1] || y - TOWER_GAP > b[4]);
  const xs = [], ys = [];
  for (let x = bed - TOWER_W - EDGE; x >= EDGE; x -= 4) xs.push(x);
  for (let y = bed - TOWER_ROOM - EDGE; y >= EDGE; y -= 4) ys.push(y);
  // prefer the back right, then the back, then the right, then anywhere
  for (const y of ys) for (const x of xs) if (clear(x, y)) return { x, y, fits: true };
  return { x: bed - TOWER_W - EDGE, y: bed - TOWER_ROOM - EDGE, fits: false };
}

function modelXml(name, objects) {
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(`<model unit="millimeter" xml:lang="en-US" xmlns="${NS_CORE}" xmlns:BambuStudio="${NS_BBL}">`);
  L.push(` <metadata name="Application">BambuStudio-${STUDIO_VERSION}</metadata>`);
  L.push(` <metadata name="Description">Made with ${APP_NAME}</metadata>`);
  L.push(' <metadata name="BambuStudio:3mfVersion">1</metadata>');
  L.push(` <metadata name="Title">${esc(name)}</metadata>`);
  L.push(" <resources>");
  let id = 0;
  const items = [];
  for (const ob of objects) {
    const cx = (ob.box[0] + ob.box[3]) / 2, cy = (ob.box[1] + ob.box[4]) / 2;
    const childIds = [];
    for (const part of ob.parts) {
      id++; childIds.push(id); part.id = id;
      L.push(`  <object id="${id}" type="model">`, "   <mesh>", "    <vertices>");
      const V = part.mesh.vertices, T = part.mesh.triangles;
      for (let i = 0; i < V.length; i += 3) L.push(`     <vertex x="${fmt(V[i] - cx)}" y="${fmt(V[i + 1] - cy)}" z="${fmt(V[i + 2])}"/>`);
      L.push("    </vertices>", "    <triangles>");
      const pc = part.paint;
      for (let i = 0; i < T.length; i += 3) L.push(pc && pc[i / 3] ? `     <triangle v1="${T[i]}" v2="${T[i + 1]}" v3="${T[i + 2]}" paint_color="${pc[i / 3]}"/>` : `     <triangle v1="${T[i]}" v2="${T[i + 1]}" v3="${T[i + 2]}"/>`);
      L.push("    </triangles>", "   </mesh>", "  </object>");
    }
    id++; ob.id = id; ob.cx = cx; ob.cy = cy;
    L.push(`  <object id="${id}" type="model">`, "   <components>");
    for (const c of childIds) L.push(`    <component objectid="${c}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`);
    L.push("   </components>", "  </object>");
    items.push(ob);
  }
  L.push(" </resources>", " <build>");
  for (const ob of items) L.push(`  <item objectid="${ob.id}" transform="1 0 0 0 1 0 0 0 1 ${fmt(ob.cx)} ${fmt(ob.cy)} 0" printable="1"/>`);
  L.push(" </build>", "</model>");
  return L.join("\n");
}

function modelSettings(name, objects) {
  const L = ['<?xml version="1.0" encoding="UTF-8"?>', "<config>"];
  for (const ob of objects) {
    L.push(`  <object id="${ob.id}">`, `    <metadata key="name" value="${esc(ob.name)}"/>`, `    <metadata key="extruder" value="${ob.parts[0].slot}"/>`);
    for (const p of ob.parts) {
      L.push(`    <part id="${p.id}" subtype="normal_part">`, `      <metadata key="name" value="${esc(p.name)}"/>`,
        '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>', `      <metadata key="extruder" value="${p.slot}"/>`, "    </part>");
    }
    L.push("  </object>");
  }
  L.push("  <plate>", '    <metadata key="plater_id" value="1"/>', `    <metadata key="plater_name" value="${esc(name)}"/>`, '    <metadata key="locked" value="false"/>');
  for (const ob of objects) L.push("    <model_instance>", `      <metadata key="object_id" value="${ob.id}"/>`, '      <metadata key="instance_id" value="0"/>', "    </model_instance>");
  L.push("  </plate>", "  <assemble>");
  for (const ob of objects) L.push(`   <assemble_item object_id="${ob.id}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 ${fmt(ob.cx)} ${fmt(ob.cy)} 0" offset="0 0 0" />`);
  L.push("  </assemble>", "</config>");
  return L.join("\n");
}

function projectSettings(slots, print, tower) {
  const n = Math.max(1, slots.length);
  const cfg = { from: "project", version: STUDIO_VERSION, ...A1_COMMON };
  for (const [k, v] of Object.entries(A1_PER_FILAMENT)) cfg[k] = Array(n).fill(v);
  cfg.filament_colour = slots.map((s) => s.hex.slice(0, 7).toUpperCase());
  cfg.filament_type = Array(n).fill("PLA");
  cfg.filament_ids = Array(n).fill("GFA00");
  cfg.filament_settings_id = Array(n).fill("Bambu PLA Basic @BBL A1");
  cfg.filament_map = Array(n).fill("1");
  cfg.flush_volumes_matrix = Array.from({ length: n * n }, (_, i) => (Math.floor(i / n) === i % n ? "0" : "280"));
  cfg.flush_volumes_vector = Array(n * 2).fill("140");
  cfg.filament_dev_ams_drying_ams_limitations = Array.from({ length: n * 2 }, (_, i) => (i % 2 ? "0" : "1"));
  cfg.filament_dev_ams_drying_temperature = Array(n * 4).fill("45");
  cfg.filament_dev_ams_drying_time = Array(n * 4).fill("12");
  cfg.layer_height = fmt(print.layer);
  cfg.initial_layer_print_height = fmt(print.first);
  cfg.enable_prime_tower = n > 1 ? "1" : "0";
  cfg.prime_tower_width = "15";
  cfg.prime_tower_brim_width = "2";
  cfg.wipe_tower_x = [fmt(tower.x)];
  cfg.wipe_tower_y = [fmt(tower.y)];
  const changed = ["initial_layer_print_height", "layer_height", "prime_tower_brim_width", "prime_tower_width"];
  cfg.different_settings_to_system = [changed.sort().join(";"), ...Array(n).fill(""), ""];
  return JSON.stringify(cfg, null, 4);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>
`;
const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

export function make3mf(project, col = collect(project)) {
  if (!col.objects.length) throw new Error("Nothing to export yet: import a logo or add a shape first.");
  const tower = towerSpot(col.objects, col.bed);
  const files = {
    "[Content_Types].xml": strToU8(CONTENT_TYPES),
    "_rels/.rels": strToU8(RELS),
    "3D/3dmodel.model": strToU8(modelXml(project.name, col.objects)),
    "Metadata/model_settings.config": strToU8(modelSettings(project.name, col.objects)),
    "Metadata/project_settings.config": strToU8(projectSettings(col.slots, project.print, tower)),
  };
  return { bytes: zipSync(files, { level: 6 }), tower };
}

export function makeStl(parts, label = APP_NAME) {
  const nTri = parts.reduce((s, p) => s + p.mesh.triangles.length / 3, 0);
  const buf = new ArrayBuffer(84 + nTri * 50);
  const dv = new DataView(buf);
  new Uint8Array(buf, 0, 80).set(new TextEncoder().encode((label + " export").slice(0, 79)));
  dv.setUint32(80, nTri, true);
  let o = 84;
  for (const p of parts) {
    const V = p.mesh.vertices, T = p.mesh.triangles;
    for (let i = 0; i < T.length; i += 3) {
      const a = T[i] * 3, b = T[i + 1] * 3, c = T[i + 2] * 3;
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
      const wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      const vals = [nx / l, ny / l, nz / l, V[a], V[a + 1], V[a + 2], V[b], V[b + 1], V[b + 2], V[c], V[c + 1], V[c + 2]];
      for (const v of vals) { dv.setFloat32(o, v, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return new Uint8Array(buf);
}

/** Top view of every layer, in plate millimetres, one <path> per part. */
export function makeSvg(project) {
  const { w, d } = project.plate;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${d}mm" viewBox="0 0 ${w} ${d}">`,
    `<title>${esc(project.name)} · ${APP_NAME}</title>`];
  for (const o of project.objects) {
    if (!o.visible || o.kind === "mesh") continue;
    const c = Math.cos((o.rot * Math.PI) / 180), s = Math.sin((o.rot * Math.PI) / 180);
    out.push(`<g id="${esc(safeName(o.name))}">`);
    for (const part of solveObject(o, project.print).parts) {
      const dd = part.paths.map((p) => "M" + p.map((q) => {
        const x = q.X / P.S, y = q.Y / P.S;
        const X = o.x + (x * c - y * s) * o.scale, Y = o.y + (x * s + y * c) * o.scale;
        return `${fmt(X)} ${fmt(d - Y)}`;
      }).join("L") + "Z").join("");
      out.push(`<path d="${dd}" fill="${part.color}" fill-rule="evenodd"><title>${esc(part.name)} · ${fmt(part.z0)}–${fmt(part.z0 + part.h)} mm</title></path>`);
    }
    out.push("</g>");
  }
  out.push("</svg>");
  return out.join("\n");
}

export function slotNote(project, col, tower) {
  const plan = swapPlan(project);
  const zr = (hex) => { const c = plan.order.find((x) => x.hex === hex.toUpperCase()); return c ? `  prints ${+c.from.toFixed(2)}–${+c.to.toFixed(2)} mm` : ""; };
  const L = [`${APP_NAME} · ${project.name}`, "", "Filament slots, in the order they print (slot 1 first):"];
  col.slots.forEach((s, i) => L.push(`  ${i + 1}. ${s.hex}  ${s.name}${zr(s.hex)}`));
  L.push("", `About ${plan.swaps} filament swap${plan.swaps === 1 ? "" : "s"} over ${plan.layers} print layers.`);
  const hand = plan.loads.filter((x) => x.replaces);
  if (hand.length) {
    L.push("", `This print uses ${plan.colours} colours and one AMS lite holds 4. Swap these spools by hand (pause the print at that height in Bambu Studio):`);
    hand.forEach((x) => L.push(`  At ${+x.at.toFixed(2)} mm, slot ${x.slot}: take out ${x.replacesName}, load ${x.name} (${x.hex}).`));
  }
  if (plan.conflict) L.push("", `At ${+plan.conflict.z.toFixed(2)} mm more than 4 colours print on one layer, so it needs more than one AMS lite.`);
  L.push("", `Layer height ${project.print.layer} mm, first layer ${project.print.first} mm.`);
  if (tower && !tower.fits) L.push("The prime tower may overlap the print: move it in Bambu Studio before slicing.");
  if (col.objects.some((o) => o.mesh)) L.push("", "3D models keep every triangle and their painted colours in the .3mf. The per-colour STLs leave models out, because a painted surface cut by colour isn't a solid piece.");
  L.push("", "Open the .3mf in Bambu Studio: each colour is a part already set to its slot.");
  return L.join("\n");
}

// ---------- getting files to the person ----------
let dlCap;
async function downloadsCap() {
  if (dlCap !== undefined) return dlCap;
  dlCap = null;
  try { if (window.claude && typeof window.claude.use === "function") dlCap = await window.claude.use("downloads"); } catch { dlCap = null; }
  return dlCap;
}
export const insideClaude = () => !!(window.claude && typeof window.claude.use === "function");

/** Save one file: through Claude's downloads capability when the page runs
 *  inside Claude (it only takes some file types, so prints go in a .zip),
 *  otherwise as a normal browser download. */
export async function saveFile(filename, data) {
  if (insideClaude()) {
    const cap = await downloadsCap();
    if (!cap) throw Object.assign(new Error("Saving files isn't available in this view."), { code: "unavailable" });
    const res = await cap.save({ filename, data });
    return res.status;
  }
  // a typed Blob, so a phone browser keeps the .3mf name instead of making it .bin
  const ext = filename.split(".").pop().toLowerCase();
  const type = { "3mf": "model/3mf", stl: "model/stl", zip: "application/zip", svg: "image/svg+xml", json: "application/json", txt: "text/plain", glb: "model/gltf-binary", gltf: "model/gltf+json", obj: "text/plain" }[ext] || "application/octet-stream";
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "saved";
}

/** What: "3mf" | "stl" | "stl-colors" | "svg" | "bundle" | "project", or a game file: "obj" | "glb" | "gltf" | "fbx" (opts.units). */
export async function exportAs(project, what, serializeFn, opts = {}) {
  const base = safeName(project.name);
  if (["obj", "glb", "gltf", "fbx"].includes(what)) {
    const files = gameFiles(project, what, opts.units || "m", base);
    const names = Object.keys(files);
    // one file goes as it is; OBJ comes with its colours (.mtl), so it travels zipped, as does anything inside Claude
    if (names.length === 1 && !insideClaude()) return saveFile(names[0], files[names[0]]);
    return saveFile(`${base}-${what}.zip`, zipSync(files, { level: 0 }));
  }
  if (what === "project") return saveFile(`${base}.stacklite.json`, serializeFn(project));
  if (what === "svg") return saveFile(`${base}-layers.svg`, makeSvg(project));
  const col = collect(project);
  if (!col.objects.length) throw new Error("Nothing to export yet: import a logo or add a shape first.");
  const all = col.objects.flatMap((o) => o.parts);
  const perColour = () => {
    const f = {};
    col.slots.forEach((s, i) => {
      const parts = all.filter((p) => p.slot === i + 1 && p.kind !== "mesh");
      if (parts.length) f[`${base}-${i + 1}-${safeName(s.name)}.stl`] = makeStl(parts, `${s.name} ${s.hex}`);
    });
    return f;
  };
  const { bytes, tower } = make3mf(project, col);
  // inside Claude only common file types can be saved, so prints travel zipped
  const zipped = insideClaude() || what === "bundle" || what === "stl-colors";
  if (!zipped) {
    if (what === "3mf") return saveFile(`${base}.3mf`, bytes);
    if (what === "stl") return saveFile(`${base}.stl`, makeStl(all));
  }
  const files = {};
  if (what === "3mf" || what === "bundle") files[`${base}.3mf`] = bytes;
  if (what === "stl" || what === "bundle") files[`${base}.stl`] = makeStl(all);
  if (what === "stl-colors" || what === "bundle") Object.assign(files, perColour());
  if (what === "bundle") files[`${base}-layers.svg`] = strToU8(makeSvg(project));
  files["filament-slots.txt"] = strToU8(slotNote(project, col, tower));
  const suffix = what === "bundle" ? "print-files" : what === "3mf" ? "3mf" : what === "stl" ? "stl" : "stl-per-colour";
  return saveFile(`${base}-${suffix}.zip`, zipSync(files, { level: 0 }));
}
