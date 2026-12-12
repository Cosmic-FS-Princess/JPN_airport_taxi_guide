// Builds src/data/rjbb.json from
//   - data/osm-rjbb.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJBB.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `pnpm extract:navdata:rjbb`)
// Usage: pnpm data:rjbb
import { createAirportBuilder, dist, type AipStand, type XY } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "RJBB",
  origin: { lat: 34.434167, lon: 135.232778 }, // RJBB ARP (earth_aptmeta.dat)
  scriptUrl: import.meta.url,
});

b.addTaxiways();

// Runway A (06R/24L) is on Island 1 (3,500 m); Runway B (06L/24R) is on Island 2 (4,000 m).
const runways = b.buildRunways([["06R", "24L"], ["06L", "24R"]]);

// OSM node tagged ref=13 sits on the VIP stand V1 position; AIP RJBB AD 2.8 has no stand 13.
const SKIP_STAND_NODES = new Set([4961038261]);

// Published stands from AIP Japan RJBB AD 2.8 (INS checkpoints): missing from OSM,
// or overriding clearly misplaced OSM stands.
const AIP_STANDS: AipStand[] = [
  { ref: "1R", lat: "N34261406", lon: "E135145350" },
  { ref: "1L", lat: "N34261530", lon: "E135145442" },
  { ref: "3R", lat: "N34261714", lon: "E135145809", entryRef: "R" },
  { ref: "3L", lat: "N34261835", lon: "E135145900", entryRef: "R" },
  { ref: "V1", lat: "N34261441", lon: "E135150118", entryRef: "R", override: true },
  { ref: "85", lat: "N34262413", lon: "E135135615", entryRef: "T", override: true },
  { ref: "86", lat: "N34262336", lon: "E135135486", entryRef: "T" },
  { ref: "87", lat: "N34262248", lon: "E135135369", entryRef: "T", override: true },
  { ref: "89", lat: "N34262082", lon: "E135135122", entryRef: "T", override: true },
  { ref: "94", lat: "N34261482", lon: "E135134385", entryRef: "T" },
  { ref: "99E", lat: "N34260707", lon: "E135135193", entryRef: "T" },
  { ref: "99R", lat: "N34260669", lon: "E135135177", entryRef: "T", override: true },
  { ref: "121", lat: "N34262556", lon: "E135152069", entryRef: "J1" },
  { ref: "122", lat: "N34262629", lon: "E135151816", entryRef: "J1" },
  { ref: "204R", lat: "N34253625", lon: "E135140066", entryRef: "J4" },
  { ref: "258", lat: "N34260463", lon: "E135132080", entryRef: "Z" },
  { ref: "259", lat: "N34260315", lon: "E135131859", entryRef: "Z" },
  { ref: "260", lat: "N34260189", lon: "E135131617", entryRef: "Z" },
  { ref: "511", lat: "N34251302", lon: "E135133494", entryRef: "L" },
  { ref: "512", lat: "N34251195", lon: "E135133599", entryRef: "L" },
];

// In OSM at RJBB, parking_position ways carry curved lead-in geometry without
// ref tags, while parking_position nodes carry the stand ref and sit directly on
// those ways. Trace each named stand back to the taxiway network.
const taxiNodeIds = new Set(b.osmToIdx.keys());
const ppAdj = new Map<number, number[]>();
const ppXY = new Map<number, XY>();
for (const w of b.ways) {
  if (w.tags?.aeroway !== "parking_position") continue;
  for (let i = 0; i < w.nodes.length; i++) {
    const id = w.nodes[i];
    ppXY.set(id, b.toXY(w.geometry[i].lat, w.geometry[i].lon));
    if (!ppAdj.has(id)) ppAdj.set(id, []);
    if (i > 0) {
      const prevId = w.nodes[i - 1];
      ppAdj.get(id)!.push(prevId);
      ppAdj.get(prevId)!.push(id);
    }
  }
}

function traceLeadIn(nodeId: number): { entry: number; line: XY[] } | null {
  if (!ppAdj.has(nodeId)) return null;
  const best = new Map<number, number>([[nodeId, 0]]);
  const prev = new Map<number, number>();
  const q: { id: number; d: number }[] = [{ id: nodeId, d: 0 }];
  let hit: number | null = null;
  let hitD = Infinity;
  while (q.length) {
    q.sort((a, c) => a.d - c.d);
    const cur = q.shift()!;
    if (cur.d > (best.get(cur.id) ?? Infinity) || cur.d >= hitD) continue;
    if (taxiNodeIds.has(cur.id)) {
      hit = cur.id;
      hitD = cur.d;
      continue;
    }
    if (cur.d > 260) continue;
    const p = ppXY.get(cur.id)!;
    for (const nb of ppAdj.get(cur.id) ?? []) {
      const nd = cur.d + dist(p, ppXY.get(nb)!);
      if (nd < (best.get(nb) ?? Infinity)) {
        best.set(nb, nd);
        prev.set(nb, cur.id);
        q.push({ id: nb, d: nd });
      }
    }
  }
  if (hit === null) return null;
  const line: XY[] = [];
  for (let cur: number | undefined = hit; cur !== undefined; cur = prev.get(cur)) {
    line.push(cur === hit ? b.nodeXY[b.osmToIdx.get(hit)!] : ppXY.get(cur)!);
  }
  return { entry: b.osmToIdx.get(hit)!, line };
}

b.addWayStands();
for (const n of b.pts) {
  if (n.tags?.aeroway !== "parking_position" || !n.tags.ref) continue;
  if (SKIP_STAND_NODES.has(n.id)) continue;
  const p = b.toXY(n.lat, n.lon);
  const traced = traceLeadIn(n.id);
  if (traced) {
    const stop = traced.line[traced.line.length - 1];
    b.addStand({ ref: n.tags.ref, x: stop[0], y: stop[1], entry: traced.entry, path: traced.line.flat(), group: "" }, 3);
    continue;
  }
  const entry = b.connect(p);
  if (entry === null) continue;
  b.addStand({ ref: n.tags.ref, x: p[0], y: p[1], entry, path: [...b.nodeXY[entry], ...p], group: "" }, 1);
}
b.addAipStands(AIP_STANDS);

// Stand area classification:
//   T1: Terminal 1 (1-41, V1) and North apron / GA (121-122, 601-604) on Island 1
//   T2: Terminal 2 (80-99, 99E, 99L, 99R) on Island 2
//   S:  South Cargo, Remote & Maintenance on Island 1 South
//   N:  Island 2 Cargo / FedEx Hub (251-260) on Island 2
for (const s of b.standsByRef.values()) {
  const n = parseInt(s.ref, 10);
  if (s.ref === "V1" || (n >= 1 && n <= 41) || (n >= 121 && n <= 122) || (n >= 601 && n <= 699)) s.group = "T1";
  else if (n >= 80 && n <= 99) s.group = "T2";
  else if (n >= 250 && n <= 299) s.group = "N";
  else s.group = "S";
}

b.writeData({ runways, ...b.extractAreas() });
