(function (globalScope) {
  "use strict";

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const MONTH_SHORT = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== "string") return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    // Allow http(s) URLs or safe relative paths without scheme
    if (/^https?:\/\//i.test(trimmed)) return true;
    if (/^(?:\/(?!\/)|\.\/|\.\.\/|[A-Za-z0-9_-]+(?:\/[A-Za-z0-9._-]+)*)/.test(trimmed)) {
      return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
    }
    return false;
  }

  function getInitials(firstName, lastName) {
    const f = ((firstName || "").trim()[0] || "").toUpperCase();
    const l = ((lastName || "").trim()[0] || "").toUpperCase();
    return f + l || "?";
  }

  function formatOrdinal(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return String(num || "");
    const mod100 = Math.abs(n) % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    switch (Math.abs(n) % 10) {
      case 1: return `${n}st`;
      case 2: return `${n}nd`;
      case 3: return `${n}rd`;
      default: return `${n}th`;
    }
  }

  function formatGenerationLabel(gen, gender, shortForm) {
    if (gen === null || gen === undefined || gen === "") {
      return shortForm ? "Member" : "Generation";
    }
    const n = Number(gen);
    if (!Number.isFinite(n)) return String(gen);
    if (n === 0) return shortForm ? "Gen 0" : "Parents";
    if (shortForm) return `${formatOrdinal(n)} Gen`;
    return `${formatOrdinal(n)} Generation`;
  }

  function parsePartialDate(dateStr) {
    if (!dateStr) {
      return { year: null, month: null, day: null, precision: "none", raw: "" };
    }
    const s = String(dateStr).trim();
    if (!s) {
      return { year: null, month: null, day: null, precision: "none", raw: "" };
    }

    const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymd) {
      const year = parseInt(ymd[1], 10);
      const month = parseInt(ymd[2], 10);
      const day = parseInt(ymd[3], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year, month, day, precision: "ymd", raw: s };
      }
    }

    const ym = s.match(/^(\d{4})-(\d{2})$/);
    if (ym) {
      const year = parseInt(ym[1], 10);
      const month = parseInt(ym[2], 10);
      if (month >= 1 && month <= 12) {
        return { year, month, day: null, precision: "ym", raw: s };
      }
    }

    const y = s.match(/^(\d{4})$/);
    if (y) {
      return { year: parseInt(y[1], 10), month: null, day: null, precision: "y", raw: s };
    }

    const yearMatch = s.match(/\b(1\d{3}|20\d{2})\b/);
    return {
      year: yearMatch ? parseInt(yearMatch[1], 10) : null,
      month: null,
      day: null,
      precision: "raw",
      raw: s,
    };
  }

  function formatPartialDate(dateStr) {
    const p = parsePartialDate(dateStr);
    if (p.precision === "none") return "";
    if (p.precision === "ymd") {
      return `${MONTH_SHORT[p.month - 1]} ${p.day}, ${p.year}`;
    }
    if (p.precision === "ym") {
      return `${MONTH_SHORT[p.month - 1]} ${p.year}`;
    }
    if (p.precision === "y") {
      return String(p.year);
    }
    return p.raw;
  }

  function getYearFromDate(dateStr, fallbackYear) {
    const p = parsePartialDate(dateStr);
    if (p.year !== null && !Number.isNaN(p.year)) return p.year;
    if (fallbackYear !== null && fallbackYear !== undefined && !Number.isNaN(Number(fallbackYear))) {
      return Number(fallbackYear);
    }
    return null;
  }

  function computeAge(birthDateStr, deathDateStr, isLiving) {
    const birth = parsePartialDate(birthDateStr);
    if (birth.year === null) return null;

    if (isLiving === 0 || isLiving === false) {
      const death = parsePartialDate(deathDateStr);
      if (death.year === null) return null;
      let age = death.year - birth.year;
      if (
        birth.month !== null && death.month !== null &&
        (death.month < birth.month ||
          (death.month === birth.month && birth.day !== null && death.day !== null && death.day < birth.day))
      ) {
        age -= 1;
      }
      return age >= 0 && age <= 130 ? age : null;
    }

    const now = new Date();
    let age = now.getFullYear() - birth.year;
    const nowMonth = now.getMonth() + 1;
    const nowDay = now.getDate();
    if (
      birth.month !== null &&
      (nowMonth < birth.month || (nowMonth === birth.month && birth.day !== null && nowDay < birth.day))
    ) {
      age -= 1;
    }
    return age >= 0 && age <= 130 ? age : null;
  }

  function formatBirthAgeBadge(birthDateStr, deathDateStr, isLiving, fallbackBirthYear) {
    const bYear = getYearFromDate(birthDateStr, fallbackBirthYear);
    if (bYear === null) return "";
    if (isLiving === 0 || isLiving === false) {
      const dYear = getYearFromDate(deathDateStr, null);
      return dYear ? `b. ${bYear} – d. ${dYear}` : `b. ${bYear}`;
    }
    const age = computeAge(birthDateStr || String(bYear), null, true);
    return age !== null ? `b. ${bYear} (${age})` : `b. ${bYear}`;
  }

  function formatUnionType(unionType) {
    if (!unionType) return "Partner";
    const norm = String(unionType).trim().toLowerCase();
    const map = {
      married: "Married",
      marriage: "Married",
      partner: "Partner",
      partnership: "Partner",
      civil_union: "Civil Union",
      common_law: "Common Law",
      divorced: "Divorced",
      divorce: "Divorced",
      separated: "Separated",
      separation: "Separated",
      widowed: "Widowed",
      engaged: "Engaged",
      annulled: "Annulled",
    };
    if (map[norm]) return map[norm];
    return norm
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  function _unionSortTuple(u) {
    const p = parsePartialDate(u && u.start_date);
    const hasDate = p.year !== null && !Number.isNaN(p.year);
    const orderRaw = u && u.union_order !== null && u.union_order !== undefined && u.union_order !== ""
      ? Number(u.union_order)
      : NaN;
    const order = Number.isFinite(orderRaw) ? orderRaw : 999999;
    const idRaw = u && u.id !== null && u.id !== undefined ? Number(u.id) : NaN;
    const id = Number.isFinite(idRaw) ? idRaw : 999999999;
    return {
      datedRank: hasDate ? 0 : 1,
      year: hasDate ? p.year : 999999,
      month: hasDate && p.month !== null ? p.month : 0,
      day: hasDate && p.day !== null ? p.day : 0,
      order,
      id,
    };
  }

  function sortUnionsChronologically(unions) {
    if (!Array.isArray(unions)) return [];
    return [...unions].sort((a, b) => {
      const ka = _unionSortTuple(a);
      const kb = _unionSortTuple(b);
      if (ka.datedRank !== kb.datedRank) return ka.datedRank - kb.datedRank;
      if (ka.year !== kb.year) return ka.year - kb.year;
      if (ka.month !== kb.month) return ka.month - kb.month;
      if (ka.day !== kb.day) return ka.day - kb.day;
      if (ka.order !== kb.order) return ka.order - kb.order;
      return ka.id - kb.id;
    });
  }

  function _isSameUnionRecord(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.id !== undefined && a.id !== null && b.id !== undefined && b.id !== null) {
      return Number(a.id) === Number(b.id);
    }
    return (
      Number(a.partner1_id) === Number(b.partner1_id) &&
      Number(a.partner2_id) === Number(b.partner2_id) &&
      String(a.start_date || "") === String(b.start_date || "") &&
      Number(a.union_order || 0) === Number(b.union_order || 0)
    );
  }

  function getUnionDisplayMeta(union, memberUnions) {
    const u = union || {};
    const list = Array.isArray(memberUnions) ? memberUnions : [];
    const normType = String(u.union_type || "").trim().toLowerCase();
    const isMarriageType = normType === "married" || normType === "marriage";
    const endReasonNorm = u.end_reason ? String(u.end_reason).trim().toLowerCase() : "";
    const hasEndDate = Boolean(u.end_date && String(u.end_date).trim());
    const explicitTypeEnded = ["widowed", "divorced", "divorce", "separated", "separation", "annulled"].includes(normType);
    const hasExplicitEnd = Boolean(endReasonNorm || hasEndDate || explicitTypeEnded);

    const startYear = getYearFromDate(u.start_date, null);
    const endYear = getYearFromDate(u.end_date, null);
    let yearText = "";
    if (startYear && endYear) {
      yearText = startYear === endYear ? String(startYear) : `${startYear}–${endYear}`;
    } else if (startYear) {
      yearText = String(startYear);
    } else if (endYear) {
      yearText = `ended ${endYear}`;
    }

    // 1. Explicitly ended unions (end_reason, end_date, or ended union_type) -> always muted
    if (hasExplicitEnd) {
      const reasonKey = endReasonNorm || normType;
      let label;
      let statusKey = "former";
      if (reasonKey === "widowed" || reasonKey === "widowhood") {
        label = "Widowed";
        statusKey = "widowed";
      } else if (reasonKey === "divorced" || reasonKey === "divorce") {
        label = "Divorced";
        statusKey = "divorced";
      } else if (reasonKey === "separated" || reasonKey === "separation") {
        label = "Separated";
        statusKey = "separated";
      } else if (reasonKey === "annulled" || reasonKey === "annulment") {
        label = "Annulled";
        statusKey = "annulled";
      } else {
        label = isMarriageType ? "Former Marriage" : "Former Partner";
        statusKey = "former";
      }

      return {
        label,
        badgeText: yearText ? `${label} (${yearText})` : label,
        yearText,
        isActive: false,
        isEnded: true,
        isMuted: true,
        statusKey,
      };
    }

    // 2. Open marriage(s): if member has 2+ open marriages, only chronologically latest is active green
    if (isMarriageType) {
      const openMarriages = sortUnionsChronologically(
        list.filter((cand) => {
          if (!cand) return false;
          const ct = String(cand.union_type || "").trim().toLowerCase();
          const cIsMarriage = ct === "married" || ct === "marriage";
          const cEndReason = cand.end_reason ? String(cand.end_reason).trim() : "";
          const cEndDate = cand.end_date ? String(cand.end_date).trim() : "";
          return cIsMarriage && !cEndReason && !cEndDate;
        })
      );

      if (openMarriages.length >= 2) {
        const latestOpen = openMarriages[openMarriages.length - 1];
        const isLatest = _isSameUnionRecord(u, latestOpen);
        if (isLatest) {
          return {
            label: "Married",
            badgeText: startYear ? `Married (${startYear})` : "Married",
            yearText: startYear ? String(startYear) : "",
            isActive: true,
            isEnded: false,
            isMuted: false,
            statusKey: "married",
          };
        }
        return {
          label: "Former Marriage",
          badgeText: startYear ? `Former Marriage (${startYear})` : "Former Marriage",
          yearText: startYear ? String(startYear) : "",
          isActive: false,
          isEnded: true,
          isMuted: true,
          statusKey: "former",
        };
      }

      return {
        label: "Married",
        badgeText: "Married",
        yearText: startYear ? String(startYear) : "",
        isActive: true,
        isEnded: false,
        isMuted: false,
        statusKey: "married",
      };
    }

    // 3. Partner / other open union -> muted
    const label = formatUnionType(u.union_type);
    return {
      label,
      badgeText: label,
      yearText: startYear ? String(startYear) : "",
      isActive: false,
      isEnded: false,
      isMuted: true,
      statusKey: normType || "partner",
    };
  }

  function resolveMediaUrl(rawUrl, storageProvider) {
    if (!isSafeUrl(rawUrl)) return null;
    const url = rawUrl.trim();
    const provider = storageProvider ? String(storageProvider).trim().toLowerCase() : "";

    // Google Drive
    if (provider === "google_drive" || /drive\.google\.com/i.test(url)) {
      const dMatch =
        url.match(/\/file\/d\/([A-Za-z0-9_-]+)/i) ||
        url.match(/[?&]id=([A-Za-z0-9_-]+)/i);
      if (dMatch) {
        const fileId = dMatch[1];
        return {
          provider: "google_drive",
          viewUrl: url,
          directUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w800`,
          thumbnailUrl: `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w400`,
          embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`,
        };
      }
    }

    // YouTube
    if (provider === "youtube" || /(?:youtube\.com|youtu\.be)/i.test(url)) {
      const ytMatch =
        url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/i) ||
        url.match(/[?&]v=([A-Za-z0-9_-]{6,})/i) ||
        url.match(/youtube\.com\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/i);
      if (ytMatch) {
        const videoId = ytMatch[1];
        const thumb = `https://img.youtube.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
        return {
          provider: "youtube",
          viewUrl: url,
          directUrl: thumb,
          thumbnailUrl: thumb,
          embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`,
        };
      }
    }

    // OneDrive
    if (provider === "onedrive" || /(?:1drv\.ms|onedrive\.live\.com)/i.test(url)) {
      let directUrl = url;
      if (/onedrive\.live\.com\/redir/i.test(url)) {
        directUrl = url.replace(/onedrive\.live\.com\/redir/i, "onedrive.live.com/download");
      }
      return {
        provider: "onedrive",
        viewUrl: url,
        directUrl,
        thumbnailUrl: directUrl,
        embedUrl: /\/embed/i.test(url) ? url : null,
      };
    }

    // Local / Direct image or document URL
    return {
      provider: provider || "local",
      viewUrl: url,
      directUrl: url,
      thumbnailUrl: url,
      embedUrl: null,
    };
  }

  function getMemberPortraitUrl(member) {
    if (!member) return null;
    if (member.photo_url) {
      const resolved = resolveMediaUrl(member.photo_url, null);
      if (resolved) return resolved.thumbnailUrl || resolved.directUrl;
    }
    const mediaList = Array.isArray(member.media) ? member.media : [];
    const preferred =
      mediaList.find((item) => item && item.is_primary_portrait === 1 && (item.url || item.file_path)) ||
      mediaList.find((item) => item && item.media_type === "photo" && (item.url || item.file_path));
    if (preferred) {
      const resolved = resolveMediaUrl(preferred.url || preferred.file_path, preferred.storage_provider);
      if (resolved) return resolved.thumbnailUrl || resolved.directUrl;
    }
    return null;
  }

  async function loadFamilyData() {
    let loaded = null;

    // 1. Query local server.py live API (serves private_data.json)
    try {
      const res = await fetch(`/api/data?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (data && (Array.isArray(data) || Array.isArray(data.members))) {
          loaded = data;
        }
      }
    } catch (err) {
      console.warn("Live API /api/data not reachable, trying static public_data.json...", err);
    }

    // 2. Fallback to ./public_data.json on static hosting (e.g., GitHub Pages)
    if (!loaded && globalScope.location && globalScope.location.protocol !== "file:") {
      try {
        const res = await fetch(`./public_data.json?t=${Date.now()}`);
        if (res.ok) {
          loaded = await res.json();
        }
      } catch (err) {
        console.warn("fetch('./public_data.json') failed:", err);
      }
    }

    if (!loaded) {
      if (globalScope.location && globalScope.location.protocol === "file:") {
        throw new Error(
          "Direct file:// browsing cannot access local JSON or SQLite data. Launch 'python server.py' and open http://127.0.0.1:8000/"
        );
      }
      throw new Error(
        "Unable to load family data from /api/data or ./public_data.json. Ensure 'python server.py' is running locally."
      );
    }

    if (Array.isArray(loaded)) {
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
        media: [],
        stories: [],
        story_mentions: [],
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

    return {
      meta,
      members: loaded.members || [],
      relationships: loaded.relationships || [],
      unions: loaded.unions || [],
      locations: loaded.locations || [],
      media: loaded.media || [],
      stories: loaded.stories || [],
      story_mentions: loaded.story_mentions || [],
    };
  }

  function formatSafeLocationPlace(loc, isPublicMode) {
    if (!loc) return "";
    const parts = [];
    const city = (loc.city || "").trim();
    const state = (loc.state_province || "").trim();
    const country = (loc.country || "").trim();
    if (!isPublicMode && loc.location_name && String(loc.location_name).trim()) {
      const base = String(loc.location_name).trim();
      if (country && !base.toLowerCase().includes(country.toLowerCase())) {
        return `${base}, ${country}`;
      }
      return base;
    }
    [city, state, country].forEach((p) => {
      if (p && !parts.includes(p)) parts.push(p);
    });
    if (parts.length > 0) return parts.join(", ");
    if (!isPublicMode && loc.location_name) return String(loc.location_name).trim();
    return "Recorded location";
  }

  function bindAvatarFallback(imgEl, initialsEl, initials) {
    if (!imgEl || !initialsEl) return;
    imgEl.onerror = () => {
      imgEl.style.display = "none";
      initialsEl.style.display = "flex";
      initialsEl.textContent = initials;
    };
  }

  function attachRelationAvatarFallbacks(containerEl) {
    if (!containerEl) return;
    containerEl.querySelectorAll("img[data-fallback-initials]").forEach((img) => {
      img.addEventListener("error", () => {
        const span = document.createElement("div");
        span.className = img.dataset.fallbackClass || "relation-avatar avatar-initials";
        span.textContent = img.dataset.fallbackInitials || "?";
        if (img.parentNode) img.parentNode.replaceChild(span, img);
      });
    });
  }

  function createRelationItemHtml(relative, relationLabel) {
    const initials = getInitials(relative.first_name, relative.last_name);
    const fullName = `${relative.first_name || ""} ${relative.last_name || ""}`.trim();
    const nickStr = relative.nickname ? ` ("${relative.nickname}")` : "";
    const portrait = getMemberPortraitUrl(relative);

    const avatarHtml = portrait
      ? `<img src="${escapeHtml(portrait)}" class="relation-avatar" alt="${escapeHtml(fullName)}" data-fallback-initials="${escapeHtml(initials)}" data-fallback-class="relation-avatar avatar-initials">`
      : `<div class="relation-avatar avatar-initials">${escapeHtml(initials)}</div>`;

    return `
      <div class="relation-item" data-id="${escapeHtml(relative.id)}">
        <div class="relation-left">
          ${avatarHtml}
          <span class="relation-name">${escapeHtml(fullName)}${escapeHtml(nickStr)}</span>
        </div>
        <span class="badge badge-relationship">${escapeHtml(relationLabel)}</span>
      </div>
    `;
  }

  function populateMemberDrawer(member, options) {
    if (!member) return;
    const opts = options || {};
    const memberMap = opts.memberMap || new Map();
    const parentsMap = opts.parentsMap || new Map();
    const childrenMap = opts.childrenMap || new Map();
    const isPrivateMode = opts.mode === "private";
    const isPublicMode = !isPrivateMode;
    const onNavigate = typeof opts.onNavigateMember === "function" ? opts.onNavigateMember : () => {};

    const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim();
    const nameEl = document.getElementById("drawer-name");
    if (nameEl) nameEl.textContent = fullName || "Unknown Member";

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
    const initials = getInitials(member.first_name, member.last_name);
    const portraitUrl = getMemberPortraitUrl(member);

    if (avatarImg && initialsEl) {
      if (portraitUrl) {
        bindAvatarFallback(avatarImg, initialsEl, initials);
        avatarImg.src = portraitUrl;
        avatarImg.alt = fullName;
        avatarImg.style.display = "block";
        initialsEl.style.display = "none";
      } else {
        avatarImg.style.display = "none";
        initialsEl.style.display = "flex";
        initialsEl.textContent = initials;
      }
    }

    const badgesContainer = document.getElementById("drawer-badges");
    if (badgesContainer) {
      let badgesHtml = `
        <span class="badge ${member.is_living ? "badge-living" : "badge-deceased"}">
          ${member.is_living ? "Living" : "Deceased"}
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
      let adminActions = document.getElementById("drawer-admin-actions");
      if (isPrivateMode && member.id) {
        if (!adminActions) {
          adminActions = document.createElement("div");
          adminActions.id = "drawer-admin-actions";
          adminActions.className = "drawer-admin-actions";
          profileEl.appendChild(adminActions);
        }
        adminActions.textContent = "";
        const editLink = document.createElement("a");
        editLink.className = "btn btn-secondary drawer-edit-admin-btn";
        editLink.href = `admin.html?id=${encodeURIComponent(String(member.id))}`;
        editLink.textContent = "Edit in Admin";
        adminActions.appendChild(editLink);
      } else if (adminActions && adminActions.parentNode) {
        adminActions.parentNode.removeChild(adminActions);
      }
    }

    // Vital info grid
    const vitalContainer = document.getElementById("drawer-vital-info");
    if (vitalContainer) {
      let vitalHtml = "";
      const bFormatted = formatPartialDate(member.birth_date) || (member.birth_year ? String(member.birth_year) : "");
      const liveAge = member.is_living ? computeAge(member.birth_date || (member.birth_year ? String(member.birth_year) : ""), null, true) : null;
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
      if (!member.is_living) {
        const dFormatted = formatPartialDate(member.death_date) || (member.death_year ? String(member.death_year) : "");
        const lifespan = computeAge(member.birth_date, member.death_date, false);
        const spanSuffix = lifespan !== null ? ` (aged ${lifespan})` : "";
        const dPlaceSuffix = member.death_place ? ` · ${escapeHtml(member.death_place)}` : "";
        vitalHtml += `
          <div class="vital-info-row">
            <span class="vital-info-label">Death</span>
            <span class="vital-info-value">${escapeHtml(dFormatted || "Unknown")}${escapeHtml(spanSuffix)}${dPlaceSuffix}</span>
          </div>
        `;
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
      if (!isPublicMode) {
        if (member.current_residence) {
          vitalHtml += `
            <div class="vital-info-row">
              <span class="vital-info-label">Current Residence</span>
              <span class="vital-info-value">${escapeHtml(member.current_residence)}</span>
            </div>
          `;
        }
        if (member.email) {
          vitalHtml += `
            <div class="vital-info-row">
              <span class="vital-info-label">Email</span>
              <span class="vital-info-value"><a href="mailto:${escapeHtml(member.email)}" class="drawer-contact-link">${escapeHtml(member.email)}</a></span>
            </div>
          `;
        }
        if (member.phone) {
          vitalHtml += `
            <div class="vital-info-row">
              <span class="vital-info-label">Phone</span>
              <span class="vital-info-value"><a href="tel:${escapeHtml(member.phone)}" class="drawer-contact-link">${escapeHtml(member.phone)}</a></span>
            </div>
          `;
        }
      }
      vitalContainer.innerHTML = vitalHtml || `<span class="empty-relations">No additional vital data</span>`;
    }

    // Biography via textContent
    const bioEl = document.getElementById("drawer-bio");
    if (bioEl) {
      bioEl.textContent = member.bio || "No biography available for this member.";
    }

    // Unions (Spouses / Partners, sorted chronologically)
    const unionsContainer = document.getElementById("drawer-unions");
    if (unionsContainer) {
      const unionsList = sortUnionsChronologically(Array.isArray(member.unions) ? member.unions : []);
      if (unionsList.length > 0) {
        unionsContainer.innerHTML = unionsList.map((u) => {
          const unionMeta = getUnionDisplayMeta(u, unionsList);
          const partnerName = u.partner_name || "Unknown";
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

          return `
            <div class="union-item">
              <div class="union-top">
                <span class="union-partner-link" data-id="${escapeHtml(u.partner_id || "")}">${escapeHtml(partnerName)}</span>
                <span class="badge ${unionMeta.isActive ? "badge-living" : "badge-gender"}" style="font-size:0.75rem">${escapeHtml(unionMeta.badgeText)}</span>
              </div>
              ${metaText ? `<span class="union-meta">${escapeHtml(metaText)}</span>` : ""}
            </div>
          `;
        }).join("");

        unionsContainer.querySelectorAll(".union-partner-link").forEach((link) => {
          link.addEventListener("click", () => {
            const pid = parseInt(link.dataset.id, 10);
            if (pid && memberMap.has(pid)) onNavigate(pid);
          });
        });
      } else {
        unionsContainer.innerHTML = `<span class="empty-relations">No spouses or partners recorded</span>`;
      }
    }

    // Locations timeline
    const locsContainer = document.getElementById("drawer-locations");
    if (locsContainer) {
      const locsList = Array.isArray(member.locations) ? member.locations : [];
      if (locsList.length > 0) {
        locsContainer.innerHTML = locsList.map((loc) => {
          const placeLabel = formatSafeLocationPlace(loc, isPublicMode);
          const startFmt = formatPartialDate(loc.start_date);
          const endFmt = formatPartialDate(loc.end_date);
          let dateSpan = "";
          if (startFmt || endFmt) {
            dateSpan = `${startFmt}${endFmt ? (startFmt ? " — " : "") + endFmt : (loc.is_current ? " — Present" : "")}`;
          } else if (loc.is_current) {
            dateSpan = "Current";
          }
          const addrHtml = (!isPublicMode && loc.address)
            ? `<div class="timeline-address">${escapeHtml(loc.address)}</div>`
            : "";
          const notesHtml = (!isPublicMode && loc.notes)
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
      } else {
        locsContainer.innerHTML = `<span class="empty-relations">No location history recorded</span>`;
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

      const gpSection = document.getElementById("section-grandparents");
      if (gpList.length > 0) {
        grandparentsContainer.innerHTML = gpList.map((item) => createRelationItemHtml(item.relative, item.role)).join("");
        attachRelationAvatarFallbacks(grandparentsContainer);
        if (gpSection) gpSection.style.display = "block";
      } else {
        grandparentsContainer.innerHTML = `<span class="empty-relations">No grandparents recorded</span>`;
        if (gpSection) gpSection.style.display = "none";
      }
    }

    // Parents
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

    // Children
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

      const gcSection = document.getElementById("section-grandchildren");
      if (gcList.length > 0) {
        grandchildrenContainer.innerHTML = gcList.map((item) => createRelationItemHtml(item.relative, item.role)).join("");
        attachRelationAvatarFallbacks(grandchildrenContainer);
        if (gcSection) gcSection.style.display = "block";
      } else {
        grandchildrenContainer.innerHTML = `<span class="empty-relations">No grandchildren recorded</span>`;
        if (gcSection) gcSection.style.display = "none";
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
          const metaStr = [dateFmt, med.location, med.storage_provider].filter(Boolean).join(" · ");
          const previewHtml = (resolved && (med.media_type === "photo" || resolved.provider === "youtube"))
            ? `<img src="${escapeHtml(resolved.thumbnailUrl || resolved.directUrl)}" class="drawer-media-thumb" alt="${escapeHtml(med.title || "Media preview")}" loading="lazy">`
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
      } else {
        mediaContainer.innerHTML = `<span class="empty-relations">No media archives recorded</span>`;
      }
    }

    // Stories & Oral History
    const storiesContainer = document.getElementById("drawer-stories");
    if (storiesContainer) {
      const storiesList = Array.isArray(member.stories) ? member.stories : [];
      if (storiesList.length > 0) {
        storiesContainer.innerHTML = storiesList.map((st) => {
          const dateFmt = formatPartialDate(st.date_recorded);
          const dateStr = dateFmt ? `Recorded: ${dateFmt}` : "";
          return `
            <div class="story-item">
              <span class="story-title">${escapeHtml(st.title || "Family Memoir")}</span>
              <div class="story-content">${escapeHtml(st.content_markdown || "")}</div>
              ${dateStr ? `<span class="story-meta">${escapeHtml(dateStr)}</span>` : ""}
            </div>
          `;
        }).join("");
      } else {
        storiesContainer.innerHTML = `<span class="empty-relations">No stories recorded</span>`;
      }
    }

    // Wire relation item clicks cleanly within the drawer
    document.querySelectorAll("#member-drawer .relation-item").forEach((el) => {
      el.addEventListener("click", () => {
        const relId = parseInt(el.dataset.id, 10);
        if (relId) onNavigate(relId);
      });
    });

    const backdrop = document.getElementById("drawer-backdrop");
    const drawer = document.getElementById("member-drawer");
    if (backdrop) backdrop.classList.add("active");
    if (drawer) drawer.classList.add("active");
  }

  function initDrawerEvents(onClose) {
    const close = () => {
      const backdrop = document.getElementById("drawer-backdrop");
      const drawer = document.getElementById("member-drawer");
      if (backdrop) backdrop.classList.remove("active");
      if (drawer) drawer.classList.remove("active");
      if (typeof onClose === "function") onClose();
    };

    const closeBtn = document.getElementById("drawer-close-btn");
    const backdrop = document.getElementById("drawer-backdrop");
    if (closeBtn) closeBtn.addEventListener("click", close);
    if (backdrop) backdrop.addEventListener("click", close);
    globalScope.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    return close;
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

  const exported = {
    MONTH_NAMES,
    MONTH_SHORT,
    escapeHtml,
    isSafeUrl,
    getInitials,
    formatOrdinal,
    formatGenerationLabel,
    parsePartialDate,
    formatPartialDate,
    getYearFromDate,
    computeAge,
    formatBirthAgeBadge,
    formatUnionType,
    sortUnionsChronologically,
    getUnionDisplayMeta,
    resolveMediaUrl,
    getMemberPortraitUrl,
    loadFamilyData,
    formatSafeLocationPlace,
    bindAvatarFallback,
    attachRelationAvatarFallbacks,
    populateMemberDrawer,
    initDrawerEvents,
    syncLocalAdminNavLink,
  };

  globalScope.FamilyRegistry = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
