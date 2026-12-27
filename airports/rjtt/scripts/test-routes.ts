// Smoke test: every flow / runway / terminal combination should route, and no
// route may double back on itself (the router is supposed to remove those).
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan, type PlanOption } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";
import { maxReversal } from "../../../src/shared/test-helpers.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/rjtt.json", import.meta.url), "utf8")));
const sample = { T1: "10", T2: "61", T3: "110" } as const;

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log(`  BAD ${msg}`);
};
const check = (o: PlanOption, label: string) => {
  const r = maxReversal(o.line).degrees;
  if (r > 130) fail(`${label}: reverses ${r.toFixed(0)}° — ${o.summary}`);
};

for (const f of FLOWS) {
  for (const rwy of f.arr) {
    const exits = ap.exits(rwy);
    console.log(`\n[${f.id}] ARR ${rwy} exits: ${exits.map((e) => e.ref + e.side).join(" ")}`);
    for (const [g, ref] of Object.entries(sample)) {
      for (const p of plan(ap, { mode: "arr", flow: f.id, runway: rwy, stand: ref })) {
        console.log(`  ${g} ${ref}: ${p.summary}  ${Math.round(p.length)}m ${p.missed.length ? "MISSED " + p.missed : ""}`);
        check(p, `${f.id} ARR ${rwy} ${ref}`);
      }
    }
  }
  for (const rwy of f.dep) {
    console.log(`\n[${f.id}] DEP ${rwy} entries: ${ap.junctions(rwy).map((j) => j.ref).join(" ")}`);
    for (const [g, ref] of Object.entries(sample)) {
      for (const p of plan(ap, { mode: "dep", flow: f.id, runway: rwy, stand: ref })) {
        console.log(`  ${g} ${ref}: ${p.summary}  ${Math.round(p.length)}m ${p.missed.length ? "MISSED " + p.missed : ""}`);
        check(p, `${f.id} DEP ${rwy} ${ref}`);
      }
    }
  }
}

// Stand group sanity: T2 north stands (47-53, 401-402, 501-508, VN) sit on T2 side.
for (const ref of ["47", "53", "401", "505", "VN"]) {
  if (ap.stand(ref)?.group !== "T2") fail(`stand ${ref} expected T2, got ${ap.stand(ref)?.group}`);
}
// AIP AD 2.8 stands added beyond OSM must exist, sit in the right terminal group and route cleanly.
const aipAdded: [string, "T1" | "T2" | "T3"][] = [
  ["23", "T1"], ["354", "T1"],
  ["50R", "T2"], ["50L", "T2"], ["51R", "T2"], ["51L", "T2"], ["811", "T2"],
  ["941", "T3"], ["942", "T3"], ["943", "T3"], ["944", "T3"], ["945", "T3"],
];
for (const [ref, group] of aipAdded) {
  const s = ap.stand(ref);
  if (!s || s.group !== group) fail(`AIP stand ${ref} expected ${group}, got ${s?.group ?? "missing"}`);
  for (const f of FLOWS) {
    for (const rwy of f.arr) {
      const opts = plan(ap, { mode: "arr", flow: f.id, runway: rwy, stand: ref });
      if (!opts.length) fail(`AIP stand ${ref} ${f.id} ARR ${rwy}: no route`);
    }
    for (const rwy of f.dep) {
      const opts = plan(ap, { mode: "dep", flow: f.id, runway: rwy, stand: ref });
      if (!opts.length) fail(`AIP stand ${ref} ${f.id} DEP ${rwy}: no route`);
    }
  }
}

// L12 is the rapid exit from 34L: the clearance keeps the aircraft on L12 to
// the end of the taxiway at L (the direction of the red arrow), not across the
// shorter connector onto L11.
const l12 = plan(ap, { mode: "arr", flow: "N", runway: "34L", stand: "141", point: "L12L" })[0];
const l12refs = l12?.steps.map((s) => s.ref).filter(Boolean) ?? [];
if (!l12 || l12refs[0] !== "L12" || l12refs[1] !== "L" || l12refs.includes("L11") || l12.steps[0].length < 300) {
  fail(`L12 runout: ${l12?.summary ?? "no route"}`);
}

// T3 arrivals on 34R cross 34L on A15 or A3; they are never routed down J or H.
const t3 = plan(ap, { mode: "arr", flow: "N", runway: "34R", stand: "114", point: "C11L" });
const t3bad = t3.find((o) => o.steps.some((s) => s.ref === "J" || s.ref === "H"));
if (!t3.length || t3bad) fail(`T3 34R uses J/H: ${t3bad?.summary ?? "no route"}`);

// North flow DEP 34R night single-runway option must reach real C1 via A.
const c1Opt = plan(ap, { mode: "dep", flow: "N", runway: "34R", stand: "10", point: "C1" })[0];
if (!c1Opt || c1Opt.entry?.ref !== "C1" || !c1Opt.steps.some((s) => s.ref === "A")) {
  fail(`N DEP 34R C1: ${c1Opt?.summary ?? "no route"}`);
}

