// Builds src/data/rjaa.json from
//   - data/osm-rjaa.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJAA.dat   (runway thresholds from AIP Japan RJAA AD 2.12)
// Usage: pnpm data:rjaa
import { createAirportBuilder, dist, type AipStand, type XY } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "RJAA",
  origin: { lat: 35.76528, lon: 140.38556 }, // RJAA ARP (AIP Japan AD 2.2)
  scriptUrl: import.meta.url,
  // Weld duplicate OSM nodes at identical coordinates (e.g. split W, E5, U5, W3 ways).
  weldDuplicateXY: true,
});

b.addTaxiways();

const runways = b.buildRunways([["16R", "34L"], ["16L", "34R"]]);

// Bogus OSM nodes tagged ref=23/24 inside the 600 maintenance apron that shadow real T1 gates 23/24.
const SKIP_STAND_NODES = new Set([3608901359, 3608901360]);

// Node-only stands whose nearest edge is across grass/boundary or a perpendicular cross-lane;
// pin each to its actual AIP entry taxiway/taxilane.
const STAND_ENTRY_REF: Record<string, string> = {
  "54L": "T",
  "87": "P",
  "100F": "P2", "105": "P2", "101": "P3", "103": "P3",
  "164": "P2",
  "191": "T", "191L": "T", "192": "T", "192R": "T",
  "231": "W", "231A": "W", "231B": "W", "231C": "W", "232": "W",
  "403": "P",
  "421": "S", "421L": "S", "421R": "S", "422": "S", "422L": "S", "422R": "S",
  "423": "S", "423L": "S", "423R": "S", "424": "S", "424L": "S", "424R": "S",
  "425": "S", "425L": "S", "425R": "S", "426": "S", "426L": "S",
  "505": "D3", "505L": "D3",
  "508": "M", "509": "M", "510": "M", "511": "M", "512": "M",
  "702": "D2", "707": "D2", "708": "D2", "710": "D2",
  "805": "M", "806": "M", "808": "M",
  "905": "N3",
};

// Published stands from AIP Japan RJAA AD 2.8 (INS checkpoints): missing from OSM,
// or overriding OSM stands that deviate > 50 m from AD 2.8.
const AIP_STANDS: AipStand[] = [
  { ref: "25", lat: "N35455050", lon: "E140225692", entryRef: "R" },
  { ref: "61R", lat: "N35462313", lon: "E140232418", entryRef: "T8" },
  { ref: "62R", lat: "N35462107", lon: "E140232562", entryRef: "T8" },
  { ref: "63R", lat: "N35461885", lon: "E140232713", entryRef: "T8" },
  { ref: "64R", lat: "N35461670", lon: "E140232865", entryRef: "T8" },
  { ref: "71R", lat: "N35463041", lon: "E140231874", entryRef: "P2" },
  { ref: "72R", lat: "N35463255", lon: "E140231725", entryRef: "P2" },
  { ref: "73R", lat: "N35463476", lon: "E140231568", entryRef: "P2" },
  { ref: "74R", lat: "N35463687", lon: "E140231420", entryRef: "P2" },
  { ref: "76", lat: "N35464228", lon: "E140231033", entryRef: "P2" },
  { ref: "77", lat: "N35464524", lon: "E140230820", entryRef: "P2" },
  { ref: "82R", lat: "N35463370", lon: "E140232925", entryRef: "P4" },
  { ref: "84R", lat: "N35463546", lon: "E140232788", entryRef: "P4" },
  { ref: "88R", lat: "N35463996", lon: "E140232701", entryRef: "P3" },
  { ref: "92R", lat: "N35462814", lon: "E140233314", entryRef: "T10" },
  { ref: "153", lat: "N35464330", lon: "E140231004", entryRef: "P2" },
  { ref: "181", lat: "N35465934", lon: "E140230960", entryRef: "P1" },
  { ref: "182", lat: "N35465832", lon: "E140230841", entryRef: "P1" },
  { ref: "183", lat: "N35465662", lon: "E140230725", entryRef: "P1" },
  { ref: "206", lat: "N35460775", lon: "E140224974", entryRef: "Q", override: true },
  { ref: "431", lat: "N35460560", lon: "E140234666", entryRef: "S", override: true },
  { ref: "512", lat: "N35451122", lon: "E140232508", entryRef: "M", override: true },
  { ref: "600C", lat: "N35451358", lon: "E140233411", entryRef: "M" },
  { ref: "600K", lat: "N35450981", lon: "E140233443", entryRef: "D2" },
  { ref: "600L", lat: "N35450907", lon: "E140233497", entryRef: "D2" },
  { ref: "600U", lat: "N35451697", lon: "E140233587", entryRef: "M" },
  { ref: "602", lat: "N35451078", lon: "E140233842", entryRef: "N1", override: true },
  { ref: "603", lat: "N35451028", lon: "E140233533", entryRef: "N1", override: true },
  { ref: "701", lat: "N35450604", lon: "E140232949", entryRef: "D2" },
];

b.addWayStands();
b.addNodeStands({ skipIds: SKIP_STAND_NODES, entryRefs: STAND_ENTRY_REF });
b.addAipStands(AIP_STANDS);

// Terminal area classification: nearest terminal anchor. Narita's Terminal 2
// main building is not mapped as aeroway=terminal, so its anchors come from
// building coordinates (Wikidata), together with the satellites.
const ANCHORS: { group: "T1" | "T2" | "T3"; lat: number; lon: number }[] = [
  { group: "T1", lat: 35.763972, lon: 140.384472 }, // Terminal 1 main
  { group: "T1", lat: 35.7726, lon: 140.3755 }, // Terminal 1 satellite (2xx gates)
  { group: "T2", lat: 35.773361, lon: 140.38775 }, // Terminal 2 main
  { group: "T2", lat: 35.7755, lon: 140.3925 }, // Terminal 2 satellite (4xx gates)
  { group: "T3", lat: 35.778639, lon: 140.384306 }, // Terminal 3
  { group: "T3", lat: 35.7811, lon: 140.3865 }, // Terminal 3 satellite
];
const anchorsXY = ANCHORS.map((a) => ({ group: a.group, p: b.toXY(a.lat, a.lon) }));
for (const s of b.standsByRef.values()) {
  let best = anchorsXY[0];
  let bd = Infinity;
  for (const a of anchorsXY) {
    const d = dist([s.x, s.y], a.p);
    if (d < bd) { bd = d; best = a; }
  }
  s.group = best.group;
}

// Apron gateways: "GWY" holding positions mark where the outer taxiway system
// meets apron taxilanes (Ramp Control handover). Snap each to a graph node.
const gateways: { r: string; p: XY; n?: number }[] = [];
const seenGateway = new Set<string>();
for (const n of b.pts) {
  const raw = n.tags?.ref ?? "";
  if (!/GWY/i.test(raw)) continue;
  const ref = raw.replace(/\s*GWY.*/i, "").split(";")[0].trim();
  if (!ref) continue;
  const p = b.toXY(n.lat, n.lon);
  const key = `${ref}@${p[0]},${p[1]}`;
  if (seenGateway.has(key)) continue;
  seenGateway.add(key);
  const node = b.nodeAt(p, 25);
  gateways.push(node >= 0 ? { r: ref, p, n: node } : { r: ref, p });
}

b.writeData({ runways, ...b.extractAreas(), gateways });
