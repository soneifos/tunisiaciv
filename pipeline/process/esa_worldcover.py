"""ESA WorldCover 2021 (10 m) -> land-cover shares per unit.

The 10 m tiles are aggregated exactly to a 3" (~90 m) grid of class counts (10x10 blocks, one band per
class, values 0-100 = number of 10 m pixels). Shares are computed as a fraction of the *land* (non-nodata)
area of each unit. For hexes we also compute `sea_share` = share of the full (unclipped) hex that is
outside Tunisia AND WorldCover nodata (= sea), used for the Coast terrain type.
"""
import glob

import numpy as np
import pandas as pd
import rasterio
from rasterio.transform import from_origin
from rasterio.windows import Window

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW, TUN_BBOX
from pipeline.common.units import load_units
from pipeline.common.zonal import zonal, zonal_levels

SOURCE_ID = "esa_worldcover"
YEAR = 2021
F = 10  # aggregation factor: 10 m -> ~90 m
CLASSES = {0: "nodata", 10: "tree", 20: "shrub", 30: "grass", 40: "cropland", 50: "builtup", 60: "bare",
           80: "water", 90: "wetland"}  # 70 snow, 95 mangrove, 100 moss: absent in Tunisia (counted below)
RES = 1 / 1200  # output pixel size in degrees (10 x 1/12000)


def aggregate() -> dict[str, str]:
    paths = {name: INTERIM / f"wc_{name}_count.tif" for name in CLASSES.values()}
    if all(p.exists() for p in paths.values()):
        return {k: str(v) for k, v in paths.items()}
    x0, y1 = np.floor(TUN_BBOX[0] * 1200) / 1200, np.ceil(TUN_BBOX[3] * 1200) / 1200
    W = int(round((TUN_BBOX[2] - x0) * 1200)) + 1
    H = int(round((y1 - TUN_BBOX[1]) * 1200)) + 1
    out = {c: np.zeros((H, W), dtype="uint8") for c in CLASSES}
    other = 0
    for f in sorted(glob.glob(str(RAW / SOURCE_ID / "*.tif"))):
        with rasterio.open(f) as src:
            tl = src.transform
            for r0 in range(0, src.height, 1200):
                block = src.read(1, window=Window(0, r0, src.width, 1200))
                h, w = block.shape[0] // F, block.shape[1] // F
                b = block[:h * F, :w * F].reshape(h, F, w, F)
                # output row/col of this block
                oy = int(round((y1 - (tl.f + tl.e * r0)) * 1200))
                ox = int(round((tl.c - x0) * 1200))
                # clip to output grid
                ys, ye = max(0, -oy), min(h, H - oy)
                xs, xe = max(0, -ox), min(w, W - ox)
                if ys >= ye or xs >= xe:
                    continue
                sub = b[ys:ye, :, xs:xe, :]
                seen = np.zeros(sub.shape[0:1] + sub.shape[2:3], dtype="uint16")
                for c in CLASSES:
                    cnt = (sub == c).sum(axis=(1, 3))
                    out[c][oy + ys:oy + ye, ox + xs:ox + xe] = cnt
                    seen += cnt.astype("uint16")
                other += int((F * F - seen).sum())
    print(f"  pixels in classes not listed (snow/mangrove/moss): {other}")
    prof = {"driver": "GTiff", "dtype": "uint8", "count": 1, "height": H, "width": W, "crs": "EPSG:4326",
            "transform": from_origin(x0, y1, RES, RES), "compress": "deflate", "tiled": True,
            "blockxsize": 512, "blockysize": 512}
    for c, name in CLASSES.items():
        with rasterio.open(paths[name], "w", **prof) as d:
            d.write(out[c], 1)
    return {k: str(v) for k, v in paths.items()}


def main() -> None:
    rasters = aggregate()
    means = {name: zonal_levels(p, ["mean"]) for name, p in rasters.items()}
    for level in ("admin1", "admin2", "h3"):
        df = means["nodata"][level][["unit_id"]].copy()
        land = 100 - means["nodata"][level]["mean"].values  # % of unit area with a land-cover class
        for name in CLASSES.values():
            if name != "nodata":
                df[name] = np.where(land > 0, means[name][level]["mean"].values / land, np.nan)
        cols = {n: f"{n}_share" for n in CLASSES.values() if n != "nodata"}
        long = to_long(df, cols, YEAR, SOURCE_ID)
        if level == "h3":
            # sea share of the full hex = (nodata + water) over the unclipped hex minus the same inside
            # Tunisia (near-shore sea is labelled water=80 in WorldCover, open sea is nodata=0)
            hexes = load_units("h3")
            full = sum(zonal(rasters[n], ["mean"], "h3", units=hexes).set_index("unit_id")["mean"]
                       for n in ("nodata", "water"))
            inland = (means["nodata"][level].set_index("unit_id")["mean"]
                      + means["water"][level].set_index("unit_id")["mean"])
            hx = hexes[["unit_id", "land_frac"]].copy()
            hx["sea"] = ((hx.unit_id.map(full) - hx.unit_id.map(inland) * hx.land_frac) / 100).clip(0, 1)
            long = pd.concat([long, to_long(hx, {"sea": "sea_share"}, YEAR, SOURCE_ID)])
        write_metrics(long.reset_index(drop=True), SOURCE_ID, level)


if __name__ == "__main__":
    main()