// North flow DEP 05 follows ROUTE 5 (A-R-S) / E-S, not D early.
const dep05T1 = plan(ap, { mode: "dep", flow: "N", runway: "05", stand: "10" })[0];
if (!dep05T1 || !dep05T1.steps.some((s) => s.ref === "R") || !dep05T1.steps.some((s) => s.ref === "S")) {
  fail(`N DEP 05 T1 ROUTE 5: ${dep05T1?.summary ?? "no route"}`);
}

// South flow A DEP 16R from T3: never turn from P onto L before M (y < 0).
const sa16rT3 = plan(ap, { mode: "dep", flow: "SA", runway: "16R", stand: "110" });
for (const o of sa16rT3) {
  const earlyL = o.steps.find((s) => s.ref === "L" && s.at[1] < 0);
  if (earlyL || o.missed.length) fail(`SA DEP 16R T3 enters L before M: ${o.summary}`);
}

// South flow A ARR 23: T1 uses R -> G / ROUTE 5 (never H); T2 uses R -> H -> E.
const arr23T1 = plan(ap, { mode: "arr", flow: "SA", runway: "23", stand: "10" });
if (!arr23T1.length || arr23T1.some((o) => o.steps.some((s) => s.ref === "H"))) {
  fail(`SA ARR 23 T1 uses H: ${arr23T1.map((o) => o.summary).join(" | ")}`);
}
const arr23T2 = plan(ap, { mode: "arr", flow: "SA", runway: "23", stand: "61" })[0];
if (!arr23T2 || !arr23T2.steps.some((s) => s.ref === "H") || !arr23T2.steps.some((s) => s.ref === "E")) {
  fail(`SA ARR 23 T2 expects R->H->E: ${arr23T2?.summary ?? "no route"}`);
}

// South flow A ARR 22: T2 north uses K -> R/E; north remote 351 vacates right.
const arr22T2N = plan(ap, { mode: "arr", flow: "SA", runway: "22", stand: "505" });
if (!arr22T2N.some((o) => o.steps.some((s) => s.ref === "K") && o.steps.some((s) => s.ref === "R"))) {
  fail(`SA ARR 22 T2 north 505: ${arr22T2N.map((o) => o.summary).join(" | ")}`);
}
const arr22N351 = plan(ap, { mode: "arr", flow: "SA", runway: "22", stand: "351" })[0];
if (!arr22N351 || arr22N351.exit?.side !== "R") {
  fail(`SA ARR 22 stand 351 expected right exit: ${arr22N351?.summary ?? "no route"}`);
}

// South flow C ARR 16L to T1/T3: never cuts through H before C -> G.
const arr16lT1 = plan(ap, { mode: "arr", flow: "SC", runway: "16L", stand: "10" });
if (!arr16lT1.length || arr16lT1.some((o) => o.steps.some((s) => s.ref === "H"))) {
  fail(`SC ARR 16L T1 uses H: ${arr16lT1.map((o) => o.summary).join(" | ")}`);
}

// South flow C DEP 22 from T2: uses E -> J -> R -> B14 with GP HOLD note.
const dep22T2 = plan(ap, { mode: "dep", flow: "SC", runway: "22", stand: "61" })[0];
if (!dep22T2 || !dep22T2.steps.some((s) => s.ref === "J") || !dep22T2.steps.some((s) => s.ref === "R") || dep22T2.entry?.ref !== "B14") {
  fail(`SC DEP 22 T2 expects E->J->R->B14: ${dep22T2?.summary ?? "no route"}`);
}

// Stitched multi-segment / unshared lead-in stands must end at the stop bar (within 10 m of AD 2.8), not the fork.
const stitchedChecks: [string, [number, number]][] = [
  ["5R", [377.1, -969.0]], ["14", [141.9, -498.5]], ["54", [636.0, 253.8]], ["61", [707.2, -145.4]],
  ["65", [847.6, -388.0]], ["68", [1081.5, -415.5]], ["81", [851.3, 32.1]], ["105F", [-748.9, -1275.5]],
  ["123", [-771.6, -755.4]], ["134", [-763.3, -681.9]], ["901", [-2107.9, -109.6]], ["903", [-2024.9, 9.0]],
];
for (const [ref, adXY] of stitchedChecks) {
  const s = ap.stand(ref);
  const d = s ? Math.hypot(s.x - adXY[0], s.y - adXY[1]) : Infinity;
  if (!s || d > 10) fail(`stitched stand ${ref} expected within 10 m of AD, got ${d.toFixed(1)} m`);
}

// Remote bay 963 only connects via short fillets; fallback must keep it routable.
for (const mode of ["arr", "dep"] as const) {
  const rwy = mode === "arr" ? "34L" : "34R";
  if (!plan(ap, { mode, flow: "N", runway: rwy, stand: "963" }).length) {
    fail(`stand 963 N ${mode} ${rwy}: no route`);
  }
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exitCode = 1;
}
