"""Fetch ESA WorldCover 10 m 2021 v200 3x3 degree tiles over Tunisia (AWS open data). CC BY 4.0."""
from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "esa_worldcover"
BASE = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map"
TILES = [f"N{lat:02d}E{lon:03d}" for lat in (30, 33, 36) for lon in (6, 9)]


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for t in TILES:
        n = f"ESA_WorldCover_10m_2021_v200_{t}_Map.tif"
        download(f"{BASE}/{n}", d / n, force=force_flag())


if __name__ == "__main__":
    main()
