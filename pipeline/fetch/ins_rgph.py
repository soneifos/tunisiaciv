"""Fetch INS RGPH 2024 tables (Phase 1: population by secteur/age/sex, published May 2025)."""
from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "ins_rgph"
BASE = "https://www.ins.tn/sites/default/files-ftp3/files/"
FILES = {
    "Population_Secteur_Age_Sexe_Dynamique.xlsx": "2025-05/Population_Secteur_Age_Sexe_Dynamique.xlsx",
}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name, path in FILES.items():
        download(BASE + path, d / name, force=force_flag())


if __name__ == "__main__":
    main()
