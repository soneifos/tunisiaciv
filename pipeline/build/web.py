"""Build compact web assets into web/public/data/ from data/processed/.

Outputs
  geo/delegations.topo.json   simplified delegation polygons (id, gov id, FR/AR names)
  geo/hexes.json              H3 cells: id, parent delegation index, terrain code
  lenses/<id>.json            per lens/view: score + component metric values per unit (admin2, h3), as arrays
                              aligned on geo/hexes.json: `delegations` (admin2) and `cells` (h3) order
  index.json                  lens/view definitions, metric metadata, terrain legend
  explorer.json               every delegation x (metric, lens score), column arrays for the Explorer panel
  provenance.json             every metric -> source_id, period, level, method; every source -> url, license
Also prints a coverage report (nulls per lens per governorate) and the population sanity check.
"""
import json
from datetime import UTC, datetime

import numpy as np
import pandas as pd
import topojson

from pipeline.build.terrain import LABELS as TERRAIN_LABELS
from pipeline.build.terrain import REQUIRED as TERRAIN_INPUTS
from pipeline.build.terrain import classify
from pipeline.common.paths import CENSUS_2024_TOTAL, PROCESSED, WEB_DATA, load_yaml
from pipeline.common.units import load_units
from pipeline.process.isie import norm_ar

LEVELS = ("admin2", "h3")  # levels shown in the web app (admin1 is kept in data/processed)
MAX_BYTES = 2_000_000
SPARSE_POP = 100  # same threshold as pipeline/process/osm.py MIN_POP
SPARSE_LAND_KM2 = 1  # coastal slivers smaller than one ~1 km population cell (osm_access)


# ---------------------------------------------------------------- metrics + provenance
def metric_meta(name: str, level: str, registry: dict) -> dict:
    m = registry[name]
    lv = m.get("by_level", {}).get(level, {})
    return {"source_id": lv.get("source_id", m.get("source_id")),
            "method": lv.get("method", m.get("method")),
            "estimated": bool(lv.get("estimated", m.get("estimated", False))),
            "from_level": lv.get("from_level")}


def load_level(level: str, registry: dict) -> tuple[pd.DataFrame, dict]:
    """Wide table unit_id x metric with only registered metrics from their registered source."""
    parts, years = [], {}
    for f in sorted(PROCESSED.glob(f"*__{level}.parquet")):
        df = pd.read_parquet(f)
        if "metric" not in df.columns:
            continue
        for name, g in df.groupby("metric"):
            if name not in registry or (level == "h3" and name == "area_km2"):
                continue
            if g.source_id.iloc[0] != metric_meta(name, level, registry)["source_id"]:
                continue
            parts.append(g)
            years[name] = int(g.year.iloc[0])
    long = pd.concat(parts, ignore_index=True)
    dup = long.duplicated(["unit_id", "metric"])
    assert not dup.any(), long[dup]
    return long.pivot(index="unit_id", columns="metric", values="value"), years


def source_registry() -> dict:
    out = {}
    for group in load_yaml("sources.yaml").values():
        out.update(group)
    return out


# ---------------------------------------------------------------- lens scores
def percentile(s: pd.Series, higher_is_better: bool = True) -> pd.Series:
    """0-10 percentile rank within the level; NaN stays NaN."""
    r = s.rank(pct=True, method="average")
    return (r if higher_is_better else 1 - r + 1 / s.notna().sum()) * 10


def component(s: pd.Series, meta: dict) -> pd.Series:
    """0-10 component score of one metric, per its `scale` in metrics.yaml (NaN stays NaN).
    linear / log are anchored at 0 and capped at the 99th percentile of the level, so a unit with
    almost nothing scores near 0 instead of inheriting a rank among ties."""
    scale, hib = meta.get("scale", "percentile"), meta.get("higher_is_better", True)
    if scale == "percentile":
        return percentile(s, hib)
    x = np.log1p(s.clip(lower=0)) if scale == "log" else s.clip(lower=0)
    cap = x.quantile(0.99) or x.max()
    v = (x / cap).clip(upper=1) * 10 if cap else x * 0
    return v if hib else 10 - v


