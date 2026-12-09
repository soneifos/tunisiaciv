# TunisiaCiv — build plan

Tick boxes as you go. Each phase must end with a working map.

## Phase 0 — Foundations
- [x] `make setup` works (uv, Python deps, Node deps in `web/`)
- [x] Fetch OCHA COD-AB boundaries (admin0/1/2), keep AR/FR names + pcodes
      (COD-AB adm2 = governorate, adm3 = delegation in this release — see CIV_MAPPING.md)
- [x] Build H3 res-6 hex grid clipped to Tunisia, with parent admin2 pcode per hex (4,117 hexes)
- [x] Web: MapLibre map with delegations + hex toggle, hover tooltip (name AR/FR), Civ-style styling
- [x] Provenance system (`provenance.json`) + "Sources" panel

## Phase 1 — Core static lenses (global datasets, full coverage)
- [x] Population: WorldPop 100 m grid → hex + delegation; calibrate to RGPH 2024 governorate totals
      (done better: RGPH 2024 secteur counts → exact delegation totals; WorldPop only distributes them to hexes)
- [x] Gold: VIIRS night lights (annual composite) → hex + delegation
      (EOG needs an account → used Harmonized DMSP/VIIRS 2024, Li et al.; license to confirm)
- [x] Terrain: Copernicus DEM / SRTM → mean elevation, slope; Civ terrain type per hex
      (desert, plains, grassland, hills, mountains, coast, oasis)
- [x] Land cover: ESA WorldCover → cropland, trees, built-up, bare/desert shares
- [x] Climate: CHIRPS rainfall + WorldClim temperature
      (CHIRPS v3 1991–2020; WorldClim host unreachable → CHELSA v2.1 1981–2010, CC0)
- [x] Lens switcher UI (Food, Production, Gold, Science, Culture, Faith, Amenities, Water)
      (Science, Culture, Faith, Amenities shown as "bientôt" until Phase 2/3 data exists; QA: `make qa`)

## Phase 2 — OpenStreetMap & Wikidata
- [x] Geofabrik Tunisia extract → POIs: hospitals, clinics, pharmacies, schools, universities,
      train/louage stations, ports, airports, hotels, museums, places of worship, markets
      (snapshot 2026-12-07; + landuse=industrial, place=city/town; counts flagged as lower bound in the UI)
- [x] Access scores: distance from each hex to nearest hospital / school / pharmacy
      (population-weighted, straight line, from ~1 km WorldPop cells; `osm_access`)
- [x] Wikidata SPARQL: archaeological sites, UNESCO sites, museums, notable people by birthplace
      → "Wonders" and "Great People" markers (10 wonders, 998 heritage/religious sites, 1,272 people;
      modern political office-holders — died 1957 or later — left out)
- [x] City View: one card per city/town label (22 cities + 131 towns from OSM): delegation yields,
      census population, heritage within 15 km, people born there
- [x] Lenses Culture, Faith, Amenities live (partial until Phase 3–4 metrics exist); Science held until Phase 3
- [x] Score scaling decided: percentile / linear / log per metric (docs/CIV_MAPPING.md "Lens scores")
- [x] Sparse hexes (< 100 residents) hatched as "peu habité" instead of "no data"; QA treats them as expected

## Phase 3 — Official Tunisian data
Closed 2026-12-08 (`make all` OK, QA 0 problems). Open items carried over: dam levels (agridata.tn access
not granted yet; the 3 public CRDA files cover 3/24 governorates with yearly values only), Marsad Baladia (blocked),
transport (data.transport.tn not answering).
- [x] INS RGPH 2024: water/electricity/sewage access, higher education, household equipment index —
      thematic tables by secteur (Sept 2025) re-aggregated to COD-AB delegations; hexes show their delegation's
      value. Internet access is governorate-level only (not used yet). 2014 not needed (2024 has delegations).
      Science lens back (higher education 57 %, schools 43 %).
