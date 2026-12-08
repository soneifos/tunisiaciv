Quality-check the lens or layer `$ARGUMENTS`:

1. Coverage: list every governorate and delegation with null values.
2. Sanity: compare totals against known references (e.g. population 2024 = 11,972,169).
   Flag outliers (top/bottom 1%) and check them against the raw source.
3. Provenance: confirm every metric has source_id, year and level in `provenance.json`.
4. Visual: run the dev server, check the map renders, the legend is correct, tooltips show
   AR/FR names and the source.
5. Report findings as a short checklist and fix what you can.
