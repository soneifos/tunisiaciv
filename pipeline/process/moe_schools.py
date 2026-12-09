"""Ministry of Education public schools (with GPS) -> schools_per_1000 by delegation, governorate and hex.

Placement of each school:
1. its coordinates, if they fall in Tunisia and in the governorate of its regional education office (CRE);
2. otherwise the delegation named in the list, if that name matches a COD-AB delegation of the CRE's governorate
   (counted for the delegation and governorate, not placed on a hex);
3. otherwise dropped (logged).
Private schools (separate list) have no coordinates and are not counted: the metric is public schools only.
"""
import re

import geopandas as gpd
import pandas as pd

from pipeline.common.metrics import read_metrics, to_long, write_metrics
from pipeline.common.paths import raw_dir
from pipeline.common.units import load_units
from pipeline.process.isie import norm_ar

SOURCE_ID = "moe_schools"
YEAR = 2026  # list updated 2026-03-13
MIN_POP = 100  # hexes with fewer estimated residents get no per-resident value (as for the OSM measures)
COLUMNS = ["cre_no", "cre", "deleg_ar", "name", "type", "lat", "lon"]
# Ministry spellings -> COD-AB delegation names (El Hamma Ouest was split from El Hamma after the COD-AB boundaries)
ALIASES = {"ماجل بن عباس": "ماجل بلعباس", "بمبلة": "بنبلة", "البقالط": "البقالطة", "تونس باب بحر": "باب البحر",
           "الفوار": "فوار", "السبالة": "سبالة أولاد عسكر", "أم العرايس": "أم العرائس", "الحامة الغربية": "الحامة"}


def load_schools() -> pd.DataFrame:
    f = next(raw_dir(SOURCE_ID).glob("etablissement-scolaire-public/*.csv"))
    x = pd.read_csv(f, encoding="utf-8-sig", sep=None, engine="python")
    assert len(x.columns) == len(COLUMNS), x.columns
    x.columns = COLUMNS
    for c in ["lat", "lon"]:
        x[c] = pd.to_numeric(x[c], errors="coerce")  # text such as 36°39'6 or 3650762N -> NaN
    x["cre_gov"] = x.cre.map(cre_governorate)
    return x


def cre_governorate(cre: str) -> str:
    """'تونس 1' -> normalised 'تونس' (Tunis and Sfax have two regional education offices)."""
    return norm_ar(re.sub(r"\s*\d+\s*$", "", str(cre)))


def place(x: pd.DataFrame, deleg: gpd.GeoDataFrame) -> pd.DataFrame:
    """Adds deleg_id (or NaN) and how = point | name | dropped."""
    d = deleg[["unit_id", "name_ar", "gov_ar", "geometry"]].assign(
        gov_key=deleg.gov_ar.map(norm_ar), name_key=deleg.name_ar.map(norm_ar))
    unknown = set(x.cre_gov) - set(d.gov_key)
    assert not unknown, f"CRE names without a governorate: {unknown}"
    pts = gpd.GeoDataFrame(x, geometry=gpd.points_from_xy(x.lon, x.lat), crs=4326)
    j = gpd.sjoin(pts, d[["unit_id", "gov_key", "geometry"]], how="left", predicate="within")
    j = j[~j.index.duplicated()]
    ok = j.unit_id.notna() & (j.gov_key == j.cre_gov)
    by_name = d.drop_duplicates(["gov_key", "name_key"], keep=False).set_index(["gov_key", "name_key"]).unit_id
    names = x.deleg_ar.fillna("").astype(str).str.strip().replace(ALIASES).map(norm_ar)
    named = pd.Series(list(zip(x.cre_gov, names)), index=x.index).map(by_name)
    out = x.copy()
    out["deleg_id"] = j.unit_id.where(ok, named)
    out["how"] = "dropped"
    out.loc[ok, "how"] = "point"
    out.loc[~ok & named.notna(), "how"] = "name"
    return out


def main() -> None:
    deleg = load_units("admin2")
    s = place(load_schools(), deleg)
    print(f"  {len(s)} public schools: {s.how.value_counts().to_dict()}")
    print("  dropped:", s[s.how == "dropped"][["cre", "deleg_ar", "name", "lat", "lon"]].to_string())

    pts = s[s.how == "point"]
    hexes = load_units("h3")[["unit_id", "geometry"]]
    hx = gpd.sjoin(gpd.GeoDataFrame(pts, geometry=gpd.points_from_xy(pts.lon, pts.lat), crs=4326),
                   hexes, how="left", predicate="within")
    placed = s[s.deleg_id.notna()]
    counts = {
        "admin2": placed.groupby("deleg_id").size(),
        "admin1": placed.deleg_id.map(deleg.set_index("unit_id").gov_id).value_counts(),
        "h3": hx.groupby("unit_id").size(),
    }
    pop = {"admin2": read_metrics("ins_rgph", "admin2"), "admin1": read_metrics("ins_rgph", "admin1"),
           "h3": read_metrics("worldpop", "h3")}
    for level, c in counts.items():
        w = pd.DataFrame({"unit_id": load_units(level).unit_id})
        w["n"] = w.unit_id.map(c).fillna(0)
        w["pop"] = w.unit_id.map(pop[level].query("metric == 'population'").set_index("unit_id")["value"])
        w["per_1000"] = (w.n / w["pop"] * 1000).where(w["pop"] >= (MIN_POP if level == "h3" else 1))
        print(f"  {level}: {int(w.n.sum())} schools, {int((w.n == 0).sum())} units without a public school")
        write_metrics(to_long(w, {"per_1000": "schools_per_1000"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
