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
