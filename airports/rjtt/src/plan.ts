// Turns a user selection into one routed option per published template for RJTT.
import { dist, type Airport, type Exit, type Group, type Leg } from "./airport.ts";
import { ARRIVALS, DEPARTURES, EXIT_RUNOUT, templates, type FlowId, type Template } from "./procedures.ts";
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

export type PlanRequest = BasePlanRequest<FlowId>;
export type PlanOption = BasePlanOption<Template>;
export { bestIndex, exitKey } from "../../../src/shared/plan.ts";

export const MIN_EXIT_S = 1500;
const LIKELY_EXIT_S = 2100;
const WRONG_FLOW = 14;

/** Maps non-numeric T2 stands into their north (400) or south (700) stand ranges. */
function parseStandRef(ref: string): number {
  if (ref === "VN" || ref === "VS") return 400;
  if (ref.startsWith("RU") || ref.startsWith("WA")) return 700;
  return parseInt(ref, 10);
}

/**
 * Flow-dependent directional and corridor rules from Kono_Hana's RJTT taxi guide
 * and AIP Japan RJTT AD 2.20:
 * - H is always eastbound (T3/T1 -> T2/C); G is always westbound (C/R -> T1/T3).
 * - K is westbound in North flow (34R arrivals) and eastbound in South A (16L dep, 22 arr).
 * - J is eastbound in North flow (34L arrivals) and westbound in South A/C (16R/22 dep).
 * - In South A, T3 departures stay on P until M (y >= 0) so L stays clear for 22 arrivals.
 * - RWY 23 arrivals cross the D-runway bridge on R (ROUTE 5) and stay off D/bridge-E.
 * - RWY 05 departures approach D1/D2 along S (ROUTE 5 / E-S) rather than cutting across D.
 */
function hanedaRouter(ap: Airport, req: PlanRequest, group: Group): RouterHooks {
  const e16R = ap.end("16R");
  const ux = e16R.u[0], uy = e16R.u[1]; // SSE unit vector along 16R/34L
  const eastOnly = (deast: number) => (deast < -0.5 ? WRONG_FLOW : 1);
  const westOnly = (deast: number) => (deast > 0.5 ? WRONG_FLOW : 1);

  return {
    reportAllUnusedVia: true,
    edgeMultiplier: (_ap, rreq) => {
      const xy = ap.xy;
      const startP = xy[rreq.start];
      const goalP = xy[rreq.goal];
      const viaStartsEJ = rreq.via[0] === "E" && rreq.via[1] === "J";

      return (from, to, ref) => {
        const name = ap.refs[ref];
        if (!name) return 1;
        const p1 = xy[from], p2 = xy[to];
        const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
        const deast = ux * (p2[1] - p1[1]) - uy * (p2[0] - p1[0]);
        let m = 1;

        // Parallel east-west cross-corridors between T1 and T2 (exempt apron entry/exit near stand)
        const nearEnd = dist(p1, startP) < 150 || dist(p2, goalP) < 150;
        if (!nearEnd) {
          if (name === "H") m *= eastOnly(deast);
          else if (name === "G") m *= westOnly(deast);
          else if (name === "K") {
            if (req.flow === "N") m *= westOnly(deast);
            else if (req.flow === "SA") m *= eastOnly(deast);
          } else if (name === "J") {
            if (req.flow === "N") m *= eastOnly(deast);
            else m *= westOnly(deast);
          }
        }

        // South A T3 departures: do not turn from P onto L before M (M meets L at y ≈ 12).
        if (req.mode === "dep" && req.flow === "SA" && group === "T3" && name === "L" && my < 0 && dist(p2, startP) > 140) {
          m *= WRONG_FLOW;
        }

        // RWY 23 arrivals (AD 2.20 1.2(3) & 1.11): exit D5->R or D3->S->R; stay off bridge E and D.
        if (req.mode === "arr" && req.runway === "23") {
          if (name === "E" && my < -1150) m *= WRONG_FLOW;
          if (name === "D" && dist(p1, startP) > 120) m *= WRONG_FLOW;
        }

        // RWY 05 departures (ROUTE 5 A-R-S / E-S): stay on S to S1/S2 instead of cutting onto D early.
        if (req.mode === "dep" && req.runway === "05" && name === "D" && dist(p2, goalP) > 180) {
          m *= WRONG_FLOW;
        }

        // RWY 16L arrivals to T1/T3: stay on C to G instead of cutting across H from C7.
        if (req.mode === "arr" && req.runway === "16L" && group !== "T2" && name === "H") {
          m *= WRONG_FLOW;
        }

        // T2 main/south departures via E -> J: stay on E to J instead of ducking onto narrow E10/R.
        if (viaStartsEJ && name === "E10" && dist(p1, startP) > 150) {
          m *= WRONG_FLOW;
        }

        // T2 south departures to RWY 05 via R -> S: stay on R south of H instead of bouncing via E.
        if (req.mode === "dep" && req.runway === "05" && group === "T2" && rreq.via[0] === "R" && name === "E" && mx > 900 && my < -600) {
          m *= WRONG_FLOW;
        }

        return m;
      };
    },
  };
}

interface Runout {
  nodes: number[];
  length: number;
}

/**
 * The stretch of an exit taxiway that still has to be taxied after vacating,
 * from the turn-off point to the node where the taxiway ends at another named
 * taxiway (e.g. rapid exit L12 on 34L).
 */
