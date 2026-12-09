import geopandas as gpd
from shapely.geometry import LineString, MultiLineString, box

from pipeline.process.coast import coast_pieces, midpoint


def test_midpoint_uses_longest_piece():
    m = MultiLineString([[(0, 0), (10, 0)], [(0, 5), (100, 5)]])
    p = midpoint(m)
    assert (p.x, p.y) == (50, 5)


def test_coast_pieces_keeps_only_delegations_along_the_coast():
    # coastline y = 0 from x = 0 to 3000 m; A touches it along 1000 m, B only at a corner, C is inland
    coast = LineString([(0, 0), (3000, 0)])
    d = gpd.GeoDataFrame({"unit_id": ["A", "B", "C"]},
                         geometry=[box(0, 0, 1000, 1000), box(2950, -5000, 5000, 0), box(0, 2000, 1000, 3000)],
                         crs=32632)
    p = coast_pieces(d, coast).set_index("unit_id")
    assert list(p.index) == ["A"]
    assert 1.0 <= p.loc["A", "coast_km"] <= 1.2  # 1000 m + the 100 m buffer