- [x] data.gov.tn CKAN API: list datasets, pick the best per theme (agriculture, health, education,
      tourism, transport), document choices in `config/sources.yaml` → `docs/DATA_GOV_TN.md` (2,945 datasets;
      picks: official schools with GPS, bac 2024 by region, INP protected monuments; transport host down,
      no tourism data, health lists incomplete / without coordinates)
- [x] Official schools (moe_schools) → Science, replacing OSM schools: 6,146 public schools placed (OSM had
      2,869); private schools not published with coordinates
- [x] Bac 2024 pass rate by governorate (moe_bac) → Science (weight 0.2; national 55.60 % reproduced)
- [x] INP protected monuments (inp_monuments) → Culture (919 of 929 placed; weight 0.3)
- [ ] ONAGRI: dam-by-dam reserves → "Fresh Water" resource (WAITING: agridata.tn dataset is private; token
      valid but account not authorised, re-checked 2026-12-08 — carried over to the Phase 4 daily refresh)
- [x] Crop production by governorate (DGEDA via catalog.agridata.tn): "Agriculture" view with oil olives
      (22/24 governorates, mean 2013/14–2017/18), citrus (24/24, mean 2022–2025) and irrigated crop area
      (24/24, 2017/18, public schemes + private farms). No national cereal table by
      governorate is published → no cereal layer; not in the Food score (governorate totals)
- [x] Ministry of Industry/Energy/Mines (via catalog.data.gov.tn): 6 phosphate plants as markers; the ministry's
      concession coordinates are unreliable, so the Production metric "mines, quarries & energy" counts OSM
      quarries/mines, power plants, oil & gas wells and refineries (lower bound)
- [~] Marsad Baladia: municipal budgets — BLOCKED: the site publishes no budget figures (empty arrays for every
      municipality) and the official per-municipality files cover 32/350 communes and are offline (see sources.yaml)
- [x] INS poverty map (Sept 2020; ENBCNV 2015 + RGPH 2014): poverty rate for the 264 delegations, parsed from the
      PDF annex, in Gold (20 %, lower is better). No newer delegation-level estimate is published.
- [x] ISIE: turnout of the 2024 presidential election by governorate (regional election bodies; no candidate
      results), new "Participation" view. Scanned report table transcribed + checked against OCR. Turnout by
      constituency/delegation is not published in a usable form.

## Phase 4 — Live layers
Closed 2026-12-09 (`make all` OK, QA 0 problems, 43 tests). Live in the browser: weather, air quality (CAMS
model), "Plage" lens; daily Action: FIRMS fires (waiting for the FIRMS_MAP_KEY secret + re-enabling the workflow).
Blocked: OpenAQ, GDELT, ONAGRI dam levels (agridata access) — carried over.
- [x] NASA FIRMS fires: daily GitHub Action (`live_firms`, VIIRS NOAA-20/21, last 10 days, inside Tunisia) →
      `live/fires.json`; fixed heat sources (flares, plants) flagged with NASA's own "static source" type from a
      year of archive (150 cells). Action needs the FIRMS_MAP_KEY repository secret, then re-enabling
- [ ] GitHub Action (daily) also refreshing: ONAGRI dam levels (blocked: agridata access)
- [ ] ~~GDELT news counts~~ blocked: GEO API gone (404); DOC API gives ~21 Tunisian-source articles a week
      mentioning Tunisia, 0-5 per governorate: noise (details in config/sources.yaml)
- [x] Client-side: Open-Meteo weather/forecast per governorate capital (24 seats from OSM; one browser request
      at page load: current conditions + 3 days; legend shows "indisponible" if the call fails; CC BY 4.0)
- [x] "Plage" lens (live, in the browser): Open-Meteo marine (sea temperature, max waves) + forecast (max air
      temperature) for one coastline point per coastal delegation (72, COD-AB coastline); absolute 0–10 comfort
      score, 3 days; coastal hexes only. Replaces Copernicus Marine (no credentials needed)
