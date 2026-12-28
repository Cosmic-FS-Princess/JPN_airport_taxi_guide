// Smoke test: every flow / runway / terminal sample must route, follow the
// published taxiways without skipping any, and not double back on itself.
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan } from "../src/plan.ts";
import { A388_STANDS, B748_STANDS, FLOWS, rampFrequency } from "../src/procedures.ts";
import { angle, crossing, graphLine, maxReversal, revisit } from "../../../src/shared/test-helpers.ts";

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
        const r = maxReversal(graphLine(o.line, mode, ap.stand(ref)!)).degrees;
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

// Node-only stands pinned to their true AIP entry taxiway/taxilane.
const expectedStandEntry: [string, string][] = [
  ["54L", "T"], ["87", "P"], ["100F", "P2"], ["101", "P3"], ["105", "P2"], ["164", "P2"],
  ["191", "T"], ["192", "T"], ["231", "W"], ["231A", "W"], ["231B", "W"], ["231C", "W"], ["232", "W"], ["403", "P"],
  ["421", "S"], ["423", "S"], ["425", "S"], ["426", "S"],
  ["505", "D3"], ["508", "M"], ["509", "M"], ["510", "M"], ["511", "M"], ["512", "M"],
  ["702", "D2"], ["707", "D2"], ["710", "D2"], ["805", "M"], ["808", "M"], ["905", "N3"],
];
for (const [ref, wantRef] of expectedStandEntry) {
  const s = ap.stand(ref);
  const refs = s ? new Set(ap.out[s.entry].map((e) => ap.refs[ap.edgeRef[e]])) : new Set<string>();
  if (!s || !refs.has(wantRef)) {
    failures++;
    console.log(`BAD ENTRY TAXILANE spot ${ref}: want ${wantRef}, got [${[...refs].join(",")}]`);
  }
}
// Stands 231/231A/231B/231C/232 open directly onto W and must depart 16R NW via W without detouring into Q/Q4.
for (const ref of ["231", "231A", "231B", "231C", "232"]) {
  const dep = plan(ap, { mode: "dep", flow: "S", runway: "16R", stand: ref })[0];
  const depRefs = dep?.steps.map((s) => s.ref).filter(Boolean) ?? [];
  if (!dep || depRefs[0] !== "W" || dep.length > 900 || dep.missed.length || depRefs.includes("Q4") || depRefs.includes("Q")) {
    failures++;
    console.log(`BAD W-STAND DEP 16R ${ref}: len=${dep?.length.toFixed(0)} missed=[${dep?.missed}] ${dep?.summary}`);
  }
  const arr = plan(ap, { mode: "arr", flow: "S", runway: "16R", stand: ref })[0];
  const arrRefs = arr?.steps.map((s) => s.ref).filter(Boolean) ?? [];
  if (!arr || arrRefs[arrRefs.length - 1] !== "W" || arr.missed.length) {
    failures++;
    console.log(`BAD W-STAND ARR 16R ${ref}: missed=[${arr?.missed}] ${arr?.summary}`);
  }
}
// Real T1 gates 23/24 sit in T1 (y > -200), not the 600 maintenance apron.
for (const ref of ["23", "24"]) {
  const s = ap.stand(ref);
  if (!s || s.y < -200) { failures++; console.log(`MISPLACED GATE ${ref}: y=${s?.y}`); }
}

