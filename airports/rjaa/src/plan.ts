// Turns a user selection into one routed option per published template for RJAA.
import { dist, type Airport, type Leg, type XY } from "./airport.ts";
import { ARRIVALS, DEPARTURES, LVP, LVP_DEP_NOTE, templates, type FlowId, type Template } from "./procedures.ts";
import {
  buildArrivalOption,
  buildDepartureOption,
  exitKey,
  filterByStand,
  finalizeOptions,
  standLeadLine,
  type BasePlanOption,
  type BasePlanRequest,
} from "../../../src/shared/plan.ts";
import { route, steps, type RouteResult, type RouterHooks } from "../../../src/shared/router.ts";

export interface PlanRequest extends BasePlanRequest<FlowId> {
  /** low-visibility (CAT II/III) operations */
  lvp?: boolean;
}
export type PlanOption = BasePlanOption<Template>;
export { bestIndex, exitKey } from "../../../src/shared/plan.ts";

type Gateway = { r: string; p: XY; n?: number };

// AIP Japan RJAA AD 2.20 Taxiing Charts (§2.3–§2.12, eff. 3 Sep 2026):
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

// Interior apron taxilanes that through-traffic must not cut across.
// Excludes S6/S7 (main C↔K crossovers) and S south of S1 (y < -950, ROUTE 10 A→S→C).
const isApronLocal = (ref: string, my: number) =>
  ref === "T" || ref === "P" || ref === "R" || ref === "Q" ||
  /^(?:T|P|Q)\d+$/.test(ref) || (ref === "S" && my > -950);

