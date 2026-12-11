"""Small cached client for the deployed FastAPI backend."""
from typing import Any, Dict, List, Optional
import requests
import streamlit as st
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from config.settings import API_BASE_URL, API_TIMEOUT_SECONDS

class APIClientError(RuntimeError):
    pass

def _session():
    session = requests.Session()
    retry = Retry(total=2, backoff_factor=0.5,
                  status_forcelist=(502, 503, 504),
                  allowed_methods=frozenset(["GET"]))
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session

def _get(endpoint: str, params: Optional[dict] = None) -> Any:
    try:
        response = _session().get(
            f"{API_BASE_URL}{endpoint}", params=params,
            timeout=API_TIMEOUT_SECONDS
        )
        if not response.ok:
            try:
                detail = response.json().get("detail", response.text)
            except ValueError:
                detail = response.text
            raise APIClientError(f"{endpoint}: HTTP {response.status_code} — {detail}")
        return response.json()
    except requests.Timeout as exc:
        raise APIClientError(
            f"Request to {endpoint} timed out. The API may be waking from sleep; retry."
        ) from exc
    except requests.ConnectionError as exc:
        raise APIClientError(f"Cannot connect to API at {API_BASE_URL}.") from exc

@st.cache_data(ttl=300, show_spinner=False)
def fetch_health():
    try:
        data = _get("/health")
        return True, data.get("message", "API operational")
    except APIClientError as exc:
        return False, str(exc)

@st.cache_data(ttl=600, show_spinner=False)
def fetch_overview() -> Dict[str, Any]:
    return _get("/overview")

@st.cache_data(ttl=600, show_spinner=False)
def fetch_counties() -> List[Dict[str, Any]]:
    return _get("/counties")

@st.cache_data(ttl=600, show_spinner=False)
def fetch_county_detail(county: str) -> Dict[str, Any]:
    return _get(f"/accessibility/{requests.utils.quote(county.strip(), safe='')}")

@st.cache_data(ttl=600, show_spinner=False)
def fetch_scenarios():
    return _get("/scenarios")

@st.cache_data(ttl=600, show_spinner=False)
def fetch_scenario_comparison(threshold_min: int):
    return _get("/scenario-comparison", {"threshold_min": int(threshold_min)})

@st.cache_data(ttl=600, show_spinner=False)
def fetch_recommendations(threshold_min: int, budget_p: int):
    return _get("/recommendations", {"threshold_min": int(threshold_min), "budget_p": int(budget_p)})

@st.cache_data(ttl=600, show_spinner=False)
def fetch_candidates(county: Optional[str] = None):
    params = {"county": county} if county and county != "All Counties" else None
    return _get("/candidates", params)

@st.cache_data(ttl=600, show_spinner=False)
def fetch_metadata():
    return _get("/metadata")
