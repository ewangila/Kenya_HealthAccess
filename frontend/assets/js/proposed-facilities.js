/**
 * Module 05 — Proposed Facility Locations Controller
 * - Registered at window.HealthAccessPages["proposed-facilities"] to match main.js navigation.
 * - Reuses window.HealthAccessAPI and window.HealthAccessUtils exclusively.
 * - Overlays verified Kenya national (ken_admin0.json) and 47 county (ken_admin1.json)
 *   boundary polygons underneath MCLP selected locations (/recommendations) and the
 *   120-cell candidate pool (/candidates) on an interactive Leaflet map.
 * - Validates the 120-cell candidate pool (/candidates) and selected site records
 *   (/recommendations?threshold_min=...&budget_p=...) without silently discarding invalid rows.
 */
(function () {
  "use strict";

  const CFG = window.HEALTHACCESS_CONFIG;
  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const EXPECTED_CANDIDATE_POOL_SIZE = 120;
  const COUNTIES_GEOJSON_URL = "../assets/data/ken_admin1.json";
  const COUNTRY_GEOJSON_URL = "../assets/data/ken_admin0.json";

  const state = {
    candidates: [],
    candidateValidation: { valid: true, warnings: [], rawCount: 0, invalidCount: 0 },
    selectedSites: [],
    selectedValidation: { valid: true, warnings: [], rawCount: 0, invalidCount: 0 },
    scenarios: [],
    metadata: null,
    countiesGeoJson: null,
    countryGeoJson: null,
    selectedThreshold: 30,
    selectedBudget: 25,
    countyFilter: "ALL",
    layerMode: "show_both",
    tableSearch: "",
    tableSort: "order_asc",
    highlightedCandidateId: null,
    map: null,
    boundaryLayer: null,
    nationalOutlineLayer: null,
    countyPolygonsByNorm: new Map(),
    candidateLayer: null,
    selectedLayer: null,
    selectedMarkersById: new Map(),
    countyChart: null,
    controlsBound: false,
  };

  function destroyCountyChart() {
    if (state.countyChart && typeof state.countyChart.destroy === "function") {
      state.countyChart.destroy();
      state.countyChart = null;
    }
  }

  function formatOptional(value, decimals = 2, suffix = "") {
    const num = Utils.toNumber(value);
    return num === null ? "N/A" : `${num.toFixed(decimals)}${suffix}`;
  }

  function isValidCoordinatePair(lat, lon) {
    if (lat === null || lon === null) return false;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
    return lon >= 33.0 && lon <= 42.5 && lat >= -5.2 && lat <= 5.8;
  }

  async function fetchGeoJsonSafe(url) {
    try {
      const response = await fetch(url, { cache: "force-cache" });
      if (!response.ok) return null;
      const geojson = await response.json();
      if (geojson && geojson.type === "FeatureCollection" && Array.isArray(geojson.features)) {
        return geojson;
      }
      return null;
    } catch (_err) {
      return null;
    }
  }

  function extractFeatureCountyMeta(feature) {
    const props = (feature && feature.properties) || {};
    const rawName =
      props.ADM1_EN ||
      props.adm1_name ||
      props.COUNTY ||
      props.County ||
      props.shapeName ||
      props.NAME_1 ||
      props.name ||
      "";
    const name = String(rawName).trim();
    return {
      name,
      normName: name ? Utils.normalizeCountyName(name) : "",
    };
  }

  function validateAndNormalizeCandidates(rawResponse, expectedPoolSize = EXPECTED_CANDIDATE_POOL_SIZE) {
    const rawList = Array.isArray(rawResponse?.candidates)
      ? rawResponse.candidates
      : Array.isArray(rawResponse)
        ? rawResponse
        : null;

    if (!rawList) {
      return {
        valid: false,
        fatal: true,
        reason: "The /candidates endpoint did not return a valid candidates array.",
        candidates: [],
        warnings: [],
        rawCount: 0,
        invalidCount: 0,
      };
    }

    const reportedTotal = Utils.toNumber(rawResponse?.total_candidates, rawList.length);
    const seenIds = new Set();
    const validRows = [];
    const warnings = [];
    let invalidCount = 0;
    let duplicateCount = 0;

    rawList.forEach((r) => {
      if (!r || typeof r !== "object") {
        invalidCount += 1;
        return;
      }

      const candidateId =
        r.candidate_id !== undefined && r.candidate_id !== null ? String(r.candidate_id).trim() : "";
      const county = r.county !== undefined && r.county !== null ? String(r.county).trim() : "";
      const lat = Utils.toNumber(r.latitude);
      const lon = Utils.toNumber(r.longitude);
      const pop = Utils.toNumber(r.population);
      const ttNet = Utils.toNumber(r.tt_network_min);

      if (
        !candidateId ||
        !county ||
        !isValidCoordinatePair(lat, lon) ||
        pop === null ||
        pop < 0 ||
        ttNet === null
      ) {
        invalidCount += 1;
        return;
      }

      if (seenIds.has(candidateId)) {
        duplicateCount += 1;
        return;
      }
      seenIds.add(candidateId);

      validRows.push({
        candidate_id: candidateId,
        county,
        normCounty: Utils.normalizeCountyName(county),
        latitude: lat,
        longitude: lon,
        population: pop,
        tt_network_min: ttNet,
        mean_straight_line_travel_time_min: Utils.toNumber(r.mean_straight_line_travel_time_min),
        offroad_min: Utils.toNumber(r.offroad_min),
        drive_min: Utils.toNumber(r.drive_min),
      });
    });

    if (validRows.length === 0) {
      return {
        valid: false,
        fatal: true,
        reason: `None of the ${rawList.length} records returned by /candidates passed coordinate and schema validation.`,
        candidates: [],
        warnings: [],
        rawCount: rawList.length,
        invalidCount,
      };
    }

    if (invalidCount > 0) {
      warnings.push(
        `${invalidCount} of ${rawList.length} candidate records had missing IDs, invalid coordinates, or missing required fields and could not be mapped.`
      );
    }
    if (duplicateCount > 0) {
      warnings.push(`${duplicateCount} duplicate candidate_id entries were detected in /candidates.`);
    }
    if (reportedTotal !== rawList.length) {
      warnings.push(
        `API total_candidates (${reportedTotal}) differs from returned array length (${rawList.length}).`
      );
    }
    if (validRows.length !== expectedPoolSize) {
      warnings.push(
        `Expected ${expectedPoolSize} valid candidate planning cells, but validated ${validRows.length} unique cells.`
      );
    }

    return {
      valid: warnings.length === 0,
      fatal: false,
      reason: "",
      candidates: validRows,
      warnings,
      rawCount: rawList.length,
      invalidCount,
    };
  }

  function validateAndNormalizeSelectedSites(rawList, expectedThreshold, expectedBudget) {
    if (!Array.isArray(rawList)) {
      return {
        valid: false,
        fatal: true,
        reason: "The /recommendations endpoint did not return an array of selected sites.",
        sites: [],
        warnings: [],
        rawCount: 0,
        invalidCount: 0,
      };
    }

    const seenIds = new Set();
    const validSites = [];
    const warnings = [];
    let invalidCount = 0;
    let duplicateCount = 0;
    let mismatchParamCount = 0;

    rawList.forEach((r) => {
      if (!r || typeof r !== "object") {
        invalidCount += 1;
        return;
      }

      const candidateId =
        r.candidate_id !== undefined && r.candidate_id !== null ? String(r.candidate_id).trim() : "";
      const county = r.county !== undefined && r.county !== null ? String(r.county).trim() : "";
      const lat = Utils.toNumber(r.latitude);
      const lon = Utils.toNumber(r.longitude);
      const budgetP = Utils.toNumber(r.budget_p);
      const thresholdMin = Utils.toNumber(r.threshold_min);
      const order = Utils.toNumber(r.selection_order);

      if (
        !candidateId ||
        !county ||
        !isValidCoordinatePair(lat, lon) ||
        budgetP === null ||
        thresholdMin === null
      ) {
        invalidCount += 1;
        return;
      }

      if (
        Number(thresholdMin) !== Number(expectedThreshold) ||
        Number(budgetP) !== Number(expectedBudget)
      ) {
        mismatchParamCount += 1;
      }

      if (seenIds.has(candidateId)) {
        duplicateCount += 1;
        return;
      }
      seenIds.add(candidateId);

      validSites.push({
        scenario_id: r.scenario_id ? String(r.scenario_id).trim() : "",
        budget_p: budgetP,
        threshold_min: thresholdMin,
        candidate_id: candidateId,
        selection_order: order,
        latitude: lat,
        longitude: lon,
        county,
        normCounty: Utils.normalizeCountyName(county),
        population: Utils.toNumber(r.population),
        tt_network_min: Utils.toNumber(r.tt_network_min),
        mean_straight_line_travel_time_min: Utils.toNumber(r.mean_straight_line_travel_time_min),
        offroad_min: Utils.toNumber(r.offroad_min),
        drive_min: Utils.toNumber(r.drive_min),
      });
    });

    if (invalidCount > 0) {
      warnings.push(
        `${invalidCount} of ${rawList.length} returned selected-site records contained missing IDs, invalid coordinates, or missing scenario parameters.`
      );
    }
    if (duplicateCount > 0) {
      warnings.push(`${duplicateCount} duplicate candidate_id entries were detected in /recommendations.`);
    }
    if (mismatchParamCount > 0) {
      warnings.push(
        `${mismatchParamCount} returned records did not match the requested threshold (${expectedThreshold} min) or budget (p = ${expectedBudget}).`
      );
    }
    if (validSites.length !== Number(expectedBudget)) {
      warnings.push(
        `Requested budget is p = ${expectedBudget} facilities, but ${validSites.length} valid unique locations were returned.`
      );
    }

    return {
      valid: warnings.length === 0,
      fatal: false,
      reason: "",
      sites: validSites,
      warnings,
      rawCount: rawList.length,
      invalidCount,
    };
  }

  function renderValidationWarning(containerId, title, warnings) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (!Array.isArray(warnings) || warnings.length === 0) {
      el.innerHTML = "";
      return;
    }

    el.innerHTML = `
      <div class="callout pf-validation-warning" role="alert">
        <strong>${Utils.escapeHtml(title)}:</strong>
        <ul style="margin:0.35rem 0 0;padding-left:1.25rem;">
          ${warnings.map((w) => `<li>${Utils.escapeHtml(w)}</li>`).join("")}
        </ul>
      </div>
    `;
  }

  function populateControlDropdowns() {
    const thresholdSelect = document.getElementById("pf-threshold-select");
    const budgetSelect = document.getElementById("pf-budget-select");
    const countySelect = document.getElementById("pf-county-filter");

    const thresholds =
      Array.isArray(state.metadata?.thresholds_minutes) && state.metadata.thresholds_minutes.length > 0
        ? state.metadata.thresholds_minutes
        : CFG.VALID_THRESHOLDS;

    const budgets =
      Array.isArray(state.metadata?.budgets) && state.metadata.budgets.length > 0
        ? state.metadata.budgets
        : CFG.VALID_BUDGETS;

    if (thresholdSelect) {
      thresholdSelect.innerHTML = thresholds
        .map((t) => `<option value="${t}">${t} Minutes</option>`)
        .join("");
      if (!thresholds.includes(state.selectedThreshold)) {
        state.selectedThreshold = thresholds[0];
      }
      thresholdSelect.value = String(state.selectedThreshold);
    }

    if (budgetSelect) {
      budgetSelect.innerHTML = budgets
        .map((b) => `<option value="${b}">${b} Proposed Sites (p = ${b})</option>`)
        .join("");
      if (!budgets.includes(state.selectedBudget)) {
        state.selectedBudget = budgets.includes(25) ? 25 : budgets[0];
      }
      budgetSelect.value = String(state.selectedBudget);
    }

    if (countySelect) {
      const candidateCounties = Array.from(
        new Set(state.candidates.map((c) => c.county))
      ).sort((a, b) => a.localeCompare(b));

      countySelect.innerHTML =
        `<option value="ALL">All Candidate Counties (${candidateCounties.length})</option>` +
        candidateCounties
          .map((c) => `<option value="${Utils.escapeHtml(c)}">${Utils.escapeHtml(c)}</option>`)
          .join("");
      countySelect.value = state.countyFilter;
    }
  }

  function getFilteredSelectedSites() {
    if (state.countyFilter === "ALL") return state.selectedSites;
    const normFilter = Utils.normalizeCountyName(state.countyFilter);
    return state.selectedSites.filter((s) => s.normCounty === normFilter);
  }

  function getFilteredCandidates() {
    if (state.countyFilter === "ALL") return state.candidates;
    const normFilter = Utils.normalizeCountyName(state.countyFilter);
    return state.candidates.filter((c) => c.normCounty === normFilter);
  }

  function findMatchingScenarioSummary() {
    return (
      state.scenarios.find(
        (s) =>
          Number(s.threshold_min) === Number(state.selectedThreshold) &&
          Number(s.budget_p) === Number(state.selectedBudget)
      ) || null
    );
  }

  function renderKpiCards() {
    const grid = document.getElementById("pf-kpi-grid");
    if (!grid) return;

    const visibleSelected = getFilteredSelectedSites();
    const visibleCandidates = getFilteredCandidates();
    const scenarioSummary = findMatchingScenarioSummary();

    const distinctCountiesSelected = new Set(visibleSelected.map((s) => s.normCounty)).size;
    const addPop = scenarioSummary ? Utils.toNumber(scenarioSummary.additional_pop_covered) : null;
    const liftPp = scenarioSummary ? Utils.toNumber(scenarioSummary.coverage_lift_pp) : null;
    const optPct = scenarioSummary ? Utils.toNumber(scenarioSummary.optimized_coverage_pct) : null;

    const countyScopeText =
      state.countyFilter === "ALL"
        ? `Across ${distinctCountiesSelected} counties nationally`
        : `Filtered to ${state.countyFilter} County (${state.selectedSites.length} total nationally)`;

    const cards = [
      {
        label: "1. Selected Proposed Locations",
        value: `${Utils.formatInteger(visibleSelected.length)} sites`,
        subtext: countyScopeText,
        variant: "kpi-teal",
      },
      {
        label: "2. Candidate Pool Considered",
        value: `${Utils.formatInteger(visibleCandidates.length)} cells`,
        subtext:
          state.countyFilter === "ALL"
            ? `Validated planning cells (>30m baseline network TT)`
            : `Candidate cells located in ${state.countyFilter}`,
        variant: "",
      },
      {
        label: "3. Selected Facility Budget",
        value: `p = ${state.selectedBudget}`,
        subtext: "Maximum new facilities allowed in scenario",
        variant: "",
      },
      {
        label: "4. Travel-Time Threshold",
        value: `${state.selectedThreshold} min`,
        subtext: "Euclidean catchment radius threshold (25 km/h)",
        variant: "",
      },
      {
        label: "5. Additional Population Covered",
        value: addPop !== null ? `+${Utils.formatInteger(addPop)}` : "Not available",
        subtext: "National hybrid-scenario gain vs. existing baseline",
        variant: "kpi-teal",
      },
      {
        label: "6. Modelled Coverage Improvement",
        value: liftPp !== null ? `+${liftPp.toFixed(2)} pp` : "Not available",
        subtext:
          optPct !== null
            ? `National scenario coverage: ${optPct.toFixed(2)}% (Euclidean model)`
            : "Absolute percentage-point lift",
        variant: "kpi-teal",
      },
    ];

    grid.innerHTML = cards
      .map(
        (c) => `
        <article class="kpi-card ${c.variant}">
          <div class="kpi-label">${Utils.escapeHtml(c.label)}</div>
          <div class="kpi-value">${Utils.escapeHtml(c.value)}</div>
          <div class="kpi-subtext">${Utils.escapeHtml(c.subtext)}</div>
        </article>
      `
      )
      .join("");
  }

  /**
   * Render or restyle HDX COD-AB County & National Boundaries underneath planning points.
   */
  function renderAdministrativeBoundaries() {
    if (!state.map) return;

    if (state.boundaryLayer) {
      state.map.removeLayer(state.boundaryLayer);
      state.boundaryLayer = null;
    }
    if (state.nationalOutlineLayer) {
      state.map.removeLayer(state.nationalOutlineLayer);
      state.nationalOutlineLayer = null;
    }
    state.countyPolygonsByNorm.clear();

    const activeFilterNorm =
      state.countyFilter !== "ALL" ? Utils.normalizeCountyName(state.countyFilter) : "";
    const countiesWithSelection = new Set(state.selectedSites.map((s) => s.normCounty));

    if (state.countiesGeoJson) {
      state.boundaryLayer = L.geoJSON(state.countiesGeoJson, {
        style: (feature) => {
          const { normName } = extractFeatureCountyMeta(feature);
          const isFilteredCounty = activeFilterNorm && normName === activeFilterNorm;
          const hasSelected = countiesWithSelection.has(normName);

          return {
            fillColor: isFilteredCounty
              ? "#0d9488"
              : hasSelected
                ? "#e0f2fe"
                : "#f8fafc",
            fillOpacity: isFilteredCounty ? 0.18 : hasSelected ? 0.35 : 0.25,
            color: isFilteredCounty ? "#0b2545" : "#475569",
            weight: isFilteredCounty ? 2.5 : 1.0,
            opacity: 0.85,
          };
        },
        onEachFeature: (feature, layer) => {
          const { name, normName } = extractFeatureCountyMeta(feature);
          if (!name) return;
          state.countyPolygonsByNorm.set(normName, layer);

          layer.bindTooltip(
            `<span style="font-family:sans-serif;font-size:11px;"><strong>${Utils.escapeHtml(name)} County</strong></span>`,
            { sticky: true, direction: "top", offset: [0, -4] }
          );
        },
      }).addTo(state.map);

      state.boundaryLayer.bringToBack();
    }

    const nationalGeo = state.countryGeoJson || state.countiesGeoJson;
    if (nationalGeo) {
      state.nationalOutlineLayer = L.geoJSON(nationalGeo, {
        style: {
          fill: false,
          color: "#0f172a",
          weight: 2.25,
          opacity: 0.9,
        },
        interactive: false,
      }).addTo(state.map);
    }
  }

  /**
   * Fit Leaflet map bounds cleanly to active county polygon or visible markers.
   */
  function fitMapToVisibleMarkers(visibleSelected, visibleCandidates) {
    if (!state.map || typeof L === "undefined") return;

    if (state.countyFilter !== "ALL") {
      const norm = Utils.normalizeCountyName(state.countyFilter);
      const polyLayer = state.countyPolygonsByNorm.get(norm);
      if (polyLayer && typeof polyLayer.getBounds === "function") {
        state.map.fitBounds(polyLayer.getBounds(), { padding: [36, 36], maxZoom: 9, animate: true });
        return;
      }
    }

    const coords = [];
    visibleSelected.forEach((s) => coords.push([s.latitude, s.longitude]));
    if (state.layerMode === "show_both") {
      visibleCandidates.forEach((c) => coords.push([c.latitude, c.longitude]));
    }

    if (coords.length === 0) {
      if (state.boundaryLayer && typeof state.boundaryLayer.getBounds === "function") {
        state.map.fitBounds(state.boundaryLayer.getBounds(), { padding: [16, 16], animate: true });
      } else {
        state.map.setView(CFG.MAP_DEFAULT_CENTER, CFG.MAP_DEFAULT_ZOOM, { animate: true });
      }
      return;
    }

    if (coords.length === 1) {
      state.map.setView(coords[0], 8, { animate: true });
      return;
    }

    const bounds = L.latLngBounds(coords);
    state.map.fitBounds(bounds, {
      padding: [36, 36],
      maxZoom: 9,
      animate: true,
    });
  }

  /**
   * D. Render Interactive Leaflet Map (Selected Sites vs. Unselected Candidate Pool)
   */
  function renderMap({ autoFit = false } = {}) {
    const mapContainer = document.getElementById("kenya-proposed-facilities-map");
    const wrapperEl = document.getElementById("pf-map-wrapper");
    const fallbackEl = document.getElementById("pf-map-fallback");
    const subtitleEl = document.getElementById("pf-map-subtitle");

    if (typeof L === "undefined") {
      if (wrapperEl) wrapperEl.hidden = true;
      if (fallbackEl) {
        Utils.renderErrorState(
          fallbackEl,
          "Interactive Map Library Unavailable",
          "Leaflet.js failed to load from the CDN. You can inspect all selected locations in the table below."
        );
      }
      return;
    }

    if (fallbackEl) fallbackEl.innerHTML = "";
    if (wrapperEl) wrapperEl.hidden = false;

    if (!state.map && mapContainer) {
      state.map = L.map(mapContainer, {
        center: CFG.MAP_DEFAULT_CENTER,
        zoom: CFG.MAP_DEFAULT_ZOOM,
        minZoom: 5,
        maxZoom: 13,
        scrollWheelZoom: true,
      });

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Boundaries: HDX COD-AB',
        maxZoom: 19,
      }).addTo(state.map);

      state.candidateLayer = L.layerGroup().addTo(state.map);
      state.selectedLayer = L.layerGroup().addTo(state.map);
    }

    renderAdministrativeBoundaries();

    state.candidateLayer.clearLayers();
    state.selectedLayer.clearLayers();
    state.selectedMarkersById.clear();

    const visibleSelected = getFilteredSelectedSites();
    const visibleCandidates = getFilteredCandidates();
    const selectedIdSet = new Set(visibleSelected.map((s) => s.candidate_id));

    let unselectedCount = 0;
    if (state.layerMode === "show_both") {
      visibleCandidates.forEach((cand) => {
        if (selectedIdSet.has(cand.candidate_id)) return;
        unselectedCount += 1;

        const marker = L.circleMarker([cand.latitude, cand.longitude], {
          radius: 5.5,
          fillColor: "#94a3b8",
          color: "#475569",
          weight: 1.25,
          opacity: 0.9,
          fillOpacity: 0.72,
        });

        marker.bindTooltip(
          `
          <div style="font-family:sans-serif;font-size:12px;line-height:1.45;">
            <strong>Unselected Candidate Cell: ${Utils.escapeHtml(cand.candidate_id)}</strong><br/>
            County: <strong>${Utils.escapeHtml(cand.county)}</strong><br/>
            Cell Centroid: ${cand.latitude.toFixed(2)}°, ${cand.longitude.toFixed(2)}°<br/>
            Cell Population: <strong>${Utils.formatInteger(cand.population)}</strong><br/>
            Baseline Network TT: <strong>${formatOptional(cand.tt_network_min, 1, " min")}</strong><br/>
            <em style="color:#475569;">Evaluated in 120-cell pool; not selected in this scenario</em>
          </div>
          `,
          { direction: "top", offset: [0, -4] }
        );

        marker.addTo(state.candidateLayer);
      });
    }

    visibleSelected.forEach((site) => {
      const isHighlighted = state.highlightedCandidateId === site.candidate_id;
      const marker = L.circleMarker([site.latitude, site.longitude], {
        radius: isHighlighted ? 11.5 : 8.5,
        fillColor: isHighlighted ? "#d97706" : "#0d9488",
        color: "#0b2545",
        weight: isHighlighted ? 3 : 2,
        opacity: 1,
        fillOpacity: 0.95,
      });

      marker.bindTooltip(
        `
        <div style="font-family:sans-serif;font-size:12px;line-height:1.45;">
          <strong>Selected Proposal #${site.selection_order ?? "—"}: ${Utils.escapeHtml(site.candidate_id)}</strong><br/>
          County: <strong>${Utils.escapeHtml(site.county)}</strong><br/>
          Cell Centroid: ${site.latitude.toFixed(2)}°, ${site.longitude.toFixed(2)}°<br/>
          Cell Population: <strong>${Utils.formatInteger(site.population)}</strong><br/>
          Baseline Network TT: <strong>${formatOptional(site.tt_network_min, 1, " min")}</strong><br/>
          <em style="color:#0f766e;">Modelled planning proposal (0.05° grid centroid)</em>
        </div>
        `,
        { direction: "top", offset: [0, -6] }
      );

      marker.on("click", () => {
        state.highlightedCandidateId = site.candidate_id;
        renderMap({ autoFit: false });
        renderSelectedSitesTable();
      });

      marker.addTo(state.selectedLayer);
      state.selectedMarkersById.set(site.candidate_id, marker);
    });

    if (subtitleEl) {
      const scopeLabel = state.countyFilter === "ALL" ? "across Kenya" : `in ${state.countyFilter} County`;
      subtitleEl.textContent =
        state.layerMode === "show_both"
          ? `Showing ${visibleSelected.length} selected proposals and ${unselectedCount} unselected candidate cells ${scopeLabel}`
          : `Showing ${visibleSelected.length} selected proposals ${scopeLabel} (unselected candidates hidden)`;
    }

    if (autoFit) {
      fitMapToVisibleMarkers(visibleSelected, visibleCandidates);
    }
  }

  function renderCountyAllocationChart() {
    const wrapperEl = document.getElementById("pf-county-chart-wrapper");
    const boxEl = document.getElementById("pf-county-chart-box");
    const canvas = document.getElementById("pf-county-bar-chart");
    const subtitleEl = document.getElementById("pf-county-chart-subtitle");
    const captionEl = document.getElementById("pf-county-chart-caption");
    if (!wrapperEl || !canvas) return;

    destroyCountyChart();

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        wrapperEl,
        "Chart Library Unavailable",
        "Chart.js could not be loaded from the CDN."
      );
      return;
    }

    const countsMap = new Map();
    state.selectedSites.forEach((site) => {
      const existing = countsMap.get(site.county) || { county: site.county, count: 0, pop: 0 };
      existing.count += 1;
      existing.pop += site.population || 0;
      countsMap.set(site.county, existing);
    });

    const rankedCounties = Array.from(countsMap.values()).sort(
      (a, b) => b.count - a.count || b.pop - a.pop
    );

    if (rankedCounties.length === 0) {
      Utils.renderEmptyState(
        wrapperEl,
        "No County Allocation Data",
        "No selected sites were returned for the active scenario."
      );
      return;
    }

    if (subtitleEl) {
      subtitleEl.textContent =
        state.countyFilter === "ALL"
          ? `National allocation: ${state.selectedSites.length} selected sites across ${rankedCounties.length} counties (T = ${state.selectedThreshold} min, p = ${state.selectedBudget})`
          : `National allocation across all ${rankedCounties.length} counties (${state.countyFilter} highlighted in amber; chart stays national for context)`;
    }

    if (captionEl) {
      const topCounty = rankedCounties[0];
      const filterHint =
        state.countyFilter === "ALL"
          ? "Click any bar to filter the map, KPIs, and table to that county."
          : `Currently filtering map, KPIs, and table to ${state.countyFilter}. Click the highlighted bar again to restore all counties.`;
      captionEl.textContent = `Highest national share: ${topCounty.county} (${topCounty.count} proposed site${topCounty.count === 1 ? "" : "s"}). ${filterHint}`;
    }

    if (boxEl) {
      boxEl.style.height = `${Math.max(320, rankedCounties.length * 26)}px`;
    }

    state.countyChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: rankedCounties.map((c) => c.county),
        datasets: [
          {
            label: "Selected Proposed Sites",
            data: rankedCounties.map((c) => c.count),
            backgroundColor: rankedCounties.map((c) =>
              state.countyFilter !== "ALL" &&
              Utils.normalizeCountyName(c.county) === Utils.normalizeCountyName(state.countyFilter)
                ? "#d97706"
                : "#0d9488"
            ),
            borderRadius: 3,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_event, elements) => {
          if (elements && elements.length > 0) {
            const clicked = rankedCounties[elements[0].index];
            if (!clicked) return;
            const isAlreadyFiltered =
              Utils.normalizeCountyName(state.countyFilter) ===
              Utils.normalizeCountyName(clicked.county);
            state.countyFilter = isAlreadyFiltered ? "ALL" : clicked.county;
            const countySelect = document.getElementById("pf-county-filter");
            if (countySelect) countySelect.value = state.countyFilter;
            refreshDerivedViews({ autoFitMap: true });
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const row = rankedCounties[ctx.dataIndex];
                return `Proposed Sites: ${row.count} (Combined cell pop: ${Utils.formatInteger(row.pop)})`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { precision: 0 },
            title: { display: true, text: "Number of Selected Proposed Sites" },
          },
          y: {
            ticks: { autoSkip: false, font: { size: 11 } },
            grid: { display: false },
          },
        },
      },
    });
  }

  function renderSelectedSitesTable() {
    const tbody = document.getElementById("pf-table-body");
    const subtitleEl = document.getElementById("pf-table-subtitle");
    if (!tbody) return;

    const baseList = getFilteredSelectedSites();
    const query = state.tableSearch.trim().toLowerCase();
    const filtered = baseList.filter(
      (s) =>
        s.candidate_id.toLowerCase().includes(query) ||
        s.county.toLowerCase().includes(query)
    );

    const sorters = {
      order_asc: (a, b) => (a.selection_order ?? 1e9) - (b.selection_order ?? 1e9),
      pop_desc: (a, b) => (b.population ?? -1) - (a.population ?? -1),
      tt_desc: (a, b) => (b.tt_network_min ?? -1) - (a.tt_network_min ?? -1),
      county_asc: (a, b) =>
        a.county.localeCompare(b.county) || (a.selection_order ?? 0) - (b.selection_order ?? 0),
    };

    filtered.sort(sorters[state.tableSort] || sorters.order_asc);

    if (subtitleEl) {
      const scopeDesc =
        state.countyFilter === "ALL"
          ? `${baseList.length} selected sites nationally`
          : `${baseList.length} selected sites in ${state.countyFilter} County`;
      subtitleEl.textContent = `Showing ${filtered.length} of ${scopeDesc} — click any row to focus that cell on the map`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align:center;padding:1.25rem;color:var(--text-muted);">
            No selected sites match the current county or search filter.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => {
        const isHighlighted = state.highlightedCandidateId === s.candidate_id;
        return `
          <tr
            class="${isHighlighted ? "ce-row-selected" : ""}"
            data-candidate-id="${Utils.escapeHtml(s.candidate_id)}"
            tabindex="0"
            role="button"
            aria-label="Focus ${Utils.escapeHtml(s.candidate_id)} in ${Utils.escapeHtml(s.county)} on map"
          >
            <td><strong>#${s.selection_order ?? "—"}</strong></td>
            <td><code>${Utils.escapeHtml(s.candidate_id)}</code></td>
            <td><strong>${Utils.escapeHtml(s.county)}</strong></td>
            <td>${s.latitude.toFixed(4)}°</td>
            <td>${s.longitude.toFixed(4)}°</td>
            <td>${s.population !== null ? Utils.formatInteger(s.population) : "N/A"}</td>
            <td>${formatOptional(s.tt_network_min, 2, " min")}</td>
            <td>${formatOptional(s.offroad_min, 2, " min")}</td>
            <td>${formatOptional(s.drive_min, 2, " min")}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderLimitationsSection() {
    const container = document.getElementById("pf-limitations-content");
    if (!container) return;

    const meta = state.metadata || {};
    const speedKmh = Utils.toNumber(meta.effective_access_speed_kmh, 25);
    const poolSize = Utils.toNumber(meta.candidate_pool_size, EXPECTED_CANDIDATE_POOL_SIZE);
    const planningGrid = meta.planning_grid || "0.05-degree bins grouped by county";
    const candidateGen =
      meta.candidate_generation ||
      `Top ${poolSize} population-weighted planning cells with mean network travel time greater than 30 minutes`;

    const limitationsItems =
      Array.isArray(meta.limitations) && meta.limitations.length > 0
        ? meta.limitations
        : [
            "Proposed facility coverage uses Euclidean distance, not a road-network travel-time calculation.",
            `${speedKmh} km/h is an assumed effective access speed.`,
            `The candidate pool is restricted to the top ${poolSize} populous planning cells with network travel time above 30 minutes.`,
            "0.05-degree bins represent different ground distances depending on latitude.",
            "The model does not assess land ownership, terrain, facility suitability, or operational feasibility.",
          ];

    container.innerHTML = `
      <div class="narrative-grid">
        <div class="narrative-block">
          <h4>1. Candidate Pool &amp; Selection Mechanics</h4>
          <p>
            Candidate locations are the centroids of <strong>${Utils.escapeHtml(planningGrid)}</strong>,
            restricted to: <em>${Utils.escapeHtml(candidateGen)}</em>.
          </p>
          <p>
            Baseline travel-time columns in the table (<code>tt_network_min</code>, <code>offroad_min</code>,
            and <code>drive_min</code>) describe each cell’s <strong>baseline accessibility</strong> to existing
            facilities—they are not road-network routing validations of the proposed sites. During MCLP
            optimization, candidate catchment reach is approximated via <strong>Euclidean distance</strong>
            using a radius of <code>(threshold_min / 60) × ${speedKmh} km/h</code>.
          </p>
        </div>

        <div class="narrative-block">
          <h4>2. Limitations Before Real-World Facility Siting</h4>
          <ul class="sc-limitations-list">
            ${limitationsItems.map((item) => `<li>${Utils.escapeHtml(item)}</li>`).join("")}
            <li>
              <strong>Service Readiness &amp; Staffing:</strong> Spatial optimization does not evaluate clinical
              staffing, medical equipment, referral capacity, or operating budgets.
            </li>
          </ul>
        </div>
      </div>
    `;
  }

  function refreshDerivedViews({ autoFitMap = false } = {}) {
    renderKpiCards();
    renderMap({ autoFit: autoFitMap });
    renderCountyAllocationChart();
    renderSelectedSitesTable();
  }

  async function loadScenarioRecommendations(bypassCache = false) {
    const scenarioStateEl = document.getElementById("pf-scenario-state");
    const scenarioBodyEl = document.getElementById("pf-scenario-body");
    const titleEl = document.getElementById("pf-active-scenario-title");
    const metaEl = document.getElementById("pf-active-scenario-meta");

    state.highlightedCandidateId = null;
    destroyCountyChart();

    if (titleEl) {
      titleEl.textContent = `MCLP Proposed Sites (p = ${state.selectedBudget}, T = ${state.selectedThreshold} min)`;
    }
    if (metaEl) {
      metaEl.textContent = `Querying /recommendations?threshold_min=${state.selectedThreshold}&budget_p=${state.selectedBudget}`;
    }

    if (scenarioBodyEl) scenarioBodyEl.hidden = true;
    Utils.renderLoadingState(
      scenarioStateEl,
      `Retrieving selected facility locations for threshold ${state.selectedThreshold} min and budget p = ${state.selectedBudget}...`
    );

    try {
      const recRes = await API.getRecommendations({
        thresholdMin: state.selectedThreshold,
        budgetP: state.selectedBudget,
        bypassCache,
      });

      const validation = validateAndNormalizeSelectedSites(
        recRes?.data,
        state.selectedThreshold,
        state.selectedBudget
      );
      if (validation.fatal) {
        throw new API.ApiServiceError(validation.reason, {
          errorType: "DATA_VALIDATION",
          endpoint: "/recommendations",
        });
      }

      state.selectedValidation = validation;
      state.selectedSites = validation.sites;

      renderValidationWarning(
        "pf-scenario-validation-banner",
        "Scenario Response Validation Notice",
        validation.warnings
      );

      if (validation.sites.length === 0) {
        if (scenarioBodyEl) scenarioBodyEl.hidden = true;
        Utils.renderEmptyState(
          scenarioStateEl,
          "No Proposed Facility Locations Returned",
          `The /recommendations endpoint returned zero valid locations for threshold_min = ${state.selectedThreshold} and budget_p = ${state.selectedBudget}.`
        );
        return;
      }

      const scenarioId =
        validation.sites[0].scenario_id || `MCLP_P${state.selectedBudget}_T${state.selectedThreshold}`;
      if (metaEl) {
        metaEl.textContent = `Scenario ID: ${scenarioId} · ${validation.sites.length} selected planning cells out of ${state.candidates.length} validated candidates`;
      }

      if (scenarioStateEl) scenarioStateEl.innerHTML = "";
      if (scenarioBodyEl) scenarioBodyEl.hidden = false;

      refreshDerivedViews({ autoFitMap: true });
      if (state.map) {
        state.map.invalidateSize();
        fitMapToVisibleMarkers(getFilteredSelectedSites(), getFilteredCandidates());
      }
    } catch (err) {
      if (scenarioBodyEl) scenarioBodyEl.hidden = true;
      Utils.renderErrorState(
        scenarioStateEl,
        "Unable to Load Proposed Facility Locations",
        err.message || "Failed to fetch selected sites from /recommendations.",
        () => loadScenarioRecommendations(true),
        err.errorType || "API_ERROR"
      );
    }
  }

  function bindControls() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("pf-threshold-select")?.addEventListener("change", (e) => {
      state.selectedThreshold = Number(e.target.value);
      loadScenarioRecommendations(false);
    });

    document.getElementById("pf-budget-select")?.addEventListener("change", (e) => {
      state.selectedBudget = Number(e.target.value);
      loadScenarioRecommendations(false);
    });

    document.getElementById("pf-county-filter")?.addEventListener("change", (e) => {
      state.countyFilter = e.target.value;
      state.highlightedCandidateId = null;
      refreshDerivedViews({ autoFitMap: true });
    });

    document.getElementById("pf-layer-toggle")?.addEventListener("change", (e) => {
      state.layerMode = e.target.value;
      renderMap({ autoFit: false });
    });

    document.getElementById("pf-reset-map-btn")?.addEventListener("click", () => {
      state.highlightedCandidateId = null;
      renderMap({ autoFit: false });
      renderSelectedSitesTable();
      if (state.map) {
        if (state.boundaryLayer && typeof state.boundaryLayer.getBounds === "function") {
          state.map.fitBounds(state.boundaryLayer.getBounds(), { padding: [16, 16], animate: true });
        } else {
          state.map.setView(CFG.MAP_DEFAULT_CENTER, CFG.MAP_DEFAULT_ZOOM, { animate: true });
        }
      }
    });

    document.getElementById("pf-table-search")?.addEventListener("input", (e) => {
      state.tableSearch = e.target.value;
      renderSelectedSitesTable();
    });

    document.getElementById("pf-table-sort")?.addEventListener("change", (e) => {
      state.tableSort = e.target.value;
      renderSelectedSitesTable();
    });

    const tbody = document.getElementById("pf-table-body");
    if (tbody) {
      tbody.addEventListener("click", (e) => {
        const row = e.target.closest("tr[data-candidate-id]");
        if (!row) return;
        const candId = row.dataset.candidateId;
        const site = state.selectedSites.find((s) => s.candidate_id === candId);
        if (!site) return;

        state.highlightedCandidateId = candId;
        renderMap({ autoFit: false });
        renderSelectedSitesTable();

        if (state.map) {
          state.map.setView([site.latitude, site.longitude], 9, { animate: true });
          const marker = state.selectedMarkersById.get(candId);
          if (marker) marker.openTooltip();
          document
            .getElementById("pf-map-wrapper")
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });

      tbody.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const row = e.target.closest("tr[data-candidate-id]");
          if (row) {
            e.preventDefault();
            row.click();
          }
        }
      });
    }
  }

  async function initProposedFacilitiesPage(bypassCache = false) {
    const globalStateEl = document.getElementById("pf-global-state");
    const dashboardEl = document.getElementById("pf-dashboard");
    const provEl = document.getElementById("pf-provenance");

    destroyCountyChart();
    if (dashboardEl) dashboardEl.hidden = true;
    Utils.renderLoadingState(
      globalStateEl,
      "Retrieving candidate pool (/candidates), scenario summaries (/scenarios), model metadata (/metadata), and Kenya boundaries..."
    );

    try {
      const [candidatesRes, scenariosRes, metadataRes, countiesGeo, countryGeo] = await Promise.all([
        API.getCandidates(null, { bypassCache }),
        API.getScenarios({ bypassCache }).catch(() => ({ data: [], meta: null })),
        API.getMetadata({ bypassCache }).catch(() => ({ data: null, meta: null })),
        fetchGeoJsonSafe(COUNTIES_GEOJSON_URL),
        fetchGeoJsonSafe(COUNTRY_GEOJSON_URL),
      ]);

      state.countiesGeoJson = countiesGeo;
      state.countryGeoJson = countryGeo;

      state.metadata = metadataRes?.data || null;
      const expectedPoolSize = Utils.toNumber(
        state.metadata?.candidate_pool_size,
        EXPECTED_CANDIDATE_POOL_SIZE
      );

      const candValidation = validateAndNormalizeCandidates(candidatesRes?.data, expectedPoolSize);
      if (candValidation.fatal) {
        throw new API.ApiServiceError(candValidation.reason, {
          errorType: "DATA_VALIDATION",
          endpoint: "/candidates",
        });
      }

      state.candidateValidation = candValidation;
      state.candidates = candValidation.candidates;
      state.scenarios = Array.isArray(scenariosRes?.data) ? scenariosRes.data : [];

      const poolEl = document.getElementById("pf-pool-size-label");
      const speedEl = document.getElementById("pf-speed-label");
      const gridEl = document.getElementById("pf-grid-label");
      if (poolEl) poolEl.textContent = String(expectedPoolSize);
      if (speedEl && state.metadata?.effective_access_speed_kmh) {
        speedEl.textContent = `${state.metadata.effective_access_speed_kmh} km/h`;
      }
      if (gridEl && state.metadata?.planning_grid) {
        gridEl.textContent = state.metadata.planning_grid;
      }

      renderValidationWarning(
        "pf-global-validation-banner",
        "Candidate Pool Validation Notice",
        candValidation.warnings
      );

      Utils.renderDataProvenanceBar(
        provEl,
        {
          source: candidatesRes.meta.source,
          retrievedAt: candidatesRes.meta.retrievedAt,
          endpoint: "/candidates, /recommendations & /scenarios",
        },
        () => initProposedFacilitiesPage(true)
      );

      if (globalStateEl) globalStateEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = false;

      populateControlDropdowns();
      renderLimitationsSection();
      await loadScenarioRecommendations(bypassCache);
    } catch (err) {
      if (provEl) provEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = true;
      Utils.renderErrorState(
        globalStateEl,
        "Unable to Load Proposed Facility Locations",
        err.message || "Failed to load candidate and recommendation datasets from the API.",
        () => initProposedFacilitiesPage(true),
        err.errorType || "API_ERROR"
      );
    }
  }

  window.HealthAccessPages = window.HealthAccessPages || {};
  window.HealthAccessPages["proposed-facilities"] = function startProposedFacilitiesPage() {
    bindControls();
    initProposedFacilitiesPage(false);
  };
})();
