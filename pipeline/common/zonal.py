"""Raster -> unit zonal statistics with exactextract (partial-pixel coverage aware)."""
import pandas as pd
from exactextract import exact_extract

from pipeline.common.units import load_units


def zonal(raster, ops: list[str], level: str, units=None) -> pd.DataFrame:
    """Return unit_id + one column per op (single-band raster) for every unit of `level`.

    Units with no valid pixels get NaN (exactextract returns NaN for mean, 0 for sum/count).
    """
    u = load_units(level) if units is None else units
    df = exact_extract(raster, u[["unit_id", "geometry"]], ops, include_cols=["unit_id"],
                       output="pandas", strategy="feature-sequential")
    return pd.DataFrame(df)


# zonal stats are computed on land geometry: delegations/governorates as-is, hexes clipped to Tunisia
ZONAL_UNITS = {"admin1": "admin1", "admin2": "admin2", "h3": "h3_land"}


def zonal_levels(raster, ops: list[str], levels=("admin1", "admin2", "h3")) -> dict[str, pd.DataFrame]:
    out = {}
    for level in levels:
        out[level] = zonal(raster, ops, level, units=load_units(ZONAL_UNITS[level]))
    return out
