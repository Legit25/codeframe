import {
  classifyAndValidateFile,
  createPrivacyVault,
  formatBytes
} from './privacy.js?v=3';
import {
  buildCodeRows,
  computeGridLayout,
  mutateCodeRows,
  renderCodeFrame,
  sampleLuminance
} from './renderer.js?v=3';

// DOM references
const homeView = document.getElementById('homeView');
const outputView = document.getElementById('outputView');
const btnUploadPhoto = document.getElementById('btnUploadPhoto');
const btnUploadVideo = document.getElementById('btnUploadVideo');
const errorMessage = document.getElementById('errorMessage');
const statusMemory = document.getElementById('statusMemory');

const consoleTitle = document.getElementById('consoleTitle');
const consoleStatus = document.getElementById('consoleStatus');
const consoleStage = document.getElementById('consoleStage');
const outputCanvas = document.getElementById('outputCanvas');
const outCtx = outputCanvas.getContext('2d', { alpha: false });

const btnInvert = document.getElementById('btnInvert');
const btnReplay = document.getElementById('btnReplay');
const btnPlayPause = document.getElementById('btnPlayPause');
const btnExportVideo = document.getElementById('btnExportVideo');
const btnSavePng = document.getElementById('btnSavePng');
const btnNewPhoto = document.getElementById('btnNewPhoto');
const btnNewVideo = document.getElementById('btnNewVideo');
const btnClear = document.getElementById('btnClear');

const videoControls = document.getElementById('videoControls');
const videoTime = document.getElementById('videoTime');
const seekBar = document.getElementById('seekBar');
const btnLoop = document.getElementById('btnLoop');
const btnMute = document.getElementById('btnMute');
const footerPolicy = document.getElementById('footerPolicy');
const footerMemory = document.getElementById('footerMemory');

const imageInput = document.getElementById('imageInput');
const videoInput = document.getElementById('videoInput');
const sourceVideo = document.getElementById('sourceVideo');
const samplerCanvas = document.getElementById('samplerCanvas');
const samplerCtx = samplerCanvas.getContext('2d', { willReadFrequently: true });

// Zero-retention vault
const vault = createPrivacyVault((audit) => {
  const label = `${formatBytes(audit.trackedRAM)} Retained`;
  statusMemory.textContent = label;
  footerMemory.textContent = label;
});
vault.registerCanvas(outputCanvas);
vault.registerCanvas(samplerCanvas);

// Session state (strictly in-memory)
let activeKind = null; // 'image' | 'video' | null
let activeObjectUrl = null;
let activeFileBaseName = 'codeframe-output';
let layout = null;
let codeRows = [];
let photoLum = null;
let photoRawRgba = null;
let invertPolarity = false;
let loopEnabled = true;
let rafId = null;
let revealRow = 0;
let frameTick = 0;
let lastVideoSampleMs = 0;
let isSeeking = false;
let dpr = Math.min(2, window.devicePixelRatio || 1);

// Video export state (strictly client-side MediaRecorder)
let mediaRecorder = null;
let recordedChunks = [];
let isExporting = false;
let exportMimeType = '';
let exportExt = 'webm';
let exportStream = null;

function showError(msg) {
  errorMessage.textContent = msg;
  errorMessage.hidden = false;
}

function clearError() {
  errorMessage.textContent = '';
  errorMessage.hidden = true;
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function stopExport(saveFile = false) {
  if (!mediaRecorder && !isExporting) return;
  const recorder = mediaRecorder;
  isExporting = false;

  if (recorder && recorder.state !== 'inactive') {
    if (!saveFile) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
    }
    try { recorder.stop(); } catch (_) {}
  } else if (!saveFile) {
    cleanupExportResources();
  }

  btnExportVideo.textContent = 'Export Video';
  btnExportVideo.classList.remove('active');
}

