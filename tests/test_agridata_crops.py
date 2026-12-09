import pandas as pd
import pytest

from pipeline.process.agridata_crops import fix_mojibake, parse_citrus, parse_olives, seasonal_mean


def test_fix_mojibake():
    assert fix_mojibake("BÃ©ja") == "Béja"
    assert fix_mojibake("GabÃ¨s") == "Gabès"
    assert fix_mojibake("Sfax") == "Sfax"
    assert fix_mojibake("Béja") == "Béja"


def test_parse_olives_maps_codes_and_rejects_unknown():
    x = pd.DataFrame({"Date": [2018, 2018], "Gouvernorat": ["BÃ©ja", "Tatouine"], "Production": [1.0, 2.0]})
    assert parse_olives(x).gov_code.tolist() == ["21", "53"]
    with pytest.raises(AssertionError):
        parse_olives(pd.DataFrame({"Date": [2018], "Gouvernorat": ["Atlantis"], "Production": [1.0]}))


def test_parse_citrus_matches_arabic_variants():
    govs = pd.DataFrame({"gov_code": ["15", "53"], "gov_ar": ["نابل", "تطاوين"]})
    x = pd.DataFrame({"Annee": [2025, 2025], "Gouvernorat": ["نابل ", "تطاوين"], "Production": [272198, 0]})
    assert parse_citrus(x, govs).gov_code.tolist() == ["15", "53"]


def test_seasonal_mean_needs_enough_seasons():
    t = pd.DataFrame({"gov_code": ["11"] * 3 + ["34"] * 5, "year": [2014, 2015, 2016, 2014, 2015, 2016, 2017, 2018],
                      "tonnes": [1, 2, 3, 23400, 522000, 69500, 56000, 343500]})
    m = seasonal_mean(t, range(2014, 2019), 4)
    assert "11" not in m.index
    assert m["34"] == pytest.approx(202880)
