// Shared media stage renderer for photos, image documents, PDFs, local/cloud videos, and audio.
// Used by both the public Media gallery lightbox (js/pages/media.js) and Admin Media Library (local_admin/media-library.js).
import { getInitials } from "../core/format.js";
import { isSafeUrl, resolveMediaUrl, getMemberPortraitUrl } from "../core/media.js";

export const DEFAULT_MEDIA_STAGE_CLASSES = Object.freeze({
  documentMat: "is-document-mat",
  video: "photo-lightbox-video",
  videoWrap: "photo-lightbox-video-wrap",
  videoTap: "photo-lightbox-video-tap",
  videoControls: "photo-lightbox-video-controls",
  videoBtn: "photo-lightbox-video-btn",
  videoTime: "photo-lightbox-video-time",
  videoSeekWrap: "photo-lightbox-video-seek-wrap",
  videoSeekTrack: "photo-lightbox-video-seek-track",
  videoSeekBuffer: "photo-lightbox-video-seek-buffer",
  videoSeekFill: "photo-lightbox-video-seek-fill",
  videoSeek: "photo-lightbox-video-seek",
  videoVolume: "photo-lightbox-video-volume",
  videoVolPanel: "photo-lightbox-video-vol-panel",
  videoVolSliderWrap: "photo-lightbox-video-vol-slider-wrap",
  videoVolTrack: "photo-lightbox-video-vol-track",
  videoVolFill: "photo-lightbox-video-vol-fill",
  videoVolInput: "photo-lightbox-video-vol-input",
  videoVolMute: "photo-lightbox-video-vol-mute",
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

const DEFAULT_VIDEO_AR = 16 / 9;
const MIN_VIDEO_AR = 0.4;
const MAX_VIDEO_AR = 2.5;
const YOUTUBE_SHORTS_RE = /\/shorts\//i;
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

const _embedCleanupMap = new WeakMap();

function registerEmbedCleanup(embedEl, fn) {
  if (!embedEl || typeof fn !== "function") return;
  let list = _embedCleanupMap.get(embedEl);
  if (!list) {
    list = [];
    _embedCleanupMap.set(embedEl, list);
  }
  list.push(fn);
}

function runEmbedCleanups(embedEl) {
  if (!embedEl) return;
  const list = _embedCleanupMap.get(embedEl);
  if (!list) return;
  for (const fn of list) {
    try {
      fn();
    } catch {
      // ignore cleanup errors
    }
  }
  _embedCleanupMap.delete(embedEl);
}

function createPauseIconSvg(size = 24) {
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
    `<rect x="6" y="5" width="4" height="14" rx="1"></rect>` +
    `<rect x="14" y="5" width="4" height="14" rx="1"></rect>` +
    `</svg>`
  );
}

function createVolumeIconSvg(muted, size = 15) {
  if (muted) {
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"></polygon>` +
      `<line x1="22" y1="9" x2="16" y2="15"></line>` +
      `<line x1="16" y1="9" x2="22" y2="15"></line>` +
      `</svg>`
    );
  }
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"></polygon>` +
    `<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>` +
    `<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>` +
    `</svg>`
  );
}

