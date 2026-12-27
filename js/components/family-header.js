// Light DOM Web Component: <family-header active="tree|directory|anniversaries|media|admin">
import { syncLocalAdminNavLink } from "../core/data.js";

  let headerObserverInitialized = false;
  function initHeaderHeightObserver() {
    if (typeof document === "undefined" || headerObserverInitialized) return;
    const headerEl = document.querySelector(".site-header");
    if (!headerEl) return;
    headerObserverInitialized = true;
    const syncHeight = () => {
      const h = Math.ceil(headerEl.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty("--actual-header-height", `${h}px`);
      }
    };
    syncHeight();
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(headerEl);
    } else {
      globalThis.addEventListener("resize", syncHeight);
    }
  }

const NAV_ITEMS = [
  {
    key: "tree",
    href: "index.html",
    label: "Family Tree",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="5" r="3"></circle><circle cx="5" cy="19" r="3"></circle><circle cx="19" cy="19" r="3"></circle><path d="M12 8v4M5 16l5-4M19 16l-5-4"></path></svg>`,
  },
  {
    key: "directory",
    href: "directory.html",
    label: "Directory",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"></rect><circle cx="9" cy="10" r="2"></circle><path d="M15 8h2M15 12h2M7 16h10"></path></svg>`,
  },
  {
    key: "anniversaries",
    href: "anniversaries.html",
    label: "Anniversaries",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`,
  },
  {
    key: "media",
    href: "media.html",
    label: "Media",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`,
  },
];

const ADMIN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"></path></svg>`;
const MODE_STORAGE_KEY = "family_registry_mode";

function _isLocalHost() {
  const host = globalThis.location ? String(globalThis.location.hostname || "").toLowerCase() : "";
  return host === "127.0.0.1" || host === "localhost";
}

function _readCachedMode() {
  if (!_isLocalHost() || typeof sessionStorage === "undefined") return "";
  try {
    const val = (sessionStorage.getItem(MODE_STORAGE_KEY) || "").trim().toLowerCase();
    return val === "private" || val === "public" ? val : "";
  } catch {
    return "";
  }
}

function _writeCachedMode(mode) {
  if (!_isLocalHost() || typeof sessionStorage === "undefined") return;
  try {
    if (mode === "private" || mode === "public") {
      sessionStorage.setItem(MODE_STORAGE_KEY, mode);
    } else {
      sessionStorage.removeItem(MODE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

class FamilyHeaderElement extends HTMLElement {
  static get observedAttributes() {
    return ["active", "mode"];
  }

  constructor() {
    super();
    this._getSelectedMemberId = null;
  }

  connectedCallback() {
    if (!this.getAttribute("mode")) {
      const cached = _readCachedMode();
      if (cached) this.setAttribute("mode", cached);
    }
    this._render();
    this._applyMode();
    initHeaderHeightObserver();
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal || !this.isConnected) return;
    if (name === "active") {
      this._render();
      this._applyMode();
    } else if (name === "mode") {
      this._applyMode();
    }
  }

  setMode(mode, getSelectedMemberId) {
    this._getSelectedMemberId = typeof getSelectedMemberId === "function" ? getSelectedMemberId : null;
    const normalized = String(mode || "").trim().toLowerCase();
    _writeCachedMode(normalized);
    if (normalized) {
      this.setAttribute("mode", normalized);
    } else {
      this.removeAttribute("mode");
    }
    if (this.isConnected) {
      this._applyMode();
    }
  }

  _render() {
    const rawActive = (this.getAttribute("active") || "").trim().toLowerCase();
    const active = rawActive === "photos" ? "media" : rawActive;
    const linksHtml = NAV_ITEMS.map((item) => {
      const isActive = item.key === active;
      const cls = isActive ? "nav-link active" : "nav-link";
      const current = isActive ? ' aria-current="page"' : "";
      return `<a href="${item.href}" class="${cls}"${current}>${item.svg}${item.label}</a>`;
    }).join("");

    const adminLinkHtml =
      active === "admin"
        ? `<a href="admin.html" id="nav-local-admin-link" class="nav-link nav-link-admin active" aria-current="page">${ADMIN_SVG}<span>Local Admin</span></a>`
        : "";

    this.innerHTML = `
      <header class="site-header">
        <div class="header-container">
          <a href="index.html" class="brand">
            <div class="brand-icon">
              <img src="res/logo/logo.jpg" alt="Brito Fernandez Family Archive logo" class="brand-logo">
            </div>
            <span class="brand-text">
              <span class="brand-title">Brito Fernandez Family Archive</span>
              <span class="brand-badge">Preview</span>
            </span>
          </a>
          <nav class="nav-links" aria-label="Primary">
            ${linksHtml}
            ${adminLinkHtml}
          </nav>
        </div>
      </header>
    `;
  }

  _applyMode() {
    const active = (this.getAttribute("active") || "").trim().toLowerCase();
    const mode = (this.getAttribute("mode") || "").trim().toLowerCase();
    if (active !== "admin" && mode) {
      syncLocalAdminNavLink(mode, this._getSelectedMemberId);
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("family-header")) {
  customElements.define("family-header", FamilyHeaderElement);
}

export { initHeaderHeightObserver, FamilyHeaderElement };
