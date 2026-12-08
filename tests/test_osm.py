from pipeline.process.osm import categories, parse_tags


def test_parse_tags():
    s = '"amenity"=>"pharmacy","name:ar"=>"الصيدلية المركزية","name:fr"=>"Pharmacie \\"Centrale\\""'
    t = parse_tags(s)
    assert t["amenity"] == "pharmacy"
    assert t["name:ar"] == "الصيدلية المركزية"
    assert t["name:fr"] == 'Pharmacie "Centrale"'
    assert parse_tags(None) == {}


def test_categories_exact_keys():
    assert categories({"amenity": "pharmacy", "healthcare": "pharmacy"}) == ["pharmacy"]
    assert categories({"disused:amenity": "school"}) == []  # lifecycle prefixes are not the real thing
    assert categories({"amenity": "place_of_worship", "religion": "muslim"}) == ["place_of_worship"]
    assert categories({"aeroway": "aerodrome"}) == []  # airstrip without IATA code
    assert categories({"aeroway": "aerodrome", "iata": "TUN"}) == ["airport"]
