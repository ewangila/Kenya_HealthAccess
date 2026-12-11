import html
import folium
import pandas as pd
import streamlit as st
from folium.plugins import MarkerCluster
from streamlit_folium import st_folium
from components.ui_helpers import render_page_header, render_kpi_card, render_api_error
from config.settings import VALID_BUDGETS, VALID_THRESHOLDS
from services.api_client import APIClientError, fetch_counties, fetch_candidates, fetch_recommendations
from services.geo_service import load_counties_geojson

def render_facility_map_page():
    render_page_header("Proposed Healthcare Facility Location Map",
        "Explore candidate demand locations and sites selected by the MCLP model.",
        "Spatial Optimization Outputs")
    st.warning("Selected and candidate points are modelled planning locations—not existing facilities. "
               "The public API does not expose existing OSM facility coordinates.")
    try:
        counties = sorted({r["county"] for r in fetch_counties() if r.get("county")})
    except APIClientError as exc: render_api_error(str(exc)); return
    a,b,c = st.columns(3)
    with a: threshold = st.selectbox("Travel-time threshold", VALID_THRESHOLDS)
    with b: budget = st.selectbox("Facility budget (p)", VALID_BUDGETS, index=1)
    with c: county = st.selectbox("County filter", ["All Counties"]+counties)
    show_candidates = st.checkbox("Show candidate pool", True)
    try:
        recs = fetch_recommendations(threshold,budget)
        candidates = fetch_candidates(None if county=="All Counties" else county).get("candidates",[])
    except APIClientError as exc: render_api_error(str(exc)); return
    rec_df = pd.DataFrame(recs); cand_df = pd.DataFrame(candidates)
    if county != "All Counties" and not rec_df.empty:
        rec_df = rec_df[rec_df["county"].astype(str).str.casefold()==county.casefold()]
    cols=st.columns(3)
    with cols[0]: render_kpi_card("Selected sites",len(rec_df),f"{threshold} min, p={budget}","teal")
    with cols[1]: render_kpi_card("Candidate records",len(cand_df),"Candidate pool returned by API","primary")
    with cols[2]: render_kpi_card("Counties with selected sites",
        rec_df["county"].nunique() if not rec_df.empty and "county" in rec_df else 0,
        "Counties represented in selected records","amber")
    center=[0.35,37.85]
    if not rec_df.empty:
        lat=pd.to_numeric(rec_df["latitude"],errors="coerce").dropna()
        lon=pd.to_numeric(rec_df["longitude"],errors="coerce").dropna()
        if len(lat) and len(lon): center=[lat.mean(),lon.mean()]
    m=folium.Map(location=center,zoom_start=6,tiles="CartoDB positron")
    geo,_=load_counties_geojson()
    if geo:
        folium.GeoJson(geo,name="County boundaries",
            style_function=lambda _:{"fillOpacity":0,"color":"#94A3B8","weight":.8}).add_to(m)
    if show_candidates and not cand_df.empty:
        cluster=MarkerCluster(name="Candidate locations").add_to(m)
        for _,r in cand_df.iterrows():
            lat=pd.to_numeric(r.get("latitude"),errors="coerce"); lon=pd.to_numeric(r.get("longitude"),errors="coerce")
            if pd.isna(lat) or pd.isna(lon): continue
            popup=(f"<b>Candidate location</b><br>County: {html.escape(str(r.get('county','N/A')))}"
                   f"<br>Candidate ID: {html.escape(str(r.get('candidate_id','N/A')))}"
                   f"<br>Population: {r.get('population','N/A')}")
            folium.CircleMarker([float(lat),float(lon)],radius=4,color="#64748B",
                fill=True,fill_opacity=.65,popup=folium.Popup(popup)).add_to(cluster)
    selected=folium.FeatureGroup(name="Selected MCLP locations").add_to(m)
    for i,r in rec_df.iterrows():
        lat=pd.to_numeric(r.get("latitude"),errors="coerce"); lon=pd.to_numeric(r.get("longitude"),errors="coerce")
        if pd.isna(lat) or pd.isna(lon): continue
        folium.Marker([float(lat),float(lon)],
            tooltip=f"Selected modelled site — {r.get('county','')}",
            popup=f"Selected MCLP planning location<br>County: {html.escape(str(r.get('county','N/A')))}",
            icon=folium.Icon(color="cadetblue",icon="plus-sign")).add_to(selected)
    folium.LayerControl().add_to(m)
    st_folium(m,use_container_width=True,height=580)
    st.subheader("Selected MCLP site records")
    st.dataframe(rec_df,use_container_width=True,hide_index=True)
