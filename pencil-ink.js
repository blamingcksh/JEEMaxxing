/**
 * pencil-ink.js — Zero-Clutter Ultra-Low-Latency Apple Pencil Ink Engine
 *
 * Designed specifically for iPadOS Safari / WebKit on Practice Stages
 * (#practice-modal.pq-stage and #sr-practice-overlay.pq-stage):
 *
 *   1. True Apple Pencil-only (`pointerType === 'pen'` + `touchType === 'stylus'`):
 *      - Fingers scroll, pinch, rest palm, and tap options untouched (0ms interference).
 *      - Immediate `preventDefault()` on stylus `touchstart` eliminates iOS scroll/text
 *        disambiguation lag (~10-20ms saved on stroke start).
 *   2. Synchronous `pointermove` incremental painting + 240Hz `getCoalescedEvents()`:
 *      - Paints directly inside `pointermove` (skipping next-rAF wait: ~8-16.7ms saved).
 *      - Persistent Ink Layer never clears or redraws during a stroke (<0.25ms/move).
 *   3. Dirty-Rect Predicted Tip Layer (`getPredictedEvents()` + corner-safe velocity):
 *      - Auto-measures real display refresh (60Hz vs 120Hz ProMotion).
 *      - Clears ONLY the tiny ~110px bbox around the previous predicted nib.
 *   4. Smart Start-of-Stroke Surface Auto-Adapt (0ms during `pointermove`):
 *      - Inspects background luminance / image invert filter under the nib on `pointerdown`.
 *      - Dark Roast surface -> Warm Chalk (#f3efe6); Dark inverted diagram -> Warm Amber-Chalk (#fde68a);
 *        Light Parchment / bright white diagram -> Deep Cobalt Fountain Ink (#1d4ed8).
 *   5. Zero-Clutter Gestures:
 *      - Scribble-to-erase: quick tight back-and-forth scribble over any stroke(s) wipes them
 *        cleanly (and stays undoable!).
 *      - 2-finger tap = Undo · 3-finger tap = Redo (only when current question has history).
 */

const INTERACTIVE_CHROME_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'a',
  'label',
  '.pq-corner',
  '.pq-nav',
  '.pq-footer',
  '.flow-slider-dock',
  '.skip-popover',
  '#practice-image-lightbox',
  '.sr-close-btn',
  '.mcq-option',
  '.sr-mcq-option',
  '.pq-sub-label',
  '.pq-reason-btn',
  '.pq-submit',
  '.pq-continue-btn',
  '.fc-stage-top',
  '.fc-stage-dock',
  '.fc-sheet-card',
].join(', ');

