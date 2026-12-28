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

// Connect T10 [676.9, 763.2] to T9's stand-96 lead-in end [692.9, 783.6] (OSM way 503384323)
// so A380 reaches Spot 96 via blue Taxilane T9 while non-A380 reaches it via T10.
b.applyManualLinks([{ a: [676.9, 763.2], b: [692.9, 783.6] }], 4);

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
  { ref: "96", lat: "N35462375", lon: "E140233668", entryRef: "T9", override: true },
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
// meets apron taxilanes (Ramp Control handover). Fix stale/shifted OSM gateway
// tags (e.g. old W-3..W-9 shifted by one, U-2 on P2, U5-GTW typo) to match AIP
// Japan RJAA AD 2.20 Taxiing Charts, and skip duplicate interior nodes.
const SKIP_GATEWAY_NODES = new Set([
  3614710384, // interior duplicate S-6 GWY deep inside apron
  4920685922, // misplaced S-7 GWY on T7
  4920686349, // non-existent Y-2 GWY on S
  4937049624, // interior duplicate S-7 GWY deep inside apron
]);
const GATEWAY_REF_OVERRIDE: Record<number, string> = {
  4937048904: "W4", // OSM tagged W-3 GWY on W4
  4937048905: "W5", // OSM tagged W-4 GWY on W5
  1828199162: "W5N",
  1828199184: "W6", // OSM tagged W-5 GWY on W6
  1828204817: "W7", // OSM tagged W-6 GWY on W7
  4920686910: "W8", // OSM tagged W-7 GWY on W8
  4920686944: "W9", // OSM tagged W-8 GWY on W9
  1760402335: "W11", // OSM tagged W-9 GWY on W11
  4937049632: "P2", // OSM tagged U-2 GWY on P2
  9054870650: "U5", // OSM tagged U5-GTW on U5
  9054859107: "U6", // OSM tagged U-7 GWY;U-6 GWY on U6
  1760401917: "U7", // OSM tagged U-7 GWY;U-8 GWY on U7
};
const gateways: { r: string; p: XY; n?: number }[] = [];
const seenGateway = new Set<string>();
for (const n of b.pts) {
  if (SKIP_GATEWAY_NODES.has(n.id)) continue;
  const raw = n.tags?.ref ?? "";
  const override = GATEWAY_REF_OVERRIDE[n.id];
  if (!override && !/GWY/i.test(raw)) continue;
  const ref = (override ?? raw.replace(/\s*GWY.*/i, "").split(";")[0].trim()).replace(/-/g, "");
  if (!ref) continue;
  const p = b.toXY(n.lat, n.lon);
  const key = `${ref}@${p[0]},${p[1]}`;
  if (seenGateway.has(key)) continue;
  seenGateway.add(key);
  const node = b.nodeAt(p, 25);
  gateways.push(node >= 0 ? { r: ref, p, n: node } : { r: ref, p });
}

b.writeData({ runways, ...b.extractAreas(), gateways });
