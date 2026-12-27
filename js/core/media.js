// URL safety, media resolution, and avatar fallback helpers
import { getInitials } from "./format.js";

  // Optional Cloudflare Worker base URL for streaming Google Drive videos/audio into native <video>/<audio>.
  // See cloudflare_worker/README.md. Example: "https://family-drive-proxy.<subdomain>.workers.dev"
  const DRIVE_STREAM_PROXY_BASE = "https://family-drive-proxy.elcorreodetatica.workers.dev";

  const LOCAL_VIDEO_PATH_RE = /^(?:res\/media\/video|local_media\/video)\//i;
  const LOCAL_AUDIO_PATH_RE = /^(?:res\/media\/audio|local_media\/audio)\//i;
  const IMAGE_ASSET_EXT_RE = /\.(?:jpe?g|png|webp|gif|avif)$/i;
  const PDF_EXT_RE = /\.pdf$/i;
  const VIDEO_EXT_RE = /\.(?:mp4|mov|webm|m4v|ogv)$/i;
  const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|ogg|aac|flac)$/i;
  const DOC_EXT_RE = /\.(?:pdf|docx?|xlsx?|pptx?|txt|csv)$/i;

  function _normalizeMediaType(rawType, normPath, provider, isLocalVideo, isLocalAudio) {
    const t = typeof rawType === "string" ? rawType.trim().toLowerCase() : "";
    if (t === "photo" || t === "image") return "photo";
    if (t === "video") return "video";
    if (t === "document" || t === "doc" || t === "pdf") return "document";
    if (t === "audio") return "audio";

    if (provider === "youtube" || isLocalVideo || VIDEO_EXT_RE.test(normPath)) return "video";
    if (isLocalAudio || AUDIO_EXT_RE.test(normPath)) return "audio";
    if (DOC_EXT_RE.test(normPath)) return "document";
    return "photo";
  }

