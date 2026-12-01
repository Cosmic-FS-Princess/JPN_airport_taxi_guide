// Regression check for the AIP AD 2.20 §2.3–§2.10 apron & C/K corridor rules:
//   * interior apron taxilanes (T/T3–T10, S north of S1) must not be used as through routes;
//   * C/K halves south and north of S6/S7 must follow the published chart direction.
import { readFileSync } from "node:fs";
import { Airport, dist } from "../src/airport.ts";
import { plan } from "../src/plan.ts";
import { FLOWS } from "../src/procedures.ts";

const ap = new Airport(JSON.parse(readFileSync(new URL("../src/data/rjaa.json", import.meta.url), "utf8")));
const rows = new Map<string, { n: number; total: number; ts: number; wrong: number; worst: number }>();
const RADIUS = 650;
const SPLIT_Y = 440;

// Expected C/K corridor taxiway by (mode, runway, northOfSplit) from AIP AD 2.20 §2.3–§2.10.
const EXPECTED_CK: Record<string, [string | null, string | null]> = {
  "arr 16R": ["K", "C"], // south of S7: K NW; north of S7: C NW (K only for U5–U8)
  "dep 16R": ["C", "K"], // north of S6: K SE; south of S6: C SE
  "arr 34L": ["C", "C"], // C NW all the way
  "dep 34L": ["K", "C"], // north of S7: C SE (K only for U5–U8); south of S7: K SE
  "arr 16L": ["C", "K"], // north of S6: K SE; south of S6: C SE
  "dep 16L": ["K", "C"], // south of S6: K NW; north of S6: C NW
  "arr 34R": ["K", "C"], // north of S7: C SE; south of S7: K SE
  "dep 34R": ["C", "K"], // south of S7: C NW; north of S7: K NW
};

for (const f of FLOWS) {
  for (const mode of ["arr", "dep"] as const) {
    for (const rwy of mode === "arr" ? f.arr : f.dep) {
      const key = `${mode} ${rwy}`;
      const row = rows.get(key) ?? { n: 0, total: 0, ts: 0, wrong: 0, worst: 0 };
      const [southPref, northPref] = EXPECTED_CK[key] ?? [null, null];
      for (const s of ap.data.stands) {
        const o = plan(ap, { mode, flow: f.id, runway: rwy, stand: s.ref })[0];
        if (!o) continue;
        row.n++;
        row.total += o.length;
        const routeEnds = [o.line[0], o.line[o.line.length - 1]];
        let bad = 0;
        o.steps.forEach((st, i) => {
          const next = o.steps[i + 1]?.at ?? routeEnds[1];
          const ends = [st.at, next];
          const away = Math.min(...ends.map((p) => dist(p, routeEnds[0]))) > RADIUS
            && Math.min(...ends.map((p) => dist(p, routeEnds[1]))) > RADIUS;
          if (!away) return;
          const ref = st.ref;
          const my = (st.at[1] + next[1]) / 2;
          if (ref === "T" || /^T\d+$/.test(ref) || (ref === "S" && my > -950)) { row.ts += st.length; bad += st.length; }
          if (ref === "C" || ref === "K") {
            const pref = my < SPLIT_Y ? southPref : northPref;
            if (pref && ref !== pref && Math.abs(my - SPLIT_Y) > 120) { row.wrong += st.length; bad += st.length; }
          }
        });
        if (bad > row.worst) row.worst = bad;
      }
      rows.set(key, row);
    }
  }
}
for (const [k, r] of rows) {
  console.log(`${k.padEnd(8)} routes ${r.n}  avg ${Math.round(r.total / r.n)}m  T/S-through ${Math.round(r.ts)}m  wrong-parallel ${Math.round(r.wrong)}m  worst ${Math.round(r.worst)}m`);
}
