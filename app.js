import {
  classifyAndValidateFile,
  createPrivacyVault,
  formatBytes
} from './privacy.js?v=2';
import {
  buildCodeRows,
  computeGridLayout,
  mutateCodeRows,
  renderCodeFrame,
  sampleLuminance
} from './renderer.js?v=2';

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
const btnSavePng = document.getElementById('btnSavePng');
const btnNewPhoto = document.getElementById('btnNewPhoto');
const btnNewVideo = document.getElementById('btnNewVideo');
const btnClear = document.getElementById('btnClear');

const videoControls = document.getElementById('videoControls');
const videoTime = document.getElementById('videoTime');
const seekBar = document.getElementById('seekBar');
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
let layout = null;
let codeRows = [];
let photoLum = null;
let photoRawRgba = null;
let invertPolarity = false;
let rafId = null;
let revealRow = 0;
let frameTick = 0;
let lastVideoSampleMs = 0;
let isSeeking = false;
let dpr = Math.min(2, window.devicePixelRatio || 1);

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

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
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
}

function wipeSession(returnHome = false, reason = 'manual') {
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
  videoControls.hidden = true;
  btnInvert.classList.toggle('active', invertPolarity);

  if (returnHome) {
    outputView.hidden = true;
    homeView.hidden = false;
  }
}

