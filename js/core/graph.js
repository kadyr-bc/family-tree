// Family graph indexing and union chronology helpers
import { parsePartialDate, formatPartialDate, formatUnionType, isMemberLiving, getYearFromDate } from "./format.js";
import { getLastLoadedPrivacySummary } from "./data.js";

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
    const summary = privacySummary || getLastLoadedPrivacySummary();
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


export {
  sortUnionsChronologically,
  getUnionDisplayMeta,
  buildFamilyGraphIndex,
};
