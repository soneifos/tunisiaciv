"""NASA FIRMS archive -> fixed heat sources (gas flares, industrial plants) used to flag live detections.

A source = a CELL_DEG grid cell holding at least MIN_DETECTIONS archived detections that NASA typed 2 ("other
static land source"). Written to data/processed/nasa_firms_static.parquet; the build publishes it as
heat_sources.json for the daily live layer.
"""
import glob

import pandas as pd

from pipeline.common.paths import PROCESSED, raw_dir

SOURCE_ID = "nasa_firms"
CELL_DEG = 0.005  # ~500 m
MIN_DETECTIONS = 2


def static_sources(d: pd.DataFrame) -> pd.DataFrame:
    s = d[d["type"] == 2].copy()
    s["cx"] = (s.longitude / CELL_DEG).round().astype(int)
    s["cy"] = (s.latitude / CELL_DEG).round().astype(int)
    g = s.groupby(["cx", "cy"]).agg(lon=("longitude", "mean"), lat=("latitude", "mean"), n=("type", "size"),
                                     months=("acq_date", lambda x: x.str[:7].nunique())).reset_index()
    return g[g.n >= MIN_DETECTIONS][["lon", "lat", "n", "months"]].round({"lon": 4, "lat": 4})


def main() -> None:
    files = sorted(glob.glob(str(raw_dir(SOURCE_ID) / "VIIRS_NOAA20_SP_*.csv")))
    d = pd.concat((pd.read_csv(f) for f in files), ignore_index=True)
    s = static_sources(d)
    s.to_parquet(PROCESSED / "nasa_firms_static.parquet", index=False)
    print(f"  {len(d)} archived detections ({d.acq_date.min()} .. {d.acq_date.max()}), "
          f"{int((d['type'] == 2).sum())} typed static -> {len(s)} fixed heat-source cells")


if __name__ == "__main__":
    main()
