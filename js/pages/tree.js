// Interactive Collapsible Top-to-Bottom Vertical D3.js Family Tree (ES Module)
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import {
  MONTH_SHORT,
  MONTH_NAMES,
  escapeHtml,
  parsePartialDate,
  formatPartialDate,
  getYearFromDate,
  formatGenerationLabel,
  isMemberLiving,
  getInitials,
  formatMemberFullName,
} from "../core/format.js";
import {
  sortUnionsChronologically,
  getUnionDisplayMeta,
  buildFamilyGraphIndex,
} from "../core/graph.js";
import {
  getMemberPortraitUrl,
  resolveMediaUrl,
  bindAvatarFallback,
} from "../core/media.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import {
  populateMemberDrawer,
  initDrawerEvents,
  getPersistedDrawerMemberId,
  clearPersistedDrawerState,
} from "../components/member-drawer.js";
import { attachNfdMemberPicker } from "../components/nfd-picker.js";

async function startTreePage() {
  if (typeof customElements !== "undefined" && typeof customElements.whenDefined === "function") {
    await Promise.all([
      customElements.whenDefined("family-header"),
      customElements.whenDefined("member-drawer"),
    ]);
  }
  const familyHeaderEl = document.querySelector("family-header");
  const memberDrawerEl = document.querySelector("member-drawer");
  if (typeof customElements !== "undefined" && typeof customElements.upgrade === "function") {
    if (familyHeaderEl) customElements.upgrade(familyHeaderEl);
    if (memberDrawerEl) customElements.upgrade(memberDrawerEl);
  }

  initHeaderHeightObserver();

  const d3 = globalThis.d3;
  const statsEl = document.getElementById("tree-stats");
  if (!d3) {
    if (statsEl) statsEl.textContent = "D3.js could not be loaded.";
    console.error("D3.js is missing.");
    return;
  }

let treeData = {
  meta: {
    mode: "public",
    focus_member_id: null,
    branch_roots: [],
    default_expand_through_generation: 2,
  },
  members: [],
  relationships: [],
  unions: [],
};
let memberMap = new Map();
let parentsMap = new Map();
let childrenMap = new Map();
let unionsMap = new Map();
let unionChildren = new Map();
let selectedMemberId = null;
let searchHighlightTimer = null;
let searchToastTimer = null;

// Tree & SVG State
let root = null;
let branchRoots = [];
let activeBranchId = "all";
let expandThroughGen = 2;
let treeLayout = null;
let activeViewMode = (new URLSearchParams(window.location.search).get("view") === "classic") ? "classic" : "indented";
let indentedResult = null;
let currentZoomTransform = d3.zoomIdentity;
let isHighlightsCollapsed = false;
let activeGenDepthFilter = null;
let highlightsData = null;
let onClearGenFilter = null;
let renderedBranchBounds = [];
let lastEdgePillSignature = "";
let edgePillsRaf = null;
let cachedEdgeViewportWidth = 0;
let cachedEdgeViewportHeight = 0;
let cachedToolbarClearance = 0;

function formatMemberDisplayName(m) {
  if (!m) return "Unknown";
  return formatMemberFullName(m) || "Unknown";
}

// Manual per-branch banner overrides keyed by branch root member ID (1, 820, 822).
// Replace `null` with a string (e.g. title: "Brito Branch") to override; leave `null` for auto text.
const BRANCH_BANNER_OVERRIDES = {
  1: {
    title: "BRITO BRANCH",
    subtitle: "Descendants of Jose Lisandro Brito\n6 Generations · Since 1888",
    countText: null,
  },
  820: {
    title: "PEREZ BRANCH",
    subtitle: "Descendants of Jose Ovidio Perez\n6 Generations · Since 1879",
    countText: null,
  },
  822: {
    title: "FERNANDEZ BRANCH",
    subtitle: "Descendants of Maria Dolores Fernandez\n6 Generations · Since 1896",
    countText: null,
  },
};

function getBranchBannerOverride(memberId) {
  const raw = BRANCH_BANNER_OVERRIDES[Number(memberId)];
  if (!raw) return {};
  if (typeof raw === "string") return { title: raw };
  return raw;
}

function getShortBranchLabel(memberId, bannerTitle = null) {
  const ov = getBranchBannerOverride(memberId);
  const rawOverrideTitle = ov && ov.title ? String(ov.title).trim() : "";
  if (rawOverrideTitle) {
    const short = rawOverrideTitle.replace(/\s+branch$/i, "").trim();
    if (short && short === short.toUpperCase()) {
      return short.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    }
    if (short) return short;
  }
  const rm = memberMap.get(Number(memberId));
  if (rm && rm.last_name && String(rm.last_name).trim()) {
    const ln = String(rm.last_name).trim();
    return ln === ln.toUpperCase()
      ? ln.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
      : ln;
  }
  if (bannerTitle && String(bannerTitle).trim()) {
    const cleaned = String(bannerTitle).replace(/\s+branch$/i, "").trim();
    if (cleaned) {
      return cleaned === cleaned.toUpperCase()
        ? cleaned.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
        : cleaned;
    }
  }
  if (rm) {
    const full = formatMemberFullName(rm);
    if (full) return full;
  }
  return `Branch ${memberId}`;
}

// Card & Tree Geometry (Readable Card Layout)
const CARD_WIDTH = 160;
const CARD_HEIGHT = 118;
const NODE_SEP_X = 184;
const NODE_SEP_Y = 182;
const LARGE_TREE_NODE_THRESHOLD = 120;

const reducedMotionQuery = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : null;

function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

function getTransitionDuration(visibleCount, defaultMs = 280) {
  if (prefersReducedMotion()) return 0;
  if (Number(visibleCount) > LARGE_TREE_NODE_THRESHOLD) return 0;
  return defaultMs;
}

function wrapName(fullName, maxChars = 17, maxLines = 3) {
  if (!fullName || !String(fullName).trim()) return ["Unknown"];
  const rawWords = String(fullName).trim().split(/\s+/);
  const tokens = [];
  for (const word of rawWords) {
    if (word.length <= maxChars) {
      tokens.push(word);
    } else {
      for (let i = 0; i < word.length; i += maxChars) {
        tokens.push(word.slice(i, i + maxChars));
      }
    }
  }

  const lines = [];
  let currentLine = "";
  for (const token of tokens) {
    if (!currentLine) {
      currentLine = token;
    } else if ((currentLine + " " + token).length <= maxChars) {
      currentLine += " " + token;
    } else {
      lines.push(currentLine);
      currentLine = token;
    }
  }
  if (currentLine) lines.push(currentLine);

  if (lines.length <= maxLines) return lines;
  const capped = lines.slice(0, maxLines);
  const last = capped[maxLines - 1];
  if (!last.endsWith("…")) {
    capped[maxLines - 1] = (last.length >= maxChars ? last.slice(0, maxChars - 1) : last) + "…";
  }
  return capped;
}

const memberSearchInput = document.getElementById("member-search");
const memberSearchClear = document.getElementById("member-search-clear");
const branchSwitcher = document.getElementById("branch-switcher");
const btnExpandAll = document.getElementById("btn-expand-all");
const btnCollapseAll = document.getElementById("btn-collapse-all");
const btnExpandGen = document.getElementById("btn-expand-gen");
const btnCollapseGen = document.getElementById("btn-collapse-gen");
const btnResetView = document.getElementById("btn-reset-view");
const btnViewIndented = document.getElementById("btn-view-indented");
const btnViewClassic = document.getElementById("btn-view-classic");
const treePageEl = document.getElementById("tree-page");
const highlightsPanelEl = document.getElementById("family-highlights-panel");
const highlightsBodyEl = document.getElementById("highlights-panel-body");
const indentedScrollbarEl = document.getElementById("indented-scrollbar");
const indentedThumbEl = document.getElementById("indented-scrollbar-thumb");
const btnHighlightsClose = document.getElementById("btn-highlights-close");
const btnHighlightsOpen = document.getElementById("btn-highlights-open");
const loadingOverlayEl = document.getElementById("tree-loading-overlay");
const loadingTextEl = document.getElementById("tree-loading-text");
const errorOverlayEl = document.getElementById("tree-error-overlay");
const errorMessageEl = document.getElementById("tree-error-message");
const searchToastEl = document.getElementById("tree-search-toast");
const branchEdgePillsEl = document.getElementById("branch-edge-pills");
const branchEdgeTopEl = branchEdgePillsEl ? branchEdgePillsEl.querySelector(".branch-edge-top") : null;
const branchEdgeBottomEl = branchEdgePillsEl ? branchEdgePillsEl.querySelector(".branch-edge-bottom") : null;
const branchEdgeLeftEl = branchEdgePillsEl ? branchEdgePillsEl.querySelector(".branch-edge-left") : null;
const branchEdgeRightEl = branchEdgePillsEl ? branchEdgePillsEl.querySelector(".branch-edge-right") : null;
const treeToolbarEl = document.querySelector(".tree-toolbar");

function syncHeaderMode(mode) {
  const resolvedMode = mode || "public";
  const headerEl = document.querySelector("family-header");
  if (headerEl && typeof headerEl.setMode === "function") {
    headerEl.setMode(resolvedMode, () => selectedMemberId);
  } else {
    syncLocalAdminNavLink(resolvedMode, () => selectedMemberId);
  }
}

// SVG & Zoom Setup
const svg = d3.select("#tree-svg");
const defs = svg.append("defs");
defs.append("clipPath")
  .attr("id", "card-corner-clip")
  .append("rect")
  .attr("x", -CARD_WIDTH / 2)
  .attr("y", -CARD_HEIGHT / 2)
  .attr("width", CARD_WIDTH)
  .attr("height", CARD_HEIGHT)
  .attr("rx", 8)
  .attr("ry", 8);

defs.append("clipPath")
  .attr("id", "branch-header-clip")
  .append("rect")
  .attr("id", "branch-header-clip-rect")
  .attr("rx", 8)
  .attr("ry", 8);

const container = document.getElementById("canvas-container");
const g = svg.append("g").attr("class", "tree-root-group");
const linksGroup = g.append("g").attr("class", "links-layer");
const dividersGroup = g.append("g").attr("class", "dividers-layer");
const branchHeaderGroup = g.append("g").attr("class", "branch-header-layer");
const nodesGroup = g.append("g").attr("class", "nodes-layer");

const zoom = d3.zoom()
  .scaleExtent([0.08, 2.5])
  .wheelDelta((event) => {
    const norm = event.deltaMode === 1
      ? event.deltaY * 16
      : (event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY);
    const clamped = Math.max(-120, Math.min(120, norm));
    return -clamped * (activeViewMode === "indented" ? 0.0018 : 0.0022);
  })
  .filter((event) => {
    if (event.type === "wheel") {
      return activeViewMode !== "indented" || event.ctrlKey || event.metaKey;
    }
    return !event.ctrlKey && !event.button;
  })
  .constrain((transform) => {
    if (activeViewMode !== "indented" || !indentedResult) return transform;
    const { bounds } = indentedResult;
    const vw = container.clientWidth || window.innerWidth || 800;
    const vh = container.clientHeight || window.innerHeight || 600;
    const k = Math.max(0.65, Math.min(1.55, transform.k || 1));
    const { minY, maxY } = getIndentedYBounds(bounds, k, vh);
    let nextY = Math.max(minY, Math.min(maxY, transform.y));
    let nextX = transform.x;
    const usableVw = Math.max(1, vw - 16);
    if (bounds.width * k <= usableVw - 12) {
      nextX = getIndentedLeftTx(vw, bounds, k);
    } else {
      const minX = usableVw - 8 - bounds.maxX * k;
      const maxX = 8 - bounds.minX * k;
      nextX = Math.max(minX, Math.min(maxX, nextX));
    }
    return d3.zoomIdentity.translate(nextX, nextY).scale(k);
  })
  .on("zoom", (event) => {
    currentZoomTransform = event.transform;
    g.attr("transform", currentZoomTransform);
    syncIndentedScrollbar();
    scheduleOffscreenBranchPillsUpdate();
  });

function syncBranchEdgePosition() {
  if (!branchEdgePillsEl || !container) return;
  const nativeScroll = isIndentedNativeScrollMode();
  let clearance = 0;
  if (treeToolbarEl) {
    const tbRect = treeToolbarEl.getBoundingClientRect();
    if (nativeScroll) {
      clearance = Math.max(0, Math.round(tbRect.bottom));
    } else {
      const containerRect = container.getBoundingClientRect();
      clearance = Math.max(0, Math.round(tbRect.bottom - containerRect.top));
    }
  } else {
    clearance = nativeScroll ? 0 : getToolbarClearance();
  }
  cachedToolbarClearance = clearance;
  cachedEdgeViewportWidth = container.clientWidth || window.innerWidth || 800;
  cachedEdgeViewportHeight = nativeScroll
    ? (window.innerHeight || container.clientHeight || 600)
    : (container.clientHeight || window.innerHeight || 600);
  branchEdgePillsEl.style.setProperty("--tree-toolbar-clearance", `${clearance}px`);
}

function hideBranchEdgeRails() {
  const allRails = [branchEdgeTopEl, branchEdgeBottomEl, branchEdgeLeftEl, branchEdgeRightEl];
  if (lastEdgePillSignature === "" && allRails.every((el) => !el || el.hidden)) {
    return;
  }
  lastEdgePillSignature = "";
  allRails.forEach((railEl) => {
    if (railEl) {
      railEl.textContent = "";
      railEl.hidden = true;
    }
  });
}

function updateOffscreenBranchPills(transform) {
  if (edgePillsRaf) {
    cancelAnimationFrame(edgePillsRaf);
    edgePillsRaf = null;
  }
  if (!branchEdgeLeftEl || !branchEdgeRightEl) return;
  if (!Array.isArray(renderedBranchBounds) || renderedBranchBounds.length <= 1) {
    hideBranchEdgeRails();
    return;
  }

  const nativeScroll = isIndentedNativeScrollMode();
  if (nativeScroll) {
    syncBranchEdgePosition();
  }

  const t = transform || currentZoomTransform || d3.zoomIdentity;
  const k = nativeScroll ? 1 : (Number.isFinite(t.k) ? t.k : 1);
  const tx = Number.isFinite(t.x) ? t.x : 0;
  let ty = Number.isFinite(t.y) ? t.y : 0;
  if (nativeScroll && container) {
    ty = container.getBoundingClientRect().top + ty;
  }
  const viewWidth = cachedEdgeViewportWidth || (container && container.clientWidth) || window.innerWidth || 800;
  const viewHeight = cachedEdgeViewportHeight || (container && container.clientHeight) || window.innerHeight || 600;
  const topBound = cachedToolbarClearance;
  const margin = 16;

  const offLeft = [];
  const offRight = [];
  const offTop = [];
  const offBottom = [];

  for (let i = 0; i < renderedBranchBounds.length; i++) {
    const b = renderedBranchBounds[i];
    const screenMinX = b.minX * k + tx;
    const screenMaxX = b.maxX * k + tx;
    const screenMinY = b.minY * k + ty;
    const screenMaxY = b.maxY * k + ty;
    if (screenMaxX < margin) {
      offLeft.push({ rootId: b.rootId, label: b.label, dist: margin - screenMaxX });
    } else if (screenMinX > viewWidth - margin) {
      offRight.push({ rootId: b.rootId, label: b.label, dist: screenMinX - (viewWidth - margin) });
    } else if (screenMaxY < topBound + margin) {
      offTop.push({ rootId: b.rootId, label: b.label, dist: (topBound + margin) - screenMaxY });
    } else if (screenMinY > viewHeight - margin) {
      offBottom.push({ rootId: b.rootId, label: b.label, dist: screenMinY - (viewHeight - margin) });
    }
  }

  if (offLeft.length === 0 && offRight.length === 0 && offTop.length === 0 && offBottom.length === 0) {
    hideBranchEdgeRails();
    return;
  }

  offLeft.sort((a, b) => a.dist - b.dist);
  offRight.sort((a, b) => a.dist - b.dist);
  offTop.sort((a, b) => a.dist - b.dist);
  offBottom.sort((a, b) => a.dist - b.dist);

  const sigPart = (list) => list.map((i) => `${i.rootId}:${i.label}`).join(",");
  const nextSig = `${sigPart(offTop)}||${sigPart(offBottom)}||${sigPart(offLeft)}||${sigPart(offRight)}`;
  if (nextSig === lastEdgePillSignature) return;
  lastEdgePillSignature = nextSig;

  const renderRail = (railEl, items, formatLabel) => {
    if (!railEl) return;
    railEl.textContent = "";
    if (items.length === 0) {
      railEl.hidden = true;
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "branch-edge-pill";
      btn.dataset.branchRootId = String(item.rootId);
      btn.setAttribute("aria-label", `Pan to ${item.label} branch`);
      btn.textContent = formatLabel(item.label);
      frag.appendChild(btn);
    });
    railEl.appendChild(frag);
    railEl.hidden = false;
  };

  const branchText = (label) => (/\bbranch$/i.test(label) ? label : `${label} Branch`);
  renderRail(branchEdgeTopEl, offTop, (label) => `↑ ${branchText(label)}`);
  renderRail(branchEdgeBottomEl, offBottom, (label) => `↓ ${branchText(label)}`);
  renderRail(branchEdgeLeftEl, offLeft, (label) => `← ${branchText(label)}`);
  renderRail(branchEdgeRightEl, offRight, (label) => `${branchText(label)} →`);
}

function scheduleOffscreenBranchPillsUpdate() {
  if (edgePillsRaf) return;
  edgePillsRaf = requestAnimationFrame(() => {
    edgePillsRaf = null;
    updateOffscreenBranchPills(currentZoomTransform);
  });
}

