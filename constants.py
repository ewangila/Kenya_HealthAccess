from pathlib import Path

# --- Directories ---
BASE_DIR = Path("..").resolve() if Path("../Data").exists() else Path(".").resolve()
RAW_DIR = BASE_DIR / "Data" / "raw"
PROCESSED_DIR = BASE_DIR / "Data" / "processed"
BOUNDARIES_DIR = RAW_DIR / "boundaries"

# --- Raw Input Files ---
OSM_PBF = RAW_DIR / "kenya-261117.osm.pbf"
OSM_EXTRACT_DATE = "2026-11-17"
WORLDPOP_TIF = RAW_DIR / "ken_ppp_2020_1km_Aggregated_UNadj.tif"
KNBS_COUNTY_XLSX = (
    RAW_DIR
    / "2019-Kenya-population-and-Housing-Census-Population-households-density-by-county.xlsx"
)
KNBS_SUBCOUNTY_XLSX = (
    RAW_DIR
    / "2019-Kenya-population-and-Housing-Census-Population-households-density-by-sub-county.xlsx"
)
COUNTIES_SHP = BOUNDARIES_DIR / "ken_admin1.shp"

# --- Processed Artifacts ---
SOURCE_LOG_JSON = PROCESSED_DIR / "source_log.json"
FACILITIES_RAW_PARQUET = PROCESSED_DIR / "facilities_raw.parquet"
FACILITIES_CLEAN_PARQUET = PROCESSED_DIR / "facilities_clean.parquet"
DEMAND_GRID_PARQUET = PROCESSED_DIR / "demand_grid_1km.parquet"
COUNTY_SUMMARY_CSV = PROCESSED_DIR / "county_accessibility_provisional.csv"
DEMAND_CLASSIFIED_PARQUET = PROCESSED_DIR / "demand_classified_mvp.parquet"
COUNTY_CLASS_SUMMARY_CSV = PROCESSED_DIR / "county_class_summary_mvp.csv"
BASELINE_LR_METRICS_JSON = PROCESSED_DIR / "baseline_lr_metrics.json"

# --- CRS & Spatial Parameters ---
CRS_GEOGRAPHIC = "EPSG:4326"
CRS_PROJECTED = "EPSG:32737"
EXPECTED_COUNTY_COUNT = 47
DEDUP_RADIUS_M = 30.0
COASTAL_SNAP_TOLERANCE_M = 1500.0
COASTAL_COUNTY_KEYS = {"MOMBASA", "KWALE", "KILIFI", "TANA RIVER", "LAMU"}
COAST_MAX_LAT = -1.665
COAST_MIN_LAT = -4.665
NAIROBI_CBD_LON_LAT = (36.8219, -1.2921)

# --- OSM Extraction & Facility Taxonomy ---
OSM_HEALTHCARE_FILTER = {
    "amenity": ["hospital", "clinic", "doctors", "pharmacy"],
    "healthcare": True,
}
PRIORITY_ORDER = ["hospital", "clinic", "doctors", "pharmacy", "other_healthcare"]
CATEGORY_MAP = {
    "hospital": "hospital",
    "clinic": "clinic",
    "dispensary": "clinic",
    "health_post": "clinic",
    "health_centre": "clinic",
    "health_center": "clinic",
    "centre": "clinic",
    "doctors": "doctors",
    "doctor": "doctors",
    "dentist": "doctors",
    "physician": "doctors",
    "optometrist": "doctors",
    "physiotherapist": "doctors",
    "midwife": "doctors",
    "nurse": "doctors",
    "pharmacy": "pharmacy",
    "chemist": "pharmacy",
    "laboratory": "other_healthcare",
    "blood_bank": "other_healthcare",
    "rehabilitation": "other_healthcare",
    "birthing_centre": "other_healthcare",
    "alternative": "other_healthcare",
}
NAME_PATTERNS = [
    (r"\b(hospital|referral|infirmary|medical\s+cent(re|er))\b", "hospital"),
    (r"\b(clinic|dispensary|health\s+cent(re|er)|maternity|nursing\s+home)\b", "clinic"),
    (r"\b(doctor|dr\.?|dental|dentist|optician|optical|physio|specialist)\b", "doctors"),
    (r"\b(pharmacy|chemist|pharma|drug\s*store)\b", "pharmacy"),
]

# --- County Normalization ---
COUNTY_ALIASES = {
    "NAIROBI CITY": "NAIROBI",
    "ELGEYOMARAKWET": "ELGEYO MARAKWET",
    "TAITATAVETA": "TAITA TAVETA",
    "THARAKANITHI": "THARAKA NITHI",
    "HOMABAY": "HOMA BAY",
    "TRANSNZOIA": "TRANS NZOIA",
}

# --- Classification & Modeling ---
THRESHOLDS_KM_PROVISIONAL = {
    "adequate_max": 5.0,
    "underserved_max": 15.0,
}
CLASS_ORDER = [
    "Adequately Served",
    "Underserved",
    "Severely Underserved",
]
FEATURE_COLS = [
    "log_pop_cell",
    "log_pop_3x3",
    "log_pop_5x5",
    "populated_neighbors_5x5",
    "log_county_density",
    "log_county_area",
    "lon",
    "lat",
    "dist_nairobi_km",
]
FORBIDDEN_FEATURE_TOKENS = ("dist_km", "dist_m", "nearest_", "facilit", "hospital")
N_SPLITS = 5
RANDOM_SEED = 42