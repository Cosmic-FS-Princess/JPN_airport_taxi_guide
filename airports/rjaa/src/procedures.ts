// Standard taxi logic and AIP operational data for RJAA (Narita), after
// AIP Japan RJAA AD 2.9, 2.18, 2.20, 2.21 and 2.22 (effective 29 Oct 2026).
//
// Departures: the AIP names four standard routes and instructs them by name
// (RJAA AD 2.22 (V)):
//   ROUTE 7  (to 16R) K, S6, C, W, W7 and A
//   ROUTE 8  (to 34L) C, S7, K and A
//   ROUTE 9  (to 16L) A, K, S6, C and B
//   ROUTE 10 (to 34R) A, S, C, S7 and K
// Arrivals are not named in the AIP: the Taxiing Charts show the flow from the
// runway to the apron gateways, and Ramp Control assigns the route from the
// gateway to the stand.
//
// ATC instructions always take precedence.
import type { Group, XY } from "./airport.ts";
import type { Text } from "./i18n.ts";
import { lookupTemplates, type BaseTemplate, type FlowDef, type ProcedureTable } from "../../../src/shared/plan.ts";

export type FlowId = "S" | "N";
export type AircraftId = "std" | "b748" | "a388";
export type Flow = FlowDef<FlowId>;
export type Template = BaseTemplate<FlowId>;
type Table = ProcedureTable<Group, Template>;

export const FLOWS: Flow[] = [
  { id: "S", name: { en: "South wind (16)", ja: "南風運用（16）" }, arr: ["16R", "16L"], dep: ["16L", "16R"] },
  { id: "N", name: { en: "North wind (34)", ja: "北風運用（34）" }, arr: ["34L", "34R"], dep: ["34R", "34L"] },
];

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

// AIP Japan RJAA AD 2.20 §1.4 — Special notice to Airbus A380 (A388) operators
export const A388_RUNWAYS = ["16R", "34L"] as const;
export const A388_ENTRIES: Record<string, readonly string[]> = {
  "16R": ["A1", "A2"],
  "34L": ["A10", "A9"],
};
export const A388_STANDS: ReadonlySet<string> = new Set([
  "15", "26", "45", "46", "54", "66", "67", "68", "96", "191", "192", "231", "232",
  "410", "411", "427", "428", "444", "445", "446", "447", "448", "449", "450",
  "512", "709", "802", "807",
]);
export const A388_GPU_KVA: Record<string, number> = {
  "15": 180, "26": 180, "45": 300, "46": 300, "66": 180, "96": 180, "231": 180, "232": 180,
};

// AIP Japan RJAA AD 2.20 §1.5 — Special notice to Boeing B747-8 operators
export const B748_STANDS: ReadonlySet<string> = new Set([
  "26", "67", "68", "191", "192", "204", "205", "207", "208", "209", "210", "211",
  "231", "232", "410", "411", "422", "423", "424", "425", "426", "427", "428",
  "443", "444", "445", "446", "447", "448", "449", "450", "512",
  "702", "703", "704", "705", "706", "707", "708", "709", "710",
  "801", "802", "803", "804", "805", "806", "807", "808", "902", "903", "904",
]);

export function isStandAllowed(aircraft: AircraftId, ref: string): boolean {
  if (aircraft === "a388") return A388_STANDS.has(ref);
  if (aircraft === "b748") return B748_STANDS.has(ref);
  return true;
}

export function isRunwayAllowed(aircraft: AircraftId, runway: string): boolean {
  return aircraft !== "a388" || (A388_RUNWAYS as readonly string[]).includes(runway);
}

// AIP Japan RJAA AD 2.22 (V) (3)(B) — Designated speedy turn-off exits (BTCL on bold exits)
export const SPEEDY_EXITS: Record<string, readonly string[]> = {
  "16R": ["A6", "A7"],
  "34L": ["A5", "A4"],
  "16L": ["B6", "B7"],
  "34R": ["B4", "B2"],
};

// AIP Japan RJAA AD 2.22 (V) (2)(B) — Published intersection departure remaining lengths (m)
export const INTX_REMAINING_M: Record<string, Record<string, number>> = {
  "16R": { A2: 3610 },
  "34L": { A9: 3620 },
  "16L": { B3: 2150, B2: 2020, B4: 1740 },
  "34R": { B7: 2100, B6: 1860 },
};

// AIP Japan RJAA AD 2.22 (VI) Table 1 — SPID initial fixes and departure frequencies
export const SPID_INFO: Record<string, { fix: string; freq: string }> = {
  "16R": { fix: "ASPEN", freq: "124.2" },
  "34L": { fix: "ARIES (ASTRA for PEDLA)", freq: "124.2" },
  "16L": { fix: "BEAMS", freq: "119.6" },
  "34R": { fix: "BOXER", freq: "119.6" },
};

// AIP Japan RJAA AD 2.20 §2.1 — Ramp Control Area of Competence (121.6 / 121.75 / 118.15 MHz)
const RAMP_11815_GWY = new Set(["W9", "W11", "S1", "S2", "S3", "S4", "Y3", "Y4", "S6", "S7"]);
const RAMP_12175_GWY = new Set(["P1", "P2", "E3", "E4", "E5", "E6", "E7", "U5", "U6", "U7", "U8"]);