- [ ] ~~OpenAQ air quality where sensors exist~~ blocked: only 1 sensor in Tunisia (private, low-cost, silent
      since 2025-12-23)
- [x] Air quality, modelled: Open-Meteo air-quality API (Copernicus CAMS Europe, ~10 km) in the browser for the 24
      governorate seats: European AQI (EEA bands), PM2.5, PM10, desert dust, worst hour in the next 24 h;
      labelled "estimation d'un modèle, pas une mesure"
- [x] Ookla open data (quarterly) → "Internet" view: fixed and mobile download speed per delegation
      (2025 Q4 – 2026 Q3, 1.42 M tests, read remotely with DuckDB); kept out of the Science score (few-test
      delegations would void it); CC BY-NC-SA 4.0

## Phase 5 — Game layer & polish
- [x] Advisors (Water, Economy, Culture, Science, Tourism…) generating short text from the data — done 2026-12-09:
      six advisors as tabs in the delegation card (template text, national band + rank in the governorate,
      strength / watch-out line), FR/AR/EN; verified against a Python recomputation. See CIV_MAPPING.md.
- [x] Explorer: any metric → sortable table + scatter plot linked to the map — done 2026-12-09: 📊 panel
      (`web/src/explorer.ts`, data `explorer.json` = 42 indicators + 8 lens scores × 264 delegations, 103 kB);
      X/Y any indicator or lens score, governorate filter, Spearman ρ + n, automatic log axis for skewed
      indicators (labelled), governorate-level columns flagged; hover ↔ map highlight both ways, click = zoom +
      card. `make qa` checks explorer.json against the lens files.
- [x] "Where to live" score with user-adjustable weights — done 2026-12-09: 🏡 "Où vivre" lens, 12 sliders
      (water, sewer, hospital, pharmacy, internet ×2, summer, winter, greenery, sea, culture, city↔quiet), live
      map, clickable top 10, weights in localStorage; same component rules as the pipeline (verified); missing
      criteria (rents, jobs, transport, safety) stated in the legend. See CIV_MAPPING.md.
- [ ] Drought advisor: dams + rainfall + vegetation (NDVI) by region
- [x] i18n FR / AR (RTL) / EN — done 2026-12-09: `web/src/i18n.ts` (FR source dictionary; EN/AR typed so no key
      can be missing), switcher FR | ع | EN in the top bar (`?lang=` + localStorage), Arabic mirrors the layout
      (logical CSS properties, legend/card/attribution swap sides), Arabic names first, ar-TN number format,
      metric periods trilingual in `config/metrics.yaml`. Source descriptions/methods stay in English (flagged).
- [x] Map polish inspired by usaciv (2026-12-09), chosen with the user: lot A + sea + terrain textures + banners
  - [x] lot A: link to the current view in the address bar (`#l=…&m=…&lv=…&u=…&v=lon,lat,zoom`), 🔗 Partager
        (copy link, PNG with caption: lens, scale, sources, attribution), search of governorates / delegations /
        towns in FR or AR ("/", Ctrl/⌘+K), legend histogram (hover / drag a range fades the other units),
        crossfade between lenses (off with prefers-reduced-motion), shortcuts (L, ⇧L, H, E, ?, Esc, arrows, +/−)
  - [x] stylised sea: Natural Earth depth bands, coast glow, wave marks, neighbouring land in the fog colour
  - [x] terrain textures per class (dunes, peaks, tree crowns, furrows, palms, salt crust, ripples)
  - [x] city banners at the 24 governorate seats: population (RGPH 2024), close up the five governorate yields
        (population-weighted mean of delegation scores) and a specialty icon only in the top quarter
