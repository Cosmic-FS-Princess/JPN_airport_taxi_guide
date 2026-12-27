// Turns a user selection into one routed option per published template for RJAA.
import { dist, type Airport, type XY } from "./airport.ts";
import {
  A388_ENTRIES,
  A388_GPU_KVA,
  ARRIVALS,
  DEPARTURES,
  HOT_SPOTS,
  LVP,
  LVP_DEP_NOTE,
  SPID_INFO,
  hasFixedPower,
  isRunwayAllowed,
  isStandAllowed,
  rampFrequency,
  standVdgs,
  templates,
  type AircraftId,
  type FlowId,
  type Template,
} from "./procedures.ts";
import {
  buildArrivalOption,
  buildDepartureOption,
  exitKey,
  filterByStand,
  finalizeOptions,
  standLeadLine,
  type BasePlanOption,
  type BasePlanRequest,
  type RouteNotice,
} from "../../../src/shared/plan.ts";
import { route, steps, type RouteRequest, type RouteResult, type RouterHooks } from "../../../src/shared/router.ts";
import type { Text } from "./i18n.ts";

export interface PlanRequest extends BasePlanRequest<FlowId> {
  /** low-visibility (CAT II/III) operations */
  lvp?: boolean;
  /** aircraft movement profile: standard, B747-8, or A380 (A388) */
  aircraft?: AircraftId;
}
export type PlanOption = BasePlanOption<Template>;
export { bestIndex, exitKey } from "../../../src/shared/plan.ts";

type Gateway = { r: string; p: XY; n?: number };

// AIP Japan RJAA AD 2.20 Taxiing Charts (§2.3–§2.12, eff. 29 Oct 2026):
// S6 (y ≈ 390) and S7 (y ≈ 475) divide the C/K parallel corridor into South
// (C2/K2 HOLD) and North (E2–E8, C1/K1 HOLD) halves whose one-way directions
// flip across the crossover and reverse between South wind (16) and North wind (34).
const SPLIT_S6 = 390;
const SPLIT_S7 = 475;
const APRON_LOCAL_RADIUS = 650;
const APRON_LOCAL_PENALTY = 2.5;
const WRONG_FLOW = 10;
const WRONG_CROSSOVER = 6;
const AVOID_OUTER = 12;
const RESTRICTED = Infinity;
const OUTER_TAXIWAYS = new Set(["A", "W", "C", "K", "B"]);

// Hatched / prohibited taxiways from AD 2.20 Movement Area Charts (pages 34–35).
const A388_FORBIDDEN_REFS = new Set([
  "B", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9",
  "F", "F1", "F2", "F3", "F4", "F5", "L",
  "E", "E1", "E2", "E3", "E4", "E5", "U5",
  "P", "P1", "P2", "P3", "P4",
  "Q", "Q4", "Q5", "Q6", "Q8",
  "W4", "W5", "Y3", "Y4",
  "M3", "D3", "N1", "N3", "H4",
]);
const B748_FORBIDDEN_REFS = new Set([
  "P", "P1", "P2", "P3", "P4",
  "T9", "Y3", "Y4", "W5", "Q5", "Q8",
  "D3", "N1", "M3", // D3 and N1 (D2–D3) require towing; M3 leads only to D3/hatched apron
]);
const A388_FORBIDDEN_GWY = new Set(["W4", "W5", "W5N", "P1", "P2", "E3", "E4", "E5", "E6", "E7", "U5", "M3", "H4", "Y3", "Y4"]);
const B748_FORBIDDEN_GWY = new Set(["W5", "W5N", "P1", "P2", "E3", "E4", "E5", "E6", "E7", "M3", "Y3", "Y4"]);

// Interior apron taxilanes that through-traffic must not cut across.
// Excludes S6/S7 (main C↔K crossovers) and S south of S1 (y < -950, ROUTE 10 A→S→C).
const isApronLocal = (ref: string, my: number) =>
  ref === "T" || ref === "P" || ref === "R" || ref === "Q" ||
  /^(?:T|P|Q)\d+$/.test(ref) || (ref === "S" && my > -950);

