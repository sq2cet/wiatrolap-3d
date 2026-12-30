// Vestibule furniture: IKEA PAX wardrobes with FORSAND doors, the Monaco LED mirror, the hall set (shoe bench with a
// seat + wall panel with hooks) and the BRW NORA console. Origins: floor items — centre of the base, front towards +z; wall items — bottom
// centre, wall face at z = −d/2.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { CM, box, joint, shadows } from './common.js';
import { keep, rng } from '../textures.js';

// set by the app: called before a mirror renders its reflection, returns an undo function
export const mirrorHooks = { before: null };

// ---------- IKEA PAX 100 × 58 × 236 with FORSAND white doors ----------
// Frame 100 × 58 × 236 (IKEA), white; FORSAND hinged doors 50 × 229 (IKEA), flat white, overlay, 2 cm; together 60 deep.
// No handles (as in IKEA's photos; push or edge grip — assumed). Inside: hat shelf and clothes rail (as in the bedroom).
const PX = { W: 100, D: 60, H: 236, T: 1.8, fd: 2, plinth: 5 };
let PM = null;
function paxMats() {
  if (PM) return PM;
  PM = {
    frame: new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.55 }),
    door: new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.38 }), // FORSAND: white foil, satin
    rail: new THREE.MeshStandardMaterial({ color: 0xbfc1c2, roughness: 0.3, metalness: 0.9 }),
  };
  for (const m of Object.values(PM)) keep(m);
  return PM;
}
export const pax = {
  id: 'pax-100-58', name: 'Szafa IKEA PAX 100 × 58 × 236, drzwi FORSAND białe', cutouts: true, // may stand in front of a socket
  dims: { w: PX.W, d: PX.D, h: PX.H },
  actions: [
    { key: 'lewe', label: 'Lewe drzwi', on: 'Otwórz', off: 'Zamknij' },
    { key: 'prawe', label: 'Prawe drzwi', on: 'Otwórz', off: 'Zamknij' },
  ],
  collide: [{ x: 0, z: 0, w: PX.W, d: PX.D, y0: 0, y1: PX.H }],
  build() {
    const m = paxMats(), g = new THREE.Group(), { W, D, H, T, fd, plinth } = PX, cd = D - fd, z0 = -D / 2, zc = z0 + cd / 2;
    // frame: sides, top, bottom on a recessed plinth, back
    for (const s of [-1, 1]) box(g, T, H, cd, s * (W / 2 - T / 2), H / 2, zc, m.frame);
    box(g, W - 2 * T, T, cd, 0, H - T / 2, zc, m.frame); box(g, W - 2 * T, T, cd, 0, plinth + T / 2, zc, m.frame);
    box(g, W - 2 * T, plinth, T, 0, plinth / 2, z0 + cd - 3, m.frame);
    box(g, W - 2 * T, H - plinth - 2 * T, 0.4, 0, (H + plinth) / 2, z0 + 0.2, m.frame);
    // inside: hat shelf and clothes rail
    box(g, W - 2 * T, T, cd - 2, 0, 196, zc, m.frame);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(1.2 * CM, 1.2 * CM, (W - 2 * T) * CM, 16), m.rail);
    rod.rotation.z = Math.PI / 2; rod.position.set(0, 188 * CM, zc * CM); g.add(rod);
    // doors (overlay, 0.3 cm gap in the middle), 229 high; pivot on the door's front outer edge (cup hinges throw the
    // door forward), so the leaf's back edge does not swing into the neighbouring wardrobe or the wall
    const dw = (W - 0.3) / 2, dh = 229, dy = (H - dh) / 2 + 1.5, front = z0 + cd;
    [['lewe', -W / 2, 1], ['prawe', W / 2, -1]].forEach(([key, hx, dir]) => {
      const j = joint(g, hx, 0, front + fd, { key, dir, s: 1, max: 110 });
      box(j, dw, dh, fd, dir * dw / 2, dy + dh / 2, -fd / 2, m.door, { r: 0.15 }).castShadow = true;
    });
    return shadows(g);
  },
};

