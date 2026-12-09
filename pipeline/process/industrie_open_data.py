"""Ministry of Industry, Mines & Energy open data -> phosphate processing plants (resource markers).

Output: data/processed/industrie_sites.parquet (kind, name, product, lon/lat, delegation, hex).

The mining-concessions map (2021 list) is fetched but not used: about half of its coordinates fall in another
governorate than the one listed, several lie 6-20 km offshore or across the border, with systematic offsets.
Mine and energy *counts* come from OpenStreetMap instead (pipeline/process/osm.py, `mines_energy_sites`).
"""
import glob

import geopandas as gpd
import pandas as pd

from pipeline.common.paths import PROCESSED, RAW
from pipeline.common.units import load_units

SOURCE_ID = "industrie_open_data"


def read_plants(path: str) -> pd.DataFrame:
    x = pd.read_csv(path, sep=";", decimal=",", encoding="latin-1").dropna(subset=["Usine"])
    return pd.DataFrame({"kind": "phosphate_plant", "name": x.Usine.str.strip(),
                         "product": "phosphate (transformation)",
                         "lon": pd.to_numeric(x.Lon), "lat": pd.to_numeric(x.Lat)})


def main() -> None:
    plants = read_plants(glob.glob(str(RAW / SOURCE_ID / "carte-localisation-les-usines-de-transformation-du-phosphate"
                                       / "*_coordusinesgct.csv"))[0])
    g = gpd.GeoDataFrame(plants, crs="EPSG:4326", geometry=gpd.points_from_xy(plants.lon, plants.lat))
    deleg = load_units("admin2")[["unit_id", "gov_id", "geometry"]].rename(columns={"unit_id": "deleg_id"})
    hexes = load_units("h3_land")[["unit_id", "geometry"]].rename(columns={"unit_id": "hex_id"})
    g = gpd.sjoin(g, deleg, predicate="within", how="inner").drop(columns="index_right")
    g = gpd.sjoin(g, hexes, predicate="within", how="left").drop(columns="index_right")
    pd.DataFrame(g.drop(columns="geometry")).to_parquet(PROCESSED / "industrie_sites.parquet", index=False)
    print(f"  phosphate plants placed: {len(g)}/{len(plants)}")


if __name__ == "__main__":
    main()
