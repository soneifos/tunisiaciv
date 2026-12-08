"""Fetch Copernicus DEM GLO-90 1x1 degree COG tiles over Tunisia from the AWS open-data bucket.

All-sea tiles do not exist in the bucket (HTTP 404) and are skipped.
"""
import httpx

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "dem"
BASE = "https://copernicus-dem-90m.s3.amazonaws.com"
LATS = range(30, 38)   # tile SW corners, covers 30N-38N
LONS = range(7, 12)    # covers 7E-12E


def tile_name(lat: int, lon: int) -> str:
    return f"Copernicus_DSM_COG_30_N{lat:02d}_00_E{lon:03d}_00_DEM"


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for lat in LATS:
        for lon in LONS:
            n = tile_name(lat, lon)
            dest = d / f"{n}.tif"
            if (dest.exists() or (d / f"{n}.missing").exists()) and not force_flag():
                continue
            url = f"{BASE}/{n}/{n}.tif"
            if httpx.head(url, timeout=60).status_code == 404:
                (d / f"{n}.missing").touch()
                continue
            download(url, dest, force=force_flag())
    print(f"  {len(list(d.glob('*.tif')))} tiles")


if __name__ == "__main__":
    main()
