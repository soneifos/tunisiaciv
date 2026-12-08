"""Fetch NASA Black Marble VNP46A4 (annual VIIRS night lights, collection 2) tiles over Tunisia.

Tiles are 10x10 degrees: h18v05 (0-10E, 30-40N) and h19v05 (10-20E, 30-40N) cover the whole country.
Downloads need a free NASA Earthdata token: EARTHDATA_TOKEN in .env (or as a GitHub secret).
The newest year with both tiles published is used.
"""
from datetime import date

import httpx

from pipeline.common.paths import ROOT, force_flag, raw_dir
from pipeline.common.secrets import secret

SOURCE_ID = "black_marble"
BASE = "https://ladsweb.modaps.eosdis.nasa.gov/archive/allData/5200/VNP46A4"
TILES = ("h18v05", "h19v05")


def find_year(h: dict) -> tuple[int, dict[str, str]]:
    for y in range(date.today().year, 2011, -1):
        # directory listings are public; sending the token there gets a 401 if it is not accepted
        r = httpx.get(f"{BASE}/{y}/001.json", headers={"User-Agent": h["User-Agent"]}, timeout=60,
                      follow_redirects=True)
        if r.status_code != 200:
            continue
        data = r.json()
        names = [it["name"] for it in (data.get("content", []) if isinstance(data, dict) else data)]
        files = {t: next((n for n in names if f".{t}." in n), None) for t in TILES}
        if all(files.values()):
            return y, files
    raise RuntimeError("no VNP46A4 year with both Tunisia tiles found")


def main() -> None:
    try:
        fetch()
    except RuntimeError as e:  # needs a valid token; the Gold lens has no night-light data without it
        print(f"  SKIPPED black_marble: {e}")


def fetch() -> None:
    d = raw_dir(SOURCE_ID)
    h = {"Authorization": f"Bearer {secret('EARTHDATA_TOKEN')}", "User-Agent": "tunisiaciv-pipeline"}
    year, files = find_year(h)
    print(f"  VNP46A4 year {year}")
    for name in files.values():
        dest = d / name
        if dest.exists() and dest.stat().st_size > 0 and not force_flag():
            print(f"  cached: {dest.relative_to(ROOT)}")
            continue
        tmp = dest.with_suffix(".part")
        with httpx.stream("GET", f"{BASE}/{year}/001/{name}", headers=h, timeout=600, follow_redirects=True) as r:
            if r.status_code == 401:
                raise RuntimeError("LAADS rejected EARTHDATA_TOKEN (401). Generate a new token at "
                                   "https://urs.earthdata.nasa.gov (Generate Token) and update .env.")
            r.raise_for_status()
            if "text/html" in r.headers.get("content-type", "") or "urs.earthdata" in str(r.url):
                raise RuntimeError(
                    "LAADS returned the Earthdata login page instead of data: the token is not accepted. "
                    "Sign in once at https://ladsweb.modaps.eosdis.nasa.gov with your Earthdata account to "
                    "authorize the LAADS DAAC application, then retry.")
            with open(tmp, "wb") as f:
                f.writelines(r.iter_bytes(1 << 20))
        tmp.rename(dest)
        print(f"  saved {dest.relative_to(ROOT)} ({dest.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
