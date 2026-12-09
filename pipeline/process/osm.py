"""OpenStreetMap (Geofabrik extract) -> points of interest, counts, rates and industrial land per unit.

Outputs
  data/processed/osm_pois.parquet     one row per POI: category, names, lon/lat, delegation, hex
  data/processed/osm_places.parquet   place=city/town nodes (labels + City View)
  data/processed/osm__<level>.parquet metrics (counts, per-1,000-resident rates, industrial share)

Counts reflect what is *mapped* in OSM, which is incomplete in places (noted in the UI/provenance).
Rates per 1,000 residents are null for hexes with fewer than MIN_POP residents (not meaningful there).
"""
import glob
import re

import geopandas as gpd
import pandas as pd
import pyogrio

from pipeline.common.metrics import read_metrics, to_long, write_metrics
from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units

SOURCE_ID = "osm"
MIN_POP = 100
EA = "ESRI:102022"

# category -> list of (key, allowed values); a feature matches if any rule matches
CATEGORIES = {
    "hospital": [("amenity", {"hospital"}), ("healthcare", {"hospital"})],
    "clinic": [("amenity", {"clinic", "doctors"}), ("healthcare", {"clinic", "centre", "doctor"})],
    "pharmacy": [("amenity", {"pharmacy"}), ("healthcare", {"pharmacy"})],
    "school": [("amenity", {"school"})],
    "university": [("amenity", {"university", "college"})],
    "train_station": [("railway", {"station", "halt"})],
    "bus_station": [("amenity", {"bus_station"})],  # includes louage stations when tagged so
    "port": [("landuse", {"port"}), ("industrial", {"port"}), ("harbour", {"yes"})],
    "airport": [("aeroway", {"aerodrome"})],
    "hotel": [("tourism", {"hotel", "motel"})],
    "museum": [("tourism", {"museum"})],
    "theatre_cinema": [("amenity", {"theatre", "cinema", "arts_centre"})],
    "place_of_worship": [("amenity", {"place_of_worship"})],
    "marketplace": [("amenity", {"marketplace"})],
    "mine_quarry": [("landuse", {"quarry"}), ("industrial", {"mine"})],
    "energy_site": [("power", {"plant"}), ("man_made", {"petroleum_well"}),
                    ("industrial", {"oil", "gas", "refinery"})],
}
TAG_RE = re.compile(r'"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"')


def parse_tags(other_tags) -> dict:
    """Parse GDAL's hstore-like other_tags string: "k"=>"v","k2"=>"v2"."""
    if not isinstance(other_tags, str):
        return {}
    return {k.replace('\\"', '"'): v.replace('\\"', '"') for k, v in TAG_RE.findall(other_tags)}


def categories(tags: dict) -> list[str]:
    out = [c for c, rules in CATEGORIES.items() if any(tags.get(k) in vals for k, vals in rules)]
    if "airport" in out and "iata" not in tags:  # only public airports, not airstrips
        out.remove("airport")
    return out


def read_layer(path: str, layer: str) -> gpd.GeoDataFrame:
    g = pyogrio.read_dataframe(path, layer=layer)
    base = [c for c in g.columns if c not in ("geometry", "other_tags", "osm_id", "osm_way_id")]
    rows = []
    for rec, ot in zip(g[base].to_dict("records"), g["other_tags"]):
        t = parse_tags(ot)
        t.update({k: v for k, v in rec.items() if isinstance(v, str)})
        rows.append(t)
    g["tags"] = rows
    g["osm_ref"] = (layer[0] + g["osm_id"].astype(str)) if layer == "points" else \
        g["osm_id"].fillna(g["osm_way_id"]).astype(str).radd("a")
    return g[["osm_ref", "tags", "geometry"]]


