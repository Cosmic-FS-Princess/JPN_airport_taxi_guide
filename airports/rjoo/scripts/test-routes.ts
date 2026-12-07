// Every stand / runway / mode must route without skipping the standard taxiways.
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan, exitKey, type PlanOption, type PlanRequest } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";
import { angle, graphLine, maxReversal } from "../../../src/shared/test-helpers.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/rjoo.json", import.meta.url), "utf8")));

let failures = 0;
const fail = (message: string) => { failures++; console.log(`FAIL ${message}`); };
const refs = (o: PlanOption) => o.steps.map((s) => s.ref).filter(Boolean);
const required: Record<string, string[]> = {
  "arr:32L": ["W9"], "arr:32R": [], "arr:14L": ["B4"], "arr:14R": ["W3", "B3", "B4", "C1", "E1"],
  "dep:32L": ["E1", "C1", "B4", "B3", "B2", "W2"], "dep:32R": ["E1", "C1"],
  "dep:14L": ["C7"], "dep:14R": ["C6", "W10"],
};
const defaultExit: Record<string, string> = { "32L": "W9R", "32R": "", "14L": "B4R", "14R": "W3L" };
const defaultEntry: Record<string, string> = { "32L": "W2", "32R": "C1", "14L": "C7", "14R": "W10" };
const crossingRunways = new Set(["32L", "14R"]);

for (const f of FLOWS) {
  for (const [mode, runways] of [["arr", f.arr], ["dep", f.dep]] as const) {
    for (const runway of runways) {
      for (const stand of ap.data.stands) {
        const req: PlanRequest = { mode, flow: f.id, runway, stand: stand.ref };
        const opts = plan(ap, req);
        const label = `${mode} ${runway} spot ${stand.ref}`;
        if (!opts.length) { fail(`no route: ${label}`); continue; }
        for (const o of opts) {
          if (o.missed.length) fail(`skipped ${o.missed.join(",")}: ${label}`);
          if (o.length < 100) fail(`implausible length ${Math.round(o.length)}m: ${label}`);
          const line = graphLine(o.line, req.mode, stand);
          const reversal = maxReversal(line);
          // A wide taxiway curve may reverse the net heading; a cusp may not.
          if (reversal.degrees > 130 && angle(line[reversal.at - 1], line[reversal.at], line[reversal.at + 1]) > 105) {
            fail(`reverses ${reversal.degrees.toFixed(0)}°: ${label} — ${o.summary}`);
          }
          const have = refs(o);
          for (const ref of required[`${mode}:${runway}`]) {
            if (!have.includes(ref)) fail(`missing ${ref}: ${label} — ${o.summary}`);
          }
          if (mode === "arr" && runway === "32L") {
            const gateway = parseInt(stand.ref, 10) <= 20 ? "C4" : "C5";
            if (!have.includes(gateway)) fail(`missing ${gateway}: ${label} — ${o.summary}`);
          }
          if (mode === "arr" && defaultExit[runway] && exitKey(o.exit!) !== defaultExit[runway]) fail(`wrong standard exit: ${label}`);
          if (mode === "dep" && o.entry?.ref !== defaultEntry[runway]) fail(`wrong standard entry: ${label}`);
          const crossesA = o.crossings.includes("14L/32R");
          if (crossesA !== crossingRunways.has(runway)) fail(`wrong runway crossing: ${label} — ${o.crossings.join(",") || "none"}`);
        }
      }
    }
  }
}

for (const [runway, refsWanted] of Object.entries({
  "32L": ["W4", "W6", "W8", "W9"], "32R": ["C5", "C4", "C6", "W10", "C7"],
  "14L": ["B4"], "14R": ["W7", "W5", "W3", "W2", "W1"],
})) {
  const have = new Set(ap.exits(runway).map((e) => e.ref));
  for (const ref of refsWanted) if (!have.has(ref)) fail(`missing exit ${runway} ${ref}`);
}
for (const [runway, ref] of Object.entries(defaultEntry)) {
  if (!ap.junctions(runway).some((j) => j.ref === ref)) fail(`missing entry ${runway} ${ref}`);
}

// Manual non-standard exits and entries must fall back to a usable shortest route.
for (const req of [
  { mode: "arr", flow: "N", runway: "32L", stand: "1", point: "W4R" },
  { mode: "arr", flow: "S", runway: "14R", stand: "20", point: "W5L" },
  { mode: "dep", flow: "N", runway: "32L", stand: "1", point: "W1" },
  { mode: "dep", flow: "N", runway: "32R", stand: "1", point: "B4" },
  { mode: "dep", flow: "S", runway: "14L", stand: "84", point: "C6" },
  { mode: "dep", flow: "S", runway: "14R", stand: "1", point: "W9" },
] satisfies PlanRequest[]) {
  const opts = plan(ap, req);
  if (!opts.length || opts[0].missed.length) fail(`manual selection has no clean route: ${req.mode} ${req.runway} ${req.point}`);
}

// AIP AD 2.8 stands added beyond OSM must exist.
for (const ref of ["3B", "4B", "70", "75"]) {
  if (!ap.stand(ref)) fail(`AIP stand ${ref} missing`);
}
// Stands > 20 m off in OSM must match AIP AD 2.8 coordinates and expected taxilane.
const aipFixed: [string, string | null, [number, number]][] = [
  ["1B", "E1", [573.9, -32.8]],
  ["12", null, [232.1, 347.2]],
  ["16", null, [60.1, 514.9]],
  ["24", "S1", [60.9, 919.6]],
  ["27", null, [-44.2, 1019.3]],
  ["45W", null, [-186.2, 952.0]],
  ["46", null, [-191.5, 967.4]],
  ["51", "S2", [-380.0, 868.0]],
  ["52", "S2", [-418.1, 899.5]],
  ["53", "S2", [-464.3, 943.3]],
  ["73", "S3", [-255.3, 1211.0]],
  ["77", "R5", [-507.7, 1151.4]],
  ["84", "A5", [-660.8, 1174.9]],
];
for (const [ref, wantRef, adXY] of aipFixed) {
  const s = ap.stand(ref);
  const edgeRefs = s ? new Set(ap.out[s.entry].map((e) => ap.refs[ap.edgeRef[e]])) : new Set<string>();
  const d = s ? Math.hypot(s.x - adXY[0], s.y - adXY[1]) : Infinity;
  if (!s || d > 5 || (wantRef && !edgeRefs.has(wantRef))) {
    fail(`AIP fixed stand ${ref}: want ${wantRef ?? "any"} within 5 m, got d=${d.toFixed(1)} m [${[...edgeRefs].join(",")}]`);
  }
}

if (failures) {
  console.log(`\n${failures} check(s) failed across ${ap.data.stands.length} stands`);
  process.exitCode = 1;
} else {
  console.log(`RJOO: all ${ap.data.stands.length} stands route cleanly on every runway in both modes`);
}
