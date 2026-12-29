// FAKRO LWT Super Thermo attic stairs, 4 segments, opening 70 × 100 (owner's choice) — a ceiling item the owner places.
// Manufacturer's data (sklep.fakro.pl product page): opening 70 × 100, box 68 × 98 outside / 64 × 94 inside, 22 high;
// white lid 8 cm thick (7.4 cm insulation), sitting ~5 mm below the ceiling; pine ladder (FSC), 4 segments, steps 8 cm
// deep, 25 cm apart, step length 34 cm (the larger of the two values given); room height 258–280 (here 260: the legs are
// cut to length); C = 118 cm — distance of the unfolded ladder's foot, taken from the hinge-side edge of the opening at
// the 280 cm room height (the page has no drawing; ~67° — a usual attic-ladder angle). Not on the page, assumed: rail
// section 2.6 × 7 cm, equal segments, the hinge mechanism and the handrail left out (drawn simplified).
// One joint 'schody' (drag along the unfolding direction, or the panel buttons): 0–35 the lid swings down with the
// folded ladder, 35–100 the three folded segments open one after another (zigzag); each step is checked for collisions.
import * as THREE from 'three';
import { CM, box, joint, shadows } from './common.js';
import { keep, rng } from '../textures.js';
import { ROOM } from '../config.js';

let pineTex = null;
function pineMap() { // light pine: straight grain with a few knots, drawn once (seeded)
  if (pineTex) return pineTex;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512; const x = cv.getContext('2d'), R = rng(73);
  x.fillStyle = '#dcb67e'; x.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 150; i++) {
    const x0 = R() * 256, a = 1 + R() * 4, f = 0.008 + R() * 0.02, ph = R() * 6.3, dark = R() < 0.6;
    x.strokeStyle = dark ? `rgba(160,105,50,${0.12 + R() * 0.28})` : `rgba(245,215,165,${0.1 + R() * 0.2})`; x.lineWidth = 0.6 + R() * 2.4;
    x.beginPath(); for (let py = -10; py <= 522; py += 8) { const xx = x0 + a * Math.sin(py * f + ph); py < 0 ? x.moveTo(xx, py) : x.lineTo(xx, py); } x.stroke();
  }
  for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(120,70,30,0.5)'; x.beginPath(); x.ellipse(R() * 256, R() * 512, 3 + R() * 3, 5 + R() * 6, 0, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return (pineTex = keep(t));
}
// Everything is clipped at the ceiling plane (world y = room height; renderer.localClippingEnabled in app.js): the box
// and the folded ladder are in the attic, never seen — also when the ceiling is hidden in the cutaway view.
let SM = null;
const mats = () => {
  if (SM) return SM;
  const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), ROOM.height * CM)];
  SM = {
    pine: keep(new THREE.MeshStandardMaterial({ map: pineMap(), roughness: 0.78, clippingPlanes: clip })),
    lid: keep(new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.55, clippingPlanes: clip })),
    metal: keep(new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.45, metalness: 0.6, clippingPlanes: clip })),
    dark: keep(new THREE.MeshBasicMaterial({ color: 0x15130f })),
  };
  return SM;
};

const OW = 70, OL = 100, IW = 64, IL = 94; // opening; box inside (box outside 68 × 98 × 22 — in the attic, not drawn)
const LT = 8, SINK = 0.5, DROP = 1;              // lid thickness, lid below the ceiling, item "drop" (lid bottom + trim)
const RW = 2.6, RD = 7, SL = 34, SD = 8, ST = 2.2, SG = 25; // rail section, step length / depth / thickness / spacing
const ANG = Math.atan2(280, 118);                // ladder angle from the horizontal (C = 118 at H = 280)
const NSEG = 4, LID_V = 35;                      // segments; joint value where the lid is fully down

