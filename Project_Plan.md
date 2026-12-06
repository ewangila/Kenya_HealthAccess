# Kenya Healthcare Accessibility: Project Plan
Spatial Accessibility Modeling · Underserved-Area Classification · Facility Location Optimization (MCLP)

**Team:** Eugin Wangila (Lead) · Griffin Kinyua · Margret Karugu · Bryan Anunda 
**Phase leads:** Business Understanding: Bryan · Data Understanding and Preparation: Eugin · Modelling: Griffin · Evaluation: Margret · Deployment: Bryan 
**Timeline:** 9 Nov – 4 Dec 2026 (proposal 9–13 Nov, then a 7-day MVP and 5 days of Phase 2) · **Methodology:** CRISP-DM

## Data Sources
We have raw files from four sources:

### OpenStreetMap (Geofabrik) — 1 file
| File | Description |
| :--- | :--- |
| `kenya-261117.osm.pbf` | Country-wide extract. Healthcare facilities (amenity and healthcare tags) are extracted first. The road network is taken from it in Phase 2. |

### KNBS 2019 Population and Housing Census — 3 files
| File | Description |
| :--- | :--- |
| `2019 Census tables` | Official population by county and sub-county (47 counties). Used as the population benchmark. |

### WorldPop 2020 — 1 file
| File | Description |
| :--- | :--- |
| `1 km population raster` | Shows where people live inside each county. Adjusted to match the Census totals to build the 1 km demand grid. |

### Administrative boundaries (SHP)
| File | Description |
| :--- | :--- |
| `ken_admin0`, `ken_admin1` and related files | Country and county boundaries. Each dataset sits in its own folder with every component file (.shp, .shx, .dbf, .prj, .cpg). |

## The Golden Rules
* One person, one file per day. No two people edit the same file on the same day.
* `constants.py` is the single source of truth. Never hard-code anything.
* Notebooks for exploration. `src/` for reusable logic.
* If you write a notebook, you write or update the matching `src/` module.
* Branch → Work → Pull Request → Merge → Pull. Never commit directly to main.
* Large data never goes to GitHub. `Data/raw/` is in `.gitignore`. Raw files are never edited.
* Everyone runs the shared `kenya` conda environment. New packages are added to `environment.yml`.

## Leads and Support by CRISP-DM Phase
We are one team, and every phase is a team effort. Each phase has a lead and a support partner, but the lead does not do the work alone. The lead keeps the phase on track and makes sure it gets finished, while everyone takes part in the activities. We help each other across all phases, so each of us learns every part of the project.

| CRISP-DM phase | Lead | Support | Main activities |
| :--- | :--- | :--- | :--- |
| Business Understanding | Bryan | Griffin | Business understanding, project plan, class cut-offs and standards |
| Data Understanding and Preparation | Eugin | Margret | Facilities, population grid and boundaries notebooks, modelling table |
| Modelling | Griffin | Eugin | Class labels, Logistic Regression baseline, model comparison, clustering, MCLP |
| Evaluation | Margret | Bryan | Spatial split, metrics, leakage checks, limits, sensitivity analysis |
| Deployment | Bryan | Margret | Streamlit prototype and app, Tableau dashboard |

## DAY-BY-DAY PLAN (12 Days)
Days 1–7 follow the one-week MVP in the project proposal, which includes the Logistic Regression baseline. Straight-line distance is used in the MVP only as a labelled provisional proxy, and it is replaced by road-network travel time in Phase 2 (Days 8–12).

### Day 1 (Mon 16 Nov) — Data Download and Setup
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Download the Kenya OSM PBF and the other project files. Create the GitHub repository and the shared kenya environment. | Files downloaded, repository created |
| Griffin | Review the proposal and draft the modelling plan: target classes, candidate features and validation approach. | Modelling plan note |
| Margret | Download and organise all raw data: PBF, Census tables, population raster and boundary shapefiles with every component file. | Organised Data/raw/ |
| Bryan | Write the business understanding (CRISP-DM Phase 1) and the first version of this plan. | Business understanding document, project plan |

### Day 2 (Tue 17 – Fri 20 Nov) — Dataset Review, Exploration and Facility Profiling
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Complete healthcare_facilities.ipynb: freeze and hash the raw files, extract healthcare features from the PBF, profile missing values, standardize categories, remove duplicates within 30 m, join facilities to the 47 counties, save clean data. | source_log.json, facilities_raw.parquet, facilities_clean.parquet |
| Griffin | Review the datasets with the team and refine the modelling plan after exploration. | Updated modelling plan |
| Margret | Review the data-quality results. Make the preliminary facility map and county counts. | Facility map, data-quality summary |
| Bryan | Research travel-time or distance standards and check whether an official facility list exists to compare with OSM. | Standards note |

