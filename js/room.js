// Builds the room from the configuration (config.js). Input dimensions in cm, scene in metres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { floorTexture, wallTileTexture, keep, disposeTree } from './textures.js';
import { maskMaterial, STENCIL, doorRef } from './outside.js';

const CM = 0.01;

export const DOOR_STYLES = [
  { id: 'vector-b', name: 'Porta Vector B' },
  { id: 'gladkie', name: 'Gładkie' },
  { id: 'frezowane', name: 'Ramowe' },
  { id: 'przeszklone', name: 'Z szybą' },
  { id: 'ryflowane', name: 'Ryflowane' },
];
export const DOOR_COLORS = [
  ['Biały', '#f3f1ec'], ['Kaszmir', '#d8cfc2'], ['Szałwia', '#9aa48e'], ['Grafit', '#3c3e41'],
  ['Czarny', '#1b1b1d'], ['Dąb', '#b88a57'], ['Orzech', '#5f4131'], ['Granat', '#263449'],
];
export const HANDLE_COLORS = [['Czarna', '#151515', 0.5, 0.45], ['Stal', '#c7c9cc', 1, 0.3], ['Mosiądz', '#c6a35a', 1, 0.3], ['Chrom', '#e8eaec', 1, 0.08]];
export const FRAME_COLORS = [['Biały', '#f4f4f2'], ['Antracyt', '#383b3f'], ['Czarny', '#1a1a1a'], ['Złoty dąb', '#a8743e']];
export const SILL_COLORS = [['Biały', '#f1f0ec'], ['Konglomerat', '#c9c4bb'], ['Grafit', '#4a4c4f'], ['Dąb', '#b98a55']];

function rbox(w, h, d, r, mat) {
  const rr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  const g = rr > 0 ? new RoundedBoxGeometry(w * CM, h * CM, d * CM, 2, rr * CM) : new THREE.BoxGeometry(w * CM, h * CM, d * CM);
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
// position in wall coordinates: u along, v up, w into the room (cm); the centre is given
function at(m, u, v, w) { m.position.set(u * CM, v * CM, w * CM); return m; }

// Floor strip inside a wall opening (reveal/threshold): UVs = plan coordinates in cm, exactly like the room floor
// (ShapeGeometry of (x, −y)), so the planks continue seamlessly from the room up to the frame.
function floorStripUV(mesh, w) {
  mesh.updateMatrix();
  const m = new THREE.Matrix4().multiplyMatrices(w.grp.matrix, mesh.matrix), p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); uv.setXY(i, v.x / CM, -v.z / CM); }
  uv.needsUpdate = true; return mesh;
}

// Every opening leaf (door leaf, window sash) with its state key: doors use the opening id; a window with `parts`
// uses `id:i` per opening part; a classic window uses `id` (and `id:2` for the second leaf of a French door).
export function leafList(cfg) {
  const out = [];
  for (const o of cfg.openings) {
    if (o.type === 'door') out.push({ key: o.id, kind: 'door', label: o.name || 'Drzwi', def: o.open ?? 0 });
    if (o.type !== 'window') continue;
    if (o.parts) o.parts.forEach((p, i) => {
      if (p.fixed) return;
      const lb = p.label || o.name;
      out.push({ key: `${o.id}:${i}`, kind: 'window', label: p.french ? `${lb} — skrzydło z klamką` : lb, def: p.open ?? 0 });
      if (p.french) out.push({ key: `${o.id}:${i}b`, kind: 'window', label: `${lb} — drugie skrzydło (rygle)`, def: 0 });
    });
    else {
      out.push({ key: o.id, kind: 'window', label: o.sashes === 2 ? `${o.name || 'Okno'} — skrzydło z klamką` : (o.name || 'Okno'), def: 0 });
      if (o.sashes === 2) out.push({ key: `${o.id}:2`, kind: 'window', label: `${o.name || 'Okno'} — drugie skrzydło (rygle)`, def: 0 });
    }
  }
  return out;
}

