// SPDX-License-Identifier: GPL-3.0-or-later
// Client-side VATSIM v3 position tracker (no backend): polls the public
// CORS-enabled data feed every 15 seconds and keeps only the target CID.
import { dist, type Airport, type XY } from "./airport.ts";

export const VATSIM_DATA_URL = "https://data.vatsim.net/v3/vatsim-data.json";
export const VATSIM_POLL_MS = 15_000;
/** Show aircraft marker on the local airport map when within 25 km of the ARP. */
export const VATSIM_NEAR_AIRPORT_M = 25_000;
export const VATSIM_MAX_TRACK_POINTS = 1500;
const TRACK_MIN_STEP_M = 4;
const TRACK_MAX_JUMP_M = 5_000;
const SNAP_MAX_DIST_M = 35;
const SNAP_HEADING_MIN_KT = 3;
const SNAP_HEADING_PENALTY_M = 8;
const SNAP_RUNWAY_ONLY_KT = 80;
const SNAP_MAX_ROUTE_M = 2_500;

export interface VatsimPilot {
  cid: number;
  callsign: string;
  latitude: number;
  longitude: number;
  heading: number;
  groundspeed: number;
  altitude: number;
  aircraft: string;
  lastUpdated: string;
}

export interface VatsimSnapshot {
  pilot: VatsimPilot | null;
  updatedAt: string | null;
}

export type VatsimState =
  | { status: "idle" }
  | { status: "loading"; cid: number }
  | { status: "online"; cid: number; pilot: VatsimPilot; updatedAt: string | null; fetchedAt: number }
  | { status: "offline"; cid: number; updatedAt: string | null; fetchedAt: number }
  | { status: "error"; cid: number; pilot: VatsimPilot | null; fetchedAt: number | null };

export interface GraphSnap {
  point: XY;
  a: number;
  b: number;
  dist: number;
}

export interface VatsimTrack {
  points: XY[];
  lastRaw: XY;
  lastSnap: GraphSnap | null;
}

/**
 * Snap a local airport position onto the nearest taxiway/runway graph segment
 * within `maxDist` metres, preferring edges aligned with aircraft heading.
 */
export function snapToTaxiway(
  ap: Pick<Airport, "xy" | "data" | "runwayNode">,
  pos: XY,
  headingDeg?: number,
  groundspeedKt = 0,
  maxDist = SNAP_MAX_DIST_M,
): GraphSnap | null {
  const edges = ap.data.edges;
  const xy = ap.xy;
  const runwayOnly = groundspeedKt > SNAP_RUNWAY_ONLY_KT;
  const useHeading =
    groundspeedKt >= SNAP_HEADING_MIN_KT && headingDeg !== undefined && Number.isFinite(headingDeg);
  const hRad = useHeading ? (headingDeg * Math.PI) / 180 : 0;
  const hx = Math.sin(hRad);
  const hy = Math.cos(hRad);

  let best: GraphSnap | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < edges.length; i += 3) {
    const a = edges[i];
    const b = edges[i + 1];
    if (runwayOnly && !(ap.runwayNode.has(a) && ap.runwayNode.has(b))) continue;
    const pa = xy[a];
    const pb = xy[b];
    if (
      pos[0] < Math.min(pa[0], pb[0]) - maxDist ||
      pos[0] > Math.max(pa[0], pb[0]) + maxDist ||
      pos[1] < Math.min(pa[1], pb[1]) - maxDist ||
      pos[1] > Math.max(pa[1], pb[1]) + maxDist
    ) {
      continue;
    }
    const dx = pb[0] - pa[0];
    const dy = pb[1] - pa[1];
    const len2 = dx * dx + dy * dy;
    const t =
      len2 > 1e-9 ? Math.max(0, Math.min(1, ((pos[0] - pa[0]) * dx + (pos[1] - pa[1]) * dy) / len2)) : 0;
    const px = pa[0] + dx * t;
    const py = pa[1] + dy * t;
    const d = Math.hypot(pos[0] - px, pos[1] - py);
    if (d > maxDist) continue;

    let score = d;
    if (useHeading && len2 > 1e-6) {
      const cos = Math.min(1, Math.abs(dx * hx + dy * hy) / Math.sqrt(len2));
      score += (1 - cos) * SNAP_HEADING_PENALTY_M;
    }
    if (score < bestScore) {
      bestScore = score;
      best = { point: [px, py], a, b, dist: d };
    }
  }
  return best;
}

