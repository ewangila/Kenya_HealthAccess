"""Non-leaking spatial and demographic feature engineering for Kenya 1 km grid cells.

Extracted from Notebook 03 — Baseline Spatial Accessibility Classification (Step 6).
Constructs baseline accessibility tiers and 9 non-leaking settlement, multi-scale
raster neighborhood (3x3 and 5x5 km), KNBS 2019 county context, and macro-geographic
predictors while guarding against target leakage.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Sequence

import geopandas as gpd
import numpy as np
import pandas as pd

BASE_DIR = Path("..").resolve() if Path("../Data").exists() else Path(".").resolve()
PROCESSED_DIR = BASE_DIR / "Data" / "processed"

CRS_PROJECTED = "EPSG:32737"
NAIROBI_CBD_LON_LAT = (36.8219, -1.2921)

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

FORBIDDEN_LEAKAGE_TOKENS = (
    "dist_km",
    "dist_m",
    "nearest_",
    "facilit",
    "hospital",
)


def ensure_cell_id(df: gpd.GeoDataFrame | pd.DataFrame) -> gpd.GeoDataFrame | pd.DataFrame:
    """Ensure a string ``cell_id`` column exists on the grid DataFrame."""
    out = df.copy()
    if "cell_id" not in out.columns:
        if out.index.name == "cell_id":
            out = out.reset_index()
        else:
            out["cell_id"] = (
                out["row_idx"].astype(str) + "_" + out["col_idx"].astype(str)
            )
    return out


def assign_baseline_accessibility_tiers(
    demand_gdf: gpd.GeoDataFrame,
    thresholds: dict[str, float] | None = None,
) -> gpd.GeoDataFrame:
    """Assign each 1 km grid cell to a provisional straight-line distance tier."""
    thresholds = thresholds or THRESHOLDS_KM_PROVISIONAL
    t_adq = thresholds["adequate_max"]
    t_und = thresholds["underserved_max"]

    out = ensure_cell_id(demand_gdf)
    conditions = [
        out["dist_km_provisional"] <= t_adq,
        out["dist_km_provisional"] <= t_und,
    ]
    choices = ["Adequately Served", "Underserved"]
    out["accessibility_class"] = np.select(
        conditions, choices, default="Severely Underserved"
    )
    return out


def compute_neighborhood_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute multi-scale 3x3 and 5x5 km raster neighborhood population features."""
    lookup = df.set_index(["row_idx", "col_idx"])["pop_2019_calibrated"]
    base_rows = df["row_idx"].to_numpy()
    base_cols = df["col_idx"].to_numpy()

    pop_3x3 = np.zeros(len(df), dtype=np.float64)
    pop_5x5 = np.zeros(len(df), dtype=np.float64)
    cnt_5x5 = np.zeros(len(df), dtype=np.int32)

    for dr in range(-2, 3):
        for dc in range(-2, 3):
            idx = pd.MultiIndex.from_arrays([base_rows + dr, base_cols + dc])
            vals = lookup.reindex(idx).to_numpy()
            is_pop = np.isfinite(vals) & (vals > 0)
            clean_vals = np.where(is_pop, vals, 0.0)

            pop_5x5 += clean_vals
            cnt_5x5 += is_pop.astype(np.int32)
            if abs(dr) <= 1 and abs(dc) <= 1:
                pop_3x3 += clean_vals

    return pd.DataFrame(
        {
            "log_pop_3x3": np.log1p(pop_3x3),
            "log_pop_5x5": np.log1p(pop_5x5),
            "populated_neighbors_5x5": cnt_5x5,
        },
        index=df.index,
    )


def assert_no_target_leakage(
    feature_cols: Sequence[str],
    forbidden_tokens: Sequence[str] = FORBIDDEN_LEAKAGE_TOKENS,
) -> None:
    """Verify that zero facility distance or supply columns enter the feature set."""
    leaked_cols = [
        col
        for col in feature_cols
        if any(tok in col.lower() for tok in forbidden_tokens)
    ]
    assert not leaked_cols, f"Target leakage detected in feature_cols: {leaked_cols}"


def engineer_features(
    demand_gdf: gpd.GeoDataFrame,
    county_meta: pd.DataFrame,
    crs_projected: str = CRS_PROJECTED,
    nairobi_cbd_lon_lat: tuple[float, float] = NAIROBI_CBD_LON_LAT,
) -> tuple[gpd.GeoDataFrame, list[str]]:
    """Construct the 9 non-leaking spatial and demographic predictors."""
    nb_features = compute_neighborhood_features(demand_gdf)
    model_df = pd.concat([demand_gdf, nb_features], axis=1)

    # Merge strictly non-leaking KNBS county demographic context
    model_df = model_df.merge(
        county_meta[["county", "land_area_sq_km", "density_per_sq_km_2019"]],
        on="county",
        how="left",
        validate="many_to_one",
    )

    model_df["log_pop_cell"] = np.log1p(model_df["pop_2019_calibrated"])
    model_df["log_county_density"] = np.log1p(model_df["density_per_sq_km_2019"])
    model_df["log_county_area"] = np.log1p(model_df["land_area_sq_km"])

    # Projected distance to Nairobi CBD (macro infrastructure gradient, no facility data used)
    nairobi_pt = (
        gpd.GeoSeries(
            gpd.points_from_xy([nairobi_cbd_lon_lat[0]], [nairobi_cbd_lon_lat[1]]),
            crs="EPSG:4326",
        )
        .to_crs(crs_projected)
        .iloc[0]
    )
    model_df["dist_nairobi_km"] = model_df.geometry.distance(nairobi_pt) / 1000.0

    feature_cols = list(FEATURE_COLS)
    assert_no_target_leakage(feature_cols)

    return model_df, feature_cols


def run_feature_engineering(
    demand_grid_path: Path = PROCESSED_DIR / "demand_grid_1km.parquet",
    county_summary_path: Path = PROCESSED_DIR / "county_accessibility_provisional.csv",
    output_path: Path | None = None,
) -> tuple[gpd.GeoDataFrame, list[str]]:
    """Load processed grid & county inputs, assign baseline tiers, and engineer features."""
    demand_gdf = gpd.read_parquet(demand_grid_path)
    county_meta = pd.read_csv(county_summary_path)

    demand_gdf = assign_baseline_accessibility_tiers(demand_gdf)
    model_df, feature_cols = engineer_features(demand_gdf, county_meta)

    if output_path is not None:
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        model_df.to_parquet(output_path, index=False)

    return model_df, feature_cols


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Engineer non-leaking spatial and demographic predictors for Kenya 1 km grid cells."
    )
    parser.add_argument(
        "--demand-grid",
        type=Path,
        default=PROCESSED_DIR / "demand_grid_1km.parquet",
        help="Path to input demand_grid_1km.parquet",
    )
    parser.add_argument(
        "--county-summary",
        type=Path,
        default=PROCESSED_DIR / "county_accessibility_provisional.csv",
        help="Path to input county_accessibility_provisional.csv",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional output path to save the engineered GeoDataFrame as Parquet",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    model_df, feature_cols = run_feature_engineering(
        demand_grid_path=args.demand_grid,
        county_summary_path=args.county_summary,
        output_path=args.output,
    )
    print(f"Prepared {len(feature_cols)} non-leaking predictors across {len(model_df):,} cells.")
    if args.output is not None:
        print(f"Saved engineered dataset to: {args.output}")


if __name__ == "__main__":
    main()
