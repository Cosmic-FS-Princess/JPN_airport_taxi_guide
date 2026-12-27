// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for segmented control thumb geometry and DOM reuse checks.
import assert from "node:assert/strict";
import { resolveActiveRunway } from "../src/shared/guide.ts";
import { canReuseButtons, shouldAnimateThumb, thumbGeometry } from "../src/shared/segmented.ts";

// 1. thumbGeometry computes exact width and translation for valid indices
assert.deepEqual(thumbGeometry(0, 2), { width: "calc((100% - 4px) / 2)", transform: "translateX(0%)" });
assert.deepEqual(thumbGeometry(1, 2), { width: "calc((100% - 4px) / 2)", transform: "translateX(100%)" });
assert.deepEqual(thumbGeometry(2, 3), { width: "calc((100% - 4px) / 3)", transform: "translateX(200%)" });
assert.deepEqual(thumbGeometry(0, 1), { width: "calc((100% - 4px) / 1)", transform: "translateX(0%)" });

// 2. thumbGeometry rejects out-of-range indices and empty lists
assert.equal(thumbGeometry(-1, 2), null);
assert.equal(thumbGeometry(2, 2), null);
assert.equal(thumbGeometry(0, 0), null);

// 3. canReuseButtons matches identical ordered keys only
assert.equal(
  canReuseButtons(["arr", "dep"], [
    { v: "arr", label: "Arrival" },
    { v: "dep", label: "Departure" },
  ]),
  true,
);
assert.equal(
  canReuseButtons(["arr", "dep"], [
    { v: "dep", label: "Departure" },
    { v: "arr", label: "Arrival" },
  ]),
  false,
);
assert.equal(canReuseButtons(["16R", "16L"], [{ v: "16R", label: "16R" }]), false);
assert.equal(canReuseButtons([], [{ v: "en", label: "EN" }]), false);

// 4. shouldAnimateThumb disables transition on initial mount and item-count changes (e.g. RJAA LVP 2 <-> 1)
assert.equal(shouldAnimateThumb(false, 2, 2), true);
assert.equal(shouldAnimateThumb(false, 3, 3), true);
assert.equal(shouldAnimateThumb(true, 0, 2), false);
assert.equal(shouldAnimateThumb(false, 2, 1), false);
assert.equal(shouldAnimateThumb(false, 1, 2), false);

// 5. resolveActiveRunway keeps valid selections and resets stale LVP runway (16R) when returning to North flow (34L/34R)
assert.equal(resolveActiveRunway("34L", ["16R"]), "16R");
assert.equal(resolveActiveRunway("16R", ["34L", "34R"]), "34L");
assert.equal(resolveActiveRunway("16R", ["16L", "16R"]), "16R");
assert.equal(resolveActiveRunway("34R", ["34L", "34R"]), "34R");

console.log("Segmented unit tests passed.");
