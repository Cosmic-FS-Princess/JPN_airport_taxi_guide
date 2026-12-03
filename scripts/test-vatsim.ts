// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for the client-side VATSIM CID parser, single-CID filter, and 15s polling tracker.
import assert from "node:assert/strict";
import {
  VATSIM_DATA_URL,
  VATSIM_POLL_MS,
  VatsimTracker,
  appendTrackPoint,
  extractPilotByCid,
  fetchPilotByCid,
  parseCid,
  type VatsimState,
} from "../src/shared/vatsim.ts";

// 1. parseCid validation
assert.equal(parseCid("1234567"), 1234567);
assert.equal(parseCid("  810001  "), 810001);
assert.equal(parseCid(""), null);
assert.equal(parseCid("   "), null);
assert.equal(parseCid("0"), null);
assert.equal(parseCid("-123456"), null);
assert.equal(parseCid("123.45"), null);
assert.equal(parseCid("ANA123"), null);
assert.equal(parseCid("12345678901"), null);

// 2. extractPilotByCid filters strictly to the requested CID only
const sampleFeed = {
  general: { update_timestamp: "2026-12-02T14:30:00Z" },
  pilots: [
    {
      cid: 1111111,
      callsign: "JAL512",
      latitude: 35.5522,
      longitude: 139.7797,
      heading: 360,
      groundspeed: 14.6,
      altitude: 35.2,
      flight_plan: { aircraft_short: "B789" },
      last_updated: "2026-12-02T14:29:58Z",
    },
    {
      cid: 2222222,
      callsign: "ANA25",
      latitude: 35.7647,
      longitude: 140.3864,
      heading: -10,
      groundspeed: 0,
      altitude: 141,
      flight_plan: null,
      last_updated: "2026-12-02T14:29:59Z",
    },
  ],
};

const hit = extractPilotByCid(sampleFeed, 1111111);
assert.equal(hit.updatedAt, "2026-12-02T14:30:00Z");
assert.deepEqual(hit.pilot, {
  cid: 1111111,
  callsign: "JAL512",
  latitude: 35.5522,
  longitude: 139.7797,
  heading: 0,
  groundspeed: 15,
  altitude: 35,
  aircraft: "B789",
  lastUpdated: "2026-12-02T14:29:58Z",
});

const hit2 = extractPilotByCid(sampleFeed, 2222222);
assert.equal(hit2.pilot?.callsign, "ANA25");
assert.equal(hit2.pilot?.heading, 350);
assert.equal(hit2.pilot?.aircraft, "");

const miss = extractPilotByCid(sampleFeed, 9999999);
assert.equal(miss.pilot, null);
assert.equal(miss.updatedAt, "2026-12-02T14:30:00Z");

// Invalid coordinates are rejected safely
const badCoords = extractPilotByCid(
  { pilots: [{ cid: 1111111, callsign: "BAD", latitude: 95, longitude: 139, heading: 0, groundspeed: 0, altitude: 0 }] },
  1111111,
);
assert.equal(badCoords.pilot, null);
assert.throws(() => extractPilotByCid({ pilots: "not-an-array" }, 1111111));

// 3. Default poll interval is 15 seconds
assert.equal(VATSIM_POLL_MS, 15_000);

// 4. fetchPilotByCid sends a CORS simple GET (no custom headers) and throws on HTTP error
let requestedUrl = "";
let requestedInit: RequestInit | undefined;
const okFetch: typeof fetch = async (input, init) => {
  requestedUrl = String(input);
  requestedInit = init;
  return new Response(JSON.stringify(sampleFeed), { status: 200 });
};
const fetched = await fetchPilotByCid(1111111, undefined, okFetch);
assert.equal(requestedUrl, VATSIM_DATA_URL);
assert.equal(requestedInit?.headers, undefined);
assert.equal(fetched.pilot?.cid, 1111111);

const errFetch: typeof fetch = async () => new Response("unavailable", { status: 503 });
await assert.rejects(() => fetchPilotByCid(1111111, undefined, errFetch), /VATSIM HTTP 503/);

// 5. VatsimTracker polling lifecycle: updates on interval, retains last pilot on transient error, clears on offline & stop
const events: VatsimState[] = [];
let callCount = 0;
const mockFetch: typeof fetch = async () => {
  callCount++;
  if (callCount === 1) {
    return new Response(JSON.stringify(sampleFeed), { status: 200 });
  }
  if (callCount === 2) {
    return new Response("gateway error", { status: 502 });
  }
  if (callCount === 3) {
    return new Response(
      JSON.stringify({
        general: { update_timestamp: "2026-12-02T14:30:30Z" },
        pilots: [{ ...sampleFeed.pilots[0], latitude: 35.5535, heading: 90, groundspeed: 18 }],
      }),
      { status: 200 },
    );
  }
  return new Response(JSON.stringify({ general: {}, pilots: [] }), { status: 200 });
};

const tracker = new VatsimTracker((s) => events.push(s), { intervalMs: 25, fetchImpl: mockFetch });
tracker.start(1111111);
await new Promise((r) => setTimeout(r, 150));
tracker.stop();
const countAfterStop = callCount;
await new Promise((r) => setTimeout(r, 60));

assert.equal(callCount, countAfterStop, "polling must stop immediately after stop()");
assert.equal(events[0]?.status, "loading");
assert.equal(events[1]?.status, "online");
assert.ok(events[1]?.status === "online" && events[1].fetchedAt > 0, "online state records fetchedAt");
assert.equal(events[2]?.status, "error");
assert.equal(events[2]?.status === "error" && events[2].pilot?.cid, 1111111, "transient error retains last pilot");
assert.ok(events[2]?.status === "error" && events[2].fetchedAt !== null, "transient error retains last fetchedAt");
assert.equal(events[3]?.status, "online");
assert.equal(events[3]?.status === "online" && events[3].pilot.heading, 90);
assert.ok(events.some((e) => e.status === "offline" && e.fetchedAt > 0), "offline response clears pilot and records fetchedAt");
assert.equal(events[events.length - 1]?.status, "idle");

// 6. appendTrackPoint: jitter skip, accumulation, cap, and teleport reset
let trail = appendTrackPoint([], [0, 0]);
assert.deepEqual(trail, [[0, 0]]);
trail = appendTrackPoint(trail, [2, 2]); // < 4 m jitter skipped
assert.deepEqual(trail, [[0, 0]]);
trail = appendTrackPoint(trail, [30, 0], 3);
trail = appendTrackPoint(trail, [60, 0], 3);
trail = appendTrackPoint(trail, [90, 0], 3); // capped to latest 3 points
assert.deepEqual(trail, [[30, 0], [60, 0], [90, 0]]);
trail = appendTrackPoint(trail, [9000, 0], 3); // > 5 km teleport resets trail
assert.deepEqual(trail, [[9000, 0]]);

console.log("VATSIM unit tests passed.");