export const fakroLwt = {
  id: 'fakro-lwt-70x100', name: 'Schody strychowe FAKRO LWT Super Thermo 70 × 100, 4-segmentowe', short: 'schody strychowe',
  ceiling: true, dropRange: [DROP, DROP], rect: true,
  dims: { w: OW, d: OL, h: DROP },
  // closed: only the lid and the trim at the ceiling (the box is above it, in the attic)
  collide: [{ x: 0, z: 0, w: OW, d: OL, y0: 0, y1: DROP }],
  actions: [{ key: 'schody', label: 'Schody', on: 'Rozłóż', off: 'Złóż' }],
  build() {
    const M = mats(), g = new THREE.Group();
    const H = ROOM.height, top = DROP; // ceiling plane in the item frame (origin = DROP cm below the ceiling)
    // the open hatch: the dark attic seen through the box (the room's ceiling has no hole — a dark panel just below it,
    // shown only while the lid is open); white trim covering the gap to the plaster
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(IW * CM, IL * CM), M.dark);
    hole.rotation.x = Math.PI / 2; hole.position.y = (top - 0.15) * CM; hole.visible = false; g.add(hole);
    // seen from above (ceiling hidden) the closed hatch is one white panel over the whole opening; faces up only, so it is
    // invisible from below; hidden while open (the ladder is seen through the opening)
    const lidTop = new THREE.Mesh(new THREE.PlaneGeometry(OW * CM, OL * CM), M.lid);
    lidTop.rotation.x = -Math.PI / 2; lidTop.position.y = (top - 0.06) * CM; g.add(lidTop);
    for (const s of [-1, 1]) {
      box(g, 1, 0.8, OL + 2, s * (OW / 2 + 0.5), top - 0.45, 0, M.lid);
      box(g, OW, 0.8, 1, 0, top - 0.45, s * (OL / 2 + 0.5), M.lid);
    }
    // the moving part: pivot at the lid's bottom edge on the hinge end (−z); the ladder unfolds towards +z
    const zP = -IL / 2 + 0.3, yP = top - SINK;
    let cur = 0;
    const segs = [], parts = []; // parts: rigid pieces with fixed boxes (userData.lb, metres) for the collision check
    const part = (parent, x0, x1, y0, y1, z0, z1) => {
      const p = new THREE.Object3D(); p.userData.lb = new THREE.Box3(new THREE.Vector3(x0, y0, z0).multiplyScalar(CM), new THREE.Vector3(x1, y1, z1).multiplyScalar(CM));
      parent.add(p); parts.push(p); return p;
    };
    const lid = joint(g, 0, yP, zP, {
      key: 'schody', slide: true, k: 0.8, max: 100, def: 0, dynamic: true, parts: () => parts,
      // closed: a drag on the lid moves the whole hatch, only the catch end (last 15 cm, the pole's hook) opens it;
      // open: any drag on the lid or the ladder folds / unfolds it
      zone: pt => (cur > 0 || lid.worldToLocal(pt.clone()).z / CM > IL - 15 ? null : 'move'),
      drive: v => {
        cur = v; hole.visible = v > 0.5; lidTop.visible = !hole.visible;
        lid.rotation.x = ANG * Math.min(1, v / LID_V);
        for (let i = 1; i < NSEG; i++) { // segment i opens over its own share of 35–100
          const a = Math.max(0, Math.min(1, (v - LID_V - (i - 1) * (100 - LID_V) / (NSEG - 1)) / ((100 - LID_V) / (NSEG - 1))));
          segs[i].rotation.x = segs[i].userData.fold * (1 - a) * Math.PI;
        }
      },
    });
    // lid: white, 8 cm, with a dark catch for the opening pole at the free end
    box(lid, IW - 0.6, LT, IL - 0.6, 0, LT / 2, IL / 2, M.lid, { r: 0.4 });
    box(lid, 3, 0.6, 5, 0, -0.3, IL - 6, M.metal);

    part(lid, -IW / 2, IW / 2, -0.6, LT, 0, IL);
    // ladder length: from the lid's top to where the rails' lower edge meets the floor at the ladder angle
    const z0 = 2, Yp = H - SINK; // rails start 2 cm from the hinge end; pivot height above the floor
    const len = (Yp + LT * Math.cos(ANG)) / Math.sin(ANG) - z0, sl = len / NSEG;
    // segment i: rails occupy y ∈ [b, b + RD] of its own frame; hinges alternate top / bottom (zigzag fold)
    const build = (parent, b) => {
      const s = new THREE.Group(); parent.add(s);
      for (const sx of [-1, 1]) box(s, RW, RD, sl - 0.4, sx * (SL / 2 + RW / 2), b + RD / 2, sl / 2, M.pine, { along: 'u' });
      part(s, -SL / 2 - RW - 0.4, SL / 2 + RW + 0.4, b - 1, b + RD + 1, 0, sl); // rails, steps (tilted), feet
      // steps: horizontal when the ladder is down (tilted back by the ladder angle in the rail frame)
      for (let z = SG / 2 + 3; z < sl - 3; z += SG) {
        const st = box(s, SL, ST, SD, 0, b + RD / 2, z, M.pine, { along: 'u' }); st.rotation.x = -ANG;
      }
      return s;
    };
    const s0 = build(lid, 0); s0.position.set(0, LT * CM, z0 * CM); segs.push(s0);
    let b = 0, parent = s0;
    for (let i = 1; i < NSEG; i++) {
      const topHinge = i % 2 === 1, hy = topHinge ? b + RD : b, nb = topHinge ? -RD : 0;
      const hold = new THREE.Group(); hold.position.set(0, hy * CM, sl * CM); parent.add(hold);
      const s = build(hold, nb); s.userData.fold = topHinge ? -1 : 1; segs.push(s);
      // small steel hinge plates on both rails at the joint
      for (const sx of [-1, 1]) box(hold, 0.4, 3, 6, sx * (SL / 2 + RW + 0.2), 0, 0, M.metal);
      b = nb; parent = s; // the segment group turns about the hinge line (its origin)
    }
    // adjustable feet: dark plastic caps at the end of the last segment
    const last = segs[NSEG - 1], lb2 = (NSEG - 1) % 2 === 1 ? -RD : 0;
    for (const sx of [-1, 1]) box(last, RW + 0.4, RD + 0.4, 3, sx * (SL / 2 + RW / 2), lb2 + RD / 2, sl - 1.5, M.metal);
    lid.userData.hinge.drive(0);
    return shadows(g);
  },
};
