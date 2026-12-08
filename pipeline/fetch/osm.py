"""Fetch the Geofabrik OpenStreetMap extract for Tunisia (.osm.pbf). ODbL, © OpenStreetMap contributors.

The dated file name Geofabrik redirects to (tunisia-YYMMDD.osm.pbf) is kept, so the snapshot date is known.
Cached: if any snapshot exists it is reused unless --force.
"""
import httpx

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "osm"
URL = "https://download.geofabrik.de/africa/tunisia-latest.osm.pbf"


def main() -> None:
    d = raw_dir(SOURCE_ID)
    existing = sorted(d.glob("tunisia-*.osm.pbf"))
    if existing and not force_flag():
        print(f"  cached: {existing[-1].name}")
        return
    final = httpx.head(URL, follow_redirects=True, timeout=60).url
    download(str(final), d / final.path.rsplit("/", 1)[-1], force=force_flag())


if __name__ == "__main__":
    main()
