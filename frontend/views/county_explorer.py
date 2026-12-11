import pandas as pd
import plotly.express as px
import streamlit as st
from components.ui_helpers import render_page_header, render_kpi_card, render_api_error
from services.api_client import APIClientError, fetch_counties, fetch_county_detail, fetch_overview

def render_county_explorer_page():
    render_page_header("County Healthcare Accessibility Explorer",
        "Explore county indicators and compare them with national benchmarks.", "County-Level Analysis")
    try:
        df = pd.DataFrame(fetch_counties()); overview = fetch_overview()
    except APIClientError as exc: render_api_error(str(exc)); return
    names = sorted(df["county"].dropna().astype(str).unique())
    search = st.text_input("Search county").strip().lower()
    options = [n for n in names if search in n.lower()] or names
    county = st.selectbox("Select county", options)
    try: detail = fetch_county_detail(county)
    except APIClientError as exc: render_api_error(str(exc)); return
    metrics = [
        ("Population", f'{detail.get("total_pop",0):,.0f}', "Modelled population", "primary"),
        ("Weighted travel time", f'{detail.get("pop_weighted_tt_any_min",0):.1f} min', "County indicator", "amber"),
        ("Within 30 minutes", f'{detail.get("pct_pop_within_30min",0):.1f}%', "Population share", "teal"),
        ("Over 60 minutes", f'{detail.get("pct_pop_over_60min",0):.1f}%', "Population share", "danger"),
    ]
    cols = st.columns(4)
    for col, item in zip(cols, metrics):
        with col: render_kpi_card(*item)
    compare = pd.DataFrame([
        {"Indicator":"Within 30 min (%)","County":detail.get("pct_pop_within_30min",0),
         "National":overview.get("population_within_30_minutes_pct",0)},
        {"Indicator":"Over 60 min (%)","County":detail.get("pct_pop_over_60min",0),
         "National":overview.get("population_over_60_minutes_pct",0)},
    ])
    st.subheader("County versus national coverage")
    st.plotly_chart(px.bar(compare, x="Indicator", y=["County","National"], barmode="group"),
                    use_container_width=True)
    national_tt = float(overview.get("weighted_average_travel_time_min",0) or 0)
    county_tt = float(detail.get("pop_weighted_tt_any_min",0) or 0)
    delta = county_tt-national_tt
    if delta > 0:
        st.warning(f"{county} has a population-weighted travel time {delta:.1f} minutes above the national average.")
    else:
        st.info(f"{county} has a population-weighted travel time {abs(delta):.1f} minutes below the national average (or equal).")
    extra = {k:v for k,v in detail.items() if k not in {
        "county","total_pop","pop_weighted_tt_any_min","pct_pop_within_30min","pct_pop_over_60min"}}
    if extra:
        with st.expander("Additional API fields"): st.json(extra)
