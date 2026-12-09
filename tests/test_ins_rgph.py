import pandas as pd

from pipeline.process.ins_rgph import assign_delegations, norm_ar, norm_fr

ADM4 = pd.DataFrame({
    "adm4_srcid": ["TN115151", "TN616153", "TN616155", "TN236151"],
    "adm4_name": ["Sidi Bou Said", "Sanouche", "Abdessadok", "Etouiref"],
    "adm4_name1": ["سيدي بوسعيد", "صانوش", "عبد الصادق", "الطويرف"],
    "adm3_srcid": ["TN1151", "TN6161", "TN6161", "TN2361"],
    "adm2_srcid": ["TN11", "TN61", "TN61", "TN23"],
})


def sect(rows):
    return pd.DataFrame(rows, columns=["gov_code", "deleg_code", "sect_code", "name_fr", "name_ar", "pop"])


def test_normalisers():
    assert norm_fr("Sidi bou saïd") == norm_fr("Sidi Bou Said")
    assert norm_ar("عبد الصادق1") == norm_ar("عبد الصادق")
    assert norm_ar("أولاد") == norm_ar("اولاد")


def test_existing_delegation_kept():
    s = sect([["11", "1151", "115199", "New sector", "جديد", 10]])  # new secteur, known delegation
    assert assign_delegations(s, ADM4).tolist() == ["TN1151"]


def test_new_delegation_by_name_and_manual():
    s = sect([
        ["23", "2362", "236251", "Etouiref", "الطويرف", 5],     # name match (AR+FR)
        ["61", "6163", "616351", "Zanouch", "زانوش2", 7],        # manual crosswalk
        ["61", "6163", "616353", "Abdessadek", "عبد الصادق1", 3],  # manual crosswalk
    ])
    assert assign_delegations(s, ADM4).tolist() == ["TN2361", "TN6161", "TN6161"]


def test_unmatched_raises():
    s = sect([["11", "1199", "119951", "Nowhere", "لا", 1]])
    try:
        assign_delegations(s, ADM4)
    except ValueError:
        return
    raise AssertionError("expected ValueError")


def test_age_bands_split_every_resident_once():
    from pipeline.process.ins_rgph import age_bands
    age = pd.Series(["00-04", "10-14", "15-19", "55-59", "60-64", "80+"])
    n = pd.Series([5, 4, 3, 2, 7, 1])
    b = age_bands(age, n)
    assert b.age_0_14.tolist() == [5, 4, 0, 0, 0, 0]
    assert b.age_15_59.tolist() == [0, 0, 3, 2, 0, 0]
    assert b.age_60_plus.tolist() == [0, 0, 0, 0, 7, 1]
    try:
        age_bands(pd.Series(["85-89"]), pd.Series([1]))
    except AssertionError:
        return
    raise AssertionError("unknown age group accepted")
