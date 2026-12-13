/**
 * Module 06 — Methodology & Data Controller
 * - Registered at window.HealthAccessPages["methodology"] to match main.js navigation.
 * - Renders the verified data dictionary and scenario summary table from
 *   outputs/api_files/mclp_scenario_summary.csv, and performs genuine field-level
 *   verification against GET /scenarios and GET /metadata via HealthAccessAPI.
 * - Handles offline states, cached vs. live provenance, and refresh errors safely.
 */
(function () {
  "use strict";

  const API = window.HealthAccessAPI;
  const Utils = window.HealthAccessUtils;

  const PCT_TOLERANCE = 0.01;
  const POP_TOLERANCE = 1;
  const REFRESH_BTN_ID = "meth-refresh-btn";

  /**
   * Verified static reference snapshot from outputs/api_files/mclp_scenario_summary.csv.
   */
  const VERIFIED_SCENARIO_SUMMARY = [
    { scenario_id: "BASELINE_T30", threshold_min: 30, budget_p: 0, scenario: "Baseline (No New Sites, T=30m)", baseline_coverage_pct: 92.13, optimized_coverage_pct: 92.13, additional_pop_covered: 0, coverage_lift_pp: 0.00, remaining_uncovered_pop: 3743730 },
    { scenario_id: "MCLP_P10_T30", threshold_min: 30, budget_p: 10, scenario: "MCLP Optimized (p=10, T=30m)", baseline_coverage_pct: 92.13, optimized_coverage_pct: 92.71, additional_pop_covered: 275239, coverage_lift_pp: 0.58, remaining_uncovered_pop: 3468491 },
    { scenario_id: "MCLP_P25_T30", threshold_min: 30, budget_p: 25, scenario: "MCLP Optimized (p=25, T=30m)", baseline_coverage_pct: 92.13, optimized_coverage_pct: 93.29, additional_pop_covered: 553749, coverage_lift_pp: 1.16, remaining_uncovered_pop: 3189981 },
    { scenario_id: "MCLP_P50_T30", threshold_min: 30, budget_p: 50, scenario: "MCLP Optimized (p=50, T=30m)", baseline_coverage_pct: 92.13, optimized_coverage_pct: 93.88, additional_pop_covered: 833234, coverage_lift_pp: 1.75, remaining_uncovered_pop: 2910497 },
    { scenario_id: "MCLP_P100_T30", threshold_min: 30, budget_p: 100, scenario: "MCLP Optimized (p=100, T=30m)", baseline_coverage_pct: 92.13, optimized_coverage_pct: 94.05, additional_pop_covered: 915242, coverage_lift_pp: 1.92, remaining_uncovered_pop: 2828489 },
    { scenario_id: "BASELINE_T45", threshold_min: 45, budget_p: 0, scenario: "Baseline (No New Sites, T=45m)", baseline_coverage_pct: 94.71, optimized_coverage_pct: 94.71, additional_pop_covered: 0, coverage_lift_pp: 0.00, remaining_uncovered_pop: 2517635 },
    { scenario_id: "MCLP_P10_T45", threshold_min: 45, budget_p: 10, scenario: "MCLP Optimized (p=10, T=45m)", baseline_coverage_pct: 94.71, optimized_coverage_pct: 95.27, additional_pop_covered: 270067, coverage_lift_pp: 0.57, remaining_uncovered_pop: 2247568 },
    { scenario_id: "MCLP_P25_T45", threshold_min: 45, budget_p: 25, scenario: "MCLP Optimized (p=25, T=45m)", baseline_coverage_pct: 94.71, optimized_coverage_pct: 95.75, additional_pop_covered: 497261, coverage_lift_pp: 1.05, remaining_uncovered_pop: 2020374 },
    { scenario_id: "MCLP_P50_T45", threshold_min: 45, budget_p: 50, scenario: "MCLP Optimized (p=50, T=45m)", baseline_coverage_pct: 94.71, optimized_coverage_pct: 96.04, additional_pop_covered: 635479, coverage_lift_pp: 1.34, remaining_uncovered_pop: 1882156 },
    { scenario_id: "MCLP_P100_T45", threshold_min: 45, budget_p: 100, scenario: "MCLP Optimized (p=100, T=45m)", baseline_coverage_pct: 94.71, optimized_coverage_pct: 96.07, additional_pop_covered: 648797, coverage_lift_pp: 1.36, remaining_uncovered_pop: 1868838 },
    { scenario_id: "BASELINE_T60", threshold_min: 60, budget_p: 0, scenario: "Baseline (No New Sites, T=60m)", baseline_coverage_pct: 96.31, optimized_coverage_pct: 96.31, additional_pop_covered: 0, coverage_lift_pp: 0.00, remaining_uncovered_pop: 1755867 },
    { scenario_id: "MCLP_P10_T60", threshold_min: 60, budget_p: 10, scenario: "MCLP Optimized (p=10, T=60m)", baseline_coverage_pct: 96.31, optimized_coverage_pct: 96.88, additional_pop_covered: 270176, coverage_lift_pp: 0.57, remaining_uncovered_pop: 1485691 },
    { scenario_id: "MCLP_P25_T60", threshold_min: 60, budget_p: 25, scenario: "MCLP Optimized (p=25, T=60m)", baseline_coverage_pct: 96.31, optimized_coverage_pct: 97.26, additional_pop_covered: 451043, coverage_lift_pp: 0.95, remaining_uncovered_pop: 1304824 },
    { scenario_id: "MCLP_P50_T60", threshold_min: 60, budget_p: 50, scenario: "MCLP Optimized (p=50, T=60m)", baseline_coverage_pct: 96.31, optimized_coverage_pct: 97.42, additional_pop_covered: 528116, coverage_lift_pp: 1.11, remaining_uncovered_pop: 1227752 },
    { scenario_id: "MCLP_P100_T60", threshold_min: 60, budget_p: 100, scenario: "MCLP Optimized (p=100, T=60m)", baseline_coverage_pct: 96.31, optimized_coverage_pct: 97.42, additional_pop_covered: 530121, coverage_lift_pp: 1.11, remaining_uncovered_pop: 1225746 },
  ];

  /**
   * Expected values exposed by outputs/api_files/scenario_metadata.json via GET /metadata.
   */
  const EXPECTED_METADATA = {
    candidate_pool_size: 120,
    demand_nodes: 20803,
    effective_access_speed_kmh: 25.0,
    population_denominator: 47564296,
    population_field: "pop_2019_calibrated",
    thresholds_minutes: [30, 45, 60],
    budgets: [10, 25, 50, 100],
  };

  /**
   * Verified field definitions strictly aligned with main.py responses and outputs/api_files/.
   */
  const DATA_DICTIONARY_FIELDS = [
    // National Overview (/overview — computed dynamically in main.py)
    {
      field: "weighted_average_travel_time_min",
      category: "overview",
      source: "GET /overview (computed from county_accessibility_phase2.csv)",
      units: "Minutes",
      description: "Population-weighted national mean road-network travel time to the nearest existing healthcare facility across all 47 counties.",
    },
    {
      field: "population_within_30_minutes_pct",
      category: "overview",
      source: "GET /overview (computed from county_accessibility_phase2.csv)",
      units: "Percentage (%)",
      description: "Population-weighted national share of residents within 30 minutes of an existing facility along the road network.",
    },
    {
      field: "population_over_60_minutes_pct",
      category: "overview",
      source: "GET /overview (computed from county_accessibility_phase2.csv)",
      units: "Percentage (%)",
      description: "Population-weighted national share of residents requiring more than 60 minutes of baseline travel time to reach an existing facility.",
    },

    // County Accessibility (/counties, /accessibility/{county}, county_accessibility_phase2.csv)
    {
      field: "county",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "String (47 Kenyan counties)",
      description: "Official name of the Kenyan county used to join county indicators across Modules 01–05.",
    },
    {
      field: "total_pop",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "People (calibrated 2019 count)",
      description: "Calibrated 2019 county population (pop_2019_calibrated), summing to 47,564,296 across all 47 counties.",
    },
    {
      field: "pop_weighted_tt_any_min",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "Minutes",
      description: "Population-weighted average road-network travel time to the nearest existing healthcare facility of any type.",
    },
    {
      field: "pct_pop_within_30min",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "Percentage (%)",
      description: "Share of county population within 30 minutes of an existing healthcare facility along the road network.",
    },
    {
      field: "pct_pop_30_to_60min",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "Percentage (%)",
      description: "Share of county population requiring 30 to 60 minutes of baseline travel time to reach an existing facility.",
    },
    {
      field: "pct_pop_over_60min",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "Percentage (%)",
      description: "Share of county population requiring more than 60 minutes of baseline travel time to reach an existing facility.",
    },
    {
      field: "pct_pop_hospital_within_60min",
      category: "county",
      source: "/counties · /accessibility/{county} · county_accessibility_phase2.csv",
      units: "Percentage (%)",
      description: "Share of county population able to reach a hospital-level facility within 60 minutes under baseline network routing.",
    },

    // Scenario Summary (/scenarios, /scenario-comparison, mclp_scenario_summary.csv)
    {
      field: "scenario_id",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · /recommendations · mclp_scenario_summary.csv",
      units: "String identifier",
      description: "Unique scenario code (e.g., BASELINE_T30 or MCLP_P25_T30) linking scenario summary rows to selected facility sites.",
    },
    {
      field: "budget_p",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · /recommendations · mclp_scenario_summary.csv",
      units: "Count cap (0, 10, 25, 50, 100)",
      description: "Maximum number of new proposed facilities allowed in the scenario (0 indicates the existing-facility baseline).",
    },
    {
      field: "threshold_min",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · /recommendations · mclp_scenario_summary.csv",
      units: "Minutes (30, 45, 60)",
      description: "Acceptable travel-time threshold defining baseline network catchment and candidate Euclidean radius.",
    },
    {
      field: "baseline_coverage_pct",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · mclp_scenario_summary.csv",
      units: "Percentage (%)",
      description: "National population share covered within threshold_min by existing facilities using road-network travel times.",
    },
    {
      field: "optimized_coverage_pct",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · mclp_scenario_summary.csv",
      units: "Percentage (%)",
      description: "Projected national population share covered when combining existing facilities (road network) with proposed sites (Euclidean at 25.0 km/h).",
    },
    {
      field: "additional_pop_covered",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · mclp_scenario_summary.csv",
      units: "People",
      description: "Incremental number of people newly covered under the hybrid scenario compared against baseline_covered_pop.",
    },
    {
      field: "coverage_lift_pp",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · mclp_scenario_summary.csv",
      units: "Percentage points (pp)",
      description: "Absolute percentage-point gain (optimized_coverage_pct minus baseline_coverage_pct).",
    },
    {
      field: "remaining_uncovered_pop",
      category: "scenario",
      source: "/scenarios · /scenario-comparison · mclp_scenario_summary.csv",
      units: "People",
      description: "Population remaining outside the modelled coverage under the selected hybrid scenario.",
    },

    // Selected & Candidate Sites (/recommendations, /candidates, mclp_selected_sites.csv, mclp_candidate_sites.csv)
    {
      field: "candidate_id",
      category: "sites",
      source: "/candidates · /recommendations · mclp_candidate_sites.csv · mclp_selected_sites.csv",
      units: "String identifier (CAND_001–CAND_120)",
      description: "Unique identifier for each of the 120 underserved 0.05-degree candidate planning cells across 24 counties.",
    },
    {
      field: "selection_order",
      category: "sites",
      source: "/recommendations · mclp_selected_sites.csv",
      units: "Integer rank (1 to selected count)",
      description: "Order index assigned to selected candidate sites within a given (budget_p, threshold_min) scenario.",
    },
    {
      field: "latitude / longitude",
      category: "sites",
      source: "/candidates · /recommendations · mclp_candidate_sites.csv · mclp_selected_sites.csv",
      units: "Decimal degrees (WGS84)",
      description: "Geographic centroid coordinates of the 0.05-degree planning grid cell—not an existing facility or surveyed plot.",
    },
    {
      field: "population",
      category: "sites",
      source: "/candidates · /recommendations · mclp_candidate_sites.csv · mclp_selected_sites.csv",
      units: "People",
      description: "Calibrated 2019 population residing within the candidate planning cell.",
    },
    {
      field: "tt_network_min",
      category: "sites",
      source: "/candidates · /recommendations · mclp_candidate_sites.csv · mclp_selected_sites.csv",
      units: "Minutes",
      description: "Baseline mean road-network travel time from the cell to existing facilities (exceeds 30 min for all 120 candidates).",
    },
    {
      field: "offroad_min / drive_min",
      category: "sites",
      source: "/candidates · /recommendations · mclp_candidate_sites.csv · mclp_selected_sites.csv",
      units: "Minutes",
      description: "Off-road access component and on-road driving component comprising baseline tt_network_min.",
    },

    // Model Metadata (/metadata, scenario_metadata.json)
    {
      field: "effective_access_speed_kmh",
      category: "metadata",
      source: "/metadata · scenario_metadata.json",
      units: "km/h (25.0)",
      description: "Assumed travel speed used to convert threshold_min into a Euclidean catchment radius: (threshold_min / 60) * 25.0.",
    },
    {
      field: "candidate_pool_size / demand_nodes",
      category: "metadata",
      source: "/metadata · scenario_metadata.json",
      units: "Count (120 candidates; 20,803 demand nodes)",
      description: "Structural dimensions of the MCLP optimization problem instance.",
    },
  ];

  const state = {
    dictSearch: "",
    dictCategory: "ALL",
    controlsBound: false,
  };

  function renderScenarioResultsTable(rows) {
    const tbody = document.getElementById("meth-results-tbody");
    if (!tbody) return;

    tbody.innerHTML = rows
      .map((r) => {
        const thresholdNum = Utils.toNumber(r.threshold_min);
        const budgetNum = Utils.toNumber(r.budget_p);
        const basePct = Utils.toNumber(r.baseline_coverage_pct);
        const optPct = Utils.toNumber(r.optimized_coverage_pct);
        const addPop = Utils.toNumber(r.additional_pop_covered);
        const liftPp = Utils.toNumber(r.coverage_lift_pp);
        const remPop = Utils.toNumber(r.remaining_uncovered_pop);

        const isBaseline = budgetNum === 0;
        const thresholdCell = thresholdNum === null ? "N/A" : `${Math.round(thresholdNum)} min`;
        const budgetCell =
          budgetNum === null ? "N/A" : isBaseline ? "0 (Baseline)" : `${Math.round(budgetNum)}`;
        const basePctCell = basePct === null ? "N/A" : `${basePct.toFixed(2)}%`;
        const optPctCell = isBaseline
          ? basePct === null
            ? "N/A"
            : `${basePct.toFixed(2)}% (Baseline)`
          : optPct === null
          ? "N/A"
          : `${optPct.toFixed(2)}%`;
        const addPopCell =
          addPop === null ? "N/A" : addPop === 0 ? "0" : `+${Utils.formatInteger(addPop)}`;
        const liftPpCell =
          liftPp === null ? "N/A" : liftPp === 0 ? "0.00 pp" : `+${liftPp.toFixed(2)} pp`;
        const remPopCell = remPop === null ? "N/A" : Utils.formatInteger(remPop);

        return `
          <tr class="${isBaseline ? "meth-baseline-row" : ""}">
            <td>${Utils.escapeHtml(thresholdCell)}</td>
            <td>${Utils.escapeHtml(budgetCell)}</td>
            <td><strong>${Utils.escapeHtml(r.scenario || "")}</strong></td>
            <td>${Utils.escapeHtml(basePctCell)}</td>
            <td>${Utils.escapeHtml(optPctCell)}</td>
            <td>${Utils.escapeHtml(addPopCell)}</td>
            <td>${Utils.escapeHtml(liftPpCell)}</td>
            <td>${Utils.escapeHtml(remPopCell)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderDataDictionaryTable() {
    const tbody = document.getElementById("meth-dict-tbody");
    if (!tbody) return;

    const q = state.dictSearch.trim().toLowerCase();
    const filtered = DATA_DICTIONARY_FIELDS.filter((item) => {
      const matchesCat = state.dictCategory === "ALL" || item.category === state.dictCategory;
      const matchesQuery =
        !q ||
        item.field.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align:center;padding:1.25rem;color:var(--text-muted);">
            No data dictionary fields match "${Utils.escapeHtml(state.dictSearch)}".
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map(
        (item) => `
        <tr>
          <td><code>${Utils.escapeHtml(item.field)}</code></td>
          <td style="font-size:0.82rem;color:var(--text-muted);">${Utils.escapeHtml(item.source)}</td>
          <td>${Utils.escapeHtml(item.units)}</td>
          <td>${Utils.escapeHtml(item.description)}</td>
        </tr>
      `
      )
      .join("");
  }

  function bindControls() {
    if (state.controlsBound) return;
    state.controlsBound = true;

    document.getElementById("meth-dict-search")?.addEventListener("input", (e) => {
      state.dictSearch = e.target.value;
      renderDataDictionaryTable();
    });

    document.getElementById("meth-dict-source")?.addEventListener("change", (e) => {
      state.dictCategory = e.target.value;
      renderDataDictionaryTable();
    });
  }

  function arraysMatchNumbers(actual, expected) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    return expected.every((expVal, idx) => {
      const actVal = Utils.toNumber(actual[idx]);
      return actVal !== null && actVal === expVal;
    });
  }

  /**
   * Field-level verification of GET /metadata against EXPECTED_METADATA.
   */
  function verifyMetadataAgainstReference(metaPayload) {
    if (!metaPayload || typeof metaPayload !== "object") {
      return {
        status: "unavailable",
        summary: "/metadata unavailable",
      };
    }

    const missing = [];
    const mismatches = [];

    const numericChecks = [
      ["candidate_pool_size", EXPECTED_METADATA.candidate_pool_size, 0],
      ["demand_nodes", EXPECTED_METADATA.demand_nodes, 0],
      ["effective_access_speed_kmh", EXPECTED_METADATA.effective_access_speed_kmh, PCT_TOLERANCE],
      ["population_denominator", EXPECTED_METADATA.population_denominator, POP_TOLERANCE],
    ];

    for (const [key, expectedVal, tol] of numericChecks) {
      if (!(key in metaPayload) || metaPayload[key] === null || metaPayload[key] === undefined) {
        missing.push(key);
        continue;
      }
      const actualVal = Utils.toNumber(metaPayload[key]);
      if (actualVal === null || Math.abs(actualVal - expectedVal) > tol) {
        mismatches.push(`${key} (expected ${expectedVal}, got ${String(metaPayload[key])})`);
      }
    }

    if (!("population_field" in metaPayload) || metaPayload.population_field === null) {
      missing.push("population_field");
    } else if (String(metaPayload.population_field) !== EXPECTED_METADATA.population_field) {
      mismatches.push(
        `population_field (expected ${EXPECTED_METADATA.population_field}, got ${String(metaPayload.population_field)})`
      );
    }

    if (!("thresholds_minutes" in metaPayload)) {
      missing.push("thresholds_minutes");
    } else if (!arraysMatchNumbers(metaPayload.thresholds_minutes, EXPECTED_METADATA.thresholds_minutes)) {
      mismatches.push(
        `thresholds_minutes (expected [${EXPECTED_METADATA.thresholds_minutes.join(", ")}], got ${JSON.stringify(metaPayload.thresholds_minutes)})`
      );
    }

    if (!("budgets" in metaPayload)) {
      missing.push("budgets");
    } else if (!arraysMatchNumbers(metaPayload.budgets, EXPECTED_METADATA.budgets)) {
      mismatches.push(
        `budgets (expected [${EXPECTED_METADATA.budgets.join(", ")}], got ${JSON.stringify(metaPayload.budgets)})`
      );
    }

    if (mismatches.length > 0) {
      return {
        status: "discrepancy",
        summary: `/metadata mismatch: ${mismatches.join("; ")}`,
      };
    }

    if (missing.length > 0) {
      return {
        status: "partial",
        summary: `/metadata matched exposed parameters; absent fields: ${missing.join(", ")}`,
      };
    }

    return {
      status: "matched",
      summary:
        "/metadata verified (120 candidates, 20,803 demand nodes, 25.0 km/h speed, thresholds [30, 45, 60], budgets [10, 25, 50, 100])",
    };
  }

  /**
   * Compare all 15 GET /scenarios records against VERIFIED_SCENARIO_SUMMARY.
   */
  function verifyScenariosAgainstReference(liveRows) {
    if (!Array.isArray(liveRows) || liveRows.length === 0) {
      return { matched: false, reason: "/scenarios returned an empty payload." };
    }
    if (liveRows.length !== VERIFIED_SCENARIO_SUMMARY.length) {
      return {
        matched: false,
        reason: `Expected ${VERIFIED_SCENARIO_SUMMARY.length} scenarios, but /scenarios returned ${liveRows.length}.`,
      };
    }

    const numericChecks = [
      { field: "baseline_coverage_pct", tolerance: PCT_TOLERANCE },
      { field: "optimized_coverage_pct", tolerance: PCT_TOLERANCE },
      { field: "additional_pop_covered", tolerance: POP_TOLERANCE },
      { field: "coverage_lift_pp", tolerance: PCT_TOLERANCE },
      { field: "remaining_uncovered_pop", tolerance: POP_TOLERANCE },
    ];

    for (const ref of VERIFIED_SCENARIO_SUMMARY) {
      const live = liveRows.find((r) => {
        if (!r || typeof r !== "object") return false;
        const tMatch = Utils.toNumber(r.threshold_min) === ref.threshold_min;
        const bMatch = Utils.toNumber(r.budget_p) === ref.budget_p;
        if (r.scenario_id !== undefined && r.scenario_id !== null && String(r.scenario_id).trim() !== "") {
          return String(r.scenario_id).trim() === ref.scenario_id && tMatch && bMatch;
        }
        return tMatch && bMatch;
      });

      if (!live) {
        return {
          matched: false,
          reason: `Missing or mismatched scenario record for ${ref.scenario_id} (T=${ref.threshold_min}m, p=${ref.budget_p}).`,
        };
      }

      for (const { field, tolerance } of numericChecks) {
        const liveVal = Utils.toNumber(live[field]);
        const refVal = Utils.toNumber(ref[field]);
        if (liveVal === null || refVal === null || Math.abs(liveVal - refVal) > tolerance) {
          return {
            matched: false,
            reason: `Value mismatch on ${ref.scenario_id} (${field}: API=${String(live[field])}, reference=${refVal}).`,
          };
        }
      }
    }

    return {
      matched: true,
      reason: "All 15 /scenarios combinations match the verified CSV reference.",
    };
  }

  /**
   * Perform independent verification of /scenarios and /metadata with accurate provenance labels.
   */
  async function verifyLiveMetadataAndScenarios(bypassCache = false) {
    const statusEl = document.getElementById("meth-metadata-status");
    const subtitleEl = document.getElementById("meth-results-subtitle");
    if (!statusEl) return;

    const [scenariosOutcome, metadataOutcome] = await Promise.allSettled([
      API.getScenarios({ bypassCache }),
      API.getMetadata({ bypassCache }),
    ]);

    const scenariosOk = scenariosOutcome.status === "fulfilled";
    const metadataOk = metadataOutcome.status === "fulfilled";

    if (!scenariosOk && !metadataOk) {
      const err = scenariosOutcome.reason || metadataOutcome.reason;
      statusEl.innerHTML = `
        <div class="provenance-bar" role="status">
          <div class="provenance-info">
            <span class="provenance-badge cached">Static reference — API unavailable</span>
            <span>Displaying verified snapshot from <code>outputs/api_files/mclp_scenario_summary.csv</code> (${Utils.escapeHtml(err?.errorType || "API unavailable")}).</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="${REFRESH_BTN_ID}">
            Retry Verification
          </button>
        </div>
      `;
      document.getElementById(REFRESH_BTN_ID)?.addEventListener("click", () => {
        verifyLiveMetadataAndScenarios(true).catch(() => {});
      });
      if (subtitleEl) {
        subtitleEl.textContent =
          "Static reference snapshot from outputs/api_files/mclp_scenario_summary.csv (15 scenarios; API unavailable)";
      }
      return;
    }

    const scenariosRes = scenariosOk ? scenariosOutcome.value : null;
    const metadataRes = metadataOk ? metadataOutcome.value : null;

    const scenarioCheck = scenariosOk
      ? verifyScenariosAgainstReference(scenariosRes?.data)
      : {
          matched: false,
          reason: `/scenarios unavailable (${scenariosOutcome.reason?.errorType || "request failed"}).`,
        };

    const metadataCheck = metadataOk
      ? verifyMetadataAgainstReference(metadataRes?.data)
      : {
          status: "unavailable",
          summary: `/metadata unavailable (${metadataOutcome.reason?.errorType || "request failed"}).`,
        };

    const hasDiscrepancy =
      (scenariosOk && !scenarioCheck.matched) || metadataCheck.status === "discrepancy";
    const anyCached =
      scenariosRes?.meta?.source === "cache" || metadataRes?.meta?.source === "cache";
    const allLive =
      scenariosOk &&
      metadataOk &&
      scenariosRes?.meta?.source === "live" &&
      metadataRes?.meta?.source === "live" &&
      scenarioCheck.matched &&
      metadataCheck.status === "matched";

    let badgeLabel;
    let badgeClass;
    if (hasDiscrepancy) {
      badgeLabel = "Verification discrepancy";
      badgeClass = "provenance-badge cached";
    } else if (allLive) {
      badgeLabel = "Live verified";
      badgeClass = "provenance-badge live";
    } else if (anyCached) {
      badgeLabel = "Cached comparison";
      badgeClass = "provenance-badge cached";
    } else {
      badgeLabel = "Partial verification";
      badgeClass = "provenance-badge cached";
    }

    const timestampParts = [];
    if (scenariosRes?.meta?.retrievedAt) {
      const srcTag = scenariosRes.meta.source === "cache" ? "cached" : "live";
      timestampParts.push(
        `/scenarios (${srcTag}): ${Utils.formatTimestamp(scenariosRes.meta.retrievedAt)}`
      );
    }
    if (metadataRes?.meta?.retrievedAt) {
      const srcTag = metadataRes.meta.source === "cache" ? "cached" : "live";
      timestampParts.push(
        `/metadata (${srcTag}): ${Utils.formatTimestamp(metadataRes.meta.retrievedAt)}`
      );
    }

    statusEl.innerHTML = `
      <div class="provenance-bar" role="status">
        <div class="provenance-info">
          <span class="${badgeClass}">${Utils.escapeHtml(badgeLabel)}</span>
          <span><strong>Scenarios:</strong> ${Utils.escapeHtml(scenarioCheck.reason)}</span>
          <span><strong>Metadata:</strong> ${Utils.escapeHtml(metadataCheck.summary)}</span>
          ${
            timestampParts.length
              ? `<span><strong>Retrieved:</strong> ${Utils.escapeHtml(timestampParts.join(" · "))}</span>`
              : ""
          }
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="${REFRESH_BTN_ID}">
          Fetch Fresh Data
        </button>
      </div>
    `;

    document.getElementById(REFRESH_BTN_ID)?.addEventListener("click", () => {
      verifyLiveMetadataAndScenarios(true).catch(() => {});
    });

    if (subtitleEl) {
      if (scenariosOk && scenarioCheck.matched) {
        const modeText =
          scenariosRes.meta.source === "live"
            ? "Live verified against GET /scenarios"
            : "Compared against cached GET /scenarios";
        subtitleEl.textContent = `${modeText} and outputs/api_files/mclp_scenario_summary.csv (15 records)`;
      } else {
        subtitleEl.textContent = `Static reference snapshot from mclp_scenario_summary.csv — ${scenarioCheck.reason}`;
      }
    }
  }

  window.HealthAccessPages = window.HealthAccessPages || {};
  window.HealthAccessPages.methodology = function startMethodologyPage() {
    bindControls();
    renderScenarioResultsTable(VERIFIED_SCENARIO_SUMMARY);
    renderDataDictionaryTable();
    verifyLiveMetadataAndScenarios(false).catch(() => {});
  };
})();