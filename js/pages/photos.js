import { escapeHtml, formatMemberFullName, formatPartialDate } from "../core/format.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { buildFamilyGraphIndex } from "../core/graph.js";
import { resolveMediaUrl } from "../core/media.js";
import { initHeaderHeightObserver } from "../components/family-header.js";
import { populateMemberDrawer, initDrawerEvents, closeMemberDrawer } from "../components/member-drawer.js";

const BATCH_SIZE = 24;
const DENSITY_STORAGE_KEY = "family_photos_density";
const IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|gif|bmp|avif|tiff?|svg|heic)$/i;
const MEDIA_EXT_RE = /\.(?:jpe?g|png|webp|gif|bmp|avif|tiff?|svg|heic|pdf|mp4|mov|webm|mp3|wav)$/i;
const URL_OR_PATH_RE = /(?:^https?:\/\/|drive\.google\.com|onedrive\.live\.com|\\|(?:^|\s)(?:\/|res\/|[A-Za-z]:\\))/i;
const FILENAME_STEM_RE = /^(?:IMG|DSC|DSCF|PXL|DCIM|Screenshot|Photo|Scan|WA|VID)[-_ ]?\d+/i;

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

function isPhotoRecord(med, rawUrl) {
  const mediaType = typeof med.media_type === "string" ? med.media_type.trim().toLowerCase() : "";
  if (mediaType) {
    return mediaType === "photo" || mediaType === "image";
  }
  return isImageUrl(rawUrl);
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

function buildPhotoCatalog(data) {
  const items = [];
  const seenKeys = new Set();

  const mediaList = Array.isArray(data.media) ? data.media : [];
  for (const med of mediaList) {
    if (!med || typeof med !== "object") continue;
    const rawUrl = typeof med.url === "string" && med.url.trim()
      ? med.url.trim()
      : (typeof med.file_path === "string" ? med.file_path.trim() : "");
    if (!rawUrl || !isPhotoRecord(med, rawUrl)) continue;

    const resolved = resolveMediaUrl(rawUrl, med.storage_provider);
    if (!resolved) continue;
    const thumbnailUrl = resolved.thumbnailUrl || resolved.directUrl || resolved.fullUrl || "";
    const fullUrl = resolved.fullUrl || resolved.directUrl || resolved.thumbnailUrl || "";
    if (!thumbnailUrl && !fullUrl) continue;

    const idStr = med.id !== null && med.id !== undefined && String(med.id).trim() !== ""
      ? String(med.id).trim()
      : "";
    const dedupeKey = idStr ? `id:${idStr}` : `url:${fullUrl}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const title = sanitizeCuratedText(med.title);
    const description = sanitizeCuratedText(med.description);
    const caption = title || description;
    const category = typeof med.category === "string" ? med.category.trim() : "";
    const dateRecorded = formatPartialDate(med.date_recorded);
    const location = typeof med.location === "string" ? med.location.trim() : "";
    const memberIds = Array.isArray(med.member_ids)
      ? Array.from(new Set(med.member_ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))))
      : [];

    items.push({
      id: idStr,
      thumbnailUrl: thumbnailUrl || fullUrl,
      fullUrl: fullUrl || thumbnailUrl,
      title,
      description,
      caption,
      category,
      dateRecorded,
      location,
      memberIds,
    });
  }

  return items;
}

function getAvailableCategories(items) {
  const unique = new Map();
  for (const item of items) {
    const cat = item && typeof item.category === "string" ? item.category.trim() : "";
    if (!cat) continue;
    const norm = cat.toLowerCase();
    if (!unique.has(norm)) {
      unique.set(norm, cat);
    }
  }
  return Array.from(unique.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
}

function initPhotosPage() {
  const gridEl = document.getElementById("photos-grid");
  const statusEl = document.getElementById("photos-status");
  const countEl = document.getElementById("photo-count");
  const categoriesEl = document.getElementById("photo-categories");
  const densityBtns = Array.from(document.querySelectorAll(".photos-density-btn"));
  const loadMoreWrap = document.getElementById("photos-load-more");
  const loadMoreBtn = document.getElementById("btn-load-more-photos");
  const sentinelEl = document.getElementById("photos-sentinel");

  const lightboxEl = document.getElementById("photo-lightbox");
  const lightboxCounterEl = document.getElementById("lightbox-counter");
  const lightboxCategoryEl = document.getElementById("lightbox-category");
  const lightboxCaptionEl = document.getElementById("lightbox-caption");
  const lightboxZoomBtn = document.getElementById("lightbox-zoom");
  const lightboxShareBtn = document.getElementById("lightbox-share");
  const lightboxCloseBtn = document.getElementById("lightbox-close");
  const lightboxStageEl = document.getElementById("lightbox-stage");
  const lightboxViewportEl = document.getElementById("lightbox-viewport");
  const lightboxPrevBtn = document.getElementById("lightbox-prev");
  const lightboxNextBtn = document.getElementById("lightbox-next");
  const lightboxImgEl = document.getElementById("lightbox-img");
  const lightboxErrorEl = document.getElementById("lightbox-error");
  const lightboxMetaEl = document.getElementById("lightbox-meta");
  const lightboxDescriptionEl = document.getElementById("lightbox-description");
  const lightboxFactsEl = document.getElementById("lightbox-facts");
  const lightboxMembersEl = document.getElementById("lightbox-members");
  const lightboxFilmstripEl = document.getElementById("lightbox-filmstrip");

  let allPhotos = [];
  let availableCategories = [];
  let filteredPhotos = [];
  let renderedCount = 0;
  let activeCategory = "all";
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
  let lastTriggerEl = null;
  let shareFeedbackTimer = null;
  let zoomAnimTimer = null;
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

  function getAccessibleLabel(photo, index) {
    if (photo && photo.caption) return photo.caption;
    return `Family photograph ${index + 1}`;
  }

  function setStatus(title, subtitle) {
    statusEl.hidden = false;
    gridEl.hidden = true;
    loadMoreWrap.hidden = true;
    gridEl.innerHTML = "";
    statusEl.innerHTML =
      `<p class="photos-empty-title">${escapeHtml(title)}</p>` +
      (subtitle ? `<p class="photos-empty-sub">${escapeHtml(subtitle)}</p>` : "");
  }

  function updateCountLabel() {
    const shown = filteredPhotos.length;
    const total = allPhotos.length;
    if (total === 0) {
      countEl.textContent = "0 photographs";
      return;
    }
    if (activeCategory !== "all" && shown !== total) {
      countEl.textContent = `${shown} of ${total} photographs`;
      return;
    }
    countEl.textContent = shown === 1 ? "1 photograph" : `${shown} photographs`;
  }

  function updateLoadMoreVisibility() {
    const hasMore = renderedCount < filteredPhotos.length;
    loadMoreWrap.hidden = !hasMore;
    if (hasMore && loadMoreBtn) {
      const remaining = filteredPhotos.length - renderedCount;
      loadMoreBtn.textContent = `Load more photographs (${remaining} remaining)`;
    }
    if (intersectionObserver) {
      intersectionObserver.disconnect();
      if (hasMore && sentinelEl) {
        intersectionObserver.observe(sentinelEl);
      }
    }
  }

  function createPhotoCard(photo, idx) {
    const label = getAccessibleLabel(photo, idx);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "photo-card";
    btn.dataset.photoIdx = String(idx);
    if (photo.id) btn.dataset.photoId = photo.id;
    btn.setAttribute("aria-label", `Open ${label}`);

    const wrap = document.createElement("div");
    wrap.className = "photo-thumb-wrap";

    const img = document.createElement("img");
    img.className = "photo-thumb";
    img.src = photo.thumbnailUrl;
    img.alt = label;
    img.loading = "lazy";
    img.decoding = "async";

    const markLoaded = () => wrap.classList.add("is-loaded");
    img.addEventListener("load", markLoaded, { once: true });
    img.addEventListener("error", () => {
      wrap.classList.remove("is-loaded");
      wrap.classList.add("is-broken");
    }, { once: true });
    if (img.complete && img.naturalWidth > 0) {
      markLoaded();
    }

    const fallback = document.createElement("div");
    fallback.className = "photo-thumb-fallback";
    fallback.setAttribute("aria-hidden", "true");
    fallback.innerHTML =
      `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">` +
      `<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>` +
      `<circle cx="8.5" cy="8.5" r="1.5"></circle>` +
      `<polyline points="21 15 16 10 5 21"></polyline>` +
      `</svg><span>Photo unavailable</span>`;

    wrap.appendChild(img);
    wrap.appendChild(fallback);

    const showCategoryPill = Boolean(
      photo.category && (photo.category !== "General" || availableCategories.length > 1)
    );
    if (showCategoryPill) {
      const catBadge = document.createElement("span");
      catBadge.className = "photo-card-category";
      catBadge.textContent = photo.category;
      wrap.appendChild(catBadge);
    }

    btn.appendChild(wrap);

    if (photo.caption) {
      const cap = document.createElement("div");
      cap.className = "photo-card-caption";
      cap.textContent = photo.caption;
      btn.appendChild(cap);
    }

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
      frag.appendChild(createPhotoCard(filteredPhotos[i], i));
    }
    gridEl.appendChild(frag);
    renderedCount = end;
    updateLoadMoreVisibility();
  }

  function renderCategoryPills() {
    availableCategories = getAvailableCategories(allPhotos);
    if (!categoriesEl) return;
    if (availableCategories.length === 0) {
      categoriesEl.hidden = true;
      categoriesEl.innerHTML = "";
      return;
    }
    categoriesEl.hidden = false;
    categoriesEl.innerHTML = "";

    const entries = [{ key: "all", label: "All" }].concat(
      availableCategories.map((cat) => ({ key: cat.toLowerCase(), label: cat }))
    );

    for (const entry of entries) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isActive = entry.key === activeCategory;
      btn.className = isActive ? "ui-btn photos-category-btn active" : "ui-btn photos-category-btn";
      btn.dataset.category = entry.key;
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
      btn.textContent = entry.label;
      categoriesEl.appendChild(btn);
    }
  }

  function applyCategoryFilter() {
    filteredPhotos = activeCategory === "all"
      ? allPhotos.slice()
      : allPhotos.filter((p) => (p.category || "").toLowerCase() === activeCategory);

    renderedCount = 0;
    updateCountLabel();
    buildFilmstrip();

    if (!allPhotos.length) {
      setStatus("No family photographs yet", "Add photographs to the archive to view them here.");
      return;
    }
    if (!filteredPhotos.length) {
      setStatus("No photographs in this category", "Choose another category to continue browsing.");
      return;
    }

    statusEl.hidden = true;
    gridEl.hidden = false;
    gridEl.innerHTML = "";
    appendNextBatch();
  }

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 5;

  function syncZoomButton() {
    if (!lightboxZoomBtn) return;
    const isZoomed = imgScale > 1.01;
    lightboxZoomBtn.setAttribute("aria-pressed", isZoomed ? "true" : "false");
    lightboxZoomBtn.textContent = isZoomed ? "Reset 1×" : "Zoom 2×";
    lightboxZoomBtn.setAttribute("aria-label", isZoomed ? "Reset zoom to fit" : "Zoom in 2x");
  }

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
      const maxTx = Math.max(0, (lightboxImgEl.clientWidth * imgScale - lightboxViewportEl.clientWidth) / 2);
      const maxTy = Math.max(0, (lightboxImgEl.clientHeight * imgScale - lightboxViewportEl.clientHeight) / 2);
      imgTx = Math.max(-maxTx, Math.min(maxTx, imgTx));
      imgTy = Math.max(-maxTy, Math.min(maxTy, imgTy));
    }
    lightboxImgEl.style.transform = imgScale > 1 ? `translate(${imgTx}px, ${imgTy}px) scale(${imgScale})` : "";
    lightboxStageEl.classList.toggle("is-zoomed", imgScale > 1);
    syncZoomButton();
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

  function buildShareUrl(photo) {
    const u = new URL(window.location.href);
    if (photo && photo.id) {
      u.searchParams.set("photo", photo.id);
    } else {
      u.searchParams.delete("photo");
    }
    return u.toString();
  }

  function toggleZoom(clientX, clientY) {
    if (lightboxEl.hidden || lightboxImgEl.hidden) return;
    if (imgScale > 1) {
      resetZoom(true);
    } else {
      zoomToScale(2, clientX, clientY, true);
    }
  }

  function buildFilmstrip() {
    if (filteredPhotos.length <= 1) {
      lightboxFilmstripEl.hidden = true;
      lightboxFilmstripEl.innerHTML = "";
      return;
    }
    const frag = document.createDocumentFragment();
    filteredPhotos.forEach((photo, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "photo-filmstrip-item";
      btn.dataset.filmIdx = String(idx);
      btn.setAttribute("aria-label", `View ${getAccessibleLabel(photo, idx)}`);

      const img = document.createElement("img");
      img.className = "photo-filmstrip-thumb";
      img.src = photo.thumbnailUrl;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", () => {
        img.hidden = true;
      }, { once: true });

      btn.appendChild(img);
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

  function renderLightboxMetadata(photo) {
    let hasTopCaption = false;
    let bodyDescription = "";

    if (photo.title) {
      lightboxCaptionEl.textContent = photo.title;
      lightboxCaptionEl.hidden = false;
      hasTopCaption = true;
      if (photo.description && photo.description.toLowerCase() !== photo.title.toLowerCase()) {
        bodyDescription = photo.description;
      }
    } else if (photo.description) {
      if (photo.description.length <= 90 && !/[\r\n]/.test(photo.description)) {
        lightboxCaptionEl.textContent = photo.description;
        lightboxCaptionEl.hidden = false;
        hasTopCaption = true;
      } else {
        bodyDescription = photo.description;
      }
    }

    if (!hasTopCaption) {
      lightboxCaptionEl.textContent = "";
      lightboxCaptionEl.hidden = true;
    }

    if (lightboxCategoryEl) {
      if (photo.category) {
        lightboxCategoryEl.textContent = photo.category;
        lightboxCategoryEl.hidden = false;
      } else {
        lightboxCategoryEl.textContent = "";
        lightboxCategoryEl.hidden = true;
      }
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

    const factParts = [photo.dateRecorded, photo.location].filter(Boolean);
    if (lightboxFactsEl) {
      if (factParts.length) {
        lightboxFactsEl.textContent = factParts.join(" · ");
        lightboxFactsEl.hidden = false;
      } else {
        lightboxFactsEl.textContent = "";
        lightboxFactsEl.hidden = true;
      }
    }

    const memberIds = Array.isArray(photo.memberIds) ? photo.memberIds : [];
    const members = memberIds.map((id) => memberMap.get(id)).filter(Boolean);
    let hasMembers = false;
    lightboxMembersEl.innerHTML = "";
    if (members.length) {
      const frag = document.createDocumentFragment();
      const labelEl = document.createElement("span");
      labelEl.className = "photo-lightbox-members-label";
      labelEl.textContent = "In this photo:";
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
      lightboxMetaEl.hidden = !(bodyDescription || factParts.length || hasMembers);
    }
  }

  function showLightboxPhoto(index) {
    if (!filteredPhotos.length) return;
    const count = filteredPhotos.length;
    activeIndex = ((index % count) + count) % count;
    const photo = filteredPhotos[activeIndex];
    const label = getAccessibleLabel(photo, activeIndex);

    lightboxCounterEl.textContent = `${activeIndex + 1} / ${count}`;
    renderLightboxMetadata(photo);

    resetZoom(false);
    lightboxErrorEl.hidden = true;
    lightboxImgEl.hidden = false;
    if (lightboxZoomBtn) lightboxZoomBtn.disabled = false;
    lightboxImgEl.alt = label;
    lightboxImgEl.src = photo.fullUrl;

    const hasMultiple = count > 1;
    lightboxPrevBtn.hidden = !hasMultiple;
    lightboxNextBtn.hidden = !hasMultiple;
    lightboxPrevBtn.disabled = !hasMultiple;
    lightboxNextBtn.disabled = !hasMultiple;

    syncFilmstripActive(activeIndex);
  }

  function openLightbox(index, triggerEl) {
    if (!filteredPhotos.length) return;
    lastTriggerEl = triggerEl || document.activeElement;
    lightboxEl.hidden = false;
    document.body.classList.add("drawer-open");
    showLightboxPhoto(index);
    lightboxCloseBtn.focus();
  }

  function openPhotoById(photoId) {
    const targetId = String(photoId || "").trim();
    if (!targetId) return false;
    let idx = filteredPhotos.findIndex((p) => p.id === targetId);
    if (idx === -1 && activeCategory !== "all") {
      const allIdx = allPhotos.findIndex((p) => p.id === targetId);
      if (allIdx !== -1) {
        activeCategory = "all";
        renderCategoryPills();
        applyCategoryFilter();
        idx = filteredPhotos.findIndex((p) => p.id === targetId);
      }
    }
    if (idx === -1) return false;
    closeMemberDrawer();
    openLightbox(idx, null);
    return true;
  }

  function closeLightbox(opts = {}) {
    if (lightboxEl.hidden) return;
    lightboxEl.hidden = true;
    if (!opts.keepScrollLock) {
      document.body.classList.remove("drawer-open");
    }
    resetZoom(false);
    lightboxImgEl.removeAttribute("src");
    activeIndex = -1;
    const trigger = lastTriggerEl;
    lastTriggerEl = null;
    if (!opts.skipFocusReturn && trigger && typeof trigger.focus === "function") {
      trigger.focus();
    }
  }

  function stepLightbox(delta) {
    if (lightboxEl.hidden || filteredPhotos.length <= 1) return;
    showLightboxPhoto(activeIndex + delta);
  }

  function getLightboxFocusable() {
    return Array.from(
      lightboxEl.querySelectorAll('button:not([hidden]):not([disabled]), a[href]:not([hidden]), [tabindex]:not([tabindex="-1"])')
    ).filter((el) => el.offsetParent !== null);
  }

  function openMemberDrawer(memberId) {
    const m = memberMap.get(Number(memberId));
    if (!m) return;
    closeLightbox({ skipFocusReturn: true, keepScrollLock: true });
    currentDrawerMemberId = m.id;
    syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
    populateMemberDrawer(m, {
      memberMap,
      parentsMap,
      childrenMap,
      mediaMap,
      mode: dataMode,
      privacySummary: dataPrivacySummary,
      onNavigateMember: openMemberDrawer,
      onOpenPhoto: openPhotoById,
    });
  }

  // Event wiring
  densityBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      setDensity(btn.dataset.density);
    });
  });

  if (categoriesEl) {
    categoriesEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".photos-category-btn[data-category]");
      if (!btn) return;
      const next = btn.dataset.category;
      if (next === activeCategory) return;
      activeCategory = next;
      renderCategoryPills();
      applyCategoryFilter();
    });
  }

  gridEl.addEventListener("click", (e) => {
    const card = e.target.closest(".photo-card[data-photo-idx]");
    if (!card) return;
    const idx = Number(card.dataset.photoIdx);
    if (Number.isInteger(idx)) {
      openLightbox(idx, card);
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
    resetZoom(false);
    lightboxImgEl.hidden = true;
    lightboxErrorEl.hidden = false;
    if (lightboxZoomBtn) lightboxZoomBtn.disabled = true;
  });

  lightboxImgEl.addEventListener("dblclick", (e) => {
    e.preventDefault();
    toggleZoom(e.clientX, e.clientY);
  });

  if (lightboxZoomBtn) {
    lightboxZoomBtn.addEventListener("click", () => {
      toggleZoom();
    });
  }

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

  lightboxEl.addEventListener("wheel", (e) => {
    if (lightboxEl.hidden) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.008);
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
        const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
        zoomToScale(imgScale * factor, e.clientX, e.clientY, false);
      }
    }
  }, { passive: false });

  for (const gestureEvt of ["gesturestart", "gesturechange", "gestureend"]) {
    lightboxEl.addEventListener(gestureEvt, (e) => {
      if (!lightboxEl.hidden) e.preventDefault();
    }, { passive: false });
  }

  lightboxShareBtn.addEventListener("click", async () => {
    if (activeIndex < 0 || !filteredPhotos[activeIndex]) return;
    const photo = filteredPhotos[activeIndex];
    const shareUrl = buildShareUrl(photo);
    const label = getAccessibleLabel(photo, activeIndex);
    try {
      if (navigator.share && typeof navigator.share === "function") {
        await navigator.share({ title: label, url: shareUrl });
        return;
      }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const tmp = document.createElement("input");
        tmp.value = shareUrl;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand("copy");
        document.body.removeChild(tmp);
      }
      lightboxShareBtn.textContent = "Copied!";
      if (shareFeedbackTimer) clearTimeout(shareFeedbackTimer);
      shareFeedbackTimer = setTimeout(() => {
        lightboxShareBtn.textContent = "Share";
        shareFeedbackTimer = null;
      }, 1800);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      window.prompt("Copy photograph link:", shareUrl);
    }
  });
  lightboxPrevBtn.addEventListener("click", () => stepLightbox(-1));
  lightboxNextBtn.addEventListener("click", () => stepLightbox(1));
  lightboxCloseBtn.addEventListener("click", () => closeLightbox());

  lightboxStageEl.addEventListener("click", (e) => {
    if (e.target === lightboxStageEl || e.target === lightboxViewportEl) {
      closeLightbox();
    }
  });

  lightboxMembersEl.addEventListener("click", (e) => {
    const chip = e.target.closest(".photo-member-chip[data-member-id]");
    if (!chip) return;
    openMemberDrawer(chip.dataset.memberId);
  });

  lightboxFilmstripEl.addEventListener("click", (e) => {
    const item = e.target.closest(".photo-filmstrip-item[data-film-idx]");
    if (!item) return;
    const idx = Number(item.dataset.filmIdx);
    if (Number.isInteger(idx) && idx !== activeIndex) {
      showLightboxPhoto(idx);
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

  lightboxStageEl.addEventListener("touchstart", (e) => {
    if (lightboxEl.hidden) return;
    if (e.touches.length === 2) {
      e.preventDefault();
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
      if (imgScale > 1) {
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
  }, { passive: false });

  lightboxStageEl.addEventListener("touchmove", (e) => {
    if (lightboxEl.hidden) return;
    if (e.touches.length === 2 && pinchStartDist !== null) {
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
    if (e.touches.length === 1 && imgScale > 1 && panStartX !== null && panStartY !== null) {
      e.preventDefault();
      setZoomTransition(false);
      imgTx = panOriginTx + (e.touches[0].clientX - panStartX);
      imgTy = panOriginTy + (e.touches[0].clientY - panStartY);
      applyTransform();
    }
  }, { passive: false });

  function handleTouchEnd(e) {
    if (e.touches.length < 2) {
      pinchStartDist = null;
      pinchLastMidX = null;
      pinchLastMidY = null;
    }
    if (e.touches.length === 0) {
      panStartX = null;
      panStartY = null;
    }
    if (didPinch) {
      if (e.touches.length === 0) didPinch = false;
      touchStartX = null;
      touchStartY = null;
      return;
    }
    if (e.type === "touchend" && e.touches.length === 0 && e.changedTouches.length === 1 && e.target === lightboxImgEl) {
      const now = Date.now();
      if (now - lastTapTime < 280) {
        lastTapTime = 0;
        const touch = e.changedTouches[0];
        toggleZoom(touch.clientX, touch.clientY);
        touchStartX = null;
        touchStartY = null;
        return;
      }
      lastTapTime = now;
    }
    if (imgScale > 1 || touchStartX === null || touchStartY === null || e.changedTouches.length !== 1) {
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
    if (lightboxEl.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepLightbox(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepLightbox(1);
    } else if ((e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "=")) {
      e.preventDefault();
      zoomToScale(imgScale * 1.25, undefined, undefined, true);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "-") {
      e.preventDefault();
      zoomToScale(imgScale / 1.25, undefined, undefined, true);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "0") {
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
  initHeaderHeightObserver();

  initDrawerEvents(() => {
    currentDrawerMemberId = null;
    syncLocalAdminNavLink(dataMode, () => currentDrawerMemberId);
  });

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

      allPhotos = buildPhotoCatalog(data);
      renderCategoryPills();
      applyCategoryFilter();

      const rawPhotoParam = (new URLSearchParams(window.location.search).get("photo") || "").trim();
      if (rawPhotoParam) {
        const matchIdx = filteredPhotos.findIndex((p) => p.id === rawPhotoParam);
        if (matchIdx !== -1) {
          openLightbox(matchIdx, null);
        }
      }
    })
    .catch(() => {
      countEl.textContent = "Unavailable";
      setStatus("Unable to load photographs", "Please try again in a moment.");
    });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPhotosPage, { once: true });
} else {
  initPhotosPage();
}
