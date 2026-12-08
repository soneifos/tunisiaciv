"""Spatial units used everywhere in the pipeline.

Project levels vs COD-AB levels (the 2022 COD-AB release for Tunisia has an extra "region" level):
  admin1 (governorate, 24)  <- COD-AB adm2  (adm2_pcode, e.g. TUN.001.001)
  admin2 (delegation, 264)  <- COD-AB adm3  (adm3_pcode, e.g. TUN.001.001.001)
  h3     (H3 res-6 hexes)   <- generated in pipeline/process/h3grid.py
Every unit table has: unit_id, name_fr, name_ar, geometry (+ parent ids).
"""
import geopandas as gpd

from pipeline.common.paths import PROCESSED

LEVELS = ("admin1", "admin2", "h3")
H3_RES = 6


def units_path(level: str):
    return PROCESSED / f"units__{level}.parquet"


def load_units(level: str) -> gpd.GeoDataFrame:
    p = units_path(level)
    if not p.exists():
        raise FileNotFoundError(f"{p} missing: run `python -m pipeline.run process cod_ab h3grid` first")
    return gpd.read_parquet(p)
