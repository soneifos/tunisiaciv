"""Fetch CHIRPS v3.0 annual rainfall 1991-2020 (WMO normal period), Tunisia crop via HTTP range reads."""
from pipeline.common.paths import crop_remote, force_flag, raw_dir

SOURCE_ID = "chirps"
YEARS = range(1991, 2021)
BASE = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/annual/global/tifs"


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for y in YEARS:
        crop_remote(f"{BASE}/chirps-v3.0.{y}.tif", d / f"chirps-v3.0.{y}_tun.tif", force=force_flag())


if __name__ == "__main__":
    main()
