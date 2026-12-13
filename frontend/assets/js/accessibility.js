/**
 * Module 02 — Healthcare Accessibility Map Controller
 * - Renders verified Kenya national (ken_admin0.json) and 47 county (ken_admin1.json)
 *   boundary polygons (GeoJSON choropleth) with automatic fallback to HDX COD-AB
 *   county centroids if GeoJSON is unavailable.
 * - Integrates live /overview, /counties, /accessibility/{county}, and /metadata endpoints
 *   via window.HealthAccessAPI.
 * - Renders interactive Leaflet choropleth map, indicator-driven KPI summary,
 *   sortable/filterable Chart.js comparison chart, individual county detail inspector,
 *   and methodological guidance.
 */
(function () {
  "use strict";

  const CFG = window.HEALTHACCESS_CONFIG;
  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const COUNTIES_GEOJSON_URL = "../assets/data/ken_admin1.json";
  const COUNTRY_GEOJSON_URL = "../assets/data/ken_admin0.json";

  /**
   * Verified county administrative centroids from HDX COD-AB workbook
   * (outputs/api_files/ken_admin_boundaries.xlsx, sheet "ken_admin1", 47 counties).
   * Used for county metadata, map panning, and fallback point markers if GeoJSON is unavailable.
   */
  const VERIFIED_COUNTY_CENTROIDS = Object.freeze([
    { county: "Baringo", pcode: "KE030", area_sqkm: 10889.24, lat: 0.726352, lon: 36.018591 },
    { county: "Bomet", pcode: "KE036", area_sqkm: 2438.22, lat: -0.716095, lon: 35.238459 },
    { county: "Bungoma", pcode: "KE039", area_sqkm: 3016.17, lat: 0.785694, lon: 34.718757 },
    { county: "Busia", pcode: "KE040", area_sqkm: 1811.57, lat: 0.375707, lon: 34.265111 },
    { county: "Elgeyo-Marakwet", pcode: "KE028", area_sqkm: 3008.39, lat: 0.745102, lon: 35.560856 },
    { county: "Embu", pcode: "KE014", area_sqkm: 2823.71, lat: -0.53283, lon: 37.664629 },
    { county: "Garissa", pcode: "KE007", area_sqkm: 43596.13, lat: -0.52049, lon: 40.35559 },
    { county: "Homa Bay", pcode: "KE043", area_sqkm: 4731.93, lat: -0.562403, lon: 34.314532 },
    { county: "Isiolo", pcode: "KE011", area_sqkm: 25399.33, lat: 1.006385, lon: 38.747651 },
    { county: "Kajiado", pcode: "KE034", area_sqkm: 21884.84, lat: -2.112369, lon: 36.777606 },
    { county: "Kakamega", pcode: "KE037", area_sqkm: 3008.02, lat: 0.49719, lon: 34.800929 },
    { county: "Kericho", pcode: "KE035", area_sqkm: 2513.21, lat: -0.316683, lon: 35.225997 },
    { county: "Kiambu", pcode: "KE022", area_sqkm: 2542.97, lat: -1.034385, lon: 36.843216 },
    { county: "Kilifi", pcode: "KE003", area_sqkm: 12599.28, lat: -3.152441, lon: 39.672708 },
    { county: "Kirinyaga", pcode: "KE020", area_sqkm: 1475.28, lat: -0.46735, lon: 37.301902 },
    { county: "Kisii", pcode: "KE045", area_sqkm: 1313.73, lat: -0.736677, lon: 34.75351 },
    { county: "Kisumu", pcode: "KE042", area_sqkm: 2665.04, lat: -0.19438, lon: 34.777329 },
    { county: "Kitui", pcode: "KE015", area_sqkm: 30456.88, lat: -1.56049, lon: 38.37181 },
    { county: "Kwale", pcode: "KE002", area_sqkm: 8266.03, lat: -4.120591, lon: 39.066136 },
    { county: "Laikipia", pcode: "KE031", area_sqkm: 9536.92, lat: 0.289134, lon: 36.825248 },
    { county: "Lamu", pcode: "KE005", area_sqkm: 6047.02, lat: -2.063679, lon: 40.54583 },
    { county: "Machakos", pcode: "KE016", area_sqkm: 6044.26, lat: -1.276237, lon: 37.394595 },
    { county: "Makueni", pcode: "KE017", area_sqkm: 8174.85, lat: -2.253637, lon: 37.876663 },
    { county: "Mandera", pcode: "KE009", area_sqkm: 25979.27, lat: 3.230964, lon: 40.711346 },
    { county: "Marsabit", pcode: "KE010", area_sqkm: 76027.84, lat: 2.86048, lon: 37.714884 },
    { county: "Meru", pcode: "KE012", area_sqkm: 6992.54, lat: 0.229055, lon: 37.776111 },
    { county: "Migori", pcode: "KE044", area_sqkm: 3144.3, lat: -1.018704, lon: 34.309173 },
    { county: "Mombasa", pcode: "KE001", area_sqkm: 233.61, lat: -3.990448, lon: 39.70113 },
    { county: "Murang'a", pcode: "KE021", area_sqkm: 2525.49, lat: -0.828519, lon: 37.004173 },
    { county: "Nairobi", pcode: "KE047", area_sqkm: 707.54, lat: -1.300489, lon: 36.827926 },
    { county: "Nakuru", pcode: "KE032", area_sqkm: 7487.07, lat: -0.458448, lon: 36.100384 },
    { county: "Nandi", pcode: "KE029", area_sqkm: 2835.79, lat: 0.227352, lon: 35.123876 },
    { county: "Narok", pcode: "KE033", area_sqkm: 17912.18, lat: -1.279878, lon: 35.476358 },
    { county: "Nyamira", pcode: "KE046", area_sqkm: 897.15, lat: -0.649378, lon: 34.933398 },
    { county: "Nyandarua", pcode: "KE018", area_sqkm: 3266.73, lat: -0.389093, lon: 36.497431 },
    { county: "Nyeri", pcode: "KE019", area_sqkm: 3334.57, lat: -0.314375, lon: 36.930473 },
    { county: "Samburu", pcode: "KE025", area_sqkm: 21015.67, lat: 1.541373, lon: 36.94154 },
    { county: "Siaya", pcode: "KE041", area_sqkm: 3520.43, lat: -0.057674, lon: 34.199887 },
    { county: "Taita Taveta", pcode: "KE006", area_sqkm: 17131.06, lat: -3.405203, lon: 38.37176 },
    { county: "Tana River", pcode: "KE004", area_sqkm: 39192.09, lat: -1.534918, lon: 39.550288 },
    { county: "Tharaka-Nithi", pcode: "KE013", area_sqkm: 2580.98, lat: -0.191445, lon: 37.960417 },
    { county: "Trans Nzoia", pcode: "KE026", area_sqkm: 2484.7, lat: 1.045915, lon: 34.980778 },
    { county: "Turkana", pcode: "KE023", area_sqkm: 70131.76, lat: 3.162488, lon: 35.313492 },
    { county: "Uasin Gishu", pcode: "KE027", area_sqkm: 3396.84, lat: 0.478188, lon: 35.303799 },
    { county: "Vihiga", pcode: "KE038", area_sqkm: 560.47, lat: 0.084857, lon: 34.707784 },
    { county: "Wajir", pcode: "KE008", area_sqkm: 56668.59, lat: 1.939715, lon: 40.024507 },
    { county: "West Pokot", pcode: "KE024", area_sqkm: 9305.51, lat: 1.893374, lon: 35.212768 },
  ]);

  const METRIC_DEFINITIONS = Object.freeze({
    pop_weighted_tt_any_min: {
      key: "pop_weighted_tt_any_min",
      label: "Population-Weighted Travel Time",
      shortLabel: "Weighted Travel Time (min)",
      unit: " min",
      decimals: 2,
      higherMeansWorse: true,
      description: "Average road-network travel time (minutes) weighted by gridded population.",
      classify(value) {
        if (value === null) return { color: "#64748b", tier: "No Data" };
        if (value >= 30) return { color: "#dc2626", tier: "High Travel Burden (≥30 min)" };
        if (value >= 15) return { color: "#d97706", tier: "Moderate Travel Burden (15–29.9 min)" };
        if (value >= 7) return { color: "#2563eb", tier: "Low-Moderate Travel Time (7–14.9 min)" };
        return { color: "#0d9488", tier: "Short Travel Time (<7 min)" };
      },
      legendItems: [
        { color: "#0d9488", label: "< 7 min (Short)" },
        { color: "#2563eb", label: "7 – 14.9 min (Low-Moderate)" },
        { color: "#d97706", label: "15 – 29.9 min (Moderate)" },
        { color: "#dc2626", label: "≥ 30 min (High Burden)" },
      ],
    },
    pct_pop_within_30min: {
      key: "pct_pop_within_30min",
      label: "Population Within 30 Minutes",
      shortLabel: "Within 30 Min (%)",
      unit: "%",
      decimals: 2,
      higherMeansWorse: false,
      description: "Percentage of county residents able to reach a mapped facility within 30 minutes.",
      classify(value) {
        if (value === null) return { color: "#64748b", tier: "No Data" };
        if (value < 60) return { color: "#dc2626", tier: "Low 30-Min Access (<60%)" };
        if (value < 85) return { color: "#d97706", tier: "Moderate 30-Min Access (60–84.9%)" };
        if (value < 95) return { color: "#2563eb", tier: "High 30-Min Access (85–94.9%)" };
        return { color: "#0d9488", tier: "Very High 30-Min Access (≥95%)" };
      },
      legendItems: [
        { color: "#0d9488", label: "≥ 95% (Very High Coverage)" },
        { color: "#2563eb", label: "85 – 94.9% (High Coverage)" },
        { color: "#d97706", label: "60 – 84.9% (Moderate Coverage)" },
        { color: "#dc2626", label: "< 60% (Low Coverage)" },
      ],
    },
    pct_pop_over_60min: {
      key: "pct_pop_over_60min",
      label: "Population Over 60 Minutes",
      shortLabel: "Over 60 Min (%)",
      unit: "%",
      decimals: 2,
      higherMeansWorse: true,
      description: "Percentage of county residents facing travel times exceeding 60 minutes.",
      classify(value) {
        if (value === null) return { color: "#64748b", tier: "No Data" };
        if (value >= 20) return { color: "#dc2626", tier: "Severe >60-Min Burden (≥20%)" };
        if (value >= 5) return { color: "#d97706", tier: "Elevated >60-Min Burden (5–19.9%)" };
        if (value >= 1) return { color: "#2563eb", tier: "Low >60-Min Burden (1–4.9%)" };
        return { color: "#0d9488", tier: "Minimal >60-Min Burden (<1%)" };
      },
      legendItems: [
        { color: "#0d9488", label: "< 1% (Minimal)" },
        { color: "#2563eb", label: "1 – 4.9% (Low)" },
        { color: "#d97706", label: "5 – 19.9% (Elevated)" },
        { color: "#dc2626", label: "≥ 20% (Severe)" },
      ],
    },
    pct_pop_unreachable: {
      key: "pct_pop_unreachable",
      label: "Population Unreachable",
      shortLabel: "Unreachable (%)",
      unit: "%",
      decimals: 2,
      higherMeansWorse: true,
      description: "Percentage of modelled population without a connected road-network path to a facility.",
      classify(value) {
        if (value === null) return { color: "#64748b", tier: "No Data" };
        if (value >= 5) return { color: "#dc2626", tier: "High Unreachable Share (≥5%)" };
        if (value > 0) return { color: "#d97706", tier: "Partial Unreachable Share (>0%)" };
        return { color: "#0d9488", tier: "0.00% Unreachable on Network" };
      },
      legendItems: [
        { color: "#0d9488", label: "0.00% (Connected on Network)" },
        { color: "#d97706", label: "> 0% – 4.9% (Partial Gap)" },
        { color: "#dc2626", label: "≥ 5% (High Gap)" },
      ],
    },
  });

  const state = {
    overview: null,
    counties: [],
    countiesByNormName: new Map(),
    countiesByPcode: new Map(),
    countiesGeoJson: null,
    countryGeoJson: null,
    hasPolygonBoundaries: false,
    metadata: null,
    activeMetric: "pop_weighted_tt_any_min",
    comparisonScope: "highest_challenge",
    selectedCounty: "",
    map: null,
    boundaryLayer: null,
    nationalOutlineLayer: null,
    markerLayer: null,
    layersByNormName: new Map(),
    comparisonChart: null,
    controlsBound: false,
  };

  function destroyComparisonChart() {
    if (state.comparisonChart && typeof state.comparisonChart.destroy === "function") {
      state.comparisonChart.destroy();
      state.comparisonChart = null;
    }
  }

  /**
   * Match a GeoJSON feature to a county record by HDX PCODE or normalized county name.
   */
  function resolveCountyFromFeature(feature) {
    const props = (feature && feature.properties) || {};
    const pcodeRaw = props.ADM1_PCODE || props.adm1_pcode || props.PCODE || "";
    if (pcodeRaw) {
      const byCode = state.countiesByPcode.get(String(pcodeRaw).trim().toUpperCase());
      if (byCode) return byCode;
    }

    const rawName =
      props.ADM1_EN ||
      props.adm1_name ||
      props.COUNTY ||
      props.County ||
      props.shapeName ||
      props.NAME_1 ||
      props.name ||
      "";

    if (!rawName) return null;
    return state.countiesByNormName.get(Utils.normalizeCountyName(String(rawName))) || null;
  }

  /**
   * Fetch a GeoJSON FeatureCollection safely without throwing on network/404 errors.
   */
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

  /**
   * Build centroid lookup map normalized by county name and join with live /counties records.
   */
  function mergeCountiesWithCentroids(rawCounties) {
    if (!Array.isArray(rawCounties) || rawCounties.length === 0) {
      return { valid: false, reason: "The /counties endpoint returned an empty or invalid list." };
    }

    const centroidMap = new Map();
    VERIFIED_COUNTY_CENTROIDS.forEach((c) => {
      centroidMap.set(Utils.normalizeCountyName(c.county), c);
    });

    const seen = new Set();
    const merged = [];

    for (let i = 0; i < rawCounties.length; i += 1) {
      const row = rawCounties[i];
      if (!row || typeof row !== "object") {
        return { valid: false, reason: `Malformed county record at index ${i}.` };
      }

      const name = row.county !== undefined && row.county !== null ? String(row.county).trim() : "";
      if (!name) {
        return { valid: false, reason: `Missing county name at index ${i}.` };
      }

      const norm = Utils.normalizeCountyName(name);
      if (seen.has(norm)) {
        return { valid: false, reason: `Duplicate county record detected: ${name}.` };
      }
      seen.add(norm);

      const totalPop = Utils.toNumber(row.total_pop);
      const weightedTt = Utils.toNumber(row.pop_weighted_tt_any_min);
      const within30 = Utils.toNumber(row.pct_pop_within_30min);
      const between30And60 = Utils.toNumber(row.pct_pop_30_to_60min);
      const over60 = Utils.toNumber(row.pct_pop_over_60min);
      const unreachable = Utils.toNumber(row.pct_pop_unreachable);
      const hospitalWithin60 = Utils.toNumber(row.pct_pop_hospital_within_60min);

      if (totalPop === null || weightedTt === null || within30 === null || over60 === null) {
        return {
          valid: false,
          reason: `Core numeric accessibility indicators missing for county "${name}".`,
        };
      }

      const centroid = centroidMap.get(norm) || null;

      merged.push({
        county: name,
        normName: norm,
        pcode: centroid ? centroid.pcode : "",
        total_pop: totalPop,
        pop_weighted_tt_any_min: weightedTt,
        pct_pop_within_30min: within30,
        pct_pop_30_to_60min: between30And60,
        pct_pop_over_60min: over60,
        pct_pop_unreachable: unreachable,
        pct_pop_hospital_within_60min: hospitalWithin60,
        centroid,
      });
    }

    return { valid: true, counties: merged };
  }

  /**
   * Build shared HTML tooltip for polygon features and fallback centroid markers.
   */
  function buildCountyTooltipHtml(countyRow) {
    const pcodeBadge = countyRow.pcode ? ` (${Utils.escapeHtml(countyRow.pcode)})` : "";
    return `
      <div style="font-family:sans-serif;font-size:12px;line-height:1.45;">
        <strong>${Utils.escapeHtml(countyRow.county)} County</strong>${pcodeBadge}<br/>
        <span>Weighted Travel Time: <strong>${countyRow.pop_weighted_tt_any_min.toFixed(2)} min</strong></span><br/>
        <span>Within 30 Min: <strong>${countyRow.pct_pop_within_30min.toFixed(2)}%</strong></span><br/>
        <span>Over 60 Min: <strong>${countyRow.pct_pop_over_60min.toFixed(2)}%</strong></span><br/>
        <span>Unreachable: <strong>${
          countyRow.pct_pop_unreachable !== null ? countyRow.pct_pop_unreachable.toFixed(2) + "%" : "N/A"
        }</strong></span><br/>
        <em style="color:#475569;">Click county to inspect detailed profile</em>
      </div>
    `;
  }

  /**
   * C. Render Summary KPI Cards (National Baseline + Active Metric Extremes)
   */
  function renderAccessibilityKpis() {
    const grid = document.getElementById("accessibility-kpi-grid");
    if (!grid || !state.overview || state.counties.length === 0) return;

    const metricDef = METRIC_DEFINITIONS[state.activeMetric];
    const validForMetric = state.counties.filter((c) => c[metricDef.key] !== null);

    const sortedByChallenge = [...validForMetric].sort((a, b) =>
      metricDef.higherMeansWorse ? b[metricDef.key] - a[metricDef.key] : a[metricDef.key] - b[metricDef.key]
    );
    const highestChallengeCounty = sortedByChallenge[0];
    const bestAccessCounty = sortedByChallenge[sortedByChallenge.length - 1];

    const avgUnreachable =
      state.counties.every((c) => c.pct_pop_unreachable !== null)
        ? (
            state.counties.reduce((acc, c) => acc + c.pct_pop_unreachable * c.total_pop, 0) /
            state.counties.reduce((acc, c) => acc + c.total_pop, 0)
          ).toFixed(2) + "%"
        : "N/A";

    const cards = [
      {
        label: "National Weighted Travel Time",
        value: `${Utils.toNumber(state.overview.weighted_average_travel_time_min, 0).toFixed(2)} min`,
        subtext: "Population-weighted baseline across 47 counties",
        variant: "",
      },
      {
        label: "National Within 30 Min",
        value: `${Utils.toNumber(state.overview.population_within_30_minutes_pct, 0).toFixed(2)}%`,
        subtext: `Over 60 min: ${Utils.toNumber(state.overview.population_over_60_minutes_pct, 0).toFixed(2)}% · Unreachable: ${avgUnreachable}`,
        variant: "kpi-teal",
      },
      {
        label: `Highest Challenge (${metricDef.shortLabel})`,
        value: highestChallengeCounty
          ? `${highestChallengeCounty[metricDef.key].toFixed(metricDef.decimals)}${metricDef.unit}`
          : "N/A",
        subtext: highestChallengeCounty ? highestChallengeCounty.county : "Unavailable",
        variant: "kpi-danger",
      },
      {
        label: `Best Access (${metricDef.shortLabel})`,
        value: bestAccessCounty
          ? `${bestAccessCounty[metricDef.key].toFixed(metricDef.decimals)}${metricDef.unit}`
          : "N/A",
        subtext: bestAccessCounty ? bestAccessCounty.county : "Unavailable",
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
   * B. Initialize and Update Leaflet Choropleth Map (County & National Boundaries)
   */
  function initOrUpdateMap() {
    const mapContainer = document.getElementById("kenya-accessibility-map");
    const wrapperEl = document.getElementById("map-interactive-wrapper");
    const fallbackEl = document.getElementById("map-fallback-container");
    const legendEl = document.getElementById("map-legend-container");
    const subtitleEl = document.getElementById("map-metric-subtitle");

    if (typeof L === "undefined") {
      if (wrapperEl) wrapperEl.hidden = true;
      if (fallbackEl) {
        Utils.renderErrorState(
          fallbackEl,
          "Interactive Map Library Unavailable",
          "Leaflet.js failed to load from the CDN. You can still inspect all 47 counties using the ranking chart and county profile inspector below."
        );
      }
      return;
    }

    if (fallbackEl) fallbackEl.innerHTML = "";
    if (wrapperEl) wrapperEl.hidden = false;

    const metricDef = METRIC_DEFINITIONS[state.activeMetric];
    if (subtitleEl) {
      subtitleEl.textContent = `${metricDef.label}: ${metricDef.description}`;
    }

    if (!state.map && mapContainer) {
      state.map = L.map(mapContainer, {
        center: CFG.MAP_DEFAULT_CENTER,
        zoom: CFG.MAP_DEFAULT_ZOOM,
        minZoom: 5,
        maxZoom: 12,
        scrollWheelZoom: true,
      });

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Boundaries: HDX COD-AB',
        maxZoom: 19,
      }).addTo(state.map);

      state.markerLayer = L.layerGroup().addTo(state.map);
    }

    const usingPolygons = Boolean(state.countiesGeoJson);
    state.hasPolygonBoundaries = usingPolygons;

    // Synchronize panel heading & fallback notice banner with HTML IDs
    const mapTitleEl = document.getElementById("map-panel-title");
    if (mapTitleEl) {
      mapTitleEl.textContent = usingPolygons
        ? "Kenya County Geographic Accessibility Choropleth Map"
        : "County-Centroid Geographic Accessibility Map";
    }
    const disclosureBannerEl = document.getElementById("centroid-disclosure-banner");
    if (disclosureBannerEl) {
      disclosureBannerEl.hidden = usingPolygons;
    }

    // Render legend
    if (legendEl) {
      const itemsHtml = metricDef.legendItems
        .map(
          (item) => `
          <span class="legend-item">
            <span class="legend-swatch" style="background-color:${item.color};"></span>
            <span>${Utils.escapeHtml(item.label)}</span>
          </span>
        `
        )
        .join("");

      legendEl.innerHTML = `
        <div class="legend-title">${Utils.escapeHtml(metricDef.shortLabel)} (${
          usingPolygons ? "County Boundaries" : "Centroid Markers"
        }):</div>
        <div class="legend-items">${itemsHtml}</div>
      `;
    }

    // Clear existing layers before re-rendering
    if (state.boundaryLayer) {
      state.map.removeLayer(state.boundaryLayer);
      state.boundaryLayer = null;
    }
    if (state.nationalOutlineLayer) {
      state.map.removeLayer(state.nationalOutlineLayer);
      state.nationalOutlineLayer = null;
    }
    if (state.markerLayer) {
      state.markerLayer.clearLayers();
    }
    state.layersByNormName.clear();

    if (usingPolygons) {
      const selectedNorm = Utils.normalizeCountyName(state.selectedCounty);

      const getFeatureStyle = (feature) => {
        const countyRow = resolveCountyFromFeature(feature);
        const val = countyRow ? countyRow[metricDef.key] : null;
        const classification = metricDef.classify(val);
        const isSelected = countyRow && countyRow.normName === selectedNorm;

        return {
          fillColor: classification.color,
          fillOpacity: 0.78,
          color: isSelected ? "#0b2545" : "#1e293b",
          weight: isSelected ? 3 : 1.25,
          opacity: 1,
        };
      };

      state.boundaryLayer = L.geoJSON(state.countiesGeoJson, {
        style: getFeatureStyle,
        onEachFeature: (feature, layer) => {
          const countyRow = resolveCountyFromFeature(feature);
          if (!countyRow) return;

          layer.bindTooltip(buildCountyTooltipHtml(countyRow), {
            sticky: true,
            direction: "top",
            offset: [0, -6],
          });

          layer.on({
            mouseover: (e) => {
              const target = e.target;
              target.setStyle({
                weight: 2.8,
                color: "#0b2545",
                fillOpacity: 0.9,
              });
              if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge) {
                target.bringToFront();
              }
            },
            mouseout: (e) => {
              if (state.boundaryLayer) {
                state.boundaryLayer.resetStyle(e.target);
              }
            },
            click: () => {
              selectAndInspectCounty(countyRow.county, false);
            },
          });

          state.layersByNormName.set(countyRow.normName, layer);
        },
      }).addTo(state.map);

      // National boundary outline (uses ken_admin0.json if available, else county union)
      const nationalGeo = state.countryGeoJson || state.countiesGeoJson;
      state.nationalOutlineLayer = L.geoJSON(nationalGeo, {
        style: {
          fill: false,
          color: "#0f172a",
          weight: 2.5,
          opacity: 0.9,
        },
        interactive: false,
      }).addTo(state.map);

      // Keep selected county's highlight border on top
      const selectedLayer = state.layersByNormName.get(selectedNorm);
      if (selectedLayer && typeof selectedLayer.bringToFront === "function") {
        selectedLayer.bringToFront();
      }
    } else if (state.markerLayer) {
      // Fallback: plot centroid markers if GeoJSON files could not be loaded
      state.counties.forEach((countyRow) => {
        if (!countyRow.centroid) return;

        const val = countyRow[metricDef.key];
        const classification = metricDef.classify(val);
        const isSelected = countyRow.normName === Utils.normalizeCountyName(state.selectedCounty);

        const marker = L.circleMarker([countyRow.centroid.lat, countyRow.centroid.lon], {
          radius: isSelected ? 12 : 8.5,
          fillColor: classification.color,
          color: isSelected ? "#0b2545" : "#ffffff",
          weight: isSelected ? 3 : 1.75,
          opacity: 1,
          fillOpacity: 0.9,
        });

        marker.bindTooltip(buildCountyTooltipHtml(countyRow), { direction: "top", offset: [0, -6] });
        marker.on("click", () => {
          selectAndInspectCounty(countyRow.county, false);
        });

        marker.addTo(state.markerLayer);
        state.layersByNormName.set(countyRow.normName, marker);
      });
    }
  }

  /**
   * D. Render County Comparison Chart (Chart.js)
   */
  function renderComparisonChart() {
    const wrapperEl = document.getElementById("comparison-chart-wrapper");
    const boxEl = document.getElementById("comparison-chart-box");
    const canvas = document.getElementById("accessibility-comparison-chart");
    const subtitleEl = document.getElementById("comparison-chart-subtitle");
    if (!wrapperEl || !canvas) return;

    destroyComparisonChart();

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        wrapperEl,
        "Chart Library Unavailable",
        "Chart.js failed to load from CDN. Use the map or county selector to inspect county values."
      );
      return;
    }

    const metricDef = METRIC_DEFINITIONS[state.activeMetric];
    const validRows = state.counties.filter((c) => c[metricDef.key] !== null);

    // Sort from highest challenge to lowest challenge
    const rankedChallengeFirst = [...validRows].sort((a, b) =>
      metricDef.higherMeansWorse ? b[metricDef.key] - a[metricDef.key] : a[metricDef.key] - b[metricDef.key]
    );

    let subset;
    if (state.comparisonScope === "highest_challenge") {
      subset = rankedChallengeFirst.slice(0, 15);
      if (subtitleEl) subtitleEl.textContent = `Top 15 counties with greatest access challenges (${metricDef.shortLabel})`;
    } else if (state.comparisonScope === "lowest_challenge") {
      subset = [...rankedChallengeFirst].reverse().slice(0, 15);
      if (subtitleEl) subtitleEl.textContent = `Top 15 counties with strongest baseline access (${metricDef.shortLabel})`;
    } else {
      subset = rankedChallengeFirst;
      if (subtitleEl) subtitleEl.textContent = `All 47 counties ordered by ${metricDef.shortLabel}`;
    }

    if (boxEl) {
      boxEl.style.height = state.comparisonScope === "all" ? "1040px" : "420px";
    }

    state.comparisonChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: subset.map((r) => r.county),
        datasets: [
          {
            label: metricDef.shortLabel,
            data: subset.map((r) => r[metricDef.key]),
            backgroundColor: subset.map((r) => metricDef.classify(r[metricDef.key]).color),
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
            const idx = elements[0].index;
            const clickedCounty = subset[idx];
            if (clickedCounty) selectAndInspectCounty(clickedCounty.county, true);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${metricDef.shortLabel}: ${Number(ctx.parsed.x).toFixed(metricDef.decimals)}${metricDef.unit}`,
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            max: metricDef.unit === "%" ? 100 : undefined,
            title: { display: true, text: metricDef.shortLabel },
          },
          y: {
            ticks: { autoSkip: false, font: { size: 11 } },
            grid: { display: false },
          },
        },
      },
    });
  }

  /**
   * E. Populate County Dropdown & Query /accessibility/{county}
   */
  function populateCountyDropdown() {
    const select = document.getElementById("county-detail-select");
    if (!select) return;

    const alphabeticallySorted = [...state.counties].sort((a, b) => a.county.localeCompare(b.county));
    select.innerHTML = alphabeticallySorted
      .map(
        (c) =>
          `<option value="${Utils.escapeHtml(c.county)}">${Utils.escapeHtml(c.county)}</option>`
      )
      .join("");

    if (!state.selectedCounty && alphabeticallySorted.length > 0) {
      const highestTt = [...state.counties].sort(
        (a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min
      )[0];
      state.selectedCounty = highestTt ? highestTt.county : alphabeticallySorted[0].county;
    }

    select.value = state.selectedCounty;
  }

  async function selectAndInspectCounty(countyName, panMapToCounty = true, bypassCache = false) {
    if (!countyName) return;
    state.selectedCounty = countyName;

    const selectEl = document.getElementById("county-detail-select");
    if (selectEl && selectEl.value !== countyName) {
      selectEl.value = countyName;
    }

    // Refresh polygon/marker highlight styling
    initOrUpdateMap();

    const norm = Utils.normalizeCountyName(countyName);
    const localMatch = state.counties.find((c) => c.normName === norm);
    const targetLayer = state.layersByNormName.get(norm);

    if (panMapToCounty && state.map) {
      if (targetLayer && typeof targetLayer.getBounds === "function") {
        state.map.fitBounds(targetLayer.getBounds(), { padding: [36, 36], maxZoom: 8, animate: true });
      } else if (localMatch && localMatch.centroid) {
        state.map.setView([localMatch.centroid.lat, localMatch.centroid.lon], 7, { animate: true });
      }
      if (targetLayer && typeof targetLayer.openTooltip === "function") {
        targetLayer.openTooltip();
      }
    }

    const detailContainer = document.getElementById("county-detail-container");
    const detailProv = document.getElementById("county-detail-provenance");
    if (!detailContainer) return;

    Utils.renderLoadingState(
      detailContainer,
      `Querying /accessibility/${countyName} for detailed county accessibility indicators...`
    );

    try {
      const { data, meta } = await API.getCountyAccessibility(countyName, { bypassCache });

      if (detailProv) {
        Utils.renderDataProvenanceBar(detailProv, meta, () =>
          selectAndInspectCounty(countyName, false, true)
        );
      }

      const centroidInfo = localMatch && localMatch.centroid ? localMatch.centroid : null;

      // Compute national rank by weighted travel time
      const rankedByTt = [...state.counties].sort(
        (a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min
      );
      const challengeRank = rankedByTt.findIndex((c) => c.normName === norm) + 1;

      const metricsList = [
        {
          label: "Modelled Population",
          value: Utils.formatInteger(data.total_pop),
        },
        {
          label: "Weighted Avg. Travel Time",
          value: `${Utils.toNumber(data.pop_weighted_tt_any_min, 0).toFixed(2)} min`,
        },
        {
          label: "Population Within 30 Min",
          value: `${Utils.toNumber(data.pct_pop_within_30min, 0).toFixed(2)}%`,
        },
        {
          label: "Population 30–60 Min",
          value:
            Utils.toNumber(data.pct_pop_30_to_60min) !== null
              ? `${Utils.toNumber(data.pct_pop_30_to_60min).toFixed(2)}%`
              : "N/A",
        },
        {
          label: "Population Over 60 Min",
          value: `${Utils.toNumber(data.pct_pop_over_60min, 0).toFixed(2)}%`,
        },
        {
          label: "Population Unreachable",
          value:
            Utils.toNumber(data.pct_pop_unreachable) !== null
              ? `${Utils.toNumber(data.pct_pop_unreachable).toFixed(2)}%`
              : "N/A",
        },
        {
          label: "Hospital Within 60 Min",
          value:
            Utils.toNumber(data.pct_pop_hospital_within_60min) !== null
              ? `${Utils.toNumber(data.pct_pop_hospital_within_60min).toFixed(2)}%`
              : "N/A",
        },
        {
          label: "Travel-Burden Rank",
          value: challengeRank > 0 ? `#${challengeRank} of ${state.counties.length} counties` : "N/A",
        },
      ];

      detailContainer.innerHTML = `
        <div class="county-profile-header">
          <div>
            <h4 style="margin:0;color:var(--color-navy);font-size:1.1rem;">
              ${Utils.escapeHtml(data.county)} County
            </h4>
            <p style="margin:0.2rem 0 0;font-size:0.82rem;color:var(--text-muted);">
              ${
                centroidInfo
                  ? `HDX PCODE: <strong>${Utils.escapeHtml(centroidInfo.pcode)}</strong> · Area: <strong>${Utils.formatInteger(centroidInfo.area_sqkm)} km²</strong> · Centroid: ${centroidInfo.lat.toFixed(4)}°, ${centroidInfo.lon.toFixed(4)}°`
                  : "Administrative metadata unavailable"
              }
            </p>
          </div>
        </div>

        <div class="county-detail-grid">
          ${metricsList
            .map(
              (m) => `
              <div class="detail-metric-tile">
                <span class="detail-metric-label">${Utils.escapeHtml(m.label)}</span>
                <strong class="detail-metric-val">${Utils.escapeHtml(m.value)}</strong>
              </div>
            `
            )
            .join("")}
        </div>
      `;
    } catch (err) {
      if (detailProv) detailProv.innerHTML = "";
      Utils.renderErrorState(
        detailContainer,
        `Unable to Load Profile for ${countyName}`,
        err.message,
        () => selectAndInspectCounty(countyName, false, true),
        err.errorType || "API_ERROR"
      );
    }
  }

  /**
   * F. Render Methodological Explanation
   */
  function renderMethodologySection() {
    const container = document.getElementById("accessibility-methodology-content");
    if (!container) return;

    const meta = state.metadata || {};
    const speedKmh = Utils.toNumber(meta.effective_access_speed_kmh, 25);
    const planningGrid = meta.planning_grid || "0.05-degree planning grid";

    container.innerHTML = `
      <div class="narrative-grid">
        <div class="narrative-block">
          <h4>1. Interpreting Travel-Time Accessibility Indicators</h4>
          <p>
            Baseline accessibility models physical travel time along the OpenStreetMap road network to the
            nearest mapped healthcare facility. Because population is unevenly distributed within each county,
            <strong>population-weighted travel time</strong> places greater weight on grid cells where more
            residents live, while threshold shares (<code>≤30 min</code>, <code>30–60 min</code>,
            <code>&gt;60 min</code>, and <code>unreachable</code>) identify populations facing prolonged travel
            burdens.
          </p>
          <p>
            <strong>Spatial Aggregation Scope:</strong> County boundaries reflect verified HDX COD-AB Admin-1
            polygons across all 47 counties. County-level indicators summarize county-wide population totals
            and do not depict internal sub-county or ward-level variation.
          </p>
        </div>

        <div class="narrative-block">
          <h4>2. Baseline Accessibility vs. MCLP Facility Scenarios</h4>
          <p>
            All figures on this page represent <strong>current baseline accessibility</strong> using existing
            mapped facilities—proposed facility locations are <em>not</em> included in these numbers.
          </p>
          <p class="scope-caveat">
            <strong>Model Distinction:</strong> Whereas baseline accessibility uses road-network travel times,
            the optimization scenarios in Modules 04 and 05 evaluate candidate locations (generated across a
            ${Utils.escapeHtml(planningGrid)}) using <em>Euclidean distance</em> and an assumed
            <em>${speedKmh} km/h effective access speed</em>. Furthermore, spatial proximity does not measure
            facility staffing, equipment availability, service quality, or clinical outcomes.
          </p>
        </div>
      </div>
    `;
  }

  function bindControls() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("map-metric-select")?.addEventListener("change", (e) => {
      state.activeMetric = e.target.value;
      renderAccessibilityKpis();
      initOrUpdateMap();
      renderComparisonChart();
    });

    document.getElementById("comparison-scope-select")?.addEventListener("change", (e) => {
      state.comparisonScope = e.target.value;
      renderComparisonChart();
    });

    document.getElementById("county-detail-select")?.addEventListener("change", (e) => {
      selectAndInspectCounty(e.target.value, true, false);
    });

    document.getElementById("reset-map-view-btn")?.addEventListener("click", () => {
      if (!state.map) return;
      if (state.boundaryLayer && typeof state.boundaryLayer.getBounds === "function") {
        state.map.fitBounds(state.boundaryLayer.getBounds(), { padding: [16, 16], animate: true });
      } else {
        state.map.setView(CFG.MAP_DEFAULT_CENTER, CFG.MAP_DEFAULT_ZOOM, { animate: true });
      }
    });
  }

  async function loadAccessibilityModule(bypassCache = false) {
    const stateContainer = document.getElementById("accessibility-state");
    const dashboardEl = document.getElementById("accessibility-dashboard");
    const provContainer = document.getElementById("accessibility-provenance");

    bindControls();

    if (dashboardEl) dashboardEl.hidden = true;
    if (stateContainer) {
      Utils.renderLoadingState(
        stateContainer,
        "Loading live baseline accessibility metrics and Kenya administrative boundaries..."
      );
    }

    try {
      const [overviewRes, countiesRes, metadataRes, countiesGeo, countryGeo] = await Promise.all([
        API.getOverview({ bypassCache }),
        API.getCounties({ bypassCache }),
        API.getMetadata({ bypassCache }).catch(() => ({ data: null })),
        fetchGeoJsonSafe(COUNTIES_GEOJSON_URL),
        fetchGeoJsonSafe(COUNTRY_GEOJSON_URL),
      ]);

      state.countiesGeoJson = countiesGeo;
      state.countryGeoJson = countryGeo;

      const merged = mergeCountiesWithCentroids(countiesRes.data);
      if (!merged.valid) {
        throw new Error(merged.reason);
      }

      state.overview = overviewRes.data;
      state.counties = merged.counties;
      state.metadata = metadataRes ? metadataRes.data : null;

      state.countiesByNormName.clear();
      state.countiesByPcode.clear();
      state.counties.forEach((c) => {
        state.countiesByNormName.set(c.normName, c);
        if (c.pcode) state.countiesByPcode.set(c.pcode.toUpperCase(), c);
      });

      if (stateContainer) stateContainer.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = false;

      if (provContainer) {
        Utils.renderDataProvenanceBar(provContainer, countiesRes.meta, () =>
          loadAccessibilityModule(true)
        );
      }

      renderAccessibilityKpis();
      populateCountyDropdown();
      initOrUpdateMap();

      if (countiesGeo && state.map && state.boundaryLayer) {
        state.map.invalidateSize();
        state.map.fitBounds(state.boundaryLayer.getBounds(), { padding: [16, 16] });
      }

      renderComparisonChart();
      renderMethodologySection();

      if (state.selectedCounty) {
        await selectAndInspectCounty(state.selectedCounty, false, bypassCache);
      }
    } catch (err) {
      if (dashboardEl) dashboardEl.hidden = true;
      if (stateContainer) {
        Utils.renderErrorState(
          stateContainer,
          "Unable to Load Accessibility Analytics",
          err.message || "An unexpected error occurred while loading county accessibility data.",
          () => loadAccessibilityModule(true),
          err.errorType || "API_ERROR"
        );
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadAccessibilityModule(false);
  });
})();
