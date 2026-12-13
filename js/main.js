// StackLite app shell: pages, menus, tools, outliner, properties, undo,
// autosave and the import / export flows. The name lives in APP_NAME only.
import * as P from "./clip.js?v=20261213f";
import { APP_NAME, PLATES, newProject, newObject, newLayer, newId, applyStackStyle, solveObject, partStats, worldBounds,
  slotsFor, serialize, deserialize, touch, snapper, swapPlan, isBands, movedPaths, massScale, isMesh } from "./model.js?v=20261213f";
import { readModel, selectFrom, selectColour, selectFacing, growSet, brushPick, attached, averageNormal, rotateGeo, subMesh,
  compactColours, settle, boxOf, pruneBlobs, liveArrays, weld } from "./mesh.js?v=20261213f";
import { FILAMENTS, nearestFilament, parsePalette, hexDelta, luminance } from "./colors.js?v=20261213f";
import { fileToImage, imageToLayers, svgToLayers } from "./trace.js?v=20261213f";
import { Viewport } from "./viewport.js?v=20261213f";
import { DESIGNS, GROUPS, designById, drawThumb, thinnestVerdict, BACK_DEFAULTS, loadBackFont, WEIGHT_MIN, WEIGHT_MAX, ZOOM_MIN, ZOOM_MAX, SHIFT_MAX } from "./backplate.js?v=20261213f";
import { exportAs, insideClaude } from "./exporters.js?v=20261213f";
import { PRESETS, presetOf, UNITS, GAME_PALETTE } from "./presets.js?v=20261213f";
import { STARTERS, STARTER_IDS, STARTER_CATS, starterGen, buildStarter } from "./starters.js?v=20261213f";
import * as projects from "./projects.js?v=20261213f";
import { FONTS, defaultText, loadFont, layoutText, readFontFile } from "./text.js?v=20261213f";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const r2 = (v) => Math.round(v * 100) / 100;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// ---------------- name ----------------
document.title = APP_NAME;
$$("[data-appname]").forEach((e) => (e.textContent = APP_NAME));
{
  const half = Math.ceil(APP_NAME.length / 2);
  const cut = /[a-z][A-Z]/.exec(APP_NAME); // StackLite -> Stack | Lite
  const a = cut ? APP_NAME.slice(0, cut.index + 1) : APP_NAME.slice(0, half);
  const b = cut ? APP_NAME.slice(cut.index + 1) : APP_NAME.slice(half);
  $$("[data-apptitle]").forEach((e) => (e.innerHTML = `${esc(a)}<span>${esc(b)}</span>`));
  $$("[data-typo-a]").forEach((e) => (e.textContent = a.toUpperCase()));
  $$("[data-typo-b]").forEach((e) => (e.textContent = b.toUpperCase()));
  const words = [APP_NAME.toUpperCase(), "250 × 250 MM", "LAYER 0.12", "BAMBU A1", "Z UP", "4+ COLOURS", "KNOCKOUT", "BASE 1.6", "NOZZLE 0.4", "3MF", "PLA"];
  const lines = Array.from({ length: 60 }, (_, i) => Array.from({ length: 14 }, (_, j) => words[(i * 3 + j) % words.length]).join("   ·   "));
  $$("[data-typo-word]").forEach((e) => (e.textContent = APP_NAME.toUpperCase()));
  $$("[data-typo-lines]").forEach((e) => (e.textContent = lines.join("\n")));
}

// ---------------- settings ----------------
const DEFAULTS = { plate: "a1", importWidth: 100, colors: "auto", maxColors: 4, stack: "bands", style: "stepped", autosave: true, base: true, preview: 250000, preset: null, units: "m" };
let settings = { ...DEFAULTS, ...store.get("stacklite.settings", {}) };
const saveSettings = () => store.set("stacklite.settings", settings);

// ---------------- state ----------------
let project = newProject();
project.mode = settings.preset || "logo";
applyModePlate();
let sel = { objId: null, layerId: null };
let ptab = "object";
let tool = "select";
let expanded = new Set();
// right-hand panel: which section shows and how much of the screen it takes (closed / dock / wide / full)
const PANEL_SECS = ["outliner", "props", "back"], PANEL_SIZES = ["closed", "dock", "wide", "full"];
const panel = { sec: "props", size: "dock", w: 0, h: 0, ...store.get("stacklite.panel", {}) };
if (!PANEL_SECS.includes(panel.sec) || panel.sec === "back") panel.sec = "props";
if (!PANEL_SIZES.includes(panel.size) || panel.size === "full") panel.size = "dock";
let panelLast = panel.size === "closed" ? "dock" : panel.size, savedCam = null, reframeTimer = 0;
const undoStack = [], redoStack = [];
const curObj = () => project.objects.find((o) => o.id === sel.objId) || null;
const curLayer = () => { const o = curObj(); return o ? o.layers.find((l) => l.id === sel.layerId) || null : null; };
const curGroup = () => { const o = curObj(); return isMesh(o) ? o.mesh.groups.find((g) => g.id === sel.layerId) || null : null; };
// More than one object at a time: msel holds the extra picks (Shift-click, or Add to selection on a
// touch screen); an object with a group id brings the rest of its group with it.
let msel = new Set(), pickAdd = false, keepMsel = false, lastPrimary = null, nudgeStep = null, nudgeTimer = null;
function selObjs() {
  const ids = new Set([sel.objId, ...msel].filter(Boolean));
  const gids = new Set(project.objects.filter((o) => ids.has(o.id) && o.group).map((o) => o.group));
  return project.objects.filter((o) => ids.has(o.id) || (o.group && gids.has(o.group)));
}
const multi = () => selObjs().length > 1;
/** The footprint of a list of objects on the plate. */
function selBounds(list) {
  let b = null;
  for (const o of list) {
    const wb = worldBounds(o, solveObject(o, project.print)); if (!wb) continue;
    b = b ? { x0: Math.min(b.x0, wb.x0), y0: Math.min(b.y0, wb.y0), x1: Math.max(b.x1, wb.x1), y1: Math.max(b.y1, wb.y1) } : { x0: wb.x0, y0: wb.y0, x1: wb.x1, y1: wb.y1 };
  }
  return b;
}
const NUDGE = { game: [[10, "1 cm"], [100, "10 cm"], [500, "50 cm"], [1000, "1 m"]], logo: [[0.5, "0.5 mm"], [1, "1 mm"], [5, "5 mm"], [10, "10 mm"]] };
const nudgeSteps = () => (isGame() ? NUDGE.game : NUDGE.logo);
const stepNow = () => (nudgeSteps().some(([v]) => v === nudgeStep) ? nudgeStep : isGame() ? 100 : 1);
function nudge(dx, dy, big = false) {
  const S = selObjs(); if (!S.length) return;
  const st = stepNow() * (big ? 10 : 1);
  for (const o of S) { o.x = r2(o.x + dx * st); o.y = r2(o.y + dy * st); }
  keepMsel = true; refresh(); liveTransformFields(curObj());
  clearTimeout(nudgeTimer); nudgeTimer = setTimeout(() => commit(S.length > 1 ? `Moved ${S.length} objects` : `Moved ${S[0].name}`), 350);
}

// ---------------- faces picked on a 3D model ----------------
let fsel = null; // {objId, set: Uint8Array over the model's triangles, n, v}
let fselV = 0;
const mopts = { mode: "piece", angle: 30, brush: 4, how: "replace" };
function faceSet(o) {
  if (!fsel || fsel.objId !== o.id || fsel.set.length !== o.mesh.tcol.length) fsel = { objId: o.id, set: new Uint8Array(o.mesh.tcol.length), n: 0, v: ++fselV };
  return fsel;
}
function setFaces(o, tris, how = "replace") {
  const f = faceSet(o);
  if (how === "replace") f.set.fill(0);
  const val = how === "remove" ? 0 : 1;
  for (const t of tris) f.set[t] = val;
  recountFaces();
}
function recountFaces() {
  if (!fsel) return;
  let n = 0; for (let i = 0; i < fsel.set.length; i++) n += fsel.set[i];
  fsel.n = n; fsel.v = ++fselV;
  view.setFaceSelection(fsel);
}
function clearFaces() { fsel = null; view.setFaceSelection(null); }
const facesOf = (o) => fsel && o && fsel.objId === o.id && fsel.set.length === o.mesh.tcol.length ? fsel : null;
function selectedTris(o) {
  const f = facesOf(o); if (!f || !f.n) return new Uint32Array(0);
  const out = new Uint32Array(f.n); let k = 0;
  for (let t = 0; t < f.set.length; t++) if (f.set[t]) out[k++] = t;
  return out;
}
const kTris = (n) => (n >= 1e6 ? `${r2(n / 1e6)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);

/** The workspace the open project uses (Logo design or Game design). */
function isGame() { return project.mode === "game"; }
function preset() { return presetOf(project); }
/** A fresh plate for the project's workspace: the chosen printer, or the game plane. */
function applyModePlate() {
  if (isGame()) Object.assign(project.plate, PRESETS.game.plate);
  else applyPlatePreset(settings.plate === "game" ? "a1" : settings.plate);
}
function applyPlatePreset(key) {
  const p = PLATES[key] || PLATES.a1;
  project.plate.preset = key;
  if (key !== "custom") Object.assign(project.plate, { w: p.w, d: p.d, h: p.h });
}

// ---------------- viewport ----------------
const view = new Viewport($("#view"), {
  onPick(hit) {
    if (hit && (hit.add || pickAdd) && sel.objId && hit.objId !== sel.objId) {
      // add to (or drop from) the selection
      const o = project.objects.find((x) => x.id === hit.objId);
      if (msel.has(hit.objId)) msel.delete(hit.objId);
      else if (selObjs().includes(o)) { toast("That one is in a group: Ungroup to pick it on its own"); return; }
      else msel.add(hit.objId);
      keepMsel = true; refresh({ props: true });
      status(`${selObjs().length} objects selected. Group keeps them together; the handles move them all.`);
      return;
    }
    if (!hit) { sel = { objId: null, layerId: null }; }
    else {
      sel = { objId: hit.objId, layerId: hit.layerId || null };
      expanded.add(hit.objId);
      if (hit.layerId) ptab = "layer"; else if (ptab === "layer") ptab = "object";
    }
    refresh({ props: true });
  },
  onMeshPick(h) {
    const o = project.objects.find((x) => x.id === h.objId); if (!isMesh(o)) return;
    const tris = mopts.mode === "face" ? [h.tri] : selectFrom(o.mesh, h.tri, mopts.mode === "brush" ? "piece" : mopts.mode, mopts.angle);
    const already = facesOf(o)?.set[h.tri];
    setFaces(o, tris, h.remove ? "remove" : h.add ? "add" : mopts.how);
    if (!h.add && !h.remove && already && fsel.n === tris.length && sel.layerId) sel.layerId = null;
    if (ptab !== "colors") ptab = "object";
    sel = { objId: o.id, layerId: null };
    refresh({ props: true });
    status(`${fsel.n.toLocaleString()} face${fsel.n === 1 ? "" : "s"} selected.${mopts.how === "replace" ? " Shift-click adds, Alt-click removes." : ""}`);
  },
  onBrush(b) {
    const o = project.objects.find((x) => x.id === b.objId); if (!isMesh(o)) return;
    const tris = brushPick(o, b.point, Math.max(0.2, mopts.brush) / (o.scale || 1));
    setFaces(o, tris, b.erase || mopts.how === "remove" ? "remove" : "add");
  },
  onBrushEnd() { if (fsel) { ptab = ptab === "colors" ? ptab : "object"; renderProps(); status(`${fsel.n.toLocaleString()} faces selected`); } },
  onTransforming(o) { liveTransformFields(o); hud(); },
  onTransformed() { commit(); checkPlate(); },
  onMeasure(m) {
    const el = $("#measure-label");
    if (!m) { el.hidden = true; return; }
    if (m.first) { status("Measure: click the second point"); el.hidden = true; return; }
    el.hidden = false;
    el.textContent = `${r2(m.d)} mm`;
    status(`Distance ${r2(m.d)} mm · ΔX ${r2(m.dx)} · ΔY ${r2(m.dy)} · ΔZ ${r2(m.dz)} mm`);
  },
  onRender() {
    const p = view.measureLabelPos(); const el = $("#measure-label");
    if (p && !el.hidden) { el.style.left = p.x + "px"; el.style.top = p.y + "px"; }
  },
  onView() {},
});
view.setPlate(project.plate);
view.previewMax = settings.preview || 0;
view.frame();

// ---------------- history and saving ----------------
let saveTimer = null;
function snapshot() { return serialize(project); }
let commits = 0;
function commit(label) {
  undoStack.push(snapshot());
  if (++commits % 25 === 0) pruneBlobs([...undoStack, ...redoStack], liveArrays(project));
  if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
  scheduleSave();
  if (label) status(label);
}
function restore(str) {
  const keep = sel;
  project = deserialize(str);
  if (!curObj()) sel = { objId: null, layerId: null };
  else sel = keep;
  if (fsel && !facesOf(project.objects.find((o) => o.id === fsel.objId && isMesh(o)))) clearFaces();
  view.setPlate(project.plate);
  applyMode();
  refresh({ props: true });
}
function undo() {
  if (undoStack.length < 2) return toast("Nothing to undo");
  redoStack.push(undoStack.pop());
  restore(undoStack[undoStack.length - 1]);
  scheduleSave(); status("Undo");
}
function redo() {
  if (!redoStack.length) return toast("Nothing to redo");
  const s = redoStack.pop(); undoStack.push(s); restore(s); scheduleSave(); status("Redo");
}
// Every project is kept in this browser (projects.js) as you work: the first
// change makes its card, later ones update it. pid is the open project's card.
let pid = null, savedAt = 0, saving = null, againAfter = false, saveWarned = false, lastThumb = 0, edits = 0;
function scheduleSave() {
  edits++;
  projChip();
  if (!settings.autosave) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow({ quiet: true }), project.objects.some(isMesh) ? 2500 : 900);
}
function projectInfo() {
  const { slots } = slotsFor(project);
  return { objects: project.objects.length, colours: slots.length, hexes: slots.slice(0, 8).map((x) => x.hex), models: project.objects.filter(isMesh).length };
}
/** Write the open project to its card now. freshThumb redraws the picture. */
function saveNow({ quiet = false, freshThumb = false } = {}) {
  clearTimeout(saveTimer);
  if (!project.objects.length && !pid) { if (!quiet) toast("Nothing on the plate to save yet"); return Promise.resolve(false); }
  if (!projects.available()) { if (!quiet) toast("This browser can't keep projects. Use File › Download project file."); return Promise.resolve(false); }
  if (saving) { againAfter = true; return saving; }
  const at = edits;
  saving = (async () => {
    try {
      pid ||= projects.newPid();
      if (project.name === "Untitled" && project.objects[0]) project.name = project.objects[0].name;
      const data = serialize(project, true);
      let thumb;
      if (freshThumb || !lastThumb || Date.now() - lastThumb > 8000) { thumb = await view.thumb().catch(() => null); lastThumb = Date.now(); }
      await projects.save(pid, { name: project.name, data, thumb, info: projectInfo() });
      savedAt = Date.now(); saveWarned = false; store.set("stacklite.last", pid);
      if (edits === at) edits = 0;
      if (!quiet) toast(`Saved “${project.name}” to Projects`);
      return true;
    } catch (err) {
      console.error(err);
      if (!quiet || !saveWarned) {
        saveWarned = true;
        toast(`Couldn't save to this browser (${err?.name === "QuotaExceededError" ? "it's out of room" : err?.message || err}). Use File › Download project file.`, 6000);
      }
      return false;
    } finally {
      saving = null;
      projChip();
      if (againAfter) { againAfter = false; if (edits) saveNow({ quiet: true }); }
    }
  })();
  return saving;
}
/** The project chip in the status bar: its name and whether it's saved. */
function projChip() {
  const el = $("#status-proj"); if (!el) return;
  const state = !pid && !project.objects.length ? "" : !settings.autosave && edits ? " · not saved" : edits || saving ? " · saving…" : savedAt ? " · saved" : "";
  el.innerHTML = `<b>${esc(project.name)}</b><span class="hide-narrow">${state}</span>`;
}
/** Before leaving the open project: save it (asking first when autosave is off). */
async function settleOpen() {
  if (!edits || !project.objects.length) return;
  if (settings.autosave || confirm(`Save the changes to “${project.name}” before you go?`)) await saveNow({ quiet: true, freshThumb: true });
}
/** Put a project on the plate as the open one (from its card or a file). */
function openProjectData(text, id, name) {
  const p = deserialize(text);
  if (name) p.name = name;
  project = p; pid = id; edits = 0; savedAt = id ? Date.now() : 0; lastThumb = id ? Date.now() : 0;
  undoStack.length = 0; redoStack.length = 0; commits = 0;
  undoStack.push(snapshot());
  if (!id) scheduleSave(); else { edits = 0; projChip(); }
  sel = { objId: project.objects[0]?.id || null, layerId: null }; expanded = new Set(project.objects.map((o) => o.id));
  clearFaces();
  view.setPlate(project.plate); applyMode(); refresh({ props: true }); showPage(null); view.frame();
  if (id) store.set("stacklite.last", id);
}
async function openProject(id) {
  try {
    await settleOpen();
    busy("Opening the project…");
    const [m, text] = await Promise.all([projects.meta(id), projects.load(id)]);
    if (text == null) throw new Error("it isn't in this browser any more");
    openProjectData(text, id, m?.name);
    status(`Opened ${project.name}`);
  } catch (err) { console.error(err); toast("Couldn't open that project: " + (err.message || err), 5000); }
  finally { busy(null); }
}
/** Leave the open project for a fresh one: save it first, then start clean. */
async function freshProject(mode = settings.preset || project.mode || "logo") {
  await settleOpen();
  project = newProject(); project.mode = PRESETS[mode] ? mode : "logo"; applyModePlate(); pid = null; edits = 0; savedAt = 0; lastThumb = 0;
  sel = { objId: null, layerId: null }; clearFaces();
  undoStack.length = 0; redoStack.length = 0; undoStack.push(snapshot());
  view.setPlate(project.plate); applyMode(); refresh({ props: true }); view.frame(); projChip();
}
// Before this, StackLite kept only the last project, in localStorage: give it a card.
async function migrateOldAutosave() {
  const a = store.get("stacklite.autosave", null);
  if (!a || !projects.available()) return;
  try {
    const id = projects.newPid();
    await projects.save(id, { name: a.name || "Untitled", data: a.data, thumb: null, info: { objects: JSON.parse(a.data).objects?.length || 0 } });
    store.del("stacklite.autosave");
  } catch (err) { console.warn("old autosave not moved", err); }
}

// ---------------- refresh ----------------
function refresh({ props = false } = {}) {
  if (fsel && !facesOf(project.objects.find((o) => o.id === fsel.objId && isMesh(o)))) fsel = null;
  view.faceSel = fsel;
  // a new pick made anywhere else starts a fresh selection
  if (sel.objId !== lastPrimary && !keepMsel) msel.clear();
  keepMsel = false; lastPrimary = sel.objId;
  if (!sel.objId) msel.clear();
  for (const id of [...msel]) if (id === sel.objId || !project.objects.some((o) => o.id === id)) msel.delete(id);
  view.others = sel.objId ? selObjs().filter((o) => o.id !== sel.objId).map((o) => o.id) : [];
  view.sync(project, sel);
  outliner();
  if (props) renderProps();
  hud();
  checkPlate();
  stats();
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === (ptab === "layer" ? "object" : ptab)));
  $$("#ptabs button").forEach((b) => b.classList.toggle("on", b.dataset.ptab === ptab));
  syncRail();
}
function hud() {
  const pl = project.plate;
  const preset = PLATES[pl.preset];
  const mmText = (v) => (v >= 1000 ? `${r2(v / 1000)} m` : `${r2(v)} mm`);
  let s = isGame() ? `<b>Game plane</b><br>${mmText(pl.w)} × ${mmText(pl.d)} · up to ${mmText(pl.h)}` : `<b>${esc(preset && pl.preset !== "custom" ? preset.label : "Custom plate")}</b><br>${pl.w} × ${pl.d} mm · Z ${pl.h} mm`;
  const o = curObj();
  if (o) {
    const wb = worldBounds(o, solveObject(o, project.print));
    if (wb) s += isGame() ? `<br><b>${esc(o.name)}</b> ${mmText(wb.x1 - wb.x0)} × ${mmText(wb.y1 - wb.y0)} × ${mmText(wb.z1)}` : `<br><b>${esc(o.name)}</b> ${r2(wb.x1 - wb.x0)} × ${r2(wb.y1 - wb.y0)} × ${r2(wb.z1)} mm`;
    if (isMesh(o)) { const pv = view.previewInfo(o.id); s += `<br>${kTris(o.mesh.tcol.length)} triangles${pv ? ` · preview ${kTris(pv.shown)}` : ""}${facesOf(o)?.n ? ` · <b>${facesOf(o).n.toLocaleString()}</b> picked` : ""}`; }
    const l = curLayer();
    if (l) s += `<br>Layer <b>${esc(l.name)}</b>`;
  }
  $("#hud-tl").innerHTML = s;
}
let plateBad = false;
function checkPlate() {
  const { w, d, h } = project.plate;
  const bad = [];
  for (const o of project.objects) {
    if (!o.visible) continue;
    const wb = worldBounds(o, solveObject(o, project.print));
    if (!wb) continue;
    if (wb.x0 < -0.01 || wb.y0 < -0.01 || wb.x1 > w + 0.01 || wb.y1 > d + 0.01 || wb.z1 > h || wb.zmin < -0.01) bad.push(o.name);
  }
  plateBad = bad.length > 0;
  view.setPlateWarning(plateBad);
  if (plateBad) status(isGame() ? `Off the plane: ${bad.join(", ")}. Move it, or make the plane bigger in Print › Plane size.` : `Off the plate: ${bad.join(", ")}. Move or scale it inside the ${w} × ${d} mm area.`, "bad");
}
function stats() {
  const { slots } = slotsFor(project);
  let g = 0;
  for (const o of project.objects) if (o.visible) for (const p of solveObject(o, project.print).parts) g += partStats(p, project.print).grams * massScale(o);
  const sw = project.objects.length ? swapPlan(project).swaps : 0;
  $("#status-stats").innerHTML = project.objects.length && isGame() ? `<b>${slots.length}</b> colour${slots.length === 1 ? "" : "s"} · <b>${sw.toLocaleString()}</b> swap${sw === 1 ? "" : "s"} if printed` : project.objects.length ? `<b>${slots.length}</b> colour${slots.length === 1 ? "" : "s"} · <b>${sw}</b> swap${sw === 1 ? "" : "s"} · ≈<b>${g >= 1000 ? (g / 1000).toFixed(g >= 1e5 ? 0 : 1) : g.toFixed(1)}</b> ${g >= 1000 ? "kg" : "g"}` : "";
}
function status(msg, cls) { const el = $("#status-msg"); el.textContent = msg; el.className = "msg " + (cls || ""); }
let toastTimer;
function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms); }
function busy(msg) { $("#busy").hidden = !msg; if (msg) $("#busy-msg").textContent = msg; }

