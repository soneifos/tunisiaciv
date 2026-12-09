"""Fetch Natural Earth 1:10m bathymetry and admin-0 countries (public domain).

Used only for the map background (web/public/data/geo/context.json): sea depth bands and the
neighbouring countries' land, so the sea is drawn where there is sea. No metric comes from it.
"""
import zipfile

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "natural_earth"
FILES = {
    "ne_10m_bathymetry_all.zip": "https://naciscdn.org/naturalearth/10m/physical/ne_10m_bathymetry_all.zip",
    "ne_10m_admin_0_countries.zip": "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries.zip",
}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name, url in FILES.items():
        z = download(url, d / name, force=force_flag())
        out = d / name.removesuffix(".zip")
        if not out.exists():
            with zipfile.ZipFile(z) as zf:
                zf.extractall(out)
    print("  files:", sorted(p.name for p in d.iterdir()))


if __name__ == "__main__":
    main()
