"""CHELSA v2.1 bioclim 1981-2010 -> temperature normals (°C) per unit.

Raw values are K*10 (scale 0.1, offset -273.15 in the file metadata).
bio1 -> temp_mean_annual, bio5 -> temp_max_warmest_month, bio6 -> temp_min_coldest_month.
"""
import pandas as pd
import rasterio

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW
from pipeline.common.zonal import zonal_levels

SOURCE_ID = "chelsa"
YEAR = 2010
VARS = {"bio1": "temp_mean_annual", "bio5": "temp_max_warmest_month", "bio6": "temp_min_coldest_month"}


def to_celsius(var: str) -> str:
    out = INTERIM / f"chelsa_{var}_celsius.tif"
    with rasterio.open(RAW / SOURCE_ID / f"CHELSA_{var}_1981-2010_tun.tif") as s:
        a = s.read(1).astype("float32") * 0.1 - 273.15
        prof = s.profile | {"dtype": "float32", "nodata": None}
    with rasterio.open(out, "w", **prof) as d:
        d.write(a, 1)
    return str(out)


def main() -> None:
    per_level = {}
    for var, metric in VARS.items():
        for level, df in zonal_levels(to_celsius(var), ["mean"]).items():
            per_level.setdefault(level, []).append(to_long(df, {"mean": metric}, YEAR, SOURCE_ID))
    for level, parts in per_level.items():
        write_metrics(pd.concat(parts, ignore_index=True), SOURCE_ID, level)


if __name__ == "__main__":
    main()
