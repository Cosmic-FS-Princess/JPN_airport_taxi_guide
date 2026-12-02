// Standard taxi logic for RJTT, after Kono_Hana,
// "Tokyo International (Haneda) departure & arrival taxi overview"
// (bilibili opus 780986004248985619) and AIP Japan RJTT AD 2.20.
// `via` is the ordered list of taxiways after vacating / before lining up.
// ATC instructions always take precedence.
import type { Group } from "./airport.ts";
import type { Text } from "./i18n.ts";

export type FlowId = "N" | "SA" | "SC";
export interface Flow {
  id: FlowId;
  name: Text;
  arr: string[];
  dep: string[];
}
export const FLOWS: Flow[] = [
  { id: "N", name: { en: "North flow", ja: "北風運用" }, arr: ["34L", "34R"], dep: ["34R", "05"] },
  { id: "SA", name: { en: "South flow · Bay", ja: "南風運用 · 好天時" }, arr: ["22", "23"], dep: ["16L", "16R"] },
  { id: "SC", name: { en: "South flow · City", ja: "南風運用 · 都心ルート" }, arr: ["16L", "16R"], dep: ["16R", "22"] },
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
  /** only for stands whose parsed number is inside one of these inclusive ranges */
  stands?: [number, number][];
}
type Table = Record<string, Partial<Record<Group, Template[]>>>;

// Stand ranges (non-numeric stands are mapped in plan.ts: VN/VS -> 400, RU/WA -> 700).
const T1_MAIN: [number, number][] = [[1, 34], [201, 214]];
const T1_NORTH_B: [number, number][] = [[351, 366]];
const T2_NORTH: [number, number][] = [[47, 55], [301, 344], [400, 402], [501, 509]];
const T2_SOUTH: [number, number][] = [[56, 84], [601, 810]];
const T2_EJ: [number, number][] = [[53, 84], [601, 810]];
const T2_SOUTH_R: [number, number][] = [[69, 73], [601, 712]];

const GP_HOLD_NOTE: Text = {
  en: "Do not pass the GP HOLD line without clearance",
  ja: "許可なく GP HOLD ラインを越えないこと",
};
const NIGHT_C1_NOTE: Text = {
  en: "Night: Runway C single-runway operation via A to C1",
  ja: "夜間 C 滑走路単独運用時 · A 経由で C1 へ",
};
const SA_T3_P_NOTE: Text = {
  en: "Do not turn from P onto L before M (keeps clear of 22 arrivals)",
  ja: "M より手前で P から L に入らないこと（22 到着機を避けるため）",
};

