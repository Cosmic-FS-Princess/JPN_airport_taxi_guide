// SPDX-License-Identifier: GPL-3.0-or-later
// RJTT live runway operations widget backed by LiveryAPI's MLIT Ntrack scraper.
import type { GuideHandle } from "../../../src/shared/guide.ts";
import type { I18nInstance, Lang } from "../../../src/shared/i18n.ts";
import type { ExtraKey } from "./i18n.ts";
import type { FlowId } from "./procedures.ts";

export const NTRACK_SOURCE_URL = "https://www.ntrack.mlit.go.jp/NtrackTop/show";
export const NTRACK_IMAGE_BASE = "https://www.ntrack.mlit.go.jp/NtrackTop/img/atis/";
export const NTRACK_API_URL = "https://api.xn--3ckue.jp/api/v1/rjtt/ntrack";
export const NTRACK_POLL_MS = 5 * 60_000;

const VALID_IMAGE_CODE = /^[a-zA-Z0-9_-]{1,32}$/;
const VALID_RJTT_RUNWAY = /^(?:34[LR]|16[LR]|04|22|05|23)$/;

const CODE_LABELS_EN: Record<string, string> = {
  dnfi1: "North wind · Fair weather",
  dnfi2: "North wind · Fair weather",
  dnfo1: "North wind · Non-fair weather",
  dnfo2: "North wind · Non-fair weather",
  dsfi1: "South · Bay (Fair weather)",
  dsfi2: "South · City (Fair weather)",
  dsfo1: "South · Bay (Non-fair weather)",
  dsfo2: "South · City (Non-fair weather)",
  nb: "Over-bay route (Night / Early AM)",
  non: "No pattern displayed",
};

const CODE_LABELS_JA: Record<string, string> = {
  dnfi1: "日中帯北風 好天時",
  dnfi2: "日中帯北風 好天時",
  dnfo1: "日中帯北風 好天時以外",
  dnfo2: "日中帯北風 好天時以外",
  dsfi1: "日中帯南風 好天時",
  dsfi2: "日中帯南風 好天時（新飛行経路）",
  dsfo1: "日中帯南風 好天時以外",
  dsfo2: "日中帯南風 好天時以外（新飛行経路）",
  nb: "海上経路飛行中",
  non: "運用状況表示なし",
};

const FLOW_NAMES: Record<FlowId, Record<Lang, string>> = {
  N: { en: "North", ja: "北風" },
  SA: { en: "South · Bay", ja: "南風 好天" },
  SC: { en: "South · City", ja: "南風 都心" },
};

export interface NtrackSnapshot {
  sourceUrl: string;
  label: string;
  imageCode: string;
  imageUrl: string;
  updatedAt: string;
  atis: string;
  flow: FlowId | null;
  arrRunways: string[];
  depRunways: string[];
  fetchedAt: string | null;
  stale: boolean;
}

export type NtrackState =
  | { status: "loading" }
  | { status: "ready"; data: NtrackSnapshot }
  | { status: "error"; data: NtrackSnapshot | null };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function parseRunwayList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const r = item.trim().toUpperCase();
    if (VALID_RJTT_RUNWAY.test(r) && !out.includes(r)) out.push(r);
  }
  return out;
}

export function inferFlowFromSnapshot(
  imageCode: string,
  arrRunways: readonly string[],
  depRunways: readonly string[],
  label: string,
): FlowId | null {
  switch (imageCode) {
    case "dnfi1":
    case "dnfi2":
    case "dnfo1":
    case "dnfo2":
      return "N";
    case "dsfi1":
    case "dsfo1":
      return "SA";
    case "dsfi2":
    case "dsfo2":
      return "SC";
  }
  if (arrRunways.includes("16L") || arrRunways.includes("16R")) return "SC";
  if (arrRunways.includes("22") || arrRunways.includes("23")) return "SA";
  if (arrRunways.includes("34L") || arrRunways.includes("34R")) return "N";
  if (depRunways.includes("05") || depRunways.includes("34L") || depRunways.includes("34R")) return "N";
  if (depRunways.includes("22")) return "SC";
  if (depRunways.includes("16L") || depRunways.includes("16R")) return "SA";
  if (label.includes("北風")) return "N";
  if (label.includes("新飛行経路") || label.includes("都心")) return "SC";
  if (label.includes("南風")) return "SA";
  return null;
}

