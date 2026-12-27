import {
  escapeHtml,
  formatMemberFullName,
  formatPartialDate,
  getInitials,
  parsePartialDate,
} from "../core/format.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { buildFamilyGraphIndex } from "../core/graph.js";
import {
  isSafeUrl,
  resolveMediaUrl,
  isProfilePhotoMedia,
  getMemberPortraitUrl,
} from "../core/media.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import {
  populateMemberDrawer,
  initDrawerEvents,
  closeMemberDrawer,
  getPersistedDrawerMemberId,
  clearPersistedDrawerState,
} from "../components/member-drawer.js";

const BATCH_SIZE = 24;
const DENSITY_STORAGE_KEY = "family_photos_density";
const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|gif|bmp|avif|tiff?|svg|heic)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|mov|webm|m4v|ogv)$/i;
const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|ogg|aac|flac)$/i;
const DOC_EXT_RE = /\.(?:pdf|docx?|xlsx?|pptx?|txt|csv)$/i;
const MEDIA_EXT_RE =
  /\.(?:jpe?g|png|webp|gif|bmp|avif|tiff?|svg|heic|pdf|mp4|mov|webm|m4v|ogv|mp3|wav|m4a|ogg|aac|flac|docx?|xlsx?|pptx?|txt|csv)$/i;
const URL_OR_PATH_RE =
  /(?:^https?:\/\/|drive\.google\.com|onedrive\.live\.com|sharepoint\.com|1drv\.ms|youtube\.com|youtu\.be|\\|(?:^|\s)(?:\/|res\/|local_media\/|[A-Za-z]:\\))/i;
const FILENAME_STEM_RE =
  /^(?:IMG|DSC|DSCF|PXL|DCIM|Screenshot|Photo|Scan|WA|VID|AUD|DOC)[-_ ]?\d+/i;

const MEDIA_TYPE_ORDER = ["photo", "video", "document", "audio"];
const MEDIA_TYPE_LABELS = {
  photo: "Photos",
  video: "Videos",
  document: "Documents",
  audio: "Audio",
};
const MEDIA_TYPE_BADGE_LABELS = {
  photo: "Photo",
  video: "Video",
  document: "Document",
  audio: "Audio",
};
const MEDIA_TYPE_SINGULAR = {
  photo: "photograph",
  video: "video",
  document: "document",
  audio: "audio recording",
};

function sanitizeCuratedText(value) {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return "";
  if (MEDIA_EXT_RE.test(s)) return "";
  if (URL_OR_PATH_RE.test(s)) return "";
  if (FILENAME_STEM_RE.test(s)) return "";
  return s;
}

function isImageUrl(url) {
  const s = typeof url === "string" ? url.trim() : "";
  if (!s) return false;
  const clean = s.split(/[?#]/)[0];
  return IMAGE_EXT_RE.test(clean);
}

function normalizeMediaType(med, rawUrl, resolved) {
  const raw = typeof med.media_type === "string" ? med.media_type.trim().toLowerCase() : "";
  if (raw === "photo" || raw === "image") return "photo";
  if (raw === "video") return "video";
  if (raw === "document" || raw === "doc" || raw === "pdf") return "document";
  if (raw === "audio") return "audio";

  const clean = String(rawUrl || "").split(/[?#]/)[0];
  if ((resolved && (resolved.isLocalVideo || resolved.provider === "youtube")) || VIDEO_EXT_RE.test(clean)) {
    return "video";
  }
  if (AUDIO_EXT_RE.test(clean)) return "audio";
  if (DOC_EXT_RE.test(clean)) return "document";
  return "photo";
}

function resolveRasterThumbnailUrl(mediaType, resolved) {
  if (!resolved) return "";
  if (mediaType === "photo") {
    return resolved.thumbnailUrl || resolved.directUrl || resolved.fullUrl || "";
  }
  if (mediaType === "video") {
    if (resolved.isLocalVideo) return "";
    if (resolved.provider === "youtube" || resolved.provider === "google_drive") {
      return resolved.thumbnailUrl || "";
    }
    return isImageUrl(resolved.thumbnailUrl) ? resolved.thumbnailUrl : "";
  }
  if (mediaType === "document") {
    if (resolved.provider === "google_drive") {
      return resolved.thumbnailUrl || "";
    }
    return isImageUrl(resolved.thumbnailUrl) ? resolved.thumbnailUrl : "";
  }
  return "";
}

function readStoredDensity() {
  if (typeof sessionStorage === "undefined") return "comfortable";
  try {
    const val = sessionStorage.getItem(DENSITY_STORAGE_KEY);
    return val === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

function writeStoredDensity(density) {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // ignore storage errors
  }
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function extractMediaCategories(med) {
  const rawList =
    med && Array.isArray(med.categories) && med.categories.length > 0
      ? med.categories
      : (med && typeof med.category === "string" && med.category.trim() ? [med.category] : []);
  const seen = new Set();
  const cats = [];
  for (const raw of rawList) {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cats.push(clean);
    }
  }
  return cats;
}

function buildMediaCatalog(data, placesMap) {
  const items = [];
  const seenKeys = new Set();

  const mediaList = Array.isArray(data.media) ? data.media : [];
  for (const med of mediaList) {
    if (!med || typeof med !== "object") continue;
    if (isProfilePhotoMedia(med)) continue;
    const rawUrl =
      typeof med.url === "string" && med.url.trim()
        ? med.url.trim()
        : (typeof med.file_path === "string" ? med.file_path.trim() : "");
    if (!rawUrl) continue;

    const resolved = resolveMediaUrl(med);
    if (!resolved) continue;

    const mediaType = resolved.mediaType || normalizeMediaType(med, rawUrl, resolved);
    const hasVisualThumbnail = Boolean(resolved.hasVisualThumbnail && resolved.thumbnailUrl);
    const thumbnailUrl = hasVisualThumbnail ? resolved.thumbnailUrl : "";
    const fullUrl = resolved.fullUrl || resolved.directUrl || resolved.thumbnailUrl || "";
    const directUrl = resolved.directUrl || "";
    const embedUrl = resolved.embedUrl || "";
    const externalPlayerUrl = resolved.externalPlayerUrl || "";
    if (!thumbnailUrl && !fullUrl && !directUrl && !embedUrl) continue;

    const idStr =
      med.id !== null && med.id !== undefined && String(med.id).trim() !== ""
        ? String(med.id).trim()
        : "";
    const numericId = idStr && Number.isFinite(Number(idStr)) ? Number(idStr) : 0;
    const dedupeKey = idStr ? `id:${idStr}` : `url:${fullUrl || embedUrl || directUrl}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const title = sanitizeCuratedText(med.title);
    const description = sanitizeCuratedText(med.description);
    const caption = title || description;
    const categories = extractMediaCategories(med);
    const category = categories[0] || "";
    const rawDateRecorded = typeof med.date_recorded === "string" ? med.date_recorded.trim() : "";
    const parsedDate = parsePartialDate(rawDateRecorded);
    const dateRecorded = formatPartialDate(rawDateRecorded);
    const decade =
      parsedDate.year !== null && !Number.isNaN(parsedDate.year)
        ? Math.floor(parsedDate.year / 10) * 10
        : null;
    const createdAt = typeof med.created_at === "string" ? med.created_at.trim() : "";

    const placeId =
      med.place_id !== null && med.place_id !== undefined && Number.isFinite(Number(med.place_id))
        ? Number(med.place_id)
        : null;
    const placeObj = placeId !== null && placesMap.has(placeId) ? placesMap.get(placeId) : null;
    const placeDisplayName =
      placeObj && typeof placeObj.display_name === "string" ? placeObj.display_name.trim() : "";
    const locationDetail =
      typeof med.location_detail === "string" ? med.location_detail.trim() : "";
    const location = typeof med.location === "string" ? med.location.trim() : "";

    const memberIds = Array.isArray(med.member_ids)
      ? Array.from(new Set(med.member_ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))))
      : [];

    const yearLabel =
      parsedDate.year !== null && !Number.isNaN(parsedDate.year)
        ? String(parsedDate.year)
        : "";
    const locationSummary = placeDisplayName || locationDetail || location;

    items.push({
      id: idStr,
      numericId,
      mediaType,
      provider: resolved.provider || "local",
      isImageAsset: Boolean(resolved.isImageAsset),
      isPdf: Boolean(resolved.isPdf),
      hasVisualThumbnail,
      thumbnailUrl,
      fullUrl,
      directUrl,
      embedUrl,
      externalPlayerUrl,
      isLocalVideo: Boolean(resolved.isLocalVideo),
      isLocalAudio: Boolean(resolved.isLocalAudio),
      isLocalPdf: Boolean(resolved.isPdf),
      title,
      description,
      caption,
      category,
      categories,
      rawDateRecorded,
      parsedDate,
      dateRecorded,
      yearLabel,
      decade,
      createdAt,
      placeId,
      placeDisplayName,
      locationDetail,
      location,
      locationSummary,
      memberIds,
    });
  }

  return items;
}

function getAvailableCategories(items) {
  const unique = new Map();
  for (const item of items) {
    const cats =
      item && Array.isArray(item.categories) && item.categories.length > 0
        ? item.categories
        : (item && typeof item.category === "string" && item.category.trim() ? [item.category.trim()] : []);
    for (const raw of cats) {
      const cat = typeof raw === "string" ? raw.trim() : "";
      if (!cat) continue;
      const norm = cat.toLowerCase();
      if (!unique.has(norm)) {
        unique.set(norm, cat);
      }
    }
  }
  return Array.from(unique.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
}

function getAvailableMediaTypes(items) {
  const counts = new Map();
  for (const item of items) {
    const t = item && item.mediaType ? item.mediaType : "photo";
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return MEDIA_TYPE_ORDER.filter((t) => (counts.get(t) || 0) > 0).map((t) => ({
    key: t,
    label: MEDIA_TYPE_LABELS[t] || t,
    count: counts.get(t) || 0,
  }));
}

function normalizeSearchText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function getAvailablePeople(items, memberMap) {
  const counts = new Map();
  for (const item of items) {
    for (const mid of item.memberIds) {
      if (!memberMap.has(mid)) continue;
      counts.set(mid, (counts.get(mid) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([id, count]) => {
      const m = memberMap.get(id);
      const displayName = m ? formatMemberFullName(m) : `Member #${id}`;
      return { id, displayName, count };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }));
}

function getAvailablePlaces(items, placesMap) {
  const counts = new Map();
  for (const item of items) {
    if (item.placeId === null || !placesMap.has(item.placeId)) continue;
    counts.set(item.placeId, (counts.get(item.placeId) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([placeId, count]) => {
      const place = placesMap.get(placeId);
      const displayName =
        place && typeof place.display_name === "string" ? place.display_name.trim() : "";
      return { id: placeId, displayName, count };
    })
    .filter((entry) => Boolean(entry.displayName))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }));
}

function getAvailableDecades(items) {
  const counts = new Map();
  for (const item of items) {
    if (item.decade === null) continue;
    counts.set(item.decade, (counts.get(item.decade) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([decade, count]) => ({ decade, label: `${decade}s`, count }))
    .sort((a, b) => b.decade - a.decade);
}

function compareByDate(a, b, descending) {
  const pa = a.parsedDate || { year: null, month: null, day: null };
  const pb = b.parsedDate || { year: null, month: null, day: null };
  const hasA = pa.year !== null && !Number.isNaN(pa.year);
  const hasB = pb.year !== null && !Number.isNaN(pb.year);
  // Undated items always last on chronological sorts
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (hasA && hasB) {
    const dir = descending ? -1 : 1;
    if (pa.year !== pb.year) return (pa.year - pb.year) * dir;
    const ma = pa.month !== null ? pa.month : 0;
    const mb = pb.month !== null ? pb.month : 0;
    if (ma !== mb) return (ma - mb) * dir;
    const da = pa.day !== null ? pa.day : 0;
    const db = pb.day !== null ? pb.day : 0;
    if (da !== db) return (da - db) * dir;
  }
  return descending ? b.numericId - a.numericId : a.numericId - b.numericId;
}

function sortMediaItems(items, sortMode) {
  const copy = items.slice();
  if (sortMode === "oldest") {
    copy.sort((a, b) => compareByDate(a, b, false));
  } else if (sortMode === "recent") {
    copy.sort((a, b) => {
      if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
        return b.createdAt.localeCompare(a.createdAt);
      }
      if (Boolean(a.createdAt) !== Boolean(b.createdAt)) {
        return a.createdAt ? -1 : 1;
      }
      return b.numericId - a.numericId;
    });
  } else {
    copy.sort((a, b) => compareByDate(a, b, true));
  }
  return copy;
}

function createMediaIconSvg(type, size = 14) {
  if (type === "photo") {
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>` +
      `<circle cx="8.5" cy="8.5" r="1.5"></circle>` +
      `<polyline points="21 15 16 10 5 21"></polyline>` +
      `</svg>`
    );
  }
  if (type === "video") {
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
      `<polygon points="7 5 19 12 7 19 7 5"></polygon>` +
      `</svg>`
    );
  }
  if (type === "audio") {
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">` +
      `<line x1="4" y1="10" x2="4" y2="14"></line>` +
      `<line x1="8" y1="7" x2="8" y2="17"></line>` +
      `<line x1="12" y1="4" x2="12" y2="20"></line>` +
      `<line x1="16" y1="7" x2="16" y2="17"></line>` +
      `<line x1="20" y1="10" x2="20" y2="14"></line>` +
      `</svg>`
    );
  }
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>` +
    `<polyline points="14 2 14 8 20 8"></polyline>` +
    `<line x1="8" y1="13" x2="16" y2="13"></line>` +
    `<line x1="8" y1="17" x2="13" y2="17"></line>` +
    `</svg>`
  );
}

function createWaveformBannerSvg(className = "photo-audio-waveform") {
  const heights = [10, 18, 12, 26, 34, 20, 14, 30, 40, 24, 16, 32, 42, 28, 18, 36, 22, 14, 28, 38, 20, 14, 24, 16, 10];
  const bars = heights
    .map((h, i) => {
      const x = 6 + i * 9.5;
      const y = (46 - h) / 2;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="4" height="${h}" rx="2"></rect>`;
    })
    .join("");
  return `<svg class="${className}" viewBox="0 0 246 46" fill="currentColor" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`;
}

