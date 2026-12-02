"""Kenya Healthcare Accessibility: Streamlit dashboard (MVP prototype).

Run from the project folder:
    streamlit run app/streamlit_app.py

Reads only small files from Data/processed/, so it starts fast and does not need
the 663,007-row demand grid:
    facilities_clean.parquet              (notebook 01)
    county_accessibility_provisional.csv  (notebook 02)
    county_class_summary_mvp.csv          (notebook 03, optional until it is saved)
"""

import re
from pathlib import Path

import pandas as pd
import pydeck as pdk
import streamlit as st

BASE_DIR = Path(__file__).resolve().parents[1]


def find_processed_dir() -> Path:
    """Notebooks save to Data/processed next to wherever they were run, so look in both places."""
    for folder in [
        BASE_DIR / "Data" / "processed",
        BASE_DIR / "Notebooks" / "Data" / "processed",
        BASE_DIR / "notebooks" / "Data" / "processed",
    ]:
        if (folder / "facilities_clean.parquet").exists():
            return folder
    return BASE_DIR / "Data" / "processed"


PROCESSED_DIR = find_processed_dir()

# Settings used by the app. Keep them in step with the notebooks.
CLASS_CUTOFFS_KM = {"adequate": 5, "underserved": 10}      # straight-line distance, provisional
COUNTED_CATEGORIES = ["hospital", "clinic", "doctors"]     # pharmacy and other_healthcare are not counted

FILES = {
    "facilities": PROCESSED_DIR / "facilities_clean.parquet",
    "county": PROCESSED_DIR / "county_accessibility_provisional.csv",
    "classes": PROCESSED_DIR / "county_class_summary_mvp.csv",
}

CATEGORY_COLOURS = {
    "hospital": [200, 40, 40],
    "clinic": [31, 119, 180],
    "doctors": [44, 160, 44],
    "pharmacy": [255, 127, 14],
    "other_healthcare": [127, 127, 127],
}
CLASS_ORDER = ["Adequately Served", "Underserved", "Severely Underserved"]
ALL_COUNTIES = "All counties"

st.set_page_config(page_title="Kenya Healthcare Accessibility", page_icon="🏥", layout="wide")


