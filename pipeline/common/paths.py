"""Project paths and small shared IO helpers."""
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"
WEB_DATA = ROOT / "web" / "public" / "data"
CONFIG = ROOT / "config"

# National 2024 census total (RGPH 2024, INS). Used for sanity checks only.
CENSUS_2024_TOTAL = 11_972_169


def raw_dir(source_id: str) -> Path:
    d = RAW / source_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def _verify_contexts():
    """TLS trust stores to try, in order; certificates are always verified.
    Some Tunisian public servers only validate against one of them: catalog.data.gov.tn omits an intermediate
    that the OS store resolves, while *.agridata.tn chains to TunTrust Root CA, present in certifi (Mozilla)
    but not in the macOS store."""
    import ssl

    import certifi
    import truststore
    return [truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT), ssl.create_default_context(cafile=certifi.where())]


def http_get(url: str, timeout: float = 120, headers: dict | None = None, **kw) -> httpx.Response:
    """GET with certificate verification against the OS store, then certifi."""
    err = None
    for ctx in _verify_contexts():
        try:
            return httpx.get(url, verify=ctx, timeout=timeout, follow_redirects=True,
                             headers={"User-Agent": "tunisiaciv-pipeline", **(headers or {})}, **kw)
        except httpx.ConnectError as e:  # includes certificate verification failures
            err = e
    raise err


def download(url: str, dest: Path, force: bool = False, timeout: float = 600, headers: dict | None = None) -> Path:
    """Download url to dest unless it already exists (idempotent cache)."""
    if dest.exists() and dest.stat().st_size > 0 and not force:
        print(f"  cached: {dest.relative_to(ROOT)}")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"  downloading {url}")
    err = None
    for ctx in _verify_contexts():
        try:
            with httpx.stream("GET", url, follow_redirects=True, timeout=timeout, verify=ctx,
                              headers={"User-Agent": "tunisiaciv-pipeline", **(headers or {})}) as r:
                r.raise_for_status()
                with open(tmp, "wb") as f:
                    f.writelines(r.iter_bytes(1 << 20))
            break
        except httpx.ConnectError as e:
            err = e
    else:
        raise err
    tmp.rename(dest)
    print(f"  saved {dest.relative_to(ROOT)} ({dest.stat().st_size / 1e6:.1f} MB)")
    return dest


def load_yaml(name: str) -> dict:
    return yaml.safe_load((CONFIG / name).read_text())


def force_flag() -> bool:
    import sys
    return "--force" in sys.argv

# Tunisia bounding box (lon_min, lat_min, lon_max, lat_max) with a small margin, from COD-AB admin0.
TUN_BBOX = (7.4, 30.1, 11.7, 37.6)


def crop_remote(url: str, dest: Path, force: bool = False, bbox=TUN_BBOX) -> Path:
    """Window-read a (global) remote GeoTIFF over HTTP range requests and save the Tunisia crop."""
    import rasterio
    from rasterio.windows import from_bounds

    if dest.exists() and not force:
        print(f"  cached: {dest.relative_to(ROOT)}")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"  window-reading {url}")
    with rasterio.Env(GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="3"):
        with rasterio.open(f"/vsicurl/{url}") as src:
            win = from_bounds(*bbox, transform=src.transform).round_offsets().round_lengths()
            data = src.read(1, window=win)
            prof = src.profile | {"height": data.shape[0], "width": data.shape[1],
                                  "transform": src.window_transform(win), "tiled": True,
                                  "blockxsize": 256, "blockysize": 256, "compress": "deflate"}
            scales, offsets = src.scales, src.offsets
    tmp = dest.with_suffix(".part.tif")
    with rasterio.open(tmp, "w", **prof) as dst:
        dst.write(data, 1)
        dst.scales, dst.offsets = scales, offsets
    tmp.rename(dest)
    return dest
