"""Fetch ISIE documents for the 2024 presidential election (source of the turnout figures).

- decision 552/2024: final results (national totals: 9,753,217 registered, 2,808,548 voters)
- the ISIE report on the 2024 presidential election (March 2025, 308 scanned pages, ~340 MB); page 219 has the
  turnout table by regional election body (one per governorate), transcribed in
  data/manual/isie_presidentielle_2024_turnout.csv (scanned page: no text layer to parse).
"""
from urllib.parse import quote

from pipeline.common.paths import download, force_flag, raw_dir

SOURCE_ID = "isie"
FILES = {
    "decision_552_2024.pdf": "https://www.isie.tn/wp-content/uploads/2024/10/قرار-عدد-552-لسنة-2024.pdf",
    "rapport_presidentielle_2024.pdf":
        "https://www.isie.tn/wp-content/uploads/2025/03/تقرير_الانتخابات الرئاسيّة_لسنة_2024.pdf",
}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name, url in FILES.items():
        download(quote(url, safe=":/"), d / name, force=force_flag())


if __name__ == "__main__":
    main()
