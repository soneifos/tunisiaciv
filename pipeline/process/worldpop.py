"""Hex population (ESTIMATED): RGPH 2024 delegation totals distributed inside each delegation using
WorldPop 2024 constrained 100 m counts as weights (dasymetric mapping).

hex_pop = sum over pieces p of (hex ∩ delegation d):  census_pop[d] * worldpop[p] / worldpop[d]
Sum of hex populations == census national total by construction. If a delegation had zero WorldPop
pixels its population could not be placed: it is reported (never area-split silently).
Also writes the raw WorldPop delegation sums (worldpop_raw) for comparison with the census.
"""
import pandas as pd

from pipeline.common.metrics import read_metrics, to_long, write_metrics
from pipeline.common.paths import CENSUS_2024_TOTAL, RAW
from pipeline.common.units import load_units
from pipeline.common.zonal import zonal

SOURCE_ID = "worldpop"
YEAR = 2024
RASTER = RAW / SOURCE_ID / "tun_pop_2024_CN_100m_R2025A_v1.tif"


def main() -> None:
    pieces = load_units("h3_x_admin2").reset_index(drop=True)
    pieces["piece_id"] = pieces.index.astype(str)
    z = zonal(str(RASTER), ["sum"], "pieces", units=pieces.rename(columns={"unit_id": "hex_id"})
              .rename(columns={"piece_id": "unit_id"}))
    pieces["wp"] = pieces.piece_id.map(z.set_index("unit_id")["sum"]).fillna(0.0)

    census = read_metrics("ins_rgph", "admin2").query("metric == 'population'").set_index("unit_id")["value"]
    wp_d = pieces.groupby("deleg_id")["wp"].sum()
    zero = wp_d[wp_d <= 0]
    if len(zero):
        print(f"  WARNING delegations with no WorldPop pixels (population not placed): {zero.index.tolist()}")
    pieces["pop"] = pieces.deleg_id.map(census) * pieces.wp / pieces.deleg_id.map(wp_d)
    hexes = load_units("h3")[["unit_id", "land_km2"]]
    h = hexes.merge(pieces.groupby("unit_id", as_index=False)["pop"].sum(min_count=1), on="unit_id", how="left")
    h["density"] = h["pop"] / h.land_km2
    total = h["pop"].sum()
    print(f"  hex population total {total:,.0f} vs census {CENSUS_2024_TOTAL:,} (diff {total - CENSUS_2024_TOTAL:+,.1f})")
    write_metrics(to_long(h, {"pop": "population", "density": "population_density"}, YEAR, SOURCE_ID),
                  SOURCE_ID, "h3")

    # raw WorldPop per delegation, for QA only (census remains the reference)
    raw = pd.DataFrame({"unit_id": wp_d.index, "wp": wp_d.values})
    write_metrics(to_long(raw, {"wp": "worldpop_raw"}, YEAR, SOURCE_ID), SOURCE_ID, "admin2")
    cmp_ = raw.set_index("unit_id").wp / census
    print(f"  WorldPop/census ratio by delegation: median {cmp_.median():.2f}, "
          f"min {cmp_.min():.2f}, max {cmp_.max():.2f}; national {wp_d.sum() / census.sum():.3f}")


if __name__ == "__main__":
    main()
