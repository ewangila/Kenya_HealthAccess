from pathlib import Path
import altair as alt
import folium
import pandas as pd
import streamlit as st
from streamlit_folium import st_folium

from src.predict import predict_accessibility
from src.spatial_lookup import build_grid_index, lookup_nearest_cell


@st.cache_data
def load_grid_lookup(processed_dir: Path) -> pd.DataFrame:
    return pd.read_parquet(processed_dir / "grid_lookup.parquet")


def render_predictor_tab(
    *,
    model_pipeline,
    model_path: Path,
    processed_dir: Path,
    counties: pd.DataFrame,
    facilities: pd.DataFrame,
    selected_counties: list[str],
    normalize_name,
    money,
    pred_class_colours: dict[str, str],
) -> None:
    st.subheader("Healthcare Accessibility Tier Predictor")
    st.write(
        "Click anywhere on the map (or pick a preset) to estimate whether a 1 km² location is "
        "**Adequately served** (≤ 30 min), **Underserved** (30–60 min), or **Severely underserved** (> 60 min)."
    )

    if model_pipeline is None:
        st.warning(
            f"Model file not found at `{model_path}`. Export `rf_accessibility_pipeline.joblib` from notebook 05 first."
        )
        return

    grid_df = load_grid_lookup(processed_dir)
    grid_tree = build_grid_index(grid_df)
    county_choices = sorted(counties["county"].unique().tolist())
    norm_county_map = {normalize_name(c): c for c in county_choices}

    default_county = (
        selected_counties[0]
        if selected_counties and selected_counties[0] in county_choices
        else county_choices[0]
    )

    if "pred_county" not in st.session_state:
        st.session_state.pred_county = default_county
        st.session_state.pred_county_select = default_county
        c_facs = facilities[facilities["county_key"] == normalize_name(default_county)]
        st.session_state.pred_lat = round(float(c_facs["lat"].median()), 5) if not c_facs.empty else -1.2864
        st.session_state.pred_lon = round(float(c_facs["lon"].median()), 5) if not c_facs.empty else 36.8172
        st.session_state.last_map_click = None

    st.caption("Quick presets:")
    p1, p2, p3 = st.columns(3)
    presets = [
        (p1, "Urban: Nairobi CBD", "Nairobi", -1.2864, 36.8172),
        (p2, "Peri-Urban: Kisumu", "Kisumu", -0.0917, 34.7680),
        (p3, "Remote: Wajir North", "Wajir", 2.9500, 39.8500),
    ]
    for col, label, p_county, p_lat, p_lon in presets:
        if col.button(label, use_container_width=True):
            matched = norm_county_map.get(normalize_name(p_county), st.session_state.pred_county)
            st.session_state.pred_county = matched
            st.session_state.pred_county_select = matched
            st.session_state.pred_lat = p_lat
            st.session_state.pred_lon = p_lon
            st.rerun()

    def _on_county_change():
        chosen = st.session_state.pred_county_select
        st.session_state.pred_county = chosen
        c_facs = facilities[facilities["county_key"] == normalize_name(chosen)]
        if not c_facs.empty:
            st.session_state.pred_lat = round(float(c_facs["lat"].median()), 5)
            st.session_state.pred_lon = round(float(c_facs["lon"].median()), 5)

    st.session_state.pred_county_select = st.session_state.pred_county
    st.selectbox(
        "County (or click directly on the map below)",
        county_choices,
        key="pred_county_select",
        on_change=_on_county_change,
    )

    m = folium.Map(
        location=[st.session_state.pred_lat, st.session_state.pred_lon],
        zoom_start=8,
        tiles="OpenStreetMap",
    )
    folium.Marker(
        location=[st.session_state.pred_lat, st.session_state.pred_lon],
        tooltip=f"({st.session_state.pred_lat:.4f}, {st.session_state.pred_lon:.4f})",
        icon=folium.Icon(color="red", icon="crosshairs", prefix="fa"),
    ).add_to(m)

    map_state = st_folium(
        m,
        height=380,
        use_container_width=True,
        key="predictor_map",
        returned_objects=["last_clicked"],
    )

    clicked = map_state.get("last_clicked") if map_state else None
    if clicked:
        click_pair = (round(clicked["lat"], 5), round(clicked["lng"], 5))
        if click_pair != st.session_state.last_map_click:
            st.session_state.last_map_click = click_pair
            in_bounds = -5.0 <= click_pair[0] <= 5.5 and 33.5 <= click_pair[1] <= 42.0
            snapped = lookup_nearest_cell(click_pair[0], click_pair[1], grid_tree, grid_df) if in_bounds else None
            if in_bounds and snapped is not None:
                st.session_state.pred_lat, st.session_state.pred_lon = click_pair
                matched = norm_county_map.get(normalize_name(str(snapped["county"])))
                if matched:
                    st.session_state.pred_county = matched
                st.rerun()
            else:
                st.warning("Selected point is outside Kenya's bounds (33.5°E–42.0°E, 5.0°S–5.5°N). Click inside Kenya.")

    with st.expander("Advanced: Enter exact coordinates"):
        col_lat, col_lon = st.columns(2)
        safe_lat = min(max(float(st.session_state.pred_lat), -5.0), 5.5)
        safe_lon = min(max(float(st.session_state.pred_lon), 33.5), 42.0)
        manual_lat = col_lat.number_input("Latitude", -5.0, 5.5, safe_lat, 0.01, "%.5f")
        manual_lon = col_lon.number_input("Longitude", 33.5, 42.0, safe_lon, 0.01, "%.5f")
        if (round(manual_lat, 5), round(manual_lon, 5)) != (st.session_state.pred_lat, st.session_state.pred_lon):
            st.session_state.pred_lat = round(manual_lat, 5)
            st.session_state.pred_lon = round(manual_lon, 5)
            st.rerun()

    cell = lookup_nearest_cell(st.session_state.pred_lat, st.session_state.pred_lon, grid_tree, grid_df)
    if cell is None:
        st.warning("Selected point falls outside the 1 km Kenya population grid. Click inside Kenya's borders.")
        return

    active_county = norm_county_map.get(normalize_name(str(cell["county"])), st.session_state.pred_county)
    active_lat, active_lon, base_pop = float(cell["latitude"]), float(cell["longitude"]), float(cell["population"])

    m1, m2, m3 = st.columns(3)
    m1.metric("County", active_county)
    m2.metric("Grid Cell Center", f"{active_lat:.4f}, {active_lon:.4f}")
    m3.metric("1 km² Cell Population", money(base_pop))

    pred_pop = st.slider(
        "Simulate 1 km² cell population (what-if)",
        min_value=0,
        max_value=max(50000, int(base_pop * 2)),
        value=int(round(base_pop)),
        step=50,
    )

    if st.button("Predict Accessibility Tier", type="primary"):
        result = predict_accessibility(model_pipeline, active_county, active_lat, active_lon, pred_pop)
        res_left, res_right = st.columns([1, 2])
        with res_left:
            st.metric("Predicted Tier", result["tier"])
            st.caption(f"Location: **{active_county}** (`{active_lat:.4f}`, `{active_lon:.4f}`) · Population: **{money(pred_pop)}**")
        with res_right:
            prob_df = pd.DataFrame([{"Tier": t, "Confidence (%)": c} for t, c in result["probabilities"].items()])
            prob_chart = (
                alt.Chart(prob_df)
                .mark_bar()
                .encode(
                    x=alt.X("Tier:N", sort=["Adequately served", "Underserved", "Severely underserved"], title=None),
                    y=alt.Y("Confidence (%):Q", scale=alt.Scale(domain=[0, 100]), title="Confidence (%)"),
                    color=alt.Color(
                        "Tier:N",
                        scale=alt.Scale(domain=list(pred_class_colours.keys()), range=list(pred_class_colours.values())),
                        legend=None,
                    ),
                    tooltip=[alt.Tooltip("Tier:N"), alt.Tooltip("Confidence (%):Q", format=".1f")],
                )
            )
            st.altair_chart(prob_chart.properties(width="container", height=240))