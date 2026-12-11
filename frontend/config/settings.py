"""Central configuration for the independent frontend."""
import os

API_BASE_URL = os.getenv(
    "API_BASE_URL",
    "https://kenya-healthaccess-api-mb6i.onrender.com",
).rstrip("/")
API_TIMEOUT_SECONDS = int(os.getenv("API_TIMEOUT_SECONDS", "25"))
KENYA_COUNTIES_GEOJSON_URL = os.getenv(
    "KENYA_COUNTIES_GEOJSON_URL",
    "https://raw.githubusercontent.com/mikelmaron/kenya-election-data/master/data/counties.geojson",
)
VALID_THRESHOLDS = [30, 45, 60]
VALID_BUDGETS = [10, 25, 50, 100]
THEME = {
    "primary": "#0F4C81", "secondary": "#0D9488",
    "accent": "#D97706", "danger": "#DC2626",
    "bg_main": "#F8FAFC", "text_primary": "#0F172A",
    "text_muted": "#475569", "border": "#E2E8F0",
}
