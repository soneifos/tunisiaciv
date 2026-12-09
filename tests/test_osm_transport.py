from pipeline.process.osm_transport import classify, is_station


def test_classify_keeps_main_roads_and_running_lines():
    assert classify("motorway", None, {}) == "motorway"
    assert classify("primary", None, {}) == "primary"
    assert classify("motorway_link", None, {}) is None  # slip roads left out
    assert classify(None, "rail", {"usage": "industrial"}) == "rail"  # phosphate lines kept
    assert classify(None, "rail", {"service": "siding"}) is None  # sidings, yards, spurs left out
    assert classify(None, "light_rail", {}) == "light_rail"
    assert classify(None, "abandoned", {}) is None


def test_station_excludes_metro_stops():
    assert is_station({"railway": "station"})
    assert is_station({"railway": "halt"})
    assert not is_station({"railway": "station", "station": "light_rail"})
    assert not is_station({"railway": "platform"})
