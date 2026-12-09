"""INS poverty map (Carte de la pauvreté en Tunisie, Sept. 2020) -> poverty rate per delegation and governorate.

Annex table A3 (pp. 94-100) lists, for the 264 delegations of the 2014 census, the INS code, the 2014
population, the estimated poverty rate (%) and its standard error. The 264 delegations and their INS codes are
the COD-AB delegations (units__admin2.ins_code), so the join is direct.
Governorate rates are table A2's census-based estimates (same small-area model as the delegation figures).
Values are stored as shares (0-1), like the other `pct` metrics.
"""
import re

import pandas as pd
import pdfplumber

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import RAW
from pipeline.common.units import load_units

SOURCE_ID = "ins_poverty_map"
YEAR = 2015  # household budget survey ENBCNV 2015, combined with the 2014 census
PDF = RAW / SOURCE_ID / "carte_pauvrete_2020.pdf"
DELEG_PAGES = range(94, 101)  # table A3, 1-based page numbers
GOV_PAGE = 93                 # table A2
CENSUS_2014 = 10_982_754

NUM = r"(\d+(?:[.,]\d+)?)"
DELEG_RE = re.compile(rf"^(.+?) (\d{{4}}) (\d+) {NUM} {NUM}$")
GOV_RE = re.compile(rf"^([A-Z][A-Z ]+?) {NUM} {NUM} {NUM} {NUM} {NUM} {NUM} {NUM}$")
# table A2 names (spelled as printed) -> INS governorate code (first two digits of delegation codes)
GOV_CODES = {
    "TUNIS": "11", "ARIANA": "12", "BEN AROUS": "13", "MANOUBA": "14", "NABEUL": "15", "ZAGHOUAN": "16",
    "BIZERTE": "17", "BEJA": "21", "JENDOUBA": "22", "LE KEF": "23", "SELIANA": "24", "SOUSSE": "31",
    "MONASTIR": "32", "MAHDIA": "33", "SFAX": "34", "KAIROUAN": "41", "KASSERINE": "42", "SIDI BOUZIDE": "43",
    "GABES": "51", "MEDNINE": "52", "TATAOUINE": "53", "GAFSA": "61", "TOZEUR": "62", "KEBILI": "63",
}


def num(s: str) -> float:
    return float(s.replace(",", "."))


def parse_delegations(lines: list[str]) -> pd.DataFrame:
    rows = [(m[1], m[2], int(m[3]), num(m[4]), num(m[5])) for m in map(DELEG_RE.match, lines) if m]
    return pd.DataFrame(rows, columns=["name", "ins_code", "pop2014", "poverty_pct", "se"])


def parse_governorates(lines: list[str]) -> pd.Series:
    """Census-based rate (%) per INS governorate code: 5th number of each A2 row."""
    out = {GOV_CODES[m[1]]: num(m[6]) for m in map(GOV_RE.match, lines) if m and m[1] in GOV_CODES}
    return pd.Series(out, name="poverty_pct")


def lines(pdf, pages) -> list[str]:
    return [ln.strip() for p in pages for ln in (pdf.pages[p - 1].extract_text() or "").splitlines()]


def main() -> None:
    with pdfplumber.open(PDF) as pdf:
        d = parse_delegations(lines(pdf, DELEG_PAGES)).drop_duplicates("ins_code")
        g = parse_governorates(lines(pdf, [GOV_PAGE]))
    assert len(d) == 264 and len(g) == 24, (len(d), len(g))
    print(f"  delegations: {len(d)}, population 2014 in table {d.pop2014.sum():,} (census {CENSUS_2014:,})")

    units = load_units("admin2")[["unit_id", "ins_code", "gov_id"]]
    deleg = units.merge(d, on="ins_code", how="left")
    assert deleg.poverty_pct.notna().all(), deleg[deleg.poverty_pct.isna()]

    # check: population-weighted delegation rates should be close to A2's governorate estimates
    d["gov"] = d.ins_code.str[:2]
    wm = d.groupby("gov").apply(lambda x: (x.poverty_pct * x.pop2014).sum() / x.pop2014.sum(), include_groups=False)
    gap = (wm - g).abs()
    print(f"  |pop-weighted delegation mean - A2 governorate rate|: max {gap.max():.2f} pt ({gap.idxmax()})")

    deleg["poverty_rate"] = deleg.poverty_pct / 100
    write_metrics(to_long(deleg, {"poverty_rate": "poverty_rate"}, YEAR, SOURCE_ID), SOURCE_ID, "admin2")
    gov_code = deleg.drop_duplicates("gov_id").set_index("gov_id").ins_code.str[:2]
    gov = pd.DataFrame({"unit_id": gov_code.index, "poverty_rate": gov_code.map(g).values / 100})
    write_metrics(to_long(gov, {"poverty_rate": "poverty_rate"}, YEAR, SOURCE_ID), SOURCE_ID, "admin1")
    # hexes carry their parent delegation's value (no sub-delegation estimate exists)
    hx = load_units("h3")[["unit_id", "deleg_id"]]
    hx["poverty_rate"] = hx.deleg_id.map(deleg.set_index("unit_id").poverty_rate)
    write_metrics(to_long(hx, {"poverty_rate": "poverty_rate"}, YEAR, SOURCE_ID), SOURCE_ID, "h3")


if __name__ == "__main__":
    main()
