// Builds src/data/roah.json from
//   - data/osm-roah.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/ROAH.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `pnpm extract:navdata:roah`)
// Usage: pnpm data:roah
import { createAirportBuilder, dist, type XY } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "ROAH",
  origin: { lat: 26.193333, lon: 127.639722 }, // ROAH ARP (earth_aptmeta.dat)
  scriptUrl: import.meta.url,
});

b.addTaxiways();
// Several apron taxilanes at ROAH cross parallel taxiway A3/A4 or B in OSM without sharing a node.
b.planarizeCrossings();

// Runway 1 (18L/36R, 3,000 m x 45 m) is the inboard east runway;
// Runway 2 (18R/36L, 2,700 m x 60 m) is the offshore west runway.
const runways = b.buildRunways([["18L", "36R"], ["18R", "36L"]], 45);
b.snapRunwayCenterlines(runways);

// 1. parking_position ways (International 42L..43R & Cargo 51..66) and nodes
b.addWayStands({ scores: [4, 3] });
b.addNodeStands({ score: 2 });

// 2. Passenger terminal contact stands (Domestic 21-27, 31-37 & International 41-42):
// mapped in OSM as aeroway=gate + aeroway=jet_bridge rather than parking_position.
const jetBridges = b.ways
  .filter((w) => w.tags?.aeroway === "jet_bridge" && w.geometry.length >= 2)
  .map((w, idx) => {
    const p0 = b.toXY(w.geometry[0].lat, w.geometry[0].lon);
    const p1 = b.toXY(w.geometry[w.geometry.length - 1].lat, w.geometry[w.geometry.length - 1].lon);
    const d0 = b.projectToEdges(p0).d, d1 = b.projectToEdges(p1).d;
    return d0 <= d1 ? { idx, term: p1, nose: p0 } : { idx, term: p0, nose: p1 };
  });
const usedJb = new Set<number>();
const gateNodes = b.pts
  .filter((n) => n.tags?.aeroway === "gate" && n.tags.ref && n.tags.level !== "1")
  .map((n) => {
    // Normalise 42A/42B -> 42; skip 43A/43B since 43/43L/43R are already parking_position ways
    const raw = n.tags!.ref!.trim();
    const ref = raw === "42A" ? "42" : raw;
    return { ref, p: b.toXY(n.lat, n.lon) };
  })
  .filter((g) => /^\d+$/.test(g.ref) && !b.standsByRef.has(g.ref));

const uniqueGates = new Map<string, XY>();
for (const g of gateNodes) if (!uniqueGates.has(g.ref)) uniqueGates.set(g.ref, g.p);
const pairs: { ref: string; gp: XY; jbIdx: number; nose: XY; d: number }[] = [];
for (const [ref, gp] of uniqueGates) {
  for (const jb of jetBridges) {
    pairs.push({ ref, gp, jbIdx: jb.idx, nose: jb.nose, d: dist(gp, jb.term) });
  }
}
pairs.sort((a, c) => a.d - c.d);
const matchedGates = new Set<string>();
for (const cand of pairs) {
  if (matchedGates.has(cand.ref) || usedJb.has(cand.jbIdx) || cand.d > 45) continue;
  matchedGates.add(cand.ref);
  usedJb.add(cand.jbIdx);
  const stop: XY = [+cand.nose[0].toFixed(1), +cand.nose[1].toFixed(1)];
  const entry = b.connect(stop);
  if (entry === null) continue;
  b.addStand({ ref: cand.ref, x: stop[0], y: stop[1], entry, path: [...b.nodeXY[entry], ...stop], group: "" }, 1);
}

// Stand area classification: Dom (21-37), Intl (41-43R), Cargo (51-66)
for (const s of b.standsByRef.values()) {
  const n = parseInt(s.ref, 10);
  if (n >= 20 && n <= 39) s.group = "Dom";
  else if (n >= 40 && n <= 49) s.group = "Intl";
  else s.group = "Cargo";
}

b.writeData({
  runways,
  ...b.extractAreas({ includeBuildingTerminal: true, includeRelationTerminals: true }),
});
