// Room configuration. All dimensions in centimetres.
// Plan: x to the right, y down. Points are the FINISHED inner faces.
// Source: owner's hand sketch (200 × 450, the 200 cm niche measured after plastering — owner) + construction photos.
//   Wall 0 = the entrance wall (external): 95 wall, entrance door 100, 5 wall to the corner. The opposite end (wall 2) is
//   the 200 cm niche for the wardrobes. Side walls: the garage door 90 (left, wall 3) and an open passage 100 to the hall
//   (right, wall 1) — the sketch gives no distance for them; estimated from the block courses on the photos.
//   No windows: the room has only artificial light (the entrance door is solid). Compass orientation not given.

export const ROOM = {
  name: 'Wiatrołap',
  note: 'Szkic właściciela 200 × 450 cm (wymiary po tynkach), drzwi wejściowe Wikęd w ścianie zewnętrznej, drzwi do garażu i przejście do holu po bokach, we wnęce dwie szafy PAX; puszki ze zdjęć z budowy.',
  height: 260, // from the finished floor, as in the other rooms on this storey
  // Construction photos show the bare slab; the finished floor (screed with underfloor heating) is ~17 cm higher.
  screed: 17,
  // compass bearing (°) of the plan's −y direction (outward through wall 0); not given by the owner — affects only the
  // landscape seen through the open entrance door
  facing: 0,

  // Wall i runs from points[i] to points[i+1].
  points: [[0, 0], [200, 0], [200, 450], [0, 450]],
  walls: [
    { name: 'Ściana z drzwiami wejściowymi', thickness: 46.5 }, // external: 25 + 21.5 insulation (as in the other rooms)
    { name: 'Ściana z przejściem do holu', thickness: 25 },      // internal (assumed)
    { name: 'Ściana wnęki (za szafami)', thickness: 25 },        // assumed
    { name: 'Ściana od garażu', thickness: 25 },                 // assumed
  ],

  // offset = distance from points[wall] to the edge of the opening, along the wall.
  openings: [
    // Entrance door: WIKĘD Prima Termo, pattern 26I, anthracite structure both sides, frame Prima ALU 100.1 × 210
    // (+15 cm Klinaryt extension under the threshold, which the floor screed covers), opens OUTWARDS, hinges on the
    // left seen from inside (offer: "prawe, otwierane na zewnątrz"), inox handle plate and a separate upper lock.
    // `fixed`: style/colour not changed by the panel's door settings (those are for the white interior doors).
    { id: 'drzwi-wej', name: 'Drzwi wejściowe', type: 'door', exterior: true, wall: 0, offset: 95, width: 100, height: 210,
      hinge: 'start', swing: 'out', fixed: { style: 'wiked-26i', color: '#36393d', handle: 'Stal' } },
    // Garage door: 90 raw → 86, white as the other interior doors; hinges on the niche side, opens into the vestibule
    // (sketch). Estimated 230…320 cm raw from the entrance wall → offset from the niche corner 132.
    { id: 'drzwi-garaz', name: 'Drzwi do garażu', type: 'door', wall: 3, offset: 132, width: 86, height: 207, hinge: 'start', swing: 'in', hallFloor: 'paradyz-u101-grys' },
    // Open passage to the hall: 100 raw → 96, estimated 225…325 raw from the entrance wall
    { id: 'przejscie', name: 'Przejście do holu', type: 'passage', wall: 1, offset: 227, width: 96, height: 210 },
  ],

  // Fixed electrics (fin: height from the finished floor; otherwise from the slab, measured on the construction photos
  // by counting block courses ~25 cm and block lengths ~50 cm, and converted below). Sockets are movable LAYOUT items.
  electrical: [
    // hall-passage wall, 17 cm from the entrance corner: two stacked boxes ~132 raw (light switches)
    { wall: 1, offset: 17, h: 135.5, kind: 'lacznik' },
    { wall: 1, offset: 17, h: 128.5, kind: 'lacznik' },
    // garage wall, 32 cm from the garage door jamb, ~129 raw (light switch). The photos show a second box 63 cm from the
    // jamb — removed by the owner
    { wall: 3, offset: 250, h: 129, kind: 'lacznik' },
    // (the photos also show a box high in the corner above the entrance door, ~251 raw — removed by the owner)
    // three ceiling spots in a row along the room, as in the bathroom (surface GX53, one switch); spaced evenly between
    // the entrance wall and the wardrobe fronts (390 cm, owner): 130 apart, half a spacing (65) at each end
    { ceiling: true, x: 100, y: 65, kind: 'spot' },
    { ceiling: true, x: 100, y: 195, kind: 'spot' },
    { ceiling: true, x: 100, y: 325, kind: 'spot' },
  ],
};

// Convert photo-based heights to the finished-floor level
for (const o of ROOM.openings) if (o.type === 'window') {
  const top = o.sill + o.height;
  o.sill = Math.max(0, o.sill - ROOM.screed); o.height = top - ROOM.screed - o.sill;
}
for (const e of ROOM.electrical) if (!e.ceiling && !e.fin) e.h -= ROOM.screed; // fin: height already measured from the finished floor

// Furniture layout (drag with the mouse): x, y = base centre on the plan (cm),
// rot = rotation in degrees (0 = furniture front faces down the plan), elev = mounting height (cm).
// Owner's default layout (JSON export from the page, 2026-12-29).
export const LAYOUT = [
  // two IKEA PAX 100 × 58 × 236 with FORSAND white hinged doors filling the 200 cm niche
  { id: 'pax-1', type: 'pax-100-58', label: 'szafa od garażu', x: 50, y: 420, rot: 180, joints: { prawe: 10 } },
  { id: 'pax-2', type: 'pax-100-58', label: 'szafa od holu', x: 150, y: 420, rot: 180, joints: { prawe: 6 } },
  // hall set on the entrance wall, between the garage-side corner and the entrance door: shoe bench + wall panel with hooks
  { id: 'lawka', type: 'garderoba-lawka-70', x: 35, y: 18, rot: 0 },
  { id: 'panel', type: 'garderoba-panel', x: 34.6, y: 10, rot: 0, elev: 76 },
  // FAKRO LWT attic stairs 70 × 100 in the ceiling, placed by the owner next to the garage wall, the ladder unfolding
  // towards the entrance (folded by default)
  { id: 'schody', type: 'fakro-lwt-70x100', x: 54.6, y: 262.2, rot: 180, drop: 1, joints: { schody: 0 } },
  // LED mirror Monaco 80 × 150 on the hall-passage wall
  { id: 'lustro', type: 'lustro-monaco', x: 198.55, y: 120, rot: -90, elev: 55 },
  // BRW NORA-M console (owner) on the garage wall opposite the mirror, between the socket and the garage door's swing
  { id: 'konsola', type: 'brw-nora-m', x: 14, y: 150, rot: 90 },
  // ---- sockets (box centre = elev + 4.25; raw heights from the photos minus the screed) ----
  // (the photos also show a box on the hall-passage wall ~133 from the entrance corner, under the mirror — removed by the owner)
  // garage wall, ~140 from the garage door jamb, ~47 raw
  { id: 'gn-2', type: 'gniazdo', x: 1.1, y: 92, rot: 90, elev: 25.75 },
  // niche wall, ~77 from the hall-passage corner, ~46 raw (behind the wardrobe)
  { id: 'gn-3', type: 'gniazdo', x: 123, y: 448.9, rot: 180, elev: 24.75 },
];
