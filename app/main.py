
from pathlib import Path
import json

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware


# ============================================================
# 1. PROJECT CONFIGURATION
# ============================================================

# Locate the project root directory
BASE_DIR = Path(__file__).resolve().parents[1]

# Locate all API datasets in one directory
API_DATA_DIR = BASE_DIR / "outputs" / "api_files"

COUNTY_FILE = API_DATA_DIR / "county_accessibility_phase2.csv"
SCENARIO_FILE = API_DATA_DIR / "mclp_scenario_summary.csv"
SITES_FILE = API_DATA_DIR / "mclp_selected_sites.csv"
CANDIDATE_FILE = API_DATA_DIR / "mclp_candidate_sites.csv"
METADATA_FILE = API_DATA_DIR / "scenario_metadata.json"

# Allowed planning scenario parameters
VALID_THRESHOLDS = [30, 45, 60]
VALID_BUDGETS = [10, 25, 50, 100]


# ============================================================
# 2. FASTAPI APPLICATION
# ============================================================

app = FastAPI(
    title="Kenya Healthcare Accessibility API",
    description=(
        "Backend service for Kenya healthcare accessibility "
        "and planning. Provides county accessibility indicators, "
        "healthcare planning scenarios and recommended facility locations."
    ),
    version="2.0.0"
)

# ============================================================
# 2.1 CORS CONFIGURATION
# ============================================================

ALLOWED_ORIGINS = [
    "https://kenya-healthaccess-app-py5o.onrender.com",
    "http://localhost:8080",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

# ============================================================
# 3. DATA LOADING AND VALIDATION
# ============================================================

def load_csv(file_path: Path) -> pd.DataFrame:
    """Load and validate a project CSV file."""

    if not file_path.exists():
        raise HTTPException(
            status_code=500,
            detail=(
                f"Required project data is unavailable: "
                f"{file_path.name}"
            )
        )

    try:
        df = pd.read_csv(file_path)

        if df.empty:
            raise HTTPException(
                status_code=500,
                detail=f"The project data file is empty: {file_path.name}"
            )

        return df

    except pd.errors.EmptyDataError:
        raise HTTPException(
            status_code=500,
            detail=(
                f"The project data file contains no readable data: "
                f"{file_path.name}"
            )
        )

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail=f"Unable to read project data: {file_path.name}"
        )


def validate_columns(
    df: pd.DataFrame,
    required_columns: list,
    dataset_name: str
):
    """Check whether a dataset contains all required columns."""

    missing_columns = [
        column
        for column in required_columns
        if column not in df.columns
    ]

    if missing_columns:
        raise HTTPException(
            status_code=500,
            detail=(
                f"{dataset_name} is missing required columns: "
                f"{missing_columns}"
            )
        )


# ============================================================
# 4. GENERAL API ENDPOINTS
# ============================================================

@app.get("/", tags=["General"])
def home():
    """Return basic API service information."""

    return {
        "service": "Kenya Healthcare Accessibility",
        "version": "2.0.0",
        "status": "operational",
        "message": (
            "The healthcare accessibility data service "
            "is running successfully."
        ),
        "purpose": (
            "Provides county accessibility indicators, "
            "healthcare planning scenarios and candidate locations."
        )
    }


@app.get("/health", tags=["General"])
def health_check():
    """Check API status and availability of required datasets."""

    required_files = {
        "county_accessibility": COUNTY_FILE,
        "scenario_summary": SCENARIO_FILE,
        "selected_sites": SITES_FILE,
        "candidate_sites": CANDIDATE_FILE,
        "scenario_metadata": METADATA_FILE
    }

    missing_files = [
        name
        for name, file_path in required_files.items()
        if not file_path.exists()
    ]

    if missing_files:
        raise HTTPException(
            status_code=503,
            detail={
                "status": "unhealthy",
                "message": "One or more required datasets are unavailable.",
                "missing_datasets": missing_files
            }
        )

    return {
        "status": "healthy",
        "message": "API and all required datasets are available."
    }


# ============================================================
# 5. NATIONAL ACCESSIBILITY OVERVIEW
# ============================================================