# ---------- helpers ----------
def normalize_name(name: object) -> str:
    """Same name cleaning as the notebooks, so county names match across files."""
    if pd.isna(name):
        return ""
    cleaned = re.sub(r"['’]", "", str(name).upper().strip())
    cleaned = re.sub(r"[/\\\-.]+", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


@st.cache_data
def load_facilities() -> pd.DataFrame:
    df = pd.read_parquet(FILES["facilities"])
    if not {"lon", "lat"}.issubset(df.columns):
        import geopandas as gpd  # only needed if lon and lat were not saved

        gdf = gpd.read_parquet(FILES["facilities"]).to_crs("EPSG:4326")
        df["lon"], df["lat"] = gdf.geometry.x, gdf.geometry.y
    df = df.drop(columns=[c for c in ["geometry", "geom_raw_wkt"] if c in df.columns])
    df["name"] = df["name"].fillna("(no name)") if "name" in df.columns else "(no name)"
    county_col = next((c for c in ["county_name", "county", "county_key", "adm1_name"] if c in df.columns), None)
    df["county_key"] = df[county_col].map(normalize_name) if county_col else ""
    return df


@st.cache_data
def load_county_table() -> pd.DataFrame:
    df = pd.read_csv(FILES["county"])
    df["county_key"] = df["county"].map(normalize_name)
    return df


@st.cache_data
def load_class_summary() -> pd.DataFrame | None:
    if not FILES["classes"].exists():
        return None
    df = pd.read_csv(FILES["classes"])
    df["county_key"] = df["county"].map(normalize_name)
    return df


def money(n: float) -> str:
    return f"{n:,.0f}"


# ---------- load data ----------
missing = [p.name for k, p in FILES.items() if k != "classes" and not p.exists()]
if missing:
    st.error(
        f"Missing files in {PROCESSED_DIR}: " + ", ".join(missing)
        + ". Run notebooks 01 and 02 first, then restart the app."
    )
    st.stop()

facilities = load_facilities()
counties = load_county_table()
class_summary = load_class_summary()
if class_summary is not None and {"adequate_max_km", "underserved_max_km"}.issubset(class_summary.columns):
    CLASS_CUTOFFS_KM = {
        "adequate": float(class_summary["adequate_max_km"].iloc[0]),
        "underserved": float(class_summary["underserved_max_km"].iloc[0]),
    }  # the file knows which cut-offs the notebook used

# ---------- sidebar ----------
st.sidebar.header("Filters")
county_names = [ALL_COUNTIES] + sorted(counties["county"].tolist())
selected_county = st.sidebar.selectbox("County", county_names)

available_types = [c for c in CATEGORY_COLOURS if c in set(facilities["facility_category"])]
selected_types = st.sidebar.multiselect(
    "Facility types",
    available_types,
    default=[c for c in COUNTED_CATEGORIES if c in available_types],
    help="The main analysis counts hospital, clinic and doctors. Pharmacies are shown only if you add them.",
)
st.sidebar.markdown("---")
st.sidebar.caption(
    f"Provisional levels (straight-line distance): Adequately Served up to {CLASS_CUTOFFS_KM['adequate']:g} km, "
    f"Underserved up to {CLASS_CUTOFFS_KM['underserved']:g} km, Severely Underserved beyond."
)

selected_key = normalize_name(selected_county) if selected_county != ALL_COUNTIES else None

fac_view = facilities[facilities["facility_category"].isin(selected_types)]
if selected_key and facilities["county_key"].ne("").any():
    fac_view = fac_view[fac_view["county_key"] == selected_key]

# Facility counts follow the selected types, so they match the map
if facilities["county_key"].ne("").any():
    selected_counts = facilities[facilities["facility_category"].isin(selected_types)].groupby("county_key").size()
    counties["facilities_selected"] = counties["county_key"].map(selected_counts).fillna(0).astype(int)
    counties["facilities_per_100k_selected"] = (
        counties["facilities_selected"] / counties["pop_2019_calibrated"] * 100_000
    ).round(2)
per100k_col = "facilities_per_100k_selected" if "facilities_per_100k_selected" in counties.columns else "facilities_per_100k_pop"
count_col = "facilities_selected" if "facilities_selected" in counties.columns else "total_facilities"

county_row = counties[counties["county_key"] == selected_key].iloc[0] if selected_key else None
if selected_key and facilities["county_key"].eq("").all():
    st.sidebar.warning("The facility file has no county column, so facilities are not filtered by county.")

# ---------- header ----------
st.title("Kenya Healthcare Accessibility")
st.caption(
    "Where are healthcare facilities, and how far do people live from them? "
    "MVP prototype using OpenStreetMap facilities and straight-line distance."
)

tab_map, tab_county, tab_levels, tab_about = st.tabs(
    ["Facility Explorer", "Access by county", "Access levels", "About the data"]
)

# ---------- tab 1: facility explorer ----------
with tab_map:
    c1, c2, c3 = st.columns(3)
    c1.metric("Facilities shown", money(len(fac_view)))
    c2.metric("Hospitals shown", money((fac_view["facility_category"] == "hospital").sum()))
    if county_row is not None and per100k_col in counties.columns:
        c3.metric("Facilities per 100,000 people", f"{county_row[per100k_col]:.1f}")
    else:
        c3.metric("Counties", "47" if not selected_key else "1")

    if fac_view.empty:
        st.info("No facilities match these filters.")
    else:
        plot_df = fac_view.assign(
            colour=fac_view["facility_category"].map(CATEGORY_COLOURS).apply(lambda c: c if isinstance(c, list) else [127, 127, 127])
        )
        view = pdk.ViewState(
            latitude=float(plot_df["lat"].mean()),
            longitude=float(plot_df["lon"].mean()),
            zoom=5.2 if not selected_key else 8,
        )
        layer = pdk.Layer(
            "ScatterplotLayer",
            data=plot_df[["lon", "lat", "name", "facility_category", "colour"]],
            get_position="[lon, lat]",
            get_fill_color="colour",
            get_radius=2500 if not selected_key else 900,
            radius_min_pixels=3,
            pickable=True,
            opacity=0.8,
        )
        st.pydeck_chart(
            pdk.Deck(
                layers=[layer],
                initial_view_state=view,
                tooltip={"text": "{name}\n{facility_category}"},
                map_style="light",
            )
        )
        legend = "  ".join(
            f"<span style='color:rgb({r},{g},{b})'>●</span> {name}"
            for name, (r, g, b) in CATEGORY_COLOURS.items()
            if name in selected_types
        )
        st.markdown(legend, unsafe_allow_html=True)

        left, right = st.columns(2)
        left.subheader("Facilities by type")
        left.bar_chart(fac_view["facility_category"].value_counts())
        right.subheader("Facilities by county" if not selected_key else "Largest facility names")
        if not selected_key and facilities["county_key"].ne("").any():
            by_county = fac_view.groupby("county_key").size().sort_values(ascending=False).head(15)
            right.bar_chart(by_county)
        else:
            right.dataframe(fac_view[["name", "facility_category"]].head(15), hide_index=True)

    st.caption("Map data © OpenStreetMap contributors (ODbL). OpenStreetMap is probably incomplete (see About the data).")

# ---------- tab 2: access by county ----------
with tab_county:
    st.subheader("How far do people live from a facility?")
    metric_options = {
        "Share of people within 5 km of a facility (%)": "pct_pop_within_5km_fac",
        "Average distance to a facility (km)": "w_mean_dist_fac_km",
        "Median distance to a facility (km)": "w_median_dist_fac_km",
        "Average distance to a hospital (km)": "w_mean_dist_hosp_km",
        "Facilities per 100,000 people": per100k_col,
    }
    metric_options = {k: v for k, v in metric_options.items() if v in counties.columns}
    label = st.selectbox("Measure", list(metric_options))
    col = metric_options[label]

    chart_df = counties.set_index("county")[col].sort_values(ascending=False)
    st.bar_chart(chart_df)

    show_cols = {
        "county": "County",
        "pop_2019_calibrated": "People (2019, scaled)",
        "pct_pop_within_5km_fac": "% within 5 km",
        "w_mean_dist_fac_km": "Average km to facility",
        "w_median_dist_fac_km": "Median km to facility",
        count_col: "Mapped facilities (selected types)",
        per100k_col: "Facilities per 100k (selected types)",
    }
    table = counties[[c for c in show_cols if c in counties.columns]].rename(columns=show_cols)
    if selected_key:
        table = table[table["County"].map(normalize_name) == selected_key]
    st.dataframe(table, hide_index=True)
    st.caption(
        "Distances are straight-line and provisional, and are weighted by where people live. "
        "They come from notebook 02 and use all mapped facilities, pharmacies included, until that notebook counts only the agreed types. "
        "Counties with few mapped facilities may look worse served than they are."
    )

# ---------- tab 3: access levels ----------
with tab_levels:
    st.subheader("Adequately Served, Underserved, Severely Underserved")
    st.write(
        f"Each 1 km cell is placed in a level by its straight-line distance to the nearest facility: "
        f"up to {CLASS_CUTOFFS_KM['adequate']:g} km, up to {CLASS_CUTOFFS_KM['underserved']:g} km, or more."
    )
    if class_summary is None:
        st.info(
            "The level summary file is not saved yet. Add the snippet from the team briefing to "
            "notebook 03, run it, and this tab will fill in."
        )
    else:
        view_df = class_summary if not selected_key else class_summary[class_summary["county_key"] == selected_key]
        agg = view_df.groupby("accessibility_class", as_index=False)["pop_2019_calibrated"].sum()
        agg["accessibility_class"] = pd.Categorical(agg["accessibility_class"], CLASS_ORDER, ordered=True)
        agg = agg.sort_values("accessibility_class")
        total = agg["pop_2019_calibrated"].sum()
        agg["share_of_people_pct"] = (agg["pop_2019_calibrated"] / total * 100).round(1)

        cols = st.columns(3)
        for box, (_, row) in zip(cols, agg.iterrows()):
            box.metric(str(row["accessibility_class"]), f"{row['share_of_people_pct']:.1f}%", f"{money(row['pop_2019_calibrated'])} people", delta_color="off")
        st.bar_chart(agg.set_index("accessibility_class")["share_of_people_pct"])
        st.caption("Shares are of people, not of land area. Most populated land is far from a facility, but few people live there.")

# ---------- tab 4: about the data ----------
with tab_about:
    st.subheader("Data sources")
    st.markdown(
        """
        | Data | Source |
        |---|---|
        | Healthcare facilities | OpenStreetMap, Kenya extract (Geofabrik), cleaned in notebook 01 |
        | Population | WorldPop 2020 1 km grid, scaled to the 2019 Census (KNBS) county totals |
        | Boundaries | Kenya administrative boundary shapefiles (47 counties) |
        """
    )
    st.subheader("Limits to keep in mind")
    st.markdown(
        """
        - **OpenStreetMap is probably incomplete.** The official Kenya Master Health Facility List has far more entries
          than our 2,663 mapped facilities, so counties with few mapped facilities may look worse served than they are.
        - **Straight-line distance is provisional.** Real journeys are longer. Phase 2 replaces it with road travel time.
        - **Cut-offs are our own choice** (based on the national 5 km benchmark) and are tested in the sensitivity analysis.
        - **Pharmacies** sell medicine but do not give clinical care. The map hides them by default. The distances from notebook 02 still include them until that notebook is updated.
        - **Population is scaled** to the 2019 Census, and some counties differ a lot from the WorldPop estimate.
        - Results are planning estimates, not verified facts.
        """
    )
    st.caption("Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).")