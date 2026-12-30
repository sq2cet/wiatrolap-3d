// Wiatrołap 3D — app: scene, state (localStorage), settings panel, furniture (collisions, dragging, joints),
// lighting (sun by date and time) and camera views. Doors, windows, the terrace and the outside view appear only when
// the room config has them (ROOM.openings).
// Units: state and config in cm, scene in meters (CM = 0.01). Floor plan: x → scene x, y → scene z; wall 0 = the
// outside wall (the landscape is built beyond it: in front of its window, or of the entrance door in a room without one).
// Sections: state · scene · furniture · collisions · furniture joints · room · lighting · views · selection ·
//           pointer (mouse) · keyboard · panel · render loop.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROOM, LAYOUT } from './config.js';
import { Room, leafList, DOOR_STYLES, DOOR_COLORS, HANDLE_COLORS, FRAME_COLORS, SILL_COLORS } from './room.js';
import { FLOORS, WALL_TILES, floorThumb, setAniso, disposeTree } from './textures.js';
import { CATALOG } from './furniture/index.js';
import { mirrorHooks } from './furniture/wiatrolap.js';
import { Outside, TERRACES, doorRef } from './outside.js';

{
const CM = 0.01, DEG = Math.PI / 180;
const KEY = 'wiatrolap3d-v1';
const $ = id => document.getElementById(id);

// ---------- state ----------
const WALL_COLORS = [
  ['Biel', '#ffffff'], ['Biel ciepła', '#f1eee8'], ['Szary jasny', '#e3e2df'], ['Greige', '#dcd5ca'], ['Kaszmir', '#e1d4c2'],
  ['Szałwia', '#d3d9c5'], ['Oliwka jasna', '#d6d8be'], ['Butelkowa zieleń jasna', '#c2d9ce'], ['Granat jasny', '#c6d4e9'],
  ['Szaroniebieski jasny', '#c8d8e6'], ['Terakota jasna', '#ecd0c3'], ['Ochra jasna', '#e6d3b5'], ['Grafit jasny', '#d0d3d6'],
  ['Czekolada jasna', '#e2cec3'], ['Bordo jasne', '#e9cdcd'],
];
// old (dark) palette → light equivalents, so a saved state does not bring back dark walls
const OLD_WALL = { '#d6cfc4': '#dcd5ca', '#cbbba6': '#e1d4c2', '#b5bca6': '#d3d9c5', '#7d7f5e': '#d6d8be', '#2f4a3e': '#c2d9ce', '#26344a': '#c6d4e9', '#8a99a6': '#c8d8e6', '#b8664a': '#ecd0c3', '#c99a4b': '#e6d3b5', '#3f4144': '#d0d3d6', '#4a3a31': '#e2cec3', '#5e2a2e': '#e9cdcd' };
// Site location (for the sun): central Poland, rounded coordinates
const SITE = { lat: 52.0, lon: 18.5 };
// n — day of year; tz — time zone (CET +1 / CEST +2)
const SUN_DATES = [{ id: 'mar', name: '20 marca', n: 79, tz: 1 }, { id: 'jun', name: '21 czerwca', n: 172, tz: 2 }, { id: 'sep', name: '22 września', n: 265, tz: 2 }, { id: 'dec', name: '21 grudnia', n: 355, tz: 1 }];
// colour temperature of the CCT ceiling lamp (panel setting) → light colour
const CCT = { 2700: 0xffcf9e, 3000: 0xffd9b0, 4000: 0xfff1e0, 5000: 0xfffaf4 };
const LEAVES = leafList(ROOM); // every openable leaf: { key, kind, label, def }
const DOORS = ROOM.openings.filter(o => o.type === 'door'), DOORS_IN = DOORS.filter(o => !o.exterior); // panel: interior doors only
const WINS = ROOM.openings.filter(o => o.type === 'window'), SIDE_CHOICE = WINS.length === 1 && !WINS[0].parts;
const DEF = {
  v: 1, // saved-state version (fix() migrates older ones)
  walls: ROOM.walls.map(() => '#f1eee8'),
  wallTile: ROOM.finish?.wallTile || 'none', // tiles on all walls, or 'none' = paint (walls[] colours)
  floor: FLOORS[0].id,
  floorDir: 'okno', // boards towards the terrace door or along its wall
  terrace: 'amber',
  skirting: { color: '#f2f1ee', h: ROOM.finish?.wallTile ? 0 : 8 }, // tiled walls: no skirting boards
  door: { style: 'vector-b', color: '#f3f1ec', handle: 'Czarna' }, // shared by all doors
  doorSides: Object.fromEntries(DOORS.map(o => [o.id, { hinge: o.hinge || 'start', swing: o.swing || 'in' }])), // per door
  // sashSide: only for a room with one classic window (no `parts`); otherwise each window's config decides
  window: { frame: ROOM.finish?.frame || '#f4f4f2', sill: '#f1f0ec', sashSide: SIDE_CHOICE ? (ROOM.openings.find(o => o.type === 'window')?.sashSide || 'right') : null },
  open: Object.fromEntries(LEAVES.map(l => [l.key, l.def])), // opening angle of every door leaf / window sash (°)
  view: { cut: 'auto', ceiling: true, elec: true },
  // lighting: local time 0–24 (summer/winter time by date), day from SUN_DATES; ceiling spot: switch (off / all),
  // dimmer 10–100 % (shared with the pendant lamps); lamps (items with userData.lamp): the ids switched on, any combination
  light: { time: 13, date: 'jun', spots: 'all', lamps: [], ceil: 'off', cct: '3000', power: 80 },
  layout: {},
};
const clone = o => JSON.parse(JSON.stringify(o));
function merge(base, add) {
  if (!add || typeof add !== 'object' || Array.isArray(base)) return add ?? base;
  const out = { ...base };
  for (const k of Object.keys(add)) out[k] = (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) ? merge(base[k], add[k]) : add[k];
  return out;
}
// Validate state loaded from localStorage: unknown values → defaults (state also ends up in innerHTML and the scene).
const HEX = /^#[0-9a-f]{6}$/i;
const numOr = (v, d, lo = -Infinity, hi = Infinity) => (typeof v === 'number' && Number.isFinite(v)) ? Math.min(hi, Math.max(lo, v)) : d;
function fix(s, ver = s.v) {
  // walls: one color per wall; old dark palette → light equivalents
  const w = Array.isArray(s.walls) ? s.walls : [];
  s.walls = DEF.walls.map((d, i) => { const c = String(w[i] ?? d).toLowerCase(); return OLD_WALL[c] || (HEX.test(c) ? c : d); });
  if (!FLOORS.some(f => f.id === s.floor)) s.floor = DEF.floor;
  if (!['okno', 'sciana'].includes(s.floorDir)) s.floorDir = DEF.floorDir;
  if (!(s.wallTile === 'none' || WALL_TILES.some(t => t.id === s.wallTile))) s.wallTile = DEF.wallTile;
  if (!TERRACES.some(t => t.id === s.terrace)) s.terrace = DEF.terrace;
  if (!(HEX.test(s.skirting.color) || s.skirting.color === 'wall')) s.skirting.color = DEF.skirting.color;
  s.skirting.h = numOr(s.skirting.h, DEF.skirting.h, 0, 20);
  if (!HEX.test(s.door.color)) s.door.color = DEF.door.color;
  const ds = s.doorSides && typeof s.doorSides === 'object' ? s.doorSides : {};
  s.doorSides = Object.fromEntries(DOORS.map(o => { const d = ds[o.id] || {}, df = DEF.doorSides[o.id];
    return [o.id, { hinge: ['start', 'end'].includes(d.hinge) ? d.hinge : df.hinge, swing: ['in', 'out'].includes(d.swing) ? d.swing : df.swing }]; }));
  if (!HEX.test(s.window.frame)) s.window.frame = DEF.window.frame;
  if (!(HEX.test(s.window.sill) || s.window.sill === 'none' || s.window.sill === 'tile')) s.window.sill = DEF.window.sill;
  // (ver = version of the saved state, before merging with DEF; no migrations yet)
  s.v = DEF.v;
  const op = s.open && typeof s.open === 'object' ? s.open : {}; s.open = Object.fromEntries(LEAVES.map(l => [l.key, numOr(op[l.key], l.def, 0, 90)]));
  if (!SIDE_CHOICE) s.window.sashSide = null; else if (!['left', 'right'].includes(s.window.sashSide)) s.window.sashSide = DEF.window.sashSide;
  if (!SUN_DATES.some(d => d.id === s.light.date)) s.light.date = DEF.light.date;
  s.light.time = numOr(s.light.time, DEF.light.time, 0, 24);
  if (!['off', 'all'].includes(s.light.spots)) s.light.spots = DEF.light.spots;
  { const ok = id => LAYOUT.some(l => l.id === id && CATALOG[l.type]?.lamp), v = s.light.lamps; // older saves: 'off', 'all' or one id
    s.light.lamps = v === 'all' ? LAYOUT.filter(l => CATALOG[l.type]?.lamp).map(l => l.id) : Array.isArray(v) ? [...new Set(v.filter(ok))] : ok(v) ? [v] : []; }
  s.light.power = numOr(s.light.power, DEF.light.power, 10, 100);
  if (!['off', 'on'].includes(s.light.ceil)) s.light.ceil = DEF.light.ceil;
  if (!CCT[s.light.cct]) s.light.cct = DEF.light.cct;
  // furniture layout: known items only, numeric fields must be numbers, variants from the list
  if (!s.layout || typeof s.layout !== 'object' || Array.isArray(s.layout)) s.layout = {};
  for (const [id, L] of Object.entries(s.layout)) {
    const base = LAYOUT.find(l => l.id === id);
    if (!base || !L || typeof L !== 'object') { delete s.layout[id]; continue; }
    for (const k of ['x', 'y', 'z', 'rot', 'elev', 'drop', 'w', 'h']) if (k in L && !(typeof L[k] === 'number' && Number.isFinite(L[k]))) delete L[k];
    if (L.joints && typeof L.joints === 'object') { for (const [k, v] of Object.entries(L.joints)) if (!(typeof v === 'number' && Number.isFinite(v))) delete L.joints[k]; }
    else delete L.joints;
    for (const v of CATALOG[base.type]?.variants || []) if (L[v.key] != null && !v.opts.some(o => o[0] === L[v.key])) delete L[v.key];
  }
  return s;
}
let state = clone(DEF);
try { const s = localStorage.getItem(KEY); if (s) { const raw = JSON.parse(s); state = fix(merge(clone(DEF), raw), Number(raw?.v) || 0); } } catch (e) { /* storage unavailable */ }
let saveT = 0;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }, 250);
}
const lay = id => ({ ...LAYOUT.find(l => l.id === id), ...(state.layout[id] || {}) });

// ---------- scene ----------
const canvas = $('c'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
renderer.localClippingEnabled = true; // attic stairs: parts above the ceiling plane are clipped
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap; // soft penumbrae (blurred shadow map)
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
setAniso(renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

const camera = new THREE.PerspectiveCamera(42, 1, 0.03, 450); // far plane: forest at 100–140 m and sky at 300 m outside the window
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.02; controls.minDistance = 0.25; controls.maxDistance = 16;

const room = new Room(ROOM, scene);
mirrorHooks.before = () => room.revealAll(); // mirrors reflect the whole room, not the cutaway section
const C = room.center, S = room.size;
const H = ROOM.height;
const RB = { x0: Math.min(...ROOM.points.map(p => p[0])), x1: Math.max(...ROOM.points.map(p => p[0])), y0: Math.min(...ROOM.points.map(p => p[1])), y1: Math.max(...ROOM.points.map(p => p[1])) };

const S0 = room.size; // shadow frustum sized to the room
const sun = new THREE.DirectionalLight(0xfff1de, 2.4);
sun.position.copy(C).add(new THREE.Vector3(1.2, 3.0, -3.6)); // from outside, on the window side
sun.target.position.copy(C); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
{ const r = Math.max(5, Math.hypot(S0.x, S0.z) / 2 + 1.2); Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 2 * r + 9 }); }
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
sun.shadow.radius = 4; sun.shadow.blurSamples = 12; // soft penumbra (a larger VSM radius washes out the sun patch cast through the window)
const hemi = new THREE.HemisphereLight(0xf4f6fb, 0x8a7a66, 0.35); scene.add(hemi);
// spot light bounced off the white ceiling, tiles and floor — diffuse, warm fill
const bounce = new THREE.HemisphereLight(0xfff0dc, 0x6a6660, 0); scene.add(bounce);