@app.get("/overview", tags=["Accessibility"])
def get_national_overview():
    """Return national healthcare accessibility indicators."""

    df = load_csv(COUNTY_FILE)

    required_columns = [
        "county",
        "total_pop",
        "pop_weighted_tt_any_min",
        "pct_pop_within_30min",
        "pct_pop_over_60min"
    ]

    validate_columns(
        df,
        required_columns,
        "Accessibility data"
    )

    # Ensure population and accessibility indicators are numeric
    numeric_columns = [
        "total_pop",
        "pop_weighted_tt_any_min",
        "pct_pop_within_30min",
        "pct_pop_over_60min"
    ]

    try:
        df[numeric_columns] = df[numeric_columns].apply(
            pd.to_numeric,
            errors="raise"
        )
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=500,
            detail="Accessibility data contains invalid numeric values."
        )

    if (
        not df[numeric_columns].notna().all().all()
        or (df["total_pop"] < 0).any()
    ):
        raise HTTPException(
            status_code=500,
            detail="Accessibility data contains missing or invalid values."
        )

    total_population = df["total_pop"].sum()

    if total_population <= 0:
        raise HTTPException(
            status_code=500,
            detail="Invalid population totals in the accessibility dataset."
        )

    # Calculate population-weighted national indicators
    weighted_travel_time = (
        df["pop_weighted_tt_any_min"] * df["total_pop"]
    ).sum() / total_population

    within_30_minutes = (
        df["pct_pop_within_30min"] * df["total_pop"]
    ).sum() / total_population

    over_60_minutes = (
        df["pct_pop_over_60min"] * df["total_pop"]
    ).sum() / total_population

    return {
        "total_population": round(float(total_population)),
        "counties_covered": int(df["county"].nunique()),
        "weighted_average_travel_time_min": round(
            float(weighted_travel_time), 2
        ),
        "population_within_30_minutes_pct": round(
            float(within_30_minutes), 2
        ),
        "population_over_60_minutes_pct": round(
            float(over_60_minutes), 2
        )
    }


# ============================================================
# 6. COUNTY ACCESSIBILITY ENDPOINTS
# ============================================================

@app.get("/counties", tags=["Accessibility"])
def get_counties():
    """Return accessibility indicators for all counties."""

    df = load_csv(COUNTY_FILE)

    required_columns = [
        "county",
        "total_pop",
        "pop_weighted_tt_any_min",
        "pct_pop_within_30min",
        "pct_pop_over_60min"
    ]

    validate_columns(
        df,
        required_columns,
        "Accessibility data"
    )

    return df.to_dict(orient="records")


@app.get("/accessibility/{county}", tags=["Accessibility"])
def get_county_accessibility(county: str):
    """Return accessibility results for a specific county."""

    df = load_csv(COUNTY_FILE)

    validate_columns(
        df,
        ["county"],
        "Accessibility data"
    )

    county_search = county.strip().casefold()

    matches = df[
        df["county"].astype(str).str.strip().str.casefold()
        == county_search
    ]

    if matches.empty:
        raise HTTPException(
            status_code=404,
            detail=f"No accessibility results found for county: {county}"
        )

    return matches.iloc[0].to_dict()


# ============================================================
# 7. MCLP SCENARIO ENDPOINTS
# ============================================================

@app.get("/scenarios", tags=["Planning Scenarios"])
def get_scenarios():
    """Return baseline and optimized MCLP scenario results."""

    df = load_csv(SCENARIO_FILE)

    return df.to_dict(orient="records")