function panToBranch(rootId) {
  const branch = renderedBranchBounds.find((b) => b.rootId === Number(rootId));
  if (!branch || !container) return;

  if (isIndentedNativeScrollMode()) {
    const tbBottom = treeToolbarEl ? treeToolbarEl.getBoundingClientRect().bottom : 0;
    const containerDocTop = container.getBoundingClientRect().top + window.scrollY;
    const targetDocY = containerDocTop + (currentZoomTransform ? currentZoomTransform.y : 0) + branch.minY;
    window.scrollTo({
      top: Math.max(0, Math.round(targetDocY - tbBottom - 10)),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    return;
  }

  const vw = container.clientWidth || window.innerWidth || 800;
  const topClear = getToolbarClearance();
  const curK = (currentZoomTransform && Number.isFinite(currentZoomTransform.k)) ? currentZoomTransform.k : 1;
  const targetK = Math.max(0.75, Math.min(1.15, curK));

  let targetTx;
  let targetTy;
  if (activeViewMode === "indented" && indentedResult) {
    const branchW = branch.maxX - branch.minX;
    const usableVw = Math.max(1, vw - 16);
    targetTx = branchW * targetK <= usableVw - 48
      ? (usableVw / 2 - ((branch.minX + branch.maxX) / 2) * targetK)
      : (24 - branch.minX * targetK);
    targetTy = topClear - branch.minY * targetK;
  } else {
    const centerX = Number.isFinite(branch.anchorX) ? branch.anchorX : (branch.minX + branch.maxX) / 2;
    targetTx = vw / 2 - centerX * targetK;
    targetTy = topClear + 8 - branch.minY * targetK;
  }

  const targetTransform = d3.zoomIdentity.translate(targetTx, targetTy).scale(targetK);
  const dur = prefersReducedMotion() ? 0 : 360;
  if (dur > 0) {
    svg.transition().duration(dur).call(zoom.transform, targetTransform);
  } else {
    svg.call(zoom.transform, targetTransform);
  }
}

if (branchEdgePillsEl) {
  branchEdgePillsEl.addEventListener("click", (event) => {
    const pill = event.target.closest(".branch-edge-pill");
    if (!pill) return;
    event.stopPropagation();
    const rid = Number(pill.dataset.branchRootId || 0);
    if (rid) panToBranch(rid);
  });
}

const mobileIndentedMq = window.matchMedia ? window.matchMedia("(max-width: 768px)") : null;
const toolbarPrimaryRowEl = document.querySelector(".tree-toolbar-row-primary");
const toolbarMetaEl = document.querySelector(".tree-toolbar-meta");
const treeViewSwitcherEl = document.querySelector(".tree-view-switcher:not(.tree-branch-switcher)");

function syncToolbarViewSwitcherPlacement() {
  if (!toolbarPrimaryRowEl || !toolbarMetaEl || !treeViewSwitcherEl) return;
  const isNarrowToolbar = Boolean(mobileIndentedMq ? mobileIndentedMq.matches : window.innerWidth <= 768);
  const targetParent = isNarrowToolbar ? toolbarMetaEl : toolbarPrimaryRowEl;
  if (treeViewSwitcherEl.parentElement !== targetParent) {
    targetParent.appendChild(treeViewSwitcherEl);
  }
}

syncToolbarViewSwitcherPlacement();

function isIndentedNativeScrollMode() {
  return activeViewMode === "indented" && Boolean(mobileIndentedMq ? mobileIndentedMq.matches : window.innerWidth <= 768);
}

let isZoomBound = false;
function syncSvgZoomBinding() {
  const shouldBindZoom = !isIndentedNativeScrollMode();
  if (shouldBindZoom && !isZoomBound) {
    svg.call(zoom);
    isZoomBound = true;
  } else if (!shouldBindZoom && isZoomBound) {
    svg.on(".zoom", null);
    svg.style("touch-action", null);
    isZoomBound = false;
  }
}

syncSvgZoomBinding();

svg.node().addEventListener("wheel", (event) => {
  if (activeViewMode !== "indented" || isIndentedNativeScrollMode() || event.ctrlKey || event.metaKey || !indentedResult) return;
  event.preventDefault();
  const { bounds } = indentedResult;
  const vh = container.clientHeight || window.innerHeight || 600;
  const k = currentZoomTransform.k || 1;
  const { minY, maxY } = getIndentedYBounds(bounds, k, vh);
  const speedMult = event.shiftKey ? 2.5 : 1.0;
  let nextY = currentZoomTransform.y - event.deltaY * speedMult;
  if (nextY < minY) nextY = minY;
  if (nextY > maxY) nextY = maxY;
  svg.call(zoom.transform, d3.zoomIdentity.translate(currentZoomTransform.x, nextY).scale(k));
}, { passive: false });

function getIndentedScrollMetrics() {
  if (!indentedScrollbarEl || activeViewMode !== "indented" || isIndentedNativeScrollMode() || !indentedResult) return null;
  const vh = container.clientHeight || window.innerHeight || 600;
  const k = currentZoomTransform.k || 1;
  const { minY, maxY, span } = getIndentedYBounds(indentedResult.bounds, k, vh);
  if (span <= 1) return null;
  const trackH = Math.max(1, indentedScrollbarEl.clientHeight - 6);
  const thumbH = Math.max(36, Math.min(trackH, Math.round((vh / (span + vh)) * trackH)));
  const maxThumbTop = Math.max(0, trackH - thumbH);
  return { vh, k, minY, maxY, span, trackH, thumbH, maxThumbTop };
}

function syncIndentedScrollbar() {
  if (!indentedScrollbarEl || !indentedThumbEl) return;
  const metrics = getIndentedScrollMetrics();
  if (!metrics) {
    indentedScrollbarEl.hidden = true;
    return;
  }
  indentedScrollbarEl.hidden = false;
  const { maxY, span, thumbH, maxThumbTop } = metrics;
  const progress = Math.max(0, Math.min(1, (maxY - currentZoomTransform.y) / span));
  const thumbTop = Math.round(progress * maxThumbTop);
  indentedThumbEl.style.height = `${thumbH}px`;
  indentedThumbEl.style.transform = `translateY(${thumbTop}px)`;
  indentedScrollbarEl.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
}

function scrollIndentedToProgress(progress) {
  const metrics = getIndentedScrollMetrics();
  if (!metrics) return;
  const clamped = Math.max(0, Math.min(1, progress));
  const nextY = metrics.maxY - clamped * metrics.span;
  svg.call(zoom.transform, d3.zoomIdentity.translate(currentZoomTransform.x, nextY).scale(metrics.k));
}

if (indentedScrollbarEl && indentedThumbEl) {
  let dragState = null;

  indentedThumbEl.addEventListener("pointerdown", (event) => {
    const metrics = getIndentedScrollMetrics();
    if (!metrics || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startProgress = Math.max(0, Math.min(1, (metrics.maxY - currentZoomTransform.y) / metrics.span));
    dragState = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startThumbTop: startProgress * metrics.maxThumbTop,
      maxThumbTop: metrics.maxThumbTop,
    };
    indentedThumbEl.classList.add("dragging");
    indentedThumbEl.setPointerCapture(event.pointerId);
  });

  indentedThumbEl.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    if (dragState.maxThumbTop <= 0) return;
    const nextThumbTop = Math.max(0, Math.min(dragState.maxThumbTop, dragState.startThumbTop + (event.clientY - dragState.startY)));
    scrollIndentedToProgress(nextThumbTop / dragState.maxThumbTop);
  });

  const endScrollbarDrag = (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    dragState = null;
    indentedThumbEl.classList.remove("dragging");
  };
  indentedThumbEl.addEventListener("pointerup", endScrollbarDrag);
  indentedThumbEl.addEventListener("pointercancel", endScrollbarDrag);

  indentedScrollbarEl.addEventListener("pointerdown", (event) => {
    if (event.target !== indentedScrollbarEl || event.button !== 0) return;
    const metrics = getIndentedScrollMetrics();
    if (!metrics || metrics.maxThumbTop <= 0) return;
    event.preventDefault();
    const rect = indentedScrollbarEl.getBoundingClientRect();
    const clickY = event.clientY - rect.top - 3 - metrics.thumbH / 2;
    scrollIndentedToProgress(clickY / metrics.maxThumbTop);
  });

  indentedScrollbarEl.addEventListener("wheel", (event) => {
    if (activeViewMode !== "indented" || !indentedResult) return;
    event.preventDefault();
    const { bounds } = indentedResult;
    const vh = container.clientHeight || window.innerHeight || 600;
    const k = currentZoomTransform.k || 1;
    const { minY, maxY } = getIndentedYBounds(bounds, k, vh);
    const speedMult = event.shiftKey ? 2.5 : 1.0;
    let nextY = currentZoomTransform.y - event.deltaY * speedMult;
    if (nextY < minY) nextY = minY;
    if (nextY > maxY) nextY = maxY;
    svg.call(zoom.transform, d3.zoomIdentity.translate(currentZoomTransform.x, nextY).scale(k));
  }, { passive: false });
}

const closeDrawer = initDrawerEvents(() => {
  selectedMemberId = null;
  nodesGroup.selectAll(".tree-node, .indented-card-g, .indented-partner-chip-g").classed("selected", false);
  syncHeaderMode((treeData.meta && treeData.meta.mode) || "public");
});

const slowLoadTimerId = setTimeout(() => {
  if (loadingTextEl && loadingOverlayEl && !loadingOverlayEl.hidden) {
    loadingTextEl.textContent = "Still loading family tree...";
  }
}, 4000);

try {
  const rawData = await loadFamilyData();
  treeData = {
    meta: rawData.meta || {
      mode: "public",
      focus_member_id: null,
      branch_roots: [],
      default_expand_through_generation: 2,
    },
    members: rawData.members || [],
    relationships: rawData.relationships || [],
    unions: rawData.unions || [],
    locations: rawData.locations || [],
    media: rawData.media || [],
    stories: rawData.stories || [],
    story_mentions: rawData.story_mentions || [],
  };
  syncHeaderMode((treeData.meta && treeData.meta.mode) || "public");
  if (errorOverlayEl) errorOverlayEl.hidden = true;
  initTree();
} catch (err) {
  console.error("Error loading tree data:", err);
  if (statsEl) statsEl.textContent = "Unable to connect to family data.";
  if (errorMessageEl) {
    errorMessageEl.textContent = (err && err.message) ? err.message : "Unable to load family data.";
  }
  if (errorOverlayEl) {
    errorOverlayEl.hidden = false;
  }
} finally {
  clearTimeout(slowLoadTimerId);
  if (loadingOverlayEl) loadingOverlayEl.hidden = true;
}

function showTreeSearchToast(message) {
  if (!searchToastEl) return;
  searchToastEl.textContent = message;
  searchToastEl.classList.add("show");
  if (searchToastTimer) clearTimeout(searchToastTimer);
  searchToastTimer = setTimeout(() => {
    searchToastEl.classList.remove("show");
    searchToastTimer = null;
  }, 3000);
}

function memoizeCollapsedPillSummary(hierarchyRoot) {
  if (!hierarchyRoot) return;
  hierarchyRoot.each(d => {
    if (d.data && d.data.isVirtual) return;
    const immediate = d.children || d._children || [];
    if (immediate.length === 0) {
      d.__pillSummary = null;
      return;
    }
    let partnerCount = 0;
    let childCount = 0;
    const childIds = [];

    immediate.forEach(c => {
      const isPartner = (c.data && c.data.type === 'partner_node') || c.type === 'partner_node';
      if (isPartner) {
        partnerCount++;
        const pKids = c.children || c._children || [];
        childCount += pKids.length;
        pKids.forEach(pk => {
          const pkId = (pk.data && (pk.data.memberId || (pk.data.data && pk.data.data.id))) || null;
          if (pkId) childIds.push(pkId);
        });
      } else {
        childCount++;
        const cId = (c.data && (c.data.memberId || (c.data.data && c.data.data.id))) || null;
        if (cId) childIds.push(cId);
      }
    });

    const gcSet = new Set();
    childIds.forEach(cid => {
      (childrenMap.get(cid) || []).forEach(gcid => gcSet.add(gcid));
    });
    const grandchildCount = gcSet.size;

    const pillLines = [];
    if (partnerCount > 0 && childCount > 0) {
      pillLines.push(`${partnerCount} ${partnerCount === 1 ? 'partner' : 'partners'}`);
      pillLines.push(`${childCount} ${childCount === 1 ? 'child' : 'children'}`);
    } else if (partnerCount > 0) {
      pillLines.push(`${partnerCount} ${partnerCount === 1 ? 'partner' : 'partners'}`);
    } else if (childCount > 0) {
      pillLines.push(`${childCount} ${childCount === 1 ? 'child' : 'children'}`);
    } else {
      pillLines.push(`${immediate.length} children`);
    }

    if (grandchildCount > 0) {
      pillLines.push(`${grandchildCount} ${grandchildCount === 1 ? 'grandchild' : 'grandchildren'}`);
    }

    d.__pillSummary = {
      partnerCount,
      childCount,
      grandchildCount,
      pillLines,
      key: pillLines.join("|"),
    };
  });
}

// Default collapsible state: keep branch roots & partners open through meta.default_expand_through_generation
function applyDefaultCollapse(d) {
  if (!d) return;
  if (d.data && d.data.type === "forest_root") {
    if (d.children) d.children.forEach(applyDefaultCollapse);
    return;
  }
  if (d.children && d.children.length > 0) {
    let collapseHere = false;
    if (d.data.type === "member") {
      const gen = Number(d.data.generation);
      if (Number.isFinite(gen) && gen >= expandThroughGen) {
        collapseHere = true;
      }
    } else if (d.data.type === "partner_node") {
      const pGen = Number(d.data.partnerOf ? d.data.partnerOf.generation : d.data.generation);
      if (Number.isFinite(pGen) && pGen >= expandThroughGen) {
        collapseHere = true;
      }
    }
    if (collapseHere) {
      d._children = d.children;
      d.children = null;
      d._children.forEach(applyDefaultCollapse);
    } else {
      d.children.forEach(applyDefaultCollapse);
    }
  }
}

function renderActiveBranches(activeRootIds, shouldCenter = true, animate = true) {
  const forestData = buildBranchHierarchy(activeRootIds);
  root = d3.hierarchy(forestData);
  root.x0 = 0;
  root.y0 = 0;
  memoizeCollapsedPillSummary(root);
  applyDefaultCollapse(root);
  update(root, shouldCenter ? () => centerOnRoot(animate) : null, !animate);
}