// world beyond the openings: landscape outside the window, hallway behind the door (each only if the room has one)
// The landscape and the terrace are built in front of the window in wall 0 (other windows see the same world).
const winO = ROOM.openings.find(o => o.type === 'window' && o.wall === 0) || WINS[0], doorO = ROOM.openings.find(o => o.type === 'door');
const halls = ROOM.openings.filter(o => (o.type === 'door' || o.type === 'passage') && !o.exterior);
const entryO = ROOM.openings.find(o => o.exterior); // external door: the landscape is seen through it (no terrace)
const outside = (() => {
  let win = null;
  if (!winO && entryO) { const w = room.walls[entryO.wall], u = entryO.offset + entryO.width / 2; win = { cx: (w.a[0] + w.d[0] * u) * CM, cz: (w.a[1] + w.d[1] * u) * CM, t: w.t * CM, noDeck: true }; }
  if (winO) { const w = room.walls[winO.wall], u = winO.offset + winO.width / 2; win = { cx: (w.a[0] + w.d[0] * u) * CM, cz: (w.a[1] + w.d[1] * u) * CM, t: w.t * CM, deck: (ROOM.outside?.deckShift || 0) * CM, deckW: ROOM.outside?.deckW && ROOM.outside.deckW * CM, deckD: ROOM.outside?.deckD && ROOM.outside.deckD * CM }; }
  const doors = halls.map(o => {
    const dw = room.walls[o.wall], du = o.offset + o.width / 2;
    return { x: (dw.a[0] + dw.d[0] * du - dw.n[0] * dw.t) * CM, z: (dw.a[1] + dw.d[1] * du - dw.n[1] * dw.t) * CM, rot: Math.atan2(-dw.n[1], dw.n[0]), H: H * CM, floor: o.hallFloor && FLOORS.find(f => f.id === o.hallFloor), ref: doorRef(ROOM.openings, o) };
  });
  return new Outside(scene, { win, doors });
})();
// hallway light behind every door / passage — constant, medium; enters only through the opening (shadows from the
// wall and the door leaf); an open passage lets in more, so it gets a weaker lamp
for (const o of halls) {
  const hall = new THREE.SpotLight(0xffeedd, 0, 0, 0.95, 0.9, 2);
  const dw = room.walls[o.wall], du = o.offset + o.width / 2, px = dw.a[0] + dw.d[0] * du, py = dw.a[1] + dw.d[1] * du;
  hall.position.set((px - dw.n[0] * (dw.t + 70)) * CM, 2.35, (py - dw.n[1] * (dw.t + 70)) * CM);
  hall.target.position.set((px + dw.n[0] * 160) * CM, 0, (py + dw.n[1] * 160) * CM);
  hall.intensity = o.type === 'door' ? 16 : 9; hall.castShadow = true; hall.shadow.mapSize.set(512, 512);
  Object.assign(hall.shadow.camera, { near: 0.2, far: 9 }); hall.shadow.bias = -0.0005; hall.shadow.radius = 4; hall.shadow.blurSamples = 12;
  scene.add(hall, hall.target);
}

function sceneBg() { scene.background = new THREE.Color(getComputedStyle(stage).backgroundColor); }

// ---------- furniture ----------
const items = new Map(); // id -> { id, def, holder, model, tick }
const dropOf = (def, l) => l.drop ?? def.dims.h; // ceiling items: drop length (cm)
function buildModel(it) {
  if (it.model) { it.holder.remove(it.model); disposeTree(it.model); } // old model: dispose of its geometries and textures
  const l0 = lay(it.id), params = it.def.ceiling ? { drop: dropOf(it.def, l0) } : {};
  for (const v of it.def.variants || []) params[v.key] = l0[v.key] ?? v.def; // e.g. chaise side, upholstery color
  if (it.def.size) { params.w = it.def.dims.w; params.h = it.def.dims.h; }
  it.model = it.def.build(params);
  it.holder.add(it.model);
  it.tick = it.model.userData.tick || null;
  applyJoints(it); linkJoints(it, null);
  if (lightsReady) { applyEnv(); applyLamps(); } // rebuild after startup: reapply night-dimmed reflections and the lamp switch
}
// ---------- moving furniture parts (cabinet doors, drawers, lid) ----------
let lightsReady = false;
function jointVal(it, obj) { const h = obj.userData.hinge; return state.layout[it.id]?.joints?.[h.key] ?? LAYOUT.find(l => l.id === it.id)?.joints?.[h.key] ?? h.def ?? 0; } // saved, else the default layout's, else the part's own
function setJoint(obj, v) {
  const h = obj.userData.hinge;
  if (h.drive) { h.drive(v); return; } // compound motion (e.g. unfolding the sofa)
  if (h.slide === 'x') obj.position.x = h.x0 + h.dir * v * CM;
  else if (h.slide) obj.position.z = h.z0 + v * CM;
  else if (h.axis === 'x') obj.rotation.x = (90 - v) * DEG;
  else obj.rotation.y = -h.s * h.dir * v * DEG;
}
function jointObj(it, key) { let r = null; it.model.traverse(o => { const h = o.userData.hinge; if (!r && h?.kind === 'furn' && h.key === key && (!h.obj || h.obj === o)) r = o; }); return r; }
function applyJoints(it) { it.model.traverse(o => { if (o.userData.hinge?.kind === 'furn') setJoint(o, jointVal(it, o)); }); }
function storeJoint(id, key, v) { const L = state.layout[id] = { ...(state.layout[id] || {}) }; L.joints = { ...(L.joints || {}), [key]: v }; }
// Stacked flaps (WC seat `under` the lid): lifting the lower one lifts the upper one, closing the upper one closes the
// lower one. key — the joint just moved (null: only make stored values consistent).
function linkJoints(it, key) {
  it.model.traverse(o => {
    const h = o.userData.hinge; if (h?.kind !== 'furn' || !h.under) return;
    const top = jointObj(it, h.under); if (!top) return;
    const vs = jointVal(it, o), vt = jointVal(it, top); if (vs <= vt) return;
    if (key === h.key) { setJoint(top, vs); storeJoint(it.id, h.under, vs); } else { setJoint(o, vt); storeJoint(it.id, h.key, vt); }
  });
}
// Push button on a model (userData.press = key on the part, model.userData.press[key] = action), e.g. WC flush
function pressItem(id, key) { const f = items.get(id)?.model.userData.press?.[key]; if (f) f(); }
function place(it) {
  const l = lay(it.id), h = it.holder;
  h.visible = !l.hidden;
  if (l.parent) {
    const p = items.get(l.parent);
    if (h.parent !== p.holder) p.holder.add(h);
    h.position.set((l.x || 0) * CM, (p.def.surface || p.def.dims.h) * CM, (l.z || 0) * CM);
  } else {
    if (h.parent !== scene) scene.add(h);
    h.position.set(l.x * CM, (it.def.ceiling ? H - dropOf(it.def, l) : (l.elev || 0)) * CM, l.y * CM);
  }
  h.rotation.y = (l.rot || 0) * DEG;
}
// Items with a free size (def.size, e.g. the mirror): each item has its own dims (w, h stored in the layout)
const sizedDims = (base, l) => base.size
  ? { ...base.dims, w: Math.min(base.size.w[1], Math.max(base.size.w[0], l.w ?? base.dims.w)), h: Math.min(base.size.h[1], Math.max(base.size.h[0], l.h ?? base.dims.h)) }
  : { ...base.dims };
for (const l of LAYOUT) {
  const base = CATALOG[l.type]; if (!base) continue;
  const def = Object.create(base); def.dims = sizedDims(base, lay(l.id)); // per-item copy: dims may change
  const holder = new THREE.Group(); holder.userData.itemId = l.id;
  const it = { id: l.id, def, holder, model: null };
  items.set(l.id, it); buildModel(it);
}
for (const it of items.values()) place(it);

// ---------- collisions (cm, floor plan) ----------
// Furniture solids as oriented rectangles (OBB) plus a height range.
// A piece in the room also includes the solids of items standing on it (e.g. a mirror cabinet standing on a vanity), converted to room space.
// An item on a desktop (l.parent) — solids in the parent's desktop space.
function boxes(id, l, kids = true) {
  const def = items.get(id).def, a = (l.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a);
  const list = (typeof def.collide === 'function' ? def.collide(l) : def.collide) || [{ x: 0, z: 0, w: def.dims.w, d: def.dims.d, y0: 0, y1: def.dims.h }];
  const py = l.parent ? (l.z || 0) : l.y, e = def.ceiling ? H - dropOf(def, l) : (l.elev || 0);
  const out = list.map(b => ({ cx: (l.x || 0) + b.x * c + b.z * s, cy: py - b.x * s + b.z * c, hw: b.w / 2, hd: b.d / 2, a, y0: e + b.y0, y1: e + b.y1 }));
  if (kids && !l.parent) for (const o of items.values()) {
    const lo = lay(o.id); if (lo.parent === id && !lo.hidden) out.push(...toRoom(l, def, boxes(o.id, lo, false)));
  }
  return out;
}
// Convert solids from the parent piece's desktop space (pl — its placement) to room space
function toRoom(pl, pdef, list) {
  const a = (pl.rot || 0) * DEG, c = Math.cos(a), s = Math.sin(a), y = (pl.elev || 0) + (pdef.surface || pdef.dims.h);
  return list.map(b => ({ ...b, cx: pl.x + b.cx * c + b.cy * s, cy: pl.y - b.cx * s + b.cy * c, a: b.a + a, y0: b.y0 + y, y1: b.y1 + y }));
}
function obbHit(A, B) {
  const ax = [[Math.cos(A.a), -Math.sin(A.a)], [Math.sin(A.a), Math.cos(A.a)], [Math.cos(B.a), -Math.sin(B.a)], [Math.sin(B.a), Math.cos(B.a)]];
  const dx = B.cx - A.cx, dy = B.cy - A.cy;
  const rad = (O, [x, y]) => O.hw * Math.abs(Math.cos(O.a) * x - Math.sin(O.a) * y) + O.hd * Math.abs(Math.sin(O.a) * x + Math.cos(O.a) * y);
  return ax.every(L => Math.abs(dx * L[0] + dy * L[1]) < rad(A, L) + rad(B, L) - 0.4);
}
const vOver = (A, B) => A.y0 < B.y1 - 0.4 && B.y0 < A.y1 - 0.4;
let OBST; // recomputed when the sill changes (a tiled sill does not protrude)
const setObst = () => { OBST = room.obstacles(state.window.sill).map(o => ({ cx: (o.x0 + o.x1) / 2, cy: (o.y0 + o.y1) / 2, hw: (o.x1 - o.x0) / 2, hd: (o.y1 - o.y0) / 2, a: 0, y0: o.h0, y1: o.h1, name: o.name })); };
setObst();
// point (cm; y — height) inside the solid of a floor-standing piece — acts as the door stop
const inBox = (B, p) => { const dx = p.x - B.cx, dy = p.z - B.cy, c = Math.cos(B.a), s = Math.sin(B.a);
  return p.y > B.y0 && p.y < B.y1 && Math.abs(dx * c - dy * s) < B.hw - 0.3 && Math.abs(dx * s + dy * c) < B.hd - 0.3; };
