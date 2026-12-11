import numpy as np
import pandas as pd
import streamlit as st
from scipy.spatial import cKDTree


def _to_km_coords(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    """Project lat/lon degrees to approximate planar km."""
    y = lat * 110.574
    x = lon * 111.320 * np.cos(np.radians(lat))
    return np.column_stack((y, x))


@st.cache_resource
def build_grid_index(grid_df: pd.DataFrame) -> cKDTree:
    """Build and cache a spatial KD-tree for nearest 1 km cell lookup."""
    coords_km = _to_km_coords(
        grid_df["latitude"].to_numpy(),
        grid_df["longitude"].to_numpy(),
    )
    return cKDTree(coords_km)


def lookup_nearest_cell(
    lat: float,
    lon: float,
    tree: cKDTree,
    grid_df: pd.DataFrame,
    max_dist_km: float = 2.0,
) -> pd.Series | None:
    """Return the nearest 1 km grid row, or None if outside Kenya."""
    query_km = _to_km_coords(np.array([lat]), np.array([lon]))
    dist_km, idx = tree.query(query_km, k=1)
    if dist_km[0] > max_dist_km:
        return None
    return grid_df.iloc[idx[0]]