function initTree() {
  const { members, relationships, unions, meta } = treeData;
  const mode = (meta && meta.mode) || "public";
  expandThroughGen = Number((meta && meta.default_expand_through_generation) || 2);
  syncHeaderMode(mode);

  // Index Maps via shared graph helper
  const graphIndex = buildFamilyGraphIndex(members || [], relationships || []);
  memberMap = graphIndex.memberMap;
  parentsMap = graphIndex.parentsMap;
  childrenMap = graphIndex.childrenMap;
  unionsMap = new Map();
  unionChildren = new Map();

  (relationships || []).forEach(rel => {
    if (rel.union_id && rel.child_id) {
      if (!unionChildren.has(rel.union_id)) unionChildren.set(rel.union_id, []);
      unionChildren.get(rel.union_id).push(rel.child_id);
    }
  });

  childrenMap.forEach((cList, pid) => {
    childrenMap.set(pid, Array.from(new Set(cList)));
  });

  unionChildren.forEach((list, uid) => {
    unionChildren.set(uid, Array.from(new Set(list)));
  });

  (unions || []).forEach(u => {
    unionsMap.set(u.id, u);
  });

  statsEl.textContent = `${members.length} Members · ${unions.length} Unions · ${relationships.length} Connections`;

  // Resolve branch roots dynamically from meta.branch_roots (no hardcoded IDs)
  branchRoots = Array.isArray(meta && meta.branch_roots)
    ? meta.branch_roots.map(Number).filter(id => memberMap.has(id))
    : [];
  if (branchRoots.length === 0) {
    branchRoots = members
      .filter(m => (parentsMap.get(m.id) || []).length === 0)
      .sort((a, b) => (a.generation || 99) - (b.generation || 99) || a.id - b.id)
      .slice(0, 5)
      .map(m => m.id);
  }
  if (branchRoots.length === 0 && meta && meta.focus_member_id && memberMap.has(meta.focus_member_id)) {
    branchRoots = [meta.focus_member_id];
  }
  if (branchRoots.length === 0 && members.length > 0) {
    branchRoots = [members[0].id];
  }

  // Dynamically populate Branch Switcher segmented control from meta.branch_roots
  function formatBranchButtonLabel(rm, ov) {
    if (ov && ov.title) {
      const short = String(ov.title).replace(/\s+branch$/i, "").trim();
      if (short && short === short.toUpperCase()) {
        return short.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      }
      if (short) return short;
    }
    return formatMemberFullName(rm);
  }

  function syncBranchSwitcherUI() {
    if (!branchSwitcher) return;
    branchSwitcher.querySelectorAll("[data-branch]").forEach((btn) => {
      const isAct = btn.dataset.branch === String(activeBranchId);
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-pressed", isAct ? "true" : "false");
    });
  }

  if (branchSwitcher) {
    const allTitle = `All Branches (${branchRoots.length})`;
    const branchButtonsHtml =
      `<button type="button" class="tree-view-btn active" data-branch="all" aria-pressed="true" title="${escapeHtml(allTitle)}">All</button>` +
      branchRoots.map((rid) => {
        const rm = memberMap.get(rid);
        if (!rm) return "";
        const ov = getBranchBannerOverride(rid);
        const fullLabel = ov.title || formatMemberFullName(rm);
        const shortLabel = formatBranchButtonLabel(rm, ov);
        return `<button type="button" class="tree-view-btn" data-branch="${escapeHtml(rid)}" aria-pressed="false" title="${escapeHtml(fullLabel)}">${escapeHtml(shortLabel)}</button>`;
      }).join("");
    branchSwitcher.innerHTML =
      `<span class="tree-branch-label" aria-hidden="true">Branch</span>` +
      (branchButtonsHtml ? `<div class="tree-view-switcher tree-branch-switcher">${branchButtonsHtml}</div>` : "");
    syncBranchSwitcherUI();
  }

  // Configure D3 tree layout with fixed node separation
  treeLayout = d3.tree().nodeSize([NODE_SEP_X, NODE_SEP_Y]).separation((a, b) => a.parent === b.parent ? 1 : 1.15);

  if (branchRoots.length === 0) {
    console.error("No branch roots found in family data.");
    return;
  }

  function syncViewSwitcherUI() {
    const isCls = activeViewMode === "classic";
    if (btnViewIndented) {
      btnViewIndented.classList.toggle("active", !isCls);
      btnViewIndented.setAttribute("aria-pressed", !isCls ? "true" : "false");
    }
    if (btnViewClassic) {
      btnViewClassic.classList.toggle("active", isCls);
      btnViewClassic.setAttribute("aria-pressed", isCls ? "true" : "false");
    }
    if (treePageEl) {
      treePageEl.classList.toggle("view-classic", isCls);
      treePageEl.classList.toggle("highlights-collapsed", isHighlightsCollapsed);
    }
    if (btnHighlightsOpen) {
      btnHighlightsOpen.hidden = isCls || !isHighlightsCollapsed;
    }
  }
  syncViewSwitcherUI();

  const refreshIndentedAfterPanelChange = () => {
    if (activeViewMode === "indented" && root) {
      update(root, () => centerOnRoot(false), true);
    }
  };

  if (btnHighlightsClose) {
    btnHighlightsClose.addEventListener("click", () => {
      isHighlightsCollapsed = true;
      syncViewSwitcherUI();
      refreshIndentedAfterPanelChange();
    });
  }
  if (btnHighlightsOpen) {
    btnHighlightsOpen.addEventListener("click", () => {
      isHighlightsCollapsed = false;
      syncViewSwitcherUI();
      refreshIndentedAfterPanelChange();
    });
  }

  // --- Celebrations & Stats Panel (Right 1/3 Desktop Rail) ---
  function daysUntilAnnualDate(month, day, nowDate) {
    if (!month || !day) return 9999;
    const curYear = nowDate.getFullYear();
    const todayMid = new Date(curYear, nowDate.getMonth(), nowDate.getDate());
    const safeDay = (y) => {
      const maxD = new Date(y, month, 0).getDate();
      return Math.min(day, maxD);
    };
    let cand = new Date(curYear, month - 1, safeDay(curYear));
    if (cand < todayMid) {
      cand = new Date(curYear + 1, month - 1, safeDay(curYear + 1));
    }
    return Math.round((cand - todayMid) / 86400000);
  }

  function computeHighlightsData() {
    const now = new Date();
    const curMonth = now.getMonth() + 1;
    const curDay = now.getDate();
    const curYear = now.getFullYear();

    // 1. Upcoming Birthdays (Next 30 Days, fallback to next 5 upcoming)
    const bdayAll = [];
    members.forEach((m) => {
      const parsed = parsePartialDate(m.birth_date);
      if (!parsed || !parsed.month || !parsed.day) return;
      const daysAway = daysUntilAnnualDate(parsed.month, parsed.day, now);
      const living = isMemberLiving(m.is_living);
      let turningAge = null;
      if (living && parsed.year && parsed.year <= curYear) {
        const targetYear = (parsed.month < curMonth || (parsed.month === curMonth && parsed.day < curDay))
          ? curYear + 1
          : curYear;
        turningAge = targetYear - parsed.year;
      }
      bdayAll.push({
        member: m,
        month: parsed.month,
        day: parsed.day,
        daysAway,
        living,
        turningAge,
      });
    });
    const livingBdays = bdayAll.filter((b) => b.living);
    const bdayPool = livingBdays.length > 0 ? livingBdays : bdayAll;
    bdayPool.sort((a, b) => a.daysAway - b.daysAway || formatMemberDisplayName(a.member).localeCompare(formatMemberDisplayName(b.member)));
    const next30 = bdayPool.filter((b) => b.daysAway <= 30).slice(0, 5);
    const upcomingBirthdays = next30.length > 0 ? next30 : bdayPool.slice(0, 5);
    const birthdaysShowingNextFallback = next30.length === 0 && upcomingBirthdays.length > 0;

    // 2. Upcoming Anniversaries (sorted by soonest upcoming date)
    const anniversariesWithDay = [];
    const anniversariesYearOnly = [];
    (unions || []).forEach((u) => {
      if (u.end_date || u.end_reason) return;
      const s = parsePartialDate(u.start_date);
      if (!s || !s.year || s.year >= curYear) return;
      const p1 = memberMap.get(Number(u.partner1_id));
      const p2 = memberMap.get(Number(u.partner2_id));
      if (!p1 && !p2) return;
      const pairName = p1 && p2
        ? `${formatMemberDisplayName(p1)} & ${formatMemberDisplayName(p2)}`
        : formatMemberDisplayName(p1 || p2);
      const memberId = (p1 && p1.id) || (p2 && p2.id);

      if (s.month && s.day) {
        const daysAway = daysUntilAnnualDate(s.month, s.day, now);
        const targetYear = (s.month < curMonth || (s.month === curMonth && s.day < curDay))
          ? curYear + 1
          : curYear;
        anniversariesWithDay.push({
          memberId,
          pairName,
          years: targetYear - s.year,
          startYear: s.year,
          month: s.month,
          day: s.day,
          daysAway,
        });
      } else {
        anniversariesYearOnly.push({
          memberId,
          pairName,
          years: curYear - s.year,
          startYear: s.year,
          month: null,
          day: null,
          daysAway: 9999,
        });
      }
    });
    anniversariesWithDay.sort((a, b) => a.daysAway - b.daysAway || b.years - a.years || a.pairName.localeCompare(b.pairName));
    anniversariesYearOnly.sort((a, b) => b.years - a.years || a.pairName.localeCompare(b.pairName));
    const upcomingAnniversaries = (anniversariesWithDay.length > 0 ? anniversariesWithDay : anniversariesYearOnly).slice(0, 5);

    // 3. Generations Mini-Chart
    const genBuckets = new Map();
    members.forEach((m) => {
      const rawG = Number(m.generation);
      const g = (Number.isFinite(rawG) && rawG >= 1) ? Math.min(7, rawG) : 1;
      genBuckets.set(g, (genBuckets.get(g) || 0) + 1);
    });
    const generationsChart = Array.from(genBuckets.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([genNum, count]) => ({
        genNum,
        label: genNum >= 7 ? "Gen 7+" : `Gen ${genNum}`,
        count,
        color: getMemberGenPalette({ generation: genNum }).color,
      }));

    return {
      upcomingBirthdays,
      birthdaysShowingNextFallback,
      upcomingAnniversaries,
      generationsChart,
    };
  }

  function toggleGenerationFilter(targetGen) {
    if (!root) return;
    const clamped = Math.max(1, Number(targetGen) || 1);
    activeGenDepthFilter = activeGenDepthFilter === clamped ? null : clamped;
    if (activeGenDepthFilter !== null && activeViewMode !== "indented") {
      activeViewMode = "indented";
      syncViewSwitcherUI();
    }
    update(root, () => centerOnRoot(true), true);
    renderHighlightsPanel();
  }

  function renderHighlightsPanel() {
    if (!highlightsBodyEl || !highlightsData) return;

    // 1. Upcoming Birthdays
    const bdays = highlightsData.upcomingBirthdays;
    const bdayTitle = highlightsData.birthdaysShowingNextFallback
      ? "Upcoming Birthdays"
      : "Upcoming Birthdays";
    const bdayHtml = bdays.length === 0
      ? `<div class="hl-empty">No upcoming birthdays available.</div>`
      : `<div class="hl-list">${bdays.map((b) => {
        const name = formatMemberDisplayName(b.member);
        const exactDate = `${MONTH_SHORT[b.month - 1]} ${b.day}`;
        const pillText = b.daysAway === 0
          ? "Today"
          : (b.daysAway === 1 ? "Tomorrow" : (b.daysAway <= 7 ? `In ${b.daysAway} days` : exactDate));
        const pillCls = b.daysAway === 0 ? "hl-pill hl-pill-today" : "hl-pill";
        const sub = [
          exactDate,
          formatGenerationLabel(b.member.generation, b.member.gender, true),
          b.turningAge && b.turningAge > 0 ? `Turns ${b.turningAge}` : "",
        ].filter(Boolean).join(" · ");
        return `
            <button type="button" class="hl-item-btn" data-hl-focus-id="${escapeHtml(b.member.id)}">
              <div class="hl-item-main">
                <span class="hl-item-title">${escapeHtml(name)}</span>
                ${sub ? `<span class="hl-item-meta">${escapeHtml(sub)}</span>` : ""}
              </div>
              <span class="${pillCls}">${escapeHtml(pillText)}</span>
            </button>
          `;
      }).join("")}</div>`;

    // 2. Upcoming Anniversaries
    const annivs = highlightsData.upcomingAnniversaries;
    const annivHtml = annivs.length === 0
      ? `<div class="hl-empty">No marriage start dates recorded yet.</div>`
      : `<div class="hl-list">${annivs.map((a) => {
        const exactDate = (a.month && a.day) ? `${MONTH_SHORT[a.month - 1]} ${a.day}` : String(a.startYear);
        const pill = a.daysAway === 0
          ? "Today"
          : (a.daysAway === 1
            ? "Tomorrow"
            : (a.daysAway <= 7 ? `In ${a.daysAway} days` : exactDate));
        const meta = [
          (a.month && a.day) ? exactDate : "",
          `${a.years} years`,
          `Married ${a.startYear}`,
        ].filter(Boolean).join(" · ");
        return `
            <button type="button" class="hl-item-btn" data-hl-focus-id="${escapeHtml(a.memberId)}">
              <div class="hl-item-main">
                <span class="hl-item-title">${escapeHtml(a.pairName)}</span>
                <span class="hl-item-meta">${escapeHtml(meta)}</span>
              </div>
              <span class="${a.daysAway === 0 ? "hl-pill hl-pill-today" : "hl-pill"}">${escapeHtml(pill)}</span>
            </button>
          `;
      }).join("")}</div>`;

    // 3. Generations Mini-Chart
    const gens = highlightsData.generationsChart;
    const maxGenCount = gens.reduce((mx, g) => Math.max(mx, g.count), 1);
    const gensHtml = gens.length === 0
      ? `<div class="hl-empty">No generation data available.</div>`
      : `<div class="hl-chart-list">${gens.map((g) => {
        const pct = Math.max(6, Math.round((g.count / maxGenCount) * 100));
        const isActiveDepth = activeGenDepthFilter === g.genNum;
        return `
            <button type="button" class="hl-gen-bar-row ${isActiveDepth ? "active" : ""}" data-hl-gen="${escapeHtml(g.genNum)}" aria-pressed="${isActiveDepth ? "true" : "false"}" title="Show only ${escapeHtml(g.label)}">
              <span class="hl-gen-label">${escapeHtml(g.label)}</span>
              <span class="hl-gen-bar-track">
                <span class="hl-gen-bar-fill" style="width:${pct}%; background-color:${escapeHtml(g.color)};"></span>
              </span>
              <span class="hl-gen-count">${escapeHtml(g.count)}</span>
            </button>
          `;
      }).join("")}</div>`;

    highlightsBodyEl.innerHTML = `
      <section class="hl-card">
        <div class="hl-card-header">
          <h3 class="hl-card-title">${escapeHtml(bdayTitle)}</h3>
        </div>
        ${bdayHtml}
      </section>
      <section class="hl-card">
        <div class="hl-card-header">
          <h3 class="hl-card-title">Upcoming Anniversaries</h3>
        </div>
        ${annivHtml}
      </section>
      <section class="hl-card">
        <div class="hl-card-header">
          <h3 class="hl-card-title">Generations</h3>
          ${activeGenDepthFilter !== null
        ? `<button type="button" class="hl-mini-btn" id="btn-clear-gen-filter">Clear filter</button>`
        : ``}
        </div>
        ${gensHtml}
      </section>
    `;

    highlightsBodyEl.querySelectorAll("[data-hl-focus-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mid = parseInt(btn.dataset.hlFocusId, 10);
        if (mid) focusMemberInTree(mid);
      });
    });
    highlightsBodyEl.querySelectorAll("[data-hl-gen]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gNum = parseInt(btn.dataset.hlGen, 10);
        if (gNum) toggleGenerationFilter(gNum);
      });
    });
    const clearGenBtn = document.getElementById("btn-clear-gen-filter");
    if (clearGenBtn) {
      clearGenBtn.addEventListener("click", () => {
        if (activeGenDepthFilter !== null) {
          activeGenDepthFilter = null;
          update(root, () => centerOnRoot(true), true);
          renderHighlightsPanel();
        }
      });
    }
  }

  onClearGenFilter = renderHighlightsPanel;
  highlightsData = computeHighlightsData();
  renderHighlightsPanel();

  const params = new URLSearchParams(window.location.search);
  const focusParam = params.get("focus") || params.get("id");
  const focusId = focusParam ? parseInt(focusParam, 10) : null;
  const persistedDrawerId = getPersistedDrawerMemberId();
  const persistedNum = persistedDrawerId !== null ? Number(persistedDrawerId) : NaN;
  const hasValidPersisted = Number.isFinite(persistedNum) && memberMap.has(persistedNum);
  if (persistedDrawerId !== null && !hasValidPersisted) {
    clearPersistedDrawerState();
  }
  const initialFocusId = hasValidPersisted
    ? persistedNum
    : (focusId && memberMap.has(focusId) ? focusId : null);
  const hasValidFocus = Boolean(initialFocusId);

  // Initial render starting at branchRoots (Gen 1) expanded through Gen 2
  renderActiveBranches(branchRoots, !hasValidFocus, false);

  if (hasValidFocus) {
    focusMemberInTree(initialFocusId, { openDrawer: hasValidPersisted });
  }

  // --- Toolbar Listeners ---
  const setActiveViewMode = (nextMode) => {
    if (nextMode !== "indented" && nextMode !== "classic") return;
    if (activeViewMode === nextMode) return;
    activeViewMode = nextMode;
    syncViewSwitcherUI();
    syncSvgZoomBinding();
    if (nextMode === "classic" && window.scrollY > 0) {
      window.scrollTo(0, 0);
    }
    if (root) {
      update(root, () => centerOnRoot(true), true);
    }
  };
  if (btnViewIndented) {
    btnViewIndented.addEventListener("click", () => setActiveViewMode("indented"));
  }
  if (btnViewClassic) {
    btnViewClassic.addEventListener("click", () => setActiveViewMode("classic"));
  }
  // 1. Shared NFD-normalized member search picker
  if (memberSearchInput && typeof attachNfdMemberPicker === "function") {
    attachNfdMemberPicker({
      inputEl: memberSearchInput,
      clearBtnEl: memberSearchClear,
      members,
      maxResults: 25,
      onSelect: (member) => {
        if (member && member.id) {
          focusMemberInTree(member.id);
        }
      },
      onNoMatch: (query) => {
        showTreeSearchToast(`No matching member for "${query}"`);
      },
    });
  }

  // 2. Branch Switcher Segmented Control
  if (branchSwitcher) {
    branchSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-branch]");
      if (!btn) return;
      const val = btn.dataset.branch;
      if (val === String(activeBranchId)) return;
      activeGenDepthFilter = null;
      renderHighlightsPanel();
      if (val === "all") {
        activeBranchId = "all";
        syncBranchSwitcherUI();
        renderActiveBranches(branchRoots, true, true);
      } else {
        const rid = parseInt(val, 10);
        if (memberMap.has(rid)) {
          activeBranchId = String(rid);
          syncBranchSwitcherUI();
          renderActiveBranches([rid], true, true);
        }
      }
    });
  }

  // 3. Expand All
  if (btnExpandAll) {
    btnExpandAll.addEventListener("click", () => {
      if (!root) return;
      if (activeGenDepthFilter !== null) {
        activeGenDepthFilter = null;
        renderHighlightsPanel();
      }
      function expandAll(d) {
        if (d._children) {
          d.children = d._children;
          d._children = null;
        }
        if (d.children) d.children.forEach(expandAll);
      }
      expandAll(root);
      update(root, () => centerOnRoot(true));
    });
  }

  // 4. Collapse All Branches down to Gen 1 Founders
  if (btnCollapseAll) {
    btnCollapseAll.addEventListener("click", () => {
      if (!root) return;
      if (activeGenDepthFilter !== null) {
        activeGenDepthFilter = null;
        renderHighlightsPanel();
      }
      function collapseAllDescendants(d) {
        if (d.depth >= 1 && d.children && d.children.length > 0) {
          d._children = d.children;
          d.children = null;
          d._children.forEach(collapseAllDescendants);
        } else if (d.children) {
          d.children.forEach(collapseAllDescendants);
        }
      }
      collapseAllDescendants(root);
      update(root, () => centerOnRoot(true));
    });
  }

  // 5. Expand 1 Generation / Collapse 1 Gen
  function getMaxTreeGeneration(hRoot) {
    let maxGen = 1;
    const walkAll = (d) => {
      if (!d) return;
      if (d.data && d.data.type === "member") {
        const g = Number(d.data.generation);
        if (Number.isFinite(g) && g > maxGen) maxGen = g;
      }
      (d.children || []).forEach(walkAll);
      (d._children || []).forEach(walkAll);
    };
    walkAll(hRoot);
    return maxGen;
  }

  function getCurrentMaxVisibleGeneration(hRoot) {
    let maxGen = 1;
    const walkVisible = (d) => {
      if (!d) return;
      if (d.data && d.data.type === "member") {
        const g = Number(d.data.generation);
        if (Number.isFinite(g) && g > maxGen) maxGen = g;
      }
      (d.children || []).forEach(walkVisible);
    };
    walkVisible(hRoot);
    return maxGen;
  }

  function setTreeVisibleGeneration(targetGen) {
    if (!root) return;
    const ceiling = getMaxTreeGeneration(root);
    const clamped = Math.max(1, Math.min(ceiling, Number(targetGen) || 1));
    expandThroughGen = clamped;
    if (activeGenDepthFilter !== null) {
      activeGenDepthFilter = null;
      renderHighlightsPanel();
    }
    const expandAllNodes = (d) => {
      if (!d) return;
      if (d._children) {
        d.children = d._children;
        d._children = null;
      }
      if (d.children) d.children.forEach(expandAllNodes);
    };
    expandAllNodes(root);
    applyDefaultCollapse(root);
    update(root, () => centerOnRoot(true));
  }

  if (btnExpandGen) {
    btnExpandGen.addEventListener("click", () => {
      if (!root) return;
      const baseGen = activeGenDepthFilter !== null
        ? activeGenDepthFilter
        : getCurrentMaxVisibleGeneration(root);
      setTreeVisibleGeneration(baseGen + 1);
    });
  }

  if (btnCollapseGen) {
    btnCollapseGen.addEventListener("click", () => {
      if (!root) return;
      const baseGen = activeGenDepthFilter !== null
        ? activeGenDepthFilter
        : getCurrentMaxVisibleGeneration(root);
      setTreeVisibleGeneration(Math.max(1, baseGen - 1));
    });
  }

  // 6. Reset View
  if (btnResetView) {
    btnResetView.addEventListener("click", () => {
      if (activeGenDepthFilter !== null) {
        activeGenDepthFilter = null;
        renderHighlightsPanel();
        update(root, () => centerOnRoot(true), true);
        return;
      }
      centerOnRoot(true);
    });
  }
}

// --- HIERARCHICAL TREE BUILDER (PATRIARCH + PARTNERS + DIRECT DESCENDANTS) ---
// Format parent label cleanly for cards (e.g. "Father: Jose Agustin Brito", "Mother: Maria Fernandez")
function formatParentLabel(role, memberOrName) {
  if (!memberOrName) return null;
  let fn = '';
  let ln = '';
  if (typeof memberOrName === 'string') {
    const parts = memberOrName.trim().split(/\s+/);
    fn = parts[0] || '';
    ln = parts.slice(1).join(' ') || '';
  } else {
    fn = [memberOrName.first_name, memberOrName.second_name].filter(Boolean).join(' ').trim();
    ln = (memberOrName.last_name || '').trim();
  }

  // Handle compound surnames like "de la Cruz", "del Alba", etc.
  let lnFirst = '';
  const compoundMatch = ln.match(/^(de\s+la\s+\S+|de\s+los\s+\S+|de\s+las\s+\S+|del\s+\S+|de\s+\S+)/i);
  if (compoundMatch) {
    lnFirst = compoundMatch[1];
  } else {
    lnFirst = ln ? ln.split(/\s+/)[0] : '';
  }

  // 1. Try full first name + primary surname
  let candidate = `${role}: ${fn} ${lnFirst}`.trim();
  if (candidate.length <= 26) return candidate;

  // 2. Try first word of first name + primary surname
  const fnFirst = fn ? fn.split(/\s+/)[0] : '';
  candidate = `${role}: ${fnFirst} ${lnFirst}`.trim();
  if (candidate.length <= 26) return candidate;

  // 3. Graceful ellipsis
  return candidate.slice(0, 25) + '…';
}

