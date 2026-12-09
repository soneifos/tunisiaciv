"""Fetch the Institut National du Patrimoine list of protected monuments (2020, with coordinates) from the
national open-data catalogue (CKAN API; the file itself is hosted on openculture.gov.tn)."""
import json

from pipeline.common.paths import download, force_flag, http_get, raw_dir

SOURCE_ID = "inp_monuments"
API = "https://catalog.data.gov.tn/api/3/action/package_show"
PACKAGE = "la-liste-des-monuments-tunisiens-classes-en-2020"


def main() -> None:
    d = raw_dir(SOURCE_ID)
    meta = d / "package.json"
    if not meta.exists() or force_flag():
        r = http_get(API + f"?id={PACKAGE}")
        r.raise_for_status()
        meta.write_text(json.dumps(r.json()["result"], ensure_ascii=False, indent=1))
    pkg = json.loads(meta.read_text())
    print(f"  {PACKAGE}: {pkg.get('title')} | licence {pkg.get('license_id')}")
    xlsx = next(r for r in pkg["resources"] if r["format"].upper() == "XLSX")
    download(xlsx["url"], d / "monuments-tunisie2020.xlsx", force=force_flag())


if __name__ == "__main__":
    main()