@app.get("/scenario-comparison", tags=["Planning Scenarios"])
def compare_scenarios(
    threshold_min: int = Query(default=30)
):
    """Compare baseline and optimized MCLP scenarios."""

    if threshold_min not in VALID_THRESHOLDS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Threshold must be one of "
                f"{VALID_THRESHOLDS} minutes."
            )
        )

    df = load_csv(SCENARIO_FILE)

    required_columns = [
        "scenario",
        "budget_p",
        "threshold_min",
        "baseline_coverage_pct",
        "optimized_coverage_pct",
        "additional_pop_covered",
        "coverage_lift_pp"
    ]

    validate_columns(
        df,
        required_columns,
        "Scenario data"
    )

    # Convert threshold values to numeric before filtering
    df["threshold_min"] = pd.to_numeric(
        df["threshold_min"],
        errors="coerce"
    )

    comparison = df[
        df["threshold_min"] == threshold_min
    ].sort_values("budget_p")

    if comparison.empty:
        raise HTTPException(
            status_code=404,
            detail=(
                f"No scenarios found for the "
                f"{threshold_min}-minute threshold."
            )
        )

    return comparison.to_dict(orient="records")


# ============================================================
# 8. FACILITY LOCATION RECOMMENDATIONS
# ============================================================

@app.get("/recommendations", tags=["Facility Planning"])
def get_recommendations(
    threshold_min: int | None = Query(default=None, ge=1),
    budget_p: int | None = Query(default=None, ge=1)
):
    """Return selected candidate locations for a planning scenario."""

    # Validate the requested planning parameters
    if (
        threshold_min is not None
        and threshold_min not in VALID_THRESHOLDS
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Invalid threshold. Choose from "
                f"{VALID_THRESHOLDS} minutes."
            )
        )

    if (
        budget_p is not None
        and budget_p not in VALID_BUDGETS
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Invalid budget. Choose from "
                f"{VALID_BUDGETS} sites."
            )
        )

    df = load_csv(SITES_FILE)

    required_columns = [
        "threshold_min",
        "budget_p",
        "longitude",
        "latitude",
        "county"
    ]

    validate_columns(
        df,
        required_columns,
        "Selected facility location data"
    )

    # Convert filtering columns to numeric
    df["threshold_min"] = pd.to_numeric(
        df["threshold_min"],
        errors="coerce"
    )
    df["budget_p"] = pd.to_numeric(
        df["budget_p"],
        errors="coerce"
    )

    # Filter results using the supplied parameters
    if threshold_min is not None:
        df = df[df["threshold_min"] == threshold_min]

    if budget_p is not None:
        df = df[df["budget_p"] == budget_p]

    return df.to_dict(orient="records")


# ============================================================
# 9. CANDIDATE FACILITY LOCATIONS
# ============================================================

@app.get("/candidates", tags=["Facility Planning"])
def get_candidates(county: str | None = Query(default=None)):
    """
    Retrieve candidate locations considered during healthcare
    facility optimization.

    Optional query parameter:
        county: Filter candidate locations by county.
    """

    df = load_csv(CANDIDATE_FILE)

    required_columns = [
        "candidate_id",
        "county",
        "latitude",
        "longitude",
        "population",
        "tt_network_min",
        "mean_straight_line_travel_time_min",
        "offroad_min",
        "drive_min"
    ]

    validate_columns(
        df,
        required_columns,
        "Candidate locations"
    )

    # Filter by county when the user supplies a county name
    if county:
        df = df[
            df["county"].astype(str).str.strip().str.casefold()
            == county.strip().casefold()
        ]

        if df.empty:
            raise HTTPException(
                status_code=404,
                detail=f"No candidate locations found for county: {county}"
            )

    return {
        "total_candidates": len(df),
        "county_filter": county,
        "candidates": df.to_dict(orient="records")
    }


# ============================================================
# 10. OPTIMIZATION SCENARIO METADATA
# ============================================================

@app.get("/metadata", tags=["Planning Scenarios"])
def get_metadata():
    """Retrieve metadata describing optimization scenarios."""

    if not METADATA_FILE.exists():
        raise HTTPException(
            status_code=404,
            detail="Optimization metadata file not found."
        )

    try:
        with open(METADATA_FILE, "r", encoding="utf-8") as file:
            metadata = json.load(file)

    except json.JSONDecodeError:
        raise HTTPException(
            status_code=500,
            detail="Optimization metadata contains invalid JSON."
        )

    except OSError:
        raise HTTPException(
            status_code=500,
            detail="Unable to read optimization metadata."
        )

    return metadata
