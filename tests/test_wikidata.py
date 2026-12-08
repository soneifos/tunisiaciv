from pipeline.process.wikidata import items, parse_point, wonders, year_of


def b(qid, coord, **kw):
    r = {"item": {"value": f"http://www.wikidata.org/entity/{qid}"}, "coord": {"value": coord}}
    r.update({k: {"value": str(v)} for k, v in kw.items()})
    return r


def test_parse_point_and_year():
    assert parse_point("Point(10.18 36.8)") == (10.18, 36.8)
    assert parse_point("Point(1e1 3.6E1)") == (10.0, 36.0)
    assert parse_point("<http://www.wikidata.org/entity/Q405> Point(1 2)") is None  # non-Earth globe
    assert year_of("-0246-01-01T00:00:00Z") == -246
    assert year_of("1903-08-03T00:00:00Z") == 1903
    assert year_of(None) is None and year_of(float("nan")) is None


def test_items_dedupes_and_falls_back_on_labels():
    rows = [b("Q1", "Point(10 36)", en="Dougga", sitelinks=46), b("Q1", "Point(11 37)", en="Dougga"),
            b("Q2", "Point(9 35)", ar="زاوية")]
    df = items(rows).set_index("qid")
    assert len(df) == 2
    assert (df.loc["Q1", "lon"], df.loc["Q1", "name_fr"], df.loc["Q1", "sitelinks"]) == (10, "Dougga", 46)
    assert df.loc["Q2", "name_fr"] == "زاوية" and df.loc["Q2", "sitelinks"] == 0


def test_wonders_one_per_property():
    rows = [b("Q1", "Point(10 36)", fr="Kairouan", whs="499", sitelinks=81),
            b("Q2", "Point(10 36)", fr="Kairouan (ext.)", whs="499bis", sitelinks=3),
            b("Q3", "Point(10 36)", fr="Bassins", whs="499bis-003", sitelinks=9)]
    w = wonders(rows)
    assert w.qid.tolist() == ["Q1"] and w.whs.tolist() == ["499"]


def test_political_people_by_role_ancestor():
    from pipeline.process.wikidata import political_people
    e = lambda q: {"value": f"http://www.wikidata.org/entity/{q}"}  # noqa: E731
    roles = [{"item": e("Q1"), "role": e("Q_president")}, {"item": e("Q2"), "role": e("Q_writer")},
             {"item": e("Q3"), "role": e("Q_bey")}]
    anc = [{"role": e("Q_president"), "anc": e("Q48352")},  # head of state
           {"role": e("Q_writer"), "anc": e("Q36180")},
           {"role": e("Q_bey"), "anc": e("Q116")}]  # monarch
    assert political_people(roles, anc) == {"Q1", "Q3"}


def test_only_modern_office_holders_left_out():
    import pandas as pd
    from pipeline.process.wikidata import modern_political
    q = pd.Series(["Q_hannibal", "Q_president", "Q_writer", "Q_lamine_bey", "Q_undated"])
    d = pd.Series([-182, 2000, 2010, 1962, None], dtype="float")
    assert modern_political(q, d, {"Q_hannibal", "Q_president", "Q_lamine_bey", "Q_undated"}).tolist() == \
        [False, True, False, True, False]
