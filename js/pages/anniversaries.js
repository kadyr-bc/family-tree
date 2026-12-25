import {
  MONTH_NAMES,
  MONTH_SHORT,
  escapeHtml,
  isMemberLiving,
  formatMemberFullName,
  parsePartialDate,
  formatPartialDate,
  formatBirthAgeBadge,
} from "../core/format.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { buildFamilyGraphIndex } from "../core/graph.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import {
  populateMemberDrawer,
  initDrawerEvents,
  getPersistedDrawerMemberId,
  clearPersistedDrawerState,
} from "../components/member-drawer.js";
import { attachNfdMemberPicker } from "../components/nfd-picker.js";

const EVENT_TYPE_ORDER = { birthday: 0, marriage: 1, passing: 2 };
const MARRIAGE_UNION_TYPES = new Set(["married", "marriage", "civil_union"]);

const WEDDING_ANNIVERSARY_TERMS = {
  1: "Paper",
  2: "Cotton",
  3: "Leather",
  4: "Linen",
  5: "Wood",
  6: "Iron",
  7: "Wool",
  8: "Bronze",
  9: "Pottery",
  10: "Tin",
  11: "Steel",
  12: "Silk",
  13: "Lace",
  14: "Ivory",
  15: "Crystal",
  20: "China",
  25: "Silver",
  30: "Pearl",
  35: "Coral",
  40: "Ruby",
  45: "Sapphire",
  50: "Gold",
  55: "Emerald",
  60: "Diamond",
  65: "Blue Sapphire",
  70: "Platinum",
  75: "Diamond",
  80: "Oak",
};

const EVENT_ICONS = {
  birthday: `<svg class="chip-type-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 21h20"></path><path d="M4 21v-8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8"></path><path d="M4 15.5c1.5 0 2.5 1.5 4 1.5s2.5-1.5 4-1.5 2.5 1.5 4 1.5 2.5-1.5 4-1.5"></path><path d="M12 11V7.5"></path><path d="M12 3.2c1.2 1.5 1.2 2.9 0 3.6-1.2-.7-1.2-2.1 0-3.6z"></path></svg>`,
  passing: `<svg class="chip-type-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 9.5c-1.8-2.3-4.8-2.3-5.8-.3l-.7 1.3C12.2 6.5 8.5 4.2 5.2 4.5 6.5 7.8 7.4 10.6 9.5 12.8L3.2 17.2l5.6.6c5.4.4 9.6-2.6 10-6.6L21 9.5z"></path></svg>`,
  marriage: `<svg class="chip-type-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8.5" cy="12" r="5.5"></circle><circle cx="15.5" cy="12" r="5.5"></circle></svg>`,
};

