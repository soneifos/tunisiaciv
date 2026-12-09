import pandas as pd

from pipeline.process.ins_rgph_thematic import aggregate, block_totals, header

ROWS = [
    (None, None, None, None),
    ("Niveau d'instruction", None, None, None),
    (None, "Néant", None, "Supérieur"),
    ("", "Féminin", "Total", "Total"),
    ("115151--Sidi Bou Saïd", None, None, None),
    ("Urbain", None, None, None),
    ("10-19", 0.0, 0.0, 0.02),
    ("Total", 0.1, 0.11, 0.37),
    ("Total", None, None, None),   # milieu header without values
    ("10-19", 0.0, 0.0, 0.02),
    ("Total", 0.2, 0.12, 0.38),    # last Total with values = all milieux, all ages
    ("1152--La medina", None, None, None),
    ("Total", 0.3, 0.3, 0.1),
]


def test_header_forward_fills_merged_cells():
    assert header(ROWS) == ["", "Néant|Féminin", "Néant|Total", "Supérieur|Total"]


def test_block_totals_takes_last_total_with_values():
    t = block_totals(ROWS)
    assert set(t) == {"115151", "1152"}
    assert t["115151"][1:] == [0.2, 0.12, 0.38]


def test_aggregate_weighted_mean_and_null_when_no_weight():
    w = pd.DataFrame({"k": ["A", "A", "B"], "hh": [100, 300, 0]}, index=["s1", "s2", "s3"])
    v = pd.Series({"s1": 1.0, "s2": 0.0, "s3": 0.5})
    out = aggregate(v, w, "hh", "k")
    assert out["A"] == 0.25 and "B" not in out  # B has no weighted secteur -> null, never 0


def test_read_employment_rates_by_sex_and_national_total(tmp_path):
    from pipeline.process.ins_rgph_thematic import read_employment

    p = tmp_path / "emploi.xlsx"
    head = [[None] * 4, [None] * 4, ["Taux ... par délégations", None, None, None], [None] * 4,
            ["Délégations", "Masculin", "Feminin", "Total"]]
    with pd.ExcelWriter(p) as xw:
        for sheet, total in [("Taux de chômage", True), ("Taux d'emploi", False), ("Taux de participation", True)]:
            rows = head + [["1151. Carthage", 0.1, 0.2, 0.15], ["6357. Rejim Maatoug", 0.3, 0.4, 0.35]]
            if total:
                rows.append(["Total", 0.13, 0.25, 0.17])
            pd.DataFrame(rows).to_excel(xw, sheet_name=sheet, header=False, index=False)
    rates, national = read_employment(p)
    assert list(rates.index) == ["1151", "6357"]
    assert rates.loc["1151", "uF"] == 0.2 and rates.loc["6357", "pT"] == 0.35
    assert national["u"]["T"] == 0.17 and "e" not in national  # the employment sheet has no Total row


def test_read_gov_blocks_takes_total_row(tmp_path):
    from pipeline.process.ins_rgph_thematic import read_gov_blocks

    p = tmp_path / "tic.xlsx"
    rows = [[None] * 3, ["Accès des TIC", None, None], [None, "Accès Internet", "Ordinateur"],
            ["11--Tunis", None, None], ["Urbain", 0.6, 0.39], ["Rural", 0.54, 0.48], ["Total", 0.597, 0.388],
            ["63--Kebili", None, None], ["Total", 0.413, 0.221]]
    pd.DataFrame(rows).to_excel(p, sheet_name="Gouvernorats", header=False, index=False)
    t = read_gov_blocks(p, "Gouvernorats")
    assert list(t.index) == ["11", "63"]
    assert t.loc["11", "Accès Internet"] == 0.597 and t.loc["63", "Ordinateur"] == 0.221
