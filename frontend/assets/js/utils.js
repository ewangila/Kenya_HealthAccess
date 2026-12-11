/**
 * Shared utility functions for formatting, county normalization,
 * GeoJSON integrity validation, and UI state rendering.
 */
(function () {
  "use strict";

  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toNumber(value, fallback = null) {
    if (value === null || value === undefined || value === "") return fallback;
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
  }

  function formatInteger(value) {
    const num = toNumber(value);
    return num === null ? "N/A" : Math.round(num).toLocaleString("en-US");
  }

  function formatDecimal(value, decimals = 1, suffix = "") {
    const num = toNumber(value);
    return num === null ? "N/A" : `${num.toFixed(decimals)}${suffix}`;
  }

  function formatPercent(value, decimals = 1) {
    return formatDecimal(value, decimals, "%");
  }

  function formatMinutes(value, decimals = 1) {
    return formatDecimal(value, decimals, " min");
  }

  function formatSignedDelta(value, decimals = 1, suffix = "") {
    const num = toNumber(value);
    if (num === null) return "N/A";
    return `${num > 0 ? "+" : ""}${num.toFixed(decimals)}${suffix}`;
  }

  function formatTimestamp(isoString) {
    if (!isoString) return "Unknown time";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return String(isoString);
    return date.toLocaleString("en-KE", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function normalizeCountyName(rawName) {
    if (!rawName) return "";
    const cleaned = String(rawName)
      .trim()
      .toLowerCase()
      .replace(/\bcounty\b/g, "")
      .replace(/['’]/g, "")
      .replace(/[-_]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const aliases = {
      "keiyo marakwet": "elgeyo marakwet",
      "elgeyo marakwet": "elgeyo marakwet",
      "tharaka nithi": "tharaka nithi",
      muranga: "muranga",
      "taita taveta": "taita taveta",
      "trans nzoia": "trans nzoia",
      "uasin gishu": "uasin gishu",
      "west pokot": "west pokot",
      "homa bay": "homa bay",
      "nairobi city": "nairobi",
    };
    return aliases[cleaned] || cleaned;
  }

  function extractCountyProperty(props) {
    const keys = [
      "COUNTY_NAM", "COUNTY", "COUNTY_NAME", "Name", "NAME_1",
      "name", "county", "ADM1_EN",
    ];
    for (const key of keys) {
      if (props[key]) return String(props[key]).trim();
    }
    return "";
  }

  function extractFirstCoordinate(geometry) {
    if (!geometry || !geometry.coordinates) return null;
    let current = geometry.coordinates;
    while (Array.isArray(current) && Array.isArray(current[0])) {
      current = current[0];
    }
    return Array.isArray(current) && current.length >= 2 ? current : null;
  }

  /**
   * Basic integrity checks only. Coordinate bounds do not independently
   * prove that a dataset uses EPSG:4326; verify its source metadata too.
   */
  function validateKenyaCountiesGeoJson(geojson, apiCountyNames = []) {
    if (
      !geojson ||
      geojson.type !== "FeatureCollection" ||
      !Array.isArray(geojson.features)
    ) {
      return { valid: false, reason: "GeoJSON must be a valid FeatureCollection." };
    }

    if (geojson.features.length !== 47) {
      return {
        valid: false,
        reason: `Expected 47 county features, but found ${geojson.features.length}.`,
      };
    }

    const allCoordinates = [];
    function visitCoordinates(value) {
      if (
        Array.isArray(value) &&
        value.length >= 2 &&
        typeof value[0] === "number" &&
        typeof value[1] === "number"
      ) {
        allCoordinates.push(value);
        return;
      }
      if (Array.isArray(value)) value.forEach(visitCoordinates);
    }

    for (const feature of geojson.features) {
      if (!feature || !feature.geometry) {
        return { valid: false, reason: "A county feature has no geometry." };
      }
      visitCoordinates(feature.geometry.coordinates);
    }

    if (!allCoordinates.length) {
      return { valid: false, reason: "GeoJSON contains no coordinate pairs." };
    }

    const outsideKenya = allCoordinates.some(([lon, lat]) =>
      lon < 33.0 || lon > 42.5 || lat < -5.2 || lat > 5.8
    );
    if (outsideKenya) {
      return {
        valid: false,
        reason: "One or more coordinates fall outside the expected Kenya bounds.",
      };
    }

    const featureNames = geojson.features.map((feature) =>
      normalizeCountyName(extractCountyProperty(feature.properties || {}))
    );
    if (featureNames.some((name) => !name)) {
      return { valid: false, reason: "At least one feature has no recognized county-name property." };
    }
    if (new Set(featureNames).size !== 47) {
      return { valid: false, reason: "County feature names are not unique after normalization." };
    }

    if (Array.isArray(apiCountyNames) && apiCountyNames.length > 0) {
      const apiNames = apiCountyNames.map(normalizeCountyName);
      const featureSet = new Set(featureNames);
      const missingInGeo = apiNames.filter((name) => !featureSet.has(name));
      const apiSet = new Set(apiNames);
      const extraInGeo = featureNames.filter((name) => !apiSet.has(name));

      if (apiNames.length !== 47 || apiSet.size !== 47 || missingInGeo.length || extraInGeo.length) {
        return {
          valid: false,
          reason: `County mismatch. Missing from GeoJSON: ${missingInGeo.join(", ") || "none"}. Extra in GeoJSON: ${extraInGeo.join(", ") || "none"}.`,
        };
      }
    }

    return {
      valid: true,
      reason: "47 unique county features passed coordinate and name-alignment checks. Confirm CRS and licence from source metadata.",
    };
  }

  function renderDataProvenanceBar(container, meta, onRefresh) {
    if (!container || !meta) return;
    const isCached = meta.source === "cache";
    const badgeClass = isCached ? "provenance-badge cached" : "provenance-badge live";
    const badgeLabel = isCached ? "Cached Response" : "Live API Response";
    const btnId = `refresh-provenance-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    container.innerHTML = `
      <div class="provenance-bar" role="status">
        <div class="provenance-info">
          <span class="${badgeClass}">${badgeLabel}</span>
          <span>Retrieved: <strong>${escapeHtml(formatTimestamp(meta.retrievedAt))}</strong></span>
          <span class="provenance-endpoint">Endpoint: <code>${escapeHtml(meta.endpoint || "API")}</code></span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="${btnId}">
          Fetch Fresh Data
        </button>
      </div>
    `;

    if (typeof onRefresh === "function") {
      document.getElementById(btnId)?.addEventListener("click", onRefresh);
    }
  }

  function renderLoadingState(container, message = "Loading healthcare accessibility data...") {
    if (!container) return;
    container.innerHTML = `
      <div class="state-box state-loading" role="status" aria-live="polite">
        <div class="spinner" aria-hidden="true"></div>
        <div>
          <strong>Retrieving Data from Backend API</strong>
          <p>${escapeHtml(message)}</p>
        </div>
      </div>
    `;
  }

  function renderErrorState(container, title, message, onRetry = null, errorType = "") {
    if (!container) return;
    const retryId = `retry-btn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const typeTag = errorType
      ? `<span class="error-type-tag">${escapeHtml(errorType)}</span>`
      : "";
    container.innerHTML = `
      <div class="state-box state-error" role="alert">
        <div class="state-icon" aria-hidden="true">!</div>
        <div class="state-content">
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <strong>${escapeHtml(title)}</strong>
            ${typeTag}
          </div>
          <p>${escapeHtml(message)}</p>
          ${onRetry ? `<button type="button" class="btn btn-secondary btn-sm" id="${retryId}">Retry Live Request</button>` : ""}
        </div>
      </div>
    `;
    if (onRetry) document.getElementById(retryId)?.addEventListener("click", onRetry);
  }

  function renderEmptyState(container, title, message) {
    if (!container) return;
    container.innerHTML = `
      <div class="state-box state-empty" role="status">
        <div>
          <strong>${escapeHtml(title)}</strong>
          <p>${escapeHtml(message)}</p>
        </div>
      </div>
    `;
  }

  window.HealthAccessUtils = Object.freeze({
    escapeHtml,
    toNumber,
    formatInteger,
    formatDecimal,
    formatPercent,
    formatMinutes,
    formatSignedDelta,
    formatTimestamp,
    normalizeCountyName,
    validateKenyaCountiesGeoJson,
    extractCountyProperty,
    renderDataProvenanceBar,
    renderLoadingState,
    renderErrorState,
    renderEmptyState,
  });
})();
