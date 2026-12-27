/**
 * CodeFrame Zero-Retention Memory Vault
 * - Enforces strict file size limits (Images <= 8 MB, Videos <= 200 MB)
 * - Uses zero persistent browser storage (no localStorage, sessionStorage, cookies, IndexedDB, or Cache API)
 * - Tracks all ObjectURLs, TypedArrays, canvases, video elements, streams, and timers
 * - Immediately scrubs/zeros buffers and revokes URLs on clear, visual purge, or page exit
 */

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;   // 8 MB (8,388,608 bytes)
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB (209,715,200 bytes)

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|ogg)$/i;

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function classifyAndValidateFile(file) {
  if (!file) return { ok: false, error: 'No file selected.' };

  const type = (file.type || '').toLowerCase();
  const name = file.name || '';
  const isImage = type.startsWith('image/') || (!type && IMAGE_EXT_RE.test(name));
  const isVideo = type.startsWith('video/') || (!type && VIDEO_EXT_RE.test(name));

  if (!isImage && !isVideo) {
    return {
      ok: false,
      error: `Unsupported file type ("${file.type || name}"). Upload a photo (JPG, PNG, WebP, GIF, AVIF, BMP) or video (MP4, WebM, MOV, OGG).`
    };
  }

  if (isImage && file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image is ${formatBytes(file.size)}, which exceeds the strict 8 MB limit. Please choose a smaller image.`
    };
  }

  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      error: `Video is ${formatBytes(file.size)}, which exceeds the strict 200 MB limit. Please trim or compress the video.`
    };
  }

  if (file.size === 0) {
    return { ok: false, error: 'Selected file is empty (0 B).' };
  }

  return { ok: true, kind: isImage ? 'image' : 'video' };
}

export function createPrivacyVault(onUpdate) {
  const objectUrls = new Set();
  const buffers = new Set();
  const canvases = new Set();
  const cleanups = new Set();
  let purgeCount = 0;

  function estimateTrackedBytes() {
    let total = 0;
    for (const buf of buffers) {
      total += buf?.byteLength || 0;
    }
    return total;
  }

  function auditStorage() {
    let lsBytes = 0;
    let ssBytes = 0;
    let hasCookie = false;
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i) || '';
        const v = window.localStorage.getItem(k) || '';
        lsBytes += k.length + v.length;
      }
    } catch (_) { /* blocked = good */ }
    try {
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i) || '';
        const v = window.sessionStorage.getItem(k) || '';
        ssBytes += k.length + v.length;
      }
    } catch (_) { /* blocked = good */ }
    try {
      hasCookie = document.cookie.trim().length > 0;
    } catch (_) { /* blocked = good */ }

    return {
      lsBytes,
      ssBytes,
      hasCookie,
      trackedRAM: estimateTrackedBytes(),
      objectUrlCount: objectUrls.size,
      purgeCount
    };
  }

  function notify() {
    if (typeof onUpdate === 'function') onUpdate(auditStorage());
  }

  function trackObjectUrl(fileOrBlob) {
    const url = URL.createObjectURL(fileOrBlob);
    objectUrls.add(url);
    notify();
    return url;
  }

  function revokeObjectUrl(url) {
    if (!url) return false;
    if (objectUrls.has(url)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      objectUrls.delete(url);
      notify();
      return true;
    }
    try { URL.revokeObjectURL(url); } catch (_) {}
    return false;
  }

  function trackBuffer(typedArray) {
    if (typedArray && typedArray.buffer) {
      buffers.add(typedArray);
      notify();
    }
    return typedArray;
  }

  function zeroAndReleaseBuffer(typedArray) {
    if (!typedArray) return 0;
    const len = typedArray.byteLength || 0;
    try {
      if (typeof typedArray.fill === 'function') typedArray.fill(0);
    } catch (_) {}
    buffers.delete(typedArray);
    notify();
    return len;
  }

  function registerCanvas(canvas) {
    if (canvas) canvases.add(canvas);
  }

  function registerCleanup(fn) {
    if (typeof fn === 'function') cleanups.add(fn);
  }

  function revokeAllObjectUrls() {
    let count = 0;
    for (const url of Array.from(objectUrls)) {
      try { URL.revokeObjectURL(url); } catch (_) {}
      objectUrls.delete(url);
      count++;
    }
    notify();
    return count;
  }

  function scrubElementBuffers(videoEl, fileInputEl, svgContainerEl) {
    if (videoEl) {
      try {
        videoEl.onloadedmetadata = null;
        videoEl.onended = null;
        videoEl.onerror = null;
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.srcObject = null;
        videoEl.load();
      } catch (_) {}
    }
    if (fileInputEl) {
      try { fileInputEl.value = ''; } catch (_) {}
    }
    if (svgContainerEl) {
      svgContainerEl.innerHTML = '';
    }
  }

  function clearCanvases() {
    let count = 0;
    for (const c of canvases) {
      try {
        const ctx = c.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, c.width, c.height);
        c.width = 0;
        c.height = 0;
        count++;
      } catch (_) {
        try { c.width = 0; c.height = 0; count++; } catch (__) {}
      }
    }
    return count;
  }

  function purgeAll(reason = 'manual') {
    for (const fn of cleanups) {
      try { fn(reason); } catch (_) {}
    }

    let zeroedBytes = 0;
    for (const buf of Array.from(buffers)) {
      zeroedBytes += buf?.byteLength || 0;
      try {
        if (typeof buf.fill === 'function') buf.fill(0);
      } catch (_) {}
      buffers.delete(buf);
    }

    const revokedUrls = revokeAllObjectUrls();
    const clearedCanvases = clearCanvases();

    // Defensive check: ensure our own app never leaves any stray Cache API / storage entry
    if (typeof window.caches !== 'undefined') {
      try {
        window.caches.keys().then((keys) => {
          keys.forEach((k) => {
            if (k.toLowerCase().includes('codeframe')) window.caches.delete(k);
          });
        }).catch(() => {});
      } catch (_) {}
    }

    purgeCount++;
    notify();

    return {
      reason,
      revokedUrls,
      zeroedBytes,
      clearedCanvases,
      audit: auditStorage()
    };
  }

  // Automatic zero-retention wipe when leaving, refreshing, or closing the tab
  const handleExit = () => purgeAll('page-exit');
  window.addEventListener('pagehide', handleExit);
  window.addEventListener('beforeunload', handleExit);
  window.addEventListener('unload', handleExit);

  return {
    trackObjectUrl,
    revokeObjectUrl,
    revokeAllObjectUrls,
    trackBuffer,
    zeroAndReleaseBuffer,
    registerCanvas,
    registerCleanup,
    scrubElementBuffers,
    auditStorage,
    purgeAll,
    notify
  };
}