def lens_scores(wide: pd.DataFrame, weights: dict, registry: dict) -> tuple[pd.Series, list, list]:
    avail = [m for m in weights if m in wide.columns]
    missing = [m for m in weights if m not in wide.columns]
    if not avail:
        return pd.Series(np.nan, index=wide.index), avail, missing
    tot = sum(weights[m] for m in avail)
    score = sum(component(wide[m], registry[m]) * weights[m] for m in avail) / tot
    return score, avail, missing  # NaN if any available component is NaN (never partially filled)


# ---------------------------------------------------------------- writers
def rnd(v, nd=4):
    if v is None or (isinstance(v, float) and not np.isfinite(v)):
        return None
    return float(f"{v:.{nd}g}")


def series_dict(s: pd.Series, nd=6) -> dict:
    return {k: rnd(v, nd) for k, v in s.items()}


def series_list(s: pd.Series, order: list, nd=6) -> list:
    """Values aligned on `order` (unit ids are not repeated in every lens file: about half the gzip size)."""
    return [rnd(v, nd) for v in s.reindex(order)]


def write_json(rel: str, obj) -> int:
    p = WEB_DATA / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    p.write_text(txt)
    size = len(txt.encode())
    flag = "  <-- OVER 2 MB" if size > MAX_BYTES else ""
    print(f"  {rel}: {size / 1e3:.0f} kB{flag}")
    return size


def build_geo(deleg) -> None:
    g = deleg[["unit_id", "gov_id", "name_fr", "name_ar", "gov_fr", "gov_ar", "geometry"]].rename(
        columns={"unit_id": "id", "gov_id": "gov"})
    topo = topojson.Topology(g, prequantize=1e5, toposimplify=0.0015, object_name="delegations")
    p = WEB_DATA / "geo" / "delegations.topo.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(topo.to_json())
    print(f"  geo/delegations.topo.json: {p.stat().st_size / 1e3:.0f} kB")


def build_beach() -> None:
    """beach.json: one coastline point per coastal delegation (the browser asks Open-Meteo for it) and the
    coastal hexes with the delegation whose value they show (pipeline/process/coast.py)."""
    pts = pd.read_parquet(PROCESSED / "coast.parquet")
    hx = pd.read_parquet(PROCESSED / "coast_hexes.parquet")
    write_json("beach.json", {"fields": {"points": ["deleg", "lon", "lat", "coast_km"], "hexes": "h3 -> deleg"},
                              "source": "cod_ab (coastline); values: open_meteo (live)",
                              "points": [[r.deleg_id, r.lon, r.lat, r.coast_km] for r in pts.itertuples()],
                              "hexes": dict(zip(hx.unit_id, hx.deleg_id))})


def build_heat_sources() -> None:
    """heat_sources.json: fixed heat sources from a year of FIRMS archive, read by the daily live_firms.py."""
    s = pd.read_parquet(PROCESSED / "nasa_firms_static.parquet")
    write_json("heat_sources.json", {"fields": ["lon", "lat", "detections", "months"], "source_id": "nasa_firms",
                                     "period": "VIIRS NOAA-20, 2025-09 .. 2026-08, NASA type 2 (static land source)",
                                     "sources": s[["lon", "lat", "n", "months"]].values.tolist()})


