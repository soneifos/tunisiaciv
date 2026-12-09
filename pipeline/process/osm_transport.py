"""OpenStreetMap (Geofabrik extract, cached by pipeline/fetch/osm.py) -> main roads, railways and stations.

Map decoration (layer "Routes" / "Rail"); no metric is computed from it.
Outputs
  data/processed/osm_transport_lines.parquet     kind, ref, name, geometry (EPSG:4326)
  data/processed/osm_transport_stations.parquet  name, name_fr, name_ar, lon, lat, deleg_id

Kinds: motorway, trunk, primary (highway=*, no slip roads); rail (railway=rail without a service=* tag, so
sidings, yards and spurs are left out; main, branch and phosphate freight lines are kept); light_rail (Tunis
light metro). Stations: railway=station|halt nodes, except light-rail and subway stops.
"""
import geopandas as gpd
import pandas as pd
import pyogrio

from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units
from pipeline.process.osm import parse_tags

SOURCE_ID = "osm_transport"
ROADS = ("motorway", "trunk", "primary")
EA = "ESRI:102022"


def classify(highway, railway, tags: dict) -> str | None:
    """Kind of a line, or None if it is not drawn."""
    if highway in ROADS:
        return highway
    if railway in ("rail", "light_rail") and "service" not in tags:
        return railway
    return None


def is_station(tags: dict) -> bool:
    return tags.get("railway") in ("station", "halt") and tags.get("station") not in ("light_rail", "subway", "tram")


def main() -> None:
    pbf = sorted((RAW / "osm").glob("tunisia-*.osm.pbf"))[-1]
    lines = pyogrio.read_dataframe(pbf, layer="lines", columns=["osm_id", "name", "highway", "railway", "other_tags"],
                                   where="highway IN ('motorway','trunk','primary') OR railway IN ('rail','light_rail')")
    tags = lines.other_tags.map(parse_tags)
    lines["kind"] = [classify(h, r, t) for h, r, t in zip(lines.highway, lines.railway, tags)]
    lines["ref"] = tags.map(lambda t: t.get("ref"))
    lines = lines[lines.kind.notna()][["kind", "ref", "name", "geometry"]].reset_index(drop=True)
    km = lines.to_crs(EA).length.groupby(lines.kind).sum() / 1e3
    print("  km by kind: " + ", ".join(f"{k} {v:,.0f}" for k, v in km.items()))
    lines.to_parquet(PROCESSED / "osm_transport_lines.parquet", index=False)

    pts = pyogrio.read_dataframe(pbf, layer="points", columns=["osm_id", "name", "other_tags"],
                                 where="other_tags LIKE '%\"railway\"=>%'")
    ptags = pts.other_tags.map(parse_tags)
    st = pts[ptags.map(is_station)].copy()
    st["name_fr"] = ptags[st.index].map(lambda t: t.get("name:fr"))
    st["name_ar"] = ptags[st.index].map(lambda t: t.get("name:ar"))
    st["lon"], st["lat"] = st.geometry.x, st.geometry.y
    deleg = load_units("admin2")[["unit_id", "geometry"]].to_crs(4326)
    st = gpd.sjoin(st.set_crs(4326, allow_override=True), deleg, how="left", predicate="within")
    outside = st.unit_id.isna().sum()
    if outside:
        print(f"  WARNING {outside} stations outside every delegation (kept, no delegation)")
    st = pd.DataFrame(st.rename(columns={"unit_id": "deleg_id"})[["name", "name_fr", "name_ar", "lon", "lat", "deleg_id"]])
    print(f"  stations: {len(st)} ({st.name.isna().sum()} without a name)")
    st.to_parquet(PROCESSED / "osm_transport_stations.parquet", index=False)


if __name__ == "__main__":
    main()
