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

  let lastLoadedPrivacySummary = null;
  let lastDrawerTrigger = null;

  function normalizeSearchText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function isMemberLiving(val) {
    return val === 1 || val === true;
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== "string") return false;
    if (/[\u0000-\u001F\u007F]/.test(url)) return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("\\\\")) return false;
    try {
      const dummyOrigin = "https://local.invalid";
      const parsed = new URL(trimmed, dummyOrigin);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      if (!/^https?:\/\//i.test(trimmed) && parsed.origin !== dummyOrigin) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function sanitizeMailtoHref(email) {
    if (!email || typeof email !== "string") return "";
    if (/[\u0000-\u001F\u007F]/.test(email)) return "";
    const cleaned = email.split(/[?&#\s]/)[0].trim();
    return cleaned.includes("@") ? `mailto:${cleaned}` : "";
  }

  function sanitizeTelHref(phone) {
    if (!phone || typeof phone !== "string") return "";
    const cleaned = phone.replace(/[^0-9+().\-\s]/g, "").trim();
    return cleaned ? `tel:${cleaned}` : "";
  }

  function getInitials(firstName, lastName) {
    const f = ((firstName || "").trim()[0] || "").toUpperCase();
    const l = ((lastName || "").trim()[0] || "").toUpperCase();
    return f + l || "?";
  }

  function formatMemberFullName(m) {
    if (!m || typeof m !== "object") return "";
    return [m.first_name, m.second_name, m.last_name, m.second_last_name]
      .map((part) => (part === null || part === undefined ? "" : String(part).trim()))
      .filter(Boolean)
      .join(" ");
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
      if (month >= 1 && month <= 12) {
        const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        if (day >= 1 && day <= maxDay) {
          return { year, month, day, precision: "ymd", raw: s };
        }
      }
      return { year: null, month: null, day: null, precision: "none", raw: "" };
    }

    const ym = s.match(/^(\d{4})-(\d{2})$/);
    if (ym) {
      const year = parseInt(ym[1], 10);
      const month = parseInt(ym[2], 10);
      if (month >= 1 && month <= 12) {
        return { year, month, day: null, precision: "ym", raw: s };
      }
      return { year: null, month: null, day: null, precision: "none", raw: "" };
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

    if (!isMemberLiving(isLiving)) {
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
      if (age < 0 || age > 130) return null;
      return (birth.month === null || death.month === null) ? `~${age}` : age;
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
    if (age < 0 || age > 130) return null;
    return birth.month === null ? `~${age}` : age;
  }

  function formatBirthAgeBadge(birthDateStr, deathDateStr, isLiving, fallbackBirthYear) {
    const bYear = getYearFromDate(birthDateStr, fallbackBirthYear);
    if (bYear === null) return "";
    if (!isMemberLiving(isLiving)) {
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

  function _isUnionDatesPlacesHidden(privacySummary) {
    const summary = privacySummary || lastLoadedPrivacySummary;
    if (!summary || typeof summary !== "object") return false;
    if (summary.union_dates_places === false) return true;
    const livingHidden = Boolean(summary.living && summary.living.union_dates_places === false);
    const deceasedHidden = Boolean(summary.deceased && summary.deceased.union_dates_places === false);
    return livingHidden || deceasedHidden;
  }

  function getUnionDisplayMeta(union, memberUnions, privacySummary) {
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
        isNeutral: false,
        statusKey,
      };
    }

    // 2. Open marriage(s): if union details are redacted by Privacy Rules, use neutral styling
    if (isMarriageType && _isUnionDatesPlacesHidden(privacySummary)) {
      return {
        label: "Married",
        badgeText: "Married",
        yearText: startYear ? String(startYear) : "",
        isActive: false,
        isEnded: false,
        isMuted: true,
        isNeutral: true,
        statusKey: "married",
      };
    }

    // 3. Open marriage(s): if member has 2+ open marriages, only chronologically latest is active green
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
            isNeutral: false,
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
          isNeutral: false,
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
        isNeutral: false,
        statusKey: "married",
      };
    }

    // 4. Partner / other open union -> muted
    const label = formatUnionType(u.union_type);
    return {
      label,
      badgeText: label,
      yearText: startYear ? String(startYear) : "",
      isActive: false,
      isEnded: false,
      isMuted: true,
      isNeutral: false,
      statusKey: normType || "partner",
    };
  }

  function _hostnameMatches(hostname, domain) {
    const h = String(hostname || "").toLowerCase();
    const d = String(domain || "").toLowerCase();
    return h === d || h.endsWith("." + d);
  }

  function resolveMediaUrl(rawUrl, storageProvider) {
    if (!isSafeUrl(rawUrl)) return null;
    const url = rawUrl.trim();
    const provider = storageProvider ? String(storageProvider).trim().toLowerCase() : "";

    let parsedUrl = null;
    try {
      parsedUrl = new URL(url, "https://local.invalid");
    } catch (_) {
      parsedUrl = null;
    }
    const host = parsedUrl ? parsedUrl.hostname : "";
    const isAbsolute = /^https?:\/\//i.test(url);

    // Google Drive
    if (provider === "google_drive" || (isAbsolute && _hostnameMatches(host, "drive.google.com"))) {
      const pathPart = parsedUrl ? parsedUrl.pathname : url;
      const dMatch = pathPart.match(/\/file\/d\/([A-Za-z0-9_-]+)/i);
      const qId = parsedUrl ? parsedUrl.searchParams.get("id") : null;
      const fileId = (dMatch && dMatch[1]) || (qId && /^[A-Za-z0-9_-]+$/.test(qId) ? qId : null);
      if (fileId) {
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
    if (
      provider === "youtube" ||
      (isAbsolute && (_hostnameMatches(host, "youtube.com") || _hostnameMatches(host, "youtu.be")))
    ) {
      let videoId = null;
      if (parsedUrl) {
        if (_hostnameMatches(host, "youtu.be")) {
          const seg = parsedUrl.pathname.replace(/^\/+/, "").split("/")[0];
          if (/^[A-Za-z0-9_-]{6,}$/.test(seg)) videoId = seg;
        } else if (parsedUrl.searchParams.get("v")) {
          const v = parsedUrl.searchParams.get("v");
          if (/^[A-Za-z0-9_-]{6,}$/.test(v)) videoId = v;
        } else {
          const pMatch = parsedUrl.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/i);
          if (pMatch) videoId = pMatch[1];
        }
      }
      if (videoId) {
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

    // OneDrive / SharePoint
    if (
      provider === "onedrive" ||
      (isAbsolute &&
        (_hostnameMatches(host, "1drv.ms") ||
          _hostnameMatches(host, "onedrive.live.com") ||
          _hostnameMatches(host, "sharepoint.com")))
    ) {
      let directUrl = url;
      let thumbnailUrl = null;
      if (isAbsolute && _hostnameMatches(host, "onedrive.live.com") && /^\/redir/i.test(parsedUrl.pathname)) {
        const redirUrl = new URL(parsedUrl.href);
        redirUrl.pathname = redirUrl.pathname.replace(/^\/redir/i, "/download");
        directUrl = redirUrl.href;
        thumbnailUrl = directUrl;
      }
      return {
        provider: "onedrive",
        viewUrl: url,
        directUrl,
        thumbnailUrl,
        embedUrl: parsedUrl && /\/embed/i.test(parsedUrl.pathname) ? url : null,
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
    const host = globalScope.location ? String(globalScope.location.hostname || "").toLowerCase() : "";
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

    // 2. Load ./public_data.json on static hosting without cache-busting query string
    if (!loaded && globalScope.location && globalScope.location.protocol !== "file:") {
      try {
        const res = await fetch("./public_data.json");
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
      lastLoadedPrivacySummary = null;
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

    return {
      meta,
      members: loaded.members || [],
      relationships: loaded.relationships || [],
      unions: loaded.unions || [],
      locations: loaded.locations || [],
      media: loaded.media || [],
      stories: loaded.stories || [],
      story_mentions: loaded.story_mentions || [],
      unsorted_photos: Array.isArray(loaded.unsorted_photos) ? loaded.unsorted_photos : [],
    };
  }

  function buildFamilyGraphIndex(members, relationships) {
    const memberMap = new Map((members || []).map((m) => [m.id, m]));
    const parentsSetMap = new Map();
    const childrenSetMap = new Map();
    (members || []).forEach((m) => {
      parentsSetMap.set(m.id, new Set());
      childrenSetMap.set(m.id, new Set());
    });
    (relationships || []).forEach((rel) => {
      if (memberMap.has(rel.parent_id) && memberMap.has(rel.child_id)) {
        parentsSetMap.get(rel.child_id).add(rel.parent_id);
        childrenSetMap.get(rel.parent_id).add(rel.child_id);
      }
    });
    const parentsMap = new Map();
    const childrenMap = new Map();
    parentsSetMap.forEach((setVal, mid) => {
      parentsMap.set(mid, Array.from(setVal));
    });
    childrenSetMap.forEach((setVal, mid) => {
      childrenMap.set(mid, Array.from(setVal));
    });
    return { memberMap, parentsMap, childrenMap };
  }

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
      globalScope.addEventListener("resize", syncHeight);
    }
  }

  function formatSafeLocationPlace(loc) {
    if (!loc) return "";
    const parts = [];
    const city = (loc.city || "").trim();
    const state = (loc.state_province || "").trim();
    const country = (loc.country || "").trim();
    if (loc.location_name && String(loc.location_name).trim()) {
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

  function formatStorageProvider(provider) {
    if (!provider) return "";
    const norm = String(provider).trim().toLowerCase();
    const labels = {
      google_drive: "Google Drive",
      onedrive: "OneDrive",
      youtube: "YouTube",
      local: "Local Archive",
    };
    if (labels[norm]) return labels[norm];
    return norm
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  function sortLocationsChronologically(locations) {
    if (!Array.isArray(locations)) return [];
    return [...locations].sort((a, b) => {
      const pa = parsePartialDate(a && a.start_date);
      const pb = parsePartialDate(b && b.start_date);
      const hasA = pa.year !== null && !Number.isNaN(pa.year);
      const hasB = pb.year !== null && !Number.isNaN(pb.year);
      const rankA = hasA ? 0 : (a && a.is_current ? 2 : 1);
      const rankB = hasB ? 0 : (b && b.is_current ? 2 : 1);
      if (rankA !== rankB) return rankA - rankB;
      if (hasA && hasB) {
        if (pa.year !== pb.year) return pa.year - pb.year;
        const ma = pa.month !== null ? pa.month : 0;
        const mb = pb.month !== null ? pb.month : 0;
        if (ma !== mb) return ma - mb;
        const da = pa.day !== null ? pa.day : 0;
        const db = pb.day !== null ? pb.day : 0;
        if (da !== db) return da - db;
      }
      return (Number(a && a.id) || 0) - (Number(b && b.id) || 0);
    });
  }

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
    if (!globalScope || !globalScope.history || typeof globalScope.history.pushState !== "function") return;
    try {
      drawerHistoryDepth += 1;
      globalScope.history.pushState({ _memberDrawer: true, depth: drawerHistoryDepth, memberId }, "");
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
    const privacySummary = opts.privacySummary || lastLoadedPrivacySummary;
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
      const pathName = globalScope.location ? String(globalScope.location.pathname || "") : "";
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

      if (!fromPopstate && drawerHistoryDepth > 0 && globalScope && globalScope.history && typeof globalScope.history.go === "function") {
        const rewind = drawerHistoryDepth;
        drawerHistoryDepth = 0;
        drawerHistoryNavMode = "closing";
        try {
          globalScope.history.go(-rewind);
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
          if (drawerHistoryDepth > 1 && globalScope && globalScope.history && typeof globalScope.history.back === "function") {
            globalScope.history.back();
          } else {
            stepBackDrawer();
          }
        });
      }
      if (backdrop) backdrop.addEventListener("click", () => close());
      globalScope.addEventListener("popstate", () => {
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
      globalScope.addEventListener("keydown", (e) => {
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

  let _nfdPickerCounter = 0;

  function _memberDisplayName(m) {
    const full = formatMemberFullName(m);
    return full || `Member #${m && m.id !== undefined ? m.id : "?"}`;
  }

  function createNfdMemberIndex(members) {
    const list = Array.isArray(members) ? members : [];
    const entries = [];
    const byId = new Map();

    list.forEach((m) => {
      if (!m || m.id === undefined || m.id === null) return;
      const numericId = Number(m.id);
      const idKey = Number.isFinite(numericId) ? numericId : String(m.id);
      const fullName = _memberDisplayName(m);
      const nickname = String(m.nickname || "").trim();
      const normFullName = normalizeSearchText(fullName);
      const normNickname = normalizeSearchText(nickname);
      const genLabel = formatGenerationLabel(m.generation, m.gender, true);
      const birthFmt = formatPartialDate(m.birth_date);
      const normSearch = `${normFullName} ${normNickname} #${m.id} ${String(m.id)}`.trim();

      const entry = {
        member: m,
        id: idKey,
        fullName,
        nickname,
        genLabel,
        birthFmt,
        normFullName,
        normNickname,
        normSearch,
      };
      entries.push(entry);
      byId.set(idKey, entry);
      byId.set(String(m.id), entry);
    });

    return { entries, byId };
  }

  function queryNfdMembers(indexOrMembers, rawQuery, maxResults = 25) {
    const q = String(rawQuery || "").trim();
    if (!q) return [];

    const index =
      indexOrMembers && Array.isArray(indexOrMembers.entries) && indexOrMembers.byId instanceof Map
        ? indexOrMembers
        : createNfdMemberIndex(indexOrMembers);

    const limitNum = Number(maxResults);
    const limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.floor(limitNum) : 25;

    const idMatch = q.match(/#(\d+)\)?$/);
    if (idMatch) {
      const targetId = parseInt(idMatch[1], 10);
      const exactById = index.byId.get(targetId);
      if (exactById) {
        return [exactById.member];
      }
    }

    const normQ = normalizeSearchText(q);
    if (!normQ) return [];

    const exact = [];
    const prefix = [];
    const partial = [];
    const seen = new Set();

    for (let i = 0; i < index.entries.length; i++) {
      const entry = index.entries[i];
      if (entry.normFullName === normQ || (entry.normNickname && entry.normNickname === normQ)) {
        exact.push(entry.member);
        seen.add(entry.id);
      }
    }

    for (let i = 0; i < index.entries.length && exact.length + prefix.length < limit; i++) {
      const entry = index.entries[i];
      if (seen.has(entry.id)) continue;
      if (entry.normFullName.startsWith(normQ) || (entry.normNickname && entry.normNickname.startsWith(normQ))) {
        prefix.push(entry.member);
        seen.add(entry.id);
      }
    }

    for (let i = 0; i < index.entries.length && exact.length + prefix.length + partial.length < limit; i++) {
      const entry = index.entries[i];
      if (seen.has(entry.id)) continue;
      if (entry.normSearch.includes(normQ)) {
        partial.push(entry.member);
        seen.add(entry.id);
      }
    }

    return exact.concat(prefix, partial).slice(0, limit);
  }

  function attachNfdMemberPicker({
    inputEl,
    clearBtnEl = null,
    members = [],
    onSelect = null,
    onNoMatch = null,
    onClear = null,
    maxResults = 25,
  }) {
    if (!inputEl || typeof document === "undefined") {
      return { destroy() { }, close() { }, setMembers() { } };
    }

    let index = createNfdMemberIndex(members);
    let currentResults = [];
    let activeIdx = -1;
    let isOpen = false;
    const limit = Number.isFinite(Number(maxResults)) && Number(maxResults) > 0 ? Math.floor(Number(maxResults)) : 25;

    _nfdPickerCounter += 1;
    const listboxId = `nfd-picker-listbox-${_nfdPickerCounter}`;

    const host = inputEl.parentElement || document.body;
    const listboxEl = document.createElement("div");
    listboxEl.id = listboxId;
    listboxEl.className = "nfd-picker-listbox";
    listboxEl.setAttribute("role", "listbox");
    listboxEl.setAttribute("aria-label", "Matching family members");
    listboxEl.hidden = true;
    host.appendChild(listboxEl);

    inputEl.setAttribute("role", "combobox");
    inputEl.setAttribute("aria-autocomplete", "list");
    inputEl.setAttribute("aria-expanded", "false");
    inputEl.setAttribute("aria-controls", listboxId);
    inputEl.setAttribute("autocomplete", "off");

    function syncClearBtn() {
      if (!clearBtnEl) return;
      const hasValue = Boolean(inputEl.value && inputEl.value.length > 0);
      clearBtnEl.classList.toggle("visible", hasValue);
    }

    function updateActiveOption(nextIdx) {
      activeIdx = nextIdx;
      const options = listboxEl.querySelectorAll(".nfd-picker-option");
      options.forEach((optEl, idx) => {
        const selected = idx === activeIdx;
        optEl.setAttribute("aria-selected", selected ? "true" : "false");
        if (selected) {
          inputEl.setAttribute("aria-activedescendant", optEl.id);
          if (typeof optEl.scrollIntoView === "function") {
            optEl.scrollIntoView({ block: "nearest" });
          }
        }
      });
      if (activeIdx < 0) {
        inputEl.removeAttribute("aria-activedescendant");
      }
    }

    function close() {
      isOpen = false;
      activeIdx = -1;
      listboxEl.hidden = true;
      inputEl.setAttribute("aria-expanded", "false");
      inputEl.removeAttribute("aria-activedescendant");
    }

    function renderSuggestions() {
      const q = inputEl.value.trim();
      if (!q) {
        currentResults = [];
        listboxEl.innerHTML = "";
        close();
        return;
      }

      currentResults = queryNfdMembers(index, q, limit);
      if (currentResults.length === 0) {
        listboxEl.innerHTML = `<div class="nfd-picker-empty" role="status">No matching members</div>`;
        activeIdx = -1;
        inputEl.removeAttribute("aria-activedescendant");
      } else {
        listboxEl.innerHTML = currentResults
          .map((m, idx) => {
            const entry = index.byId.get(Number(m.id)) || index.byId.get(String(m.id));
            const fullName = entry ? entry.fullName : _memberDisplayName(m);
            const nick = m.nickname ? ` "${m.nickname}"` : "";
            const genStr = entry ? entry.genLabel : formatGenerationLabel(m.generation, m.gender, true);
            const birthFmt = entry ? entry.birthFmt : formatPartialDate(m.birth_date);
            const metaParts = [genStr, birthFmt ? `b. ${birthFmt}` : "", `#${m.id}`].filter(Boolean);
            return `
              <button
                type="button"
                class="nfd-picker-option"
                role="option"
                id="${escapeHtml(listboxId)}-opt-${idx}"
                data-index="${idx}"
                data-member-id="${escapeHtml(m.id)}"
                aria-selected="false"
              >
                <span class="nfd-picker-name">${escapeHtml(fullName)}${nick ? `<span class="nfd-picker-nick">${escapeHtml(nick)}</span>` : ""}</span>
                <span class="nfd-picker-meta">${escapeHtml(metaParts.join(" · "))}</span>
              </button>
            `;
          })
          .join("");
        activeIdx = -1;
        inputEl.removeAttribute("aria-activedescendant");
      }

      isOpen = true;
      listboxEl.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    }

    function selectMember(member) {
      if (!member) return;
      inputEl.value = _memberDisplayName(member);
      syncClearBtn();
      close();
      if (typeof onSelect === "function") {
        onSelect(member);
      }
    }

    function onInput() {
      syncClearBtn();
      renderSuggestions();
    }

    function onFocus() {
      if (inputEl.value.trim()) {
        renderSuggestions();
      }
    }

    function onKeydown(e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!isOpen && inputEl.value.trim()) renderSuggestions();
        if (currentResults.length === 0) return;
        const nextIdx = activeIdx + 1 >= currentResults.length ? 0 : activeIdx + 1;
        updateActiveOption(nextIdx);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!isOpen && inputEl.value.trim()) renderSuggestions();
        if (currentResults.length === 0) return;
        const nextIdx = activeIdx <= 0 ? currentResults.length - 1 : activeIdx - 1;
        updateActiveOption(nextIdx);
        return;
      }

      if (e.key === "Escape") {
        if (isOpen) {
          e.preventDefault();
          close();
        }
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        const raw = inputEl.value.trim();
        if (!raw) return;
        if (isOpen && activeIdx >= 0 && currentResults[activeIdx]) {
          selectMember(currentResults[activeIdx]);
          return;
        }
        const matches = currentResults.length > 0 ? currentResults : queryNfdMembers(index, raw, limit);
        if (matches.length > 0) {
          selectMember(matches[0]);
        } else {
          close();
          if (typeof onNoMatch === "function") {
            onNoMatch(raw);
          }
        }
      }
    }

    function onListboxMousedown(e) {
      if (e.target && e.target.closest && e.target.closest(".nfd-picker-option")) {
        e.preventDefault();
      }
    }

    function onListboxClick(e) {
      const optEl = e.target && e.target.closest ? e.target.closest(".nfd-picker-option") : null;
      if (!optEl) return;
      const idx = parseInt(optEl.dataset.index, 10);
      const member = Number.isFinite(idx) ? currentResults[idx] : null;
      if (member) {
        selectMember(member);
      }
    }

    function onDocumentClick(e) {
      if (!isOpen) return;
      if (host.contains(e.target)) return;
      close();
    }

    function onClearClick() {
      inputEl.value = "";
      currentResults = [];
      syncClearBtn();
      close();
      if (typeof onClear === "function") {
        onClear();
      }
      inputEl.focus();
    }

    inputEl.addEventListener("input", onInput);
    inputEl.addEventListener("focus", onFocus);
    inputEl.addEventListener("keydown", onKeydown);
    listboxEl.addEventListener("mousedown", onListboxMousedown);
    listboxEl.addEventListener("click", onListboxClick);
    document.addEventListener("click", onDocumentClick);
    if (clearBtnEl) {
      clearBtnEl.addEventListener("click", onClearClick);
    }
    syncClearBtn();

    return {
      close,
      setMembers(nextMembers) {
        index = createNfdMemberIndex(nextMembers);
        if (isOpen) renderSuggestions();
      },
      destroy() {
        inputEl.removeEventListener("input", onInput);
        inputEl.removeEventListener("focus", onFocus);
        inputEl.removeEventListener("keydown", onKeydown);
        listboxEl.removeEventListener("mousedown", onListboxMousedown);
        listboxEl.removeEventListener("click", onListboxClick);
        document.removeEventListener("click", onDocumentClick);
        if (clearBtnEl) {
          clearBtnEl.removeEventListener("click", onClearClick);
        }
        if (listboxEl.parentNode) {
          listboxEl.parentNode.removeChild(listboxEl);
        }
      },
    };
  }

  const exported = {
    MONTH_NAMES,
    MONTH_SHORT,
    escapeHtml,
    normalizeSearchText,
    isMemberLiving,
    isSafeUrl,
    getInitials,
    formatMemberFullName,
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
    buildFamilyGraphIndex,
    initHeaderHeightObserver,
    ensureMemberDrawer,
    formatSafeLocationPlace,
    bindAvatarFallback,
    attachRelationAvatarFallbacks,
    populateMemberDrawer,
    initDrawerEvents,
    syncLocalAdminNavLink,
    createNfdMemberIndex,
    queryNfdMembers,
    attachNfdMemberPicker,
  };

  globalScope.FamilyRegistry = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