// ---------- Lustro podświetlane LED Monaco 80 × 150 (alasta.pl) ----------
// Manufacturer: AGC MIROX glass 4 mm, 25 mm off the wall, polished trapezoid edge, 12 V LED strip 2835 (120 /m) behind
// the glass, driver hidden behind it, no switch (on a wall switch — owner's configuration), neutral white. Corner radius
// not given — ~10 cm from the product photo. The light comes out from behind the edge as a halo on the wall.
function roundRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
let haloTex = null;
function haloMap() { // soft glow fading outwards from the mirror's edge (rounded rectangle), drawn once
  if (haloTex) return haloTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512; const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 512);
  // the plane is the mirror + 12 cm on every side: the stroke runs along the mirror's edge, the outer half shows
  x.filter = 'blur(16px)'; x.strokeStyle = '#a8a8a8'; x.lineWidth = 34;
  x.beginPath(); x.roundRect(30, 35, 196, 442, 24); x.stroke();
  const t = new THREE.CanvasTexture(cv); return (haloTex = keep(t));
}
const MW = 80, MH = 150, MR = 10, GAP = 2.5, GL = 0.4;
export const monaco = {
  id: 'lustro-monaco', name: 'Lustro podświetlane LED Monaco 80 × 150', short: 'lustro LED', wall: true, lamp: true,
  dims: { w: MW, d: GAP + GL, h: MH },
  collide: [{ x: 0, z: 0, w: MW, d: GAP + GL, y0: 0, y1: MH }],
  build() {
    const g = new THREE.Group(), z0 = -(GAP + GL) / 2, cy = MH / 2;
    // hidden mounting frame + driver box on the wall
    const back = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
    box(g, MW - 16, MH - 16, GAP, 0, cy, z0 + GAP / 2, back);
    // glass: rounded slab with a polished edge (lighter, slightly green) and the reflecting face in front
    // polygon offset: the slab's front face sits right behind the reflecting face — pushed back in depth so it can never
    // win the depth test against it (z-fighting showed as a green-grey wedge across the mirror at some camera angles)
    const edge = new THREE.MeshPhysicalMaterial({ color: 0xcfdcd6, roughness: 0.15, transmission: 0, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 });
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(MW * CM, MH * CM, MR * CM), { depth: GL * CM, bevelEnabled: true, bevelThickness: 0.08 * CM, bevelSize: 0.25 * CM, bevelSegments: 1, curveSegments: 12 }), edge);
    slab.position.set(0, cy * CM, (z0 + GAP - 0.3) * CM); // 3 mm back, so the reflecting face stays within the 25 + 4 mm depth g.add(slab);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rf = new Reflector(new THREE.ShapeGeometry(roundRect((MW - 0.6) * CM, (MH - 0.6) * CM, (MR - 0.3) * CM), 12), {
      color: 0x777b7a, clipBias: 0.002, multisample: 4, // see the bathroom mirror: slightly below mid-grey = silver
      textureWidth: Math.round(window.innerWidth * dpr), textureHeight: Math.round(window.innerHeight * dpr),
    });
    rf.getRenderTarget().stencilBuffer = true; // the outside / hall behind the openings are stencil-masked in the reflection too
    rf.position.set(0, cy * CM, (z0 + GAP + GL) * CM); // ~2 mm in front of the slab face (bevel 0.8 mm): no z-fighting
    rf.userData.dispose = () => rf.dispose();
    const render = rf.onBeforeRender;
    rf.onBeforeRender = function (...a) { const undo = mirrorHooks.before?.(); render.apply(this, a); undo?.(); };
    g.add(rf);
    // LED halo on the wall around the mirror (additive glow) + four small lights behind the edges lighting the wall
    const hm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff3e6, emissiveIntensity: 0, alphaMap: haloMap(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry((MW + 24) * CM, (MH + 24) * CM), hm);
    halo.position.set(0, cy * CM, (z0 + 0.4) * CM); halo.renderOrder = 1; g.add(halo);
    const lights = [];
    for (const [px, py] of [[0, MH - 2], [0, 2], [-MW / 2 + 2, cy], [MW / 2 - 2, cy]]) {
      const li = new THREE.PointLight(0xfff1e2, 0, 1.6, 2); li.position.set(px * CM, py * CM, (z0 + 1.2) * CM); g.add(li); lights.push(li);
    }
    shadows(g); halo.castShadow = halo.receiveShadow = false;
    // lamp contract (applyLamps): lights scaled by k, "bulbs" = glowing parts (here the halo)
    g.userData.lamp = { lights, bulbs: [hm], shades: [], k: 0.22 };
    return g;
  },
};

