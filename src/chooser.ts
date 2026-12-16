// Airport chooser: bilingual copy, Flyme theme/language switches and the six airport diagrams.
import "./style.css";
import "./chooser.css";
import { PREVIEWS } from "./previews.ts";
import type { Lang, Text } from "./shared/i18n.ts";
import { renderSegmented } from "./shared/segmented.ts";
import { initTheme, type Theme } from "./shared/theme.ts";
import { bindFadeNav } from "./shared/transition.ts";
import { initializeSnow } from "./snow.ts";

const S = {
  pageTitle: {
    en: "Japan Airport Taxi Guides — Haneda, Narita, Itami, Kansai, Naha & New Chitose",
    ja: "日本の空港タクシーガイド — 羽田・成田・伊丹・関西・那覇・新千歳",
  },
  themeLight: { en: "Light", ja: "ライト" },
  themeDark: { en: "Dark", ja: "ダーク" },
  themeToggle: { en: "Switch light or dark theme", ja: "ライト / ダークテーマを切り替え" },
  langLabel: { en: "Language", ja: "言語" },
  airportsLabel: { en: "Airport taxi guides", ja: "空港タクシーガイド" },
  heading: { en: "Airport taxi guides", ja: "空港タクシーガイド" },
  lede: {
    en: "Haneda, Narita, Itami, Kansai, Naha and New Chitose, one guide each. Pick an airport for standard arrival and departure taxi routes, runway exits, apron gateways and turn-by-turn taxiing.",
    ja: "羽田・成田・伊丹・関西・那覇・新千歳、それぞれのガイドを用意しています。空港を選ぶと、標準の到着・出発タキシールート、離脱誘導路、エプロンゲート、ターンバイターンの指示を地図で確認できます。",
  },
  openGuide: { en: "Open guide", ja: "ガイドを開く" },
  rjttName: { en: "Haneda", ja: "羽田" },
  rjttCode: { en: "RJTT · Tokyo International", ja: "RJTT · 東京国際空港" },
  rjttDesc: {
    en: "Four runways on Tokyo Bay. North- and south-wind configurations, three terminals, and published exits and entries for every runway.",
    ja: "東京湾に広がる4本の滑走路。北風・南風の運用、3つのターミナル、滑走路ごとの離脱・進入点に対応しています。",
  },
  rjaaName: { en: "Narita", ja: "成田" },
  rjaaCode: { en: "RJAA · Narita International", ja: "RJAA · 成田国際空港" },
  rjaaDesc: {
    en: "Parallel 16R/34L and 16L/34R. AIP Japan departure routes, apron gateways, and CAT II/III low-visibility taxiing.",
    ja: "16R/34L と 16L/34R の並行滑走路。AIP Japan の出発ルート、エプロンゲート、CAT II/III の低視程運用に対応しています。",
  },
  rjooName: { en: "Itami", ja: "伊丹" },
  rjooCode: { en: "RJOO · Osaka International", ja: "RJOO · 大阪国際空港" },
  rjooDesc: {
    en: "Parallel 14L/32R and 14R/32L. North- and south-wind configurations, standard runway crossings and published arrival and departure routes.",
    ja: "14L/32R と 14R/32L の並行滑走路。北風・南風の運用、標準的な滑走路横断、到着・出発のタキシールートに対応しています。",
  },
  rjbbName: { en: "Kansai", ja: "関西" },
  rjbbCode: { en: "RJBB · Kansai International", ja: "RJBB · 関西国際空港" },
  rjbbDesc: {
    en: "Two artificial islands in Osaka Bay. Parallel 06R/24L and 06L/24R, inter-island J3/J4 bridges, and standard arrival and departure taxi routes.",
    ja: "大阪湾の2つの人工島。06R/24L と 06L/24R の並行滑走路、島間を結ぶ J3/J4 連絡誘導路、標準の到着・出発タキシールートに対応しています。",
  },
  roahName: { en: "Naha", ja: "那覇" },
  roahCode: { en: "ROAH · Naha Airport", ja: "ROAH · 那覇空港" },
  roahDesc: {
    en: "Inboard 18L/36R and offshore 18R/36L in Okinawa. Seawall J1/J2 bridges, standard runway crossings and domestic, international and cargo aprons.",
    ja: "沖縄の陸側 18L/36R と沖合 18R/36L の並行滑走路。J1/J2 連絡誘導路、標準的な滑走路横断、国内線・国際線・貨物エプロンに対応しています。",
  },
  rjccName: { en: "New Chitose", ja: "新千歳" },
  rjccCode: { en: "RJCC · New Chitose Airport", ja: "RJCC · 新千歳空港" },
  rjccDesc: {
    en: "Parallel 01L/19R and 01R/19L in Hokkaido. Standard runway crossings, crescent domestic terminal, international, north remote and cargo aprons.",
    ja: "北海道の 01L/19R と 01R/19L の並行滑走路。標準的な滑走路横断、半円形の国内線・国際線・北側・貨物エプロンに対応しています。",
  },
  tagRunways4: { en: "4 runways", ja: "滑走路4本" },
  tagRunways2: { en: "2 runways", ja: "滑走路2本" },
  tagTerminals3: { en: "3 terminals", ja: "ターミナル3" },
  tagTerminals2: { en: "2 terminals", ja: "ターミナル2" },
  tagTerminals1: { en: "1 terminal", ja: "ターミナル1" },
  tagFlows: { en: "North / South", ja: "北風 / 南風" },
  tagLvp: { en: "CAT II/III", ja: "CAT II/III" },
  simDisclaimer: {
    en: "For flight simulation only. Not for real-world navigation — ATC instructions always take precedence.",
    ja: "フライトシミュレーター専用です。実際の航行には使用できません。常に管制指示が優先されます。",
  },
  authorCredit: { en: "By", ja: "制作" },
  gsiCredit: { en: "GSI Tiles", ja: "地理院タイル" },
  repo: { en: "Source on GitHub", ja: "GitHub リポジトリ" },
} satisfies Record<string, Text>;

