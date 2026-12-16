/**
 * app.js — Main controller module for JEEMaxxing.
 * Ties together storage.js, pomodoro.js, and matrix.js.
 * All UI logic, effects, practice flow, crop system, and initialization live here.
 */

// ==================== IMPORTS ====================
import {
    AppState,
    baseTargets,
    baseErrorTargets,             // NEW: error resolution targets
    solved,
    studySecs,
    MODEL_FALLBACK,
    saveAllAsync, flushSaves, loadDataAsync,
    saveGeminiApiKeys,
    mergeChubbyPractices,
    idbGetMany,
    idbSet, idbGet,
    callGeminiWithFallback, cropImageFromBBox,
    showLoading, hideLoading, readFileAsBase64,
    escapeHtml, escapeAttribute, formatTime, formatStudyDuration,
    cleanAndParseJson,
    repairLatex, sanitizeInlineMathExpr, mathOk,
    fetchMediaFromDrive, deleteMediaFromDrive,
    waitForDriveToken, getDailyHistory,
    registerUiCallbacks, changeCount,
    settleDayCounters,
    recordCloudTombstone,
    // ── Shared "user is mid-activity" registry (interruption gating) ──
    SessionFocus,
    // ── SR due-status helper (used by the CK nav readiness count) ──
    getDueStatus,
    // ── Cognitive MMR band system (pre-ELO schema) ──
    ELO_BANDS,
    BAND_TARGET_TIME,
    ELO_GEM_STAMP_TUNING,
    CALIBRATED_SOLVE_THRESHOLD,
    getEloBand,
    // ── Practice modes (Flow State / Hardcore) — picker windows + reward tuning ──
    PRACTICE_MODES,
    MODE_TUNING,
    // ── Rating-uncertainty + calibration tuning (Elo v2) ──
    RD_TUNING,
    CONFIDENCE_ANCHORS,
    CALIBRATION_LOG_CAP,
    // ── Chapter weightage dynamic tiers ──
    setAiChapterWeight,
    // ── Mock-test chapter labelling (vault tiles + dashboard filters) ──
    isMockChapterName,
    isMockQuestion,
    // ── Canonical parsers shared with matrix.js / cortex.js / report.js ──
    // normSubjKeyStrict: counter/pricing/time writes MUST use this and skip
    //   on null — normSubjKey's 'physics' catch-all misfiles out-of-domain
    //   subjects into the physics ledger.
    normSubjKeyStrict,
    parseFrictionTypes,
    // Bank mutated outside matrix.js: expire its cortex ctx cache.
    _invalidateMatrixCtx,
} from './storage.js';

import { Heartbeat } from './heartbeat.js';
import { SessionRecap } from './mario-recap.js';
import { ChapterGalaxy } from './chapter-galaxy.js';
import { buildQuestionTagMap, formatShortDateLabel } from './study-tags.js';
import { truncateMathSafe } from './chubby-engine.js';
// Flow intensity dial — pure math + the pixel-room slider component.
import {
    FLOW_SLIDER_DEFAULT,
    HARDCORE_THRESHOLD,
    clampFlowValue,
    modeForValue as _flowModeForValue,
    zoneForValue as _flowZoneForValue,
    labelForValue as _flowLabelForValue,
    describeValue as _flowDescribeValue,
    pWinForValue as _flowPWinForValue,
    centerElo as _flowCenterElo,
    profileForValue as _flowProfileForValue,
} from './flow-slider.js';
import { mountFlowSlider } from './slider-resident.js';
import { initIdentityMedia, handlePfpFile as _handleIdentityPfpFile } from './identity-media.js';
import {
    HYDROGEN_MODEL,
    DECISION_MODEL,
    parseApiKeysFromText,
    maskApiKey,
    getApiKeyPool,
    getFailedInfoForModel,
    resetFailedKeys,
} from './gemini-keys.js';

// Memory Kernel v2 — canonical pure implementation (zero-dep module).
import {
    hydrateMemory,
    currentRetrievability,
    retrievabilityFrom,
    updateMemoryOnReview,
    chapterMemoryStats,
    hasReviewRecord,
    refineDifficultyAfterTag,
} from './memory.js';

// Cognitive Cortex v3 — brain-like scheduling layer (pure, zero-dep).
import {
    computeTagProfiles,
    leakOf,
    normalizeTag,
} from './cortex.js';

// Smart Mistake Report engine — tag × difficulty aggregation behind the AI Dump
// modal's live preview + compact download (pure, Node-testable module).
import {
    buildMistakeReport,
    renderReportText,
    renderReportHtml,
} from './report.js';

// Mock Mode — staged paper builder + exam runner (self-registers UI bridges).
import './mock.js';
import { cleanupMockOrphans, countGhostQuestions, purgeGhostQuestions } from './mock.js';

import {
    resetPomoUI, startTimer, pauseTimer, resumeTimer, quitTimer,
    skipBreak, addBreakTime, finishAll,
    toggleVisualizer, toggleMiniWidget, toggleStopwatchMode,
    toggleDynamicSubject, changeStudySubject,
    updateStudyTimeHeader, initAudioContext, playBell,
    confirmTimerNotification,
    applyPomoConfig, readPomoConfig,
    // ── Ambient Sprint Widget + focus ledger (index.html inline onclicks) ──
    startSprintFromWidget, openPomoPop, closePomoPop,
    popSetSubject, popAdjustMinutes, popAdjustRounds, popStart,
    notifyKeepGoing, hydrateFocusStats, updateProjection,
    getFocusLedger, widgetPauseToggle,
    // ── Integrated Lock-In Ritual Engine (Flow / Hardcore background timer) ──
    lockinSession,
    openLockinSetupModal, consumePendingLockinExpiry, isLockinStudyRunning,
    isLockinAwaitingRefill, handleLockinPoolExhausted,
    completeLockinOnPoolExhausted, requestLockinEarlyExitConfirm, noteLockinSolve,
    syncLockinMode, completeLockinSuddenDeath, isLockinSuddenDeath, getLockinLeftSecs,
} from './pomodoro.js';

import {
    preRollGhostAttempt,
    resolveDuelQuestion,
    repriceDuelQuestion,
    formatDuelSplitRich,
    formatDuelBadgeText,
    isDuelMatchPoint,
} from './shadow-duel.js';

// Replace the existing matrix.js import block with:
import {
    openErrorMatrix, filterErrors,
    addErrorBlock, renderErrorMatrixFromBank, initErrorLazyLoaders,
    removeErrorLog, openLightbox,
    // Every removal path must reverse the solver ledger (solvedCount,
    // studySecs, daily-queue slots) before it drops a card.
    _purgeDeletedQuestion,
    // ── Daily Fix Queue (wired to the inline onclick in index.html) ──
    toggleDailyQueue, activateDailyQueue,
    // ── SR practice log imports (new) ──
    openPracticeDrawer, closePracticeDrawer, submitPracticeLog, submitPracticeLogAndNext,
    srSetResult, srSetAutonomy, srToggleFriction,
    srToggleStopwatch, srToggleManualTime, srUpdateManualTime,
    srPracticePrev, srPracticeNext, srOnNumericInput, srOpenSolution,
    toggleCardHistory,
    // ── Practice drawer MCQ flow (new) ──
    srSelectOption, srConfirmAnswer, srSelfReport, srToggleImage,
    srToggleHint, srRevealAnswer,
    // ── MCQ answer grading (shared with the SR drawer — full-option-string
    //    answers like "B) \frac{I}{4}" must resolve to the letter "B") ──
    resolveMcqCorrectLetters,
    // ── Error resolution dashboard (NEW) ──
    renderErrorResolutionDashboard,
    renderChapterDecayGrid,
    renderChapterProgressList,
    openChapterProgress,
    // ── Chubby Custom Blitz core Vault SR integration ──
    captureVaultPreSnapshot,
    commitVaultBlitzReview,
    patchVaultLogFriction,
} from './matrix.js';


// ── Inline-onclick bridges: index.html buttons call these in global scope ──
window.toggleDailyQueue = toggleDailyQueue;           // Daily Fix Queue button
window.activateDailyQueue = activateDailyQueue;       // boot-flow force-arm
// Drive & full-backup bridges removed: data lives solely inside the live Heartbeat.

import { CNSLoad } from './cns-load.js';
import { Lifeline } from './lifeline.js';

// ── CNS Load bridge: exposes studySecs for pomodoro-quit session subtraction ──
// cns-load.js reads window._studySecsForCns when onPomodoroQuit fires so
// tSeverity resets to zero after a legitimate pomodoro quit.
window._studySecsForCns = studySecs;

// ── Daily history cache: updated on every getDailyHistory call so the
// sync bridge has the latest data without async IndexedDB round-trips. ──
window._dailyHistoryCache = [];
// We can't override the import, so we'll seed the cache from updateUI
// and updateStreakDisplay which both call getDailyHistory.

// ==================== LOCAL STATE ====================
// State that doesn't need to be shared with other modules

// ── Daily counter persistence for forest sync ─────────────────────────────
const LS_DAILY_FOREST = 'jeemax_forest_daily_v1';
// Dedicated day-settlement sentinel: the last day the daily counter reset
// (runNewDayCycle) actually completed. This — NOT jeemax_last_calibrated_date
// — gates the boot-time reset (see _readLastSettledDay / _markDaySettled).
const LS_LAST_SETTLED = 'jeemax_last_settled_date';

// ICU-safe local YYYY-MM-DD key — must match storage.js formatDateKey()/
// todayLocalKey() exactly, since these strings are used as ledger/comparison
// keys (streak history, deload windows, forest stores).
function todayLocalKey() {
  const d = new Date(Date.now() - 4 * 3600000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

let _forestStoreCache = null; // parsed mirror of LS_DAILY_FOREST — only this module touches the key
function loadDailyForestStore() {
  if (_forestStoreCache) return _forestStoreCache;
  try {
    const o = JSON.parse(localStorage.getItem(LS_DAILY_FOREST) || '{}');
    _forestStoreCache = (o && typeof o === 'object') ? o : {};
  } catch (e) {
    _forestStoreCache = {};
  }
  return _forestStoreCache;
}

function saveDailyForestStore(o) {
  _forestStoreCache = o;
  try {
    localStorage.setItem(LS_DAILY_FOREST, JSON.stringify(o));
  } catch (e) {}
  // Permanent IndexedDB mirror — survives localStorage clears / manual wipes.
  try { idbSet(LS_DAILY_FOREST, o).catch(() => {}); } catch (e) {}
}

function persistDailyCountsFromSolved() {
  try {
    const today = todayLocalKey();
    const st = loadDailyForestStore();

    const counts = {
      physics: Math.max(0, Math.floor(Number(solved.physics) || 0)),
      chemistry: Math.max(0, Math.floor(Number(solved.chemistry) || 0)),
      maths: Math.max(0, Math.floor(Number(solved.maths) || 0)),
      updatedAt: Date.now()
    };

    const old = st[today] || {};
    if (
      old.physics !== counts.physics ||
      old.chemistry !== counts.chemistry ||
      old.maths !== counts.maths
    ) {
      st[today] = counts;
      saveDailyForestStore(st);
    }
  } catch (e) {}
}

function restoreDailyCountsIntoSolved() {
  try {
    const today = todayLocalKey();
    const st = loadDailyForestStore();
    const c = st[today];
    if (!c) return;

    ['physics', 'chemistry', 'maths'].forEach(sub => {
      const v = Math.max(0, Math.floor(Number(c[sub]) || 0));
      if (v > (Number(solved[sub]) || 0)) {
        solved[sub] = v;
      }
    });
  } catch (e) {}
}

// Generic IndexedDB mirror (key,value) handle shared with the grove script.
try {
  window._idbMirror = {
    set: (k, v) => { try { return idbSet(k, v).catch(() => {}); } catch (e) { return Promise.resolve(); } },
    get: async (k) => { try { return await idbGet(k); } catch (e) { return null; } }
  };
} catch (_) {}

// Boot recovery: pull the permanent daily forest store out of IndexedDB and merge
// it back into localStorage (so the grove/island per-day counts survive a wipe).
async function restoreDailyForestFromIDB() {
  try {
    const idbStore = await idbGet(LS_DAILY_FOREST);
    if (!idbStore || typeof idbStore !== 'object') { restoreDailyCountsIntoSolved(); return; }
    const lsStore = loadDailyForestStore();
    const merged = {};
    for (const d in lsStore) merged[d] = lsStore[d];
    let changed = false;
    for (const d in idbStore) {
      const e = idbStore[d];
      if (!e || typeof e !== 'object') continue;
      const prev = merged[d] || {};
      const nb = {
        physics: Math.max(Number(prev.physics) || 0, Number(e.physics) || 0),
        chemistry: Math.max(Number(prev.chemistry) || 0, Number(e.chemistry) || 0),
        maths: Math.max(Number(prev.maths) || 0, Number(e.maths) || 0),
        updatedAt: Math.max(Number(prev.updatedAt) || 0, Number(e.updatedAt) || 0)
      };
      if (!merged[d] ||
          nb.physics !== (Number(prev.physics) || 0) ||
          nb.chemistry !== (Number(prev.chemistry) || 0) ||
          nb.maths !== (Number(prev.maths) || 0) ||
          nb.updatedAt !== (Number(prev.updatedAt) || 0)) changed = true;
      merged[d] = nb;
    }
    if (changed) saveDailyForestStore(merged);
  } catch (e) {}
  restoreDailyCountsIntoSolved();
}
// ── Forest growth brain: cumulative study + Elo→difficulty→grow-time ───────
const LS_CUM = 'jeemax_cum_study_v1';
const LS_CUM_DAYSTART = 'jeemax_cum_daystart_v1';
let cumStudy = { physics: 0, chemistry: 0, maths: 0 };
let cumDayStart = { physics: 0, chemistry: 0, maths: 0 };
let _lastSeenStudy = { physics: 0, chemistry: 0, maths: 0 };
let _cumBooted = false;
function _loadCum() {
  try { const o = JSON.parse(localStorage.getItem(LS_CUM) || 'null'); if (o && typeof o === 'object') cumStudy = { physics: (+o.physics || 0), chemistry: (+o.chemistry || 0), maths: (+o.maths || 0) }; } catch (e) {}
  try { const d = JSON.parse(localStorage.getItem(LS_CUM_DAYSTART) || 'null'); if (d && typeof d === 'object') cumDayStart = { physics: (+d.physics || 0), chemistry: (+d.chemistry || 0), maths: (+d.maths || 0) }; } catch (e) {}
}
function _saveCum() { try { localStorage.setItem(LS_CUM, JSON.stringify(cumStudy)); } catch (e) {} }
function _saveCumDayStart() { try { localStorage.setItem(LS_CUM_DAYSTART, JSON.stringify(cumDayStart)); } catch (e) {} }
function tickCumStudy() {
  let _dirty = false;
  for (const s of ['physics', 'chemistry', 'maths']) {
    const now = Math.max(0, Math.floor(Number(studySecs[s]) || 0));
    const delta = Math.max(0, now - (_lastSeenStudy[s] || 0));   // max(0,…) makes the midnight reset a clean 0-delta
    if (delta > 0) { cumStudy[s] += delta; _dirty = true; }
    _lastSeenStudy[s] = now;
  }
  if (_dirty) _saveCum(); // one stringify + localStorage write per tick, not per subject
}
function bootCumStudy() {
  if (_cumBooted) return; _cumBooted = true;
  const hadStored = !!localStorage.getItem(LS_CUM);
  _loadCum();
  for (const s of ['physics', 'chemistry', 'maths']) {
    const now = Math.max(0, Math.floor(Number(studySecs[s]) || 0));
    if (!hadStored) cumStudy[s] = Math.max(cumStudy[s], now);     // first-run baseline (no double count)
    _lastSeenStudy[s] = now;
    if (!localStorage.getItem(LS_CUM_DAYSTART)) cumDayStart[s] = Math.max(0, cumStudy[s] - now);
  }
  _saveCum(); _saveCumDayStart();
  setInterval(tickCumStudy, 2000);
}
function snapshotCumDayStart() {   // call at the midnight reset, BEFORE studySecs is zeroed
  tickCumStudy();
  for (const s of ['physics', 'chemistry', 'maths']) cumDayStart[s] = cumStudy[s] || 0;
  _saveCumDayStart();
  for (const s of ['physics', 'chemistry', 'maths']) _lastSeenStudy[s] = 0;
}
function _clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// ==================== GEM DIAGRAM AUTO-CROP MAP ====================
// The Gem dump may carry per-question crop coordinates. When a question's
// diagram lives inside one of the source screenshots the user uploaded to
// Gemini, the Gem can emit:
//
//   "imageRef": "a1",                              // which tagged source image
//   "cropBox": { "x":0.1, "y":0.2, "w":0.3, "h":0.25 }  // normalized 0..1 box
//
// Aliases, array form ([x,y,w,h]) and pixel-scale coordinates are all
// tolerated (see _parseGemImageRef / _resolveGemBbox). On ingest the app
// counts the distinct tags, asks the user to upload ONE image per tag, and
// auto-crops every referenced diagram via cropImageFromBBox — no manual
// bounding-box drawing.
// PRIMARY aliases are unambiguous (any non-empty value is trusted).
const _GEM_TAG_PRIMARY_ALIASES = ['imageRef', 'imageTag', 'diagramRef', 'imgTag', 'sourceImage', 'pageRef', 'pdfPage'];
// EXTENDED aliases (image/img/figure/…) are only trusted when the value looks
// like a short tag token — a data URL / http URL / long blob is NOT a tag.
const _GEM_TAG_EXTENDED_ALIASES = ['image', 'img', 'figure', 'figRef', 'sourceImg', 'imageNumber', 'figureNumber', 'imageIndex', 'page', 'pageNumber', 'pageNum', 'pageIndex'];
const _GEM_BBOX_ALIASES = ['cropBox', 'bbox', 'box', 'crop', 'region', 'coords', 'cropCoords'];

// A tag value is trusted only when it's a SHORT single-token string ("a1",
// "2", "s2") or a small number — never an embedded image payload.
function _looksLikeGemTag(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0;
    if (typeof v !== 'string') return false;
    const s = v.trim();
    if (!s || s.length > 24) return false;
    if (/^(data:image\/|https?:\/\/|blob:|file:)/i.test(s)) return false;
    if (/[\s\n\r\t]/.test(s)) return false;
    return true;
}

// In-session store: normalized tag -> base64 data URL of the uploaded source
// screenshot or rendered PDF page. Deliberately in-memory only — survives
// modal reopens during the session, never touches storage quota.
let _gemImageSources = {};
// Per-tag source provenance: normTag -> { type: 'image'|'pdf', fileName, pageNum? }
let _gemSourceMeta = {};
// Rendered pages of the uploaded PDF (in-memory only): [{ pageNum, dataUrl, width, height }]
let _gemPdfPages = [];
let _gemPdfName = '';
// Active chooser state inside #gem-image-map-modal: 'choose' | 'images' | 'pdf'
let _gemMapSourceMode = 'choose';

function _firstDefined(obj, keys) {
    for (const k of keys) {
        const v = obj[k];
        if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
}

function _normGemTag(tag) {
    return String(tag == null ? '' : tag).trim().toLowerCase();
}

/**
 * Parse a cropBox value into {x,y,w,h} numbers. Accepts an object
 * ({x,y,w,h} / {left,top,width,height} / {x1,y1,x2,y2}) or a flat array
 * [x,y,w,h]. Returns null when the box is unparseable or has no area.
 */
function _parseGemBbox(raw) {
    if (!raw) return null;
    let x, y, w, h;
    if (Array.isArray(raw)) {
        if (raw.length < 4) return null;
        [x, y, w, h] = raw.slice(0, 4).map(Number);
    } else if (typeof raw === 'object') {
        const left = raw.x ?? raw.left ?? raw.x1 ?? raw.originX;
        const top = raw.y ?? raw.top ?? raw.y1 ?? raw.originY;
        const right = raw.x2 ?? raw.right;
        const bottom = raw.y2 ?? raw.bottom;
        x = Number(left);
        y = Number(top);
        w = Number(raw.w ?? raw.width ?? (right != null && left != null ? Number(right) - Number(left) : undefined));
        h = Number(raw.h ?? raw.height ?? (bottom != null && top != null ? Number(bottom) - Number(top) : undefined));
    }
    if (![x, y, w, h].every(v => Number.isFinite(v))) return null;
    if (w <= 0 || h <= 0) return null;
    return { x, y, w, h };
}

/**
 * Extract the gem auto-crop mapping from a dump question object.
 * Returns { tag, bbox } (bbox may be null when coordinates are missing) or
 * null when the question references no tagged source image.
 */
// Shared ref extraction: pulls the tag (primary aliases first, then guarded
// extended aliases) + optional cropBox out of a ref-bearing object.
function _pickGemRef(obj) {
    if (!obj || typeof obj !== 'object') return null;
    let tag = _firstDefined(obj, _GEM_TAG_PRIMARY_ALIASES);
    if (tag === undefined) {
        const ext = _firstDefined(obj, _GEM_TAG_EXTENDED_ALIASES);
        if (_looksLikeGemTag(ext)) tag = ext;
    }
    if (tag === undefined) return null;
    if (typeof tag === 'number') tag = String(tag);
    tag = String(tag).trim();
    if (!tag) return null;
    return { tag, bbox: _parseGemBbox(_firstDefined(obj, _GEM_BBOX_ALIASES)) };
}

function _parseGemImageRef(obj) {
    return _pickGemRef(obj);
}

/**
 * Resolve the cropped image bound to a single MCQ option. The auto-crop map
 * stores crops keyed by option letter ("A"), but dumps can also tag options by
 * their full string — try exact first, then a leading-letter match.
 */
function _gemOptionImageUrl(q, opt, optIdx) {
    if (!q || !q.optionImageUrls || typeof opt !== 'string') return null;
    const direct = q.optionImageUrls[opt];
    if (direct) return direct;
    // Full-string keys from older/foreign dumps may differ only by case.
    const upper = q.optionImageUrls[opt.toUpperCase()];
    if (upper) return upper;
    const m = opt.match(/^\s*([A-Za-z])\s*[\)\.:]/);
    if (m) {
        return q.optionImageUrls[m[1].toUpperCase()] || q.optionImageUrls[m[1]] || null;
    }
    if (Number.isInteger(optIdx) && optIdx >= 0 && optIdx < 26) {
        const letter = String.fromCharCode(65 + optIdx);
        return q.optionImageUrls[letter] || q.optionImageUrls[letter.toLowerCase()] || null;
    }
    return null;
}

function _gemOptionKeyForIndex(q, opt, optIdx) {
    if (typeof opt === 'string') {
        if (q && q.optionImageUrls && q.optionImageUrls[opt]) return opt;
        if (q && q.optionImageUrls && q.optionImageUrls[opt.toUpperCase()]) return opt.toUpperCase();
        const m = opt.match(/^\s*([A-Za-z])\s*[\)\.:]/);
        if (m) return m[1].toUpperCase();
    }
    if (Number.isInteger(optIdx) && optIdx >= 0 && optIdx < 26) {
        return String.fromCharCode(65 + optIdx);
    }
    return null;
}

// ── Per-option image refs. The dump can carry images inside individual MCQ
// options, e.g.:
//   "optionImages": {"A": {"imageRef":"a1","cropBox":{...}}, "B": "a1"}
// or an array form:
//   "optionImages": [{"option":"A","imageRef":"a1","cropBox":{...}}]
// Returns { 'A': {tag,bbox}, ... } or null. ──
function _parseGemOptionImages(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const raw = _firstDefined(obj, ['optionImages', 'optionImageRefs', 'optionsImages', 'optionsImageRefs', 'optionsImg']);
    if (raw === undefined) return null;
    const out = {};
    const add = (key, ref) => {
        if (ref === null || !key) return;
        let k = String(key).trim().toUpperCase();
        // Normalize full option strings ("A) 10 m", "B. 5 cm", "C: …") down to
        // the bare letter so crop storage and _gemOptionImageUrl lookups share
        // one key — otherwise an upper-cased full string would never resolve.
        const m = k.match(/^([A-Z])\s*[\)\.:]/);
        if (m) k = m[1];
        if (!k || out[k]) return; // first wins
        out[k] = { tag: ref.tag, bbox: ref.bbox || null };
    };
    if (Array.isArray(raw)) {
        for (const entry of raw) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
            const key = _firstDefined(entry, ['option', 'opt', 'label', 'key', 'letter']);
            if (key === undefined) continue;
            add(key, _pickGemRef(entry));
        }
    } else if (typeof raw === 'object') {
        for (const k of Object.keys(raw)) {
            const v = raw[k];
            // Bare tag strings are accepted as shorthand ({"A": "a1"}); URLs
            // and data blobs are never mistaken for tags.
            let ref;
            if (typeof v === 'string' || typeof v === 'number') {
                ref = _looksLikeGemTag(v) ? { tag: (typeof v === 'number' ? String(v) : v.trim()), bbox: null } : null;
            } else {
                ref = _pickGemRef(v);
            }
            add(k, ref);
        }
    }
    return Object.keys(out).length ? out : null;
}

// ── Solution/answer image ref, e.g.
//   "solutionImage": {"imageRef":"a2","cropBox":{...}}
// or a bare tag string, with a standalone crop fallback on
// solutionCrop / solutionCropBox / solCropBox / answerCrop. ──
function _parseGemSolutionImage(obj) {
    if (!obj || typeof obj !== 'object') return null;
    let ref = null;
    const raw = _firstDefined(obj, ['solutionImage', 'solImage', 'solutionImageRef', 'solutionRef', 'answerImage']);
    if (raw !== undefined) {
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            ref = _pickGemRef(raw);
        } else if (_looksLikeGemTag(raw)) {
            ref = { tag: (typeof raw === 'number' ? String(raw) : String(raw).trim()), bbox: null };
        }
    }
    if (!ref) return null;
    if (!ref.bbox) {
        ref.bbox = _parseGemBbox(_firstDefined(obj, ['solutionCrop', 'solutionCropBox', 'solCropBox', 'answerCrop', 'solutionBox']));
    }
    return ref;
}

// All tagged-image references on an item (diagram + per-option + solution),
// each with its kind so the map modal and cropper can handle every crop.
function _gemTagEntries(item) {    const out = [];
    if (item && item.gemImage && item.gemImage.tag) out.push({ kind: 'diagram', tag: item.gemImage.tag, bbox: item.gemImage.bbox });
    if (item && item.gemOptionImages && typeof item.gemOptionImages === 'object') {
        for (const k of Object.keys(item.gemOptionImages)) {
            const ref = item.gemOptionImages[k];
            if (ref && ref.tag) out.push({ kind: 'option', opt: k, tag: ref.tag, bbox: ref.bbox });
        }
    }
    if (item && item.gemSolutionImage && item.gemSolutionImage.tag) {
        out.push({ kind: 'solution', tag: item.gemSolutionImage.tag, bbox: item.gemSolutionImage.bbox });
    }
    return out;
}

/**
 * Distinct tagged source images referenced by an ingestion batch, in order of
 * first appearance (the "how many are there" count the user asked for).
 */
function _collectGemImageTags(items) {
    const seen = new Set();
    const tags = [];
    for (const it of items || []) {
        for (const entry of _gemTagEntries(it)) {
            const t = typeof entry.tag === 'string' ? entry.tag.trim() : '';
            if (!t) continue;
            const key = _normGemTag(t);
            if (seen.has(key)) continue;
            seen.add(key);
            tags.push(t);
        }
    }
    return tags;
}

/**
 * Normalize a parsed bbox against the actual decoded image dimensions.
 * Coordinates above 1.0 are treated as raw PIXEL offsets (auto-detected) and
 * converted to fractions; everything is then clamped into the unit square so
 * cropImageFromBBox never draws outside the canvas. Returns null when the box
 * collapses to nothing.
 */
function _resolveGemBbox(bbox, imgW, imgH) {
    if (!bbox) return null;
    let { x, y, w, h } = bbox;
    // Pixel-scale auto-detection. Coordinates are NORMALIZED (0..1) unless the
    // box is unambiguous pixel geometry: offsets/sizes that could never be
    // fractions — e.g. {x:120, y:340, w:260, h:190}. A slightly sloppy
    // normalized box (x:-0.02 or w:1.05 from Gemini) must NOT be misread as
    // pixels, so we require x,y ≥ 0 AND w,h ≥ 1 before converting.
    const inRange = (v) => v >= -0.25 && v <= 1.25;
    const allNormalized = [x, y, w, h].every(inRange);
    const looksPixel = x >= 0 && y >= 0 && w >= 1 && h >= 1;
    if (!allNormalized && looksPixel && imgW > 0 && imgH > 0) {
        x /= imgW; w /= imgW; y /= imgH; h /= imgH;
    }
    // Clamp into the unit square and enforce a minimum crop size.
    x = Math.min(Math.max(x, 0), 0.9999);
    y = Math.min(Math.max(y, 0), 0.9999);
    w = Math.min(Math.max(w, 0), 1 - x);
    h = Math.min(Math.max(h, 0), 1 - y);
    if (w < 0.001 || h < 0.001) return null;
    return { x, y, w, h };
}

/**
 * Legacy-regex equivalent of _parseGemImageRef: pulls imageRef + cropBox out
 * of the raw metadata string that the freeform parser assembles per segment.
 */
function _compileLegacyGemImageRef(metadata) {
    if (!metadata) return null;
    let tag = null;
    for (const key of _GEM_TAG_PRIMARY_ALIASES) {
        const m = metadata.match(new RegExp('"' + key + '"\\s*:\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"', 'i'));
        if (m && m[1]) { tag = m[1]; break; }
    }
    if (tag === null) {
        // Extended aliases: accept a quoted string or a bare number, guarded
        // by the same short-tag heuristic so data URLs never match.
        for (const key of _GEM_TAG_EXTENDED_ALIASES) {
            const m = metadata.match(new RegExp('"' + key + '"\\s*:\\s*(?:"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"|(\\d+))', 'i'));
            if (m) {
                const raw = m[1] !== undefined ? m[1] : m[2];
                if (_looksLikeGemTag(raw)) { tag = String(raw); break; }
            }
        }
    }
    if (tag === null) return null;
    let rawBbox = null;
    for (const key of _GEM_BBOX_ALIASES) {
        const objM = metadata.match(new RegExp('"' + key + '"\\s*:\\s*\\{([\\s\\S]*?)\\}', 'i'));
        if (objM && objM[1]) {
            const num = (k) => {
                const m = objM[1].match(new RegExp('"' + k + '"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)', 'i'));
                return m ? parseFloat(m[1]) : NaN;
            };
            rawBbox = { x: num('x'), y: num('y'), w: num('w'), h: num('h') };
            break;
        }
        const arrM = metadata.match(new RegExp('"' + key + '"\\s*:\\s*\\[([\\d.,\\s-]+)\\]', 'i'));
        if (arrM && arrM[1]) {
            const nums = arrM[1].split(',').map(s => parseFloat(s.trim())).filter(n => Number.isFinite(n));
            if (nums.length >= 4) { rawBbox = { x: nums[0], y: nums[1], w: nums[2], h: nums[3] }; break; }
        }
    }
    return { tag, bbox: _parseGemBbox(rawBbox) };
}
// Validate image sources before injecting into HTML: only app-generated
// data:image, https, or blob: URLs are allowed — anything else (crafted
// `" onerror=…` payloads) is dropped.
function _safeImgSrc(url) {
    if (typeof url !== 'string' || !url) return '';
    if (/^(data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,|https:\/\/|blob:)/i.test(url)) {
        return url.replace(/"/g, '&quot;');
    }
    return '';
}
// NaN-safe qElo read: `x || 1200` only guards falsy, not NaN from corrupt
// storage — NaN would flow into Math.max(...) and persist as NaN.
function _safeQElo(q) {
    return (q && typeof q.qElo === 'number' && isFinite(q.qElo) && q.qElo > 0) ? q.qElo : 1200;
}
function applyDifficulty(q, subj, eloResult) {
  if (!q) return;
  const ns = _normalizeSubjectKey(subj);
  const oldQ = eloResult ? _safeQElo({ qElo: eloResult.oldQElo }) : _safeQElo(q);
  const oldU = eloResult ? (eloResult.oldSubjectElo || 1200) : (AppState.elo[ns] || 1200);
  const d = _clamp01((oldQ - oldU + 400) / 800);
  q.difficulty = d;
  q.difficultyLabel = d < 0.34 ? 'easy' : d < 0.67 ? 'mid' : 'tough';
  q.growSeconds = (5 - 4 * d) * 3600;
}
function stampPlantCum(q, subj) {
  if (!q || q.plantCumStudy != null) return;     // stamp ONCE — the honest "first solved" moment
  q.plantCumStudy = Math.floor(cumStudy[_normalizeSubjectKey(subj)] || 0);
  if (q.oak == null) q.oak = Math.random() < 0.10;   // ~10% of solved questions become a dark oak
}
window.__forestGrowth = {
  cum: (s) => Math.floor(cumStudy[_normalizeSubjectKey(s)] || 0),
  dayStart: (s) => Math.floor(cumDayStart[_normalizeSubjectKey(s)] || 0),
  difficulty: (qElo, subj) => { const u = AppState.elo[_normalizeSubjectKey(subj)] || 1200; return _clamp01(((qElo || 1200) - u + 400) / 800); },
  growSecondsFor: (d) => (5 - 4 * _clamp01(d)) * 3600,
  label: (d) => { d = _clamp01(d); return d < 0.34 ? 'easy' : d < 0.67 ? 'mid' : 'tough'; },
  sizeFactor: (d) => 0.6 + 0.7 * _clamp01(d),
  heightScale: (m) => 0.30 + 0.70 * _clamp01(m),
  maturity: (plantCum, growSec, subj) => {
    growSec = growSec > 0 ? growSec : 10800;
    const ns = _normalizeSubjectKey(subj);
    const base = (plantCum != null) ? plantCum : (cumDayStart[ns] || 0);
    return _clamp01(((cumStudy[ns] || 0) - base) / growSec);
  }
};
let cropSession = {
    sourceImages: [],
    currentQuestionIdx: 0,
    allQuestions: [],
    activeCrop: false,
    drawing: { startX: 0, startY: 0, endX: 0, endY: 0, sourceId: null },
    canvasRefs: {},
    ctxRefs: {},
    imgRefs: {},
    toggleButtonSize: 18,
    // ── Surgical single-crop mode ──
    // When non-null, the crop modal is operating in "surgical" mode for the
    // Gemini Gem Text Track: a single source image was uploaded via
    // window.triggerSurgicalDiagramUpload(idx) and the user is drawing ONE
    // bounding box to bind a diagram to AppState.extractedItems[idx].
    // When null, the traditional multi-crop pipeline runs untouched.
    surgicalTargetIdx: null,
};
let _cropResizeBound = false;

let overheatActive = false;
let overheatUntil = null;
let overheatUsed = false;
let overheatTimeout = null;
let currentTier = 'yellow';
let currentFrame = 0;
let lastTime = 0;
let currentIntensity = 0.62;
let particles = [];

// ==================== MODAL FUNCTIONS ====================
// ── Modal open/close race guard ──
// openModal defers `.active` to a requestAnimationFrame so the fade-in CSS
// transition can start from display:flex. If a modal is closed in that same
// frame (open → close in one synchronous flow, e.g. mode-exit right after a
// mode-start), the close removes `.active` FIRST, then the stale rAF re-adds
// it — so the deferred `display='none'` check sees `.active` and bails,
// leaving a zombie modal stuck on screen. A monotonic per-modal token makes
// every close invalidate any pending open rAF.
const _modalOpenTokens = {};

export function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (id === 'practice-modal') {
        try {
            if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => {});
            }
        } catch (_) {}
        try { _ensureStreakLoop(); } catch (_) {}
        // Own the user's attention while a solve is on stage (P0-1 gate).
        SessionFocus.acquire('practice');
        try { document.body.classList.add('pq-active'); } catch (_) {}
        // Restore last chosen Roast/Parchment theme (defaults to Roast dark mode, never light mode)
        try {
            const _useRoast = getSavedPracticeThemeIsRoast();
            document.body.classList.toggle('immersive-active', _useRoast);
            if (typeof _syncImmersiveBtn === 'function') _syncImmersiveBtn();
            else {
                const _mb = document.getElementById('immersive-focus-btn');
                if (_mb && _mb.classList.contains('pq-corner-moon')) {
                    _mb.textContent = _useRoast ? '◑' : '☾';
                    _mb.style.color = _useRoast ? '#d4a017' : '';
                }
            }
        } catch (_) {}
        try { _pqBindHold(); } catch (_) {}
    }
    // Manual Log-a-Mistake form: restore any unsaved draft [AUDIT P1-9].
    if (id === 'add-error-modal' && typeof window.__restoreAddErrorDraft === 'function') {
        try { window.__restoreAddErrorDraft(); } catch (_) {}
    }
    m.style.display = 'flex';
    // Hydrate LaTeX in the freshly-opened modal synchronously (the observer
    // is a backup). Idempotent: already-rendered wrappers are never touched.
    if (m.hasAttribute('data-math-rendered')) m.removeAttribute('data-math-rendered');
    processElementMath(m);
    const token = (_modalOpenTokens[id] || 0) + 1;
    _modalOpenTokens[id] = token;
    requestAnimationFrame(() => {
        if (_modalOpenTokens[id] === token) m.classList.add('active');
    });
}

// ── Unified Escape-to-close [AUDIT P2: modal grammar was split three ways] ──
// One delegated handler sweeps the TOPMOST active generic overlay. Enforcement
// surfaces (timer notification, checkpoint, crop) are excluded —
// they intentionally have no dismissal shortcut. The practice modal keeps its
// live-attempt confirmation. Typing targets never trigger a close.
try {
    const ESCAPE_EXEMPT = new Set(['timer-notify-modal', 'crop-modal', 'lockin-scope-modal']);
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        // Vault SR drawer first (it sits above everything as an overlay div).
        const drawer = document.getElementById('sr-practice-overlay');
        if (drawer) { try { closePracticeDrawer(); } catch (_) {} return; }
        const open = Array.from(document.querySelectorAll('.modal-overlay.active'))
            .filter(m => m.style.display !== 'none');
        if (!open.length) return;
        const top = open[open.length - 1];
        if (!top.id || top.hasAttribute('data-keep-escape')) return;
        if (ESCAPE_EXEMPT.has(top.id)) return;
        if (top.id === 'practice-modal' && AppState.practiceTimer) {
            if (!confirm('Leave this solve?\n\nYour focus sprint is still running — closing now ends this attempt and loses its progress.')) {
                e.preventDefault();
                return;
            }
        }
        if (top.id === 'practice-modal') {
            closePracticeModal();
            return;
        }
        closeModalStr(top.id);
    }, false);
} catch (_) {}

// ── Global low-friction tab navigation shortcuts (Alt+1 .. Alt+5) ──
try {
    const TAB_KEY_MAP = {
        '1': 'practice',
        '2': 'errors',
        '3': 'mocks',
        '4': 'dashboard',
        '5': 'settings'
    };
    document.addEventListener('keydown', function (e) {
        if (!e.altKey || e.ctrlKey || e.metaKey) return;
        const targetTab = TAB_KEY_MAP[e.key];
        if (!targetTab) return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        const activeModal = document.querySelector('.modal-overlay.active:not(#practice-modal)');
        if (activeModal && activeModal.style.display !== 'none') return;
        if (window._mockRunnerActive) return;

        e.preventDefault();
        const nav = document.querySelector(`.nav-item[data-tab="${targetTab}"]`);
        if (typeof window.switchTab === 'function') {
            window.switchTab(targetTab, nav);
        }
    }, false);
} catch (_) {}

export function closeModal(e, id, force) {
    if (typeof e === 'string') { closeModalStr(e); return; }
    const m = document.getElementById(id);
    if (!m) return;
    if (id === 'practice-modal' && !force) {
        // Pure-display flow stage: clicking on paper background or stray taps must NEVER close the stage.
        // Explicit exit is only via closePracticeModal() (the ✕ button) or Escape key.
        return;
    }
    if (force || (e && e.target === m)) {
        // ── Stray-tap guard [AUDIT P1-8] ──
        // A thumb landing just outside the card must not silently kill a
        // LIVE timed attempt: it cleared the sprint timer, the Flow/Hardcore
        // stacks and any armed lifeline with no confirm and no undo.
        // Programmatic closes (force) and explicit X buttons are unaffected.
        if (id === 'practice-modal' && !force && e && e.target === m && AppState.practiceTimer) {
            const keepGoing = typeof confirm === 'function'
                ? !confirm('Leave this solve?\n\nYour focus sprint is still running — closing now ends this attempt and loses its progress.')
                : false;
            if (keepGoing) return;
        }
        _modalOpenTokens[id] = (_modalOpenTokens[id] || 0) + 1; // invalidate pending open rAF
        m.classList.remove('active');
        setTimeout(() => { if (!m.classList.contains('active')) m.style.display = 'none'; }, 300);
        if (id === 'practice-modal') {
            SessionFocus.release('practice');
            try { document.body.classList.remove('pq-active'); } catch (_) {}
            try { document.body.classList.remove('immersive-active'); } catch (_) {}
            try {
                if (document.fullscreenElement && document.exitFullscreen) {
                    document.exitFullscreen().catch(() => {});
                }
            } catch (_) {}
            if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
            try { _pqCancelChromeFade(); } catch (_) {}
            try { _pqClearFailBeat(); } catch (_) {}
            try { _pqResetRematchSession(); } catch (_) {}
            // Parity with closePracticeModal(): a backdrop dismiss used to
            // leak the run's Flow/Hardcore navigation stacks into the next
            // session and keep a lifeline pick armed for an unrelated solve.
            try { _clearModeHistory(); } catch (_) {}
            window.__lastQuestionPickedWithLifeline = false;
        }
    }
}

export function closeModalStr(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (id === 'practice-modal') {
        SessionFocus.release('practice');
        try { document.body.classList.remove('pq-active'); } catch (_) {}
        try { document.body.classList.remove('immersive-active'); } catch (_) {}
        try {
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        } catch (_) {}
        try { _pqCancelChromeFade(); } catch (_) {}
    }
    _modalOpenTokens[id] = (_modalOpenTokens[id] || 0) + 1; // invalidate pending open rAF
    m.classList.remove('active');
    setTimeout(() => { if (!m.classList.contains('active')) m.style.display = 'none'; }, 300);
}

/**
 * Synchronous, transition-bypassing modal hide.
 *
 * `closeModalStr` removes `.active` immediately but defers the actual
 * `display='none'` for 300ms so the fade-out CSS transition can play. That
 * delay is a problem when we need to IMMEDIATELY swap one full-screen flex
 * overlay for another (e.g. preview-modal → crop-modal, or upload-modal →
 * preview-modal): for 300ms both overlays keep `display:flex` inline, and if
 * the dismissed one has the higher z-index it keeps capturing pointer
 * events and visually burying the new one.
 *
 * This helper tears the modal down in a single synchronous tick — remove
 * `.active`, force `display='none'` inline — so the next overlay is the only
 * one on stage the moment it opens. The fade-out animation is sacrificed,
 * but correctness > prettiness here.
 */
function forceHideModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (id === 'practice-modal') {
        SessionFocus.release('practice');
        try { document.body.classList.remove('pq-active'); } catch (_) {}
        try { document.body.classList.remove('immersive-active'); } catch (_) {}
        try {
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            }
        } catch (_) {}
        try { _pqCancelChromeFade(); } catch (_) {}
    }
    _modalOpenTokens[id] = (_modalOpenTokens[id] || 0) + 1; // invalidate pending open rAF
    m.classList.remove('active');
    m.style.display = 'none';
}

export function triggerStreakShield() {
    let visualizer = document.getElementById('streak-visualizer');
    if (!visualizer || visualizer.offsetParent === null) {
        const all = document.querySelectorAll('#streak-visualizer, #sr-streak-visualizer');
        for (const v of all) { if (v.offsetParent !== null) { visualizer = v; break; } }
    }
    if (!visualizer || visualizer.offsetParent === null) return;
    // Visual shield pop → gated by Visual FX
    if (!window.FX || window.FX.wantEffects()) {
        const shield = document.createElement('span');
        shield.className = 'streak-shield';
        shield.textContent = '🛡️';
        visualizer.appendChild(shield);
        shield.addEventListener('animationend', () => shield.remove());
    }
    // Audio burst → gated by Sound. One shared context: a fresh
    // AudioContext per pop used to accumulate toward the browser's
    // concurrency cap until ALL app audio silently died.
    if (!window.FX || window.FX.wantSound()) {
        try {
            if (!window.__jmaxSharedAudio) {
                window.__jmaxSharedAudio = new (window.AudioContext || window.webkitAudioContext)();
            }
            const ctx = window.__jmaxSharedAudio;
            if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
            const now = ctx.currentTime;
            const bufferSize = ctx.sampleRate * 0.15;
            const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
            const source = ctx.createBufferSource(); source.buffer = buffer;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
            source.connect(gain).connect(ctx.destination);
            source.start(now); source.stop(now + 0.15);
        } catch (e) {}
    }
}

// ==================== SIDEBAR & TABS ====================
export function toggleSidebar() {
    const sb = document.getElementById('sidebar');
    sb.classList.toggle('collapsed');
    // v4 shell: the button carries an SVG chevron + a text span — write the
    // label into the span (and flip aria-label) instead of nuking innerHTML.
    const btn = document.querySelector('.collapse-btn');
    const collapsed = sb.classList.contains('collapsed');
    const txt = btn && btn.querySelector('.collapse-txt');
    if (txt) txt.textContent = 'Shrink'; else if (btn) btn.textContent = 'Shrink';
    if (btn) {
        btn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
        btn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    }
}

// Last sibling-save sequence seen by switchTab's reload gate (storage.js
// bumps window.__jmaxRemoteSavedSeq whenever a foreign tab commits).
let _lastRemoteSaveSeq = 0;

export async function switchTab(viewId, element) {
    if (viewId === 'dashboard') viewId = 'practice';
    document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
    const targetView = document.getElementById('view-' + viewId);
    if (targetView) targetView.classList.add('active');

    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    if (element) element.classList.add('active');

    const header = document.getElementById('main-header');
    if (header) {
        header.classList.add('hidden');
    }

    // Re-read persisted state ONLY when a sibling tab committed since our last
    // read (storage.js bumps __jmaxRemoteSavedSeq on every foreign save ping).
    // Our own in-memory state is authoritative between saves, so the common
    // single-tab switch skips a full IndexedDB deserialize of the whole bank.
    let _remoteSeq = 0;
    try { _remoteSeq = Number(window.__jmaxRemoteSavedSeq) || 0; } catch (_) {}
    if (_remoteSeq !== _lastRemoteSaveSeq) {
        _lastRemoteSaveSeq = _remoteSeq;
        // Flush any pending coalesced save BEFORE re-reading the bank from IDB,
        // or a tab switch right after a solve could load stale persisted state.
        try { await flushSaves(); } catch (_) {}
        await loadDataAsync();
    }
    // Both are cheap and independent of the reload: bootCumStudy is a one-shot
    // (it also owns the only start of the 2s cum-study ticker), and the restore
    // is a localStorage max-merge that is a no-op against current memory.
    bootCumStudy();
    restoreDailyCountsIntoSolved();
    if (viewId === 'practice') {
        showPracticeSubview('practice-subject-view');
        try { updateQuickLaunchAndArena(); } catch (_) {}
    } else {
        try { ChapterGalaxy.onLeaveView(); } catch (_) {}
    }
    if (viewId === 'errors') {
        assignDailyBountyIfNeeded();
        try { refreshBountyRail(); } catch (_) {}
        renderErrorMatrixFromBank();
        filterErrors();
        renderErrorResolutionDashboard(); // NEW: refresh error dashboard when viewing errors
    }
    if (viewId === 'dashboard') {
        try { void renderDailyVarianceHeatmap(); } catch (_) {}
        try { renderChapterDecayGrid(); } catch (_) {}
        try { renderChapterProgressList(); } catch (_) {}
    }
    try { _updateBioGuardBeacon(); } catch (_) {}
    try { _renderCalibrationReport(); } catch (_) {}
    try { Heartbeat.syncVoidState(); } catch (_) {}
}

export function showPracticeSubview(id) {
    document.querySelectorAll('#view-practice .practice-subview').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(id);
    if (target) target.classList.add('active');
    if (id !== 'practice-chapters-view') {
        try { ChapterGalaxy.onLeaveView(); } catch (_) {}
    }
    try { Heartbeat.syncVoidState(); } catch (_) {}
}

function _resetMoodCapacity() {
    AppState.moodMultiplier = 1.0;
}

// ── Bio-Guard Monitoring Loop ──────────────────────────────────────────────
// Syncs #bio-guard-beacon on a 10s cadence (pauses while hidden).
(function _initBioGuardMonitor() {
    if (window.__bioGuardMonitorInit) return;
    window.__bioGuardMonitorInit = true;

    function _tick() {
        if (typeof document !== 'undefined' && document.hidden) return;
        try { _updateBioGuardBeacon(); } catch (_) {}
    }

    function _start() {
        _tick();
        setInterval(_tick, 10000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', _start);
    } else {
        _start();
    }
})();

/** Sync #bio-guard-beacon in sidebar chrome (hidden when healthy <30% CNS). */
function _updateBioGuardBeacon() {
    try {
        const b = document.getElementById('bio-guard-beacon');
        if (!b) return;
        const maxCns = (typeof CNSLoad !== 'undefined' && CNSLoad.getMaxCnsReading) ? CNSLoad.getMaxCnsReading() : 0;
        if (maxCns >= 0.30) {
            const pct = Math.round(maxCns * 100);
            const [badge, mult, tier] = maxCns >= 0.90 ? ['🌑', '0.20', 'cns-high']
                : maxCns >= 0.75 ? ['🪦', '0.40', 'cns-high']
                : maxCns >= 0.55 ? ['🥀', '0.65', 'cns-high']
                : ['🪴', '0.85', 'cns-warn'];
            b.hidden = false;
            b.dataset.tier = tier;
            b.textContent = `${badge} CNS ${pct}% · ×${mult}`;
            b.title = `Central nervous fatigue (${pct}%). Pacing solves protects ELO yield.`;
            return;
        }
        b.hidden = true;
    } catch (_) {}
}

window.onBioGuardBeaconClick = function () {
    try {
        const maxCns = Math.round((CNSLoad.getMaxCnsReading?.() || 0) * 100);
        window.__jmaxAppToast?.(`Bio Guard: CNS ${maxCns}%`);
    } catch (_) {}
};

/** Pace tick: "where you'd want to be by now" marker on a progress bar.
 *  Purely cosmetic — never blocks the counters. */
function _updatePaceTick(barId) {
    try {
        const bar = document.getElementById(barId);
        if (!bar) return;
        const meter = bar.parentElement;
        if (!meter) return;
        const tick = meter.querySelector('.tp-pace');
        if (tick) tick.style.display = 'none';
    } catch (_) { /* cosmetic only */ }
}

function updateQuickLaunchAndArena() {
    const perSubjCount = new Map(); // raw or normalized subject -> question count
    try {
        const attackBtn = document.getElementById('dq-attack-btn');
        const attackLbl = document.getElementById('dq-attack-label');
        const vaultBtn = document.getElementById('dq-vault-btn');
        const vaultLbl = document.getElementById('dq-vault-label');

        let weakest = null;
        let lowestAcc = 1.1;
        const allChapters = AppState.chapters || {};
        // Single pass over the bank: per-(subject, normalized chapter) tallies
        // and per-subject counts.
        const perCh = new Map();   // rawSubject::normChapter -> {solved,wrong}
        let dueErrors = 0;
        const _now = Date.now();
        for (const q of (AppState.questionBank || [])) {
            if (!q) continue;
            const sKey = (typeof _normalizeSubjectKey === 'function') ? _normalizeSubjectKey(q.subject) : String(q.subject || '').trim().toLowerCase();
            if (sKey) perSubjCount.set(sKey, (perSubjCount.get(sKey) || 0) + 1);
            if (q.status === 'solved' || q.status === 'wrong') {
                const key = (sKey || q.subject) + '::' + String(q.chapter || '').trim().toLowerCase();
                let a = perCh.get(key);
                if (!a) { a = { solved: 0, wrong: 0 }; perCh.set(key, a); }
                if (q.status === 'solved') a.solved++; else a.wrong++;
            }
            if (q.status === 'wrong' || (q.reviewDue && q.reviewDue <= _now)) dueErrors++;
        }
        const _zeroTally = { solved: 0, wrong: 0 };
        for (const [subj, chaps] of Object.entries(allChapters)) {
            for (const ch of (chaps || [])) {
                const a = perCh.get(subj + '::' + String(ch || '').trim().toLowerCase()) || _zeroTally;
                const attempts = a.solved + a.wrong;
                const acc = attempts > 0 ? a.solved / attempts : 0.5;
                if (acc < lowestAcc || !weakest) {
                    lowestAcc = acc;
                    weakest = { subject: subj, chapter: ch };
                }
            }
        }
        if (weakest && attackLbl) {
            attackLbl.textContent = `Attack Weakest: ${weakest.chapter} →`;
            if (attackBtn && !attackBtn.dataset.bound) {
                attackBtn.dataset.bound = '1';
                attackBtn.onclick = () => {
                    const nav = document.querySelector('[data-tab="practice"]');
                    if (typeof window.switchTab === 'function') window.switchTab('practice', nav);
                    if (typeof window.selectSubject === 'function') window.selectSubject(weakest.subject);
                    if (typeof window.openChapterDetail === 'function') window.openChapterDetail(weakest.chapter);
                };
            }
        }

        const now = _now;
        const dueErrCount = dueErrors;
        if (vaultLbl) {
            vaultLbl.textContent = dueErrCount > 0 ? `Vault Due: ${dueErrCount} error${dueErrCount === 1 ? '' : 's'} →` : 'Open Error Vault →';
        }
        if (vaultBtn && !vaultBtn.dataset.bound) {
            vaultBtn.dataset.bound = '1';
            vaultBtn.onclick = () => {
                const nav = document.querySelector('[data-tab="errors"]');
                if (typeof window.switchTab === 'function') window.switchTab('errors', nav);
            };
        }
    } catch (_) {}

    try {
        ['physics', 'chemistry', 'maths'].forEach(sub => {
            const metaEl = document.getElementById(`subj-meta-${sub}`);
            if (metaEl) {
                const chCount = (AppState.chapters && AppState.chapters[sub] && AppState.chapters[sub].length) || 0;
                const qCount = perSubjCount.get(sub) || 0;
                metaEl.textContent = `${chCount} chapters · ${qCount} questions`;
            }
            const subjectCard = document.querySelector(`.subject-col[data-subject="${sub}"] .subject-card`);
            if (subjectCard) {
                const chapterNames = (AppState.chapters && AppState.chapters[sub]) || [];
                let healthSum = 0;
                let healthN = 0;
                chapterNames.forEach(ch => {
                    try {
                        const h = _getChapterHealth(sub, ch);
                        if (Number.isFinite(h)) { healthSum += h; healthN++; }
                    } catch (_) {}
                });
                const avgHealth = healthN ? Math.max(0, Math.min(100, healthSum / healthN)) : 0;
                subjectCard.dataset.band = avgHealth >= 90 ? 'ready' : (avgHealth >= 80 ? 'fading' : 'critical');
                subjectCard.style.setProperty('--ring-pct', avgHealth.toFixed(1));
            }
            const dayCountEl = document.getElementById(`arena-day-count-${sub}`);
            if (dayCountEl) {
                dayCountEl.textContent = String((solved && solved[sub]) || 0);
            }
        });
    } catch (_) {}
    try { renderArenaOrdersStrip(); } catch (_) {}
}

/**
 * Render the compact "Today's Orders" strip inside #practice-subject-view
 * combining Daily Bounty Boss, Directive Conquest Headline (1.5x LU),
 * 2 side quests, and any pending Voltage Spin reward — keeping idle state clean.
 */
export function renderArenaOrdersStrip() {
    const strip = document.getElementById('arena-orders-strip');
    if (!strip) return;
    const hasBounty = !!(AppState.bounty && !AppState.bounty.done && AppState.bounty.active && AppState.bounty.questionId);
    if (!hasBounty) {
        strip.hidden = true;
        strip.innerHTML = '';
        return;
    }

    const chips = [];
    const bq = (AppState.questionBank || []).find(item => item && item.id != null && String(item.id) === String(AppState.bounty.questionId));
    const bPlace = bq ? (bq.chapter || bq.subject || 'Boss') : 'Boss';
    const bTime = AppState.bounty.timeLimit ? formatTime(AppState.bounty.timeLimit) : '';
    chips.push(`<button type="button" class="orders-chip orders-chip--bounty" onclick="openDailyBounty()" title="Launch Daily Bounty Boss for 3× payoff">` +
        `<span class="oc-ico">⚔️</span><span class="oc-label">Bounty: ${escapeHtml(bPlace)}</span>` +
        `${bTime ? `<span class="oc-meta">${escapeHtml(bTime)}</span>` : ''}</button>`);

    strip.innerHTML =
        `<div class="orders-head">` +
            `<span class="orders-kicker">TODAY'S ORDERS</span>` +
            `<span class="orders-rem">BOSS ACTIVE</span>` +
        `</div>` +
        `<div class="orders-chips">${chips.join('')}</div>`;
    strip.hidden = false;
}
window.renderArenaOrdersStrip = renderArenaOrdersStrip;

export async function updateUI() {
    ['physics', 'chemistry', 'maths'].forEach(sub => {
        const countEl = document.getElementById(`${sub}-count`);
        if (countEl) countEl.textContent = solved[sub];
        const tgtLbl = document.getElementById(`tgt-${sub.substring(0, 4)}-lbl`);
        if (tgtLbl) tgtLbl.textContent = `/ ${AppState.activeTargets[sub]}`;
        const pct = AppState.activeTargets[sub] > 0 ? Math.min(100, (solved[sub] / AppState.activeTargets[sub]) * 100) : 0;
        const barEl = document.getElementById(`${sub}-bar`);
        if (barEl) barEl.style.width = `${pct}%`;
        _updatePaceTick(`${sub}-bar`);
    });
    _updatePaceTick('tp-total-bar');

    persistDailyCountsFromSolved();

    try { _updateBioGuardBeacon(); } catch (_) {}

    let totalSolved = solved.physics + solved.chemistry + solved.maths;
    let totalTgt = AppState.activeTargets.physics + AppState.activeTargets.chemistry + AppState.activeTargets.maths;
    let variance = totalTgt === 0 ? 0 : ((totalSolved - totalTgt) / totalTgt) * 100;
    let varEl = document.getElementById('variance-val');
    if (varEl) {
        if (totalSolved === 0) {
            varEl.textContent = 'Ready';
            varEl.dataset.state = 'ready';
        } else {
            varEl.textContent = (variance > 0 ? "+" : "") + variance.toFixed(1) + "%";
            varEl.dataset.state = variance >= 0 ? 'positive' : 'negative';
        }
    }
    updateQuickLaunchAndArena();

    const tpTotalEl = document.getElementById('tp-total');
    if (tpTotalEl) tpTotalEl.textContent = totalSolved;
    const tpTgtEl = document.getElementById('tp-total-tgt');
    if (tpTgtEl) tpTgtEl.textContent = `/ ${totalTgt}`;
    const tpStrokeEl = document.getElementById('tp-total-bar');
    if (tpStrokeEl) tpStrokeEl.style.width = `${Math.min(100, (totalTgt > 0 ? totalSolved / totalTgt : 0) * 100)}%`;

    try {
        const trackerCard = document.querySelector('.dash-card-tracker');
        if (trackerCard) {
            ['physics', 'chemistry', 'maths'].forEach(sub => {
                const row = trackerCard.querySelector(`.compact-subject-card[data-subject="${sub}"]`);
                if (row) row.classList.toggle('tp-sub-done', AppState.activeTargets[sub] > 0 && solved[sub] >= AppState.activeTargets[sub]);
            });
            trackerCard.classList.toggle('tp-day-done', totalTgt > 0 && totalSolved >= totalTgt);
        }
    } catch (_) { /* cosmetic only */ }

    // ── Contribution graph: use the same daily variance definition as the
    // live strip above, but keep the historical grid on the dashboard ledger.
    try {
        const dashboard = document.getElementById('view-dashboard');
        if (dashboard && dashboard.classList.contains('active')) {
            void renderDailyVarianceHeatmap();
        }
    } catch (_) { /* the graph must never block the live counters */ }

    // ── Cognitive MMR Matrix hydration (global profile row + subject
    // monitors + deficit lockdown protocol). Runs on every updateUI tick so
    // the dashboard always reflects the live rating state. These three are
    // heavy full-DOM rebuilds that grow with the bank — gate them to the
    // dashboard view so solving inside the practice modal (or any other tab)
    // doesn't re-render hidden dashboard DOM every time. switchTab()
    // re-renders them on entry, so nothing goes stale. ──
    try {
        const v = document.getElementById('view-dashboard');
        if (v && v.classList.contains('active')) {
            renderEloMatrix();
            renderChapterDecayGrid();
            renderChapterProgressList();
        }
        // The calibration readout is header chrome now (visible on every tab),
        // so refresh it on EVERY updateUI regardless of where the solve happened.
        try { _renderCalibrationReport(); } catch (_) {}
    } catch (_) { /* never block updateUI */ }

    // ── Debounced streak refresh ──
    // updateStreakDisplay() does an async getDailyHistory() IDB read on every
    // call. changeCount fires updateUI per solve — that read on every solve is
    // a hot-path cost that grows as the ledger grows. Collapse bursts to one
    // refresh 800ms after the last change (still instant-feeling).
    try {
        clearTimeout(window.__streakRefreshTimer);
        window.__streakRefreshTimer = setTimeout(() => { updateStreakDisplay(); }, 800);
    } catch (_) {
        updateStreakDisplay();
    }
}

// ==================== DAILY VARIANCE CONTRIBUTION GRAPH ====================
// GitHub-style 53-week grid over the permanent daily solve ledger. The level
// is deliberately target-relative so the green intensity means something:
//   0 = no solves, 1 = under 50% of target, 2 = under target,
//   3 = target to +25%, 4 = more than +25% over target.
let _varianceHeatmapRenderToken = 0;
// Last-render fingerprint (date key + ledger length + live totals). Lets the
// grid skip pointless rebuilds on updateUI ticks where nothing changed.
let _varianceHeatmapFingerprint = '';

function _varianceDateKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function _varianceEntryCount(entry) {
    if (!entry || typeof entry !== 'object') return 0;
    const keys = ['physics', 'chemistry', 'maths'];
    const hasBreakdown = keys.some(key => Object.prototype.hasOwnProperty.call(entry, key));
    if (hasBreakdown) return keys.reduce((sum, key) => sum + (Number(entry[key]) || 0), 0);
    return Number(entry.count) || 0;
}

function _varianceLevel(count, target) {
    if (count <= 0) return 0;
    const ratio = target > 0 ? count / target : 1;
    if (ratio < 0.5) return 1;
    if (ratio < 1) return 2;
    // Target reached (or beaten) → fully bright. Overshoot days share the
    // same top dot so every on-target day reads identically.
    return 4;
}

export async function renderDailyVarianceHeatmap() {
    const grid = document.getElementById('daily-variance-grid');
    if (!grid) return;

    let history = Array.isArray(window._dailyHistoryCache) ? window._dailyHistoryCache : null;
    if (!history || history.length === 0) {
        try { history = await getDailyHistory(); } catch (_) { history = []; }
    }

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const todayKey = _varianceDateKey(today);
    const liveTotal = solved.physics + solved.chemistry + solved.maths;

    // Cheap skip, deliberately BEFORE the render token is bumped so a no-op
    // tick never invalidates an in-flight render. The grid only changes when
    // the date, the ledger, or the live counters change.
    const fingerprint = todayKey + '|' + (history ? history.length : 0) + '|' + liveTotal;
    if (fingerprint === _varianceHeatmapFingerprint) return;
    _varianceHeatmapFingerprint = fingerprint;

    const token = ++_varianceHeatmapRenderToken;

    const historyByDate = new Map();
    (history || []).forEach(entry => {
        if (entry && entry.date) historyByDate.set(entry.date, entry);
    });

    // Always prefer live counters for today; the ledger can lag while a solve
    // is being coalesced into IndexedDB.
    historyByDate.set(todayKey, {
        date: todayKey,
        physics: solved.physics,
        chemistry: solved.chemistry,
        maths: solved.maths,
        count: liveTotal,
    });

    const liveTarget = AppState.activeTargets.physics + AppState.activeTargets.chemistry + AppState.activeTargets.maths;
    const historicalTarget = baseTargets.physics + baseTargets.chemistry + baseTargets.maths;
    const targetFor = dateKey => dateKey === todayKey ? liveTarget : historicalTarget;
    const varianceFor = (count, target) => target > 0 ? ((count - target) / target) * 100 : 0;
    const formatVariance = value => (value > 0 ? '+' : '') + value.toFixed(1) + '%';

    // Anchor the full current calendar year to Sunday–Saturday weeks, like
    // GitHub's contribution graph. Future dates stay visible as empty cells;
    // only the alignment padding before January 1 and after December 31 hides.
    const windowStart = new Date(today.getFullYear(), 0, 1, 12);
    const windowEnd = new Date(today.getFullYear(), 11, 31, 12);
    const gridStart = new Date(windowStart);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());
    const gridEnd = new Date(windowEnd);
    gridEnd.setDate(gridEnd.getDate() + (6 - gridEnd.getDay()));

    // Collect the week starts once so the month-label row lines up with the
    // exact same columns as the dots below it.
    const weekStarts = [];
    for (let weekStart = new Date(gridStart); weekStart <= gridEnd; weekStart.setDate(weekStart.getDate() + 7)) {
        weekStarts.push(new Date(weekStart));
    }

    // Month labels sit in the week column that contains the 1st of the month.
    const monthsEl = document.getElementById('daily-variance-months');
    let monthsHtml = '';
    if (monthsEl) {
        const monthSlots = new Array(weekStarts.length).fill('');
        const monthLetters = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
        for (let m = 0; m < 12; m++) {
            const first = new Date(today.getFullYear(), m, 1, 12);
            for (let i = 0; i < weekStarts.length; i++) {
                const weekEnd = new Date(weekStarts[i]);
                weekEnd.setDate(weekStarts[i].getDate() + 7);
                if (first >= weekStarts[i] && first < weekEnd) {
                    monthSlots[i] = monthLetters[m];
                    break;
                }
            }
        }
        monthsHtml = monthSlots.map(label =>
            `<span class="daily-variance-month">${label}</span>`).join('');
    }

    const weekHtml = [];
    for (let w = 0; w < weekStarts.length; w++) {
        const weekStart = weekStarts[w];
        const dots = [];

        for (let day = 0; day < 7; day++) {
            const date = new Date(weekStart);
            date.setDate(weekStart.getDate() + day);
            const dateKey = _varianceDateKey(date);
            const isOutsideWindow = date < windowStart || date > windowEnd;
            const isFuture = dateKey > todayKey;
            const entry = historyByDate.get(dateKey);
            const count = isOutsideWindow || isFuture ? 0 : _varianceEntryCount(entry);
            const target = targetFor(dateKey) || 1;
            const variance = varianceFor(count, target);
            const level = isOutsideWindow || isFuture ? 0 : _varianceLevel(count, target);
            const isToday = dateKey === todayKey;
            const label = isOutsideWindow
                ? `${dateKey}: outside calendar year`
                : isFuture
                    ? `${dateKey}: upcoming`
                    : `${dateKey}: ${count} solved · ${formatVariance(variance)} variance`;
            const outsideAttr = isOutsideWindow ? ' data-outside="true"' : '';
            const todayAttr = isToday ? ' data-today="true"' : '';
            dots.push(`<i class="daily-variance-dot" data-date="${dateKey}" data-level="${level}"${todayAttr}${outsideAttr} aria-hidden="true" title="${label}"></i>`);
        }
        weekHtml.push(`<span class="daily-variance-week">${dots.join('')}</span>`);
    }

    // A stale render (superseded by a newer call while awaiting the ledger)
    // must never overwrite the freshest DOM.
    if (token !== _varianceHeatmapRenderToken) return;
    if (monthsEl) monthsEl.innerHTML = monthsHtml;
    grid.innerHTML = weekHtml.join('');

    // Streak chip beside the card title — same ledger the whole app reads
    // (window.__jmaxStreak from updateStreakDisplay), with a local walk over
    // the already-loaded history as boot-order fallback.
    const streakChip = document.getElementById('dv-streak');
    if (streakChip) {
        let days = (window.__jmaxStreak && typeof window.__jmaxStreak.days === 'number')
            ? window.__jmaxStreak.days : null;
        if (days === null) {
            days = 0;
            const cursor = new Date(today);
            if (_varianceEntryCount(historyByDate.get(_varianceDateKey(cursor))) <= 0) {
                cursor.setDate(cursor.getDate() - 1);
            }
            for (let i = 0; i < 3650; i++) {
                const k = _varianceDateKey(cursor);
                if (_varianceEntryCount(historyByDate.get(k)) > 0) {
                    days++;
                    cursor.setDate(cursor.getDate() - 1);
                } else break;
            }
        }
        const chipTxt = days > 0 ? `${days}D STREAK` : '';
        if (streakChip.textContent !== chipTxt) streakChip.textContent = chipTxt;
        streakChip.hidden = days <= 0;
    }
}

// ==================== STREAK VECTOR TRACKER ====================
// Consumers (cns-load strain bonus, deload continuity fallback, forest-bg
// sunlight warmth) used to parse this value out of a `#top-streak` header
// element that no longer exists — silently zeroing all of them. The computed
// streak is now published on window.__jmaxStreak every render; DOM writes stay
// guarded for legacy markup.
export async function updateStreakDisplay() {
    let history = await getDailyHistory();
    if (!Array.isArray(history) || history.length === 0) {
        try { window.__jmaxStreak = { days: 0, label: '0 Days (start something)' }; } catch (_) {}
        const streakEl = document.getElementById('top-streak');
        if (streakEl) streakEl.textContent = "0 Days (start something)";
        const _chip0 = document.getElementById('dv-streak');
        if (_chip0) { _chip0.textContent = ''; _chip0.hidden = true; }
        return;
    }

    let activeDates = new Set();
    history.forEach(h => {
        if (h && h.count > 0 && h.date) {
            activeDates.add(h.date);
        }
    });

    const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    let streak = 0;
    let checkDate = new Date();
    let todayStr = ymd(checkDate);

    if (!activeDates.has(todayStr)) {
        checkDate.setDate(checkDate.getDate() - 1);
    }

    // Walk back as far as the ledger actually reaches — the old hard cap of
    // 30 iterations froze any real streak at "30 Days" forever. The loop now
    // ends at the first gap, or at the oldest active date, whichever first.
    const oldestActive = activeDates.size
        ? [...activeDates].reduce((min, d) => d < min ? d : min)
        : null;
    for (let i = 0; i < 3650; i++) {   // 10-year hard ceiling — pure runaway guard
        let dStr = ymd(checkDate);
        if (activeDates.has(dStr)) {
            streak++;
            if (oldestActive && dStr <= oldestActive) break;   // nothing older exists
            checkDate.setDate(checkDate.getDate() - 1);
        } else {
            break;
        }
    }

    const streakEl = document.getElementById('top-streak');
    // "On pace" framing (v2.1): the chain is about the goal, not the game.
    // Same number, same ledger walk — just what it means to the user.
    const streakLabel = streak > 0
        ? `${streak} on pace`
        : 'start today';
    if (streakEl) {
        streakEl.textContent = streakLabel;
    }
    // Consistency-card chip: the heatmap may have rendered earlier from its
    // boot-order fallback walk, so the canonical pass re-stamps it here.
    const streakChip = document.getElementById('dv-streak');
    if (streakChip) {
        const chipTxt = streak > 0 ? `${streak}D STREAK` : '';
        if (streakChip.textContent !== chipTxt) streakChip.textContent = chipTxt;
        streakChip.hidden = streak <= 0;
    }
    // Live bridge for headless consumers — see note above.
    try { window.__jmaxStreak = { days: streak, label: streakLabel }; } catch (_) {}
}

let _lastOpenedChapterName = null;
let _lastAddedChapterName = null;
let _lastRenamedChapter = null;
let _pendingRenameChapter = null;
let _renameInputWired = false;

// ==================== PRACTICE: SUBJECTS & CHAPTERS ====================
function _syncChaptersSubjectUi(subj) {
    const chView = document.getElementById('practice-chapters-view');
    if (chView) chView.setAttribute('data-subject', subj || 'physics');
    const seg = document.getElementById('cg-subject-seg');
    if (seg) {
        seg.querySelectorAll('[data-cg-subj]').forEach(btn => {
            const on = btn.getAttribute('data-cg-subj') === subj;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', String(on));
        });
    }
}

export function selectSubject(s, opts = {}) {
    const subjView = document.getElementById('practice-subject-view');
    const wasSubjectView = !opts.inPlace && !!(subjView && subjView.classList && subjView.classList.contains('active'));
    if (opts.inPlace && s === AppState.currentSubject) return;
    _lastOpenedChapterName = null;
    AppState.currentSubject = s;
    _syncChaptersSubjectUi(s);
    renderChaptersList();
    showPracticeSubview('practice-chapters-view');
    const chView = document.getElementById('practice-chapters-view');
    if (chView && chView.classList) {
        chView.classList.remove('is-void-bloom');
        if (wasSubjectView) {
            void chView.offsetWidth;
            chView.classList.add('is-void-bloom');
        }
    }
    const titleEl = document.getElementById('chapters-subject-title');
    if (titleEl) titleEl.innerText = 'Chapters';
    try { ChapterGalaxy.onEnterView({ fromVoid: wasSubjectView }); } catch (_) {}
    try {
        if (Heartbeat && typeof Heartbeat.enterChaptersPortal === 'function') {
            Heartbeat.enterChaptersPortal({ instant: !wasSubjectView });
        } else {
            Heartbeat.syncVoidState();
        }
    } catch (_) {}
}

export function goToSubjects() {
    const chView = document.getElementById('practice-chapters-view');
    const wasChapters = !!(chView && chView.classList && chView.classList.contains('active'));
    if (chView && chView.classList) chView.classList.remove('is-void-bloom');
    showPracticeSubview('practice-subject-view');
    try {
        if (Heartbeat && typeof Heartbeat.exitChaptersPortal === 'function') {
            Heartbeat.exitChaptersPortal({ instant: !wasChapters });
        } else {
            Heartbeat.syncVoidState();
        }
    } catch (_) {}
}

export function goToChapters() {
    _syncChaptersSubjectUi(AppState.currentSubject);
    renderChaptersList();
    showPracticeSubview('practice-chapters-view');
    const chView = document.getElementById('practice-chapters-view');
    if (chView && chView.classList) chView.classList.remove('is-void-bloom');
    try { ChapterGalaxy.onEnterView({ returnFromChapter: _lastOpenedChapterName }); } catch (_) {}
    try {
        if (Heartbeat && typeof Heartbeat.enterChaptersPortal === 'function') {
            Heartbeat.enterChaptersPortal({ instant: true });
        } else {
            Heartbeat.syncVoidState();
        }
    } catch (_) {}
}

export function goToChapterDetail() {
    showPracticeSubview('practice-chapter-detail-view');
}

let _multiChapterMode = null;

export function openMultiChapterMode(mode) {
    if (!PRACTICE_MODES.includes(mode) || mode === 'standard') return;
    _multiChapterMode = mode;

    const modal = document.getElementById('multi-chapter-mode-modal');
    if (modal) modal.setAttribute('data-mode', mode);

    const title = document.getElementById('multi-chapter-mode-title');
    if (title) {
        title.textContent = 'Flow';
    }

    const subject = AppState.currentSubject;
    const chapters = AppState.chapters[subject] || [];
    const options = document.getElementById('multi-chapter-options');
    if (!options) return;
    options.innerHTML = '';

    if (!chapters.length) {
        options.innerHTML = '<p class="box-desc">No chapters in this domain yet. Add a chapter first.</p>';
        window.updateMultiChapterSummary();
        openModal('multi-chapter-mode-modal');
        return;
    }

    let firstEligibleChecked = false;
    chapters.forEach((chapter) => {
        const snap = _modeSnapshot(mode, [chapter]);
        const isEligible = snap.count > 0;
        const shouldCheck = isEligible && !firstEligibleChecked;
        if (shouldCheck) firstEligibleChecked = true;

        const label = document.createElement('label');
        label.className = `multi-chapter-option${snap.count === 0 ? ' is-empty' : ''}${shouldCheck ? ' is-selected' : ''}`;
        label.innerHTML = `
            <input type="checkbox" value="${escapeAttribute(chapter)}"${shouldCheck ? ' checked' : ''} onchange="window.updateMultiChapterSummary(this)">
            <span class="mco-name">${escapeHtml(chapter)}</span>
            <span class="mco-count">${snap.count}</span>
        `;
        options.appendChild(label);
    });

    if (!firstEligibleChecked && options.querySelector('input[type="checkbox"]')) {
        const firstInput = options.querySelector('input[type="checkbox"]');
        firstInput.checked = true;
        if (firstInput.parentElement) firstInput.parentElement.classList.add('is-selected');
    }

    window.updateMultiChapterSummary();
    openModal('multi-chapter-mode-modal');
}

window.updateMultiChapterSummary = function(changedInput) {
    if (changedInput && changedInput.parentElement) {
        changedInput.parentElement.classList.toggle('is-selected', !!changedInput.checked);
    }
    const mode = _multiChapterMode || 'flow';
    const checked = Array.from(document.querySelectorAll('#multi-chapter-options input[type="checkbox"]:checked'));
    const chNames = checked.map(inp => inp.value);
    const chCount = chNames.length;
    const snap = _modeSnapshot(mode, chNames);
    const qCount = snap.count;

    const summaryEl = document.getElementById('multi-chapter-summary');
    if (summaryEl) {
        summaryEl.textContent = `${qCount} question${qCount === 1 ? '' : 's'}`;
    }
    const startBtn = document.getElementById('multi-chapter-start');
    if (startBtn) {
        startBtn.disabled = chCount === 0 || qCount === 0;
    }
};

function _launchMultiChapterFlowDirect(chapters, requestedMode = 'flow') {
    if (!Array.isArray(chapters) || !chapters.length) return;
    AppState.currentChapter = chapters.join(' • ');
    AppState.currentChapterSelection = chapters;
    AppState.currentFilter = 'all';
    // The multi-chapter picker is chapter scope only. Intensity comes from the
    // dial; it is never forced here (so a 100 dial still enters Hardcore and a
    // 72 dial still enters Flow). Only a legacy 'hardcore' caller is upgraded.
    const requested = (requestedMode === 'hardcore' && clampFlowValue(AppState.flowSlider) < HARDCORE_THRESHOLD)
        ? 100
        : clampFlowValue(AppState.flowSlider);
    _applyFlowSlider(requested, { syncEntry: true, syncLive: false });
    _ensureLockinSetup(_flowModeForValue(clampFlowValue(AppState.flowSlider)));
}

export function startMultiChapterMode() {
    const options = document.querySelectorAll('#multi-chapter-options input[type="checkbox"]:checked');
    const chapters = Array.from(options).map(input => input.value);
    if (!_multiChapterMode || !chapters.length) return;
    closeModalStr('multi-chapter-mode-modal');
    _launchMultiChapterFlowDirect(chapters, _multiChapterMode);
}

window.onChaptersFlowButtonClick = function () {
    const chView = document.getElementById('practice-chapters-view');
    if (chView && chView.classList.contains('active') && ChapterGalaxy.isGalaxyMode()) {
        ChapterGalaxy.toggleFlowMode();
        return;
    }
    openMultiChapterMode('flow');
};

export function openChapterDetail(ch, opts) {
    _lastOpenedChapterName = ch;
    if (!(opts && opts.fromWarp)) {
        try { ChapterGalaxy.cancelWarp(); } catch (_) {}
    }
    AppState.currentChapterSelection = null;
    AppState.currentChapter = ch;
    AppState.currentFilter = 'all';
    _clearQbSearchState();
    // ── Go directly to question list — the chapter detail view is deprecated.
    // Mode buttons + feed button are injected inline into the question-list header.
    _renderModeButtonsIntoChapterDetail();
    showQuestionList();
    try { if (window.Flashcards && typeof window.Flashcards.onChapterOpen === 'function') window.Flashcards.onChapterOpen(ch, opts || {}); } catch (_) {}
}

export function renderChaptersList() {
    // ── Self-heal: surface orphaned chapters. Any chapter present in the bank
    // but missing from the chapter list (older gem-stamped imports) gets
    // registered here so its questions become reachable again. ──
    const _known = AppState.chapters[AppState.currentSubject] || (AppState.chapters[AppState.currentSubject] = []);
    let _healed = false;
    // Single pass with a lowercase-name Set: the old `.some(_chaptersMatch)`
    // probe rescanned the chapter list per question (bank × chapters).
    const _knownSet = new Set(_known.map(c => String(c || '').trim().toLowerCase()));
    for (const q of AppState.questionBank) {
        if (q.subject === AppState.currentSubject && q.chapter) {
            const _k = String(q.chapter).trim().toLowerCase();
            if (!_knownSet.has(_k)) {
                _knownSet.add(_k);
                _known.push(q.chapter);
                _healed = true;
            }
        }
    }
    if (_healed) saveAllAsync().catch(console.error);
    // One pass counting questions per normalized chapter name — the render
    // loop used to re-filter the whole bank per chapter tile.
    const _statByCh = new Map();
    for (const q of (AppState.questionBank || [])) {
        if (q.subject !== AppState.currentSubject) continue;
        const _k = String(q.chapter || '').trim().toLowerCase();
        const _stat = _statByCh.get(_k) || { count: 0, solved: 0, attempted: 0, correct: 0, dueErrors: 0, flowCount: 0, universe: [] };
        _stat.count++;
        _stat.universe.push(q);
        if (q.status === 'solved') _stat.solved++;
        const _first = _firstAttemptResult(q);
        if (_first) {
            _stat.attempted++;
            if (_first === 'correct') _stat.correct++;
        }
        if ((q.status === 'wrong' || q.status === 'error') && getDueStatus(q).status === 'ready') {
            _stat.dueErrors++;
        }
        if (_isUnexecutedModeQuestion(q) && typeof q.qElo === 'number' && isFinite(q.qElo) && !q.isAnomaly && !q.modeRetired) {
            _stat.flowCount++;
        }
        _statByCh.set(_k, _stat);
    }
    const _subjectChip = document.getElementById('chapters-subject-chip');
    if (_subjectChip) {
        _subjectChip.textContent = `DOMAIN // ${String(AppState.currentSubject || '').toUpperCase()}`;
    }

    // Header counts: live eligible numbers beside Flow / Hardcore.
    let _totalFlowCount = 0;
    try {
        const flowSnap = _modeSnapshot('flow');
        _totalFlowCount = flowSnap.count || 0;
        const hcSnap = _modeSnapshot('hardcore');
        const flowCount = document.getElementById('chapters-flow-count');
        if (flowCount) flowCount.textContent = String(flowSnap.count);
        const hcCount = document.getElementById('chapters-hc-count');
        if (hcCount) hcCount.textContent = String(hcSnap.count);
    } catch (_) {}
    let cont = document.getElementById('chapters-list-container');
    cont.innerHTML = '';
    // ── Ghost review row: pre-label-era uploads with no chapter render
    // nowhere (and are now hidden from dashboard progress too), so they get
    // an explicit review-and-purge row instead of lingering invisibly. ──
    let _ghostCount = 0;
    try {
        const _g = countGhostQuestions(AppState.currentSubject);
        _ghostCount = (_g.stamped || 0) + (_g.blank || 0);
        if (_ghostCount > 0) {
            const grow = document.createElement('div');
            grow.className = 'chapter-item ghost-review-row';
            grow.innerHTML =
                `<span>👻 ${_ghostCount} ghost question${_ghostCount === 1 ? '' : 's'} (no chapter — old test leftovers)` +
                `<span class="ghost-review-sub">tap Delete to purge them forever</span></span>` +
                `<span class="delete-chapter" onclick="event.stopPropagation(); purgeGhostChapterQuestions()">🗑</span>`;
            cont.appendChild(grow);
        }
    } catch (_) {}

    const _galaxyChapters = [];
    const _nowMs = Date.now();
    const _weightMaps = { overrides: AppState.userChapterWeights, ai: AppState.chapterWeights };

    (AppState.chapters[AppState.currentSubject] || []).forEach(ch => {
        let div = document.createElement('div');
        div.className = 'chapter-item';
        // Mock-test chapters wear their label + badge so test uploads are
        // visibly grouped instead of masquerading as syllabus chapters.
        const _isMock = isMockChapterName(ch);
        const _mockBadge = _isMock ? '<span class="mock-chapter-badge" title="Mock test chapter">TEST</span>' : '';
        const _stat = _statByCh.get(String(ch || '').trim().toLowerCase()) || { count: 0, solved: 0, attempted: 0, correct: 0, dueErrors: 0, flowCount: 0, universe: [] };
        const qCount = _stat.count;
        const hitPct = _stat.attempted > 0 ? Math.round((_stat.correct / _stat.attempted) * 100) : 0;
        const doneFrac = qCount > 0 ? _stat.solved / qCount : 0;
        const countPill = `<span class="chapter-stat-pill">${qCount} Q</span>`;
        const renameBtnHtml = _isMock ? '' :
            `<button type="button" class="rename-chapter" aria-label="Rename chapter ${escapeAttribute(ch)}" title="Rename chapter">` +
            `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="M14.5 5.5l4 4"/></svg>` +
            `</button>`;
        div.innerHTML =
            `<span class="chapter-item-title">${_mockBadge}${escapeHtml(ch)} ${countPill}</span>` +
            `<span class="chapter-reticle" aria-hidden="true">${_reticleSvg(hitPct, doneFrac, true)}</span>` +
            `<span class="chapter-item-rate">${hitPct}% HIT</span>` +
            `<span class="chapter-coverage">${_stat.solved}/${qCount} RESOLVED</span>` +
            `<span class="chapter-item-right">${renameBtnHtml}<span class="delete-chapter" role="button" aria-label="Purge chapter ${escapeAttribute(ch)}" title="Purge chapter">&times;</span></span>`;
        const renameEl = div.querySelector('.rename-chapter');
        if (renameEl) {
            renameEl.addEventListener('click', (e) => {
                e.stopPropagation();
                openRenameChapterModal(ch);
            });
        }
        const deleteEl = div.querySelector('.delete-chapter');
        if (deleteEl) {
            deleteEl.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteChapter(ch);
            });
        }
        div.onclick = () => openChapterDetail(ch);
        cont.appendChild(div);

        let health = 50;
        if (_stat.universe.length > 0) {
            const reviewed = _stat.universe.filter(hasReviewRecord);
            if (reviewed.length === 0) {
                health = 10;
            } else {
                try {
                    const mStats = chapterMemoryStats(reviewed, { universe: _stat.universe, nowMs: _nowMs });
                    health = mStats ? Math.max(10, Math.min(100, mStats.health)) : 10;
                } catch (_) {
                    health = 50;
                }
            }
        }
        const _fcStats = (typeof window !== 'undefined' && window.Flashcards && typeof window.Flashcards.computeChapterStats === 'function')
            ? window.Flashcards.computeChapterStats(AppState.currentSubject, ch, _nowMs)
            : { total: 0, due: 0, avgRecall: null };
        _galaxyChapters.push({
            name: ch,
            qCount,
            solved: _stat.solved,
            attempted: _stat.attempted,
            correct: _stat.correct,
            hitPct,
            doneFrac,
            health,
            dueErrors: _stat.dueErrors,
            dueFlashcards: _fcStats.due || 0,
            flashcardCount: _fcStats.total || 0,
            flashcardRecall: _fcStats.avgRecall,
            flowCount: _stat.flowCount,
            isMock: _isMock,
            weightMaps: _weightMaps,
        });
    });

    const justAdded = _lastAddedChapterName;
    _lastAddedChapterName = null;
    const renamedChapter = _lastRenamedChapter;
    _lastRenamedChapter = null;
    try {
        ChapterGalaxy.sync({
            subject: AppState.currentSubject,
            chapters: _galaxyChapters,
            ghostCount: _ghostCount,
            totalFlowCount: _totalFlowCount,
            justAddedChapter: justAdded,
            renamedChapter,
            callbacks: {
                onOpenChapter: (ch) => openChapterDetail(ch, { fromWarp: true }),
                onOpenFlashcards: (ch) => openChapterDetail(ch, { fromWarp: true, openFlashcards: true }),
                onRenameChapter: (ch) => openRenameChapterModal(ch),
                onDeleteChapter: (ch) => deleteChapter(ch),
                onLaunchFlow: (chs) => _launchMultiChapterFlowDirect(chs, 'flow'),
                onOpenMultiModal: () => openMultiChapterMode('flow'),
            },
        });
    } catch (_) {}
}

function _cwNormKey(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function renameChapter(oldName, newName, subject = AppState.currentSubject) {
    const subj = _normalizeSubjectKey(subject || AppState.currentSubject || 'physics');
    const list = (AppState.chapters && AppState.chapters[subj]) || (AppState.chapters[subj] = []);
    const idx = list.findIndex(c => _chaptersMatch(c, oldName));
    if (idx === -1) return { ok: false, error: 'Chapter not found.' };

    const exactOld = list[idx];
    if (isMockChapterName(exactOld)) {
        return { ok: false, error: 'Mock test chapters are managed in Mock Studio.' };
    }

    const next = String(newName == null ? '' : newName).replace(/\s+/g, ' ').trim().slice(0, 64);
    if (!next) return { ok: false, error: 'Enter a chapter name.' };
    if (isMockChapterName(next)) {
        return { ok: false, error: 'Chapter name cannot start with "Mock:".' };
    }
    if (next === exactOld) {
        return { ok: true, from: exactOld, to: next, movedQuestions: 0, unchanged: true };
    }

    const sameNormalized = _chaptersMatch(exactOld, next);
    if (!sameNormalized && list.some(c => _chaptersMatch(c, next))) {
        return { ok: false, error: `A chapter named "${next}" already exists.` };
    }

    // 1. Update chapter list in-place (preserving position, dropping any case-variant twin).
    const nextList = [];
    let placed = false;
    for (let i = 0; i < list.length; i++) {
        if (_chaptersMatch(list[i], exactOld)) {
            if (!placed) {
                nextList.push(next);
                placed = true;
            }
        } else {
            nextList.push(list[i]);
        }
    }
    AppState.chapters[subj] = nextList;

    // 2. Re-tag every question (and flashcard) belonging to this subject + chapter.
    try { if (window.Flashcards && typeof window.Flashcards.renameChapterFlashcards === 'function') window.Flashcards.renameChapterFlashcards(subj, exactOld, next); } catch (_) {}
    let movedQuestions = 0;
    for (const q of (AppState.questionBank || [])) {
        if (q && _normalizeSubjectKey(q.subject) === subj && _chaptersMatch(q.chapter, exactOld)) {
            q.chapter = next;
            movedQuestions++;
        }
    }

    // 3. Migrate chapter ability (θ_c) key.
    const oldLower = String(exactOld).trim().toLowerCase();
    const newLower = next.toLowerCase();
    if (oldLower !== newLower && AppState.chapterTheta && typeof AppState.chapterTheta === 'object') {
        const oldThetaKey = `${subj}::${oldLower}`;
        const newThetaKey = `${subj}::${newLower}`;
        if (Object.prototype.hasOwnProperty.call(AppState.chapterTheta, oldThetaKey)) {
            if (!Object.prototype.hasOwnProperty.call(AppState.chapterTheta, newThetaKey)) {
                AppState.chapterTheta[newThetaKey] = AppState.chapterTheta[oldThetaKey];
            }
            delete AppState.chapterTheta[oldThetaKey];
        }
    }

    // 4. Migrate custom/AI chapter weight keys (only delete old key if no other subject uses it).
    const oldCw = _cwNormKey(exactOld);
    const newCw = _cwNormKey(next);
    if (oldCw && newCw && oldCw !== newCw) {
        const otherUsesCw = Object.entries(AppState.chapters || {}).some(([s, arr]) =>
            _normalizeSubjectKey(s) !== subj && Array.isArray(arr) && arr.some(c => _cwNormKey(c) === oldCw)
        );
        for (const map of [AppState.userChapterWeights, AppState.chapterWeights]) {
            if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, oldCw)) {
                if (!Object.prototype.hasOwnProperty.call(map, newCw)) {
                    map[newCw] = map[oldCw];
                }
                if (!otherUsesCw) delete map[oldCw];
            }
        }
    }

    // 5. Migrate mockFocus loss-mass keys (`chapter::pattern`).
    if (oldLower !== newLower && AppState.mockFocus && typeof AppState.mockFocus === 'object') {
        const otherUsesLower = Object.entries(AppState.chapters || {}).some(([s, arr]) =>
            _normalizeSubjectKey(s) !== subj && Array.isArray(arr) && arr.some(c => String(c || '').trim().toLowerCase() === oldLower)
        );
        const prefix = `${oldLower}::`;
        for (const k of Object.keys(AppState.mockFocus)) {
            if (k.startsWith(prefix)) {
                const targetKey = `${newLower}::${k.slice(prefix.length)}`;
                AppState.mockFocus[targetKey] = (Number(AppState.mockFocus[targetKey]) || 0) + (Number(AppState.mockFocus[k]) || 0);
                if (!otherUsesLower) delete AppState.mockFocus[k];
            }
        }
    }

    // 6. Keep live navigation / selection state consistent.
    if (_normalizeSubjectKey(AppState.currentSubject) === subj) {
        if (_chaptersMatch(AppState.currentChapter, exactOld)) {
            AppState.currentChapter = next;
        }
        if (Array.isArray(AppState.currentChapterSelection)) {
            let selChanged = false;
            AppState.currentChapterSelection = AppState.currentChapterSelection.map(c => {
                if (_chaptersMatch(c, exactOld)) {
                    selChanged = true;
                    return next;
                }
                return c;
            });
            if (selChanged && AppState.currentChapterSelection.length > 1 && AppState.currentChapter !== '🧪 Tests') {
                AppState.currentChapter = AppState.currentChapterSelection.join(' • ');
            }
        }
        if (_lastOpenedChapterName && _chaptersMatch(_lastOpenedChapterName, exactOld)) {
            _lastOpenedChapterName = next;
        }
        _lastRenamedChapter = { from: exactOld, to: next };
    }

    _invalidateMatrixCtx();
    saveAllAsync().catch(console.error);
    try { renderChaptersList(); } catch (_) {}
    const qListView = document.getElementById('practice-question-list-view');
    if (qListView && qListView.classList.contains('active') && _normalizeSubjectKey(AppState.currentSubject) === subj) {
        try { _renderModeButtonsIntoChapterDetail(); } catch (_) {}
        try { showQuestionList(); } catch (_) {}
    }
    try { updateUI(); } catch (_) {}
    try { renderErrorMatrixFromBank(); } catch (_) {}

    return { ok: true, from: exactOld, to: next, movedQuestions };
}

export function openRenameChapterModal(ch) {
    const subj = AppState.currentSubject;
    const target = ch || AppState.currentChapter;
    if (!target) return;
    if (isMockChapterName(target)) {
        (window.__jmaxAppToast || alert)('Mock test chapters are managed in Mock Studio.');
        return;
    }

    const list = (AppState.chapters && AppState.chapters[subj]) || [];
    const exact = list.find(c => _chaptersMatch(c, target)) || target;
    const qCount = (AppState.questionBank || []).filter(q =>
        q && _normalizeSubjectKey(q.subject) === _normalizeSubjectKey(subj) && _chaptersMatch(q.chapter, exact)
    ).length;

    _pendingRenameChapter = { subject: subj, name: exact };

    const input = document.getElementById('rename-chapter-input');
    const meta = document.getElementById('rename-chapter-meta');
    const err = document.getElementById('rename-chapter-error');

    if (meta) {
        meta.textContent = qCount > 0
            ? `Updates "${exact}" and its ${qCount} question${qCount === 1 ? '' : 's'}.`
            : `Renaming "${exact}".`;
    }
    if (err) {
        err.textContent = '';
        err.hidden = true;
    }
    if (input) {
        input.value = exact;
        if (!_renameInputWired) {
            _renameInputWired = true;
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmRenameChapter();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    _pendingRenameChapter = null;
                    closeModalStr('rename-chapter-modal');
                }
            });
            input.addEventListener('input', () => {
                const errEl = document.getElementById('rename-chapter-error');
                if (errEl && !errEl.hidden) {
                    errEl.textContent = '';
                    errEl.hidden = true;
                }
            });
        }
    }

    openModal('rename-chapter-modal');
    if (input) {
        requestAnimationFrame(() => {
            try { input.focus(); input.select(); } catch (_) {}
        });
    }
}

export function confirmRenameChapter() {
    if (!_pendingRenameChapter) {
        closeModalStr('rename-chapter-modal');
        return;
    }
    const input = document.getElementById('rename-chapter-input');
    const err = document.getElementById('rename-chapter-error');
    const res = renameChapter(_pendingRenameChapter.name, input ? input.value : '', _pendingRenameChapter.subject);
    if (!res.ok) {
        if (err) {
            err.textContent = res.error;
            err.hidden = false;
        }
        if (input) {
            try { input.focus(); } catch (_) {}
        }
        return;
    }
    _pendingRenameChapter = null;
    closeModalStr('rename-chapter-modal');
    if (!res.unchanged) {
        const toast = window.__jmaxAppToast;
        if (typeof toast === 'function') {
            toast(`Renamed "${res.from}" → "${res.to}"`);
        }
    }
}

export function deleteChapter(ch) {
    if (confirm(`Purge "${ch}"? This removes every question inside.`)) {
        // Remove EVERY case-variant tile — the question wipe below matches via
        // _chaptersMatch (case-insensitive), so leaving a "modern physics"
        // twin behind produced an empty surviving tile.
        AppState.chapters[AppState.currentSubject] = AppState.chapters[AppState.currentSubject].filter(c => !_chaptersMatch(c, ch));
        // Use splice to avoid reassigning the exported let binding
        for (let i = AppState.questionBank.length - 1; i >= 0; i--) {
            if (AppState.questionBank[i].subject === AppState.currentSubject && _chaptersMatch(AppState.questionBank[i].chapter, ch)) {
                // Reverse this question's solved / study-time credits before
                // it leaves the bank — a chapter delete is a delete.
                _purgeDeletedQuestion(AppState.questionBank[i], AppState.questionBank[i].id);
                // Tombstone so a stale cloud snapshot can't resurrect the chapter's questions.
                recordCloudTombstone(AppState.questionBank[i].id).catch(console.error);
                AppState.questionBank.splice(i, 1);
            }
        }
        // The bank changed under matrix.js's cortex cache — its rev key is
        // module-private, so expiring it is the only way to make the vault
        // sort on post-delete profiles.
        _invalidateMatrixCtx();
        // Keep mock papers consistent: strip section ids that no longer exist
        // in the bank (startMock would drop them with a warning otherwise).
        try {
            const _alive = new Set(AppState.questionBank.map(q => String(q.id)));
            for (const m of (AppState.mocks || [])) {
                for (const s of ['physics', 'chemistry', 'maths']) {
                    const sec = m.sections && m.sections[s];
                    if (!sec) continue;
                    sec.questionIds = (sec.questionIds || []).filter(qid => _alive.has(String(qid)));
                    for (const k of Object.keys(sec.keys || {})) if (!_alive.has(String(k))) delete sec.keys[k];
                }
            }
        } catch (_) {}
        try { if (window.Flashcards && typeof window.Flashcards.deleteChapterFlashcards === 'function') window.Flashcards.deleteChapterFlashcards(AppState.currentSubject, ch); } catch (_) {}
        saveAllAsync().catch(console.error);
        renderChaptersList();
    }
}

export function purgeGhostChapterQuestions() {
    const subj = AppState.currentSubject;
    let g = { stamped: 0, blank: 0 };
    try { g = countGhostQuestions(subj); } catch (_) {}
    const n = (g.stamped || 0) + (g.blank || 0);
    if (!n) return;
    if (!confirm(`Purge ${n} ghost question${n === 1 ? '' : 's'} from ${subj}? No chapter tile can show them — gone forever. No undo.`)) return;
    let out = { stamped: 0, blank: 0 };
    try { out = purgeGhostQuestions(subj) || out; } catch (_) {}
    const removed = (out.stamped || 0) + (out.blank || 0);
    saveAllAsync().catch(console.error);
    try { renderChaptersList(); } catch (_) {}
    try { updateUI(); } catch (_) {}
    (window.__jmaxAppToast || alert)(`🧹 Purged ${removed} ghost question${removed === 1 ? '' : 's'}.`);
}
window.purgeGhostChapterQuestions = purgeGhostChapterQuestions;

export function addChapter() {
    let name = document.getElementById('new-chapter-input').value.trim();
    if (name && !AppState.chapters[AppState.currentSubject].some(c => _chaptersMatch(c, name))) {
        AppState.chapters[AppState.currentSubject].push(name);
        _lastAddedChapterName = name;
        saveAllAsync().catch(console.error);
        renderChaptersList();
    }
    closeModalStr('add-chapter-modal');
    document.getElementById('new-chapter-input').value = '';
}

// ==================== SETTINGS ====================
export function previewImage(event, target) {
    const file = event && event.target && event.target.files && event.target.files[0];
    if (!file) return;
    if (target === 'pfp') {
        _handleIdentityPfpFile(file).catch(console.error);
        return;
    }
    if (target === 'error') {
        const reader = new FileReader();
        reader.onload = function (e) {
            AppState.newErrorPicData = e.target.result;
            const successEl = document.getElementById('err-img-success');
            if (successEl) successEl.style.display = 'block';
        };
        reader.readAsDataURL(file);
    }
}

export async function saveProfile() {
    const nameEl = document.getElementById('set-username');
    const name = nameEl ? nameEl.value : '';
    const dispEl = document.getElementById('display-username');
    if (dispEl) dispEl.textContent = name;
    const pfpEl = document.getElementById('display-pfp');
    if (pfpEl && AppState.profilePicData) pfpEl.src = AppState.profilePicData;
    await saveAllAsync();
    if (typeof window.__jmaxAppToast === 'function') window.__jmaxAppToast('✔ Profile data locked in. Your build has been updated.');
    else alert("Profile data locked in. Your build has been updated.");
}

// ── Legacy quota entry points (kept as safe no-ops for old call sites) ──────
// v2 targets are computed by the Daily Directive (directive.js); the manual
// quota inputs and the 24h lock were removed. window.saveTargets and the
// registerUiCallbacks('lockTargetsOnly') bridge stay for compatibility.

export async function saveTargets() {}

window.saveErrTargets = async function saveErrTargets() {};

/**
 * Lock target inputs — no-op since v2 (contracts are computed each morning,
 * nothing to lock). Retained because storage.js's cloud-restore path calls
 * it via registerUiCallbacks.
 */
export function lockTargetsOnly() { /* v2: nothing to lock */ }

export function renderGeminiKeysUI() {
    const listEl = document.getElementById('gemini-keys-list');
    const summaryEl = document.getElementById('gemini-keys-summary');
    const resetBtn = document.getElementById('gemini-keys-reset-btn');
    if (!listEl && !summaryEl && !resetBtn) return;

    const keys = getApiKeyPool();
    let hOk = 0;
    let dOk = 0;
    let hasAnyFailure = false;

    const rowsHtml = keys.map((key, idx) => {
        const hFail = getFailedInfoForModel(HYDROGEN_MODEL, key);
        const dFail = getFailedInfoForModel(DECISION_MODEL, key);
        if (!hFail) hOk++; else hasAnyFailure = true;
        if (!dFail) dOk++; else hasAnyFailure = true;

        const hLabel = hFail ? `H4 ${hFail.status || hFail.code}` : 'H4 OK';
        const dLabel = dFail ? `D1 ${dFail.status || dFail.code}` : 'D1 OK';
        const hTitle = hFail ? `Hydrogen failed: ${hFail.message || hFail.code}` : 'Hydrogen ready';
        const dTitle = dFail ? `Decision-1 failed: ${dFail.message || dFail.code}` : 'Decision-1 ready';

        return `<div class="gemini-key-row">
            <span class="gemini-key-idx">#${idx + 1}</span>
            <span class="gemini-key-mask" title="${escapeAttribute(maskApiKey(key))}">${escapeHtml(maskApiKey(key))}</span>
            <span class="gemini-key-pills">
                <span class="gemini-model-pill ${hFail ? 'is-failed' : 'is-ok'}" title="${escapeAttribute(hTitle)}">${escapeHtml(hLabel)}</span>
                <span class="gemini-model-pill ${dFail ? 'is-failed' : 'is-ok'}" title="${escapeAttribute(dTitle)}">${escapeHtml(dLabel)}</span>
            </span>
            <button type="button" class="gemini-key-remove" onclick="removeGeminiKeyAt(${idx})" title="Remove key" aria-label="Remove key #${idx + 1}">&times;</button>
        </div>`;
    }).join('');

    if (summaryEl) {
        summaryEl.textContent = keys.length === 0
            ? 'No API keys saved yet.'
            : `${keys.length} key${keys.length === 1 ? '' : 's'} · Hydrogen: ${hOk}/${keys.length} ok · Decision-1: ${dOk}/${keys.length} ok`;
    }
    if (listEl) {
        listEl.innerHTML = rowsHtml;
    }
    if (resetBtn) {
        resetBtn.disabled = !hasAnyFailure;
    }
}

export async function addGeminiKeysFromInput() {
    const inputEl = document.getElementById('gemini-key');
    const resultEl = document.getElementById('key-test-result');
    const raw = inputEl ? inputEl.value : '';
    const parsed = parseApiKeysFromText(raw);
    if (!parsed.length) {
        if (resultEl) resultEl.textContent = '⚠️ Paste at least one valid API key first.';
        return { addedCount: 0, totalCount: getApiKeyPool().length };
    }
    const existing = getApiKeyPool();
    const existingSet = new Set(existing);
    const merged = [...existing];
    let addedCount = 0;
    for (const k of parsed) {
        if (!existingSet.has(k)) {
            existingSet.add(k);
            merged.push(k);
            addedCount++;
        }
    }
    await saveGeminiApiKeys(merged);
    if (inputEl) inputEl.value = '';
    renderGeminiKeysUI();
    if (resultEl) {
        resultEl.textContent = addedCount > 0
            ? `✅ Added ${addedCount} key${addedCount === 1 ? '' : 's'} (${merged.length} total).`
            : `ℹ️ All pasted key(s) already in pool (${merged.length} total).`;
    }
    return { addedCount, totalCount: merged.length };
}

export async function handleGeminiKeysFileUpload(event) {
    const fileInput = event && event.target ? event.target : document.getElementById('gemini-keys-file');
    const file = fileInput && fileInput.files ? fileInput.files[0] : null;
    const resultEl = document.getElementById('key-test-result');
    if (!file) return;
    try {
        const text = await file.text();
        const parsed = parseApiKeysFromText(text);
        if (!parsed.length) {
            if (resultEl) resultEl.textContent = '⚠️ No API keys detected in uploaded file.';
            return;
        }
        const existing = getApiKeyPool();
        const existingSet = new Set(existing);
        const merged = [...existing];
        let addedCount = 0;
        for (const k of parsed) {
            if (!existingSet.has(k)) {
                existingSet.add(k);
                merged.push(k);
                addedCount++;
            }
        }
        await saveGeminiApiKeys(merged);
        renderGeminiKeysUI();
        if (resultEl) {
            resultEl.textContent = addedCount > 0
                ? `✅ Imported ${addedCount} key${addedCount === 1 ? '' : 's'} from ${file.name} (${merged.length} total).`
                : `ℹ️ All ${parsed.length} key(s) from ${file.name} already in pool.`;
        }
    } catch (e) {
        if (resultEl) resultEl.textContent = `❌ File read failed: ${e && e.message ? e.message : e}`;
    } finally {
        if (fileInput) fileInput.value = '';
    }
}

export async function removeGeminiKeyAt(idx) {
    const current = getApiKeyPool();
    if (idx < 0 || idx >= current.length) return;
    const next = current.filter((_, i) => i !== idx);
    await saveGeminiApiKeys(next);
    renderGeminiKeysUI();
}

export function resetGeminiKeyFailures() {
    resetFailedKeys();
    renderGeminiKeysUI();
    const resultEl = document.getElementById('key-test-result');
    if (resultEl) resultEl.textContent = '✅ Reset failed-key status for all models.';
}

export async function testGeminiKey() {
    const inputEl = document.getElementById('gemini-key');
    const resultEl = document.getElementById('key-test-result');
    if (inputEl && inputEl.value.trim()) {
        await addGeminiKeysFromInput();
    }
    const keys = getApiKeyPool();
    if (!keys.length) return alert("No API key found. Add one or upload a key file in Config first.");

    if (resultEl) resultEl.textContent = `Checking ${keys.length} key${keys.length === 1 ? '' : 's'}…`;
    try {
        const checks = await Promise.all(keys.map(async (key, idx) => {
            try {
                const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
                return { idx: idx + 1, ok: r.ok, status: r.status };
            } catch (_) {
                return { idx: idx + 1, ok: false, status: 0 };
            }
        }));
        const okCount = checks.filter(c => c.ok).length;
        const failed = checks.filter(c => !c.ok);
        if (resultEl) {
            if (okCount === keys.length) {
                resultEl.textContent = `✅ ${okCount}/${keys.length} key${keys.length === 1 ? '' : 's'} verified.`;
            } else if (okCount > 0) {
                resultEl.textContent = `⚠️ ${okCount}/${keys.length} valid · failed: ${failed.map(f => `#${f.idx}${f.status ? ` (${f.status})` : ''}`).join(', ')}`;
            } else {
                resultEl.textContent = `❌ All ${keys.length} key(s) rejected or unreachable.`;
            }
        }
    } catch (e) {
        if (resultEl) resultEl.textContent = '⚠️ Network ded. Try again.';
    }
}
// ==================== PRACTICE: UPLOAD & MULTI-CROP SYSTEM ====================
export function initCropSession(base64Images) {
    cropSession.sourceImages = base64Images.map((dataUrl, idx) => ({ id: idx, dataUrl }));
    cropSession.allQuestions = [];
    cropSession.currentQuestionIdx = 0;
    // Safety: entering the traditional multi-crop pipeline must always clear
    // any lingering surgical target so the two flows never contaminate each
    // other. endDraw() branches on this flag.
    cropSession.surgicalTargetIdx = null;
    startNewQuestion();
}

export function startNewQuestion() {
    cropSession.allQuestions.push({ segments: [], stitchedImage: null, questionOnly: null });
    refreshCropUI();
}

export function refreshCropUI() {
    const strip = document.getElementById('source-strip');
    const segBar = document.getElementById('segments-bar');
    const inst = document.getElementById('crop-instruction');
    const redrawBtn = document.getElementById('crop-redraw');
    const confirmBtn = document.getElementById('crop-confirm-question');
    const nextBtn = document.getElementById('crop-next-question');
    const finishBtn = document.getElementById('crop-finish');

    // ── Surgical single-crop mode detection ──────────────────────────────
    // surgicalTargetIdx is set by window.triggerSurgicalDiagramUpload(idx).
    // When active, we swap the instruction copy, hide the entire multi-crop
    // button row, and let endDraw() auto-confirm on pointer release. The
    // canvas wiring itself is reused verbatim — only the post-crop handler
    // and the chrome around the canvas differ.
    const surgicalMode = Number.isInteger(cropSession.surgicalTargetIdx);

    strip.innerHTML = '';
    cropSession.canvasRefs = {};
    cropSession.ctxRefs = {};
    cropSession.imgRefs = {};

    cropSession.sourceImages.forEach(src => {
        const container = document.createElement('div');
        container.className = 'source-image-item';

        const img = document.createElement('img');
        img.src = src.dataUrl;
        img.id = `src-img-${src.id}`;
        container.appendChild(img);

        const canvas = document.createElement('canvas');
        canvas.id = `src-canvas-${src.id}`;
        canvas.className = 'crop-canvas';
        container.appendChild(canvas);

        strip.appendChild(container);

        cropSession.canvasRefs[src.id] = canvas;
        cropSession.imgRefs[src.id] = img;

        img.onload = () => {
            // ── Deterministic canvas sizing ────────────────────────────────
            // Old code read img.clientWidth/clientHeight — those are 0 while
            // the crop modal is display:none (or before first layout), which
            // happens on iPad Safari when the data URL resolves synchronously
            // through `img.complete` → the overlay canvas was created 0×0 and
            // the user could never draw. Size is now computed purely from the
            // natural dimensions + the CSS max-height cap (400px / 46vh), so
            // it is correct no matter when onload fires.
            const size = resolveCanvasDisplaySize(img);
            canvas.width = size.w;
            canvas.height = size.h;
            canvas.style.width = size.w + 'px';
            canvas.style.height = size.h + 'px';
            cropSession.ctxRefs[src.id] = canvas.getContext('2d');
            redrawAllRectangles(src.id);
        };
        if (img.complete) img.onload();
    });

    // Re-size the overlay canvases when the viewport changes (iPad URL-bar
    // collapse / rotate) — the 46vh mobile cap moves with it. Bound once per
    // module lifetime; the handler reads live refs so stale ones are skipped.
    if (!_cropResizeBound) {
        _cropResizeBound = true;
        window.addEventListener('resize', () => {
            Object.keys(cropSession.imgRefs).forEach(srcIdStr => {
                const img = cropSession.imgRefs[srcIdStr];
                const canvas = cropSession.canvasRefs[srcIdStr];
                if (!img || !canvas || !img.naturalWidth) return;
                const size = resolveCanvasDisplaySize(img);
                canvas.width = size.w;
                canvas.height = size.h;
                canvas.style.width = size.w + 'px';
                canvas.style.height = size.h + 'px';
                redrawAllRectangles(parseInt(srcIdStr));
            });
        });
    }

    const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
    segBar.innerHTML = '';
    // In surgical mode the segment preview bar is intentionally left empty —
    // the moment the user finishes drawing, endDraw() short-circuits straight
    // into AppState.extractedItems[idx].diagramImageUrl and tears the modal
    // down, so there is never a persisted segment to preview.
    if (_cq) {
        _cq.segments.forEach((seg, idx) => {
            const wrapper = document.createElement('div');
            wrapper.className = 'segment-preview';
            wrapper.style.borderColor = seg.isDiagram ? '#f97316' : '#3b82f6';
            const thumb = document.createElement('img');
            thumb.src = seg.cropDataUrl;
            wrapper.appendChild(thumb);
            const delBtn = document.createElement('button');
            delBtn.className = 'delete-segment-btn';
            delBtn.textContent = '✕';
            delBtn.onclick = () => { deleteSegment(idx); };
            wrapper.appendChild(delBtn);
            segBar.appendChild(wrapper);
        });
    }

    if (surgicalMode) {
        // Surgical copy: tell the user exactly which question index they are
        // binding a diagram to. Use 1-based indexing for human readability.
        inst.textContent = `Surgical Crop: Draw a single box around the diagram to bind it to Question ${cropSession.surgicalTargetIdx + 1}.`;
        // Hide the entire multi-crop control row — there is no "next question",
        // "lock question", or "finish" step in this flow. The crop modal is
        // closed automatically by endDraw() the moment a box is committed.
        if (redrawBtn) redrawBtn.style.display = 'none';
        if (confirmBtn) confirmBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (finishBtn) finishBtn.style.display = 'none';
    } else {
        inst.textContent = `Q ${cropSession.currentQuestionIdx + 1}: Draw boxes around the question. Click □ inside a box to mark it as a diagram.`;
        redrawBtn.style.display = _cq && _cq.segments.length > 0 ? 'inline-block' : 'none';
        confirmBtn.style.display = 'inline-block';
        confirmBtn.textContent = '✓ Lock Question';
        nextBtn.style.display = 'none';
        finishBtn.style.display = 'none';
    }

    Object.keys(cropSession.canvasRefs).forEach(srcIdStr => {
        const srcId = parseInt(srcIdStr);
        const canvas = cropSession.canvasRefs[srcId];

        canvas.onmousedown = (e) => {
            const pos = getCanvasCoordsFromEvent(srcId, e);
            const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
            const segsOnThisSource = _cq.segments.filter(s => s.sourceId === srcId);
            for (let seg of segsOnThisSource) {
                if (isInsideToggleButton(seg, pos.x, pos.y)) {
                    seg.isDiagram = !seg.isDiagram;
                    redrawAllRectangles(srcId);
                    refreshCropUI();
                    return;
                }
            }
            startDraw(srcId, e);
        };
        canvas.onmousemove = (e) => draw(e);
        canvas.onmouseup = (e) => endDraw(e);
        canvas.onmouseleave = (e) => endDraw(e);

        canvas.ontouchstart = (e) => {
            e.preventDefault();
            const t = e.touches[0];
            const pos = getCanvasCoordsFromEvent(srcId, { clientX: t.clientX, clientY: t.clientY });
            const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
            const segsOnThisSource = _cq.segments.filter(s => s.sourceId === srcId);
            for (let seg of segsOnThisSource) {
                if (isInsideToggleButton(seg, pos.x, pos.y)) {
                    seg.isDiagram = !seg.isDiagram;
                    redrawAllRectangles(srcId);
                    refreshCropUI();
                    return;
                }
            }
            startDraw(srcId, { clientX: t.clientX, clientY: t.clientY });
        };
        canvas.ontouchmove = (e) => { e.preventDefault(); const t = e.touches[0]; draw({ clientX: t.clientX, clientY: t.clientY }); };
        canvas.ontouchend = (e) => { e.preventDefault(); endDraw(e); };
    });
}

function isInsideToggleButton(seg, x, y) {
    const btnSize = cropSession.toggleButtonSize;
    const rect = seg.rect;
    const btnX = rect.x, btnY = rect.y;
    return (x >= btnX && x <= btnX + btnSize && y >= btnY && y <= btnY + btnSize);
}

// Display size the browser will give <img> (CSS: width:auto + max-height cap,
// object-fit:contain), computed WITHOUT touching clientWidth — which is 0
// while the crop modal is hidden and would size the overlay canvas 0×0.
function resolveCanvasDisplaySize(img) {
    const naturalW = img.naturalWidth || 1;
    const naturalH = img.naturalHeight || 1;
    const maxH = resolveImageMaxHeightPx(img);
    const scale = Math.min(1, maxH / naturalH);
    return {
        w: Math.max(1, Math.round(naturalW * scale)),
        h: Math.max(1, Math.round(naturalH * scale)),
    };
}

function resolveImageMaxHeightPx(img) {
    let v = '';
    try { v = window.getComputedStyle(img).maxHeight || ''; } catch (_) { /* noop */ }
    const m = v.trim().match(/^([\d.]+)(px|vh)$/i);
    if (!m) return 400;
    const n = parseFloat(m[1]);
    return m[2].toLowerCase() === 'vh' ? (n * window.innerHeight) / 100 : n;
}

function getCanvasCoordsFromEvent(srcId, e) {
    const canvas = cropSession.canvasRefs[srcId];
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function startDraw(srcId, e) {
    const pos = getCanvasCoordsFromEvent(srcId, e);
    cropSession.activeCrop = true;
    cropSession.drawing = { startX: pos.x, startY: pos.y, endX: pos.x, endY: pos.y, sourceId: srcId };
    redrawAllRectangles(srcId);
}

function draw(e) {
    if (!cropSession.activeCrop) return;
    const srcId = cropSession.drawing.sourceId;
    const pos = getCanvasCoordsFromEvent(srcId, e);
    cropSession.drawing.endX = pos.x;
    cropSession.drawing.endY = pos.y;
    const ctx = cropSession.ctxRefs[srcId];
    if (ctx) {
        redrawAllRectangles(srcId);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 2;
        ctx.setLineDash([6]);
        const x = Math.min(cropSession.drawing.startX, cropSession.drawing.endX);
        const y = Math.min(cropSession.drawing.startY, cropSession.drawing.endY);
        const w = Math.abs(cropSession.drawing.endX - cropSession.drawing.startX);
        const h = Math.abs(cropSession.drawing.endY - cropSession.drawing.startY);
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = 'rgba(59,130,246,0.15)';
        ctx.fillRect(x, y, w, h);
    }
}

function endDraw(e) {
    if (!cropSession.activeCrop) return;
    cropSession.activeCrop = false;
    const { startX, startY, endX, endY, sourceId } = cropSession.drawing;
    const x = Math.min(startX, endX);
    const y = Math.min(startY, endY);
    const w = Math.abs(endX - startX);
    const h = Math.abs(endY - startY);
    if (w < 5 || h < 5) {
        redrawAllRectangles(sourceId);
        return;
    }
    const img = cropSession.imgRefs[sourceId];
    const canvas = cropSession.canvasRefs[sourceId];
    // Scale factors between the overlay canvas (deterministic display size)
    // and the full-resolution source — avoids img.clientWidth, which is 0
    // when layout hasn't run yet and would produce a garbage crop region.
    if (!canvas || !canvas.width || !canvas.height || !img || !img.naturalWidth) {
        redrawAllRectangles(sourceId);
        return;
    }
    const scaleX = img.naturalWidth / canvas.width;
    const scaleY = img.naturalHeight / canvas.height;
    const bbox = {
        x: (x * scaleX) / img.naturalWidth,
        y: (y * scaleY) / img.naturalHeight,
        w: (w * scaleX) / img.naturalWidth,
        h: (h * scaleY) / img.naturalHeight
    };
    cropImageFromBBox(cropSession.sourceImages[sourceId].dataUrl, bbox).then(croppedDataUrl => {
        // ── Surgical single-crop bypass ─────────────────────────────────
        // When surgicalTargetIdx is set, skip the sequential segments.push
        // loop entirely. The cropped data URL is assigned directly to the
        // targeted text-track item, the canvas references are torn down, the
        // surgical flag is cleared, the modal is closed, and the preview is
        // re-rendered so the new diagram thumbnail appears instantly.
        if (Number.isInteger(cropSession.surgicalTargetIdx)) {
            const targetIdx = cropSession.surgicalTargetIdx;
            // Bounds guard: if the extractedItems buffer changed while the
            // file picker was open, never let a stale index write out of
            // bounds or hijack a different question.
            if (Array.isArray(AppState.extractedItems)
                && targetIdx >= 0 && targetIdx < AppState.extractedItems.length) {
                const targetItem = AppState.extractedItems[targetIdx];
                targetItem.diagramImageUrl = croppedDataUrl;
                targetItem._diagramSourceDataUrl = cropSession.sourceImages[sourceId]?.dataUrl || null;
                targetItem._diagramCropBbox = { ...bbox };
            }
            // Cleanup sequence: detach canvas listeners, clear refs, reset
            // surgical flag, close modal, refresh preview.
            Object.values(cropSession.canvasRefs || {}).forEach(c => {
                c.onmousedown = null;
                c.onmousemove = null;
                c.onmouseup = null;
                c.onmouseleave = null;
                c.ontouchstart = null;
                c.ontouchmove = null;
                c.ontouchend = null;
                c.ontouchcancel = null;
            });
            cropSession.canvasRefs = {};
            cropSession.ctxRefs = {};
            cropSession.imgRefs = {};
            cropSession.sourceImages = [];
            cropSession.allQuestions = [];
            cropSession.currentQuestionIdx = 0;
            cropSession.activeCrop = false;
            cropSession.drawing = { startX: 0, startY: 0, endX: 0, endY: 0, sourceId: null };
            cropSession.surgicalTargetIdx = null;
            // Force-hide the crop modal SYNCHRONOUSLY (not closeModalStr's
            // 300ms deferred fade-out) so it can't linger on top of the
            // preview modal we're about to reopen. Without this, both overlays
            // are display:flex for 300ms and the crop modal can capture
            // pointer events meant for the preview grid.
            forceHideModal('crop-modal');
            showPreviewModal();
            return;
        }
        // ── Traditional multi-crop pipeline (untouched) ──────────────────
        if (!croppedDataUrl) { alert('Crop failed to decode — try a smaller selection.'); redrawAllRectangles(sourceId); return; }
        const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
        _cq.segments.push({
            sourceId,
            rect: { x, y, w, h },
            cropDataUrl: croppedDataUrl,
            isDiagram: false
        });
        redrawAllRectangles(sourceId);
        refreshCropUI();
    });
}

function redrawAllRectangles(srcId) {
    const ctx = cropSession.ctxRefs[srcId];
    if (!ctx) return;
    const canvas = cropSession.canvasRefs[srcId];
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
    _cq.segments.filter(seg => seg.sourceId === srcId).forEach(seg => {
        const color = seg.isDiagram ? '#f97316' : '#3b82f6';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.strokeRect(seg.rect.x, seg.rect.y, seg.rect.w, seg.rect.h);
        ctx.fillStyle = seg.isDiagram ? 'rgba(249,115,22,0.15)' : 'rgba(59,130,246,0.15)';
        ctx.fillRect(seg.rect.x, seg.rect.y, seg.rect.w, seg.rect.h);

        const btnSize = cropSession.toggleButtonSize;
        const btnX = seg.rect.x, btnY = seg.rect.y;
        ctx.fillStyle = 'rgba(15, 15, 25, 0.85)';
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(btnX, btnY, btnSize, btnSize, 6);
        } else {
            // Older iPad Safari / WebView lack roundRect — plain rect keeps
            // the draw loop alive instead of throwing mid-drag.
            ctx.rect(btnX, btnY, btnSize, btnSize);
        }
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(seg.isDiagram ? 'D' : 'Q', btnX + btnSize / 2, btnY + btnSize / 2);
    });
}

export function deleteSegment(index) {
    const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
    _cq.segments.splice(index, 1);
    Object.keys(cropSession.canvasRefs).forEach(srcIdStr => {
        redrawAllRectangles(parseInt(srcIdStr));
    });
    refreshCropUI();
}

export function clearLastSegment() {
    const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
    if (_cq.segments.length > 0) {
        _cq.segments.pop();
        Object.keys(cropSession.canvasRefs).forEach(srcIdStr => redrawAllRectangles(parseInt(srcIdStr)));
        refreshCropUI();
    }
}

export function stitchSegmentsVertically(segments) {
    return new Promise(async (resolve) => {
        if (segments.length === 0) return resolve(null);
        // onerror resolves null so one corrupt segment can never leave the
        // stitch promise permanently pending (spinner hang). Loaded segments
        // are stitched; a total failure resolves null like an empty batch.
        const loaded = await Promise.all(segments.map(seg => new Promise(res => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = () => res(null);
            img.src = seg.cropDataUrl;
        })));
        const imgs = loaded.filter(Boolean);
        if (imgs.length === 0) return resolve(null);
        const maxWidth = Math.max(...imgs.map(img => img.width));
        const totalHeight = imgs.reduce((sum, img) => sum + img.height, 0);
        const canvas = document.createElement('canvas');
        canvas.width = maxWidth;
        canvas.height = totalHeight;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, maxWidth, totalHeight);
        let yOffset = 0;
        imgs.forEach(img => {
            const xOffset = (maxWidth - img.width) / 2;
            ctx.drawImage(img, xOffset, yOffset);
            yOffset += img.height;
        });
        resolve(canvas.toDataURL('image/png'));
    });
}

export function combineImagesSideBySide(leftImg, rightImg) {
    return new Promise((resolve) => {
        if (!leftImg && !rightImg) return resolve(null);
        const left = new Image();
        const right = new Image();
        let leftLoaded = false, rightLoaded = false;
        let leftBad = false, rightBad = false;
        const tryCombine = () => {
            if ((leftImg && !leftLoaded) || (rightImg && !rightLoaded)) return;
            // Both failed to decode — settle instead of hanging forever.
            if (leftBad && rightBad) return resolve(null);
            const leftW = leftLoaded && !leftBad ? left.width : 0;
            const leftH = leftLoaded && !leftBad ? left.height : 0;
            const rightW = rightLoaded && !rightBad ? right.width : 0;
            const rightH = rightLoaded && !rightBad ? right.height : 0;
            const totalWidth = leftW + rightW;
            const maxHeight = Math.max(leftH, rightH);
            const canvas = document.createElement('canvas');
            canvas.width = totalWidth;
            canvas.height = maxHeight;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, totalWidth, maxHeight);
            if (leftLoaded && !leftBad) ctx.drawImage(left, 0, 0);
            if (rightLoaded && !rightBad) {
                const yOffset = (maxHeight - rightH) / 2;
                ctx.drawImage(right, leftW, yOffset);
            }
            resolve(canvas.toDataURL('image/png'));
        };
        if (leftImg) { left.onload = () => { leftLoaded = true; tryCombine(); }; left.onerror = () => { leftLoaded = true; leftBad = true; tryCombine(); }; left.src = leftImg; }
        else { leftLoaded = true; }
        if (rightImg) { right.onload = () => { rightLoaded = true; tryCombine(); }; right.onerror = () => { rightLoaded = true; rightBad = true; tryCombine(); }; right.src = rightImg; }
        else { rightLoaded = true; }
        if (leftLoaded && rightLoaded) tryCombine();
    });
}

export async function confirmMultiCropQuestion() {
    const _cq = cropSession.allQuestions[cropSession.currentQuestionIdx];
    if (_cq.segments.length === 0) { alert('Nothing selected. Draw at least one box around the question.'); return; }
    const questionSegs = _cq.segments.filter(s => !s.isDiagram);
    const diagramSegs = _cq.segments.filter(s => s.isDiagram);
    if (questionSegs.length === 0) { alert('At least one box needs to be a question part (Q). Mark it.'); return; }

    const questionStitched = await stitchSegmentsVertically(questionSegs);
    const diagramStitched = diagramSegs.length > 0 ? await stitchSegmentsVertically(diagramSegs) : null;

    const combinedImage = await combineImagesSideBySide(questionStitched, diagramStitched);
    _cq.stitchedImage = combinedImage;
    _cq.questionOnly = questionStitched;

    document.getElementById('crop-confirm-question').style.display = 'none';
    document.getElementById('crop-next-question').style.display = 'inline-block';
    document.getElementById('crop-finish').style.display = 'inline-block';
    document.getElementById('crop-redraw').style.display = 'none';
    document.getElementById('crop-instruction').textContent = 'Question locked. Add the next one or wrap up.';
}

export function nextQuestionInSession() {
    cropSession.currentQuestionIdx++;
    startNewQuestion();
}

export function finishAllQuestions() {
    const items = [];
    let _skippedLocked = 0;
    cropSession.allQuestions.forEach(q => {
        if (q.stitchedImage) {
            items.push({
                imageDataUrl: q.stitchedImage,
                questionOnlyDataUrl: q.questionOnly,
                diagramImageUrl: null,
                extractedText: "",
                options: [],
                correctAnswer: "",
                type: "text",
                timeTaken: 0,
                solution: "",
                hint: "",
                // ── Cognitive MMR: seed the dynamic Implied Difficulty Rating
                // (qElo). Defaults to the running chapter average Elo, or 1200
                // if the chapter is clean. Re-affirmed at saveAllQuestions(). ──
                qElo: _computeDefaultQEloForCurrentChapter(),
                isAnomaly: false,
            });
        } else {
            _skippedLocked++;   // stitch failed (null) — counted, not silently vanished
        }
    });
    if (_skippedLocked > 0) {
        alert(`${_skippedLocked} locked question${_skippedLocked > 1 ? 's' : ''} could not be stitched (image processing failed) and will not be imported.`);
    }
    AppState.extractedItems = items;
    closeCropModal();
    showPreviewModal();
    cropSession = { sourceImages: [], currentQuestionIdx: 0, allQuestions: [], activeCrop: false, drawing: {}, canvasRefs: {}, ctxRefs: {}, imgRefs: {}, surgicalTargetIdx: null };
}

export function cancelCropSession() {
    if (confirm('Delete all crops? No going back.')) {
        closeCropModal();
        cropSession = { sourceImages: [], currentQuestionIdx: 0, allQuestions: [], activeCrop: false, drawing: {}, canvasRefs: {}, ctxRefs: {}, imgRefs: {}, surgicalTargetIdx: null };
        AppState.extractedItems = [];
    }
}

export async function startManualCrop() {
    let files = document.getElementById('upload-images').files;
    if (!files.length) { alert("Select at least one image c'mon"); return; }
    const keyInputEl = document.getElementById('gemini-key');
    if (keyInputEl && keyInputEl.value.trim()) {
        await addGeminiKeysFromInput();
    }
    if (!AppState.geminiApiKeys.length && !AppState.geminiApiKey) {
        alert("Drop your Gemini API key in Config first");
        return;
    }
    document.getElementById('upload-progress').style.width = '0%';
    document.getElementById('upload-status-text').innerText = 'Loading the payload...';
    Promise.all(Array.from(files).map(readFileAsBase64)).then(base64Array => {
        // Show the crop modal FIRST so the source strip renders into a visible
        // layout before refreshCropUI builds the canvases (defense-in-depth
        // on top of the deterministic natural-size canvas math).
        const cropModal = document.getElementById('crop-modal');
        if (cropModal) {
            cropModal.style.display = 'flex';
            cropModal.classList.add('active');
        }
        initCropSession(base64Array);
        document.getElementById('upload-status-text').innerText = '';
        closeModalStr('upload-modal');
    });
}

export function closeCropModal() {
    const modal = document.getElementById('crop-modal');
    if (modal) {
        modal.classList.remove('active');
        setTimeout(() => { if (!modal.classList.contains('active')) modal.style.display = 'none'; }, 300);
    }
    Object.values(cropSession.canvasRefs || {}).forEach(canvas => {
        if (!canvas) return;
        canvas.onmousedown = null;
        canvas.onmousemove = null;
        canvas.onmouseup = null;
        canvas.onmouseleave = null;
        canvas.ontouchstart = null;
        canvas.ontouchmove = null;
        canvas.ontouchend = null;
        canvas.ontouchcancel = null;
    });
    // ── Bug 1 fix: restore the preview grid after a surgical crop session ──
    // When closeCropModal() is invoked while surgicalTargetIdx is active
    // (user committed a crop via endDraw, or cancelled via the modal backdrop),
    // we need to bring #preview-modal back to the foreground so the user can
    // continue binding diagrams to other questions. finishAllQuestions() and
    // cancelCropSession() handle the multi-crop teardown themselves, so we
    // snapshot the surgical flag BEFORE those callers clear cropSession and
    // only re-open the preview when surgical mode was the active context.
    //
    // Note: endDraw()'s surgical bypass already calls showPreviewModal()
    // directly, so by the time closeCropModal() runs from that path the
    // preview is already restored — calling openModal('preview-modal') again
    // here is a safe idempotent no-op (it just re-asserts display:flex +
    // active class). For the cancel / backdrop-click path this is the ONLY
    // restore point, which is why it must live here.
    if (Number.isInteger(cropSession.surgicalTargetIdx)) {
        // Clear the flag BEFORE opening the preview so any downstream
        // refreshCropUI() call re-enters multi-crop mode cleanly.
        cropSession.surgicalTargetIdx = null;
        // Restore the preview grid. showPreviewModal() both re-renders the
        // card content AND calls openModal('preview-modal'), which is what we
        // want — a stale preview would be worse than none. Guard with a
        // try/catch in case the preview modal was never mounted (e.g. during
        // initial bootstrap).
        try {
            if (typeof showPreviewModal === 'function') {
                showPreviewModal();
            } else if (typeof openModal === 'function') {
                openModal('preview-modal');
    try {
        container.removeAttribute('data-math-rendered');
        processElementMath(container);
    } catch (_) {}
            }
        } catch (_e) { /* preview modal unmounted — ignore */ }
    }
}

// Wire upload-images change listener
document.getElementById('upload-images').addEventListener('change', function () {
    const count = this.files.length;
    document.getElementById('file-selected-text').innerText = count > 0 ?
        `${count} file${count > 1 ? 's' : ''} selected` : '';
});

// ==================== PRACTICE: OCR & ANSWER KEY ====================
/**
 * extractTextForAll() — Grid Sheet Matrix Edition
 *
 * Instead of issuing one API request per question (which throttles and
 * adds massive network overhead), this build:
 *   1. collects every un-processed question from AppState.extractedItems,
 *   2. groups them into vertical columns of up to 5 questions,
 *   3. stitches each column vertically (reusing stitchSegmentsVertically),
 *   4. merges all columns side-by-side into ONE master grid canvas,
 *   5. dispatches exactly ONE callGeminiWithFallback request,
 *   6. parses the flat JSON array and hydrates the pending items in order.
 *
 * The downstream preview modal pipeline (showPreviewModal) is left fully
 * intact and is invoked exactly once at the end, exactly as before.
 */
export async function extractTextForAll() {
    // ── 0. Guards ────────────────────────────────────────────────────────
    if (!AppState.extractedItems.length) return alert("No questions captured yet.");
    const apiKey = AppState.geminiApiKey;
    if (!apiKey) return alert("Set API key first. Config → API Key.");

    // ── 1. Extract & group the unprocessed items ────────────────────────
    const pendingItems = AppState.extractedItems.filter(q => !q.extractedText);
    if (!pendingItems.length) {
        return alert("Everything's already been extracted. Nothing left to cook.");
    }

    // Group into sub-arrays (columns) of max 5 questions each.
    const COLUMN_SIZE = 5;
    const columns = [];
    for (let i = 0; i < pendingItems.length; i += COLUMN_SIZE) {
        columns.push(pendingItems.slice(i, i + COLUMN_SIZE));
    }

    showLoading(`Stitching the grid matrix together (${pendingItems.length} questions, ${columns.length} column${columns.length > 1 ? 's' : ''})… Let him cook...`);

    try {
        // ── 2. Stitch each column vertically (concurrent via Promise.all) ───
        // Map each pending question into the { cropDataUrl } shape expected by
        // stitchSegmentsVertically, then run every column concurrently.
        const columnImageDataUrls = await Promise.all(
            columns.map(col => stitchSegmentsVertically(
                col.map(q => ({ cropDataUrl: q.questionOnlyDataUrl || q.imageDataUrl }))
            ))
        );

        // ── 3. Stitch the columns horizontally into a master grid sheet ─────
        // Inline canvas operation: load each column image, sum widths, take the
        // max height, fill white, draw each column at its X-offset.
        const masterGridImage = await (async () => {
            const loaded = await Promise.all(
                columnImageDataUrls
                    .filter(Boolean)              // stitchSegmentsVertically returns null on empty input
                    .map(dataUrl => new Promise((resolve, reject) => {
                        const img = new Image();
                        img.onload = () => resolve(img);
                        img.onerror = () => reject(new Error('Failed to load a stitched column image during master grid assembly.'));
                        img.src = dataUrl;
                    }))
            );
            if (!loaded.length) throw new Error('No column images were produced — cannot assemble master grid sheet.');

            const totalWidth = loaded.reduce((sum, img) => sum + img.width, 0);
            const maxHeight = Math.max(...loaded.map(img => img.height));

            const canvas = document.createElement('canvas');
            canvas.width = totalWidth;
            canvas.height = maxHeight;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, totalWidth, maxHeight);

            let xOffset = 0;
            loaded.forEach(img => {
                // Vertically anchor each column to the top so reading order
                // (top→bottom within column) is visually unambiguous.
                ctx.drawImage(img, xOffset, 0);
                xOffset += img.width;
            });

            return canvas.toDataURL('image/png');
        })();

        // ── 4. Dispatch the master batch prompt (exactly ONE request) ───────
        showLoading(`Beaming the macro grid to the mothership (${pendingItems.length} questions)… Parsing variables...`);
        const prompt = `You are a precision academic OCR transcriber specializing in Indian competitive engineering examinations (IIT JEE Advanced). You are looking at a single high-definition grid sheet containing exactly ${pendingItems.length} physics, chemistry, or mathematics questions separated by grid lines. Parse the grid cell-by-cell (column-by-column, top-to-bottom).

CRITICAL COMMAND FOR STRICT KATEX TOKENIZATION:
You are strictly forbidden from outputting mathematical symbols, variables, numbers, constants, operators, units, or chemical expressions as raw plain text. If a character can be rendered in KaTeX, it MUST be wrapped in delimiters.

Follow these exact strict formatting rules for your JSON strings:

1. SINGLE VARIABLES & COEFFICIENTS (Math Italic):
   - WRONG: "Find the value of x where y = 2"
   - CORRECT: "Find the value of $x$ where $y = 2$"

2. NUMBERS WITH ACADEMIC UNITS (Thin space before upright text units):
   - WRONG: "velocity is 3 x 10^8 m/s" or "mass is 5 kg"
   - CORRECT: "velocity is $3 \\\\times 10^8 ~ \\\\text{m/s}$" or "mass is $5 ~ \\\\text{kg}$"

3. CHEMICAL EQUATIONS & THERMODYNAMICS (Uniform upright Roman font via \\\\mathrm):
   - WRONG: "H2O at delta H = -ve" or "Fe2O3 + 2Al"
   - CORRECT: "$\\\\mathrm{H_2O}$ at $\\\\Delta H = -\\\\text{ve}$" or "$\\\\mathrm{Fe_2O_3} + 2\\\\mathrm{Al}$"

4. INLINE OPERATORS & GREEK SYMBOLS:
   - WRONG: "angle theta is greater than or equal to 0"
   - CORRECT: "angle $\\\\theta \\\\ge 0$"

5. FRACTIONS, POWERS, & ROOTS:
   - WRONG: "x^(1/2) or 3/4"
   - CORRECT: "$x^{1/2}$ or $\\\\frac{3}{4}$"

JSON ESCAPING RULES:
- Use single dollar signs ($...$) for all inline characters, expressions, numbers, and units.
- Use double dollar signs ($$...$$) ONLY for centered standalone equations.
- CRITICAL: Because you are returning a raw JSON string, EVERY backslash must be explicitly double-escaped in your output text (e.g., type \\\\times, \\\\text, \\\\mathrm, \\\\frac) so that JSON.parse() can resolve the string successfully without hitting unexpected escape sequence tokens.
- NEVER emit raw unicode math glyphs. Always: ≠ → \\\\neq, ≤ → \\\\le, ≥ → \\\\ge, ± → \\\\pm, × → \\\\times, ∞ → \\\\infty, ≡ → \\\\equiv, → → \\\\to. A glyph like ≢ must never appear as a literal character in any field.


OUTPUT FORMAT:
Return a flat single JSON array containing exactly ${pendingItems.length} objects matching this exact sequence: [ { "extractedText": "...", "options": ["A) ...", "B) ..."] }, ... ]. If there are no options inside a cell, leave that specific "options" array completely empty.`;

        const res = await callGeminiWithFallback(apiKey, prompt, masterGridImage, 'image/png', null, true);

        // ── 5. Parse & map the matrix payload ───────────────────────────────
        const parsed = cleanAndParseJson(res.text);
        if (!Array.isArray(parsed)) {
            throw new Error('Master OCR response was not a JSON array — aborting to avoid misaligned state.');
        }
        if (parsed.length !== pendingItems.length) {
            throw new Error(
                `Matrix payload size mismatch: expected ${pendingItems.length} items, received ${parsed.length}. ` +
                `No partial data has been written to state.`
            );
        }

        // Hydrate the flat pending-items list in perfect sequential order.
        // This runs only AFTER all validations pass, so no partial / misaligned
        // data can ever be written to state memory.
        parsed.forEach((obj, i) => {
            const q = pendingItems[i];
            const options = Array.isArray(obj.options) ? obj.options : [];
            q.extractedText = repairLatex(typeof obj.extractedText === 'string' ? obj.extractedText : '');
            // Gemini sometimes returns option OBJECTS ({text: ...}) — the old
            // no-op ternary let them through and they rendered as
            // "[object Object]". Coerce to the text payload.
            q.options = options.map(o => repairLatex(typeof o === 'string' ? o : String((o && (o.text ?? o.label ?? o.value)) ?? '')));
            q.type = options.length > 0 ? 'mcq' : 'text';
            // Belt-and-suspenders: flag (never block) rows whose math still
            // fails to render after the deterministic repair.
            if (!mathOk(q.extractedText)) { q.latexRepairFailed = true; console.warn('[latex-repair] segment failed post-repair in extractTextForAll:', i); }
        });
    } catch (err) {
        // ── 6. Error handling boundary ──────────────────────────────────────
        // Covers column stitching, canvas grid assembly, network transaction,
        // and JSON parsing / size-mismatch. No partial data is ever written
        // because hydration only happens after every validation passes above.
        console.error('extractTextForAll() Grid Sheet Matrix failure:', err);
        hideLoading();
        alert(`OCR crashed and burned: ${err && err.message ? err.message : err}. No partial data was applied.`);
        return;
    }

    // ── Downstream preview pipeline (preserved exactly) ─────────────────
    hideLoading();
    showPreviewModal();
    // Stage-completion notice as toast [AUDIT P2]: a blocking alert here made
    // the ingestion wizard feel like a dialog gauntlet; the preview modal that
    // just opened IS the confirmation.
    if (typeof window.__jmaxAppToast === 'function') window.__jmaxAppToast('✅ Text extracted and stored — review the preview below.');
}

export async function processAnswerKey() {
    let file = document.getElementById('answer-key-image').files[0];
    if (!file) return alert("No answer key selected. Upload one.");
    const apiKey = AppState.geminiApiKey;
    if (!apiKey) return alert("Set API key first. Config → API Key.");
    if (AppState.extractedItems.length === 0) return alert("No questions in the buffer. Crop some first.");
    if (AppState.extractedItems.some(item => !item.extractedText)) {
        return alert("Error: Run 'Extract Text' first. The AI needs context before it can map answers.");
    }
    showLoading("Decoding visual answer assets... Verifying criteria inputs...");
    const base64 = await readFileAsBase64(file);
    const questionReferences = AppState.extractedItems.map((q, idx) =>
        `Target ID: ${idx}\nContent: ${q.extractedText}`).join('\n\n');
    const prompt = `You are an advanced academic matching algorithm. Below is an inventory of target items tracked in memory. Attached is an image containing an answer key sheet or structural solutions block. Your constraint is to read the mathematical context of each item and map its corresponding correct answer and step-by-step solution from the image to the correct Target ID.\n\nTarget Context Metrics:\n${questionReferences}\n\nCRITICAL JSON CONFORMITY ESCAPING RULE: Because step-by-step solutions contain heavy LaTeX mathematical notation, every single backslash character '\\' inside the solution text string MUST be double-escaped as '\\\\' in your raw JSON output payload (e.g., write '\\\\frac{x}{y}' or '\\\\sigma' instead of '\\frac{x}{y}' or '\\sigma'). If you do not double-escape backslashes, the JSON parser breaks.\n\nReturn ONLY a JSON array matching target IDs: [ { "id": 0, "answer": "...", "solution": "..." }, ... ]

IMPORTANT – MULTI‑ANSWER QUESTIONS:
- If a question has **more than one correct option** (e.g., "A and C"), output the answer as a **sorted array of letter strings**, like: "answer": ["A","C"].
- If only one answer is correct, output a simple string: "answer": "B".
- Do NOT output "A, C" or "A and C" as a string – always use the array format for multiple answers.`;
    try {
        const res = await callGeminiWithFallback(apiKey, prompt, base64, file.type, () => { }, true);
        const arr = cleanAndParseJson(res.text);
        arr.forEach(item => {
            let idx = parseInt(item.id);
            if (!isNaN(idx) && idx >= 0 && idx < AppState.extractedItems.length) {
                let rawAnswer = item.answer;
                let ans;
                if (Array.isArray(rawAnswer)) {
                    ans = [...new Set(rawAnswer.map(a => a.toUpperCase().trim()))].sort();
                } else {
                    ans = (rawAnswer || "").toString().trim();
                }

                AppState.extractedItems[idx].correctAnswer = Array.isArray(ans) ? ans.map(a => repairLatex(a)) : repairLatex(ans);
                AppState.extractedItems[idx].solution = repairLatex(typeof item.solution === 'string' ? item.solution : "");
                if (!mathOk(AppState.extractedItems[idx].solution)) {
                    AppState.extractedItems[idx].latexRepairFailed = true;
                    console.warn('[latex-repair] answer-key solution failed post-repair:', idx);
                }

                if (Array.isArray(ans)) {
                    AppState.extractedItems[idx].type = 'mcq';
                } else if (/^[A-D]$/i.test(ans) && AppState.extractedItems[idx].options.length > 0) {
                    AppState.extractedItems[idx].type = 'mcq';
                } else if (/^-?\d+(\.\d+)?$/.test(ans)) {
                    AppState.extractedItems[idx].type = 'numeric';
                } else {
                    AppState.extractedItems[idx].type = 'text';
                }
            }
        });
        hideLoading();
        if (typeof window.__jmaxAppToast === 'function') window.__jmaxAppToast('✅ Answer mapping complete via image. All locked in.');
        showPreviewModal();
    } catch (e) {
        hideLoading();
        alert("Mapping crashed: " + e.message);
    }
}

export async function processAnswerKeyFromText() {
    const text = document.getElementById('answer-key-text').value.trim();
    if (!text) return alert("Paste the answer key first. It's empty.");
    const apiKey = AppState.geminiApiKey;
    if (!apiKey) return alert("Drop your API key in Config.");
    if (AppState.extractedItems.length === 0) return alert("Nothing in the buffer. Crop some questions first.");
    if (AppState.extractedItems.some(item => !item.extractedText)) {
        return alert("Error: Run 'Extract Text' first. The AI needs context before it can map answers.");
    }
    showLoading("Decoding visual answer assets... Verifying criteria inputs...");
    const questionReferences = AppState.extractedItems.map((q, idx) =>
        `Target ID: ${idx}\nContent: ${q.extractedText}`).join('\n\n');
    const prompt = `You are a semantic analysis matrix. You are provided a list of target context queries, and a messy plain-text data feed containing structural answers and step-by-step documentation. Your operational profile is to align the mathematical criteria and link each answer/solution payload directly back to the target index using its "id".\n\nTarget Context Metrics:\n${questionReferences}\n\nRaw Solution Feed Block:\n${text}\n\nCRITICAL JSON CONFORMITY ESCAPING RULE: Because step-by-step solutions contain heavy LaTeX mathematical notation, every single backslash character '\\' inside the solution text string MUST be double-escaped as '\\\\' in your raw JSON output payload (e.g., write '\\\\frac{x}{y}' or '\\\\sigma' instead of '\\frac{x}{y}' or '\\sigma'). If you do not double-escape backslashes, the JSON parser breaks.\n\nReturn ONLY a JSON structured array tracking target parameters: [ { "id": 0, "answer": "...", "solution": "..." }, ... ]

IMPORTANT – MULTI‑ANSWER QUESTIONS:
- If a question has **more than one correct option**, output the answer as a **sorted array of letter strings**, like: "answer": ["A","C"].
- If only one answer is correct, output a simple string: "answer": "B".
- Do NOT output "A, C" or "A and C" as a string – always use the array format for multiple answers.`;
    try {
        const res = await callGeminiWithFallback(apiKey, prompt, null, null, null, true);
        const arr = cleanAndParseJson(res.text);
        arr.forEach(item => {
            let idx = parseInt(item.id);
            if (!isNaN(idx) && idx >= 0 && idx < AppState.extractedItems.length) {
                let rawAnswer = item.answer;
                let ans;
                if (Array.isArray(rawAnswer)) {
                    ans = [...new Set(rawAnswer.map(a => a.toUpperCase().trim()))].sort();
                } else {
                    ans = (rawAnswer || "").toString().trim();
                }

                AppState.extractedItems[idx].correctAnswer = Array.isArray(ans) ? ans.map(a => repairLatex(a)) : repairLatex(ans);
                AppState.extractedItems[idx].solution = repairLatex(typeof item.solution === 'string' ? item.solution : "");
                if (!mathOk(AppState.extractedItems[idx].solution)) {
                    AppState.extractedItems[idx].latexRepairFailed = true;
                    console.warn('[latex-repair] text answer-key solution failed post-repair:', idx);
                }

                if (Array.isArray(ans)) {
                    AppState.extractedItems[idx].type = 'mcq';
                } else if (/^[A-D]$/i.test(ans) && AppState.extractedItems[idx].options.length > 0) {
                    AppState.extractedItems[idx].type = 'mcq';
                } else if (/^-?\d+(\.\d+)?$/.test(ans)) {
                    AppState.extractedItems[idx].type = 'numeric';
                } else {
                    AppState.extractedItems[idx].type = 'text';
                }
            }
        });
        hideLoading();
        if (typeof window.__jmaxAppToast === 'function') window.__jmaxAppToast('✅ Text mapping complete. All answers linked.');
        showPreviewModal();
    } catch (e) {
        hideLoading();
        alert("Mapping crashed: " + e.message);
    }
}

// Reentrancy lock for saveAllQuestions — the import buffer
// (AppState.extractedItems) is only cleared AFTER a successful commit, so a
// double-click / double-invocation on "Import All Questions" used to push the
// entire batch a second time → the classic "my uploads randomly duplicate".
let _saveAllQuestionsInFlight = false;

/**
 * Dedupe key for an extracted/banked question. Prefers normalized question
 * text; falls back to an image fingerprint for image-only items. Returns null
 * when there is not enough signal to safely dedupe (item is always imported).
 *
 * The text key is deliberately CHAPTER-INDEPENDENT: import places everything
 * into the session chapter, so re-pasting a dump while on a different chapter
 * used to create one copy per chapter (chapter-scoped keys couldn't see the
 * duplicate). Same text in the same subject = same question, anywhere. The
 * image fingerprint key follows the same rule so image-only / cropped
 * questions can't multiply across chapters either.
 */
function _questionDedupeKey(subject, chapter, q) {
    const text = (q.extractedText || '').toString().toLowerCase().replace(/\s+/g, ' ').trim();
    if (text.length >= 12) return subject + '|t:' + text;
    const img = q.imageDataUrl;
    if (typeof img === 'string' && img.length > 100) {
        return subject + '|i:' + img.length + ':' + img.slice(-64);
    }
    return null;
}

// Gems emit their own option markers ("A) ", "(B) ", "C. "); the app renders
// its own letter badge, so legacy rows stored the raw marker and rendered a
// duplicated "A) A) ..." label. Strip it everywhere a newer copy is merged.
function _stripOptionLetterPrefix(s) {
    return String(s).replace(/^\(?[A-Da-d][)\.]\s+/, '').trim();
}

// A banked question is heal-able when the freshly parsed copy carries data the
// stored row lost: truncated/missing options, a type that was downgraded to
// text because the options array came out empty, raw option markers, or a
// missing solution/hint. Healing never replaces the row (id + solve history
// survive) — it only fills the damaged fields in place.
function _questionNeedsHealing(existing, incoming) {
    const exOpts = Array.isArray(existing.options) ? existing.options : [];
    const inOpts = Array.isArray(incoming.options) ? incoming.options : [];
    const hasBrokenLatex = (s) => typeof s === 'string' && /\\\\(?=[a-zA-Z{}])/.test(s);
    if (exOpts.length < inOpts.length) return true;
    if (existing.type !== 'mcq' && incoming.type === 'mcq' && inOpts.length > 0) return true;
    if (exOpts.some(o => typeof o === 'string' && /^\(?[A-Da-d][)\.]\s+/.test(o))) return true;
    if (exOpts.some(hasBrokenLatex)) return true;
    if (!existing.solution && incoming.solution) return true;
    if (!existing.hint && incoming.hint) return true;
    if (hasBrokenLatex(existing.solution) || hasBrokenLatex(existing.hint)) return true;
    return false;
}

function _healQuestionInPlace(existing, incoming) {
    const exOpts = Array.isArray(existing.options) ? existing.options : [];
    const inOpts = Array.isArray(incoming.options) ? incoming.options : [];
    // Never shrink an option list that is longer than the incoming parse —
    // only fill gaps / replace a broken shorter list. When the incoming copy
    // has nothing to add, repair the stored strings in place instead.
    if (inOpts.length > 0 && (inOpts.length >= exOpts.length || exOpts.some(o => typeof o === 'string' && /^\(?[A-Da-d][)\.]\s+/.test(o)))) {
        existing.options = inOpts.slice();
    } else if (exOpts.length > 0) {
        existing.options = exOpts.map(o => (typeof o === 'string' ? repairLatex(_stripOptionLetterPrefix(o)) : o));
    }
    // Never let an empty/broken incoming parse downgrade a working MCQ.
    if (incoming.type && (incoming.type !== 'text' || inOpts.length > 0 || existing.type !== 'mcq')) {
        existing.type = incoming.type;
    }
    if (Array.isArray(incoming.correctAnswer) ? incoming.correctAnswer.length > 0 : (incoming.correctAnswer !== '' && incoming.correctAnswer != null)) {
        existing.correctAnswer = Array.isArray(incoming.correctAnswer)
            ? incoming.correctAnswer.slice() : incoming.correctAnswer;
    }
    if (incoming.solution) existing.solution = incoming.solution;
    else if (typeof existing.solution === 'string' && existing.solution) existing.solution = repairLatex(existing.solution);
    if (incoming.hint) existing.hint = incoming.hint;
    else if (typeof existing.hint === 'string' && existing.hint) existing.hint = repairLatex(existing.hint);
    if (typeof incoming.qElo === 'number' && isFinite(incoming.qElo)) {
        existing.qElo = incoming.qElo;
        if (incoming.qEloSource) existing.qEloSource = incoming.qEloSource;
        if (incoming.qEloStampedBy) existing.qEloStampedBy = incoming.qEloStampedBy;
        if (incoming.qEloStampedAt) existing.qEloStampedAt = incoming.qEloStampedAt;
    }
    if (typeof incoming.targetTimeMins === 'number' && incoming.targetTimeMins > 0) {
        existing.targetTimeMins = incoming.targetTimeMins;
    }
    if (Array.isArray(incoming.tags) && incoming.tags.length) existing.tags = incoming.tags.slice();
    if (incoming.difficulty) existing.difficulty = incoming.difficulty;
    return existing;
}

export function saveAllQuestions() {
    // ── Guards: no buffer → nothing to do; already saving → swallow the
    // re-entrant click (double-click protection). ──
    if (!Array.isArray(AppState.extractedItems) || AppState.extractedItems.length === 0) {
        forceHideModal('preview-modal');
        return;
    }
    if (_saveAllQuestionsInFlight) return;
    _saveAllQuestionsInFlight = true;

    try {
    const bankBeforeLength = AppState.questionBank.length;
    // Seed the dedupe set with the existing bank so re-pasting the same Gem
    // dump (or the same crop batch) can't double-import, and catch dupes
    // inside the batch itself.
    const seenKeys = new Set();
    const dupeOriginByKey = new Map();
    // Full row lookup (not just key membership) so a re-import can repair the
    // stored duplicate in place instead of blindly skipping it. Without this,
    // the exact dump that created truncated options / option-prefix rows could
    // never self-heal: every re-paste matched its own damaged copy and was
    // counted as "duplicate skipped".
    const existingByKey = new Map();
    for (const existing of AppState.questionBank) {
        const k = _questionDedupeKey(existing.subject, existing.chapter, existing);
        if (k) {
            if (!existingByKey.has(k)) existingByKey.set(k, existing);
            if (!seenKeys.has(k)) {
                seenKeys.add(k);
                dupeOriginByKey.set(k, { subject: existing.subject, chapter: existing.chapter });
            }
        }
    }
    let skippedDupes = 0;
    let healedCount = 0;
    let healedCurrentChapter = false;
    // ── Mock Mode: resolve the paper's chapter label ONCE per batch. While
    // a mock panel is open for filling, every committed question files under
    // `Mock: <paper>` instead of inheriting a stale chapter (or null, which
    // made pre-label uploads invisible + unreachable in the vault). ──
    let _mockChapter = null;
    if (AppState.mockDraftContext && window.MockEngine && typeof window.MockEngine.mockChapterFor === 'function') {
        try { _mockChapter = window.MockEngine.mockChapterFor(AppState.mockDraftContext.mockId); } catch (_) { _mockChapter = null; }
    }
    const _staleChapter = (typeof AppState.currentChapter === 'string' && AppState.currentChapter.trim())
        ? AppState.currentChapter.trim() : null;
    for (let i = 0; i < AppState.extractedItems.length; i++) {
        let q = AppState.extractedItems[i];
        const manualInput = document.getElementById(`manual-answer-${i}`);
        let rawAnswer = (manualInput && manualInput.value.trim()) ? manualInput.value.trim() : q.correctAnswer;

        let finalAnswer;
        // FIX: Only comma-split a string answer into a multi-select array when
        // every token is a bare option letter ("A, C") or a quoted "[...]" is
        // already an array. Multi-part free-text answers ("(a) ..., (b)(i) ...")
        // contain LaTeX + commas and were being chopped into garbage array
        // elements — which then misclassified the question as 'mcq'.
        if (typeof rawAnswer === 'string' && rawAnswer.includes(',') && /^[A-Da-d](?:\s*,\s*[A-Da-d])*$/.test(rawAnswer.trim())) {
            finalAnswer = rawAnswer.split(',').map(s => s.trim().toUpperCase()).filter(s => s);
        } else if (Array.isArray(rawAnswer)) {
            finalAnswer = rawAnswer;
        } else {
            finalAnswer = rawAnswer;
        }

        if (!q.type || q.type === 'text') {
            if (Array.isArray(finalAnswer) && q.options.length > 0) {
                q.type = 'mcq';
            } else if (/^[A-D]$/i.test(finalAnswer) && q.options.length > 0) {
                q.type = 'mcq';
            } else if (/^-?\d+(\.\d+)?$/.test(finalAnswer)) {
                q.type = 'numeric';
            } else {
                q.type = 'text';
            }
        }

        let newQ = {
            id: crypto.randomUUID ? crypto.randomUUID() : (Date.now() + i).toString(),
            // ── Placement: session context ALWAYS wins ──
            // Questions are filed exactly where the user was when they pasted
            // or uploaded them — external subject/chapter stamps (Gemini Gem
            // payloads) used to override this and silently spawn new chapters.
            // The Gem's stamps are still preserved as gemSubject / gemChapter
            // provenance on the bank object for future tooling; they never
            // drive placement and never create chapters.
            subject: _normalizeSubjectKey(AppState.currentSubject || 'physics'),
            chapter: _mockChapter
                || ((typeof AppState.currentChapter === 'string' && AppState.currentChapter.trim())
                    ? AppState.currentChapter.trim()
                    : null),
            gemSubject: (typeof q.gemSubject === 'string' && q.gemSubject) ? q.gemSubject : null,
            gemChapter: (typeof q.gemChapter === 'string' && q.gemChapter) ? q.gemChapter : null,
            imageDataUrl: q.imageDataUrl,
            diagramImageUrl: q.diagramImageUrl || null,
            // ── Gem auto-crop provenance: survives into the bank so a skipped
            // or failed map can be re-run later (the coords are tiny JSON). ──
            gemImage: q.gemImage || null,
            gemOptionImages: q.gemOptionImages || null,
            gemSolutionImage: q.gemSolutionImage || null,
            optionImageUrls: q.optionImageUrls || null,
            solutionImageUrl: q.solutionImageUrl || null,
            extractedText: q.extractedText || "",
            options: q.options || [],
            correctAnswer: finalAnswer,
            type: q.type,
            status: 'unsolved',
            errorReason: null,
            timeTaken: 0,
            solution: q.solution || "",
            hint: q.hint || "",
            // ── Cognitive MMR: carry over the seeded qElo from the crop
            // pipeline, or recompute the chapter-average default if it was
            // never set. isAnomaly starts false; the engine flags it if the
            // qElo ever shoots >600 pts past the chapter baseline. ──
            qElo: (typeof q.qElo === 'number' && isFinite(q.qElo)) ? q.qElo : _computeDefaultQEloForCurrentChapter(),
            isAnomaly: false,
            // ── NEW (pre-ELO schema): carry provenance from processGemTextDump
            // so calculateEloMigration knows whether to trust qElo immediately
            // (gem-stamped) or wait for the legacy warmup (uncalibrated). ──
            qEloSource: q.qEloSource || 'uncalibrated',
            qEloStampedBy: q.qEloStampedBy || null,
            qEloStampedAt: q.qEloStampedAt || null,
            solveCount: 0,
            // ── Cognitive Cortex v3: creation instant for age-at-solve
            // priors (hot-strike / cold-revival) and neglect boosting.
            // Purely additive; older rows are backfilled by
            // migrateQuestionBankSR → migrateCortexFields on boot. ──
            createdAt: new Date().toISOString(),
            lastSolvedAt: null,
            tags: Array.isArray(q.tags) ? q.tags.slice() : [],
            targetTimeMins: (typeof q.targetTimeMins === 'number' && q.targetTimeMins > 0)
                ? q.targetTimeMins
                : (typeof q.qElo === 'number' ? _eloBandTargetTime(q.qElo) : 5),
            stampBatchSuspiciousDistribution: !!q.stampBatchSuspiciousDistribution,
            stampBatchSuspiciousStdev: !!q.stampBatchSuspiciousStdev,
            difficulty: q.difficulty || null,
        };
        // ── Dedupe: heal a damaged banked copy in place, otherwise skip exact
        // duplicates already in the bank or earlier in this batch (same
        // subject+text / image fingerprint). ──
        const _dk = _questionDedupeKey(newQ.subject, newQ.chapter, newQ);
        if (_dk) {
            const _existingCopy = existingByKey.get(_dk);
            if (_existingCopy && _questionNeedsHealing(_existingCopy, newQ)) {
                _healQuestionInPlace(_existingCopy, newQ);
                healedCount++;
                if (_existingCopy.subject === AppState.currentSubject &&
                    _existingCopy.chapter === AppState.currentChapter) {
                    healedCurrentChapter = true;
                }
                _invalidateMatrixCtx();
                continue;
            }
            if (seenKeys.has(_dk)) {
                skippedDupes++;
                // Remember where the first copy lives so the import alert can
                // point the user at the origin chapter instead of silently
                // swallowing the batch (the old "my questions vanished" trap).
                if (!dupeOriginByKey.has(_dk)) {
                    dupeOriginByKey.set(_dk, { subject: newQ.subject, chapter: newQ.chapter });
                }
                continue;
            }
            seenKeys.add(_dk);
            dupeOriginByKey.set(_dk, { subject: newQ.subject, chapter: newQ.chapter });
        }
        // ── Mock Mode: link BEFORE the bank push so routing can still veto.
        // A linked question keeps its `Mock: <paper>` chapter; a rejected one
        // (e.g. mixed-subject dump) falls back to the stale session chapter
        // instead of landing in the mock's tile without belonging to it. ──
        let _mockLinked = false;
        if (_mockChapter && AppState.mockDraftContext && window.MockEngine && typeof window.MockEngine.linkQuestion === 'function') {
            try { _mockLinked = !!window.MockEngine.linkQuestion(AppState.mockDraftContext, newQ); } catch (_) { _mockLinked = false; }
        }
        if (_mockChapter && !_mockLinked) newQ.chapter = _staleChapter;
        AppState.questionBank.push(newQ);
        // A newly imported question changes every cortex profile and lapse
        // event; the vault must not sort on the pre-import ones.
        _invalidateMatrixCtx();
        // ── Register the (possibly gem-stamped) chapter so it actually gets a
        // tile in the chapter grid. Without this, questions imported under a
        // chapter name not already in AppState.chapters are orphaned — stored
        // in the bank (so re-uploads flag "duplicate") but never rendered. ──
        const _chList = AppState.chapters[newQ.subject] || (AppState.chapters[newQ.subject] = []);
        if (newQ.chapter && !_chList.some(c => _chaptersMatch(c, newQ.chapter))) _chList.push(newQ.chapter);
    }
    const importedCount = AppState.questionBank.length - bankBeforeLength;
    // ── Clear the import buffer AFTER a successful commit so a second
    // invocation can never re-push the same batch. ──
    AppState.extractedItems = [];
    saveAllAsync().catch(console.error);
    // ── Auto-navigate: if the freshly imported batch landed on a different
    // (subject, chapter) than the user is currently viewing, jump there so
    // the chapter-detail list reflects the new arrivals instead of looking
    // "empty". Mirrors the "where did my questions go?" support ticket. ──
    const firstNew = AppState.questionBank[bankBeforeLength];
    if (firstNew && firstNew.subject && firstNew.chapter &&
        (firstNew.subject !== AppState.currentSubject ||
         firstNew.chapter !== AppState.currentChapter)) {
        AppState.currentSubject  = firstNew.subject;
        AppState.currentChapter  = firstNew.chapter;
        AppState.currentFilter  = 'all';
        const detail = document.getElementById('detail-chapter-name');
        if (detail) detail.innerHTML =
            `${escapeHtml(AppState.currentChapter)} <span style="font-size:14px; color:#8a8ad3;">(${escapeHtml(AppState.currentSubject)})</span>`;
        renderChaptersList();
        showPracticeSubview('practice-chapter-detail-view');
        _renderModeButtonsIntoChapterDetail();
        showQuestionList();
        console.log('[saveAllQuestions] Auto-navigated to fresh-imported chapter:',
            firstNew.subject, '/', firstNew.chapter);
    } else if (importedCount > 0 || healedCurrentChapter) {
        // Importing (or repairing a duplicate) into the chapter that is
        // already open must re-render it too — the old code only refreshed on
        // a subject/chapter CHANGE, so in-place imports left the stale grid
        // (and healed rows kept showing their truncated options) on screen.
        renderChaptersList();
        _renderModeButtonsIntoChapterDetail();
        showQuestionList();
    }
    // ── Bug 2 fix: tear down the preview modal + upload modal synchronously
    // and wipe the text-track terminal so the next batch starts clean. ──
    // closeModalStr() defers display='none' by 300ms for the fade-out
    // transition, which leaves the upload-modal lingering in a
    // display:flex-but-fading state — the moment preview-modal also closes,
    // the upload-modal becomes the topmost visible overlay and looks like it
    // "reopened". forceHideModal() drops display to 'none' inline in a single
    // tick so both layers are gone before the alert() yields to the user.
    forceHideModal('preview-modal');
    forceHideModal('upload-modal');
    // Zero out the raw JSON dump inside #text-add-terminal so the next
    // ingestion session starts with a clean slate. Optional chaining +
    // conditional guard prevents crashes if the terminal isn't mounted.
    const terminal = document.getElementById('text-add-terminal');
    if (terminal) terminal.value = '';
    let dupSummary = '';
    if (skippedDupes > 0) {
        const originSet = new Set();
        dupeOriginByKey.forEach(o => {
            const subj = _normalizeSubjectKey(o.subject || '');
            originSet.add(`${o.chapter || 'Uncategorized'}${subj ? ' (' + subj + ')' : ''}`);
        });
        const origins = Array.from(originSet).slice(0, 4);
        dupSummary = ` (${skippedDupes} duplicate${skippedDupes > 1 ? 's' : ''} skipped — already in ${origins.join(', ')}${originSet.size > 4 ? ` +${originSet.size - 4} more` : ''})`;
    }
    let healSummary = '';
    if (healedCount > 0) {
        healSummary = ` ♻️ Repaired ${healedCount} duplicate${healedCount > 1 ? 's' : ''} in place.`;
    }
    // Final import summary as non-blocking toast [AUDIT P2]: the bank view
    // already re-rendered beneath it — a blocking alert here interrupted the
    // exact moment the user should be scanning their fresh questions.
    if (typeof window.__jmaxAppToast === 'function') {
        window.__jmaxAppToast(`✅ Imported ${importedCount} fresh problems.${healSummary}${dupSummary}`);
    } else {
        alert(`Successfully imported ${importedCount} fresh problems into the local engine.${healSummary}${dupSummary} Let's see how you handle them.`);
    }
    } finally {
        _saveAllQuestionsInFlight = false;
    }
}

// ============================================================================
// DUAL-ENGINE INGESTION: Gemini Gem Text Track (Textadd)
// ============================================================================
// A parallel entry engine that accepts pre-schematized, formatted JSON data
// directly from a custom external Gemini Gem. It maps the payload instantly
// into AppState.extractedItems and mounts an interactive validation view
// (showPreviewModal) where the user can surgically attach diagrams ONLY to
// specific questions that require them — eliminating cropping friction for
// standard text questions.
//
// Supported Gem payload formats (auto-classified when `type` is omitted):
//   • Single-Choice MCQ      → options has 4 items, correctAnswer is a single letter "C"
//   • Multiple-Correct MCQ   → options has 4 items, correctAnswer is ["A","D"]
//   • Integer / Numerical    → options empty, correctAnswer is "42" or "-0.5"
//   • Self-Evaluation (text) → options empty, correctAnswer is free text or ""
// ============================================================================

/**
 * Toggles the upload-modal between the Traditional Multicrop panel and the
 * Gemini Gem Text Track terminal. Pure DOM visibility swap — no state mutation.
 * @param {'multicrop'|'texttrack'} track
 */
export function switchIngestionTrack(track) {
    const multicropPanel = document.getElementById('ingestion-panel-multicrop');
    const texttrackPanel = document.getElementById('ingestion-panel-texttrack');
    const multicropBtn = document.getElementById('toggle-multicrop');
    const texttrackBtn = document.getElementById('toggle-texttrack');
    if (!multicropPanel || !texttrackPanel || !multicropBtn || !texttrackBtn) return;

    if (track === 'multicrop') {
        multicropPanel.classList.add('active');
        texttrackPanel.classList.remove('active');
        multicropBtn.classList.add('active');
        texttrackBtn.classList.remove('active');
    } else if (track === 'texttrack') {
        texttrackPanel.classList.add('active');
        multicropPanel.classList.remove('active');
        texttrackBtn.classList.add('active');
        multicropBtn.classList.remove('active');
        ensureGemDumpPromptRendered();
    }
}

/**
 * Ingests and processes a schematized text array from the custom Gemini Gem.
 * Completely bypasses manual bounding-box cropping constraints for pure text velocity.
 */
/**
 * Advanced line-by-line JSON sanitizer for LaTeX and string arrays.
 * 1. Heals rogue unescaped inner double quotes ("labelled as "volume"")
 * 2. Normalizes single backslashes (\text, \times) into valid double backslashes
 */
/**
 * Context-Aware JSON Sanitizer for LaTeX Code Ingestion.
 * 1. Isolates specific properties to repair unescaped inner double quotes.
 * 2. Standardizes any arbitrary run of backslashes (\, \\, \\\) down to exactly 
 * two backslashes (\\) inside string values so JSON.parse() reads them cleanly.
 */
function sanitizeGemTextDump(rawInput) {
    if (!rawInput) return "";

    // ─────────────────────────────────────────────────────────────────────
    // Schema-drift tolerance: rename common aliases → canonical fields so the
    // existing pre-cleaners and the processGemTextDump split can stay strict
    // on ONE key per field. The user can copy/paste JSON from any Gem variant
    // (custom AI Studio, native Gemini, manual export, third-party feeds) and
    // the pipeline still ingests without errors.
    // ─────────────────────────────────────────────────────────────────────
    // Three categories handled:
    //   1. Question text:  text|question|stem|body|problem → "extractedText"
    //   2. Answer key:     answer|correctOption|correct|sol → "correctAnswer"
    //   3. Solution/work:  explanation|reasoning|work|derivation → "solution"
    // Plus a single-letter parenthetical unwrap: "(B)" → "B" so embedded
    // option letters collapse to canonical "B" before MCQ matching.
    // ─────────────────────────────────────────────────────────────────────
    const _SCHEMA_TEXT_ALIASES     = ['text', 'question', 'stem', 'body', 'problem'];
    const _SCHEMA_ANSWER_ALIASES   = ['answer', 'correctOption', 'correct', 'sol'];
    const _SCHEMA_SOLUTION_ALIASES = ['explanation', 'reasoning', 'work', 'derivation'];
    const _SCHEMA_HINT_ALIASES     = ['clue', 'tip', 'nudge'];
    function _aliasRenameStep(input, canonical, aliasList) {
        const renamed = {};
        const re = new RegExp(
            '"(' + canonical + '|' + aliasList.join('|') + ')"\\s*:\\s*"',
            'gi'
        );
        input = input.replace(re, (match, key) => {
            if (key === canonical) return match;
            renamed[key] = (renamed[key] || 0) + 1;
            return '"' + canonical + '": "';
        });
        return { input, renamed };
    }
    let _s1 = _aliasRenameStep(rawInput, 'extractedText', _SCHEMA_TEXT_ALIASES);
    rawInput = _s1.input;
    let _s2 = _aliasRenameStep(rawInput, 'correctAnswer', _SCHEMA_ANSWER_ALIASES);
    rawInput = _s2.input;
    let _s3 = _aliasRenameStep(rawInput, 'solution', _SCHEMA_SOLUTION_ALIASES);
    rawInput = _s3.input;
    let _s4 = _aliasRenameStep(rawInput, 'hint', _SCHEMA_HINT_ALIASES);
    rawInput = _s4.input;
    // ── Single-letter parenthetical unwrap: "(B)" → "B" ──
    // Only matches exactly one uppercase letter or single digit wrapped in
    // parens. Leaves values like "(x+1)" or "(P+Q)" untouched. Applies AFTER
    // the answer rename so it catches both renamed `answer` keys AND canonical
    // `correctAnswer` keys from the source.
    rawInput = rawInput.replace(
        /"correctAnswer"\s*:\s*"\(((?:[A-Z]|[0-9]))\)"/gi,
        '"correctAnswer": "$1"'
    );
    const _allRenamed = Object.assign({}, _s1.renamed, _s2.renamed, _s3.renamed, _s4.renamed);
    const _driftKeys = Object.keys(_allRenamed);
    if (_driftKeys.length > 0) {
        const parts = _driftKeys.map(k => {
            const targets = [];
            if (_s1.renamed[k]) targets.push('"extractedText"\u00d7' + _s1.renamed[k]);
            if (_s2.renamed[k]) targets.push('"correctAnswer"\u00d7' + _s2.renamed[k]);
            if (_s3.renamed[k]) targets.push('"solution"\u00d7' + _s3.renamed[k]);
            if (_s4.renamed[k]) targets.push('"hint"\u00d7' + _s4.renamed[k]);
            return k + '\u2192' + targets.join(',');
        });
        console.warn(
            '[sanitizeGemTextDump] Schema drift detected: ' + _driftKeys.length + ' alias key(s). ' +
            '[' + parts.join(' | ') + ']. Auto-renamed to canonical keys. ' +
            'Update your Gem instructions to emit extractedText/correctAnswer/solution ' +
            'for clean parsing.'
        );
    }

    // Step 1: Repair unescaped inner quotes inside "extractedText" properties globally.
    // The lookahead MUST terminate at ANY following key (generic `"key":` shape),
    // not just options/correctAnswer/type/solution — Gem payloads order fields
    // arbitrarily (subject/chapter/qElo/targetTimeMins often follow extractedText),
    // and the old partial list let the lazy capture swallow those keys, escaping
    // their quotes (qElo stamps destroyed) and, when none of the whitelisted keys
    // existed in the item, eating the NEXT item's "extractedText" anchor (whole
    // question silently dropped from the ingest).
    rawInput = rawInput.replace(/"extractedText"\s*:\s*"([\s\S]*?)"\s*(?=,\s*"[^"\n]+?"\s*:|,\s*\}|\s*\}|\s*\])/g, (match, content) => {
        let cleaned = content.replace(/\\"/g, '\uEAEA').replace(/"/g, '\\"').replace(/\uEAEA/g, '\\"');
        return `"extractedText": "${cleaned}"`;
    });

    // Step 2: Repair unescaped inner quotes inside "solution" properties globally.
    // Same generic-key lookahead as Step 1 — solution is frequently followed by
    // subject/chapter/qElo/tags/model, which the old whitelist didn't know.
    rawInput = rawInput.replace(/"solution"\s*:\s*"([\s\S]*?)"\s*(?=,\s*"[^"\n]+?"\s*:|,\s*\}|\s*\}|\s*\])/g, (match, content) => {
        let cleaned = content.replace(/\\"/g, '\uEAEA').replace(/"/g, '\\"').replace(/\uEAEA/g, '\\"');
        return `"solution": "${cleaned}"`;
    });

    // Step 2b: Repair unescaped inner quotes inside "hint" properties globally.
    // Same generic-key lookahead — a hint with unescaped quotes would otherwise
    // truncate at the first stray quote and corrupt the fields that follow it.
    rawInput = rawInput.replace(/"hint"\s*:\s*"([\s\S]*?)"\s*(?=,\s*"[^"\n]+?"\s*:|,\s*\}|\s*\}|\s*\])/g, (match, content) => {
        let cleaned = content.replace(/\\"/g, '\uEAEA').replace(/"/g, '\\"').replace(/\uEAEA/g, '\\"');
        return `"hint": "${cleaned}"`;
    });

    // Step 3: Repair unescaped inner quotes inside individual option item entries safely (handles same-line options).
    // The next-option lookahead must be `,"[A-D])` WITHOUT a trailing quote — the
    // old `,"[A-D])"` only matched when the NEXT option had EMPTY text, so real
    // same-line options ("A) $9$","B) $6$") collapsed into ONE giant match and
    // every inner quote (including the legitimate option separators) got escaped,
    // mangling the whole options array into garbage tokens.
    rawInput = rawInput.replace(/"([A-D]\)[\s\S]*?)"\s*(?=,\s*"[A-D]\)|,\s*\]|\s*\])/g, (match, content) => {
        let cleaned = content.replace(/\\"/g, '\uEAEA').replace(/"/g, '\\"').replace(/\uEAEA/g, '\\"');
        return `"${cleaned}"`;
    });

    // Step 4: With all text boundaries stabilized, capture every string token and normalize backslash runs down to exactly \\
    let cleanJson = rawInput.replace(/"([\s\S]*?)"/g, (match, stringContent) => {
        if (stringContent === "extractedText" || stringContent === "options" || stringContent === "correctAnswer" || stringContent === "type" || stringContent === "solution" || stringContent === "mcq" || stringContent === "numeric" || stringContent === "text") {
            return match;
        }
        // Normalize each backslash run independently: an even-length run is
        // already validly paired (`\\\\` row break, `\\frac`) and MUST be
        // preserved — the old blanket `/\\+/g → '\\\\'` flattened 4-slash row
        // breaks to 2, which `_fixBackslashRuns` then halved to a single `\`.
        // Only odd runs get one extra slash so the trailing slash is escaped.
        let fixedContent = stringContent
            .replace(/\\+/g, (run) => (run.length % 2 === 0 ? run : run + '\\'))
            .replace(/\\\\"/g, '\\"');
        return `"${fixedContent}"`;
    });

    return cleanJson;
}

/**
 * Collapse JSON double-escaped backslash runs (\\ → \) for KaTeX, then convert
 * only TRUE JSON newline escapes (\n NOT followed by a letter) into real
 * newlines. LaTeX commands that start with 'n' — \nu, \neq, \nabla, \notin,
 * \ne, \neg — MUST survive: they are literally `\n` followed by a letter.
 * The old /\\+n/ blanket replacement destroyed them (e.g. \\nu_e → newline + "u_e"),
 * corrupting the math before KaTeX ever saw it.
 */
function _fixBackslashRuns(s) {
    return String(s)
        // Halve backslash PAIRS, never collapse runs to one. A raw `\\frac`
        // (JSON escape of `\frac`) must become `\frac`, but a raw `\\\\` (JSON
        // escape of the `\\` row separator inside aligned/matrix blocks) must
        // become `\\` — the old .replace(/\\+/g,'\\') collapsed BOTH to `\`,
        // which is why align blocks rendered as garbage here but fine in the
        // Gemini app (Gemini never JSON-unescapes the dump).
        .replace(/\\\\/g, '\\')
        .replace(/\\n(?!\w)/g, '\n');
}

/**
 * Ingests and processes a schematized text array from the custom Gemini Gem.
 * Upgraded with a structural key-based sanitizer to completely clear LaTeX formatting traps.
 */
/**
 * Direct Anchor-Based Structural Text Ingestion Compiler.
 * Completely bypasses JSON.parse() to insulate the workspace from unescaped quotes,
 * double/triple backslash collisions, and same-line array layouts.
 */
/**
 * Direct Anchor-Based Structural Text Ingestion Compiler.
 * Fixed to safely collapse multi-backslash formatting traps down to single backslashes
 * so KaTeX/MathJax processes math symbols (\times, \text) on a single line.
 */
// ── Real-JSON ingestion path ───────────────────────────────────────────────
// Most dumps from AI Studio / the Gem are (near-)valid JSON. The legacy regex
// pipeline below exists for genuinely broken dumps, but valid JSON deserves a
// real parse: JSON.parse is O(n) (no catastrophic-backtracking freezes on huge
// pastes) and — after cleanAndParseJson's bare-backslash pre-escape —
// preserves LaTeX exactly. JSON already resolved `\\frac` → `\frac`, so we
// must NOT re-collapse backslash runs: `\\` row separators in matrix/align
// environments are sacred.
function _repairLatexParsed(s) {
    // Parsed JSON needs only the cleanups that are SAFE on clean LaTeX:
    // collapse leftover double-backslash-before-macro artifacts from
    // over-escaped dumps (`\\frac` → `\frac`) while preserving `\\ ` row
    // breaks, then run the deterministic repair (unicode map, `\n` healing,
    // KaTeX-unsupported align/equation env normalization).
    if (typeof s !== 'string') return s;
    return repairLatex(s.replace(/\\\\(?=[a-zA-Z{}])/g, '\\'));
}

function _compileDumpObject(obj) {
    const pick = (...keys) => {
        for (const k of keys) {
            const v = obj[k];
            if (v !== undefined && v !== null && v !== '') return v;
        }
        return undefined;
    };
    const rawText = pick('extractedText', 'text', 'question', 'stem', 'body', 'problem');
    if (typeof rawText !== 'string' || !rawText.trim()) return null;

    const rawOpts = pick('options');
    // Gems love emitting "A) 10 m/s" / "(B) v/2" prefixes — the app renders
    // its own letter badges, so strip any leading "(X)" / "X)" / "X." marker
    // (whitespace after it required, so "A-level" survives untouched).
    const _stripOptionLetter = (s) => String(s).replace(/^\(?[A-Da-d][)\.]\s+/, '').trim();
    const options = Array.isArray(rawOpts)
        ? rawOpts.map(o => _stripOptionLetter(_repairLatexParsed(typeof o === 'string' ? o : (o && typeof o.text === 'string' ? o.text : '')))).filter(Boolean)
        : [];

    const rawAns = pick('correctAnswer', 'answer', 'correctOption', 'correct', 'sol');
    let correctAnswer = '';
    if (Array.isArray(rawAns)) {
        correctAnswer = rawAns.map(a => _repairLatexParsed(String(a).trim())).filter(Boolean);
    } else if (rawAns !== undefined && rawAns !== null) {
        correctAnswer = _repairLatexParsed(String(rawAns).trim());
    }

    let type = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
    const rawSol = pick('solution', 'explanation', 'reasoning', 'work', 'derivation');
    const rawHint = pick('hint', 'clue', 'tip', 'nudge');
    if (!type) {
        if (options.length > 0) type = 'mcq';
        else if (correctAnswer && /^-?\d+(\.\d+)?$/.test(String(correctAnswer).trim())) type = 'numeric';
        else type = 'text';
    }

    const qEloNum = Number(pick('qElo', 'qelo', 'q_elo'));
    const gemQElo = (Number.isFinite(qEloNum) && qEloNum >= 800 && qEloNum <= 2550) ? Math.round(qEloNum) : null;
    const tgtNum = Number(pick('targetTimeMins'));
    const gemTargetTime = (Number.isFinite(tgtNum) && tgtNum > 0 && tgtNum <= 60) ? Math.round(tgtNum) : null;
    const fallbackQElo = gemQElo !== null ? gemQElo : _computeDefaultQEloForCurrentChapter();
    const tags = Array.isArray(obj.tags)
        ? obj.tags.filter(t => typeof t === 'string').map(t => t.trim()).filter(Boolean).slice(0, 5)
        : [];

    // ── Gem diagram auto-crop mapping: imageRef tag + cropBox coordinates.
    // Baked into the dump by the Gem so the app can auto-crop the diagram
    // (and now per-option images + a solution image) from the tagged source
    // screenshots the user uploads post-ingest. ──
    const gemImage = _parseGemImageRef(obj);
    const gemOptionImages = _parseGemOptionImages(obj);
    const gemSolutionImage = _parseGemSolutionImage(obj);

    return {
        imageDataUrl: null,
        questionOnlyDataUrl: null,
        diagramImageUrl: null,
        optionImageUrls: null,
        solutionImageUrl: null,
        gemImage,
        gemOptionImages,
        gemSolutionImage,
        extractedText: _repairLatexParsed(rawText),
        options,
        correctAnswer,
        type,
        timeTaken: 0,
        solution: _repairLatexParsed(typeof rawSol === 'string' ? rawSol : ''),
        hint: _repairLatexParsed(typeof rawHint === 'string' ? rawHint : ''),
        qElo: fallbackQElo,
        targetTimeMins: gemTargetTime !== null ? gemTargetTime : _eloBandTargetTime(fallbackQElo),
        isAnomaly: false,
        qEloSource: gemQElo !== null ? 'gem-stamped' : 'uncalibrated',
        qEloStampedBy: (typeof obj.model === 'string' && obj.model.trim()) ? obj.model.trim().slice(0, 64) : null,
        qEloStampedAt: new Date().toISOString(),
        tags,
        difficulty: typeof obj.difficulty === 'string' ? obj.difficulty : null,
        // Placement (subject/chapter) is owned by saveAllQuestions — the
        // session context ALWAYS wins there; the Gem's own stamps survive as
        // gemSubject/gemChapter provenance (mock routing reads gemSubject).
        subject: _normalizeSubjectKey(AppState.currentSubject || 'physics'),
        chapter: (typeof AppState.currentChapter === 'string' && AppState.currentChapter.trim())
            ? AppState.currentChapter.trim() : null,
        gemSubject: _normalizeSubjectKey(String(pick('subject', 'gemSubject') || '')),
        gemChapter: sanitizeChapterName(pick('chapter', 'gemChapter')),
    };
}

export async function processGemTextDump() {
    const terminalInput = document.getElementById('text-add-terminal')?.value.trim();
    if (!terminalInput) return alert("Terminal area is completely empty. Paste your Gem JSON payload.");

    showLoading("Running structural text compiler... Sanitizing LaTeX math symbols...");

    try {
        // ── Step 0: REAL-JSON fast path ──────────────────────────────────────
        // Most dumps from AI Studio / the Gem are (near-)valid JSON arrays.
        // cleanAndParseJson now pre-heals the silent single-backslash LaTeX
        // corruption (JSON.parse would mangle `\frac` into a form-feed +
        // "rac"), and _compileDumpObject maps field aliases without regex
        // surgery. This path is also O(n) — no catastrophic-backtracking
        // freezes on huge pastes. Only when this fails do we fall back to the
        // legacy regex pipeline for genuinely broken dumps.
        let parsedItems = null;
        try {
            const _parsed = cleanAndParseJson(terminalInput);
            const _arr = Array.isArray(_parsed) ? _parsed
                : (_parsed && Array.isArray(_parsed.questions)) ? _parsed.questions
                : (_parsed && Array.isArray(_parsed.items)) ? _parsed.items
                : (_parsed && Array.isArray(_parsed.data)) ? _parsed.data
                : null;
            if (_arr) {
                const _compiled = [];
                for (const _obj of _arr) {
                    if (!_obj || typeof _obj !== 'object') continue;
                    const _item = _compileDumpObject(_obj);
                    if (_item) _compiled.push(_item);
                }
                if (_compiled.length) parsedItems = _compiled;
            }
        } catch (_e) { /* not valid JSON — fall through to the legacy pipeline */ }

        if (!parsedItems) {
        // ── Legacy fallback — only for dumps the real JSON parse rejected ──
        // sanitizeGemTextDump rewrites alias keys to canonical ones, unwraps
        // "(B)"→"B", and repairs unescaped inner quotes before the splitter.
        const sanitizedInput = sanitizeGemTextDump(terminalInput);
        // Step 1: Isolate individual question segments using the unique "extractedText" key as a boundary anchor
        const segments = sanitizedInput.split(/"extractedText"\s*:\s*"/gi);
        if (segments.length <= 1) {
            throw new Error("Could not find any structural 'extractedText' keys in the pasted payload.");
        }

        parsedItems = [];

        // Loop through each isolated question block (skipping index 0)
        for (let i = 1; i < segments.length; i++) {
            const segment = segments[i];

            // 1. Extract the raw question text by finding where the next key metadata block begins.
            // Generic `"key":` lookahead (same root cause as sanitizeGemTextDump Step 1):
            // Gem payloads emit subject/chapter/qElo right after extractedText, and the
            // old partial whitelist made search() return -1 → the item was silently dropped.
            const textEndIndex = segment.search(/"\s*(?=,\s*"[^"\n]+?"\s*:|\s*\}|\s*\])/);
            if (textEndIndex === -1) continue;
            let extractedText = segment.substring(0, textEndIndex);

            // The remainder of the string segment holds metadata exclusive to this specific item
            // FIX: Gem payloads frequently order leading fields (id/type/subject/chapter/qElo/
            // targetTimeMins/difficulty/tags) BEFORE the extractedText anchor. The split above
            // discards everything before the anchor into the PREVIOUS segment, so those fields
            // were silently dropped — "type":"subjective" vanished (fallback misclassified the
            // question as text → mcq in saveAllQuestions) and the qElo stamp never reached rawQ.
            // Recover the previous segment's tail from its last '{' (this item's object opener)
            // and merge it with the trailing metadata so every field is extractable.
            const leadingMeta = segments[i - 1].substring(segments[i - 1].lastIndexOf('{'));
            const metadata = leadingMeta + segment.substring(textEndIndex);

            // 2. Extract options array contents. The matcher must be
            // quote-aware: `[\s\S]*?` stopped at the first `]` INSIDE a LaTeX
            // interval (`\right]`, `[-1, 1]`), truncating the array and
            // leaving Q7/Q10/Q14/Q18 with 0-2 options. This consumes any
            // non-quote/non-`]` gap OR a full quoted string (escapes included)
            // before accepting the closing `]`, so brackets inside option
            // text can never terminate the array.
            let options = [];
            const optionsMatch = metadata.match(/"options"\s*:\s*\[((?:[^\]"]|"(?:[^"\\]|\\.)*")*)\]/i);
            if (optionsMatch && optionsMatch[1]) {
                // Collect individual string tokens within option boundaries.
                const optMatches = optionsMatch[1].match(/"((?:[^"\\]|\\.)*)"/g);
                if (optMatches) {
                    options = optMatches.map(o => {
                        // Strip outer quotes, unescape JSON's `\"`, then
                        // normalize LaTeX exactly like the real-JSON path.
                        let rawOpt = o.substring(1, o.length - 1).replace(/\\"/g, '"');
                        return _stripOptionLetterPrefix(_repairLatexParsed(_fixBackslashRuns(rawOpt)));
                    }).filter(Boolean);
                }
            }

            // 3. Extract correctAnswer string or multi-select array
            let correctAnswer = "";
            const ansMatch = metadata.match(/"correctAnswer"\s*:\s*(\[[\s\S]*?\]|"(?:[^"\\]|\\.)*")/i);
            if (ansMatch && ansMatch[1]) {
                let ansRaw = ansMatch[1].trim();
                if (ansRaw.startsWith('[')) {
                    const letterMatches = ansRaw.match(/"([^"]+)"/g);
                    if (letterMatches) {
                        correctAnswer = letterMatches.map(l => repairLatex(_fixBackslashRuns(l.replace(/"/g, '').trim())));
                    }
                } else {
                    // Same backslash normalization as options/solution/extractedText:
                    // JSON escapes turn "\frac" into "\\frac" — collapse back to one.
                    correctAnswer = repairLatex(_fixBackslashRuns(ansRaw.substring(1, ansRaw.length - 1).trim()));
                }
            }

            // 4. Extract question type tracking field
            // Case-insensitive key + value lowercase so "Type": "Subjective"
            // variants collapse to the canonical "subjective" instead of
            // drifting into the text-fallback classification.
            let type = "";
            const typeMatch = metadata.match(/"type"\s*:\s*"([^"]*)"/i);
            if (typeMatch && typeMatch[1]) {
                type = typeMatch[1].trim().toLowerCase();
            }

            // 5. Extract step-by-step solution string. The old lookahead only
            // matched when "solution" was the LAST field before `}` — solutions
            // followed by subject/chapter/qElo/etc. were silently dropped. Accept
            // any following key (or an object/array close) as the terminator.
            let solution = "";
            const solMatch = metadata.match(/"solution"\s*:\s*"([\s\S]*?)"\s*(?=,\s*"[^"\n]+?"\s*:|\s*\}|\s*\])/i);
            if (solMatch && solMatch[1]) {
                solution = solMatch[1];
            }

            // FIX: Normalize continuous runs of backslashes down to exactly ONE backslash for proper inline parsing
            // FIX: Convert literal macro/newline traps (\n or \\n) into actual newline characters first.
            // This prevents KaTeX from choking on an "Undefined control sequence: \n" error,
            // allowing math symbols like \mathrm to render successfully.
            extractedText = repairLatex(_fixBackslashRuns(extractedText));
            if (typeof solution === 'string') {
                solution = repairLatex(_fixBackslashRuns(solution));
            }

            // ── Build a synthetic rawQ from the segment metadata so the qElo-stamping
            // block below can reference rawQ.qElo / targetTimeMins / tags / model
            // without throwing ReferenceError. The original parser extracted only
            // extractedText / options / correctAnswer / type / solution and then
            // jumped straight to referencing rawQ fields that never existed. Build
            // them here so the existing stamping flow finally works on Gem-stamped
            // payloads (the schema drift fix above keeps these named canonical).
            function _extractStringField(meta, key) {
                const m = meta.match(new RegExp('"' + key + '"\\s*:\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"', 'i'));
                return m && m[1] ? m[1] : undefined;
            }
            function _extractNumberField(meta, key) {
                const m = meta.match(new RegExp('"' + key + '"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)', 'i'));
                const v = m ? parseFloat(m[1]) : NaN;
                return Number.isFinite(v) ? v : undefined;
            }
            function _extractStringArrayField(meta, key) {
                // Quote-aware array scan: a `]` inside a quoted element (e.g.
                // a LaTeX interval in a tag) must not close the array early.
                const m = meta.match(new RegExp('"' + key + '"\\s*:\\s*\\[((?:[^\\]"]|"(?:[^"\\\\]|\\\\.)*")*)\\]', 'i'));
                if (!m) return undefined;
                const inner = m[1];
                const strMatches = inner.match(/"((?:[^"\\\\]|\\\\.)*)"/g);
                if (!strMatches) return [];
                return strMatches.map(s => s.replace(/^"|"$/g, '').replace(/\\\\"/g, '"').trim()).filter(Boolean);
            }
            const rawQ = {
                id:             _extractStringField(metadata, 'id'),
                subject:        _extractStringField(metadata, 'subject'),
                chapter:        _extractStringField(metadata, 'chapter'),
                qElo:           _extractNumberField(metadata, 'qElo'),
                targetTimeMins: _extractNumberField(metadata, 'targetTimeMins'),
                difficulty:     _extractStringField(metadata, 'difficulty'),
                tags:           _extractStringArrayField(metadata, 'tags'),
                model:          _extractStringField(metadata, 'model'),
                hint:           _extractStringField(metadata, 'hint'),
                chapterWeight:  _extractNumberField(metadata, 'chapterWeight'),
            };

            // Auto-fallback type classification logic if not explicitly returned by the Gem
            if (!type) {
                if (options.length > 0) {
                    type = "mcq";
                } else if (correctAnswer && /^-?\d+(\.\d+)?$/.test(correctAnswer.toString().trim())) {
                    type = "numeric";
                } else {
                    type = "text";
                }
            }

            // ── NEW (pre-ELO schema): honour the Gemini Gem's qElo stamp and
            // provenance metadata. When the Gem emits qElo/targetTimeMins/tags
            // we trust them as the canonical implied-difficulty rating and
            // mark the question as gem-stamped so calculateEloMigration uses
            // the delta-based reward from solve #1 (no 600-iteration warmup).
            // When the Gem omits qElo we fall back to the chapter average and
            // leave qEloSource='uncalibrated' so the legacy warmup runs. ──
            const gemQElo = (typeof rawQ.qElo === 'number' && isFinite(rawQ.qElo) && rawQ.qElo >= 800 && rawQ.qElo <= 2550)
                ? Math.round(rawQ.qElo)
                : _computeDefaultQEloForCurrentChapter();
            const gemTargetTime = (typeof rawQ.targetTimeMins === 'number' && rawQ.targetTimeMins > 0 && rawQ.targetTimeMins <= 60)
                ? Math.round(rawQ.targetTimeMins)
                : _eloBandTargetTime(gemQElo);
            const gemSource = (typeof rawQ.qElo === 'number' && isFinite(rawQ.qElo) && rawQ.qElo >= 800 && rawQ.qElo <= 2550)
                ? 'gem-stamped'
                : 'uncalibrated';
            const gemStampedBy = (typeof rawQ.model === 'string' && rawQ.model.trim()) ? rawQ.model.trim().slice(0, 64) : null;
            const gemStampedAt = new Date().toISOString();
            const gemTags = Array.isArray(rawQ.tags)
                ? rawQ.tags.filter(t => typeof t === 'string').map(t => t.trim()).filter(Boolean).slice(0, 5)
                : [];
            // Optional AI weightage stamp (gemini gem prompt.txt): teaches the
            // resolver how important THIS user-named chapter is, even when the
            // saved name is a niche/short form no table could know.
            const gemChapterWeight = (typeof rawQ.chapterWeight === 'number' && isFinite(rawQ.chapterWeight))
                ? Math.max(0.05, Math.min(1.5, rawQ.chapterWeight))
                : null;

            // ── Gem diagram auto-crop mapping (legacy path): same imageRef +
            // cropBox extraction, done with regexes over the raw metadata. ──
            // (Per-option / solution images are parsed on the real-JSON fast
            // path only — regex surgery on nested arrays is too fragile.)
            const legacyGemImage = _compileLegacyGemImageRef(metadata);

            parsedItems.push({
                imageDataUrl: null,
                questionOnlyDataUrl: null,
                diagramImageUrl: null,
                optionImageUrls: null,
                solutionImageUrl: null,
                gemImage: legacyGemImage,
                gemOptionImages: null,
                gemSolutionImage: null,
                extractedText: extractedText,
                options: options,
                correctAnswer: correctAnswer,
                type: type,
                timeTaken: 0,
                solution: solution,
                hint: repairLatex(_fixBackslashRuns(typeof rawQ.hint === 'string' ? rawQ.hint : '')),
                qElo: gemQElo,
                targetTimeMins: gemTargetTime,
                isAnomaly: false,
                qEloSource: gemSource,
                qEloStampedBy: gemStampedBy,
                qEloStampedAt: gemStampedAt,
                tags: gemTags,
                _aiChapterWeight: gemChapterWeight,
                difficulty: typeof rawQ.difficulty === 'string' ? rawQ.difficulty : null,                // ── Placement fix: the question lives where the user pasted it ──
                // subject/chapter are locked to the active session context. The
                // Gem's own stamps are preserved ONLY as backend provenance
                // (gemSubject / gemChapter) for future tooling — they never
                // drive placement and never spawn new chapters.
                subject: _normalizeSubjectKey(AppState.currentSubject || 'physics'),
                chapter: (typeof AppState.currentChapter === 'string' && AppState.currentChapter.trim())
                    ? AppState.currentChapter.trim()
                    : null,
                gemSubject: _normalizeSubjectKey(rawQ.subject || '') || null,
                gemChapter: sanitizeChapterName(rawQ.chapter),
});
        }
        } // ← end legacy regex path (real-JSON path produced parsedItems above)

        // ── NEW: anti-cheat distribution check per-chapter ────────────────
        // If ≥80% of a chapter's ingest batch lands in T6-T7 (elite/olympiad)
        // AND the chapter's prior running avg was below T3, flag the batch
        // as suspicious — Gem-stamped qElo might be inflated to make the
        // chapter look elite. Also detect low-stdev
        // automation (stdDev < 15 over >20 questions = same-script timing).
        const chapterStats = _auditGemBatchByChapter(parsedItems);
        for (const it of parsedItems) {
            // Chapter-weightage learning: one AI opinion per pasted batch is
            // enough — keyed to the USER's chapter name (the placement name),
            // because that's the exact string the decay grid will resolve.
            if (it._aiChapterWeight != null && it.chapter) {
                try { setAiChapterWeight(it.chapter, it._aiChapterWeight); } catch (_) {}
            }
            // Keyed on the GEM's provenance stamps so a mixed-chapter paste is
            // audited exactly as the Gem structured it. Key order MUST match
            // _auditGemBatchByChapter's bucket generator, including its trim +
            // toString normalization so untrimmed future callers still match.
            const subjKey = _normalizeSubjectKey(it.gemSubject || it.subject || 'unknown');
            const key = subjKey + '|' + ((it.gemChapter || it.chapter) || '').toString().trim();
            const stat = chapterStats[key];
            if (stat && stat.suspiciousDistribution) it.stampBatchSuspiciousDistribution = true;
            if (stat && stat.suspiciousStdev) it.stampBatchSuspiciousStdev = true;

            // Preserve valid Gem-stamped qElo ([800, 2550]) intact: the old ±600
            // chapter-ceiling clamp crushed T5/T6/T7 stamps down to 1800 on
            // empty or Mains-level chapters, stripping Heartbeat 1.35u/1.75u weights.
        }

        // Belt-and-suspenders: flag (never block) rows whose math still fails
        // to render after the deterministic repair (KaTeX may not be loaded yet
        // at ingest, in which case mathOk safely no-ops).
        for (const it of parsedItems) {
            if (!mathOk(it.extractedText) || !mathOk(it.solution)) {
                it.latexRepairFailed = true;
                console.warn('[latex-repair] gem segment failed post-repair:', it.extractedText ? it.extractedText.slice(0, 60) : '(no text)');
            }
        }

        if (parsedItems.length === 0) {
            throw new Error("Failed to compile any valid items. Verify structural array fields.");
        }

        AppState.extractedItems = parsedItems;
        // Fresh dump → fresh diagram map (previous session uploads are stale).
        _gemImageSources = {};
        _gemSourceMeta = {};
        _gemPdfPages = [];
        _gemPdfName = '';
        _gemMapSourceMode = 'choose';
        hideLoading();

        // ── Bug 2 fix: dismiss the parent upload-modal SYNCHRONOUSLY so it
        // can't resurface after Save All. ──
        // closeModalStr() defers display='none' by 300ms for the fade-out
        // transition. If we use it here, the upload-modal lingers in a
        // display:flex-but-fading state underneath preview-modal; the moment
        // preview-modal later closes (on Save All), the upload-modal becomes
        // the topmost overlay and looks like it "reopened". forceHideModal()
        // drops display to 'none' inline in a single tick so the upload layer
        // is fully gone before the preview grid mounts.
        forceHideModal('upload-modal');

        // ── Gem diagram auto-crop map ──
        // When the dump carries imageRef/page tags + cropBox coordinates, route
        // to the source chooser first: the user picks either Images (upload
        // tagged screenshots as usual) or PDF (renders all pages and auto-crops
        // every referenced diagram). Plain dumps skip straight to preview.
        const gemTags = _collectGemImageTags(parsedItems);
        if (gemTags.length) {
            (window.__jmaxAppToast || alert)(`🗺 ${parsedItems.length} items compiled — choose Images or upload a PDF to auto-crop diagrams.`);
            openGemImageMappingModal();
        } else {
            (window.__jmaxAppToast || alert)(`✅ ${parsedItems.length} items compiled successfully.`);
            // Pass control flow directly to your interactive validation view
            showPreviewModal();
        }

    } catch (err) {
        console.error("Text track execution crash:", err);
        hideLoading();
        alert(`Ingestion failed: ${err.message}. Ensure your copied text contains complete question definitions.`);
    }
}
export function showPreviewModal(scrollToIdx = null) {
    let container = document.getElementById('extracted-questions-list');
    if (!container) return;
    container.innerHTML = '';

    const hasPdfPages = Array.isArray(_gemPdfPages) && _gemPdfPages.length > 0;

    AppState.extractedItems.forEach((q, idx) => {
        let div = document.createElement('div');
        div.className = 'question-preview-item';
        div.setAttribute('data-preview-q-idx', String(idx));

        // Helper: check whether we have a source image/page in memory to reopen
        // in the Adjust Crop editor for a given tag/kind.
        const diagTag = q._diagramSourceTag || (q.gemImage && q.gemImage.tag) || null;
        const diagNormTag = diagTag ? _normGemTag(diagTag) : '';
        const hasDiagSource = !!(
            (diagNormTag && _gemImageSources[diagNormTag])
            || q._diagramSourceDataUrl
            || (Number.isInteger(q._diagramPdfPage) && _gemPdfPages[q._diagramPdfPage - 1])
            || hasPdfPages
        );
        const diagPdfPage = Number.isInteger(q._diagramPdfPage)
            ? q._diagramPdfPage
            : (diagNormTag && _gemSourceMeta[diagNormTag]?.type === 'pdf' ? _gemSourceMeta[diagNormTag].pageNum : null);

        // ── Visual asset container: legacy crop image vs surgical diagram slot ──
        let visualAssetContainerHtml = '';

        if (q.imageDataUrl) {
            visualAssetContainerHtml = `<img src="${_safeImgSrc(q.imageDataUrl)}" style="max-width:200px; border-radius:12px;">`;
        } else {
            if (q.diagramImageUrl) {
                const pageBadge = diagPdfPage ? ` (Page ${diagPdfPage})` : '';
                const srcTag = diagTag
                    ? ` · 📍 from <b>${escapeHtml(diagTag)}</b>${pageBadge}${q._gemAutoMapped ? ' · auto-crop' : ''}`
                    : (pageBadge ? ` · 📄 Page ${diagPdfPage}` : '');
                const editBtnHtml = hasDiagSource
                    ? `<button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'diagram')" title="Open original page with this crop box selected to adjust">✏️ Edit</button>`
                    : '';
                visualAssetContainerHtml = `
                    <div class="surgical-asset-box" style="border: 1px solid var(--glow-orange); padding:8px; border-radius:8px; background:rgba(249,115,22,0.05); flex-shrink:0;">
                        <small style="color: #f97316; font-weight:700;">📐 Diagram Mapped${srcTag}</small><br>
                        <img src="${_safeImgSrc(q.diagramImageUrl)}" style="max-width:140px; border-radius:6px; margin:6px 0; display:block;">
                        <div class="surgical-asset-actions">
                            ${editBtnHtml}
                            <button type="button" class="btn btn-danger btn-xs" onclick="event.stopPropagation(); window.yeetSurgicalDiagram(${idx})">✕ Wipe</button>
                        </div>
                    </div>`;
            } else if (q.gemImage && q.gemImage.tag) {
                const tagLoaded = !!(diagNormTag && _gemImageSources[diagNormTag]);
                if (tagLoaded) {
                    const pageText = diagPdfPage ? `Page ${diagPdfPage}` : escapeHtml(q.gemImage.tag);
                    visualAssetContainerHtml = `
                        <div class="surgical-asset-trigger" style="text-align:center; padding:10px; border:1px dashed #38bdf8; border-radius:8px; flex-shrink:0; min-width:150px; background:rgba(56,189,248,0.05);">
                            <span class="gem-ref-chip" style="margin-left:0; display:inline-block; margin-bottom:6px;">📍${escapeHtml(q.gemImage.tag)}${diagPdfPage ? ` · p.${diagPdfPage}` : ''}</span>
                            <button type="button" class="btn btn-primary btn-sm" style="display:block; width:100%;" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'diagram')">✂️ Crop from ${pageText}</button>
                            <button type="button" class="btn btn-secondary btn-xs" style="display:block; width:100%; margin-top:5px;" onclick="event.stopPropagation(); window.triggerSurgicalDiagramUpload(${idx})">➕ Upload Photo</button>
                        </div>`;
                } else {
                    // Tagged source image still waiting for its upload → the 🗺
                    // Diagram Map (top of the modal) auto-crops it; manual crop
                    // stays available as a fallback.
                    visualAssetContainerHtml = `
                        <div class="surgical-asset-trigger" style="text-align:center; padding:10px; border:1px dashed #b45309; border-radius:8px; flex-shrink:0; min-width:150px; background:rgba(249,115,22,0.04);">
                            <span class="gem-ref-chip" style="margin-left:0; display:inline-block; margin-bottom:6px;">📍${escapeHtml(q.gemImage.tag)}</span>
                            <button type="button" class="btn btn-secondary btn-sm" style="display:block; width:100%;" onclick="event.stopPropagation(); window.triggerSurgicalDiagramUpload(${idx})">➕ Add Diagram</button>
                            <p style="font-size:10px; color:#fbbf24; margin-top:4px; line-height:1.1;">Auto-crop pending — upload tag <b>${escapeHtml(q.gemImage.tag)}</b> or PDF in 🗺 Diagram Map.</p>
                        </div>`;
                }
            } else {
                const pdfCropBtn = hasPdfPages
                    ? `<button type="button" class="btn btn-primary btn-sm" style="display:block; width:100%; margin-bottom:5px;" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'diagram')">📄 Crop from PDF</button>`
                    : '';
                visualAssetContainerHtml = `
                    <div class="surgical-asset-trigger" style="text-align:center; padding:10px; border:1px dashed #4a4a6a; border-radius:8px; flex-shrink:0; min-width:150px;">
                        ${pdfCropBtn}
                        <button type="button" class="btn btn-secondary btn-sm" style="display:block; width:100%;" onclick="event.stopPropagation(); window.triggerSurgicalDiagramUpload(${idx})">➕ Add Diagram</button>
                        <p style="font-size:10px; color:#64748b; margin-top:4px; line-height:1.1;">Optional: Bind crop asset if needed.</p>
                    </div>`;
            }
        }

        // ── Text column: Maintained full text for pure text track dumps to avoid broken LaTeX syntax ──
        let typeBadge = q.type ? `<span class="q-type-badge q-type-${q.type}">${q.type.toUpperCase()}</span>` : '';
        let fullTextContent = q.extractedText || '';
        let processedTextHtml = '';
        
        if (fullTextContent) {
            let textToDisplay = q.imageDataUrl ? truncateMathSafe(fullTextContent, 140, { inlineOnly: true }) : fullTextContent;
            processedTextHtml = `<p style="font-size:14px; color:#cbd5e1; line-height:1.4; margin-bottom:6px;">${escapeHtml(textToDisplay)}</p>`;
        } else {
            processedTextHtml = `<p style="font-size:12px; color:#64748b; font-style:italic;">No text extracted yet — run "Extract Text" for multicrop items.</p>`;
        }

        // Clean option layout rows — auto-cropped per-option images render
        // under their matching option letter (bound via the 🗺 Diagram Map).
        let optionsPreview = '';
        if (q.options && q.options.length) {
            optionsPreview = `<div style="margin: 6px 0; padding-left: 8px; border-left: 2px solid #3b82f6;">
                ${q.options.map((o, optIdx) => {
                    const resolvedOptUrl = _gemOptionImageUrl(q, o, optIdx);
                    const optKey = _gemOptionKeyForIndex(q, o, optIdx);
                    let optImg = '';
                    if (resolvedOptUrl) {
                        const optMeta = q._optionCropMeta && optKey ? q._optionCropMeta[optKey] : null;
                        const optRef = q.gemOptionImages && optKey ? q.gemOptionImages[optKey] : null;
                        const optTag = (optMeta && optMeta.tag) || (optRef && optRef.tag) || null;
                        const canEditOpt = !!(optKey && ((optTag && _gemImageSources[_normGemTag(optTag)]) || hasPdfPages));
                        const safeOptArg = escapeAttribute(optKey || '');
                        optImg = `<div class="preview-mini-asset">
                            <img src="${_safeImgSrc(resolvedOptUrl)}" style="max-width:130px; border-radius:6px; border:1px solid rgba(59,130,246,0.5);">
                            <div class="preview-mini-actions">
                                ${canEditOpt ? `<button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'option', '${safeOptArg}')">✏️ Edit</button>` : ''}
                                ${optKey ? `<button type="button" class="btn btn-danger btn-xs" onclick="event.stopPropagation(); window.yeetOptionDiagram(${idx}, '${safeOptArg}')">✕</button>` : ''}
                            </div>
                        </div>`;
                    }
                    return `<p style="font-size:13px; color:#93c5fd; margin:2px 0;">${escapeHtml(o)}</p>${optImg}`;
                }).join('')}
            </div>`;
        }
        
        let solutionPreview = q.solution ? `<p style="font-size:12px; color:#6ee7b7; margin-top:4px; font-weight:500;">📝 Solution Context Loaded</p>` : '';
        if (q.solutionImageUrl) {
            const solTag = (q._solutionCropMeta && q._solutionCropMeta.tag) || (q.gemSolutionImage && q.gemSolutionImage.tag) || null;
            const canEditSol = !!((solTag && _gemImageSources[_normGemTag(solTag)]) || hasPdfPages);
            solutionPreview += `<div class="preview-mini-asset is-solution" style="margin-top:6px;">
                <small style="color:#6ee7b7; font-weight:700;">💡 Solution Diagram</small>
                <img src="${_safeImgSrc(q.solutionImageUrl)}" style="max-width:140px; border-radius:6px; border:1px solid rgba(110,231,183,0.4);">
                <div class="preview-mini-actions">
                    ${canEditSol ? `<button type="button" class="btn btn-secondary btn-xs" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'solution')">✏️ Edit</button>` : ''}
                    <button type="button" class="btn btn-danger btn-xs" onclick="event.stopPropagation(); window.yeetSolutionDiagram(${idx})">✕</button>
                </div>
            </div>`;
        }

        // ── Pending auto-crop chips: option/solution refs still waiting for
        // their tagged screenshot upload in the 🗺 Diagram Map. ──
        let pendingAssetHtml = '';
        if (q.gemOptionImages && typeof q.gemOptionImages === 'object') {
            for (const k of Object.keys(q.gemOptionImages)) {
                const ref = q.gemOptionImages[k];
                if (ref && ref.tag && !(q.optionImageUrls && q.optionImageUrls[k])) {
                    const hasOptSrc = !!(_gemImageSources[_normGemTag(ref.tag)] || hasPdfPages);
                    if (hasOptSrc) {
                        pendingAssetHtml += `<button type="button" class="gem-ref-chip" style="margin:2px 4px 0 0; display:inline-block; cursor:pointer;" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'option', '${escapeAttribute(k)}')">✂️ Crop opt ${escapeHtml(k)} (${escapeHtml(ref.tag)})</button>`;
                    } else {
                        pendingAssetHtml += `<span class="gem-ref-chip" style="margin:2px 4px 0 0; display:inline-block;">📄 opt ${escapeHtml(k)} ← <b>${escapeHtml(ref.tag)}</b></span>`;
                    }
                }
            }
        }
        if (q.gemSolutionImage && q.gemSolutionImage.tag && !q.solutionImageUrl) {
            const hasSolSrc = !!(_gemImageSources[_normGemTag(q.gemSolutionImage.tag)] || hasPdfPages);
            if (hasSolSrc) {
                pendingAssetHtml += `<button type="button" class="gem-ref-chip" style="margin:2px 4px 0 0; display:inline-block; cursor:pointer;" onclick="event.stopPropagation(); window.openAdjustCropModal(${idx}, 'solution')">✂️ Crop solution (${escapeHtml(q.gemSolutionImage.tag)})</button>`;
            } else {
                pendingAssetHtml += `<span class="gem-ref-chip" style="margin:2px 4px 0 0; display:inline-block;">💡 solution ← <b>${escapeHtml(q.gemSolutionImage.tag)}</b></span>`;
            }
        }
        let hintPreview = q.hint ? `<p style="font-size:12px; color:#fbbf24; margin-top:2px; font-weight:500;">💡 Hint Loaded</p>` : '';
        let answerDisplay = Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : (q.correctAnswer || '');
        
        // ── Gem provenance chip: which tagged source image this question's
        // diagram comes from (auto-crop coordinates baked into the dump). ──
        const gemChip = (q.gemImage && q.gemImage.tag)
            ? `<span class="gem-ref-chip" title="Diagram source tag: ${escapeAttribute(q.gemImage.tag)}${q.gemImage.bbox ? ' · crop coords baked into the dump' : ''}">📍${escapeHtml(q.gemImage.tag)}</span>`
            : '';

        div.innerHTML = `
            <div style="margin-bottom: 6px; display:flex; justify-content:space-between; align-items:center;">
                <strong>Question ${idx + 1}</strong> ${gemChip} ${typeBadge}
            </div>
            <div style="display:flex; gap:16px; align-items:flex-start; justify-content:space-between;">
                <div style="flex:1; min-width:0;">
                    ${processedTextHtml}
                    ${optionsPreview}
                    ${solutionPreview}
                    ${hintPreview}
                    ${pendingAssetHtml ? `<div style="margin-top:6px;">${pendingAssetHtml}</div>` : ''}
                </div>
                ${visualAssetContainerHtml}
            </div>
            <div class="manual-answer-row" style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.04);">
                <span style="font-size:12px; color:#a1a1aa;">Verified Target Key:</span>
                <input id="manual-answer-${idx}" class="pomo-input" style="width:160px; margin-left:8px; padding:4px 8px;" placeholder="A/B/C/D or numeric list" value="${escapeHtml(answerDisplay)}">
            </div>`;
            
        container.appendChild(div);
    });

    // ── 🗺 Diagram Map reopen: visible whenever any question in this batch
    // references a tagged source image (diagram, option, or solution). ──
    const anyGemRef = _collectGemImageTags(AppState.extractedItems || []).length > 0;
    const btnReopen = document.getElementById('btn-reopen-gem-map');
    if (btnReopen) btnReopen.style.display = anyGemRef ? 'inline-block' : 'none';

    const btnPreviewPdf = document.getElementById('btn-preview-upload-pdf');
    if (btnPreviewPdf) {
        if (hasPdfPages) {
            const shortPdf = _gemPdfName.length > 22 ? _gemPdfName.slice(0, 19) + '…' : _gemPdfName;
            btnPreviewPdf.textContent = `📄 PDF: ${shortPdf} (${_gemPdfPages.length}p)`;
        } else {
            btnPreviewPdf.textContent = '📄 Upload PDF';
        }
    }

    // ── No-tag guidance banner ──
    // When the dump carried no imageRef tags at all, the per-tag upload prompt
    // never fires. Surface WHY and what to do (paste the gem instruction block
    // or bind diagrams manually) so it never looks like a dead end.
    const oldBanner = document.getElementById('gem-map-no-tags-banner');
    if (oldBanner) oldBanner.remove();
    if (!anyGemRef) {
        const banner = document.createElement('div');
        banner.id = 'gem-map-no-tags-banner';
        banner.className = 'gem-map-banner';
        banner.innerHTML = `
            <div style="flex:1;min-width:220px;">
                <b>🗺 No tagged images in this dump</b> — so there's no per-image upload prompt here.
                Questions whose diagrams live inside screenshots or PDFs need <code>imageRef</code> + <code>cropBox</code>
                fields in the dump to be auto-cropped. Paste the instruction block into your Gemini Gem,
                re-generate, and this screen will let you choose Images or upload a PDF to auto-crop every page.
            </div>
            <button class="btn btn-secondary btn-sm" onclick="window.copyGemImageInstructions()">📋 Copy Gemini instructions</button>
            <span style="font-size:11px;color:var(--text-muted);">…or use <b>📄 Upload PDF</b> / <b>➕ Add Diagram</b> below.</span>`;
        container.insertBefore(banner, container.firstChild);
    }

    openModal('preview-modal');
    try {
        container.removeAttribute('data-math-rendered');
        processElementMath(container);
    } catch (_) {}

    if (Number.isInteger(scrollToIdx)) {
        requestAnimationFrame(() => {
            const card = container.querySelector(`[data-preview-q-idx="${scrollToIdx}"]`);
            if (card && typeof card.scrollIntoView === 'function') {
                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        });
    }
}

// Export module logic to global window context
window.processGemTextDump = processGemTextDump;
window.showPreviewModal = showPreviewModal;

// ── JSON dump file upload: reads the file into the text-track terminal so
// the user can "just upload" a dump instead of copy-pasting. Ingestion then
// runs the REAL-JSON fast path (processGemTextDump Step 0) — the same
// cleanAndParseJson that heals bare-backslash LaTeX corruption. ──
window.loadJsonDumpFile = function (input) {
    const f = input && input.files && input.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
        const ta = document.getElementById('text-add-terminal');
        if (ta) ta.value = r.result;
        try { input.value = ''; } catch (_) {}
        // Zero extra steps: kick off ingestion right after the file loads.
        try { processGemTextDump(); } catch (e) { console.error('loadJsonDumpFile → processGemTextDump:', e); }
    };
    r.onerror = () => {
        try { input.value = ''; } catch (_) {}
        alert('Could not read that file. Make sure it is a plain .json / .txt file.');
    };
    r.readAsText(f);
};

// ==================== GEM DIAGRAM AUTO-CROP MAP (UI) ====================
// The instruction block users paste into Gemini so future dumps carry
// imageRef + cropBox coordinates. Also shown (copyable) inside the map modal.
const GEM_MAP_INSTRUCTION_BLOCK = `CROP MAPPING — attach these to the question object you emit. When a question's figure(s) live inside one of the source screenshots I upload:

TWO-PHASE WORKFLOW (mandatory — map FIRST, then emit):
PHASE 1 — DIAGRAM MAP PASS: before writing ANY question JSON, scan EVERY uploaded
screenshot and list every figure with its tag, normalized box and location — scratch
work only, NEVER include it in the output. Every figure appears exactly once. Use the
accuracy rules below; if you cannot pin a figure's exact edges, crop its WHOLE question
block instead of guessing a tight box. Re-check each box against the screenshot.
PHASE 2 — EMIT: copy imageRef/cropBox/optionImages/solutionImage values VERBATIM from
the map. Never re-estimate coordinates while generating.

Then use EXACTLY ONE of these cases per question:
CASE 1 — NO figure anywhere: omit imageRef / cropBox / optionImages entirely.
CASE 2 — EXACTLY ONE figure: crop just that figure.
   - figure in the STEM      -> "imageRef": "a1", "cropBox": {...}
   - figure inside ONE option -> "optionImages": {"B": {"imageRef": "a1", "cropBox": {...}}}
   - figure in the SOLUTION  -> "solutionImage": {"imageRef": "a2", "cropBox": {...}}
   (A stem figure + a solution figure can both appear: imageRef/cropBox + solutionImage.)
CASE 3 — TWO OR MORE figures (in the stem, across options, or both): crop the WHOLE question.
   Emit ONE "imageRef" + "cropBox" whose box covers the ENTIRE question block — stem text,
   all options and every figure, exactly as printed. Do NOT emit optionImages here; the
   whole-question box IS the image. Also the default whenever you are unsure of a figure's
   exact bounds. If the screenshot stacks several questions, keep the box tight to THIS
   question — never spill into the neighbour.

Tagging:
- For screenshots: label them a1, a2, a3, ... (or s1, s2, ...) in upload order.
- For a PDF: label pages p1, p2, p3, ... (or 1, 2, 3, ...) matching 1-based PDF page numbers — uploading the PDF in JEEMaxxing auto-crops every page.
- One question gets at most ONE imageRef/cropBox pair; many questions may share a tag with different cropBox values.

Coordinates (the app crops EXACTLY this region — be precise):
- x/y = TOP-LEFT corner as FRACTIONS of the FULL ORIGINAL screenshot (0.0 to 1.0); w/h = width/height as fractions. Not the centre, not the preview's scale.
- ANCHOR FIRST: locate each figure relative to visible landmarks (stem text above/below, option lines, page edges, other figures), THEN convert that layout to fractions.
- Sanity-check with a mental 4x4 grid (cells 0.25 apart), then refine each edge to 2 decimals.
- Round every edge OUTWARD (x/y down, w/h up) by ~2-3% so the crop never clips a border, arrow tip or label.
- Keep x+w <= 1 and y+h <= 1. If unsure of any edge, ENLARGE the box — a generous crop is usable, an amputated figure is not.
- Case 3 whole-question box example: {"x":0.02,"y":0.02,"w":0.96,"h":0.55}; full-page figure: {"x":0,"y":0,"w":1,"h":1}.
- imageRef/cropBox are plain strings and numbers — no LaTeX escaping applies to them.`;

function _gemIdKey(key) {
    return String(key).replace(/[^a-z0-9_-]/gi, '_');
}

// ==================== PDF.JS LOADER & MULTI-PAGE AUTO-CROP ====================
let _pdfjsLibPromise = null;
async function _loadPdfJs() {
    if (_pdfjsLibPromise) return _pdfjsLibPromise;
    _pdfjsLibPromise = (async () => {
        const localUrl = new URL('./vendor/pdfjs/pdf.min.mjs', import.meta.url).href;
        const localWorkerUrl = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
        const cdnUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/legacy/build/pdf.min.mjs';
        const cdnWorkerUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/legacy/build/pdf.worker.min.mjs';
        let mod = null;
        let workerSrc = localWorkerUrl;
        try {
            mod = await import(localUrl);
        } catch (localErr) {
            console.warn('[pdfjs] local vendor load failed, trying CDN:', localErr);
            mod = await import(cdnUrl);
            workerSrc = cdnWorkerUrl;
        }
        if (mod && mod.GlobalWorkerOptions) {
            mod.GlobalWorkerOptions.workerSrc = workerSrc;
        }
        return mod;
    })().catch((err) => {
        _pdfjsLibPromise = null;
        throw err;
    });
    return _pdfjsLibPromise;
}

/**
 * Extract a 1-based (or 0-based) page number from a dump tag such as
 * "p2", "page 3", "page_4", "a1", "s2", "img5", or "7". Returns null when
 * no unambiguous page index is embedded.
 */
function _extractPdfPageNum(tag) {
    const s = String(tag == null ? '' : tag).trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const m = s.match(/^(?:a|p|pg|page|pdf|s|img|image|fig|figure|slide|sheet)[\s_#-]*(\d+)$/i);
    if (m) return parseInt(m[1], 10);
    const m2 = s.match(/[\s_#-](\d+)$/);
    if (m2) return parseInt(m2[1], 10);
    return null;
}

/**
 * Map distinct dump tags to 1-based PDF page numbers.
 * Honors explicit page numbers embedded in tags (e.g. a1→1, p4→4, page_2→2),
 * auto-shifts pure 0-based tags (0..N-1 → 1..N), and falls back to positional
 * order for unnumbered tags.
 */
function _mapGemTagsToPdfPages(tags, numPages) {
    const map = {};
    const warnings = [];
    if (!tags || !tags.length || numPages < 1) return { map, warnings };

    const parsed = tags.map((tag) => ({
        tag,
        key: _normGemTag(tag),
        num: _extractPdfPageNum(tag),
    }));

    const numericOnly = parsed.filter((p) => p.num !== null);
    const allZeroIndexed = numericOnly.length === parsed.length
        && numericOnly.length > 0
        && Math.min(...numericOnly.map((p) => p.num)) === 0
        && Math.max(...numericOnly.map((p) => p.num)) < numPages;

    let fallbackIdx = 0;
    for (const entry of parsed) {
        let pageNum = entry.num;
        if (pageNum !== null && allZeroIndexed) pageNum += 1;
        if (pageNum !== null && pageNum >= 1 && pageNum <= numPages) {
            map[entry.key] = pageNum;
        } else {
            const clamped = Math.min(fallbackIdx + 1, numPages);
            map[entry.key] = clamped;
            if (pageNum !== null && pageNum > numPages) {
                warnings.push(`Tag "${entry.tag}" asked for page ${pageNum} (PDF has ${numPages} page${numPages !== 1 ? 's' : ''}) — mapped to page ${clamped}.`);
            }
            fallbackIdx++;
        }
    }
    return { map, warnings };
}

/**
 * Render all pages of a PDF File into crisp in-memory data URLs.
 * Caps max pixel dimension (~2200px) so iPadOS Safari never hits canvas RAM limits.
 */
async function _renderPdfToPages(file, onProgress) {
    const pdfjsLib = await _loadPdfJs();
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
        useSystemFonts: true,
    });
    const pdf = await loadingTask.promise;
    const numPages = pdf.numPages || 0;
    const pages = [];
    try {
        for (let pageNum = 1; pageNum <= numPages; pageNum++) {
            const page = await pdf.getPage(pageNum);
            const vp1 = page.getViewport({ scale: 1 });
            const maxDim = Math.max(vp1.width, vp1.height) || 1;
            const scale = Math.min(1.75, 1800 / maxDim);
            const viewport = page.getViewport({ scale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({ canvasContext: ctx, viewport }).promise;
            // JPEG @ 0.93 over white backing is ~10x faster to encode/decode and
            // ~6x lighter in RAM than full-page PNG while keeping diagrams razor-sharp.
            const dataUrl = canvas.toDataURL('image/jpeg', 0.93);
            const width = canvas.width;
            const height = canvas.height;
            // Release backing bitmap immediately to keep memory lean on mobile/iPad.
            canvas.width = 0;
            canvas.height = 0;
            try { page.cleanup(); } catch (_) {}

            pages.push({ pageNum, dataUrl, width, height });
            if (typeof onProgress === 'function') onProgress(pageNum, numPages);
        }
    } finally {
        // Non-blocking teardown: pdf.destroy() in PDF.js v4 can wait on worker
        // shutdown after the final page has already been exported to data URLs.
        try { Promise.resolve(pdf.destroy()).catch(() => {}); } catch (_) {}
    }
    return pages;
}

let _gemPdfDropBound = false;

/**
 * Switch the Diagram Source modal between the two options:
 *   'choose' — show the two option cards prominently
 *   'images' — show the familiar per-tag photo upload slots
 *   'pdf'    — show the PDF upload dropzone & page-mapping status
 */
function selectGemMapSourceMode(mode) {
    _gemMapSourceMode = mode === 'images' || mode === 'pdf' ? mode : 'choose';
    const imgCard = document.getElementById('gem-choice-images');
    const pdfCard = document.getElementById('gem-choice-pdf');
    const imgSec = document.getElementById('gem-images-section');
    const pdfSec = document.getElementById('gem-pdf-section');
    const applyBtn = document.getElementById('btn-gem-apply-crops');

    if (imgCard) imgCard.classList.toggle('active', _gemMapSourceMode === 'images');
    if (pdfCard) pdfCard.classList.toggle('active', _gemMapSourceMode === 'pdf');
    if (imgSec) imgSec.style.display = _gemMapSourceMode === 'images' ? 'block' : 'none';
    if (pdfSec) pdfSec.style.display = _gemMapSourceMode === 'pdf' ? 'block' : 'none';
    if (applyBtn) {
        const hasAnySources = Object.keys(_gemImageSources || {}).length > 0;
        applyBtn.style.display = (_gemMapSourceMode === 'images' || (_gemMapSourceMode === 'pdf' && hasAnySources))
            ? 'inline-block'
            : 'none';
    }
}

/**
 * Handle a PDF upload from either #gem-image-map-modal or #preview-modal:
 * renders ALL pages of the PDF, maps every referenced tag to its page,
 * auto-crops every diagram / option image / solution image across all pages,
 * and opens the Review screen (#preview-modal).
 */
async function handleGemPdfFileSelect(inputOrFile) {
    const file = (inputOrFile && inputOrFile.files) ? inputOrFile.files[0] : inputOrFile;
    if (inputOrFile && inputOrFile.tagName === 'INPUT') {
        try { inputOrFile.value = ''; } catch (_) {}
    }
    if (!file) return;
    const isPdf = (file.type && file.type.toLowerCase().includes('pdf'))
        || /\.pdf$/i.test(file.name || '');
    if (!isPdf) {
        alert('Please select a valid .pdf file.');
        return;
    }

    selectGemMapSourceMode('pdf');
    const progWrap = document.getElementById('gem-pdf-progress-wrap');
    const progFill = document.getElementById('gem-pdf-progress-fill');
    const progText = document.getElementById('gem-pdf-progress-text');
    const summaryEl = document.getElementById('gem-pdf-summary');
    const statusEl = document.getElementById('gem-image-map-status');
    if (progWrap) progWrap.style.display = 'block';
    if (progFill) progFill.style.width = '4%';
    if (progText) progText.textContent = `Opening ${file.name}…`;
    if (summaryEl) summaryEl.style.display = 'none';

    showLoading(`Loading PDF (${file.name})…`);
    try {
        const pages = await _renderPdfToPages(file, (cur, total) => {
            const pct = Math.round((cur / Math.max(1, total)) * 100);
            if (progFill) progFill.style.width = pct + '%';
            if (progText) progText.textContent = `Rendering page ${cur} of ${total}…`;
            showLoading(`Rendering PDF page ${cur} of ${total}…`);
        });
        if (!pages.length) {
            throw new Error('This PDF has no renderable pages.');
        }

        _gemPdfPages = pages;
        _gemPdfName = file.name || 'document.pdf';

        const items = AppState.extractedItems || [];
        const tags = _collectGemImageTags(items);
        const { map, warnings } = _mapGemTagsToPdfPages(tags, pages.length);

        tags.forEach((tag) => {
            const key = _normGemTag(tag);
            const pageNum = map[key];
            const pageObj = pages[pageNum - 1];
            if (pageObj) {
                _gemImageSources[key] = pageObj.dataUrl;
                _gemSourceMeta[key] = {
                    type: 'pdf',
                    fileName: _gemPdfName,
                    pageNum: pageObj.pageNum,
                    totalPages: pages.length,
                };
            }
        });

        if (progWrap) progWrap.style.display = 'none';
        if (summaryEl) {
            const mappingSummary = tags.length
                ? tags.map((t) => `<b>${escapeHtml(t)}</b> → p.${map[_normGemTag(t)]}`).join(' · ')
                : 'No imageRef tags in JSON — you can crop from any PDF page on the review screen.';
            summaryEl.innerHTML =
                `✔ Loaded <b>${escapeHtml(_gemPdfName)}</b> (${pages.length} page${pages.length !== 1 ? 's' : ''}).<br>` +
                `<span style="opacity:0.9">${mappingSummary}</span>` +
                (warnings.length ? `<br><span style="color:#fbbf24">${escapeHtml(warnings.join(' '))}</span>` : '');
            summaryEl.style.display = 'block';
        }
        const dropTitle = document.getElementById('gem-pdf-drop-title');
        if (dropTitle) dropTitle.textContent = `✔ ${_gemPdfName} (${pages.length} pages) — click to replace`;

        hideLoading();

        if (tags.length) {
            // Auto-crop from ALL mapped PDF pages immediately and proceed to Review.
            await applyGemImageCrops({ autoAdvanceMs: 450 });
        } else {
            forceHideModal('gem-image-map-modal');
            (window.__jmaxAppToast || alert)(`📄 Loaded ${pages.length} PDF page${pages.length !== 1 ? 's' : ''} — click "Crop from PDF" on any question to bind diagrams.`);
            showPreviewModal();
        }
    } catch (err) {
        console.error('[gem-pdf] failed to process PDF:', err);
        hideLoading();
        if (progWrap) progWrap.style.display = 'none';
        if (statusEl) {
            statusEl.textContent = `PDF error: ${err.message || err}`;
            statusEl.className = 'gem-map-status gem-map-status-warn';
        } else {
            alert(`Could not read PDF: ${err.message || err}`);
        }
    }
}

/**
 * Open the 🗺 Diagram Source / Gem Diagram Map modal. Presents two clear
 * options right after JSON upload/paste — Choose Images (usual per-tag photo
 * uploads) OR Upload PDF (renders & auto-crops from all pages).
 */
function openGemImageMappingModal() {
    const items = AppState.extractedItems || [];
    const tags = _collectGemImageTags(items);
    const body = document.getElementById('gem-image-map-body');
    const intro = document.getElementById('gem-map-intro');
    if (!body) return;

    if (!tags.length) {
        showPreviewModal();
        return;
    }

    if (intro) {
        intro.innerHTML =
            `The dump references <b>${tags.length}</b> source page${tags.length !== 1 ? 's' : ''}/image${tags.length !== 1 ? 's' : ''}: ` +
            `<b>${escapeHtml(tags.join(', '))}</b>. Choose whether to upload individual diagram photos as usual or upload a PDF to auto-crop from all pages.`;
    }
    const imgDesc = document.getElementById('gem-choice-images-desc');
    if (imgDesc) {
        imgDesc.textContent = `Upload ${tags.length} tagged photo${tags.length !== 1 ? 's' : ''} (${tags.slice(0, 4).join(', ')}${tags.length > 4 ? '…' : ''}) as usual`;
    }
    const pdfDesc = document.getElementById('gem-choice-pdf-desc');
    if (pdfDesc) {
        pdfDesc.textContent = _gemPdfPages.length
            ? `Loaded: ${_gemPdfName} (${_gemPdfPages.length} pages) — click to replace`
            : 'Render all pages & auto-crop every diagram automatically';
    }

    // tag (normalized) -> { indices, kinds }
    const tagInfo = new Map();
    items.forEach((it, idx) => {
        for (const entry of _gemTagEntries(it)) {
            const key = _normGemTag(entry.tag);
            if (!tagInfo.has(key)) tagInfo.set(key, { indices: [], kinds: new Set() });
            const info = tagInfo.get(key);
            if (!info.indices.includes(idx)) info.indices.push(idx);
            info.kinds.add(entry.kind);
        }
    });

    body.innerHTML = '';
    tags.forEach(tag => {
        const key = _normGemTag(tag);
        const idKey = _gemIdKey(key);
        const info = tagInfo.get(key) || { indices: [], kinds: new Set() };
        const idxs = info.indices;
        const qLabels = idxs.map(i => '#' + (i + 1)).join(', ');
        const kindLabel = ['diagram', 'option', 'solution']
            .filter(k => info.kinds.has(k))
            .map(k => k === 'option' ? 'option images' : k + 's')
            .join(' + ');

        const row = document.createElement('div');
        row.className = 'gem-map-row';
        row.innerHTML = `
            <div class="gem-map-tagchip" title="Crops referencing this image: ${escapeAttribute(qLabels)}">${escapeHtml(tag)}</div>
            <div class="gem-map-upload">
                <label class="file-upload-label compact-upload" for="gem-img-${idKey}" style="margin:0;">
                    <span class="file-icon">🖼️</span>
                    <span class="file-text">Upload image tagged <b>${escapeHtml(tag)}</b></span>
                </label>
                <input type="file" id="gem-img-${idKey}" accept="image/*" style="display:none">
                <span class="file-selected-text" id="gem-img-name-${idKey}">No file yet — ${idxs.length} question${idxs.length !== 1 ? 's' : ''} reference${idxs.length !== 1 ? '' : 's'} this image (${escapeHtml(kindLabel)})</span>
            </div>
            <div class="gem-map-preview" id="gem-map-preview-${idKey}" style="display:none">
                <canvas id="gem-map-canvas-${idKey}" class="gem-map-preview-canvas"></canvas>
                <small class="gem-map-preview-caption">Boxes = every crop region · <b>Q#</b> diagram · <b>·A</b> option · <b>·SOL</b> solution.</small>
            </div>`;
        body.appendChild(row);

        const input = row.querySelector('input[type=file]');
        input.addEventListener('change', (e) => handleGemImageFileSelect(tag, e.target));

        // Reopened map: re-surface an upload that is still in the session store
        // (so the user sees what's already locked instead of a blank tile).
        if (_gemImageSources[key]) {
            const nameEl = row.querySelector('.file-selected-text');
            if (nameEl) {
                const meta = _gemSourceMeta[key];
                nameEl.textContent = meta && meta.type === 'pdf'
                    ? `✔ Mapped from PDF Page ${meta.pageNum} (${meta.fileName})`
                    : '✔ Locked (kept in session)';
                nameEl.style.color = 'var(--glow-green)';
            }
            _drawGemBboxOverlay(tag);
        }
    });

    // Wire drag-and-drop onto PDF dropzone and PDF option card once.
    if (!_gemPdfDropBound) {
        _gemPdfDropBound = true;
        ['gem-pdf-dropzone', 'gem-choice-pdf'].forEach((elId) => {
            const el = document.getElementById(elId);
            if (!el) return;
            el.addEventListener('dragover', (e) => {
                e.preventDefault();
                el.classList.add('dragover');
            });
            el.addEventListener('dragleave', () => el.classList.remove('dragover'));
            el.addEventListener('drop', (e) => {
                e.preventDefault();
                el.classList.remove('dragover');
                const dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (dropped) handleGemPdfFileSelect(dropped);
            });
        });
    }

    // Reset PDF progress UI when reopening cleanly.
    const progWrap = document.getElementById('gem-pdf-progress-wrap');
    if (progWrap) progWrap.style.display = 'none';
    const summaryEl = document.getElementById('gem-pdf-summary');
    if (summaryEl && !_gemPdfPages.length) summaryEl.style.display = 'none';
    const dropTitle = document.getElementById('gem-pdf-drop-title');
    if (dropTitle) {
        dropTitle.textContent = _gemPdfPages.length
            ? `✔ ${_gemPdfName} (${_gemPdfPages.length} pages) — click or drop to replace`
            : 'Tap to select a PDF — or drag & drop here';
    }

    // Show the two-option chooser on fresh dumps; restore active mode on reopen.
    selectGemMapSourceMode(_gemMapSourceMode);

    // ── Modal-stacking fix: #gem-image-map-modal sits EARLIER in the DOM than
    // #preview-modal, so with equal .modal-overlay z-index the preview would
    // paint OVER the freshly opened map (the reopen button lives inside the
    // preview). Dismiss the preview synchronously first — the map always hands
    // back to showPreviewModal() anyway (mirrors triggerSurgicalDiagramUpload).
    forceHideModal('preview-modal');

    const instEl = document.getElementById('gem-map-instruction-text');
    if (instEl) instEl.textContent = GEM_MAP_INSTRUCTION_BLOCK;

    const status = document.getElementById('gem-image-map-status');
    if (status) {
        status.textContent = '';
        status.className = 'gem-map-status';
    }

    openModal('gem-image-map-modal');
}

/**
 * File-picker change handler per tag: stores the base64 source image and
 * draws the crop-region overlay so the user can verify the coordinates.
 */
async function handleGemImageFileSelect(tag, input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    const key = _normGemTag(tag);
    const idKey = _gemIdKey(key);
    try {
        const b64 = await readFileAsBase64(file);
        _gemImageSources[key] = b64;
        _gemSourceMeta[key] = { type: 'image', fileName: file.name || tag };
        const nameEl = document.getElementById('gem-img-name-' + idKey);
        if (nameEl) {
            nameEl.textContent = '✔ Locked: ' + file.name;
            nameEl.style.color = 'var(--glow-green)';
        }
        _drawGemBboxOverlay(tag);
    } catch (e) {
        console.error('[gem-map] failed to read image for tag ' + tag + ':', e);
    }
}

/**
 * Render the uploaded source image on a canvas and overlay every crop region
 * the dump references for this tag, labelled with the question numbers.
 */
function _drawGemBboxOverlay(tag) {
    const key = _normGemTag(tag);
    const idKey = _gemIdKey(key);
    const src = _gemImageSources[key];
    const canvas = document.getElementById('gem-map-canvas-' + idKey);
    const preview = document.getElementById('gem-map-preview-' + idKey);
    if (!canvas || !src) return;

    const img = new Image();
    img.onload = () => {
        const MAX_W = 340;
        const MAX_H = 480;   // cap the canvas height too — tall screenshots
        const scale = Math.min(1, MAX_W / img.width, MAX_H / img.height);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const items = AppState.extractedItems || [];
        const KIND_COLORS = { diagram: '#22d3ee', option: '#facc15', solution: '#e879f9' };
        items.forEach((it, idx) => {
            for (const entry of _gemTagEntries(it)) {
                if (_normGemTag(entry.tag) !== key) continue;
                const nb = _resolveGemBbox(entry.bbox, img.width, img.height);
                if (!nb) continue;
                const color = KIND_COLORS[entry.kind] || '#22d3ee';
                const rx = nb.x * canvas.width, ry = nb.y * canvas.height;
                const rw = nb.w * canvas.width, rh = nb.h * canvas.height;
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.strokeRect(rx, ry, rw, rh);
                ctx.fillStyle = color;
                ctx.font = 'bold 11px sans-serif';
                const label = '#' + (idx + 1) + (entry.kind === 'option' ? '·' + entry.opt : entry.kind === 'solution' ? '·SOL' : '');
                ctx.fillText(label, rx + 3, ry + 14);
            }
        });
        if (preview) preview.style.display = 'block';
    };
    img.onerror = () => { /* corrupt source — leave the tile empty */ };
    img.src = src;
}

/**
 * The "enter" step: crop every referenced diagram from its uploaded tagged
 * image or rendered PDF page using the dump's coordinates, bind each crop and
 * preserve its source page + resolved cropBox so the Review screen's Edit
 * button can reopen the exact same page with the exact same box pre-selected.
 */
async function applyGemImageCrops(opts = {}) {
    const items = AppState.extractedItems || [];
    // Every (item, tagged-image-ref) pair is a crop job — diagrams, per-option
    // images and the solution image all flow through the same map.
    const jobs = [];
    items.forEach((it) => { for (const entry of _gemTagEntries(it)) jobs.push({ it, entry }); });
    const status = document.getElementById('gem-image-map-status');
    if (!jobs.length) {
        skipGemImageMapping();
        return;
    }

    showLoading('Auto-cropping diagrams, option images and solution images...');
    const imgCache = {};
    const cropFromDecodedImg = (img, nb) => {
        const sx = nb.x * img.width;
        const sy = nb.y * img.height;
        const sw = Math.max(1, Math.round(nb.w * img.width));
        const sh = Math.max(1, Math.round(nb.h * img.height));
        const canvas = document.createElement('canvas');
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        const out = canvas.toDataURL('image/png');
        canvas.width = 0;
        canvas.height = 0;
        return out;
    };
    const counts = { diagram: 0, option: 0, solution: 0 };
    const totals = { diagram: 0, option: 0, solution: 0 };
    let failed = 0;
    const missingTags = [];
    const assignCrop = (it, entry, crop, resolvedBbox, key) => {
        const meta = _gemSourceMeta[key];
        const pdfPage = meta && meta.type === 'pdf' ? meta.pageNum : null;
        if (entry.kind === 'diagram') {
            it.diagramImageUrl = crop;
            it._gemAutoMapped = true;
            it._diagramSourceTag = entry.tag;
            it._diagramCropBbox = { ...resolvedBbox };
            if (pdfPage) it._diagramPdfPage = pdfPage;
            else delete it._diagramPdfPage;
        } else if (entry.kind === 'option') {
            it.optionImageUrls = it.optionImageUrls || {};
            it.optionImageUrls[entry.opt] = crop;
            it._optionCropMeta = it._optionCropMeta || {};
            it._optionCropMeta[entry.opt] = {
                tag: entry.tag,
                bbox: { ...resolvedBbox },
                pdfPage,
            };
        } else {
            it.solutionImageUrl = crop;
            it._solutionCropMeta = {
                tag: entry.tag,
                bbox: { ...resolvedBbox },
                pdfPage,
            };
        }
    };
    try {
        for (const { it, entry } of jobs) {
            totals[entry.kind]++;
            const key = _normGemTag(entry.tag);
            const src = _gemImageSources[key];
            if (!src) {
                if (!missingTags.includes(entry.tag)) missingTags.push(entry.tag);
                continue;
            }
            if (!(key in imgCache)) {
                imgCache[key] = await new Promise(res => {
                    const img = new Image();
                    img.onload = () => res(img);
                    img.onerror = () => res(null);
                    img.src = src;
                });
            }
            const img = imgCache[key];
            if (!img) { failed++; continue; }
            const nb = _resolveGemBbox(entry.bbox, img.width, img.height);
            if (!nb) { failed++; continue; }
            const crop = cropFromDecodedImg(img, nb);
            if (crop) {
                assignCrop(it, entry, crop, nb, key);
                counts[entry.kind]++;
            } else {
                failed++;
            }
        }
    } catch (e) {
        console.error('[gem-map] applyGemImageCrops failed:', e);
        failed = jobs.length - (counts.diagram + counts.option + counts.solution);
    } finally {
        hideLoading();
    }

    const parts = [
        `✓ Auto-mapped ${counts.diagram}/${totals.diagram} diagram${totals.diagram !== 1 ? 's' : ''}`,
        `${counts.option}/${totals.option} option image${totals.option !== 1 ? 's' : ''}`,
        `${counts.solution}/${totals.solution} solution image${totals.solution !== 1 ? 's' : ''}.`,
    ];
    if (missingTags.length) parts.push(`Missing upload${missingTags.length !== 1 ? 's' : ''}: ${missingTags.join(', ')}.`);
    if (failed) parts.push(`${failed} crop${failed !== 1 ? 's' : ''} had missing/invalid coords — click Edit / Crop on the review screen to adjust.`);
    if (status) {
        status.textContent = parts.join(' ');
        status.className = 'gem-map-status ' + (missingTags.length || failed ? 'gem-map-status-warn' : 'gem-map-status-ok');
    }
    const delayMs = typeof opts.autoAdvanceMs === 'number' ? opts.autoAdvanceMs : 900;
    setTimeout(() => {
        forceHideModal('gem-image-map-modal');
        showPreviewModal();
    }, delayMs);
}

function skipGemImageMapping() {
    forceHideModal('gem-image-map-modal');
    showPreviewModal();
}

// ==================== INTERACTIVE ADJUST-CROP EDITOR (REVIEW SCREEN) ====================
// Opens from the Review screen's "✏️ Edit" button on the exact same source page
// (PDF page or uploaded photo) with the exact same crop box already selected,
// allowing drag on corners, edges, interior (move), or exterior (redraw).
let _adjustCropState = null;

function _clampAdjustBbox(b) {
    const MIN_SIZE = 0.015;
    let x = Math.max(0, Math.min(1 - MIN_SIZE, b.x));
    let y = Math.max(0, Math.min(1 - MIN_SIZE, b.y));
    let w = Math.max(MIN_SIZE, Math.min(1 - x, b.w));
    let h = Math.max(MIN_SIZE, Math.min(1 - y, b.h));
    return { x, y, w, h };
}

function _computeAdjustCanvasSize(img) {
    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const stage = document.getElementById('adjust-crop-stage');
    const maxW = Math.max(260, Math.min(960, (stage ? stage.clientWidth - 24 : 0) || (window.innerWidth * 0.88)));
    const maxH = Math.max(220, Math.min(window.innerHeight * 0.62, 640));
    const scale = Math.min(maxW / natW, maxH / natH, 1.5);
    return {
        w: Math.max(1, Math.round(natW * scale)),
        h: Math.max(1, Math.round(natH * scale)),
    };
}

function _hitTestAdjustHandle(state, px, py) {
    const { displayW, displayH, bbox } = state;
    const rx = bbox.x * displayW;
    const ry = bbox.y * displayH;
    const rw = bbox.w * displayW;
    const rh = bbox.h * displayH;
    const rx2 = rx + rw;
    const ry2 = ry + rh;
    const mx = rx + rw / 2;
    const my = ry + rh / 2;
    const R = 18; // generous touch + mouse hit radius (CSS px)

    const near = (ax, ay) => Math.hypot(px - ax, py - ay) <= R;
    if (near(rx, ry)) return 'nw';
    if (near(rx2, ry)) return 'ne';
    if (near(rx, ry2)) return 'sw';
    if (near(rx2, ry2)) return 'se';

    // Edge midpoint handles + whole edge rails
    const EDGE_BAND = 12;
    if (near(mx, ry) || (px >= rx + R * 0.5 && px <= rx2 - R * 0.5 && Math.abs(py - ry) <= EDGE_BAND)) return 'n';
    if (near(mx, ry2) || (px >= rx + R * 0.5 && px <= rx2 - R * 0.5 && Math.abs(py - ry2) <= EDGE_BAND)) return 's';
    if (near(rx, my) || (py >= ry + R * 0.5 && py <= ry2 - R * 0.5 && Math.abs(px - rx) <= EDGE_BAND)) return 'w';
    if (near(rx2, my) || (py >= ry + R * 0.5 && py <= ry2 - R * 0.5 && Math.abs(px - rx2) <= EDGE_BAND)) return 'e';

    if (px >= rx && px <= rx2 && py >= ry && py <= ry2) return 'move';
    return 'redraw';
}

function _cursorForAdjustMode(mode) {
    switch (mode) {
        case 'nw': case 'se': return 'nwse-resize';
        case 'ne': case 'sw': return 'nesw-resize';
        case 'n':  case 's':  return 'ns-resize';
        case 'w':  case 'e':  return 'ew-resize';
        case 'move': return 'move';
        default: return 'crosshair';
    }
}

function _renderAdjustCropCanvas() {
    const st = _adjustCropState;
    if (!st || !st.img || !st.canvas) return;
    const { canvas, img, displayW, displayH, dpr, bbox } = st;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, displayW, displayH);

    // 1. Draw full page image
    ctx.drawImage(img, 0, 0, displayW, displayH);

    const rx = bbox.x * displayW;
    const ry = bbox.y * displayH;
    const rw = bbox.w * displayW;
    const rh = bbox.h * displayH;

    // 2. Dim outside the crop box so leaked edges stand out immediately
    ctx.fillStyle = 'rgba(6, 7, 10, 0.58)';
    ctx.fillRect(0, 0, displayW, Math.max(0, ry));
    ctx.fillRect(0, ry + rh, displayW, Math.max(0, displayH - (ry + rh)));
    ctx.fillRect(0, ry, Math.max(0, rx), rh);
    ctx.fillRect(rx + rw, ry, Math.max(0, displayW - (rx + rw)), rh);

    // 3. Subtle alignment thirds grid while actively dragging
    if (st.drag) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rx + rw / 3, ry); ctx.lineTo(rx + rw / 3, ry + rh);
        ctx.moveTo(rx + (2 * rw) / 3, ry); ctx.lineTo(rx + (2 * rw) / 3, ry + rh);
        ctx.moveTo(rx, ry + rh / 3); ctx.lineTo(rx + rw, ry + rh / 3);
        ctx.moveTo(rx, ry + (2 * rh) / 3); ctx.lineTo(rx + rw, ry + (2 * rh) / 3);
        ctx.stroke();
    }

    // 4. Selection border (crisp dual stroke for visibility on both white & dark pages)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    // 5. Corner circular handles
    const corners = [
        [rx, ry],
        [rx + rw, ry],
        [rx, ry + rh],
        [rx + rw, ry + rh],
    ];
    corners.forEach(([cx, cy]) => {
        ctx.beginPath();
        ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f97316';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
    });

    // 6. Edge midpoint pill handles (for easy single-side trim)
    const drawEdgePill = (cx, cy, horiz) => {
        const pw = horiz ? 18 : 6;
        const ph = horiz ? 6 : 18;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 3);
        } else {
            ctx.rect(cx - pw / 2, cy - ph / 2, pw, ph);
        }
        ctx.fill();
        ctx.stroke();
    };
    if (rw >= 36) {
        drawEdgePill(rx + rw / 2, ry, true);
        drawEdgePill(rx + rw / 2, ry + rh, true);
    }
    if (rh >= 36) {
        drawEdgePill(rx, ry + rh / 2, false);
        drawEdgePill(rx + rw, ry + rh / 2, false);
    }

    ctx.restore();
    _updateAdjustCropLivePreview();
}

function _updateAdjustCropLivePreview() {
    const st = _adjustCropState;
    if (!st || !st.img) return;
    const prevCanvas = document.getElementById('adjust-crop-live-preview');
    const dimsEl = document.getElementById('adjust-crop-dims');
    const natW = st.img.naturalWidth || st.img.width || 1;
    const natH = st.img.naturalHeight || st.img.height || 1;
    const sx = st.bbox.x * natW;
    const sy = st.bbox.y * natH;
    const sw = Math.max(1, st.bbox.w * natW);
    const sh = Math.max(1, st.bbox.h * natH);

    if (dimsEl) {
        dimsEl.textContent = `${Math.round(sw)} × ${Math.round(sh)} px`;
    }
    if (!prevCanvas) return;
    const pctx = prevCanvas.getContext('2d');
    if (!pctx) return;
    const pw = prevCanvas.width;
    const ph = prevCanvas.height;
    pctx.fillStyle = '#ffffff';
    pctx.fillRect(0, 0, pw, ph);
    const fit = Math.min(pw / sw, ph / sh);
    const dw = sw * fit;
    const dh = sh * fit;
    pctx.drawImage(st.img, sx, sy, sw, sh, (pw - dw) / 2, (ph - dh) / 2, dw, dh);
}

function _loadAdjustCropImage(dataUrl) {
    const st = _adjustCropState;
    if (!st || !dataUrl) return;
    st.sourceDataUrl = dataUrl;
    const img = new Image();
    img.onload = () => {
        if (_adjustCropState !== st) return;
        st.img = img;
        // Resolve the initial bbox against real image pixels once on load if needed.
        if (st.pendingRawBbox) {
            const resolved = _resolveGemBbox(st.pendingRawBbox, img.naturalWidth, img.naturalHeight);
            st.bbox = resolved ? _clampAdjustBbox(resolved) : { x: 0.12, y: 0.15, w: 0.76, h: 0.38 };
            st.initialBbox = { ...st.bbox };
            st.pendingRawBbox = null;
        }
        const size = _computeAdjustCanvasSize(img);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        st.displayW = size.w;
        st.displayH = size.h;
        st.dpr = dpr;
        st.canvas.width = Math.max(1, Math.round(size.w * dpr));
        st.canvas.height = Math.max(1, Math.round(size.h * dpr));
        st.canvas.style.width = size.w + 'px';
        st.canvas.style.height = size.h + 'px';
        _renderAdjustCropCanvas();
    };
    img.onerror = () => {
        alert('Could not decode source page image for editing.');
        closeAdjustCropModal();
    };
    img.src = dataUrl;
}

function _syncAdjustCropHeader() {
    const st = _adjustCropState;
    if (!st) return;
    const titleEl = document.getElementById('adjust-crop-title');
    const badgeEl = document.getElementById('adjust-crop-source-badge');
    const pageNav = document.getElementById('adjust-crop-page-nav');
    const pageLabel = document.getElementById('adjust-crop-page-label');
    const prevBtn = document.getElementById('adjust-crop-prev-page');
    const nextBtn = document.getElementById('adjust-crop-next-page');

    const kindLabel = st.kind === 'option'
        ? `Option ${st.optKey}`
        : st.kind === 'solution'
            ? 'Solution Diagram'
            : 'Diagram';
    if (titleEl) titleEl.textContent = `✏️ Adjust ${kindLabel} — Q${st.idx + 1}`;
    if (badgeEl) {
        if (st.pdfPage) {
            badgeEl.textContent = (st.tag ? `${st.tag} · ` : '') + `Page ${st.pdfPage}`;
        } else if (st.tag) {
            badgeEl.textContent = `Source: ${st.tag}`;
        } else {
            badgeEl.textContent = 'Uploaded photo';
        }
    }
    const totalPdfPages = Array.isArray(_gemPdfPages) ? _gemPdfPages.length : 0;
    if (pageNav) {
        if (totalPdfPages > 1 && st.pdfPage) {
            pageNav.style.display = 'inline-flex';
            if (pageLabel) pageLabel.textContent = `Page ${st.pdfPage} / ${totalPdfPages}`;
            if (prevBtn) prevBtn.disabled = st.pdfPage <= 1;
            if (nextBtn) nextBtn.disabled = st.pdfPage >= totalPdfPages;
        } else {
            pageNav.style.display = 'none';
        }
    }
}

function _bindAdjustCropListeners(canvas) {
    const getPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
            y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
        };
    };

    const onPointerDown = (e) => {
        const st = _adjustCropState;
        if (!st || !st.img) return;
        e.preventDefault();
        const pos = getPos(e);
        const mode = _hitTestAdjustHandle(st, pos.x, pos.y);
        st.drag = {
            mode,
            pointerId: e.pointerId,
            startPx: pos.x,
            startPy: pos.y,
            startBbox: { ...st.bbox },
        };
        if (mode === 'redraw') {
            const nx = pos.x / st.displayW;
            const ny = pos.y / st.displayH;
            st.bbox = _clampAdjustBbox({ x: nx, y: ny, w: 0.015, h: 0.015 });
        }
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        canvas.style.cursor = _cursorForAdjustMode(mode);
        _renderAdjustCropCanvas();
    };

    const onPointerMove = (e) => {
        const st = _adjustCropState;
        if (!st || !st.img) return;
        const pos = getPos(e);
        if (!st.drag) {
            canvas.style.cursor = _cursorForAdjustMode(_hitTestAdjustHandle(st, pos.x, pos.y));
            return;
        }
        e.preventDefault();
        const { mode, startPx, startPy, startBbox } = st.drag;
        const dx = (pos.x - startPx) / st.displayW;
        const dy = (pos.y - startPy) / st.displayH;
        const MIN = 0.02;

        let x1 = startBbox.x;
        let y1 = startBbox.y;
        let x2 = startBbox.x + startBbox.w;
        let y2 = startBbox.y + startBbox.h;

        if (mode === 'move') {
            const w = startBbox.w;
            const h = startBbox.h;
            const nx = Math.max(0, Math.min(1 - w, startBbox.x + dx));
            const ny = Math.max(0, Math.min(1 - h, startBbox.y + dy));
            st.bbox = { x: nx, y: ny, w, h };
        } else if (mode === 'redraw') {
            const sx = startPx / st.displayW;
            const sy = startPy / st.displayH;
            const ex = pos.x / st.displayW;
            const ey = pos.y / st.displayH;
            const rx = Math.min(sx, ex);
            const ry = Math.min(sy, ey);
            const rw = Math.max(MIN, Math.abs(ex - sx));
            const rh = Math.max(MIN, Math.abs(ey - sy));
            st.bbox = _clampAdjustBbox({ x: rx, y: ry, w: rw, h: rh });
        } else {
            if (mode.includes('w')) x1 = Math.max(0, Math.min(x2 - MIN, x1 + dx));
            if (mode.includes('e')) x2 = Math.min(1, Math.max(x1 + MIN, x2 + dx));
            if (mode.includes('n')) y1 = Math.max(0, Math.min(y2 - MIN, y1 + dy));
            if (mode.includes('s')) y2 = Math.min(1, Math.max(y1 + MIN, y2 + dy));
            st.bbox = _clampAdjustBbox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
        }
        _renderAdjustCropCanvas();
    };

    const onPointerUp = (e) => {
        const st = _adjustCropState;
        if (!st || !st.drag) return;
        try { canvas.releasePointerCapture(st.drag.pointerId); } catch (_) {}
        st.drag = null;
        _renderAdjustCropCanvas();
    };

    const onKeyDown = (e) => {
        if (!_adjustCropState) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeAdjustCropModal();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            applyAdjustCrop();
        }
    };

    const onResize = () => {
        const st = _adjustCropState;
        if (!st || !st.img || !st.canvas) return;
        const size = _computeAdjustCanvasSize(st.img);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        st.displayW = size.w;
        st.displayH = size.h;
        st.dpr = dpr;
        st.canvas.width = Math.max(1, Math.round(size.w * dpr));
        st.canvas.height = Math.max(1, Math.round(size.h * dpr));
        st.canvas.style.width = size.w + 'px';
        st.canvas.style.height = size.h + 'px';
        _renderAdjustCropCanvas();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);

    return () => {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', onResize);
    };
}

/**
 * Open the interactive Adjust Crop editor for a question's diagram, option
 * image, or solution image on the Review screen. Reopens the exact same page
 * with the exact same crop box already selected so the user can tighten any
 * leaking edges and click "✓ Apply & Add".
 */
function openAdjustCropModal(idx, kind = 'diagram', optKey = null) {
    const items = AppState.extractedItems || [];
    const item = items[idx];
    if (!item) return;

    let tag = null;
    let pdfPage = null;
    let sourceDataUrl = null;
    let rawBbox = null;

    if (kind === 'option' && optKey) {
        const meta = item._optionCropMeta && item._optionCropMeta[optKey];
        const ref = item.gemOptionImages && item.gemOptionImages[optKey];
        tag = (meta && meta.tag) || (ref && ref.tag) || null;
        const normTag = tag ? _normGemTag(tag) : '';
        pdfPage = (meta && Number.isInteger(meta.pdfPage)) ? meta.pdfPage
            : (normTag && _gemSourceMeta[normTag]?.type === 'pdf' ? _gemSourceMeta[normTag].pageNum
                : (_gemPdfPages.length ? 1 : null));
        sourceDataUrl = (pdfPage && _gemPdfPages[pdfPage - 1]?.dataUrl)
            || (normTag && _gemImageSources[normTag])
            || null;
        rawBbox = (meta && meta.bbox) || (ref && ref.bbox) || null;
    } else if (kind === 'solution') {
        const meta = item._solutionCropMeta;
        const ref = item.gemSolutionImage;
        tag = (meta && meta.tag) || (ref && ref.tag) || null;
        const normTag = tag ? _normGemTag(tag) : '';
        pdfPage = (meta && Number.isInteger(meta.pdfPage)) ? meta.pdfPage
            : (normTag && _gemSourceMeta[normTag]?.type === 'pdf' ? _gemSourceMeta[normTag].pageNum
                : (_gemPdfPages.length ? 1 : null));
        sourceDataUrl = (pdfPage && _gemPdfPages[pdfPage - 1]?.dataUrl)
            || (normTag && _gemImageSources[normTag])
            || null;
        rawBbox = (meta && meta.bbox) || (ref && ref.bbox) || null;
    } else {
        tag = item._diagramSourceTag || (item.gemImage && item.gemImage.tag) || null;
        const normTag = tag ? _normGemTag(tag) : '';
        pdfPage = Number.isInteger(item._diagramPdfPage) ? item._diagramPdfPage
            : (normTag && _gemSourceMeta[normTag]?.type === 'pdf' ? _gemSourceMeta[normTag].pageNum
                : (!item._diagramSourceDataUrl && !(normTag && _gemImageSources[normTag]) && _gemPdfPages.length ? 1 : null));
        sourceDataUrl = (pdfPage && _gemPdfPages[pdfPage - 1]?.dataUrl)
            || (normTag && _gemImageSources[normTag])
            || item._diagramSourceDataUrl
            || null;
        rawBbox = item._diagramCropBbox || (item.gemImage && item.gemImage.bbox) || null;
    }

    if (!sourceDataUrl) {
        alert('Original source page is not loaded in memory — use 🗺 Diagram Map or ➕ Add Diagram to upload it.');
        return;
    }

    if (_adjustCropState && typeof _adjustCropState.cleanup === 'function') {
        _adjustCropState.cleanup();
    }

    const canvas = document.getElementById('adjust-crop-canvas');
    if (!canvas) return;

    // Dismiss preview synchronously so #adjust-crop-modal sits cleanly on top.
    forceHideModal('preview-modal');
    const modal = document.getElementById('adjust-crop-modal');
    if (modal) {
        modal.style.display = 'flex';
        modal.classList.add('active');
    }

    _adjustCropState = {
        idx,
        kind,
        optKey,
        tag,
        pdfPage,
        sourceDataUrl,
        canvas,
        img: null,
        displayW: 1,
        displayH: 1,
        dpr: 1,
        bbox: { x: 0.12, y: 0.15, w: 0.76, h: 0.38 },
        initialBbox: { x: 0.12, y: 0.15, w: 0.76, h: 0.38 },
        pendingRawBbox: rawBbox || { x: 0.12, y: 0.15, w: 0.76, h: 0.38 },
        drag: null,
        cleanup: null,
    };
    _adjustCropState.cleanup = _bindAdjustCropListeners(canvas);
    _syncAdjustCropHeader();
    _loadAdjustCropImage(sourceDataUrl);
}

function adjustCropChangePage(delta) {
    const st = _adjustCropState;
    if (!st || !Array.isArray(_gemPdfPages) || !_gemPdfPages.length || !st.pdfPage) return;
    const nextPage = Math.max(1, Math.min(_gemPdfPages.length, st.pdfPage + delta));
    if (nextPage === st.pdfPage) return;
    st.pdfPage = nextPage;
    _syncAdjustCropHeader();
    _loadAdjustCropImage(_gemPdfPages[nextPage - 1].dataUrl);
}

function resetAdjustCropBox() {
    const st = _adjustCropState;
    if (!st || !st.initialBbox) return;
    st.bbox = { ...st.initialBbox };
    _renderAdjustCropCanvas();
}

function closeAdjustCropModal() {
    const returnIdx = _adjustCropState ? _adjustCropState.idx : null;
    if (_adjustCropState && typeof _adjustCropState.cleanup === 'function') {
        _adjustCropState.cleanup();
    }
    _adjustCropState = null;
    forceHideModal('adjust-crop-modal');
    showPreviewModal(returnIdx);
}

async function applyAdjustCrop() {
    const st = _adjustCropState;
    if (!st || !st.sourceDataUrl || !st.bbox) return;
    const items = AppState.extractedItems || [];
    const item = items[st.idx];
    if (!item) {
        closeAdjustCropModal();
        return;
    }

    const applyBtn = document.getElementById('adjust-crop-apply-btn');
    if (applyBtn) applyBtn.disabled = true;
    try {
        const finalBbox = _clampAdjustBbox(st.bbox);
        const cropped = await cropImageFromBBox(st.sourceDataUrl, finalBbox);
        if (!cropped) {
            alert('Could not crop that region — try a slightly larger selection.');
            return;
        }
        if (st.kind === 'option' && st.optKey) {
            item.optionImageUrls = item.optionImageUrls || {};
            item.optionImageUrls[st.optKey] = cropped;
            item._optionCropMeta = item._optionCropMeta || {};
            item._optionCropMeta[st.optKey] = {
                tag: st.tag,
                bbox: { ...finalBbox },
                pdfPage: st.pdfPage || null,
            };
            if (item.gemOptionImages && item.gemOptionImages[st.optKey]) {
                item.gemOptionImages[st.optKey].bbox = { ...finalBbox };
            }
        } else if (st.kind === 'solution') {
            item.solutionImageUrl = cropped;
            item._solutionCropMeta = {
                tag: st.tag,
                bbox: { ...finalBbox },
                pdfPage: st.pdfPage || null,
            };
            if (item.gemSolutionImage) {
                item.gemSolutionImage.bbox = { ...finalBbox };
            }
        } else {
            item.diagramImageUrl = cropped;
            item._gemAutoMapped = false;
            item._diagramCropBbox = { ...finalBbox };
            if (st.tag) item._diagramSourceTag = st.tag;
            if (st.pdfPage) item._diagramPdfPage = st.pdfPage;
            if (item.gemImage) {
                item.gemImage.bbox = { ...finalBbox };
            }
        }

        const returnIdx = st.idx;
        if (typeof st.cleanup === 'function') st.cleanup();
        _adjustCropState = null;
        forceHideModal('adjust-crop-modal');
        showPreviewModal(returnIdx);
    } finally {
        if (applyBtn) applyBtn.disabled = false;
    }
}

function copyGemImageInstructions() {
    const el = document.getElementById('gem-map-instruction-text');
    const text = el ? el.textContent : GEM_MAP_INSTRUCTION_BLOCK;
    const done = () => {
        const btn = document.getElementById('btn-copy-gem-instr');
        if (btn) {
            const old = btn.textContent;
            btn.textContent = '✔ Copied!';
            setTimeout(() => { btn.textContent = old; }, 1500);
        }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => {});
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (_) {}
        ta.remove();
        done();
    }
}

// ==================== GEM DUMP PROMPT (text track) ====================
// The instruction block users paste into their Gemini Gem so dumps arrive in
// the exact schema processGemTextDump expects. The crop-mapping block
// (GEM_MAP_INSTRUCTION_BLOCK above) is a companion addendum for diagrams.
// Backslashes in this template literal are doubled deliberately: the COPIED
// text must show the user literal examples like "\\frac" (what raw JSON
// needs) and "$\frac" (what the app receives after parsing).
const GEM_DUMP_PROMPT = `You are the question-bank ingestion engine for a JEE prep app. Your output is ingested VERBATIM — every response must be EITHER a raw JSON array of question objects OR nothing.

OUTPUT CONTRACT
- Return ONLY the JSON array. No markdown fences, no prose, no trailing comments.
- One object per question. Never merge multi-part problems into one object (split them, or use type "text").
- Do NOT invent "id" fields — the app assigns ids.

SCHEMA (one object per question)
{
  "extractedText": "Full question stem, self-contained.",
  "options": ["bare option text", "...", "...", "..."],
  "correctAnswer": "B",
  "type": "mcq",
  "solution": "Step-by-step reasoning.",
  "hint": "one-line nudge, no spoiler",
  "chapter": "Rotational Motion",
  "qElo": 1350,
  "targetTimeMins": 4,
  "tags": ["rotational motion", "moment of inertia"]
}

FIELD RULES
- extractedText (required): all math in LaTeX ($...$ inline, $$...$$ display).
- options: MCQ only — EXACTLY 4 for JEE. BARE text, NO "A)" or "(A)" prefixes; the app renders its own letter badges. Omit the field entirely for numeric/text questions.
- correctAnswer:
    single-choice -> ONE letter "A"-"D".
    multi-correct -> sorted array of letters, e.g. ["A","C"].
    numeric       -> plain number as a STRING: "42", "-0.5", "3.75". No units, no ranges, no fractions; leading zero for decimals ("0.5", not ".5").
    text          -> the model answer as a phrase.
- type: "mcq" (options present) | "numeric" (integer/decimal answer) | "text" (subjective/self-eval). Omit and the app infers it.
- chapter: the JEE chapter name ("Kinematics", "Chemical Bonding", "Definite Integration").
- qElo: difficulty 800-2550 (800 = foundation, 1200 = board level, 1600 = advanced, 2300+ = olympiad).
- targetTimeMins: minutes an average serious student needs (2-15).
- tags: max 5 short lowercase topic tags.

MATHEMATICS RULES (violating these corrupts the dump)
- Wrap EVERY expression in LaTeX: $\\frac{1}{2}$, $\\vec{F} = m\\vec{a}$, $\\int_0^{\\pi}$, $x^2$.
- NEVER output raw unicode math — no π √ × ² ° Δ; write $\\pi$, $\\sqrt{x}$, $\\times$, $x^2$, $^\\circ$, $\\Delta$.
- CRITICAL JSON ESCAPING: inside a JSON string every backslash must be DOUBLE-escaped. The raw JSON must contain "\\\\frac{x}{y}" so the app receives "\\frac{x}{y}". A single "\\frac" breaks the parser. Applies to EVERY field containing math (extractedText, options, solution, hint).
- Multi-line derivations: use $$...$$ display blocks with \\\\ line breaks and & alignment.

CONTENT RULES
- JEE style: exactly one unambiguous answer, realistic values, solvable without a calculator where feasible.
- The stem alone must carry everything needed (or reference a diagram via imageRef/cropBox — see the app's CROP MAPPING block).
- SI units unless stated; use g = 10 m/s² only when the question says so.

DIFFICULTY SPREAD (for mock papers)
- Default mix when asked for a paper: ~30% below 1200, ~40% in 1200-1600, ~30% above 1600.
- If I request a specific mix ("20 questions, mostly 1300-1700"), follow it exactly and keep the answer keys consistent.

DIAGRAMS
- Prefer text-only questions. If a figure is truly unavoidable, ALSO follow the app's CROP MAPPING instruction block and attach imageRef + cropBox to that question — a prose description of a figure is useless to the app.`;

/** Copy the Gem dump prompt (clipboard with execCommand fallback). */
window.copyGemDumpPrompt = function () {
    const el = document.getElementById('gem-dump-prompt-text');
    const text = (el && el.textContent) ? el.textContent : GEM_DUMP_PROMPT;
    const done = () => {
        if (typeof window.__jmaxAppToast === 'function') window.__jmaxAppToast('📋 Gem prompt copied — paste it into your Gem\'s instructions.');
        else console.log('[gem-prompt] copied');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(() => _fallbackCopyGemDumpPrompt(text, done));
    } else _fallbackCopyGemDumpPrompt(text, done);
};

function _fallbackCopyGemDumpPrompt(text, done) {
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        done();
    } catch (_) {}
}

/** One-time render of the prompt into the text-track panel's <pre>. */
function ensureGemDumpPromptRendered() {
    const pre = document.getElementById('gem-dump-prompt-text');
    if (pre && !pre.textContent) pre.textContent = GEM_DUMP_PROMPT;
}

// ==================== PRACTICE: QUESTION LIST ====================

/**
 * Returns the FIRST-attempt result of a question: 'correct' | 'incorrect' | null.
 *
 * Accuracy is based on this value — re-solving a question (from the error
 * matrix or question practice) must NOT change the accuracy, so only the first
 * attempt counts. The result is resolved in priority order:
 *   1. q.firstAttemptResult  — locked on the very first practice (never overwritten)
 *   2. earliest historyLog    — for questions first practiced via the error matrix
 *   3. q.status fallback      — legacy questions practiced before this tracking
 *   4. null                   — unattempted (excluded from accuracy)
 */
function _firstAttemptResult(q) {
    if (q.firstAttemptResult === 'correct' || q.firstAttemptResult === 'incorrect') {
        return q.firstAttemptResult;
    }
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) {
        let earliest = q.historyLogs[0];
        for (const log of q.historyLogs) {
            if (log && log.timestamp && new Date(log.timestamp) < new Date(earliest.timestamp)) {
                earliest = log;
            }
        }
        if (earliest.result === 'correct' || earliest.result === 'incorrect') return earliest.result;
    }
    // Legacy fallback: questions practiced before firstAttemptResult tracking.
    if (q.status === 'solved') return 'correct';
    if (q.status === 'wrong' || q.status === 'error') return 'incorrect';
    return null;
}

function _mmss(totalSecs) {
    const secs = Math.max(0, Math.round(Number(totalSecs) || 0));
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

function _reticleSvg(hitPct, doneFrac, small = false) {
    const hit = Math.max(0, Math.min(100, Number(hitPct) || 0));
    const done = Math.max(0, Math.min(100, (Number(doneFrac) || 0) * 100));
    let ticks = '';
    for (let i = 0; i <= 50; i++) {
        const x = (i * 2).toFixed(1);
        const major = i % 5 === 0;
        ticks += `<line class="ret-tick${major ? ' is-major' : ''}" x1="${x}" y1="${major ? 3 : 5}" x2="${x}" y2="11"></line>`;
    }
    return `<svg class="ret-svg${small ? ' ret-svg--sm' : ''}" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true">` +
        ticks +
        `<line class="ret-fill" x1="0" y1="7" x2="${hit.toFixed(1)}" y2="7"></line>` +
        `<path class="ret-done" d="M${done.toFixed(1)} 3 L${(done - 2).toFixed(1)} 7 M${done.toFixed(1)} 3 L${(done + 2).toFixed(1)} 7"></path>` +
        `</svg>`;
}

const QB_VIEW_LS_KEY = 'jeemax_qbank_view';
let _qbViewMode = 'grid';
try {
    if (typeof localStorage !== 'undefined') {
        const savedQbView = localStorage.getItem(QB_VIEW_LS_KEY);
        if (savedQbView === 'grid' || savedQbView === 'ledger') _qbViewMode = savedQbView;
    }
} catch (_) {}
let _qbSearchQuery = '';
let _qbSearchTimer = null;

function _clearQbSearchState() {
    _qbSearchQuery = '';
    if (_qbSearchTimer) { clearTimeout(_qbSearchTimer); _qbSearchTimer = null; }
    if (typeof document !== 'undefined') {
        const inp = document.getElementById('qb-search-input');
        if (inp) inp.value = '';
        const clr = document.getElementById('qb-search-clear');
        if (clr) clr.hidden = true;
    }
}

function _questionTierCode(q) {
    const qElo = Number(q && q.qElo);
    if (!Number.isFinite(qElo) || qElo <= 0) return '';
    if (qElo === 1200 && (!q.qEloSource || q.qEloSource === 'uncalibrated')) return '';
    try {
        const band = getEloBand(qElo);
        if (band === 'T1_FOUNDATION') return 'T1';
        if (band === 'T2_CORE_MAINS') return 'T2';
        if (band === 'T3_STD_MAINS') return 'T3';
        if (band === 'T4_ADV_EASY') return 'T4';
        if (band === 'T5_PAPER_ADV') return 'T5';
        if (band === 'T6_ELITE') return 'T6';
        if (band === 'T7_OLYMP') return 'T7';
    } catch (_) {}
    return qElo < 800 ? 'T1' : (qElo > 2550 ? 'T7' : 'T3');
}

function _formatQuestionCardPreview(raw, maxLen = 220) {
    if (!raw || typeof raw !== 'string') return '';
    // Normalize display math into compact inline math so preview cards stay tidy,
    // while keeping ALL LaTeX delimiters and braces 100% intact for KaTeX.
    let s = raw
        .replace(/\r\n?/g, '\n')
        .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => `$${m.replace(/\s+/g, ' ').trim()}$`)
        .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => `$${m.replace(/\s+/g, ' ').trim()}$`)
        .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => `$${m.replace(/\s+/g, ' ').trim()}$`)
        .replace(/\s+/g, ' ')
        .trim();
    if (!s) return '';
    if (s.length <= maxLen) return s;

    // Tokenize into atomic `$...$` math spans and plain-text chunks so we NEVER
    // slice through the middle of a KaTeX formula or leave an unclosed `$`.
    const tokenRe = /\$[^$]+\$/g;
    let out = '';
    let visLen = 0;
    let last = 0;
    let m;
    while ((m = tokenRe.exec(s)) !== null) {
        if (m.index > last) {
            const txt = s.slice(last, m.index);
            if (visLen + txt.length > maxLen) {
                const rem = Math.max(0, maxLen - visLen);
                const cut = txt.slice(0, rem).replace(/\s+\S*$/, '').trimEnd();
                return (out + cut).trimEnd() + '…';
            }
            out += txt;
            visLen += txt.length;
        }
        const mathTok = m[0];
        // Count rendered visual weight of math roughly as 1/3 of raw TeX length (min 4)
        const mathWeight = Math.max(4, Math.min(28, Math.ceil(mathTok.length * 0.35)));
        if (visLen + mathWeight > maxLen && out.trim().length > 0) {
            return out.trimEnd() + '…';
        }
        out += mathTok;
        visLen += mathWeight;
        last = m.index + mathTok.length;
    }
    if (last < s.length) {
        const tail = s.slice(last);
        if (visLen + tail.length > maxLen) {
            const rem = Math.max(0, maxLen - visLen);
            const cut = tail.slice(0, rem).replace(/\s+\S*$/, '').trimEnd();
            return (out + cut).trimEnd() + '…';
        }
        out += tail;
    }
    return out.trim();
}

function _cleanQuestionSnippet(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s
        .replace(/\$\$/g, ' ')
        .replace(/\$/g, '')
        .replace(/\\(?:left|right|mathrm|text|textbf|mathbf|boldsymbol)\b/g, '')
        .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1/$2)')
        .replace(/\\(?:vec|hat|bar|overline)\{([^}]+)\}/g, '$1')
        .replace(/\\(?:cdot|times)/g, (m) => (m.endsWith('cdot') ? '·' : '×'))
        .replace(/\^\\circ|\\circ/g, '°')
        .replace(/\\theta/g, 'θ')
        .replace(/\\alpha/g, 'α')
        .replace(/\\beta/g, 'β')
        .replace(/\\gamma/g, 'γ')
        .replace(/\\delta/g, 'δ')
        .replace(/\\Delta/g, 'Δ')
        .replace(/\\omega/g, 'ω')
        .replace(/\\pi/g, 'π')
        .replace(/\\le(?:q)?/g, '≤')
        .replace(/\\ge(?:q)?/g, '≥')
        .replace(/\\neq/g, '≠')
        .replace(/[{}]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (s.length > 180) s = s.slice(0, 178).trimEnd() + '…';
    return s;
}

function _syncQbViewUi() {
    if (typeof document === 'undefined') return;
    const view = document.getElementById('practice-question-list-view');
    if (view) view.setAttribute('data-qb-view', _qbViewMode);
    const seg = document.getElementById('qb-view-seg');
    if (seg && typeof seg.querySelectorAll === 'function') {
        seg.querySelectorAll('[data-qb-view-btn]').forEach(btn => {
            const on = btn.getAttribute('data-qb-view-btn') === _qbViewMode;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', String(on));
        });
    }
}

function _syncQbFilterUi(counts, locked) {
    if (typeof document === 'undefined') return;
    const c = counts || { all: 0, unsolved: 0, solved: 0, wrong: 0 };
    const map = {
        all: 'qb-fc-all',
        unsolved: 'qb-fc-unsolved',
        solved: 'qb-fc-solved',
        wrong: 'qb-fc-wrong',
    };
    for (const k of Object.keys(map)) {
        const el = document.getElementById(map[k]);
        if (el) el.textContent = String(c[k] || 0);
    }
    const seg = document.getElementById('qb-filter-seg');
    const cur = AppState.currentFilter || 'all';
    if (seg && typeof seg.querySelectorAll === 'function') {
        seg.querySelectorAll('[data-qb-filter]').forEach(btn => {
            const on = btn.getAttribute('data-qb-filter') === cur;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-pressed', String(on));
            btn.disabled = !!locked;
        });
    }
}

function _voidPlatePlaceholderSvg() {
    return "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='96' viewBox='0 0 160 96'><rect width='160' height='96' rx='2' fill='%2304060b'/><path d='M12 22V12h10M138 12h10v10M12 74v10h10M138 84h10V74' fill='none' stroke='%239fd4ff' stroke-opacity='0.42' stroke-width='1.1' stroke-linecap='round'/><circle cx='80' cy='40' r='16' fill='none' stroke='%239fd4ff' stroke-opacity='0.26' stroke-width='1' stroke-dasharray='2 3'/><circle cx='80' cy='40' r='1.8' fill='%23bce4ff' fill-opacity='0.65'/><text x='80' y='73' fill='%238fb5dc' font-family='monospace' font-size='8' letter-spacing='1.4' text-anchor='middle'>ACQUIRING PLATE…</text></svg>";
}

function _voidEmptyReticleSvg() {
    return `<svg class="qb-empty-svg" width="52" height="52" viewBox="0 0 56 56" fill="none" aria-hidden="true">` +
        `<circle cx="28" cy="28" r="22" stroke="rgba(182, 208, 240, 0.22)" stroke-width="1" stroke-dasharray="2 3.5"/>` +
        `<circle cx="28" cy="28" r="12" stroke="rgba(190, 232, 255, 0.40)" stroke-width="1"/>` +
        `<path d="M28 2v7M28 47v7M2 28h7M47 28h7" stroke="rgba(190, 232, 255, 0.48)" stroke-width="1.1" stroke-linecap="round"/>` +
        `<circle cx="28" cy="28" r="2.2" fill="rgba(190, 232, 255, 0.78)"/>` +
        `</svg>`;
}

export function setQuestionBankView(mode) {
    const next = mode === 'ledger' ? 'ledger' : 'grid';
    _qbViewMode = next;
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(QB_VIEW_LS_KEY, next);
    } catch (_) {}
    _syncQbViewUi();
}

export function setQuestionFilter(val) {
    if (window.__pomodoro && window.__pomodoro.isRunning()) return;
    const filterEl = document.getElementById('question-filter');
    if (filterEl) filterEl.value = val || 'all';
    applyFilter();
}

export function setQuestionBankSearch(val) {
    const raw = String(val == null ? '' : val);
    const clr = document.getElementById('qb-search-clear');
    if (clr) clr.hidden = !raw;
    clearTimeout(_qbSearchTimer);
    _qbSearchTimer = setTimeout(() => {
        _qbSearchQuery = raw.trim().toLowerCase();
        showQuestionList();
    }, 120);
}

export function clearQuestionBankSearch() {
    _clearQbSearchState();
    showQuestionList();
}

export function resetQuestionBankFilters() {
    _clearQbSearchState();
    AppState.currentFilter = 'all';
    const filterEl = document.getElementById('question-filter');
    if (filterEl) filterEl.value = 'all';
    showQuestionList();
}

try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'
        && typeof window !== 'undefined' && !window.__qbKeysWired) {
        window.__qbKeysWired = true;
        document.addEventListener('keydown', (e) => {
            try {
                if (e.ctrlKey || e.metaKey || e.altKey) return;
                const qView = document.getElementById('practice-question-list-view');
                const pView = document.getElementById('view-practice');
                if (!qView || !qView.classList.contains('active') || !pView || !pView.classList.contains('active')) return;
                if (document.querySelector('.modal-overlay.active')) return;
                const t = e.target;
                const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
                if (typing) {
                    if (e.key === 'Escape' && t.id === 'qb-search-input') {
                        if (t.value) clearQuestionBankSearch();
                        else t.blur();
                    }
                    return;
                }
                if (e.key === '/') {
                    const inp = document.getElementById('qb-search-input');
                    if (inp) { e.preventDefault(); inp.focus(); inp.select(); }
                }
            } catch (_) {}
        });
    }
} catch (_) {}

export function showQuestionList() {
    // Establish a clean baseline filter configuration if the current filter
    // is falsy/unassigned. Without this, a stale or undefined currentFilter
    // (e.g. on very first entry, or after a state hydration edge case) would
    // fall through every branch below and render a confusing "no questions"
    // state even when questions exist.
    AppState.currentFilter = AppState.currentFilter || 'all';

    const qListView = document.getElementById('practice-question-list-view');
    const subjKey = (AppState.currentSubject || 'physics').toLowerCase();
    if (qListView) qListView.setAttribute('data-subject', subjKey);
    _syncQbViewUi();

    const subjDotEl = document.getElementById('qb-subj-dot');
    if (subjDotEl) {
        subjDotEl.className = 'qb-subj-dot ' + (subjKey === 'chemistry' ? 'is-c' : (subjKey === 'maths' ? 'is-m' : 'is-p'));
    }
    const kickerEl = document.getElementById('qb-subject-kicker');
    if (kickerEl) {
        const isMockCtx = AppState.currentChapter === '🧪 Tests' || isMockChapterName(AppState.currentChapter);
        const capSubj = subjKey ? subjKey[0].toUpperCase() + subjKey.slice(1) : 'Physics';
        kickerEl.textContent = isMockCtx ? `${capSubj} · Tests` : capSubj;
    }

    const selectedChapters = Array.isArray(AppState.currentChapterSelection) && AppState.currentChapterSelection.length
        ? AppState.currentChapterSelection : [AppState.currentChapter];
    const renameInlineBtn = document.getElementById('question-list-rename-btn');
    if (renameInlineBtn) {
        const canRenameCurrent = !(Array.isArray(AppState.currentChapterSelection) && AppState.currentChapterSelection.length)
            && !!AppState.currentChapter
            && !isMockChapterName(AppState.currentChapter);
        renameInlineBtn.hidden = !canRenameCurrent;
        if (canRenameCurrent) {
            renameInlineBtn.setAttribute('aria-label', `Rename chapter ${AppState.currentChapter}`);
        }
    }
    let chapterQuestions = AppState.questionBank.filter(q => q.subject === AppState.currentSubject && selectedChapters.some(ch => _chaptersMatch(q.chapter, ch)));
    const filterLocked = !!(window.__pomodoro && window.__pomodoro.isRunning());
    const filterCounts = {
        all: chapterQuestions.length,
        unsolved: chapterQuestions.filter(q => q.status === 'unsolved').length,
        solved: chapterQuestions.filter(q => q.status === 'solved').length,
        wrong: chapterQuestions.filter(q => q.status === 'wrong' || q.status === 'error').length,
    };
    _syncQbFilterUi(filterCounts, filterLocked);

    const filterEl = document.getElementById('question-filter');
    if (filterEl) {
        filterEl.value = AppState.currentFilter;
        // Locked while a pomodoro / stopwatch session is live.
        filterEl.disabled = filterLocked;
    }

    const resultMetaEl = document.getElementById('qb-result-meta');

    if (!chapterQuestions.length) {
        // ── Empty chapter: MUST wipe the previous chapter's content ──
        // The old early-return left the last rendered chapter's cards + stats
        // in the DOM, so every empty chapter showed the previous chapter's
        // questions ("questions of that chapter in all chapters I open").
        AppState.currentChapterQuestions = [];
        const grid = document.getElementById('questions-grid-container');
        if (grid) grid.innerHTML = '';
        const statsRow = document.getElementById('stats-row');
        if (statsRow) statsRow.style.display = 'none';
        const titleEl = document.getElementById('question-list-title');
        if (titleEl) titleEl.textContent = `${AppState.currentChapter || 'Chapter'} · Empty`;
        if (resultMetaEl) resultMetaEl.textContent = '0 PLATES';
        const container = document.getElementById('questions-grid-container');
        if (container) {
            const empty = document.createElement('div');
            empty.className = 'questions-grid-empty';
            empty.innerHTML =
                `${_voidEmptyReticleSvg()}` +
                `<div class="qge-kicker">VOID ARCHIVE // EMPTY</div>` +
                `<div class="qge-title">No questions in this chapter yet</div>` +
                `<div class="qge-sub">Use <strong>+ Feed</strong> to ingest or paste questions into <strong>${escapeHtml(AppState.currentChapter || 'this chapter')}</strong>.</div>` +
                `<button type="button" class="qge-cta" onclick="openModal('upload-modal')">+ FEED QUESTIONS</button>`;
            container.appendChild(empty);
        }
        showPracticeSubview('practice-question-list-view');
        return;
    }

    AppState.currentChapterQuestions = chapterQuestions;

    let filteredQuestions = chapterQuestions;
    if (AppState.currentFilter === 'unsolved') {
        filteredQuestions = chapterQuestions.filter(q => q.status === 'unsolved');
    } else if (AppState.currentFilter === 'solved') {
        filteredQuestions = chapterQuestions.filter(q => q.status === 'solved');
    } else if (AppState.currentFilter === 'wrong') {
        filteredQuestions = chapterQuestions.filter(q => q.status === 'wrong' || q.status === 'error');
    }

    if (_qbSearchQuery) {
        const needle = _qbSearchQuery;
        filteredQuestions = filteredQuestions.filter((q, i) => {
            const tier = _questionTierCode(q).toLowerCase();
            const tags = Array.isArray(q.tags) ? q.tags.join(' ') : '';
            const hay = [
                q.extractedText || '',
                _cleanQuestionSnippet(q.extractedText || ''),
                q.chapter || '',
                tags,
                tier,
                q.status || '',
                `q${i + 1}`,
                `q ${String(i + 1).padStart(2, '0')}`,
            ].join(' ').toLowerCase();
            return hay.includes(needle);
        });
    }

    const titleEl = document.getElementById('question-list-title');
    if (titleEl) {
        titleEl.textContent = AppState.currentChapter || 'All Questions';
    }
    if (resultMetaEl) {
        resultMetaEl.textContent = filteredQuestions.length === chapterQuestions.length
            ? `${chapterQuestions.length} PLATES`
            : `${filteredQuestions.length} OF ${chapterQuestions.length} PLATES`;
    }

    const chapterSolved = filterCounts.solved;
    const chapterFlagged = filterCounts.wrong;
    // ── Accuracy is based on the FIRST attempt of each question ONLY.
    // Re-solving a question (from the error matrix or question practice) does
    // NOT change the accuracy — only the first attempt counts. The first-attempt
    // result is locked in `q.firstAttemptResult` on the very first practice; if
    // that field is missing we derive it from the earliest historyLog.
    const firstAttempted = chapterQuestions.filter(q => {
        const r = _firstAttemptResult(q);
        return r === 'correct' || r === 'incorrect';
    });
    const firstCorrect = firstAttempted.filter(q => _firstAttemptResult(q) === 'correct').length;
    const accuracy = firstAttempted.length > 0 ? Math.round((firstCorrect / firstAttempted.length) * 100) : 0;

    // Average time is averaged only over questions that actually logged a time.
    const timedQuestions = chapterQuestions.filter(q => q.timeTaken > 0);
    const avgTime = timedQuestions.length > 0 ? Math.round(timedQuestions.reduce((sum, q) => sum + (q.timeTaken || 0), 0) / timedQuestions.length) : 0;

    const statsRow = document.getElementById('stats-row');
    if (statsRow) {
        statsRow.style.display = 'grid';
        const completion = chapterQuestions.length > 0 ? chapterSolved / chapterQuestions.length : 0;
        const accTone = firstAttempted.length === 0 ? 'is-muted' : (accuracy >= 80 ? 'is-ok' : (accuracy >= 50 ? 'is-warn' : 'is-crit'));
        const flagTone = chapterFlagged > 0 ? 'is-warn' : 'is-ok';
        statsRow.innerHTML = `
            <div class="qm-reticle-wrap">${_reticleSvg(accuracy, completion)}</div>
            <div class="qm-readouts">
                <span class="qm-readout ${accTone}"><b>${firstAttempted.length > 0 ? accuracy : '—'}${firstAttempted.length > 0 ? '<em>%</em>' : ''}</b>HIT RATE</span>
                <span class="qm-readout"><b>${chapterSolved}/${chapterQuestions.length}</b>RESOLVED</span>
                <span class="qm-readout"><b>${timedQuestions.length > 0 ? _mmss(avgTime) : '—:—'}</b>AVG PACE</span>
                <span class="qm-readout ${flagTone}"><b>${chapterFlagged}</b>FLAGGED</span>
            </div>
        `;
    }

    let container = document.getElementById('questions-grid-container');
    if (!container) return;
    container.innerHTML = '';

    const studyTagMap = buildQuestionTagMap(AppState.studyTags);
    const _renderStudyTagsStrip = (stags) => {
        if (!Array.isArray(stags) || stags.length === 0) return '';
        const shown = stags.slice(0, 3).map(t => {
            const schedCls = t.dueDate ? ' is-scheduled' : '';
            const shortDue = t.dueDate ? formatShortDateLabel(t.dueDate) : '';
            const dueTxt = (shortDue && !t.name.toLowerCase().includes(shortDue.toLowerCase())) ? ` · ${escapeHtml(shortDue)}` : '';
            return `<span class="jmax-stag-chip${schedCls}" title="${escapeHtml(t.name)}">${t.dueDate ? '<span class="jmax-stag-dot" aria-hidden="true"></span>' : ''}${escapeHtml(t.name)}${dueTxt}</span>`;
        }).join('');
        const extra = stags.length > 3 ? `<span class="jmax-stag-chip is-more">+${stags.length - 3}</span>` : '';
        return shown + extra;
    };

    filteredQuestions.forEach((q, idx) => {
        const statusClass = q.status === 'solved' ? 'status-solved' : (q.status === 'error' ? 'status-failed' : (q.status === 'wrong' ? 'status-wrong' : 'status-unsolved'));
        const statusText = q.status === 'solved' ? 'VERIFIED' : (q.status === 'error' ? 'FAILED' : (q.status === 'wrong' ? 'FLAGGED' : 'UNTOUCHED'));
        const tierCode = _questionTierCode(q);
        const typeTag = q.type === 'mcq' ? 'MCQ' : (q.type === 'numeric' ? 'NUM' : 'TEXT');
        let timeDisplay = '';
        if (q.timeTaken) {
            const _delta = timedQuestions.length >= 2 ? Math.round(q.timeTaken - avgTime) : null;
            const _deltaTxt = _delta == null ? '' : ` <span class="${_delta <= 0 ? 'dt-fast' : 'dt-slow'}">(${_delta <= 0 ? '−' : '+'}${_mmss(Math.abs(_delta))} Δ)</span>`;
            timeDisplay = `<div class="q-time">${_mmss(q.timeTaken)}${_deltaTxt}</div>`;
        }

        const _hasCardImage = !!((q.imageDataUrl && q.imageDataUrl.length > 100) || q.driveImageId);
        let imgHtml = '';
        // Always render a lightweight placeholder; initPracticeLazyLoaders() swaps
        // in the real image (in-memory bank or Drive) only when the card nears the
        // viewport — keeps the DOM free of hundreds of embedded base64 blobs.
        if (_hasCardImage) {
            imgHtml = `<img data-drive-id="${q.driveImageId || ''}" data-qid="${q.id}" class="lazy-practice-img" decoding="async" src="${LAZY_IMG_PLACEHOLDER}" alt="Question plate ${idx + 1}">`;
        } else {
            const snippet = _formatQuestionCardPreview(q.extractedText || '');
            imgHtml = `<div class="qb-text-preview">${escapeHtml(snippet || 'No text or visual asset saved.')}</div>`;
        }

        const stags = studyTagMap.get(String(q.id)) || [];
        let card = document.createElement('div');
        card.className = 'question-card';
        card.setAttribute('data-status', q.status || 'unsolved');
        card.setAttribute('data-qid', String(q.id));
        card.setAttribute('data-selectable-qid', String(q.id));
        card.innerHTML = `
            <div class="qm-card-head">
                <span class="qm-card-id-group">
                    <span class="qm-card-id">Q ${String(idx + 1).padStart(2, '0')}</span>
                    ${tierCode ? `<span class="qb-tier-chip is-${tierCode.toLowerCase()}">${tierCode}</span>` : ''}
                    <span class="qb-type-chip">${typeTag}</span>
                </span>
                <span class="qm-card-tools">
                    <span class="status-badge ${statusClass}">${statusText}</span>
                    <button type="button" class="qm-card-edit" aria-label="Edit question ${idx + 1}" onclick="event.stopPropagation(); openEditQuestionModal('${q.id}')">EDIT</button>
                    <button type="button" class="card-close-btn" onclick="event.stopPropagation(); deleteQuestion('${q.id}')" title="Delete Question" aria-label="Delete question ${idx + 1}">×</button>
                </span>
            </div>
            <div class="question-preview-text${_hasCardImage ? '' : ' is-text'}">${imgHtml}</div>
            <div class="qb-card-tags" ${stags.length ? '' : 'hidden'}>${_renderStudyTagsStrip(stags)}</div>
            <div class="qb-card-foot">
                ${timeDisplay || '<div class="q-time is-empty">UNATTEMPTED</div>'}
                <span class="qb-open-hint" aria-hidden="true">OPEN →</span>
            </div>
        `;
        card.onclick = (e) => {
            if (window.SelectionBar && window.SelectionBar.isActive()) return;
            if (e.target.closest('.card-close-btn, .qm-card-edit')) return;
            startPracticeWithQuestion(filteredQuestions, idx);
        };
        container.appendChild(card);
    });
    try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}

    // ── Filtered-empty state: chapter has questions but the active filter
    // (Untouched / Verified / Flagged / Search) matches none — show a way back. ──
    if (filteredQuestions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'questions-grid-empty';
        const reasonLabel = _qbSearchQuery
            ? `No plates matching "${escapeHtml(_qbSearchQuery)}"`
            : `No ${escapeHtml(AppState.currentFilter)} questions here`;
        empty.innerHTML =
            `${_voidEmptyReticleSvg()}` +
            `<div class="qge-kicker">TELEMETRY FILTER // ZERO MATCHES</div>` +
            `<div class="qge-title">${reasonLabel}</div>` +
            `<div class="qge-sub">Reset the filter or search query to reveal all ${chapterQuestions.length} plates in this chapter.</div>` +
            `<button type="button" class="qge-cta" onclick="resetQuestionBankFilters()">✕ RESET FILTERS</button>`;
        container.appendChild(empty);
    }

    showPracticeSubview('practice-question-list-view');
    try {
        container.removeAttribute('data-math-rendered');
        processElementMath(container);
    } catch (_) {}
    initPracticeLazyLoaders();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && !window.__qbStudyTagListenerBound) {
    window.__qbStudyTagListenerBound = true;
    document.addEventListener('jmax:study-tags-changed', () => {
        try {
            const container = document.getElementById('questions-grid-container');
            if (!container) return;
            const cards = container.querySelectorAll('.question-card[data-qid]');
            if (!cards.length) return;
            const map = buildQuestionTagMap(AppState.studyTags);
            cards.forEach((card) => {
                const qid = card.getAttribute('data-qid');
                const slot = card.querySelector('.qb-card-tags');
                if (!qid || !slot) return;
                const stags = map.get(String(qid)) || [];
                if (stags.length === 0) {
                    slot.innerHTML = '';
                    slot.hidden = true;
                    return;
                }
                const shown = stags.slice(0, 3).map(t => {
                    const schedCls = t.dueDate ? ' is-scheduled' : '';
                    const shortDue = t.dueDate ? formatShortDateLabel(t.dueDate) : '';
                    const dueTxt = (shortDue && !t.name.toLowerCase().includes(shortDue.toLowerCase())) ? ` · ${escapeHtml(shortDue)}` : '';
                    return `<span class="jmax-stag-chip${schedCls}" title="${escapeHtml(t.name)}">${t.dueDate ? '<span class="jmax-stag-dot" aria-hidden="true"></span>' : ''}${escapeHtml(t.name)}${dueTxt}</span>`;
                }).join('');
                const extra = stags.length > 3 ? `<span class="jmax-stag-chip is-more">+${stags.length - 3}</span>` : '';
                slot.innerHTML = shown + extra;
                slot.hidden = false;
            });
        } catch (_) {}
    });
}

// Tiny SVG used both as the initial placeholder AND as the "unloaded" state
// for cards that have scrolled out of the viewport (frees the decoded bitmap).
const LAZY_IMG_PLACEHOLDER = _voidPlatePlaceholderSvg();

let _practiceImgObserver = null;
let _practicePrefetching = false;
let _practiceSweepPending = false;

export function initPracticeLazyLoaders() {
    // Recreate a fresh observer per render (releases detached cards from the
    // previous list — no observer leak across innerHTML wipes).
    if (_practiceImgObserver) _practiceImgObserver.disconnect();
    _practiceImgObserver = new IntersectionObserver((entries) => {
        entries.forEach(async entry => {
            const img = entry.target;
            const qId = img.getAttribute('data-qid');
            const driveId = img.getAttribute('data-drive-id');

            // Loading only — unloading happens in the far-away sweep below,
            // so scroll-back never re-decodes images that are still nearby.
            if (!entry.isIntersecting || img.dataset.loaded === '1') return;
            // Token guard: if the card is unloaded (or re-rendered) while
            // a slow Drive fetch is in flight, the token changes → bail,
            // so we never resurrect an off-screen image with a base64 blob.
            const token = (img._lazyToken = (img._lazyToken || 0) + 1);
            // 1) Serve from the in-memory bank first (instant, offline-safe).
            let base64 = null;
            const q = AppState.questionBank.find(x => String(x.id) === String(qId));
            if (q && q.imageDataUrl && q.imageDataUrl.length > 100) base64 = q.imageDataUrl;
            // 2) Fall back to Drive only when no local copy exists.
            if (!base64 && driveId && typeof AppState.driveAccessToken !== 'undefined') {
                try { base64 = await fetchMediaFromDrive(driveId, AppState.driveAccessToken); }
                catch (e) { console.error("Practice grid scroll load failed", e); }
            }
            if (!base64 || img._lazyToken !== token || !img.isConnected) return;
            img.src = base64;
            img.dataset.loaded = '1';
            if (q && !q.imageDataUrl) q.imageDataUrl = base64;
        });
    }, { rootMargin: '600px 0px 1200px 0px' });   // far above/below the fold → images are decoded before you scroll there

    document.querySelectorAll('.lazy-practice-img').forEach(img => _practiceImgObserver.observe(img));

    const grid = document.getElementById('questions-grid-container');
    if (grid && !grid._practiceSweepBound) {
        grid._practiceSweepBound = true;
        grid.addEventListener('scroll', schedulePracticeFreeSweep, { passive: true });
    }
    if (typeof window !== 'undefined' && !window.__qbWinSweepBound) {
        window.__qbWinSweepBound = true;
        window.addEventListener('scroll', schedulePracticeFreeSweep, { passive: true });
    }

    // Kick off a background prefetch of Drive-hosted images so scrolling is
    // served from the in-memory bank instead of a Drive round-trip per card.
    prefetchPracticeDriveImages();
}

// Free decoded bitmaps only once a card is thousands of pixels off-screen.
// Off-screen cards already cost nothing to paint (content-visibility), and
// the old "free at 600px" behaviour caused decode churn whenever the user
// scrolled back and forth — the main source of scroll lag.
function schedulePracticeFreeSweep() {
    if (_practiceSweepPending) return;
    _practiceSweepPending = true;
    requestAnimationFrame(() => {
        _practiceSweepPending = false;
        const vh = window.innerHeight;
        // Two phases — collect (reads) then swap (writes). Interleaving
        // rect reads with src swaps forced a synchronous reflow per image.
        const far = [];
        document.querySelectorAll('.lazy-practice-img[data-loaded="1"]').forEach(img => {
            const r = img.getBoundingClientRect();
            if (r.bottom < -2000 || r.top > vh + 2000) far.push(img);
        });
        for (const img of far) {
            img._lazyToken = (img._lazyToken || 0) + 1;
            img.dataset.loaded = '';
            img.src = LAZY_IMG_PLACEHOLDER;
        }
    });
}

// Eagerly download every Drive-only image (bounded concurrency) and cache it
// onto the question in memory — the lazy loader then swaps it in instantly.
function prefetchPracticeDriveImages() {
    if (_practicePrefetching) return;
    const pending = AppState.questionBank.filter(q =>
        q.driveImageId && !(q.imageDataUrl && q.imageDataUrl.length > 100)
    );
    if (!pending.length) return;
    const token = (typeof AppState.driveAccessToken !== 'undefined') ? AppState.driveAccessToken : null;
    const doPrefetch = (tok) => {
        if (!tok) return;
        _practicePrefetching = true;
        const CONCURRENCY = 4;
        let i = 0;
        const next = () => {
            if (i >= pending.length) { _practicePrefetching = false; return; }
            const q = pending[i++];
            fetchMediaFromDrive(q.driveImageId, tok)
                .then(b64 => {
                    if (b64 && !(q.imageDataUrl && q.imageDataUrl.length > 100)) q.imageDataUrl = b64;
                })
                .catch(() => {})
                .finally(next);
        };
        for (let c = 0; c < CONCURRENCY; c++) next();
    };
    if (token) {
        doPrefetch(token);
    } else if (typeof waitForDriveToken === 'function') {
        // Callback-style API (returns undefined) — the promise chain here never
        // ran doPrefetch; hand it the callback it expects.
        try { waitForDriveToken(() => doPrefetch(AppState.driveAccessToken)); } catch (e) {}
    }
}

export function applyFilter() {
    const filterEl = document.getElementById('question-filter');
    // Refuse filter changes while a pomodoro / stopwatch session is live —
    // the dropdown itself is disabled, but this also blocks programmatic
    // changes racing the render.
    if (filterEl && window.__pomodoro && window.__pomodoro.isRunning()) {
        filterEl.value = AppState.currentFilter;
        return;
    }
    if (filterEl) {
        AppState.currentFilter = filterEl.value;
    }
    showQuestionList();
}

// ==================== PRACTICE: QUESTION MODAL ====================
export function openEditQuestionModal(id) {
    const q = AppState.questionBank.find(q => q.id === id);
    if (!q) return;
    if (_isUnexecutedModeQuestion(q) && !q._hbEverSolved && !q._hbAnswerPeeked) {
        q._hbAnswerPeeked = true;
        saveAllAsync().catch(console.error);
    }
    document.getElementById('edit-question-id').value = q.id;
    document.getElementById('edit-text').value = q.extractedText || '';
    document.getElementById('edit-options').value = (q.options || []).join(', ');
    document.getElementById('edit-answer').value = q.correctAnswer || '';
    openModal('edit-question-modal');
}

export function saveEditQuestion() {
    const id = document.getElementById('edit-question-id').value;
    const q = AppState.questionBank.find(q => q.id === id);
    if (!q) return;
    q.extractedText = document.getElementById('edit-text').value;
    q.options = document.getElementById('edit-options').value.split(',').map(s => s.trim()).filter(s => s);
    let ans = document.getElementById('edit-answer').value.trim();
    // ── Same anti-mangle guard as saveAllQuestions: only a bare letter list
    //    ("A, C") is a multi-select MCQ answer. Multi-part free-text answers
    //    like "(a) ..., (b)(i) ..." contain LaTeX + commas and must NEVER be
    //    split or uppercased, and an option-less question can never be mcq. ──
    const isLetterList = typeof ans === 'string' && /^[A-Da-d](?:\s*,\s*[A-Da-d])*$/.test(ans);
    if (isLetterList && q.options.length > 0) {
        q.correctAnswer = ans.split(',').map(s => s.trim().toUpperCase()).filter(s => s);
        q.type = 'mcq';
    } else {
        q.correctAnswer = ans;
        if (/^[A-D]$/i.test(ans) && q.options.length > 0) q.type = 'mcq';
    }
    saveAllAsync().catch(console.error);
    closeModalStr('edit-question-modal');
    showQuestionList();
}

export function startPracticeWithQuestion(questions, index, opts = null) {
    // Vault (error-matrix) items must go through the SR drawer, never the
    // standard practice modal: the modal's practiceSubmit path calls
    // calculateEloMigration, which nudges easeFactor and stamps the memory
    // kernel — but nothing on that path ever writes currentInterval /
    // nextReviewAt / isMastered. A vault question therefore earned an
    // ease-factor bump with NO schedule attached, so it could never become
    // due again. The SR drawer (submitPracticeLog) is the single writer of
    // the schedule, so vault items are routed there.
    // Vault identity is by id, not object identity: directive quest rows are
    // cloned ({...q}) so indexOf() misses them and they slipped back to the
    // modal, re-creating the no-schedule EF bump this gate exists to prevent.
    const _bankIds = new Set(
        AppState.questionBank.filter(b => b && b.id != null).map(b => String(b.id))
    );
    const _isVault = q => !!q && q.id != null && _bankIds.has(String(q.id))
        && (q.errorReason || q.status === 'error' || q.status === 'wrong');
    // The requested card wins: a vault card goes straight to the SR drawer.
    // Otherwise strip vault items out of the standard queue so a Grind run
    // cannot walk from an untouched card into a vault card (which earned the
    // EF bump with no schedule). The non-vault remainder keeps its order and
    // the start index is remapped onto it.
    const _requested = Array.isArray(questions) ? questions[index] : null;
    if (_isVault(_requested)) {
        openPracticeDrawer(_requested.id);
        return;
    }
    if (Array.isArray(questions) && questions.some(_isVault)) {
        const _filtered = questions.filter(q => !_isVault(q));
        if (_filtered.length === 0) {
            const _vaultAt = questions.findIndex(_isVault);
            openPracticeDrawer(questions[_vaultAt].id);
            return;
        }
        // Remap: count non-vault entries at or before the requested index.
        let _seen = 0;
        for (let i = 0; i <= index && i < questions.length; i++) {
            if (!_isVault(questions[i])) _seen++;
        }
        questions = _filtered;
        index = Math.max(0, Math.min(_seen - 1, _filtered.length - 1));
    }
    // Standard list entry — a mode left armed (e.g. ✕-closed mid-run) must not
    // leak its footer/nav state into this session.
    const firstQ = Array.isArray(questions) ? questions[index] || questions[0] : null;
    _resetSessionRecap({ subject: firstQ && firstQ.subject, chapter: firstQ && firstQ.chapter, mode: 'standard' });
    AppState.practiceFlowMode = 'standard';
    AppState._flowSessionActive = false;
    _stampServedMode('standard');
    _destroyLiveFlowSlider();
    _modeAdaptive.targetPwin = null;
    _pqClearFailBeat();
    _pqResetRematchSession();
    _pqStandardMaxIdx = index;
    AppState.practiceQuestions = questions;
    AppState.currentPracticeIndex = index;
    AppState.practiceSubmittedFlags = new Array(questions.length).fill(false);
    AppState._pqHealthByIdx = {};
    AppState._pqEloByIdx = {};
    AppState._pqCritByIdx = {};
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};
    AppState._pqHealthBefore = null;
    AppState._pqElo = null;
    window._pendingSolveConfidence = null;
    if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqRevealBypassedMcqByIdx = {};
    AppState.practiceDisplayOffset = (opts && opts.displayOffsetSecs) ? Math.max(0, opts.displayOffsetSecs | 0) : 0;
    updatePracticeTimerDisplay();
    AppState.practiceTimer = setInterval(() => {
        _tickPracticeTimerSecond();
        updatePracticeTimerDisplay();
    }, 1000);
    renderPracticeQuestionModal();
    _renderModeFooter();
    openModal('practice-modal');
    AppState.photoHidden = false;
    { const _hb = document.getElementById('hide-photo-toggle'); if (_hb) _hb.innerHTML = '🖼&nbsp;&nbsp;Hide Image'; }
}

// ==================== CHUBBY CUSTOM BLITZ RUNNER ====================

function _syncBlitzHud() {
    const hud = document.getElementById('pq-blitz-hud');
    if (!hud) return;
    const blitz = AppState.chubbyBlitz;
    if (!blitz) {
        hud.hidden = true;
        hud.textContent = '';
        hud.classList.remove('is-warn', 'is-crit');
        return;
    }
    const idx = Math.max(0, Number(AppState.currentPracticeIndex) || 0);
    const total = Array.isArray(AppState.practiceQuestions) ? AppState.practiceQuestions.length : (blitz.recordRef?.plannedCount || 1);
    const stepStr = `${Math.min(idx + 1, total)}/${total}`;
    if (blitz.durationSecs > 0) {
        const rem = Math.max(0, Math.round(blitz.remainingSecs));
        const m = Math.floor(rem / 60);
        const s = rem % 60;
        const tStr = `${m}:${String(s).padStart(2, '0')}`;
        hud.textContent = `◈ ${tStr} · ${stepStr}`;
        hud.classList.toggle('is-warn', rem <= Math.max(60, Math.round(blitz.durationSecs * 0.2)) && rem > 30);
        hud.classList.toggle('is-crit', rem <= 30);
    } else {
        hud.textContent = `◈ ${stepStr}`;
        hud.classList.remove('is-warn', 'is-crit');
    }
    hud.hidden = false;
}

function _recordChubbyBlitzItem(idx, q, { isCorrect, solveSecs = 0, eloResult = null, vaultRes = null, hbRes = null } = {}) {
    const blitz = AppState.chubbyBlitz;
    if (!blitz || !blitz.recordRef || !q) return;
    const meta = blitz.questionMeta && blitz.questionMeta[idx] ? blitz.questionMeta[idx] : {};
    const qid = q.id != null ? String(q.id) : String(meta.qid || '');
    const runSecs = Math.max(0, Math.round(Number(solveSecs) || 0));
    const prevSecs = Math.max(0, Math.round(Number(meta.prevTimeSecs) || 0));

    const item = {
        qid,
        subject: _normalizeSubjectKey(q.subject),
        chapter: q.chapter || 'Uncategorized',
        tier: getEloBand(Number(q.qElo))?.split('_')[0] || 'Unrated',
        wasVault: Boolean(meta.wasVault),
        result: isCorrect ? 'correct' : 'incorrect',
        prevTimeSecs: prevSecs,
        runTimeSecs: runSecs,
        eloDelta: eloResult && Number.isFinite(Number(eloResult.userDelta)) ? Math.round(Number(eloResult.userDelta)) : 0,
        earlyReviewGuarded: Boolean(vaultRes && vaultRes.earlyReviewGuarded),
        logId: vaultRes && vaultRes.logId ? vaultRes.logId : null,
        friction: vaultRes && Array.isArray(vaultRes.frictionUsed) ? [...vaultRes.frictionUsed] : (isCorrect ? ['PERFECT'] : []),
        hbCredited: Boolean(hbRes && hbRes.credited),
        hbReason: hbRes && (hbRes.antiExploitReason || hbRes.reason) ? String(hbRes.antiExploitReason || hbRes.reason) : null,
        submittedAt: Date.now(),
    };

    const items = Array.isArray(blitz.recordRef.items) ? blitz.recordRef.items : [];
    const existingIdx = items.findIndex(it => it && String(it.qid) === qid);
    if (existingIdx >= 0) items[existingIdx] = item;
    else items.push(item);

    blitz.recordRef.items = items;
    blitz.recordRef.updatedAt = Date.now();
    blitz.recordRef.stats = {
        submitted: items.length,
        correct: items.filter(it => it.result === 'correct').length,
        wrong: items.filter(it => it.result === 'incorrect').length,
        timedOut: blitz.recordRef.stats?.timedOut || 0,
        totalRunSecs: items.reduce((s, it) => s + (Number(it.runTimeSecs) || 0), 0),
        totalPrevSecs: items.reduce((s, it) => s + (Number(it.prevTimeSecs) || 0), 0),
    };
}

export function startChubbyBlitzSession(spec = {}) {
    const ids = Array.isArray(spec.questionIds) ? spec.questionIds.map(String) : [];
    const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
    const liveById = new Map(bank.filter(q => q && q.id != null).map(q => [String(q.id), q]));
    const liveQuestions = [];
    for (const id of ids) {
        const q = liveById.get(id);
        if (q && !liveQuestions.includes(q)) liveQuestions.push(q);
    }
    if (liveQuestions.length === 0) return null;

    if (AppState.chubbyBlitz && !AppState.chubbyBlitz.tearingDown) {
        try { finishChubbyBlitzSession('aborted'); } catch (_) {}
    }

    const nowMs = Date.now();
    const sessionId = `blitz_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    const durationSecs = Number.isFinite(Number(spec.durationSecs)) && Number(spec.durationSecs) > 0
        ? Math.round(Number(spec.durationSecs))
        : 0;

    const record = {
        sessionId,
        title: String(spec.title || `Custom Blitz (${liveQuestions.length})`),
        sourcePrompt: String(spec.sourcePrompt || ''),
        kind: 'blitz',
        status: 'in_progress',
        durationSecs,
        startedAt: nowMs,
        endedAt: null,
        updatedAt: nowMs,
        plannedCount: liveQuestions.length,
        plannedQids: liveQuestions.map(q => String(q.id)),
        items: [],
        stats: {
            submitted: 0,
            correct: 0,
            wrong: 0,
            timedOut: 0,
            totalRunSecs: 0,
            totalPrevSecs: 0,
        },
    };

    // Write status: 'in_progress' immediately at launch (protects against tab kill / crash)
    AppState.chubbyPractices = mergeChubbyPractices([record], AppState.chubbyPractices, 200);
    saveAllAsync().catch(console.error);
    flushSaves().catch(console.error);

    const questionMeta = liveQuestions.map((q) => {
        const wasVault = Boolean(q && (q.errorReason || q.status === 'error' || q.status === 'wrong'));
        return {
            qid: String(q.id),
            wasVault,
            prevTimeSecs: Math.max(0, Math.round(Number(q.timeTaken) || 0)),
            preSnap: wasVault ? captureVaultPreSnapshot(q) : null,
        };
    });

    const firstQ = liveQuestions[0];
    _resetSessionRecap({ subject: firstQ && firstQ.subject, chapter: firstQ && firstQ.chapter, mode: 'standard' });
    AppState.practiceFlowMode = 'standard';
    AppState._flowSessionActive = false;
    _stampServedMode('standard');
    _destroyLiveFlowSlider();
    _modeAdaptive.targetPwin = null;
    _pqClearFailBeat();
    _pqResetRematchSession();
    _pqStandardMaxIdx = 0;

    AppState.chubbyBlitz = {
        sessionId,
        title: record.title,
        durationSecs,
        remainingSecs: durationSecs,
        timerId: null,
        startedAt: nowMs,
        questionMeta,
        recordRef: record,
        tearingDown: false,
    };

    AppState.practiceQuestions = liveQuestions;
    AppState.currentPracticeIndex = 0;
    AppState.practiceSubmittedFlags = new Array(liveQuestions.length).fill(false);
    AppState._pqHealthByIdx = {};
    AppState._pqEloByIdx = {};
    AppState._pqCritByIdx = {};
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};
    AppState._pqHealthBefore = null;
    AppState._pqElo = null;
    window._pendingSolveConfidence = null;

    if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqRevealBypassedMcqByIdx = {};
    AppState.practiceDisplayOffset = 0;
    updatePracticeTimerDisplay();
    AppState.practiceTimer = setInterval(() => {
        _tickPracticeTimerSecond();
        updatePracticeTimerDisplay();
    }, 1000);

    if (durationSecs > 0) {
        AppState.chubbyBlitz.timerId = setInterval(() => {
            const b = AppState.chubbyBlitz;
            if (!b || b.tearingDown) return;
            b.remainingSecs = Math.max(0, b.remainingSecs - 1);
            _syncBlitzHud();
            if (b.remainingSecs <= 0) {
                finishChubbyBlitzSession('timed_out');
            }
        }, 1000);
    }

    renderPracticeQuestionModal();
    _renderModeFooter();
    openModal('practice-modal');
    _syncBlitzHud();
    AppState.photoHidden = false;
    { const _hb = document.getElementById('hide-photo-toggle'); if (_hb) _hb.innerHTML = '🖼&nbsp;&nbsp;Hide Image'; }
    return sessionId;
}

export function finishChubbyBlitzSession(reason = 'completed') {
    const blitz = AppState.chubbyBlitz;
    if (!blitz || blitz.tearingDown) return null;
    blitz.tearingDown = true;

    const sessionId = blitz.sessionId;
    try {
        try {
            const curIdx = AppState.currentPracticeIndex;
            const curQ = (AppState.practiceQuestions && curIdx != null) ? AppState.practiceQuestions[curIdx] : null;
            _markAbandonedRevealPeek(curQ, curIdx);
        } catch (_) {}

        const rec = blitz.recordRef;
        if (rec) {
            const submittedCount = Array.isArray(rec.items) ? rec.items.length : 0;
            rec.status = (reason === 'timed_out' || reason === 'completed' || reason === 'aborted')
                ? reason
                : (submittedCount >= rec.plannedCount ? 'completed' : 'aborted');
            rec.endedAt = Date.now();
            rec.updatedAt = rec.endedAt;
            rec.stats = rec.stats || { submitted: submittedCount, correct: 0, wrong: 0, timedOut: 0, totalRunSecs: 0, totalPrevSecs: 0 };
            rec.stats.submitted = submittedCount;
            rec.stats.timedOut = Math.max(0, (rec.plannedCount || 0) - submittedCount);
            AppState.chubbyPractices = mergeChubbyPractices([rec], AppState.chubbyPractices, 200);
        }
        saveAllAsync().catch(console.error);
        flushSaves().catch(console.error);
    } finally {
        if (blitz.timerId) {
            try { clearInterval(blitz.timerId); } catch (_) {}
            blitz.timerId = null;
        }
        if (AppState.practiceTimer) {
            try { clearInterval(AppState.practiceTimer); } catch (_) {}
            AppState.practiceTimer = null;
        }
        AppState.chubbyBlitz = null;
        AppState._pqPendingSelfReportByIdx = {};
        AppState._pqRevealBypassedMcqByIdx = {};
        AppState._frozenActiveSeconds = 0;
        AppState.practiceDisplayOffset = 0;
        AppState._flowSessionActive = false;
        _stampServedMode('standard');
        _syncBlitzHud();

        try { closeModalStr('practice-modal'); } catch (_) {}
        try { document.body.classList.remove('pq-active', 'immersive-active'); } catch (_) {}
        try { SessionFocus.release('practice'); } catch (_) {}
        _pqClearFailBeat();
        AppState._pqHealthByIdx = {};
        AppState._pqEloByIdx = {};
        AppState._pqCritByIdx = {};
        AppState._pqAttemptSnapByIdx = {};
        AppState._pqKeyUpdatedByIdx = {};
        AppState._pqHealthBefore = null;
        AppState._pqElo = null;
        window.__lastQuestionPickedWithLifeline = false;
        window._pendingSolveConfidence = null;
        try { _clearModeHistory(); } catch (_) {}
        try { _pqResetRematchSession(); } catch (_) {}

        try {
            const qListView = document.getElementById('practice-question-list-view');
            if (qListView && qListView.classList.contains('active')) showQuestionList();
            const chView = document.getElementById('practice-chapters-view');
            if (chView && chView.classList.contains('active')) renderChaptersList();
        } catch (_) {}
    }

    try {
        setTimeout(() => {
            try {
                if (typeof window !== 'undefined' && window.Chubby && typeof window.Chubby.openPracticeAutopsy === 'function') {
                    window.Chubby.openPracticeAutopsy(sessionId);
                }
            } catch (_) {}
        }, 60);
    } catch (_) {}

    return sessionId;
}

// ==================== BOUNTY HUNT ====================
export function getHistoricalBountyTimeLimit(q) {
    return 180;
}

/**
 * Rail/boot visibility for the Daily Bounty entry point. The assignment ran at
 * boot but NOTHING ever opened the modal (dead wiring — audit CRITICAL), so
 * the daily bounty silently never started. The rail button is the reachable
 * trigger; it shows only while a bounty is live.
 */
export function refreshBountyRail() {
    const btn = document.getElementById('bounty-rail-btn');
    if (btn) {
        const pending = !AppState.bounty.done && AppState.bounty.active && !!AppState.bounty.questionId;
        btn.style.display = pending ? 'inline-block' : 'none';
    }
    try { renderArenaOrdersStrip(); } catch (_) {}
}

/** User-facing opener — explains itself when nothing is live instead of dying quietly. */
export function openDailyBounty() {
    if (AppState.bounty.done || !AppState.bounty.active || !AppState.bounty.questionId) {
        alert('No live bounty right now.\n\nMiss a marked-wrong review and tomorrow\'s Bounty Boss picks itself.');
        return;
    }
    openBountyModal(AppState.bounty.questionId);
}

export function openBountyModal(questionId) {
    const q = AppState.questionBank.find(item => item.id != null && String(item.id) === String(questionId));
    if (!q) return;
    const today = todayLocalKey();
    AppState.bounty.date = today;
    AppState.bounty.active = true;
    AppState.bounty.questionId = q.id;
    AppState.bounty.timeLimit = getHistoricalBountyTimeLimit(q);
    window._pendingBountyId = q.id;
    const limitEl = document.getElementById('bounty-time-limit');
    if (limitEl) limitEl.textContent = formatTime(AppState.bounty.timeLimit);
    openModal('bounty-modal');
}

export function tryAssignDailyBounty(questionId) {
    const today = todayLocalKey();
    if (AppState.bounty.date === today && AppState.bounty.questionId && AppState.bounty.questionId.toString() === questionId.toString()) return;

    const candidates = AppState.questionBank.filter(q =>
        (q.status === 'error' || q.status === 'wrong') &&
        q.timeTaken > 0 &&
        (!q.bountyLockUntil || new Date(q.bountyLockUntil).getTime() <= Date.now())
    );
    const q = questionId
        ? candidates.find(item => item.id != null && String(item.id) === String(questionId))
        : candidates[0];
    if (!q) return;

    AppState.bounty.date = today;
    AppState.bounty.active = true;
    AppState.bounty.questionId = q.id;
    AppState.bounty.timeLimit = getHistoricalBountyTimeLimit(q);

    window._bountyQuestion = q;
    window._bountyTimeLimit = AppState.bounty.timeLimit;
    AppState.bountyMode = true;
    _pqClearFailBeat();
    _pqResetRematchSession();
    _resetSessionRecap({ subject: q && q.subject, chapter: q && q.chapter, mode: 'hardcore' });
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};

    AppState.practiceQuestions = [q];
    AppState.currentPracticeIndex = 0;
    AppState.practiceSubmittedFlags = [false];
    if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqRevealBypassedMcqByIdx = {};
    updatePracticeTimerDisplay();
    AppState.practiceTimer = setInterval(() => {
        _tickPracticeTimerSecond();
        updatePracticeTimerDisplay();
        if (AppState.bountyMode && AppState.practiceSeconds >= AppState.bounty.timeLimit && !AppState.practiceSubmittedFlags[0]) {
            AppState.currentQ = q;
            AppState.currentQ.timeTaken = AppState.practiceSeconds;
            // Lock first-attempt result (bounty timeout = wrong first attempt).
            if (!AppState.currentQ.firstAttemptResult) AppState.currentQ.firstAttemptResult = 'incorrect';
            AppState.currentQ.status = 'wrong';
            saveAllAsync().catch(console.error);
            AppState.practiceSubmittedFlags[0] = true;
            _recordSessionRecap(q, false, AppState.practiceSeconds);
            try { SessionRecap.noteElo(q, -15); } catch (_) {}
            // ⏱ Converge the timed-out bounty attempt's practice time into the
            // daily/subjective study counters (runs exactly once — flag is true).
            _injectPracticeTimeIntoStudySecs();
            clearInterval(AppState.practiceTimer);
            evaluateBountyOutcome(false);
        }
    }, 1000);

    renderPracticeQuestionModal();
    openModal('practice-modal');
    AppState.photoHidden = false;
    { const _hb3 = document.getElementById('hide-photo-toggle'); if (_hb3) _hb3.innerHTML = '🖼&nbsp;&nbsp;Hide Image'; }
    closeModalStr('bounty-modal');
}

export function assignDailyBountyIfNeeded() {
    const today = todayLocalKey();

    if (AppState.bounty.date !== today) {
        AppState.bounty.date = today;
        AppState.bounty.active = false;
        AppState.bounty.questionId = null;
        AppState.bounty.timeLimit = 0;
        AppState.bounty.done = false;
    }

    if (AppState.bounty.done) return;
    if (AppState.bounty.active && AppState.bounty.questionId) return;

    const candidates = AppState.questionBank.filter(q =>
        (q.status === 'error' || q.status === 'wrong') &&
        (!q.bountyLockUntil || new Date(q.bountyLockUntil).getTime() <= Date.now())
    );
    if (candidates.length === 0) return;

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    AppState.bounty.date = today;
    AppState.bounty.active = true;
    AppState.bounty.questionId = chosen.id;
    AppState.bounty.timeLimit = getHistoricalBountyTimeLimit(chosen);
    window._pendingBountyId = chosen.id;
    window._bountyQuestion = chosen;
    saveAllAsync().catch(console.error);
}

export function evaluateBountyOutcome(wasCorrect) {
    const q = window._bountyQuestion;
    if (!q) return;
    window._bountyQuestion = null;
    window._lastBountyRecap = { won: !!wasCorrect };
    try { SessionRecap.noteElo(q, wasCorrect ? 30 : -15); } catch (_) {}
    AppState.bountyMode = false;
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }

    if (wasCorrect) {
        window._justWonBounty = true;
        // Lock first-attempt result — only the first attempt counts for accuracy.
        if (!q.firstAttemptResult) q.firstAttemptResult = 'correct';
        q.status = 'solved';
        changeCount(q.subject, 1);
        // Ledger of what THIS question put into the global counters, so
        // removeErrorLog / _purgeDeletedQuestion can hand it back instead of
        // leaving the user's solved ring inflated forever. Same rule as the
        // SR drawer's log path (matrix.js) — one writer, one reversal.
        q._solvedCredit = (Number(q._solvedCredit) || 0) + 1;
        AppState.bounty.payoffCount = 3;
        AppState.practiceCorrectStreak = Math.max(AppState.practiceCorrectStreak, 5);
        updateStreakVisualizer();
        (window.__jmaxAppToast || alert)('🔥 CLUTCHED! Bounty demolished — tripled payoff active.');
    } else {
        q.bountyLockUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        q.criticalDeficit = true;
        updateUI();

        (window.__jmaxAppToast || alert)('❌ COOKED. Bounty timed out — problem locked out 24h.');
    }

    AppState.bounty.done = true;
    AppState.bounty.active = false;
    saveAllAsync().catch(console.error);
    try { refreshBountyRail(); } catch (_) {}
    renderErrorMatrixFromBank();
    closePracticeModal();
}

export function startBountySessionFromModal() {
    const qId = window._pendingBountyId || AppState.bounty.questionId;
    if (!qId) return;

    const q = AppState.questionBank.find(item => item.id != null && String(item.id) === String(qId));
    if (!q) return;

    // The bounty pool is drawn from `status === 'error' || status === 'wrong'`
    // — i.e. it is ALWAYS vault items. Presenting one through the standard
    // practice modal ran calculateEloMigration (moving EF/qElo/stability and
    // stamping the memory kernel) but never computeSR, so the card's
    // currentInterval/nextReviewAt/isMastered/historyLogs stayed frozen while
    // its EF kept drifting — it could never become due again. Route it to the
    // SR drawer, the single writer of the schedule. The bounty state machine
    // below still owns the win/loss bookkeeping; the drawer's own submit path
    // writes the schedule, and evaluateBountyOutcome is reached from
    // practiceSubmit's bounty hooks and the timeout arm.
    if (q.errorReason || q.status === 'error' || q.status === 'wrong') {
        _armBountySession(q);
        openPracticeDrawer(q.id);
        closeModalStr('bounty-modal');
        return;
    }

    _armBountySession(q);
    renderPracticeQuestionModal();
    openModal('practice-modal');
    AppState.photoHidden = false;
    document.getElementById('hide-photo-toggle').textContent = '📷 Hide Image';
    closeModalStr('bounty-modal');
}

// Arms the bounty state machine for one question: today's bounty identity, the
// per-item time limit, the standard practice queue of one, and the 1s timer
// whose expiry is a WRONG first attempt. Presentation is the caller's choice —
// the SR drawer for vault items (which own the SM-2 schedule), the practice
// modal otherwise — so this is deliberately the only shared part.
function _armBountySession(q) {
    AppState.bounty.date = todayLocalKey();
    AppState.bounty.active = true;
    AppState.bounty.questionId = q.id;
    AppState.bounty.timeLimit = getHistoricalBountyTimeLimit(q);
    window._bountyQuestion = q;
    window._bountyTimeLimit = AppState.bounty.timeLimit;
    AppState.bountyMode = true;
    _pqClearFailBeat();
    _pqResetRematchSession();
    _resetSessionRecap({ subject: q && q.subject, chapter: q && q.chapter, mode: 'hardcore' });
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};

    AppState.practiceQuestions = [q];
    AppState.currentPracticeIndex = 0;
    AppState.practiceSubmittedFlags = [false];
    if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqRevealBypassedMcqByIdx = {};
    updatePracticeTimerDisplay();
    AppState.practiceTimer = setInterval(() => {
        _tickPracticeTimerSecond();
        updatePracticeTimerDisplay();
        if (AppState.bountyMode && AppState.practiceSeconds >= AppState.bounty.timeLimit && !AppState.practiceSubmittedFlags[0]) {
            AppState.currentQ = q;
            AppState.currentQ.timeTaken = AppState.practiceSeconds;
            // Lock first-attempt result (bounty timeout = wrong first attempt).
            if (!AppState.currentQ.firstAttemptResult) AppState.currentQ.firstAttemptResult = 'incorrect';
            AppState.currentQ.status = 'wrong';
            saveAllAsync().catch(console.error);
            AppState.practiceSubmittedFlags[0] = true;
            _recordSessionRecap(q, false, AppState.practiceSeconds);
            try { SessionRecap.noteElo(q, -15); } catch (_) {}
            // ⏱ Converge the timed-out bounty attempt's practice time into the
            // daily/subjective study counters (runs exactly once — flag is true).
            _injectPracticeTimeIntoStudySecs();
            clearInterval(AppState.practiceTimer);
            evaluateBountyOutcome(false);
        }
    }, 1000);
}

function _tickPracticeTimerSecond() {
    AppState.practiceSeconds++;
    if (typeof document === 'undefined' || !document.hidden) {
        AppState.practiceActiveSeconds = (AppState.practiceActiveSeconds || 0) + 1;
    }
}

function _notifyHeartbeatFeedback(res, q) {
    if (!res || !res.antiExploitReason) return;
    const secs = AppState._frozenActiveSeconds || AppState.practiceActiveSeconds || 0;
    const subjLabel = q && q.subject ? q.subject.toUpperCase() : '';
    let msg = null;
    switch (res.antiExploitReason) {
        case 'blitz-floor':
            msg = `⚡ Blitz guard (${secs}s ${subjLabel}) — 0u. Slow down & read/work the problem.`;
            break;
        case 'tier-time-cap':
            msg = `⏱ Fast solve (${secs}s) scaled to +${res.weight.toFixed(2)}u.`;
            break;
        case 'easy-budget':
            msg = res.credited
                ? `📉 Easy-tier budget tapering (+${res.weight.toFixed(2)}u) — solve T3+ for full credit.`
                : '📉 Easy-tier daily budget full — solve T3+ problems for Heartbeat credit.';
            break;
        case 'velocity-throttle':
            msg = `⚡ High solve velocity — tapered to +${res.weight.toFixed(2)}u.`;
            break;
        case 'spray-lock':
            msg = `🛑 MCQ spray lock active (4+ fast misses) — +${res.weight.toFixed(2)}u (0.25×).`;
            break;
        case 'duplicate-content':
            msg = '♻️ Duplicate problem content already credited in the last 7 days (0u).';
            break;
        case 'low-substance':
            msg = res.credited
                ? `📝 Short/minimal problem capped at +${res.weight.toFixed(2)}u.`
                : '📝 Problem text/media too minimal for Heartbeat credit (0u).';
            break;
        case 'answer-peeked':
            msg = `👀 Answer peeked earlier — capped at +${res.weight.toFixed(2)}u (0.25×).`;
            break;
        case 'mcq-self-report':
            msg = `👁 Revealed MCQ without selecting — capped at +${res.weight.toFixed(2)}u (0.50×).`;
            break;
        case 'blitz-fail-dissect':
            msg = '⚡ Sub-floor quick miss cannot be dissected for credit today (0u).';
            break;
    }
    if (msg) _appToast(msg);
}

function _markAbandonedRevealPeek(q, idx) {
    if (!q || idx == null) return;
    if (q._hbRevealedPending && AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[idx]) {
        q._hbAnswerPeeked = true;
        delete q._hbRevealedPending;
        saveAllAsync().catch(console.error);
    }
}

export function updatePracticeTimerDisplay() {
    const totalSecs = (AppState.practiceSeconds || 0) + (AppState.practiceDisplayOffset || 0);
    let m = Math.floor(totalSecs / 60),
        s = totalSecs % 60;
    const el = document.getElementById('question-timer');
    if (el) el.innerText = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    try { _pqUpdatePace(); } catch (_) {}
}

export function toggleOriginalPhoto() {
    AppState.photoHidden = !AppState.photoHidden;
    const t = document.getElementById('hide-photo-toggle');
    if (t) t.innerHTML = AppState.photoHidden ? '🖼&nbsp;&nbsp;Show Image' : '🖼&nbsp;&nbsp;Hide Image';
    renderPracticeQuestionModal();
}

// ── Answer display for reveal banners ──────────────────────────────────────
// Answers come out of extraction as plain text, $...$-delimited LaTeX, or raw
// delimiter-less LaTeX (e.g. "\frac{1}{2}"). This helper escapes for safe
// innerHTML and auto-wraps bare LaTeX so the global KaTeX watchdog hydrates it.
export function answerMathHTML(raw) {
    if (raw == null) raw = '';
    let s = String(Array.isArray(raw) ? raw.join(', ') : raw);
    // JSON extraction can leave doubled backslashes ("\\frac") in stored answers;
    // collapse runs to a single backslash so KaTeX sees valid LaTeX instead of
    // parsing "\\" as a line-break and rendering "frac" character-by-character.
    s = s.replace(/\\+n/g, '\n').replace(/\\\\(?=[a-zA-Z{}])/g, '\\');
    const esc = escapeHtml(s);
    if (/\$|\\\(|\\\[/.test(s)) return esc;                       // delimited — watchdog hydrates as-is
    if (/\\[a-zA-Z]{2,}/.test(s) || /[\^_][{}0-9a-zA-Z]/.test(s)) return '$' + esc + '$'; // bare LaTeX — wrap
    return esc;                                                   // plain text
}

// ── Keep-going nudge ────────────────────────────────────────────────────
// Brief progress view on a correct solve: how many more questions till
// today's daily target for this subject + a nudge. Text-only, no systems.
// Mirrors the dashboard's own "N to go" language: Directive contract when
// live, solved ÷ activeTargets fallback otherwise. By the time the correct
// banner renders, this solve is already counted — no delta needed.
const _PM_KEEP_GOING_LINES = ['keep going', 'stay locked in', 'one at a time', 'keep rolling'];
function _targetKeepGoingHTML(subject) {
    try {
        const sub = _normalizeSubjectKey(subject);
        const tgt = (AppState.activeTargets && AppState.activeTargets[sub]) || 0;
        const done = (solved && solved[sub]) || 0;
        const left = Math.max(0, tgt - done);
        if (left === 0) return '<div class="pm-keep-going">✨ Daily target smashed</div>';
        const line = _PM_KEEP_GOING_LINES[left % _PM_KEEP_GOING_LINES.length];
        return `<div class="pm-keep-going">🎯 ${left} more to today's target — ${line}</div>`;
    } catch (_) { return '<div class="pm-keep-going">💪 keep going</div>'; }
}

// ── Pure-Display Flow Blueprint Helpers ─────────────────────────────────────
function _pqFindSubpartMarkers(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    // Mask inline LaTeX math and editorial bracket notes like [see Figure (a) to (c)]
    // with spaces of equal length so character indices map cleanly back to rawText.
    const masked = rawText
        .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*?\$|\\\[[\s\S]*?\\\]|\\\(.*?\\\)|\[[^\]\n]{1,200}\]/g, m => ' '.repeat(m.length));

    const REF_WORDS_RE = /\b(?:Figure|Figures|Fig\.?|Diagram|Diagrams|Graph|Graphs|Table|Tables|Part|Parts|Plot|Plots|Curve|Curves|Step|Steps|Eqn?s?\.?|see|in|from|to|vs\.?|versus)$/i;
    const isRefContext = (idx) => {
        const before = masked.slice(Math.max(0, idx - 32), idx).replace(/\s+$/, '');
        return REF_WORDS_RE.test(before);
    };

    const collectSequence = (seqTokens) => {
        const found = [];
        let cursor = 0;
        for (let i = 0; i < seqTokens.length; i++) {
            const tok = seqTokens[i];
            const re = new RegExp(`(?:^|(?<=\\s))\\(${tok}\\)(?=\\s)`, 'gi');
            re.lastIndex = cursor;
            let matched = null;
            let m;
            while ((m = re.exec(masked)) !== null) {
                if (isRefContext(m.index)) continue;
                if (found.length > 0 && (m.index - found[found.length - 1].end) < 6) continue;
                matched = {
                    token: rawText.slice(m.index, m.index + m[0].length),
                    index: m.index,
                    end: m.index + m[0].length
                };
                break;
            }
            if (!matched) {
                if (i === 0) return [];
                break;
            }
            found.push(matched);
            cursor = matched.end;
        }
        return found.length >= 2 ? found : [];
    };

    const letterSeq = collectSequence(['a', 'b', 'c', 'd', 'e']);
    const romanSeq = collectSequence(['i', 'ii', 'iii', 'iv', 'v']);
    if (letterSeq.length >= 2 && romanSeq.length >= 2) {
        return letterSeq[0].index <= romanSeq[0].index ? letterSeq : romanSeq;
    }
    return letterSeq.length >= 2 ? letterSeq : romanSeq;
}

export function _pqComputeDensity(rawText) {
    const s = typeof rawText === 'string' ? rawText.trim() : '';
    if (!s) return 'normal';
    const markers = _pqFindSubpartMarkers(s);
    const lines = s.split(/\n/).length;
    return (s.length >= 340 || markers.length >= 2 || lines >= 5) ? 'long' : 'normal';
}

export function _pqDecorateText(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
        let bodyText = raw.trim();
        let goalText = '';

        // Check for real monotonic subparts sequence (a)... (b)... or (i)... (ii)...
        const bodyMarkers = _pqFindSubpartMarkers(bodyText);
        if (bodyMarkers.length >= 2) {
            const subStart = bodyMarkers[0].index;
            const beforeSub = bodyText.slice(0, subStart).trim();
            let splitPos = subStart;
            if (beforeSub.length > 12) {
                const lastStop = Math.max(
                    beforeSub.lastIndexOf('. '),
                    beforeSub.lastIndexOf('.\n'),
                    beforeSub.lastIndexOf('\n'),
                    beforeSub.lastIndexOf(':')
                );
                if (lastStop !== -1) {
                    const candidate = beforeSub.slice(lastStop + 1).trim();
                    if (/^(?:Calculate|Find|Estimate|Determine|Draw|Compute)\b/i.test(candidate)) {
                        splitPos = lastStop + 1;
                    }
                }
                goalText = bodyText.slice(splitPos).trim();
                bodyText = bodyText.slice(0, splitPos).trim();
            }
        }

        // Helper to detect trailing bracketed/parenthesized hint blocks like:
        // [Given cos 36° = ...] or (Use g = 10 m/s²)
        const isTrailingHint = (str) => {
            if (!str || typeof str !== 'string') return false;
            const s = str.trim();
            if (!s || s.length > 300) return false;
            const startsBracket = s.startsWith('[') || s.startsWith('(');
            const endsBracket = /[\])][.;]?$/.test(s);
            if (!startsBracket || !endsBracket) return false;
            if (/^(?:\[|\()(?:Given|Use|Take|Assume|Note|Where|Hint|Constant|Data)\b/i.test(s)) return true;
            if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('[') && s.endsWith('].'))) return true;
            if ((s.startsWith('(') && s.endsWith(')')) || (s.startsWith('(') && s.endsWith(').'))) return true;
            return false;
        };

        // Check trailing ? (including when followed by a bracketed/parenthesized hint)
        if (!goalText) {
            const qmIndex = bodyText.lastIndexOf('?');
            if (qmIndex !== -1) {
                const afterQm = bodyText.slice(qmIndex + 1).trim();
                const hasTrailingHint = isTrailingHint(afterQm);
                if (afterQm === '' || hasTrailingHint) {
                    const textBeforeQm = bodyText.slice(0, qmIndex);
                    const prevStop = Math.max(
                        textBeforeQm.lastIndexOf('. '),
                        textBeforeQm.lastIndexOf('.\n'),
                        textBeforeQm.lastIndexOf('\n'),
                        textBeforeQm.lastIndexOf('? '),
                        textBeforeQm.lastIndexOf('?\n'),
                        textBeforeQm.lastIndexOf('! '),
                        textBeforeQm.lastIndexOf('!\n')
                    );
                    if (prevStop > 12) {
                        const splitPos = (textBeforeQm[prevStop] === '.' || textBeforeQm[prevStop] === '?' || textBeforeQm[prevStop] === '!') ? prevStop + 1 : prevStop;
                        goalText = bodyText.slice(splitPos).trim();
                        bodyText = bodyText.slice(0, splitPos).trim();
                    }
                }
            }
        }

        // Check trailing imperative sentence
        if (!goalText) {
            let searchTarget = bodyText;
            let trailingHint = '';
            const lastBracket = Math.max(bodyText.lastIndexOf('['), bodyText.lastIndexOf('('));
            if (lastBracket !== -1) {
                const potentialHint = bodyText.slice(lastBracket).trim();
                if (isTrailingHint(potentialHint)) {
                    trailingHint = bodyText.slice(lastBracket);
                    searchTarget = bodyText.slice(0, lastBracket).trim();
                }
            }
            const prevStop = Math.max(
                searchTarget.lastIndexOf('. '),
                searchTarget.lastIndexOf('.\n'),
                searchTarget.lastIndexOf('\n'),
                searchTarget.lastIndexOf('? '),
                searchTarget.lastIndexOf('?\n'),
                searchTarget.lastIndexOf('! '),
                searchTarget.lastIndexOf('!\n')
            );
            if (prevStop > 12) {
                const splitPos = (searchTarget[prevStop] === '.' || searchTarget[prevStop] === '?' || searchTarget[prevStop] === '!') ? prevStop + 1 : prevStop;
                const candidate = searchTarget.slice(splitPos).trim();
                if (/^(?:Calculate|Find|Estimate|Determine|Draw|Compute)\b/i.test(candidate)) {
                    goalText = (candidate + (trailingHint ? ' ' + trailingHint.trim() : '')).trim();
                    bodyText = bodyText.slice(0, splitPos).trim();
                }
            }
        }

        const highlightPart = (txt) => {
            const parts = txt.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$|\\\[[\s\S]*?\\\]|\\\(.*?\\\))/g);
            let res = parts.map(p => {
                if (!p) return '';
                if (p.startsWith('$') || p.startsWith('\\(') || p.startsWith('\\[')) {
                    return `<span class="math-inline">${escapeHtml(p)}</span>`;
                }
                let esc = escapeHtml(p);
                // Units and short variable assignments: nowrap
                esc = esc.replace(
                    /\b((?:[0-9]+(?:\.[0-9]+)?|[Oo]ne|[Tt]wo|[Tt]hree|[Ff]our|[Ff]ive)\s*(?:kW\/m[²2]|W\/m[²2]|kW|MW|GW|km|cm|mm|μm|nm|m|kg|g|mg|s|ms|μs|ns|K|mol|mmol|J|kJ|MJ|N|kN|Pa|kPa|MPa|V|mV|kV|W|Hz|kHz|MHz|GHz|°C|Ω|kΩ|MΩ|T|mT|h₀|m\/s[²2]?|km\/h|meter|metre|meters|metres|seconds?|minutes?|hours?|moles?)(?:\b|(?<=[²2]))|[A-Za-z](?:_[A-Za-z0-9]+)?\s*=\s*[0-9]+(?:\.[0-9]+)?\s*(?:km|cm|mm|m|kg|g|s|K|J|N|W|V|Pa|Hz|kW|kJ)?\b)/gi,
                    '<span class="param-highlight ph-nowrap">$1</span>'
                );
                // Physics terms
                esc = esc.replace(
                    /\b(monoatomic\s+gas|ideal\s+monoatomic\s+gas|ideal\s+gas|negligible|isothermal|adiabatic|frictionless|uniform)\b/gi,
                    '<span class="param-highlight">$1</span>'
                );
                return esc;
            }).join('');

            // Strip gaps before punctuation
            res = res.replace(/<\/span>\s+([.,;:!?)])/g, '</span>$1');
            res = res.replace(/(\()\s+<span class="param-highlight/g, '$1<span class="param-highlight');
            res = res.replace(/(\()\s+<span class="math-inline"/g, '$1<span class="math-inline"');

            // Tighten padding against adjoining parenthesis or punctuation
            res = res.replace(/(\()<span class="param-highlight([^">]*)">/g, '$1<span class="param-highlight$2 ph-tight-l">');
            res = res.replace(/<span class="param-highlight([^">]*)">([^<]+)<\/span>(?=[.,;:!?)'])/g, '<span class="param-highlight$1 ph-tight-r">$2</span>');

            return res;
        };

        const decorateSection = (sectionText) => {
            const markers = _pqFindSubpartMarkers(sectionText);
            if (markers.length < 2) return highlightPart(sectionText);

            let res = '';
            if (markers[0].index > 0) {
                const leadIn = sectionText.slice(0, markers[0].index).trim();
                if (leadIn) {
                    res += `<div class="pq-sub-lead">${highlightPart(leadIn)}</div>`;
                }
            }
            for (let k = 0; k < markers.length; k++) {
                const end = (k + 1 < markers.length) ? markers[k + 1].index : sectionText.length;
                const partContent = sectionText.slice(markers[k].end, end).trim();
                const partLabel = markers[k].token;
                res += `<div class="pq-subpart">` +
                    `<button type="button" class="pq-sub-label" aria-pressed="false" title="Mark ${escapeHtml(partLabel)} done">${escapeHtml(partLabel)}</button>` +
                    `<div class="pq-sub-body">${highlightPart(partContent)}</div>` +
                    `</div>`;
            }
            return res;
        };

        let out = decorateSection(bodyText);
        if (goalText) {
            const goalHasSub = _pqFindSubpartMarkers(goalText).length >= 2;
            out += ` <div class="question-goal${goalHasSub ? ' has-subparts' : ''}">${decorateSection(goalText)}</div>`;
        }
        return out;
    } catch (_) {
        return escapeHtml(raw);
    }
}
if (typeof window !== 'undefined') {
    window._pqDecorateText = _pqDecorateText;
    window._pqComputeDensity = _pqComputeDensity;
    if (!window._pqSubpartToggleBound && typeof document !== 'undefined') {
        window._pqSubpartToggleBound = true;
        document.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest && e.target.closest('.pq-stage .pq-sub-label');
            if (!btn) return;
            e.stopPropagation();
            const row = btn.closest('.pq-subpart');
            if (!row) return;
            const next = !row.classList.contains('is-checked');
            row.classList.toggle('is-checked', next);
            btn.setAttribute('aria-pressed', next ? 'true' : 'false');
        });
    }
}

function _pqUpdatePace() {
    try {
        const paceEl = document.getElementById('pq-pace');
        const modal = document.getElementById('practice-modal');
        if (!paceEl || !modal || !modal.classList.contains('active')) return;
        const submitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]);
        paceEl.style.opacity = '';
        paceEl.style.background = '';
        if (submitted) {
            paceEl.style.setProperty('--pq-pace-o', '0');
            return;
        }
        let targetSecs = AppState._pqTargetSecs;
        if (!targetSecs) {
            if (AppState.bountyMode && AppState.bounty && AppState.bounty.timeLimit) {
                targetSecs = AppState.bounty.timeLimit;
            } else if (AppState.currentQ) {
                targetSecs = _eloTargetSeconds(AppState.currentQ);
            }
            targetSecs = Math.max(60, targetSecs || 180);
            AppState._pqTargetSecs = targetSecs;
        }
        const secs = AppState.practiceSeconds || 0;
        const ratio = secs / targetSecs;
        if (ratio < 0.8) {
            paceEl.style.setProperty('--pq-pace-o', '0');
        } else {
            const factor = Math.min(1.0, (ratio - 0.8) / 0.2);
            paceEl.style.setProperty('--pq-pace-o', (0.2 + factor * 0.75).toFixed(2));
            if (factor >= 0.5) {
                paceEl.style.setProperty('--pq-pace-bg', 'var(--pq-pace-to)');
            } else {
                paceEl.style.setProperty('--pq-pace-bg', 'var(--pq-pace-from)');
            }
        }
    } catch (_) {}
}

function _pqSetContinueLabel(btn, isSuddenDeath) {
    if (!btn) return;
    const label = isSuddenDeath ? 'SETTLE DUEL' : 'NEXT PROBLEM';
    btn.innerHTML = `${label}<span class="pq-kbd-cap"> [SPACE]</span>`;
}

function _pqIsPendingSelfReport(q, idx) {
    return !!(AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[idx]);
}

function _pqIsGradedQuestion(q, idx) {
    if (!q || _pqIsPendingSelfReport(q, idx)) return false;
    return q.status === 'solved' || q.status === 'wrong' || q.status === 'error';
}

let _pqFailBeatUntil = 0;
let _pqFailBeatTimer = null;
let _pqRematchQueue = [];
let _pqSessionStep = 0;
let _pqActiveRematch = null;
let _pqRematchByIdx = {};
let _pqRematchFailedIds = new Set();
let _pqStandardMaxIdx = 0;

function _pqClearFailBeat() {
    if (_pqFailBeatTimer) {
        clearTimeout(_pqFailBeatTimer);
        _pqFailBeatTimer = null;
    }
    _pqFailBeatUntil = 0;
    try {
        [document.getElementById('practice-continue-btn'), document.getElementById('practice-next-btn')].forEach(btn => {
            if (!btn) return;
            btn.disabled = false;
            btn.classList.remove('is-beat-locked');
        });
    } catch (_) {}
}

function _pqArmFailBeat() {
    _pqClearFailBeat();
    _pqFailBeatUntil = Date.now() + 1200;
    try {
        [document.getElementById('practice-continue-btn'), document.getElementById('practice-next-btn')].forEach(btn => {
            if (!btn) return;
            btn.disabled = true;
            btn.classList.remove('is-beat-locked');
            try { void btn.offsetWidth; } catch (_) {}
            btn.classList.add('is-beat-locked');
        });
    } catch (_) {}
    _pqFailBeatTimer = setTimeout(() => {
        _pqFailBeatTimer = null;
        _pqFailBeatUntil = 0;
        try {
            [document.getElementById('practice-continue-btn'), document.getElementById('practice-next-btn')].forEach(btn => {
                if (!btn) return;
                btn.disabled = false;
                btn.classList.remove('is-beat-locked');
            });
        } catch (_) {}
    }, 1200);
}

function _pqResetRematchSession() {
    _pqRematchQueue = [];
    _pqSessionStep = 0;
    _pqActiveRematch = null;
    _pqRematchByIdx = {};
    _pqRematchFailedIds = new Set();
    _pqStandardMaxIdx = 0;
    AppState._pqRematchResultByIdx = {};
    AppState._pqReasonTappedByIdx = {};
    AppState._pqDissectCreditedByIdx = {};
    AppState._pqPriorPickByIdx = {};
    AppState._pqLastSubmitOutcome = null;
}

function _pqIsActiveRematch(q, idx) {
    if (!q) return null;
    if (_pqActiveRematch && _pqActiveRematch.q === q) return _pqActiveRematch;
    if (idx != null && _pqRematchByIdx && _pqRematchByIdx[idx] && _pqRematchByIdx[idx].q === q) {
        return _pqRematchByIdx[idx];
    }
    return null;
}

function _pqArmRematch(q, userAns) {
    if (!q || AppState.bountyMode) return;
    if (_pqIsActiveRematch(q, AppState.currentPracticeIndex)) return;
    const qid = q.id != null ? String(q.id) : null;
    if (qid && _pqRematchFailedIds.has(qid)) return;
    const alreadyQueued = _pqRematchQueue.some(item =>
        item && (item.q === q || (qid && item.q && item.q.id != null && String(item.q.id) === qid))
    );
    if (alreadyQueued) return;
    _pqRematchQueue.push({
        q,
        armedAtStep: _pqSessionStep,
        dueAtStep: _pqSessionStep + 4,
        priorPick: (userAns != null && String(userAns).trim() !== '') ? String(userAns).trim() : (q.lastWrongPick || null),
        armedAtMs: Date.now(),
    });
}

function _pqDisarmRematch(q) {
    if (!q) return;
    const qid = q.id != null ? String(q.id) : null;
    _pqRematchQueue = _pqRematchQueue.filter(item => {
        if (!item || !item.q) return false;
        if (item.q === q) return false;
        if (qid && item.q.id != null && String(item.q.id) === qid) return false;
        return true;
    });
}

function _pqPopDueRematch(allowEarly = false) {
    if (!_pqRematchQueue.length) return null;
    let matchIdx = _pqRematchQueue.findIndex(item => item && item.dueAtStep <= _pqSessionStep);
    if (matchIdx === -1 && allowEarly) {
        matchIdx = _pqRematchQueue.findIndex(item => item && item.armedAtStep + 1 < _pqSessionStep);
    }
    if (matchIdx === -1) return null;
    return _pqRematchQueue.splice(matchIdx, 1)[0] || null;
}

const _PQ_VALID_MISTAKE_REASONS = new Set(['conceptual', 'calculation', 'misread']);

function _pqAutoVaultWrong(q, userAns, idx) {
    if (!q || typeof q !== 'object') return;
    const priorPick = q.lastWrongPick ? String(q.lastWrongPick) : null;
    AppState._pqPriorPickByIdx = AppState._pqPriorPickByIdx || {};
    if (priorPick) AppState._pqPriorPickByIdx[idx] = priorPick;
    if (userAns != null && String(userAns).trim() !== '') {
        q.lastWrongPick = String(userAns).trim();
    }
    q.status = 'error';
    if (!q.errorReason) q.errorReason = 'conceptual';
    q.lastReviewedAt = new Date().toISOString();
    if (!(typeof q.createdAt === 'string' && q.createdAt && !isNaN(Date.parse(q.createdAt)))) {
        q.createdAt = new Date().toISOString();
    }
    if (typeof q.easeFactor !== 'number' || !isFinite(q.easeFactor)) {
        q.easeFactor = 2.5;
    }
    q.srUpdatedAt = Date.now();
    _pqSyncQuestionToBank(q);
    try { _invalidateMatrixCtx(); } catch (_) {}
    try { renderErrorMatrixFromBank(); } catch (_) {}
    try { renderChapterDecayGrid(); } catch (_) {}
}

function _pqTryCreditMistakeDissection(q, idx) {
    if (!q || idx == null) return null;
    if (AppState._pqDissectCreditedByIdx && AppState._pqDissectCreditedByIdx[idx]) return null;
    const tappedReason = AppState._pqReasonTappedByIdx && AppState._pqReasonTappedByIdx[idx];
    const note = String((q && q.dissectionNote) || '').trim();
    if (!tappedReason || note.length < 12) return null;

    let res = null;
    const activeSecs = AppState._frozenActiveSeconds || AppState.practiceActiveSeconds || 0;
    try {
        res = Heartbeat.recordProblemUnit(q, 'dissection', {
            reason: tappedReason,
            note,
            quickTag: true,
            activeSecs,
        });
    } catch (_) {}

    if (res && res.credited) {
        AppState._pqDissectCreditedByIdx = AppState._pqDissectCreditedByIdx || {};
        AppState._pqDissectCreditedByIdx[idx] = true;
        try {
            const row = document.querySelector('#practice-modal .pq-scar-row');
            if (row) row.classList.add('is-credited');
            const stEl = document.getElementById('pq-scar-status');
            if (stEl) stEl.textContent = '+70%';
        } catch (_) {}
        try { window.FX?.haptic?.(12); } catch (_) {}
        saveAllAsync().catch(console.error);
    } else if (res && res.antiExploitReason) {
        _notifyHeartbeatFeedback(res, q);
    } else if (res && res.reason === 'dissection-incomplete') {
        _appToast('📝 Add ≥12 chars & ≥3 real words to earn 70% dissection credit.');
    }
    return res;
}

function _pqApplyMistakeReason(reason) {
    if (!_PQ_VALID_MISTAKE_REASONS.has(reason)) return;
    const q = AppState.currentQ;
    const idx = AppState.currentPracticeIndex;
    if (!q) return;
    const submitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[idx]);
    if (!submitted || !_pqIsGradedQuestion(q, idx)) return;

    q.errorReason = reason;
    q.status = 'error';
    q.srUpdatedAt = Date.now();
    AppState._pqReasonTappedByIdx = AppState._pqReasonTappedByIdx || {};
    AppState._pqReasonTappedByIdx[idx] = reason;

    try { window.FX?.sound?.('tick'); } catch (_) {}
    try { window.FX?.haptic?.(12); } catch (_) {}
    _pqTryCreditMistakeDissection(q, idx);

    if (reason === 'calculation' || reason === 'misread') {
        _pqDisarmRematch(q);
    } else if (reason === 'conceptual') {
        const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
        _pqArmRematch(q, snap ? snap.userSelectedOption : null);
    }

    document.querySelectorAll('#practice-modal .pq-reason-strip [data-pq-reason]').forEach(btn => {
        const isActive = btn.dataset.pqReason === reason;
        btn.classList.toggle('is-set', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });

    _pqSyncQuestionToBank(q);
    saveAllAsync().catch(console.error);
    try { renderErrorMatrixFromBank(); } catch (_) {}
    try { renderChapterDecayGrid(); } catch (_) {}
}

function _pqSyncGradeSlot(q, idx, submitted, graded) {
    const slot = document.getElementById('pq-grade-slot');
    if (!slot) return;
    if (!q || !submitted || !graded) {
        if (slot.innerHTML) slot.innerHTML = '';
        return;
    }
    const rmRes = AppState._pqRematchResultByIdx && AppState._pqRematchResultByIdx[idx];
    if (rmRes === 'passed') {
        if (slot.innerHTML) slot.innerHTML = '';
        return;
    }
    if (q.status === 'wrong' || q.status === 'error' || rmRes === 'failed') {
        const tapped = (AppState._pqReasonTappedByIdx && AppState._pqReasonTappedByIdx[idx]) || null;
        const reasonBtn = (key, label) =>
            `<button type="button" class="pq-reason-btn${tapped === key ? ' is-set' : ''}" data-pq-reason="${key}" aria-pressed="${tapped === key}">${label}</button>`;
        slot.innerHTML = `<div class="pq-reason-strip" role="group" aria-label="Why missed">
            ${reasonBtn('conceptual', 'Concept')}
            ${reasonBtn('calculation', 'Calc')}
            ${reasonBtn('misread', 'Misread')}
        </div>`;
        return;
    }
    const autoGrade = q.status === 'solved' ? 3 : 1;
    const activeGrade = (q.selfGrade && _PQ_GRADE_PERF[Number(q.selfGrade.g)]) ? Number(q.selfGrade.g) : autoGrade;
    const gradeBtn = (g, label) =>
        `<button type="button" data-pq-grade="${g}" class="${activeGrade === g ? 'is-set' : ''}" aria-pressed="${activeGrade === g}"><span class="t-num">[${g}]</span> ${label}</button>`;
    slot.innerHTML = `<div class="pq-diag-grade" role="group" aria-label="Process grade">
        ${gradeBtn(1, 'FAIL')}
        ${gradeBtn(2, 'SLOW')}
        ${gradeBtn(3, 'CLEAN')}
    </div>`;
}

function _pqSyncState() {
    try {
        const modal = document.getElementById('practice-modal');
        if (!modal) return;
        const q = AppState.currentQ;
        const idx = AppState.currentPracticeIndex;
        const submitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[idx]);
        const graded = submitted && _pqIsGradedQuestion(q, idx);
        const phase = !submitted ? 'pre-reveal' : (graded ? 'resolved' : 'grade-pending');
        const qType = (q && q.type) ? String(q.type) : 'text';
        modal.setAttribute('data-pq-state', submitted ? 'answered' : 'solving');
        modal.setAttribute('data-pq-phase', phase);
        modal.setAttribute('data-pq-type', qType);
        _pqSyncGradeSlot(q, idx, submitted, graded);
        const pendingBtn = document.getElementById('pq-next-pending');
        if (pendingBtn) {
            pendingBtn.style.display = (phase === 'grade-pending' && qType !== 'mcq') ? '' : 'none';
        }
        if (phase === 'grade-pending') {
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn) contBtn.style.display = 'none';
        }
        if (submitted) {
            try { updateStreakVisualizer(); } catch (_) {}
            try { _ensureStreakLoop(); } catch (_) {}
        }
        const isFreeResponse = (!q || (q.type !== 'mcq' && q.type !== 'numeric'));
        modal.classList.toggle('pq-is-free-response', isFreeResponse);

        const hintEl = document.getElementById('pq-hold-hint');
        if (hintEl) {
            if (submitted) {
                hintEl.textContent = '';
            } else if (isFreeResponse) {
                hintEl.textContent = 'HOLD 800MS // DECRYPT';
            } else {
                hintEl.textContent = 'HOLD 800MS · OR TAP LOCK-IN';
            }
        }
    } catch (_) {}
}

const _PQ_GRADE_PERF = { 1: 1.5, 2: 3, 3: 4.5 };
const _pqPreTagDiffMap = new WeakMap();
let _pqStageKeysBound = false;

function _pqApplyGrade(grade) {
    const g = Number(grade);
    if (!_PQ_GRADE_PERF[g]) return;
    const q = AppState.currentQ;
    const idx = AppState.currentPracticeIndex;
    if (!q) return;
    const submitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[idx]);
    if (!submitted || !_pqIsGradedQuestion(q, idx)) return;
    if (!_pqPreTagDiffMap.has(q)) {
        _pqPreTagDiffMap.set(q, q.difficultyD);
    } else {
        const baseDiff = _pqPreTagDiffMap.get(q);
        if (baseDiff !== undefined) q.difficultyD = baseDiff;
        else delete q.difficultyD;
    }
    q.selfGrade = { g, t: Date.now() };
    q.frictionFlag = (g === 2);
    try { refineDifficultyAfterTag(q, _PQ_GRADE_PERF[g]); } catch (_) {}
    saveAllAsync().catch(console.error);
    document.querySelectorAll('#practice-modal .pq-diag-grade [data-pq-grade]').forEach(btn => {
        const isActive = Number(btn.dataset.pqGrade) === g;
        btn.classList.toggle('is-set', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
    });
    _pqRenderDiag();
}

function _pqBindStageKeys() {
    if (_pqStageKeysBound) return;
    _pqStageKeysBound = true;

    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
        const modal = document.getElementById('practice-modal');
        if (!modal || !modal.classList.contains('active') || _pqChromeOverlayOpen()) return;
        if (document.body.classList.contains('session-recap-open')) return;
        const state = modal.getAttribute('data-pq-state');
        const phase = modal.getAttribute('data-pq-phase') || (state === 'answered' ? 'resolved' : 'pre-reveal');

        if (/^[1-3]$/.test(e.key)) {
            if (phase === 'resolved') {
                e.preventDefault();
                const q = AppState.currentQ;
                const idx = AppState.currentPracticeIndex;
                const rmRes = AppState._pqRematchResultByIdx && AppState._pqRematchResultByIdx[idx];
                if (q && (q.status === 'wrong' || q.status === 'error') && rmRes !== 'passed') {
                    const map = { '1': 'conceptual', '2': 'calculation', '3': 'misread' };
                    _pqApplyMistakeReason(map[e.key]);
                } else {
                    _pqApplyGrade(Number(e.key));
                }
            }
            return;
        }

        if (phase === 'grade-pending') {
            if (e.key === 'y' || e.key === 'Y') {
                const yesBtn = document.getElementById('text-correct-btn');
                if (yesBtn) { e.preventDefault(); yesBtn.click(); }
                return;
            }
            if (e.key === 'n' || e.key === 'N') {
                const noBtn = document.getElementById('text-wrong-btn');
                if (noBtn) { e.preventDefault(); noBtn.click(); }
                return;
            }
        }

        const q = AppState.currentQ;
        if (state === 'solving' && q && q.type === 'mcq' && /^[a-d]$/i.test(e.key)) {
            const idx = e.key.toUpperCase().charCodeAt(0) - 65;
            const opts = document.querySelectorAll('#practice-modal-content .mcq-option');
            if (opts[idx]) {
                e.preventDefault();
                opts[idx].click();
            }
            return;
        }

        if (e.key === 'Enter' || e.key === ' ') {
            const isBtn = tag === 'BUTTON' || (e.target && e.target.getAttribute && e.target.getAttribute('role') === 'button');
            if (isBtn) return;
            if (state === 'solving') {
                const isMulti = Array.isArray(q && q.correctAnswer);
                const hasMcqSel = q && q.type === 'mcq' && (isMulti ? (Array.isArray(AppState.selectedMcq) && AppState.selectedMcq.length > 0) : !!AppState.selectedMcq);
                const numEl = document.getElementById('numeric-answer-input');
                const hasNumVal = q && q.type === 'numeric' && numEl && numEl.value.trim().length > 0;
                if (hasMcqSel || hasNumVal) {
                    e.preventDefault();
                    practiceSubmit();
                }
            } else if (phase === 'resolved' && !document.getElementById('text-correct-btn')) {
                if (Date.now() < _pqFailBeatUntil) return;
                e.preventDefault();
                if (typeof window.continuePractice === 'function') window.continuePractice();
            }
        }
    });

    document.addEventListener('dblclick', (e) => {
        const optEl = e.target && e.target.closest && e.target.closest('#practice-modal-content .mcq-option');
        if (!optEl) return;
        const modal = document.getElementById('practice-modal');
        if (!modal || !modal.classList.contains('active') || modal.getAttribute('data-pq-state') !== 'solving') return;
        const q = AppState.currentQ;
        if (!q || q.type !== 'mcq' || Array.isArray(q.correctAnswer) || !AppState.selectedMcq) return;
        practiceSubmit();
    });

    document.addEventListener('click', (e) => {
        const gradeBtn = e.target.closest('#practice-modal .pq-diag-grade [data-pq-grade]');
        if (gradeBtn) {
            _pqApplyGrade(Number(gradeBtn.dataset.pqGrade));
            return;
        }
        const reasonBtn = e.target.closest('#practice-modal .pq-reason-strip [data-pq-reason]');
        if (reasonBtn) _pqApplyMistakeReason(reasonBtn.dataset.pqReason);
    });

    const _saveScarNote = (val, persist) => {
        const q = AppState.currentQ;
        const idx = AppState.currentPracticeIndex;
        if (!q) return;
        const trimmed = String(val == null ? '' : val).trim().slice(0, 120);
        if (trimmed) q.dissectionNote = trimmed;
        else delete q.dissectionNote;
        q.srUpdatedAt = Date.now();
        _pqSyncQuestionToBank(q);
        _pqTryCreditMistakeDissection(q, idx);
        if (persist) saveAllAsync().catch(console.error);
    };
    document.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'pq-scar-input') {
            _saveScarNote(e.target.value, false);
        }
    });
    document.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'pq-scar-input') {
            _saveScarNote(e.target.value, true);
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.target && e.target.id === 'pq-scar-input' && e.key === 'Enter') {
            e.preventDefault();
            _saveScarNote(e.target.value, true);
            try { e.target.blur(); } catch (_) {}
        }
    });
}

function _pqRenderDiag() {
    const el = document.getElementById('pq-diag');
    if (!el) return;
    const q = AppState.currentQ;
    const idx = AppState.currentPracticeIndex;
    const submitted = !!(q && AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[idx]);
    if (!q || !submitted) {
        el.classList.remove('has-duel-split');
        if (q && _pqIsActiveRematch(q, idx)) {
            el.innerHTML = '<div class="pq-rematch-cue">Rematch</div>';
        } else if (q && (_isIncubateReady(q) || Number(q._hbIncubateAdvanceRatio) > 0)) {
            el.innerHTML = '<div class="pq-rematch-cue">Second Look · Fresh Eyes</div>';
        } else {
            el.innerHTML = '';
        }
        return;
    }
    const time = Math.max(0, Number(q.timeTaken) || 0);
    const others = (AppState.questionBank || []).filter(x =>
        x && x !== q &&
        x.subject === q.subject &&
        _chaptersMatch(x.chapter, q.chapter) &&
        (Number(x.timeTaken) || 0) > 0
    );
    const avgTime = others.length
        ? others.reduce((sum, x) => sum + (Number(x.timeTaken) || 0), 0) / others.length
        : null;
    const dt = avgTime == null ? null : Math.round(time - avgTime);
    const timeTxt = _mmss(time) + (dt == null ? '' : ` (${dt <= 0 ? '−' : '+'}${_mmss(Math.abs(dt))} Δ)`);
    const band = getEloBand(_safeQElo(q));
    const tierTag = band ? band.split('_')[0] : 'STD';
    const unitW = Heartbeat.getQuestionUnitWeight(q);
    const tierTxt = `${tierTag} · ${unitW.toFixed(2)}u`;
    let after = null;
    try { after = _getChapterHealth(q.subject, q.chapter); } catch (_) {}
    const before = (AppState._pqHealthByIdx && Number.isFinite(AppState._pqHealthByIdx[idx]))
        ? Math.round(AppState._pqHealthByIdx[idx]) : null;
    const retTxt = before != null && after != null
        ? `${before}% → ${Math.round(after)}%`
        : (after != null ? `${Math.round(after)}%` : '—');
    let duelHtml = '';
    try {
        const duel = _getActiveDuel();
        if (duel && q.id != null) {
            const split = (duel.splits || []).find(s => s && s.qId === String(q.id));
            if (split) {
                const rich = formatDuelSplitRich(split, duel);
                if (rich) {
                    const cls = `is-${rich.tone}`;
                    duelHtml = `<div class="pq-duel-split ${cls}">
                        <div class="pq-duel-split-top">
                            <span class="pq-duel-split-head">${escapeHtml(rich.head)}</span>
                            <span class="pq-duel-split-badge">${escapeHtml(rich.badge)}</span>
                        </div>
                        <div class="pq-duel-split-sub">${escapeHtml(rich.sub)}</div>
                    </div>`;
                }
            }
        }
    } catch (_) {}
    el.classList.toggle('has-duel-split', Boolean(duelHtml));
    el.innerHTML = `
        <div class="pq-diag-grid audit-header">
            <span class="pq-diag-field"><i>TIME</i><b>${timeTxt}</b></span>
            <span class="pq-diag-field"><i>TIER</i><b>${tierTxt}</b></span>
            <span class="pq-diag-field"><i>RET</i><b>${retTxt}</b></span>
        </div>${duelHtml}`;
}

// ════════════════════════════════════════════════════════════════════════════
//  FIX ANSWER KEY & OVERRIDE RESULT
//  Snapshot the pre-attempt world so an erroneous key / misreported outcome
//  can be corrected exactly once — ELO, Memory Kernel v2, streak, solved
//  counters, Session Recap and Vault state all roll back before re-pricing.
// ════════════════════════════════════════════════════════════════════════════

const _PQ_SNAPSHOT_FIELDS = [
    'status', 'firstAttemptResult', 'qElo', 'qEloSource', 'solveCount',
    'lastSolvedAt', 'isAnomaly', 'difficulty', 'difficultyLabel', 'growSeconds',
    'plantCumStudy', 'oak', 'stability', 'difficultyD', 'reps', 'lapses',
    'lastReviewedAt', 'easeFactor', 'errorReason', 'srUpdatedAt',
    'lastWrongPick', 'dissectionNote',
    '_fastSuspectAt', '_lifelineAssisted',
];

const _PQ_BANK_SYNC_FIELDS = _PQ_SNAPSHOT_FIELDS.concat([
    'correctAnswer', 'selfGrade', 'frictionFlag', 'timeTaken',
]);

let _pqOverrideBound = false;
let _pqOverrideIdx = null;
let _pqOverrideKey = null;
let _pqOverrideOutcome = null;

function _pqThetaKeyFor(q, safeSubject) {
    if (!safeSubject || !q || !q.chapter) return null;
    return safeSubject + '::' + String(q.chapter).trim().toLowerCase();
}

function _pqCaptureAttemptSnapshot(q, idx, userSelectedOption) {
    if (!q || idx == null) return null;
    AppState._pqAttemptSnapByIdx = AppState._pqAttemptSnapByIdx || {};
    const existing = AppState._pqAttemptSnapByIdx[idx];
    if (existing && (existing.qId == null || q.id == null || String(existing.qId) === String(q.id))) {
        return existing;
    }
    const safeSubject = normSubjKeyStrict(q.subject);
    const ns = _normalizeSubjectKey(q.subject);
    const thetaKey = _pqThetaKeyFor(q, safeSubject);
    let thetaNode = null;
    try {
        const node = thetaKey && AppState.chapterTheta && AppState.chapterTheta[thetaKey];
        if (node && isFinite(node.e)) thetaNode = { e: node.e, n: node.n };
    } catch (_) {}
    const preQ = {};
    for (const key of _PQ_SNAPSHOT_FIELDS) preQ[key] = q[key];
    const snap = {
        qId: q.id != null ? q.id : null,
        userSelectedOption: userSelectedOption == null ? null : String(userSelectedOption),
        preElo: {
            subjElo: safeSubject ? AppState.elo[safeSubject] : undefined,
            globalElo: AppState.elo.global,
            rdSubj: (safeSubject && AppState.elo.rd) ? AppState.elo.rd[safeSubject] : undefined,
            calibrationLogLen: Array.isArray(AppState.calibrationLog) ? AppState.calibrationLog.length : 0,
            chapterThetaNode: thetaNode,
        },
        thetaKey,
        preQ,
        preStreak: Number(AppState.practiceCorrectStreak) || 0,
        preSolvedCount: (ns && solved) ? (Number(solved[ns]) || 0) : 0,
        chapterHealthBefore: (AppState._pqHealthByIdx && Number.isFinite(AppState._pqHealthByIdx[idx]))
            ? Number(AppState._pqHealthByIdx[idx])
            : (() => { try { return _getChapterHealth(q.subject, q.chapter); } catch (_) { return null; } })(),
        // The legacy R_perf path logs CNS windows; the calibrated fast path does
        // not. Remember which one priced this attempt so rollback pops exactly
        // one entry (and never an older, unrelated solve).
        cnsLogged: !!(safeSubject && !_isQuestionEloCalibrated(q)),
        isCorrect: null,
        eloDelta: 0,
        solvedDeltaApplied: 0,
    };
    AppState._pqAttemptSnapByIdx[idx] = snap;
    return snap;
}

function _pqFinishAttemptSnapshot(q, idx, isCorrect, eloResult, solvedDelta) {
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap || !q) return;
    snap.isCorrect = !!isCorrect;
    if (eloResult && Number.isFinite(Number(eloResult.deltaSubject))) {
        snap.eloDelta = Number(eloResult.deltaSubject);
    }
    if (solvedDelta != null && Number.isFinite(Number(solvedDelta))) {
        snap.solvedDeltaApplied = Math.max(0, Number(solvedDelta) | 0);
    }
}

function _pqBumpSolvedDelta(delta) {
    const idx = AppState.currentPracticeIndex;
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap) return;
    const d = Number(delta);
    if (!Number.isFinite(d) || d === 0) return;
    snap.solvedDeltaApplied = Math.max(0, (Number(snap.solvedDeltaApplied) || 0) + d);
}

function _pqKeyDisplay(q) {
    if (!q) return '';
    if (q.type === 'mcq') {
        try {
            const letters = resolveMcqCorrectLetters(q);
            if (letters && letters.length) return letters.join(', ');
        } catch (_) {}
    }
    const raw = q.correctAnswer;
    return Array.isArray(raw) ? raw.join(', ') : String(raw == null ? '' : raw);
}

function _pqParseNumeric(raw) {
    const s = String(raw == null ? '' : raw).trim().replace(/,/g, '');
    if (!s) return NaN;
    const direct = Number(s);
    if (Number.isFinite(direct)) return direct;
    const frac = s.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    if (frac) {
        const den = Number(frac[2]);
        if (den !== 0) return Number(frac[1]) / den;
    }
    return NaN;
}

function _pqKeyMatchesUser(key, user, q) {
    if (user == null || key == null) return false;
    const normLetters = (v) => String(v || '')
        .toUpperCase()
        .split(/[^A-Z]+/)
        .filter(Boolean)
        .sort()
        .join(',');
    if (q && q.type === 'mcq') return normLetters(key) === normLetters(user);
    const a = _pqParseNumeric(key);
    const b = _pqParseNumeric(user);
    if (Number.isFinite(a) && Number.isFinite(b)) return Math.abs(a - b) < 1e-6;
    return String(key).trim().toLowerCase() === String(user).trim().toLowerCase();
}

function _pqBuildOverrideBarHTML(q, idx) {
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap) return '';
    const isMcq = q.type === 'mcq' && (q.options || []).length > 0;
    let initialKey = '';
    let keyControls = '';
    if (isMcq) {
        let letters = [];
        try { letters = resolveMcqCorrectLetters(q); } catch (_) {}
        initialKey = letters.join(',');
        const count = Math.max(1, Math.min(4, (q.options || []).length));
        let pills = '';
        for (let i = 0; i < count; i++) {
            const letter = String.fromCharCode(65 + i);
            const on = letters.indexOf(letter) >= 0;
            pills += `<button type="button" class="pq-override-opt${on ? ' is-selected' : ''}" data-key="${letter}" aria-pressed="${on}">${letter}</button>`;
        }
        keyControls = `<div class="pq-override-pills">${pills}</div>`;
    } else {
        initialKey = q.correctAnswer == null ? '' : (Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : String(q.correctAnswer));
        keyControls = `<input id="pq-override-key-input" class="pq-override-input" type="text" inputmode="${q.type === 'numeric' ? 'decimal' : 'text'}" value="${escapeAttribute(initialKey)}" autocomplete="off" spellcheck="false" aria-label="True answer key">`;
    }
    const outcome = q.status === 'solved' ? 'correct' : 'wrong';
    return `<div class="pq-override-bar" id="pq-override-bar" data-initial-key="${escapeAttribute(initialKey)}" hidden>
        <div class="pq-override-group">
            <span class="pq-override-label">TRUE KEY</span>
            ${keyControls}
        </div>
        <div class="pq-override-group">
            <span class="pq-override-label">MY RESULT</span>
            <div class="pq-override-pills">
                <button type="button" class="pq-override-outcome${outcome === 'correct' ? ' is-selected' : ''}" data-override-outcome="correct" aria-pressed="${outcome === 'correct'}">ACTUALLY CORRECT</button>
                <button type="button" class="pq-override-outcome${outcome === 'wrong' ? ' is-selected' : ''}" data-override-outcome="wrong" aria-pressed="${outcome === 'wrong'}">ACTUALLY WRONG</button>
            </div>
        </div>
        <div class="pq-override-actions">
            <button type="button" class="pq-override-save" id="pq-override-save">SAVE &amp; RECALIBRATE</button>
            <button type="button" class="pq-override-cancel" id="pq-override-cancel">CANCEL</button>
        </div>
    </div>`;
}

function _pqBuildRevealZoneHTML(q, idx) {
    const correctAns = answerMathHTML(q.correctAnswer || 'N/A');
    const graded = _pqIsGradedQuestion(q, idx);
    const hasSolution = !!(q.solution && String(q.solution).trim().length > 0);
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    const updatedKey = AppState._pqKeyUpdatedByIdx && AppState._pqKeyUpdatedByIdx[idx];
    const rematchEntry = _pqIsActiveRematch(q, idx);
    const rmRes = AppState._pqRematchResultByIdx && AppState._pqRematchResultByIdx[idx];
    const eloRes = AppState._pqEloByIdx && AppState._pqEloByIdx[idx];
    let html = `<div class="pq-reveal-row">`;

    let actionBtns = '';
    if (!graded) {
        if (hasSolution) {
            actionBtns += `<button type="button" class="btn show-solution-btn" onclick="showSolutionPopup()">REVIEW SOLUTION</button>`;
        }
    } else {
        if (hasSolution) {
            actionBtns += `<button type="button" class="btn show-solution-btn" onclick="showSolutionPopup()">SOLUTION</button>`;
        }
        if (snap && !rematchEntry) {
            actionBtns += `<button class="btn pq-fix-key-btn" id="pq-fix-key-btn" type="button" aria-expanded="false" aria-controls="pq-override-bar">FIX KEY</button>`;
        }
        if (updatedKey) {
            actionBtns += `<span class="pq-key-updated-badge">KEY → ${escapeHtml(updatedKey)}</span>`;
        }
    }

    const actionsHtml = actionBtns ? `<div class="pq-ans-actions">${actionBtns}</div>` : '';
    const critLabel = AppState._pqCritByIdx && AppState._pqCritByIdx[idx];
    const isFailedOutcome = (rmRes === 'failed') || (!rmRes && (q.status === 'wrong' || q.status === 'error'));
    let bannerCls = 'result-banner reveal answer-card';
    let kickerText = 'ANSWER REVEALED';
    if (graded && rmRes === 'passed') {
        bannerCls = 'result-banner correct answer-card is-passed';
        kickerText = 'REMATCH · CLEARED';
    } else if (graded && rmRes === 'failed') {
        bannerCls = 'result-banner wrong answer-card is-failed';
        kickerText = 'MISSED AGAIN · ANSWER';
    } else if (graded && q.status === 'solved') {
        bannerCls = critLabel
            ? 'result-banner correct answer-card is-passed is-crit'
            : 'result-banner correct answer-card is-passed';
        kickerText = critLabel
            ? ('CRIT · ' + escapeHtml(critLabel))
            : (eloRes && eloRes.calibrationCall === 'snipe' ? 'PASSED · SURE' : 'PASSED · ANSWER');
    } else if (graded && isFailedOutcome) {
        bannerCls = 'result-banner wrong answer-card is-failed';
        kickerText = (eloRes && eloRes.calibrationCall === 'trap') ? 'MISSED · CALLED SURE' : 'FAILED · ANSWER';
    }

    let ansBodyHtml = correctAns;
    if (graded && isFailedOutcome && q.type === 'numeric' && snap && snap.userSelectedOption != null && snap.userSelectedOption !== '') {
        ansBodyHtml = `<span class="pq-num-wrong">${escapeHtml(snap.userSelectedOption)}</span><span class="pq-num-arrow"> → </span>${correctAns}`;
    }

    html += `<div class="${bannerCls}">
        <div class="pq-ans-main">
            <span class="pq-ans-kicker">${kickerText}</span>
            <div class="pq-ans-body">${ansBodyHtml}</div>
        </div>
        ${actionsHtml}
    </div>`;

    if (!graded) {
        html += `<div class="verdict-row">`;
        html += `<button type="button" class="btn btn-verify" id="text-correct-btn">VERIFIED<span class="pq-kbd-cap"> [Y]</span></button>`;
        html += `<button type="button" class="btn btn-fail" id="text-wrong-btn">FAILED<span class="pq-kbd-cap"> [N]</span></button>`;
        html += `</div>`;
    }

    html += `</div>`;
    if (graded && isFailedOutcome) {
        const credited70 = Boolean(AppState._pqDissectCreditedByIdx && AppState._pqDissectCreditedByIdx[idx]);
        html += `<div class="pq-scar-row${credited70 ? ' is-credited' : ''}">
            <input type="text" class="pq-scar-input" id="pq-scar-input" maxlength="120" autocomplete="off" spellcheck="false" placeholder="What went wrong..." value="${escapeAttribute(q.dissectionNote || '')}">
            <span class="pq-scar-status" id="pq-scar-status" aria-live="polite">${credited70 ? '+70%' : ''}</span>
        </div>`;
    } else if (graded && rmRes === 'passed' && q.dissectionNote && String(q.dissectionNote).trim()) {
        html += `<div class="pq-scar-echo is-cleared">${escapeHtml(String(q.dissectionNote).trim())}</div>`;
    }
    if (graded && snap && !rematchEntry) html += _pqBuildOverrideBarHTML(q, idx);
    return html;
}

function _pqToggleOverrideBar(idx) {
    const bar = document.getElementById('pq-override-bar');
    if (!bar) return;
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap) return;
    if (_pqOverrideIdx === idx && !bar.hidden) {
        _pqCloseOverrideBar();
        return;
    }
    const q = AppState.currentQ;
    if (!q) return;
    _pqOverrideIdx = idx;
    const isMcq = q.type === 'mcq' && (q.options || []).length > 0;
    if (isMcq) {
        let letters = [];
        try { letters = resolveMcqCorrectLetters(q); } catch (_) {}
        _pqOverrideKey = letters.join(',');
    } else {
        _pqOverrideKey = q.correctAnswer == null ? '' : (Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : String(q.correctAnswer));
    }
    _pqOverrideOutcome = q.status === 'solved' ? 'correct' : 'wrong';
    bar.hidden = false;
    const fixBtn = document.getElementById('pq-fix-key-btn');
    if (fixBtn) {
        fixBtn.setAttribute('aria-expanded', 'true');
        fixBtn.textContent = 'CLOSE';
    }
    _pqSyncOverrideBarUI();
}

function _pqCloseOverrideBar() {
    const bar = document.getElementById('pq-override-bar');
    if (bar) bar.hidden = true;
    _pqOverrideIdx = null;
    _pqOverrideKey = null;
    _pqOverrideOutcome = null;
    const fixBtn = document.getElementById('pq-fix-key-btn');
    if (fixBtn) {
        fixBtn.setAttribute('aria-expanded', 'false');
        fixBtn.textContent = 'FIX KEY';
    }
}

function _pqSyncOverrideBarUI() {
    const bar = document.getElementById('pq-override-bar');
    if (!bar) return;
    const selected = String(_pqOverrideKey || '')
        .toUpperCase()
        .split(/[^A-Z]+/)
        .filter(Boolean);
    bar.querySelectorAll('.pq-override-opt').forEach(btn => {
        const on = selected.indexOf(String(btn.dataset.key || '').toUpperCase()) >= 0;
        btn.classList.toggle('is-selected', on);
        btn.setAttribute('aria-pressed', String(on));
    });
    bar.querySelectorAll('[data-override-outcome]').forEach(btn => {
        const on = btn.dataset.overrideOutcome === _pqOverrideOutcome;
        btn.classList.toggle('is-selected', on);
        btn.setAttribute('aria-pressed', String(on));
    });
}

function _pqAutoInferOverrideOutcome() {
    const idx = _pqOverrideIdx;
    if (idx == null) return;
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap || snap.userSelectedOption == null || snap.userSelectedOption === '') return;
    _pqOverrideOutcome = _pqKeyMatchesUser(_pqOverrideKey, snap.userSelectedOption, AppState.currentQ)
        ? 'correct' : 'wrong';
}

function _pqBindOverrideEvents() {
    if (_pqOverrideBound) return;
    _pqOverrideBound = true;
    document.addEventListener('click', (e) => {
        const target = e.target;
        if (!target || !target.closest) return;
        const fixBtn = target.closest('.pq-fix-key-btn');
        if (fixBtn) {
            _pqToggleOverrideBar(AppState.currentPracticeIndex);
            return;
        }
        const keyBtn = target.closest('#pq-override-bar .pq-override-opt');
        if (keyBtn) {
            const clicked = String(keyBtn.dataset.key || '').toUpperCase();
            const q = AppState.currentQ;
            const multi = !!(q && Array.isArray(q.correctAnswer));
            const letters = String(_pqOverrideKey || '')
                .toUpperCase()
                .split(/[^A-Z]+/)
                .filter(Boolean);
            if (multi) {
                const next = letters.includes(clicked)
                    ? letters.filter(l => l !== clicked)
                    : letters.concat(clicked);
                _pqOverrideKey = next.join(',');
            } else {
                _pqOverrideKey = clicked;
            }
            _pqAutoInferOverrideOutcome();
            _pqSyncOverrideBarUI();
            return;
        }
        const outcomeBtn = target.closest('#pq-override-bar [data-override-outcome]');
        if (outcomeBtn) {
            _pqOverrideOutcome = outcomeBtn.dataset.overrideOutcome || null;
            _pqSyncOverrideBarUI();
            return;
        }
        if (target.closest('#pq-override-save')) {
            _pqCommitKeyOverride();
            return;
        }
        if (target.closest('#pq-override-cancel')) {
            _pqCloseOverrideBar();
            return;
        }
        const vaultBtn = target.closest('.pq-vault-btn');
        if (vaultBtn && !vaultBtn.disabled) {
            AppState.pendingWrongQ = AppState.currentQ;
            const noteEl = document.getElementById('error-dissection-note');
            if (noteEl) noteEl.value = (AppState.currentQ && AppState.currentQ.dissectionNote) || '';
            openModal('error-reason-modal');
        }
    });
    document.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'pq-override-key-input') {
            _pqOverrideKey = e.target.value;
            _pqAutoInferOverrideOutcome();
            _pqSyncOverrideBarUI();
        }
    });
}

function _pqApplyQuestionSnapshot(q, preQ) {
    if (!q || !preQ) return;
    for (const key of _PQ_SNAPSHOT_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(preQ, key) && preQ[key] !== undefined) {
            q[key] = preQ[key];
        } else {
            delete q[key];
        }
    }
}

function _pqBankRecordFor(q) {
    if (!q || q.id == null) return null;
    const bank = AppState.questionBank || [];
    for (const row of bank) {
        if (row && row.id != null && String(row.id) === String(q.id)) return row;
    }
    return null;
}

function _pqSyncQuestionToBank(q) {
    const bank = _pqBankRecordFor(q);
    if (!bank || bank === q) return;
    for (const key of _PQ_BANK_SYNC_FIELDS) {
        if (q[key] === undefined) delete bank[key];
        else bank[key] = q[key];
    }
}

function _pqRestoreAttemptImpact(snap, q) {
    if (!snap || !q) return;
    const safeSubject = normSubjKeyStrict(q.subject);
    if (safeSubject && snap.preElo) {
        if (snap.preElo.subjElo === undefined) delete AppState.elo[safeSubject];
        else AppState.elo[safeSubject] = snap.preElo.subjElo;
        if (snap.preElo.globalElo !== undefined) AppState.elo.global = snap.preElo.globalElo;
        try {
            if (!AppState.elo.rd || typeof AppState.elo.rd !== 'object') AppState.elo.rd = {};
            if (snap.preElo.rdSubj === undefined) delete AppState.elo.rd[safeSubject];
            else AppState.elo.rd[safeSubject] = snap.preElo.rdSubj;
        } catch (_) {}
        if (snap.thetaKey) {
            if (!AppState.chapterTheta || typeof AppState.chapterTheta !== 'object') AppState.chapterTheta = {};
            if (snap.preElo.chapterThetaNode) AppState.chapterTheta[snap.thetaKey] = { ...snap.preElo.chapterThetaNode };
            else delete AppState.chapterTheta[snap.thetaKey];
        }
        if (Array.isArray(AppState.calibrationLog) && Number.isFinite(Number(snap.preElo.calibrationLogLen))) {
            const len = Math.max(0, Number(snap.preElo.calibrationLogLen) | 0);
            if (AppState.calibrationLog.length > len) {
                AppState.calibrationLog = AppState.calibrationLog.slice(0, len);
            }
        }
        window._pendingSolveConfidence = null;
    }
    if (snap.cnsLogged && safeSubject) {
        try { CNSLoad.popLastSolve(safeSubject); } catch (_) {}
    }
    _pqApplyQuestionSnapshot(q, snap.preQ);
    if (snap.solvedDeltaApplied > 0) {
        try { changeCount(q.subject, -snap.solvedDeltaApplied); } catch (_) {}
        snap.solvedDeltaApplied = 0;
    }
}

function _pqCommitKeyOverride() {
    const idx = AppState.currentPracticeIndex;
    const q = AppState.currentQ;
    if (!q) return;
    const snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[idx];
    if (!snap) return;
    const isMcq = q.type === 'mcq' && (q.options || []).length > 0;
    let newKey = '';
    if (isMcq) {
        const letters = String(_pqOverrideKey || '')
            .toUpperCase()
            .split(/[^A-Z]+/)
            .filter(Boolean)
            .filter(l => {
                const i = l.charCodeAt(0) - 65;
                return i >= 0 && i < (q.options || []).length;
            });
        if (!letters.length) {
            alert('Pick the true option letter first.');
            return;
        }
        newKey = Array.from(new Set(letters)).sort().join(',');
    } else {
        newKey = String(_pqOverrideKey == null ? '' : _pqOverrideKey).trim();
        if (!newKey) {
            alert('Type the true answer key first.');
            return;
        }
    }
    const prevIsCorrect = q.status === 'solved';
    const selectedOutcome = _pqOverrideOutcome || (prevIsCorrect ? 'correct' : 'wrong');
    const newIsCorrect = selectedOutcome === 'correct';
    // Multi-answer questions store correctAnswer as an ARRAY of full option
    // strings; keep that shape so multi grading (isMulti checks) keeps
    // working after the correction, storing bare letters instead.
    const wasMulti = isMcq && Array.isArray(q.correctAnswer);

    q.correctAnswer = wasMulti ? newKey.split(',') : newKey;
    const newKeyLabel = _pqKeyDisplay(q);
    AppState._pqKeyUpdatedByIdx = AppState._pqKeyUpdatedByIdx || {};
    AppState._pqKeyUpdatedByIdx[idx] = newKeyLabel;

    if (prevIsCorrect === newIsCorrect) {
        _pqCloseOverrideBar();
        _pqSyncQuestionToBank(q);
        saveAllAsync().catch(console.error);
        try { renderPracticeQuestionModal(); } catch (_) {}
        if (AppState._pqEloByIdx && AppState._pqEloByIdx[idx]) {
            try { injectEloShiftChip(AppState._pqEloByIdx[idx], { outcome: prevIsCorrect ? 'clean' : 'skill' }); } catch (_) {}
        } else {
            try { _pqRenderDiag(); } catch (_) {}
        }
        return;
    }

    // ── 1. Revert the previous attempt's impact ──
    _pqRestoreAttemptImpact(snap, q);

    // ── 2. Apply the corrected attempt impact ──
    q.status = newIsCorrect ? 'solved' : 'wrong';
    if (newIsCorrect) {
        _pqDisarmRematch(q);
        _pqClearFailBeat();
        if (AppState._pqReasonTappedByIdx) delete AppState._pqReasonTappedByIdx[idx];
        if (AppState._pqPriorPickByIdx) delete AppState._pqPriorPickByIdx[idx];
    } else {
        _pqAutoVaultWrong(q, snap.userSelectedOption || null, idx);
        _pqArmRematch(q, snap.userSelectedOption || null);
    }
    if (!snap.preQ || !snap.preQ.firstAttemptResult) {
        q.firstAttemptResult = newIsCorrect ? 'correct' : 'incorrect';
    }
    let appliedSolvedDelta = 0;
    if (!AppState.bountyMode && newIsCorrect && (!snap.preQ || snap.preQ.status !== 'solved')) {
        changeCount(q.subject, 1);
        appliedSolvedDelta = 1;
    }
    AppState.practiceCorrectStreak = newIsCorrect ? ((Number(snap.preStreak) || 0) + 1) : 0;

    let newEloResult = null;
    try {
        newEloResult = calculateEloMigration(
            q.subject,
            Number(q.timeTaken) || 0,
            newIsCorrect ? 1 : 0,
            snap.chapterHealthBefore,
            q
        );
    } catch (_eloErr) {
        console.error('Elo migration fault (key override):', _eloErr);
    }
    if (newEloResult) applyDifficulty(q, q.subject, newEloResult);
    if (newIsCorrect) stampPlantCum(q, q.subject);
    if (q.selfGrade && _PQ_GRADE_PERF[q.selfGrade.g]) {
        try { refineDifficultyAfterTag(q, _PQ_GRADE_PERF[q.selfGrade.g]); } catch (_) {}
        q.frictionFlag = (q.selfGrade.g === 2);
    }
    q.srUpdatedAt = Date.now();
    if (newEloResult) {
        AppState._pqEloByIdx = AppState._pqEloByIdx || {};
        AppState._pqEloByIdx[idx] = newEloResult;
        snap.eloDelta = newEloResult.deltaSubject;
    }
    snap.isCorrect = newIsCorrect;
    snap.solvedDeltaApplied = appliedSolvedDelta;
    try {
        SessionRecap.updateRecord(q, {
            correct: newIsCorrect,
            secs: q.timeTaken,
            targetSecs: _eloTargetSeconds(q),
            eloDelta: newEloResult ? newEloResult.deltaSubject : 0,
        });
    } catch (_) {}
    try {
        const duel = _getActiveDuel();
        if (duel) {
            repriceDuelQuestion(duel, q, newIsCorrect);
            _syncPracticeDuelPill();
        }
    } catch (_) {}
    _pqSyncQuestionToBank(q);
    saveAllAsync().catch(console.error);

    // ── 3. Live UI ──
    try { _invalidateMatrixCtx(); } catch (_) {}
    try { if (newIsCorrect) renderErrorMatrixFromBank(); } catch (_) {}
    try { if (newIsCorrect) renderChapterDecayGrid(); } catch (_) {}
    try { renderEloMatrix(); } catch (_) {}
    _pqCloseOverrideBar();
    try { renderPracticeQuestionModal(); } catch (_) {}
    if (newEloResult) {
        try { injectEloShiftChip(newEloResult, { outcome: newIsCorrect ? 'clean' : 'skill' }); } catch (_) {}
    } else {
        try { _pqRenderDiag(); } catch (_) {}
    }
    try { updateStreakVisualizer(); } catch (_) {}
}

let _pqHoldBound = false;
let _pqHoldTimer = null;
let _pqHoldRingTimer = null;
let _pqHoldStartX = 0;
let _pqHoldStartY = 0;
let _pqJustHeld = false;

function _pqClearSelection() {
    try {
        const s = window.getSelection && window.getSelection();
        if (s && !s.isCollapsed) s.removeAllRanges();
    } catch (_) {}
}

function _pqIsSelectionEditableTarget(target) {
    return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]'));
}

function _pqBindHold() {
    if (_pqHoldBound) return;
    const modal = document.getElementById('practice-modal');
    if (!modal) return;
    _pqHoldBound = true;

    // Capture-phase click suppressor: swallows any click generated upon releasing an 800ms hold
    modal.addEventListener('click', (e) => {
        if (_pqJustHeld) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            _pqJustHeld = false;
            return;
        }
    }, true);

    const ringWrap = document.getElementById('pq-hold-ring-wrap');
    const cancelHold = () => {
        if (_pqHoldTimer) { clearTimeout(_pqHoldTimer); _pqHoldTimer = null; }
        if (_pqHoldRingTimer) { clearTimeout(_pqHoldRingTimer); _pqHoldRingTimer = null; }
        modal.classList.remove('pq-holding');
        if (ringWrap) {
            ringWrap.classList.remove('active', 'is-sure');
        }
    };

    const shouldBlockHoldSelect = (target) => {
        if (!modal.classList.contains('active')) return false;
        if (_pqIsSelectionEditableTarget(target)) return false;
        return !!(_pqHoldTimer || _pqJustHeld || modal.getAttribute('data-pq-state') === 'solving');
    };

    modal.addEventListener('selectstart', (e) => {
        if (shouldBlockHoldSelect(e.target)) {
            e.preventDefault();
            _pqClearSelection();
        }
    });

    modal.addEventListener('contextmenu', (e) => {
        if (shouldBlockHoldSelect(e.target)) {
            e.preventDefault();
        }
    });

    modal.addEventListener('dragstart', (e) => {
        if (modal.classList.contains('active') && modal.getAttribute('data-pq-state') === 'solving') {
            e.preventDefault();
        }
    });

    modal.addEventListener('pointerdown', (e) => {
        if (!e.isTrusted) return;
        if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
        if (e.pointerType === 'pen') return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (!modal.classList.contains('active')) return;
        const submitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]);
        if (submitted) return;
        if (_pqChromeOverlayOpen()) return;

        const q = AppState.currentQ;
        const optEl = e.target.closest('.mcq-option');
        const isSingleMcqOptHold = !!(
            optEl &&
            !optEl.closest('.pq-opts.is-graded') &&
            q && q.type === 'mcq' && !Array.isArray(q.correctAnswer)
        );

        const submitBtn = document.getElementById('practice-submit-btn');
        const isSubmitBtn = submitBtn && (submitBtn === e.target || submitBtn.contains(e.target));

        const interactive = e.target.closest('button, input, textarea, select, a, .mcq-option, .pq-sub-label, .skip-popover, #practice-image-lightbox, .pq-corner, .flow-slider-dock');
        if (interactive && !isSubmitBtn && !isSingleMcqOptHold) {
            return;
        }

        if ((!q || q.type !== 'numeric') === false && !isSubmitBtn) {
            return;
        }

        cancelHold();
        _pqClearSelection();
        modal.classList.add('pq-holding');
        _pqHoldStartX = e.clientX;
        _pqHoldStartY = e.clientY;

        if (ringWrap) {
            ringWrap.style.left = e.clientX + 'px';
            ringWrap.style.top = e.clientY + 'px';
        }

        const holdMs = isSingleMcqOptHold ? 600 : 800;

        _pqHoldRingTimer = setTimeout(() => {
            if (ringWrap) {
                ringWrap.classList.toggle('is-sure', isSingleMcqOptHold);
                ringWrap.classList.add('active');
            }
            try { _pqPlayHoldTick(isSingleMcqOptHold || modal.getAttribute('data-ck-surge') === 'crit'); } catch (_) {}
        }, 120);

        _pqHoldTimer = setTimeout(() => {
            if (!modal.classList.contains('active') || _pqChromeOverlayOpen()) {
                cancelHold();
                return;
            }
            cancelHold();
            _pqClearSelection();
            _pqJustHeld = true;
            setTimeout(() => { _pqJustHeld = false; }, 450);
            if (isSingleMcqOptHold) {
                const optText = decodeOption(optEl.getAttribute('data-option'));
                toggleMcqOption(optEl, optText);
                window._pendingSolveConfidence = 'sure';
                try { if (navigator.vibrate) navigator.vibrate(35); } catch (_) {}
            } else {
                try { if (navigator.vibrate) navigator.vibrate(40); } catch (_) {}
            }
            practiceSubmit();
        }, holdMs);
    }, { passive: true });

    modal.addEventListener('pointermove', (e) => {
        if (!_pqHoldTimer) return;
        const dist = Math.hypot(e.clientX - _pqHoldStartX, e.clientY - _pqHoldStartY);
        if (dist > 18) {
            cancelHold();
        }
    }, { passive: true });

    modal.addEventListener('pointerup', cancelHold, { passive: true });
    modal.addEventListener('pointercancel', cancelHold, { passive: true });
    window.addEventListener('blur', cancelHold);
    window.addEventListener('pointerup', cancelHold, { passive: true });
    window.addEventListener('pointercancel', cancelHold, { passive: true });
}

export function renderPracticeQuestionModal() {
    AppState.currentQ = AppState.practiceQuestions[AppState.currentPracticeIndex];
    AppState._pqTargetSecs = null;
    // ── Empty-queue guard ──
    // Mode exit / refill-failure paths clear the queue before this runs;
    // without the guard, reading `.imageDataUrl` off undefined throws and the
    // rest of the teardown sequence dies with it.
    if (!AppState.currentQ) return;
    try { window.PencilInk?.sync?.(); } catch (_) {}
    AppState.selectedMcq = null;
    const submitted = AppState.practiceSubmittedFlags[AppState.currentPracticeIndex];
    const _pqIdx = AppState.currentPracticeIndex;
    AppState._pqHealthByIdx = AppState._pqHealthByIdx || {};
    if (AppState._pqHealthByIdx[_pqIdx] == null) {
        try { AppState._pqHealthByIdx[_pqIdx] = _getChapterHealth(AppState.currentQ.subject, AppState.currentQ.chapter); }
        catch (_) { AppState._pqHealthByIdx[_pqIdx] = null; }
    }
    if (!submitted) {
        window._pendingSolveConfidence = null;
        if (AppState._pqEloByIdx) delete AppState._pqEloByIdx[_pqIdx];
        if (AppState._pqCritByIdx) delete AppState._pqCritByIdx[_pqIdx];
        const _cBtn = document.getElementById('practice-continue-btn');
        if (_cBtn) _cBtn.style.display = 'none';
    }
    const container = document.getElementById('practice-modal-content');
    if (!container) return;
    container.scrollTop = 0;
    try { document.getElementById('practice-modal').scrollTop = 0; } catch (_) {}
    let questionImageHtml = '';
    if (!AppState.photoHidden) {
        if (AppState.currentQ.imageDataUrl) {
            questionImageHtml = `<img id="practice-modal-img" src="${_safeImgSrc(AppState.currentQ.imageDataUrl)}" onclick="openPracticeImageLightbox(this.src)" style="max-width:100%; max-height:360px; border-radius:16px; margin-bottom:16px; transition: opacity 0.3s; cursor: pointer;">`;
        } else if (AppState.currentQ.driveImageId && typeof AppState.driveAccessToken !== 'undefined' && AppState.driveAccessToken) {
            questionImageHtml = `<img id="practice-modal-img" src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='90' viewBox='0 0 140 90'><rect width='140' height='90' rx='8' fill='%23090B11'/><path d='M10 20V10h10M120 10h10v10M10 70v10h10M120 80h10V70' fill='none' stroke='%23E5C07B' stroke-opacity='0.45' stroke-width='1.2' stroke-linecap='round'/><circle cx='70' cy='38' r='16' fill='none' stroke='%23E5C07B' stroke-opacity='0.28' stroke-width='1' stroke-dasharray='2 3'/><circle cx='70' cy='38' r='2' fill='%23E5C07B' fill-opacity='0.55'/><text x='70' y='69' fill='%23B89B62' font-family='monospace' font-size='8' letter-spacing='1.1' text-anchor='middle'>ACQUIRING PLATE…</text></svg>" onclick="openPracticeImageLightbox(this.src)" style="max-width:100%; max-height:360px; border-radius:16px; margin-bottom:16px; cursor: pointer;">`;
            // Capture the question this fetch belongs to — the user can hit
            // Next/skip before it resolves, and the old code then attached the
            // image to the NEW current question (and persisted the mixup).
            const _imgQ = AppState.currentQ;
            fetchMediaFromDrive(_imgQ.driveImageId, AppState.driveAccessToken).then(b64 => {
                if (!b64) return;
                if (AppState.currentQ !== _imgQ) return;   // navigated away — drop the stale fetch
                if (!_imgQ.imageDataUrl) _imgQ.imageDataUrl = b64;
                let modalImg = document.getElementById('practice-modal-img');
                if (modalImg && AppState.currentQ === _imgQ) modalImg.src = b64;
            });
        }
    }
    let diagramHtml = AppState.currentQ.diagramImageUrl ?
        `<div class="pq-media-block"><img src="${_safeImgSrc(AppState.currentQ.diagramImageUrl)}" onclick="event.stopPropagation();openPracticeImageLightbox(this.src)" style="max-width:100%; max-height:300px; border-radius:12px; cursor:zoom-in;"></div>` :
        '';
    // ── Side-by-side Q&A grid (100%-zoom fit): media left, text right. Only when
    // BOTH exist — text-only questions render exactly as before (zero solving
    // impact). All solving UI (options/numeric/confidence/result) stays
    // full-width BELOW the grid.
    const _hasMedia = !!(questionImageHtml || diagramHtml);
    const _hasText = !!(AppState.currentQ.extractedText);
    const _splitView = !!(_hasMedia && _hasText);
    const _density = _pqComputeDensity(AppState.currentQ.extractedText || '');
    const modalEl = document.getElementById('practice-modal');
    if (modalEl) {
        modalEl.classList.toggle('pq-has-media', _splitView);
        modalEl.setAttribute('data-pq-density', _density);
    }
    if (!submitted) {
        const headerSlot = document.getElementById('elo-header-slot');
        if (headerSlot) {
            if (headerSlot._chipWipeTimer) { clearTimeout(headerSlot._chipWipeTimer); headerSlot._chipWipeTimer = null; }
            headerSlot.innerHTML = '';
        }
    }
    const _textHtml = _hasText ?
        `<div class="latex" id="latex-render">${_pqDecorateText(AppState.currentQ.extractedText)}</div>` : '';
    let html = `<div class="pq-solve-wrap">`;
    if (_hasMedia && _hasText) {
        html += `<div class="pq-qa-grid"><div class="pq-qa-text">${_textHtml}</div>` +
            `<div class="pq-qa-media">${questionImageHtml}${diagramHtml}</div></div>`;
    } else {
        html += `${questionImageHtml}${diagramHtml}${_textHtml}`;
    }

    if (submitted) {
        const _curQ = AppState.currentQ;
        if (_curQ.type === 'mcq' && Array.isArray(_curQ.options) && _curQ.options.length > 0 && _pqIsGradedQuestion(_curQ, _pqIdx)) {
            const _letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
            const _snap = AppState._pqAttemptSnapByIdx && AppState._pqAttemptSnapByIdx[_pqIdx];
            const _pickedSet = new Set(String((_snap && _snap.userSelectedOption) || '').toUpperCase().split(/[^A-Z]+/).filter(Boolean));
            let _correctLetters = [];
            try { _correctLetters = resolveMcqCorrectLetters(_curQ); } catch (_) {}
            const _correctSet = new Set((_correctLetters || []).map(l => String(l).toUpperCase()));
            const _rmRes = AppState._pqRematchResultByIdx && AppState._pqRematchResultByIdx[_pqIdx];
            const _isFailed = (_rmRes === 'failed') || (!_rmRes && (_curQ.status === 'wrong' || _curQ.status === 'error'));
            const _priorRaw = (AppState._pqPriorPickByIdx && AppState._pqPriorPickByIdx[_pqIdx]) || '';
            const _priorSet = new Set(String(_priorRaw).toUpperCase().split(/[^A-Z]+/).filter(Boolean));
            html += `<div class="pq-opts is-graded" style="margin-top:6px;">`;
            _curQ.options.forEach((opt, _oi) => {
                const optImg = _gemOptionImageUrl(_curQ, opt)
                    ? `<img src="${_safeImgSrc(_gemOptionImageUrl(_curQ, opt))}" alt="Option figure" style="display:block; max-width:140px; max-height:140px; border-radius:8px; margin:8px auto 0; border:1px solid rgba(59,130,246,0.5);">`
                    : '';
                const _ltr = _letters[_oi] || String(_oi + 1);
                const _isCorr = _correctSet.has(_ltr);
                const _isWrongPick = _pickedSet.has(_ltr) && !_isCorr;
                const _cls = _isCorr ? 'is-correct' : (_isWrongPick ? 'is-wrong-pick' : 'is-dimmed');
                const _repeatHtml = (_isFailed && _isWrongPick && _priorSet.has(_ltr))
                    ? `<span class="pq-opt-repeat">picked before</span>`
                    : '';
                html += `<div class="mcq-option has-letter ${_cls}" data-option="${escapeAttribute(opt)}">
                        <span class="pq-opt-letter">${_ltr}</span><span class="pq-opt-text">${escapeHtml(opt)}${optImg}</span>${_repeatHtml}
                      </div>`;
            });
            html += `</div>`;
        }
        html += _pqBuildRevealZoneHTML(AppState.currentQ, _pqIdx);
        html += `</div>`;
        container.innerHTML = html;
        // Hydrate LaTeX synchronously (the observer is a backup). Clear any
        // stale render stamp so a re-render is never skipped.
        container.removeAttribute('data-math-rendered');
        processElementMath(container);
        document.getElementById('practice-submit-btn').style.display = 'none';
        const _contBtn = document.getElementById('practice-continue-btn');
        if (_contBtn) {
            if (_pqIsGradedQuestion(AppState.currentQ, _pqIdx) && !AppState.bountyMode) {
                _pqSetContinueLabel(_contBtn, isLockinSuddenDeath());
                _contBtn.style.display = '';
            } else {
                _contBtn.style.display = 'none';
            }
        }
        try { _updatePracticeHUD(); } catch (_) {}
        try { _pqCancelChromeFade(); } catch (_) {}
        try { _pqSyncState(); } catch (_) {}
        try { _pqBindStageKeys(); } catch (_) {}
        try { _pqBindOverrideEvents(); } catch (_) {}
        try { _pqRenderDiag(); } catch (_) {}
        try { _syncPracticeDuelPill(); } catch (_) {}
        try { _pqUpdatePace(); } catch (_) {}
        try { _pqBindHold(); } catch (_) {}
        return;
    }

    if (AppState.currentQ.type === 'mcq' && AppState.currentQ.options.length) {
        const isMulti = Array.isArray(AppState.currentQ.correctAnswer);
        html += `<div class="pq-opts" style="margin-top:6px;">`;
        const _letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
        AppState.currentQ.options.forEach((opt, _oi) => {
            const optImg = _gemOptionImageUrl(AppState.currentQ, opt)
                ? `<img src="${_safeImgSrc(_gemOptionImageUrl(AppState.currentQ, opt))}" alt="Option figure" style="display:block; max-width:140px; max-height:140px; border-radius:8px; margin:8px auto 0; border:1px solid rgba(59,130,246,0.5);">`
                : '';
            const _ltr = _letters[_oi] || String(_oi + 1);
            html += `<div class="mcq-option has-letter ${isMulti ? 'multi-option' : ''}"
                          data-option="${escapeAttribute(opt)}">
                    <span class="pq-opt-letter">${_ltr}</span><span class="pq-opt-text">${escapeHtml(opt)}${optImg}</span>
                  </div>`;
        });
        html += `</div>`;
        document.getElementById('practice-submit-btn').style.display = 'inline-block';
        document.getElementById('practice-submit-btn').innerText = 'Lock In Answer';
        if (AppState.currentQ.type === 'mcq') document.getElementById('practice-submit-btn').style.display = 'none';

    } else if (AppState.currentQ.type === 'numeric') {
        html +=
            `<div class="input-group" style="margin-top:16px;"><label>Numeric answer:</label><input type="number" step="any" id="numeric-answer-input" class="pomo-input" placeholder="0.00"></div>`;
        document.getElementById('practice-submit-btn').style.display = 'inline-block';
        document.getElementById('practice-submit-btn').innerText = 'Lock In Answer';
        if (AppState.currentQ.type === 'mcq') document.getElementById('practice-submit-btn').style.display = 'none';
    } else {
        document.getElementById('practice-submit-btn').style.display = 'inline-block';
        document.getElementById('practice-submit-btn').innerText = 'Reveal Answer';
    }
    html += `</div>`;
    container.innerHTML = html;
    container.removeAttribute('data-math-rendered');
    processElementMath(container);
    container.querySelectorAll('.mcq-option').forEach(el => {
        el.addEventListener('click', function (e) {
            const optionText = decodeOption(this.getAttribute('data-option'));
            toggleMcqOption(this, optionText);
        });
    });
    const _numInputEl = document.getElementById('numeric-answer-input');
    if (_numInputEl) {
        const _submitBtn = document.getElementById('practice-submit-btn');
        const _syncNumReady = () => {
            if (_submitBtn) _submitBtn.classList.toggle('is-ready', _numInputEl.value.trim().length > 0);
        };
        _syncNumReady();
        _numInputEl.addEventListener('input', _syncNumReady);
        _numInputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                practiceSubmit();
            }
        });
    }
    try { _updatePracticeHUD(); } catch (_) {}
    try { _pqArmChromeFade(); } catch (_) {}
    try { _pqSyncState(); } catch (_) {}
    try { _pqBindStageKeys(); } catch (_) {}
    try { _pqRenderDiag(); } catch (_) {}
    try { _syncPracticeDuelPill(); } catch (_) {}
    try { _pqUpdatePace(); } catch (_) {}
    try { _pqBindHold(); } catch (_) {}
}

export function toggleMcqOption(element, optionText) {
    const isMulti = Array.isArray(AppState.currentQ.correctAnswer);

    if (!isMulti) {
        AppState.selectedMcq = optionText;
        document.querySelectorAll('.mcq-option').forEach(el => el.classList.remove('selected'));
        element.classList.add('selected');
    } else {
        element.classList.toggle('selected');
        const allSelected = document.querySelectorAll('.mcq-option.selected');
        AppState.selectedMcq = Array.from(allSelected).map(el => el.dataset.option);
    }

    const submitBtn = document.getElementById('practice-submit-btn');
    if (submitBtn && AppState.currentQ && AppState.currentQ.type === 'mcq' && Array.isArray(AppState.currentQ.options) && AppState.currentQ.options.length > 0) {
        const hasSel = isMulti ? (Array.isArray(AppState.selectedMcq) && AppState.selectedMcq.length > 0) : !!AppState.selectedMcq;
        submitBtn.style.display = hasSel ? 'inline-block' : 'none';
        if (hasSel) {
            submitBtn.innerText = 'Lock In Answer';
            submitBtn.classList.add('is-ready');
        } else {
            submitBtn.classList.remove('is-ready');
        }
    }
}

// ── Practice Stage HUD: Q counter + progress + rail dots ─────────────
// Fullscreen stage chrome (Q counter + progress). Pure presentation — never
// touches grading, Elo, timers or queues. Safe to call on every render.
function _updatePracticeHUD() {
    try {
        const qs = AppState.practiceQuestions || [];
        const total = qs.length || 1;
        const cur = Math.min((AppState.currentPracticeIndex || 0) + 1, total);
        const curEl = document.getElementById('pq-cur');
        const totEl = document.getElementById('pq-total');
        if (curEl) curEl.textContent = String(cur);
        if (totEl) totEl.textContent = String(total);
        const fill = document.getElementById('pq-progress-fill');
        if (fill) fill.style.width = ((cur / total) * 100).toFixed(1) + '%';
    } catch (_) {}
}

window.__pqZoomCurrent = function () {
    try {
        const img = document.getElementById('practice-modal-img');
        if (img && img.src) openPracticeImageLightbox(img.src);
    } catch (_) {}
};

// ── Practice chrome auto-fade: bottom nav melts away while solving ──────
// Footer-only (#practice-footer): after 10s idle on an UNSUBMITTED question
// the bar cross-fades out over ~3.5s (CSS class .pq-chrome-hidden); any tap
// on the stage restores it and restarts the 10s clock. Answered/result
// state never fades (footer forced visible). Pure presentation — never
// touches grading, Elo, timers or queues.
let _pqChromeFadeTimer = null;
let _pqChromeTapBound = false;

function _pqChromeModal() {
    try { return document.getElementById('practice-modal'); } catch (_) { return null; }
}

function _pqChromeAnswered() {
    try {
        const flags = AppState.practiceSubmittedFlags;
        if (Array.isArray(flags) && typeof AppState.currentPracticeIndex === 'number') {
            if (!!flags[AppState.currentPracticeIndex]) return true;
        }
    } catch (_) {}
    return false;
}

function _pqChromeOverlayOpen() {
    try {
        if (document.body && document.body.classList.contains('sp-deck-open')) return true;
        if (document.getElementById('skip-popover')) return true;
        const sol = document.getElementById('solution-modal');
        if (sol && sol.classList.contains('active')) return true;
        const err = document.getElementById('error-reason-modal');
        if (err && err.classList.contains('active')) return true;
        const lb = document.getElementById('practice-image-lightbox');
        if (lb && lb.style.display !== 'none' && lb.offsetParent !== null) return true;
    } catch (_) {}
    return false;
}

function _pqCancelChromeFade() {
    try {
        if (_pqChromeFadeTimer) { clearTimeout(_pqChromeFadeTimer); _pqChromeFadeTimer = null; }
        const m = _pqChromeModal();
        if (m) m.classList.remove('pq-chrome-hidden');
    } catch (_) {}
}

function _pqArmChromeFade(delayMs) {
    try {
        if (_pqChromeFadeTimer) { clearTimeout(_pqChromeFadeTimer); _pqChromeFadeTimer = null; }
        const m = _pqChromeModal();
        if (!m) return;
        _pqEnsureChromeTapBound();
        // Every fresh question starts with the bar visible.
        m.classList.remove('pq-chrome-hidden');
        // Answered/result state: stay visible, no timer.
        if (_pqChromeAnswered()) return;
        const wait = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : 10000;
        _pqChromeFadeTimer = setTimeout(() => {
            _pqChromeFadeTimer = null;
            try {
                const mm = _pqChromeModal();
                if (!mm || !mm.classList.contains('active')) return;
                if (_pqChromeAnswered()) return;
                // Don't fade under an open popover/lightbox/solution — retry shortly.
                if (_pqChromeOverlayOpen()) { _pqArmChromeFade(5000); return; }
                mm.classList.add('pq-chrome-hidden');
            } catch (_) {}
        }, wait);
    } catch (_) {}
}

function _pqOnChromeActivity() {
    try {
        const m = _pqChromeModal();
        if (!m || !m.classList.contains('active')) return;
        // Hidden → restore; visible → just reset the 10s idle clock.
        _pqArmChromeFade();
    } catch (_) {}
}

function _pqEnsureChromeTapBound() {
    if (_pqChromeTapBound) return;
    try {
        const m = _pqChromeModal();
        if (!m) return;
        m.addEventListener('pointerdown', _pqOnChromeActivity, { passive: true });
        m.addEventListener('pq:chrome-activity', _pqOnChromeActivity);
        m.addEventListener('keydown', _pqOnChromeActivity);
        m.addEventListener('input', _pqOnChromeActivity);
        // Scroll doesn't bubble — capture catches card/modal track scrolls.
        m.addEventListener('scroll', _pqOnChromeActivity, { passive: true, capture: true });
        _pqChromeTapBound = true;
    } catch (_) {}
}

// Returns a data-option value verbatim. getAttribute()/dataset ALREADY
// entity-decode the value at parse time (escapeAttribute's single encode is
// inverted by the parser's single decode = the original option text). The
// previous DOMParser step decoded TWICE: it re-parsed the restored "<" / ">"
// characters as live markup, so any option containing "<" (e.g. "A) $a<b$")
// was truncated to "A) $a" and became unselectable ("That's not a valid
// pick"), and literal "&lt;"-style text was corrupted into "<".
function decodeOption(raw) {
    return raw;
}

/**
 * True when a live Pomodoro block or the main countdown timer is ALREADY
 * incrementing `studySecs` second-by-second. Any path that deposits a
 * lump-sum time total into `studySecs` MUST consult this first, otherwise
 * the same seconds are counted twice. Single definition — the practice-modal
 * deposit and the deep-work Elo multiplier both read it.
 */
function _studyTimeDepositBlocked() {
    try {
        return document.body.classList.contains('pomo-active') ||
            document.body.classList.contains('timer-running') ||
            (typeof window._pomoRunning === 'boolean' && window._pomoRunning);
    } catch (_) {
        return false;
    }
}

// ── Practice Time → Daily/Subjective Study Counter Convergence ────────────
// Injects the accumulated stopwatch seconds from the current question
// practice attempt directly into the global studySecs tracker (the same
// object the Pomodoro deep-focus blocks write into). This makes the time
// spent actively executing a question count toward the user's daily study
// total and per-subject HUD volume, with an immediate live repaint.
//
// GUARD: The caller MUST have just set
//   AppState.practiceSubmittedFlags[AppState.currentPracticeIndex] = true
// immediately before invoking this, so the early-return guard at the top of
// practiceSubmit() prevents multi-counting on re-entry. We re-check the flag
// here as a second line of defence to guarantee the injection runs exactly
// once per single question attempt session.
function _injectPracticeTimeIntoStudySecs() {
    try {
        if (!AppState.currentQ) return;
        // Second-line guard: only inject when this attempt session is truly
        // finalised (flag already flipped to true by the caller).
        if (!AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) return;

        if (_studyTimeDepositBlocked()) {
            // The time spent on this question has already been tracked second-by-second by pomodoro.js.
            // Bypassing mutation to prevent double-counting. Just refresh layout and save.
            if (typeof updateStudyTimeHeader === 'function') updateStudyTimeHeader();
            saveAllAsync().catch(console.error);
            return;
        }

        // ── Canonical subject key (storage.js). This is a time DEPOSIT, i.e. a
        // counter write, so a non-canonical subject is a no-op — never 'physics'.
        const subjKey = normSubjKeyStrict(AppState.currentQ.subject);

        // studySecs keys are lowercase: physics / chemistry / maths
        if (!subjKey || !(subjKey in studySecs)) return;

        const seconds = Math.max(0, Math.floor(AppState.practiceSeconds || 0));
        if (seconds <= 0) return;

        // ⚡ CRITICAL FIX: Deposit time directly using the canonical normalized key
        studySecs[subjKey] += seconds;

        // Live HUD repaint — updateStudyTimeHeader reads studySecs and
        // repaints the dashboard counters. Lazy-import pomodoro.js to avoid
        // any static circular-dependency edge cases.
        import('./pomodoro.js').then(m => {
            if (typeof m.updateStudyTimeHeader === 'function') m.updateStudyTimeHeader();
        }).catch(() => { /* fall back to the already-imported binding */ });
        // Fallback: the function is already imported at module load, so call
        // it directly too (cheap — it just reads state and writes to the DOM).
        if (typeof updateStudyTimeHeader === 'function') updateStudyTimeHeader();

        // Persist the mutation to IndexedDB/Cloud sync pipelines.
        saveAllAsync().catch(console.error);
    } catch (e) {
        console.error('Failed to inject practice time into studySecs:', e);
    }
}

// ============================================================================
// COGNITIVE MMR & ELO MATRIX ENGINE — HARDCORE ASYMMETRIC GRIND EDITION
// ============================================================================
// Subject-segregated, uncapped Cognitive Matchmaking Rating system. Runs
// entirely without a pre-existing question-difficulty database by reverse-
// engineering an "Implied Difficulty Rating" (IDR, stored as qElo) for every
// question at runtime from user execution telemetry.
//
// Refactored with Asymmetric Antagonistic Scaling Curves to enforce a gritty,
// low-yield MMO grind style that cushions falls at low levels and heavily
// compresses gains while amplifying drop penalties at high rankings.
// ============================================================================

// Foundational K-factor baselines scaled down to enforce tight, micro-incremental progression
const ELO_SUBJECT_BASELINES = {
    physics:   { K: 12, defaultTime: 180 },
    chemistry: { K: 12, defaultTime: 90  },
    maths:     { K: 16, defaultTime: 240 },
};

// Strict competitive rank brackets.
// `icon` is a glyphs.js sprite name (thin engraved strokes, theme ink) — the
// old emoji tier marks broke the monochrome instrument language of the chips.
const ELO_RANK_TIERS = [
    { min: 0,    max: 1199,      name: 'NPC',                  icon: 'person' },
    { min: 1200, max: 1599,      name: 'Skill Issue',          icon: 'skull' },
    { min: 1600, max: 1999,      name: 'Cooking',              icon: 'flame' },
    { min: 2000, max: 2399,      name: 'Let Him Cook',         icon: 'spark' },
    { min: 2400, max: 2799,      name: 'Diffed the Exam',      icon: 'trophy' },
    { min: 2800, max: Infinity,  name: 'Unhinged Gigachad',    icon: 'hardcore' },
];

/** Tier icon as inline sprite markup; typographic fallback before glyphs.js runs. */
function _tierIconMarkup(tier) {
    if (!tier || !tier.icon) return '';
    if (typeof window !== 'undefined' && typeof window.__glyph === 'function') {
        return window.__glyph(tier.icon);
    }
    return (typeof window !== 'undefined' && window.__glyphText && window.__glyphText[tier.icon]) || '';
}

/**
 * Parse any integer rating into its competitive skill tier.
 */
function getRankTierDetails(rating) {
    const r = Math.max(0, Math.floor(Number(rating) || 0));
    for (const t of ELO_RANK_TIERS) {
        if (r >= t.min && r <= t.max) {
            return { name: t.name, icon: t.icon, badge: `${window.__glyphText ? (window.__glyphText[t.icon] || '') : ''} ${t.name}`.trim(), rating: r };
        }
    }
    const top = ELO_RANK_TIERS[ELO_RANK_TIERS.length - 1];
    return { name: top.name, icon: top.icon, badge: `${window.__glyphText ? (window.__glyphText[top.icon] || '') : ''} ${top.name}`.trim(), rating: r };
}

/** Returns the lower bound of the tier immediately above the current rating. */
function _getNextTierThreshold(rating) {
    const r = Math.max(0, Math.floor(Number(rating) || 0));
    for (let i = 0; i < ELO_RANK_TIERS.length; i++) {
        const t = ELO_RANK_TIERS[i];
        if (r >= t.min && r <= t.max) {
            return i + 1 < ELO_RANK_TIERS.length ? (t.max + 1) : null;
        }
    }
    return null;
}

/** Returns the human-readable name of the tier immediately above the rating. */
function _getNextTierName(rating) {
    const r = Math.max(0, Math.floor(Number(rating) || 0));
    for (let i = 0; i < ELO_RANK_TIERS.length; i++) {
        const t = ELO_RANK_TIERS[i];
        if (r >= t.min && r <= t.max) {
            return i + 1 < ELO_RANK_TIERS.length ? ELO_RANK_TIERS[i + 1].name : t.name;
        }
    }
    return '';
}

/**
 * Historical chapter average execution time (seconds).
 */
function _getChapterAvgTime(subject, chapter) {
    const safeSubject = _normalizeSubjectKey(subject);
    const baseline = ELO_SUBJECT_BASELINES[safeSubject];
    if (!baseline) return 180;
    const timed = AppState.questionBank.filter(q =>
        q.subject === safeSubject && _chaptersMatch(q.chapter, chapter) &&
        q.timeTaken > 0 && !q.isAnomaly
    );
    if (timed.length === 0) return baseline.defaultTime;
    const sum = timed.reduce((acc, q) => acc + (q.timeTaken || 0), 0);
    return sum / timed.length;
}

/**
 * Running average qElo across a chapter's non-anomalous questions.
 */
function _getChapterAvgElo(subject, chapter) {
    const safeSubject = _normalizeSubjectKey(subject);
    const qs = AppState.questionBank.filter(q =>
        q.subject === safeSubject && _chaptersMatch(q.chapter, chapter) && !q.isAnomaly
    );
    if (qs.length === 0) return 1200;
    const sum = qs.reduce((acc, q) => acc + _safeQElo(q), 0);
    return sum / qs.length;
}

/** Volume of unresolved friction items currently in the bank. */
function _getActiveErrorBankCount() {
    return AppState.questionBank.filter(q => q.status === 'error' || q.status === 'wrong').length;
}

/**
 * Chapter Health — how exam-ready is this chapter RIGHT NOW.
 *
 * Delegates to the Memory Kernel v2 (power-law retrievability, per-item
 * stability). The kernel owns the arithmetic; this function owns WHICH
 * questions count, and that choice is the whole ballgame:
 *
 *   universe = every bank question in the chapter
 *   reviewed = the subset carrying objective review evidence (hasReviewRecord)
 *   health   = Σ_universe ( qElo · R ) / Σ_universe ( qElo ) × 100
 *
 * A question with no review record contributes ZERO retention. The legacy
 * filter (`errorReason` && status ∈ error/solved/wrong) had two failure modes
 * that made a barely-touched chapter read as near-perfect:
 *
 *   1. It pooled ONLY previously-errored questions, so the solved material you
 *      had actually studied was invisible while every untouched question was
 *      invisible too — health described a handful of items, not the chapter.
 *   2. The surviving errors mostly carried no timestamp, and `retrievabilityAt`
 *      reads a missing anchor as Δt=0. Wrong answers you had never re-drilled
 *      were therefore scoring a free 100% and out-weighing the one genuinely
 *      stale item.
 *
 * Measured on a 680-question bank: a 79-question chapter with 2 reviewed
 * questions reported 86.8% — the healthiest chapter in the app.
 *
 * This is a PURE READ (never mutates), so it is safe at high frequency from
 * layout/telemetry loops. Permanent field attachment happens once, at write
 * time, in `calculateEloMigration` / `practiceSubmit` / `confirmErrorLog`.
 *
 * @param {string} subject  Raw subject key (aliases auto-normalised).
 * @param {string} chapter  Chapter name.
 * @returns {number} Chapter health, clamped to [10, 100]. 50 only when the
 *                   chapter holds no questions at all (genuinely unknown);
 *                   10 when it holds material but none of it was studied.
 */
function _getChapterHealth(subject, chapter) {
    const safeSubject = _normalizeSubjectKey(subject);
    const universe = AppState.questionBank.filter(q =>
        q.subject === safeSubject && _chaptersMatch(q.chapter, chapter)
    );
    if (universe.length === 0) return 50;   // no material → nothing to be healthy about
    const reviewed = universe.filter(hasReviewRecord);
    if (reviewed.length === 0) return 10;    // material exists, none of it studied

    try {
        const stats = chapterMemoryStats(reviewed, { universe, nowMs: Date.now() });
        if (!stats) return 10;
        return Math.max(10, Math.min(100, stats.health));
    } catch (_) { return 50; }
}

/**
 * JIT (Just-In-Time) legacy-data hydration for the biological-memory fields.
 *
 * Resolves `easeFactor`, `qElo`, and `lastReviewedAt` for a single question
 * using the backward-compatibility fallback rules, WITHOUT mutating the source
 * object. This keeps the read path (chapter-health loops) safe against legacy
 * shapes while the write path (`calculateEloMigration` etc.) permanently
 * attaches the canonical fields on save.
 *
 * @param {object} q  A question object from `AppState.questionBank`.
 * @returns {{easeFactor:number, qElo:number, lastReviewedAt:string}}
 */
function _hydrateMemoryFields(q) {
    // ── easeFactor: default baseline 2.5 when missing/undefined. ──
    const easeFactor = (typeof q.easeFactor === 'number' && isFinite(q.easeFactor))
        ? q.easeFactor
        : 2.5;

    // ── qElo: use existing value; fallback to 1200 if missing/volatile-absent.
    //    (Chapter-average fallback is applied by callers when relevant; here we
    //    only guarantee a non-null numeric weight so the harmonic mean never
    //    divides by zero.) ──
    const qElo = (typeof q.qElo === 'number' && isFinite(q.qElo) && q.qElo > 0)
        ? q.qElo
        : 1200;

    // ── lastReviewedAt: hydrate per the legacy blueprint. ──
    let lastReviewedAt = q.lastReviewedAt;
    if (!lastReviewedAt || isNaN(new Date(lastReviewedAt).getTime())) {
        // Rule 1: if historyLogs exists and has entries, parse the LATEST log.
        if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) {
            let latestMs = NaN;
            for (const log of q.historyLogs) {
                if (log && log.timestamp) {
                    const t = new Date(log.timestamp).getTime();
                    if (!isNaN(t) && (isNaN(latestMs) || t > latestMs)) latestMs = t;
                }
            }
            if (!isNaN(latestMs)) lastReviewedAt = new Date(latestMs).toISOString();
        }
        // Rule 2: status === 'solved' -> 1 day ago.
        if (!lastReviewedAt && q.status === 'solved') {
            lastReviewedAt = new Date(Date.now() - 86400000).toISOString();
        }
        // Rule 3: status === 'error' | 'wrong' -> now (0 hours elapsed).
        if (!lastReviewedAt && (q.status === 'error' || q.status === 'wrong')) {
            lastReviewedAt = new Date(Date.now()).toISOString();
        }
        // Final safety net: treat as just-seen for a neutral decay baseline.
        if (!lastReviewedAt) {
            lastReviewedAt = new Date(Date.now()).toISOString();
        }
    }

    return { easeFactor, qElo, lastReviewedAt };
}

/** Deep Work Block multiplier (μ_block). */
function _getDeepWorkBlockMultiplier() {
    if (window._eloDistractionFlag === true) return 0.75;
    if (AppState.practiceTimer !== null) return 1.5;
    if (_studyTimeDepositBlocked()) return 1.5;
    return 1.0;
}

/**
 * Normalise subject aliases for DISPLAY / GROUPING / LOOKUP only.
 *
 * Unknown subjects pass straight through here, which is correct for a label
 * or a bucket key — but NOT for anything that writes a counter, prices a
 * target or deposits time. Those paths must use `normSubjKeyStrict`
 * (storage.js) and skip on null so an out-of-domain question can never be
 * misfiled into the physics ledger.
 */
function _normalizeSubjectKey(subject) {
    const raw = String(subject || '').trim().toLowerCase();
    if (raw === 'math' || raw === 'mathematics') return 'maths';
    return raw;
}

/**
 * Case-insensitive chapter comparison. Chapter names arrive in mixed case
 * (Gem dict "Modern Physics" vs user-typed "modern physics"), and every
 * chapter filter used to be a strict `===` — so the same questions could
 * render under two chapter tiles / lists. Matching is trim + lowercase.
 */
function _chaptersMatch(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

/** Consolidated Global Meta-MMR with non-linear p-norm harmonic mapping. */
function _computeGlobalMetaMMR(eP, eC, eM) {
    const clampPos = v => Math.max(1, Number(v) || 1);
    const P = clampPos(eP), C = clampPos(eC), M = clampPos(eM);
    const harm = Math.pow((P ** -2 + C ** -2 + M ** -2) / 3, -1 / 2);
    const mean = (P + C + M) / 3;
    const penalty = 0.15 * (Math.max(0, mean - P) + Math.max(0, mean - C) + Math.max(0, mean - M));
    return Math.max(0, Math.round(harm - penalty));
}

// ════════════════════════════════════════════════════════════════════════════
//  ELO v2 — rating uncertainty (Glicko-lite), calibration capture,
//  guess correction, retrievability gating, chapter-level ability (θ_c)
// ════════════════════════════════════════════════════════════════════════════

/** Lazily hydrate the additive Elo-v2 state on AppState (merge-safe: additive). */
function _ensureEloV2State() {
    if (!AppState.elo.rd || typeof AppState.elo.rd !== 'object') AppState.elo.rd = {};
    if (!AppState.chapterTheta || typeof AppState.chapterTheta !== 'object') AppState.chapterTheta = {};
    if (!Array.isArray(AppState.calibrationLog)) AppState.calibrationLog = [];
}

/**
 * Current rating deviation for a subject — WIDE means the estimate is young
 * or stale and should move fast; NARROW means well-calibrated and stable.
 * Widens with idle days since the last Elo write (staleness).
 */
function _rdForSubject(subject) {
    _ensureEloV2State();
    const rd = Number(AppState.elo.rd[subject]);
    let cur = (isFinite(rd) && rd > 0) ? rd : RD_TUNING.START;
    if (AppState.eloUpdatedAt > 0) {
        const idleDays = Math.max(0, (Date.now() - AppState.eloUpdatedAt) / 86400000);
        if (idleDays > 0) {
            const widen = idleDays * RD_TUNING.DRIFT_PER_DAY;
            cur = Math.min(RD_TUNING.CAP, Math.sqrt(cur * cur + widen * widen));
        }
    }
    return cur;
}

/**
 * Effective K-factor — replaces the fixed K=32. A fresh profile swings ~64
 * points per solve; a calibrated one settles to ~10. This is the Glicko
 * insight (uncertainty-weighted updates) without the full Glicko-2 math.
 */
function _kEff(subject, baseK) {
    const rd = _rdForSubject(subject);
    const scale = Math.max(0.25, Math.min(2, rd / RD_TUNING.K_REF_RD));
    return Math.max(8, Math.min(RD_TUNING.K_MAX, (baseK || 32) * scale));
}

/** Remove one solve's worth of rating variance (√(rd²−C²) model). */
function _shrinkRdAfterSolve(subject) {
    _ensureEloV2State();
    const cur = _rdForSubject(subject);
    const c = RD_TUNING.SHRINK_PER_SOLVE;
    const next = Math.sqrt(Math.max(RD_TUNING.FLOOR * RD_TUNING.FLOOR, cur * cur - c * c));
    AppState.elo.rd[subject] = Math.max(RD_TUNING.FLOOR, next);
}

/**
 * Continuous retrievability gate — replaces the flat 0.25× re-solve discount
 * with the psychology it was approximating: correctly solving an item you were
 * ABOUT to forget (low R) proves real strength and earns ~full credit;
 * re-solving one you saw yesterday (high R) proves almost nothing (~0.15×).
 * Never-seen items always earn 1.0×.
 */
function _retrievabilityGate(questionObj) {
    if (!questionObj) return { scale: 1, r: null };
    const hasHistory = !!questionObj.firstAttemptResult ||
        (Number(questionObj.solveCount) || 0) > 0 ||
        (Array.isArray(questionObj.historyLogs) && questionObj.historyLogs.length > 0);
    if (!hasHistory) return { scale: 1, r: null };
    let r = 1;
    try { r = currentRetrievability(questionObj); } catch (_) { r = 1; }
    const clamped = Math.max(0, Math.min(1, r));
    return { scale: 0.15 + 0.85 * (1 - clamped), r: clamped };
}

/**
 * Guess correction for single-answer 4-option MCQs (3PL-flavored floor):
 * blind luck succeeds 25% of the time, so observed score S is rescaled to
 * S_eff = (S − g)/(1 − g) before the rating update. A lucky coin-flip now
 * moves the needle ~0 instead of +K; a genuine wrong answer still stings.
 */
function _guessAdjustedScore(questionObj, S) {
    try {
        if (!questionObj || questionObj.type !== 'mcq') return { sEff: S, adjusted: false };
        if (Array.isArray(questionObj.correctAnswer)) return { sEff: S, adjusted: false }; // multi → partial-credit path
        if (!Array.isArray(questionObj.options) || questionObj.options.length !== 4) return { sEff: S, adjusted: false };
        const g = 0.25;
        return { sEff: Math.max(-1, Math.min(1, (S - g) / (1 - g))), adjusted: true };
    } catch (_) { return { sEff: S, adjusted: false }; }
}

/**
 * Consume the pending pre-reveal confidence (set by the Error Matrix SR
 * drawer just before this solve resolved). Logs a Brier entry for the weekly
 * Calibration Report and returns the anchor probability (or null).
 */
function _consumeConfidence(S) {
    _ensureEloV2State();
    const lvl = window._pendingSolveConfidence || null;
    window._pendingSolveConfidence = null;
    if (!lvl || !Object.prototype.hasOwnProperty.call(CONFIDENCE_ANCHORS, lvl)) return null;
    const p = CONFIDENCE_ANCHORS[lvl];
    try {
        AppState.calibrationLog.push({ t: Date.now(), p, s: Math.max(0, Math.min(1, Number(S) || 0)) });
        if (AppState.calibrationLog.length > CALIBRATION_LOG_CAP) {
            AppState.calibrationLog = AppState.calibrationLog.slice(-CALIBRATION_LOG_CAP);
        }
        // Persist immediately (coalesced) — the log is durable IndexedDB state
        // now, not session memory, so it must ride every commit path.
        saveAllAsync().catch(() => {});
    } catch (_) { /* telemetry never blocks scoring */ }
    return p;
}

/**
 * Chapter-level ability vector (θ_c) — a small-K companion rating per
 * (subject, chapter). Subject Elo answers "how good are you overall"; θ_c
 * answers "how good are you HERE", which is what mode windows, the Daily Fix
 * Queue and the sub-100 gap panel actually need. Never feeds the AIR model
 * (no double counting — subject Elo remains the sole rank input).
 */
function _updateChapterTheta(subject, chapter, sEff) {
    try {
        if (!chapter) return null;
        _ensureEloV2State();
        const key = subject + '::' + String(chapter).trim().toLowerCase();
        const avgQ = _getChapterAvgElo(subject, chapter);
        let node = AppState.chapterTheta[key];
        if (!node || !isFinite(node.e)) node = { e: 1200, n: 0 };
        const pWin = 1 / (1 + Math.pow(10, (avgQ - node.e) / 400));
        node.e = Math.max(0, Math.min(2999, node.e + Math.round(24 * (sEff - pWin))));
        node.n += 1;
        AppState.chapterTheta[key] = node;
        return node.e;
    } catch (_) { return null; }
}

/** Read accessor for pickers/UI: current chapter ability + sample size. */
window.getChapterTheta = function (subject, chapter) {
    try {
        const key = _normalizeSubjectKey(subject) + '::' + String(chapter).trim().toLowerCase();
        const node = AppState.chapterTheta && AppState.chapterTheta[key];
        return node ? { theta: Math.round(node.e), solves: node.n } : { theta: 1200, solves: 0 };
    } catch (_) { return { theta: 1200, solves: 0 }; }
};

/**
 * Autonomy honesty clawback (SR-drawer flow). The Elo delta fires at the
 * moment of truth — BEFORE the user tags their autonomy level. Reading the
 * full solution is not retrieval practice and a hint is not independence, so
 * once the honest tag lands we reclaim the credit gap. Only ever shrinks
 * POSITIVE deltas; losses stand (you still failed, whatever you read).
 */
window._applyAutonomyClawback = function (q, eloResult, autonomy) {
    try {
        if (!q || !eloResult || !autonomy || autonomy === 'independent') return false;
        if (!(eloResult.deltaSubject > 0)) return false;
        const cap = (autonomy === 'solution_read') ? 0.4 : (autonomy === 'hint_used') ? 0.75 : 1.0;
        if (cap >= 1) return false;
        const allowed = Math.round(eloResult.deltaSubject * cap);
        const clawback = eloResult.deltaSubject - allowed;
        if (clawback <= 0) return false;
        // Elo is a counter write — a non-canonical subject must leave the
        // ledger untouched instead of minting a phantom AppState.elo entry.
        const subj = normSubjKeyStrict(q.subject);
        if (!subj) return false;
        const cur = AppState.elo[subj] || 1200;
        AppState.elo[subj] = Math.max(0, Math.round(cur - clawback));
        eloResult.deltaSubject = allowed;
        eloResult.newSubjectElo = AppState.elo[subj];
        eloResult.adjustedForAutonomy = autonomy;
        return true;
    } catch (_) { return false; }
};

/** performanceQ proxy when only outcome + timing exist (SR tag comes later). */
function _proxyPerformanceQ(sCorrect, tauRaw) {
    if (sCorrect >= 0.999) return (isFinite(tauRaw) && tauRaw > 0 && tauRaw <= 0.6) ? 4.5 : 3.4;
    if (sCorrect > 0) return 2.5;
    return 1.3;
}

/**
 * Suspect-fast guard: a correct answer at <35% of target time on a 4-option
 * MCQ smells like a lucky guess. First occurrence damps the yield ×0.5 and
 * stamps the question; a CONFIRMING second solve clears the flag at full
 * credit. Knowledge repeats; luck does not.
 */
function _applySuspectFastDamp(questionObj, sPositive, tauRatio) {
    if (!questionObj || !(sPositive > 0.001)) return 1.0;
    if (!(Number(tauRatio) > 0) || tauRatio >= 0.35) return 1.0;
    if (questionObj.type !== 'mcq' || !Array.isArray(questionObj.options) || Array.isArray(questionObj.correctAnswer) || (questionObj.options.length !== 4)) return 1.0;
    if (questionObj._fastSuspectAt) {
        delete questionObj._fastSuspectAt;   // confirmed — knowledge, not luck
        return 1.0;
    }
    questionObj._fastSuspectAt = Date.now();
    return 0.5;
}

/**
 * THE CORE ELO MIGRATION ENGINE — HARDCORE ASYMMETRIC OVERHAUL
 *
 * Synchronous (execution-blocking). Computes structural modifications in-place.
 */
// ════════════════════════════════════════════════════════════════════════════
//  PRE-ELO SCHEMA HELPERS  (Delta-Based Reward Branch)
// ════════════════════════════════════════════════════════════════════════════
//
//  When a question's qElo is already trusted — either because Gemini
//  stamped it during ingestion (qEloSource = 'gem-stamped') OR because the
//  engine has accumulated enough solves for the legacy R_perf warmup to
//  have settled into a stable value (qEloSource = 'learned' and
//  solveCount ≥ CALIBRATED_SOLVE_THRESHOLD) — we replace the long warmup
//  formula with a much simpler delta-based reward. The math is the
//  canonical ELO expected-score S-curve:
//
//     P_win = 1 / (1 + 10^((Q − E) / 400))
//     rawSubjectDelta = K_user · (S − P_win) · timeMult
//     qEloDrift      = K_q    · ((1 − S) − (1 − P_win))
//
//  where S = score (1 for correct, 0 for wrong, partial allowed). The
//  formula is naturally stingy when a favourite wins (high E, low Q →
//  P_win ≈ 0.9 → small gain) and rewarding when an underdog wins (low E,
//  high Q → P_win ≈ 0.15 → big gain). Mis-fires on easy questions get an
//  extra stinginess multiplier because missing easy stuff is deadlier.
//

/** Map an integer qElo to its band's recommended targetTimeMins. */
function _eloBandTargetTime(qElo) {
    const b = getEloBand(qElo);
    if (!b) return 5; // safe fallback (matches storage.js default)
    const map = { T1_FOUNDATION: BAND_TARGET_TIME.T1, T2_CORE_MAINS: BAND_TARGET_TIME.T2,
                  T3_STD_MAINS: BAND_TARGET_TIME.T3, T4_ADV_EASY: BAND_TARGET_TIME.T4,
                  T5_PAPER_ADV: BAND_TARGET_TIME.T5, T6_ELITE: BAND_TARGET_TIME.T6,
                  T7_OLYMP: BAND_TARGET_TIME.T7 };
    return map[b] || 5;
}

/** Trim and null-guard a chapter name coming from a raw Gem emit. */
function sanitizeChapterName(name) {
    if (typeof name !== 'string') return null;
    const trimmed = name.trim().slice(0, 64);
    return trimmed.length > 0 ? trimmed : null;
}

/**
 * Walk an ingested batch and group by chapter. For each chapter, compute
 * the elite-heavy ratio and the population standard deviation of stamped
 * qElo values. Flag any chapter that:
 *   1. has ≥80% T6-T7 entries AND prior chapter running avg ≤1549 (T3 ceiling),
 *   2. has ≥20 entries with stdDev(qElo) < 15 (automation fingerprint).
 * Returns a map keyed by `subject|chapter` so processGemTextDump can stamp
 * each item in-place.
 */
function _auditGemBatchByChapter(items) {
    const out = {};
    if (!Array.isArray(items) || !items.length) return out;
    // group
    const buckets = {};
    for (const it of items) {
        // Prefer the Gem's provenance stamps (source chapters); fall back to
        // placement fields for non-gem items.
        const subj = _normalizeSubjectKey(it.gemSubject || it.subject || 'unknown');
        const ch   = ((it.gemChapter || it.chapter) || '').toString().trim();
        if (!ch) continue;
        const key = subj + '|' + ch;
        if (!buckets[key]) buckets[key] = { subject: subj, chapter: ch, qElos: [] };
        if (typeof it.qElo === 'number') buckets[key].qElos.push(it.qElo);
    }
    for (const key of Object.keys(buckets)) {
        const b = buckets[key];
        if (!b.qElos.length) continue;
        const eliteCount = b.qElos.filter(q => q >= 2100).length;
        const eliteShare = eliteCount / b.qElos.length;
        const priorAvg = _getChapterAvgElo(b.subject, b.chapter);
        let suspiciousDistribution = false;
        if (eliteShare >= 0.80 && priorAvg <= 1549 && b.qElos.length >= 3) {
            suspiciousDistribution = true;
        }
        // stdDev across the batch
        let suspiciousStdev = false;
        if (b.qElos.length >= 20) {
            const mean = b.qElos.reduce((a, c) => a + c, 0) / b.qElos.length;
            const variance = b.qElos.reduce((a, c) => a + (c - mean) * (c - mean), 0) / b.qElos.length;
            const stddev = Math.sqrt(variance);
            if (stddev < 15) suspiciousStdev = true;
        }
        out[key] = { suspiciousDistribution, suspiciousStdev, priorAvg, eliteShare };
    }
    return out;
}

/**
 * True iff the question's qElo is sufficiently trusted to use the
 * delta-based reward branch. gem-stamped trusts from solve #1; legacy
 * uncalibrated questions need CALIBRATED_SOLVE_THRESHOLD real solves.
 */
function _isQuestionEloCalibrated(q) {
    if (!q) return false;
    if (q.qEloSource === 'gem-stamped') return true;
    if (q.qEloSource === 'learned' && (q.solveCount || 0) >= CALIBRATED_SOLVE_THRESHOLD) return true;
    return false;
}

/**
 * Resolve the practice mode that applies to THIS solve. Flow/Hardcore
 * multipliers must only fire for the question the mode picker actually
 * queued into the practice modal — solves arriving from other entry points
 * (Error-Matrix SR drawer, revision flows) always settle at standard rates.
 * Without this gate, entering Hardcore and then reviewing easy matrix
 * errors would milk 1.8× wins + 2× escrow on
 * questions the hardcore picker never chose.
 */
function _activeModeForQuestion(questionObj) {
    // The live dial is the gate: if it has been eased back to Flow while a
    // Hardcore-stamped question is on screen, that question keeps the mode it
    // was SERVED under (see _pqServedMode), and the next pick relaxes.
    const mode = AppState.practiceFlowMode || 'standard';
    if (mode === 'standard') return 'standard';
    const queued = Array.isArray(AppState.practiceQuestions)
        ? AppState.practiceQuestions[AppState.currentPracticeIndex]
        : null;
    if (!queued || !questionObj) return 'standard';
    // Reference identity first (modal passes live bank objects), id fallback
    // in case a caller hands a re-fetched copy of the same question.
    if (queued === questionObj) return AppState._pqServedMode || mode;
    if (queued.id !== undefined && questionObj.id !== undefined &&
        queued.id.toString() === questionObj.id.toString()) {
        return AppState._pqServedMode || mode;
    }
    return 'standard';
}

/** Look up the matching band target time in seconds. */
function _eloTargetSeconds(q) {
    const mins = (typeof q.targetTimeMins === 'number' && q.targetTimeMins > 0) ? q.targetTimeMins : _eloBandTargetTime(_safeQElo(q));
    return mins * 60;
}

function _resetSessionRecap(ctx) {
    try { SessionRecap.reset(); } catch (_) {}
    AppState._pqPendingSelfReportByIdx = {};
    window._lastBountyRecap = null;
    const c = ctx || {};
    const subj = c.subject ? _normalizeSubjectKey(c.subject) : null;
    const globalElo = Number(AppState.elo && AppState.elo.global) || 1200;
    const subjElo = subj && AppState.elo ? (Number(AppState.elo[subj]) || 1200) : globalElo;
    AppState._recapBaseline = {
        subject: subj || 'physics',
        chapter: c.chapter || null,
        mode: c.mode || 'standard',
        subjectElo: subjElo,
        globalElo,
        air: _computeJeeAdvAir(globalElo),
    };
}

function _noteSessionSkip(q) {
    if (!q) return;
    if (AppState.bountyMode) {
        try { SessionRecap.recordSkip(q, { mode: 'hardcore' }); } catch (_) {}
        return;
    }
    try { SessionRecap.recordSkip(q, { mode: _activeModeForQuestion(q) }); } catch (_) {}
}

function _noteSessionElo() {}

function _recordSessionRecap(q, correct, secs) {
    if (!q) return;
    if (AppState.bountyMode) {
        try {
            SessionRecap.record(q, {
                correct: !!correct,
                secs: Number(secs) || 0,
                targetSecs: Number(_eloTargetSeconds(q)) || 0,
                mode: 'hardcore',
            });
        } catch (_) {}
        return;
    }
    try {
        SessionRecap.record(q, {
            correct: !!correct,
            secs: Number(secs) || 0,
            targetSecs: Number(_eloTargetSeconds(q)) || 0,
            mode: _activeModeForQuestion(q),
        });
    } catch (_) {}
}

function _buildRecapPlayOptions(tone) {
    const base = AppState._recapBaseline || null;
    const bounty = window._lastBountyRecap || null;
    window._lastBountyRecap = null;
    const curGlobal = Number(AppState.elo && AppState.elo.global) || 1200;
    const airAfter = _computeJeeAdvAir(curGlobal);
    let airDeltaText = '';
    if (base && isFinite(base.air) && isFinite(airAfter)) {
        const beforeRounded = Math.round(base.air);
        const afterRounded = Math.round(airAfter);
        if (beforeRounded !== afterRounded) {
            const diff = beforeRounded - afterRounded;
            const arrow = diff > 0 ? `↑${Math.abs(diff).toLocaleString('en-IN')}` : `↓${Math.abs(diff).toLocaleString('en-IN')}`;
            airDeltaText = `AIR ${_formatAir(airAfter)} (${arrow})`;
        } else {
            airDeltaText = `AIR ${_formatAir(airAfter)}`;
        }
    }
    const subj = (base && base.subject) || _normalizeSubjectKey(AppState.practiceFilterSubject || (AppState.currentQ && AppState.currentQ.subject) || 'physics') || 'physics';
    const rating = (AppState.elo && Number(AppState.elo[subj])) || curGlobal;
    const nextThresh = _getNextTierThreshold(rating);
    const curTier = getRankTierDetails(rating);
    const nextName = _getNextTierName(rating);
    let tierDeltaText = '';
    if (nextThresh != null) {
        const gap = Math.max(0, Math.ceil(nextThresh - rating));
        tierDeltaText = `+${gap} to ${nextName}`;
    } else {
        tierDeltaText = `👑 ${curTier.name}`;
    }
    const badgeText = bounty
        ? (bounty.won ? '⚔️ Bounty Claimed' : '⚔️ Bounty Failed')
        : '';

    const extras = {
        badgeText,
        airDeltaText,
        tierDeltaText,
        onRun3More: () => {
            const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
            const _isMockQ = (q) => (typeof Mocks !== 'undefined' && Mocks && typeof Mocks.isMockQuestion === 'function')
                ? Mocks.isMockQuestion(q)
                : !!(q && (q.isMock || q.mockId || q.source === 'mock'));
            const candidates = bank.filter(q => {
                if (!q || _isMockQ(q) || q.modeRetired) return false;
                if (base && base.subject && _normalizeSubjectKey(q.subject) !== base.subject) return false;
                if (base && base.chapter && q.chapter !== base.chapter) return false;
                return q.status !== 'error' && q.status !== 'wrong';
            });
            const pool = candidates.length ? candidates : bank.filter(q => q && !_isMockQ(q) && q.status !== 'error' && q.status !== 'wrong');
            if (!pool.length) {
                (window.__jmaxAppToast || alert)('No more queued practice questions right now!');
                return;
            }
            const unsolved = pool.filter(q => q.status !== 'solved');
            const ordered = (unsolved.length ? unsolved : pool).slice(0, 3);
            startPracticeWithQuestion(ordered, 0);
        },
    };
    const opts = { tone: tone || 'night', extras };
    if (bounty) opts.bounty = bounty;
    return opts;
}

/**
 * Canonical ELO reward for a trusted-qElo solve. Returns the integer
 * subject-ELO delta and the integer qElo drift. Math is symmetric and
 * self-balancing: a 4.0x ELO gap favourite with low qElo wins get tiny
 * gains (preventing point-farming), while low-ELO players beating hard
 * qElos get hefty rewards (encouraging stretch). Time multiplier
 * preserves the chemistry slow-penalty and the physics calculation
 * buffer from the legacy code.
 */
function _deltaBasedUserAndQuestionReward(userElo, qElo, isCorrect, subject, actualSecs, targetSecs, mode, kUserOverride) {
    const S = typeof isCorrect === 'number' ? isCorrect : (isCorrect ? 1 : 0);
    const T = ELO_GEM_STAMP_TUNING;
    // Standard ELO win probability for the user
    const P_win = 1 / (1 + Math.pow(10, (qElo - userElo) / 400));
    const P_q_win = 1 - P_win;
    // Temporal divergence with subject-specific buffers (mirror legacy)
    let tau = Math.max(T.timeMin, (typeof actualSecs === 'number' && actualSecs > 0 ? actualSecs : targetSecs) / Math.max(1, targetSecs));
    if (subject === 'physics') tau *= T.physicsTauBuffer;
    // Time multiplier: faster-than-target amplifies wins; slower amplifies losses.
    // Practice mode (Flow / Hardcore) reshapes the sweet spot — see _modeTimeMultiplier.
    // The mode arrives pre-gated from the caller (matrix/SR-drawer solves
    // pass 'standard' even while a mode is armed in the practice modal).
    const timeMult = _modeTimeMultiplier(S >= 0.5 ? 1 : 0, tau, mode || 'standard');
    // User ELO delta — full rating swing. K may be overridden per-subject by
    // the Glicko-lite effective K (uncertainty-weighted learning rate).
    const _kUser = (typeof kUserOverride === 'number' && kUserOverride > 0) ? kUserOverride : T.K_user;
    let rawSubjectDelta = _kUser * (S - P_win) * timeMult;
    // Stinginess: missing an easier-than-me question should hurt more
    // (high P_win × wrong outcome = worse than missing a hard one)
    if (S <= 0.001) rawSubjectDelta *= (P_win >= 0.7 ? T.misfireExtraMult : 1.0);
    rawSubjectDelta = Math.round(rawSubjectDelta);
    // Question qElo drift — tiny K_q. Question "wins" when user loses (1-S),
    // and matches ~the magnitude the system expects for the user's win probability.
    const qEloDrift = Math.round(T.K_q * ((1 - S) - P_q_win));
    // timeMult + the actual seconds used are returned so calculateEloMigration
    // can paint the FAST/SLOW chip without recomputing (previously these were
    // read from an out-of-scope local → TypeError on every calibrated solve).
    const effSecs = (typeof actualSecs === 'number' && actualSecs > 0) ? actualSecs : targetSecs;
    return { rawSubjectDelta, qEloDrift, P_win, timeMult, tauSeconds: Math.round(effSecs) };
}

// ════════════════════════════════════════════════════════════════════════════
//  PRACTICE MODE HELPERS  (Flow intensity 0–100 · 98+ is Hardcore)
// ════════════════════════════════════════════════════════════════════════════
//
//  Mode-aware reward math + picker. AppState.flowSlider (0–100) is the source
//  of truth; AppState.practiceFlowMode ('flow' | 'hardcore' | 'standard') is the
//  binary reward gate derived from it. The picker rebuilds
//  AppState.practiceQuestions via _pickFlowQuestionInfinite() whenever the user
//  enters a mode or finishes a solve; Flow only ever offers untouched
//  questions.

/** Canonical P_win (same formula the delta branch uses). */
function _pWinForQ(userElo, qElo) {
    return 1 / (1 + Math.pow(10, (qElo - userElo) / 400));
}

/**
 * Mode-aware time-curve multiplier. For wins: smaller τ (faster) → bigger bonus,
 * but the sweet spot depends on the mode (Hardcore rewards τ=0.45 more than
 * Flow rewards τ=0.6). For losses: slow solves amplify penalty, with Hardcore
 * punishing slow-wrong harder than Flow.
 */
function _modeTimeMultiplier(S, tau, mode) {
    const cfg = MODE_TUNING[mode] || MODE_TUNING.standard;
    if (S === 1) {
        return 1 / (1 + Math.max(0, tau - cfg.winSweetSpot));
    }
    // Failure: slow penalty below grace threshold + slow amplification above
    if (tau <= cfg.lossFastGrace) return 1 + 0.15 * Math.max(0, cfg.lossFastGrace - tau);
    return 1 + 0.4 * Math.max(0, tau - cfg.lossFastGrace);
}

/**
 * A Flow / Hardcore question must be genuinely untouched. Status alone is
 * not enough because older records can retain an `unsolved` status after an
 * attempt, while fumbled records use both `wrong` and `error`.
 */
function _isUnexecutedModeQuestion(q) {
    if (!q) return false;

    const status = q.status;
    const untouchedStatus = status == null || status === 'unsolved' || status === 'unexecuted';
    const hasAttemptHistory = Array.isArray(q.historyLogs) && q.historyLogs.length > 0;
    const hasFirstAttempt = q.firstAttemptResult === 'correct' || q.firstAttemptResult === 'incorrect';
    const hasSolveTelemetry = Number(q.solveCount) > 0
        || !!q.lastReviewedAt
        || !!q.lastSolvedAt
        || (typeof q.timeTaken === 'number' && q.timeTaken > 0);

    return untouchedStatus
        && !hasAttemptHistory
        && !hasFirstAttempt
        && !hasSolveTelemetry
        && !q.errorReason;
}

function _isIncubatingCoolingDown(q, now = Date.now()) {
    const t = q && q.incubateUntil ? Date.parse(q.incubateUntil) : NaN;
    return Number.isFinite(t) && t > now;
}

function _isIncubateReady(q, now = Date.now()) {
    const t = q && q.incubateUntil ? Date.parse(q.incubateUntil) : NaN;
    return Number.isFinite(t) && t <= now;
}

function _canFreshIncubate(q, activeSecs) {
    return Boolean(
        q &&
        activeSecs >= Heartbeat.INCUBATE_MIN_ACTIVE_SECS &&
        _isUnexecutedModeQuestion(q) &&
        !q._hbEverSolved &&
        !q._hbVaultLocked30 &&
        !(Number(q._hbIncubateAdvanceRatio) > 0) &&
        !q.incubatedAt
    );
}

// ════════════════════════════════════════════════════════════════════════════
//  FLOW INTENSITY ENGINE
// ════════════════════════════════════════════════════════════════════════════
//
//  Selection scores untouched questions by Gaussian affinity for the dial's
//  target qElo. sigma auto-widens until it can see a candidate. Solved /
//  attempted / retired questions are never served — when the untouched pool
//  is drained the mode exits to standard.

const _FLOW_SIGMA_BASE = 55;
const _FLOW_SIGMA_RANGE = 145;
const _FLOW_SIGMA_MAX = 720;
const _FLOW_SRS_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function _flowScopePool(subject, chapter) {
    const sel = AppState.currentChapterSelection;
    const now = Date.now();
    return (AppState.questionBank || []).filter(q =>
        q && q.subject === subject &&
        (Array.isArray(sel) && sel.length
            ? sel.some(ch => _chaptersMatch(q.chapter, ch))
            : _chaptersMatch(q.chapter, chapter)) &&
        _isUnexecutedModeQuestion(q) &&
        !_isIncubatingCoolingDown(q, now) &&
        typeof q.qElo === 'number' && isFinite(q.qElo) &&
        !q.isAnomaly &&
        !q.modeRetired
    );
}

function _flowChapterAvgQElo(pool) {
    if (!Array.isArray(pool) || !pool.length) return null;
    let sum = 0;
    for (const q of pool) sum += q.qElo;
    return sum / pool.length;
}

/** Recency weight: a 6h cooldown, soft instead of a hard exclusion. */
function _flowCooldownWeight(q, now) {
    const stamp = Date.parse(q.lastSolvedAt || q.lastReviewedAt || '');
    if (!isFinite(stamp) || stamp <= 0) return 1;
    const age = Math.max(0, now - stamp);
    if (age >= _FLOW_SRS_COOLDOWN_MS) return 1;
    return 0.18 + 0.82 * (age / _FLOW_SRS_COOLDOWN_MS);
}

/**
 * Pick one untouched question for the dial, or null when the untouched pool
 * is drained (caller exits the mode).
 *
 * @param {string} subject
 * @param {string} chapter
 * @param {number} value 0–100 dial
 * @param {Set} [seenSet] questions already served this run; a refill never
 *   re-serves one, and the mode exits once every candidate has been seen.
 */
function _pickFlowQuestionInfinite(subject, chapter, value, seenSet) {
    subject = _normalizeSubjectKey(subject);
    const all = _flowScopePool(subject, chapter);
    if (!all.length) return null;

    const v = clampFlowValue(value);
    const userElo = (AppState.elo && AppState.elo[subject]) || 1200;
    const chapterAvg = _flowChapterAvgQElo(all);
    let target = _flowCenterElo(userElo, v, chapterAvg);
    // Keep the target inside the app's rating band even when the anchor or a
    // corrupt chapter average would push it outside.
    target = Math.max(800, Math.min(2550, target));

    let pool = all;

    // Seen questions are never re-served. When every untouched candidate has
    // been seen, return null so the caller exits the mode.
    if (seenSet && seenSet.size) {
        pool = pool.filter(q => !seenSet.has(q));
        if (!pool.length) return null;
    }

    // Auto-widen sigma until at least one candidate is inside it. This is what
    // makes an empty "hard" neighbourhood (or a chapter whose ceiling sits far
    // below the anchor) resolve to the closest available question.
    let sigma = _FLOW_SIGMA_BASE + (v / 100) * _FLOW_SIGMA_RANGE;
    while (sigma < _FLOW_SIGMA_MAX && !pool.some(q => Math.abs(q.qElo - target) <= sigma)) {
        sigma *= 1.6;
    }
    sigma = Math.min(_FLOW_SIGMA_MAX, sigma);

    const now = Date.now();
    const scoreOf = (q) => {
        const z = (q.qElo - target) / sigma;
        let s = Math.exp(-0.5 * z * z);
        s *= 1 / (1 + Math.max(0, Number(q.solveCount) || 0) * 0.35);
        s *= 1 / (1 + Math.max(0, Number(q.skips) || 0) * 0.55);
        s *= _flowCooldownWeight(q, now);
        if (_isIncubateReady(q, now)) s *= 1.35;
        return s;
    };
    const lastTs = (q) => {
        const t = Date.parse(q.lastSolvedAt || q.lastReviewedAt || '');
        return isFinite(t) ? t : 0;
    };

    let best = pool[0];
    let bestScore = scoreOf(best);
    for (let i = 1; i < pool.length; i++) {
        const q = pool[i];
        const s = scoreOf(q);
        if (s > bestScore + 1e-12) {
            best = q;
            bestScore = s;
            continue;
        }
        if (Math.abs(s - bestScore) <= 1e-12) {
            // Deterministic tie-breakers: least-solved, least-skipped, stalest,
            // then closest to the target, then id (stable across reloads).
            const a = best;
            const ga = Math.abs(a.qElo - target);
            const gb = Math.abs(q.qElo - target);
            if (
                (Number(q.solveCount) || 0) < (Number(a.solveCount) || 0) ||
                ((Number(q.solveCount) || 0) === (Number(a.solveCount) || 0) && (Number(q.skips) || 0) < (Number(a.skips) || 0)) ||
                ((Number(q.solveCount) || 0) === (Number(a.solveCount) || 0) && (Number(q.skips) || 0) === (Number(a.skips) || 0) && lastTs(q) < lastTs(a)) ||
                ((Number(q.solveCount) || 0) === (Number(a.solveCount) || 0) && (Number(q.skips) || 0) === (Number(a.skips) || 0) && lastTs(q) === lastTs(a) && gb < ga) ||
                ((Number(q.solveCount) || 0) === (Number(a.solveCount) || 0) && (Number(q.skips) || 0) === (Number(a.skips) || 0) && lastTs(q) === lastTs(a) && gb === ga && String(q.id) < String(a.id))
            ) {
                best = q;
                bestScore = s;
            }
        }
    }
    return best;
}

/** Stamp the mode the current question was SERVED under (reward gate). */
function _stampServedMode(mode) {
    AppState._pqServedMode = (mode === 'hardcore') ? 'hardcore' : (mode === 'flow' ? 'flow' : 'standard');
}

/** Read-only snapshot for pomodoro / tests / debug. */
function _flowSliderState() {
    const value = clampFlowValue(AppState.flowSlider);
    return {
        value,
        visible: AppState.flowSliderVisible === true,
        mode: _flowModeForValue(value),
        zone: _flowZoneForValue(value),
        label: _flowLabelForValue(value),
        hardcore: value >= HARDCORE_THRESHOLD,
    };
}

/**
 * Apply a dial value. This is the single writer: it persists, repaints every
 * mounted rail, updates the reward gate for the NEXT question, and resets the
 * adaptive target. It never touches the current question.
 */
let _flowSliderSaveTimer = null;
function _applyFlowSlider(value, opts) {
    const options = opts || {};
    const before = clampFlowValue(AppState.flowSlider);
    const next = clampFlowValue(value);
    AppState.flowSlider = next;

    const mode = _flowModeForValue(next);
    if (AppState._flowSessionActive) {
        AppState.practiceFlowMode = mode;
        _modeAdaptive.targetPwin = _flowPWinForValue(next);
        try { syncLockinMode(mode); } catch (_) {}
    }
    window.__flowSliderMode = mode;

    // Repaint hosts + readouts. Both the entry rail and the live dock may be
    // mounted at different times; setValue is silent so this cannot loop.
    try {
        const readout = _flowLabelForValue(next);
        const entryReadout = document.getElementById('lockin-intensity-readout');
        if (entryReadout) entryReadout.textContent = readout;
        const liveReadout = document.getElementById('flow-slider-live-readout');
        if (liveReadout) liveReadout.textContent = readout;
        const entryWrap = document.getElementById('lockin-intensity');
        if (entryWrap) entryWrap.classList.toggle('is-hardcore', mode === 'hardcore');
        const liveWrap = document.getElementById('flow-slider-dock');
        if (liveWrap) liveWrap.classList.toggle('is-hardcore', mode === 'hardcore');
        const entryApi = _lockinSliderApi || (typeof window !== 'undefined' ? window.__lockinSliderApi : null);
        if (entryApi && typeof entryApi.setValue === 'function' && options.syncEntry !== false && next !== before) {
            entryApi.setValue(next);
        }
        if (_liveSliderApi && options.syncLive !== false && next !== before) {
            _liveSliderApi.setValue(next);
        }
    } catch (_) {}

    // Debounced persistence: slider input can fire dozens of times a second.
    if (_flowSliderSaveTimer) clearTimeout(_flowSliderSaveTimer);
    _flowSliderSaveTimer = setTimeout(() => {
        _flowSliderSaveTimer = null;
        try { saveAllAsync().catch(console.error); } catch (_) {}
    }, 350);

    return next;
}

window.__setFlowSlider = (value, opts) => _applyFlowSlider(value, opts);
window.__getFlowSliderState = _flowSliderState;


/**
 * Pick a chapter-local question whose P_win falls inside the mode's window,
 * with side preferences for low solveCount and tag diversity.
 * Returns the question or null if the chapter simply has no unexecuted
 * candidates even after widening the window.
 *
 * @param {Set} [seenSet]  Optional set of question objects already served this
 *   run — those are never re-picked, so Next can never repeat a question.
 */
function _pickQuestionForMode(subject, chapter, mode, seenSet) {
    if (!PRACTICE_MODES.includes(mode) || mode === 'standard') return null;
    const cfg = MODE_TUNING[mode];
    // Defensive: normalize the subject key so a display-name caller
    // ('Mathematics') can't silently miss every bank entry ('maths') and make
    // the mode buttons look dead. Both current assignment sites already pass
    // normalized keys, so this is a no-op for valid input.
    subject = _normalizeSubjectKey(subject);
    const now = Date.now();
    let bank = AppState.questionBank.filter(q =>
        q.subject === subject && (Array.isArray(AppState.currentChapterSelection) && AppState.currentChapterSelection.length
            ? AppState.currentChapterSelection.some(ch => _chaptersMatch(q.chapter, ch))
            : _chaptersMatch(q.chapter, chapter)) &&
        _isUnexecutedModeQuestion(q) &&
        !_isIncubatingCoolingDown(q, now) &&
        (!seenSet || !seenSet.has(q)) &&
        typeof q.qElo === 'number' && isFinite(q.qElo) &&
        !q.isAnomaly &&
        !q.modeRetired
    );
    const _incReadyRank = (a, b) => (_isIncubateReady(b, now) ? 1 : 0) - (_isIncubateReady(a, now) ? 1 : 0);
    // ── Hardcore floor enforcement ────────────────────────────────────────
    // The closest-elo bridge (scanBestEffort) used to ignore minQeloFloor, so
    // a low-rated user clicking Hardcore whose chapter band never reached the
    // strict/fallback P_win windows would be handed the SAME easy question
    // Flow serves (both fell through to best-effort bridging). Filter the pool
    // up front so EVERY scan — strict, fallback, and best-effort — respects
    // the hardcore floor, and Hardcore exits gracefully when the chapter has
    // no ≥minQeloFloor questions instead of silently downgrading to easy ones.
    if (mode === 'hardcore' && cfg.minQeloFloor) {
        const hcBank = bank.filter(q => q.qElo >= cfg.minQeloFloor);
        if (hcBank.length > 0) {
            bank = hcBank;
        } else if (bank.length > 0) {
            const _skipRankFallback = (q) => Math.min(9999, Number(q.skips) || 0);
            const highestFirst = bank.slice().sort((a, b) => {
                const ra = _skipRankFallback(a) - _skipRankFallback(b);
                if (ra !== 0) return ra;
                const ir = _incReadyRank(a, b);
                if (ir !== 0) return ir;
                if (b.qElo !== a.qElo) return b.qElo - a.qElo;
                const sa = (a.solveCount || 0) - (b.solveCount || 0);
                if (sa !== 0) return sa;
                const ta = a.lastSolvedAt ? new Date(a.lastSolvedAt).getTime() : 0;
                const tb = b.lastSolvedAt ? new Date(b.lastSolvedAt).getTime() : 0;
                return ta - tb;
            });
            return highestFirst[0];
        }
    }
    if (!bank.length) return null;
    const userElo = (AppState.elo && AppState.elo[subject]) || 1200;
    const hasMin = (q) => cfg.minQeloFloor ? q.qElo >= cfg.minQeloFloor : true;
    // Skip deprioritization rank — fewer skips first (retired already excluded).
    const _skipRank = (q) => Math.min(9999, Number(q.skips) || 0);

    // Two-pass scan: strict window → fallback window.
    function scan(lo, hi, requireFloor) {
        const candidates = bank.filter(q => {
            const P = _pWinForQ(userElo, q.qElo);
            return P >= lo && P <= hi && (!requireFloor || hasMin(q));
        });
        if (!candidates.length) return null;
        // Sort by fewest skips, ready incubations, smallest solveCount, then most-stale.
        candidates.sort((a, b) => {
            const ra = _skipRank(a) - _skipRank(b);
            if (ra !== 0) return ra;
            const ir = _incReadyRank(a, b);
            if (ir !== 0) return ir;
            const sa = (a.solveCount || 0) - (b.solveCount || 0);
            if (sa !== 0) return sa;
            const ta = a.lastSolvedAt ? new Date(a.lastSolvedAt).getTime() : 0;
            const tb = b.lastSolvedAt ? new Date(b.lastSolvedAt).getTime() : 0;
            return ta - tb;
        });
        return candidates[0];
    }

    // Live adaptive target P_win (drifts with performance/skips), falling back
    // to the mode's sweet-spot midpoint on a fresh run.
    const targetP   = Math.max(0.01, Math.min(0.99,
        (_modeAdaptive.targetPwin == null) ? (cfg.PwinMin + cfg.PwinMax) / 2 : _modeAdaptive.targetPwin));
    const idealQElo = Math.round(userElo - 400 * Math.log10(targetP / (1 - targetP)));
    function scanBestEffort() {
        if (!bank.length) return null;
        const sorted = bank.slice().sort((a, b) => {
            const ra = _skipRank(a) - _skipRank(b);
            if (ra !== 0) return ra;
            const ir = _incReadyRank(a, b);
            if (ir !== 0) return ir;
            const ga = Math.abs(a.qElo - idealQElo);
            const gb = Math.abs(b.qElo - idealQElo);
            if (ga !== gb) return ga - gb;        // smallest gap to ideal wins
            const sa = (a.solveCount || 0) - (b.solveCount || 0);
            if (sa !== 0) return sa;
            const ta = a.lastSolvedAt ? new Date(a.lastSolvedAt).getTime() : 0;
            const tb = b.lastSolvedAt ? new Date(b.lastSolvedAt).getTime() : 0;
            return ta - tb;
        });
        return sorted[0];
    }
    const bestEffort = scanBestEffort();
    if (bestEffort && (mode === 'hardcore' || mode === 'flow')) {
        const strictSc  = scan(Math.max(0.01, targetP - 0.10), Math.min(0.99, targetP + 0.10), mode === 'hardcore');
        const fallbackSc = scan(cfg.PwinFallbackMin, cfg.PwinFallbackMax, mode === 'hardcore');
        if (!strictSc && !fallbackSc) {
            const qEloMin   = Math.min.apply(null, bank.map(x => x.qElo));
            const qEloMax   = Math.max.apply(null, bank.map(x => x.qElo));
            const chosenGap = Math.abs(bestEffort.qElo - idealQElo);
            console.warn(
                '[practice mode] No ' + mode + '-eligible chapter questions match the ' +
                'target P_win ' + targetP.toFixed(3) + ' window ' +
                '(userElo=' + userElo + ', chapter qElo range ' + qEloMin + '–' + qEloMax + '). ' +
                'Closest-elo bridge: picked qElo ' + bestEffort.qElo + ' (gap ' + chosenGap +
                ' pts from ideal ' + idealQElo + ') so the user gets a question instead ' +
                'of a silent dead-end. Solve more chapter questions to widen the band.'
            );
        }
    }
    // ── Flow Lifeline: shift P_win windows toward easier problems when
    // CNS_LOAD crosses the fire threshold. Rebalances challenge-skill into
    // the flow channel. The lifeline dismisses after ONE solve. ──
    // Base strict window is symmetric around the live adaptive target (±0.10);
    // fallback stays the mode's configured wide window.
    let _pwMin = Math.max(0.01, targetP - 0.10);
    let _pwMax = Math.min(0.99, targetP + 0.10);
    let _fbMin = cfg.PwinFallbackMin;
    let _fbMax = cfg.PwinFallbackMax;
    try {
        if (typeof Lifeline !== 'undefined') {
            const _lifeline = Lifeline.evaluateLifeline(subject, chapter, mode, userElo, bank);
            if (_lifeline.active) {
                _pwMin = _lifeline.pwinMin;
                _pwMax = _lifeline.pwinMax;
                // Fallback windows widen proportionally
                const _shift = _lifeline.pwinMin - cfg.PwinMin;
                _fbMin = Math.min(1, (cfg.PwinFallbackMin || cfg.PwinMin) + _shift);
                _fbMax = Math.min(1, (cfg.PwinFallbackMax || cfg.PwinMax) + _shift);
                // Activate lifeline state so ribbon UI and cat-banner can detect it
                Lifeline.activateLifeline();
                // Tag the pick as lifeline-assisted
                window.__lastQuestionPickedWithLifeline = true;
            } else {
                window.__lastQuestionPickedWithLifeline = false;
            }
        }
    } catch (_) {}

    return scan(_pwMin, _pwMax, mode === 'hardcore')
        || scan(_fbMin, _fbMax, mode === 'hardcore')
        || bestEffort;
}

// ── Mode state (Flow State / Hardcore) ─────────────────────────────────────
// The mode serves ONE question at a time (single-item pool at index 0). There
// is no Prev/Next — advancement is owned by the Continue button (_modeAdvance)
// and the Skip action. We only track the set of questions already served this
// run so the picker never re-serves them. Skipped questions are marked seen
// the same way but left pristine (no-regret) apart from a deprioritizing skip
// stamp.
let _modeSeenIds = new Set();
// Slider component handles: at most one entry rail and one live dock exist.
let _lockinSliderApi = null;
let _liveSliderApi = null;
// Transient session flag: only an open Flow/Hardcore run may rewrite
// practiceFlowMode from the dial. Standard sessions stay standard.
AppState._flowSessionActive = !!AppState._flowSessionActive;
if (typeof AppState._pqServedMode !== 'string') AppState._pqServedMode = 'standard';

// Session-scoped adaptive difficulty throttle: the live target win-probability
// the picker aims at. Reset on mode entry; drifts with performance + skips.
// `hist` feeds the 85%-rule drift (Wilson et al. 2019, Nature Communications:
// gradient-based learners peak near 85% training accuracy).
const _modeAdaptive = { targetPwin: null, hist: [] };

function _clearModeHistory() {
    _modeSeenIds = new Set();
}

function _modeSeenSet() {
    return _modeSeenIds;
}

function _modeCenter(mode) {
    if (mode === 'flow' || mode === 'hardcore') {
        return _flowPWinForValue(AppState.flowSlider);
    }
    const cfg = MODE_TUNING[mode] || MODE_TUNING.standard;
    return (cfg.PwinMin + cfg.PwinMax) / 2;
}

/**
 * Adaptive difficulty throttle — nudges the session target P_win based on the
 * just-solved outcome, EMA-smoothed so it never swings wildly. Raising the
 * target means "serve easier next", lowering means "serve harder next".
 *
 * Flow mode re-bases on the live dial: the dial, not a mode window, owns the
 * centre. The adaptive output is still honoured as the Gaussian picker target
 * but is deliberately not used to re-centre the dial.
 */
function _modeNextTargetPwin(mode, outcome) {
    const cfg = MODE_TUNING[mode] || MODE_TUNING.standard;
    const center = _modeCenter(mode);
    const lo = Math.max(0.05, (cfg.PwinMin || 0.5) - 0.10);
    const hi = Math.min(0.95, (cfg.PwinMax || 0.5) + 0.15);
    const cur = (_modeAdaptive.targetPwin == null) ? center : _modeAdaptive.targetPwin;
    let delta = 0;
    if (outcome && outcome.correct) {
        const sweet = (typeof cfg.winSweetSpot === 'number') ? cfg.winSweetSpot : 0.5;
        const tau = Number(outcome.tau);
        const hasTiming = isFinite(tau) && tau > 0;
        const fast = hasTiming ? _clamp01(1 - (tau - sweet)) : 0; // untimed → neutral
        delta = 0.06 * fast;                       // fast & correct → harder next
    } else {
        const d = _clamp01(((Number(outcome && outcome.qElo) || 1200) - (Number(outcome && outcome.userElo) || 1200) + 400) / 800);
        delta = -0.10 * (1.5 - d);                 // miss an easy q → ease up a lot
    }

    // ── 85%-rule session drift ──
    // Track rolling accuracy (last 12 outcomes); if the session is cruising
    // above ~85% success, lean harder; struggling below it, ease off. The
    // bias is gentle and clamped so single swings never whipsaw the picker.
    try {
        _modeAdaptive.hist.push(outcome && outcome.correct ? 1 : 0);
        if (_modeAdaptive.hist.length > 24) _modeAdaptive.hist = _modeAdaptive.hist.slice(-24);
        if (_modeAdaptive.hist.length >= 4) {
            const h = _modeAdaptive.hist.slice(-12);
            const acc = h.reduce((a, c) => a + c, 0) / h.length;
            delta += Math.max(-0.06, Math.min(0.10, (0.85 - acc) * 0.30));
        }
    } catch (_) { /* telemetry never steers blind */ }

    const target = Math.max(lo, Math.min(hi, center + delta));
    _modeAdaptive.targetPwin = cur * 0.5 + target * 0.5;
    return _modeAdaptive.targetPwin;
}

/** Skip reason → immediate (non-EMA) target-P_win nudge for the next pick. */
function _modeAdjustTargetForSkip(reason) {
    const mode = AppState.practiceFlowMode;
    const cfg = MODE_TUNING[mode];
    if (!cfg) return;
    if (reason === 'already know' || reason === 'not now') return; // no window change
    const cur = (_modeAdaptive.targetPwin == null) ? _modeCenter(mode) : _modeAdaptive.targetPwin;
    const delta = (reason === 'too hard') ? 0.08 : (reason === 'too easy') ? -0.08 : 0;
    const lo = Math.max(0.05, (cfg.PwinMin || 0.5) - 0.10);
    const hi = Math.min(0.95, (cfg.PwinMax || 0.5) + 0.15);
    _modeAdaptive.targetPwin = Math.max(lo, Math.min(hi, cur + delta));
}

// ── No-regret Skip + Undo + reason popover ─────────────────────────────────
let _skipUndoTimer = null;
let _skipPopoverDismissBound = false;

function _dismissSkipUndoToast() {
    if (_skipUndoTimer) { clearTimeout(_skipUndoTimer); _skipUndoTimer = null; }
    const t = document.getElementById('skip-undo-toast');
    if (t && t.parentNode) t.parentNode.removeChild(t);
}

// Generic non-blocking app toast [AUDIT P2: alert→toast migration]. Exposed on
// window so feature modules can adopt it instead of adding more bespoke
// implementations or reaching for blocking native dialogs.
function _appToast(msg) {
    try {
        document.querySelectorAll('.jmax-app-toast').forEach(t => t.remove());
        const t = document.createElement('div');
        t.className = 'jmax-app-toast';
        t.setAttribute('role', 'status');
        t.textContent = msg;
        t.style.cssText = 'position:fixed;z-index:100001;bottom:calc(22px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);max-width:86vw;padding:10px 16px;background:rgba(15,17,26,.96);border:1px solid rgba(61,220,255,.35);border-radius:999px;color:#dfe7f5;font-size:12.5px;box-shadow:0 8px 30px rgba(0,0,0,.45);pointer-events:none;';
        document.body.appendChild(t);
        setTimeout(() => { try { t.remove(); } catch (_) {} }, 3400);
    } catch (_) {}
}
window.__jmaxAppToast = _appToast;

function _showSkipUndoToast(onUndo) {
    try {
        _dismissSkipUndoToast();
        const toast = document.createElement('div');
        toast.id = 'skip-undo-toast';
        toast.className = 'skip-undo-toast';
        toast.innerHTML = '<span>Question skipped — nothing was lost.</span><button id="skip-undo-btn" type="button">Undo</button>';
        document.body.appendChild(toast);
        const undoBtn = document.getElementById('skip-undo-btn');
        if (undoBtn) undoBtn.onclick = () => { if (onUndo) onUndo(); _dismissSkipUndoToast(); };
        _skipUndoTimer = setTimeout(_dismissSkipUndoToast, 5000);
    } catch (_) { /* toast is cosmetic */ }
}

function _injectSkipStyles() {
    if (document.getElementById('mode-skip-style')) return;
    const style = document.createElement('style');
    style.id = 'mode-skip-style';
    style.textContent = `
.skip-popover {
  position:fixed; z-index:100000; min-width:180px;
  background:rgba(15,17,26,.97); border:1px solid rgba(61,220,255,.25);
  border-radius:12px; padding:10px; box-shadow:0 10px 40px rgba(0,0,0,.5);
  font-family:'Orbitron',sans-serif;
}
.skip-popover .skip-popover-title { font-size:10px; letter-spacing:.5px; color:#8aa0c8; margin-bottom:8px; text-transform:uppercase; }
.skip-popover button {
  display:block; width:100%; text-align:left; margin:4px 0; padding:8px 10px;
  background:rgba(255,255,255,.05); color:#e8eefb; border:1px solid rgba(255,255,255,.08);
  border-radius:8px; cursor:pointer; font-size:12.5px; transition:background .15s ease, border-color .15s ease;
}
.skip-popover button:hover { background:rgba(61,220,255,.14); border-color:rgba(61,220,255,.4); }
.skip-undo-toast {
  position:fixed; z-index:100001; bottom:calc(22px + env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%);
  display:flex; align-items:center; gap:12px; padding:10px 14px;
  background:rgba(15,17,26,.96); border:1px solid rgba(61,220,255,.3);
  border-radius:999px; box-shadow:0 8px 30px rgba(0,0,0,.45);
  color:#dfe7f5; font-size:12.5px; animation:eloChipIn .3s ease;
}
.skip-undo-toast button {
  background:rgba(61,220,255,.16); color:#8be9ff; border:1px solid rgba(61,220,255,.4);
  border-radius:999px; padding:4px 12px; cursor:pointer; font-weight:700; font-size:12px;
}
.skip-undo-toast button:hover { background:rgba(61,220,255,.28); }
`;
    document.head.appendChild(style);
}

function _dismissSkipPopover() {
    const p = document.getElementById('skip-popover');
    if (p && p.parentNode) p.parentNode.removeChild(p);
    if (_skipPopoverDismissBound) {
        document.removeEventListener('click', _onDocClickDismissSkip);
        _skipPopoverDismissBound = false;
    }
}

function _onDocClickDismissSkip(e) {
    try {
        const p = document.getElementById('skip-popover');
        if (p && !p.contains(e.target)) _dismissSkipPopover();
    } catch (_) { /* ignore */ }
}

function openSkipPopover() {
    if (!AppState.practiceFlowMode || AppState.practiceFlowMode === 'standard') return;
    _injectSkipStyles();
    _dismissSkipPopover();
    if (AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) {
        _modeAdvance();
        return;
    }
    _dismissSkipPopover();
    const btn = document.getElementById('practice-skip-btn');
    const curQ = AppState.practiceQuestions && AppState.practiceQuestions[AppState.currentPracticeIndex];
    const activeSecs = AppState.practiceActiveSeconds || 0;
    let tooHardLabel = '📈 Too hard';
    if (_canFreshIncubate(curQ, activeSecs)) {
        const subj = normSubjKeyStrict(curQ.subject || AppState.currentSubject);
        const hbSt = Heartbeat.getState && Heartbeat.getState();
        const used = (hbSt && hbSt.daily && hbSt.daily.incubatedCount && subj) ? (hbSt.daily.incubatedCount[subj] || 0) : 0;
        const adv = (Heartbeat.getQuestionUnitWeight(curQ) * Heartbeat.INCUBATE_ADVANCE_RATIO).toFixed(2);
        tooHardLabel = used < Heartbeat.INCUBATE_DAILY_CAP
            ? `📈 Too hard · Incubate (+${adv}u)`
            : '📈 Too hard · Incubate tomorrow';
    }
    const pop = document.createElement('div');
    pop.id = 'skip-popover';
    pop.className = 'skip-popover';
    pop.innerHTML =
        '<div class="skip-popover-title">Skip — why?</div>' +
        `<button data-reason="too hard" type="button">${tooHardLabel}</button>` +
        '<button data-reason="too easy" type="button">📉 Too easy</button>' +
        '<button data-reason="already know" type="button">✅ Already know it</button>' +
        '<button data-reason="not now" type="button">⏳ Not now</button>';
    document.body.appendChild(pop);
    pop.querySelectorAll('button[data-reason]').forEach(b => {
        b.onclick = () => { const reason = b.getAttribute('data-reason'); _dismissSkipPopover(); skipQuestion(reason); };
    });
    // Anchor above the Skip button (clamped into the viewport).
    const vw = (typeof window.innerWidth === 'number' && window.innerWidth) || 800;
    const r = btn ? btn.getBoundingClientRect() : null;
    const ph = pop.offsetHeight || 160;
    const left = r ? Math.max(8, Math.min(vw - 200, r.left)) : 16;
    const top = r ? (r.top - ph - 10 >= 8 ? r.top - ph - 10 : r.bottom + 10) : 16;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    // Dismiss on any outside click (deferred so this click doesn't close it).
    setTimeout(() => {
        if (!_skipPopoverDismissBound) {
            document.addEventListener('click', _onDocClickDismissSkip);
            _skipPopoverDismissBound = true;
        }
    }, 0);
}
window.openSkipPopover = openSkipPopover;

/**
 * No-regret skip: stamps a deprioritizing marker but leaves the question
 * untouched (no Elo/qElo/solveCount/status/time mutation). Optionally nudges
 * the next pick via the reason, then advances to a fresh question.
 */
function skipQuestion(reason) {
    // A Lock-In block whose clock already ran out defers its transition until
    // the user actually leaves the current question — consume it here instead
    // of advancing to a fresh question.
    if (consumePendingLockinExpiry()) return;
    if (isLockinSuddenDeath()) {
        const idx = AppState.currentPracticeIndex;
        const alreadySubmitted = !!(AppState.practiceSubmittedFlags && AppState.practiceSubmittedFlags[idx]);
        completeLockinSuddenDeath({ conceded: !alreadySubmitted });
        return;
    }
    const mode = AppState.practiceFlowMode;
    if (!mode || mode === 'standard') return;
    const q = AppState.practiceQuestions[AppState.currentPracticeIndex];
    if (!q) return;
    if (AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) return; // already answered
    _markAbandonedRevealPeek(q, AppState.currentPracticeIndex);
    if (_pqIsActiveRematch(q, AppState.currentPracticeIndex)) {
        _pqClearFailBeat();
        _pqActiveRematch = null;
        _pqSessionStep++;
        const rebuildRm = _rebuildPracticeQuestionsForMode(_modeSeenIds, { fromSkip: true });
        if (AppState.practiceQuestions.length > 0) {
            _serveModeEntry({ q: AppState.practiceQuestions[0], submitted: false });
            _hideModeContinueButton();
        } else if (rebuildRm === 'refill' || rebuildRm === 'victory' || rebuildRm === 'expired' || isLockinAwaitingRefill()) {
            if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
            if (document.getElementById('practice-question-list-view')?.classList.contains('active')) {
                showQuestionList();
            }
        } else {
            if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
            closePracticeModal();
            showQuestionList();
        }
        return;
    }
    const activeSecs = AppState.practiceActiveSeconds || 0;
    const wasPreviouslyIncubated = Number(q._hbIncubateAdvanceRatio) > 0 || Boolean(q.incubatedAt);
    const isFreshIncubateSkip = reason === 'too hard' && _canFreshIncubate(q, activeSecs);

    if (isFreshIncubateSkip) {
        q.lastSkippedAt = new Date().toISOString();
        q.skipReasons = q.skipReasons || [];
        q.skipReasons.push('too hard');
        if (q.skipReasons.length > 3) q.skipReasons = q.skipReasons.slice(-3);

        let incRes = null;
        try { incRes = Heartbeat.recordProblemUnit(q, 'incubate', { activeSecs }); } catch (_) {}
        if (!q.incubatedAt) q.incubatedAt = new Date().toISOString();
        if (!q.incubateUntil) q.incubateUntil = new Date(Date.now() + Heartbeat.INCUBATE_COOLDOWN_MS).toISOString();

        _modeAdjustTargetForSkip(reason);
        _modeSeenIds.add(q);
        _noteSessionSkip(q);
        try {
            const duel = _getActiveDuel();
            if (duel) {
                resolveDuelQuestion(duel, q, {
                    isSkip: true,
                    userSecs: AppState.practiceSeconds,
                    ctx: _duelCtxForQuestion(q),
                });
                _syncPracticeDuelPill();
            }
        } catch (_) {}
        saveAllAsync().catch(console.error);

        if (incRes && incRes.credited) {
            const remPct = Math.round((1 - Heartbeat.INCUBATE_ADVANCE_RATIO) * 100);
            _appToast(`🧪 Incubating for tomorrow (+${incRes.weight.toFixed(2)}u advance · remaining ${remPct}% unlocks on solve)`);
        } else if (incRes && incRes.reason === 'daily-cap') {
            _appToast('🧪 Incubating for tomorrow (daily struggle-advance cap reached — full credit on solve).');
        } else {
            _appToast('🧪 Incubating for tomorrow — fresh eyes next session.');
        }
    } else {
        const before = {
            skips: q.skips || 0,
            lastSkippedAt: q.lastSkippedAt,
            skipReasons: (q.skipReasons || []).slice(),
            modeRetired: q.modeRetired || false,
            incubateUntil: q.incubateUntil || null,
        };
        q.skips = (q.skips || 0) + 1;
        q.lastSkippedAt = new Date().toISOString();
        q.skipReasons = q.skipReasons || [];
        q.skipReasons.push(reason || 'not now');
        if (q.skipReasons.length > 3) q.skipReasons = q.skipReasons.slice(-3);
        if (reason === 'already know' || q.skips >= 3) q.modeRetired = true;
        const isSecondStall = wasPreviouslyIncubated && reason === 'too hard';
        if (isSecondStall) q.incubateUntil = null;

        _modeAdjustTargetForSkip(reason);
        _modeSeenIds.add(q);
        _noteSessionSkip(q);
        try {
            const duel = _getActiveDuel();
            if (duel) {
                resolveDuelQuestion(duel, q, {
                    isSkip: true,
                    userSecs: AppState.practiceSeconds,
                    ctx: _duelCtxForQuestion(q),
                });
                _syncPracticeDuelPill();
            }
        } catch (_) {}
        saveAllAsync().catch(console.error);

        _showSkipUndoToast(() => {
            q.skips = before.skips;
            q.lastSkippedAt = before.lastSkippedAt;
            q.skipReasons = before.skipReasons;
            q.modeRetired = before.modeRetired;
            q.incubateUntil = before.incubateUntil;
            saveAllAsync().catch(console.error);
        });
        if (isSecondStall) {
            _appToast('Second stall on this problem — consider checking the solution & dissecting it to the Vault.');
        }
    }

    const rebuildRes = _rebuildPracticeQuestionsForMode(_modeSeenIds, { fromSkip: true });
    if (AppState.practiceQuestions.length > 0) {
        _serveModeEntry({ q: AppState.practiceQuestions[0], submitted: false });
        _hideModeContinueButton();
    } else if (rebuildRes === 'refill' || rebuildRes === 'victory' || rebuildRes === 'expired' || isLockinAwaitingRefill()) {
        if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
        if (document.getElementById('practice-question-list-view')?.classList.contains('active')) {
            showQuestionList();
        }
    } else {
        // Only an empty/unrated chapter lands here — _rebuildPracticeQuestionsForMode
        // already exited the mode. Tear down the modal like _modeAdvance does.
        if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
        closePracticeModal();
        showQuestionList();
    }
}
window.skipQuestion = skipQuestion;

/** Advance to the next adaptive question (Continue button). */
function _modeAdvance() {
    // Silent-expiry handoff: if the background Lock-In block already expired,
    // leave the stage for the earned break instead of serving a new question.
    if (consumePendingLockinExpiry()) return;
    if (isLockinSuddenDeath()) {
        const duel = _getActiveDuel();
        completeLockinSuddenDeath({ conceded: !(duel && duel.suddenDeathPlayed) });
        return;
    }
    const mode = AppState.practiceFlowMode;
    if (!mode || mode === 'standard') {
        practiceNext();
        return;
    }
    const curQ = AppState.practiceQuestions[AppState.currentPracticeIndex];
    if (curQ) _modeSeenIds.add(curQ);
    _pqClearFailBeat();
    _pqActiveRematch = null;
    _pqSessionStep++;
    const dueRm = _pqPopDueRematch(false);
    if (dueRm) {
        _pqActiveRematch = dueRm;
        _serveModeEntry({ q: dueRm.q, submitted: false });
        _hideModeContinueButton();
        return;
    }
    if (_pqRematchQueue.some(item => item && item.armedAtStep + 1 < _pqSessionStep) && !isLockinAwaitingRefill()) {
        const val = _applyFlowSlider(AppState.flowSlider, { syncEntry: false, syncLive: false });
        const hasFresh = !!_pickFlowQuestionInfinite(AppState.currentSubject, AppState.currentChapter, val, _modeSeenIds);
        if (!hasFresh) {
            const tailRm = _pqPopDueRematch(true);
            if (tailRm) {
                _pqActiveRematch = tailRm;
                _serveModeEntry({ q: tailRm.q, submitted: false });
                _hideModeContinueButton();
                return;
            }
        }
    }
    const rebuildRes = _rebuildPracticeQuestionsForMode(_modeSeenIds, { fromSkip: false });
    if (AppState.practiceQuestions.length > 0) {
        _serveModeEntry({ q: AppState.practiceQuestions[0], submitted: false });
        _hideModeContinueButton();
        return;
    }
    if (rebuildRes === 'refill' || rebuildRes === 'victory' || rebuildRes === 'expired' || isLockinAwaitingRefill()) {
        if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
        if (document.getElementById('practice-question-list-view')?.classList.contains('active')) {
            showQuestionList();
        }
        return;
    }
    // Only an empty/unrated chapter lands here — _rebuildPracticeQuestionsForMode
    // already exited the mode.
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
    closePracticeModal();
    showQuestionList();
}
window.continuePractice = _modeAdvance;

/** Show/hide the footer actions for the current mode state. */
function _renderModeFooter() {
    const inMode = !!(AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard');
    const prev = document.getElementById('practice-prev-btn');
    const next = document.getElementById('practice-next-btn');
    const skip = document.getElementById('practice-skip-btn');
    const cont = document.getElementById('practice-continue-btn');
    const modal = document.getElementById('practice-modal');
    if (modal) modal.setAttribute('data-practice-mode', inMode ? AppState.practiceFlowMode : 'standard');
    if (prev) prev.style.display = inMode ? 'none' : '';
    if (next) next.style.display = inMode ? 'none' : '';
    if (skip) { skip.style.display = inMode ? '' : 'none'; skip.title = 'Skip (Why?)'; }
    if (cont) cont.style.display = 'none';
}

function _showModeContinueButton() {
    const cont = document.getElementById('practice-continue-btn');
    if (cont) {
        _pqSetContinueLabel(cont, isLockinSuddenDeath());
        cont.style.display = '';
    }
    const skip = document.getElementById('practice-skip-btn');
    if (skip) { skip.style.display = ''; skip.title = isLockinSuddenDeath() ? 'Settle Duel' : 'Next Question'; }
}

function _hideModeContinueButton() {
    const cont = document.getElementById('practice-continue-btn');
    if (cont) cont.style.display = 'none';
    if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard') {
        const skip = document.getElementById('practice-skip-btn');
        if (skip) { skip.style.display = ''; skip.title = 'Skip (Why?)'; }
    }
}

/** Present a mode question (history entry or fresh pick) as the current one. */
function _serveModeEntry(entry) {
    if (!entry || !entry.q) return;
    _pqClearFailBeat();
    window._pendingSolveConfidence = null;   // fresh item → stale tap discarded
    AppState._pqHealthByIdx = {};
    AppState._pqEloByIdx = {};
    AppState._pqCritByIdx = {};
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};
    AppState._pqRematchResultByIdx = {};
    AppState._pqReasonTappedByIdx = {};
    AppState._pqDissectCreditedByIdx = {};
    AppState._pqPriorPickByIdx = {};
    AppState.practiceQuestions = [entry.q];
    AppState.practiceSubmittedFlags = [!!entry.submitted];
    AppState.currentPracticeIndex = 0;
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqRevealBypassedMcqByIdx = {};
    // The question keeps the mode it was SERVED under. If the dial was eased
    // down mid-question, the reward/recap gate honours this stamp, and the
    // next refill adopts the new dial.
    _stampServedMode(_flowModeForValue(_applyFlowSlider(AppState.flowSlider, { syncEntry: true, syncLive: false })));
    updatePracticeTimerDisplay();
    if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
    if (!entry.submitted) {
        AppState.practiceTimer = setInterval(() => {
            _tickPracticeTimerSecond();
            updatePracticeTimerDisplay();
        }, 1000);
        try {
            const duel = _getActiveDuel();
            if (duel) preRollGhostAttempt(duel, entry.q, _duelCtxForQuestion(entry.q));
        } catch (_) {}
    } else {
        AppState.practiceTimer = null;
    }
    renderPracticeQuestionModal();
}

/**
 * Live eligibility & volume snapshot for ritual modes across a subject or chapter set.
 */
function _modeSnapshot(mode, chapterNames, seenSet) {
    const subject = _normalizeSubjectKey(AppState.currentSubject);
    const names = Array.isArray(chapterNames) && chapterNames.length ? chapterNames : null;
    let totalEligible = 0;
    let bossCount = 0;
    for (const q of (AppState.questionBank || [])) {
        if (!q || q.subject !== subject) continue;
        if (seenSet && seenSet.has(q)) continue;
        if (names && !names.some(ch => _chaptersMatch(q.chapter, ch))) continue;
        // Eligible means untouched: solved / attempted questions do not count.
        if (!_isUnexecutedModeQuestion(q)) continue;
        if (typeof q.qElo !== 'number' || !isFinite(q.qElo) || q.isAnomaly || q.modeRetired) continue;
        totalEligible++;
        if (q.qElo >= 1800) bossCount++;
    }
    return {
        total: totalEligible,
        boss: bossCount,
        count: totalEligible,
    };
}
window.__modeSnapshot = _modeSnapshot;
window.__getModePoolCount = (m, chs) => _modeSnapshot(m, Array.isArray(chs) ? chs : (chs ? [chs] : null)).count;

function _getLockinScopeCatalog(mode, seenSet) {
    const seen = seenSet || _modeSeenIds;
    const out = {};
    for (const subj of ['physics', 'chemistry', 'maths']) {
        const known = Array.isArray(AppState.chapters && AppState.chapters[subj]) ? AppState.chapters[subj] : [];
        const countsByKey = new Map();
        const displayByKey = new Map();
        for (const ch of known) {
            const k = String(ch || '').trim().toLowerCase();
            if (!k || displayByKey.has(k)) continue;
            displayByKey.set(k, ch);
            countsByKey.set(k, 0);
        }
        let totalEligible = 0;
        for (const q of (AppState.questionBank || [])) {
            if (!q || _normalizeSubjectKey(q.subject) !== subj) continue;
            if (seen && seen.has(q)) continue;
            if (!_isUnexecutedModeQuestion(q)) continue;
            if (typeof q.qElo !== 'number' || !isFinite(q.qElo) || q.isAnomaly || q.modeRetired) continue;
            const chName = String(q.chapter || '').trim();
            const k = chName.toLowerCase();
            if (!k) continue;
            if (!displayByKey.has(k)) displayByKey.set(k, chName);
            countsByKey.set(k, (countsByKey.get(k) || 0) + 1);
            totalEligible++;
        }
        const chapters = [];
        for (const [k, name] of displayByKey.entries()) {
            chapters.push({ name, count: countsByKey.get(k) || 0 });
        }
        out[subj] = { totalEligible, chapters };
    }
    return out;
}

function _applyLockinScopeToAppState(scope) {
    if (!scope || !scope.subject) return;
    AppState.currentSubject = scope.subject;
    AppState.currentChapter = scope.chapter || '';
    AppState.currentChapterSelection = Array.isArray(scope.chapterSelection) && scope.chapterSelection.length
        ? scope.chapterSelection.slice() : null;
    AppState.currentFilter = 'all';
}

function _clearFlowModeUiOnly() {
    AppState.practiceFlowMode = 'standard';
    AppState._flowSessionActive = false;
    _stampServedMode('standard');
    _modeAdaptive.targetPwin = null;
    _destroyLiveFlowSlider();
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
    AppState.practiceQuestions = [];
    AppState.practiceSubmittedFlags = [];
    AppState.currentPracticeIndex = 0;
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    _clearModeHistory();
    _renderModeBadge();
    _renderModeFooter();
    saveAllAsync().catch(console.error);
    try {
        if (document.getElementById('practice-question-list-view')?.classList.contains('active')) {
            showQuestionList();
        }
        if (document.getElementById('practice-chapters-view')?.classList.contains('active')) {
            renderChaptersList();
        }
    } catch (_) {}
}

window.__getLockinScopeCatalog = (m) => _getLockinScopeCatalog(m, _modeSeenIds);
window.__applyLockinScopeToAppState = _applyLockinScopeToAppState;
window.__exitLockinFlowUi = _clearFlowModeUiOnly;
window.__launchLockinScope = (scope, opts) => {
    _applyLockinScopeToAppState(scope);
    const mode = (scope && scope.mode) || AppState.practiceFlowMode || _flowModeForValue(clampFlowValue(AppState.flowSlider));
    return _setPracticeMode(mode, opts);
};

function _getActiveDuel() {
    return (lockinSession && lockinSession.active && lockinSession.duel && lockinSession.duel.active)
        ? lockinSession.duel
        : null;
}

function _duelCtxForQuestion(q) {
    const subj = _normalizeSubjectKey((q && q.subject) || AppState.currentSubject || 'physics');
    let targetSecs = 180;
    try { targetSecs = Math.max(45, Number(_eloTargetSeconds(q)) || 180); } catch (_) {}
    let chapterAvgSecs = targetSecs;
    let chapterAvgElo = 1200;
    try { chapterAvgSecs = _getChapterAvgTime(subj, q && q.chapter); } catch (_) {}
    try { chapterAvgElo = _getChapterAvgElo(subj, q && q.chapter); } catch (_) {}
    const userElo = (AppState.elo && Number.isFinite(Number(AppState.elo[subj])))
        ? Number(AppState.elo[subj])
        : 1200;
    return { userElo, targetSecs, chapterAvgSecs, chapterAvgElo };
}

function _resolveActiveDuelAttempt(q, isCorrect, secs) {
    try {
        const duel = _getActiveDuel();
        if (!duel || !q) return null;
        const entry = resolveDuelQuestion(duel, q, {
            userCorrect: !!isCorrect,
            userSecs: Math.max(0, Number(secs) || 0),
            ctx: _duelCtxForQuestion(q),
        });
        _syncPracticeDuelPill();
        return entry;
    } catch (_) { return null; }
}

function _syncPracticeDuelPill() {
    const pill = document.getElementById('pq-duel-pill');
    if (!pill) return;
    const duel = _getActiveDuel();
    if (!duel || !AppState._flowSessionActive) {
        pill.hidden = true;
        pill.textContent = '';
        if (pill.classList) {
            pill.classList.remove('is-ahead', 'is-behind', 'is-match-point', 'is-sudden-death');
        }
        return;
    }
    const leftSecs = getLockinLeftSecs();
    const isFinalRound = lockinSession.currentSession >= lockinSession.totalSessions;
    const matchPoint = isDuelMatchPoint(duel, leftSecs, isFinalRound);
    const isFinalNearEnd = isFinalRound && leftSecs <= 300;
    pill.textContent = formatDuelBadgeText(duel, { isFinalNearEnd });
    pill.hidden = false;
    if (pill.classList) {
        pill.classList.toggle('is-sudden-death', !!duel.suddenDeathActive);
        pill.classList.toggle('is-match-point', !!matchPoint && !duel.suddenDeathActive);
        pill.classList.toggle('is-ahead', duel.userPts > duel.ghostPts);
        pill.classList.toggle('is-behind', duel.userPts < duel.ghostPts);
    }
}

function _pickSuddenDeathQuestion(sess) {
    const subj = _normalizeSubjectKey((sess && sess.subject) || AppState.currentSubject || 'physics');
    const chapter = (sess && sess.chapter) || AppState.currentChapter || '';
    const sel = (sess && Array.isArray(sess.chapterSelection) && sess.chapterSelection.length)
        ? sess.chapterSelection
        : null;
    const inScope = sel && sel.length
        ? AppState.questionBank.filter(q =>
            q && q.subject === subj && sel.some(ch => _chaptersMatch(q.chapter, ch))
            && _isUnexecutedModeQuestion(q) && typeof q.qElo === 'number' && isFinite(q.qElo)
            && !q.isAnomaly && !q.modeRetired && !_modeSeenIds.has(q))
        : _flowScopePool(subj, chapter).filter(q => !_modeSeenIds.has(q));
    const pool = inScope.length
        ? inScope
        : AppState.questionBank.filter(q =>
            q && q.subject === subj && _isUnexecutedModeQuestion(q)
            && typeof q.qElo === 'number' && isFinite(q.qElo)
            && !q.isAnomaly && !q.modeRetired && !_modeSeenIds.has(q));
    if (!pool.length) return null;
    const userElo = (AppState.elo && Number.isFinite(Number(AppState.elo[subj]))) ? Number(AppState.elo[subj]) : 1200;
    const targetElo = Math.min(2550, userElo + 140);
    let best = pool[0];
    let bestDist = Math.abs(_safeQElo(best) - targetElo);
    for (let i = 1; i < pool.length; i++) {
        const dist = Math.abs(_safeQElo(pool[i]) - targetElo);
        if (dist < bestDist) {
            best = pool[i];
            bestDist = dist;
        }
    }
    return best;
}

window.__applyDuelEloDelta = (subj, delta) => {
    const safeSubj = _normalizeSubjectKey(subj || AppState.currentSubject || 'physics');
    const d = Math.round(Number(delta) || 0);
    if (!d) return 0;
    if (!AppState.elo || typeof AppState.elo !== 'object') {
        AppState.elo = { physics: 1200, chemistry: 1200, maths: 1200, global: 1200 };
    }
    const prev = Number(AppState.elo[safeSubj]) || 1200;
    const next = Math.max(400, Math.min(3000, prev + d));
    AppState.elo[safeSubj] = next;
    AppState.elo.global = _computeGlobalMetaMMR(
        AppState.elo.physics ?? 1200,
        AppState.elo.chemistry ?? 1200,
        AppState.elo.maths ?? 1200
    );
    AppState.eloUpdatedAt = Date.now();
    try { renderEloMatrix(); } catch (_) {}
    saveAllAsync().catch(console.error);
    return next - prev;
};

window.__hasSuddenDeathQuestion = (sess) => !!_pickSuddenDeathQuestion(sess);

window.__launchSuddenDeathQuestion = (sess) => {
    if (sess) _applyLockinScopeToAppState(sess);
    const q = _pickSuddenDeathQuestion(sess);
    if (!q) return false;
    const mode = (sess && sess.mode) || AppState.practiceFlowMode || 'flow';
    AppState._flowSessionActive = true;
    AppState.practiceFlowMode = PRACTICE_MODES.includes(mode) && mode !== 'standard' ? mode : 'flow';
    _stampServedMode(AppState.practiceFlowMode);
    _modeSeenIds.add(q);
    _renderModeBadge();
    _renderModeFooter();
    _serveModeEntry({ q, submitted: false });
    openModal('practice-modal');
    AppState.photoHidden = false;
    const hideBtn = document.getElementById('hide-photo-toggle');
    if (hideBtn) hideBtn.innerHTML = '🖼&nbsp;&nbsp;Hide Image';
    _mountLiveFlowSlider();
    try { _syncPracticeDuelPill(); } catch (_) {}
    return true;
};

/**
 * Pre-flight for a Lock-In entry: the "is there at least one mode-eligible
 * question" probe gates the Ritual Chamber so the user never signs a pact
 * that cannot be started.
 */

function _hasModeEligibleQuestion(mode) {
    if (!PRACTICE_MODES.includes(mode) || mode === 'standard') return false;
    const subject = _normalizeSubjectKey(AppState.currentSubject);
    const sel = AppState.currentChapterSelection;
    const chapter = AppState.currentChapter;
    return AppState.questionBank.some(q =>
        q.subject === subject &&
        (Array.isArray(sel) && sel.length
            ? sel.some(ch => _chaptersMatch(q.chapter, ch))
            : _chaptersMatch(q.chapter, chapter)) &&
        _isUnexecutedModeQuestion(q) &&
        typeof q.qElo === 'number' && isFinite(q.qElo) &&
        !q.isAnomaly && !q.modeRetired
    );
}

/** Open the Mode-Reactive Lock-In Ritual Chamber, then enter the mode. */
function _ensureLockinSetup(mode, customCtx) {
    if (!PRACTICE_MODES.includes(mode) || mode === 'standard') return;
    // The dial, not the caller's label, decides which side of 98 we enter.
    if (mode === 'hardcore' && clampFlowValue(AppState.flowSlider) < HARDCORE_THRESHOLD) {
        _applyFlowSlider(100);
    } else if (clampFlowValue(AppState.flowSlider) >= HARDCORE_THRESHOLD) {
        _applyFlowSlider(AppState.flowSlider);
    }
    const value = clampFlowValue(AppState.flowSlider);
    const resolved = _flowModeForValue(value);
    if (!_hasModeEligibleQuestion(resolved)) {
        (window.__jmaxAppToast || alert)(
            'No Flow-eligible questions in this chapter. Add or import rated questions first.'
        );
        return;
    }
    const ctx = Object.assign({
        subject: AppState.currentSubject,
        chapter: AppState.currentChapter,
        chapterSelection: AppState.currentChapterSelection,
    }, customCtx || {});
    openLockinSetupModal(resolved, ctx, () => { _setPracticeMode(resolved); });
}
window.__ensureLockinSetup = _ensureLockinSetup;

/** Set the active practice mode and persist it. */
function _setPracticeMode(mode, opts) {
    if (!PRACTICE_MODES.includes(mode)) return false;
    const preserveRecap = !!(opts && opts.preserveRecap);
    const preserveSeen = !!(opts && opts.preserveSeen);
    const requested = (mode === 'hardcore') ? 100 : clampFlowValue(AppState.flowSlider);
    const value = _applyFlowSlider(requested);
    const resolved = _flowModeForValue(value);

    if (!preserveRecap) {
        _resetSessionRecap({
            subject: AppState.currentSubject || AppState.practiceFilterSubject || (AppState.currentQ && AppState.currentQ.subject) || 'physics',
            mode: resolved,
        });
    }
    AppState._flowSessionActive = true;
    AppState.practiceFlowMode = resolved;
    _stampServedMode(resolved);
    // Fresh run — drop any navigation history left over from a previous mode
    // unless continuing a mid-block refill across chapters.
    if (!preserveSeen) {
        _clearModeHistory();
        _modeAdaptive.hist = [];
        _pqClearFailBeat();
        _pqResetRematchSession();
    }
    _modeAdaptive.targetPwin = _flowPWinForValue(value);
    saveAllAsync().catch(console.error);
    _rebuildPracticeQuestionsForMode(preserveSeen ? _modeSeenIds : undefined, { skipLockinHandle: true });
    _renderModeBadge();
    _renderModeFooter();
    // ── Open the practice modal with the freshly-picked mode question ──
    if (AppState.practiceQuestions.length > 0 &&
        typeof renderPracticeQuestionModal === 'function') {
        AppState.practiceSeconds = 0;
        AppState.practiceActiveSeconds = 0;
        AppState._frozenActiveSeconds = 0;
        AppState._pqRevealBypassedMcqByIdx = {};
        try {
            const duel = _getActiveDuel();
            if (duel) preRollGhostAttempt(duel, AppState.practiceQuestions[0], _duelCtxForQuestion(AppState.practiceQuestions[0]));
        } catch (_) {}
        updatePracticeTimerDisplay();
        renderPracticeQuestionModal();
        openModal('practice-modal');
        try { _syncPracticeDuelPill(); } catch (_) {}
        AppState.photoHidden = false;
        const hideBtn = document.getElementById('hide-photo-toggle');
        if (hideBtn) hideBtn.innerHTML = '🖼&nbsp;&nbsp;Hide Image';
        _mountLiveFlowSlider();
        if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
        AppState.practiceTimer = setInterval(() => {
            _tickPracticeTimerSecond();
            if (typeof updatePracticeTimerDisplay === 'function') {
                updatePracticeTimerDisplay();
            }
        }, 1000);
        return true;
    } else if (AppState.practiceTimer) {
        clearInterval(AppState.practiceTimer);
        AppState.practiceTimer = null;
    }
    return false;
}

/** Exit practice mode back to standard filter-by-status. */
function _exitPracticeMode() {
    _resetSessionRecap();
    AppState.practiceFlowMode = 'standard';
    AppState._flowSessionActive = false;
    _stampServedMode('standard');
    _modeAdaptive.targetPwin = null;
    _destroyLiveFlowSlider();
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState.practiceQuestions = [];
    AppState.practiceSubmittedFlags = [];
    AppState.currentPracticeIndex = 0;
    _clearModeHistory();
    saveAllAsync().catch(console.error);
    _renderModeBadge();
    _renderModeFooter();
    closeModalStr('practice-modal');
}

/**
 * Refill AppState.practiceQuestions with one mode-appropriate untouched
 * question, reset practiceSubmittedFlags, currentPracticeIndex. This is the
 * post-solve auto-refill for Flow / Hardcore.
 *
 * @param {Set} [seenSet]  Passed through to _pickFlowQuestionInfinite so a
 *   refill never re-serves a question already shown this run.
 */
function _rebuildPracticeQuestionsForMode(seenSet, opts) {
    const mode = AppState.practiceFlowMode;
    if (mode === 'standard' || !PRACTICE_MODES.includes(mode)) return null;
    const value = _applyFlowSlider(AppState.flowSlider, { syncEntry: false, syncLive: false });
    const servedMode = _flowModeForValue(value);
    const q = _pickFlowQuestionInfinite(
        AppState.currentSubject,
        AppState.currentChapter,
        value,
        seenSet
    );
    if (!q) {
        if (!(opts && opts.skipLockinHandle)) {
            const lockinRes = handleLockinPoolExhausted({
                catalog: _getLockinScopeCatalog(servedMode, seenSet),
                fromSkip: !!(opts && opts.fromSkip),
            });
            if (lockinRes && lockinRes.handled) {
                if (lockinRes.action === 'refill') {
                    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
                    AppState.practiceQuestions = [];
                    AppState.practiceSubmittedFlags = [];
                    AppState.currentPracticeIndex = 0;
                    AppState.practiceSeconds = 0;
                    AppState.practiceActiveSeconds = 0;
                    return 'refill';
                }
                _clearFlowModeUiOnly();
                return lockinRes.action;
            }
        }
        // No more untouched questions in this chapter — gracefully exit the
        // mode so the user is not stuck staring at a blank practice modal.
        if (!(opts && opts.skipLockinHandle)) {
            (window.__jmaxAppToast || alert)('No more untouched questions in this chapter. Exiting to standard mode.');
        }
        AppState.practiceFlowMode = 'standard';
        AppState._flowSessionActive = false;
        _stampServedMode('standard');
        _modeAdaptive.targetPwin = null;
        _destroyLiveFlowSlider();
        _renderModeBadge();
        _renderModeFooter();
        saveAllAsync().catch(console.error);
        AppState.practiceQuestions = [];
        AppState.practiceSubmittedFlags = [];
        AppState.currentPracticeIndex = 0;
        AppState.practiceSeconds = 0;
        AppState.practiceActiveSeconds = 0;
        AppState._frozenActiveSeconds = 0;
        _clearModeHistory();
        if (typeof renderPracticeQuestionModal === 'function') renderPracticeQuestionModal();
        return 'exited';
    }
    // We have a fresh mode-appropriate question; reset queue to a one-item pool.
    AppState.practiceFlowMode = servedMode;
    _stampServedMode(servedMode);
    AppState.practiceQuestions = [q];
    AppState.practiceSubmittedFlags = AppState.practiceQuestions.map(() => false);
    AppState.currentPracticeIndex = 0;
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState._frozenActiveSeconds = 0;
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};
    return 'served';
}

/**
 * Inject plain text mode actions into the question-list header.
 * Idempotent — safe to call multiple times.
 */
function _renderModeButtonsIntoChapterDetail() {
    const row = document.getElementById('mode-buttons-row');
    if (!row) return;

    const sel = AppState.currentChapterSelection;
    const ch = AppState.currentChapter;
    const targetChapters = Array.isArray(sel) && sel.length ? sel : (ch ? [ch] : null);
    const flowSnap = _modeSnapshot('flow', targetChapters);

    // If controls already exist, refresh the live eligible counters
    const flowCountEl = document.getElementById('btn-mode-flow-count');
    if (flowCountEl) {
        flowCountEl.textContent = String(flowSnap.count);
    }
    const existing = document.getElementById('btn-mode-flow');
    if (existing) {
        existing.title = 'Flow · intensity 0–100 · 98+ is Hardcore';
        existing.classList.toggle('is-has-pool', flowSnap.count > 0);
        return;
    }

    row.innerHTML = '';

    const feed = document.createElement('button');
    feed.id = 'btn-mode-feed';
    feed.className = 'mode-text-btn';
    feed.title = 'Upload or paste questions';
    feed.textContent = '+ Feed';
    feed.onclick = () => openModal('upload-modal');
    row.appendChild(feed);

    const test = document.createElement('button');
    test.id = 'btn-mode-test';
    test.className = 'mode-text-btn';
    test.title = "Open this subject's mock-test chapters";
    test.textContent = 'Test';
    test.onclick = () => openMockTestChapter();
    row.appendChild(test);

    const flow = document.createElement('button');
    flow.id = 'btn-mode-flow';
    flow.className = 'mode-text-btn' + (flowSnap.count > 0 ? ' is-has-pool' : '');
    flow.title = 'Flow · intensity 0–100 · 98+ is Hardcore';
    flow.innerHTML = 'Flow <span class="mode-count" id="btn-mode-flow-count">' + flowSnap.count + '</span>';
    flow.onclick = () => { _ensureLockinSetup('flow'); _playModeSound('flow'); };
    row.appendChild(flow);
}

/** Test action — jumps to this subject's mock-test chapters (`Mock: *`
 * tiles). Idempotent: the header row persists across chapter opens. */
function _ensureTestPill(row) {
    if (!row || document.getElementById('btn-mode-test')) return;
    const test = document.createElement('button');
    test.id = 'btn-mode-test';
    test.className = 'mode-text-btn';
    test.textContent = 'Test';
    test.title = "Open this subject's mock-test chapters";
    test.onclick = () => openMockTestChapter();
    row.appendChild(test);
}

export function openMockTestChapter() {
    const subj = AppState.currentSubject;
    const mocks = (AppState.chapters[subj] || []).filter(isMockChapterName);
    if (!mocks.length) {
        (window.__jmaxAppToast || alert)('No test chapters in ' + subj + ' yet — upload questions via Mock Tests.');
        return;
    }
    // Multi-select every Mock tile so the list shows the test bank with
    // proper per-question chapters; single mock opens it directly.
    AppState.currentChapterSelection = mocks.slice();
    AppState.currentChapter = mocks.length === 1 ? mocks[0] : '🧪 Tests';
    AppState.currentFilter = 'all';
    _clearQbSearchState();
    _renderModeButtonsIntoChapterDetail();
    showQuestionList();
}

// ── Click ripple effect ────────────────────────────────────────────────────
function _playModeClickRipple(e, btn) {
    const ripple = document.createElement('span');
    ripple.className = 'mode-ripple';
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top  = (e.clientY - rect.top  - size / 2) + 'px';
    btn.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove());
}

// ── Mode-engage sound cue (unified studio harmonic swell / controlled 808 lock) ──
function _playModeSound(mode) {
    if (!window.FX || !window.FX.wantSound()) return;
    try {
        const cue = mode === 'flow' ? 'modeFlow' : 'modeHardcore';
        if (window.HeartbeatAudio?.playUiSfx?.(cue)) return;
        const ctx = _sharedSfxCtx();
        if (!ctx) return;
        const v = (window.FX && typeof window.FX.vol === 'function') ? window.FX.vol() : 0.7;
        const now = ctx.currentTime;
        const freqs = mode === 'flow' ? [293.66, 369.99, 440.0] : [146.83, 220.0, 440.0];
        freqs.forEach((f, i) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = i === 0 ? 'sine' : 'triangle';
            const t = now + i * 0.032;
            osc.frequency.setValueAtTime(f, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime((mode === 'flow' ? 0.075 : 0.095) * v, t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
            osc.connect(g).connect(ctx.destination);
            osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
            osc.start(t); osc.stop(t + 0.37);
        });
    } catch (_) { /* audio not available */ }
}

// ── Hover particle trail (FX-gated) ────────────────────────────────────────
function _spawnModeHoverParticles(e, btn, mode) {
    if (!window.FX || !window.FX.wantEffects()) return;
    const color = mode === 'flow' ? 'rgba(0,200,255,.7)' : 'rgba(255,90,90,.7)';
    for (let i = 0; i < 4; i++) {
        const dot = document.createElement('span');
        dot.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;width:4px;height:4px;border-radius:50%;' +
            'background:' + color + ';left:' + (e.clientX + (Math.random()-0.5)*30) + 'px;' +
            'top:' + (e.clientY + (Math.random()-0.5)*16) + 'px;' +
            'animation:mode-particle-float .8s ease-out forwards;';
        document.body.appendChild(dot);
        dot.addEventListener('animationend', () => dot.remove());
    }
    // Inject float keyframe if needed
    if (!document.getElementById('mode-particle-keyframes')) {
        const ks = document.createElement('style');
        ks.id = 'mode-particle-keyframes';
        ks.textContent = '@keyframes mode-particle-float { 0%{opacity:1;transform:translateY(0) scale(1);} 100%{opacity:0;transform:translateY(-32px) scale(.3);} }';
        document.head.appendChild(ks);
    }
}

/** Reflect the current mode in the badges/exit-pill and button active states. */
function _renderModeBadge() {
    // Cheap repaint hooks for a non-destructive retune: the modal already
    // carries data-practice-mode (set by _renderModeFooter) and the clock
    // shows elapsed time, so _renderModeBadge only updates the timer readout.
    // Crucially it must never close or rebuild the modal mid-question.
    try { if (typeof updatePracticeTimerDisplay === 'function') updatePracticeTimerDisplay(); } catch (_) {}
}

// ── Live Flow slider dock ──────────────────────────────────────────────────

function _sliderMountSupported() {
    if (typeof document === 'undefined' || !document.createElement) return false;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    if (typeof IntersectionObserver !== 'function' || typeof ResizeObserver !== 'function') return false;
    return true;
}

function _destroyLiveFlowSlider() {
    if (_liveSliderApi) {
        try { _liveSliderApi.destroy(); } catch (_) {}
        _liveSliderApi = null;
    }
    const dock = document.getElementById('flow-slider-dock');
    if (dock) {
        dock.classList.remove('is-visible');
        const host = document.getElementById('flow-slider-live-host');
        if (host) host.innerHTML = '';
    }
    _syncFlowSliderToggle();
}

/** Reflect the persisted visibility preference on the top-right toggle. */
function _syncFlowSliderToggle() {
    const visible = AppState.flowSliderVisible === true && !!AppState._flowSessionActive;
    try {
        const btn = document.getElementById('flow-slider-toggle');
        if (btn) {
            btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
            btn.setAttribute('aria-label', visible ? 'Hide intensity slider' : 'Show intensity slider');
            btn.title = visible ? 'Hide intensity slider' : 'Show intensity slider';
        }
        const dock = document.getElementById('flow-slider-dock');
        if (dock) dock.classList.toggle('is-visible', visible);
    } catch (_) {}
}

/** Top-right toggle: show/hide the live intensity rail (hidden by default). */
function _toggleFlowSliderVisibility() {
    AppState.flowSliderVisible = !(AppState.flowSliderVisible === true);
    try { saveAllAsync().catch(console.error); } catch (_) {}
    if (AppState.flowSliderVisible) {
        _mountLiveFlowSlider();
    } else {
        _destroyLiveFlowSlider();
    }
    _syncFlowSliderToggle();
}

function _mountLiveFlowSlider() {
    _syncFlowSliderToggle();
    // Hidden by default: never mount (or keep) a rail until the user opts in.
    if (AppState.flowSliderVisible !== true) {
        _destroyLiveFlowSlider();
        return;
    }
    if (!_sliderMountSupported()) return;
    const modal = document.getElementById('practice-modal');
    const dock = document.getElementById('flow-slider-dock');
    const host = document.getElementById('flow-slider-live-host');
    const readout = document.getElementById('flow-slider-live-readout');
    if (!modal || !dock || !host || !readout) return;
    if (!AppState._flowSessionActive) return;

    // Reuse the mounted rail when the modal instance survives; only rebuild
    // when the host was wiped (e.g. practice modal innerHTML reset).
    if (_liveSliderApi && host.contains(_liveSliderApi.root)) {
        dock.classList.add('is-visible');
        return;
    }
    if (_liveSliderApi) {
        try { _liveSliderApi.destroy(); } catch (_) {}
        _liveSliderApi = null;
    }
    host.innerHTML = '';
    let api = null;
    try {
        api = mountFlowSlider(host, {
            value: AppState.flowSlider,
            label: 'Practice intensity',
            describe: (v) => _flowDescribeValue(v),
            onInput: (v) => {
                const prev = clampFlowValue(AppState.flowSlider);
                const next = _applyFlowSlider(v);
                if (next !== prev) {
                    try { window.HeartbeatAudio?.playSliderBump?.(next, prev, { context: 'live' }); } catch (_) {}
                }
            },
        });
    } catch (e) {
        console.warn('[flow-slider] live mount failed', e);
        api = null;
    }
    _liveSliderApi = api;
    if (api) {
        api.setValue(AppState.flowSlider);
    }
    readout.textContent = _flowLabelForValue(AppState.flowSlider);
    dock.classList.toggle('is-hardcore', AppState.flowSlider >= HARDCORE_THRESHOLD);
    dock.classList.add('is-visible');
    _syncFlowSliderToggle();
}

// Expose the public entry points so programmatic callers / smoke tests work directly,
// while UI buttons route through _ensureLockinSetup (window.__ensureLockinSetup).
window.startFlowPractice     = () => _setPracticeMode(_flowModeForValue(_applyFlowSlider(AppState.flowSlider)));
window.startHardcorePractice = () => _setPracticeMode('hardcore');
window.exitPracticeMode      = () => _exitPracticeMode();
window._mountLiveFlowSlider  = _mountLiveFlowSlider;
window._destroyLiveFlowSlider = _destroyLiveFlowSlider;
window.toggleFlowSliderVisibility = _toggleFlowSliderVisibility;
window.__toggleFlowSliderVisibility = _toggleFlowSliderVisibility;

// ── Lock-In break auto-ignition ────────────────────────────────────────────
// Called by pomodoro.js the instant an earned break ends (00:00 or Skip Rest).
// Re-opens the practice stage in the SAME mode with a fresh adaptive question,
// without re-triggering the Ritual Chamber.
window.__resumePracticeFromLockinBreak = (sess) => {
    const mode = (sess && sess.mode) || AppState.practiceFlowMode;
    if (!PRACTICE_MODES.includes(mode) || mode === 'standard') return;
    try {
        if (sess && sess.subject) _applyLockinScopeToAppState(sess);
        const ok = _setPracticeMode(mode);
        if (!ok) {
            handleLockinPoolExhausted({ catalog: _getLockinScopeCatalog(mode, _modeSeenIds) });
        }
    } catch (e) { console.warn('[lockin] resume failed', e); }
};

function calculateEloMigration(subject, actualTime, scoreOutcome, chapterHealth, questionObj) {
    // Elo pricing + commit are per-subject counter writes (AppState.elo[key],
    // the rd uncertainty ledger, θ_c, the CNS windows), so the key MUST be
    // canonical. A non-canonical subject is a total no-op: no baseline ⇒
    // nothing priced, nothing deposited, and the Memory Kernel v2 row is left
    // untouched (it is keyed per-question, so a skipped commit is correct
    // rather than a silently-frozen record).
    const safeSubject = normSubjKeyStrict(subject);
    const base = safeSubject ? ELO_SUBJECT_BASELINES[safeSubject] : null;

    const result = {
        subject: safeSubject || _normalizeSubjectKey(subject),
        deltaSubject: 0,
        deltaGlobal: 0,
        oldSubjectElo: AppState.elo[safeSubject] || 1200,
        newSubjectElo: AppState.elo[safeSubject] || 1200,
        oldGlobalElo: AppState.elo.global || 1200,
        newGlobalElo: AppState.elo.global || 1200,
        // isFinite guard — a bare typeof check lets corrupt-storage NaN
        // straight into Math.max(0, NaN + …) = NaN, which then persists.
        oldQElo: (questionObj && typeof questionObj.qElo === 'number' && isFinite(questionObj.qElo)) ? questionObj.qElo : 1200,
        newQElo: (questionObj && typeof questionObj.qElo === 'number' && isFinite(questionObj.qElo)) ? questionObj.qElo : 1200,
        tierChanged: false,
        oldTier: '',
        newTier: '',
        isAnomaly: false,
    };
    if (!base) return result;
    // Elo v2 uncertainty telemetry — captured BEFORE any mutation this solve.
    result.rdBefore = _rdForSubject(safeSubject);
    result.kEffUsed = _kEff(safeSubject, base ? base.K : undefined);

    // ── Step A: Temporal Divergence (τ) + Subject Behavioral Adjustments ──
    const T_act = Math.max(0, Number(actualTime) || 0);
    const T_avg = _getChapterAvgTime(safeSubject, questionObj ? questionObj.chapter : null);
    const tauRaw = T_act / Math.max(1, T_avg);

    let tau = tauRaw;
    // ── Elo v2: graded score support. scoreOutcome may now arrive fractional
    // [0,1] (partial marking). Binary semantics are preserved for branch
    // selection; the continuous vector drives R_perf and the delta blend.
    const S_in = Math.max(0, Math.min(1, Number(scoreOutcome) || 0));
    const S = (S_in >= 0.999) ? 1 : 0;
    result.partialCredit = (S_in > 0 && S_in < 1) ? S_in : null;
    let S_forPerf = S_in;

    if (safeSubject === 'physics') {
        tau = tauRaw * 0.85; // Calculation buffer window
    } else if (safeSubject === 'chemistry') {
        // Slow-but-correct answers downgrade the performance vector yield
        if (tauRaw > 1.25 && S === 1) {
            S_forPerf = Math.max(0.1, 1.0 - 0.4 * (tauRaw - 1.25));
        }
    }

    const E_s = AppState.elo[safeSubject] || 1200;
    const Q_Elo = (questionObj && typeof questionObj.qElo === 'number' && isFinite(questionObj.qElo)) ? questionObj.qElo : 1200;

    // === INSERTED: Delta-Based Reward Fast Path (pre-ELO schema) ===
    if (_isQuestionEloCalibrated(questionObj)) {
        // Sefc is declared BEFORE any use — the previous build referenced it
        // ~25 lines above this line (temporal dead zone → ReferenceError that
        // silently killed every gem-stamped/learned solve via the caller's
        // try/catch).
        const Sefc = (Number(scoreOutcome) === 1) ? 1 : 0;

        // Practice-mode reward multipliers + escrow bonus multiplier.
        // Hardcore wins get 1.8×, losses get 0.6× sympathy; escrow bonus 2×.
        // Flow mode passes through at 1.0× (standard cadence).
        // GATED per-solve: only the question the mode picker queued gets the
        // mode rates — matrix/SR-drawer reviews settle at standard even while
        // a mode is armed, so hardcore can't be farmed via easy error reviews.
        const mode = _activeModeForQuestion(questionObj);
        const modeCfg = MODE_TUNING[mode] || MODE_TUNING.standard;

        // ── Elo v2 pre-modifiers ──────────────────────────────────────────
        // Graded score: partial credit (multi-select marking) flows straight
        // into the canonical delta — no more all-or-nothing rating signal.
        let sScore = Math.max(0, Math.min(1, Number(scoreOutcome) || 0));
        result.partialCredit = (sScore > 0 && sScore < 1) ? sScore : null;
        // Guess correction for single-answer 4-option MCQs.
        const guessF = _guessAdjustedScore(questionObj, sScore);
        if (guessF.adjusted) {
            sScore = Math.max(0, Math.min(1, guessF.sEff));   // clamp ≥0; wrong stays wrong
            result.guessAdjusted = true;
        }
        // Suspect-fast damping (knowledge repeats; luck does not).
        const targetSecsF = _eloTargetSeconds(questionObj || { qElo: Q_Elo });
        const tauRatioF = ((Number(actualTime) || 0) > 0) ? (Number(actualTime) / Math.max(1, targetSecsF)) : 1;
        const fastDampF = _applySuspectFastDamp(questionObj, sScore, tauRatioF);
        if (fastDampF < 1) result.suspectFastDamped = true;

        const dr = _deltaBasedUserAndQuestionReward(
            E_s, Q_Elo, sScore, safeSubject,
            Number(actualTime) || 0,
            targetSecsF,
            mode,
            _kEff(safeSubject, ELO_GEM_STAMP_TUNING.K_user)   // uncertainty-weighted K
        );
        if (fastDampF < 1) dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * fastDampF);

        // Calibration capture — Brier-logged; overconfident-wrong stings extra,
        // underconfident-right yields slightly damped (metacognitive shaping).
        const confPF = _consumeConfidence(Sefc);
        if (confPF != null) {
            result.confidenceUsed = confPF;
            if (dr.rawSubjectDelta < 0 && confPF >= CONFIDENCE_ANCHORS.sure) {
                dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * 1.18);
                result.calibrationCall = 'trap';
            } else if (dr.rawSubjectDelta > 0 && confPF >= CONFIDENCE_ANCHORS.sure) {
                dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * 1.12);
                result.calibrationCall = 'snipe';
            } else if (dr.rawSubjectDelta > 0 && confPF <= CONFIDENCE_ANCHORS.guess) {
                dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * 0.95);
                result.calibrationCall = 'shaky';
            }
        }

        // Continuous retrievability gate — the fast path previously had NO
        // re-solve discount at all; it now shares the exact psychology the
        // legacy path approximated with a flat 0.25× step.
        const gateF = _retrievabilityGate(questionObj);
        if (gateF.scale < 1 && dr.rawSubjectDelta > 0) {
            dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * gateF.scale);
        }
        result.rAtSolve = gateF.r;

        // Deep Work Block multiplier (1.5× in timed practice / active Lock-In; 0.75× distraction only damps gains)
        const _muBlockF = _getDeepWorkBlockMultiplier();
        if (_muBlockF > 1 || (_muBlockF < 1 && dr.rawSubjectDelta > 0)) {
            dr.rawSubjectDelta = Math.round(dr.rawSubjectDelta * _muBlockF);
        }
        result.deepWorkMultiplier = _muBlockF;

        // Applied BEFORE the AppState.elo mutation — previously the rating was
        // written with the UN-multiplied delta and the multiplier only mutated
        // the local dr object afterwards, so Hardcore 1.8× never landed.
        dr.rawSubjectDelta = Math.round(
            dr.rawSubjectDelta *
            (sScore >= 0.999 ? (modeCfg.winsMultiplier || 1) : (modeCfg.lossMultiplier || 1))
        );

        const oldE_s = E_s;
        let newE_s = Math.max(0, Math.min(ELO_GEM_STAMP_TUNING.ceiling, E_s + dr.rawSubjectDelta));

        // ── CNS Load: stepped yield multiplier on POSITIVE subject ELO gain only (losses stay full!) ──
        {
            const _cns = CNSLoad.computeCnsLoad(safeSubject, studySecs);
            const _cnsMult = _cns.multiplier;
            if (_cnsMult < 1.0 && dr.rawSubjectDelta > 0) {
                const _cnsDelta = Math.round(dr.rawSubjectDelta * _cnsMult);
                newE_s = Math.max(0, Math.min(ELO_GEM_STAMP_TUNING.ceiling, E_s + _cnsDelta));
            }
            result.cnsLoad = _cns.cnsLoad;
            result.cnsMultiplier = _cns.multiplier;
            result.cnsBadge = _cns.badge;
            result.cnsLabel = _cns.label;
            result.cnsTauCap = _cns.tauCap;
        }

        // ── Flow Lifeline: multiply POSITIVE subject ELO gain by 0.65 (never shields losses) ──
        if (window.__lastQuestionPickedWithLifeline) {
            const _preLifeDelta = newE_s - E_s;
            if (_preLifeDelta > 0) {
                const _lifelineDelta = Math.round(_preLifeDelta * 0.65);
                newE_s = Math.max(0, Math.min(ELO_GEM_STAMP_TUNING.ceiling, E_s + _lifelineDelta));
            }
            AppState.elo[safeSubject] = newE_s;
            result.lifelineActive = true;
            result.lifelineMultiplier = 0.65;
            if (questionObj) questionObj._lifelineAssisted = true;
            window.__lastQuestionPickedWithLifeline = false;
            // Reset lifeline dismissal after solve completes
            try { Lifeline.resetAfterSolve(); } catch (_) {}
        }

        AppState.elo[safeSubject] = newE_s;
        AppState.eloUpdatedAt = Date.now(); // LWW clock for cloud merge

        // ── Elo v2 post-commit ──
        _shrinkRdAfterSolve(safeSubject);
        // Memory Kernel v2 write: stability/difficulty/reps/lapses move HERE
        // (single authoritative commit per solve). Also stamps lastReviewedAt,
        // which this path never set — a long-standing grid-staleness bug that
        // left gem-stamped items decaying from their FIRST review forever.
        try {
            updateMemoryOnReview(questionObj, {
                correct: sScore >= 0.999,
                performanceQ: _proxyPerformanceQ(sScore, tauRatioF),
            });
            questionObj.lastReviewedAt = new Date().toISOString();
        } catch (_) { /* memory telemetry never blocks scoring */ }
        result.thetaC = _updateChapterTheta(safeSubject, questionObj ? questionObj.chapter : null, sScore);

        const oldQ = Q_Elo;
        let newQ = Math.max(0, Q_Elo + dr.qEloDrift);

        const chapterAvg = _getChapterAvgElo(safeSubject, questionObj.chapter);
        let isAnomaly = false;
        if (Math.abs(newQ - chapterAvg) > 600) { isAnomaly = true; }

        questionObj.qEloSource = (questionObj.qEloSource === 'gem-stamped') ? 'gem-stamped' : 'learned';
        questionObj.solveCount = (questionObj.solveCount || 0) + 1;
        questionObj.lastSolvedAt = new Date().toISOString();
        questionObj.qElo = (typeof newQ === 'number' && isFinite(newQ)) ? Math.max(0, newQ) : 1200;   // never persist NaN
        if (isAnomaly) questionObj.isAnomaly = true;
        if (Sefc === 1) {
            questionObj.easeFactor = Math.min(3.0, (questionObj.easeFactor || 2.5) + 0.15);
        } else {
            questionObj.easeFactor = Math.max(1.3, (questionObj.easeFactor || 2.5) - 0.2);
        }
        // No srUpdatedAt stamp here: this path writes kernel/EF/qElo but never
        // the schedule/history. The SR owner (matrix.js submitPracticeLog)
        // stamps when the schedule actually lands — stamping here let an
        // ordinary modal solve outrank a remote vault solve in LWW with a
        // stale schedule attached.

        const oldGlobal = AppState.elo.global || 1200;
        const newGlobal = _computeGlobalMetaMMR(
            AppState.elo.physics || 1200,
            AppState.elo.chemistry || 1200,
            AppState.elo.maths || 1200
        );
        AppState.elo.global = newGlobal;
        AppState.eloUpdatedAt = Date.now(); // LWW clock for cloud merge

        const oldTier = getRankTierDetails(oldE_s);
        const newTier = getRankTierDetails(newE_s);

        result.deltaSubject = newE_s - oldE_s;
        result.deltaGlobal = newGlobal - oldGlobal;
        result.newSubjectElo = newE_s;
        result.newGlobalElo = newGlobal;
        result.newQElo = newQ;
        result.oldQElo = oldQ;
        result.tierChanged = oldTier.name !== newTier.name;
        result.oldTier = oldTier.badge;
        result.newTier = newTier.badge;
        result.isAnomaly = isAnomaly;
        // Time-bonus metadata for injectEloShiftChip. timeMult/tauSeconds are
        // returned by _deltaBasedUserAndQuestionReward — the previous build
        // referenced a `timeMult` local that only existed inside that helper,
        // throwing a TypeError here on every calibrated solve.
        const _tm = (typeof dr.timeMult === 'number' && isFinite(dr.timeMult)) ? dr.timeMult : 1;
        result.timeBonusFactor = parseFloat(_tm.toFixed(3));
        result.tauSeconds = Math.round(Number(dr.tauSeconds) || 0);
        result.timeBonusLabel = (_tm >= 1.10)
            ? 'FAST ×' + _tm.toFixed(2)
            : (_tm <= 0.85)
                ? 'SLOW ×' + _tm.toFixed(2)
                : 'BALANCED';
        result.modeActive = (mode !== 'standard') ? mode : null;
        result.rdAfter = _rdForSubject(safeSubject);
        result.kEffUsed = _kEff(safeSubject, ELO_GEM_STAMP_TUNING.K_user);
        return result;
    }
    // === END INSERTED FAST PATH ===

    // ── Step B: Implied Performance Rating (R_perf) ──
    const tauSafe = Math.max(0.001, tau);
    const R_perf = E_s + 400 * (
        S_forPerf * Math.log(1 + tau) -
        (1 - S_forPerf) * (1 / tauSafe)
    );

    // ── Step C: Expected Score Prediction (E_score) ──
    const E_score = 1 / (1 + Math.pow(10, (Q_Elo - E_s) / 400));

    // ── Step D: Adaptive K-Factor Multipliers (K_system) ──
    let K_base = base.K;
    if (E_s > 2000) {
        const shield = (3000 - E_s) / 1000;
        K_base = K_base * Math.max(0, shield); // High-tier soft wall
    }
    const mu_block = _getDeepWorkBlockMultiplier();
    const H_ch = Math.max(0, Math.min(100, Number(chapterHealth) || 0));
    const omega_decay = 1.0 + Math.log(Math.max(0.0001, 2 - (H_ch / 100)));
    const N_active = _getActiveErrorBankCount();
    const delta_error = Math.exp(-0.4 * (N_active / 15));
    let K_system = K_base * mu_block * omega_decay * delta_error;
    // Uncertainty-weighted learning rate — young/stale estimates move faster,
    // calibrated ones barely drift (rd-scaled on top of the subject baseline).
    K_system *= (_kEff(safeSubject, base.K) / Math.max(1, base.K));

    // ── Elo v2 pre-modifiers: guess correction, suspect-fast, calibration ──
    let sBlend = S_in;
    const guessL = _guessAdjustedScore(questionObj, S_in);
    if (guessL.adjusted) {
        sBlend = Math.max(0, Math.min(1, guessL.sEff));   // clamp ≥0; wrong stays wrong
        result.guessAdjusted = true;
    }
    const targetSecsL = _eloTargetSeconds(questionObj || { qElo: Q_Elo });
    const tauRatioL = ((Number(actualTime) || 0) > 0) ? (Number(actualTime) / Math.max(1, targetSecsL)) : 1;
    const fastDampL = _applySuspectFastDamp(questionObj, sBlend, tauRatioL);
    if (fastDampL < 1) result.suspectFastDamped = true;
    const confPL = _consumeConfidence(S_in);
    let confMultL = 1;
    if (confPL != null) {
        result.confidenceUsed = confPL;
        if (sBlend <= 0.001 && confPL >= CONFIDENCE_ANCHORS.sure) {
            confMultL = 1.18;       // overconfident-wrong
            result.calibrationCall = 'trap';
        } else if (sBlend >= 0.999 && confPL >= CONFIDENCE_ANCHORS.sure) {
            confMultL = 1.12;       // calibrated-snipe bonus
            result.calibrationCall = 'snipe';
        } else if (sBlend >= 0.999 && confPL <= CONFIDENCE_ANCHORS.guess) {
            confMultL = 0.95;       // underconfident-right
            result.calibrationCall = 'shaky';
        }
    }

    // ── Step E: Asymmetric Antagonistic Scaling Curves (graded blend) ──
    // Ω_win compresses point yields heavily at high ratings (making climbing tough).
    // Ω_loss minimizes deductions at low ratings but scales up heavily at high levels.
    // Partial credit linearly blends the win-yield and loss-yield vectors, so a
    // half-correct multi-select now lands BETWEEN the poles instead of counting
    // as a total loss — the rating signal finally matches JEE marking.
    const omegaWin = 2 / (1 + Math.pow(10, (E_s - 1200) / 800));
    const omegaLoss = 2 / (1 + Math.pow(10, (1200 - E_s) / 800));
    const winYield = omegaWin * (1 - E_score);
    const lossYield = omegaLoss * (0 - E_score);
    let rawDelta = K_system * (sBlend * winYield + (1 - sBlend) * lossYield);
    rawDelta *= fastDampL * confMultL;

    // ── Re-solve Decay → CONTINUOUS retrievability gate (Memory Kernel v2).
    // The flat 0.25× step is superseded by the psychology it approximated:
    // solving an item you were about to forget (low R at solve time) proves
    // real strength and earns near-full credit; re-solving one you reviewed
    // yesterday earns ~0.15×. Losses always stand at full weight.
    const _gateL = _retrievabilityGate(questionObj);
    if (_gateL.scale < 1 && rawDelta > 0) {
        rawDelta *= _gateL.scale;
    }
    result.rAtSolve = _gateL.r;

    // ── Asymmetric Rating Disparity Filter ──
    // Prevents an advanced rating from point-farming elementary lower-tier content.
    const ratingSpread = E_s - Q_Elo;
    if (ratingSpread > 400) {
        if (S === 1) {
            rawDelta = Math.min(rawDelta, 0.2); // Hard point ceiling on mismatched wins
        } else {
            rawDelta = rawDelta * 2.0; // Double-penalty liquidation event for casual drops
        }
    }

    const oldE_s = E_s;
    // Practice-mode multiplier: Hardcore win = 1.8×, loss = 0.6× sympathy;
    // Flow = 1.0× passthrough. Apply BEFORE the newE_s mutation so the
    // user-visible delta matches the badge exactly.
    // GATED per-solve (see _activeModeForQuestion): matrix/SR-drawer reviews
    // of uncalibrated questions settle at standard rates even mid-mode.
    const _legacyMode = _activeModeForQuestion(questionObj);
    const _legacyModeCfg = MODE_TUNING[_legacyMode] || MODE_TUNING.standard;
    {
        const isWin = (S === 1);
        const m = isWin ? (_legacyModeCfg.winsMultiplier || 1) : (_legacyModeCfg.lossMultiplier || 1);
        rawDelta = Math.round(rawDelta * m);
    }

    let newE_s = Math.max(0, E_s + rawDelta);

    // ── CNS Load: stepped yield multiplier on POSITIVE subject ELO gain only (legacy R_perf path) ──
    {
        const _cnsLegacy = CNSLoad.computeCnsLoad(safeSubject, studySecs);
        const _cnsLgMult = _cnsLegacy.multiplier;
        if (_cnsLgMult < 1.0 && rawDelta > 0) {
            const _cnsLgDelta = Math.round(rawDelta * _cnsLgMult);
            newE_s = Math.max(0, E_s + _cnsLgDelta);
        }
        result.cnsLoad = _cnsLegacy.cnsLoad;
        result.cnsMultiplier = _cnsLegacy.multiplier;
        result.cnsBadge = _cnsLegacy.badge;
        result.cnsLabel = _cnsLegacy.label;
        result.cnsTauCap = _cnsLegacy.tauCap;
    }

    if (newE_s > 2999.99) newE_s = 2999.99;
    AppState.elo[safeSubject] = newE_s;
    AppState.eloUpdatedAt = Date.now(); // LWW clock for cloud merge
    _shrinkRdAfterSolve(safeSubject);

    // ── Fixed Question Retro-Mutation Loop ──
    // FIXED: Changed learning scale from 20 down to an elegant fractional 0.05 convergence 
    // coefficient to completely eliminate numerical hyper-inflation crashes.
    const oldQ = Q_Elo;
    let newQ = Math.max(0, Q_Elo + 0.05 * (R_perf - Q_Elo));

    // Anomaly evaluation boundaries
    const chapterAvg = _getChapterAvgElo(safeSubject, questionObj ? questionObj.chapter : null);
    let isAnomaly = false;
    if (Math.abs(newQ - chapterAvg) > 600) {
        isAnomaly = true;
    }
    if (questionObj) {
        questionObj.qElo = (typeof newQ === 'number' && isFinite(newQ)) ? Math.max(0, newQ) : 1200;   // never persist NaN
        if (isAnomaly) questionObj.isAnomaly = true;

        // ── NEW (pre-ELO schema): solve-count + learned-source transition ──
        // Increment solveCount on every legacy-path solve. After
        // CALIBRATED_SOLVE_THRESHOLD solves, the fast-path delta branch
        // takes over and the legacy R_perf warmup is retired. Also flip
        // qEloSource to 'learned' once we've recorded the first solve.
        questionObj.solveCount = (questionObj.solveCount || 0) + 1;
        questionObj.lastSolvedAt = new Date().toISOString();
        if (questionObj.qEloSource !== 'gem-stamped') {
            questionObj.qEloSource = 'learned';
        }

        // ── Memory Kernel v2 commit (runs BEFORE the review stamp so the
        // update sees the true pre-review Δt and rewards low-R recalls). ──
        try {
            updateMemoryOnReview(questionObj, {
                correct: S >= 0.999,
                performanceQ: _proxyPerformanceQ(S_in, tauRaw),
            });
        } catch (_) { /* memory telemetry never blocks scoring */ }

        // ── Biological Memory Construct: permanent field attachment ──
        // When an execution frame resolves, stamp the question with the exact
        // current timestamp so subsequent `_getChapterHealth` reads compute a
        // continuous Δt instead of falling back to JIT hydration. This is the
        // write-side counterpart to the JIT read-side hydration — it
        // transitions the object seamlessly into the updated schema without a
        // destructive global migration on boot.
        questionObj.lastReviewedAt = new Date().toISOString();

        // Adjust the structural stability coefficient (easeFactor) according to
        // the performance outflux. Success reinforces stability (slower future
        // decay); failure erodes it (accelerated subsequent decay cycles).
        // The clamp keeps the value within the [1.3, 3.0] SR-safe band.
        //
        // NOTE — flow composition with the SR drawer:
        //   • app.js `practiceSubmit` flow (standard practice modal): this
        //     adjustment is the authoritative easeFactor mutation and persists.
        //   • matrix.js `_applyResult` → `submitPracticeLog` flow: this runs
        //     at the moment of truth, then `computeSR()` later reads the
        //     adjusted value as its input and produces the SM-2 scheduled
        //     easeFactor. `lastReviewedAt` (untouched by computeSR) always
        //     persists in both flows.
        if (S === 1) {
            questionObj.easeFactor = Math.min(3.0, (questionObj.easeFactor || 2.5) + 0.15);
        } else {
            questionObj.easeFactor = Math.max(1.3, (questionObj.easeFactor || 2.5) - 0.2);
        }
        // No srUpdatedAt stamp here either (see above): schedule/history are
        // written by the SR drawer, which stamps on commit.
    }

    // ── Step F: Master Global Meta-MMR Sync ──
    const oldGlobal = AppState.elo.global || 1200;
    const eP = AppState.elo.physics || 1200;
    const eC = AppState.elo.chemistry || 1200;
    const eM = AppState.elo.maths || 1200;
    const newGlobal = _computeGlobalMetaMMR(eP, eC, eM);
    AppState.elo.global = newGlobal;
    AppState.eloUpdatedAt = Date.now(); // LWW clock for cloud merge

    const oldTier = getRankTierDetails(oldE_s);
    const newTier = getRankTierDetails(newE_s);

    result.deltaSubject = newE_s - oldE_s;
    result.deltaGlobal = newGlobal - oldGlobal;
    result.newSubjectElo = newE_s;
    result.newGlobalElo = newGlobal;
    result.newQElo = newQ;
    result.oldQElo = oldQ;
    result.tierChanged = oldTier.name !== newTier.name;
    result.oldTier = oldTier.badge;
    result.newTier = newTier.badge;
    result.isAnomaly = isAnomaly;

    // ── CNS Load: log this solve into rolling accuracy/τ windows ──
    try {
        // scoreOutcome arrives as 1/0 from every caller — comparing it to the string
// 'correct' was ALWAYS false, so CNS telemetry logged every solve as incorrect
// (accuracy-collapse component dead, anti-cheat veto trivially satisfied).
        CNSLoad.logSolve(safeSubject, S_in >= 0.999, actualTime || 0, T_avg);
        _updateBioGuardBeacon();
    } catch (_) { /* never block ELO migration */ }

    // Chapter ability vector + closing uncertainty telemetry.
    result.thetaC = _updateChapterTheta(safeSubject, questionObj ? questionObj.chapter : null, S_in);
    result.rdAfter = _rdForSubject(safeSubject);
    result.kEffUsed = _kEff(safeSubject, base.K);

    return result;
}

// ── Calibration Report (slim header strip) ────────────────────────────────
// Rolling metacognitive honesty readout over the last 60 confidence-tagged
// solves: stated certainty vs actual accuracy, Brier score, and a verdict —
// rendered as ONE compact always-visible line in the header (the old full
// dashboard card was removed). Calibration — saying "sure" ONLY when you are
// actually right — is the highest-leverage exam-day skill this app can train.
function _renderCalibrationReport() {
    const el = document.getElementById('calibration-report');
    if (!el) return;
    try { _ensureEloV2State(); } catch (_) {}
    const rawLog = Array.isArray(AppState.calibrationLog) ? AppState.calibrationLog : [];
    const log = rawLog.filter(c => c && isFinite(Number(c.p)) && isFinite(Number(c.s)));
    if (log.length < 5) {
        el.innerHTML =
            '<span class="calib-kicker">CALIBRATION</span>' +
            '<span class="calib-warmup">Tap your confidence in the Error Matrix before confirming; the honesty readout unlocks after ~5 graded solves.</span>';
        return;
    }
    const recent = log.slice(-60);
    const n = recent.length;
    const acc = recent.reduce((a, c) => a + Number(c.s), 0) / n;
    const avgP = recent.reduce((a, c) => a + Number(c.p), 0) / n;
    const brier = recent.reduce((a, c) => a + Math.pow(Number(c.p) - Number(c.s), 2), 0) / n;
    const gap = avgP - acc;   // >0 overconfident · <0 underconfident
    const verdict = (gap > 0.08)
        ? { txt: 'OVERCONFIDENT', tone: 'bad', note: 'You say sure when you are not — discount first instincts.' }
        : (gap < -0.08)
            ? { txt: 'UNDERCONFIDENT', tone: 'warn', note: 'You know more than you admit — commit faster.' }
            : { txt: 'CALIBRATED', tone: 'good', note: 'Certainty matches reality — exam-ready trait.' };
    const brierTone = brier <= 0.15 ? 'good' : (brier <= 0.25 ? 'warn' : 'bad');
    const meterW = Math.min(50, Math.abs(gap) * 250);
    el.title = 'Calibration Report · rolling last ' + n + ' graded solves · ' + verdict.note;
    el.innerHTML =
        '<span class="calib-kicker">CALIBRATION</span>' +
        '<span class="calib-metric"><b class="sig-' + brierTone + '">' + brier.toFixed(3) + '</b><i>BRIER·' + n + '</i></span>' +
        '<span class="calib-sep"></span>' +
        '<span class="calib-metric"><b class="sig-info">' + Math.round(acc * 100) + '%</b><i>ACTUAL</i></span>' +
        '<span class="calib-meter" aria-hidden="true">' +
        '<span class="calib-meter-fill sig-' + brierTone + '" style="width:' + meterW + '%; ' + (gap >= 0 ? 'left:50%;' : 'right:50%;') + '"></span>' +
        '</span>' +
        '<span class="calib-metric"><b class="sig-info">' + Math.round(avgP * 100) + '%</b><i>CLAIMED</i></span>' +
        '<span class="calib-verdict sig-chip ' + verdict.tone + '">' + verdict.txt + '</span>';
}
window.renderCalibrationReport = _renderCalibrationReport;

// ── Front-End Interface Hydration ──────────────────────────────────────────

/** User ELO UI retired: keep surface clean and remove stale row if present. */
function _renderGlobalMmrRow() {
    const row = document.getElementById('global-mmr-row');
    if (row && row.parentNode) row.parentNode.removeChild(row);
    try { _updateExamCountdownChip(); } catch (_) {}
}

// ── JEE Advanced AIR projection popup ──────────────────────────────────────
// Small square popover that opens when the user clicks their Global ELO badge
// in the sidebar (near the profile + name). Equates the Cognitive MMR rating
// to a projected JEE Advanced All-India Rank using the log-linear model
// derived from the Elo engine (σ=400 logistic, baseline 1200, cap 3000):
//
//   AIR_adv  = 10 ^ (8.00 − 0.00214 × GlobalElo)
//   AIR_main = 10 ^ (8.61 − 0.00236 × GlobalElo)
//
// Anchored at Elo 1200 ≈ AIR 6,00,000 (median aspirant) and Elo 2800 ≈ AIR 100
// (top of the grind). Each +400 Elo = 10× lower expected error rate.

const JEE_ADV_CANDIDATES = 250000;
const JEE_MAIN_CANDIDATES = 1200000;

function _computeJeeAdvAir(globalElo) {
    const e = Math.max(0, Math.min(3000, Number(globalElo) || 0));
    return Math.pow(10, 8.00 - 0.00214 * e);
}

function _computeJeeMainAir(globalElo) {
    const e = Math.max(0, Math.min(3000, Number(globalElo) || 0));
    return Math.pow(10, 8.61 - 0.00236 * e);
}

function _formatAir(air) {
    if (!isFinite(air) || air <= 0) return '—';
    if (air < 100) return 'Top ' + Math.max(1, Math.round(air));
    return '~' + Math.round(air).toLocaleString('en-IN');
}

function _formatPercentile(air, candidates) {
    if (!isFinite(air) || air <= 0 || candidates <= 0) return '—';
    const topPct = (air / candidates) * 100;
    if (topPct >= 0.01) return 'Top ' + topPct.toFixed(2) + '%';
    const percentile = (1 - air / candidates) * 100;
    return percentile.toFixed(2) + ' %ile';
}

/**
 * Average rating deviation across subjects → the honest uncertainty of the
 * rank projection. A young/stale profile gets a wide cone and a stabilization
 * note instead of a deceptively precise single number.
 */
function _effectiveGlobalRd() {
    try {
        _ensureEloV2State();
        const subjects = ['physics', 'chemistry', 'maths'];
        const vals = subjects.map(s => {
            const v = Number(AppState.elo.rd && AppState.elo.rd[s]);
            return (isFinite(v) && v > 0) ? v : RD_TUNING.START;
        });
        return Math.round(vals.reduce((a, c) => a + c, 0) / vals.length);
    } catch (_) { return RD_TUNING.START; }
}

function _rdStabilizationNote(effRd) {
    if (effRd >= 200) return 'Early estimate — solve to stabilize';
    if (effRd >= 90) return 'Firming up with every solve';
    return 'Calibrated estimate';
}

function _examCountdownText() {
    try {
        if (!AppState.examDate) return null;
        const t = new Date(AppState.examDate).getTime();
        if (isNaN(t)) return null;
        const days = Math.ceil((t - Date.now()) / 86400000);
        // "134d to exam" — the long form wrapped inside the sidebar's profile
        // chip and got clipped to "134 da" at the bar edge.
        if (days > 0) return days + 'd to exam';
        if (days === 0) return 'EXAM DAY';
        return 'exam done — reset target?';
    } catch (_) { return null; }
}

/** Build (or refresh) the inner content of the AIR popup for a given elo. */
function _airPopupInnerHtml(globalElo) {
    const tier = getRankTierDetails(globalElo);
    const advAir = _computeJeeAdvAir(globalElo);
    const mainAir = _computeJeeMainAir(globalElo);
    const advPct = _formatPercentile(advAir, JEE_ADV_CANDIDATES);
    const mainPct = _formatPercentile(mainAir, JEE_MAIN_CANDIDATES);
    const isLow = advAir >= JEE_ADV_CANDIDATES; // wouldn't clear Advanced cutoff

    // ── Uncertainty cone: project ±effRd through the same log-linear model. ──
    const effRd = _effectiveGlobalRd();
    const eloHi = Math.min(3000, globalElo + effRd);   // optimistic rating
    const eloLo = Math.max(0, globalElo - effRd);      // pessimistic rating
    const airBest = _computeJeeAdvAir(eloHi);          // smaller number = better
    const airWorst = _computeJeeAdvAir(eloLo);
    const showCone = effRd >= 25 && !isLow;

    // Sub-100 gap decomposition anchor: Elo ≈2800 ⇔ AIR ≈100.
    const gapToTop100 = Math.max(0, Math.ceil(2800 - globalElo));
    const examTxt = _examCountdownText();
    const examVal = AppState.examDate || '';

    return `
        <div class="air-pop-head">
            <span class="air-pop-title">🎯 JEE Advanced</span>
            <button class="air-pop-close" type="button" aria-label="Close">✕</button>
        </div>
        <div class="air-pop-body">
            <div class="air-pop-air ${isLow ? 'air-low' : ''}">${_formatAir(advAir)}</div>
            <div class="air-pop-air-label">Predicted AIR</div>
            <div class="air-pop-pct">${isLow ? 'Below cutoff — keep grinding' : advPct}</div>
            ${showCone ? `<div style="margin-top:6px; font-size:10px; color:#8aa0c8;">range ~${_formatAir(Math.min(airBest, airWorst))} – ${_formatAir(Math.max(airBest, airWorst))} · ±${effRd} rd</div>` : ''}
            ${showCone ? `<div style="font-size:9.5px; color:#5d6f96;">${_rdStabilizationNote(effRd)}</div>` : ''}
        </div>
        <div class="air-pop-divider"></div>
        <div class="air-pop-secondary">
            <div class="air-pop-sec-row">
                <span class="air-pop-sec-label">JEE Main</span>
                <span class="air-pop-sec-val">${_formatAir(mainAir)}</span>
            </div>
            <div class="air-pop-sec-row">
                <span class="air-pop-sec-label">Main %ile</span>
                <span class="air-pop-sec-val">${_formatPercentile(mainAir, JEE_MAIN_CANDIDATES)}</span>
            </div>
            <div class="air-pop-sec-row">
                <span class="air-pop-sec-label">Top-100 gap</span>
                <span class="air-pop-sec-val" style="${gapToTop100 === 0 ? 'color:#22c55e;' : ''}">${gapToTop100 === 0 ? 'ZONE REACHED' : '-' + gapToTop100 + ' Elo'}</span>
            </div>
            <div class="air-pop-sec-row" style="align-items:center;">
                <span class="air-pop-sec-label">Exam date</span>
                <input type="date" class="air-pop-date-input" value="${escapeHtml(examVal)}" onchange="window._setExamDate(this.value)"
                       style="background:rgba(255,255,255,0.06); border:1px solid rgba(168,85,247,0.3); border-radius:6px; color:#e4e4e7; font-size:10px; padding:2px 4px; font-family:inherit;">
            </div>
            ${examTxt ? `<div class="air-pop-sec-row"><span class="air-pop-sec-label">Countdown</span><span class="air-pop-sec-val">${escapeHtml(examTxt)}</span></div>` : ''}
        </div>
        <div class="air-pop-foot">
            <span class="air-pop-tier">${_tierIconMarkup(tier)} ${tier.name}</span>
            <span class="air-pop-elo">${Math.round(globalElo)} Global</span>
        </div>`;
}

/** Persist the exam date and refresh every exam-aware surface. */
window._setExamDate = function (value) {
    try {
        const v = (typeof value === 'string') ? value.trim() : '';
        AppState.examDate = (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v).getTime())) ? v : null;
        saveAllAsync().catch(() => {});
    } catch (_) {}
    _refreshAirPopupIfOpen(AppState.elo.global || 1200);
    try { _updateExamCountdownChip(); } catch (_) {}
};

// ── Exam countdown chip in the sidebar (next to the Global MMR badge) ──────
function _updateExamCountdownChip() {
    const profile = document.querySelector('.user-profile');
    if (!profile) return;
    let chip = document.getElementById('exam-countdown-chip');
    const txt = _examCountdownText();
    if (!txt) { if (chip && chip.parentNode) chip.remove(); return; }
    if (!chip) {
        chip = document.createElement('div');
        chip.id = 'exam-countdown-chip';
        profile.appendChild(chip);
    }
    const urgent = /^(d|[12]d|EXAM)/.test(txt) && txt !== 'exam done — reset target?' && parseInt(txt, 10) <= 30;
    chip.textContent = '⏳ ' + txt;
    chip.style.cssText =
        'margin-top:6px; text-align:center; font-size:10.5px; letter-spacing:.4px; padding:3px 8px;' +
        'border-radius:999px; font-family:\'Space Grotesk\',monospace; font-weight:700;' +
        (urgent
            ? 'color:#fda4af; background:rgba(244,63,94,0.12); border:1px solid rgba(244,63,94,0.35);'
            : 'color:#c4b5fd; background:rgba(168,85,247,0.10); border:1px solid rgba(168,85,247,0.3);');
}

/** Open the small square AIR popup, anchored near the clicked badge. */
let _airPopupAnchorEl = null;
function _airViewportSize() {
    try {
        if (window.visualViewport && isFinite(window.visualViewport.width) && isFinite(window.visualViewport.height)) {
            return { w: window.visualViewport.width, h: window.visualViewport.height };
        }
    } catch (_) {}
    return { w: window.innerWidth, h: window.innerHeight };
}
/** Clamp the popup fully on-screen; re-runnable after content/resize/scroll. */
function _positionAirPopup(pop, anchorEl) {
    if (!pop) return;
    const gap = 8;
    const { w: vw, h: vh } = _airViewportSize();
    const popRect = pop.getBoundingClientRect();
    const popW = pop.offsetWidth || popRect.width || 224;
    const popH = pop.offsetHeight || popRect.height || 224;
    let rect = null;
    try { rect = anchorEl ? anchorEl.getBoundingClientRect() : null; } catch (_) { rect = null; }
    const anchorHidden = !rect || (rect.width === 0 && rect.height === 0 && rect.left === 0 && rect.top === 0);
    let left, top;
    if (anchorHidden) {
        // Sidebar badge hidden (collapsed/mobile) — pin visibly top-centered.
        left = Math.max(12, (vw - popW) / 2);
        top = 12;
    } else {
        left = rect.left;
        top = rect.bottom + gap;
        // If it overflows the bottom, flip it above the badge
        if (top + popH > vh - 12) {
            top = rect.top - popH - gap;
        }
    }
    // Clamp fully on-screen (small viewport: pin to 12, CSS max-* + scroll handles the rest)
    const maxLeft = vw - popW - 12;
    const maxTop = vh - popH - 12;
    left = (maxLeft < 12) ? 12 : Math.max(12, Math.min(left, maxLeft));
    top = (maxTop < 12) ? 12 : Math.max(12, Math.min(top, maxTop));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
}
function _repositionAirPopupOnViewportChange() {
    const pop = document.getElementById('air-popup');
    if (pop) _positionAirPopup(pop, _airPopupAnchorEl);
}
function _attachAirPopupReposition() {
    window.addEventListener('resize', _repositionAirPopupOnViewportChange);
    window.addEventListener('orientationchange', _repositionAirPopupOnViewportChange);
    document.addEventListener('scroll', _repositionAirPopupOnViewportChange, true);
    try {
        if (window.visualViewport) window.visualViewport.addEventListener('resize', _repositionAirPopupOnViewportChange);
    } catch (_) {}
}
function _detachAirPopupReposition() {
    window.removeEventListener('resize', _repositionAirPopupOnViewportChange);
    window.removeEventListener('orientationchange', _repositionAirPopupOnViewportChange);
    document.removeEventListener('scroll', _repositionAirPopupOnViewportChange, true);
    try {
        if (window.visualViewport) window.visualViewport.removeEventListener('resize', _repositionAirPopupOnViewportChange);
    } catch (_) {}
}
function _openAirPopup(globalElo, anchorEl) {
    // If already open, just close it (toggle behaviour).
    const existing = document.getElementById('air-popup');
    if (existing) { _closeAirPopup(); return; }

    _injectAirPopupStyles();

    const pop = document.createElement('div');
    pop.id = 'air-popup';
    pop.className = 'air-popup';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Predicted JEE Advanced AIR');
    pop.innerHTML = _airPopupInnerHtml(globalElo);
    document.body.appendChild(pop);

    // ── Smart positioning: place the square just below the badge, aligned to
    // the badge's left edge. Flip above / clamp to viewport if it would clip.
    _airPopupAnchorEl = anchorEl || null;
    _positionAirPopup(pop, _airPopupAnchorEl);
    _attachAirPopupReposition();

    // Entrance animation
    requestAnimationFrame(() => { pop.classList.add('air-pop-visible'); });

    // ── Wire dismiss handlers (close button, outside click, Esc) ──
    pop.querySelector('.air-pop-close').addEventListener('click', _closeAirPopup);
    // Defer the outside-click listener so the opening click doesn't close it
    setTimeout(() => {
        document.addEventListener('click', _airPopupOutsideClick, true);
    }, 0);
    document.addEventListener('keydown', _airPopupEsc);
}

function _closeAirPopup() {
    const pop = document.getElementById('air-popup');
    if (!pop) return;
    _airPopupAnchorEl = null;
    _detachAirPopupReposition();
    pop.classList.remove('air-pop-visible');
    setTimeout(() => { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); }, 180);
    document.removeEventListener('click', _airPopupOutsideClick, true);
    document.removeEventListener('keydown', _airPopupEsc);
}

function _airPopupOutsideClick(e) {
    const pop = document.getElementById('air-popup');
    if (pop && !pop.contains(e.target)) _closeAirPopup();
}

function _airPopupEsc(e) {
    if (e.key === 'Escape') _closeAirPopup();
}

/** If the popup is open, refresh its numbers with the latest elo. */
function _refreshAirPopupIfOpen(globalElo) {
    const pop = document.getElementById('air-popup');
    if (!pop) return;
    pop.innerHTML = _airPopupInnerHtml(globalElo);
    // Re-wire the close button after innerHTML refresh
    const cb = pop.querySelector('.air-pop-close');
    if (cb) cb.addEventListener('click', _closeAirPopup);
    // Content height may have grown (cone/countdown rows) — re-clamp on-screen.
    _positionAirPopup(pop, _airPopupAnchorEl);
}

// ── One-time CSS injection for the AIR popup + badge hover ──
function _injectAirPopupStyles() {
    if (document.getElementById('air-popup-styles')) return;
    const style = document.createElement('style');
    style.id = 'air-popup-styles';
    style.textContent = `
        .global-mmr-row { transition: transform 0.15s ease; }
        .global-mmr-row:hover { transform: scale(1.04); }
        .global-mmr-row:hover .mmr-tier-badge {
            box-shadow: 0 0 14px rgba(168,85,247,0.35);
            border-color: rgba(168,85,247,0.5);
        }
        .air-popup {
            position: fixed; z-index: 99999;
            width: 224px; min-height: 224px;
            max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px);
            overflow-y: auto; overflow-x: hidden; box-sizing: border-box;
            overscroll-behavior: contain;
            background: linear-gradient(160deg, #18181b 0%, #12121a 100%);
            border: 1px solid rgba(168,85,247,0.35);
            border-radius: 16px;
            box-shadow: 0 16px 48px rgba(0,0,0,0.6), 0 0 24px rgba(168,85,247,0.15);
            padding: 14px 16px;
            font-family: 'Space Grotesk', system-ui, sans-serif;
            color: #e4e4e7;
            opacity: 0; transform: scale(0.85) translateY(-6px);
            transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.34,1.56,0.64,1);
            pointer-events: none;
        }
        .air-popup.air-pop-visible {
            opacity: 1; transform: scale(1) translateY(0); pointer-events: auto;
        }
        .air-pop-head {
            display: flex; align-items: center; justify-content: space-between;
            margin-bottom: 8px;
        }
        .air-pop-title {
            font-size: 13px; font-weight: 700; color: #c4b5fd; letter-spacing: 0.3px;
        }
        .air-pop-close {
            background: none; border: none; color: #71717a;
            font-size: 14px; cursor: pointer; padding: 2px 6px; border-radius: 6px;
            line-height: 1;
        }
        .air-pop-close:hover { color: #f87171; background: rgba(248,113,113,0.1); }
        .air-pop-body { text-align: center; padding: 4px 0 8px; }
        .air-pop-air {
            font-size: 34px; font-weight: 800; color: #4ade80;
            line-height: 1.1; letter-spacing: -0.5px;
            text-shadow: 0 0 18px rgba(74,222,128,0.3);
            overflow-wrap: anywhere; word-break: break-word;
        }
        .air-pop-air.air-low { color: #f87171; text-shadow: 0 0 18px rgba(248,113,113,0.3); }
        .air-pop-air-label {
            font-size: 11px; color: #a1a1aa; text-transform: uppercase;
            letter-spacing: 1.2px; margin-top: 2px;
        }
        .air-pop-pct {
            font-size: 12px; color: #a1a1aa; margin-top: 6px;
        }
        .air-pop-divider {
            height: 1px; background: rgba(255,255,255,0.08); margin: 8px 0;
        }
        .air-pop-secondary { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        .air-pop-sec-row {
            display: flex; justify-content: space-between; align-items: center;
            gap: 8px; min-width: 0;
            font-size: 12px;
        }
        .air-pop-sec-label { color: #71717a; flex: none; }
        .air-pop-sec-val { color: #d4d4d8; font-weight: 600; min-width: 0; text-align: right; overflow-wrap: anywhere; }
        .air-pop-date-input { min-width: 0; max-width: 100%; flex: 1 1 auto; }
        .air-pop-foot {
            display: flex; justify-content: space-between; align-items: center;
            gap: 8px;
            margin-top: 10px; padding-top: 8px;
            border-top: 1px solid rgba(255,255,255,0.06);
        }
        .air-pop-tier { font-size: 11px; color: #c4b5fd; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .air-pop-elo { font-size: 11px; color: #71717a; font-weight: 600; flex: none; }
    `;
    document.head.appendChild(style);
}

window._openAirPopup = _openAirPopup;
window._closeAirPopup = _closeAirPopup;

/** User ELO monitors retired: keep no-op for cross-module callers. */
function _renderSubjectEloMonitor() {}

/** User ELO matrix UI retired: clear any residual ELO rows. */
function renderEloMatrix() {
    _renderGlobalMmrRow();
}

// ── One-time CSS injection for ELO shift chips (content + header) ──
(function _injectEloShiftChipStyles() {
    if (document.getElementById('elo-shift-chip-styles')) return;
    const style = document.createElement('style');
    style.id = 'elo-shift-chip-styles';
    style.textContent = `
        .elo-shift-chip {
            display: inline-flex; align-items: center; gap: 8px;
            padding: 8px 16px; border-radius: 10px; margin-top: 12px;
            font-family: 'Space Grotesk', monospace; font-size: 14px;
            font-weight: 700; animation: eloChipPop 0.4s cubic-bezier(0.34,1.56,0.64,1);
        }
        .elo-shift-chip.elo-up {
            background: rgba(34,197,94,0.15); color: #4ade80;
            border: 1px solid rgba(34,197,94,0.3);
        }
        .elo-shift-chip.elo-down {
            background: rgba(248,113,113,0.15); color: #f87171;
            border: 1px solid rgba(248,113,113,0.3);
        }
        .elo-shift-chip .elo-shift-delta { font-size: 18px; }
        .elo-shift-chip .elo-shift-label { opacity: 0.8; font-size: 12px; }
        .elo-shift-chip .elo-shift-tier { opacity: 0.7; font-size: 12px; }
        .elo-header-slot {
            display: flex; align-items: center; min-width: 0;
        }
        .elo-header-chip {
            display: inline-flex; align-items: center; gap: 6px;
            padding: 4px 10px; border-radius: 8px;
            font-family: 'Space Grotesk', monospace; font-size: 13px;
            font-weight: 700; white-space: nowrap;
            animation: eloChipPop 0.4s cubic-bezier(0.34,1.56,0.64,1);
        }
        .elo-header-chip.elo-up {
            background: rgba(34,197,94,0.18); color: #4ade80;
            border: 1px solid rgba(34,197,94,0.35);
            box-shadow: 0 0 12px rgba(34,197,94,0.25);
        }
        .elo-header-chip.elo-down {
            background: rgba(248,113,113,0.18); color: #f87171;
            border: 1px solid rgba(248,113,113,0.35);
            box-shadow: 0 0 12px rgba(248,113,113,0.25);
        }
        .elo-header-chip .elo-shift-delta { font-size: 15px; }
        .elo-header-chip .elo-shift-tier { opacity: 0.75; font-size: 11px; }
        .elo-shift-chip .elo-shift-time,
        .elo-header-chip .elo-shift-time {
            margin-left: 6px; padding: 2px 7px; border-radius: 6px;
            font-size: 11px; letter-spacing: 0.04em; font-weight: 600;
            vertical-align: middle; background: rgba(255,255,255,0.06);
            border: 1px solid rgba(255,255,255,0.10);
            display: inline-block; white-space: nowrap;
        }
        .elo-shift-chip .elo-shift-time.time-fast,
        .elo-header-chip .elo-shift-time.time-fast {
            color: #7CFFB2;
            background: rgba(124,255,178,0.14);
            border: 1px solid rgba(124,255,178,0.45);
            box-shadow: 0 0 6px rgba(124,255,178,0.35);
        }
        .elo-shift-chip .elo-shift-time.time-slow,
        .elo-header-chip .elo-shift-time.time-slow {
            color: #FF8585;
            background: rgba(255,133,133,0.14);
            border: 1px solid rgba(255,133,133,0.45);
            box-shadow: 0 0 6px rgba(255,133,133,0.35);
        }
        .elo-shift-chip .elo-shift-time.time-mode,
        .elo-header-chip .elo-shift-time.time-mode {
            color: #E0CFFF;
            background: rgba(160,120,255,0.16);
            border: 1px solid rgba(160,120,255,0.50);
            letter-spacing: 0.06em;
        }
        @keyframes eloChipPop {
            0% { transform: scale(0.5); opacity: 0; }
            60% { transform: scale(1.15); }
            100% { transform: scale(1); opacity: 1; }
        }
    `;
    document.head.appendChild(style);
})();

/**
 * Inject an animated Elo shift chip into the practice results banner
 * AND the practice header bar (next to streak visualizer).
 * Fires burstEmojis() + playSuperSound() when a ranking tier transition
 * occurs during this practice frame.
 */
function injectEloShiftChip(eloResult, options = {}) {
    if (!eloResult) return;
    if (AppState.currentPracticeIndex != null) {
        AppState._pqEloByIdx = AppState._pqEloByIdx || {};
        AppState._pqEloByIdx[AppState.currentPracticeIndex] = eloResult;
    }
    const headerSlot = document.getElementById('elo-header-slot')
                   || document.getElementById('sr-elo-header-slot');
    if (headerSlot) headerSlot.innerHTML = '';
    try { _pqRenderDiag(); } catch (_) {}
}

/** Default qElo for a newly-created question = chapter running average, else 1200. */
function _computeDefaultQEloForCurrentChapter() {
    try {
        const subject = AppState.currentSubject;
        const chapter = AppState.currentChapter;
        const qs = AppState.questionBank.filter(q =>
            q.subject === subject && (Array.isArray(AppState.currentChapterSelection) && AppState.currentChapterSelection.length
            ? AppState.currentChapterSelection.some(ch => _chaptersMatch(q.chapter, ch))
            : _chaptersMatch(q.chapter, chapter)) && !q.isAnomaly
        );
        if (qs.length === 0) return 1200;
        const sum = qs.reduce((acc, q) => acc + _safeQElo(q), 0);
        return Math.round(sum / qs.length);
    } catch (_) {
        return 1200;
    }
}

// Expose the Elo engine surface for cross-module / debug access.
// _getChapterHealth is also exposed so matrix.js's submitPracticeLog() can
// resolve the active card's chapter stability health for the migration call
// without importing app.js (which would create a circular module dependency
// — app.js already imports matrix.js).
window.getRankTierDetails = getRankTierDetails;
window.calculateEloMigration = calculateEloMigration;
window.renderEloMatrix = renderEloMatrix;
window.injectEloShiftChip = injectEloShiftChip;
window._getChapterHealth = _getChapterHealth;

/**
 * Reveal + self-report flow shared by text/subjective questions and any
 * numeric question whose stored answer can't be parsed (ungradeable).
 */
function _enterSelfReportFlow(userSelectedOption) {
    _pqCaptureAttemptSnapshot(AppState.currentQ, AppState.currentPracticeIndex, userSelectedOption == null ? null : userSelectedOption);
    // ── Freeze the timer NOW — the time spent deciding correct/wrong after
    //    seeing the answer should NOT inflate the ELO temporal divergence calc.
    AppState._frozenTextQSeconds = AppState.practiceSeconds;
    AppState._frozenActiveSeconds = AppState.practiceActiveSeconds || 0;
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
    AppState.practiceSubmittedFlags[AppState.currentPracticeIndex] = true;
    AppState._pqPendingSelfReportByIdx = AppState._pqPendingSelfReportByIdx || {};
    AppState._pqPendingSelfReportByIdx[AppState.currentPracticeIndex] = true;
    AppState._pqRevealBypassedMcqByIdx = AppState._pqRevealBypassedMcqByIdx || {};
    AppState._pqRevealBypassedMcqByIdx[AppState.currentPracticeIndex] = Boolean(
        AppState.currentQ && AppState.currentQ.type === 'mcq' && (AppState.currentQ.options || []).length > 0
    );
    if (AppState.currentQ && typeof AppState.currentQ === 'object') {
        AppState.currentQ._hbRevealedPending = true;
    }
    AppState.currentQ.timeTaken = AppState._frozenTextQSeconds;
    // A reveal alone never marks the question — only the self-report does.
    // Reset 'wrong'/'error' to 'unsolved' so the re-render shows the neutral
    // "Answer revealed — were you right?" banner instead of "❌ Fumbled".
    // Preserve 'solved' ("✅ Clutched" banner is harmless on re-reveal).
    if (AppState.currentQ.status === 'wrong' || AppState.currentQ.status === 'error') {
        AppState.currentQ.status = 'unsolved';
    }
    // ── Biological Memory Construct: stamp the processing instant so the
    //    continuous Δt is well-defined even if the user closes the modal
    //    without self-reporting. The easeFactor is hydrated (not nudged)
    //    here because the success/failure outcome is not yet known — the
    //    nudge is applied later by calculateEloMigration once the user
    //    clicks "VERIFIED" / "FAILED" in addTextQuestionFollowUp().
    AppState.currentQ.lastReviewedAt = new Date().toISOString();
    if (typeof AppState.currentQ.easeFactor !== 'number' || !isFinite(AppState.currentQ.easeFactor)) {
        AppState.currentQ.easeFactor = 2.5;
    }
    // ⏱ Converge practice time into the daily/subjective study counters.
    // Runs exactly once — the flag above is already true, so the guard at
    // the top of practiceSubmit() blocks any re-entry from double-counting.
    _injectPracticeTimeIntoStudySecs();
    saveAllAsync().catch(console.error);
    renderPracticeQuestionModal();
    addTextQuestionFollowUp();
}

export function practiceSubmit() {
    if (AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) return;
    AppState._pqLastSubmitOutcome = null;

    let userAns = "";
    let isCorrect = false;
    // Graded score for the Elo engine — null ⇒ binary (isCorrect ? 1 : 0).
    // Only the multi-select branch computes a fractional JEE-style score.
    let gradedScore = null;
    let _pqSolvedDeltaApplied = 0;

    // ── Guard parity with renderPracticeQuestionModal: an 'mcq' question with
    //    NO options (e.g. legacy rows misclassified during ingestion) is
    //    rendered as a free-response question — so it must ALSO flow through
    //    the self-report path here. Without the options.length check, the
    //    submit button said "Reveal Answer" while practiceSubmit demanded a
    //    selection and blocked the reveal entirely. ──
    if (AppState.currentQ.type === 'mcq' && (AppState.currentQ.options || []).length > 0) {
        const isMulti = Array.isArray(AppState.currentQ.correctAnswer);

        if (isMulti) {
            const selectedOptions = Array.from(
                document.querySelectorAll('.mcq-option.selected')
            ).map(el => decodeOption(el.dataset.option));

            if (selectedOptions.length === 0) {
                _enterSelfReportFlow();
                return;
            }

            const selectedLetters = selectedOptions.map(opt => {
                const idx = AppState.currentQ.options.indexOf(opt);
                return idx >= 0 ? String.fromCharCode(65 + idx) : null;
            }).filter(Boolean);

            const correctSorted = resolveMcqCorrectLetters(AppState.currentQ).sort();
            const selectedSorted = selectedLetters.slice().sort();

            isCorrect = (
                selectedSorted.length === correctSorted.length &&
                selectedSorted.every((val, i) => val.toLowerCase() === correctSorted[i].toLowerCase())
            );

            // ── Partial-credit score (JEE Advanced multi-marking spirit):
            // each correctly chosen option earns an equal share of the item;
            // every wrong pick cancels one correct choice. Full match → 1.0,
            // half-right → 0.5-ish, any-wrong-heavy → 0. Status/counters stay
            // strictly full-match (a partial never marks the chapter solved).
            const _correctSet = new Set(correctSorted.map(v => String(v).toLowerCase()));
            const _hits = selectedLetters.filter(l => _correctSet.has(String(l).toLowerCase())).length;
            const _wrongs = selectedLetters.length - _hits;
            gradedScore = Math.max(0, (_hits - _wrongs) / Math.max(1, _correctSet.size));
            if (isCorrect) gradedScore = 1;

            userAns = selectedLetters.join(',');

        } else {
            if (!AppState.selectedMcq) {
                _enterSelfReportFlow();
                return;
            }

            const optIndex = AppState.currentQ.options.indexOf(AppState.selectedMcq);
            if (optIndex === -1) {
                alert("That's not a valid pick. Try again.");
                return;
            }

            userAns = String.fromCharCode(65 + optIndex);
            // Full-option-string answers ("B) \frac{I}{4}") resolve to their
            // leading letter so a correct pick is graded correctly instead of
            // being compared to the whole stored string and always failing.
            isCorrect = resolveMcqCorrectLetters(AppState.currentQ).includes(userAns);
        }

    } else if (AppState.currentQ.type === 'numeric') {
        const numVal = document.getElementById('numeric-answer-input')?.value;
        if (numVal === undefined || numVal === "") {
            alert("Type a number. This ain't multiple choice.");
            return;
        }
        const userNum = parseFloat(numVal);
        const correctNum = parseFloat(AppState.currentQ.correctAnswer);
        // Garbage input ("12..", "abc") parsed to NaN and compared FALSE —
        // graded as a wrong answer with a full Elo/streak penalty. Non-numeric
        // input is a formatting mistake, not a wrong answer: refuse to grade.
        if (!isFinite(userNum)) {
            alert("That's not a number I can read — check the format and try again.");
            return;
        }
        // A non-numeric stored correctAnswer makes every honest answer wrong:
        // treat the question as ungradeable and route into the self-report flow
        // (the old code fell through to the graded path and marked it WRONG).
        if (!isFinite(correctNum)) {
            alert("This question's stored answer isn't numeric — grade yourself below.");
            _enterSelfReportFlow(userNum.toString());
            return;
        }
        userAns = userNum.toString();
        isCorrect = Math.abs(userNum - correctNum) < 1e-6;

    } else {
        // ── Self-report flow: any non-MCQ, non-numeric question (text, subjective,
        //    or untyped) gets the reveal + self-report buttons instead of being
        //    auto-marked as incorrect.
        _enterSelfReportFlow();
        return;
    }

    const _idx = AppState.currentPracticeIndex;
    const _q = AppState.currentQ;
    const _blitz = AppState.chubbyBlitz;
    const _blitzMeta = _blitz && _blitz.questionMeta ? _blitz.questionMeta[_idx] : null;
    const rematchEntry = _blitz ? null : _pqIsActiveRematch(_q, _idx);

    AppState.practiceSubmittedFlags[_idx] = true;
    if (!rematchEntry) _q.timeTaken = AppState.practiceSeconds;
    _pqCaptureAttemptSnapshot(_q, _idx, userAns || null);
    // ⏱ Converge practice time into the daily/subjective study counters.
    // Runs exactly once — the flag above is already true, so the guard at
    // the top of practiceSubmit() blocks any re-entry from double-counting.
    _injectPracticeTimeIntoStudySecs();
    AppState._pqLastSubmitOutcome = { idx: _idx, isCorrect, isRematch: Boolean(rematchEntry) };

    if (rematchEntry) {
        AppState._pqRematchResultByIdx = AppState._pqRematchResultByIdx || {};
        AppState._pqRematchResultByIdx[_idx] = isCorrect ? 'passed' : 'failed';
        if (isCorrect) {
            _q.status = 'error';
            _q.stability = Math.max(Number(_q.stability) || 0.5, 1.8);
            _q.currentInterval = Math.max(Number(_q.currentInterval) || 0, 2);
            _q.nextReviewAt = new Date(Date.now() + 2 * 86400000).toISOString();
            _q.lastReviewedAt = new Date().toISOString();
            _q.srUpdatedAt = Date.now();
            try {
                const _rmRes = Heartbeat.recordProblemUnit(_q, 'solve', {
                    isRematchPass: true,
                    activeSecs: AppState.practiceActiveSeconds || 0,
                });
                _notifyHeartbeatFeedback(_rmRes, _q);
            } catch (_) {}
        } else {
            try { Heartbeat.recordFastWrongAttempt(_q, AppState.practiceActiveSeconds || 0); } catch (_) {}
            if (_q.id != null) _pqRematchFailedIds.add(String(_q.id));
            AppState._pqPriorPickByIdx = AppState._pqPriorPickByIdx || {};
            const _prior = rematchEntry.priorPick || _q.lastWrongPick || null;
            if (_prior) AppState._pqPriorPickByIdx[_idx] = _prior;
            if (userAns != null && String(userAns).trim() !== '') {
                _q.lastWrongPick = String(userAns).trim();
            }
            _q.status = 'error';
            _q.stability = 0.5;
            _q.lapses = (Number(_q.lapses) || 0) + 1;
            _q.lastReviewedAt = new Date().toISOString();
            _q.nextReviewAt = new Date(Date.now() + 0.5 * 86400000).toISOString();
            _q.srUpdatedAt = Date.now();
        }
        _pqSyncQuestionToBank(_q);
        try { _invalidateMatrixCtx(); } catch (_) {}
        saveAllAsync().catch(console.error);
        try { renderErrorMatrixFromBank(); } catch (_) {}
        try { renderChapterDecayGrid(); } catch (_) {}
        if (AppState.practiceTimer) {
            clearInterval(AppState.practiceTimer);
            AppState.practiceTimer = null;
        }
        renderPracticeQuestionModal();
        if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode) {
            _showModeContinueButton();
        } else {
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn && !AppState.bountyMode) {
                _pqSetContinueLabel(contBtn, false);
                contBtn.style.display = '';
            }
        }
        if (!isCorrect && !AppState.bountyMode) _pqArmFailBeat();
        return;
    }

    if (_blitz && _blitzMeta && _blitzMeta.wasVault) {
        let _eloResultVault = null;
        try {
            _eloResultVault = calculateEloMigration(
                _q.subject,
                AppState.practiceSeconds,
                (gradedScore != null && !isCorrect) ? gradedScore : (isCorrect ? 1 : 0),
                _getChapterHealth(_q.subject, _q.chapter),
                _q
            );
        } catch (_eloErr) {
            console.error('Elo migration fault:', _eloErr);
        }
        if (_eloResultVault) applyDifficulty(_q, _q.subject, _eloResultVault);
        const _vaultRes = commitVaultBlitzReview(_q, _blitzMeta.preSnap, {
            isCorrect,
            timeSecs: AppState.practiceSeconds,
            activeSecs: AppState.practiceActiveSeconds || 0,
            frictionTypes: null,
        });
        if (_q.status === 'solved') stampPlantCum(_q, _q.subject);
        _recordSessionRecap(_q, isCorrect, AppState.practiceSeconds);
        _pqFinishAttemptSnapshot(_q, _idx, isCorrect, _eloResultVault, 0);
        _recordChubbyBlitzItem(_idx, _q, {
            isCorrect,
            solveSecs: AppState.practiceSeconds,
            eloResult: _eloResultVault,
            vaultRes: _vaultRes,
            hbRes: _vaultRes ? _vaultRes.hbRes : null,
        });
        saveAllAsync().catch(console.error);
        flushSaves().catch(console.error);

        if (AppState.practiceTimer) {
            clearInterval(AppState.practiceTimer);
            AppState.practiceTimer = null;
        }
        if (_eloResultVault && _idx != null) {
            AppState._pqEloByIdx = AppState._pqEloByIdx || {};
            AppState._pqEloByIdx[_idx] = _eloResultVault;
        }
        renderPracticeQuestionModal();
        if (_eloResultVault) {
            _noteSessionElo(_q, _eloResultVault);
            try { injectEloShiftChip(_eloResultVault, { outcome: isCorrect ? 'clean' : 'skill' }); } catch (_) {}
        }
        try { renderEloMatrix(); } catch (_) {}
        const contBtn = document.getElementById('practice-continue-btn');
        if (contBtn) {
            _pqSetContinueLabel(contBtn, false);
            contBtn.style.display = '';
        }
        return;
    }

    // Lock the first-attempt result — accuracy only counts the FIRST attempt,
    // so re-solving the same question later must NOT change it.
    if (!AppState.currentQ.firstAttemptResult) {
        AppState.currentQ.firstAttemptResult = isCorrect ? 'correct' : 'incorrect';
    }

    let _hbResBlitz = null;
    if (isCorrect) {
        const wasAlreadySolved = (AppState.currentQ.status === 'solved') || Boolean(AppState.currentQ._hbEverSolved);
        const wasDue = Boolean(AppState.currentQ.nextReviewAt && getDueStatus(AppState.currentQ).status === 'ready');
        AppState.currentQ.status = 'solved';
        try {
            _hbResBlitz = Heartbeat.recordProblemUnit(AppState.currentQ, 'solve', {
                wasAlreadySolved,
                isDue: wasDue,
                activeSecs: AppState.practiceActiveSeconds || 0,
                isBounty: !!AppState.bountyMode,
                isParkedResume: (AppState.practiceDisplayOffset || 0) >= 60,
            });
            _notifyHeartbeatFeedback(_hbResBlitz, AppState.currentQ);
        } catch (_) {}
        if (!wasAlreadySolved && !AppState.bountyMode) {
            changeCount(AppState.currentQ.subject, 1);
            _pqSolvedDeltaApplied = 1;
        }
    } else {
        AppState.currentQ.status = 'wrong';
        try { _hbResBlitz = Heartbeat.recordFastWrongAttempt(AppState.currentQ, AppState.practiceActiveSeconds || 0); } catch (_) {}
    }

    _recordSessionRecap(AppState.currentQ, isCorrect, AppState.practiceSeconds);

    // ── Adaptive-mode perf snapshot (captured BEFORE qElo/Elo mutate) ──
    const _modePerf = (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode)
        ? {
            qElo: _safeQElo(AppState.currentQ),
            userElo: AppState.elo[_normalizeSubjectKey(AppState.currentQ.subject)] || 1200,
            targetSecs: Math.max(1, _eloTargetSeconds(AppState.currentQ)),
        }
        : null;

    // ── Cognitive MMR: Elo Migration (MCQ / Numeric resolution) ──
    // Synchronous, execution-blocking. Mutates AppState.elo (subject + global)
    // and AppState.currentQ.qElo in-place BEFORE saveAllAsync so the updated
    // ratings persist in the same write cycle.
    let _eloResult = null;
    try {
        _eloResult = calculateEloMigration(
            AppState.currentQ.subject,
            AppState.practiceSeconds,
            (gradedScore != null && !isCorrect) ? gradedScore : (isCorrect ? 1 : 0),
            _getChapterHealth(AppState.currentQ.subject, AppState.currentQ.chapter),
            AppState.currentQ
        );
     } catch (_eloErr) {
     console.error('Elo migration fault:', _eloErr);
 }
 if (_eloResult) applyDifficulty(AppState.currentQ, AppState.currentQ.subject, _eloResult);
 if (AppState.currentQ && AppState.currentQ.status === 'solved') stampPlantCum(AppState.currentQ, AppState.currentQ.subject);
 if (!isCorrect && !AppState.bountyMode) {
     _pqAutoVaultWrong(AppState.currentQ, userAns, _idx);
     if (!_blitz) _pqArmRematch(AppState.currentQ, userAns);
 }
 _pqFinishAttemptSnapshot(AppState.currentQ, AppState.currentPracticeIndex, isCorrect, _eloResult, _pqSolvedDeltaApplied);
 if (_blitz) {
     _recordChubbyBlitzItem(_idx, _q, {
         isCorrect,
         solveSecs: AppState.practiceSeconds,
         eloResult: _eloResult,
         vaultRes: null,
         hbRes: _hbResBlitz,
     });
 }
 saveAllAsync().catch(console.error);
 if (_blitz) flushSaves().catch(console.error);

    // ── Stop the practice-question timer ──
    // Without this clearInterval, the timer keeps ticking past answer submission,
    // pushing practiceSeconds higher than the actual solve time. The next modal
    // render inherits a stale τ, inflating the slow-penalty / Fast-Slow chip
    // math and contaminating downstream Elo deltas.
    if (AppState.practiceTimer) {
        clearInterval(AppState.practiceTimer);
        AppState.practiceTimer = null;
    }

    if (AppState.bountyMode) {
        evaluateBountyOutcome(isCorrect);
        return;
    }

    if (_eloResult && AppState.currentPracticeIndex != null) {
        AppState._pqEloByIdx = AppState._pqEloByIdx || {};
        AppState._pqEloByIdx[AppState.currentPracticeIndex] = _eloResult;
    }

    _resolveActiveDuelAttempt(AppState.currentQ, isCorrect, AppState.practiceSeconds);

    renderPracticeQuestionModal();

    // ── Elo shift chip (injected AFTER the modal re-render so it survives) ──
    if (_eloResult) {
        _noteSessionElo(AppState.currentQ, _eloResult);
        try { injectEloShiftChip(_eloResult, { outcome: isCorrect ? 'clean' : 'skill' }); } catch (_) { /* ignore */ }
    }
    // Refresh the dashboard MMR matrix so the new rating is visible immediately.
    try { renderEloMatrix(); } catch (_) { /* ignore */ }

    // ── Adaptive mode: update the difficulty throttle from this outcome and
    // surface the Continue action (the next question is picked on Continue). ──
    if (_modePerf) {
        const _tau = AppState.practiceSeconds / _modePerf.targetSecs;
        _modeNextTargetPwin(AppState.practiceFlowMode, {
            correct: isCorrect,
            tau: _tau,
            qElo: _modePerf.qElo,
            userElo: _modePerf.userElo,
        });
        _showModeContinueButton();
        try { noteLockinSolve(isCorrect); } catch (_) {}
    } else {
        const contBtn = document.getElementById('practice-continue-btn');
        if (contBtn && (!AppState.practiceFlowMode || AppState.practiceFlowMode === 'standard' || AppState.bountyMode)) {
            _pqSetContinueLabel(contBtn, false);
            contBtn.style.display = '';
        }
    }
    if (!isCorrect && !AppState.bountyMode) _pqArmFailBeat();
}

export function addTextQuestionFollowUp() {
    const container = document.getElementById('practice-modal-content');
    if (!container) return;
    let correctBtn = document.getElementById('text-correct-btn');
    let wrongBtn = document.getElementById('text-wrong-btn');
    let verdictRow = (correctBtn && correctBtn.closest('.verdict-row')) || null;
    if (!correctBtn || !wrongBtn) {
        verdictRow = document.createElement('div');
        verdictRow.className = 'verdict-row';
        verdictRow.innerHTML =
            `<button type="button" class="btn btn-verify" id="text-correct-btn">VERIFIED<span class="pq-kbd-cap"> [Y]</span></button>
             <button type="button" class="btn btn-fail" id="text-wrong-btn">FAILED<span class="pq-kbd-cap"> [N]</span></button>`;
        container.appendChild(verdictRow);
        correctBtn = document.getElementById('text-correct-btn');
        wrongBtn = document.getElementById('text-wrong-btn');
    }

    correctBtn.onclick = () => {
        const _idx = AppState.currentPracticeIndex;
        const _q = AppState.currentQ;
        const _blitz = AppState.chubbyBlitz;
        const _blitzMeta = _blitz && _blitz.questionMeta ? _blitz.questionMeta[_idx] : null;
        const rematchEntry = _blitz ? null : _pqIsActiveRematch(_q, _idx);
        AppState._pqLastSubmitOutcome = { idx: _idx, isCorrect: true, isRematch: Boolean(rematchEntry) };
        if (_q && typeof _q === 'object') delete _q._hbRevealedPending;
        if (AppState._pqPendingSelfReportByIdx) delete AppState._pqPendingSelfReportByIdx[_idx];
        const _frozenAct = (AppState._frozenActiveSeconds != null && AppState._frozenActiveSeconds > 0)
            ? AppState._frozenActiveSeconds
            : (AppState.practiceActiveSeconds || 0);
        const _solveSecs = AppState._frozenTextQSeconds || AppState.practiceSeconds;
        if (_blitz && _blitzMeta && _blitzMeta.wasVault) {
            let _eloVaultTxt = null;
            try {
                _eloVaultTxt = calculateEloMigration(_q.subject, _solveSecs, 1, _getChapterHealth(_q.subject, _q.chapter), _q);
            } catch (_e) { console.error('Elo migration fault:', _e); }
            applyDifficulty(_q, _q.subject, _eloVaultTxt);
            const _vRes = commitVaultBlitzReview(_q, _blitzMeta.preSnap, {
                isCorrect: true,
                timeSecs: _solveSecs,
                activeSecs: _frozenAct,
                frictionTypes: null,
            });
            stampPlantCum(_q, _q.subject);
            _recordSessionRecap(_q, true, _solveSecs);
            _pqFinishAttemptSnapshot(_q, _idx, true, _eloVaultTxt, 0);
            _recordChubbyBlitzItem(_idx, _q, {
                isCorrect: true,
                solveSecs: _solveSecs,
                eloResult: _eloVaultTxt,
                vaultRes: _vRes,
                hbRes: _vRes ? _vRes.hbRes : null,
            });
            saveAllAsync().catch(console.error);
            flushSaves().catch(console.error);
            if (verdictRow) verdictRow.remove();
            if (_eloVaultTxt && _idx != null) {
                AppState._pqEloByIdx = AppState._pqEloByIdx || {};
                AppState._pqEloByIdx[_idx] = _eloVaultTxt;
            }
            renderPracticeQuestionModal();
            if (_eloVaultTxt) { _noteSessionElo(_q, _eloVaultTxt); try { injectEloShiftChip(_eloVaultTxt, { outcome: 'clean' }); } catch (_) {} }
            try { renderEloMatrix(); } catch (_) {}
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn) {
                _pqSetContinueLabel(contBtn, false);
                contBtn.style.display = '';
            }
            try { _pqSyncState(); } catch (_) {}
            try { _pqRenderDiag(); } catch (_) {}
            return;
        }
        if (rematchEntry) {
            AppState._pqRematchResultByIdx = AppState._pqRematchResultByIdx || {};
            AppState._pqRematchResultByIdx[_idx] = 'passed';
            _q.status = 'error';
            _q.stability = Math.max(Number(_q.stability) || 0.5, 1.8);
            _q.currentInterval = Math.max(Number(_q.currentInterval) || 0, 2);
            _q.nextReviewAt = new Date(Date.now() + 2 * 86400000).toISOString();
            _q.lastReviewedAt = new Date().toISOString();
            _q.srUpdatedAt = Date.now();
            try {
                const _rmTxtRes = Heartbeat.recordProblemUnit(_q, 'solve', {
                    isRematchPass: true,
                    activeSecs: _frozenAct,
                });
                _notifyHeartbeatFeedback(_rmTxtRes, _q);
            } catch (_) {}
            _pqSyncQuestionToBank(_q);
            try { _invalidateMatrixCtx(); } catch (_) {}
            saveAllAsync().catch(console.error);
            try { renderErrorMatrixFromBank(); } catch (_) {}
            try { renderChapterDecayGrid(); } catch (_) {}
            if (verdictRow) verdictRow.remove();
            renderPracticeQuestionModal();
            if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode) {
                _showModeContinueButton();
            } else {
                const contBtn = document.getElementById('practice-continue-btn');
                if (contBtn) {
                    _pqSetContinueLabel(contBtn, false);
                    contBtn.style.display = '';
                }
            }
            try { _pqSyncState(); } catch (_) {}
            try { _pqRenderDiag(); } catch (_) {}
            return;
        }
        const wasAlreadySolved = (AppState.currentQ.status === 'solved') || Boolean(AppState.currentQ._hbEverSolved);
        const wasDue = Boolean(AppState.currentQ.nextReviewAt && getDueStatus(AppState.currentQ).status === 'ready');
        const _wasSelfGraded = !!AppState.currentQ.selfGrade;
        if (!AppState.currentQ.selfGrade) AppState.currentQ.selfGrade = { g: 3, t: Date.now() };
        AppState.currentQ.frictionFlag = (AppState.currentQ.selfGrade.g === 2);
        const _modePerfTxt = (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode)
            ? { qElo: _safeQElo(AppState.currentQ), userElo: AppState.elo[_normalizeSubjectKey(AppState.currentQ.subject)] || 1200, targetSecs: Math.max(1, _eloTargetSeconds(AppState.currentQ)), secs: AppState._frozenTextQSeconds || AppState.practiceSeconds }
            : null;
        // Lock first-attempt result — only the first attempt counts for accuracy.
        if (!AppState.currentQ.firstAttemptResult) AppState.currentQ.firstAttemptResult = 'correct';
        AppState.currentQ.status = 'solved';
        const _isMcqSelfReportBypass = Boolean(AppState._pqRevealBypassedMcqByIdx && AppState._pqRevealBypassedMcqByIdx[_idx]);
        let _hbTxtRes = null;
        try {
            _hbTxtRes = Heartbeat.recordProblemUnit(AppState.currentQ, 'solve', {
                wasAlreadySolved,
                isDue: wasDue,
                activeSecs: _frozenAct,
                isMcqSelfReportBypass: _isMcqSelfReportBypass,
                isBounty: !!AppState.bountyMode,
                isParkedResume: (AppState.practiceDisplayOffset || 0) >= 60,
            });
            _notifyHeartbeatFeedback(_hbTxtRes, AppState.currentQ);
        } catch (_) {}
        _recordSessionRecap(AppState.currentQ, true, AppState._frozenTextQSeconds || AppState.practiceSeconds);
        // ── Cognitive MMR: Elo Migration (text self-report: correct) ──
        let _eloRes = null;
        try {
            _eloRes = calculateEloMigration(
                AppState.currentQ.subject,
                AppState._frozenTextQSeconds || AppState.practiceSeconds,
                1,
                _getChapterHealth(AppState.currentQ.subject, AppState.currentQ.chapter),
                AppState.currentQ
            );
             } catch (_e) { console.error('Elo migration fault:', _e); }      applyDifficulty(AppState.currentQ, AppState.currentQ.subject, _eloRes);
      if (!_wasSelfGraded && AppState.currentQ.selfGrade) {
          if (!_pqPreTagDiffMap.has(AppState.currentQ)) _pqPreTagDiffMap.set(AppState.currentQ, AppState.currentQ.difficultyD);
          try { refineDifficultyAfterTag(AppState.currentQ, _PQ_GRADE_PERF[AppState.currentQ.selfGrade.g]); } catch (_) {}
      }
      stampPlantCum(AppState.currentQ, AppState.currentQ.subject);
      _pqFinishAttemptSnapshot(AppState.currentQ, AppState.currentPracticeIndex, true, _eloRes, 0);
      if (AppState.bountyMode) {
          saveAllAsync().catch(console.error);
          evaluateBountyOutcome(true);
            return;
        }
        if (!wasAlreadySolved) {
            changeCount(AppState.currentQ.subject, 1);
            _pqBumpSolvedDelta(1);
        }
        if (_blitz) {
            _recordChubbyBlitzItem(_idx, _q, {
                isCorrect: true,
                solveSecs: _solveSecs,
                eloResult: _eloRes,
                vaultRes: null,
                hbRes: _hbTxtRes,
            });
        }
        saveAllAsync().catch(console.error);
        if (_blitz) flushSaves().catch(console.error);
        if (verdictRow) verdictRow.remove();
        if (_eloRes && AppState.currentPracticeIndex != null) {
            AppState._pqEloByIdx = AppState._pqEloByIdx || {};
            AppState._pqEloByIdx[AppState.currentPracticeIndex] = _eloRes;
        }
        _resolveActiveDuelAttempt(AppState.currentQ, true, AppState._frozenTextQSeconds || AppState.practiceSeconds);
        renderPracticeQuestionModal();
        if (_eloRes) { _noteSessionElo(AppState.currentQ, _eloRes); try { injectEloShiftChip(_eloRes, { outcome: 'clean' }); } catch (_) { /* ignore */ } }
        try { renderEloMatrix(); } catch (_) { /* ignore */ }
        if (_modePerfTxt) {
            _modeNextTargetPwin(AppState.practiceFlowMode, { correct: true, tau: _modePerfTxt.secs / _modePerfTxt.targetSecs, qElo: _modePerfTxt.qElo, userElo: _modePerfTxt.userElo });
            _showModeContinueButton();
            try { noteLockinSolve(true); } catch (_) {}
        } else {
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn) {
                _pqSetContinueLabel(contBtn, false);
                contBtn.style.display = '';
            }
        }
        try { _pqSyncState(); } catch (_) {}
        try { _pqRenderDiag(); } catch (_) {}
    };

    wrongBtn.onclick = () => {
        const _idx = AppState.currentPracticeIndex;
        const _q = AppState.currentQ;
        const _blitz = AppState.chubbyBlitz;
        const _blitzMeta = _blitz && _blitz.questionMeta ? _blitz.questionMeta[_idx] : null;
        const rematchEntry = _blitz ? null : _pqIsActiveRematch(_q, _idx);
        AppState._pqLastSubmitOutcome = { idx: _idx, isCorrect: false, isRematch: Boolean(rematchEntry) };
        if (AppState._pqPendingSelfReportByIdx) delete AppState._pqPendingSelfReportByIdx[_idx];
        const _failActSecs = (AppState._frozenActiveSeconds != null && AppState._frozenActiveSeconds > 0)
            ? AppState._frozenActiveSeconds
            : (AppState.practiceActiveSeconds || 0);
        const _failSolveSecs = AppState._frozenTextQSeconds || AppState.practiceSeconds;
        if (_blitz && _blitzMeta && _blitzMeta.wasVault) {
            let _eloVaultFail = null;
            try {
                _eloVaultFail = calculateEloMigration(_q.subject, _failSolveSecs, 0, _getChapterHealth(_q.subject, _q.chapter), _q);
            } catch (_e) { console.error('Elo migration fault:', _e); }
            applyDifficulty(_q, _q.subject, _eloVaultFail);
            const _vFailRes = commitVaultBlitzReview(_q, _blitzMeta.preSnap, {
                isCorrect: false,
                timeSecs: _failSolveSecs,
                activeSecs: _failActSecs,
                frictionTypes: null,
            });
            _recordSessionRecap(_q, false, _failSolveSecs);
            _pqFinishAttemptSnapshot(_q, _idx, false, _eloVaultFail, 0);
            _recordChubbyBlitzItem(_idx, _q, {
                isCorrect: false,
                solveSecs: _failSolveSecs,
                eloResult: _eloVaultFail,
                vaultRes: _vFailRes,
                hbRes: _vFailRes ? _vFailRes.hbRes : null,
            });
            saveAllAsync().catch(console.error);
            flushSaves().catch(console.error);
            if (verdictRow) verdictRow.remove();
            if (_eloVaultFail && _idx != null) {
                AppState._pqEloByIdx = AppState._pqEloByIdx || {};
                AppState._pqEloByIdx[_idx] = _eloVaultFail;
            }
            renderPracticeQuestionModal();
            if (_eloVaultFail) { _noteSessionElo(_q, _eloVaultFail); try { injectEloShiftChip(_eloVaultFail, { outcome: 'skill' }); } catch (_) {} }
            try { renderEloMatrix(); } catch (_) {}
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn) {
                _pqSetContinueLabel(contBtn, false);
                contBtn.style.display = '';
            }
            try { _pqSyncState(); } catch (_) {}
            try { _pqRenderDiag(); } catch (_) {}
            return;
        }
        if (rematchEntry) {
            AppState._pqRematchResultByIdx = AppState._pqRematchResultByIdx || {};
            AppState._pqRematchResultByIdx[_idx] = 'failed';
            if (_q.id != null) _pqRematchFailedIds.add(String(_q.id));
            _q.status = 'error';
            _q.stability = 0.5;
            _q.lapses = (Number(_q.lapses) || 0) + 1;
            _q.lastReviewedAt = new Date().toISOString();
            _q.nextReviewAt = new Date(Date.now() + 0.5 * 86400000).toISOString();
            _q.srUpdatedAt = Date.now();
            _pqSyncQuestionToBank(_q);
            try { _invalidateMatrixCtx(); } catch (_) {}
            saveAllAsync().catch(console.error);
            try { renderErrorMatrixFromBank(); } catch (_) {}
            try { renderChapterDecayGrid(); } catch (_) {}
            if (verdictRow) verdictRow.remove();
            renderPracticeQuestionModal();
            if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode) {
                _showModeContinueButton();
            } else {
                const contBtn = document.getElementById('practice-continue-btn');
                if (contBtn) {
                    _pqSetContinueLabel(contBtn, false);
                    contBtn.style.display = '';
                }
            }
            try { _pqSyncState(); } catch (_) {}
            try { _pqRenderDiag(); } catch (_) {}
            _pqArmFailBeat();
            return;
        }
        const _wasSelfGraded = !!AppState.currentQ.selfGrade;
        if (!AppState.currentQ.selfGrade) AppState.currentQ.selfGrade = { g: 1, t: Date.now() };
        AppState.currentQ.frictionFlag = false;
        const _modePerfTxt = (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard' && !AppState.bountyMode)
            ? { qElo: _safeQElo(AppState.currentQ), userElo: AppState.elo[_normalizeSubjectKey(AppState.currentQ.subject)] || 1200, targetSecs: Math.max(1, _eloTargetSeconds(AppState.currentQ)), secs: AppState._frozenTextQSeconds || AppState.practiceSeconds }
            : null;
        // Lock first-attempt result — only the first attempt counts for accuracy.
        if (!AppState.currentQ.firstAttemptResult) AppState.currentQ.firstAttemptResult = 'incorrect';
        AppState.currentQ.status = 'wrong';
        if (AppState.currentQ && typeof AppState.currentQ === 'object') delete AppState.currentQ._hbRevealedPending;
        let _hbWrongTxt = null;
        try {
            const _failAct = (AppState._frozenActiveSeconds != null && AppState._frozenActiveSeconds > 0)
                ? AppState._frozenActiveSeconds
                : (AppState.practiceActiveSeconds || 0);
            _hbWrongTxt = Heartbeat.recordFastWrongAttempt(AppState.currentQ, _failAct);
        } catch (_) {}
        _recordSessionRecap(AppState.currentQ, false, AppState._frozenTextQSeconds || AppState.practiceSeconds);
        // ── Cognitive MMR: Elo Migration (text self-report: wrong) ──
        let _eloRes = null;
        try {
            _eloRes = calculateEloMigration(
                AppState.currentQ.subject,
                AppState._frozenTextQSeconds || AppState.practiceSeconds,
                0,
                _getChapterHealth(AppState.currentQ.subject, AppState.currentQ.chapter),
                AppState.currentQ
            );
             } catch (_e) { console.error('Elo migration fault:', _e); }      applyDifficulty(AppState.currentQ, AppState.currentQ.subject, _eloRes);
      if (!_wasSelfGraded && AppState.currentQ.selfGrade) {
          if (!_pqPreTagDiffMap.has(AppState.currentQ)) _pqPreTagDiffMap.set(AppState.currentQ, AppState.currentQ.difficultyD);
          try { refineDifficultyAfterTag(AppState.currentQ, _PQ_GRADE_PERF[AppState.currentQ.selfGrade.g]); } catch (_) {}
      }
      if (!AppState.bountyMode) {
          _pqAutoVaultWrong(AppState.currentQ, null, _idx);
          if (!_blitz) _pqArmRematch(AppState.currentQ, null);
      }
      _pqFinishAttemptSnapshot(AppState.currentQ, AppState.currentPracticeIndex, false, _eloRes, 0);
      if (_blitz) {
          _recordChubbyBlitzItem(_idx, _q, {
              isCorrect: false,
              solveSecs: _failSolveSecs,
              eloResult: _eloRes,
              vaultRes: null,
              hbRes: _hbWrongTxt,
          });
      }
      saveAllAsync().catch(console.error);
      if (_blitz) flushSaves().catch(console.error);
      if (AppState.bountyMode) {
          evaluateBountyOutcome(false);
            return;
        }
        if (verdictRow) verdictRow.remove();
        if (_eloRes && AppState.currentPracticeIndex != null) {
            AppState._pqEloByIdx = AppState._pqEloByIdx || {};
            AppState._pqEloByIdx[AppState.currentPracticeIndex] = _eloRes;
        }
        _resolveActiveDuelAttempt(AppState.currentQ, false, AppState._frozenTextQSeconds || AppState.practiceSeconds);
        renderPracticeQuestionModal();
        if (_eloRes) { _noteSessionElo(AppState.currentQ, _eloRes); try { injectEloShiftChip(_eloRes, { outcome: 'skill' }); } catch (_) { /* ignore */ } }
        try { renderEloMatrix(); } catch (_) { /* ignore */ }
        if (_modePerfTxt) {
            _modeNextTargetPwin(AppState.practiceFlowMode, { correct: false, tau: _modePerfTxt.secs / _modePerfTxt.targetSecs, qElo: _modePerfTxt.qElo, userElo: _modePerfTxt.userElo });
            _showModeContinueButton();
            try { noteLockinSolve(false); } catch (_) {}
        } else {
            const contBtn = document.getElementById('practice-continue-btn');
            if (contBtn) {
                _pqSetContinueLabel(contBtn, false);
                contBtn.style.display = '';
            }
        }
        try { _pqSyncState(); } catch (_) {}
        try { _pqRenderDiag(); } catch (_) {}
        _pqArmFailBeat();
    };

    document.getElementById('practice-submit-btn').style.display = 'none';
}

export function showSolutionPopup() {
    const solutionText = AppState.currentQ.solution;
    if (!solutionText) return;
    const contentEl = document.getElementById('solution-content');
    if (!contentEl) return;
    // Raw text injection — hydrate synchronously (the observer is a backup).
    // Clear any stale render stamp so re-opens with new solutions re-render.
    contentEl.textContent = solutionText;
    // Auto-cropped solution diagram (bound via the 🗺 Diagram Map) renders
    // above the worked solution, same slot the question diagram uses.
    const solutionImgEl = document.getElementById('solution-image');
    if (AppState.currentQ.solutionImageUrl && solutionImgEl) {
        solutionImgEl.src = _safeImgSrc(AppState.currentQ.solutionImageUrl);
        solutionImgEl.style.display = 'block';
    } else if (solutionImgEl) {
        solutionImgEl.style.display = 'none';
    }
    if (contentEl.hasAttribute('data-math-rendered')) contentEl.removeAttribute('data-math-rendered');
    processElementMath(contentEl);
    openModal('solution-modal');
}

export function confirmErrorLog() {
    let reason = document.getElementById('error-reason-select').value;
    AppState.pendingWrongQ.status = 'error';
    AppState.pendingWrongQ.errorReason = reason;
    // ── Biological Memory Construct: permanent field attachment on save.
    //    Logging an error is a processing instant — stamp lastReviewedAt to
    //    now (0 hours elapsed, so RS≈1 and the fumble degrades the chapter
    //    baseline smoothly via its difficulty weight). Hydrate easeFactor to
    //    the 2.5 baseline if the object is a legacy entry lacking the field.
    //    No success/failure nudge is applied here — that is the exclusive
    //    responsibility of calculateEloMigration (the Elo engine). This path
    //    only guarantees the canonical schema fields are present.
    AppState.pendingWrongQ.lastReviewedAt = new Date().toISOString();
    // ── Cognitive Cortex v3: guarantee createdAt exists on the vault entry.
    // This is the PRIMARY error-insertion path (practice fumble → Vault), so
    // age-at-solve priors need a creation anchor even when the question
    // predates cortex or arrived through a non-Gem route. Never overwrites a
    // valid existing stamp. ──
    if (!(typeof AppState.pendingWrongQ.createdAt === 'string' && AppState.pendingWrongQ.createdAt
            && !isNaN(Date.parse(AppState.pendingWrongQ.createdAt)))) {
        AppState.pendingWrongQ.createdAt = new Date().toISOString();
    }
    if (typeof AppState.pendingWrongQ.easeFactor !== 'number' || !isFinite(AppState.pendingWrongQ.easeFactor)) {
        AppState.pendingWrongQ.easeFactor = 2.5;
    }
    // Per-question SR revision clock so this fresh vault entry wins LWW against
    // a stale cloud/tab copy that may still carry it as unloged.
    AppState.pendingWrongQ.srUpdatedAt = Date.now();
    const noteEl = document.getElementById('error-dissection-note');
    const note = (noteEl && typeof noteEl.value === 'string' && noteEl.value.trim())
        ? noteEl.value.trim()
        : String(AppState.pendingWrongQ.dissectionNote || '').trim();
    if (note) AppState.pendingWrongQ.dissectionNote = note;
    if (noteEl) noteEl.value = '';
    let hbDissectRes = null;
    try {
        hbDissectRes = Heartbeat.recordProblemUnit(AppState.pendingWrongQ, 'dissection', {
            reason,
            note,
            activeSecs: AppState._frozenActiveSeconds || AppState.practiceActiveSeconds || 0,
        });
    } catch (_) {}
    saveAllAsync().catch(console.error);
    // Non-blocking confirmation [AUDIT P2]: the old alert() fired mid-practice
    // at the user's emotional low point (just got it wrong) and froze the page
    // until dismissed.
    if (typeof window.__jmaxAppToast === 'function') {
        const msg = hbDissectRes && hbDissectRes.credited
            ? '🗂 Dissection logged (+70% Heartbeat; remaining 30% unlocks when solved due in Vault).'
            : (hbDissectRes && hbDissectRes.antiExploitReason === 'blitz-floor'
                ? '⚡ Quick sub-floor miss logged to Vault at 0u — review when due for credit.'
                : (hbDissectRes && hbDissectRes.antiExploitReason === 'blitz-fail-dissect'
                    ? '⚡ Same-day sub-floor miss logged at 0u — review on a later day for credit.'
                    : (hbDissectRes && hbDissectRes.reason === 'dissection-incomplete'
                        ? '🗂 Logged to Vault at 0u — add ≥30 chars & ≥5 real words to earn 70% Heartbeat credit.'
                        : '🗂 Logged to the Vault — it will resurface when memory fades.')));
        window.__jmaxAppToast(msg);
    }
    closeModalStr('error-reason-modal');
    renderErrorMatrixFromBank();
    try { renderChapterDecayGrid(); } catch (_) {}
    renderPracticeQuestionModal();
}

export function practiceNext() {
    // Flow / Hardcore mode: advancement is owned by the Continue button
    // (_modeAdvance) and the Skip action — there is no Next in mode. Guard
    // against stray calls (legacy hooks) so they can't double-advance.
    if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard') return;
    _pqClearFailBeat();
    const _curIdx = AppState.currentPracticeIndex;
    _markAbandonedRevealPeek(AppState.practiceQuestions[_curIdx], _curIdx);
    if (!AppState.practiceSubmittedFlags[_curIdx] || (AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[_curIdx])) {
        _noteSessionSkip(AppState.practiceQuestions[_curIdx]);
    }
    const _nextIdx = _curIdx + 1;
    const _atEnd = _nextIdx >= AppState.practiceQuestions.length;
    if (_nextIdx > _pqStandardMaxIdx || _atEnd) {
        _pqSessionStep++;
        _pqStandardMaxIdx = Math.max(_pqStandardMaxIdx, _nextIdx);
        const _dueRm = AppState.chubbyBlitz ? null : _pqPopDueRematch(_atEnd);
        if (_dueRm) {
            AppState.practiceQuestions.splice(_nextIdx, 0, _dueRm.q);
            AppState.practiceSubmittedFlags.splice(_nextIdx, 0, false);
            _pqRematchByIdx[_nextIdx] = _dueRm;
        }
    }
    if (AppState.currentPracticeIndex + 1 < AppState.practiceQuestions.length) {
        AppState.currentPracticeIndex++;
        if (AppState.chubbyBlitz && !AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) {
            const _bMeta = AppState.chubbyBlitz.questionMeta[AppState.currentPracticeIndex];
            const _bQ = AppState.practiceQuestions[AppState.currentPracticeIndex];
            if (_bMeta && _bMeta.wasVault && _bQ) _bMeta.preSnap = captureVaultPreSnapshot(_bQ);
        }
        AppState.practiceSeconds = 0;
        AppState.practiceActiveSeconds = 0;
        AppState._frozenActiveSeconds = 0;
        updatePracticeTimerDisplay();
        
        // FIX: Re-initialize the background interval loop if it was killed by a text question reveal
        if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
        if (!AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) {
            AppState.practiceTimer = setInterval(() => {
                _tickPracticeTimerSecond();
                updatePracticeTimerDisplay();
            }, 1000);
        } else {
            AppState.practiceTimer = null;
        }

        renderPracticeQuestionModal();
        _syncBlitzHud();
        if (AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[AppState.currentPracticeIndex] && (!document.getElementById('text-correct-btn') || !document.getElementById('text-correct-btn').onclick)) {
            addTextQuestionFollowUp();
        }
    } else {
        if (AppState.chubbyBlitz) {
            finishChubbyBlitzSession('completed');
            return;
        }
        if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
        AppState.practiceTimer = null;
        const recap = closePracticeModal();
        const notifyCleared = () => (window.__jmaxAppToast || alert)("Queue completely cleared! Flawless run. Take a breath, then load up the next block.");
        if (recap && typeof recap.then === 'function') recap.then(notifyCleared);
        else notifyCleared();
        showQuestionList();
    }
}

export function practicePrev() {
    // Flow / Hardcore mode: no Prev — review happens on the result screen only.
    if (AppState.practiceFlowMode && AppState.practiceFlowMode !== 'standard') return;
    _pqClearFailBeat();
    if (AppState.currentPracticeIndex > 0) {
        const _curIdx = AppState.currentPracticeIndex;
        _markAbandonedRevealPeek(AppState.practiceQuestions[_curIdx], _curIdx);
        if (!AppState.practiceSubmittedFlags[_curIdx] || (AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[_curIdx])) {
            _noteSessionSkip(AppState.practiceQuestions[_curIdx]);
        }
        AppState.currentPracticeIndex--;
        if (AppState.chubbyBlitz && !AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) {
            const _bMetaPrev = AppState.chubbyBlitz.questionMeta[AppState.currentPracticeIndex];
            const _bQPrev = AppState.practiceQuestions[AppState.currentPracticeIndex];
            if (_bMetaPrev && _bMetaPrev.wasVault && _bQPrev) _bMetaPrev.preSnap = captureVaultPreSnapshot(_bQPrev);
        }
        AppState.practiceSeconds = 0;
        AppState.practiceActiveSeconds = 0;
        AppState._frozenActiveSeconds = 0;
        updatePracticeTimerDisplay();

        // FIX: Re-initialize the background interval loop if it was killed by a text question reveal
        if (AppState.practiceTimer) clearInterval(AppState.practiceTimer);
        if (!AppState.practiceSubmittedFlags[AppState.currentPracticeIndex]) {
            AppState.practiceTimer = setInterval(() => {
                _tickPracticeTimerSecond();
                updatePracticeTimerDisplay();
            }, 1000);
        } else {
            AppState.practiceTimer = null;
        }

        renderPracticeQuestionModal();
        _syncBlitzHud();
        if (AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[AppState.currentPracticeIndex] && (!document.getElementById('text-correct-btn') || !document.getElementById('text-correct-btn').onclick)) {
            addTextQuestionFollowUp();
        }
    }
}

export function parkCurrentPracticeQuestion() {
    if (consumePendingLockinExpiry()) return;
    try {
        const _currIdx = AppState.currentPracticeIndex;
        const _q = (AppState.practiceQuestions && _currIdx != null) ? AppState.practiceQuestions[_currIdx] : null;
        const _secs = (AppState.practiceSeconds || 0) + (AppState.practiceDisplayOffset || 0);
        if (!_q) return;
        closePracticeModal();
    } catch (e) {
        console.error('parkCurrentPracticeQuestion error:', e);
    }
}
window.parkCurrentPracticeQuestion = parkCurrentPracticeQuestion;

window.__playPendingSessionRecapIfAny = () => {
    if (!SessionRecap || typeof SessionRecap.hasResults !== 'function' || !SessionRecap.hasResults()) return null;
    let p = null;
    try { p = SessionRecap.play({ tone: window.__lastLockinRecapTone || 'night' }); } catch (_) {}
    try {
        if (p && typeof p.then === 'function') {
            const tracked = Promise.resolve(p).finally(() => {
                if (window.__jmaxPendingRecapPromise === tracked) window.__jmaxPendingRecapPromise = null;
            });
            window.__jmaxPendingRecapPromise = tracked;
        }
    } catch (_) {}
    return p;
};

export function closePracticeModal(opts) {
    if (AppState.chubbyBlitz && !AppState.chubbyBlitz.tearingDown) {
        const flags = Array.isArray(AppState.practiceSubmittedFlags) ? AppState.practiceSubmittedFlags : [];
        const allDone = flags.length > 0 && flags.every(Boolean);
        finishChubbyBlitzSession(allDone ? 'completed' : 'aborted');
        return;
    }
    const _skipLockinGate = !!(opts && opts.skipLockinCheck);
    const _skipRecap = !!(opts && opts.skipRecap);
    const _keepModeHistory = !!(opts && opts.keepModeHistory);
    // ── Lock-In gate ───────────────────────────────────────────────────────
    // If the block's clock already expired, bank it and hand off to the break
    // (consume returns true and closes the stage itself). Otherwise, closing
    // mid-block is a contract breach — ask before voiding the escrow.
    if (!_skipLockinGate) {
        if (consumePendingLockinExpiry()) return;
        if (isLockinSuddenDeath()) {
            const duel = _getActiveDuel();
            completeLockinSuddenDeath({ conceded: !(duel && duel.suddenDeathPlayed) });
            return;
        }
        if (isLockinStudyRunning() && requestLockinEarlyExitConfirm()) return;
    }
    AppState.practiceDisplayOffset = 0;

    let recapTone = 'night';
    try {
        const practiceStage = document.getElementById('practice-modal');
        if (practiceStage && practiceStage.classList.contains('active') && practiceStage.classList.contains('pq-stage') && !document.body.classList.contains('immersive-active')) {
            recapTone = 'parchment';
        }
    } catch (_) {}
    window.__lastLockinRecapTone = recapTone;

    try {
        const _curIdx = AppState.currentPracticeIndex;
        const _curQ = (AppState.practiceQuestions && _curIdx != null) ? AppState.practiceQuestions[_curIdx] : null;
        _markAbandonedRevealPeek(_curQ, _curIdx);
        if (_curQ && AppState._pqPendingSelfReportByIdx && AppState._pqPendingSelfReportByIdx[_curIdx]) {
            _noteSessionSkip(_curQ);
        }
    } catch (_) {}
    AppState._pqPendingSelfReportByIdx = {};
    AppState._pqRevealBypassedMcqByIdx = {};
    AppState._frozenActiveSeconds = 0;
    try {
        const _recapCtx = _buildRecapPlayOptions(recapTone);
        if (typeof SessionRecap.setContextProvider === 'function') SessionRecap.setContextProvider(() => _recapCtx);
    } catch (_) {}

    closeModalStr('practice-modal');
    let recapPromise = null;
    if (!_skipRecap) {
        try { recapPromise = SessionRecap.play({ tone: recapTone }); } catch (_) {}
        try {
            if (recapPromise && typeof recapPromise.then === 'function') {
                const tracked = Promise.resolve(recapPromise).finally(() => {
                    if (window.__jmaxPendingRecapPromise === tracked) window.__jmaxPendingRecapPromise = null;
                });
                window.__jmaxPendingRecapPromise = tracked;
            }
        } catch (_) {}
    }
    _destroyLiveFlowSlider();
    AppState._flowSessionActive = false;
    _stampServedMode('standard');
    const modalEl = document.getElementById('practice-modal');
    if (modalEl) {
        modalEl.classList.remove('pq-has-media');
        modalEl.setAttribute('data-pq-state', 'solving');
    }
    try { _syncPracticeDuelPill(); } catch (_) {}
    const headerSlot = document.getElementById('elo-header-slot');
    if (headerSlot) {
        if (headerSlot._chipWipeTimer) { clearTimeout(headerSlot._chipWipeTimer); headerSlot._chipWipeTimer = null; }
        headerSlot.innerHTML = '';
    }
    if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
    _pqClearFailBeat();
    // A lifeline pick that never reached a graded solve must not penalize the
    // next unrelated solve with its ×0.65 flag (leaked until the NEXT
    // lifeline/calibrated solve cleared it).
    window.__lastQuestionPickedWithLifeline = false;
    // Calibration hygiene: an un-consumed confidence tap belongs to a question
    // that was never submitted — never let it leak into the next solve.
    window._pendingSolveConfidence = null;
    AppState._pqHealthByIdx = {};
    AppState._pqEloByIdx = {};
    AppState._pqCritByIdx = {};
    AppState._pqAttemptSnapByIdx = {};
    AppState._pqKeyUpdatedByIdx = {};
    AppState._pqHealthBefore = null;
    AppState._pqElo = null;
    // A closed modal must not leak its run's navigation history into the next
    // session — without this, a standard session started right after closing a
    // Flow/Hardcore run could inherit stale back/forward stacks.
    if (!_keepModeHistory) {
        _clearModeHistory();
        _pqResetRematchSession();
    }
    if (document.getElementById('practice-question-list-view').classList.contains('active')) {
        showQuestionList();
    }
    const chView = document.getElementById('practice-chapters-view');
    if (chView && chView.classList && chView.classList.contains('active')) {
        renderChaptersList();
    }
    return recapPromise;
}

export async function deleteQuestion(id) {
    if (confirm("Permanently delete this question from local AND cloud storage? Gone forever. No undo.")) {
        let targetQ = AppState.questionBank.find(q => q.id.toString() === id.toString());

        if (targetQ && typeof AppState.driveAccessToken !== 'undefined' && AppState.driveAccessToken) {
            if (targetQ.driveImageId) {
                deleteMediaFromDrive(targetQ.driveImageId, AppState.driveAccessToken);
            }
            if (targetQ.driveDiagramId) {
                deleteMediaFromDrive(targetQ.driveDiagramId, AppState.driveAccessToken);
            }
        }

        // Use splice instead of filter+reassign to preserve live binding
        for (let i = AppState.questionBank.length - 1; i >= 0; i--) {
            if (AppState.questionBank[i].id.toString() === id.toString()) {
                // Hand back what this question had put into the global
                // solved / study-time counters. Only removeErrorLog did this,
                // so every other delete path left the rings inflated forever.
                _purgeDeletedQuestion(AppState.questionBank[i], id);
                AppState.questionBank.splice(i, 1);
            }
        }
        // Bank mutation from outside matrix.js — expire its cortex cache so
        // the vault does not sort on the pre-deletion profiles.
        _invalidateMatrixCtx();
        // Tombstone the id so a stale cloud snapshot can never resurrect it.
        recordCloudTombstone(id).catch(console.error);

        await saveAllAsync().catch(console.error);

        if (AppState.questionBank.filter(q => q.subject === AppState.currentSubject && _chaptersMatch(q.chapter, AppState.currentChapter)).length > 0) {
            showQuestionList();
        } else {
            goToChapters();
        }
    }
}

export function triggerRedFlash() {
    if (window.FX && !window.FX.wantEffects()) return;
    _pqSpawnEdgeFlash('red-flash-overlay', 440);
    _pqFlashPace('fail');
    const stage = _pqActiveStage();
    if (stage) {
        const card = stage.querySelector('.answer-card.is-failed, .sr-result-banner.incorrect');
        if (card) _pqPulseClass(card, 'pq-fx-fail', 280);
    }
}

const PRACTICE_THEME_STORAGE_KEY = 'jeemax_practice_theme';

function getSavedPracticeThemeIsRoast() {
    try {
        const saved = localStorage.getItem(PRACTICE_THEME_STORAGE_KEY);
        if (saved === 'parchment') return false;
        if (saved === 'roast') return true;
    } catch (_) {}
    // Default to Roast (dark) rather than Parchment (light) when no prior choice exists.
    return true;
}

function _syncImmersiveBtn() {
    const on = document.body.classList.contains('immersive-active');
    const btns = [
        document.getElementById('immersive-focus-btn'),
        document.getElementById('sr-moon-btn')
    ].filter(Boolean);
    btns.forEach(btn => {
        if (btn.classList.contains('pq-corner-moon')) {
            btn.textContent = on ? '◑' : '☾';
            btn.style.color = on ? '#d4a017' : '';
        } else {
            btn.textContent = on ? '🔲 Exit' : '🕶 Lock In';
        }
    });
}

export function toggleImmersive() {
    const on = document.body.classList.toggle('immersive-active');
    try {
        localStorage.setItem(PRACTICE_THEME_STORAGE_KEY, on ? 'roast' : 'parchment');
    } catch (_) {}
    _syncImmersiveBtn();
}
if (typeof window !== 'undefined') {
    window.toggleImmersiveTheme = toggleImmersive;
    window.toggleImmersive = toggleImmersive;
    window._syncImmersiveBtn = _syncImmersiveBtn;
    window._getSavedPracticeThemeIsRoast = getSavedPracticeThemeIsRoast;
}

// ==================== EFFECTS & VISUALS ====================
export function burstEmojis(originX, originY, count, emojis, scale) {
    if (window.FX && !window.FX.wantEffects()) return;
    const layer = document.createElement('div');
    layer.className = 'emoji-layer';
    document.body.appendChild(layer);

    const parts = [];
    for (let i = 0; i < count; i++) {
        const span = document.createElement('span');
        span.className = 'emoji-particle';
        span.textContent = emojis[Math.floor(Math.random() * emojis.length)];
        span.style.fontSize = `${(24 + Math.random() * 16) * scale}px`;
        // ── GPU PARTICLE POSITIONING ──────────────────────────────────────
        // Lock the element's layout box at (0,0) ONCE. From here on, spatial
        // position is driven EXCLUSIVELY by the GPU transform matrix in the
        // rAF loop: translate3d(x,y,0) for translation + translate(-50%,-50%)
        // for self-centering + rotate() + scale() for the death shrink.
        // NEVER mutate style.left / style.top inside the animation tick — that
        // forces the CPU to re-run layout for 40 simultaneous particles every
        // frame, hijacking the main thread and dropping the canvas/streak
        // frames. With transform-only updates the compositor applies a single
        // matrix per particle on the GPU, leaving the main thread idle.
        span.style.left = '0px';
        span.style.top = '0px';
        layer.appendChild(span);

        const angle = Math.random() * Math.PI * 2;
        const speed = (3 + Math.random() * 5) * scale;
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed - 2 * scale;
        parts.push({
            el: span,
            x: originX, y: originY,
            vx, vy,
            life: 1.0,
            decay: 0.008 + Math.random() * 0.015,
            gravity: 0.12 * scale,
            spin: (Math.random() - 0.5) * 0.35,   // per-frame rotation delta
            rot: Math.random() * Math.PI * 2,      // accumulated rotation
        });
    }

    let animationId;
    const step = () => {
        let allDead = true;
        for (const p of parts) {
            if (p.life <= 0) continue;
            p.vy += p.gravity;
            p.x += p.vx;
            p.y += p.vy;
            p.life -= p.decay;
            if (p.life < 0) p.life = 0;
            p.rot += p.spin;

            // ── Pure GPU transform: translation + self-center + spin + death shrink.
            //    All four components compose on the GPU's transformation matrix;
            //    the CPU main thread never re-enters layout. opacity is a
            //    compositor-only property too, so the whole tick is GPU-bound.
            const s = 0.3 + p.life * 0.7;
            p.el.style.transform =
                'translate3d(' + p.x + 'px,' + p.y + 'px,0) ' +
                'translate(-50%,-50%) ' +
                'rotate(' + p.rot.toFixed(2) + 'rad) ' +
                'scale(' + s.toFixed(3) + ')';
            p.el.style.opacity = p.life;
            if (p.life > 0) allDead = false;
        }
        if (allDead) {
            layer.remove();
            cancelAnimationFrame(animationId);
        } else {
            animationId = requestAnimationFrame(step);
        }
    };
    animationId = requestAnimationFrame(step);
}

/**
 * One shared AudioContext for all one-shot UI SFX. A fresh context per call
 * used to accumulate toward the browser's concurrency cap until ALL sounds
 * silently died mid-session.
 */
function _sharedSfxCtx() {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!window.__jmaxSharedAudio) window.__jmaxSharedAudio = new AC();
        if (window.__jmaxSharedAudio.state === 'suspended') {
            window.__jmaxSharedAudio.resume().catch(() => {});
        }
        return window.__jmaxSharedAudio;
    } catch (_) { return null; }
}

function _sfxNoiseBurst(ctx, time, dur, bpFreq, bpQ, peak) {
    const len = Math.max(64, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = bpFreq;
    bp.Q.value = bpQ;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, peak), time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(time);
    src.stop(time + dur + 0.02);
}

function _pqActiveStage() {
    const sr = document.getElementById('sr-practice-overlay');
    if (sr && sr.isConnected) return sr;
    const pm = document.getElementById('practice-modal');
    return (pm && pm.classList.contains('active')) ? pm : null;
}

function _pqPulseClass(el, cls, ms) {
    if (!el || !cls) return;
    el._pqFxTimers = el._pqFxTimers || {};
    if (el._pqFxTimers[cls]) {
        clearTimeout(el._pqFxTimers[cls]);
        el._pqFxTimers[cls] = null;
    }
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    el._pqFxTimers[cls] = setTimeout(() => {
        el.classList.remove(cls);
        el._pqFxTimers[cls] = null;
    }, ms);
}

function _pqSpawnEdgeFlash(className, fallbackMs) {
    const el = document.createElement('div');
    el.className = className;
    document.body.appendChild(el);
    let cleaned = false;
    const clean = () => {
        if (cleaned) return;
        cleaned = true;
        try { el.remove(); } catch (_) {}
    };
    el.addEventListener('animationend', clean, { once: true });
    setTimeout(clean, fallbackMs);
}

function _pqFlashPace(kind) {
    const stage = _pqActiveStage();
    if (!stage) return;
    const pace = stage.querySelector('#pq-pace, #sr-pace');
    if (!pace) return;
    pace.classList.remove('is-flash-pass', 'is-flash-crit', 'is-flash-fail');
    const cls = kind === 'crit' ? 'is-flash-crit' : kind === 'fail' ? 'is-flash-fail' : 'is-flash-pass';
    const ms = kind === 'crit' ? 500 : 320;
    _pqPulseClass(pace, cls, ms);
}

function _pqStampCritCard(stage, critLabel) {
    if (!stage || !critLabel) return null;
    const card = stage.querySelector('.answer-card.is-passed, .sr-result-banner.correct');
    if (!card) return null;
    card.classList.add('is-crit');
    const kicker = card.querySelector('.pq-ans-kicker');
    if (kicker) kicker.textContent = 'CRIT · ' + String(critLabel);
    return card;
}

function _spawnCritSparks(anchorEl) {
    if (window.FX && !window.FX.wantEffects()) return;
    try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (_) {}
    const rect = (anchorEl && anchorEl.getBoundingClientRect)
        ? anchorEl.getBoundingClientRect()
        : { left: window.innerWidth * 0.3, top: window.innerHeight * 0.45, width: window.innerWidth * 0.4, height: 64 };
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    // 10 crisp 2px×8px perimeter ticks distributed along top/bottom/sides of the answer card.
    const count = 10;
    for (let i = 0; i < count; i++) {
        const spark = document.createElement('div');
        spark.className = 'pq-crit-spark';
        let sx, sy, angle;
        if (i < 4) {
            const frac = (i + 0.5) / 4;
            sx = rect.left + rect.width * frac;
            sy = rect.top + 2;
            angle = -Math.PI / 2 + (frac - 0.5) * 0.7;
        } else if (i < 8) {
            const frac = (i - 4 + 0.5) / 4;
            sx = rect.left + rect.width * frac;
            sy = rect.bottom - 2;
            angle = Math.PI / 2 + (frac - 0.5) * 0.7;
        } else if (i === 8) {
            sx = rect.left + 2;
            sy = rect.top + rect.height * 0.5;
            angle = Math.PI;
        } else {
            sx = rect.right - 2;
            sy = rect.top + rect.height * 0.5;
            angle = 0;
        }
        const dist = 24 + (i % 3) * 8;
        const tx = Math.cos(angle) * dist;
        const ty = Math.sin(angle) * dist;
        const rotDeg = (angle * 180 / Math.PI) + 90;
        spark.style.left = sx.toFixed(1) + 'px';
        spark.style.top = sy.toFixed(1) + 'px';
        spark.style.setProperty('--tx', tx.toFixed(1) + 'px');
        spark.style.setProperty('--ty', ty.toFixed(1) + 'px');
        spark.style.setProperty('--rot', rotDeg.toFixed(1) + 'deg');
        document.body.appendChild(spark);
        let cleaned = false;
        const clean = () => {
            if (cleaned) return;
            cleaned = true;
            try { spark.remove(); } catch (_) {}
        };
        spark.addEventListener('animationend', clean, { once: true });
        setTimeout(clean, 450);
    }
}

function _pqPlayHoldTick(isCritArmed) {
    if (window.FX && !window.FX.wantSound()) return;
    try {
        if (window.HeartbeatAudio?.playUiSfx?.('holdTick', { crit: !!isCritArmed })) return;
        const ctx = _sharedSfxCtx();
        if (!ctx) return;
        const v = (window.FX && typeof window.FX.vol === 'function') ? window.FX.vol() : 0.7;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isCritArmed ? 880 : 659.25, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.045 * v, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
        osc.connect(g).connect(ctx.destination);
        osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
        osc.start(now);
        osc.stop(now + 0.032);
    } catch (_) {}
}

// Critical Hit Impact: unified crystalline felt transient + warm sub-bloom + wide Maj9 shimmer
function playSuperSound() {
    if (window.FX && !window.FX.wantSound()) return;
    try {
        try { window.HeartbeatAudio?.onSolveResult?.(true, Math.max(3, AppState.practiceCorrectStreak || 3)); } catch (_) {}
        if (window.HeartbeatAudio?.playUiSfx?.('super')) return;
        const ctx = _sharedSfxCtx();
        if (!ctx) return;
        const v = (window.FX && typeof window.FX.vol === 'function') ? window.FX.vol() : 0.7;
        const now = ctx.currentTime;
        const t0 = now + 0.032;

        const sub = ctx.createOscillator();
        const subG = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(118, t0);
        sub.frequency.exponentialRampToValueAtTime(46, t0 + 0.26);
        subG.gain.setValueAtTime(0.0001, t0);
        subG.gain.linearRampToValueAtTime(0.18 * v, t0 + 0.008);
        subG.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.38);
        sub.connect(subG).connect(ctx.destination);
        sub.onended = () => { try { sub.disconnect(); subG.disconnect(); } catch (_) {} };
        sub.start(t0); sub.stop(t0 + 0.42);

        [293.66, 369.99, 440.0, 554.37].forEach((f, i) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = i === 0 ? 'triangle' : 'sine';
            const startAt = t0 + i * 0.022;
            osc.frequency.setValueAtTime(f, startAt);
            g.gain.setValueAtTime(0.0001, startAt);
            g.gain.linearRampToValueAtTime(0.08 * v, startAt + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
            osc.connect(g).connect(ctx.destination);
            osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
            osc.start(startAt);
            osc.stop(t0 + 0.68);
        });
    } catch (e) { /* ignore */ }
}

function showNormalGlow() {
    if (window.FX && !window.FX.wantEffects()) return;
    _pqSpawnEdgeFlash('green-glow-overlay', 420);
    _pqFlashPace('pass');
    const stage = _pqActiveStage();
    if (stage) {
        const card = stage.querySelector('.answer-card.is-passed, .sr-result-banner.correct');
        if (card) _pqPulseClass(card, 'pq-fx-pass', 320);
        const diag = stage.querySelector('#pq-diag, .sr-top-meta');
        if (diag) _pqPulseClass(diag, 'pq-diag-pulse-pass', 320);
    }
}

function showSupercharged(opts = {}) {
    const _fxOn = !window.FX || window.FX.wantEffects();   // true when FX absent or effects ON
    const stage = _pqActiveStage();
    let card = null;
    if (stage && opts && opts.critLabel) {
        card = _pqStampCritCard(stage, opts.critLabel);
    } else if (stage) {
        card = stage.querySelector('.answer-card.is-passed, .sr-result-banner.correct');
    }
    if (_fxOn) {
        try {
            _pqSpawnEdgeFlash('supercharged-glow-overlay', 620);
            _pqFlashPace('crit');
            if (stage) {
                const shell = stage.querySelector('.pq-shell, .sr-practice-modal');
                if (shell) _pqPulseClass(shell, 'pq-fx-recoil', 180);
            }
            if (card) {
                _pqPulseClass(card, 'pq-fx-crit', 400);
                _spawnCritSparks(card);
            } else if (!stage) {
                _spawnCritSparks(null);
            }
        } catch (e) { console.error("Crit FX error:", e); }
    }
    if (!opts || opts.sound !== false) {
        try { if (typeof playSuperSound === 'function') playSuperSound(); } catch (e) {}   // self-gated by Sound
    }
    if ((!opts || opts.allowOverheat !== false) && Math.random() < 0.15 && typeof activateOverheat === 'function') activateOverheat();  // gameplay — never gated
}

// Streak-climbing luminous harmonic Rhodes/celesta interval (harmonically locked to live Flow key)
function playCorrectSound(streak) {
    if (window.FX && !window.FX.wantSound()) return;
    try {
        const st = Math.max(1, Number(streak != null ? streak : (AppState.practiceCorrectStreak || 1)) || 1);
        try { window.HeartbeatAudio?.onSolveResult?.(true, st); } catch (_) {}
        if (window.HeartbeatAudio?.playUiSfx?.('correct', { streak: st })) return;
        const ctx = _sharedSfxCtx();
        if (!ctx) return;
        const v = (window.FX && typeof window.FX.vol === 'function') ? window.FX.vol() : 0.7;
        const now = ctx.currentTime;
        const semis = [0, 2, 4, 7, 9, 12];
        const mult = Math.pow(2, semis[Math.min(5, st - 1)] / 12);

        const sub = ctx.createOscillator();
        const subG = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(112, now);
        sub.frequency.exponentialRampToValueAtTime(54, now + 0.12);
        subG.gain.setValueAtTime(0.0001, now);
        subG.gain.linearRampToValueAtTime(0.12 * v, now + 0.006);
        subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        sub.connect(subG).connect(ctx.destination);
        sub.onended = () => { try { sub.disconnect(); subG.disconnect(); } catch (_) {} };
        sub.start(now); sub.stop(now + 0.21);

        [440.0 * mult, 659.25 * mult].forEach((freq, i) => {
            const t = now + i * 0.056;
            const o1 = ctx.createOscillator();
            const o2 = ctx.createOscillator();
            const g1 = ctx.createGain();
            const g2 = ctx.createGain();
            o1.type = 'sine'; o2.type = 'sine';
            o1.frequency.setValueAtTime(freq, t);
            o2.frequency.setValueAtTime(freq * 2, t);
            g1.gain.setValueAtTime(0.0001, t);
            g1.gain.linearRampToValueAtTime((i === 0 ? 0.09 : 0.085) * v, t + 0.008);
            g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
            g2.gain.setValueAtTime(0.0001, t);
            g2.gain.linearRampToValueAtTime(0.02 * v, t + 0.006);
            g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
            o1.connect(g1).connect(ctx.destination);
            o2.connect(g2).connect(ctx.destination);
            o1.onended = () => { try { o1.disconnect(); g1.disconnect(); o2.disconnect(); g2.disconnect(); } catch (_) {} };
            o1.start(t); o2.start(t);
            o1.stop(t + 0.42); o2.stop(t + 0.20);
        });
    } catch (e) { /* ignore */ }
}

// Calm, tilt-proof muted marimba/felt double-knock (zero harsh buzz or vacuum drop)
function playWrongSound() {
    if (window.FX && !window.FX.wantSound()) return;
    try {
        try { window.HeartbeatAudio?.onSolveResult?.(false, 0); } catch (_) {}
        if (window.HeartbeatAudio?.playUiSfx?.('wrong')) return;
        const ctx = _sharedSfxCtx();
        if (!ctx) return;
        const v = (window.FX && typeof window.FX.vol === 'function') ? window.FX.vol() : 0.7;
        const now = ctx.currentTime;

        [246.94, 196.0].forEach((freq, i) => {
            const t = now + i * 0.076;
            const osc = ctx.createOscillator();
            const lp = ctx.createBiquadFilter();
            const g = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, t);
            osc.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 0.13);
            lp.type = 'lowpass';
            lp.frequency.value = 460;
            lp.Q.value = 0.7;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime((i === 0 ? 0.10 : 0.085) * v, t + 0.007);
            g.gain.exponentialRampToValueAtTime(0.0001, t + (i === 0 ? 0.12 : 0.16));
            osc.connect(lp).connect(g).connect(ctx.destination);
            osc.onended = () => { try { osc.disconnect(); lp.disconnect(); g.disconnect(); } catch (_) {} };
            osc.start(t); osc.stop(t + 0.19);
        });
    } catch (e) { /* ignore audio errors */ }
}

// ==================== PIXEL FIRE VISUALIZER ====================
window.overheatChaos = false;
// NOTE: The streak canvas / context are NO LONGER cached globally.
// The SR practice drawer (#sr-practice-overlay in matrix.js) dynamically
// constructs and destroys its own #streak-canvas on every invocation, so a
// global reference grabbed at load time would go stale the moment the drawer
// opens or closes. renderLoop() now resolves the active canvas on every
// animation frame (see below) and gracefully no-ops when none is visible.
let _streakRafScheduled = false;

const YELLOW_FRAMES = [
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOOYYYYYOOD ',' DROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','  DDDDDRRYYOODD ',' DRDDDDROYYYYOD ',' DROOOYYYYWYYOD ',' DROOYYYYWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DD       ','      DDRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRRYOORD  ','  DRD DDRYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOODD  ','    DDDDDDDD    ','                '],
    ['       DD       ','    DD DRRD     ','   DRRDDROODD   ','  DRRDDRRYOORD  ','  DRD DDRYYOORD ','  DD  DRRYYODD  ','     DDRROYYOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYWWWWYYDD ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['       DD       ','    DD DRRD     ','   DRRDDROODD   ','  DRRDDRRYOORD  ','  DRD DDRYYOORD ','  DD  DRRYYODD  ','     DDRROYYOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYWWWWYYDD ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDRRROORD  ','  DRD DDRYYOORD ','   DDDRRYYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROYYYYOD ',' DROOOOYYYYWYOD ',' DROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['    DD  DD      ','   DRRDRRRD     ','   DRRDROOODD   ','  DD DDRYYOORD  ','     DDRYYYOORD ','    DDRRYYYODD  ','   DDRROOYYYOD  ',' DRDDDROOYYYYOD ',' DROOYYYYWWYYOD ',' DDRYYYYWWWWYDD ','  DRYYWWWWWYD   ','  DRDYYWWWYOD   ','  DRDOOYYYYOD   ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','   DDDDRRYYOODD ','  RDDDDROYYYYOD ',' DROOOOYYYYYOOD ','  ROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDROOORDD  ','  DRDDRROOORRD  ','  DDDDDRRYYOODD ',' DRDDDDROYYYOOD ',' DROOOOYYYYYYOD ',' DROOYYYYWWYODD ','  ROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYWWWYDD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDRRYOORD  ','  DRRDDRYYOORD  ','  DRD DDRYYODD  ','  DDDDDRROYYOD  ',' DRDDDDROYYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDDRYYWWWWYDD  ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    D DRRRD     ','   DRDDRROODD   ','  DRRDDRRYOORD  ','  DRRDDRYYOORD  ','  DRD DDRYYODD  ','  DDDDDRROYYOD  ',' DRDDDDROYYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDDRYYWWWWYDD  ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOOYYYYYOOD ',' DROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
];

const BLUE_FRAMES = [
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOYYYYWYYOD ',' DROOYYYYWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','  DDDDDRRYYOODD ',' DRDDDDROYYYYOD ',' DROOOYYYYWYYOD ',' DROOYYYYWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DD       ','      DDRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRRYOORD  ','  DRD DDRYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOODD  ','    DDDDDDDD    ','                '],
    ['       DD       ','    DD DRRD     ','   DRRDDROODD   ','  DRRDDRRYOORD  ','  DRD DDRYYOORD ','  DD  DRRYYODD  ','     DDRROYYOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYWWWWYYDD ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDRRROORD  ','  DRD DDRYYOORD ','   DDDRRYYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROYYYYOD ',' DROOOOYYYYWYOD ',' DROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['    DD  DD      ','   DRRDRRRD     ','   DRRDROOODD   ','  DD DDRYYOORD  ','     DDRYYYOORD ','    DDRRYYYODD  ','   DDRROOYYYOD  ',' DRDDDROOYYYYOD ',' DROOYYYYWWYYOD ',' DDRYYYYWWWWYDD ','  DRYYWWWWWYD   ','  DRDYYWWWYOD   ','  DRDOOYYYYOD   ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','   DDDDRRYYOODD ','  RDDDDROYYYYOD ',' DROOOOYYYYYOOD ','  ROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','   RDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDROOORDD  ','  DRDDRROOORRD  ','  DDDDDRRYYOODD ',' DRDDDDROYYYOOD ',' DROOOOYYYYYYOD ',' DROOYYYYWWYODD ','  ROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYWWWYDD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    D DRRRD     ','   DRDDRROODD   ','  DRRDDRRYOORD  ','  DRRDDRYYOORD  ','  DRD DDRYYODD  ','  DDDDDRROYYOD  ',' DRDDDDROYYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDDRYYWWWWYDD  ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDDRYYWWWWYDD  ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
];

const PURPLE_FRAMES = [
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOOYYYYYOOD ',' DROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','  DDDDDRRYYOODD ',' DRDDDDROYYYYOD ',' DROOOYYYYWYYOD ',' DROOYYYYWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DD       ','      DDRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRRYOORD  ','  DRD DDRYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOODD  ','    DDDDDDDD    ','                '],
    ['       DD       ','    DD DRRD     ','   DRRDDROODD   ','  DRRDDRRYOORD  ','  DRD DDRYYOORD ','  DD  DRRYYODD  ','     DDRROYYOD  ',' DRDDDDROOYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDRRYYWWWWYYDD ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDRRROORD  ','  DRD DDRYYOORD ','   DDDRRYYYOODD ','   DDDDRRYYOOD  ',' DRDDDDROYYYYOD ',' DROOOOYYYYWYOD ',' DROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['    DD  DD      ','   DRRDRRRD     ','   DRRDROOODD   ','  DD DDRYYOORD  ','     DDRYYYOORD ','    DDRRYYYODD  ','   DDRROOYYYOD  ',' DRDDDROOYYYYOD ',' DROOYYYYWWYYOD ',' DDRYYYYWWWWYDD ','  DRYYWWWWWYD   ','  DRDYYWWWYOD   ','  DRDOOYYYYOD   ','   DRDOOOOODD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DROODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRDDDRRYYOODD ','   DDDDRRYYOODD ','  RDDDDROYYYYOD ',' DROOOOYYYYYOOD ','  ROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','   RDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    DD DRRD     ','   DRRDDRRODD   ','  DRRDDROOORDD  ','  DRDDRROOORRD  ','  DDDDDRRYYOODD ',' DRDDDDROYYYOOD ',' DROOOOYYYYYYOD ',' DROOYYYYWWYODD ','  ROYYYYWWWWYOD ',' DDDRYYYWWWWYDD ','  DRDYYYWWWYDD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['       DDD      ','    D DRRRD     ','   DRDDRROODD   ','  DRRDDRRYOORD  ','  DRRDDRYYOORD  ','  DRD DDRYYODD  ','  DDDDDRROYYOD  ',' DRDDDDROYYYYOD ',' DROOOYYYYWWYOD ',' DROYYYYWWWWYOD ',' DDDRYYWWWWYDD  ','  DRDYYYWWWYD   ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
    ['        DD      ','       DRRD     ','    DD DRDODD   ','   DRRDDRROORD  ','  DRRDDRROOORD  ','  DRD DRRYOODDD ','  DDDDDRRYYOODD ',' DRDDDDDROYYYOD ',' DROOOOYYYYYOOD ',' DROOYYYYWWYODD ',' DDDRYYYWWWWYDD ','  DRDYYYYWWWYD  ','  DRDOOYYWWYOD  ','   DRDOOOOOOD   ','    DDDDDDDD    ','                '],
];

const fireConfigs = {
    yellow: {
        palette: { 'D': '#780000', 'R': '#E63200', 'O': '#FF8A1F', 'Y': '#FFEC2B', 'W': '#FFFFFF' },
        frames: YELLOW_FRAMES,
        intensities: [0.62, 0.70, 0.66, 0.76, 0.82, 1.00, 0.84, 0.90, 0.68, 0.62],
        glow: (i) => {
            const s1 = Math.round(16 + 20 * i), o1 = (0.38 + 0.54 * i).toFixed(2);
            const s2 = Math.round(30 + 32 * i), o2 = (0.22 + 0.36 * i).toFixed(2);
            const s3 = Math.round(48 + 47 * i), o3 = (0.08 + 0.30 * i).toFixed(2);
            return `drop-shadow(0 0 ${s1}px rgba(230,50,0,${o1})) drop-shadow(0 0 ${s2}px rgba(255,138,31,${o2})) drop-shadow(0 0 ${s3}px rgba(255,175,35,${o3}))`;
        }
    },
    blue: {
        palette: { 'D': '#001a33', 'R': '#0055aa', 'O': '#00aaff', 'Y': '#99eeff', 'W': '#ffffff' },
        frames: BLUE_FRAMES,
        intensities: [0.62, 0.70, 0.66, 0.76, 0.82, 1.00, 0.84, 0.90, 0.68, 0.62],
        glow: (i) => {
            const s1 = Math.round(16 + 29 * i), o1 = (0.40 + 0.55 * i).toFixed(2);
            const s2 = Math.round(30 + 48 * i), o2 = (0.25 + 0.40 * i).toFixed(2);
            const s3 = Math.round(48 + 72 * i), o3 = (0.10 + 0.35 * i).toFixed(2);
            return `drop-shadow(0 0 ${s1}px rgba(0,85,170,${o1})) drop-shadow(0 0 ${s2}px rgba(0,170,255,${o2})) drop-shadow(0 0 ${s3}px rgba(100,200,255,${o3}))`;
        }
    },
    purple: {
        palette: { 'D': '#1a0033', 'R': '#5500aa', 'O': '#aa00ff', 'Y': '#dd99ff', 'W': '#ffffff' },
        frames: PURPLE_FRAMES,
        intensities: [0.62, 0.70, 0.66, 0.76, 0.82, 1.00, 0.84, 0.90, 0.68, 0.62],
        glow: (i) => {
            const s1 = Math.round(20 + 34 * i), o1 = (0.45 + 0.55 * i).toFixed(2);
            const s2 = Math.round(40 + 53 * i), o2 = (0.30 + 0.45 * i).toFixed(2);
            const s3 = Math.round(60 + 83 * i), o3 = (0.12 + 0.38 * i).toFixed(2);
            return `drop-shadow(0 0 ${s1}px rgba(85,0,170,${o1})) drop-shadow(0 0 ${s2}px rgba(170,0,255,${o2})) drop-shadow(0 0 ${s3}px rgba(200,100,255,${o3}))`;
        }
    }
};

function spawnParticles(config) {
    const baseCount = Math.floor(Math.random() * 4);
    const count = window.overheatChaos ? baseCount * 3 : baseCount;
    for (let i = 0; i < count; i++) {
        const spawnX = 4.5 + Math.random() * 7;
        const spawnY = 0.5 + Math.random() * 5.5;
        const roll = Math.random();
        let color;
        if (window.overheatChaos) {
            if (roll < 0.3) color = 'W';
            else if (roll < 0.7) color = 'Y';
            else color = 'O';
        } else {
            if (roll < 0.06) color = 'W';
            else if (roll < 0.40) color = 'Y';
            else if (roll < 0.75) color = 'O';
            else color = 'R';
        }
        const vx = (Math.random() - 0.48) * 0.45 * (window.overheatChaos ? 3 : 1);
        const vy = -(0.18 + Math.random() * 0.7) * (window.overheatChaos ? 3 : 1);
        particles.push({
            x: spawnX, y: spawnY,
            vx, vy,
            life: 10 + Math.floor(Math.random() * 22),
            maxLife: 10 + Math.floor(Math.random() * 22),
            color: color
        });
    }
}

function updateParticles(config) {
    for (let p of particles) {
        p.x += p.vx; p.y += p.vy; p.life--;
        const frac = p.life / p.maxLife;
        if (frac < 0.15 && p.color === 'R') p.color = 'D';
        else if (frac < 0.30 && p.color === 'O') p.color = 'R';
        else if (frac < 0.45 && p.color === 'Y') p.color = 'O';
        else if (frac < 0.55 && p.color === 'W') p.color = 'Y';
    }
    particles = particles.filter(p => p.life > 0 && p.y >= -2 && p.y < 18 && p.x >= -2 && p.x < 18 && config.palette[p.color]);
}

function drawParticles(config, ctx) {
    if (!ctx) return;
    for (let p of particles) {
        const gx = Math.round(p.x), gy = Math.round(p.y);
        if (gx >= 0 && gx < 16 && gy >= 0 && gy < 16 && config.palette[p.color]) {
            ctx.fillStyle = config.palette[p.color];
            ctx.fillRect(gx, gy, 1, 1);
        }
    }
}

function getConfigForStreak(streak) {
    if (streak >= 5) return fireConfigs.purple;
    if (streak >= 3) return fireConfigs.blue;
    if (streak >= 1) return fireConfigs.yellow;
    return null;
}

// Resolve the currently-visible streak canvas on demand.
//
// The standard Question Practice modal (#practice-modal in index.html) ships a
// permanent <canvas id="streak-canvas"> that is merely hidden via display:none
// when the modal is closed. The SR practice drawer (matrix.js) injects a SECOND
// element (#sr-streak-canvas) while it is open and removes it again on close.
// We scan both and pick the first instance whose layout box is actually
// visible (offsetParent !== null). This lets a single renderLoop drive the
// pixel flame regardless of which practice surface is on screen, with zero
// stale references and no duplicate DOM ids.
function _resolveActiveStreakCanvas() {
    const all = document.querySelectorAll('#streak-canvas, #sr-streak-canvas');
    for (const c of all) {
        if (c.offsetParent !== null) return c;
    }
    // No visible canvas. Return the first match (if any) so callers can detect
    // "element exists but hidden" vs "element missing entirely" if they need to.
    return all[0] || null;
}

function renderLoop(timestamp) {
    // Dynamically resolve the streak canvas on EVERY frame. The SR practice
    // drawer constructs/destroys its DOM on invocation, so any cached reference
    // would go stale.
    const streakCanvas = _resolveActiveStreakCanvas();
    if (!streakCanvas || streakCanvas.offsetParent === null || document.hidden) {
        // No visible canvas on this tick (or the tab is backgrounded) — stop
        // the loop entirely instead of spinning at 60fps forever (battery).
        // _ensureStreakLoop() restarts it when a canvas actually appears.
        particles = [];
        currentFrame = 0;
        lastTime = 0;
        currentIntensity = 0.62;
        _streakRafScheduled = false;
        return;
    }
    // ── Accelerated 2D context ──
    // { alpha:true } keeps the canvas composited with transparency so the
    // pixel-flame can overlay the modal header. { desynchronized:true } lets
    // the GPU present the framebuffer out-of-band with the DOM event loop,
    // halving input→pixels latency on ProMotion displays. willReadFrequently
    // is explicitly FALSE so the browser keeps the canvas on the GPU texture
    // fast-path instead of forcing a readback-CPU bitmap (which would stall
    // the compositor every frame).
    // Yield GPU/filter budget while Apple Pencil is actively touching the glass
    if (typeof window !== 'undefined' && window.__pkPencilActive) {
        _streakRafScheduled = true;
        requestAnimationFrame(renderLoop);
        return;
    }

    const streakCtx = streakCanvas.getContext('2d', {
        alpha: true, desynchronized: true, willReadFrequently: false,
    });
    if (!streakCtx) {
        _streakRafScheduled = true;
        requestAnimationFrame(renderLoop);
        return;
    }

    const config = getConfigForStreak(AppState.practiceCorrectStreak);
    if (!config) {
        streakCtx.clearRect(0, 0, 16, 16);
        streakCanvas.style.filter = 'none';
        particles = [];
        lastTime = timestamp;
        _streakRafScheduled = true;
        requestAnimationFrame(renderLoop);
        return;
    }
    if (!lastTime) lastTime = timestamp;
    const elapsed = timestamp - lastTime;
    const currentDelay = window.overheatChaos ? 50 : 160;
    if (elapsed >= currentDelay) {
        lastTime = timestamp;
        currentFrame = (currentFrame + 1) % config.frames.length;
        const targetIntensity = config.intensities[currentFrame];
        currentIntensity = currentIntensity * 0.3 + targetIntensity * 0.7;

        streakCanvas.style.filter = config.glow(currentIntensity);
        streakCtx.clearRect(0, 0, 16, 16);
        const frameData = config.frames[currentFrame];
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
            const ch = frameData[y][x];
            if (ch !== ' ') {
                streakCtx.fillStyle = config.palette[ch];
                streakCtx.fillRect(x, y, 1, 1);
            }
        }
        spawnParticles(config);
        updateParticles(config);
        drawParticles(config, streakCtx);
    }
    _streakRafScheduled = true;
    requestAnimationFrame(renderLoop);
}

// Kick off the render loop on demand only — it self-stops when no visible
// canvas exists (battery), so starting it before any drawer/modal opens costs
// exactly one cheap no-op frame.
function _ensureStreakLoop() {
    if (_streakRafScheduled) return;
    _streakRafScheduled = true;
    requestAnimationFrame(renderLoop);
}

// Restart the loop when a streak canvas enters the DOM (SR practice drawer
// injects #sr-streak-canvas dynamically) or when the practice modal opens.
try {
    new MutationObserver(() => {
        if (document.getElementById('streak-canvas') || document.getElementById('sr-streak-canvas')) {
            _ensureStreakLoop();
        }
    }).observe(document.documentElement, { childList: true, subtree: true });
} catch (_) {}
document.addEventListener('visibilitychange', () => { if (!document.hidden) _ensureStreakLoop(); });
window._ensureStreakLoop = _ensureStreakLoop;

export function updateStreakVisualizer() {
    const idle = (Number(AppState.practiceCorrectStreak) || 0) <= 0;
    const numberEl = document.getElementById('streak-number');
    if (numberEl) numberEl.textContent = AppState.practiceCorrectStreak;
    const srNumberEl = document.getElementById('sr-streak-number');
    if (srNumberEl) srNumberEl.textContent = AppState.practiceCorrectStreak;
    const viz = document.getElementById('streak-visualizer');
    if (viz) viz.classList.toggle('is-idle', idle);
    const srViz = document.getElementById('sr-streak-visualizer');
    if (srViz) srViz.classList.toggle('is-idle', idle);
}

// Show the HUD streak badge for 10s after a graded answer (correct or wrong),
// then fade it back out. Called from the practiceSubmit / follow-up patches so
// the streak feedback is a transient signal instead of permanent header chrome.
function _flashStreakBadge() {
    const viz = document.getElementById('streak-visualizer');
    if (!viz) return;
    viz.classList.add('streak-flash');
    clearTimeout(window.__streakFlashTimer);
    window.__streakFlashTimer = setTimeout(() => {
        viz.classList.remove('streak-flash');
        window.__streakFlashTimer = null;
    }, 10000);
}

export function activateOverheat() {
    if (overheatActive) return;
    overheatActive = true;
    overheatUsed = false;
    overheatUntil = Date.now() + 300000;
    document.body.classList.add('overheat-active');
    window.overheatChaos = true;
    if (overheatTimeout) clearTimeout(overheatTimeout);
    overheatTimeout = setTimeout(deactivateOverheat, 300000);
}

export function deactivateOverheat() {
    overheatActive = false;
    overheatUntil = null;
    overheatUsed = false;
    document.body.classList.remove('overheat-active');
    window.overheatChaos = false;
    if (overheatTimeout) {
        clearTimeout(overheatTimeout);
        overheatTimeout = null;
    }
}

// ==================== IIFE PATCHES ====================
// Patch practiceSubmit to add celebration effects and streak logic
(function () {
    const originalSubmit = practiceSubmit;
    practiceSubmit = function () {
        const wasUnsolved = AppState.currentQ && AppState.currentQ.status === 'unsolved';
        const wasSolved = AppState.currentQ && AppState.currentQ.status === 'solved';

        originalSubmit();

        const _out = AppState._pqLastSubmitOutcome;
        if (_out && _out.isRematch) {
            if (_out.isCorrect) {
                showNormalGlow();
                playCorrectSound(Math.max(1, AppState.practiceCorrectStreak || 1));
            } else {
                AppState.practiceCorrectStreak = 0;
                triggerRedFlash();
                playWrongSound();
            }
            updateStreakVisualizer();
            _flashStreakBadge();
            return;
        }

        const statusNow = AppState.currentQ && AppState.currentQ.status;

        const isWrong = (wasUnsolved && statusNow !== 'solved' && statusNow !== 'unsolved') ||
            ['wrong', 'incorrect', 'error', 'failed', 'missed'].includes(statusNow);

        if (isWrong) {
            // NOTE: no changeCount() here — wrong answers must not inflate the
            // daily solved counter / error-matrix totals / streak data.
            if (AppState._pqCritByIdx) delete AppState._pqCritByIdx[AppState.currentPracticeIndex];

            AppState.practiceCorrectStreak = 0;
            if (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function') {
                AppState._ckComboBreak = false;
                window.CK_ENGINE.onSolve({ correct: false, q: AppState.currentQ, isVault: false });
            } else {
                AppState._ckComboBreak = true;
            }
            triggerRedFlash();
            playWrongSound();
        }
        else if (statusNow === 'solved' && !wasSolved) {
            AppState.practiceCorrectStreak++;
            const _justBounty = !!window._justWonBounty;
            let forceCritLabel = null;
            if (_justBounty) {
                window._justWonBounty = false;
            } else if (overheatActive && !overheatUsed) {
                changeCount(AppState.currentQ.subject, 2);
                _pqBumpSolvedDelta(2);
                overheatUsed = true;
                deactivateOverheat();
                forceCritLabel = 'OVERHEAT';
            } else if (AppState.bounty && AppState.bounty.payoffCount > 0) {
                AppState.bounty.payoffCount--;
                saveAllAsync().catch(console.error);
                forceCritLabel = 'BOUNTY';
            }

            const ckRes = (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function')
                ? window.CK_ENGINE.onSolve({
                    correct: true,
                    q: AppState.currentQ,
                    secs: AppState.practiceSeconds || 0,
                    targetSecs: AppState._pqTargetSecs || (typeof _eloTargetSeconds === 'function' ? _eloTargetSeconds(AppState.currentQ) : 180),
                    isVault: false,
                    forceCritLabel,
                    suppressCrit: _justBounty
                })
                : null;

            if (ckRes && ckRes.crit && !_justBounty) {
                AppState._pqCritByIdx = AppState._pqCritByIdx || {};
                AppState._pqCritByIdx[AppState.currentPracticeIndex] = ckRes.critLabel;
                _pqStampCritCard(document.getElementById('practice-modal'), ckRes.critLabel);
                showSupercharged({ sound: true, critLabel: ckRes.critLabel });
            } else {
                showNormalGlow();
                playCorrectSound(AppState.practiceCorrectStreak);
            }
        }

        updateStreakVisualizer();
        _flashStreakBadge();
    };
})();

// Patch addTextQuestionFollowUp to add effects
(function () {
    const originalFollowUp = addTextQuestionFollowUp;
    addTextQuestionFollowUp = function () {
        originalFollowUp();

        const correctBtn = document.getElementById('text-correct-btn');
        const wrongBtn = document.getElementById('text-wrong-btn');

        if (correctBtn) {
            const originalCorrectClick = correctBtn.onclick;
            correctBtn.onclick = () => {
                if (originalCorrectClick) originalCorrectClick();
                const _out = AppState._pqLastSubmitOutcome;
                if (_out && _out.isRematch) {
                    showNormalGlow();
                    playCorrectSound(Math.max(1, AppState.practiceCorrectStreak || 1));
                    updateStreakVisualizer();
                    _flashStreakBadge();
                    return;
                }
                AppState.practiceCorrectStreak++;
                const _justBounty = !!window._justWonBounty;
                let forceCritLabel = null;
                if (_justBounty) {
                    window._justWonBounty = false;
                } else if (AppState.bounty && AppState.bounty.payoffCount > 0) {
                    AppState.bounty.payoffCount--;
                    saveAllAsync().catch(console.error);
                    forceCritLabel = 'BOUNTY';
                } else if (overheatActive && !overheatUsed) {
                    const _ohSubj = normSubjKeyStrict(AppState.currentQ && AppState.currentQ.subject);
                    if (_ohSubj) {
                        changeCount(_ohSubj, 2);
                        _pqBumpSolvedDelta(2);
                        AppState.currentQ._solvedCredit = (Number(AppState.currentQ._solvedCredit) || 0) + 2;
                    }
                    overheatUsed = true;
                    deactivateOverheat();
                    forceCritLabel = 'OVERHEAT';
                }

                const secs = AppState._frozenTextQSeconds || AppState.practiceSeconds || 0;
                const ckRes = (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function')
                    ? window.CK_ENGINE.onSolve({
                        correct: true,
                        q: AppState.currentQ,
                        secs,
                        targetSecs: AppState._pqTargetSecs || (typeof _eloTargetSeconds === 'function' ? _eloTargetSeconds(AppState.currentQ) : 180),
                        isVault: false,
                        forceCritLabel,
                        suppressCrit: _justBounty
                    })
                    : null;

                if (ckRes && ckRes.crit && !_justBounty) {
                    AppState._pqCritByIdx = AppState._pqCritByIdx || {};
                    AppState._pqCritByIdx[AppState.currentPracticeIndex] = ckRes.critLabel;
                    _pqStampCritCard(document.getElementById('practice-modal'), ckRes.critLabel);
                    showSupercharged({ sound: true, critLabel: ckRes.critLabel });
                } else {
                    showNormalGlow();
                    playCorrectSound(AppState.practiceCorrectStreak);
                }
                updateStreakVisualizer();
                _flashStreakBadge();
            };
        }

        if (wrongBtn) {
            const originalWrongClick = wrongBtn.onclick;
            wrongBtn.onclick = () => {
                const _isRm = Boolean(_pqIsActiveRematch(AppState.currentQ, AppState.currentPracticeIndex));
                // Wrong follow-up answer — deliberately NOT counted as solved.
                if (AppState._pqCritByIdx) delete AppState._pqCritByIdx[AppState.currentPracticeIndex];

                AppState.practiceCorrectStreak = 0;
                if (!_isRm) {
                    if (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function') {
                        AppState._ckComboBreak = false;
                        window.CK_ENGINE.onSolve({ correct: false, q: AppState.currentQ, isVault: false });
                    } else {
                        AppState._ckComboBreak = true;
                    }
                }

                if (originalWrongClick) originalWrongClick();
                triggerRedFlash();
                playWrongSound();
                updateStreakVisualizer();
                _flashStreakBadge();
            };
        }
    };
})();

updateStreakVisualizer();

// ==================== DAILY ROLLOVER ====================
// Counter reset shared by the boot path and the live midnight watcher,
// so a tab left open across midnight also resets the daily counts.
//
// ── Day-settlement sentinel (fixes same-day counter wipes) ────────────────
// This dedicated key records the last day the cycle ACTUALLY completed and is
// the boot gate. For pre-fix installs it seeds from the legacy day guard
// (jeemax_boot_seq_date) so the first post-fix boot can't wipe a same-day
// session either.
const LS_BRIEFING_GUARD = 'jeemax_boot_seq_date';

async function _markDaySettled(todayStr) {
    try { localStorage.setItem(LS_LAST_SETTLED, todayStr); } catch (_) {}
    try { await idbSet(LS_LAST_SETTLED, todayStr); } catch (_) {}
}

async function _readLastSettledDay() {
    // IDB is the source of truth; the LS mirror covers private-mode/eviction.
    try {
        const idb = await idbGet(LS_LAST_SETTLED);
        if (typeof idb === 'string' && idb) return idb;
    } catch (_) {}
    try {
        const ls = localStorage.getItem(LS_LAST_SETTLED);
        if (ls) return ls;
    } catch (_) {}
    // Pre-fix installs: the briefing guard is the last day the cycle ran.
    try {
        const legacy = localStorage.getItem(LS_BRIEFING_GUARD);
        if (legacy) return legacy;
    } catch (_) {}
    return null;
}

async function runNewDayCycle(todayStr) {
    // Flush tracking parameters for the new daily matrix cycle
    snapshotCumDayStart();
    // Fold yesterday's live counters into the permanent ledger BEFORE zeroing
    // them: a solve at 23:59:59 whose save lands after the reset would
    // otherwise be credited to neither day (or pollute the fresh day).
    const _prevDay = new Date();
    _prevDay.setDate(_prevDay.getDate() - 1);
    try { await settleDayCounters(_prevDay.getFullYear() + '-' + String(_prevDay.getMonth() + 1).padStart(2, '0') + '-' + String(_prevDay.getDate()).padStart(2, '0')); } catch (_) {}
    solved.physics = 0;
    solved.chemistry = 0;
    solved.maths = 0;
    studySecs.physics = 0;
    studySecs.chemistry = 0;
    studySecs.maths = 0;
    // Reset CNS AFTER studySecs are zeroed so the new day's baseline snapshots 0, not yesterday's total.
    try { CNSLoad.resetDaily(); } catch (_) {}
    try { _updateBioGuardBeacon(); } catch (_) {}

    await saveAllAsync().catch(console.error);
    // Mark the day settled ONLY after the zeroing+save committed — a crash
    // mid-cycle must not skip the next boot's cycle (re-running is idempotent:
    // settleDayCounters takes a max, and the counters are already zero).
    try { await _markDaySettled(todayStr); } catch (_) {}
    _resetMoodCapacity();
    updateUI();
}

// Live midnight rollover watcher: an app left open across midnight resets the
// daily counters without a reload (same new-day cycle as the boot path).
let _midnightWatcherStarted = false;
function startMidnightRolloverWatcher() {
    if (_midnightWatcherStarted) return;
    _midnightWatcherStarted = true;
    let lastSeen = todayLocalKey();
    const checkRollover = () => {
        const now = todayLocalKey();
        if (now !== lastSeen) {
            lastSeen = now;
            runNewDayCycle(now).catch(() => {});
        }
    };
    setInterval(checkRollover, 30000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkRollover();
    });
    window.addEventListener('focus', checkRollover);
}

// ==================== INITIALIZATION ====================
async function initApp() {
    try { _renderCalibrationReport(); } catch (_) {}
    try { updateQuickLaunchAndArena(); } catch (_) {}
    // Register UI callbacks so storage.js can call back into app.js
    // ── View-gated hot-reloads ──
    // changeCount() fires renderGraph + renderErrorMatrixFromBank on EVERY
    // solve. When the user is inside the practice modal neither view is on
    // screen, yet each call rebuilds the whole SVG / error-card DOM — that
    // grows with the bank and is pure waste on a slow iPad. Gate each heavy
    // render to its own view-section; switchTab() re-renders on entry, so
    // nothing ever goes stale.
    const _viewActive = (viewId) => {
        const v = document.getElementById('view-' + viewId);
        return !!(v && v.classList.contains('active'));
    };
    registerUiCallbacks({
        lockTargetsOnly,
        updateUI,
        updateStudyTimeHeader: () => {
            import('./pomodoro.js').then(m => m.updateStudyTimeHeader());
        },
        renderErrorMatrixFromBank: () => {
            if (_viewActive('errors')) import('./matrix.js').then(m => m.renderErrorMatrixFromBank());
        },
    });

    await loadDataAsync();
    try { renderGeminiKeysUI(); } catch (_) {}
    try { initIdentityMedia(); } catch (e) { console.error('[initApp] IdentityMedia init fault:', e); }
    try { await Heartbeat.init(); } catch (e) { console.error('[initApp] Heartbeat boot fault:', e); }
    const _bootFlatlined = !!(Heartbeat.isFlatlined && Heartbeat.isFlatlined());
    try { _renderCalibrationReport(); } catch (_) {}
    try { updateQuickLaunchAndArena(); } catch (_) {}

    // Restore the permanent daily solved-count store from IndexedDB (merge into
    // localStorage + today's live counters), in case localStorage was cleared.
    try { await restoreDailyForestFromIDB(); } catch (_) {}

    // ── One-time cross-chapter duplicate cleanup ──
    // The bank is hydrated above; silently remove any copies the old
    // chapter-scoped dedupe spread across chapters. Idempotent + non-blocking.
    _autoPurgeDuplicateQuestions();

    // ── One-time mock ghost cleanup ──
    // Pre-label uploads left mock questions with stale/null chapters and
    // deleted papers left stamped orphans: relabel what still belongs to a
    // live paper (`Mock: <name>` tiles), permanently remove the rest.
    try { cleanupMockOrphans(); } catch (_) {}

    _resetMoodCapacity();

    // Verify day rollover — gated on the last successfully settled day.
    // NOTE: the Directive boot below must stay AFTER this check — on a day
    // turn, runNewDayCycle settles (archives) the directive state, and an
    // ensureToday() that ran first would create an empty "today" that then
    // got archived as a false miss.
    const todayStr = todayLocalKey();
    const lastSettled = await _readLastSettledDay();

    if (!_bootFlatlined && lastSettled !== todayStr) {
        await runNewDayCycle(todayStr);
    }

    if (!_bootFlatlined) {
        restoreDailyCountsIntoSolved();
        // Boot-perf [AUDIT P2]: don't block the rest of init (graph, HUD, widgets)
        // on the save coalescer's 600ms trailing window. The commit still lands —
        // pagehide/visibilitychange flush guarantees it — the UI just stops
        // waiting for it.
        saveAllAsync().catch(console.error);
    }
    startMidnightRolloverWatcher();

    const visBeaker = document.getElementById('vis-beaker');
    if (visBeaker) visBeaker.style.display = 'none';
    const visBar = document.getElementById('vis-bar');
    if (visBar) visBar.style.display = 'block';

    const d = new Date();
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const topDate = document.getElementById('top-date');
    if (topDate) {
        topDate.textContent = `${d.getDate()} ${monthNames[d.getMonth()]} ${d.getFullYear()}`;
    }

    updateUI();

    // ── Daily Bounty: assign today's (if due) and surface the rail trigger.
    // Boot used to assign silently with zero reachable opener — dead feature.
    try { assignDailyBountyIfNeeded(); } catch (_) {}
    try { refreshBountyRail(); } catch (_) {}

    // Restore the last-used pomodoro setup (subject / study / break / rounds /
    // stopwatch / dynamic) onto the Focus Mode inputs BEFORE resetPomoUI paints
    // the idle timer display, so the shown duration matches the restored config.
    try { applyPomoConfig(); } catch (_) { /* never block initApp */ }
    resetPomoUI();
    updateStreakVisualizer();

    // ── Cognitive MMR Matrix: explicit initial hydration. updateUI() above
    // already calls renderEloMatrix(), but we re-run it here after the full
    // init pipeline so the profile row + subject monitors are guaranteed to
    // exist even if the dashboard DOM wasn't fully painted during updateUI. ──
    try { renderEloMatrix(); } catch (_) { /* never block initApp */ }

    // NEW: initialise the error resolution dashboard once data is ready.
    // Guarded — a corrupt historyLog.timestamp or a missing container must
    // never abort initApp (the global math watchdog attaches independently).
    try {
        renderErrorResolutionDashboard();
    } catch (_) { /* never block initApp */ }

    // Google Drive sync permanently disabled (local-only Heartbeat storage).
}

document.addEventListener('DOMContentLoaded', initApp);


// ==================== AI MATRIX DUMP (Export raw data for Google Gemini) ====================

/**
 * Populate the AI Dump modal with subject→chapter checkboxes.
 * Called lazily when the modal opens.
 */
/**
 * Shared chapter-scope picker renderer. Used by the Smart Mistake Report
 * modal (#ai-dump-chapter-list) and the Mock Studio weak-points panel — both
 * need the same subject-grouped checkbox list over the bank's chapters.
 * opts: { ctxSubject, precheckWeak, onChange }
 */
function _renderChapterScopePicker(listEl, opts = {}) {
    if (!listEl) return;
    const map = {};
    AppState.questionBank.forEach(q => {
        const subj = q.subject || 'Uncategorized';
        const ch = q.chapter || 'Uncategorized';
        const key = subj + '||' + ch;
        if (!map[key]) map[key] = { subject: subj, chapter: ch, count: 0, errorCount: 0 };
        map[key].count++;
        if (q.errorReason && (q.status === 'error' || q.status === 'solved' || q.status === 'wrong')) {
            map[key].errorCount++;
        }
    });

    const entries = Object.values(map);
    if (entries.length === 0) {
        listEl.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:20px;">No chapters found. Add some questions first.</p>';
        return;
    }

    const bySubject = {};
    entries.forEach(e => {
        if (!bySubject[e.subject]) bySubject[e.subject] = [];
        bySubject[e.subject].push(e);
    });

    const ctxSubj = opts.ctxSubject ? String(opts.ctxSubject).toLowerCase() : null;
    // Weak-first pre-check: chapters that already produced logged errors get
    // ticked automatically (capped) so the analysis is never empty on arrival.
    const weakSet = new Set(
        entries.filter(e => e.errorCount > 0)
            .sort((a, b) => b.errorCount - a.errorCount)
            .slice(0, 8)
            .map(e => e.subject.toLowerCase() + '||' + String(e.chapter).toLowerCase())
    );
    let html = '';
    for (const [subj, chapters] of Object.entries(bySubject)) {
        const glyphHtml = (typeof window.__glyph === 'function')
            ? window.__glyph(subj.toLowerCase(), 'g-xs')
            : '';
        html += `<div style="margin-bottom:12px;">`;
        html += `<div style="font-weight:700;font-size:13px;letter-spacing:.04em;margin-bottom:6px;color:var(--accent-primary);display:flex;align-items:center;gap:6px;">${glyphHtml}<span>${escapeHtml(subj.toUpperCase())}</span></div>`;
        chapters.forEach(c => {
            const checked = ctxSubj
                ? (subj.toLowerCase() === ctxSubj)
                : (opts.precheckWeak && weakSet.has(subj.toLowerCase() + '||' + String(c.chapter).toLowerCase()));
            html += `<label style="display:flex;align-items:center;gap:8px;padding:4px 6px;font-size:13px;cursor:pointer;border-radius:4px;">
                <input type="checkbox" ${checked ? 'checked' : ''} data-dump-subj="${escapeAttribute(subj)}" data-dump-chapter="${escapeAttribute(c.chapter)}" style="accent-color:var(--accent-primary);">
                ${escapeHtml(c.chapter)} <span style="color:var(--text-muted);font-size:11px;margin-left:auto;">${c.count} Qs${c.errorCount > 0 ? ' · ' + c.errorCount + ' err' : ''}</span>
            </label>`;
        });
        html += `</div>`;
    }
    listEl.innerHTML = html;

    if (opts.onChange && !listEl.dataset.rpWired) {
        listEl.dataset.rpWired = '1';
        listEl.addEventListener('change', () => opts.onChange());
    }
}

window.populateAiDumpChapters = function () {
    const listEl = document.getElementById('ai-dump-chapter-list');
    if (!listEl) return;

    // Mock Studio linking context → pre-check only that subject's chapters so
    // the report (and any dump pasted next) scopes to the panel being filled.
    const ctxSubj = AppState.mockDraftContext ? String(AppState.mockDraftContext.subject || '').toLowerCase() : null;
    let bannerEl = document.getElementById('ai-dump-mock-banner');
    if (ctxSubj) {
        if (!bannerEl) {
            bannerEl = document.createElement('div');
            bannerEl.id = 'ai-dump-mock-banner';
            bannerEl.className = 'rp-banner';
            listEl.parentElement.insertBefore(bannerEl, listEl);
        }
        bannerEl.innerHTML = '🔗 Mock-link active — scoping to <b>' + escapeHtml(ctxSubj.toUpperCase()) + '</b>; other subjects unchecked.';
    } else if (bannerEl) {
        bannerEl.remove();
    }
    _renderChapterScopePicker(listEl, { ctxSubject: ctxSubj, onChange: () => window.renderAiDumpPreview() });
    window.renderAiDumpPreview();
};

/** Select or deselect all chapter checkboxes. */
window.selectAllDumpChapters = function (select) {
    const checks = document.querySelectorAll('#ai-dump-chapter-list input[type="checkbox"]');
    checks.forEach(cb => { cb.checked = select; });
    window.renderAiDumpPreview();
};

/**
 * Shared scope gatherer for the AI Dump modal: reads the checked chapter
 * checkboxes into a flat, enriched question list plus its human label.
 * Returns null when nothing is selected (alerts unless silent=true — the
 * live preview passes silent and shows an inline nudge instead).
 */
function _gatherDumpScopeQuestions(silent, listEl) {
    if (!listEl) listEl = document.getElementById('ai-dump-chapter-list');
    if (!listEl) {
        if (!silent) alert('Select at least one chapter to export.');
        return null;
    }
    const checks = listEl.querySelectorAll('input[type="checkbox"][data-dump-subj]:checked');
    if (checks.length === 0) {
        if (!silent) alert('Select at least one chapter to export.');
        return null;
    }

    const selected = [];
    checks.forEach(cb => {
        selected.push({
            subject: cb.getAttribute('data-dump-subj'),
            chapter: cb.getAttribute('data-dump-chapter'),
        });
    });

    // Gather ALL questions in selected chapters (with or without errors — full context)
    const results = [];
    const raw = []; // untouched bank objects — what the report engine consumes
    selected.forEach(({ subject, chapter }) => {
        const qs = AppState.questionBank.filter(q =>
            (q.subject || '').toLowerCase() === subject.toLowerCase() &&
            (q.chapter || '').toLowerCase() === chapter.toLowerCase()
        );
        qs.forEach((q, idx) => {
            raw.push(q);
            const historySummary = (q.historyLogs || []).map(log => {
                const ft = parseFrictionTypes(log.frictionTypes);
                return {
                    date: log.timestamp ? log.timestamp.slice(0, 10) : 'unknown',
                    result: log.result || 'unknown',
                    autonomy: log.autonomy || 'unknown',
                    timeMins: log.timeSpentMins || 0,
                    friction: ft.join(', ') || 'none',
                };
            });

            results.push({
                index: idx + 1,
                subject: q.subject || 'unknown',
                chapter: q.chapter || 'unknown',
                questionText: q.extractedText || '(no text)',
                options: q.options || [],
                correctAnswer: q.correctAnswer || '',
                type: q.type || 'text',
                solution: q.solution || '(no solution)',
                hint: q.hint || '(no hint)',
                errorReason: q.errorReason || 'none',
                status: q.status || 'unknown',
                tags: q.tags || [],
                qElo: _safeQElo(q),
                easeFactor: (typeof q.easeFactor === 'number' && isFinite(q.easeFactor)) ? q.easeFactor : 2.5,
                currentInterval: Number(q.currentInterval) || 0,
                isMastered: q.isMastered || false,
                attemptTimeline: historySummary,
                totalAttempts: historySummary.length,
            });
        });
    });

    if (!results.length) {
        alert('No questions found in selected chapters.');
        return null;
    }
    return { selected, results, raw };
}

// ═══ Smart Mistake Report — live inline preview + compact download (primary) ═══

/**
 * Render the aggregated tag × difficulty analysis directly under the chapter
 * list. Silent nudge when nothing is checked; recomputed by the change
 * listener wired in populateAiDumpChapters().
 */
window.renderAiDumpPreview = function () {
    const box = document.getElementById('ai-dump-report-preview');
    if (!box) return;
    const scope = _gatherDumpScopeQuestions(true);
    if (!scope) {
        box.innerHTML = '<div class="rp-empty">Tick some chapters above — the analysis builds itself here.</div>';
        return;
    }
    const scopeLabel = scope.selected.map(s => s.subject + ' › ' + s.chapter).join(', ');
    const report = buildMistakeReport(scope.raw, {
        scopeText: scopeLabel,
        elo: AppState.elo || {},
        // ── Cognitive Cortex v3: per-tag leak chips in the tag leaderboard.
        // Profiles are recomputed over the scoped slice (cheap, pure) so the
        // preview stays honest to exactly what the user ticked. ──
        tagLeakFn: (label) => {
            try {
                const { profiles } = computeTagProfiles(scope.raw, {});
                return leakOf(profiles, 'p:' + normalizeTag(label));
            } catch (_) { return null; }
        },
    });
    box.innerHTML = renderReportHtml(report, { maxTags: 12 });
};

// ═══ Weak-points panel — embeddable chapter-scope analysis (Mock Studio) ═══
// Same chapter picker + mistake engine as the Smart Mistake Report modal,
// rendered inline in the mocks view so "pick chapters → see what's weak →
// build a targeted paper" is one flow. The modal stays for exports.

/**
 * Mount a chapter picker + live mistake analysis into `root`. The panel owns
 * two child slots: .wp-chapters (checkbox list) and .wp-preview (report).
 */
window.renderWeakPointsPanel = function (root) {
    if (!root) return;
    root.innerHTML =
        '<div class="mk-note" style="margin-top:0;">Tick the chapters you care about — chapters with logged Vault errors are pre-ticked. The mistake engine builds the tag × difficulty analysis below, live.</div>' +
        '<div class="wp-chapters mk-wp-chapters"></div>' +
        '<div class="wp-preview rp-preview" aria-live="polite"></div>';
    const chaptersEl = root.querySelector('.wp-chapters');
    const previewEl = root.querySelector('.wp-preview');
    const refresh = () => {
        const scope = _gatherDumpScopeQuestions(true, chaptersEl);
        if (!scope) {
            previewEl.innerHTML = '<div class="rp-empty">Tick some chapters above — the analysis builds itself here.</div>';
            return;
        }
        const scopeLabel = scope.selected.map(s => s.subject + ' › ' + s.chapter).join(', ');
        const report = buildMistakeReport(scope.raw, {
            scopeText: scopeLabel,
            elo: AppState.elo || {},
            tagLeakFn: (label) => {
                try {
                    const { profiles } = computeTagProfiles(scope.raw, {});
                    return leakOf(profiles, 'p:' + normalizeTag(label));
                } catch (_) { return null; }
            },
        });
        previewEl.innerHTML = renderReportHtml(report, { maxTags: 12 });
        try {
            previewEl.removeAttribute('data-math-rendered');
            if (typeof window.processElementMath === 'function') window.processElementMath(previewEl);
        } catch (_) {}
    };
    _renderChapterScopePicker(chaptersEl, { precheckWeak: true, onChange: refresh });
    refresh();
};

/** Checked chapters of a mounted weak-points panel: [{subject, chapter}] | null. */
window.getWeakPointsScope = function (root) {
    const chaptersEl = root && root.querySelector ? root.querySelector('.wp-chapters') : null;
    if (!chaptersEl) return null;
    const checks = chaptersEl.querySelectorAll('input[type="checkbox"][data-dump-subj]:checked');
    if (!checks.length) return null;
    return Array.from(checks).map(cb => ({
        subject: cb.getAttribute('data-dump-subj'),
        chapter: cb.getAttribute('data-dump-chapter'),
    }));
};

/** Download the compact aggregated mistake report (.txt) — bounded size. */
window.exportSmartReport = function () {
    const scope = _gatherDumpScopeQuestions(false);
    if (!scope) return;
    const scopeLabel = scope.selected.map(s => s.subject + ' › ' + s.chapter).join(', ');
    const report = buildMistakeReport(scope.raw, {
        scopeText: scopeLabel,
        elo: AppState.elo || {},
    });
    // Local day key via the shared helper — en-CA can emit non-ISO shapes on
    // odd ICU builds (see deload.js note); every module must agree on the form.
    const dateStr = todayLocalKey();
    const blob = new Blob([renderReportText(report)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jeemaxxing-smart-report-${dateStr}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    closeModalStr('ai-dump-modal');
};

// ═══ Raw bank JSON — demoted to secondary; feeds Gem/LLM paste workflows ═══

/** Download the full per-question raw data as .json (legacy export, JSON-only). */
window.exportRawBankJson = function () {
    const scope = _gatherDumpScopeQuestions(false);
    if (!scope) return;
    const dateStr = todayLocalKey(); // shared local YYYY-MM-DD helper
    const payload = {
        generatedAt: new Date().toISOString(),
        scope: scope.selected.map(s => s.subject + ' › ' + s.chapter),
        totalQuestions: scope.results.length,
        questions: scope.results,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jeemaxxing-raw-bank-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    closeModalStr('ai-dump-modal');
};

/**
 * Shared duplicate-finder for the "questions copied across chapters" bug:
 * pasting the same dump while on different chapters used to create one bank
 * copy per chapter (the old dedupe key was chapter-scoped). Groups the bank by
 * the (now chapter-independent) key and returns every index AFTER the first
 * copy of each group, so the first copy — and its practice history — survives.
 */
function _findDuplicateQuestionIndexes() {
    const bank = AppState.questionBank;
    const seen = new Set();
    const dupIndexes = [];
    for (let i = 0; i < bank.length; i++) {
        const key = _questionDedupeKey(bank[i].subject, bank[i].chapter, bank[i]);
        if (!key) continue;
        if (seen.has(key)) dupIndexes.push(i);
        else seen.add(key);
    }
    return dupIndexes;
}

/**
 * One-time cleanup utility (manual button in the AI Dump modal). Confirms
 * before touching anything.
 */
window.purgeDuplicateQuestions = function () {
    const dupIndexes = _findDuplicateQuestionIndexes();
    if (dupIndexes.length === 0) {
        alert('No duplicates found — your bank is clean.');
        return;
    }
    if (!confirm(`Found ${dupIndexes.length} duplicate question${dupIndexes.length !== 1 ? 's' : ''} (same text, possibly in different chapters). Keep the first copy of each and remove the rest?`)) return;
    for (let i = dupIndexes.length - 1; i >= 0; i--) {
        // A purged duplicate may itself be a solved vault item — hand its
        // credits back the same way any other removal path must.
        const _dup = AppState.questionBank[dupIndexes[i]];
        if (_dup) _purgeDeletedQuestion(_dup, _dup.id);
        AppState.questionBank.splice(dupIndexes[i], 1);
    }
    _invalidateMatrixCtx();
    saveAllAsync().catch(console.error);
    try { renderChaptersList(); } catch (_) {}
    try { showQuestionList(); } catch (_) {}
        (window.__jmaxAppToast || alert)(`🧹 Purged ${dupIndexes.length} duplicate question${dupIndexes.length !== 1 ? 's' : ''}. Bank now holds ${AppState.questionBank.length} questions.`);
};

/**
 * Boot-time auto-cleanup: runs once after the bank hydrates in initApp().
 * Silently removes any cross-chapter copies left over from the pre-dedupe-fix
 * era (keeps the first copy of each group so practice history survives), then
 * re-saves. Idempotent — a clean bank is just an O(n) no-op scan.
 */
function _autoPurgeDuplicateQuestions() {
    try {
        const bank = AppState.questionBank;
        if (!Array.isArray(bank) || bank.length < 2) return;
        const dupIndexes = _findDuplicateQuestionIndexes();
        if (dupIndexes.length === 0) return;
        const byChapter = {};
        dupIndexes.forEach(i => {
            const ch = bank[i].chapter || 'Uncategorized';
            byChapter[ch] = (byChapter[ch] || 0) + 1;
        });
        for (let i = dupIndexes.length - 1; i >= 0; i--) {
            // Same rule as every other removal path: hand the card's solver
            // credits, study seconds and daily-queue slots back before it goes.
            const _dup = bank[dupIndexes[i]];
            if (_dup) _purgeDeletedQuestion(_dup, _dup.id);
            bank.splice(dupIndexes[i], 1);
        }
        _invalidateMatrixCtx();
        saveAllAsync().catch(console.error);
        try { renderChaptersList(); } catch (_) {}
        console.warn('[auto-purge] Removed', dupIndexes.length,
            'cross-chapter duplicate question(s):', byChapter,
            '— bank now holds', bank.length, 'questions.');
    } catch (err) {
        // Never let cleanup break boot.
        console.warn('[auto-purge] skipped:', err);
    }
}

// ==================== WINDOW GLOBAL WIRING ====================
window.switchTab = switchTab;
window.toggleSidebar = toggleSidebar;
window.openModal = openModal;
window.closeModal = closeModal;
window.closeModalStr = closeModalStr;
window.openBountyModal = openBountyModal;
window.openDailyBounty = openDailyBounty;
window.refreshBountyRail = refreshBountyRail;
window.tryAssignDailyBounty = tryAssignDailyBounty;
window.evaluateBountyOutcome = evaluateBountyOutcome;
window.startBountySessionFromModal = startBountySessionFromModal;
window.changeCount = changeCount;
window.updateUI = updateUI;
window.openErrorMatrix = openErrorMatrix;
window.deleteError = removeErrorLog;
window.filterErrors = filterErrors;
window.addErrorBlock = addErrorBlock;
window.openLightbox = openLightbox;

// ── Practice-Image Pinch-to-Zoom Lightbox ───────────────────────────────
// Hardware-accelerated, full-screen overlay for inspecting practice question
// images. Supports two-finger pinch-zoom (scale 0.75–8×) and single-pointer
// drag-pan via the Pointer Events API. Mounted on demand and torn down on
// close; no persistent DOM footprint.
window.openPracticeImageLightbox = function(src) {
    if (!src) return;
    const old = document.getElementById('practice-image-lightbox');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'practice-image-lightbox';
    Object.assign(overlay.style, {
        position: 'fixed', inset: '0', zIndex: '1000000',
        background: 'rgba(9, 9, 11, 0.96)', backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)', display: 'flex',
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none'
    });

    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '✕';
    Object.assign(closeBtn.style, {
        position: 'absolute', top: '24px', right: '24px', zIndex: '1000002',
        width: '44px', height: '44px', borderRadius: '50%', border: 'none',
        background: 'rgba(255,255,255,0.08)', color: '#fff', fontSize: '20px',
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
    });
    closeBtn.onclick = () => overlay.remove();

    const img = document.createElement('img');
    img.src = src;
    Object.assign(img.style, {
        maxWidth: '95vw', maxHeight: '95vh', objectFit: 'contain',
        transformOrigin: 'center center', transition: 'transform 0.05s linear',
        willChange: 'transform'
    });

    overlay.appendChild(closeBtn);
    overlay.appendChild(img);
    document.documentElement.appendChild(overlay);

    let evHistory = [];
    let prevDist = -1;
    let scale = 1;
    let translateX = 0;
    let translateY = 0;
    let isDragging = false;
    let startX = 0, startY = 0;

    overlay.onpointerdown = (e) => {
        evHistory.push(e);
        if (evHistory.length === 1) {
            isDragging = true;
            startX = e.clientX - translateX;
            startY = e.clientY - translateY;
        }
    };

    overlay.onpointermove = (e) => {
        for (let i = 0; i < evHistory.length; i++) {
            if (evHistory[i].pointerId === e.pointerId) {
                evHistory[i] = e;
                break;
            }
        }

        if (evHistory.length === 2) {
            isDragging = false;
            const dx = evHistory[0].clientX - evHistory[1].clientX;
            const dy = evHistory[0].clientY - evHistory[1].clientY;
            const curDist = Math.hypot(dx, dy);

            if (prevDist > 0) {
                const delta = curDist / prevDist;
                scale = Math.max(0.75, Math.min(8, scale * delta));
                img.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
            }
            prevDist = curDist;
        } 
        else if (evHistory.length === 1 && isDragging) {
            translateX = e.clientX - startX;
            translateY = e.clientY - startY;
            img.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
        }
    };

    const removePointer = (e) => {
        evHistory = evHistory.filter(ev => ev.pointerId !== e.pointerId);
        if (evHistory.length < 2) prevDist = -1;
        if (evHistory.length === 0) isDragging = false;
    };

    overlay.onpointerup = removePointer;
    overlay.onpointercancel = removePointer;
    overlay.onpointerleave = removePointer;
};
window.previewImage = previewImage;
window.saveProfile = saveProfile;
window.saveTargets = saveTargets;

window.testGeminiKey = testGeminiKey;
window.addGeminiKeysFromInput = addGeminiKeysFromInput;
window.handleGeminiKeysFileUpload = handleGeminiKeysFileUpload;
window.removeGeminiKeyAt = removeGeminiKeyAt;
window.resetGeminiKeyFailures = resetGeminiKeyFailures;
document.addEventListener('jeemax:apikeys-updated', renderGeminiKeysUI);
window.toggleVisualizer = toggleVisualizer;
window.startTimer = startTimer;
window.pauseTimer = pauseTimer;
window.resumeTimer = resumeTimer;
window.quitTimer = quitTimer;
window.skipBreak = skipBreak;
window.addBreakTime = addBreakTime;
window.toggleMcqOption = toggleMcqOption;
window.escapeAttribute = escapeAttribute;
window.selectSubject = selectSubject;
window.openMultiChapterMode = openMultiChapterMode;
window.startMultiChapterMode = startMultiChapterMode;
window.goToSubjects = goToSubjects;
window.goToChapters = goToChapters;
window.goToChapterDetail = goToChapterDetail;
window.openChapterDetail = openChapterDetail;
window.renameChapter = renameChapter;
window.openRenameChapterModal = openRenameChapterModal;
window.confirmRenameChapter = confirmRenameChapter;
window.deleteChapter = deleteChapter;
window.addChapter = addChapter;
window.startManualCrop = startManualCrop;
window.confirmMultiCropQuestion = confirmMultiCropQuestion;
window.nextQuestionInSession = nextQuestionInSession;
window.finishAllQuestions = finishAllQuestions;
window.cancelCropSession = cancelCropSession;
window.clearLastSegment = clearLastSegment;
window.closeCropModal = closeCropModal;
window.extractTextForAll = extractTextForAll;
window.processAnswerKey = processAnswerKey;
window.processAnswerKeyFromText = processAnswerKeyFromText;
window.saveAllQuestions = saveAllQuestions;
window.showPreviewModal = showPreviewModal;
window.showQuestionList = showQuestionList;

// ── Surgical File Upload Bindings for Text-Track Diagram Synchronization ──
window.processGemTextDump = processGemTextDump;
window.switchIngestionTrack = switchIngestionTrack;

window.triggerSurgicalDiagramUpload = function(index) {
    const dynamicInput = document.createElement('input');
    dynamicInput.type = 'file';
    dynamicInput.accept = 'image/*';
    // ── DOM attachment prevents garbage-collection of the orphaned <input>
    // before the native file-picker dialog returns. Without this, some
    // environments (ES module scope, strict CSP, mobile WebViews) reclaim the
    // element and the onchange callback never fires → "nothing happens".
    dynamicInput.style.display = 'none';
    document.body.appendChild(dynamicInput);
    dynamicInput.onchange = async (event) => {
        // ── Always clean up the temp element, success or failure ──
        try { dynamicInput.remove(); } catch (_) { /* already removed */ }
        try {
            const file = event.target.files[0];
            if (!file) return;
            // Read the source textbook sheet as a Base64 data URL. Instead of
            // pasting the whole uncropped image directly into diagramImageUrl, we
            // load it into the existing #crop-modal bounding-box crop flow so the
            // user can surgically extract just the diagram region.
            showLoading('Loading source sheet into crop studio...');
            const base64String = await readFileAsBase64(file);
            hideLoading();

            // ── Seed cropSession for surgical single-crop mode ────────────────
            // Map the single uploaded image into the sourceImages array shape
            // expected by refreshCropUI() / endDraw(). Seed allQuestions with a
            // clean slate (one empty placeholder question) so the existing canvas
            // drawing / redraw machinery has a `_cq.segments` array to read from.
            // This is critical: leaving allQuestions empty would crash
            // redrawAllRectangles(), which dereferences _cq.segments.
            cropSession.surgicalTargetIdx = index;
            cropSession.sourceImages = [{ id: 0, dataUrl: base64String }];
            cropSession.allQuestions = [{ segments: [], stitchedImage: null, questionOnly: null }];
            cropSession.currentQuestionIdx = 0;
            cropSession.activeCrop = false;
            cropSession.drawing = { startX: 0, startY: 0, endX: 0, endY: 0, sourceId: null };
            cropSession.canvasRefs = {};
            cropSession.ctxRefs = {};
            cropSession.imgRefs = {};

            // ── Bug 1 fix: modal handoff (synchronous) ────────────────────
            // The crop modal and the preview modal are both full-screen flex
            // overlays. If both are visible at once, z-index layering buries
            // #crop-modal underneath #preview-modal, locking the user out of the
            // canvas. We MUST dismiss the preview modal synchronously —
            // closeModalStr() defers display='none' by 300ms for the fade-out
            // transition, which leaves both overlays capturing pointer events
            // simultaneously. forceHideModal() sets display='none' inline in a
            // single tick so the crop modal is the only overlay on stage the
            // instant it opens. showPreviewModal() is re-invoked from endDraw()
            // once the surgical crop is committed.
            forceHideModal('preview-modal');

            // Open the crop modal and let refreshCropUI() detect surgical mode
            // (via the surgicalTargetIdx flag we just set) to swap the instruction
            // copy and hide the multi-crop control row.
            const cropModal = document.getElementById('crop-modal');
            if (cropModal) {
                cropModal.style.display = 'flex';
                cropModal.classList.add('active');
            }
            refreshCropUI();
        } catch (err) {
            console.error('[triggerSurgicalDiagramUpload] Failed:', err);
            hideLoading();
            // Restore the preview modal so the user isn't stuck
            try { showPreviewModal(); } catch (_) {}
        }
    };
    dynamicInput.click();
};

window.yeetSurgicalDiagram = function(index) {
    const it = AppState.extractedItems[index];
    if (it) {
        it.diagramImageUrl = null;
        it._gemAutoMapped = false;
    }
    showPreviewModal(index);
};

window.yeetOptionDiagram = function(index, optKey) {
    const it = AppState.extractedItems[index];
    if (it && it.optionImageUrls && optKey) {
        delete it.optionImageUrls[optKey];
        if (!Object.keys(it.optionImageUrls).length) it.optionImageUrls = null;
    }
    showPreviewModal(index);
};

window.yeetSolutionDiagram = function(index) {
    const it = AppState.extractedItems[index];
    if (it) {
        it.solutionImageUrl = null;
    }
    showPreviewModal(index);
};

// ── Gem Diagram Auto-Crop Map & PDF / Adjust-Crop bridges (inline onclick hooks in index.html) ──
window.openGemImageMappingModal = openGemImageMappingModal;
window.selectGemMapSourceMode = selectGemMapSourceMode;
window.handleGemPdfFileSelect = handleGemPdfFileSelect;
window.skipGemImageMapping = skipGemImageMapping;
window.applyGemImageCrops = applyGemImageCrops;
window.copyGemImageInstructions = copyGemImageInstructions;
window.openAdjustCropModal = openAdjustCropModal;
window.closeAdjustCropModal = closeAdjustCropModal;
window.resetAdjustCropBox = resetAdjustCropBox;
window.applyAdjustCrop = applyAdjustCrop;
window.adjustCropChangePage = adjustCropChangePage;
// Expose applyFilter globally so the inline `onchange="applyFilter()"`
// attribute on #question-filter (inside #practice-question-list-view) can
// resolve it. Without this, the function stays module-scoped and the filter
// dropdown silently no-ops.
window.applyFilter = applyFilter;
window.setQuestionBankView = setQuestionBankView;
window.setQuestionFilter = setQuestionFilter;
window.setQuestionBankSearch = setQuestionBankSearch;
window.clearQuestionBankSearch = clearQuestionBankSearch;
window.resetQuestionBankFilters = resetQuestionBankFilters;
window.openEditQuestionModal = openEditQuestionModal;
window.saveEditQuestion = saveEditQuestion;
window.startPracticeWithQuestion = startPracticeWithQuestion;
window.startChubbyBlitzSession = startChubbyBlitzSession;
window.finishChubbyBlitzSession = finishChubbyBlitzSession;
window.patchVaultLogFriction = patchVaultLogFriction;
window.toggleOriginalPhoto = toggleOriginalPhoto;
window.renderPracticeQuestionModal = renderPracticeQuestionModal;
window.practiceSubmit = practiceSubmit;
window.practiceNext = practiceNext;
window.practicePrev = practicePrev;
window.closePracticeModal = closePracticeModal;
window.SessionRecap = SessionRecap;
window.showSolutionPopup = showSolutionPopup;
window.confirmErrorLog = confirmErrorLog;
window.removeErrorLog = removeErrorLog;
window.showPracticeSubview = showPracticeSubview;
window.renderErrorMatrixFromBank = renderErrorMatrixFromBank;
window.updateStudyTimeHeader = updateStudyTimeHeader;
window.resetPomoUI = resetPomoUI;
window.applyPomoConfig = applyPomoConfig;
window.readPomoConfig = readPomoConfig;
window.finishAll = finishAll;

window.formatTime = formatTime;
window.formatStudyDuration = formatStudyDuration;
window.assignDailyBountyIfNeeded = assignDailyBountyIfNeeded;
window.addTextQuestionFollowUp = addTextQuestionFollowUp;
window.cleanAndParseJson = cleanAndParseJson;
window.callGeminiWithFallback = callGeminiWithFallback;
window.cropImageFromBBox = cropImageFromBBox;
window.showLoading = showLoading;
window.hideLoading = hideLoading;
window.readFileAsBase64 = readFileAsBase64;
window.escapeHtml = escapeHtml;
window.saveAll = saveAllAsync;
window.loadData = loadDataAsync;
window.lockTargetsOnly = lockTargetsOnly;
window.renderChaptersList = renderChaptersList;
window.updatePracticeTimerDisplay = updatePracticeTimerDisplay;
// Backward-compatible shim — legacy callers (and any inline onclick handlers
// still wired to window.renderLatexInElement) are transparently routed
// through the new global engine instead of the deleted standalone impl.
window.renderLatexInElement = function () {
    const el = document.getElementById('latex-render');
    if (el) processElementMath(el);
};
window.answerMathHTML = answerMathHTML;
window.processElementMath = processElementMath;
window.deleteQuestion = deleteQuestion;
window.updateStreakDisplay = updateStreakDisplay;
window.toggleStopwatchMode = toggleStopwatchMode;
window.toggleDynamicSubject = toggleDynamicSubject;
window.changeStudySubject = changeStudySubject;
// Unlock the pomodoro AudioContext inside a user gesture so timer arming runs
// from a click, not a timer callback.
window.initAudioContext = initAudioContext;
window.toggleImmersive = toggleImmersive;
window.confirmTimerNotification = confirmTimerNotification;
window.toggleMiniWidget = toggleMiniWidget;
// ── Ambient Sprint Widget + focus ledger (inline onclicks in index.html) ──
window.startSprintFromWidget = startSprintFromWidget;
window.openPomoPop = openPomoPop;
window.closePomoPop = closePomoPop;
window.popSetSubject = popSetSubject;
window.popAdjustMinutes = popAdjustMinutes;
window.popAdjustRounds = popAdjustRounds;
window.popStart = popStart;
window.notifyKeepGoing = notifyKeepGoing;
window.widgetPauseToggle = widgetPauseToggle;

// ── Gamification Suite · window-exposed helpers ───────────────────────────
// These ten acoustic / visual / state-mutating helpers drive the dopamine
// loops inside the standard Question Practice modal (#practice-modal). They
// are explicitly mirrored onto `window` so the Spaced Repetition practice
// drawer (matrix.js → submitPracticeLog) can invoke them through clean,
// decoupled `window.<fn>()` calls without importing app.js (which would
// create a circular module dependency: app.js imports matrix.js already).
window.triggerRedFlash = triggerRedFlash;
window.triggerStreakShield = triggerStreakShield;
window.showNormalGlow = showNormalGlow;
window.showSupercharged = showSupercharged;
window.playCorrectSound = playCorrectSound;
window.playWrongSound = playWrongSound;
window.playSuperSound = playSuperSound;
// burstEmojis is exposed so matrix.js's SR-drawer tier-transition celebration
// can fire a cascading emoji burst at a custom origin (the drawer centre)
// without routing through showSupercharged() (which adds a full-screen glow
// overlay and centres on the viewport). Sibling to playSuperSound — they are
// the canonical celebration pair.
window.burstEmojis = burstEmojis;
window._pqPlayHoldTick = _pqPlayHoldTick;
window._pqStampCritCard = _pqStampCritCard;
window.activateOverheat = activateOverheat;
window.deactivateOverheat = deactivateOverheat;
window.updateStreakVisualizer = updateStreakVisualizer;

// ── SR Practice Log Drawer globals (new) ──
window.openPracticeDrawer = openPracticeDrawer;
window.closePracticeDrawer = closePracticeDrawer;
window.submitPracticeLog = submitPracticeLog;
window.submitPracticeLogAndNext = submitPracticeLogAndNext;
window.srPracticePrev = srPracticePrev;
window.srPracticeNext = srPracticeNext;
window.srOnNumericInput = srOnNumericInput;
window.srOpenSolution = srOpenSolution;
window.srSetResult = srSetResult;
window.srSetAutonomy = srSetAutonomy;
window.srToggleFriction = srToggleFriction;
window.srToggleStopwatch = srToggleStopwatch;
window.srToggleManualTime = srToggleManualTime;
window.srUpdateManualTime = srUpdateManualTime;
window.srSelectOption = srSelectOption;
window.srConfirmAnswer = srConfirmAnswer;
window.srSelfReport = srSelfReport;
window.srRevealAnswer = srRevealAnswer;
window.srToggleImage = srToggleImage;
window.srToggleHint = srToggleHint;
window.toggleCardHistory = toggleCardHistory;
window.renderErrorResolutionDashboard = renderErrorResolutionDashboard;
window.renderChapterDecayGrid = renderChapterDecayGrid;
window.renderChapterProgressList = renderChapterProgressList;
window.openChapterProgress = openChapterProgress;

// Expose state for debugging / cross-module access
window.bounty = AppState.bounty;
window.ChapterGalaxy = ChapterGalaxy;

// ── Forest sync fix: expose live state safely ─────────────────────────────
window.AppState = AppState;
window.MODE_TUNING = MODE_TUNING;
window.solved = solved;

try {
  Object.defineProperty(window, 'questionBank', {
    get: function () {
      return AppState.questionBank;
    },
    set: function (v) {
      try {
        AppState.questionBank = v;
      } catch (e) {}
    },
    configurable: true
  });
} catch (e) {
  window.questionBank = AppState.questionBank;
}
window.currentSubject = AppState.currentSubject;
window.currentChapter = AppState.currentChapter;
window.imageFetchCache = AppState.imageFetchCache;
window._pomoPendingAction = null;
window._justWonBounty = false;
window._pendingBountyId = null;
window._bountyQuestion = null;
window._bountyTimeLimit = null;
window.overheatChaos = false;

// ============================================================================
// GLOBAL KATEX RENDERING ENGINE — Automatic Math Hydration
// ============================================================================
// A single unified math parser that replaces all legacy inline KaTeX
// processing calls (renderLatexInElement, manual .mcq-option regex loops,
// showSolutionPopup string substitution, etc.). Paired with a live
// MutationObserver watchdog, any $...$ or $$...$$ fragment injected into
// the DOM — whether by practice modals, solution popups, dashboards, or
// third-party pipelines — is automatically discovered and rendered without
// any manual trigger.
//
// SAFE GUARD BOUNDARY: each processed element is stamped with
// `data-math-rendered="true"` to prevent infinite recursive observation
// loops (the observer would otherwise re-process the DOM mutations
// produced by KaTeX's own innerHTML writes).
// ============================================================================

/**
 * Consume a balanced bracket group starting at `start` (which must hold the
 * opening char). Returns the index just past the matching close, or the end
 * of the string if unbalanced.
 */
function _skipBalanced(text, start, open, close) {
    let depth = 0;
    let k = start;
    while (k < text.length) {
        if (text[k] === open) depth++;
        else if (text[k] === close) { depth--; if (depth === 0) return k + 1; }
        k++;
    }
    return k;
}

/**
 * Defensive pass: Gem dumps frequently emit raw LaTeX WITHOUT $...$ delimiters
 * (e.g. `\Delta m \implies \frac{5}{4}`). The delimiter regex below can never
 * match those, so they'd render as literal raw text. This scanner walks the
 * string and wraps each bare `\command` (+ optional args/sub/superscripts) in
 * $...$, while leaving already-delimited math ($$...$$, $...$, \[...\], \(...\))
 * completely untouched so nothing double-wraps.
 */
function _wrapBareLatex(text) {
    if (typeof text !== 'string' || !/\\[a-zA-Z]/.test(text)) return text;
    const n = text.length;
    let out = '';
    let i = 0;
    while (i < n) {
        const c = text[i];
        if (c === '$') {
            // Preserve existing $...$ / $$...$$ fragments untouched.
            if (text[i + 1] === '$') {
                const k = text.indexOf('$$', i + 2);
                if (k !== -1) { out += text.slice(i, k + 2); i = k + 2; continue; }
            } else {
                const k = text.indexOf('$', i + 1);
                if (k !== -1) { out += text.slice(i, k + 1); i = k + 1; continue; }
            }
            out += c; i++; continue;
        }
        if (c === '\\' && (text[i + 1] === '(' || text[i + 1] === '[')) {
            const close = text[i + 1] === '(' ? '\\)' : '\\]';
            const k = text.indexOf(close, i + 2);
            if (k !== -1) { out += text.slice(i, k + 2); i = k + 2; continue; }
        }
        if (c === '\\' && text.slice(i, i + 7) === '\\begin{') {
            // Nested-environment-aware: wrap the WHOLE \\begin{env}...\\end{env}
            // block as ONE math unit. A naive "stop at the first \\end{...}"
            // breaks on nested environments (e.g. a \\begin{cases} inside an
            // \\begin{align}) — it would cut the block short and leave the
            // outer \\end{align} orphaned as red raw source. So we track the
            // \\begin{ / \\end{ nesting depth and stop at the OUTERMOST
            // matching \\end{env}.
            const envOpen = /^\\begin\{([^}]*)\}/.exec(text.slice(i));
            if (envOpen) {
                let depth = 1;
                let idx = i + envOpen[0].length;
                const scan = /\\begin\{([^}]*)\}|\\end\{([^}]*)\}/g;
                scan.lastIndex = idx;
                let m, endIdx = -1;
                while ((m = scan.exec(text)) !== null) {
                    if (m[1] !== undefined) { depth++; }
                    else { depth--; if (depth === 0) { endIdx = m.index; break; } }
                }
                if (endIdx !== -1) {
                    const endOpen = /\\end\{([^}]*)\}/.exec(text.slice(endIdx));
                    const endLen = endOpen ? endOpen[0].length : 2;
                    const end = endIdx + endLen;
                    out += '$$' + text.slice(i, end) + '$$';
                    i = end;
                    continue;
                }
            }
        }
        if (c === '\\' && /[a-zA-Z]/.test(text[i + 1] || '')) {
            let j = i + 1;
            while (j < n && /[a-zA-Z]/.test(text[j])) j++;
            if (text[j] === '*') j++;
            if (text[j] === '[') j = _skipBalanced(text, j, '[', ']');
            while (text[j] === '{') j = _skipBalanced(text, j, '{', '}');
            while (text[j] === '_' || text[j] === '^') {
                j++;
                if (text[j] === '{') j = _skipBalanced(text, j, '{', '}');
                else if (text[j] && text[j] !== ' ') j++;
            }
            out += '$' + text.slice(i, j) + '$';
            i = j;
            continue;
        }
        out += c;
        i++;
    }
    return out;
}
window._wrapBareLatex = _wrapBareLatex;
window._sanitizeInlineMathExpr = sanitizeInlineMathExpr;

/**
 * Recursively scan `element`'s subtree for unrendered LaTeX math fragments
 * ($$...$$ display blocks and $...$ inline spans) and hydrate them via
 * window.katex.renderToString(). Idempotent — re-invoking on an already-
 * processed element is an O(1) no-op thanks to the data-math-rendered flag.
 *
 * @param {Element} element — the DOM subtree root to scan.
 */
function processElementMath(element) {
    // ── Guards ──
    if (!element || element.nodeType !== Node.ELEMENT_NODE) return;
    // Fail gracefully if KaTeX is temporarily unavailable (CDN hiccup, etc.).
    if (typeof window.katex === 'undefined' || !window.katex) return;
    // SAFE GUARD BOUNDARY: never re-process an already-rendered element.
    if (element.hasAttribute('data-math-rendered')) return;
    // Never touch KaTeX's own rendered output internals.
    if (element.closest && element.closest('.katex')) return;

    // Canonical delimiter regex (display $$...$$ first, then inline $...$).
    // Also accepts \(...\) inline and \[...\] display — textbook/Gem dumps
    // often emit those instead of dollar delimiters.
    const MATH_REGEX = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\$]+)\$|\\\(([\s\S]+?)\\\)/g;

    try {
        // ── Collect every text node that contains at least one math fragment ──
        // PERF [measured]: this walker ran during every background text
        // mutation storm and `closest('.katex')` executed PER TEXT NODE —
        // an ancestor-chain crawl that dominated profiles (~30% of all CPU
        // on large banks). Order now: free content fast-path FIRST (the vast
        // majority of text nodes hold no $ or \ at all), and the ancestor
        // stamp/katex check LAST, bounded, only for actual candidates.
        const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
            {
                acceptNode: function (node) {
                    const val = node.nodeValue;
                    if (!val) return NodeFilter.FILTER_REJECT;
                    // Fast path: no math delimiters and no LaTeX commands ⇒ reject
                    // without touching the ancestor chain.
                    if (val.indexOf('$') === -1 && val.indexOf('\\') === -1) return NodeFilter.FILTER_REJECT;
                    MATH_REGEX.lastIndex = 0;
                    const hasDelimited = MATH_REGEX.test(val);
                    MATH_REGEX.lastIndex = 0;
                    // Accept nodes with delimited math OR bare \command LaTeX
                    // (the auto-wrap pass handles the delimiter-less ones).
                    if (!hasDelimited && !/\\[a-zA-Z]/.test(val)) return NodeFilter.FILTER_REJECT;
                    const parent = node.parentElement;
                    if (!parent) return NodeFilter.FILTER_REJECT;
                    const tag = parent.tagName;
                    if (tag === 'SCRIPT' || tag === 'STYLE') return NodeFilter.FILTER_REJECT;
                    // Candidate nodes only: verify they're not inside rendered
                    // KaTeX output. Bounded walk (≤6 levels) covers the sealed
                    // [data-math-rendered] wrapper KaTeX output always sits in,
                    // without an unbounded closest() per candidate.
                    //
                    // FIX: the walk MUST stop at the scan root (the element arg).
                    // The init sweep stamps document.body with data-math-rendered,
                    // and the practice modal's #latex-render text nodes sit
                    // exactly 5 ancestor levels under body — inside the old
                    // bound — so body's stale sweep stamp silently vetoed EVERY
                    // question stem in the practice modal (and the solution
                    // popup / vault drawer, which are just as shallow). Stamps
                    // ABOVE the subtree being processed never mean "this text
                    // is already rendered" — only sealed wrappers INSIDE it do.
                    let anc = parent;
                    for (let depth = 0; anc && anc !== element && depth < 6; depth++) {
                        if (anc.classList && anc.classList.contains('katex')) return NodeFilter.FILTER_REJECT;
                        if (anc.nodeType === Node.ELEMENT_NODE && anc.hasAttribute('data-math-rendered')) return NodeFilter.FILTER_REJECT;
                        anc = anc.parentNode;
                    }
                    return NodeFilter.FILTER_ACCEPT;
                }
            }
        );

        const targets = [];
        let n;
        while ((n = walker.nextNode())) targets.push(n);

        for (const textNode of targets) {
            const parent = textNode.parentElement;
            if (!parent) continue;
            const raw = textNode.nodeValue;
            // Auto-wrap delimiter-less \command fragments ($\frac{1}{2}$ etc.)
            // so Gem output that skips the dollar signs still hydrates.
            const wrapped = _wrapBareLatex(raw);
            // Rebuild the hydrated string segment-by-segment: the plain-text
            // gaps BETWEEN math fragments are HTML-escaped, and only KaTeX's
            // own output is spliced in as markup. The old single .replace()
            // fed the untouched source text to innerHTML, so any bank content
            // combining HTML with $…$ materialized live markup (stored XSS).
            MATH_REGEX.lastIndex = 0;
            let hydrated = '';
            let lastIdx = 0;
            let mm;
            while ((mm = MATH_REGEX.exec(wrapped)) !== null) {
                hydrated += escapeHtml(wrapped.slice(lastIdx, mm.index));
                const dbl = mm[1], brk = mm[2], inl = mm[3], paren = mm[4];
                if (!dbl && !brk && !inl && !paren) {
                    hydrated += escapeHtml(mm[0]);
                } else {
                    const block = dbl || brk;
                    const inline = inl || paren;
                    try {
                        const expr = block ? block : sanitizeInlineMathExpr(inline);
                        hydrated += window.katex.renderToString(expr, {
                            throwOnError: false,
                            displayMode: !!block
                        });
                    } catch (e) {
                        // Malformed LaTeX — preserve the original source (escaped)
                        // so the rest of the document renders normally.
                        hydrated += escapeHtml(mm[0]);
                    }
                }
                lastIdx = mm.index + mm[0].length;
            }
            hydrated += escapeHtml(wrapped.slice(lastIdx));

            if (hydrated !== raw) {
                // Wrap the rendered HTML in a sealed span so the observer
                // recognises it as already-processed and never re-enters.
                const wrapper = document.createElement('span');
                wrapper.innerHTML = hydrated;
                wrapper.setAttribute('data-math-rendered', 'true');
                parent.replaceChild(wrapper, textNode);
            }
        }

        // Stamp the container so subsequent observer ticks short-circuit.
        element.setAttribute('data-math-rendered', 'true');
    } catch (err) {
        // Hard error boundary: never let a malformed fragment or a missing
        // KaTeX build break the app's state, sync systems, or canvas engines.
        try { element.setAttribute('data-math-rendered', 'true'); } catch (_) { /* noop */ }
        if (window.console && console.warn) console.warn('[processElementMath] skipped:', err);
    }
}

// ── Live DOM Watchdog ────────────────────────────────────────────────────
// Watches the entire workspace subtree for added nodes (new modals, freshly
// rendered practice questions, dynamic banners, etc.) and pipes them through
// processElementMath() so LaTeX is hydrated the instant it enters the DOM.
//
// PERF [measured]: this handler used to call processElementMath SYNCHRONOUSLY
// per added node — and the TEXT_NODE branch swept whole large subtrees every
// time any counter/clock ticked. On a big vault board that meant continuous
// full-subtree TreeWalkers several times per second (30%+ total CPU, seconds
// of main-thread blocking). Now: candidates are deduped into a Set and
// flushed ONCE per animation frame; oversized roots defer to idle time so a
// frame is never hijacked.
const _mathQueue = new Set();
let _mathFlushScheduled = false;
function _flushMathQueue() {
    _mathFlushScheduled = false;
    const big = [];
    for (const el of _mathQueue) {
        _mathQueue.delete(el);
        if (!el || !el.isConnected) continue;
        // Cheap size probe — huge roots (whole-view re-renders) go to idle
        // time instead of hijacking this frame.
        let count = 0;
        try { count = el.getElementsByTagName('*').length; } catch (_) { count = 0; }
        if (count > 2500) { big.push(el); continue; }
        processElementMath(el);
    }
    if (big.length) {
        setTimeout(function () {
            for (const el of big) { try { processElementMath(el); } catch (_) {} }
        }, 300);
    }
}
function _queueMath(el) {
    _mathQueue.add(el);
    if (!_mathFlushScheduled) {
        _mathFlushScheduled = true;
        requestAnimationFrame(_flushMathQueue);
    }
}

const globalMathObserver = new MutationObserver(function (mutations) {
    // If KaTeX isn't loaded yet, defer — the initial body sweep in initApp()
    // will catch any pre-existing fragments once it arrives.
    if (typeof window.katex === 'undefined' || !window.katex) return;

    for (const mutation of mutations) {
        if (mutation.type !== 'childList') continue;
        if (!mutation.addedNodes || !mutation.addedNodes.length) continue;

        for (const node of mutation.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
                // Skip KaTeX's own rendered internals and raw script/style.
                if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE') continue;
                if (node.classList && node.classList.contains('katex')) continue;
                if (node.hasAttribute && node.hasAttribute('data-math-rendered')) continue;
                _queueMath(node);
            } else if (node.nodeType === Node.TEXT_NODE) {
                // A raw text node was injected (e.g. element.textContent = ...).
                // Process its parent — but first clear any stale render stamp
                // so dynamic re-renders (like #solution-content) are picked up.
                const parent = node.parentElement;
                if (!parent) continue;
                if (parent.hasAttribute('data-math-rendered')) {
                    parent.removeAttribute('data-math-rendered');
                }
                _queueMath(parent);
            }
        }
    }
});

// ============================================================================
// KATEX ARRIVAL WATCHDOG — late-load self-heal
// ============================================================================
// KaTeX is vendored locally (vendor/katex) so it normally arrives before this
// module runs. But if the file is missing/corrupt, a stale PWA cache serves
// old HTML, or a CDN-style failure happens anyway, `window.katex` is undefined
// and BOTH render paths silently no-op (no stamp is written in that case).
// Previously the poll gave up after 30s, so even a slow load left every
// $...$ fragment raw forever. This watchdog now re-sweeps the whole body the
// moment katex lands — no matter how late — and keeps checking at a cheap
// cadence instead of giving up.
(function () {
    if (window.katex) return;
    if (window.console && console.warn) {
        console.warn('[math] KaTeX not loaded at boot — polling for arrival; math will hydrate the moment it lands.');
    }
    // One-time dismissible banner so a permanently-missing KaTeX is visible to
    // the user instead of silently leaving every $...$ fragment raw.
    let bannerShown = false;
    const showBanner = function () {
        if (bannerShown || document.getElementById('math-failure-banner')) return;
        bannerShown = true;
        try {
            const d = document.createElement('div');
            d.id = 'math-failure-banner';
            d.textContent = '⚠ Math engine failed to load — formulas show as raw text. Reopen the app with internet once.';
            Object.assign(d.style, {
                position: 'fixed', left: '50%', bottom: '14px', transform: 'translateX(-50%)',
                zIndex: '2147483000', background: 'rgba(20,16,8,.95)',
                border: '1px solid rgba(255,178,36,.5)', color: '#ffd9a0',
                padding: '10px 30px 10px 14px', borderRadius: '12px',
                font: '13px/1.5 system-ui, sans-serif', maxWidth: '92vw',
                boxShadow: '0 10px 30px rgba(0,0,0,.65)'
            });
            const close = document.createElement('button');
            close.textContent = '✕';
            close.setAttribute('aria-label', 'Dismiss');
            Object.assign(close.style, {
                position: 'absolute', top: '4px', right: '6px', background: 'none',
                border: 'none', color: '#ffd9a0', fontSize: '14px', cursor: 'pointer',
                padding: '2px 4px'
            });
            close.addEventListener('click', function () { d.remove(); });
            d.appendChild(close);
            document.body.appendChild(d);
            setTimeout(function () { if (d.parentNode) d.remove(); }, 30000);
        } catch (_) { /* banner is cosmetic — never break boot */ }
    };
    let waited = 0;
    const sweep = function () {
        try { processElementMath(document.body); } catch (_) {}
    };
    // CDN fallback: if the vendored KaTeX file failed to load (onerror flag)
    // or is missing from a stale PWA cache, inject a cache-busted jsdelivr
    // copy and re-sweep the instant it lands. Best-effort, never breaks boot.
    let fallbackInjected = false;
    const injectKatexFallback = function () {
        if (fallbackInjected || window.katex) return;
        fallbackInjected = true;
        try {
            const stamp = Date.now();
            const css = document.createElement('link');
            css.rel = 'stylesheet';
            css.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css?v=' + stamp;
            document.head.appendChild(css);
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js?v=' + stamp;
            s.onload = function () { if (window.katex) sweep(); };
            document.head.appendChild(s);
        } catch (_) { /* best-effort — never break boot */ }
    };
    if (window.__katexLoadFailed) injectKatexFallback();
    const poll = setInterval(function () {
        waited += 500;
        if (window.katex) {
            clearInterval(poll);
            sweep();
        } else if (waited === 8000) {
            injectKatexFallback();
            showBanner();
        } else if (waited > 30000) {
            // Slow-loading or blocked — re-check every 2s, but STOP the moment
            // KaTeX lands (the old slow-poll swept the whole body forever).
            clearInterval(poll);
            const slowPoll = setInterval(function () {
                if (window.katex) {
                    clearInterval(slowPoll);
                    sweep();
                }
            }, 2000);
        }
    }, 500);
})();

// ── Boot attach — fully independent of initApp() ─────────────────────────
// initApp() runs a long async chain (IndexedDB load, cloud sync, Drive auth,
// dashboard renders) that can throw or hang. The watchdog used to activate at
// the very END of that chain; if ANY earlier step failed, the observer never
// attached and every $...$ fragment stayed raw forever. Attaching here on
// DOMContentLoaded (module scope, zero awaits) guarantees the observer is
// live regardless of what happens to initApp().
document.addEventListener('DOMContentLoaded', function () {
    if (!document.body) return;
    globalMathObserver.observe(document.body, { childList: true, subtree: true });
    processElementMath(document.body);
});

// ----------------------------------------------------------------------------
// SCRATCHPAD (Apple Pencil draw HUD) REMOVED — deleted as unused.
// ----------------------------------------------------------------------------

// ============================================================================
//  LOOP-RAIL NAVIGATION  (append-only, self-wiring)
//  Sidebar progression navigation (loop rail, badges, beacons). The practice
//  modal cockpit was removed; the original header layout is left untouched.
// ============================================================================
(function CK_ENGINE() {
  if (window.__ckEngine) return; window.__ckEngine = true;

  const LS_SHIELDS = 'jeemax_ck_shields';
  const CK = {
    built: false, sessionOpen: false,
    combo: 0, sessionCorrect: 0, sessionTarget: 1, lastStreak: 0,
    crit: 0, critPrimed: false, critFlashUntil: 0,
    missFlashUntil: 0, missShielded: false, lastCritLabel: '',
    shields: 0,
    tickerIdx: 0, tickerAt: 0,
    last: {},           // text de-dup cache
    lastP: {}, lastC: {}, // ring --p / --ring-c de-dup caches
    navBuilt: false, slowAt: 0,
    lastHudKey: '',
    lastSurgeKey: '',
  };
  try { CK.shields = Math.max(0, parseInt(localStorage.getItem(LS_SHIELDS) || '0', 10) || 0); } catch (e) { CK.shields = 0; }
  const persistShields = () => { try { localStorage.setItem(LS_SHIELDS, String(CK.shields)); } catch (e) {} };

  // ── Error visibility ──
  // These ticks used to swallow every error silently — engine breakage was
  // fully invisible. Log the first failure, then throttle to one console
  // entry per 10s so a persistent fault can't spam the console.
  let _ckErrAt = 0;
  const ckErr = (e) => {
    const now = Date.now();
    if (now - _ckErrAt > 10000) {
      _ckErrAt = now;
      console.error('[CK engine tick]', e);
    }
  };

  const $ = (id) => document.getElementById(id);
  const setT = (id, t) => { if (CK.last[id] === t) return; CK.last[id] = t; const e = $(id); if (e) e.textContent = t; };
  // Mirrors setT's de-dup: the 1s refreshNav tick used to rewrite --p/--ring-c
  // on every ring even when the value was unchanged, dirtying sidebar style 4×/s.
  const setRing = (id, p, c) => {
    const e = $(id); if (!e) return;
    const pv = Math.max(0, Math.min(100, p));
    if (CK.lastP[id] !== pv) { CK.lastP[id] = pv; e.style.setProperty('--p', pv); }
    if (c && CK.lastC[id] !== c) { CK.lastC[id] = c; e.style.setProperty('--ring-c', c); }
  };
  const totalSolved = () => (solved.physics || 0) + (solved.chemistry || 0) + (solved.maths || 0);

  // ---- Cockpit removed: the practice-modal header keeps its original layout ----
  function buildCockpit() {
    CK.built = true;
  }

  const _ckPips = () => (CK.critPrimed ? 3 : Math.min(3, Math.floor((CK.crit + 1) / 34)));

  function _ensureSessionOpen() {
    if (!CK.sessionOpen) {
      CK.sessionOpen = true;
      CK.combo = 0;
      CK.sessionCorrect = 0;
      CK.lastStreak = AppState.practiceCorrectStreak || 0;
      CK.sessionTarget = Math.max(1, (AppState.practiceQuestions && AppState.practiceQuestions.length) || 1);
      CK.crit = 0;
      CK.critPrimed = false;
      CK.critFlashUntil = 0;
      CK.missFlashUntil = 0;
      CK.missShielded = false;
      CK.lastCritLabel = '';
    }
  }

  function critPayout() {
    CK.critFlashUntil = Date.now() + 2200;
    CK.lastCritLabel = '3× CHAIN';
    CK.shields += 1; persistShields();
    try { if (typeof window.showSupercharged === 'function') window.showSupercharged({ sound: true, critLabel: '3× CHAIN' }); } catch (e) {}
  }

  function paintCkHud(practiceModal, srOverlay, active) {
    const now = Date.now();
    const isOverheat = document.body.classList.contains('overheat-active');
    const surge = !active ? '' : (isOverheat ? 'overheat' : (CK.critPrimed ? 'crit' : ''));
    if (CK.lastSurgeKey !== surge) {
      CK.lastSurgeKey = surge;
      [practiceModal, srOverlay].forEach((el) => {
        if (!el) return;
        if (surge) el.setAttribute('data-ck-surge', surge);
        else el.removeAttribute('data-ck-surge');
      });
    }
    const isCritFlash = CK.critFlashUntil > now;
    const isMissFlash = !isCritFlash && CK.missFlashUntil > now;
    const pips = isCritFlash ? 3 : _ckPips();
    const tag = isCritFlash
      ? 'CRIT'
      : isOverheat
        ? '3× OH'
        : CK.critPrimed
          ? 'ARMED'
          : (isMissFlash && CK.missShielded ? 'SHIELDED' : '');
    const hudKey = [CK.combo, pips, CK.shields, tag, isCritFlash ? 1 : 0, CK.critPrimed ? 1 : 0, isOverheat ? 1 : 0, isMissFlash ? 1 : 0].join('|');
    if (CK.lastHudKey === hudKey) return;
    CK.lastHudKey = hudKey;

    let inner = '';
    if (CK.combo > 0) inner += '<span class="ck-combo">' + CK.combo + '×</span>';
    inner += '<span class="ck-pips" aria-hidden="true">'
      + '<i class="ck-pip' + (pips >= 1 ? ' is-lit' : '') + '"></i>'
      + '<i class="ck-pip' + (pips >= 2 ? ' is-lit' : '') + '"></i>'
      + '<i class="ck-pip' + (pips >= 3 ? ' is-lit' : '') + '"></i>'
      + '</span>';
    if (tag) {
      inner += '<span class="ck-tag' + (tag === 'SHIELDED' ? ' is-shield' : '') + '">' + tag + '</span>';
    }
    if (CK.shields > 0) {
      inner += '<span class="ck-shield" title="Streak shields">S' + CK.shields + '</span>';
    }
    const aria = 'Combo ' + CK.combo + ', charge ' + pips + ' of 3'
      + (CK.critPrimed ? ', crit armed' : '')
      + (isCritFlash ? ', critical hit' : '')
      + (CK.shields > 0 ? ', ' + CK.shields + ' shields' : '');

    ['pq-ck-hud', 'sr-ck-hud'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.innerHTML = inner;
      el.setAttribute('aria-label', aria);
      el.classList.toggle('is-crit', isCritFlash || CK.critPrimed);
      el.classList.toggle('is-overheat', isOverheat);
      el.classList.toggle('is-miss', isMissFlash);
    });
  }

  // ---- Fast tick: derives session / combo / crit state from live state ----
  function fastTick() {
    try {
      const modal = $('practice-modal');
      const srOverlay = $('sr-practice-overlay');
      const srOpen = !!(srOverlay && srOverlay.parentNode);
      const modalActive = !!(modal && modal.classList.contains('active')) || srOpen;

      if (modalActive) {
        _ensureSessionOpen();
        const st = AppState.practiceCorrectStreak || 0;
        const streakDropped = (st < CK.lastStreak && CK.lastStreak > 0);
        // Unified miss handler fallback for callers outside CK_ENGINE.onSolve
        if (AppState._ckComboBreak || streakDropped) {
          AppState._ckComboBreak = false;
          CK.combo = 0; CK.critPrimed = false;
          if (CK.shields > 0) {
            CK.shields -= 1; persistShields();
            CK.crit = Math.min(CK.crit, 67);
            CK.missShielded = true;
          } else {
            CK.crit = 0;
            CK.missShielded = false;
          }
          CK.missFlashUntil = Date.now() + 900;
          CK.critFlashUntil = 0;
        } else if (st > CK.lastStreak) {
          if (CK.critPrimed) { critPayout(); CK.critPrimed = false; CK.crit = 0; }
          const inc = st - CK.lastStreak;
          CK.combo += inc;
          CK.sessionCorrect = Math.min(CK.sessionTarget, CK.sessionCorrect + inc);
          CK.crit = Math.min(100, CK.crit + 34);
          if (CK.crit >= 100) CK.critPrimed = true;
          if (CK.combo > 0 && CK.combo % 5 === 0) { CK.shields += 1; persistShields(); }
        }
        CK.lastStreak = st;
      } else {
        CK.sessionOpen = false;
      }
      paintCkHud(modal, srOverlay, modalActive);
    } catch (e) { ckErr(e); }
  }

  function onSolve(opts = {}) {
    const modal = $('practice-modal');
    const srOverlay = $('sr-practice-overlay');
    _ensureSessionOpen();
    AppState._ckComboBreak = false;

    if (!opts.correct) {
      CK.combo = 0;
      CK.critPrimed = false;
      let shieldUsed = false;
      if (CK.shields > 0) {
        CK.shields -= 1;
        persistShields();
        shieldUsed = true;
        CK.crit = Math.min(CK.crit, 67);
      } else {
        CK.crit = 0;
      }
      CK.missFlashUntil = Date.now() + 900;
      CK.missShielded = shieldUsed;
      CK.critFlashUntil = 0;
      CK.lastStreak = AppState.practiceCorrectStreak || 0;
      CK.lastHudKey = '';
      paintCkHud(modal, srOverlay, true);
      return {
        crit: false,
        critLabel: null,
        shieldUsed,
        combo: CK.combo,
        pips: _ckPips(),
        shields: CK.shields,
        streak: CK.lastStreak,
      };
    }

    let critLabel = null;
    if (!opts.suppressCrit) {
      if (opts.forceCritLabel) {
        critLabel = String(opts.forceCritLabel);
      } else if (CK.critPrimed) {
        critLabel = '3× CHAIN';
        CK.critPrimed = false;
        CK.crit = 0;
        CK.shields += 1;
        persistShields();
      } else {
        const q = opts.q || null;
        const qElo = q ? (typeof _safeQElo === 'function' ? _safeQElo(q) : (Number(q.qElo) || 1200)) : 1200;
        const secs = Number(opts.secs) || 0;
        const targetSecs = Number(opts.targetSecs) || 0;
        if (qElo >= 1600 && secs > 0 && targetSecs > 0 && (secs / targetSecs) <= 0.85) {
          critLabel = 'UNDER PACE';
        } else if (opts.isVault === true && q) {
          const logs = Array.isArray(q.historyLogs) ? q.historyLogs : [];
          const lastLog = logs.length ? logs[logs.length - 1] : null;
          const hadMiss = q.status === 'error'
            || q.status === 'wrong'
            || (lastLog && lastLog.result === 'incorrect')
            || (logs.length === 0 && (q.firstAttemptResult === 'incorrect' || (Number(q.mistakeCount) || 0) >= 1 || (Number(q.failCount) || 0) >= 1));
          if (hadMiss) critLabel = 'REDEEMED';
        }
      }
    }

    if (critLabel !== '3× CHAIN') {
      CK.crit = Math.min(100, CK.crit + 34);
      if (CK.crit >= 100) CK.critPrimed = true;
    }

    CK.combo += 1;
    CK.sessionCorrect = Math.min(CK.sessionTarget, CK.sessionCorrect + 1);
    if (CK.combo > 0 && CK.combo % 5 === 0) {
      CK.shields += 1;
      persistShields();
    }
    if (critLabel) {
      CK.critFlashUntil = Date.now() + 2200;
      CK.lastCritLabel = critLabel;
    }
    CK.missFlashUntil = 0;
    CK.missShielded = false;
    CK.lastStreak = AppState.practiceCorrectStreak || 0;
    CK.lastHudKey = '';
    paintCkHud(modal, srOverlay, true);

    return {
      crit: !!critLabel,
      critLabel,
      combo: CK.combo,
      critPrimed: CK.critPrimed,
      pips: _ckPips(),
      shields: CK.shields,
      streak: CK.lastStreak,
    };
  }

  window.CK_ENGINE = {
    state: () => ({
      combo: CK.combo,
      crit: CK.crit,
      pips: _ckPips(),
      critPrimed: CK.critPrimed,
      shields: CK.shields,
      sessionOpen: CK.sessionOpen,
      lastCritLabel: CK.lastCritLabel,
    }),
    onSolve,
    snapshot: () => ({
      combo: CK.combo,
      crit: CK.crit,
      critPrimed: CK.critPrimed,
      critFlashUntil: CK.critFlashUntil,
      missFlashUntil: CK.missFlashUntil,
      missShielded: CK.missShielded,
      shields: CK.shields,
      lastStreak: CK.lastStreak,
      sessionCorrect: CK.sessionCorrect,
      sessionOpen: CK.sessionOpen,
      lastCritLabel: CK.lastCritLabel,
    }),
    rollback: (snap) => {
      if (!snap || typeof snap !== 'object') return;
      CK.combo = snap.combo | 0;
      CK.crit = Number(snap.crit) || 0;
      CK.critPrimed = !!snap.critPrimed;
      CK.critFlashUntil = snap.critFlashUntil || 0;
      CK.missFlashUntil = snap.missFlashUntil || 0;
      CK.missShielded = !!snap.missShielded;
      if (typeof snap.shields === 'number') { CK.shields = snap.shields; persistShields(); }
      CK.lastStreak = snap.lastStreak | 0;
      CK.sessionCorrect = snap.sessionCorrect | 0;
      CK.sessionOpen = !!snap.sessionOpen;
      CK.lastCritLabel = snap.lastCritLabel || '';
      CK.lastHudKey = '';
      paintCkHud($('practice-modal'), $('sr-practice-overlay'), CK.sessionOpen);
    },
    addShield: (n = 1) => {
      CK.shields = Math.max(0, CK.shields + (Number(n) || 0));
      persistShields();
      CK.lastHudKey = '';
      paintCkHud($('practice-modal'), $('sr-practice-overlay'), CK.sessionOpen);
      return CK.shields;
    },
    armCrit: () => {
      const modal = $('practice-modal');
      const srOverlay = $('sr-practice-overlay');
      const activeNow = !!(modal && modal.classList.contains('active')) || !!(srOverlay && srOverlay.parentNode);
      if (activeNow) _ensureSessionOpen();
      CK.crit = 100;
      CK.critPrimed = true;
      CK.lastHudKey = '';
      paintCkHud(modal, srOverlay, activeNow || CK.sessionOpen);
      return true;
    },
    fastTick,
  };
  try {
    if (!window._hotzoneListenerBound) {
      window._hotzoneListenerBound = true;
      window.addEventListener('jmax:lockin-hotzone', () => {
        try { activateOverheat(); } catch (_) {}
        try { if (window.CK_ENGINE && typeof window.CK_ENGINE.armCrit === 'function') window.CK_ENGINE.armCrit(); } catch (_) {}
        try { showSupercharged({ sound: true, critLabel: 'HOT ZONE', allowOverheat: false }); } catch (_) {}
      });
    }
  } catch (_) {}

  // ---- Navigation helpers ----
  // The nav is static markup — a resolved hit is memoized forever; the
  // textContent fallback still runs for tabs that miss the attribute.
  const _navItemCache = new Map();
  function ckNavItem(tab, label) {
    const cached = _navItemCache.get(tab);
    if (cached) { if (cached.isConnected) return cached; _navItemCache.delete(tab); }
    let el = document.querySelector('.nav-item[data-tab="' + tab + '"]');
    if (!el) [...document.querySelectorAll('.nav-item')].forEach(n => { if ((n.textContent || '').indexOf(label) >= 0) el = n; });
    if (el) _navItemCache.set(tab, el);
    return el;
  }
  function buildNav() {
    if (CK.navBuilt) return;
    const sb = $('sidebar'); if (!sb) return;
    const logo = sb.querySelector('.logo-container');

    const loop = document.createElement('div');
    loop.className = 'nav-ck-loop';
    loop.innerHTML =
      '<div class="nav-ck-loop-title">TODAY\'S LOOP <span class="nav-ck-risk" id="nav-ck-risk">close it to keep the streak</span></div>' +
      '<div class="nav-ck-arcs">' +
        arc('p', 'P', '#3ddcff') + arc('c', 'C', '#22c55e') + arc('m', 'M', '#ffb224') + arc('f', '✓', '#a78bfa') +
      '</div>';
    if (logo && logo.nextSibling) logo.parentNode.insertBefore(loop, logo.nextSibling); else sb.appendChild(loop);

    const profile = sb.querySelector('.user-profile');
    if (profile) {
      const ladder = document.createElement('div');
      ladder.className = 'nav-ck-ladder';
      ladder.id = 'nav-ck-ladder';
      profile.appendChild(ladder);
    }
    CK.navBuilt = true;
  }
  function arc(key, label, color) {
    return '<div class="nav-ck-arc"><div class="ck-ring nav-ck-ring" id="nav-ck-arc-' + key + '" style="--ring-c:' + color + '"><div class="ck-ring-hole"><span class="nav-ck-arc-lbl">' + label + '</span></div></div></div>';
  }

  // ── Incremental "fixed today" counter ──
  // ckFixToday() used to rescan EVERY history log of EVERY question on every
  // navHeavy recompute — O(bank × 30 logs) of Date.parse churn on the 1s tick.
  // Now it's a per-day cache: seeded once per day with a single full scan, then
  // bumped in O(1) by the same hook matrix.js calls when a correct SR log is
  // committed (__ckBumpTodayFix). The per-second tick becomes a pure cache hit.
  const _fixDayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  let _fixCache = { day: '', counts: { physics: 0, chemistry: 0, maths: 0 } };
  function _scanFixToday() {
    const d = new Date();
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayEnd = dayStart + 86400000;
    const c = { physics: 0, chemistry: 0, maths: 0 };
    for (const q of AppState.questionBank) {
      if (!q.historyLogs) continue;
      for (const l of q.historyLogs) {
        if (l && l.result === 'correct' && l.timestamp) {
          const t = typeof l.timestamp === 'string' ? Date.parse(l.timestamp) : l.timestamp;
          if (t >= dayStart && t < dayEnd) {
            // IDENTICAL canonical rule to __ckBumpTodayFix below, or a
            // 'math'-labelled question is counted here but not on the
            // incremental bump and the nav ring permanently disagrees with
            // the vault rail.
            const s = normSubjKeyStrict(q.subject); if (s) c[s]++;
          }
        }
      }
    }
    return c;
  }
  function ckFixToday() {
    const day = _fixDayKey();
    if (_fixCache.day !== day) _fixCache = { day, counts: _scanFixToday() };
    return _fixCache.counts;
  }
  // Called by matrix.js submitPracticeLog on every correct SR log commit.
  window.__ckBumpTodayFix = (subject) => {
    try {
      const day = _fixDayKey();
      if (_fixCache.day !== day) _fixCache = { day, counts: _scanFixToday() };
      const s = normSubjKeyStrict(subject);
      if (s) _fixCache.counts[s] = (_fixCache.counts[s] || 0) + 1;
      // Nudge the memoized nav derivation so the ring reflects it promptly.
      try { window.__jmaxDataDirty = (window.__jmaxDataDirty || 0) + 1; } catch (_) {}
    } catch (e) {}
  };
  function ckReadyCount() {
    let n = 0;
    for (const q of AppState.questionBank) {
      if (q.errorReason && (q.status === 'error' || q.status === 'solved' || q.status === 'wrong')) {
        try { if (getDueStatus(q).status === 'ready') n++; } catch (e) {}
      }
    }
    return n;
  }
  function ckLowHealth() {
    const map = {};
    for (const q of AppState.questionBank) {
      if (q.errorReason && (q.status === 'error' || q.status === 'solved' || q.status === 'wrong')) {
        const k = (q.subject || '') + '||' + (q.chapter || ''); (map[k] = map[k] || { s: q.subject, c: q.chapter });
      }
    }
    let worst = null;
    for (const k in map) { const h = _getChapterHealth(map[k].s, map[k].c); if (h < 45 && (worst === null || h < worst.h)) worst = { h: h, c: map[k].c }; }
    return worst;
  }

  // ── Memoized heavy derivations ──────────────────────────────────────────
  // ckFixToday / ckReadyCount / ckLowHealth each scan the ENTIRE question
  // bank (and every history log). refreshNav() runs every second and slowTick
  // every 4s — with a big bank that is constant O(n·logs) main-thread work
  // forever. Now they recompute only when (a) data changed via saveAllAsync
  // (window.__jmaxDataDirty) or (b) 30s TTL elapsed (keeps hour-of-day /
  // midnight drift correct). The per-second tick becomes a pure cache hit.
  const NAV_HEAVY_TTL = 30000;
  const NAV_HEAVY_MIN_INTERVAL = 2000; // even when dirty, rescan at most every 2s
  let _navHeavy = { at: 0, dirty: -1, fix: null, ready: 0, low: null };
  function navHeavy() {
    const dirty = (typeof window.__jmaxDataDirty === 'number') ? window.__jmaxDataDirty : 0;
    const now = Date.now();
    if (_navHeavy.fix !== null && now - _navHeavy.at <= NAV_HEAVY_TTL) {
      // ckFixToday is now O(1)-cached, but ckReadyCount/ckLowHealth still scan
      // the bank. A dirty bump (per save) must not trigger a full rescan on
      // the very next 1s tick — enforce a floor so a solve burst costs one
      // rescan instead of one per second.
      if (dirty === _navHeavy.dirty || now - _navHeavy.at < NAV_HEAVY_MIN_INTERVAL) {
        return _navHeavy;
      }
    }
    _navHeavy = { at: now, dirty, fix: ckFixToday(), ready: ckReadyCount(), low: ckLowHealth() };
    return _navHeavy;
  }
  function setBadge(tab, label, n, glow) {
    const item = ckNavItem(tab, label); if (!item) return;
    let b = item.querySelector('.nav-ck-badge');
    if (n > 0) {
      if (!b) { b = document.createElement('span'); b.className = 'nav-ck-badge'; item.appendChild(b); }
      b.textContent = n; b.classList.toggle('glow', !!glow);
    } else if (b) { b.remove(); }
  }
  function setBeacon(tab, label, on) {
    const item = ckNavItem(tab, label); if (!item) return;
    let d = item.querySelector('.nav-ck-beacon');
    if (on) { if (!d) { d = document.createElement('span'); d.className = 'nav-ck-beacon'; item.insertBefore(d, item.firstChild); } }
    else if (d) { d.remove(); }
  }

  function refreshNav() {
    try {
      buildNav();
      const sb = $('sidebar'); if (!sb) return;
      const tgt = AppState.activeTargets || baseTargets || {};
      const heavy = navHeavy();
      const fix = heavy.fix;
      const bt = baseErrorTargets || {};
      setRing('nav-ck-arc-p', tgt.physics ? Math.min(100, (solved.physics / tgt.physics) * 100) : 0);
      setRing('nav-ck-arc-c', tgt.chemistry ? Math.min(100, (solved.chemistry / tgt.chemistry) * 100) : 0);
      setRing('nav-ck-arc-m', tgt.maths ? Math.min(100, (solved.maths / tgt.maths) * 100) : 0);
      const fixTot = (fix.physics + fix.chemistry + fix.maths), fixTgt = (bt.physics + bt.chemistry + bt.maths) || 1;
      setRing('nav-ck-arc-f', Math.min(100, (fixTot / fixTgt) * 100));

      const loopDone = (solved.physics >= (tgt.physics || 1)) && (solved.chemistry >= (tgt.chemistry || 1)) && (solved.maths >= (tgt.maths || 1)) && fixTot >= fixTgt;
      const loop = sb.querySelector('.nav-ck-loop'); if (loop) loop.classList.toggle('ck-loop-done', loopDone);

      const atRisk = new Date().getHours() >= 18 && totalSolved() === 0;
      sb.classList.toggle('ck-streak-danger', atRisk);
      const riskText = atRisk ? '🚨 STREAK AT RISK — solve 1 now' : (loopDone ? '🌌 LOOP CLOSED' : 'close it to keep the streak');
      const risk = $('nav-ck-risk'); if (risk && risk.textContent !== riskText) risk.textContent = riskText;

      // tier ladder mini-map — only rewrite DOM when the rungs actually change
      // (this innerHTML churn every 1s also fired the global Math observer,
      // which tree-walked the sidebar on every tick).
      const ladder = $('nav-ck-ladder');
      if (ladder && typeof ELO_RANK_TIERS !== 'undefined') {
        const elo = (AppState.elo && AppState.elo.global) || 1200;
        const cur = getRankTierDetails(elo).name;
        const idx = ELO_RANK_TIERS.findIndex(t => elo >= t.min && elo <= t.max);
        const show = ELO_RANK_TIERS.slice(Math.max(0, idx - 1), idx + 2);
        const html = show.map(t => '<div class="nav-ck-rung' + (t.name === cur ? ' here' : '') + '"><span class="nav-ck-rung-ic">' + _tierIconMarkup(t) + '</span><span class="nav-ck-rung-nm">' + t.name + '</span></div>').join('');
        if (ladder.getAttribute('data-rungs') !== html) {
          ladder.setAttribute('data-rungs', html);
          ladder.innerHTML = html;
        }
      }

      // beacons
      setBeacon('practice', 'Grind Station', CK.sessionOpen && CK.sessionCorrect > 0);
    } catch (e) { ckErr(e); }
  }
  function slowTick() {
    try {
      const heavy = navHeavy();
      setBadge('errors', 'The Vault', heavy.ready, true);
      const low = heavy.low;
      const pItem = ckNavItem('practice', 'Grind Station');
      if (pItem) pItem.classList.toggle('nav-ck-pulse', !!low);
    } catch (e) { ckErr(e); }
  }

  function boot() {
    if (!document.body) { requestAnimationFrame(boot); return; }
    buildCockpit(); buildNav(); refreshNav(); slowTick();
    setInterval(fastTick, 250);
    setInterval(() => { refreshNav(); }, 1000);
    setInterval(slowTick, 4000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();