// the solids are collected once per door-stop pass (doorBlockPrep) — the pass tests many points
let doorSolids = [];
room.doorBlockPrep = () => {
  doorSolids = [];
  for (const it of items.values()) {
    const l = lay(it.id); if (l.hidden || l.parent || it.def.wall) continue;
    // ceiling items: only an unfolded attic ladder reaches down into the door's swing — its rigid parts, as boxes
    if (it.def.ceiling) { it.model.traverse(o => { const h = o.userData.hinge; if (h?.parts && jointVal(it, o) > 0) for (const p of h.parts()) doorSolids.push(obbOf(p, jointBox(p)).A); }); continue; }
    doorSolids.push(...boxes(it.id, l));
  }
};
room.doorBlock = p => doorSolids.some(B => inBox(B, p));
function fitDoor() { room.fitDoorStops(state); syncSliders(); }
// All obstacles (furniture ids, or the name of a room obstacle: 'parapet', 'ściana' — a shaft) that piece `id` placed as `l` runs into.
// An item on a desktop is checked against its desktop neighbors and against room furniture (e.g. a wall cabinet above a vanity).
// a socket or thermostat may sit in a cut-out of the flush mirror
const cutOut = (A, B) => (A.cutouts && B.inMirror) || (B.cutouts && A.inMirror);
function hitIds(id, l) {
  const out = [], par = l.parent || null, mine = boxes(id, l);
  const any = (P, Q) => P.some(A => Q.some(B => vOver(A, B) && obbHit(A, B)));
  for (const o of items.values()) {
    const lo = lay(o.id);
    if (o.id !== id && !lo.hidden && (lo.parent || null) === par && !cutOut(items.get(id).def, o.def) && any(mine, boxes(o.id, lo))) out.push(o.id);
  }
  if (par) {
    const wm = toRoom(lay(par), items.get(par).def, mine);
    for (const o of items.values()) {
      const lo = lay(o.id);
      if (o.id !== par && !lo.parent && !lo.hidden && any(wm, boxes(o.id, lo))) out.push(o.id);
    }
  } else { const ob = OBST.find(B => any(mine, [B])); if (ob) out.push(ob.name); }
  return out;
}
const hitName = h => items.get(h)?.def.name ?? h;
function collides(id, l) { const h = hitIds(id, l)[0]; return h == null ? null : hitName(h); }
// ---------- cabinet doors, drawers, lid vs. surroundings ----------
// Bounding box of a moving part in its own space (constant — contents never move relative to the hinge)
const _m4 = new THREE.Matrix4(), _b3 = new THREE.Box3();
function jointBox(o) {
  if (o.userData.lb && !o.userData.hinge?.dynamic) return o.userData.lb; // dynamic: parts move inside the joint (TV arm)
  o.updateWorldMatrix(true, true);
  const inv = o.matrixWorld.clone().invert(), b = new THREE.Box3();
  o.traverse(m => {
    if (!m.isMesh) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    b.union(_b3.copy(m.geometry.boundingBox).applyMatrix4(_m4.multiplyMatrices(inv, m.matrixWorld)));
  });
  return (o.userData.lb = b);
}
// Whether the part in its current position hits a wall, the sill or another piece — returns the obstacle name
function jointBlocked(it, o) {
  // hinge.parts(): several rigid parts checked one by one (attic ladder segments) — one box around the whole folding
  // ladder would be far larger than the ladder itself and stop it on things it never touches
  const parts = o.userData.hinge?.parts?.();
  if (parts) { for (const p of parts) { const r = partBlocked(it, p, o.userData.hinge); if (r) return r; } return null; }
  return partBlocked(it, o, o.userData.hinge);
}
// Box lb (local frame of o) → its 8 world corners (cm) and the floor projection as a rectangle aligned to o's x axis —
// built from all 8 corners, so it also works for tilted parts (sofa storage lid, attic ladder segments)
function obbOf(o, lb) {
  o.updateWorldMatrix(true, false);
  const mw = o.matrixWorld, pts = [];
  for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) for (const z of [lb.min.z, lb.max.z])
    pts.push(new THREE.Vector3(x, y, z).applyMatrix4(mw).divideScalar(CM));
  const ex = new THREE.Vector3(1, 0, 0).transformDirection(mw), a = Math.atan2(-ex.z, ex.x), ca = Math.cos(a), sa = Math.sin(a);
  const us = pts.map(p => p.x * ca - p.z * sa), vs = pts.map(p => p.x * sa + p.z * ca), ys = pts.map(p => p.y);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  return { pts, A: { cx: um * ca + vm * sa, cy: -um * sa + vm * ca, hw: (u1 - u0) / 2, hd: (v1 - v0) / 2, a, y0: Math.min(...ys), y1: Math.max(...ys) } };
}
// room door leaves at their current angle, as boxes (attic ladder vs the garage door)
const _lb = new THREE.Box3();
function leafBoxes() {
  return room.hinged.filter(l => l.userData.hinge?.kind === 'door').map(l => {
    _lb.makeEmpty(); l.updateWorldMatrix(true, true); const inv = l.matrixWorld.clone().invert();
    l.traverse(m => { if (m.isMesh) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _lb.union(_b3.copy(m.geometry.boundingBox).applyMatrix4(_m4.multiplyMatrices(inv, m.matrixWorld))); } });
    return obbOf(l, _lb.clone()).A;
  });
}
function partBlocked(it, o, hinge) {
  const lb = jointBox(o); if (lb.isEmpty()) return null;
  const { pts, A } = obbOf(o, lb);
  const tol = 0.3;
  if (pts.some(p => p.x < RB.x0 - tol || p.x > RB.x1 + tol || p.z < RB.y0 - tol || p.z > RB.y1 + tol)) return 'ściana';
  if (hinge.wallsOnly) return null; // laptop lid: checking walls is enough
  if (it.def.ceiling) for (const B of leafBoxes()) if (vOver(A, B) && obbHit(A, B)) return 'drzwi'; // ladder vs door leaves
  const par = lay(it.id).parent;
  for (const other of items.values()) {
    const lo = lay(other.id);
    if (other.id === it.id || other.id === par || lo.hidden || lo.parent || cutOut(it.def, other.def)) continue; // a socket may sit behind the TV
    for (const B of boxes(other.id, lo)) if (vOver(A, B) && obbHit(A, B)) return other.def.name;
  }
  if (!par) for (const B of OBST) if (vOver(A, B) && obbHit(A, B)) return B.name;
  return null;
}
// Opens from `from` to `to` step by step — stops just before the first obstacle. Closing is always allowed.
function limitJoint(it, o, from, to) {
  if (to <= from) { setJoint(o, to); return to; }
  let ok = from;
  for (let v = from + 1; v <= to; v++) { setJoint(o, v); if (jointBlocked(it, o)) break; ok = v; }
  setJoint(o, ok); return ok;
}
// Two-way version for parts that can collide in both directions (TV arm: swivel, tilt, folding back at an angle):
// steps from `from` to `to` and stops before the first collision of the `chk` joint's solids
function stepJoint(it, o, chk, from, to) {
  let v = from; lastBlock = '';
  while (v !== to) { const nv = v + Math.sign(to - v); setJoint(o, nv); const hit = jointBlocked(it, chk); if (hit) { lastBlock = hit; break; } v = nv; }
  setJoint(o, v); return v;
}
// Swivel that pulls its arm out as needed (hg.extend = the extension joint's key): when the turning edge would go into
// the wall, the arm extends a step at a time (up to its max) before the swivel stops
function stepTurn(it, o, from, to) {
  const h = o.userData.hinge, ex = jointObj(it, h.extend), eh = ex.userData.hinge; let v = from, e = jointVal(it, ex); lastBlock = '';
  while (v !== to) {
    const nv = v + Math.sign(to - v); setJoint(o, nv);
    let hit = jointBlocked(it, ex);
    while (hit === 'ściana' && e < eh.max) { setJoint(ex, ++e); hit = jointBlocked(it, ex); }
    if (hit) { lastBlock = hit; setJoint(o, v); break; }
    v = nv;
  }
  setJoint(o, v); setJoint(ex, e); storeJoint(it.id, h.extend, e); return v;
}
// Retracting an arm (hg.untwist = joints to straighten): when the part would hit the wall, those joints step back
// towards 0 first; then the retraction goes on
function stepRetract(it, o, from, to) {
  if (to >= from) return stepJoint(it, o, o, from, to);
  const tw = o.userData.hinge.untwist.map(k => jointObj(it, k)).filter(Boolean); let v = from; lastBlock = '';
  while (v > to) {
    setJoint(o, v - 1); let hit = jointBlocked(it, o);
    while (hit === 'ściana') {
      const r = tw.find(t => jointVal(it, t) !== 0); if (!r) break;
      const rv = jointVal(it, r); storeJoint(it.id, r.userData.hinge.key, rv - Math.sign(rv)); setJoint(r, rv - Math.sign(rv)); hit = jointBlocked(it, o);
    }
    if (hit) { lastBlock = hit; break; }
    v--;
  }
  setJoint(o, v);
  // fully folded: the mount lies flat, so the swivel and tilt go back to straight as well
  if (v === 0) for (const t of tw) { const tv = stepJoint(it, t, o, jointVal(it, t), 0); storeJoint(it.id, t.userData.hinge.key, tv); }
  return v;
}
// Moves a joint to `to` the way its hinge asks for (swivel with auto-extension, retraction that straightens, two-way
// checks, or the plain one-way stop)
function moveJoint(it, o, to) {
  const h = o.userData.hinge, from = jointVal(it, o);
  if (h.turn && h.extend) return stepTurn(it, o, from, to);
  if (h.untwist) {
    const v = stepRetract(it, o, from, to);
    // folded flat it takes its full width on the wall again: slide it clear of the door trim or the corner
    if (it.def.wallSpan) { storeJoint(it.id, h.key, v); const w = wallOf(it.id), l = lay(it.id); if (w) hangOn(it.id, w.w, w.u, l.elev); }
    return v;
  }
  if (h.check || h.dynamic) return stepJoint(it, o, h.check ? jointObj(it, h.check) : o, from, to);
  return limitJoint(it, o, from, to);
}
// After furniture moves: doors that now intersect something close until they are collision-free
function fitJoints() {
  for (const it of items.values()) {
    if (lay(it.id).hidden) continue;
    it.model.traverse(o => {
      const h = o.userData.hinge; if (h?.kind !== 'furn') return;
      if (h.obj && h.obj !== o) return; // helper handle of the same joint
      let v = jointVal(it, o); if (v <= 0 || !jointBlocked(it, o)) return;
      while (v > 0) { v = Math.max(0, v - 1); setJoint(o, v); if (!jointBlocked(it, o)) break; }
      storeJoint(it.id, h.key, v);
    });
  }
}
// Clamp to bounds: the room (walls) or the parent piece's desktop
function clampPos(id, l) {
  const def = items.get(id).def, a = (l.rot || 0) * DEG, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const hx = (c * def.dims.w + s * def.dims.d) / 2, hy = (s * def.dims.w + c * def.dims.d) / 2;
  const cl = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
  if (l.parent) {
    const p = items.get(l.parent).def.dims;
    l.x = cl(l.x || 0, -p.w / 2 + hx, p.w / 2 - hx); l.z = cl(l.z || 0, -p.d / 2 + hy, p.d / 2 - hy);
  } else {
    l.x = cl(l.x, RB.x0 + hx, RB.x1 - hx); l.y = cl(l.y, RB.y0 + hy, RB.y1 - hy);
    if (def.wall) l.elev = cl(l.elev || 0, 0, H - def.dims.h);
    if (def.ceiling) l.drop = Math.round(cl(dropOf(def, l), ...(def.dropRange || [45, 140])));
  }
  for (const k of ['x', 'y', 'z', 'elev']) if (l[k] != null) l[k] = Math.round(l[k] * 10) / 10;
  return l;
}
let lastBlock = '';
function commit(id, l) {
  const cur = state.layout[id] = { ...(state.layout[id] || {}) }, it = items.get(id);
  const rebuild = it.def.ceiling && l.drop != null && l.drop !== dropOf(it.def, lay(id));
  for (const k of ['x', 'y', 'z', 'rot', 'elev', 'drop']) if (l[k] != null) cur[k] = l[k];
  if (rebuild) buildModel(it);
  place(it);
  fitJoints();
  fitDoor();
}
// Attempt a move/rotation; on collision, slide along the obstacle or stay put
function tryMove(id, patch) {
  const prev = lay(id), cand = clampPos(id, { ...prev, ...patch });
  const hits = hitIds(id, cand), hit = hits.length ? hitName(hits[0]) : null;
  if (!hit) { commit(id, cand); lastBlock = ''; return true; }
  // already colliding (e.g. a layout saved before a dimension change, or a re-shown hidden piece) — allow
  // moving it out, but without entering new obstacles
  const now = hitIds(id, clampPos(id, { ...prev }));
  if (now.length && hits.every(h => now.includes(h))) { commit(id, cand); lastBlock = ''; return true; }
  const k = prev.parent ? 'z' : 'y';
  if (patch.rot == null && patch.elev == null && patch.drop == null) {
    for (const alt of [{ ...prev, x: cand.x }, { ...prev, [k]: cand[k] }]) {
      clampPos(id, alt);
      if (!hitIds(id, alt).length) { commit(id, alt); lastBlock = hit; return true; }
    }
  }
  lastBlock = hit; return false;
}

// ---------- room ----------
const tileOn = () => state.wallTile !== 'none';
function paintWalls(i) { for (const [k, c] of state.walls.entries()) if (i == null || i === k) room.setWallFinish(k, tileOn() ? state.wallTile : null, c); }
function applyAll() {
  paintWalls();
  room.setFloor(state.floor, 'sciana'); // square tiles: no laying direction; the hall behind the passage keeps its own vinyl
  outside.setTerrace(state.terrace);
  room.rebuildFixtures(state);
  room.ceiling.visible = state.view.ceiling;
  applyLight();
}

