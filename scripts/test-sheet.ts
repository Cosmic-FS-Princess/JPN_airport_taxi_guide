// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for mobile draggable bottom sheet detent math and snap resolution.
import assert from "node:assert/strict";
import {
  clampSheetOffset,
  computeSheetDetents,
  nextGrabberSnap,
  resolveSheetSnap,
  snapOffset,
} from "../src/shared/sheet.ts";

// 1. Detents are ordered peek < mid < full across typical and compact mobile heights
for (const vh of [568, 667, 780, 844, 932]) {
  const d = computeSheetDetents(vh);
  assert.ok(d.peek >= 76, `vh=${vh}: peek ${d.peek} >= 76`);
  assert.ok(d.peek < d.mid && d.mid < d.full, `vh=${vh}: ${d.peek} < ${d.mid} < ${d.full}`);
  assert.ok(d.full <= vh - 56, `vh=${vh}: full ${d.full} leaves top map peek`);
}

// 2. snapOffset maps full -> 0 and peek -> largest translateY
const d = computeSheetDetents(800);
const fullY = snapOffset("full", d);
const midY = snapOffset("mid", d);
const peekY = snapOffset("peek", d);
assert.equal(fullY, 0);
assert.ok(midY > 0 && peekY > midY);

// 3. clampSheetOffset allows gentle rubber-band resistance beyond bounds
assert.equal(clampSheetOffset(100, peekY), 100);
assert.ok(clampSheetOffset(-50, peekY) < 0 && clampSheetOffset(-50, peekY) >= -36);
assert.ok(clampSheetOffset(peekY + 50, peekY) > peekY && clampSheetOffset(peekY + 50, peekY) <= peekY + 36);

// 4. resolveSheetSnap handles fast flicks and slow nearest-detent drops
assert.equal(resolveSheetSnap("mid", midY + 20, 0.5, d), "peek");
assert.equal(resolveSheetSnap("full", 40, 0.5, d), "mid");
assert.equal(resolveSheetSnap("full", midY, 1.3, d), "peek");
assert.equal(resolveSheetSnap("peek", peekY - 20, -0.5, d), "mid");
assert.equal(resolveSheetSnap("mid", midY - 20, -0.5, d), "full");
assert.equal(resolveSheetSnap("peek", midY, -1.3, d), "full");

// Slow release picks closest detent
assert.equal(resolveSheetSnap("mid", 20, 0, d), "full");
assert.equal(resolveSheetSnap("mid", midY + 10, 0, d), "mid");
assert.equal(resolveSheetSnap("mid", peekY - 15, 0, d), "peek");

// 5. Grabber tap toggles cleanly between collapsed and mid
assert.equal(nextGrabberSnap("mid"), "peek");
assert.equal(nextGrabberSnap("peek"), "mid");
assert.equal(nextGrabberSnap("full"), "mid");

console.log("Mobile sheet unit tests passed.");
