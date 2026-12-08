"""Fetch Wikidata (CC0) items for Tunisia via SPARQL: heritage, religious heritage, UNESCO, notable people.

Results are cached as raw JSON per query (data/raw/wikidata/<name>.json); --force refreshes.
Notable people: only deceased humans (P570 present) whose birthplace has coordinates in Tunisia, to avoid
profiling living persons.
"""
import json

import httpx

from pipeline.common.paths import force_flag, raw_dir

SOURCE_ID = "wikidata"
ENDPOINT = "https://query.wikidata.org/sparql"
UA = "tunisiaciv-pipeline/0.1 (open-data map of Tunisia)"

LABELS = """
  OPTIONAL { ?item rdfs:label ?fr FILTER(LANG(?fr) = "fr") }
  OPTIONAL { ?item rdfs:label ?ar FILTER(LANG(?ar) = "ar") }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?item wikibase:sitelinks ?sitelinks }"""

QUERIES = {
    # archaeological sites, ancient cities, ruins, ksour, forts, gates, palaces, Roman structures,
    # plus items with a cultural heritage designation (P1435): listed monument of Tunisia, World Heritage (part
    # of / tentative). Natural-only designations (Ramsar, biosphere reserve...) are left out.
    "heritage": """
SELECT DISTINCT ?item ?coord ?fr ?ar ?en ?sitelinks WHERE {
  ?item wdt:P17 wd:Q948; wdt:P625 ?coord.
  { VALUES ?k { wd:Q839954 wd:Q15661340 wd:Q109607 wd:Q89691 wd:Q1785071 wd:Q82117 wd:Q16560
                wd:Q7362268 wd:Q867143 wd:Q19757 wd:Q143912 wd:Q474 wd:Q6581615 }
    ?item wdt:P31/wdt:P279* ?k }
  UNION { VALUES ?d { wd:Q26696419 wd:Q43113623 wd:Q9259 wd:Q1459900 } ?item wdt:P1435 ?d }""" + LABELS + "\n}",
    # religious buildings with a Wikidata item: mosques, zawiyas, churches, synagogues, mausoleums, madrasas
    "religious": """
SELECT DISTINCT ?item ?coord ?fr ?ar ?en ?sitelinks ?kind WHERE {
  VALUES ?kind { wd:Q32815 wd:Q2001465 wd:Q16970 wd:Q34627 wd:Q162875 wd:Q132834 }
  ?item wdt:P17 wd:Q948; wdt:P625 ?coord; wdt:P31/wdt:P279* ?kind.""" + LABELS + "\n}",
    # UNESCO World Heritage: items carrying a World Heritage Site ID (P757) located in Tunisia
    "unesco": """
SELECT DISTINCT ?item ?coord ?fr ?ar ?en ?sitelinks ?whs WHERE {
  ?item wdt:P17 wd:Q948; wdt:P625 ?coord; wdt:P757 ?whs.""" + LABELS + "\n}",
    # deceased notable people born in a place in Tunisia (coordinates of the birthplace)
    "people": """
SELECT DISTINCT ?item ?coord ?fr ?ar ?en ?sitelinks ?birth ?death ?place WHERE {
  ?item wdt:P31 wd:Q5; wdt:P19 ?place; wdt:P570 ?death.
  ?place wdt:P17 wd:Q948; wdt:P625 ?coord.
  OPTIONAL { ?item wdt:P569 ?birth }""" + LABELS + "\n}",
}


def main() -> None:
    d = raw_dir(SOURCE_ID)
    for name, q in QUERIES.items():
        dest = d / f"{name}.json"
        if dest.exists() and not force_flag():
            print(f"  cached: {name}")
            continue
        r = httpx.post(ENDPOINT, data={"query": q, "format": "json"}, headers={"User-Agent": UA}, timeout=300)
        r.raise_for_status()
        rows = r.json()["results"]["bindings"]
        dest.write_text(json.dumps(rows, ensure_ascii=False))
        print(f"  {name}: {len(rows)} rows")


if __name__ == "__main__":
    main()