function isEdgeRestricted(
  aircraft: AircraftId,
  mode: "arr" | "dep",
  name: string,
  mx: number,
  my: number,
  dx: number,
): boolean {
  // AD 2.20 §6.6: Taxilane T9 is A380-only (for Spot 96).
  if (name === "T9" && aircraft !== "a388") return true;
  // AD 2.20 §6.5: Y3/Y4-GWY are one-way apron (S) -> C TWY only, wingspan < 36 m.
  if (name === "Y3" || name === "Y4") {
    if (aircraft !== "std" || mode === "arr" || dx < 0) return true;
  }
  if (aircraft === "a388") {
    if (A388_FORBIDDEN_REFS.has(name)) return true;
    if ((name === "K" || name === "C") && my > 1135) return true;
    if (name === "U" && my > 1170) return true;
    if (name === "T3" && mx < 332) return true;
    if (name === "T8" && my > 602) return true;
    if (name === "T10" && my > 545) return true;
    if (name === "M" && (my > -1335 || my < -2295)) return true;
    if (name === "D2" && mx > 545 && my > -1965) return true;
    if (name === "E6" && mx < 935) return true;
    if (name === "E7" && mx < 1020) return true;
  } else if (aircraft === "b748") {
    if (B748_FORBIDDEN_REFS.has(name)) return true;
    if (name === "T3" && mx < 332) return true;
    if (name === "T8" && my > 525) return true;
    if (name === "T10" && my > 545) return true;
    if (name === "M" && my > -1335) return true;
    if (name === "E6" && mx < 935) return true;
    if (name === "E7" && mx < 1020) return true;
  }
  return false;
}

function isGatewayAllowed(aircraft: AircraftId, mode: "arr" | "dep", gwyRef: string): boolean {
  const g = gwyRef.replace(/-/g, "");
  if ((g === "Y3" || g === "Y4") && (mode === "arr" || aircraft !== "std")) return false;
  if (aircraft === "a388") return !A388_FORBIDDEN_GWY.has(g);
  if (aircraft === "b748") return !B748_FORBIDDEN_GWY.has(g);
  return true;
}

