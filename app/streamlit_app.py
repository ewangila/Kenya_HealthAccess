"""Kenya Healthcare Accessibility: Interactive travel-time dashboard & ML tier predictor.

Run from the project folder:
    streamlit run app/streamlit_app.py

Reads lightweight processed files from Data/processed/ and the trained Random Forest
pipeline from models/rf_accessibility_pipeline.joblib:
    facilities_clean.parquet              (notebook 01)
    county_accessibility_phase2.csv       (notebook 04)
    rf_accessibility_pipeline.joblib      (notebook 05)
    mclp_evaluation.csv                   (notebook 06)
    mclp_candidates.csv                   (notebook 06)
    underserved_clusters_summary.csv      (notebook 06)
    sensitivity_analysis.csv              (notebook 06)
    county_network_vs_proxy.csv           (notebook 06)
    model_test_comparison.csv             (notebook 06)

Filters (sidebar): counties (pick one or several), facility types, facility name search.
Every tab, the map and the numbers follow the filters.
"""

from __future__ import annotations

import math
from pathlib import Path
import re
import sys

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import altair as alt
import joblib
import pandas as pd
import pydeck as pdk
import streamlit as st

from src.predict import predict_accessibility


def find_processed_dir() -> Path:
    """Notebooks save to Data/processed next to wherever they were run, so look in both places."""
    for folder in [
        BASE_DIR / "Data" / "processed",
        BASE_DIR / "data" / "processed",
        BASE_DIR / "Notebooks" / "Data" / "processed",
        BASE_DIR / "notebooks" / "Data" / "processed",
        BASE_DIR / "notebooks" / "data" / "processed",
    ]:
        if (folder / "facilities_clean.parquet").exists():
            return folder
    return BASE_DIR / "Data" / "processed"


PROCESSED_DIR = find_processed_dir()

# Settings used by the app. Keep them in step with notebook 04.
TRAVEL_TIME_CUTOFFS_MIN = {"adequate": 30, "underserved": 60}  # road network + 5 km/h walk
COUNTED_CATEGORIES = ["hospital", "clinic", "doctors"]         # pharmacy and other_healthcare are not counted

FILES = {
    "facilities": PROCESSED_DIR / "facilities_clean.parquet",
    "county": PROCESSED_DIR / "county_accessibility_phase2.csv",
    "model": BASE_DIR / "models" / "rf_accessibility_pipeline.joblib",
    "mclp_eval": PROCESSED_DIR / "mclp_evaluation.csv",
    "mclp_candidates": PROCESSED_DIR / "mclp_candidates.csv",
    "clusters": PROCESSED_DIR / "underserved_clusters_summary.csv",
    "sensitivity": PROCESSED_DIR / "sensitivity_analysis.csv",
    "network_vs_proxy": PROCESSED_DIR / "county_network_vs_proxy.csv",
    "model_comp": PROCESSED_DIR / "model_test_comparison.csv",
}

CATEGORY_COLOURS = {
    "hospital": [200, 40, 40],
    "clinic": [31, 119, 180],
    "doctors": [44, 160, 44],
    "pharmacy": [255, 127, 14],
    "other_healthcare": [127, 127, 127],
}
CLASS_ORDER = [
    "Adequately Served",
    "Underserved",
    "Severely Underserved",
    "Unreachable / Missing",
]
CLASS_COLOURS = {
    "Adequately Served": "#2e7d32",
    "Underserved": "#f9a825",
    "Severely Underserved": "#c62828",
    "Unreachable / Missing": "#616161",
}
PRED_CLASS_COLOURS = {
    "Adequately served": "#2e7d32",
    "Underserved": "#f9a825",
    "Severely underserved": "#c62828",
}

st.set_page_config(page_title="Kenya Healthcare Accessibility", page_icon="🏥", layout="wide")


