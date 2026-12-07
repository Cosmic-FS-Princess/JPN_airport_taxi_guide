// Builds src/data/rjoo.json from
//   - data/osm-rjoo.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJOO.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `npm run extract:navdata`)
// Usage: npm run data:rjoo
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const ORIGIN = { lat: 34.785556, lon: 135.438056 }; // RJOO ARP (earth_aptmeta.dat)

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
const cifpPath = new URL("../data/navdata/RJOO.dat", import.meta.url);
if (!existsSync(cifpPath)) throw new Error("data/navdata/RJOO.dat missing - run `npm run extract:navdata:rjoo` first");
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
const osm = JSON.parse(readFileSync(new URL("../data/osm-rjoo.json", import.meta.url), "utf8"))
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

const drawWays: { r: string; k: string; w: number; p: number[] }[] = [];
for (const w of ways) {
  const a = w.tags.aeroway;
  if (a !== "taxiway" && a !== "taxilane") continue;
  const r = refIdx(w.tags.ref);
  const idx = w.nodes.map((id, i) => nodeOf(id, w.geometry[i].lat, w.geometry[i].lon));
  for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1]) edges.push([idx[i - 1], idx[i], r]);
  drawWays.push({
    r: w.tags.ref ?? "",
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
const RWY_PAIRS = [["14L", "32R"], ["14R", "32L"]];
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
  if (pr.d > (onlyRef !== undefined ? 210 : 160)) return null;
  return splitEdgeAt(pr.e, pr.t, pr.q);
};

// Published stands from AIP Japan RJOO AD 2.8 (INS checkpoints): missing from OSM,
// or overriding OSM stands that deviate > 20 m from AD 2.8.
const AIP_STANDS: { ref: string; lat: string; lon: string; entryRef?: string; override?: boolean }[] = [
  { ref: "1B", lat: "N34470694", lon: "E135263960", entryRef: "E1", override: true },
  { ref: "3B", lat: "N34471526", lon: "E135264542" },
  { ref: "4B", lat: "N34471821", lon: "E135264157" },
  { ref: "12", lat: "N34471925", lon: "E135262614", override: true },
  { ref: "16", lat: "N34472468", lon: "E135261937", override: true },
  { ref: "24", lat: "N34473779", lon: "E135261940", entryRef: "S1", override: true },
  { ref: "27", lat: "N34474102", lon: "E135261526", override: true },
  { ref: "45W", lat: "N34473884", lon: "E135260967", override: true },
  { ref: "46", lat: "N34473934", lon: "E135260946", override: true },
  { ref: "51", lat: "N34473612", lon: "E135260204", entryRef: "S2", override: true },
  { ref: "52", lat: "N34473714", lon: "E135260054", entryRef: "S2", override: true },
  { ref: "53", lat: "N34473856", lon: "E135255872", entryRef: "S2", override: true },
  { ref: "70", lat: "N34474397", lon: "E135260301", entryRef: "S3" },
  { ref: "73", lat: "N34474723", lon: "E135260695", entryRef: "S3", override: true },
  { ref: "75", lat: "N34474735", lon: "E135255953", entryRef: "S3" },
  { ref: "77", lat: "N34474530", lon: "E135255701", entryRef: "R5", override: true },
  { ref: "84", lat: "N34474606", lon: "E135255098", entryRef: "A5", override: true },
];

for (const w of ways) {
  if (w.tags.aeroway !== "parking_position" || !w.tags.ref) continue;
  const xy = w.geometry.map((g) => toXY(g.lat, g.lon));
  const sharedI = w.nodes.findIndex((id) => taxiNodeIds.has(id));
  let entry: number | null;
  let line: [number, number][];
  if (sharedI >= 0) {
    entry = osmToIdx.get(w.nodes[sharedI])!;
    // walk away from the shared node towards the far end
    const far = sharedI < w.nodes.length / 2 ? xy.slice(sharedI) : xy.slice(0, sharedI + 1).reverse();
    line = far;
  } else {
    const p0 = projectToEdges(xy[0]).d, p1 = projectToEdges(xy[xy.length - 1]).d;
    const ordered = p0 <= p1 ? xy : [...xy].reverse();
    entry = connect(ordered[0]);
    if (entry === null) continue;
    line = [nodeXY[entry], ...ordered];
  }
  const stop = line[line.length - 1];
  addStand({ ref: w.tags.ref, x: stop[0], y: stop[1], entry: entry!, path: line.flat(), group: "Main", src: "way" }, sharedI >= 0 ? 3 : 2);
}
for (const n of pts) {
  if (n.tags?.aeroway !== "parking_position" || !n.tags.ref) continue;
  if (standsByRef.has(n.tags.ref)) continue;
  const p = toXY(n.lat, n.lon);
  const entry = connect(p);
  if (entry === null) continue;
  addStand({ ref: n.tags.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group: "Main", src: "node" }, 1);
}
for (const aip of AIP_STANDS) {
  if (!aip.override && standsByRef.has(aip.ref)) continue;
  const p = toXY(parseDms(aip.lat), parseDms(aip.lon));
  const entry = connect(p, aip.entryRef ? refIdx(aip.entryRef) : undefined);
  if (entry === null) throw new Error(`AIP stand ${aip.ref} failed to connect to ${aip.entryRef ?? "nearest edge"}`);
  addStand({ ref: aip.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group: "Main", src: "aip" }, aip.override ? 10 : 1);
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
writeFileSync(new URL("../src/data/rjoo.json", import.meta.url), JSON.stringify(out));
const groups = stands.reduce<Record<string, string[]>>((m, s) => ((m[s.group] ??= []).push(s.ref), m), {});
console.log(`nodes ${nodeXY.length}, edges ${edges.length}, stands ${stands.length}`);
for (const [g, l] of Object.entries(groups)) console.log(g, l.join(","));