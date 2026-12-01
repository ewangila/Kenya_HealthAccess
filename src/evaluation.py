"""Spatial cross-validation and baseline model evaluation for Kenya HealthAccess."""

import json
from pathlib import Path
from typing import Any

import geopandas as gpd
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    auc,
    balanced_accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import GroupKFold, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

BASE_DIR = (
    Path(__file__).resolve().parents[1]
    if (Path(__file__).resolve().parents[1] / "Data").exists()
    else Path(".").resolve()
)
PROCESSED_DIR = BASE_DIR / "Data" / "processed"
FIGURES_DIR = BASE_DIR / "reports" / "figures"

CONFIG: dict[str, Any] = {
    "demand_grid_parquet": PROCESSED_DIR / "demand_grid_1km.parquet",
    "county_summary_csv": PROCESSED_DIR / "county_accessibility_provisional.csv",
    "metrics_json": PROCESSED_DIR / "baseline_lr_metrics.json",
    "diagnostic_fig": FIGURES_DIR / "baseline_lr_diagnostics.png",
    "crs_projected": "EPSG:32737",
    "thresholds_km_provisional": {
        "adequate_max": 5.0,
        "underserved_max": 15.0,
    },
    "class_order": [
        "Adequately Served",
        "Underserved",
        "Severely Underserved",
    ],
    "n_splits": 5,
    "random_seed": 42,
    "nairobi_cbd_lon_lat": (36.8219, -1.2921),
}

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


def assign_accessibility_tiers(
    demand_gdf: gpd.GeoDataFrame,
    thresholds: dict[str, float],
    class_order: list[str],
) -> tuple[gpd.GeoDataFrame, pd.DataFrame]:
    """Assign provisional distance tiers and summarize national population coverage."""
    df = demand_gdf.copy()
    if "cell_id" not in df.columns:
        if df.index.name == "cell_id":
            df = df.reset_index()
        else:
            df["cell_id"] = df["row_idx"].astype(str) + "_" + df["col_idx"].astype(str)

    conditions = [
        df["dist_km_provisional"] <= thresholds["adequate_max"],
        df["dist_km_provisional"] <= thresholds["underserved_max"],
    ]
    df["accessibility_class"] = np.select(
        conditions,
        ["Adequately Served", "Underserved"],
        default="Severely Underserved",
    )

    total_cells = len(df)
    total_pop = df["pop_2019_calibrated"].sum()

    national_dist = (
        df.groupby("accessibility_class", as_index=False)
        .agg(
            cells_1km=("cell_id", "count"),
            pop_2019_calibrated=("pop_2019_calibrated", "sum"),
            mean_dist_km=("dist_km_provisional", "mean"),
        )
    )
    national_dist["accessibility_class"] = pd.Categorical(
        national_dist["accessibility_class"], categories=class_order, ordered=True
    )
    national_dist = national_dist.sort_values("accessibility_class").reset_index(drop=True)
    national_dist["pct_cells"] = (national_dist["cells_1km"] / total_cells * 100).round(2)
    national_dist["pct_population"] = (national_dist["pop_2019_calibrated"] / total_pop * 100).round(2)
    national_dist["mean_dist_km"] = national_dist["mean_dist_km"].round(2)

    return df, national_dist


