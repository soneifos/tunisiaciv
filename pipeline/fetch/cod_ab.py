"""Fetch OCHA COD-AB Tunisia admin boundaries (GeoJSON zip) from HDX."""
import zipfile

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "cod_ab"
URL = ("https://data.humdata.org/dataset/e47eda48-8f83-4858-b739-dbffb8a50c47/resource/"
       "80a50d1d-9ed7-4c5d-a462-a7c83859c83d/download/tun_admin_boundaries.geojson.zip")


def main() -> None:
    d = raw_dir(SOURCE_ID)
    z = download(URL, d / "tun_admin_boundaries.geojson.zip", force=force_flag())
    with zipfile.ZipFile(z) as zf:
        for n in zf.namelist():
            if not (d / n).exists():
                zf.extract(n, d)
    print("  files:", sorted(p.name for p in d.iterdir()))


if __name__ == "__main__":
    main()
