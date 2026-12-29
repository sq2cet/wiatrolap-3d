// Electrical sockets — wall items (origin: bottom centre, wall face at z = −d/2). They sit in the installation boxes from
// the construction photos and, like the furniture, can be dragged along the walls.
import * as THREE from 'three';
import { CM, box } from './common.js';
import { keep } from '../textures.js';

let M = null;
function mats() {
  if (M) return M;
  M = {
    white: new THREE.MeshStandardMaterial({ color: 0xf7f7f5, roughness: 0.35 }),
    insert: new THREE.MeshStandardMaterial({ color: 0xf1f1ef, roughness: 0.45 }),
    hole: new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.7 }),
    pin: new THREE.MeshStandardMaterial({ color: 0xc8c8c4, roughness: 0.3, metalness: 0.8 }),
  };
  for (const m of Object.values(M)) keep(m);
  return M;
}
const shadows = g => g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });

// Flush socket with an earthing pin (type E, as used in Poland), white, 8.5 × 8.5 cm frame; double = two sockets in a
// horizontal 2-gang frame (15.6 × 8.5 cm, 7.1 cm pitch). The size follows the variant, so the collision box is the
// widest (double) one.
export const socket = {
  id: 'gniazdo', name: 'Gniazdko z uziemieniem', wall: true, inMirror: true, // may sit behind the wall-hung TV
  dims: { w: 15.6, d: 2.2, h: 8.5 },
  variants: [{ key: 'krotnosc', label: 'Krotność', def: 'pojedyncze', opts: [['pojedyncze', 'Pojedyncze'], ['podwojne', 'Podwójne']] }],
  collide: l => [{ x: 0, z: 0, w: l.krotnosc === 'podwojne' ? 15.6 : 8.5, d: 2.2, y0: 0, y1: 8.5 }],
  build({ krotnosc = 'pojedyncze' } = {}) {
    const m = mats(), g = new THREE.Group(), z0 = -1.1, n = krotnosc === 'podwojne' ? 2 : 1;
    box(g, n === 2 ? 15.6 : 8.5, 8.5, 0.9, 0, 4.25, z0 + 0.45, m.white, { r: 0.6 });                 // frame
    for (let j = 0; j < n; j++) {
      const x = (j - (n - 1) / 2) * 7.1;
      // round well (slightly darker disc in the frame face with a rim) with two pin holes and the earthing pin at the top
      const face = new THREE.Mesh(new THREE.CircleGeometry(2.2 * CM, 32), m.insert); face.position.set(x * CM, 4.25 * CM, (z0 + 0.91) * CM); g.add(face);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.25 * CM, 0.14 * CM, 8, 40), m.white); rim.position.set(x * CM, 4.25 * CM, (z0 + 0.92) * CM); g.add(rim);
      for (const dx of [-0.95, 0.95]) {
        const h = new THREE.Mesh(new THREE.CircleGeometry(0.25 * CM, 12), m.hole); h.position.set((x + dx) * CM, 4.25 * CM, (z0 + 0.92) * CM); g.add(h);
      }
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * CM, 0.24 * CM, 1.0 * CM, 10), m.pin);
      pin.rotation.x = Math.PI / 2; pin.position.set(x * CM, 5.75 * CM, (z0 + 1.4) * CM); g.add(pin);
    }
    shadows(g); return g;
  },
};

// Ubiquiti UniFi U6+ access point on the ceiling: Ø160 × 33 mm, polycarbonate / aluminium, ceiling plate included,
// PoE, 9 W (manufacturer's tech specs). Shape from the product photos: a low white dome, a thin rim, a slightly smaller
// back over the mount; a centre disc ~6 cm across framed by the status light ring (white / blue).
// Ceiling item: origin at the lowest point of the dome, the back touches the ceiling (drop = 3.3 cm).
const U6 = [[0, 0], [2.5, 0.05], [4, 0.25], [5.5, 0.6], [6.8, 1.1], [7.7, 1.7], [8.0, 2.2], [7.95, 2.5], [7.3, 2.7], [7.0, 3.3], [0, 3.3]];
const LED = { niebieski: 0x4f9dff, bialy: 0xffffff };
export const ap = {
  id: 'unifi-u6-plus', name: 'Punkt dostępowy UniFi U6+', ceiling: true,
  dims: { w: 16, d: 16, h: 3.3 }, diam: 16, dropRange: [3.3, 3.3],
  variants: [{ key: 'led', label: 'Dioda stanu', def: 'niebieski', opts: [['niebieski', 'Niebieska (połączony)'], ['bialy', 'Biała'], ['wylaczony', 'Wyłączona']] }],
  build({ led = 'niebieski' } = {}) {
    const g = new THREE.Group(), m = mats();
    const shell = new THREE.Mesh(new THREE.LatheGeometry(U6.map(([r, y]) => new THREE.Vector2(r * CM, y * CM)), 64), m.white);
    g.add(shell);
    // status light ring around the centre disc, on the dome face (just proud of it)
    const on = led !== 'wylaczony';
    const lm = new THREE.MeshStandardMaterial({ color: on ? LED[led] : 0xe8e8e6, roughness: 0.4, emissive: on ? LED[led] : 0x000000, emissiveIntensity: on ? 1.4 : 0 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.25 * CM, 0.22 * CM, 8, 48), lm); ring.rotation.x = Math.PI / 2; ring.position.y = 0.16 * CM; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.0 * CM, 3.0 * CM, 0.1 * CM, 48), m.white); disc.position.y = 0.02 * CM; g.add(disc);
    shadows(g); return g;
  },
};