### Day 3 (Mon 23 – Wed 25 Nov) — Population, Boundaries and Demand Units
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Complete 02_population_demand_grid.ipynb: standardise Census data, build the 1 km demand grid and calculate provisional straight-line distance to the nearest facility and hospital for every populated cell. | demand_grid_1km.parquet, county_accessibility_provisional.csv |
| Griffin | With Bryan, turn the standards note into provisional class cut-offs for the three levels. | Draft cut-offs |
| Margret | Complete 03_boundaries.ipynb: load the boundary shapefiles, check the coordinate reference system and geometry validity, match county names with the Census. | Clean boundary file, boundary checks |
| Bryan | Decide which facility types count as healthcare access (for example, whether pharmacies count) and write the rule down. | Facility-type rule |

### Day 4 (Thu 26 Nov) — Accessibility Classes and Modelling Table
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Build the modelling table and feature steps using features that do not leak the answer. Create src/feature_engineering.py. | Modelling table, feature_engineering.py |
| Griffin | Complete 04_accessibility_classes.ipynb: apply the provisional cut-offs to label each demand unit Adequately Served, Underserved or Severely Underserved. | Labelled demand units |
| Margret | Design the spatial train and validation split (grouped by county) and write the leakage checks. | Split definition, leakage checklist |
| Bryan | Prepare the county summary tables needed by the Streamlit prototype. | county_summary.csv |

### Day 5 (Fri 27 Nov) — Logistic Regression Baseline
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Support the baseline: check scaling and class balance, update constants.py. | constants.py updated |
| Griffin | Complete 05_baseline_model.ipynb: train the Multinomial Logistic Regression baseline and save the model. | Baseline model |
| Margret | Create src/evaluation.py. Report confusion matrix, macro F1, balanced accuracy, and precision and recall for each class. | evaluation.py, baseline evaluation results |
| Bryan | Start app/streamlit_app.py: layout, facility map and county filter. | Streamlit skeleton |

### Day 6 (Sat 28 Nov) — Streamlit Prototype
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Make sure the result files the app reads are in Data/processed/ and load correctly. | App data files ready |
| Griffin | Add the baseline results to the app data and draft the README. | Baseline results file, README draft |
| Margret | Add the class summary view to the prototype and test it. | Class summaries in the app |
| Bryan | Finish the first Streamlit prototype: facility map, county filters and class summaries, with data sources and limits shown. | Working local prototype |

### Day 7 (Sun 29 Nov) — MVP Test, Limits and Presentation
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Run the whole MVP in a clean kenya environment and fix any path or module errors. | MVP pipeline verified |
| Griffin | Review and merge pull requests. Coordinate the demo. | All MVP pull requests merged |
| Margret | Complete 06_mvp_evaluation.ipynb: write the assumptions and limits of the MVP, including that straight-line distance is only a proxy. | Assumptions and limits |
| Bryan | Prepare screenshots and the short MVP report. Present the MVP to the group. | Short report, demo |

### Day 8 (Mon 30 Nov) — Road Network and Model Comparison
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Extract the OSM road network and build the routable graph with OSMnx and NetworkX. Create src/network.py. | Road graph, network.py |
| Griffin | Complete 08_model_comparison.ipynb: train Random Forest and XGBoost to compare with the baseline. | Comparison metrics |
| Margret | Document the road-class speed assumptions in constants.py and plan the sensitivity tests. | Speed assumptions, test plan |
| Bryan | Draft the Tableau data model and the list of output tables it needs. | Tableau data requirements |

### Day 9 (Tue 1 Dec) — Network Travel Time and Sensitivity
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Connect demand points and facilities to the network, estimate travel times and replace the straight-line proxy. | demand_units_network.csv |
| Griffin | Retrain the models on the network-based classes. Run clustering (DBSCAN or HDBSCAN) in 09_clustering.ipynb. | Updated model results, cluster outputs |
| Margret | Run the sensitivity analysis on cut-offs and speeds. Compare network results with the straight-line proxy. | Sensitivity results |
| Bryan | Write the limitations section and the technical report outline. | Limitations draft, report outline |

### Day 10 (Wed 2 Dec) — MCLP Optimization
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Prepare candidate facility locations. Create src/optimization.py. | Candidate locations, optimization.py |
| Griffin | Complete 10_mclp_optimization.ipynb: run the MCLP for several facility budgets and cut-offs and compare with a simple alternative. | MCLP scenario results |
| Margret | Calculate coverage before and after optimization by county, and the remaining underserved population. | Coverage comparison |
| Bryan | Finish the four Streamlit modules, including the Optimization Scenario module. | Streamlit app complete (local) |

### Day 11 (Thu 3 Dec) — Tableau, Report and README
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Export the output tables for Tableau and tidy the repository. If the core is on track, start the FastAPI endpoint (stretch goal). | Output tables, optional API |
| Griffin | Complete README.md with setup steps and data sources. Draft the presentation outline. | README, slides outline |
| Margret | Write the results sections of the technical report. | Report results sections |
| Bryan | Build the Tableau dashboard and add OpenStreetMap attribution everywhere. | Tableau dashboard |

### Day 12 (Fri 4 Dec) — Final Checks and Rehearsal
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| Eugin | Run the full pipeline in a clean environment. Fix any module or path errors. | Pipeline verified |
| Griffin | Complete the presentation deck. Lead a full rehearsal and time each section. | Slides final, timing notes |
| Margret | Final review of the report and results. Practise the evaluation section. | Report final, ready to present |
| Bryan | Final check of Streamlit and Tableau. Practise the business understanding and dashboard sections. | Dashboards verified, ready to present |

