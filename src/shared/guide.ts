// Shared full-screen taxi guide UI controller used by all six airport pages.
import { toLocal, type Airport, type XY } from "./airport.ts";
import type { I18nInstance, Lang } from "./i18n.ts";
import { MapView, type Basemap, type MapOverlays, type MapPoint } from "./map.ts";
import { bestIndex, exitKey, type BasePlanOption, type BasePlanRequest, type FlowDef } from "./plan.ts";
import type { Step } from "./router.ts";
import { renderSegmented } from "./segmented.ts";
import { initMobileSheet, MOBILE_BREAKPOINT } from "./sheet.ts";
import { initTheme, type Theme } from "./theme.ts";
import { bindFadeNav } from "./transition.ts";
import {
  VATSIM_NEAR_AIRPORT_M,
  VatsimTracker,
  appendTrackPoint,
  parseCid,
  type VatsimPilot,
  type VatsimState,
} from "./vatsim.ts";

export type { FlowDef };

export interface AircraftProfile<ExtraKey extends string = string> {
  id: string;
  label: ExtraKey;
  sub?: ExtraKey;
  hint: ExtraKey;
  /** restrict available runways (undefined = all) */
  runways?: readonly string[];
  /** restrict available departure entries per runway (undefined = all) */
  entries?: Record<string, readonly string[]>;
  /** restrict available stands (undefined = all) */
  stands?: ReadonlySet<string>;
}

export interface GuideConfig<FlowId extends string, Group extends string, ExtraKey extends string> {
  airport: Airport<Group>;
  storeKey: string;
  defaultFlow: FlowId;
  defaultRunway: string;
  flows: FlowDef<FlowId>[];
  flowShort: (f: FlowId, lang: Lang, mode: "arr" | "dep") => [string, string];
  runwayNames: Record<string, ExtraKey>;
  groups: Group[];
  groupKeys: Record<Group, ExtraKey>;
  i18n: I18nInstance<ExtraKey>;
  plan: (ap: Airport<Group>, req: BasePlanRequest<FlowId> & { lvp?: boolean; aircraft?: string }) => BasePlanOption[];
  minExitS?: number;
  fullThreshold?: number;
  /** filter departure entry chips to the stand's side of the runway (ROAH) */
  depFilterSide?: boolean;
  /** low-visibility operations support (RJAA) */
  lvp?: { runway: string; exits: string[]; entries: string[] };
  /** aircraft movement profiles (RJAA: standard / B747-8 / A388) */
  aircraftProfiles?: readonly AircraftProfile<ExtraKey>[];
  /** published speedy turn-off exit refs per runway (RJAA) */
  recommendedExits?: Record<string, readonly string[]>;
  /** published intersection departure remaining runway lengths in metres (RJAA) */
  entryRemainingM?: Record<string, Record<string, number>>;
  /** dynamic map overlays (Hot Spots, aircraft movement-area limitations) */
  mapOverlays?: (ctx: { aircraft?: string; mode: "arr" | "dep"; runway: string; lvp: boolean; lang: Lang }) => MapOverlays;
  /** refresh stand map tooltips on language switch */
  standGroupInMapTitle?: boolean;
}

interface State<FlowId extends string> {
  lang: Lang;
  mode: "arr" | "dep";
  flow: FlowId;
  runway: string;
  stand: string | null;
  point: string | null;
  option: number | null;
  grid: boolean;
  base: Basemap;
  lvp: boolean;
  aircraft: string;
}

const ICON: Record<Step["turn"] | "cross" | "gate" | "end" | "hold", string> = {
  start: '<circle cx="10" cy="10" r="3.5"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3"/>',
  straight: '<path d="M10 17V3M5.5 7.5 10 3l4.5 4.5"/>',
  left: '<path d="M14 17v-7a3 3 0 0 0-3-3H4M7.5 3.5 4 7l3.5 3.5"/>',
  right: '<path d="M6 17v-7a3 3 0 0 1 3-3h7M12.5 3.5 16 7l-3.5 3.5"/>',
  "sharp-left": '<path d="M14 17V8a4 4 0 0 0-8 0v6M3 11l3 3 3-3"/>',
  "sharp-right": '<path d="M6 17V8a4 4 0 0 1 8 0v6M11 11l3 3 3-3"/>',
  cross: '<path d="M3 6h14M3 14h14M6 10h2M12 10h2"/>',
  gate: '<path d="M4 17V6M16 17V6M4 8h12M4 11h12M4 14h12"/>',
  hold: '<path d="M3 7h14M3 10h14M3 13h14"/>',
  end: '<path d="M6 18V3M6 3.5h9l-2 3.5 2 3.5H6"/>',
};
const icon = (k: keyof typeof ICON) => `<svg viewBox="0 0 20 20">${ICON[k]}</svg>`;
const ARROW_L = '<svg viewBox="0 0 14 14"><path d="M9 12V7a2 2 0 0 0-2-2H3M5 2.5 2.5 5 5 7.5"/></svg>';
const ARROW_R = '<svg viewBox="0 0 14 14"><path d="M5 12V7a2 2 0 0 1 2-2h4M9 2.5 11.5 5 9 7.5"/></svg>';
const INFO = '<svg viewBox="0 0 20 20"><path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm.9 13.2H9.1V8.6h1.8v6.1ZM10 7.3a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z"/></svg>';
const WARN = '<svg viewBox="0 0 20 20"><path d="M11.3 2.6a1.5 1.5 0 0 0-2.6 0L1.4 15.3A1.5 1.5 0 0 0 2.7 17.5h14.6a1.5 1.5 0 0 0 1.3-2.2L11.3 2.6Zm-.4 11.6H9.1v-1.8h1.8v1.8Zm0-3.3H9.1V6.6h1.8v4.3Z"/></svg>';

