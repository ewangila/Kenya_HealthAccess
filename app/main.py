
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException

# Locate the project root
BASE_DIR = Path(__file__).resolve().parents[1]

# Locate the existing project datasets
COUNTY_FILE = BASE_DIR / "Data" / "processed" / "county_accessibility_phase2.csv"
SCENARIO_FILE = BASE_DIR / "outputs" / "optimization" / "mclp_scenario_summary.csv"
SITES_FILE = BASE_DIR / "outputs" / "optimization" / "mclp_selected_sites.csv"

# Create the API
app = FastAPI(
    title="Kenya Healthcare Accessibility API",
    description="API for county accessibility and healthcare facility planning scenarios in Kenya.",
    version="1.0.0"
)


def load_csv(file_path: Path) -> pd.DataFrame:
    """Load a project CSV file and report a clear error if it is missing."""
    if not file_path.exists():
        raise HTTPException(
            status_code=500,
            detail=f"Required data file not found: {file_path.name}"
        )

    return pd.read_csv(file_path)


@app.get("/")
def home():
    return {
        "message": "Welcome to the Kenya Healthcare Accessibility API",
        "version": "1.0.0",
        "documentation": "/docs",
        "available_endpoints": [
            "/health",
            "/counties",
            "/accessibility/{county}",
            "/scenarios",
            "/recommendations"
        ]
    }


@app.get("/health")
def health_check():
    return {"status": "healthy", "message": "API is running"}


@app.get("/counties")
def get_counties():
    """Return accessibility indicators for all counties."""
    df = load_csv(COUNTY_FILE)
    return df.to_dict(orient="records")


@app.get("/accessibility/{county}")
def get_county_accessibility(county: str):
    """Return accessibility results for a specific county."""
    df = load_csv(COUNTY_FILE)

    matches = df[
        df["county"].astype(str).str.strip().str.casefold()
        == county.strip().casefold()
    ]

    if matches.empty:
        raise HTTPException(
            status_code=404,
            detail=f"No accessibility results found for county: {county}"
        )

    return matches.iloc[0].to_dict()


@app.get("/scenarios")
def get_scenarios():
    """Return baseline and optimized MCLP scenario results."""
    df = load_csv(SCENARIO_FILE)
    return df.to_dict(orient="records")


@app.get("/recommendations")
def get_recommendations(
    threshold_min: int | None = None,
    budget_p: int | None = None
):
    """Return selected candidate locations, optionally filtered by scenario."""
    df = load_csv(SITES_FILE)

    if threshold_min is not None:
        df = df[df["threshold_min"] == threshold_min]

    if budget_p is not None:
        df = df[df["budget_p"] == budget_p]

    return df.to_dict(orient="records")
