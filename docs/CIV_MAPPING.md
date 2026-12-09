# Civ mapping — real data → game concepts

Each yield is a 0–10 score per unit (hex or delegation), computed from normalized metrics
(percentile rank inside Tunisia, or a 0-anchored scale capped at the 99th percentile; documented weights).
Raw values are always kept and shown on hover.

| Civ concept | Meaning in TunisiaCiv | Main sources |
|---|---|---|
| **Food** 🌾 | Agricultural capacity | WorldCover cropland/trees, NDVI, ONAGRI crop production, CHIRPS rainfall |
| **Production** ⚙️ | Industry & extraction | Built-up share, industrial zones (OSM `landuse=industrial`), mines/energy portal, ports |
| **Gold** 💰 | Economic activity & wealth | VIIRS night lights per capita, INS household/poverty indicators, World Bank (national panel) |
| **Science** 🔬 | Education & connectivity | RGPH education levels, schools/universities (OSM), Ookla internet speed, RGPH internet access |
| **Culture** 🎭 | Heritage & cultural life | Wikidata/UNESCO sites, museums, theatres, festivals, hotels (tourism) |
| **Faith** 🕌 | Religious heritage | OSM places of worship, zaouias, historic mosques from Wikidata (count/density only, neutral) |
| **Amenities** 😊 | Quality of life & access | RGPH water/electricity/sewage connection, distance to hospital/pharmacy/school |
| **Housing** 🏠 | Housing stock | RGPH dwellings, Google Open Buildings density |
| **Fresh Water** 💧 | Water security | ONAGRI dam reserves (live), rainfall, groundwater if available |
| **Population** 👥 | Citizens | RGPH 2024 + WorldPop distribution |

## Terrain (per hex)
Derived from DEM + WorldCover + coastline: Coast, Plains, Grassland, Hills, Mountains (Kroumirie,
Dorsale), Desert (Grand Erg Oriental), Salt flat (Chott el Djerid), Oasis (Tozeur, Kebili, Gabès),
Forest (northwest), Lake/Sebkha.

## Resources (markers)
- **Strategic:** phosphate (Gafsa basin), oil & gas fields, salt
- **Luxury:** olives, dates, citrus (Cap Bon), fish/ports, wine, ceramics (Nabeul), carpets (Kairouan)
- **Wonders:** UNESCO World Heritage sites + major archaeological sites from Wikidata
- **Great People:** notable people by birthplace (Wikidata)

Only place resource markers where a source supports them; store the source per marker.

## City View
For each major city: population (2024 & 2014), yields, top 5 POI categories, nearest dam level,
weather now, heritage sites nearby, internet speed, short advisor summary.

## Implementation notes (Phase 1, Dec 2026)

### Spatial units
- COD-AB 2022 has an extra "region" level: **governorate = COD-AB adm2 (24)**, **delegation = COD-AB adm3
  (264)**. INS 2024 lists 279 delegations (15 created since); census secteurs are re-aggregated into the
  264 COD-AB delegations (`pipeline/process/ins_rgph.py`), so totals stay exact.
- Hex tiles: H3 res 6 (~36 km², 4,117 cells), every cell overlapping Tunisia, parent delegation = largest
  overlap. Raster stats use the hex ∩ Tunisia geometry so sea pixels never count. 28 small urban
  delegations are not the majority parent of any hex — use the delegation view for them.

### Lens scores
Score (0–10) = weighted mean of per-metric **components**, computed separately per level
(delegations among delegations, hexes among hexes). Only metrics that exist are used and the weights
are renormalised; missing metrics are listed in the UI as "pas encore de données". A unit missing any
used metric gets no score (never partially filled). Raw metric views colour by quantiles.

Component scale (`scale` in `config/metrics.yaml`, decided in Phase 2):
| scale | formula | used for |
|---|---|---|
| `percentile` (default) | rank among units of the level × 10 | continuous metrics: rainfall, per-1,000 rates, distances |
| `linear` | 10 × value / p99, capped at 10 | shares with many zeros: cropland, built-up, industrial land |
| `log` | 10 × log(1+value) / log(1+p99), capped at 10 | counts and very skewed values: night lights, heritage, hotels, museums |

