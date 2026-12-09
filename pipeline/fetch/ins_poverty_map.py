"""Fetch the INS poverty map report (Carte de la pauvreté en Tunisie, September 2020).

Poverty rates for the 264 delegations, estimated by INS with the World Bank from the 2014 census and the 2015
household budget survey (ENBCNV), small-area estimation (Elbers, Lanjouw & Lanjouw 2000).
"""
from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "ins_poverty_map"
URL = ("https://www.ins.tn/sites/default/files-ftp3/files/publication/pdf/"
       "Carte%20de%20la%20pauvret%C3%A9%20en%20Tunisie_final_0.pdf")


def main() -> None:
    download(URL, raw_dir(SOURCE_ID) / "carte_pauvrete_2020.pdf", force=force_flag())


if __name__ == "__main__":
    main()
