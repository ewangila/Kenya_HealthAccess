/**
 * Module 04 — MCLP Scenario Comparison Controller
 * - Reuses window.HealthAccessAPI and window.HealthAccessUtils exclusively.
 * - Integrates GET /scenarios, GET /scenario-comparison?threshold_min=..., and GET /metadata.
 * - Supports both baseline scenarios (budget_p = 0) and MCLP optimized scenarios (budget_p > 0)
 *   without fabricating optimized results for baseline rows.
 * - Strictly distinguishes road-network baseline coverage from Euclidean (25 km/h) MCLP optimization.
 * - Computes incremental marginal coverage gains strictly from consecutive available budget tiers.
 * - Destroys Chart.js instances prior to recreation and prevents duplicate event listeners.
 */
(function () {
  "use strict";

  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const charts = {
    baselineVsOpt: null,
    budgetImpact: null,
    thresholdCompare: null,
  };

  const state = {
    allScenarios: [],
    thresholdComparisonRows: [],
    metadata: null,
    selectedThreshold: 30,
    selectedBudget: 25,
    tableSearch: "",
    tableSort: "default",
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

  function formatMetric(value, decimals = 2, suffix = "") {
    const num = Utils.toNumber(value);
    return num === null ? "Not available" : `${num.toFixed(decimals)}${suffix}`;
  }

  function isBaselineScenario(record) {
    return Number(record.budget_p) === 0;
  }

  /**
   * Normalize records returned by /scenarios or /scenario-comparison.
   */
  function normalizeScenarioRows(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) return [];
    return rawList
      .filter((r) => r && typeof r === "object")
      .map((r) => ({
        scenario_id: r.scenario_id ? String(r.scenario_id).trim() : "",
        scenario: r.scenario ? String(r.scenario).trim() : "Unnamed Scenario",
        budget_p: Utils.toNumber(r.budget_p),
        threshold_min: Utils.toNumber(r.threshold_min),
        total_population: Utils.toNumber(r.total_population),
        baseline_covered_pop: Utils.toNumber(r.baseline_covered_pop),
        baseline_coverage_pct: Utils.toNumber(r.baseline_coverage_pct),
        optimized_covered_pop: Utils.toNumber(r.optimized_covered_pop),
        optimized_coverage_pct: Utils.toNumber(r.optimized_coverage_pct),
        additional_pop_covered: Utils.toNumber(r.additional_pop_covered),
        coverage_lift_pp: Utils.toNumber(r.coverage_lift_pp),
        remaining_uncovered_pop: Utils.toNumber(r.remaining_uncovered_pop),
      }))
      .filter((r) => r.threshold_min !== null && r.budget_p !== null);
  }

  function findMatchingScenario(rows, thresholdMin, budgetP) {
    return (
      rows.find(
        (r) =>
          Number(r.threshold_min) === Number(thresholdMin) &&
          Number(r.budget_p) === Number(budgetP)
      ) || null
    );
  }

  /**
   * Populate threshold & budget dropdowns strictly from actual API values (including budget_p = 0).
   */
  function syncControlOptions() {
    const thresholdSelect = document.getElementById("sc-threshold-select");
    const budgetSelect = document.getElementById("sc-budget-select");

    const thresholds = Array.from(
      new Set(state.allScenarios.map((r) => r.threshold_min))
    ).sort((a, b) => a - b);

    const budgets = Array.from(
      new Set(state.allScenarios.map((r) => r.budget_p))
    ).sort((a, b) => a - b);

    if (thresholdSelect && thresholds.length > 0) {
      thresholdSelect.innerHTML = thresholds
        .map((t) => `<option value="${t}">${t} Minutes</option>`)
        .join("");
      if (!thresholds.includes(state.selectedThreshold)) {
        state.selectedThreshold = thresholds[0];
      }
      thresholdSelect.value = String(state.selectedThreshold);
    }

    if (budgetSelect && budgets.length > 0) {
      budgetSelect.innerHTML = budgets
        .map((b) =>
          b === 0
            ? `<option value="0">Baseline — 0 New Facilities (p = 0)</option>`
            : `<option value="${b}">${b} Proposed Facilities (p = ${b})</option>`
        )
        .join("");
      if (!budgets.includes(state.selectedBudget)) {
        state.selectedBudget = budgets.includes(25) ? 25 : budgets[0];
      }
      budgetSelect.value = String(state.selectedBudget);
    }
  }

  /**
   * C. Render Six Key Performance Indicators for the Selected Scenario
   * Handles both baseline (p = 0) and MCLP optimized (p > 0) records accurately.
   */
  function renderScenarioKpis(record) {
    const grid = document.getElementById("sc-kpi-grid");
    if (!grid) return;

    const baseline = isBaselineScenario(record);
    const baselinePct = Utils.toNumber(record.baseline_coverage_pct);
    const optimizedPct = Utils.toNumber(record.optimized_coverage_pct);
    const addPop = Utils.toNumber(record.additional_pop_covered);
    const liftPp = Utils.toNumber(record.coverage_lift_pp);
    const budgetP = Utils.toNumber(record.budget_p);
    const thresholdMin = Utils.toNumber(record.threshold_min);

    const cards = [
      {
        label: "1. Baseline Coverage (%)",
        value: formatMetric(baselinePct, 2, "%"),
        subtext:
          record.baseline_covered_pop !== null
            ? `${Utils.formatInteger(record.baseline_covered_pop)} people (road-network baseline)`
            : "Existing facilities road-network baseline",
        variant: "",
      },
      {
        label: baseline ? "2. Selected Scenario Coverage (%)" : "2. Optimized Coverage (%)",
        value: baseline
          ? `${formatMetric(baselinePct, 2, "%")} (Baseline)`
          : formatMetric(optimizedPct, 2, "%"),
        subtext: baseline
          ? "No new facilities added (baseline scenario selected)"
          : record.optimized_covered_pop !== null
            ? `${Utils.formatInteger(record.optimized_covered_pop)} people (hybrid MCLP scenario)`
            : "Projected coverage with proposed sites",
        variant: baseline ? "" : "kpi-teal",
      },
      {
        label: "3. Additional Population Covered",
        value:
          addPop !== null
            ? addPop === 0
              ? "0 (Baseline)"
              : `+${Utils.formatInteger(addPop)}`
            : "Not available",
        subtext: baseline
          ? "Zero added facilities under baseline scenario"
          : "Newly covered residents vs. baseline",
        variant: baseline ? "" : "kpi-teal",
      },
      {
        label: "4. Percentage-Point Improvement",
        value:
          liftPp !== null
            ? liftPp === 0
              ? "0.00 pp (Baseline)"
              : `+${liftPp.toFixed(2)} pp`
            : "Not available",
        subtext: "Absolute percentage-point lift (coverage_lift_pp)",
        variant: baseline ? "" : "kpi-teal",
      },
      {
        label: "5. Proposed Facility Budget",
        value:
          budgetP !== null
            ? budgetP === 0
              ? "0 sites (Baseline)"
              : `${Utils.formatInteger(budgetP)} sites`
            : "Not available",
        subtext: baseline
          ? "Existing facility network only (budget_p = 0)"
          : "Candidate locations selected (budget_p)",
        variant: "",
      },
      {
        label: "6. Travel-Time Threshold",
        value: thresholdMin !== null ? `${thresholdMin} min` : "Not available",
        subtext: "Scenario catchment threshold (threshold_min)",
        variant: "",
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
   * D. Render Baseline vs. Selected Scenario Coverage Comparison Chart
   * When budget_p = 0 is selected, displays the baseline bar without fabricating an optimized bar.
   */
  function renderBaselineVsOptimizedChart(record) {
    const wrapperEl = document.getElementById("sc-bvo-chart-wrapper");
    const canvas = document.getElementById("sc-baseline-vs-opt-chart");
    const titleEl = document.getElementById("sc-bvo-title");
    const subtitleEl = document.getElementById("sc-bvo-subtitle");
    const captionEl = document.getElementById("sc-bvo-caption");
    if (!wrapperEl || !canvas) return;

    destroyChart("baselineVsOpt");

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        wrapperEl,
        "Chart Library Unavailable",
        "Chart.js could not be loaded from the CDN."
      );
      return;
    }

    const baseline = isBaselineScenario(record);
    const basePct = Utils.toNumber(record.baseline_coverage_pct);
    const optPct = Utils.toNumber(record.optimized_coverage_pct);

    if (basePct === null || (!baseline && optPct === null)) {
      Utils.renderEmptyState(
        wrapperEl,
        "Incomplete Coverage Fields",
        "Required coverage percentages are missing for this scenario."
      );
      return;
    }

    if (titleEl) {
      titleEl.textContent = baseline
        ? "Existing-Facility Baseline Coverage"
        : "Baseline vs. Optimized Population Coverage";
    }

    if (subtitleEl) {
      subtitleEl.textContent = baseline
        ? `Threshold: ${record.threshold_min} min · Baseline Scenario (p = 0 new facilities)`
        : `Threshold: ${record.threshold_min} min · Budget: p = ${record.budget_p} proposed facilities`;
    }

    if (captionEl) {
      const remPopText =
        record.remaining_uncovered_pop !== null
          ? baseline
            ? ` Population remaining outside the existing road-network baseline: ${Utils.formatInteger(record.remaining_uncovered_pop)}.`
            : ` Population remaining outside the modelled coverage under the selected hybrid scenario (Euclidean distance at 25 km/h): ${Utils.formatInteger(record.remaining_uncovered_pop)}.`
          : "";

      captionEl.textContent = baseline
        ? `Baseline (road-network): ${basePct.toFixed(2)}%. No proposed MCLP facilities are added in this baseline scenario.${remPopText}`
        : `Baseline (road-network): ${basePct.toFixed(2)}% vs. MCLP Scenario (Euclidean distance, 25 km/h): ${optPct.toFixed(2)}%.${remPopText}`;
    }

    const labels = baseline
      ? [`Existing-Facility Baseline (T=${record.threshold_min}m, p=0)`]
      : [
          `Baseline (Existing, T=${record.threshold_min}m)`,
          `MCLP Scenario (p=${record.budget_p}, T=${record.threshold_min}m)`,
        ];

    const dataValues = baseline ? [basePct] : [basePct, optPct];
    const barColors = baseline ? ["#64748b"] : ["#64748b", "#0d9488"];

    charts.baselineVsOpt = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Population Coverage (%)",
            data: dataValues,
            backgroundColor: barColors,
            borderRadius: 5,
            maxBarThickness: 72,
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
              label: (ctx) => `Coverage: ${Number(ctx.parsed.y).toFixed(2)}%`,
            },
          },
        },
        scales: {
          y: {
            beginAtZero: true,
            max: 100,
            title: { display: true, text: "Modelled Population Covered (%)" },
          },
          x: {
            grid: { display: false },
          },
        },
      },
    });
  }

  /**
   * E. Render Budget Impact Analysis Chart for the Active Threshold
   */
  function renderBudgetImpactChart() {
    const wrapperEl = document.getElementById("sc-budget-chart-wrapper");
    const canvas = document.getElementById("sc-budget-impact-chart");
    const subtitleEl = document.getElementById("sc-budget-impact-subtitle");
    if (!wrapperEl || !canvas) return;

    destroyChart("budgetImpact");

    if (typeof Chart === "undefined") {
      Utils.renderErrorState(
        wrapperEl,
        "Chart Library Unavailable",
        "Chart.js could not be loaded from the CDN."
      );
      return;
    }

    const rows = [...state.thresholdComparisonRows]
      .filter((r) => r.threshold_min === state.selectedThreshold && r.optimized_coverage_pct !== null)
      .sort((a, b) => a.budget_p - b.budget_p);

    if (rows.length === 0) {
      Utils.renderEmptyState(
        wrapperEl,
        "No Budget Progression Records",
        `No scenario comparison rows were returned for the ${state.selectedThreshold}-minute threshold.`
      );
      return;
    }

    if (subtitleEl) {
      subtitleEl.textContent = `Coverage progression from p = 0 (baseline) to p = ${rows[rows.length - 1].budget_p} at ${state.selectedThreshold}-minute threshold`;
    }

    const labels = rows.map((r) => (r.budget_p === 0 ? "Baseline (p=0)" : `p = ${r.budget_p}`));
    const covValues = rows.map((r) => r.optimized_coverage_pct);
    const addPopValues = rows.map((r) => r.additional_pop_covered ?? 0);

    charts.budgetImpact = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            type: "line",
            label: "Modelled Coverage (%)",
            data: covValues,
            borderColor: "#134074",
            backgroundColor: "#134074",
            borderWidth: 2.5,
            pointRadius: rows.map((r) => (r.budget_p === state.selectedBudget ? 7 : 4.5)),
            pointBackgroundColor: rows.map((r) =>
              r.budget_p === state.selectedBudget ? "#0d9488" : "#134074"
            ),
            tension: 0.2,
            yAxisID: "yPct",
          },
          {
            type: "bar",
            label: "Additional People Covered",
            data: addPopValues,
            backgroundColor: rows.map((r) =>
              r.budget_p === state.selectedBudget ? "#0d9488" : "rgba(13, 148, 136, 0.35)"
            ),
            borderRadius: 4,
            maxBarThickness: 46,
            yAxisID: "yPop",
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
              label: (ctx) => {
                if (ctx.dataset.yAxisID === "yPct") {
                  return `Modelled Coverage: ${Number(ctx.parsed.y).toFixed(2)}%`;
                }
                return `Additional People Covered: +${Utils.formatInteger(ctx.parsed.y)}`;
              },
            },
          },
        },
        scales: {
          yPct: {
            type: "linear",
            position: "left",
            min: Math.max(0, Math.floor(Math.min(...covValues) - 2)),
            max: 100,
            title: { display: true, text: "Population Coverage (%)" },
          },
          yPop: {
            type: "linear",
            position: "right",
            beginAtZero: true,
            grid: { drawOnChartArea: false },
            title: { display: true, text: "Additional People Covered" },
          },
          x: {
            grid: { display: false },
          },
        },
      },
    });
  }

  /**
   * F. Render Multi-Threshold Comparison (30, 45, 60 min) at Selected Budget
   */
  function renderThresholdComparisonChart() {
    const wrapperEl = document.getElementById("sc-threshold-chart-wrapper");
    const canvas = document.getElementById("sc-threshold-compare-chart");
    const subtitleEl = document.getElementById("sc-threshold-compare-subtitle");
    const summaryListEl = document.getElementById("sc-threshold-summary-list");
    if (!wrapperEl || !canvas) return;

    destroyChart("thresholdCompare");

    const thresholds = Array.from(
      new Set(state.allScenarios.map((r) => r.threshold_min))
    ).sort((a, b) => a - b);

    const matchingByThreshold = thresholds
      .map((t) => findMatchingScenario(state.allScenarios, t, state.selectedBudget))
      .filter(Boolean);

    const baselineSelected = Number(state.selectedBudget) === 0;

    if (subtitleEl) {
      subtitleEl.textContent = baselineSelected
        ? "Existing-facility road-network baseline coverage across 30-, 45-, and 60-minute thresholds (p = 0)"
        : `Baseline vs. MCLP scenario coverage across thresholds for budget p = ${state.selectedBudget} proposed facilities`;
    }

    if (summaryListEl) {
      summaryListEl.innerHTML = matchingByThreshold
        .map((r) =>
          baselineSelected
            ? `
            <div class="breakdown-item">
              <span class="breakdown-dot" style="background-color:${
                r.threshold_min === state.selectedThreshold ? "#0d9488" : "#64748b"
              };"></span>
              <span class="breakdown-label">${r.threshold_min}-Minute Threshold (Baseline)</span>
              <span class="breakdown-meta">Existing facilities road-network coverage</span>
              <strong class="breakdown-val">${formatMetric(r.baseline_coverage_pct, 2, "%")}</strong>
            </div>
          `
            : `
            <div class="breakdown-item">
              <span class="breakdown-dot" style="background-color:${
                r.threshold_min === state.selectedThreshold ? "#0d9488" : "#134074"
              };"></span>
              <span class="breakdown-label">${r.threshold_min}-Minute Threshold</span>
              <span class="breakdown-meta">Base: ${formatMetric(r.baseline_coverage_pct, 2, "%")} → Opt: ${formatMetric(r.optimized_coverage_pct, 2, "%")}</span>
              <strong class="breakdown-val">+${formatMetric(r.coverage_lift_pp, 2, " pp")}</strong>
            </div>
          `
        )
        .join("");
    }

    if (typeof Chart === "undefined" || matchingByThreshold.length === 0) return;

    const datasets = baselineSelected
      ? [
          {
            label: "Baseline Coverage (Road Network, %)",
            data: matchingByThreshold.map((r) => r.baseline_coverage_pct),
            backgroundColor: "#64748b",
            borderRadius: 4,
            maxBarThickness: 64,
          },
        ]
      : [
          {
            label: "Baseline Coverage (Road Network, %)",
            data: matchingByThreshold.map((r) => r.baseline_coverage_pct),
            backgroundColor: "#64748b",
            borderRadius: 4,
          },
          {
            label: `MCLP Scenario Coverage (p = ${state.selectedBudget}, %)`,
            data: matchingByThreshold.map((r) => r.optimized_coverage_pct),
            backgroundColor: "#0d9488",
            borderRadius: 4,
          },
        ];

    charts.thresholdCompare = new Chart(canvas, {
      type: "bar",
      data: {
        labels: matchingByThreshold.map((r) => `${r.threshold_min} Minutes`),
        datasets,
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
            title: { display: true, text: "Population Coverage (%)" },
          },
          x: {
            grid: { display: false },
          },
        },
      },
    });
  }

  /**
   * G. Render Searchable & Sortable Scenario Results Table
   */
  function renderScenariosTable() {
    const tbody = document.getElementById("sc-table-body");
    const subtitleEl = document.getElementById("sc-table-subtitle");
    if (!tbody) return;

    const query = state.tableSearch.trim().toLowerCase();
    const filtered = state.allScenarios.filter(
      (r) =>
        r.scenario.toLowerCase().includes(query) ||
        r.scenario_id.toLowerCase().includes(query) ||
        String(r.threshold_min).includes(query) ||
        String(r.budget_p).includes(query)
    );

    const sorters = {
      default: (a, b) => a.threshold_min - b.threshold_min || a.budget_p - b.budget_p,
      lift_desc: (a, b) => (b.coverage_lift_pp ?? -1) - (a.coverage_lift_pp ?? -1),
      add_pop_desc: (a, b) => (b.additional_pop_covered ?? -1) - (a.additional_pop_covered ?? -1),
      opt_pct_desc: (a, b) => (b.optimized_coverage_pct ?? -1) - (a.optimized_coverage_pct ?? -1),
      budget_desc: (a, b) => b.budget_p - a.budget_p || a.threshold_min - b.threshold_min,
    };

    filtered.sort(sorters[state.tableSort] || sorters.default);

    if (subtitleEl) {
      subtitleEl.textContent = `Showing ${filtered.length} of ${state.allScenarios.length} scenario records from /scenarios (click any row to inspect)`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" style="text-align:center;padding:1.25rem;color:var(--text-muted);">
            No scenarios match "${Utils.escapeHtml(state.tableSearch)}".
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map((r) => {
        const isSelected =
          Number(r.threshold_min) === Number(state.selectedThreshold) &&
          Number(r.budget_p) === Number(state.selectedBudget);
        const baseline = isBaselineScenario(r);

        return `
          <tr
            class="${isSelected ? "ce-row-selected" : ""}"
            data-threshold="${r.threshold_min}"
            data-budget="${r.budget_p}"
            tabindex="0"
            role="button"
            aria-label="Select scenario ${Utils.escapeHtml(r.scenario)}"
          >
            <td><code>${Utils.escapeHtml(r.scenario_id || "—")}</code></td>
            <td><strong>${Utils.escapeHtml(r.scenario)}</strong></td>
            <td>${r.threshold_min} min</td>
            <td>${r.budget_p === 0 ? "0 (Baseline)" : r.budget_p}</td>
            <td>${formatMetric(r.baseline_coverage_pct, 2, "%")}</td>
            <td>${baseline ? `${formatMetric(r.baseline_coverage_pct, 2, "%")} (Baseline)` : formatMetric(r.optimized_coverage_pct, 2, "%")}</td>
            <td>${r.additional_pop_covered !== null ? (r.additional_pop_covered === 0 ? "0" : "+" + Utils.formatInteger(r.additional_pop_covered)) : "N/A"}</td>
            <td>${r.coverage_lift_pp !== null ? (r.coverage_lift_pp === 0 ? "0.00 pp" : "+" + r.coverage_lift_pp.toFixed(2) + " pp") : "N/A"}</td>
            <td>${r.remaining_uncovered_pop !== null ? Utils.formatInteger(r.remaining_uncovered_pop) : "N/A"}</td>
          </tr>
        `;
      })
      .join("");
  }

  /**
   * H. Render Evidence-Based Scenario Interpretation & Metadata Limitations
   * - Computes incremental gain per facility strictly from consecutive available budget tiers.
   * - Uses neutral explanatory wording when incremental comparison is not applicable or unavailable.
   */
  function renderScenarioNarrative(record) {
    const container = document.getElementById("sc-narrative-content");
    if (!container) return;

    const meta = state.metadata || {};
    const speedKmh = Utils.toNumber(meta.effective_access_speed_kmh, 25);
    const candidatePool = Utils.toNumber(meta.candidate_pool_size, 120);
    const demandNodes = Utils.toNumber(meta.demand_nodes);
    const baseline = isBaselineScenario(record);

    // Consecutive positive budget tiers at the selected threshold for evidence-based marginal calculation
    const positiveBudgetTiers = [...state.thresholdComparisonRows]
      .filter(
        (r) =>
          Number(r.threshold_min) === Number(record.threshold_min) &&
          Number(r.budget_p) > 0 &&
          r.additional_pop_covered !== null
      )
      .sort((a, b) => a.budget_p - b.budget_p);

    let marginalParagraph = "";

    if (baseline) {
      marginalParagraph =
        "Because this is the existing-facility baseline scenario (<code>budget_p = 0</code>), no candidate facilities are added and incremental marginal facility gains do not apply.";
    } else if (positiveBudgetTiers.length < 2) {
      marginalParagraph =
        "Incremental marginal gain per additional proposed facility cannot be compared because fewer than two positive facility budget tiers are available at this threshold.";
    } else {
      const idx = positiveBudgetTiers.findIndex(
        (r) => Number(r.budget_p) === Number(record.budget_p)
      );

      if (idx <= 0) {
        const firstTier = positiveBudgetTiers[0];
        const firstRate = Math.round(firstTier.additional_pop_covered / firstTier.budget_p);
        marginalParagraph =
          `At the initial positive budget tier (<strong>p = ${firstTier.budget_p}</strong>), the selected candidate sites average ` +
          `<strong>${Utils.formatInteger(firstRate)}</strong> newly covered residents per proposed facility. ` +
          `Select a higher budget tier (e.g., p = 25, 50, or 100) to compare incremental gains across consecutive budget steps.`;
      } else {
        const prev = positiveBudgetTiers[idx - 1];
        const deltaSites = record.budget_p - prev.budget_p;
        const deltaPop = record.additional_pop_covered - prev.additional_pop_covered;

        if (deltaSites > 0 && Number.isFinite(deltaPop)) {
          const perSiteCurrentStep = Math.round(deltaPop / deltaSites);
          const prevStepBaselinePop = idx >= 2 ? positiveBudgetTiers[idx - 2].additional_pop_covered : 0;
          const prevStepSites = idx >= 2 ? prev.budget_p - positiveBudgetTiers[idx - 2].budget_p : prev.budget_p;
          const perSitePriorStep =
            prevStepSites > 0 ? Math.round((prev.additional_pop_covered - prevStepBaselinePop) / prevStepSites) : null;

          const comparisonClause =
            perSitePriorStep !== null
              ? perSiteCurrentStep < perSitePriorStep
                ? `, which is lower than the <strong>${Utils.formatInteger(perSitePriorStep)}</strong> residents per incremental site achieved in the preceding budget tier (indicating diminishing marginal returns as higher-density underserved cells are covered first).`
                : `, compared with <strong>${Utils.formatInteger(perSitePriorStep)}</strong> residents per incremental site in the preceding budget tier.`
              : ".";

          marginalParagraph =
            `Expanding the facility budget from <strong>p = ${prev.budget_p}</strong> to <strong>p = ${record.budget_p}</strong> ` +
            `(+${deltaSites} sites) adds <strong>${Utils.formatInteger(deltaPop)}</strong> newly covered residents ` +
            `(<strong>${Utils.formatInteger(perSiteCurrentStep)}</strong> residents per incremental facility)${comparisonClause}`;
        } else {
          marginalParagraph =
            "Incremental marginal gain per additional proposed facility could not be determined from the available scenario records.";
        }
      }
    }

    const primarySummaryParagraph = baseline
      ? `At the <strong>${record.threshold_min}-minute</strong> travel-time threshold, existing OpenStreetMap healthcare facilities provide road-network coverage to <strong>${formatMetric(record.baseline_coverage_pct, 2, "%")}</strong> of the modelled population (${Utils.formatInteger(record.baseline_covered_pop)} people). No proposed facilities are placed under this baseline scenario (<code>budget_p = 0</code>), leaving <strong>${Utils.formatInteger(record.remaining_uncovered_pop)}</strong> people remaining outside the existing road-network baseline.`
      : `At the <strong>${record.threshold_min}-minute</strong> travel-time threshold, existing healthcare facilities provide road-network coverage to <strong>${formatMetric(record.baseline_coverage_pct, 2, "%")}</strong> of the modelled population (${Utils.formatInteger(record.baseline_covered_pop)} people). Adding <strong>${record.budget_p}</strong> proposed facilities increases modelled coverage to <strong>${formatMetric(record.optimized_coverage_pct, 2, "%")}</strong> (${Utils.formatInteger(record.optimized_covered_pop)} people), covering an additional <strong>${Utils.formatInteger(record.additional_pop_covered)}</strong> residents (+<strong>${formatMetric(record.coverage_lift_pp, 2, " pp")}</strong>). Under this hybrid scenario—which models candidate-site coverage using <em>Euclidean distance</em> and an assumed <em>${speedKmh} km/h effective access speed</em>—<strong>${Utils.formatInteger(record.remaining_uncovered_pop)}</strong> people remain outside the modelled coverage.`;

    const limitationsList =
      Array.isArray(meta.limitations) && meta.limitations.length > 0
        ? `<ul class="sc-limitations-list">${meta.limitations
            .map((item) => `<li>${Utils.escapeHtml(item)}</li>`)
            .join("")}</ul>`
        : `<p class="scope-caveat">
            Proposed facility coverage uses Euclidean distance at an assumed ${speedKmh} km/h effective access speed,
            restricted to ${candidatePool} candidate planning cells, and does not assess land ownership, terrain, or operational feasibility.
          </p>`;

    container.innerHTML = `
      <div class="narrative-grid">
        <div class="narrative-block">
          <h4>1. Selected Scenario Performance (${Utils.escapeHtml(record.scenario)})</h4>
          <p>${primarySummaryParagraph}</p>
          <p>${marginalParagraph}</p>
        </div>

        <div class="narrative-block">
          <h4>2. Methodological Scope &amp; Planning Caveats</h4>
          <p>
            These MCLP results${demandNodes ? ` (evaluated across ${Utils.formatInteger(demandNodes)} demand nodes and a candidate pool of ${candidatePool} planning cells)` : ""}
            combine existing-facility <strong>road-network travel-time estimates</strong> with simplified
            <strong>Euclidean distance</strong> catchments at an assumed <strong>${speedKmh} km/h</strong> effective access speed.
            They represent strategic planning scenarios rather than road-network routing results or operational feasibility approvals.
          </p>
          ${limitationsList}
        </div>
      </div>
    `;
  }

  /**
   * Update dashboard when threshold or budget changes.
   */
  async function updateSelectedScenarioView(bypassCache = false) {
    const activeNameEl = document.getElementById("sc-active-scenario-name");
    const activeMetaEl = document.getElementById("sc-active-scenario-meta");
    const unavailableEl = document.getElementById("sc-unavailable-state");
    const contentEl = document.getElementById("sc-scenario-content");

    try {
      const compRes = await API.getScenarioComparison(state.selectedThreshold, { bypassCache });
      state.thresholdComparisonRows = normalizeScenarioRows(compRes?.data);
    } catch (_) {
      state.thresholdComparisonRows = state.allScenarios.filter(
        (r) => Number(r.threshold_min) === Number(state.selectedThreshold)
      );
    }

    const activeRecord = findMatchingScenario(
      state.allScenarios,
      state.selectedThreshold,
      state.selectedBudget
    );

    renderScenariosTable();

    if (!activeRecord) {
      destroyAllCharts();
      if (activeNameEl) {
        activeNameEl.textContent = `Unavailable Combination (T = ${state.selectedThreshold} min, p = ${state.selectedBudget})`;
      }
      if (activeMetaEl) {
        activeMetaEl.textContent = "This threshold and budget combination is not present in the API dataset.";
      }
      if (contentEl) contentEl.hidden = true;
      if (unavailableEl) {
        Utils.renderEmptyState(
          unavailableEl,
          "Scenario Combination Unavailable",
          `No scenario record exists in the backend dataset for threshold_min = ${state.selectedThreshold} minutes and budget_p = ${state.selectedBudget}. Select another combination or click a valid row in the scenario table below.`
        );
      }
      return;
    }

    if (unavailableEl) unavailableEl.innerHTML = "";
    if (contentEl) contentEl.hidden = false;

    const baseline = isBaselineScenario(activeRecord);
    if (activeNameEl) activeNameEl.textContent = activeRecord.scenario;
    if (activeMetaEl) {
      activeMetaEl.textContent = baseline
        ? `Scenario ID: ${activeRecord.scenario_id || "N/A"} · Threshold: ${activeRecord.threshold_min} min · Baseline Scenario (0 new facilities)`
        : `Scenario ID: ${activeRecord.scenario_id || "N/A"} · Threshold: ${activeRecord.threshold_min} min · Proposed Budget: ${activeRecord.budget_p} sites`;
    }

    renderScenarioKpis(activeRecord);
    renderBaselineVsOptimizedChart(activeRecord);
    renderBudgetImpactChart();
    renderThresholdComparisonChart();
    renderScenarioNarrative(activeRecord);
  }

  function bindControls() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("sc-threshold-select")?.addEventListener("change", (e) => {
      state.selectedThreshold = Number(e.target.value);
      updateSelectedScenarioView(false);
    });

    document.getElementById("sc-budget-select")?.addEventListener("change", (e) => {
      state.selectedBudget = Number(e.target.value);
      updateSelectedScenarioView(false);
    });

    document.getElementById("sc-table-search")?.addEventListener("input", (e) => {
      state.tableSearch = e.target.value;
      renderScenariosTable();
    });

    document.getElementById("sc-table-sort")?.addEventListener("change", (e) => {
      state.tableSort = e.target.value;
      renderScenariosTable();
    });

    const tbody = document.getElementById("sc-table-body");
    if (tbody) {
      tbody.addEventListener("click", (e) => {
        const row = e.target.closest("tr[data-threshold][data-budget]");
        if (!row) return;
        const t = Number(row.dataset.threshold);
        const b = Number(row.dataset.budget);
        state.selectedThreshold = t;
        state.selectedBudget = b;
        const thresholdSelect = document.getElementById("sc-threshold-select");
        const budgetSelect = document.getElementById("sc-budget-select");
        if (thresholdSelect) thresholdSelect.value = String(t);
        if (budgetSelect) budgetSelect.value = String(b);
        updateSelectedScenarioView(false);
        document.querySelector(".sc-control-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      tbody.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const row = e.target.closest("tr[data-threshold][data-budget]");
          if (row) {
            e.preventDefault();
            row.click();
          }
        }
      });
    }
  }

  async function initScenarioComparisonPage(bypassCache = false) {
    const globalStateEl = document.getElementById("sc-global-state");
    const dashboardEl = document.getElementById("sc-dashboard");
    const provEl = document.getElementById("sc-provenance");

    destroyAllCharts();
    if (dashboardEl) dashboardEl.hidden = true;
    Utils.renderLoadingState(
      globalStateEl,
      "Retrieving MCLP optimization scenarios (/scenarios) and model metadata (/metadata)..."
    );

    try {
      const [scenariosRes, metadataRes] = await Promise.all([
        API.getScenarios({ bypassCache }),
        API.getMetadata({ bypassCache }).catch(() => ({ data: null, meta: null })),
      ]);

      const normalized = normalizeScenarioRows(scenariosRes?.data);
      if (normalized.length === 0) {
        throw new API.ApiServiceError("No valid MCLP scenario records were returned by /scenarios.", {
          errorType: "DATA_VALIDATION",
          endpoint: "/scenarios",
        });
      }

      state.allScenarios = normalized;
      state.metadata = metadataRes?.data || null;

      const speedEl = document.getElementById("sc-assumed-speed-badge");
      if (speedEl && state.metadata?.effective_access_speed_kmh) {
        speedEl.innerHTML = `<strong>${Utils.escapeHtml(String(state.metadata.effective_access_speed_kmh))} km/h</strong>`;
      }

      const poolEl = document.getElementById("sc-candidate-pool-badge");
      if (poolEl && state.metadata?.candidate_pool_size) {
        poolEl.innerHTML = `<strong>${Utils.escapeHtml(String(state.metadata.candidate_pool_size))}</strong>`;
      }

      Utils.renderDataProvenanceBar(
        provEl,
        scenariosRes.meta,
        () => initScenarioComparisonPage(true)
      );

      if (globalStateEl) globalStateEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = false;

      syncControlOptions();
      await updateSelectedScenarioView(bypassCache);
    } catch (err) {
      if (provEl) provEl.innerHTML = "";
      if (dashboardEl) dashboardEl.hidden = true;
      Utils.renderErrorState(
        globalStateEl,
        "Unable to Load MCLP Scenario Comparison",
        err.message || "Failed to retrieve MCLP scenario data from the backend API.",
        () => initScenarioComparisonPage(true),
        err.errorType || "API_ERROR"
      );
    }
  }

  window.HealthAccessPages = window.HealthAccessPages || {};
  window.HealthAccessPages["scenario-comparison"] = function startScenarioComparison() {
    bindControls();
    initScenarioComparisonPage(false);
  };
})();