// ---------------- outliner ----------------
function outliner() {
  const el = $("#outliner");
  if (!project.objects.length) { el.innerHTML = `<div class="ol-empty">Nothing on the plate yet.<br>Import a logo (Ctrl O), drop a file here, or add a shape.</div>`; return; }
  const rows = [], gnum = new Map();
  for (const o of project.objects) {
    const open = expanded.has(o.id);
    const isSel = sel.objId === o.id && !sel.layerId, also = !isSel && view.others.includes(o.id);
    const gi = o.group ? gnum.get(o.group) || gnum.set(o.group, gnum.size + 1).get(o.group) : 0;
    rows.push(`<div class="ol-row obj${isSel ? " sel" : also ? " sel2" : ""}" data-obj="${o.id}"><span class="tw" data-act="twisty">${open ? "▾" : "▸"}</span><span class="nm">${esc(o.name)}</span>${gi ? `<span class="gtag" title="Group ${gi}: picks and moves together">G${gi}</span>` : ""}<span class="meta">${isMesh(o) ? kTris(o.mesh.tcol.length) + " ▲" : o.layers.length}</span><button class="eye${o.visible ? "" : " off"}" data-act="eye" title="Show or hide">◉</button></div>`);
    if (!open) continue;
    if (isMesh(o)) {
      for (const g of o.mesh.groups.slice().reverse()) rows.push(`<div class="ol-row layer${sel.layerId === g.id ? " sel" : ""}" data-obj="${o.id}" data-layer="${g.id}"><span class="sw" style="background:transparent;border:1px dashed #a9a99a"></span><span class="nm">${esc(g.name)}</span><span class="meta">${kTris(g.tris.length)}</span><button class="eye${g.visible !== false ? "" : " off"}" data-act="eye" title="Show or hide">◉</button></div>`);
      const area = solveObject(o, project.print).mesh.area;
      o.mesh.colors.forEach((hex, i) => { if (area[i] > 0) rows.push(`<div class="ol-row layer" data-obj="${o.id}" data-mcol="${i}" title="Select every face of this colour"><span class="sw" style="background:${esc(hex)}"></span><span class="nm">${esc(nearestFilament(hex).name)}</span><span class="meta">${esc(hex)}</span><span class="eye"></span></div>`); });
      continue;
    }
    const solved = solveObject(o, project.print);
    for (let i = o.layers.length - 1; i >= 0; i--) {
      const l = o.layers[i];
      const part = solved.parts.find((p) => p.layerId === l.id);
      const meta = part ? `${r2(part.z0)}–${r2(part.z0 + part.h)}` : l.visible ? "hidden" : "off";
      rows.push(`<div class="ol-row layer${sel.layerId === l.id ? " sel" : ""}" data-obj="${o.id}" data-layer="${l.id}"><span class="sw" style="background:${esc(l.color)}"></span><span class="nm">${esc(l.name)}</span><span class="meta">${meta}</span><button class="eye${l.visible ? "" : " off"}" data-act="eye" title="Show or hide">◉</button></div>`);
    }
    if (o.base.on) rows.push(`<div class="ol-row layer" data-obj="${o.id}" data-base="1"><span class="sw" style="background:${esc(o.base.color)}"></span><span class="nm">Base · ${esc(o.base.shape)}</span><span class="meta">0–${r2(snapper(project.print)(o.base.height))}</span><span class="eye"></span></div>`);
    if (o.base.on && o.back?.on) rows.push(`<div class="ol-row layer" data-obj="${o.id}" data-back="1"><span class="sw" style="background:${esc(o.back.color)}"></span><span class="nm">Back · ${esc(designById(o.back.design)?.name || "design")}</span><span class="meta">underside</span><span class="eye"></span></div>`);
  }
  el.innerHTML = rows.join("");
}
$("#outliner").addEventListener("click", (e) => {
  const row = e.target.closest(".ol-row"); if (!row) return;
  const o = project.objects.find((x) => x.id === row.dataset.obj); if (!o) return;
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "twisty") { expanded.has(o.id) ? expanded.delete(o.id) : expanded.add(o.id); outliner(); return; }
  if (act === "eye") {
    const g = row.dataset.layer && isMesh(o) && o.mesh.groups.find((x) => x.id === row.dataset.layer);
    if (g) { g.visible = g.visible === false; commit(); refresh({ props: true }); return; }
    const l = row.dataset.layer && o.layers.find((x) => x.id === row.dataset.layer);
    if (l) l.visible = !l.visible; else o.visible = !o.visible;
    commit(); refresh({ props: true }); return;
  }
  if (row.dataset.mcol != null) {
    sel = { objId: o.id, layerId: null }; ptab = "object";
    setFaces(o, selectColour(o.mesh, +row.dataset.mcol));
    expanded.add(o.id); refresh({ props: true }); mobileSheet("props"); return;
  }
  if (!row.dataset.layer && sel.objId && sel.objId !== o.id && (e.shiftKey || e.ctrlKey || e.metaKey || pickAdd)) {
    if (msel.has(o.id)) msel.delete(o.id); else if (!selObjs().includes(o)) msel.add(o.id);
    keepMsel = true; refresh({ props: true }); return;
  }
  if (sel.objId !== o.id) clearFaces();
  sel = { objId: o.id, layerId: row.dataset.layer || null };
  if (row.dataset.layer) ptab = "layer"; else ptab = ptab === "layer" ? "object" : ptab;
  const g = curGroup(); if (g) setFaces(o, g.tris);
  if (row.dataset.back) { sel = { objId: o.id, layerId: null }; refresh({ props: true }); openBackPage(); return; }
  if (row.dataset.base) { ptab = "object"; setTimeout(() => $("#sect-base")?.scrollIntoView({ block: "start" }), 0); }
  expanded.add(o.id);
  refresh({ props: true });
  mobileSheet("props");
});

// ---------------- properties ----------------
const num = (bind, v, { step = 0.1, min = "", max = "", unit = "mm" } = {}) =>
  `<input class="num" type="number" inputmode="decimal" data-bind="${bind}" value="${esc(v)}" step="${step}" min="${min}" max="${max}">${unit ? `<span class="unit">${unit}</span>` : ""}`;
