// Textures: floor panels loaded from assets/podlogi (colour + relief maps, cached per floor), a seeded random generator,
// and helpers that free GPU resources when models are rebuilt.
import * as THREE from 'three';

// Marks a material/texture as shared, so disposeTree will not free it.
export function keep(x) { x.userData.keep = true; return x; }
// Frees a subtree's geometries, materials and textures (before removing it from the scene) and light shadow maps.
// Skips resources marked with keep(); also takes the original materials stashed in userData.mat0 (section view).
export function disposeTree(root) {
  const mats = new Set();
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    for (const m of [o.material, o.userData.mat0].flat()) if (m) mats.add(m);
    if (o.isLight) o.dispose?.();
    o.userData.dispose?.(); // own GPU resources, e.g. a mirror's render target
  });
  for (const m of mats) {
    if (m.userData.keep) continue;
    for (const v of Object.values(m)) if (v?.isTexture && !v.userData.keep) v.dispose();
    m.dispose();
  }
}

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

let maxAniso = 8;
export function setAniso(a) { maxAniso = a; }

// ---------- t// ---------- floor tiles: the same as in the bathroom (lazienka-3d) ----------
// Texture built from the manufacturer's product photo: a 2 × 2 block of tiles with 2 mm grout, faces rotated/mirrored
// for variety. <id>.jpg colour, <id>-b.jpg relief (grout recessed), <id>-t.jpg thumbnail. size = texture block in cm
// (2 × (tile + grout)).
export const FLOORS = [
  { id: 'paradyz-u101-grys', name: 'U101 Grys', line: 'Paradyż', code: 'gres szkliwiony mat', tile: '60 × 60 cm', size: [120.4, 120.4], rough: 0.8 },
];
// Wall tiles: none in the vestibule (painted walls); the engine keeps the option for other rooms.
export const WALL_TILES = [];

const cache = {};
export function floorThumb(id) { return `assets/plytki/${id}-t.jpg`; }
// Floor UVs are in cm (plan), so the repeat is 1 / texture block size; matte glazed porcelain
export function floorTexture(id) {
  const f = FLOORS.find(x => x.id === id) || FLOORS[0]; if (cache[f.id]) return cache[f.id];
  const ld = new THREE.TextureLoader();
  const map = ld.load(`assets/plytki/${f.id}.jpg`), bump = ld.load(`assets/plytki/${f.id}-b.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; t.repeat.set(1 / f.size[0], 1 / f.size[1]); }
  return (cache[f.id] = { map: keep(map), bump: keep(bump), rough: f.rough, bumpScale: 1.2 });
}
export const wallTileTexture = () => null; // no wall tiles here (WALL_TILES is empty)