function cleanupExportResources() {
  mediaRecorder = null;
  recordedChunks = [];
  if (exportStream) {
    try {
      exportStream.getTracks().forEach((t) => t.stop());
    } catch (_) {}
    exportStream = null;
  }
  isExporting = false;
  btnExportVideo.textContent = 'Export Video';
  btnExportVideo.classList.remove('active');
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stripExt(name) {
  const safe = (name || 'codeframe-output').replace(/[^\w.-]+/g, '_');
  const idx = safe.lastIndexOf('.');
  return idx > 0 ? safe.slice(0, idx) : safe;
}

function configureCanvasForLayout(nextLayout) {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  outputCanvas.width = Math.max(1, Math.floor(nextLayout.canvasW * dpr));
  outputCanvas.height = Math.max(1, Math.floor(nextLayout.canvasH * dpr));
  outputCanvas.style.width = `${nextLayout.canvasW}px`;
  outputCanvas.style.height = `${nextLayout.canvasH}px`;
  outCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  samplerCanvas.width = nextLayout.cols;
  samplerCanvas.height = nextLayout.rows;
  samplerCtx.imageSmoothingEnabled = true;
  samplerCtx.imageSmoothingQuality = 'high';
}

function wipeSession(returnHome = false, reason = 'manual') {
  stopExport(false);
  cleanupExportResources();
  stopLoop();

  if (activeObjectUrl) {
    vault.revokeObjectUrl(activeObjectUrl);
    activeObjectUrl = null;
  }

  if (photoLum) {
    vault.zeroAndReleaseBuffer(photoLum);
    photoLum = null;
  }
  if (photoRawRgba) {
    vault.zeroAndReleaseBuffer(photoRawRgba);
    photoRawRgba = null;
  }

  codeRows = [];
  layout = null;
  activeKind = null;
  revealRow = 0;
  frameTick = 0;

  vault.scrubElementBuffers(sourceVideo, imageInput);
  videoInput.value = '';
  vault.purgeAll(reason);

  btnPlayPause.hidden = true;
  btnExportVideo.hidden = true;
  videoControls.hidden = true;
  btnInvert.classList.toggle('active', invertPolarity);

  if (returnHome) {
    outputView.hidden = true;
    homeView.hidden = false;
  }
}

vault.registerCleanup(() => {
  stopExport(false);
  cleanupExportResources();
  stopLoop();
  if (photoLum) {
    try { photoLum.fill(0); } catch (_) {}
    photoLum = null;
  }
  if (photoRawRgba) {
    try { photoRawRgba.fill(0); } catch (_) {}
    photoRawRgba = null;
  }
  codeRows = [];
  vault.scrubElementBuffers(sourceVideo, imageInput);
  videoInput.value = '';
});

function enterOutputView(title) {
  clearError();
  homeView.hidden = true;
  outputView.hidden = false;
  consoleTitle.textContent = title;
}

/* ---------------- PHOTO FLOW (max 8 MB) ---------------- */
function startPhotoReveal() {
  if (!layout || !photoLum) return;
  stopLoop();
  revealRow = 0;
  consoleStatus.textContent = 'Running code output...';

  const totalRows = layout.rows;
  const rowsPerFrame = Math.max(1, Math.ceil(totalRows / 90));

  const step = () => {
    revealRow = Math.min(totalRows, revealRow + rowsPerFrame);
    renderCodeFrame(outCtx, layout, codeRows, photoLum, {
      visibleRows: revealRow,
      showCursor: revealRow < totalRows
    });

    if (revealRow < totalRows) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
      consoleStatus.textContent = 'Completed — source file deleted';
      footerPolicy.textContent = 'Original image deleted from memory. Output remains strictly in local RAM until cleared or exited.';
    }
  };

  rafId = requestAnimationFrame(step);
}

