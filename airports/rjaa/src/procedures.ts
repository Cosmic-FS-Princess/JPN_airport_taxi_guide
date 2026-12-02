// Standard taxi logic for RJAA (Narita), after AIP Japan RJAA AD 2.22 (V)
// "Standard Taxiing Routes" and the Taxiing Charts (RJAA AD 2.20).
//
// Departures: the AIP names four standard routes and instructs them by name
// (RJAA AD 2.22 (V), AIP effective 3 Sep 2026):
//   ROUTE 7  (to 16R) K, S6, C, W, W7 and A
//   ROUTE 8  (to 34L) C, S7, K and A
//   ROUTE 9  (to 16L) A, K, S6, C and B
//   ROUTE 10 (to 34R) A, S, C, S7 and K
// Arrivals are not named in the AIP: the Taxiing Charts show the flow from the
// runway to the apron gateways, and Ramp Control assigns the route from the
// gateway to the stand.
//
// ATC instructions always take precedence.
import type { Group } from "./airport.ts";
import type { Text } from "./i18n.ts";

export type FlowId = "S" | "N";
export interface Flow {
  id: FlowId;
  name: Text;
  arr: string[];
  dep: string[];
}
export const FLOWS: Flow[] = [
  { id: "S", name: { en: "South wind (16)", ja: "南風運用（16）" }, arr: ["16R", "16L"], dep: ["16L", "16R"] },
  { id: "N", name: { en: "North wind (34)", ja: "北風運用（34）" }, arr: ["34L", "34R"], dep: ["34R", "34L"] },
];

export interface Template {
  via: string[];
  /** departure: runway entry / holding point taxiway */
  entry?: string;
  note?: Text;
  /** arrival: recommended turn-off side */
  side?: "L" | "R";
  flows?: FlowId[];
  /** the published taxiways must be flown even when a direct line is shorter */
  strict?: boolean;
  /** arrival: only for stands whose number is inside one of these inclusive ranges */
  stands?: [number, number][];
}
type Table = Record<string, Partial<Record<Group, Template[]>>>;

// Arrivals: the Taxiing Charts (RJAA AD 2.20 §2.3, 2.5, 2.7, 2.9, 2.11) define
// the one-way flow from the runway exits to the apron gateways (enforced in
// plan.ts). Only the runway-side trunk is pinned in `via` so stands on any
// apron join from the nearest published gateway without backtracking.
export const ARRIVALS: Table = {
  "16R": {
    T1: [{ via: ["A"], side: "L" }],
    T2: [{ via: ["A"], side: "L" }],
    T3: [{ via: ["A"], side: "L" }],
  },
  "34L": {
    T1: [{ via: ["W"], side: "R" }],
    T2: [{ via: ["W"], side: "R" }],
    T3: [{ via: ["W"], side: "R" }],
  },
  "16L": {
    T1: [{ via: ["K"], side: "R" }],
    T2: [{ via: ["K"], side: "R" }],
    T3: [{ via: ["K"], side: "R" }],
  },
  "34R": {
    T1: [{ via: ["B", "C"], side: "L" }],
    T2: [{ via: ["B", "C"], side: "L" }],
    T3: [{ via: ["B", "C"], side: "L" }],
  },
};

