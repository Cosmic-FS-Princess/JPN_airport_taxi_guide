// Builds src/data/rjtt.json from
//   - data/osm-rjtt.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJTT.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `npm run extract:navdata`)
// Usage: npm run build:data
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const ORIGIN = { lat: 35.553333, lon: 139.781111 }; // RJTT ARP (earth_aptmeta.dat)

const M_PER_DEG_LAT = 111_132;
const M_PER_DEG_LON = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const toXY = (lat: number, lon: number): [number, number] => [
  +((lon - ORIGIN.lon) * M_PER_DEG_LON).toFixed(1),
  +((lat - ORIGIN.lat) * M_PER_DEG_LAT).toFixed(1),
];

// ---------- CIFP runway thresholds ----------
type Threshold = { ident: string; x: number; y: number; displacedFt: number };
function parseDms(s: string): number {
  // N35325647 / E139454060  -> hemisphere, deg, min, sec(2 decimals)
  const hemi = s[0];
  const body = s.slice(1);
  const degLen = hemi === "N" || hemi === "S" ? 2 : 3;
  const deg = +body.slice(0, degLen);
  const min = +body.slice(degLen, degLen + 2);
  const sec = +body.slice(degLen + 2) / 100;
  const v = deg + min / 60 + sec / 3600;
  return hemi === "S" || hemi === "W" ? -v : v;
}
const thresholds: Threshold[] = [];
const cifpPath = new URL("../data/navdata/RJTT.dat", import.meta.url);
if (!existsSync(cifpPath)) throw new Error("data/navdata/RJTT.dat missing - run `npm run extract:navdata` first");
for (const line of readFileSync(cifpPath, "utf8").split(/\r?\n/)) {
  if (!line.startsWith("RWY:")) continue;
  const [head, pos] = line.slice(4).split(";");
  const ident = head.split(",")[0].trim().replace(/^RW/, "");
  const [lat, lon, disp] = pos.split(",");
  const [x, y] = toXY(parseDms(lat.trim()), parseDms(lon.trim()));
  thresholds.push({ ident, x, y, displacedFt: +disp || 0 });
}
console.log("CIFP thresholds:", thresholds.map((t) => t.ident).join(" "));

// ---------- OSM ----------
type OsmNode = { type: "node"; id: number; lat: number; lon: number; tags?: Record<string, string> };
type OsmWay = {
  type: "way"; id: number; nodes: number[];
  geometry: { lat: number; lon: number }[]; tags: Record<string, string>;
};
const osm = JSON.parse(readFileSync(new URL("../data/osm-rjtt.json", import.meta.url), "utf8"))
  .elements as (OsmNode | OsmWay)[];
const ways = osm.filter((e): e is OsmWay => e.type === "way");
const pts = osm.filter((e): e is OsmNode => e.type === "node");

// Graph
const nodeXY: [number, number][] = [];
const osmToIdx = new Map<number, number>();
const refs: string[] = [""];
const refIdx = (r: string | undefined) => {
  const k = (r ?? "").trim();
  let i = refs.indexOf(k);
  if (i < 0) i = refs.push(k) - 1;
  return i;
};
type Edge = [number, number, number];
const edges: Edge[] = [];
const nodeOf = (osmId: number, lat: number, lon: number) => {
  let i = osmToIdx.get(osmId);
  if (i === undefined) {
    i = nodeXY.push(toXY(lat, lon)) - 1;
    osmToIdx.set(osmId, i);
  }
  return i;
};

// OSM omits ref="C1" on the curved fillet joining C1 to the south end of 16L/34R.
const WAY_REF_OVERRIDES: Record<number, string> = { 500203590: "C1" };

const drawWays: { r: string; k: string; w: number; p: number[] }[] = [];
for (const w of ways) {
  const a = w.tags.aeroway;
  if (a !== "taxiway" && a !== "taxilane") continue;
  const ref = WAY_REF_OVERRIDES[w.id] ?? w.tags.ref;
  const r = refIdx(ref);
  const idx = w.nodes.map((id, i) => nodeOf(id, w.geometry[i].lat, w.geometry[i].lon));
  for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1]) edges.push([idx[i - 1], idx[i], r]);
  drawWays.push({
    r: ref ?? "",
    k: a,
    w: +(w.tags.width ?? 23) || 23,
    p: idx.flatMap((i) => nodeXY[i]),
  });
}

// ---------- geometry helpers ----------
const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------- manual links ----------
// A runway crossing is sometimes drawn as two separate ways with a gap between
// them, which leaves the graph cut in half. Bridge those pairs by coordinate.
const nodeAt = (p: [number, number], tol = 3) => {
  let best = -1;
  let bd = tol;
  nodeXY.forEach((q, i) => {
    const d = dist(p, q);
    if (d <= bd) {
      bd = d;
      best = i;
    }
  });
  return best;
};
const LINKS: { a: [number, number]; b: [number, number]; r?: string }[] = [
  { a: [-312, -620], b: [-301, -621] }, // L9 -> A9 across 16R/34L
  { a: [2316, -2874], b: [2365, -2887], r: "D3" }, // D3 turn-off reaches the runway
  { a: [2362, -2810], b: [2377, -2855], r: "D4" }, // D4 turn-off reaches the runway
];
for (const { a: p, b: q, r } of LINKS) {
  const a = nodeAt(p);
  const b = nodeAt(q);
  const joined = edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (a >= 0 && b >= 0 && a !== b && !joined) edges.push([a, b, refIdx(r)]);
}

