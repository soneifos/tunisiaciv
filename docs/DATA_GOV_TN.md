# data.gov.tn sweep (2026-12-08)

Full catalogue listed through the CKAN API (`catalog.data.gov.tn/api/3/action/package_search`): **2,945 datasets**.
About a third come from the Ministry of Agriculture (already covered through catalog.agridata.tn), and many are
single-municipality files. Candidates were downloaded and checked (rows, coordinates, delegation field, date,
licence) before any verdict. The listing is cached in `data/raw/data_gov_tn/catalog.json`.

## Picks (next layers)

| Theme | Dataset (publisher) | What it holds | Use |
|---|---|---|---|
| Education | `etablissement-scolaire-public` + `etablissement-scolaire-prive` (Ministère de l'Éducation, 2026-03, ODbL) | 6,149 public schools (4,587 primary, 1,562 secondary) with GPS and delegation; private schools likewise | Replace the OSM school count (a lower bound) in Science: schools per 1,000 residents, by delegation and hex. 99.6 % of points fall inside Tunisia; the delegation is taken from the point, not from the name |
| Education | `examen-baccalaureat` (Ministère de l'Éducation, 2026-04, LNDPO) | Bac 2024 candidates registered / sitting / passing per regional education office (CRE) | Bac pass rate by governorate (CREs merged where a governorate has two, e.g. Tunis 1 + 2), Science lens |
| Heritage | `la-liste-des-monuments-tunisiens-classes-en-2020` (Institut National du Patrimoine, open licence) | 929 protected monuments with coordinates (degrees-minutes-seconds) and classification date | Official count of protected monuments per delegation, Culture lens, next to the Wikidata count |

## Checked, not used

| Theme | Dataset | Why not |
|---|---|---|
| Health | `centres-de-soins-de-sante-de-base-en-tunisie` (Ministère de la Santé, CC BY) | 1,442 basic health centres with delegation names but no coordinates and no date; looks incomplete (Ariana: 14 entries, Tunis: 40) |
| Health | `liste-des-etablissements-publics-de-sante-en-tunisie`, `liste-des-hopitaux-de-circonscription-en-tunisie` | 19 + 110 hospitals, governorate code only, no coordinates; OSM-based hospital distance stays |
| Health | `structures-et-etablissements-de-sante-accredites` (INEAS) | 33 accredited facilities: too few for a layer |
| Education | `statistiques-des-eleves-qui-reussissent-selon-les-etablissements` | Pass counts per school (1,453 schools, 92 % match the GPS list) but no school year and no licence stated |
| Education | `effectif-eleves-2024-2025` | Pupils per CRE: useful only as a denominator |
| Transport | SNCFT stations / lines, national stop register, TRANSTU, airports, louage lines | All 276 resources are hosted on data.transport.tn, which does not answer (timeout, 2026-12-08) -> blocked; retry later |
| Culture | Ministère des affaires culturelles (310 datasets) | Split by regional culture office (subsidies, staff, festivals); resources on openculture.gov.tn, which does not answer |
| Tourism | — | No dataset from the tourism ministry or ONTT in the catalogue; hotels stay from OSM |
| Social | `deploiement-des-cartes-amen` (by delegation), TMP transfers (by governorate) | Counts of social-assistance cards or transfers, with no clear reference period; not a neutral indicator without context |
| Sports | Ministère de la Jeunesse et des Sports (24 datasets) | Facility counts by governorate, 2017–2018 |
| Water | SONEDE (20 datasets) | By SONEDE region; the 2024 census household water access is finer |
| Energy | ANME, AGIL stations | National series; AGIL is one fuel company (208 stations) |
| Municipal | ~30 communes (Kélibia, Jemmel, Enfidha…) | Single-municipality files; many on openbaladiati.tn, which is gone |