const PROFILE_PHOTO_CATEGORY = "Profile Photos";

  function isProfilePhotoCategory(category) {
    return String(category || "").trim().toLowerCase() === "profile photos";
  }

  function isProfilePhotoMedia(media) {
    if (!media || typeof media !== "object") return false;
    if (Array.isArray(media.categories) && media.categories.length > 0) {
      return media.categories.some(isProfilePhotoCategory);
    }
    return isProfilePhotoCategory(media.category);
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


  function _hostnameMatches(hostname, domain) {
    const h = String(hostname || "").toLowerCase();
    const d = String(domain || "").toLowerCase();
    return h === d || h.endsWith("." + d);
  }

  function _parseYouTubeStartSeconds(rawValue) {
    if (rawValue === null || rawValue === undefined) return 0;
    const s = String(rawValue).trim().toLowerCase();
    if (!s) return 0;
    if (/^\d+$/.test(s)) {
      const n = parseInt(s, 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const match = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (!match || (!match[1] && !match[2] && !match[3])) return 0;
    const hours = match[1] ? parseInt(match[1], 10) : 0;
    const minutes = match[2] ? parseInt(match[2], 10) : 0;
    const seconds = match[3] ? parseInt(match[3], 10) : 0;
    const total = hours * 3600 + minutes * 60 + seconds;
    return Number.isFinite(total) && total > 0 ? total : 0;
  }

  function resolveMediaUrl(rawUrlOrItem, storageProvider, rawMediaTypeArg) {
    let rawUrl = rawUrlOrItem;
    let providerInput = storageProvider;
    let rawMediaType = rawMediaTypeArg;
    let customThumbUrl = null;

    if (rawUrlOrItem && typeof rawUrlOrItem === "object") {
      rawUrl =
        typeof rawUrlOrItem.url === "string" && rawUrlOrItem.url.trim()
          ? rawUrlOrItem.url.trim()
          : (typeof rawUrlOrItem.file_path === "string" ? rawUrlOrItem.file_path.trim() : "");
      if (!providerInput && rawUrlOrItem.storage_provider) {
        providerInput = rawUrlOrItem.storage_provider;
      }
      if (!rawMediaType && rawUrlOrItem.media_type) {
        rawMediaType = rawUrlOrItem.media_type;
      }
      if (typeof rawUrlOrItem.thumbnail_url === "string" && isSafeUrl(rawUrlOrItem.thumbnail_url)) {
        customThumbUrl = rawUrlOrItem.thumbnail_url.trim();
      }
    }

    if (!isSafeUrl(rawUrl)) return null;
    const url = rawUrl.trim();
    const provider = providerInput ? String(providerInput).trim().toLowerCase() : "";

    let parsedUrl = null;
    try {
      parsedUrl = new URL(url, "https://local.invalid");
    } catch (_) {
      parsedUrl = null;
    }
    const host = parsedUrl ? parsedUrl.hostname : "";
    const isAbsolute = /^https?:\/\//i.test(url);
    const normPath = (parsedUrl ? parsedUrl.pathname : url).replace(/^\/+/, "");

    // Google Drive
    if (provider === "google_drive" || (isAbsolute && _hostnameMatches(host, "drive.google.com"))) {
      const pathPart = parsedUrl ? parsedUrl.pathname : url;
      const dMatch = pathPart.match(/\/file\/d\/([A-Za-z0-9_-]+)/i);
      const qId = parsedUrl ? parsedUrl.searchParams.get("id") : null;
      const fileId = (dMatch && dMatch[1]) || (qId && /^[A-Za-z0-9_-]+$/.test(qId) ? qId : null);
      if (fileId) {
        const encodedId = encodeURIComponent(fileId);
        const driveThumbUrl = `https://drive.google.com/thumbnail?id=${encodedId}&sz=w600`;
        const driveFullUrl = `https://drive.google.com/thumbnail?id=${encodedId}&sz=w2000`;
        const previewUrl = `https://drive.google.com/file/d/${encodedId}/preview`;
        const mediaType = _normalizeMediaType(rawMediaType, normPath, "google_drive", false, false);
        const isAudio = mediaType === "audio";
        const isVideo = mediaType === "video";
        const isImageAsset = mediaType === "photo";
        const hasVisualThumbnail = !isAudio;
        const proxyBase =
          typeof DRIVE_STREAM_PROXY_BASE === "string"
            ? DRIVE_STREAM_PROXY_BASE.trim().replace(/\/+$/, "")
            : "";
        const streamUrl =
          (isVideo || isAudio) && proxyBase && isSafeUrl(proxyBase)
            ? `${proxyBase}/drive/${encodedId}`
            : null;
        return {
          provider: "google_drive",
          mediaType,
          isImageAsset,
          isPdf: false,
          hasVisualThumbnail,
          viewUrl: previewUrl,
          directUrl: isAudio ? previewUrl : driveFullUrl,
          thumbnailUrl: isAudio ? null : driveThumbUrl,
          fullUrl: isAudio ? previewUrl : driveFullUrl,
          streamUrl,
          embedUrl: previewUrl,
          externalPlayerUrl: previewUrl,
          isLocalVideo: false,
          isLocalAudio: false,
        };
      }
    }

    // YouTube
    if (
      provider === "youtube" ||
      (isAbsolute &&
        (_hostnameMatches(host, "youtube.com") ||
          _hostnameMatches(host, "youtube-nocookie.com") ||
          _hostnameMatches(host, "youtu.be")))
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
        const encodedVideoId = encodeURIComponent(videoId);
        const rawStart = parsedUrl
          ? (parsedUrl.searchParams.get("start") ||
            parsedUrl.searchParams.get("t") ||
            (parsedUrl.hash ? (parsedUrl.hash.match(/(?:^#|&)t=([^&]+)/i) || [])[1] : null))
          : null;
        const startSeconds = _parseYouTubeStartSeconds(rawStart);
        const thumb = `https://i.ytimg.com/vi/${encodedVideoId}/hqdefault.jpg`;
        const embedUrl =
          `https://www.youtube-nocookie.com/embed/${encodedVideoId}?rel=0&playsinline=1` +
          (startSeconds > 0 ? `&start=${startSeconds}` : "");
        const mediaType = _normalizeMediaType(rawMediaType, normPath, "youtube", false, false);
        return {
          provider: "youtube",
          mediaType,
          isImageAsset: false,
          isPdf: false,
          hasVisualThumbnail: true,
          viewUrl: url,
          directUrl: thumb,
          thumbnailUrl: thumb,
          fullUrl: thumb,
          embedUrl,
          externalPlayerUrl: url,
          isLocalVideo: false,
          isLocalAudio: false,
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
      const mediaType = _normalizeMediaType(rawMediaType, normPath, "onedrive", false, false);
      const embedUrl = parsedUrl && /\/embed/i.test(parsedUrl.pathname) ? url : null;
      const isImageAsset = mediaType === "photo";
      const hasVisualThumbnail = mediaType !== "audio" && Boolean(thumbnailUrl);
      return {
        provider: "onedrive",
        mediaType,
        isImageAsset,
        isPdf: false,
        hasVisualThumbnail,
        viewUrl: url,
        directUrl,
        thumbnailUrl: mediaType === "audio" ? null : thumbnailUrl,
        fullUrl: directUrl,
        embedUrl,
        externalPlayerUrl: embedUrl || directUrl,
        isLocalVideo: false,
        isLocalAudio: false,
      };
    }

    // Local / Direct URL classification
    const detectedLocalVideo =
      !isAbsolute && (LOCAL_VIDEO_PATH_RE.test(normPath) || VIDEO_EXT_RE.test(normPath));
    const detectedLocalAudio =
      !isAbsolute && (LOCAL_AUDIO_PATH_RE.test(normPath) || AUDIO_EXT_RE.test(normPath));
    const isPdf = !isAbsolute && PDF_EXT_RE.test(normPath);
    const mediaType = _normalizeMediaType(
      rawMediaType,
      normPath,
      provider || "local",
      detectedLocalVideo,
      detectedLocalAudio
    );

    const isLocalVideo = !isAbsolute && (detectedLocalVideo || mediaType === "video");
    const isLocalAudio = !isAbsolute && (detectedLocalAudio || mediaType === "audio");
    const isImageAsset =
      mediaType === "photo" ||
      (mediaType === "document" && IMAGE_ASSET_EXT_RE.test(normPath));

    if (isLocalVideo) {
      return {
        provider: provider || "local",
        mediaType: "video",
        isImageAsset: false,
        isPdf: false,
        hasVisualThumbnail: false,
        viewUrl: url,
        directUrl: url,
        thumbnailUrl: null,
        fullUrl: url,
        embedUrl: null,
        externalPlayerUrl: url,
        isLocalVideo: true,
        isLocalAudio: false,
      };
    }

    if (isLocalAudio || mediaType === "audio") {
      return {
        provider: provider || "local",
        mediaType: "audio",
        isImageAsset: false,
        isPdf: false,
        hasVisualThumbnail: false,
        viewUrl: url,
        directUrl: url,
        thumbnailUrl: null,
        fullUrl: url,
        embedUrl: null,
        externalPlayerUrl: url,
        isLocalVideo: false,
        isLocalAudio,
      };
    }

    if (isPdf) {
      const pdfEmbedUrl = url.includes("#") ? url : `${url}#view=FitH`;
      return {
        provider: provider || "local",
        mediaType: "document",
        isImageAsset: false,
        isPdf: true,
        hasVisualThumbnail: Boolean(customThumbUrl),
        viewUrl: url,
        directUrl: url,
        thumbnailUrl: customThumbUrl,
        fullUrl: url,
        embedUrl: pdfEmbedUrl,
        externalPlayerUrl: url,
        isLocalVideo: false,
        isLocalAudio: false,
      };
    }

    if (mediaType === "document") {
      return {
        provider: provider || "local",
        mediaType: "document",
        isImageAsset,
        isPdf: false,
        hasVisualThumbnail: isImageAsset,
        viewUrl: url,
        directUrl: url,
        thumbnailUrl: isImageAsset ? url : null,
        fullUrl: url,
        embedUrl: null,
        externalPlayerUrl: url,
        isLocalVideo: false,
        isLocalAudio: false,
      };
    }

    // Local / Direct photo
    return {
      provider: provider || "local",
      mediaType,
      isImageAsset,
      isPdf: false,
      hasVisualThumbnail: isImageAsset,
      viewUrl: url,
      directUrl: url,
      thumbnailUrl: isImageAsset ? url : null,
      fullUrl: url,
      embedUrl: null,
      externalPlayerUrl: null,
      isLocalVideo: false,
      isLocalAudio: false,
    };
  }

  function getMemberPortraitSources(member) {
    if (!member) return null;
    if (member.photo_url) {
      const resolved = resolveMediaUrl(member.photo_url, null);
      if (resolved) {
        const thumbnailUrl = resolved.thumbnailUrl || resolved.directUrl || resolved.fullUrl || null;
        const fullUrl = resolved.fullUrl || resolved.directUrl || resolved.thumbnailUrl || null;
        if (thumbnailUrl || fullUrl) {
          return { thumbnailUrl, fullUrl };
        }
      }
    }
    const mediaList = Array.isArray(member.media) ? member.media : [];
    const preferred = mediaList.find(
      (item) => item && Number(item.is_primary_portrait) === 1 && (item.url || item.file_path)
    );
    if (preferred) {
      const resolved = resolveMediaUrl(preferred.url || preferred.file_path, preferred.storage_provider);
      if (resolved) {
        const thumbnailUrl = resolved.thumbnailUrl || resolved.directUrl || resolved.fullUrl || null;
        const fullUrl = resolved.fullUrl || resolved.directUrl || resolved.thumbnailUrl || null;
        if (thumbnailUrl || fullUrl) {
          return { thumbnailUrl, fullUrl };
        }
      }
    }
    return null;
  }

  function getMemberPortraitUrl(member) {
    const sources = getMemberPortraitSources(member);
    return sources ? (sources.thumbnailUrl || sources.fullUrl) : null;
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

export {
  PROFILE_PHOTO_CATEGORY,
  isProfilePhotoCategory,
  isProfilePhotoMedia,
  isSafeUrl,
  resolveMediaUrl,
  getMemberPortraitSources,
  getMemberPortraitUrl,
  bindAvatarFallback,
  attachRelationAvatarFallbacks,
};