const row = (label, ctl, title = "") => `<div class="row"${title ? ` title="${esc(title)}"` : ""}><label>${label}</label><div class="ctl">${ctl}</div></div>`;
const sect = (head, body, id = "") => `<div class="sect"${id ? ` id="${id}"` : ""}><h4>${head}</h4>${body}</div>`;
const seg = (bind, val, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-seg="${bind}" data-val="${esc(v)}" class="${String(val) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;
const chk = (bind, on, label) => `<label class="chk"><input type="checkbox" data-bind="${bind}" ${on ? "checked" : ""}> ${label}</label>`;
const swatches = (bind) => `<div class="swatches">${FILAMENTS.map((f) => `<button title="${esc(f.name)}" data-swatch="${bind}" data-hex="${f.hex}" style="background:${f.hex}"></button>`).join("")}</div>`;
const colourCtl = (bind, hex) => {
  const f = nearestFilament(hex);
  return `<input type="color" data-bind="${bind}" value="${esc(hex.toLowerCase())}"><input class="txt" data-bind="${bind}" data-hex="1" value="${esc(hex)}" style="width:86px"><span class="unit" title="Closest Bambu PLA Basic colour">${esc(f.name)}${f.delta > 6 ? " ≈" : ""}</span>`;
};

function renderProps() {
  const el = $("#props");
  const o = curObj();
  const scrollTop = el.scrollTop;
  let html = "";
  if (isMesh(o) && (ptab === "object" || ptab === "layer")) html = curGroup() && ptab === "layer" ? partProps(o, curGroup()) : modelProps(o);
  else if (ptab === "object") html = o ? objectProps(o) : noSel();
  else if (ptab === "layer") html = curLayer() ? layerProps(o, curLayer()) : o ? `<div class="sect"><p class="note">Pick a layer in the outliner, or click the object again in the view to pick the layer under the pointer.</p></div>${layerList(o)}` : noSel();
  else if (ptab === "colors") html = colorProps(o);
  else if (ptab === "print") html = printProps();
  else if (ptab === "back") html = backProps(o);
  if (o && (ptab === "object" || ptab === "layer") && multi()) html = selectSection() + html;
  el.innerHTML = html;
  el.scrollTop = scrollTop;
  if (ptab === "back") paintBack(o);
}
const noSel = () => sect("NOTHING SELECTED", `<p class="note">Import a logo or icon (PNG, JPG, WebP or SVG) and it is split by colour into layers you can lift, shape and print. Import a 3D model (3MF, STL or OBJ) and it keeps every triangle, with its colours, to pick apart and repaint. Or add a shape from the Add menu.</p><div class="btns"><button class="btn primary" data-act="open">Import a file</button><button class="btn" data-act="sample">Sample logo</button></div>`);

function objectProps(o) {
  const solved = solveObject(o, project.print);
  const wb = worldBounds(o, solved);
  const b = o.base;
  const sizeW = solved.bounds ? r2(solved.bounds.w * o.scale) : 0, sizeH = solved.bounds ? r2(solved.bounds.h * o.scale) : 0;
  return sect("OBJECT", row("Name", `<input class="txt" data-bind="obj.name" value="${esc(o.name)}">`) +
      row("Position X", num("obj.x", r2(o.x))) + row("Position Y", num("obj.y", r2(o.y))) +
      row("Rotation", num("obj.rot", r2(o.rot), { step: 5, unit: "°" })) +
      row("Width", num("size.w", sizeW, { step: 1, min: 1 }), "Width of the colour layers; the height follows") +
      row("Height", num("size.h", sizeH, { step: 1, min: 1 })) +
      row("Scale", num("obj.scalePct", r2(o.scale * 100), { step: 5, min: 1, unit: "%" })) +
      row("", chk("obj.mirror", o.mirror, "Mirror left to right")) +
      (wb ? `<p class="note">Footprint ${r2(wb.x1 - wb.x0)} × ${r2(wb.y1 - wb.y0)} mm, ${r2(wb.z1)} mm tall.</p>` : "") +
      `<div class="btns"><button class="btn" data-act="center">Centre</button><button class="btn" data-act="fit">Fit to plate</button><button class="btn" data-act="duplicate">Duplicate</button><button class="btn danger" data-act="delete-obj">Delete</button></div>`) +
    (multi() ? "" : selectSection()) + arraySection(o) +
    sect("STACK", row("Stacking", seg("obj.stackMode", o.stackMode || "inlay", [["bands", "Bands"], ["inlay", "Inlay"]]), "Bands: each colour sits on top of the one below, so the printer only swaps filament between bands. Inlay: every colour runs up from the base, which swaps on every layer") +
      (isBands(o) ? row("", chk("obj.outerWalls", !!o.outerWalls, "Colour the outer walls"), "Each colour also runs down its own outside edge, so the sides show the right colour. Costs extra swaps on the layers under it") +
        (o.outerWalls ? row("Wall width", num("obj.wallW", o.wallW || 0.8, { step: 0.4, min: 0.4 })) : "") : "") +
      row("Heights", seg("stack", o.stackStyle || "", isBands(o) ? [["thin", "Thin"], ["stepped", "Stepped"], ["tall", "Tall"]] : [["flat", "Flat"], ["stepped", "Stepped"], ["tall", "Tall"]]), isBands(o) ? "Band thickness: thin 0.24 mm, stepped 0.4 mm, tall 0.8 mm per colour" : "Starting heights for every layer") +
      (isBands(o) ? "" : row("", chk("obj.knockout", o.knockout, "Upper colours cut through lower ones"), "Each spot gets one colour, so layers never print inside each other") +
      row("Overlap", num("obj.gap", o.gap, { step: 0.05, min: 0, max: 1 }), "Lower layers reach this far under the ones above, so no gaps show between colours")) +
      (() => {
        const one = { ...project, objects: [o] };
        const plan = swapPlan(one);
        const other = swapPlan(one, { mode: isBands(o) ? "inlay" : "bands" });
        return `<p class="note">${o.layers.length} layer${o.layers.length === 1 ? "" : "s"}, ${plan.colours} colour${plan.colours === 1 ? "" : "s"}, about <b>${plan.swaps}</b> filament swap${plan.swaps === 1 ? "" : "s"} over ${plan.layers} print layers.${isBands(o) ? ` As an inlay it would be about ${other.swaps}.` : ` In bands it would be about ${other.swaps}.`}</p>` +
          (isBands(o) ? "" : other.swaps < plan.swaps ? `<div class="btns"><button class="btn" data-act="use-bands">Use bands (${other.swaps} swaps)</button></div>` : "");
      })()) +
    sect("BASE PLATE", row("", chk("obj.base.on", b.on, "Print a base under the layers")) +
      (b.on ? row("Shape", `<select data-bind="obj.base.shape">${[["silhouette", "Follow the outline"], ["rect", "Rectangle"], ["square", "Square"], ["rounded", "Rounded rectangle"], ["circle", "Circle"], ["hexagon", "Hexagon"]].map(([v, l]) => `<option value="${v}" ${b.shape === v ? "selected" : ""}>${l}</option>`).join("")}</select>`) +
        row("Margin", num("obj.base.margin", b.margin, { step: 0.5, min: 0 })) +
        row("Thickness", num("obj.base.height", b.height, { step: 0.2, min: 0.2 })) +
        (b.shape === "rounded" ? row("Corner", num("obj.base.radius", b.radius, { step: 1, min: 0 })) : "") +
        row("Colour", colourCtl("obj.base.color", b.color)) + swatches("obj.base.color") +
        row("", chk("obj.base.loop", b.loop, "Keychain loop")) +
        (b.loop ? row("Hole", num("obj.base.loopD", b.loopD, { step: 0.5, min: 2 })) : "") +
        `<div class="btns"><button class="btn" data-act="back-page">${o.back?.on ? "Back plate: " + esc(designById(o.back.design)?.name || "on") : "Add a back plate design"}</button></div>` : ""), "sect-base") +
    layerList(o);
}
function layerList(o) {
  const items = o.layers.map((l, i) => ({ l, i })).reverse().map(({ l }) => `<div class="ol-row layer${sel.layerId === l.id ? " sel" : ""}" data-pick-layer="${l.id}" style="padding-left:8px"><span class="sw" style="background:${esc(l.color)}"></span><span class="nm">${esc(l.name)}</span><span class="meta">${r2(l.h)} mm</span></div>`).join("");
  return sect("LAYERS (TOP FIRST)", items || `<p class="note">No layers.</p>`);
}

function layerProps(o, l) {
  const idx = o.layers.indexOf(l);
  const part = solveObject(o, project.print).parts.find((p) => p.layerId === l.id);
  const st = part ? partStats(part, project.print) : null;
  const f = nearestFilament(l.color);
  return (l.text ? textProps(o, l) : "") + sect("LAYER", row("Name", `<input class="txt" data-bind="layer.name" value="${esc(l.name)}">`) +
      row("Colour", colourCtl("layer.color", l.color)) + swatches("layer.color") +
      `<div class="btns"><button class="btn" data-act="snap-layer" title="Use the closest Bambu PLA Basic colour">Snap to ${esc(f.name)}</button></div>` +
      row("", chk("layer.visible", l.visible, "Visible and printed"))) +
    sect("SHAPE", row("Height", num("layer.h", l.h, { step: project.print.layer, min: 0.05 }), "How far this colour stands up") +
      row("Lift", num("layer.z", l.z, { step: project.print.layer, min: 0 }), "Start this colour higher (on top of the base)") +
      row("Grow", num("layer.grow", l.grow, { step: 0.1 }), "Make the outline fatter (+) or thinner (−)") +
      row("Outline only", num("layer.outline", l.outline, { step: 0.2, min: 0 }), "Above 0: keep only a ring this wide around the shape") +
      row("Top edge", seg("layer.edge", l.edge, [["none", "Square"], ["chamfer", "Chamfer"], ["round", "Round"]])) +
      (l.edge !== "none" ? row("Edge size", num("layer.edgeSize", l.edgeSize, { step: 0.1, min: 0.1 })) : "") +
      (part ? `<p class="note">Prints from ${r2(part.z0)} to ${r2(part.z0 + part.h)} mm${st ? ` · ${r2(st.area)} mm² · ≈${st.grams.toFixed(1)} g` : ""}.</p>` : `<p class="note warn">Nothing of this layer is left to print: it is hidden, empty, or fully covered by the layers above.</p>`) +
      (st && st.thinPct > 8 ? `<p class="note warn">${Math.round(st.thinPct)}% of this colour is thinner than the ${project.print.nozzle} mm nozzle and may not print. Try Grow +0.2.</p>` : "")) +
    sect("ORDER AND TOOLS", `<p class="note">Layer ${idx + 1} of ${o.layers.length} from the bottom.</p><div class="btns">
      <button class="btn" data-act="layer-up" ${idx >= o.layers.length - 1 ? "disabled" : ""}>Move up</button>
      <button class="btn" data-act="layer-down" ${idx <= 0 ? "disabled" : ""}>Move down</button>
      <button class="btn" data-act="layer-merge" ${idx <= 0 ? "disabled" : ""} title="Join this colour into the layer below">Merge down</button>
      <button class="btn" data-act="layer-dup">Duplicate</button>
      <button class="btn" data-act="layer-outline" title="Add a new ring layer around this one">Add outline layer</button>
      <button class="btn danger" data-act="layer-del">Delete</button></div>`) +
    pieceProps(o, l) +
    layerList(o);
}

function pieceProps(o, l) {
  const n = P.shapes(l.paths).length;
  const moved = (+l.dx || 0) || (+l.dy || 0) || (+l.rot || 0) || (l.scale && l.scale !== 1);
  return sect("MOVE THIS PIECE", row("Shift X", num("layer.dx", r2(l.dx || 0), { step: 0.5 })) + row("Shift Y", num("layer.dy", r2(l.dy || 0), { step: 0.5 })) +
    row("Turn", num("layer.rot", r2(l.rot || 0), { step: 5, unit: "°" })) + row("Size", num("layer.scalePct", r2((l.scale || 1) * 100), { step: 5, min: 5, unit: "%" })) +
    `<p class="note">${n > 1 ? `This colour is ${n} separate pieces. Split it to pick, move, recolour or delete each piece on its own.` : "One piece."}</p>` +
    `<div class="btns">${n > 1 ? `<button class="btn primary" data-act="layer-split">Split into ${n} pieces</button>` : ""}${moved ? `<button class="btn" data-act="layer-move-reset">Reset move</button>` : ""}<button class="btn" data-act="layer-join" title="Join neighbouring pieces of this colour back into one layer">Join pieces</button></div>`);
}

// ---------------- 3D model panels ----------------
function modelProps(o) {
  const solved = solveObject(o, project.print);
  const wb = worldBounds(o, solved), b = solved.bounds, m = o.mesh;
  const f = facesOf(o), n = f ? f.n : 0;
  const pv = view.previewInfo(o.id);
  const deleted = m.tdel ? m.tdel.reduce((a, v) => a + v, 0) : 0;
  const one = { ...project, objects: [o] };
  const plan = swapPlan(one);
  const palette = [...new Set(m.colors.map((c) => c.toUpperCase()))];
  let html = sect("MODEL", row("Name", `<input class="txt" data-bind="obj.name" value="${esc(o.name)}">`) +
      row("Position X", num("obj.x", r2(o.x))) + row("Position Y", num("obj.y", r2(o.y))) +
      row("Rotation", num("obj.rot", r2(o.rot), { step: 5, unit: "°" })) +
      row("Width", num("size.w", r2(b.w * o.scale), { step: 1, min: 0.1 })) +
      row("Depth", num("size.h", r2(b.h * o.scale), { step: 1, min: 0.1 })) +
      row("Height", num("size.d", r2(b.d * o.scale), { step: 1, min: 0.1 }), "Sizes change together, so the model keeps its shape") +
      row("Scale", num("obj.scalePct", r2(o.scale * 100), { step: 5, min: 1, unit: "%" })) +
      row("", chk("obj.mirror", o.mirror, "Mirror left to right")) +
      `<p class="note">${m.tcol.length.toLocaleString()} triangles${m.info?.format ? ` from ${esc(m.info.format)}` : ""}, ${palette.length} colour${palette.length === 1 ? "" : "s"}, about <b>${plan.swaps}</b> filament swap${plan.swaps === 1 ? "" : "s"}.` +
      (pv ? ` The view shows a lighter copy (${kTris(pv.shown)} triangles); export keeps all ${kTris(pv.full)}.` : " Export keeps every triangle.") + `</p>` +
      (wb && wb.zmin < -0.01 ? `<p class="note bad">A moved part goes ${r2(-wb.zmin)} mm below the plate.</p>` : "") +
      `<div class="btns"><button class="btn" data-act="center">Centre</button><button class="btn" data-act="fit">Fit to plate</button><button class="btn" data-act="duplicate">Duplicate</button><button class="btn danger" data-act="delete-obj">Delete</button></div>`) +
    (multi() ? "" : selectSection()) + (o.gen ? shapeSection(o) : "") + arraySection(o) +
    sect("LAY IT ON THE PLATE", `<div class="btns"><button class="btn" data-act="model-turn-x">Tip forward 90°</button><button class="btn" data-act="model-turn-y">Roll sideways 90°</button>${n ? `<button class="btn primary" data-act="faces-floor" title="Turn the model so the picked faces sit flat on the plate">Picked faces down</button>` : ""}</div><p class="note">Pick a flat face and press “Picked faces down” to stand the model on it.</p>`) +
    sect("PICK FACES", row("Click picks", seg("mopt.mode", mopts.mode, [["piece", "Piece"], ["smooth", "Smooth area"], ["colour", "Colour"], ["face", "One face"], ["brush", "Brush"]])) +
      row("Each click", seg("mopt.how", mopts.how, [["replace", "New pick"], ["add", "Adds"], ["remove", "Takes away"]]), "Shift and Alt do the same with a mouse") +
      (mopts.mode === "smooth" ? row("Edge angle", `<input type="range" data-bind="mopt.angle" min="5" max="80" step="5" value="${mopts.angle}"><span class="unit">${mopts.angle}°</span>`, "A smooth area stops where the surface bends more than this") : "") +
      (mopts.mode === "brush" ? row("Brush size", `<input type="range" data-bind="mopt.brush" min="0.5" max="30" step="0.5" value="${mopts.brush}"><span class="unit">${mopts.brush} mm</span>`) : "") +
      `<p class="note">${{ piece: "Click a part of the model to pick everything joined to it.", smooth: "Click to pick the surface around that point, up to sharp edges.", colour: "Click to pick the joined area of that colour.", face: "Click to pick single triangles.", brush: "Drag over the model to paint a selection. Alt-drag rubs it out. Right-drag pans." }[mopts.mode]} Shift adds, Alt removes; on a touchscreen use “Each click”.</p>` +
      `<div class="btns"><button class="btn" data-act="faces-up" title="Faces that point up, like tops and lettering">Tops</button><button class="btn" data-act="faces-grow">Grow</button><button class="btn" data-act="faces-invert">Invert</button><button class="btn" data-act="faces-all">All</button>${n ? `<button class="btn" data-act="faces-none">Clear</button>` : ""}</div>`);
  if (n) {
    const own = m.colors.map((hex, i) => [hex, i]).filter(([hex], i, a) => a.findIndex(([h]) => h.toUpperCase() === hex.toUpperCase()) === i);
    html += sect(`PICKED · ${n.toLocaleString()} FACE${n === 1 ? "" : "S"}`,
      row("Paint", `<input type="color" data-paint-pick="1" value="#ffffff">`, "Any colour") +
      `<div class="swatches">${own.map(([hex]) => `<button title="${esc(nearestFilament(hex).name)} (on this model)" data-paint="${esc(hex)}" style="background:${esc(hex)};outline:2px solid #f6c99a55"></button>`).join("")}${(isGame() ? GAME_PALETTE.map((h) => ({ hex: h, name: h })) : FILAMENTS).map((x) => `<button title="${esc(x.name)}" data-paint="${x.hex}" style="background:${x.hex}"></button>`).join("")}</div>` +
      `<div class="btns"><button class="btn primary" data-act="faces-group" title="Make these faces a part you can move, turn and resize">Make a part</button><button class="btn" data-act="faces-split" title="Take these faces out as their own object on the plate">Split off</button><button class="btn danger" data-act="faces-delete">Delete faces</button></div>`);
  }
  html += sect("PARTS", (m.groups.length ? m.groups.slice().reverse().map((g) => `<div class="ol-row layer${sel.layerId === g.id ? " sel" : ""}" data-pick-group="${g.id}" style="padding-left:8px"><span class="sw" style="background:transparent;border:1px dashed #a9a99a"></span><span class="nm">${esc(g.name)}</span><span class="meta">${kTris(g.tris.length)}</span></div>`).join("") : `<p class="note">No parts yet. Pick faces, then “Make a part” to move, turn or resize them on their own, like the pieces of a logo.</p>`) +
    (deleted ? `<p class="note">${deleted.toLocaleString()} faces deleted.</p><div class="btns"><button class="btn" data-act="faces-restore">Bring deleted faces back</button></div>` : ""));
  return html;
}

function partProps(o, g) {
  const moved = (+g.dx || 0) || (+g.dy || 0) || (+g.dz || 0) || (+g.rot || 0) || (g.scale && +g.scale !== 1);
  const joined = attached(o.mesh, g.tris);
  return sect("PART", row("Name", `<input class="txt" data-bind="group.name" value="${esc(g.name)}">`) +
      row("", chk("group.visible", g.visible !== false, "Visible and printed")) +
      `<p class="note">${g.tris.length.toLocaleString()} faces.</p>`) +
    sect("MOVE THIS PART", row("Shift X", num("group.dx", r2(g.dx || 0), { step: 0.5 })) + row("Shift Y", num("group.dy", r2(g.dy || 0), { step: 0.5 })) +
      row("Lift", num("group.dz", r2(g.dz || 0), { step: 0.2 })) +
      row("Turn", num("group.rot", r2(g.rot || 0), { step: 5, unit: "°" })) + row("Size", num("group.scalePct", r2((g.scale || 1) * 100), { step: 5, min: 5, unit: "%" })) +
      (joined ? `<p class="note warn">This part is joined to the rest of the model, so moving it opens a gap where it was. Parts picked with “Piece” come away cleanly.</p>` : `<p class="note">This part is a separate piece, so it moves cleanly.</p>`) +
      `<div class="btns">${moved ? `<button class="btn" data-act="part-reset">Reset move</button>` : ""}<button class="btn" data-act="part-select">Pick its faces</button></div>`) +
    sect("PART TOOLS", `<div class="btns"><button class="btn" data-act="part-split" title="Take this part out as its own object on the plate">Split off</button><button class="btn" data-act="part-ungroup" title="Put these faces back into the model">Ungroup</button><button class="btn danger" data-act="part-delete">Delete part</button></div>`) +
    `<div class="btns" style="padding:0 12px 12px"><button class="btn" data-act="model-back">Back to the model</button></div>`;
}

function meshColorProps(o) {
  const m = o.mesh, area = solveObject(o, project.print).mesh.area;
  const total = area.reduce((a, v) => a + v, 0) || 1;
  return sect("COLOURS ON " + esc(o.name.toUpperCase()), m.colors.map((hex, i) => area[i] > 0 ? row(`<span class="sw" style="display:inline-block;width:12px;height:12px;vertical-align:-1px;background:${esc(hex)}"></span> ${Math.max(1, Math.round((area[i] / total) * 100))}%`,
    `<input type="color" data-mcolor="${i}" value="${esc(hex.toLowerCase())}"><span class="unit">${esc(nearestFilament(hex).name)}</span>${isGame() ? `<button class="btn${Math.min(gslot, m.colors.length - 1) === i ? " on" : ""}" data-gslot="${i}" title="The game palette repaints this colour" style="margin-left:auto">Target</button>` : ""}<button class="btn" data-mcol-pick="${i}" style="${isGame() ? "" : "margin-left:auto"}">Pick</button>`) : "").join("") +
    `<p class="note">Change a colour here to repaint every face that uses it. “Pick” selects those faces so you can paint or move just them.</p>`);
}

// changes to a model, each kept as one undo step
function paintFaces(o, hex) {
  const tris = selectedTris(o); if (!tris.length) return;
  const m = o.mesh;
  hex = hex.toUpperCase();
  let idx = m.colors.findIndex((c) => c.toUpperCase() === hex);
  const colors = m.colors.slice();
  if (idx < 0) { if (colors.length >= 64) return toast("This model has the most colours it can hold. Fit colours first."); idx = colors.length; colors.push(hex); }
  const tcol = m.tcol.slice();
  for (const t of tris) tcol[t] = idx;
  o.mesh = compactColours({ ...m, colors, tcol });
  commit(`Painted ${tris.length.toLocaleString()} faces ${nearestFilament(hex).name}`);
  refresh({ props: true });
}
function dropFromGroups(m, inSet) {
  m.groups = m.groups.map((g) => {
    if (!g.tris.some((t) => inSet[t])) return g;
    const rest = g.tris.filter((t) => !inSet[t]);
    return rest.length ? { ...g, tris: rest } : null;
  }).filter(Boolean);
}
function deleteFaces(o, tris) {
  const m = o.mesh;
  const tdel = m.tdel ? m.tdel.slice() : new Uint8Array(m.tcol.length);
  for (const t of tris) tdel[t] = 1;
  if (tdel.every(Boolean)) return ACTIONS["delete-obj"]();
  const inSet = new Uint8Array(m.tcol.length); for (const t of tris) inSet[t] = 1;
  dropFromGroups(m, inSet);
  m.tdel = tdel;
}
function splitOff(o, tris, name) {
  const m = o.mesh;
  const sub = subMesh(m, tris);
  const b = boxOf(sub.geo.pos);
  const cx = (b[0] + b[3]) / 2 * (o.mirror ? -1 : 1), cy = (b[1] + b[4]) / 2;
  const c = Math.cos((o.rot * Math.PI) / 180), s = Math.sin((o.rot * Math.PI) / 180);
  const piece = newObject(name, [], project.plate, { kind: "mesh", stackMode: "mesh" });
  Object.assign(piece, { layers: [], x: r2(o.x + (cx * c - cy * s) * o.scale), y: r2(o.y + (cx * s + cy * c) * o.scale), rot: o.rot, scale: o.scale, mirror: o.mirror });
  piece.base.on = false;
  piece.mesh = { geo: { pos: settle(sub.geo.pos), tri: sub.geo.tri }, colors: sub.colors, tcol: sub.tcol, tdel: null, groups: [], info: { ...m.info } };
  deleteFaces(o, tris);
  project.objects.push(piece);
  return piece;
}
function newModelObject(name, data) {
  const o = newObject(name, [], project.plate, { kind: "mesh", stackMode: "mesh" });
  o.layers = []; o.base.on = false;
  o.mesh = { geo: data.geo, colors: data.colors, tcol: data.tcol, tdel: null, groups: [], info: data.info || {} };
  return o;
}
async function importModel(file, all) {
  busy("Reading the model…");
  await new Promise((r) => setTimeout(r, 30));
  const data = await readModel(file, all);
  const name = file.name.replace(/\.[^.]+$/, "") || "Model";
  const o = newModelObject(name, data);
  busy("Drawing it…");
  await new Promise((r) => setTimeout(r, 20));
  addImported(o);
  clearFaces();
  const b = solveObject(o, project.print).bounds;
  const big = b.w > project.plate.w || b.h > project.plate.d || b.d > project.plate.h;
  const tiny = Math.max(b.w, b.h, b.d) < 2;
  const pv = view.previewInfo(o.id);
  const cols = new Set(o.mesh.colors.map((c) => c.toUpperCase())).size;
  status(`${name}: ${data.info.triangles.toLocaleString()} triangles, ${cols} colour${cols === 1 ? "" : "s"} (${data.info.format})${pv ? `, shown as a lighter ${kTris(pv.shown)} preview` : ""}. Click it again to pick faces.`);
  if (big) toast(`It's ${r2(b.w)} × ${r2(b.h)} × ${r2(b.d)} mm, bigger than the plate. Object › Fit to plate shrinks it.`, 6000);
  else if (tiny) toast(`It's only ${r2(Math.max(b.w, b.h, b.d))} mm across; it may be in metres or inches. Set Scale to fix it.`, 6000);
  else if (data.info.note) toast(data.info.note, 5000);
  const lim = settings.maxColors;
  if (lim && cols > lim) toast(`${cols} colours, more than ${lim} slots. Colours › Fit to ${lim} colours merges the closest.`, 6000);
}

function textProps(o, l) {
  const t = l.text;
  const custom = Object.entries(project.fonts || {});
  const known = FONTS.some((f) => f.id === t.font) || custom.some(([id]) => id === t.font);
  const fontOpts = FONTS.map((f) => `<option value="${f.id}" ${t.font === f.id ? "selected" : ""}>${esc(f.label)}</option>`).join("") +
    custom.map(([id, f]) => `<option value="${esc(id)}" ${t.font === id ? "selected" : ""}>${esc(f.name)}</option>`).join("") +
    (known ? "" : `<option value="${esc(t.font)}" selected>Loaded font (this session)</option>`) +
    `<option value="__load">Load a font file…</option>`;
  const printed = t.size * o.scale;
  return sect("TEXT", `<textarea class="txt" id="text-str" data-bind="text.str" rows="2" spellcheck="false" style="width:100%;resize:vertical;margin-bottom:6px">${esc(t.str)}</textarea>` +
    row("Font", `<select data-bind="text.font">${fontOpts}</select>`) +
    row("Letter height", num("text.size", t.size, { step: 0.5, min: 1 }), "Height of a capital letter") +
    row("Spacing", num("text.spacing", t.spacing, { step: 0.2 }), "Extra space between letters") +
    row("Line spacing", num("text.lineSpacing", t.lineSpacing, { step: 0.1, min: 0.6, unit: "×" }), "Distance between lines, as a multiple of the letter height") +
    row("Align", seg("text.align", t.align, [["left", "Left"], ["center", "Centre"], ["right", "Right"]])) +
    row("Arc", num("text.arc", t.arc, { step: 15, min: -330, max: 330, unit: "°" }), "Bend the text round a circle: + curves over the top, − curves under") +
    row("Offset X", num("text.x", t.x || 0, { step: 1 })) + row("Offset Y", num("text.y", t.y || 0, { step: 1 })) +
    (Math.abs(o.scale - 1) > 0.005 ? `<p class="note">This object is scaled to ${r2(o.scale * 100)}%, so capitals print ${r2(printed)} mm tall.</p>` : "") +
    (printed < 4 ? `<p class="note warn">Letters under 4 mm tall get hard to read with a ${project.print.nozzle} mm nozzle. Try a bolder font or Grow +0.2.</p>` : ""));
}

function colorProps(o) {
  const src = o && o.src;
  const opts = (o && o.importOpts) || defaultImportOpts();
  let html = sect("COLOURS ON THE PLATE", (() => {
    const { slots } = slotsFor(project);
    if (!slots.length) return `<p class="note">No colours yet.</p>`;
    return `<table class="stats"><tr><th>Slot</th><th>Colour</th><th>Nearest filament</th></tr>${slots.map((s, i) => `<tr><td>${i + 1}</td><td><span class="sw" style="display:inline-block;width:12px;height:12px;vertical-align:-1px;background:${s.hex}"></span> ${s.hex}</td><td>${esc(s.name)}</td></tr>`).join("")}</table>` +
      (slots.length > 4 ? `<p class="note warn">${slots.length} colours. One AMS lite holds 4; the Print tab shows when to swap spools by hand.</p>` : `<p class="note">Fits the AMS lite: load once, no hand swaps.</p>`) +
      `<div class="btns"><button class="btn" data-act="snap-all">Snap all to filaments</button>${slots.length > 4 ? `<button class="btn primary" data-act="fit-colours">Fit to 4 colours</button>` : ""}</div>`;
  })());
  if (isGame()) html = paletteSection(o) + html;
  if (!o) return html + sect("IMPORT", `<p class="note">Select an imported object to change how its colours were split.</p>`);
  if (isMesh(o)) return html + meshColorProps(o);
  html += sect("SPLIT " + esc(o.name.toUpperCase()), (src ? "" : `<p class="note">This object wasn't imported from a picture, so it can't be re-split. Its layers can still be recoloured one by one.</p>`) +
    (src && src.kind === "image" ? row("Colours", `<select data-imp="colors">${["auto", 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16].map((n) => `<option value="${n}" ${String(opts.colors) === String(n) ? "selected" : ""}>${n === "auto" ? "Auto" : n}</option>`).join("")}</select>`, "How many colours to split the picture into") +
      row("Limit", `<select data-imp="maxColors">${[[4, "4 (one AMS lite)"], [8, "8"], [16, "16"], [0, "No limit"]].map(([v, l]) => `<option value="${v}" ${(opts.maxColors ?? settings.maxColors) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`, "Auto never finds more colours than this") +
      row("Detail", `<input type="range" data-imp="detail" min="300" max="1400" step="100" value="${opts.detail}"><span class="unit">${opts.detail}px</span>`, "Tracing resolution: more is finer and slower") +
      row("Smooth", `<input type="range" data-imp="smooth" min="0" max="4" step="1" value="${opts.smooth}"><span class="unit">${opts.smooth}</span>`) +
      row("Clean up", `<input type="range" data-imp="clean" min="0" max="3" step="1" value="${opts.clean}"><span class="unit">${opts.clean}</span>`, "Removes specks and jagged pixels") +
      row("Background", `<select data-imp="removeBg">${[["auto", "Drop it if it's plain"], ["yes", "Always drop"], ["no", "Keep as a layer"]].map(([v, l]) => `<option value="${v}" ${String(opts.removeBg) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`) +
      row("Palette", seg("imp.palMode", opts.palMode, [["image", "From picture"], ["mine", "My colours"], ["filament", "Filaments"]]), "Where the colours come from") +
      (opts.palMode === "mine" ? `<textarea class="txt" data-imp="palette" rows="3" placeholder="#FFFFFF, #000000, #C12E1F …" style="width:100%;resize:vertical">${esc((opts.palette || []).join(", "))}</textarea><div class="btns"><button class="btn" data-act="load-palette">Load palette file</button><button class="btn" data-act="palette-from-layers">Use current colours</button></div>` : "") : "") +
    (src ? row("Width", num("imp.widthMm", opts.widthMm, { step: 5, min: 5 }), "Size of the traced logo before scaling") +
      `<div class="btns"><button class="btn primary" data-act="reload-colors">Re-split colours</button></div><p class="note">Re-splitting rebuilds this object's layers; its position, base and stack style stay.</p>` : ""));
  html += sect("RECOLOUR LAYERS", o.layers.map((l) => row(esc(l.name), `<input type="color" data-recolor="${l.id}" value="${esc(l.color.toLowerCase())}"><span class="unit">${esc(l.color)}</span>`)).join("") +
    `<div class="btns"><button class="btn" data-act="merge-similar" title="Join layers whose colours are almost the same">Merge similar colours</button></div>`);
  return html;
}
function defaultImportOpts() {
  const P = preset();
  return { colors: settings.colors, maxColors: isGame() ? 0 : settings.maxColors, detail: Math.min(1400, Math.round(700 * P.traceDetail / 100) * 100), smooth: 2, clean: 1, removeBg: "auto", palMode: "image", palette: [], widthMm: isGame() ? P.importWidth : settings.importWidth };
}

function printProps() {
  const pl = project.plate, pr = project.print;
  const { slots, slotOf } = slotsFor(project);
  const per = slots.map(() => 0);
  const warn = [];
  let maxZ = 0;
  for (const o of project.objects) if (o.visible) for (const p of solveObject(o, pr).parts) {
    const s = partStats(p, pr);
    per[slotOf(p.color) - 1] += s.grams * massScale(o);
    maxZ = Math.max(maxZ, p.z0 + p.h);
    if (s.thinPct > 8 && o.scale <= 1.01) warn.push(`${esc(o.name)} › ${esc(p.name)}: ${Math.round(s.thinPct)}% thinner than the nozzle`);
  }
  const total = per.reduce((a, b) => a + b, 0);
  return (isGame() ? planeSection() : sect("PLATE", row("Printer", `<select data-bind="plate.preset">${Object.entries(PLATES).filter(([k]) => k !== "game").map(([k, v]) => `<option value="${k}" ${pl.preset === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select>`) +
      (pl.preset === "custom" ? row("Width", num("plate.w", pl.w, { step: 10, min: 50 })) + row("Depth", num("plate.d", pl.d, { step: 10, min: 50 })) + row("Height", num("plate.h", pl.h, { step: 10, min: 20 })) : "") +
      `<p class="note">Work area ${pl.w} × ${pl.d} mm. The red X and green Y lines mark the front-left corner, same as the printer.</p>`)) +
    sect("LAYERS", row("Layer height", `<select data-bind="print.layer">${[0.08, 0.12, 0.16, 0.2, 0.24, 0.28].map((v) => `<option value="${v}" ${pr.layer === v ? "selected" : ""}>${v} mm</option>`).join("")}</select>`) +
      row("First layer", `<select data-bind="print.first">${[0.12, 0.16, 0.2, 0.24, 0.28].map((v) => `<option value="${v}" ${pr.first === v ? "selected" : ""}>${v} mm</option>`).join("")}</select>`) +
      row("Nozzle", `<select data-bind="print.nozzle">${[0.2, 0.4, 0.6, 0.8].map((v) => `<option value="${v}" ${pr.nozzle === v ? "selected" : ""}>${v} mm</option>`).join("")}</select>`) +
      row("", chk("print.snap", pr.snap, "Snap heights to whole print layers"))) +
    swapSection() +
    sect("FILAMENT", slots.length ? `<table class="stats"><tr><th>Slot</th><th>Colour</th><th>≈ g</th></tr>${slots.map((s, i) => `<tr><td>${i + 1}</td><td style="text-align:left"><span style="display:inline-block;width:12px;height:12px;vertical-align:-1px;background:${s.hex}"></span> ${esc(s.name)}</td><td>${per[i].toFixed(1)}</td></tr>`).join("")}<tr><th>Total</th><th></th><th>${total.toFixed(1)}</th></tr></table><p class="note">Tallest point ${r2(maxZ)} mm. PLA at ${pr.density} g/cm³, solid fill; the slicer's real figure will be lower.</p>` : `<p class="note">Nothing to print yet.</p>`) +
    (warn.length || plateBad ? sect("CHECKS", (plateBad ? `<p class="note bad">Something is off the plate.</p>` : "") + warn.map((w) => `<p class="note warn">${w}</p>`).join("")) : "") +
    sect("EXPORT", `<div class="btns" style="flex-direction:column;align-items:stretch">
      <button class="btn${isGame() ? " primary" : ""}" data-act="export-game">For games: GLB, glTF, OBJ or FBX…</button>
      <button class="btn${isGame() ? "" : " primary"}" data-act="export-3mf">3MF for Bambu Studio (colours on slots)</button>
      <button class="btn" data-act="export-stl">STL, one piece</button>
      <button class="btn" data-act="export-stl-colors">STL, one file per colour</button>
      <button class="btn" data-act="export-svg">SVG of the layers</button>
      <button class="btn" data-act="export-bundle">Everything in one .zip</button>
      <button class="btn" data-act="save-project">Download project file (.json)</button></div>` +
      (insideClaude() ? `<p class="note">Inside Claude, print files come zipped: unzip and open the .3mf in Bambu Studio.</p>` : ""));
}

const PLANES = [[5000, "5 m"], [25000, "25 m"], [50000, "50 m"], [100000, "100 m"], [250000, "250 m"]];
function planeSection() {
  const pl = project.plate, m = (v) => r2(v / 1000);
  return sect("PLANE SIZE", row("Width", num("plane.w", m(pl.w), { step: 0.5, min: 0.1, unit: "m" })) + row("Depth", num("plane.d", m(pl.d), { step: 0.5, min: 0.1, unit: "m" })) +
    row("Height", num("plane.h", m(pl.h), { step: 0.5, min: 0.1, unit: "m" }), "How tall things can go before the plane warns") +
    `<div class="btns">${PLANES.map(([v, l]) => `<button class="btn${pl.w === v && pl.d === v ? " on" : ""}" data-plane="${v}">${l}</button>`).join("")}</div>` +
    `<p class="note">Sizes are real-world: 1 m here is 1 m in Unity or Unreal, about 3.6 studs in Roblox. Grow the plane for stages and levels; the grid lines are every ${Math.max(pl.w, pl.d) > 60000 ? "10 m, bold every 50 m" : Math.max(pl.w, pl.d) > 6000 ? "1 m, bold every 5 m" : "10 cm, bold every 50 cm"}.</p>`);
}
function swapSection() {
  if (!project.objects.some((o) => o.visible)) return "";
  const plan = swapPlan(project);
  const inlay = project.objects.some((o) => o.visible && !isBands(o));
  const alt = inlay ? swapPlan(project, { mode: "bands" }) : null;
  const fmtZ = (z) => `${r2(z)}`;
  const mins = Math.round(plan.swaps * 1); // roughly a minute per swap on the A1 with the AMS lite
  let html = `<div class="cols3"><div><b>${plan.swaps}</b><span>swaps</span></div><div><b>≈${mins}</b><span>min swapping</span></div><div><b>${plan.colours}</b><span>of 4 slots</span></div></div>`;
  html += `<table class="stats"><tr><th>Slot</th><th style="text-align:left">Colour</th><th>Prints at</th></tr>${plan.loads.filter((x) => !x.replaces).map((x) => `<tr><td>${x.slot}</td><td style="text-align:left"><span style="display:inline-block;width:12px;height:12px;vertical-align:-1px;background:${x.hex}"></span> ${esc(x.name)}</td><td>${fmtZ(plan.order.find((c) => c.hex === x.hex).from)}–${fmtZ(plan.order.find((c) => c.hex === x.hex).to)} mm</td></tr>`).join("")}</table>`;
  const hand = plan.loads.filter((x) => x.replaces);
  if (hand.length) html += `<p class="note warn">More than 4 colours, so ${hand.length} spool${hand.length > 1 ? "s" : ""} change${hand.length > 1 ? "" : "s"} by hand:</p>` + hand.map((x) => `<p class="note">At ${fmtZ(x.at)} mm, slot ${x.slot}: take out ${esc(x.replacesName)}, load ${esc(x.name)}.</p>`).join("");
  if (plan.conflict) html += `<p class="note bad">At ${fmtZ(plan.conflict.z)} mm more than 4 colours print on the same layer, so no spool can be swapped out. Fit to 4 colours, or use bands.</p>`;
  if (plan.colours > 4) html += `<div class="btns"><button class="btn primary" data-act="fit-colours">Fit to 4 colours</button></div>`;
  if (alt && alt.swaps < plan.swaps) html += `<p class="note warn">Some objects are inlays. In bands this plate needs about ${alt.swaps} swaps.</p>`;
  html += `<p class="note">Slot 1 prints first. Time is a rough guide at about a minute per swap; Bambu Studio gives the real figure.</p>`;
  return sect("COLOUR CHANGES", html);
}

// live binding for inputs in the properties panel
function resolveBind(bind) {
  const [head, ...rest] = bind.split(".");
  let target = { obj: curObj(), layer: curLayer(), plate: project.plate, plane: project.plate, print: project.print, size: curObj(), imp: curObj(), text: curLayer()?.text, group: curGroup(), mopt: mopts }[head];
  if (!target) return null;
  const key = rest.pop();
  for (const k of rest) target = target[k];
  return { head, target, key };
}
function applyValue(el, live) {
  const bind = el.dataset.bind; const r = resolveBind(bind); if (!r) return;
  const { head, target, key } = r;
  let v;
  if (el.type === "checkbox") v = el.checked;
  else if (el.type === "number") { v = parseFloat(el.value); if (!isFinite(v)) return; }
  else if (el.dataset.hex) { const m = /^#?([0-9a-f]{6})$/i.exec(el.value.trim()); if (!m) return; v = "#" + m[1].toUpperCase(); }
  else if (el.type === "color") v = el.value.toUpperCase();
  else v = el.value;
  if (head === "print" && (key === "layer" || key === "first" || key === "nozzle")) v = parseFloat(v);
  if (head === "text") {
    if (key === "font" && v === "__load") { el.value = target.font; pickFile("#font-in"); return; }
    if (key === "size" && v < 0.5) return;
    target[key] = v;
    rebuildText(curObj(), curLayer(), live ? null : "Text changed", el.tagName === "SELECT");
    return;
  }
  if (head === "mopt") {
    mopts[key] = +v;
    if (el.nextElementSibling) el.nextElementSibling.textContent = key === "angle" ? `${v}°` : `${v} mm`;
    return;
  }
  if (head === "group" && key === "scalePct") { if (v <= 0) return; target.scale = v / 100; }
  else if (head === "size") {
    const o = target, b = solveObject(o, project.print).bounds; if (!b || v <= 0) return;
    o.scale = Math.max(0.001, v / (key === "w" ? b.w : key === "d" ? b.d : b.h));
    view.updateObjectTransform(o);
  } else if (head === "obj" && key === "scalePct") { target.scale = Math.max(0.01, v / 100); view.updateObjectTransform(target); }
  else if (head === "layer" && key === "scalePct") { if (v <= 0) return; target.scale = v / 100; }
  else if (head === "plate" && key === "preset") { applyPlatePreset(v); view.setPlate(project.plate); }
  else if (head === "plane") { if (!(v > 0)) return; const old = project.plate[key]; project.plate[key] = Math.round(Math.min(v, 1000) * 1000); recentre(old, key); view.setPlate(project.plate); }
  else {
    target[key] = v;
    if (head === "obj" && key === "name") target.autoName = false;
    if (head === "plate") view.setPlate(project.plate);
    if (head === "obj" && (key === "x" || key === "y" || key === "rot")) view.updateObjectTransform(target);
  }
  // keep the colour picker and hex box in step
  if (/color$/.test(key)) $$(`[data-bind="${bind}"]`).forEach((e) => { if (e !== el) e.value = e.type === "color" ? v.toLowerCase() : v; });
  if (live) { view.sync(project, sel); hud(); checkPlate(); stats(); }
  else {
    commit();
    const rerender = el.tagName === "SELECT" || el.type === "checkbox" || head === "size" || key === "scalePct" || key === "edge";
    refresh({ props: rerender });
  }
}
$("#props").addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset.bind && !el.dataset.bind.startsWith("imp.") && el.type !== "checkbox" && el.tagName !== "SELECT") applyValue(el, true);
  if (el.dataset.recolor) { const l = curObj()?.layers.find((x) => x.id === el.dataset.recolor); if (l) { l.color = el.value.toUpperCase(); view.sync(project, sel); } }
  if (el.dataset.bind?.startsWith("mopt.")) applyValue(el, true);
  if (el.dataset.gen === "bevel") el.nextElementSibling.textContent = `${el.value} mm`;
  if (el.dataset.imp && el.type === "range") el.nextElementSibling.textContent = el.dataset.imp === "detail" ? el.value + "px" : el.value;
});
$("#props").addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.mcolor != null) {
    const o = curObj(); if (!isMesh(o)) return;
    const colors = o.mesh.colors.slice(); colors[+el.dataset.mcolor] = el.value.toUpperCase();
    o.mesh = { ...o.mesh, colors };
    commit(`Repainted ${nearestFilament(el.value).name}`); refresh({ props: true }); return;
  }
  if (el.dataset.paintPick) { const o = curObj(); if (isMesh(o)) paintFaces(o, el.value); return; }
  if (el.dataset.gpaintPick) return gamePaint(el.value);
  if (el.dataset.arr) { const v = +el.value; if (isFinite(v)) arr[el.dataset.arr] = el.dataset.arr === "gap" ? v : Math.max(1, Math.min(30, Math.round(v))); renderProps(); return; }
  if (el.dataset.gen) {
    const o = curObj(); if (!o?.gen) return;
    const v = +el.value; if (!isFinite(v)) return;
    const [k, i] = el.dataset.gen.split(".");
    if (k === "size") { if (v < 1) return; o.gen.size[+i] = v; } else o.gen[k] = Math.max(0, v);
    return rebuildStarter(o, k === "size" ? "Resized the shape" : "Bevel changed");
  }
  if (el.dataset.bind) {
    if (el.dataset.bind.startsWith("mopt.")) return;
    if (el.dataset.bind.startsWith("imp.")) { importOpts()[el.dataset.bind.slice(4)] = parseFloat(el.value); return; }
    applyValue(el, false);
  }
  if (el.dataset.recolor) { const l = curObj()?.layers.find((x) => x.id === el.dataset.recolor); if (l) { l.color = el.value.toUpperCase(); l.name = nearestFilament(l.color).name; commit(); refresh({ props: true }); } }
  if (el.dataset.imp) {
    const o = importOpts(); const k = el.dataset.imp;
    o[k] = k === "palette" ? parsePalette(el.value) : (k === "detail" || k === "smooth" || k === "clean" || k === "maxColors") ? +el.value : el.value === "auto" || isNaN(+el.value) ? el.value : +el.value;
  }
});
function importOpts() { const o = curObj(); if (!o) return defaultImportOpts(); o.importOpts ||= defaultImportOpts(); return o.importOpts; }

$("#props").addEventListener("click", (e) => {
  const b = e.target.closest("button, [data-pick-layer], [data-pick-group]"); if (!b) return;
  if (b.dataset.pickLayer) { sel.layerId = b.dataset.pickLayer; ptab = "layer"; refresh({ props: true }); return; }
  if (b.dataset.pickGroup) { const o = curObj(); sel.layerId = b.dataset.pickGroup; ptab = "layer"; const g = curGroup(); if (g) setFaces(o, g.tris); refresh({ props: true }); return; }
  if (b.dataset.paint) { const o = curObj(); if (isMesh(o)) paintFaces(o, b.dataset.paint); return; }
  if (b.dataset.gpaint) return gamePaint(b.dataset.gpaint);
  if (b.dataset.gslot != null) { gslot = +b.dataset.gslot; renderProps(); return; }
  if (b.dataset.plane) return setPlane(+b.dataset.plane);
  if (b.dataset.mcolPick != null) { const o = curObj(); if (isMesh(o)) { setFaces(o, selectColour(o.mesh, +b.dataset.mcolPick)); ptab = "object"; refresh({ props: true }); } return; }
  if (b.dataset.swatch) {
    const r = resolveBind(b.dataset.swatch); if (!r) return;
    r.target[r.key] = b.dataset.hex;
    if (r.head === "layer") r.target.name = nearestFilament(b.dataset.hex).name;
    commit(); refresh({ props: true }); return;
  }
  if (b.dataset.seg) {
    const k = b.dataset.seg, v = b.dataset.val, o = curObj();
    if (k === "stack" && o) { applyStackStyle(o, v); commit(`Heights: ${v}`); }
    else if (k === "obj.stackMode" && o) { o.stackMode = v; applyStackStyle(o, o.stackStyle || settings.style); commit(v === "bands" ? "Stacked in bands" : "Stacked as an inlay"); }
    else if (k === "imp.palMode") { importOpts().palMode = v; }
    else if (k === "mopt.how") { mopts.how = v; }
    else if (k === "nudge") { nudgeStep = +v; keepMsel = true; }
    else if (k === "gen.detail" && o?.gen) { o.gen.detail = +v; return rebuildStarter(o, `Detail: ${b.textContent}`); }
    else if (k === "mopt.mode") { mopts.mode = v; setTool(v === "brush" ? "brush" : tool === "brush" ? "select" : tool); }
    else if (k.startsWith("text.")) { const r = resolveBind(k); if (r) { r.target[r.key] = v; rebuildText(o, curLayer(), "Text aligned", true); } return; }
    else { const r = resolveBind(k); if (r) { r.target[r.key] = v; commit(); } }
    refresh({ props: true }); return;
  }
});

// ---------------- back plate ----------------
// The Print-Brick back-plate designer: pick a line-art design, tune it, and it
// prints inlaid into the bottom of the base in its own filament. It has its own
// page: a big preview of the back, one card per option, and each card opens a
// focused pop-up with large controls and a live preview, so it works on a phone.
const backUI = { group: null, open: null, objId: null, nudge: 1 };
const backDepth = (K) => { const pr = project.print, snap = snapper(pr); return snap(pr.first + Math.max(0, (K.layers | 0) - 1) * pr.layer); };
const backable = (o) => o && !isMesh(o);
/** The object the back page works on: the selected one, or the only one that can take a back. */
function backObj() {
  const o = project.objects.find((x) => x.id === backUI.objId);
  if (backable(o)) return o;
  const c = curObj(); if (backable(c)) return c;
  const all = project.objects.filter(backable);
  return all.length === 1 ? all[0] : null;
}

// The BACK tab of the properties panel is now a short summary that opens the page.
function backProps(o) {
  if (!o) return noSel();
  if (isMesh(o)) return sect("BACK PLATE", `<p class="note">Back plate designs go on StackLite's own base plates. Pick an imported logo, text or shape to give it one.</p>`);
  const K = o.back || BACK_DEFAULTS, d = designById(K.design);
  return sect("BACK PLATE", `<p class="note">Line art on the underside of the base, printed in the first layer in its own colour.</p>` +
    (K.on && o.base.on ? `<canvas id="back-preview" class="back-preview" width="400" height="400"></canvas><p class="note"><b>${esc(d?.name || "Design")}</b> · ${esc(nearestFilament(K.color).name)}</p>` : `<p class="note">${o.base.on ? "No design on the back yet." : "This object has no base plate yet; the designer can add one."}</p>`) +
    `<div class="btns"><button class="btn primary big" data-act="back-page">Open the back plate designer</button></div>`);
}
function paintBack(o) {
  const cv = $("#back-preview"); if (cv && o && !isMesh(o)) drawBackPreview(cv, o);
}
/** The real first layer, seen from underneath (turned over left to right). */
function drawBackPreview(cv, o) {
  const parts = solveObject(o, project.print).parts.filter((p) => p.z0 < 1e-6 && (p.kind === "base" || p.kind === "back"));
  const all = parts.flatMap((p) => p.paths), bb = P.bounds(all);
  const g = cv.getContext("2d");
  g.fillStyle = "#121211"; g.fillRect(0, 0, cv.width, cv.height);
  if (!bb) return;
  const pad = cv.width * 0.05, k = (cv.width - 2 * pad) / Math.max(bb.w, bb.h), ox = (cv.width - bb.w * k) / 2, oy = (cv.height - bb.h * k) / 2;
  for (const p of parts) {
    const path = new Path2D();
    for (const ring of p.paths) ring.forEach((q, j) => { const u = ox + (bb.x1 - q.X / P.S) * k, v = oy + (bb.y1 - q.Y / P.S) * k; j ? path.lineTo(u, v) : path.moveTo(u, v); });
    g.fillStyle = p.color; g.fill(path, "evenodd");
  }
}
let thumbJob = 0;
/** Gallery tiles inside root, a few per frame so the page stays responsive. */
function paintThumbs(root, o) {
  const K = o.back || BACK_DEFAULTS, bg = o.base.color, ink = K.color;
  const tiles = $$("canvas[data-thumb]", root), job = ++thumbJob;
  let i = 0;
  const step = () => {
    if (job !== thumbJob) return;
    const t0 = performance.now();
    while (i < tiles.length && performance.now() - t0 < 12) { const c = tiles[i++]; drawThumb(c, c.dataset.thumb, { seed: K.seed, weight: K.weight, ink, bg }); }
    if (i < tiles.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- the page ----
const BACK_OPTS = {
  design: "Design", weight: "Line weight", zoom: "Zoom", shift: "Position", seed: "Variation", color: "Colour", depth: "Depth", edge: "Edge", info: "Print info",
};
function backCards(o) {
  const K = o.back, pr = project.print, d = designById(K.design) || DESIGNS[0];
  const thin = solveObject(o, pr).backThin, v = thinnestVerdict(thin);
  const card = (key, value, extra = "") => `<button class="bp-card" data-bp-open="${key}"><span class="bp-k">${BACK_OPTS[key]}</span><span class="bp-v">${value}</span>${extra}</button>`;
  return card("design", esc(d?.name || "Pick one"), `<canvas class="bp-mini" width="96" height="96" data-thumb="${esc(d?.id || "")}"></canvas><span class="bp-s">${esc(d?.group || "")}</span>`) +
    card("weight", `${r2(K.weight)}×`, `<span class="bp-s ${v.level}">thinnest ${thin < Infinity ? r2(thin) + " mm" : "n/a"}</span>`) +
    card("zoom", `${zoomLabel(K.zoom)}×`) +
    card("shift", K.sx || K.sy ? `${r2(K.sx)}, ${r2(K.sy)} mm` : "Centred") +
    card("seed", `#${K.seed | 0}`) +
    card("color", `<i class="bp-dot" style="background:${esc(K.color)}"></i>${esc(nearestFilament(K.color).name)}`) +
    card("depth", (K.layers | 0) === 2 ? `2 layers · ${r2(backDepth(K))} mm` : `1 layer · ${r2(pr.first)} mm`) +
    card("edge", `${K.border ? "Border" : "No border"} · ${r2(K.edge)} mm gap`) +
    card("info", K.info ? esc(K.infoTitle || o.name) : "Off", K.info ? `<span class="bp-s${infoNote(o).level ? " " + infoNote(o).level : ""}">${infoNote(o).short}</span>` : `<span class="bp-s">Name, maker and email in a box</span>`);
}
/** How the print info box came out on this object. */
function infoNote(o) {
  const inf = solveObject(o, project.print).backInfo;
  if (!o.back?.info) return { short: "", text: "", level: "" };
  if (!inf) return { short: "Shows once the design is on", text: "The box prints with the back plate, so switch the design on to see it.", level: "" };
  if (inf.cramped) return { short: "Tight fit, centred", text: "There's no clear corner big enough, so the box sits in the middle at its smallest size. A bigger base gives it room.", level: "warn" };
  if (inf.small) return { short: "Bottom right, small text", text: "It fits, but the text is near the smallest size a first layer prints cleanly. A bigger base makes it crisper.", level: "warn" };
  return { short: `Bottom right · ${r2(inf.size[0])} × ${r2(inf.size[1])} mm`, text: "Sits in the bottom-right corner as you look at the back, with the design kept clear of it.", level: "" };
}
function renderBackPage({ keepPop = false } = {}) {
  if (!backShown()) return;
  const o = backObj();
  const head = $("#bp-obj"), body = $("#bp-body");
  if (!o) {
    head.textContent = "";
    body.innerHTML = `<div class="bp-empty card"><p class="note">${project.objects.length ? "Pick a logo, text or shape on the plate first. 3D models don't take back plates." : "Import a logo or add a shape first, then give it a back plate."}</p><div class="btns"><button class="btn primary" data-act="side-close">Show the plate</button></div></div>`;
    return;
  }
  backUI.objId = o.id;
  const K = (o.back ||= { ...BACK_DEFAULTS }), b = o.base, pr = project.print, snap = snapper(pr);
  head.textContent = o.name;
  $("#bp-on").checked = !!K.on;
  const depth = backDepth(K), baseH = snap(b.height), tooThin = b.on && baseH - depth < pr.layer - 1e-6;
  let warn = "";
  if (!b.on) warn = `<div class="bp-warn"><span>This object has no base plate, so there is nowhere for the art to go.</span><button class="btn primary" data-bp="base-on">Add a base plate</button></div>`;
  else if (K.on && tooThin) warn = `<div class="bp-warn"><span>The base is ${r2(baseH)} mm, too thin for ${r2(depth)} mm of art with a layer over it.</span><button class="btn primary" data-bp="base-thicker">Make it ${r2(snap(depth + pr.layer))} mm</button></div>`;
  else if (!K.on) warn = `<div class="bp-warn soft"><span>The design is off. Pick one, or switch it on, to print it on the back.</span><button class="btn primary" data-bp="turn-on">Switch it on</button></div>`;
  let swaps = "";
  if (K.on && b.on) {
    const one = { ...project, objects: [o] };
    const withArt = swapPlan(one), without = swapPlan({ ...project, objects: [{ ...o, back: { ...K, on: false } }] });
    const add = Math.max(0, withArt.swaps - without.swaps);
    swaps = `<p class="note bp-swaps">Adds about <b>${add}</b> filament swap${add === 1 ? "" : "s"} (${withArt.swaps} in all), all in the first ${(K.layers | 0) === 2 ? "two layers" : "layer"}. A colour already in the print needs no extra AMS slot.</p>`;
  }
  body.innerHTML = `<div class="bp-stage"><canvas id="bp-preview" width="900" height="900"></canvas><div class="bp-cap">As seen from the back${K.on && b.on ? "" : " (design off)"}</div></div>` +
    `<div class="bp-side">${warn}<div class="bp-cards">${backCards(o)}</div>${swaps}</div>`;
  drawBackPreview($("#bp-preview"), o);
  paintThumbs(body, o);
  if (backUI.open) refreshPop(o, { keepGallery: keepPop });
}

// ---- the focused pop-up for one option ----
const miniStage = `<canvas class="bp-pop-prev" width="420" height="420"></canvas>`;
const stepper = (key, val, unit, minus = "−", plus = "+") =>
  `<div class="bp-stepper"><button class="btn big" data-bp-step="${key}" data-dir="-1" aria-label="Less">${minus}</button><output data-bp-out="${key}">${val}${unit}</output><button class="btn big" data-bp-step="${key}" data-dir="1" aria-label="More">${plus}</button></div>`;
const bigRange = (key, min, max, step, val) => `<input class="bp-range" type="range" data-bp-range="${key}" min="${min}" max="${max}" step="${step}" value="${val}">`;
function popBody(key, o) {
  const K = o.back, pr = project.print;
  if (key === "design") {
    const d = designById(K.design) || DESIGNS[0];
    const group = backUI.group && GROUPS.includes(backUI.group) ? backUI.group : d ? d.group : GROUPS[0];
    const list = DESIGNS.filter((x) => x.group === group), pos = d ? DESIGNS.indexOf(d) : 0;
    return `<div class="bp-chips">${GROUPS.map((g) => `<button class="bp-chip${g === group ? " on" : ""}" data-bp-group="${esc(g)}">${esc(g)}</button>`).join("")}</div>` +
      `<div class="bp-pick"><button class="btn big" data-bp="prev" aria-label="Previous design">◀</button><div><b>${esc(d?.name || "")}</b><span class="unit">${pos + 1} of ${DESIGNS.length}</span>${d?.note ? `<p class="note">${esc(d.note)}</p>` : ""}</div><button class="btn big" data-bp="next" aria-label="Next design">▶</button></div>` +
      `<div class="bp-gal">${list.map((x) => `<button class="bp-tile${x.id === K.design ? " on" : ""}" data-bp-design="${esc(x.id)}"><canvas width="160" height="160" data-thumb="${esc(x.id)}"></canvas><span>${esc(x.name)}</span></button>`).join("")}</div>`;
  }
  if (key === "weight") {
    const thin = solveObject(o, pr).backThin, v = thinnestVerdict(thin);
    return miniStage + stepper("weight", r2(K.weight), "×") + bigRange("weight", WEIGHT_MIN, WEIGHT_MAX, 0.05, K.weight) +
      `<p class="note ${v.level === "ok" ? "" : v.level}" data-bp-verdict>Thinnest line ${thin < Infinity ? r2(thin) + " mm" : "n/a"}: ${v.text}</p>`;
  }
  if (key === "zoom") return miniStage + stepper("zoom", zoomLabel(K.zoom), "×", "−", "+") +
    `<input class="bp-range" type="range" data-bp-range="zoom" data-log="1" min="${Math.log(ZOOM_MIN)}" max="${Math.log(ZOOM_MAX)}" step="0.01" value="${Math.log(K.zoom || 1)}">` +
    `<div class="btns">${[0.1, 0.25, 0.5, 1, 2].map((z) => `<button class="btn${Math.abs((K.zoom || 1) - z) < 1e-3 ? " primary" : ""}" data-bp-zoom="${z}">${z}×</button>`).join("")}</div>` +
    `<p class="note">Below 1× the design repeats, mirrored, to fill the back. Its finest lines are widened to 0.6 mm so they still print, so busy designs start to fill in below about 0.2×.</p>`;
  if (key === "shift") return miniStage +
    `<div class="bp-pad"><span></span><button class="btn big" data-bp-nudge="0,1" aria-label="Up">▲</button><span></span><button class="btn big" data-bp-nudge="-1,0" aria-label="Left">◀</button><button class="btn big" data-bp="centre">Centre</button><button class="btn big" data-bp-nudge="1,0" aria-label="Right">▶</button><span></span><button class="btn big" data-bp-nudge="0,-1" aria-label="Down">▼</button><span></span></div>` +
    `<div class="bp-seg">${[1, 5, 10].map((n) => `<button class="${backUI.nudge === n ? "on" : ""}" data-bp-nudge-size="${n}">${n} mm</button>`).join("")}</div>` +
    `<label class="bp-lab">Across <output data-bp-out="sx">${r2(K.sx)} mm</output></label>` + bigRange("sx", -SHIFT_MAX, SHIFT_MAX, 1, K.sx) +
    `<label class="bp-lab">Up and down <output data-bp-out="sy">${r2(K.sy)} mm</output></label>` + bigRange("sy", -SHIFT_MAX, SHIFT_MAX, 1, K.sy);
  if (key === "seed") return miniStage + stepper("seed", K.seed | 0, "", "◀", "▶") +
    `<div class="btns"><button class="btn primary big" data-bp="shuffle">Surprise me</button></div><p class="note">Each number draws the design a little differently.</p>`;
  if (key === "color") {
    const { slots } = slotsFor(project), used = [...new Set(slots.map((s) => s.hex.toUpperCase()))];
    const sw = (hex, name) => `<button class="bp-sw${hex.toUpperCase() === K.color.toUpperCase() ? " on" : ""}" data-bp-color="${esc(hex)}" title="${esc(name)}"><i style="background:${esc(hex)}"></i><span>${esc(name)}</span></button>`;
    return miniStage + (used.length ? `<p class="bp-lab">Already in this print (no extra AMS slot)</p><div class="bp-sws">${used.map((h) => sw(h, nearestFilament(h).name)).join("")}</div>` : "") +
      `<p class="bp-lab">Bambu PLA Basic</p><div class="bp-sws">${FILAMENTS.map((f) => sw(f.hex, f.name)).join("")}</div>` +
      `<label class="bp-lab">Any colour <input type="color" data-bp-pick value="${esc(K.color.toLowerCase())}"></label>`;
  }
  if (key === "depth") {
    const opt = (n, title, sub) => `<button class="bp-choice${(K.layers | 0 || 1) === n ? " on" : ""}" data-bp-layers="${n}"><b>${title}</b><span>${sub}</span></button>`;
    return `<div class="bp-choices">${opt(1, `1 layer · ${r2(pr.first)} mm`, "Enough to read, and the fastest.")}${opt(2, `2 layers · ${r2(snapper(pr)(pr.first + pr.layer))} mm`, "A stronger colour over a dark base, one more swap.")}</div>`;
  }
  if (key === "edge") return miniStage +
    `<button class="bp-toggle${K.border ? " on" : ""}" data-bp="border"><b>Border line round the edge</b><span>${K.border ? "On" : "Off"}</span></button>` +
    `<p class="bp-lab">Gap from the rim</p>` + stepper("edge", r2(K.edge), " mm") +
    `<p class="note">Keeps the art off the rim, where the first layer spreads.</p>`;
  if (key === "info") {
    const n = infoNote(o), field = (k, label, ph, type = "text") =>
      `<label class="bp-field"><span>${label}</span><input type="${type}" data-bp-text="${k}" value="${esc(K[k] || "")}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false"></label>`;
    return miniStage +
      `<button class="bp-toggle${K.info ? " on" : ""}" data-bp="info"><b>Info box on the back</b><span>${K.info ? "On: the logo, print name, maker and email in a framed box" : "Off: design only"}</span></button>` +
      (K.info ? (n.text ? `<p class="note ${n.level}">${n.text}</p>` : "") +
        field("infoTitle", "Print name", o.name) + field("maker", "Your name", "Leave blank to skip") +
        field("email", "Email", "Leave blank to skip", "email") + field("brand", "Brand", "Leave blank for the logo only") +
        `<p class="note">Your name, email and brand are remembered for the next print.</p>` : "");
  }
  return "";
}
function refreshPop(o, { keepGallery = false } = {}) {
  const pop = $("#bp-pop"), key = backUI.open; if (!key || pop.hidden) return;
  const box = $(".bp-pop-body", pop);
  const scroll = box.scrollTop;
  if (!keepGallery) { box.innerHTML = popBody(key, o); box.scrollTop = scroll; paintThumbs(box, o); }
  const mini = $(".bp-pop-prev", box); if (mini) drawBackPreview(mini, o);
}
function openPop(key, from) {
  const o = backObj(); if (!o) return;
  backUI.open = key;
  const wrap = $("#bp-pop"), pop = $(".bp-pop", wrap);
  $(".bp-pop-title", wrap).textContent = BACK_OPTS[key];
  wrap.hidden = false;
  refreshPop(o);
  $(".bp-pop-body", wrap).scrollTop = 0;
  // grow out of the card that was tapped
  const r = from?.getBoundingClientRect(), p = pop.getBoundingClientRect();
  if (r) pop.style.transformOrigin = `${r.left + r.width / 2 - p.left}px ${r.top + r.height / 2 - p.top}px`;
  from?.classList.add("bp-pulse"); setTimeout(() => from?.classList.remove("bp-pulse"), 400);
  wrap.classList.remove("closing"); void pop.offsetWidth; wrap.classList.add("open");
  if (key === "design") setTimeout(() => $(".bp-tile.on", pop)?.scrollIntoView({ block: "center", inline: "nearest" }), 0);
}
function closePop() {
  const wrap = $("#bp-pop"); if (wrap.hidden) return false;
  backUI.open = null;
  wrap.classList.remove("open"); wrap.classList.add("closing");
  setTimeout(() => { if (!backUI.open) { wrap.hidden = true; wrap.classList.remove("closing"); } }, 180);
  return true;
}

// ---- changes ----
function setBack(o, change, msg, opts) {
  o.back = { ...(o.back || BACK_DEFAULTS), ...change };
  commit(msg); refresh({ props: true }); renderBackPage(opts);
}
let liveFrame = 0;
/** While a slider moves: change the value and redraw the previews, keep the undo step for the release. */
function liveBack(o, change) {
  Object.assign(o.back, change);
  for (const [k, v] of Object.entries(change)) { const out = $(`#bp-pop [data-bp-out="${k}"]`); if (out) out.textContent = (k === "zoom" ? zoomLabel(v) : r2(v)) + (k === "sx" || k === "sy" || k === "edge" ? " mm" : k === "seed" ? "" : "×"); }
  cancelAnimationFrame(liveFrame);
  liveFrame = requestAnimationFrame(() => {
    const mini = $("#bp-pop .bp-pop-prev"); if (mini) drawBackPreview(mini, o);
    const big = $("#bp-preview"); if (big) drawBackPreview(big, o);
  });
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const zoomLabel = (z) => (z < 0.1 ? Math.round(z * 1000) / 1000 : r2(z));
const rangeVal = (el) => (el.dataset.log ? Math.round(Math.exp(+el.value) * 1000) / 1000 : +el.value);
const STEPS = { weight: [0.1, WEIGHT_MIN, WEIGHT_MAX], zoom: [0.1, ZOOM_MIN, ZOOM_MAX], seed: [1, 0, 9999], edge: [0.2, 0.4, 10] };
$("#page-back").addEventListener("input", (e) => {
  const el = e.target, o = backObj(); if (!o) return;
  if (el.dataset.bpRange) liveBack(o, { [el.dataset.bpRange]: rangeVal(el) });
});
$("#page-back").addEventListener("change", (e) => {
  const el = e.target, o = backObj(); if (!o) return;
  if (el.id === "bp-on") { if (el.checked && !o.base.on) { o.base.on = true; o.base.height = Math.max(o.base.height, 1.6); } setBack(o, { on: el.checked }, el.checked ? "Back plate on" : "Back plate off"); return; }
  if (el.dataset.bpRange) setBack(o, { [el.dataset.bpRange]: rangeVal(el), on: true }, `Back plate ${BACK_OPTS[backUI.open] || ""}`.trim());
  if (el.dataset.bpPick != null) setBack(o, { color: el.value.toUpperCase(), on: true }, "Back plate colour");
  if (el.dataset.bpText) {
    const k = el.dataset.bpText, v = el.value.trim().slice(0, 60);
    if (k !== "infoTitle") { settings.backInfo = { ...(settings.backInfo || {}), [k]: v }; saveSettings(); }
    setBack(o, { [k]: v }, k === "infoTitle" ? "Info box print name" : "Info box details", { keepPop: true });
    const n = infoNote(o), note = $("#bp-pop .bp-pop-body > .note"); if (note && n.text) { note.textContent = n.text; note.className = "note " + n.level; }
  }
});
$("#page-back").addEventListener("click", (e) => {
  const o = backObj();
  const t = (sel) => e.target.closest(sel);
  if (t("[data-bp='close']")) { closePop(); return; }
  if (!o) return;
  const K = o.back || BACK_DEFAULTS, i = Math.max(0, DESIGNS.findIndex((x) => x.id === K.design));
  let el;
  if ((el = t("[data-bp-open]"))) return openPop(el.dataset.bpOpen, el);
  if ((el = t("[data-bp-design]"))) { const d = designById(el.dataset.bpDesign); return setBack(o, { design: el.dataset.bpDesign, on: true }, `Back plate: ${d?.name || ""}`); }
  if ((el = t("[data-bp-group]"))) { backUI.group = el.dataset.bpGroup; refreshPop(o); $(".bp-pop-body").scrollTop = 0; return; }
  if ((el = t("[data-bp-step]"))) {
    const key = el.dataset.bpStep, [st, lo, hi] = STEPS[key];
    const v = key === "zoom" ? Math.round(clamp((+K.zoom || 1) * (+el.dataset.dir > 0 ? 1.25 : 0.8), lo, hi) * 1000) / 1000 : r2(clamp((+K[key] || 0) + st * +el.dataset.dir, lo, hi));
    return setBack(o, { [key]: key === "seed" ? v | 0 : v, on: true }, `Back plate ${BACK_OPTS[key === "seed" ? "seed" : key] || key}`);
  }
  if ((el = t("[data-bp-nudge]"))) {
    const [dx, dy] = el.dataset.bpNudge.split(",").map(Number), n = backUI.nudge;
    return setBack(o, { sx: clamp(K.sx + dx * n, -SHIFT_MAX, SHIFT_MAX), sy: clamp(K.sy + dy * n, -SHIFT_MAX, SHIFT_MAX), on: true }, "Back plate moved");
  }
  if ((el = t("[data-bp-zoom]"))) return setBack(o, { zoom: +el.dataset.bpZoom, on: true }, `Back plate zoom ${el.dataset.bpZoom}×`);
  if ((el = t("[data-bp-nudge-size]"))) { backUI.nudge = +el.dataset.bpNudgeSize; refreshPop(o); return; }
  if ((el = t("[data-bp-color]"))) return setBack(o, { color: el.dataset.bpColor.toUpperCase(), on: true }, `Back plate colour: ${nearestFilament(el.dataset.bpColor).name}`);
  if ((el = t("[data-bp-layers]"))) return setBack(o, { layers: +el.dataset.bpLayers, on: true }, "Back plate depth");
  if (!(el = t("[data-bp]"))) return;
  const act = el.dataset.bp;
  if (act === "prev" || act === "next") { const d = DESIGNS[(i + (act === "next" ? 1 : -1) + DESIGNS.length) % DESIGNS.length]; backUI.group = d.group; setBack(o, { design: d.id, on: true }, `Back plate: ${d.name}`); setTimeout(() => $("#bp-pop .bp-tile.on")?.scrollIntoView({ block: "nearest", inline: "nearest" }), 0); }
  else if (act === "shuffle") setBack(o, { seed: ((K.seed | 0) + 1 + Math.floor(Math.random() * 9998)) % 10000, on: true }, "New back plate variation");
  else if (act === "zoom-reset") setBack(o, { zoom: 1 }, "Back plate zoom reset");
  else if (act === "centre") setBack(o, { sx: 0, sy: 0 }, "Back plate centred");
  else if (act === "border") setBack(o, { border: !K.border }, K.border ? "Back plate border off" : "Back plate border on");
  else if (act === "info") setBack(o, K.info ? { info: false } : { info: true, on: true, ...(settings.backInfo || {}) }, K.info ? "Info box off" : "Info box on");
  else if (act === "turn-on") setBack(o, { on: true }, "Back plate on");
  else if (act === "look") { closePop(); sel = { objId: o.id, layerId: null }; refresh({ props: true }); if (panel.size === "full") setPanelSize("wide"); view.setView("bottom"); reframe(); }
  else if (act === "base-on") { o.base.on = true; o.base.height = Math.max(o.base.height, 1.6); commit("Base plate on"); refresh({ props: true }); renderBackPage(); }
  else if (act === "base-thicker") { const pr = project.print, sn = snapper(pr); o.base.height = sn(backDepth(K) + pr.layer); commit("Base thickened for the back plate"); refresh({ props: true }); renderBackPage(); }
});
function openBackPage() { openSection("back"); }

// ---------------- actions ----------------
// ---------------- workspaces: Logo design and Game design ----------------
// A workspace is a settings block (presets.js): plate, grid, detail, which
// sections show, the palette and the main export. The project remembers its own.
function recentre(old, key) {
  if (key === "h" || !isFinite(old)) return;
  const d = (project.plate[key] - old) / 2;
  for (const o of project.objects) { if (key === "w") o.x = r2(o.x + d); else o.y = r2(o.y + d); }
}
function setPlane(v) {
  const pl = project.plate, ow = pl.w, od = pl.d;
  pl.w = v; pl.d = v; pl.h = Math.max(5000, Math.min(Math.round(v * 0.4), 50000));
  recentre(ow, "w"); recentre(od, "d");
  view.setPlate(pl); commit(`Plane is ${v >= 1000 ? r2(v / 1000) + " m" : v + " mm"} square`); refresh({ props: true }); view.frame();
}
/** Show what the open project's workspace needs and hide what it doesn't. */
function applyMode() {
  const P = preset();
  document.body.dataset.mode = P.id;
  for (const b of $$("#rail [data-sec]")) b.hidden = !P.rail.includes(b.dataset.sec);
  for (const b of $$('#tabs [data-tab="back"], #ptabs [data-ptab="back"], #tools [data-act="back-page"]')) b.hidden = !P.rail.includes("back");
  if (!P.rail.includes("back") && (ptab === "back" || panel.sec === "back")) { ptab = "object"; if (panel.sec === "back") panel.sec = "props"; }
  view.previewMax = settings.preview === 0 ? 0 : Math.max(settings.preview || 0, P.preview);
  const chip = $("#status-mode"); if (chip) chip.textContent = P.id === "game" ? "GAME" : "LOGO";
  $$("[data-mode-pick]").forEach((b) => b.classList.toggle("on", b.dataset.modePick === P.id));
}
/** Start a new project in a workspace, from the title screen. */
async function startWorkspace(id) {
  settings.preset = id; saveSettings();
  await freshProject(id);
  showPage(null);
  status(`${PRESETS[id].name}: ${id === "game" ? "a 25 m plane in real sizes. Add › Starter items to begin." : "a 250 mm A1 plate. Open a logo to begin."}`);
  if (!store.get("stacklite.tour." + id, false)) setTimeout(() => startTour(id), 350);
}
/** Move the open project to another workspace; its objects stay. */
function switchWorkspace(id) {
  if (project.mode === id || (!project.mode && id === "logo")) return toast(`Already in ${PRESETS[id].name}`);
  project.mode = id; settings.preset = id; saveSettings();
  const big = project.objects.some((o) => { const wb = worldBounds(o, solveObject(o, project.print)); return wb && (wb.x1 - wb.x0 > 260 || wb.y1 - wb.y0 > 260); });
  const old = { w: project.plate.w, d: project.plate.d };
  applyModePlate();
  recentre(old.w, "w"); recentre(old.d, "d");
  view.setPlate(project.plate); applyMode();
  commit(`Switched to ${PRESETS[id].name}`); refresh({ props: true }); view.frame();
  if (id === "logo" && big) toast("Some objects are bigger than the A1 plate: select one and press Fit to plate to print it", 5000);
  if (!store.get("stacklite.tour." + id, false)) setTimeout(() => startTour(id), 350);
}

// ---------------- starter items ----------------
/** A starter item's mesh, welded and sitting on Z 0, ready for an object. */
function starterMesh(gen, colors) {
  const r = buildStarter(gen, colors);
  const w = weld(r.pos, r.tri);
  const tcol = new Uint8Array(w.keep.length);
  for (let k = 0; k < w.keep.length; k++) tcol[k] = r.tcol[w.keep[k]];
  return { geo: { pos: settle(w.pos), tri: w.tri }, colors: r.colors, tcol, info: { format: "Starter item" } };
}
function addStarter(type) {
  const S = STARTERS[type]; if (!S) return;
  const gen = starterGen(type);
  const o = newModelObject(S.name, starterMesh(gen));
  o.gen = gen;
  placeBeside(o, gen.size[0], gen.size[1]);
  // on a print plate, shrink it to fit; the game plane takes it at full size
  if (!isGame()) { const k = Math.min(1, (project.plate.w - 20) / gen.size[0], (project.plate.d - 20) / gen.size[1], (project.plate.h - 5) / gen.size[2]); o.scale = k >= 0.1 ? Math.floor(k * 100) / 100 : +k.toPrecision(2); }
  if (project.name === "Untitled" && !project.objects.length) project.name = S.name;
  project.objects.push(o); sel = { objId: o.id, layerId: null }; ptab = "object"; expanded.add(o.id); clearFaces();
  commit(`Added a ${S.name.toLowerCase()}`); refresh({ props: true }); view.frameSelection();
  status(`${S.name}: ${S.note} Change its size, bevel and detail under Object › Shape.`);
}
/** Rebuild a starter item after one of its settings changed. */
function rebuildStarter(o, msg) {
  const S = STARTERS[o.gen.type];
  const keep = o.mesh.colors.length >= S.colors.length ? o.mesh.colors.slice(0, S.colors.length) : null;
  const m = starterMesh(o.gen, keep);
  o.mesh = { geo: m.geo, colors: m.colors, tcol: m.tcol, tdel: null, groups: [], info: m.info };
  clearFaces();
  if (msg) commit(msg);
  refresh({ props: true });
}
function shapeSection(o) {
  const g = o.gen, S = STARTERS[g.type]; if (!S) return "";
  const n = (k, v, opts) => `<input class="num" type="number" inputmode="decimal" data-gen="${k}" value="${esc(v)}" step="${opts.step}" min="${opts.min ?? ""}" max="${opts.max ?? ""}"><span class="unit">${opts.unit ?? "mm"}</span>`;
  return sect(`SHAPE · ${esc(S.name.toUpperCase())}`,
    row("Width", n("size.0", r2(g.size[0]), { step: 50, min: 10 })) + row("Depth", n("size.1", r2(g.size[1]), { step: 50, min: 10 })) + row("Height", n("size.2", r2(g.size[2]), { step: 50, min: 10 })) +
    row("Bevel", `<input type="range" data-gen="bevel" min="0" max="${Math.round(Math.min(...g.size) * 0.2)}" step="1" value="${g.bevel}"><span class="unit">${r2(g.bevel)} mm</span>`, "Rounds off the edges") +
    row("Detail", seg("gen.detail", g.detail, [[1, "Low"], [2, "Medium"], [3, "High"], [4, "Ultra"]]), "More sides on round parts, more bumps on rocks") +
    `<div class="btns"><button class="btn" data-act="gen-shuffle" title="A new random variation">Shuffle</button><button class="btn" data-act="gen-reset">Reset shape</button></div>` +
    `<p class="note">${esc(S.note)} Sizes are before the Scale above. Changing the shape keeps its colours but drops faces you painted one by one.</p>`);
}
const arr = { cols: 3, rows: 1, gap: 0 };
function arraySection(o) {
  const b = solveObject(o, project.print).bounds;
  const unit = (v) => (v >= 1000 ? `${r2(v / 1000)} m` : `${r2(v)} mm`);
  return sect("MIRROR AND ARRAY", `<div class="btns"><button class="btn" data-act="mirror-copy" title="A mirrored copy placed beside it">Mirror copy</button></div>` +
    row("Columns", `<input class="num" type="number" data-arr="cols" value="${arr.cols}" min="1" max="30" step="1">`) +
    row("Rows", `<input class="num" type="number" data-arr="rows" value="${arr.rows}" min="1" max="30" step="1">`) +
    row("Gap", `<input class="num" type="number" data-arr="gap" value="${arr.gap}" step="${isGame() ? 50 : 1}"><span class="unit">mm</span>`, "Space between copies; 0 butts them edge to edge, good for floor and wall tiles") +
    `<div class="btns"><button class="btn primary" data-act="make-array">Make ${arr.cols * arr.rows - 1} cop${arr.cols * arr.rows - 1 === 1 ? "y" : "ies"}</button></div>` +
    (b ? `<p class="note">Copies step ${unit(b.w * o.scale + arr.gap)} across and ${unit(b.h * o.scale + arr.gap)} back.</p>` : ""));
}
/** Pick several objects, group them, copy them and nudge them, with big buttons for a touch screen. */
function selectSection() {
  const S = selObjs(), n = S.length, grouped = S.some((o) => o.group), oneGroup = n > 1 && S.every((o) => o.group && o.group === S[0].group);
  const btn = (act, label, title, cls = "") => `<button class="btn${cls}" data-act="${act}" title="${esc(title)}">${label}</button>`;
  return sect(n > 1 ? `SELECTION · ${n} OBJECTS` : "SELECT, GROUP AND MOVE",
    `<div class="btns">${btn("sel-add", pickAdd ? "Adding: on" : "Add to selection", "Taps on other objects add them to the selection (Shift-click does the same)", pickAdd ? " on" : "")}${btn("select-all", "Select all", "Ctrl A")}` +
      (n > 1 && !oneGroup ? btn("group", "Group", "Ctrl G: picks and moves together from now on", " primary") : "") + (grouped ? btn("ungroup", "Ungroup", "Ctrl Shift G") : "") +
      (n > 1 ? btn("duplicate", `Duplicate ${n}`, "Ctrl D: copies the lot beside it") + btn("delete-obj", `Delete ${n}`, "Delete", " danger") + btn("select-none", "Clear", "Esc") : "") + `</div>` +
    row("Nudge", `<div class="nudge">${btn("nudge-l", "←", "Arrow keys; Shift moves ten steps")}${btn("nudge-u", "↑", "Back")}${btn("nudge-d", "↓", "Forward")}${btn("nudge-r", "→", "Right")}${btn("turn-90", "⟲ 90°", "Turn the selection a quarter turn about its middle")}</div>`) +
    row("Step", seg("nudge", stepNow(), nudgeSteps())) +
    `<p class="note">${n > 1 ? (oneGroup ? "Grouped: a tap on any one picks them all." : "The move, turn and scale handles carry the whole selection.") + " Duplicate copies them beside the selection." : "Shift-click, or Add to selection, to pick more than one."} Keys: Ctrl G group, Ctrl Shift G ungroup, Ctrl D duplicate, Ctrl A all, arrows nudge.</p>`);
}
function copyOf(o, name) {
  const c = deserialize(serialize({ ...project, objects: [o] })).objects[0];
  c.id = newId("o"); c.layers.forEach((l) => (l.id = newId("l"))); c.name = name;
  return c;
}
let gslot = 0; // which colour the game palette repaints when no faces are picked
function paletteSection(o) {
  const n = isMesh(o) ? facesOf(o)?.n || 0 : 0;
  const target = !o ? "Select an object, then tap a colour." : isMesh(o) ? (n ? `Tap a colour to paint the ${n.toLocaleString()} picked faces.` : `Tap a colour to repaint colour ${Math.min(gslot, o.mesh.colors.length - 1) + 1} (marked below), or pick faces first.`) : curLayer() ? `Tap a colour for the layer ${esc(curLayer().name)}.` : "Pick a layer, then tap a colour.";
  return sect("GAME PALETTE", `<div class="swatches">${GAME_PALETTE.map((hex) => `<button title="${hex}" data-gpaint="${hex}" style="background:${hex}"></button>`).join("")}</div>` +
    row("Any colour", `<input type="color" data-gpaint-pick="1" value="#808080">`) + `<p class="note">${target} No slot limit here; swap counts still show in case you print it.</p>`);
}
function gamePaint(hex) {
  const o = curObj(); if (!o) return toast("Select an object first");
  hex = hex.toUpperCase();
  if (isMesh(o)) {
    if (facesOf(o)?.n) return paintFaces(o, hex);
    const i = Math.min(gslot, o.mesh.colors.length - 1), colors = o.mesh.colors.slice(); colors[i] = hex;
    o.mesh = { ...o.mesh, colors }; commit(`Colour ${i + 1} is now ${hex}`); return refresh({ props: true });
  }
  const l = curLayer(); if (!l) return toast("Pick a layer first");
  l.color = hex; l.name = nearestFilament(hex).name; commit(`${l.name} layer recoloured`); refresh({ props: true });
}

// ---------------- tutorial ----------------
const tour = { id: null, i: 0 };
function startTour(id = project.mode || "logo") {
  const P = PRESETS[id]; if (!P) return;
  showPage(null); closeMenus();
  tour.id = id; tour.i = 0; $("#tour").hidden = false; tourStep();
}
function tourStep() {
  const P = PRESETS[tour.id], st = P.tutorial[tour.i], box = $("#tour");
  $("#tour-kicker").textContent = `${P.name} · ${tour.i + 1} of ${P.tutorial.length}`;
  $("#tour-title").textContent = st.title; $("#tour-text").textContent = st.text;
  $("#tour-back").disabled = tour.i === 0;
  $("#tour-next").textContent = tour.i === P.tutorial.length - 1 ? "Done" : "Next";
  const el = $(st.at), ring = $("#tour-ring"), card = $("#tour-card");
  const r = el && !el.hidden && el.offsetParent !== null ? el.getBoundingClientRect() : null;
  if (r && r.width) {
    ring.hidden = false;
    Object.assign(ring.style, { left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px" });
  } else ring.hidden = true;
  // put the card on the side away from what it points at
  const H = innerHeight, below = !r || r.top + r.height / 2 < H / 2;
  card.style.top = below ? Math.min(H - 220, (r ? r.bottom : H * 0.3) + 18) + "px" : "";
  card.style.bottom = below ? "" : Math.min(H - 220, H - (r ? r.top : H * 0.6) + 18) + "px";
  box.dataset.id = tour.id;
}
function endTour(seen = true) { if (tour.id && seen) store.set("stacklite.tour." + tour.id, true); tour.id = null; $("#tour").hidden = true; }
$("#tour").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.id === "tour-skip") return endTour();
  if (b.id === "tour-back") { tour.i = Math.max(0, tour.i - 1); return tourStep(); }
  if (b.id === "tour-next") { if (tour.i >= PRESETS[tour.id].tutorial.length - 1) return endTour(); tour.i++; return tourStep(); }
});
addEventListener("resize", () => { if (tour.id) tourStep(); });

// ---------------- game export ----------------
function openGameExport() {
  if (!project.objects.some((o) => o.visible)) return toast("Nothing on the plane to export yet");
  const units = UNITS[settings.units] ? settings.units : "m";
  const fmts = [["glb", "GLB", "One file with colours. Unity (glTFast), Godot, Roblox, three.js, Babylon, Blender."], ["gltf", "glTF", "The same as GLB as readable text, one .gltf file."], ["obj", "OBJ + MTL", "Opens almost anywhere; colours ride in the .mtl beside it."], ["fbx", "FBX", "Unity, Unreal and Roblox Studio. ASCII FBX: Blender wants OBJ or GLB instead."], ["3mf", "3MF", "For printing in Bambu Studio, colours on slots."], ["stl", "STL", "One piece, no colours, for printing."]];
  const body = `<div class="fmt-list">${fmts.map(([k, l, d]) => `<button class="fmt" data-gx="${k}"><b>${l}</b><span>${d}</span></button>`).join("")}</div>` +
    `<div class="row"><label>Units</label><div class="ctl"><select id="gx-units">${Object.entries(UNITS).map(([k, u]) => `<option value="${k}" ${k === units ? "selected" : ""}>${esc(u.label)}</option>`).join("")}</select></div></div>` +
    `<p class="note">Y points up in the file, as every engine expects. Each object exports as its own mesh, with one material per colour, placed where it sits on the plane.${insideClaude() ? " Inside Claude, files come zipped." : ""}</p>`;
  openDlg("Export for games", body);
}
function openDlg(title, html) { $("#dlg .dlg-title").textContent = title; $("#dlg .dlg-body").innerHTML = html; $("#dlg").hidden = false; }
function closeDlg() { if ($("#dlg").hidden) return false; $("#dlg").hidden = true; return true; }
$("#dlg").addEventListener("click", (e) => {
  if (e.target.closest("[data-dlg-close]")) return closeDlg();
  const b = e.target.closest("[data-gx]"); if (!b) return;
  settings.units = $("#gx-units")?.value || "m"; saveSettings();
  closeDlg();
  const what = b.dataset.gx;
  doExport(what === "3mf" ? "3mf" : what === "stl" ? "stl" : what, { units: settings.units });
});

const ACTIONS = {
  "pick-logo"() { startWorkspace("logo"); }, "pick-game"() { startWorkspace("game"); },
  "mode-logo"() { switchWorkspace("logo"); }, "mode-game"() { switchWorkspace("game"); },
  "mode-switch"() { const to = isGame() ? "logo" : "game"; if (confirm(`Switch this project to ${PRESETS[to].name}? Its objects stay; the ${to === "game" ? "plate becomes a 25 m game plane" : "plane becomes your printer's plate"}.`)) switchWorkspace(to); },
  tour() { startTour(); }, "tour-logo"() { startTour("logo"); }, "tour-game"() { startTour("game"); },
  ...Object.fromEntries(STARTER_IDS.map((t) => ["starter-" + t, () => addStarter(t)])),
  "gen-shuffle"() { const o = curObj(); if (!o?.gen) return; o.gen.seed = ((o.gen.seed | 0) + 1) % 9999; rebuildStarter(o, "Shuffled the shape"); },
  "gen-reset"() { const o = curObj(); if (!o?.gen) return; o.gen = starterGen(o.gen.type); rebuildStarter(o, "Shape reset"); },
  "mirror-copy"() {
    const o = curObj(); if (!o) return;
    const b = solveObject(o, project.print).bounds; if (!b) return;
    const c = copyOf(o, o.name + " mirrored");
    c.mirror = !o.mirror; c.x = r2(o.x + b.w * o.scale + arr.gap); c.y = o.y;
    project.objects.push(c); sel = { objId: c.id, layerId: null }; expanded.add(c.id);
    commit("Mirrored copy"); refresh({ props: true });
  },
  "make-array"() {
    const o = curObj(); if (!o) return;
    const b = solveObject(o, project.print).bounds; if (!b) return;
    const cols = Math.max(1, Math.min(30, arr.cols | 0)), rows = Math.max(1, Math.min(30, arr.rows | 0));
    if (cols * rows < 2) return toast("Set more than one column or row");
    const sx = b.w * o.scale + arr.gap, sy = b.h * o.scale + arr.gap;
    const c0 = Math.cos((o.rot * Math.PI) / 180), s0 = Math.sin((o.rot * Math.PI) / 180);
    let made = 0;
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
      if (!r && !q) continue;
      const c = copyOf(o, `${o.name} ${r * cols + q + 1}`);
      // step along the object's own sides, so a turned tile still lines up
      c.x = r2(o.x + q * sx * c0 - r * sy * s0); c.y = r2(o.y + q * sx * s0 + r * sy * c0);
      project.objects.push(c); made++;
    }
    commit(`Arrayed ${o.name}: ${made} cop${made === 1 ? "y" : "ies"}`); refresh({ props: true }); checkPlate();
  },
  "export-game"() { openGameExport(); },
  "export-main"() { if (isGame()) openGameExport(); else doExport("3mf"); },
  async new() {
    if (project.objects.length && !settings.autosave && edits && !confirm("Start a new project? This one has changes that aren't saved.")) return;
    await freshProject(); status("New project");
  },
  async "new-go"() { await freshProject(); showPage(null); },
  projects() { showPage("projects"); },
  "back-page"() { openBackPage(); },
  "save-now"() { saveNow({ freshThumb: true }); },
  async "save-copy"() {
    if (!project.objects.length) return toast("Nothing on the plate to save yet");
    const nm = prompt("Name for the copy", project.name + " copy"); if (nm == null) return;
    await settleOpen();
    project.name = nm.trim() || project.name + " copy"; pid = null; edits = 1; lastThumb = 0;
    const ok = await saveNow({ quiet: true, freshThumb: true });
    if (ok) toast(`Saved a copy as “${project.name}”. You're working on the copy now.`, 4000);
  },
  "rename-project"() {
    const nm = prompt("Project name", project.name); if (nm == null || !nm.trim()) return;
    project.name = nm.trim(); commit("Renamed the project"); projChip();
  },
  open() { pickFile("#file-in"); },
  "open-project"() { pickFile("#file-in"); },
  async sample() { const fresh = curPage === "title"; showPage(null); if (fresh && (pid || project.objects.length)) await freshProject(); importSvgText(SAMPLE_SVG, APP_NAME + " logo"); },
  async continue() { const id = store.get("stacklite.last", null) || (await projects.list().catch(() => []))[0]?.id; if (id) openProject(id); },
  title() { showPage("title"); },
  settings() { showPage("settings"); },
  about() { showPage("about"); },
  "page-back"() { showPage(curPage === "projects" && cameFrom === "title" ? "title" : lastPage === "title" && !project.objects.length ? "title" : null); },
  "reset-settings"() { settings = { ...DEFAULTS }; saveSettings(); renderSettings(); toast("Settings reset"); },
  undo, redo,
  duplicate() {
    const S = selObjs(); if (!S.length) return;
    // game items (and any group) land beside the selection; a single logo steps down and right
    let dx = 10 * Math.max(1, project.plate.w / 250), dy = -dx;
    const b = selBounds(S);
    if ((isGame() || S.length > 1) && b) {
      const gap = isGame() ? 250 : 5, W = b.x1 - b.x0 + gap, D = b.y1 - b.y0 + gap;
      [dx, dy] = b.x1 + W <= project.plate.w ? [W, 0] : b.x0 - W >= 0 ? [-W, 0] : b.y0 - D >= 0 ? [0, -D] : [0, D];
    }
    const gmap = new Map();
    const copies = S.map((o) => {
      const c = copyOf(o, o.name + " copy"); c.x = r2(o.x + dx); c.y = r2(o.y + dy);
      if (o.group) { if (!gmap.has(o.group)) gmap.set(o.group, newId("g")); c.group = gmap.get(o.group); }
      return c;
    });
    project.objects.push(...copies);
    const prim = copies[S.findIndex((o) => o.id === sel.objId)] || copies[0];
    sel = { objId: prim.id, layerId: null }; msel = new Set(copies.map((c) => c.id).filter((id) => id !== prim.id)); keepMsel = true;
    copies.forEach((c) => expanded.add(c.id)); clearFaces();
    commit(S.length > 1 ? `Duplicated ${S.length} objects` : "Duplicated"); refresh({ props: true });
  },
  delete() { if (multi()) ACTIONS["delete-obj"](); else if (isMesh(curObj()) && curGroup()) ACTIONS["part-delete"](); else if (sel.layerId && !isMesh(curObj())) ACTIONS["layer-del"](); else ACTIONS["delete-obj"](); },
  "delete-obj"() {
    const S = selObjs(); if (!S.length) return;
    project.objects = project.objects.filter((x) => !S.includes(x)); sel = { objId: null, layerId: null }; msel.clear();
    commit(S.length > 1 ? `Deleted ${S.length} objects` : `Deleted ${S[0].name}`); refresh({ props: true });
  },
  "sel-add"() { pickAdd = !pickAdd; keepMsel = true; renderProps(); status(pickAdd ? "Tap other objects to add them to the selection; tap one again to drop it." : "Taps pick one object again."); },
  "select-all"() {
    const vis = project.objects.filter((o) => o.visible); if (!vis.length) return;
    if (!vis.some((o) => o.id === sel.objId)) sel = { objId: vis[0].id, layerId: null };
    sel.layerId = null; if (ptab === "layer") ptab = "object";
    msel = new Set(vis.map((o) => o.id).filter((id) => id !== sel.objId)); keepMsel = true; clearFaces();
    refresh({ props: true }); status(`${vis.length} object${vis.length === 1 ? "" : "s"} selected`);
  },
  "select-none"() { msel.clear(); pickAdd = false; sel = { objId: null, layerId: null }; clearFaces(); refresh({ props: true }); },
  group() {
    const S = selObjs(); if (S.length < 2) return toast("Pick two or more objects first: Shift-click, or Add to selection");
    const gid = newId("g"); S.forEach((o) => (o.group = gid)); keepMsel = true;
    commit(`Grouped ${S.length} objects`); refresh({ props: true });
  },
  ungroup() {
    const S = selObjs(), G = S.filter((o) => o.group); if (!G.length) return toast("Nothing in the selection is grouped");
    G.forEach((o) => delete o.group); msel = new Set(S.map((o) => o.id).filter((id) => id !== sel.objId)); keepMsel = true;
    commit(`Ungrouped ${G.length} objects`); refresh({ props: true });
  },
  "nudge-l"() { nudge(-1, 0); }, "nudge-r"() { nudge(1, 0); }, "nudge-u"() { nudge(0, 1); }, "nudge-d"() { nudge(0, -1); },
  "turn-90"() {
    const S = selObjs(); if (!S.length) return;
    const b = selBounds(S), cx = b ? (b.x0 + b.x1) / 2 : S[0].x, cy = b ? (b.y0 + b.y1) / 2 : S[0].y;
    for (const o of S) { const rx = o.x - cx, ry = o.y - cy; o.x = r2(cx - ry); o.y = r2(cy + rx); o.rot = ((((o.rot || 0) + 90 + 180) % 360) + 360) % 360 - 180; }
    keepMsel = true; commit(S.length > 1 ? `Turned ${S.length} objects 90°` : "Turned 90°"); refresh({ props: true });
  },
  center() { const o = curObj(); if (!o) return; o.x = project.plate.w / 2; o.y = project.plate.d / 2; commit("Centred"); refresh({ props: true }); },
  fit() {
    const o = curObj(); if (!o) return;
    const b = solveObject(o, project.print).bounds; if (!b) return;
    const k = Math.min((project.plate.w - 20) / b.w, (project.plate.d - 20) / b.h, isMesh(o) && b.d > 0 ? (project.plate.h - 5) / b.d : Infinity);
    o.scale = Math.max(0.001, k >= 0.1 ? Math.floor(k * 100) / 100 : +k.toPrecision(2)); o.rot = 0; o.x = project.plate.w / 2; o.y = project.plate.d / 2;
    commit("Fitted to the plate"); refresh({ props: true }); view.frameSelection();
  },
  "view-top"() { view.setView("top"); }, "view-bottom"() { view.setView("bottom"); }, "view-front"() { view.setView("front"); }, "view-right"() { view.setView("right"); }, "view-persp"() { view.setView("persp"); },
  ortho() { const on = view.camera !== view.ortho; view.useOrtho(on); $("#btn-ortho").classList.toggle("on", on); },
  "frame-sel"() { view.frameSelection(); }, "frame-all"() { view.frame(); },
  volume() { view.toggleVolume(!view.showVolume); },
  "add-menu"() { openMenu("add"); },
  "add-rect"() { addShape("Rectangle", [P.rectPath(40, 25)]); },
  "add-rounded"() { addShape("Rounded", P.roundRect(40, 25, 6)); },
  "add-circle"() { addShape("Circle", [P.circlePath(20)]); },
  "add-ring"() { addShape("Ring", P.diff([P.circlePath(20)], [P.circlePath(13)])); },
  "add-hex"() { addShape("Hexagon", [P.polyPath(6, 20, 0)]); },
  "add-star"() { addShape("Star", [P.polyPath(5, 22, Math.PI / 2, 9)]); },
  "add-heart"() { addShape("Heart", [P.heartPath(40)]); },
  "add-text"() { addText(false); },
  "use-bands"() { const o = curObj(); if (!o) return; o.stackMode = "bands"; applyStackStyle(o, o.stackStyle || settings.style); commit("Stacked in bands"); refresh({ props: true }); },
  "fit-colours"() {
    const n = fitColours(settings.maxColors || 4);
    commit(n ? `Merged ${n} colour${n > 1 ? "s" : ""} to fit ${settings.maxColors || 4} slots` : "Already fits");
    refresh({ props: true });
  },
  "layer-split"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    const pieces = P.shapes(movedPaths(l)).map((sh) => P.fromMM([sh.outer, ...sh.holes])).map((p) => P.normalize(p)).filter((p) => P.area(p) > 0.01);
    if (pieces.length < 2) return toast("That colour is a single piece");
    pieces.sort((a, b) => P.area(b) - P.area(a));
    const at = o.layers.indexOf(l);
    const made = pieces.map((paths, k) => { const c = newLayer({ ...l, id: undefined, text: undefined, name: `${l.name} ${k + 1}`, paths, dx: 0, dy: 0, rot: 0, scale: 1 }); c.id = newId("l"); return c; });
    o.layers.splice(at, 1, ...made);
    sel.layerId = made[0].id; expanded.add(o.id);
    commit(`Split ${l.name} into ${made.length} pieces`); refresh({ props: true });
    toast("Click a piece in the view, or pick it in the outliner, to edit it on its own", 4200);
  },
  "layer-join"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    // the run of neighbouring layers in this colour (pieces split from one layer sit together)
    const hex = l.color.toUpperCase(); let i0 = o.layers.indexOf(l), i1 = i0;
    while (i0 > 0 && o.layers[i0 - 1].color.toUpperCase() === hex) i0--;
    while (i1 < o.layers.length - 1 && o.layers[i1 + 1].color.toUpperCase() === hex) i1++;
    const same = o.layers.slice(i0, i1 + 1);
    if (same.length < 2) return toast("No neighbouring pieces of this colour to join");
    const keep = same[0];
    keep.paths = P.union(same.flatMap((x) => movedPaths(x))); Object.assign(keep, { dx: 0, dy: 0, rot: 0, scale: 1, text: undefined, name: nearestFilament(keep.color).name }); touch(keep);
    o.layers = o.layers.filter((x) => x === keep || !same.includes(x));
    sel.layerId = keep.id; commit(`Joined ${same.length} layers into ${keep.name}`); refresh({ props: true });
  },
  "layer-move-reset"() { const l = curLayer(); if (!l) return; Object.assign(l, { dx: 0, dy: 0, rot: 0, scale: 1 }); commit("Move reset"); refresh({ props: true }); },
  "add-text-here"() { if (!curObj()) { toast("Select an object first, then add text on it"); return; } if (isMesh(curObj())) { toast("Text goes on flat logos for now. Add it as its own object (T) and place it on the model."); return; } addText(true); },
  // 3D models
  "faces-all"() { const o = curObj(); if (!isMesh(o)) return; const m = o.mesh; setFaces(o, [...Array(m.tcol.length).keys()].filter((t) => !(m.tdel && m.tdel[t]))); refresh({ props: true }); },
  "faces-none"() { clearFaces(); refresh({ props: true }); },
  "faces-invert"() { const o = curObj(); if (!isMesh(o)) return; const f = faceSet(o), m = o.mesh; for (let t = 0; t < f.set.length; t++) f.set[t] = f.set[t] || (m.tdel && m.tdel[t]) ? 0 : 1; recountFaces(); refresh({ props: true }); },
  "faces-grow"() { const o = curObj(); if (!isMesh(o) || !facesOf(o)?.n) return; growSet(o.mesh, fsel.set); recountFaces(); refresh({ props: true }); },
  "faces-up"() { const o = curObj(); if (!isMesh(o)) return; setFaces(o, selectFacing(o.mesh, 1, 20)); refresh({ props: true }); status(`${fsel.n.toLocaleString()} faces point up`); },
  "faces-group"() {
    const o = curObj(); if (!isMesh(o)) return;
    const tris = selectedTris(o); if (!tris.length) return;
    const m = o.mesh;
    dropFromGroups(m, fsel.set);
    const g = { id: newId("g"), name: `Part ${m.groups.length + 1}`, tris, dx: 0, dy: 0, dz: 0, rot: 0, scale: 1, visible: true };
    m.groups = [...m.groups, g];
    sel.layerId = g.id; ptab = "layer"; expanded.add(o.id);
    commit(`Made ${g.name} from ${tris.length.toLocaleString()} faces`); refresh({ props: true });
  },
  "faces-delete"() {
    const o = curObj(); if (!isMesh(o)) return;
    const tris = selectedTris(o); if (!tris.length) return;
    deleteFaces(o, tris); clearFaces(); sel.layerId = null;
    if (!project.objects.includes(o)) return;
    commit(`Deleted ${tris.length.toLocaleString()} faces`); refresh({ props: true });
  },
  "faces-restore"() { const o = curObj(); if (!isMesh(o) || !o.mesh.tdel) return; o.mesh.tdel = null; commit("Deleted faces brought back"); refresh({ props: true }); },
  "faces-split"() {
    const o = curObj(); if (!isMesh(o)) return;
    const tris = selectedTris(o); if (!tris.length) return;
    if (tris.length === o.mesh.tcol.length - (o.mesh.tdel ? o.mesh.tdel.reduce((a, v) => a + v, 0) : 0)) return toast("That's the whole model");
    const piece = splitOff(o, tris, `${o.name} piece`);
    clearFaces(); sel = { objId: piece.id, layerId: null }; ptab = "object"; expanded.add(piece.id);
    commit(`Split ${tris.length.toLocaleString()} faces off as ${piece.name}`); refresh({ props: true });
  },
  "faces-floor"() {
    const o = curObj(); if (!isMesh(o)) return;
    const nrm = averageNormal(o.mesh, selectedTris(o)); if (!nrm) return;
    o.mesh.geo = rotateGeo(o.mesh.geo, nrm, [0, 0, -1]);
    commit("Turned so the picked faces sit on the plate"); refresh({ props: true });
  },
  "model-turn-x"() { const o = curObj(); if (!isMesh(o)) return; o.mesh.geo = rotateGeo(o.mesh.geo, [0, 0, 1], [0, -1, 0]); commit("Tipped forward 90°"); refresh({ props: true }); },
  "model-turn-y"() { const o = curObj(); if (!isMesh(o)) return; o.mesh.geo = rotateGeo(o.mesh.geo, [0, 0, 1], [1, 0, 0]); commit("Rolled sideways 90°"); refresh({ props: true }); },
  "model-back"() { sel.layerId = null; ptab = "object"; refresh({ props: true }); },
  "part-reset"() { const g = curGroup(); if (!g) return; Object.assign(g, { dx: 0, dy: 0, dz: 0, rot: 0, scale: 1 }); commit("Part move reset"); refresh({ props: true }); },
  "part-select"() { const o = curObj(), g = curGroup(); if (!g) return; setFaces(o, g.tris); refresh({ props: true }); },
  "part-ungroup"() { const o = curObj(), g = curGroup(); if (!g) return; o.mesh.groups = o.mesh.groups.filter((x) => x !== g); sel.layerId = null; ptab = "object"; setFaces(o, g.tris); commit(`${g.name} put back into the model`); refresh({ props: true }); },
  "part-delete"() { const o = curObj(), g = curGroup(); if (!g) return; deleteFaces(o, g.tris); clearFaces(); sel.layerId = null; ptab = "object"; if (!project.objects.includes(o)) return; commit(`Deleted ${g.name}`); refresh({ props: true }); },
  "part-split"() {
    const o = curObj(), g = curGroup(); if (!g) return;
    const piece = splitOff(o, g.tris, g.name);
    clearFaces(); sel = { objId: piece.id, layerId: null }; ptab = "object"; expanded.add(piece.id);
    commit(`${g.name} split off as its own object`); refresh({ props: true });
  },
  // layer tools
  "layer-up"() { moveLayer(1); }, "layer-down"() { moveLayer(-1); },
  "layer-merge"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    const i = o.layers.indexOf(l); if (i <= 0) return;
    const below = o.layers[i - 1];
    below.paths = P.union(below.paths, l.paths); touch(below);
    o.layers.splice(i, 1); sel.layerId = below.id; commit(`Merged into ${below.name}`); refresh({ props: true });
  },
  "layer-dup"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    const c = newLayer({ ...l, id: undefined, name: l.name + " copy", paths: l.paths.map((p) => p.slice()), text: l.text ? { ...l.text } : undefined }); c.id = newId("l");
    o.layers.splice(o.layers.indexOf(l) + 1, 0, c); sel.layerId = c.id; commit("Layer duplicated"); refresh({ props: true });
  },
  "layer-outline"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    const ring = P.diff(P.offset(l.paths, 1.2), l.paths);
    const c = newLayer({ name: "Outline", color: "#FFFFFF", paths: ring, h: l.h, z: l.z });
    o.layers.splice(o.layers.indexOf(l) + 1, 0, c); sel.layerId = c.id; commit("Outline layer added: 1.2 mm ring"); refresh({ props: true });
  },
  "layer-del"() {
    const o = curObj(), l = curLayer(); if (!o || !l) return;
    if (o.layers.length === 1) return ACTIONS["delete-obj"]();
    o.layers = o.layers.filter((x) => x !== l); sel.layerId = null; ptab = "object"; commit(`Deleted layer ${l.name}`); refresh({ props: true });
  },
  "snap-layer"() { const l = curLayer(); if (!l) return; const f = nearestFilament(l.color); l.color = f.hex; l.name = f.name; commit(`Snapped to ${f.name}`); refresh({ props: true }); },
  "snap-all"() {
    for (const o of project.objects) { for (const l of o.layers) { const f = nearestFilament(l.color); l.color = f.hex; l.name = f.name; } o.base.color = nearestFilament(o.base.color).hex; if (isMesh(o)) o.mesh = { ...o.mesh, colors: o.mesh.colors.map((c) => nearestFilament(c).hex) }; }
    commit("Every colour snapped to the nearest filament"); refresh({ props: true });
  },
  "merge-similar"() { const o = curObj(); if (!o) return; const n = mergeSimilar(o, 12); commit(n ? `Merged ${n} near-duplicate colour${n > 1 ? "s" : ""}` : "No colours close enough to merge"); refresh({ props: true }); },
  "load-palette"() { pickFile("#palette-in"); },
  "palette-from-layers"() { const o = curObj(); if (!o) return; importOpts().palette = o.layers.map((l) => l.color); renderProps(); },
  "reload-colors"() { reloadColors(); },
  "side-close"() { setPanelSize("closed"); },
  "side-smaller"() { setPanelSize(PANEL_SIZES[Math.max(0, PANEL_SIZES.indexOf(panel.size) - 1)]); },
  "side-bigger"() { setPanelSize(PANEL_SIZES[Math.min(3, PANEL_SIZES.indexOf(panel.size) + 1)]); },
  "side-full"() { setPanelSize(panel.size === "full" ? (panelLast !== "full" ? panelLast : "dock") : "full"); },
  "export-3mf"() { doExport("3mf"); }, "export-stl"() { doExport("stl"); }, "export-stl-colors"() { doExport("stl-colors"); },
  "export-svg"() { doExport("svg"); }, "export-bundle"() { doExport("bundle"); }, "save-project"() { doExport("project"); },
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && !b.closest("#outliner") && ACTIONS[b.dataset.act]) { closeMenus(); ACTIONS[b.dataset.act](); return; }
  const t = e.target.closest("[data-tool]"); if (t) { setTool(t.dataset.tool); return; }
  const tab = e.target.closest("[data-tab]"); if (tab) { openSection(tab.dataset.tab); return; }
  const pt = e.target.closest("[data-ptab]"); if (pt) { openSection(pt.dataset.ptab); return; }
  const rs = e.target.closest("#rail [data-sec]"); if (rs) { openSection(rs.dataset.sec, { toggle: true }); return; }
  const mb = e.target.closest(".menu > button");
  if (mb) { const m = mb.parentElement; const open = m.classList.contains("open"); closeMenus(); if (!open) m.classList.add("open"); return; }
  if (!e.target.closest(".menu")) closeMenus();
});
$$(".menu > button").forEach((b) => b.addEventListener("pointerenter", () => { if ($(".menu.open") && !b.parentElement.classList.contains("open")) { closeMenus(); b.parentElement.classList.add("open"); } }));
function closeMenus() { $$(".menu.open").forEach((m) => m.classList.remove("open")); }
function openMenu(name) { closeMenus(); $(`.menu[data-menu="${name}"]`)?.classList.add("open"); }
// picking in the outliner on a small screen jumps to that thing's settings
function mobileSheet(which) { if (which === "props" && panel.sec === "outliner" && !$("#app").classList.contains("big")) openSection(ptab); }