Why: with pure percentiles, a near-empty unit inherits a rank among ties or among tiny values — a rural hex at
3 nW/cm²/sr scored 9.3/10 Gold and half of all hexes scored ≥ 5 on Production. The anchored scales keep the
ranking (Spearman ≥ 0.97 vs. percentiles on Food/Production/Gold) but put "almost nothing" near 0:
Gold h3 median 5.0 → 0.1, Production delegation median 5.0 → 0.2, Food h3 median 5.3 → 2.6.
`higher_is_better: false` (distances) mirrors the component (10 − x).

### Sparse hexes
Per-resident measures (schools / places of worship per 1,000) and population-weighted distances are not
computed for hexes with < 100 estimated residents or < 1 km² of land (1,887 of 4,117 hexes, mostly Saharan
south). They are hatched on the map and labelled "peu habité" — null by design, not missing data.

### Phase 2 sources (OSM, Wikidata)
- **OSM** (Geofabrik snapshot 2026-12-07): POI counts are what is *mapped*, a lower bound (e.g. 799 pharmacies,
  2,869 schools). The UI shows a caveat on every OSM-based metric. Distances are straight-line from ~1 km WorldPop
  cells to the nearest mapped service, population-weighted; where OSM misses a service they are overestimated.
- **Wikidata** (2026-12-08): heritage = archaeological sites, ancient cities, ksour, forts, Roman monuments and
  items with a cultural designation (listed monument of Tunisia, World Heritage part/tentative); natural-only
  designations (Ramsar, biosphere) are excluded. Religious buildings are counted once, as religious heritage.
  **Wonders** = the 10 inscribed World Heritage properties (P757, components and extensions merged).
  **Great People** = deceased humans whose birthplace (P19) is in Tunisia, at the birthplace coordinates,
  ordered by number of Wikipedia articles; names and years only (no living persons, no descriptions).
  **Modern political office-holders are left out** (decision 2026-12-08): anyone whose occupation (P106) or
  position held (P39) is, or descends from, politician, head of state, monarch, head of government or
  legislator, **and who died in 1957 or later** (alive after independence). Death year is a proxy because
  Wikidata rarely dates occupations. 245 of 1,517 people are left out (e.g. Bourguiba, Ben Ali, Lamine Bey);
  historical figures such as Hannibal, Ibn Khaldoun, the Fatimid caliphs and Moncef Bey (d. 1948) stay.
  1,272 people remain.
- **Science** was held during Phase 2 (only `schools_per_1000`, which favoured small rural delegations) and
  returned in Phase 3 with `higher_education_share` (census 2024).

### Phase 3 — census living conditions (`ins_rgph_thematic`)
INS published shares by secteur (RGPH 2024 "analyses thématiques"). They are re-aggregated to COD-AB delegations
with the census secteur crosswalk, weighted by the base of each share (occupied dwellings, households, residents
10+). Check: the same weighting reproduces INS's own figures for its 279 delegations to < 1e-4.
- `water_access`: households whose main drinking water is SONEDE **or a water association (GDA)** — the rural
  systems matter (Gafsa Nord: 12.5 % SONEDE connections but most households served by GDA).
- `electricity_access` (STEG), `sewage_access` (ONAS sewer), `higher_education_share` (10+).
- `household_wealth_index`: equal-weight mean ownership share of 8 durables (car, fridge, oven, washing machine,
  dishwasher, freezer, air conditioner, central heating). A transparent composite of equipment, **not income**.
- Hexes carry their delegation's value (`from_level: admin2`, "délégation" badge in the UI).