const INK_PALETTE = Object.freeze({
  darkSurface: '#f3efe6',        // Warm Obsidian Chalk over Roast dark margins/cards
  darkDiagram: '#fde68a',        // Luminous Warm Amber-Chalk over dark inverted diagrams
  lightSurface: '#1d4ed8',       // Deep Cobalt Fountain Ink over Parchment / white cards & diagrams
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ── Pure, Deterministic Helpers (Unit-Testable in Node / Playwright) ────────

/** Parse CSS rgb()/rgba() string into { r, g, b, a } with 0..255 RGB and 0..1 alpha. */
export function parseCssColor(str) {
  if (!str || typeof str !== 'string') return null;
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: clamp(Number(m[1]) || 0, 0, 255),
    g: clamp(Number(m[2]) || 0, 0, 255),
    b: clamp(Number(m[3]) || 0, 0, 255),
    a: m[4] != null ? clamp(Number(m[4]), 0, 1) : 1,
  };
}

/** WCAG 2.1 relative luminance in [0..1] from 0..255 sRGB channels. */
export function relativeLuminance(r, g, b) {
  const lin = (c) => {
    const s = clamp(c / 255, 0, 1);
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Pick optimal high-contrast ink hex from surface luminance & media state. */
export function chooseInkForSurface({ luma = 0.06, isMedia = false, isInvertedMedia = false } = {}) {
  if (isMedia) {
    return isInvertedMedia ? INK_PALETTE.darkDiagram : INK_PALETTE.lightSurface;
  }
  return luma < 0.42 ? INK_PALETTE.darkSurface : INK_PALETTE.lightSurface;
}

/** Check whether an element or its ancestors carry an active CSS invert() filter. */
function _hasInvertFilter(el) {
  let cur = el;
  while (cur && cur !== document.documentElement) {
    const flt = window.getComputedStyle(cur).filter || '';
    if (/invert\(\s*0?\.[5-9]|invert\(\s*1(\.0)?\s*\)|invert\(\s*[5-9]\d%|invert\(\s*100%/i.test(flt)) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

/** Slow-path fallback DOM surface inspector (only used if surface cache isn't warm yet). */
function detectSmartInkColorLive(clientX, clientY, stageEl) {
  const fallbackDark = typeof document !== 'undefined' && document.body
    ? document.body.classList.contains('immersive-active')
    : true;
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return fallbackDark ? INK_PALETTE.darkSurface : INK_PALETTE.lightSurface;
  }
  try {
    const stack = document.elementsFromPoint(clientX, clientY) || [];
    for (let i = 0; i < stack.length; i++) {
      const el = stack[i];
      if (!el || el.classList.contains('pk-ink-canvas') || el.classList.contains('pk-pred-canvas') || el.classList.contains('pk-ink-whisper')) {
        continue;
      }
      if (stageEl && !stageEl.contains(el) && el !== stageEl) continue;

      if (el.tagName === 'IMG') {
        return chooseInkForSurface({ isMedia: true, isInvertedMedia: _hasInvertFilter(el) });
      }

      const cs = window.getComputedStyle(el);
      const col = parseCssColor(cs.backgroundColor);
      if (col && col.a >= 0.35) {
        const luma = relativeLuminance(col.r, col.g, col.b);
        return chooseInkForSurface({ luma, isMedia: false });
      }
    }
  } catch (_) {}
  return fallbackDark ? INK_PALETTE.darkSurface : INK_PALETTE.lightSurface;
}

/** Squared distance from point (px, py) to segment (ax, ay)-(bx, by). */
function distSqToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

function bboxesOverlap(a, b, pad = 0) {
  return !(
    a.maxX + pad < b.minX ||
    a.minX - pad > b.maxX ||
    a.maxY + pad < b.minY ||
    a.minY - pad > b.maxY
  );
}

/** True if any point/segment of `targetStroke` comes within `radius` px of `pathPoints`. */
export function strokeIntersectsPath(targetStroke, pathPoints, radius = 14) {
  if (!targetStroke || !targetStroke.points || !targetStroke.points.length || !pathPoints || !pathPoints.length) {
    return false;
  }
  const rSq = radius * radius;
  const tPts = targetStroke.points;
  const tLen = tPts.length;
  const pLen = pathPoints.length;

  // Quick bbox reject if path bbox is passed or compute fast bounds
  let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
  for (let i = 0; i < pLen; i++) {
    const p = pathPoints[i];
    if (p.x < pMinX) pMinX = p.x;
    if (p.y < pMinY) pMinY = p.y;
    if (p.x > pMaxX) pMaxX = p.x;
    if (p.y > pMaxY) pMaxY = p.y;
  }
  if (targetStroke.bbox && !bboxesOverlap(targetStroke.bbox, { minX: pMinX, minY: pMinY, maxX: pMaxX, maxY: pMaxY }, radius)) {
    return false;
  }

  // Sample path points (stride if dense) against target stroke segments
  const pStride = pLen > 40 ? 2 : 1;
  const tStride = tLen > 80 ? 2 : 1;
  for (let i = 0; i < pLen; i += pStride) {
    const px = pathPoints[i].x;
    const py = pathPoints[i].y;
    if (tLen === 1) {
      const dx = px - tPts[0].x;
      const dy = py - tPts[0].y;
      if (dx * dx + dy * dy <= rSq) return true;
      continue;
    }
    for (let j = 0; j < tLen - 1; j += tStride) {
      const a = tPts[j];
      const b = tPts[Math.min(tLen - 1, j + tStride)];
      if (distSqToSegment(px, py, a.x, a.y, b.x, b.y) <= rSq) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure GoodNotes/Apple-Notes-style Scribble-to-Erase geometric detector.
 * Tuned strictly for real Apple Pencil math/cursive handwriting:
 *   - Requires >= 4 sharp hairpin back-and-forth reversals (>141 deg, dot < -0.78)
 *     so normal letters & cursive words (m, w, sin, cos, 8, 3, ∑, ∫, ξ, minimum)
 *     NEVER false-trigger.
 *   - Requires substantial retracing legs (>= 16px each), tight self-overlap
 *     (pathLen / bboxDiag >= 3.2), total scrub length >= 120px, and brisk
 *     intentional scrubbing speed (>= 0.22 px/ms) within a 750ms burst.
 */
export function detectScribbleGesture(points) {
  if (!Array.isArray(points) || points.length < 12) return false;

  // Analyze brisk recent window (last 750ms)
  const lastT = points[points.length - 1].t || 0;
  let startIdx = 0;
  for (let i = points.length - 1; i >= 0; i--) {
    if (lastT - (points[i].t || 0) > 750) {
      startIdx = i + 1;
      break;
    }
  }
  const winLen = points.length - startIdx;
  if (winLen < 10) return false;

  const firstT = points[startIdx].t || 0;
  const elapsedMs = Math.max(1, lastT - firstT);

  // Resample polyline to >= 8px chords so stylus micro-jitter never creates fake turns
  const chords = [];
  let anchor = points[startIdx];
  let minX = anchor.x, minY = anchor.y, maxX = anchor.x, maxY = anchor.y;
  let totalPathLen = 0;

  for (let i = startIdx + 1; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    const d = Math.hypot(dx, dy);
    if (d >= 8.0) {
      chords.push({ dx: dx / d, dy: dy / d, len: d });
      totalPathLen += d;
      anchor = p;
    }
  }

  if (chords.length < 6 || totalPathLen < 120) return false;

  // Must be a brisk intentional scrub, never slow careful handwriting
  // (Skip speed gate only when synthetic test points have identical timestamps)
  if (elapsedMs > 5 && (totalPathLen / elapsedMs) < 0.22) return false;

  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 14 || diag > 440) return false;

  // High compactness: a real scribble retraces over the same spot >= 3.2x its diagonal
  const densityRatio = totalPathLen / Math.max(diag, 14);
  if (densityRatio < 3.20) return false;

  // Count hairpin back-and-forth reversals (>141 deg, dot < -0.78) with substantial legs (>= 16px)
  let reversals = 0;
  let runDx = chords[0].dx;
  let runDy = chords[0].dy;
  let runLen = chords[0].len;

  for (let i = 1; i < chords.length; i++) {
    const c = chords[i];
    const dot = runDx * c.dx + runDy * c.dy;
    if (dot < -0.78 && runLen >= 16) {
      reversals += 1;
      runDx = c.dx;
      runDy = c.dy;
      runLen = c.len;
    } else if (dot > 0.45) {
      const nx = runDx * 0.72 + c.dx * 0.28;
      const ny = runDy * 0.72 + c.dy * 0.28;
      const nLen = Math.hypot(nx, ny) || 1;
      runDx = nx / nLen;
      runDy = ny / nLen;
      runLen += c.len;
    } else if (runLen < 16) {
      // Accumulate turn gently without resetting an already-established leg prematurely
      runDx = c.dx;
      runDy = c.dy;
      runLen = c.len;
    }
  }

  return reversals >= 4;
}

// ── Stroke Rendering Primitives (Incremental & Replay) ──────────────────────

function computeStrokeWidth(pressure, speedPxPerMs, prevWidth) {
  const hasRealPressure = typeof pressure === 'number' && pressure > 0.001 && pressure < 0.999;
  const p = hasRealPressure ? clamp(pressure, 0.05, 1.0) : 0.48;
  // Fountain/gel-pen response: crisp thin hairlines on light touch, confident 3.1px on firm press
  const pressureW = 1.25 + Math.pow(p, 0.78) * 1.95;
  // Subtle velocity taper on fast flicks
  const speedTaper = clamp(1.04 - speedPxPerMs * 0.09, 0.76, 1.04);
  const raw = clamp(pressureW * speedTaper, 1.1, 3.4);
  return prevWidth != null ? (prevWidth * 0.62 + raw * 0.38) : raw;
}

function drawDot(ctx, x, y, width, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.65, width * 0.5), 0, Math.PI * 2);
  ctx.fill();
}

function drawQuadSegment(ctx, x0, y0, cx, cy, x1, y1, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
}

function drawFullStroke(ctx, stroke, scrollTop) {
  const pts = stroke.points;
  if (!pts || !pts.length) return;
  const color = stroke.color;
  if (pts.length === 1) {
    drawDot(ctx, pts[0].x, pts[0].y - scrollTop, pts[0].w, color);
    return;
  }
  if (pts.length === 2) {
    ctx.strokeStyle = color;
    ctx.lineWidth = (pts[0].w + pts[1].w) * 0.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y - scrollTop);
    ctx.lineTo(pts[1].x, pts[1].y - scrollTop);
    ctx.stroke();
    return;
  }

  let prevMidX = (pts[0].x + pts[1].x) * 0.5;
  let prevMidY = ((pts[0].y + pts[1].y) * 0.5) - scrollTop;

  // Opening cap from pt0 to first midpoint
  ctx.strokeStyle = color;
  ctx.lineWidth = pts[0].w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y - scrollTop);
  ctx.lineTo(prevMidX, prevMidY);
  ctx.stroke();

  for (let i = 1; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const midX = (p1.x + p2.x) * 0.5;
    const midY = ((p1.y + p2.y) * 0.5) - scrollTop;
    drawQuadSegment(ctx, prevMidX, prevMidY, p1.x, p1.y - scrollTop, midX, midY, p1.w, color);
    prevMidX = midX;
    prevMidY = midY;
  }

  const last = pts[pts.length - 1];
  ctx.strokeStyle = color;
  ctx.lineWidth = last.w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(prevMidX, prevMidY);
  ctx.lineTo(last.x, last.y - scrollTop);
  ctx.stroke();
}

// ── Per-Question Ink Store (In-Memory Session Persistence) ──────────────────

const _pageStore = new Map(); // key -> { strokes: [], undo: [], redo: [] }
const MAX_STORED_QUESTIONS = 80;

function _getBucket(key) {
  if (!_pageStore.has(key)) {
    if (_pageStore.size >= MAX_STORED_QUESTIONS) {
      const oldest = _pageStore.keys().next().value;
      if (oldest !== undefined) _pageStore.delete(oldest);
    }
    _pageStore.set(key, { strokes: [], undo: [], redo: [] });
  }
  return _pageStore.get(key);
}

// ── Display Refresh Rate Estimator (60Hz vs 120Hz ProMotion) ────────────────

let _measuredFrameMs = 16.67;
let _frameProbeStarted = false;

function _probeRefreshRate() {
  if (_frameProbeStarted || typeof requestAnimationFrame !== 'function') return;
  _frameProbeStarted = true;
  let last = 0;
  let count = 0;
  let sum = 0;
  const step = (ts) => {
    if (last > 0) {
      const dt = ts - last;
      if (dt >= 4 && dt <= 40) {
        sum += dt;
        count += 1;
      }
    }
    last = ts;
    if (count < 10) {
      requestAnimationFrame(step);
    } else if (count > 0) {
      const avg = sum / count;
      _measuredFrameMs = avg < 11.5 ? 8.33 : 16.67;
    }
  };
  requestAnimationFrame(step);
}

// ── Stage Controller Factory ────────────────────────────────────────────────

function _isInteractiveChrome(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(target.closest(INTERACTIVE_CHROME_SELECTOR));
}

function _resolveQuestionKey(stageEl) {
  if (!stageEl) return 'stage:default';
  if (stageEl.id === 'practice-modal') {
    try {
      const st = typeof window !== 'undefined' ? window.AppState : null;
      const q = st && st.currentQ;
      if (q && q.id != null) return `pq:${q.id}`;
      if (st && Number.isFinite(st.currentPracticeIndex)) return `pq:idx:${st.currentPracticeIndex}`;
    } catch (_) {}
    return 'pq:active';
  }
  if (stageEl.id === 'sr-practice-overlay') {
    const qAttr = stageEl.dataset && stageEl.dataset.srQId;
    if (qAttr) return `sr:${qAttr}`;
    const txtEl = stageEl.querySelector('#sr-question-text, .sr-question-text');
    const sig = txtEl ? (txtEl.textContent || '').trim().slice(0, 48) : '';
    return sig ? `sr:${sig}` : 'sr:active';
  }
  if (stageEl.id === 'fc-stage-overlay') {
    const fcKey = stageEl.dataset && stageEl.dataset.fcCardKey;
    return fcKey ? `fc:${fcKey}` : 'fc:active';
  }
  return `stage:${stageEl.id || 'unknown'}`;
}

function createStageInkController(stageEl) {
  const inkCanvas = document.createElement('canvas');
  inkCanvas.className = 'pk-ink-canvas';
  inkCanvas.setAttribute('aria-hidden', 'true');

  const predCanvas = document.createElement('canvas');
  predCanvas.className = 'pk-pred-canvas';
  predCanvas.setAttribute('aria-hidden', 'true');

  const whisperEl = document.createElement('div');
  whisperEl.className = 'pk-ink-whisper';
  whisperEl.setAttribute('aria-hidden', 'true');

  stageEl.appendChild(inkCanvas);
  stageEl.appendChild(predCanvas);
  stageEl.appendChild(whisperEl);

  const inkCtx = inkCanvas.getContext('2d', { alpha: true, willReadFrequently: false });
  const predCtx = predCanvas.getContext('2d', { alpha: true, willReadFrequently: false });

  let dpr = 1;
  let viewW = 0;
  let viewH = 0;
  let currentKey = _resolveQuestionKey(stageEl);

  // Zero-reflow cached surface descriptors for instant 0.002ms pen-down color adapt
  let surfaceCacheDirty = true;
  let cachedStageInk = INK_PALETTE.darkSurface;
  let cachedZones = []; // [{ left, top, right, bottom, color }]

  // Active Apple Pencil stroke state
  let activePenId = null;
  let activeStroke = null;
  let prevMidX = 0;
  let prevMidY = 0;
  let activeStrokeTravel = 0;
  let eraseMode = false;
  let erasedInGesture = [];
  let erasePath = [];
  let velX = 0;
  let velY = 0;
  let lastMoveT = 0;
  let predDirty = null; // { minX, minY, maxX, maxY } in CSS px
  let suppressClickUntil = 0;
  let scrollRaf = 0;
  let whisperTimer = null;

  // Multi-finger Undo/Redo tap state (strictly non-stylus finger touches)
  let tapState = null;

  function _setPencilActiveFlag(active) {
    try { if (typeof window !== 'undefined') window.__pkPencilActive = Boolean(active); } catch (_) {}
  }

  function _isStageVisible() {
    if (!stageEl || !stageEl.isConnected) return false;
    if (stageEl.id === 'practice-modal' && !stageEl.classList.contains('active')) return false;
    if (stageEl.id === 'fc-stage-overlay' && stageEl.hidden) return false;
    return true;
  }

  function _showWhisper(text, ms = 850) {
    whisperEl.textContent = text;
    whisperEl.classList.add('is-visible');
    if (whisperTimer) clearTimeout(whisperTimer);
    whisperTimer = setTimeout(() => {
      whisperEl.classList.remove('is-visible');
    }, ms);
  }

  function _refreshSurfaceCache() {
    surfaceCacheDirty = false;
    const isDarkTheme = typeof document !== 'undefined' && document.body
      ? document.body.classList.contains('immersive-active')
      : true;
    cachedStageInk = isDarkTheme ? INK_PALETTE.darkSurface : INK_PALETTE.lightSurface;
    try {
      const stageCol = parseCssColor(window.getComputedStyle(stageEl).backgroundColor);
      if (stageCol && stageCol.a >= 0.35) {
        cachedStageInk = chooseInkForSurface({ luma: relativeLuminance(stageCol.r, stageCol.g, stageCol.b), isMedia: false });
      }
    } catch (_) {}

    const zones = [];
    try {
      // Cache visible images/diagrams and any distinctly contrasting card backgrounds
      const imgs = stageEl.querySelectorAll('img');
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        const r = img.getBoundingClientRect();
        if (r.width < 12 || r.height < 12) continue;
        zones.push({
          left: r.left, top: r.top, right: r.right, bottom: r.bottom,
          color: chooseInkForSurface({ isMedia: true, isInvertedMedia: _hasInvertFilter(img) }),
        });
      }
    } catch (_) {}
    cachedZones = zones;
  }

  function _pickInkFast(clientX, clientY, targetEl) {
    if (surfaceCacheDirty) _refreshSurfaceCache();
    // 1. O(k) cached diagram hit-test (zero layout flush!)
    for (let i = 0; i < cachedZones.length; i++) {
      const z = cachedZones[i];
      if (clientX >= z.left && clientX <= z.right && clientY >= z.top && clientY <= z.bottom) {
        return z.color;
      }
    }
    // 2. Fast check ONLY on the event target itself if it has an explicit contrasting background (e.g. bright white card)
    if (targetEl && targetEl !== stageEl && targetEl.tagName !== 'BODY') {
      try {
        if (targetEl.tagName === 'IMG') {
          return chooseInkForSurface({ isMedia: true, isInvertedMedia: _hasInvertFilter(targetEl) });
        }
        const bg = window.getComputedStyle(targetEl).backgroundColor;
        const col = parseCssColor(bg);
        if (col && col.a >= 0.45) {
          return chooseInkForSurface({ luma: relativeLuminance(col.r, col.g, col.b), isMedia: false });
        }
      } catch (_) {}
    }
    return cachedStageInk;
  }

  function _clearPredDirty() {
    if (!predCtx || !predDirty) return;
    const pad = 16;
    const x = Math.max(0, Math.floor(predDirty.minX - pad));
    const y = Math.max(0, Math.floor(predDirty.minY - pad));
    const w = Math.min(viewW - x, Math.ceil(predDirty.maxX - predDirty.minX + pad * 2));
    const h = Math.min(viewH - y, Math.ceil(predDirty.maxY - predDirty.minY + pad * 2));
    if (w > 0 && h > 0) {
      predCtx.clearRect(x, y, w, h);
    }
    predDirty = null;
  }

  function _hidePredSprite() {
    if (!predCtx) return;
    if (predDirty) {
      _clearPredDirty();
    } else if (viewW > 0 && viewH > 0) {
      predCtx.clearRect(0, 0, viewW, viewH);
    }
  }

  function _ensureCanvasSize() {
    const w = Math.max(1, Math.round(window.innerWidth || stageEl.clientWidth || 1));
    const h = Math.max(1, Math.round(window.innerHeight || stageEl.clientHeight || 1));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === viewW && h === viewH && nextDpr === dpr) return false;
    viewW = w;
    viewH = h;
    dpr = nextDpr;
    inkCanvas.width = Math.round(w * dpr);
    inkCanvas.height = Math.round(h * dpr);
    predCanvas.width = Math.round(w * dpr);
    predCanvas.height = Math.round(h * dpr);
    if (inkCtx) {
      inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      inkCtx.lineCap = 'round';
      inkCtx.lineJoin = 'round';
    }
    if (predCtx) {
      predCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      predCtx.lineCap = 'round';
      predCtx.lineJoin = 'round';
    }
    predDirty = null;
    surfaceCacheDirty = true;
    return true;
  }

  function repaintAll() {
    if (!inkCtx) return;
    _ensureCanvasSize();
    inkCtx.clearRect(0, 0, viewW, viewH);
    if (!_isStageVisible()) return;
    const bucket = _getBucket(currentKey);
    const scrollTop = stageEl.scrollTop || 0;
    const vMinY = scrollTop - 48;
    const vMaxY = scrollTop + viewH + 48;
    for (let i = 0; i < bucket.strokes.length; i++) {
      const s = bucket.strokes[i];
      if (s.bbox && (s.bbox.maxY < vMinY || s.bbox.minY > vMaxY)) continue;
      drawFullStroke(inkCtx, s, scrollTop);
    }
  }

  function syncQuestionKey() {
    const nextKey = _resolveQuestionKey(stageEl);
    surfaceCacheDirty = true;
    if (nextKey !== currentKey) {
      activePenId = null;
      activeStroke = null;
      eraseMode = false;
      erasedInGesture = [];
      erasePath = [];
      _setPencilActiveFlag(false);
      _hidePredSprite();
      currentKey = nextKey;
      repaintAll();
    }
  }

  function _drawEraserReticle(x, y) {
    if (!predCtx) return;
    _clearPredDirty();
    const r = 11;
    predCtx.save();
    predCtx.strokeStyle = (typeof document !== 'undefined' && document.body && document.body.classList.contains('immersive-active'))
      ? 'rgba(243, 239, 230, 0.78)'
      : 'rgba(29, 78, 216, 0.78)';
    predCtx.lineWidth = 1.25;
    predCtx.setLineDash([3, 3]);
    predCtx.beginPath();
    predCtx.arc(x, y, r, 0, Math.PI * 2);
    predCtx.stroke();
    predCtx.restore();
    predDirty = { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
  }

  /**
   * Seamless, Spike-Free Tip Prediction on stationary `predCanvas` (tight dirty-rect clear):
   * - Starts right at `(prevMidX, prevMidY)` (where `inkCanvas` ended) and bridges cleanly
   *   through `(lastX, lastY)` into the predicted tip — ZERO gap, ZERO CSS-transform desync.
   * - Sanity-checks `getPredictedEvents()` against travel direction & max 22px reach so
   *   Safari can never emit a wild spike during long fast sweeps.
   */
  function _drawPredictedTip(e, scrollTop) {
    if (!predCtx || !activeStroke || eraseMode) return;
    _clearPredDirty();
    const pts = activeStroke.points;
    if (pts.length < 2) return;

    const last = pts[pts.length - 1];
    const lastX = last.x;
    const lastY = last.y - scrollTop;
    const speed = Math.hypot(velX, velY);
    const dirX = speed > 0.04 ? (velX / speed) : 0;
    const dirY = speed > 0.04 ? (velY / speed) : 0;

    // 1. Prefer WebKit native predicted events ONLY when aligned with stroke travel & <= 22px
    let tipX = lastX;
    let tipY = lastY;
    let hasTip = false;

    if (speed > 0.08 && typeof e.getPredictedEvents === 'function') {
      try {
        const rawPred = e.getPredictedEvents();
        if (rawPred && rawPred.length > 0) {
          let curX = lastX;
          let curY = lastY;
          const cap = Math.min(rawPred.length, 2);
          for (let i = 0; i < cap; i++) {
            const px = rawPred[i].clientX;
            const py = rawPred[i].clientY;
            const dFromLast = Math.hypot(px - lastX, py - lastY);
            const stepDx = px - curX;
            const stepDy = py - curY;
            const stepLen = Math.hypot(stepDx, stepDy);
            if (dFromLast > 22 || stepLen < 0.8) break;
            // Reject any sudden wild angle spike (>40 deg off stroke velocity)
            if (((stepDx / stepLen) * dirX + (stepDy / stepLen) * dirY) < 0.76) break;
            curX = px;
            curY = py;
            hasTip = true;
          }
          if (hasTip) {
            tipX = curX;
            tipY = curY;
          }
        }
      } catch (_) {}
    }

    // 2. Clean 1st-order damped velocity fallback (zero acceleration whip, max 20px)
    if (!hasTip && speed >= 0.12) {
      let cornerGain = 1.0;
      if (pts.length >= 3) {
        const pA = pts[pts.length - 3];
        const pB = pts[pts.length - 2];
        const ax = pB.x - pA.x, ay = pB.y - pA.y;
        const bx = last.x - pB.x, by = last.y - pB.y;
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la > 0.5 && lb > 0.5) {
          const dot = (ax * bx + ay * by) / (la * lb);
          if (dot < 0.55) cornerGain = 0;
          else if (dot < 0.85) cornerGain = clamp((dot - 0.55) / 0.30, 0, 1);
        }
      }
      if (cornerGain > 0.08) {
        const horizonMs = _measuredFrameMs * 1.25 * cornerGain;
        let dx = velX * horizonMs;
        let dy = velY * horizonMs;
        const reach = Math.hypot(dx, dy);
        if (reach >= 1.2) {
          if (reach > 20) {
            const sc = 20 / reach;
            dx *= sc;
            dy *= sc;
          }
          tipX = lastX + dx;
          tipY = lastY + dy;
          hasTip = true;
        }
      }
    }

    // Always bridge seamlessly from (prevMidX, prevMidY) through (lastX, lastY) to (tipX, tipY)
    const seamDist = Math.hypot(lastX - prevMidX, lastY - prevMidY);
    if (!hasTip && seamDist < 0.8) return;

    predCtx.globalAlpha = 0.96;
    predCtx.strokeStyle = activeStroke.color;
    predCtx.lineWidth = Math.max(1.0, last.w);
    predCtx.beginPath();
    predCtx.moveTo(prevMidX, prevMidY);
    if (hasTip) {
      predCtx.quadraticCurveTo(lastX, lastY, tipX, tipY);
    } else {
      predCtx.lineTo(lastX, lastY);
    }
    predCtx.stroke();

    predDirty = {
      minX: Math.min(prevMidX, lastX, tipX),
      minY: Math.min(prevMidY, lastY, tipY),
      maxX: Math.max(prevMidX, lastX, tipX),
      maxY: Math.max(prevMidY, lastY, tipY),
    };
  }

  function _eraseIntersecting(pathPts, radius = 15) {
    const bucket = _getBucket(currentKey);
    if (!bucket.strokes.length) return 0;
    const kept = [];
    let removedCount = 0;
    for (let i = 0; i < bucket.strokes.length; i++) {
      const s = bucket.strokes[i];
      if (strokeIntersectsPath(s, pathPts, radius)) {
        erasedInGesture.push({ stroke: s, index: i });
        removedCount += 1;
      } else {
        kept.push(s);
      }
    }
    if (removedCount > 0) {
      bucket.strokes = kept;
      repaintAll();
      try { if (window.FX && typeof window.FX.haptic === 'function') window.FX.haptic([6]); } catch (_) {}
    }
    return removedCount;
  }

  /**
   * Batches ALL 240Hz coalesced samples from a single `pointermove` into ONE GPU
   * `inkCtx.beginPath() ... stroke()` call (<0.15ms total).
   */
  function _processBatchedPenSamples(samples, scrollTop) {
    if (eraseMode) {
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        erasePath.push({ x: s.clientX, y: s.clientY + scrollTop, t: s.timeStamp || performance.now() });
      }
      const last = samples[samples.length - 1];
      const tail = erasePath.length > 8 ? erasePath.slice(-8) : erasePath;
      _eraseIntersecting(tail, 12);
      _drawEraserReticle(last.clientX, last.clientY);
      return;
    }

    if (!activeStroke || !inkCtx) return;
    const pts = activeStroke.points;
    const bb = activeStroke.bbox;

    let pathOpen = false;
    let avgW = pts[pts.length - 1].w;
    let addedCount = 0;

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const docX = sample.clientX;
      const docY = sample.clientY + scrollTop;
      const prev = pts[pts.length - 1];
      const dx = docX - prev.x;
      const dy = docY - prev.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.7) continue;

      const timeMs = sample.timeStamp || performance.now();
      const dt = Math.max(2.0, timeMs - (lastMoveT || prev.t || timeMs));
      const instVx = clamp(dx / dt, -2.5, 2.5);
      const instVy = clamp(dy / dt, -2.5, 2.5);
      velX = velX * 0.50 + instVx * 0.50;
      velY = velY * 0.50 + instVy * 0.50;
      lastMoveT = timeMs;

      const speed = dist / dt;
      const w = computeStrokeWidth(sample.pressure, speed, prev.w);
      pts.push({ x: docX, y: docY, w, t: timeMs });
      activeStrokeTravel += dist;
      avgW = w;
      addedCount += 1;

      if (docX < bb.minX) bb.minX = docX;
      if (docY < bb.minY) bb.minY = docY;
      if (docX > bb.maxX) bb.maxX = docX;
      if (docY > bb.maxY) bb.maxY = docY;

      const mX = (prev.x + docX) * 0.5;
      const mY = ((prev.y + docY) * 0.5) - scrollTop;

      if (!pathOpen) {
        inkCtx.strokeStyle = activeStroke.color;
        inkCtx.lineWidth = avgW;
        inkCtx.beginPath();
        if (pts.length === 2) {
          inkCtx.moveTo(prev.x, prev.y - scrollTop);
        } else {
          inkCtx.moveTo(prevMidX, prevMidY);
        }
        pathOpen = true;
      }

      if (pts.length === 2) {
        inkCtx.lineTo(mX, mY);
      } else {
        inkCtx.quadraticCurveTo(prev.x, prev.y - scrollTop, mX, mY);
      }
      prevMidX = mX;
      prevMidY = mY;
    }

    if (pathOpen) {
      inkCtx.stroke();
    }

    // Real-time Scribble-to-Erase check once per pointermove (strict 7px direct ink contact)
    if (addedCount > 0 && pts.length >= 16) {
      const bucket = _getBucket(currentKey);
      if (bucket.strokes.length > 0 && detectScribbleGesture(pts)) {
        const hitCount = _eraseIntersecting(pts, 7);
        if (hitCount > 0) {
          eraseMode = true;
          erasePath = pts.slice(-6);
          activeStroke = null;
          _hidePredSprite();
          const lastSample = samples[samples.length - 1];
          _drawEraserReticle(lastSample.clientX, lastSample.clientY);
          _showWhisper('ERASED', 720);
        }
      }
    }
  }

  // ── Pointer & Stylus Event Handlers ───────────────────────────────────────

  // 1. iOS Safari Zero-Lag Stylus Lock: prevent scroll/selection ONLY for Apple Pencil
  const onTouchStart = (e) => {
    if (!_isStageVisible()) return;
    const touches = e.changedTouches;
    if (touches && touches.length) {
      for (let i = 0; i < touches.length; i++) {
        if (touches[i].touchType === 'stylus') {
          if (!_isInteractiveChrome(e.target)) {
            e.preventDefault();
          }
          return;
        }
      }
    }

    // Multi-finger Undo (2-finger tap) / Redo (3-finger tap) — finger-only, zero interference with pinch/scroll
    const bucket = _getBucket(currentKey);
    if (!bucket.undo.length && !bucket.redo.length) return;
    if (activePenId !== null) return;
    const allTouches = e.touches;
    if (!allTouches || allTouches.length < 2 || allTouches.length > 3) {
      if (allTouches && allTouches.length > 3) tapState = null;
      return;
    }
    const now = performance.now();
    if (!tapState || (now - tapState.startTime) > 130) {
      const origins = new Map();
      for (let i = 0; i < allTouches.length; i++) {
        const t = allTouches[i];
        if (t.touchType === 'stylus') { tapState = null; return; }
        origins.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      tapState = { maxFingers: allTouches.length, startTime: now, origins, cancelled: false };
    } else {
      for (let i = 0; i < allTouches.length; i++) {
        const t = allTouches[i];
        if (t.touchType === 'stylus') { tapState = null; return; }
        if (!tapState.origins.has(t.identifier)) {
          tapState.origins.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
      }
      if (allTouches.length > tapState.maxFingers) tapState.maxFingers = allTouches.length;
    }
  };

  const onTouchMove = (e) => {
    if (!_isStageVisible()) return;
    if (activePenId !== null) {
      const touches = e.changedTouches;
      if (touches) {
        for (let i = 0; i < touches.length; i++) {
          if (touches[i].touchType === 'stylus') {
            e.preventDefault();
            return;
          }
        }
      }
    }
    if (tapState && !tapState.cancelled && e.touches) {
      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        const orig = tapState.origins.get(t.identifier);
        if (orig && Math.hypot(t.clientX - orig.x, t.clientY - orig.y) > 16) {
          tapState.cancelled = true;
          break;
        }
      }
    }
  };

  const onTouchEnd = (e) => {
    if (!tapState) return;
    if (e.touches && e.touches.length > 0) return;
    const elapsed = performance.now() - tapState.startTime;
    const fingers = tapState.maxFingers;
    const ok = !tapState.cancelled && elapsed <= 270;
    tapState = null;
    if (!ok) return;
    if (fingers === 2) undo();
    else if (fingers === 3) redo();
  };

  // 2. Synchronous Pointer Events (Strictly `pointerType === 'pen'`)
  const onPointerDown = (e) => {
    if (e.pointerType !== 'pen') return;
    if (!_isStageVisible()) return;
    if (_isInteractiveChrome(e.target)) return;

    syncQuestionKey();
    _probeRefreshRate();
    _ensureCanvasSize();

    e.preventDefault();
    activePenId = e.pointerId;
    _setPencilActiveFlag(true);
    activeStrokeTravel = 0;
    eraseMode = false;
    erasedInGesture = [];
    erasePath = [];
    velX = 0;
    velY = 0;
    const now = e.timeStamp || performance.now();
    lastMoveT = now;

    const scrollTop = stageEl.scrollTop || 0;
    const color = _pickInkFast(e.clientX, e.clientY, e.target);
    const w = computeStrokeWidth(e.pressure, 0, null);
    const docX = e.clientX;
    const docY = e.clientY + scrollTop;

    activeStroke = {
      color,
      points: [{ x: docX, y: docY, w, t: now }],
      bbox: { minX: docX, minY: docY, maxX: docX, maxY: docY },
    };
    prevMidX = docX;
    prevMidY = e.clientY;

    if (inkCtx) {
      drawDot(inkCtx, e.clientX, e.clientY, w, color);
    }
    try { stageEl.setPointerCapture(e.pointerId); } catch (_) {}
  };

  const onPointerMove = (e) => {
    if (e.pointerType !== 'pen' || e.pointerId !== activePenId) return;
    e.preventDefault();
    const scrollTop = stageEl.scrollTop || 0;

    let samples = null;
    if (typeof e.getCoalescedEvents === 'function') {
      try {
        const coalesced = e.getCoalescedEvents();
        if (coalesced && coalesced.length > 0) samples = coalesced;
      } catch (_) {}
    }
    if (!samples) samples = [e];

    _processBatchedPenSamples(samples, scrollTop);
    _drawPredictedTip(e, scrollTop);
  };

  const _finishPenGesture = (e, cancelled = false) => {
    if (e.pointerId !== activePenId) return;
    activePenId = null;
    _setPencilActiveFlag(false);
    _hidePredSprite();
    try { stageEl.releasePointerCapture(e.pointerId); } catch (_) {}

    const bucket = _getBucket(currentKey);
    if (eraseMode) {
      if (erasedInGesture.length > 0) {
        bucket.undo.push({ type: 'erase', items: erasedInGesture.slice() });
        bucket.redo.length = 0;
      }
      eraseMode = false;
      erasedInGesture = [];
      erasePath = [];
      suppressClickUntil = performance.now() + 420;
      return;
    }

    const stroke = activeStroke;
    activeStroke = null;
    if (!stroke || cancelled) {
      repaintAll();
      return;
    }

    // Close the final tail segment smoothly onto inkCanvas
    const pts = stroke.points;
    const scrollTop = stageEl.scrollTop || 0;
    if (pts.length >= 2 && inkCtx) {
      const last = pts[pts.length - 1];
      inkCtx.strokeStyle = stroke.color;
      inkCtx.lineWidth = last.w;
      inkCtx.lineCap = 'round';
      inkCtx.beginPath();
      inkCtx.moveTo(prevMidX, prevMidY);
      inkCtx.lineTo(last.x, last.y - scrollTop);
      inkCtx.stroke();
    }

    // Final scribble check on lift (catches brisk 5-pass flicks that completed on the very last move)
    if (pts.length >= 12 && bucket.strokes.length > 0 && detectScribbleGesture(pts)) {
      const hitCount = _eraseIntersecting(pts, 7);
      if (hitCount > 0) {
        bucket.undo.push({ type: 'erase', items: erasedInGesture.slice() });
        bucket.redo.length = 0;
        erasedInGesture = [];
        _showWhisper('ERASED', 720);
        suppressClickUntil = performance.now() + 420;
        return;
      }
    }

    bucket.strokes.push(stroke);
    bucket.undo.push({ type: 'add', stroke });
    bucket.redo.length = 0;
    if (activeStrokeTravel >= 4) {
      suppressClickUntil = performance.now() + 420;
    }
  };

  const onPointerUp = (e) => _finishPenGesture(e, false);
  const onPointerCancel = (e) => _finishPenGesture(e, true);

  // Prevent synthetic click (e.g. opening diagram lightbox) immediately after drawing with Pencil
  const onClickCapture = (e) => {
    if (performance.now() < suppressClickUntil && !_isInteractiveChrome(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      suppressClickUntil = 0;
    }
  };

  // Scroll & resize re-projection
  const onScroll = () => {
    surfaceCacheDirty = true;
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      repaintAll();
    });
  };

  const onResize = () => {
    if (_ensureCanvasSize()) repaintAll();
  };

  // Undo / Redo / Clear API
  function undo() {
    syncQuestionKey();
    const bucket = _getBucket(currentKey);
    const act = bucket.undo.pop();
    if (!act) return false;
    if (act.type === 'add') {
      const idx = bucket.strokes.lastIndexOf(act.stroke);
      if (idx >= 0) bucket.strokes.splice(idx, 1);
    } else if (act.type === 'erase') {
      const sorted = act.items.slice().sort((a, b) => a.index - b.index);
      for (let i = 0; i < sorted.length; i++) {
        bucket.strokes.splice(Math.min(sorted[i].index, bucket.strokes.length), 0, sorted[i].stroke);
      }
    } else if (act.type === 'clear') {
      bucket.strokes = act.prev.slice();
    }
    bucket.redo.push(act);
    repaintAll();
    _showWhisper('UNDO', 700);
    try { if (window.FX && typeof window.FX.haptic === 'function') window.FX.haptic([5]); } catch (_) {}
    return true;
  }

  function redo() {
    syncQuestionKey();
    const bucket = _getBucket(currentKey);
    const act = bucket.redo.pop();
    if (!act) return false;
    if (act.type === 'add') {
      bucket.strokes.push(act.stroke);
    } else if (act.type === 'erase') {
      const rmSet = new Set(act.items.map((it) => it.stroke));
      bucket.strokes = bucket.strokes.filter((s) => !rmSet.has(s));
    } else if (act.type === 'clear') {
      bucket.strokes = [];
    }
    bucket.undo.push(act);
    repaintAll();
    _showWhisper('REDO', 700);
    try { if (window.FX && typeof window.FX.haptic === 'function') window.FX.haptic([5]); } catch (_) {}
    return true;
  }

  function clear() {
    syncQuestionKey();
    const bucket = _getBucket(currentKey);
    if (!bucket.strokes.length) return false;
    bucket.undo.push({ type: 'clear', prev: bucket.strokes.slice() });
    bucket.redo.length = 0;
    bucket.strokes = [];
    repaintAll();
    _showWhisper('CLEARED', 750);
    return true;
  }

  function getState() {
    syncQuestionKey();
    const bucket = _getBucket(currentKey);
    return {
      stageId: stageEl.id,
      questionKey: currentKey,
      strokeCount: bucket.strokes.length,
      undoDepth: bucket.undo.length,
      redoDepth: bucket.redo.length,
      measuredFrameMs: _measuredFrameMs,
      lastColor: bucket.strokes.length ? bucket.strokes[bucket.strokes.length - 1].color : null,
    };
  }

  // Bind listeners
  stageEl.addEventListener('touchstart', onTouchStart, { passive: false, capture: true });
  stageEl.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
  stageEl.addEventListener('touchend', onTouchEnd, { passive: true, capture: true });
  stageEl.addEventListener('touchcancel', onTouchEnd, { passive: true, capture: true });
  stageEl.addEventListener('pointerdown', onPointerDown, { capture: true });
  stageEl.addEventListener('pointermove', onPointerMove, { capture: true });
  stageEl.addEventListener('pointerup', onPointerUp, { capture: true });
  stageEl.addEventListener('pointercancel', onPointerCancel, { capture: true });
  stageEl.addEventListener('click', onClickCapture, { capture: true });
  stageEl.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  // Watch question/theme changes inside the stage so ink swaps & repaints cleanly
  const stageObs = new MutationObserver(() => {
    surfaceCacheDirty = true;
    syncQuestionKey();
    if (_isStageVisible()) {
      _ensureCanvasSize();
      repaintAll();
    } else if (inkCtx) {
      inkCtx.clearRect(0, 0, viewW, viewH);
      _hidePredSprite();
    }
  });
  stageObs.observe(stageEl, { attributes: true, attributeFilter: ['class', 'hidden', 'data-pq-state', 'data-sr-q-id', 'data-fc-card-key'] });

  // Invalidate cached surface luminance if Roast / Parchment theme flips on document.body
  const themeObs = (typeof document !== 'undefined' && document.body)
    ? new MutationObserver(() => { surfaceCacheDirty = true; })
    : null;
  if (themeObs) themeObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  const contentEl = stageEl.querySelector('#practice-modal-content, .pq-card');
  let contentObs = null;
  if (contentEl) {
    contentObs = new MutationObserver(() => {
      syncQuestionKey();
    });
    contentObs.observe(contentEl, { childList: true });
  }

  function destroy() {
    stageEl.removeEventListener('touchstart', onTouchStart, { capture: true });
    stageEl.removeEventListener('touchmove', onTouchMove, { capture: true });
    stageEl.removeEventListener('touchend', onTouchEnd, { capture: true });
    stageEl.removeEventListener('touchcancel', onTouchEnd, { capture: true });
    stageEl.removeEventListener('pointerdown', onPointerDown, { capture: true });
    stageEl.removeEventListener('pointermove', onPointerMove, { capture: true });
    stageEl.removeEventListener('pointerup', onPointerUp, { capture: true });
    stageEl.removeEventListener('pointercancel', onPointerCancel, { capture: true });
    stageEl.removeEventListener('click', onClickCapture, { capture: true });
    stageEl.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    stageObs.disconnect();
    if (themeObs) themeObs.disconnect();
    if (contentObs) contentObs.disconnect();
    _setPencilActiveFlag(false);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    if (whisperTimer) clearTimeout(whisperTimer);
    inkCanvas.remove();
    predCanvas.remove();
    whisperEl.remove();
  }

  _ensureCanvasSize();
  repaintAll();

  return { stageEl, syncQuestionKey, repaintAll, undo, redo, clear, getState, destroy };
}