export const ARRIVALS: Table = {
  "34L": {
    T1: [
      { via: ["W"], side: "R", stands: T1_MAIN },
      { via: ["A"], side: "R", stands: T1_MAIN },
      { via: [], side: "R", stands: T1_NORTH_B, note: { en: "North remote stands (351–366)", ja: "北側スポット（351–366）" } },
    ],
    T2: [
      { via: ["A", "J", "R"], side: "R", stands: T2_NORTH },
      { via: ["A", "J", "E"], side: "R" },
      { via: ["A", "H"], side: "R", stands: T2_SOUTH, note: { en: "Stands on the south side of T2", ja: "T2 南側スポット" } },
    ],
    T3: [{ via: [], side: "L", note: { en: "Turn left off the runway straight onto the T3 apron", ja: "左に離脱してそのまま T3 エプロンへ" } }],
  },
  "34R": {
    // T1 arrivals: north side via C -> K -> W/A, south side via C -> G -> W/A
    T1: [
      { via: ["C", "K", "W"], side: "L" },
      { via: ["C", "K", "A"], side: "L" },
      { via: ["C", "G", "W"], side: "L" },
      { via: ["C", "G", "A"], side: "L" },
    ],
    T2: [{ via: ["C"], side: "L" }],
    T3: [
      { via: ["C", "K", "A15"], side: "L", note: { en: "Cross 34L on A15", ja: "A15 で 34L を横断" } },
      { via: ["C", "G", "A3"], side: "L", note: { en: "Cross 34L on A3", ja: "A3 で 34L を横断" } },
    ],
  },
  "22": {
    // Landing on 22: T1 turns off left via M, L and crosses 16R on L11 / L9 / L6 / L4;
    // T2 turns off left via B, L15, A15, K -> E or R (T2 south may also use M, L -> L4 -> H).
    T1: [
      { via: ["M", "L", "L11"], side: "L", stands: T1_MAIN, strict: true, note: { en: "Cross 16R on L11", ja: "L11 で 16R を横断" } },
      { via: ["M", "L", "L9"], side: "L", stands: T1_MAIN, strict: true, note: { en: "Cross 16R on L9", ja: "L9 で 16R を横断" } },
      { via: ["M", "L", "L6"], side: "L", stands: T1_MAIN, strict: true, note: { en: "Cross 16R on L6", ja: "L6 で 16R を横断" } },
      { via: ["M", "L", "L4"], side: "L", stands: T1_MAIN, strict: true, note: { en: "Cross 16R on L4", ja: "L4 で 16R を横断" } },
      { via: [], side: "R", stands: T1_NORTH_B, note: { en: "Turn right onto T/Q for north remote stands", ja: "右に離脱して北側スポット（351–366）へ" } },
    ],
    T2: [
      { via: ["B", "L15", "A15", "K", "E"], side: "L", strict: true, note: { en: "Cross 16R on L15/A15, then via K and E", ja: "L15/A15 で 16R を横断後、K・E 経由" } },
      { via: ["B", "L15", "A15", "K", "R"], side: "L", strict: true, stands: T2_NORTH, note: { en: "Cross 16R on L15/A15, then via K and R", ja: "L15/A15 で 16R を横断後、K・R 経由" } },
      { via: ["M", "L", "L4", "H"], side: "L", strict: true, stands: T2_SOUTH, note: { en: "T2 south side · cross 16R on L4, then via H", ja: "T2 南側 · L4 で 16R を横断後、H 経由" } },
    ],
    T3: [
      { via: ["M", "L"], side: "L", stands: [[101, 134]] },
      { via: [], side: "L", note: { en: "T3 north-wing stands", ja: "T3 北ウイングのスポット" } },
    ],
  },
  "23": {
    // Landing on 23: cross the bridge on R (ROUTE 5 = S-R-A).
    // T1 via R, G, A/W or ROUTE 5 (S-R-A); T2 via R, H, E; T3 via R, G, A3 or ROUTE 5, A3.
    T1: [
      { via: ["R", "G", "W"], strict: true, note: { en: "Via R, G and W", ja: "R・G・W 経由" } },
      { via: ["R", "G", "A"], strict: true, note: { en: "Via R, G and A", ja: "R・G・A 経由" } },
      { via: ["R", "A"], strict: true, note: { en: "Via ROUTE 5 (S–R–A)", ja: "ROUTE 5（S–R–A）経由" } },
    ],
    T2: [
      { via: ["R", "H", "E"], strict: true, stands: [[47, 68], [81, 84], [301, 344], [400, 402], [501, 509]] },
      { via: ["R", "H"], strict: true, stands: [[69, 73]] },
      { via: ["R"], strict: true, stands: [[601, 810]], note: { en: "East maintenance area via R", ja: "東側整備地区 · R 経由" } },
    ],
    T3: [
      { via: ["R", "G", "A3", "L3"], strict: true, note: { en: "Via R, G and cross 16R on A3", ja: "R・G 経由、A3 で 16R を横断" } },
      { via: ["R", "A", "A3", "L3"], strict: true, note: { en: "Via ROUTE 5 (S–R–A), cross 16R on A3", ja: "ROUTE 5（S–R–A）経由、A3 で 16R を横断" } },
    ],
  },
  "16L": {
    T1: [
      { via: ["C", "G", "W"], side: "R" },
      { via: ["C", "G", "A"], side: "R" },
    ],
    T2: [{ via: ["C"], side: "R" }],
    T3: [{ via: ["C", "G", "A3"], side: "R", strict: true, note: { en: "Cross 16R on A3", ja: "A3 で 16R を横断" } }],
  },
  "16R": {
    T1: [{ via: [], side: "L", note: { en: "Turn left off the runway straight onto the apron", ja: "左に離脱してそのままエプロンへ" } }],
    T2: [
      { via: ["A", "H", "E"], side: "L", strict: true, stands: [[47, 68], [81, 84], [301, 344], [400, 402], [501, 509], [601, 810]] },
      { via: ["A", "H"], side: "L", strict: true, stands: [[69, 73]] },
    ],
    T3: [{ via: [], side: "R", note: { en: "Turn right off the runway straight onto the T3 apron", ja: "右に離脱してそのまま T3 エプロンへ" } }],
  },
};

