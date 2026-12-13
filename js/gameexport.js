// Game-engine files: OBJ (+MTL), glTF / GLB and FBX (ASCII 7.4).
//
// StackLite works in millimetres with Z up. Game files are written Y up, in
// the unit the engine expects (metres for Unity, Godot and web games,
// centimetres for Unreal, studs for Roblox). Each object keeps its place on
// the plane, measured from the plane's centre, and its own pivot at the
// middle of its footprint, on the ground. Faces are grouped by colour, one
// material per colour, so the engine shows the colours without textures.
import * as THREE from "../vendor/three.module.min.js";
import { zipSync, strToU8 } from "../vendor/fflate.js";
import { partGeometry, weld } from "./geometry.js?v=20261213e";
import { solveObject, APP_NAME } from "./model.js?v=20261213e";
import { UNITS } from "./presets.js?v=20261213e";

const fmt = (v) => { const s = (+v).toFixed(5).replace(/0+$/, "").replace(/\.$/, ""); return s === "" || s === "-0" ? "0" : s; };
const safe = (s) => (String(s || "item").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "_") || "item").slice(0, 60);
const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255); };
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * Every visible object as {name, pivot:[x,y,z], subs:[{color, v: Float32Array, t: Uint32Array}]},
 * in file units, Y up. Vertices are relative to the object's pivot.
 */
export function collectGame(project, unitKey = "m") {
  const k = 1 / (UNITS[unitKey] || UNITS.m).mm;
  const cx = project.plate.w / 2, cy = project.plate.d / 2;
  const out = [];
  const names = new Map();
  for (const o of project.objects) {
    if (!o.visible) continue;
    const solved = solveObject(o, project.print);
    const r = THREE.MathUtils.degToRad(o.rot), c = Math.cos(r), s = Math.sin(r), sc = o.scale || 1;
    // object frame (mm, Z up, around its own origin) -> pivot frame (file units, Y up)
    const map = (x, y, z) => { const X = (x * c - y * s) * sc, Y = (x * s + y * c) * sc, Z = z * (o.kind === "mesh" ? sc : 1); return [X * k, Z * k, -Y * k]; };
    const byColor = new Map();
    const add = (hex, pos, tri, pick) => {
      hex = hex.toUpperCase();
      let sub = byColor.get(hex); if (!sub) byColor.set(hex, (sub = { color: hex, v: [], t: [], remap: new Map() }));
      for (let i = 0; i < tri.length; i += 3) {
        if (pick && !pick(i / 3)) continue;
        for (let j = 0; j < 3; j++) {
          const vi = tri[i + j];
          let id = sub.remap.get(vi);
          if (id === undefined) { id = sub.v.length / 3; sub.remap.set(vi, id); sub.v.push(...map(pos[3 * vi], pos[3 * vi + 1], pos[3 * vi + 2])); }
          sub.t.push(id);
        }
      }
      sub.remap = new Map(); // a new source mesh numbers its points from 0 again
    };
    if (o.kind === "mesh") {
      const b = solved.mesh, cols = o.mesh.colors;
      const used = new Set(b.tcol);
      for (const ci of used) add(cols[ci] || "#BFBFBF", b.pos, b.tri, (t) => b.tcol[t] === ci);
    } else {
      for (const part of solved.parts) {
        const geo = partGeometry(part);
        if (!geo) continue;
        const m = weld(geo, new THREE.Matrix4());
        geo.dispose();
        add(part.color, m.vertices, m.triangles);
      }
    }
    const subs = [...byColor.values()].filter((x) => x.t.length).map((x) => ({ color: x.color, v: Float32Array.from(x.v), t: Uint32Array.from(x.t) }));
    if (!subs.length) continue;
    let name = safe(o.name);
    const n = names.get(name) || 0; names.set(name, n + 1); if (n) name += "_" + (n + 1);
    out.push({ name, pivot: [(o.x - cx) * k, 0, -(o.y - cy) * k], subs });
  }
  return out;
}

const matName = (hex) => "c_" + hex.slice(1).toUpperCase();
const colorsOf = (objs) => [...new Set(objs.flatMap((o) => o.subs.map((s) => s.color)))];

// ---------------- OBJ + MTL ----------------
export function makeObj(objs, base) {
  const L = [`# ${APP_NAME} · ${objs.length} object${objs.length === 1 ? "" : "s"}`, `mtllib ${base}.mtl`];
  let off = 1;
  for (const o of objs) {
    L.push(`o ${o.name}`);
    for (const s of o.subs) for (let i = 0; i < s.v.length; i += 3) L.push(`v ${fmt(s.v[i] + o.pivot[0])} ${fmt(s.v[i + 1] + o.pivot[1])} ${fmt(s.v[i + 2] + o.pivot[2])}`);
    for (const s of o.subs) {
      L.push(`usemtl ${matName(s.color)}`);
      for (let i = 0; i < s.t.length; i += 3) L.push(`f ${s.t[i] + off} ${s.t[i + 1] + off} ${s.t[i + 2] + off}`);
      off += s.v.length / 3;
    }
  }
  const M = [`# ${APP_NAME} colours`];
  for (const hex of colorsOf(objs)) { const [r, g, b] = hexRgb(hex); M.push("", `newmtl ${matName(hex)}`, `Kd ${fmt(r)} ${fmt(g)} ${fmt(b)}`, "Ka 0 0 0", "Ks 0.05 0.05 0.05", "Ns 20", "d 1", "illum 2"); }
  return { obj: L.join("\n") + "\n", mtl: M.join("\n") + "\n" };
}

