// Pure formatting, date, and escaping helpers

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


  function normalizeSearchText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function isMemberLiving(val) {
    return val === 1 || val === true;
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


  const LOCATION_TYPE_ORDER = [
    "birth",
    "death",
    "burial",
    "residence",
    "work",
    "education",
    "travel",
    "migration",
    "historical",
    "other",
  ];
  const LOCATION_TYPE_LABELS = {
    birth: "Birth",
    death: "Death",
    burial: "Burial",
    residence: "Residence",
    work: "Work",
    education: "Education",
    travel: "Travel",
    migration: "Migration",
    historical: "Historical",
    other: "Other",
  };
  const LOCATION_TYPE_RANK = new Map(LOCATION_TYPE_ORDER.map((t, i) => [t, i]));

  function _expandLocationTag(rawTag) {
    const trimmed = String(rawTag ?? "").trim();
    if (!trimmed) return [];
    const low = trimmed.toLowerCase();
    if (low === "birthplace_and_residence") return ["birth", "residence"];
    if (low === "birthplace") return ["birth"];
    if (LOCATION_TYPE_RANK.has(low)) return [low];
    return [trimmed];
  }

  function getLocationTypes(loc, fallback = "residence") {
    const rawList =
      loc && Array.isArray(loc.location_types) && loc.location_types.length > 0
        ? loc.location_types
        : (loc && loc.location_type ? [loc.location_type] : (fallback ? [fallback] : []));
    const seen = new Set();
    const tags = [];
    rawList.forEach((item) => {
      _expandLocationTag(item).forEach((tag) => {
        const key = tag.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        tags.push(tag);
      });
    });
    if (tags.length === 0 && fallback) {
      tags.push(fallback);
    }
    const canonical = [];
    const custom = [];
    tags.forEach((t) => {
      if (LOCATION_TYPE_RANK.has(t.toLowerCase())) {
        canonical.push(t.toLowerCase());
      } else {
        custom.push(t);
      }
    });
    canonical.sort((a, b) => LOCATION_TYPE_RANK.get(a) - LOCATION_TYPE_RANK.get(b));
    return [...canonical, ...custom];
  }

  function formatLocationTypeLabel(rawType) {
    const trimmed = String(rawType ?? "").trim();
    if (!trimmed) return "Residence";
    const norm = trimmed.toLowerCase();
    if (LOCATION_TYPE_LABELS[norm]) return LOCATION_TYPE_LABELS[norm];
    return trimmed
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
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

export {
  MONTH_NAMES,
  MONTH_SHORT,
  escapeHtml,
  normalizeSearchText,
  isMemberLiving,
  sanitizeMailtoHref,
  sanitizeTelHref,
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
  LOCATION_TYPE_ORDER,
  LOCATION_TYPE_LABELS,
  getLocationTypes,
  formatLocationTypeLabel,
  formatSafeLocationPlace,
  formatStorageProvider,
  sortLocationsChronologically,
};