- [ ] usaciv-style organisation and new INS data (2026-12-09), chosen with the user: lots 1 → 4
  - [x] lot 1, layout: one-row top bar (country, national yields slot, search, 🦉 advisors, share, ?, 📖 Almanach,
        language menu); bottom dock (🗺️ map layers with switches and a count, hexagons/delegations, four favourite
        lenses, 📚 lens menu grouped by theme with each lens underlined by its ramp); compact legend above the dock
        (method folded under "Méthode et indicateurs"); SVG minimap (delegations in the lens colours, view
        rectangle, click/drag to move, M to hide); advisors drawer (six advisors in three groups, each opens the
        explorer on its two first indicators, back link); Almanach (about, lenses with weights and sources,
        governorates table, terrain, markers and their sources, sources & methods, shortcuts) replacing the
        Sources and help dialogs; governorate names in spaced serif capitals (shown by zoom according to area)
  - [x] lot 2: RGPH 2024 employment (unemployment, employment, participation by sex), illiteracy, ICT by governorate
        — views 💼 Emploi and 📖 Éducation, two ICT columns in Internet (governorate values); INS national figures
        reproduced (asserted in `ins_rgph_thematic`); advisors and "Où vivre" use unemployment; tests added
  - [x] lot 3: national yields in the top bar + national report with governorate / delegation leaderboards
    (`pipeline/build/national.py` -> `national.json`; population checked against the census total)
  - [x] lot 4: richer city view (rank medals, comparison with Tunisia, standout, age pictograms)
    (new census metrics: shares aged 0–14 / 15–59 / 60+, also in the Population view)
  - [x] lot 5: zoom-dependent roads and railways (OSM): motorways, trunk and primary roads, running railway
    lines, 247 stations (`pipeline/process/osm_transport.py`, `pipeline/build/transport.py` -> `geo/transport.json`)
  - [x] quality control after lots 1–5 (2026-12-09): `make qa` 0 problems (59 metrics, 25 sources, 55 indicators x
    264 delegations); nulls only in documented gaps (olives: Tozeur, Kebili; Ookla speeds: 5 / 7 delegations with
    < 30 tests); census total OK; outliers re-read in the raw files (age bands: Bab Bhar, Hassi El Ferid;
    electricity: Djebel Jelloud 92.56 %); all 18 lenses/views rendered in FR / AR / EN, no console errors;
    tooltips show both names and the source; every web file < 400 kB
- [ ] Mobile layout, performance pass, deploy
  - [x] mobile (2026-12-09): compact bar, scrolling lens strip, folding legend sheet, full-width card and
        explorer, map fitted between bar and legend, tap = card (no hover tooltips on touch screens)
  - [x] performance (2026-12-09): lens files store arrays aligned on hexes.json (`delegations`, `cells`):
        all lens files 985 → 427 kB gzip, terrain (first view) 199 → ~100 kB; QA checks the alignment
  - [ ] deploy — ready, waiting for a hosting choice (2026-12-09). The repo is private; GitHub Pages on a
        free plan needs a public repo. `.github/workflows/deploy.yml` builds web/ and publishes web/dist; its
        jobs are skipped until the repo variable PAGES_ENABLED is "true". Options: (a) make the repo public
        (no secret in the history; commit author e-mails become visible) + Settings > Pages > GitHub Actions;
        (b) Cloudflare Pages with a CLOUDFLARE_API_TOKEN secret (repo stays private, workflow to adapt);
        (c) GitHub Pro. Production build checked under a sub-path (/tunisiaciv/), desktop + phone, FR/AR/EN.

## Stretch ideas
- [ ] 2014 → 2024 "turns": replay a decade of change with a turn slider
- [ ] Advisors speak Tunisian Derja (with FR/EN toggle)
- [ ] Shareable PNG card "my delegation" (yields + rank) for social media
- [ ] Sentinel-2 NDVI seasonal animation (olive groves, Cap Bon, oases)
- [ ] Historical "eras" overlay (Carthaginian, Roman, Aghlabid, Ottoman sites from Wikidata)
