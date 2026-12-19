import {
  MONTH_NAMES,
  MONTH_SHORT,
  escapeHtml,
  isMemberLiving,
  getInitials,
  formatMemberFullName,
  parsePartialDate,
  formatPartialDate,
  formatBirthAgeBadge,
} from "../core/format.js";
import { getMemberPortraitUrl } from "../core/media.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { buildFamilyGraphIndex } from "../core/graph.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import { populateMemberDrawer, initDrawerEvents } from "../components/member-drawer.js";
import { attachNfdMemberPicker } from "../components/nfd-picker.js";

async function initBirthdaysPage() {
      initHeaderHeightObserver();

      // Monday-first week days
      const WEEKDAYS_MON_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

      let allMembers = [];
      let dataMode = "public";
      let dataPrivacySummary = null;
      let currentDrawerMemberId = null;
      let memberMap = new Map();
      let parentsMap = new Map();
      let childrenMap = new Map();
      let monthBirthdays = Array.from({ length: 12 }, () => []);
      let totalBirthdaysCount = 0;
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

      try {
        const rawData = await loadFamilyData();
        dataMode = (rawData.meta && rawData.meta.mode) || "public";
        dataPrivacySummary = (rawData.meta && rawData.meta.privacy_summary) || null;
        allMembers = rawData.members || [];
        const allRelationships = rawData.relationships || [];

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

        processBirthdays();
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
      } catch (err) {
        console.error("Error loading birthday data:", err);
        monthsStream.innerHTML = `
          <div class="calendar-error-card">
            <p class="calendar-error-title">Could not load family calendar</p>
            <p class="calendar-error-msg">${escapeHtml(err.message || "Unknown error")}</p>
          </div>
        `;
      }

      // Only members with a known month & day (precision === 'ymd') appear on exact calendar cells
      function processBirthdays() {
        monthBirthdays = Array.from({ length: 12 }, () => []);
        totalBirthdaysCount = 0;

        allMembers.forEach((m) => {
          const parsed = parsePartialDate(m.birth_date);
          if (parsed.month !== null && parsed.day !== null) {
            const mo = parsed.month - 1;
            monthBirthdays[mo].push({
              member: m,
              year: parsed.year,
              month: mo,
              day: parsed.day,
              rawDate: parsed.raw,
            });
            totalBirthdaysCount++;
          }
        });

        for (let i = 0; i < 12; i++) {
          monthBirthdays[i].sort(
            (a, b) => a.day - b.day || formatMemberFullName(a.member).localeCompare(formatMemberFullName(b.member))
          );
        }

        if (memberSearchInput) {
          const searchLabel = `Search ${totalBirthdaysCount} birthdays...`;
          memberSearchInput.placeholder = searchLabel;
          memberSearchInput.setAttribute("aria-label", `Search ${totalBirthdaysCount} birthdays`);
        }
      }

      function buildMonthBar() {
        monthBar.innerHTML = MONTH_SHORT.map((name, idx) => {
          const count = monthBirthdays[idx].length;
          return `
            <a href="#month-section-${idx}" class="month-pill ${idx === currentMonthIdx ? "active" : ""}" id="pill-month-${idx}" data-month="${idx}">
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

      function renderAllMonths() {
        monthsStream.innerHTML = "";

        for (let mo = 0; mo < 12; mo++) {
          const monthName = MONTH_NAMES[mo];
          const bdays = monthBirthdays[mo];

          const section = document.createElement("section");
          section.className = "month-section";
          section.id = `month-section-${mo}`;

          const header = document.createElement("div");
          header.className = "month-section-header";
          header.innerHTML = `
            <div class="month-section-title-wrap">
              <h2 class="month-section-title">${escapeHtml(monthName)}</h2>
              <span class="month-section-badge">${bdays.length} ${bdays.length === 1 ? "Birthday" : "Birthdays"}</span>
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
          bdays.forEach((item) => {
            // Preserve Feb 29 birthdays onto Feb 28 in non-leap years with an explicit note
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
            const hasBirthdays = dayItems.length > 0;
            cell.className = `day-cell${isToday ? " today" : ""}${hasBirthdays ? " has-birthdays" : ""}`;
            cell.id = `cell-${mo}-${d}`;

            let eventsHtml = "";

            if (hasBirthdays) {
              eventsHtml = dayItems.map((item) => {
                const m = item.member;
                const fullName = formatMemberFullName(m);
                const initials = getInitials(m.first_name || m.second_name, m.last_name || m.second_last_name);
                const living = isMemberLiving(m.is_living);
                const isDeceased = !living;
                const baseAgeStr = formatBirthAgeBadge(m.birth_date, m.death_date, m.is_living, item.year);
                const ageStr = item.leapShifted
                  ? (baseAgeStr ? `${baseAgeStr} · Feb ${item.day}` : `Feb ${item.day}`)
                  : baseAgeStr;

                const portrait = getMemberPortraitUrl(m);
                const avatarHtml = portrait
                  ? `<img src="${escapeHtml(portrait)}" class="chip-avatar" alt="" data-fallback-initials="${escapeHtml(initials)}" data-fallback-class="chip-avatar">`
                  : `<span class="chip-avatar">${escapeHtml(initials)}</span>`;

                return `
                  <div
                    class="birthday-chip ${isDeceased ? "deceased" : ""}"
                    data-id="${escapeHtml(m.id)}"
                    id="chip-member-${escapeHtml(m.id)}"
                    tabindex="0"
                    role="button"
                    aria-label="View profile for ${escapeHtml(fullName)}${ageStr ? `, ${escapeHtml(ageStr)}` : ""}"
                  >
                    ${avatarHtml}
                    <div class="chip-info">
                      <span class="chip-name">${escapeHtml(fullName)}</span>
                      ${ageStr ? `<span class="chip-age">${escapeHtml(ageStr)}</span>` : ""}
                    </div>
                  </div>
                `;
              }).join("");
            }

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
          section.appendChild(container);
          monthsStream.appendChild(section);
        }
      }

      // Single delegated listeners on #months-stream
      monthsStream.addEventListener("click", (e) => {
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

      monthsStream.addEventListener(
        "error",
        (e) => {
          const img = e.target;
          if (!img || img.tagName !== "IMG" || !img.dataset || img.dataset.fallbackInitials === undefined) {
            return;
          }
          const span = document.createElement("span");
          span.className = img.dataset.fallbackClass || "chip-avatar";
          span.textContent = img.dataset.fallbackInitials || "?";
          if (img.parentNode) {
            img.parentNode.replaceChild(span, img);
          }
        },
        true
      );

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

        const parsed = parsePartialDate(m.birth_date);
        if (parsed.month !== null && parsed.day !== null) {
          const mo = parsed.month - 1;
          const maxDay = new Date(currentYear, mo + 1, 0).getDate();
          const cellDay = Math.min(parsed.day, maxDay);
          const chip = document.getElementById(`chip-member-${mid}`);
          const cell = document.getElementById(`cell-${mo}-${cellDay}`);

          if (chip) {
            chip.scrollIntoView({ behavior: "smooth", block: "center" });
            chip.classList.add("chip-highlight");
            setActivePill(mo);
            setTimeout(() => openDrawer(mid), 400);
            return;
          } else if (cell) {
            cell.scrollIntoView({ behavior: "smooth", block: "center" });
            setActivePill(mo);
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
          showToast(`${fullName} has no birth date recorded.`);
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
  document.addEventListener("DOMContentLoaded", initBirthdaysPage, { once: true });
} else {
  initBirthdaysPage();
}