// ---------- lighting ----------
let envF = 1;
// Environment reflections (envMap) dimmed at night. Also covers materials swapped out by the cutaway
// (walls then use hiddenMat, fixtures keep the original in userData.mat0), so they do not return daylit after orbiting.
function applyEnv() {
  const set = new Set(room.walls.map(w => w.mat));
  scene.traverse(o => { for (const m of [o.material, o.userData.mat0].flat()) if (m) set.add(m); });
  for (const m of set) if ('envMapIntensity' in m) { m.userData.envBase ??= m.envMapIntensity; m.envMapIntensity = m.userData.envBase * envF; }
}
const sstep = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
// Sun position for central Poland (~52° N, 18.5° E). On the plan north = −z (towards the first wall), east = +x.
// Direct sun gets in only through windows; walls (even hidden ones) and the ceiling cast shadows.
// ROOM.facing turns the compass to the plan: the bearing of the plan's −y (towards wall 0); 0 = north.
const FACING = (ROOM.facing || 0) * DEG;
function sunPos(time, date) {
  const d = SUN_DATES.find(x => x.id === date) || SUN_DATES[0], lat = SITE.lat * DEG;
  const dec = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + d.n) / 365);
  const B = 2 * Math.PI * (d.n - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B); // equation of time (min)
  const solar = time + (4 * (SITE.lon - 15 * d.tz) + eot) / 60, h = (solar - 12) * 15 * DEG;
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h));
  let az = Math.acos(Math.min(1, Math.max(-1, (Math.sin(dec) - Math.sin(alt) * Math.sin(lat)) / (Math.cos(alt) * Math.cos(lat)))));
  if (h > 0) az = 2 * Math.PI - az; // azimuth measured clockwise from north
  return { alt, az };
}
// A room without a window gets no daylight at all: the sun and the sky stay at night, only the lamps light it
// (the panel then has no day / time controls).
function applyLight() {
  let { alt, az } = sunPos(state.light.time, state.light.date); if (!winO) alt = -30 * DEG;
  const a = alt / DEG;
  const el = Math.max(alt, 0.5 * DEG); // keep the directional light just above the horizon (it fades out anyway)
  const pa = az - FACING; // azimuth relative to the plan's "up" (wall 0 outward)
  sun.position.copy(C).add(new THREE.Vector3(Math.sin(pa) * Math.cos(el), Math.sin(el), -Math.cos(pa) * Math.cos(el)).multiplyScalar(6));
  sun.intensity = 3.0 * sstep(-0.5, 12, a);                                  // low sun — through a thick layer of atmosphere
  sun.color.set(0xff9a5a).lerp(new THREE.Color(0xfff3e2), sstep(2, 30, a));  // orange at sunrise/sunset
  const sky = sstep(-7, 32, a);                                              // civil twilight from −6°
  hemi.intensity = 0.015 + 0.42 * sky;
  hemi.color.set(0x2e3a58).lerp(new THREE.Color(0xf4f6fb), sstep(-5, 25, a));
  envF = 0.05 + 0.95 * sky;
  // the landscape seen through an open entrance door follows the real sun even when the room has no window
  { const ao = sunPos(state.light.time, state.light.date).alt / DEG; outside.setDay(sstep(-7, 22, winO ? a : ao)); }
  room.dayF = sstep(-7, 22, a); if (room.frostedGlass) room.frostedGlass.emissiveIntensity = 0.14 * room.dayF; // frosted pane glows with daylight
  applyEnv(); applyLamps();
}
// Ceiling spot(s) on a switch (circuits as in ROOM.electrical) and a dimmer. Intensities are scaled to the scene sun (3), not
// physical candela; the dimmer scales light and lens glow linearly (k = power / 100).
function applyLamps() {
  const sw = state.light.spots, k = state.light.power / 100; let n = 0;
  for (const li of room.spotLights) {
    const on = sw === 'all' || sw === String(li.userData.circuit); n += on;
    li.intensity = on ? 3.575 * k : 0; // owner: max output +30 % (was 2.75)
    li.userData.lens.emissiveIntensity = on ? 0.6 + 2.4 * k : 0;
  }
  // lamps (items with userData.lamp): each one on its own switch; the same dimmer. Intensities scaled like the
  // spots (to the scene sun), not physical candela
  const lw = state.light.lamps; let nl = 0;
  for (const it of items.values()) {
    const u = it.model?.userData.lamp; if (!u) continue;
    // the ceiling lamp (def.ceilLamp) has its own switch; pendants share the pendant switch
    const on = (it.def.ceilLamp ? state.light.ceil === 'on' : lw.includes(it.id)) && shownItem(it); nl += on * (u.k || 1);
    if (u.cct) { const c = CCT[state.light.cct]; u.lights.forEach(li => li.color.setHex(c)); [...u.bulbs, ...u.shades].forEach(m => m.emissive.setHex(c)); }
    u.lights.forEach(li => { li.intensity = on ? 4.8 * (u.k || 1) * k : 0; }); // owner: +50 % (was 3.2)
    u.bulbs.forEach(m => { m.emissiveIntensity = on ? 0.5 + 3.5 * k : 0; });
    u.shades.forEach(m => { m.emissiveIntensity = on ? (0.05 + 0.25 * k) * (u.shadeK || 1) : 0; });
  }
  bounce.intensity = 0.143 * n * k + 0.15 * nl * k; // indirect light follows the spots (+30 %) and the pendants
  // no window: the lamps are the only light. In a small white-tiled room one spot lights everything through
  // reflections — stronger bounce, and the environment reflections follow the lamps instead of the sky
  if (!winO) { bounce.intensity = 0.75 * Math.min(n, 1) * k + 0.6 * nl * k; envF = 0.05 + 0.45 * Math.min(n, 1) * k; applyEnv(); }
}
// actually visible (whole ancestor chain up to the scene) — an item on a hidden desk is hidden too
const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
const shownItem = it => shown(it.holder);
fitJoints(); // saved layout: cabinet doors must not be left inside a wall
lightsReady = true;
applyAll();

// ---------- views ----------
const P = (x, y, z) => new THREE.Vector3(x * CM, y * CM, z * CM);
const W = RB.x1, D = RB.y1;
const VIEWS = {
  // vestibule (plan cm): the corner view comes in over the hall-passage wall towards the garage door, the bench and the
  // entrance door; the opposite one from outside the entrance wall (cut away) towards the wardrobes and the mirror
  naroznik: () => [P(330, 320, 370), P(60, 50, 150)],
  tyl: () => [P(-60, 290, -100), P(120, 70, 340)],
  gora: () => [C.clone().add(new THREE.Vector3(0, 8.5, 0.02)), C.clone()],
};
let tween = null;
function go(v, instant) {
  const [p, t] = VIEWS[v]();
  document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { camera.position.copy(p); controls.target.copy(t); controls.update(); return; }
  tween = { p0: camera.position.clone(), t0: controls.target.clone(), p, t, s: performance.now() };
}
$('views').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { go(b.dataset.v); try { history.replaceState(null, '', '#' + b.dataset.v); } catch (err) { /* iframe */ } } });
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS[v]) go(v); });

// ---------- selection, rotation ring ----------
const ACC = 0xff4f00;
const box = new THREE.BoxHelper(undefined, ACC); box.visible = false; scene.add(box);
const ring = new THREE.Group(); ring.visible = false; scene.add(ring);
const ringMat = new THREE.MeshBasicMaterial({ color: ACC, transparent: true, opacity: 0.85, depthTest: false });
const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 96), ringMat); ringMesh.rotation.x = Math.PI / 2; ring.add(ringMesh);
const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), new THREE.MeshBasicMaterial({ color: ACC, depthTest: false }));
ring.add(knob); ringMesh.renderOrder = knob.renderOrder = 10;
let selected = null;
function updateGizmo() {
  if (!selected) { box.visible = ring.visible = false; return; }
  const it = items.get(selected), l = lay(selected);
  const vis = shownItem(it);
  box.setFromObject(it.holder); box.visible = vis;
  ring.visible = vis && !it.def.wall;
  if (!ring.visible) return;
  const wp = new THREE.Vector3(); it.holder.getWorldPosition(wp);
  const r = Math.hypot(it.def.dims.w, it.def.dims.d) / 2 * CM + 0.06;
  ring.position.set(wp.x, wp.y + 0.012, wp.z);
  ringMesh.scale.setScalar(r);
  const q = new THREE.Quaternion(); it.holder.getWorldQuaternion(q);
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  knob.position.set(f.x * r, 0, f.z * r);
}
function select(id) { selected = id; updateGizmo(); renderItems(); }

// ---------- pointer: move, rotate, hinges, hanging ----------
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let mode = null, down = null;
function setPtr(e) { const r = canvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ptr, camera); }
function pick() {
  const roots = [...items.values()].filter(i => i.holder.parent === scene).map(i => i.holder);
  const walls = room.walls.filter(w => !w.hidden);
  const hits = ray.intersectObjects([...roots, ...walls.map(w => w.mesh), ...walls.map(w => w.fixtures)], true);
  for (const h of hits) {
    if (!shown(h.object) || h.object.isLine || h.object.material?.colorWrite === false) continue;
    let p = h.object;
    // a button part carries its key as a string; the model root's userData.press is the action map — not a button
    const btn = o => typeof o.userData.press === 'string';
    while (p && !p.userData.itemId && !p.userData.hinge && !btn(p) && p.userData.wall == null) p = p.parent;
    if (!p) continue; // skirting, electrical boxes etc. — skip
    if (btn(p)) { let q = p; while (q && !q.userData.itemId) q = q.parent; return { press: p.userData.press, item: q?.userData.itemId, point: h.point }; }
    if (p.userData.itemId) return { item: p.userData.itemId, point: h.point };
    // flaps with a grip zone (WC seat/lid): only the front part lifts them, the rest grabs the whole item
    // a joint's zone may say 'move' (TV: grabbed by the middle it slides along the wall like any wall item)
    if ((p.userData.hinge?.grip != null && p.worldToLocal(h.point.clone()).y / CM < p.userData.hinge.grip) || p.userData.hinge?.zone?.(h.point) === 'move') { while (p && !p.userData.itemId) p = p.parent; if (p) return { item: p.userData.itemId, point: h.point }; continue; }
    if (p.userData.hinge) { if (p.userData.hinge.obj) p = p.userData.hinge.obj; let q = p; while (q && !q.userData.itemId) q = q.parent; return { hinge: p, item: q?.userData.itemId, point: h.point }; }
    if (p.userData.wall != null) return { wall: p.userData.wall, point: h.point };
  }
  return null;
}
function hitPlaneY(y) { const v = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), v) ? v : null; }
function baseY(it) { const v = new THREE.Vector3(); it.holder.getWorldPosition(v); return v.y; }
const toLocal = (it, v) => { const par = it.holder.parent; return par === scene ? v.clone() : par.worldToLocal(v.clone()); };
const angleAt = (c, p) => Math.atan2(p.x - c.x, p.z - c.z) / DEG;

