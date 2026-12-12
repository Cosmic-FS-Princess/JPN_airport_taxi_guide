// Finds routes that wind back on themselves: total heading change within any
// 400 m stretch above 200 deg means the path loops around an island.
import { readFileSync } from "node:fs";
import { Airport } from "../src/airport.ts";
import { plan } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";
import { runWindingLoopCheck } from "../../../src/shared/test-helpers.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/rjtt.json", import.meta.url), "utf8")));
const stands = process.argv.slice(2).length ? process.argv.slice(2) : ["10", "20", "61", "68", "110", "143", "505"];

runWindingLoopCheck({ ap, flows: FLOWS, plan, stands });
