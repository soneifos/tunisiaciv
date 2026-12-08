Add the data source `$ARGUMENTS` to TunisiaCiv end to end:

1. Find its entry in `config/sources.yaml` (create one if missing). Verify the URL/endpoint actually
   works and record the license.
2. Write `pipeline/fetch/<source_id>.py` (cached, idempotent, `--force` to re-download).
3. Write `pipeline/process/<source_id>.py` → `data/processed/<source_id>__<level>.parquet`
   with columns `unit_id, metric, value, year, source_id`.
4. Add a small test in `tests/` for any parser (PDF/HTML).
5. Wire the metrics into `config/lenses.yaml` if relevant and rebuild (`make build`).
6. Print a coverage report: units with null values per governorate.
7. Update `status` in `config/sources.yaml` and the checklist in `docs/PLAN.md`, then commit.
Never invent values: missing = null.
