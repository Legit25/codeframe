/**
 * CodeFrame Live Code Matrix Renderer
 * Converts image/video frames into pure-black console art formed exclusively
 * from realistic code statements, randomized variables, numbers, hex literals,
 * and operators (never simple repeated single letters).
 */

const KEYWORDS = ['let', 'var', 'const', 'int', 'fn', 'if', 'ret', 'for', 'val', 'ptr', 'len', 'num'];
const VARS = [
  'idx', 'sum', 'tmp', 'buf', 'row', 'col', 'lum', 'px', 'dx', 'dy',
  'x0', 'y1', 'k2', 'm4', 'v7', 'c3', 'n9', 'r8', 'p2', 'h5',
  'acc', 'out', 'ref', 'arr', 'mem', 'cnt', 'lim', 'cfg', 'src', 'dst',
  'a', 'b', 'c', 'i', 'j', 'k', 'n', 'x', 'y', 'z'
];
const OPS = ['=', '+=', '-=', '==', '>', '<', '*', '&', '|', '^', ':'];
const HEX = '0123456789ABCDEF';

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
      return `${pick(KEYWORDS)} ${v1}=${num};`;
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
      return `const ${v1}=${(Math.random() * 9.99).toFixed(2)};`;
    case 7:
      return `${v1}(${num},${v2})=${randInt(255)};`;
    case 8:
      return `ret ${v1}^${randHex(2)}|${randInt(99)};`;
    default:
      return `buf[${randInt(64)}]=${v1}+${randInt(19)};`;
  }
}

export function buildCodeRows(cols, rows) {
  const data = new Array(rows);
  for (let r = 0; r < rows; r++) {
    let line = '';
    while (line.length < cols + 48) {
      line += makeCodeSnippet();
    }
    data[r] = line;
  }
  return data;
}

/**
 * Mutates a small random slice of digits inside existing code rows so
 * live video output looks like code actively executing and computing.
 */
export function mutateCodeRows(codeRows, mutationsPerFrame = 18) {
  const rows = codeRows.length;
  if (!rows) return;
  for (let m = 0; m < mutationsPerFrame; m++) {
    const r = randInt(rows);
    const line = codeRows[r];
    const len = line.length;
    if (len < 4) continue;
    const pos = randInt(len);
    const ch = line.charCodeAt(pos);
    // Replace numeric digits with live ticking numbers
    if (ch >= 48 && ch <= 57) {
      const nextDigit = String(randInt(10));
      codeRows[r] = line.slice(0, pos) + nextDigit + line.slice(pos + 1);
    }
  }
}

/**
 * Computes optimal terminal character grid dimensions for a source media
 * frame while preserving exact monospace cell aspect ratio inside stageRect.
 */
export function computeGridLayout(srcWidth, srcHeight, stageWidth, stageHeight, targetCols = 148, measureCtx = null) {
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const safeStageW = Math.max(320, stageWidth);
  const safeStageH = Math.max(240, stageHeight);

  // Measure actual monospace advance width / font-size ratio when a canvas context is available
  let glyphWidthRatio = 0.55;
  if (measureCtx) {
    measureCtx.font = '400 100px Consolas, "Cascadia Code", "Courier New", monospace';
    const measured = measureCtx.measureText('MMMMMMMMMM').width / 1000;
    if (measured > 0.4 && measured < 0.8) {
      glyphWidthRatio = measured;
    }
  }
  const lineHeightFactor = 1.06; // tight vertical rhythm matching console output
  const charAspect = glyphWidthRatio / lineHeightFactor;

  // Adaptive density for mobile vs desktop
  const maxCols = safeStageW < 640 ? 92 : safeStageW < 1000 ? 124 : targetCols;

  // Start with target width in columns and compute rows to preserve image aspect ratio
  const srcRatio = safeSrcW / safeSrcH;
  let cols = maxCols;
  let rows = Math.round(cols / (srcRatio / charAspect));

  // Clamp rows so it stays crisp and fast on wide/tall images
  if (rows > 86) {
    rows = 86;
    cols = Math.max(36, Math.round(rows * (srcRatio / charAspect)));
  }
  if (rows < 24) {
    rows = 24;
    cols = Math.min(maxCols, Math.max(36, Math.round(rows * (srcRatio / charAspect))));
  }

  // Fit grid tightly inside available viewport
  const cellHByHeight = safeStageH / rows;
  const cellWByWidth = safeStageW / cols;
  const cellH = Math.min(cellHByHeight, cellWByWidth / charAspect);
  const cellW = cellH * charAspect;

  const canvasW = Math.max(1, Math.floor(cols * cellW));
  const canvasH = Math.max(1, Math.floor(rows * cellH));
  const fontSize = Math.max(6, cellH / lineHeightFactor);

  return { cols, rows, cellW, cellH, canvasW, canvasH, fontSize, charAspect, lineHeightFactor };
}

