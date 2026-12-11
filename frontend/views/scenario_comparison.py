import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from components.ui_helpers import render_page_header, render_kpi_card, render_api_error
from config.settings import VALID_BUDGETS, VALID_THRESHOLDS
from services.api_client import APIClientError, fetch_scenario_comparison, fetch_scenarios

def render_scenario_comparison_page():
    render_page_header("MCLP Healthcare Facility Optimization Scenarios",
        "Compare baseline coverage with modelled coverage after adding candidate sites.",
        "Optimization & Scenario Modeling")
    st.info("MCLP-selected sites are analytical planning scenarios, not existing or constructed facilities.")
    c1,c2 = st.columns(2)
    with c1: threshold = st.selectbox("Travel-time threshold (minutes)", VALID_THRESHOLDS)
    with c2: budget = st.selectbox("Proposed site budget (p)", VALID_BUDGETS, index=1)
    try:
        rows = fetch_scenario_comparison(threshold)
        all_rows = fetch_scenarios()
    except APIClientError as exc: render_api_error(str(exc)); return
    df = pd.DataFrame(rows)
    if df.empty: st.warning("No scenarios returned for this threshold."); return
    for col in ["budget_p","baseline_coverage_pct","optimized_coverage_pct","additional_pop_covered","coverage_lift_pp"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    selected = df[df["budget_p"] == budget]
    if selected.empty:
        st.warning(f"Budget p={budget} is not available for this threshold; showing first returned scenario.")
        active = df.iloc[0]
    else: active = selected.iloc[0]
    cols = st.columns(4)
    kpis = [
        ("Baseline coverage",f'{active["baseline_coverage_pct"]:.2f}%',f'Within {threshold} minutes',"primary"),
        ("Optimized coverage",f'{active["optimized_coverage_pct"]:.2f}%',f'With p={int(active["budget_p"])} sites',"teal"),
        ("Additional population",f'{active["additional_pop_covered"]:,.0f}',"Additional covered population","teal"),
        ("Coverage gain",f'+{active["coverage_lift_pp"]:.2f} pp',"Percentage-point change","amber")]
    for col,item in zip(cols,kpis):
        with col: render_kpi_card(*item)
    df = df.sort_values("budget_p")
    fig = go.Figure()
    fig.add_bar(name="Baseline", x=df["budget_p"], y=df["baseline_coverage_pct"])
    fig.add_bar(name="Optimized", x=df["budget_p"], y=df["optimized_coverage_pct"])
    fig.update_layout(barmode="group", xaxis_title="New-site budget (p)",
                      yaxis_title="Population covered (%)", yaxis_range=[0,100])
    st.plotly_chart(fig, use_container_width=True)
    st.subheader("Additional population covered")
    st.bar_chart(df.set_index("budget_p")["additional_pop_covered"])
    st.subheader("All scenario records")
    st.dataframe(pd.DataFrame(all_rows), use_container_width=True, hide_index=True)