function createFullscreenIconSvg(isFullscreen, size = 15) {
  if (isFullscreen) {
    return (
      `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      `<polyline points="4 14 10 14 10 20"></polyline>` +
      `<polyline points="20 10 14 10 14 4"></polyline>` +
      `<line x1="14" y1="10" x2="21" y2="3"></line>` +
      `<line x1="3" y1="21" x2="10" y2="14"></line>` +
      `</svg>`
    );
  }
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<polyline points="15 3 21 3 21 9"></polyline>` +
    `<polyline points="9 21 3 21 3 15"></polyline>` +
    `<line x1="21" y1="3" x2="14" y2="10"></line>` +
    `<line x1="3" y1="21" x2="10" y2="14"></line>` +
    `</svg>`
  );
}

function formatVideoTime(rawSeconds) {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) return "0:00";
  const total = Math.floor(rawSeconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function mountNativeVideoPlayer(embedEl, src, { label, posterUrl, cls, isStillActive, onFallback, onFatalError }) {
  const wrap = document.createElement("div");
  wrap.className = `${cls.videoWrap} controls-visible`;

  const video = document.createElement("video");
  video.className = cls.video;
  video.controls = false;
  video.playsInline = true;
  video.preload = "metadata";
  video.setAttribute("playsinline", "");
  video.setAttribute("aria-label", label);
  if (posterUrl && isSafeUrl(posterUrl)) {
    video.poster = posterUrl;
  }

  const tapLayer = document.createElement("div");
  tapLayer.className = cls.videoTap;
  tapLayer.setAttribute("aria-hidden", "true");

  const controlsBar = document.createElement("div");
  controlsBar.className = cls.videoControls;

  const playPauseBtn = document.createElement("button");
  playPauseBtn.type = "button";
  playPauseBtn.className = cls.videoBtn;
  playPauseBtn.setAttribute("aria-label", "Play");
  playPauseBtn.innerHTML = createMediaIconSvg("video", 14);

  const timeEl = document.createElement("span");
  timeEl.className = cls.videoTime;
  timeEl.textContent = "0:00 / 0:00";

  const seekWrap = document.createElement("div");
  seekWrap.className = cls.videoSeekWrap;

  const seekTrack = document.createElement("div");
  seekTrack.className = cls.videoSeekTrack;

  const seekBuffer = document.createElement("div");
  seekBuffer.className = cls.videoSeekBuffer;

  const seekFill = document.createElement("div");
  seekFill.className = cls.videoSeekFill;

  seekTrack.appendChild(seekBuffer);
  seekTrack.appendChild(seekFill);

  const seekInput = document.createElement("input");
  seekInput.type = "range";
  seekInput.className = cls.videoSeek;
  seekInput.min = "0";
  seekInput.max = "1000";
  seekInput.step = "1";
  seekInput.value = "0";
  seekInput.setAttribute("aria-label", "Seek video");
  seekInput.setAttribute("aria-valuetext", "0:00 of 0:00");

  seekWrap.appendChild(seekTrack);
  seekWrap.appendChild(seekInput);

  const volumeWrap = document.createElement("div");
  volumeWrap.className = cls.videoVolume;

  const muteBtn = document.createElement("button");
  muteBtn.type = "button";
  muteBtn.className = cls.videoBtn;
  muteBtn.setAttribute("aria-label", "Audio volume");
  muteBtn.innerHTML = createVolumeIconSvg(false, 14);

  const volPanel = document.createElement("div");
  volPanel.className = cls.videoVolPanel;

  const volSliderWrap = document.createElement("div");
  volSliderWrap.className = cls.videoVolSliderWrap;

  const volTrack = document.createElement("div");
  volTrack.className = cls.videoVolTrack;

  const volFill = document.createElement("div");
  volFill.className = cls.videoVolFill;
  volTrack.appendChild(volFill);

  const volInput = document.createElement("input");
  volInput.type = "range";
  volInput.className = cls.videoVolInput;
  volInput.min = "0";
  volInput.max = "100";
  volInput.step = "1";
  volInput.value = "100";
  volInput.setAttribute("aria-label", "Volume");
  volInput.setAttribute("aria-valuetext", "100%");

  volSliderWrap.appendChild(volTrack);
  volSliderWrap.appendChild(volInput);

  const volMuteBtn = document.createElement("button");
  volMuteBtn.type = "button";
  volMuteBtn.className = `${cls.videoBtn} ${cls.videoVolMute}`;
  volMuteBtn.setAttribute("aria-label", "Mute");
  volMuteBtn.innerHTML = createVolumeIconSvg(false, 12);

  volPanel.appendChild(volSliderWrap);
  volPanel.appendChild(volMuteBtn);
  volumeWrap.appendChild(muteBtn);
  volumeWrap.appendChild(volPanel);

  const fsBtn = document.createElement("button");
  fsBtn.type = "button";
  fsBtn.className = cls.videoBtn;
  fsBtn.setAttribute("aria-label", "Fullscreen");
  fsBtn.innerHTML = createFullscreenIconSvg(false, 14);

  controlsBar.appendChild(playPauseBtn);
  controlsBar.appendChild(timeEl);
  controlsBar.appendChild(seekWrap);
  controlsBar.appendChild(volumeWrap);
  controlsBar.appendChild(fsBtn);

  let hideTimer = null;
  let isSeeking = false;
  let isVolumeOpen = false;
  let lastNonZeroVolume = 1;

  const isCompactViewport = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 768px)").matches;

  const setVolumeOpen = (open) => {
    isVolumeOpen = Boolean(open);
    volumeWrap.classList.toggle("is-open", isVolumeOpen);
    muteBtn.setAttribute("aria-expanded", isVolumeOpen ? "true" : "false");
    if (isVolumeOpen) {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      wrap.classList.add("controls-visible");
    } else {
      scheduleHideControls();
    }
  };

  const clearTimers = () => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  };

  const scheduleHideControls = () => {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (video.paused || video.ended || isSeeking || isVolumeOpen) return;
    hideTimer = setTimeout(() => {
      if (!video.paused && !video.ended && !isSeeking && !isVolumeOpen) {
        wrap.classList.remove("controls-visible");
      }
      hideTimer = null;
    }, 2600);
  };

  const showControls = () => {
    wrap.classList.add("controls-visible");
    scheduleHideControls();
  };

  const syncPlayState = () => {
    const playing = !video.paused && !video.ended;
    wrap.classList.toggle("is-playing", playing);
    playPauseBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
    playPauseBtn.innerHTML = playing ? createPauseIconSvg(14) : createMediaIconSvg("video", 14);
    if (playing) {
      wrap.classList.add("is-started");
      showControls();
    } else {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      wrap.classList.add("controls-visible");
    }
  };

  const syncVolumeState = () => {
    const rawVol = Number.isFinite(video.volume) ? Math.max(0, Math.min(1, video.volume)) : 1;
    if (rawVol > 0) lastNonZeroVolume = rawVol;
    const effectiveVol = video.muted ? 0 : rawVol;
    const pct = Math.round(effectiveVol * 100);
    const muted = pct === 0;
    volInput.value = String(pct);
    volInput.setAttribute("aria-valuetext", `${pct}%`);
    volFill.style.width = `${pct}%`;
    muteBtn.setAttribute("aria-label", isCompactViewport() ? "Audio volume" : (muted ? "Unmute" : "Mute"));
    muteBtn.innerHTML = createVolumeIconSvg(muted, 14);
    volMuteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    volMuteBtn.innerHTML = createVolumeIconSvg(muted, 12);
  };

  const toggleMute = () => {
    if (video.muted || video.volume === 0) {
      video.muted = false;
      video.volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : 1;
    } else {
      if (video.volume > 0) lastNonZeroVolume = video.volume;
      video.muted = true;
    }
    syncVolumeState();
    showControls();
  };

  const syncProgress = () => {
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const current = isSeeking && duration > 0
      ? (Number(seekInput.value) / 1000) * duration
      : (Number.isFinite(video.currentTime) ? video.currentTime : 0);
    const pct = duration > 0 ? Math.max(0, Math.min(100, (current / duration) * 100)) : 0;

    if (!isSeeking) {
      seekInput.value = String(Math.round(pct * 10));
    }
    seekFill.style.width = `${pct.toFixed(2)}%`;

    const curText = formatVideoTime(current);
    const durText = formatVideoTime(duration);
    timeEl.textContent = `${curText} / ${durText}`;
    seekInput.setAttribute("aria-valuetext", `${curText} of ${durText}`);

    if (duration > 0 && video.buffered && video.buffered.length > 0) {
      try {
        const bufEnd = video.buffered.end(video.buffered.length - 1);
        const bufPct = Math.max(0, Math.min(100, (bufEnd / duration) * 100));
        seekBuffer.style.width = `${bufPct.toFixed(2)}%`;
      } catch {
        // ignore buffered range read errors
      }
    }
  };

  const togglePlay = () => {
    if (isVolumeOpen) setVolumeOpen(false);
    if (video.paused || video.ended) {
      const p = video.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } else {
      video.pause();
    }
    showControls();
  };

  const toggleFullscreen = () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn === "function") exitFn.call(document)?.catch?.(() => {});
      return;
    }
    if (typeof wrap.requestFullscreen === "function") {
      wrap.requestFullscreen().catch(() => {
        if (typeof video.webkitEnterFullscreen === "function") video.webkitEnterFullscreen();
      });
    } else if (typeof video.webkitEnterFullscreen === "function") {
      video.webkitEnterFullscreen();
    } else if (typeof video.requestFullscreen === "function") {
      video.requestFullscreen().catch(() => {});
    }
  };

  const syncFullscreenIcon = () => {
    const isFs = Boolean(
      (document.fullscreenElement && (document.fullscreenElement === wrap || document.fullscreenElement === video)) ||
      (document.webkitFullscreenElement && (document.webkitFullscreenElement === wrap || document.webkitFullscreenElement === video))
    );
    wrap.classList.toggle("is-fullscreen", isFs);
    fsBtn.setAttribute("aria-label", isFs ? "Exit fullscreen" : "Fullscreen");
    fsBtn.innerHTML = createFullscreenIconSvg(isFs, 14);
  };

  const onOutsidePointerDown = (e) => {
    if (isVolumeOpen && !volumeWrap.contains(e.target)) {
      setVolumeOpen(false);
    }
  };

  document.addEventListener("fullscreenchange", syncFullscreenIcon);
  document.addEventListener("webkitfullscreenchange", syncFullscreenIcon);
  document.addEventListener("pointerdown", onOutsidePointerDown);
  registerEmbedCleanup(embedEl, () => {
    clearTimers();
    document.removeEventListener("fullscreenchange", syncFullscreenIcon);
    document.removeEventListener("webkitfullscreenchange", syncFullscreenIcon);
    document.removeEventListener("pointerdown", onOutsidePointerDown);
  });

  controlsBar.addEventListener("click", (e) => e.stopPropagation());
  controlsBar.addEventListener("touchstart", (e) => {
    e.stopPropagation();
    showControls();
  }, { passive: true });
  wrap.addEventListener("mousemove", showControls, { passive: true });

  tapLayer.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isVolumeOpen) {
      setVolumeOpen(false);
      return;
    }
    togglePlay();
  });

  tapLayer.addEventListener("dblclick", (e) => {
    if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      e.stopPropagation();
      toggleFullscreen();
    }
  });

  playPauseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    togglePlay();
  });

  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isCompactViewport()) {
      setVolumeOpen(!isVolumeOpen);
    } else {
      toggleMute();
    }
  });

  volMuteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
  });

  volInput.addEventListener("input", (e) => {
    e.stopPropagation();
    const val = Math.max(0, Math.min(1, Number(volInput.value) / 100));
    video.volume = val;
    video.muted = val === 0;
    if (val > 0) lastNonZeroVolume = val;
    syncVolumeState();
    showControls();
  });

  fsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFullscreen();
    showControls();
  });

  const commitSeek = () => {
    if (!isSeeking) return;
    isSeeking = false;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (duration > 0) {
      video.currentTime = (Number(seekInput.value) / 1000) * duration;
    }
    syncProgress();
    scheduleHideControls();
  };

  seekInput.addEventListener("pointerdown", () => {
    isSeeking = true;
    showControls();
  });
  seekInput.addEventListener("touchstart", () => {
    isSeeking = true;
    showControls();
  }, { passive: true });
  seekInput.addEventListener("input", () => {
    isSeeking = true;
    syncProgress();
    showControls();
  });
  seekInput.addEventListener("change", commitSeek);
  seekInput.addEventListener("pointerup", commitSeek);
  seekInput.addEventListener("pointercancel", commitSeek);
  seekInput.addEventListener("touchend", commitSeek, { passive: true });
  seekInput.addEventListener("touchcancel", commitSeek, { passive: true });

  video.addEventListener("play", syncPlayState);
  video.addEventListener("pause", syncPlayState);
  video.addEventListener("ended", syncPlayState);
  video.addEventListener("volumechange", syncVolumeState);
  video.addEventListener("loadedmetadata", syncProgress);
  video.addEventListener("durationchange", syncProgress);
  video.addEventListener("timeupdate", syncProgress);
  video.addEventListener("progress", syncProgress);

  video.src = src;
  video.addEventListener(
    "error",
    () => {
      if (!isStillActive() || !video.isConnected) return;
      if (typeof onFallback === "function" && onFallback()) return;
      onFatalError("Video unavailable");
    },
    { once: true }
  );

  wrap.appendChild(video);
  wrap.appendChild(tapLayer);
  wrap.appendChild(controlsBar);
  embedEl.appendChild(wrap);
  embedEl.hidden = false;
  syncPlayState();
  syncVolumeState();
  syncProgress();
  return wrap;
}