// AIP AD 2.8 stands added beyond OSM must exist, attach to their apron taxilane and route cleanly.
const aipAdded: [string, string][] = [
  ["25", "R"],
  ["61R", "T8"], ["62R", "T8"], ["63R", "T8"], ["64R", "T8"],
  ["71R", "P2"], ["72R", "P2"], ["73R", "P2"], ["74R", "P2"], ["76", "P2"], ["77", "P2"],
  ["82R", "P4"], ["84R", "P4"], ["88R", "P3"], ["92R", "T10"],
  ["153", "P2"], ["181", "P1"], ["182", "P1"], ["183", "P1"],
  ["600C", "M"], ["600K", "D2"], ["600L", "D2"], ["600U", "M"], ["701", "D2"],
];
// Stands > 50 m off in OSM must match AIP AD 2.8 stop-bar coordinates and attach to their published taxilane.
const aipFixed: [string, string, [number, number]][] = [
  ["206", "Q", [-458.6, 393.3]],
  ["431", "S", [969.6, 327.0]],
  ["512", "M", [428.2, -1351.7]],
  ["602", "N1", [762.9, -1365.3]],
  ["603", "N1", [685.3, -1380.8]],
];
for (const [ref, wantRef, adXY] of aipFixed) {
  const s = ap.stand(ref);
  const refs = s ? new Set(ap.out[s.entry].map((e) => ap.refs[ap.edgeRef[e]])) : new Set<string>();
  const d = s ? Math.hypot(s.x - adXY[0], s.y - adXY[1]) : Infinity;
  if (!s || d > 5 || !refs.has(wantRef)) {
    failures++;
    console.log(`AIP FIXED STAND ${ref}: want ${wantRef} within 5 m, got d=${d.toFixed(1)} m [${[...refs].join(",")}]`);
  }
}
for (const [ref, wantRef] of aipAdded) {
  const s = ap.stand(ref);
  const refs = s ? new Set(ap.out[s.entry].map((e) => ap.refs[ap.edgeRef[e]])) : new Set<string>();
  if (!s || !refs.has(wantRef)) {
    failures++;
    console.log(`AIP STAND ENTRY ${ref}: want ${wantRef}, got ${s ? `[${[...refs].join(",")}]` : "missing"}`);
    continue;
  }
  for (const f of FLOWS) {
    for (const rwy of f.arr) {
      if (!plan(ap, { mode: "arr", flow: f.id, runway: rwy, stand: ref }).length) {
        failures++; console.log(`AIP STAND ${ref} ${f.id} ARR ${rwy}: no route`);
      }
    }
    for (const rwy of f.dep) {
      if (!plan(ap, { mode: "dep", flow: f.id, runway: rwy, stand: ref }).length) {
        failures++; console.log(`AIP STAND ${ref} ${f.id} DEP ${rwy}: no route`);
      }
    }
  }
}

// 34L arrivals to T1 spots near W-7 must never make a sharp fillet U-turn or loop at W/W8.
for (const ref of ["24", "25", "26", "27", "31", "33"]) {
  const spot = ap.stand(ref)!;
  for (const point of [undefined, "A5R"] as const) {
    const o = plan(ap, { mode: "arr", flow: "N", runway: "34L", stand: ref, point })[0];
    if (!o || !o.gateway) { failures++; console.log(`34L T1 ${ref} ${point ?? "auto"}: missing route/gateway`); continue; }
    const pts = graphLine(o.line, "arr", spot);
    let maxTurn = 0;
    for (let i = 1; i + 1 < pts.length; i++) maxTurn = Math.max(maxTurn, angle(pts[i - 1], pts[i], pts[i + 1]));
    if (maxTurn > 105 || revisit(pts) || crossing(pts)) {
      failures++;
      console.log(`34L T1 ${ref} ${point ?? "auto"}: sharp/loop (${maxTurn.toFixed(1)}°) ${o.summary}`);
    }
    if (!point && o.missed.length) {
      failures++;
      console.log(`34L T1 ${ref} auto: unexpected missed [${o.missed}] ${o.summary}`);
    }
  }
}

