// Shared media stage renderer for photos, image documents, PDFs, local/cloud videos, and audio.
// Used by both the public Media gallery lightbox (js/pages/media.js) and Admin Media Library (local_admin/media-library.js).
import { getInitials } from "../core/format.js";
import { isSafeUrl, resolveMediaUrl, getMemberPortraitUrl } from "../core/media.js";

export const DEFAULT_MEDIA_STAGE_CLASSES = Object.freeze({
  documentMat: "is-document-mat",
  video: "photo-lightbox-video",
  videoFrame: "photo-lightbox-video-frame",
  docFrame: "photo-lightbox-doc-frame",
  iframe: "photo-lightbox-iframe",
  loaded: "is-loaded",
  audioCard: "photo-lightbox-audio-card",
  audioHeader: "photo-lightbox-audio-header",
  audioWaveform: "photo-lightbox-audio-waveform",
  audioIcon: "photo-lightbox-audio-icon",
  audioBody: "photo-lightbox-audio-body",
  audioTitle: "photo-lightbox-audio-title",
  audioMeta: "photo-lightbox-audio-meta",
  audioCategories: "photo-lightbox-audio-categories",
  audioCategoryBadge: "photo-lightbox-category-badge",
  audioDesc: "photo-lightbox-audio-desc",
  audioSpeakers: "photo-lightbox-audio-speakers",
  audioSpeakerChip: "photo-audio-speaker-chip",
  audioSpeakerAvatar: "photo-audio-speaker-avatar",
  audioSpeakerInitials: "photo-audio-speaker-initials",
  audioPlayer: "photo-lightbox-audio-player",
  audio: "photo-lightbox-audio",
  audioFrame: "photo-lightbox-audio-frame",
  audioOpen: "photo-lightbox-audio-open",
});

export const MEDIA_STAGE_IFRAME_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";

export const MEDIA_STAGE_REFERRER_POLICY = "strict-origin-when-cross-origin";

const DRIVE_VIRTUAL_MIN_W = 640;
const DRIVE_VIRTUAL_MIN_H = 360;
const DEFAULT_VIDEO_AR = 16 / 9;
const MIN_VIDEO_AR = 0.4;
const MAX_VIDEO_AR = 2.5;
const YOUTUBE_SHORTS_RE = /\/shorts\//i;
const _embedResizeObservers = new WeakMap();
const _videoAspectCache = new Map();

function clampVideoAspectRatio(ar) {
  if (!Number.isFinite(ar) || ar <= 0) return DEFAULT_VIDEO_AR;
  return Math.max(MIN_VIDEO_AR, Math.min(MAX_VIDEO_AR, ar));
}

function getInitialVideoAspectRatio(item) {
  if (!item) return DEFAULT_VIDEO_AR;
  if (item.provider === "youtube") {
    const rawUrl = item.externalPlayerUrl || item.viewUrl || "";
    if (YOUTUBE_SHORTS_RE.test(rawUrl)) return 9 / 16;
    return DEFAULT_VIDEO_AR;
  }
  if (item.thumbnailUrl && _videoAspectCache.has(item.thumbnailUrl)) {
    return _videoAspectCache.get(item.thumbnailUrl);
  }
  return DEFAULT_VIDEO_AR;
}

function probeVideoAspectRatio(thumbnailUrl, onRatio) {
  if (!thumbnailUrl || typeof Image !== "function" || !isSafeUrl(thumbnailUrl)) return;
  if (_videoAspectCache.has(thumbnailUrl)) {
    onRatio(_videoAspectCache.get(thumbnailUrl));
    return;
  }
  const probe = new Image();
  probe.referrerPolicy = "no-referrer";
  probe.addEventListener(
    "load",
    () => {
      if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
        const ar = clampVideoAspectRatio(probe.naturalWidth / probe.naturalHeight);
        _videoAspectCache.set(thumbnailUrl, ar);
        onRatio(ar);
      }
    },
    { once: true }
  );
  probe.src = thumbnailUrl;
}

function disconnectEmbedResizeObserver(embedEl) {
  if (!embedEl) return;
  const ro = _embedResizeObservers.get(embedEl);
  if (ro) {
    try {
      ro.disconnect();
    } catch {
      // ignore disconnect errors
    }
    _embedResizeObservers.delete(embedEl);
  }
}