function naritaRouter(
  mode: "arr" | "dep",
  runway: string,
  lvp: boolean,
  aircraft: AircraftId,
  standRef: string,
  point?: string,
): RouterHooks {
  const allowOuterL = aircraft !== "a388" && (
    (mode === "dep" && runway === "34R" && point === "B9") ||
    (mode === "arr" && runway === "16L" && point === "B9L")
  );
  return {
    reportAllUnusedVia: true,
    edgeMultiplier: (ap, req) => {
      const xy = ap.xy;
      const dStart = new Float64Array(xy.length);
      const dGoal = new Float64Array(xy.length);
      for (let i = 0; i < xy.length; i++) {
        dStart[i] = dist(xy[i], xy[req.start]);
        dGoal[i] = dist(xy[i], xy[req.goal]);
      }
      // On A/W/C/K/B, local y increases strictly from SE (34L/34R) to NW (16R/16L).
      const nwOnly = (dy: number) => (dy < -0.5 ? WRONG_FLOW : 1);
      const seOnly = (dy: number) => (dy > 0.5 ? WRONG_FLOW : 1);

      return (from, to, ref) => {
        const name = ap.refs[ref];
        const mx = (xy[from][0] + xy[to][0]) / 2;
        const my = (xy[from][1] + xy[to][1]) / 2;
        const dx = xy[to][0] - xy[from][0];
        const dy = xy[to][1] - xy[from][1];
        if (!name) {
          // Block the unnamed T10<->T9 lead-in connector for A388 so Spot 96 routes exclusively via T9.
          if (aircraft === "a388" && standRef === "96" && mx > 665 && mx < 700 && my > 755 && my < 795) {
            return RESTRICTED;
          }
          // Block unnamed apron connectors inside hatched A388/B748 aprons.
          if (aircraft === "a388" && (my > 1250 || (mx < -560 && my > 110 && my < 740))) return RESTRICTED;
          return 1;
        }
        if (isEdgeRestricted(aircraft, mode, name, mx, my, dx)) return RESTRICTED;

        let m = 1;
        // Prefer standard S-gateways over <36 m-only Y3/Y4 unless explicitly shorter.
        if (name === "Y3" || name === "Y4") m *= 3;

        if (
          !(aircraft === "a388" && name === "T9") &&
          isApronLocal(name, my) &&
          dStart[to] > APRON_LOCAL_RADIUS &&
          dGoal[to] > APRON_LOCAL_RADIUS
        ) {
          m *= APRON_LOCAL_PENALTY;
        }
        // Keep through-traffic out of the 441–450 satellite apron (U) and eastern bypass (L/F4/F5).
        if (name === "U" && dStart[to] > 500 && dGoal[to] > 500) m *= 6;
        if (!allowOuterL && (name === "L" || name === "F4" || name === "F5")) m *= AVOID_OUTER;

        if (mode === "arr" && runway === "16R") {
          // Charts 2.3 & 2.11: W NW; K NW south of S7; S7 → C NW north of S7; C south of S7 unused.
          if (name === "W") m *= nwOnly(dy);
          else if (name === "A") {
            if (lvp && my > -1180) m *= 15; // CAT II/III: A6 off, vacate A7–A10 only
            else if (!lvp && my > -900) m *= WRONG_FLOW;
          } else if (lvp && name === "W12") m *= WRONG_FLOW;
          else if (name === "C") m *= my < SPLIT_S7 - 15 ? WRONG_FLOW : nwOnly(dy);
          else if (name === "K") m *= my > 1350 ? WRONG_FLOW : nwOnly(dy);
          else if (name === "S6") m *= WRONG_CROSSOVER;
        } else if (mode === "dep" && runway === "16R") {
          // Charts 2.4 (ROUTE 7: K, S6, C, W, W7, A) & 2.12 (LVP: stay on W to A1/A2).
          if (name === "K") m *= my > SPLIT_S6 ? seOnly(dy) : (my > -1050 ? WRONG_FLOW : 1);
          else if (name === "C") m *= my > SPLIT_S6 + 15 ? WRONG_FLOW : seOnly(dy);
          else if (name === "S7") m *= WRONG_CROSSOVER;
          else if (name === "W") {
            m *= nwOnly(dy);
            // Normal ROUTE 7 crosses W → W7 → A; LVP stays on W all the way to W1/W2.
            if (!lvp && my > -50 && dStart[to] > 600) m *= 1.8;
          } else if (name === "A") {
            if (lvp && my < 920) m *= 80; // CAT II/III: stay on W all the way to W1/W2 → A1/A2
            else {
              m *= nwOnly(dy);
              // Keep C→W traffic on W until W7 instead of cutting onto A at W11/W12.
              if (!lvp && my > -1350 && my < -220 && dStart[to] > 800 && xy[req.start][1] > -1300) m *= 5;
            }
          }
        } else if (mode === "arr" && runway === "34L") {
          // Chart 2.5: vacate A5–A1 → W SE → C NW all the way (K unused for transit).
          if (name === "A" && my < -750) m *= AVOID_OUTER;
          else if (name === "W" && dy > 0.5 && my < -250) m *= 3;
          else if (name === "C") m *= nwOnly(dy);
          else if (name === "K") m *= WRONG_FLOW;
        } else if (mode === "dep" && runway === "34L") {
          // Chart 2.6 (ROUTE 8: C, S7, K, A): C SE north of S7 → S7 → K SE → A SE; T1 via W SE → A SE.
          if (name === "C") m *= my > SPLIT_S7 ? seOnly(dy) : WRONG_FLOW;
          else if (name === "K") m *= my > 1350 ? WRONG_FLOW : seOnly(dy);
          else if (name === "S6") m *= WRONG_CROSSOVER;
          else if (name === "W") m *= seOnly(dy);
          else if (name === "A") m *= my > -800 ? WRONG_FLOW : seOnly(dy);
        } else if (mode === "arr" && runway === "16L") {
          // Chart 2.7: B6–B8 → K SE north of S6 → S6 → C SE south of S6 → W NW.
          if (name === "K") m *= my > SPLIT_S6 ? seOnly(dy) : (my > -1050 ? WRONG_FLOW : 1);
          else if (name === "C") m *= my > SPLIT_S6 + 15 ? WRONG_FLOW : seOnly(dy);
          else if (name === "S7") m *= WRONG_CROSSOVER;
          else if (name === "W") m *= nwOnly(dy);
          else if (name === "A") m *= WRONG_FLOW;
        } else if (mode === "dep" && runway === "16L") {
          // Chart 2.8 (ROUTE 9: A, K, S6, C, B): A → K NW south of S6 → S6 → C NW → B NW.
          if (name === "W") m *= seOnly(dy) * 3;
          else if (name === "A") m *= my > -1400 ? seOnly(dy) : nwOnly(dy);
          else if (name === "K") m *= my < SPLIT_S6 + 15 ? nwOnly(dy) : WRONG_FLOW;
          else if (name === "C") m *= my < SPLIT_S6 - 10 ? WRONG_FLOW : nwOnly(dy);
          else if (name === "S7") m *= WRONG_CROSSOVER;
          else if (name === "B") m *= nwOnly(dy);
        } else if (mode === "arr" && runway === "34R") {
          // Chart 2.9: B4–B1 → B SE → C SE north of S7 → S7 → K SE south of S7 → W NW.
          if (name === "B") m *= seOnly(dy);
          else if (name === "C") m *= my > SPLIT_S7 ? seOnly(dy) : WRONG_FLOW;
          else if (name === "K") m *= my > SPLIT_S7 + 15 ? WRONG_FLOW : seOnly(dy);
          else if (name === "S6") m *= WRONG_CROSSOVER;
          else if (name === "W") m *= nwOnly(dy);
          else if (name === "A") m *= WRONG_FLOW;
        } else if (mode === "dep" && runway === "34R") {
          // Chart 2.10 (ROUTE 10: A, S, C, S7, K): A → S → C NW south of S7 → S7 → K NW → B8.
          if (name === "W") m *= seOnly(dy) * 3;
          else if (name === "A") m *= my > -1330 ? seOnly(dy) : nwOnly(dy);
          else if (name === "S" && my < -950) m *= nwOnly(dy);
          else if (name === "C") m *= my < SPLIT_S7 + 10 ? nwOnly(dy) : WRONG_FLOW;
          else if (name === "K") m *= my < SPLIT_S7 - 15 ? WRONG_FLOW : nwOnly(dy);
          else if (name === "S6") m *= WRONG_CROSSOVER;
          else if (name === "B") m *= WRONG_FLOW;
        }

        return m;
      };
    },
  };
}