// wall under the cursor (for hanging items): nearest hit on the inner face of a visible wall
function wallUnderRay() {
  let best = null;
  for (const w of room.walls) {
    if (w.hidden) continue;
    const n = w.n3, dn = ray.ray.direction.dot(n); if (dn >= 0) continue;
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(w.a[0] * CM, 0, w.a[1] * CM));
    const v = new THREE.Vector3(); if (!ray.ray.intersectPlane(pl, v)) continue;
    const u = ((v.x / CM - w.a[0]) * w.d[0] + (v.z / CM - w.a[1]) * w.d[1]);
    if (u < -5 || u > w.L + 5 || v.y < 0 || v.y > H * CM) continue;
    const dist = v.distanceTo(ray.ray.origin);
    if (!best || dist < best.dist) best = { w, u, v: v.y / CM, dist };
  }
  return best;
}
function hangOn(id, w, u, elev) {
  const it = items.get(id), def = it.def, prev = lay(id), half = (def.wallSpan?.(prev) ?? def.dims.w) / 2;
  u = Math.min(w.L - half, Math.max(half, u));
  elev = Math.min(H - def.dims.h, Math.max(0, elev));
  // do not cover the window or the door (including the trim)
  for (const o of w.ops) {
    const a0 = o.offset - (o.type === 'door' ? 7 : 3), a1 = o.offset + o.width + (o.type === 'door' ? 7 : 3);
    const b0 = o.sill || 0, b1 = (o.sill || 0) + o.height + (o.type === 'door' ? 7 : 3);
    if (u + half > a0 && u - half < a1 && elev + def.dims.h > b0 && elev < b1) {
      const left = a0 - half, right = a1 + half;
      u = (Math.abs(u - left) < Math.abs(u - right) && left >= half) || right > w.L - half ? left : right;
      if (u < half - 0.1 || u > w.L - half + 0.1) return false;
    }
  }
  const dd = def.dims.d / 2 + (prev.out || 0); // out: mounted on a wall panel (a socket on the splashback)
  const x = w.a[0] + w.d[0] * u + w.n[0] * dd, y = w.a[1] + w.d[1] * u + w.n[1] * dd;
  const rot = Math.round(Math.atan2(w.n[0], w.n[1]) / DEG);
  const cand = { ...lay(id), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, rot, elev: Math.round(elev) };
  const hit = collides(id, cand);
  if (hit) { lastBlock = hit; return false; }
  // parts away from the wall (TV on its arm) must not end up in a wall or another piece: checked at the new spot
  // before committing, so fitJoints does not fold the arm back to make room
  const jc = def.moveCheck && jointObj(it, def.moveCheck);
  if (jc) {
    const had = state.layout[id];
    state.layout[id] = { ...(had || {}), x: cand.x, y: cand.y, rot: cand.rot, elev: cand.elev }; place(it);
    const jh = jointBlocked(it, jc);
    if (had) state.layout[id] = had; else delete state.layout[id];
    place(it);
    if (jh) { lastBlock = jh; return false; }
  }
  commit(id, cand); lastBlock = '';
  return true;
}
function wallOf(id) { // wall the item hangs on (the nearest one, facing the same way as its front)
  const l = lay(id); let best = null;
  for (const w of room.walls) {
    const u = (l.x - w.a[0]) * w.d[0] + (l.y - w.a[1]) * w.d[1], dist = (l.x - w.a[0]) * w.n[0] + (l.y - w.a[1]) * w.n[1];
    if (u < 0 || u > w.L) continue;
    if (!best || Math.abs(dist) < best.dist) best = { w, u, dist: Math.abs(dist) };
  }
  return best;
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  down = { x: e.clientX, y: e.clientY, b: e.button };
  setPtr(e);
  const rotKey = e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
  // rotation ring
  if (e.button === 0 && ring.visible && ray.intersectObjects([knob, ringMesh], false).length) {
    startRotate(items.get(selected), e); return;
  }
  const h = pick();
  if (!h) return;
  if (h.press && e.button === 0 && !rotKey) { // push button: press it, do not drag
    select(h.item); pressItem(h.item, h.press);
    mode = { kind: 'press' }; controls.enabled = false; canvas.setPointerCapture(e.pointerId); e.preventDefault(); return;
  }
  if (h.hinge && !(rotKey && h.item && !items.get(h.item).def.wall)) {
    // door, window, cabinet door, drawer, lid — dragging
    if (e.button !== 0) return;
    if (h.item) select(h.item);
    const hg = h.hinge.userData.hinge;
    if (hg.kind === 'furn') {
      const it = items.get(h.item), hp = hitPlaneY(h.point.y);
      // a joint may hand the drag to another one by where it is grabbed (TV: the sides swivel it, the middle pulls it out)
      const zk = hg.zone?.(h.point), obj = (zk && jointObj(it, zk)) || h.hinge, oh = obj.userData.hinge;
      mode = { kind: 'joint', it, obj, y: h.point.y, v0: jointVal(it, obj), p0: hp ? obj.parent.worldToLocal(hp.clone()) : null };
      if (oh.turn && mode.p0) { const c = oh.turn(); mode.a0 = Math.atan2(mode.p0.x - c.x, mode.p0.z - c.z) / DEG; }
    } else mode = { kind: 'hinge', obj: h.hinge, y: h.point.y };
  } else if (h.item) {
    const it = items.get(h.item);
    select(h.item);
    if (rotKey && !it.def.wall) { startRotate(it, e); return; }
    if (e.button !== 0) return;
    if (it.def.wall) {
      const ww = wallOf(it.id);
      mode = { kind: 'hang', it, offU: ww ? ww.u - (wallUnderRay()?.u ?? ww.u) : 0, offV: (lay(it.id).elev || 0) - h.point.y / CM };
    } else {
      const y = baseY(it), hp = hitPlaneY(y); if (!hp) return;
      mode = { kind: 'move', it, y, off: it.holder.position.clone().sub(toLocal(it, hp)) };
    }
  } else return;
  controls.enabled = false; canvas.setPointerCapture(e.pointerId); e.preventDefault();
}, { capture: true });
function startRotate(it, e) {
  const y = baseY(it), c = new THREE.Vector3(); it.holder.getWorldPosition(c);
  const hp = hitPlaneY(y) || c.clone().add(new THREE.Vector3(0, 0, 1));
  mode = { kind: 'rotate', it, y, c, a0: angleAt(c, hp), r0: lay(it.id).rot || 0 };
  controls.enabled = false; canvas.setPointerCapture(e.pointerId); e.preventDefault();
}
canvas.addEventListener('pointermove', e => {
  if (!mode) { hover(e); return; }
  setPtr(e);
  if (mode.kind === 'move') {
    const hp = hitPlaneY(mode.y); if (!hp) return;
    const p = toLocal(mode.it, hp).add(mode.off), l = lay(mode.it.id);
    tryMove(mode.it.id, l.parent ? { x: p.x / CM, z: p.z / CM } : { x: p.x / CM, y: p.z / CM });
  } else if (mode.kind === 'rotate') {
    const hp = hitPlaneY(mode.y); if (!hp) return;
    let r = mode.r0 + angleAt(mode.c, hp) - mode.a0;
    const step = e.altKey ? 1 : e.shiftKey ? 15 : 5;
    r = Math.round(r / step) * step; r = ((r + 180) % 360 + 360) % 360 - 180;
    tryMove(mode.it.id, { rot: r });
  } else if (mode.kind === 'hang') {
    const wh = wallUnderRay(); if (!wh) return;
    hangOn(mode.it.id, wh.w, wh.u + mode.offU, wh.v + mode.offV);
  } else if (mode.kind === 'joint') {
    const o = mode.obj, hg = o.userData.hinge; let v;
    if (hg.turn) {
      // swivel about a vertical axis (hg.turn() = pivot in the parent's frame): the grabbed point follows the pointer
      const hp = hitPlaneY(mode.y); if (!hp || mode.a0 == null) return;
      const p = o.parent.worldToLocal(hp.clone()), c = hg.turn();
      let d = Math.atan2(p.x - c.x, p.z - c.z) / DEG - mode.a0; d = ((d + 540) % 360) - 180;
      v = mode.v0 + d;
    } else if (hg.slide) {
      const hp = hitPlaneY(mode.y); if (!hp || !mode.p0) return;
      const lp = o.parent.worldToLocal(hp.clone());
      v = mode.v0 + (hg.slide === 'x' ? hg.dir * (lp.x - mode.p0.x) : lp.z - mode.p0.z) / CM * (hg.k || 1);
    } else if (hg.axis === 'x') {
      // plane perpendicular to the lid's hinge axis
      const wp = o.getWorldPosition(new THREE.Vector3()), ax = new THREE.Vector3(1, 0, 0).transformDirection(o.parent.matrixWorld);
      const hp = new THREE.Vector3(); if (!ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(ax, wp), hp)) return;
      const p = o.parent.worldToLocal(hp).sub(o.position);
      v = Math.atan2(p.y, p.z) / DEG; if (v < -90) v += 360;
    } else {
      const hp = hitPlaneY(mode.y); if (!hp) return;
      const p = o.parent.worldToLocal(hp.clone()).sub(o.position);
      v = Math.atan2(hg.s * p.z, hg.dir * p.x) / DEG; if (v < -90) v += 360;
    }
    v = Math.round(Math.max(hg.min ?? 0, Math.min(hg.max, v)));
    v = moveJoint(mode.it, o, v);
    storeJoint(mode.it.id, hg.key, v); linkJoints(mode.it, hg.key);
  } else if (mode.kind === 'hinge') {
    const hp = hitPlaneY(mode.y); if (!hp) return;
    const a = Math.round(room.hingeAngleFrom(mode.obj, hp));
    room.setHingeAngle(mode.obj, a);
    state.open[mode.obj.userData.hinge.key] = a; syncSliders();
  }
  updateGizmo(); renderSel();
});
function endPointer(e) {
  if (mode) { const jt = mode.kind === 'joint'; controls.enabled = true; mode = null; if (jt) fitDoor(); save(); renderSel(); return; } // a joint (attic ladder) may change the door stops
  if (!down || e.button !== 0 || down.b !== 0) return;
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  setPtr(e);
  const h = pick();
  if (h && h.wall != null) { activeWall = h.wall; openSec('sciany'); renderWalls(); }
  if (!h || !h.item) select(null);
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', () => { if (mode) { controls.enabled = true; mode = null; save(); } });
let hoverT = 0;
function hover(e) {
  if (hoverT) return;
  hoverT = requestAnimationFrame(() => {
    hoverT = 0; setPtr(e);
    const onRing = ring.visible && ray.intersectObjects([knob, ringMesh], false).length;
    const h = onRing ? null : pick();
    canvas.style.cursor = onRing ? 'ew-resize' : h?.press ? 'pointer' : h && (h.item || h.hinge) ? 'grab' : '';
  });
}

addEventListener('keydown', e => {
  if (!selected || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts (Ctrl+R etc.) untouched
  const st = e.shiftKey ? 10 : 1, k = e.key.toLowerCase(), l = lay(selected), it = items.get(selected);
  const par = !!l.parent;
  if (it.def.wall) {
    const ww = wallOf(selected);
    if (e.key === 'PageUp' || e.key === 'ArrowUp') ww && hangOn(selected, ww.w, ww.u, (l.elev || 0) + st);
    else if (e.key === 'PageDown' || e.key === 'ArrowDown') ww && hangOn(selected, ww.w, ww.u, (l.elev || 0) - st);
    else if (e.key === 'ArrowLeft') ww && hangOn(selected, ww.w, ww.u - st, l.elev || 0);
    else if (e.key === 'ArrowRight') ww && hangOn(selected, ww.w, ww.u + st, l.elev || 0);
    else if (e.key === 'Escape') select(null);
    else return;
  } else if (it.def.ceiling && (e.key === 'PageUp' || e.key === 'PageDown')) tryMove(selected, { drop: dropOf(it.def, l) + (e.key === 'PageUp' ? -st : st) });
  else if (k === 'r') tryMove(selected, { rot: ((l.rot || 0) + 90 + 180) % 360 - 180 });
  else if (k === 'q') tryMove(selected, { rot: (l.rot || 0) - 15 });
  else if (k === 'e') tryMove(selected, { rot: (l.rot || 0) + 15 });
  else if (e.key === 'ArrowLeft') tryMove(selected, { x: (l.x || 0) - st });
  else if (e.key === 'ArrowRight') tryMove(selected, { x: (l.x || 0) + st });
  else if (e.key === 'ArrowUp') tryMove(selected, par ? { z: (l.z || 0) - st } : { y: l.y - st });
  else if (e.key === 'ArrowDown') tryMove(selected, par ? { z: (l.z || 0) + st } : { y: l.y + st });
  else if (e.key === 'Escape') select(null);
  else return;
  e.preventDefault(); updateGizmo(); save(); renderSel();
});

// ---------- panel ----------
const panel = $('panel');
let activeWall = 0;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sec = (id, title, body, open) => `<details id="s-${id}"${open ? ' open' : ''}><summary>${title}</summary><div class="sec">${body}</div></details>`;
const chips = (group, opts, cur) => `<div class="row">${opts.map(([v, n]) => `<button class="chip" data-g="${group}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${esc(n)}</button>`).join('')}</div>`;
const swatches = (group, opts, cur) => `<div class="row">${opts.map(([n, c]) => `<button class="sw" title="${esc(n)}" aria-label="${esc(n)}" data-g="${group}" data-v="${c}" style="background:${c}" aria-pressed="${c.toLowerCase() === String(cur).toLowerCase()}"></button>`).join('')}</div>`;
const tg = (id, label, on) => `<label class="tg"><span>${label}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}></label>`;

// Room-dependent sections (door, window, terrace, electrical toggle) appear only when ROOM has them.
const lampIds = LAYOUT.filter(l => CATALOG[l.type]?.lamp).map(l => l.id); // switchable lamps (def.lamp)
const lampShort = id => { const l = LAYOUT.find(x => x.id === id), d = CATALOG[l.type]; return l.label || d.short || d.name; }; // label: one of several alike (spots)
const ceilLamp = LAYOUT.map(l => CATALOG[l.type]).find(d => d?.ceilLamp); // main ceiling lamp (own switch, CCT)
const elecN = ROOM.electrical.filter(e => !e.ceiling).length, terraceN = winO && !(winO.sill > 0); // terrace only behind a garden door
const area = (() => { const p = ROOM.points; let A = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; A += x * v - u * y; }); return Math.abs(A) / 2 / 1e4; })();
$('sub').innerHTML = `<b>${RB.x1 - RB.x0} × ${RB.y1 - RB.y0} cm · ${area.toFixed(2).replace('.', ',')} m²</b> · wysokość ${H} cm · ${esc(ROOM.note)}`;
panel.innerHTML = [
  sec('meble', 'Wyposażenie', `<div class="note">Przeciągnij element, aby go przesunąć. Obrót: <b>prawy przycisk</b> lub <b>Ctrl</b> + przeciąganie, albo pomarańczowy uchwyt na pierścieniu (Shift — co 15°, Alt — płynnie). Rzeczy wiszące przeciągasz po ścianie — w górę i w dół. Drzwiczki i szuflady otwierasz, przeciągając je. Nic nie wchodzi w ściany ani w siebie nawzajem; drzwiczki i szuflady zatrzymują się na ścianie albo meblu.</div>
    ${LAYOUT.length ? '' : '<div class="note"><b>Na razie pusto</b> — wyposażenie dojdzie z kolejnymi danymi.</div>'}
    <div class="items" id="items"></div><div id="sel"></div>
    <div class="row"><button class="chip" id="copy">Kopiuj układ (JSON)</button><button class="chip" id="reset-lay">Przywróć ustawienie</button></div><div id="copyout"></div>`, true),
  sec('swiatlo', 'Oświetlenie', `${winO ? `<div class="note">Słońce liczone dla centralnej Polski (~52° N); bezpośrednie światło wpada tylko przez okna.</div>
    <div><div class="lbl">Dzień</div><div id="l-date"></div></div>
    <div><div class="lbl">Godzina: <b id="day-v"></b></div><input type="range" id="l-time" min="0" max="24" step="0.25" value="${state.light.time}" aria-label="Godzina"><div class="note" id="sun-v"></div></div>` : '<div class="note">Bez okna — tylko światło sztuczne.</div>'}
    ${ceilLamp ? `<div><div class="lbl">Plafon (${esc(ceilLamp.name.replace(/^Plafon LED /, ''))})</div><div id="l-ceil"></div></div>
    <div><div class="lbl">Barwa światła plafonu</div><div id="l-cct"></div><div class="note">LED 45 W, 2950 lm, barwa 2700–5000 K i ściemnianie z pilota albo aplikacji.</div></div>` : ''}
    ${lampIds.length ? `<div><div class="lbl">${room.spotLights.length ? 'Lustro LED (własny włącznik)' : 'Lampy'}</div><div id="l-lamps"></div></div>
    ${room.spotLights.length ? '' : `<div><div class="lbl">Jasność (ściemniacz): <b id="l-pv"></b> %</div><input type="range" id="l-power" min="10" max="100" step="5" value="${state.light.power}" aria-label="Jasność lamp"></div>`}` : ''}
    ${room.spotLights.length ? `<div><div class="lbl">${room.spotLights.length > 1 ? `Oczka w suficie (${room.spotLights.length}, jeden włącznik)` : 'Oczko w suficie'}</div><div id="l-spots"></div></div>
    <div><div class="lbl">Jasność (ściemniacz): <b id="l-pv"></b> %</div><input type="range" id="l-power" min="10" max="100" step="5" value="${state.light.power}" aria-label="Jasność oczek"><div class="note">Ściemniacz wymaga ściemnialnych żarówek LED GX53.</div></div>` : ''}`, true),
  sec('podloga', 'Podłoga', `<div class="note">Gres 60 × 60, fuga 2 mm, płytki od narożnika przy drzwiach wejściowych — te same co w łazience. Za drzwiami do garażu ta sama płytka.</div>
    <div class="floors" id="floors"></div>`, false),
  terraceN ? sec('taras', 'Taras', `<div class="note">Deska kompozytowa Liderwood 14 × 300 cm, dwustronna (dwa kolory na jednym profilu), ułożona równolegle do elewacji.</div>
    <div class="floors" id="terraces"></div>`, false) : '',
  sec('sciany', 'Ściany', `<div${WALL_TILES.length ? '' : ' hidden'}><div class="lbl">Wykończenie</div><div id="wtile"></div></div>
    <div id="wpaint"><div class="walls" id="walls"></div>
    <div><div class="lbl" id="wl"></div><div id="wpal"></div></div>
    <div class="row" style="align-items:center"><input type="color" id="wcol" aria-label="Własny kolor"><button class="chip" id="wall-all">Ten kolor na wszystkie ściany</button></div></div>`, false),
  DOORS_IN.length ? sec('drzwi', 'Drzwi', `<div class="note">Skrzydło możesz też otworzyć, przeciągając je w widoku.${entryO ? ' Model, kolor i klamka dotyczą drzwi wewnętrznych — drzwi wejściowe są stałe (Wikęd, antracyt).' : ''}</div>
    <div><div class="lbl">Model</div><div id="d-style"></div></div>
    <div><div class="lbl">Kolor</div><div id="d-col"></div></div>
    <div><div class="lbl">Klamka</div><div id="d-handle"></div></div>
    ${DOORS_IN.map(o => `<div><div class="lbl">${esc(o.name || 'Drzwi')} — zawiasy</div><div id="d-hinge-${esc(o.id)}"></div></div>
    <div><div class="lbl">${esc(o.name || 'Drzwi')} — otwierane</div><div id="d-swing-${esc(o.id)}"></div></div>`).join('')}`, false) : '',
  WINS.length ? sec('okno', WINS.length > 1 ? 'Okna' : winO.sill > 0 ? 'Okno' : 'Drzwi do ogrodu', `<div class="note">${WINS.map(o => `${esc(o.name || 'Okno')}: ${o.width} × ${o.height} cm`).join('; ')}. Za szybami — widok okolicy.</div>
    <div><div class="lbl">Rama od środka</div><div id="w-frame"></div></div>
    ${WINS.some(o => o.sill > 0 && !o.noSill) ? '<div><div class="lbl">Parapet</div><div id="w-sill"></div></div>' : ''}
    ${SIDE_CHOICE ? `<div><div class="lbl">${winO.sashes === 2 ? 'Skrzydło z klamką (patrząc od środka)' : 'Skrzydło otwierane (patrząc od środka)'}</div><div id="w-side"></div></div>` : ''}`, false) : '',
  LEAVES.length ? sec('otwieranie', 'Otwieranie okien i drzwi', `<div class="note">Skrzydło możesz też otworzyć, przeciągając je w widoku. Skrzydła zatrzymują się na meblach — suwak dochodzi tylko do wolnego kąta.</div>
    ${LEAVES.map(l => `<div><div class="lbl">${esc(l.label)}: <span data-leafv="${esc(l.key)}"></span>°</div><input type="range" data-leaf="${esc(l.key)}" min="0" max="90" value="${state.open[l.key]}" aria-label="${esc(l.label)}"></div>`).join('')}`, false) : '',
  sec('listwy', 'Listwy przypodłogowe', `<div><div class="lbl">Kolor</div><div id="sk-c"></div></div><div><div class="lbl">Wysokość</div><div id="sk-h"></div></div>`, false),
  sec('widok', 'Widok', `
    ${tg('t-cut', 'Przekrój — chowaj ściany przed kamerą', state.view.cut === 'auto')}
    ${tg('t-ceiling', 'Sufit', state.view.ceiling)}
    ${elecN ? tg('t-elec', 'Puszki elektryczne (ze zdjęć budowy)', state.view.elec) : ''}`, false),
  sec('dane', 'Źródła i założenia', `<div class="note">
    <b>Pomieszczenie:</b> ${esc(ROOM.note)}<br>
    <b>Wysokość ${H} cm</b> od gotowej podłogi. Wylewka z ogrzewaniem podłogowym ~${ROOM.screed} cm ponad stropem ze zdjęć — wysokości ze zdjęć przeliczone.<br>
    <b>Drzwi wejściowe:</b> WIKĘD Prima Termo, wzór 26I, struktura antracyt z obu stron, ościeżnica Prima ALU 100 × 210 cm (+15 cm poszerzenia Klinaryt pod progiem, schowane w wylewce), otwierane na zewnątrz, zawiasy po lewej patrząc od środka, szyld i klamka inox, osobny górny zamek (oferta na drzwi, zdjęcia). Rama osadzona w licu muru (zdjęcia), ocieplenie przed nią; strony świata nieznane — za otwartymi drzwiami umowny widok okolicy.<br>
    <b>Drzwi do garażu:</b> otwór 90 cm w murze (→ 86), białe jak drzwi w innych pokojach, zawiasy od strony wnęki, otwierane do wiatrołapu (szkic). <b>Przejście do holu:</b> 100 cm w murze (→ 96), bez drzwi. Położenie obu otworów nie jest zwymiarowane na szkicu — szacunek z bloczków na zdjęciach (ok. 230–320 cm od ściany wejściowej), przyjęty przez właściciela.<br>
    <b>Elektryka (ze zdjęć budowy, wysokości liczone po warstwach bloczków ~25 cm i ich długości ~50 cm):</b> przy drzwiach wejściowych na ścianie od holu dwie puszki jedna nad drugą (~115 cm, łączniki światła); przy drzwiach do garażu łącznik ~112 cm, 32 cm od ościeżnicy (druga puszka obok — likwidowana, właściciel); gniazdka nisko (~30 cm) na ścianie od garażu i we wnęce (za szafą) — puszka pod lustrem na ścianie od holu likwidowana (właściciel); puszka wysoko w narożniku nad drzwiami wejściowymi likwidowana (właściciel). Gniazdka można przesuwać.<br>
    <b>Oświetlenie:</b> trzy oczka natynkowe GX53 w rzędzie wzdłuż pomieszczenia, jak w łazience (Ø8,2 × 6 cm), na jednym włączniku; rozmieszczone symetrycznie między ścianą z drzwiami wejściowymi a frontem szaf (390 cm): co 130 cm, 65 cm od ściany i od szaf (właściciel).<br>
    <b>Szafy:</b> 2 × IKEA PAX 100 × 58 × 236 z drzwiami FORSAND białymi 50 × 229 (razem 200 × 60 cm, wnęka 200 po tynkach — właściciel); w środku półka i drążek; bez uchwytów (założenie). Drzwi się otwierają.<br>
    <b>Lustro:</b> alasta.pl Monaco 80 × 150, tafla AGC MIROX 4 mm, 25 mm od ściany, krawędź szlifowana i polerowana, taśma LED 12 V za taflą (poświata na ścianie), barwa neutralna, bez własnego włącznika — na łącznik ścienny (dane producenta); promień narożników ~10 cm ze zdjęcia (nie podany).<br>
    <b>Konsola:</b> BRW NORA-M orzech, czarna podstawa (brw.pl, 341732) — 80 × 28 × 76,5 cm; z rysunku wymiarowego skrzynka 80 × 28 × 16,5 na stalowym stelażu 76 × 24,5, spód skrzynki 60 cm nad podłogą. Jedna szuflada na całą szerokość, front ryflowany, wąski czarny uchwyt we frezie; profil stelaża ~2 cm i grubości płyt — szacunek ze zdjęć. Stoi na ścianie od garażu naprzeciw lustra, między gniazdkiem a skrzydłem drzwi do garażu (można przesunąć).<br>
    <b>Schody strychowe:</b> FAKRO LWT Super Thermo, 4-segmentowe, otwór 70 × 100 (wybór właściciela): skrzynka 68 × 98 × 22, biała klapa 8 cm ~5 mm poniżej sufitu, drabinka sosnowa, stopnie 8 cm co 25 cm, długość stopni 34 cm, wysokość pomieszczenia 258–280 cm (nóżki przycinane), C = 118 cm (dane producenta). Kąt drabinki ~67° z C liczonego od krawędzi otworu po stronie zawiasu, przekrój boczków, równe segmenty — założenia; mechanizm i poręcz uproszczone. Położenie ustawia właściciel; rozkładanie zatrzymuje się na przeszkodzie.<br>
    <b>Garderoba:</b> zestaw ławka z szafką na buty i siedziskiem + panel z półką i trzema haczykami: 70 × 36, wysokość zestawu 146 cm, płyta wiórowa dąb + czerń (dane sprzedawcy); ławka 49 cm z czarnym siedziskiem, drzwiczki z lamelami 40 cm i otwarta półka 30 cm, panel 57 × 95 zawieszony 76 cm nad podłogą — proporcje ze zdjęć. Zestaw stoi przy ścianie z drzwiami wejściowymi, od strony garażu (układ właściciela).</div>
    <button class="chip" id="reset-all">Przywróć wszystkie ustawienia</button>`, false),
].join('');

