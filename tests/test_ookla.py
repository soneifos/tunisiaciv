import pandas as pd
import pytest

from pipeline.process.ookla import MIN_TESTS, weighted_speed


def test_weighted_speed_by_tests_and_threshold():
    t = pd.DataFrame({"unit_id": ["A", "A", "A", "B"], "kind": ["fixed", "fixed", "mobile", "fixed"],
                      "tests": [10, 30, MIN_TESTS - 1, 100], "avg_d_kbps": [10_000, 30_000, 50_000, 5_000]})
    r = weighted_speed(t, "unit_id")
    assert r.loc["A", ("mbps", "fixed")] == pytest.approx((10 * 10 + 30 * 30) / 40)  # test-weighted mean
    assert pd.isna(r.loc["A", ("mbps", "mobile")])  # below the test threshold
    assert r.loc["B", ("mbps", "fixed")] == pytest.approx(5)
