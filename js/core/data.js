// Data loader (localhost /api/data + static ./public_data.json) and local admin nav helper

let lastLoadedPrivacySummary = null;
let lastLoadedPlaces = [];

export function getLastLoadedPrivacySummary() {
  return lastLoadedPrivacySummary;
}

export function getLastLoadedPlaces() {
  return lastLoadedPlaces;
}

  async function _fetchWithTimeout(url, timeoutMs) {
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      return fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    }
    if (typeof AbortController !== "undefined") {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    }
    return fetch(url);
  }

  async function loadFamilyData() {
    let loaded = null;
    const host = globalThis.location ? String(globalThis.location.hostname || "").toLowerCase() : "";
    const isLocalHost = host === "127.0.0.1" || host === "localhost";

    // 1. Query local server.py live API only on localhost (avoids guaranteed 404 on static hosts)
    if (isLocalHost) {
      try {
        const res = await _fetchWithTimeout(`/api/data?t=${Date.now()}`, 4000);
        if (res.ok) {
          const data = await res.json();
          if (data && (Array.isArray(data) || Array.isArray(data.members))) {
            loaded = data;
          }
        }
      } catch (err) {
        console.warn("Live API /api/data not reachable, trying static public_data.json...", err);
      }
    }

    // 2. Load ./public_data.json on static hosting using publish-time version hash + revalidation
    if (!loaded && globalThis.location && globalThis.location.protocol !== "file:") {
      try {
        const dataVersionMeta = typeof document !== "undefined"
          ? document.querySelector('meta[name="data-version"]')
          : null;
        const dataVersion = dataVersionMeta && dataVersionMeta.content ? dataVersionMeta.content.trim() : "";
        const dataUrl = dataVersion
          ? `./public_data.json?v=${encodeURIComponent(dataVersion)}`
          : "./public_data.json";
        const res = await fetch(dataUrl, { cache: dataVersion ? "default" : "no-cache" });
        if (res.ok) {
          loaded = await res.json();
        }
      } catch (err) {
        console.warn("fetch('./public_data.json') failed:", err);
      }
    }

    if (!loaded) {
      if (globalThis.location && globalThis.location.protocol === "file:") {
        throw new Error(
          "Direct file:// browsing cannot access local JSON or SQLite data. Launch 'python server.py' and open http://127.0.0.1:8000/"
        );
      }
      throw new Error(
        "Unable to load family data from /api/data or ./public_data.json. Ensure 'python server.py' is running locally."
      );
    }

    if (Array.isArray(loaded)) {
      lastLoadedPrivacySummary = null;
      lastLoadedPlaces = [];
      return {
        meta: {
          mode: "public",
          focus_member_id: null,
          branch_roots: [],
          default_expand_through_generation: 2,
        },
        members: loaded,
        relationships: [],
        unions: [],
        locations: [],
        places: [],
        media: [],
        stories: [],
        story_mentions: [],
        unsorted_photos: [],
      };
    }

    const meta = Object.assign(
      {
        mode: "public",
        focus_member_id: null,
        branch_roots: [],
        default_expand_through_generation: 2,
      },
      loaded.meta || {}
    );
    lastLoadedPrivacySummary = meta.privacy_summary || null;
    const places = Array.isArray(loaded.places) ? loaded.places : [];
    lastLoadedPlaces = places;

    return {
      meta,
      members: loaded.members || [],
      relationships: loaded.relationships || [],
      unions: loaded.unions || [],
      locations: loaded.locations || [],
      places,
      media: loaded.media || [],
      stories: loaded.stories || [],
      story_mentions: loaded.story_mentions || [],
      unsorted_photos: Array.isArray(loaded.unsorted_photos) ? loaded.unsorted_photos : [],
    };
  }


  function syncLocalAdminNavLink(mode, getSelectedMemberId) {
    if (typeof document === "undefined") return;
    const nav = document.querySelector(".site-header .nav-links");
    if (!nav) return;
    const existing = document.getElementById("nav-local-admin-link");
    if (mode !== "private") {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    let link = existing;
    if (!link) {
      link = document.createElement("a");
      link.id = "nav-local-admin-link";
      link.className = "nav-link nav-link-admin";
      link.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M12 20h9"></path>
          <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
        </svg>
        <span>Local Admin</span>
      `;
      nav.appendChild(link);
    }
    const mid = typeof getSelectedMemberId === "function" ? Number(getSelectedMemberId()) : null;
    link.href = mid ? `admin.html?id=${encodeURIComponent(String(mid))}` : "admin.html";
  }

export {
  loadFamilyData,
  syncLocalAdminNavLink,
};