function openSec(id) { const d = $('s-' + id); if (d && !d.open) d.open = true; }

function renderWalls() {
  $('wtile').innerHTML = chips('wtile', [...WALL_TILES.map(t => [t.id, `Płytki ${t.name} ${t.tile}`]), ['none', 'Farba']], state.wallTile);
  $('wpaint').hidden = tileOn();
  $('walls').innerHTML = room.walls.map(w => `<button class="wall" data-w="${w.i}" aria-pressed="${w.i === activeWall}"><i style="background:${state.walls[w.i]}"></i><span>${esc(w.name)}<small style="display:block;color:var(--mute);font-size:12px">${Math.round(w.L)} cm</small></span></button>`).join('');
  $('wl').textContent = 'Kolor: ' + room.walls[activeWall].name;
  $('wpal').innerHTML = swatches('wall', WALL_COLORS, state.walls[activeWall]);
  $('wcol').value = state.walls[activeWall];
}
function renderTerraces() {
  if (!terraceN) return;
  $('terraces').innerHTML = TERRACES.map(t => `<button class="floor" data-ter="${t.id}" aria-pressed="${t.id === state.terrace}" title="Liderwood ${t.code} — ${esc(t.name)}"><img alt="" src="assets/taras/${t.id}-t.jpg"><span>${esc(t.name)}<small style="display:block;color:var(--mute)">${t.code}</small></span></button>`).join('');
}
function renderFloors() {
  $('floors').innerHTML = FLOORS.map(f => `<button class="floor" data-f="${f.id}" aria-pressed="${f.id === state.floor}" title="${f.line} ${f.name} — ${f.code}, ${f.tile}"><img alt="" loading="lazy" src="${floorThumb(f.id)}"><span>${esc(f.name)}<small style="display:block;color:var(--mute)">${f.line} · ${f.code}</small></span></button>`).join('');
}
function renderFixed() {
  $('sk-c').innerHTML = swatches('skc', [['Białe', '#f2f1ee'], ['Jak ściana', 'wall'], ['Dąb', '#b98a55'], ['Czarne', '#1c1c1e'], ['Grafit', '#3d3f42']], state.skirting.color)
    .replace('background:wall', 'background:linear-gradient(135deg,#fff 50%,#ccc 50%)');
  $('sk-h').innerHTML = chips('skh', [[0, 'Brak'], [6, '6 cm'], [8, '8 cm'], [10, '10 cm'], [12, '12 cm']], state.skirting.h);
  if (DOORS_IN.length) {
    $('d-style').innerHTML = chips('dstyle', DOOR_STYLES.map(s => [s.id, s.name]), state.door.style);
    $('d-col').innerHTML = swatches('dcol', DOOR_COLORS, state.door.color);
    $('d-handle').innerHTML = chips('dhandle', HANDLE_COLORS.map(h => [h[0], h[0]]), state.door.handle);
    const nw = room.walls.length; // hinge side named after the neighbouring wall
    for (const o of DOORS_IN) {
      const dw = o.wall, sd = state.doorSides[o.id];
      $(`d-hinge-${o.id}`).innerHTML = chips('dhinge', [['start', `Od strony: ${room.walls[(dw + nw - 1) % nw].name.toLowerCase()}`], ['end', `Od strony: ${room.walls[(dw + 1) % nw].name.toLowerCase()}`]], sd.hinge).replaceAll('data-g=', `data-door="${esc(o.id)}" data-g=`);
      $(`d-swing-${o.id}`).innerHTML = chips('dswing', [['in', 'Do pokoju'], ['out', 'Na zewnątrz']], sd.swing).replaceAll('data-g=', `data-door="${esc(o.id)}" data-g=`);
    }
  }
  if (winO) {
    $('w-frame').innerHTML = swatches('wframe', FRAME_COLORS, state.window.frame);
    if ($('w-sill')) $('w-sill').innerHTML = chips('wsill', [['tile', 'Z płytek, w licu'], ...SILL_COLORS.map(([n, c]) => [c, n]), ['none', 'Brak']], state.window.sill);
    if ($('w-side')) $('w-side').innerHTML = chips('wside', [['right', 'Prawe'], ['left', 'Lewe']], state.window.sashSide);
  }
  renderLight();
  syncSliders();
}
const hhmm = t => `${Math.floor(t)}:${String(Math.round((t % 1) * 60)).padStart(2, '0')}`;
const compass = az => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(az / DEG / 45) % 8];
function renderLight() {
  const L = state.light;
  if ($('l-pv')) { $('l-pv').textContent = L.power; if (document.activeElement?.id !== 'l-power') $('l-power').value = L.power; }
  if ($('l-spots')) $('l-spots').innerHTML = chips('lspots', [['off', 'Wyłączone'], ['all', 'Włączone']], L.spots);
  if ($('l-ceil')) $('l-ceil').innerHTML = chips('lceil', [['off', 'Wyłączony'], ['on', 'Włączony']], L.ceil);
  if ($('l-cct')) $('l-cct').innerHTML = chips('lcct', [['2700', '2700 K'], ['3000', '3000 K'], ['4000', '4000 K'], ['5000', '5000 K']], L.cct);
  // each lamp switches on its own (any combination); 'all' / 'off' set every one
  if ($('l-lamps')) $('l-lamps').innerHTML = `<div class="row">${lampIds.map(id => `<button class="chip" data-g="llamps" data-v="${esc(id)}" aria-pressed="${L.lamps.includes(id)}">${esc(lampShort(id))}</button>`).join('')}</div>`
    + chips('llamps', [['all', 'Wszystkie'], ['off', 'Wyłączone']], L.lamps.length === lampIds.length ? 'all' : L.lamps.length ? '' : 'off');
  if (!winO) return; // no daylight controls
  $('l-date').innerHTML = chips('ldate', SUN_DATES.map(d => [d.id, d.name]), L.date);
  { const { alt, az } = sunPos(L.time, L.date), a = Math.round(alt / DEG), d = SUN_DATES.find(x => x.id === L.date);
    $('day-v').textContent = hhmm(L.time) + (d.tz === 2 ? ' (czas letni)' : ' (czas zimowy)');
    // direct sun through a window: sun above the horizon and on the side its wall faces (outward = −n; plan −y has
    // the bearing ROOM.facing, plan +x is 90° clockwise from it)
    const inWin = a > 0 && WINS.some(o => { const n = room.walls[o.wall].n; return Math.cos(az - FACING - Math.atan2(-n[0], n[1])) > 0.05; });
    $('sun-v').textContent = a > 0 ? `Słońce ${a}° nad horyzontem, od ${compass(az)} (azymut ${Math.round(az / DEG)}°)${winO ? (inWin ? ' — zagląda do okna' : ' — okno w cieniu') : ''}` : a > -6 ? 'Słońce pod horyzontem — zmierzch' : 'Noc'; }
  if (document.activeElement?.id !== 'l-time') $('l-time').value = L.time;
}
function syncSliders() {
  for (const inp of panel.querySelectorAll('input[data-leaf]')) {
    const k = inp.dataset.leaf; if (room.leafMax?.[k] != null) inp.max = room.leafMax[k];
    panel.querySelector(`[data-leafv="${k}"]`).textContent = state.open[k];
    if (document.activeElement !== inp) inp.value = state.open[k];
  }
}
function renderItems() {
  $('items').innerHTML = LAYOUT.filter(l => items.has(l.id)).map(l => {
    const it = items.get(l.id), d = it.def.dims, cur = lay(l.id);
    return `<div class="item" data-sel="${selected === l.id}">
      <button class="nm" data-sel-id="${l.id}">${l.parent ? '↳ ' : ''}${esc(it.def.name)}${l.label ? ` — ${esc(l.label)}` : ''}<small>${it.def.ceiling ? `${it.def.rect ? `${d.w} × ${d.d}` : `Ø${it.def.diam ?? d.w}`} cm · ${it.def.dropRange?.[0] === it.def.dropRange?.[1] ? 'na suficie' : `zwis ${dropOf(it.def, cur)} cm`}` : `${d.w} × ${d.d} × ${d.h} cm`}</small></button>
      <label class="tg" title="Widoczny"><input type="checkbox" data-vis="${l.id}" ${cur.hidden ? '' : 'checked'} aria-label="Pokaż ${esc(it.def.name)}"></label></div>`;
  }).join('');
  renderSel(true);
}
function renderSel(force) {
  const el = $('sel');
  if (!selected) { el.innerHTML = ''; return; }
  const l = lay(selected), par = !!l.parent, it = items.get(selected), wall = !!it.def.wall;
  const ae = document.activeElement;
  // open/close buttons — also updated after the part is dragged with the mouse
  el.querySelectorAll('[data-jk]').forEach(b => { const o = jointObj(it, b.dataset.jk); if (o) b.setAttribute('aria-pressed', String((jointVal(it, o) > 0) === (b.dataset.jv === 'max'))); });
  if (!force && el.firstChild && !(ae && el.contains(ae))) {
    el.querySelectorAll('input[data-k]').forEach(i => { i.value = l[i.dataset.k] ?? 0; });
    el.querySelectorAll('input[data-js]').forEach(i => { const o = jointObj(it, i.dataset.js); if (!o) return; i.value = jointVal(it, o); el.querySelector(`[data-jsv="${i.dataset.js}"]`).textContent = jointVal(it, o); });
    if ($('el-v')) $('el-v').textContent = l.elev || 0;
    if ($('dr-v')) { $('dr-v').textContent = dropOf(it.def, l); $('dr-b').textContent = H - dropOf(it.def, l); }
    $('sel-msg').textContent = lastBlock ? `Zablokowane: ${lastBlock}` : '';
    return;
  }
  if (!force && ae && el.contains(ae)) {
    el.querySelectorAll('input[data-k]').forEach(i => { if (i !== ae) i.value = l[i.dataset.k] ?? 0; });
    $('sel-msg').textContent = lastBlock ? `Zablokowane: ${lastBlock}` : '';
    return;
  }
  const f = (k, label, v) => `<div><label for="f-${k}">${label}</label><input type="number" id="f-${k}" data-k="${k}" value="${v ?? 0}" step="1"></div>`;
  el.innerHTML = `<div class="lbl" style="margin-top:4px">${esc(it.def.name)} — ${par ? 'położenie na blacie' : 'położenie na rzucie'} (cm)</div>
    <div class="grid3">${f('x', 'X', l.x)}${par ? f('z', 'Głębokość', l.z) : f('y', 'Y', l.y)}${wall ? '' : f('rot', 'Obrót °', l.rot)}</div>
    ${wall ? `<div><div class="lbl">Wysokość zawieszenia (dół): <b id="el-v">${l.elev || 0}</b> cm · góra ${(l.elev || 0) + it.def.dims.h} cm</div>
      <input type="range" data-k="elev" id="f-elev" min="0" max="${H - it.def.dims.h}" value="${l.elev || 0}" aria-label="Wysokość zawieszenia"></div>`
    : ''}
    ${it.def.ceiling && !(it.def.dropRange && it.def.dropRange[0] === it.def.dropRange[1]) ? `<div><div class="lbl">Długość zwisu (od sufitu): <b id="dr-v">${dropOf(it.def, l)}</b> cm · dół lampy <b id="dr-b">${H - dropOf(it.def, l)}</b> cm nad podłogą</div>
      <input type="range" data-k="drop" id="f-drop" min="${(it.def.dropRange || [45])[0]}" max="${(it.def.dropRange || [0, 140])[1]}" value="${dropOf(it.def, l)}" aria-label="Długość zwisu"></div>` : ''}
    ${(it.def.variants || []).map(v => `<div><div class="lbl">${esc(v.label)}</div><div class="row">${v.opts.map(([id, nm]) => `<button class="chip" data-var="${v.key}" data-val="${id}" aria-pressed="${(l[v.key] ?? v.def) === id}">${esc(nm)}</button>`).join('')}</div></div>`).join('')}
    ${(it.def.sliders || []).map(sl => { const o = jointObj(it, sl.key), v = o ? jointVal(it, o) : 0; return `<div><div class="lbl">${esc(sl.label)}: <b data-jsv="${sl.key}">${v}</b> ${sl.unit}</div><input type="range" data-js="${sl.key}" min="${sl.min}" max="${sl.max}" value="${v}" aria-label="${esc(sl.label)}"></div>`; }).join('')}
    ${(it.def.actions || []).map(a => { const v = jointVal(it, jointObj(it, a.key) || { userData: { hinge: { key: a.key } } }); return `<div><div class="lbl">${esc(a.label)}</div><div class="row"><button class="chip" data-jk="${a.key}" data-jv="max" aria-pressed="${v > 0}">${esc(a.on)}</button><button class="chip" data-jk="${a.key}" data-jv="0" aria-pressed="${!(v > 0)}">${esc(a.off)}</button></div></div>`; }).join('')}
    ${it.def.size ? `<div><div class="lbl">Rozmiar (szer. × wys., cm)</div><div class="row">${it.def.size.presets.map(([w, h]) => `<button class="chip" data-size="${w}x${h}" aria-pressed="${it.def.dims.w === w && it.def.dims.h === h}">${w} × ${h}</button>`).join('')}</div>
      <div class="grid3"><div><label for="f-sw">Szerokość</label><input type="number" id="f-sw" data-sz="w" value="${it.def.dims.w}" min="${it.def.size.w[0]}" max="${it.def.size.w[1]}" step="1"></div><div><label for="f-sh">Wysokość</label><input type="number" id="f-sh" data-sz="h" value="${it.def.dims.h}" min="${it.def.size.h[0]}" max="${it.def.size.h[1]}" step="1"></div></div></div>` : ''}
    ${wall ? `<div><div class="lbl">Ściana</div><div class="row">${room.walls.map((w, i) => `<button class="chip" data-wall-to="${i}" aria-pressed="${wallOf(selected)?.w === w}">${esc(w.name)}</button>`).join('')}</div></div>` : ''}
    ${it.def.presses ? `<div><div class="lbl">${esc(it.def.pressLabel || 'Spłukiwanie (albo kliknij przycisk na ścianie)')}</div><div class="row">${it.def.presses.map(p => `<button class="chip" data-pk="${p.key}">${esc(p.label)}</button>`).join('')}</div></div>` : ''}
    ${wall ? '' : `<div class="row"><button class="chip" data-rot="-90">↺ 90°</button><button class="chip" data-rot="90">↻ 90°</button><button class="chip" data-rot="-15">−15°</button><button class="chip" data-rot="15">+15°</button></div>`}
    <div class="note" id="sel-msg" role="status">${lastBlock ? 'Zablokowane: ' + esc(lastBlock) : ''}</div>`;
}

