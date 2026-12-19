// Light DOM Web Component: <member-drawer>
import {
  escapeHtml,
  isMemberLiving,
  sanitizeMailtoHref,
  sanitizeTelHref,
  getInitials,
  formatMemberFullName,
  formatGenerationLabel,
  formatPartialDate,
  computeAge,
  formatBirthAgeBadge,
  formatSafeLocationPlace,
  formatStorageProvider,
  sortLocationsChronologically,
} from "../core/format.js";
import { sortUnionsChronologically, getUnionDisplayMeta } from "../core/graph.js";
import {
  isSafeUrl,
  resolveMediaUrl,
  getMemberPortraitUrl,
  bindAvatarFallback,
  attachRelationAvatarFallbacks,
} from "../core/media.js";
import { getLastLoadedPrivacySummary } from "../core/data.js";

let lastDrawerTrigger = null;
let activeDrawerClose = null;

  function ensureMemberDrawer() {
    if (typeof document === "undefined" || !document.body) {
      return { drawer: null, backdrop: null };
    }
    let backdrop = document.getElementById("drawer-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.className = "drawer-backdrop";
      backdrop.id = "drawer-backdrop";
      document.body.appendChild(backdrop);
    }

    let drawer = document.getElementById("member-drawer");
    if (!drawer) {
      drawer = document.createElement("aside");
      drawer.className = "drawer";
      drawer.id = "member-drawer";
      drawer.setAttribute("role", "dialog");
      drawer.setAttribute("aria-modal", "true");
      drawer.setAttribute("aria-labelledby", "drawer-name");
      drawer.setAttribute("aria-label", "Member Details");
      drawer.innerHTML = `
        <div class="drawer-header">
          <button type="button" class="drawer-back-btn" id="drawer-back-btn" hidden>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
            <span class="drawer-back-label" id="drawer-back-label"></span>
          </button>
          <button type="button" class="drawer-close" id="drawer-close-btn" aria-label="Close drawer">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="drawer-body">
          <div class="drawer-profile">
            <div class="drawer-avatar-wrap">
              <img src="" alt="" class="drawer-avatar" id="drawer-avatar" style="display:none;">
              <div class="avatar-initials" id="drawer-initials"></div>
            </div>
            <h3 class="drawer-name" id="drawer-name">--</h3>
            <div class="drawer-nickname" id="drawer-nickname" style="display:none;"></div>
            <div class="drawer-badges" id="drawer-badges"></div>
          </div>

          <div class="drawer-section" id="section-vital-info">
            <span class="drawer-section-title">Vital Information</span>
            <div class="vital-info-grid" id="drawer-vital-info"></div>
          </div>

          <div class="drawer-section" id="section-unions">
            <span class="drawer-section-title">Unions</span>
            <div class="relations-list" id="drawer-unions"></div>
          </div>

          <div class="drawer-section" id="section-locations">
            <span class="drawer-section-title">Places &amp; Timeline</span>
            <div class="timeline-container" id="drawer-locations"></div>
          </div>

          <div class="drawer-section" id="section-bio">
            <span class="drawer-section-title">Biography</span>
            <div class="drawer-bio-attribution" id="drawer-bio-attribution" style="display:none;"></div>
            <p class="drawer-bio" id="drawer-bio"></p>
          </div>

          <div class="drawer-section" id="section-notes">
            <span class="drawer-section-title">Notes</span>
            <p class="drawer-notes" id="drawer-notes"></p>
          </div>

          <div class="drawer-section" id="section-grandparents">
            <span class="drawer-section-title">Grandparents</span>
            <div class="relations-list" id="drawer-grandparents"></div>
          </div>

          <div class="drawer-section" id="section-parents">
            <span class="drawer-section-title">Parents</span>
            <div class="relations-list" id="drawer-parents"></div>
          </div>

          <div class="drawer-section" id="section-children">
            <span class="drawer-section-title">Children</span>
            <div class="relations-list" id="drawer-children"></div>
          </div>

          <div class="drawer-section" id="section-grandchildren">
            <span class="drawer-section-title">Grandchildren</span>
            <div class="relations-list" id="drawer-grandchildren"></div>
          </div>

          <div class="drawer-section" id="section-media">
            <span class="drawer-section-title">Media &amp; Documents</span>
            <div class="relations-list" id="drawer-media"></div>
          </div>

          <div class="drawer-section" id="section-stories">
            <span class="drawer-section-title">Stories &amp; Oral History</span>
            <div class="relations-list" id="drawer-stories"></div>
          </div>
        </div>
      `;
      document.body.appendChild(drawer);
    } else {
      drawer.setAttribute("role", "dialog");
      drawer.setAttribute("aria-modal", "true");
      drawer.setAttribute("aria-labelledby", "drawer-name");
    }

    drawer.inert = !drawer.classList.contains("active");
    return { drawer, backdrop };
  }

  function _setSectionVisible(sectionId, isVisible) {
    const el = document.getElementById(sectionId);
    if (!el) return;
    el.style.display = isVisible ? "" : "none";
  }

  function createRelationItemHtml(relative, relationLabel) {
    const initials = getInitials(relative.first_name || relative.second_name, relative.last_name || relative.second_last_name);
    const fullName = formatMemberFullName(relative) || "Unknown Member";
    const nickStr = relative.nickname ? ` ("${relative.nickname}")` : "";
    const portrait = getMemberPortraitUrl(relative);

    const avatarHtml = portrait
      ? `<img src="${escapeHtml(portrait)}" class="relation-avatar" alt="${escapeHtml(fullName)}" data-fallback-initials="${escapeHtml(initials)}" data-fallback-class="relation-avatar avatar-initials">`
      : `<div class="relation-avatar avatar-initials">${escapeHtml(initials)}</div>`;

    return `
      <button type="button" class="relation-item" data-id="${escapeHtml(relative.id)}">
        <div class="relation-left">
          ${avatarHtml}
          <span class="relation-name">${escapeHtml(fullName)}${escapeHtml(nickStr)}</span>
        </div>
        <span class="badge badge-relationship">${escapeHtml(relationLabel)}</span>
      </button>
    `;
  }

  let drawerHistory = [];
  let drawerHistoryDepth = 0;
  let drawerHistoryNavMode = null;

  function _syncDrawerBackButton() {
    const backBtn = document.getElementById("drawer-back-btn");
    const backLabel = document.getElementById("drawer-back-label");
    if (!backBtn || !backLabel) return;
    if (drawerHistory.length > 1) {
      const prev = drawerHistory[drawerHistory.length - 2];
      const prevName = (prev && prev.name) ? prev.name : "Previous Profile";
      backLabel.textContent = `Back to ${prevName}`;
      backBtn.setAttribute("aria-label", `Back to ${prevName}`);
      backBtn.title = `Back to ${prevName}`;
      backBtn.hidden = false;
    } else {
      backLabel.textContent = "";
      backBtn.removeAttribute("aria-label");
      backBtn.removeAttribute("title");
      backBtn.hidden = true;
    }
  }

  function _pushDrawerBrowserHistory(memberId) {
    if (!globalThis || !globalThis.history || typeof globalThis.history.pushState !== "function") return;
    try {
      drawerHistoryDepth += 1;
      globalThis.history.pushState({ _memberDrawer: true, depth: drawerHistoryDepth, memberId }, "");
    } catch (_e) {
      drawerHistoryDepth = Math.max(0, drawerHistoryDepth - 1);
    }
  }

  function populateMemberDrawer(member, options) {
    if (!member) return;
    const opts = options || {};
    const { drawer, backdrop } = ensureMemberDrawer();
    const memberMap = opts.memberMap || new Map();
    const parentsMap = opts.parentsMap || new Map();
    const childrenMap = opts.childrenMap || new Map();
    const isPrivateMode = opts.mode === "private";
    const privacySummary = opts.privacySummary || getLastLoadedPrivacySummary();
    const onNavigate = typeof opts.onNavigateMember === "function" ? opts.onNavigateMember : () => { };

    const wasOpen = drawer ? drawer.classList.contains("active") : false;
    if (!wasOpen && typeof document !== "undefined" && document.activeElement && document.activeElement !== document.body) {
      lastDrawerTrigger = document.activeElement;
    }

    const fullName = formatMemberFullName(member) || "Unknown Member";
    if (drawerHistoryNavMode !== "pop") {
      const entry = { memberId: member.id, name: fullName, member, options: opts };
      if (!wasOpen) {
        drawerHistory = [entry];
        drawerHistoryDepth = 0;
        _pushDrawerBrowserHistory(member.id);
      } else {
        const currentTop = drawerHistory[drawerHistory.length - 1];
        if (!currentTop || currentTop.memberId !== member.id) {
          drawerHistory.push(entry);
          _pushDrawerBrowserHistory(member.id);
        }
      }
    }
    _syncDrawerBackButton();

    const nameEl = document.getElementById("drawer-name");
    if (nameEl) nameEl.textContent = fullName;

    const nickEl = document.getElementById("drawer-nickname");
    if (nickEl) {
      if (member.nickname) {
        nickEl.textContent = `Nickname: "${member.nickname}"`;
        nickEl.style.display = "block";
      } else {
        nickEl.style.display = "none";
      }
    }

    const avatarImg = document.getElementById("drawer-avatar");
    const initialsEl = document.getElementById("drawer-initials");
    const initials = getInitials(member.first_name || member.second_name, member.last_name || member.second_last_name);
    const portraitUrl = getMemberPortraitUrl(member);

    if (avatarImg && initialsEl) {
      avatarImg.onload = null;
      avatarImg.onerror = null;
      avatarImg.removeAttribute("src");
      avatarImg.style.display = "none";
      initialsEl.style.display = "flex";
      initialsEl.textContent = initials;

      if (portraitUrl) {
        avatarImg.alt = fullName;
        avatarImg.onload = () => {
          avatarImg.style.display = "block";
          initialsEl.style.display = "none";
        };
        avatarImg.onerror = () => {
          avatarImg.style.display = "none";
          avatarImg.removeAttribute("src");
          initialsEl.style.display = "flex";
          initialsEl.textContent = initials;
        };
        avatarImg.src = portraitUrl;
      }
    }

    const living = isMemberLiving(member.is_living);
    const badgesContainer = document.getElementById("drawer-badges");
    if (badgesContainer) {
      let badgesHtml = `
        <span class="badge ${living ? "badge-living" : "badge-deceased"}">
          ${living ? "Living" : "Deceased"}
        </span>
      `;
      if (member.generation !== null && member.generation !== undefined) {
        badgesHtml += `<span class="badge badge-gen">${escapeHtml(formatGenerationLabel(member.generation, member.gender, false))}</span>`;
      }
      if (member.gender) {
        const genderLabel = member.gender === "M" ? "Male" : (member.gender === "F" ? "Female" : member.gender);
        badgesHtml += `<span class="badge badge-gender">${escapeHtml(genderLabel)}</span>`;
      }
      badgesContainer.innerHTML = badgesHtml;
    }

    const profileEl = document.querySelector("#member-drawer .drawer-profile");
    if (profileEl) {
      const pathName = globalThis.location ? String(globalThis.location.pathname || "") : "";
      const isTreePage = /(?:^|\/)index\.html$/i.test(pathName) || Boolean(document.getElementById("tree-svg"));
      let adminActions = document.getElementById("drawer-admin-actions");
      if (member.id && (!isTreePage || isPrivateMode)) {
        if (!adminActions) {
          adminActions = document.createElement("div");
          adminActions.id = "drawer-admin-actions";
          adminActions.className = "drawer-admin-actions";
          profileEl.appendChild(adminActions);
        }
        adminActions.textContent = "";
        if (!isTreePage) {
          const treeLink = document.createElement("a");
          treeLink.className = "btn btn-secondary drawer-edit-admin-btn";
          treeLink.href = `index.html?focus=${encodeURIComponent(String(member.id))}`;
          treeLink.textContent = "View in Family Tree";
          adminActions.appendChild(treeLink);
        }
        if (isPrivateMode) {
          const editLink = document.createElement("a");
          editLink.className = "btn btn-secondary drawer-edit-admin-btn";
          editLink.href = `admin.html?id=${encodeURIComponent(String(member.id))}`;
          editLink.textContent = "Edit in Admin";
          adminActions.appendChild(editLink);
        }
      } else if (adminActions && adminActions.parentNode) {
        adminActions.parentNode.removeChild(adminActions);
      }
    }

    // Vital info grid
    const vitalContainer = document.getElementById("drawer-vital-info");
    if (vitalContainer) {
      let vitalHtml = "";
      const bFormatted = formatPartialDate(member.birth_date) || (member.birth_year ? String(member.birth_year) : "");
      const liveAge = living ? computeAge(member.birth_date || (member.birth_year ? String(member.birth_year) : ""), null, true) : null;
      if (bFormatted || member.birth_place) {
        const ageSuffix = liveAge !== null ? ` (age ${liveAge})` : "";
        const placeSuffix = member.birth_place ? ` · ${escapeHtml(member.birth_place)}` : "";
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Birth</span>
            <span class="vital-info-value">${escapeHtml(bFormatted || "Unknown")}${escapeHtml(ageSuffix)}${placeSuffix}</span>
          </div>
        `;
      }
      if (!living) {
        const dFormatted = formatPartialDate(member.death_date) || (member.death_year ? String(member.death_year) : "");
        const lifespan = computeAge(member.birth_date, member.death_date, false);
        if (dFormatted || member.death_place || lifespan !== null) {
          const spanSuffix = lifespan !== null ? ` (aged ${lifespan})` : "";
          const dPlaceSuffix = member.death_place ? ` · ${escapeHtml(member.death_place)}` : "";
          vitalHtml += `
            <div class="vital-info-row">
              <span class="vital-info-label">Death</span>
              <span class="vital-info-value">${escapeHtml(dFormatted || "Unknown")}${escapeHtml(spanSuffix)}${dPlaceSuffix}</span>
            </div>
          `;
        }
      }
      if (member.burial_place) {
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Burial Place</span>
            <span class="vital-info-value">${escapeHtml(member.burial_place)}</span>
          </div>
        `;
      }
      if (member.occupation) {
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Occupation</span>
            <span class="vital-info-value">${escapeHtml(member.occupation)}</span>
          </div>
        `;
      }
      if (member.current_residence) {
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Current Residence</span>
            <span class="vital-info-value">${escapeHtml(member.current_residence)}</span>
          </div>
        `;
      }
      if (member.email) {
        const mailtoHref = sanitizeMailtoHref(member.email);
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Email</span>
            <span class="vital-info-value">${mailtoHref
            ? `<a href="${escapeHtml(mailtoHref)}" class="drawer-contact-link">${escapeHtml(member.email)}</a>`
            : escapeHtml(member.email)
          }</span>
          </div>
        `;
      }
      if (member.phone) {
        const telHref = sanitizeTelHref(member.phone);
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Phone</span>
            <span class="vital-info-value">${telHref
            ? `<a href="${escapeHtml(telHref)}" class="drawer-contact-link">${escapeHtml(member.phone)}</a>`
            : escapeHtml(member.phone)
          }</span>
          </div>
        `;
      }
      vitalContainer.innerHTML = vitalHtml;
      _setSectionVisible("section-vital-info", Boolean(vitalHtml));
    }

    // Biography via textContent (hidden cleanly when empty)
    const bioEl = document.getElementById("drawer-bio");
    const bioAttrEl = document.getElementById("drawer-bio-attribution");
    const bioSection = document.getElementById("section-bio");
    if (bioEl) {
      const bioText = member.bio ? String(member.bio).trim() : "";
      const allowedBioFonts = ["default", "serif", "handwritten", "typewriter"];
      const bioFont = allowedBioFonts.includes(member.bio_font) ? member.bio_font : "default";
      const isOriginalAuthor = Boolean(member.bio_written_by_member);

      bioEl.classList.remove("member-font-default", "member-font-serif", "member-font-handwritten", "member-font-typewriter", "is-original-author");
      bioEl.classList.add(`member-font-${bioFont}`);
      if (isOriginalAuthor) {
        bioEl.classList.add("is-original-author");
      }
      bioEl.textContent = bioText;

      if (bioAttrEl) {
        if (bioText && isOriginalAuthor) {
          const firstName = member.first_name ? String(member.first_name).trim() : "";
          bioAttrEl.textContent = firstName ? `In ${firstName}'s own words` : "Written by member";
          bioAttrEl.style.display = "";
        } else {
          bioAttrEl.textContent = "";
          bioAttrEl.style.display = "none";
        }
      }
      if (bioSection) bioSection.style.display = bioText ? "" : "none";
    }

    // Notes via textContent (hidden cleanly when empty)
    const notesEl = document.getElementById("drawer-notes");
    const notesSection = document.getElementById("section-notes");
    if (notesEl) {
      const notesText = member.notes ? String(member.notes).trim() : "";
      const allowedNotesFonts = ["default", "serif", "handwritten", "typewriter"];
      const notesFont = allowedNotesFonts.includes(member.notes_font) ? member.notes_font : "default";
      notesEl.classList.remove("member-font-default", "member-font-serif", "member-font-handwritten", "member-font-typewriter");
      notesEl.classList.add(`member-font-${notesFont}`);
      notesEl.textContent = notesText;
      if (notesSection) notesSection.style.display = notesText ? "" : "none";
    }

    // Unions (Spouses / Partners, sorted chronologically)
    const unionsContainer = document.getElementById("drawer-unions");
    if (unionsContainer) {
      const unionsList = sortUnionsChronologically(Array.isArray(member.unions) ? member.unions : []);
      if (unionsList.length > 0) {
        unionsContainer.innerHTML = unionsList.map((u) => {
          const unionMeta = getUnionDisplayMeta(u, unionsList, privacySummary);
          const partnerObj = (u.partner_id !== null && u.partner_id !== undefined) ? memberMap.get(Number(u.partner_id)) : null;
          const partnerName = (partnerObj && formatMemberFullName(partnerObj)) || u.partner_name || "Unknown";
          const startFmt = formatPartialDate(u.start_date);
          const endFmt = formatPartialDate(u.end_date);
          const dateBits = [];
          if (unionMeta.isEnded) {
            if (startFmt && endFmt) dateBits.push(`${startFmt} — ${endFmt}`);
            else if (startFmt) dateBits.push(`From ${startFmt}`);
            else if (endFmt) dateBits.push(`Ended ${endFmt}`);
          } else if (startFmt) {
            dateBits.push(`Since ${startFmt}`);
          }
          const reasonNorm = u.end_reason ? String(u.end_reason).trim().toLowerCase() : "";
          const stdReasons = new Set(["widowed", "widowhood", "divorced", "divorce", "separated", "separation", "annulled", "annulment", "former"]);
          if (u.end_reason && !stdReasons.has(reasonNorm)) {
            dateBits.push(u.end_reason);
          }
          const venueStr = u.ceremony_place || u.location || "";
          const metaText = [venueStr, ...dateBits].filter(Boolean).join(" · ");

          const hasPartnerLink = u.partner_id !== null && u.partner_id !== undefined && memberMap.has(Number(u.partner_id));
          const partnerHtml = hasPartnerLink
            ? `<button type="button" class="union-partner-link" data-id="${escapeHtml(u.partner_id)}">${escapeHtml(partnerName)}</button>`
            : `<span class="union-partner-unknown">${escapeHtml(partnerName)}</span>`;
          const badgeClass = unionMeta.isActive
            ? "badge-living"
            : (unionMeta.isNeutral ? "badge-year" : "badge-gender");

          return `
            <div class="union-item">
              <div class="union-top">
                ${partnerHtml}
                <span class="badge ${badgeClass}" style="font-size:0.75rem">${escapeHtml(unionMeta.badgeText)}</span>
              </div>
              ${metaText ? `<span class="union-meta">${escapeHtml(metaText)}</span>` : ""}
            </div>
          `;
        }).join("");

        unionsContainer.querySelectorAll("button.union-partner-link").forEach((link) => {
          link.addEventListener("click", () => {
            const pid = parseInt(link.dataset.id, 10);
            if (pid && memberMap.has(pid)) onNavigate(pid);
          });
        });
        _setSectionVisible("section-unions", true);
      } else {
        unionsContainer.innerHTML = "";
        _setSectionVisible("section-unions", false);
      }
    }

    // Locations timeline (sorted chronologically)
    const locsContainer = document.getElementById("drawer-locations");
    if (locsContainer) {
      const locsList = sortLocationsChronologically(Array.isArray(member.locations) ? member.locations : []);
      if (locsList.length > 0) {
        locsContainer.innerHTML = locsList.map((loc) => {
          const placeLabel = formatSafeLocationPlace(loc);
          const startFmt = formatPartialDate(loc.start_date);
          const endFmt = formatPartialDate(loc.end_date);
          let dateSpan = "";
          if (startFmt || endFmt) {
            dateSpan = `${startFmt}${endFmt ? (startFmt ? " — " : "") + endFmt : (loc.is_current ? " — Present" : "")}`;
          } else if (loc.is_current) {
            dateSpan = "Current";
          }
          const addrHtml = loc.address
            ? `<div class="timeline-address">${escapeHtml(loc.address)}</div>`
            : "";
          const notesHtml = loc.notes
            ? `<p class="timeline-notes">${escapeHtml(loc.notes)}</p>`
            : "";

          return `
            <div class="timeline-entry">
              <div class="timeline-dot ${loc.is_current ? "current" : ""}"></div>
              <div class="timeline-header">
                <span class="timeline-place">${escapeHtml(placeLabel)}</span>
                <span class="badge-location-type">${escapeHtml(loc.location_type || "residence")}</span>
              </div>
              ${addrHtml}
              ${dateSpan ? `<span class="timeline-dates">${escapeHtml(dateSpan)}</span>` : ""}
              ${notesHtml}
            </div>
          `;
        }).join("");
        _setSectionVisible("section-locations", true);
      } else {
        locsContainer.innerHTML = "";
        _setSectionVisible("section-locations", false);
      }
    }

    // Deduplicated relative IDs
    const pids = Array.from(new Set(parentsMap.get(member.id) || []));
    const cids = Array.from(new Set(childrenMap.get(member.id) || []));

    // Grandparents
    const grandparentsContainer = document.getElementById("drawer-grandparents");
    if (grandparentsContainer) {
      const gpList = [];
      const seenGp = new Set();
      pids.forEach((pid) => {
        const p = memberMap.get(pid);
        const gpIds = Array.from(new Set(parentsMap.get(pid) || []));
        gpIds.forEach((gpid) => {
          if (seenGp.has(gpid)) return;
          seenGp.add(gpid);
          const gp = memberMap.get(gpid);
          if (gp) {
            let role = "Grandparent";
            if (p && p.gender === "M") {
              role = gp.gender === "F" ? "Paternal Grandmother" : (gp.gender === "M" ? "Paternal Grandfather" : "Paternal Grandparent");
            } else if (p && p.gender === "F") {
              role = gp.gender === "F" ? "Maternal Grandmother" : (gp.gender === "M" ? "Maternal Grandfather" : "Maternal Grandparent");
            } else {
              role = gp.gender === "F" ? "Grandmother" : (gp.gender === "M" ? "Grandfather" : "Grandparent");
            }
            gpList.push({ relative: gp, role });
          }
        });
      });

      if (gpList.length > 0) {
        grandparentsContainer.innerHTML = gpList.map((item) => createRelationItemHtml(item.relative, item.role)).join("");
        attachRelationAvatarFallbacks(grandparentsContainer);
        _setSectionVisible("section-grandparents", true);
      } else {
        grandparentsContainer.innerHTML = "";
        _setSectionVisible("section-grandparents", false);
      }
    }

    // Parents (always keep section visible so genealogical endpoints remain clear)
    const parentsContainer = document.getElementById("drawer-parents");
    if (parentsContainer) {
      const parents = pids.map((pid) => memberMap.get(pid)).filter(Boolean);
      if (parents.length > 0) {
        parentsContainer.innerHTML = parents.map((p) => {
          let role = p.gender === "F" ? "Mother" : (p.gender === "M" ? "Father" : "Parent");
          if (role === "Parent" && parents.length === 2) {
            const other = parents.find((x) => x.id !== p.id);
            if (other && other.gender === "M") role = "Mother";
            else if (other && other.gender === "F") role = "Father";
          }
          return createRelationItemHtml(p, role);
        }).join("");
        attachRelationAvatarFallbacks(parentsContainer);
      } else {
        parentsContainer.innerHTML = `<span class="empty-relations">No parents recorded</span>`;
      }
    }

    // Children (always keep section visible so genealogical endpoints remain clear)
    const childrenContainer = document.getElementById("drawer-children");
    if (childrenContainer) {
      const children = cids.map((cid) => memberMap.get(cid)).filter(Boolean);
      if (children.length > 0) {
        childrenContainer.innerHTML = children.map((c) => createRelationItemHtml(c, "Child")).join("");
        attachRelationAvatarFallbacks(childrenContainer);
      } else {
        childrenContainer.innerHTML = `<span class="empty-relations">No children recorded</span>`;
      }
    }

    // Grandchildren
    const grandchildrenContainer = document.getElementById("drawer-grandchildren");
    if (grandchildrenContainer) {
      const gcList = [];
      const seenGc = new Set();
      cids.forEach((cid) => {
        const gcIds = Array.from(new Set(childrenMap.get(cid) || []));
        gcIds.forEach((gcid) => {
          if (seenGc.has(gcid)) return;
          seenGc.add(gcid);
          const gc = memberMap.get(gcid);
          if (gc) {
            const role = gc.gender === "M" ? "Grandson" : (gc.gender === "F" ? "Granddaughter" : "Grandchild");
            gcList.push({ relative: gc, role });
          }
        });
      });

      if (gcList.length > 0) {
        grandchildrenContainer.innerHTML = gcList.map((item) => createRelationItemHtml(item.relative, item.role)).join("");
        attachRelationAvatarFallbacks(grandchildrenContainer);
        _setSectionVisible("section-grandchildren", true);
      } else {
        grandchildrenContainer.innerHTML = "";
        _setSectionVisible("section-grandchildren", false);
      }
    }

    // Media Archives
    const mediaContainer = document.getElementById("drawer-media");
    if (mediaContainer) {
      const mediaList = Array.isArray(member.media) ? member.media : [];
      if (mediaList.length > 0) {
        mediaContainer.innerHTML = mediaList.map((med) => {
          const rawLink = med.url || med.file_path || "";
          const resolved = resolveMediaUrl(rawLink, med.storage_provider);
          const dateFmt = formatPartialDate(med.date_recorded);
          const providerLabel = formatStorageProvider(med.storage_provider);
          const metaStr = [dateFmt, med.location, providerLabel].filter(Boolean).join(" · ");
          const thumbSrc = resolved && resolved.thumbnailUrl;
          const previewHtml = (thumbSrc && (med.media_type === "photo" || resolved.provider === "youtube"))
            ? `<img src="${escapeHtml(thumbSrc)}" class="drawer-media-thumb" alt="${escapeHtml(med.title || "Media preview")}" loading="lazy">`
            : "";
          const linkHtml = resolved
            ? `<a href="${escapeHtml(resolved.viewUrl)}" target="_blank" rel="noopener noreferrer" class="drawer-media-link">Open ${escapeHtml(med.media_type || "media")}</a>`
            : "";
          return `
            <div class="media-item">
              <div class="media-top">
                <span class="media-title">${escapeHtml(med.title || "Untitled Document")}</span>
                <span class="badge badge-gender" style="font-size:0.72rem; text-transform:uppercase;">${escapeHtml(med.media_type || "file")}</span>
              </div>
              ${previewHtml}
              ${med.description ? `<p class="media-desc">${escapeHtml(med.description)}</p>` : ""}
              ${linkHtml}
              ${metaStr ? `<span class="media-meta">${escapeHtml(metaStr)}</span>` : ""}
            </div>
          `;
        }).join("");
        mediaContainer.querySelectorAll(".drawer-media-thumb").forEach((img) => {
          img.addEventListener("error", () => {
            if (img.parentNode) img.parentNode.removeChild(img);
          });
        });
        _setSectionVisible("section-media", true);
      } else {
        mediaContainer.innerHTML = "";
        _setSectionVisible("section-media", false);
      }
    }

    // Stories & Oral History (with paragraph formatting & expand toggle)
    const storiesContainer = document.getElementById("drawer-stories");
    if (storiesContainer) {
      const storiesList = Array.isArray(member.stories) ? member.stories : [];
      if (storiesList.length > 0) {
        storiesContainer.innerHTML = storiesList.map((st, idx) => {
          const dateFmt = formatPartialDate(st.date_recorded);
          const dateStr = dateFmt ? `Recorded: ${dateFmt}` : "";
          const content = String(st.content_markdown || "");
          const lineCount = content.split(/\r?\n/).length;
          const needsToggle = content.length > 240 || lineCount >= 5;
          return `
            <div class="story-item">
              <span class="story-title">${escapeHtml(st.title || "Family Memoir")}</span>
              <div class="story-content${needsToggle ? " is-clamped" : ""}" id="drawer-story-content-${idx}">${escapeHtml(content)}</div>
              ${needsToggle ? `<button type="button" class="story-toggle-btn" data-target="drawer-story-content-${idx}" aria-expanded="false">Read full story</button>` : ""}
              ${dateStr ? `<span class="story-meta">${escapeHtml(dateStr)}</span>` : ""}
            </div>
          `;
        }).join("");
        storiesContainer.querySelectorAll(".story-toggle-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const targetEl = document.getElementById(btn.dataset.target);
            if (!targetEl) return;
            const expanded = !targetEl.classList.toggle("is-clamped");
            btn.setAttribute("aria-expanded", expanded ? "true" : "false");
            btn.textContent = expanded ? "Show less" : "Read full story";
          });
        });
        _setSectionVisible("section-stories", true);
      } else {
        storiesContainer.innerHTML = "";
        _setSectionVisible("section-stories", false);
      }
    }

    // Wire relation item clicks cleanly within the drawer
    document.querySelectorAll("#member-drawer .relation-item").forEach((el) => {
      el.addEventListener("click", () => {
        const relId = parseInt(el.dataset.id, 10);
        if (relId) onNavigate(relId);
      });
    });

    if (backdrop) backdrop.classList.add("active");
    if (drawer) {
      drawer.inert = false;
      drawer.classList.add("active");
      drawer.scrollTop = 0;
    }
    if (typeof document !== "undefined" && document.body) {
      document.body.classList.add("drawer-open");
    }
    if (!wasOpen) {
      const closeBtn = document.getElementById("drawer-close-btn");
      if (closeBtn) closeBtn.focus({ preventScroll: true });
    }
  }

  let drawerEventsInitialized = false;
  let activeDrawerOnClose = null;

  function _getFocusableDrawerElements(drawer) {
    if (!drawer) return [];
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(drawer.querySelectorAll(selector)).filter(
      (el) => !el.hasAttribute("hidden") && el.offsetParent !== null
    );
  }

  function initDrawerEvents(onClose) {
    activeDrawerOnClose = typeof onClose === "function" ? onClose : null;
    const { drawer, backdrop } = ensureMemberDrawer();

    const close = (closeOpts) => {
      const fromPopstate = Boolean(closeOpts && closeOpts.fromPopstate);
      const dr = document.getElementById("member-drawer");
      const bd = document.getElementById("drawer-backdrop");
      const wasActive = Boolean(dr && dr.classList.contains("active"));
      drawerHistory = [];
      _syncDrawerBackButton();
      if (bd) bd.classList.remove("active");
      if (dr) {
        dr.classList.remove("active");
        dr.inert = true;
      }
      if (typeof document !== "undefined" && document.body) {
        document.body.classList.remove("drawer-open");
      }
      if (wasActive && lastDrawerTrigger && lastDrawerTrigger.isConnected && typeof lastDrawerTrigger.focus === "function") {
        lastDrawerTrigger.focus({ preventScroll: true });
      }
      lastDrawerTrigger = null;
      if (typeof activeDrawerOnClose === "function") activeDrawerOnClose();

      if (!fromPopstate && drawerHistoryDepth > 0 && globalThis && globalThis.history && typeof globalThis.history.go === "function") {
        const rewind = drawerHistoryDepth;
        drawerHistoryDepth = 0;
        drawerHistoryNavMode = "closing";
        try {
          globalThis.history.go(-rewind);
        } catch (_e) {
          drawerHistoryNavMode = null;
        }
        setTimeout(() => {
          if (drawerHistoryNavMode === "closing") drawerHistoryNavMode = null;
        }, 250);
      } else if (fromPopstate) {
        drawerHistoryDepth = 0;
      }
    };

    const stepBackDrawer = () => {
      if (drawerHistory.length <= 1) {
        close({ fromPopstate: true });
        return;
      }
      drawerHistory.pop();
      const prev = drawerHistory[drawerHistory.length - 1];
      if (!prev || !prev.member) {
        close({ fromPopstate: true });
        return;
      }
      drawerHistoryNavMode = "pop";
      try {
        populateMemberDrawer(prev.member, prev.options);
        if (prev.options && typeof prev.options.onNavigateMember === "function" && prev.memberId) {
          prev.options.onNavigateMember(prev.memberId);
        }
      } finally {
        drawerHistoryNavMode = null;
      }
    };

    if (!drawerEventsInitialized) {
      drawerEventsInitialized = true;
      const closeBtn = document.getElementById("drawer-close-btn");
      if (closeBtn) closeBtn.addEventListener("click", () => close());
      const backBtn = document.getElementById("drawer-back-btn");
      if (backBtn) {
        backBtn.addEventListener("click", () => {
          if (drawerHistory.length <= 1) return;
          if (drawerHistoryDepth > 1 && globalThis && globalThis.history && typeof globalThis.history.back === "function") {
            globalThis.history.back();
          } else {
            stepBackDrawer();
          }
        });
      }
      if (backdrop) backdrop.addEventListener("click", () => close());
      globalThis.addEventListener("popstate", () => {
        if (drawerHistoryNavMode === "closing") {
          drawerHistoryNavMode = null;
          return;
        }
        const dr = document.getElementById("member-drawer");
        if (!dr || !dr.classList.contains("active")) return;
        drawerHistoryDepth = Math.max(0, drawerHistoryDepth - 1);
        if (drawerHistory.length > 1) {
          stepBackDrawer();
        } else {
          close({ fromPopstate: true });
        }
      });
      globalThis.addEventListener("keydown", (e) => {
        const dr = document.getElementById("member-drawer");
        if (!dr || !dr.classList.contains("active")) return;

        if (e.key === "Escape") {
          close();
          return;
        }
        if (e.key === "Tab") {
          const focusables = _getFocusableDrawerElements(dr);
          if (focusables.length === 0) {
            e.preventDefault();
            return;
          }
          const firstEl = focusables[0];
          const lastEl = focusables[focusables.length - 1];
          if (e.shiftKey) {
            if (document.activeElement === firstEl || !dr.contains(document.activeElement)) {
              e.preventDefault();
              lastEl.focus();
            }
          } else if (document.activeElement === lastEl || !dr.contains(document.activeElement)) {
            e.preventDefault();
            firstEl.focus();
          }
        }
      });
    }
    return close;
  }

