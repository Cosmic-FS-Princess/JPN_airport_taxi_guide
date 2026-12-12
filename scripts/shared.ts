// Shared helpers for Node navdata extraction, Overpass OSM fetching, and airport data compilation.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type XY = [number, number];
type Edge = [number, number, number];
type Threshold = { ident: string; x: number; y: number; displacedFt: number };
type OsmNode = { type: "node"; id: number; lat: number; lon: number; tags?: Record<string, string> };
export type OsmWay = {
  type: "way";
  id: number;
  nodes: number[];
  geometry: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};
type OsmRelation = {
  type: "relation";
  id: number;
  members: { type: string; ref: number; role: string; geometry?: { lat: number; lon: number }[] }[];
  tags?: Record<string, string>;
};
type BuiltStand = { ref: string; x: number; y: number; entry: number; path: number[]; group: string };
export type AipStand = { ref: string; lat: string; lon: string; entryRef?: string; override?: boolean };

const DEFAULT_CUSTOM_DATA = fileURLToPath(new URL("../Custom Data", import.meta.url));
const M_PER_DEG_LAT = 111_132;

const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

export const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function parseDms(s: string): number {
  // N35325647 / E139454060 -> hemisphere, deg, min, sec (2 decimals)
  const hemi = s[0];
  const body = s.slice(1);
  const degLen = hemi === "N" || hemi === "S" ? 2 : 3;
  const deg = +body.slice(0, degLen);
  const min = +body.slice(degLen, degLen + 2);
  const sec = +body.slice(degLen + 2) / 100;
  const v = deg + min / 60 + sec / 3600;
  return hemi === "S" || hemi === "W" ? -v : v;
}

function segIntersect(a: XY, b: XY, c: XY, d: XY): XY | null {
  const [x1, y1] = a, [x2, y2] = b, [x3, y3] = c, [x4, y4] = d;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / den;
  if (t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99) {
    return [+(x1 + t * (x2 - x1)).toFixed(1), +(y1 + t * (y2 - y1)).toFixed(1)];
  }
  return null;
}

export function extractNavdata(icao: string, outDir: URL, defaultPath = DEFAULT_CUSTOM_DATA) {
  const customData = process.argv[2] ?? process.env.XPLANE_CUSTOM_DATA ?? defaultPath;
  const cifp = `${customData}/CIFP/${icao}.dat`;
  if (!existsSync(cifp)) {
    console.error(`Not found: ${cifp}\nPass the X-Plane 12 "Custom Data" folder as an argument.`);
    process.exit(1);
  }
  const rwy = readFileSync(cifp, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("RWY:"));
  if (!rwy.length) throw new Error(`no RWY records in ${cifp}`);

  let cycle: Record<string, string> = {};
  try {
    const c = JSON.parse(readFileSync(`${customData}/cycle.json`, "utf8"));
    cycle = { cycle: c.cycle, revision: c.revision, validityPeriod: c.validityPeriod, provider: c.provider };
  } catch {
    /* cycle.json is optional */
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(new URL(`${icao}.dat`, outDir), rwy.join("\n") + "\n");
  writeFileSync(new URL("cycle.json", outDir), JSON.stringify({ airport: icao, ...cycle, records: rwy.length }, null, 2) + "\n");
  console.log(`data/navdata/${icao}.dat: ${rwy.length} runway records (AIRAC ${cycle.cycle ?? "?"})`);
}

export async function fetchOsm(opts: { bbox: string; outFile: URL; timeout?: number; extraQuery?: string }) {
  const timeout = opts.timeout ?? 90;
  const query = `[out:json][timeout:${timeout}];(
way["aeroway"~"taxiway|runway|apron|terminal|taxilane|parking_position|holding_position|stopway|jet_bridge"](${opts.bbox});
way["building"="terminal"](${opts.bbox});
relation["aeroway"~"terminal|apron"](${opts.bbox});
relation["building"="terminal"](${opts.bbox});
node["aeroway"~"parking_position|gate|holding_position"](${opts.bbox});${opts.extraQuery ? `\n${opts.extraQuery}` : ""}
);out geom;`;

  let body = "";
  for (const url of OVERPASS_MIRRORS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "taxi-guide-script" },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout((timeout + 30) * 1000),
      });
      if (!res.ok) { console.warn(`${url} -> HTTP ${res.status}`); continue; }
      const text = await res.text();
      const json = JSON.parse(text);
      if (!json.elements?.length) { console.warn(`${url} -> no elements`); continue; }
      body = text;
      console.log(`${url} -> ${json.elements.length} elements`);
      break;
    } catch (e) {
      console.warn(`${url} -> ${(e as Error).message}`);
    }
  }
  if (!body) throw new Error("all Overpass mirrors failed");
  mkdirSync(new URL("./", opts.outFile), { recursive: true });
  writeFileSync(opts.outFile, body);
  console.log(`saved ${opts.outFile.pathname}`);
}