export function rampFrequency(standRef: string, gatewayRef?: string): "121.6" | "121.75" | "118.15" {
  if (gatewayRef) {
    const g = gatewayRef.replace(/-/g, "");
    if (RAMP_11815_GWY.has(g)) return "118.15";
    if (RAMP_12175_GWY.has(g)) return "121.75";
    return "121.6";
  }
  const n = parseInt(standRef, 10);
  if ((n >= 31 && n <= 58) || (n >= 66 && n <= 68) || n === 191 || n === 192 || (n >= 410 && n <= 431)) {
    return "118.15";
  }
  if ((n >= 61 && n <= 65) || (n >= 71 && n <= 183) || (n >= 401 && n <= 403) || (n >= 441 && n <= 450)) {
    return "121.75";
  }
  return "121.6";
}

// AIP Japan RJAA AD 2.9 (VDGS) and AD 2.21 (II)(D) (fixed power / APU restriction)
function expandRanges(specs: (string | [number, number])[]): Set<string> {
  const s = new Set<string>();
  for (const item of specs) {
    if (typeof item === "string") s.add(item);
    else for (let n = item[0]; n <= item[1]; n++) s.add(String(n));
  }
  return s;
}

const VDGS_T1 = expandRanges(["11", "12", [14, 17], [22, 27], [31, 38], [41, 47], [51, 56], "57A", "57B", "58A", "58B"]);
const VDGS_T2 = expandRanges([[61, 68], [71, 75], [81, 88], [91, 99]]);
const FIXED_POWER_STANDS = expandRanges([
  "11", "12", [14, 18], [21, 27], [31, 38], [41, 47], [51, 56], "57A", "57B", "58A", "58B",
  [61, 68], [71, 77], [81, 88], [91, 99], [151, 155], [161, 164], "174", "175",
  [201, 204], [206, 212], [221, 226], "231", "232", "410", "411",
]);

export function standVdgs(ref: string): "T1" | "T2" | null {
  if (VDGS_T1.has(ref)) return "T1";
  if (VDGS_T2.has(ref)) return "T2";
  return null;
}

export function hasFixedPower(ref: string): boolean {
  return FIXED_POWER_STANDS.has(ref);
}

// AIP Japan RJAA AD 2.20 §10 — Published Hot Spots (HS1–HS4)
export interface HotSpot {
  id: "HS1" | "HS2" | "HS3" | "HS4";
  at: XY;
  radius: number;
  title: Text;
  notice: Text;
}

export const HOT_SPOTS: readonly HotSpot[] = [
  {
    id: "HS1",
    at: [520, 2251],
    radius: 75,
    title: { en: "HS1 · Holding point B8", ja: "HS1 · 停止位置 B8" },
    notice: {
      en: "Hot Spot HS1 (Holding point B8): Make a slight left turn to join the B8 centerline correctly.",
      ja: "ホットスポット HS1（B8 停止位置）：B8 中心線に正しく乗るため、わずかに左折して進入してください。",
    },
  },
  {
    id: "HS2",
    at: [445, 2260],
    radius: 80,
    title: { en: "HS2 · TWY K (B6–B8 upslope)", ja: "HS2 · 誘導路 K（B6〜B8 上り勾配）" },
    notice: {
      en: "Hot Spot HS2 (TWY K between B6 and B8): Slight upslope — manage taxi speed past B8 so following RWY 16L arrivals are not blocked.",
      ja: "ホットスポット HS2（誘導路 K・B6〜B8 間）：緩やかな上り勾配です。後続の 16L 到着機を妨げないよう B8 通過まで適切な速度を維持してください。",
    },
  },
  {
    id: "HS3",
    at: [475, 1640],
    radius: 170,
    title: { en: "HS3 · K / C / E2 / E3 / P / E3-GWY", ja: "HS3 · K / C / E2 / E3 / P / E3-GWY" },
    notice: {
      en: "Hot Spot HS3 (K / C / E2 / E3 / P / E3-GWY): Complex junction with high wrong-TWY risk (entering K risks head-on traffic from RWY 16L). Do not turn right at E2 when taxiing to RWY 16L via C without ATC authorization.",
      ja: "ホットスポット HS3（K / C / E2 / E3 / P / E3-GWY）：複雑な交差点で誤進入が多発しています（K への誤進入は 16L 離脱機と正面衝突の危険）。C 経由で 16L へ向かう際、管制許可なく E2 を右折しないでください。",
    },
  },
  {
    id: "HS4",
    at: [1125, 430],
    radius: 115,
    title: { en: "HS4 · K / C / S6 / S7 / S6-GWY / S7-GWY", ja: "HS4 · K / C / S6 / S7 / S6-GWY / S7-GWY" },
    notice: {
      en: "Hot Spot HS4 (K / C / S6 / S7 / S6-GWY / S7-GWY): Complex crossover junction — pay extra attention to taxiway signs and markings.",
      ja: "ホットスポット HS4（K / C / S6 / S7 / S6-GWY / S7-GWY）：複雑な交差点です。誘導路標識と路面標示に特に注意してください。",
    },
  },
];

export const templates = (table: Table, rwy: string, group: Group, flow: FlowId): Template[] =>
  lookupTemplates(table, rwy, group, flow);
