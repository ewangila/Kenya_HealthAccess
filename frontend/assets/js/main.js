/**
 * Shared navigation shell, API health monitor, and mobile navigation.
 */
(function () {
  "use strict";

  const CFG = window.HEALTHACCESS_CONFIG;
  const API = window.HealthAccessAPI;
  const { escapeHtml, formatTimestamp } = window.HealthAccessUtils;

  const NAV_ITEMS = [
    { id: "overview", index: "01", label: "National Overview", rootHref: "index.html", pageHref: "../index.html" },
    { id: "accessibility", index: "02", label: "Accessibility Map", rootHref: "pages/accessibility.html", pageHref: "accessibility.html" },
    { id: "county-explorer", index: "03", label: "County Explorer", rootHref: "pages/county-explorer.html", pageHref: "county-explorer.html" },
    { id: "scenario-comparison", index: "04", label: "MCLP Scenarios", rootHref: "pages/scenario-comparison.html", pageHref: "scenario-comparison.html" },
    { id: "proposed-facilities", index: "05", label: "Proposed Facilities", rootHref: "pages/proposed-facilities.html", pageHref: "proposed-facilities.html" },
    { id: "methodology", index: "06", label: "Methodology & Data", rootHref: "pages/methodology.html", pageHref: "methodology.html" },
  ];

  function renderNavigationShell() {
    const activePage = document.body.dataset.page || "overview";
    const isRoot = document.body.dataset.root === "true";
    const navLinksHtml = NAV_ITEMS.map((item) => {
      const href = isRoot ? item.rootHref : item.pageHref;
      const activeClass = item.id === activePage ? "active" : "";
      const ariaCurrent = item.id === activePage ? 'aria-current="page"' : "";
      return `<li><a href="${href}" class="nav-link ${activeClass}" ${ariaCurrent}>
        <span class="nav-index">${escapeHtml(item.index)}</span><span>${escapeHtml(item.label)}</span>
      </a></li>`;
    }).join("");

    const sidebar = document.getElementById("app-sidebar");
    if (sidebar) {
      sidebar.innerHTML = `
        <div class="sidebar-brand">
          <span class="brand-badge">Public Health GIS</span>
          <h1>${escapeHtml(CFG.APP_NAME)}</h1>
          <p>${escapeHtml(CFG.APP_SUBTITLE)}</p>
        </div>
        <nav class="sidebar-nav" aria-label="Primary Navigation">
          <div class="nav-section-label">Analytics Modules</div>
          <ul class="nav-list">${navLinksHtml}</ul>
        </nav>
        <div class="sidebar-footer">
          <div class="api-status-row">
            <span>Backend API:</span>
            <span id="api-health-pill" class="status-pill checking">
              <span class="status-dot"></span><span id="api-health-text">Checking...</span>
            </span>
          </div>
          <div id="api-health-time" style="font-size:.72rem;color:#94a3b8;margin-bottom:.35rem;">
            Verifying live /health endpoint...
          </div>
          <div style="margin-bottom:.65rem;word-break:break-all;font-size:.72rem;color:#94a3b8;">
            ${escapeHtml(CFG.API_BASE_URL)}
          </div>
          <button type="button" id="clear-cache-btn" class="btn btn-secondary btn-sm" style="width:100%;">
            Clear Cache &amp; Reload Live Data
          </button>
        </div>`;
    }

    const topbar = document.getElementById("mobile-topbar");
    if (topbar) {
      topbar.innerHTML = `<strong>${escapeHtml(CFG.APP_NAME)}</strong>
        <button type="button" class="menu-toggle-btn" id="mobile-menu-btn"
          aria-expanded="false" aria-controls="app-sidebar">Menu</button>`;
    }

    const footer = document.getElementById("app-footer");
    if (footer) {
      footer.innerHTML = `<span><strong>${escapeHtml(CFG.APP_NAME)}</strong> — Spatial Accessibility Modeling &amp; Facility Optimization</span>
        <span>Decision-support analytics powered by FastAPI &amp; OpenStreetMap data</span>`;
    }
    bindNavigationEvents();
  }

  function bindNavigationEvents() {
    const sidebar = document.getElementById("app-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    const menuButton = document.getElementById("mobile-menu-btn");
    const refreshButton = document.getElementById("clear-cache-btn");

    function closeDrawer() {
      sidebar?.classList.remove("open");
      backdrop?.classList.remove("open");
      menuButton?.setAttribute("aria-expanded", "false");
    }

    menuButton?.addEventListener("click", () => {
      const isOpen = sidebar.classList.toggle("open");
      backdrop?.classList.toggle("open", isOpen);
      menuButton.setAttribute("aria-expanded", String(isOpen));
    });
    backdrop?.addEventListener("click", closeDrawer);
    refreshButton?.addEventListener("click", () => {
      API.clearCache();
      window.location.reload();
    });
  }

  async function updateApiHealthBadge() {
    const pill = document.getElementById("api-health-pill");
    const text = document.getElementById("api-health-text");
    const time = document.getElementById("api-health-time");
    if (!pill || !text) return;

    try {
      const { data, meta } = await API.getHealth();
      if (data && data.status === "healthy") {
        pill.className = "status-pill online";
        text.textContent = "Operational";
        if (time) time.textContent = `Checked: ${formatTimestamp(meta.retrievedAt)}`;
      } else {
        pill.className = "status-pill offline";
        text.textContent = "Degraded";
        if (time) time.textContent = "Backend reported a non-healthy status.";
      }
    } catch (error) {
      pill.className = "status-pill offline";
      text.textContent = error.errorType || "Unavailable";
      if (time) time.textContent = error.message;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderNavigationShell();
    updateApiHealthBadge();

    const pageId = document.body.dataset.page;
    const registry = window.HealthAccessPages || {};
    if (pageId && typeof registry[pageId] === "function") registry[pageId]();
  });
})();
