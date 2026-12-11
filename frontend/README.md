# Kenya HealthAccess Frontend

Independent Streamlit frontend that consumes the deployed FastAPI service.

## Local setup

```bash
python -m venv .venv
# Windows PowerShell:
.venv\\Scripts\\Activate.ps1
# Git Bash:
source .venv/Scripts/activate
pip install -r requirements.txt
streamlit run app.py
```

The default API URL is the deployed backend. To override it, set `API_BASE_URL`.

## Optional county boundaries

If the remote GeoJSON source is unavailable or its schema does not match, obtain a
verified Kenya 47-county GeoJSON dataset, check its source/license and place it at:

`data/kenya_counties.geojson`

The map reports the number of matched county records. Do not publish a map as complete
unless all expected counties match correctly.

## Render

Deploy as a separate Render Web Service with this folder as the Root Directory:
- Build: `pip install -r requirements.txt`
- Start: `streamlit run app.py --server.port $PORT --server.address 0.0.0.0 --server.headless true`
- Environment: `API_BASE_URL=https://kenya-healthaccess-api-mb6i.onrender.com`

## Important validation before deployment

1. Check `/health`, `/overview`, `/counties`, `/scenarios`, `/scenario-comparison`,
   `/recommendations`, `/candidates`, and `/metadata` on the API.
2. Confirm the GeoJSON source is valid, licensed for reuse and contains Kenya's 47 counties.
3. Verify county-name matches, map coordinates, scenario filters and KPI values against API responses.
4. Confirm methodology source/year details against the actual project datasets.
5. Existing healthcare facility coordinates are not supplied by the current public API;
   candidate and selected points must not be labelled as existing facilities.
