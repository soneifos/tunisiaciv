from pipeline.process.isie import load_turnout, norm_ar


def test_norm_ar_unifies_spelling_variants():
    assert norm_ar("أريانة") == norm_ar("اريانه")
    assert norm_ar("سيدي بوزيد") == norm_ar("سيدي  بوزيد") == norm_ar("سيديبوزيد")
    assert norm_ar("بنزرت") != norm_ar("تونس")


def test_turnout_table_is_complete():
    t = load_turnout()
    assert sorted(t.row) == list(range(1, 25))
    assert t.turnout_pct.min() > 10 and t.turnout_pct.max() < 40  # 2024 domestic turnout 29.7 %