// ---------------- glTF 2.0 / GLB ----------------
export function makeGltf(objs, { binary = true } = {}) {
  const colors = colorsOf(objs), matIdx = new Map(colors.map((c, i) => [c, i]));
  const chunks = [];
  let byteLen = 0;
  const bufferViews = [], accessors = [];
  const push = (arr, target) => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (byteLen % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); byteLen += pad; }
    bufferViews.push({ buffer: 0, byteOffset: byteLen, byteLength: bytes.length, target });
    chunks.push(bytes); byteLen += bytes.length;
    return bufferViews.length - 1;
  };
  const meshes = [], nodes = [];
  for (const o of objs) {
    const prims = [];
    for (const s of o.subs) {
      // flat shading: every triangle gets its own corners and a face normal
      const nt = s.t.length / 3, P = new Float32Array(nt * 9), N = new Float32Array(nt * 9);
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let t = 0; t < nt; t++) {
        const a = s.t[3 * t] * 3, b = s.t[3 * t + 1] * 3, c = s.t[3 * t + 2] * 3, V = s.v;
        const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2];
        let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        [a, b, c].forEach((q, j) => {
          for (let k = 0; k < 3; k++) { const v = V[q + k]; P[9 * t + 3 * j + k] = v; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
          N[9 * t + 3 * j] = nx; N[9 * t + 3 * j + 1] = ny; N[9 * t + 3 * j + 2] = nz;
        });
      }
      const pv = push(P, 34962), nv = push(N, 34962);
      accessors.push({ bufferView: pv, componentType: 5126, count: nt * 3, type: "VEC3", min: mn, max: mx });
      accessors.push({ bufferView: nv, componentType: 5126, count: nt * 3, type: "VEC3" });
      prims.push({ attributes: { POSITION: accessors.length - 2, NORMAL: accessors.length - 1 }, material: matIdx.get(s.color), mode: 4 });
    }
    meshes.push({ name: o.name, primitives: prims });
    nodes.push({ name: o.name, mesh: meshes.length - 1, translation: o.pivot });
  }
  const materials = colors.map((hex) => { const [r, g, b] = hexRgb(hex).map(toLinear); return { name: matName(hex), pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: 0, roughnessFactor: 0.8 } }; });
  const bin = new Uint8Array(byteLen + ((4 - (byteLen % 4)) % 4));
  let p = 0; for (const c of chunks) { bin.set(c, p); p += c.length; }
  const json = {
    asset: { version: "2.0", generator: APP_NAME },
    scene: 0, scenes: [{ name: APP_NAME, nodes: nodes.map((_, i) => i) }],
    nodes, meshes, materials, accessors, bufferViews,
    buffers: [binary ? { byteLength: bin.length } : { byteLength: bin.length, uri: "data:application/octet-stream;base64," + b64(bin) }],
  };
  if (!binary) return strToU8(JSON.stringify(json));
  let js = strToU8(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  if (jpad) { const j2 = new Uint8Array(js.length + jpad).fill(0x20); j2.set(js); js = j2; }
  const total = 12 + 8 + js.length + 8 + bin.length;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
  const o2 = 20 + js.length;
  dv.setUint32(o2, bin.length, true); dv.setUint32(o2 + 4, 0x004e4942, true); out.set(bin, o2 + 8);
  return out;
}
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