// Extract recorded biological father and mother for a child by cross-referencing members and parent_child
function getMemberParents(childId) {
  const m = memberMap.get(childId);
  let father = null;
  let mother = null;

  // 1. Cross-reference parent_child (parentsMap) with member records
  const pids = parentsMap.get(childId) || [];
  const unassignedParents = [];
  pids.forEach(pid => {
    const p = memberMap.get(pid);
    if (!p) return;
    if (p.gender === 'M' && !father) {
      father = p;
    } else if (p.gender === 'F' && !mother) {
      mother = p;
    } else {
      unassignedParents.push(p);
    }
  });

  // Fallback for missing gender if 2 parents are recorded in parent_child
  if (pids.length === 2 && (!father || !mother)) {
    const p1 = memberMap.get(pids[0]);
    const p2 = memberMap.get(pids[1]);
    if (p1 && p2) {
      if (p1.gender === 'M' && !mother) {
        mother = p2;
        const idx = unassignedParents.indexOf(p2);
        if (idx >= 0) unassignedParents.splice(idx, 1);
      } else if (p1.gender === 'F' && !father) {
        father = p2;
        const idx = unassignedParents.indexOf(p2);
        if (idx >= 0) unassignedParents.splice(idx, 1);
      } else if (p2.gender === 'M' && !mother) {
        mother = p1;
        const idx = unassignedParents.indexOf(p1);
        if (idx >= 0) unassignedParents.splice(idx, 1);
      } else if (p2.gender === 'F' && !father) {
        father = p1;
        const idx = unassignedParents.indexOf(p1);
        if (idx >= 0) unassignedParents.splice(idx, 1);
      }
    }
  }

  // 2. Cross-reference direct database join fields (skip IDs already known to have unset/Other gender)
  const unassignedIds = new Set(unassignedParents.map(p => Number(p.id)));
  if (!father && m && (m.father_first_name || m.father_name)) {
    const fid = m.father_id !== null && m.father_id !== undefined ? Number(m.father_id) : null;
    if (fid === null || !unassignedIds.has(fid)) {
      const rawFather = String(m.father_name || "").trim();
      const fatherParts = rawFather ? rawFather.split(/\s+/) : [];
      father = {
        first_name: m.father_first_name || fatherParts[0] || "",
        last_name: m.father_last_name || fatherParts.slice(1).join(" ")
      };
    }
  }
  if (!mother && m && (m.mother_first_name || m.mother_name)) {
    const mid = m.mother_id !== null && m.mother_id !== undefined ? Number(m.mother_id) : null;
    if (mid === null || !unassignedIds.has(mid)) {
      const rawMother = String(m.mother_name || "").trim();
      const motherParts = rawMother ? rawMother.split(/\s+/) : [];
      mother = {
        first_name: m.mother_first_name || motherParts[0] || "",
        last_name: m.mother_last_name || motherParts.slice(1).join(" ")
      };
    }
  }

  return {
    father: father ? formatParentLabel('Father', father) : null,
    mother: mother ? formatParentLabel('Mother', mother) : null,
    others: unassignedParents.map(p => formatParentLabel('Parent', p)).filter(Boolean),
    fatherObj: father,
    motherObj: mother
  };
}

function getDateSortKey(dateStr, fallbackYear = null) {
  const parsed = parsePartialDate(dateStr);
  if (parsed && parsed.year !== null) {
    return parsed.year * 10000 + (parsed.month || 0) * 100 + (parsed.day || 0);
  }
  const yr = Number(fallbackYear);
  return Number.isFinite(yr) && yr > 0 ? yr * 10000 : null;
}

function sortMemberUnions(unions, memberId) {
  return [...(unions || [])].sort((a, b) => {
    const ka = getDateSortKey(a && a.start_date);
    const kb = getDateSortKey(b && b.start_date);
    if (ka !== null && kb !== null && ka !== kb) return ka - kb;
    if (ka !== null && kb === null) return -1;
    if (ka === null && kb !== null) return 1;
    const getPartnerLabel = (u) => {
      if (!u) return "";
      const otherId = Number(u.partner1_id) === Number(memberId) ? Number(u.partner2_id) : Number(u.partner1_id);
      const partner = otherId ? memberMap.get(otherId) : null;
      if (partner) return formatMemberFullName(partner);
      return (Number(u.partner1_id) === Number(memberId) ? u.partner2_name : u.partner1_name) || "";
    };
    const cmp = getPartnerLabel(a).localeCompare(getPartnerLabel(b), undefined, { sensitivity: "base" });
    if (cmp !== 0) return cmp;
    return (Number(a && a.id) || 0) - (Number(b && b.id) || 0);
  });
}

function sortChildIdsChronologically(childIds) {
  return [...(childIds || [])].sort((aId, bId) => {
    const ma = memberMap.get(aId);
    const mb = memberMap.get(bId);
    const ka = ma ? getDateSortKey(ma.birth_date, ma.birth_year) : null;
    const kb = mb ? getDateSortKey(mb.birth_date, mb.birth_year) : null;
    if (ka !== null && kb !== null && ka !== kb) return ka - kb;
    if (ka !== null && kb === null) return -1;
    if (ka === null && kb !== null) return 1;
    const na = ma ? formatMemberFullName(ma) : "";
    const nb = mb ? formatMemberFullName(mb) : "";
    const cmp = na.localeCompare(nb, undefined, { sensitivity: "base" });
    if (cmp !== 0) return cmp;
    return (Number(aId) || 0) - (Number(bId) || 0);
  });
}

// Multi-branch Forest Builder: Starts from meta.branch_roots, prevents cycles, and deduplicates within each branch so shared subtrees render in full per branch
function buildBranchHierarchy(activeBranchIds) {
  function buildMemberNode(mid, branchKey, parentContextKey, ancestorPath, claimedMembers, claimedUnions) {
    const m = memberMap.get(mid);
    if (!m || ancestorPath.has(mid)) return null;

    const nodeId = `${branchKey}__${parentContextKey}__m_${m.id}`;
    const fullName = formatMemberFullName(m) || `Member #${m.id}`;
    const parentsInfo = getMemberParents(mid);

    // If this member's full descendant tree is already mounted elsewhere in active branches, render a clean bridge leaf
    if (claimedMembers.has(mid)) {
      return {
        id: nodeId,
        memberId: m.id,
        branchKey,
        type: "member",
        isBridge: true,
        bridgeNote: "Shown in primary branch",
        data: m,
        name: fullName,
        generation: m.generation,
        birth_date: m.birth_date,
        birth_year: m.birth_year,
        parentsInfo,
        children: []
      };
    }

    claimedMembers.add(mid);
    const nextPath = new Set(ancestorPath);
    nextPath.add(mid);

    // Find all unions where m is partner1 or partner2, ordered chronologically (or alphabetically when undated)
    const mUnions = sortMemberUnions(
      (treeData.unions || []).filter(u => u.partner1_id === mid || u.partner2_id === mid),
      mid
    );

    const partnerNodes = [];
    const processedKids = new Set();

    mUnions.forEach(u => {
      const p2Id = u.partner1_id === mid ? u.partner2_id : u.partner1_id;
      const partner = p2Id ? memberMap.get(p2Id) : null;
      const unionNodeId = `${branchKey}__${parentContextKey}__m_${m.id}__u_${u.id}`;
      const unionMeta = getUnionDisplayMeta(u, mUnions);

      const uKids = sortChildIdsChronologically(
        Array.from(new Set(unionChildren.get(u.id) || [])).filter(cid => !nextPath.has(cid))
      );
      uKids.forEach(cid => processedKids.add(cid));

      const unionAlreadyClaimed = claimedUnions.has(u.id);
      let chNodes = [];
      if (!unionAlreadyClaimed) {
        claimedUnions.add(u.id);
        chNodes = uKids
          .map(cid => buildMemberNode(cid, branchKey, `u_${u.id}`, nextPath, claimedMembers, claimedUnions))
          .filter(Boolean);
      }

      const rawOtherName = (u.partner1_id === mid ? u.partner2_name : u.partner1_name) || "";
      const partnerName = partner
        ? formatMemberFullName(partner)
        : (rawOtherName || "Unspecified Partner");

      partnerNodes.push({
        id: unionNodeId,
        memberId: partner ? partner.id : null,
        branchKey,
        type: "partner_node",
        isBridge: unionAlreadyClaimed,
        bridgeNote: unionAlreadyClaimed ? "Shown in other branch" : null,
        data: partner || { id: null, first_name: partnerName, last_name: "", unions: [], locations: [], media: [], stories: [] },
        partner: partner,
        union: u,
        unionMeta: unionMeta,
        partnerOf: m,
        name: partnerName,
        generation: partner ? partner.generation : m.generation,
        birth_date: partner ? partner.birth_date : null,
        birth_year: partner ? partner.birth_year : null,
        parentsInfo: partner ? getMemberParents(partner.id) : { father: null, mother: null },
        children: chNodes
      });
    });

    // Direct children without a union link
    const rawKids = Array.from(new Set(childrenMap.get(mid) || [])).filter(cid => !nextPath.has(cid));
    const remainingKids = sortChildIdsChronologically(rawKids.filter(cid => !processedKids.has(cid)));
    const directKids = remainingKids
      .map(cid => buildMemberNode(cid, branchKey, `d_${m.id}`, nextPath, claimedMembers, claimedUnions))
      .filter(Boolean);

    return {
      id: nodeId,
      memberId: m.id,
      branchKey,
      type: "member",
      isBridge: false,
      data: m,
      name: fullName,
      generation: m.generation,
      birth_date: m.birth_date,
      birth_year: m.birth_year,
      parentsInfo,
      children: [...partnerNodes, ...directKids]
    };
  }

  const topNodes = (activeBranchIds || [])
    .map(rid => {
      const branchClaimedMembers = new Set();
      const branchClaimedUnions = new Set();
      const node = buildMemberNode(rid, `b_${rid}`, "root", new Set(), branchClaimedMembers, branchClaimedUnions);
      if (node) node.isBranchRoot = true;
      return node;
    })
    .filter(Boolean);

  return {
    id: "forest_root",
    memberId: null,
    type: "forest_root",
    isVirtual: true,
    name: "Family Branches",
    children: topNodes
  };
}

// Helper to distinguish partner union links from parent-child descent links
function isPartnerLink(d) {
  if (d.isDescent || d.isUnion) return false;
  return !!(d.target && d.target.data && d.target.data.type === 'partner_node');
}

function getLinkClass(d) {
  if (d.isDescent) return "tree-link tree-link-child";
  if (d.isUnion || isPartnerLink(d)) return "tree-link tree-link-partner";
  return "tree-link tree-link-child";
}

// Unified orthogonal stepped path with smooth rounded corners (identical baseline geometry across all tree links)
function getOrthogonalPath(sx, sy, tx, ty, customMidY = null) {
  const midY = customMidY !== null ? customMidY : (sy + ty) / 2;
  const dx = tx - sx;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(ty - sy);
  const r = Math.min(8, absDx / 2, Math.abs(midY - sy) / 2, Math.abs(ty - midY) / 2);

  if (absDx < 2 || r < 1) {
    return `M ${sx} ${sy} L ${tx} ${ty}`;
  }

  if (dx > 0) {
    return `M ${sx} ${sy} L ${sx} ${midY - r} Q ${sx} ${midY} ${sx + r} ${midY} L ${tx - r} ${midY} Q ${tx} ${midY} ${tx} ${midY + r} L ${tx} ${ty}`;
  } else {
    return `M ${sx} ${sy} L ${sx} ${midY - r} Q ${sx} ${midY} ${sx - r} ${midY} L ${tx + r} ${midY} Q ${tx} ${midY} ${tx} ${midY + r} L ${tx} ${ty}`;
  }
}

function linkPath(d) {
  // Horizontal marriage / union link bridging partners side-by-side on same Y level
  if (d.isUnion) {
    const sx = d.source.x + CARD_WIDTH / 2;
    const sy = d.source.y;
    const tx = d.target.x - CARD_WIDTH / 2;
    const ty = d.target.y;
    return `M ${sx} ${sy} L ${tx} ${ty}`;
  }

  const sx = d.source.x;
  const sy = d.source.y + CARD_HEIGHT / 2;
  const tx = d.target.x;
  const ty = d.target.y - CARD_HEIGHT / 2;
  return getOrthogonalPath(sx, sy, tx, ty);
}

function activateTreeNode(d) {
  const mid = d && d.data && d.data.memberId;
  if (!mid) return;
  if (d.data.isBridge) {
    focusMemberInTree(mid);
  } else {
    selectMember(mid);
  }
}

function getNodeAriaLabel(d) {
  if (!d || !d.data || !d.data.memberId) return "";
  if (d.data.isBridge) {
    return `${d.data.name || "Member"}, ${d.data.bridgeNote || "Shown in primary branch"}. Press Enter to navigate to primary branch.`;
  }
  if (d.data.type === "partner_node") {
    return `${d.data.name || "Partner"}, partner details`;
  }
  const genText = formatGenerationLabel(d.data.generation, d.data.data && d.data.data.gender, false);
  return `${d.data.name || "Member"}, ${genText}`;
}

function getMemberGenPalette(nodeData) {
  const gen = nodeData && nodeData.generation;
  const label = formatGenerationLabel(gen, nodeData && nodeData.data && nodeData.data.gender, false);
  switch (Number(gen)) {
    case 1: return { color: "#1e3a8a", label, bg: "#dbeafe" };
    case 2: return { color: "#2563eb", label, bg: "#eff6ff" };
    case 3: return { color: "#059669", label, bg: "#ecfdf5" };
    case 4: return { color: "#7c3aed", label, bg: "#f5f3ff" };
    case 5: return { color: "#e11d48", label, bg: "#fff1f2" };
    case 6: return { color: "#0891b2", label, bg: "#ecfeff" };
    default: return { color: "#64748b", label, bg: "#f1f5f9" };
  }
}

function leftStripePath(stripeW, h, r = 8) {
  const w = Math.max(0, stripeW);
  const rad = Math.max(0, Math.min(r, h / 2));
  if (rad <= 0) return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;
  if (w >= rad) {
    return `M ${w} 0 L ${rad} 0 A ${rad} ${rad} 0 0 0 0 ${rad} L 0 ${h - rad} A ${rad} ${rad} 0 0 0 ${rad} ${h} L ${w} ${h} Z`;
  }
  const dx = rad - w;
  const dy = Math.sqrt(Math.max(0, rad * rad - dx * dx));
  const yTop = (rad - dy).toFixed(2);
  const yBottom = (h - rad + dy).toFixed(2);
  return `M ${w} ${yTop} A ${rad} ${rad} 0 0 0 0 ${rad} L 0 ${h - rad} A ${rad} ${rad} 0 0 0 ${w} ${yBottom} Z`;
}

function estimateChipTextPx(text, fontPx) {
  const s = String(text || "");
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ("ijlftI.,:;·|!()[] ".includes(ch)) units += 0.38;
    else if ("MWQGOD@#%&".includes(ch)) units += 0.82;
    else if (ch >= "A" && ch <= "Z") units += 0.68;
    else if ("mw".includes(ch)) units += 0.76;
    else units += 0.56;
  }
  return units * (fontPx || 8);
}

