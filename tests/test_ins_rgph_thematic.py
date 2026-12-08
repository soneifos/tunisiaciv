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
