"""Kenya Healthcare Accessibility: Streamlit dashboard (Phase 2 travel-time model).

Run from the project folder:
    streamlit run app/streamlit_app.py

Reads only small files from Data/processed/, so it starts fast and does not need
the 663,007-row demand grid:
    facilities_clean.parquet          (notebook 01)
    county_accessibility_phase2.csv   (notebook 04)

Filters (sidebar): counties (pick one or several), facility types, facility name search.
Every tab, the map and the numbers follow the filters.
"""

from __future__ import annotations

import math
import re
from pathlib import Path

import altair as alt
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

# Settings used by the app. Keep them in step with notebook 04.
TRAVEL_TIME_CUTOFFS_MIN = {"adequate": 30, "underserved": 60}  # road network + 5 km/h walk
COUNTED_CATEGORIES = ["hospital", "clinic", "doctors"]         # pharmacy and other_healthcare are not counted

FILES = {
    "facilities": PROCESSED_DIR / "facilities_clean.parquet",
    "county": PROCESSED_DIR / "county_accessibility_phase2.csv",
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
    # Alias total_pop so downstream population-per-100k calculations work seamlessly
    if "total_pop" in df.columns and "pop_2019_calibrated" not in df.columns:
        df["pop_2019_calibrated"] = df["total_pop"]
    df["pct_pop_within_60min"] = (df["pct_pop_within_30min"] + df["pct_pop_30_to_60min"]).round(2)
    return df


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


# ---------- load data ----------
missing = [p.name for p in FILES.values() if not p.exists()]
if missing:
    st.error(
        f"Missing files in {PROCESSED_DIR}: " + ", ".join(missing)
        + ". Run notebooks 01 and 04 first, then restart the app."
    )
    st.stop()

facilities, county_col_found = load_facilities()
counties = load_county_table()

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
st.sidebar.caption(
    f"Travel-time tiers (driving + 5 km/h walk): Adequately Served ≤ {TRAVEL_TIME_CUTOFFS_MIN['adequate']:g} min, "
    f"Underserved {TRAVEL_TIME_CUTOFFS_MIN['adequate']:g}–{TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, "
    f"Severely Underserved > {TRAVEL_TIME_CUTOFFS_MIN['underserved']:g} min, plus Unreachable / Missing."
)
    f"Provisional levels (straight-line distance): Adequately Served up to {CLASS_CUTOFFS_KM['adequate']:g} km, "
    f"Underserved up to {CLASS_CUTOFFS_KM['underserved']:g} km, Severely Underserved beyond."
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

# Facility counts by county follow the selected types, so they match the map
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

tab_map, tab_county, tab_levels, tab_about = st.tabs(
    ["Facility Explorer", "Access by county", "Access levels", "About the data"]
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
        # A new key for each set of filters makes the map re-centre on the filtered facilities
        map_key = "map-" + str(abs(hash((tuple(sorted(selected_keys)), tuple(selected_types), search_text.strip()))))
        try:
            st.pydeck_chart(deck, key=map_key)
        except TypeError:  # older Streamlit without the key option: upgrade with pip install -U streamlit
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

# ---------- tab 4: about the data ----------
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
        st.write(f"County column in the facility file: `{county_col_found}`")
        st.write(f"Facilities with a county: {int(facilities['county_key'].ne('').sum()):,} of {len(facilities):,}")
    st.caption("Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).")