const ESC_MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESC_MAP[c] ?? c);
const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);
const TAXI_MPS = 15 * 0.514; // 15 kt average

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pulseAnim = (el: HTMLElement | null, cls: string) => {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
};

export function resolveActiveRunway(current: string, available: readonly string[]): string {
  return available.includes(current) ? current : (available[0] ?? current);
}

export interface GuideHandle<FlowId extends string> {
  getFlow: () => FlowId;
  getMode: () => "arr" | "dep";
  getLang: () => Lang;
  syncFlow: (
    flow: FlowId,
    activeRunways?: { arr?: readonly string[]; dep?: readonly string[] },
    fitView?: boolean,
  ) => void;
  onStateChange: (listener: (ev: { userFlowChange: boolean }) => void) => void;
}

export function initGuide<FlowId extends string, Group extends string, ExtraKey extends string>(
  cfg: GuideConfig<FlowId, Group, ExtraKey>,
): GuideHandle<FlowId> {
  const { airport: ap, i18n } = cfg;
  const { t, tx, getLang, setLang } = i18n;
  type AnyKey = Parameters<typeof t>[0];
  const minExitS = cfg.minExitS ?? 1500;
  const fullThreshold = cfg.fullThreshold ?? 50;
  const listSep = () => (getLang() === "ja" ? "、" : ", ");

  // ---------------- state ----------------
  const state: State<FlowId> = {
    lang: navigator.language.startsWith("ja") ? "ja" : "en",
    mode: "arr",
    flow: cfg.defaultFlow,
    runway: cfg.defaultRunway,
    stand: null,
    point: null,
    option: null,
    grid: true,
    base: "pale",
    lvp: false,
    aircraft: cfg.aircraftProfiles?.[0]?.id ?? "std",
  };
  try {
    Object.assign(state, JSON.parse(localStorage.getItem(cfg.storeKey) ?? "{}"), { option: null });
  } catch { /* storage unavailable */ }
  const queryLang = new URLSearchParams(location.search).get("lang");
  if (queryLang === "en" || queryLang === "ja") state.lang = queryLang;
  if (state.lang !== "en" && state.lang !== "ja") state.lang = "en";
  if (!["pale", "photo", "none"].includes(state.base)) state.base = "pale";
  if (!cfg.lvp) state.lvp = false;
  if (cfg.aircraftProfiles && !cfg.aircraftProfiles.some((p) => p.id === state.aircraft)) {
    state.aircraft = cfg.aircraftProfiles[0]?.id ?? "std";
  }

  const save = () => {
    try { localStorage.setItem(cfg.storeKey, JSON.stringify(state)); } catch { /* ignore */ }
  };
  const activeAircraft = () => cfg.aircraftProfiles?.find((p) => p.id === state.aircraft) ?? cfg.aircraftProfiles?.[0];
  const flow = () => cfg.flows.find((f) => f.id === state.flow) ?? cfg.flows[0];
  const runways = () => {
    const base = cfg.lvp && state.lvp ? [cfg.lvp.runway] : state.mode === "arr" ? flow().arr : flow().dep;
    const acRwys = activeAircraft()?.runways;
    if (!acRwys) return base;
    const filtered = base.filter((r) => acRwys.includes(r));
    return filtered.length ? filtered : base;
  };
  state.runway = resolveActiveRunway(state.runway, runways());
  const initStands = activeAircraft()?.stands;
  if (state.stand && (!ap.stand(state.stand) || (initStands && !initStands.has(state.stand)))) state.stand = null;
  setLang(state.lang);

  // ---------------- theme ----------------
  const themeBtn = document.getElementById("theme-toggle");
  const syncThemeBtn = (mode: Theme) => {
    if (!themeBtn) return;
    themeBtn.textContent = mode === "dark" ? "☾" : "☀";
    themeBtn.setAttribute("aria-pressed", String(mode === "dark"));
  };
  const theme = initTheme(syncThemeBtn);
  themeBtn?.addEventListener("click", () => {
    theme.toggleTheme();
    pulseAnim(themeBtn, "is-animating");
  });
  bindFadeNav(".backlink");

  // ---------------- map ----------------
  const map = new MapView(
    $<HTMLElement>("map") as unknown as SVGSVGElement,
    $("rulers"),
    $("tooltip"),
    ap,
    {
      altText: (s) => t("alt", { s }),
      crossTitle: (r) => t("crossTitle", { r }),
      gatewayMap: cfg.lvp ? (g) => t("gatewayMap" as AnyKey, { g }) : undefined,
      standGroupLabel: cfg.standGroupInMapTitle
        ? (g) => t(cfg.groupKeys[g as Group])
        : undefined,
    },
  );
  const panel = $("panel");
  let mobileSheetHeight = () => panel.getBoundingClientRect().height;
  const layoutPad = (mobileBottom?: number) => {
    const mobile = innerWidth <= MOBILE_BREAKPOINT;
    map.pad = mobile
      ? { left: 0, right: 54, top: 0, bottom: mobileBottom ?? mobileSheetHeight() }
      : { left: panel.getBoundingClientRect().right, right: 76, top: 0, bottom: 0 };
  };
  const sheet = initMobileSheet(panel, {
    onHeightChange: (visibleHeight) => layoutPad(visibleHeight),
    grabberLabel: (snap) => t(snap === "peek" ? "sheetExpand" : "sheetCollapse"),
  });
  mobileSheetHeight = () => sheet.getVisibleHeight();
  layoutPad();
  addEventListener("resize", () => layoutPad());
  map.setGridVisible(state.grid);

  // ---------------- background map (GSI tiles) ----------------
  const layersBtn = $("layers"), layerMenu = $("layer-menu");
  function applyBasemap() {
    map.setBasemap(state.base);
    document.body.dataset.base = state.base;
    layerMenu.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.base === state.base)));
  }
  const setMenu = (open: boolean) => {
    layerMenu.hidden = !open;
    layersBtn.setAttribute("aria-expanded", String(open));
  };
  layersBtn.onclick = (e) => { e.stopPropagation(); setMenu(layerMenu.hidden); };
  layerMenu.querySelectorAll<HTMLElement>("button").forEach((b) => (b.onclick = () => {
    state.base = b.dataset.base as Basemap;
    applyBasemap();
    save();
    setMenu(false);
  }));
  document.addEventListener("click", (e) => { if (!layerMenu.contains(e.target as Node)) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

  // ---------------- static text ----------------
  function applyStaticText() {
    document.title = t("title" as AnyKey);
    document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((e) => (e.textContent = t(e.dataset.i18n as AnyKey)));
    document.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((e) =>
      e.setAttribute("placeholder", t(e.dataset.i18nPlaceholder as AnyKey)));
    document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((e) => {
      const s = t(e.dataset.i18nTitle as AnyKey);
      e.title = s;
      e.setAttribute("aria-label", s);
    });
    document.querySelectorAll<Element>("[data-i18n-aria]").forEach((e) =>
      e.setAttribute("aria-label", t((e as HTMLElement).dataset.i18nAria as AnyKey)));
    sheet.refreshLabel();
  }

  // ---------------- segmented controls ----------------
  function runwayName(id: string) {
    const k = cfg.runwayNames[ap.runway(id).id];
    return k ? t(k) : "";
  }
  function renderControls() {
    renderSegmented($("lang"), [{ v: "en", label: "EN" }, { v: "ja", label: "日本語" }], state.lang, (v) => {
      state.lang = v as Lang;
      setLang(state.lang);
      try { localStorage.setItem("jpn-taxi-guide-lang", state.lang); } catch { /* ignore */ }
      applyStaticText();
      map.refreshStandLabels();
      renderVatsim();
      update(false);
    });
    renderSegmented($("mode"), [{ v: "arr", label: t("arrival") }, { v: "dep", label: t("departure") }], state.mode, (v) => {
      state.mode = v as "arr" | "dep";
      if (!runways().includes(state.runway)) state.runway = runways()[0];
      state.point = null;
      update(true);
    });
    renderSegmented($("flow"), cfg.flows.map((f) => {
      const [label, sub] = cfg.flowShort(f.id, state.lang, state.mode);
      return { v: f.id, label, sub };
    }), state.flow, (v) => {
      state.flow = v as FlowId;
      if (!runways().includes(state.runway)) state.runway = runways()[0];
      state.point = null;
      pendingUserFlowChange = true;
      update(true);
    });
    const aircraftHost = document.getElementById("aircraft");
    if (aircraftHost && cfg.aircraftProfiles) {
      renderSegmented(
        aircraftHost,
        cfg.aircraftProfiles.map((p) => ({ v: p.id, label: t(p.label), sub: p.sub ? t(p.sub) : undefined })),
        state.aircraft,
        (v) => {
          state.aircraft = v;
          const nextAc = activeAircraft();
          if (state.stand && nextAc?.stands && !nextAc.stands.has(state.stand)) state.stand = null;
          state.runway = resolveActiveRunway(state.runway, runways());
          state.point = null;
          state.option = null;
          update(true);
        },
      );
      const hintEl = document.getElementById("aircraft-hint");
      const ac = activeAircraft();
      if (hintEl && ac) hintEl.textContent = t(ac.hint);
    }
    const f = flow();
    $("flow-hint").textContent = t("flowHint", { name: tx(f.name), arr: f.arr.join(" / "), dep: f.dep.join(" / ") });
    renderSegmented($("runway"), runways().map((r) => ({ v: r, label: r, sub: `${ap.runway(r).id} · ${runwayName(r)}` })), state.runway, (v) => {
      state.runway = v;
      state.point = null;
      update(true);
    });
  }

  // ---------------- stands ----------------
  let popStand = false;
  let popPoint = false;
  let popOption = false;
  const searchEl = $<HTMLInputElement>("stand-search");
  searchEl.addEventListener("input", () => renderStands());
  function renderStands() {
    const q = searchEl.value.trim().toUpperCase();
    const allowedStands = activeAircraft()?.stands;
    const groups = Object.fromEntries(cfg.groups.map((g) => [g, [] as string[]])) as Record<Group, string[]>;
    for (const s of ap.data.stands) {
      if (allowedStands && !allowedStands.has(s.ref)) continue;
      if (q && !s.ref.toUpperCase().startsWith(q) && s.group.toUpperCase() !== q) continue;
      groups[s.group].push(s.ref);
    }
    const html = (Object.entries(groups) as [Group, string[]][])
      .filter(([, l]) => l.length)
      .map(([g, l]) => `<div class="stand-group"><h3><span>${esc(t(cfg.groupKeys[g]))}</span><span>${l.length}</span></h3><div class="stand-grid">${
        l.map((r) => `<button class="stand${r === state.stand ? ` selected${popStand ? " just-picked" : ""}` : ""}" data-ref="${esc(r)}">${esc(r)}</button>`).join("")
      }</div></div>`)
      .join("");
    popStand = false;
    const box = $("stands");
    box.innerHTML = html || `<div class="empty">${esc(t("noMatch", { q: searchEl.value }))}</div>`;
    box.querySelectorAll<HTMLButtonElement>(".stand").forEach((b) => (b.onclick = () => pickStand(b.dataset.ref!)));
  }
  function pickStand(ref: string) {
    state.stand = ref;
    state.option = null;
    popStand = true;
    update(true);
    // scroll only the stand list container so mobile panels keep their header visible
    const box = $("stands");
    const b = box.querySelector<HTMLElement>(`[data-ref="${CSS.escape(ref)}"]`);
    if (!b) return;
    const br = b.getBoundingClientRect(), sr = box.getBoundingClientRect();
    if (br.top < sr.top + 4) box.scrollTop += br.top - sr.top - 4;
    else if (br.bottom > sr.bottom - 4) box.scrollTop += br.bottom - sr.bottom + 4;
  }
  map.onStand = pickStand;

  // ---------------- points (exits / entries) ----------------
  interface UiPoint { key: string; label: string; sub: string; side?: "L" | "R"; s: number; at: XY; anchor: XY }
  function pointsFor(): UiPoint[] {
    const refStand = state.stand ? ap.stand(state.stand) : state.mode === "dep" && cfg.depFilterSide ? ap.data.stands[0] : undefined;
    const side = refStand ? ap.sideOf(state.runway, [refStand.x, refStand.y]) : undefined;
    if (state.mode === "arr") {
      const all = ap.exits(state.runway);
      const near = side ? all.filter((e) => e.side === side) : [];
      const list = near.length ? near : all;
      const lvp = cfg.lvp && state.lvp ? list.filter((e) => cfg.lvp!.exits.includes(e.ref)) : [];
      return (lvp.length ? lvp : list).map((e) => ({
        key: exitKey(e), label: e.ref, side: e.side, s: e.s, sub: `${(e.s / 1000).toFixed(1)} km`,
        at: e.pin, anchor: ap.xy[e.node],
      }));
    }
    const end = ap.end(state.runway);
    const all = ap.junctions(state.runway).filter((j) => j.s < (end.sMax - end.sMin) * 0.5);
    const near = cfg.depFilterSide && side ? all.filter((j) => j.side === side) : [];
    const acEntries = activeAircraft()?.entries?.[state.runway];
    const publishedRem = cfg.entryRemainingM?.[state.runway];
    return (near.length ? near : all)
      .filter((j, i, l) => l.findIndex((x) => x.ref === j.ref) === i)
      .filter((j) => !cfg.lvp || !state.lvp || cfg.lvp.entries.includes(j.ref))
      .filter((j) => !acEntries || acEntries.includes(j.ref))
      .map((j) => {
        const remM = publishedRem?.[j.ref] ?? (end.sMax - j.s);
        return {
          key: j.ref, label: j.ref, s: j.s,
          sub: j.s < fullThreshold ? t("full") : t("remain", { d: `${(remM / 1000).toFixed(1)} km` }),
          at: j.pin ?? ap.xy[j.node], anchor: ap.xy[j.node],
        };
      });
  }

  function renderPoints(opts: BasePlanOption[], sel: BasePlanOption | undefined) {
    const pts = pointsFor();
    $("point-title").textContent = t(state.mode === "arr" ? "exit" : "entry", { rwy: state.runway });
    const used = sel ? (state.mode === "arr" ? sel.exit && exitKey(sel.exit) : sel.entry?.ref) : undefined;
    const usedLabel = used && state.mode === "arr" ? `${used.slice(0, -1)} ${t(used.endsWith("L") ? "left" : "right")}` : used;
    const recSides = new Set(opts.map((o) => o.template.side).filter(Boolean));
    const recExits = cfg.recommendedExits?.[state.runway];
    const chips = [
      `<button class="chip${state.point === null ? ` selected${popPoint ? " just-picked" : ""}` : ""}" data-k="">${t(state.mode === "arr" ? "auto" : "standard")}${usedLabel && state.point === null ? `<span class="sub">${esc(usedLabel)}</span>` : ""}</button>`,
      ...pts.map((p) => {
        const rec = state.mode === "arr" && (
          recExits ? recExits.includes(p.label) : Boolean(p.side && recSides.has(p.side) && p.s >= minExitS)
        );
        const arrow = p.side ? (p.side === "L" ? ARROW_L : ARROW_R) : "";
        const title = `${p.side ? t(p.side === "L" ? "leftExit" : "rightExit") : t("enterRunway")} · ${t("gridRef", { g: map.gridRef(p.anchor) })}`;
        return `<button class="chip${state.point === p.key ? ` selected${popPoint ? " just-picked" : ""}` : ""}${rec ? " rec" : ""}" data-k="${esc(p.key)}" title="${esc(title)}">${arrow}${esc(p.label)}<span class="sub">${esc(p.sub)}</span></button>`;
      }),
    ];
    popPoint = false;
    const box = $("points");
    box.innerHTML = chips.join("");
    box.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => (b.onclick = () => pickPoint(b.dataset.k || null)));
    const mp: MapPoint[] = pts.map((p) => ({ key: p.key, label: p.label, at: p.at, anchor: p.anchor }));
    map.setPoints(mp, state.point ?? used ?? null);
  }
  function pickPoint(k: string | null) {
    state.point = state.point === k ? null : k;
    state.option = null;
    popPoint = true;
    update(true);
  }
  map.onPoint = (k) => pickPoint(k);

  // ---------------- result ----------------
  function stepRow(icon_: string, title: string, sub: string, d: string, cls = "", at?: XY) {
    return `<li class="${cls}" ${at ? `data-at="${at.join(",")}"` : ""}><span class="ico">${icon_}</span><span class="txt">${title}${sub ? `<small>${sub}</small>` : ""}</span><span class="d">${d}</span></li>`;
  }
  const sign = (r: string, cls = "") => `<span class="sign ${cls}">${esc(r)}</span>`;
  const th = (key: AnyKey, vars: Record<string, string>) => {
    const marks: Record<string, string> = {};
    const safe = Object.fromEntries(Object.entries(vars).map(([k, v], i) => ((marks[`\u0000${i}\u0000`] = v), [k, `\u0000${i}\u0000`])));
    let s = esc(t(key, safe));
    for (const [m, v] of Object.entries(marks)) s = s.replace(m, v);
    return s;
  };

  function renderResult(opts: BasePlanOption[], selIdx: number, animateCard: boolean) {
    const box = $("result");
    if (!state.stand) {
      popOption = false;
      box.innerHTML = `<div class="card placeholder"><svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg>${esc(t("pickStand", { dir: t(state.mode === "arr" ? "dirArr" : "dirDep") }))}</div>`;
      return;
    }
    if (!opts.length) {
      popOption = false;
      box.innerHTML = `<div class="card placeholder${animateCard ? " card-enter" : ""}">${esc(t("noRoute", { s: state.stand, p: t(state.mode === "arr" ? "noRouteArr" : "noRouteDep") }))}</div>`;
      return;
    }
    const o = opts[selIdx];
    const best = bestIndex(opts);
    const stand = ap.stand(state.stand)!;
    const mins = Math.max(1, Math.round(o.length / TAXI_MPS / 60));
    const spot = sign(`Spot ${stand.ref}`, "spot");

    const chipLabel = (p: BasePlanOption) => {
      const refs = [...new Set(p.steps.map((s) => s.ref).filter(Boolean))];
      return refs.length ? esc(refs.join("·")) : esc(t("direct"));
    };
    const optionChips = opts.length > 1
      ? `<div class="options">${opts.map((p, i) => `<button class="chip${i === selIdx ? ` selected${popOption ? " just-picked" : ""}` : ""}" data-i="${i}">${chipLabel(p)}<span class="sub">${fmtDist(p.length)}${i === best ? ` · ${esc(t("shortest"))}` : ""}</span></button>`).join("")}</div>`
      : "";
    popOption = false;

    const signs = o.summary.split(" → ")
      .map((p) => p.startsWith("Spot") ? sign(p, "spot") : p.startsWith("RWY") ? sign(p.replace("RWY ", ""), "rw") : sign(p))
      .join('<span class="arrow">›</span>');

    const notices: string[] = [];
    if (cfg.lvp && state.lvp) notices.push(`<div class="notice warn">${WARN}<span>${esc(t("lvpNotice" as AnyKey))}</span></div>`);
    if (o.template.note) notices.push(`<div class="notice info">${INFO}<span>${esc(tx(o.template.note))}</span></div>`);
    if (o.crossings.length) notices.push(`<div class="notice warn">${WARN}<span>${esc(t("crossWarn", { r: o.crossings.join(listSep()) }))}</span></div>`);
    if (o.missed.length) notices.push(`<div class="notice warn">${WARN}<span>${esc(t("missedWarn", { t: o.missed.join(listSep()) }))}</span></div>`);
    for (const n of o.notices ?? []) {
      notices.push(`<div class="notice ${n.kind}">${n.kind === "warn" ? WARN : INFO}<span>${esc(tx(n.text))}</span></div>`);
    }

    const rows: string[] = [];
    let gatewayAt = -1;
    if (o.gateway) {
      let bd = Infinity;
      o.steps.forEach((s, i) => {
        const d = Math.hypot(s.at[0] - o.gateway!.at[0], s.at[1] - o.gateway!.at[1]);
        if (d < bd) { bd = d; gatewayAt = i; }
      });
    }
    o.steps.forEach((s, i) => {
      const name = s.ref ? sign(s.ref) : esc(t("apron"));
      const grid = esc(t("gridRef", { g: map.gridRef(s.at) }));
      if (i === 0) {
        if (state.mode === "arr" && o.exit) {
          rows.push(stepRow(
            icon(o.exit.side === "L" ? "left" : "right"),
            th("vacate", { rwy: esc(state.runway), x: sign(o.exit.ref), side: esc(t(o.exit.side === "L" ? "sideL" : "sideR")) }),
            esc(t("fromThr", { d: fmtDist(o.exit.s), g: map.gridRef(s.at) })), fmtDist(s.length), "", s.at));
        } else {
          rows.push(stepRow(icon("start"), th("push", { s: spot, t: name }), esc(t("gridRef", { g: map.gridRef([stand.x, stand.y]) })), fmtDist(s.length), "", s.at));
        }
      } else {
        rows.push(stepRow(icon(s.turn === "start" ? "straight" : s.turn), th(`turn_${s.turn}` as AnyKey, { t: name }), grid, fmtDist(s.length), "", s.at));
      }
      if (s.crossing) {
        const c = o.crossAt.find((x) => x.rw === s.crossing);
        rows.push(stepRow(icon("cross"), esc(t("cross", { r: s.crossing })), esc(t("crossSub")), "", "cross", c?.at));
      }
      if (i === gatewayAt && o.gateway) {
        const sub = o.gateway.sub ? tx(o.gateway.sub) : t("gatewaySub" as AnyKey);
        rows.push(stepRow(
          icon("gate"),
          th("gatewayTitle" as AnyKey, { g: sign(o.gateway.ref) }),
          esc(sub), "", "gateway", o.gateway.at));
      }
    });
    if (state.mode === "arr") {
      const grp = cfg.groups.length === 1
        ? t("gridRef", { g: map.gridRef([stand.x, stand.y]) })
        : `${t(cfg.groupKeys[stand.group])} · ${t("gridRef", { g: map.gridRef([stand.x, stand.y]) })}`;
      rows.push(stepRow(icon("end"), th("arrive", { s: spot }), esc(grp), "", "end", [stand.x, stand.y]));
    } else if (o.entry) {
      const pubRem = cfg.entryRemainingM?.[state.runway]?.[o.entry.ref];
      const remM = pubRem ?? (ap.end(state.runway).sMax - o.entry.s);
      const avail = o.entry.s < fullThreshold ? t("fullTo") : t("avail", { d: fmtDist(remM) });
      rows.push(stepRow(icon("hold"), th("holdAt", { x: sign(o.entry.ref) }), esc(t("holdSub", { rwy: state.runway, avail })), "", "end", ap.xy[o.entry.node]));
    }

    box.innerHTML = `<div class="card${animateCard ? " card-enter" : ""}">
      ${optionChips}
      <div class="result-head">
        <div class="big">${(o.length / 1000).toFixed(1)}<small>km</small></div>
        <div class="meta">${esc(t("minutes", { m: mins }))}<br/>${esc(t(state.mode === "arr" ? "arrival" : "departure"))} · ${esc(tx(flow().name))}</div>
      </div>
      <div class="signs">${signs}</div>
      ${notices.join("")}
      <ol class="steps">${rows.join("")}</ol>
    </div>`;
    box.querySelectorAll<HTMLButtonElement>(".options .chip").forEach((b) => (b.onclick = () => pickOption(+b.dataset.i!)));
    box.querySelectorAll<HTMLLIElement>(".steps li[data-at]").forEach((li) => {
      li.onclick = () => {
        pulseAnim(li, "is-focused");
        if (sheet.isMobile() && sheet.getSnap() === "full") sheet.setSnap("mid");
        const [x, y] = li.dataset.at!.split(",").map(Number);
        map.fitPoints([[x, y]], true, 420);
      };
    });
  }
  function pickOption(i: number) {
    state.option = i;
    popOption = true;
    update(true);
  }
  map.onAlt = pickOption;

  // ---------------- update ----------------
  let lastRouteKey = "";
  let pendingUserFlowChange = false;
  const stateListeners: Array<(ev: { userFlowChange: boolean }) => void> = [];
  function update(fitView: boolean) {
    const userFlowChange = pendingUserFlowChange;
    pendingUserFlowChange = false;
    const ac = activeAircraft();
    if (state.stand && ac?.stands && !ac.stands.has(state.stand)) state.stand = null;
    state.runway = resolveActiveRunway(state.runway, runways());
    save();
    renderControls();
    renderStands();
    map.setAllowedStands(ac?.stands ?? null);
    map.setAllowedRunways(ac?.runways ?? null);
    if (cfg.mapOverlays) {
      map.setOverlays(cfg.mapOverlays({
        aircraft: cfg.aircraftProfiles ? state.aircraft : undefined,
        mode: state.mode,
        runway: state.runway,
        lvp: state.lvp,
        lang: state.lang,
      }));
    }
    map.selectStand(state.stand);
    map.setActiveRunway(ap.end(state.runway), state.mode);
    const opts = state.stand
      ? cfg.plan(ap, {
          mode: state.mode,
          flow: state.flow,
          runway: state.runway,
          stand: state.stand,
          point: state.point ?? undefined,
          lvp: cfg.lvp ? state.lvp : undefined,
          aircraft: cfg.aircraftProfiles ? state.aircraft : undefined,
        })
      : [];
    if (state.option === null || state.option >= opts.length) state.option = opts.length ? bestIndex(opts) : null;
    const sel = state.option !== null ? opts[state.option] : undefined;
    const key = `${state.mode}|${state.runway}|${state.stand}|${state.point}|${state.option}|${state.lvp}|${state.aircraft}`;
    const routeChanged = key !== lastRouteKey;
    renderPoints(opts, sel);
    renderResult(opts, state.option ?? 0, routeChanged && lastRouteKey !== "");

    if (routeChanged) map.setRoute(opts, state.option ?? 0);
    if (fitView && routeChanged) {
      layoutPad();
      if (sel) map.fitPoints(sel.line);
      else {
        const r = ap.runway(state.runway);
        map.fitPoints([r.p0, r.p1], true);
      }
    }
    lastRouteKey = key;
    for (const listener of stateListeners) listener({ userFlowChange });
  }

  // ---------------- LVP switch (when present) ----------------
  const lvpToggle = document.getElementById("lvp-toggle") as HTMLInputElement | null;
  if (lvpToggle && cfg.lvp) {
    lvpToggle.checked = state.lvp;
    lvpToggle.onchange = () => {
      state.lvp = lvpToggle.checked;
      state.runway = resolveActiveRunway(state.runway, runways());
      state.point = null;
      state.option = null;
      update(true);
    };
  }

  // ---------------- VATSIM live position ----------------
  const VATSIM_STORE_KEY = "jpn-taxi-guide-vatsim";
  const vatsimSection = document.createElement("section");
  vatsimSection.className = "vatsim";
  vatsimSection.setAttribute("aria-labelledby", "vatsim-title");
  vatsimSection.innerHTML = `
    <h2 id="vatsim-title" data-i18n="vatsim"></h2>
    <form class="vatsim-form" id="vatsim-form" novalidate>
      <label class="search vatsim-input">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 11.6 7.5 17 10.5v1.6L11.6 10.7 11.2 15l2.3 1.4v1.3L10 16.7l-3.5 1v-1.3L8.8 15 8.4 10.7 3 12.1v-1.6l5.4-3Z" fill="currentColor" stroke="none"/></svg>
        <input id="vatsim-cid" type="text" inputmode="numeric" pattern="[0-9]*" data-i18n-placeholder="vatsimPlaceholder" autocomplete="off" />
      </label>
      <button type="submit" class="vatsim-btn" id="vatsim-btn"></button>
    </form>
    <div class="vatsim-status" id="vatsim-status" role="status" aria-live="polite" hidden></div>
    <p class="hint" id="vatsim-hint" data-i18n="vatsimHint"></p>
  `;
  $("mode").insertAdjacentElement("afterend", vatsimSection);

  const vatsimForm = $<HTMLFormElement>("vatsim-form");
  const vatsimInput = $<HTMLInputElement>("vatsim-cid");
  const vatsimBtn = $<HTMLButtonElement>("vatsim-btn");
  const vatsimStatus = $("vatsim-status");
  const vatsimHint = $("vatsim-hint");

  let vatsimState: VatsimState = { status: "idle" };
  let vatsimInvalid = false;
  let vatsimLocalPos: XY | null = null;
  let vatsimTrack: XY[] = [];
  let vatsimTrackCallsign = "";
  let ageTimer: ReturnType<typeof setInterval> | null = null;
  let autoCenterPending = false;

  const saveVatsim = (cid: string, active: boolean) => {
    try { localStorage.setItem(VATSIM_STORE_KEY, JSON.stringify({ cid, active })); } catch { /* ignore */ }
  };

  function formatRefreshAge(fetchedAt: number): string {
    const sec = Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000));
    return sec >= 60 ? t("vatsimAgoMin", { m: Math.floor(sec / 60) }) : t("vatsimAgoSec", { s: sec });
  }

  function syncAgeTimer(fetchedAt: number | null) {
    if (ageTimer !== null) {
      clearInterval(ageTimer);
      ageTimer = null;
    }
    if (fetchedAt === null) return;
    ageTimer = setInterval(() => {
      const ageEl = document.getElementById("vatsim-age");
      if (ageEl) ageEl.textContent = formatRefreshAge(fetchedAt);
    }, 1000);
  }

  function clearVatsimTrack() {
    vatsimTrack = [];
    vatsimTrackCallsign = "";
  }

  function centerOnAircraft() {
    if (!vatsimLocalPos) return;
    if (sheet.isMobile() && sheet.getSnap() === "full") sheet.setSnap("mid");
    layoutPad();
    map.fitPoints([vatsimLocalPos], true, 650);
  }
  map.onAircraft = centerOnAircraft;

  function formatPilotSummary(pilot: VatsimPilot, pos: XY, near: boolean, distM: number): { label: string; title: string } {
    const id = pilot.callsign || `CID ${pilot.cid}`;
    const hdg = `${String(pilot.heading).padStart(3, "0")}°`;
    const parts = [id, `${pilot.groundspeed} kt`, `HDG ${hdg}`];
    if (near && map.inGrid(pos)) parts.push(t("gridRef", { g: map.gridRef(pos) }));
    else if (!near) parts.push(t("vatsimAway", { d: (distM / 1000).toFixed(distM < 100_000 ? 1 : 0) }));
    const titleParts = [
      pilot.aircraft ? `${id} (${pilot.aircraft})` : id,
      `${pilot.groundspeed} kt`,
      `HDG ${hdg}`,
      `${pilot.altitude} ft`,
    ];
    if (near && map.inGrid(pos)) titleParts.push(t("gridRef", { g: map.gridRef(pos) }));
    return { label: parts.join(" · "), title: titleParts.join(" · ") };
  }

  function updateVatsimButton() {
    const activeCid = tracker.getCid();
    const sameCid = activeCid !== null && parseCid(vatsimInput.value) === activeCid;
    vatsimBtn.textContent = t(sameCid ? "vatsimStop" : "vatsimTrack");
    vatsimBtn.classList.toggle("stop", sameCid);
  }

  function syncPilotOnMap(pilot: VatsimPilot, stale: boolean): { near: boolean; label: string } {
    const pos = toLocal(ap.data.origin, pilot.latitude, pilot.longitude);
    const distM = Math.hypot(pos[0], pos[1]);
    const near = distM <= VATSIM_NEAR_AIRPORT_M;
    vatsimLocalPos = near ? pos : null;
    const { label, title } = formatPilotSummary(pilot, pos, near, distM);
    if (near) {
      map.setAircraft({
        at: pos,
        heading: pilot.heading,
        callsign: pilot.callsign || String(pilot.cid),
        title,
        ...(stale ? { stale: true } : {}),
        track: vatsimTrack,
      });
    } else {
      map.setAircraft(null);
    }
    return { near, label };
  }

  function renderVatsim() {
    updateVatsimButton();
    if (vatsimInvalid) {
      syncAgeTimer(null);
      vatsimLocalPos = null;
      map.setAircraft(null);
      vatsimStatus.hidden = false;
      vatsimHint.hidden = true;
      vatsimStatus.innerHTML = `<span class="vatsim-dot error"></span><span class="vatsim-body"><span class="vatsim-msg">${esc(t("vatsimInvalidCid"))}</span></span>`;
      return;
    }
    if (vatsimState.status === "idle") {
      syncAgeTimer(null);
      vatsimLocalPos = null;
      map.setAircraft(null);
      vatsimStatus.hidden = true;
      vatsimHint.hidden = false;
      return;
    }
    vatsimStatus.hidden = false;
    vatsimHint.hidden = true;

    if (vatsimState.status === "loading") {
      syncAgeTimer(null);
      vatsimLocalPos = null;
      map.setAircraft(null);
      vatsimStatus.innerHTML = `<span class="vatsim-dot loading"></span><span class="vatsim-body"><span class="vatsim-msg">${esc(t("vatsimLoading"))}</span></span>`;
      return;
    }
    if (vatsimState.status === "offline") {
      vatsimLocalPos = null;
      autoCenterPending = false;
      map.setAircraft(null);
      const age = `<span class="vatsim-age" id="vatsim-age" aria-live="off">${esc(formatRefreshAge(vatsimState.fetchedAt))}</span>`;
      vatsimStatus.innerHTML = `<span class="vatsim-dot offline"></span><span class="vatsim-body"><span class="vatsim-msg">${esc(t("vatsimOffline", { cid: vatsimState.cid }))}</span>${age}</span>`;
      syncAgeTimer(vatsimState.fetchedAt);
      return;
    }

    if (vatsimState.status === "error") {
      if (vatsimState.pilot) {
        syncPilotOnMap(vatsimState.pilot, true);
      } else {
        vatsimLocalPos = null;
        map.setAircraft(null);
      }
      const age = vatsimState.fetchedAt !== null
        ? `<span class="vatsim-age" id="vatsim-age" aria-live="off">${esc(formatRefreshAge(vatsimState.fetchedAt))}</span>`
        : "";
      vatsimStatus.innerHTML = `<span class="vatsim-dot error"></span><span class="vatsim-body"><span class="vatsim-msg">${esc(t("vatsimError"))}</span>${age}</span>`;
      syncAgeTimer(vatsimState.fetchedAt);
      return;
    }

    const { near, label } = syncPilotOnMap(vatsimState.pilot, false);
    if (near && autoCenterPending) {
      autoCenterPending = false;
      centerOnAircraft();
    } else if (!near) {
      autoCenterPending = false;
    }
    const locateBtn = near
      ? `<button type="button" class="vatsim-locate" id="vatsim-locate">${esc(t("vatsimLocate"))}</button>`
      : "";
    const age = `<span class="vatsim-age" id="vatsim-age" aria-live="off">${esc(formatRefreshAge(vatsimState.fetchedAt))}</span>`;
    vatsimStatus.innerHTML = `<span class="vatsim-dot ${near ? "live" : "away"}"></span><span class="vatsim-body"><span class="vatsim-msg">${esc(label)}</span>${age}</span>${locateBtn}`;
    syncAgeTimer(vatsimState.fetchedAt);
    const btn = document.getElementById("vatsim-locate");
    if (btn) btn.onclick = centerOnAircraft;
  }

  const tracker = new VatsimTracker((next) => {
    vatsimState = next;
    if (next.status === "idle" || next.status === "loading" || next.status === "offline") {
      clearVatsimTrack();
    } else if (next.status === "online") {
      const pos = toLocal(ap.data.origin, next.pilot.latitude, next.pilot.longitude);
      if (Math.hypot(pos[0], pos[1]) <= VATSIM_NEAR_AIRPORT_M) {
        if (next.pilot.callsign !== vatsimTrackCallsign) {
          vatsimTrackCallsign = next.pilot.callsign;
          vatsimTrack = [pos];
        } else {
          vatsimTrack = appendTrackPoint(vatsimTrack, pos);
        }
      } else {
        clearVatsimTrack();
      }
    }
    renderVatsim();
  });

  vatsimInput.addEventListener("input", () => {
    if (vatsimInvalid) {
      vatsimInvalid = false;
      renderVatsim();
    } else {
      updateVatsimButton();
    }
  });

  vatsimForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = vatsimInput.value.trim();
    if (!raw) {
      vatsimInvalid = false;
      saveVatsim("", false);
      tracker.stop();
      return;
    }
    const cid = parseCid(raw);
    if (cid === null) {
      vatsimInvalid = true;
      tracker.stop();
      return;
    }
    vatsimInvalid = false;
    if (tracker.getCid() === cid) {
      saveVatsim(String(cid), false);
      tracker.stop();
      return;
    }
    vatsimInput.value = String(cid);
    saveVatsim(String(cid), true);
    autoCenterPending = true;
    tracker.start(cid);
  });

  addEventListener("pagehide", () => {
    syncAgeTimer(null);
    tracker.dispose();
  });

  // ---------------- map buttons ----------------
  const zoomInBtn = $("zoom-in");
  const zoomOutBtn = $("zoom-out");
  const fitBtn = $("fit");
  zoomInBtn.onclick = () => { pulseAnim(zoomInBtn, "is-animating"); map.zoomBy(1.6, undefined, undefined, true); };
  zoomOutBtn.onclick = () => { pulseAnim(zoomOutBtn, "is-animating"); map.zoomBy(1 / 1.6, undefined, undefined, true); };
  fitBtn.onclick = () => { pulseAnim(fitBtn, "is-animating"); map.fitAll(); };
  const gridBtn = $("grid-toggle");
  gridBtn.setAttribute("aria-pressed", String(state.grid));
  gridBtn.onclick = () => {
    state.grid = !state.grid;
    gridBtn.setAttribute("aria-pressed", String(state.grid));
    pulseAnim(gridBtn, "is-animating");
    map.setGridVisible(state.grid);
    save();
  };
  applyStaticText();
  map.fitAll(false);
  applyBasemap();
  update(false);
  try {
    const savedVatsim = JSON.parse(localStorage.getItem(VATSIM_STORE_KEY) ?? "null") as { cid?: unknown; active?: unknown } | null;
    const savedCid = typeof savedVatsim?.cid === "string" ? parseCid(savedVatsim.cid) : null;
    if (savedCid !== null) {
      vatsimInput.value = String(savedCid);
      if (savedVatsim?.active === true) {
        autoCenterPending = !state.stand;
        tracker.start(savedCid);
      }
    }
  } catch { /* storage unavailable */ }
  renderVatsim();
  if (state.stand) requestAnimationFrame(() => { lastRouteKey = ""; update(true); });

  return {
    getFlow: () => state.flow,
    getMode: () => state.mode,
    getLang: () => state.lang,
    syncFlow: (nextFlow, activeRunways, fitView = false) => {
      if (!cfg.flows.some((f) => f.id === nextFlow)) return;
      const prevRunway = state.runway;
      state.flow = nextFlow;
      const pool = runways();
      const preferred = activeRunways?.[state.mode]?.filter((r) => pool.includes(r)) ?? [];
      if (preferred.length && !preferred.includes(state.runway)) {
        state.runway = preferred[0];
      } else if (!pool.includes(state.runway)) {
        state.runway = pool[0];
      }
      if (state.runway !== prevRunway) {
        state.point = null;
        state.option = null;
      }
      update(fitView);
    },
    onStateChange: (listener) => {
      stateListeners.push(listener);
    },
  };
}