Weight changes vs. the original table:
- **Gold** uses `nightlights_radiance` (mean VIIRS radiance, NASA Black Marble 2025) instead of
  `nightlights_per_capita`. (History: Phase 1 first used the harmonized DMSP/VIIRS product, whose licence is
  unstated; it also saturates at DN 63 in dense cities — 15 delegations of Grand Tunis /
  Sousse were at 63.) Per-capita brightness is not used yet; with unsaturated radiance it could be
  reconsidered once household wealth data (Phase 3) is available.

### Population on hexes (estimated)
Census 2024 delegation totals distributed with WorldPop 2024 (100 m, constrained) as weights. QA note:
WorldPop's own delegation totals differ strongly from the census in places (0.14× Tozeur, 6.9× Kerkennah,
17× Matmata), so WorldPop is used **only** for the within-delegation pattern; census totals are kept.

### Terrain rules (per hex, first match wins) — `pipeline/build/terrain.py`
| Terrain | Rule |
|---|---|
| Lake / sebkha | inland water + wetland ≥ 40 % |
| Coast | sea ≥ 30 % of the full hexagon |
| Salt flat (chott) | bare ≥ 80 %, mean slope < 0.3°, mean elevation < 60 m |
| Oasis | rainfall < 200 mm and tree cover ≥ 12 % |
| Mountains | mean slope ≥ 9°, or elevation ≥ 700 m with slope ≥ 5° |
| Forest | tree cover ≥ 35 % |
| Desert | bare ≥ 60 % |
| Hills | elevation ≥ 400 m or slope ≥ 4° |
| Grassland | rainfall ≥ 400 mm |
| Plains | everything else |
Thresholds were checked on known places (Chott el Djerid, Tozeur/Nefta/Kebili, Kroumirie, Chambi, Cap Bon,
Sebkha Sidi El Hani, Kasserine high plateau) — see `tests/test_terrain.py`.

### Colour
Sequential ramps (one hue, light→dark) validated with the dataviz palette validator against the map's fog
colour. Terrain uses physical-map colours; 10 classes cannot pass all-pairs colour-blind separation, so each
terrain also has a glyph on the map (zoom ≥ 7) and its name in the legend and tooltip.

### Phase 3 — poverty (Gold)
- `poverty_rate` = INS/World Bank small-area estimate of the share of residents below the national poverty line
  (Carte de la pauvreté, Sept 2020: household survey 2015 + census 2014), table A3 of the report, one value per
  2014 delegation (= COD-AB delegation, joined on the INS code). Governorates use the report's own estimates (A2).
- Gold = night lights 50 % + household equipment 30 % + poverty 20 % (linear, inverted: 0 % poverty = 10).
  The small weight reflects its age (2015); it is the latest delegation-level poverty figure INS has published.
- Map colours: darker = less poverty, like the other lower-is-better metrics.

### Phase 3 — participation (view, not a yield)
- `voter_turnout`: share of registered voters in Tunisia who voted in the 6 October 2024 presidential election,
  per regional election body (= governorate), from the ISIE report (p. 219). Shown as its own "Participation" view
  with a neutral grey-green ramp; it does not feed any lens score. Candidate results are deliberately not shown.
- Delegations and hexes display their governorate's value with a "gouvernorat" badge.
- The report is scanned: values are kept in `data/manual/isie_presidentielle_2024_turnout.csv` (transcribed, then
  matched digit for digit by an independent OCR pass); the processor checks each row's Arabic name against COD-AB.

### Phase 3 — crop production (view, not a yield)
- `olive_production` and `citrus_production`: governorate totals in tonnes per year from the Ministry of
  Agriculture (DGEDA) tables on catalog.agridata.tn, averaged over the latest seasons published (olives: 5 campaigns
  2013/14–2017/18, because olive trees bear heavily one year in two; citrus: 2022–2025).
- Shown as an "Agriculture" view, not in the Food score: a governorate total says nothing about one delegation's
  capacity, and cereals — the main crop in the north-west — have no national by-governorate table. Food keeps
  using delegation-level cropland, vegetation and rainfall.
