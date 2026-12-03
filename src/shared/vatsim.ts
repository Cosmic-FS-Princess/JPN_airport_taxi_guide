// SPDX-License-Identifier: GPL-3.0-or-later
// Client-side VATSIM v3 position tracker (no backend): polls the public
// CORS-enabled data feed every 15 seconds and keeps only the target CID.
import type { XY } from "./airport.ts";

export const VATSIM_DATA_URL = "https://data.vatsim.net/v3/vatsim-data.json";
export const VATSIM_POLL_MS = 15_000;
/** Show aircraft marker on the local airport map when within 25 km of the ARP. */
export const VATSIM_NEAR_AIRPORT_M = 25_000;
export const VATSIM_MAX_TRACK_POINTS = 120;
const TRACK_MIN_STEP_M = 4;
const TRACK_MAX_JUMP_M = 5_000;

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

/**
 * Append a new local position to the aircraft track, skipping tiny jitter steps
 * and resetting the trail if the aircraft teleports / slews across a huge gap.
 */
export function appendTrackPoint(
  trail: readonly XY[],
  next: XY,
  maxPoints = VATSIM_MAX_TRACK_POINTS,
): XY[] {
  if (!trail.length) return [next];
  const prev = trail[trail.length - 1];
  const d = Math.hypot(next[0] - prev[0], next[1] - prev[1]);
  if (d < TRACK_MIN_STEP_M) return trail.slice();
  if (d > TRACK_MAX_JUMP_M) return [next];
  const out = trail.length >= maxPoints ? trail.slice(trail.length - maxPoints + 1) : trail.slice();
  out.push(next);
  return out;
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
