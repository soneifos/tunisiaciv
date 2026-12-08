"""Rule-based Civ terrain type per hex, from DEM + WorldCover + CHIRPS (+ sea share).

Rules are applied in order; the first match wins. Thresholds were set by inspecting known places
(Chott el Djerid, Tozeur/Nefta/Kebili oases, Kroumirie, Chambi, Cap Bon, Sebkha Sidi El Hani...)
and are documented in docs/CIV_MAPPING.md. A hex missing any input gets terrain = None ("no data").
"""
import pandas as pd

TERRAINS = ["lake", "coast", "salt_flat", "oasis", "mountains", "forest", "desert", "hills", "grassland",
            "plains"]
LABELS = {
    "lake": {"fr": "Lac / sebkha", "ar": "بحيرة / سبخة", "en": "Lake / sebkha"},
    "coast": {"fr": "Côte", "ar": "ساحل", "en": "Coast"},
    "salt_flat": {"fr": "Chott (salé)", "ar": "شط", "en": "Salt flat"},
    "oasis": {"fr": "Oasis", "ar": "واحة", "en": "Oasis"},
    "mountains": {"fr": "Montagnes", "ar": "جبال", "en": "Mountains"},
    "desert": {"fr": "Désert", "ar": "صحراء", "en": "Desert"},
    "hills": {"fr": "Collines", "ar": "تلال", "en": "Hills"},
    "forest": {"fr": "Forêt", "ar": "غابة", "en": "Forest"},
    "grassland": {"fr": "Prairie", "ar": "مرج", "en": "Grassland"},
    "plains": {"fr": "Plaines", "ar": "سهول", "en": "Plains"},
}
REQUIRED = ["water_share", "wetland_share", "sea_share", "bare_share", "slope_mean", "elevation_mean",
            "rainfall_annual", "tree_share"]
RULES = [
    ("lake", lambda r: r["water_share"] + r["wetland_share"] >= 0.4),
    ("coast", lambda r: r["sea_share"] >= 0.3),
    ("salt_flat", lambda r: r["bare_share"] >= 0.8 and r["slope_mean"] < 0.3 and r["elevation_mean"] < 60),
    ("oasis", lambda r: r["rainfall_annual"] < 200 and r["tree_share"] >= 0.12),
    ("mountains", lambda r: r["slope_mean"] >= 9 or (r["elevation_mean"] >= 700 and r["slope_mean"] >= 5)),
    ("forest", lambda r: r["tree_share"] >= 0.35),
    ("desert", lambda r: r["bare_share"] >= 0.6),
    ("hills", lambda r: r["elevation_mean"] >= 400 or r["slope_mean"] >= 4),
    ("grassland", lambda r: r["rainfall_annual"] >= 400),
    ("plains", lambda r: True),
]


def classify(wide: pd.DataFrame) -> pd.Series:
    """wide: one row per hex (index unit_id) with REQUIRED columns -> terrain code (or None)."""
    out = {}
    for uid, row in wide[REQUIRED].iterrows():
        r = row.to_dict()
        if any(pd.isna(v) for v in r.values()):
            out[uid] = None
            continue
        out[uid] = next(t for t, rule in RULES if rule(r))
    return pd.Series(out, dtype=object).reindex(wide.index)
