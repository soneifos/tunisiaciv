"""Coastal delegations and hexes, for the live "Beach day" view (source: cod_ab, the lines typed "Coastline").

- coast.parquet: one row per delegation whose boundary follows the coastline, with its coastline length and
  one point on it (middle of its longest coastline piece). The browser asks Open-Meteo for that point: the marine
  API answers for the nearest sea cell, the forecast API for the nearest land cell.
- coast_hexes.parquet: every hex the coastline crosses, with the coastal delegation it shows: its own delegation
  if that one is coastal, otherwise the coastal delegation with the most coastline inside the hex.
"""
import geopandas as gpd
import pandas as pd

from pipeline.common.paths import PROCESSED, raw_dir
from pipeline.common.units import load_units

METRIC_CRS = 32632  # UTM 32N, metres
TOUCH_M = 100  # a delegation boundary within 100 m of the coastline follows it
MIN_KM = 0.5  # ignore delegations that only touch the coastline at a point


def coast_pieces(deleg: gpd.GeoDataFrame, coast) -> gpd.GeoDataFrame:
    """Coastline cut per delegation (delegation buffered by TOUCH_M so boundary lines are caught)."""
    pieces = deleg[["unit_id", "geometry"]].copy()
    pieces["geometry"] = pieces.geometry.buffer(TOUCH_M).intersection(coast)
    pieces["coast_km"] = pieces.length / 1e3
    return pieces[pieces.coast_km > MIN_KM]


def midpoint(geom):
    """Middle of the longest line of a (multi)line."""
    parts = getattr(geom, "geoms", [geom])
    longest = max((g for g in parts if g.length > 0), key=lambda g: g.length)
    return longest.interpolate(0.5, normalized=True)


def main() -> None:
    lines = gpd.read_file(raw_dir("cod_ab") / "tun_adminlines.geojson")
    coast = lines[lines.line_type == "Coastline"].to_crs(METRIC_CRS).union_all()
    deleg = load_units("admin2").to_crs(METRIC_CRS)
    pieces = coast_pieces(deleg, coast)
    pts = gpd.GeoSeries(pieces.geometry.map(midpoint), crs=METRIC_CRS).to_crs(4326)
    out = pd.DataFrame({"deleg_id": pieces.unit_id.values, "coast_km": pieces.coast_km.round(1).values,
                        "lon": pts.x.round(4).values, "lat": pts.y.round(4).values})
    out.to_parquet(PROCESSED / "coast.parquet", index=False)

    hexes = load_units("h3").to_crs(METRIC_CRS)
    hx = hexes[hexes.intersects(coast)][["unit_id", "deleg_id", "geometry"]]
    coastal = set(out.deleg_id)
    rows = []
    for h in hx.itertuples():
        d = h.deleg_id
        if d not in coastal:  # the hex's own delegation is inland: take the coastal one with most coast in the hex
            d = pieces.assign(km=pieces.intersection(h.geometry).length).sort_values("km").unit_id.iloc[-1]
        rows.append((h.unit_id, d))
    hexdf = pd.DataFrame(rows, columns=["unit_id", "deleg_id"])
    hexdf.to_parquet(PROCESSED / "coast_hexes.parquet", index=False)
    print(f"  {len(out)} coastal delegations ({out.coast_km.sum():.0f} km of coastline), {len(hexdf)} coastal hexes "
          f"({(hexdf.deleg_id != hx.deleg_id.values).sum()} shown with a neighbouring delegation)")


if __name__ == "__main__":
    main()
