"""H3 resolution-6 grid over Tunisia ("Civ tiles").

Every cell that overlaps a delegation is kept (coastal and island cells included); each cell stores the
delegation (admin2) and governorate (admin1) it overlaps most, plus `land_frac` (share of the hex on land).
Hex geometries are NOT clipped: raster stats over a coastal hex include sea pixels where the raster has
them (sums are unaffected, shares are computed per land area where documented).
"""
import geopandas as gpd
import h3
import pandas as pd
from shapely.geometry import Polygon

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.units import H3_RES, load_units, units_path

SOURCE_ID = "h3grid"
EA = "ESRI:102022"  # Africa Albers equal-area


def hex_polygon(cell: str) -> Polygon:
    return Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(cell)])


def main() -> None:
    deleg = load_units("admin2")
    cells = set()
    for geom in deleg.geometry:
        cells |= set(h3.h3shape_to_cells_experimental(h3.geo_to_h3shape(geom), H3_RES, contain="overlap"))
    hexes = gpd.GeoDataFrame({"unit_id": sorted(cells)},
                             geometry=[hex_polygon(c) for c in sorted(cells)], crs="EPSG:4326")

    # overlap of every hex with every delegation, in equal-area metres
    ov = gpd.overlay(hexes.to_crs(EA), deleg[["unit_id", "gov_id", "geometry"]]
                     .rename(columns={"unit_id": "deleg_id"}).to_crs(EA), how="intersection")
    ov["a"] = ov.area
    ov = ov[ov.a > 0]
    best = ov.sort_values("a", ascending=False).drop_duplicates("unit_id")[["unit_id", "deleg_id", "gov_id"]]
    land = ov.groupby("unit_id")["a"].sum().rename("land_m2")
    hexes = hexes.merge(best, on="unit_id", how="inner").merge(land, on="unit_id")
    hexes["hex_km2"] = hexes.to_crs(EA).area / 1e6
    hexes["land_km2"] = hexes.land_m2 / 1e6
    hexes["land_frac"] = (hexes.land_km2 / hexes.hex_km2).clip(upper=1)
    # names for tooltips come from the parent delegation
    names = deleg.set_index("unit_id")[["name_fr", "name_ar"]]
    hexes["name_fr"] = hexes.deleg_id.map(names.name_fr)
    hexes["name_ar"] = hexes.deleg_id.map(names.name_ar)
    hexes = hexes.drop(columns="land_m2")

    # the overlay pieces are kept: they are the exact hex x delegation split used for dasymetric mapping
    ov[["unit_id", "deleg_id", "gov_id", "a", "geometry"]].to_crs("EPSG:4326").to_parquet(
        units_path("h3_x_admin2"))
    hexes.to_parquet(units_path("h3"))
    # land part of each hex (hex ∩ Tunisia), used for raster zonal stats so sea pixels never count
    land_geom = ov[["unit_id", "geometry"]].dissolve("unit_id").to_crs("EPSG:4326").reset_index()
    hexes[["unit_id"]].merge(land_geom, on="unit_id").pipe(gpd.GeoDataFrame, crs="EPSG:4326").to_parquet(
        units_path("h3_land"))
    print(f"  h3 res {H3_RES}: {len(hexes)} hexes, delegations covered: {hexes.deleg_id.nunique()}/"
          f"{len(deleg)}, land {hexes.land_km2.sum():,.0f} km2 (delegations {deleg.area_km2.sum():,.0f})")
    missing = set(deleg.unit_id) - set(ov.deleg_id)
    assert not missing, f"delegations without any hex overlap: {missing}"
    write_metrics(to_long(pd.DataFrame(hexes), {"land_km2": "area_km2", "land_frac": "land_frac"},
                          2024, SOURCE_ID), SOURCE_ID, "h3")


if __name__ == "__main__":
    main()