function openMemberDrawer(member, options) {
  if (!activeDrawerClose) {
    activeDrawerClose = initDrawerEvents(options && options.onClose);
  }
  populateMemberDrawer(member, options);
}

function closeMemberDrawer(closeOpts) {
  if (!activeDrawerClose) {
    activeDrawerClose = initDrawerEvents();
  }
  activeDrawerClose(closeOpts);
}

class MemberDrawerElement extends HTMLElement {
  connectedCallback() {
    if (!document.getElementById("member-drawer")) {
      const { backdrop, drawer } = ensureMemberDrawer();
      if (backdrop && backdrop.parentNode !== this) {
        this.appendChild(backdrop);
      }
      if (drawer && drawer.parentNode !== this) {
        this.appendChild(drawer);
      }
    }
    if (!activeDrawerClose) {
      activeDrawerClose = initDrawerEvents();
    }
  }

  open(member, options) {
    openMemberDrawer(member, options);
  }

  close(closeOpts) {
    closeMemberDrawer(closeOpts);
  }
}

if (typeof customElements !== "undefined" && !customElements.get("member-drawer")) {
  customElements.define("member-drawer", MemberDrawerElement);
}

export {
  ensureMemberDrawer,
  populateMemberDrawer,
  initDrawerEvents,
  openMemberDrawer,
  closeMemberDrawer,
  MemberDrawerElement,
};
