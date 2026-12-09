"""Institut National du Patrimoine protected monuments (list of 2020) -> protected_monuments per delegation / hex.

Coordinates are degrees-minutes-seconds (36°48'6.62"N) or decimal degrees (33.505815°N). A monument is counted
where its point falls, if the point lies in the governorate the list gives for it; otherwise it is dropped (logged).
The list is the official register, so a unit with no listed monument gets 0 (not "no data").
"""
import re

import geopandas as gpd
import pandas as pd

from pipeline.common.metrics import to_long, write_metrics
from pipeline.common.paths import raw_dir
from pipeline.common.units import load_units

SOURCE_ID = "inp_monuments"
YEAR = 2020
# seconds are marked " '' ” ″ or (typo in the list) °; the hemisphere letter is missing on one row (Tunisia: N / E)
DMS = re.compile(r"""^\s*(\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['’′]\s*(?:(\d+(?:\.\d+)?)\s*(?:"|''|”|″|°)?)?)?\s*([NSEW])?\s*$""")
SNAP_M = 2000  # points just off the coast (islands) go to the nearest delegation of their governorate within 2 km


def parse_coord(s) -> float | None:
    """'36°48'6.62"N' / '10° 9'27.93"E' / '33.505815°N' -> decimal degrees (None if unreadable)."""
    m = DMS.match(str(s))
    if not m:
        return None
    deg, mins, secs, hemi = m.groups()
    v = float(deg) + float(mins or 0) / 60 + float(secs or 0) / 3600
    return -v if hemi and hemi in "SW" else v


def load_monuments() -> pd.DataFrame:
    x = pd.read_excel(raw_dir(SOURCE_ID) / "monuments-tunisie2020.xlsx")
    x = x[["gov_id", "gov_name_f", "Nom_du_site", "Nom_monument", "Latitude", "Longitude"]].copy()
    x["lat"] = x.Latitude.map(parse_coord)
    x["lon"] = x.Longitude.map(parse_coord)
    x["gov_code"] = x.gov_id.astype(int).astype(str).str.zfill(2)
    return x


def main() -> None:
    m = load_monuments()
    deleg = load_units("admin2")[["unit_id", "ins_code", "gov_id", "geometry"]]
    pts = gpd.GeoDataFrame(m.drop(columns="gov_id"), geometry=gpd.points_from_xy(m.lon, m.lat), crs=4326)
    j = gpd.sjoin(pts, deleg, how="left", predicate="within")
    j = j[~j.index.duplicated()]
    # outside every delegation (sea, coarse coastline): nearest delegation of the listed governorate within SNAP_M
    off = j.unit_id.isna() & j.lat.notna() & j.lon.notna()
    if off.any():
        near = gpd.sjoin_nearest(pts[off].to_crs(32632), deleg.to_crs(32632), how="left", max_distance=SNAP_M)
        near = near[~near.index.duplicated()]
        j.loc[near.index, ["unit_id", "ins_code", "gov_id"]] = near[["unit_id", "ins_code", "gov_id"]].values
        print(f"  {int(near.unit_id.notna().sum())} points within {SNAP_M} m of the coast snapped")
    ok = j.unit_id.notna() & (j.ins_code.str[:2] == j.gov_code)
    print(f"  {len(m)} monuments: {int(ok.sum())} placed, {int(m.lat.isna().sum() + m.lon.isna().sum())} unreadable "
          f"coordinates, {int((~ok).sum())} dropped")
    print(j.loc[~ok, ["gov_name_f", "Nom_du_site", "Nom_monument", "Latitude", "Longitude", "unit_id"]].to_string())
    placed = j[ok]

    hexes = load_units("h3")[["unit_id", "geometry"]]
    hx = gpd.sjoin(placed[["geometry"]], hexes, how="left", predicate="within")
    counts = {"admin2": placed.groupby("unit_id").size(),
              "admin1": placed.groupby("gov_id").size(),
              "h3": hx.groupby("unit_id").size()}
    for level, c in counts.items():
        w = pd.DataFrame({"unit_id": load_units(level).unit_id})
        w["n"] = w.unit_id.map(c).fillna(0)
        print(f"  {level}: {int(w.n.sum())} monuments in {int((w.n > 0).sum())} units")
        write_metrics(to_long(w, {"n": "protected_monuments"}, YEAR, SOURCE_ID), SOURCE_ID, level)


if __name__ == "__main__":
    main()