async function initAnniversariesPage() {
      initHeaderHeightObserver();

      // Monday-first week days
      const WEEKDAYS_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

      let allMembers = [];
      let allUnions = [];
      let dataMode = "public";
      let dataPrivacySummary = null;
      let currentDrawerMemberId = null;
      let memberMap = new Map();
      let parentsMap = new Map();
      let childrenMap = new Map();
      let monthEvents = Array.from({ length: 12 }, () => []);
      let eventCounts = { all: 0, birthday: 0, passing: 0, marriage: 0 };
      let activeTypeFilter = "all";
      let activeMonthIdx = new Date().getMonth();
      let toastTimerId = null;
      let pickerHandle = null;

      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonthIdx = now.getMonth();
      const todayDate = now.getDate();

      const monthBar = document.getElementById("month-bar");
      const monthsStream = document.getElementById("months-stream");
      const memberSearchInput = document.getElementById("member-search");
      const searchClearBtn = document.getElementById("search-clear");
      const searchToast = document.getElementById("search-toast");
      const jumpCurrentBtn = document.getElementById("btn-jump-current-month");
      const typeFiltersEl = document.getElementById("cal-type-filters");

      function initMonthBarHeightObserver() {
        const stickyHeader = document.getElementById("calendar-header") || monthBar;
        if (!stickyHeader || typeof document === "undefined") return;
        const root = document.documentElement;
        const update = () => {
          const rect = stickyHeader.getBoundingClientRect();
          if (rect && rect.height > 0) {
            root.style.setProperty("--month-bar-height", `${Math.ceil(rect.height)}px`);
          }
        };
        update();
        if (typeof ResizeObserver === "function") {
          const ro = new ResizeObserver(update);
          ro.observe(stickyHeader);
        }
        window.addEventListener("resize", update, { passive: true });
      }

      if (jumpCurrentBtn) {
        jumpCurrentBtn.addEventListener("click", () => {
          const targetEl = document.getElementById(`month-section-${currentMonthIdx}`);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
            setActivePill(currentMonthIdx);
          }
        });
      }

      function applyTypeFilter(nextType) {
        const normalized = ["all", "birthday", "passing", "marriage"].includes(nextType) ? nextType : "all";
        if (activeTypeFilter === normalized) return;
        activeTypeFilter = normalized;
        if (typeFiltersEl) {
          typeFiltersEl.querySelectorAll(".cal-filter-btn").forEach((btn) => {
            const isMatch = btn.dataset.type === activeTypeFilter;
            btn.classList.toggle("active", isMatch);
            btn.setAttribute("aria-pressed", isMatch ? "true" : "false");
          });
        }
        updateSearchPlaceholder();
        buildMonthBar();
        renderAllMonths();
        setActivePill(activeMonthIdx);
      }

      if (typeFiltersEl) {
        typeFiltersEl.addEventListener("click", (e) => {
          const btn = e.target.closest && e.target.closest(".cal-filter-btn");
          if (!btn || !btn.dataset.type) return;
          applyTypeFilter(btn.dataset.type);
        });
      }

      const loadingTextEl = document.getElementById("calendar-loading-text");
      const slowLoadTimerId = setTimeout(() => {
        if (loadingTextEl && loadingTextEl.isConnected) {
          loadingTextEl.textContent = "Still loading anniversaries...";
        }
      }, 4000);

      try {
        const rawData = await loadFamilyData();
        dataMode = (rawData.meta && rawData.meta.mode) || "public";
        dataPrivacySummary = (rawData.meta && rawData.meta.privacy_summary) || null;
        allMembers = rawData.members || [];
        const allRelationships = rawData.relationships || [];
        allUnions = extractUniqueUnions(rawData.unions, allMembers);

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

        processAnniversaries();
        buildMonthBar();
        initMonthBarHeightObserver();
        renderAllMonths();
        setupScrollSpy();

        pickerHandle = attachNfdMemberPicker({
          inputEl: memberSearchInput,
          clearBtnEl: searchClearBtn,
          members: allMembers,
          onSelect: (m) => focusMemberInCalendar(m.id),
          onNoMatch: (q) => showToast(`No member found for "${q}"`),
          onClear: () => {
            document.querySelectorAll(".birthday-chip.chip-highlight").forEach((c) => c.classList.remove("chip-highlight"));
          },
          maxResults: 25,
        });

        // Always open at the current month on every page load
        if ("scrollRestoration" in history) {
          history.scrollRestoration = "manual";
        }
        const currentSectionEl = document.getElementById(`month-section-${currentMonthIdx}`);
        if (currentMonthIdx > 0 && currentSectionEl) {
          requestAnimationFrame(() => {
            currentSectionEl.scrollIntoView({ behavior: "auto", block: "start" });
            setActivePill(currentMonthIdx);
          });
        } else {
          window.scrollTo(0, 0);
          setActivePill(currentMonthIdx);
        }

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
        console.error("Error loading anniversary data:", err);
        monthsStream.innerHTML = `
          <div class="calendar-error-card">
            <p class="calendar-error-title">Could not load family calendar</p>
            <p class="calendar-error-msg">${escapeHtml(err.message || "Unknown error")}</p>
          </div>
        `;
      } finally {
        clearTimeout(slowLoadTimerId);
      }

      function extractUniqueUnions(topLevelUnions, members) {
        if (Array.isArray(topLevelUnions) && topLevelUnions.length > 0) {
          return topLevelUnions;
        }
        const seen = new Set();
        const result = [];
        (members || []).forEach((m) => {
          (Array.isArray(m.unions) ? m.unions : []).forEach((u) => {
            if (!u) return;
            const key = u.id !== null && u.id !== undefined
              ? `id:${u.id}`
              : `p:${[u.partner1_id ?? "", u.partner2_id ?? ""].sort().join("-")}:${u.start_date || ""}`;
            if (seen.has(key)) return;
            seen.add(key);
            result.push(u);
          });
        });
        return result;
      }

      function formatPassingBadge(year) {
        if (year === null || year === undefined) return "";
        const yrs = currentYear - year;
        if (yrs > 0) {
          return `d. ${year} (${yrs} ${yrs === 1 ? "yr" : "yrs"})`;
        }
        return `d. ${year}`;
      }

      function getMarriageBadgeParts(year, endYear, bothLiving, isEnded) {
        if (year === null || year === undefined) {
          return { metaText: "", milestone: "", fullText: "" };
        }
        if (endYear !== null && endYear !== undefined) {
          const metaText = endYear === year ? `m. ${year}` : `m. ${year}–${endYear}`;
          return { metaText, milestone: "", fullText: metaText };
        }
        if (!isEnded && bothLiving) {
          const yrs = currentYear - year;
          if (yrs > 0) {
            const metaText = `m. ${year} (${yrs} ${yrs === 1 ? "yr" : "yrs"})`;
            const milestone = WEDDING_ANNIVERSARY_TERMS[yrs] || "";
            const fullText = milestone
              ? `m. ${year} (${yrs} ${yrs === 1 ? "yr" : "yrs"} · ${milestone})`
              : metaText;
            return { metaText, milestone, fullText };
          }
        }
        const metaText = `m. ${year}`;
        return { metaText, milestone: "", fullText: metaText };
      }

      function updateSearchPlaceholder() {
        if (!memberSearchInput) return;
        const labelMap = {
          all: `${eventCounts.all} ${eventCounts.all === 1 ? "anniversary" : "anniversaries"}`,
          birthday: `${eventCounts.birthday} ${eventCounts.birthday === 1 ? "birthday" : "birthdays"}`,
          passing: `${eventCounts.passing} ${eventCounts.passing === 1 ? "passing" : "passings"}`,
          marriage: `${eventCounts.marriage} ${eventCounts.marriage === 1 ? "wedding" : "weddings"}`,
        };
        const target = labelMap[activeTypeFilter] || labelMap.all;
        memberSearchInput.placeholder = `Search ${target}...`;
        memberSearchInput.setAttribute("aria-label", `Search ${target}`);
      }

      function getFilteredMonthEvents(moIdx) {
        const list = monthEvents[moIdx] || [];
        if (activeTypeFilter === "all") return list;
        return list.filter((item) => item.type === activeTypeFilter);
      }

      function formatMonthBadgeText(count) {
        if (activeTypeFilter === "birthday") {
          return `${count} ${count === 1 ? "Birthday" : "Birthdays"}`;
        }
        if (activeTypeFilter === "passing") {
          return `${count} ${count === 1 ? "Passing" : "Passings"}`;
        }
        if (activeTypeFilter === "marriage") {
          return `${count} ${count === 1 ? "Wedding" : "Weddings"}`;
        }
        return `${count} ${count === 1 ? "Anniversary" : "Anniversaries"}`;
      }

      // Only events with a known month & day (precision === 'ymd') appear on exact calendar cells
      function processAnniversaries() {
        monthEvents = Array.from({ length: 12 }, () => []);
        eventCounts = { all: 0, birthday: 0, passing: 0, marriage: 0 };

        allMembers.forEach((m) => {
          const fullName = formatMemberFullName(m);

          const parsedBirth = parsePartialDate(m.birth_date);
          if (parsedBirth.month !== null && parsedBirth.day !== null) {
            const mo = parsedBirth.month - 1;
            monthEvents[mo].push({
              type: "birthday",
              chipId: `chip-birthday-${m.id}`,
              member: m,
              memberIds: [m.id],
              primaryMemberId: m.id,
              year: parsedBirth.year,
              month: mo,
              day: parsedBirth.day,
              rawDate: parsedBirth.raw,
              sortName: fullName,
            });
            eventCounts.birthday++;
            eventCounts.all++;
          }

          const parsedDeath = parsePartialDate(m.death_date);
          if (parsedDeath.month !== null && parsedDeath.day !== null) {
            const mo = parsedDeath.month - 1;
            monthEvents[mo].push({
              type: "passing",
              chipId: `chip-passing-${m.id}`,
              member: m,
              memberIds: [m.id],
              primaryMemberId: m.id,
              year: parsedDeath.year,
              month: mo,
              day: parsedDeath.day,
              rawDate: parsedDeath.raw,
              sortName: fullName,
            });
            eventCounts.passing++;
            eventCounts.all++;
          }
        });

        allUnions.forEach((u, idx) => {
          if (!u) return;
          const normType = String(u.union_type || "").trim().toLowerCase();
          const normEnd = String(u.end_reason || "").trim().toLowerCase();
          if (!MARRIAGE_UNION_TYPES.has(normType) || normEnd) {
            return;
          }
          const parsedStart = parsePartialDate(u.start_date);
          if (parsedStart.month === null || parsedStart.day === null) return;

          const p1 = u.partner1_id !== null && u.partner1_id !== undefined ? (memberMap.get(u.partner1_id) || null) : null;
          const p2 = u.partner2_id !== null && u.partner2_id !== undefined ? (memberMap.get(u.partner2_id) || null) : null;
          const p1Raw = p1 ? formatMemberFullName(p1) : String(u.partner1_name || "").trim();
          const p2Raw = p2 ? formatMemberFullName(p2) : String(u.partner2_name || "").trim();
          const p1Name = p1Raw && p1Raw.toLowerCase() !== "unknown" ? p1Raw : "";
          const p2Name = p2Raw && p2Raw.toLowerCase() !== "unknown" ? p2Raw : "";
          const displayNames = [p1Name, p2Name].filter(Boolean);
          if (displayNames.length === 0) return;

          const memberIds = [p1 ? p1.id : null, p2 ? p2.id : null].filter(
            (id) => id !== null && id !== undefined
          );
          const parsedEnd = parsePartialDate(u.end_date);
          const bothLiving = Boolean(p1 && p2 && isMemberLiving(p1.is_living) && isMemberLiving(p2.is_living));
          const isEnded = Boolean(normEnd || parsedEnd.year !== null || normType === "widowed");
          const mo = parsedStart.month - 1;
          const unionKey = u.id !== null && u.id !== undefined ? u.id : `idx-${idx}`;

          monthEvents[mo].push({
            type: "marriage",
            chipId: `chip-marriage-${unionKey}`,
            union: u,
            partner1: p1,
            partner2: p2,
            partner1Name: p1Name,
            partner2Name: p2Name,
            memberIds,
            primaryMemberId: memberIds[0] ?? null,
            year: parsedStart.year,
            endYear: parsedEnd.year,
            bothLiving,
            isEnded,
            month: mo,
            day: parsedStart.day,
            rawDate: parsedStart.raw,
            sortName: displayNames.join(" & "),
          });
          eventCounts.marriage++;
          eventCounts.all++;
        });

        for (let i = 0; i < 12; i++) {
          monthEvents[i].sort(
            (a, b) =>
              a.day - b.day ||
              (EVENT_TYPE_ORDER[a.type] ?? 9) - (EVENT_TYPE_ORDER[b.type] ?? 9) ||
              a.sortName.localeCompare(b.sortName)
          );
        }

        updateSearchPlaceholder();
      }

      function buildMonthBar() {
        monthBar.innerHTML = MONTH_SHORT.map((name, idx) => {
          const count = getFilteredMonthEvents(idx).length;
          return `
            <a href="#month-section-${idx}" class="month-pill ${idx === activeMonthIdx ? "active" : ""}" id="pill-month-${idx}" data-month="${idx}">
              <span>${escapeHtml(name)}</span>
              <span class="pill-badge">${count}</span>
            </a>
          `;
        }).join("");

        monthBar.querySelectorAll(".month-pill").forEach((pill) => {
          pill.addEventListener("click", (e) => {
            e.preventDefault();
            const moIdx = parseInt(pill.dataset.month, 10);
            const targetEl = document.getElementById(`month-section-${moIdx}`);
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
              setActivePill(moIdx);
            }
          });
        });
      }

      function setActivePill(idx) {
        activeMonthIdx = idx;
        let activePill = null;
        monthBar.querySelectorAll(".month-pill").forEach((pill, i) => {
          const isMatch = i === idx;
          pill.classList.toggle("active", isMatch);
          if (isMatch) activePill = pill;
        });
        if (activePill && monthBar.scrollWidth > monthBar.clientWidth + 4 && typeof activePill.scrollIntoView === "function") {
          activePill.scrollIntoView({ inline: "nearest", block: "nearest" });
        }
      }

      function renderEventChip(item) {
        const memberIdsAttr = escapeHtml(item.memberIds.join(","));

        if (item.type === "marriage") {
          const badgeParts = getMarriageBadgeParts(item.year, item.endYear, item.bothLiving, item.isEnded);
          const displayMeta = item.leapShifted
            ? (badgeParts.metaText ? `${badgeParts.metaText} · Feb ${item.day}` : `Feb ${item.day}`)
            : badgeParts.metaText;
          const metaStr = item.leapShifted
            ? (badgeParts.fullText ? `${badgeParts.fullText} · Feb ${item.day}` : `Feb ${item.day}`)
            : badgeParts.fullText;

          const p1Html = item.partner1Name
            ? (item.partner1
              ? `<span class="marriage-partner-name" data-member-id="${escapeHtml(item.partner1.id)}">${escapeHtml(item.partner1Name)}</span>`
              : `<span class="marriage-partner-name">${escapeHtml(item.partner1Name)}</span>`)
            : "";
          const p2Html = item.partner2Name
            ? (item.partner2
              ? `<span class="marriage-partner-name" data-member-id="${escapeHtml(item.partner2.id)}">${escapeHtml(item.partner2Name)}</span>`
              : `<span class="marriage-partner-name">${escapeHtml(item.partner2Name)}</span>`)
            : "";

          const coupleHtml = p1Html && p2Html
            ? `${p1Html} <span class="marriage-amp">&amp;</span> ${p2Html}`
            : (p1Html || p2Html);
          const fullLabel = item.sortName;
          const primaryId = item.primaryMemberId !== null && item.primaryMemberId !== undefined
            ? escapeHtml(item.primaryMemberId)
            : "";
          const metaHtml = (displayMeta || badgeParts.milestone)
            ? `<span class="chip-age chip-marriage-meta">${displayMeta ? `<span class="chip-marriage-years">${escapeHtml(displayMeta)}</span>` : ""}${badgeParts.milestone ? `<span class="chip-milestone">${escapeHtml(badgeParts.milestone)}</span>` : ""}</span>`
            : "";

          return `
            <div
              class="birthday-chip type-marriage"
              data-type="marriage"
              data-id="${primaryId}"
              data-member-ids="${memberIdsAttr}"
              id="${escapeHtml(item.chipId)}"
              title="${escapeHtml(fullLabel)}${metaStr ? ` · ${escapeHtml(metaStr)}` : ""}"
              tabindex="0"
              role="button"
              aria-label="Wedding anniversary: ${escapeHtml(fullLabel)}${metaStr ? `, ${escapeHtml(metaStr)}` : ""}"
            >
              <span class="chip-type-icon" aria-hidden="true">${EVENT_ICONS.marriage}</span>
              <div class="chip-info">
                <span class="chip-name chip-couple-name">${coupleHtml}</span>
                ${metaHtml}
              </div>
            </div>
          `;
        }

        const m = item.member;
        const fullName = formatMemberFullName(m);

        if (item.type === "passing") {
          const baseMeta = formatPassingBadge(item.year);
          const metaStr = item.leapShifted
            ? (baseMeta ? `${baseMeta} · Feb ${item.day}` : `Feb ${item.day}`)
            : baseMeta;

          return `
            <div
              class="birthday-chip type-passing"
              data-type="passing"
              data-id="${escapeHtml(m.id)}"
              data-member-ids="${memberIdsAttr}"
              id="${escapeHtml(item.chipId)}"
              title="${escapeHtml(fullName)}${metaStr ? ` · ${escapeHtml(metaStr)}` : ""}"
              tabindex="0"
              role="button"
              aria-label="Passing anniversary: ${escapeHtml(fullName)}${metaStr ? `, ${escapeHtml(metaStr)}` : ""}"
            >
              <span class="chip-type-icon" aria-hidden="true">${EVENT_ICONS.passing}</span>
              <div class="chip-info">
                <span class="chip-name">${escapeHtml(fullName)}</span>
                ${metaStr ? `<span class="chip-age">${escapeHtml(metaStr)}</span>` : ""}
              </div>
            </div>
          `;
        }

        // Birthday
        const living = isMemberLiving(m.is_living);
        const isDeceased = !living;
        const baseAgeStr = formatBirthAgeBadge(m.birth_date, m.death_date, m.is_living, item.year);
        const ageStr = item.leapShifted
          ? (baseAgeStr ? `${baseAgeStr} · Feb ${item.day}` : `Feb ${item.day}`)
          : baseAgeStr;

        return `
          <div
            class="birthday-chip type-birthday ${isDeceased ? "deceased" : ""}"
            data-type="birthday"
            data-id="${escapeHtml(m.id)}"
            data-member-ids="${memberIdsAttr}"
            id="${escapeHtml(item.chipId)}"
            title="${escapeHtml(fullName)}${ageStr ? ` · ${escapeHtml(ageStr)}` : ""}"
            tabindex="0"
            role="button"
            aria-label="Birthday: ${escapeHtml(fullName)}${ageStr ? `, ${escapeHtml(ageStr)}` : ""}"
          >
            <span class="chip-type-icon" aria-hidden="true">${EVENT_ICONS.birthday}</span>
            <div class="chip-info">
              <span class="chip-name">${escapeHtml(fullName)}</span>
              ${ageStr ? `<span class="chip-age">${escapeHtml(ageStr)}</span>` : ""}
            </div>
          </div>
        `;
      }

      function renderAllMonths() {
        const fragment = document.createDocumentFragment();

        for (let mo = 0; mo < 12; mo++) {
          const monthName = MONTH_NAMES[mo];
          const events = getFilteredMonthEvents(mo);

          const section = document.createElement("section");
          section.className = "month-section";
          section.id = `month-section-${mo}`;

          const header = document.createElement("div");
          header.className = "month-section-header";
          header.innerHTML = `
            <div class="month-section-title-wrap">
              <h2 class="month-section-title">${escapeHtml(monthName)}</h2>
              <span class="month-section-badge">${escapeHtml(formatMonthBadgeText(events.length))}</span>
            </div>
            ${mo === currentMonthIdx ? '<span class="current-month-tag">Current Month</span>' : ""}
          `;
          section.appendChild(header);

          const container = document.createElement("div");
          container.className = "calendar-container";

          const weekdaysDiv = document.createElement("div");
          weekdaysDiv.className = "weekdays-grid";
          weekdaysDiv.innerHTML = WEEKDAYS_MON_FIRST.map((d, i) => {
            const isWeekend = i === 5 || i === 6;
            return `<div class="weekday-header ${isWeekend ? "weekend" : ""}">${escapeHtml(d)}</div>`;
          }).join("");
          container.appendChild(weekdaysDiv);

          const daysGrid = document.createElement("div");
          daysGrid.className = "days-grid";

          const firstDaySun = new Date(currentYear, mo, 1).getDay();
          const firstDayMon = (firstDaySun + 6) % 7;

          const daysInMonth = new Date(currentYear, mo + 1, 0).getDate();
          const daysInPrevMonth = new Date(currentYear, mo, 0).getDate();

          const dayMap = new Map();
          events.forEach((item) => {
            // Preserve Feb 29 dates onto Feb 28 in non-leap years with an explicit note
            const targetDay = item.day > daysInMonth ? daysInMonth : item.day;
            if (!dayMap.has(targetDay)) dayMap.set(targetDay, []);
            dayMap.get(targetDay).push({
              ...item,
              leapShifted: item.day > daysInMonth,
            });
          });

          for (let i = firstDayMon - 1; i >= 0; i--) {
            const prevDay = daysInPrevMonth - i;
            const cell = document.createElement("div");
            cell.className = "day-cell other-month";
            cell.innerHTML = `
              <div class="day-header">
                <span class="day-number">${prevDay}</span>
              </div>
            `;
            daysGrid.appendChild(cell);
          }

          const isThisMonth = mo === currentMonthIdx;

          for (let d = 1; d <= daysInMonth; d++) {
            const cell = document.createElement("div");
            const isToday = isThisMonth && d === todayDate;
            const dayItems = dayMap.get(d) || [];
            const hasEvents = dayItems.length > 0;
            cell.className = `day-cell${isToday ? " today" : ""}${hasEvents ? " has-birthdays" : ""}`;
            cell.id = `cell-${mo}-${d}`;

            const eventsHtml = hasEvents ? dayItems.map(renderEventChip).join("") : "";
            const agendaLabel = `${MONTH_SHORT[mo]} ${d}${isToday ? " · Today" : ""}`;
            cell.innerHTML = `
              <div class="day-header">
                <span class="day-number">${d}</span>
                <span class="agenda-day-label">${escapeHtml(agendaLabel)}</span>
              </div>
              <div class="day-events">
                ${eventsHtml}
              </div>
            `;
            daysGrid.appendChild(cell);
          }

          const totalCellsSoFar = firstDayMon + daysInMonth;
          const remainingCells = (7 - (totalCellsSoFar % 7)) % 7;

          for (let i = 1; i <= remainingCells; i++) {
            const cell = document.createElement("div");
            cell.className = "day-cell other-month";
            cell.innerHTML = `
              <div class="day-header">
                <span class="day-number">${i}</span>
              </div>
            `;
            daysGrid.appendChild(cell);
          }

          container.appendChild(daysGrid);

          if (events.length === 0) {
            const emptyMobile = document.createElement("div");
            emptyMobile.className = "month-empty-mobile";
            const emptyFilterLabel = activeTypeFilter === "all"
              ? "anniversaries"
              : (activeTypeFilter === "marriage" ? "weddings" : `${activeTypeFilter}s`);
            emptyMobile.textContent = `No ${emptyFilterLabel} in ${monthName}`;
            container.appendChild(emptyMobile);
          }

          section.appendChild(container);
          fragment.appendChild(section);
        }

        monthsStream.replaceChildren(fragment);
      }

      // Single delegated listeners on #months-stream
      monthsStream.addEventListener("click", (e) => {
        const partnerSpan = e.target.closest && e.target.closest(".marriage-partner-name[data-member-id]");
        if (partnerSpan) {
          const partnerId = parseInt(partnerSpan.dataset.memberId, 10);
          if (partnerId) {
            openDrawer(partnerId);
            return;
          }
        }
        const chip = e.target.closest && e.target.closest(".birthday-chip");
        if (!chip) return;
        const id = parseInt(chip.dataset.id, 10);
        if (id) openDrawer(id);
      });

      monthsStream.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const chip = e.target.closest && e.target.closest(".birthday-chip");
        if (!chip) return;
        e.preventDefault();
        const id = parseInt(chip.dataset.id, 10);
        if (id) openDrawer(id);
      });

      function setupScrollSpy() {
        const rootStyles = getComputedStyle(document.documentElement);
        let rafPending = false;
        let lastActive = currentMonthIdx;

        const updateActiveMonth = () => {
          rafPending = false;
          const headerH = parseFloat(rootStyles.getPropertyValue("--actual-header-height")) || 64;
          const barH = parseFloat(rootStyles.getPropertyValue("--month-bar-height")) || 76;
          const thresholdY = headerH + barH + 28;

          let activeIdx = 0;
          for (let mo = 0; mo < 12; mo++) {
            const section = document.getElementById(`month-section-${mo}`);
            if (!section) continue;
            const top = section.getBoundingClientRect().top;
            if (top <= thresholdY) {
              activeIdx = mo;
            }
          }

          if (activeIdx !== lastActive) {
            lastActive = activeIdx;
            setActivePill(activeIdx);
          }
        };

        const onScroll = () => {
          if (rafPending) return;
          rafPending = true;
          requestAnimationFrame(updateActiveMonth);
        };

        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll, { passive: true });
      }

      function showToast(msg) {
        if (!searchToast) return;
        if (toastTimerId) {
          clearTimeout(toastTimerId);
          toastTimerId = null;
        }
        searchToast.textContent = msg;
        searchToast.classList.add("show");
        toastTimerId = setTimeout(() => {
          searchToast.classList.remove("show");
          toastTimerId = null;
        }, 3500);
      }

      function focusMemberInCalendar(mid) {
        const m = memberMap.get(mid);
        if (!m) return;

        document.querySelectorAll(".birthday-chip.chip-highlight").forEach((c) => {
          c.classList.remove("chip-highlight");
        });

        const matchingEvents = [];
        for (let mo = 0; mo < 12; mo++) {
          monthEvents[mo].forEach((ev) => {
            if (ev.memberIds.includes(mid)) {
              matchingEvents.push(ev);
            }
          });
        }

        if (matchingEvents.length > 0) {
          const visibleMatches = activeTypeFilter === "all"
            ? matchingEvents
            : matchingEvents.filter((ev) => ev.type === activeTypeFilter);

          if (visibleMatches.length === 0) {
            applyTypeFilter("all");
          }

          const targetList = visibleMatches.length > 0 ? visibleMatches : matchingEvents;
          targetList.sort((a, b) => (EVENT_TYPE_ORDER[a.type] ?? 9) - (EVENT_TYPE_ORDER[b.type] ?? 9));

          let primaryChip = null;
          let primaryMonth = targetList[0].month;

          targetList.forEach((ev) => {
            const chip = document.getElementById(ev.chipId);
            if (chip) {
              chip.classList.add("chip-highlight");
              if (!primaryChip) {
                primaryChip = chip;
                primaryMonth = ev.month;
              }
            }
          });

          if (primaryChip) {
            primaryChip.scrollIntoView({ behavior: "smooth", block: "center" });
            setActivePill(primaryMonth);
            setTimeout(() => openDrawer(mid), 400);
            return;
          }
        }

        openDrawer(mid);
        const partial = formatPartialDate(m.birth_date);
        const fullName = formatMemberFullName(m);
        if (partial) {
          showToast(`${fullName} has a partial birth date (${partial}) without exact month/day.`);
        } else {
          showToast(`${fullName} has no exact anniversary date recorded.`);
        }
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
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAnniversariesPage, { once: true });
} else {
  initAnniversariesPage();
}
