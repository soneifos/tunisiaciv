"""Fetch Ministry of Industry, Mines & Energy datasets from the national open-data catalogue (CKAN API).

Each package's metadata (title, licence, dates) is saved next to its resources as provenance.
"""
import json
import re

from pipeline.common.paths import download, force_flag, http_get, raw_dir

SOURCE_ID = "industrie_open_data"
API = "https://catalog.data.gov.tn/api/3/action/package_show"
PACKAGES = [
    "tn-liste-des-concessions-d-exploitations-des",                   # mining concessions in force (list)
    "carte-des-concessions-minieres",                                 # mining concessions with coordinates
    "carte-localisation-les-usines-de-transformation-du-phosphate",   # phosphate processing plants
    "geojson",                                                        # hydrocarbon permits / blocks (GeoJSON)
]


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name in PACKAGES:
        meta = d / name / "package.json"
        if not meta.exists() or force_flag():
            r = http_get(API + f"?id={name}")
            r.raise_for_status()
            meta.parent.mkdir(parents=True, exist_ok=True)
            meta.write_text(json.dumps(r.json()["result"], ensure_ascii=False, indent=1))
        pkg = json.loads(meta.read_text())
        print(f"  {name}: {pkg.get('title')} | licence {pkg.get('license_id')}")
        for res in pkg["resources"]:
            fn = re.sub(r"[^\w.\-]", "_", res["url"].rsplit("/", 1)[-1])
            download(res["url"], d / name / f"{res['id'][:8]}_{fn}", force=force_flag())


if __name__ == "__main__":
    main()