function naritaRouter(mode: "arr" | "dep", runway: string, lvp: boolean, point?: string): RouterHooks {
  const allowOuterL = (mode === "dep" && runway === "34R" && point === "B9")
    || (mode === "arr" && runway === "16L" && point === "B9L");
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
        if (!name) return 1;
        const my = (xy[from][1] + xy[to][1]) / 2;
        const dy = xy[to][1] - xy[from][1];
        let m = 1;

        if (isApronLocal(name, my) && dStart[to] > APRON_LOCAL_RADIUS && dGoal[to] > APRON_LOCAL_RADIUS) {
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

function findGateway(ap: Airport, nodes: number[], mode: "arr" | "dep"): { ref: string; at: XY } | undefined {
  let best: { ref: string; at: XY } | undefined;
  let bestIdx = mode === "arr" ? -1 : Infinity;
  for (let i = 1; i < nodes.length - (mode === "arr" ? 0 : 1); i++) {
    const p = ap.xy[nodes[i]];
    for (const g of ap.data.gateways ?? []) {
      if (dist(p, g.p) > 45) continue;
      const better = mode === "arr" ? i > bestIdx : i < bestIdx;
      if (better) { bestIdx = i; best = { ref: g.r, at: g.p }; }
    }
  }
  return best;
}

export const MIN_EXIT_S = 1500;
const LIKELY_EXIT_S = 2100;

const planCaches = new WeakMap<Airport, Map<string, PlanOption[]>>();

export function plan(ap: Airport, req: PlanRequest): PlanOption[] {
  let cache = planCaches.get(ap);
  if (!cache) planCaches.set(ap, (cache = new Map()));
  const cacheKey = `${req.mode}|${req.flow}|${req.runway}|${req.stand}|${req.point ?? ""}|${req.lvp ? "lvp" : ""}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  if (req.lvp && req.runway !== LVP.runway) return [];

  const stand = ap.stand(req.stand);
  if (!stand) return [];
  const { standLine, goalDir } = standLeadLine(stand);
  const own = ap.runway(req.runway).id;
  const out: PlanOption[] = [];

  const gatewayCandidates = (from: XY) => {
    const all = (ap.data.gateways ?? []).filter((g) => g.n !== undefined);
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
    const all = (ap.data.gateways ?? []).filter((g) => g.n !== undefined);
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
  const routerHooks = naritaRouter(req.mode, req.runway, !!req.lvp, req.point);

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
        const base = route(ap, {
          start: exit.node, firstHop: exit.next, goal: stand.entry, via: t.via, ownRunway: own, goalDir,
        }, routerHooks);
        if (!base) continue;

        const tried: { r: RouteResult; gw: Gateway | undefined }[] = [];
        const onPath = gatewaysOnPath(base.nodes, "arr");
        const baseClean = base.missed.length === 0 && new Set(base.nodes).size === base.nodes.length
          && maxReversal(base.nodes.map((n) => ap.xy[n])) <= 130;
        if (baseClean && onPath.length) {
          tried.push({ r: base, gw: onPath[0] });
        } else {
          const cands: Gateway[] = [];
          for (const gw of [...onPath.slice(0, 1), ...gws.slice(0, 4)]) {
            if (!cands.some((c) => c.r === gw.r)) cands.push(gw);
          }
          for (const gw of cands) {
            const r = route(ap, {
              start: exit.node, firstHop: exit.next, goal: stand.entry, via: t.via, ownRunway: own,
              goalDir, mustPass: gw.n,
            }, routerHooks);
            if (r) tried.push({ r, gw });
          }
        }
        if (!tried.length) tried.push({ r: base, gw: undefined });
        const clean = tried.filter(({ r }) =>
          new Set(r.nodes).size === r.nodes.length && maxReversal(r.nodes.map((n) => ap.xy[n])) <= 130);
        let choices = clean.length ? clean : [{ r: base, gw: undefined as Gateway | undefined }];
        const baseGw = findGateway(ap, base.nodes, "arr");
        const close = choices.filter(({ r }) => r.length <= base.length * 1.05);
        if (close.length) choices = close;
        else if (baseGw && base.missed.length === 0) choices = [{ r: base, gw: undefined }];

        for (const { r, gw } of choices) {
          const loop = new Set(r.nodes).size < r.nodes.length;
          const score = r.length + Math.max(0, exit.s - LIKELY_EXIT_S) * 2 + exit.angle * 3
            + r.missed.length * 4000 + (gw ? dist([stand.x, stand.y], gw.p) * 0.15 : 0)
            + (loop ? 1e6 : 0);
          if (best && bestScore <= score) continue;
          bestScore = score;
          const st = steps(ap, r, own);
          best = {
            ...buildArrivalOption(ap, t, exit, stand, standLine, own, r, st),
            gateway: gw
              ? { ref: gw.r, at: gw.p }
              : findGateway(ap, r.nodes, "arr") ?? (gws[0] ? { ref: gws[0].r, at: gws[0].p } : undefined),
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
      const base = route(ap, {
        start: stand.entry, goal: entry.node, goalFrom: (entry as Leg).next, via: t.via, ownRunway: own,
        startDir: goalDir && [-goalDir[0], -goalDir[1]],
      }, routerHooks);
      if (!base) continue;

      const tried: { r: RouteResult; gw: Gateway | undefined }[] = [];
      const onPath = gatewaysOnPath(base.nodes, "dep");
      const baseClean = base.missed.length === 0 && new Set(base.nodes).size === base.nodes.length
        && maxReversal(base.nodes.map((n) => ap.xy[n])) <= 130;
      if (baseClean && onPath.length) {
        tried.push({ r: base, gw: onPath[0] });
      } else {
        const cands: Gateway[] = [];
        for (const gw of [...onPath.slice(0, 1), ...gws.slice(0, 4)]) {
          if (!cands.some((c) => c.r === gw.r)) cands.push(gw);
        }
        for (const gw of cands) {
          const r = route(ap, {
            start: stand.entry, goal: entry.node, goalFrom: (entry as Leg).next, via: t.via, ownRunway: own,
            startDir: goalDir && [-goalDir[0], -goalDir[1]],
            mustPass: gw.n,
          }, routerHooks);
          if (r) tried.push({ r, gw });
        }
      }
      if (!tried.length) tried.push({ r: base, gw: undefined });
      const clean = tried.filter(({ r }) =>
        new Set(r.nodes).size === r.nodes.length && maxReversal(r.nodes.map((n) => ap.xy[n])) <= 130);
      let choices = clean.length ? clean : [{ r: base, gw: undefined as Gateway | undefined }];
      const baseGw = findGateway(ap, base.nodes, "dep");
      const close = choices.filter(({ r }) => r.length <= base.length * 1.05);
      if (close.length) choices = close;
      else if (baseGw && base.missed.length === 0) choices = [{ r: base, gw: undefined }];

      let best: PlanOption | null = null;
      let bestScore = Infinity;
      for (const { r, gw } of choices) {
        const loop = new Set(r.nodes).size < r.nodes.length;
        const score = r.length + r.missed.length * 4000 + (gw ? dist([stand.x, stand.y], gw.p) * 0.1 : 0) + (loop ? 1e6 : 0);
        if (best && bestScore <= score) continue;
        bestScore = score;
        const st = steps(ap, r, own);
        best = {
          ...buildDepartureOption(ap, t, entry, stand, standLine, req.runway, own, r, st),
          gateway: gw
            ? { ref: gw.r, at: gw.p }
            : findGateway(ap, r.nodes, "dep") ?? (gws[0] ? { ref: gws[0].r, at: gws[0].p } : undefined),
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