# ---------- helpers ----------
def normalize_name(name: object) -> str:
    """Same name cleaning as the notebooks, so county names match across files."""
    if pd.isna(name):
        return ""
    cleaned = re.sub(r"['’]", "", str(name).upper().strip())
    cleaned = re.sub(r"[/\\\-.]+", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def find_county_column(df: pd.DataFrame) -> str | None:
    """Find the county name column in the facility file (notebook 01 saves it as county_name)."""
    for name in ["county_name", "county", "county_key", "adm1_name"]:
        if name in df.columns:
            return name
    for name in df.columns:
        low = name.lower()
        if "county" in low and "code" not in low and "pcode" not in low:
            return name
    return None


@st.cache_data
def load_facilities() -> tuple[pd.DataFrame, str | None]:
    df = pd.read_parquet(FILES["facilities"])
    if not {"lon", "lat"}.issubset(df.columns):
        import geopandas as gpd

        gdf = gpd.read_parquet(FILES["facilities"]).to_crs("EPSG:4326")
        df["lon"], df["lat"] = gdf.geometry.x, gdf.geometry.y
    df = df.drop(columns=[c for c in ["geometry", "geom_raw_wkt"] if c in df.columns])
    df["name"] = df["name"].fillna("(no name)") if "name" in df.columns else "(no name)"
    county_col = find_county_column(df)
    df["county_key"] = df[county_col].map(normalize_name) if county_col else ""
    df["county_label"] = df[county_col].astype(str) if county_col else ""
    return df, county_col


@st.cache_data
def load_county_table() -> pd.DataFrame:
    df = pd.read_csv(FILES["county"])
    df["county_key"] = df["county"].map(normalize_name)
    if "total_pop" in df.columns and "pop_2019_calibrated" not in df.columns:
        df["pop_2019_calibrated"] = df["total_pop"]
    df["pct_pop_within_60min"] = (df["pct_pop_within_30min"] + df["pct_pop_30_to_60min"]).round(2)
    return df


@st.cache_data
def load_optional_csv(path: Path) -> pd.DataFrame | None:
    if not path.exists():
        return None
    df = pd.read_csv(path)
    if "county" in df.columns:
        df["county_key"] = df["county"].map(normalize_name)
    if "lat_bin" in df.columns and "lat" not in df.columns:
        df["lat"] = df["lat_bin"]
    if "lon_bin" in df.columns and "lon" not in df.columns:
        df["lon"] = df["lon_bin"]
    return df


@st.cache_resource
def load_accessibility_model():
    return joblib.load(FILES["model"])


def money(n: float) -> str:
    return f"{n:,.0f}"


def fit_view(points: pd.DataFrame) -> pdk.ViewState:
    """Centre and zoom the map so that all the points that pass the filters are in view."""
    lat_mid, lon_mid = points["lat"].mean(), points["lon"].mean()
    lat_range = points["lat"].max() - points["lat"].min()
    lon_range = points["lon"].max() - points["lon"].min()
    extent = max(lat_range, lon_range, 0.02)
    zoom = math.log2(450 * 360 / (512 * extent)) - 0.3
    return pdk.ViewState(latitude=float(lat_mid), longitude=float(lon_mid), zoom=float(min(max(zoom, 4), 12)))


# ---------- load data & model ----------
missing_core = [p.name for k in ("facilities", "county") if not (p := FILES[k]).exists()]
if missing_core:
    st.error(
        f"Missing files in {PROCESSED_DIR}: " + ", ".join(missing_core)
        + ". Run notebooks 01 and 04 first, then restart the app."
    )
    st.stop()

facilities, county_col_found = load_facilities()
counties = load_county_table()
model_pipeline = load_accessibility_model() if FILES["model"].exists() else None

mclp_eval_df = load_optional_csv(FILES["mclp_eval"])
mclp_candidates_df = load_optional_csv(FILES["mclp_candidates"])
clusters_df = load_optional_csv(FILES["clusters"])
sensitivity_df = load_optional_csv(FILES["sensitivity"])
network_vs_proxy_df = load_optional_csv(FILES["network_vs_proxy"])
model_comp_df = load_optional_csv(FILES["model_comp"])

# ---------- sidebar filters ----------
available_types = [c for c in CATEGORY_COLOURS if c in set(facilities["facility_category"])]
DEFAULT_TYPES = [c for c in COUNTED_CATEGORIES if c in available_types]


def reset_filters() -> None:
    """Runs when the Reset button is clicked, before the widgets are drawn again."""
    st.session_state["sel_counties"] = []
    st.session_state["sel_types"] = DEFAULT_TYPES
    st.session_state["search_text"] = ""


st.session_state.setdefault("sel_counties", [])
st.session_state.setdefault("sel_types", DEFAULT_TYPES)
st.session_state.setdefault("search_text", "")

st.sidebar.header("Filters")
selected_counties = st.sidebar.multiselect(
    "Counties",
    sorted(counties["county"].tolist()),
    key="sel_counties",
    help="Pick one or more counties. Leave empty to see all of Kenya.",
)
selected_types = st.sidebar.multiselect(
    "Facility types",
    available_types,
    key="sel_types",
    help="The main analysis counts hospital, clinic and doctors. Pharmacies are shown only if you add them.",
)
search_text = st.sidebar.text_input("Search facility name", key="search_text", placeholder="for example: referral")
st.sidebar.button("Reset filters", on_click=reset_filters)

st.sidebar.markdown("---")
st.sidebar.caption(
    f"Travel-time tiers (driving + 5 km/h walk): Adequately Served ≤ {TRAVEL_TIME_CUTOFFS_MIN['adequate']:g} min, "
    f"Underserved {TRAVEL_TIME_CUTOFFS_MIN['adequate']:g}–{TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, "
    f"Severely Underserved > {TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, plus Unreachable / Missing."
)
selected_keys = {normalize_name(c) for c in selected_counties}
has_county_data = county_col_found is not None and facilities["county_key"].ne("").any()
if selected_keys and not has_county_data:
    st.sidebar.warning("The facility file has no county column, so the county filter cannot be applied to facilities.")

# ---------- apply the filters ----------
fac_view = facilities[facilities["facility_category"].isin(selected_types)]
if selected_keys and has_county_data:
    fac_view = fac_view[fac_view["county_key"].isin(selected_keys)]
if search_text.strip():
    fac_view = fac_view[fac_view["name"].str.contains(search_text.strip(), case=False, na=False, regex=False)]

if has_county_data:
    type_counts = facilities[facilities["facility_category"].isin(selected_types)].groupby("county_key").size()
    counties["facilities_selected"] = counties["county_key"].map(type_counts).fillna(0).astype(int)
    counties["facilities_per_100k_selected"] = (
        counties["facilities_selected"] / counties["pop_2019_calibrated"] * 100_000
    ).round(2)
per100k_col = "facilities_per_100k_selected" if "facilities_per_100k_selected" in counties.columns else "facilities_per_100k_pop"
count_col = "facilities_selected" if "facilities_selected" in counties.columns else "total_facilities"

area = counties[counties["county_key"].isin(selected_keys)] if selected_keys else counties
area_pop = float(area["pop_2019_calibrated"].sum())
area_label = ", ".join(selected_counties) if selected_counties else "all of Kenya"

# ---------- header ----------
st.title("Kenya Healthcare Accessibility")
st.caption(
    "Where are healthcare facilities, and how long does it take people to reach them? "
    "Phase 2 road-network travel-time model combining OpenStreetMap driving speeds with 5 km/h off-road walking penalties."
)

tab_map, tab_county, tab_levels, tab_predict, tab_opt, tab_about = st.tabs(
    [
        "Facility Explorer",
        "Access by county",
        "Access levels",
        "Accessibility Predictor",
        "Optimization & Clusters",
        "About the data",
    ]
)

# ---------- tab 1: facility explorer ----------
with tab_map:
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Facilities shown", money(len(fac_view)))
    c2.metric("Hospitals shown", money((fac_view["facility_category"] == "hospital").sum()))
    c3.metric("People in this area", money(area_pop))
    if has_county_data and not search_text.strip() and area_pop > 0:
        c4.metric("Facilities per 100,000 people", f"{len(fac_view) / area_pop * 100_000:.1f}")
    else:
        c4.metric("Counties selected", str(len(selected_counties)) if selected_counties else "All 47")

    st.caption(f"Showing **{len(fac_view):,}** facilities in **{area_label}**.")

    if fac_view.empty:
        st.info("No facilities match these filters. Try another county, add more facility types, or clear the search.")
    else:
        plot_df = fac_view.assign(
            colour=fac_view["facility_category"].map(CATEGORY_COLOURS).apply(
                lambda c: c if isinstance(c, list) else [127, 127, 127]
            )
        )
        layer = pdk.Layer(
            "ScatterplotLayer",
            data=plot_df[["lon", "lat", "name", "facility_category", "county_label", "colour"]],
            get_position="[lon, lat]",
            get_fill_color="colour",
            get_radius=2500 if not selected_keys else 900,
            radius_min_pixels=4,
            pickable=True,
            opacity=0.85,
        )
        deck = pdk.Deck(
            layers=[layer],
            initial_view_state=fit_view(plot_df),
            tooltip={"text": "{name}\n{facility_category}\n{county_label}"},
            map_style="light",
        )
        map_key = "map-" + str(abs(hash((tuple(sorted(selected_keys)), tuple(selected_types), search_text.strip()))))
        try:
            st.pydeck_chart(deck, key=map_key)
        except TypeError:
            st.pydeck_chart(deck)

        legend = "  ".join(
            f"<span style='color:rgb({r},{g},{b})'>●</span> {name}"
            for name, (r, g, b) in CATEGORY_COLOURS.items()
            if name in selected_types
        )
        st.markdown(legend, unsafe_allow_html=True)

        left, right = st.columns(2)
        left.subheader("Facilities by type")
        left.bar_chart(fac_view["facility_category"].value_counts())
        if has_county_data and (len(selected_keys) != 1):
            right.subheader("Facilities by county")
            right.bar_chart(fac_view.groupby("county_label").size().sort_values(ascending=False).head(15))
        else:
            right.subheader("Facility list")
            right.dataframe(fac_view[["name", "facility_category"]].head(15), hide_index=True)

        with st.expander("See and download the facility list"):
            list_cols = [c for c in ["name", "facility_category", "county_label", "lon", "lat"] if c in fac_view.columns]
            table_view = fac_view[list_cols].rename(columns={"county_label": "county"})
            st.dataframe(table_view, hide_index=True)
            st.download_button(
                "Download this list (CSV)",
                data=table_view.to_csv(index=False).encode("utf-8"),
                file_name="facilities_filtered.csv",
                mime="text/csv",
            )

    st.caption("Map data © OpenStreetMap contributors (ODbL). OpenStreetMap is probably incomplete (see About the data).")

# ---------- tab 2: access by county ----------
with tab_county:
    st.subheader("How long does it take people to reach a facility?")
    metric_options = {
        "Share of people within 60 min of any facility (%)": "pct_pop_within_60min",
        "Share of people within 30 min of any facility (%)": "pct_pop_within_30min",
        "Share of people within 60 min of a hospital (%)": "pct_pop_hospital_within_60min",
        "Pop.-weighted travel time to any facility (min)": "pop_weighted_tt_any_min",
        "Share over 60 min or unreachable (%)": "pct_pop_not_within_60min",
        "Facilities per 100,000 people": per100k_col,
    }
    metric_options = {k: v for k, v in metric_options.items() if v in counties.columns}
    label = st.selectbox("Measure", list(metric_options))
    col = metric_options[label]

    chart_df = counties[["county", "county_key", col]].rename(columns={col: "value"})
    chart_df["highlight"] = chart_df["county_key"].isin(selected_keys) if selected_keys else True
    bars = (
        alt.Chart(chart_df)
        .mark_bar()
        .encode(
            x=alt.X("county:N", sort="-y", title=None),
            y=alt.Y("value:Q", title=label),
            color=alt.condition(alt.datum.highlight, alt.value("#1f77b4"), alt.value("#cfd6de")),
            tooltip=[alt.Tooltip("county:N", title="County"), alt.Tooltip("value:Q", title=label, format=",.2f")],
        )
    )
    st.altair_chart(bars.properties(width="container", height=320))
    if selected_keys:
        st.caption("Selected counties are in blue. Other counties are in grey.")

    show_cols = {
        "county": "County",
        "total_pop": "People (2019, scaled)",
        "pop_weighted_tt_any_min": "Pop.-weighted travel time (min)",
        "pct_pop_within_30min": "% within 30 min",
        "pct_pop_within_60min": "% within 60 min",
        "pct_pop_over_60min": "% over 60 min",
        "pct_pop_unreachable": "% unreachable",
        "pct_pop_hospital_within_60min": "% within 60 min (hospital)",
        count_col: "Mapped facilities (selected types)",
        per100k_col: "Facilities per 100k (selected types)",
    }
    table = counties[[c for c in show_cols if c in counties.columns]].rename(columns=show_cols)
    if selected_keys:
        table = table[table["County"].map(normalize_name).isin(selected_keys)]
    st.dataframe(table, hide_index=True)
    st.caption(
        "Travel times combine OpenStreetMap driving speeds with 5 km/h off-road walking legs at both ends (notebook 04), "
        "weighted by calibrated 1 km population counts across all 2,663 verified facilities and hospitals."
    )

# ---------- tab 3: access levels ----------
with tab_levels:
    st.subheader("Adequately Served, Underserved, Severely Underserved, and Unreachable")
    st.write(
        f"Each populated 1 km cell is classified by total road-network travel time (driving + 5 km/h off-road walk) "
        f"to the nearest verified facility: up to {TRAVEL_TIME_CUTOFFS_MIN['adequate']:g} min, "
        f"{TRAVEL_TIME_CUTOFFS_MIN['adequate']:g}–{TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, "
        f"over {TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, or Unreachable / Missing."
    )

    tier_specs = [
        ("Adequately Served", "pct_pop_within_30min"),
        ("Underserved", "pct_pop_30_to_60min"),
        ("Severely Underserved", "pct_pop_over_60min"),
        ("Unreachable / Missing", "pct_pop_unreachable"),
    ]
    rows = []
    for tier_name, pct_col in tier_specs:
        tier_pop = float((area["total_pop"] * area[pct_col] / 100.0).sum()) if pct_col in area.columns else 0.0
        tier_pct = (tier_pop / area_pop * 100.0) if area_pop > 0 else 0.0
        rows.append(
            {
                "accessibility_class": tier_name,
                "population": tier_pop,
                "share_of_people_pct": round(tier_pct, 2),
                "colour": CLASS_COLOURS[tier_name],
            }
        )
    agg = pd.DataFrame(rows)

    st.caption(f"Area: {area_label}")
    cols = st.columns(4)
    for box, (_, row) in zip(cols, agg.iterrows()):
        box.metric(
            str(row["accessibility_class"]),
            f"{row['share_of_people_pct']:.1f}%",
            f"{money(row['population'])} people",
            delta_color="off",
        )

    tier_chart = (
        alt.Chart(agg)
        .mark_bar()
        .encode(
            x=alt.X("accessibility_class:N", sort=CLASS_ORDER, title=None),
            y=alt.Y("share_of_people_pct:Q", title="Share of people (%)"),
            color=alt.Color(
                "accessibility_class:N",
                scale=alt.Scale(
                    domain=list(CLASS_COLOURS.keys()),
                    range=list(CLASS_COLOURS.values()),
                ),
                legend=None,
            ),
            tooltip=[
                alt.Tooltip("accessibility_class:N", title="Access level"),
                alt.Tooltip("share_of_people_pct:Q", title="Share of people (%)", format=".2f"),
                alt.Tooltip("population:Q", title="People", format=",.0f"),
            ],
        )
    )
    st.altair_chart(tier_chart.properties(width="container", height=320))
    st.caption(
        "Shares represent population, not land area. Disconnected road segments or missing routes are kept "
        "explicitly in Unreachable / Missing rather than folded into Severely Underserved."
    )

# ---------- tab 4: accessibility predictor ----------
with tab_predict:
    st.subheader("Healthcare Accessibility Tier Predictor")
    st.write(
        "Predict whether a 1 km² location is **Adequately served** (≤ 30 min), **Underserved** (30–60 min), "
        "or **Severely underserved** (> 60 min) using the trained Random Forest classifier."
    )

    if model_pipeline is None:
        st.warning(
            f"Model file not found at `{FILES['model']}`. Export `rf_accessibility_pipeline.joblib` from notebook 05 first."
        )
    else:
        county_choices = sorted(counties["county"].unique().tolist())
        default_idx = (
            county_choices.index(selected_counties[0])
            if selected_counties and selected_counties[0] in county_choices
            else 0
        )
        pred_county = st.selectbox("Select county", county_choices, index=default_idx)

        county_facs = facilities[facilities["county_key"] == normalize_name(pred_county)]
        default_lat = float(county_facs["lat"].median()) if not county_facs.empty else -1.2864
        default_lon = float(county_facs["lon"].median()) if not county_facs.empty else 36.8172

        with st.form("accessibility_prediction_form"):
            col1, col2, col3 = st.columns(3)
            with col1:
                pred_lat = st.number_input(
                    "Latitude",
                    min_value=-5.0,
                    max_value=5.5,
                    value=round(default_lat, 4),
                    format="%.4f",
                    key=f"pred_lat_{pred_county}",
                )
            with col2:
                pred_lon = st.number_input(
                    "Longitude",
                    min_value=33.5,
                    max_value=42.0,
                    value=round(default_lon, 4),
                    format="%.4f",
                    key=f"pred_lon_{pred_county}",
                )
            with col3:
                pred_pop = st.number_input(
                    "1 km² Cell Population",
                    min_value=0.0,
                    max_value=200000.0,
                    value=250.0,
                    step=50.0,
                )

            submitted = st.form_submit_button("Predict Accessibility Tier")

        if submitted:
            result = predict_accessibility(
                model_pipeline,
                county=pred_county,
                lat=pred_lat,
                lon=pred_lon,
                population=pred_pop,
            )

            res_left, res_right = st.columns([1, 2])
            with res_left:
                st.metric("Predicted Tier", result["tier"])
                st.caption(
                    f"Location: **{pred_county}** (`{pred_lat:.4f}`, `{pred_lon:.4f}`) · "
                    f"Population: **{money(pred_pop)}**"
                )

            with res_right:
                prob_df = pd.DataFrame(
                    [
                        {
                            "Tier": tier,
                            "Confidence (%)": conf,
                            "Colour": PRED_CLASS_COLOURS.get(tier, "#1f77b4"),
                        }
                        for tier, conf in result["probabilities"].items()
                    ]
                )
                prob_chart = (
                    alt.Chart(prob_df)
                    .mark_bar()
                    .encode(
                        x=alt.X(
                            "Tier:N",
                            sort=["Adequately served", "Underserved", "Severely underserved"],
                            title=None,
                        ),
                        y=alt.Y("Confidence (%):Q", scale=alt.Scale(domain=[0, 100]), title="Confidence (%)"),
                        color=alt.Color(
                            "Tier:N",
                            scale=alt.Scale(
                                domain=list(PRED_CLASS_COLOURS.keys()),
                                range=list(PRED_CLASS_COLOURS.values()),
                            ),
                            legend=None,
                        ),
                        tooltip=[
                            alt.Tooltip("Tier:N", title="Accessibility Tier"),
                            alt.Tooltip("Confidence (%):Q", title="Probability (%)", format=".1f"),
                        ],
                    )
                )
                st.altair_chart(prob_chart.properties(width="container", height=240))

# ---------- tab 5: optimization & clusters ----------
with tab_opt:
    st.subheader("Maximal Covering Location Problem (MCLP) & Spatial Clustering")
    st.write(
        "Optimal new facility placement using greedy MCLP over high-burden demand nodes, paired with "
        "HDBSCAN spatial clustering of underserved populations (notebook 06)."
    )

    if mclp_eval_df is None and clusters_df is None:
        st.info("Export Notebook 06 summary CSVs into `Data/processed/` to view optimization and clustering results.")
    else:
        # 1. MCLP Facility Placement Scenarios
        if mclp_eval_df is not None:
            st.markdown("#### 1. Optimal New Facility Placement (MCLP)")
            scenarios = mclp_eval_df["scenario"].unique().tolist()
            sel_scenario = st.selectbox("Optimization scenario", scenarios)
            scen_df = mclp_eval_df[mclp_eval_df["scenario"] == sel_scenario].sort_values("budget_p")

            budgets = scen_df["budget_p"].astype(int).tolist()
            sel_budget = st.select_slider(
                "Number of new facilities to place (budget p)",
                options=budgets,
                value=budgets[-1],
            )
            row_p = scen_df[scen_df["budget_p"] == sel_budget].iloc[0]

            m1, m2, m3, m4 = st.columns(4)
            m1.metric("Baseline Coverage", f"{row_p['baseline_coverage_pct']:.2f}%")
            m2.metric(
                f"Optimized Coverage (p={sel_budget})",
                f"{row_p['optimized_coverage_pct']:.2f}%",
                f"+{row_p['coverage_lift_pp']:.2f} pp",
            )
            m3.metric("Additional People Covered", money(row_p["additional_pop_covered"]))
            m4.metric("Coverage Threshold", f"{int(row_p['threshold_min'])} min")

            gain_chart = (
                alt.Chart(scen_df)
                .mark_line(point=True, strokeWidth=3)
                .encode(
                    x=alt.X("budget_p:O", title="New Facilities Added (p)"),
                    y=alt.Y("additional_pop_covered:Q", title="Additional Population Covered"),
                    tooltip=[
                        alt.Tooltip("budget_p:Q", title="New Facilities (p)"),
                        alt.Tooltip("additional_pop_covered:Q", title="Additional People Covered", format=",.0f"),
                        alt.Tooltip("optimized_coverage_pct:Q", title="Optimized Coverage (%)", format=".2f"),
                        alt.Tooltip("coverage_lift_pp:Q", title="Coverage Lift (pp)", format="+.2f"),
                    ],
                )
            )
            st.altair_chart(gain_chart.properties(width="container", height=260))

        # 2. Candidate Sites & HDBSCAN Underserved Clusters Map
        if mclp_candidates_df is not None or clusters_df is not None:
            st.markdown("#### 2. Priority Candidate Sites & Underserved Demand Clusters")
            cand_view = mclp_candidates_df.copy() if mclp_candidates_df is not None else pd.DataFrame()
            clust_view = clusters_df.copy() if clusters_df is not None else pd.DataFrame()

            if selected_keys:
                if not cand_view.empty and "county_key" in cand_view.columns:
                    cand_view = cand_view[cand_view["county_key"].isin(selected_keys)]
                if not clust_view.empty and "county_key" in clust_view.columns:
                    clust_view = clust_view[clust_view["county_key"].isin(selected_keys)]

            layers = []
            view_points = []

            if not cand_view.empty and {"lat", "lon"}.issubset(cand_view.columns):
                cand_view["tooltip_label"] = (
                    "Candidate Site (" + cand_view["county"].astype(str) + ")\n"
                    + "Node Pop: " + cand_view["population"].round(0).astype(int).astype(str) + "\n"
                    + "Network TT: " + cand_view["tt_network_min"].round(1).astype(str) + " min"
                )
                layers.append(
                    pdk.Layer(
                        "ScatterplotLayer",
                        data=cand_view[["lon", "lat", "tooltip_label"]],
                        get_position="[lon, lat]",
                        get_fill_color=[21, 101, 192, 210],
                        get_radius=4500,
                        radius_min_pixels=5,
                        pickable=True,
                    )
                )
                view_points.append(cand_view[["lat", "lon"]])

            if not clust_view.empty and {"lat", "lon"}.issubset(clust_view.columns):
                cluster_id_col = clust_view.columns[0]
                clust_view["tooltip_label"] = (
                    "HDBSCAN Cluster #" + clust_view[cluster_id_col].astype(str)
                    + " (" + clust_view["county"].astype(str) + ")\n"
                    + "Sample Pop: " + clust_view["sample_pop"].round(0).astype(int).astype(str) + "\n"
                    + "Mean TT: " + clust_view["mean_tt_min"].round(1).astype(str) + " min"
                )
                layers.append(
                    pdk.Layer(
                        "ScatterplotLayer",
                        data=clust_view[["lon", "lat", "tooltip_label"]],
                        get_position="[lon, lat]",
                        get_fill_color=[216, 67, 21, 210],
                        get_radius=7500,
                        radius_min_pixels=7,
                        pickable=True,
                    )
                )
                view_points.append(clust_view[["lat", "lon"]])

            if layers:
                combined_pts = pd.concat(view_points, ignore_index=True)
                opt_deck = pdk.Deck(
                    layers=layers,
                    initial_view_state=fit_view(combined_pts),
                    tooltip={"text": "{tooltip_label}"},
                    map_style="light",
                )
                st.pydeck_chart(opt_deck)
                st.markdown(
                    "<span style='color:rgb(21,101,192)'>●</span> Top MCLP Candidate Sites &nbsp;&nbsp; "
                    "<span style='color:rgb(216,67,21)'>●</span> HDBSCAN Underserved Cluster Centroids",
                    unsafe_allow_html=True,
                )
            else:
                st.info("No candidate sites or cluster centroids match the selected county filter.")

            left_t, right_t = st.columns(2)
            if not clust_view.empty:
                left_t.markdown("**Underserved Demand Clusters (HDBSCAN)**")
                show_c = [c for c in clust_view.columns if c not in ("county_key", "tooltip_label")]
                left_t.dataframe(clust_view[show_c], hide_index=True)
            if not cand_view.empty:
                right_t.markdown("**Top Candidate Locations (by Node Demand)**")
                show_cand = [c for c in ["county", "lat", "lon", "population", "tt_network_min", "drive_min", "offroad_min"] if c in cand_view.columns]
                right_t.dataframe(cand_view[show_cand].head(20), hide_index=True)

        # 3. Sensitivity & Network vs Straight-Line Comparison
        if sensitivity_df is not None or network_vs_proxy_df is not None:
            with st.expander("Sensitivity Analysis & Network vs. Straight-Line Proxy Comparison"):
                if sensitivity_df is not None:
                    st.markdown("**Travel-Speed & Threshold Sensitivity Scenarios**")
                    st.dataframe(sensitivity_df, hide_index=True)
                if network_vs_proxy_df is not None:
                    st.markdown("**County Coverage: Road Network vs. Straight-Line Proxy**")
                    comp_cols = [
                        c for c in [
                            "county", "total_pop", "network_cov_60_pct", "mvp_proxy_cov_60_pct",
                            "median_network_tt_min", "median_mvp_tt_min"
                        ] if c in network_vs_proxy_df.columns
                    ]
                    comp_view = network_vs_proxy_df[comp_cols]
                    if selected_keys and "county_key" in network_vs_proxy_df.columns:
                        comp_view = comp_view[network_vs_proxy_df["county_key"].isin(selected_keys)]
                    st.dataframe(comp_view, hide_index=True)

# ---------- tab 6: about the data ----------
with tab_about:
    st.subheader("Data sources")
    st.markdown(
        """
        | Data | Source |
        |---|---|
        | Healthcare facilities | OpenStreetMap, Kenya extract (Geofabrik), cleaned in notebook 01 (2,663 verified facilities) |
        | Road network | Offline Kenya OSM PBF extract (`kenya-261118.osm.pbf`) driving graph (658,248 nodes; 1,679,086 edges), modeled in notebook 04 |
        | Population | WorldPop 2020 1 km grid, calibrated to the 2019 Kenya Census (KNBS) county totals (47,564,296 people) |
        | Boundaries | Kenya administrative boundary shapefiles (47 counties) |
        """
    )

    if model_comp_df is not None:
        st.subheader("Out-of-Sample Classifier Benchmarks (GroupShuffleSplit)")
        st.dataframe(model_comp_df, hide_index=True)

    st.subheader("Methodology & limits to keep in mind")
    st.markdown(
        """
        - **Complete trip estimation (Phase 2):** Total travel time combines straight-line walking from the 1 km demand centroid to its nearest road node at **5 km/h**, driving along the directed road network (using OSM `maxspeed` or highway-class speed defaults from 80 km/h on motorways/trunks down to 20 km/h on tracks/service roads), and walking from the destination road node to the facility at **5 km/h**.
        - **Unreachable cells are explicit:** Grid cells with no valid path on the largest strongly connected driving component are reported separately as **Unreachable / Missing** rather than merged into the >60-minute tier.
        - **Off-road approximations:** Both walking legs use straight-line Euclidean distances in `EPSG:32737` and do not model footpaths, elevation/terrain, or physical barriers.
        - **OpenStreetMap completeness:** OSM has fewer entries than Kenya's official Master Health Facility List, so counties with sparse mapping may appear worse served than they are.
        - **Results are planning estimates**, not real-time routing directions.
        """
    )
    with st.expander("Data check"):
        st.write(f"Data folder: `{PROCESSED_DIR}`")
        st.write(f"Model path: `{FILES['model']}` (`{'Loaded' if model_pipeline is not None else 'Missing'}`)")
        st.write(f"County column in the facility file: `{county_col_found}`")
        st.write(f"Facilities with a county: {int(facilities['county_key'].ne('').sum()):,} of {len(facilities):,}")
    st.caption("Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).")