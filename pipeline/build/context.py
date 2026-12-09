"""Map background: neighbouring land and sea depth bands around Tunisia -> web/public/data/geo/context.json.

Natural Earth 1:10m (public domain), clipped to the map's pan limits and simplified. Decoration only:
no metric is computed from it. Features carry `k`:
  land    neighbouring countries + Tunisia (COD-AB), drawn under the hexagons
  d200 … d4000  sea deeper than 200, 1000, 2000, 3000, 4000 m (each band covers the deeper ones)
"""
import json

import geopandas as gpd
from shapely import clip_by_rect, set_precision
from shapely.geometry import mapping
from shapely.ops import unary_union

from pipeline.common.paths import RAW, WEB_DATA

BBOX = (2.5, 26.5, 17.0, 41.0)  # also the map's maxBounds (web/src/main.ts)
GAP = 0.03  # degrees: closes slivers between Natural Earth borders and COD-AB along land borders
BANDS = {"d200": "K_200", "d1000": "J_1000", "d2000": "I_2000", "d3000": "H_3000", "d4000": "G_4000"}


def clean(geom, tol):
    g = clip_by_rect(geom, *BBOX).simplify(tol, preserve_topology=True)
    return set_precision(g, 1e-4)


def main() -> None:
    ne = RAW / "natural_earth"
    countries = gpd.read_file(ne / "ne_10m_admin_0_countries" / "ne_10m_admin_0_countries.shp")
    tun = unary_union(gpd.read_file(RAW / "cod_ab" / "tun_admin0.geojson").to_crs(4326).geometry)
    box = gpd.GeoSeries.from_xy([BBOX[0], BBOX[2]], [BBOX[1], BBOX[3]]).total_bounds
    near = countries[(countries.ADM0_A3 != "TUN") & countries.intersects(
        gpd.GeoSeries.from_wkt([f"POLYGON(({box[0]} {box[1]},{box[2]} {box[1]},{box[2]} {box[3]},{box[0]} {box[3]},{box[0]} {box[1]}))"]).iloc[0])]
    neighbours = unary_union(near.geometry.values)
    # fill the thin gaps between the two border datasets, only where both are within GAP of each other
    gapfill = neighbours.buffer(GAP).intersection(tun.buffer(GAP))
    land = unary_union([neighbours, gapfill, tun])
    feats = [{"type": "Feature", "properties": {"k": "land"}, "geometry": mapping(clean(land, 0.004))}]
    for k, name in BANDS.items():
        b = gpd.read_file(ne / "ne_10m_bathymetry_all" / f"ne_10m_bathymetry_{name}.shp")
        g = clean(unary_union(b.geometry.values), 0.01)
        if not g.is_empty:
            feats.append({"type": "Feature", "properties": {"k": k}, "geometry": mapping(g)})
    p = WEB_DATA / "geo" / "context.json"
    p.write_text(json.dumps({"type": "FeatureCollection", "bbox": BBOX, "features": feats}, separators=(",", ":")))
    print(f"  geo/context.json: {p.stat().st_size / 1e3:.0f} kB ({', '.join(f['properties']['k'] for f in feats)}; "
          f"neighbours: {', '.join(sorted(near.ADM0_A3))})")


if __name__ == "__main__":
    main()