/**
 * Extracts grayscale luminance buffer with automatic percentile contrast
 * stretching so portraits, eyes, silhouettes, and edges appear ultra-sharp.
 */
export function sampleLuminance(rgbaData, cols, rows, invert = false) {
  const total = cols * rows;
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
    lum[i] = clamped;
    hist[clamped]++;
  }

  // Auto-contrast stretch (ignore extreme 4% shadows & 2% highlights)
  const lowCut = total * 0.04;
  const highCut = total * 0.98;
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

  const range = Math.max(40, maxL - minL);
  for (let i = 0; i < total; i++) {
    let n = (lum[i] - minL) / range;
    if (n < 0) n = 0;
    else if (n > 1) n = 1;
    // Slight gamma lift for sharp monochrome console aesthetic
    lum[i] = Math.pow(n, 0.92);
  }

  return lum;
}

/**
 * Renders the matrix of live running code characters onto a 2D canvas.
 * Supports progressive row-by-row reveal (`visibleRows`) so images construct
 * like a live running command prompt script.
 */
export function renderCodeFrame(ctx, layout, codeRows, lum, options = {}) {
  const {
    visibleRows = layout.rows,
    showCursor = false,
    tickOffset = 0,
    brightnessBuckets = 6
  } = options;

  const { cols, rows, cellW, cellH, canvasW, canvasH, fontSize } = layout;
  const maxRow = Math.min(rows, Math.max(0, visibleRows));

  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.font = `400 ${fontSize.toFixed(2)}px Consolas, "Cascadia Code", "Courier New", monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  // Quantize luminance into discrete shade buckets for ultra-fast batched fills
  // Bucket 0 = invisible (pure black negative space), Buckets 1..N = dim gray -> bright white
  const bucketLines = Array.from({ length: brightnessBuckets + 1 }, () => new Array(maxRow));
  const rowChar = new Array(cols);

  for (let r = 0; r < maxRow; r++) {
    const codeLine = codeRows[r] || '';
    const lineLen = codeLine.length || 1;
    const shift = (tickOffset + (r % 5)) % lineLen;
    const rowOffset = r * cols;

    // Reset reusable char arrays only when a bucket actually receives a glyph
    let usedMask = 0;
    for (let c = 0; c < cols; c++) {
      const v = lum[rowOffset + c];
      if (v < 0.14) {
        rowChar[c] = 0; // pure black negative space
        continue;
      }
      const b = Math.min(
        brightnessBuckets,
        Math.max(1, Math.ceil(((v - 0.14) / 0.86) * brightnessBuckets))
      );
      rowChar[c] = b;
      usedMask |= (1 << b);
    }

    if (usedMask === 0) continue;

    for (let b = 1; b <= brightnessBuckets; b++) {
      if ((usedMask & (1 << b)) === 0) continue;
      let out = '';
      for (let c = 0; c < cols; c++) {
        if (rowChar[c] === b) {
          let ch = codeLine[(c + shift) % lineLen];
          // Avoid invisible spaces in very bright areas so highlights stay dense like the reference
          if (ch === ' ' && b >= brightnessBuckets - 2) {
            ch = pick(['_', ';', '=', '0', '1', 'x', 'n', 'k']);
          }
          out += ch;
        } else {
          out += ' ';
        }
      }
      bucketLines[b][r] = out;
    }
  }

  // Paint each brightness bucket in a single pass with crisp monochrome shades
  for (let b = 1; b <= brightnessBuckets; b++) {
    const ratio = b / brightnessBuckets;
    const shade = Math.round(70 + ratio * 185); // #464646 -> #ffffff
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    const lines = bucketLines[b];
    for (let r = 0; r < maxRow; r++) {
      const text = lines[r];
      if (text) {
        ctx.fillText(text, 0, Math.floor(r * cellH));
      }
    }
  }

  // Subtle live console header/cursor line while streaming
  if (showCursor && maxRow < rows) {
    const cursorY = Math.floor(maxRow * cellH);
    ctx.fillStyle = '#e5e5e5';
    ctx.fillRect(0, cursorY, Math.max(6, cellW * 1.1), Math.max(2, cellH * 0.85));
  }

  ctx.restore();
}