type Key = keyof typeof S;

const LANG_KEY = "jpn-taxi-guide-lang";
const isJa = navigator.language.toLowerCase().startsWith("ja");
let lang: Lang = isJa ? "ja" : "en";
try {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved === "en" || saved === "ja") lang = saved;
} catch {
  /* storage unavailable */
}
const queryLang = new URLSearchParams(location.search).get("lang");
if (queryLang === "en" || queryLang === "ja") lang = queryLang;

const langHost = document.querySelector<HTMLElement>("#lang")!;
const themeBtn = document.querySelector<HTMLButtonElement>("#theme-toggle");
const themeIcon = document.querySelector<HTMLElement>("#theme-icon");
const themeLabel = document.querySelector<HTMLElement>("#theme-label");

function renderThemeButton(mode: Theme) {
  if (themeIcon) themeIcon.textContent = mode === "dark" ? "☾" : "☀";
  if (themeLabel) themeLabel.textContent = S[mode === "dark" ? "themeDark" : "themeLight"][lang];
  themeBtn?.setAttribute("aria-pressed", String(mode === "dark"));
}

const theme = initTheme(renderThemeButton);
themeBtn?.addEventListener("click", () => {
  theme.toggleTheme();
  if (themeIcon) {
    themeIcon.classList.remove("is-animating");
    void themeIcon.offsetWidth;
    themeIcon.classList.add("is-animating");
  }
});

function renderLang() {
  renderSegmented(
    langHost,
    [
      { v: "en", label: "EN" },
      { v: "ja", label: "日本語" },
    ],
    lang,
    (v) => {
      lang = v as Lang;
      try {
        localStorage.setItem(LANG_KEY, lang);
      } catch {
        /* ignore */
      }
      const url = new URL(location.href);
      url.searchParams.set("lang", lang);
      history.replaceState(null, "", url.pathname + url.search + url.hash);
      apply();
    },
  );
}

/** Re-render every translated string and point all guide links at the chosen language. */
function apply() {
  document.documentElement.lang = lang;
  document.title = S.pageTitle[lang];
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.dataset.i18n as Key | undefined;
    if (key && key in S) el.textContent = S[key][lang];
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
    const key = el.dataset.i18nAria as Key | undefined;
    if (key && key in S) el.setAttribute("aria-label", S[key][lang]);
  }
  for (const a of document.querySelectorAll<HTMLAnchorElement>("a[data-airport]")) {
    a.href = `./airports/${a.dataset.airport}/?lang=${lang}`;
  }
  renderThemeButton(theme.getTheme());
  renderLang();
}

for (const host of document.querySelectorAll<HTMLElement>("[data-preview]")) {
  const key = host.dataset.preview as keyof typeof PREVIEWS;
  if (PREVIEWS[key]) host.innerHTML = PREVIEWS[key];
}

apply();
bindFadeNav("a[data-airport]");
initializeSnow();