function handlePhotoFile(file) {
  wipeSession(false, 'replace-photo');
  invertPolarity = false;
  btnInvert.classList.remove('active');
  activeFileBaseName = stripExt(file.name);

  const url = vault.trackObjectUrl(file);
  activeObjectUrl = url;
  activeKind = 'image';

  enterOutputView(`${file.name} (${formatBytes(file.size)})`);
  consoleStatus.textContent = 'Reading image...';
  btnPlayPause.hidden = true;
  btnExportVideo.hidden = true;
  btnReplay.hidden = false;
  videoControls.hidden = true;

  const img = new Image();
  img.decoding = 'async';

  img.onload = () => {
    try {
      const stageRect = consoleStage.getBoundingClientRect();
      layout = computeGridLayout(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        stageRect.width - 16,
        stageRect.height - 16,
        220,
        126,
        outCtx
      );
      configureCanvasForLayout(layout);

      samplerCtx.fillStyle = '#000000';
      samplerCtx.fillRect(0, 0, layout.cols, layout.rows);
      samplerCtx.drawImage(img, 0, 0, layout.cols, layout.rows);

      const imageData = samplerCtx.getImageData(0, 0, layout.cols, layout.rows);
      photoRawRgba = new Uint8ClampedArray(imageData.data);
      vault.trackBuffer(photoRawRgba);

      photoLum = sampleLuminance(photoRawRgba, layout.cols, layout.rows, invertPolarity);
      vault.trackBuffer(photoLum);

      codeRows = buildCodeRows(layout.cols, layout.rows);

      // Detach handlers BEFORE clearing src so browser never fires a spurious error
      img.onload = null;
      img.onerror = null;
      img.removeAttribute('src');
      vault.revokeObjectUrl(url);
      activeObjectUrl = null;
      samplerCtx.clearRect(0, 0, samplerCanvas.width, samplerCanvas.height);
      samplerCanvas.width = 0;
      samplerCanvas.height = 0;
      imageInput.value = '';

      startPhotoReveal();
    } catch (err) {
      img.onload = null;
      img.onerror = null;
      img.removeAttribute('src');
      wipeSession(true, 'photo-error');
      showError(`Unable to process this image (${err?.message || 'unknown error'}). Please try another file.`);
    }
  };

  img.onerror = () => {
    if (activeObjectUrl !== url) return;
    img.onload = null;
    img.onerror = null;
    img.removeAttribute('src');
    wipeSession(true, 'photo-load-error');
    showError('Could not load the selected image file. Please try JPG, PNG, WebP, GIF, or BMP.');
  };

  img.src = url;
}

/* ---------------- VIDEO FLOW (max 200 MB, looping + export) ---------------- */
function drawCurrentVideoFrame(timestamp) {
  if (!layout || activeKind !== 'video') return;

  if (timestamp - lastVideoSampleMs >= 32) {
    lastVideoSampleMs = timestamp;
    if (sourceVideo.readyState >= 2) {
      try {
        samplerCtx.drawImage(sourceVideo, 0, 0, layout.cols, layout.rows);
        const imageData = samplerCtx.getImageData(0, 0, layout.cols, layout.rows);
        const lum = sampleLuminance(imageData.data, layout.cols, layout.rows, invertPolarity);

        frameTick++;
        if (frameTick % 2 === 0) {
          mutateCodeRows(codeRows, 30);
        }

        renderCodeFrame(outCtx, layout, codeRows, lum, {
          visibleRows: layout.rows,
          showCursor: false
        });

        lum.fill(0);
      } catch (_) {}
    }

    if (Number.isFinite(sourceVideo.duration) && sourceVideo.duration > 0) {
      if (!isSeeking) {
        seekBar.value = String(Math.round((sourceVideo.currentTime / sourceVideo.duration) * 1000));
        videoTime.textContent = `${formatTime(sourceVideo.currentTime)} / ${formatTime(sourceVideo.duration)}`;
      }
      if (isExporting) {
        const pct = Math.min(99, Math.round((sourceVideo.currentTime / sourceVideo.duration) * 100));
        consoleStatus.textContent = `Exporting video... ${pct}%`;
      }
    }
  }

  if (!sourceVideo.paused && !sourceVideo.ended) {
    rafId = requestAnimationFrame(drawCurrentVideoFrame);
  } else {
    rafId = null;
  }
}

function chooseSupportedVideoMime() {
  const candidates = [
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' }
  ];
  if (typeof MediaRecorder === 'undefined') return null;
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return null;
}

