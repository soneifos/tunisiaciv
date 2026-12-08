"""INS RGPH 2024 population -> COD-AB governorates (admin1) and delegations (admin2).

INS 2024 has 279 delegations, COD-AB (2022) has 264: 15 delegations were created since by splitting
existing ones. We therefore work at *secteur* (imada) level and assign every census secteur to the
COD-AB delegation that contains it:
  1. secteur's INS delegation code exists in COD-AB             -> that delegation
  2. else secteur code matches a COD-AB adm4 srcid                -> its adm3
  3. else secteur name (AR or FR, normalised) matches a COD-AB adm4 in the same governorate -> its adm3
  4. else MANUAL crosswalk below (spelling variants, checked by hand)
The result is an exact re-aggregation of census counts (no estimation), so the national total is kept.
"""
import re
import unicodedata

import geopandas as gpd
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import CENSUS_2024_TOTAL, PROCESSED, RAW
from pipeline.common.units import load_units

SOURCE_ID = "ins_rgph"
YEAR = 2024
XLSX = "Population_Secteur_Age_Sexe_Dynamique.xlsx"

# census secteur code -> COD-AB adm4 srcid (spelling variants verified by comparing names in Gafsa/Sened)
MANUAL = {
    "616351": "TN616153",  # Zanouch (زانوش2)        -> Sanouche (صانوش), Sened
    "616353": "TN616155",  # Abdessadek (عبد الصادق1) -> Abdessadok (عبد الصادق), Sened
}


def norm_fr(x: str) -> str:
    x = unicodedata.normalize("NFKD", str(x)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", x)


def norm_ar(x: str) -> str:
    x = re.sub(r"[\s\dً-ْـ]", "", str(x))  # spaces, digits, harakat, tatweel
    for a, b in [("ة", "ه"), ("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي")]:
        x = x.replace(a, b)
    return x


def read_census(path) -> pd.DataFrame:
    """Census secteur table: one row per secteur with total population and population aged 10+."""
    df = pd.read_excel(path, sheet_name="Population", dtype=str)
    df["n"] = pd.to_numeric(df["Population"], errors="raise")
    df["n10"] = df.n.where(~df["Tranche d'âge"].isin(["00-04", "05-09"]), 0)
    keys = ["Code_Gouvernorat", "Code_Delegation", "Code_secteur_D", "Secteurs", "العمادة"]
    s = df.groupby(keys, as_index=False)[["n", "n10"]].sum()
    s.columns = ["gov_code", "deleg_code", "sect_code", "name_fr", "name_ar", "pop", "pop10"]
    return s


def assign_delegations(sect: pd.DataFrame, adm4: pd.DataFrame) -> pd.Series:
    """Return the COD-AB adm3 srcid (e.g. 'TN1151') for every census secteur. Raises if any is unmatched."""
    adm3_codes = set(adm4.adm3_srcid)
    by_code = adm4.set_index("adm4_srcid")["adm3_srcid"]
    a4 = adm4.assign(gov=adm4.adm2_srcid, nf=adm4.adm4_name.map(norm_fr), na=adm4.adm4_name1.map(norm_ar))
    out = {}
    for r in sect.itertuples():
        d = "TN" + r.deleg_code
        if d in adm3_codes:
            out[r.Index] = d
        elif "TN" + r.sect_code in by_code.index:
            out[r.Index] = by_code["TN" + r.sect_code]
        elif r.sect_code in MANUAL:
            out[r.Index] = by_code[MANUAL[r.sect_code]]
        else:
            c = a4[(a4.gov == "TN" + r.gov_code) & ((a4.na == norm_ar(r.name_ar)) | (a4.nf == norm_fr(r.name_fr)))]
            if c.adm3_srcid.nunique() != 1:
                raise ValueError(f"cannot place census secteur {r.sect_code} {r.name_fr} ({len(c)} candidates)")
            out[r.Index] = c.adm3_srcid.iloc[0]
    return pd.Series(out).reindex(sect.index)


def main() -> None:
    sect = read_census(RAW / SOURCE_ID / XLSX)
    adm4 = gpd.read_file(RAW / "cod_ab" / "tun_admin4.geojson", ignore_geometry=True)
    sect["adm3_srcid"] = assign_delegations(sect, adm4)

    deleg = load_units("admin2")
    code2id = dict(zip("TN" + deleg.ins_code, deleg.unit_id))
    sect["unit_id"] = sect.adm3_srcid.map(code2id)
    assert sect.unit_id.notna().all()
    # secteur -> COD-AB delegation crosswalk with census weights, reused by ins_rgph_thematic
    sect.assign(gov_id=sect.unit_id.map(deleg.set_index("unit_id").gov_id))[
        ["sect_code", "deleg_code", "unit_id", "gov_id", "pop", "pop10"]].to_parquet(
        PROCESSED / "ins_rgph_secteurs.parquet", index=False)
    d = sect.groupby("unit_id", as_index=False)["pop"].sum()
    d = deleg[["unit_id", "gov_id", "area_km2"]].merge(d, on="unit_id", how="left")
    total = d["pop"].sum()
    print(f"  census total {total:,.0f} (reference {CENSUS_2024_TOTAL:,}) "
          f"{'OK' if total == CENSUS_2024_TOTAL else 'MISMATCH'}")
    missing = d[d["pop"].isna()]
    if len(missing):
        print(f"  WARNING delegations with no census population: {missing.unit_id.tolist()}")
    d["density"] = d["pop"] / d.area_km2
    write_metrics(to_long(d, {"pop": "population", "density": "population_density"}, YEAR, SOURCE_ID),
                  SOURCE_ID, "admin2")

    gov = load_units("admin1")
    g = d.groupby("gov_id", as_index=False)["pop"].sum().rename(columns={"gov_id": "unit_id"})
    g = gov[["unit_id", "area_km2"]].merge(g, on="unit_id", how="left")
    g["density"] = g["pop"] / g.area_km2
    write_metrics(to_long(g, {"pop": "population", "density": "population_density"}, YEAR, SOURCE_ID),
                  SOURCE_ID, "admin1")


if __name__ == "__main__":
    main()
