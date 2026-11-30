# Kenya Healthcare Accessibility: Project Plan

**Spatial Accessibility Modeling · Underserved-Area Classification · Facility Location Optimization (MCLP)**

| | |
|---|---|
| **Team** | Eugin Wangila (Lead) · Griffin Kinyua · Margret Karugu · Bryan Anunda |
| **Timeline** | 10 working days (23 Nov – 4 Dec 2026) |
| **Presentation** | 7–11 Dec 2026 (date to be confirmed) |
| **Methodology** | CRISP-DM |

## Contents

1. [Data Sources](#1-data-sources)
2. [The Golden Rules](#2-the-golden-rules)
3. [Environment](#3-environment)
4. [MVP](#4-mvp)
5. [Day-by-Day Plan](#5-day-by-day-plan-10-days)
6. [Risks and Mitigations](#6-risks-and-mitigations)
7. [Success Checklist](#7-success-checklist-end-of-day-10)
8. [Open Items](#8-open-items)
9. [Repository Structure](#9-repository-structure)

---

## 1. Data Sources

We work with three groups of data. Exact files and the population source are confirmed on Day 1–2.

| Source | File or dataset | Description |
|---|---|---|
| OpenStreetMap (Geofabrik) | `kenya-latest.osm.pbf` | Country-wide extract. Healthcare facilities (`amenity` and `healthcare` tags) and the road network are taken from it. |
| Boundary shapefiles (SHP) | County and sub-county boundaries | Hosted on GitHub (about 400 MB in total). Each dataset is extracted into its own folder with all components (`.shp`, `.shx`, `.dbf`, `.prj`). |
| Population data | Population grid or area estimates | Source to be confirmed by Margret on Day 2. Used to build populated demand units. |

## 2. The Golden Rules

1. **One person, one file per day.** No two people edit the same notebook on the same day.
2. **Parameters are declared once per notebook.** Paths, thresholds, speeds and other parameters go in a clearly labelled configuration cell at the top of the notebook and are passed to `src/` functions as arguments. They are never hard-coded inside functions.
3. **Notebooks for exploration, `src/` for reusable logic.**
4. **If you write a notebook, you write or update the matching `src/` module.**
5. **Branch → Work → Pull Request → Merge → Pull.** Never commit directly to `main`.
6. **Large data never goes to GitHub.** `data/raw/` is in `.gitignore`; the source log says where to download it.
7. **Everyone runs the shared `kenya` conda environment.** Any new package is added to `environment.yml` and announced in the group chat.
8. **Post a short update on your Kanban card every day.**

## 3. Environment

```bash
conda create -n kenya -c conda-forge python=3.11 geopandas pyrosm osmnx scikit-learn jupyter openpyxl
conda activate kenya
jupyter notebook
```

## 4. MVP

Agreed in the team meeting:

- A working classification that identifies **severely underserved areas**.
- A **reproducible notebook pipeline** that runs in the shared environment.

> **Note:** Straight-line distance may be used in the MVP only as a clearly labelled **provisional proxy**. It is replaced by road-network travel time in the final analysis.

## 5. Day-by-Day Plan (10 Days)

### Day 1 (Mon 23 Nov): Environment, Data Download, Business Understanding

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Share conda setup commands and repository link. Create the repo skeleton and `environment.yml`. Confirm the primary notebooks run. | Working shared environment, repo skeleton |
| Griffin | Set up the Kanban board with cards for all 10 days. Confirm the presentation date and the Sunday checkpoint time. | Live Kanban board, dates confirmed |
| Margret | Download and extract the SHP datasets into `data/raw/`, one folder per dataset. Check that every component file is present. | Organized `data/raw/` |
| Bryan | Write the business-understanding note: how results will help ministry allocation decisions, who the users are, what the project will not claim. | One-page business-understanding note |

### Day 2 (Tue 24 Nov): OSM Extraction and Population Data

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Download the Kenya OSM PBF. Extract healthcare features (`amenity` and `healthcare` tags) into `01_data_extraction.ipynb`. Write `src/osm_extractor.py`. | Initial facility dataset, `osm_extractor.py` |
| Griffin | Create `src/utils.py` (CRS handling, load and save helpers) and the data-source log with download links and dates. | `utils.py`, source log |
| Margret | Identify and load the population dataset and the administrative boundaries. Check coordinate reference systems. | Population and boundary files loaded |
| Bryan | Sketch Streamlit and Tableau wireframes (four Streamlit modules: Facility Explorer, Accessibility Explorer, Underserved-Area View, Optimization Scenario). | Wireframes |

### Day 3 (Wed 25 Nov): Data Profiling and Quality Audit

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Clean facility records: standardize categories, remove duplicates, validate geometries. Create `src/facility_cleaner.py`. | `facilities_clean` file, `facility_cleaner.py` |
| Griffin | Create `src/profiling.py` with reusable profiling functions (counts, missingness, duplicates, county coverage). | `profiling.py` |
| Margret | Complete `02_data_exploration.ipynb`: facility profile (counts, types, spatial distribution) and population profile (distribution by county). Map facilities. | Facility and population profiles, preliminary maps |
| Bryan | Write the data-quality and coverage summary (gaps, OSM completeness concerns) from Margret's and Eugin's outputs. | Data-quality summary |

### Day 4 (Thu 26 Nov): Demand Units and Provisional Accessibility

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Build populated demand units (grid cells or small areas) and compute a provisional nearest-facility measure, labelled provisional if straight-line. | `demand_units.csv` |
| Griffin | Create `src/accessibility.py` with the nearest-facility and population-weighted coverage functions. | `accessibility.py` |
| Margret | Define the three classes (Adequately Served, Underserved, Severely Underserved) with provisional travel-time criteria. Document the rationale in `03_accessibility_classes.ipynb`. | Labelled demand units |
| Bryan | Prepare the county-level summary tables needed by the Streamlit prototype. | `county_summary.csv` |

### Day 5 (Fri 27 Nov): MVP Baseline Model and Streamlit Prototype

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Prepare non-leaking features and the spatial (county-grouped) train and validation split. Create `src/feature_engineering.py`. | Modeling table, `feature_engineering.py` |
| Griffin | Train the Multinomial Logistic Regression baseline in `04_baseline_model.ipynb`. Report confusion matrix, macro F1, balanced accuracy, per-class precision and recall. | Baseline metrics |
| Margret | Identify severely underserved areas and map them. Create `src/evaluation.py` with the metric functions. | Underserved-area map, `evaluation.py` |
| Bryan | Build the first Streamlit prototype: facility map, county filter, class summaries. | `app/streamlit_app.py` prototype |

> **Sunday 29 Nov checkpoint (time to be confirmed):** demo the MVP, share findings, reassign Sprint 2 tasks, decide whether the FastAPI stretch goal goes ahead.

### Day 6 (Mon 30 Nov): Road Network and Model Comparison

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Extract the OSM road network and build the routable graph with OSMnx and NetworkX. Snap demand points and facilities to the network. Create `src/network.py`. | Road graph, `network.py` |
| Griffin | Train Random Forest and XGBoost for comparison in `05_model_comparison.ipynb`. | Comparison metrics |
| Margret | Document the road-class speed assumptions (in the `06_clustering.ipynb` configuration cell and the README) and run the spatial clustering (DBSCAN or HDBSCAN) in `06_clustering.ipynb`. | Speed assumptions, cluster outputs |
| Bryan | Draft the Tableau data model and the list of output tables the dashboard needs. | Tableau data requirements |

### Day 7 (Tue 1 Dec): Network Travel Time and Sensitivity Analysis

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Estimate network travel times and replace the straight-line proxy. Recompute the accessibility indicators. | `demand_units_network.csv` |
| Griffin | Retrain the models on the network-based classes and compare with the MVP results. | Updated model results |
| Margret | Run the sensitivity analysis on travel-time thresholds and road speeds. Compare network results with the straight-line proxy. | Sensitivity results |
| Bryan | Write the limitations section (OSM completeness, modeled speeds, thresholds as assumptions) and begin the technical report outline. | Limitations draft, report outline |

### Day 8 (Wed 2 Dec): MCLP Optimization

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Prepare candidate facility locations and implement MCLP with OR-Tools or Pyomo. Create `src/optimization.py`. | MCLP model, `optimization.py` |
| Griffin | Run MCLP scenarios across facility budgets and travel-time thresholds. Save the scenario results. | Scenario results tables |
| Margret | Compute coverage before and after optimization by county and the remaining underserved population. | Coverage comparison |
| Bryan | Finish the four Streamlit modules, including the Optimization Scenario module. | Streamlit app complete (local) |

### Day 9 (Thu 3 Dec): Tableau Dashboard, Report, Optional Stretch

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Export the curated output tables for Tableau. If the core is on track, start the FastAPI scenario-query endpoint using precomputed results. | Output tables, optional API |
| Griffin | Write `README.md` with setup and run instructions and the data-source log. Draft the presentation outline. | README, slides outline |
| Margret | Write the results sections of the technical report (accessibility classes, models, MCLP). | Report results sections |
| Bryan | Build the Tableau dashboard (KPIs, maps, charts, filters, explanatory notes) and add OpenStreetMap attribution everywhere. | Tableau dashboard |

### Day 10 (Fri 4 Dec): Final Checks and Rehearsal

| Person | Task | Deliverable |
|---|---|---|
| Eugin | Run the full pipeline in a clean `kenya` environment. Fix any module or path errors. | Pipeline verified |
| Griffin | Complete the presentation deck. Lead a full rehearsal and time each section. | Slides final, timing notes |
| Margret | Final review of the technical report and results. Practice the data and results sections. | Report final, ready to present |
| Bryan | Final check of Streamlit and Tableau. Practice the business-understanding and dashboard sections. | Dashboards verified, ready to present |

### Presentation week (7–11 Dec, date to be confirmed)

Final presentation and submission of the repository link, the dashboards and the report.

## 6. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Large datasets (about 400 MB) are hard to download or extract | Download early on Day 1; one member shares extracted copies if someone is blocked |
| Conda or geospatial modules fail to install for some members | Eugin gives step-by-step commands; members pair up to fix issues on Day 1 |
| Intermittent internet for several members | Share large files in advance; record decisions in writing in the group chat |
| Road-network workflow is not ready by Day 7 | Keep the labelled straight-line proxy for the MVP; start the graph on Day 6 |
| Compressed two-week window | Core before stretch; FastAPI is dropped first |

## 7. Success Checklist (End of Day 10)

- [ ] All members can run the notebooks in the shared `kenya` environment
- [ ] Facility dataset extracted from OSM, cleaned, with a source log and data-quality summary
- [ ] Demand units built with network-based accessibility indicators
- [ ] Three accessibility classes assigned, with sensitivity analysis
- [ ] Logistic Regression baseline evaluated, with Random Forest and XGBoost compared
- [ ] Spatial clustering completed
- [ ] MCLP results saved for several facility budgets and thresholds
- [ ] Streamlit dashboard works locally with all four modules
- [ ] Tableau dashboard complete
- [ ] All parameters are declared in a configuration cell per notebook, with no hard-coded values inside functions
- [ ] README has setup instructions, data download links and OSM attribution
- [ ] Technical report and presentation slides complete
- [ ] Kanban board is up to date
- [ ] Team has rehearsed at least once
- [ ] *Stretch:* FastAPI endpoint tested (only if the core is done)

## 8. Open Items

- [ ] Confirm the presentation date (7–11 Dec) and the time of the Sunday checkpoint.
- [ ] Confirm the population dataset and its source.
- [ ] Decide the Tableau edition and publishing route.
- [ ] Decide whether to attempt the FastAPI stretch goal.

## 9. Repository Structure

```text
kenya-healthcare-accessibility/
│
├── .gitignore
├── Project_Plan.md
├── README.md
├── environment.yml           # Shared conda environment
├── main.py                   # Full pipeline runner
│
├── app/
│   └── streamlit_app.py      # Interactive decision-support dashboard
│
├── data/
│   ├── processed/            # Clean outputs (facilities, demand units, scenarios)
│   └── raw/                  # Original data (not committed): OSM PBF, SHP folders, population
│
├── figures/                  # Generated maps and charts
│
├── models/                   # Saved models
│
├── notebooks/
│   ├── 00_business_understanding.ipynb
│   ├── 01_data_extraction.ipynb
│   ├── 02_data_exploration.ipynb
│   ├── 03_accessibility_classes.ipynb
│   ├── 04_baseline_model.ipynb
│   ├── 05_model_comparison.ipynb
│   ├── 06_clustering.ipynb
│   ├── 07_mclp_optimization.ipynb
│   └── 08_final_report.ipynb
│
├── presentation/
│
├── scripts/                  # Production wrappers for the notebooks
│
├── src/
│   ├── accessibility.py
│   ├── evaluation.py
│   ├── facility_cleaner.py
│   ├── feature_engineering.py
│   ├── network.py
│   ├── optimization.py
│   ├── osm_extractor.py
│   ├── profiling.py
│   └── utils.py
│
├── tableau/                  # Tableau exports
│   └── prep_tableau_data.py
│
└── api/                      # Stretch goal: FastAPI scenario-query service
```