function maxReversal(pts: XY[]): number {
  const bearing = (a: XY, b: XY) => Math.atan2(b[0] - a[0], b[1] - a[1]);
  let worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    let j = i, acc = 0;
    while (acc < 90 && j > 0) { acc += dist(pts[j], pts[j - 1]); j--; }
    const hin = bearing(pts[j], pts[i]);
    j = i; acc = 0;
    while (acc < 90 && j < pts.length - 1) { acc += dist(pts[j], pts[j + 1]); j++; }
    const hout = bearing(pts[i], pts[j]);
    let d = Math.abs(((hout - hin) * 180) / Math.PI) % 360;
    if (d > 180) d = 360 - d;
    worst = Math.max(worst, d);
  }
  return worst;
}

function findGateway(
  ap: Airport,
  nodes: number[],
  mode: "arr" | "dep",
  aircraft: AircraftId,
): { ref: string; at: XY } | undefined {
  let best: { ref: string; at: XY } | undefined;
  let bestIdx = mode === "arr" ? -1 : Infinity;
  for (let i = 1; i < nodes.length - (mode === "arr" ? 0 : 1); i++) {
    const p = ap.xy[nodes[i]];
    for (const g of ap.data.gateways ?? []) {
      if (!isGatewayAllowed(aircraft, mode, g.r)) continue;
      if (dist(p, g.p) > 45) continue;
      const better = mode === "arr" ? i > bestIdx : i < bestIdx;
      if (better) { bestIdx = i; best = { ref: g.r, at: g.p }; }
    }
  }
  return best;
}

function gatewaySubText(mode: "arr" | "dep", standRef: string, gwyRef: string): Text {
  const ramp = rampFrequency(standRef, gwyRef);
  if (mode === "arr") {
    return {
      en: `Contact NARITA RAMP CONTROL (${ramp} MHz) — report ${gwyRef} GWY & Spot ${standRef} · hold at apron stop bar until cleared`,
      ja: `NARITA RAMP CONTROL（${ramp} MHz）に連絡 — ${gwyRef} GWY とスポット ${standRef} を通報 · エプロンストップバーでは許可まで停止`,
    };
  }
  return {
    en: `Contact NARITA GROUND (121.95 / 121.85 MHz) before leaving apron — report ${gwyRef} GWY & ATIS (Ramp ${ramp} MHz inside apron)`,
    ja: `エプロン離脱前に NARITA GROUND（121.95 / 121.85 MHz）へ連絡 — ${gwyRef} GWY と ATIS を通報（エプロン内 RAMP ${ramp} MHz）`,
  };
}

