"""Fetch INS RGPH 2024 tables (published May 2025): population by secteur/age/sex, living conditions and
housing by governorate (xlsx), households by governorate, and one results booklet (PDF) per governorate."""
from urllib.parse import quote

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "ins_rgph"
BASE = "https://www.ins.tn/sites/default/files-ftp3/files/2025-05/"
XLSX = ["Population_Secteur_Age_Sexe_Dynamique.xlsx", "Conditions de vie Régions.xlsx", "Logement Régions.xlsx",
        "Nombre Ménage Gouv.xlsx", "Taille Ménage Gouv.xlsx"]
# governorate booklets, file names as published by INS
GOV_PDFS = ["Ariana", "Beja", "Ben Arous", "Bizerte", "Gabes", "Gafsa", "Jendouba", "Kairouan", "Kasserine",
            "Kebili", "Le Kef", "Mahdia", "Manouba", "Mednine", "Monastir", "Nabeul", "Sfax", "Sidi Bouzid",
            "Siliana", "Sousse", "Tataouine", "Tozeur", "Tunis", "Zaghouane"]

# thematic census tables (published Sept 2025, "analyses thématiques")
THEMATIC_BASE = "https://www.ins.tn/sites/default/files-ftp3/files/"
THEMATIC = ["2025-09/Pourcentage des logements par type de raccordement-Final.xlsx",
            "2025-09/Niveau d'instruction (10 ans et plus)_Final.xlsx",
            "2025-09/Pourcentage des ménages par les biens d'équipement que possédent le ménage_Final.xlsx",
            "2025-09/Accès des TIC au niveau des ménages_Final_0.xlsx",
            "2025-09/Taux d'analphabetisme (10 ans et plus)_Final.xlsx",
            "2025-09/Pourcentage des ménages par principale source d'eau potable_Final.xlsx",
            "2025-09/Pourcentage des logements par méthode de dégagement des eaux usées_Final.xlsx",
            "2025-11/Nombre de Logements par Secteurs.xlsx",
            "2025-11/Nombre de ménages par Secteurs.xlsx",
            "2026-01/Indicateurs de l'emploi par Délégations.xlsx"]


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name in XLSX:
        download(BASE + quote(name), d / name, force=force_flag())
    for name in THEMATIC:
        download(THEMATIC_BASE + quote(name), d / "thematiques" / name.split("/", 1)[1], force=force_flag())
    for g in GOV_PDFS:
        download(BASE + quote(f"{g}.pdf"), d / "gouvernorats" / f"{g}.pdf", force=force_flag())


if __name__ == "__main__":
    main()