export function clearMediaEmbed(embedEl) {
  if (!embedEl) return;
  runEmbedCleanups(embedEl);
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
    streamUrl: resolved.streamUrl || "",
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

  const appendAudioIframe = () => {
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
  };

  const localAudioUrl = item.fullUrl || item.directUrl;
  const audioStreamUrl = item.streamUrl && isSafeUrl(item.streamUrl) ? item.streamUrl : "";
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
  } else if (audioStreamUrl) {
    const audio = document.createElement("audio");
    audio.className = cls.audio;
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = audioStreamUrl;
    audio.setAttribute("aria-label", label);
    audio.addEventListener(
      "error",
      () => {
        if (!isStillActive() || !audio.isConnected) return;
        if (item.embedUrl && isSafeUrl(item.embedUrl)) {
          playerWrap.replaceChildren();
          appendAudioIframe();
        } else if (typeof onError === "function") {
          onError("Audio unavailable");
        }
      },
      { once: true }
    );
    playerWrap.appendChild(audio);
    if (typeof onOpenSourceLink === "function" && item.externalPlayerUrl && isSafeUrl(item.externalPlayerUrl)) {
      onOpenSourceLink(item.externalPlayerUrl, "Open Source");
    }
  } else if (item.embedUrl && isSafeUrl(item.embedUrl)) {
    appendAudioIframe();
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
    const mountVideoIframe = () => {
      const frameWrap = document.createElement("div");
      frameWrap.className = cls.videoFrame;
      if (item.provider) frameWrap.dataset.provider = item.provider;
      frameWrap.style.setProperty("--video-ar", String(getInitialVideoAspectRatio(item)));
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
      if (item.provider === "google_drive" && item.thumbnailUrl) {
        probeVideoAspectRatio(item.thumbnailUrl, (ar) => {
          if (!frameWrap.isConnected || !isStillActive()) return;
          frameWrap.style.setProperty("--video-ar", String(ar));
        });
      }
      if (
        typeof onOpenSourceLink === "function" &&
        item.provider !== "youtube" &&
        item.externalPlayerUrl &&
        isSafeUrl(item.externalPlayerUrl)
      ) {
        onOpenSourceLink(item.externalPlayerUrl, "Open Source");
      }
    };

    const nativeVideoUrl =
      item.isLocalVideo && item.directUrl && isSafeUrl(item.directUrl)
        ? item.directUrl
        : (item.streamUrl && isSafeUrl(item.streamUrl) ? item.streamUrl : "");

    if (nativeVideoUrl) {
      mountNativeVideoPlayer(embedEl, nativeVideoUrl, {
        label,
        posterUrl: item.thumbnailUrl,
        cls,
        isStillActive,
        onFallback: () => {
          if (!item.isLocalVideo && item.embedUrl && isSafeUrl(item.embedUrl)) {
            clearMediaEmbed(embedEl);
            mountVideoIframe();
            return true;
          }
          return false;
        },
        onFatalError: onError,
      });
      if (
        !item.isLocalVideo &&
        typeof onOpenSourceLink === "function" &&
        item.externalPlayerUrl &&
        isSafeUrl(item.externalPlayerUrl)
      ) {
        onOpenSourceLink(item.externalPlayerUrl, "Open Source");
      }
      return "video";
    }
    if (item.embedUrl && isSafeUrl(item.embedUrl)) {
      mountVideoIframe();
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
