import geopandas as gpd
import pandas as pd

from pipeline.fetch.live_firms import METRIC_CRS, near_fixed, parse
from pipeline.process.nasa_firms import static_sources

CSV = """latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight
33.36582,8.54818,330.1,0.4,0.4,2026-12-05,41,N20,VIIRS,n,2.0NRT,280.0,3.1,N
36.60290,9.09640,320.0,0.4,0.4,2026-12-07,1255,N21,VIIRS,h,2.0NRT,290.0,2.4,D
"""


def test_parse_builds_utc_time_with_zero_padding():
    d = parse(CSV)
    assert list(d.utc) == ["2026-12-05T00:41Z", "2026-12-07T12:55Z"]
    assert list(d.confidence) == ["n", "h"]


def test_near_fixed_flags_only_detections_close_to_a_source():
    d = parse(CSV)
    p = gpd.GeoDataFrame(d, geometry=gpd.points_from_xy(d.longitude, d.latitude), crs=4326).to_crs(METRIC_CRS)
    flags = near_fixed(p, [[8.5490, 33.3660, 40, 10]])  # ~100 m from the first detection
    assert list(flags) == [True, False]


def test_static_sources_keep_cells_with_two_typed_detections():
    d = pd.DataFrame({"latitude": [33.3658, 33.3660, 36.6029, 35.0], "longitude": [8.5482, 8.5484, 9.0964, 9.0],
                      "acq_date": ["2025-09-01", "2025-10-03", "2025-09-01", "2025-09-02"], "type": [2, 2, 2, 0]})
    s = static_sources(d)
    assert len(s) == 1
    assert s.iloc[0].n == 2 and s.iloc[0].months == 2
