"""QA of built web assets: coverage, sanity, outliers, provenance. `python -m pipeline.qa [lens ...]`"""
import json
import sys

import pandas as pd

from pipeline.common.paths import CENSUS_2024_TOTAL, WEB_DATA, load_yaml
from pipeline.common.units import load_units


def load(p):
    return json.loads((WEB_DATA / p).read_text())


def load_lens(lid: str) -> dict:
    """Lens file with its value arrays turned back into {unit_id: value}, after checking their length."""
    hx = load("geo/hexes.json")
    order = {"admin2": hx["delegations"], "h3": [c[0] for c in hx["cells"]]}
    d = load(f"lenses/{lid}.json")
    for level, lv in d["levels"].items():
        cols = {"score": lv["score"]} if lv.get("score") else {}
        cols |= {f"m:{k}": v for k, v in lv["metrics"].items()}
        for k, arr in cols.items():
            assert len(arr) == len(order[level]), f"{lid} {level} {k}: {len(arr)} values for {len(order[level])} units"
        if lv.get("score"):
            lv["score"] = dict(zip(order[level], lv["score"]))
        lv["metrics"] = {k: dict(zip(order[level], v)) for k, v in lv["metrics"].items()}
    return d


def main(only: list[str]) -> int:
    idx, prov = load("index.json"), load("provenance.json")
    deleg = load_units("admin2").set_index("unit_id")
    hexes = load_units("h3").set_index("unit_id")
    problems = 0
    # source gaps documented in metrics.yaml: still listed below, not counted as problems
    known_gaps = {k: v["known_gaps"] for k, v in load_yaml("metrics.yaml")["metrics"].items() if "known_gaps" in v}
    sparse = {c[0] for c in load("geo/hexes.json")["cells"] if c[3]}  # per-resident measures null by design
    ids = [x["id"] for x in idx["lenses"] + idx["views"] if (not only or x["id"] in only)
           and not x.get("live") and not x.get("client")]
    live = [x["id"] for x in idx["lenses"] if x.get("live")]  # fetched by the browser: nothing to check here

    print("== 1. coverage (nulls)")
    if live:
        print(f"  live lenses (browser, Open-Meteo; coverage = coastal delegations only): {', '.join(live)}")
    for lid in ids:
        d = load_lens(lid)
        for level, units in (("admin2", deleg), ("h3", hexes)):
            lv = d["levels"][level]
            series = {"score": lv["score"]} if lv.get("score") else {}
            series |= lv["metrics"]
            if not series:
                print(f"  {lid:10s} {level:6s} no data yet (lens has no built metric)")
                continue
            for name, vals in series.items():
                s = pd.Series(vals).reindex(units.index)
                isna = s.isna()
                if level == "h3":
                    exp = int(isna[isna.index.isin(sparse)].sum())
                    isna &= ~isna.index.isin(sparse)
                    if exp:
                        print(f"  {lid:10s} {level:6s} {name}: {exp} null in sparse hexes (expected, shown as such)")
                s = s.where(~s.isna() | isna, 0)
                n = int(isna.sum())
                if n:
                    problems += name not in known_gaps
                    gov = (units.loc[s[s.isna()].index, "gov_fr"] if level == "admin2"
                           else deleg.loc[units.loc[s[s.isna()].index, "deleg_id"], "gov_fr"])
                    print(f"  {lid:10s} {level:6s} {name}: {n} null -> {gov.value_counts().to_dict()}"
                          + (f" (known gap: {known_gaps[name]})" if name in known_gaps else ""))
        print(f"  {lid:10s} checked")

    print("== 2. sanity")
    pop = load_lens("population")["levels"]
    for level in ("admin2", "h3"):
        tot = sum(v for v in pop[level]["metrics"]["population"].values() if v is not None)
        ok = abs(tot - CENSUS_2024_TOTAL) <= 1 if level == "admin2" else abs(tot - CENSUS_2024_TOTAL) < 100  # hexes: 6 s.f.
        problems += not ok
        print(f"  population {level}: {tot:,.0f} vs {CENSUS_2024_TOTAL:,} ({'OK' if ok else 'MISMATCH'}, web rounding)")
    print("  outliers (top/bottom 1% of delegations):")
    for lid in ids:
        for name, vals in load_lens(lid)["levels"]["admin2"]["metrics"].items():
            s = pd.Series(vals).dropna()
            if len(s) < 10:
                continue
            lo, hi = s.quantile(0.01), s.quantile(0.99)
            def fmt(part):
                if len(part) > 6:  # many ties (typically zero counts): summarise
                    return f"{len(part)} delegations at {part.min():.4g}–{part.max():.4g}"
                return ", ".join(f"{deleg.name_fr[u]} ({deleg.gov_fr[u]}) {v:.4g}" for u, v in part.items())
            print(f"    {name:24s} low: {fmt(s[s <= lo])} | high: {fmt(s[s >= hi])}")

    print("== 3. provenance")
    for m, meta in idx["metrics"].items():
        for level, x in meta["levels"].items():
            required = ("source_id",) if meta.get("live") else ("source_id", "year")  # live: date = forecast day
            missing = [k for k in required if x.get(k) in (None, "")]
            pm = prov["metrics"].get(m, {}).get("levels", {}).get(level)
            if missing or not pm or x["source_id"] not in prov["sources"]:
                problems += 1
                print(f"  {m} [{level}] missing {missing or 'provenance entry/source'}")
    for sid, s in prov["sources"].items():
        if not s.get("license"):
            problems += 1
            print(f"  source {sid}: no license")
    print(f"  {len(idx['metrics'])} metrics, {len(prov['sources'])} sources checked")

    print("== 4. explorer.json (same values as the lens files, aligned on the delegation list)")
    ex = load("explorer.json")
    n = len(ex["units"])
    if sorted(ex["units"]) != sorted(deleg.index):
        problems += 1
        print("  units differ from the delegation list")
    lens_vals = {}  # admin2 values as published in the lens/view files
    for x in idx["lenses"] + idx["views"]:
        if x.get("live") or x.get("client"):
            continue
        lv = load_lens(x['id'])["levels"]["admin2"]
        lens_vals.update(lv["metrics"])
        if lv.get("score"):
            lens_vals[f"score:{x['id']}"] = lv["score"]
    cols = {**ex["metrics"], **{f"score:{k}": v for k, v in ex["scores"].items()}}
    only_here = []  # registered indicators shown in no lens (e.g. terrain inputs): nothing to compare with
    for k, col in cols.items():
        ref = lens_vals.get(k)
        if ref is None and len(col) == n and k in idx["metrics"]:
            only_here.append(k)
            continue
        bad = len(col) != n or ref is None or any(
            (v is None) != (ref.get(u) is None) or (v is not None and abs(v - ref[u]) > 1e-3 * max(1, abs(v)))
            for u, v in zip(ex["units"], col))
        if bad:
            problems += 1
            print(f"  {k}: {'not in any lens file' if ref is None else 'values differ from the lens file'}")
    if only_here:
        print(f"  in the explorer only (no lens shows them): {', '.join(only_here)}")
    print(f"  {len(ex['metrics'])} indicators + {len(ex['scores'])} lens scores x {n} delegations checked")
    print(f"== {problems} problem(s)")
    return problems


if __name__ == "__main__":
    sys.exit(1 if main(sys.argv[1:]) else 0)