function buildNotices(
  ap: Airport,
  r: RouteResult,
  ctx: {
    mode: "arr" | "dep";
    runway: string;
    standRef: string;
    lvp: boolean;
    aircraft: AircraftId;
    exitRef?: string;
    entryRef?: string;
    gatewayRef?: string;
  },
): RouteNotice[] {
  const notices: RouteNotice[] = [];
  const usedRefs = new Set(r.refs.filter(Boolean));
  const pts = r.nodes.map((n) => ap.xy[n]);

  const traversesSegment = (ref: string, pred: (mx: number, my: number) => boolean) => {
    for (let i = 0; i < r.refs.length; i++) {
      if (r.refs[i] !== ref) continue;
      const a = ap.xy[r.nodes[i]], b = ap.xy[r.nodes[i + 1]];
      if (pred((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) return true;
    }
    return false;
  };

  // CAT II/III arrival ILS Critical Area reporting (AD 2.22 III.5(2)(c))
  if (ctx.lvp && ctx.mode === "arr") {
    notices.push({
      kind: "warn",
      text: {
        en: "LVP arrival: A6 centerline lights are off; vacate via A7–A10 and report “OUT OF ILS CRITICAL AREA” when exit lights turn from alternating green/yellow to steady green.",
        ja: "低視程到着：A6 中心線灯は消灯。A7〜A10 で離脱し、離脱誘導路灯が緑/黄交互から緑定光へ変わったら「OUT OF ILS CRITICAL AREA」を通報してください。",
      },
    });
  }

  // A380 (A388) special notices (AD 2.20 §1.4)
  if (ctx.aircraft === "a388") {
    const inReducedSep =
      traversesSegment("W", (_, my) => my >= -1315 && my <= 115) ||
      traversesSegment("R", (_, my) => my >= -1010 && my <= 90) ||
      traversesSegment("S1", (mx) => mx >= 70 && mx <= 190);
    if (inReducedSep) {
      notices.push({
        kind: "warn",
        text: {
          en: "A388 limitation (AD 2.20 §1.4): Reduced 90 m centerline separation on W/R (W6–S1), W (C–W13) and S1 (C–S) — reduce taxi speed and accurately track the centerline.",
          ja: "A388 制限（AD 2.20 §1.4）：W/R（W6〜S1）、W（C〜W13）、S1（C〜S）は同時滑行間隔 90 m に縮小されています。減速し中心線を正確に保持してください。",
        },
      });
    }
    if (usedRefs.has("T9") || ctx.standRef === "96") {
      notices.push({
        kind: "info",
        text: {
          en: "A388 Spot 96: Follow blue-marked Taxilane T9 (alternating green/blue centerline lights operated by Ramp Control).",
          ja: "A388 スポット 96：青色標示の誘導路 T9（ランプコントロール点灯の緑/青交互中心線灯）を使用してください。",
        },
      });
    }
    const gpu = A388_GPU_KVA[ctx.standRef];
    notices.push({
      kind: "info",
      text: {
        en: `A388: RWY 16R/34L only · digital avionics required (Code E OFZ) · 120 m holding positions at A1/A2/A9/A10${gpu ? ` · fixed power ${gpu} kVA` : ""}.`,
        ja: `A388：滑走路 16R/34L のみ使用可 · デジタルアビオニクス必須（Code E OFZ）· A1/A2/A9/A10 は 120 m 停止位置${gpu ? ` · 固定電源 ${gpu} kVA` : ""}。`,
      },
    });
  }

  // B747-8 special notices (AD 2.20 §1.5)
  const onKFence = traversesSegment("K", (_, my) => my >= 1700 && my <= 2300);
  if (ctx.aircraft === "b748") {
    if (onKFence) {
      notices.push({
        kind: "warn",
        text: {
          en: "B747-8 limitation (AD 2.20 §1.5): Wingtip-to-fence clearance on TWY K (B8–E2) is 10.5 m — reduce taxi speed and accurately track the centerline.",
          ja: "B747-8 制限（AD 2.20 §1.5）：誘導路 K（B8〜E2 間）はフェンスとの翼端間隔 10.5 m です。減速し中心線を正確に保持してください。",
        },
      });
    }
    if (usedRefs.has("D3") || usedRefs.has("N1")) {
      notices.push({
        kind: "warn",
        text: {
          en: "B747-8 limitation: Towing is required on TWY D3 and N1 (between D2 and D3).",
          ja: "B747-8 制限：誘導路 D3 および N1（D2〜D3 間）ではトーイングが必要です。",
        },
      });
    }
    notices.push({
      kind: "info",
      text: {
        en: "B747-8: All runways available · digital avionics required (Code E OFZ) · restricted to B747-8 Movement Area.",
        ja: "B747-8：全滑走路使用可 · デジタルアビオニクス必須（Code E OFZ）· B747-8 移動可能区域内に限定されます。",
      },
    });
  }

  // General AD 2.20 §6 taxiing limitations (when relevant to the route)
  if (ctx.aircraft === "std" && onKFence) {
    notices.push({
      kind: "warn",
      text: {
        en: "TWY K (E2–B8): Large aircraft (B744/B748/B77W/B77F/A346) reduce speed and track centerline strictly (10.5 m wingtip-to-fence clearance).",
        ja: "誘導路 K（E2〜B8 間）：大型機（B744/B748/B77W/B77F/A346）はフェンスとの翼端間隔 10.5 m のため減速し中心線を厳守してください。",
      },
    });
  }
  if (usedRefs.has("P1")) {
    notices.push({
      kind: "warn",
      text: {
        en: "TWY P1 limitation (AD 2.20 §6.4): Permitted only for aircraft with wingspan < 36 m.",
        ja: "誘導路 P1 制限（AD 2.20 §6.4）：翼幅 36 m 未満の航空機のみ走行可能です。",
      },
    });
  }
  if (usedRefs.has("Y3") || usedRefs.has("Y4")) {
    notices.push({
      kind: "warn",
      text: {
        en: "Y3/Y4-GWY limitation (AD 2.20 §6.5): One-way apron → C TWY only, wingspan < 36 m with Ramp Control approval.",
        ja: "Y3/Y4-GWY 制限（AD 2.20 §6.5）：翼幅 36 m 未満かつランプコントロール許可時のみエプロン→C 誘導路の一方通行可。",
      },
    });
  }
  if (traversesSegment("P2", (_, my) => my >= 1420 && my <= 1620)) {
    notices.push({
      kind: "info",
      text: {
        en: "Behind Spots 76/77 (P2): Aircraft with wingspan ≥ 60 m reduce taxi speed and follow centerline strictly.",
        ja: "スポット 76/77 後方（P2）：翼幅 60 m 以上の機体は減速し中心線を厳守してください。",
      },
    });
  }
  if (ctx.mode === "dep" && ctx.runway === "34R" && (usedRefs.has("L") || ctx.entryRef === "B9")) {
    notices.push({
      kind: "warn",
      text: {
        en: "GP HOLD on TWY L (AD 2.20 §6.4): Hold at GP HOLD until further taxi clearance to protect RWY 34R ILS glide slope signal.",
        ja: "誘導路 L・GP HOLD（AD 2.20 §6.4）：RWY 34R の ILS グライドスロープ保護のため、追加許可まで GP HOLD で待機してください。",
      },
    });
  }

  // Hot Spots HS1–HS4 (AD 2.20 §10) — show only Hot Spots traversed by this route
  const near = (at: XY, rad: number) => pts.some((p) => dist(p, at) <= rad);
  for (const hs of HOT_SPOTS) {
    let hit = false;
    if (hs.id === "HS1") hit = ctx.entryRef === "B8" || usedRefs.has("B8");
    else if (hs.id === "HS2") hit = ctx.mode === "arr" && ctx.runway === "16L" && (ctx.exitRef === "B6" || near(hs.at, 70));
    else if (hs.id === "HS3") hit = near(hs.at, 140) && (usedRefs.has("C") || usedRefs.has("K") || usedRefs.has("E2") || usedRefs.has("E3") || usedRefs.has("P"));
    else if (hs.id === "HS4") hit = usedRefs.has("S6") || usedRefs.has("S7") || near(hs.at, 90);
    if (hit) notices.push({ kind: "warn", text: hs.notice });
  }

  // Concise ATS frequencies & stand facilities (AD 2.9, 2.18, 2.20 §2.2, 2.21, 2.22 VI)
  const ramp = rampFrequency(ctx.standRef, ctx.gatewayRef);
  if (ctx.mode === "dep") {
    const spid = SPID_INFO[ctx.runway];
    notices.push({
      kind: "info",
      text: {
        en: `Freq: DEL 121.9 (TSAT 2100–1130Z, req −3 min) · RAMP ${ramp} · GND 121.95/121.85 · TWR 118.2/118.35${spid ? ` · DEP ${spid.freq} (${spid.fix})` : ""}`,
        ja: `周波数：DEL 121.9（TSAT 2100–1130Z、3分前から要求可）· RAMP ${ramp} · GND 121.95/121.85 · TWR 118.2/118.35${spid ? ` · DEP ${spid.freq}（${spid.fix}）` : ""}`,
      },
    });
  } else {
    const vdgs = standVdgs(ctx.standRef);
    const gpu = hasFixedPower(ctx.standRef);
    const enParts = [`Freq: TWR 118.2/118.35 · GND 121.95/121.85 · RAMP ${ramp}`];
    const jaParts = [`周波数：TWR 118.2/118.35 · GND 121.95/121.85 · RAMP ${ramp}`];
    if (vdgs) {
      enParts.push(`VDGS Safedock ${vdgs}`);
      jaParts.push(`VDGS Safedock ${vdgs}`);
    }
    if (gpu) {
      enParts.push("Fixed power (APU restricted)");
      jaParts.push("固定電源あり（APU 使用制限）");
    }
    notices.push({
      kind: "info",
      text: { en: enParts.join(" · "), ja: jaParts.join(" · ") },
    });
  }

  return notices;
}

export const MIN_EXIT_S = 1500;
const LIKELY_EXIT_S = 2100;

const planCaches = new WeakMap<Airport, Map<string, PlanOption[]>>();

export function plan(ap: Airport, req: PlanRequest): PlanOption[] {
  const aircraft: AircraftId = req.aircraft ?? "std";
  let cache = planCaches.get(ap);
  if (!cache) planCaches.set(ap, (cache = new Map()));
  const cacheKey = `${req.mode}|${req.flow}|${req.runway}|${req.stand}|${req.point ?? ""}|${req.lvp ? "lvp" : ""}|${aircraft}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  if (req.lvp && req.runway !== LVP.runway) return [];
  if (!isRunwayAllowed(aircraft, req.runway)) return [];
  if (!isStandAllowed(aircraft, req.stand)) return [];
  if (req.mode === "dep" && aircraft === "a388" && req.point && !A388_ENTRIES[req.runway]?.includes(req.point)) return [];

  const stand = ap.stand(req.stand);
  if (!stand) return [];
  const { standLine, goalDir } = standLeadLine(stand);
  const own = ap.runway(req.runway).id;
  const out: PlanOption[] = [];

  const gatewayCandidates = (from: XY) => {
    const all = (ap.data.gateways ?? []).filter((g) => g.n !== undefined && isGatewayAllowed(aircraft, req.mode, g.r));
    const near = all
      .map((g) => ({ g, d: dist(from, g.p) }))
      .filter((x) => x.d <= 1300)
      .sort((a, b) => a.d - b.d);
    const seen = new Set<string>();
    const list: typeof all = [];
    for (const { g } of near) {
      if (seen.has(g.r)) continue;
      seen.add(g.r);
      list.push(g);
      if (list.length >= 5) break;
    }
    return list.length ? list : all.slice().sort((a, b) => dist(from, a.p) - dist(from, b.p)).slice(0, 2);
  };

  const gatewaysOnPath = (nodes: number[], mode: "arr" | "dep") => {
    const hits = new Map<string, { g: Gateway; i: number }>();
    const all = (ap.data.gateways ?? []).filter((g) => g.n !== undefined && isGatewayAllowed(aircraft, mode, g.r));
    for (let i = 1; i < nodes.length; i++) {
      const p = ap.xy[nodes[i]];
      for (const g of all) {
        if (dist(p, g.p) > 50) continue;
        const prev = hits.get(g.r);
        // Pick the gateway closest to the stand: last hit on arrival, first hit on departure.
        if (!prev || (mode === "arr" ? i > prev.i : i < prev.i)) hits.set(g.r, { g, i });
      }
    }
    return [...hits.values()].sort((a, b) => (mode === "arr" ? b.i - a.i : a.i - b.i)).map((h) => h.g);
  };

  const gws = gatewayCandidates([stand.x, stand.y]);
  const routerHooks = naritaRouter(req.mode, req.runway, !!req.lvp, aircraft, stand.ref, req.point);
  const standOnOuter = ap.out[stand.entry].length > 0
    && ap.out[stand.entry].every((e) => OUTER_TAXIWAYS.has(ap.refs[ap.edgeRef[e]]));
  const isClean = (r: RouteResult) =>
    new Set(r.nodes).size === r.nodes.length && maxReversal(r.nodes.map((n) => ap.xy[n])) <= 130;

  const resolveGatewayChoices = (mode: "arr" | "dep", base: RouteResult, routeReq: RouteRequest) => {
    // Stands directly on an outer taxiway (e.g. 231/232 on W) do not detour through an apron GWY.
    if (standOnOuter) return [{ r: base, gw: undefined as Gateway | undefined }];
    const tried: { r: RouteResult; gw: Gateway | undefined }[] = [];
    const onPath = gatewaysOnPath(base.nodes, mode);
    if (base.missed.length === 0 && isClean(base) && onPath.length) {
      tried.push({ r: base, gw: onPath[0] });
    } else {
      const cands: Gateway[] = [];
      for (const gw of [...onPath.slice(0, 1), ...gws.slice(0, 4)]) {
        if (!cands.some((c) => c.r === gw.r)) cands.push(gw);
      }
      for (const gw of cands) {
        const r = route(ap, { ...routeReq, mustPass: gw.n }, routerHooks);
        if (r) tried.push({ r, gw });
      }
    }
    if (!tried.length) tried.push({ r: base, gw: undefined });
    const clean = tried.filter(({ r }) => isClean(r));
    let choices = clean.length ? clean : [{ r: base, gw: undefined as Gateway | undefined }];
    const baseGw = findGateway(ap, base.nodes, mode, aircraft);
    const close = choices.filter(({ r }) => r.length <= base.length * 1.05);
    if (close.length) choices = close;
    else if (baseGw && base.missed.length === 0) choices = [{ r: base, gw: undefined }];
    return choices;
  };

  const resolveGatewayTag = (mode: "arr" | "dep", r: RouteResult, gw: Gateway | undefined) => {
    const tag = gw
      ? { ref: gw.r, at: gw.p }
      : findGateway(ap, r.nodes, mode, aircraft) ?? (!standOnOuter && gws[0] ? { ref: gws[0].r, at: gws[0].p } : undefined);
    return tag ? { ...tag, sub: gatewaySubText(mode, stand.ref, tag.ref) } : undefined;
  };

  if (req.mode === "arr") {
    const exits = ap.exits(req.runway);
    const list = filterByStand(templates(ARRIVALS, req.runway, stand.group, req.flow), stand.ref);

    for (const rawT of list) {
      // Manual B9L exit on 16L leaves the runway on the east (L) side, not K.
      const t = req.runway === "16L" && req.point === "B9L" ? { ...rawT, via: [] } : rawT;
      let candidates = req.point ? exits.filter((e) => exitKey(e) === req.point) : exits.filter((e) => e.s >= MIN_EXIT_S);
      if (!req.point) {
        const endS = ap.end(req.runway).sMax;
        const usable = candidates.filter((e) => e.s <= endS - 200);
        if (usable.length) candidates = usable;
      }
      const standSide = ap.sideOf(req.runway, [stand.x, stand.y]);
      const sameSide = candidates.filter((e) => e.side === standSide);
      if (sameSide.length) candidates = sameSide;
      if (!req.point && t.side && candidates.some((e) => e.side === t.side)) candidates = candidates.filter((e) => e.side === t.side);
      if (req.lvp) {
        const lvp = candidates.filter((e) => LVP.exits.includes(e.ref));
        if (lvp.length) candidates = lvp;
      }
      if (!req.point) {
        candidates = [...candidates]
          .sort((a, b) => Math.abs(a.s - LIKELY_EXIT_S) + a.angle * 4 - (Math.abs(b.s - LIKELY_EXIT_S) + b.angle * 4))
          .slice(0, 3);
      }

      let best: PlanOption | null = null;
      let bestScore = Infinity;
      for (const exit of candidates) {
        const routeReq: RouteRequest = {
          start: exit.node, firstHop: exit.next, goal: stand.entry, via: t.via, ownRunway: own, goalDir,
        };
        const base = route(ap, routeReq, routerHooks);
        if (!base) continue;

        for (const { r, gw } of resolveGatewayChoices("arr", base, routeReq)) {
          const loop = new Set(r.nodes).size < r.nodes.length;
          const score = r.length + Math.max(0, exit.s - LIKELY_EXIT_S) * 2 + exit.angle * 3
            + r.missed.length * 4000 + (gw ? dist([stand.x, stand.y], gw.p) * 0.15 : 0)
            + (loop ? 1e6 : 0);
          if (best && bestScore <= score) continue;
          bestScore = score;
          const st = steps(ap, r, own);
          const gateway = resolveGatewayTag("arr", r, gw);
          best = {
            ...buildArrivalOption(ap, t, exit, stand, standLine, own, r, st),
            gateway,
            notices: buildNotices(ap, r, {
              mode: "arr",
              runway: req.runway,
              standRef: stand.ref,
              lvp: !!req.lvp,
              aircraft,
              exitRef: exit.ref,
              gatewayRef: gateway?.ref,
            }),
          };
        }
      }
      if (best) out.push(best);
    }
  } else {
    const junctions = ap.junctions(req.runway);
    for (const rawT of templates(DEPARTURES, req.runway, stand.group, req.flow)) {
      // CAT II/III 16R departures stay on W to A1/A2 (AD 2.20 §2.12); manual B9 on 34R uses L/GP-HOLD.
      const t = req.lvp
        ? { ...rawT, via: ["W"], note: LVP_DEP_NOTE }
        : req.runway === "34R" && req.point === "B9"
          ? { ...rawT, via: [] }
          : rawT;
      const want = req.lvp
        ? (req.point && LVP.entries.includes(req.point) ? req.point : LVP.entries[0])
        : req.point ?? t.entry;
      const entry = (want && junctions.find((j) => j.ref === want)) || junctions[0];
      if (!entry) continue;
      const routeReq: RouteRequest = {
        start: stand.entry, goal: entry.node, goalFrom: entry.next, via: t.via, ownRunway: own,
        startDir: goalDir && [-goalDir[0], -goalDir[1]],
      };
      const base = route(ap, routeReq, routerHooks);
      if (!base) continue;

      let best: PlanOption | null = null;
      let bestScore = Infinity;
      for (const { r, gw } of resolveGatewayChoices("dep", base, routeReq)) {
        const loop = new Set(r.nodes).size < r.nodes.length;
        const score = r.length + r.missed.length * 4000 + (gw ? dist([stand.x, stand.y], gw.p) * 0.1 : 0) + (loop ? 1e6 : 0);
        if (best && bestScore <= score) continue;
        bestScore = score;
        const st = steps(ap, r, own);
        const gateway = resolveGatewayTag("dep", r, gw);
        best = {
          ...buildDepartureOption(ap, t, entry, stand, standLine, req.runway, own, r, st),
          gateway,
          notices: buildNotices(ap, r, {
            mode: "dep",
            runway: req.runway,
            standRef: stand.ref,
            lvp: !!req.lvp,
            aircraft,
            entryRef: entry.ref,
            gatewayRef: gateway?.ref,
          }),
        };
      }
      if (best) out.push(best);
    }
  }

  const result = finalizeOptions(out);
  if (cache.size > 500) cache.clear();
  cache.set(cacheKey, result);
  return result;
}
