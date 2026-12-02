// The 3D view: the build plate (Z up, origin at the plate's front-left corner,
// like the printer), the objects, orbit/pan/zoom, picking, the move/rotate/
// scale gizmo, a measuring tape, the corner axes and the print-height slicer.
import * as THREE from "../vendor/three.module.min.js";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { TransformControls } from "../vendor/TransformControls.js";
import { partGeometry } from "./geometry.js";
import { solveObject } from "./model.js";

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
    this.plateGroup = new THREE.Group(); this.scene.add(this.plateGroup);
    this.objGroup = new THREE.Group(); this.scene.add(this.objGroup);
    this.helpers = new THREE.Group(); this.scene.add(this.helpers);
    this.items = new Map(); // obj.id -> {group, meshes:[]}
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
    this.tc.addEventListener("dragging-changed", (e) => {
      this.controls.enabled = !e.value;
      if (!e.value && this.tcTarget) this.hooks.onTransformed?.(this.tcTarget.userData.obj);
    });
    this.tc.addEventListener("objectChange", () => {
      const g = this.tcTarget; if (!g) return;
      const o = g.userData.obj;
      if (this.tc.mode === "scale") { const s = Math.max(0.02, Math.max(g.scale.x, g.scale.y)); g.scale.set(s, s, 1); }
      g.position.z = 0; g.rotation.x = 0; g.rotation.y = 0;
      o.x = +g.position.x.toFixed(2); o.y = +g.position.y.toFixed(2);
      o.rot = +THREE.MathUtils.radToDeg(g.rotation.z).toFixed(1);
      o.scale = +g.scale.x.toFixed(4);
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
    const { w, d } = plate;
    const base = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: 0x262623, roughness: 0.95 }));
    base.position.set(w / 2, d / 2, -0.02); base.receiveShadow = true; base.userData.plate = true;
    g.add(base);
    const fine = [], bold = [];
    for (let x = 0; x <= w + 1e-6; x += 10) (Math.round(x) % 50 === 0 ? bold : fine).push(x, 0, 0, x, d, 0);
    for (let y = 0; y <= d + 1e-6; y += 10) (Math.round(y) % 50 === 0 ? bold : fine).push(0, y, 0, w, y, 0);
    const lines = (arr, color, op) => { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: op })); };
    g.add(lines(fine, 0x8f8f81, 0.12), lines(bold, 0x8f8f81, 0.32));
    this.border = lines([0, 0, 0, w, 0, 0, w, 0, 0, w, d, 0, w, d, 0, 0, d, 0, 0, d, 0, 0, 0, 0], 0xe6e6dc, 0.6);
    g.add(this.border);
    g.add(lines([0, 0, 0.05, Math.min(60, w), 0, 0.05], 0xe0574a, 1), lines([0, 0, 0.05, 0, Math.min(60, d), 0.05], 0x8fc796, 1));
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
      it.group.scale.set(o.scale, o.scale, 1);
      const solved = solveObject(o, project.print);
      if (it.solved !== solved) { this._rebuild(it, solved); it.solved = solved; }
    }
    for (const [id, it] of this.items) if (!live.has(id)) { this._dispose(it); this.objGroup.remove(it.group); this.items.delete(id); }
    this.select(sel);
    this.dirty();
  }
  _dispose(it) { for (const m of it.meshes) { m.geometry.dispose(); m.material.dispose(); } it.meshes = []; it.group.clear(); }
  _rebuild(it, solved) {
    this._dispose(it);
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
  updateObjectTransform(o) {
    const it = this.items.get(o.id); if (!it) return;
    it.group.position.set(o.x, o.y, 0);
    it.group.rotation.set(0, 0, THREE.MathUtils.degToRad(o.rot));
    it.group.scale.set(o.scale, o.scale, 1);
    this._refreshSelBox(); this.dirty();
  }

  // ---------- selection ----------
  select(sel) {
    this.sel = sel || {};
    this.helpers.clear();
    for (const it of this.items.values()) for (const m of it.meshes) {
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
  setTool(tool) { this.tool = tool; if (tool !== "measure") this.clearMeasure(); this._applyTool(); }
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
    let down = null;
    el.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    el.addEventListener("pointerup", (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5 || this.tc.dragging) return;
      if (this.tool === "measure") return this._measureClick(e);
      const hit = this._pick(e);
      if (hit) {
        const o = hit.object.parent.userData.obj;
        const part = hit.object.userData.part;
        const sameObj = this.sel.objId === o.id;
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
    for (const it of this.items.values()) for (const m of it.meshes) { m.material.clippingPlanes = z != null ? [this.clipPlane] : null; m.material.needsUpdate = true; }
    this.dirty();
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
    const dist = r / Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)) * 1.05;
    this.controls.target.copy(c);
    this.camera.position.copy(c).add(dir.multiplyScalar(dist));
    this._orthoSpan = r * 2.3; this.ortho.zoom = 1; this.resize();
    this.controls.update(); this.dirty();
  }
  frameSelection() {
    const it = this.items.get(this.sel?.objId);
    if (it && it.group.children.length) this.frame(new THREE.Box3().setFromObject(it.group));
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
    this.renderer.render(this.scene, this.camera);
    this._drawGizmo();
    this.hooks.onRender?.();
  }
  snapshot(w = 480, h = 360) {
    this.render();
    return this.renderer.domElement.toDataURL("image/png");
  }
}
