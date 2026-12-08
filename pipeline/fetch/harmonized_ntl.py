"""Fetch Harmonized DMSP/VIIRS night-time lights 2024 (Li et al., figshare 9828827 v10), global 30".

Substitute for EOG VIIRS annual composites, which require an account (see config/sources.yaml).
"""
from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "harmonized_ntl"
YEAR = 2024
URL = "https://ndownloader.figshare.com/files/57065306"
FILE = f"Harmonized_DN_NTL_{YEAR}_simVIIRS.tif"


def main() -> None:
    download(URL, raw_dir(SOURCE_ID) / FILE, force=force_flag())


if __name__ == "__main__":
    main()