vault.registerCleanup(() => {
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
  const rowsPerFrame = Math.max(1, Math.ceil(totalRows / 95)); // ~1.6s smooth live build

  const step = () => {
    revealRow = Math.min(totalRows, revealRow + rowsPerFrame);
    renderCodeFrame(outCtx, layout, codeRows, photoLum, {
      visibleRows: revealRow,
      showCursor: revealRow < totalRows,
      tickOffset: 0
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

  const url = vault.trackObjectUrl(file);
  activeObjectUrl = url;
  activeKind = 'image';

  enterOutputView(`${file.name} (${formatBytes(file.size)})`);
  consoleStatus.textContent = 'Reading image...';
  btnPlayPause.hidden = true;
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
        152,
        outCtx
      );
      configureCanvasForLayout(layout);

      // Draw once into tiny offscreen sampler canvas and read pixels
      samplerCtx.fillStyle = '#000000';
      samplerCtx.fillRect(0, 0, layout.cols, layout.rows);
      samplerCtx.drawImage(img, 0, 0, layout.cols, layout.rows);

      const imageData = samplerCtx.getImageData(0, 0, layout.cols, layout.rows);
      // Save compact sampled copy strictly for Invert toggle; zeroed on clear/exit
      photoRawRgba = new Uint8ClampedArray(imageData.data);
      vault.trackBuffer(photoRawRgba);

      photoLum = sampleLuminance(photoRawRgba, layout.cols, layout.rows, invertPolarity);
      vault.trackBuffer(photoLum);

      // Generate realistic random coding text rows
      codeRows = buildCodeRows(layout.cols, layout.rows);

      // IMMEDIATELY delete original uploaded photo URL & clear sampler canvas
      // Clear event handlers BEFORE removing src so the browser does not fire a spurious error event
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

/* ---------------- VIDEO FLOW (max 200 MB) ---------------- */
function drawCurrentVideoFrame(timestamp) {
  if (!layout || activeKind !== 'video') return;

  // Throttle sampling cleanly to ~30 FPS for crisp, fluid performance on 200 MB videos
  if (timestamp - lastVideoSampleMs >= 33) {
    lastVideoSampleMs = timestamp;
    if (sourceVideo.readyState >= 2) {
      try {
        samplerCtx.drawImage(sourceVideo, 0, 0, layout.cols, layout.rows);
        const imageData = samplerCtx.getImageData(0, 0, layout.cols, layout.rows);
        const lum = sampleLuminance(imageData.data, layout.cols, layout.rows, invertPolarity);

        frameTick++;
        if (frameTick % 2 === 0) {
          mutateCodeRows(codeRows, 22);
        }

        renderCodeFrame(outCtx, layout, codeRows, lum, {
          visibleRows: layout.rows,
          showCursor: false,
          tickOffset: frameTick % 6
        });

        lum.fill(0);
      } catch (_) {}
    }

    if (!isSeeking && Number.isFinite(sourceVideo.duration) && sourceVideo.duration > 0) {
      seekBar.value = String(Math.round((sourceVideo.currentTime / sourceVideo.duration) * 1000));
      videoTime.textContent = `${formatTime(sourceVideo.currentTime)} / ${formatTime(sourceVideo.duration)}`;
    }
  }

  if (!sourceVideo.paused && !sourceVideo.ended) {
    rafId = requestAnimationFrame(drawCurrentVideoFrame);
  } else {
    rafId = null;
  }
}

function handleVideoFile(file) {
  wipeSession(false, 'replace-video');
  invertPolarity = false;
  btnInvert.classList.remove('active');

  const url = vault.trackObjectUrl(file);
  activeObjectUrl = url;
  activeKind = 'video';

  enterOutputView(`${file.name} (${formatBytes(file.size)})`);
  consoleStatus.textContent = 'Loading video locally...';
  btnPlayPause.hidden = false;
  btnPlayPause.textContent = 'Pause';
  btnReplay.hidden = true;
  videoControls.hidden = false;
  btnMute.textContent = 'Unmute';
  sourceVideo.muted = true;
  seekBar.value = '0';
  videoTime.textContent = '0:00 / 0:00';
  footerPolicy.textContent = 'Processing locally from device memory. Deleted automatically when playback ends or when you leave.';

  sourceVideo.onloadedmetadata = () => {
    if (activeObjectUrl !== url) return;
    const stageRect = consoleStage.getBoundingClientRect();
    layout = computeGridLayout(
      sourceVideo.videoWidth || 640,
      sourceVideo.videoHeight || 360,
      stageRect.width - 16,
      stageRect.height - 16,
      144,
      outCtx
    );
    configureCanvasForLayout(layout);
    codeRows = buildCodeRows(layout.cols, layout.rows);
    videoTime.textContent = `0:00 / ${formatTime(sourceVideo.duration)}`;
    consoleStatus.textContent = 'Live code running';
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
    stopLoop();
    btnPlayPause.textContent = 'Play';
    consoleStatus.textContent = 'Playback complete — deleting video';
    // Automatically wipe local video source after visual playback finishes
    if (activeObjectUrl) {
      vault.revokeObjectUrl(activeObjectUrl);
      activeObjectUrl = null;
    }
    vault.scrubElementBuffers(sourceVideo, videoInput);
    samplerCtx.clearRect(0, 0, samplerCanvas.width, samplerCanvas.height);
    samplerCanvas.width = 0;
    samplerCanvas.height = 0;
    videoControls.hidden = true;
    btnPlayPause.hidden = true;
    footerPolicy.textContent = 'Video playback finished and source file was deleted from memory. Zero bytes retained.';
    consoleStatus.textContent = 'Completed — source deleted';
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
      showCursor: false,
      tickOffset: 0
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
      consoleStatus.textContent = 'Live code running';
      stopLoop();
      rafId = requestAnimationFrame(drawCurrentVideoFrame);
    }).catch(() => {});
  } else {
    sourceVideo.pause();
    stopLoop();
    btnPlayPause.textContent = 'Play';
    consoleStatus.textContent = 'Paused';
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
    a.download = 'codeframe-output.png';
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
    const lineHeightFactor = layout.lineHeightFactor || 1.06;
    const cellH = Math.min((stageRect.height - 16) / prevRows, (stageRect.width - 16) / prevCols / charAspect);
    const cellW = cellH * charAspect;
    layout = {
      ...layout,
      cellW,
      cellH,
      canvasW: Math.max(1, Math.floor(prevCols * cellW)),
      canvasH: Math.max(1, Math.floor(prevRows * cellH)),
      fontSize: Math.max(6, cellH / lineHeightFactor)
    };
    configureCanvasForLayout(layout);
    renderCodeFrame(outCtx, layout, codeRows, photoLum, {
      visibleRows: layout.rows,
      showCursor: false,
      tickOffset: 0
    });
  }, 120);
});

// Initial storage audit display
vault.notify();