function wrapTextToWidths(fullText, lineWidths, fontPx, maxLines = 2) {
  if (!fullText || !String(fullText).trim()) return ["Unknown"];
  const measure = (s) => estimateChipTextPx(s, fontPx) * 1.07;
  const widthForLine = (idx) => lineWidths[Math.min(idx, lineWidths.length - 1)] || 120;
  const fitSlice = (str, maxW, withEllipsis = false) => {
    const suffix = withEllipsis ? "…" : "";
    if (measure(str + suffix) <= maxW) return str + suffix;
    let lo = 1;
    let hi = str.length;
    let best = "";
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const cand = str.slice(0, mid) + suffix;
      if (measure(cand) <= maxW) {
        best = cand;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best || (withEllipsis ? "…" : str.slice(0, 1));
  };

  const rawWords = String(fullText).trim().split(/\s+/);
  const lines = [];
  let wordIdx = 0;
  let lineIdx = 0;

  while (wordIdx < rawWords.length && lineIdx < maxLines) {
    const maxW = widthForLine(lineIdx);
    const isLastLine = lineIdx === maxLines - 1;
    if (isLastLine) {
      const remaining = rawWords.slice(wordIdx).join(" ");
      lines.push(measure(remaining) <= maxW ? remaining : fitSlice(remaining, maxW, true));
      wordIdx = rawWords.length;
      break;
    }
    let current = "";
    while (wordIdx < rawWords.length) {
      const w = rawWords[wordIdx];
      const cand = current ? `${current} ${w}` : w;
      if (measure(cand) <= maxW) {
        current = cand;
        wordIdx++;
      } else if (!current) {
        const part = fitSlice(w, maxW, false);
        current = part;
        const rest = w.slice(part.length);
        if (rest) rawWords[wordIdx] = rest;
        else wordIdx++;
        break;
      } else {
        break;
      }
    }
    lines.push(current);
    lineIdx++;
  }
  return lines.length > 0 ? lines : ["Unknown"];
}

function getIndentedYBounds(bounds, k, vh) {
  const topClear = getToolbarClearance();
  const scaledH = bounds.height * k;
  const minY = Math.min(topClear, vh - 52 - (bounds.minY * k + scaledH));
  const maxY = topClear - bounds.minY * k;
  return { minY, maxY, span: Math.max(0, maxY - minY), topClear };
}

function getIndentedLeftTx(vw, bounds, scale) {
  const usableVw = Math.max(1, vw - (isIndentedNativeScrollMode() ? 0 : 16));
  const centeredLeft = Math.max(8, Math.round((usableVw - bounds.width * scale) / 2));
  return centeredLeft - bounds.minX * scale;
}

function computeIndentedLayout(hierarchyRoot, viewportWidth) {
  const isNarrow = viewportWidth < 768;
  const marginX = isNarrow ? 10 : 18;
  const scrollbarReserve = isIndentedNativeScrollMode() ? 0 : 16;
  const availW = Math.max(180, viewportWidth - marginX * 2 - scrollbarReserve);
  const colGap = 18;
  const minColW = 300;
  const maxColW = 420;
  const maxSingleColW = 480;
  const padX = 12;
  const padY = 6;
  const stripeW = 4;
  const innerLeft = stripeW + 5;
  const spineOffsetX = 11;
  const rowGapY = 6;
  const branchGapY = 16;

  function measureMaxVisibleDepth(hNode, d) {
    const ch = hNode.children || [];
    let deepest = d;
    ch.forEach((c) => {
      if (c.data && c.data.type === "partner_node") {
        (c.children || []).forEach((pk) => {
          deepest = Math.max(deepest, measureMaxVisibleDepth(pk, d + 1));
        });
      } else {
        deepest = Math.max(deepest, measureMaxVisibleDepth(c, d + 1));
      }
    });
    return deepest;
  }

  function countBranchDescendants(hNode) {
    if (!hNode) return 0;
    let count = (hNode.data && hNode.data.type !== "partner_node") ? 1 : 0;
    const kids = hNode.children || hNode._children || [];
    kids.forEach((c) => {
      count += countBranchDescendants(c);
    });
    return count;
  }

  function countBranchGenerations(hNode, d = 1) {
    if (!hNode) return 0;
    let deepest = (hNode.data && hNode.data.type !== "partner_node") ? d : 0;
    const kids = hNode.children || hNode._children || [];
    kids.forEach((c) => {
      if (c.data && c.data.type === "partner_node") {
        (c.children || c._children || []).forEach((pk) => {
          deepest = Math.max(deepest, countBranchGenerations(pk, d + 1));
        });
      } else {
        deepest = Math.max(deepest, countBranchGenerations(c, d + 1));
      }
    });
    return deepest;
  }

  function formatDateSpan(nodeData) {
    const m = (nodeData && nodeData.data) || {};
    const bStr = nodeData && nodeData.birth_date
      ? formatPartialDate(nodeData.birth_date)
      : (nodeData && nodeData.birth_year ? String(nodeData.birth_year) : "");
    const dStr = m.is_living === 0
      ? (m.death_date ? formatPartialDate(m.death_date) : (m.death_year ? String(m.death_year) : "?"))
      : "";
    if (bStr && dStr) return `${bStr} – ${dStr}`;
    if (bStr) return `b. ${bStr}`;
    if (dStr) return `d. ${dStr}`;
    return "";
  }

  const roots = (hierarchyRoot && hierarchyRoot.children) || [];
  let numCols = 1;
  if (activeGenDepthFilter === null && roots.length > 1) {
    if (roots.length >= 3 && availW >= minColW * 3 + colGap * 2) {
      numCols = 3;
    } else if (roots.length >= 2 && availW >= minColW * 2 + colGap) {
      numCols = 2;
    }
  }
  const colW = numCols > 1
    ? Math.min(maxColW, Math.floor((availW - colGap * (numCols - 1)) / numCols))
    : (isNarrow ? availW : Math.min(maxSingleColW, availW));

  const cards = [];
  const links = [];
  const headers = [];
  const dividers = [];
  const branchBounds = [];
  let cursorY = 14;

  function layoutMemberSubtree(hNode, depth, parentSpineX, colBounds) {
    const rawNode = (hNode && hNode.data) || {};
    const x = Math.max(colBounds.colLeft, Math.min(colBounds.colLeft + depth * colBounds.indentStep, colBounds.colRight - colBounds.minCardW));
    const w = Math.max(colBounds.minCardW, colBounds.colRight - x);
    const fullInnerW = Math.max(80, w - innerLeft - padX);
    const basePalette = getMemberGenPalette(rawNode);
    const badgeText = formatGenerationLabel(
      rawNode.generation,
      rawNode.data && rawNode.data.gender,
      w < 430
    );
    const palette = { ...basePalette, label: badgeText };

    const allOwnChildren = hNode.children || hNode._children || [];
    const allPartners = allOwnChildren.filter((c) => c.data && c.data.type === "partner_node");
    const expandedChildren = hNode.children || [];
    const expandedPartners = expandedChildren.filter((c) => c.data && c.data.type === "partner_node");
    const directKids = expandedChildren.filter((c) => !c.data || c.data.type !== "partner_node");

    const hasExpandableDescendants = activeGenDepthFilter === null && allOwnChildren.some((c) => {
      if (c.data && c.data.type === "partner_node") {
        const pk = c.children || c._children || [];
        return pk.length > 0;
      }
      return true;
    });
    const isCollapsed = Boolean(hasExpandableDescendants && !hNode.children && hNode._children && hNode._children.length > 0);

    const topRightReserve = rawNode.memberId ? 88 : padX;
    const line1AvailW = Math.max(80, w - innerLeft - topRightReserve);
    const dateSpan = formatDateSpan(rawNode);
    const badgeW = Math.min(Math.max(46, Math.round(estimateChipTextPx(palette.label, 7.6) + 14)), Math.max(54, line1AvailW));
    const nameFontPx = w < 250 ? 11.2 : 12;
    const estNameW = estimateChipTextPx(rawNode.name || "Unknown", nameFontPx) * 1.07;
    const estMinDateW = dateSpan ? Math.min(54, estimateChipTextPx(dateSpan, 8.6) + 8) : 0;
    const headerInline = (estNameW + 8 + badgeW + estMinDateW) <= line1AvailW;

    const nameLines = headerInline
      ? [rawNode.name || "Unknown"]
      : wrapTextToWidths(rawNode.name, [line1AvailW, fullInnerW], nameFontPx, 2);
    const unionsLabelW = Math.ceil(estimateChipTextPx("Unions:", 8)) + 5;

    const unionChipsRaw = allPartners.map((pn) => {
      const pData = pn.data || {};
      const uMeta = pData.unionMeta || getUnionDisplayMeta(pData.union, []);
      const yrText = uMeta.yearText ? ` (${uMeta.yearText})` : "";
      const statusLabel = `${uMeta.label}${yrText}`;
      const pName = pData.name || "Partner";
      const rawLabel = pName;
      return {
        memberId: pData.memberId,
        name: pName,
        statusLabel,
        isActive: Boolean(uMeta.isActive),
        isBridge: Boolean(pData.isBridge),
        rawLabel,
      };
    });

    const unionChips = [];
    let flowRow = 0;
    let flowX = unionsLabelW;
    unionChipsRaw.forEach((uc) => {
      const estTextW = estimateChipTextPx(uc.rawLabel, 8);
      const startXForRow = flowRow === 0 ? unionsLabelW : 0;
      let availRowW = Math.max(52, fullInnerW - startXForRow);
      let chipW = Math.min(availRowW, Math.max(52, Math.ceil(estTextW) + 22));
      if (flowX > startXForRow && flowX + chipW > fullInnerW) {
        flowRow += 1;
        flowX = 0;
        availRowW = fullInnerW;
        chipW = Math.min(availRowW, Math.max(52, Math.ceil(estTextW) + 22));
      }
      const maxChars = Math.max(10, Math.floor((chipW - 20) / 4.8));
      const textLabel = uc.rawLabel.length > maxChars
        ? `${uc.rawLabel.slice(0, Math.max(6, maxChars - 1))}…`
        : uc.rawLabel;
      unionChips.push({
        ...uc,
        chipW,
        chipXOffset: flowX,
        rowIdx: flowRow,
        textLabel,
      });
      flowX += chipW + 5;
    });
    const chipRows = unionChips.length > 0
      ? unionChips.reduce((acc, u) => Math.max(acc, u.rowIdx + 1), 0)
      : 0;

    const parentsLines = [];
    const pInfo = rawNode.parentsInfo || {};
    const pBits = [pInfo.father, pInfo.mother, ...(pInfo.others || [])].filter(Boolean);
    if (pBits.length > 0) {
      const maxChars = Math.max(18, Math.floor(fullInnerW / 4.9));
      const combined = pBits.join(" · ");
      if (pBits.length === 1 || (w >= 430 && combined.length <= maxChars)) {
        parentsLines.push(combined.length > maxChars ? `${combined.slice(0, maxChars - 1)}…` : combined);
      } else {
        pBits.forEach((pTxt) => {
          parentsLines.push(pTxt.length > maxChars ? `${pTxt.slice(0, maxChars - 1)}…` : pTxt);
        });
      }
    }

    const nameLh = 15;
    const parentLh = 12;
    const chipRowH = 21;

    const childCount = rawNode.memberId ? (childrenMap.get(rawNode.memberId) || []).length : 0;
    const childBadgeText = childCount > 0 ? `${childCount} ${childCount === 1 ? "child" : "children"}` : null;
    const childBadgeW = childBadgeText ? Math.max(36, Math.ceil(estimateChipTextPx(childBadgeText, 8.2)) + 4) : 0;

    let h = headerInline ? 26 : (16 + nameLines.length * nameLh + 10);
    if (rawNode.isBridge && rawNode.bridgeNote) h += 13;
    if (parentsLines.length > 0) h += parentsLines.length * parentLh + 2;
    if (chipRows > 0) h += 2 + chipRows * chipRowH;
    if (childCount > 0) {
      if (chipRows > 0) {
        const lastRowEndX = unionChips
          .filter((uc) => uc.rowIdx === chipRows - 1)
          .reduce((acc, uc) => Math.max(acc, (uc.chipXOffset || 0) + (uc.chipW || 0)), 0);
        if (lastRowEndX > fullInnerW - childBadgeW - 6) h += 18;
      } else if (parentsLines.length > 0) {
        if (estimateChipTextPx(parentsLines[parentsLines.length - 1], 8.2) > fullInnerW - childBadgeW - 6) h += 16;
      }
    }
    h += 6;
    h = Math.max(childCount > 0 ? 46 : 34, h);

    const cardY = cursorY;
    const elbowY = cardY + (headerInline ? 15 : 22);
    const cardObj = {
      id: rawNode.id,
      memberId: rawNode.memberId,
      hierarchyNode: hNode,
      rawNode,
      x,
      y: cardY,
      w,
      h,
      innerLeft,
      padX,
      padY,
      stripeW,
      nameLh,
      parentLh,
      chipRowH,
      palette,
      badgeW,
      headerInline,
      topRightReserve,
      fullInnerW,
      unionsLabelW,
      nameLines,
      dateSpan,
      parentsLines,
      unionChips,
      childCount,
      childBadgeText,
      childBadgeW,
      hasToggle: hasExpandableDescendants,
      isCollapsed,
    };
    cards.push(cardObj);

    if (parentSpineX !== null) {
      const r = Math.max(0, Math.min(6, x - parentSpineX));
      links.push({
        id: `spine->${rawNode.id}`,
        kind: "child",
        path: r > 0
          ? `M ${parentSpineX} ${elbowY - r} Q ${parentSpineX} ${elbowY} ${parentSpineX + r} ${elbowY} L ${x} ${elbowY}`
          : `M ${parentSpineX} ${elbowY} L ${x} ${elbowY}`,
      });
    }

    cursorY += h + rowGapY;

    if (!isCollapsed && expandedChildren.length > 0) {
      const maxSafeOffset = Math.max(6, colBounds.indentStep - 4);
      const childSpineX = x + Math.min(spineOffsetX, maxSafeOffset);
      const spineStartY = cardY + h;
      let lastConnY = null;

      const unionGroups = [];
      expandedPartners.forEach((pn) => {
        const pKids = pn.children || [];
        if (pKids.length > 0) {
          const pData = pn.data || {};
          const uMeta = pData.unionMeta || getUnionDisplayMeta(pData.union, []);
          unionGroups.push({
            key: pData.id,
            label: `with ${pData.name || "Partner"} (${uMeta.label})`,
            isActive: Boolean(uMeta.isActive),
            kids: pKids,
          });
        }
      });
      if (directKids.length > 0) {
        unionGroups.push({
          key: `${rawNode.id}_direct`,
          label: unionGroups.length > 0 ? "Direct recorded children" : null,
          isActive: false,
          kids: directKids,
        });
      }

      const hasMultipleUnions = unionGroups.length > 1 || (expandedPartners.length > 1 && unionGroups.length === 1);
      unionGroups.forEach((ug) => {
        if (hasMultipleUnions && ug.label) {
          const divX = childSpineX + 10;
          const divY = cursorY;
          dividers.push({
            id: `div_${ug.key}`,
            x: divX,
            y: divY,
            w: Math.max(120, colBounds.colRight - divX),
            h: 18,
            text: ug.label,
            isActive: ug.isActive,
            palette,
          });
          cursorY += 22;
        }
        ug.kids.forEach((kid) => {
          const kidElbowY = layoutMemberSubtree(kid, depth + 1, childSpineX, colBounds);
          lastConnY = kidElbowY;
        });
      });

      if (lastConnY !== null) {
        links.push({
          id: `vspine_${rawNode.id}`,
          kind: "child",
          path: `M ${childSpineX} ${spineStartY} L ${childSpineX} ${Math.max(spineStartY, lastConnY - 6)}`,
        });
      }
    }

    return elbowY;
  }

  if (activeGenDepthFilter !== null) {
    let scopedIds = null;
    if (activeBranchId !== "all" && hierarchyRoot) {
      scopedIds = new Set();
      const walkScope = (n) => {
        if (!n) return;
        if (n.data && n.data.memberId) scopedIds.add(Number(n.data.memberId));
        (n.children || []).forEach(walkScope);
        (n._children || []).forEach(walkScope);
      };
      walkScope(hierarchyRoot);
    }

    const privacySummary = (treeData.meta && treeData.meta.privacy_summary) || null;
    const unionsByMember = new Map();
    (treeData.unions || []).forEach((u) => {
      const p1 = Number(u.partner1_id);
      const p2 = Number(u.partner2_id);
      if (p1) {
        if (!unionsByMember.has(p1)) unionsByMember.set(p1, []);
        unionsByMember.get(p1).push(u);
      }
      if (p2 && p2 !== p1) {
        if (!unionsByMember.has(p2)) unionsByMember.set(p2, []);
        unionsByMember.get(p2).push(u);
      }
    });

    const genMembers = (treeData.members || [])
      .filter((m) => {
        if (scopedIds && !scopedIds.has(Number(m.id))) return false;
        const g = Number(m.generation);
        return activeGenDepthFilter >= 7 ? g >= 7 : g === activeGenDepthFilter;
      })
      .sort((a, b) => formatMemberDisplayName(a).localeCompare(formatMemberDisplayName(b)));

    const genColBounds = {
      colLeft: marginX,
      colRight: marginX + colW,
      minCardW: Math.min(230, Math.max(140, colW)),
      indentStep: 20,
    };
    const bannerW = colW;
    const bannerH = 38;
    const genLabel = activeGenDepthFilter >= 7
      ? "7TH+ GENERATION"
      : formatGenerationLabel(activeGenDepthFilter, null, false).toUpperCase();
    headers.push({
      id: `gen_filter_banner_${activeGenDepthFilter}`,
      x: marginX,
      y: cursorY,
      w: bannerW,
      h: bannerH,
      title: genLabel,
      subtitle: `${genMembers.length} ${genMembers.length === 1 ? "member" : "members"}`,
      countText: null,
    });
    cursorY += bannerH + 10;

    genMembers.forEach((m) => {
      const mUnions = sortMemberUnions(unionsByMember.get(Number(m.id)) || [], Number(m.id));
      const partnerNodes = mUnions.map((u, idx) => {
        const otherId = Number(u.partner1_id) === Number(m.id) ? Number(u.partner2_id) : Number(u.partner1_id);
        const partner = otherId ? memberMap.get(otherId) : null;
        const partnerName = partner
          ? formatMemberDisplayName(partner)
          : (Number(u.partner1_id) === Number(m.id) ? (u.partner2_name || "Partner") : (u.partner1_name || "Partner"));
        return {
          data: {
            id: `gen_m_${m.id}_p_${u.id || idx}`,
            type: "partner_node",
            memberId: partner ? partner.id : null,
            name: partnerName,
            union: u,
            unionMeta: getUnionDisplayMeta(u, mUnions, privacySummary),
          },
          children: [],
        };
      });
      const synthNode = {
        data: {
          id: `gen_m_${m.id}`,
          memberId: m.id,
          type: "member",
          name: formatMemberDisplayName(m),
          generation: m.generation,
          birth_date: m.birth_date,
          birth_year: m.birth_year,
          data: m,
          parentsInfo: getMemberParents(m.id),
        },
        children: partnerNodes,
        _children: null,
      };
      layoutMemberSubtree(synthNode, 0, null, genColBounds);
    });
  } else {
    const colCursors = Array.from({ length: numCols }, () => 14);
    roots.forEach((brNode, bIdx) => {
      let colIdx = bIdx;
      if (colIdx >= numCols) {
        colIdx = 0;
        for (let c = 1; c < numCols; c++) {
          if (colCursors[c] < colCursors[colIdx]) colIdx = c;
        }
      }
      if (colCursors[colIdx] > 14) colCursors[colIdx] += branchGapY;
      cursorY = colCursors[colIdx];

      const colLeft = marginX + colIdx * (colW + colGap);
      const colRight = colLeft + colW;
      const branchDepth = measureMaxVisibleDepth(brNode, 0);
      const colMinCardW = Math.min(
        colW,
        isNarrow ? Math.min(180, colW) : Math.min(220, Math.max(150, colW - 44))
      );
      const colAvailIndent = Math.max(28, colW - colMinCardW);
      const colIndentStep = Math.max(12, Math.min(isNarrow ? 20 : 24, branchDepth > 0 ? Math.floor(colAvailIndent / branchDepth) : 22));

      const m = (brNode.data && brNode.data.data) || {};
      const ov = getBranchBannerOverride(brNode.data.memberId);
      const fullName = ov.title != null ? String(ov.title) : formatMemberFullName(m).toUpperCase();
      const bYr = getYearFromDate(m.birth_date, m.birth_year);
      const dYr = m.is_living === 0 ? (getYearFromDate(m.death_date, m.death_year) || "?") : null;
      const years = bYr ? (dYr ? `${bYr} – ${dYr}` : `b. ${bYr}`) : (dYr ? `d. ${dYr}` : "");
      const genLabel = formatGenerationLabel(m.generation, m.gender, false);
      const descCount = countBranchDescendants(brNode);
      const branchGenCount = countBranchGenerations(brNode);
      const genCountLine = `${branchGenCount} ${branchGenCount === 1 ? "Generation" : "Generations"}`;
      const bannerW = colW;
      const bannerTextAvail = colW - (colW >= 260 ? 114 : 28);
      const maxTitleChars = Math.max(14, Math.floor(bannerTextAvail / (colW < 320 ? 6.4 : 7.2)));
      const shortTitle = fullName.length > maxTitleChars ? fullName.slice(0, maxTitleChars - 1) + "…" : fullName;
      let rawSubtitle = ov.subtitle != null
        ? String(ov.subtitle).replace(/\n\d+\s+Generations?\b/i, `\n${genCountLine}`)
        : (years ? `${genLabel} (${years})\n${genCountLine}` : `${genLabel}\n${genCountLine}`);
      const maxSubChars = Math.max(14, Math.floor(bannerTextAvail / 5.4));
      const subtitleLines = rawSubtitle.split("\n").map((line) =>
        line.length > maxSubChars ? line.slice(0, maxSubChars - 1) + "…" : line
      );
      const safeSubtitle = subtitleLines.join("\n");
      const bannerH = 38 + Math.max(0, subtitleLines.length - 1) * 15;
      const countText = ov.countText != null ? String(ov.countText) : `${descCount} members`;

      const bannerY = cursorY;
      headers.push({
        id: `branch_banner_${brNode.data.memberId}`,
        x: colLeft,
        y: bannerY,
        w: bannerW,
        h: bannerH,
        title: shortTitle,
        subtitle: safeSubtitle,
        countText,
      });
      cursorY += bannerH + 10;
      const cardStartIdx = cards.length;
      layoutMemberSubtree(brNode, 0, null, {
        colLeft,
        colRight,
        minCardW: colMinCardW,
        indentStep: colIndentStep,
      });
      colCursors[colIdx] = cursorY;

      const rootId = Number(brNode.data.memberId);
      let bMinX = colLeft;
      let bMaxX = colLeft + bannerW;
      const bMinY = bannerY;
      let bMaxY = bannerY + bannerH;
      for (let i = cardStartIdx; i < cards.length; i++) {
        const c = cards[i];
        bMinX = Math.min(bMinX, c.x);
        bMaxX = Math.max(bMaxX, c.x + c.w);
        bMaxY = Math.max(bMaxY, c.y + c.h);
      }
      branchBounds.push({
        rootId,
        label: getShortBranchLabel(rootId, shortTitle),
        minX: bMinX,
        maxX: bMaxX,
        minY: bMinY,
        maxY: bMaxY,
      });
    });
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  cards.forEach((c) => {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.w);
    maxY = Math.max(maxY, c.y + c.h);
  });
  headers.forEach((h) => {
    minX = Math.min(minX, h.x);
    minY = Math.min(minY, h.y);
    maxX = Math.max(maxX, h.x + h.w);
    maxY = Math.max(maxY, h.y + h.h);
  });
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 400; maxY = 300;
  }
  return {
    cards,
    links,
    headers,
    dividers,
    branchBounds,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    },
  };
}

