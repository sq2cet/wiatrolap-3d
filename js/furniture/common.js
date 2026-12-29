// Shared helpers for building furniture.
// Furniture module contract (object exported by the module and added to CATALOG in index.js):
//   id, name, dims: { w, d, h } (cm) — overall size (for the panel, keeping it inside the room and default collision)
//   build(params) -> THREE.Group — origin: centre of the base on the floor, front facing +z, metres
// Optional fields:
//   collide — collision boxes [{ x, z, w, d, y0, y1 }] in cm (furniture frame) or a function (layout) => such boxes
//   variants — [{ key, label, def, opts: [[id, name], …] }]: variants chosen in the panel, passed to build(params)
//   actions — [{ key, label, on, off }]: open/close buttons for the joint with the given key
//   wall: true — wall-mounted (elev = height of the bottom); ceiling: true — hangs from the ceiling (build({ drop }))
//   surface — height (cm) of the top that child items stand on (parent in LAYOUT); defaults to dims.h
//   presses — [{ key, label }]: panel buttons calling model.userData.press[key]() (parts clickable in the scene carry
//     userData.press = key); model.userData.tick(t) runs every frame (animations: flushing, water)
//   size — { w: [min, max], h: [min, max], presets: [[w, h], …] }: free size per item (stored in the layout), build({ w, h })
//   cutouts / inMirror — an inMirror item (socket, thermostat) may overlap a cutouts item (the flush mirror)
//   joint hinge `grip` (cm) — only the part beyond it lifts the flap; nearer the hinge a drag moves the whole item
// Mark materials and textures shared across rebuilds with keep() (textures.js) — disposeTree will not dispose them.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const CM = 0.01;
const TILE = 0.5; // metres per texture repeat

// Scales a box's UVs so the texture has a constant scale in metres (groups: +x,-x,+y,-y,+z,-z)
export function fitUV(geo, w, h, d, along = 'v') {
  const uv = geo.attributes.uv, idx = geo.index;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  geo.groups.forEach((g, gi) => {
    const [su, sv] = dims[gi] || [1, 1];
    const seen = new Set();
    for (let i = g.start; i < g.start + g.count; i++) {
      const v = idx ? idx.getX(i) : i; if (seen.has(v)) continue; seen.add(v);
      let u = uv.getX(v) * su / TILE, vv = uv.getY(v) * sv / TILE;
      if (along === 'u') [u, vv] = [vv, u];
      uv.setXY(v, u + gi * 0.37, vv + gi * 0.21);
    }
  });
  uv.needsUpdate = true;
  return geo;
}

// Box given in cm: size w×h×d, centre (x,y,z); r = edge rounding radius
export function box(parent, w, h, d, x, y, z, mat, { r = 0, along = 'v', seg = 3 } = {}) {
  const rr = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  const geo = rr > 0 ? new RoundedBoxGeometry(w * CM, h * CM, d * CM, seg, rr * CM) : new THREE.BoxGeometry(w * CM, h * CM, d * CM);
  fitUV(geo, w * CM, h * CM, d * CM, along);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x * CM, y * CM, z * CM);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Movable furniture part — a group carrying data for mouse dragging.
// Vertical hinge: { key, dir: +1 if the leaf runs from the hinge towards +x, s: +1 if it opens towards +z, max (°) }
// Horizontal hinge (flap): { key, axis: 'x', def, max } — part built along +y from the axis, v = angle from horizontal;
//   wallsOnly: true — checked against walls only (a small lid above a desktop)
// Slide (drawer): { key, slide: true, max (cm) } — moves out along +z; slide: 'x' — sideways, dir = direction
// Compound motion: drive(v) — custom function positioning the parts (e.g. sofa: slide-out + backrest rotation), k — drag
//   scale (units of v per cm); obj — main joint, when one joint has several grab handles
export function joint(parent, x, y, z, h) {
  const g = new THREE.Group(); g.position.set(x * CM, y * CM, z * CM);
  g.userData.hinge = { kind: 'furn', axis: 'y', dir: 1, s: 1, max: 105, def: 0, ...h, z0: z * CM, x0: x * CM };
  parent.add(g); return g;
}

export function shadows(group) {
  group.traverse(o => { if (o.isMesh && !o.material.transparent) { o.castShadow = true; o.receiveShadow = true; } });
  return group;
}
