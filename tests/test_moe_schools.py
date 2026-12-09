import geopandas as gpd
import pandas as pd
from shapely.geometry import box

from pipeline.process.moe_schools import cre_governorate, place


def test_cre_governorate():
    assert cre_governorate("تونس 1") == cre_governorate("تونس 2") == "تونس"
    assert cre_governorate("صفاقس 2") == "صفاقس"
    assert cre_governorate("أريانة") == "اريانه"


def test_place_point_then_name_then_drop():
    deleg = gpd.GeoDataFrame({"unit_id": ["A1", "A2", "B1"], "name_ar": ["المرسى", "قرطاج", "زغوان"],
                              "gov_ar": ["تونس", "تونس", "زغوان"]},
                             geometry=[box(0, 0, 1, 1), box(1, 0, 2, 1), box(0, -1, 1, 0)], crs=4326)
    x = pd.DataFrame({"cre": ["تونس 1", "تونس 1", "تونس 2", "تونس 1"],
                      "deleg_ar": ["قرطاج", "المرسى", "حي وهمي", "قرطاج"],
                      "lat": [0.5, -0.5, -0.5, None], "lon": [0.5, 0.5, 0.5, None]})
    x["cre_gov"] = x.cre.map(cre_governorate)
    out = place(x, deleg)
    # 1: point inside a Tunis delegation -> point wins over the stated name
    # 2: point in Zaghouan but the office is Tunis -> stated delegation
    # 3: same, unknown name -> dropped; 4: no coordinates -> stated delegation
    assert out.how.tolist() == ["point", "name", "dropped", "name"]
    assert out.deleg_id.tolist()[:2] == ["A1", "A1"] and out.deleg_id.tolist()[3] == "A2"