function startVideoExport() {
  if (activeKind !== 'video' || !layout || !outputCanvas.captureStream) {
    consoleStatus.textContent = 'Video export is not supported in this browser.';
    return;
  }

  if (isExporting) {
    stopExport(true);
    return;
  }

  const format = chooseSupportedVideoMime();
  if (!format) {
    consoleStatus.textContent = 'No supported video recording format found in this browser.';
    return;
  }

  exportMimeType = format.mime;
  exportExt = format.ext;
  recordedChunks = [];

  try {
    const canvasStream = outputCanvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];

    // Safely include original audio track if supported by the browser
    try {
      const vidCapture = sourceVideo.captureStream
        ? sourceVideo.captureStream()
        : sourceVideo.mozCaptureStream
          ? sourceVideo.mozCaptureStream()
          : null;
      if (vidCapture) {
        vidCapture.getAudioTracks().forEach((t) => tracks.push(t));
      }
    } catch (_) {}

    exportStream = new MediaStream(tracks);
    mediaRecorder = new MediaRecorder(exportStream, {
      mimeType: exportMimeType,
      videoBitsPerSecond: 6_000_000
    });
  } catch (err) {
    cleanupExportResources();
    consoleStatus.textContent = `Could not start export (${err?.message || 'error'}).`;
    return;
  }

  mediaRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
  };

  mediaRecorder.onstop = () => {
    const chunks = recordedChunks;
    const ext = exportExt;
    const mime = exportMimeType.split(';')[0];
    cleanupExportResources();

    // Restore user's loop preference
    sourceVideo.loop = loopEnabled;

    if (chunks.length > 0) {
      const blob = new Blob(chunks, { type: mime });
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${activeFileBaseName}-codeframe.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        try { URL.revokeObjectURL(dlUrl); } catch (_) {}
      }, 2500);
      consoleStatus.textContent = `Exported .${ext} (local download) — loop active`;
    } else {
      consoleStatus.textContent = 'Export cancelled (no frames recorded)';
    }

    if (activeKind === 'video' && loopEnabled && sourceVideo.paused) {
      sourceVideo.currentTime = 0;
      sourceVideo.play().then(() => {
        btnPlayPause.textContent = 'Pause';
        stopLoop();
        rafId = requestAnimationFrame(drawCurrentVideoFrame);
      }).catch(() => {});
    }
  };

  isExporting = true;
  btnExportVideo.textContent = 'Stop Export';
  btnExportVideo.classList.add('active');
  consoleStatus.textContent = 'Exporting video... 0%';

  // Record cleanly from start to end of one full cycle
  sourceVideo.loop = false;
  const startRecording = () => {
    if (!isExporting || !mediaRecorder) return;
    mediaRecorder.start(250);
    sourceVideo.play().then(() => {
      btnPlayPause.textContent = 'Pause';
      stopLoop();
      rafId = requestAnimationFrame(drawCurrentVideoFrame);
    }).catch(() => {
      stopExport(false);
    });
  };

  if (sourceVideo.currentTime > 0.05) {
    sourceVideo.addEventListener('seeked', startRecording, { once: true });
    sourceVideo.currentTime = 0;
  } else {
    startRecording();
  }
}