// ---------------- right rail and side panel ----------------
// The rail on the right opens one section at a time. The open section can sit beside the
// model, take most of the screen, or all of it; the model reframes itself to the space left.
const SEC_TITLE = { model: "Model", outliner: "Outliner", object: "Object", layer: "Layer", colors: "Colours", print: "Print", back: "Back plate" };
const portraitPanel = () => matchMedia("(max-width: 599px) and (orientation: portrait)").matches;
const railKey = () => panel.size === "closed" ? "model" : panel.sec === "props" ? ptab : panel.sec;
const backShown = () => panel.sec === "back" && panel.size !== "closed";
function syncRail() {
  const k = railKey();
  $$("#rail [data-sec]").forEach((b) => { const on = b.dataset.sec === k; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const t = $("#side-title"); if (t) t.textContent = SEC_TITLE[panel.sec === "props" ? ptab : panel.sec] || "";
  const full = $("#side [data-act=side-full]"); if (full) { full.classList.toggle("on", panel.size === "full"); full.title = panel.size === "full" ? "Show the model again" : "Fill the screen (hides the model for now)"; }
  const big = $("#side [data-act=side-bigger]"); if (big) big.disabled = panel.size === "full";
}
function panelLayout() {
  const app = $("#app"), W = app.clientWidth, H = app.clientHeight;
  app.classList.toggle("big", W >= 1100 && H >= 640);
  app.dataset.side = panel.size;
  $("#side").dataset.sec = panel.sec;
  const rail = $("#rail").offsetWidth || 52;
  if (panel.size === "closed") { app.style.setProperty("--side-h", "0px"); app.style.setProperty("--side-w", "0px"); }
  else if (portraitPanel()) {
    const avail = H - 64, lo = Math.min(180, avail * 0.4), hi = Math.max(lo, avail - 140);
    const dock = clamp(panel.h || Math.round(avail * 0.48), lo, hi);
    app.style.setProperty("--side-h", Math.round(panel.size === "wide" ? Math.max(dock, avail * 0.72) : dock) + "px");
  } else {
    const avail = W - 44 - rail, lo = Math.min(260, avail * 0.4), hi = Math.max(lo, avail - 180);
    const dock = clamp(panel.w || (W >= 1100 ? 360 : Math.round(avail * 0.5)), lo, hi);
    app.style.setProperty("--side-w", Math.round(panel.size === "wide" ? Math.max(dock, avail * 0.7) : dock) + "px");
  }
  syncRail();
}
/** After the panel moves, fit the model (or the plate) into what's left of the view. */
function reframe(delay = 260) {
  clearTimeout(reframeTimer);
  reframeTimer = setTimeout(() => { view.resize(); if (panel.size === "full" || curPage) return; curObj() ? view.frameSelection() : view.frame(); }, delay);
}
function savePanel() { store.set("stacklite.panel", { sec: panel.sec === "back" ? "props" : panel.sec, size: panel.size, w: panel.w, h: panel.h }); }
function setPanelSize(size) {
  if (size === panel.size) return;
  panel.size = size;
  if (size !== "closed") panelLast = size;
  panelLayout(); reframe(); savePanel();
  if (backShown()) renderBackPage({ keepPop: true });
}
/** Open a section from the rail: model, outliner, object, layer, colors, print or back. */
function openSection(key, { toggle = false } = {}) {
  if (key === "model") return setPanelSize(panel.size === "closed" ? panelLast : "closed");
  if (toggle && key === railKey()) return setPanelSize("closed");
  const prev = panel.sec, wasClosed = panel.size === "closed";
  if (key === "outliner" || key === "back") panel.sec = key;
  else { panel.sec = "props"; ptab = key; }
  // the back plate is drawn on the underside: turn the model over while it's open, and put the view back after
  if (panel.sec === "back" && prev !== "back") { savedCam = view.saveCam(); view.setView("bottom"); }
  else if (prev === "back" && panel.sec !== "back" && savedCam) { view.restoreCam(savedCam); savedCam = null; }
  if (wasClosed) { panel.size = panelLast || "dock"; }
  panelLayout();
  if (panel.sec === "props") renderProps();
  if (panel.sec === "back") {
    const c = curObj();
    if (!backUI.objId || !project.objects.some((o) => o.id === backUI.objId) || backable(c)) backUI.objId = backable(c) ? c.id : null;
    backUI.open = null; $("#bp-pop").hidden = true;
    renderBackPage();
  }
  if (wasClosed || panel.sec === "back" || prev === "back") reframe();
  savePanel();
}
// drag the panel's edge to size it; let go near the edge to hide it
{
  const grip = $("#side-grip");
  let drag = null;
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const r = $("#app").getBoundingClientRect(), side = $("#side").getBoundingClientRect();
    drag = { portrait: portraitPanel(), r, side, size: panel.size };
    $("#app").classList.add("dragging");
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (drag.size !== "dock") { panel.size = "dock"; panelLast = "dock"; drag.size = "dock"; $("#app").dataset.side = "dock"; }
    if (drag.portrait) { panel.h = Math.round(drag.side.bottom - e.clientY); $("#app").style.setProperty("--side-h", Math.max(60, panel.h) + "px"); }
    else { panel.w = Math.round(drag.side.right - e.clientX); $("#app").style.setProperty("--side-w", Math.max(60, panel.w) + "px"); }
    syncRail();
  });
  const end = () => {
    if (!drag) return;
    const small = drag.portrait ? panel.h < 120 : panel.w < 170;
    $("#app").classList.remove("dragging"); drag = null;
    if (small) { panel.w = panel.h = 0; panel.size = "closed"; }
    panelLayout(); reframe(60); savePanel();
    if (backShown()) renderBackPage({ keepPop: true });
  };
  grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  grip.addEventListener("dblclick", () => setPanelSize(panel.size === "wide" ? "dock" : "wide"));
}
// the back plate page lays itself out for the room the panel gives it
new ResizeObserver(([en]) => {
  const pg = $("#page-back"), { width: w, height: h } = en.contentRect;
  if (!w || !h) return;
  const row = w >= 700 && w / h >= 1.05;
  pg.classList.toggle("row", row);
  pg.style.setProperty("--bp-prev", Math.round(row ? Math.min(w - 440, h - 96) : Math.min(w - 32, h * 0.52, 620)) + "px");
}).observe($("#page-back"));
window.addEventListener("resize", () => panelLayout());
panelLayout();

