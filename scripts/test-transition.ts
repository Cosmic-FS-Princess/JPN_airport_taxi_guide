// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for page fade-out navigation click interception guards.
import assert from "node:assert/strict";
import { shouldInterceptNavClick } from "../src/shared/transition.ts";

const plainClick = {
  defaultPrevented: false,
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};

// 1. Intercepts normal primary left-click on same-tab links
assert.equal(shouldInterceptNavClick(plainClick, null, false), true);
assert.equal(shouldInterceptNavClick(plainClick, "_self", false), true);

// 2. Respects reduced motion, modifier keys, non-primary clicks, and external targets
assert.equal(shouldInterceptNavClick(plainClick, null, true), false);
assert.equal(shouldInterceptNavClick(plainClick, "_blank", false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, defaultPrevented: true }, null, false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, button: 1 }, null, false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, ctrlKey: true }, null, false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, metaKey: true }, null, false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, shiftKey: true }, null, false), false);
assert.equal(shouldInterceptNavClick({ ...plainClick, altKey: true }, null, false), false);

console.log("Transition unit tests passed.");
