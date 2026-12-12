// Builds src/data/rjtt.json from
//   - data/osm-rjtt.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJTT.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `pnpm extract:navdata:rjtt`)
// Usage: pnpm data:rjtt
import { createAirportBuilder, dist, type AipStand, type OsmWay, type XY } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "RJTT",
  origin: { lat: 35.553333, lon: 139.781111 }, // RJTT ARP (earth_aptmeta.dat)
  scriptUrl: import.meta.url,
});

// OSM omits ref="C1" on the curved fillet joining C1 to the south end of 16L/34R.
b.addTaxiways({ refOverrides: { 500203590: "C1" } });

// Bridge OSM runway-crossing gaps by coordinate.
b.applyManualLinks([
  { a: [-312, -620], b: [-301, -621] }, // L9 -> A9 across 16R/34L
  { a: [2316, -2874], b: [2365, -2887], r: "D3" }, // D3 turn-off reaches the runway
  { a: [2362, -2810], b: [2377, -2855], r: "D4" }, // D4 turn-off reaches the runway
]);

const runways = b.buildRunways([["16R", "34L"], ["16L", "34R"], ["04", "22"], ["05", "23"]]);

// Published stands from AIP Japan RJTT AD 2.8 (INS checkpoints) absent from the OSM extract.
const AIP_STANDS: AipStand[] = [
  { ref: "23", lat: "N35330819", lon: "E139465309", entryRef: "M1" },
  { ref: "50R", lat: "N35332540", lon: "E139470693", entryRef: "R" },
  { ref: "50L", lat: "N35332493", lon: "E139470828", entryRef: "R" },
  { ref: "51R", lat: "N35332313", lon: "E139470854", entryRef: "R" },
  { ref: "51L", lat: "N35332265", lon: "E139470989", entryRef: "R" },
  { ref: "354", lat: "N35340068", lon: "E139461966", entryRef: "Q1" },
  { ref: "811", lat: "N35321987", lon: "E139480165", entryRef: "E" },
  { ref: "941", lat: "N35332761", lon: "E139453426", entryRef: "N5" },
  { ref: "942", lat: "N35332954", lon: "E139453262", entryRef: "N5" },
  { ref: "943", lat: "N35333148", lon: "E139453099", entryRef: "N5" },
  { ref: "944", lat: "N35333341", lon: "E139452935", entryRef: "N5" },
  { ref: "945", lat: "N35333552", lon: "E139452792", entryRef: "N5" },
];