/** Validate and normalize the JSON payload returned by GET /api/v1/rjtt/ntrack. */
export function parseNtrackPayload(raw: unknown): NtrackSnapshot {
  if (!isRecord(raw)) throw new Error("Invalid Ntrack payload");
  const code = typeof raw.image_code === "string" ? raw.image_code.trim().toLowerCase() : "";
  if (!VALID_IMAGE_CODE.test(code)) throw new Error("Invalid Ntrack image_code");

  const label = typeof raw.label === "string" ? raw.label.trim() : "";
  const updatedAt = typeof raw.updated_at === "string" ? raw.updated_at.trim() : "";
  const atis = typeof raw.atis === "string" ? raw.atis.trim() : "";
  const arrRunways = parseRunwayList(raw.arr_runways);
  const depRunways = parseRunwayList(raw.dep_runways);
  const rawFlow = typeof raw.flow === "string" ? raw.flow.trim().toUpperCase() : "";
  const flow: FlowId | null =
    rawFlow === "N" || rawFlow === "SA" || rawFlow === "SC"
      ? rawFlow
      : inferFlowFromSnapshot(code, arrRunways, depRunways, label);
  const fetchedAt = typeof raw.fetched_at === "string" && raw.fetched_at.trim() ? raw.fetched_at.trim() : null;
  const stale = raw.stale === true;

  return {
    sourceUrl: NTRACK_SOURCE_URL,
    label,
    imageCode: code,
    // Always construct the official MLIT image URL from the validated code.
    imageUrl: `${NTRACK_IMAGE_BASE}${code}.png`,
    updatedAt,
    atis,
    flow,
    arrRunways,
    depRunways,
    fetchedAt,
    stale,
  };
}

export function formatNtrackLabel(snap: NtrackSnapshot, lang: Lang): string {
  if (lang === "ja") return snap.label || CODE_LABELS_JA[snap.imageCode] || snap.imageCode;
  return CODE_LABELS_EN[snap.imageCode] || snap.label || snap.imageCode;
}

/**
 * Auto-sync to the left flow selector once on initial load, unless the user
 * already manually selected another flow.
 */
export function shouldAutoSyncFlow(opts: {
  hasAutoSynced: boolean;
  userOverrodeFlow: boolean;
  flow: FlowId | null;
}): boolean {
  return !opts.hasAutoSynced && !opts.userOverrodeFlow && opts.flow !== null;
}

export function resolveNtrackUrl(): string {
  const env = (import.meta as { env?: Record<string, unknown> }).env;
  const custom = typeof env?.VITE_NTRACK_URL === "string" ? env.VITE_NTRACK_URL.trim() : "";
  return custom || NTRACK_API_URL;
}