// ---------- hall set: bench with a shoe cabinet and seat + wall panel with hooks ----------
// Seller's data: width 70, depth 36, height 146 (bench + panel together), chipboard, black and natural oak. Other sizes
// from the product photos (scale from the 70 cm width): bench 49 high with a 7 cm black upholstered seat, left part 40 cm
// with a fluted door, right part 30 cm open with a shelf; panel 57 × 95 (oak 38 + black ribbed strip 19), shelf 58 × 20
// with a black hanging rail below it, three black double hooks; the panel hangs 77 cm above the floor.
let oakTex = null;
function oakMap() { // light "craft oak" decor: straight grain with knots, drawn once (seeded)
  if (oakTex) return oakTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512; const x = cv.getContext('2d'), R = rng(41);
  x.fillStyle = '#c79a62'; x.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 180; i++) {
    const x0 = R() * 256, a = 1 + R() * 3, f = 0.01 + R() * 0.02, ph = R() * 6.3, dark = R() < 0.55;
    x.strokeStyle = dark ? `rgba(120,78,40,${0.1 + R() * 0.25})` : `rgba(235,200,150,${0.08 + R() * 0.2})`; x.lineWidth = 0.6 + R() * 2;
    x.beginPath(); for (let py = -10; py <= 522; py += 8) { const xx = x0 + a * Math.sin(py * f + ph); py < 0 ? x.moveTo(xx, py) : x.lineTo(xx, py); } x.stroke();
  }
  for (let i = 0; i < 3; i++) { x.fillStyle = 'rgba(95,60,30,0.45)'; x.beginPath(); x.ellipse(R() * 256, R() * 512, 3 + R() * 4, 6 + R() * 8, 0, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return (oakTex = keep(t));
}
let GM = null;
function setMats() {
  if (GM) return GM;
  GM = {
    oak: new THREE.MeshStandardMaterial({ map: oakMap(), roughness: 0.75 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.6 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x1a1a1b, roughness: 0.45 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.4, metalness: 0.6 }),
  };
  for (const m of Object.values(GM)) keep(m);
  return GM;
}
const BW = 70, BD = 36, BH = 42, SEAT = 7, BT = 1.8, DOORW = 40;
export const bench = {
  id: 'garderoba-lawka-70', name: 'Ławka z szafką na buty i siedziskiem 70 × 36 × 49', cutouts: true, // may stand in front of a socket
  dims: { w: BW, d: BD, h: BH + SEAT },
  actions: [{ key: 'drzwiczki', label: 'Drzwiczki', on: 'Otwórz', off: 'Zamknij' }],
  collide: [{ x: 0, z: 0, w: BW, d: BD, y0: 0, y1: BH + SEAT }],
  build() {
    const m = setMats(), g = new THREE.Group(), z0 = -BD / 2, zf = BD / 2;
    // carcass: sides, top, bottom, back, divider, shelf in the open part
    for (const s of [-1, 1]) box(g, BT, BH, BD, s * (BW / 2 - BT / 2), BH / 2, 0, m.oak);
    box(g, BW - 2 * BT, BT, BD, 0, BH - BT / 2, 0, m.oak); box(g, BW - 2 * BT, BT, BD - 1, 0, BT / 2 + 0.6, -0.5, m.oak);
    box(g, BW - 2 * BT, BH - 2 * BT, 0.4, 0, BH / 2, z0 + 0.2, m.oak);
    const xd = -BW / 2 + DOORW; // divider between the door part (left) and the open part (right)
    box(g, BT, BH - 2 * BT, BD - 2, xd, BH / 2, -1, m.oak);
    box(g, BW / 2 - xd - BT * 1.5, BT, BD - 3, (xd + BW / 2) / 2, BH / 2, -1.5, m.oak);
    // upholstered seat on top
    box(g, BW, SEAT, BD, 0, BH + SEAT / 2, 0, m.leather, { r: 1.6 });
    // fluted door (vertical half-round lamellas), hinged on the left side
    const j = joint(g, -BW / 2 + BT, 0, zf, { key: 'drzwiczki', dir: 1, s: 1, max: 100 });
    const dw = DOORW - BT - 0.4, dh = BH - 2 * BT - 0.4;
    box(j, dw, dh, 1.6, dw / 2, BT + 0.2 + dh / 2, -0.8, m.oak);
    const n = Math.floor(dw / 3.4);
    for (let i = 0; i < n; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(1.5 * CM, 1.5 * CM, dh * CM, 10, 1, false, -Math.PI / 2, Math.PI), m.oak);
      l.position.set((0.5 + (dw - 1) * (i + 0.5) / n) * CM, (BT + 0.2 + dh / 2) * CM, 0); l.scale.z = 0.45; j.add(l);
    }
    return shadows(g);
  },
};
const PW = 57, PH = 95, PT = 2, SH = 20;
export const panel = {
  id: 'garderoba-panel', name: 'Panel ścienny z półką i haczykami 57 × 95', wall: true,
  dims: { w: PW + 1, d: SH, h: PH },
  collide: [{ x: 0, z: 0, w: PW + 1, d: SH, y0: 0, y1: PH }],
  build() {
    const m = setMats(), g = new THREE.Group(), z0 = -SH / 2, wo = 38, wb = PW - wo;
    box(g, wo, PH, PT, -PW / 2 + wo / 2, PH / 2, z0 + PT / 2, m.oak);             // oak board
    box(g, wb, PH, PT, PW / 2 - wb / 2, PH / 2, z0 + PT / 2, m.black);            // black board with vertical ribs
    for (let i = 0; i < 6; i++) box(g, 1.6, PH - 1, 1, PW / 2 - wb + 1.6 + i * 3.1, PH / 2, z0 + PT + 0.5, m.black, { r: 0.4 });
    // shelf 12 cm below the top, black rail under it on two brackets
    const sy = PH - 12;
    box(g, PW + 1, 2.5, SH - PT, 0, sy, z0 + PT + (SH - PT) / 2, m.oak);
    // hanging rail: a flat black bar ~9 cm under the shelf's front edge, on two short drops at its ends
    for (const s of [-1, 1]) box(g, 1, 8, 1, s * (PW / 2 - 0.5), sy - 1.25 - 4, z0 + SH - 2, m.metal);
    box(g, PW, 1.2, 1, 0, sy - 9.2, z0 + SH - 2, m.metal);
    // three black double hooks on the oak part
    for (let i = 0; i < 3; i++) {
      const hx = -PW / 2 + 9 + i * 10, hy = PH - 30, hg = new THREE.Group(); hg.position.set(hx * CM, hy * CM, (z0 + PT) * CM);
      box(hg, 1.6, 5, 0.8, 0, 0, 0.4, m.metal, { r: 0.3 });
      const arm = c => new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, c * CM, 0.6 * CM), new THREE.Vector3(0, (c - 4) * CM, 5 * CM), new THREE.Vector3(0, (c - 1) * CM, 6 * CM));
      hg.add(new THREE.Mesh(new THREE.TubeGeometry(arm(2), 10, 0.45 * CM, 8), m.metal));
      hg.add(new THREE.Mesh(new THREE.TubeGeometry(arm(-1.5), 8, 0.4 * CM, 8), m.metal).translateZ(-1.5 * CM).translateY(0));
      g.add(hg);
    }
    return shadows(g);
  },
};

