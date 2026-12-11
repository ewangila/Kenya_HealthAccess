# Kenya Healthcare Spatial Accessibility (`Kenya_HealthAccess`)

[![Python 3.11](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Geospatial](https://img.shields.io/badge/GIS-OSM%20%7C%20WorldPop%20%7C%20KNBS-2E8B57)](#data-sources)
[![Streamlit App](https://img.shields.io/badge/App-Streamlit-FF4B4B?logo=streamlit&logoColor=white)](https://kenyahealthaccess.streamlit.app/)
[![Tableau Dashboard](https://img.shields.io/badge/Dashboard-Tableau-E97627?logo=tableau&logoColor=white)](https://public.tableau.com/app/profile/bryan.anunda/viz/KenyaHealthcareAccessibilityDashboard_17965444801980/KenyaHealthcareAccessibilityOverview_)

**Geospatial machine learning and road-network routing pipeline evaluating healthcare facility accessibility across all 47 Kenyan counties using OpenStreetMap infrastructure, WorldPop population grids, and KNBS census data.**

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

Straight-line (Euclidean) buffer analyses systematically overestimate healthcare coverage in regions with sparse road networks, arid terrain, or geographic barriers. `Kenya_HealthAccess` replaces distance-only proxies with a **door-to-door multimodal travel-time model** and **spatially validated machine learning framework** across **663,007 populated 1 km² grid cells** (`47,564,296` calibrated residents) and **2,663 verified health facilities**.

The pipeline answers three core policy and planning questions:
1. **Where are the true travel-time bottlenecks?** Quantifying population shares within **30 minutes** (*Adequately Served*), **30–60 minutes** (*Underserved*), and **over 60 minutes** (*Severely Underserved*) for both primary/any facilities and referral hospitals.
2. **How much does off-road access matter?** Explicitly penalizing both ends of every trip—walking from a population cell to the nearest road node and walking from the destination road node to the facility entrance.
3. **Can spatial features predict accessibility tiers without spatial leakage?** Training and evaluating multiclass classifiers under **spatial `GroupKFold` cross-validation** to prevent optimistic inflation from spatial autocorrelation.

---

## Key Findings (National & County Level)

* **National Coverage (Any Verified Facility):** **96.17%** of Kenya's represented population (`47,564,296`) is within **60 minutes** of a verified health facility, while **3.83%** faces journeys exceeding one hour (`0.00%` disconnected from the largest strongly connected road component).
* **Arid & Semi-Arid Lands (ASAL) Disparities:** Northern and northeastern counties experience the steepest accessibility deficits, with more than a quarter to over a third of residents exceeding the 60-minute threshold.

### Top 5 Highest-Burden Counties (Ranked by Population > 60 Min from Any Facility)

| County | Calibrated Pop. | Pop.-Weighted Mean Time | Within 30 Min | 30–60 Min | Over 60 Min | Hospital Within 60 Min |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Turkana** | 926,976 | 70.67 min | 39.58% | 22.24% | **38.18%** | 61.58% |
| **Marsabit** | 459,785 | 57.47 min | 46.01% | 17.63% | **36.35%** | 63.54% |
| **Wajir** | 781,263 | 53.58 min | 39.61% | 24.32% | **36.07%** | 63.48% |
| **Mandera** | 867,457 | 43.11 min | 45.25% | 28.88% | **25.87%** | 73.62% |
| **Samburu** | 310,327 | 43.13 min | 48.37% | 26.18% | **25.44%** | 74.40% |

---

## Methodology & Pipeline Architecture

### Spatial Demand Grid & Population Calibration
* Aggregates **2020 WorldPop 1 km population rasters** across Kenya and calibrates grid cell counts to **2019 KNBS county census totals** across all 47 counties.
* Projects demand centroids and verified health facility coordinates into **`EPSG:32737` (WGS 84 / UTM Zone 37S)** for metric distance calculations.

### Baseline Accessibility Classification & Dashboard Export (`notebooks/03_accessibility_baseline_ml.ipynb`)
* **Provisional Distance Stratification:** Classifies 663,007 populated 1 km grid cells into three baseline equity tiers (`Adequately Served`, `Underserved`, `Severely Underserved`) using straight-line facility proximity.
* **Spatial Baseline Modeling:** Trains a leak-free Multinomial Logistic Regression classifier using spatial neighborhood context features and county-grouped `GroupKFold` cross-validation.
* **Artifact Export:** Generates county-level population and cell aggregations (`Data/processed/county_class_summary_mvp.csv`), out-of-fold validation metrics (`Data/processed/baseline_lr_metrics.json`), and cell-level probability predictions (`Data/processed/demand_classified_mvp.parquet`, excluded from Git).

### National Road-Network Travel-Time Modeling (`Notebooks/04_road_network_travel_time.ipynb`)
* **Offline Graph Extraction:** Parses the frozen Kenya OpenStreetMap extract (`Data/raw/kenya-261118.osm.pbf`) via `pyrosm`, retaining the largest strongly connected directed driving component (**658,248 nodes** and **1,679,086 directed edges**).
* **Deterministic Speed Imputation:** Assigns traversal speeds (`travel_time_min`) using valid OSM `maxspeed` tags with fallback defaults by `highway` class (`80 km/h` motorway/trunk, `65 km/h` primary, `50 km/h` secondary, `40 km/h` tertiary, `30 km/h` residential/unclassified, `20 km/h` service/track).
* **Dual-End Off-Road Walking Penalties:** Queries a `scipy.spatial.cKDTree` to snap demand centroids (`median: 4,180.4 m`) and health facilities (`median: 62.8 m`) to their nearest road nodes, converting straight-line snap distances into walking times at **5.0 km/h**.
* **Weighted Virtual-Source Reverse Dijkstra:** Reverses the directed road graph (`networkx`) and connects a virtual source node to every facility's snapped road node weighted by its facility-to-road walking penalty. Single-source Dijkstra computes minimum driving + destination-access times across the entire national network in two dedicated passes (**all verified facilities** and **hospitals only**), before adding origin demand-cell walking times.
* **Strict Tier Separation:** Keeps `Unreachable / Missing` routes isolated from finite journeys exceeding 60 minutes (`Severely Underserved`) so county shares sum cleanly to `100%`.

### Spatial Feature Engineering & Classification (`Notebooks/05_accessibility_modelling.ipynb`, `src/`)
* Categorizes cells into structured accessibility tiers (`Adequately Served`, `Underserved`, `Severely Underserved`, `Unreachable / Missing`).
* Engineers non-leaking spatial neighborhood features (local facility density, nearest-neighbor distances, and regional infrastructure context).
* Evaluates multiclass classifiers (including **Multinomial Logistic Regression**) using **spatial `GroupKFold` cross-validation** in `src/` so geographically adjacent cells are never split across training and validation folds.

## Interactive Dashboards & Decision-Support Application
- **Tableau Dashboard:** View the [Kenya Healthcare Accessibility Overview](https://public.tableau.com/app/profile/bryan.anunda/viz/KenyaHealthcareAccessibilityDashboard_17965444801980/KenyaHealthcareAccessibilityOverview_) on Tableau Public.
- **Streamlit App (`app/`):** Deployed at [Kenya Healthcare Accessibility](https://kenyahealthaccess.streamlit.app/).
- Reads lightweight Phase 2 artifacts (`Data/processed/county_accessibility_phase2.csv` and `Data/processed/facilities_clean.parquet`) for fast startup without loading the 663,007-row demand grid.
- **Interactive Tabs & Filters:**
  - **Sidebar Filters:** Filter dynamically across all 47 counties, facility categories (`hospital`, `clinic`, `doctors`, `pharmacy`, `other_healthcare`), and facility name search.
  - **Facility Explorer:** Interactive PyDeck map, KPI cards, facility type/county breakdowns, and downloadable filtered CSV exports.
  - **Access by County:** County comparisons for 30-minute and 60-minute coverage (any facility and hospitals only), population-weighted mean travel time (minutes), and facility density per 100,000 residents.
  - **Access Levels:** Population distribution across the four mutually exclusive Phase 2 travel-time tiers (**Adequately Served ≤ 30 min**, **Underserved 30–60 min**, **Severely Underserved > 60 min**, and **Unreachable / Missing**).
---

## Repository Structure

```text
Kenya_HealthAccess/
├── .devcontainer/                          # Development container configuration
├── Notebooks/
│   ├── 03_accessibility_baseline_ml.ipynb  # Phase 1 MVP: Distance stratification, spatial LR & dashboard exports
│   ├── 04_road_network_travel_time.ipynb   # Phase 2: OSM graph routing, off-road penalties & county exports
│   └── 05_accessibility_modelling.ipynb    # Phase 3: Accessibility tier classification & spatial ML modeling
├── src/                                    # Reusable spatial CV, feature engineering & evaluation modules
├── app/                                    # Interactive Streamlit web application
├── outputs/                                # Generated figures, diagnostic plots & evaluation outputs
├── Data/                                   # Data directory (large binaries excluded via .gitignore)
│   ├── raw/                                # kenya-261117.osm.pbf, WorldPop rasters, KNBS boundaries
│   └── processed/                          # county_accessibility_phase2.csv, facilities_clean.parquet, parquet grids
├── Project_Plan.md                         # Business understanding, objectives & milestone roadmap
├── environment.local.yml                   # Local Conda environment specification
├── requirements.txt                        # Python dependencies for Streamlit Cloud deployment
├── .gitignore                              # Git exclusion rules for large datasets and checkpoints
├── LICENSE                                 # MIT License
└── README.md                               # Project documentation
```

---

## Data Sources

| Dataset | Role in Pipeline | Resolution / Coverage |
| :--- | :--- | :--- |
| **OpenStreetMap (Geofabrik PBF)** | Directed driving road network & road hierarchy attributes | National (`658,248` nodes, `1,679,086` edges) |
| **WorldPop (2020 UN-Adjusted)** | Gridded population distribution | 1 km² grid (`663,007` populated cells) |
| **KNBS (2019 Census)** | County population calibration totals & administrative boundaries | 47 Kenyan counties (`47,564,296` total population) |
| **Verified Health Facility Registry** | Georeferenced facility & hospital destinations | `2,663` verified facilities across Kenya |

---

## Getting Started

### 1. Clone the Repository
```bash
git clone [https://github.com/ewangila/Kenya_HealthAccess.git](https://github.com/ewangila/Kenya_HealthAccess.git)
cd Kenya_HealthAccess
```

### 2. Create and Activate the Conda Environment
```bash
conda env create -f environment.local.yml
conda activate kenya
```

### 3. Prepare Local Data Inputs
Large geospatial binaries (`.osm.pbf`, `.parquet`, `.tif`, `.gpkg`) are excluded from version control via `.gitignore`. Place the required inputs in `Data/raw/` and `Data/processed/`:
* `Data/raw/kenya-261117.osm.pbf`
* `Data/processed/demand_grid_1km.parquet`
* `Data/processed/facilities_clean.parquet`

### 4. Run the Pipeline & App
1. Execute `Notebooks/03_accessibility_baseline_ml.ipynb` to generate `Data/processed/county_class_summary_mvp.csv`, `Data/processed/baseline_lr_metrics.json`, and `Data/processed/demand_classified_mvp.parquet`.
2. Execute `Notebooks/04_road_network_travel_time.ipynb` to generate `Data/processed/demand_grid_travel_time.parquet` and `Data/processed/county_accessibility_phase2.csv`.
3. Execute `Notebooks/05_accessibility_modelling.ipynb` to run accessibility tier classification and spatial cross-validation models.
4. Launch the Streamlit dashboard locally from the repository root (or open the live [Kenya Healthcare Accessibility App](https://kenyahealthaccess.streamlit.app/)):
   ```bash
   streamlit run app/streamlit_app.py
   ```

---

## Assumptions & Limitations

* **Off-Road Walking Approximation:** Off-road access legs use straight-line distance from cell centroids and facilities to the nearest road node at a constant `5.0 km/h`. Local footpaths, elevation slope, river crossings, and seasonal flooding are not explicitly modeled.
* **Static Travel Speeds:** Driving speeds are deterministic based on OSM `highway` tags and `maxspeed` metadata; diurnal traffic congestion (e.g., within Nairobi or Mombasa) and wet-season road degradation on unpaved tracks are not captured.
* **Facility Capacity & Service Readiness:** Routing measures physical travel time to verified facilities and hospitals without weighting by bed capacity, specialist staffing, or stock availability.

---

## Contributors

* **Eugin Wangila** — [@ewangila](https://github.com/ewangila)
* **Anunda** — [@AnundaTheScientist](https://github.com/AnundaTheScientist)
* **Margaret Karugu** — [@margaretkarugu39](https://github.com/margaretkarugu39)
* **Griffin Njoroge** — [@GriffinNjoroge](https://github.com/GriffinNjoroge)

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