function exitRunouts(ap: Airport, exit: Exit): Runout[] {
  const out: Runout[] = [];
  const seen = new Set([exit.node, exit.next]);
  const walk = (nodes: number[], length: number) => {
    const cur = nodes[nodes.length - 1];
    const prev = nodes[nodes.length - 2];
    const nexts = ap.adj[cur].filter((a) => a.to !== prev && !seen.has(a.to));
    const same = nexts.filter((a) => ap.refs[a.ref] === exit.ref);
    if (!same.length && nexts.some((a) => a.ref !== 0 && ap.refs[a.ref] !== exit.ref)) {
      out.push({ nodes: [...nodes], length });
    }
    for (const a of same) {
      if (length + a.len > 1500) continue;
      seen.add(a.to);
      walk([...nodes, a.to], length + a.len);
      seen.delete(a.to);
    }
  };
  walk([exit.node, exit.next], dist(ap.xy[exit.node], ap.xy[exit.next]));
  return out;
}

export function plan(ap: Airport, req: PlanRequest): PlanOption[] {
  const stand = ap.stand(req.stand);
  if (!stand) return [];
  const { standLine, goalDir } = standLeadLine(stand);
  const own = ap.runway(req.runway).id;
  const hooks = hanedaRouter(ap, req, stand.group);
  const out: PlanOption[] = [];

  if (req.mode === "arr") {
    const exits = ap.exits(req.runway);
    const north = req.runway === "34L" || req.runway === "34R";
    const avoidRefs = stand.group === "T1" && north ? ["J", "H"]
      : stand.group === "T3" && req.runway === "34R" ? ["J", "H"]
      : stand.group === "T1" && req.runway === "23" ? ["H"]
      : undefined;

    const direct = new Map<string, RouteResult | null>();
    const directRoute = (exit: Exit, avoid?: string[]) => {
      const key = `${exit.node}|${avoid ? avoid.join(",") : ""}`;
      if (!direct.has(key)) {
        direct.set(key, route(ap, { start: exit.node, firstHop: exit.next, goal: stand.entry, via: [], ownRunway: own, goalDir, avoidRefs: avoid }, hooks));
      }
      return direct.get(key) ?? null;
    };

    const list = filterByStand(templates(ARRIVALS, req.runway, stand.group, req.flow), stand.ref, parseStandRef);

    for (const t of list) {
      let candidates = req.point ? exits.filter((e) => exitKey(e) === req.point) : exits.filter((e) => e.s >= MIN_EXIT_S);
      const standSide = ap.sideOf(req.runway, [stand.x, stand.y]);
      const sameSide = candidates.filter((e) => e.side === standSide);
      if (sameSide.length) candidates = sameSide;
      if (!req.point && t.side && candidates.some((e) => e.side === t.side)) candidates = candidates.filter((e) => e.side === t.side);
      let best: PlanOption | null = null;

      const pick = (avoid?: string[]) => {
        best = null;
        let bestScore = Infinity;
        for (const exit of candidates) {
          let use: RouteResult | null = null;
          let missed: string[] = [];
          const runs = EXIT_RUNOUT.has(exit.ref) ? exitRunouts(ap, exit) : [];
          for (const run of runs) {
            const end = run.nodes[run.nodes.length - 1];
            const r = route(ap, { start: end, goal: stand.entry, via: t.via, ownRunway: own, goalDir, avoidRefs: avoid }, hooks);
            if (!r) continue;
            const combined: RouteResult = {
              nodes: [...run.nodes, ...r.nodes.slice(1)],
              refs: [...Array(run.nodes.length - 1).fill(exit.ref), ...r.refs],
              length: run.length + r.length,
              missed: r.missed,
            };
            if (!use || combined.length < use.length) use = combined;
          }
          if (use) {
            missed = use.missed;
          } else {
            const r = route(ap, { start: exit.node, firstHop: exit.next, goal: stand.entry, via: t.via, ownRunway: own, goalDir, avoidRefs: avoid }, hooks);
            if (!r) continue;
            const d = directRoute(exit, avoid);
            const chosen: RouteResult = t.strict || !d || r.length <= d.length * 1.2 ? r : d;
            use = chosen;
            missed = chosen === d ? t.via.filter((v) => !chosen.refs.includes(v)) : r.missed;
          }
          if (!use) continue;
          const score = use.length + Math.max(0, exit.s - LIKELY_EXIT_S) * 2 + exit.angle * 3 + missed.length * 4000;
          if (best && bestScore <= score) continue;
          bestScore = score;
          const st = steps(ap, use, own);
          best = buildArrivalOption(ap, t, exit, stand, standLine, own, use, st, missed);
        }
      };
      pick(avoidRefs);
      if (!best && avoidRefs) pick(undefined);
      if (best) out.push(best);
    }
  } else {
    const junctions = ap.junctions(req.runway);
    let list = filterByStand(templates(DEPARTURES, req.runway, stand.group, req.flow), stand.ref, parseStandRef);
    if (req.point) {
      const exact = list.filter((t) => t.entry === req.point);
      if (exact.length) list = exact;
    }
    for (const t of list) {
      const want = req.point ?? t.entry;
      const entry = (want && junctions.find((j) => j.ref === want)) || junctions[0];
      if (!entry) continue;
      const via = req.point && t.entry && t.entry !== req.point && t.via[t.via.length - 1] === t.entry
        ? [...t.via.slice(0, -1), entry.ref]
        : t.via;
      const r = route(ap, {
        start: stand.entry, goal: entry.node, goalFrom: (entry as Leg).next, via, ownRunway: own,
        startDir: goalDir && [-goalDir[0], -goalDir[1]],
      }, hooks);
      if (!r) continue;
      const st = steps(ap, r, own);
      out.push(buildDepartureOption(ap, t, entry, stand, standLine, req.runway, own, r, st));
    }
  }
  // Keep zero-missed template matches before finalizeOptions deduplicates by summary.
  out.sort((a, b) => a.missed.length - b.missed.length || a.length - b.length);
  return finalizeOptions(out);
}
