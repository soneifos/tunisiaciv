import pytest

from pipeline.process.inp_monuments import parse_coord


@pytest.mark.parametrize("s, v", [
    ("36°48'6.62\"N", 36 + 48 / 60 + 6.62 / 3600),
    ("10° 9'27.93\"E", 10 + 9 / 60 + 27.93 / 3600),
    ("33.505815°N", 33.505815),
    ("36° 50' 52° N", 36 + 50 / 60 + 52 / 3600),       # seconds marked with a degree sign
    ("35° 14′ 23″N", 35 + 14 / 60 + 23 / 3600),         # prime / double-prime characters
    ("10°38'16.76\"", 10 + 38 / 60 + 16.76 / 3600),      # no hemisphere letter
])
def test_parse_coord(s, v):
    assert parse_coord(s) == pytest.approx(v)


def test_parse_coord_rejects_garbage():
    assert parse_coord("Google Maps!") is None
    assert parse_coord(None) is None
