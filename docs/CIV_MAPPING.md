# Civ mapping — real data → game concepts

Each yield is a 0–10 score per unit (hex or delegation), computed from normalized metrics
(percentile rank inside Tunisia, documented weights). Raw values are always kept and shown on hover.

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
Score (0–10) = weighted mean of the **percentile ranks** of the lens metrics, computed separately per level
(delegations among delegations, hexes among hexes). Only metrics that exist are used and the weights
are renormalised; missing metrics are listed in the UI as "pas encore de données". A unit missing any
used metric gets no score (never partially filled). Raw metric views colour by quantiles.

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
