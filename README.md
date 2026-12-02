# JPN Airport Taxi Guides

Full-screen taxi route guides for six major Japanese airports — **Haneda (RJTT)**, **Narita (RJAA)**, **Osaka Itami (RJOO)**, **Kansai (RJBB)**, **Naha (ROAH)** and **New Chitose (RJCC)** — built for flight simulation. The root page serves an airport chooser; each guide shares a common routing, map and UI engine while keeping its own airport dataset, runway configurations, stands and published taxi logic.

**Live:** <https://jpntaxi.ソラ.jp/> (`jpntaxi.xn--3ckue.jp`)

Select a runway configuration, a runway, a stand and (optionally) a runway exit or entry point to draw the standard taxi route on a 500 m gridded airport map with turn-by-turn steps. The UI supports **English** and **Japanese**, and the chooser passes the selected language to each guide.

![Airport chooser](docs/chooser.png)

<img src="docs/chooser-mobile.png" alt="Airport chooser on a phone" width="320" />

> For flight simulation only. Not for real-world navigation. ATC instructions always take precedence.

## Airports

| Airport | Code | Runways | Flows | Highlights | Guide |
| --- | --- | --- | --- | --- | --- |
| Haneda | RJTT · Tokyo International | 16R/34L, 16L/34R, 04/22, 05/23 | North, South · Bay, South · City | 4 runways, 3 terminals, L12 runout and published exits | [airports/rjtt/README.md](airports/rjtt/README.md) |
| Narita | RJAA · Narita International | 16R/34L, 16L/34R | South (16), North (34) | AIP ROUTE 7–10, `GWY` apron gateways, CAT II/III LVP | [airports/rjaa/README.md](airports/rjaa/README.md) |
| Osaka Itami | RJOO · Osaka International | 14L/32R, 14R/32L | North (32), South (14) | Standard `14L/32R` crossings, 56 stands | [airports/rjoo/README.md](airports/rjoo/README.md) |
| Kansai | RJBB · Kansai International | 06R/24L, 06L/24R | North (06), South (24) | Two islands linked by `J3`/`J4`, 113 stands across T1/T2/Cargo | [airports/rjbb/README.md](airports/rjbb/README.md) |
| Naha | ROAH · Naha Airport | 18L/36R, 18R/36L | North (36), South (18) | Offshore Runway 2, `J1`/`J2` seawall bridges, `18L/36R` crossings, 33 stands | [airports/roah/README.md](airports/roah/README.md) |
| New Chitose | RJCC · New Chitose Airport | 01L/19R, 01R/19L | North (01), South (19) | Parallel `01L/19R` and `01R/19L`, 64 stands across Dom/Intl/North/Cargo | [airports/rjcc/README.md](airports/rjcc/README.md) |

## Development

Requires **Node.js 22.6+** (scripts run `.ts` files directly via native type stripping) and **pnpm**. All compiled airport datasets are checked into the repository, so no X-Plane installation is required to run or build the site.

```bash
pnpm install
pnpm dev      # start Vite dev server (chooser at /, guides at /airports/<icao>/)
pnpm build    # run tsc --noEmit and build static MPA output to dist/
pnpm preview  # preview dist/ locally
pnpm test     # run route smoke tests for all six airports
```

Additional test and maintenance scripts defined in [package.json](package.json):

```bash
pnpm test:loops   # check routes for excessive winding, junction revisits, and self-intersections
pnpm test:extras  # run airports/rjaa/scripts/test-all.ts and all six loop checks
```

Per-airport smoke tests (`pnpm test:rjtt`, `pnpm test:rjaa`, `pnpm test:rjoo`, `pnpm test:rjbb`, `pnpm test:roah`, `pnpm test:rjcc`) verify routing across all stands on RJOO (56), RJBB (113), ROAH (33) and RJCC (64) in both arrival and departure modes, as well as sample stands across all flows and runways on Haneda and Narita.

### Updating airport data

Each airport keeps its data pipeline under `airports/<icao>/scripts/` using shared helpers in [scripts/shared.ts](scripts/shared.ts):