/** Find a short taxiway centerline path between two snapped points on the graph. */
function connectGraphSnaps(
  ap: Pick<Airport, "xy" | "adj">,
  prev: GraphSnap,
  next: GraphSnap,
): XY[] {
  if ((prev.a === next.a && prev.b === next.b) || (prev.a === next.b && prev.b === next.a)) {
    return [next.point];
  }
  const straight = dist(prev.point, next.point);
  if (straight < 1) return [];
  const maxLen = Math.min(SNAP_MAX_ROUTE_M, Math.max(straight * 2.5, straight + 250));

  const costs: number[] = [];
  const nodes: number[] = [];
  const push = (c: number, n: number) => {
    let i = costs.length;
    costs.push(c);
    nodes.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (costs[p] <= c) break;
      costs[i] = costs[p];
      nodes[i] = nodes[p];
      i = p;
    }
    costs[i] = c;
    nodes[i] = n;
  };
  const pop = (): [number, number] | null => {
    if (!costs.length) return null;
    const out: [number, number] = [costs[0], nodes[0]];
    const lc = costs.pop() as number;
    const ln = nodes.pop() as number;
    if (costs.length) {
      const len = costs.length;
      let i = 0;
      for (;;) {
        let m = 2 * i + 1;
        if (m >= len) break;
        if (m + 1 < len && costs[m + 1] < costs[m]) m++;
        if (costs[m] >= lc) break;
        costs[i] = costs[m];
        nodes[i] = nodes[m];
        i = m;
      }
      costs[i] = lc;
      nodes[i] = ln;
    }
    return out;
  };

  const best = new Map<number, number>();
  const parent = new Map<number, number>();
  for (const s of [prev.a, prev.b]) {
    const c = dist(prev.point, ap.xy[s]);
    if (c < maxLen && c < (best.get(s) ?? Infinity)) {
      best.set(s, c);
      push(c, s);
    }
  }

  let bestTotal = maxLen;
  let bestEnd = -1;
  const endCostA = dist(ap.xy[next.a], next.point);
  const endCostB = dist(ap.xy[next.b], next.point);

  for (;;) {
    const item = pop();
    if (!item) break;
    const [c, u] = item;
    if (c >= bestTotal) break;
    if (c > (best.get(u) ?? Infinity)) continue;
    if (u === next.a && c + endCostA < bestTotal) {
      bestTotal = c + endCostA;
      bestEnd = u;
    }
    if (u === next.b && c + endCostB < bestTotal) {
      bestTotal = c + endCostB;
      bestEnd = u;
    }
    for (const e of ap.adj[u]) {
      const nc = c + e.len;
      if (nc < bestTotal && nc < (best.get(e.to) ?? Infinity)) {
        best.set(e.to, nc);
        parent.set(e.to, u);
        push(nc, e.to);
      }
    }
  }

  if (bestEnd < 0) return [next.point];
  const chain: number[] = [];
  for (let cur: number | undefined = bestEnd; cur !== undefined; cur = parent.get(cur)) {
    chain.push(cur);
  }
  chain.reverse();

  const out: XY[] = [];
  let last = prev.point;
  for (const n of chain) {
    const p = ap.xy[n];
    if (dist(last, p) > 0.5) {
      out.push(p);
      last = p;
    }
  }
  if (dist(last, next.point) > 0.5) out.push(next.point);
  return out.length ? out : [next.point];
}

/**
 * Update a live aircraft track by snapping positions onto the airport taxiway
 * graph and routing between consecutive snapped points along taxiway centerlines.
 */
export function appendSnappedTrack(
  ap: Pick<Airport, "xy" | "adj" | "data" | "runwayNode">,
  track: VatsimTrack | null,
  rawPos: XY,
  headingDeg?: number,
  groundspeedKt = 0,
  maxPoints = VATSIM_MAX_TRACK_POINTS,
): VatsimTrack {
  const snap = snapToTaxiway(ap, rawPos, headingDeg, groundspeedKt);
  const pt = snap ? snap.point : rawPos;
  if (!track || !track.points.length) {
    return { points: [pt], lastRaw: rawPos, lastSnap: snap };
  }
  const rawDist = dist(track.lastRaw, rawPos);
  if (rawDist < TRACK_MIN_STEP_M) return track;
  if (rawDist > TRACK_MAX_JUMP_M) {
    return { points: [pt], lastRaw: rawPos, lastSnap: snap };
  }

  const seg = track.lastSnap && snap ? connectGraphSnaps(ap, track.lastSnap, snap) : [pt];
  if (!seg.length) return { points: track.points, lastRaw: rawPos, lastSnap: snap };

  const points = track.points.concat(seg);
  const trimmed = points.length > maxPoints ? points.slice(points.length - maxPoints) : points;
  return { points: trimmed, lastRaw: rawPos, lastSnap: snap };
}