def compute_neighborhood_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute 3x3 km and 5x5 km raster population neighborhood features."""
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


def engineer_features(
    demand_gdf: gpd.GeoDataFrame,
    county_meta: pd.DataFrame,
    config: dict[str, Any],
) -> gpd.GeoDataFrame:
    """Build non-leaking spatial and demographic predictors with target-leakage checks."""
    nb_features = compute_neighborhood_features(demand_gdf)
    model_df = pd.concat([demand_gdf, nb_features], axis=1)

    model_df = model_df.merge(
        county_meta[["county", "land_area_sq_km", "density_per_sq_km_2019"]],
        on="county",
        how="left",
        validate="many_to_one",
    )

    model_df["log_pop_cell"] = np.log1p(model_df["pop_2019_calibrated"])
    model_df["log_county_density"] = np.log1p(model_df["density_per_sq_km_2019"])
    model_df["log_county_area"] = np.log1p(model_df["land_area_sq_km"])

    lon_cbd, lat_cbd = config["nairobi_cbd_lon_lat"]
    nairobi_pt = (
        gpd.GeoSeries(gpd.points_from_xy([lon_cbd], [lat_cbd]), crs="EPSG:4326")
        .to_crs(config["crs_projected"])
        .iloc[0]
    )
    model_df["dist_nairobi_km"] = model_df.geometry.distance(nairobi_pt) / 1000.0

    forbidden_tokens = ("dist_km", "dist_m", "nearest_", "facilit", "hospital")
    leaked_cols = [c for c in FEATURE_COLS if any(tok in c.lower() for tok in forbidden_tokens)]
    if leaked_cols:
        raise ValueError(f"Target leakage detected in FEATURE_COLS: {leaked_cols}")

    return model_df


def build_baseline_pipeline(feature_cols: list[str], random_seed: int) -> Pipeline:
    """Create a class-balanced Multinomial Logistic Regression pipeline."""
    preprocessor = ColumnTransformer(
        transformers=[
            (
                "num",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="median")),
                        ("scaler", StandardScaler()),
                    ]
                ),
                feature_cols,
            )
        ]
    )

    return Pipeline(
        steps=[
            ("preprocess", preprocessor),
            (
                "classifier",
                LogisticRegression(
                    max_iter=1000,
                    class_weight="balanced",
                    random_state=random_seed,
                ),
            ),
        ]
    )


def evaluate_spatial_cv(
    model_df: pd.DataFrame,
    feature_cols: list[str],
    config: dict[str, Any],
) -> dict[str, Any]:
    """Run county-grouped spatial cross-validation and compute out-of-fold diagnostics."""
    X = model_df[feature_cols]
    y = model_df["accessibility_class"]
    groups = model_df["county"]
    class_order = config["class_order"]

    pipeline = build_baseline_pipeline(feature_cols, config["random_seed"])
    gkf = GroupKFold(n_splits=config["n_splits"])

    for fold_idx, (train_idx, val_idx) in enumerate(gkf.split(X, y, groups=groups)):
        overlap = set(groups.iloc[train_idx]).intersection(set(groups.iloc[val_idx]))
        if overlap:
            raise ValueError(f"County leakage detected in fold {fold_idx}: {overlap}")

    oof_pred = cross_val_predict(pipeline, X, y, groups=groups, cv=gkf, method="predict")
    oof_proba = cross_val_predict(pipeline, X, y, groups=groups, cv=gkf, method="predict_proba")

    pipeline.fit(X, y)
    fitted_clf = pipeline.named_steps["classifier"]
    model_classes = list(fitted_clf.classes_)
    reorder_idx = [model_classes.index(c) for c in class_order]
    oof_proba_ordered = oof_proba[:, reorder_idx]

    y_bin = pd.get_dummies(y)[class_order].to_numpy()
    macro_f1 = float(f1_score(y, oof_pred, labels=class_order, average="macro"))
    weighted_f1 = float(f1_score(y, oof_pred, labels=class_order, average="weighted"))
    bal_acc = float(balanced_accuracy_score(y, oof_pred))
    ovr_auc = float(roc_auc_score(y_bin, oof_proba_ordered, multi_class="ovr", average="macro"))

    cm_raw = confusion_matrix(y, oof_pred, labels=class_order)
    cm_norm = confusion_matrix(y, oof_pred, labels=class_order, normalize="true")
    report_dict = classification_report(y, oof_pred, labels=class_order, output_dict=True)
    report_str = classification_report(y, oof_pred, labels=class_order, digits=4)

    coef_df = pd.DataFrame(
        fitted_clf.coef_[reorder_idx].T,
        index=feature_cols,
        columns=class_order,
    ).round(4)

    metrics_payload = {
        "cv_strategy": f"{config['n_splits']}-fold County GroupKFold",
        "n_cells": int(len(model_df)),
        "n_counties": int(groups.nunique()),
        "features": feature_cols,
        "class_order": class_order,
        "macro_f1": round(macro_f1, 4),
        "weighted_f1": round(weighted_f1, 4),
        "balanced_accuracy": round(bal_acc, 4),
        "macro_ovr_roc_auc": round(ovr_auc, 4),
        "classification_report": report_dict,
        "confusion_matrix_raw": cm_raw.tolist(),
        "confusion_matrix_row_norm": np.round(cm_norm, 4).tolist(),
        "standardized_coefficients": coef_df.to_dict(),
    }

    return {
        "metrics": metrics_payload,
        "report_str": report_str,
        "y_bin": y_bin,
        "oof_proba_ordered": oof_proba_ordered,
        "cm_raw": cm_raw,
        "cm_norm": cm_norm,
        "coef_df": coef_df,
    }


def save_diagnostic_figure(
    eval_results: dict[str, Any],
    class_order: list[str],
    output_path: Path,
) -> None:
    """Render and save the three-panel spatial validation diagnostic figure."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cm_raw = eval_results["cm_raw"]
    cm_norm = eval_results["cm_norm"]
    y_bin = eval_results["y_bin"]
    oof_proba = eval_results["oof_proba_ordered"]
    coef_df = eval_results["coef_df"]
    macro_auc = eval_results["metrics"]["macro_ovr_roc_auc"]

    fig, axes = plt.subplots(1, 3, figsize=(18, 5.5), dpi=150)
    short_labels = ["Adequate\n(<=5 km)", "Underserved\n(5-15 km)", "Severely\n(>15 km)"]
    palette = ["#2b8cbe", "#f0a202", "#d95f02"]

    # Panel 1: Out-of-Fold Confusion Matrix
    im = axes[0].imshow(cm_norm * 100, cmap="Blues", vmin=0, vmax=100)
    axes[0].set_xticks(range(len(class_order)))
    axes[0].set_yticks(range(len(class_order)))
    axes[0].set_xticklabels(short_labels)
    axes[0].set_yticklabels(short_labels)
    axes[0].set_xlabel("Predicted Tier")
    axes[0].set_ylabel("True Provisional Tier")
    axes[0].set_title("Out-of-Fold Confusion Matrix\n(Row Recall % & Cell Counts)")
    for i in range(len(class_order)):
        for j in range(len(class_order)):
            pct = cm_norm[i, j] * 100
            color = "white" if pct > 55 else "black"
            axes[0].text(
                j,
                i,
                f"{pct:.1f}%\n({cm_raw[i, j]:,})",
                ha="center",
                va="center",
                color=color,
                fontsize=9,
            )
    fig.colorbar(im, ax=axes[0], fraction=0.046, pad=0.04)

    # Panel 2: One-vs-Rest ROC Curves
    for idx, (cls_name, color) in enumerate(zip(class_order, palette)):
        fpr, tpr, _ = roc_curve(y_bin[:, idx], oof_proba[:, idx])
        cls_auc = auc(fpr, tpr)
        axes[1].plot(fpr, tpr, lw=2, color=color, label=f"{cls_name} (AUC = {cls_auc:.3f})")
    axes[1].plot([0, 1], [0, 1], "k--", lw=1, alpha=0.6)
    axes[1].set_xlabel("False Positive Rate")
    axes[1].set_ylabel("True Positive Rate")
    axes[1].set_title(f"One-vs-Rest Spatial ROC Curves\n(Macro OvR AUC = {macro_auc:.4f})")
    axes[1].legend(loc="lower right", fontsize=8.5)
    axes[1].grid(alpha=0.25)

    # Panel 3: Standardized Feature Coefficients
    y_pos = np.arange(len(coef_df))
    bar_h = 0.26
    for idx, (cls_name, color) in enumerate(zip(class_order, palette)):
        axes[2].barh(
            y_pos + (idx - 1) * bar_h,
            coef_df[cls_name].to_numpy(),
            height=bar_h,
            color=color,
            label=cls_name,
        )
    axes[2].axvline(0, color="black", lw=0.9)
    axes[2].set_yticks(y_pos)
    axes[2].set_yticklabels(coef_df.index, fontsize=9)
    axes[2].invert_yaxis()
    axes[2].set_xlabel("Standardized Log-Odds Coefficient")
    axes[2].set_title("Multinomial LR Feature Effects")
    axes[2].legend(loc="lower right", fontsize=8.5)
    axes[2].grid(axis="x", alpha=0.25)

    plt.tight_layout()
    fig.savefig(output_path, bbox_inches="tight")
    plt.close(fig)


