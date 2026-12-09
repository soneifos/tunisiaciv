"""ISIE 2024 presidential election -> voter turnout per governorate (participation only, no candidate results).

Input: data/manual/isie_presidentielle_2024_turnout.csv, transcribed from the scanned turnout table of the ISIE
report (page 219: "توزيع نسب الإقبال على التصويت ... حسب الهيئات الفرعية للانتخابات بالداخل"), one row per regional
election body (= governorate), and checked digit by digit against an independent OCR of the page.
Turnout = voters / registered voters in Tunisia (voters abroad are excluded); domestic total 29.7 %.
Delegations and hexes carry their governorate's value (labelled as such in the UI).
"""
import re

import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import ROOT
from pipeline.common.units import load_units

SOURCE_ID = "isie"
YEAR = 2024
CSV = ROOT / "data" / "manual" / "isie_presidentielle_2024_turnout.csv"


def norm_ar(s: str) -> str:
    """Arabic name key: drop spaces/tatweel/diacritics, unify alef/hamza, ta marbuta and ya forms."""
    s = re.sub(r"[\sـً-ْ]", "", s)
    return s.translate(str.maketrans("أإآةى", "اااهي"))


def load_turnout() -> pd.DataFrame:
    t = pd.read_csv(CSV, dtype={"gov_code": str})
    assert len(t) == 24 and t.gov_code.is_unique, "expected one row per governorate"
    assert t.turnout_pct.between(0, 100).all()
    return t


def main() -> None:
    t = load_turnout()
    units = load_units("admin2")[["unit_id", "ins_code", "gov_id", "gov_ar"]]
    gov = units.assign(gov_code=units.ins_code.str[:2]).drop_duplicates("gov_id")[["gov_id", "gov_code", "gov_ar"]]
    t = t.merge(gov, on="gov_code", how="left", validate="1:1")
    bad = t[t.gov_ar.map(norm_ar) != t.name_ar.map(norm_ar)]
    assert bad.empty, f"governorate code / Arabic name mismatch:\n{bad}"
    t["voter_turnout"] = t.turnout_pct / 100
    print(f"  turnout 2024: {t.turnout_pct.min()}-{t.turnout_pct.max()} % over {len(t)} governorates")

    write_metrics(to_long(t.rename(columns={"gov_id": "unit_id"}), {"voter_turnout": "voter_turnout"}, YEAR,
                          SOURCE_ID), SOURCE_ID, "admin1")
    by_gov = t.set_index("gov_id").voter_turnout
    for level in ["admin2", "h3"]:
        u = load_units(level)
        u["voter_turnout"] = u.gov_id.map(by_gov)
        write_metrics(to_long(u, {"voter_turnout": "voter_turnout"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