function renderCardBioButton(parentG, cx, cy, memberId) {
  if (!memberId) return;
  const pw = 74;
  const ph = 18;
  const activateBio = (event) => {
    event.stopPropagation();
    selectMember(memberId);
  };
  const bioG = parentG.append("g")
    .attr("class", "indented-bio-btn-g")
    .attr("role", "button")
    .attr("tabindex", "0")
    .attr("aria-label", "View member profile")
    .attr("transform", `translate(${cx}, ${cy})`)
    .on("click", activateBio)
    .on("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        activateBio(event);
      }
    });

  bioG.append("title").text("View member profile");
  bioG.append("rect")
    .attr("x", -(pw / 2 + 4))
    .attr("y", -(ph / 2 + 4))
    .attr("width", pw + 8)
    .attr("height", ph + 8)
    .attr("fill", "transparent");
  bioG.append("rect")
    .attr("class", "indented-bio-rect")
    .attr("x", -pw / 2)
    .attr("y", -ph / 2)
    .attr("width", pw)
    .attr("height", ph)
    .attr("rx", 4);
  bioG.append("text")
    .attr("class", "indented-bio-text")
    .attr("x", 0)
    .attr("y", 3.1)
    .attr("text-anchor", "middle")
    .attr("font-size", "9px")
    .attr("font-weight", "600")
    .text("View Profile");
}

function renderIndentedView(onComplete = null) {
  syncSvgZoomBinding();
  nodesGroup.selectAll("g.tree-node").remove();
  branchHeaderGroup.selectAll("g.branch-header-badge").remove();

  const vw = container.clientWidth || window.innerWidth || 800;
  const result = computeIndentedLayout(root, vw);
  indentedResult = result;

  if (isIndentedNativeScrollMode()) {
    const topPad = 14;
    const bottomPad = 28;
    const svgHeight = Math.max(240, Math.ceil(result.bounds.height + topPad + bottomPad));
    svg.style("height", `${svgHeight}px`);
    const tx = getIndentedLeftTx(vw, result.bounds, 1);
    const ty = topPad - result.bounds.minY;
    currentZoomTransform = d3.zoomIdentity.translate(tx, ty).scale(1);
    g.attr("transform", currentZoomTransform);
  } else {
    svg.style("height", null);
  }

  linksGroup.selectAll("path.tree-link")
    .data(result.links, (d) => d.id)
    .join("path")
    .attr("class", (d) => (d.kind === "partner" ? "tree-link tree-link-partner" : "tree-link tree-link-child"))
    .attr("d", (d) => d.path)
    .attr("opacity", 1);

  dividersGroup.selectAll("*").remove();
  (result.dividers || []).forEach((div) => {
    const dg = dividersGroup.append("g")
      .attr("class", "indented-union-divider")
      .attr("transform", `translate(${div.x}, ${div.y})`);
    const pw = Math.min(div.w, Math.max(120, div.text.length * 5.2 + 22));
    const divBg = (div.palette && div.palette.bg) || "#f1f5f9";
    const divColor = (div.palette && div.palette.color) || "#475569";
    dg.append("rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", pw)
      .attr("height", div.h)
      .attr("rx", 4)
      .attr("fill", divBg)
      .attr("stroke", divColor)
      .attr("stroke-opacity", 0.25)
      .attr("stroke-width", 1);
    dg.append("text")
      .attr("x", 10)
      .attr("y", 12)
      .attr("font-size", "8.4px")
      .attr("font-weight", "700")
      .attr("fill", divColor)
      .text(div.text.slice(0, Math.floor((pw - 14) / 4.8)));
  });

  branchHeaderGroup.selectAll("g.indented-branch-banner").remove();
  result.headers.forEach((h) => {
    const bg = branchHeaderGroup.append("g")
      .attr("class", "indented-branch-banner")
      .attr("transform", `translate(${h.x}, ${h.y})`);
    bg.append("rect")
      .attr("class", "indented-banner-rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", h.w)
      .attr("height", h.h)
      .attr("rx", 8);
    bg.append("text")
      .attr("class", "indented-banner-title")
      .attr("x", 14)
      .attr("y", 16)
      .attr("font-size", h.w < 320 ? "10.5px" : "12px")
      .attr("font-weight", "700")
      .text(h.title);
    const subText = bg.append("text")
      .attr("class", "indented-banner-subtitle")
      .attr("x", 14)
      .attr("y", 29)
      .attr("font-size", "9.5px")
      .attr("font-weight", "500");
    String(h.subtitle || "").split("\n").forEach((line, idx) => {
      subText.append("tspan")
        .attr("x", 14)
        .attr("dy", idx === 0 ? "0" : "1.3em")
        .text(line);
    });
    if (h.countText && h.w >= 260) {
      bg.append("text")
        .attr("class", "indented-banner-count")
        .attr("x", h.w - 14)
        .attr("y", h.h - 10)
        .attr("text-anchor", "end")
        .attr("font-size", "9.5px")
        .attr("font-weight", "500")
        .text(h.countText);
    }
  });

  nodesGroup.selectAll("g.indented-card-g").remove();
  result.cards.forEach((c) => {
    const cardMid = c.memberId;
    const isCardActionable = Boolean((c.rawNode.isBridge && cardMid) || c.hasToggle);
    const activateCard = (event) => {
      event.stopPropagation();
      if (c.rawNode.isBridge && cardMid) {
        focusMemberInTree(cardMid);
      } else if (c.hasToggle) {
        toggleNode(c.hierarchyNode, c.id);
      }
    };

    const cg = nodesGroup.append("g")
      .attr("class", () => {
        const cls = ["indented-card-g"];
        if (c.rawNode.isBridge) cls.push("bridge-node");
        if (!cardMid || !isCardActionable) cls.push("is-non-navigable");
        if (selectedMemberId && cardMid === selectedMemberId) cls.push("selected");
        return cls.join(" ");
      })
      .attr("data-card-id", c.id)
      .attr("data-member-id", cardMid || "")
      .attr("tabindex", isCardActionable ? "0" : null)
      .attr("role", isCardActionable ? "button" : null)
      .attr("aria-label", isCardActionable ? getNodeAriaLabel(c.hierarchyNode) : null)
      .attr("transform", `translate(${c.x}, ${c.y})`)
      .on("click", (event) => {
        if (isCardActionable) {
          activateCard(event);
        } else {
          event.stopPropagation();
        }
      })
      .on("keydown", isCardActionable ? (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activateCard(event);
        }
      } : null);

    cg.append("rect")
      .attr("class", "indented-card-rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", c.w)
      .attr("height", c.h)
      .attr("rx", 8)
      .attr("ry", 8);

    cg.append("path")
      .attr("d", leftStripePath(c.stripeW, c.h, Math.min(8, Math.floor(c.h / 2))))
      .attr("fill", c.palette.color);

    const nameFontSize = c.w < 250 ? "11.2px" : "12px";
    const nameFontPxNum = c.w < 250 ? 11.2 : 12;
    const badgeW = c.badgeW || Math.max(48, Math.round(estimateChipTextPx(c.palette.label, 7.6) + 14));
    const topRightLimitX = c.w - (c.topRightReserve || 10);

    let yOffset;
    if (c.headerInline) {
      const nameTextSel = cg.append("text")
        .attr("x", c.innerLeft)
        .attr("y", 18)
        .attr("font-size", nameFontSize)
        .attr("font-weight", "700")
        .attr("fill", "var(--slate-900)")
        .text(c.nameLines[0] || "Unknown");

      let measuredNameW = estimateChipTextPx(c.nameLines[0] || "Unknown", nameFontPxNum);
      const nameNode = nameTextSel.node();
      if (nameNode && typeof nameNode.getComputedTextLength === "function") {
        try {
          const gl = nameNode.getComputedTextLength();
          if (Number.isFinite(gl) && gl > 0) measuredNameW = gl;
        } catch (_e) { }
      }

      const badgeX = Math.min(c.innerLeft + measuredNameW + 8, Math.max(c.innerLeft + 40, topRightLimitX - badgeW));
      cg.append("rect")
        .attr("x", badgeX)
        .attr("y", 6.5)
        .attr("width", badgeW)
        .attr("height", 16)
        .attr("rx", 4)
        .attr("fill", c.palette.bg);
      cg.append("text")
        .attr("x", badgeX + badgeW / 2)
        .attr("y", 17.3)
        .attr("text-anchor", "middle")
        .attr("font-size", "7.4px")
        .attr("font-weight", "700")
        .attr("fill", c.palette.color)
        .text(c.palette.label);

      const dateX = badgeX + badgeW + 7;
      const dateMaxW = topRightLimitX - dateX - 4;
      if (c.dateSpan && dateMaxW >= 36) {
        const maxDateChars = Math.floor(dateMaxW / 5.1);
        const dateStr = c.dateSpan.length > maxDateChars
          ? c.dateSpan.slice(0, Math.max(4, maxDateChars - 1)) + "…"
          : c.dateSpan;
        cg.append("text")
          .attr("x", dateX)
          .attr("y", 17.8)
          .attr("font-size", "8.6px")
          .attr("font-weight", "500")
          .attr("fill", "var(--slate-500)")
          .text(dateStr);
      }
      yOffset = 31;
    } else {
      let nameY = 17;
      c.nameLines.forEach((nl) => {
        cg.append("text")
          .attr("x", c.innerLeft)
          .attr("y", nameY)
          .attr("font-size", nameFontSize)
          .attr("font-weight", "700")
          .attr("fill", "var(--slate-900)")
          .text(nl);
        nameY += c.nameLh;
      });

      const badgeY = nameY - 9;
      cg.append("rect")
        .attr("x", c.innerLeft)
        .attr("y", badgeY)
        .attr("width", badgeW)
        .attr("height", 16)
        .attr("rx", 4)
        .attr("fill", c.palette.bg);
      cg.append("text")
        .attr("x", c.innerLeft + badgeW / 2)
        .attr("y", badgeY + 10.8)
        .attr("text-anchor", "middle")
        .attr("font-size", "7.4px")
        .attr("font-weight", "700")
        .attr("fill", c.palette.color)
        .text(c.palette.label);

      const dateX = c.innerLeft + badgeW + 7;
      const dateMaxW = c.w - c.padX - dateX - 4;
      if (c.dateSpan && dateMaxW >= 36) {
        const maxDateChars = Math.floor(dateMaxW / 5.1);
        const dateStr = c.dateSpan.length > maxDateChars
          ? c.dateSpan.slice(0, Math.max(4, maxDateChars - 1)) + "…"
          : c.dateSpan;
        cg.append("text")
          .attr("x", dateX)
          .attr("y", badgeY + 11.2)
          .attr("font-size", "8.6px")
          .attr("font-weight", "500")
          .attr("fill", "var(--slate-500)")
          .text(dateStr);
      }
      yOffset = badgeY + 24;
    }

    if (cardMid) renderCardBioButton(cg, c.w - 45, 14, cardMid);

    if (c.rawNode.isBridge && c.rawNode.bridgeNote) {
      cg.append("text")
        .attr("x", c.innerLeft)
        .attr("y", yOffset + 1)
        .attr("font-size", "8.4px")
        .attr("font-weight", "600")
        .attr("fill", "var(--primary-700)")
        .text(`↪ ${c.rawNode.bridgeNote}`);
      yOffset += 13;
    }

    if (c.parentsLines && c.parentsLines.length > 0) {
      c.parentsLines.forEach((pLine) => {
        cg.append("text")
          .attr("x", c.innerLeft)
          .attr("y", yOffset)
          .attr("font-size", "8.2px")
          .attr("font-weight", "600")
          .attr("fill", pLine.startsWith("Mother:") ? "#4338ca" : "#1e3a8a")
          .text(pLine);
        yOffset += c.parentLh;
      });
      yOffset += 2;
    }

    if (c.unionChips && c.unionChips.length > 0) {
      const innerMaxW = c.fullInnerW || Math.max(80, c.w - c.innerLeft - c.padX);
      const chipStartY = yOffset - 3;
      cg.append("text")
        .attr("x", c.innerLeft)
        .attr("y", chipStartY + 12)
        .attr("font-size", "8px")
        .attr("font-weight", "700")
        .attr("fill", c.palette.color)
        .text("Unions:");
      const chipNodes = [];
      c.unionChips.forEach((uc) => {
        const chipX = c.innerLeft + (uc.chipXOffset || 0);
        const chipY = chipStartY + (uc.rowIdx || 0) * c.chipRowH;
        const initW = Math.min(innerMaxW, uc.chipW || 120);
        const activateChip = (event) => {
          event.stopPropagation();
          if (uc.memberId) selectMember(uc.memberId);
        };
        const pch = cg.append("g")
          .attr("class", () => {
            const cls = ["indented-partner-chip-g"];
            if (!uc.memberId) cls.push("is-non-navigable");
            if (selectedMemberId && uc.memberId === selectedMemberId) cls.push("selected");
            return cls.join(" ");
          })
          .attr("data-member-id", uc.memberId || "")
          .attr("tabindex", uc.memberId ? "0" : null)
          .attr("role", uc.memberId ? "button" : null)
          .attr("aria-label", uc.memberId ? `${uc.name}, ${uc.statusLabel}` : null)
          .attr("transform", `translate(${chipX}, ${chipY})`)
          .on("click", activateChip)
          .on("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              activateChip(event);
            }
          });

        const rectEl = pch.append("rect")
          .attr("class", "indented-partner-chip-rect")
          .attr("width", initW)
          .attr("height", 18)
          .attr("rx", 4)
          .attr("fill", c.palette.bg)
          .attr("stroke", c.palette.color)
          .attr("stroke-opacity", 0.25)
          .attr("stroke-width", 1);

        pch.append("circle")
          .attr("cx", 9)
          .attr("cy", 9)
          .attr("r", 2.5)
          .attr("fill", c.palette.color);

        const txtEl = pch.append("text")
          .attr("x", 15)
          .attr("y", 12)
          .attr("font-size", "8px")
          .attr("font-weight", "600")
          .attr("fill", c.palette.color)
          .text(uc.textLabel || uc.name);

        chipNodes.push({ pch, rectEl, txtEl, uc, chipY, initW });
      });

      const rowsMap = new Map();
      chipNodes.forEach((cn) => {
        const rIdx = cn.uc.rowIdx || 0;
        if (!rowsMap.has(rIdx)) rowsMap.set(rIdx, []);
        rowsMap.get(rIdx).push(cn);
      });
      rowsMap.forEach((rowList, rIdx) => {
        let flowCursorX = c.innerLeft + (rIdx === 0 ? (c.unionsLabelW || 0) : 0);
        rowList.forEach((cn) => {
          const tNode = cn.txtEl && cn.txtEl.node ? cn.txtEl.node() : null;
          let measuredW = cn.initW;
          if (tNode && typeof tNode.getComputedTextLength === "function") {
            try {
              const glyphLen = tNode.getComputedTextLength();
              if (Number.isFinite(glyphLen) && glyphLen > 0) {
                measuredW = Math.min(innerMaxW, Math.max(52, Math.ceil(glyphLen) + 21));
              }
            } catch (_e) { }
          }
          if (flowCursorX + measuredW > c.innerLeft + innerMaxW) {
            measuredW = Math.max(52, c.innerLeft + innerMaxW - flowCursorX);
          }
          cn.rectEl.attr("width", measuredW);
          cn.pch.attr("transform", `translate(${flowCursorX}, ${cn.chipY})`);
          flowCursorX += measuredW + 5;
        });
      });
    }

    if (c.childCount > 0 && c.childBadgeText) {
      cg.append("text")
        .attr("class", "indented-children-badge")
        .attr("x", c.w - 10)
        .attr("y", c.h - 9)
        .attr("text-anchor", "end")
        .attr("font-size", "8.2px")
        .attr("font-weight", "500")
        .attr("fill", "var(--slate-500)")
        .attr("pointer-events", "none")
        .text(c.childBadgeText);
    }
  });

  syncIndentedScrollbar();
  renderedBranchBounds = result.branchBounds || [];
  syncBranchEdgePosition();
  updateOffscreenBranchPills(currentZoomTransform);

  if (typeof onComplete === "function") {
    onComplete();
  }
}

