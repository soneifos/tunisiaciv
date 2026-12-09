"""Ministry of Education baccalauréat 2024 -> bac_pass_rate by governorate.

Pass rate = candidates admitted (main + resit session) / candidates who sat the exam, all candidate types
(public schools, private schools, independent candidates), as in the ministry's national figure (55.60 %).
The regional education offices (CRE) are the governorates, except Tunis and Sfax (two offices each, summed).
Blank "sat" cells (20 tiny groups, 1-23 registered candidates, mostly independent) count as 0.
Delegations and hexes carry their governorate's value (labelled as such in the UI).
"""
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import raw_dir
from pipeline.common.units import load_units

SOURCE_ID = "moe_bac"
YEAR = 2024
NATIONAL_RATE = 0.5560  # ministry's published global pass rate, used as a check
# CRE name (as printed) -> INS governorate code
CRE_GOV = {
    "Tunis 1": "11", "Tunis 2": "11", "Ariana": "12", "Ben Arous": "13", "Mannouba": "14", "Nabeul": "15",
    "Zaghouan": "16", "Bizerte": "17", "Béja": "21", "Jendouba": "22", "Le Kef": "23", "Siliana": "24",
    "Sousse": "31", "Monastir": "32", "Mahdia": "33", "Sfax 1": "34", "Sfax 2": "34", "Kairouan": "41",
    "Kasserine": "42", "Sidi Bouzid": "43", "Gabès": "51", "Médenine": "52", "Tataouine": "53", "Gafsa": "61",
    "Tozeur": "62", "Kébili": "63",
}


def read(name: str) -> pd.DataFrame:
    x = pd.read_csv(raw_dir(SOURCE_ID) / name, encoding="utf-8-sig", sep=None, engine="python")
    x.columns = [c.strip().upper() for c in x.columns]
    return x


def pass_rates(sat: pd.DataFrame, passed: pd.DataFrame) -> pd.DataFrame:
    """sat / passed: CRE + EFFECTIF rows -> gov_code, sat, passed, rate."""
    unknown = (set(sat.CRE) | set(passed.CRE)) - set(CRE_GOV)
    assert not unknown, f"unknown CRE names: {unknown}"
    g = pd.DataFrame({
        "sat": sat.groupby(sat.CRE.map(CRE_GOV)).EFFECTIF.sum(min_count=1),
        "passed": passed.groupby(passed.CRE.map(CRE_GOV)).EFFECTIF.sum(min_count=1),
    }).rename_axis("gov_code").reset_index()
    assert g.notna().all().all() and (g.passed <= g.sat).all()
    return g.assign(rate=g.passed / g.sat)


def main() -> None:
    g = pass_rates(read("presentes.csv"), read("admis.csv"))
    assert len(g) == 24, g
    national = g.passed.sum() / g.sat.sum()
    print(f"  national {g.passed.sum():,.0f} / {g.sat.sum():,.0f} = {national:.2%} (ministry: {NATIONAL_RATE:.2%})")
    assert abs(national - NATIONAL_RATE) < 0.0005
    print(f"  range {g.rate.min():.1%} - {g.rate.max():.1%}")

    a1 = load_units("admin1")
    by_code = g.set_index("gov_code").rate
    w = pd.DataFrame({"unit_id": a1.unit_id, "bac_pass_rate": a1.ins_code.map(by_code)})
    write_metrics(to_long(w, {"bac_pass_rate": "bac_pass_rate"}, YEAR, SOURCE_ID), SOURCE_ID, "admin1")
    by_gov = w.set_index("unit_id").bac_pass_rate
    for level in ["admin2", "h3"]:
        u = load_units(level)
        u["bac_pass_rate"] = u.gov_id.map(by_gov)
        write_metrics(to_long(u, {"bac_pass_rate": "bac_pass_rate"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