// Group parking_position ways by ref so Y-shaped / multi-segment lead-ins stitch from taxiway to stop bar.
const taxiNodeIds = new Set(b.osmToIdx.keys());
const ppNodeIdsByRef = new Map<string, Set<number>>();
for (const n of b.pts) {
  if (n.tags?.aeroway === "parking_position" && n.tags.ref) {
    const s = ppNodeIdsByRef.get(n.tags.ref) ?? new Set<number>();
    s.add(n.id);
    ppNodeIdsByRef.set(n.tags.ref, s);
  }
}
const standWaysByRef = new Map<string, OsmWay[]>();
for (const w of b.ways) {
  if (w.tags?.aeroway !== "parking_position" || !w.tags.ref) continue;
  const list = standWaysByRef.get(w.tags.ref) ?? [];
  list.push(w);
  standWaysByRef.set(w.tags.ref, list);
}
for (const [ref, ws] of standWaysByRef) {
  const adj = new Map<number, { to: number; len: number }[]>();
  const xyById = new Map<number, XY>();
  for (const w of ws) {
    const xy = w.geometry.map((g) => b.toXY(g.lat, g.lon));
    w.nodes.forEach((id, i) => xyById.set(id, xy[i]));
    for (let i = 1; i < w.nodes.length; i++) {
      const u = w.nodes[i - 1], v = w.nodes[i];
      if (u === v) continue;
      const len = dist(xy[i - 1], xy[i]);
      (adj.get(u) ?? (adj.set(u, []), adj.get(u)!)).push({ to: v, len });
      (adj.get(v) ?? (adj.set(v, []), adj.get(v)!)).push({ to: u, len });
    }
  }
  const ppIds = ppNodeIdsByRef.get(ref) ?? new Set<number>();
  const visited = new Set<number>();
  let best: { score: number; entryId: number; ids: number[]; line: XY[] } | null = null;

  for (const startId of adj.keys()) {
    if (visited.has(startId)) continue;
    const comp: number[] = [];
    const stack = [startId];
    visited.add(startId);
    while (stack.length) {
      const u = stack.pop()!;
      comp.push(u);
      for (const e of adj.get(u)!) {
        if (!visited.has(e.to)) { visited.add(e.to); stack.push(e.to); }
      }
    }
    const taxiEntries = comp.filter((id) => taxiNodeIds.has(id));
    const deadEnds = comp.filter((id) => adj.get(id)!.length === 1 && !taxiNodeIds.has(id));
    let entries = taxiEntries;
    let stops = deadEnds;
    if (!entries.length) {
      const nonPp = comp.filter((id) => !ppIds.has(id));
      const pool = nonPp.length ? nonPp : comp;
      const sorted = [...pool].sort((a, c) => b.projectToEdges(xyById.get(a)!).d - b.projectToEdges(xyById.get(c)!).d);
      entries = [sorted[0]];
      stops = deadEnds.filter((id) => id !== sorted[0]);
    }
    const distMap = new Map<number, number>();
    const prevMap = new Map<number, number>();
    const q = [...entries];
    for (const e of entries) distMap.set(e, 0);
    while (q.length) {
      q.sort((a, c) => distMap.get(a)! - distMap.get(c)!);
      const u = q.shift()!;
      const du = distMap.get(u)!;
      for (const e of adj.get(u)!) {
        const nd = du + e.len;
        if (nd < (distMap.get(e.to) ?? Infinity)) {
          distMap.set(e.to, nd);
          prevMap.set(e.to, u);
          q.push(e.to);
        }
      }
    }
    for (const stopId of stops) {
      if (!distMap.has(stopId)) continue;
      const ids: number[] = [];
      for (let cur: number | undefined = stopId; cur !== undefined; cur = prevMap.get(cur)) ids.push(cur);
      ids.reverse();
      const entryId = ids[0];
      if (!taxiNodeIds.has(entryId) && b.projectToEdges(xyById.get(entryId)!).d > 160) continue;
      const stopTaxiDist = b.projectToEdges(xyById.get(stopId)!).d;
      // Prefer taxiway-connected components, tagged parking_position stops, then deeper stops (20 m bucket preserves OSM order on ties).
      const score = (taxiEntries.length ? 10_000 : 0) + (ppIds.has(stopId) ? 1000 : 0) + Math.floor(stopTaxiDist / 20);
      if (!best || score > best.score) best = { score, entryId, ids, line: ids.map((id) => xyById.get(id)!) };
    }
  }
  if (!best) continue;
  let entry: number | null;
  let line = best.line;
  // Twin-fillet Y-forks (e.g. 54-68, 81-84) bias routing to one side if a single curved fillet is kept;
  // attach the straight stem perpendicularly to the taxiway instead.
  let forkIdx = -1;
  for (let i = 1; i < best.ids.length - 1; i++) {
    if ((adj.get(best.ids[i])?.length ?? 0) >= 3) forkIdx = i;
  }
  if (forkIdx >= 0) {
    const stem = line.slice(forkIdx);
    const forkEntry = b.connect(stem[0]);
    if (forkEntry !== null) {
      entry = forkEntry;
      line = [b.nodeXY[entry], ...stem];
    } else {
      entry = null;
    }
  } else if (taxiNodeIds.has(best.entryId)) {
    entry = b.osmToIdx.get(best.entryId)!;
  } else {
    entry = b.connect(line[0]);
    if (entry !== null) line = [b.nodeXY[entry], ...line];
  }
  if (entry === null) continue;
  const stop = line[line.length - 1];
  b.addStand({ ref, x: stop[0], y: stop[1], entry, path: line.flat(), group: "" }, best.score);
}
b.addNodeStands();
b.addAipStands(AIP_STANDS);

// Terminal area classification along the 16R/34L runway axis:
// west of 16R/34L = T3; east within 800 m = T1; beyond 800 m = T2.
const rwA = runways[0];
const rwALen = dist(rwA.p0, rwA.p1);
const crossA = (p: XY) =>
  ((rwA.p1[0] - rwA.p0[0]) * (p[1] - rwA.p0[1]) - (rwA.p1[1] - rwA.p0[1]) * (p[0] - rwA.p0[0])) / rwALen;
for (const s of b.standsByRef.values()) {
  const dEast = crossA([s.x, s.y]);
  s.group = dEast < 0 ? "T3" : dEast < 800 ? "T1" : "T2";
}

b.writeData({ runways, ...b.extractAreas() });
