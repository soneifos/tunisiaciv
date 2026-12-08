import pandas as pd

from pipeline.build.terrain import REQUIRED, classify

BASE = dict(water_share=0, wetland_share=0, sea_share=0, bare_share=0, slope_mean=1, elevation_mean=100,
            rainfall_annual=300, tree_share=0)


def one(**kw):
    return classify(pd.DataFrame([BASE | kw], index=["x"])).iloc[0]


def test_known_places():
    # values observed in the processed data at these places
    assert one(bare_share=1.0, slope_mean=0.03, elevation_mean=15, rainfall_annual=121) == "salt_flat"  # Chott el Djerid
    assert one(tree_share=0.36, bare_share=0.41, rainfall_annual=112, elevation_mean=46) == "oasis"  # Tozeur
    assert one(tree_share=0.72, slope_mean=14.3, elevation_mean=584, rainfall_annual=1348) == "mountains"  # Kroumirie
    assert one(bare_share=0.99, slope_mean=4.0, elevation_mean=500, rainfall_annual=125) == "desert"  # Dahar
    assert one(water_share=0.62, bare_share=0.38, slope_mean=0) == "lake"  # Sebkha Sidi El Hani
    assert one(rainfall_annual=517, elevation_mean=31) == "grassland"  # Cap Bon
    assert one(rainfall_annual=310, elevation_mean=153) == "plains"  # Sfax hinterland
    assert one(elevation_mean=945, slope_mean=9.9, rainfall_annual=325, tree_share=0.07) == "mountains"  # Chambi
    assert one(elevation_mean=850, slope_mean=2.5, rainfall_annual=330) == "hills"  # high plateau, not mountains
    assert one(sea_share=0.45, tree_share=0.19, rainfall_annual=214) == "coast"


def test_missing_input_is_none():
    assert one(rainfall_annual=float("nan")) is None
    assert set(REQUIRED) <= set(BASE)