function handleVideoFile(file) {
  wipeSession(false, 'replace-video');
  invertPolarity = false;
  loopEnabled = true;
  btnInvert.classList.remove('active');
  btnLoop.classList.add('active');
  btnLoop.textContent = 'Loop: On';
  activeFileBaseName = stripExt(file.name);

  const url = vault.trackObjectUrl(file);
  activeObjectUrl = url;
  activeKind = 'video';

  enterOutputView(`${file.name} (${formatBytes(file.size)})`);
  consoleStatus.textContent = 'Loading video locally...';
  btnPlayPause.hidden = false;
  btnPlayPause.textContent = 'Pause';
  btnExportVideo.hidden = false;
  btnExportVideo.textContent = 'Export Video';
  btnExportVideo.classList.remove('active');
  btnReplay.hidden = true;
  videoControls.hidden = false;
  btnMute.textContent = 'Unmute';
  sourceVideo.muted = true;
  sourceVideo.loop = true;
  seekBar.value = '0';
  videoTime.textContent = '0:00 / 0:00';
  footerPolicy.textContent = 'Playing locally in a loop. Deleted automatically when cleared or when you leave this page.';

  sourceVideo.onloadedmetadata = () => {
    if (activeObjectUrl !== url) return;
    const stageRect = consoleStage.getBoundingClientRect();
    layout = computeGridLayout(
      sourceVideo.videoWidth || 640,
      sourceVideo.videoHeight || 360,
      stageRect.width - 16,
      stageRect.height - 16,
      176,
      100,
      outCtx
    );
    configureCanvasForLayout(layout);
    codeRows = buildCodeRows(layout.cols, layout.rows);
    videoTime.textContent = `0:00 / ${formatTime(sourceVideo.duration)}`;
    consoleStatus.textContent = 'Live code running (loop on)';
    lastVideoSampleMs = 0;

    sourceVideo.play().then(() => {
      if (activeObjectUrl !== url) return;
      stopLoop();
      rafId = requestAnimationFrame(drawCurrentVideoFrame);
    }).catch(() => {
      if (activeObjectUrl !== url) return;
      btnPlayPause.textContent = 'Play';
      consoleStatus.textContent = 'Ready — press Play';
      drawCurrentVideoFrame(performance.now() + 50);
    });
  };

  sourceVideo.onended = () => {
    if (activeObjectUrl !== url) return;
    if (isExporting) {
      stopExport(true);
      return;
    }
    if (loopEnabled) {
      sourceVideo.currentTime = 0;
      sourceVideo.play().then(() => {
        stopLoop();
        rafId = requestAnimationFrame(drawCurrentVideoFrame);
      }).catch(() => {});
    } else {
      stopLoop();
      btnPlayPause.textContent = 'Play';
      consoleStatus.textContent = 'Playback finished';
    }
  };

  sourceVideo.onerror = () => {
    if (activeObjectUrl !== url) return;
    wipeSession(true, 'video-error');
    showError('Could not decode this video format in your browser. Please try MP4 (H.264) or WebM.');
  };

  sourceVideo.src = url;
  sourceVideo.load();
}

/* ---------------- FILE VALIDATION ---------------- */
function onFilePicked(file, expectedKind) {
  if (!file) return;
  const check = classifyAndValidateFile(file);
  if (!check.ok) {
    showError(check.error);
    return;
  }
  if (expectedKind && check.kind !== expectedKind) {
    showError(
      expectedKind === 'image'
        ? 'Please select a valid image file (maximum 8 MB).'
        : 'Please select a valid video file (maximum 200 MB).'
    );
    return;
  }

  if (check.kind === 'image') {
    handlePhotoFile(file);
  } else {
    handleVideoFile(file);
  }
}

/* ---------------- EVENTS ---------------- */
btnUploadPhoto.addEventListener('click', () => imageInput.click());
btnUploadVideo.addEventListener('click', () => videoInput.click());
btnNewPhoto.addEventListener('click', () => imageInput.click());
btnNewVideo.addEventListener('click', () => videoInput.click());

imageInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) onFilePicked(file, 'image');
});

videoInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) onFilePicked(file, 'video');
});

btnInvert.addEventListener('click', () => {
  invertPolarity = !invertPolarity;
  btnInvert.classList.toggle('active', invertPolarity);
  if (activeKind === 'image' && photoRawRgba && layout) {
    vault.zeroAndReleaseBuffer(photoLum);
    photoLum = sampleLuminance(photoRawRgba, layout.cols, layout.rows, invertPolarity);
    vault.trackBuffer(photoLum);
    renderCodeFrame(outCtx, layout, codeRows, photoLum, {
      visibleRows: layout.rows,
      showCursor: false
    });
  } else if (activeKind === 'video' && layout && sourceVideo.paused) {
    lastVideoSampleMs = 0;
    drawCurrentVideoFrame(performance.now() + 50);
  }
});