def run_evaluation(config: dict[str, Any] = CONFIG) -> dict[str, Any]:
    """Execute the full baseline spatial evaluation pipeline and export artifacts."""
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    demand_gdf = gpd.read_parquet(config["demand_grid_parquet"])
    county_meta = pd.read_csv(config["county_summary_csv"])

    demand_gdf, national_dist = assign_accessibility_tiers(
        demand_gdf,
        config["thresholds_km_provisional"],
        config["class_order"],
    )
    model_df = engineer_features(demand_gdf, county_meta, config)
    results = evaluate_spatial_cv(model_df, FEATURE_COLS, config)

    metrics = results["metrics"]
    metrics["national_tier_distribution"] = national_dist.to_dict(orient="records")

    with open(config["metrics_json"], "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)

    save_diagnostic_figure(results, config["class_order"], config["diagnostic_fig"])

    print(f"5-Fold County-Grouped Macro F1:          {metrics['macro_f1']:.4f}")
    print(f"5-Fold County-Grouped Balanced Accuracy: {metrics['balanced_accuracy']:.4f}")
    print(f"5-Fold County-Grouped Macro OvR ROC-AUC: {metrics['macro_ovr_roc_auc']:.4f}")
    print(f"5-Fold County-Grouped Weighted F1:       {metrics['weighted_f1']:.4f}\n")
    print(results["report_str"])
    print(f"Saved metrics to: {config['metrics_json']}")
    print(f"Saved figure to:  {config['diagnostic_fig']}")

    return metrics


if __name__ == "__main__":
    run_evaluation()