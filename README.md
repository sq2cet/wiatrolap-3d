# Wiatrołap 3D

An interactive 3D model of a vestibule (200 × 450 cm finished, 260 cm high) that runs in the browser, built with
Three.js. It reuses the engine of [salon-3d](https://github.com/sq2cet/salon-3d) and the finishes of
[gabinet-3d](https://github.com/sq2cet/gabinet-3d) (wall paint, room door, the view outside) and the floor tiles of
[lazienka-3d](https://github.com/sq2cet/lazienka-3d): orbit and
zoom the view, drag furniture around, open the entrance door, the garage door, the wardrobe doors and the shoe cabinet
by dragging them, change wall paint, flooring and the lighting (three ceiling spots on one switch with a dimmer, the
LED mirror on its own switch) in the side panel.

The user interface is in Polish.

**Status:** room shell from the owner's sketch (finished dimensions) and construction photos: the external wall with a
WIKĘD Prima Termo entrance door (pattern 26I, anthracite, opening outwards — fixed, not configurable), a white room
door to the garage and an open passage to the hall on the long walls, a 200 cm niche at the far end. No windows: the
room has artificial light only; the open entrance door shows the landscape. Electrical boxes from the construction
photos (switches fixed, sockets movable; three boxes removed by the owner). Furniture (all movable): two IKEA PAX 100 × 58 × 236 wardrobes with white
FORSAND hinged doors filling the niche, a Monaco 80 × 150 LED-backlit mirror, and a hall set — a bench with a shoe
cabinet and an upholstered seat plus a wall panel with a shelf and hooks (oak + black), and a BRW NORA-M console
(walnut, black steel base, one drawer) on the garage wall opposite the mirror. FAKRO LWT Super Thermo attic stairs
(70 × 100, 4 segments) in the ceiling: placed by the owner, the lid and the ladder unfold by dragging or from the panel and
stop at the first obstacle.

## Running locally

The site is plain static files: nothing to install, no build step. ES modules need an HTTP server
(opening `index.html` via `file://` will not work):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Three.js 0.160 is loaded from the jsDelivr CDN through the `importmap` in `index.html`, so an internet connection is required.

Settings and the layout are saved in the browser's `localStorage` (key `wiatrolap3d-v1`, separate from the other rooms),
so every visitor has their own layout. "Kopiuj układ (JSON)" copies the current layout to the clipboard.

## Controls

| Action | How |
|---|---|
| Orbit the view | drag the background |
| Zoom | mouse wheel |
| Pan | right mouse button |
| Move a piece | drag it |
| Rotate a piece | right button / Ctrl + drag, the orange ring, keys R (90°), Q/E (15°) |
| Doors, drawers, lids | drag the part |
| Attic stairs | drag the lid along the unfolding direction, or "Rozłóż" / "Złóż" in the panel |

## Conventions (carried over from gabinet-3d)

Geometry and data
- Config in centimetres, scene in metres (`CM = 0.01`). Plan x → scene x, plan y → scene z. `ROOM.facing` is the compass
  bearing of the plan's −y (outward through wall 0, where the window must be): here not given by the owner (0); it only affects the landscape seen through the open entrance door.
- `ROOM.points` are the finished inner wall faces (raw sketch minus 2 cm of plaster); wall thickness per wall. A plan may
  be L-shaped: the part of its bounding box outside the polygon is a solid obstacle.
- Heights read from construction photos are measured from the bare slab and converted to the finished floor
  (`ROOM.screed`, ~17 cm of screed with underfloor heating). Items marked `fin` are already measured from the finished floor.
- Dimensions from manufacturers win; anything estimated from photos is noted in the module header and in the
  "Źródła i założenia" panel.

Behaviour
- Nothing passes through walls, windows or other pieces. A piece that already overlaps (old layout, re-shown item)
  may move out but never further in.
- Every moving part (entrance and room door leaves, wardrobe doors, the shoe-cabinet door) opens by dragging or from the panel and stops at the first obstacle; room-door and window leaves
  have computed stop angles that account for walls (along their own length) and furniture. Each leaf keeps its own
  angle (`state.open`, keys from `leafList` in room.js).
- Openings: `type` window (raised sill, or flush with the floor = terrace door), door or passage (no leaf). A window
  may be split into `parts` — fixed glazing with n panes or an opening leaf hinged at its start or end; `noSill` leaves
  out the inner sill board (a window above a worktop).
- An opening with `exterior: true` is the entrance door: a fixed leaf (style and colour from `fixed`) in the external
  wall, opening outwards onto the landscape; it is left out of the room-door panel.
- Wall-hung items hide together with their wall in the cutaway view (a wall lamp — the LED mirror — comes back lit).
- Wall-hung items have an adjustable height; ceiling items an adjustable drop.
- A joint may list rigid `parts` (hinge.parts()) checked one by one for collisions (the attic ladder's segments).
- Attic stairs are clipped at the ceiling plane (`renderer.localClippingEnabled`): the box and the folded ladder are never seen.
- All stored state is validated on load (`fix()` in app.js): unknown values fall back to defaults.

Look
- Wall paint palette uses light shades only.
- Wood is matte, never glossy, and must show grain.
- Floors are realistic textures built from manufacturer sample photos, straight lay (never herringbone).
- Lighting: the sun is computed astronomically for central Poland (date chips + hour slider, CET/CEST). The ceiling is
  assumed present even when hidden, and walls hidden by the cutaway still cast shadows. Shadows are soft (VSM, radius 4).
  Lamp light should bounce off the ceiling (diffuse fill), not only shine directly. A room without a window gets no
  daylight at all (the day / time controls are hidden).

Code
- Comments, README and commit messages in English; UI text in Polish.
- One module per piece of furniture in `js/furniture/`, registered in `index.js` (contract documented in `common.js`).
- Rebuilt models release GPU memory (`disposeTree`); shared materials and textures are marked with `keep()`.
- Door, window, terrace and outside-view panel sections appear only when `ROOM.openings` contains a door or window;
  the electrical toggle only when `ROOM.electrical` has wall boxes (ceiling spots do not count).
- Public code gives only a generalised location ("central Poland", 52.0° N 18.5° E).
- Construction photos stay in `ref/`, which is never committed.

## Structure

```
index.html              page, styles, importmap
js/config.js            room geometry (plan, openings, electrical fixtures) and the default layout, in cm
js/room.js              walls, floor, ceiling, door, window, skirting, sockets; cutaway (hiding walls facing the camera)
js/outside.js           the world outside the window (terrace, lawn, meadow, forest, sky) and the corridor behind the door
js/textures.js          floor tile textures; GPU resource disposal helpers
js/app.js               scene, state, settings panel, collisions, dragging, lighting and the sun
js/furniture/common.js  shared materials and geometry helpers; the furniture module contract
js/furniture/*.js       one module per piece, registered in index.js
assets/plytki/          floor tile textures (colour, relief, thumbnail)
assets/podlogi/         the vinyl planks seen in the hall behind the passage
assets/taras/           terrace decking tiles (engine; unused here — no terrace)
```

## Adding a piece

1. Create `js/furniture/<name>.js` exporting `{ id, name, dims: { w, d, h }, build(params) }`.
   `build` returns a `THREE.Group` whose origin is the centre of the base on the floor, front facing +z, in metres.
   The optional fields (`collide`, `variants`, `actions`, `sliders`, `presses`, `size`, `wall`, `ceiling`, `dropRange`, `surface`) are documented at the top of
   `js/furniture/common.js`.
2. Import the module in `js/furniture/index.js` (every exported object with an `id` and `build` becomes a catalog entry).
3. Add an entry to `LAYOUT` in `js/config.js` (position in cm, rotation in degrees).

## Data sources

- Room: the owner's hand sketch (200 × 450 cm after plastering; the 200 cm niche measured by the owner), the
  "projekt budowlany" for the external wall build-up (25 cm block + 21.5 cm insulation). The positions of the garage
  door (90 cm in the raw wall) and the hall passage (100 cm) are not dimensioned on the sketch — estimated from the
  block courses on the construction photos and accepted by the owner. Installation boxes from construction photos,
  heights estimated by counting block courses (~25 cm) and block lengths (~50 cm), minus ~17 cm of screed.
- Entrance door: the door offer (WIKĘD Prima Termo 26I, Prima ALU frame 100 × 210, anthracite structure,
  inox plate and lever, separate upper lock) and photos of the installed door.
- Ceiling spots: the same surface GX53 spots as in [lazienka-3d](https://github.com/sq2cet/lazienka-3d), three in a row
  along the room, spaced evenly between the entrance wall and the wardrobe fronts (130 cm apart, 65 cm from each end — owner).
- IKEA PAX 100 × 58 × 236 frames with FORSAND 50 × 229 doors: ikea.com; interior (shelf + rail) and no handles assumed.
- Monaco LED mirror 80 × 150: alasta.pl product page (AGC MIROX 4 mm glass, 25 mm off the wall, polished trapezoid
  edge, 12 V LED strip behind the glass, neutral white, no built-in switch); the corner radius (~10 cm) is not given
  and was estimated from the product photo.
- BRW NORA-M console 80 × 28 × 76.5: brw.pl product page and its dimension drawing (box 80 × 28 × 16.5, steel frame
  76 × 24.5, box underside 60 cm above the floor); tube section, panel thickness and the pull estimated from the photos.
- FAKRO LWT Super Thermo attic stairs, 4 segments, 70 × 100: sklep.fakro.pl product page (box 68 × 98 × 22, lid 8 cm,
  room height 258–280, C = 118 cm, steps 8 cm deep every 25 cm, step length 34 cm); the ladder angle (~67°, C taken from
  the hinge-side edge), the rail section and equal segments are assumptions; mechanism and handrail simplified.
- Hall set (bench with shoe cabinet + wall panel): the seller's data (70 × 36 cm, 146 cm overall, chipboard in natural
  oak and black); seat height, door and shelf widths and the panel height traced from the product photos.
- Floor: Ceramika Paradyż U101 Grys 60 × 60 matt glazed porcelain, as in the bathroom (owner), also on the garage
  floor seen through the garage door; the hall behind the passage keeps the office vinyl (Quick-Step Liv).