function setTool(t) {
  if (t === "brush" && !isMesh(curObj())) { toast("Select a 3D model first, then brush over it to pick faces"); t = "select"; }
  if (t !== "brush" && mopts.mode === "brush") mopts.mode = "piece";
  tool = t; view.setTool(t);
  $$("#tools [data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  const tips = { select: "Select: click an object, click again for the layer under the pointer", move: "Move: drag the arrows to slide on the plate", rotate: "Rotate: drag the ring to turn around Z", scale: "Scale: drag a handle to resize evenly", brush: "Brush: drag over the model to pick faces; Alt-drag rubs out, right-drag pans", measure: "Measure: click two points" };
  status(tips[t] || "");
  if ((t === "move" || t === "rotate" || t === "scale") && !curObj()) toast("Select an object first");
}
function liveTransformFields(o) {
  if (ptab !== "object") return;
  const set = (b, v) => { const el = $(`#props [data-bind="${b}"]`); if (el && document.activeElement !== el) el.value = v; };
  set("obj.x", r2(o.x)); set("obj.y", r2(o.y)); set("obj.rot", r2(o.rot)); set("obj.scalePct", r2(o.scale * 100));
  const b = solveObject(o, project.print).bounds;
  if (b) { set("size.w", r2(b.w * o.scale)); set("size.h", r2(b.h * o.scale)); }
}
function moveLayer(dir) {
  const o = curObj(), l = curLayer(); if (!o || !l) return;
  const i = o.layers.indexOf(l), j = i + dir; if (j < 0 || j >= o.layers.length) return;
  [o.layers[i], o.layers[j]] = [o.layers[j], o.layers[i]];
  commit(dir > 0 ? "Layer moved up" : "Layer moved down"); refresh({ props: true });
}
function addShape(name, paths) {
  const f = FILAMENTS[(project.objects.length * 5 + 10) % FILAMENTS.length];
  const o = newObject(name, [{ name: f.name, color: f.hex, paths: P.normalize(paths) }], project.plate);
  o.layers[0].h = 3; o.base.on = false; o.stackStyle = "";
  placeNew(o);
  project.objects.push(o); sel = { objId: o.id, layerId: null }; ptab = "object"; expanded.add(o.id);
  commit(`Added ${name.toLowerCase()}`); refresh({ props: true });
}
async function textPaths(t) {
  const font = await loadFont(t.font, project);
  return P.transform(layoutText(font, t), (x, y) => [x + (+t.x || 0), y + (+t.y || 0)]);
}
async function rebuildText(o, l, commitMsg, rerender = false) {
  if (!o || !l || !l.text) return;
  const seq = (l._tseq = (l._tseq || 0) + 1);
  let paths;
  try { paths = await textPaths(l.text); }
  catch (err) { console.error(err); toast("Couldn't set the text: " + (err.message || err), 4500); return; }
  if (seq !== l._tseq) return;
  l.paths = paths; touch(l);
  if (o.autoName) {
    const nm = String(l.text.str || "").split("\n").find((x) => x.trim())?.trim().slice(0, 28) || "Text";
    if (project.name === "Untitled" || project.name === o.name) project.name = nm;
    o.name = nm;
  }
  if (commitMsg) { commit(commitMsg); refresh({ props: rerender }); }
  else { view.sync(project, sel); outliner(); hud(); checkPlate(); stats(); }
}
async function addText(onObj) {
  const target = onObj ? curObj() : null;
  const t = defaultText();
  let paths;
  try { busy("Loading the font…"); paths = await textPaths(t); }
  catch (err) { console.error(err); toast("Couldn't add text: " + (err.message || err), 4500); return; }
  finally { busy(null); }
  if (!target) {
    const o = newObject("Text", [{ name: "Text", color: "#FFFFFF", paths }], project.plate);
    const l = o.layers[0];
    l.text = t; l.h = 1.2; o.autoName = true;
    Object.assign(o.base, { on: true, shape: "rounded", margin: 4, radius: 3, height: 1.6, color: "#1A1A1A" });
    o.stackStyle = "";
    placeNew(o);
    project.objects.push(o); sel = { objId: o.id, layerId: l.id }; ptab = "layer"; expanded.add(o.id);
    commit("Added text");
  } else {
    const o = target, solved = solveObject(o, project.print), b = solved.bounds;
    if (b) {
      // fit the words inside the logo and put them in the middle of it
      const w = P.bounds(paths)?.w || 1;
      const fit = (b.w * 0.7) / w;
      if (fit < 1) { t.size = Math.max(2, Math.round(t.size * fit * 2) / 2); paths = await textPaths(t); }
      t.x = r2(((b.x0 + b.x1) / 2) * (o.mirror ? -1 : 1)); t.y = r2((b.y0 + b.y1) / 2);
      paths = await textPaths(t);
    }
    let top = 0, big = null;
    for (const part of solved.parts) if (part.kind === "layer") top = Math.max(top, part.z0 + part.h - solved.baseTop);
    for (const l of o.layers) if (!big || P.area(l.paths) > P.area(big.paths)) big = l;
    // reuse a colour already on the plate when one stands out enough, so text doesn't take another AMS slot
    const bg = big ? luminance(big.color) : 0;
    const have = [...new Set(project.objects.flatMap((x) => [...x.layers.map((q) => q.color.toUpperCase()), x.base.color.toUpperCase()]))];
    const reuse = have.map((h) => [h, Math.abs(luminance(h) - bg)]).sort((a, b) => b[1] - a[1])[0];
    const color = reuse && reuse[1] > 0.35 ? reuse[0] : bg > 0.35 ? "#1A1A1A" : "#FFFFFF";
    // the letters run from the base up past the top, so every spot keeps one colour and nothing floats
    const l = newLayer({ name: "Text", color, paths, z: 0, h: r2(Math.max(0.6, top) + 0.6), text: t });
    o.layers.push(l); sel = { objId: o.id, layerId: l.id }; ptab = "layer"; expanded.add(o.id);
    commit(`Added text on ${o.name}`);
  }
  showPage(null);
  refresh({ props: true });
  view.frameSelection();
  setTimeout(() => { const ta = $("#text-str"); if (ta && !matchMedia("(pointer: coarse)").matches) { ta.focus(); ta.select(); } }, 0);
}
$("#font-in").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const l = curLayer(); if (!l?.text) return;
  try {
    busy("Reading the font…");
    const font = await readFontFile(f);
    if (font.data && font.data.length < 1_600_000) { project.fonts ||= {}; project.fonts[font.id] = { name: font.name, data: font.data }; }
    else toast("That font is too big to save in the project; it works until you reload", 4500);
    l.text.font = font.id;
    await rebuildText(curObj(), l, `Font: ${font.name}`, true);
  } catch (err) { toast("Couldn't use that font: " + (err.message || err), 5000); }
  finally { busy(null); }
});
/** Merge the closest colours (smaller area into larger) until at most `max` remain on the plate. */
function fitColours(max) {
  let merged = 0;
  for (let guard = 0; guard < 64; guard++) {
    const area = new Map();
    for (const o of project.objects) if (o.visible) for (const part of solveObject(o, project.print).parts) {
      const k = part.color.toUpperCase(); area.set(k, (area.get(k) || 0) + (part.kind === "mesh" ? part.area * 0.25 : P.area(part.paths)));
    }
    const cols = [...area.keys()];
    if (cols.length <= max) break;
    let best = null, bd = Infinity;
    for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
      const d = hexDelta(cols[i], cols[j]) * Math.sqrt(Math.min(area.get(cols[i]), area.get(cols[j])) + 1);
      if (d < bd) { bd = d; best = [cols[i], cols[j]]; }
    }
    const [a, b] = best, keep = area.get(a) >= area.get(b) ? a : b, drop = keep === a ? b : a;
    for (const o of project.objects) {
      for (const l of o.layers) if (l.color.toUpperCase() === drop) { l.color = keep; l.name = nearestFilament(keep).name; }
      if (o.base.color.toUpperCase() === drop) o.base.color = keep;
      if (isMesh(o) && o.mesh.colors.some((c) => c.toUpperCase() === drop)) o.mesh = { ...o.mesh, colors: o.mesh.colors.map((c) => (c.toUpperCase() === drop ? keep : c)) };
    }
    merged++;
  }
  // neighbouring layers that now share a colour become one
  for (const o of project.objects) {
    for (let i = o.layers.length - 1; i > 0; i--) {
      const a = o.layers[i - 1], b = o.layers[i];
      if (a.color.toUpperCase() !== b.color.toUpperCase() || a.text || b.text) continue;
      a.paths = P.union(movedPaths(a), movedPaths(b)); a.h = Math.max(a.h, b.h);
      Object.assign(a, { dx: 0, dy: 0, rot: 0, scale: 1 }); touch(a);
      o.layers.splice(i, 1);
      if (sel.layerId === b.id) sel.layerId = a.id;
    }
  }
  return merged;
}
/** Put a new item to the right of what's already on the plane, wrapping to a new row. */
function placeBeside(o, w, d) {
  const pl = project.plate, gap = Math.max(10, pl.w / 50);
  const boxes = project.objects.filter((x) => x.visible).map((x) => worldBounds(x, solveObject(x, project.print))).filter(Boolean);
  if (!boxes.length) { o.x = pl.w / 2; o.y = pl.d / 2; return; }
  const last = boxes[boxes.length - 1], cy = (last.y0 + last.y1) / 2;
  const row = boxes.filter((b) => b.y0 <= cy && b.y1 >= cy);
  const right = Math.max(...row.map((b) => b.x1));
  if (right + gap + w <= pl.w) { o.x = right + gap + w / 2; o.y = Math.max(d / 2, Math.min(pl.d - d / 2, cy)); return; }
  const front = Math.min(...row.map((b) => b.y0));
  if (front - gap - d >= 0) { o.x = gap + w / 2; o.y = front - gap - d / 2; return; }
  placeNew(o);
}
function placeNew(o) {
  const n = project.objects.length;
  const step = 12 * Math.max(1, project.plate.w / 250); // 12 mm on a print plate, 12 cm on the game plane
  o.x = project.plate.w / 2 + (n % 3) * step * (n ? 1 : 0);
  o.y = project.plate.d / 2 - (n % 3) * step * (n ? 1 : 0);
}
function mergeSimilar(o, tol) {
  let merged = 0;
  for (let i = 0; i < o.layers.length; i++) for (let j = i + 1; j < o.layers.length; j++) {
    if (hexDelta(o.layers[i].color, o.layers[j].color) < tol) {
      o.layers[i].paths = P.union(o.layers[i].paths, o.layers[j].paths); touch(o.layers[i]);
      o.layers.splice(j, 1); j--; merged++;
    }
  }
  return merged;
}