function syncGoogleDriveFrameScale(embedEl, frameWrap, iframe, videoAr = DEFAULT_VIDEO_AR) {
  if (!embedEl || !frameWrap || !iframe || !frameWrap.isConnected) return;
  const rect = embedEl.getBoundingClientRect();
  const availW = rect.width;
  const availH = rect.height;
  if (availW <= 0 || availH <= 0) return;

  if (availW < DRIVE_VIRTUAL_MIN_W || availH < DRIVE_VIRTUAL_MIN_H) {
    const ar = clampVideoAspectRatio(videoAr);
    const scale = Math.min(availW / DRIVE_VIRTUAL_MIN_W, availH / DRIVE_VIRTUAL_MIN_H);
    const targetVh = Math.round(DRIVE_VIRTUAL_MIN_W / ar);
    const maxVh = Math.floor(availH / scale);
    const virtualW = DRIVE_VIRTUAL_MIN_W;
    const virtualH = Math.max(DRIVE_VIRTUAL_MIN_H, Math.min(targetVh, maxVh));
    const visW = Math.floor(virtualW * scale);
    const visH = Math.floor(virtualH * scale);
    frameWrap.classList.add("is-scaled-embed");
    frameWrap.style.width = `${visW}px`;
    frameWrap.style.height = `${visH}px`;
    iframe.style.width = `${virtualW}px`;
    iframe.style.height = `${virtualH}px`;
    iframe.style.transform = `scale(${scale.toFixed(4)})`;
  } else {
    frameWrap.classList.remove("is-scaled-embed");
    frameWrap.style.removeProperty("width");
    frameWrap.style.removeProperty("height");
    iframe.style.removeProperty("width");
    iframe.style.removeProperty("height");
    iframe.style.removeProperty("transform");
  }
}

