// URL safety, media resolution, and avatar fallback helpers
import { getInitials } from "./format.js";

  const LOCAL_VIDEO_PATH_RE = /^(?:res\/media\/video|local_media\/video)\//i;
  const VIDEO_EXT_RE = /\.(?:mp4|mov|webm|m4v|ogv)$/i;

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
        const encodedId = encodeURIComponent(fileId);
        const thumbnailUrl = `https://drive.google.com/thumbnail?id=${encodedId}&sz=w600`;
        const fullUrl = `https://drive.google.com/thumbnail?id=${encodedId}&sz=w2000`;
        return {
          provider: "google_drive",
          viewUrl: url,
          directUrl: fullUrl,
          thumbnailUrl,
          fullUrl,
          embedUrl: `https://drive.google.com/file/d/${encodedId}/preview`,
          isLocalVideo: false,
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
        const thumb = `https://img.youtube.com/vi/${encodedVideoId}/hqdefault.jpg`;
        return {
          provider: "youtube",
          viewUrl: url,
          directUrl: thumb,
          thumbnailUrl: thumb,
          fullUrl: thumb,
          embedUrl: `https://www.youtube-nocookie.com/embed/${encodedVideoId}`,
          isLocalVideo: false,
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
        fullUrl: directUrl,
        embedUrl: parsedUrl && /\/embed/i.test(parsedUrl.pathname) ? url : null,
        isLocalVideo: false,
      };
    }

    // Local video files (res/media/video/... or local_media/video/...)
    const normPath = (parsedUrl ? parsedUrl.pathname : url).replace(/^\/+/, "");
    const isLocalVideo =
      !isAbsolute &&
      (LOCAL_VIDEO_PATH_RE.test(normPath) || VIDEO_EXT_RE.test(normPath));
    if (isLocalVideo) {
      return {
        provider: provider || "local",
        viewUrl: url,
        directUrl: url,
        thumbnailUrl: null,
        fullUrl: url,
        embedUrl: null,
        isLocalVideo: true,
      };
    }

    // Local / Direct image or document URL
    return {
      provider: provider || "local",
      viewUrl: url,
      directUrl: url,
      thumbnailUrl: url,
      fullUrl: url,
      embedUrl: null,
      isLocalVideo: false,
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
