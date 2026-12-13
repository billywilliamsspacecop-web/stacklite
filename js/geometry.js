// Outlines -> solid meshes. A part is extruded straight up; a chamfered or
// rounded top edge is made as a short bevelled cap sitting on a slightly
// shorter body, so the bottom edge stays square on the plate or the layer
// below (a bevel there would leave a groove).
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries, mergeVertices } from "../vendor/BufferGeometryUtils.js";
import * as P from "./clip.js?v=20261213c";

export function toShapes(paths) {
  return P.shapes(paths).map(({ outer, holes }) => {
    const s = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
    s.holes = holes.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    return s;
  });
}

export function partGeometry(part) {
  const shapes = toShapes(part.paths);
  if (!shapes.length) return null;
  const h = part.h;
  let g;
  const strip = (geo) => { geo.deleteAttribute("uv"); geo.clearGroups(); return geo; };
  if (part.edge === "none" || !(part.edgeSize > 0)) {
    g = strip(new THREE.ExtrudeGeometry(shapes, { depth: h, bevelEnabled: false, curveSegments: 1 }));
  } else {
    const t = Math.min(part.edgeSize, h * 0.45);
    const eps = 0.01;
    const body = strip(new THREE.ExtrudeGeometry(shapes, { depth: Math.max(0.01, h - t), bevelEnabled: false, curveSegments: 1 }));
    const cap = strip(new THREE.ExtrudeGeometry(shapes, {
      depth: eps, bevelEnabled: true, bevelThickness: t, bevelSize: t, bevelOffset: -t,
      bevelSegments: part.edge === "round" ? 4 : 1, curveSegments: 1,
    }));
    cap.translate(0, 0, h - t - eps);
    g = mergeGeometries([body, cap], false);
  }
  g.translate(0, 0, part.z0);
  g.computeBoundingBox();
  return g;
}

/** Indexed, welded copy for file export: {vertices: Float32Array, triangles: Uint32Array}. */
export function weld(geo, matrix) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", geo.getAttribute("position").clone());
  if (matrix) g.applyMatrix4(matrix);
  const m = mergeVertices(g, 1e-4);
  const pos = m.getAttribute("position");
  let index = m.getIndex();
  const tris = index ? Uint32Array.from(index.array) : Uint32Array.from({ length: pos.count }, (_, i) => i);
  // drop degenerate triangles
  const keep = [];
  for (let i = 0; i < tris.length; i += 3) if (tris[i] !== tris[i + 1] && tris[i + 1] !== tris[i + 2] && tris[i] !== tris[i + 2]) keep.push(tris[i], tris[i + 1], tris[i + 2]);
  fixTJunctions(pos.array, keep);
  return { vertices: Float32Array.from(pos.array), triangles: Uint32Array.from(keep) };
}

/**
 * The cap triangulation can run a triangle edge straight past a vertex that
 * sits exactly on it (in-line points in an outline), leaving a T-junction and
 * an open edge. Split such triangles at that vertex so the mesh closes.
 */
function fixTJunctions(V, T) {
  for (let pass = 0; pass < 4; pass++) {
    const count = new Map();
    const key = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
    for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { const e = key(T[i + k], T[i + (k + 1) % 3]); count.set(e, (count.get(e) || 0) + 1); }
    const open = new Set();
    for (const [e, n] of count) if (n === 1) { open.add(Math.floor(e / 4294967296)); open.add(e % 4294967296); }
    if (!open.size) return;
    const verts = [...open];
    let changed = false;
    for (let i = 0; i < T.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = T[i + k], b = T[i + (k + 1) % 3], c = T[i + (k + 2) % 3];
        if (count.get(key(a, b)) !== 1) continue;
        const ax = V[3 * a], ay = V[3 * a + 1], az = V[3 * a + 2];
        const dx = V[3 * b] - ax, dy = V[3 * b + 1] - ay, dz = V[3 * b + 2] - az;
        const L2 = dx * dx + dy * dy + dz * dz; if (L2 < 1e-12) continue;
        let best = -1, bt = 1;
        for (const v of verts) {
          if (v === a || v === b) continue;
          const px = V[3 * v] - ax, py = V[3 * v + 1] - ay, pz = V[3 * v + 2] - az;
          const t = (px * dx + py * dy + pz * dz) / L2;
          if (t <= 1e-6 || t >= 1 - 1e-6 || t >= bt) continue;
          const qx = px - t * dx, qy = py - t * dy, qz = pz - t * dz;
          if (qx * qx + qy * qy + qz * qz < 1e-8) { best = v; bt = t; }
        }
        if (best < 0) continue;
        // (a, b, c) becomes (a, best, c) and (best, b, c)
        T[i] = a; T[i + 1] = best; T[i + 2] = c;
        T.push(best, b, c);
        changed = true;
        break;
      }
    }
    if (!changed) return;
  }
}