// --- D3 UPDATE & DETERMINISTIC TRANSITIONS ---
function update(source, onComplete = null, skipTransition = false) {
  if (activeViewMode === "indented") {
    renderIndentedView(onComplete);
    return;
  }
  syncSvgZoomBinding();
  svg.style("height", null);
  dividersGroup.selectAll("*").remove();
  branchHeaderGroup.selectAll("g.indented-branch-banner").remove();
  nodesGroup.selectAll("g.indented-card-g").remove();
  indentedResult = null;
  syncIndentedScrollbar();

  const treeNodesData = treeLayout(root);
  // Filter out the virtual forest container so branch roots start at top level (y = 0)
  const nodes = treeNodesData.descendants().filter(n => !n.data?.isVirtual);
  const links = treeNodesData.links().filter(l => l.source && !l.source.data?.isVirtual);
  const dur = skipTransition ? 0 : getTransitionDuration(nodes.length, 280);
  const t = dur > 0 ? svg.transition().duration(dur) : null;

  // 1. Align every tree tier strictly to a clean horizontal level (depth 1 founders sit at y = 0)
  nodes.forEach(node => {
    node.y = (node.depth - 1) * NODE_SEP_Y;
  });

  // 2. Dynamic Branch Header Badges above visible Gen 1 Branch Founders
  const branchHeadersData = nodes
    .filter(n => n.data && n.data.isBranchRoot)
    .map(n => {
      const m = n.data.data || {};
      const ov = getBranchBannerOverride(n.data.memberId);
      const fullName = ov.title != null ? String(ov.title) : formatMemberFullName(m).toUpperCase();
      const shortTitle = fullName.length > 26 ? fullName.slice(0, 25) + "…" : fullName;
      const bYr = getYearFromDate(m.birth_date, m.birth_year);
      const dYr = m.is_living === 0 ? (getYearFromDate(m.death_date, m.death_year) || "?") : null;
      const years = bYr ? (dYr ? `${bYr} – ${dYr}` : `b. ${bYr}`) : (dYr ? `d. ${dYr}` : "");
      const genLabel = formatGenerationLabel(m.generation, m.gender, false);
      const subtitle = ov.subtitle != null ? String(ov.subtitle) : (years ? `${genLabel} (${years})` : genLabel);
      return {
        id: `branch_header_${n.data.memberId}`,
        x: n.x,
        y: n.y - CARD_HEIGHT / 2 - 26,
        title: shortTitle,
        subtitle
      };
    });

  // 1. LINKS UPDATE
  const link = linksGroup.selectAll("path.tree-link")
    .data(links, d => d.id || `${d.source.data.id}->${d.target.data.id}`);

  const linkEnter = link.enter().append("path")
    .attr("class", getLinkClass)
    .attr("d", linkPath)
    .attr("opacity", 0);

  if (t) {
    link.merge(linkEnter).transition(t)
      .attr("class", getLinkClass)
      .attr("d", linkPath)
      .attr("opacity", 1);

    link.exit().transition(t)
      .attr("opacity", 0)
      .remove();
  } else {
    link.merge(linkEnter)
      .attr("class", getLinkClass)
      .attr("d", linkPath)
      .attr("opacity", 1);

    link.exit().remove();
  }

  // 2. NODES UPDATE
  const node = nodesGroup.selectAll("g.tree-node")
    .data(nodes, d => d.data.id);

  const nodeEnter = node.enter().append("g")
    .attr("class", d => {
      const cls = ["tree-node"];
      if (d.data.isBridge) cls.push("bridge-node");
      if (!d.data.memberId) cls.push("is-non-navigable");
      if (selectedMemberId && d.data.memberId === selectedMemberId) cls.push("selected");
      return cls.join(" ");
    })
    .attr("tabindex", d => (d.data && d.data.memberId ? "0" : null))
    .attr("role", d => (d.data && d.data.memberId ? "button" : null))
    .attr("aria-label", d => (d.data && d.data.memberId ? getNodeAriaLabel(d) : null))
    .attr("transform", d => `translate(${d.x}, ${d.y})`)
    .attr("opacity", 0);

  // Click or keyboard activate card body
  nodeEnter.on("click", (event, d) => {
    event.stopPropagation();
    activateTreeNode(d);
  });

  nodeEnter.on("keydown", (event, d) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      activateTreeNode(d);
    }
  });

  // SVG Card Background Rect (160px x 118px, rx: 8px)
  nodeEnter.append("rect")
    .attr("class", "card-rect")
    .attr("x", -CARD_WIDTH / 2)
    .attr("y", -CARD_HEIGHT / 2)
    .attr("width", CARD_WIDTH)
    .attr("height", CARD_HEIGHT)
    .attr("rx", 8)
    .attr("ry", 8);

  // Generation Color Scheme & Union Status Labels
  function getGenConfig(d) {
    if (d.data.type === 'partner_node') {
      const uMeta = d.data.unionMeta || getUnionDisplayMeta(d.data.union, []);
      const rawBadge = uMeta.badgeText || uMeta.label || 'Partner';
      const cardBadge = rawBadge.length <= 21 ? rawBadge : uMeta.label;
      const genPal = getMemberGenPalette(d.data);
      return { color: genPal.color, label: cardBadge, bg: genPal.bg };
    }
    const gen = d.data.generation;
    const label = formatGenerationLabel(gen, d.data.data?.gender, false);
    switch (Number(gen)) {
      case 1: return { color: '#1e3a8a', label, bg: '#dbeafe' };
      case 2: return { color: '#2563eb', label, bg: '#eff6ff' };
      case 3: return { color: '#059669', label, bg: '#ecfdf5' };
      case 4: return { color: '#7c3aed', label, bg: '#f5f3ff' };
      case 5: return { color: '#e11d48', label, bg: '#fff1f2' };
      case 6: return { color: '#0891b2', label, bg: '#ecfeff' };
      default: return { color: '#64748b', label, bg: '#f1f5f9' };
    }
  }

  // Color-Coded Top Accent Ribbon (4px, clipped to card's 8px rounded corners with zero sharp points)
  nodeEnter.append("rect")
    .attr("class", "card-accent-bar")
    .attr("x", -CARD_WIDTH / 2)
    .attr("y", -CARD_HEIGHT / 2)
    .attr("width", CARD_WIDTH)
    .attr("height", 4)
    .attr("clip-path", "url(#card-corner-clip)")
    .attr("fill", d => getGenConfig(d).color);

  // Generation / Union Type Badge in Top Header Center
  const badgeG = nodeEnter.append("g")
    .attr("class", "card-badge-g")
    .attr("transform", `translate(0, ${-CARD_HEIGHT / 2 + 15})`);

  badgeG.append("rect")
    .attr("x", -62)
    .attr("y", -7)
    .attr("width", 124)
    .attr("height", 14)
    .attr("rx", 4)
    .attr("fill", d => getGenConfig(d).bg);

  badgeG.append("text")
    .attr("x", 0)
    .attr("y", 3.2)
    .attr("text-anchor", "middle")
    .attr("font-size", d => {
      const len = getGenConfig(d).label.length;
      return len > 19 ? "7.5px" : (len > 15 ? "8px" : "8.5px");
    })
    .attr("font-weight", "700")
    .attr("fill", d => getGenConfig(d).color)
    .text(d => getGenConfig(d).label);

  // Dynamic Name, Birth Date, Parents, Union & Bridge Rendering
  nodeEnter.each(function (d) {
    const gNode = d3.select(this);
    const m = d.data;
    const nameLines = wrapName(m.name, 17, 3);
    const count = nameLines.length;
    const isPartner = m.type === 'partner_node';

    // Format Date of Birth when present in database (handles YYYY, YYYY-MM, YYYY-MM-DD cleanly)
    const birthVal = m.birth_date ? formatPartialDate(m.birth_date) : (m.birth_year ? String(m.birth_year) : null);

    // Collect contextual sub-lines (Birth, Father, Mother, Union, Bridge)
    let subLines = [];

    if (m.isBridge && m.bridgeNote) {
      subLines.push({ text: m.bridgeNote, type: 'summary' });
    }

    if (birthVal) {
      subLines.push({ text: `Born: ${birthVal}`, type: 'birth' });
    }

    if (isPartner && !m.isBridge) {
      const uMeta = m.unionMeta || getUnionDisplayMeta(m.union, []);
      const pFirst = m.partnerOf && m.partnerOf.first_name ? m.partnerOf.first_name.trim().split(/\s+/)[0] : 'Partner';
      const yrInfo = uMeta.yearText ? ` (${uMeta.yearText})` : '';
      const unionText = `${uMeta.label} · ${pFirst}${yrInfo}`;
      subLines.push({ text: unionText.slice(0, 28), type: uMeta.isActive ? 'union-active' : 'union' });
    }

    if (m.parentsInfo) {
      if (m.parentsInfo.father) {
        subLines.push({ text: m.parentsInfo.father, type: 'father' });
      }
      if (m.parentsInfo.mother) {
        subLines.push({ text: m.parentsInfo.mother, type: 'mother' });
      }
      if (Array.isArray(m.parentsInfo.others)) {
        m.parentsInfo.others.forEach((otherTxt) => {
          subLines.push({ text: otherTxt, type: 'parent' });
        });
      }
    }

    // Preserve both Father and Mother cleanly without silently dropping Mother
    if (subLines.length > 3) {
      const fatherLine = subLines.find(l => l.type === 'father');
      const motherLine = subLines.find(l => l.type === 'mother');
      if (fatherLine && motherLine) {
        const leadLine = subLines.find(l => l.type !== 'father' && l.type !== 'mother');
        subLines = leadLine ? [leadLine, fatherLine, motherLine] : [fatherLine, motherLine];
      } else {
        subLines = subLines.slice(0, 3);
      }
    }

    // 1. Calculate dynamic, balanced vertical layout
    const nameLh = count >= 3 ? 12.5 : 14.0;
    const subCount = subLines.length;
    const gap = subCount === 0 ? 0 : (count >= 3 ? 13.5 : 15.0);
    const subLh = subCount >= 3 ? 11.2 : 12.2;

    const nameH = (count - 1) * nameLh;
    const subH = subCount > 0 ? (subCount - 1) * subLh : 0;
    const totalH = nameH + gap + subH;

    // Center vertically between generation badge (-37px) and bottom pill boundary (+41px)
    let startY = 2.0 - (totalH / 2.0);
    if (startY < -24.5) startY = -24.5;

    // 2. Render Name Lines (with generous space under the generation badge)
    const nameG = gNode.append("g").attr("class", "card-name-g");
    nameLines.forEach((lineText, idx) => {
      nameG.append("text")
        .attr("x", 0)
        .attr("y", startY + idx * nameLh)
        .attr("text-anchor", "middle")
        .attr("font-size", count >= 3 ? "11px" : "12px")
        .attr("font-weight", "700")
        .attr("fill", "#0f172a")
        .text(lineText);
    });

    // 3. Render Contextual Sub-lines (Born, Father, Mother, Union, Summary)
    let currY = startY + nameH + gap;
    subLines.forEach(line => {
      let fill = "#64748b";
      let fSize = "9.2px";
      let fWeight = "500";
      let cls = "card-subline";

      if (line.type === 'birth') {
        fill = "#64748b";
        cls = "card-birth";
        fWeight = "500";
      } else if (line.type === 'father') {
        fill = "#1e3a8a";
        cls = "card-parent card-father";
        fWeight = "600";
      } else if (line.type === 'mother') {
        fill = "#4338ca";
        cls = "card-parent card-mother";
        fWeight = "600";
      } else if (line.type === 'parent') {
        fill = "#475569";
        cls = "card-parent";
        fWeight = "600";
      } else if (line.type === 'summary') {
        fill = "#1e3a8a";
        cls = "card-coparent";
        fSize = "9px";
        fWeight = "600";
      } else if (line.type === 'union-active') {
        fill = "#047857";
        cls = "card-coparent";
        fSize = "9px";
        fWeight = "600";
      } else if (line.type === 'union') {
        fill = "#64748b";
        cls = "card-coparent";
        fSize = "9px";
        fWeight = "600";
      }

      gNode.append("text")
        .attr("class", cls)
        .attr("x", 0)
        .attr("y", currY)
        .attr("text-anchor", "middle")
        .attr("font-size", fSize)
        .attr("font-weight", fWeight)
        .attr("fill", fill)
        .text(line.text);

      currY += subLh;
    });

    const childCount = m.memberId ? (childrenMap.get(m.memberId) || []).length : 0;
    if (childCount > 0) {
      const label = `${childCount} ${childCount === 1 ? "child" : "children"}`;
      gNode.append("text")
        .attr("class", "card-children-badge")
        .attr("x", CARD_WIDTH / 2 - 8)
        .attr("y", CARD_HEIGHT / 2 - 8)
        .attr("text-anchor", "end")
        .attr("font-size", "7.8px")
        .attr("font-weight", "500")
        .attr("fill", "#64748b")
        .attr("pointer-events", "none")
        .text(label);
    }
  });

  // d) Expand / Collapse Pill Badge Group (at bottom edge of card)
  const pillG = nodeEnter.append("g")
    .attr("class", "expand-pill-g")
    .attr("role", "button")
    .attr("transform", `translate(0, ${CARD_HEIGHT / 2})`)
    .on("click", (event, d) => {
      event.stopPropagation();
      event.preventDefault();
      toggleNode(d);
    })
    .on("keydown", (event, d) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        toggleNode(d);
      }
    });

  // Invisible hit-box rect for solid, effortless clicking
  pillG.append("rect")
    .attr("class", "pill-hitbox")
    .attr("x", -45)
    .attr("y", -18)
    .attr("width", 90)
    .attr("height", 36)
    .attr("fill", "transparent")
    .attr("pointer-events", "all");

  pillG.append("rect").attr("class", "pill-rect");
  pillG.append("text").attr("class", "pill-text").attr("pointer-events", "none");

  // Merge and update all nodes
  const nodeUpdate = node.merge(nodeEnter);

  if (t) {
    nodeUpdate.transition(t)
      .attr("transform", d => `translate(${d.x}, ${d.y})`)
      .attr("opacity", 1);
  } else {
    nodeUpdate
      .attr("transform", d => `translate(${d.x}, ${d.y})`)
      .attr("opacity", 1);
  }

  // Update selected, bridge, and non-navigable classes
  nodeUpdate
    .classed("bridge-node", d => Boolean(d.data && d.data.isBridge))
    .classed("is-non-navigable", d => !d.data || !d.data.memberId)
    .classed("selected", d => Boolean(selectedMemberId && d.data && d.data.memberId === selectedMemberId));

  nodeUpdate.select(".card-children-badge")
    .style("display", d => (d._children && d._children.length > 0) ? "none" : null);

  // Update Expand/Collapse pill badge appearance only when state/label changes
  nodeUpdate.each(function (d) {
    const el = d3.select(this).select("g.expand-pill-g");
    const hasKids = !d.data?.isVirtual && ((d.children && d.children.length > 0) || (d._children && d._children.length > 0));
    const isCollapsed = hasKids && !d.children && d._children && d._children.length > 0;
    const summary = isCollapsed ? (d.__pillSummary || { pillLines: [`${(d._children || []).length} children`], key: `${(d._children || []).length}` }) : null;
    const nextStateKey = !hasKids ? "none" : (isCollapsed ? `collapsed:${summary.key}` : "expanded");

    if (this.__pillStateKey === nextStateKey) {
      return;
    }
    this.__pillStateKey = nextStateKey;

    if (!hasKids) {
      el.style("display", "none")
        .attr("tabindex", null)
        .attr("aria-expanded", null)
        .attr("aria-label", null);
      return;
    }

    el.style("display", "block")
      .attr("tabindex", "0")
      .attr("aria-expanded", isCollapsed ? "false" : "true")
      .attr("aria-label", `${isCollapsed ? "Expand" : "Collapse"} descendants of ${(d.data && d.data.name) || "member"}`);

    if (isCollapsed) {
      const pillLines = summary.pillLines;
      const numLines = pillLines.length;
      let pillW, pillH, pillY, pillRx;
      if (numLines >= 3) {
        pillW = 94;
        pillH = 38;
        pillY = -19;
        pillRx = 5;
      } else if (numLines === 2) {
        pillW = 88;
        pillH = 30;
        pillY = -15;
        pillRx = 5;
      } else {
        pillW = pillLines[0].length > 9 ? 84 : 74;
        pillH = 24;
        pillY = -12;
        pillRx = 5;
      }

      el.select("rect.pill-hitbox")
        .attr("x", -Math.max(22, pillW / 2 + 4))
        .attr("y", Math.min(-18, pillY - 4))
        .attr("width", Math.max(44, pillW + 8))
        .attr("height", Math.max(36, pillH + 8));

      el.select("rect.pill-rect")
        .attr("class", "pill-rect pill-rect-collapsed")
        .attr("x", -pillW / 2)
        .attr("y", pillY)
        .attr("width", pillW)
        .attr("height", pillH)
        .attr("rx", pillRx)
        .attr("fill", "#eef2ff")
        .attr("stroke", "#6366f1")
        .attr("stroke-width", 1.2);

      const textEl = el.select("text.pill-text");
      textEl.text("");
      textEl.selectAll("tspan").remove();

      if (numLines >= 3) {
        textEl
          .attr("font-size", "7.8px")
          .attr("font-weight", "700")
          .attr("fill", "#4338ca");

        textEl.append("tspan")
          .attr("x", 0)
          .attr("y", -8.5)
          .attr("text-anchor", "middle")
          .text(pillLines[0]);

        textEl.append("tspan")
          .attr("x", 0)
          .attr("y", 2)
          .attr("text-anchor", "middle")
          .text(pillLines[1]);

        textEl.append("tspan")
          .attr("x", 0)
          .attr("y", 12.5)
          .attr("text-anchor", "middle")
          .text(pillLines[2]);
      } else if (numLines === 2) {
        textEl
          .attr("font-size", "8.2px")
          .attr("font-weight", "700")
          .attr("fill", "#4338ca");

        textEl.append("tspan")
          .attr("x", 0)
          .attr("y", -3.2)
          .attr("text-anchor", "middle")
          .text(pillLines[0]);

        textEl.append("tspan")
          .attr("x", 0)
          .attr("y", 8.2)
          .attr("text-anchor", "middle")
          .text(pillLines[1]);
      } else {
        textEl
          .attr("x", 0)
          .attr("y", 4.2)
          .attr("text-anchor", "middle")
          .attr("font-size", "8.8px")
          .attr("font-weight", "700")
          .attr("fill", "#4338ca")
          .text(pillLines[0]);
      }
    } else {
      el.select("rect.pill-hitbox")
        .attr("x", -22)
        .attr("y", -18)
        .attr("width", 44)
        .attr("height", 36);

      el.select("rect.pill-rect")
        .attr("class", "pill-rect pill-rect-expanded")
        .attr("x", -14)
        .attr("y", -11)
        .attr("width", 28)
        .attr("height", 22)
        .attr("rx", 5)
        .attr("fill", "#f8fafc")
        .attr("stroke", "#94a3b8")
        .attr("stroke-width", 1.2);

      const textEl = el.select("text.pill-text");
      textEl.selectAll("tspan").remove();
      textEl
        .attr("x", 0)
        .attr("y", 4)
        .attr("text-anchor", "middle")
        .attr("font-size", "13px")
        .attr("font-weight", "700")
        .attr("fill", "#475569")
        .text("−");
    }
  });

  // Exit transition
  if (t) {
    node.exit().transition(t)
      .attr("opacity", 0)
      .remove();
  } else {
    node.exit().remove();
  }

  // 3. Render Separated English Branch Header Badges
  const headerBadges = branchHeaderGroup.selectAll("g.branch-header-badge")
    .data(branchHeadersData, d => d.id);

  const headerBadgesEnter = headerBadges.enter().append("g")
    .attr("class", "branch-header-badge")
    .attr("transform", d => `translate(${d.x}, ${d.y})`);

  headerBadgesEnter.append("rect")
    .attr("class", "badge-rect")
    .attr("x", -126)
    .attr("y", -16)
    .attr("width", 252)
    .attr("height", 32)
    .attr("rx", 6);

  headerBadgesEnter.append("text")
    .attr("class", "badge-title")
    .attr("x", 0)
    .attr("y", -3);

  headerBadgesEnter.append("text")
    .attr("class", "badge-subtitle")
    .attr("x", 0)
    .attr("y", 10);

  const headerBadgesUpdate = headerBadges.merge(headerBadgesEnter);
  if (t) {
    headerBadgesUpdate.transition(t)
      .attr("transform", d => `translate(${d.x}, ${d.y})`);
  } else {
    headerBadgesUpdate
      .attr("transform", d => `translate(${d.x}, ${d.y})`);
  }

  headerBadgesUpdate.select(".badge-title").text(d => d.title);
  headerBadgesUpdate.select(".badge-subtitle").text(d => d.subtitle);

  headerBadges.exit().remove();

  const classicBranchesMap = new Map();
  nodes.forEach((n) => {
    const bKey = n.data && n.data.branchKey;
    if (!bKey) return;
    let entry = classicBranchesMap.get(bKey);
    if (!entry) {
      entry = {
        rootId: null,
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        anchorX: null,
      };
      classicBranchesMap.set(bKey, entry);
    }
    entry.minX = Math.min(entry.minX, n.x - CARD_WIDTH / 2);
    entry.maxX = Math.max(entry.maxX, n.x + CARD_WIDTH / 2);
    entry.minY = Math.min(entry.minY, n.y - CARD_HEIGHT / 2);
    entry.maxY = Math.max(entry.maxY, n.y + CARD_HEIGHT / 2);
    if (n.data.isBranchRoot) {
      entry.rootId = Number(n.data.memberId);
      entry.anchorX = n.x;
      entry.minX = Math.min(entry.minX, n.x - 126);
      entry.maxX = Math.max(entry.maxX, n.x + 126);
      entry.minY = Math.min(entry.minY, n.y - CARD_HEIGHT / 2 - 42);
    }
  });
  const classicHeaderTitles = new Map();
  branchHeadersData.forEach((bh) => {
    const mid = Number(String(bh.id).replace("branch_header_", ""));
    if (mid) classicHeaderTitles.set(mid, bh.title);
  });
  renderedBranchBounds = Array.from(classicBranchesMap.values())
    .filter((entry) => entry.rootId && Number.isFinite(entry.minX))
    .map((entry) => ({
      rootId: entry.rootId,
      label: getShortBranchLabel(entry.rootId, classicHeaderTitles.get(entry.rootId)),
      minX: entry.minX,
      maxX: entry.maxX,
      minY: entry.minY,
      maxY: entry.maxY,
      anchorX: entry.anchorX,
    }));
  syncBranchEdgePosition();
  updateOffscreenBranchPills(currentZoomTransform);

  // Stash positions for future transitions
  nodes.forEach(d => {
    d.x0 = d.x;
    d.y0 = d.y;
  });

  if (typeof onComplete === "function") {
    if (t) {
      let called = false;
      const finish = () => {
        if (called) return;
        called = true;
        onComplete();
      };
      t.end().then(finish, finish);
    } else {
      onComplete();
    }
  }
}