### Presentation Day (7–11 Dec, date to be confirmed)
| Person | Task | Deliverable |
| :--- | :--- | :--- |
| All | Final presentation and Q&A | Live presentation |
| All | Submit GitHub repository link | Submission |
| All | Submit Streamlit and Tableau dashboard links | Submission |
| All | Submit final report and notebooks | Submission |

## Success Checklist (End of Day 12)
* [ ] Facility dataset extracted, cleaned and documented, with a source log
* [ ] Demand grid built, with the provisional distance labelled as provisional in the MVP
* [ ] Boundaries reviewed and matched to Census county names
* [ ] Three accessibility classes assigned to demand units
* [ ] Logistic Regression baseline trained and evaluated with a spatial split
* [ ] Road-network travel time replaces the straight-line proxy
* [ ] Cut-off and speed sensitivity analysis completed
* [ ] Random Forest and XGBoost compared with the baseline
* [ ] Clustering and MCLP results saved for several budgets and cut-offs
* [ ] Streamlit dashboard runs locally with all four modules
* [ ] Tableau dashboard complete, with OpenStreetMap attribution
* [ ] MVP and full pipeline run end to end in a clean kenya environment
* [ ] All code uses constants.py with zero hard-coded values
* [ ] README has setup steps, data sources and download notes
* [ ] Technical report and presentation slides complete
* [ ] GitHub repository is accessible
* [ ] Team has rehearsed at least once
* [ ] Stretch: FastAPI endpoint tested (only if the core is done)

## Repository Structure
```
kenya-healthcare-accessibility/
├── .gitignore
├── Data/
│   ├── processed/
│   │   ├── county_accessibility_provisional.csv
│   │   ├── county_class_summary_mvp.csv
│   │   ├── demand_grid_1km.parquet
│   │   ├── facilities_clean.parquet
│   │   ├── facilities_raw.parquet
│   │   └── source_log.json
│   ├── processed.zip
│   └── raw/
│       ├── 2019-Kenya-population-and-Housing-Census-Population-households-density-by-administrative-units.xlsx
│       ├── 2019-Kenya-population-and-Housing-Census-Population-households-density-by-county.xlsx
│       ├── 2019-Kenya-population-and-Housing-Census-Population-households-density-by-sub-county.xlsx
│       ├── boundaries/
│       │   ├── ken_admin0.cpg
│       │   ├── ken_admin0.dbf
│       │   ├── ken_admin0.prj
│       │   ├── ken_admin0.shp
│       │   ├── ken_admin0.shx
│       │   ├── ken_admin1.cpg
│       │   ├── ken_admin1.dbf
│       │   ├── ken_admin1.prj
│       │   ├── ken_admin1.shp
│       │   ├── ken_admin1.shx
│       │   ├── ken_admin2.cpg
│       │   ├── ken_admin2.dbf
│       │   ├── ken_admin2.prj
│       │   ├── ken_admin2.shp
│       │   ├── ken_admin2.shx
│       │   ├── ken_adminlines.cpg
│       │   ├── ken_adminlines.dbf
│       │   ├── ken_adminlines.prj
│       │   ├── ken_adminlines.shp
│       │   ├── ken_adminlines.shx
│       │   ├── ken_adminpoints.cpg
│       │   ├── ken_adminpoints.dbf
│       │   ├── ken_adminpoints.prj
│       │   ├── ken_adminpoints.shp
│       │   └── ken_adminpoints.shx
│       ├── ken_admin_boundaries.xlsx
│       ├── ken_ppp_2020_1km_Aggregated_UNadj.tif
│       └── kenya-261117.osm.pbf
├── LICENSE
├── Notebooks/
│   ├── 00_business_understanding.ipynb
│   ├── 01_healthcare_facilities.ipynb
│   ├── 02_population_demand_grid.ipynb
│   ├── 03_accessibility_baseline_ml.ipynb
│   ├── 04_road_network_travel_time.ipynb
│   ├── 05_accessibility_modelling.ipynb
│   └── 06_clustering.ipynb
├── Project_Plan.md
├── app/
│   ├── requirements.txt
│   └── streamlit_app.py
├── environment.yml
├── outputs/
│   └── 06_clustering_evaluation/
│       ├── classification_best_model_confusion_matrix.csv
│       ├── classification_best_model_per_class.csv
│       ├── classification_cv_comparison.csv
│       ├── classification_unseen_test_comparison.csv
│       ├── clustering_evaluation_stability.csv
│       ├── clustering_noise_by_county.csv
│       ├── confusion_matrix_unseen_counties.png
│       ├── county_network_vs_mvp_proxy.csv
│       ├── mclp_budget_threshold_evaluation.csv
│       ├── mclp_coverage_curves.png
│       ├── mclp_network_vs_mvp_proxy.csv
│       └── sensitivity_thresholds_speeds_proxy.csv
├── repo_structure.txt
└── src/
    ├── __init__.py
    ├── constants.py
    ├── evaluation.py
    └── feature_engineering.py
```
