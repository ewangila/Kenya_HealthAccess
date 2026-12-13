/**
 * National Overview Dashboard Controller (Page 1)
 * - Consumes window.HealthAccessAPI and window.HealthAccessUtils exclusively.
 * - Validates /overview and /counties records (requiring all 47 unique counties and finite numeric fields).
 * - Validates all three national travel-time distribution shares jointly without silent clamping.
 * - Destroys existing Chart.js instances before recreating charts and handles Chart.js unavailability gracefully.
 */
(function () {
  "use strict";

  const CFG = window.HEALTHACCESS_CONFIG;
  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const charts = {
    spectrum: null,
    distribution: null,
    within30: null,
    over60: null,
  };

  const state = {
    overview: null,
    counties: [],
    searchQuery: "",
    sortOrder: "tt_desc",
    chartScope: "top15_gap",
    spectrumMetric: "pop_weighted_tt_any_min",
    controlsBound: false,
  };

  function destroyChart(key) {
    if (charts[key] && typeof charts[key].destroy === "function") {
      charts[key].destroy();
      charts[key] = null;
    }
  }

  function destroyAllCharts() {
    Object.keys(charts).forEach(destroyChart);
  }

  /**
   * Validate that /counties contains exactly 47 unique counties with valid numeric metrics.
   */
  function validateAndNormalizeCounties(rawList) {
    if (!Array.isArray(rawList)) {
      return { valid: false, reason: "The /counties endpoint did not return an array." };
    }

    const expectedCount = Number(CFG.EXPECTED_COUNTY_COUNT || 47);
    if (rawList.length !== expectedCount) {
      return {
        valid: false,
        reason: `Expected ${expectedCount} county records from /counties, but received ${rawList.length}.`,
      };
    }

    const seenNormalized = new Set();
    const cleaned = [];

    for (let i = 0; i < rawList.length; i += 1) {
      const row = rawList[i];
      if (!row || typeof row !== "object") {
        return { valid: false, reason: `County record at index ${i} is malformed.` };
      }

      const countyName = row.county !== undefined && row.county !== null ? String(row.county).trim() : "";
      if (!countyName) {
        return { valid: false, reason: `County record at index ${i} is missing a county name.` };
      }

      const norm = Utils.normalizeCountyName(countyName);
      if (seenNormalized.has(norm)) {
        return { valid: false, reason: `Duplicate county entry detected in /counties: "${countyName}".` };
      }
      seenNormalized.add(norm);

      const totalPop = Utils.toNumber(row.total_pop);
      const weightedTt = Utils.toNumber(row.pop_weighted_tt_any_min);
      const within30 = Utils.toNumber(row.pct_pop_within_30min);
      const over60 = Utils.toNumber(row.pct_pop_over_60min);

      if (
        totalPop === null || totalPop < 0 ||
        weightedTt === null || weightedTt < 0 ||
        within30 === null || within30 < 0 || within30 > 100 ||
        over60 === null || over60 < 0 || over60 > 100
      ) {
        return {
          valid: false,
          reason: `Invalid or out-of-range numeric indicators detected for county "${countyName}".`,
        };
      }

      cleaned.push({
        county: countyName,
        total_pop: totalPop,
        pop_weighted_tt_any_min: weightedTt,
        pct_pop_within_30min: within30,
        pct_pop_over_60min: over60,
      });
    }

    return { valid: true, counties: cleaned };
  }

  /**
   * Validate all three national travel-time percentages jointly without silent clamping.
   */
  function validateTravelDistribution(overview) {
    const within30 = Utils.toNumber(overview.population_within_30_minutes_pct);
    const over60 = Utils.toNumber(overview.population_over_60_minutes_pct);

    if (within30 === null || over60 === null) {
      return {
        valid: false,
        reason: "Missing or non-numeric values for population_within_30_minutes_pct or population_over_60_minutes_pct.",
      };
    }

    const derivedMiddle = Number((100 - within30 - over60).toFixed(2));
    const totalSum = Number((within30 + derivedMiddle + over60).toFixed(2));

    const allInBounds =
      within30 >= 0 && within30 <= 100 &&
      over60 >= 0 && over60 <= 100 &&
      derivedMiddle >= 0 && derivedMiddle <= 100;

    if (!allInBounds || Math.abs(totalSum - 100) > 0.1) {
      return {
        valid: false,
        reason:
          `Travel-time shares failed joint validation: 0–30 min (${within30}%), ` +
          `derived 30–60 min (${derivedMiddle}%), and >60 min (${over60}%) do not form a valid 0–100% partition.`,
      };
    }

    return {
      valid: true,
      within30: Number(within30.toFixed(2)),
      between30And60: derivedMiddle,
      over60: Number(over60.toFixed(2)),
    };
  }

  /**
   * A. Render Five National KPI Cards from /overview
   */
  function renderKpiCards(overview) {
    const grid = document.getElementById("overview-kpi-grid");
    if (!grid) return;

    const totalPop = Utils.toNumber(overview.total_population);
    const countiesCovered = Utils.toNumber(overview.counties_covered);
    const weightedTt = Utils.toNumber(overview.weighted_average_travel_time_min);
    const within30 = Utils.toNumber(overview.population_within_30_minutes_pct);
    const over60 = Utils.toNumber(overview.population_over_60_minutes_pct);

    const cards = [
      {
        label: "Total Population",
        value: totalPop !== null && totalPop > 0 ? Utils.formatInteger(totalPop) : "Invalid",
        subtext: "Modelled population represented in baseline study",
        tooltip: "Returned by /overview field total_population.",
        variant: "",
      },
      {
        label: "Counties Covered",
        value: countiesCovered !== null && countiesCovered > 0 ? Utils.formatInteger(countiesCovered) : "Invalid",
        subtext: "Kenyan administrative counties analysed",
        tooltip: "Returned by /overview field counties_covered.",
        variant: "kpi-teal",
      },
      {
        label: "Weighted Avg. Travel Time",
        value: weightedTt !== null && weightedTt >= 0 ? `${weightedTt.toFixed(2)} min` : "Invalid",
        subtext: "Population-weighted road-network journey",
        tooltip: "Returned by /overview field weighted_average_travel_time_min.",
        variant: "",
      },
      {
        label: "Population Within 30 Min",
        value: within30 !== null && within30 >= 0 && within30 <= 100 ? `${within30.toFixed(2)}%` : "Invalid",
        subtext: "Within 30-minute road-network threshold",
        tooltip: "Returned by /overview field population_within_30_minutes_pct.",
        variant: "kpi-teal",
      },
      {
        label: "Population Over 60 Min",
        value: over60 !== null && over60 >= 0 && over60 <= 100 ? `${over60.toFixed(2)}%` : "Invalid",
        subtext: "Exceeding 1-hour road-network threshold",
        tooltip: "Returned by /overview field population_over_60_minutes_pct.",
        variant: over60 !== null && over60 > 10 ? "kpi-danger" : "kpi-amber",
      },
    ];

    grid.innerHTML = cards
      .map(
        (c) => `
        <article class="kpi-card ${c.variant}" title="${Utils.escapeHtml(c.tooltip)}">
          <div class="kpi-label">${Utils.escapeHtml(c.label)}</div>
          <div class="kpi-value">${Utils.escapeHtml(c.value)}</div>
          <div class="kpi-subtext">${Utils.escapeHtml(c.subtext)}</div>
        </article>
      `
      )
      .join("");
  }

  /**
   * B. Render 47-County Accessibility Spectrum Chart
   */
  function renderCountySpectrumChart() {
    const areaEl = document.getElementById("spectrum-chart-area");
    const canvas = document.getElementById("county-spectrum-chart");
    const captionEl = document.getElementById("spectrum-chart-caption");
    if (!areaEl || !canvas) return;

    destroyChart("spectrum");

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        areaEl,
        "Chart Library Unavailable",
        "Chart.js failed to load from the CDN. Please check your network connection and reload the page."
      );
      return;
    }

    const metric = state.spectrumMetric;
    const metricConfig = {
      pop_weighted_tt_any_min: {
        label: "Population-Weighted Travel Time (min)",
        unit: " min",
        sortDesc: true,
        colorFn: (val) => (val >= 30 ? "#dc2626" : val >= 15 ? "#d97706" : "#134074"),
        caption: "All 47 counties ordered from longest to shortest population-weighted travel time (minutes).",
      },
      pct_pop_within_30min: {
        label: "Population Within 30 Minutes (%)",
        unit: "%",
        sortDesc: false,
        colorFn: (val) => (val < 60 ? "#dc2626" : val < 85 ? "#d97706" : "#0d9488"),
        caption: "All 47 counties ordered from lowest to highest 30-minute population coverage (%).",
      },
      pct_pop_over_60min: {
        label: "Population Over 60 Minutes (%)",
        unit: "%",
        sortDesc: true,
        colorFn: (val) => (val >= 20 ? "#dc2626" : val >= 5 ? "#d97706" : "#134074"),
        caption: "All 47 counties ordered from highest to lowest share of residents over 60 minutes from care (%).",
      },
    }[metric];

    const ordered = [...state.counties].sort((a, b) =>
      metricConfig.sortDesc ? b[metric] - a[metric] : a[metric] - b[metric]
    );

    if (captionEl) captionEl.textContent = metricConfig.caption;

    charts.spectrum = new Chart(canvas, {
      type: "bar",
      data: {
        labels: ordered.map((r) => r.county),
        datasets: [
          {
            label: metricConfig.label,
            data: ordered.map((r) => r[metric]),
            backgroundColor: ordered.map((r) => metricConfig.colorFn(r[metric])),
            borderRadius: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${metricConfig.label}: ${Number(ctx.parsed.y).toFixed(2)}${metricConfig.unit}`,
            },
          },
        },
        scales: {
          x: {
            ticks: {
              autoSkip: false,
              maxRotation: 90,
              minRotation: 65,
              font: { size: 10 },
            },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            title: { display: true, text: metricConfig.label },
          },
        },
      },
    });
  }

  /**
   * D. Render National Population Travel-Time Distribution
   */
  function renderTravelDistribution(overview) {
    const validationEl = document.getElementById("travel-dist-validation");
    const visualsEl = document.getElementById("travel-dist-visuals");
    const canvas = document.getElementById("travel-distribution-chart");
    const breakdownEl = document.getElementById("travel-dist-breakdown");

    destroyChart("distribution");

    const check = validateTravelDistribution(overview);
    if (!check.valid) {
      if (visualsEl) visualsEl.hidden = true;
      if (validationEl) {
        Utils.renderErrorState(
          validationEl,
          "Travel-Time Distribution Validation Error",
          check.reason,
          null,
          "DATA_VALIDATION"
        );
      }
      return;
    }

    if (validationEl) validationEl.innerHTML = "";
    if (visualsEl) visualsEl.hidden = false;

    const categories = [
      {
        label: "0–30 minutes",
        value: check.within30,
        color: "#0d9488",
        sourceTag: "API (/overview)",
      },
      {
        label: "30–60 minutes (Derived)",
        value: check.between30And60,
        color: "#134074",
        sourceTag: "Derived: 100 - ≤30m - >60m",
      },
      {
        label: "Over 60 minutes",
        value: check.over60,
        color: "#dc2626",
        sourceTag: "API (/overview)",
      },
    ];

    if (breakdownEl) {
      breakdownEl.innerHTML = categories
        .map(
          (c) => `
          <div class="breakdown-item">
            <span class="breakdown-dot" style="background-color:${c.color};"></span>
            <span class="breakdown-label">${Utils.escapeHtml(c.label)}</span>
            <span class="breakdown-meta">${Utils.escapeHtml(c.sourceTag)}</span>
            <strong class="breakdown-val">${c.value.toFixed(2)}%</strong>
          </div>
        `
        )
        .join("");
    }

    if (!canvas || typeof Chart === "undefined") {
      if (validationEl) {
        Utils.renderErrorState(
          validationEl,
          "Chart Library Unavailable",
          "Chart.js failed to load; tabular distribution breakdown is shown below."
        );
      }
      return;
    }

    charts.distribution = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: categories.map((c) => c.label),
        datasets: [
          {
            data: categories.map((c) => c.value),
            backgroundColor: categories.map((c) => c.color),
            borderColor: "#ffffff",
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "60%",
        plugins: {
          legend: {
            position: "bottom",
            labels: { padding: 14, usePointStyle: true },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.label}: ${Number(ctx.parsed).toFixed(2)}%`,
            },
          },
        },
      },
    });
  }

  /**
   * C. Render Separate Horizontal County Comparison Bar Charts
   */
  function renderCountyComparisonCharts() {
    const areaEl = document.getElementById("county-charts-area");
    const canvas30 = document.getElementById("county-within30-chart");
    const canvas60 = document.getElementById("county-over60-chart");
    const box30 = document.getElementById("within30-chart-box");
    const box60 = document.getElementById("over60-chart-box");
    if (!areaEl || !canvas30 || !canvas60) return;

    destroyChart("within30");
    destroyChart("over60");

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        areaEl,
        "Chart Library Unavailable",
        "Chart.js could not be loaded. Use the sortable county data table below to inspect all 47 counties."
      );
      return;
    }

    let subset = [...state.counties];
    if (state.chartScope === "top15_gap") {
      subset = subset
        .sort((a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min)
        .slice(0, 15);
    } else if (state.chartScope === "top15_best") {
      subset = subset
        .sort((a, b) => b.pct_pop_within_30min - a.pct_pop_within_30min)
        .slice(0, 15);
    } else {
      subset = subset.sort((a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min);
    }

    const dynamicHeight = state.chartScope === "all47" ? 1060 : 420;
    if (box30) box30.style.height = `${dynamicHeight}px`;
    if (box60) box60.style.height = `${dynamicHeight}px`;

    const labels = subset.map((r) => r.county);

    charts.within30 = new Chart(canvas30, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Within 30 Minutes (%)",
            data: subset.map((r) => r.pct_pop_within_30min),
            backgroundColor: "#0d9488",
            borderRadius: 3,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `Within 30 min: ${Number(ctx.parsed.x).toFixed(2)}%`,
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: "Population Within 30 Min (%)" },
          },
          y: {
            ticks: { autoSkip: false, font: { size: 11 } },
            grid: { display: false },
          },
        },
      },
    });

    charts.over60 = new Chart(canvas60, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Over 60 Minutes (%)",
            data: subset.map((r) => r.pct_pop_over_60min),
            backgroundColor: "#dc2626",
            borderRadius: 3,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `Over 60 min: ${Number(ctx.parsed.x).toFixed(2)}%`,
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: "Population Over 60 Min (%)" },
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
   * C (cont.). Render Sortable & Filterable County Table
   */
  function renderCountyTable() {
    const tbody = document.getElementById("county-table-body");
    const subtitle = document.getElementById("county-table-subtitle");
    if (!tbody) return;

    const query = state.searchQuery.trim().toLowerCase();
    const filtered = state.counties.filter((r) => r.county.toLowerCase().includes(query));

    const sorters = {
      tt_desc: (a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min,
      tt_asc: (a, b) => a.pop_weighted_tt_any_min - b.pop_weighted_tt_any_min,
      over60_desc: (a, b) => b.pct_pop_over_60min - a.pct_pop_over_60min,
      within30_desc: (a, b) => b.pct_pop_within_30min - a.pct_pop_within_30min,
      within30_asc: (a, b) => a.pct_pop_within_30min - b.pct_pop_within_30min,
      pop_desc: (a, b) => b.total_pop - a.total_pop,
      name_asc: (a, b) => a.county.localeCompare(b.county),
    };

    filtered.sort(sorters[state.sortOrder] || sorters.tt_desc);

    if (subtitle) {
      subtitle.textContent = `Showing ${filtered.length} of ${state.counties.length} validated counties from /counties`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center;padding:1.25rem;color:var(--text-muted);">
            No counties match "${Utils.escapeHtml(state.searchQuery)}".
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map(
        (r, index) => `
        <tr>
          <td>${index + 1}</td>
          <td><strong>${Utils.escapeHtml(r.county)}</strong></td>
          <td>${Utils.formatInteger(r.total_pop)}</td>
          <td>${r.pop_weighted_tt_any_min.toFixed(2)} min</td>
          <td>${r.pct_pop_within_30min.toFixed(2)}%</td>
          <td>${r.pct_pop_over_60min.toFixed(2)}%</td>
        </tr>
      `
      )
      .join("");
  }

  /**
   * E. Render Evidence-Based National Accessibility Interpretation & Methodology Caveats
   */
  function renderNationalNarrative(overview, counties) {
    const container = document.getElementById("national-narrative-content");
    if (!container) return;

    const totalPop = Utils.toNumber(overview.total_population);
    const countiesCovered = Utils.toNumber(overview.counties_covered);
    const weightedTt = Utils.toNumber(overview.weighted_average_travel_time_min);
    const distCheck = validateTravelDistribution(overview);

    const byTt = [...counties].sort((a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min);
    const topThreeLongest = byTt.slice(0, 3);
    const shortestCounty = byTt[byTt.length - 1];

    const byOver60 = [...counties].sort((a, b) => b.pct_pop_over_60min - a.pct_pop_over_60min);
    const highestOver60 = byOver60[0];

    const distSentence = distCheck.valid
      ? `An estimated <strong>${distCheck.within30.toFixed(2)}%</strong> of the population resides within 30 minutes of a mapped facility, <strong>${distCheck.between30And60.toFixed(2)}%</strong> (derived) is within 30–60 minutes, and <strong>${distCheck.over60.toFixed(2)}%</strong> experiences journeys exceeding 60 minutes.`
      : `Travel-time threshold shares could not be summarized due to a data validation discrepancy.`;

    const longestListText = topThreeLongest
      .map((c) => `${Utils.escapeHtml(c.county)} (${c.pop_weighted_tt_any_min.toFixed(2)} min)`)
      .join(", ");

    container.innerHTML = `
      <div class="narrative-grid">
        <div class="narrative-block">
          <h4>1. National Travel-Time Patterns &amp; County Access Challenges</h4>
          <p>
            Across a modelled population of <strong>${Utils.formatInteger(totalPop)}</strong> across
            <strong>${Utils.formatInteger(countiesCovered)}</strong> counties, the national population-weighted
            average road-network travel time to the nearest mapped healthcare facility is
            <strong>${weightedTt !== null ? weightedTt.toFixed(2) + " minutes" : "N/A"}</strong>.
            ${distSentence}
          </p>
          <p>
            County-level comparisons reveal substantial geographical disparities: population-weighted travel
            time spans from <strong>${shortestCounty.pop_weighted_tt_any_min.toFixed(2)} minutes</strong> in
            <strong>${Utils.escapeHtml(shortestCounty.county)}</strong> to a peak of
            <strong>${topThreeLongest[0].pop_weighted_tt_any_min.toFixed(2)} minutes</strong> in
            <strong>${Utils.escapeHtml(topThreeLongest[0].county)}</strong>. The longest average travel
            times occur in ${longestListText}, while <strong>${Utils.escapeHtml(highestOver60.county)}</strong>
            records the highest proportion of residents over 60 minutes from a facility
            (<strong>${highestOver60.pct_pop_over_60min.toFixed(2)}%</strong>).
          </p>
        </div>

        <div class="narrative-block">
          <h4>2. Role of MCLP Scenarios &amp; Analytical Limitations</h4>
          <p>
            Quantifying where populations face long travel times enables the Ministry of Health and county
            governments to target spatial accessibility investments. In subsequent planning modules,
            <strong>Maximum Covering Location Problem (MCLP)</strong> optimization evaluates where placing
            a fixed budget of additional facilities from candidate demand cells maximizes newly covered
            population within 30-, 45-, or 60-minute thresholds.
          </p>
          <p class="scope-caveat">
            <strong>Methodological &amp; Scope Limitations:</strong> Baseline accessibility measures physical
            road-network travel time to OpenStreetMap facility points, whereas MCLP candidate-site coverage
            models reach using <em>Euclidean distance</em> at an assumed <em>25 km/h effective access speed</em>.
            These indicators reflect spatial proximity only and do not measure healthcare service quality,
            staffing levels, facility capacity, affordability, clinical outcomes, or actual patient journeys.
          </p>
        </div>
      </div>
    `;
  }

  function bindDashboardControls() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("spectrum-metric-select")?.addEventListener("change", (e) => {
      state.spectrumMetric = e.target.value;
      renderCountySpectrumChart();
    });

    document.getElementById("chart-view-mode")?.addEventListener("change", (e) => {
      state.chartScope = e.target.value;
      renderCountyComparisonCharts();
    });

    document.getElementById("county-search-input")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderCountyTable();
    });

    document.getElementById("county-sort-select")?.addEventListener("change", (e) => {
      state.sortOrder = e.target.value;
      renderCountyTable();
    });
  }

  async function loadNationalOverview(bypassCache = false) {
    const stateEl = document.getElementById("overview-state");
    const dashboardEl = document.getElementById("overview-dashboard");
    const provEl = document.getElementById("overview-provenance");

    destroyAllCharts();
    if (dashboardEl) dashboardEl.hidden = true;
    Utils.renderLoadingState(
      stateEl,
      "Retrieving national baseline summary (/overview) and all 47 county records (/counties)..."
    );

    try {
      const [overviewRes, countiesRes] = await Promise.all([
        API.getOverview({ bypassCache }),
        API.getCounties({ bypassCache }),
      ]);

      if (!overviewRes || !overviewRes.data || typeof overviewRes.data !== "object") {
        throw new API.ApiServiceError("Received malformed or empty /overview payload.", {
          errorType: "INVALID_JSON",
          endpoint: "/overview",
        });
      }

      const countyValidation = validateAndNormalizeCounties(countiesRes?.data);
      if (!countyValidation.valid) {
        throw new API.ApiServiceError(countyValidation.reason, {
          errorType: "DATA_VALIDATION",
          endpoint: "/counties",
        });
      }

      state.overview = overviewRes.data;
      state.counties = countyValidation.counties;

      const combinedSource =
        overviewRes.meta.source === "live" && countiesRes.meta.source === "live" ? "live" : "cache";
      const retrievedAt =
        overviewRes.meta.retrievedAt <= countiesRes.meta.retrievedAt
          ? overviewRes.meta.retrievedAt
          : countiesRes.meta.retrievedAt;

      Utils.renderDataProvenanceBar(
        provEl,
        {
          source: combinedSource,
          retrievedAt,
          endpoint: "/overview & /counties",
        },
        () => loadNationalOverview(true)
      );

      if (stateEl) stateEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = false;

      renderKpiCards(state.overview);
      renderCountySpectrumChart();
      renderTravelDistribution(state.overview);
      renderCountyComparisonCharts();
      renderCountyTable();
      renderNationalNarrative(state.overview, state.counties);
    } catch (err) {
      if (provEl) provEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = true;
      Utils.renderErrorState(
        stateEl,
        "Unable to Load National Overview Dashboard",
        err.message || "An unexpected error occurred while retrieving accessibility data.",
        () => loadNationalOverview(true),
        err.errorType || "API_ERROR"
      );
    }
  }

  window.HealthAccessPages = window.HealthAccessPages || {};
  window.HealthAccessPages.overview = function initOverviewPage() {
    bindDashboardControls();
    loadNationalOverview(false);
  };
})();