def main() -> None:
    pbf = sorted(glob.glob(str(RAW / SOURCE_ID / "tunisia-*.osm.pbf")))[-1]
    snapshot = re.search(r"tunisia-(\d{6})", pbf).group(1)
    year = 2000 + int(snapshot[:2])
    print(f"  snapshot {snapshot}")
    pts, polys = read_layer(pbf, "points"), read_layer(pbf, "multipolygons")

    # --- POIs (polygons reduced to a representative point)
    feats = pd.concat([pts, polys.assign(geometry=polys.geometry.representative_point())], ignore_index=True)
    feats["cats"] = feats.tags.map(categories)
    poi = feats[feats.cats.str.len() > 0].explode("cats").rename(columns={"cats": "category"})
    poi = gpd.GeoDataFrame(poi, geometry="geometry", crs="EPSG:4326")
    poi["name"] = poi.tags.map(lambda t: t.get("name"))
    poi["name_fr"] = poi.tags.map(lambda t: t.get("name:fr"))
    poi["name_ar"] = poi.tags.map(lambda t: t.get("name:ar"))
    deleg = load_units("admin2")[["unit_id", "gov_id", "geometry"]].rename(columns={"unit_id": "deleg_id"})
    hexes = load_units("h3_land")[["unit_id", "geometry"]].rename(columns={"unit_id": "hex_id"})
    poi = gpd.sjoin(poi, deleg, predicate="within", how="inner").drop(columns="index_right")
    poi = gpd.sjoin(poi, hexes, predicate="within", how="left").drop(columns="index_right")
    poi = poi.drop_duplicates(["osm_ref", "category"])
    poi["lon"], poi["lat"] = poi.geometry.x, poi.geometry.y
    out = pd.DataFrame(poi[["osm_ref", "category", "name", "name_fr", "name_ar", "lon", "lat", "deleg_id",
                            "gov_id", "hex_id"]])
    out.to_parquet(PROCESSED / "osm_pois.parquet", index=False)
    print("  POIs in Tunisia:", out.category.value_counts().to_dict())

    # --- places (labels / City View)
    pl = pts[pts.tags.map(lambda t: t.get("place") in ("city", "town"))].copy()
    for k, tag in [("place", "place"), ("name", "name"), ("name_fr", "name:fr"), ("name_ar", "name:ar"),
                   ("population_tag", "population"), ("wikidata", "wikidata")]:
        pl[k] = pl.tags.map(lambda t, tag=tag: t.get(tag))
    pl = gpd.sjoin(pl, deleg, predicate="within", how="inner")
    pl["lon"], pl["lat"] = pl.geometry.x, pl.geometry.y
    pd.DataFrame(pl[["osm_ref", "place", "name", "name_fr", "name_ar", "population_tag", "wikidata", "lon", "lat",
                     "deleg_id"]]).to_parquet(PROCESSED / "osm_places.parquet", index=False)
    print(f"  places: {pl.place.value_counts().to_dict()}")

    # --- industrial land
    ind = polys[polys.tags.map(lambda t: t.get("landuse") == "industrial")].copy()
    ind = gpd.GeoDataFrame(ind, geometry=ind.geometry.make_valid(), crs="EPSG:4326").to_crs(EA)
    ind = gpd.GeoDataFrame(geometry=[ind.union_all()], crs=EA)
    print(f"  industrial landuse: {ind.area.sum() / 1e6:,.1f} km2")

    pop = {"admin2": read_metrics("ins_rgph", "admin2"), "admin1": read_metrics("ins_rgph", "admin1"),
           "h3": read_metrics("worldpop", "h3")}
    keys = {"admin2": "deleg_id", "admin1": "gov_id", "h3": "hex_id"}
    for level, units_name in [("admin2", "admin2"), ("admin1", "admin1"), ("h3", "h3_land")]:
        u = load_units(units_name)[["unit_id", "geometry"]].to_crs(EA)
        w = pd.DataFrame({"unit_id": u.unit_id, "land": u.area})
        counts = out.groupby([keys[level], "category"]).size().unstack(fill_value=0)
        counts = counts.reindex(columns=list(CATEGORIES), fill_value=0)
        w = w.merge(counts, left_on="unit_id", right_index=True, how="left").fillna({c: 0 for c in CATEGORIES})
        inter = gpd.overlay(u, ind, how="intersection")
        w["industrial"] = w.unit_id.map(inter.assign(a=inter.area).groupby("unit_id").a.sum()).fillna(0) / w.land
        p = pop[level].query("metric == 'population'").set_index("unit_id")["value"]
        w["pop"] = w.unit_id.map(p)
        ok = w["pop"] >= (MIN_POP if level == "h3" else 1)
        per = lambda c: (w[c] / w["pop"] * 1000).where(ok)  # noqa: E731
        w["schools_pk"] = per("school")
        w["worship_pk"] = per("place_of_worship")
        w["pharm_pk"] = per("pharmacy")
        w["museums_theatres"] = w.museum + w.theatre_cinema
        w["mines_energy"] = w.mine_quarry + w.energy_site
        cols = {f"{c}": f"osm_count_{c}" for c in CATEGORIES} | {
            "industrial": "industrial_area", "schools_pk": "schools_per_1000",
            "worship_pk": "places_of_worship_density", "pharm_pk": "pharmacies_per_1000",
            "museums_theatres": "museums_theatres", "hotel": "hotels", "mines_energy": "mines_energy_sites"}
        long = pd.concat([to_long(w, {c: m}, year, SOURCE_ID) for c, m in cols.items()], ignore_index=True)
        write_metrics(long, SOURCE_ID, level)


if __name__ == "__main__":
    main()
