import {
  escapeHtml,
  normalizeSearchText,
  isMemberLiving,
  getInitials,
  formatMemberFullName,
  formatGenerationLabel,
  getYearFromDate,
  formatSafeLocationPlace,
} from "../core/format.js";
import { getMemberPortraitUrl } from "../core/media.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { buildFamilyGraphIndex } from "../core/graph.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import {
  populateMemberDrawer,
  initDrawerEvents,
  getPersistedDrawerMemberId,
  clearPersistedDrawerState,
} from "../components/member-drawer.js";

async function initDirectoryPage() {
      initHeaderHeightObserver();

      const BATCH_SIZE = 80;
      let allMembers = [];
      let allRelationships = [];
      let dataMode = "public";
      let dataPrivacySummary = null;
      let currentDrawerMemberId = null;
      let memberMap = new Map();
      let parentsMap = new Map();
      let childrenMap = new Map();
      let currentFilter = "all";
      let currentGender = "all";
      let currentGen = "all";
      let currentDecade = "all";
      let currentSurname = "all";
      let currentCountry = "all";
      let currentSort = "generation";
      let searchQuery = "";
      let searchDebounceTimer = null;
      let currentFiltered = [];
      let renderedCount = 0;

      const grid = document.getElementById("directory-grid");
      const searchInput = document.getElementById("search-input");
      const searchClear = document.getElementById("search-clear");
      const countEl = document.getElementById("member-count");
      const statusSelect = document.getElementById("directory-status");
      const genderSelect = document.getElementById("directory-gender");
      const genSelect = document.getElementById("directory-generation");
      const decadeSelect = document.getElementById("directory-decade");
      const surnameSelect = document.getElementById("directory-surname");
      const countrySelect = document.getElementById("directory-country");
      const sortSelect = document.getElementById("directory-sort");
      const selectMeasureCanvas = document.createElement("canvas");
      const loadMoreWrap = document.getElementById("directory-load-more");
      const loadMoreBtn = document.getElementById("btn-load-more");
      const sentinelEl = document.getElementById("directory-sentinel");

      function precomputeMemberSearchFields(members) {
        members.forEach((m) => {
          const birthYear = getYearFromDate(m.birth_date, m.birth_year);
          const fullName = formatMemberFullName(m);

          m._birthYear = birthYear;
          m._sortName = normalizeSearchText(fullName);
          m._countries = new Set(
            (Array.isArray(m.locations) ? m.locations : [])
              .map((l) => normalizeSearchText((l && l.country) || ""))
              .filter(Boolean)
          );
          m._searchIndex = normalizeSearchText(
            [
              m.first_name,
              m.second_name,
              m.last_name,
              m.second_last_name,
              fullName,
              m.nickname,
              m.notes,
            ]
              .filter(Boolean)
              .join(" ")
          );
        });
      }

      const loadingTextEl = document.getElementById("directory-loading-text");
      const slowLoadTimerId = setTimeout(() => {
        if (loadingTextEl && loadingTextEl.isConnected) {
          loadingTextEl.textContent = "Still loading members...";
        }
      }, 4000);

      try {
        const rawData = await loadFamilyData();
        dataMode = (rawData.meta && rawData.meta.mode) || "public";
        dataPrivacySummary = (rawData.meta && rawData.meta.privacy_summary) || null;
        allMembers = (rawData.members || []).filter((m) => {
          const fullName = formatMemberFullName(m);
          return fullName && !fullName.toLowerCase().includes("(unrecorded)");
        });
        allRelationships = rawData.relationships || [];

        precomputeMemberSearchFields(allMembers);
        const headerEl = document.querySelector("family-header");
        if (headerEl && typeof headerEl.setMode === "function") {
          headerEl.setMode(dataMode, () => currentDrawerMemberId);
        } else {
          syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
        }

        const graphIndex = buildFamilyGraphIndex(allMembers, allRelationships);
        memberMap = graphIndex.memberMap;
        parentsMap = graphIndex.parentsMap;
        childrenMap = graphIndex.childrenMap;

        buildDynamicGenerationFilters();
        buildDynamicDecadeFilter();
        buildDynamicSurnameFilter();
        buildDynamicCountryFilter();
        renderDirectory();

        const persistedDrawerId = getPersistedDrawerMemberId();
        if (persistedDrawerId !== null) {
          const persistedNum = Number(persistedDrawerId);
          if (Number.isFinite(persistedNum) && memberMap.has(persistedNum)) {
            openDrawer(persistedNum);
          } else {
            clearPersistedDrawerState();
          }
        }
      } catch (err) {
        console.error("Error loading directory data:", err);
        countEl.textContent = "Unable to load members.";
        if (loadMoreWrap) loadMoreWrap.hidden = true;
        renderEmptyState(
          "Unable to load data",
          err.message || "Could not load directory data."
        );
      } finally {
        clearTimeout(slowLoadTimerId);
      }

      function buildDynamicGenerationFilters() {
        if (!genSelect) return;
        const distinctGens = Array.from(
          new Set(
            allMembers
              .map((m) => m.generation)
              .filter((g) => g !== null && g !== undefined && Number.isFinite(Number(g)))
              .map((g) => Number(g))
          )
        ).sort((a, b) => a - b);

        genSelect.innerHTML =
          `<option value="all">All</option>` +
          distinctGens
            .map((g) => {
              const label = `Gen ${g}`;
              return `<option value="${escapeHtml(g)}">${escapeHtml(label)}</option>`;
            })
            .join("");
        genSelect.value = currentGen;
        fitSelectToSelection(genSelect);
      }

      function fitSelectToSelection(selectEl) {
        if (!selectEl || selectEl.selectedIndex < 0) return;
        const opt = selectEl.options[selectEl.selectedIndex];
        const text = opt ? opt.textContent : "";
        const cs = window.getComputedStyle(selectEl);
        const ctx = selectMeasureCanvas.getContext("2d");
        if (!ctx) return;
        ctx.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const textWidth = Math.ceil(ctx.measureText(text).width);
        const padLeft = parseFloat(cs.paddingLeft) || 10;
        const padRight = parseFloat(cs.paddingRight) || 24;
        const borderW = (parseFloat(cs.borderLeftWidth) || 1) + (parseFloat(cs.borderRightWidth) || 1);
        const arrowAllowance = padRight < 18 ? 22 : 4;
        selectEl.style.minWidth = "0";
        selectEl.style.maxWidth = "100%";
        selectEl.style.width = `${textWidth + padLeft + padRight + borderW + arrowAllowance}px`;
      }

      function buildDynamicDecadeFilter() {
        if (!decadeSelect) return;
        const decades = Array.from(
          new Set(
            allMembers
              .map((m) => m._birthYear)
              .filter((y) => Number.isFinite(y))
              .map((y) => Math.floor(y / 10) * 10)
          )
        ).sort((a, b) => a - b);

        decadeSelect.innerHTML =
          `<option value="all">All</option>` +
          decades.map((d) => `<option value="${d}">${d}s</option>`).join("");
        decadeSelect.value = currentDecade;
        fitSelectToSelection(decadeSelect);
      }

      function buildDynamicSurnameFilter() {
        if (!surnameSelect) return;
        const surnameMap = new Map();
        allMembers.forEach((m) => {
          [m.last_name, m.second_last_name].forEach((raw) => {
            const label = (raw || "").trim();
            if (!label || label.toLowerCase().includes("(unrecorded)")) return;
            const norm = normalizeSearchText(label);
            if (norm && !surnameMap.has(norm)) {
              surnameMap.set(norm, label);
            }
          });
        });

        const sortedSurnames = Array.from(surnameMap.entries()).sort((a, b) =>
          a[1].localeCompare(b[1], undefined, { sensitivity: "base" })
        );

        surnameSelect.innerHTML =
          `<option value="all">All</option>` +
          sortedSurnames
            .map(([norm, label]) => `<option value="${escapeHtml(norm)}">${escapeHtml(label)}</option>`)
            .join("");
        surnameSelect.value = currentSurname;
        fitSelectToSelection(surnameSelect);
      }

      function buildDynamicCountryFilter() {
        if (!countrySelect) return;
        const countryMap = new Map();
        allMembers.forEach((m) => {
          (Array.isArray(m.locations) ? m.locations : []).forEach((l) => {
            const label = ((l && l.country) || "").trim();
            if (!label || label.toLowerCase().includes("(unrecorded)")) return;
            const norm = normalizeSearchText(label);
            if (norm && !countryMap.has(norm)) {
              countryMap.set(norm, label);
            }
          });
        });

        const sortedCountries = Array.from(countryMap.entries()).sort((a, b) =>
          a[1].localeCompare(b[1], undefined, { sensitivity: "base" })
        );

        countrySelect.innerHTML =
          `<option value="all">All</option>` +
          sortedCountries
            .map(([norm, label]) => `<option value="${escapeHtml(norm)}">${escapeHtml(label)}</option>`)
            .join("");
        countrySelect.value = currentCountry;
        fitSelectToSelection(countrySelect);
      }

      if (statusSelect) {
        fitSelectToSelection(statusSelect);
        statusSelect.addEventListener("change", (e) => {
          currentFilter = e.target.value || "all";
          fitSelectToSelection(statusSelect);
          renderDirectory();
        });
      }

      if (genderSelect) {
        fitSelectToSelection(genderSelect);
        genderSelect.addEventListener("change", (e) => {
          currentGender = e.target.value || "all";
          fitSelectToSelection(genderSelect);
          renderDirectory();
        });
      }

      if (genSelect) {
        genSelect.addEventListener("change", (e) => {
          currentGen = e.target.value || "all";
          fitSelectToSelection(genSelect);
          renderDirectory();
        });
      }

      if (decadeSelect) {
        decadeSelect.addEventListener("change", (e) => {
          currentDecade = e.target.value || "all";
          fitSelectToSelection(decadeSelect);
          renderDirectory();
        });
      }

      if (surnameSelect) {
        surnameSelect.addEventListener("change", (e) => {
          currentSurname = e.target.value || "all";
          fitSelectToSelection(surnameSelect);
          renderDirectory();
        });
      }

      if (countrySelect) {
        countrySelect.addEventListener("change", (e) => {
          currentCountry = e.target.value || "all";
          fitSelectToSelection(countrySelect);
          renderDirectory();
        });
      }

      if (sortSelect) {
        fitSelectToSelection(sortSelect);
        sortSelect.addEventListener("change", (e) => {
          currentSort = e.target.value || "generation";
          fitSelectToSelection(sortSelect);
          renderDirectory();
        });
      }

      // Debounced real-time search input listener
      searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value.trim();
        searchClear.classList.toggle("visible", searchQuery.length > 0);
        if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
          searchDebounceTimer = null;
          renderDirectory();
        }, 150);
      });

      searchClear.addEventListener("click", () => {
        searchInput.value = "";
        searchQuery = "";
        searchClear.classList.remove("visible");
        if (searchDebounceTimer) {
          clearTimeout(searchDebounceTimer);
          searchDebounceTimer = null;
        }
        searchInput.focus();
        renderDirectory();
      });

      function compareMembers(a, b, sortKey) {
        if (sortKey === "name_asc") {
          return (a._sortName || "").localeCompare(b._sortName || "") || (Number(a.id) - Number(b.id));
        }
        if (sortKey === "name_desc") {
          return (b._sortName || "").localeCompare(a._sortName || "") || (Number(a.id) - Number(b.id));
        }
        if (sortKey === "birth_asc") {
          const ay = a._birthYear;
          const by = b._birthYear;
          if (ay === null && by === null) return (a._sortName || "").localeCompare(b._sortName || "");
          if (ay === null) return 1;
          if (by === null) return -1;
          return ay - by || (a._sortName || "").localeCompare(b._sortName || "") || (Number(a.id) - Number(b.id));
        }
        if (sortKey === "birth_desc") {
          const ay = a._birthYear;
          const by = b._birthYear;
          if (ay === null && by === null) return (a._sortName || "").localeCompare(b._sortName || "");
          if (ay === null) return 1;
          if (by === null) return -1;
          return by - ay || (a._sortName || "").localeCompare(b._sortName || "") || (Number(a.id) - Number(b.id));
        }
        // Default: generation (Generation ascending, nulls last, then Name A-Z)
        const ag = a.generation !== null && a.generation !== undefined && Number.isFinite(Number(a.generation))
          ? Number(a.generation)
          : Infinity;
        const bg = b.generation !== null && b.generation !== undefined && Number.isFinite(Number(b.generation))
          ? Number(b.generation)
          : Infinity;
        if (ag !== bg) return ag - bg;
        return (a._sortName || "").localeCompare(b._sortName || "") || (Number(a.id) - Number(b.id));
      }

      function updateCountAndLoadMore() {
        const totalFiltered = currentFiltered.length;
        const totalAll = allMembers.length;
        if (totalFiltered === 0) {
          countEl.textContent = `Showing 0 of ${totalAll} member${totalAll === 1 ? "" : "s"}`;
        } else if (renderedCount < totalFiltered) {
          countEl.textContent = `Showing ${renderedCount} of ${totalFiltered} matching members (${totalAll} total)`;
        } else {
          countEl.textContent = `Showing ${totalFiltered} of ${totalAll} member${totalAll === 1 ? "" : "s"}`;
        }

        if (loadMoreWrap && loadMoreBtn) {
          const remaining = totalFiltered - renderedCount;
          if (remaining > 0) {
            loadMoreWrap.hidden = false;
            loadMoreBtn.textContent = `Load more (${remaining} remaining)`;
          } else {
            loadMoreWrap.hidden = true;
          }
        }
      }

      function appendNextBatch() {
        if (renderedCount >= currentFiltered.length) return;
        const nextSlice = currentFiltered.slice(renderedCount, renderedCount + BATCH_SIZE);
        if (nextSlice.length === 0) return;
        grid.insertAdjacentHTML("beforeend", nextSlice.map(createMemberCard).join(""));
        renderedCount += nextSlice.length;
        updateCountAndLoadMore();
      }

      function renderDirectory() {
        const normQuery = normalizeSearchText(searchQuery);
        const filtered = allMembers.filter((m) => {
          const living = isMemberLiving(m.is_living);
          if (currentFilter === "living" && !living) return false;
          if (currentFilter === "deceased" && living) return false;

          if (currentGender !== "all" && m.gender !== currentGender) return false;

          if (currentGen !== "all") {
            const targetGen = parseInt(currentGen, 10);
            if (Number(m.generation) !== targetGen) return false;
          }

          if (currentDecade !== "all") {
            const targetDecade = parseInt(currentDecade, 10);
            if (!Number.isFinite(m._birthYear) || Math.floor(m._birthYear / 10) * 10 !== targetDecade) {
              return false;
            }
          }

          if (currentSurname !== "all") {
            const ln = normalizeSearchText(m.last_name || "");
            const sln = normalizeSearchText(m.second_last_name || "");
            if (ln !== currentSurname && sln !== currentSurname) return false;
          }

          if (currentCountry !== "all" && !(m._countries && m._countries.has(currentCountry))) {
            return false;
          }

          if (normQuery && !(m._searchIndex || "").includes(normQuery)) {
            return false;
          }

          return true;
        });

        filtered.sort((a, b) => compareMembers(a, b, currentSort));
        currentFiltered = filtered;
        renderedCount = 0;

        if (filtered.length === 0) {
          updateCountAndLoadMore();
          if (searchQuery) {
            renderEmptyState(
              "No matches found",
              `No family members matched "${searchQuery}". Try another name or nickname.`
            );
          } else {
            renderEmptyState("No members available", "There are currently no members matching this filter.");
          }
          return;
        }

        grid.innerHTML = "";
        appendNextBatch();
      }

      if (loadMoreBtn) {
        loadMoreBtn.addEventListener("click", appendNextBatch);
      }

      if (sentinelEl && "IntersectionObserver" in window) {
        const sentinelObserver = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              appendNextBatch();
            }
          },
          { root: null, rootMargin: "300px" }
        );
        sentinelObserver.observe(sentinelEl);
      }

      // Single delegated event listeners on #directory-grid
      grid.addEventListener("click", (e) => {
        const card = e.target.closest && e.target.closest(".member-card");
        if (!card) return;
        const id = parseInt(card.dataset.id, 10);
        if (id) openDrawer(id);
      });

      grid.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const card = e.target.closest && e.target.closest(".member-card");
        if (!card) return;
        e.preventDefault();
        const id = parseInt(card.dataset.id, 10);
        if (id) openDrawer(id);
      });

      grid.addEventListener(
        "error",
        (e) => {
          const img = e.target;
          if (!img || img.tagName !== "IMG" || !img.dataset || img.dataset.fallbackInitials === undefined) {
            return;
          }
          const replacement = document.createElement("div");
          replacement.className = img.dataset.fallbackClass || "card-initials";
          replacement.textContent = img.dataset.fallbackInitials || "?";
          if (img.parentNode) {
            img.parentNode.replaceChild(replacement, img);
          }
        },
        true
      );

      function createMemberCard(m) {
        const initials = getInitials(m.first_name || m.second_name, m.last_name || m.second_last_name);
        const fullName = formatMemberFullName(m);
        const portrait = getMemberPortraitUrl(m);
        const avatarHtml = portrait
          ? `<img src="${escapeHtml(portrait)}" class="card-avatar" alt="${escapeHtml(fullName)}" data-fallback-initials="${escapeHtml(initials)}" data-fallback-class="card-initials">`
          : `<div class="card-initials">${escapeHtml(initials)}</div>`;

        const living = isMemberLiving(m.is_living);
        const nickHtml = m.nickname ? `<div class="card-nickname">"${escapeHtml(m.nickname)}"</div>` : "";
        const genLabel = formatGenerationLabel(m.generation, m.gender, true);
        const bYear = m._birthYear;
        const firstSafeLoc = (m.locations && m.locations.length > 0)
          ? formatSafeLocationPlace(m.locations[0])
          : "";
        const vitalSnippet = m.birth_place || m.current_residence || firstSafeLoc || m.occupation || "";
        const compactBio = m.bio ? String(m.bio).replace(/\s+/g, " ").trim() : "";

        return `
          <article class="member-card" data-id="${escapeHtml(m.id)}" tabindex="0" role="button" aria-label="View profile for ${escapeHtml(fullName)}">
            <div class="card-top">
              <div class="card-avatar-wrap">
                ${avatarHtml}
              </div>
              <div class="card-identity">
                <h2 class="card-name">${escapeHtml(fullName)}</h2>
                ${nickHtml}
              </div>
            </div>
            <div class="card-badges">
              <span class="badge ${living ? "badge-living" : "badge-deceased"}">
                ${living ? "Living" : "Deceased"}
              </span>
              <span class="badge badge-gen">${escapeHtml(genLabel)}</span>
              ${bYear !== null ? `<span class="badge badge-year">b. ${escapeHtml(bYear)}</span>` : ""}
            </div>
            ${vitalSnippet ? `<p class="card-vital-snippet">${escapeHtml(vitalSnippet)}</p>` : ""}
            ${compactBio ? `<p class="card-bio">${escapeHtml(compactBio)}</p>` : ""}
          </article>
        `;
      }

      function renderEmptyState(title, message) {
        grid.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
            </div>
            <h3 class="empty-state-title">${escapeHtml(title)}</h3>
            <p class="empty-state-text">${escapeHtml(message)}</p>
          </div>
        `;
      }

      function openDrawer(id) {
        const m = memberMap.get(id);
        if (!m) return;
        currentDrawerMemberId = m.id;
        syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
        populateMemberDrawer(m, {
          memberMap,
          parentsMap,
          childrenMap,
          mode: dataMode,
          privacySummary: dataPrivacySummary,
          onNavigateMember: openDrawer,
        });
      }

      initDrawerEvents(() => {
        currentDrawerMemberId = null;
        syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
      });

      window.addEventListener("family:member-photo-updated", () => {
        renderDirectory();
      });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDirectoryPage, { once: true });
} else {
  initDirectoryPage();
}
