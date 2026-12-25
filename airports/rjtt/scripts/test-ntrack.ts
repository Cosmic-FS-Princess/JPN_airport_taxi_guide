// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for RJTT MLIT Ntrack payload parsing, flow inference, auto-sync guard, and polling tracker.
import assert from "node:assert/strict";
import {
  NTRACK_IMAGE_BASE,
  NTRACK_SOURCE_URL,
  NtrackTracker,
  fetchNtrackStatus,
  formatNtrackLabel,
  inferFlowFromSnapshot,
  parseNtrackPayload,
  shouldAutoSyncFlow,
  type NtrackState,
} from "../src/ntrack.ts";

// 1. parseNtrackPayload validates fields and rebuilds official MLIT URLs safely
const parsed = parseNtrackPayload({
  source_url: "javascript:alert(1)",
  label: "日中帯北風 好天時以外",
  image_code: "dnfo1",
  image_url: "https://evil.example/fake.png",
  updated_at: "2026/12/25 14:00",
  atis: "ILS Z RWY34L/ILS Z RWY34R LDG RWY 34L/34R DEP RWY 05/34R",
  flow: "N",
  arr_runways: ["34L", "34R", "INVALID"],
  dep_runways: ["05", "34R"],
  fetched_at: "2026-12-25T05:15:00Z",
  stale: false,
});

assert.equal(parsed.sourceUrl, NTRACK_SOURCE_URL);
assert.equal(parsed.imageUrl, `${NTRACK_IMAGE_BASE}dnfo1.png`);
assert.equal(parsed.flow, "N");
assert.deepEqual(parsed.arrRunways, ["34L", "34R"]);
assert.deepEqual(parsed.depRunways, ["05", "34R"]);
assert.equal(parsed.stale, false);

// Rejects malformed image codes
assert.throws(() => parseNtrackPayload({ image_code: "../etc/passwd" }));
assert.throws(() => parseNtrackPayload({}));
assert.throws(() => parseNtrackPayload(null));

// 2. inferFlowFromSnapshot covers all MLIT patterns and night ATIS fallbacks
assert.equal(inferFlowFromSnapshot("dnfi1", [], [], ""), "N");
assert.equal(inferFlowFromSnapshot("dnfo2", [], [], ""), "N");
assert.equal(inferFlowFromSnapshot("dsfi1", [], [], ""), "SA");
assert.equal(inferFlowFromSnapshot("dsfo1", [], [], ""), "SA");
assert.equal(inferFlowFromSnapshot("dsfi2", [], [], ""), "SC");
assert.equal(inferFlowFromSnapshot("dsfo2", [], [], ""), "SC");
assert.equal(inferFlowFromSnapshot("nb", ["34R"], ["34R"], "海上経路飛行中"), "N");
assert.equal(inferFlowFromSnapshot("nb", ["22", "23"], ["16L", "16R"], "海上経路飛行中"), "SA");
assert.equal(inferFlowFromSnapshot("non", ["16L", "16R"], ["16R", "22"], ""), "SC");

// 3. formatNtrackLabel supports both JA live labels and EN translations
assert.equal(formatNtrackLabel(parsed, "ja"), "日中帯北風 好天時以外");
assert.equal(formatNtrackLabel(parsed, "en"), "North wind · Non-fair weather");

const citySnap = parseNtrackPayload({
  image_code: "dsfi2",
  label: "日中帯南風 好天時（新飛行経路）",
  flow: "",
  arr_runways: ["16L", "16R"],
  dep_runways: ["16R", "22"],
});
assert.equal(citySnap.flow, "SC");
assert.equal(formatNtrackLabel(citySnap, "en"), "South · City (Fair weather)");

// 4. shouldAutoSyncFlow syncs once on initial load and respects manual user override
assert.equal(shouldAutoSyncFlow({ hasAutoSynced: false, userOverrodeFlow: false, flow: "N" }), true);
assert.equal(shouldAutoSyncFlow({ hasAutoSynced: true, userOverrodeFlow: false, flow: "SA" }), false);
assert.equal(shouldAutoSyncFlow({ hasAutoSynced: false, userOverrodeFlow: true, flow: "N" }), false);
assert.equal(shouldAutoSyncFlow({ hasAutoSynced: false, userOverrodeFlow: false, flow: null }), false);

// 5. fetchNtrackStatus & NtrackTracker lifecycle (loads, retains last good data on error, stops cleanly)
const samplePayload = {
  label: "日中帯南風 好天時",
  image_code: "dsfi1",
  updated_at: "2026/12/25 15:00",
  atis: "LDG RWY 22/23 DEP RWY 16L/16R",
  flow: "SA",
  arr_runways: ["22", "23"],
  dep_runways: ["16L", "16R"],
};

const direct = await fetchNtrackStatus(
  "https://example.test/api/v1/rjtt/ntrack",
  undefined,
  async () => new Response(JSON.stringify(samplePayload), { status: 200 }),
);
assert.equal(direct.flow, "SA");

const events: NtrackState[] = [];
let calls = 0;
const tracker = new NtrackTracker((s) => events.push(s), {
  url: "https://example.test/api/v1/rjtt/ntrack",
  intervalMs: 25,
  fetchImpl: async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify(samplePayload), { status: 200 });
    return new Response("upstream error", { status: 502 });
  },
});

tracker.start();
await new Promise((r) => setTimeout(r, 85));
tracker.stop();
const stoppedCalls = calls;
await new Promise((r) => setTimeout(r, 60));

assert.equal(calls, stoppedCalls, "polling must stop immediately after stop()");
assert.equal(events[0]?.status, "loading");
assert.equal(events[1]?.status, "ready");
assert.ok(events[1]?.status === "ready" && events[1].data.flow === "SA");
const errEvt = events.find((e) => e.status === "error");
assert.ok(errEvt && errEvt.status === "error" && errEvt.data?.imageCode === "dsfi1", "transient error retains last good snapshot");

console.log("RJTT Ntrack unit tests passed.");
