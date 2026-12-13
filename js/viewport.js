// The 3D view: the build plate (Z up, origin at the plate's front-left corner,
// like the printer), the objects, orbit/pan/zoom, picking, the move/rotate/
// scale gizmo, a measuring tape, the corner axes and the print-height slicer.
import * as THREE from "../vendor/three.module.min.js";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { TransformControls } from "../vendor/TransformControls.js";
import { partGeometry, toShapes } from "./geometry.js?v=20261213f";
import { solveObject } from "./model.js?v=20261213f";
import { displayMesh } from "./mesh.js?v=20261213f";

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const SEL = new THREE.Color("#f6c99a");

export class Viewport {
  constructor(host, hooks) {
    this.host = host; this.hooks = hooks;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.localClippingEnabled = false;
    host.prepend(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#1b1b19");
    this.persp = new THREE.PerspectiveCamera(40, 1, 1, 5000);
    this.ortho = new THREE.OrthographicCamera(-100, 100, 100, -100, -5000, 5000);
    this.camera = this.persp;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a34, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-120, -200, 300); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xfff0e0, 0.6); rim.position.set(250, 300, 160); this.scene.add(rim);
    const under = new THREE.DirectionalLight(0xffffff, 1.1); under.position.set(60, 90, -300); this.scene.add(under); // lights the underside for back plates
    this.plateGroup = new THREE.Group(); this.scene.add(this.plateGroup);
    this.objGroup = new THREE.Group(); this.scene.add(this.objGroup);
    this.helpers = new THREE.Group(); this.scene.add(this.helpers);
    this.items = new Map(); // obj.id -> {group, meshes:[]}
    this.previewMax = 250000; // models above this many triangles are drawn from a lighter copy
    this.faceSel = null; // {objId, set: Uint8Array, v}
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1000);
    this.clipZ = null;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.controls.addEventListener("change", () => this.dirty());

    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setSize(0.9);
    this.tcHelper = this.tc.getHelper ? this.tc.getHelper() : this.tc;
    this.scene.add(this.tcHelper);
    this.others = []; // ids of the other selected objects, which follow the handles
    this.tc.addEventListener("dragging-changed", (e) => {
      this.controls.enabled = !e.value;
      const g = this.tcTarget;
      this._follow = e.value && g ? { x: g.position.x, y: g.position.y, r: g.rotation.z, s: g.scale.x, list: this.others.map((id) => this.items.get(id)).filter(Boolean).map((it) => { const o = it.group.userData.obj; return { g: it.group, o, x: o.x, y: o.y, rot: o.rot || 0, scale: o.scale || 1 }; }) } : null;
      if (!e.value && this.tcTarget) this.hooks.onTransformed?.(this.tcTarget.userData.obj);
    });
    this.tc.addEventListener("objectChange", () => {
      const g = this.tcTarget; if (!g) return;
      const o = g.userData.obj;
      if (this.tc.mode === "scale") { const s = Math.max(0.02, Math.max(g.scale.x, g.scale.y)); g.scale.set(s, s, o.kind === "mesh" ? s : 1); }
      g.position.z = 0; g.rotation.x = 0; g.rotation.y = 0;
      o.x = +g.position.x.toFixed(2); o.y = +g.position.y.toFixed(2);
      o.rot = +THREE.MathUtils.radToDeg(g.rotation.z).toFixed(1);
      o.scale = +g.scale.x.toFixed(4);
      const F = this._follow;
      if (F && F.list.length) {
        // the rest of the selection moves, turns and grows with the handle, about its pivot
        const dr = g.rotation.z - F.r, k = g.scale.x / F.s, c = Math.cos(dr), s = Math.sin(dr);
        for (const f of F.list) {
          const rx = f.x - F.x, ry = f.y - F.y;
          f.o.x = +(g.position.x + k * (rx * c - ry * s)).toFixed(2); f.o.y = +(g.position.y + k * (rx * s + ry * c)).toFixed(2);
          f.o.rot = +(f.rot + THREE.MathUtils.radToDeg(dr)).toFixed(1); f.o.scale = +(f.scale * k).toFixed(4);
          f.g.position.set(f.o.x, f.o.y, 0); f.g.rotation.set(0, 0, THREE.MathUtils.degToRad(f.o.rot)); f.g.scale.set(f.o.scale, f.o.scale, f.o.kind === "mesh" ? f.o.scale : 1);
        }
      }
      this.hooks.onTransforming?.(o);
      this.dirty();
    });
    this.tc.addEventListener("change", () => this.dirty());

    this.tool = "select";
    this.measure = { pts: [], line: null };
    this.raycaster = new THREE.Raycaster();
    this._bindPointer();
    this.gizmo = host.querySelector("#gizmo");
    this.gizmo?.addEventListener("click", (e) => this._gizmoClick(e));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this._loop = () => { if (this._dirty) { this._dirty = false; this.render(); } requestAnimationFrame(this._loop); };
    requestAnimationFrame(this._loop);
  }
  dirty() { this._dirty = true; }

  resize() {
    const r = this.host.getBoundingClientRect();
    const w = Math.max(10, r.width), h = Math.max(10, r.height);
    this.renderer.setSize(w, h, false);
    this.persp.aspect = w / h; this.persp.updateProjectionMatrix();
    const k = this._orthoSpan || 200;
    this.ortho.left = (-k * w) / h / 2; this.ortho.right = (k * w) / h / 2; this.ortho.top = k / 2; this.ortho.bottom = -k / 2;
    this.ortho.updateProjectionMatrix();
    this.dirty();
  }

  // ---------- plate ----------
  setPlate(plate) {
    this.plate = plate;
    const g = this.plateGroup; g.clear();
    const { w, d } = plate, big = Math.max(w, d);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x262623, roughness: 0.95 }));
    base.position.set(w / 2, d / 2, -Math.max(0.02, big / 50000)); base.receiveShadow = true; base.userData.plate = true;
    g.add(base);
    // grid spacing grows with the plate: 10/50 mm on a print bed, 1/5 m on a 25 m game plane, 10/50 m past 60 m
    const f = plate.grid?.fine || (big > 1200 ? (big > 60000 ? 10000 : big > 6000 ? 1000 : 100) : 10), b = plate.grid?.bold || f * 5;
    const fine = [], bold = [];
    for (let x = 0; x <= w + 1e-6; x += f) (Math.round(x) % b === 0 ? bold : fine).push(x, 0, 0, x, d, 0);
    for (let y = 0; y <= d + 1e-6; y += f) (Math.round(y) % b === 0 ? bold : fine).push(0, y, 0, w, y, 0);
    // camera range follows the plate so a big plane neither clips nor flickers
    const far = Math.max(5000, big * 8), near = Math.max(0.5, big / 2500);
    this.persp.near = near; this.persp.far = far; this.persp.updateProjectionMatrix();
    this.ortho.near = -far; this.ortho.far = far; this.ortho.updateProjectionMatrix();
    this.controls.maxDistance = far * 0.6;
    const lines = (arr, color, op) => { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: op })); };
    g.add(lines(fine, 0x8f8f81, 0.12), lines(bold, 0x8f8f81, 0.32));
    this.border = lines([0, 0, 0, w, 0, 0, w, 0, 0, w, d, 0, w, d, 0, 0, d, 0, 0, d, 0, 0, 0, 0], 0xe6e6dc, 0.6);
    g.add(this.border);
    const ax = Math.max(60, big * 0.24), az = Math.max(0.05, big / 5000);
    g.add(lines([0, 0, az, Math.min(ax, w), 0, az], 0xe0574a, 1), lines([0, 0, az, 0, Math.min(ax, d), az], 0x8fc796, 1));
    const vol = lines([0, 0, 0, 0, 0, plate.h, w, 0, 0, w, 0, plate.h, w, d, 0, w, d, plate.h, 0, d, 0, 0, d, plate.h,
      0, 0, plate.h, w, 0, plate.h, w, 0, plate.h, w, d, plate.h, w, d, plate.h, 0, d, plate.h, 0, d, plate.h, 0, 0, plate.h], 0x8f8f81, 0.08);
    vol.visible = !!this.showVolume; this.volLines = vol; g.add(vol);
    this.dirty();
  }
  setPlateWarning(bad) {
    if (!this.border) return;
    this.border.material.color.set(bad ? 0xe07a5f : 0xe6e6dc);
    this.border.material.opacity = bad ? 1 : 0.6;
    this.dirty();
  }
  toggleVolume(on) { this.showVolume = on; if (this.volLines) this.volLines.visible = on; this.dirty(); }

  // ---------- objects ----------
  sync(project, sel) {
    this.project = project;
    const live = new Set();
    for (const o of project.objects) {
      live.add(o.id);
      let it = this.items.get(o.id);
      if (!it) { it = { group: new THREE.Group(), meshes: [], sig: "" }; it.group.userData.obj = o; this.objGroup.add(it.group); this.items.set(o.id, it); }
      it.group.userData.obj = o;
      it.group.visible = o.visible;
      it.group.position.set(o.x, o.y, 0);
      it.group.rotation.set(0, 0, THREE.MathUtils.degToRad(o.rot));
      it.group.scale.set(o.scale, o.scale, o.kind === "mesh" ? o.scale : 1);
      const solved = solveObject(o, project.print);
      if (it.solved !== solved || (o.kind === "mesh" && it.previewMax !== this.previewMax)) { this._rebuild(it, solved, o); it.solved = solved; it.previewMax = this.previewMax; it.selKey = null; }
      if (o.kind === "mesh") this._meshSelection(it, o);
    }
    for (const [id, it] of this.items) if (!live.has(id)) { this._dispose(it); this.objGroup.remove(it.group); this.items.delete(id); }
    this._caps();
    this.select(sel);
    this.dirty();
  }
  _dispose(it) { this._dropCaps(it); for (const m of it.meshes) { m.geometry.dispose(); for (const mt of [].concat(m.material)) mt.dispose(); } it.meshes = []; it.group.clear(); }
  _rebuild(it, solved, o) {
    this._dispose(it);
    if (o && o.kind === "mesh") return this._buildModel(it, solved, o);
    for (const part of solved.parts) {
      const geo = partGeometry(part);
      if (!geo) continue;
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(part.color), roughness: 0.58, metalness: 0.0, side: THREE.DoubleSide,
        clippingPlanes: this.clipZ != null ? [this.clipPlane] : null });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.part = part;
      it.group.add(mesh); it.meshes.push(mesh);
    }
  }
  // ---------- 3D models ----------
  _buildModel(it, solved, o) {
    const d = displayMesh(solved.mesh, this.previewMax);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(d.pos, 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(d.tri.length), 1));
    const clip = this.clipZ != null ? [this.clipPlane] : null;
    const mats = [];
    for (const hex of o.mesh.colors) {
      const c = new THREE.Color(hex);
      mats.push(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0, flatShading: true, side: THREE.DoubleSide, clippingPlanes: clip }));
      mats.push(new THREE.MeshStandardMaterial({ color: c.clone().lerp(SEL, 0.55), emissive: SEL.clone().multiplyScalar(0.28), roughness: 0.5, metalness: 0, flatShading: true, side: THREE.DoubleSide, clippingPlanes: clip }));
    }
    const mesh = new THREE.Mesh(geo, mats);
    mesh.userData.part = solved.parts[0] || { kind: "mesh", layerId: null };
    mesh.userData.model = { disp: d, bake: solved.mesh, order: new Uint32Array(d.tri.length / 3) };
    it.group.add(mesh); it.meshes.push(mesh);
    it.preview = d.preview ? { shown: d.tri.length / 3, full: solved.mesh.tri.length / 3 } : null;
  }
  /** Draw selected faces highlighted: the index is sorted by colour and selection, one draw group each. */
  _meshSelection(it, o) {
    const mesh = it.meshes[0]; if (!mesh) return;
    const fs = this.faceSel && this.faceSel.objId === o.id ? this.faceSel : null;
    const key = fs ? fs.v : 0;
    if (it.selKey === key) return;
    it.selKey = key;
    const { disp: d, bake: b, order } = mesh.userData.model;
    const nd = d.tri.length / 3, K = o.mesh.colors.length * 2;
    const keyOf = new Uint16Array(nd), count = new Uint32Array(K + 1);
    const set = fs && fs.set.length === o.mesh.tcol.length ? fs.set : null;
    for (let i = 0; i < nd; i++) {
      const bt = d.rep ? d.rep[i] : i;
      const orig = b.src ? b.src[bt] : bt;
      const k = Math.min(K - 1, d.tcol[i] * 2 + (set && set[orig] ? 1 : 0));
      keyOf[i] = k; count[k + 1]++;
    }
    for (let k = 0; k < K; k++) count[k + 1] += count[k];
    const index = mesh.geometry.index.array, next = count.slice(0, K);
    for (let i = 0; i < nd; i++) {
      const j = next[keyOf[i]]++;
      order[j] = i;
      index[3 * j] = d.tri[3 * i]; index[3 * j + 1] = d.tri[3 * i + 1]; index[3 * j + 2] = d.tri[3 * i + 2];
    }
    mesh.geometry.index.needsUpdate = true;
    mesh.geometry.clearGroups();
    for (let k = 0; k < K; k++) if (count[k + 1] > count[k]) mesh.geometry.addGroup(count[k] * 3, (count[k + 1] - count[k]) * 3, k);
    this.dirty();
  }
  setFaceSelection(fs) { this.faceSel = fs; for (const it of this.items.values()) { const o = it.group.userData.obj; if (o && o.kind === "mesh") this._meshSelection(it, o); } }
  /** The original triangle under a ray hit on a model. */
  _hitTriangle(hit) {
    const md = hit.object.userData.model; if (!md || hit.faceIndex == null) return -1;
    const di = md.order[hit.faceIndex];
    const bt = md.disp.rep ? md.disp.rep[di] : di;
    return md.bake.src ? md.bake.src[bt] : bt;
  }
  previewInfo(objId) { return this.items.get(objId)?.preview || null; }

  updateObjectTransform(o) {
    const it = this.items.get(o.id); if (!it) return;
    it.group.position.set(o.x, o.y, 0);
    it.group.rotation.set(0, 0, THREE.MathUtils.degToRad(o.rot));
    it.group.scale.set(o.scale, o.scale, o.kind === "mesh" ? o.scale : 1);
    this._refreshSelBox(); this.dirty();
  }

  // ---------- selection ----------
  select(sel) {
    this.sel = sel || {};
    this.helpers.clear();
    for (const it of this.items.values()) for (const m of it.meshes) {
      if (m.userData.model) continue;
      const on = m.userData.part.layerId && m.userData.part.layerId === this.sel.layerId && it.group.userData.obj.id === this.sel.objId;
      m.material.emissive = on ? SEL.clone().multiplyScalar(0.18) : new THREE.Color(0);
      if (on) {
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), new THREE.LineBasicMaterial({ color: SEL }));
        edges.raycast = () => {};
        m.add(edges);
      } else for (const ch of [...m.children]) { ch.geometry.dispose(); m.remove(ch); }
    }
    const it = this.items.get(this.sel.objId);
    this.tcTarget = it ? it.group : null;
    this._refreshSelBox();
    this.otherBoxes = [];
    for (const id of this.others) {
      const o2 = this.items.get(id);
      if (!o2 || !o2.group.visible || !o2.group.children.length || id === this.sel.objId) continue;
      const bh = new THREE.BoxHelper(o2.group, SEL); bh.material.transparent = true; bh.material.opacity = 0.4;
      this.helpers.add(bh); this.otherBoxes.push(bh);
    }
    this._applyTool();
    this.dirty();
  }
  _refreshSelBox() {
    if (this.selBox) { this.helpers.remove(this.selBox); this.selBox = null; }
    if (this.tcTarget && this.tcTarget.visible && this.tcTarget.children.length) {
      this.selBox = new THREE.BoxHelper(this.tcTarget, SEL);
      this.selBox.material.transparent = true; this.selBox.material.opacity = 0.55;
      this.helpers.add(this.selBox);
    }
  }
  setTool(tool) { this.tool = tool; if (tool !== "measure") this.clearMeasure(); this.controls.enableRotate = tool !== "brush"; this._applyTool(); }
  _applyTool() {
    const t = this.tool;
    const g = this.tcTarget;
    if (g && g.visible && (t === "move" || t === "rotate" || t === "scale")) {
      this.tc.attach(g);
      this.tc.setMode(t === "move" ? "translate" : t);
      this.tc.showX = t !== "rotate"; this.tc.showY = t !== "rotate"; this.tc.showZ = t === "rotate";
    } else this.tc.detach();
    this.dirty();
  }

  _bindPointer() {
    const el = this.renderer.domElement;
    let down = null, brushing = false, brushQueued = null;
    const brushAt = (e, first) => {
      const hit = this._pick(e);
      const o = hit && hit.object.parent.userData.obj;
      if (!o || o.id !== this.sel.objId || o.kind !== "mesh") return;
      const p = hit.object.parent.worldToLocal(hit.point.clone());
      this.hooks.onBrush?.({ objId: o.id, point: p, first, erase: e.altKey || e.ctrlKey || e.button === 2 });
    };
    el.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.tool === "brush" && e.button === 0) { brushing = true; brushAt(e, true); }
    });
    el.addEventListener("pointermove", (e) => {
      if (!brushing) return;
      if (brushQueued) { brushQueued = e; return; }
      brushQueued = e;
      requestAnimationFrame(() => { const ev = brushQueued; brushQueued = null; if (brushing && ev) brushAt(ev, false); });
    });
    el.addEventListener("pointerup", (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (brushing) { brushing = false; this.hooks.onBrushEnd?.(); return; }
      if (moved > 5 || this.tc.dragging) return;
      if (this.tool === "measure") return this._measureClick(e);
      const hit = this._pick(e);
      if (hit) {
        const o = hit.object.parent.userData.obj;
        if (e.shiftKey && this.sel.objId && this.sel.objId !== o.id) return this.hooks.onPick?.({ objId: o.id, layerId: null, add: true });
        const part = hit.object.userData.part;
        const sameObj = this.sel.objId === o.id;
        if (sameObj && o.kind === "mesh") {
          const tri = this._hitTriangle(hit);
          if (tri >= 0) return this.hooks.onMeshPick?.({ objId: o.id, tri, point: hit.object.parent.worldToLocal(hit.point.clone()), add: e.shiftKey, remove: e.altKey || e.ctrlKey || e.metaKey });
        }
        // first click picks the object, the next picks the layer under the pointer
        this.hooks.onPick?.({ objId: o.id, layerId: sameObj && part.layerId ? part.layerId : (sameObj ? null : null), part });
      } else this.hooks.onPick?.(null);
    });
  }
  _ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  _pick(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const meshes = [];
    for (const it of this.items.values()) if (it.group.visible) meshes.push(...it.meshes);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (this.clipZ != null) return hits.find((h) => h.point.z <= this.clipZ + 1e-3) || null;
    return hits[0] || null;
  }
  // ---------- measuring tape ----------
  _measureClick(e) {
    let p;
    const hit = this._pick(e);
    if (hit) p = hit.point.clone();
    else {
      this.raycaster.setFromCamera(this._ndc(e), this.camera);
      p = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p)) return;
    }
    const m = this.measure;
    if (m.pts.length >= 2) this.clearMeasure();
    m.pts.push(p);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: SEL, depthTest: false }));
    dot.position.copy(p); dot.renderOrder = 10; this.helpers.add(dot); (m.dots ||= []).push(dot);
    if (m.pts.length === 2) {
      const geo = new THREE.BufferGeometry().setFromPoints(m.pts);
      m.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: SEL, depthTest: false }));
      m.line.renderOrder = 10; this.helpers.add(m.line);
      const d = m.pts[0].distanceTo(m.pts[1]);
      const dx = Math.abs(m.pts[1].x - m.pts[0].x), dy = Math.abs(m.pts[1].y - m.pts[0].y), dz = Math.abs(m.pts[1].z - m.pts[0].z);
      this.hooks.onMeasure?.({ d, dx, dy, dz });
    } else this.hooks.onMeasure?.({ first: p });
    this.dirty();
  }
  clearMeasure() {
    const m = this.measure;
    for (const d of m.dots || []) this.helpers.remove(d);
    if (m.line) this.helpers.remove(m.line);
    this.measure = { pts: [], line: null };
    this.hooks.onMeasure?.(null);
    this.dirty();
  }
  measureLabelPos() {
    const m = this.measure;
    if (m.pts.length !== 2) return null;
    const mid = m.pts[0].clone().add(m.pts[1]).multiplyScalar(0.5).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((mid.x + 1) / 2) * r.width, y: ((1 - mid.y) / 2) * r.height };
  }

  // ---------- print-height slicer ----------
  setClip(z) {
    this.clipZ = z;
    this.clipPlane.constant = z == null ? 1e6 : z;
    this.renderer.localClippingEnabled = z != null;
    for (const it of this.items.values()) for (const m of it.meshes) for (const mt of [].concat(m.material)) { mt.clippingPlanes = z != null ? [this.clipPlane] : null; mt.needsUpdate = true; }
    this._caps();
    this.dirty();
  }
  /** Solid flat faces where the slicer cuts each layer part, so a cut reads as
   *  filled plastic instead of the hollow inside of the mesh (whose coincident
   *  back faces z-fight into a staircase, worst on phones). */
  _caps() {
    for (const it of this.items.values()) {
      const z = this.clipZ, o = it.group.userData.obj;
      const key = z == null || (o && o.kind === "mesh") ? null : `${z}|${it.solved ? it.meshes.length : 0}`;
      if (it.capKey === key && it.solved === it.capSolved) continue;
      this._dropCaps(it);
      it.capKey = key; it.capSolved = it.solved;
      if (key == null) continue;
      const cut = z - 1e-3;
      for (const m of it.meshes) {
        const part = m.userData.part;
        if (!part || part.kind === "mesh" || !(part.z0 < cut && part.z0 + part.h > cut)) continue;
        const shapes = toShapes(part.paths);
        if (!shapes.length) continue;
        const geo = new THREE.ShapeGeometry(shapes, 1);
        geo.translate(0, 0, cut);
        const cap = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color(part.color), roughness: 0.58, metalness: 0, side: THREE.DoubleSide }));
        cap.raycast = () => {};
        cap.userData.cap = true;
        it.group.add(cap); (it.caps ||= []).push(cap);
      }
    }
  }
  _dropCaps(it) {
    for (const c of it.caps || []) { c.geometry.dispose(); c.material.dispose(); it.group.remove(c); }
    it.caps = []; it.capKey = undefined;
  }

  // ---------- camera ----------
  useOrtho(on) {
    const from = this.camera, to = on ? this.ortho : this.persp;
    if (from === to) return;
    const dist = from.position.distanceTo(this.controls.target);
    to.position.copy(from.position); to.quaternion.copy(from.quaternion); to.up.set(0, 0, 1);
    if (on) { this._orthoSpan = dist * 2 * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)); this.ortho.zoom = 1; }
    else { /* keep position */ }
    this.camera = to; this.controls.object = to; this.tc.camera = to;
    this.resize(); this.controls.update();
  }
  setView(name) {
    const t = this.controls.target.clone();
    const dist = Math.max(80, this.camera.position.distanceTo(t));
    const dir = { top: [0, -0.0001, 1], bottom: [0, 0.0001, -1], front: [0, -1, 0], back: [0, 1, 0], right: [1, 0, 0], left: [-1, 0, 0], persp: [-0.55, -1, 0.85] }[name];
    if (!dir) return;
    const v = new THREE.Vector3(...dir).normalize().multiplyScalar(dist);
    this.camera.position.copy(t).add(v);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(t);
    this.controls.update(); this.dirty();
  }
  frame(box) {
    const b = box || new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(this.plate.w, this.plate.d, 10));
    const c = b.getCenter(new THREE.Vector3());
    const size = b.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z * 2, 20) * 0.75;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (!isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(-0.55, -1, 0.85).normalize();
    // fit the narrower side of the view, so a tall, thin view (panel open beside it) still shows everything
    const hr = this.host.getBoundingClientRect(), aspect = hr.width > 10 && hr.height > 10 ? hr.width / hr.height : 1, k = Math.min(1, aspect);
    const dist = r / (Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)) * k) * 1.05;
    this.controls.target.copy(c);
    this.camera.position.copy(c).add(dir.multiplyScalar(dist));
    this._orthoSpan = r * 2.3 / k; this.ortho.zoom = 1; this.resize();
    this.controls.update(); this.dirty();
  }
  saveCam() { return { pos: this.camera.position.clone(), target: this.controls.target.clone(), span: this._orthoSpan, zoom: this.camera.zoom }; }
  restoreCam(c) {
    if (!c) return;
    this.camera.position.copy(c.pos); this.controls.target.copy(c.target); this.camera.up.set(0, 0, 1);
    if (c.span) this._orthoSpan = c.span;
    if (this.camera.isOrthographicCamera) this.camera.zoom = c.zoom || 1;
    this.resize(); this.controls.update(); this.dirty();
  }
  frameSelection() {
    const box = new THREE.Box3();
    for (const id of [this.sel?.objId, ...this.others]) { const it = this.items.get(id); if (it && it.group.visible && it.group.children.length) box.union(new THREE.Box3().setFromObject(it.group)); }
    if (!box.isEmpty()) this.frame(box);
    else this.frame();
  }

  // ---------- axes gizmo ----------
  _drawGizmo() {
    const cv = this.gizmo; if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const S = 84;
    if (cv.width !== S * dpr) { cv.width = S * dpr; cv.height = S * dpr; }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(33,33,30,.55)"; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); g.fill();
    const q = this.camera.quaternion.clone().invert();
    const axes = [["X", new THREE.Vector3(1, 0, 0), "#e0574a"], ["Y", new THREE.Vector3(0, 1, 0), "#8fc796"], ["Z", new THREE.Vector3(0, 0, 1), "#7a9ed0"]];
    const pts = [];
    for (const [n, v, col] of axes) {
      const p = v.clone().applyQuaternion(q);
      pts.push({ n, col, x: S / 2 + p.x * 28, y: S / 2 - p.y * 28, z: p.z, pos: true });
      pts.push({ n: "", col, x: S / 2 - p.x * 28, y: S / 2 + p.y * 28, z: -p.z, pos: false, of: n });
    }
    pts.sort((a, b) => a.z - b.z);
    this._gizmoPts = pts;
    for (const p of pts) {
      if (p.pos) { g.strokeStyle = p.col; g.lineWidth = 2; g.beginPath(); g.moveTo(S / 2, S / 2); g.lineTo(p.x, p.y); g.stroke(); }
      g.fillStyle = p.pos ? p.col : "rgba(0,0,0,0)"; g.strokeStyle = p.col; g.lineWidth = 1.5;
      g.beginPath(); g.arc(p.x, p.y, p.pos ? 8 : 6, 0, Math.PI * 2); p.pos ? g.fill() : g.stroke();
      if (p.pos) { g.fillStyle = "#111110"; g.font = "bold 10px JetBrains Mono, monospace"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(p.n, p.x, p.y + 0.5); }
    }
  }
  _gizmoClick(e) {
    const r = this.gizmo.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 12;
    for (const p of this._gizmoPts || []) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (!best) return;
    const map = { X: "right", Y: "back", Z: "top" }, neg = { X: "left", Y: "front", Z: "bottom" };
    this.setView(best.pos ? map[best.n] : neg[best.of]);
    this.hooks.onView?.();
  }

  render() {
    if (this.selBox) this.selBox.update();
    for (const b of this.otherBoxes || []) b.update();
    this.renderer.render(this.scene, this.camera);
    this._drawGizmo();
    this.hooks.onRender?.();
  }
  snapshot(w = 480, h = 360) {
    this.render();
    return this.renderer.domElement.toDataURL("image/png");
  }
  /** A small picture of what's on the plate for the Projects page, from a fixed
   *  angle above the front, whatever the view is now. Resolves a Blob or null. */
  thumb(w = 320, h = 240) {
    const box = new THREE.Box3();
    for (const it of this.items.values()) if (it.group.visible) box.expandByObject(it.group);
    if (box.isEmpty()) return Promise.resolve(null);
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(8, box.getBoundingSphere(new THREE.Sphere()).radius);
    const fov = 30, cam = new THREE.PerspectiveCamera(fov, w / h, Math.max(0.5, r / 500), Math.max(5000, r * 8));
    const fit = r / Math.sin(THREE.MathUtils.degToRad(Math.min(fov, fov * (w / h)) / 2));
    cam.up.set(0, 0, 1);
    cam.position.copy(c).addScaledVector(new THREE.Vector3(0.28, -0.62, 0.74).normalize(), fit * 1.02);
    cam.lookAt(c);
    const W = w * 2, H = h * 2;
    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const keep = [this.helpers.visible, this.tcHelper.visible, this.plateGroup.visible];
    this.helpers.visible = false; this.tcHelper.visible = false;
    const px = new Uint8Array(W * H * 4);
    try {
      this.renderer.setRenderTarget(rt);
      this.renderer.render(this.scene, cam);
      this.renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    } finally {
      this.renderer.setRenderTarget(null);
      [this.helpers.visible, this.tcHelper.visible, this.plateGroup.visible] = keep;
      rt.dispose();
      this.dirty();
    }
    // GL rows run bottom up; flip into a canvas, then halve for smooth edges
    const big = document.createElement("canvas"); big.width = W; big.height = H;
    const bctx = big.getContext("2d"), img = bctx.createImageData(W, H), row = W * 4;
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    bctx.putImageData(img, 0, 0);
    const out = document.createElement("canvas"); out.width = w; out.height = h;
    const octx = out.getContext("2d"); octx.imageSmoothingQuality = "high"; octx.drawImage(big, 0, 0, w, h);
    return new Promise((res) => out.toBlob((b) => res(b), "image/webp", 0.85));
  }
}