export function createAirportBuilder(opts: {
  icao: string;
  origin: { lat: number; lon: number };
  scriptUrl: string;
  weldDuplicateXY?: boolean;
}) {
  const icaoUpper = opts.icao.toUpperCase();
  const icaoLower = opts.icao.toLowerCase();
  const mPerDegLon = 111_320 * Math.cos((opts.origin.lat * Math.PI) / 180);
  const toXY = (lat: number, lon: number): XY => [
    +((lon - opts.origin.lon) * mPerDegLon).toFixed(1),
    +((lat - opts.origin.lat) * M_PER_DEG_LAT).toFixed(1),
  ];

  // ---------- CIFP runway thresholds ----------
  const thresholds: Threshold[] = [];
  const cifpPath = new URL(`../data/navdata/${icaoUpper}.dat`, opts.scriptUrl);
  if (!existsSync(cifpPath)) {
    throw new Error(`data/navdata/${icaoUpper}.dat missing - run \`pnpm extract:navdata:${icaoLower}\` first`);
  }
  for (const line of readFileSync(cifpPath, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("RWY:")) continue;
    const [head, pos] = line.slice(4).split(";");
    const ident = head.split(",")[0].trim().replace(/^RW/, "");
    const [lat, lon, disp] = pos.split(",");
    const [x, y] = toXY(parseDms(lat.trim()), parseDms(lon.trim()));
    thresholds.push({ ident, x, y, displacedFt: +disp || 0 });
  }
  console.log("CIFP thresholds:", thresholds.map((t) => t.ident).join(" "));

  // ---------- OSM elements ----------
  const osm = JSON.parse(readFileSync(new URL(`../data/osm-${icaoLower}.json`, opts.scriptUrl), "utf8"))
    .elements as (OsmNode | OsmWay | OsmRelation)[];
  const ways = osm.filter((e): e is OsmWay => e.type === "way");
  const pts = osm.filter((e): e is OsmNode => e.type === "node");
  const rels = osm.filter((e): e is OsmRelation => e.type === "relation");

  // ---------- graph ----------
  const nodeXY: XY[] = [];
  const osmToIdx = new Map<number, number>();
  const xyToIdx = new Map<string, number>();
  const refs: string[] = [""];
  const edges: Edge[] = [];
  const drawWays: { r: string; k: string; w: number; p: number[] }[] = [];

  const refIdx = (r: string | undefined) => {
    const k = (r ?? "").trim();
    let i = refs.indexOf(k);
    if (i < 0) i = refs.push(k) - 1;
    return i;
  };

  const nodeOf = (osmId: number, lat: number, lon: number) => {
    let i = osmToIdx.get(osmId);
    if (i === undefined) {
      const p = toXY(lat, lon);
      if (opts.weldDuplicateXY) {
        const key = `${p[0]},${p[1]}`;
        i = xyToIdx.get(key);
        if (i === undefined) {
          i = nodeXY.push(p) - 1;
          xyToIdx.set(key, i);
        }
      } else {
        i = nodeXY.push(p) - 1;
      }
      osmToIdx.set(osmId, i);
    }
    return i;
  };

  function addTaxiways(cfg?: { filter?: (w: OsmWay) => boolean; refOverrides?: Record<number, string> }) {
    for (const w of ways) {
      const a = w.tags?.aeroway;
      if (a !== "taxiway" && a !== "taxilane") continue;
      if (cfg?.filter && !cfg.filter(w)) continue;
      const refStr = cfg?.refOverrides?.[w.id] ?? w.tags?.ref ?? "";
      const r = refIdx(refStr);
      const idx = w.nodes.map((id, i) => nodeOf(id, w.geometry[i].lat, w.geometry[i].lon));
      for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1]) edges.push([idx[i - 1], idx[i], r]);
      drawWays.push({
        r: refStr,
        k: a,
        w: +(w.tags?.width ?? 23) || 23,
        p: idx.flatMap((i) => nodeXY[i]),
      });
    }
  }

  function planarizeCrossings() {
    for (let pass = 0; pass < 50; pass++) {
      let splitAny = false;
      for (let i = 0; i < edges.length && !splitAny; i++) {
        const [a1, b1, r1] = edges[i];
        for (let j = i + 1; j < edges.length; j++) {
          const [a2, b2, r2] = edges[j];
          if (a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2) continue;
          const p = segIntersect(nodeXY[a1], nodeXY[b1], nodeXY[a2], nodeXY[b2]);
          if (!p) continue;
          let m = nodeXY.findIndex((q) => dist(p, q) < 1.5);
          if (m < 0) m = nodeXY.push(p) - 1;
          edges[i] = [a1, m, r1];
          edges.push([m, b1, r1]);
          edges[j] = [a2, m, r2];
          edges.push([m, b2, r2]);
          splitAny = true;
          break;
        }
      }
      if (!splitAny) break;
    }
  }

  const nodeAt = (p: XY, tol = 3) => {
    let best = -1;
    let bd = tol;
    nodeXY.forEach((q, i) => {
      const d = dist(p, q);
      if (d <= bd) { bd = d; best = i; }
    });
    return best;
  };

  function applyManualLinks(links: { a: XY; b: XY; r?: string }[], tol = 3) {
    for (const { a: p, b: q, r } of links) {
      const a = nodeAt(p, tol);
      const b = nodeAt(q, tol);
      const joined = edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      if (a >= 0 && b >= 0 && a !== b && !joined) edges.push([a, b, refIdx(r)]);
    }
  }

  function projectToEdges(p: XY, onlyRef?: number) {
    let best = { d: Infinity, e: -1, t: 0, q: [0, 0] as XY };
    edges.forEach(([a, b, r], ei) => {
      if (onlyRef !== undefined && r !== onlyRef) return;
      const A = nodeXY[a], B = nodeXY[b];
      const dx = B[0] - A[0], dy = B[1] - A[1];
      const L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L2));
      const q: XY = [A[0] + t * dx, A[1] + t * dy];
      const d = dist(p, q);
      if (d < best.d) best = { d, e: ei, t, q };
    });
    return best;
  }

  function splitEdgeAt(ei: number, t: number, q: XY): number {
    const [a, b, r] = edges[ei];
    if (t < 0.02 || dist(q, nodeXY[a]) < 2) return a;
    if (t > 0.98 || dist(q, nodeXY[b]) < 2) return b;
    const n = nodeXY.push([+q[0].toFixed(1), +q[1].toFixed(1)]) - 1;
    edges[ei] = [a, n, r];
    edges.push([n, b, r]);
    return n;
  }

  function connect(p: XY, onlyRef?: number) {
    const pr = projectToEdges(p, onlyRef);
    if (pr.d > (onlyRef !== undefined ? 210 : 160)) return null;
    return splitEdgeAt(pr.e, pr.t, pr.q);
  }

  // ---------- runways ----------
  function buildRunways(pairs: [string, string][], defaultWidth = 60) {
    return pairs.map(([a, b]) => {
      const ta = thresholds.find((t) => t.ident === a);
      const tb = thresholds.find((t) => t.ident === b);
      if (!ta || !tb) throw new Error(`missing CIFP threshold for runway ${a}/${b}`);
      const osmPts = ways
        .filter((w) => w.tags?.aeroway === "runway" && w.tags.ref?.replace("-", "/") === `${a}/${b}`)
        .flatMap((w) => w.geometry.map((g) => toXY(g.lat, g.lon)));
      const ux = tb.x - ta.x, uy = tb.y - ta.y;
      const L = Math.hypot(ux, uy);
      const proj = (p: XY) => ((p[0] - ta.x) * ux + (p[1] - ta.y) * uy) / L;
      const ts = osmPts.map(proj);
      const s0 = Math.min(0, ...ts), s1 = Math.max(L, ...ts);
      const at = (s: number): XY => [+(ta.x + (ux * s) / L).toFixed(1), +(ta.y + (uy * s) / L).toFixed(1)];
      const width =
        +(ways.find((w) => w.tags?.aeroway === "runway" && w.tags.ref === `${a}/${b}` && w.tags.width)?.tags?.width ?? defaultWidth) ||
        defaultWidth;
      return {
        id: `${a}/${b}`,
        width,
        p0: at(s0),
        p1: at(s1),
        thr: { [a]: [ta.x, ta.y], [b]: [tb.x, tb.y] } as Record<string, XY>,
        disp: { [a]: ta.displacedFt, [b]: tb.displacedFt } as Record<string, number>,
      };
    });
  }

  function snapRunwayCenterlines(runways: ReturnType<typeof buildRunways>) {
    for (const rw of runways) {
      const [a, b] = rw.id.split("/");
      const ta = rw.thr[a], tb = rw.thr[b];
      const ux = tb[0] - ta[0], uy = tb[1] - ta[1], L = Math.hypot(ux, uy);
      const pA: XY = [rw.p0[0] - (ux / L) * 50, rw.p0[1] - (uy / L) * 50];
      const pB: XY = [rw.p1[0] + (ux / L) * 50, rw.p1[1] + (uy / L) * 50];
      const deg = new Array<number>(nodeXY.length).fill(0);
      for (const [x, y] of edges) { deg[x]++; deg[y]++; }
      const count = edges.length;
      for (let i = 0; i < count; i++) {
        const [n0, n1, r] = edges[i];
        const p = segIntersect(nodeXY[n0], nodeXY[n1], pA, pB);
        if (!p || dist(p, nodeXY[n0]) < 2 || dist(p, nodeXY[n1]) < 2) continue;
        if (deg[n0] === 1 && dist(p, nodeXY[n0]) < 25) { nodeXY[n0] = p; continue; }
        if (deg[n1] === 1 && dist(p, nodeXY[n1]) < 25) { nodeXY[n1] = p; continue; }
        const m = nodeXY.push(p) - 1;
        edges[i] = [n0, m, r];
        edges.push([m, n1, r]);
      }
    }
  }

  // ---------- stands ----------
  const standsByRef = new Map<string, BuiltStand & { score: number }>();
  const addStand = (s: BuiltStand, score: number) => {
    const prev = standsByRef.get(s.ref);
    if (!prev || prev.score < score) standsByRef.set(s.ref, { ...s, score });
  };

  function addWayStands(cfg?: {
    group?: string;
    scores?: [number, number];
    trimRef?: boolean;
    filter?: (xy: XY[]) => boolean;
  }) {
    const taxiNodeIds = new Set(osmToIdx.keys());
    const [sharedScore, projectedScore] = cfg?.scores ?? [3, 2];
    const group = cfg?.group ?? "";
    for (const w of ways) {
      if (w.tags?.aeroway !== "parking_position" || !w.tags.ref) continue;
      const xy = w.geometry.map((g) => toXY(g.lat, g.lon));
      if (cfg?.filter && !cfg.filter(xy)) continue;
      const sharedI = w.nodes.findIndex((id) => taxiNodeIds.has(id));
      let entry: number | null;
      let line: XY[];
      if (sharedI >= 0) {
        const idx = osmToIdx.get(w.nodes[sharedI]);
        if (idx === undefined) continue;
        entry = idx;
        line = sharedI < w.nodes.length / 2 ? xy.slice(sharedI) : xy.slice(0, sharedI + 1).reverse();
      } else {
        const p0 = projectToEdges(xy[0]).d, p1 = projectToEdges(xy[xy.length - 1]).d;
        const ordered = p0 <= p1 ? xy : [...xy].reverse();
        entry = connect(ordered[0]);
        if (entry === null) continue;
        line = [nodeXY[entry], ...ordered];
      }
      const stop = line[line.length - 1];
      const ref = cfg?.trimRef ? w.tags.ref.trim() : w.tags.ref;
      addStand({ ref, x: stop[0], y: stop[1], entry, path: line.flat(), group }, sharedI >= 0 ? sharedScore : projectedScore);
    }
  }

  function addNodeStands(cfg?: {
    group?: string;
    score?: number;
    skipIds?: Set<number>;
    entryRefs?: Record<string, string>;
  }) {
    const group = cfg?.group ?? "";
    const score = cfg?.score ?? 1;
    for (const n of pts) {
      if (n.tags?.aeroway !== "parking_position" || !n.tags.ref) continue;
      if (cfg?.skipIds?.has(n.id)) continue;
      if (standsByRef.has(n.tags.ref)) continue;
      const p = toXY(n.lat, n.lon);
      const want = cfg?.entryRefs?.[n.tags.ref];
      const entry = connect(p, want ? refIdx(want) : undefined);
      if (entry === null) continue;
      addStand({ ref: n.tags.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group }, score);
    }
  }

  function addAipStands(aipStands: AipStand[], cfg?: { group?: string }) {
    const group = cfg?.group ?? "";
    for (const aip of aipStands) {
      if (!aip.override && standsByRef.has(aip.ref)) continue;
      const p = toXY(parseDms(aip.lat), parseDms(aip.lon));
      const entry = connect(p, aip.entryRef ? refIdx(aip.entryRef) : undefined);
      if (entry === null) throw new Error(`AIP stand ${aip.ref} failed to connect to ${aip.entryRef ?? "nearest edge"}`);
      addStand({ ref: aip.ref, x: p[0], y: p[1], entry, path: [...nodeXY[entry], ...p], group }, aip.override ? 10 : 1);
    }
  }

  // ---------- areas ----------
  function stitchOuterRings(rel: OsmRelation): number[][] {
    const segs: XY[][] = [];
    for (const m of rel.members) {
      if ((m.role === "outer" || m.role === "") && m.geometry && m.geometry.length >= 2) {
        segs.push(m.geometry.map((g) => toXY(g.lat, g.lon)));
      }
    }
    const rings: number[][] = [];
    const used = new Array<boolean>(segs.length).fill(false);
    const same = (a: XY, b: XY) => dist(a, b) < 1.5;
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const ring = [...segs[i]];
      let progressed = true;
      while (progressed && !same(ring[0], ring[ring.length - 1])) {
        progressed = false;
        const tail = ring[ring.length - 1];
        for (let j = 0; j < segs.length; j++) {
          if (used[j]) continue;
          if (same(tail, segs[j][0])) {
            ring.push(...segs[j].slice(1));
            used[j] = true;
            progressed = true;
            break;
          }
          if (same(tail, segs[j][segs[j].length - 1])) {
            ring.push(...[...segs[j]].reverse().slice(1));
            used[j] = true;
            progressed = true;
            break;
          }
        }
      }
      if (ring.length >= 3) rings.push(ring.flat());
    }
    return rings;
  }

  function extractAreas(cfg?: {
    wayFilter?: (w: OsmWay) => boolean;
    includeBuildingTerminal?: boolean;
    includeRelationTerminals?: boolean;
    holdFilter?: (h: { r: string; p: XY }) => boolean;
  }) {
    const poly = (w: OsmWay) => w.geometry.flatMap((g) => toXY(g.lat, g.lon));
    const keepWay = (w: OsmWay) => !cfg?.wayFilter || cfg.wayFilter(w);
    const isTerminal = (tags?: Record<string, string>) =>
      tags?.aeroway === "terminal" || (!!cfg?.includeBuildingTerminal && tags?.building === "terminal");

    const aprons = ways.filter((w) => w.tags?.aeroway === "apron" && keepWay(w)).map(poly);
    const terminals: { n: string; p: number[] }[] = [
      ...ways
        .filter((w) => isTerminal(w.tags) && keepWay(w))
        .map((w) => ({ n: w.tags?.["name:en"] ?? w.tags?.name ?? "", p: poly(w) })),
      ...(cfg?.includeRelationTerminals
        ? rels
            .filter((r) => isTerminal(r.tags))
            .flatMap((r) => stitchOuterRings(r).map((p) => ({ n: r.tags?.["name:en"] ?? r.tags?.name ?? "", p })))
        : []),
    ];
    let holds = pts
      .filter((n) => n.tags?.aeroway === "holding_position")
      .map((n) => ({ r: n.tags?.ref ?? "", p: toXY(n.lat, n.lon) }));
    if (cfg?.holdFilter) holds = holds.filter(cfg.holdFilter);
    return { aprons, terminals, holds };
  }

  function writeData(payload: {
    runways: ReturnType<typeof buildRunways>;
    aprons: number[][];
    terminals: { n: string; p: number[] }[];
    holds: { r: string; p: XY }[];
    gateways?: { r: string; p: XY; n?: number }[];
  }) {
    const stands = [...standsByRef.values()]
      .map(({ score: _s, ...s }) => s)
      .sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true }));

    const out = {
      origin: opts.origin,
      refs,
      nodes: nodeXY.flat(),
      edges: edges.flat(),
      ways: drawWays,
      runways: payload.runways,
      aprons: payload.aprons,
      terminals: payload.terminals,
      holds: payload.holds,
      ...(payload.gateways ? { gateways: payload.gateways } : {}),
      stands,
    };
    const outDir = new URL("../src/data/", opts.scriptUrl);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(new URL(`${icaoLower}.json`, outDir), JSON.stringify(out));
    const groups = stands.reduce<Record<string, string[]>>((m, s) => ((m[s.group] ??= []).push(s.ref), m), {});
    const extra = payload.gateways ? `, gateways ${payload.gateways.length}` : "";
    console.log(`nodes ${nodeXY.length}, edges ${edges.length}, terminals ${payload.terminals.length}, stands ${stands.length}${extra}`);
    for (const [g, l] of Object.entries(groups)) console.log(g, `(${l.length})`, l.slice(0, 30).join(","));
  }

  return {
    toXY,
    ways,
    pts,
    nodeXY,
    osmToIdx,
    refs,
    edges,
    standsByRef,
    addTaxiways,
    planarizeCrossings,
    nodeAt,
    applyManualLinks,
    projectToEdges,
    connect,
    buildRunways,
    snapRunwayCenterlines,
    addStand,
    addWayStands,
    addNodeStands,
    addAipStands,
    extractAreas,
    writeData,
  };
}
