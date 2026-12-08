"""Fetch CHELSA v2.1 bioclim normals 1981-2010 (30"), Tunisia crop via HTTP range reads. CC0.

Substitute for WorldClim, whose host (geodata.ucdavis.edu) was unreachable (see config/sources.yaml).
bio1 = annual mean temperature, bio5 = max temperature of warmest month, bio6 = min temp of coldest month.
"""
from pipeline.common.paths import crop_remote, force_flag, raw_dir

SOURCE_ID = "chelsa"
BASE = "https://os.zhdk.cloud.switch.ch/chelsav2/GLOBAL/climatologies/1981-2010/bio"
VARS = ["bio1", "bio5", "bio6"]


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for v in VARS:
        crop_remote(f"{BASE}/CHELSA_{v}_1981-2010_V.2.1.tif", d / f"CHELSA_{v}_1981-2010_tun.tif",
                    force=force_flag())


if __name__ == "__main__":
    main()
