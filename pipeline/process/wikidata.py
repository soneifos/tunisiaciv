"""Wikidata (CC0) -> heritage / religious-heritage counts per unit, Wonders and Great People markers.

Outputs
  data/processed/wikidata_sites.parquet   one row per item: kind (heritage|religious|wonder), names, lon/lat, unit ids
  data/processed/wikidata_people.parquet  deceased people born in Tunisia, placed at their birthplace
  data/processed/wikidata__<level>.parquet heritage_sites, historic_religious_sites (counts of Wikidata items)

Counts measure what Wikidata documents, not an official inventory (noted in provenance).
"""
import datetime as dt
import json
import re

import geopandas as gpd
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units

SOURCE_ID = "wikidata"
# Great People leaves out *modern* political office-holders (project decision, 2026-12-08): anyone with an
# occupation or a position held that is, or descends from, one of these classes, and who died in or after
# MODERN_FROM (i.e. was alive after independence in 1956). Death year is used because Wikidata rarely dates
# occupations; it keeps e.g. Hannibal, Ibn Khaldoun and the beys who died before 1957.
MODERN_FROM = 1957
POLITICAL = {"Q82955": "politician", "Q48352": "head of state", "Q116": "monarch",
             "Q2285706": "head of government", "Q4175034": "legislator"}
POINT_RE = re.compile(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)")
WD = "http://www.wikidata.org/entity/"


def parse_point(wkt: str) -> tuple[float, float] | None:
    m = POINT_RE.fullmatch(wkt.strip())
    return (float(m.group(1)), float(m.group(2))) if m else None


def year_of(v) -> int | None:
    """Wikidata xsd:dateTime ('-0246-01-01T00:00:00Z', '1903-08-03T...') -> signed year."""
    m = re.match(r"^(-?)(\d+)-", v) if isinstance(v, str) else None
    return (-1 if m.group(1) else 1) * int(m.group(2)) if m else None


def items(rows: list[dict], extra: tuple[str, ...] = ()) -> pd.DataFrame:
    """SPARQL bindings -> one row per item (first valid coordinate wins; label fallbacks fr->en->ar)."""
    out = {}
    for r in rows:
        qid = r["item"]["value"].removeprefix(WD)
        pt = parse_point(r["coord"]["value"])
        if qid in out or pt is None:
            continue
        v = {k: r[k]["value"] for k in ("fr", "ar", "en", *extra) if k in r}
        out[qid] = {"qid": qid, "lon": pt[0], "lat": pt[1],
                    "name_fr": v.get("fr") or v.get("en") or v.get("ar"), "name_ar": v.get("ar"),
                    "sitelinks": int(r.get("sitelinks", {}).get("value", 0)),
                    **{k: v.get(k) for k in extra}}
    return pd.DataFrame(list(out.values()))


def political_people(roles: list[dict], ancestors: list[dict]) -> set[str]:
    """QIDs of people holding any role whose class ancestors include a POLITICAL class."""
    qid = lambda b, k: b[k]["value"].removeprefix(WD)  # noqa: E731
    political_roles = {qid(a, "role") for a in ancestors if qid(a, "anc") in POLITICAL}
    return {qid(r, "item") for r in roles if qid(r, "role") in political_roles}


def modern_political(qids: pd.Series, death_years: pd.Series, political: set[str]) -> pd.Series:
    """True for people with a political role who died in or after MODERN_FROM (unknown death year: kept)."""
    return qids.isin(political) & (death_years >= MODERN_FROM)


def wonders(rows: list[dict]) -> pd.DataFrame:
    """UNESCO components -> one marker per inscribed property (P757 id without component suffix; 'bis'
    extensions merged into their base id), keeping the best-documented item."""
    df = items(rows, ("whs",))
    df = df[~df.whs.str.contains("-")].assign(whs=df.whs.str.replace("bis", "", regex=False))
    return df.sort_values("sitelinks", ascending=False).drop_duplicates("whs").sort_values("whs")


def locate(df: pd.DataFrame) -> pd.DataFrame:
    """Attach deleg_id / gov_id (inner: points outside Tunisia are dropped) and hex_id."""
    g = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df.lon, df.lat), crs="EPSG:4326")
    deleg = load_units("admin2")[["unit_id", "gov_id", "geometry"]].rename(columns={"unit_id": "deleg_id"})
    hexes = load_units("h3_land")[["unit_id", "geometry"]].rename(columns={"unit_id": "hex_id"})
    g = gpd.sjoin(g, deleg, predicate="within", how="inner").drop(columns="index_right")
    g = gpd.sjoin(g, hexes, predicate="within", how="left").drop(columns="index_right")
    return pd.DataFrame(g.drop(columns="geometry")).drop_duplicates([c for c in ("qid", "kind") if c in g])


def main() -> None:
    raw = RAW / SOURCE_ID
    load = lambda n: json.loads((raw / f"{n}.json").read_text())  # noqa: E731
    year = dt.date.fromtimestamp((raw / "heritage.json").stat().st_mtime).year

    rel = items(load("religious"), ("kind",)).assign(kind="religious")
    her = items(load("heritage")).assign(kind="heritage")
    her = her[~her.qid.isin(rel.qid)]  # a designated mosque counts once, as religious heritage
    won = wonders(load("unesco")).assign(kind="wonder").drop(columns="whs")
    sites = locate(pd.concat([her, rel, won], ignore_index=True).drop_duplicates(["qid", "kind"]))
    sites.to_parquet(PROCESSED / "wikidata_sites.parquet", index=False)
    print("  sites:", sites.kind.value_counts().to_dict())

    ppl = items(load("people"), ("birth", "death", "place"))
    ppl = ppl.assign(birth_year=ppl.birth.map(year_of), death_year=ppl.death.map(year_of),
                     place=ppl.place.str.removeprefix(WD))
    out = modern_political(ppl.qid, ppl.death_year, political_people(load("people_roles"), load("role_ancestors")))
    print(f"  people: {int(out.sum())} modern political office-holders (died >= {MODERN_FROM}) left out")
    ppl = locate(ppl[ppl.name_fr.notna() & ~out].drop(columns=["birth", "death"]))
    ppl.to_parquet(PROCESSED / "wikidata_people.parquet", index=False)
    print(f"  people: {len(ppl)} (deceased, born in Tunisia, not modern political office-holders)")

    keys = {"admin2": "deleg_id", "admin1": "gov_id", "h3": "hex_id"}
    for level, units_name in [("admin2", "admin2"), ("admin1", "admin1"), ("h3", "h3_land")]:
        w = load_units(units_name)[["unit_id"]].copy()
        for kind, col in [("heritage", "heritage_sites"), ("religious", "historic_religious_sites")]:
            n = sites[sites.kind == kind].groupby(keys[level]).size()
            w[col] = w.unit_id.map(n).fillna(0)
        write_metrics(to_long(w, {"heritage_sites": "heritage_sites",
                                  "historic_religious_sites": "historic_religious_sites"}, year, SOURCE_ID),
                      SOURCE_ID, level)


if __name__ == "__main__":
    main()