renderWalls(); renderFloors(); renderTerraces(); renderFixed(); renderItems();

// Free-size item (mirror): new w × h, re-hung on its wall (stays clear of the window, door and other items) or reverted
function setSize(id, w, h) {
  const it = items.get(id), old = it.def.dims, l = lay(id), ww = wallOf(id);
  it.def.dims = sizedDims(it.def, { w, h });
  if (!ww || !hangOn(id, ww.w, ww.u, l.elev || 0)) { it.def.dims = old; renderSel(true); return; }
  const cur = state.layout[id]; cur.w = it.def.dims.w; cur.h = it.def.dims.h;
  buildModel(it); place(it); updateGizmo(); renderItems(); renderSel(true); save();
}
// Wall item to another wall: first free spot from the middle outwards, at the same height
function moveToWall(id, wi) {
  const w = room.walls[wi], half = items.get(id).def.dims.w / 2, elev = lay(id).elev || 0;
  for (let k = 0; k <= w.L; k += 5) for (const u of k ? [w.L / 2 - k, w.L / 2 + k] : [w.L / 2]) {
    if (u < half || u > w.L - half) continue;
    if (hangOn(id, w, u, elev)) { updateGizmo(); renderSel(true); save(); return; }
  }
  lastBlock = 'brak miejsca na tej ścianie'; renderSel(true);
}
// Furniture variant (chaise side, color): rebuild the model; if the new shape collides with something — revert
function setVariant(id, key, val) {
  const it = items.get(id), cur = state.layout[id] = { ...(state.layout[id] || {}) }, had = key in cur, prev = cur[key];
  const old = lay(id)[key];
  cur[key] = val;
  const hit = collides(id, lay(id));
  if (hit && !collides(id, { ...lay(id), [key]: old })) {
    if (had) cur[key] = prev; else delete cur[key];
    lastBlock = hit; renderSel(); return;
  }
  lastBlock = ''; buildModel(it); fitJoints(); fitDoor(); updateGizmo(); renderSel(true); save();
}
function refreshFixtures() { room.rebuildFixtures(state); applyLight(); syncSliders(); save(); } // the door stop may have changed
panel.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const g = b.dataset.g, v = b.dataset.v;
  if (b.dataset.w != null) { activeWall = +b.dataset.w; renderWalls(); return; }
  if (b.dataset.ter) { state.terrace = b.dataset.ter; outside.setTerrace(state.terrace); panel.querySelectorAll('.floor[data-ter]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.ter === state.terrace))); save(); return; }
  if (b.dataset.f) { state.floor = b.dataset.f; room.setFloor(state.floor, 'sciana'); panel.querySelectorAll('.floor[data-f]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === state.floor))); save(); return; }
  if (b.dataset.selId) { select(b.dataset.selId); return; }
  if (b.dataset.jk) {
    const it = items.get(selected), o = jointObj(it, b.dataset.jk); if (!o) return;
    const h = o.userData.hinge, to = b.dataset.jv === 'max' ? h.max : 0;
    if (to === 0) for (const k of it.def.actions.find(a => a.key === h.key)?.reset || []) {
      const r = jointObj(it, k); if (!r) continue; const rh = r.userData.hinge;
      storeJoint(it.id, k, stepJoint(it, r, rh.check ? jointObj(it, rh.check) : r, jointVal(it, r), 0));
    }
    const v = moveJoint(it, o, to); storeJoint(it.id, h.key, v); linkJoints(it, h.key); fitDoor();
    lastBlock = v < to ? (jointBlocked(it, (setJoint(o, v + 1), o)) || '') : ''; setJoint(o, v);
    renderSel(true); save(); return;
  }
  if (b.dataset.pk) { pressItem(selected, b.dataset.pk); return; }
  if (b.dataset.size) { const [w, h] = b.dataset.size.split('x').map(Number); setSize(selected, w, h); return; }
  if (b.dataset.wallTo != null) { moveToWall(selected, +b.dataset.wallTo); return; }
  if (b.dataset.var) { setVariant(selected, b.dataset.var, b.dataset.val); return; }
  if (b.dataset.rot) { const l = lay(selected); tryMove(selected, { rot: (l.rot || 0) + +b.dataset.rot }); updateGizmo(); save(); renderSel(); return; }
  if (b.id === 'wall-all') { state.walls = state.walls.map(() => state.walls[activeWall]); paintWalls(); renderWalls(); save(); return; }
  if (b.id === 'copy') {
    const txt = JSON.stringify(LAYOUT.map(l => ({ ...lay(l.id) })), null, 1);
    const out = $('copyout');
    const show = () => { out.innerHTML = '<textarea readonly aria-label="Układ JSON"></textarea>'; out.firstChild.value = txt; out.firstChild.select(); };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => { out.innerHTML = '<div class="note">Skopiowano do schowka.</div>'; }).catch(show);
    else show();
    return;
  }
  if (b.id === 'reset-lay') { state.layout = {}; for (const it of items.values()) { buildModel(it); place(it); } fitJoints(); fitDoor(); updateGizmo(); renderItems(); save(); return; }
  if (b.id === 'reset-all') { state = clone(DEF); setObst(); applyAll(); for (const it of items.values()) { buildModel(it); place(it); } renderWalls(); renderFloors(); renderTerraces(); renderFixed(); renderItems(); syncToggles(); fitJoints(); fitDoor(); updateGizmo(); save(); return; }
  if (!g) return;
  if (g === 'wall') { state.walls[activeWall] = v; paintWalls(activeWall); renderWalls(); save(); return; }
  if (g === 'wtile') { state.wallTile = v; paintWalls(); renderWalls(); save(); return; }
  if (g === 'ldate') { state.light.date = v; renderLight(); applyLight(); save(); return; }
  if (g === 'lspots') { state.light.spots = v; renderLight(); applyLamps(); save(); return; }
  if (g === 'llamps') { const on = state.light.lamps; state.light.lamps = v === 'all' ? [...lampIds] : v === 'off' ? [] : on.includes(v) ? on.filter(x => x !== v) : [...on, v]; renderLight(); applyLamps(); save(); return; }
  if (g === 'lceil') { state.light.ceil = v; renderLight(); applyLamps(); save(); return; }
  if (g === 'lcct') { state.light.cct = v; renderLight(); applyLamps(); save(); return; }
  if (g === 'skc') state.skirting.color = v;
  if (g === 'skh') state.skirting.h = +v;
  if (g === 'dstyle') state.door.style = v;
  if (g === 'dcol') state.door.color = v;
  if (g === 'dhandle') state.door.handle = v;
  if (g === 'dhinge' && state.doorSides[b.dataset.door]) state.doorSides[b.dataset.door].hinge = v;
  if (g === 'dswing' && state.doorSides[b.dataset.door]) state.doorSides[b.dataset.door].swing = v;
  if (g === 'wframe') state.window.frame = v;
  if (g === 'wsill') { state.window.sill = v; setObst(); }
  if (g === 'wside') state.window.sashSide = v;
  renderFixed(); refreshFixtures();
});
panel.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'wcol') { state.walls[activeWall] = t.value; paintWalls(activeWall); $('walls').querySelector(`[data-w="${activeWall}"] i`).style.background = t.value; save(); }
  if (t.dataset.leaf) { const k = t.dataset.leaf; state.open[k] = Math.min(+t.value, room.leafMax?.[k] ?? 90); panel.querySelector(`[data-leafv="${k}"]`).textContent = state.open[k]; room.setOpen(k, state.open[k]); save(); }
  // joint sliders (TV mount): step towards the value, stop before the first collision (checked on sl.check's solids)
  if (t.dataset.js && selected) {
    const it = items.get(selected), o = jointObj(it, t.dataset.js), sl = it.def.sliders.find(x => x.key === t.dataset.js); if (!o) return;
    const v = moveJoint(it, o, +t.value);
    storeJoint(it.id, sl.key, v); t.value = v;
    // the other joints may have moved with it (retracting straightens the swivel; turning pulls the arm out)
    panel.querySelectorAll('input[data-js]').forEach(i => { const oo = jointObj(it, i.dataset.js); if (!oo) return; const vv = jointVal(it, oo); if (i !== t) i.value = vv; panel.querySelector(`[data-jsv="${i.dataset.js}"]`).textContent = vv; });
    save();
  }
  if (t.id === 'l-time') { state.light.time = +t.value; renderLight(); applyLight(); save(); }
  if (t.id === 'l-power') { state.light.power = +t.value; $('l-pv').textContent = t.value; applyLamps(); save(); }
  if (t.dataset.k && selected && t.value !== '' && !isNaN(+t.value)) {
    const k = t.dataset.k, val = +t.value, it = items.get(selected);
    if (it.def.wall) {
      const ww = wallOf(selected), l = lay(selected);
      if (ww) {
        if (k === 'elev') hangOn(selected, ww.w, ww.u, val);
        else { const nl = { ...l, [k]: val }; const u = (nl.x - ww.w.a[0]) * ww.w.d[0] + (nl.y - ww.w.a[1]) * ww.w.d[1]; hangOn(selected, ww.w, u, l.elev || 0); }
      }
      const ev = $('el-v'); if (ev) ev.textContent = lay(selected).elev || 0;
    } else tryMove(selected, { [k]: val });
    updateGizmo(); save(); renderSel();
  }
});
panel.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.sz && selected && t.value !== '') { const d = items.get(selected).def.dims; setSize(selected, t.dataset.sz === 'w' ? +t.value : d.w, t.dataset.sz === 'h' ? +t.value : d.h); return; }
  if (t.dataset.vis) {
    const id = t.dataset.vis; state.layout[id] = { ...(state.layout[id] || {}), hidden: !t.checked }; place(items.get(id));
    if (selected === id && !t.checked) select(null);
    // a re-shown piece may overlap another (it can be moved out, but not further in); refit cabinet doors and the room door
    fitJoints(); fitDoor(); updateGizmo(); save(); return;
  }
  if (t.dataset.k) { renderSel(true); return; }
  if (t.id === 't-cut') state.view.cut = t.checked ? 'auto' : 'off';
  if (t.id === 't-ceiling') { state.view.ceiling = t.checked; room.ceiling.visible = t.checked; }
  if (t.id === 't-elec') { state.view.elec = t.checked; refreshFixtures(); }
  save();
});
function syncToggles() {
  $('t-cut').checked = state.view.cut === 'auto'; $('t-ceiling').checked = state.view.ceiling; renderLight();
  if (elecN) $('t-elec').checked = state.view.elec;
  syncSliders();
}

