import { escapeHtml, normalizeSearchText } from "../core/format.js";
import { loadFamilyData, syncLocalAdminNavLink } from "../core/data.js";
import { initHeaderHeightObserver } from "../components/family-header.js";

function initPhotosPage() {
  const gridEl = document.getElementById("photos-grid");
  const statusEl = document.getElementById("photos-status");
  const countEl = document.getElementById("photo-count");
  const searchInput = document.getElementById("photo-search");
  const searchClearBtn = document.getElementById("photo-search-clear");
  const sortSelect = document.getElementById("photo-sort");

  const lightboxEl = document.getElementById("photo-lightbox");
  const lightboxTitleEl = document.getElementById("lightbox-title");
  const lightboxCounterEl = document.getElementById("lightbox-counter");
  const lightboxOpenRawEl = document.getElementById("lightbox-open-raw");
  const lightboxCopyLinkBtn = document.getElementById("lightbox-copy-link");
  const lightboxCloseBtn = document.getElementById("lightbox-close");
  const lightboxStageEl = document.getElementById("lightbox-stage");
  const lightboxPrevBtn = document.getElementById("lightbox-prev");
  const lightboxNextBtn = document.getElementById("lightbox-next");
  const lightboxImgEl = document.getElementById("lightbox-img");
  const lightboxErrorEl = document.getElementById("lightbox-error");

  let allPhotos = [];
  let filteredPhotos = [];
  let activeIndex = -1;
  let lastTriggerEl = null;
  let touchStartX = null;
  let touchStartY = null;
  let imgScale = 1;
  let imgTx = 0;
  let imgTy = 0;
  let pinchStartDist = null;
  let pinchStartScale = 1;
  let didPinch = false;
  let panStartX = null;
  let panStartY = null;
  let panOriginTx = 0;
  let panOriginTy = 0;
  let isMousePanning = false;
  let lastTapTime = 0;
  let lightboxHistoryPushed = false;
  let isClosingLightboxViaHistory = false;
  let copyFeedbackTimer = null;

  function getPhotoKey(photo) {
    return String((photo && (photo.filename || photo.url)) || "").trim();
  }

  function buildPhotoShareUrl(photo) {
    const u = new URL(window.location.href);
    const key = getPhotoKey(photo);
    if (key) {
      u.searchParams.set("photo", key);
    } else {
      u.searchParams.delete("photo");
    }
    return u.toString();
  }

  function findPhotoIndexByKey(key) {
    if (!key) return -1;
    const exact = filteredPhotos.findIndex((p) => getPhotoKey(p) === key);
    if (exact !== -1) return exact;
    const lower = key.toLowerCase();
    return filteredPhotos.findIndex((p) => getPhotoKey(p).toLowerCase() === lower);
  }

  function applyLightboxTransform() {
    imgScale = Math.max(1, Math.min(4, imgScale));
    if (imgScale <= 1.01) {
      imgScale = 1;
      imgTx = 0;
      imgTy = 0;
    } else {
      const maxTx = Math.max(0, (lightboxImgEl.clientWidth * imgScale - lightboxStageEl.clientWidth) / 2);
      const maxTy = Math.max(0, (lightboxImgEl.clientHeight * imgScale - lightboxStageEl.clientHeight) / 2);
      imgTx = Math.max(-maxTx, Math.min(maxTx, imgTx));
      imgTy = Math.max(-maxTy, Math.min(maxTy, imgTy));
    }
    lightboxImgEl.style.transform = imgScale > 1 ? `translate(${imgTx}px, ${imgTy}px) scale(${imgScale})` : "";
    lightboxStageEl.classList.toggle("is-zoomed", imgScale > 1);
  }

  function resetLightboxZoom() {
    imgScale = 1;
    imgTx = 0;
    imgTy = 0;
    pinchStartDist = null;
    panStartX = null;
    panStartY = null;
    isMousePanning = false;
    applyLightboxTransform();
  }

  function setStatus(title, subtitleHtml) {
    statusEl.hidden = false;
    gridEl.hidden = true;
    gridEl.innerHTML = "";
    statusEl.innerHTML =
      `<p class="photos-empty-title">${escapeHtml(title)}</p>` +
      (subtitleHtml ? `<p class="photos-empty-sub">${subtitleHtml}</p>` : "");
  }

  function updateCountLabel() {
    if (!allPhotos.length) {
      countEl.textContent = "0 photos";
      return;
    }
    if (filteredPhotos.length === allPhotos.length) {
      countEl.textContent = `${allPhotos.length} ${allPhotos.length === 1 ? "photo" : "photos"}`;
    } else {
      countEl.textContent = `${filteredPhotos.length} of ${allPhotos.length} photos`;
    }
  }

  function applyFilterAndSort() {
    const query = normalizeSearchText(searchInput.value);
    searchClearBtn.classList.toggle("visible", searchInput.value.length > 0);

    filteredPhotos = allPhotos.filter((photo) => {
      if (!query) return true;
      const haystack = normalizeSearchText(`${photo.title || ""} ${photo.filename || ""}`);
      return haystack.includes(query);
    });

    const sortMode = sortSelect.value;
    filteredPhotos.sort((a, b) => {
      const cmp = String(a.filename || a.title || "").localeCompare(
        String(b.filename || b.title || ""),
        undefined,
        { sensitivity: "base", numeric: true }
      );
      return sortMode === "za" ? -cmp : cmp;
    });

    updateCountLabel();
    renderGrid();
  }

  function renderGrid() {
    if (!allPhotos.length) {
      setStatus(
        "No uncategorized photos yet",
        "Add image files to <code>res/photos/unsorted/</code> and rebuild site data to view them here."
      );
      return;
    }

    if (!filteredPhotos.length) {
      setStatus("No matching photos", "Try clearing or adjusting your search query.");
      return;
    }

    statusEl.hidden = true;
    gridEl.hidden = false;
    gridEl.innerHTML = filteredPhotos
      .map((photo, idx) => {
        const label = `Family photo ${idx + 1}`;
        const url = photo.url || "";
        return `
          <button type="button" class="photo-card" data-photo-idx="${idx}" aria-label="Open ${label}">
            <div class="photo-thumb-wrap">
              <img class="photo-thumb" src="${escapeHtml(url)}" alt="${label}" loading="lazy" />
              <div class="photo-thumb-fallback" aria-hidden="true">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                  <circle cx="8.5" cy="8.5" r="1.5"></circle>
                  <polyline points="21 15 16 10 5 21"></polyline>
                </svg>
                <span>Preview unavailable</span>
              </div>
            </div>
          </button>
        `;
      })
      .join("");

    gridEl.querySelectorAll(".photo-thumb").forEach((img) => {
      img.addEventListener("error", () => {
        const wrap = img.closest(".photo-thumb-wrap");
        if (wrap) wrap.classList.add("is-broken");
      });
    });
  }

  function showLightboxPhoto(index, syncUrlMode = "replace") {
    if (!filteredPhotos.length) return;
    const count = filteredPhotos.length;
    activeIndex = ((index % count) + count) % count;
    const photo = filteredPhotos[activeIndex];
    const label = `Family photo ${activeIndex + 1}`;
    const url = photo.url || "";

    lightboxTitleEl.textContent = "";
    lightboxTitleEl.hidden = true;
    lightboxCounterEl.textContent = `${activeIndex + 1} / ${count}`;
    lightboxOpenRawEl.href = url;

    lightboxErrorEl.hidden = true;
    lightboxImgEl.hidden = false;
    lightboxImgEl.alt = label;
    lightboxImgEl.src = url;
    resetLightboxZoom();

    const hasMultiple = count > 1;
    lightboxPrevBtn.hidden = !hasMultiple;
    lightboxNextBtn.hidden = !hasMultiple;
    lightboxPrevBtn.disabled = !hasMultiple;
    lightboxNextBtn.disabled = !hasMultiple;

    if (syncUrlMode === "replace" && window.history && typeof window.history.replaceState === "function") {
      try {
        window.history.replaceState({ _photoLightbox: true }, "", buildPhotoShareUrl(photo));
      } catch (_e) {
        // ignore
      }
    }
  }

  function openLightbox(index, triggerEl, opts = {}) {
    if (!filteredPhotos.length) return;
    const wasHidden = lightboxEl.hidden;
    lastTriggerEl = triggerEl || document.activeElement;
    lightboxEl.hidden = false;
    document.body.style.overflow = "hidden";
    const skipPush = Boolean(opts && opts.skipPush);
    showLightboxPhoto(index, skipPush ? "replace" : "none");
    lightboxCloseBtn.focus();
    if (
      !skipPush &&
      wasHidden &&
      !lightboxHistoryPushed &&
      window.history &&
      typeof window.history.pushState === "function"
    ) {
      try {
        const targetUrl = buildPhotoShareUrl(filteredPhotos[activeIndex]);
        window.history.pushState({ _photoLightbox: true }, "", targetUrl);
        lightboxHistoryPushed = true;
      } catch (_e) {
        lightboxHistoryPushed = false;
      }
    }
  }

  function closeLightbox(fromPopstate = false) {
    if (lightboxEl.hidden) return;
    lightboxEl.hidden = true;
    document.body.style.overflow = "";
    resetLightboxZoom();
    lightboxImgEl.removeAttribute("src");
    activeIndex = -1;
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
    }
    lastTriggerEl = null;

    if (!fromPopstate && lightboxHistoryPushed && window.history && typeof window.history.back === "function") {
      lightboxHistoryPushed = false;
      isClosingLightboxViaHistory = true;
      try {
        window.history.back();
      } catch (_e) {
        isClosingLightboxViaHistory = false;
      }
      setTimeout(() => {
        isClosingLightboxViaHistory = false;
      }, 250);
    } else {
      if (fromPopstate) {
        lightboxHistoryPushed = false;
      }
      if (!fromPopstate && window.history && typeof window.history.replaceState === "function") {
        try {
          const u = new URL(window.location.href);
          u.searchParams.delete("photo");
          window.history.replaceState(null, "", u.toString());
        } catch (_e) {
          // ignore
        }
      }
    }
  }

  function stepLightbox(delta) {
    if (lightboxEl.hidden || filteredPhotos.length <= 1) return;
    showLightboxPhoto(activeIndex + delta);
  }

  gridEl.addEventListener("click", (e) => {
    const card = e.target.closest(".photo-card[data-photo-idx]");
    if (!card) return;
    const idx = Number(card.getAttribute("data-photo-idx"));
    if (!Number.isNaN(idx)) {
      openLightbox(idx, card);
    }
  });

  lightboxImgEl.addEventListener("error", () => {
    if (lightboxEl.hidden) return;
    lightboxImgEl.hidden = true;
    lightboxErrorEl.hidden = false;
  });

  lightboxPrevBtn.addEventListener("click", () => stepLightbox(-1));
  lightboxNextBtn.addEventListener("click", () => stepLightbox(1));
  lightboxCloseBtn.addEventListener("click", () => closeLightbox());

  if (lightboxCopyLinkBtn) {
    lightboxCopyLinkBtn.addEventListener("click", async () => {
      if (activeIndex < 0 || !filteredPhotos[activeIndex]) return;
      const shareUrl = buildPhotoShareUrl(filteredPhotos[activeIndex]);
      try {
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
        lightboxCopyLinkBtn.textContent = "Copied!";
        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = setTimeout(() => {
          lightboxCopyLinkBtn.textContent = "Copy link";
          copyFeedbackTimer = null;
        }, 1800);
      } catch (_e) {
        window.prompt("Copy photo link:", shareUrl);
      }
    });
  }

  window.addEventListener("popstate", () => {
    if (isClosingLightboxViaHistory) {
      isClosingLightboxViaHistory = false;
      return;
    }
    const photoParam = new URLSearchParams(window.location.search).get("photo");
    if (!lightboxEl.hidden && !photoParam) {
      closeLightbox(true);
    } else if (photoParam) {
      const idx = findPhotoIndexByKey(photoParam);
      if (idx !== -1) {
        openLightbox(idx, null, { skipPush: true });
      }
    }
  });

  lightboxStageEl.addEventListener("click", (e) => {
    if (e.target === lightboxStageEl) {
      closeLightbox();
    }
  });

  function getTouchDistance(t1, t2) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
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
      return;
    }
    if (e.touches.length === 1) {
      didPinch = false;
      pinchStartDist = null;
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
      imgScale = pinchStartScale * (dist / pinchStartDist);
      applyLightboxTransform();
      return;
    }
    if (e.touches.length === 1 && imgScale > 1 && panStartX !== null && panStartY !== null) {
      e.preventDefault();
      imgTx = panOriginTx + (e.touches[0].clientX - panStartX);
      imgTy = panOriginTy + (e.touches[0].clientY - panStartY);
      applyLightboxTransform();
    }
  }, { passive: false });

  lightboxStageEl.addEventListener("touchend", (e) => {
    if (e.touches.length < 2) {
      pinchStartDist = null;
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
    if (e.touches.length === 0 && e.changedTouches.length === 1 && e.target === lightboxImgEl) {
      const now = Date.now();
      if (now - lastTapTime < 280) {
        lastTapTime = 0;
        imgScale = imgScale > 1 ? 1 : 2.2;
        applyLightboxTransform();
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
    if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
      stepLightbox(dx > 0 ? -1 : 1);
    }
  }, { passive: false });

  lightboxStageEl.addEventListener("wheel", (e) => {
    if (lightboxEl.hidden) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
    imgScale *= factor;
    applyLightboxTransform();
  }, { passive: false });

  lightboxImgEl.addEventListener("dblclick", (e) => {
    e.preventDefault();
    imgScale = imgScale > 1 ? 1 : 2.2;
    applyLightboxTransform();
  });

  lightboxImgEl.addEventListener("mousedown", (e) => {
    if (imgScale <= 1 || e.button !== 0) return;
    e.preventDefault();
    isMousePanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panOriginTx = imgTx;
    panOriginTy = imgTy;
  });

  window.addEventListener("mousemove", (e) => {
    if (!isMousePanning) return;
    imgTx = panOriginTx + (e.clientX - panStartX);
    imgTy = panOriginTy + (e.clientY - panStartY);
    applyLightboxTransform();
  });

  window.addEventListener("mouseup", () => {
    isMousePanning = false;
  });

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
    }
  });

  searchInput.addEventListener("input", applyFilterAndSort);
  searchClearBtn.addEventListener("click", () => {
    searchInput.value = "";
    applyFilterAndSort();
    searchInput.focus();
  });
  sortSelect.addEventListener("change", applyFilterAndSort);

  initHeaderHeightObserver();

  loadFamilyData()
    .then(async (data) => {
      const mode = (data.meta && data.meta.mode) || "public";
      if (typeof customElements !== "undefined" && typeof customElements.whenDefined === "function") {
        await customElements.whenDefined("family-header");
      }
      const headerEl = document.querySelector("family-header");
      if (headerEl && typeof headerEl.setMode === "function") {
        headerEl.setMode(mode);
      } else {
        syncLocalAdminNavLink(mode);
      }
      allPhotos = Array.isArray(data.unsorted_photos) ? data.unsorted_photos.slice() : [];
      applyFilterAndSort();

      const initialPhotoParam = new URLSearchParams(window.location.search).get("photo");
      if (initialPhotoParam) {
        const initialIdx = findPhotoIndexByKey(initialPhotoParam);
        if (initialIdx !== -1) {
          openLightbox(initialIdx, null, { skipPush: true });
        }
      }
    })
    .catch((err) => {
      countEl.textContent = "Unavailable";
      setStatus("Unable to load photos", escapeHtml(err && err.message ? err.message : "Failed to load site data."));
    });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPhotosPage, { once: true });
} else {
  initPhotosPage();
}