function toggleNode(d, anchorCardId = null) {
  let oldScreenY = null;
  const targetCardId = anchorCardId || (d && d.data && d.data.id);
  const nativeScroll = isIndentedNativeScrollMode();
  const k = nativeScroll ? 1 : (currentZoomTransform.k || 1);
  if (activeViewMode === "indented" && indentedResult && targetCardId) {
    const prevCard = indentedResult.cards.find((c) => c.id === targetCardId);
    if (prevCard) {
      if (nativeScroll) {
        oldScreenY = svg.node().getBoundingClientRect().top + currentZoomTransform.y + prevCard.y;
      } else {
        oldScreenY = prevCard.y * k + currentZoomTransform.y;
      }
    }
  }

  if (d.children) {
    // Collapsing d: stash partner nodes' children into _children too
    d.children.forEach(c => {
      const isPartner = (c.data && c.data.type === 'partner_node') || c.type === 'partner_node';
      if (isPartner && c.children) {
        c._children = c.children;
        c.children = null;
      }
    });
    d._children = d.children;
    d.children = null;
  } else if (d._children) {
    // Expanding d: also open partner cards' immediate children row
    d.children = d._children;
    d._children = null;

    if (d.children) {
      d.children.forEach(c => {
        const isPartner = (c.data && c.data.type === 'partner_node') || c.type === 'partner_node';
        if (isPartner && c._children) {
          c.children = c._children;
          c._children = null;
        }
      });
    }
  }
  update(d);

  if (activeViewMode === "indented" && oldScreenY !== null && indentedResult && targetCardId) {
    const rebuiltCard = indentedResult.cards.find((c) => c.id === targetCardId);
    if (rebuiltCard) {
      if (isIndentedNativeScrollMode()) {
        const newScreenY = svg.node().getBoundingClientRect().top + currentZoomTransform.y + rebuiltCard.y;
        const deltaY = newScreenY - oldScreenY;
        if (Math.abs(deltaY) >= 1) {
          window.scrollBy(0, deltaY);
        }
      } else {
        const nextY = oldScreenY - rebuiltCard.y * k;
        svg.call(zoom.transform, d3.zoomIdentity.translate(currentZoomTransform.x, nextY).scale(k));
      }
    }
  }
}

function getToolbarClearance() {
  return 16;
}

function centerOnRoot(animate = true) {
  if (!root) return;
  const width = container.clientWidth || window.innerWidth || 800;
  const height = container.clientHeight || window.innerHeight || 600;
  const clearance = getToolbarClearance();

  if (activeViewMode === "indented" && indentedResult) {
    if (isIndentedNativeScrollMode()) {
      window.scrollTo({
        top: 0,
        behavior: animate && !prefersReducedMotion() ? "smooth" : "auto",
      });
      return;
    }
    const { bounds } = indentedResult;
    const scale = 1.0;
    const x = getIndentedLeftTx(width, bounds, scale);
    const y = clearance - bounds.minY * scale;
    const transform = d3.zoomIdentity.translate(x, y).scale(scale);
    if (animate && !prefersReducedMotion()) {
      svg.transition().duration(320).call(zoom.transform, transform);
    } else {
      svg.call(zoom.transform, transform);
    }
    return;
  }

  const visibleNodes = root.descendants().filter(n => n.data && !n.data.isVirtual);
  let targetX = 0;
  let topWorldY = -CARD_HEIGHT / 2 - 42;
  let initialScale = 0.85;

  if (visibleNodes.length > 0) {
    const xs = visibleNodes.map(n => n.x || 0);
    const ys = visibleNodes.map(n => n.y || 0);
    const minX = Math.min(...xs) - CARD_WIDTH / 2;
    const maxX = Math.max(...xs) + CARD_WIDTH / 2;
    const minY = Math.min(...ys) - CARD_HEIGHT / 2 - 42;
    const maxY = Math.max(...ys) + CARD_HEIGHT / 2 + 24;

    targetX = (minX + maxX) / 2;
    topWorldY = minY;

    const spanX = Math.max(CARD_WIDTH * 1.5, maxX - minX);
    const spanY = Math.max(CARD_HEIGHT * 1.5, maxY - minY);
    const availWidth = Math.max(240, width * 0.9);
    const availHeight = Math.max(220, height - clearance - 28);

    const fitScale = Math.min(availWidth / spanX, availHeight / spanY);
    initialScale = Math.max(0.35, Math.min(0.95, fitScale));
  }

  const x = width / 2 - targetX * initialScale;
  const y = clearance - topWorldY * initialScale;
  const transform = d3.zoomIdentity.translate(x, y).scale(initialScale);

  if (animate && !prefersReducedMotion()) {
    svg.transition().duration(380).call(zoom.transform, transform);
  } else {
    svg.call(zoom.transform, transform);
  }
}

// Find any member across all branches, expand path from branch founder, center camera, highlight, and optionally open drawer
function focusMemberInTree(mid, options) {
  const opts = options || {};
  const shouldOpenDrawer = opts.openDrawer !== false;
  const targetMid = Number(mid);
  if (!root || !targetMid) return;

  if (activeGenDepthFilter !== null && activeViewMode === "indented") {
    const tm = memberMap.get(targetMid);
    const tg = tm ? Number(tm.generation) : NaN;
    const matchesGen = activeGenDepthFilter >= 7 ? tg >= 7 : tg === activeGenDepthFilter;
    if (!matchesGen) {
      activeGenDepthFilter = null;
      if (typeof onClearGenFilter === "function") onClearGenFilter();
    }
  }

  function findBestNode(startNode) {
    let primaryMember = null;
    let primaryAny = null;
    let fallbackAny = null;

    function walk(n) {
      if (!n) return;
      if (n.data && n.data.memberId === targetMid) {
        if (!n.data.isBridge && n.data.type === 'member' && !primaryMember) {
          primaryMember = n;
        } else if (!n.data.isBridge && !primaryAny) {
          primaryAny = n;
        } else if (!fallbackAny) {
          fallbackAny = n;
        }
      }
      const kids = (n.children || []).concat(n._children || []);
      for (const c of kids) {
        walk(c);
      }
    }

    walk(startNode);
    return primaryMember || primaryAny || fallbackAny;
  }

  let targetNode = findBestNode(root);
  if (!targetNode && activeBranchId !== "all") {
    activeBranchId = "all";
    if (branchSwitcher) {
      branchSwitcher.querySelectorAll("[data-branch]").forEach((btn) => {
        const isAct = btn.dataset.branch === "all";
        btn.classList.toggle("active", isAct);
        btn.setAttribute("aria-pressed", isAct ? "true" : "false");
      });
    }
    root = d3.hierarchy(buildBranchHierarchy(branchRoots));
    root.x0 = 0;
    root.y0 = 0;
    memoizeCollapsedPillSummary(root);
    applyDefaultCollapse(root);
    targetNode = findBestNode(root);
  }

  if (!targetNode) {
    selectMember(targetMid);
    return;
  }

  // Expand all ancestors along the path to targetNode
  let curr = targetNode.parent;
  while (curr) {
    if (curr._children) {
      curr.children = curr._children;
      curr._children = null;
    }
    curr = curr.parent;
  }

  // Also open all sibling unions under the direct parent member (matches toggleNode behavior)
  const directParent = targetNode.parent;
  const parentMember = directParent && directParent.data && directParent.data.type === "partner_node"
    ? directParent.parent
    : directParent;
  if (parentMember && parentMember.children) {
    parentMember.children.forEach((c) => {
      const isPartner = (c.data && c.data.type === "partner_node") || c.type === "partner_node";
      if (isPartner && c._children) {
        c.children = c._children;
        c._children = null;
      }
    });
  }

  update(root, () => {
    const width = container.clientWidth || window.innerWidth || 800;
    const height = container.clientHeight || window.innerHeight || 600;
    const scale = 1.0;

    if (activeViewMode === "indented" && indentedResult) {
      const { bounds, cards } = indentedResult;
      const targetCard = cards.find(c => c.id === targetNode.data.id)
        || cards.find(c => c.memberId === targetMid)
        || cards.find(c => (c.unionChips || []).some(uc => uc.memberId === targetMid));
      const targetWorldY = targetCard ? targetCard.y : bounds.minY;
      if (isIndentedNativeScrollMode()) {
        const viewportH = window.innerHeight || 600;
        const headerEl = document.querySelector(".site-header");
        const headerH = headerEl ? headerEl.getBoundingClientRect().height : 64;
        const svgDocTop = svg.node().getBoundingClientRect().top + window.scrollY;
        const cardDocY = svgDocTop + currentZoomTransform.y + targetWorldY;
        const targetScrollY = Math.max(0, Math.round(cardDocY - Math.max(headerH + 16, viewportH * 0.28)));
        window.scrollTo({
          top: targetScrollY,
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
      } else {
        const topClear = getToolbarClearance();
        const { minY, maxY } = getIndentedYBounds(bounds, scale, height);
        const tx = getIndentedLeftTx(width, bounds, scale);
        const ty = Math.max(minY, Math.min(maxY, Math.round(Math.max(topClear + 20, height * 0.32) - targetWorldY * scale)));
        const targetTransform = d3.zoomIdentity.translate(tx, ty).scale(scale);

        if (!prefersReducedMotion()) {
          svg.transition().duration(420).call(zoom.transform, targetTransform);
        } else {
          svg.call(zoom.transform, targetTransform);
        }
      }

      nodesGroup.selectAll(".search-highlight").classed("search-highlight", false);
      nodesGroup.selectAll("g.indented-card-g")
        .filter(function () {
          const cid = this.getAttribute("data-card-id");
          return targetCard && cid === targetCard.id && targetCard.memberId === targetMid;
        })
        .classed("search-highlight", true);
      nodesGroup.selectAll("g.indented-partner-chip-g")
        .filter(function () {
          return Number(this.getAttribute("data-member-id") || 0) === targetMid;
        })
        .classed("search-highlight", true);
    } else {
      const x = width / 2 - targetNode.x * scale;
      const y = height / 2 - targetNode.y * scale;
      const targetTransform = d3.zoomIdentity.translate(x, y).scale(scale);

      if (!prefersReducedMotion()) {
        svg.transition().duration(450).call(zoom.transform, targetTransform);
      } else {
        svg.call(zoom.transform, targetTransform);
      }

      nodesGroup.selectAll(".search-highlight").classed("search-highlight", false);
      nodesGroup.selectAll("g.tree-node")
        .filter(d => d.data && d.data.id === targetNode.data.id)
        .classed("search-highlight", true);
    }

    if (searchHighlightTimer) {
      clearTimeout(searchHighlightTimer);
    }
    searchHighlightTimer = setTimeout(() => {
      nodesGroup.selectAll(".search-highlight").classed("search-highlight", false);
      searchHighlightTimer = null;
    }, 3000);

    if (shouldOpenDrawer) {
      selectMember(targetMid);
    } else {
      markSelectedMember(targetMid);
    }
  });
}

function markSelectedMember(id) {
  const numId = Number(id);
  if (!numId) return;
  selectedMemberId = numId;

  nodesGroup.selectAll(".tree-node")
    .classed("selected", d => Boolean(d.data && d.data.memberId === numId));
  nodesGroup.selectAll(".indented-card-g")
    .classed("selected", function () {
      return Number(this.getAttribute("data-member-id") || 0) === numId;
    });
  nodesGroup.selectAll(".indented-partner-chip-g")
    .classed("selected", function () {
      return Number(this.getAttribute("data-member-id") || 0) === numId;
    });
}

// Drawer Open & Selection (delegated cleanly to shared member-drawer component)
function selectMember(id) {
  const numId = Number(id);
  if (!numId) return;
  const member = memberMap.get(numId);
  if (!member) return;
  markSelectedMember(numId);

  const mode = (treeData.meta && treeData.meta.mode) || "public";
  syncHeaderMode(mode);

  populateMemberDrawer(member, {
    memberMap,
    parentsMap,
    childrenMap,
    mode,
    privacySummary: (treeData.meta && treeData.meta.privacy_summary) || null,
    onNavigateMember: focusMemberInTree,
  });
}

let resizeRaf = null;
let lastObservedContainerW = container ? container.clientWidth : 0;
function handleIndentedResize() {
  if (activeViewMode !== "indented" || !root) return;
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = null;
    lastObservedContainerW = container ? container.clientWidth : 0;
    update(root, null, true);
    if (isIndentedNativeScrollMode()) {
      return;
    }
    const vw = container.clientWidth || window.innerWidth || 800;
    const vh = container.clientHeight || window.innerHeight || 600;
    if (indentedResult) {
      const { bounds } = indentedResult;
      const k = currentZoomTransform.k || 1;
      const usableVw = Math.max(1, vw - 16);
      let tx;
      if (bounds.width * k <= usableVw - 12) {
        tx = getIndentedLeftTx(vw, bounds, k);
      } else {
        const minX = usableVw - 8 - bounds.maxX * k;
        const maxX = 8 - bounds.minX * k;
        tx = Math.max(minX, Math.min(maxX, currentZoomTransform.x));
      }
      const { minY, maxY } = getIndentedYBounds(bounds, k, vh);
      const ty = Math.max(minY, Math.min(maxY, currentZoomTransform.y));
      svg.call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
    }
  });
}
window.addEventListener("scroll", () => {
  if (isIndentedNativeScrollMode()) {
    scheduleOffscreenBranchPillsUpdate();
  }
}, { passive: true });
window.addEventListener("resize", () => {
  syncToolbarViewSwitcherPlacement();
  syncBranchEdgePosition();
  handleIndentedResize();
  if (activeViewMode !== "indented") {
    scheduleOffscreenBranchPillsUpdate();
  }
});
if (mobileIndentedMq && typeof mobileIndentedMq.addEventListener === "function") {
  mobileIndentedMq.addEventListener("change", () => {
    syncToolbarViewSwitcherPlacement();
    syncBranchEdgePosition();
    handleIndentedResize();
    if (activeViewMode !== "indented") {
      scheduleOffscreenBranchPillsUpdate();
    }
  });
}
if (typeof ResizeObserver === "function" && container) {
  const containerRo = new ResizeObserver(() => {
    const nextW = container.clientWidth || 0;
    if (nextW > 0 && nextW !== lastObservedContainerW) {
      syncBranchEdgePosition();
      handleIndentedResize();
      if (activeViewMode !== "indented") {
        lastObservedContainerW = nextW;
        scheduleOffscreenBranchPillsUpdate();
      }
    }
  });
  containerRo.observe(container);
}

svg.on("click", () => {
  closeDrawer();
});
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      startTreePage();
    }, { once: true });
  } else {
    startTreePage();
  }
}