export const DEPARTURES: Table = {
  "34R": {
    T1: [
      { via: ["H", "C"], entry: "C2" },
      { via: ["A", "C1"], entry: "C1", note: NIGHT_C1_NOTE },
    ],
    T2: [{ via: ["C"], entry: "C2" }],
    T3: [
      { via: ["L", "L4", "H", "C"], entry: "C2", note: { en: "Cross 34L on L4, then via H and C", ja: "L4 で 34L を横断後、H・C 経由" } },
      { via: ["L", "L3", "A", "C1"], entry: "C1", note: NIGHT_C1_NOTE },
    ],
  },
  "05": {
    // AIP RJTT AD 2.20 1.11: ROUTE 5 to RWY 05 = TWY A-R-S.
    T1: [
      { via: ["W", "A", "R", "S"], entry: "D1", stands: T1_MAIN, note: { en: "Join ROUTE 5 (A–R–S)", ja: "ROUTE 5（A–R–S）に合流" } },
      { via: ["H", "R", "S"], entry: "D1", note: { en: "Join ROUTE 5 (R–S) via H", ja: "H 経由で ROUTE 5（R–S）に合流" } },
    ],
    T2: [
      { via: ["E", "S"], entry: "D1" },
      { via: ["R", "S"], entry: "D1", stands: T2_SOUTH_R, note: { en: "T2 south side · join ROUTE 5 (R–S)", ja: "T2 南側 · ROUTE 5（R–S）に合流" } },
    ],
    T3: [{ via: ["L", "L3", "A", "R", "S"], entry: "D1", note: { en: "Cross 34L on L3, then join ROUTE 5 (A–R–S)", ja: "L3 で 34L を横断後 ROUTE 5（A–R–S）に合流" } }],
  },
  "16L": {
    T1: [
      { via: ["W", "K", "C14"], entry: "C14", stands: T1_MAIN },
      { via: ["K", "C14"], entry: "C14", stands: T1_NORTH_B },
    ],
    T2: [
      { via: ["C", "C13"], entry: "C13" },
      { via: ["C", "C12"], entry: "C12", note: { en: "C12 available on request", ja: "C12 はリクエスト可" } },
    ],
    T3: [{ via: ["L15", "A15", "K", "C14"], entry: "C14", note: { en: "Cross 34L on L15, then via A15 and K (stay on P until M)", ja: "L15 で 34L を横断後、A15・K 経由（M まで P を走行）" } }],
  },
  "16R": {
    T1: [
      { via: ["A", "A14"], entry: "A14", stands: T1_MAIN },
      { via: ["A14"], entry: "A14", stands: T1_NORTH_B },
    ],
    T2: [
      { via: ["E", "J", "A14"], entry: "A14", stands: T2_EJ },
      { via: ["R", "J", "A14"], entry: "A14", stands: T2_NORTH, note: { en: "T2 north side", ja: "T2 北側" } },
    ],
    T3: [
      { via: ["P", "M", "L", "L14"], entry: "L14", flows: ["SA"], note: SA_T3_P_NOTE },
      { via: ["P", "B", "L15"], entry: "L15", flows: ["SA"], note: SA_T3_P_NOTE },
      { via: ["L", "L14"], entry: "L14", flows: ["SC"] },
      { via: ["P", "B", "L15"], entry: "L15", flows: ["SC"] },
    ],
  },
  "22": {
    T1: [{ via: ["B", "B13"], entry: "B13", note: GP_HOLD_NOTE }],
    T2: [
      { via: ["E", "J", "R", "B14"], entry: "B14", stands: T2_SOUTH, note: GP_HOLD_NOTE },
      { via: ["R", "B14"], entry: "B14", stands: T2_NORTH, note: GP_HOLD_NOTE },
    ],
    T3: [
      {
        via: ["L15", "A15", "B"],
        entry: "B14",
        note: {
          en: "Cross 16R on L15 · do not pass the GP HOLD line without clearance",
          ja: "L15 で 16R を横断 · 許可なく GP HOLD ラインを越えないこと",
        },
      },
    ],
  },
};

export function templates(table: Table, rwy: string, group: Group, flow: FlowId): Template[] {
  const list = (table[rwy]?.[group] ?? []).filter((t) => !t.flows || t.flows.includes(flow));
  return list.length ? list : [{ via: [], note: { en: "No published route; shortest path used", ja: "標準ルートなし · 最短経路を使用" } }];
}

/**
 * Arrival exits that are taxied to the end of their own taxiway before turning
 * off, instead of taking the first connector.
 * L12 is the rapid exit from 34L for the T3 apron: it runs north-west past the
 * L11 junction and loops back south onto L. Leaving it at L11 cuts across the
 * loop, so the L12 clearance is flown in the direction of the exit pavement
 * (north-west) until the taxiway ends at L.
 */
export const EXIT_RUNOUT = new Set(["L12"]);
