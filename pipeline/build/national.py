"""National figures for the web app's top bar and its national reports -> web/public/data/national.json.

Each item: the national value (same weights as the delegation values, computed in the processors), the value of
each governorate (for the leaderboards; delegation leaderboards use explorer.json), a few related national
figures, and where it comes from. Labels, periods and methods are those of config/metrics.yaml.
"""
import pandas as pd

from pipeline.build.web import write_json
from pipeline.common.paths import CENSUS_2024_TOTAL as CENSUS_TOTAL
from pipeline.common.paths import PROCESSED, load_yaml

# id, icon, metric shown, source of the values, lens and advisor opened from the report, related national figures
ITEMS = [
    {"id": "population", "icon": "👥", "metric": "population", "source_id": "ins_rgph", "lens": "population",
     "advisor": None, "extra": []},
    {"id": "unemployment", "icon": "💼", "metric": "unemployment_rate", "source_id": "ins_rgph_thematic",
     "lens": "jobs", "advisor": "econ",
     "extra": ["unemployed", "labour_force", "unemployment_rate_women", "unemployment_rate_men", "participation_rate"]},
    {"id": "graduates", "icon": "🎓", "metric": "higher_education_share", "count": "graduates",
     "source_id": "ins_rgph_thematic", "lens": "education", "advisor": "edu", "extra": []},
    {"id": "illiteracy", "icon": "📖", "metric": "illiteracy_rate", "source_id": "ins_rgph_thematic",
     "lens": "education", "advisor": "edu", "extra": ["illiteracy_rate_women"]},
    {"id": "water", "icon": "🚰", "metric": "water_access", "source_id": "ins_rgph_thematic", "lens": "amenities",
     "advisor": "water", "extra": ["sewage_access", "electricity_access"]},
    {"id": "internet", "icon": "🌐", "metric": "household_internet_access", "source_id": "ins_rgph_thematic",
     "lens": "internet", "advisor": "edu", "extra": ["household_computer"]},
    {"id": "monuments", "icon": "🏛️", "metric": "protected_monuments", "source_id": "inp_monuments",
     "lens": "culture", "advisor": "culture", "extra": []},
]
# counts that are summed (the others are rates computed with census weights in the processor)
SUMMED = {"population", "protected_monuments"}


def values(source_id: str, level: str) -> pd.DataFrame:
    d = pd.read_parquet(PROCESSED / f"{source_id}__{level}.parquet")
    return d.pivot(index="unit_id", columns="metric", values="value")


def r(v: float) -> float:
    return round(float(v), 6)


def main() -> None:
    metrics = load_yaml("metrics.yaml")["metrics"]
    nat = values("ins_rgph_thematic", "national").loc["TN"]
    out = []
    for it in ITEMS:
        m = it["metric"]
        a1, a2 = values(it["source_id"], "admin1")[m], values(it["source_id"], "admin2")[m]
        value = a2.sum() if m in SUMMED else nat[m]
        if m == "population":
            assert value == CENSUS_TOTAL, f"population {value} != census {CENSUS_TOTAL}"
        if m in SUMMED:
            assert abs(a1.sum() - value) < 1e-6, f"{m}: governorates {a1.sum()} != delegations {value}"
        assert a1.notna().all() and len(a1) == 24, f"{m}: governorate values missing"
        gov_only = metrics[m].get("by_level", {}).get("admin2", {}).get("from_level") == "admin1"
        out.append({k: it[k] for k in ("id", "icon", "metric", "source_id", "lens", "advisor")} | {
            "value": r(value), "count": r(nat[it["count"]]) if "count" in it else None,
            "extra": {x: r(nat[x]) for x in it["extra"]}, "gov_only": gov_only,
            "gov": {g: r(v) for g, v in a1.items()},
        })
        print(f"  {it['id']:<12} {value:,.4f}  (24 governorates{', governorate values only' if gov_only else ''})")
    # national age structure (city view: compared with each delegation's)
    ages = values("ins_rgph", "national").loc["TN"]
    assert ages["population"] == CENSUS_TOTAL
    age = {m: r(ages[m]) for m in ("age_0_14_share", "age_15_59_share", "age_60_plus_share")}
    assert abs(sum(age.values()) - 1) < 1e-5, age
    write_json("national.json", {"items": out, "ages": age, "note": "national values: same weights as the delegation values "
               "(see config/metrics.yaml); counts are sums of the delegations"})


if __name__ == "__main__":
    main()