// ---------------- import ----------------
function pickFile(sel) { const i = $(sel); i.value = ""; i.click(); }
$("#file-in").addEventListener("change", (e) => { const all = [...e.target.files]; const f = all.find((x) => !/\.mtl$/i.test(x.name)) || all[0]; if (f) importFile(f, all); });
$("#palette-in").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const pal = parsePalette(await f.text());
  if (!pal.length) return toast("No colours found in that file");
  const o = importOpts(); o.palette = pal; o.palMode = "mine"; renderProps(); toast(`${pal.length} colours loaded`);
});
async function importFile(file, all = [file]) {
  const fresh = curPage === "title" && !/\.json$/i.test(file.name);
  showPage(null);
  if (fresh && (pid || project.objects.length)) await freshProject();
  const name = file.name.replace(/\.[^.]+$/, "") || "Logo";
  try {
    if (/\.(stl|obj|3mf)$/i.test(file.name)) return await importModel(file, all);
    if (/\.mtl$/i.test(file.name)) throw new Error("pick the .obj file together with its .mtl");
    if (/\.json$/i.test(file.name) || file.type === "application/json") {
      const text = await file.text();
      await settleOpen();
      openProjectData(text, null);
      if (project.name === "Untitled") { project.name = name; projChip(); }
      status(`Opened ${file.name}. It's saved in Projects now too.`); return;
    }
    if (/\.svg$/i.test(file.name) || file.type === "image/svg+xml") return importSvgText(await file.text(), name);
    busy("Reading the picture…");
    const img = await fileToImage(file);
    const dataURL = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
    const opts = defaultImportOpts();
    const o = await traceToObject(img, opts, name);
    o.src = { kind: "image", name: file.name, dataURL };
    o.importOpts = opts;
    addImported(o);
  } catch (err) {
    console.error(err);
    toast("Couldn't import that file: " + (err.message || err), 5000);
  } finally { busy(null); }
}
function rasterOpts(opts) {
  const palette = opts.palMode === "mine" ? opts.palette : opts.palMode === "filament" ? FILAMENTS.map((f) => f.hex) : null;
  return { colors: opts.colors, palette: palette && palette.length ? palette : null, removeBg: opts.removeBg === "yes" ? true : opts.removeBg === "no" ? false : "auto",
    clean: opts.clean, detail: opts.detail, smooth: opts.smooth, widthMm: opts.widthMm, maxColors: opts.maxColors ?? settings.maxColors };
}
async function traceToObject(img, opts, name) {
  busy("Splitting colours and tracing outlines…");
  const res = await imageToLayers(img, rasterOpts(opts));
  if (!res.layers.length) throw new Error("no shapes found. Try more colours or keep the background.");
  // largest colour at the bottom of the stack
  const o = newObject(name, res.layers, project.plate, { stackMode: settings.stack });
  if (!settings.base) o.base.on = false;
  applyStackStyle(o, settings.style);
  status(`Split into ${res.layers.length} colour layers${res.info.bgRemoved ? ", background dropped" : ""}.`);
  return o;
}
function importSvgText(text, name) {
  try {
    const opts = defaultImportOpts();
    const res = svgToLayers(text, { widthMm: opts.widthMm });
    if (!res.layers.length) throw new Error("no filled shapes found in the SVG");
    const o = newObject(name, res.layers, project.plate, { stackMode: settings.stack });
    if (!settings.base) o.base.on = false;
    applyStackStyle(o, settings.style);
    o.src = { kind: "svg", name, text: text.length < 1_500_000 ? text : null };
    o.importOpts = opts;
    addImported(o);
    const lim = opts.maxColors ?? settings.maxColors;
    const merged = lim ? fitColours(lim) : 0;
    if (merged) { commit(`Merged ${merged} colour${merged > 1 ? "s" : ""} to fit ${lim} slots`); refresh({ props: true }); }
    status(`${name}: ${o.layers.length} colour layers from the SVG${merged ? `, ${merged} close colours merged to fit ${lim} slots` : ""}.`);
  } catch (err) { console.error(err); toast("Couldn't read that SVG: " + (err.message || err), 5000); }
}
function addImported(o) {
  if (project.name === "Untitled" && !project.objects.length) project.name = o.name;
  placeNew(o);
  project.objects.push(o);
  sel = { objId: o.id, layerId: null }; ptab = "object"; expanded.add(o.id);
  commit(`Imported ${o.name}`);
  refresh({ props: true });
  view.frameSelection();
}
async function reloadColors() {
  const o = curObj(); if (!o || !o.src) return;
  const opts = importOpts();
  try {
    let layers;
    if (o.src.kind === "svg") {
      if (!o.src.text) throw new Error("the SVG wasn't kept with this project");
      layers = svgToLayers(o.src.text, { widthMm: opts.widthMm }).layers;
    } else {
      if (!o.src.dataURL) throw new Error("the picture wasn't kept with this project (it was too big)");
      busy("Re-splitting colours…");
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("couldn't load the picture")); i.src = o.src.dataURL; });
      const res = await imageToLayers(img, rasterOpts(opts));
      layers = res.layers;
    }
    if (!layers.length) throw new Error("no shapes found with these settings");
    const fresh = newObject(o.name, layers, project.plate);
    o.layers = fresh.layers;
    if (o.src.kind === "svg" && (opts.maxColors ?? settings.maxColors)) fitColours(opts.maxColors ?? settings.maxColors);
    applyStackStyle(o, o.stackStyle || settings.style);
    sel.layerId = null;
    commit(`Re-split into ${o.layers.length} colours`); refresh({ props: true });
  } catch (err) { toast("Couldn't re-split: " + err.message, 5000); }
  finally { busy(null); }
}

