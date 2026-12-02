// Outlines -> solid meshes. A part is extruded straight up; a chamfered or
// rounded top edge is made as a short bevelled cap sitting on a slightly
// shorter body, so the bottom edge stays square on the plate or the layer
// below (a bevel there would leave a groove).
import * as THREE from "../vendor/three.module.min.js";
import { mergeGeometries, mergeVertices } from "../vendor/BufferGeometryUtils.js";
import * as P from "./clip.js";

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
  return { vertices: Float32Array.from(pos.array), triangles: Uint32Array.from(keep) };
}
