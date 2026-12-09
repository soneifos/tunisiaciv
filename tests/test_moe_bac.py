import pandas as pd
import pytest

from pipeline.process.moe_bac import CRE_GOV, pass_rates


def test_all_governorates_covered():
    assert len(set(CRE_GOV.values())) == 24


def test_pass_rates_merge_two_offices_and_skip_blanks():
    sat = pd.DataFrame({"CRE": ["Tunis 1", "Tunis 2", "Tunis 2", "Gafsa"], "EFFECTIF": [100, 50, None, 10]})
    passed = pd.DataFrame({"CRE": ["Tunis 1", "Tunis 2", "Gafsa"], "EFFECTIF": [60, 30, 4]})
    g = pass_rates(sat, passed).set_index("gov_code")
    assert g.loc["11", "sat"] == 150 and g.loc["11", "rate"] == pytest.approx(0.6)
    assert g.loc["61", "rate"] == pytest.approx(0.4)


def test_unknown_office_rejected():
    with pytest.raises(AssertionError):
        pass_rates(pd.DataFrame({"CRE": ["Atlantis"], "EFFECTIF": [1]}), pd.DataFrame({"CRE": ["Atlantis"], "EFFECTIF": [1]}))
