import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st
from components.ui_helpers import render_page_header, render_kpi_card, render_api_error
from config.settings import THEME
from services.api_client import APIClientError, fetch_overview, fetch_counties

def render_overview_page():
    render_page_header("National Healthcare Accessibility Overview",
        "Baseline geographic accessibility to mapped healthcare facilities across Kenya.",
        "National Baseline Analytics")
    try:
        with st.spinner("Loading national indicators..."):
            overview, records = fetch_overview(), fetch_counties()
    except APIClientError as exc:
        render_api_error(str(exc)); return
    if not overview or not records:
        st.warning("The API returned no overview or county records."); return
    df = pd.DataFrame(records)
    for col in ["total_pop", "pop_weighted_tt_any_min", "pct_pop_within_30min", "pct_pop_over_60min"]:
        if col in df: df[col] = pd.to_numeric(df[col], errors="coerce")
    values = [
        ("Modelled Population", f"{overview.get('total_population', 0):,.0f}", "Population represented in the model", "primary"),
        ("Counties Covered", overview.get("counties_covered", 0), "Counties represented in the analysis", "teal"),
        ("Weighted Travel Time", f"{overview.get('weighted_average_travel_time_min', 0):.1f} min", "Population-weighted average", "primary"),
        ("Within 30 Minutes", f"{overview.get('population_within_30_minutes_pct', 0):.1f}%", "Population share", "teal"),
        ("Over 60 Minutes", f"{overview.get('population_over_60_minutes_pct', 0):.1f}%", "Population share", "danger"),
    ]
    cols = st.columns(5)
    for col, item in zip(cols, values):
        with col: render_kpi_card(*item)
    within = float(overview.get("population_within_30_minutes_pct", 0) or 0)
    over = float(overview.get("population_over_60_minutes_pct", 0) or 0)
    middle = max(0, 100 - within - over)
    left, right = st.columns(2)
    with left:
        st.subheader("National population access breakdown")
        pie = px.pie(pd.DataFrame({"Band":["≤30 min","31–60 min",">60 min"],
                                  "Share":[within,middle,over]}),
                     names="Band", values="Share", hole=.5)
        st.plotly_chart(pie, use_container_width=True)
        st.caption("The 31–60 minute share is calculated as the remainder.")
    with right:
        st.subheader("County travel time and 30-minute coverage")
        fig = px.scatter(df, x="pop_weighted_tt_any_min", y="pct_pop_within_30min",
                         size="total_pop", hover_name="county",
                         color="pct_pop_over_60min",
                         labels={"pop_weighted_tt_any_min":"Weighted travel time (min)",
                                 "pct_pop_within_30min":"Within 30 min (%)",
                                 "pct_pop_over_60min":"Over 60 min (%)"})
        st.plotly_chart(fig, use_container_width=True)
    st.subheader("County accessibility rankings")
    metric = st.selectbox("Rank by", [
        "pop_weighted_tt_any_min", "pct_pop_over_60min", "pct_pop_within_30min"])
    ascending = metric == "pct_pop_within_30min"
    ranked = df.sort_values(metric, ascending=ascending)
    st.plotly_chart(px.bar(ranked, x=metric, y="county", orientation="h",
                           labels={metric:metric.replace("_"," ").title(), "county":"County"}),
                    use_container_width=True)
    st.dataframe(ranked, use_container_width=True, hide_index=True)
