/**
 * CodeFrame High-Precision Live Code Matrix Renderer
 * Renders images and videos on pure black using structured code statements
 * (keywords, randomized variables, numbers, hex literals, and operators)
 * with exact monospace metric calibration, edge sharpening, and 16-level
 * tonal rendering for accurate portrait/video fidelity.
 */

const FONT_STACK = 'Consolas, "Cascadia Code", "Courier New", monospace';
const KEYWORDS = ['let', 'var', 'const', 'int', 'fn', 'if', 'ret', 'for', 'val', 'ptr', 'len', 'num'];
const VARS = [
  'idx', 'sum', 'tmp', 'buf', 'row', 'col', 'lum', 'px', 'dx', 'dy',
  'x0', 'y1', 'k2', 'm4', 'v7', 'c3', 'n9', 'r8', 'p2', 'h5',
  'acc', 'out', 'ref', 'arr', 'mem', 'cnt', 'lim', 'cfg', 'src', 'dst',
  'a', 'b', 'c', 'i', 'j', 'k', 'n', 'x', 'y', 'z'
];
const OPS = ['=', '+=', '-=', '==', '>', '<', '*', '&', '|', '^', ':'];
const HEX = '0123456789ABCDEF';
const FILL_GLYPHS = ['_', ';', '=', '0', '1', 'x', 'n', 'k', 'a', '7'];

function randInt(max) {
  return Math.floor(Math.random() * max);
}

function pick(list) {
  return list[randInt(list.length)];
}

function randHex(len = 2) {
  let s = '0x';
  for (let i = 0; i < len; i++) s += HEX[randInt(16)];
  return s;
}

function makeCodeSnippet() {
  const kind = randInt(10);
  const v1 = pick(VARS);
  const v2 = pick(VARS);
  const num = randInt(999);
  switch (kind) {
    case 0:
      return `${pick(KEYWORDS)}_${v1}=${num};`;
    case 1:
      return `${v1}${pick(OPS)}${v2}[${randInt(32)}];`;
    case 2:
      return `${v1}=${randHex(randInt(2) + 2)};`;
    case 3:
      return `if(${v1}>${randInt(64)})${v2}+=${randInt(9)};`;
    case 4:
      return `fn(${v1},${v2})=>${v1}*${randInt(9) + 1};`;
    case 5:
      return `for(${pick(VARS)}=0;${v1}<${randInt(128)};${v1}++)`;
    case 6:
      return `const_${v1}=${(Math.random() * 9.99).toFixed(2)};`;
    case 7:
      return `${v1}(${num},${v2})=${randInt(255)};`;
    case 8:
      return `ret_${v1}^${randHex(2)}|${randInt(99)};`;
    default:
      return `buf[${randInt(64)}]=${v1}+${randInt(19)};`;
  }
}

export function buildCodeRows(cols, rows) {
  const data = new Array(rows);
  for (let r = 0; r < rows; r++) {
    let line = '';
    while (line.length < cols + 64) {
      line += makeCodeSnippet();
    }
    data[r] = line;
  }
  return data;
}

/**
 * Deterministically mutates a handful of numeric digits inside existing code rows
 * so live video output looks like active code computation without shifting layout.
 */
export function mutateCodeRows(codeRows, mutationsPerFrame = 28) {
  const rows = codeRows.length;
  if (!rows) return;
  for (let m = 0; m < mutationsPerFrame; m++) {
    const r = randInt(rows);
    const line = codeRows[r];
    const len = line.length;
    if (len < 4) continue;
    const pos = randInt(len);
    const ch = line.charCodeAt(pos);
    if (ch >= 48 && ch <= 57) {
      const nextDigit = String(randInt(10));
      codeRows[r] = line.slice(0, pos) + nextDigit + line.slice(pos + 1);
    }
  }
}

/**
 * Computes a high-resolution, aspect-accurate terminal character grid
 * calibrated against actual font glyph advance width at the target font size
 * so left-to-right column alignment never drifts or warps.
 */
