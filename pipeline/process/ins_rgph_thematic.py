"""INS RGPH 2024 thematic tables ("analyses thématiques", Sept 2025) -> living conditions per delegation.

The tables give shares per *secteur* (and per INS delegation, 279 of them). As for population, secteur values
are re-aggregated to the 264 COD-AB delegations with the census crosswalk written by `ins_rgph`
(data/processed/ins_rgph_secteurs.parquet), weighting each secteur by the census base of the share:
dwellings for connection shares, households for equipment, residents aged 10+ for education.

Table layout (sheet "Secteurs"): header rows, then blocks
    "115151--Sidi bou said" / "Urbain" / [age rows] / "Total" ... / "Total" (milieu) / [age rows] / "Total"
The *last* "Total" row with values in a block is the all-milieu (and all-age) total.
"""
import re
from pathlib import Path

import openpyxl
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units

SOURCE_ID = "ins_rgph_thematic"
YEAR = 2024
DIR = RAW / "ins_rgph" / "thematiques"
UNIT_RE = re.compile(r"^\s*(\d{4,6})\s*-{1,2}\s*(.*?)\s*$")

WATER_SRC = "Pourcentage des ménages par principale source d'eau potable_Final.xlsx"
# metric -> (file, column label(s) summed, weight); column labels are header cells joined with "|"
TABLES = {
    "electricity_access": ("Pourcentage des logements par type de raccordement-Final.xlsx", "STEG", "dwellings"),
    "sonede_connection": ("Pourcentage des logements par type de raccordement-Final.xlsx", "SONEDE", "dwellings"),
    # main drinking water from the SONEDE network or a system run by a water association (GDA, rural areas)
    "water_access": (WATER_SRC, ("eau sonede", "source sous la gestion d'une association"), "households"),
    "sewage_access": ("Pourcentage des logements par méthode de dégagement des eaux usées_Final.xlsx", "ONAS",
                      "dwellings"),
    "higher_education_share": ("Niveau d'instruction (10 ans et plus)_Final.xlsx", "Supérieur|Total", "pop10"),
}
EQUIPMENT = "Pourcentage des ménages par les biens d'équipement que possédent le ménage_Final.xlsx"
# durable goods whose ownership rises with living standards; radio, moto, bicycle and bookcase are left out
WEALTH_ASSETS = ["Voiture", "Frigidaire", "Cuisiniére avec four ou les deux séparés", "Machine à laver",
                 "Machine à vaiselle", "Congélateur", "Climatiseur local ou central", "Chauffage central"]


def header(rows: list[tuple]) -> list[str]:
    """Column labels from the header rows above the first block (merged cells forward-filled, joined by '|')."""
    head = []
    for r in rows:
        if isinstance(r[0], str) and UNIT_RE.match(r[0]):
            break
        if sum(isinstance(v, str) and v.strip() != "" for v in r[1:]) >= 2:
            head.append(r)
    labels = [[] for _ in rows[0]]
    for r in head:
        last = None
        for i, v in enumerate(r):
            if i == 0:
                continue
            last = v.strip() if isinstance(v, str) and v.strip() else last
            if last:
                labels[i].append(last)
    return ["|".join(x) for x in labels]


def block_totals(rows: list[tuple]) -> dict[str, list]:
    """Unit code -> values of the last 'Total' row with numbers in its block."""
    out, code = {}, None
    for r in rows:
        lab = r[0]
        if isinstance(lab, str) and (m := UNIT_RE.match(lab)):
            code = m.group(1)
            continue
        if code and isinstance(lab, str) and lab.strip() == "Total" and \
                any(isinstance(v, (int, float)) for v in r[1:]):
            out[code] = list(r)
    return out


def read_table(path: Path, sheet: str) -> pd.DataFrame:
    """One row per unit code, one column per header label."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    rows = list(wb[sheet].iter_rows(values_only=True))
    cols = header(rows)
    tot = block_totals(rows)
    df = pd.DataFrame([{c: v[i] for i, c in enumerate(cols) if c} | {"code": k} for k, v in tot.items()])
    return df.set_index("code").apply(pd.to_numeric, errors="coerce")


def weights() -> pd.DataFrame:
    """Per secteur: COD-AB delegation, occupied dwellings, households, residents aged 10+."""
    x = pd.read_parquet(PROCESSED / "ins_rgph_secteurs.parquet").set_index("sect_code")
    lg = pd.read_excel(DIR / "Nombre de Logements par Secteurs.xlsx", sheet_name="Logements")
    mn = pd.read_excel(DIR / "Nombre de ménages par Secteurs.xlsx", sheet_name="Ménages")
    x["dwellings"] = lg.groupby(lg.Code_Secteur.astype(str)).Logements_Habités.sum()
    x["households"] = mn.groupby(mn.Code_Secteur.astype(str)).menage_total.sum()
    return x


def aggregate(values: pd.Series, w: pd.DataFrame, weight: str, key: str) -> pd.Series:
    """Weighted mean of secteur shares per unit; null where no secteur of the unit has a value."""
    d = pd.DataFrame({"v": values.reindex(w.index), "w": w[weight], "k": w[key]}).dropna()
    d = d[d.w > 0]
    g = d.assign(vw=d.v * d.w).groupby("k")[["vw", "w"]].sum()
    return g.vw / g.w


def main() -> None:
    w = weights()
    sect = {}
    for metric, (f, col, wname) in TABLES.items():
        cols = list(col) if isinstance(col, tuple) else [col]
        t = read_table(DIR / f, "Secteurs")[cols].sum(axis=1, min_count=len(cols))
        sect[metric] = (t, wname)
        # check: the same weighting must reproduce INS's own figures for its 279 delegations
        ins = read_table(DIR / f, "Délégations")[cols].sum(axis=1, min_count=len(cols))
        diff = (aggregate(t, w, wname, "deleg_code") - ins).abs().max()
        print(f"  {metric}: max |secteur re-aggregation - INS delegation value| = {diff:.1e}")
        assert diff < 1e-3, f"{metric}: weights do not reproduce INS delegation values"
    eq = read_table(DIR / EQUIPMENT, "Secteurs")
    # equal-weight mean of ownership shares of WEALTH_ASSETS (0-1): a transparent composite, not an income measure
    sect["household_wealth_index"] = (eq[WEALTH_ASSETS].mean(axis=1, skipna=False), "households")
    cover = {m: f"{s.index.isin(w.index).sum()}/{len(w)}" for m, (s, _) in sect.items()}
    print(f"  secteurs matched to the census crosswalk: {cover}")

    deleg = None
    for level, key, units in [("admin2", "unit_id", "admin2"), ("admin1", "gov_id", "admin1")]:
        out = load_units(units)[["unit_id"]].copy()
        for metric, (s, wname) in sect.items():
            out[metric] = out.unit_id.map(aggregate(s, w, wname, key))
        write_metrics(to_long(out, {m: m for m in sect}, YEAR, SOURCE_ID), SOURCE_ID, level)
        deleg = out.set_index("unit_id") if level == "admin2" else deleg
    # hexes carry their parent delegation's value (labelled as such in the UI; no sub-delegation detail exists)
    hx = load_units("h3")[["unit_id", "deleg_id"]]
    for metric in sect:
        hx[metric] = hx.deleg_id.map(deleg[metric])
    write_metrics(to_long(hx, {m: m for m in sect}, YEAR, SOURCE_ID), SOURCE_ID, "h3")


if __name__ == "__main__":
    main()
