// Builds src/data/rjcc.json from
//   - data/osm-rjcc.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJCC.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `pnpm extract:navdata:rjcc`)
// Excludes the adjacent JASDF Chitose Air Base (RJCJ, 18L/36R & 18R/36L) west of M taxiway.
// Usage: pnpm data:rjcc
import { createAirportBuilder, dist, type OsmWay } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "RJCC",
  origin: { lat: 42.775278, lon: 141.6925 }, // RJCC ARP (earth_aptmeta.dat)
  scriptUrl: import.meta.url,
});

// Military RJCJ (Chitose Air Base) taxiways lie west of M taxiway; exclude them.
const MILITARY_REFS = new Set(["C4", "C5", "C7", "E3", "E4", "E5", "E6", "E8", "E9", "W4", "W5", "W7", "NO.8", "NO.9"]);
function isCivilWay(w: OsmWay): boolean {
  const ref = (w.tags?.ref ?? "").trim();
  if (MILITARY_REFS.has(ref)) return false;
  const xs = w.geometry.map((g) => b.toXY(g.lat, g.lon)[0]);
  // M2..M8 run along x ≈ -1896..-1475; everything purely west of -1905 belongs to RJCJ
  return Math.min(...xs) >= -1905;
}

// OSM way 790936191 is the curved south-end fillet of B12 onto RWY 01R, mistagged ref=B10.
b.addTaxiways({ filter: isCivilWay, refOverrides: { 790936191: "B12" } });
b.planarizeCrossings();

// Snap named taxiway dead-ends that stop within 8 m of another taxiway node in OSM
// (fixes micro-gaps such as A8 -> D9/D10, A9 split, D1 -> K3, L3 -> K3, B10S -> B10).
{
  const adjCount = new Array<number>(b.nodeXY.length).fill(0);
  const edgeMap = new Map<number, [number, number]>();
  for (const [u, v, r] of b.edges) {
    adjCount[u]++; adjCount[v]++;
    edgeMap.set(u, [v, r]); edgeMap.set(v, [u, r]);
  }
  for (let i = 0; i < b.nodeXY.length; i++) {
    if (adjCount[i] !== 1) continue;
    const [other, r] = edgeMap.get(i)!;
    if (!b.refs[r]) continue;
    let best = -1, bd = 8;
    for (let j = 0; j < b.nodeXY.length; j++) {
      if (j === i || j === other) continue;
      const d = dist(b.nodeXY[i], b.nodeXY[j]);
      if (d <= bd) { bd = d; best = j; }
    }
    if (best >= 0 && !b.edges.some(([u, v]) => (u === i && v === best) || (u === best && v === i))) {
      b.edges.push([i, best, r]);
      adjCount[i]++; adjCount[best]++;
    }
  }
}

// Runway A (01L/19R, 3,000 m x 60 m): west / inboard; Runway B (01R/19L): east / outboard.
const runways = b.buildRunways([["01L", "19R"], ["01R", "19L"]]);
b.snapRunwayCenterlines(runways);

b.addWayStands({
  scores: [4, 3],
  trimRef: true,
  filter: (xy) => Math.min(...xy.map((p) => p[0])) >= -1905,
});

// Stand area classification: Dom (0-27), Intl (63-71), North (44-62), Cargo (80-91)
for (const s of b.standsByRef.values()) {
  const n = parseInt(s.ref, 10);
  if (n >= 0 && n <= 27) s.group = "Dom";
  else if (n >= 63 && n <= 79) s.group = "Intl";
  else if (n >= 44 && n <= 62) s.group = "North";
  else s.group = "Cargo";
}

b.writeData({
  runways,
  ...b.extractAreas({
    wayFilter: isCivilWay,
    includeBuildingTerminal: true,
    holdFilter: (h) => h.p[0] > -1905,
  }),
});