export function computeGridLayout(srcWidth, srcHeight, stageWidth, stageHeight, targetCols = 220, maxRows = 126, measureCtx = null) {
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const safeStageW = Math.max(320, stageWidth);
  const safeStageH = Math.max(240, stageHeight);

  // Adaptive resolution ceiling for small mobile screens vs desktop monitors
  const maxCols = safeStageW < 540 ? Math.min(targetCols, 118) : safeStageW < 920 ? Math.min(targetCols, 168) : targetCols;
  const lineHeightFactor = 1.04;

  // Initial advance-width ratio estimate (refined below at exact target fontSize)
  let glyphWidthRatio = 0.55;
  if (measureCtx) {
    measureCtx.font = `400 100px ${FONT_STACK}`;
    const m = measureCtx.measureText('M'.repeat(40)).width / 4000;
    if (m > 0.42 && m < 0.78) glyphWidthRatio = m;
  }

  let charAspect = glyphWidthRatio / lineHeightFactor;
  const srcRatio = safeSrcW / safeSrcH;

  let cols = maxCols;
  let rows = Math.round(cols / (srcRatio / charAspect));

  if (rows > maxRows) {
    rows = maxRows;
    cols = Math.max(48, Math.round(rows * (srcRatio / charAspect)));
  }
  if (rows < 28) {
    rows = 28;
    cols = Math.min(maxCols, Math.max(48, Math.round(rows * (srcRatio / charAspect))));
  }

  let cellH = Math.min(safeStageH / rows, safeStageW / cols / charAspect);
  let fontSize = Math.max(4.5, cellH / lineHeightFactor);

  // Re-measure actual rendered advance width AT the exact target fontSize to eliminate drift
  if (measureCtx) {
    const sampleStr = 'let_idx=42;const_x=0xAF;if(n>9)sum+=a[i];fn(p,q)=>k*3;'.repeat(2);
    measureCtx.font = `400 ${fontSize.toFixed(2)}px ${FONT_STACK}`;
    const exactAdvance = measureCtx.measureText(sampleStr).width / sampleStr.length;
    if (exactAdvance > 1) {
      glyphWidthRatio = exactAdvance / fontSize;
      charAspect = glyphWidthRatio / lineHeightFactor;
      rows = Math.round(cols / (srcRatio / charAspect));
      if (rows > maxRows) {
        rows = maxRows;
        cols = Math.max(48, Math.round(rows * (srcRatio / charAspect)));
      }
      if (rows < 28) {
        rows = 28;
        cols = Math.min(maxCols, Math.max(48, Math.round(rows * (srcRatio / charAspect))));
      }
      cellH = Math.min(safeStageH / rows, safeStageW / cols / charAspect);
      fontSize = Math.max(4.5, cellH / lineHeightFactor);
    }
  }

  const cellW = cellH * charAspect;
  const canvasW = Math.max(1, Math.round(cols * cellW));
  const canvasH = Math.max(1, Math.round(rows * cellH));

  return { cols, rows, cellW, cellH, canvasW, canvasH, fontSize, charAspect, lineHeightFactor };
}

/**
 * Extracts high-accuracy grayscale luminance with gentle percentile leveling,
 * faithful midtone curve, and subtle 3x3 local edge enhancement so eyes, lips,
 * contours, and fine details stay crisp and recognizable.
 */