// drag and drop, paste
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if (e.dataTransfer?.types?.includes("Files")) { dragDepth++; $("#drop-hint").hidden = false; e.preventDefault(); } });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#drop-hint").hidden = true; });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => { e.preventDefault(); dragDepth = 0; $("#drop-hint").hidden = true; const all = [...e.dataTransfer.files]; const f = all.find((x) => !/\.mtl$/i.test(x.name)) || all[0]; if (f) importFile(f, all); });
window.addEventListener("paste", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
  if (item) { const f = item.getAsFile(); importFile(new File([f], "Pasted image.png", { type: f.type })); }
});

// ---------------- export ----------------
async function doExport(what, opts = {}) {
  try {
    busy(/^(obj|glb|gltf|fbx)$/.test(what) ? "Building the game files…" : "Building the print files…");
    await new Promise((r) => setTimeout(r, 30));
    const res = await exportAs(project, what, (p) => serialize(p, true), opts);
    busy(null);
    if (res === "saved") toast(what === "project" ? "Project saved" : "Saved");
    if (plateBad && what !== "project" && !isGame()) toast("Saved, but something is off the plate: check before slicing", 4500);
  } catch (err) {
    busy(null);
    if (err && err.code === "declined") return;
    console.error(err);
    toast(err.code === "rate_limited" ? "A save is already waiting for you to confirm" : "Export failed: " + (err.message || err), 5000);
  }
}