$('tog').addEventListener('click', () => {
  const min = panel.classList.toggle('min'); $('tog').setAttribute('aria-expanded', String(!min)); setTimeout(resize, 30);
});

// ---------- render loop ----------
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
}
const ro = new ResizeObserver(resize); ro.observe(stage);
const mo = new MutationObserver(sceneBg); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sceneBg);
sceneBg(); resize(); go(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'naroznik', true);

renderer.setAnimationLoop(now => {
  if (tween) {
    const k = Math.min(1, (now - tween.s) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    camera.position.lerpVectors(tween.p0, tween.p, e); controls.target.lerpVectors(tween.t0, tween.t, e);
    if (k >= 1) tween = null;
  }
  controls.update();
  room.updateCutaway(camera, state.view.cut);
  // wall-hung items follow their wall: hidden with it by the cutaway (like the door and the boxes on it)
  let lampVis = false;
  for (const it of items.values()) if (it.def.wall && it.holder.parent === scene) {
    const l = lay(it.id), ww = wallOf(it.id), v = !l.hidden && !(ww && ww.dist < 40 && ww.w.hidden);
    if (it.holder.visible !== v && it.model?.userData.lamp) lampVis = true; // a wall lamp (the LED mirror) comes back lit
    it.holder.visible = v;
  }
  if (lampVis && lightsReady) applyLamps();
  const t = Date.now(); for (const it of items.values()) if (it.tick && it.holder.visible) it.tick(t);
  if (selected) updateGizmo();
  renderer.render(scene, camera);
});
$('load').remove();
if (new URLSearchParams(location.search).has('test')) window.__g = { tryMove, lay, collides, hangOn, wallOf, items, room, state: () => state, camera, controls, canvas, jointVal, setJoint, storeJoint, applyJoints, applyLight, renderLight, go, outside, THREE, scene, limitJoint, jointBlocked, fitJoints, setVariant, buildModel, jointObj, fitDoor, renderer, hitIds, setSize, moveToWall, pick, ray, lastBlock: () => lastBlock, select };

// keep state when a new version is hot-reloaded
window.claude?.hot?.snapshot?.(() => state);
window.claude?.hot?.ready?.(d => { if (d && d.walls) { state = fix(merge(clone(DEF), d), Number(d.v) || 0); applyAll(); for (const it of items.values()) { buildModel(it); place(it); } renderWalls(); renderFloors(); renderTerraces(); renderFixed(); renderItems(); syncToggles(); } });
}
