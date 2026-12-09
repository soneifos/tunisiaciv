"""INS RGPH 2024 thematic tables ("analyses thématiques", Sept 2025) -> living conditions per delegation.

The tables give shares per *secteur* (and per INS delegation, 279 of them). As for population, secteur values
are re-aggregated to the 264 COD-AB delegations with the census crosswalk written by `ins_rgph`
(data/processed/ins_rgph_secteurs.parquet), weighting each secteur by the census base of the share:
dwellings for connection shares, households for equipment, residents aged 10+ for education and
illiteracy (women aged 10+ for women's illiteracy).

Also from the same publication: labour-force rates, published per INS delegation (see `employment`), and
household ICT access, published per governorate only (delegations and hexes show their governorate's value).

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
ILLITERACY = "Taux d'analphabetisme (10 ans et plus)_Final.xlsx"
EMPLOYMENT = "Indicateurs de l'emploi par Délégations.xlsx"
ICT = "Accès des TIC au niveau des ménages_Final_0.xlsx"
# INS, RGPH 2024 "Flash Emploi" (Sept 2025): national figures the re-aggregation must reproduce
NATIONAL_POP15, NATIONAL_LF, NATIONAL_UNEMPLOYED = 9_239_200, 4_448_100, 765_800
NATIONAL_INTERNET = 0.404  # ICT table, sheet "National", Tunisie / Total / Accès Internet
# metric -> (file, column label(s) summed, weight); column labels are header cells joined with "|"
TABLES = {
    "electricity_access": ("Pourcentage des logements par type de raccordement-Final.xlsx", "STEG", "dwellings"),
    "sonede_connection": ("Pourcentage des logements par type de raccordement-Final.xlsx", "SONEDE", "dwellings"),
    # main drinking water from the SONEDE network or a system run by a water association (GDA, rural areas)
    "water_access": (WATER_SRC, ("eau sonede", "source sous la gestion d'une association"), "households"),
    "sewage_access": ("Pourcentage des logements par méthode de dégagement des eaux usées_Final.xlsx", "ONAS",
                      "dwellings"),
    "higher_education_share": ("Niveau d'instruction (10 ans et plus)_Final.xlsx", "Supérieur|Total", "pop10"),
    "illiteracy_rate": (ILLITERACY, "Total|Total", "pop10"),
    "illiteracy_rate_women": (ILLITERACY, "Total|Féminin", "p10F"),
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
    """Per secteur: COD-AB delegation, occupied dwellings, households, residents aged 10+ (and 10+ / 15+ by sex)."""
    x = pd.read_parquet(PROCESSED / "ins_rgph_secteurs.parquet").set_index("sect_code")
    lg = pd.read_excel(DIR / "Nombre de Logements par Secteurs.xlsx", sheet_name="Logements")
    mn = pd.read_excel(DIR / "Nombre de ménages par Secteurs.xlsx", sheet_name="Ménages")
    x["dwellings"] = lg.groupby(lg.Code_Secteur.astype(str)).Logements_Habités.sum()
    x["households"] = mn.groupby(mn.Code_Secteur.astype(str)).menage_total.sum()
    return x.join(census_bases())


def aggregate(values: pd.Series, w: pd.DataFrame, weight: str, key: str) -> pd.Series:
    """Weighted mean of secteur shares per unit; null where no secteur of the unit has a value."""
    d = pd.DataFrame({"v": values.reindex(w.index), "w": w[weight], "k": w[key]}).dropna()
    d = d[d.w > 0]
    g = d.assign(vw=d.v * d.w).groupby("k")[["vw", "w"]].sum()
    return g.vw / g.w


def census_bases() -> pd.DataFrame:
    """Per secteur: residents aged 10+ and 15+ by sex (p10F, p10M, p15F, p15M) from the census age table."""
    df = pd.read_excel(RAW / "ins_rgph" / "Population_Secteur_Age_Sexe_Dynamique.xlsx", sheet_name="Population", dtype=str)
    n, age = pd.to_numeric(df["Population"], errors="raise"), df["Tranche d'âge"]
    young10 = age.isin(["00-04", "05-09"])
    b = pd.DataFrame({"sect": df["Code_secteur_D"], "sex": df["ID_Sexe"],
                      "p10": n.where(~young10, 0), "p15": n.where(~(young10 | age.eq("10-14")), 0)})
    b = b.pivot_table(index="sect", columns="sex", values=["p10", "p15"], aggfunc="sum")
    b.columns = [f"{a}{s}" for a, s in b.columns]
    return b


def read_employment(path: Path) -> tuple[pd.DataFrame, dict]:
    """INS delegation code -> rates by sex: u (unemployment), e (employment), p (participation) x M/F/T;
    and the national 'Total' row of each sheet that has one."""
    rates, national = {}, {}
    for sheet, k in [("Taux de chômage", "u"), ("Taux d'emploi", "e"), ("Taux de participation", "p")]:
        d = pd.read_excel(path, sheet_name=sheet, header=None)
        for r in d.itertuples(index=False):
            if m := re.match(r"^\s*(\d{4})\.", str(r[0])):
                for s, v in zip("MFT", r[1:4]):
                    rates.setdefault(m.group(1), {})[k + s] = float(v)
            elif str(r[0]).strip() == "Total":
                national[k] = dict(zip("MFT", map(float, r[1:4])))
    return pd.DataFrame.from_dict(rates, orient="index"), national


def employment(w: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """Labour-force rates per COD-AB delegation and governorate.

    INS publishes rates for its 279 delegations. Each rate is turned back into counts with the census
    residents aged 15+ of the delegation's secteurs (labour force = participation x pop15, unemployed =
    unemployment x labour force, employed = employment x pop15), the counts are summed per COD-AB unit and
    divided again. One INS delegation (4364) spans two COD-AB delegations: each part gets its rates.
    """
    rates, national = read_employment(DIR / EMPLOYMENT)
    s = w[["deleg_code", "unit_id", "gov_id", "p15F", "p15M"]].join(rates, on="deleg_code").assign(nat="TN")
    assert s[list(rates.columns)].notna().all().all(), "secteur without INS delegation rates"
    for sx in "FM":
        s[f"lf{sx}"] = s[f"p{sx}"] * s[f"p15{sx}"]
        s[f"un{sx}"] = s[f"u{sx}"] * s[f"lf{sx}"]
        s[f"em{sx}"] = s[f"e{sx}"] * s[f"p15{sx}"]
    pop15, lf = s.p15F.sum() + s.p15M.sum(), s.lfF.sum() + s.lfM.sum()
    un = s.unF.sum() + s.unM.sum()
    print(f"  labour: pop 15+ {pop15:,.0f} (INS {NATIONAL_POP15:,}), labour force {lf:,.0f} (INS {NATIONAL_LF:,}), "
          f"unemployed {un:,.0f} (INS {NATIONAL_UNEMPLOYED:,}), rate {un / lf:.4%} (INS {national['u']['T']:.4%})")
    assert abs(pop15 / NATIONAL_POP15 - 1) < 0.001 and abs(lf / NATIONAL_LF - 1) < 0.001
    assert abs(un / NATIONAL_UNEMPLOYED - 1) < 0.002 and abs(un / lf - national["u"]["T"]) < 1e-4
    out = {}
    for key in ["unit_id", "gov_id", "nat"]:
        g = s.groupby(key)[["p15F", "p15M", "lfF", "lfM", "unF", "unM", "emF", "emM"]].sum()
        out[key] = pd.DataFrame({
            "unemployment_rate": (g.unF + g.unM) / (g.lfF + g.lfM),
            "unemployment_rate_women": g.unF / g.lfF,
            "unemployment_rate_men": g.unM / g.lfM,
            "employment_rate": (g.emF + g.emM) / (g.p15F + g.p15M),
            "participation_rate": (g.lfF + g.lfM) / (g.p15F + g.p15M),
            "participation_rate_women": g.lfF / g.p15F,
        })
    # national counts behind the rates (top bar of the web app)
    out["nat"] = out["nat"].assign(pop15=pop15, labour_force=lf, unemployed=un)
    return out


def read_gov_blocks(path: Path, sheet: str) -> pd.DataFrame:
    """Governorate tables ("11--Tunis" / Urbain / Rural / Total): INS governorate code -> 'Total' row."""
    rows = list(openpyxl.load_workbook(path, read_only=True, data_only=True)[sheet].iter_rows(values_only=True))
    head = next(r for r in rows if sum(isinstance(v, str) and v.strip() != "" for v in r[1:]) >= 2)
    out, code = {}, None
    for r in rows:
        if isinstance(r[0], str) and (m := re.match(r"^\s*(\d{2})\s*-{1,2}", r[0])):
            code = m.group(1)
        elif code and isinstance(r[0], str) and r[0].strip() == "Total":
            out[code] = {h.strip(): v for h, v in zip(head[1:], r[1:]) if isinstance(h, str)}
    return pd.DataFrame.from_dict(out, orient="index").apply(pd.to_numeric, errors="coerce")


def ict(w: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Household ICT access, published by governorate only: COD-AB governorate id -> shares."""
    t = read_gov_blocks(DIR / ICT, "Gouvernorats")
    assert len(t) == 24, t.index
    a1 = load_units("admin1")
    t.index = t.index.map(dict(zip(a1.ins_code.astype(str).str.zfill(2), a1.unit_id)))
    assert t.index.notna().all(), "unknown governorate code in the ICT table"
    out = pd.DataFrame({"household_internet_access": t["Accès Internet"], "household_computer": t["Ordinateur"]})
    # check: the households-weighted mean of the governorates gives INS's national figure
    hh = w.groupby("gov_id").households.sum()
    mean = (out.household_internet_access * hh).sum() / hh[out.index].sum()
    print(f"  ICT: households with internet access, households-weighted mean of governorates {mean:.3f} (INS national {NATIONAL_INTERNET})")
    assert abs(mean - NATIONAL_INTERNET) < 0.005
    comp = (out.household_computer * hh).sum() / hh[out.index].sum()
    return out, {"household_internet_access": mean, "household_computer": comp}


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

    emp, (tic, tic_nat) = employment(w), ict(w)
    metrics = [*sect, *emp["unit_id"].columns, *tic.columns]
    deleg = None
    for level, key, units in [("admin2", "unit_id", "admin2"), ("admin1", "gov_id", "admin1")]:
        u = load_units(units)
        out = u[["unit_id"]].copy()
        for metric, (s, wname) in sect.items():
            out[metric] = out.unit_id.map(aggregate(s, w, wname, key))
        for metric in emp[key].columns:
            out[metric] = out.unit_id.map(emp[key][metric])
        # ICT: governorate value (delegations show their governorate's)
        gov = u.unit_id if level == "admin1" else u.gov_id
        for metric in tic.columns:
            out[metric] = gov.map(tic[metric]).values
        write_metrics(to_long(out, {m: m for m in metrics}, YEAR, SOURCE_ID), SOURCE_ID, level)
        deleg = out.set_index("unit_id") if level == "admin2" else deleg
    # hexes carry their parent delegation's value (labelled as such in the UI; no sub-delegation detail exists)
    hx = load_units("h3")[["unit_id", "deleg_id"]]
    for metric in metrics:
        hx[metric] = hx.deleg_id.map(deleg[metric])
    write_metrics(to_long(hx, {m: m for m in metrics}, YEAR, SOURCE_ID), SOURCE_ID, "h3")

    # national values with the same weights (web top bar), plus the counts behind them
    w["nat"] = "TN"
    nat = {m: aggregate(v, w, wname, "nat")["TN"] for m, (v, wname) in sect.items()}
    nat |= emp["nat"].loc["TN"].to_dict() | tic_nat
    nat["graduates"] = nat["higher_education_share"] * w.pop10.sum()  # residents 10+ with higher education
    print(f"  national: unemployment {nat['unemployment_rate']:.2%}, illiteracy {nat['illiteracy_rate']:.2%}, "
          f"graduates {nat['graduates']:,.0f}, water access {nat['water_access']:.1%}")
    write_metrics(to_long(pd.DataFrame([nat | {"unit_id": "TN"}]), {m: m for m in nat}, YEAR, SOURCE_ID),
                  SOURCE_ID, "national")


if __name__ == "__main__":
    main()
