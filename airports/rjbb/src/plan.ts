// Turns a user selection into one routed option per published template for RJBB.
import type { Airport } from "./airport.ts";
import { ARRIVALS, DEPARTURES, templates, type FlowId, type Template } from "./procedures.ts";
import { planStandard, type BasePlanOption, type BasePlanRequest } from "../../../src/shared/plan.ts";

export type PlanRequest = BasePlanRequest<FlowId>;
export type PlanOption = BasePlanOption<Template>;
export { bestIndex, exitKey } from "../../../src/shared/plan.ts";

export const MIN_EXIT_S = 1500;
const LIKELY_EXIT_S = 2100;

export function plan(ap: Airport, req: PlanRequest): PlanOption[] {
  return planStandard(ap, req, {
    minExitS: MIN_EXIT_S,
    likelyExitS: LIKELY_EXIT_S,
    templates: (mode, rwy, group, flow) => templates(mode === "arr" ? ARRIVALS : DEPARTURES, rwy, group, flow),
    parseStandRef: (ref) => (ref === "V1" ? 13 : parseInt(ref, 10)),
    excludeStopEnd: true,
  });
}