function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export class Room {
  constructor(cfg, scene) {
    this.cfg = cfg; this.scene = scene;
    this.group = new THREE.Group(); scene.add(this.group);
    this.walls = [];
    // shared materials (keep): not disposed when fixtures are rebuilt
    this.hiddenMat = keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); // invisible, but casts shadows
    this.floorMat = keep(new THREE.MeshStandardMaterial({ roughness: 0.8, bumpScale: 1.2, envMapIntensity: 0.5 })); // matte tiles; less ambient light keeps the colour closer to the sample
    // wall section and facade (top, ends, outer face): the same white, lit by the sky and the lamps but not by the sun —
    // in the cutaway view low sun tinted these cut faces orange, which reads as a colour of the wall, not as light
    this.sectionMat = keep(new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.93, envMapIntensity: 0.6 }));
    this.sectionMat.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'));
    };
    this.skirtMat = keep(new THREE.MeshStandardMaterial({ color: 0xf2f1ee, roughness: 0.55 }));
    this.spotCanMat = keep(new THREE.MeshStandardMaterial({ color: 0xf5f5f3, roughness: 0.35, metalness: 0.1 }));
    this.buildShell();
  }

  buildShell() {
    const { points, walls, height: H } = this.cfg;
    const n = points.length;
    // inward direction
    const a0 = points[0], b0 = points[1], d0 = [b0[0] - a0[0], b0[1] - a0[1]], l0 = Math.hypot(...d0);
    const mid = [(a0[0] + b0[0]) / 2 - d0[1] / l0, (a0[1] + b0[1]) / 2 + d0[0] / l0];
    const sign = inside(points, mid[0], mid[1]) ? 1 : -1;

    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      const d = [dx / L, dy / L], nrm = [-d[1] * sign, d[0] * sign];
      // the wall reaches back over the previous wall's thickness to close the outer corner — but not at a reflex
      // (inward) corner such as the face of a shaft, where that would push it into the room
      const pv = points[(i - 1 + n) % n], cr = (a[0] - pv[0]) * dy - (a[1] - pv[1]) * dx;
      const area = points.reduce((s, p, k) => { const q = points[(k + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
      const t = walls[i].thickness, tp = cr * area < 0 ? 0 : walls[(i - 1 + n) % n].thickness;
      const grp = new THREE.Group(); grp.matrixAutoUpdate = false;
      grp.matrix.makeBasis(new THREE.Vector3(d[0], 0, d[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nrm[0], 0, nrm[1]));
      grp.matrix.setPosition(a[0] * CM, 0, a[1] * CM);
      this.group.add(grp);

      const ops = this.cfg.openings.filter(o => o.wall === i);
      // outline with notches for doors (openings from the floor) and holes for windows
      const sh = new THREE.Shape(); sh.moveTo(-tp * CM, 0);
      ops.filter(o => !(o.sill > 0)).sort((p, q) => p.offset - q.offset).forEach(o => {
        sh.lineTo(o.offset * CM, 0); sh.lineTo(o.offset * CM, o.height * CM);
        sh.lineTo((o.offset + o.width) * CM, o.height * CM); sh.lineTo((o.offset + o.width) * CM, 0);
      });
      sh.lineTo(L * CM, 0); sh.lineTo(L * CM, H * CM); sh.lineTo(-tp * CM, H * CM); sh.lineTo(-tp * CM, 0);
      ops.filter(o => o.sill > 0).forEach(o => {
        const p = new THREE.Path(); const u0 = o.offset * CM, u1 = (o.offset + o.width) * CM, v0 = o.sill * CM, v1 = (o.sill + o.height) * CM;
        p.moveTo(u0, v0); p.lineTo(u0, v1); p.lineTo(u1, v1); p.lineTo(u1, v0); p.lineTo(u0, v0); sh.holes.push(p);
      });
      const geo = new THREE.ExtrudeGeometry(sh, { depth: t * CM, bevelEnabled: false });
      const mat = keep(new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.93, envMapIntensity: 0.6 })); // less ambient reflection: white tiles keep their veining // also used by skirting boards in the wall-colour option
      // material 0 only on the inner face (extrusion lid at z = t, normal +z); the outer face and the sides get the section material
      {
        const nz = geo.attributes.normal, gs = [], g0 = geo.groups.find(q => q.materialIndex === 0), rest = geo.groups.filter(q => q !== g0);
        for (let k = g0.start; k < g0.start + g0.count; k += 3) {
          const mi = nz.getZ(k) > 0 ? 0 : 1, last = gs[gs.length - 1];
          if (last && last.materialIndex === mi && last.start + last.count === k) last.count += 3; else gs.push({ start: k, count: 3, materialIndex: mi });
        }
        geo.clearGroups(); for (const q of [...gs, ...rest]) geo.addGroup(q.start, q.count, q.materialIndex);
      }
      const mats = [mat, this.sectionMat];
      const mesh = new THREE.Mesh(geo, mats); mesh.position.z = -t * CM;
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.wall = i;
      grp.add(mesh);
      const fixtures = new THREE.Group(); grp.add(fixtures);
      this.walls.push({ i, a, b, L, t, d, n: nrm, grp, mesh, mat, mats, fixtures, ops, name: walls[i].name,
        mid3: new THREE.Vector3((a[0] + b[0]) / 2 * CM, 0, (a[1] + b[1]) / 2 * CM), n3: new THREE.Vector3(nrm[0], 0, nrm[1]) });
    }

    // floor and ceiling
    const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, -y)));
    const fg = new THREE.ShapeGeometry(s); fg.rotateX(-Math.PI / 2); fg.scale(CM, CM, CM);
    this.floor = new THREE.Mesh(fg, this.floorMat); this.floor.receiveShadow = true; this.group.add(this.floor);
    // heat-resistant floor plate under a stove (cfg.hearth: plan polygon, thickness, colour): glossy, slightly bevelled
    if (this.cfg.hearth) {
      const hz = this.cfg.hearth, hs = new THREE.Shape(hz.points.map(([x, y]) => new THREE.Vector2(x, -y)));
      const hg = new THREE.ExtrudeGeometry(hs, { depth: hz.t - 0.2, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.15, bevelSegments: 2 });
      hg.translate(0, 0, 0.1); hg.rotateX(-Math.PI / 2); hg.scale(CM, CM, CM);
      const hm = new THREE.MeshPhysicalMaterial({ color: hz.color ?? 0x0b0b0c, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.2, envMapIntensity: 0.25 });
      const plate = new THREE.Mesh(hg, hm); plate.receiveShadow = true; this.group.add(plate);
    }
    const cs = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    const cg = new THREE.ShapeGeometry(cs); cg.rotateX(Math.PI / 2); cg.scale(CM, CM, CM);
    this.ceiling = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: 0xfbfbf9, roughness: 0.95 })); // white paint
    this.ceiling.position.y = H * CM; this.group.add(this.ceiling);
    // slab above the room: invisible to the camera but casts shadows, so sunlight enters only through the window, not the ceiling
    {
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]), m = Math.max(...walls.map(w => w.thickness)) + 15;
      const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m;
      const slab = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) * CM, 0.25, (y1 - y0) * CM), this.hiddenMat);
      slab.position.set((x0 + x1) / 2 * CM, H * CM + 0.125, (y0 + y1) / 2 * CM);
      slab.castShadow = true; slab.receiveShadow = false; slab.raycast = () => {};
      this.group.add(slab);
    }

    // outer ground (so the building outline is visible from above)
    const bb = new THREE.Box3().setFromObject(this.floor);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.12 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set((bb.min.x + bb.max.x) / 2, -0.002, (bb.min.z + bb.max.z) / 2);
    ground.receiveShadow = true; this.group.add(ground);
    this.center = new THREE.Vector3((bb.min.x + bb.max.x) / 2, 0, (bb.min.z + bb.max.z) / 2);
    this.size = new THREE.Vector3(bb.max.x - bb.min.x, H * CM, bb.max.z - bb.min.z);
  }

  // Wall finish: tiles (id from WALL_TILES; wall shape UVs are in metres from the corner and the floor) or paint (hex)
  setWallFinish(i, tile, hex) {
    const m = this.walls[i].mat, t = tile ? wallTileTexture(tile) : null;
    m.map = t?.map ?? null; m.bumpMap = t?.bump ?? null; m.bumpScale = 1.2;
    m.color.set(t ? '#ffffff' : hex); m.roughness = t ? t.rough : 0.93; m.needsUpdate = true;
  }

  // dir: 'okno' = boards towards the window (along the light), 'sciana' = parallel to the window wall
  setFloor(id, dir = 'okno') {
    const t = floorTexture(id);
    for (const x of [t.map, t.bump]) x.rotation = dir === 'okno' ? Math.PI / 2 : 0;
    this.floorMat.map = t.map; this.floorMat.bumpMap = t.bump; this.floorMat.roughness = t.rough; this.floorMat.bumpScale = t.bumpScale; this.floorMat.needsUpdate = true;
    for (const th of this.strips || []) { if (th.userData.mat0) th.userData.mat0 = this.floorMat; else th.material = this.floorMat; } // threshold of a hidden wall: replace the stored material
  }

  // Skirting, window, door, electrics: rebuilt after their settings change (colour, style, hinge, skirting, electrics).
  // Merely opening the door/window does not rebuild, only setHingeAngle. Old objects are freed from the GPU.
  rebuildFixtures(st) {
    for (const w of this.walls) { disposeTree(w.fixtures); w.fixtures.clear(); delete w.fixtures.userData.hid; } // new objects get hiddenMat at the next section update
    this.hinged = []; this.strips = []; // strips: floor in door/window/passage reveals (follow the floor choice)
    this.skirtMat.color.set(st.skirting.color === 'wall' ? '#ffffff' : st.skirting.color);
    for (const w of this.walls) {
      // skirting
      if (st.skirting.h > 0) {
        const doors = w.ops.filter(o => !(o.sill > 0)).map(o => [o.offset, o.offset + o.width]);
        let segs = [[0, w.L]];
        for (const [p, q] of doors) segs = segs.flatMap(([s, e]) => (q <= s || p >= e) ? [[s, e]] : [[s, p], [q, e]].filter(([x, y]) => y - x > 1));
        const mat = st.skirting.color === 'wall' ? w.mat : this.skirtMat;
        for (const [s, e] of segs) {
          const sk = rbox(e - s, st.skirting.h, 1.6, 0.3, mat);
          at(sk, (s + e) / 2, st.skirting.h / 2, 0.8); w.fixtures.add(sk);
        }
      }
      for (const o of w.ops) {
        if (o.type === 'window') w.fixtures.add(this.makeWindow(o, w, { ...st.window, openMap: st.open || {} }));
        if (o.type === 'door') w.fixtures.add(o.exterior ? this.makeEntryDoor(o, w, { ...st.door, ...(st.doorSides?.[o.id] || {}), ...(o.fixed || {}) }, st.open?.[o.id] ?? 0)
          : this.makeDoor(o, w, { ...st.door, ...(st.doorSides?.[o.id] || {}) }, st.open?.[o.id] ?? 0));
        if (o.type === 'passage') w.fixtures.add(this.makePassage(o, w));
      }
    }
    // electrics; ceiling cable drops hang from the ceiling (own group, rebuilt with the rest)
    if (this.ceilFix) { disposeTree(this.ceilFix); this.group.remove(this.ceilFix); }
    this.ceilFix = new THREE.Group(); this.ceilFix.visible = st.view.elec; this.ceilFix.userData.elec = true; this.group.add(this.ceilFix);
    if (this.lampFix) { disposeTree(this.lampFix); this.group.remove(this.lampFix); }
    this.lampFix = new THREE.Group(); this.group.add(this.lampFix); this.spotLights = []; // ceiling lights: always shown
    for (const e of this.cfg.electrical) {
      if (e.ceiling && e.kind === 'spot') {
        // surface-mounted spot Ø8.2 × 6 cm (owner's photo): white aluminium can on top (~3.3 cm), frosted acrylic
        // cylinder below (~2.7 cm) that glows on its side and bottom; a wide downward light
        const H = this.cfg.height, x = e.x * CM, z = e.y * CM;
        const can = new THREE.Mesh(new THREE.CylinderGeometry(4.1 * CM, 4.1 * CM, 3.3 * CM, 48), this.spotCanMat);
        can.position.set(x, (H - 1.65) * CM, z); can.castShadow = can.receiveShadow = true; // receive too: the walls and slab keep the sun off them
        const lm = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.45, emissive: 0xfff0dc, emissiveIntensity: 0 });
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * CM, 4.0 * CM, 2.7 * CM, 48), lm);
        lens.position.set(x, (H - 3.3 - 1.35) * CM, z); lens.receiveShadow = true;
        const li = new THREE.SpotLight(0xfff1e0, 0, 0, 1.35, 1, 2); li.position.set(x, (H - 6.3) * CM, z);
        li.target.position.set(x, 0, z); li.userData = { circuit: e.circuit || 1, lens: lm };
        this.lampFix.add(can, lens, li, li.target); this.spotLights.push(li);
        continue;
      }
      if (e.ceiling && e.kind === 'sufit' && e.mounted) continue; // a lamp hangs on it (LAYOUT)
      if (e.ceiling && e.kind === 'sufit') {
        // ceiling light outlet without a lamp yet: a short cable stub with a connector (shown with the electrics)
        const H = this.cfg.height, wm = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.5 });
        const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.45 * CM, 0.45 * CM, 12 * CM, 10), wm); cab.position.set(e.x * CM, (H - 6) * CM, e.y * CM);
        const con = new THREE.Mesh(new THREE.BoxGeometry(2 * CM, 2.2 * CM, 1.4 * CM), new THREE.MeshStandardMaterial({ color: 0xe8a33a, roughness: 0.5 }));
        con.position.set(e.x * CM, (H - 13) * CM, e.y * CM); this.ceilFix.add(cab, con);
        continue;
      }
      if (e.ceiling) continue;
      const w = this.walls[e.wall], g = new THREE.Group(); g.visible = st.view.elec;
      const white = new THREE.MeshStandardMaterial({ color: 0xf6f6f4, roughness: 0.4 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x9a9a98, roughness: 0.6 });
      if (e.kind === 'puszka') {
        // bare installation box (purpose not decided yet): orange rim flush with the wall
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(3.4 * CM, 3.4 * CM, 0.6 * CM, 24), new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.6 }));
        rim.rotation.x = Math.PI / 2; at(rim, e.offset, e.h, 0.3); g.add(rim);
        const hole = new THREE.Mesh(new THREE.CircleGeometry(2.8 * CM, 24), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1 }));
        at(hole, e.offset, e.h, 0.62); g.add(hole);
        w.fixtures.add(g); g.userData.elec = true; continue;
      }
      if (e.kind === 'wideodomofon') {
        // video intercom indoor monitor (7", typical 22 × 15 × 2 cm, assumed): white body, black screen, a row of keys
        g.add(at(rbox(22, 15, 2, 0.8, white), e.offset, e.h, 1));
        const scr = rbox(15.6, 8.8, 0.2, 0.2, new THREE.MeshPhysicalMaterial({ color: 0x0a0b0c, roughness: 0.1, clearcoat: 1 }));
        g.add(at(scr, e.offset - 1.6, e.h + 1.6, 2.05));
        for (let i = 0; i < 4; i++) g.add(at(rbox(1.6, 1.6, 0.3, 0.3, dark), e.offset + 8.2, e.h + 4.2 - i * 2.8, 2.1));
        w.fixtures.add(g); g.userData.elec = true; continue;
      }
      const k = e.kind === 'gniazdo3' ? 3 : 1;
      for (let j = 0; j < k; j++) {
        const u = e.offset + (j - (k - 1) / 2) * 7.1;
        g.add(at(rbox(8.2, 8.2, 0.9, 0.8, white), u, e.h, 0.45));
        if (e.kind === 'termostat') {
          // Sonoff thermostat: white frame, black glass panel with temperature display
          const tx = this.thermoTex ??= (() => { // drawn once, shared between rebuilds
            const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const x = cv.getContext('2d');
            x.fillStyle = '#0c0d0f'; x.fillRect(0, 0, 256, 256);
            x.fillStyle = '#eef3f6'; x.font = '300 92px "Helvetica Neue",Arial,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
            x.fillText('21.5', 120, 112); x.font = '400 34px Arial'; x.fillText('°C', 212, 84);
            x.fillStyle = '#7fb4ff'; x.font = '400 26px Arial'; x.fillText('▲      ⏻      ▼', 128, 205);
            const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return keep(t);
          })();
          const pm = new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.08, metalness: 0.2 });
          const pn = new THREE.Mesh(new THREE.PlaneGeometry(6.6 * CM, 6.6 * CM), pm); at(pn, u, e.h, 1.36); g.add(pn);
          g.add(at(rbox(7.4, 7.4, 0.4, 0.6, new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.1 })), u, e.h, 1.12));
          continue;
        }
        if (e.kind.startsWith('gniazdo')) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(2.3 * CM, 2.3 * CM, 0.3 * CM, 24), dark);
          c.rotation.x = Math.PI / 2; at(c, u, e.h, 0.8); g.add(c);
        } else {
          g.add(at(rbox(5.2, 5.2, 0.5, 0.4, white), u, e.h, 1.1));
        }
      }
      w.fixtures.add(g); g.userData.elec = true;
    }
    this.fitDoorStops(st);
  }

  // Door stop: the largest angle at which a leaf (room door, terrace-door leaves) does not hit the adjacent wall, skirting
  // or furniture; leafMax[kind] feeds the panel sliders
  fitDoorStops(st) {
    this.leafMax = {}; st.open ??= {};
    this.doorBlockPrep?.(); // the app caches the furniture solids for this pass
    const skH = st.skirting.h > 0 ? st.skirting.h + 0.5 : 0, box = new THREE.Box3(), v = new THREE.Vector3();
    for (const leaf of this.hinged) {
      const h = leaf.userData.hinge; if (h.key == null) continue;
      const own = this.walls.find(w => w.fixtures.getObjectById(leaf.id));
      const others = this.walls.filter(w => w !== own);
      const meshes = []; leaf.traverse(m => { if (m.isMesh) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); meshes.push(m); } });
      const hits = () => {
        leaf.updateWorldMatrix(true, true);
        for (const m of meshes) {
          box.copy(m.geometry.boundingBox);
          // corners, plus points every ~10 cm along the long edges of big parts (the leaf itself): a thin obstacle (an attic
          // ladder rail) can stand in the swing without containing a corner
          const nx = Math.max(1, Math.ceil((box.max.x - box.min.x) / (10 * CM))), ny = Math.max(1, Math.ceil((box.max.y - box.min.y) / (10 * CM)));
          for (let k = 0; k < 2 * (nx + 1) * (ny + 1); k++) { // both faces (q = 0, 1)
            const i = k % (nx + 1), j = Math.floor(k / (nx + 1)) % (ny + 1), q = Math.floor(k / ((nx + 1) * (ny + 1)));
            if (i > 0 && i < nx && j > 0 && j < ny) continue; // border points of the x–y face only
            v.set(box.min.x + (box.max.x - box.min.x) * i / nx, box.min.y + (box.max.y - box.min.y) * j / ny, q & 1 ? box.max.z : box.min.z).applyMatrix4(m.matrixWorld).divideScalar(CM);
            for (const w of others) {
              // only along the wall's own length: in an L-shaped room (a shaft in the corner) the plane of a short wall
              // runs across the room and through the doorway
              const u = (v.x - w.a[0]) * w.d[0] + (v.z - w.a[1]) * w.d[1]; if (u < -1 || u > w.L + 1) continue;
              const d = (v.x - w.a[0]) * w.n[0] + (v.z - w.a[1]) * w.n[1]; // distance from the wall face into the room
              if (d < (v.y < skH ? 1.9 : 0.3)) return true;
            }
            if (this.doorBlock?.(v)) return true; // furniture (set by the app)
          }
        }
        return false;
      };
      const cur = -leaf.rotation.y / (h.s * h.dir) * 180 / Math.PI;
      // sweep from closed: the first angle that hits decides (an obstacle may block only part of the swing, e.g. a tap
      // under a window sash)
      // (2° steps, then back by single degrees)
      const top = (h.max0 ??= h.max); let max = top;
      for (let a = 2; a <= top + 1; a += 2) {
        const b = Math.min(a, top); this.setHingeAngle(leaf, b);
        if (hits()) { max = b - 1; while (max > 0) { this.setHingeAngle(leaf, max); if (!hits()) break; max--; } break; }
        if (b === top) break;
      }
      h.max = max; this.leafMax[h.key] = max;
      const open = Math.min(cur, max); this.setHingeAngle(leaf, open);
      if ((st.open[h.key] || 0) > max) st.open[h.key] = max;
    }
  }

  makeWindow(o, w, ws) {
    const g = new THREE.Group();
    const fc = new THREE.MeshStandardMaterial({ color: ws.frame, roughness: 0.35 });
    const frosted = o.glass === 'mleczna'; // frosted (satin) bathroom glass: glows with daylight, the view shows through muted
    const glass = new THREE.MeshPhysicalMaterial(frosted
      ? { color: 0xf4f6f6, roughness: 0.6, transparent: true, opacity: 0.55, emissive: 0xffffff, emissiveIntensity: 0.14 * (this.dayF ?? 1), side: THREE.DoubleSide } // owner: more see-through — light and outlines show behind it
      : { color: 0xdfeeee, roughness: 0.02, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    this.frostedGlass = frosted ? glass : null;
    const u0 = o.offset, u1 = o.offset + o.width, v0 = o.sill, v1 = o.sill + o.height;
    const fw = 6.5, fd = 8, wc = -Math.min(20, w.t - 6) ; // profile centre, measured into the wall
    const door = !(o.sill > 0), fb = door ? 2 : fw; // garden door: low threshold instead of a bottom frame
    const pf = (uu, vv, ww, hh, mat = fc) => g.add(at(rbox(ww, hh, fd, 0.4, mat), uu, vv, wc));
    pf(u0 + fw / 2, (v0 + v1) / 2, fw, o.height); pf(u1 - fw / 2, (v0 + v1) / 2, fw, o.height);
    pf((u0 + u1) / 2, v1 - fw / 2, o.width - 2 * fw, fw);
    pf((u0 + u1) / 2, v0 + fb / 2, o.width - 2 * fw, fb, door ? new THREE.MeshStandardMaterial({ color: 0x9a9b9d, metalness: 0.8, roughness: 0.35 }) : fc);
    const gy = (v0 + fb + v1 - fw) / 2, gh = o.height - fw - fb; // frame clear opening
    const right = (ws.sashSide || o.sashSide) === 'right', open = ws.openMap || {};
    // opening sash between su0 and su1 hinged on one side (hingeRight: at su1); handle (lever) on the free edge
    const hc = new THREE.MeshStandardMaterial({ color: ws.frame === '#f4f4f2' ? '#f0f0ee' : '#c9c9c9', roughness: 0.3, metalness: 0.4 });
    const makeSash = (su0, su1, hingeRight, key, open, lever) => {
      // sash overlaps the outer frame at the top, so the glass reaches as high as in the fixed part
      const hingeU = hingeRight ? su1 : su0, dir = hingeRight ? -1 : 1, sW = su1 - su0, sH = gh + fw;
      const sash = new THREE.Group(); sash.position.set(hingeU * CM, (v0 + fb) * CM, (wc + fd / 2) * CM);
      const sp = 7.5, sd = 7;
      const sb = (uu, vv, ww, hh) => sash.add(at(rbox(ww, hh, sd, 0.5, fc), uu, vv, -sd / 2 + 1));
      sb(dir * sp / 2, sH / 2, sp, sH); sb(dir * (sW - sp / 2), sH / 2, sp, sH);
      sb(dir * sW / 2, sp / 2, sW - 2 * sp, sp); sb(dir * sW / 2, sH - fw / 2, sW - 2 * sp, fw);
      sash.add(at(new THREE.Mesh(new THREE.BoxGeometry((sW - 2 * sp) * CM, (sH - sp - fw) * CM, 2.4 * CM), glass), dir * sW / 2, (sp + sH - fw) / 2, -sd / 2 + 1));
      if (lever) {
        const hb = at(rbox(3, 6, 1.4, 0.5, hc), dir * (sW - sp / 2), gh / 2, 2.2); sash.add(hb);
        sash.add(at(rbox(1.6, 12, 1.2, 0.5, hc), dir * (sW - sp / 2), Math.min(gh / 2, 105 - fb) - 6, 3.4));
        hb.position.y = Math.min(gh / 2, 105 - fb) * CM; // handle at a typical height
      }
      sash.rotation.y = -dir * (open || 0) * Math.PI / 180;
      sash.userData.hinge = { kind: 'window', key, dir, s: 1, max: 90 };
      this.hinged.push(sash); g.add(sash);
    };
    // fixed glazing between pu0 and pu1: fixed sash frame (bottom rail), glass, glazing beads
    const fixedPane = (fu0, fu1) => {
      g.add(at(rbox(fu1 - fu0, 7.5, 6, 0.5, fc), (fu0 + fu1) / 2, v0 + fb + 3.75, wc + 1));
      g.add(at(new THREE.Mesh(new THREE.BoxGeometry((fu1 - fu0) * CM, gh * CM, 2.4 * CM), glass), (fu0 + fu1) / 2, gy, wc));
      for (const uu of [fu0 + 1, fu1 - 1]) g.add(at(rbox(2, gh, 1.5, 0.3, fc), uu, gy, wc + fd / 2));
      g.add(at(rbox(fu1 - fu0, 2, 1.5, 0.3, fc), (fu0 + fu1) / 2, v1 - fw - 1, wc + fd / 2));
    };
    if (o.parts) {
      // coupled frame split into parts (fixed glazing with n panes, or an opening leaf); 7 cm posts between parts and panes
      let a = u0;
      o.parts.forEach((p, i) => {
        const b = i === o.parts.length - 1 ? u1 : a + p.w;
        const pa = i === 0 ? u0 + fw : a + 3.5, pb = i === o.parts.length - 1 ? u1 - fw : b - 3.5;
        if (i > 0) pf(a, gy, 7, gh);
        if (p.fixed) {
          const n = p.panes || 1, step = (pb - pa + 7) / n;
          for (let k = 0; k < n; k++) {
            const q0 = pa + k * step, q1 = q0 + step - 7;
            if (k > 0) pf(q0 - 3.5, gy, 7, gh);
            fixedPane(q0, q1);
          }
        } else if (p.french) {
          // two leaves meeting in the middle without a post (as the bedroom's terrace door): the active one (handle) is
          // hinged on the `active` side ('end' by default), the passive one (bolted) on the other
          const mid = (pa + pb) / 2, endActive = p.active !== 'start';
          makeSash(endActive ? mid : pa, endActive ? pb : mid, endActive, `${o.id}:${i}`, open[`${o.id}:${i}`], true);
          makeSash(endActive ? pa : mid, endActive ? mid : pb, !endActive, `${o.id}:${i}b`, open[`${o.id}:${i}b`], false);
        } else makeSash(pa, pb, p.hinge === 'end', `${o.id}:${i}`, open[`${o.id}:${i}`], true);
        a = b;
      });
    } else if (o.sashes === 2) {
      // two opening leaves (French door), hinged on the outer frame and meeting in the middle; the active leaf has the
      // handle, the passive one (bolted at the top and bottom) opens after it
      const mid = (u0 + u1) / 2;
      makeSash(right ? mid : u0 + fw, right ? u1 - fw : mid, right, o.id, open[o.id], true);
      makeSash(right ? u0 + fw : mid, right ? mid : u1 - fw, !right, `${o.id}:2`, open[`${o.id}:2`], false);
    } else {
      const sw = o.sashWidth || o.width, fixedW = o.width - sw;
      const mullU = right ? u0 + fixedW : u1 - fixedW;
      if (fixedW > 0) {
        pf(mullU, gy, 7, gh);
        fixedPane(right ? u0 + fw : mullU + 3.5, right ? mullU - 3.5 : u1 - fw);
      }
      // opening sash: hinges on the wall side, handle by the mullion
      const su0 = right ? (fixedW > 0 ? mullU + 3.5 : u0 + fw) : u0 + fw, su1 = right ? u1 - fw : (fixedW > 0 ? mullU - 3.5 : u1 - fw);
      makeSash(su0, su1, right, o.id, open[o.id], true);
    }
    // glass receives no shadows (otherwise the reveal's shadow shows on the glass as a diagonal smear)
    g.traverse(m => { if (m.isMesh && m.material === glass) m.castShadow = m.receiveShadow = false; });
    // opening mask: the landscape is visible through it
    const mk = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, o.height * CM), maskMaterial(STENCIL.window)), (u0 + u1) / 2, (v0 + v1) / 2, wc);
    mk.renderOrder = 1; g.add(mk);
    if (door) {
      // floor in the reveal up to the threshold
      const th = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, (-wc - fd / 2) * CM), this.floorMat), (u0 + u1) / 2, 0.05, (wc + fd / 2) / 2);
      th.rotation.x = -Math.PI / 2; th.receiveShadow = true; floorStripUV(th, w); g.add(th); this.strips.push(th);
    }
    if (!door) this.revealFinish(g, o, w, wc - fd / 2, wc + fd / 2, ws.sill === 'tile' || o.noSill);
    // interior window sill board (only for windows with a raised sill); 'tile' — the reveal bottom is tiled flush
    // like the reveal sides (revealFinish), so no board
    if (!door && !o.noSill && ws.sill !== 'none' && ws.sill !== 'tile') {
      const sm = new THREE.MeshStandardMaterial({ color: ws.sill, roughness: 0.4 });
      const depth = -wc + 4; // from the frame to the wall face + 4 cm overhang
      g.add(at(rbox(o.width + 6, 2.2, depth, 0.4, sm), (u0 + u1) / 2, v0 - 1.1, wc + depth / 2 - 0.0));
    }
    return g;
  }

  // Window reveal finish. Inside (frame → room): the wall finish (Carrara tiles) on the sides, head and — for a tiled
  // sill — the bottom, with UVs in metres like the wall so the tiles stay upright. Outside (facade → frame): plastered
  // reveal and an anthracite powder-coated sheet sill (RAL 7016) with a slope, drip nose and end caps.
  revealFinish(g, o, w, zOut, zIn, tileBottom) {
    const u0 = o.offset, u1 = o.offset + o.width, v0 = o.sill, v1 = o.sill + o.height, e = 0.12; // e: off the wall mesh
    const plane = (mat, len, wid, uv) => {
      const geo = new THREE.PlaneGeometry(len * CM, wid * CM), a = geo.attributes.uv;
      for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * len * CM, uv[1] + a.getY(i) * wid * CM);
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; return m;
    };
    // inside: depth 0 … zIn (negative), sides use (depth, v) so tile rows match the wall; head/bottom use (u, depth)
    const din = -zIn;
    if (din > 0.5) {
      const tm = w.mat; // the wall's own material: follows the tile/paint choice
      for (const [u, s] of [[u0 + e, 1], [u1 - e, -1]]) {
        const p = at(plane(tm, din, o.height, [0, v0 * CM]), u, (v0 + v1) / 2, zIn / 2); p.rotation.y = s * Math.PI / 2; g.add(p);
      }
      const top = at(plane(tm, o.width, din, [u0 * CM, 0]), (u0 + u1) / 2, v1 - e, zIn / 2); top.rotation.x = Math.PI / 2; g.add(top);
      if (tileBottom) { const bt = at(plane(tm, o.width, din, [u0 * CM, 0]), (u0 + u1) / 2, v0 + e, zIn / 2); bt.rotation.x = -Math.PI / 2; g.add(bt); }
    }
    // outside: facade face −w.t … zOut
    const t = w.t, dout = t + zOut; if (dout < 0.5) return;
    const plaster = new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.97 });
    const zc = (-t + zOut) / 2;
    for (const [u, s] of [[u0 + e, 1], [u1 - e, -1]]) {
      const p = at(new THREE.Mesh(new THREE.PlaneGeometry(dout * CM, o.height * CM), plaster), u, (v0 + v1) / 2, zc); p.rotation.y = s * Math.PI / 2; p.receiveShadow = true; g.add(p);
    }
    const hd = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, dout * CM), plaster), (u0 + u1) / 2, v1 - e, zc); hd.rotation.x = Math.PI / 2; hd.receiveShadow = true; g.add(hd);
    // sheet sill: 4 cm past the facade, 5° slope outwards, 3 cm drip nose, end caps
    const sm = new THREE.MeshStandardMaterial({ color: 0x383e42, metalness: 0.35, roughness: 0.55 });
    // sits on the masonry: back edge against the frame, front edge just above the opening bottom at the facade
    const len = dout + 4, fall = Math.tan(5 * Math.PI / 180) * len, sill = new THREE.Group();
    sill.position.set((u0 + u1) / 2 * CM, (v0 + fall + 0.3) * CM, zOut * CM); sill.rotation.x = -5 * Math.PI / 180; g.add(sill);
    const sb = (ww, hh, dd, y, z) => { const m = rbox(ww, hh, dd, 0.1, sm); m.position.set(0, y * CM, z * CM); sill.add(m); };
    sb(o.width - 0.4, 0.2, len, 0, -len / 2);                // top sheet
    sb(o.width - 0.4, 3, 0.2, -1.4, -len + 0.1);             // drip nose
    for (const s of [-1, 1]) { const c = rbox(0.3, 1.6, len - 0.4, 0.1, sm); c.position.set(s * (o.width / 2 - 0.35) * CM, 0.7 * CM, (-len / 2 - 0.2) * CM); sill.add(c); } // end caps
  }

  makeDoor(o, w, ds, openDeg) {
    const g = new THREE.Group();
    const col = new THREE.MeshStandardMaterial({ color: ds.color, roughness: 0.45 });
    const u0 = o.offset, u1 = o.offset + o.width, t = w.t, H = o.height, jw = 3;
    // door frame + architraves
    g.add(at(rbox(jw, H, t + 2, 0.3, col), u0 + jw / 2, H / 2, -t / 2));
    g.add(at(rbox(jw, H, t + 2, 0.3, col), u1 - jw / 2, H / 2, -t / 2));
    g.add(at(rbox(o.width, jw, t + 2, 0.3, col), (u0 + u1) / 2, H - jw / 2, -t / 2));
    for (const ww of [0.6, -t - 0.6]) {
      g.add(at(rbox(7, H + 6, 1.2, 0.4, col), u0 - 3.5 + jw, (H + 6) / 2, ww));
      g.add(at(rbox(7, H + 6, 1.2, 0.4, col), u1 + 3.5 - jw, (H + 6) / 2, ww));
      g.add(at(rbox(o.width + 14 - 2 * jw, 7, 1.2, 0.4, col), (u0 + u1) / 2, H + 3.5 - jw + 3, ww));
    }
    // threshold: keeps the floor continuous
    const thr = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, (t + 2) * CM), this.floorMat), (u0 + u1) / 2, 0.05, -t / 2);
    thr.rotation.x = -Math.PI / 2; thr.receiveShadow = true; floorStripUV(thr, w); g.add(thr); this.strips.push(thr);
    // opening mask: the corridor is visible through it
    const mk = at(new THREE.Mesh(new THREE.PlaneGeometry((o.width - 2 * jw) * CM, (H - jw) * CM), maskMaterial(doorRef(this.cfg.openings, o))), (u0 + u1) / 2, (H - jw) / 2, -t / 2);
    mk.renderOrder = 1; g.add(mk);

    // door leaf
    // gap under the leaf: 1 cm; a bathroom undercut (o.undercut) raises the bottom edge for ventilation
    const gap = 1 + (o.undercut || 0), lw = o.width - 2 * jw - 0.4, lh = H - jw - 0.2 - gap, th = 4;
    const startHinge = (ds.hinge || o.hinge) === 'start', inward = ds.swing !== 'out';
    const hU = startHinge ? u0 + jw + 0.2 : u1 - jw - 0.2, dir = startHinge ? 1 : -1;
    const wPivot = inward ? -0.3 : -t + 0.3;
    const leaf = new THREE.Group(); leaf.position.set(hU * CM, gap * CM, wPivot * CM);
    const lz = inward ? -th / 2 : th / 2; // leaf thickness towards the wall
    const L = (uu, vv, ww, hh, dd, m = col, zz = lz, r = 0.3) => leaf.add(at(rbox(ww, hh, dd, r, m), dir * uu, vv, zz));
    if (ds.style === 'gladkie') L(lw / 2, lh / 2, lw, lh, th);
    else if (ds.style === 'vector-b') {
      // flush, flat leaf; 3 full-height vertical grooves, 12/14/16 cm from the lock edge
      L(lw / 2, lh / 2, lw, lh, th, col, lz, 0.15);
      const gm = new THREE.MeshStandardMaterial({ color: new THREE.Color(ds.color).multiplyScalar(0.7), roughness: 0.7 });
      for (const off of [12, 14, 16]) for (const side of [1, -1])
        leaf.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.35 * CM, (lh - 0.3) * CM, 0.1 * CM), gm), dir * (lw - off), lh / 2, lz + side * (th / 2 + 0.02)));
    }
    else if (ds.style === 'ryflowane') {
      L(lw / 2, lh / 2, lw, lh, th - 1.2);
      const n = Math.floor((lw - 4) / 3.2), rib = new THREE.CylinderGeometry(0.8 * CM, 0.8 * CM, (lh - 2) * CM, 10);
      const ribs = new THREE.InstancedMesh(rib, col, n * 2), m4 = new THREE.Matrix4();
      let k = 0;
      for (const side of [1, -1]) for (let i = 0; i < n; i++) {
        m4.makeTranslation(dir * (2 + 1.6 + i * 3.2) * CM, lh / 2 * CM, (lz + side * (th / 2 - 0.9)) * CM); ribs.setMatrixAt(k++, m4);
      }
      ribs.castShadow = true; leaf.add(ribs);
    } else {
      // stiles/rails + panels / glass
      const st = 12, rt = 12, rb = 20, rm = 16, vm = 100;
      L(st / 2, lh / 2, st, lh, th); L(lw - st / 2, lh / 2, st, lh, th);
      L(lw / 2, lh - rt / 2, lw - 2 * st, rt, th); L(lw / 2, rb / 2, lw - 2 * st, rb, th); L(lw / 2, vm, lw - 2 * st, rm, th);
      const pw = lw - 2 * st, ph1 = vm - rm / 2 - rb, ph2 = lh - rt - vm - rm / 2;
      L(lw / 2, rb + ph1 / 2, pw, ph1, 1.8, col, lz, 0.2);
      if (ds.style === 'przeszklone') {
        const fr = new THREE.MeshPhysicalMaterial({ color: 0xf2f4f3, roughness: 0.55, transparent: true, opacity: 0.55 });
        leaf.add(at(new THREE.Mesh(new THREE.BoxGeometry(pw * CM, ph2 * CM, 0.8 * CM), fr), dir * lw / 2, vm + rm / 2 + ph2 / 2, lz));
      } else L(lw / 2, vm + rm / 2 + ph2 / 2, pw, ph2, 1.8, col, lz, 0.2);
    }
    // handle with rose, on both sides
    const [, hcol, met, rough] = HANDLE_COLORS.find(h => h[0] === ds.handle) || HANDLE_COLORS[0];
    const hm = new THREE.MeshStandardMaterial({ color: hcol, metalness: met, roughness: rough });
    const hu = dir * (lw - 6);
    for (const side of [1, -1]) {
      const face = lz + side * (th / 2);
      let ros;
      if (ds.style === 'vector-b') ros = rbox(5, 5, 0.9, 0.3, hm);
      else { ros = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * CM, 2.6 * CM, 0.9 * CM, 24), hm); ros.rotation.x = Math.PI / 2; }
      leaf.add(at(ros, hu, 104, face + side * 0.45));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.8 * CM, 0.8 * CM, 5 * CM, 12), hm); neck.rotation.x = Math.PI / 2;
      leaf.add(at(neck, hu, 104, face + side * 2.8));
      leaf.add(at(rbox(13, 1.8, 1.6, 0.7, hm), hu - dir * 6, 104, face + side * 5));
      if (ds.style !== 'vector-b') {
        const kr = new THREE.Mesh(new THREE.CylinderGeometry(2 * CM, 2 * CM, 0.8 * CM, 20), hm); kr.rotation.x = Math.PI / 2;
        leaf.add(at(kr, hu, 89, face + side * 0.4));
      }
    }
    // hinges (concealed on flush doors)
    if (ds.style !== 'vector-b') for (const vv of [22, lh - 22]) {
      const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.75 * CM, 0.75 * CM, 10 * CM, 12), hm);
      leaf.add(at(hg, -dir * 0.3, vv, inward ? 0.2 : -0.2));
    }
    const a = (openDeg || 0) * Math.PI / 180;
    leaf.rotation.y = (inward ? -1 : 1) * dir * a;
    leaf.userData.hinge = { kind: 'door', key: o.id, dir, s: inward ? 1 : -1, max: 90 };
    this.hinged.push(leaf);
    g.add(leaf);
    return g;
  }

  // External entrance door (WIKĘD Prima Termo 26I): aluminium frame set in the masonry plane, 25…17 cm from the room
  // face of the wall (photos: the frame sits at the outer face of the 25 cm blocks, insulation to come in front of it);
  // plastered reveals inside and outside; steel leaf 6.8 cm, anthracite structure both sides, five horizontal grooves
  // (photo); inox handle plate with lever on both sides and a separate upper lock (thumb-turn inside, cylinder outside).
  // Opens outwards; the landscape is seen through it (window stencil).
  makeEntryDoor(o, w, ds, openDeg) {
    const g = new THREE.Group(), t = w.t, H = o.height, u0 = o.offset, u1 = o.offset + o.width, um = (u0 + u1) / 2;
    const fIn = -17, fOut = -25, fd = fIn - fOut, jw = 6.5; // frame: room side / outside faces (w), depth, visible width
    const col = new THREE.MeshStandardMaterial({ color: ds.color, roughness: 0.72, metalness: 0.15 }); // fine structure paint
    const fr = new THREE.MeshStandardMaterial({ color: ds.color, roughness: 0.5, metalness: 0.3 });
    const plaster = w.mat;
    // reveals: room side (0 … fIn) and outside (fOut … −t): jambs and head, plastered
    for (const [wa, wb] of [[0, fIn], [fOut, -t]]) {
      const dep = wa - wb, wc = (wa + wb) / 2;
      for (const [u, sgn] of [[u0 + 0.12, 1], [u1 - 0.12, -1]]) {
        const p = at(new THREE.Mesh(new THREE.PlaneGeometry(dep * CM, H * CM), plaster), u, H / 2, wc); p.rotation.y = sgn * Math.PI / 2; p.receiveShadow = true; g.add(p);
      }
      const hd = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, dep * CM), plaster), um, H - 0.12, wc); hd.rotation.x = Math.PI / 2; hd.receiveShadow = true; g.add(hd);
    }
    // floor in the inner reveal (follows the floor choice), aluminium threshold in the frame
    const fl = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, -fIn * CM), this.floorMat), um, 0.05, fIn / 2);
    fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; floorStripUV(fl, w); g.add(fl); this.strips.push(fl);
    g.add(at(rbox(o.width - 2 * jw, 1.6, fd + 4, 0.3, new THREE.MeshStandardMaterial({ color: 0x8d9094, roughness: 0.35, metalness: 0.8 })), um, 0.3, (fIn + fOut) / 2 - 1));
    // frame (jambs + head)
    g.add(at(rbox(jw, H, fd, 0.3, fr), u0 + jw / 2, H / 2, (fIn + fOut) / 2));
    g.add(at(rbox(jw, H, fd, 0.3, fr), u1 - jw / 2, H / 2, (fIn + fOut) / 2));
    g.add(at(rbox(o.width, jw, fd, 0.3, fr), um, H - jw / 2, (fIn + fOut) / 2));
    // opening mask: the outside is seen through it
    const mk = at(new THREE.Mesh(new THREE.PlaneGeometry((o.width - 2 * jw) * CM, (H - jw) * CM), maskMaterial(STENCIL.window)), um, (H - jw) / 2, fOut + 0.5);
    mk.renderOrder = 1; g.add(mk);
    // leaf: rebated, sits in the frame, hinge at the outer face (opens out)
    const th = 6.8, lw = o.width - 2 * jw + 2.4, lh = H - jw + 1.2 - 0.8, gap = 0.8;
    const startHinge = (ds.hinge || o.hinge) === 'start', dir = startHinge ? 1 : -1, hU = startHinge ? u0 + jw - 1.2 : u1 - jw + 1.2;
    const leaf = new THREE.Group(); leaf.position.set(hU * CM, gap * CM, (fOut - 0.5) * CM);
    const lz = th / 2; // leaf thickness towards the room
    leaf.add(at(rbox(lw, lh, th, 0.25, col), dir * lw / 2, lh / 2, lz));
    const gm = new THREE.MeshStandardMaterial({ color: new THREE.Color(ds.color).multiplyScalar(0.55), roughness: 0.8 });
    for (const f of [0.107, 0.312, 0.502, 0.693, 0.883]) for (const side of [1, -1])
      leaf.add(at(new THREE.Mesh(new THREE.BoxGeometry((lw - 1) * CM, 0.3 * CM, 0.1 * CM), gm), dir * lw / 2, lh * (1 - f), lz + side * (th / 2 + 0.02)));
    // handles: inox plate 4.6 × 24 with a straight lever (centre 104), upper lock plate 4.6 × 9 at 141
    const [, hcol, met, rough] = HANDLE_COLORS.find(h => h[0] === ds.handle) || HANDLE_COLORS[1];
    const hm = new THREE.MeshStandardMaterial({ color: hcol, metalness: met, roughness: rough });
    const hu = dir * (lw - 7), dark = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.4, metalness: 0.6 });
    for (const side of [1, -1]) {
      const face = lz + side * (th / 2);
      leaf.add(at(rbox(4.6, 24, 0.8, 0.5, hm), hu, 100, face + side * 0.4));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * CM, 0.9 * CM, 5.5 * CM, 12), hm); neck.rotation.x = Math.PI / 2;
      leaf.add(at(neck, hu, 106, face + side * 3.2));
      leaf.add(at(rbox(13.5, 2, 2, 0.8, hm), hu - dir * 6.2, 106, face + side * 5.6));
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.4 * CM, 1.4 * CM, 0.4 * CM, 20), dark); cyl.rotation.x = Math.PI / 2;
      leaf.add(at(cyl, hu, 93, face + side * 0.9));
      leaf.add(at(rbox(4.6, 9, 0.8, 0.5, hm), hu, 141, face + side * 0.4));
      if (side > 0) leaf.add(at(rbox(1.2, 3.6, 1.6, 0.5, hm), hu, 141, face + 1.6)); // thumb-turn (room side)
      else { const c2 = cyl.clone(); leaf.add(at(c2, hu, 141, face - 0.9)); }
    }
    // three hinges on the outside face (visible on the photo)
    for (const vv of [20, lh / 2 + 10, lh - 20]) {
      const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * CM, 0.9 * CM, 11 * CM, 12), fr);
      leaf.add(at(hg, -dir * 0.6, vv, -0.6));
    }
    const a = (openDeg || 0) * Math.PI / 180;
    leaf.rotation.y = dir * a; // outward
    leaf.userData.hinge = { kind: 'door', key: o.id, dir, s: -1, max: 90 };
    this.hinged.push(leaf);
    g.add(leaf);
    return g;
  }

  // Open passage (no door): plastered reveal through the wall, floor strip, and the mask the corridor is seen through
  makePassage(o, w) {
    const g = new THREE.Group(), u0 = o.offset, u1 = o.offset + o.width, t = w.t, H = o.height, e = 0.12, m = w.mat;
    for (const [u, s] of [[u0 + e, 1], [u1 - e, -1]]) {
      const p = at(new THREE.Mesh(new THREE.PlaneGeometry(t * CM, H * CM), m), u, H / 2, -t / 2); p.rotation.y = s * Math.PI / 2; p.receiveShadow = true; g.add(p);
    }
    const hd = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, t * CM), m), (u0 + u1) / 2, H - e, -t / 2); hd.rotation.x = Math.PI / 2; hd.receiveShadow = true; g.add(hd);
    const thr = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, t * CM), this.floorMat), (u0 + u1) / 2, 0.05, -t / 2);
    thr.rotation.x = -Math.PI / 2; thr.receiveShadow = true; floorStripUV(thr, w); g.add(thr); this.strips.push(thr);
    const mk = at(new THREE.Mesh(new THREE.PlaneGeometry(o.width * CM, H * CM), maskMaterial(doorRef(this.cfg.openings, o))), (u0 + u1) / 2, H / 2, -t + 0.2);
    mk.renderOrder = 1; g.add(mk);
    return g;
  }

  // Open one leaf (state key, see leafList) without rebuilding, from the panel slider
  setOpen(key, deg) { for (const o of this.hinged) if (o.userData.hinge.key === key) this.setHingeAngle(o, Math.min(deg, o.userData.hinge.max)); }
  setHingeAngle(obj, deg) {
    const h = obj.userData.hinge;
    obj.rotation.y = -h.s * h.dir * deg * Math.PI / 180;
  }
  // Opening angle from a world-space point: vector from the hinge to the cursor
  hingeAngleFrom(obj, world) {
    const h = obj.userData.hinge, p = obj.parent.worldToLocal(world.clone()).sub(obj.position);
    const a = Math.atan2(h.s * p.z, h.dir * p.x) * 180 / Math.PI;
    return Math.max(0, Math.min(h.max, a));
  }

  // Floor-plan obstacles (cm): window sills protruding 4 cm into the room (none when the sill is tiled flush)
  obstacles(sill) {
    const out = [];
    // parts of the bounding box outside the plan (e.g. a shaft in a corner): solid from floor to ceiling. Grid cells
    // between the plan's distinct x / y coordinates; a cell whose centre lies outside the polygon is blocked.
    const P = this.cfg.points, xs = [...new Set(P.map(p => p[0]))].sort((a, b) => a - b), ys = [...new Set(P.map(p => p[1]))].sort((a, b) => a - b);
    const inside = (x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++)
      if (!inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) out.push({ x0: xs[i], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1], h0: 0, h1: this.cfg.height, name: 'ściana' });
    if (sill === 'none' || sill === 'tile') return out;
    for (const w of this.walls) for (const o of w.ops) {
      if (o.type !== 'window' || !(o.sill > 0) || o.noSill) continue; // garden doors have no sill
      const pts = [];
      for (const u of [o.offset - 3, o.offset + o.width + 3]) for (const ww of [0, 4])
        pts.push([w.a[0] + w.d[0] * u + w.n[0] * ww, w.a[1] + w.d[1] * u + w.n[1] * ww]);
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      out.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), h0: 0, h1: o.sill + 1, name: 'parapet' });
    }
    return out;
  }

  // For mirrors: show every hidden wall (and its door, window, boxes) and the ceiling while the reflection renders —
  // the mirror must see the whole room, not the section cut for the camera. Returns the function that undoes it.
  revealAll() {
    const undo = [];
    for (const w of this.walls) if (w.hidden) {
      undo.push([w.mesh, w.mesh.material]); w.mesh.material = w.mats;
      w.fixtures.traverse(o => { if (o.isMesh && o.userData.mat0) { undo.push([o, o.material]); o.material = o.userData.mat0; } });
    }
    const ceil = this.ceiling.visible; this.ceiling.visible = true;
    return () => { for (const [o, m] of undo) o.material = m; this.ceiling.visible = ceil; };
  }

  // Section view: hide the walls that block the camera's view
  updateCutaway(cam, mode) {
    for (const w of this.walls) {
      const v = cam.position.clone().sub(w.mid3);
      const hide = mode === 'auto' && v.dot(w.n3) < -0.05;
      w.mesh.material = hide ? this.hiddenMat : w.mats;
      w.mesh.castShadow = true;
      // door, window, skirting, boxes: an invisible material instead of visible=false (same as the wall itself).
      // A hidden object would not cast shadows; this way a closed door still blocks light from the corridor and the sun.
      if (w.fixtures.userData.hid !== hide) {
        w.fixtures.traverse(o => {
          if (o.isMesh) {
            if (hide) { o.userData.mat0 ??= o.material; o.material = this.hiddenMat; }
            else if (o.userData.mat0) { o.material = o.userData.mat0; delete o.userData.mat0; }
          } else if (o.isLine || o.isSprite || o.isPoints) o.visible = !hide;
        });
        w.fixtures.userData.hid = hide;
      }
      w.hidden = hide;
    }
  }
}
