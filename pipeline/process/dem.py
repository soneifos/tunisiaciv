"""Copernicus DEM GLO-90 -> elevation (mean/min/max) and slope (mean, degrees) per unit.

Tiles are mosaicked over the Tunisia bbox; slope is computed on the 3" grid with latitude-dependent
pixel size (metres). Sea pixels (elevation 0, outside land geometry) are excluded by using land units.
"""
import glob

import numpy as np
import rasterio
from rasterio.merge import merge

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW, TUN_BBOX
from pipeline.common.zonal import zonal_levels

SOURCE_ID = "dem"
YEAR = 2021  # GLO-90 release 2021_1 (acquisitions 2011-2015)


def mosaic() -> tuple[str, str]:
    elev_p, slope_p = INTERIM / "dem_tun.tif", INTERIM / "slope_tun.tif"
    if elev_p.exists() and slope_p.exists():
        return str(elev_p), str(slope_p)
    srcs = [rasterio.open(f) for f in sorted(glob.glob(str(RAW / SOURCE_ID / "*.tif")))]
    arr, tr = merge(srcs, bounds=TUN_BBOX)
    prof = srcs[0].profile | {"height": arr.shape[1], "width": arr.shape[2], "transform": tr, "nodata": None,
                              "compress": "deflate", "tiled": True, "blockxsize": 512, "blockysize": 512}
    for s in srcs:
        s.close()
    z = arr[0].astype("float32")
    lat = tr.f + tr.e * (np.arange(z.shape[0]) + 0.5)
    dy = abs(tr.e) * 110_574.0
    dx = (tr.a * 111_320.0 * np.cos(np.radians(lat)))[:, None]
    gy, gx = np.gradient(z)
    slope = np.degrees(np.arctan(np.hypot(gx / dx, gy / dy))).astype("float32")
    with rasterio.open(elev_p, "w", **prof) as d:
        d.write(z, 1)
    with rasterio.open(slope_p, "w", **prof) as d:
        d.write(slope, 1)
    return str(elev_p), str(slope_p)


def main() -> None:
    elev, slope = mosaic()
    ze = zonal_levels(elev, ["mean", "min", "max"])
    zs = zonal_levels(slope, ["mean"])
    for level in ze:
        df = ze[level].merge(zs[level].rename(columns={"mean": "slope"}), on="unit_id")
        write_metrics(to_long(df, {"mean": "elevation_mean", "min": "elevation_min", "max": "elevation_max",
                                   "slope": "slope_mean"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