function projectToEdges(p: [number, number], onlyRef?: number) {
  let best = { d: Infinity, e: -1, t: 0, q: [0, 0] as [number, number] };
  edges.forEach(([a, b, r], ei) => {
    if (onlyRef !== undefined && r !== onlyRef) return;
    const A = nodeXY[a], B = nodeXY[b];
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L2));
    const q: [number, number] = [A[0] + t * dx, A[1] + t * dy];
    const d = dist(p, q);
    if (d < best.d) best = { d, e: ei, t, q };
  });
  return best;
}
function splitEdgeAt(ei: number, t: number, q: [number, number]): number {
  const [a, b, r] = edges[ei];
  if (t < 0.02 || dist(q, nodeXY[a]) < 2) return a;
  if (t > 0.98 || dist(q, nodeXY[b]) < 2) return b;
  const n = nodeXY.push([+q[0].toFixed(1), +q[1].toFixed(1)]) - 1;
  edges[ei] = [a, n, r];
  edges.push([n, b, r]);
  return n;
}

// ---------- runways ----------
const RWY_PAIRS = [["16R", "34L"], ["16L", "34R"], ["04", "22"], ["05", "23"]];
const runways = RWY_PAIRS.map(([a, b]) => {
  const ta = thresholds.find((t) => t.ident === a)!;
  const tb = thresholds.find((t) => t.ident === b)!;
  // physical ends from OSM runway ways (thresholds may be displaced)
  const osmPts = ways
    .filter((w) => w.tags.aeroway === "runway" && w.tags.ref?.replace("-", "/") === `${a}/${b}`)
    .flatMap((w) => w.geometry.map((g) => toXY(g.lat, g.lon)));
  const ux = tb.x - ta.x, uy = tb.y - ta.y;
  const L = Math.hypot(ux, uy);
  const proj = (p: [number, number]) => ((p[0] - ta.x) * ux + (p[1] - ta.y) * uy) / L;
  const ts = osmPts.map(proj);
  const s0 = Math.min(0, ...ts), s1 = Math.max(L, ...ts);
  const at = (s: number): [number, number] => [+(ta.x + (ux * s) / L).toFixed(1), +(ta.y + (uy * s) / L).toFixed(1)];
  const width = +(ways.find((w) => w.tags.aeroway === "runway" && w.tags.ref === `${a}/${b}`)?.tags.width ?? 60) || 60;
  return {
    id: `${a}/${b}`,
    width,
    p0: at(s0), // physical end on the `a` side
    p1: at(s1),
    thr: { [a]: [ta.x, ta.y], [b]: [tb.x, tb.y] } as Record<string, [number, number]>,
    disp: { [a]: ta.displacedFt, [b]: tb.displacedFt } as Record<string, number>,
  };
});

