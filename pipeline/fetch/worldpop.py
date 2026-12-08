"""Fetch WorldPop Global2 2024 constrained population, Tunisia, 100 m (R2025A v1). CC BY 4.0."""
from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "worldpop"
URL = ("https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/2024/TUN/v1/100m/constrained/"
       "tun_pop_2024_CN_100m_R2025A_v1.tif")
FILE = "tun_pop_2024_CN_100m_R2025A_v1.tif"


def main() -> None:
    download(URL, raw_dir(SOURCE_ID) / FILE, force=force_flag())


if __name__ == "__main__":
    main()