- Olives: Tozeur and Kebili have no row in the source table, so they show "no data" (recorded as `known_gaps` in
  `config/metrics.yaml`; QA lists them without failing).
- `irrigated_area`: hectares of irrigated crops in 2017/18 (public irrigation schemes + private farms, all crop
  types; DGEDA). Cropped area, not equipped land: intercropping can count the same plot twice. Blue ramp, as it
  is about water use. Milk collection was left out: it counts deliveries to collection centres, so governorates
  without a centre show 0 dairy, which would mislead.

### Phase 3 — official school list (Science)
- `schools_per_1000` now counts public schools from the Ministry of Education list (6,149 schools with GPS,
  March 2026) instead of OSM (2,869 mapped). Each school is placed by its point when the point lies in its
  education office's governorate; otherwise by the delegation named in the list (77 schools; 8 spellings mapped to
  COD-AB names); 3 cannot be placed. Hexes count located points only.
- Private schools (1,317) are listed without coordinates, so the metric is public schools only (labelled so).
- Per resident, rural delegations with many small schools rank highest; dense suburbs (Soukra, Le Kram) lowest.

### Phase 3 — bac pass rate (Science)
- `bac_pass_rate`: candidates admitted after both sessions / candidates who sat the 2024 bac, all candidate types,
  per regional education office (Tunis and Sfax: two offices summed). The national total reproduces the
  ministry's 55.60 %. Range: Gafsa 39.2 % to Sfax 67.3 %.
- Science = higher education 0.4 + internet 0.3 (planned) + schools 0.3 + bac 0.2 (weights normalised over the
  metrics that exist: 44 / 33 / 22 % today). The bac weight is smaller because it is one value per governorate.
- All candidate types are counted, as in the official figure; independent candidates (12.6 % pass) and private
  school candidates (23 %) pass far less often than public school pupils (61.7 %), and their share differs by
  region.

### Phase 3 — protected monuments (Culture)
- `protected_monuments`: count of monuments on the Institut National du Patrimoine register (list of 2020, 929
  entries), placed by their coordinates; a monument whose point lies in another governorate than the one listed is
  not counted (10). The register is complete by definition, so a delegation without a listed monument has 0.
- Culture = Wikidata heritage sites 0.5 + protected monuments 0.3 + museums & theatres 0.3 + hotels 0.2
  (normalised: 38 / 23 / 23 / 15 %). The two heritage measures overlap on purpose: Wikidata is broader (ksour,
  archaeological sites) but uneven, the INP register is official but limited to classified buildings.
- Top: Tunis Médina (75), Kairouan Nord (54), Téboursouk (50, Dougga).

### Phase 4 — internet speed (view, not a yield)
- `internet_fixed_mbps`, `internet_mobile_mbps`: mean download speed of Speedtest by Ookla tests, weighted by
  number of tests, over 4 quarters; fixed and mobile kept apart (medians 21 vs 62 Mbit/s: a merged figure would
  mostly reflect the mix of the two). Null below 30 tests (7 delegations fixed, 5 mobile, listed as known gaps).
- Hexes carry their delegation's value: most inhabited hexes have fewer than 30 tests a year.
- Shown as an "Internet" view. It was planned in Science, but the score is never partially filled, so a few
  delegations without enough tests would lose their whole Science score; Science stays higher education +
  public schools + bac (44 / 33 / 22 %, unchanged).
- Crowd-sourced: small delegations can be pulled up by a few fibre or 5G users (Douz Sud fixed 68 Mbit/s from
  125 devices). Licence CC BY-NC-SA 4.0 (non-commercial, share-alike).

### Phase 4 — live weather (markers, not a yield)
- Open-Meteo forecast API, called by the visitor's browser at page load (no key, nothing stored): current
  temperature, WMO weather code, wind, and 3 days of min/max temperature and precipitation for the 24 governorate
  seats. Seats = the OSM place in each governorate whose Arabic name equals the governorate's (24/24 unique).