// AIP AD 2.20 §1.4 (A388) — runway, entry, stand and movement-area checks across all 28 stands.
const a388Forbidden = new Set([
  "B", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9",
  "F", "F1", "F2", "F3", "F4", "F5", "L",
  "E", "E1", "E2", "E3", "E4", "E5", "U5",
  "P", "P1", "P2", "P3", "P4", "Q", "Q4", "Q5", "Q6", "Q8",
  "W4", "W5", "Y3", "Y4", "M3", "D3", "N1", "N3", "H4",
]);
if (plan(ap, { mode: "arr", flow: "S", runway: "16L", stand: "66", aircraft: "a388" }).length) {
  failures++; console.log("A388 must reject RWY 16L");
}
if (plan(ap, { mode: "dep", flow: "N", runway: "34R", stand: "66", aircraft: "a388" }).length) {
  failures++; console.log("A388 must reject RWY 34R");
}
if (plan(ap, { mode: "arr", flow: "S", runway: "16R", stand: "11", aircraft: "a388" }).length) {
  failures++; console.log("A388 must reject non-approved stand 11");
}
if (plan(ap, { mode: "dep", flow: "S", runway: "16R", stand: "66", point: "A3", aircraft: "a388" }).length) {
  failures++; console.log("A388 must reject non-120m entry A3 on 16R");
}
for (const ref of A388_STANDS) {
  for (const [flow, rwy, lvp] of [["S", "16R", false], ["N", "34L", false], ["S", "16R", true]] as const) {
    for (const mode of ["arr", "dep"] as const) {
      const o = plan(ap, { mode, flow, runway: rwy, stand: ref, lvp, aircraft: "a388" })[0];
      if (!o) { failures++; console.log(`A388 NO ROUTE ${mode} ${rwy} lvp=${lvp} spot ${ref}`); continue; }
      const refs = o.steps.map((s) => s.ref).filter(Boolean);
      const bad = refs.filter((r) => a388Forbidden.has(r));
      if (bad.length) { failures++; console.log(`A388 FORBIDDEN ${mode} ${rwy} spot ${ref}: [${bad}] ${o.summary}`); }
      if (revisit(graphLine(o.line, mode, ap.stand(ref)!))) {
        failures++; console.log(`A388 REVISIT ${mode} ${rwy} lvp=${lvp} spot ${ref}: ${o.summary}`);
      }
      if (ref === "96" && !refs.includes("T9")) {
        failures++; console.log(`A388 Spot 96 must use blue T9 (${mode} ${rwy}): ${o.summary}`);
      }
      if (ref === "709" && !refs.includes("N2")) {
        failures++; console.log(`A388 Spot 709 must use N2 (${mode} ${rwy}): ${o.summary}`);
      }
      if (ref === "15" && !refs.includes("Q7")) {
        failures++; console.log(`A388 Spot 15 must use Q7 (${mode} ${rwy}): ${o.summary}`);
      }
    }
  }
}

// AIP AD 2.20 §1.5 (B747-8) — all 4 runways and 52 approved stands, avoiding hatched & tow-only areas.
const b748Forbidden = new Set(["P", "P1", "P2", "P3", "P4", "T9", "Y3", "Y4", "W5", "Q5", "Q8", "D3", "N1", "M3"]);
for (const badStand of ["11", "15", "66", "96", "150", "442", "601"]) {
  if (plan(ap, { mode: "arr", flow: "S", runway: "16R", stand: badStand, aircraft: "b748" }).length) {
    failures++; console.log(`B748 must reject non-approved stand ${badStand}`);
  }
}
for (const ref of B748_STANDS) {
  for (const [flow, rwy, lvp] of [["S", "16R", false], ["S", "16L", false], ["N", "34L", false], ["N", "34R", false], ["S", "16R", true]] as const) {
    for (const mode of ["arr", "dep"] as const) {
      const o = plan(ap, { mode, flow, runway: rwy, stand: ref, lvp, aircraft: "b748" })[0];
      if (!o) { failures++; console.log(`B748 NO ROUTE ${mode} ${rwy} lvp=${lvp} spot ${ref}`); continue; }
      const refs = o.steps.map((s) => s.ref).filter(Boolean);
      const bad = refs.filter((r) => b748Forbidden.has(r));
      if (bad.length) { failures++; console.log(`B748 FORBIDDEN ${mode} ${rwy} spot ${ref}: [${bad}] ${o.summary}`); }
      if (revisit(graphLine(o.line, mode, ap.stand(ref)!))) {
        failures++; console.log(`B748 REVISIT ${mode} ${rwy} lvp=${lvp} spot ${ref}: ${o.summary}`);
      }
    }
  }
}