// ---------- BRW NORA-M console, walnut with a black base ----------
// brw.pl product 341732 ("Drewniana konsola do przedpokoju z szufladą Nora-m orzech czarna podstawa", ML-5907698688549):
// 80 × 28 × 76.5; dimension drawing: box 80 × 28 × 16.5 on a black steel frame 76 × 24.5, underside of the box 60 above
// the floor. From the photos: one drawer across the whole front, finely fluted walnut, a slim black pull recessed in its
// top edge; square tube legs with a rectangle of rails under the box and floor rails at the ends and along the back.
// Tube section 2 cm, panel thickness 1.8, pull 15 × 1.2 — estimated from the photos.
let walnutTex = null;
function walnutMap() { // walnut decor: straight dark grain, drawn once (seeded); streaks along v
  if (walnutTex) return walnutTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512; const x = cv.getContext('2d'), R = rng(77);
  x.fillStyle = '#6a4630'; x.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 160; i++) {
    const x0 = R() * 256, a = 1 + R() * 4, f = 0.008 + R() * 0.02, ph = R() * 6.3, dark = R() < 0.6;
    x.strokeStyle = dark ? `rgba(40,24,14,${0.12 + R() * 0.28})` : `rgba(160,112,74,${0.08 + R() * 0.2})`; x.lineWidth = 0.6 + R() * 2.4;
    x.beginPath(); for (let py = -10; py <= 522; py += 8) { const xx = x0 + a * Math.sin(py * f + ph); py < 0 ? x.moveTo(xx, py) : x.lineTo(xx, py); } x.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return (walnutTex = keep(t));
}
let NM = null;
function noraMats() {
  if (NM) return NM;
  NM = {
    walnut: new THREE.MeshStandardMaterial({ map: walnutMap(), roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5, metalness: 0.55 }),
  };
  for (const m of Object.values(NM)) keep(m);
  return NM;
}
const NW = 80, ND = 28, NH = 76.5, NB = 16.5, NFW = 76, NFD = 24.5, NT = 1.8, TUBE = 2;
export const nora = {
  id: 'brw-nora-m', name: 'Konsola BRW NORA-M 80 × 28 × 76,5 (orzech, czarna podstawa, szuflada)',
  dims: { w: NW, d: ND, h: NH },
  actions: [{ key: 'szuflada', label: 'Szuflada', on: 'Wysuń', off: 'Wsuń' }],
  build() {
    const m = noraMats(), w = m.walnut, s = m.steel, g = new THREE.Group(), y0 = NH - NB, zf = ND / 2;
    // steel frame: four legs up to the box, a rail rectangle under it, floor rails at both ends and along the back
    const fx = NFW / 2 - TUBE / 2, fz = NFD / 2 - TUBE / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, TUBE, y0, TUBE, sx * fx, y0 / 2, sz * fz, s, { r: 0.2 });
    for (const sz of [-1, 1]) box(g, NFW - 2 * TUBE, TUBE, TUBE, 0, y0 - TUBE / 2, sz * fz, s);
    for (const sx of [-1, 1]) box(g, TUBE, TUBE, NFD - 2 * TUBE, sx * fx, y0 - TUBE / 2, 0, s);
    for (const sx of [-1, 1]) box(g, TUBE, TUBE, NFD - 2 * TUBE, sx * fx, TUBE / 2, 0, s);
    box(g, NFW - 2 * TUBE, TUBE, TUBE, 0, TUBE / 2, -fz, s);
    // box: top, bottom, sides, back (grain along the length)
    box(g, NW, NT, ND, 0, NH - NT / 2, 0, w, { r: 0.2, along: 'u' });
    box(g, NW, NT, ND, 0, y0 + NT / 2, 0, w, { along: 'u' });
    for (const sx of [-1, 1]) box(g, NT, NB - 2 * NT, ND, sx * (NW / 2 - NT / 2), y0 + NB / 2, 0, w);
    box(g, NW - 2 * NT, NB - 2 * NT, 0.6, 0, y0 + NB / 2, -zf + 0.3, w, { along: 'u' });
    // drawer: fluted front between the sides, a pull slot in its top edge, the drawer box behind it
    const dw = NW - 2 * NT - 0.4, dh = NB - 2 * NT - 0.4, yc = y0 + NB / 2;
    const j = joint(g, 0, 0, 0, { key: 'szuflada', slide: true, max: 22 });
    box(j, dw, dh, 1.6, 0, yc, zf - 0.8, w, { along: 'u' });
    const n = Math.floor(dw / 1.2);
    for (let i = 0; i < n; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * CM, 0.5 * CM, (dh - 0.6) * CM, 6, 1, false, -Math.PI / 2, Math.PI), w);
      l.position.set((-dw / 2 + (i + 0.5) * dw / n) * CM, yc * CM, zf * CM); l.scale.z = 0.35; j.add(l);
    }
    box(j, 15, 1.2, 0.5, 0, yc + dh / 2 - 1.2, zf + 0.15, s);
    box(j, dw - 2, dh - 1, ND - 4, 0, yc - 0.3, zf - 1.6 - (ND - 4) / 2, w, { along: 'u' });
    return shadows(g);
  },
};