- Shown as "☀️ 23°" pills above each seat; hover for the forecast. Not in any score: a forecast changes hourly
  and would make yields jump. If the request fails, no pill is drawn and the legend says the layer is unavailable.

### Phase 4 — "Plage" (beach day) lens, live
- Coastal units: the 72 delegations whose boundary follows the COD-AB "Coastline" lines (over 0.5 km of coast);
  on hexes, the 240 hexes the coastline crosses (4 of them show a neighbouring coastal delegation because their
  own delegation is inland). Every other unit shows "pas de littoral".
- One point per coastal delegation: the middle of its longest coastline piece. In the browser, when the lens is
  opened: Open-Meteo marine (daily mean sea surface temperature, daily max significant wave height; nearest model
  sea cell, 2–26 km off, median 13 km) and Open-Meteo forecast (daily max 2 m air temperature). 3 days.
- Score on an absolute scale, not a ranking (so a December day scores 0 everywhere):
  comfort per criterion, 0–1: sea 18 °C → 0, 24 °C → 1; waves 0.5 m → 1, 2 m → 0; air max 20 °C → 0,
  27–33 °C → 1, 40 °C → 0 (linear in between). Score = 10 × weighted geometric mean (sea 40 %, waves 30 %,
  air 30 %): one criterion at 0 makes the day 0. Thresholds are TunisiaCiv's choice and stated in the legend.
- Values describe the open sea near the delegation, not a given beach (no rip currents, water quality or flags).

### Phase 4 — fires (markers, not a yield)
- NASA FIRMS VIIRS 375 m detections (NOAA-20, NOAA-21), last 10 days, refreshed daily by the GitHub Action
  (`pipeline/fetch/live_firms.py` → `web/public/data/live/fires.json`). Kept if inside a delegation (or within
  500 m: the web polygons are simplified). Suomi NPP returned nothing in December 2026; MODIS (1 km) adds nothing.
- Not every detection is a fire. NASA's archive types each detection; type 2 = "other static land source" (gas
  flares, plants). A year of archive (VIIRS NOAA-20, 2025-09 .. 2026-08, 14,078 detections) gives 150 cells of
  ~500 m with at least 2 such detections (`heat_sources.json`). A live detection within 1 km of one is shown as
  ♨️ "source de chaleur fixe probable" (grey, from zoom 7.5), the others as 🔥 "feu probable".
- First run (2026-11-30 .. 12-09): 98 detections in Tunisia, 84 fixed sources (Faouar in Kebili every day, Gabès
  Ouest, Jebel Jelloud, Bir Mchergua, Nawara gas plant in Remada), 14 probable fires.
- Limits stated in the tooltip: clouds and the gaps between satellite passes hide fires; a detection can be an
  agricultural or waste fire. No per-delegation score: 10 days of detections say little about a place.

### Phase 4 — air quality (markers, modelled, not a yield)
- OpenAQ has a single, private, low-cost sensor in Tunisia, silent since 2025-12-23: not used.
- Instead: Open-Meteo air-quality API, Copernicus CAMS European model (~0.1° grid, covers all of Tunisia), called
  by the browser at page load for the 24 governorate seats: current European AQI, PM2.5, PM10, desert dust, and the
  worst hourly AQI forecast in the next 24 h. Pill "● 38" next to the weather pill, coloured with the EEA bands
  (0–20 bon, 20–40 correct, 40–60 moyen, 60–80 médiocre, 80–100 très médiocre, above: extrêmement médiocre).
- These are model estimates, not measurements: said in the tooltip. Not in any score (changes by the hour).

