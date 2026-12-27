// Shared UI strings (English + Japanese) and i18n helper factory.
export type Lang = "en" | "ja";
export type Text = Record<Lang, string>;

export const COMMON_STRINGS = {
  arrival: { en: "Arrival", ja: "到着" },
  departure: { en: "Departure", ja: "出発" },
  flow: { en: "Runway configuration", ja: "滑走路運用" },
  flowHint: { en: "{name} — arrivals {arr} · departures {dep}", ja: "{name} — 到着 {arr} ・ 出発 {dep}" },
  runway: { en: "Runway", ja: "滑走路" },
  stand: { en: "Stand", ja: "スポット" },
  noMatch: { en: "No stand matches “{q}”", ja: "「{q}」に一致するスポットはありません" },
  exit: { en: "Runway exit · {rwy}", ja: "離脱誘導路 · {rwy}" },
  entry: { en: "Runway entry · {rwy}", ja: "滑走路進入点 · {rwy}" },
  auto: { en: "Auto", ja: "自動" },
  standard: { en: "Standard", ja: "標準" },
  left: { en: "L", ja: "左" },
  right: { en: "R", ja: "右" },
  leftExit: { en: "Left turn-off", ja: "左離脱" },
  rightExit: { en: "Right turn-off", ja: "右離脱" },
  enterRunway: { en: "Runway entry", ja: "滑走路進入" },
  full: { en: "Full length", ja: "全長" },
  remain: { en: "{d} left", ja: "残り {d}" },
  grid: { en: "Grid", ja: "グリッド" },
  pickStand: {
    en: "Pick a stand from the list or tap a dot on the map to build the standard taxi route {dir}.",
    ja: "リストまたは地図上の点からスポットを選ぶと、{dir}の標準タキシールートを表示します。",
  },
  dirArr: { en: "from the runway exit to the stand", ja: "離脱誘導路からスポットまで" },
  dirDep: { en: "from the stand to the runway", ja: "スポットから滑走路まで" },
  noRoute: { en: "No route found for Spot {s}. Try another {p}.", ja: "スポット {s} へのルートが見つかりません。別の{p}を選んでください。" },
  noRouteArr: { en: "exit", ja: "離脱誘導路" },
  noRouteDep: { en: "entry", ja: "進入点" },
  direct: { en: "Direct", ja: "直行" },
  shortest: { en: "Shortest", ja: "最短" },
  minutes: { en: "≈ {m} min · 15 kt", ja: "約 {m} 分 · 15 kt" },
  crossWarn: {
    en: "Crosses runway {r}. Stop at the holding point and wait for tower clearance before crossing.",
    ja: "滑走路 {r} を横断します。停止位置で止まり、管制の許可を得てから横断してください。",
  },
  missedWarn: {
    en: "{t} from the standard route is not used; the shortest path was taken instead.",
    ja: "標準ルートの {t} は使用せず、最短経路で代替しています。",
  },
  vacate: { en: "Vacate runway {rwy} via {x}, turning {side}", ja: "{x} で{side}に離脱 · 滑走路 {rwy}" },
  sideL: { en: "left", ja: "左" },
  sideR: { en: "right", ja: "右" },
  fromThr: { en: "{d} from threshold · grid {g}", ja: "進入端から {d} · グリッド {g}" },
  push: { en: "Push back from {s}, taxi via {t}", ja: "{s} からプッシュバック、{t} を走行" },
  apron: { en: "apron", ja: "エプロン" },
  gridRef: { en: "Grid {g}", ja: "グリッド {g}" },
  turn_straight: { en: "Continue onto {t}", ja: "直進して {t} へ" },
  turn_left: { en: "Turn left onto {t}", ja: "左折して {t} へ" },
  turn_right: { en: "Turn right onto {t}", ja: "右折して {t} へ" },
  "turn_sharp-left": { en: "Sharp left onto {t}", ja: "鋭く左折して {t} へ" },
  "turn_sharp-right": { en: "Sharp right onto {t}", ja: "鋭く右折して {t} へ" },
  turn_start: { en: "Taxi via {t}", ja: "{t} を走行" },
  cross: { en: "Cross runway {r}", ja: "滑走路 {r} を横断" },
  crossSub: { en: "Hold short · cross only when cleared", ja: "手前で停止 · 許可後に横断" },
  arrive: { en: "Arrive at {s}", ja: "{s} に到着" },
  holdAt: { en: "Hold short at {x}", ja: "{x} の停止位置で待機" },
  holdSub: { en: "Runway {rwy} · {avail}", ja: "滑走路 {rwy} · {avail}" },
  fullTo: { en: "full-length departure", ja: "全長離陸" },
  avail: { en: "{d} available", ja: "使用可能 {d}" },
  alt: { en: "Alternative: {s}", ja: "代替: {s}" },
  crossTitle: { en: "Runway crossing {r}", ja: "滑走路横断 {r}" },
  basemap: { en: "Background map", ja: "背景地図" },
  baseMap: { en: "Map (GSI pale)", ja: "淡色地図" },
  basePhoto: { en: "Aerial photo", ja: "航空写真" },
  baseNone: { en: "None", ja: "なし" },
  gsiCredit: { en: "GSI Tiles (Geospatial Information Authority of Japan)", ja: "地理院タイル（国土地理院）" },
  authorCredit: { en: "By", ja: "制作" },
  repoCredit: { en: "Project on GitHub", ja: "GitHub リポジトリ" },
  allAirports: { en: "All airports", ja: "空港を選ぶ" },
  themeToggle: { en: "Switch light or dark theme", ja: "ライト / ダークテーマを切り替え" },
  simDisclaimer: {
    en: "For flight simulation only. Reference only — follow the actual situation while taxiing.",
    ja: "フライトシミュレーター専用です。参考情報であり、走行時は実際の状況に従ってください。",
  },
  zoomIn: { en: "Zoom in", ja: "拡大" },
  zoomOut: { en: "Zoom out", ja: "縮小" },
  fitAll: { en: "Show whole airport", ja: "空港全体を表示" },
  sheetExpand: { en: "Expand panel", ja: "パネルを展開" },
  sheetCollapse: { en: "Collapse panel to show map", ja: "パネルを下げて地図を表示" },
  vatsim: { en: "VATSIM live position", ja: "VATSIM 現在位置" },
  vatsimPlaceholder: { en: "VATSIM CID, e.g. 1234567", ja: "VATSIM CID（例: 1234567）" },
  vatsimTrack: { en: "Track", ja: "追跡" },
  vatsimStop: { en: "Stop", ja: "停止" },
  vatsimLocate: { en: "Locate", ja: "位置へ" },
  vatsimLoading: { en: "Fetching VATSIM position…", ja: "VATSIM の位置を取得中…" },
  vatsimInvalidCid: { en: "Enter a numeric VATSIM CID.", ja: "数字の VATSIM CID を入力してください。" },
  vatsimOffline: { en: "CID {cid} is not online as a pilot · retrying every 15s", ja: "CID {cid} は現在オンラインではありません · 15秒ごとに更新" },
  vatsimError: { en: "Cannot reach VATSIM · retrying in 15s", ja: "VATSIM に接続できません · 15秒後に再試行" },
  vatsimAway: { en: "{d} km from airport", ja: "空港から {d} km" },
  vatsimAgoSec: { en: "Updated {s}s ago", ja: "{s}秒前に更新" },
  vatsimAgoMin: { en: "Updated {m}m ago", ja: "{m}分前に更新" },
  vatsimHint: { en: "Updates every 15s · tracks only your CID", ja: "15秒ごとに更新 · 入力した CID のみ表示" },
} satisfies Record<string, Text>;

export type CommonKey = keyof typeof COMMON_STRINGS;

export interface I18nInstance<K extends string> {
  getLang: () => Lang;
  setLang: (l: Lang) => void;
  t: (key: K | CommonKey, vars?: Record<string, string | number>) => string;
  tx: (text: Text) => string;
}

export function createI18n<E extends Record<string, Text>>(extra: E): I18nInstance<Extract<keyof E, string>> {
  const dict = { ...COMMON_STRINGS, ...extra } as Record<string, Text>;
  let lang: Lang = "en";
  return {
    getLang: () => lang,
    setLang: (l: Lang) => {
      lang = l;
      if (typeof document !== "undefined") document.documentElement.lang = l === "ja" ? "ja" : "en";
    },
    t: (key, vars = {}) => dict[key][lang].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")),
    tx: (text: Text) => text[lang],
  };
}
