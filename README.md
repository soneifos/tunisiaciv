# TunisiaCiv 🇹🇳

**The real Tunisia, drawn like a strategy game.** Every hexagon, town and number on the map comes from public
data: the 2024 census, satellites, OpenStreetMap, ministries' open data. Pick a lens (Food, Gold, Science,
Jobs, Water…) and the country is coloured by it; click a town to see how it compares with the rest of Tunisia.
Inspired by Andrej Karpathy's [usaciv](https://karpathy.ai/usaciv).

**▶ Open the map: [soneifos.github.io/tunisiaciv](https://soneifos.github.io/tunisiaciv/)**

> 🇫🇷 La vraie Tunisie dessinée comme un jeu de stratégie, à partir de données publiques (recensement 2024,
> satellites, OpenStreetMap, open data des ministères). Interface en français, arabe et anglais.
>
> 🇹🇳 تونس الحقيقية مرسومة كلعبة استراتيجية، انطلاقًا من بيانات عمومية. الواجهة بالعربية والفرنسية والإنجليزية.

![Terrain view of Tunisia](docs/img/map-terrain.jpg)

| National report and leaderboard | City view | Arabic interface |
|---|---|---|
| ![National report](docs/img/national-report.jpg) | ![City view](docs/img/city-view.jpg) | ![Arabic interface](docs/img/tunis-arabic.jpg) |

## What you can do with it

- **Lenses (yields).** Food, Production, Gold, Science, Culture, Faith, Amenities, Fresh Water: 0–10 scores
  per delegation and per hexagon, each built from real indicators with fixed, published weights.
- **Views.** Raw indicators without a score: terrain, population and age, climate, farming, internet,
  jobs, education, electoral participation.
- **National figures** in the top bar (population, unemployment, graduates, illiteracy, drinking water,
  internet, protected monuments). Each opens a report with a governorate or delegation leaderboard.
- **City view.** A town's yields with their rank among the 264 delegations, its rates against Tunisia's,
  what stands out, its age structure, nearby heritage and notable people born there.
- **"Où vivre" (where to live).** Set your own priorities (water, health, jobs, climate, coast…) and the
  map ranks the delegations for you.
- **Explorer and advisors.** Compare any two indicators across the 264 delegations (scatter plot + table).
- **Live layers.** Weather and air quality (Open-Meteo), beach conditions for the next days, fires detected
  by satellite (NASA FIRMS, refreshed daily).
- **Map layers.** UNESCO and heritage sites, mines and phosphate, towns, main roads, railways and stations.
- **Almanac.** Every lens's method, every source with its licence, keyboard shortcuts.
- Shareable links (the URL keeps the lens and selection), PNG export, works on phones.

## Rules the data follows

1. **No invented numbers.** Missing data stays missing and the map says "no data".
2. **Provenance everywhere.** Every indicator carries its source, period and geographic level; the app shows
   them on hover and in the Almanac (`web/public/data/provenance.json`).
3. **Honest geography.** Many official statistics exist only per governorate: they are shown as governorate
   values and flagged, never split across delegations. Estimated values are labelled "estimated".
4. **Checked totals.** Delegation populations add up to the 2024 census total (11,972,169); national rates
   recomputed from the delegations match the figures published by the INS.
5. **Neutral.** Election layers show participation only.

## How it works

```mermaid
flowchart LR
  A[Public sources<br/>INS, ministries, satellites,<br/>OpenStreetMap, Wikidata] -->|pipeline/fetch| B[data/raw<br/>cached downloads]
  B -->|pipeline/process| C[data/processed<br/>one table per source and level]
  C -->|pipeline/build| D[web/public/data<br/>small JSON files]
  D --> E[Static web app<br/>Vite + TypeScript + MapLibre]
  F[Open-Meteo] -. live, in the browser .-> E
  G[NASA FIRMS] -. daily GitHub Action .-> D
```

- **Geography.** The 24 governorates and 264 delegations come from OCHA COD-AB (French and Arabic names).
  The country is also cut into ~4,100 H3 hexagons (resolution 6, about 36 km² each); each hexagon belongs
  to the delegation that holds its centre.
- **Fetch** (`pipeline/fetch/<source>.py`) downloads each source once into `data/raw/` and reuses the copy.
- **Process** (`pipeline/process/<source>.py`) cleans and aggregates to governorate, delegation and hexagon:
  `data/processed/<source>__<level>.parquet` with columns `unit_id, metric, value, year, source_id`.
  Census tables are re-aggregated from the 2,082 census *secteurs* to the COD-AB delegations, so totals are
  exact.
- **Build** (`pipeline/build/`) computes the lens scores and writes the web files: geometry, one file per
  lens, explorer table, national figures, markers, provenance. Every metric must be registered in
  `config/metrics.yaml` (labels, unit, period, method, level), otherwise the build refuses it.
- **QA** (`pipeline/qa.py`) checks coverage, totals, outliers and provenance after each build.
- **Web** (`web/`) is a fully static site: no server, no tracking.

How each indicator becomes a score is described in [docs/CIV_MAPPING.md](docs/CIV_MAPPING.md).

## Run it locally

Requirements: Python 3.11+ with [uv](https://docs.astral.sh/uv/), Node.js 20.19+ or 22.12+, `make`.

```bash
make setup     # Python and web dependencies
make dev       # open the map at http://localhost:5173 with the data already in the repo
```

The built data is committed in `web/public/data/`, so the map works right after `make setup`.
To rebuild everything from the sources (about 1.2 GB of downloads, cached in `data/raw/`):

```bash
make all       # fetch → process → build → qa
make test      # parser tests
```

Run one step or one source: `uv run python -m pipeline.run fetch|process|build [source_id ...]`.

Two sources need a free key, read from a local `.env` file (never committed) or from GitHub Actions secrets:

| Variable | Used for | Where to get it |
|---|---|---|
| `EARTHDATA_TOKEN` | NASA Black Marble night lights (Gold lens) | [urs.earthdata.nasa.gov](https://urs.earthdata.nasa.gov) → Generate Token |
| `FIRMS_MAP_KEY` | Fires detected by satellite | [firms.modaps.eosdis.nasa.gov/api/map_key](https://firms.modaps.eosdis.nasa.gov/api/map_key/) |

Without `EARTHDATA_TOKEN`, the night-light download is skipped with a message and the Gold lens is built without
night lights. Without `FIRMS_MAP_KEY`, `make fetch` stops at the two fire fetchers (`nasa_firms`, `live_firms`):
run the other sources by name instead, e.g. `uv run python -m pipeline.run fetch cod_ab ins_rgph osm`.

## Repository layout

```
config/sources.yaml     every data source: URL, licence, access method, status, notes
config/metrics.yaml     every indicator: labels (fr/ar/en), unit, period, method per level
config/lenses.yaml      lenses (weighted scores) and views (raw indicators) shown in the app
pipeline/fetch/         one downloader per source        → data/raw/
pipeline/process/       one processor per source         → data/processed/
pipeline/build/         web assets                       → web/public/data/
pipeline/common/        shared helpers (paths, units, zonal statistics, secrets)
pipeline/qa.py          coverage, totals, outliers, provenance
data/manual/            the few tables typed from official PDFs
tests/                  parser tests
web/                    the app (src/main.ts, i18n.ts, explorer.ts, …)
docs/CIV_MAPPING.md     how data becomes yields, lens by lens
docs/PLAN.md            roadmap and progress log
docs/DATA_GOV_TN.md     review of the data.gov.tn catalogue
.github/workflows/      daily refresh of live layers, deployment
```

## Adding a data source

1. Add an entry to `config/sources.yaml`: URL, licence, access method. Check the licence allows reuse.
2. Write `pipeline/fetch/<source_id>.py` (cached; `--force` re-downloads).
3. Write `pipeline/process/<source_id>.py` producing `data/processed/<source_id>__<level>.parquet`.
4. Register each new indicator in `config/metrics.yaml` and, if it belongs to a lens or view,
   in `config/lenses.yaml`.
5. Add a test in `tests/` for any parser (PDF, Excel, HTML).
6. Run `make build && make qa` and check the coverage report: no region may be silently skipped.

## Data sources and licences

The full list, with licences and notes, is in [config/sources.yaml](config/sources.yaml) and in the app's
Almanac › Sources. The main ones:

| Source | What it provides | Licence |
|---|---|---|
| INS — RGPH 2024 census | population, age, employment, education, housing, household equipment | public statistics, free reuse with citation |
| INS — poverty map | poverty rate, household wealth | public statistics, free reuse with citation |
| OCHA COD-AB | administrative boundaries, names | CC BY-IGO |
| OpenStreetMap (Geofabrik) | services, places, industry, roads, railways | ODbL — © OpenStreetMap contributors |
| ESA WorldCover, Copernicus DEM | land cover, elevation, terrain | CC BY 4.0 / Copernicus licence |
| CHIRPS, CHELSA | rainfall, temperature normals | public domain / CC0 |
| WorldPop 2024 | population per hexagon (estimated) | CC BY 4.0 |
| NASA Black Marble, NASA FIRMS | night lights, fire detections | NASA open data |
| Ministries (data.gov.tn, agridata.tn) | schools, baccalaureate, crops, phosphate, monuments | Tunisian open data licences |
| ISIE | electoral participation | official public documents |
| Wikidata, UNESCO | heritage, museums, notable people | CC0 |
| Speedtest by Ookla | internet speeds | CC BY-NC-SA 4.0 (non-commercial) |
| Open-Meteo | live weather, air quality, sea | CC BY 4.0 |

Note: the Ookla data is licensed for non-commercial use only.

## Licence

The code is released under the [MIT licence](LICENSE). The data keeps the licence of its source (table above
and `config/sources.yaml`): reuse of the built files in `web/public/data/` must credit those sources, keep
OpenStreetMap data under the ODbL and Ookla data non-commercial.
