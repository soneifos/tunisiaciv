from pipeline.process.ins_poverty_map import parse_delegations, parse_governorates


def test_parse_delegations():
    lines = ["Tableau A3. Estimation de la pauvreté par délégation avec écart type (E.T.)",
             "Délégation Code Population Écart type",
             "Carthage 1151 24216 1.6 0.0052",
             "El Omrane Supérieur 1156 55513 3.5 0.0052",
             "L'Ariana Ville 1251 114486 1.3 0.0021",
             "Ettahrir 1157 21709 2 0.006",
             "93"]
    d = parse_delegations(lines)
    assert d.ins_code.tolist() == ["1151", "1156", "1251", "1157"]
    assert d.name.tolist()[1:3] == ["El Omrane Supérieur", "L'Ariana Ville"]
    assert d.poverty_pct.tolist() == [1.6, 3.5, 1.3, 2.0]
    assert d.pop2014.iloc[2] == 114486


def test_parse_governorates_uses_census_column():
    lines = ["TUNIS 3,5 0,5748 2,4 4,6 4,6 0,3601 1,1",
             "SIDI BOUZIDE 23,1 1,1747 20,8 25,4 25,0 0,5792 1,9",
             "Gouvernorat"]
    g = parse_governorates(lines)
    assert g.to_dict() == {"11": 4.6, "43": 25.0}
