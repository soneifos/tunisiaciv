"""Fetch Ookla Open Data speed-test tiles (fixed + mobile) for Tunisia's bounding box.

The global quarterly Parquet files (~200-380 MB each) are read remotely with DuckDB, which downloads only the
row groups it needs; the Tunisia subset is cached per quarter in data/raw/ookla/.
"""
import duckdb

from pipeline.common.paths import force_flag, raw_dir

SOURCE_ID = "ookla"
URL = ("https://ookla-open-data.s3.amazonaws.com/parquet/performance/type={t}/year={y}/quarter={q}/"
       "{y}-{m:02d}-01_performance_{t}_tiles.parquet")
QUARTERS = [(2025, 4), (2026, 1), (2026, 2), (2026, 3)]  # last 4 published quarters (checked 2026-12-08)
BBOX = (7.4, 30.1, 11.7, 37.6)  # lon_min, lat_min, lon_max, lat_max (tiles are clipped to Tunisia at processing)


def main() -> None:
    d = raw_dir(SOURCE_ID)
    con = duckdb.connect()
    con.sql("INSTALL httpfs; LOAD httpfs;")
    for t in ["fixed", "mobile"]:
        for y, q in QUARTERS:
            out = d / f"{t}_{y}q{q}.parquet"
            if out.exists() and not force_flag():
                print(f"  cached: {out.name}")
                continue
            url = URL.format(t=t, y=y, q=q, m=3 * (q - 1) + 1)
            con.sql(f"""COPY (SELECT quadkey, tile_x, tile_y, avg_d_kbps, avg_u_kbps, avg_lat_ms, tests, devices
                            FROM '{url}'
                            WHERE tile_x BETWEEN {BBOX[0]} AND {BBOX[2]} AND tile_y BETWEEN {BBOX[1]} AND {BBOX[3]})
                        TO '{out}' (FORMAT parquet)""")
            n = con.sql(f"SELECT count(*), sum(tests) FROM '{out}'").fetchall()[0]
            print(f"  {out.name}: {n[0]} tiles, {n[1]} tests")


if __name__ == "__main__":
    main()