export function sampleLuminance(rgbaData, cols, rows, invert = false) {
  const total = cols * rows;
  const raw = new Float32Array(total);
  const lum = new Float32Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = rgbaData[o];
    const g = rgbaData[o + 1];
    const b = rgbaData[o + 2];
    const a = rgbaData[o + 3] / 255;
    let y = (0.299 * r + 0.587 * g + 0.114 * b) * a;
    if (invert) y = 255 - y;
    const clamped = Math.max(0, Math.min(255, Math.round(y)));
    raw[i] = y;
    hist[clamped]++;
  }

  // Gentle percentile stretch preserves deep shadow features without crushing eyes/hair
  const lowCut = total * 0.015;
  const highCut = total * 0.99;
  let acc = 0;
  let minL = 0;
  let maxL = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowCut) { minL = i; break; }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highCut) { maxL = i; break; }
  }

  const range = Math.max(64, maxL - minL);
  const norm = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    let n = (raw[i] - minL) / range;
    if (n < 0) n = 0;
    else if (n > 1) n = 1;
    norm[i] = n;
  }

  // Subtle unsharp-mask edge boost for razor-sharp likeness in monospace text
  const sharpen = 0.28;
  for (let r = 0; r < rows; r++) {
    const rUp = Math.max(0, r - 1) * cols;
    const rCur = r * cols;
    const rDn = Math.min(rows - 1, r + 1) * cols;
    for (let c = 0; c < cols; c++) {
      const cLt = Math.max(0, c - 1);
      const cRt = Math.min(cols - 1, c + 1);
      const center = norm[rCur + c];
      const avg = (norm[rUp + c] + norm[rDn + c] + norm[rCur + cLt] + norm[rCur + cRt]) * 0.25;
      let val = center + (center - avg) * sharpen;
      if (val < 0) val = 0;
      else if (val > 1) val = 1;
      // Preserve true deep blacks cleanly while giving midtones rich faithful separation
      lum[rCur + c] = Math.pow(val, 0.96);
    }
  }

  return lum;
}

/**
 * Renders the live running code matrix onto a 2D canvas with 16 smooth monochrome
 * luminance buckets and exact left-to-right monospace column fidelity.
 */
export function renderCodeFrame(ctx, layout, codeRows, lum, options = {}) {
  const {
    visibleRows = layout.rows,
    showCursor = false,
    brightnessBuckets = 16,
    blackCutoff = 0.06
  } = options;

  const { cols, rows, cellW, cellH, canvasW, canvasH, fontSize } = layout;
  const maxRow = Math.min(rows, Math.max(0, visibleRows));

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.font = `400 ${fontSize.toFixed(2)}px ${FONT_STACK}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const bucketLines = Array.from({ length: brightnessBuckets + 1 }, () => new Array(maxRow));
  const rowBucket = new Uint8Array(cols);
  const activeSpan = 1 - blackCutoff;

  for (let r = 0; r < maxRow; r++) {
    const codeLine = codeRows[r] || '';
    const lineLen = codeLine.length || 1;
    const rowShift = (r * 7) % lineLen;
    const rowOffset = r * cols;

    let usedMask = 0;
    for (let c = 0; c < cols; c++) {
      const v = lum[rowOffset + c];
      if (v < blackCutoff) {
        rowBucket[c] = 0;
        continue;
      }
      const b = Math.min(
        brightnessBuckets,
        Math.max(1, Math.ceil(((v - blackCutoff) / activeSpan) * brightnessBuckets))
      );
      rowBucket[c] = b;
      usedMask |= (1 << b);
    }

    if (usedMask === 0) continue;

    for (let b = 1; b <= brightnessBuckets; b++) {
      if ((usedMask & (1 << b)) === 0) continue;
      let out = '';
      for (let c = 0; c < cols; c++) {
        if (rowBucket[c] === b) {
          let ch = codeLine[(c + rowShift) % lineLen];
          if (ch === ' ') {
            ch = FILL_GLYPHS[(c + r) % FILL_GLYPHS.length];
          }
          out += ch;
        } else {
          out += ' ';
        }
      }
      bucketLines[b][r] = out;
    }
  }

  for (let b = 1; b <= brightnessBuckets; b++) {
    const ratio = b / brightnessBuckets;
    // Smooth dark-gray -> pure white tone curve (#202020 -> #ffffff)
    const shade = Math.round(32 + Math.pow(ratio, 0.94) * 223);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    const lines = bucketLines[b];
    for (let r = 0; r < maxRow; r++) {
      const text = lines[r];
      if (text) {
        ctx.fillText(text, 0, r * cellH);
      }
    }
  }

  if (showCursor && maxRow < rows) {
    const cursorY = maxRow * cellH;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, cursorY, Math.max(6, cellW * 1.1), Math.max(2, cellH * 0.9));
  }

  ctx.restore();
}