btnReplay.addEventListener('click', () => {
  if (activeKind === 'image' && photoLum && layout) {
    codeRows = buildCodeRows(layout.cols, layout.rows);
    startPhotoReveal();
  }
});

btnPlayPause.addEventListener('click', () => {
  if (activeKind !== 'video') return;
  if (sourceVideo.paused) {
    sourceVideo.play().then(() => {
      btnPlayPause.textContent = 'Pause';
      if (!isExporting) consoleStatus.textContent = loopEnabled ? 'Live code running (loop on)' : 'Live code running';
      stopLoop();
      rafId = requestAnimationFrame(drawCurrentVideoFrame);
    }).catch(() => {});
  } else {
    sourceVideo.pause();
    stopLoop();
    btnPlayPause.textContent = 'Play';
    if (!isExporting) consoleStatus.textContent = 'Paused';
  }
});

btnExportVideo.addEventListener('click', startVideoExport);

btnLoop.addEventListener('click', () => {
  loopEnabled = !loopEnabled;
  sourceVideo.loop = loopEnabled && !isExporting;
  btnLoop.classList.toggle('active', loopEnabled);
  btnLoop.textContent = loopEnabled ? 'Loop: On' : 'Loop: Off';
  if (!isExporting && activeKind === 'video' && !sourceVideo.paused) {
    consoleStatus.textContent = loopEnabled ? 'Live code running (loop on)' : 'Live code running';
  }
});

btnMute.addEventListener('click', () => {
  sourceVideo.muted = !sourceVideo.muted;
  btnMute.textContent = sourceVideo.muted ? 'Unmute' : 'Mute';
});

seekBar.addEventListener('input', () => {
  isSeeking = true;
  if (Number.isFinite(sourceVideo.duration) && sourceVideo.duration > 0) {
    const t = (Number(seekBar.value) / 1000) * sourceVideo.duration;
    videoTime.textContent = `${formatTime(t)} / ${formatTime(sourceVideo.duration)}`;
  }
});

seekBar.addEventListener('change', () => {
  if (Number.isFinite(sourceVideo.duration) && sourceVideo.duration > 0) {
    sourceVideo.currentTime = (Number(seekBar.value) / 1000) * sourceVideo.duration;
  }
  isSeeking = false;
  lastVideoSampleMs = 0;
  if (sourceVideo.paused) {
    sourceVideo.addEventListener(
      'seeked',
      () => drawCurrentVideoFrame(performance.now() + 50),
      { once: true }
    );
  }
});

btnSavePng.addEventListener('click', () => {
  if (!outputCanvas.width || !outputCanvas.height) return;
  try {
    const dataUrl = outputCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${activeFileBaseName}-codeframe.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (_) {}
});

btnClear.addEventListener('click', () => {
  wipeSession(true, 'manual-clear');
});

// Refit cleanly on resize for active photo
let resizeTimer = null;
window.addEventListener('resize', () => {
  if (activeKind !== 'image' || !photoRawRgba || !layout) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const stageRect = consoleStage.getBoundingClientRect();
    const prevCols = layout.cols;
    const prevRows = layout.rows;
    const charAspect = layout.charAspect || 0.52;
    const lineHeightFactor = layout.lineHeightFactor || 1.04;
    const cellH = Math.min((stageRect.height - 16) / prevRows, (stageRect.width - 16) / prevCols / charAspect);
    const cellW = cellH * charAspect;
    layout = {
      ...layout,
      cellW,
      cellH,
      canvasW: Math.max(1, Math.round(prevCols * cellW)),
      canvasH: Math.max(1, Math.round(prevRows * cellH)),
      fontSize: Math.max(4.5, cellH / lineHeightFactor)
    };
    configureCanvasForLayout(layout);
    renderCodeFrame(outCtx, layout, codeRows, photoLum, {
      visibleRows: layout.rows,
      showCursor: false
    });
  }, 120);
});

// Initial storage audit display
vault.notify();