/** Validate a user-entered VATSIM CID (digits only, positive safe integer). */
export function parseCid(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function normalizeHeading(h: number): number {
  const r = Math.round(h) % 360;
  return r < 0 ? r + 360 : r;
}

/** Extract only the pilot matching `cid` from a raw VATSIM v3 JSON payload. */
export function extractPilotByCid(feed: unknown, cid: number): VatsimSnapshot {
  if (!isRecord(feed) || !Array.isArray(feed.pilots)) {
    throw new Error("Invalid VATSIM feed payload");
  }
  const updatedAt =
    isRecord(feed.general) && typeof feed.general.update_timestamp === "string"
      ? feed.general.update_timestamp
      : null;

  for (const item of feed.pilots) {
    if (!isRecord(item) || item.cid !== cid) continue;
    const lat = item.latitude;
    const lon = item.longitude;
    const hdg = item.heading;
    const gs = item.groundspeed;
    const alt = item.altitude;
    if (
      typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      typeof lon !== "number" || !Number.isFinite(lon) || lon < -180 || lon > 180 ||
      typeof hdg !== "number" || !Number.isFinite(hdg) ||
      typeof gs !== "number" || !Number.isFinite(gs) || gs < 0 ||
      typeof alt !== "number" || !Number.isFinite(alt)
    ) {
      return { pilot: null, updatedAt };
    }
    const callsign = typeof item.callsign === "string" ? item.callsign.trim() : "";
    const aircraft =
      isRecord(item.flight_plan) && typeof item.flight_plan.aircraft_short === "string"
        ? item.flight_plan.aircraft_short.trim()
        : "";
    const lastUpdated = typeof item.last_updated === "string" ? item.last_updated : "";
    return {
      pilot: {
        cid,
        callsign,
        latitude: lat,
        longitude: lon,
        heading: normalizeHeading(hdg),
        groundspeed: Math.round(gs),
        altitude: Math.round(alt),
        aircraft,
        lastUpdated,
      },
      updatedAt,
    };
  }
  return { pilot: null, updatedAt };
}

/**
 * Fetch the public VATSIM v3 feed using a CORS simple GET request (no custom
 * headers, so no preflight OPTIONS is triggered) and return only `cid`.
 */
export async function fetchPilotByCid(
  cid: number,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<VatsimSnapshot> {
  const res = await fetchImpl(VATSIM_DATA_URL, { signal });
  if (!res.ok) throw new Error(`VATSIM HTTP ${res.status}`);
  const data: unknown = await res.json();
  return extractPilotByCid(data, cid);
}

export interface VatsimTrackerOptions {
  intervalMs?: number;
  fetchImpl?: typeof fetch;
}

export class VatsimTracker {
  private readonly onState: (state: VatsimState) => void;
  private readonly intervalMs: number;
  private readonly fetchImpl: typeof fetch;
  private activeCid: number | null = null;
  private lastPilot: VatsimPilot | null = null;
  private lastSuccessAt: number | null = null;
  private lastFetchAt = 0;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller: AbortController | null = null;
  private readonly handleVisibility: () => void;

  constructor(onState: (state: VatsimState) => void, opts: VatsimTrackerOptions = {}) {
    this.onState = onState;
    this.intervalMs = opts.intervalMs ?? VATSIM_POLL_MS;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.handleVisibility = () => {
      if (this.activeCid === null) return;
      if (typeof document !== "undefined" && document.hidden) {
        this.clearTimer();
      } else {
        const wait = Math.max(0, this.intervalMs - (Date.now() - this.lastFetchAt));
        if (wait === 0) void this.poll(this.activeCid, this.generation);
        else this.schedule(this.activeCid, this.generation, wait);
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }

  getCid(): number | null {
    return this.activeCid;
  }

  start(cid: number): void {
    this.clearTimer();
    this.controller?.abort();
    this.controller = null;
    this.activeCid = cid;
    this.lastPilot = null;
    this.lastSuccessAt = null;
    const gen = ++this.generation;
    this.onState({ status: "loading", cid });
    void this.poll(cid, gen);
  }

  stop(): void {
    this.clearTimer();
    this.controller?.abort();
    this.controller = null;
    this.activeCid = null;
    this.lastPilot = null;
    this.lastSuccessAt = null;
    this.generation++;
    this.onState({ status: "idle" });
  }

  dispose(): void {
    this.stop();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(cid: number, gen: number, delayMs: number): void {
    this.clearTimer();
    if (gen !== this.generation || this.activeCid !== cid) return;
    if (typeof document !== "undefined" && document.hidden) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.poll(cid, gen);
    }, delayMs);
  }

  private async poll(cid: number, gen: number): Promise<void> {
    this.clearTimer();
    this.controller?.abort();
    const ctrl = new AbortController();
    this.controller = ctrl;
    this.lastFetchAt = Date.now();
    try {
      const snap = await fetchPilotByCid(cid, ctrl.signal, this.fetchImpl);
      if (gen !== this.generation || this.activeCid !== cid) return;
      const fetchedAt = Date.now();
      this.lastPilot = snap.pilot;
      this.lastSuccessAt = fetchedAt;
      if (snap.pilot) {
        this.onState({ status: "online", cid, pilot: snap.pilot, updatedAt: snap.updatedAt, fetchedAt });
      } else {
        this.onState({ status: "offline", cid, updatedAt: snap.updatedAt, fetchedAt });
      }
    } catch (err) {
      if (ctrl.signal.aborted || gen !== this.generation || this.activeCid !== cid) return;
      if (err instanceof Error && err.name === "AbortError") return;
      this.onState({ status: "error", cid, pilot: this.lastPilot, fetchedAt: this.lastSuccessAt });
    } finally {
      if (this.controller === ctrl) this.controller = null;
      if (gen === this.generation && this.activeCid === cid) {
        this.schedule(cid, gen, this.intervalMs);
      }
    }
  }
}