def build_markers() -> None:
    """markers.json: Wonders (UNESCO), heritage & religious sites, Great People by birthplace, city/town labels.
    Compact arrays; coordinates rounded to ~10 m. Sources: wikidata (CC0), osm (ODbL)."""
    c = lambda v: round(float(v), 4)  # noqa: E731
    txt = lambda v: v if isinstance(v, str) and v else None  # noqa: E731
    sites = pd.read_parquet(PROCESSED / "wikidata_sites.parquet").sort_values("sitelinks", ascending=False)
    people = pd.read_parquet(PROCESSED / "wikidata_people.parquet").sort_values("sitelinks", ascending=False)
    places = pd.read_parquet(PROCESSED / "osm_places.parquet")
    pois = pd.read_parquet(PROCESSED / "osm_pois.parquet")
    res = pois[pois.category.isin(["mine_quarry", "energy_site"])]
    plants = pd.read_parquet(PROCESSED / "industrie_sites.parquet")
    # Governorate seats (for client-side Open-Meteo weather): the OSM place in the governorate whose
    # Arabic name equals the governorate's Arabic name.
    govs = load_units("admin1")
    pg = places.merge(load_units("admin2")[["unit_id", "gov_id"]], left_on="deleg_id", right_on="unit_id")
    pg["k"] = pg.name_ar.fillna("").map(norm_ar)
    capitals = []
    for g in govs.itertuples():
        m = pg[(pg.gov_id == g.unit_id) & (pg.k == norm_ar(g.name_ar))]
        assert len(m) == 1, f"governorate seat of {g.name_fr}: {len(m)} OSM matches"
        r = m.iloc[0]
        capitals.append([g.unit_id, txt(r.name_fr) or r["name"], txt(r.name_ar), c(r.lon), c(r.lat), r.deleg_id])
    births = []
    for (place, lon, lat, did), g in people.groupby(["place", "lon", "lat", "deleg_id"], sort=False):
        births.append([place, c(lon), c(lat), did, [[r.qid, r.name_fr, txt(r.name_ar), None if pd.isna(r.birth_year)
                                                     else int(r.birth_year), None if pd.isna(r.death_year)
                                                     else int(r.death_year)] for r in g.itertuples()]])
    out = {
        "fields": {"wonders": ["qid", "fr", "ar", "lon", "lat", "deleg"],
                   "sites": ["qid", "kind", "fr", "ar", "lon", "lat", "sitelinks", "deleg"],
                   "births": ["place_qid", "lon", "lat", "deleg", "people[qid, fr, ar, birth, death]"],
                   "places": ["fr", "ar", "kind", "lon", "lat", "deleg"],
                   "resources": ["kind (mine|energy|phosphate)", "name", "lon", "lat", "deleg", "source"],
                   "capitals": ["gov", "fr", "ar", "lon", "lat", "deleg"]},
        "sources": {"wonders": "wikidata", "sites": "wikidata", "births": "wikidata", "places": "osm",
                    "resources": "osm, industrie_open_data", "capitals": "osm (weather: open_meteo, live)"},
        "wonders": [[r.qid, r.name_fr, txt(r.name_ar), c(r.lon), c(r.lat), r.deleg_id]
                    for r in sites[sites.kind == "wonder"].itertuples()],
        "sites": [[r.qid, r.kind[0], txt(r.name_fr) or r.qid, txt(r.name_ar), c(r.lon), c(r.lat), int(r.sitelinks), r.deleg_id]
                  for r in sites[sites.kind != "wonder"].itertuples()],
        "births": births,
        "places": [[txt(r.name_fr) or r.name, txt(r.name_ar) or r.name, r.place, c(r.lon), c(r.lat), r.deleg_id]
                   for r in places.itertuples()],
        "resources": [["mine" if r.category == "mine_quarry" else "energy", txt(r.name_fr) or txt(r.name),
                       c(r.lon), c(r.lat), r.deleg_id, "osm"] for r in res.itertuples()]
                     + [["phosphate", r.name, c(r.lon), c(r.lat), r.deleg_id, "industrie_open_data"]
                        for r in plants.itertuples()],
        "capitals": capitals,
    }
    write_json("markers.json", out)
    print(f"  markers: {len(out['wonders'])} wonders, {len(out['sites'])} sites, {len(people)} people at "
          f"{len(births)} birthplaces, {len(out['places'])} places, {len(out['resources'])} resources, {len(capitals)} capitals")


