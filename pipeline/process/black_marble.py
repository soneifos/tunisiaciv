"""NASA Black Marble VNP46A4 annual night lights -> mean radiance per unit (nW·cm⁻²·sr⁻¹).

Layer AllAngle_Composite_Snow_Free: float32 radiance already in physical units (no scale factor in the
file), fill -999.9 (checked on the 2025 tiles). Tiles are 2400x2400 px of 15" on the fixed
Black Marble 10° grid (tile hH vV: west = H*10-180, north = 90-V*10), so the transform is computed from the
tile id rather than trusted from HDF metadata. Unlike the DMSP-like DN product it does not saturate in cities.
"""
import glob
import re

import numpy as np
import rasterio
from rasterio.merge import merge
from rasterio.transform import from_origin

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW, TUN_BBOX
from pipeline.common.zonal import zonal_levels

SOURCE_ID = "black_marble"
LAYER = "AllAngle_Composite_Snow_Free"
FILL, PX = -999.9, 1 / 240


def tile_to_tif(path: str) -> str:
    h, v = map(int, re.search(r"\.h(\d\d)v(\d\d)\.", path).groups())
    with rasterio.open(path) as ds:
        sub = next(s for s in ds.subdatasets if s.endswith(LAYER))
    with rasterio.open(sub) as s:
        raw = s.read(1)
    assert raw.shape == (2400, 2400), raw.shape
    a = np.where(raw <= FILL + 0.01, np.nan, raw).astype("float32")
    out = INTERIM / f"bm_h{h:02d}v{v:02d}.tif"
    with rasterio.open(out, "w", driver="GTiff", height=2400, width=2400, count=1, dtype="float32",
                       crs="EPSG:4326", transform=from_origin(h * 10 - 180, 90 - v * 10, PX, PX),
                       nodata=np.nan, compress="deflate") as d:
        d.write(a, 1)
    return str(out)


def main() -> None:
    files = sorted(glob.glob(str(RAW / SOURCE_ID / "VNP46A4.A*.h5")))
    if not files:
        print("  no Black Marble tiles in data/raw/black_marble (run the fetcher; needs EARTHDATA_TOKEN)")
        return
    year = int(re.search(r"\.A(\d{4})001\.", files[0]).group(1))
    tifs = [rasterio.open(tile_to_tif(f)) for f in files]
    arr, tr = merge(tifs, bounds=TUN_BBOX, nodata=np.nan)
    for t in tifs:
        t.close()
    mosaic = INTERIM / f"black_marble_{year}_tun.tif"
    with rasterio.open(mosaic, "w", driver="GTiff", height=arr.shape[1], width=arr.shape[2], count=1,
                       dtype="float32", crs="EPSG:4326", transform=tr, nodata=np.nan, compress="deflate") as d:
        d.write(arr[0], 1)
    for level, df in zonal_levels(str(mosaic), ["mean"]).items():
        write_metrics(to_long(df, {"mean": "nightlights_radiance"}, year, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
