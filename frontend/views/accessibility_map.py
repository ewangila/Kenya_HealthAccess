import copy
import folium
import pandas as pd
import streamlit as st
from streamlit_folium import st_folium
from components.ui_helpers import render_page_header, render_api_error
from services.api_client import APIClientError, fetch_counties
from services.geo_service import load_counties_geojson, normalize_county_name, feature_county_name

def render_accessibility_map_page():
    render_page_header("Geographic Healthcare Accessibility Map",
        "County-level baseline travel-time and population coverage indicators.", "GIS Spatial Explorer")
    try: records = fetch_counties()
    except APIClientError as exc: render_api_error(str(exc)); return
    df = pd.DataFrame(records)
    if df.empty: st.warning("No county metrics available."); return
    geo, error = load_counties_geojson()
    if error: st.error(error + " Add a verified 47-county GeoJSON at frontend/data/kenya_counties.geojson."); return
    indicator = st.selectbox("Map indicator", [
        ("pop_weighted_tt_any_min", "Population-weighted travel time (min)"),
        ("pct_pop_within_30min", "Population within 30 minutes (%)"),
        ("pct_pop_over_60min", "Population over 60 minutes (%)")],
        format_func=lambda x:x[1])
    metric, label = indicator
    df[metric] = pd.to_numeric(df[metric], errors="coerce")
    df["join_name"] = df["county"].map(normalize_county_name)
    lookup = df.set_index("join_name").to_dict("index")
    enriched = copy.deepcopy(geo); matched = 0
    for feature in enriched["features"]:
        props = feature.setdefault("properties", {})
        name = feature_county_name(props); key = normalize_county_name(name)
        row = lookup.get(key)
        props["join_name"] = key
        props["county_label"] = row["county"] if row else name
        props["metric_label"] = f'{row[metric]:,.1f}' if row and pd.notna(row[metric]) else "No matched data"
        if row: matched += 1
    m = folium.Map(location=[0.35,37.85], zoom_start=6, tiles="CartoDB positron")
    folium.Choropleth(
        geo_data=enriched, data=df, columns=["join_name", metric],
        key_on="feature.properties.join_name", fill_color="YlOrRd",
        fill_opacity=.75, line_opacity=.6, nan_fill_color="#D1D5DB",
        legend_name=label).add_to(m)
    folium.GeoJsonTooltip(fields=["county_label","metric_label"],
        aliases=["County","Indicator"]).add_to(m)
    st_folium(m, use_container_width=True, height=600)
    st.caption(f"Matched {matched} of {len(df)} county records to boundary features. "
               "Grey areas indicate unmatched or missing values.")
    st.subheader("County metric table")
    st.dataframe(df.drop(columns=["join_name"]), use_container_width=True, hide_index=True)