function initPhotosPage() {
  const gridEl = document.getElementById("photos-grid");
  const statusEl = document.getElementById("photos-status");
  const countEl = document.getElementById("photo-count");
  const personInputEl = document.getElementById("photo-person-input");
  const personClearBtn = document.getElementById("photo-person-clear");
  const personSelectEl = document.getElementById("photo-person-select");
  const placeSelectEl = document.getElementById("photo-place-select");
  const decadeSelectEl = document.getElementById("photo-decade-select");
  const categorySelectEl = document.getElementById("photo-category-select");
  const typeSelectEl = document.getElementById("photo-type-select");
  const sortSelectEl = document.getElementById("photo-sort-select");
  const toolbarSelects = [
    personSelectEl,
    placeSelectEl,
    decadeSelectEl,
    categorySelectEl,
    typeSelectEl,
    sortSelectEl,
  ].filter(Boolean);
  const activeFiltersEl = document.getElementById("photos-active-filters");
  const densityBtns = Array.from(document.querySelectorAll(".photos-density-btn"));
  const loadMoreWrap = document.getElementById("photos-load-more");
  const loadMoreBtn = document.getElementById("btn-load-more-photos");
  const sentinelEl = document.getElementById("photos-sentinel");

  const lightboxEl = document.getElementById("photo-lightbox");
  const lightboxCounterEl = document.getElementById("lightbox-counter");
  const lightboxTypeBadgeEl = document.getElementById("lightbox-type-badge");
  const lightboxCategoryEl = document.getElementById("lightbox-category");
  const lightboxCaptionEl = document.getElementById("lightbox-caption");
  const lightboxOpenPlayerEl = document.getElementById("lightbox-open-player");
  const lightboxSlideshowBtn = document.getElementById("lightbox-slideshow");
  const lightboxCopyLinkBtn = document.getElementById("lightbox-copy-link");
  const lightboxCloseBtn = document.getElementById("lightbox-close");
  const lightboxLiveStatusEl = document.getElementById("lightbox-live-status");
  const lightboxStageEl = document.getElementById("lightbox-stage");
  const lightboxViewportEl = document.getElementById("lightbox-viewport");
  const lightboxPrevBtn = document.getElementById("lightbox-prev");
  const lightboxNextBtn = document.getElementById("lightbox-next");
  const lightboxImgEl = document.getElementById("lightbox-img");
  const lightboxMediaEmbedEl = document.getElementById("lightbox-media-embed");
  const lightboxErrorEl = document.getElementById("lightbox-error");
  const lightboxErrorTextEl = document.getElementById("lightbox-error-text");
  const lightboxMetaEl = document.getElementById("lightbox-meta");
  const lightboxMetaHeaderEl = document.getElementById("lightbox-meta-header");
  const lightboxMetaTitleEl = document.getElementById("lightbox-meta-title");
  const lightboxMetaCategoriesEl = document.getElementById("lightbox-meta-categories");
  const lightboxDescriptionEl = document.getElementById("lightbox-description");
  const lightboxFactsEl = document.getElementById("lightbox-facts");
  const lightboxMembersEl = document.getElementById("lightbox-members");
  const lightboxFilmstripEl = document.getElementById("lightbox-filmstrip");

  let allPhotos = [];
  let availableTypes = [];
  let availableCategories = [];
  let availablePeople = [];
  let availablePlaces = [];
  let availableDecades = [];
  let filteredPhotos = [];
  let renderedCount = 0;

  let activeQuery = "";
  let activeMemberId = null;
  let activePlaceId = null;
  let activeType = "all";
  let activeCategory = "all";
  let activeDecade = "all";
  let activeSort = "newest";

  let activeIndex = -1;
  let imgScale = 1;
  let imgTx = 0;
  let imgTy = 0;
  let pinchStartDist = null;
  let pinchStartScale = 1;
  let pinchLastMidX = null;
  let pinchLastMidY = null;
  let didPinch = false;
  let panStartX = null;
  let panStartY = null;
  let panOriginTx = 0;
  let panOriginTy = 0;
  let isMousePanning = false;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let tapStartX = null;
  let tapStartY = null;
  let touchMoved = false;
  let lastTriggerEl = null;
  let lastOpenedViaKeyboard = false;
  let lightboxHistoryPushed = false;
  let lightboxHistoryNavMode = null;
  let pendingAfterHistoryUnwind = null;
  let copyFeedbackTimer = null;
  let zoomAnimTimer = null;
  let slideshowTimer = null;
  let touchStartX = null;
  let touchStartY = null;
  let intersectionObserver = null;

  let dataMode = "public";
  let dataPrivacySummary = null;
  let currentDrawerMemberId = null;
  let memberMap = new Map();
  let parentsMap = new Map();
  let childrenMap = new Map();
  let mediaMap = new Map();
  let placesMap = new Map();

  function hasActiveFilters() {
    return (
      Boolean(activeQuery) ||
      activeMemberId !== null ||
      activePlaceId !== null ||
      activeType !== "all" ||
      activeCategory !== "all" ||
      activeDecade !== "all"
    );
  }

  function setDensity(density) {
    const mode = density === "compact" ? "compact" : "comfortable";
    gridEl.dataset.density = mode;
    densityBtns.forEach((btn) => {
      const isActive = btn.dataset.density === mode;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
    writeStoredDensity(mode);
  }

  function getAccessibleLabel(item, index) {
    if (item && item.caption) return item.caption;
    const noun = item && MEDIA_TYPE_SINGULAR[item.mediaType] ? MEDIA_TYPE_SINGULAR[item.mediaType] : "media item";
    return `Family ${noun} ${index + 1}`;
  }

  function setStatus(title, subtitle) {
    statusEl.className = "ui-card photos-empty";
    statusEl.hidden = false;
    gridEl.hidden = true;
    loadMoreWrap.hidden = true;
    gridEl.innerHTML = "";
    statusEl.innerHTML =
      `<p class="photos-empty-title">${escapeHtml(title)}</p>` +
      (subtitle ? `<p class="photos-empty-sub">${escapeHtml(subtitle)}</p>` : "");
  }

  function getSearchPlaceholderNoun(count) {
    if (activeType === "video") return count === 1 ? "video" : "videos";
    if (activeType === "document") return count === 1 ? "document" : "documents";
    if (activeType === "audio") return count === 1 ? "audio item" : "audio items";
    if (availableTypes.length > 1 && activeType === "all") return count === 1 ? "item" : "items";
    return count === 1 ? "photograph" : "photographs";
  }

  function updateCountLabel(searchableCount = allPhotos.length) {
    const shown = filteredPhotos.length;
    const total = allPhotos.length;
    const hasMixedTypes = availableTypes.length > 1;
    const pluralNoun = hasMixedTypes ? "items" : "photographs";
    if (personInputEl) {
      const searchNoun = getSearchPlaceholderNoun(searchableCount);
      personInputEl.placeholder = searchableCount > 0
        ? `Search ${searchableCount} ${searchNoun}...`
        : `Search ${searchNoun}...`;
    }
    if (total === 0) {
      countEl.hidden = false;
      countEl.textContent = `0 ${pluralNoun}`;
      return;
    }
    if (hasActiveFilters() && (shown !== total || Boolean(activeQuery))) {
      countEl.hidden = false;
      countEl.textContent = `${shown} of ${total} ${pluralNoun}`;
      return;
    }
    countEl.hidden = true;
    countEl.textContent = "";
  }

  function syncUrlParams() {
    if (typeof window === "undefined" || !window.history || typeof window.history.replaceState !== "function") {
      return;
    }
    try {
      const url = new URL(window.location.href);
      if (activeMemberId !== null) {
        url.searchParams.set("member", String(activeMemberId));
      } else {
        url.searchParams.delete("member");
      }

      if (activePlaceId !== null) {
        url.searchParams.set("place", String(activePlaceId));
      } else {
        url.searchParams.delete("place");
      }

      if (activeType !== "all") {
        url.searchParams.set("type", activeType);
      } else {
        url.searchParams.delete("type");
      }

      if (activeCategory !== "all") {
        const displayCat =
          availableCategories.find((c) => c.toLowerCase() === activeCategory) || activeCategory;
        url.searchParams.set("category", displayCat);
      } else {
        url.searchParams.delete("category");
      }

      if (activeDecade !== "all") {
        url.searchParams.set("decade", `${activeDecade}s`);
      } else {
        url.searchParams.delete("decade");
      }

      if (activeSort !== "newest") {
        url.searchParams.set("sort", activeSort);
      } else {
        url.searchParams.delete("sort");
      }

      const activeItem =
        !lightboxEl.hidden && activeIndex >= 0 && filteredPhotos[activeIndex]
          ? filteredPhotos[activeIndex]
          : null;
      url.searchParams.delete("photo");
      if (activeItem && activeItem.id) {
        url.searchParams.set("media", activeItem.id);
      } else {
        url.searchParams.delete("media");
      }

      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      // ignore history errors
    }
  }

  function updateLoadMoreVisibility() {
    const hasMore = renderedCount < filteredPhotos.length;
    loadMoreWrap.hidden = !hasMore;
    if (hasMore && loadMoreBtn) {
      const remaining = filteredPhotos.length - renderedCount;
      const noun = availableTypes.length > 1 ? "items" : "photographs";
      loadMoreBtn.textContent = `Load more ${noun} (${remaining} remaining)`;
    }
    if (intersectionObserver) {
      intersectionObserver.disconnect();
      if (hasMore && sentinelEl) {
        intersectionObserver.observe(sentinelEl);
      }
    }
  }

  function createDocumentPosterEl(item, isFallback = false) {
    const poster = document.createElement("div");
    poster.className = isFallback
      ? "photo-thumb-fallback photo-thumb-poster is-document"
      : "photo-thumb-poster is-document";
    poster.setAttribute("aria-hidden", "true");

    const iconWrap = document.createElement("span");
    iconWrap.className = "photo-doc-poster-icon";
    iconWrap.innerHTML = createMediaIconSvg("document", 26);
    poster.appendChild(iconWrap);

    const titleEl = document.createElement("span");
    titleEl.className = "photo-doc-poster-title";
    titleEl.textContent = item.title || "Family Document";
    poster.appendChild(titleEl);

    const subText = [item.dateRecorded || item.yearLabel, item.locationSummary]
      .filter(Boolean)
      .join(" · ");
    if (subText) {
      const metaEl = document.createElement("span");
      metaEl.className = "photo-doc-poster-meta";
      metaEl.textContent = subText;
      poster.appendChild(metaEl);
    }
    return poster;
  }

  function createAudioPosterEl(item) {
    const poster = document.createElement("div");
    poster.className = "photo-thumb-poster is-audio";
    poster.setAttribute("aria-hidden", "true");

    const waveWrap = document.createElement("div");
    waveWrap.className = "photo-audio-poster-wave";
    waveWrap.innerHTML = createWaveformBannerSvg("photo-audio-waveform");
    poster.appendChild(waveWrap);

    const playBtn = document.createElement("span");
    playBtn.className = "photo-audio-play-icon";
    playBtn.innerHTML = createMediaIconSvg("video", 16);
    poster.appendChild(playBtn);

    const textWrap = document.createElement("div");
    textWrap.className = "photo-audio-poster-text";

    const titleEl = document.createElement("span");
    titleEl.className = "photo-audio-poster-title";
    titleEl.textContent = item.title || "Family Audio Recording";
    textWrap.appendChild(titleEl);

    const taggedCount = Array.isArray(item.memberIds) ? item.memberIds.length : 0;
    const subParts = [];
    if (item.dateRecorded) subParts.push(item.dateRecorded);
    if (taggedCount > 0) subParts.push(`${taggedCount} tagged`);
    if (subParts.length > 0) {
      const metaEl = document.createElement("span");
      metaEl.className = "photo-audio-poster-meta";
      metaEl.textContent = subParts.join(" · ");
      textWrap.appendChild(metaEl);
    }

    poster.appendChild(textWrap);
    return poster;
  }

  function createMediaCard(item, idx) {
    const label = getAccessibleLabel(item, idx);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "photo-card";
    btn.dataset.photoIdx = String(idx);
    btn.dataset.mediaType = item.mediaType;
    if (item.id) btn.dataset.photoId = item.id;
    btn.setAttribute("aria-label", `Open ${label}`);

    const wrap = document.createElement("div");
    wrap.className = "photo-thumb-wrap";

    const hasRasterThumb =
      item.mediaType !== "audio" && Boolean(item.hasVisualThumbnail && item.thumbnailUrl);

    if (item.mediaType === "audio") {
      wrap.classList.add("is-loaded");
      wrap.appendChild(createAudioPosterEl(item));
    } else if (hasRasterThumb) {
      const img = document.createElement("img");
      img.className = "photo-thumb";
      img.src = item.thumbnailUrl;
      img.alt = label;
      img.loading = "lazy";
      img.decoding = "async";

      const markLoaded = () => wrap.classList.add("is-loaded");
      img.addEventListener("load", markLoaded, { once: true });
      img.addEventListener(
        "error",
        () => {
          wrap.classList.remove("is-loaded");
          wrap.classList.add("is-broken");
        },
        { once: true }
      );
      if (img.complete && img.naturalWidth > 0) {
        markLoaded();
      }

      if (item.mediaType === "document") {
        const sheet = document.createElement("div");
        sheet.className = "photo-doc-sheet";
        sheet.appendChild(img);
        wrap.appendChild(sheet);
        wrap.appendChild(createDocumentPosterEl(item, true));
      } else {
        const fallback = document.createElement("div");
        if (item.mediaType === "video") {
          fallback.className = "photo-thumb-fallback photo-thumb-poster is-video";
          fallback.setAttribute("aria-hidden", "true");
        } else {
          fallback.className = "photo-thumb-fallback";
          fallback.setAttribute("aria-hidden", "true");
          fallback.innerHTML =
            `${createMediaIconSvg("photo", 24)}<span>Photo unavailable</span>`;
        }
        wrap.appendChild(img);
        wrap.appendChild(fallback);
      }
    } else {
      wrap.classList.add("is-loaded");
      if (item.mediaType === "document") {
        wrap.appendChild(createDocumentPosterEl(item, false));
      } else {
        const poster = document.createElement("div");
        poster.className =
          item.mediaType === "video" ? "photo-thumb-poster is-video" : "photo-thumb-poster";
        poster.setAttribute("aria-hidden", "true");
        wrap.appendChild(poster);
      }
    }

    if (item.mediaType === "video") {
      const playBadge = document.createElement("span");
      playBadge.className = "photo-card-play-badge";
      playBadge.setAttribute("aria-hidden", "true");
      playBadge.innerHTML = createMediaIconSvg("video", 18);
      wrap.appendChild(playBadge);
    }

    const typeBadge = document.createElement("span");
    typeBadge.className = `photo-card-type-badge is-${item.mediaType}`;
    typeBadge.setAttribute("aria-hidden", "true");
    typeBadge.innerHTML = createMediaIconSvg(item.mediaType, 11);
    wrap.appendChild(typeBadge);

    const itemCats =
      Array.isArray(item.categories) && item.categories.length > 0
        ? item.categories
        : (item.category ? [item.category] : []);
    const showCategoryPill =
      itemCats.length > 1 ||
      (itemCats.length === 1 && (itemCats[0] !== "General" || availableCategories.length > 1));
    if (showCategoryPill) {
      if (itemCats.length === 1) {
        const catBadge = document.createElement("span");
        catBadge.className = "photo-card-category";
        catBadge.textContent = itemCats[0];
        wrap.appendChild(catBadge);
      } else {
        const catGroup = document.createElement("div");
        catGroup.className = "photo-card-categories";
        for (const cat of itemCats) {
          const catBadge = document.createElement("span");
          catBadge.className = "photo-card-category";
          catBadge.textContent = cat;
          catGroup.appendChild(catBadge);
        }
        wrap.appendChild(catGroup);
      }
    }

    btn.appendChild(wrap);
    return btn;
  }

  function appendNextBatch() {
    if (renderedCount >= filteredPhotos.length) {
      updateLoadMoreVisibility();
      return;
    }
    const end = Math.min(renderedCount + BATCH_SIZE, filteredPhotos.length);
    const frag = document.createDocumentFragment();
    for (let i = renderedCount; i < end; i++) {
      frag.appendChild(createMediaCard(filteredPhotos[i], i));
    }
    gridEl.appendChild(frag);
    renderedCount = end;
    updateLoadMoreVisibility();
  }

  function syncTypeSelect() {
    availableTypes = getAvailableMediaTypes(allPhotos);
    if (!typeSelectEl) return;

    const counts = { photo: 0, video: 0, document: 0, audio: 0 };
    for (const item of allPhotos) {
      const t = item && item.mediaType ? item.mediaType : "photo";
      if (t in counts) counts[t] += 1;
    }

    const total = allPhotos.length;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = total > 0 ? `All Types (${total})` : "All Types";
    frag.appendChild(allOpt);

    for (const t of MEDIA_TYPE_ORDER) {
      const opt = document.createElement("option");
      opt.value = t;
      const baseLabel = MEDIA_TYPE_LABELS[t] || t;
      opt.textContent = total > 0 ? `${baseLabel} (${counts[t]})` : baseLabel;
      frag.appendChild(opt);
    }

    typeSelectEl.innerHTML = "";
    typeSelectEl.appendChild(frag);
    typeSelectEl.value = MEDIA_TYPE_ORDER.includes(activeType) ? activeType : "all";
  }

  function sizeSelectToDefaultOption(selectEl) {
    if (!selectEl || !selectEl.options || selectEl.options.length === 0) return;
    const defaultText = (selectEl.options[0].textContent || "").trim();
    if (!defaultText) return;

    const probe = document.createElement("select");
    probe.className = selectEl.className;
    probe.setAttribute("aria-hidden", "true");
    probe.tabIndex = -1;
    probe.style.position = "absolute";
    probe.style.left = "0";
    probe.style.top = "0";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.width = "auto";
    probe.style.maxWidth = "none";
    probe.style.minWidth = "0";

    const opt = document.createElement("option");
    opt.textContent = defaultText;
    probe.appendChild(opt);

    const parent = selectEl.parentNode || document.body;
    parent.appendChild(probe);
    const width = Math.ceil(probe.getBoundingClientRect().width);
    probe.remove();

    if (width > 0) {
      selectEl.style.setProperty("--photos-select-w", `${width}px`);
    }
  }

  function sizeToolbarSelects() {
    toolbarSelects.forEach(sizeSelectToDefaultOption);
  }

  function renderCategorySelect() {
    availableCategories = getAvailableCategories(allPhotos);
    if (!categorySelectEl) return;
    const shouldShow =
      availableCategories.length > 1 ||
      (availableCategories.length === 1 && availableCategories[0] !== "General");
    if (!shouldShow) {
      categorySelectEl.hidden = true;
      categorySelectEl.innerHTML = `<option value="all">All Categories</option>`;
      return;
    }
    categorySelectEl.hidden = false;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All Categories";
    frag.appendChild(allOpt);

    for (const cat of availableCategories) {
      const opt = document.createElement("option");
      opt.value = cat.toLowerCase();
      opt.textContent = cat;
      frag.appendChild(opt);
    }
    categorySelectEl.innerHTML = "";
    categorySelectEl.appendChild(frag);
    categorySelectEl.value = activeCategory !== "all" ? activeCategory : "all";
  }

  function renderPersonSelect() {
    availablePeople = getAvailablePeople(allPhotos, memberMap);
    if (!personSelectEl) return;
    if (availablePeople.length === 0) {
      personSelectEl.hidden = true;
      personSelectEl.innerHTML = `<option value="all">All People</option>`;
      return;
    }
    personSelectEl.hidden = false;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All People";
    frag.appendChild(allOpt);

    for (const p of availablePeople) {
      const opt = document.createElement("option");
      opt.value = String(p.id);
      opt.textContent = `${p.displayName} (${p.count})`;
      frag.appendChild(opt);
    }
    personSelectEl.innerHTML = "";
    personSelectEl.appendChild(frag);
    personSelectEl.value = activeMemberId !== null ? String(activeMemberId) : "all";
  }

  function renderPlaceSelect() {
    availablePlaces = getAvailablePlaces(allPhotos, placesMap);
    if (!placeSelectEl) return;
    if (availablePlaces.length === 0) {
      placeSelectEl.hidden = true;
      placeSelectEl.innerHTML = `<option value="all">All Places</option>`;
      return;
    }
    placeSelectEl.hidden = false;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All Places";
    frag.appendChild(allOpt);

    for (const p of availablePlaces) {
      const opt = document.createElement("option");
      opt.value = String(p.id);
      opt.textContent = `${p.displayName} (${p.count})`;
      frag.appendChild(opt);
    }
    placeSelectEl.innerHTML = "";
    placeSelectEl.appendChild(frag);
    placeSelectEl.value = activePlaceId !== null ? String(activePlaceId) : "all";
  }

  function renderDecadeSelect() {
    availableDecades = getAvailableDecades(allPhotos);
    if (!decadeSelectEl) return;
    if (availableDecades.length === 0) {
      decadeSelectEl.hidden = true;
      decadeSelectEl.innerHTML = `<option value="all">All Decades</option>`;
      return;
    }
    decadeSelectEl.hidden = false;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All Decades";
    frag.appendChild(allOpt);

    for (const d of availableDecades) {
      const opt = document.createElement("option");
      opt.value = String(d.decade);
      opt.textContent = `${d.label} (${d.count})`;
      frag.appendChild(opt);
    }
    decadeSelectEl.innerHTML = "";
    decadeSelectEl.appendChild(frag);
    decadeSelectEl.value = activeDecade !== "all" ? String(activeDecade) : "all";
  }

  function renderActiveFilterChips() {
    if (!activeFiltersEl) return;
    const chips = [];

    if (activeQuery) {
      chips.push({ filter: "query", label: `Search: ${activeQuery}` });
    }
    if (activeMemberId !== null) {
      const m = memberMap.get(activeMemberId);
      const name = m ? formatMemberFullName(m) : `Member #${activeMemberId}`;
      chips.push({ filter: "member", label: `Person: ${name}` });
    }
    if (activePlaceId !== null) {
      const p = placesMap.get(activePlaceId);
      const name = p && p.display_name ? p.display_name : `Place #${activePlaceId}`;
      chips.push({ filter: "place", label: `Place: ${name}` });
    }
    if (activeType !== "all") {
      chips.push({
        filter: "type",
        label: `Type: ${MEDIA_TYPE_LABELS[activeType] || activeType}`,
      });
    }
    if (activeCategory !== "all") {
      const catLabel =
        availableCategories.find((c) => c.toLowerCase() === activeCategory) || activeCategory;
      chips.push({ filter: "category", label: `Category: ${catLabel}` });
    }
    if (activeDecade !== "all") {
      chips.push({ filter: "decade", label: `Decade: ${activeDecade}s` });
    }

    if (chips.length === 0) {
      activeFiltersEl.hidden = true;
      activeFiltersEl.innerHTML = "";
      return;
    }

    const frag = document.createDocumentFragment();
    for (const chip of chips) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "photos-filter-chip";
      btn.dataset.clearFilter = chip.filter;
      btn.setAttribute("aria-label", `Remove ${chip.label} filter`);
      const textSpan = document.createElement("span");
      textSpan.textContent = chip.label;
      const xSpan = document.createElement("span");
      xSpan.className = "photos-filter-chip-x";
      xSpan.setAttribute("aria-hidden", "true");
      xSpan.textContent = "×";
      btn.appendChild(textSpan);
      btn.appendChild(xSpan);
      frag.appendChild(btn);
    }

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "btn-reset-filters";
    resetBtn.className = "ui-btn photos-reset-btn";
    resetBtn.textContent = "Reset Filters";
    frag.appendChild(resetBtn);

    activeFiltersEl.innerHTML = "";
    activeFiltersEl.appendChild(frag);
    activeFiltersEl.hidden = false;
  }

  function syncPersonInputUi() {
    if (personSelectEl) {
      personSelectEl.value = activeMemberId !== null ? String(activeMemberId) : "all";
    }
    if (personInputEl && personClearBtn) {
      personClearBtn.classList.toggle("visible", Boolean(personInputEl.value.length > 0));
    }
  }

  function resetAllFilters(opts = {}) {
    activeQuery = "";
    activeMemberId = null;
    activePlaceId = null;
    activeType = "all";
    activeCategory = "all";
    activeDecade = "all";
    if (personInputEl) personInputEl.value = "";
    syncPersonInputUi();
    if (placeSelectEl) placeSelectEl.value = "all";
    if (decadeSelectEl) decadeSelectEl.value = "all";
    if (categorySelectEl) categorySelectEl.value = "all";
    syncTypeSelect();
    applyFilters(opts);
  }

  function matchesNonQueryFilters(item) {
    if (activeMemberId !== null && !item.memberIds.includes(activeMemberId)) {
      return false;
    }
    if (activePlaceId !== null && item.placeId !== activePlaceId) {
      return false;
    }
    if (activeType !== "all" && item.mediaType !== activeType) {
      return false;
    }
    if (activeCategory !== "all") {
      const itemCats =
        Array.isArray(item.categories) && item.categories.length > 0
          ? item.categories
          : (item.category ? [item.category] : []);
      if (!itemCats.some((c) => c.toLowerCase() === activeCategory)) {
        return false;
      }
    }
    if (activeDecade !== "all" && item.decade !== activeDecade) {
      return false;
    }
    return true;
  }

  function applyFilters(opts = {}) {
    const normQuery = normalizeSearchText(activeQuery);
    const searchableItems = allPhotos.filter(matchesNonQueryFilters);
    const matched = normQuery
      ? searchableItems.filter((item) => {
          const itemCats =
            Array.isArray(item.categories) && item.categories.length > 0
              ? item.categories
              : (item.category ? [item.category] : []);
          const parts = [
            item.title,
            item.caption,
            item.description,
            ...itemCats,
            item.placeDisplayName,
            item.locationDetail,
            item.location,
            item.dateRecorded,
          ];
          for (const mid of item.memberIds) {
            const m = memberMap.get(mid);
            if (m) parts.push(formatMemberFullName(m));
          }
          const haystack = normalizeSearchText(parts.filter(Boolean).join(" "));
          return haystack.includes(normQuery);
        })
      : searchableItems;

    filteredPhotos = sortMediaItems(matched, activeSort);
    renderedCount = 0;
    updateCountLabel(searchableItems.length);
    renderActiveFilterChips();
    buildFilmstrip();
    if (!opts.skipUrlSync) {
      syncUrlParams();
    }

    if (!allPhotos.length) {
      setStatus("No photos yet", "");
      return;
    }
    if (!filteredPhotos.length) {
      setStatus("No matching media", "");
      return;
    }

    statusEl.hidden = true;
    gridEl.hidden = false;
    gridEl.innerHTML = "";
    appendNextBatch();
  }

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;

  function setZoomTransition(enabled) {
    if (zoomAnimTimer) {
      clearTimeout(zoomAnimTimer);
      zoomAnimTimer = null;
    }
    if (!enabled || prefersReducedMotion()) {
      lightboxImgEl.classList.remove("is-animating-zoom");
      return;
    }
    lightboxImgEl.classList.add("is-animating-zoom");
    zoomAnimTimer = setTimeout(() => {
      lightboxImgEl.classList.remove("is-animating-zoom");
      zoomAnimTimer = null;
    }, 220);
  }

  function applyTransform() {
    imgScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, imgScale));
    if (imgScale <= 1.01) {
      imgScale = 1;
      imgTx = 0;
      imgTy = 0;
    } else if (lightboxViewportEl && lightboxImgEl) {
      const maxTx = Math.max(
        0,
        (lightboxImgEl.clientWidth * imgScale - lightboxViewportEl.clientWidth) / 2
      );
      const maxTy = Math.max(
        0,
        (lightboxImgEl.clientHeight * imgScale - lightboxViewportEl.clientHeight) / 2
      );
      imgTx = Math.max(-maxTx, Math.min(maxTx, imgTx));
      imgTy = Math.max(-maxTy, Math.min(maxTy, imgTy));
    }
    lightboxImgEl.style.transform =
      imgScale > 1 ? `translate(${imgTx}px, ${imgTy}px) scale(${imgScale})` : "";
    lightboxStageEl.classList.toggle("is-zoomed", imgScale > 1);
  }

  function zoomToScale(nextScale, clientX, clientY, animate = false) {
    if (lightboxEl.hidden || lightboxImgEl.hidden) return;
    setZoomTransition(animate);
    const targetScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextScale));
    if (targetScale <= 1.01) {
      imgScale = 1;
      imgTx = 0;
      imgTy = 0;
      applyTransform();
      return;
    }
    if (Number.isFinite(clientX) && Number.isFinite(clientY) && lightboxViewportEl) {
      const rect = lightboxViewportEl.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const ratio = targetScale / imgScale;
      imgTx = dx - (dx - imgTx) * ratio;
      imgTy = dy - (dy - imgTy) * ratio;
    }
    imgScale = targetScale;
    applyTransform();
  }

  function resetZoom(animate = false) {
    setZoomTransition(animate);
    imgScale = 1;
    imgTx = 0;
    imgTy = 0;
    pinchStartDist = null;
    pinchLastMidX = null;
    pinchLastMidY = null;
    panStartX = null;
    panStartY = null;
    isMousePanning = false;
    lightboxStageEl.classList.remove("is-panning");
    applyTransform();
  }

  function buildCopyLinkUrl(item) {
    const base = `${window.location.origin}${window.location.pathname}`;
    if (item && item.id) {
      return `${base}?media=${encodeURIComponent(item.id)}`;
    }
    return base;
  }

  function toggleZoom(clientX, clientY) {
    if (lightboxEl.hidden || lightboxImgEl.hidden) return;
    if (imgScale > 1) {
      resetZoom(true);
    } else {
      zoomToScale(2, clientX, clientY, true);
    }
  }

  const SLIDESHOW_INTERVAL_MS = 4500;

  function stopSlideshow() {
    if (slideshowTimer) {
      clearInterval(slideshowTimer);
      slideshowTimer = null;
    }
    if (lightboxSlideshowBtn) {
      lightboxSlideshowBtn.setAttribute("aria-pressed", "false");
      lightboxSlideshowBtn.textContent = "Slideshow";
      lightboxSlideshowBtn.setAttribute("aria-label", "Start slideshow");
    }
  }

  function startSlideshow() {
    if (lightboxEl.hidden || filteredPhotos.length <= 1) return;
    stopSlideshow();
    if (lightboxSlideshowBtn) {
      lightboxSlideshowBtn.setAttribute("aria-pressed", "true");
      lightboxSlideshowBtn.textContent = "Pause";
      lightboxSlideshowBtn.setAttribute("aria-label", "Pause slideshow");
    }
    slideshowTimer = setInterval(() => {
      if (lightboxEl.hidden || isMemberDrawerOpen() || filteredPhotos.length <= 1) {
        stopSlideshow();
        return;
      }
      showLightboxItem(activeIndex + 1);
    }, SLIDESHOW_INTERVAL_MS);
  }

  function toggleSlideshow() {
    if (slideshowTimer) {
      stopSlideshow();
    } else {
      startSlideshow();
    }
  }

  function clearLightboxEmbed() {
    if (lightboxOpenPlayerEl) {
      lightboxOpenPlayerEl.hidden = true;
      lightboxOpenPlayerEl.removeAttribute("href");
      lightboxOpenPlayerEl.textContent = "Open Source";
    }
    if (!lightboxMediaEmbedEl) return;
    lightboxMediaEmbedEl.querySelectorAll("video, audio").forEach((mediaEl) => {
      try {
        mediaEl.pause();
        mediaEl.currentTime = 0;
      } catch {
        // ignore media reset errors
      }
      mediaEl.removeAttribute("src");
      try {
        mediaEl.load();
      } catch {
        // ignore load errors
      }
    });
    lightboxMediaEmbedEl.querySelectorAll("iframe").forEach((frame) => {
      frame.src = "about:blank";
    });
    lightboxMediaEmbedEl.innerHTML = "";
    lightboxMediaEmbedEl.hidden = true;
  }

  function showLightboxError(message) {
    clearLightboxEmbed();
    resetZoom(false);
    lightboxImgEl.hidden = true;
    lightboxImgEl.classList.remove("is-document-mat");
    lightboxImgEl.removeAttribute("src");
    if (lightboxErrorTextEl) {
      lightboxErrorTextEl.textContent = message || "Media unavailable";
    }
    lightboxErrorEl.hidden = false;
  }

  function buildFilmstrip() {
    if (filteredPhotos.length <= 1) {
      lightboxFilmstripEl.hidden = true;
      lightboxFilmstripEl.innerHTML = "";
      return;
    }
    const frag = document.createDocumentFragment();
    filteredPhotos.forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "photo-filmstrip-item";
      btn.dataset.filmIdx = String(idx);
      btn.dataset.mediaType = item.mediaType;
      btn.setAttribute("aria-label", `View ${getAccessibleLabel(item, idx)}`);

      const createMiniTile = () => {
        const tile = document.createElement("span");
        tile.className = `photo-filmstrip-tile is-${item.mediaType}`;
        tile.setAttribute("aria-hidden", "true");
        tile.innerHTML = createMediaIconSvg(item.mediaType, 16);
        return tile;
      };

      const hasThumb =
        item.mediaType !== "audio" && Boolean(item.hasVisualThumbnail && item.thumbnailUrl);

      if (hasThumb) {
        const img = document.createElement("img");
        img.className = "photo-filmstrip-thumb";
        img.src = item.thumbnailUrl;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.addEventListener(
          "error",
          () => {
            img.hidden = true;
            if (!btn.querySelector(".photo-filmstrip-tile")) {
              btn.appendChild(createMiniTile());
            }
          },
          { once: true }
        );
        btn.appendChild(img);

        if (item.mediaType !== "photo") {
          const badge = document.createElement("span");
          badge.className = `photo-filmstrip-type-icon is-${item.mediaType}`;
          badge.setAttribute("aria-hidden", "true");
          badge.innerHTML = createMediaIconSvg(item.mediaType, 10);
          btn.appendChild(badge);
        }
      } else {
        btn.appendChild(createMiniTile());
      }
      frag.appendChild(btn);
    });
    lightboxFilmstripEl.innerHTML = "";
    lightboxFilmstripEl.appendChild(frag);
    lightboxFilmstripEl.hidden = false;
  }

  function syncFilmstripActive(index) {
    const items = lightboxFilmstripEl.querySelectorAll(".photo-filmstrip-item");
    let activeBtn = null;
    items.forEach((btn) => {
      const isCurrent = Number(btn.dataset.filmIdx) === index;
      btn.classList.toggle("active", isCurrent);
      btn.setAttribute("aria-current", isCurrent ? "true" : "false");
      if (isCurrent) activeBtn = btn;
    });
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }

  function renderLightboxMetadata(item) {
    if (lightboxTypeBadgeEl) {
      const badgeLabel = MEDIA_TYPE_BADGE_LABELS[item.mediaType] || "Photo";
      lightboxTypeBadgeEl.dataset.mediaType = item.mediaType;
      lightboxTypeBadgeEl.setAttribute("aria-label", badgeLabel);
      lightboxTypeBadgeEl.title = badgeLabel;
      lightboxTypeBadgeEl.innerHTML = `${createMediaIconSvg(item.mediaType, 11)}<span>${escapeHtml(badgeLabel)}</span>`;
      lightboxTypeBadgeEl.hidden = false;
    }

    let topCaptionText = "";
    let bodyDescription = "";

    if (item.title) {
      topCaptionText = item.title;
      if (item.description && item.description.toLowerCase() !== item.title.toLowerCase()) {
        bodyDescription = item.description;
      }
    } else if (item.description) {
      if (item.description.length <= 90 && !/[\r\n]/.test(item.description)) {
        topCaptionText = item.description;
      } else {
        bodyDescription = item.description;
      }
    }

    if (topCaptionText) {
      lightboxCaptionEl.textContent = topCaptionText;
      lightboxCaptionEl.hidden = false;
    } else {
      lightboxCaptionEl.textContent = "";
      lightboxCaptionEl.hidden = true;
    }

    const itemCats =
      Array.isArray(item.categories) && item.categories.length > 0
        ? item.categories
        : (item.category ? [item.category] : []);

    if (lightboxCategoryEl) {
      if (itemCats.length === 0) {
        lightboxCategoryEl.classList.remove("is-multi");
        lightboxCategoryEl.textContent = "";
        lightboxCategoryEl.hidden = true;
      } else if (itemCats.length === 1) {
        lightboxCategoryEl.classList.remove("is-multi");
        lightboxCategoryEl.textContent = itemCats[0];
        lightboxCategoryEl.hidden = false;
      } else {
        lightboxCategoryEl.classList.add("is-multi");
        lightboxCategoryEl.textContent = "";
        const catFrag = document.createDocumentFragment();
        for (const cat of itemCats) {
          const badge = document.createElement("span");
          badge.className = "photo-lightbox-category-badge";
          badge.textContent = cat;
          catFrag.appendChild(badge);
        }
        lightboxCategoryEl.appendChild(catFrag);
        lightboxCategoryEl.hidden = false;
      }
    }

    if (lightboxMetaTitleEl) {
      if (topCaptionText) {
        lightboxMetaTitleEl.textContent = topCaptionText;
        lightboxMetaTitleEl.hidden = false;
      } else {
        lightboxMetaTitleEl.textContent = "";
        lightboxMetaTitleEl.hidden = true;
      }
    }

    if (lightboxMetaCategoriesEl) {
      lightboxMetaCategoriesEl.innerHTML = "";
      if (itemCats.length > 0) {
        const metaCatFrag = document.createDocumentFragment();
        for (const cat of itemCats) {
          const badge = document.createElement("span");
          badge.className = "photo-lightbox-category-badge";
          badge.textContent = cat;
          metaCatFrag.appendChild(badge);
        }
        lightboxMetaCategoriesEl.appendChild(metaCatFrag);
        lightboxMetaCategoriesEl.hidden = false;
      } else {
        lightboxMetaCategoriesEl.hidden = true;
      }
    }

    const hasMobileHeader = Boolean(topCaptionText || itemCats.length > 0);
    if (lightboxMetaHeaderEl) {
      lightboxMetaHeaderEl.hidden = !hasMobileHeader;
    }

    if (lightboxDescriptionEl) {
      if (bodyDescription) {
        lightboxDescriptionEl.textContent = bodyDescription;
        lightboxDescriptionEl.hidden = false;
      } else {
        lightboxDescriptionEl.textContent = "";
        lightboxDescriptionEl.hidden = true;
      }
    }

    let hasFacts = false;
    if (lightboxFactsEl) {
      lightboxFactsEl.innerHTML = "";
      const frag = document.createDocumentFragment();

      const appendSep = () => {
        if (!hasFacts) return;
        const sep = document.createElement("span");
        sep.className = "photo-lightbox-fact-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "·";
        frag.appendChild(sep);
      };

      if (item.dateRecorded) {
        const dateEl = document.createElement("span");
        dateEl.textContent = item.dateRecorded;
        frag.appendChild(dateEl);
        hasFacts = true;
      }

      if (item.placeId !== null && item.placeDisplayName) {
        const detailClean = item.locationDetail;
        const detailDiffers =
          detailClean &&
          detailClean.toLowerCase() !== item.placeDisplayName.toLowerCase();

        if (detailDiffers) {
          appendSep();
          const detailEl = document.createElement("span");
          detailEl.textContent = detailClean;
          frag.appendChild(detailEl);
          hasFacts = true;
        }

        appendSep();
        const placeChip = document.createElement("button");
        placeChip.type = "button";
        placeChip.className = "photo-place-chip";
        placeChip.dataset.placeId = String(item.placeId);
        placeChip.setAttribute("aria-label", `Filter gallery by ${item.placeDisplayName}`);
        placeChip.innerHTML =
          `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">` +
          `<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>` +
          `<circle cx="12" cy="10" r="3"></circle>` +
          `</svg>`;
        const placeLabel = document.createElement("span");
        placeLabel.textContent = item.placeDisplayName;
        placeChip.appendChild(placeLabel);
        frag.appendChild(placeChip);
        hasFacts = true;
      } else if (item.location) {
        appendSep();
        const locEl = document.createElement("span");
        locEl.textContent = item.location;
        frag.appendChild(locEl);
        hasFacts = true;
      }

      if (hasFacts) {
        lightboxFactsEl.appendChild(frag);
        lightboxFactsEl.hidden = false;
      } else {
        lightboxFactsEl.hidden = true;
      }
    }

    const memberIds = Array.isArray(item.memberIds) ? item.memberIds : [];
    const members = memberIds.map((id) => memberMap.get(id)).filter(Boolean);
    let hasMembers = false;
    lightboxMembersEl.innerHTML = "";
    if (members.length) {
      const frag = document.createDocumentFragment();
      const labelEl = document.createElement("span");
      labelEl.className = "photo-lightbox-members-label";
      labelEl.textContent = item.mediaType === "photo" ? "In this photo:" : "Tagged:";
      frag.appendChild(labelEl);

      for (const m of members) {
        const name = formatMemberFullName(m);
        if (!name) continue;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "photo-member-chip";
        chip.dataset.memberId = String(m.id);
        chip.textContent = name;
        chip.setAttribute("aria-label", `Open profile for ${name}`);
        frag.appendChild(chip);
        hasMembers = true;
      }
      if (hasMembers) {
        lightboxMembersEl.appendChild(frag);
      }
    }
    lightboxMembersEl.hidden = !hasMembers;

    if (lightboxMetaEl) {
      const hideMetaForAudio = item.mediaType === "audio";
      const hasDesktopMeta = Boolean(bodyDescription || hasFacts || hasMembers);
      const hasMobileMeta = Boolean(hasDesktopMeta || hasMobileHeader);
      lightboxMetaEl.classList.toggle("has-desktop-meta", !hideMetaForAudio && hasDesktopMeta);
      lightboxMetaEl.classList.toggle("has-mobile-meta", !hideMetaForAudio && hasMobileMeta);
      lightboxMetaEl.hidden = hideMetaForAudio || !hasMobileMeta;
    }
  }

  function createAudioListeningCard(item, label) {
    const card = document.createElement("div");
    card.className = "photo-lightbox-audio-card";

    const header = document.createElement("div");
    header.className = "photo-lightbox-audio-header";
    header.innerHTML = createWaveformBannerSvg("photo-lightbox-audio-waveform");
    const headerIcon = document.createElement("span");
    headerIcon.className = "photo-lightbox-audio-icon";
    headerIcon.setAttribute("aria-hidden", "true");
    headerIcon.innerHTML = createMediaIconSvg("audio", 22);
    header.appendChild(headerIcon);
    card.appendChild(header);

    const body = document.createElement("div");
    body.className = "photo-lightbox-audio-body";

    const titleEl = document.createElement("h2");
    titleEl.className = "photo-lightbox-audio-title";
    titleEl.textContent = item.title || "Family Audio Recording";
    body.appendChild(titleEl);

    const metaParts = [];
    if (item.dateRecorded) metaParts.push(item.dateRecorded);
    if (item.locationSummary) metaParts.push(item.locationSummary);
    if (metaParts.length > 0) {
      const metaEl = document.createElement("div");
      metaEl.className = "photo-lightbox-audio-meta";
      metaEl.textContent = metaParts.join(" · ");
      body.appendChild(metaEl);
    }

    const audioCats =
      Array.isArray(item.categories) && item.categories.length > 0
        ? item.categories
        : (item.category ? [item.category] : []);
    if (audioCats.length > 0) {
      const audioCatsEl = document.createElement("div");
      audioCatsEl.className = "photo-lightbox-audio-categories";
      for (const cat of audioCats) {
        const badge = document.createElement("span");
        badge.className = "photo-lightbox-category-badge";
        badge.textContent = cat;
        audioCatsEl.appendChild(badge);
      }
      body.appendChild(audioCatsEl);
    }

    if (item.description && item.description.toLowerCase() !== (item.title || "").toLowerCase()) {
      const descEl = document.createElement("p");
      descEl.className = "photo-lightbox-audio-desc";
      descEl.textContent = item.description;
      body.appendChild(descEl);
    }

    const memberIds = Array.isArray(item.memberIds) ? item.memberIds : [];
    const speakers = memberIds.map((id) => memberMap.get(id)).filter(Boolean);
    if (speakers.length > 0) {
      const speakersWrap = document.createElement("div");
      speakersWrap.className = "photo-lightbox-audio-speakers";
      speakersWrap.setAttribute("aria-label", "Speakers and tagged family members");

      for (const m of speakers) {
        const name = formatMemberFullName(m);
        if (!name) continue;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "photo-audio-speaker-chip";
        chip.dataset.memberId = String(m.id);
        chip.setAttribute("aria-label", `Open profile for ${name}`);

        const avatarUrl = getMemberPortraitUrl(m);
        const initials = getInitials(m.first_name || m.second_name, m.last_name || m.second_last_name);
        if (avatarUrl) {
          const img = document.createElement("img");
          img.className = "photo-audio-speaker-avatar";
          img.src = avatarUrl;
          img.alt = "";
          img.loading = "lazy";
          img.decoding = "async";
          img.addEventListener(
            "error",
            () => {
              const fallback = document.createElement("span");
              fallback.className = "photo-audio-speaker-initials";
              fallback.setAttribute("aria-hidden", "true");
              fallback.textContent = initials;
              if (img.parentNode) img.parentNode.replaceChild(fallback, img);
            },
            { once: true }
          );
          chip.appendChild(img);
        } else {
          const initialsSpan = document.createElement("span");
          initialsSpan.className = "photo-audio-speaker-initials";
          initialsSpan.setAttribute("aria-hidden", "true");
          initialsSpan.textContent = initials;
          chip.appendChild(initialsSpan);
        }

        const nameSpan = document.createElement("span");
        nameSpan.textContent = name;
        chip.appendChild(nameSpan);
        speakersWrap.appendChild(chip);
      }

      if (speakersWrap.childNodes.length > 0) {
        body.appendChild(speakersWrap);
      }
    }

    const playerWrap = document.createElement("div");
    playerWrap.className = "photo-lightbox-audio-player";

    if (item.isLocalAudio && (item.fullUrl || item.directUrl) && isSafeUrl(item.fullUrl || item.directUrl)) {
      const audio = document.createElement("audio");
      audio.className = "photo-lightbox-audio";
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = item.fullUrl || item.directUrl;
      audio.setAttribute("aria-label", label);
      audio.addEventListener(
        "error",
        () => {
          if (!lightboxEl.hidden) showLightboxError("Audio unavailable");
        },
        { once: true }
      );
      playerWrap.appendChild(audio);
    } else if (item.embedUrl && isSafeUrl(item.embedUrl)) {
      const frameWrap = document.createElement("div");
      frameWrap.className = "photo-lightbox-audio-frame";
      const iframe = document.createElement("iframe");
      iframe.className = "photo-lightbox-iframe";
      iframe.src = item.embedUrl;
      iframe.title = label;
      iframe.setAttribute("allow", "autoplay");
      iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
      iframe.addEventListener(
        "load",
        () => {
          frameWrap.classList.add("is-loaded");
        },
        { once: true }
      );
      frameWrap.appendChild(iframe);
      playerWrap.appendChild(frameWrap);

      if (item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
        const openBtn = document.createElement("a");
        openBtn.className = "photo-lightbox-audio-open";
        openBtn.href = item.externalPlayerUrl;
        openBtn.target = "_blank";
        openBtn.rel = "noopener";
        openBtn.textContent = "Open Source";
        playerWrap.appendChild(openBtn);
        if (lightboxOpenPlayerEl) {
          lightboxOpenPlayerEl.href = item.externalPlayerUrl;
          lightboxOpenPlayerEl.textContent = "Open Source";
          lightboxOpenPlayerEl.hidden = false;
        }
      }
    } else {
      return null;
    }

    body.appendChild(playerWrap);
    card.appendChild(body);
    return card;
  }

  function showLightboxItem(index) {
    if (!filteredPhotos.length) return;
    const count = filteredPhotos.length;
    activeIndex = ((index % count) + count) % count;
    const item = filteredPhotos[activeIndex];
    const label = getAccessibleLabel(item, activeIndex);

    clearLightboxEmbed();
    resetZoom(false);
    lastTapTime = 0;
    lightboxErrorEl.hidden = true;
    lightboxImgEl.classList.remove("is-document-mat");

    const shouldPauseSlideshow =
      item.mediaType === "video" ||
      item.mediaType === "audio" ||
      (item.mediaType === "document" && !item.isImageAsset);
    if (shouldPauseSlideshow && slideshowTimer) {
      stopSlideshow();
    }

    if (lightboxSlideshowBtn) {
      lightboxSlideshowBtn.hidden = count <= 1;
    }

    lightboxCounterEl.textContent = `${activeIndex + 1} / ${count}`;
    renderLightboxMetadata(item);

    if (item.isImageAsset) {
      lightboxImgEl.hidden = false;
      lightboxImgEl.alt = label;
      lightboxImgEl.src = item.fullUrl || item.thumbnailUrl;
      if (item.mediaType === "document") {
        lightboxImgEl.classList.add("is-document-mat");
      }
    } else if (item.mediaType === "video") {
      lightboxImgEl.hidden = true;
      lightboxImgEl.removeAttribute("src");

      if (item.isLocalVideo && item.directUrl && isSafeUrl(item.directUrl)) {
        const video = document.createElement("video");
        video.className = "photo-lightbox-video";
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.setAttribute("playsinline", "");
        video.setAttribute("aria-label", label);
        video.src = item.directUrl;
        video.addEventListener(
          "error",
          () => {
            if (!lightboxEl.hidden) showLightboxError("Video unavailable");
          },
          { once: true }
        );
        lightboxMediaEmbedEl.appendChild(video);
        lightboxMediaEmbedEl.hidden = false;
      } else if (item.embedUrl && isSafeUrl(item.embedUrl)) {
        const frameWrap = document.createElement("div");
        frameWrap.className = "photo-lightbox-video-frame";
        const iframe = document.createElement("iframe");
        iframe.className = "photo-lightbox-iframe";
        iframe.src = item.embedUrl;
        iframe.title = label;
        iframe.setAttribute(
          "allow",
          "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
        );
        iframe.setAttribute("allowfullscreen", "");
        iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
        iframe.addEventListener(
          "load",
          () => {
            frameWrap.classList.add("is-loaded");
          },
          { once: true }
        );
        frameWrap.appendChild(iframe);
        lightboxMediaEmbedEl.appendChild(frameWrap);
        lightboxMediaEmbedEl.hidden = false;
        if (
          lightboxOpenPlayerEl &&
          item.provider === "google_drive" &&
          item.externalPlayerUrl &&
          isSafeUrl(item.externalPlayerUrl)
        ) {
          lightboxOpenPlayerEl.href = item.externalPlayerUrl;
          lightboxOpenPlayerEl.textContent = "Open Source";
          lightboxOpenPlayerEl.hidden = false;
        }
      } else {
        showLightboxError("Video unavailable");
      }
    } else if (item.mediaType === "audio") {
      lightboxImgEl.hidden = true;
      lightboxImgEl.removeAttribute("src");

      const audioCard = createAudioListeningCard(item, label);
      if (audioCard) {
        lightboxMediaEmbedEl.appendChild(audioCard);
        lightboxMediaEmbedEl.hidden = false;
      } else {
        showLightboxError("Audio unavailable");
      }
    } else {
      // PDF & Cloud Document (non-image document)
      lightboxImgEl.hidden = true;
      lightboxImgEl.removeAttribute("src");

      const docSrc = item.embedUrl || item.directUrl;
      if (docSrc && isSafeUrl(docSrc)) {
        const frameWrap = document.createElement("div");
        frameWrap.className = "photo-lightbox-doc-frame";
        const iframe = document.createElement("iframe");
        iframe.className = "photo-lightbox-iframe";
        iframe.src = docSrc;
        iframe.title = label;
        iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
        iframe.addEventListener(
          "load",
          () => {
            frameWrap.classList.add("is-loaded");
          },
          { once: true }
        );
        frameWrap.appendChild(iframe);
        lightboxMediaEmbedEl.appendChild(frameWrap);
        lightboxMediaEmbedEl.hidden = false;
      } else {
        showLightboxError("Document preview unavailable");
      }
    }

    const hasMultiple = count > 1;
    lightboxPrevBtn.hidden = !hasMultiple;
    lightboxNextBtn.hidden = !hasMultiple;
    lightboxPrevBtn.disabled = !hasMultiple;
    lightboxNextBtn.disabled = !hasMultiple;

    syncFilmstripActive(activeIndex);
    syncUrlParams();
  }

  function runAfterHistoryUnwind(fn) {
    if (typeof fn !== "function") return;
    pendingAfterHistoryUnwind = fn;
    setTimeout(() => {
      if (pendingAfterHistoryUnwind === fn) {
        pendingAfterHistoryUnwind = null;
        if (lightboxHistoryNavMode === "closing") lightboxHistoryNavMode = null;
        fn();
      }
    }, 120);
  }

  function isMemberDrawerOpen() {
    const dr = document.getElementById("member-drawer");
    return Boolean(dr && (dr.classList.contains("active") || dr.classList.contains("open")));
  }

  function pauseLightboxMedia() {
    if (!lightboxMediaEmbedEl) return;
    lightboxMediaEmbedEl.querySelectorAll("video, audio").forEach((mediaEl) => {
      try {
        if (!mediaEl.paused) mediaEl.pause();
      } catch {
        // ignore media pause errors
      }
    });
  }

  function openLightbox(index, triggerEl, viaKeyboard = false) {
    if (!filteredPhotos.length) return;
    if (lightboxHistoryNavMode === "closing") {
      runAfterHistoryUnwind(() => openLightbox(index, triggerEl, viaKeyboard));
      return;
    }
    const wasHidden = lightboxEl.hidden;
    if (wasHidden && !lightboxHistoryPushed && typeof window !== "undefined" && window.history && typeof window.history.pushState === "function") {
      if (window.history.state && window.history.state._photoLightbox) {
        lightboxHistoryPushed = true;
      } else {
        try {
          window.history.pushState({ _photoLightbox: true }, "", window.location.href);
          lightboxHistoryPushed = true;
        } catch {
          lightboxHistoryPushed = false;
        }
      }
    }
    if (wasHidden) {
      lastTriggerEl = triggerEl || document.activeElement;
      lastOpenedViaKeyboard = Boolean(viaKeyboard);
      if (!lastOpenedViaKeyboard && triggerEl && typeof triggerEl.blur === "function") {
        triggerEl.blur();
      }
      lightboxEl.hidden = false;
      document.body.classList.add("drawer-open");
    }
    showLightboxItem(index);
    if (wasHidden) {
      if (lastOpenedViaKeyboard) {
        lightboxCloseBtn.focus();
      } else {
        lightboxEl.focus({ preventScroll: true });
      }
    } else if (!lightboxEl.contains(document.activeElement)) {
      lightboxEl.focus({ preventScroll: true });
    }
  }

  function openPhotoById(photoId) {
    const targetId = String(photoId || "").trim();
    if (!targetId) return false;
    let idx = filteredPhotos.findIndex((p) => p.id === targetId);
    if (idx === -1 && hasActiveFilters()) {
      const existsInAll = allPhotos.some((p) => p.id === targetId);
      if (existsInAll) {
        resetAllFilters({ skipUrlSync: true });
        idx = filteredPhotos.findIndex((p) => p.id === targetId);
      }
    }
    if (idx === -1) return false;
    const shouldWaitForDrawerPop = Boolean(
      isMemberDrawerOpen() &&
      typeof window !== "undefined" &&
      window.history &&
      window.history.state &&
      window.history.state.memberDrawerOpen
    );
    closeMemberDrawer();
    if (shouldWaitForDrawerPop) {
      runAfterHistoryUnwind(() => openLightbox(idx, null));
    } else {
      openLightbox(idx, null);
    }
    return true;
  }

  function closeLightbox(opts = {}) {
    if (lightboxEl.hidden) return;
    const fromPopstate = Boolean(opts && opts.fromPopstate);
    stopSlideshow();
    clearLightboxEmbed();
    lightboxEl.hidden = true;
    if (!opts.keepScrollLock) {
      document.body.classList.remove("drawer-open");
    }
    resetZoom(false);
    lightboxImgEl.classList.remove("is-document-mat");
    lightboxImgEl.removeAttribute("src");
    activeIndex = -1;
    syncUrlParams();
    const trigger = lastTriggerEl;
    const shouldReturnFocus = lastOpenedViaKeyboard;
    lastTriggerEl = null;
    lastOpenedViaKeyboard = false;
    if (!opts.skipFocusReturn && shouldReturnFocus && trigger && typeof trigger.focus === "function") {
      trigger.focus();
    }
    if (!fromPopstate && lightboxHistoryPushed && typeof window !== "undefined" && window.history && typeof window.history.back === "function") {
      lightboxHistoryPushed = false;
      lightboxHistoryNavMode = "closing";
      try {
        window.history.back();
      } catch {
        lightboxHistoryNavMode = null;
      }
      setTimeout(() => {
        if (lightboxHistoryNavMode === "closing") lightboxHistoryNavMode = null;
      }, 250);
    } else if (fromPopstate) {
      lightboxHistoryPushed = false;
    }
  }

  function stepLightbox(delta) {
    if (lightboxEl.hidden || filteredPhotos.length <= 1) return;
    showLightboxItem(activeIndex + delta);
  }

  function getLightboxFocusable() {
    return Array.from(
      lightboxEl.querySelectorAll(
        'button:not([hidden]):not([disabled]), a[href]:not([hidden]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
  }

  function openMemberDrawer(memberId) {
    const m = memberMap.get(Number(memberId));
    if (!m) return;
    if (!lightboxEl.hidden) {
      stopSlideshow();
      pauseLightboxMedia();
    }
    currentDrawerMemberId = m.id;
    syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
    populateMemberDrawer(m, {
      memberMap,
      parentsMap,
      childrenMap,
      mediaMap,
      placesMap,
      mode: dataMode,
      privacySummary: dataPrivacySummary,
      onNavigateMember: openMemberDrawer,
      onOpenPhoto: openPhotoById,
    });
  }

  window.addEventListener("popstate", () => {
    if (isMemberDrawerOpen()) return;
    if (lightboxHistoryNavMode === "closing") {
      lightboxHistoryNavMode = null;
      syncUrlParams();
      if (pendingAfterHistoryUnwind) {
        const nextFn = pendingAfterHistoryUnwind;
        pendingAfterHistoryUnwind = null;
        nextFn();
      }
      return;
    }
    if (pendingAfterHistoryUnwind) {
      const nextFn = pendingAfterHistoryUnwind;
      pendingAfterHistoryUnwind = null;
      nextFn();
      return;
    }
    if (!lightboxEl.hidden) {
      lightboxHistoryPushed = false;
      closeLightbox({ fromPopstate: true });
    }
  });

  // Event wiring
  densityBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setDensity(btn.dataset.density);
    });
  });

  if (personInputEl) {
    personInputEl.addEventListener("input", () => {
      activeQuery = personInputEl.value.trim();
      if (personClearBtn) {
        personClearBtn.classList.toggle("visible", Boolean(personInputEl.value.length > 0));
      }
      applyFilters();
    });
  }

  if (personClearBtn) {
    personClearBtn.addEventListener("click", () => {
      activeQuery = "";
      if (personInputEl) {
        personInputEl.value = "";
        personInputEl.focus();
      }
      personClearBtn.classList.remove("visible");
      applyFilters();
    });
  }

  if (personSelectEl) {
    personSelectEl.addEventListener("change", () => {
      const val = personSelectEl.value;
      activeMemberId = val && val !== "all" && Number.isFinite(Number(val)) ? Number(val) : null;
      applyFilters();
    });
  }

  if (placeSelectEl) {
    placeSelectEl.addEventListener("change", () => {
      const val = placeSelectEl.value;
      activePlaceId = val && val !== "all" && Number.isFinite(Number(val)) ? Number(val) : null;
      applyFilters();
    });
  }

  if (decadeSelectEl) {
    decadeSelectEl.addEventListener("change", () => {
      const val = decadeSelectEl.value;
      activeDecade = val && val !== "all" && Number.isFinite(Number(val)) ? Number(val) : "all";
      applyFilters();
    });
  }

  if (sortSelectEl) {
    sortSelectEl.addEventListener("change", () => {
      const val = sortSelectEl.value;
      activeSort = val === "oldest" || val === "recent" ? val : "newest";
      applyFilters();
    });
  }

  if (typeSelectEl) {
    typeSelectEl.addEventListener("change", () => {
      const val = typeSelectEl.value;
      activeType = MEDIA_TYPE_ORDER.includes(val) ? val : "all";
      applyFilters();
    });
  }

  if (categorySelectEl) {
    categorySelectEl.addEventListener("change", () => {
      const val = categorySelectEl.value;
      activeCategory = val && val !== "all" ? val : "all";
      applyFilters();
    });
  }

  if (activeFiltersEl) {
    activeFiltersEl.addEventListener("click", (e) => {
      if (e.target.closest("#btn-reset-filters")) {
        resetAllFilters();
        return;
      }
      const chip = e.target.closest(".photos-filter-chip[data-clear-filter]");
      if (!chip) return;
      const key = chip.dataset.clearFilter;
      if (key === "query") {
        activeQuery = "";
        if (personInputEl) personInputEl.value = "";
        if (personClearBtn) personClearBtn.classList.remove("visible");
      } else if (key === "member") {
        activeMemberId = null;
        syncPersonInputUi();
      } else if (key === "place") {
        activePlaceId = null;
        if (placeSelectEl) placeSelectEl.value = "all";
      } else if (key === "type") {
        activeType = "all";
        if (typeSelectEl) typeSelectEl.value = "all";
      } else if (key === "category") {
        activeCategory = "all";
        if (categorySelectEl) categorySelectEl.value = "all";
      } else if (key === "decade") {
        activeDecade = "all";
        if (decadeSelectEl) decadeSelectEl.value = "all";
      }
      applyFilters();
    });
  }

  gridEl.addEventListener("click", (e) => {
    const card = e.target.closest(".photo-card[data-photo-idx]");
    if (!card) return;
    const idx = Number(card.dataset.photoIdx);
    if (Number.isInteger(idx)) {
      openLightbox(idx, card, e.detail === 0);
    }
  });

  loadMoreBtn.addEventListener("click", appendNextBatch);

  if (typeof IntersectionObserver === "function") {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          appendNextBatch();
        }
      },
      { rootMargin: "240px 0px" }
    );
  }

  lightboxImgEl.addEventListener("error", () => {
    if (lightboxEl.hidden) return;
    showLightboxError("Photo unavailable");
  });

  lightboxImgEl.addEventListener("dblclick", (e) => {
    e.preventDefault();
    toggleZoom(e.clientX, e.clientY);
  });

  lightboxImgEl.addEventListener("mousedown", (e) => {
    if (imgScale <= 1 || e.button !== 0) return;
    e.preventDefault();
    setZoomTransition(false);
    isMousePanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panOriginTx = imgTx;
    panOriginTy = imgTy;
    lightboxStageEl.classList.add("is-panning");
  });

  window.addEventListener("mousemove", (e) => {
    if (!isMousePanning || panStartX === null || panStartY === null) return;
    const dx = e.clientX - panStartX;
    const dy = e.clientY - panStartY;
    imgTx = panOriginTx + dx;
    imgTy = panOriginTy + dy;
    applyTransform();
  });

  window.addEventListener("mouseup", () => {
    if (!isMousePanning) return;
    isMousePanning = false;
    lightboxStageEl.classList.remove("is-panning");
  });

  window.addEventListener(
    "wheel",
    (e) => {
      if (lightboxEl.hidden || lightboxImgEl.hidden || isMemberDrawerOpen()) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const clampedDelta = Math.max(-60, Math.min(60, e.deltaY));
        const factor = Math.exp(-clampedDelta * 0.006);
        zoomToScale(imgScale * factor, e.clientX, e.clientY, false);
        return;
      }
      if (lightboxStageEl.contains(e.target)) {
        e.preventDefault();
        if (imgScale > 1 && (Math.abs(e.deltaX) > 0 || e.shiftKey)) {
          setZoomTransition(false);
          imgTx -= e.deltaX || (e.shiftKey ? e.deltaY : 0);
          imgTy -= e.shiftKey ? 0 : e.deltaY;
          applyTransform();
        } else {
          const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          zoomToScale(imgScale * factor, e.clientX, e.clientY, false);
        }
      }
    },
    { passive: false }
  );

  for (const gestureEvt of ["gesturestart", "gesturechange", "gestureend"]) {
    lightboxEl.addEventListener(
      gestureEvt,
      (e) => {
        if (!lightboxEl.hidden && !lightboxImgEl.hidden) e.preventDefault();
      },
      { passive: false }
    );
  }

  if (lightboxCopyLinkBtn) {
    lightboxCopyLinkBtn.addEventListener("click", async () => {
      if (activeIndex < 0 || !filteredPhotos[activeIndex]) return;
      const item = filteredPhotos[activeIndex];
      const shareUrl = buildCopyLinkUrl(item);
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(shareUrl);
        } else {
          const tmp = document.createElement("textarea");
          tmp.value = shareUrl;
          tmp.setAttribute("readonly", "");
          tmp.style.position = "fixed";
          tmp.style.opacity = "0";
          document.body.appendChild(tmp);
          tmp.select();
          document.execCommand("copy");
          document.body.removeChild(tmp);
        }
        lightboxCopyLinkBtn.textContent = "Link copied";
        if (lightboxLiveStatusEl) lightboxLiveStatusEl.textContent = "Link copied";
        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = setTimeout(() => {
          lightboxCopyLinkBtn.textContent = "Share";
          if (lightboxLiveStatusEl) lightboxLiveStatusEl.textContent = "";
          copyFeedbackTimer = null;
        }, 1800);
      } catch {
        // fallback silent failure
      }
    });
  }

  if (lightboxSlideshowBtn) {
    lightboxSlideshowBtn.addEventListener("click", () => {
      toggleSlideshow();
    });
  }

  lightboxPrevBtn.addEventListener("click", () => {
    stopSlideshow();
    stepLightbox(-1);
  });
  lightboxNextBtn.addEventListener("click", () => {
    stopSlideshow();
    stepLightbox(1);
  });
  lightboxCloseBtn.addEventListener("click", () => closeLightbox());

  if (lightboxMediaEmbedEl) {
    lightboxMediaEmbedEl.addEventListener("click", (e) => {
      const chip = e.target.closest(".photo-audio-speaker-chip[data-member-id]");
      if (!chip) return;
      if (document.activeElement !== chip && typeof chip.focus === "function") {
        chip.focus({ preventScroll: true });
      }
      openMemberDrawer(chip.dataset.memberId);
    });
  }

  lightboxStageEl.addEventListener("click", (e) => {
    if (
      e.target === lightboxStageEl ||
      e.target === lightboxViewportEl ||
      e.target === lightboxMediaEmbedEl
    ) {
      closeLightbox();
    }
  });

  if (lightboxFactsEl) {
    lightboxFactsEl.addEventListener("click", (e) => {
      const chip = e.target.closest(".photo-place-chip[data-place-id]");
      if (!chip) return;
      const pid = Number(chip.dataset.placeId);
      if (!Number.isFinite(pid)) return;
      closeLightbox({ skipFocusReturn: true });
      activePlaceId = pid;
      if (placeSelectEl) placeSelectEl.value = String(pid);
      applyFilters();
    });
  }

  lightboxMembersEl.addEventListener("click", (e) => {
    const chip = e.target.closest(".photo-member-chip[data-member-id]");
    if (!chip) return;
    if (document.activeElement !== chip && typeof chip.focus === "function") {
      chip.focus({ preventScroll: true });
    }
    openMemberDrawer(chip.dataset.memberId);
  });

  let filmDragPointerId = null;
  let filmDragStartX = 0;
  let filmDragStartScroll = 0;
  let filmDidDrag = false;

  lightboxFilmstripEl.addEventListener("dragstart", (e) => {
    e.preventDefault();
  });

  lightboxFilmstripEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    filmDragPointerId = e.pointerId;
    filmDragStartX = e.clientX;
    filmDragStartScroll = lightboxFilmstripEl.scrollLeft;
    filmDidDrag = false;
  });

  window.addEventListener("pointermove", (e) => {
    if (filmDragPointerId === null || e.pointerId !== filmDragPointerId) return;
    const dx = e.clientX - filmDragStartX;
    if (!filmDidDrag && Math.abs(dx) >= 5) {
      filmDidDrag = true;
      lightboxFilmstripEl.classList.add("is-dragging");
    }
    if (filmDidDrag) {
      lightboxFilmstripEl.scrollLeft = filmDragStartScroll - dx;
    }
  });

  function endFilmstripDrag(e) {
    if (filmDragPointerId === null || e.pointerId !== filmDragPointerId) return;
    filmDragPointerId = null;
    lightboxFilmstripEl.classList.remove("is-dragging");
    if (filmDidDrag) {
      setTimeout(() => {
        filmDidDrag = false;
      }, 0);
    }
  }

  window.addEventListener("pointerup", endFilmstripDrag);
  window.addEventListener("pointercancel", endFilmstripDrag);

  lightboxFilmstripEl.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      if (
        Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        lightboxFilmstripEl.scrollWidth > lightboxFilmstripEl.clientWidth
      ) {
        e.preventDefault();
        lightboxFilmstripEl.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  lightboxFilmstripEl.addEventListener("click", (e) => {
    if (filmDidDrag) {
      filmDidDrag = false;
      return;
    }
    const item = e.target.closest(".photo-filmstrip-item[data-film-idx]");
    if (!item) return;
    const idx = Number(item.dataset.filmIdx);
    if (Number.isInteger(idx) && idx !== activeIndex) {
      showLightboxItem(idx);
    }
  });

  function getTouchDistance(t1, t2) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  function getTouchMidpoint(t1, t2) {
    return {
      x: (t1.clientX + t2.clientX) / 2,
      y: (t1.clientY + t2.clientY) / 2,
    };
  }

  function isInsideInteractiveMediaStage(target) {
    if (!target || typeof target.closest !== "function") return false;
    return Boolean(
      target.closest(
        ".photo-lightbox-embed, video, audio, iframe, .photo-lightbox-video-frame, .photo-lightbox-doc-frame, .photo-lightbox-audio-card"
      )
    );
  }

  lightboxStageEl.addEventListener(
    "touchstart",
    (e) => {
      if (lightboxEl.hidden) return;
      if (!lightboxMediaEmbedEl.hidden || isInsideInteractiveMediaStage(e.target)) {
        touchStartX = null;
        touchStartY = null;
        return;
      }
      if (e.touches.length === 2 && !lightboxImgEl.hidden) {
        e.preventDefault();
        setZoomTransition(false);
        didPinch = true;
        touchStartX = null;
        touchStartY = null;
        panStartX = null;
        panStartY = null;
        pinchStartDist = getTouchDistance(e.touches[0], e.touches[1]) || 1;
        pinchStartScale = imgScale;
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        pinchLastMidX = mid.x;
        pinchLastMidY = mid.y;
        return;
      }
      if (e.touches.length === 1) {
        didPinch = false;
        pinchStartDist = null;
        pinchLastMidX = null;
        pinchLastMidY = null;
        tapStartX = e.touches[0].clientX;
        tapStartY = e.touches[0].clientY;
        touchMoved = false;
        if (imgScale > 1 && !lightboxImgEl.hidden) {
          panStartX = e.touches[0].clientX;
          panStartY = e.touches[0].clientY;
          panOriginTx = imgTx;
          panOriginTy = imgTy;
          touchStartX = null;
          touchStartY = null;
        } else {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }
    },
    { passive: false }
  );

  lightboxStageEl.addEventListener(
    "touchmove",
    (e) => {
      if (lightboxEl.hidden) return;
      if (!lightboxMediaEmbedEl.hidden || isInsideInteractiveMediaStage(e.target)) {
        return;
      }
      if (e.touches.length === 2 && pinchStartDist !== null && !lightboxImgEl.hidden) {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        if (pinchLastMidX !== null && pinchLastMidY !== null) {
          imgTx += mid.x - pinchLastMidX;
          imgTy += mid.y - pinchLastMidY;
        }
        pinchLastMidX = mid.x;
        pinchLastMidY = mid.y;
        zoomToScale(pinchStartScale * (dist / pinchStartDist), mid.x, mid.y);
        return;
      }
      if (e.touches.length === 1 && tapStartX !== null && tapStartY !== null) {
        if (
          Math.hypot(e.touches[0].clientX - tapStartX, e.touches[0].clientY - tapStartY) > 12
        ) {
          touchMoved = true;
        }
      }
      if (
        e.touches.length === 1 &&
        imgScale > 1 &&
        !lightboxImgEl.hidden &&
        panStartX !== null &&
        panStartY !== null
      ) {
        e.preventDefault();
        setZoomTransition(false);
        imgTx = panOriginTx + (e.touches[0].clientX - panStartX);
        imgTy = panOriginTy + (e.touches[0].clientY - panStartY);
        applyTransform();
      }
    },
    { passive: false }
  );

  function handleTouchEnd(e) {
    if (!lightboxMediaEmbedEl.hidden || isInsideInteractiveMediaStage(e.target)) {
      touchStartX = null;
      touchStartY = null;
      return;
    }
    if (e.touches.length < 2) {
      pinchStartDist = null;
      pinchLastMidX = null;
      pinchLastMidY = null;
    }
    if (e.touches.length === 1 && imgScale > 1 && !lightboxImgEl.hidden) {
      panStartX = e.touches[0].clientX;
      panStartY = e.touches[0].clientY;
      panOriginTx = imgTx;
      panOriginTy = imgTy;
    } else if (e.touches.length === 0) {
      panStartX = null;
      panStartY = null;
    }
    if (didPinch) {
      if (e.touches.length === 0) didPinch = false;
      touchStartX = null;
      touchStartY = null;
      return;
    }
    if (
      e.type === "touchend" &&
      e.touches.length === 0 &&
      e.changedTouches.length === 1 &&
      e.target === lightboxImgEl &&
      !lightboxImgEl.hidden &&
      !touchMoved
    ) {
      const now = Date.now();
      const touch = e.changedTouches[0];
      const tapDist = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY);
      if (now - lastTapTime < 320 && tapDist < 48) {
        e.preventDefault();
        lastTapTime = 0;
        toggleZoom(touch.clientX, touch.clientY);
        touchStartX = null;
        touchStartY = null;
        tapStartX = null;
        tapStartY = null;
        return;
      }
      lastTapTime = now;
      lastTapX = touch.clientX;
      lastTapY = touch.clientY;
    } else if (touchMoved) {
      lastTapTime = 0;
    }
    tapStartX = null;
    tapStartY = null;
    if (
      imgScale > 1 ||
      touchStartX === null ||
      touchStartY === null ||
      e.changedTouches.length !== 1
    ) {
      touchStartX = null;
      touchStartY = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    touchStartX = null;
    touchStartY = null;
    if (e.type === "touchend" && Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)) {
      stepLightbox(dx > 0 ? -1 : 1);
    }
  }

  lightboxStageEl.addEventListener("touchend", handleTouchEnd, { passive: false });
  lightboxStageEl.addEventListener("touchcancel", handleTouchEnd, { passive: false });

  document.addEventListener("keydown", (e) => {
    if (lightboxEl.hidden || isMemberDrawerOpen()) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepLightbox(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepLightbox(1);
    } else if (
      !lightboxImgEl.hidden &&
      (e.ctrlKey || e.metaKey) &&
      (e.key === "+" || e.key === "=" || e.code === "NumpadAdd")
    ) {
      e.preventDefault();
      zoomToScale(imgScale * 1.25, undefined, undefined, true);
    } else if (
      !lightboxImgEl.hidden &&
      (e.ctrlKey || e.metaKey) &&
      (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract")
    ) {
      e.preventDefault();
      zoomToScale(imgScale / 1.25, undefined, undefined, true);
    } else if (
      !lightboxImgEl.hidden &&
      (e.ctrlKey || e.metaKey) &&
      (e.key === "0" || e.code === "Numpad0")
    ) {
      e.preventDefault();
      resetZoom(true);
    } else if (e.key === "Tab") {
      const focusables = getLightboxFocusable();
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  setDensity(readStoredDensity());
  sizeToolbarSelects();
  if (typeof window.matchMedia === "function") {
    const mqMobile = window.matchMedia("(max-width: 768px)");
    const mqCoarse = window.matchMedia("(pointer: coarse)");
    const onMqChange = () => sizeToolbarSelects();
    if (typeof mqMobile.addEventListener === "function") {
      mqMobile.addEventListener("change", onMqChange);
      mqCoarse.addEventListener("change", onMqChange);
    }
  }
  initHeaderHeightObserver();

  initDrawerEvents(() => {
    currentDrawerMemberId = null;
    syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
    if (!lightboxEl.hidden) {
      document.body.classList.add("drawer-open");
    }
  });

  const photosLoadingTextEl = document.getElementById("photos-loading-text");
  const slowLoadTimerId = setTimeout(() => {
    if (photosLoadingTextEl && photosLoadingTextEl.isConnected && !statusEl.hidden) {
      photosLoadingTextEl.textContent = "Still loading media...";
    }
  }, 4000);

  loadFamilyData()
    .then(async (data) => {
      dataMode = (data.meta && data.meta.mode) || "public";
      dataPrivacySummary = (data.meta && data.meta.privacy_summary) || null;

      if (typeof customElements !== "undefined" && typeof customElements.whenDefined === "function") {
        await customElements.whenDefined("family-header");
      }
      const headerEl = document.querySelector("family-header");
      if (headerEl && typeof headerEl.setMode === "function") {
        headerEl.setMode(dataMode, () => currentDrawerMemberId);
      } else {
        syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
      }

      const graph = buildFamilyGraphIndex(data.members || [], data.relationships || []);
      memberMap = graph.memberMap;
      parentsMap = graph.parentsMap;
      childrenMap = graph.childrenMap;
      mediaMap = new Map(
        (Array.isArray(data.media) ? data.media : [])
          .filter((item) => item && item.id !== null && item.id !== undefined)
          .map((item) => [String(item.id), item])
      );
      placesMap = new Map(
        (Array.isArray(data.places) ? data.places : [])
          .filter((p) => p && p.id !== null && p.id !== undefined && Number.isFinite(Number(p.id)))
          .map((p) => [Number(p.id), p])
      );

      allPhotos = buildMediaCatalog(data, placesMap);

      // Render filter options first, then apply URL deep-link params
      syncTypeSelect();
      renderPersonSelect();
      renderPlaceSelect();
      renderDecadeSelect();
      renderCategorySelect();
      sizeToolbarSelects();

      const params = new URLSearchParams(window.location.search);

      const rawMember = (params.get("member") || "").trim();
      if (rawMember && Number.isFinite(Number(rawMember))) {
        const mid = Number(rawMember);
        if (memberMap.has(mid)) {
          activeMemberId = mid;
          syncPersonInputUi();
        }
      }

      const rawPlace = (params.get("place") || "").trim();
      if (rawPlace && Number.isFinite(Number(rawPlace))) {
        const pid = Number(rawPlace);
        if (placesMap.has(pid)) {
          activePlaceId = pid;
          if (placeSelectEl) placeSelectEl.value = String(pid);
        }
      }

      const rawType = (params.get("type") || "").trim().toLowerCase();
      if (MEDIA_TYPE_ORDER.includes(rawType)) {
        activeType = rawType;
        syncTypeSelect();
      }

      const rawCat = (params.get("category") || "").trim().toLowerCase();
      if (rawCat && availableCategories.some((c) => c.toLowerCase() === rawCat)) {
        activeCategory = rawCat;
        if (categorySelectEl) categorySelectEl.value = rawCat;
      }

      const rawDecade = (params.get("decade") || "").trim().replace(/s$/i, "");
      if (rawDecade && /^\d{4}$/.test(rawDecade)) {
        const decNum = Number(rawDecade);
        if (availableDecades.some((d) => d.decade === decNum)) {
          activeDecade = decNum;
          if (decadeSelectEl) decadeSelectEl.value = String(decNum);
        }
      }

      const rawSort = (params.get("sort") || "").trim().toLowerCase();
      if (rawSort === "oldest" || rawSort === "recent" || rawSort === "newest") {
        activeSort = rawSort;
        if (sortSelectEl) sortSelectEl.value = activeSort;
      }

      applyFilters({ skipUrlSync: true });

      const persistedDrawerId = getPersistedDrawerMemberId();
      const rawMediaParam = (params.get("media") || params.get("photo") || "").trim();
      if (rawMediaParam) {
        openPhotoById(rawMediaParam);
      }
      if (persistedDrawerId !== null) {
        const persistedNum = Number(persistedDrawerId);
        if (Number.isFinite(persistedNum) && memberMap.has(persistedNum)) {
          openMemberDrawer(persistedNum);
        } else {
          clearPersistedDrawerState();
        }
      }
    })
    .catch(() => {
      countEl.hidden = false;
      countEl.textContent = "Unavailable";
      if (personInputEl) personInputEl.placeholder = "Search media...";
      setStatus("Unable to load media", "Please try again in a moment.");
    })
    .finally(() => {
      clearTimeout(slowLoadTimerId);
    });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPhotosPage, { once: true });
} else {
  initPhotosPage();
}