### Phase 5 — "Où vivre" lens (weights chosen by the visitor)
- Computed in the browser (`web/src/livability.ts`) from `explorer.json` and `beach.json`; nothing new is stored.
- 12 criteria, each weighted 0 (ignored) to 3 (essential) with a slider; "ville ↔ calme" goes from -3 to 3
  (sign = direction). Criteria and default weights:
  tap water (`water_access`, 2), sewer (`sewage_access`, 1), hospital distance (`dist_hospital`, lower is
  better, 2), pharmacy distance (`dist_pharmacy`, lower, 1), fixed and mobile internet (0 by default: a few
  delegations have no measurement), milder summer (`temp_max_warmest_month`, lower, 1), mild winter
  (`temp_min_coldest_month`, 0), greenery (`tree_share`, 1), by the sea (coastal delegation = 10, else 0, from the
  COD-AB coastline, 1), culture (Culture lens score, 1), city/quiet (`population_density`, 0).
- Each criterion becomes a 0–10 component with the same rule as the pipeline (`component()` in
  `pipeline/build/web.py`, per the metric's `scale`); the score is the weighted mean. Relative score (ranks the
  264 delegations), never partial: a delegation missing a criterion in use has no score. Checked on 2026-12-09:
  the browser's values equal the pipeline's `component()` for each criterion alone (264/264, nulls included).
- Hexes show their delegation's score. Weights are kept in the browser (localStorage), not shared.
- Not covered (no data in TunisiaCiv yet): rents and housing prices, jobs, transport, safety. Said in the legend.

### Phase 5 — advisors (text in the delegation card)
- `web/src/advisors.ts`: six advisors (water, health & services, education & digital, economy, culture & tourism,
  climate & nature), shown as tabs in the card of a delegation or of a hexagon (its delegation). The tab opened
  first follows the lens on the map.
- Text from fixed templates over `explorer.json` (no language model; every number is a published value). Per fact:
  value, position among the 264 delegations (or the 24 governorates for a governorate-level value) in six bands
  (best 10 %, best quarter, above / below half, bottom quarter, bottom 10 %; "higher than in p % of delegations"
  when the indicator has no better direction), and rank inside the governorate (ties shown as a range, "ex æquo").
  Values older than 2020 show their year (poverty rate, 2015).
- Summary line: "Point fort" when the best fact is in the best quarter, "À surveiller" when the worst is in the
  bottom quarter; otherwise "no indicator stands clearly apart". Directions: distances and poverty rate lower is
  better; temperatures, cropland share and schools per 1000 inhabitants have no better direction.
- Checked on 2026-12-09: ranks and bands recomputed in Python for 7 delegations equal the displayed text (154/154).

### Phase 5 — city banners (governorate seats)
- `web/src/banners.ts`: one banner at each of the 24 governorate seats (OSM places, `markers.json` capitals),
  replacing the seat's plain label. The pill shows the governorate population: sum of its delegations'
  RGPH 2024 population (the 24 sums add up to the national 11,972,169).
- Close up (zoom ≥ 7) the banner adds the governorate's five yields (Food, Production, Gold, Science, Culture).
  Governorate yield = mean of its delegations' lens scores weighted by their 2024 population (delegations with no
  score are left out of both sums; a governorate with none shows "–"). Rank = 1 + number of governorates with a
  higher value.
- Specialty: the yield with the best rank, shown (pill colour + icon) only when that rank is in the top quarter
  (1–6 of 24); on a tie, the higher score. No specialty otherwise (neutral pill). Text in the card states the rule.
- Checked on 2026-12-09: populations, weighted yields and ranks recomputed in Python from the published lens files
  equal the banner and card values (Sousse, Sfax, Tunis).

### Map look (decoration, no metric)
- Sea: Natural Earth 1:10m bathymetry bands (200, 1000, 2000, 3000, 4000 m) + neighbouring countries' land in the
  fog colour (`pipeline/build/context.py` → `geo/context.json`, public domain). Terrain view: hand-drawn texture per
  terrain class (`web/src/textures.ts`), also in the legend swatches, so classes are not told apart by colour alone.
- Roads and rail: OSM highway=motorway / trunk / primary (primary from zoom 7) and railway=rail without a service
  tag (sidings and yards left out, phosphate lines kept), light rail from zoom 9, stations from zoom 8.5
  (`pipeline/process/osm_transport.py` → `pipeline/build/transport.py` → `geo/transport.json`, ODbL). Two toggles in
  the map menu ("Routes principales", "Rail et gares"). No metric is computed from them.

