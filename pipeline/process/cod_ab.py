"""COD-AB boundaries -> units__admin1 (24 governorates) and units__admin2 (264 delegations).

See pipeline/common/units.py for the COD-AB level mapping (COD-AB adm2 = governorate, adm3 = delegation).
`ins_code` is the INS numeric code (COD-AB `srcid` without the "TN" prefix), used to join INS tables.
"""
import geopandas as gpd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import RAW
from pipeline.common.units import units_path

SOURCE_ID = "cod_ab"
YEAR = 2022  # COD-AB valid_from 2022-11-15


def _prep(gdf: gpd.GeoDataFrame, lvl: int) -> gpd.GeoDataFrame:
    p = f"adm{lvl}"
    out = gpd.GeoDataFrame({
        "unit_id": gdf[f"{p}_pcode"],
        "name_fr": gdf[f"{p}_name"],
        "name_ar": gdf[f"{p}_name1"],
        "ins_code": gdf[f"{p}_srcid"].str.replace("TN", "", regex=False),
    }, geometry=gdf.geometry.make_valid(), crs=gdf.crs)
    if lvl == 3:
        out["gov_id"] = gdf["adm2_pcode"].values
        out["gov_fr"] = gdf["adm2_name"].values
        out["gov_ar"] = gdf["adm2_name1"].values
    # equal-area projection for areas
    out["area_km2"] = out.to_crs("ESRI:102022").area / 1e6
    return out


def main() -> None:
    src = RAW / SOURCE_ID
    for lvl, level in [(2, "admin1"), (3, "admin2")]:
        g = gpd.read_file(src / f"tun_admin{lvl}.geojson")
        u = _prep(g, lvl)
        assert u.unit_id.is_unique and u.name_fr.notna().all() and u.name_ar.notna().all()
        u.to_parquet(units_path(level))
        print(f"  {level}: {len(u)} units, area {u.area_km2.sum():,.0f} km2")
        write_metrics(to_long(u, {"area_km2": "area_km2"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
