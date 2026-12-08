"""Access to services: population-weighted straight-line distance (km) to the nearest OSM facility.

WorldPop 2024 (100 m) is summed to ~1 km cells (10x10 pixels); each populated cell is linked to its
delegation and hex, and gets the distance from its centre to the nearest hospital / pharmacy / school
(UTM 32N metres). A unit's value = mean distance over its cells weighted by WorldPop people, i.e.
"how far, on average, residents live from the nearest mapped facility". WorldPop is only used as
relative weights inside a unit. Distances are as the crow flies, not travel time, and only mapped
facilities count (OSM is incomplete — see osm notes). Units without populated cells stay null.
"""
import geopandas as gpd
import h3
import numpy as np
import pandas as pd
import rasterio
from shapely import STRtree, points

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units

TARGETS = {"hospital": "dist_hospital", "pharmacy": "dist_pharmacy", "school": "dist_school"}
UTM = "EPSG:32632"
F = 10


def populated_cells() -> gpd.GeoDataFrame:
    with rasterio.open(RAW / "worldpop" / "tun_pop_2024_CN_100m_R2025A_v1.tif") as s:
        a = s.read(1)
        tr = s.transform
    a = np.where(a < 0, 0, a)
    h, w = a.shape[0] // F, a.shape[1] // F
    agg = a[:h * F, :w * F].reshape(h, F, w, F).sum(axis=(1, 3))
    rows, cols = np.nonzero(agg > 0)
    lon = tr.c + (cols * F + F / 2) * tr.a
    lat = tr.f + (rows * F + F / 2) * tr.e
    g = gpd.GeoDataFrame({"w": agg[rows, cols], "lon": lon, "lat": lat},
                         geometry=points(lon, lat), crs="EPSG:4326")
    return g


def main() -> None:
    cells = populated_cells()
    deleg = load_units("admin2")[["unit_id", "gov_id", "geometry"]].rename(columns={"unit_id": "deleg_id"})
    cells = gpd.sjoin(cells, deleg, predicate="within", how="inner").drop(columns="index_right")
    cells["hex_id"] = [h3.latlng_to_cell(la, lo, 6) for la, lo in zip(cells.lat, cells.lon)]
    xy = cells.to_crs(UTM).geometry
    poi = pd.read_parquet(PROCESSED / "osm_pois.parquet")
    print(f"  populated 1 km cells: {len(cells):,}")
    for cat, metric in TARGETS.items():
        p = poi[poi.category == cat]
        pg = gpd.GeoSeries(points(p.lon, p.lat), crs="EPSG:4326").to_crs(UTM)
        tree = STRtree(pg.values)
        idx = tree.nearest(xy.values)
        cells[metric] = xy.distance(gpd.GeoSeries(pg.values[idx], index=xy.index, crs=UTM)).values / 1000
        print(f"  {metric}: {len(p)} facilities, weighted national mean "
              f"{np.average(cells[metric], weights=cells.w):.1f} km, max {cells[metric].max():.0f} km")

    hexes = set(load_units("h3").unit_id)
    for level, key, ids in [("admin2", "deleg_id", deleg.deleg_id), ("admin1", "gov_id", load_units("admin1").unit_id),
                            ("h3", "hex_id", pd.Series(sorted(hexes)))]:
        c = cells[cells[key].isin(set(ids))]
        wsum = c.groupby(key).w.sum()
        out = pd.DataFrame({"unit_id": ids.values})
        for metric in TARGETS.values():
            out[metric] = out.unit_id.map((c[metric] * c.w).groupby(c[key]).sum() / wsum)
        year = 2000 + int(sorted((RAW / "osm").glob("tunisia-*.osm.pbf"))[-1].name[8:10])
        write_metrics(to_long(out, {m: m for m in TARGETS.values()}, year, "osm_access"), "osm_access", level)


if __name__ == "__main__":
    main()