### Phase 5 — jobs, education and household ICT (views, not yields)
- **Emploi** view (💼): unemployment (total, women, men), employment rate, participation (total, women), from the
  RGPH 2024 labour module. INS publishes rates for its 279 delegations; they are turned into counts with census
  residents aged 15+ by sex of each delegation's secteurs, summed per COD-AB delegation / governorate and divided
  again. The re-aggregation reproduces the national figures of INS's "Flash Emploi" (9,239,219 aged 15+ vs
  9,239.2 k; labour force 4,448,082 vs 4,448.1 k; unemployed 765,485 vs 765.8 k; 17.21 %). INS delegation 4364
  spans two COD-AB delegations: both parts get its rates. Lower unemployment is darker on the map.
- **Éducation** view (📖): illiteracy (10+, total and women; secteur values re-aggregated with residents / women
  aged 10+, national 17.27 % reproduced), higher-education share and bac pass rate (already in Science).
- **Internet** view: + households with internet access and with a computer, **governorate values** (the census ICT
  table exists only by governorate; delegations and hexes show their governorate's value, flagged in the UI).
- Not added to any yield score (the yields keep their documented weights). Uses: Economy advisor
  (unemployment), Education advisor (illiteracy), "Où vivre" criterion 💼 "Peu de chômage" (default weight 1).
- Not available: employment by sector of activity per region (the census publishes it nationally only), regional
  GDP, median income, rents.

### National yields (top bar) and national reports
`pipeline/build/national.py` writes `web/public/data/national.json`: seven national figures shown in the top bar,
each opening a "national report" with a governorate / delegation leaderboard.

| Item | Metric | National value |
|---|---|---|
| 👥 Population | `population` | sum of the 264 delegations; asserted equal to the census total 11,972,169 |
| 💼 Unemployment | `unemployment_rate` | INS rates turned into counts with census residents 15+ by sex, summed (17.21 %, as published) |
| 🎓 Graduates | `higher_education_share` | weighted by residents 10+; count shown = share × residents 10+ ("≈") |
| 📖 Illiteracy | `illiteracy_rate` | weighted by residents 10+ (17.27 %, as published) |
| 🚰 Drinking water | `water_access` | weighted by households (94.0 %) |
| 🌐 Internet at home | `household_internet_access` | governorate-level only: no delegation leaderboard (40.4 %, as published) |
| 🏛️ Protected monuments | `protected_monuments` | sum of placed monuments (919 of 929 on the INP list) |

Rates use the same census weights as the delegation values (computed in `pipeline/process/ins_rgph_thematic.py`,
level `national`, unit `TN`). Governorate values come from the admin1 files; delegation leaderboards from
`explorer.json`. Units without a value are listed last, unranked.

### City view: comparison with Tunisia, standout, ages
- **Age bands** (`age_0_14_share`, `age_15_59_share`, `age_60_plus_share`, `pipeline/process/ins_rgph.py`): exact census
  2024 counts by 5-year age group and secteur, summed per COD-AB delegation / governorate / country
  (national 22.8 % / 60.3 % / 16.9 %). Hexes carry their delegation's shares. Shown in the Population view.
- **Ranks**: among the delegations with a value, 1 = highest, equal values share a rank. Medals (🥇🥈🥉) only for
  yield scores (higher = better); indicators get a plain "rank r/n from the highest".
- **Compared with Tunisia**: the rates of `national.json` that have delegation values (unemployment, graduates,
  illiteracy, drinking water), difference in percentage points.
- **Standout**: among those rates and the three age bands, the one with the largest |delegation − national| /
  standard deviation across the 264 delegations. Deterministic; the method is shown under the callout.
- **Age pictogram**: 20 figures, one per 5 % of residents (largest-remainder rounding so they add up to 20).

