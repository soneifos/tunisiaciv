# TunisiaCiv 🇹🇳

A Civilization-style interactive map of Tunisia built from real public data
(census, satellites, OpenStreetMap, dams, weather…). Inspired by karpathy.ai/usaciv.

## Quick start
```bash
make setup     # Python deps (uv) + web deps (npm)
make all       # fetch → process → build
make dev       # open the map locally
```

## Structure
```
CLAUDE.md               brief + rules for Claude Code
docs/PLAN.md            phased roadmap with checklists
docs/CIV_MAPPING.md     how real data becomes Food/Gold/Science/…
config/sources.yaml     registry of every data source (URL, license, status)
config/lenses.yaml      lenses shown in the UI and their metrics
pipeline/fetch/         one downloader per source → data/raw/
pipeline/process/       clean + aggregate to governorate / delegation / hex → data/processed/
pipeline/build/         compute yields, write web assets → web/public/data/
pipeline/common/        shared helpers (geo, H3, provenance)
web/                    Vite + TypeScript + MapLibre static site
.github/workflows/      daily refresh of live layers
.claude/commands/       custom slash commands for Claude Code
```

## Data & licenses
Every number shown in the app links to its source in `provenance.json`.
OpenStreetMap data © OpenStreetMap contributors (ODbL).