// ---------- stands ----------
const taxiNodeIds = new Set(osmToIdx.keys());
type Stand = { ref: string; x: number; y: number; entry: number; path: number[]; group: string; src: string };
const standsByRef = new Map<string, Stand & { score: number }>();
const addStand = (s: Stand, score: number) => {
  const prev = standsByRef.get(s.ref);
  if (!prev || prev.score < score) standsByRef.set(s.ref, { ...s, score });
};
const connect = (p: [number, number], onlyRef?: number) => {
  const pr = projectToEdges(p, onlyRef);
  if (pr.d > 160) return null;
  return splitEdgeAt(pr.e, pr.t, pr.q);
};
// Published stands from AIP Japan RJTT AD 2.8 (INS checkpoints) absent from the OSM extract.
const AIP_STANDS: { ref: string; lat: string; lon: string; entryRef: string }[] = [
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
const ppNodeIdsByRef = new Map<string, Set<number>>();
for (const n of pts) {
  if (n.tags?.aeroway === "parking_position" && n.tags.ref) {
    const s = ppNodeIdsByRef.get(n.tags.ref) ?? new Set<number>();
    s.add(n.id);
    ppNodeIdsByRef.set(n.tags.ref, s);
  }
}
const standWaysByRef = new Map<string, OsmWay[]>();
for (const w of ways) {
  if (w.tags.aeroway !== "parking_position" || !w.tags.ref) continue;
  const list = standWaysByRef.get(w.tags.ref) ?? [];
  list.push(w);
  standWaysByRef.set(w.tags.ref, list);
}
for (const [ref, ws] of standWaysByRef) {
  const adj = new Map<number, { to: number; len: number }[]>();
  const xyById = new Map<number, [number, number]>();
  for (const w of ws) {
    const xy = w.geometry.map((g) => toXY(g.lat, g.lon));
    w.nodes.forEach((id, i) => xyById.set(id, xy[i]));
    for (let i = 1; i < w.nodes.length; i++) {
      const a = w.nodes[i - 1], b = w.nodes[i];
      if (a === b) continue;
      const len = dist(xy[i - 1], xy[i]);
      (adj.get(a) ?? (adj.set(a, []), adj.get(a)!)).push({ to: b, len });
      (adj.get(b) ?? (adj.set(b, []), adj.get(b)!)).push({ to: a, len });
    }
  }
  const ppIds = ppNodeIdsByRef.get(ref) ?? new Set<number>();
  const visited = new Set<number>();
  let best: { score: number; entryId: number; ids: number[]; line: [number, number][] } | null = null;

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
      const sorted = [...pool].sort((a, b) => projectToEdges(xyById.get(a)!).d - projectToEdges(xyById.get(b)!).d);
      entries = [sorted[0]];
      stops = deadEnds.filter((id) => id !== sorted[0]);
    }
    const distMap = new Map<number, number>();
    const prevMap = new Map<number, number>();
    const q = [...entries];
    for (const e of entries) distMap.set(e, 0);
    while (q.length) {
      q.sort((a, b) => distMap.get(a)! - distMap.get(b)!);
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
      if (!taxiNodeIds.has(entryId) && projectToEdges(xyById.get(entryId)!).d > 160) continue;
      const stopTaxiDist = projectToEdges(xyById.get(stopId)!).d;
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
    const forkEntry = connect(stem[0]);
    if (forkEntry !== null) {
      entry = forkEntry;
      line = [nodeXY[entry], ...stem];
    } else {
      entry = null;
    }
  } else if (taxiNodeIds.has(best.entryId)) {
    entry = osmToIdx.get(best.entryId)!;
  } else {
    entry = connect(line[0]);
    if (entry !== null) line = [nodeXY[entry], ...line];
  }
  if (entry === null) continue;
  const stop = line[line.length - 1];
  addStand({ ref, x: stop[0], y: stop[1], entry, path: line.flat(), group: "", src: "way" }, best.score);
}
for (const n of pts) {
  if (n.tags?.aeroway !== "parking_position" || !n.tags.ref) continue;
  if (standsByRef.has(n.tags.ref)) continue;
  const p = toXY(n.lat, n.lon);
  const entry = connect(p);
  if (entry === null) continue;
  addStand({ ref: n.tags.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group: "", src: "node" }, 1);
}
for (const aip of AIP_STANDS) {
  if (standsByRef.has(aip.ref)) continue;
  const p = toXY(parseDms(aip.lat), parseDms(aip.lon));
  const entry = connect(p, refIdx(aip.entryRef));
  if (entry === null) throw new Error(`AIP stand ${aip.ref} failed to connect to ${aip.entryRef}`);
  addStand({ ref: aip.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group: "", src: "aip" }, 1);
}

// terminal area classification along the 16R/34L runway axis:
// west of 16R/34L = T3; east of 16R/34L, within 800 m = T1 (1-34, 201-214, 351-366),
// beyond 800 m = T2 (47-84, 301-344, 401-509, 601-811, VN/VS, RU/WA).
const rwA = runways[0];
const rwALen = dist(rwA.p0, rwA.p1);
const crossA = (p: [number, number]) =>
  ((rwA.p1[0] - rwA.p0[0]) * (p[1] - rwA.p0[1]) - (rwA.p1[1] - rwA.p0[1]) * (p[0] - rwA.p0[0])) / rwALen;
for (const s of standsByRef.values()) {
  const dEast = crossA([s.x, s.y]);
  s.group = dEast < 0 ? "T3" : dEast < 800 ? "T1" : "T2";
}

// ---------- areas ----------
const poly = (w: OsmWay) => w.geometry.flatMap((g) => toXY(g.lat, g.lon));
const aprons = ways.filter((w) => w.tags.aeroway === "apron").map(poly);
const terminals = ways
  .filter((w) => w.tags.aeroway === "terminal")
  .map((w) => ({ n: w.tags["name:en"] ?? w.tags.name ?? "", p: poly(w) }));
const holds = pts
  .filter((n) => n.tags?.aeroway === "holding_position")
  .map((n) => ({ r: n.tags?.ref ?? "", p: toXY(n.lat, n.lon) }));

const stands = [...standsByRef.values()]
  .map(({ score: _s, src: _src, ...s }) => s)
  .sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true }));

const out = {
  origin: ORIGIN,
  refs,
  nodes: nodeXY.flat(),
  edges: edges.flat(),
  ways: drawWays,
  runways,
  aprons,
  terminals,
  holds,
  stands,
};
writeFileSync(new URL("../src/data/rjtt.json", import.meta.url), JSON.stringify(out));
const groups = stands.reduce<Record<string, string[]>>((m, s) => ((m[s.group] ??= []).push(s.ref), m), {});
console.log(`nodes ${nodeXY.length}, edges ${edges.length}, stands ${stands.length}`);
for (const [g, l] of Object.entries(groups)) console.log(g, l.join(","));