# ---------------------------------------------------------------- main
def main() -> None:
    mcfg = load_yaml("metrics.yaml")
    reg, planned = mcfg["metrics"], mcfg.get("planned", {})
    cfg = load_yaml("lenses.yaml")
    sources = source_registry()
    deleg = load_units("admin2")
    hexes = load_units("h3")

    wide, years = {}, {}
    for level in LEVELS:
        wide[level], years[level] = load_level(level, reg)

    # sanity: population totals
    for level in LEVELS:
        tot = wide[level]["population"].sum()
        ok = abs(tot - CENSUS_2024_TOTAL) < 1
        print(f"  population {level}: {tot:,.0f} vs census {CENSUS_2024_TOTAL:,} -> {'OK' if ok else 'MISMATCH'}")

    # terrain per hex
    terrain = classify(wide["h3"].reindex(columns=TERRAIN_INPUTS))
    print("  terrain:", terrain.value_counts(dropna=False).to_dict())

    # geometry assets
    build_geo(deleg)
    d_index = {u: i for i, u in enumerate(deleg.unit_id)}
    # sparse hexes: per-resident measures are not computed there (null by design, explained in the UI)
    hp = wide["h3"]["population"].reindex(hexes.unit_id)
    sparse = (hp.values < SPARSE_POP) | (hexes.land_km2.values < SPARSE_LAND_KM2)
    print(f"  sparse hexes (< {SPARSE_POP} residents or < {SPARSE_LAND_KM2} km2 land): {int(sparse.sum())}")
    write_json("geo/hexes.json", {"res": 6, "delegations": deleg.unit_id.tolist(),
                                  "sparse_rule": {"min_pop": SPARSE_POP, "min_land_km2": SPARSE_LAND_KM2},
                                  "cells": [[h, d_index[d], terrain.get(h), int(sp)]
                                            for h, d, sp in zip(hexes.unit_id, hexes.deleg_id, sparse)]})
    sparse_ids = set(hexes.unit_id[sparse])
    order = {"admin2": deleg.unit_id.tolist(), "h3": hexes.unit_id.tolist()}  # = hexes.json delegations / cells

    build_markers()
    build_beach()
    build_heat_sources()

    # lenses and views
    index = {"generated": datetime.now(UTC).isoformat(timespec="seconds"), "levels": list(LEVELS),
             "lenses": [], "views": [], "metrics": {}, "terrain": TERRAIN_LABELS,
             "census_total_2024": CENSUS_2024_TOTAL, "planned": planned}
    coverage, hex_cov = {}, {}
    scores_admin2 = {}  # lens id -> delegation score (Explorer)
    gov_of = deleg.set_index("unit_id")["gov_fr"]

    for lid, lens in cfg["lenses"].items():
        if lens.get("live"):  # computed in the browser (web/src/beach.ts); only the definition is published
            assert all(reg[m].get("live") for m in lens["metrics"]), f"lens {lid}: live lens with non-live metrics"
            index["lenses"].append({"id": lid, "label": lens["label"], "icon": lens["icon"], "weights": lens["metrics"],
                                    "available": list(lens["metrics"]), "missing": [], "hold_until_phase": None,
                                    "live": True})
            continue
        if lens.get("client"):  # weights set by the visitor, scored in the browser from explorer.json
            gone = [m for m in lens["metrics"] if m not in wide["admin2"].columns]
            assert not gone, f"lens {lid}: client lens uses metrics not built at admin2: {gone}"
            index["lenses"].append({"id": lid, "label": lens["label"], "icon": lens["icon"], "weights": lens["metrics"],
                                    "available": list(lens["metrics"]), "missing": [], "hold_until_phase": None,
                                    "client": True})
            continue
        out = {"id": lid, "kind": "lens", "levels": {}}
        hold = lens.get("hold_until_phase")
        for level in LEVELS:
            score, avail, missing = lens_scores(wide[level], lens["metrics"], reg)
            if hold:  # built metrics stay available in data/processed but the lens is not published yet
                score, avail, missing = pd.Series(np.nan, index=wide[level].index), [], list(lens["metrics"])
            out["levels"][level] = {"score": series_list(score, order[level], 3) if avail else [],
                                    "metrics": {m: series_list(wide[level][m], order[level]) for m in avail}}
            if level == "admin2":
                coverage[lid] = score[score.isna()].index.tolist() if avail else []
                if avail:
                    scores_admin2[lid] = score
            elif avail:
                nul = set(score[score.isna()].index)
                hex_cov[lid] = (len(nul & sparse_ids), len(nul - sparse_ids))
        unknown = [m for m in missing if m not in planned and not hold]
        assert not unknown, f"lens {lid}: metrics neither built nor planned in metrics.yaml: {unknown}"
        index["lenses"].append({"id": lid, "label": lens["label"], "icon": lens["icon"],
                                "weights": lens["metrics"], "available": avail, "missing": missing,
                                "hold_until_phase": hold})
        write_json(f"lenses/{lid}.json", out)

    for vid, view in cfg["views"].items():
        out = {"id": vid, "kind": "view", "levels": {}}
        for level in LEVELS:
            ms = [m for m in view["metrics"] if m in wide[level].columns]
            out["levels"][level] = {"metrics": {m: series_list(wide[level][m], order[level]) for m in ms}}
            if level == "admin2":
                coverage[vid] = wide[level][ms][wide[level][ms].isna().any(axis=1)].index.tolist()
        if vid == "terrain":
            out["levels"]["h3"]["terrain"] = [terrain.get(h) for h in order["h3"]]
        index["views"].append({"id": vid, "label": view["label"], "icon": view["icon"],
                               "metrics": [m for m in view["metrics"] if m in wide["admin2"].columns]})
        write_json(f"lenses/{vid}.json", out)

    # metric metadata + provenance
    prov = {"generated": index["generated"], "metrics": {}, "sources": {}}
    used_sources = set()
    for name, m in reg.items():
        levels = {lv: metric_meta(name, lv, reg) | {"year": years[lv].get(name)}
                  for lv in LEVELS if name in wide[lv].columns}
        if m.get("live"):  # fetched by the browser per coastal delegation; coastal hexes show their delegation's
            levels = {"admin2": metric_meta(name, "admin2", reg) | {"year": None},
                      "h3": metric_meta(name, "h3", reg) | {"from_level": "admin2", "year": None}}
        if not levels:
            continue
        index["metrics"][name] = {"label": m["label"], "unit": m["unit"], "pct": bool(m.get("pct")),
                                  "scale": m.get("scale", "percentile"),
                                  "higher_is_better": m.get("higher_is_better", True),
                                  "period": m["period"], "levels": levels, "live": bool(m.get("live"))}
        prov["metrics"][name] = {"label": m["label"]["en"], "period": m["period"], "levels": levels}
        used_sources |= {v["source_id"] for v in levels.values()}
    used_sources |= {"wikidata", "osm", "industrie_open_data"}  # markers.json
    used_sources |= {"open_meteo", "open_meteo_air"}  # live weather and air quality fetched by the browser
    used_sources |= {"nasa_firms"}  # live fires (daily GitHub Action)
    used_sources |= {"cod_ab"}  # delegation boundaries and coastline (geo/delegations.topo.json, beach.json)
    used_sources |= {"natural_earth"}  # map background: neighbouring land, sea depth (geo/context.json)
    used_sources |= {"osm_transport"}  # main roads, railways and stations (geo/transport.json)
    for sid in sorted(used_sources):
        s = sources[sid]
        prov["sources"][sid] = {k: (str(s[k]) if s.get(k) is not None else None)
                                for k in ("name", "url", "license", "citation", "accessed", "notes")}
        if not s.get("license") or str(s.get("license")).startswith("TODO"):
            print(f"  WARNING source {sid} has no license recorded")
    write_json("index.json", index)
    # Explorer: one column per metric / lens score, aligned on the delegation order of geo/delegations.topo.json
    units = deleg.unit_id.tolist()
    col = lambda s, nd: [rnd(v, nd) for v in s.reindex(units)]  # noqa: E731
    write_json("explorer.json", {
        "units": units,
        "metrics": {m: col(wide["admin2"][m], 6) for m in index["metrics"]
                    if not reg[m].get("live") and m in wide["admin2"].columns},
        "scores": {lid: col(sc, 3) for lid, sc in scores_admin2.items()}})
    write_json("provenance.json", prov)

    # coverage report (rule 4: never skip regions silently)
    print("  coverage (delegations with null score/values, by governorate):")
    for lid, nulls in coverage.items():
        lens_def = next((x for x in index["lenses"] if x["id"] == lid), None)
        if lens_def is not None and not lens_def["available"]:
            why = (f"held until phase {lens_def['hold_until_phase']}" if lens_def.get("hold_until_phase")
                   else f"needs {', '.join(lens_def['missing'])}")
            print(f"    {lid:11s} NO DATA YET ({why})")
            continue
        by_gov = pd.Series([gov_of[u] for u in nulls]).value_counts().to_dict() if nulls else {}
        hx = f" | hexes null: {hex_cov[lid][0]} sparse (expected), {hex_cov[lid][1]} other" if lid in hex_cov else ""
        print(f"    {lid:11s} {len(nulls)}/{len(deleg)} null {by_gov or ''}{hx}")
    th = wide["h3"]
    print(f"    hexes: {len(th)}, terrain null: {int(terrain.isna().sum())}")


if __name__ == "__main__":
    main()
