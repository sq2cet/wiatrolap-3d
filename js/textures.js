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

// ---------- t// ---------- floors: Quick-Step vinyl planks (Liv, Fuse), the same as in the office (gabinet-3d) ----------
// Tiles assembled from the manufacturer's sample photos: planks laid in classic rows, joints offset at random.
// Liv: plank 121.92 × 18.415 cm (pack 4.49 m² = 20 pcs); Fuse: 150 × 22.86 cm (pack 4.115 m² = 12 pcs).
// File <id>.jpg: colour (tile size × size cm), <id>-b.jpg: relief (joints, grain), <id>-t.jpg: thumbnail.
const LIV = { line: 'Liv', size: 294.52, plank: '121,9 × 18,4 cm' }, FUSE = { line: 'Fuse', size: 297.0, plank: '150 × 22,9 cm' };
export const FLOORS = [
  { id: 'qs-liv-country-charm-medium-brown', name: 'Country Charm Medium Brown', code: 'SGSPC20316', ...LIV },
  { id: 'qs-fuse-fall-oak-natural', name: 'Fall Oak Natural', code: 'SGMPC20325', ...FUSE },
  { id: 'qs-liv-ocean-bliss-warm-honey', name: 'Ocean Bliss Warm Honey', code: 'SGSPC20314', ...LIV },
  { id: 'qs-fuse-fall-oak-honey', name: 'Fall Oak Honey', code: 'SGMPC20323', ...FUSE },
  { id: 'qs-liv-country-charm-natural', name: 'Country Charm Natural', code: 'SGSPC20315', ...LIV },
  { id: 'qs-fuse-fall-oak-brown', name: 'Fall Oak Brown', code: 'SGMPC20324', ...FUSE },
  { id: 'qs-fuse-linen-oak-medium-natural', name: 'Linen Oak Medium Natural', code: 'SGMPC20329', ...FUSE },
  { id: 'qs-liv-satin-oak-medium-natural', name: 'Satin Oak Medium Natural', code: 'SGSPC20311', ...LIV },
];
// Wall tiles: none in the bedroom (painted walls); the engine keeps the option for other rooms.
export const WALL_TILES = [];

const cache = {};
export function floorThumb(id) { return `assets/podlogi/${id}-t.jpg`; }
// Floor UVs are in cm (plan), so the repeat is 1 / tile size; rough = matte vinyl
export function floorTexture(id) {
  const f = FLOORS.find(x => x.id === id) || FLOORS[0]; if (cache[f.id]) return cache[f.id];
  const ld = new THREE.TextureLoader();
  const map = ld.load(`assets/podlogi/${f.id}.jpg`), bump = ld.load(`assets/podlogi/${f.id}-b.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; t.repeat.set(1 / f.size, 1 / f.size); }
  return (cache[f.id] = { map: keep(map), bump: keep(bump), rough: 0.85, bumpScale: 1.5 });
}
export const wallTileTexture = () => null; // no wall tiles here (WALL_TILES is empty)
