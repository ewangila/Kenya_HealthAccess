import streamlit as st
from components.ui_helpers import render_page_header, render_api_error
from services.api_client import APIClientError, fetch_metadata

def render_methodology_page():
    render_page_header("Methodology, Limitations & Data Sources",
        "Study workflow, model assumptions, definitions and source attribution.",
        "Documentation & Governance")
    st.markdown("""
### 1. Analytical workflow
1. **Healthcare facilities:** OpenStreetMap facility records establish the baseline facility network.
2. **Road network:** OpenStreetMap road data support network-based travel-time modelling.
3. **Population demand:** Gridded population data are represented as spatial demand units.
4. **Accessibility:** Travel time is estimated between demand locations and mapped facilities.
5. **Baseline:** County indicators summarize population-weighted travel time and population shares within selected thresholds.
6. **Optimization:** The Maximum Covering Location Problem (MCLP) selects up to a fixed budget `p` of candidate sites to maximize population covered within a travel-time threshold.
7. **Scenario comparison:** Modelled coverage is compared with baseline coverage.

### 2. Key definitions
- **Baseline accessibility:** Access estimated using existing mapped facilities before adding proposed sites.
- **Candidate locations:** Demand/grid locations eligible for evaluation as potential facility sites.
- **Selected MCLP locations:** Candidate points selected by the optimization model for a scenario.
- **Road-network travel time:** Estimated travel duration using the modelled network and access-time assumptions.
- **Coverage gain:** Difference between optimized and baseline population coverage, expressed in percentage points.

### 3. Limitations and interpretation
- OpenStreetMap completeness varies; unmapped facilities or roads can affect results.
- Travel times depend on network quality, assumed speeds and access-time parameters; they are estimates, not live routing.
- Geographic coverage does not measure facility capacity, staffing, medicine availability, service quality or clinical outcomes.
- Candidate points are not verified land parcels. Site selection requires local feasibility, land ownership and planning checks.
- The public API exposes county aggregates, candidate points and selected MCLP points; it does not expose existing facility coordinates.
- Outputs are planning-support estimates, not final capital-allocation decisions.

### 4. Data sources
- **OpenStreetMap contributors:** healthcare facilities and road network; Open Database License (ODbL).
- **Population dataset:** identify the exact dataset, version and year used in the analytical workflow before publication.
- **County boundaries:** identify and cite the exact GeoJSON publisher, version and license used by the frontend.
""")
    try:
        with st.expander("Live scenario metadata", expanded=True):
            st.json(fetch_metadata())
    except APIClientError as exc:
        render_api_error(str(exc))