// ---------------- slice slider ----------------
$("#zclip-in").addEventListener("input", (e) => {
  let maxZ = 0;
  for (const o of project.objects) if (o.visible) for (const p of solveObject(o, project.print).parts) maxZ = Math.max(maxZ, p.z0 + p.h);
  const t = +e.target.value / 100;
  if (t >= 0.999 || !maxZ) { view.setClip(null); $("#zclip-val").textContent = "all"; return; }
  const z = Math.max(project.print.first, snapper(project.print)(t * maxZ));
  view.setClip(z + 1e-3);
  $("#zclip-val").textContent = `${z.toFixed(2)} mm`;
});

// ---------------- keyboard ----------------
window.addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea, select")) { if (e.key === "Escape") e.target.blur(); return; }
  if (e.key === "Escape" && (closeDlg() || closePop())) return;
  if (e.key === "Escape" && tour.id) return endTour(false);
  if (curPage) { if (e.key === "Escape") ACTIONS["page-back"](); return; }
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  const go = (a) => { e.preventDefault(); ACTIONS[a](); };
  if (mod && k === "z") return go(e.shiftKey ? "redo" : "undo");
  if (mod && k === "y") return go("redo");
  if (mod && k === "d") return go("duplicate");
  if (mod && k === "o") return go(e.shiftKey ? "projects" : "open");
  if (mod && k === "s") return go("save-now");
  if (mod && k === "e") return go("export-main");
  if (mod && k === "n") return go("new");
  if (mod && k === "g") return go(e.shiftKey ? "ungroup" : "group");
  if (mod && k === "a") return go("select-all");
  if (mod) return;
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, 1], arrowdown: [0, -1] };
  if (arrows[k] && curObj()) { e.preventDefault(); return nudge(...arrows[k], e.shiftKey); }
  const toolKeys = { w: "select", q: "select", g: "move", r: "rotate", s: "scale", m: "measure" };
  if (toolKeys[k]) return setTool(toolKeys[k]);
  if ((k === "x" || k === "delete" || k === "backspace") && isMesh(curObj()) && facesOf(curObj())?.n) return go("faces-delete");
  if (k === "x" || k === "delete" || k === "backspace") return go("delete");
  if (k === "b") { if (!isMesh(curObj())) return toast("Select a 3D model first"); mopts.mode = "brush"; setTool("brush"); renderProps(); return; }
  if (k === "t") return go(e.shiftKey ? "add-text-here" : "add-text");
  if (k === "c") return go("center");
  if (k === "f") return go("frame-sel");
  if (k === "home") return go("frame-all");
  if (k === "7") return go("view-top");
  if (k === "1") return go("view-front");
  if (k === "3") return go("view-right");
  if (k === "0") return go("view-persp");
  if (k === "5") return go("ortho");
  if (k === "escape") { closeMenus(); view.clearMeasure(); if (msel.size || pickAdd) { msel.clear(); pickAdd = false; refresh({ props: true }); } if (fsel) { clearFaces(); refresh({ props: true }); } if (tool !== "select") { if (tool === "brush") mopts.mode = "piece"; setTool("select"); renderProps(); } }
});

// ---------------- pages ----------------
let lastPage = "title", curPage = "title", cameFrom = null;
function showPage(name) {
  if (name && name !== curPage) cameFrom = curPage;
  for (const p of ["title", "projects", "settings", "about"]) $("#page-" + p).hidden = p !== name;
  if (name) lastPage = name === "title" ? "title" : lastPage;
  curPage = name;
  // leaving the plate: bring its card up to date, picture too
  if (name && pid && edits && settings.autosave) saveNow({ quiet: true, freshThumb: true });
  if (name === "title") renderRecent();
  if (name === "projects") renderProjects();
  if (name === "settings") renderSettings();
  if (!name) { view.resize(); }
}

// ---------------- projects page ----------------
const thumbUrls = new Map(); // card id -> object URL of its picture
function thumbUrl(m) {
  if (!m.thumb) return null;
  const k = m.id + ":" + m.modified;
  if (!thumbUrls.has(k)) {
    for (const key of thumbUrls.keys()) if (key.startsWith(m.id + ":")) { URL.revokeObjectURL(thumbUrls.get(key)); thumbUrls.delete(key); }
    thumbUrls.set(k, URL.createObjectURL(m.thumb));
  }
  return thumbUrls.get(k);
}
const when = (t) => {
  const d = new Date(t), now = new Date(), mins = (now - d) / 60000;
  if (mins < 1) return "just now";
  if (mins < 60) return `${Math.round(mins)} min ago`;
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
};
const sizeOf = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1000))} kB`);
function cardArt(m) {
  const url = thumbUrl(m);
  if (url) return `<img src="${url}" alt="" loading="lazy">`;
  const hx = m.info?.hexes || [];
  return hx.length ? `<div class="proj-swatch">${hx.map((h) => `<i style="background:${esc(h)}"></i>`).join("")}</div>` : `<span class="ph-word">No picture yet</span>`;
}
async function renderProjects() {
  const grid = $("#proj-grid"), note = $("#proj-note");
  if (!projects.available()) { grid.innerHTML = ""; note.textContent = "This browser can't keep projects. Use File › Download project file to keep your work."; return; }
  let all;
  try { all = await projects.list(); } catch (err) { grid.innerHTML = ""; note.textContent = "Couldn't read saved projects: " + (err.message || err); return; }
  const q = $("#proj-find").value.trim().toLowerCase(), by = $("#proj-sort").value;
  let shown = q ? all.filter((m) => m.name.toLowerCase().includes(q)) : all;
  shown = [...shown].sort(by === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => (b[by] || 0) - (a[by] || 0));
  grid.innerHTML = shown.map((m) => {
    const i = m.info || {}, open = m.id === pid;
    const bits = [i.objects != null ? `${i.objects} object${i.objects === 1 ? "" : "s"}` : "", i.colours ? `${i.colours} colour${i.colours === 1 ? "" : "s"}` : "", i.bytes ? sizeOf(i.bytes) : ""].filter(Boolean).join(" · ");
    return `<div class="proj-card${open ? " open" : ""}" data-pid="${esc(m.id)}">
      <button class="proj-art" data-proj="open" title="Open">${cardArt(m)}${open ? `<span class="proj-badge">Open now</span>` : ""}</button>
      <div class="proj-cap"><b title="${esc(m.name)}">${esc(m.name)}</b><span>${when(m.modified)}${bits ? " · " + bits : ""}</span></div>
      <div class="proj-acts">
        <button class="btn primary" data-proj="open">${open ? "Back to it" : "Open"}</button>
        <button class="btn" data-proj="rename">Rename</button>
        <button class="btn" data-proj="copy">Copy</button>
        <button class="btn" data-proj="download" title="Download as a project file">Download</button>
        <button class="btn danger" data-proj="delete">Delete</button>
      </div></div>`;
  }).join("");
  const u = await projects.usage();
  note.textContent = all.length
    ? `${all.length} project${all.length === 1 ? "" : "s"} in this browser${u && u.quota ? `, ${sizeOf(u.used)} used` : ""}. They stay on this device and this address only, so download the ones you want to move or back up.`
    : "Nothing saved yet. Import a logo or start an empty plate and it's kept here as you work.";
  if (q && !shown.length) note.textContent = `No project names match “${$("#proj-find").value.trim()}”.`;
}
$("#proj-find").addEventListener("input", () => renderProjects());
$("#proj-sort").addEventListener("change", () => renderProjects());
$("#proj-grid").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-proj]"); if (!b) return;
  const id = b.closest("[data-pid]").dataset.pid, act = b.dataset.proj;
  try {
    const m = await projects.meta(id); if (!m) return renderProjects();
    if (act === "open") { if (id === pid) return showPage(null); return openProject(id); }
    if (act === "rename") {
      const nm = prompt("Project name", m.name); if (nm == null || !nm.trim()) return;
      await projects.rename(id, nm.trim());
      if (id === pid) { project.name = nm.trim(); projChip(); }
    }
    if (act === "copy") { const c = await projects.duplicate(id); toast(`Made “${c.name}”`); }
    if (act === "download") {
      const text = await projects.load(id); if (text == null) throw new Error("it isn't in this browser any more");
      const p = deserialize(text); p.name = m.name;
      await exportAs(p, "project", (x) => serialize(x, true));
    }
    if (act === "delete") {
      if (!confirm(`Delete “${m.name}” from this browser? This can't be undone. Download it first if you might want it back.`)) return;
      await projects.remove(id);
      if (id === pid) { pid = null; edits = 0; savedAt = 0; projChip(); }
      if (store.get("stacklite.last", null) === id) store.del("stacklite.last");
      toast(`Deleted “${m.name}”`);
    }
    renderProjects();
  } catch (err) { if (err && err.code === "declined") return; console.error(err); toast("That didn't work: " + (err.message || err), 5000); }
});
async function renderRecent() {
  const box = $("#recent-note");
  let all = [];
  try { all = projects.available() ? await projects.list() : []; } catch { /* storage blocked */ }
  $("#btn-projects").textContent = all.length ? `Projects (${all.length})` : "Projects";
  $("#tile-projects-cap").textContent = all.length ? `${all.length} saved in this browser` : "everything you make is kept in this browser";
  const art = $("#tile-projects-art"), first = all.find((m) => m.thumb);
  art.innerHTML = first ? `<img src="${thumbUrl(first)}" alt="">` : `<span class="ph-word">Projects</span>`;
  if (!all.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<span class="note">Pick up where you left off</span><div class="recent-row">${all.slice(0, 4).map((m) =>
    `<button class="recent-card" data-recent="${esc(m.id)}"><span class="recent-art">${cardArt(m)}</span><span class="recent-cap"><b>${esc(m.name)}</b>${when(m.modified)}</span></button>`).join("")}</div>`;
}
$("#recent-note").addEventListener("click", (e) => { const b = e.target.closest("[data-recent]"); if (b) openProject(b.dataset.recent); });
// keep the card current when the tab is put away or closed
document.addEventListener("visibilitychange", () => { if (document.hidden && settings.autosave && edits && project.objects.length) saveNow({ quiet: true, freshThumb: true }); });
function renderSettings() {
  const s = settings;
  $("#settings-form").innerHTML =
    row("Start plate", `<select data-set="plate">${Object.entries(PLATES).filter(([k]) => k !== "custom").map(([k, v]) => `<option value="${k}" ${s.plate === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select>`) +
    row("Import width", `<input class="num" type="number" data-set="importWidth" value="${s.importWidth}" min="5" max="400" step="5"><span class="unit">mm</span>`) +
    row("Colours", `<select data-set="colors">${["auto", 2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => `<option value="${n}" ${String(s.colors) === String(n) ? "selected" : ""}>${n === "auto" ? "Auto" : n}</option>`).join("")}</select>`) +
    row("Colour limit", `<select data-set="maxColors">${[[4, "4 (one AMS lite)"], [8, "8"], [16, "16"], [0, "No limit"]].map(([v, l]) => `<option value="${v}" ${s.maxColors === v ? "selected" : ""}>${l}</option>`).join("")}</select>`) +
    row("Stacking", `<select data-set="stack">${[["bands", "Bands (fewest swaps)"], ["inlay", "Inlay (flat sides, many swaps)"]].map(([v, l]) => `<option value="${v}" ${s.stack === v ? "selected" : ""}>${l}</option>`).join("")}</select>`) +
    row("Heights", `<select data-set="style">${[["flat", "Flat"], ["stepped", "Stepped"], ["tall", "Tall"]].map(([v, l]) => `<option value="${v}" ${s.style === v ? "selected" : ""}>${l}</option>`).join("")}</select>`) +
    row("", `<label class="chk"><input type="checkbox" data-set="base" ${s.base ? "checked" : ""}> Add a base plate to imports</label>`) +
    row("Model preview", `<select data-set="preview">${[[100000, "Light (100k triangles)"], [250000, "Balanced (250k)"], [600000, "Detailed (600k)"], [0, "Full model"]].map(([v, l]) => `<option value="${v}" ${s.preview === v ? "selected" : ""}>${l}</option>`).join("")}</select>`, "Big 3D models are drawn from a lighter copy so the view stays smooth. Export always uses every triangle.") +
    row("", `<label class="chk"><input type="checkbox" data-set="autosave" ${s.autosave ? "checked" : ""}> Save projects as I work (Projects page)</label>`, "Off: only File › Save (Ctrl S) saves.");
}
$("#settings-form").addEventListener("change", (e) => {
  const el = e.target, k = el.dataset.set; if (!k) return;
  settings[k] = el.type === "checkbox" ? el.checked : el.type === "number" || k === "maxColors" || k === "preview" ? +el.value : k === "colors" && el.value !== "auto" ? +el.value : el.value;
  saveSettings();
  if (k === "plate" && !project.objects.length) { applyPlatePreset(settings.plate); view.setPlate(project.plate); view.frame(); hud(); }
  if (k === "autosave") { projChip(); if (el.checked && edits) scheduleSave(); }
  if (k === "preview") { view.previewMax = settings.preview; view.sync(project, sel); hud(); }
});

// ---------------- sample logo: the StackLite logo ----------------
// HueLite's three stacked bars (the Print-Brick mark) in StackLite's peach, coral and violet.
const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 207 152">
<rect width="207" height="50" fill="#F6C99A"/>
<rect x="12" y="51" width="183" height="50" fill="#D9573B"/>
<rect x="24" y="102" width="159" height="50" fill="#4B2BB5"/>
</svg>`;

// title-page art
$$("[data-sample-thumb]").forEach((e) => (e.innerHTML = SAMPLE_SVG.replace('viewBox="0 0 207 152"', 'viewBox="-40 -30 287 212"')));
$$("[data-starter-menu]").forEach((el) => (el.innerHTML = STARTER_CATS.map(([cat, label]) => `<span class="drop-sub">${esc(label)}</span><div class="drop-grid">${STARTER_IDS.filter((t) => STARTERS[t].cat === cat && !STARTERS[t].hidden).map((t) => `<button data-act="starter-${t}">${esc(STARTERS[t].name)}</button>`).join("")}</div>`).join("")));
$$("[data-ws-blurb]").forEach((e) => (e.textContent = PRESETS[e.dataset.wsBlurb]?.blurb || ""));
$$("[data-spools]").forEach((e) => (e.innerHTML = FILAMENTS.slice(0, 15).map((f) => `<i style="background:${f.hex}" title="${esc(f.name)}"></i>`).join("")));

// ---------------- start ----------------
applyMode();
setTool("select");
undoStack.push(snapshot());
refresh({ props: true });
projChip();
migrateOldAutosave().finally(() => showPage("title"));
// the info box's font (HueLite's card font); redraw anything that used the stand-in
loadBackFont().then((ok) => { if (ok && project.objects.some((o) => o.back?.on && o.back?.info)) { refresh({ props: true }); renderBackPage({ keepPop: true }); } });
window.__stacklite = { get project() { return project; }, selObjs, get msel() { return msel; }, get pid() { return pid; }, saveNow, projects, view, ACTIONS, importSvgText, importFile, get fsel() { return fsel; }, mopts, setFaces, curObj };
