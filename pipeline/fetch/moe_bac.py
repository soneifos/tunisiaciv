"""Fetch the Ministry of Education's baccalauréat 2024 tables (registered / sitting / passing candidates per
regional education office) from catalog.data.gov.tn (CKAN API). Package metadata is saved as provenance."""
import json

from pipeline.common.paths import download, force_flag, http_get, raw_dir

SOURCE_ID = "moe_bac"
API = "https://catalog.data.gov.tn/api/3/action/package_show"
PACKAGE = "examen-baccalaureat"
RESOURCES = {"ce7a84be": "inscrits.csv", "12a5b042": "presentes.csv", "85dc5c59": "admis.csv"}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    meta = d / "package.json"
    if not meta.exists() or force_flag():
        r = http_get(API + f"?id={PACKAGE}")
        r.raise_for_status()
        meta.write_text(json.dumps(r.json()["result"], ensure_ascii=False, indent=1))
    pkg = json.loads(meta.read_text())
    print(f"  {PACKAGE}: {pkg.get('title')} | licence {pkg.get('license_id')} | modified {pkg.get('metadata_modified')}")
    for res in pkg["resources"]:
        if res["id"][:8] in RESOURCES:
            download(res["url"], d / RESOURCES[res["id"][:8]], force=force_flag())


if __name__ == "__main__":
    main()
