"""Night-time lights 2024 (harmonized simVIIRS DN, 0-63) -> sum and mean per unit.

Following the dataset authors' advice, pixels with DN <= 7 are treated as unlit (set to 0) to remove
background noise. Values are a relative brightness index (digital numbers), not radiance.
Per-capita brightness is derived later in the build (needs population).
"""
import rasterio
from rasterio.windows import from_bounds

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import INTERIM, RAW, TUN_BBOX
from pipeline.common.zonal import zonal_levels

SOURCE_ID = "harmonized_ntl"
YEAR = 2024
THRESHOLD = 7


def crop_threshold() -> str:
    out = INTERIM / f"ntl_{YEAR}_tun_dn_gt{THRESHOLD}.tif"
    with rasterio.open(RAW / SOURCE_ID / f"Harmonized_DN_NTL_{YEAR}_simVIIRS.tif") as src:
        win = from_bounds(*TUN_BBOX, transform=src.transform).round_offsets().round_lengths()
        a = src.read(1, window=win).astype("float32")
        prof = src.profile | {"height": a.shape[0], "width": a.shape[1], "dtype": "float32", "nodata": None,
                              "transform": src.window_transform(win), "compress": "deflate"}
    a[a <= THRESHOLD] = 0
    with rasterio.open(out, "w", **prof) as dst:
        dst.write(a, 1)
    return str(out)


def main() -> None:
    r = crop_threshold()
    for level, df in zonal_levels(r, ["sum", "mean"]).items():
        write_metrics(to_long(df, {"sum": "nightlights_sum", "mean": "nightlights_mean"}, YEAR, SOURCE_ID),
                      SOURCE_ID, level)


if __name__ == "__main__":
    main()
