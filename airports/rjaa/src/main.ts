import "../../../src/style.css";
import raw from "./data/rjaa.json";
import { Airport, type Group, type RawData, type XY } from "./airport.ts";
import i18n, { type ExtraKey } from "./i18n.ts";
import { MIN_EXIT_S, plan } from "./plan.ts";
import {
  A388_ENTRIES,
  A388_RUNWAYS,
  A388_STANDS,
  B748_STANDS,
  FLOWS,
  HOT_SPOTS,
  INTX_REMAINING_M,
  LVP,
  SPEEDY_EXITS,
  type AircraftId,
  type FlowId,
} from "./procedures.ts";
import { initGuide, type AircraftProfile } from "../../../src/shared/guide.ts";
import type { Lang } from "../../../src/shared/i18n.ts";
import type { MapOverlays } from "../../../src/shared/map.ts";

const FLOW_SHORT: Record<FlowId, Record<Lang, [string, string]>> = {
  S: { en: ["South", "16R/16L in"], ja: ["南風", "16R/16L 着"] },
  N: { en: ["North", "34L/34R in"], ja: ["北風", "34L/34R 着"] },
};

const AIRCRAFT_PROFILES: readonly AircraftProfile<ExtraKey>[] = [
  { id: "std", label: "acStd", sub: "acStdSub", hint: "acStdHint" },
  { id: "b748", label: "acB748", sub: "acB748Sub", hint: "acB748Hint", stands: B748_STANDS },
  {
    id: "a388",
    label: "acA388",
    sub: "acA388Sub",
    hint: "acA388Hint",
    runways: A388_RUNWAYS,
    entries: A388_ENTRIES,
    stands: A388_STANDS,
  },
];

const airport = new Airport(raw as unknown as RawData);

function collectWaySegments(pred: (ref: string, mx: number, my: number) => boolean): XY[][] {
  const segs: XY[][] = [];
  for (let i = 0; i < airport.data.edges.length; i += 3) {
    const a = airport.data.edges[i], b = airport.data.edges[i + 1];
    const ref = airport.refs[airport.data.edges[i + 2]];
    if (!ref) continue;
    const pa = airport.xy[a], pb = airport.xy[b];
    if (pred(ref, (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2)) segs.push([pa, pb]);
  }
  return segs;
}

// Precompute AD 2.20 limitation highlight segments (pages 34–35 yellow zones + blue T9).
const A388_LIMIT_SEGS = collectWaySegments((ref, mx, my) =>
  (ref === "W" && my >= -1315 && my <= 115) ||
  (ref === "R" && my >= -1010 && my <= 90) ||
  (ref === "S1" && mx >= 70 && mx <= 190));
const A388_T9_SEGS = collectWaySegments((ref) => ref === "T9");
const B748_K_SEGS = collectWaySegments((ref, _, my) => ref === "K" && my >= 1700 && my <= 2300);
const B748_TOW_SEGS = collectWaySegments((ref, _, my) => ref === "D3" || (ref === "N1" && my >= -1515 && my <= -1335));

function buildOverlays(ctx: { aircraft?: string; lang: Lang }): MapOverlays {
  const hotSpots = HOT_SPOTS.map((hs) => ({
    id: hs.id,
    at: hs.at,
    title: hs.title[ctx.lang],
  }));
  const highlights: NonNullable<MapOverlays["highlights"]> = [];
  const ac = ctx.aircraft as AircraftId | undefined;
  if (ac === "a388") {
    const limitTitle = ctx.lang === "ja"
      ? "A388 制限区域：同時滑行間隔 90 m（減速・中心線厳守）"
      : "A388 limitation: reduced 90 m simultaneous taxi separation";
    const t9Title = ctx.lang === "ja"
      ? "誘導路 T9（青色標示・A388 スポット 96 専用）"
      : "Taxilane T9 (blue marking · A388 only for Spot 96)";
    for (const pts of A388_LIMIT_SEGS) highlights.push({ pts, cls: "zone-limit", title: limitTitle });
    for (const pts of A388_T9_SEGS) highlights.push({ pts, cls: "zone-t9", title: t9Title });
  } else if (ac === "b748") {
    const kTitle = ctx.lang === "ja"
      ? "B747-8 制限：K（B8〜E2）翼端〜フェンス 10.5 m（減速・中心線厳守）"
      : "B747-8 limitation: TWY K (B8–E2) 10.5 m wingtip-to-fence clearance";
    const towTitle = ctx.lang === "ja"
      ? "B747-8 制限：D3 / N1（D2〜D3）トーイング必須"
      : "B747-8 limitation: towing required on D3 & N1 (D2–D3)";
    for (const pts of B748_K_SEGS) highlights.push({ pts, cls: "zone-limit", title: kTitle });
    for (const pts of B748_TOW_SEGS) highlights.push({ pts, cls: "zone-limit", title: towTitle });
  }
  return { hotSpots, highlights };
}

initGuide<FlowId, Group, ExtraKey>({
  airport,
  storeKey: "rjaa-taxi-guide",
  defaultFlow: "S",
  defaultRunway: "16R",
  flows: FLOWS,
  flowShort: (id, lang) => FLOW_SHORT[id][lang],
  runwayNames: { "16R/34L": "rwyA", "16L/34R": "rwyB" },
  groups: ["T1", "T2", "T3"],
  groupKeys: { T1: "groupT1", T2: "groupT2", T3: "groupT3" },
  i18n,
  plan: (ap, req) => plan(ap, { ...req, aircraft: req.aircraft as AircraftId | undefined }),
  minExitS: MIN_EXIT_S,
  fullThreshold: 100,
  lvp: LVP,
  aircraftProfiles: AIRCRAFT_PROFILES,
  recommendedExits: SPEEDY_EXITS,
  entryRemainingM: INTX_REMAINING_M,
  mapOverlays: buildOverlays,
});