export function createMediaIconSvg(type, size = 14) {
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

export function createWaveformBannerSvg(className = "photo-audio-waveform") {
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

export function clearMediaEmbed(embedEl) {
  if (!embedEl) return;
  disconnectEmbedResizeObserver(embedEl);
  embedEl.querySelectorAll("video, audio").forEach((mediaEl) => {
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
      // ignore media unload errors
    }
  });
  embedEl.querySelectorAll("iframe").forEach((frame) => {
    frame.src = "about:blank";
  });
  embedEl.replaceChildren();
  embedEl.hidden = true;
}

export function resolveMediaStageItem(
  itemOrUrl,
  {
    storageProvider = "",
    mediaType = "",
    thumbnailUrl = null,
    transformLocalUrl = null,
  } = {}
) {
  let rawUrl = "";
  let providerInput = storageProvider || "";
  let typeInput = mediaType || "";
  let thumbInput = thumbnailUrl;

  if (itemOrUrl && typeof itemOrUrl === "object") {
    rawUrl =
      typeof itemOrUrl.url === "string" && itemOrUrl.url.trim()
        ? itemOrUrl.url.trim()
        : (typeof itemOrUrl.file_path === "string" ? itemOrUrl.file_path.trim() : "");
    if (!providerInput && itemOrUrl.storage_provider) providerInput = itemOrUrl.storage_provider;
    if (!typeInput && itemOrUrl.media_type) typeInput = itemOrUrl.media_type;
    if (!thumbInput && itemOrUrl.thumbnail_url) thumbInput = itemOrUrl.thumbnail_url;
  } else if (typeof itemOrUrl === "string") {
    rawUrl = itemOrUrl.trim();
  }

  if (!rawUrl || !isSafeUrl(rawUrl)) return null;

  const resolved = resolveMediaUrl({
    url: rawUrl,
    storage_provider: providerInput || null,
    media_type: typeInput || null,
    thumbnail_url: thumbInput || null,
  });
  if (!resolved) return null;

  const mapUrl = (u) => {
    if (!u || typeof transformLocalUrl !== "function") return u;
    return transformLocalUrl(u);
  };

  const isLocal = resolved.provider === "local" || resolved.isLocalVideo || resolved.isLocalAudio;
  const fullRaw = resolved.fullUrl || resolved.directUrl || resolved.thumbnailUrl || "";
  const directRaw = resolved.directUrl || "";
  const thumbRaw = resolved.hasVisualThumbnail && resolved.thumbnailUrl ? resolved.thumbnailUrl : "";

  const isPdfDoc = Boolean(resolved.isPdf);
  const embedRaw = resolved.embedUrl || "";
  let embedUrl = embedRaw;
  if (isPdfDoc && isLocal && embedRaw) {
    const hashIdx = embedRaw.indexOf("#");
    if (hashIdx >= 0) {
      embedUrl = `${mapUrl(embedRaw.slice(0, hashIdx))}${embedRaw.slice(hashIdx)}`;
    } else {
      embedUrl = mapUrl(embedRaw);
    }
  }

  return {
    provider: resolved.provider || "local",
    mediaType: resolved.mediaType || "photo",
    isImageAsset: Boolean(resolved.isImageAsset),
    isPdf: isPdfDoc,
    isLocalVideo: Boolean(resolved.isLocalVideo),
    isLocalAudio: Boolean(resolved.isLocalAudio),
    hasVisualThumbnail: Boolean(resolved.hasVisualThumbnail && thumbRaw),
    thumbnailUrl: thumbRaw ? mapUrl(thumbRaw) : "",
    fullUrl: fullRaw ? (isLocal ? mapUrl(fullRaw) : fullRaw) : "",
    directUrl: directRaw ? (isLocal ? mapUrl(directRaw) : directRaw) : "",
    embedUrl,
    externalPlayerUrl: resolved.externalPlayerUrl || resolved.viewUrl || "",
    viewUrl: resolved.viewUrl || rawUrl,
  };
}

export function createAudioStageCard(
  item,
  {
    label = "Audio recording",
    classes = DEFAULT_MEDIA_STAGE_CLASSES,
    speakers = [],
    onError = null,
    onOpenSourceLink = null,
    isStillActive = () => true,
  } = {}
) {
  const cls = { ...DEFAULT_MEDIA_STAGE_CLASSES, ...(classes || {}) };
  const card = document.createElement("div");
  card.className = cls.audioCard;

  const header = document.createElement("div");
  header.className = cls.audioHeader;
  header.innerHTML = createWaveformBannerSvg(cls.audioWaveform);
  const headerIcon = document.createElement("span");
  headerIcon.className = cls.audioIcon;
  headerIcon.setAttribute("aria-hidden", "true");
  headerIcon.innerHTML = createMediaIconSvg("audio", 22);
  header.appendChild(headerIcon);
  card.appendChild(header);

  const body = document.createElement("div");
  body.className = cls.audioBody;

  const titleEl = document.createElement("h2");
  titleEl.className = cls.audioTitle;
  titleEl.textContent = item.title || "Family Audio Recording";
  body.appendChild(titleEl);

  const metaParts = [];
  if (item.dateRecorded) metaParts.push(item.dateRecorded);
  if (item.locationSummary) metaParts.push(item.locationSummary);
  if (metaParts.length > 0) {
    const metaEl = document.createElement("div");
    metaEl.className = cls.audioMeta;
    metaEl.textContent = metaParts.join(" · ");
    body.appendChild(metaEl);
  }

  const audioCats =
    Array.isArray(item.categories) && item.categories.length > 0
      ? item.categories
      : (item.category ? [item.category] : []);
  if (audioCats.length > 0) {
    const audioCatsEl = document.createElement("div");
    audioCatsEl.className = cls.audioCategories;
    for (const cat of audioCats) {
      const badge = document.createElement("span");
      badge.className = cls.audioCategoryBadge;
      badge.textContent = cat;
      audioCatsEl.appendChild(badge);
    }
    body.appendChild(audioCatsEl);
  }

  if (item.description && item.description.toLowerCase() !== (item.title || "").toLowerCase()) {
    const descEl = document.createElement("p");
    descEl.className = cls.audioDesc;
    descEl.textContent = item.description;
    body.appendChild(descEl);
  }

  if (Array.isArray(speakers) && speakers.length > 0) {
    const speakersWrap = document.createElement("div");
    speakersWrap.className = cls.audioSpeakers;
    speakersWrap.setAttribute("aria-label", "Speakers and tagged family members");

    for (const sp of speakers) {
      if (!sp || !sp.name) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = cls.audioSpeakerChip;
      chip.dataset.memberId = String(sp.id);
      chip.setAttribute("aria-label", `Open profile for ${sp.name}`);

      const avatarUrl = sp.avatarUrl !== undefined ? sp.avatarUrl : getMemberPortraitUrl(sp.member);
      const initials = sp.initials || getInitials(sp.member?.first_name || sp.member?.second_name, sp.member?.last_name || sp.member?.second_last_name);
      if (avatarUrl) {
        const img = document.createElement("img");
        img.className = cls.audioSpeakerAvatar;
        img.src = avatarUrl;
        img.alt = "";
        img.loading = "lazy";
        img.decoding = "async";
        img.addEventListener(
          "error",
          () => {
            const fallback = document.createElement("span");
            fallback.className = cls.audioSpeakerInitials;
            fallback.setAttribute("aria-hidden", "true");
            fallback.textContent = initials;
            if (img.parentNode) img.parentNode.replaceChild(fallback, img);
          },
          { once: true }
        );
        chip.appendChild(img);
      } else {
        const initialsSpan = document.createElement("span");
        initialsSpan.className = cls.audioSpeakerInitials;
        initialsSpan.setAttribute("aria-hidden", "true");
        initialsSpan.textContent = initials;
        chip.appendChild(initialsSpan);
      }

      const nameSpan = document.createElement("span");
      nameSpan.textContent = sp.name;
      chip.appendChild(nameSpan);
      speakersWrap.appendChild(chip);
    }

    if (speakersWrap.childNodes.length > 0) {
      body.appendChild(speakersWrap);
    }
  }

  const playerWrap = document.createElement("div");
  playerWrap.className = cls.audioPlayer;

  const localAudioUrl = item.fullUrl || item.directUrl;
  if (item.isLocalAudio && localAudioUrl && isSafeUrl(localAudioUrl)) {
    const audio = document.createElement("audio");
    audio.className = cls.audio;
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = localAudioUrl;
    audio.setAttribute("aria-label", label);
    audio.addEventListener(
      "error",
      () => {
        if (isStillActive() && typeof onError === "function") onError("Audio unavailable");
      },
      { once: true }
    );
    playerWrap.appendChild(audio);
  } else if (item.embedUrl && isSafeUrl(item.embedUrl)) {
    const frameWrap = document.createElement("div");
    frameWrap.className = cls.audioFrame;
    const iframe = document.createElement("iframe");
    iframe.className = cls.iframe;
    iframe.src = item.embedUrl;
    iframe.title = label;
    iframe.setAttribute("allow", "autoplay");
    iframe.setAttribute("referrerpolicy", MEDIA_STAGE_REFERRER_POLICY);
    iframe.addEventListener(
      "load",
      () => {
        frameWrap.classList.add(cls.loaded);
      },
      { once: true }
    );
    frameWrap.appendChild(iframe);
    playerWrap.appendChild(frameWrap);

    if (item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
      const openBtn = document.createElement("a");
      openBtn.className = cls.audioOpen;
      openBtn.href = item.externalPlayerUrl;
      openBtn.target = "_blank";
      openBtn.rel = "noopener noreferrer";
      openBtn.textContent = "Open Source";
      playerWrap.appendChild(openBtn);
      if (typeof onOpenSourceLink === "function") {
        onOpenSourceLink(item.externalPlayerUrl, "Open Source");
      }
    }
  } else {
    return null;
  }

  body.appendChild(playerWrap);
  card.appendChild(body);
  return card;
}

export function clearImageAspectRatio(imgEl) {
  if (!imgEl) return;
  imgEl.classList.remove("has-aspect");
  imgEl.style.removeProperty("--img-ar");
}

export function syncImageAspectRatio(imgEl) {
  if (!imgEl) return false;
  if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
    imgEl.style.setProperty("--img-ar", String(imgEl.naturalWidth / imgEl.naturalHeight));
    imgEl.classList.add("has-aspect");
    return true;
  }
  clearImageAspectRatio(imgEl);
  return false;
}

