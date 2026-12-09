"""Main roads, railways and stations for the map -> web/public/data/geo/transport.json (decoration, no metric).

From data/processed/osm_transport_*.parquet (pipeline/process/osm_transport.py). Lines are merged per kind,
simplified and rounded to 1e-4 degree (about 10 m); stations keep their French and Arabic names.
{"lines": FeatureCollection (properties.k = motorway|trunk|primary|rail|light_rail),
 "stations": [[name_fr, name_ar, lon, lat, deleg_id], ...]}
"""
import json
import re

import pandas as pd
import geopandas as gpd
from shapely import line_merge, set_precision
from shapely.geometry import mapping
from shapely.ops import unary_union

from pipeline.common.paths import PROCESSED, WEB_DATA

TOLERANCE = {"motorway": 0.0008, "trunk": 0.0008, "primary": 0.0012, "rail": 0.0008, "light_rail": 0.0004}
MAX_BYTES = 2_000_000
ARABIC = re.compile(r"[؀-ۿ]")


def txt(v) -> str | None:
    return None if v is None or pd.isna(v) or not str(v).strip() else str(v).strip()


def names(r) -> tuple[str | None, str | None]:
    """French and Arabic names; the plain name fills the one whose script it is written in."""
    fr, ar, name = txt(r.name_fr), txt(r.name_ar), txt(r.name)
    if name and ARABIC.search(name):
        ar = ar or name
    elif name:
        fr = fr or name
    return fr, ar


def main() -> None:
    lines = gpd.read_parquet(PROCESSED / "osm_transport_lines.parquet")
    feats = []
    for k, tol in TOLERANCE.items():
        g = line_merge(unary_union(lines[lines.kind == k].geometry.values))
        g = set_precision(g.simplify(tol, preserve_topology=False), 1e-4)
        feats.append({"type": "Feature", "properties": {"k": k}, "geometry": mapping(g)})
    st = pd.read_parquet(PROCESSED / "osm_transport_stations.parquet")
    stations = [[*names(r), round(r.lon, 4), round(r.lat, 4), txt(r.deleg_id)] for r in st.itertuples()]
    p = WEB_DATA / "geo" / "transport.json"
    p.write_text(json.dumps({"lines": {"type": "FeatureCollection", "features": feats}, "stations": stations},
                            separators=(",", ":"), ensure_ascii=False))
    size = p.stat().st_size
    print(f"  geo/transport.json: {size / 1e3:.0f} kB ({len(stations)} stations, "
          f"{sum(1 for s in stations if not s[0] and not s[1])} without a name)")
    assert size < MAX_BYTES, f"transport.json is {size} bytes"


if __name__ == "__main__":
    main()
