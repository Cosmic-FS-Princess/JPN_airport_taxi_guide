// Narita-specific UI strings (English + Japanese) merged with shared strings.
import { createI18n, type CommonKey, type Lang, type Text } from "../../../src/shared/i18n.ts";

export type { Lang, Text };

const EXTRA = {
  title: { en: "Narita Taxi Guide", ja: "成田タキシーガイド" },
  eyebrow: { en: "RJAA · Narita International", ja: "RJAA · 成田国際空港" },
  search: { en: "Search stand, e.g. 11, 61, 150, T2", ja: "スポット検索（例: 11、61、150、T2）" },
  aircraft: { en: "Aircraft type", ja: "機種区分" },
  acStd: { en: "Standard", ja: "標準" },
  acStdSub: { en: "Code C–E", ja: "Code C–E" },
  acStdHint: {
    en: "All runways & 280 stands · T9 is A388-only · P1 & Y3/Y4 < 36 m",
    ja: "全滑走路・全 280 スポット · T9 は A388 専用 · P1・Y3/Y4 は翼幅 36 m 未満",
  },
  acB748: { en: "B747-8", ja: "B747-8" },
  acB748Sub: { en: "52 stands", ja: "52 スポット" },
  acB748Hint: {
    en: "All runways · 52 approved stands · K (B8–E2) 10.5 m fence clearance · D3/N1 tow only",
    ja: "全滑走路可 · 対応 52 スポット · K（B8–E2）10.5 m 翼端間隔制限 · D3/N1 トーイング必須",
  },
  acA388: { en: "A388", ja: "A388" },
  acA388Sub: { en: "16R/34L · 28", ja: "16R/34L · 28" },
  acA388Hint: {
    en: "RWY 16R/34L only · 28 approved stands · A1/A2/A9/A10 120 m hold · T9 (blue) for Spot 96",
    ja: "16R/34L のみ · 対応 28 スポット · A1/A2/A9/A10 120 m 停止位置 · Spot 96 は青 T9",
  },
  groupT1: { en: "Terminal 1", ja: "第1ターミナル" },
  groupT2: { en: "Terminal 2", ja: "第2ターミナル" },
  groupT3: { en: "Terminal 3", ja: "第3ターミナル" },
  gatewayTitle: { en: "Apron gateway {g}", ja: "エプロンゲート {g}" },
  gatewaySub: {
    en: "Contact NARITA RAMP CONTROL · hold at a red stop bar until cleared",
    ja: "NARITA RAMP CONTROL にコンタクト · 赤いストップバーでは許可まで停止",
  },
  gatewayMap: { en: "Gateway {g}", ja: "ゲート {g}" },
  lvp: { en: "Low visibility · CAT II/III", ja: "低視程運用 · CAT II/III" },
  lvpHint: {
    en: "Runway 16R only · depart via A1/A2 · vacate via A7–A10",
    ja: "16R のみ · 離場は A1/A2 · 離脱は A7–A10",
  },
  lvpNotice: {
    en: "LVP in force: CAT II/III taxi routes. Stop bars are ATC-controlled — hold until cleared.",
    ja: "低視程運用中：CAT II/III 滑行ルート。ストップバーは管制制御のため、許可まで停止してください。",
  },
  footer: {
    en: "Standard departure routes (ROUTE 7–10), arrival charts, A388/B747-8 movement areas, Hot Spots (HS1–HS4), Ramp Control areas and CAT II/III LVP after AIP Japan RJAA AD 2 (effective 29 Oct 2026). Runway thresholds from AD 2.12; taxiway geometry © OpenStreetMap contributors (ODbL); background map: GSI Tiles, Geospatial Information Authority of Japan. For flight simulation only — ATC instructions always take precedence.",
    ja: "標準離場ルート（ROUTE 7–10）、到着チャート、A388/B747-8 移動区域、ホットスポット（HS1–HS4）、ランプコントロール管轄および CAT II/III 低視程運用は AIP Japan RJAA AD 2（2026年10月29日有効）に基づきます。滑走路進入端は AD 2.12、誘導路形状は © OpenStreetMap contributors（ODbL）、背景地図は地理院タイル（国土地理院）。フライトシミュレーター専用です。常に管制指示が優先されます。",
  },
  mapLabel: { en: "RJAA taxiway map", ja: "RJAA 誘導路マップ" },
  rwyA: { en: "Runway A", ja: "A滑走路" },
  rwyB: { en: "Runway B", ja: "B滑走路" },
} satisfies Record<string, Text>;

export type ExtraKey = keyof typeof EXTRA;
export type Key = ExtraKey | CommonKey;

const i18n = createI18n(EXTRA);
export const { getLang, setLang, t, tx } = i18n;
export default i18n;