export function renderMediaStageContent({
  item,
  label = "Media preview",
  imgEl,
  embedEl,
  classes = DEFAULT_MEDIA_STAGE_CLASSES,
  speakers = [],
  fallbackSrc = "",
  onError = () => {},
  onOpenSourceLink = null,
  isStillActive = () => true,
}) {
  const cls = { ...DEFAULT_MEDIA_STAGE_CLASSES, ...(classes || {}) };
  if (!item || !imgEl || !embedEl) {
    onError("Preview unavailable");
    return "error";
  }

  clearMediaEmbed(embedEl);
  imgEl.classList.remove(cls.documentMat);
  clearImageAspectRatio(imgEl);

  if (item.isImageAsset) {
    const primarySrc = item.fullUrl || item.directUrl || item.thumbnailUrl;
    if (!primarySrc || !isSafeUrl(primarySrc)) {
      onError("Preview unavailable");
      return "error";
    }
    imgEl.alt = label;
    imgEl.decoding = "async";
    imgEl.referrerPolicy = "no-referrer";
    if (fallbackSrc && fallbackSrc !== primarySrc) {
      imgEl.dataset.fallbackSrc = fallbackSrc;
    } else {
      delete imgEl.dataset.fallbackSrc;
    }
    imgEl.hidden = false;
    imgEl.src = primarySrc;
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      syncImageAspectRatio(imgEl);
    }
    if (item.mediaType === "document") {
      imgEl.classList.add(cls.documentMat);
    }
    return "image";
  }

  imgEl.hidden = true;
  imgEl.removeAttribute("src");
  delete imgEl.dataset.fallbackSrc;

  if (item.mediaType === "video") {
    if (item.isLocalVideo && item.directUrl && isSafeUrl(item.directUrl)) {
      const video = document.createElement("video");
      video.className = cls.video;
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("playsinline", "");
      video.setAttribute("aria-label", label);
      video.src = item.directUrl;
      video.addEventListener(
        "error",
        () => {
          if (isStillActive()) onError("Video unavailable");
        },
        { once: true }
      );
      embedEl.appendChild(video);
      embedEl.hidden = false;
      return "video";
    }
    if (item.embedUrl && isSafeUrl(item.embedUrl)) {
      const frameWrap = document.createElement("div");
      frameWrap.className = cls.videoFrame;
      if (item.provider) frameWrap.dataset.provider = item.provider;
      const iframe = document.createElement("iframe");
      iframe.className = cls.iframe;
      iframe.src = item.embedUrl;
      iframe.title = label;
      iframe.setAttribute("allow", MEDIA_STAGE_IFRAME_ALLOW);
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("referrerpolicy", MEDIA_STAGE_REFERRER_POLICY);
      iframe.addEventListener(
        "load",
        () => {
          frameWrap.classList.add(cls.loaded);
        },
        { once: true }
      );
      frameWrap.appendChild(iframe);
      embedEl.appendChild(frameWrap);
      embedEl.hidden = false;
      let detectedAr = getInitialVideoAspectRatio(item);
      if (item.provider !== "google_drive") {
        frameWrap.style.setProperty("--video-ar", String(detectedAr));
      } else {
        const updateScale = () => syncGoogleDriveFrameScale(embedEl, frameWrap, iframe, detectedAr);
        updateScale();
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(updateScale);
        }
        if (typeof ResizeObserver === "function") {
          disconnectEmbedResizeObserver(embedEl);
          const ro = new ResizeObserver(updateScale);
          ro.observe(embedEl);
          _embedResizeObservers.set(embedEl, ro);
        }
        if (item.thumbnailUrl) {
          probeVideoAspectRatio(item.thumbnailUrl, (ar) => {
            if (!frameWrap.isConnected || !isStillActive()) return;
            detectedAr = ar;
            updateScale();
          });
        }
      }
      if (
        typeof onOpenSourceLink === "function" &&
        item.provider !== "youtube" &&
        item.externalPlayerUrl &&
        isSafeUrl(item.externalPlayerUrl)
      ) {
        onOpenSourceLink(item.externalPlayerUrl, "Open Source");
      }
      return "video";
    }
    if (typeof onOpenSourceLink === "function" && item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
      onOpenSourceLink(item.externalPlayerUrl, "Open Source");
    }
    onError("Video preview unavailable");
    return "error";
  }

  if (item.mediaType === "audio") {
    const audioCard = createAudioStageCard(item, {
      label,
      classes: cls,
      speakers,
      onError,
      onOpenSourceLink,
      isStillActive,
    });
    if (audioCard) {
      embedEl.appendChild(audioCard);
      embedEl.hidden = false;
      return "audio";
    }
    if (typeof onOpenSourceLink === "function" && item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
      onOpenSourceLink(item.externalPlayerUrl, "Open Source");
    }
    onError("Audio preview unavailable");
    return "error";
  }

  // Non-image documents (PDF, Google Drive document, OneDrive document)
  const docSrc = item.embedUrl || (item.isPdf ? item.directUrl : "");
  if (docSrc && isSafeUrl(docSrc)) {
    const frameWrap = document.createElement("div");
    frameWrap.className = cls.docFrame;
    const iframe = document.createElement("iframe");
    iframe.className = cls.iframe;
    iframe.src = docSrc;
    iframe.title = label;
    iframe.setAttribute("referrerpolicy", MEDIA_STAGE_REFERRER_POLICY);
    iframe.addEventListener(
      "load",
      () => {
        frameWrap.classList.add(cls.loaded);
      },
      { once: true }
    );
    frameWrap.appendChild(iframe);
    embedEl.appendChild(frameWrap);
    embedEl.hidden = false;
    if (
      typeof onOpenSourceLink === "function" &&
      item.externalPlayerUrl &&
      isSafeUrl(item.externalPlayerUrl) &&
      item.provider !== "local"
    ) {
      onOpenSourceLink(item.externalPlayerUrl, "Open Source");
    }
    return "document";
  }

  if (typeof onOpenSourceLink === "function" && item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
    onOpenSourceLink(item.externalPlayerUrl, "Open Source");
  }
  onError("Document preview unavailable");
  return "error";
}
