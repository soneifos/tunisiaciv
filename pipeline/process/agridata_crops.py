"""Ministry of Agriculture (DGEDA) tables by governorate -> olive_production, citrus_production, irrigated_area.

Both are governorate totals in tonnes per year, averaged over the latest seasons the tables give, because
harvests swing a lot from one year to the next (olive trees bear heavily one year in two):
- oil olives: mean of the 5 campaigns 2013/14-2017/18 (column "Date" = year the campaign ends; checked against
  the national series: 2015 = 1.52 Mt of olives = the 2014/15 record crop). No row for Tozeur and Kebili -> null.
- citrus: mean of the 4 seasons 2022-2025. Values are tonnes (national total ~383 kt in 2025), although the
  catalogue title says "Mille tonne". Zeros are the producer's own zeros.
Irrigated area: hectares of irrigated crops in 2017/18, public irrigation schemes (PPI) + private farms, summed
over the crop columns (cereals, fodder, legumes, vegetables, trees, industrial, intercropping). An empty cell means
none of that crop; every governorate has values in both tables. Intercropping can put two crops on the same land,
so this is cropped area, not equipped land.
Delegations and hexes carry their governorate's value (labelled as such in the UI).
"""
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import raw_dir
from pipeline.common.units import load_units
from pipeline.process.isie import norm_ar

SOURCE_ID = "agridata_crops"
OLIVE_YEARS = range(2014, 2019)
OLIVE_MIN_SEASONS = 4
CITRUS_YEARS = range(2022, 2026)
IRRIGATED_YEAR = 2018  # 2017/18 season
# governorate names as printed in the olive table (after mojibake repair) -> INS governorate code
OLIVE_GOV = {
    "Tunis": "11", "Ariana": "12", "Benarous": "13", "Manouba": "14", "Nabeul": "15", "Zaghouan": "16",
    "Bizerte": "17", "Béja": "21", "Jendouba": "22", "Kef": "23", "Siliana": "24", "Sousse": "31",
    "Monastir": "32", "Mahdia": "33", "Sfax": "34", "Kairouan": "41", "Kasserine": "42", "Sidibouzid": "43",
    "Gabès": "51", "Medenine": "52", "Tatouine": "53", "Gafsa": "61",
}


def fix_mojibake(s: str) -> str:
    """'BÃ©ja' (UTF-8 bytes read as Latin-1) -> 'Béja'; clean strings pass through."""
    try:
        return s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def seasonal_mean(t: pd.DataFrame, years: range, min_seasons: int) -> pd.Series:
    """t: gov_code, year, tonnes -> mean tonnes per governorate over `years` (null if too few seasons)."""
    t = t[t.year.isin(years)].dropna(subset=["tonnes"])
    g = t.groupby("gov_code").tonnes
    return g.mean()[g.count() >= min_seasons]


def parse_olives(x: pd.DataFrame) -> pd.DataFrame:
    x = x.set_axis(["year", "gov", "tonnes"], axis=1)
    x["gov"] = x.gov.astype(str).str.strip().map(fix_mojibake)
    unknown = set(x.gov) - set(OLIVE_GOV)
    assert not unknown, f"unknown governorate names in olive table: {unknown}"
    assert not x.duplicated(["year", "gov"]).any()
    return x.assign(gov_code=x.gov.map(OLIVE_GOV), year=x.year.astype(int))


def parse_citrus(x: pd.DataFrame, govs: pd.DataFrame) -> pd.DataFrame:
    """govs: gov_code, gov_ar (COD-AB); the citrus table names governorates in Arabic."""
    x = x.set_axis(["year", "gov_ar", "tonnes"], axis=1)
    key = govs.assign(k=govs.gov_ar.map(norm_ar)).set_index("k").gov_code
    x["gov_code"] = x.gov_ar.astype(str).map(norm_ar).map(key)
    assert x.gov_code.notna().all(), f"unmatched citrus names: {x[x.gov_code.isna()].gov_ar.unique()}"
    assert not x.duplicated(["year", "gov_code"]).any()
    return x.assign(year=x.year.astype(int))


def parse_irrigated(x: pd.DataFrame, govs: pd.DataFrame) -> pd.Series:
    """One DGEDA irrigated-area sheet (header row + one row per governorate, Arabic names) -> hectares by gov_code."""
    x = x.iloc[1:].reset_index(drop=True)
    key = govs.assign(k=govs.gov_ar.map(norm_ar)).set_index("k").gov_code
    codes = x.iloc[:, 0].astype(str).map(norm_ar).map(key)
    assert codes.notna().all() and codes.is_unique and len(codes) == 24, f"bad governorate rows: {x.iloc[:, 0].tolist()}"
    crops = x.iloc[:, 1:].apply(pd.to_numeric, errors="raise")
    assert crops.notna().any(axis=1).all(), "a governorate has no value at all"
    return pd.Series(crops.sum(axis=1, min_count=1).values, index=codes.values)


def main() -> None:
    d = raw_dir(SOURCE_ID)
    a1 = load_units("admin1")
    govs = pd.DataFrame({"gov_id": a1.unit_id, "gov_code": a1.ins_code, "gov_ar": a1.name_ar})

    olives = parse_olives(pd.read_excel(next((d / "1994-2016").glob("efe84210_*.xlsx"))))
    citrus = parse_citrus(pd.read_excel(next(d.glob("repartition-*/400855da_*.xlsx"))), govs)
    assert citrus[citrus.year.isin(CITRUS_YEARS)].groupby("year").gov_code.nunique().eq(24).all()
    irr = d / "superficie-des-cultures-irriguees-en-ha-2017-2018"
    public, private = (parse_irrigated(pd.read_excel(next(irr.glob(f"{rid}_*.xlsx")), header=None), govs)
                       for rid in ["0fe868a0", "48fc27b7"])

    g = govs.set_index("gov_code")
    g["olive_production"] = seasonal_mean(olives, OLIVE_YEARS, OLIVE_MIN_SEASONS)
    g["citrus_production"] = seasonal_mean(citrus, CITRUS_YEARS, len(CITRUS_YEARS))
    g["irrigated_area"] = public + private
    print(f"  irrigated area 2017/18: public {public.sum():,.0f} ha + private {private.sum():,.0f} ha")
    for m in ["olive_production", "citrus_production", "irrigated_area"]:
        s = g[m].dropna()
        print(f"  {m}: {len(s)}/24 governorates, national {s.sum():,.0f}; "
              f"top {g.loc[s.idxmax(), 'gov_ar']} {s.max():,.0f}; null: {g[g[m].isna()].gov_ar.tolist()}")

    metrics = {"olive_production": "olive_production", "citrus_production": "citrus_production",
               "irrigated_area": "irrigated_area"}
    years = {"olive_production": max(OLIVE_YEARS), "citrus_production": max(CITRUS_YEARS), "irrigated_area": IRRIGATED_YEAR}
    wide = g.reset_index().rename(columns={"gov_id": "unit_id"})
    for level in ["admin1", "admin2", "h3"]:
        if level == "admin1":
            u = wide
        else:
            u = load_units(level)[["unit_id", "gov_id"]]
            for m in metrics:
                u[m] = u.gov_id.map(g.set_index("gov_id")[m])
        write_metrics(pd.concat([to_long(u, {m: m}, years[m], SOURCE_ID) for m in metrics], ignore_index=True),
                      SOURCE_ID, level)


if __name__ == "__main__":
    main()
