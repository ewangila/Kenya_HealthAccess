# Kenya Healthcare Spatial Accessibility (`Kenya_HealthAccess`)

[![Geospatial](https://img.shields.io/badge/Domain-Geospatial_ML-2e7d32)](#methodology--pipeline-architecture)
[![Streamlit App](https://img.shields.io/badge/Streamlit_App-Live-FF4B4B?logo=streamlit&logoColor=white)](https://kenyahealthaccess.streamlit.app/)
[![Tableau Dashboard](https://img.shields.io/badge/Tableau_Dashboard-Live-E97627?logo=tableau&logoColor=white)](https://public.tableau.com/app/profile/bryan.anunda/viz/KenyaHealthcareAccessibilityDashboard_17965444801980/AccessibilityGapsOptimization)
[![Web App](https://img.shields.io/badge/Web_App-Live-0d9488)](https://kenya-healthaccess-app-py5o.onrender.com/index.html)
[![Backend API](https://img.shields.io/badge/Backend_API-Operational-16a34a)](https://kenya-healthaccess-api-mb6i.onrender.com)

*Geospatial machine learning and road-network routing pipeline evaluating healthcare facility accessibility across all 47 Kenyan counties using OpenStreetMap infrastructure, WorldPop population grids, and KNBS census data.*

---

## Table of Contents

- [Project Overview](#project-overview)
- [Key Findings (National & County Level)](#key-findings-national--county-level)
- [Methodology & Pipeline Architecture](#methodology--pipeline-architecture)
- [Repository Structure](#repository-structure)
- [Data Sources](#data-sources)
- [Getting Started](#getting-started)
- [Assumptions & Limitations](#assumptions--limitations)
- [Contributors](#contributors)
- [License](#license)

---

## Project Overview

Straight-line (Euclidean) buffer analyses systematically overestimate healthcare coverage in regions with sparse road networks, arid terrain, or geographic barriers. `Kenya_HealthAccess` replaces distance-only proxies with a **door-to-door multimodal travel-time model** and **spatially validated machine learning framework** across **663,007 populated 1 km² grid cells** (47,564,296 calibrated residents) and **2,663 verified health facilities**.

The pipeline answers three core policy and planning questions:

1. **Where are the true travel-time bottlenecks?** Quantifying population shares within **30 minutes** (*Adequately Served*), **30–60 minutes** (*Underserved*), and **over 60 minutes** (*Severely Underserved*) for both primary/any facilities and referral hospitals.
2. **How much does off-road access matter?** Explicitly penalizing both ends of every trip—walking from a population cell to the nearest road node and walking from the destination road node to the facility entrance.
3. **Can spatial features predict accessibility tiers without spatial leakage?** Training and evaluating multiclass classifiers under **spatial `GroupKFold` cross-validation** to prevent optimistic inflation from spatial autocorrelation.

---

## Key Findings (National & County Level)

- **National Coverage (Any Verified Facility):** **96.17%** of Kenya's represented population (47,564,296) is within **60 minutes** of a verified health facility, while **3.83%** faces journeys exceeding one hour (0.00% disconnected from the largest strongly connected road component).
- **Arid & Semi-Arid Lands (ASAL) Disparities:** Northern and northeastern counties experience the steepest accessibility deficits, with more than a quarter to over a third of residents exceeding the 60-minute threshold.

### Top 5 Highest-Burden Counties (Ranked by Population > 60 Min from Any Facility)

| County | Calibrated Pop. | Pop.-Weighted Mean Time | Within 30 Min | 30–60 Min | Over 60 Min | Hospital Within 60 Min |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Turkana** | 926,976 | 70.67 min | 39.58% | 22.24% | **38.18%** | 61.58% |
| **Marsabit** | 459,785 | 57.47 min | 46.01% | 17.63% | **36.35%** | 63.54% |
| **Wajir** | 781,263 | 53.58 min | 39.61% | 24.32% | **36.07%** | 63.48% |
| **Mandera** | 867,457 | 43.11 min | 45.25% | 28.88% | **25.87%** | 73.62% |
| **Samburu** | 310,327 | 43.13 min | 48.37% | 26.18% | **25.44%** | 74.40% |

---

## Methodology & Pipeline Architecture

### Spatial Demand Grid & Population Calibration

- Aggregates **2020 WorldPop 1 km population rasters** across Kenya and calibrates grid cell counts to **2019 KNBS county census totals** across all 47 counties.
- Projects demand centroids and verified health facility coordinates into **`EPSG:32737` (WGS 84 / UTM Zone 37S)** for metric distance calculations.

### Baseline Accessibility Classification & Dashboard Export (`Notebooks/03_accessibility_baseline_ml.ipynb`)

- **Provisional Distance Stratification:** Classifies 663,007 populated 1 km grid cells into three baseline equity tiers (`Adequately Served`, `Underserved`, `Severely Underserved`) using straight-line facility proximity.
- **Spatial Baseline Modeling:** Trains a leak-free Multinomial Logistic Regression classifier using spatial neighborhood context features and county-grouped `GroupKFold` cross-validation.
- **Artifact Export:** Generates county-level population and cell aggregations (`Data/processed/county_class_summary_mvp.csv`), out-of-fold validation metrics (`Data/processed/baseline_lr_metrics.json`), and cell-level probability predictions (`Data/processed/demand_classified_mvp.parquet`, excluded from Git).

### National Road-Network Travel-Time Modeling (`Notebooks/04_road_network_travel_time.ipynb`)

- **Offline Graph Extraction:** Parses the frozen Kenya OpenStreetMap extract (`Data/raw/kenya-261118.osm.pbf`) via `pyrosm`, retaining the largest strongly connected directed driving component (**658,248 nodes** and **1,679,086 directed edges**).
- **Deterministic Speed Imputation:** Assigns traversal speeds (`travel_time_min`) using valid OSM `maxspeed` tags with fallback defaults by highway class (80 km/h motorway/trunk, 65 km/h primary, 50 km/h secondary, 40 km/h tertiary, 30 km/h residential/unclassified, 20 km/h service/track).
- **Dual-End Off-Road Walking Penalties:** Queries a `scipy.spatial.cKDTree` to snap demand centroids (median: 4,180.4 m) and health facilities (median: 62.8 m) to their nearest road nodes, converting straight-line snap distances into walking times at **5.0 km/h**.
- **Weighted Virtual-Source Reverse Dijkstra:** Reverses the directed road graph (`networkx`) and connects a virtual source node to every facility's snapped road node weighted by its facility-to-road walking penalty. Single-source Dijkstra computes minimum driving + destination-access times across the entire national network in two dedicated passes (**all verified facilities** and **hospitals only**), before adding origin demand-cell walking times.
- **Strict Tier Separation:** Keeps `Unreachable / Missing` routes isolated from finite journeys exceeding 60 minutes (`Severely Underserved`) so county shares sum cleanly to 100%.

### Spatial Feature Engineering & Classification (`Notebooks/05_accessibility_modelling.ipynb`, `src/`)

- Categorizes cells into structured accessibility tiers (`Adequately Served`, `Underserved`, `Severely Underserved`, `Unreachable / Missing`).
- Engineers non-leaking spatial neighborhood features (local facility density, nearest-neighbor distances, and regional infrastructure context).
- Evaluates multiclass classifiers (including **Multinomial Logistic Regression** and **Random Forest**) using **spatial `GroupKFold` cross-validation** in `src/` so geographically adjacent cells are never split across training and validation folds.

### Interactive Dashboards & Decision-Support Application

#### Tableau & Streamlit Analytics

- **Tableau Dashboard:** View the [Kenya Healthcare Accessibility Overview](https://public.tableau.com/app/profile/bryan.anunda/viz/KenyaHealthcareAccessibilityDashboard_17965444801980/AccessibilityGapsOptimization) on Tableau Public.
- **Streamlit App (`app/`):** Deployed at [Kenya Healthcare Accessibility](https://kenyahealthaccess.streamlit.app/).
  - Reads lightweight Phase 2 artifacts (`Data/processed/county_accessibility_phase2.csv` and `Data/processed/facilities_clean.parquet`) for fast startup without loading the 663,007-row demand grid.
  - **Sidebar Filters:** Filter dynamically across all 47 counties, facility categories (`hospital`, `clinic`, `doctors`, `pharmacy`, `other_healthcare`), and facility name search.
  - **Facility Explorer:** Interactive PyDeck map, KPI cards, facility type/county breakdowns, and downloadable filtered CSV exports.
  - **Access by County:** County comparisons for 30-minute and 60-minute coverage (any facility and hospitals only), population-weighted mean travel time (minutes), and facility density per 100,000 residents.
  - **Access Levels:** Population distribution across the four mutually exclusive Phase 2 travel-time tiers (*Adequately Served ≤ 30 min*, *Underserved 30–60 min*, *Severely Underserved > 60 min*, and *Unreachable / Missing*).

#### Live Web Application & REST API

- **Frontend Platform (`frontend/`):** Deployed at [Kenya HealthAccess Web App](https://kenya-healthaccess-app-py5o.onrender.com/index.html), providing six interactive analytics modules:
  1. **National Overview** — National travel-time KPIs (`47,564,296` modelled population, `10.85 min` weighted average travel time, `92.07%` within 30 min, `3.82%` over 60 min) and sortable county rankings.
  2. **Accessibility Map** — Spatial view of county-level accessibility indicators.
  3. **County Explorer** — County-by-county breakdown across all 47 counties.
  4. **MCLP Scenarios** — Maximal Covering Location Problem optimization scenarios.
  5. **Proposed Facilities** — Candidate facility site recommendations.
  6. **Methodology & Data** — Pipeline documentation and data sources.
- **Backend API:** Hosted at `https://kenya-healthaccess-api-mb6i.onrender.com` (**State:** Operational).
  - `GET /overview` — Returns national baseline travel-time summary metrics.
  - `GET /counties` — Returns validated accessibility metrics and population figures for all 47 counties.
- **Current Implementation State:**
  - Live API caching and manual cache refresh (`Clear Cache & Reload Live Data` / `Fetch Fresh Data`) are active in the frontend.
  - Verified 47-county boundary polygons (`HDX COD-AB` / `geoBoundaries KEN-ADM1` in `EPSG:4326`) are pending integration into `frontend/assets/data/`; the map view currently renders directly from `/counties` attributes and centroids until a verified GeoJSON layer is added.

---

## Repository Structure

```text
Kenya_HealthAccess/
├── .devcontainer/                          # Development container configuration
├── Dashboard/                              # Tableau workbooks, dashboard screenshots & visual reports
├── Data/
│   └── processed/                          # Calibrated county summaries, clean facilities & model metrics
├── Notebooks/
│   ├── 03_accessibility_baseline_ml.ipynb  # Phase 1 MVP: Distance stratification, spatial LR & dashboard exports
│   ├── 04_road_network_travel_time.ipynb   # Phase 2: OSM graph routing, off-road penalties & county exports
│   └── 05_accessibility_modelling.ipynb    # Phase 3: Spatial feature engineering, GroupKFold CV & MCLP modeling
├── app/                                    # Streamlit decision-support application & CORS-enabled API service
├── frontend/                               # Static GIS web application (National Overview, Map, County Explorer, MCLP)
├── models/                                 # Serialized accessibility tier classifiers & MCLP optimization artifacts
├── outputs/                                # Generated figures, summary tables, frontend & API export assets
├── presentations/                          # Technical and non-technical stakeholder slide decks
├── src/                                    # Modular Python source code for preprocessing, modeling & evaluation
├── .gitignore                              # Git exclusion rules (raw PBFs, large parquets, checkpoints)
├── LICENSE                                 # MIT License
├── Project_Plan.md                         # Project milestones, architecture specs & task roadmap
├── README.md                               # Project documentation
├── environment.local.yml                   # Conda environment specification (Python 3.11 + geospatial stack)
└── requirements.txt                        # Python package dependencies for deployment
```
---

## Data Sources

- **Population Grids:** [WorldPop](https://www.worldpop.org/) 2020 unconstrained 1 km gridded population estimates for Kenya (`EPSG:4326`), calibrated to county totals.
- **Census Totals:** Kenya National Bureau of Statistics (KNBS) 2019 Kenya Population and Housing Census county population benchmarks across all 47 counties.
- **Road Network & Health Facilities:** [OpenStreetMap](https://www.openstreetmap.org/) / Geofabrik Kenya extract (`kenya-261118.osm.pbf`) parsed via `pyrosm` for drivable road graphs and verified healthcare facilities.
- **Administrative Metadata:** Humanitarian Data Exchange (HDX) Kenya COD-AB administrative tables and centroids (with polygon GeoJSON integration pending).

---

## Getting Started

### 1. Clone the Repository

```bash
git clone [https://github.com/ewangila/Kenya_HealthAccess.git](https://github.com/ewangila/Kenya_HealthAccess.git)
cd Kenya_HealthAccess
```

### 2. Set Up the Python Environment

Using Conda (`environment.local.yml`):

```bash
conda env create -f environment.local.yml
conda activate kenya
```

Or using `pip` (`requirements.txt`):

```bash
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Run the Streamlit Dashboard Locally

```bash
streamlit run app/app.py
```

### 4. Serve the Web Frontend Locally

```bash
python -m http.server 8080 --directory frontend
```

Open `http://localhost:8080/index.html` in your browser; the frontend connects to the live REST API at `https://kenya-healthaccess-api-mb6i.onrender.com`.

---

## Assumptions & Limitations

- **Off-Road Walking Speed:** Straight-line off-road connector distances between demand/facility centroids and nearest road nodes assume a uniform **5.0 km/h** walking speed without accounting for terrain slope, rivers, or land-cover impedance.
- **Speed & Traffic Dynamics:** Road segment traversal times rely on OSM `maxspeed` tags and highway-class fallback speeds; diurnal congestion, seasonal flooding, and road surface degradation are not modeled.
- **Facility & OSM Completeness:** Healthcare facility coverage reflects verified OpenStreetMap entries (2,663 facilities) and may underrepresent informal or newly commissioned community health units.
- **County Boundary Polygons:** `frontend/assets/data/` currently contains administrative attributes and centroids only; choropleth polygon rendering is deferred until a verified `EPSG:4326` GeoJSON layer (`HDX COD-AB` or `geoBoundaries KEN-ADM1`) is added.

---

## Contributors

- **Eugin Wangila** ([@ewangila](https://github.com/ewangila))
- **Anunda** ([@AnundaTheScientist](https://github.com/AnundaTheScientist))
- **Margaret Karugu** ([@margaretkarugu39](https://github.com/margaretkarugu39))
- **Griffin Njoroge** ([@GriffinNjoroge](https://github.com/GriffinNjoroge))

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
