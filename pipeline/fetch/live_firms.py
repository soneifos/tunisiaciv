"""NASA FIRMS active fire detections, last 10 days -> web/public/data/live/fires.json (run daily by the Action).

VIIRS 375 m detections from NOAA-20 and NOAA-21 (Suomi NPP returns nothing at the moment; MODIS, 1 km, adds
nothing). The API allows 5 days per request, so two requests per satellite. Only detections inside Tunisia are
kept (delegation polygons of the web TopoJSON, so the Action needs no local data).

A detection is not always a fire: gas flares and industrial plants show up too. A detection within FIXED_M of a
fixed heat source (heat_sources.json: spots NASA typed "static land source" in a year of archive, see
pipeline/process/nasa_firms.py) is flagged as a probable fixed source.
"""
import io
import json
from datetime import UTC, date, datetime, timedelta

import geopandas as gpd
import httpx
import pandas as pd

from pipeline.common.paths import WEB_DATA
from pipeline.common.secrets import secret

SOURCE_ID = "nasa_firms"
API = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"
SOURCES = ["VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"]
BBOX = "7.4,30.1,11.7,37.6"  # west,south,east,north
DAYS = 10
SNAP_M = 500  # web delegation polygons are simplified: accept points this close to one
FIXED_M = 1000
METRIC_CRS = 32632


def fetch(today: date) -> pd.DataFrame:
    key = secret("FIRMS_MAP_KEY")
    parts = []
    for src in SOURCES:
        # most recent 5 days (today-4 .. today), then today-9 .. today-5
        for suffix in ["5", f"5/{today - timedelta(days=DAYS - 1)}"]:
            r = httpx.get(f"{API}/{key}/{src}/{BBOX}/{suffix}", timeout=120,
                          headers={"User-Agent": "tunisiaciv-pipeline"})
            if r.status_code != 200 or not r.text.startswith("latitude"):  # never echo the URL: it holds the key
                raise RuntimeError(f"FIRMS {src}: HTTP {r.status_code}: {r.text[:120].replace(key, '***')}")
            parts.append(parse(r.text))
    return pd.concat(parts, ignore_index=True).drop_duplicates()


def parse(csv_text: str) -> pd.DataFrame:
    d = pd.read_csv(io.StringIO(csv_text), dtype={"acq_time": str})
    hhmm = d.acq_time.str.zfill(4)
    d["utc"] = d.acq_date + "T" + hhmm.str[:2] + ":" + hhmm.str[2:] + "Z"
    return d[["latitude", "longitude", "acq_date", "utc", "satellite", "confidence", "frp", "daynight"]]


def in_tunisia(d: pd.DataFrame, deleg: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Keep detections inside (or within SNAP_M of) a delegation; add its id."""
    p = gpd.GeoDataFrame(d, geometry=gpd.points_from_xy(d.longitude, d.latitude), crs=4326).to_crs(METRIC_CRS)
    g = deleg[["id", "geometry"]].to_crs(METRIC_CRS)
    j = gpd.sjoin_nearest(p, g, how="inner", max_distance=SNAP_M).drop(columns="index_right")
    return j[~j.index.duplicated()]


def near_fixed(p: gpd.GeoDataFrame, sources: list) -> pd.Series:
    """True where a detection lies within FIXED_M of a fixed heat source ([lon, lat, ...] rows)."""
    s = gpd.GeoSeries(gpd.points_from_xy([r[0] for r in sources], [r[1] for r in sources]), crs=4326)
    s = s.to_crs(METRIC_CRS).union_all()
    return p.geometry.distance(s) <= FIXED_M


def main() -> None:
    today = datetime.now(UTC).date()
    raw = fetch(today)
    deleg = gpd.read_file(WEB_DATA / "geo" / "delegations.topo.json", layer="delegations").set_crs(4326)
    sources = json.loads((WEB_DATA / "heat_sources.json").read_text())["sources"]
    p = in_tunisia(raw, deleg)
    p["fixed"] = near_fixed(p, sources)
    p = p.sort_values("utc")
    out = {
        "generated": datetime.now(UTC).strftime("%Y-%m-%dT%H:%MZ"),
        "window": [str(today - timedelta(days=DAYS - 1)), str(today)],
        "source_id": SOURCE_ID,
        "satellites": SOURCES,
        "fields": ["lon", "lat", "utc", "satellite", "confidence (l|n|h)", "frp (MW)", "deleg",
                   "fixed (1 = within 1 km of a fixed heat source, e.g. gas flare or plant; 0 = probable fire)"],
        "fires": [[round(r.longitude, 4), round(r.latitude, 4), r.utc, r.satellite, r.confidence,
                   None if pd.isna(r.frp) else round(float(r.frp), 1), r.id, int(r.fixed)]
                  for r in p.itertuples()],
    }
    path = WEB_DATA / "live" / "fires.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    fixed = int(p.fixed.sum())
    print(f"  {len(raw)} detections in the bounding box, {len(p)} in Tunisia ({len(p) - fixed} probable fires, "
          f"{fixed} probable fixed sources) -> {path.relative_to(WEB_DATA.parent.parent.parent)}")


if __name__ == "__main__":
    main()
