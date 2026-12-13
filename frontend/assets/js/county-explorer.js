/**
 * Module 03 — County Explorer Controller
 * - Reuses window.HealthAccessAPI and window.HealthAccessUtils exclusively.
 * - Integrates GET /counties, GET /overview, and GET /accessibility/{county}.
 * - Computes transparent, directionally accurate rankings across all 47 counties.
 * - Validates travel-time band sums without silent clamping and flags any discrepancy.
 * - Destroys Chart.js instances prior to recreation and prevents duplicate listeners.
 */
(function () {
  "use strict";

  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const charts = {
    distribution: null,
    ttCompare: null,
    pctCompare: null,
  };

  const state = {
    overview: null,
    counties: [],
    selectedCounty: "",
    activeRecord: null,
    dropdownFilter: "",
    tableSearch: "",
    tableSort: "tt_desc",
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

  function formatOptionalMetric(value, decimals = 2, suffix = "") {
    const num = Utils.toNumber(value);
    return num === null ? "Not available" : `${num.toFixed(decimals)}${suffix}`;
  }

  /**
   * Normalize and validate county list from GET /counties.
   */
  function normalizeCountyRecords(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return { valid: false, reason: "The /counties endpoint returned no county records." };
    }

    const seen = new Set();
    const rows = [];

    for (let i = 0; i < rawList.length; i += 1) {
      const r = rawList[i];
      if (!r || typeof r !== "object") continue;

      const name = r.county !== undefined && r.county !== null ? String(r.county).trim() : "";
      if (!name) continue;

      const norm = Utils.normalizeCountyName(name);
      if (seen.has(norm)) {
        return { valid: false, reason: `Duplicate county entry detected in /counties: "${name}".` };
      }
      seen.add(norm);

      rows.push({
        county: name,
        normName: norm,
        total_pop: Utils.toNumber(r.total_pop),
        pop_weighted_tt_any_min: Utils.toNumber(r.pop_weighted_tt_any_min),
        pct_pop_within_30min: Utils.toNumber(r.pct_pop_within_30min),
        pct_pop_30_to_60min: Utils.toNumber(r.pct_pop_30_to_60min),
        pct_pop_over_60min: Utils.toNumber(r.pct_pop_over_60min),
        pct_pop_unreachable: Utils.toNumber(r.pct_pop_unreachable),
        pct_pop_not_within_60min: Utils.toNumber(r.pct_pop_not_within_60min),
        pct_pop_hospital_within_60min: Utils.toNumber(r.pct_pop_hospital_within_60min),
        pct_pop_hospital_unreachable: Utils.toNumber(r.pct_pop_hospital_unreachable),
      });
    }

    if (rows.length === 0) {
      return { valid: false, reason: "No valid county records could be parsed from /counties." };
    }

    return { valid: true, counties: rows };
  }

  /**
   * Populate searchable county dropdown.
   */
  function renderCountyDropdown() {
    const select = document.getElementById("ce-county-select");
    if (!select) return;

    const query = state.dropdownFilter.trim().toLowerCase();
    const sorted = [...state.counties].sort((a, b) => a.county.localeCompare(b.county));
    const filtered = query
      ? sorted.filter((c) => c.county.toLowerCase().includes(query))
      : sorted;

    if (filtered.length === 0) {
      select.innerHTML = `<option value="">No counties match "${Utils.escapeHtml(state.dropdownFilter)}"</option>`;
      return;
    }

    select.innerHTML = filtered
      .map(
        (c) =>
          `<option value="${Utils.escapeHtml(c.county)}">${Utils.escapeHtml(c.county)}</option>`
      )
      .join("");

    // Keep current selection visible in dropdown if present in filtered options
    const hasSelected = filtered.some(
      (c) => Utils.normalizeCountyName(c.county) === Utils.normalizeCountyName(state.selectedCounty)
    );
    if (hasSelected) {
      select.value = state.selectedCounty;
    }
  }

  /**
   * C. Render Eight County KPI Cards (never substituting missing values with zero)
   */
  function renderCountyKpis(record) {
    const grid = document.getElementById("ce-kpi-grid");
    if (!grid) return;

    const totalPop = Utils.toNumber(record.total_pop);
    const weightedTt = Utils.toNumber(record.pop_weighted_tt_any_min);
    const within30 = Utils.toNumber(record.pct_pop_within_30min);
    const between30And60 = Utils.toNumber(record.pct_pop_30_to_60min);
    const over60 = Utils.toNumber(record.pct_pop_over_60min);
    const unreachable = Utils.toNumber(record.pct_pop_unreachable);
    const hospWithin60 = Utils.toNumber(record.pct_pop_hospital_within_60min);
    const hospUnreachable = Utils.toNumber(record.pct_pop_hospital_unreachable);

    // Derive population without hospital access within 60 minutes when pct_pop_hospital_within_60min is valid
    const hospNotWithin60 =
      hospWithin60 !== null && hospWithin60 >= 0 && hospWithin60 <= 100
        ? Number((100 - hospWithin60).toFixed(2))
        : null;

    const cards = [
      {
        label: "1. Total Modelled Population",
        value: totalPop !== null ? Utils.formatInteger(totalPop) : "Not available",
        subtext: "Calibrated gridded population in county",
        variant: "",
      },
      {
        label: "2. Weighted Avg. Travel Time",
        value: formatOptionalMetric(weightedTt, 2, " min"),
        subtext: "Population-weighted journey to nearest facility",
        variant: weightedTt !== null && weightedTt >= 30 ? "kpi-danger" : "",
      },
      {
        label: "3. Population Within 30 Min",
        value: formatOptionalMetric(within30, 2, "%"),
        subtext: "Timely road-network access (≤30 min)",
        variant: "kpi-teal",
      },
      {
        label: "4. Population 30–60 Min",
        value: formatOptionalMetric(between30And60, 2, "%"),
        subtext: "Intermediate travel-time band (30–60 min)",
        variant: "",
      },
      {
        label: "5. Population Over 60 Min",
        value: formatOptionalMetric(over60, 2, "%"),
        subtext: "Extended travel burden (>60 min)",
        variant: over60 !== null && over60 >= 15 ? "kpi-danger" : "kpi-amber",
      },
      {
        label: "6. Population Unreachable",
        value: formatOptionalMetric(unreachable, 2, "%"),
        subtext: "Disconnected from mapped road network",
        variant: unreachable !== null && unreachable > 0 ? "kpi-danger" : "kpi-teal",
      },
      {
        label: "7. Hospital Within 60 Min",
        value: formatOptionalMetric(hospWithin60, 2, "%"),
        subtext: "Residents within 60 min of a hospital",
        variant: "kpi-teal",
      },
      {
        label: "8. Without Hospital ≤60 Min",
        value: hospNotWithin60 !== null ? `${hospNotWithin60.toFixed(2)}%` : "Not available",
        subtext:
          hospUnreachable !== null
            ? `Derived (100 - ≤60m); network unreachable: ${hospUnreachable.toFixed(2)}%`
            : "Derived from pct_pop_hospital_within_60min",
        variant: hospNotWithin60 !== null && hospNotWithin60 >= 20 ? "kpi-amber" : "",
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
   * F. Compute and Render Exact Ordinal Rankings Among All 47 Counties
   * Rank #1 always represents strongest accessibility; Rank #N represents greatest access challenge.
   */
  function computeMetricRank(countyNormName, metricKey, higherMeansBetter) {
    const valid = state.counties.filter((c) => Utils.toNumber(c[metricKey]) !== null);
    if (valid.length === 0) return null;

    const sorted = [...valid].sort((a, b) =>
      higherMeansBetter ? b[metricKey] - a[metricKey] : a[metricKey] - b[metricKey]
    );

    const idx = sorted.findIndex((c) => c.normName === countyNormName);
    if (idx === -1) return null;

    return {
      rank: idx + 1,
      total: sorted.length,
      bestCounty: sorted[0].county,
      bestValue: sorted[0][metricKey],
      worstCounty: sorted[sorted.length - 1].county,
      worstValue: sorted[sorted.length - 1][metricKey],
    };
  }

  function renderCountyRankings(record) {
    const container = document.getElementById("ce-rank-grid");
    if (!container) return;

    const norm = Utils.normalizeCountyName(record.county);

    const rankSpecs = [
      {
        title: "Weighted Travel Time Rank",
        directionRule: "Shorter travel time = stronger access (#1 shortest, #47 longest)",
        unit: " min",
        value: Utils.toNumber(record.pop_weighted_tt_any_min),
        rankInfo: computeMetricRank(norm, "pop_weighted_tt_any_min", false),
      },
      {
        title: "Within 30-Min Coverage Rank",
        directionRule: "Higher 30-min share = stronger access (#1 highest, #47 lowest)",
        unit: "%",
        value: Utils.toNumber(record.pct_pop_within_30min),
        rankInfo: computeMetricRank(norm, "pct_pop_within_30min", true),
      },
      {
        title: "Over 60-Min Burden Rank",
        directionRule: "Lower >60-min share = stronger access (#1 lowest share, #47 highest share)",
        unit: "%",
        value: Utils.toNumber(record.pct_pop_over_60min),
        rankInfo: computeMetricRank(norm, "pct_pop_over_60min", false),
      },
    ];

    container.innerHTML = rankSpecs
      .map((item) => {
        if (!item.rankInfo || item.value === null) {
          return `
            <div class="ce-rank-card">
              <div class="ce-rank-title">${Utils.escapeHtml(item.title)}</div>
              <div class="ce-rank-badge">Rank unavailable</div>
              <p class="ce-rank-meta">${Utils.escapeHtml(item.directionRule)}</p>
            </div>
          `;
        }

        const { rank, total, bestCounty, bestValue, worstCounty, worstValue } = item.rankInfo;
        const badgeTone =
          rank <= 12 ? "ce-rank-good" : rank >= total - 11 ? "ce-rank-challenge" : "ce-rank-mid";

        return `
          <div class="ce-rank-card">
            <div class="ce-rank-top">
              <span class="ce-rank-title">${Utils.escapeHtml(item.title)}</span>
              <span class="ce-rank-badge ${badgeTone}">#${rank} of ${total}</span>
            </div>
            <div class="ce-rank-val">
              County Value: <strong>${item.value.toFixed(2)}${Utils.escapeHtml(item.unit)}</strong>
            </div>
            <div class="ce-rank-rule">${Utils.escapeHtml(item.directionRule)}</div>
            <div class="ce-rank-extremes">
              <span>#1 Best: ${Utils.escapeHtml(bestCounty)} (${bestValue.toFixed(2)}${item.unit})</span>
              <span>#${total} Highest Challenge: ${Utils.escapeHtml(worstCounty)} (${worstValue.toFixed(2)}${item.unit})</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  /**
   * D. Render Selected County Travel-Time Distribution
   * Uses actual API fields without silent clamping; flags any sum discrepancy > 0.5%.
   */
  function renderCountyTravelDistribution(record) {
    const discrepancyEl = document.getElementById("ce-dist-discrepancy");
    const breakdownEl = document.getElementById("ce-dist-breakdown");
    const canvas = document.getElementById("ce-distribution-chart");

    destroyChart("distribution");

    const within30 = Utils.toNumber(record.pct_pop_within_30min);
    const between30And60 = Utils.toNumber(record.pct_pop_30_to_60min);
    const over60 = Utils.toNumber(record.pct_pop_over_60min);
    const unreachable = Utils.toNumber(record.pct_pop_unreachable);

    if (within30 === null || between30And60 === null || over60 === null) {
      if (discrepancyEl) {
        Utils.renderErrorState(
          discrepancyEl,
          "Incomplete Travel-Time Band Data",
          "One or more travel-time band percentages (≤30 min, 30–60 min, >60 min) are missing for this county."
        );
      }
      if (breakdownEl) breakdownEl.innerHTML = "";
      return;
    }

    const sumThreeBands = Number((within30 + between30And60 + over60).toFixed(2));
    const diffFrom100 = Math.abs(sumThreeBands - 100);

    if (discrepancyEl) {
      if (diffFrom100 > 0.5) {
        const unreachNote =
          unreachable !== null && unreachable > 0
            ? ` Note: ${unreachable.toFixed(2)}% of the population is recorded as unreachable on the road network.`
            : "";
        discrepancyEl.innerHTML = `
          <div class="callout callout-warning" role="status">
            <strong>Distribution Sum Notice:</strong> The three returned travel-time bands sum to
            <strong>${sumThreeBands.toFixed(2)}%</strong> (a ${diffFrom100.toFixed(2)} percentage-point
            difference from 100.00%). Exact API values are displayed below without silent adjustment.${Utils.escapeHtml(unreachNote)}
          </div>
        `;
      } else {
        discrepancyEl.innerHTML = "";
      }
    }

    const bands = [
      { label: "Within 30 minutes", value: within30, color: "#0d9488" },
      { label: "30–60 minutes", value: between30And60, color: "#134074" },
      { label: "Over 60 minutes", value: over60, color: "#dc2626" },
    ];

    if (breakdownEl) {
      breakdownEl.innerHTML = bands
        .map(
          (b) => `
          <div class="breakdown-item">
            <span class="breakdown-dot" style="background-color:${b.color};"></span>
            <span class="breakdown-label">${Utils.escapeHtml(b.label)}</span>
            <span class="breakdown-meta">API field</span>
            <strong class="breakdown-val">${b.value.toFixed(2)}%</strong>
          </div>
        `
        )
        .join("");
    }

    if (!canvas || typeof Chart === "undefined") return;

    charts.distribution = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: bands.map((b) => b.label),
        datasets: [
          {
            data: bands.map((b) => b.value),
            backgroundColor: bands.map((b) => b.color),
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
   * E. Render County vs. National Baseline Comparison Charts
   */
  function renderCountyVsNationalCharts(record) {
    const ttCanvas = document.getElementById("ce-tt-compare-chart");
    const pctCanvas = document.getElementById("ce-pct-compare-chart");

    destroyChart("ttCompare");
    destroyChart("pctCompare");

    if (typeof Chart === "undefined" || !state.overview) return;

    const countyName = record.county;
    const countyTt = Utils.toNumber(record.pop_weighted_tt_any_min);
    const natTt = Utils.toNumber(state.overview.weighted_average_travel_time_min);

    if (ttCanvas && countyTt !== null && natTt !== null) {
      charts.ttCompare = new Chart(ttCanvas, {
        type: "bar",
        data: {
          labels: [countyName, "National Baseline"],
          datasets: [
            {
              label: "Weighted Travel Time (min)",
              data: [countyTt, natTt],
              backgroundColor: ["#134074", "#64748b"],
              borderRadius: 4,
              maxBarThickness: 54,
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
                label: (ctx) => `${ctx.label}: ${Number(ctx.parsed.y).toFixed(2)} min`,
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              title: { display: true, text: "Minutes" },
            },
            x: { grid: { display: false } },
          },
        },
      });
    }

    const countyWithin30 = Utils.toNumber(record.pct_pop_within_30min);
    const natWithin30 = Utils.toNumber(state.overview.population_within_30_minutes_pct);
    const countyOver60 = Utils.toNumber(record.pct_pop_over_60min);
    const natOver60 = Utils.toNumber(state.overview.population_over_60_minutes_pct);

    if (
      pctCanvas &&
      countyWithin30 !== null &&
      natWithin30 !== null &&
      countyOver60 !== null &&
      natOver60 !== null
    ) {
      charts.pctCompare = new Chart(pctCanvas, {
        type: "bar",
        data: {
          labels: ["Within 30 Min (%)", "Over 60 Min (%)"],
          datasets: [
            {
              label: countyName,
              data: [countyWithin30, countyOver60],
              backgroundColor: "#0d9488",
              borderRadius: 4,
            },
            {
              label: "National Baseline",
              data: [natWithin30, natOver60],
              backgroundColor: "#64748b",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              position: "bottom",
              labels: { usePointStyle: true, padding: 12 },
            },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${Number(ctx.parsed.y).toFixed(2)}%`,
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              max: 100,
              title: { display: true, text: "% of Population" },
            },
            x: { grid: { display: false } },
          },
        },
      });
    }
  }

  /**
   * G. Render Interactive 47-County Comparison Table
   */
  function renderAllCountiesTable() {
    const tbody = document.getElementById("ce-table-body");
    const subtitle = document.getElementById("ce-table-subtitle");
    if (!tbody) return;

    const query = state.tableSearch.trim().toLowerCase();
    const filtered = state.counties.filter((c) => c.county.toLowerCase().includes(query));

    const sorters = {
      tt_desc: (a, b) => (b.pop_weighted_tt_any_min ?? -1) - (a.pop_weighted_tt_any_min ?? -1),
      tt_asc: (a, b) => (a.pop_weighted_tt_any_min ?? 1e9) - (b.pop_weighted_tt_any_min ?? 1e9),
      within30_desc: (a, b) => (b.pct_pop_within_30min ?? -1) - (a.pct_pop_within_30min ?? -1),
      within30_asc: (a, b) => (a.pct_pop_within_30min ?? 1e9) - (b.pct_pop_within_30min ?? 1e9),
      over60_desc: (a, b) => (b.pct_pop_over_60min ?? -1) - (a.pct_pop_over_60min ?? -1),
      pop_desc: (a, b) => (b.total_pop ?? -1) - (a.total_pop ?? -1),
      name_asc: (a, b) => a.county.localeCompare(b.county),
    };

    filtered.sort(sorters[state.tableSort] || sorters.tt_desc);

    if (subtitle) {
      subtitle.textContent = `Showing ${filtered.length} of ${state.counties.length} counties — click any row to inspect that county`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center;padding:1.25rem;color:var(--text-muted);">
            No counties match "${Utils.escapeHtml(state.tableSearch)}".
          </td>
        </tr>
      `;
      return;
    }

    const activeNorm = Utils.normalizeCountyName(state.selectedCounty);

    tbody.innerHTML = filtered
      .map((r, index) => {
        const isSelected = r.normName === activeNorm;
        return `
          <tr
            class="${isSelected ? "ce-row-selected" : ""}"
            data-county-name="${Utils.escapeHtml(r.county)}"
            tabindex="0"
            role="button"
            aria-label="Inspect ${Utils.escapeHtml(r.county)} County"
          >
            <td>${index + 1}</td>
            <td><strong>${Utils.escapeHtml(r.county)}</strong></td>
            <td>${r.total_pop !== null ? Utils.formatInteger(r.total_pop) : "N/A"}</td>
            <td>${formatOptionalMetric(r.pop_weighted_tt_any_min, 2, " min")}</td>
            <td>${formatOptionalMetric(r.pct_pop_within_30min, 2, "%")}</td>
            <td>${formatOptionalMetric(r.pct_pop_30_to_60min, 2, "%")}</td>
            <td>${formatOptionalMetric(r.pct_pop_over_60min, 2, "%")}</td>
            <td>${formatOptionalMetric(r.pct_pop_hospital_within_60min, 2, "%")}</td>
          </tr>
        `;
      })
      .join("");
  }

  /**
   * B. Load Individual County Profile via GET /accessibility/{county}
   */
  async function loadCountyProfile(countyName, { bypassCache = false, scrollToTop = false } = {}) {
    if (!countyName) return;
    state.selectedCounty = countyName;

    const headingEl = document.getElementById("ce-selected-county-heading");
    const countyStateEl = document.getElementById("ce-county-state");
    const countyProvEl = document.getElementById("ce-county-detail-provenance");
    const countyBodyEl = document.getElementById("ce-county-body");
    const selectEl = document.getElementById("ce-county-select");

    if (headingEl) headingEl.textContent = `${countyName} County`;
    if (selectEl && selectEl.value !== countyName) {
      selectEl.value = countyName;
    }

    renderAllCountiesTable();

    if (scrollToTop) {
      document.querySelector(".ce-selector-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    destroyAllCharts();
    if (countyBodyEl) countyBodyEl.hidden = true;
    Utils.renderLoadingState(
      countyStateEl,
      `Fetching individual accessibility profile from /accessibility/${countyName}...`
    );

    try {
      const { data, meta } = await API.getCountyAccessibility(countyName, { bypassCache });

      if (!data || typeof data !== "object" || !data.county) {
        throw new API.ApiServiceError(
          `Received malformed accessibility record for ${countyName}.`,
          { errorType: "INVALID_JSON", endpoint: `/accessibility/${countyName}` }
        );
      }

      state.activeRecord = data;
      if (headingEl) headingEl.textContent = `${data.county} County`;

      if (countyProvEl) {
        Utils.renderDataProvenanceBar(countyProvEl, meta, () =>
          loadCountyProfile(countyName, { bypassCache: true })
        );
      }

      if (countyStateEl) countyStateEl.innerHTML = "";
      if (countyBodyEl) countyBodyEl.hidden = false;

      renderCountyKpis(data);
      renderCountyRankings(data);
      renderCountyTravelDistribution(data);
      renderCountyVsNationalCharts(data);
    } catch (err) {
      if (countyProvEl) countyProvEl.innerHTML = "";
      if (countyBodyEl) countyBodyEl.hidden = true;
      Utils.renderErrorState(
        countyStateEl,
        `Unable to Load ${countyName} County Profile`,
        err.message || "Failed to retrieve individual county accessibility record.",
        () => loadCountyProfile(countyName, { bypassCache: true }),
        err.errorType || "API_ERROR"
      );
    }
  }

  function bindEvents() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("ce-county-filter-input")?.addEventListener("input", (e) => {
      state.dropdownFilter = e.target.value;
      renderCountyDropdown();
    });

    document.getElementById("ce-county-select")?.addEventListener("change", (e) => {
      if (e.target.value) {
        loadCountyProfile(e.target.value, { bypassCache: false });
      }
    });

    document.getElementById("ce-table-search")?.addEventListener("input", (e) => {
      state.tableSearch = e.target.value;
      renderAllCountiesTable();
    });

    document.getElementById("ce-table-sort")?.addEventListener("change", (e) => {
      state.tableSort = e.target.value;
      renderAllCountiesTable();
    });

    // Event delegation for clicking or pressing Enter on table rows
    const tbody = document.getElementById("ce-table-body");
    if (tbody) {
      tbody.addEventListener("click", (e) => {
        const row = e.target.closest("tr[data-county-name]");
        if (row && row.dataset.countyName) {
          loadCountyProfile(row.dataset.countyName, { bypassCache: false, scrollToTop: true });
        }
      });

      tbody.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const row = e.target.closest("tr[data-county-name]");
          if (row && row.dataset.countyName) {
            e.preventDefault();
            loadCountyProfile(row.dataset.countyName, { bypassCache: false, scrollToTop: true });
          }
        }
      });
    }
  }

  async function initCountyExplorerPage(bypassCache = false) {
    const globalStateEl = document.getElementById("ce-global-state");
    const dashboardEl = document.getElementById("ce-dashboard");
    const provEl = document.getElementById("ce-provenance");

    destroyAllCharts();
    if (dashboardEl) dashboardEl.hidden = true;
    Utils.renderLoadingState(
      globalStateEl,
      "Loading all 47 county records (/counties) and national baseline (/overview)..."
    );

    try {
      const [countiesRes, overviewRes] = await Promise.all([
        API.getCounties({ bypassCache }),
        API.getOverview({ bypassCache }),
      ]);

      const normalized = normalizeCountyRecords(countiesRes?.data);
      if (!normalized.valid) {
        throw new API.ApiServiceError(normalized.reason, {
          errorType: "DATA_VALIDATION",
          endpoint: "/counties",
        });
      }

      if (!overviewRes || !overviewRes.data || typeof overviewRes.data !== "object") {
        throw new API.ApiServiceError("Malformed national baseline payload from /overview.", {
          errorType: "INVALID_JSON",
          endpoint: "/overview",
        });
      }

      state.counties = normalized.counties;
      state.overview = overviewRes.data;

      // Default to the county with the longest weighted travel time if none selected yet
      if (!state.selectedCounty) {
        const byLongestTt = [...state.counties]
          .filter((c) => c.pop_weighted_tt_any_min !== null)
          .sort((a, b) => b.pop_weighted_tt_any_min - a.pop_weighted_tt_any_min);
        state.selectedCounty = byLongestTt[0]
          ? byLongestTt[0].county
          : state.counties[0].county;
      }

      const combinedSource =
        countiesRes.meta.source === "live" && overviewRes.meta.source === "live" ? "live" : "cache";
      const retrievedAt =
        countiesRes.meta.retrievedAt <= overviewRes.meta.retrievedAt
          ? countiesRes.meta.retrievedAt
          : overviewRes.meta.retrievedAt;

      Utils.renderDataProvenanceBar(
        provEl,
        {
          source: combinedSource,
          retrievedAt,
          endpoint: "/counties & /overview",
        },
        () => initCountyExplorerPage(true)
      );

      if (globalStateEl) globalStateEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = false;

      renderCountyDropdown();
      renderAllCountiesTable();
      await loadCountyProfile(state.selectedCounty, { bypassCache });
    } catch (err) {
      if (provEl) provEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = true;
      Utils.renderErrorState(
        globalStateEl,
        "Unable to Load County Explorer",
        err.message || "Failed to load county and national baseline datasets.",
        () => initCountyExplorerPage(true),
        err.errorType || "API_ERROR"
      );
    }
  }

  window.HealthAccessPages = window.HealthAccessPages || {};
  window.HealthAccessPages["county-explorer"] = function startCountyExplorer() {
    bindEvents();
    initCountyExplorerPage(false);
  };
})();