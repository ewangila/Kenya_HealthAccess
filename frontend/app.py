"""Independent frontend for the Kenya Healthcare Accessibility platform."""
import streamlit as st
from components.styles import inject_custom_css
from config.settings import API_BASE_URL
from services.api_client import fetch_health
from views.overview import render_overview_page
from views.accessibility_map import render_accessibility_map_page
from views.county_explorer import render_county_explorer_page
from views.scenario_comparison import render_scenario_comparison_page
from views.facility_map import render_facility_map_page
from views.methodology import render_methodology_page

st.set_page_config(page_title="Kenya HealthAccess", page_icon="🏥",
                   layout="wide", initial_sidebar_state="expanded")
inject_custom_css()
with st.sidebar:
    st.title("🏥 Kenya HealthAccess")
    st.caption("Spatial Accessibility & Facility Optimization")
    page = st.radio("Navigation", [
        "National Overview", "Kenya Accessibility Map", "County Exploration",
        "MCLP Scenario Comparison", "Proposed Facility Map", "Methodology & Data Sources"])
    st.divider()
    healthy, message = fetch_health()
    st.success("API: Connected") if healthy else st.error("API: Unavailable")
    if not healthy: st.caption(message)
    if st.button("Refresh cached data", use_container_width=True):
        st.cache_data.clear()
        st.rerun()
    st.caption(f"Backend: {API_BASE_URL}")

routes = {
    "National Overview": render_overview_page,
    "Kenya Accessibility Map": render_accessibility_map_page,
    "County Exploration": render_county_explorer_page,
    "MCLP Scenario Comparison": render_scenario_comparison_page,
    "Proposed Facility Map": render_facility_map_page,
    "Methodology & Data Sources": render_methodology_page,
}
routes[page]()
