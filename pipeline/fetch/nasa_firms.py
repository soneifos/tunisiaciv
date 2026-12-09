"""NASA FIRMS archive (standard processing) for Tunisia's bounding box, one year, to find fixed heat sources.

The archived VIIRS detections carry NASA's `type` (0 presumed vegetation fire, 2 other static land source such as
gas flares and industrial plants, 3 offshore). The daily live layer (live_firms.py) has no `type`, so it is
compared with the static sources found here. 5 days per request: cached per request in data/raw/nasa_firms/.
"""
from datetime import date, timedelta

import httpx

from pipeline.common.paths import force_flag, raw_dir
from pipeline.common.secrets import secret

SOURCE_ID = "nasa_firms"
API = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"
PRODUCT = "VIIRS_NOAA20_SP"
BBOX = "7.4,30.1,11.7,37.6"
START, END = date(2025, 9, 1), date(2026, 8, 31)  # last 12 archived months (archive ends 2026-08-31, checked 2026-12-09)


def main() -> None:
    key = secret("FIRMS_MAP_KEY")
    d = raw_dir(SOURCE_ID)
    day, n_new = START, 0
    while day <= END:
        span = min(5, (END - day).days + 1)
        out = d / f"{PRODUCT}_{day}_{span}d.csv"
        if not out.exists() or force_flag():
            r = httpx.get(f"{API}/{key}/{PRODUCT}/{BBOX}/{span}/{day}", timeout=120,
                          headers={"User-Agent": "tunisiaciv-pipeline"})
            if r.status_code != 200 or not r.text.startswith("latitude"):  # never echo the URL: it holds the key
                raise RuntimeError(f"FIRMS {day}: HTTP {r.status_code}: {r.text[:120].replace(key, '***')}")
            out.write_text(r.text)
            n_new += 1
        day += timedelta(days=span)
    print(f"  {PRODUCT} {START} .. {END}: {n_new} chunks downloaded, {len(list(d.glob(f'{PRODUCT}_*.csv')))} cached")


if __name__ == "__main__":
    main()
