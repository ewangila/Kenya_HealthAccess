/**
 * Fetch API service for Kenya HealthAccess.
 * Retries only transient network/timeout and HTTP 502/503/504 failures.
 * Returns { data, meta } and never silently serves expired cache entries.
 */
(function () {
  "use strict";

  const CFG = window.HEALTHACCESS_CONFIG;
  const CACHE_PREFIX = "kha_api_cache_v2:";
  const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);

  class ApiServiceError extends Error {
    constructor(message, { errorType = "UNKNOWN", status = null, endpoint = "" } = {}) {
      super(message);
      this.name = "ApiServiceError";
      this.errorType = errorType;
      this.status = status;
      this.endpoint = endpoint;
    }
  }

  function buildUrl(endpoint, params = {}) {
    const url = new URL(`${CFG.API_BASE_URL}${endpoint}`);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        url.searchParams.set(key, String(value));
      }
    });
    return url.toString();
  }

  function readValidCache(cacheKey) {
    try {
      const raw = sessionStorage.getItem(CACHE_PREFIX + cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const ageMs = Date.now() - parsed.retrievedAtMs;
      if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > CFG.CACHE_TTL_MS) {
        sessionStorage.removeItem(CACHE_PREFIX + cacheKey);
        return null;
      }
      return { data: parsed.data, retrievedAt: parsed.retrievedAt };
    } catch (_) {
      try { sessionStorage.removeItem(CACHE_PREFIX + cacheKey); } catch (_) {}
      return null;
    }
  }

  function writeCache(cacheKey, data, retrievedAt) {
    try {
      sessionStorage.setItem(
        CACHE_PREFIX + cacheKey,
        JSON.stringify({ retrievedAt, retrievedAtMs: Date.now(), data })
      );
    } catch (_) {
      // Storage quota or privacy restrictions should not prevent live API use.
    }
  }

  function clearCache() {
    try {
      const keys = [];
      for (let index = 0; index < sessionStorage.length; index += 1) {
        const key = sessionStorage.key(index);
        if (key && key.startsWith(CACHE_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => sessionStorage.removeItem(key));
    } catch (_) {}
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function requestJson(endpoint, options = {}) {
    const {
      params = {},
      useCache = true,
      bypassCache = false,
    } = options;
    const fullUrl = buildUrl(endpoint, params);

    if (bypassCache) {
      try { sessionStorage.removeItem(CACHE_PREFIX + fullUrl); } catch (_) {}
    } else if (useCache) {
      const cached = readValidCache(fullUrl);
      if (cached) {
        return {
          data: cached.data,
          meta: { source: "cache", retrievedAt: cached.retrievedAt, endpoint },
        };
      }
    }

    let lastError;
    for (let attempt = 0; attempt <= CFG.API_MAX_RETRIES; attempt += 1) {
      const controller = new AbortController();
      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, CFG.API_TIMEOUT_MS);

      try {
        const response = await fetch(fullUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        if (!response.ok) {
          let detail = response.statusText || `HTTP ${response.status}`;
          try {
            const errorBody = await response.json();
            if (errorBody?.detail !== undefined) {
              detail = typeof errorBody.detail === "string"
                ? errorBody.detail
                : JSON.stringify(errorBody.detail);
            }
          } catch (_) {}

          if (TRANSIENT_HTTP_STATUSES.has(response.status)) {
            throw new ApiServiceError(
              `Temporary server/gateway error (${response.status}: ${detail}) on ${endpoint}.`,
              { errorType: "HTTP_SERVER", status: response.status, endpoint }
            );
          }

          throw new ApiServiceError(
            `HTTP ${response.status} error on ${endpoint}: ${detail}`,
            { errorType: "HTTP_CLIENT", status: response.status, endpoint }
          );
        }

        let data;
        try {
          data = await response.json();
        } catch (parseError) {
          throw new ApiServiceError(
            `The server returned a successful HTTP response but its body was not valid JSON: ${parseError.message}`,
            { errorType: "INVALID_JSON", status: response.status, endpoint }
          );
        }

        const retrievedAt = new Date().toISOString();
        if (useCache) writeCache(fullUrl, data, retrievedAt);
        return {
          data,
          meta: { source: "live", retrievedAt, endpoint },
        };
      } catch (error) {
        if (error instanceof ApiServiceError) {
          lastError = error;
        } else if (timedOut || error?.name === "AbortError") {
          lastError = new ApiServiceError(
            `Request to ${endpoint} timed out after ${CFG.API_TIMEOUT_MS / 1000} seconds. The backend may be waking from a cold start.`,
            { errorType: "TIMEOUT", endpoint }
          );
        } else {
          lastError = new ApiServiceError(
            `Could not reach ${CFG.API_BASE_URL}${endpoint}. This may be a network, DNS, or browser CORS issue.`,
            { errorType: "NETWORK", endpoint }
          );
        }

        const retryable =
          lastError.errorType === "TIMEOUT" ||
          lastError.errorType === "NETWORK" ||
          lastError.errorType === "HTTP_SERVER";

        if (!retryable || attempt >= CFG.API_MAX_RETRIES) throw lastError;
        await sleep(800 * (attempt + 1));
      } finally {
        clearTimeout(timeoutId);
      }
    }
    throw lastError;
  }

  window.HealthAccessAPI = Object.freeze({
    ApiServiceError,
    clearCache,
    getRoot: (opts = {}) => requestJson("/", opts),
    getHealth: () => requestJson("/health", { useCache: false, bypassCache: true }),
    getOverview: (opts = {}) => requestJson("/overview", opts),
    getCounties: (opts = {}) => requestJson("/counties", opts),
    getCountyAccessibility: (county, opts = {}) => {
      if (!county || !String(county).trim()) {
        return Promise.reject(new ApiServiceError(
          "County parameter is required.", { errorType: "HTTP_CLIENT" }
        ));
      }
      return requestJson(`/accessibility/${encodeURIComponent(String(county).trim())}`, opts);
    },
    getScenarios: (opts = {}) => requestJson("/scenarios", opts),
    getScenarioComparison: (thresholdMin = 30, opts = {}) =>
      requestJson("/scenario-comparison", {
        ...opts,
        params: { ...(opts.params || {}), threshold_min: thresholdMin },
      }),
    getRecommendations: ({
      thresholdMin = null,
      budgetP = null,
      bypassCache = false,
    } = {}) => requestJson("/recommendations", {
      bypassCache,
      params: { threshold_min: thresholdMin, budget_p: budgetP },
    }),
    getCandidates: (county = null, opts = {}) => requestJson("/candidates", {
      ...opts,
      params: { ...(opts.params || {}), county },
    }),
    getMetadata: (opts = {}) => requestJson("/metadata", opts),
  });
})();
