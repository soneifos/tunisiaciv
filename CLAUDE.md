# TunisiaCiv — project brief for Claude Code

## Goal
Build a **Civilization-style interactive map of Tunisia** from real public data, in the spirit of
Andrej Karpathy's karpathy.ai/usaciv. Every tile/region gets Civ "yields" (Food, Production, Gold,
Science, Culture, Faith, Amenities…) computed from real datasets. It must be fun AND genuinely useful
to Tunisians (water, cost of living, access to services, beaches, heritage).

Read `docs/PLAN.md` (phases), `docs/CIV_MAPPING.md` (data → yields) and `config/sources.yaml`
(source registry) before starting any work.

## Geography
- Primary unit: **delegation** (mutamadiya, ~264–272 units). Use OCHA COD-AB admin2 as the master
  geometry and ID system (`adm2_pcode`). Governorate = admin1 (24).
- "Civ tiles": an **H3 hex grid (resolution 6)** clipped to Tunisia, used for raster/point data
  (night lights, land cover, OSM POIs). Each hex also stores its parent delegation pcode.
- Many official stats exist only per governorate: store them at admin1 and flag them as such in the
  UI ("governorate-level value"). Never fake delegation detail by splitting governorate numbers
  unless the method is documented and labelled "estimated".

## Stack
- Pipeline: Python 3.11+, managed with `uv`. Libraries: geopandas, shapely, rasterio, exactextract
  (or rasterstats), h3, duckdb, pandas, pdfplumber (INS/ONAGRI PDFs), httpx, pyyaml.
- Web: Vite + TypeScript + MapLibre GL JS. Fully static, no backend. Deploy to GitHub Pages or
  Cloudflare Pages.
- Live data: either fetched client-side (only if the API allows CORS and needs no secret key,
  e.g. Open-Meteo) or refreshed by the scheduled GitHub Action in `.github/workflows/refresh.yml`,
  which writes small JSON files into `web/public/data/live/`.

## Folder conventions
- `pipeline/fetch/<source_id>.py` → downloads to `data/raw/<source_id>/` (idempotent, cached,
  never re-download if the file exists unless `--force`).
- `pipeline/process/<source_id>.py` → cleans and aggregates to admin1 / admin2 / h3 into
  `data/processed/<source_id>__<level>.parquet` with columns `unit_id, metric, value, year, source_id`.
- `pipeline/build/` → joins everything, computes yields, writes compact web assets to
  `web/public/data/` (simplified TopoJSON + per-lens JSON). Keep each web file under ~2 MB.
- `pipeline/common/` → shared helpers (geo aggregation, H3, provenance, logging).
- `source_id` must match the keys in `config/sources.yaml`.

## Non-negotiable rules
1. **No invented numbers.** If data is missing, the value is `null` and the UI shows "no data".
2. **Provenance everywhere.** Every metric carries `source_id`, year/date and level. The build writes
   `web/public/data/provenance.json`, and the UI shows the source on hover / in a "Sources" panel.
3. **Check licenses** in `config/sources.yaml` before publishing a layer; record them there.
4. Coverage check: after each build, print which governorates/delegations have nulls per lens.
   Do not silently skip regions (Karpathy's version skipped some states — we don't).
5. Sanity checks: totals of population by delegation must match the national 2024 census total
   (11,972,169) within rounding; log any mismatch.
6. Arabic + French names for every unit (COD-AB has both). UI languages: French (default),
   Arabic (RTL), English.
7. Be politically neutral in all text (election layers show turnout/participation only, factual).

## Workflow
- Work phase by phase (`docs/PLAN.md`). At the end of each phase: run `make all`, open the web app,
  fix errors, then update the checklist in `docs/PLAN.md`.
- Commit after each working source/layer with a clear message.
- When a source is unreachable or only in PDF/HTML, write a scraper/parser, cache the raw file,
  and note it in `config/sources.yaml` (`access: scrape|pdf`).
- Prefer small, testable scripts over one giant file. Add a quick test in `tests/` for any parser.

## Commands
- `make setup`      install deps with uv
- `make fetch`      run all fetchers (or `uv run python -m pipeline.fetch.<id>`)
- `make process`    run all processors
- `make build`      build web assets
- `make dev`        start the web dev server
- `make all`        fetch + process + build
