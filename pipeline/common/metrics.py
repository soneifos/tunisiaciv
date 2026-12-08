"""Standard long-format metric tables: unit_id, metric, value, year, source_id."""
import numpy as np
import pandas as pd

from pipeline.common.paths import PROCESSED

COLUMNS = ["unit_id", "metric", "value", "year", "source_id"]


def to_long(wide: pd.DataFrame, metrics: dict[str, str], year: int, source_id: str) -> pd.DataFrame:
    """wide: unit_id + columns; metrics: {column: metric_name}. NaN/inf stay null (never filled)."""
    out = []
    for col, name in metrics.items():
        v = pd.to_numeric(wide[col], errors="coerce").replace([np.inf, -np.inf], np.nan)
        out.append(pd.DataFrame({"unit_id": wide["unit_id"].values, "metric": name, "value": v.values,
                                 "year": year, "source_id": source_id}))
    return pd.concat(out, ignore_index=True)[COLUMNS]


def write_metrics(df: pd.DataFrame, source_id: str, level: str) -> None:
    assert list(df.columns) == COLUMNS, df.columns
    p = PROCESSED / f"{source_id}__{level}.parquet"
    df.to_parquet(p, index=False)
    nulls = df.groupby("metric")["value"].apply(lambda s: int(s.isna().sum()))
    print(f"  wrote {p.name}: {df.unit_id.nunique()} units, metrics={sorted(df.metric.unique())}, "
          f"nulls={nulls[nulls > 0].to_dict() or 0}")


def read_metrics(source_id: str, level: str) -> pd.DataFrame:
    return pd.read_parquet(PROCESSED / f"{source_id}__{level}.parquet")
