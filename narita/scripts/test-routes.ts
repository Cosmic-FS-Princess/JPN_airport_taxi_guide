// Smoke test: every flow / runway / terminal sample must route, follow the
// published taxiways without skipping any, and not double back on itself.
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";
import { maxReversal } from "../../src/shared/test-helpers.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/rjaa.json", import.meta.url), "utf8")));
const sample: Record<string, string> = { T1: "11", T2: "61", T3: "150", T2sat: "441", cargo: "710" };

let failures = 0;
for (const f of FLOWS) {
  for (const [mode, list] of [["arr", f.arr], ["dep", f.dep]] as const) {
    for (const rwy of list) {
      for (const [g, ref] of Object.entries(sample)) {
        const opts = plan(ap, { mode, flow: f.id, runway: rwy, stand: ref });
        if (!opts.length) { failures++; console.log(`NO ROUTE ${mode} ${rwy} ${g} ${ref}`); continue; }
        const o = opts[0];
        if (!o.gateway) { failures++; console.log(`NO GATEWAY ${mode} ${rwy} ${g} ${ref}: ${o.summary}`); }
        if (o.missed.length) { failures++; console.log(`SKIPPED ${mode} ${rwy} ${ref}: ${o.missed}`); }
        const r = maxReversal(o.line).degrees;
        if (r > 130) { failures++; console.log(`REVERSES ${mode} ${rwy} ${ref}: ${r.toFixed(0)}° ${o.summary}`); }
        if (o.length < 100) { failures++; console.log(`TOO SHORT ${mode} ${rwy} ${ref}: ${o.length}`); }
      }
    }
  }
}

// The AIP's designated speedy turn-offs must be offered as exits.
const wanted: Record<string, string[]> = { "16R": ["A6", "A7"], "34L": ["A5", "A4"], "16L": ["B6", "B7"], "34R": ["B4", "B2"] };
for (const [rwy, refs] of Object.entries(wanted)) {
  const have = new Set(ap.exits(rwy).map((e) => e.ref));
  for (const r of refs) if (!have.has(r)) { failures++; console.log(`MISSING EXIT ${rwy} ${r}`); }
}

// Full-length holding points of the four standard routes (AD 2.20 §2.4, 2.6, 2.8, 2.10).
const entries: Record<string, string> = { "16R": "A1", "34L": "A10", "16L": "B1", "34R": "B8" };
for (const [rwy, ref] of Object.entries(entries)) {
  if (!ap.junctions(rwy).some((j) => j.ref === ref)) { failures++; console.log(`MISSING ENTRY ${rwy} ${ref}`); }
}

// AIP AD 2.20 §2.3–§2.12 flow checks (one-way C/K halves, S6/S7 crossovers, LVP).
const flowChecks: { label: string; req: Parameters<typeof plan>[1]; mustHave: string[]; mustNotHave?: string[]; exitIn?: string[]; entryIs?: string }[] = [
  { label: "16R arr T2 via K→S7", req: { mode: "arr", flow: "S", runway: "16R", stand: "61" }, mustHave: ["A", "K", "S7"], mustNotHave: ["C"] },
  { label: "16R dep T3 ROUTE 7", req: { mode: "dep", flow: "S", runway: "16R", stand: "150" }, mustHave: ["K", "C", "W", "W7", "A"], entryIs: "A1" },
  { label: "16R arr LVP A7–A10", req: { mode: "arr", flow: "S", runway: "16R", stand: "61", lvp: true }, mustHave: ["A", "K", "S7"], exitIn: ["A7", "A8", "A9", "A10"] },
  { label: "16R dep LVP stay on W", req: { mode: "dep", flow: "S", runway: "16R", stand: "61", lvp: true }, mustHave: ["C", "W", "W1"], mustNotHave: ["A"], entryIs: "A1" },
  { label: "34L arr T3 via W→C", req: { mode: "arr", flow: "N", runway: "34L", stand: "150" }, mustHave: ["W", "C"], mustNotHave: ["K"] },
  { label: "34L dep T3 ROUTE 8", req: { mode: "dep", flow: "N", runway: "34L", stand: "150" }, mustHave: ["C", "S7", "K", "A"], entryIs: "A10" },
  { label: "16L arr T1 via K→C→W", req: { mode: "arr", flow: "S", runway: "16L", stand: "11" }, mustHave: ["K", "C", "W"], mustNotHave: ["A"] },
  { label: "16L dep T1 ROUTE 9", req: { mode: "dep", flow: "S", runway: "16L", stand: "11" }, mustHave: ["A", "K", "C", "B"], entryIs: "B1" },
  { label: "34R arr T1 via B→C→K→W", req: { mode: "arr", flow: "N", runway: "34R", stand: "11" }, mustHave: ["B", "C", "K", "W"], mustNotHave: ["A"] },
  { label: "34R dep T1 ROUTE 10→B8", req: { mode: "dep", flow: "N", runway: "34R", stand: "11" }, mustHave: ["A", "C", "S7", "K"], mustNotHave: ["L", "U"], entryIs: "B8" },
];
for (const c of flowChecks) {
  const o = plan(ap, c.req)[0];
  if (!o) { failures++; console.log(`FLOW FAIL ${c.label}: no route`); continue; }
  const refs = new Set(o.steps.map((s) => s.ref));
  for (const r of c.mustHave) if (!refs.has(r)) { failures++; console.log(`FLOW FAIL ${c.label}: missing ${r} in ${o.summary}`); }
  for (const r of c.mustNotHave ?? []) if (refs.has(r)) { failures++; console.log(`FLOW FAIL ${c.label}: unexpected ${r} in ${o.summary}`); }
  if (c.exitIn && !c.exitIn.includes(o.exit?.ref ?? "")) { failures++; console.log(`FLOW FAIL ${c.label}: exit ${o.exit?.ref} not in ${c.exitIn}`); }
  if (c.entryIs && o.entry?.ref !== c.entryIs) { failures++; console.log(`FLOW FAIL ${c.label}: entry ${o.entry?.ref} !== ${c.entryIs}`); }
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log(`all ${FLOWS.length * 2} flow/runway pairs + ${flowChecks.length} AIP chart checks route cleanly for ${Object.keys(sample).length} sample stands`);
}
