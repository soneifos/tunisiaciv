"""Fetch crop production by governorate from the Ministry of Agriculture open-data catalogue (CKAN API).

catalog.agridata.tn has no national cereal production table by governorate (only national series and
per-CRDA files), so this source covers the national by-governorate tables that exist: oil olives, citrus and irrigated area.
Each package's metadata (title, licence, dates) is saved next to its resources as provenance.
"""
import json
import re

from pipeline.common.paths import download, force_flag, http_get, raw_dir

SOURCE_ID = "agridata_crops"
API = "https://catalog.agridata.tn/api/3/action/package_show"
# package -> resource ids to keep (the olive package also holds national series we don't use)
PACKAGES = {
    "1994-2016": ["efe84210"],                                                # DGEDA: oil olive production by governorate
    "repartition-de-la-production-des-agrumes-par-gouvernorat": ["400855da"],  # DGEDA: citrus production by governorate
    "superficie-des-cultures-irriguees-en-ha-2017-2018": ["0fe868a0", "48fc27b7"],  # DGEDA: irrigated area, public schemes + private
}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name, keep in PACKAGES.items():
        meta = d / name / "package.json"
        if not meta.exists() or force_flag():
            r = http_get(API + f"?id={name}")
            r.raise_for_status()
            meta.parent.mkdir(parents=True, exist_ok=True)
            meta.write_text(json.dumps(r.json()["result"], ensure_ascii=False, indent=1))
        pkg = json.loads(meta.read_text())
        print(f"  {name}: {pkg.get('title')} | licence {pkg.get('license_id')}")
        for res in pkg["resources"]:
            if res["id"][:8] not in keep:
                continue
            fn = re.sub(r"[^\w.\-]", "_", res["url"].rsplit("/", 1)[-1])
            download(res["url"], d / name / f"{res['id'][:8]}_{fn}", force=force_flag())


if __name__ == "__main__":
    main()