```bash
# <icao> is one of: rjtt | rjaa | rjoo | rjbb | roah | rjcc
pnpm extract:navdata:<icao> -- "<path to X-Plane 12/Custom Data>"
pnpm fetch:osm:<icao>
pnpm data:<icao>
pnpm previews   # regenerate inline SVG previews in src/previews.ts
```

For Narita, runway records are sourced from AIP Japan (`airports/rjaa/data/navdata/RJAA.dat`); see [airports/rjaa/README.md](airports/rjaa/README.md).

## Architecture

The chooser and six guides are built as a Vite multi-page app ([vite.config.ts](vite.config.ts)) with `base: "./"` so the same `dist/` bundle works at a custom domain root and under a repository subpath. TypeScript is checked across all pages via [tsconfig.json](tsconfig.json).

```text
index.html                   chooser page (EN/JA, light/dark, inline SVG previews)
src/
  chooser.ts                 chooser logic, language toggle, and guide links
  chooser.css                chooser layout and card styles
  style.css                  shared design system for chooser and guides
  previews.ts                generated airport SVG previews (scripts/make-previews.mjs)
  shared/
    airport.ts               graph model, runway projection, exit and entry detection
    router.ts                template-constrained edge Dijkstra, loop/hairpin removal, step grouping
    plan.ts                  shared option builders, stand filtering, pruning, and planStandard()
    map.ts                   full-screen SVG map, 500 m chart grid, GSI tiles, pan/zoom, pins
    guide.ts                 shared UI controller (controls, stand search, steps, LVP support)
    i18n.ts                  common EN/JA dictionary and createI18n()
    test-helpers.ts          shared reversal, winding, revisit, and self-crossing checks
airports/
  rjtt/                      Haneda (RJTT): index.html, src/{airport,procedures,plan,i18n,main}.ts, data/, scripts/
  rjaa/                      Narita (RJAA): same layout + LVP/gateway routing and docs/
  rjoo/                      Osaka Itami (RJOO): same layout
  rjbb/                      Kansai (RJBB): same layout
  roah/                      Naha (ROAH): same layout
  rjcc/                      New Chitose (RJCC): same layout
scripts/
  shared.ts                  CIFP navdata extractor and Overpass API fetcher
  make-previews.mjs          renders chooser SVG previews from each airport's src/data/*.json
  publish-pages.mjs          force-pushes dist/ (with .nojekyll) to gh-pages
```

## Deployment

Pushing to `main` triggers [Deploy to GitHub Pages](.github/workflows/pages.yml), which runs `pnpm install --frozen-lockfile`, `pnpm test`, and `pnpm build`, then force-pushes `dist/` (with `.nojekyll`) to the `gh-pages` branch.

Manual local deploy:

```bash
pnpm build
pnpm publish:pages
```

Custom domain configuration is stored in [public/CNAME](public/CNAME) (`jpntaxi.xn--3ckue.jp`, copied to `dist/CNAME` by Vite).

## Data sources and licence

| Source | Usage | Licence |
| --- | --- | --- |
| OpenStreetMap via Overpass (`airports/*/data/osm-*.json`) | Taxiways, stands, aprons, terminals, runway ends | © OpenStreetMap contributors, ODbL |
| X-Plane 12 Custom Data / AIP Japan (`airports/*/data/navdata/*.dat`) | Runway thresholds and displaced thresholds | Navigraph / Jeppesen terms; JCAB AIP terms |
| [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html) (`pale`, `seamlessphoto`) | Runtime background map layers | Geospatial Information Authority of Japan |

Code is licensed under the GNU General Public License v2.0 — see [LICENSE](LICENSE). The initial three guides were merged from [Haneda_taxi_route_manual](https://github.com/xiaotian7196/Haneda_taxi_route_manual), [Narita_Taxi_Guide](https://github.com/xiaotian7196/Narita_Taxi_Guide) and [Osaka_Itami_taxi_route_manual](https://github.com/xiaotian7196/Osaka_Itami_taxi_route_manual).
