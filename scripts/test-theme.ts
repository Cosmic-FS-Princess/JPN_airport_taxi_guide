// SPDX-License-Identifier: GPL-3.0-or-later
// Unit tests for Flyme light/dark theme parsing and precedence resolution.
import assert from "node:assert/strict";
import { parseTheme, resolveTheme } from "../src/shared/theme.ts";

// 1. parseTheme accepts only exact "light" or "dark"
assert.equal(parseTheme("light"), "light");
assert.equal(parseTheme("dark"), "dark");
assert.equal(parseTheme("DARK"), null);
assert.equal(parseTheme("auto"), null);
assert.equal(parseTheme(""), null);
assert.equal(parseTheme(null), null);
assert.equal(parseTheme(undefined), null);

// 2. Query param takes precedence over saved value and system preference
assert.equal(resolveTheme("dark", "light", false), "dark");
assert.equal(resolveTheme("light", "dark", true), "light");

// 3. Saved preference wins when query param is missing or invalid
assert.equal(resolveTheme(null, "dark", false), "dark");
assert.equal(resolveTheme("invalid", "light", true), "light");

// 4. Falls back to prefers-color-scheme when neither query nor saved is valid
assert.equal(resolveTheme(null, null, true), "dark");
assert.equal(resolveTheme(null, null, false), "light");
assert.equal(resolveTheme("bad", "also-bad", true), "dark");
assert.equal(resolveTheme(undefined, undefined, false), "light");

console.log("Theme unit tests passed.");
