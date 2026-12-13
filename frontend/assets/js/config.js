/**
 * Central Public Configuration for Kenya HealthAccess Static Frontend.
 * Contains no secrets or private keys.
 */
(function () {
  "use strict";

  const DEFAULT_PROD_API_URL = "https://kenya-healthaccess-api-mb6i.onrender.com";

  function resolveApiBaseUrl() {
    if (
      typeof window.RUNTIME_API_BASE_URL === "string" &&
      window.RUNTIME_API_BASE_URL.trim() !== ""
    ) {
      return window.RUNTIME_API_BASE_URL.trim().replace(/\/+$/, "");
    }
    return DEFAULT_PROD_API_URL;
  }

  window.HEALTHACCESS_CONFIG = Object.freeze({
    APP_NAME: "Kenya HealthAccess",
    APP_SUBTITLE: "Spatial Accessibility & Facility Optimization Platform",
    API_BASE_URL: resolveApiBaseUrl(),
    API_TIMEOUT_MS: 30000,
    API_MAX_RETRIES: 2,
    CACHE_TTL_MS: 10 * 60 * 1000,
    KENYA_COUNTIES_GEOJSON_URL: null,
    EXPECTED_COUNTY_COUNT: 47,
    VALID_THRESHOLDS: [30, 45, 60],
    VALID_BUDGETS: [10, 25, 50, 100],
    MAP_DEFAULT_CENTER: [0.35, 37.85],
    MAP_DEFAULT_ZOOM: 6,
    MAP_BOUNDS: [[-4.7, 33.9], [5.1, 41.9]],
    MAP_TILE_URL: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    MAP_TILE_LABELS_URL: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    MAP_TILE_ATTRIBUTION: "© Esri, OpenStreetMap contributors",
  });
})();