// AIP AD 2.20 §6 / §10 / §2.1 / AD 2.22 notices, T9 exclusivity, Y3/Y4 one-way, gateways & Ramp freqs.
for (const f of FLOWS) {
  for (const mode of ["arr", "dep"] as const) {
    for (const rwy of mode === "arr" ? f.arr : f.dep) {
      const o = plan(ap, { mode, flow: f.id, runway: rwy, stand: "96", aircraft: "std" })[0];
      if (!o || o.steps.some((s) => s.ref === "T9")) {
        failures++; console.log(`STD Spot 96 must never use A388-only T9 (${mode} ${rwy}): ${o?.summary}`);
      }
    }
  }
}
for (const ref of ["421", "422", "423", "424", "425"]) {
  const o = plan(ap, { mode: "arr", flow: "N", runway: "34L", stand: ref, aircraft: "std" })[0];
  if (!o || o.steps.some((s) => s.ref === "Y3" || s.ref === "Y4")) {
    failures++; console.log(`Arrival to ${ref} must never enter via one-way Y3/Y4: ${o?.summary}`);
  }
}
const noticeChecks: [string, Parameters<typeof plan>[1], RegExp][] = [
  ["A388 W/R/S1 90m sep", { mode: "arr", flow: "S", runway: "16R", stand: "26", aircraft: "a388" }, /90 m/],
  ["A388 Spot 96 blue T9", { mode: "arr", flow: "S", runway: "16R", stand: "96", aircraft: "a388" }, /Taxilane T9/],
  ["B748 K fence 10.5m", { mode: "dep", flow: "N", runway: "34R", stand: "67", aircraft: "b748" }, /10\.5 m/],
  ["P1 <36m limit", { mode: "arr", flow: "S", runway: "16L", stand: "181", aircraft: "std" }, /< 36 m/],
  ["GP HOLD on L/B9", { mode: "dep", flow: "N", runway: "34R", stand: "444", point: "B9", aircraft: "std" }, /GP HOLD/],
  ["HS1 at B8", { mode: "dep", flow: "N", runway: "34R", stand: "61", aircraft: "std" }, /Hot Spot HS1/],
  ["HS2 on 16L B6", { mode: "arr", flow: "S", runway: "16L", stand: "61", point: "B6R", aircraft: "std" }, /Hot Spot HS2/],
  ["HS3 at E2/E3", { mode: "dep", flow: "S", runway: "16L", stand: "61", aircraft: "std" }, /Hot Spot HS3/],
  ["HS4 at S6/S7", { mode: "dep", flow: "N", runway: "34L", stand: "150", aircraft: "std" }, /Hot Spot HS4/],
  ["LVP ILS Critical Area", { mode: "arr", flow: "S", runway: "16R", stand: "61", lvp: true, aircraft: "std" }, /ILS CRITICAL AREA/],
];
for (const [label, req, re] of noticeChecks) {
  const o = plan(ap, req)[0];
  const joined = (o?.notices ?? []).map((n) => n.text.en).join("\n");
  if (!o || !re.test(joined)) {
    failures++; console.log(`MISSING NOTICE [${label}]: got ${joined || "none"}`);
  }
}
const gwySet = new Set((ap.data.gateways ?? []).map((g) => g.r));
for (const wantGwy of ["W6", "W7", "W8", "W9", "W11", "P1", "P2", "U5", "U6", "U7", "U8", "S6", "S7", "H1", "H2", "H3", "H4"]) {
  if (!gwySet.has(wantGwy)) { failures++; console.log(`MISSING AIP GATEWAY ${wantGwy}`); }
}
for (const [standRef, gwyRef, wantFreq] of [
  ["11", "W6", "121.6"],
  ["45", "S1", "118.15"],
  ["66", "S7", "118.15"],
  ["61", "E6", "121.75"],
  ["444", "U6", "121.75"],
  ["709", "H2", "121.6"],
] as const) {
  if (rampFrequency(standRef, gwyRef) !== wantFreq) {
    failures++; console.log(`BAD RAMP FREQ ${standRef}/${gwyRef}: got ${rampFrequency(standRef, gwyRef)}, want ${wantFreq}`);
  }
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exitCode = 1;
} else {
  console.log(`all ${FLOWS.length * 2} flow/runway pairs + ${flowChecks.length} AIP chart checks + A388 (${A388_STANDS.size} stands) + B747-8 (${B748_STANDS.size} stands) + AD notices pass`);
}
