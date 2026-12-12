// Finds routes that revisit a junction or cross themselves.
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";
import { runRevisitLoopCheck } from "../../../src/shared/test-helpers.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/roah.json", import.meta.url), "utf8")));
const stands = process.argv.slice(2).length ? process.argv.slice(2) : ap.data.stands.map((s) => s.ref);

if (runRevisitLoopCheck({ label: "ROAH", ap, flows: FLOWS, plan, stands, depHalfOnly: true, filterStandSide: true })) {
  process.exitCode = 1;
}
