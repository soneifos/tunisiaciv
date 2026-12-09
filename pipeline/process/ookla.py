"""Ookla Open Data speed tests -> internet_fixed_mbps / internet_mobile_mbps per delegation and governorate.

Each Ookla tile (~600 m) gives the mean download speed of its tests in a quarter. A unit's value is the
test-weighted mean over the tiles whose centre lies in it, over the last 4 quarters, kept apart for fixed
broadband and mobile (their speeds differ ~3x, so a merged figure would mostly reflect the mix of the two).
Units with fewer than MIN_TESTS tests get null. Hexes carry their delegation's value: most inhabited hexes have
too few tests for a value of their own.
"""
import geopandas as gpd
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import raw_dir
from pipeline.common.units import load_units
from pipeline.fetch.ookla import QUARTERS

SOURCE_ID = "ookla"
MIN_TESTS = 30
YEAR = max(y for y, _ in QUARTERS)
METRICS = {"fixed": "internet_fixed_mbps", "mobile": "internet_mobile_mbps"}


def load_tiles() -> gpd.GeoDataFrame:
    parts = []
    for kind in METRICS:
        for y, q in QUARTERS:
            parts.append(pd.read_parquet(raw_dir(SOURCE_ID) / f"{kind}_{y}q{q}.parquet").assign(kind=kind))
    t = pd.concat(parts, ignore_index=True)
    return gpd.GeoDataFrame(t, geometry=gpd.points_from_xy(t.tile_x, t.tile_y), crs=4326)


def weighted_speed(tiles: pd.DataFrame, key: str) -> pd.DataFrame:
    """tiles with `key`, kind, tests, avg_d_kbps -> one row per key: tests and Mbps per kind (null below MIN_TESTS)."""
    g = tiles.assign(w=tiles.avg_d_kbps * tiles.tests).groupby([key, "kind"]).agg(tests=("tests", "sum"),
                                                                                  w=("w", "sum"))
    mbps = (g.w / g.tests / 1000).where(g.tests >= MIN_TESTS)
    return pd.DataFrame({"mbps": mbps, "tests": g.tests}).unstack("kind")


def main() -> None:
    tiles = load_tiles()
    deleg = load_units("admin2")[["unit_id", "gov_id", "geometry"]]
    t = gpd.sjoin(tiles, deleg, how="inner", predicate="within")
    print(f"  {len(t):,} tiles / {int(t.tests.sum()):,} tests inside Tunisia ({len(QUARTERS)} quarters)")

    out = {"admin2": weighted_speed(t, "unit_id"), "admin1": weighted_speed(t, "gov_id")}
    for level in ["admin2", "admin1"]:
        w = pd.DataFrame({"unit_id": load_units(level).unit_id})
        for kind, metric in METRICS.items():
            w[metric] = w.unit_id.map(out[level]["mbps"][kind])
            low = w[metric].isna().sum()
            print(f"  {level} {kind}: median {w[metric].median():.1f} Mbit/s, {low} units below {MIN_TESTS} tests")
        write_metrics(pd.concat([to_long(w, {m: m}, YEAR, SOURCE_ID) for m in METRICS.values()], ignore_index=True),
                      SOURCE_ID, level)
        if level == "admin2":
            h = load_units("h3")[["unit_id", "deleg_id"]]
            for m in METRICS.values():
                h[m] = h.deleg_id.map(w.set_index("unit_id")[m])
            write_metrics(pd.concat([to_long(h, {m: m}, YEAR, SOURCE_ID) for m in METRICS.values()],
                                    ignore_index=True), SOURCE_ID, "h3")


if __name__ == "__main__":
    main()
