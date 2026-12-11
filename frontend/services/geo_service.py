"""Load county polygons and normalize county labels for joins."""
import json
import re
from pathlib import Path
from typing import Any
import requests
import streamlit as st
from config.settings import KENYA_COUNTIES_GEOJSON_URL

LOCAL_GEOJSON = Path(__file__).resolve().parents[1] / "data" / "kenya_counties.geojson"

def normalize_county_name(name: Any) -> str:
    if name is None:
        return ""
    value = str(name).strip().lower()
    value = re.sub(r"\bcounty\b", "", value)
    value = value.replace("'", "").replace("-", " ").replace("_", " ")
    value = re.sub(r"\s+", " ", value).strip()
    aliases = {
        "nairobi city": "nairobi",
        "muranga": "muranga",
        "elgeyo marakwet": "elgeyo marakwet",
        "tharaka nithi": "tharaka nithi",
    }
    return aliases.get(value, value)

def feature_county_name(properties: dict) -> str:
    for key in ("COUNTY_NAM", "COUNTY", "COUNTY_NAME", "Name",
                "NAME_1", "name", "county", "ADM1_EN"):
        if properties.get(key):
            return str(properties[key]).strip()
    return "Unknown"

@st.cache_data(ttl=86400, show_spinner=False)
def load_counties_geojson():
    """Returns (GeoJSON, error). Does not silently fabricate missing boundaries."""
    try:
        if LOCAL_GEOJSON.exists():
            payload = json.loads(LOCAL_GEOJSON.read_text(encoding="utf-8"))
        else:
            response = requests.get(KENYA_COUNTIES_GEOJSON_URL, timeout=20)
            response.raise_for_status()
            payload = response.json()
        if not isinstance(payload, dict) or not payload.get("features"):
            return None, "Boundary source returned no GeoJSON features."
        return payload, None
    except Exception as exc:
        return None, f"Could not load county boundary GeoJSON: {exc}"