// Departures: AIP Japan RJAA AD 2.22 (V) standard departure routes (ROUTE 7–10)
// and Taxiing Charts (RJAA AD 2.20 §2.4, 2.6, 2.8, 2.10, 2.12). Full corridor
// directions and S6/S7 crossovers are enforced per chart in plan.ts; `via`
// holds the segments every stand in the terminal group genuinely traverses.
export const DEPARTURES: Table = {
  "16R": {
    T1: [{ via: ["A"], entry: "A1", note: { en: "ROUTE 7 · K, S6, C, W, W7, A · full length at A1", ja: "ROUTE 7 · K, S6, C, W, W7, A · A1 で全長離陸" } }],
    T2: [{ via: ["A"], entry: "A1", note: { en: "ROUTE 7 · K, S6, C, W, W7, A · full length at A1", ja: "ROUTE 7 · K, S6, C, W, W7, A · A1 で全長離陸" } }],
    T3: [{ via: ["K", "C", "W", "W7", "A"], entry: "A1", note: { en: "ROUTE 7 · K, S6, C, W, W7, A · full length at A1", ja: "ROUTE 7 · K, S6, C, W, W7, A · A1 で全長離陸" } }],
  },
  "34L": {
    T1: [{ via: ["A"], entry: "A10", note: { en: "ROUTE 8 · C, S7, K, A · full length at A10", ja: "ROUTE 8 · C, S7, K, A · A10 で全長離陸" } }],
    T2: [{ via: ["A"], entry: "A10", note: { en: "ROUTE 8 · C, S7, K, A · full length at A10", ja: "ROUTE 8 · C, S7, K, A · A10 で全長離陸" } }],
    T3: [{ via: ["C", "S7", "K", "A"], entry: "A10", note: { en: "ROUTE 8 · C, S7, K, A · full length at A10", ja: "ROUTE 8 · C, S7, K, A · A10 で全長離陸" } }],
  },
  "16L": {
    T1: [{ via: ["C", "B"], entry: "B1", note: { en: "ROUTE 9 · A, K, S6, C, B · full length at B1", ja: "ROUTE 9 · A, K, S6, C, B · B1 で全長離陸" } }],
    T2: [{ via: ["C", "B"], entry: "B1", note: { en: "ROUTE 9 · A, K, S6, C, B · full length at B1", ja: "ROUTE 9 · A, K, S6, C, B · B1 で全長離陸" } }],
    T3: [{ via: ["C", "B"], entry: "B1", note: { en: "ROUTE 9 · A, K, S6, C, B · full length at B1", ja: "ROUTE 9 · A, K, S6, C, B · B1 で全長離陸" } }],
  },
  "34R": {
    T1: [{ via: ["C", "S7", "K"], entry: "B8", note: { en: "ROUTE 10 · A, S, C, S7, K · full length at B8", ja: "ROUTE 10 · A, S, C, S7, K · B8 で全長離陸" } }],
    T2: [{ via: ["K"], entry: "B8", note: { en: "ROUTE 10 · A, S, C, S7, K · full length at B8", ja: "ROUTE 10 · A, S, C, S7, K · B8 で全長離陸" } }],
    T3: [{ via: ["K"], entry: "B8", note: { en: "ROUTE 10 · A, S, C, S7, K · full length at B8", ja: "ROUTE 10 · A, S, C, S7, K · B8 で全長離陸" } }],
  },
};

/**
 * Low-visibility operations (AIP RJAA AD 2.20 §2.11/2.12 and AD 2.22 III/IV):
 * CAT II/III taxi routes are published for runway 16R: departures stay on W
 * to A1/A2 (no A south of A2), and arrivals vacate via A7–A10 (A6 lights off).
 */
export const LVP = {
  runway: "16R",
  exits: ["A7", "A8", "A9", "A10"],
  entries: ["A1", "A2"],
};

export const LVP_DEP_NOTE: Text = {
  en: "CAT II/III (LVP) · K, S6, C, W · depart via A1/A2",
  ja: "CAT II/III（低視程）· K, S6, C, W · A1/A2 から離陸",
};

export function templates(table: Table, rwy: string, group: Group, flow: FlowId): Template[] {
  const list = (table[rwy]?.[group] ?? []).filter((t) => !t.flows || t.flows.includes(flow));
  return list.length ? list : [{ via: [], note: { en: "No published route; shortest path used", ja: "標準ルートなし · 最短経路を使用" } }];
}

/**
 * Arrival exits that are taxied to the end of their own taxiway before turning
 * off, instead of taking the first connector. Narita's normal turn-offs (A6/A7
 * on runway A, B6/B7 on runway B) are short connectors, so this is empty.
 */
export const EXIT_RUNOUT = new Set<string>();