export async function fetchNtrackStatus(
  url = resolveNtrackUrl(),
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<NtrackSnapshot> {
  const res = await fetchImpl(url, { signal });
  if (!res.ok) throw new Error(`Ntrack HTTP ${res.status}`);
  const data: unknown = await res.json();
  return parseNtrackPayload(data);
}

export interface NtrackTrackerOptions {
  url?: string;
  intervalMs?: number;
  fetchImpl?: typeof fetch;
}

export class NtrackTracker {
  private readonly onState: (state: NtrackState) => void;
  private readonly url: string;
  private readonly intervalMs: number;
  private readonly fetchImpl: typeof fetch;
  private running = false;
  private lastData: NtrackSnapshot | null = null;
  private lastFetchAt = 0;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller: AbortController | null = null;
  private readonly handleVisibility: () => void;

  constructor(onState: (state: NtrackState) => void, opts: NtrackTrackerOptions = {}) {
    this.onState = onState;
    this.url = opts.url ?? resolveNtrackUrl();
    this.intervalMs = opts.intervalMs ?? NTRACK_POLL_MS;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.handleVisibility = () => {
      if (!this.running) return;
      if (typeof document !== "undefined" && document.hidden) {
        this.clearTimer();
      } else {
        const wait = Math.max(0, this.intervalMs - (Date.now() - this.lastFetchAt));
        if (wait === 0) void this.poll(this.generation);
        else this.schedule(this.generation, wait);
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }

  start(): void {
    this.running = true;
    const gen = ++this.generation;
    if (!this.lastData) this.onState({ status: "loading" });
    void this.poll(gen);
  }

  refresh(): void {
    if (!this.running) {
      this.start();
      return;
    }
    const gen = ++this.generation;
    void this.poll(gen);
  }

  stop(): void {
    this.running = false;
    this.generation++;
    this.clearTimer();
    this.controller?.abort();
    this.controller = null;
  }

  dispose(): void {
    this.stop();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(gen: number, delayMs: number): void {
    this.clearTimer();
    if (!this.running || gen !== this.generation) return;
    if (typeof document !== "undefined" && document.hidden) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.poll(gen);
    }, delayMs);
  }

  private async poll(gen: number): Promise<void> {
    this.clearTimer();
    this.controller?.abort();
    const ctrl = new AbortController();
    this.controller = ctrl;
    this.lastFetchAt = Date.now();
    try {
      const snap = await fetchNtrackStatus(this.url, ctrl.signal, this.fetchImpl);
      if (!this.running || gen !== this.generation) return;
      this.lastData = snap;
      this.onState({ status: "ready", data: snap });
    } catch (err) {
      if (ctrl.signal.aborted || !this.running || gen !== this.generation) return;
      if (err instanceof Error && err.name === "AbortError") return;
      this.onState({ status: "error", data: this.lastData });
    } finally {
      if (this.controller === ctrl) this.controller = null;
      if (this.running && gen === this.generation) {
        this.schedule(gen, this.intervalMs);
      }
    }
  }
}

export function mountNtrackWidget(guide: GuideHandle<FlowId>, i18n: I18nInstance<ExtraKey>): void {
  const card = document.getElementById("ntrack-card");
  if (!card) return;

  const dotEl = document.getElementById("ntrack-dot");
  const titleEl = document.getElementById("ntrack-heading");
  const refreshBtn = document.getElementById("ntrack-refresh") as HTMLButtonElement | null;
  const toggleBtn = document.getElementById("ntrack-toggle") as HTMLButtonElement | null;
  const bodyEl = document.getElementById("ntrack-body");
  const labelEl = document.getElementById("ntrack-label");
  const syncBtn = document.getElementById("ntrack-sync") as HTMLButtonElement | null;
  const syncedBadge = document.getElementById("ntrack-synced");
  const imgLink = document.getElementById("ntrack-img-link") as HTMLAnchorElement | null;
  const imgEl = document.getElementById("ntrack-img") as HTMLImageElement | null;
  const runwaysEl = document.getElementById("ntrack-runways");
  const timeEl = document.getElementById("ntrack-time");
  const flowBadge = document.getElementById("ntrack-flow-badge") as HTMLButtonElement | null;

  let currentState: NtrackState = { status: "loading" };
  let hasAutoSynced = false;
  let userOverrodeFlow = false;
  let collapsed = window.innerWidth <= 720;

  const setCollapsed = (next: boolean) => {
    collapsed = next;
    card.classList.toggle("collapsed", collapsed);
    if (bodyEl) bodyEl.hidden = collapsed;
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", String(!collapsed));
      toggleBtn.textContent = collapsed ? "▴" : "▾";
      const key: ExtraKey = collapsed ? "ntrackExpand" : "ntrackCollapse";
      const text = i18n.t(key);
      toggleBtn.title = text;
      toggleBtn.setAttribute("aria-label", text);
    }
  };

  const applySyncToLeft = (snap: NtrackSnapshot, fitView: boolean) => {
    if (!snap.flow) return;
    guide.syncFlow(snap.flow, { arr: snap.arrRunways, dep: snap.depRunways }, fitView);
  };

  const render = () => {
    const lang = guide.getLang();
    const t = i18n.t;
    const snap = currentState.status === "loading" ? null : currentState.data;
    const isSynced = Boolean(snap?.flow && guide.getFlow() === snap.flow);

    if (toggleBtn) {
      const key: ExtraKey = collapsed ? "ntrackExpand" : "ntrackCollapse";
      const tip = t(key);
      toggleBtn.title = tip;
      toggleBtn.setAttribute("aria-label", tip);
    }

    if (currentState.status === "loading") {
      if (dotEl) dotEl.className = "ntrack-dot loading";
      if (titleEl) titleEl.textContent = t("ntrackTitle");
      if (labelEl) labelEl.textContent = t("ntrackLoading");
      if (syncBtn) syncBtn.hidden = true;
      if (syncedBadge) syncedBadge.hidden = true;
      if (imgLink) imgLink.hidden = true;
      if (runwaysEl) runwaysEl.hidden = true;
      if (timeEl) timeEl.textContent = "";
      if (flowBadge) flowBadge.hidden = true;
      return;
    }

    if (!snap) {
      if (dotEl) dotEl.className = "ntrack-dot error";
      if (titleEl) titleEl.textContent = t("ntrackTitle");
      if (labelEl) labelEl.textContent = t("ntrackError");
      if (syncBtn) syncBtn.hidden = true;
      if (syncedBadge) syncedBadge.hidden = true;
      if (imgLink) imgLink.hidden = true;
      if (runwaysEl) runwaysEl.hidden = true;
      if (timeEl) timeEl.textContent = "";
      if (flowBadge) flowBadge.hidden = true;
      return;
    }

    const degraded = currentState.status === "error" || snap.stale;
    if (dotEl) dotEl.className = `ntrack-dot ${degraded ? "stale" : "live"}`;
    const flowText = snap.flow ? FLOW_NAMES[snap.flow][lang] : "";
    if (titleEl) {
      titleEl.textContent = collapsed && flowText ? `${t("ntrackShortTitle")} · ${flowText}` : t("ntrackTitle");
    }
    if (labelEl) {
      labelEl.textContent = formatNtrackLabel(snap, lang);
      labelEl.title = snap.label;
    }

    if (imgEl && imgLink) {
      if (imgEl.getAttribute("src") !== snap.imageUrl) {
        imgEl.src = snap.imageUrl;
      }
      imgEl.alt = `${t("ntrackTitle")}: ${formatNtrackLabel(snap, lang)}`;
      imgLink.hidden = false;
    }

    if (runwaysEl) {
      const parts: string[] = [];
      if (snap.arrRunways.length) parts.push(`${t("ntrackArr")} ${snap.arrRunways.join("/")}`);
      if (snap.depRunways.length) parts.push(`${t("ntrackDep")} ${snap.depRunways.join("/")}`);
      const rwyLine = parts.join(" · ") || snap.atis;
      runwaysEl.textContent = rwyLine;
      runwaysEl.title = snap.atis;
      runwaysEl.hidden = !rwyLine;
    }

    if (syncBtn && syncedBadge) {
      if (!snap.flow) {
        syncBtn.hidden = true;
        syncedBadge.hidden = true;
      } else if (isSynced) {
        syncBtn.hidden = true;
        syncedBadge.hidden = false;
        syncedBadge.textContent = t("ntrackSynced");
      } else {
        syncedBadge.hidden = true;
        syncBtn.hidden = false;
        syncBtn.textContent = t("ntrackSyncBtn");
      }
    }

    if (timeEl) {
      const stamp = snap.updatedAt ? `${snap.updatedAt} JST` : "";
      timeEl.textContent = degraded && stamp ? `${stamp} · ${t("ntrackStale")}` : stamp;
    }

    if (flowBadge) {
      if (!snap.flow) {
        flowBadge.hidden = true;
      } else {
        flowBadge.hidden = false;
        flowBadge.classList.toggle("synced", isSynced);
        flowBadge.textContent = isSynced
          ? t("ntrackFlowSynced", { flow: flowText })
          : t("ntrackFlowApply", { flow: flowText });
        flowBadge.title = isSynced ? t("ntrackSynced") : t("ntrackSyncBtn");
      }
    }
  };

  const syncFromCurrent = () => {
    const snap = currentState.status === "loading" ? null : currentState.data;
    if (!snap?.flow) return;
    applySyncToLeft(snap, true);
  };

  syncBtn?.addEventListener("click", syncFromCurrent);
  flowBadge?.addEventListener("click", syncFromCurrent);
  toggleBtn?.addEventListener("click", () => {
    setCollapsed(!collapsed);
    render();
  });

  const tracker = new NtrackTracker((next) => {
    currentState = next;
    if (next.status === "ready" && shouldAutoSyncFlow({
      hasAutoSynced,
      userOverrodeFlow,
      flow: next.data.flow,
    })) {
      hasAutoSynced = true;
      applySyncToLeft(next.data, false);
    }
    render();
  });

  refreshBtn?.addEventListener("click", () => {
    refreshBtn.classList.remove("is-animating");
    void refreshBtn.offsetWidth;
    refreshBtn.classList.add("is-animating");
    tracker.refresh();
  });

  guide.onStateChange(({ userFlowChange }) => {
    if (userFlowChange) userOverrodeFlow = true;
    render();
  });

  window.addEventListener("pagehide", () => tracker.dispose());

  setCollapsed(collapsed);
  render();
  tracker.start();
}