// ---------------- FBX 7.4 (ASCII) ----------------
export function makeFbx(objs, unitKey = "m") {
  const cmPerUnit = (UNITS[unitKey] || UNITS.m).mm / 10;
  const colors = colorsOf(objs);
  let id = 1000000;
  const matId = new Map(colors.map((c) => [c, ++id]));
  const L = [];
  const arr = (name, a) => { L.push(`\t\t${name}: *${a.length} {`, `\t\t\ta: ${Array.from(a, fmt).join(",")}`, "\t\t} "); };
  const now = new Date();
  L.push("; FBX 7.4.0 project file", `; Made with ${APP_NAME}`, "; ----------------------------------------------------", "", "FBXHeaderExtension:  {", "\tFBXHeaderVersion: 1003", "\tFBXVersion: 7400",
    "\tCreationTimeStamp:  {", "\t\tVersion: 1000", `\t\tYear: ${now.getFullYear()}`, `\t\tMonth: ${now.getMonth() + 1}`, `\t\tDay: ${now.getDate()}`, "\t\tHour: 0", "\t\tMinute: 0", "\t\tSecond: 0", "\t\tMillisecond: 0", "\t}",
    `\tCreator: "${APP_NAME}"`, "}",
    "GlobalSettings:  {", "\tVersion: 1000", "\tProperties70:  {",
    '\t\tP: "UpAxis", "int", "Integer", "",1', '\t\tP: "UpAxisSign", "int", "Integer", "",1',
    '\t\tP: "FrontAxis", "int", "Integer", "",2', '\t\tP: "FrontAxisSign", "int", "Integer", "",1',
    '\t\tP: "CoordAxis", "int", "Integer", "",0', '\t\tP: "CoordAxisSign", "int", "Integer", "",1',
    '\t\tP: "OriginalUpAxis", "int", "Integer", "",1', '\t\tP: "OriginalUpAxisSign", "int", "Integer", "",1',
    `\t\tP: "UnitScaleFactor", "double", "Number", "",${fmt(cmPerUnit)}`, `\t\tP: "OriginalUnitScaleFactor", "double", "Number", "",${fmt(cmPerUnit)}`,
    "\t}", "}", "");
  const n = objs.length;
  L.push("Definitions:  {", "\tVersion: 100", `\tCount: ${1 + 2 * n + colors.length}`, '\tObjectType: "GlobalSettings" {', "\t\tCount: 1", "\t}",
    '\tObjectType: "Model" {', `\t\tCount: ${n}`, "\t}", '\tObjectType: "Geometry" {', `\t\tCount: ${n}`, "\t}", '\tObjectType: "Material" {', `\t\tCount: ${colors.length}`, "\t}", "}", "");
  L.push("Objects:  {");
  const conns = [];
  for (const o of objs) {
    const gid = ++id, mid = ++id;
    const V = [], I = [], M = [];
    const mats = o.subs.map((s) => s.color);
    let off = 0;
    o.subs.forEach((s, si) => {
      for (let i = 0; i < s.v.length; i++) V.push(s.v[i]);
      for (let i = 0; i < s.t.length; i += 3) { I.push(s.t[i] + off, s.t[i + 1] + off, -(s.t[i + 2] + off) - 1); M.push(si); }
      off += s.v.length / 3;
    });
    L.push(`\tGeometry: ${gid}, "Geometry::${o.name}", "Mesh" {`);
    arr("Vertices", V); arr("PolygonVertexIndex", I);
    L.push("\t\tGeometryVersion: 124",
      "\t\tLayerElementMaterial: 0 {", "\t\t\tVersion: 101", '\t\t\tName: ""', '\t\t\tMappingInformationType: "ByPolygon"', '\t\t\tReferenceInformationType: "IndexToDirect"',
      `\t\t\tMaterials: *${M.length} {`, `\t\t\t\ta: ${M.join(",")}`, "\t\t\t} ", "\t\t}",
      "\t\tLayer: 0 {", "\t\t\tVersion: 100", "\t\t\tLayerElement:  {", '\t\t\t\tType: "LayerElementMaterial"', "\t\t\t\tTypedIndex: 0", "\t\t\t}", "\t\t}", "\t}");
    L.push(`\tModel: ${mid}, "Model::${o.name}", "Mesh" {`, "\t\tVersion: 232", "\t\tProperties70:  {",
      `\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${o.pivot.map(fmt).join(",")}`, "\t\t}", "\t\tShading: T", '\t\tCulling: "CullingOff"', "\t}");
    conns.push(`\tC: "OO",${mid},0`, `\tC: "OO",${gid},${mid}`, ...mats.map((c) => `\tC: "OO",${matId.get(c)},${mid}`));
  }
  for (const hex of colors) {
    const [r, g, b] = hexRgb(hex).map(fmt);
    L.push(`\tMaterial: ${matId.get(hex)}, "Material::${matName(hex)}", "" {`, "\t\tVersion: 102", '\t\tShadingModel: "phong"', "\t\tMultiLayer: 0", "\t\tProperties70:  {",
      `\t\t\tP: "DiffuseColor", "Color", "", "A",${r},${g},${b}`, '\t\t\tP: "DiffuseFactor", "Number", "", "A",1',
      `\t\t\tP: "Diffuse", "Vector3D", "Vector", "",${r},${g},${b}`, '\t\t\tP: "SpecularFactor", "Number", "", "A",0.05', "\t\t}", "\t}");
  }
  L.push("}", "", "Connections:  {", ...conns, "}", "");
  return strToU8(L.join("\n"));
}

/** Files for one export: {filename: Uint8Array}. what: obj | glb | gltf | fbx. */
export function gameFiles(project, what, unitKey, base) {
  const objs = collectGame(project, unitKey);
  if (!objs.length) throw new Error("Nothing to export yet: add a starter item, a shape or a model first.");
  if (what === "obj") { const { obj, mtl } = makeObj(objs, base); return { [`${base}.obj`]: strToU8(obj), [`${base}.mtl`]: strToU8(mtl) }; }
  if (what === "glb") return { [`${base}.glb`]: makeGltf(objs, { binary: true }) };
  if (what === "gltf") return { [`${base}.gltf`]: makeGltf(objs, { binary: false }) };
  if (what === "fbx") return { [`${base}.fbx`]: makeFbx(objs, unitKey) };
  throw new Error("Unknown format " + what);
}
export { zipSync };