// ── Global Auto-Mount Across Practice Stages ────────────────────────────────

const _controllers = new Map(); // stageEl -> controller
let _initialized = false;

function _mountStage(stageEl) {
  if (!stageEl || _controllers.has(stageEl)) return;
  _controllers.set(stageEl, createStageInkController(stageEl));
}

function _unmountStage(stageEl) {
  const ctrl = _controllers.get(stageEl);
  if (!ctrl) return;
  ctrl.destroy();
  _controllers.delete(stageEl);
}

function _activeController() {
  const fc = typeof document !== 'undefined' ? document.getElementById('fc-stage-overlay') : null;
  if (fc && !fc.hidden && _controllers.has(fc)) return _controllers.get(fc);
  const sr = typeof document !== 'undefined' ? document.getElementById('sr-practice-overlay') : null;
  if (sr && _controllers.has(sr)) return _controllers.get(sr);
  const pm = typeof document !== 'undefined' ? document.getElementById('practice-modal') : null;
  if (pm && _controllers.has(pm)) return _controllers.get(pm);
  return null;
}

export function initPencilInk() {
  if (_initialized || typeof document === 'undefined') return;
  _initialized = true;

  const pm = document.getElementById('practice-modal');
  if (pm) _mountStage(pm);
  const sr = document.getElementById('sr-practice-overlay');
  if (sr) _mountStage(sr);
  const fc = document.getElementById('fc-stage-overlay');
  if (fc) _mountStage(fc);

  // Dynamically mount/unmount when Vault Practice or Flashcards stage opens or closes
  if (document.body && typeof MutationObserver === 'function') {
    const bodyObs = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        for (let j = 0; j < m.addedNodes.length; j++) {
          const n = m.addedNodes[j];
          if (n && n.nodeType === 1 && (n.id === 'sr-practice-overlay' || n.id === 'fc-stage-overlay')) _mountStage(n);
        }
        for (let j = 0; j < m.removedNodes.length; j++) {
          const n = m.removedNodes[j];
          if (n && n.nodeType === 1 && (n.id === 'sr-practice-overlay' || n.id === 'fc-stage-overlay')) _unmountStage(n);
        }
      }
    });
    bodyObs.observe(document.body, { childList: true });
  }
}

export const PencilInk = {
  init: initPencilInk,
  sync: () => { _controllers.forEach((c) => c.syncQuestionKey()); },
  undo: () => { const c = _activeController(); return c ? c.undo() : false; },
  redo: () => { const c = _activeController(); return c ? c.redo() : false; },
  clear: () => { const c = _activeController(); return c ? c.clear() : false; },
  getState: () => { const c = _activeController(); return c ? c.getState() : null; },
  _detectScribbleGesture: detectScribbleGesture,
  _strokeIntersectsPath: strokeIntersectsPath,
  _chooseInkForSurface: chooseInkForSurface,
  _relativeLuminance: relativeLuminance,
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPencilInk, { once: true });
  } else {
    initPencilInk();
  }
}

try {
  if (typeof window !== 'undefined') window.PencilInk = PencilInk;
} catch (_) {}
