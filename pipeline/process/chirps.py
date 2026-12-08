"""CHIRPS v3.0 -> mean annual rainfall 1991-2020 (mm/year) per unit.

Ocean pixels are -9999 (undeclared nodata in the source); a pixel is valid only if valid in all 30 years.
Units with no valid pixel (possible for tiny islands) stay null.
"""
import numpy as np
import rasterio

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW
from pipeline.common.zonal import zonal_levels

SOURCE_ID = "chirps"
YEARS = range(1991, 2021)
NODATA = -9999.0


def normal() -> str:
    out = INTERIM / "chirps_mean_1991_2020_tun.tif"
    stack = []
    for y in YEARS:
        with rasterio.open(RAW / SOURCE_ID / f"chirps-v3.0.{y}_tun.tif") as s:
            stack.append(s.read(1))
            prof = s.profile
    a = np.stack(stack)
    valid = (a > NODATA + 1).all(axis=0)
    m = np.where(valid, a.mean(axis=0), NODATA).astype("float32")
    with rasterio.open(out, "w", **(prof | {"nodata": NODATA})) as d:
        d.write(m, 1)
    return str(out)


def main() -> None:
    r = normal()
    for level, df in zonal_levels(r, ["mean"]).items():
        write_metrics(to_long(df, {"mean": "rainfall_annual"}, 2020, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
