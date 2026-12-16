// ==================== MATRIX MODULE ====================
// Error Matrix UI — SR-powered card rendering, filtering, practice logging.
//
// Only imports from storage.js — no cross-module circular dependencies.

import {
    AppState,
    saveAllAsync,
    changeCount,
    // Daily-solved counters (fallback leg of the keep-going nudge).
    solved,
    fetchMediaFromDrive,
    formatTime,
    waitForDriveToken,
    escapeHtml,
    // ── Daily/subjective study-time tracker (shared with Pomodoro + app.js) ──
    studySecs,
    // ── SR engine imports ──
    computeSR,
    getDueStatus,
    SR_FRICTION_TYPES,
    SR_FRICTION_LABELS,
    SR_FRICTION_WEIGHTS,
    formatSRDate,
    recordCloudTombstone,
    // Canonical subject-key mapper (physics/chemistry/maths) for counter writes.
    normSubjKey,
    // Strict variant: returns null for a non-canonical subject. COUNTER writes
    // must use this and skip on null, never silently credit 'physics'.
    normSubjKeyStrict,
    // Canonical frictionTypes parser (JSON string | raw array | bare legacy token).
    parseFrictionTypes,
    // Mock-test labelling: dashboard ledgers skip mock questions/chapters.
    isMockChapterName,
    isMockQuestion,
    // Chapter weightage for exam-aware risk sorting in the Decay Grid.
    getChapterWeight,
    resolveChapterWeightInfo,
    setChapterWeightOverride,
    // ── Shared "user is mid-activity" registry (interruption gating) ──
    SessionFocus,
} from './storage.js';

// Mario recap — same singleton the Arena stage uses. Zero-dependency module.
import { SessionRecap } from './mario-recap.js';

// CNS Load & Night/Junk-rep guard — pure leaf module (used for abort rollback
// when closing an unlogged Vault solve before submitPracticeLog runs).
import { CNSLoad } from './cns-load.js';
import { buildQuestionTagMap, formatShortDateLabel } from './study-tags.js';

// Memory Kernel v2 — canonical pure implementation (imported directly; the
// kernel has zero dependencies so this cannot form a cycle).
import {
    chapterMemoryStats,
    currentRetrievability,
    retrievabilityAt,
    hydrateMemory,
    hasReviewRecord,
    updateMemoryOnReview,
    isLeech,
} from './memory.js';

// Cognitive Cortex v4 — brain-like scheduling layer (pure, zero DOM; same
// no-cycle contract as memory.js). Powers priority ordering, per-tag leak,
// contagion, age/overdue priors, load-balanced fuzzing and exam-day scheduling.
import {
    buildDailyLoadMap,
    buildTagInventory,
    CORTEX_PARAMS,
    commitCortexReview,
    computeTagProfiles,
    collectLapseEvents,
    cortexPriority,
    cortexRetrievability,
    interleaveAndBurySiblings,
    leakOf,
    normalizeTag,
    preReviewSnapshot,
    scheduleNextReview,
    selectCortexQueue,
    suggestTags,
} from './cortex.js';

// ---------------------------------------------------------------------------
//  Daily Core Queue state
// ---------------------------------------------------------------------------
let _dailyQueueActive = false;
let _dailyQueueCelebratedDate = null;

const DAILY_QUEUE_LIMITS = {
    physics: 5,
    maths: 5,
    chemistry: 10,
};

// Daily-queue snapshot — the 5 physics / 5 maths / 10 chemistry question IDs
// are locked ONCE per local day. Solving a question marks it done but does NOT
// pull in a replacement; the slot stays "completed" until the next day, when a
// fresh snapshot is generated.
let _dailyQueueSnapshot = { date: null, ids: [] };

// localStorage key for the persistent daily-queue snapshot. Acts as a secondary
// fallback cache layer that survives browser refreshes, preventing cold-boot
// cache drift mid-day (i.e. the queue scrambling/cycling/re-pulling new items
// after a page reload).
const DAILY_QUEUE_LS_KEY = 'jeemax_daily_queue_snapshot';

// ---------------------------------------------------------------------------
//  Cognitive Cortex v3 — memoized per-render context
// ---------------------------------------------------------------------------
// Tag inventory / leak profiles / lapse events are pure derivations over the
// whole bank. Rebuilding them is O(N·logs) — trivially cheap next to this
// module's existing innerHTML card wipes and forced-layout filter pass, but
// autocomplete keystrokes and multi-surface renders shouldn't recompute, so
// the bundle memoizes on a bank revision counter bumped by EVERY mutating
// path (solve commit / manual add / delete / tag edit).
let _bankRev = 0;
function _bumpBankRev() { _bankRev++; }

/**
 * Force the cortex ctx cache to rebuild.
 *
 * `AppState.questionBank` is mutated from three modules (matrix.js,
 * app.js, storage.js), but the cache key lives here and only matrix.js's own
 * paths bump `_bankRev`. Without this export, a chapter import, a
 * chapter-question delete, a duplicate purge, or a cloud/tab merge left the
 * vault sorting on the PRE-mutation profiles and lapse events: prices frozen
 * until a solve happened to rebuild them. Call it after any bank mutation
 * made outside matrix.js.
 */
export function _invalidateMatrixCtx() {
    _cortexCache.rev = -1;
    _cortexCache.len = -1;
    _cortexCache.ctx = null;
}
// A module-local event: storage.js/app.js/mock.js cannot import this symbol
// without forming a circular edge (matrix.js imports storage.js at top level,
// and storage.js's AppState is in TDZ until its own body finishes — the edge
// made matrix.js evaluate mid-storage.js-body and throw
// "Cannot access 'AppState' before initialization"). The CustomEvent hop keeps
// the dependency direction acyclic. Guarded for Node (smoke tests import
// this module without a DOM).
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('error-matrix:bank-mutated', _invalidateMatrixCtx);
}

const _cortexCache = { rev: -1, len: -1, ctx: null };

/**
 * Build (or reuse) the cortex context: { inventory, profiles, lapseEvents }.
 * Every consumer wraps its use in try/catch — a cortex fault must degrade to
 * the legacy sort order, never blank the vault.
 */
// Cortex calls `chapterWeight(chapter)` with one argument, so handing it
// getChapterWeight directly left maps undefined and resolveChapterWeight
// resolved from the static JEE_CHAPTER_WEIGHTS table alone — every user
// override and every AI-stamped niche weight was silently ignored in vault
// ordering, cortex priority and scheduleNextReview. This is the ONE place the
// maps are bound for cortex, matching the shape directive.js already uses.
function _cortexCtxChapterWeight(chapter) {
    return getChapterWeight(chapter, {
        overrides: AppState.userChapterWeights,
        ai: AppState.chapterWeights,
    });
}

function _buildVaultLoadMap(nowMs) {
    try {
        const items = [
            ...(Array.isArray(AppState.questionBank) ? AppState.questionBank : []),
            ...(Array.isArray(AppState.flashcards) ? AppState.flashcards : []),
        ];
        return buildDailyLoadMap(items, nowMs || Date.now());
    } catch (_) {
        return null;
    }
}

function _cortexCtx(nowMs) {
    const bank = AppState.questionBank;
    const now = nowMs || Date.now();
    if (_cortexCache.ctx && _cortexCache.rev === _bankRev && _cortexCache.len === bank.length) {
        return _cortexCache.ctx;
    }
    let ctx;
    try {
        const inventory = buildTagInventory(bank);
        const { profiles } = computeTagProfiles(bank, { nowMs: now });
        const lapseEvents = collectLapseEvents(bank, { nowMs: now });
        ctx = {
            nowMs: now,
            examDateMs: _examDateMsSafe(),
            inventory,
            profiles,
            lapseEvents,
            chapterWeight: _cortexCtxChapterWeight,
        };
    } catch (e) {
        console.error('[cortex] context build failed — degrading to legacy ordering:', e);
        ctx = null;
    }
    _cortexCache.rev = _bankRev;
    _cortexCache.len = bank.length;
    _cortexCache.ctx = ctx;
    return ctx;
}

/** Priority with a legacy-shaped fallback (never NaN, never throws). */
function _safeCortexPriority(q, ctx) {
    try {
        const p = cortexPriority(q, ctx || undefined);
        return isFinite(p) ? p : 0;
    } catch (_) { return 0; }
}

/**
 * Memoized priority lookup for SORTS.
 *
 * A comparator that recomputes cortexPriority on every call costs
 * O(N log N) full evaluations per render (hydrateMemory parses dates,
 * effectiveStability walks historyLogs, synapseCharge scans lapse events).
 * Priorities are stable within one context generation (same bank revision,
 * same evaluation instant), so each question is computed AT MOST ONCE per
 * render pass and the sort itself becomes plain number comparisons.
 */
function _prioOf(q, ctx) {
    if (!ctx) return _safeCortexPriority(q, null);
    let memo = ctx._prio;
    if (!memo) { memo = new Map(); ctx._prio = memo; }
    const id = String(q && q.id);
    let p = memo.get(id);
    if (p === undefined) {
        p = _safeCortexPriority(q, ctx);
        memo.set(id, p);
    }
    return p;
}

// ---------------------------------------------------------------------------
//  Local modal helpers
// ---------------------------------------------------------------------------
function _openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.style.display = 'flex';
    requestAnimationFrame(() => { m.classList.add('active'); });
}

function _closeModalStr(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.remove('active');
    setTimeout(() => { if (!m.classList.contains('active')) m.style.display = 'none'; }, 300);
}

// ==================== ERROR MATRIX ====================

export function openErrorMatrix(subject, element) {
    // Deactivate daily queue cleanly when switching subjects
    if (_dailyQueueActive) {
        _dailyQueueActive = false;
        const btn = document.getElementById('daily-queue-btn');
        if (btn) {
            btn.classList.remove('active');
            const lbl = btn.querySelector('.dq-btn-label');
            if (lbl) lbl.textContent = 'Start Fix Queue';
        }
        const badge = document.getElementById('daily-queue-badge');
        if (badge) badge.style.display = 'none';
        const shell = document.querySelector('.vault-shell');
        if (shell) shell.classList.remove('queue-active');
        const listEl = document.getElementById('error-list-container');
        if (listEl) listEl.classList.remove('is-daily-queue');
        _setQueueFilterMode(false);
        const allPill = document.querySelector('.emf-pill-group[data-emf-filter="status"] .matrix-pill[data-emf-value="all"]');
        if (allPill) allPill.classList.add('active');
        const statusCarrier = document.getElementById('filter-status');
        if (statusCarrier) statusCarrier.value = 'all';
    }

    _activeChapterScope = null;
    _kbFocusedQId = null;
    const chapCarrier = document.getElementById('filter-chapter');
    if (chapCarrier) chapCarrier.value = '';
    if (typeof window !== 'undefined' && typeof window.syncDockedEcho === 'function') {
        try { window.syncDockedEcho(); } catch (_) {}
    }

    document.querySelectorAll('.subject-folder').forEach(f => f.classList.remove('active'));
    // Callers pass the clicked element explicitly (onclick="…(…, this)");
    // never fall back to the legacy window.event global (strict-mode crash).
    if (element) {
        element.classList.add('active');
    }
    AppState.currentErrorSubject = subject.toLowerCase();
    _syncVaultSubjectUi(AppState.currentErrorSubject, false);
    document.getElementById('error-matrix-title').textContent =
        `${subject.charAt(0).toUpperCase() + subject.slice(1)} Matrix`;
    renderErrorMatrixFromBank();
    filterErrors();
}

function _syncVaultSubjectUi(subj, isQueue) {
    if (typeof document === 'undefined') return;
    const s = _normSubj(subj || 'physics');
    const shell = document.querySelector('#view-errors .vault-shell');
    if (shell) shell.setAttribute('data-subject', s);
    const dot = document.getElementById('vault-masthead-dot');
    if (dot) {
        dot.className = 'vt-subj-dot ' + (s === 'chemistry' ? 'is-c' : (s === 'maths' ? 'is-m' : 'is-p'));
    }
    const kicker = document.getElementById('vault-subject-kicker');
    if (kicker) {
        kicker.textContent = isQueue
            ? 'CORTEX PRIORITY // DAILY CORE'
            : `SPACED REPETITION // ${s.toUpperCase()}`;
    }
}

function _voidVaultReticleSvg() {
    return `<svg class="em-empty-reticle" width="52" height="52" viewBox="0 0 56 56" fill="none" aria-hidden="true">` +
        `<circle cx="28" cy="28" r="22" stroke="rgba(182, 208, 240, 0.22)" stroke-width="1" stroke-dasharray="2 3.5"/>` +
        `<circle cx="28" cy="28" r="12" stroke="rgba(190, 232, 255, 0.40)" stroke-width="1"/>` +
        `<path d="M28 2v7M28 47v7M2 28h7M47 28h7" stroke="rgba(190, 232, 255, 0.48)" stroke-width="1.1" stroke-linecap="round"/>` +
        `<circle cx="28" cy="28" r="2.2" fill="rgba(190, 232, 255, 0.78)"/>` +
        `</svg>`;
}

function _renderVaultTelemetryStrip(withStatus, opts) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('vault-telemetry-strip');
    if (!el) return;
    const isQueue = !!(opts && opts.isQueue);
    const items = Array.isArray(withStatus) ? withStatus : [];
    const total = items.length;
    if (total === 0) {
        el.innerHTML = isQueue
            ? `<div class="vt-metrics">` +
                `<div class="vt-metric is-ok"><span class="vt-m-val">0</span><span class="vt-m-lbl">DUE IN QUEUE</span></div>` +
                `<div class="vt-metric"><span class="vt-m-val">0/0</span><span class="vt-m-lbl">CLEARED TODAY</span></div>` +
              `</div>`
            : `<div class="vt-metrics">` +
                `<div class="vt-metric is-ok"><span class="vt-m-val">0</span><span class="vt-m-lbl">DUE NOW</span></div>` +
                `<div class="vt-metric"><span class="vt-m-val">0</span><span class="vt-m-lbl">DUE SOON</span></div>` +
                `<div class="vt-metric"><span class="vt-m-val">—</span><span class="vt-m-lbl">MEAN RECALL</span></div>` +
                `<div class="vt-metric"><span class="vt-m-val">0/0</span><span class="vt-m-lbl">MASTERED</span></div>` +
              `</div>`;
        return;
    }
    const counts = { ready: 0, due_soon: 0, scheduled: 0, mastered: 0 };
    let recallSum = 0;
    let recallN = 0;
    for (const item of items) {
        const st = item && item.st;
        if (st in counts) counts[st]++;
        const q = item && item.q;
        if (q) {
            try {
                const r = cortexRetrievability(q);
                if (Number.isFinite(r)) {
                    recallSum += Math.max(0, Math.min(1, r)) * 100;
                    recallN++;
                }
            } catch (_) {}
        }
    }
    const meanRecall = recallN > 0 ? Math.round(recallSum / recallN) : null;
    const pReady = ((counts.ready / total) * 100).toFixed(2);
    const pSoon = ((counts.due_soon / total) * 100).toFixed(2);
    const pSched = ((counts.scheduled / total) * 100).toFixed(2);
    const pMast = ((counts.mastered / total) * 100).toFixed(2);
    const recallTone = meanRecall == null ? '' : (meanRecall >= 80 ? 'is-ok' : (meanRecall >= 55 ? 'is-warn' : 'is-crit'));

    if (isQueue) {
        const doneToday = items.filter(x => x && x.q && _isCompletedToday(x.q)).length;
        const leftToday = Math.max(0, total - doneToday);
        const pctDone = ((doneToday / total) * 100).toFixed(2);
        el.innerHTML =
            `<div class="vt-decay-bar" aria-hidden="true">` +
                `<span class="vt-seg is-mast" style="width:${pctDone}%"></span>` +
                `<span class="vt-seg is-ready" style="width:${(100 - Number(pctDone)).toFixed(2)}%"></span>` +
            `</div>` +
            `<div class="vt-metrics">` +
                `<div class="vt-metric ${leftToday > 0 ? 'is-crit' : 'is-ok'}"><span class="vt-m-val">${leftToday}</span><span class="vt-m-lbl">LEFT TODAY</span></div>` +
                `<div class="vt-metric ${doneToday === total ? 'is-ok' : ''}"><span class="vt-m-val">${doneToday}/${total}</span><span class="vt-m-lbl">CLEARED</span></div>` +
                `<div class="vt-metric ${recallTone}"><span class="vt-m-val">${meanRecall != null ? meanRecall + '%' : '—'}</span><span class="vt-m-lbl">MEAN RECALL</span></div>` +
                `<div class="vt-metric"><span class="vt-m-val">${total}</span><span class="vt-m-lbl">QUEUE CAP</span></div>` +
            `</div>`;
        return;
    }

    el.innerHTML =
        `<div class="vt-decay-bar" aria-hidden="true">` +
            `<span class="vt-seg is-ready" style="width:${pReady}%"></span>` +
            `<span class="vt-seg is-soon" style="width:${pSoon}%"></span>` +
            `<span class="vt-seg is-sched" style="width:${pSched}%"></span>` +
            `<span class="vt-seg is-mast" style="width:${pMast}%"></span>` +
        `</div>` +
        `<div class="vt-metrics">` +
            `<div class="vt-metric ${counts.ready > 0 ? 'is-crit' : 'is-ok'}"><span class="vt-m-val">${counts.ready}</span><span class="vt-m-lbl">DUE NOW</span></div>` +
            `<div class="vt-metric ${counts.due_soon > 0 ? 'is-warn' : ''}"><span class="vt-m-val">${counts.due_soon}</span><span class="vt-m-lbl">DUE SOON</span></div>` +
            `<div class="vt-metric ${recallTone}"><span class="vt-m-val">${meanRecall != null ? meanRecall + '%' : '—'}</span><span class="vt-m-lbl">MEAN RECALL</span></div>` +
            `<div class="vt-metric ${counts.mastered === total ? 'is-ok' : ''}"><span class="vt-m-val">${counts.mastered}/${total}</span><span class="vt-m-lbl">MASTERED</span></div>` +
        `</div>`;
}

// Normalize subject keys. Delegates to the CANONICAL storage.js mapper so
// filtering/grouping agrees with how questions were written: the previous
// local trim+lowercase skipped alias mapping, so a question stored as
// "Mathematics" was counted as maths but filtered as "mathematics" — an
// invisible row in the Vault.
function _normSubj(s) {
    return normSubjKey(s);
}

// ── Staggered macrotask chain ──────────────────────────────────────────────
// Runs an array of layout-heavy DOM rebuild functions SEQUENTIALLY, each in
// its own macrotask, with one requestAnimationFrame yield between them.
//
// Why: renderErrorMatrixFromBank (N-card innerHTML wipe), filterErrors (forced
// layout reads via getBoundingClientRect on every card),
// renderErrorResolutionDashboard (SVG sparkline rebuild), updateUI (full HUD
// recompute), renderGraph (candlestick SVG rebuild), and renderEloMatrix (MMR
// grid SVG rebuild) are each 10-60ms of synchronous main-thread work on mobile
// WebKit. Running them all inside ONE animation frame hijacks the main thread
// for 80-200ms, which drops the drawer-close transition frames, the red/green
// flash overlay, the streak-canvas flame, and the Elo-chip injection.
//
// By yielding one rAF between tasks, the compositor gets a clean paint window
// in every gap, so the visual animations stay on the GPU while the CPU
// rebuilds churn through the structural DOM work one chunk at a time.
//
// Safe for re-entrancy: each task is self-contained; the chain never shares
// mutable state between ticks.
function _staggeredChain(tasks) {
    let i = 0;
    const next = () => {
        if (i >= tasks.length) return;
        const task = tasks[i++];
        try { task(); } catch (e) { console.error('staggered task fault:', e); }
        if (i < tasks.length) {
            // rAF → setTimeout(0): the rAF fires before the next paint (letting
            // the compositor flush any pending animation frames), then the
            // setTimeout defers the next heavy task to the following macrotask
            // so the paint actually commits before the CPU is re-hijacked.
            requestAnimationFrame(() => setTimeout(next, 0));
        }
    };
    next();
}

// ── Vault Presentation State (Chapter Grouping Default + Flat Toggle + Keyboard Focus) ─
const VAULT_VIEW_LS_KEY = 'jeemax_vault_view';
let _vaultViewMode = 'grouped'; // 'grouped' | 'list'
try {
    if (typeof localStorage !== 'undefined') {
        const savedView = localStorage.getItem(VAULT_VIEW_LS_KEY);
        if (savedView === 'grouped' || savedView === 'list') {
            _vaultViewMode = savedView;
        }
    }
} catch (_) {}

const _collapsedChapters = new Set(); // "${subj}::${chapKey}"
let _activeChapterScope = null;       // normalized chapKey when "Practice all ->" launched
let _kbFocusedQId = null;             // string id of currently j/k-focused mistake row

function _syncVaultViewAttr() {
    if (typeof document === 'undefined') return;
    const shell = document.querySelector('#view-errors .vault-shell');
    if (shell) shell.setAttribute('data-vault-view', _vaultViewMode);
    const toggleBtn = document.getElementById('vault-view-toggle-btn');
    if (toggleBtn) {
        const isGrouped = _vaultViewMode === 'grouped';
        toggleBtn.classList.toggle('is-active', !isGrouped);
        toggleBtn.setAttribute('aria-pressed', isGrouped ? 'true' : 'false');
        toggleBtn.title = isGrouped
            ? 'Grouped by Chapter — click for flat list (g)'
            : 'Flat List — click to group by chapter (g)';
    }
}

export function setVaultViewMode(mode, _el) {
    const nextMode = mode === 'list' ? 'list' : 'grouped';
    _vaultViewMode = nextMode;
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(VAULT_VIEW_LS_KEY, nextMode);
    } catch (_) {}
    _syncVaultViewAttr();
    if (!_dailyQueueActive) {
        renderErrorMatrixFromBank();
        filterErrors();
    }
}

export function toggleVaultGrouping() {
    setVaultViewMode(_vaultViewMode === 'grouped' ? 'list' : 'grouped');
}

function _clearKbFocus() {
    _kbFocusedQId = null;
    if (typeof document === 'undefined') return;
    document.querySelectorAll('#error-list-container .error-block.is-kb-focused').forEach(el => {
        el.classList.remove('is-kb-focused');
        el.setAttribute('tabindex', '-1');
    });
}

function _getFocusableVaultBlocks() {
    if (typeof document === 'undefined') return [];
    const blocks = Array.from(document.querySelectorAll('#error-list-container .error-block:not(.hidden)'));
    return blocks.filter(el => {
        const grp = el.closest('.vault-chap-group');
        return !grp || (!grp.hidden && !grp.classList.contains('is-collapsed'));
    });
}

function _applyKbFocus(el, { scroll = true, domFocus = false } = {}) {
    if (!el) return;
    document.querySelectorAll('#error-list-container .error-block.is-kb-focused').forEach(node => {
        if (node !== el) {
            node.classList.remove('is-kb-focused');
            node.setAttribute('tabindex', '-1');
        }
    });
    el.classList.add('is-kb-focused');
    el.setAttribute('tabindex', '0');
    _kbFocusedQId = el.getAttribute('data-qid') || '';
    if (domFocus) {
        try { el.focus({ preventScroll: true }); } catch (_) {}
    }
    if (scroll) {
        try { el.scrollIntoView({ block: 'nearest', behavior: 'auto' }); } catch (_) {}
    }
}

function _moveVaultFocus(delta) {
    const blocks = _getFocusableVaultBlocks();
    if (!blocks.length) return;
    let idx = _kbFocusedQId ? blocks.findIndex(el => el.getAttribute('data-qid') === String(_kbFocusedQId)) : -1;
    if (idx === -1) {
        idx = delta >= 0 ? 0 : blocks.length - 1;
    } else {
        idx = Math.max(0, Math.min(blocks.length - 1, idx + delta));
    }
    _applyKbFocus(blocks[idx], { scroll: true, domFocus: true });
}

export function toggleVaultChapter(chapKey) {
    if (!chapKey || typeof document === 'undefined') return;
    const subj = _normSubj(AppState.currentErrorSubject || 'physics');
    const storeKey = subj + '::' + chapKey;
    const group = Array.from(document.querySelectorAll('#error-list-container .vault-chap-group'))
        .find(g => g.getAttribute('data-chapter-key') === chapKey);
    if (!group) return;
    const collapsed = _collapsedChapters.has(storeKey);
    if (collapsed) {
        _collapsedChapters.delete(storeKey);
        group.classList.remove('is-collapsed');
    } else {
        _collapsedChapters.add(storeKey);
        group.classList.add('is-collapsed');
    }
    const toggleBtn = group.querySelector('.vault-chap-toggle');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
}

// Bleed bar removed: chapter filtering only occurs silently if #filter-chapter carrier is explicitly set.

export function practiceVaultChapter(chapKey) {
    const norm = String(chapKey || '').trim().toLowerCase();
    if (!norm) return;
    _activeChapterScope = norm;
    let firstId = null;
    if (typeof document !== 'undefined') {
        const blocks = Array.from(document.querySelectorAll('#error-list-container .error-block:not(.hidden)'))
            .filter(el => (el.getAttribute('data-chapter-key') || '') === norm);
        const dueEl = blocks.find(el => el.getAttribute('data-sr-status') === 'ready') || blocks[0];
        if (dueEl) firstId = dueEl.getAttribute('data-qid');
    }
    if (!firstId && typeof AppState !== 'undefined' && Array.isArray(AppState.questionBank)) {
        const subj = _normSubj(AppState.currentErrorSubject || 'physics');
        const match = AppState.questionBank.find(q =>
            q && q.id != null && q.errorReason &&
            ['error', 'wrong', 'solved'].includes(q.status) &&
            _normSubj(q.subject) === subj &&
            _vaultChapKey(q.chapter) === norm
        );
        if (match) firstId = String(match.id);
    }
    if (firstId) {
        openPracticeDrawer(firstId, { chapterScope: norm });
    } else {
        _activeChapterScope = null;
    }
}

// ── Keyboard-First Navigation (/ j k Enter g Esc) ──────────────────────────
function _emKeyHandler(e) {
    try {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.target;
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        const errorsView = document.getElementById('view-errors');
        const viewActive = !!(errorsView && errorsView.classList.contains('active'));
        const overlayOpen = !!(document.getElementById('sr-practice-overlay') || document.querySelector('.modal-overlay.active'));
        if (!viewActive || overlayOpen) return;

        if (typing) {
            if (e.key === 'Escape' && t.id === 'matrix-search-input') {
                if (t.value) { window.clearMatrixSearch(); }
                else t.blur();
            } else if (e.key === 'Enter' && t.id === 'matrix-search-input') {
                t.blur();
                const first = _getFocusableVaultBlocks()[0];
                if (first) _applyKbFocus(first, { scroll: true, domFocus: true });
            }
            return;
        }

        if (e.key === '/') {
            const search = document.getElementById('matrix-search-input');
            if (search) { e.preventDefault(); search.focus(); search.select(); }
        } else if (e.key === 'g') {
            if (!_dailyQueueActive) {
                e.preventDefault();
                toggleVaultGrouping();
            }
        } else if (e.key === 'j' || e.key === 'ArrowDown') {
            e.preventDefault();
            _moveVaultFocus(1);
        } else if (e.key === 'k' || e.key === 'ArrowUp') {
            e.preventDefault();
            _moveVaultFocus(-1);
        } else if (e.key === 'Enter') {
            const activeCard = t && t.closest ? t.closest('#error-list-container .error-block:not(.hidden)') : null;
            const otherControlFocused = t && (t.tagName === 'BUTTON' || t.tagName === 'A') && !activeCard;
            if (otherControlFocused) return;
            const qid = (activeCard && activeCard.getAttribute('data-qid')) || _kbFocusedQId;
            if (qid) {
                const targetCard = _getFocusableVaultBlocks().find(el => el.getAttribute('data-qid') === String(qid));
                if (targetCard) {
                    e.preventDefault();
                    _activeChapterScope = null;
                    openPracticeDrawer(qid);
                }
            }
        } else if (e.key === 'Escape') {
            if (_kbFocusedQId) {
                _clearKbFocus();
            } else {
                const chapCarrier = document.getElementById('filter-chapter');
                if (chapCarrier && chapCarrier.value) { chapCarrier.value = ''; filterErrors(); }
            }
        }
    } catch (_) { /* never let a hotkey crash the page */ }
}
try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'
        && typeof window !== 'undefined' && !window.__emKeysWired) {
        window.__emKeysWired = true;
        document.addEventListener('keydown', _emKeyHandler);
    }
} catch (_) {}

// ── Practice Log Drawer State ──────────────────────────────────────────────

// The EXACT field set the Elo bridge + memory kernel write at the moment of
// truth (app.js calculateEloMigration → updateMemoryOnReview). Captured before
// the bridge fires so an abandoned drawer can be rolled back precisely.
// Kept here, next to the drawer that owns the rollback, so the two cannot drift.
const _BRIDGE_WRITTEN_FIELDS = [
    'stability', 'difficultyD', 'reps', 'lapses',      // memory kernel
    'lastReviewedAt', 'lastSolvedAt',                  // review clocks
    'easeFactor', 'solveCount',
    'qElo', 'qEloSource', 'qEloStampedAt', 'qEloStampedBy', 'isAnomaly',
    '_lifelineAssisted',                              // lifeline flag (conditional write)
    '_solvedCredit',                                  // overheat credit tracking
    'status', 'firstAttemptResult', 'errorReason',    // question verdict status fields
    'lastWrongPick',                                  // repeated-trap pick memory
    'srUpdatedAt',                                      // merge clock
];

let _drawerState = {
    qId: null,
    // ── Pre-solve kernel state, captured when the DRAWER OPENS. ──
    // The Elo bridge advances q.reps (memory.js updateMemoryOnReview) and
    // nudges easeFactor the instant the user commits an answer in _applyResult
    // — long before submitPracticeLog runs. Reading them at submit time would
    // return post-solve values on every review, making the cortex-scheduler
    // gate treat every item as kernel-owned on its first vault attempt and
    // stacking two SM-2 steps into one.
    preSolveReps: 0,
    preSolveMemory: null,
    // Pre-solve SM-2 ease factor. The Elo bridge nudges easeFactor before
    // submitPracticeLog runs; this holds the pre-nudge value so computeSR can
    // evaluate one SM-2 step instead of two stacked ones.
    preSolveEF: 2.5,
    result: null,           // 'correct' | 'incorrect'
    autonomy: 'independent', // 'independent' | 'hint_used' | 'solution_read' — honest default [AUDIT P1-7]
    frictionTypes: [],      // ['PERFECT', 'CALC', ...]
    timeSpentMins: 0,
    targetTimeMins: 5,
    stopwatchSeconds: 0,
    activeSeconds: 0,
    frozenActiveSeconds: null,
    stopwatchInterval: null,
    eloResult: null,        // 🧠 Elo migration result captured at the decision instant
    frozenTimeMins: 0,      // ⏱ Stopwatch time frozen at the moment of truth
    resultLocked: false,    // 🔒 True once the user committed correct/incorrect
    // Rollback snapshot of the fields the Elo bridge (+kernel) writes at the
    // moment of truth, captured when that bridge fires. See _applyResult.
    preBridgeSnapshot: null,
    // Cortex PRE-commit telemetry captured at drawer open — see
    // openPracticeDrawer. The moment-of-truth kernel write makes any
    // post-hoc capture an "after" reading.
    cortexSnapshot: null,
};

function _resetDrawerState() {
    clearInterval(_drawerState.stopwatchInterval);
    _drawerState = {
        qId: null,
        preSolveReps: 0,
        preSolveMemory: null,
        preSolveEF: 2.5,
        result: null,           // 'correct' | 'incorrect'
        resultSource: null,     // 'auto' (graded against loaded answer) | 'self' (user-reported)
        selectedOptions: [],    // MCQ letters the user picked, e.g. ['A'] or ['A','C']
        numericAnswer: '',      // Numeric answer string if q.type === 'numeric'
        imageHidden: false,
        // [AUDIT P1-7] Honest default: a fresh solve IS independent work.
        // Preselecting removes one mandatory tap per card; hint/solution stay
        // opt-in corrections to that default.
        autonomy: 'independent',
        frictionTypes: [],      // ['PERFECT', 'CALC', ...]
        timeSpentMins: 0,
        targetTimeMins: 5,
        stopwatchSeconds: 0,
        activeSeconds: 0,
        frozenActiveSeconds: null,
        stopwatchInterval: null,
        eloResult: null,        // 🧠 Elo migration result captured at the decision instant
        frozenTimeMins: 0,      // ⏱ Stopwatch time frozen at the moment of truth
        resultLocked: false,    // 🔒 True once the user committed correct/incorrect
        tagDraft: null,         // 🏷 Cortex v3 draft of q.tags while the drawer is open
        // Rollback snapshot — only meaningful while a result is committed and
        // unconsumed by submitPracticeLog. Cleared here so a fresh drawer open
        // can never roll a previous card's mutation back.
        preBridgeSnapshot: null,
        cortexSnapshot: null,
        preSolveStatus: null,
        preSolveDue: false,
    };
}

function _startStopwatch() {
    // 🔒 Once the result is committed the stopwatch is frozen at the decision
    // instant — never let it restart, otherwise the time noted + Elo temporal-
    // divergence calc would inflate up to the "Log Attempt" click.
    if (_drawerState.resultLocked) return;
    if (_drawerState.stopwatchInterval) return;
    _drawerState.stopwatchInterval = setInterval(() => {
        _drawerState.stopwatchSeconds++;
        if (typeof document === 'undefined' || !document.hidden) {
            _drawerState.activeSeconds = (_drawerState.activeSeconds || 0) + 1;
        }
        const el = document.getElementById('sr-stopwatch-display');
        if (el) {
            const m = Math.floor(_drawerState.stopwatchSeconds / 60).toString().padStart(2, '0');
            const s = (_drawerState.stopwatchSeconds % 60).toString().padStart(2, '0');
            el.textContent = `${m}:${s}`;
        }
        _srUpdatePace();
    }, 1000);
}

function _pauseStopwatch() {
    if (_drawerState.stopwatchInterval) { clearInterval(_drawerState.stopwatchInterval); _drawerState.stopwatchInterval = null; }
}

// ── Pure-Display Flow Blueprint Helpers for Error Matrix ────────────────────

function _decorateVaultQuestionText(raw) {
    if (!raw || typeof raw !== 'string') return '';
    if (typeof window !== 'undefined' && typeof window._pqDecorateText === 'function') {
        return window._pqDecorateText(raw);
    }
    return _esc(raw);
}

function _getActiveVaultQueue(currentQId) {
    let queue = [];
    if (typeof document !== 'undefined') {
        let visibleEls = Array.from(document.querySelectorAll('#error-list-container .error-block:not(.hidden), #daily-queue-list .error-block:not(.hidden)'));
        if (_activeChapterScope) {
            const scoped = visibleEls.filter(el => (el.getAttribute('data-chapter-key') || '') === _activeChapterScope);
            if (scoped.length) visibleEls = scoped;
        }
        queue = visibleEls.map(el => {
            const idAttr = el.id || '';
            if (idAttr.startsWith('err-block-')) {
                try { return decodeURIComponent(idAttr.slice('err-block-'.length)); } catch (_) { return idAttr.slice('err-block-'.length); }
            }
            return el.getAttribute('data-qid') || '';
        }).filter(Boolean);
    }

    if (!queue.length && typeof AppState !== 'undefined' && Array.isArray(AppState.questionBank)) {
        const curSubject = AppState.currentErrorSubject || AppState.currentSubject || null;
        const matching = AppState.questionBank.filter(q => {
            if (!q || q.id == null) return false;
            if (curSubject && _normSubj(q.subject) !== _normSubj(curSubject)) return false;
            if (_activeChapterScope && _vaultChapKey(q.chapter) !== _activeChapterScope) return false;
            return q.errorReason && ['error', 'wrong', 'solved'].includes(q.status);
        });
        queue = matching.map(q => String(q.id));
    }

    const currentStr = String(currentQId == null ? '' : currentQId);
    let curIdx = queue.findIndex(id => String(id) === currentStr);
    if (curIdx === -1 && currentStr) {
        queue.unshift(currentStr);
        curIdx = 0;
    }
    return {
        queue,
        index: Math.max(0, curIdx),
        total: Math.max(1, queue.length),
        prevId: curIdx > 0 ? queue[curIdx - 1] : null,
        nextId: curIdx >= 0 && curIdx < queue.length - 1 ? queue[curIdx + 1] : null,
    };
}

let _srIdleTimer = null;
function _srArmChromeFade(overlay) {
    if (!overlay) return;
    const schedule = (waitMs) => {
        if (_srIdleTimer) { clearTimeout(_srIdleTimer); _srIdleTimer = null; }
        if (!overlay.isConnected || _drawerState.resultLocked) return;
        _srIdleTimer = setTimeout(() => {
            _srIdleTimer = null;
            if (!overlay.isConnected || _drawerState.resultLocked) return;
            if (document.body && document.body.classList.contains('sp-deck-open')) {
                schedule(5000);
                return;
            }
            overlay.classList.add('pq-chrome-faded', 'pq-chrome-hidden');
        }, waitMs);
    };
    const resetIdle = () => {
        overlay.classList.remove('pq-chrome-faded', 'pq-chrome-hidden');
        schedule(10000);
    };
    if (!overlay.dataset.srChromeBound) {
        overlay.dataset.srChromeBound = '1';
        overlay.addEventListener('pointerdown', resetIdle, { passive: true });
        overlay.addEventListener('pointermove', resetIdle, { passive: true });
        overlay.addEventListener('keydown', resetIdle, { passive: true });
        overlay.addEventListener('input', resetIdle, { passive: true });
        overlay.addEventListener('scroll', resetIdle, { passive: true, capture: true });
    }
    resetIdle();
}

let _srHoldTimer = null;
let _srHoldRingTimer = null;
let _srHoldStartX = 0;
let _srHoldStartY = 0;
let _srJustHeld = false;
let _srHoldWindowCleanup = null;

function _srClearSelection() {
    try {
        const s = window.getSelection && window.getSelection();
        if (s && !s.isCollapsed) s.removeAllRanges();
    } catch (_) {}
}

function _srIsSelectionEditableTarget(target) {
    return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]'));
}

function _srBindHold(overlay) {
    if (!overlay) return;
    if (_srHoldWindowCleanup) {
        try { _srHoldWindowCleanup(); } catch (_) {}
        _srHoldWindowCleanup = null;
    }

    // Capture-phase click suppressor: swallows any click generated upon releasing an 800ms hold
    overlay.addEventListener('click', (e) => {
        if (_srJustHeld) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            _srJustHeld = false;
            return;
        }
    }, true);

    const ringWrap = document.getElementById('sr-hold-ring-wrap');
    const cancelHold = () => {
        if (_srHoldTimer) { clearTimeout(_srHoldTimer); _srHoldTimer = null; }
        if (_srHoldRingTimer) { clearTimeout(_srHoldRingTimer); _srHoldRingTimer = null; }
        overlay.classList.remove('pq-holding');
        if (ringWrap) ringWrap.classList.remove('active');
    };

    const shouldBlockHoldSelect = (target) => {
        if (_srIsSelectionEditableTarget(target)) return false;
        return !!(_srHoldTimer || _srJustHeld || !_drawerState.resultLocked);
    };

    overlay.addEventListener('selectstart', (e) => {
        if (shouldBlockHoldSelect(e.target)) {
            e.preventDefault();
            _srClearSelection();
        }
    });

    overlay.addEventListener('contextmenu', (e) => {
        if (shouldBlockHoldSelect(e.target)) {
            e.preventDefault();
        }
    });

    overlay.addEventListener('dragstart', (e) => {
        if (!_drawerState.resultLocked) {
            e.preventDefault();
        }
    });

    overlay.addEventListener('pointerdown', (e) => {
        if (!e.isTrusted) return;
        if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
        if (e.pointerType === 'pen') return;
        if (document.body && document.body.classList.contains('sp-deck-open')) return;
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (_drawerState.resultLocked) return;

        const interactive = e.target.closest('button, input, textarea, select, a, .sr-mcq-option, .pq-sub-label, .sr-conf-btn, .sr-friction-pill, .sr-toggle-btn, .pq-corner, .sr-top-meta, .sr-meta-toggle-btn, .sr-meta-drawer, .sr-self-btn, .pq-peep-btn, .sr-top-time-btn, .sr-hint-toggle, .sr-tagedit-x, .sr-tagedit-sugg');
        const cb = document.getElementById('sr-confirm-btn') || document.getElementById('sr-reveal-answer-btn');
        const isConfirmBtn = cb && (cb === e.target || cb.contains(e.target));
        if (interactive && !isConfirmBtn) return;

        cancelHold();
        _srClearSelection();
        overlay.classList.add('pq-holding');
        _srHoldStartX = e.clientX;
        _srHoldStartY = e.clientY;

        if (ringWrap) {
            ringWrap.style.left = e.clientX + 'px';
            ringWrap.style.top = e.clientY + 'px';
        }

        _srHoldRingTimer = setTimeout(() => {
            if (ringWrap) ringWrap.classList.add('active');
            try { if (typeof window._pqPlayHoldTick === 'function') window._pqPlayHoldTick(overlay.getAttribute('data-ck-surge') === 'crit'); } catch (_) {}
        }, 120);

        _srHoldTimer = setTimeout(() => {
            if (document.body && document.body.classList.contains('sp-deck-open')) {
                cancelHold();
                return;
            }
            cancelHold();
            _srClearSelection();
            _srJustHeld = true;
            setTimeout(() => { _srJustHeld = false; }, 450);
            try { if (navigator.vibrate) navigator.vibrate(40); } catch (_) {}
            const q = _currentDrawerQuestion();
            if (!q) return;
            if (q.type === 'mcq') {
                if (_drawerState.selectedOptions.length > 0) srConfirmAnswer();
            } else if (q.type === 'numeric') {
                if (_drawerState.numericAnswer) srConfirmAnswer();
            } else {
                srRevealAnswer();
            }
        }, 800);
    }, { passive: true });

    overlay.addEventListener('pointermove', (e) => {
        if (!_srHoldTimer) return;
        if (Math.hypot(e.clientX - _srHoldStartX, e.clientY - _srHoldStartY) > 22) {
            cancelHold();
        }
    }, { passive: true });

    overlay.addEventListener('pointerup', cancelHold, { passive: true });
    overlay.addEventListener('pointercancel', cancelHold, { passive: true });

    window.addEventListener('blur', cancelHold);
    window.addEventListener('pointerup', cancelHold, { passive: true });
    window.addEventListener('pointercancel', cancelHold, { passive: true });
    _srHoldWindowCleanup = () => {
        window.removeEventListener('blur', cancelHold);
        window.removeEventListener('pointerup', cancelHold);
        window.removeEventListener('pointercancel', cancelHold);
    };
}

function _srBindKeys(overlay) {
    if (!overlay) return;
    overlay.addEventListener('keydown', (e) => {
        const tag = (e.target && e.target.tagName) || '';
        const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable);
        if (isEditing) return;

        if (e.key === 'ArrowLeft' || e.key === '[') {
            e.preventDefault();
            srPracticePrev();
            return;
        }
        if (e.key === 'ArrowRight' || e.key === ']') {
            e.preventDefault();
            srPracticeNext();
            return;
        }
        if (e.key === ' ' && !_drawerState.resultLocked) {
            const q = _currentDrawerQuestion();
            if (q && q.type === 'mcq' && _drawerState.selectedOptions.length > 0) {
                e.preventDefault();
                srConfirmAnswer();
            } else if (q && q.type === 'numeric' && _drawerState.numericAnswer) {
                e.preventDefault();
                srConfirmAnswer();
            } else if (q && q.type !== 'mcq' && q.type !== 'numeric') {
                e.preventDefault();
                srRevealAnswer();
            }
        } else if ((e.key === 'Enter' || e.key === ' ') && _drawerState.resultLocked) {
            // Do not hijack Spacebar when focus sits on an interactive button/pill
            // inside the result/tagging UI — let the user toggle buttons natively.
            if (e.key === ' ' && e.target && e.target.closest && e.target.closest('button, a, .sr-toggle-btn, .sr-friction-pill, .sr-tagedit-chip-del')) {
                return;
            }
            const canSubmit = _drawerState.result && _drawerState.autonomy;
            if (canSubmit) {
                e.preventDefault();
                // 1-key clean auto-commit: flawless correct solve with no friction
                // tags defaults to ['PERFECT'] automatically so 1 keypress logs & advances.
                if (_drawerState.result === 'correct' && _drawerState.frictionTypes.length === 0) {
                    _drawerState.frictionTypes = ['PERFECT'];
                }
                submitPracticeLogAndNext();
            }
        }
    });
}

function _srUpdatePace() {
    try {
        const paceEl = document.getElementById('sr-pace');
        const overlay = document.getElementById('sr-practice-overlay');
        if (!paceEl || !overlay) return;
        paceEl.style.opacity = '';
        paceEl.style.background = '';
        if (_drawerState.resultLocked) {
            paceEl.style.setProperty('--pq-pace-o', '0');
            return;
        }
        const targetSecs = (_drawerState.targetTimeMins || 5) * 60;
        const secs = _drawerState.stopwatchSeconds || 0;
        const ratio = secs / Math.max(60, targetSecs);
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

export function srPracticePrev() {
    const qInfo = _getActiveVaultQueue(_drawerState.qId);
    if (qInfo.prevId) {
        _srNoteSkipIfUnlogged();
        openPracticeDrawer(qInfo.prevId, { keepScope: true });
    }
}

export function srPracticeNext() {
    const qInfo = _getActiveVaultQueue(_drawerState.qId);
    _srNoteSkipIfUnlogged();
    if (qInfo.nextId) {
        openPracticeDrawer(qInfo.nextId, { keepScope: true });
    } else {
        closePracticeDrawer();
    }
}

// recordSkip() is a no-op if the card was already logged, so this is safe to call unconditionally.
function _srNoteSkipIfUnlogged() {
    if (AppState.bountyMode) return;
    try { const q = _currentDrawerQuestion(); if (q) SessionRecap.recordSkip(q); } catch (_) {}
}

export function submitPracticeLogAndNext() {
    const qInfo = _getActiveVaultQueue(_drawerState.qId);
    const nextId = qInfo.nextId;
    submitPracticeLog({ keepOpenForNext: !!nextId });
    if (nextId) {
        openPracticeDrawer(nextId, { keepScope: true });
    }
}

export function srOnNumericInput(val) {
    if (_drawerState.resultLocked) return;
    _drawerState.numericAnswer = String(val || '').trim();
    const cb = document.getElementById('sr-confirm-btn');
    if (cb) cb.disabled = _drawerState.numericAnswer.length === 0;
}

export function srOpenSolution() {
    const q = _currentDrawerQuestion();
    if (!q) return;
    const solZone = document.getElementById('sr-solution-display-zone');
    if (!solZone) return;
    const isHidden = solZone.style.display === 'none';
    solZone.style.display = isHidden ? 'block' : 'none';
    const btn = document.getElementById('sr-peep-sol-btn');
    if (btn) btn.classList.toggle('active', isHidden);
    if (isHidden && _drawerState.autonomy !== 'solution_read') {
        srSetAutonomy('solution_read');
    }
    if (isHidden && window.katex) {
        _renderKatexIn(solZone);
    }
}

// ── Open Practice Drawer ───────────────────────────────────────────────────
// Full-screen Roast & Parchment stage takeover (.pq-stage). Shows the full question
// text with distance-readable typography, side-by-side QA column when diagram/image
// exists, hold-to-reveal ring, ambient pace line, continuous queue navigation,
// and compact SR reflection card.

const _SR_EYE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="3"/></svg>';
const _SR_EYE_OFF_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 18c-6.5 0-10-6-10-6a20.6 20.6 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.5 10.5 0 0 1 12 4c6.5 0 10 6 10 6a20.6 20.6 0 0 1-4.12 5.06"/><path d="m2 2 20 20"/></svg>';

export function openPracticeDrawer(qId, opts) {
    if (typeof window !== 'undefined' && window.SelectionBar && window.SelectionBar.isActive()) return;
    // Handler args arrive percent-encoded (_jsId); older callers may pass the
    // raw id — _findQByHandlerId tries both.
    const q = _findQByHandlerId(qId);
    if (!q) return;
    qId = String(q.id);

    const _keepScope = !!(opts && opts.keepScope);
    const _explicitScope = opts && opts.chapterScope ? String(opts.chapterScope) : null;

    // Fresh open vs. in-session navigation (prev / next / Log & Next).
    const _wasOpen = !!document.getElementById('sr-practice-overlay');
    const _useRoast = _wasOpen
        ? document.body.classList.contains('immersive-active')
        : (typeof window !== 'undefined' && typeof window._getSavedPracticeThemeIsRoast === 'function'
            ? window._getSavedPracticeThemeIsRoast()
            : (() => {
                try { return localStorage.getItem('jeemax_practice_theme') !== 'parchment'; }
                catch (_) { return true; }
            })());

    // Close any existing drawer (preserve chapter scope across in-session navigation)
    const _savedScope = _explicitScope || (_keepScope ? _activeChapterScope : null);
    closePracticeDrawer({ recap: false });
    _activeChapterScope = _savedScope;

    // New Vault session → fresh Mario ledger.
    if (!_wasOpen && !AppState.bountyMode) { try { SessionRecap.reset(); } catch (_) {} }

    _drawerState.qId = qId;
    _drawerState.targetTimeMins = q.targetTimeMins || 5;

    // ── Freeze the PRE-SOLVE kernel state NOW, before any answer is given ──
    try {
        const _pre = hydrateMemory(q);
        _drawerState.preSolveReps = Number(_pre.reps) || 0;
        _drawerState.preSolveMemory = {
            stability: q.stability,
            difficultyD: q.difficultyD,
            reps: q.reps,
            lapses: q.lapses,
            lastReviewedAt: q.lastReviewedAt,
        };
        const _rawEF = Number(q.easeFactor);
        _drawerState.preSolveEF = Number.isFinite(_rawEF) ? _rawEF : 2.5;
        try {
            _drawerState.cortexSnapshot = preReviewSnapshot(q);
        } catch (_) {
            _drawerState.cortexSnapshot = null;
        }
    } catch (_) {
        _drawerState.preSolveReps = 0;
        _drawerState.preSolveMemory = null;
        const _rawEF = Number(q.easeFactor);
        _drawerState.preSolveEF = Number.isFinite(_rawEF) ? _rawEF : 2.5;
        _drawerState.cortexSnapshot = null;
    }

    const dueInfo = getDueStatus(q);
    _drawerState.preSolveStatus = q.status;
    _drawerState.preSolveDue = Boolean(dueInfo && dueInfo.status === 'ready');
    const hasText = !!(q.extractedText && q.extractedText.trim().length > 0);
    const hasImage = !!((q.imageDataUrl && q.imageDataUrl.length > 100) || q.driveImageId
        || (q.diagramImageUrl && q.diagramImageUrl.length > 100));
    const splitView = hasImage && hasText;
    const isFreeResponse = (!q || (q.type !== 'mcq' && q.type !== 'numeric'));

    const queueInfo = _getActiveVaultQueue(qId);

    const overlay = document.createElement('div');
    overlay.className = `sr-practice-overlay pq-stage${splitView ? ' pq-has-media' : ''}${isFreeResponse ? ' pq-is-free-response' : ''}`;
    overlay.id = 'sr-practice-overlay';
    if (q && q.id != null) overlay.dataset.srQId = String(q.id);
    overlay.setAttribute('data-pq-state', 'solving');
    overlay.setAttribute('data-pq-phase', 'pre-reveal');
    overlay.setAttribute('data-pq-type', (q && q.type) ? String(q.type) : 'text');
    const _srDensity = (typeof window !== 'undefined' && typeof window._pqComputeDensity === 'function')
        ? window._pqComputeDensity(q && q.extractedText ? q.extractedText : '')
        : ((q && q.extractedText && q.extractedText.trim().length >= 340) ? 'long' : 'normal');
    overlay.setAttribute('data-pq-density', _srDensity);

    // Own the user's attention while a review is on stage (P0-1 gate).
    SessionFocus.acquire('vault-drawer');
    try {
        document.body.classList.add('pq-active');
        // Restore last chosen Roast/Parchment theme (defaults to Roast dark mode, never light mode).
        document.body.classList.toggle('immersive-active', _useRoast);
    } catch (_) {}
    try { if (_wasOpen && window.ChromaWash && window.ChromaWash.notifyQuestionStep) window.ChromaWash.notifyQuestionStep('vault-' + qId); } catch (_) {}
    const isRoast = typeof document !== 'undefined' && document.body.classList.contains('immersive-active');

    const usePreBar = isFreeResponse && _hasLoadedAnswer(q);
    const mediaHtml = _renderQuestionMedia(q);
    const textHtml = q.extractedText
        ? `<div class="latex sr-question-text" id="sr-question-text">${_decorateVaultQuestionText(q.extractedText)}</div>`
        : (hasImage ? '' : `<div class="sr-question-text sr-muted">No question text on file — refer to the image above.</div>`);
    const hintHtml = (!usePreBar && q.hint) ? `<div class="sr-hint-block">
        <button class="sr-hint-toggle" id="sr-hint-toggle" type="button" onclick="srToggleHint()">Hint</button>
        <div class="sr-hint-body" id="sr-hint-body" style="display:none;">${_esc(q.hint)}</div>
    </div>` : '';
    const preBarHtml = usePreBar ? `<div class="sr-hint-block sr-pre-block">
        <div class="sr-pre-bar">
            ${q.hint ? `<button class="sr-hint-toggle" id="sr-hint-toggle" type="button" onclick="srToggleHint()">Hint</button>` : '<span class="sr-pre-spacer" aria-hidden="true"></span>'}
            ${_renderConfidenceSeg()}
        </div>
        ${q.hint ? `<div class="sr-hint-body" id="sr-hint-body" style="display:none;">${_esc(q.hint)}</div>` : ''}
    </div>` : '';

    overlay.innerHTML = `
        <div class="pq-pace sr-pace" id="sr-pace" aria-hidden="true"></div>
        <div class="pq-hold-ring-wrap" id="sr-hold-ring-wrap" aria-hidden="true">
            <svg class="pq-hold-ring" viewBox="0 0 52 52">
                <circle class="pq-hold-ring-bg" cx="26" cy="26" r="22"></circle>
                <circle class="pq-hold-ring-fg" cx="26" cy="26" r="22"></circle>
            </svg>
        </div>

        <!-- Hidden compatibility bridge for timer, title & test runner metrics -->
        <div class="pq-sr-bridge" aria-hidden="true">
            <div class="sr-stopwatch" id="sr-stopwatch-btn" onclick="srToggleStopwatch()" role="button" tabindex="0" title="Click to pause/resume">
                <span id="sr-stopwatch-display">00:00</span>
                <span class="sr-pulse-dot running" id="sr-pulse-dot"></span>
            </div>
            <span class="sr-drawer-title" id="sr-stage-ch-title">${_esc(shortChapterName(q.chapter || 'Unknown'))}</span>
            <span class="sr-drawer-sub" id="sr-stage-sub-title">${_esc(q.subject || '')}${dueInfo.label ? ' · ' + _esc(dueInfo.label) : ''}</span>
        </div>

        <!-- Ghost corners + centered top telemetry -->
        <nav class="pq-corner pq-corner-l pq-corner-tl" aria-label="Question Navigation">
            <button class="pq-ghost pq-corner-btn pq-prev sr-nav-prev" id="sr-nav-prev-btn" type="button" aria-label="Previous card ([)" title="Previous card ([)" onclick="srPracticePrev()" ${!queueInfo.prevId ? 'disabled' : ''}>‹</button>
        </nav>

        <div class="sr-top-meta" id="sr-top-meta" aria-live="polite">
            <span class="pq-queue-pos" id="sr-queue-pos">${_esc(shortChapterName(q.chapter || 'Unknown'))} · ${queueInfo.index + 1}/${queueInfo.total}</span>
            <span class="sr-top-sep" id="sr-top-sep" hidden>·</span>
            <button type="button" class="sr-top-time-btn" id="sr-top-time-btn" hidden onclick="srToggleMetaDrawer('time')" title="Edit solve time"><span id="sr-top-time-val">00:00</span><span class="sr-top-target">/${_drawerState.targetTimeMins}m</span></button>
            <span class="sr-top-sep" id="sr-top-rem-sep" hidden>·</span>
            <span class="sr-top-remaining" id="sr-top-remaining" hidden></span>
        </div>

        <nav class="pq-corner pq-corner-r pq-corner-tr" aria-label="Practice Controls">
            <button class="pq-ghost pq-corner-btn pq-next sr-nav-next" id="sr-nav-next-btn" type="button" aria-label="Next card (])" title="Next card (])" onclick="srPracticeNext()" ${!queueInfo.nextId ? 'disabled' : ''}>›</button>
            ${hasImage ? `<button class="pq-ghost pq-corner-btn sr-hide-img-btn" id="sr-hide-img-btn" type="button" aria-label="Toggle diagram" title="Toggle diagram" aria-pressed="false" onclick="srToggleImage()">${_SR_EYE_SVG}</button>` : ''}
            <button class="pq-ghost pq-corner-btn pq-corner-moon" id="sr-moon-btn" type="button" aria-label="Toggle Roast / Parchment theme" title="Toggle warm dark/light theme" style="${isRoast ? 'color:#d4a017;' : ''}" onclick="toggleImmersiveTheme()">${isRoast ? '◑' : '☾'}</button>
            <button class="pq-ghost pq-corner-btn pq-corner-close sr-drawer-close" type="button" onclick="closePracticeDrawer()" aria-label="Close practice drawer" title="Esc to close">✕</button>
        </nav>

        <!-- Center focus stage -->
        <div class="pq-shell">
            <div class="sr-practice-drawer sr-practice-modal pq-body pq-focus-container" id="sr-drawer-${_esc(qId)}" role="dialog" aria-modal="true">
                <!-- Flow Lifeline ribbon -->
                <div class="sr-lifeline-ribbon" id="sr-lifeline-ribbon" style="display:none">
                    <span>Lifeline active for 1× solve. Aim 80%+ first.</span>
                    <button class="sr-lifeline-dismiss" type="button"
                            onclick="if(window.__lifeline){window.__lifeline.dismissForCurrentSolve();document.getElementById('sr-lifeline-ribbon').style.display='none';}">
                        Keep grinding
                    </button>
                </div>

                <div class="sr-drawer-body pq-solve-wrap">
                    ${splitView ? `
                        <div class="pq-qa-grid">
                            <div class="pq-qa-text">
                                ${textHtml}
                                ${hintHtml}
                                ${preBarHtml}
                            </div>
                            <div class="pq-qa-media">
                                ${mediaHtml}
                            </div>
                        </div>
                    ` : `
                        ${mediaHtml}
                        ${textHtml}
                        ${hintHtml}
                        ${preBarHtml}
                    `}

                    <!-- Answer stage: MCQ options (selectable), numeric, or confidence+reveal -->
                    <div class="sr-answer-stage" id="sr-answer-stage">
                        ${_renderAnswerStage(q, { skipFreeRespConf: usePreBar })}
                    </div>

                    <!-- Result banner (filled once answered) -->
                    <div class="sr-result-zone" id="sr-result-zone"></div>

                    <!-- Tagging stage (revealed AFTER the result is known) -->
                    <div class="sr-tag-stage" id="sr-tag-stage" style="display:none;">
                        ${_renderTagStage()}
                    </div>
                </div>
            </div>

            <footer class="sr-drawer-footer pq-result-strip bottom-dock">
                <div class="sr-footer-meta">
                    <div class="sr-streak-pill" title="Current solve streak">
                        <div class="streak-visualizer${(Number(AppState.practiceCorrectStreak) || 0) <= 0 ? ' is-idle' : ''}" id="sr-streak-visualizer"><canvas id="sr-streak-canvas" width="22" height="22"></canvas></div>
                        <span class="streak-number sr-streak-number" id="sr-streak-number">${AppState.practiceCorrectStreak || 0}</span>
                    </div>
                    <div id="sr-elo-header-slot" class="elo-header-slot"></div>
                    <div class="sr-footer-summary" id="sr-footer-summary"></div>
                    <span class="ck-hud-pill" id="sr-ck-hud" aria-label="Combo and Crit status"></span>
                </div>
                <div class="sr-footer-actions">
                    <button class="fc-forge-inline-btn" type="button" onclick="window.Flashcards && window.Flashcards.forgeFromQuestion('${_jsId(q.id)}')" title="Turn this mistake into a Flashcard">◈ Card</button>
                    <button class="sr-submit-btn" id="sr-submit-btn" onclick="submitPracticeLog()" disabled>Log &amp; Close</button>
                    <button class="sr-submit-next-btn" id="sr-submit-next-btn" onclick="submitPracticeLogAndNext()" disabled>Log &amp; Next →</button>
                </div>
            </footer>
        </div>

        <!-- Bottom-Center hold hint -->
        <div class="pq-hold-hint" id="sr-hold-hint" aria-hidden="true">${isFreeResponse ? 'HOLD 800MS // DECRYPT' : 'HOLD 800MS // LOCK-IN'}</div>
    `;

    document.body.appendChild(overlay);

    try {
        if (typeof window._syncImmersiveBtn === 'function') window._syncImmersiveBtn();
    } catch (_) {}

    _srArmChromeFade(overlay);
    _srBindHold(overlay);
    _srBindKeys(overlay);

    // ── Flow Lifeline: show the ribbon if CNS_LOAD is above threshold ──
    requestAnimationFrame(() => {
        try {
            if (window.__lifeline) {
                const ls = window.__lifeline.getStatus();
                const ribbon = document.getElementById('sr-lifeline-ribbon');
                if (ribbon && ls.active) {
                    ribbon.style.display = 'flex';
                }
            }
        } catch (_) {}
    });
    _startStopwatch();
    _postRenderDrawer(q);
}

export function closePracticeDrawer(opts) {
    _activeChapterScope = null;
    const _overlayWas = document.getElementById('sr-practice-overlay');
    // Tone must be read BEFORE immersive-active is removed (same rule as closePracticeModal).
    const _recapTone = document.body.classList.contains('immersive-active') ? 'night' : 'parchment';
    SessionFocus.release('vault-drawer');
    try {
        document.body.classList.remove('pq-active');
        document.body.classList.remove('immersive-active');
        if (typeof window._syncImmersiveBtn === 'function') window._syncImmersiveBtn();
    } catch (_) {}
    if (_srIdleTimer) { clearTimeout(_srIdleTimer); _srIdleTimer = null; }
    if (_srHoldTimer) { clearTimeout(_srHoldTimer); _srHoldTimer = null; }
    if (_srHoldRingTimer) { clearTimeout(_srHoldRingTimer); _srHoldRingTimer = null; }
    if (_srHoldWindowCleanup) { try { _srHoldWindowCleanup(); } catch (_) {} _srHoldWindowCleanup = null; }
    const _snap = _drawerState.preBridgeSnapshot;
    if (_snap) {
        try {
            const _q = _findQByHandlerId(_drawerState.qId);
            const _qSnap = _snap.qFields || _snap;
            if (_q && _qSnap) {
                for (const k of Object.keys(_qSnap)) {
                    if (_qSnap[k] === undefined) delete _q[k]; else _q[k] = _qSnap[k];
                }
            }
            if (_snap.elo && AppState && AppState.elo) {
                const { safeSubject, subjElo, globalElo, rdSubj, thetaKey, chapterThetaNode, calibrationLogLen } = _snap.elo;
                if (safeSubject) {
                    if (subjElo === undefined) delete AppState.elo[safeSubject];
                    else AppState.elo[safeSubject] = subjElo;
                    if (!AppState.elo.rd || typeof AppState.elo.rd !== 'object') AppState.elo.rd = {};
                    if (rdSubj === undefined) delete AppState.elo.rd[safeSubject];
                    else AppState.elo.rd[safeSubject] = rdSubj;
                }
                if (globalElo !== undefined) AppState.elo.global = globalElo;
                if (thetaKey) {
                    if (!AppState.chapterTheta || typeof AppState.chapterTheta !== 'object') AppState.chapterTheta = {};
                    if (chapterThetaNode) AppState.chapterTheta[thetaKey] = { ...chapterThetaNode };
                    else delete AppState.chapterTheta[thetaKey];
                }
                if (Array.isArray(AppState.calibrationLog) && Number.isFinite(Number(calibrationLogLen))) {
                    const len = Math.max(0, Number(calibrationLogLen) | 0);
                    if (AppState.calibrationLog.length > len) AppState.calibrationLog = AppState.calibrationLog.slice(0, len);
                }
            }
            if (_snap.cnsLogged && _snap.elo && _snap.elo.safeSubject) {
                try { CNSLoad.popLastSolve(_snap.elo.safeSubject); } catch (_) {}
            }
            if (typeof _snap.preStreak === 'number') AppState.practiceCorrectStreak = _snap.preStreak;
            if ('preComboBreak' in _snap) AppState._ckComboBreak = _snap.preComboBreak;
            if ('preJustWonBounty' in _snap) window._justWonBounty = _snap.preJustWonBounty;
            if (_snap.preBountyPayoff != null && AppState.bounty) AppState.bounty.payoffCount = _snap.preBountyPayoff;
            if (_snap.overheatDelta > 0 && _snap.overheatSubj) {
                try { changeCount(_snap.overheatSubj, -_snap.overheatDelta); } catch (_) {}
            }
            if (_snap.preOverheatActive && !document.body.classList.contains('overheat-active') && typeof window.activateOverheat === 'function') {
                try { window.activateOverheat(); } catch (_) {}
            }
            if (_snap.preCkSnap && window.CK_ENGINE && typeof window.CK_ENGINE.rollback === 'function') {
                try { window.CK_ENGINE.rollback(_snap.preCkSnap); } catch (_) {}
            }
            if (typeof window.updateStreakVisualizer === 'function') window.updateStreakVisualizer();
            saveAllAsync().catch(console.error);
        } catch (err) {
            console.error('[matrix] abort rollback failed:', err);
        }
    }
    _pauseStopwatch();
    _resetDrawerState();
    const overlay = document.getElementById('sr-practice-overlay');
    if (overlay) overlay.remove();

    if (_overlayWas && !(opts && opts.recap === false) && !AppState.bountyMode) {
        try { return SessionRecap.play({ tone: _recapTone }); } catch (_) {}
    }
}

// ── Practice drawer: helpers ───────────────────────────────────────────────

function _esc(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── Dashboard short chapter names (narrow bento thirds, e.g. iPad landscape)
// Cards are `@container card`; CSS swaps .ch-full ↔ .ch-short below ~440px
// card width. Chapter names are user-defined, so a curated map covers common
// JEE chapters (case-insensitive) and shortChapterName() falls back to a
// word-boundary cut for the rest. Full names always survive in title/aria.
const CHAPTER_SHORT = {
    'thermodynamics': 'Thermo',
    'chemical thermodynamics': 'Chem. Thermo',
    'kinetic theory of gases': 'KTG',
    'work energy and power': 'Work & Energy',
    'work, energy and power': 'Work & Energy',
    'electrostatics': 'Electrostat.',
    'current electricity': 'Current Elec.',
    'electromagnetic induction': 'EMI',
    'alternating current': 'AC',
    'wave optics': 'Wave Opt.',
    'modern physics': 'Modern Phys.',
    'semiconductors': 'Semicond.',
    'semiconductor': 'Semicond.',
    'units and dimensions': 'Units & Dim.',
    'rotational mechanics': 'Rotation',
    'thermal expansion': 'Thermal Exp.',
    'temperature and thermal expansion': 'Temp. & Exp.',
    'thermal properties of matter': 'Thermal Prop.',
    'mechanical properties of fluids': 'Fluids',
    'mechanical properties of solids': 'Elasticity',
    'magnetism and matter': 'Magnetism',
    'stoichiometry': 'Stoichio',
    'atomic structure': 'Atomic Struct.',
    'chemical bonding': 'Chem. Bonding',
    'coordination compounds': 'Coord. Comp.',
    'chemical equilibrium': 'Chem. Eqbm.',
    'ionic equilibrium': 'Ionic Eqbm.',
    'electrochemistry': 'Electrochem.',
    'chemical kinetics': 'Kinetics',
    'p-block elements': 'p-Block',
    's-block elements': 's-Block',
    'd and f block elements': 'd & f Block',
    'general organic chemistry': 'GOC',
    'aldehydes and ketones': 'Ald. & Ket.',
    'alcohols phenols and ethers': 'Alcohols…',
    'redox reactions': 'Redox',
    'continuity and differentiability': 'Cont. & Diff.',
    'limit continuity and differentiability': 'Cont. & Diff.',
    'application of derivatives': 'AOD',
    'applications of derivatives': 'AOD',
    'indefinite integration': 'Indef. Integ.',
    'definite integration': 'Def. Integ.',
    'differential equations': 'Diff. Eqns.',
    'complex numbers': 'Complex Nos.',
    'quadratic equations': 'Quad. Eqns.',
    'sequences and series': 'Seq. & Series',
    'three dimensional geometry': '3D Geometry',
    'inverse trigonometric functions': 'Inv. Trigo.',
    'trigonometric functions': 'Trigonometry',
    'sets and relations': 'Sets & Rel.',
    'mathematical reasoning': 'Math. Reason.',
    'linear programming': 'LPP',
    'vector algebra': 'Vectors',
    'permutations and combinations': 'P & C',
    'binomial theorem': 'Binomial'
};
// Chapter names are user-typed at upload time and go straight to the ledger —
// common misspellings get a display-level correction here. Raw names are never
// rewritten (they key chapter lookups, memory kernels and data-enc routes).
const CHAPTER_NAME_FIX = {
    'stoichimetry': 'Stoichiometry',
};
function displayChapterName(name) {
    const s = String(name == null ? '' : name);
    if (!s) return s;
    return CHAPTER_NAME_FIX[s.trim().toLowerCase()] || s;
}
function shortChapterName(name) {
    const s = displayChapterName(name);
    if (!s) return s;
    // Mock-test chapters keep their prefix and shorten the paper part:
    // `Mock: Thermodynamics` → `Mock: Thermo`.
    const t = s.trim();
    if (t.length > 6 && t.slice(0, 5).toLowerCase() === 'mock:') {
        const rest = t.slice(5).trim();
        const hit = CHAPTER_SHORT[rest.toLowerCase()];
        if (hit) return 'Mock: ' + hit;
        if (rest.length <= 12) return 'Mock: ' + rest;
        const cut = rest.slice(0, 14);
        const ws = cut.lastIndexOf(' ');
        return 'Mock: ' + (ws >= 4 ? cut.slice(0, ws) : cut).trimEnd() + '…';
    }
    const hit = CHAPTER_SHORT[t.toLowerCase()];
    if (hit) return hit;
    if (s.length <= 14) return s;
    const cut = s.slice(0, 12);
    const ws = cut.lastIndexOf(' ');
    return (ws >= 5 ? cut.slice(0, ws) : cut).trimEnd() + '…';
}

/**
 * Encode an id for embedding in a single-quoted inline-JS handler argument.
 * Entity-escaping alone is NOT safe here: the browser HTML-decodes attribute
 * values BEFORE compiling the handler, so a raw ' in an id would terminate
 * the JS string and inject code. Percent-encoding keeps every quote literal;
 * receiving functions decode defensively (raw match first, then decoded).
 */
function _jsId(id) { return encodeURIComponent(String(id == null ? '' : id)); }

/** Resolve a possibly-percent-encoded handler arg back to a bank question. */
function _findQByHandlerId(rawId) {
    const s = String(rawId == null ? '' : rawId);
    let q = AppState.questionBank.find(item => item.id != null && String(item.id) === s);
    if (!q) {
        try {
            const dec = decodeURIComponent(s);
            if (dec !== s) q = AppState.questionBank.find(item => item.id != null && String(item.id) === dec);
        } catch (_) { /* malformed % sequence — keep raw */ }
    }
    return q || null;
}

function _currentDrawerQuestion() {
    if (!_drawerState.qId) return null;
    // id-null guard: a bank row with a missing id must not throw here — the
    // drawer is opened straight from a card click and every caller assumes
    // this returns null on a miss.
    return AppState.questionBank.find(item => item.id != null && String(item.id) === String(_drawerState.qId)) || null;
}

// The letter a drawer option tile is badged with AND graded against. It is
// the OPTION INDEX (A, B, C …): app.js's own practice modal renders
// `_letters[_oi]` and resolveMcqCorrectLetters() resolves the stored answer
// to index letters. Deriving it from the option TEXT instead ("m is the
// mass…" → "M") meant the grader demanded "B" while the genuinely correct
// tile was badged "V" — a guaranteed miss with nothing marked green.
// Past 26 options fall back to the 1-based number, matching app.js.
function _optionLetter(idx) {
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0) return '';
    return i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
}

// The letter an option's Gem auto-crop figure is STORED under — that map is
// keyed by whatever prefix the option text itself carries ("A) …" → "A"), so
// the figure lookup stays text-derived while the tile letter is index-based.
function _optTextLetter(opt, idx) {
    const m = opt && String(opt).trim().match(/^([A-Za-z])[.)\s]/);
    return m ? m[1].toUpperCase() : _optionLetter(idx);
}

// Auto-cropped figure bound to a single MCQ option (Gem Diagram Map output,
// stored under the option letter). Local mirror of app.js's _gemOptionImageUrl
// — matrix.js cannot import app.js (circular module dependency), same
// convention as the duplicated _safeImgSrc above.
function _optionImgUrl(q, opt, idx) {
    if (!q || !q.optionImageUrls || typeof opt !== 'string') return null;
    const letter = _optTextLetter(opt, idx);
    return q.optionImageUrls[letter]
        || q.optionImageUrls[opt]
        || q.optionImageUrls[opt.toUpperCase()]
        || null;
}

// Resolve the correct option LETTERS for an MCQ question from its stored
// correctAnswer — WITHOUT scanning the whole string for A-D characters.
//
// Why: answers frequently arrive as FULL OPTION STRINGS ("B) \frac{I}{4}")
// and a naive `/A-D/g` regex flags every A-D character ANYWHERE in the
// string — LaTeX commands (\frac contains 'a' + 'c') and prose ("Towards"
// contains 'a' + 'd') get misread as extra correct options, so a single-
// answer MCQ lights up A, B AND C as correct at once. Only these are
// trusted, in priority order:
//   1. an explicit leading option-letter prefix ("B) …", "(C) …", "D. …")
//   2. a bare letter / letter list ("B", "B, C", "B C", "B and C", "AB")
//   3. an exact normalized match of the answer text against an option's
//      text (each option's own letter prefix stripped first)
// Resolved letters are validated against the question's option count so a
// stray letter (e.g. the "I" of \frac{I}{4} — option index 8) can never be
// reported as a correct option on a 4-option question.
export function resolveMcqCorrectLetters(q) {
    if (!q) return [];
    const raw = q.correctAnswer;
    if (raw == null) return [];
    const options = Array.isArray(q.options) ? q.options : [];

    const out = [];
    const push = (l) => {
        l = String(l).trim().toUpperCase();
        if (l && /^[A-Z]$/.test(l) && out.indexOf(l) === -1) out.push(l);
    };
    // Drop letters that don't map to a real option index — the "I" inside
    // "\frac{I}{4}" is NOT option "I" on a 4-option question. With NO options
    // there can be no correct option letters at all (free-text part labels
    // like "(a) …, (b) …" must never resolve to "A"). Every caller already
    // guarantees options exist for real MCQ questions.
    const valid = () => {
        if (options.length === 0) return [];
        return out.filter(l => {
            const idx = l.charCodeAt(0) - 65;
            return idx >= 0 && idx < options.length;
        });
    };

    // ── Array form: ["B", "C"] or ["B) …", "C) …"] ──
    if (Array.isArray(raw)) {
        for (const entry of raw) {
            const s = String(entry).trim();
            const lead = s.match(/^[\(]?([A-Za-z])[\)\.\s:]/);
            if (lead) push(lead[1]);
            else if (/^[A-Za-z]$/.test(s)) push(s);
        }
        const v = valid();
        if (v.length) return v.sort();
        // Multi-part free-text array ("(a) …, (b) …") — let text matching try.
        return _matchAnswerToOptions(options, raw.join(' '));
    }

    const s = String(raw).trim();
    if (!s) return [];

    // ── Bare letter list: "B", "B, C", "B C", "B and C" ──
    if (/^[A-Za-z](?:\s*(?:,|&|and|\s)\s*[A-Za-z])*$/i.test(s)) {
        for (const tok of s.split(/[^A-Za-z]+/)) if (tok) push(tok);
        const v = valid();
        if (v.length) return v.sort();
    }

    // ── Compact multi-letter without separators: "AB", "ACD" ──
    if (/^[A-Za-z]{2,4}$/.test(s)) {
        for (const ch of s) push(ch);
        const v = valid();
        if (v.length) return v.sort();
    }

    // ── Leading option-letter prefix: "B) \frac{I}{4}" → B ──
    const lead = s.match(/^[\(]?([A-Za-z])[\)\.\s:]/);
    if (lead) {
        push(lead[1]);
        const v = valid();
        if (v.length) return v.sort();
        return _matchAnswerToOptions(options, s);
    }

    // ── Fallback: the answer text equals an option's text verbatim ──
    return _matchAnswerToOptions(options, s);
}

// Exact-match the stored answer text against the option texts (each option's
// own "A) " prefix stripped). Never fuzzy — a clean answer ("I") only
// resolves when it matches an option verbatim ("D) I").
function _matchAnswerToOptions(options, answerText) {
    if (!Array.isArray(options) || options.length === 0) return [];
    const norm = (t) => String(t).replace(/^[\(]?[A-Za-z][\)\.\s:]\s*/, '').trim().toLowerCase();
    const target = norm(answerText);
    if (!target) return [];
    const out = [];
    options.forEach((opt, i) => {
        if (norm(opt) === target) out.push(String.fromCharCode(65 + i));
    });
    return out;
}

function _hasLoadedAnswer(q) {
    if (q.correctAnswer == null) return false;
    if (Array.isArray(q.correctAnswer)) return q.correctAnswer.length > 0;
    return String(q.correctAnswer).trim().length > 0;
}

// Single-vs-multi is decided by how many letters the RESOLVED answer yields,
// not by the stored value's JS type. A multi-answer stored as the string
// "A and C" is not an Array, so the old Array.isArray(correctAnswer) test
// rendered single-select and the user could never submit a passing set.
// Conversely an Array holding ONE answer is still a single answer.
function _drawerIsMultiAnswer(q) {
    try { return resolveMcqCorrectLetters(q).length > 1; } catch (_) { return false; }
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

function _renderQuestionMedia(q) {
    // Encoded SVG placeholder — must be URI-encoded: raw `<`, `>`, `#` in a
    // src attribute is fragile (browser re-parse differences) and a broken
    // placeholder leaves a permanent broken-image icon.
    const placeholderSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='300' height='180' viewBox='0 0 300 180'><rect width='300' height='180' rx='10' fill='#090B11'/><path d='M14 28V14h14M272 14h14v14M14 152v14h14M272 166h14v-14' fill='none' stroke='#E5C07B' stroke-opacity='0.45' stroke-width='1.4' stroke-linecap='round'/><circle cx='150' cy='80' r='28' fill='none' stroke='#E5C07B' stroke-opacity='0.28' stroke-width='1' stroke-dasharray='3 4'/><circle cx='150' cy='80' r='10' fill='none' stroke='#7DD3FC' stroke-opacity='0.35' stroke-width='1'/><path d='M150 46v68M116 80h68' stroke='#E5C07B' stroke-opacity='0.18' stroke-width='0.9'/><circle cx='150' cy='80' r='2.5' fill='#E5C07B' fill-opacity='0.7'/><text x='150' y='138' fill='#B89B62' font-family='monospace' font-size='10' letter-spacing='1.5' text-anchor='middle'>ACQUIRING PLATE…</text></svg>`)}`;
    let imgHtml = '';
    if (q.imageDataUrl && q.imageDataUrl.length > 100) {
        imgHtml = `<img class="sr-question-img" id="sr-question-img" src="${_safeImgSrc(q.imageDataUrl)}" alt="Question image" onclick="event.stopPropagation();window.openLightbox&&openLightbox(this.src)">`;
    } else if (q.driveImageId) {
        imgHtml = `<img class="sr-question-img lazy-practice-img" id="sr-question-img" data-drive-id="${_esc(q.driveImageId || '')}" data-qid="${_esc(q.id)}" src="${placeholderSrc}" alt="Question image" onclick="event.stopPropagation();window.openLightbox&&openLightbox(this.src)">`;
    }
    // Gem auto-crop diagram renders beneath the question image — parity with
    // the practice modal ("📐 Diagram:" block).
    const diagramHtml = (q.diagramImageUrl && q.diagramImageUrl.length > 100)
        ? `<div class="sr-question-diagram"><img class="sr-question-diagram-img" id="sr-question-diagram-img" src="${_safeImgSrc(q.diagramImageUrl)}" alt="Diagram" onclick="event.stopPropagation();window.openLightbox&&openLightbox(this.src)"></div>`
        : '';
    if (!imgHtml && !diagramHtml) return ''; // no media to show → no hide button either
    // The hide-image button now lives in the drawer header (so it never
    // overlaps the image). This wrapper just holds the media itself.
    return `
        <div class="sr-question-media" id="sr-question-media">
            ${imgHtml ? `<div class="sr-question-img-wrap" id="sr-question-img-wrap">${imgHtml}</div>` : ''}
            ${diagramHtml}
        </div>`;
}

/**
 * Pre-reveal confidence capture (Calibration layer). Shown BEFORE the answer
 * is committed so this measures foresight, not hindsight — the metacognitive
 * skill that actually separates top-100 rankers. Selection lands on
 * _drawerState.confidence and is consumed by _applyResult → Elo engine
 * (Brier scoring + overconfidence stinginess).
 */
const CONFIDENCE_LEVELS = [
    { key: 'sure',   label: 'Sure',   anchor: 0.92 },
    { key: 'likely', label: 'Likely', anchor: 0.70 },
    { key: 'guess',  label: 'Guess',  anchor: 0.45 },
];

function _renderConfidenceSeg() {
    const btns = CONFIDENCE_LEVELS.map(c =>
        '<button class="sr-conf-btn" data-conf="' + c.key + '" type="button" onclick="srSetConfidence(\'' + c.key + '\')">' + c.label + '</button>'
    ).join('');
    return '<div class="sr-conf-seg" id="sr-conf-seg" role="group" aria-label="Confidence">' +
        '<div class="sr-conf-btns">' + btns + '</div>' +
        '</div>';
}

// UI bridge — guarded for Node (smoke tests import this module without a DOM).
if (typeof window !== 'undefined') {
window.srSetConfidence = function (level) {
    _drawerState.confidence = level;
    const seg = document.getElementById('sr-conf-seg');
    if (seg) {
        seg.querySelectorAll('.sr-conf-btn').forEach(b => {
            b.classList.toggle('selected', b.getAttribute('data-conf') === level);
        });
    }
};
} // end Node guard for srSetConfidence

function _renderAnswerStage(q, opts) {
    if (q.type === 'mcq' && Array.isArray(q.options) && q.options.length) {
        const isMulti = _drawerIsMultiAnswer(q);
        const optsHtml = q.options.map((opt, i) => {
            const letter = _optionLetter(i);
            const optImg = _optionImgUrl(q, opt, i)
                ? `<img class="sr-mcq-img" src="${_safeImgSrc(_optionImgUrl(q, opt, i))}" alt="Option figure">`
                : '';
            // Enter/Space mirror the click so the drawer is completable from
            // the keyboard alone (role="button" + tabindex="0" advertise
            // that) — same activation contract as .rh-row / .cpx-row.
            return `<div class="sr-mcq-option" data-letter="${_esc(letter)}" data-option="${_esc(opt)}" onclick="srSelectOption(this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();srSelectOption(this);}" role="button" tabindex="0">
                <span class="sr-mcq-letter">${_esc(letter)}</span>
                <span class="sr-mcq-text">${_esc(opt)}</span>
                ${optImg}
            </div>`;
        }).join('');
        return `
            <div class="sr-mcq-block">
                <div class="sr-mcq-label">${isMulti ? 'Select all that apply' : 'Select your answer'}</div>
                <div class="sr-mcq-options">${optsHtml}</div>
                <div class="sr-solve-bar">
                    ${_renderConfidenceSeg()}
                    <button class="sr-confirm-btn" id="sr-confirm-btn" type="button" onclick="srConfirmAnswer()" disabled>Lock In Answer</button>
                </div>
            </div>`;
    }
    if (q.type === 'numeric') {
        return `
            <div class="sr-numeric-block">
                <label class="sr-numeric-label" for="sr-numeric-input">Numeric answer:</label>
                <div class="sr-numeric-input-wrap">
                    <input type="text" inputmode="decimal" class="sr-numeric-input" id="sr-numeric-input" placeholder="0.00" oninput="srOnNumericInput(this.value)" onkeydown="if(event.key==='Enter'&&!this.disabled){srConfirmAnswer();}">
                </div>
                <div class="sr-solve-bar">
                    ${_renderConfidenceSeg()}
                    <button class="sr-confirm-btn" id="sr-confirm-btn" type="button" onclick="srConfirmAnswer()" disabled>Lock In Answer</button>
                </div>
            </div>`;
    }
    // Non-MCQ: the answer stays HIDDEN until the user taps "Reveal Answer"
    // (parity with the question-bank practice modal — the stored answer must
    // never be visible while the user is still attempting the question).
    // srRevealAnswer() swaps in the answer + self-report buttons on demand.
    if (_hasLoadedAnswer(q)) {
        if (opts && opts.skipFreeRespConf) {
            return `
            <div class="sr-self-report sr-self-report-inline">
                <button class="pq-submit sr-confirm-btn" id="sr-reveal-answer-btn" type="button" onclick="srRevealAnswer()">Reveal Answer</button>
            </div>`;
        }
        return `
            <div class="sr-self-report sr-self-report-inline">
                ${_renderConfidenceSeg()}
                <button class="pq-submit sr-confirm-btn" id="sr-reveal-answer-btn" type="button" onclick="srRevealAnswer()">Reveal Answer</button>
            </div>`;
    }
    return `
        <div class="sr-self-report sr-self-report-inline">
            <div class="sr-self-report-label">No answer on file — were you correct?</div>
            ${_renderConfidenceSeg()}
            <div class="sr-self-report-btns">
                <button class="sr-self-btn correct" type="button" onclick="srSelfReport('correct')">VERIFIED</button>
                <button class="sr-self-btn incorrect" type="button" onclick="srSelfReport('incorrect')">FAILED</button>
            </div>
        </div>`;
}

// ── Cortex v3 tag editor (drawer-only, v1) ─────────────────────────────────
// The personal tag vocabulary is the cortex's highest-weight namespace, so it
// must be editable where the user is already reflecting on the mistake. Draft
// lives on _drawerState.tagDraft (never the question itself) — committed only
// on "Log Attempt", discarded if the drawer closes. Suggestion chips come
// from the memoized bank inventory: reusing an existing tag must be cheaper
// than inventing a synonym (the #1 anti-drift defense).

function _drawerTags() {
    if (!_drawerState.tagDraft) {
        const q = _currentDrawerQuestion();
        _drawerState.tagDraft = (q && Array.isArray(q.tags)) ? q.tags.slice(0, 6).map(String) : [];
    }
    return _drawerState.tagDraft;
}

function _renderTagEditorRow() {
    let tags = [];
    try { tags = _drawerTags(); } catch (_) { tags = []; }
    const chips = tags.map(t =>
        '<span class="sr-tagedit-chip">#' + _esc(t) +
        '<button type="button" class="sr-tagedit-x" aria-label="Remove tag ' + _esc(t) + '" onclick="event.stopPropagation();srRemoveTag(\'' + _jsId(t) + '\')">✕</button></span>'
    ).join('');
    let sugg = [];
    try {
        const q = _currentDrawerQuestion();
        sugg = suggestTags(AppState.questionBank, q && q.subject, q && q.chapter, tags, 4);
    } catch (_) { sugg = []; }
    const suggHtml = sugg.map(s =>
        '<button type="button" class="sr-tagedit-sugg" onclick="event.stopPropagation();srAddTag(\'' + _jsId(s.label) + '\')">' +
        '#' + _esc(s.label) + '</button>'
    ).join('');
    return `
        <div class="sr-row sr-tag-editor-row">
            <div class="sr-row-label">Tags</div>
            <div class="sr-tagedit" id="sr-tagedit">
                <div class="sr-tagedit-chips" id="sr-tagedit-chips">${chips || '<span class="sr-tagedit-none">None</span>'}</div>
                <div class="sr-tagedit-inputrow">
                    <input type="text" class="sr-tagedit-input" id="sr-tagedit-input" maxlength="40"
                        placeholder="${tags.length >= 6 ? 'Limit (6)' : 'Add tag…'}"
                        ${tags.length >= 6 ? 'disabled' : ''}
                        onkeydown="if(event.key==='Enter'){event.preventDefault();srAddTag(this.value);}"
                        onclick="event.stopPropagation()">
                    <span class="sr-tagedit-count">${tags.length}/6</span>
                </div>
                ${suggHtml ? '<div class="sr-tagedit-suggs" id="sr-tagedit-suggs"><span class="sr-tagedit-reuse">Reuse</span>' + suggHtml + '</div>' : ''}
            </div>
        </div>`;
}

if (typeof window !== 'undefined') {
window.srAddTag = function (raw) {
    const label = String(raw == null ? '' : raw).trim().slice(0, 40);
    if (!label) return;
    const tags = _drawerTags();
    const norm = normalizeTag(label);
    if (!norm || tags.length >= 6) { _refreshTagEditor(); return; }
    if (tags.some(t => normalizeTag(t) === norm)) { _refreshTagEditor(); return; }
    tags.push(label);
    _refreshTagEditor();
};

window.srRemoveTag = function (encoded) {
    let target = '';
    try { target = decodeURIComponent(String(encoded)); } catch (_) { target = String(encoded); }
    const tags = _drawerTags();
    const norm = normalizeTag(target);
    const idx = tags.findIndex(t => normalizeTag(t) === norm);
    if (idx >= 0) tags.splice(idx, 1);
    _refreshTagEditor();
};
} // end Node guard for srAddTag/srRemoveTag

/** Re-render just the editor row in place (keeps stopwatch/result state). */
function _refreshTagEditor() {
    const holder = document.getElementById('sr-tag-editor-holder');
    if (holder) holder.innerHTML = _renderTagEditorRow();
    const countEl = document.getElementById('sr-meta-count');
    if (countEl) {
        let n = 0;
        try { n = _drawerTags().length; } catch (_) {}
        countEl.textContent = n > 0 ? ` (${n})` : '';
    }
}

const SR_FRICTION_SHORT = {
    PERFECT:  'Clean',
    CALC:     'Calc',
    FORMULA:  'Formula',
    CONCEPT:  'Concept',
    APPROACH: 'Approach',
};

function _renderTagStage() {
    let tagCount = 0;
    try { tagCount = _drawerTags().length; } catch (_) {}
    const swText = `${Math.floor(_drawerState.stopwatchSeconds / 60).toString().padStart(2, '0')}:${(_drawerState.stopwatchSeconds % 60).toString().padStart(2, '0')}`;
    return `
        <div class="sr-reflect-bar">
            <div class="sr-friction-pills" role="group" aria-label="Friction Type">
                ${SR_FRICTION_TYPES.map(ft => `<button type="button" class="sr-friction-pill${_drawerState.frictionTypes.includes(ft) ? ' active' : ''}" data-friction="${ft}" title="${_esc(SR_FRICTION_LABELS[ft] || ft)}" onclick="srToggleFriction('${ft}')">${_esc(SR_FRICTION_SHORT[ft] || SR_FRICTION_LABELS[ft] || ft)}</button>`).join('')}
            </div>
            <div class="sr-reflect-right">
                <div class="sr-toggle-group sr-toggle-group-3" role="group" aria-label="Autonomy level">
                    <button type="button" class="sr-toggle-btn${_drawerState.autonomy === 'independent' ? ' active' : ''}" data-group="autonomy" data-value="independent" title="Independent" onclick="srSetAutonomy('independent')">Indep</button>
                    <button type="button" class="sr-toggle-btn${_drawerState.autonomy === 'hint_used' ? ' active' : ''}" data-group="autonomy" data-value="hint_used" title="Hint Used" onclick="srSetAutonomy('hint_used')">Hint</button>
                    <button type="button" class="sr-toggle-btn${_drawerState.autonomy === 'solution_read' ? ' active' : ''}" data-group="autonomy" data-value="solution_read" title="Solution Read" onclick="srSetAutonomy('solution_read')">Soln</button>
                </div>
                <button type="button" class="sr-meta-toggle-btn" id="sr-meta-toggle-btn" aria-expanded="false" aria-controls="sr-meta-drawer" onclick="srToggleMetaDrawer()">
                    + Tags<span class="sr-meta-count" id="sr-meta-count">${tagCount > 0 ? ` (${tagCount})` : ''}</span>
                </button>
            </div>
        </div>
        <div class="sr-meta-drawer" id="sr-meta-drawer" hidden>
            <div class="sr-meta-section sr-tags-section">
                <div id="sr-tag-editor-holder">${_renderTagEditorRow()}</div>
            </div>
            <div class="sr-meta-section sr-time-section">
                <div class="sr-row-label">Time</div>
                <div class="sr-time-row">
                    <span class="sr-stopwatch" id="sr-final-stopwatch">${swText}</span>
                    <span class="sr-target-ref">Target ${_drawerState.targetTimeMins}m</span>
                    <button class="sr-manual-toggle" id="sr-manual-toggle" onclick="srToggleManualTime()" type="button">Manual</button>
                    <input type="number" class="sr-manual-input" id="sr-manual-input" style="display:none;" min="0" step="0.5" placeholder="0" oninput="srUpdateManualTime(this.value)">
                    <span class="sr-manual-unit" id="sr-manual-unit" style="display:none;">min</span>
                </div>
            </div>
        </div>`;
}

// Commit the result (auto-graded or self-reported) and reveal the tag stage.
// Also freezes the stopwatch so the time recorded is when the user decided
// their answer, not when they eventually click "Log Attempt".
// ── Keep-going nudge ─────────────────────────────────────────────────────
// Brief progress view on a correct solve: how many more questions till
// today's daily target for this subject + a nudge. Text-only, no systems.
// Mirrors the dashboard's own "N to go" language: Directive contract when
// live, solved ÷ activeTargets fallback otherwise. `pendingDelta` covers
// what the counters haven't absorbed yet — the drawer decides BEFORE
// submitPracticeLog counts (+1 a fresh correct, +2 immediate under
// overheat, +1 more at submit when fresh).
const _KEEP_GOING_LINES = ['keep going', 'stay locked in', 'one at a time', 'keep rolling'];
function _targetRemaining(subject, pendingDelta) {
    try {
        const sub = _normSubj(subject);
        const tgt = (AppState.activeTargets && AppState.activeTargets[sub]) || 0;
        const done = (solved && solved[sub]) || 0;
        return Math.max(0, (tgt - done) - (pendingDelta || 0));
    } catch (_) { return null; }
}
function _keepGoingHTML(q, pendingDelta) {
    const n = _targetRemaining(q && q.subject, pendingDelta);
    if (n == null) return '<div class="sr-keep-going">💪 keep going</div>';
    if (n === 0) return '<div class="sr-keep-going">✨ Daily target smashed</div>';
    const line = _KEEP_GOING_LINES[n % _KEEP_GOING_LINES.length];
    return `<div class="sr-keep-going">🎯 ${n} more to today's target — ${line}</div>`;
}

function _applyResult(result, source, q) {
    // Single-commit guard: the confirm button is hidden after the first commit
    // but a programmatic double-commit would re-snapshot POST-first-bridge
    // values, so abort would roll back only the second layer and leak the
    // first Elo/kernel mutation. Second call is a no-op.
    if (_drawerState.resultLocked) return;
    _drawerState.result = result;
    _drawerState.resultSource = source;

    // ⏱ Freeze the stopwatch NOW — time should reflect when the user
    // decided their answer, not when they finish tagging friction types.
    if (_drawerState.stopwatchInterval) {
        clearInterval(_drawerState.stopwatchInterval);
        _drawerState.stopwatchInterval = null;
    }
    // Also freeze the pulse dot animation
    const pulseDot = document.getElementById('sr-pulse-dot');
    if (pulseDot) pulseDot.style.display = 'none';

    // 🔒 Lock the result so the stopwatch can't be restarted and the time/
    // elo can't drift downstream. Capture the FROZEN time so the Elo
    // migration (fired below) and submitPracticeLog() both use the instant
    // the user committed their answer — NOT the "Log Attempt" click.
    _drawerState.resultLocked = true;
    _drawerState.frozenTimeMins = _drawerState.timeSpentMins > 0
        ? _drawerState.timeSpentMins
        : _drawerState.stopwatchSeconds / 60;

    const overlay = document.getElementById('sr-practice-overlay');
    if (overlay) {
        overlay.setAttribute('data-pq-state', 'answered');
        overlay.setAttribute('data-pq-phase', 'resolved');
        overlay.classList.remove('pq-chrome-faded', 'pq-chrome-hidden');
    }

    const topTimeBtn = document.getElementById('sr-top-time-btn');
    const topSep = document.getElementById('sr-top-sep');
    const topTimeVal = document.getElementById('sr-top-time-val');
    if (topTimeVal) {
        const m = Math.floor(_drawerState.stopwatchSeconds / 60).toString().padStart(2, '0');
        const s = (_drawerState.stopwatchSeconds % 60).toString().padStart(2, '0');
        topTimeVal.textContent = `${m}:${s}`;
    }
    if (topSep) topSep.hidden = false;
    if (topTimeBtn) topTimeBtn.hidden = false;

    const topRem = document.getElementById('sr-top-remaining');
    const topRemSep = document.getElementById('sr-top-rem-sep');
    if (topRem && topRemSep) {
        if (result === 'correct') {
            const oh = document.body.classList.contains('overheat-active');
            const pendingDelta = (q && q.status !== 'solved') ? (oh ? 3 : 1) : (oh ? 2 : 0);
            const left = _targetRemaining(q && q.subject, pendingDelta);
            if (left != null) {
                topRem.textContent = left === 0 ? 'Target hit' : `${left} left`;
                topRem.hidden = false;
                topRemSep.hidden = false;
            }
        } else {
            topRem.hidden = true;
            topRemSep.hidden = true;
        }
    }

    const _priorWrongPick = q && q.lastWrongPick ? String(q.lastWrongPick) : '';
    const _priorScarNote = q && q.dissectionNote ? String(q.dissectionNote).trim() : '';

    const zone = document.getElementById('sr-result-zone');
    if (zone) {
        const correctAns = _hasLoadedAnswer(q)
            ? (Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : q.correctAnswer)
            : null;
        let bodyHtml = '';
        if (correctAns) {
            bodyHtml = typeof window.answerMathHTML === 'function' ? window.answerMathHTML(correctAns) : _esc(correctAns);
        } else {
            bodyHtml = result === 'correct' ? 'Marked correct (self-reported)' : 'Marked incorrect (self-reported)';
        }
        // Auto-cropped solution figure (Gem Diagram Map) surfaces inside the
        // collapsible solution block beneath the result banner.
        const solImg = (q.solutionImageUrl && q.solutionImageUrl.length > 100)
            ? `<img class="sr-solution-img" src="${_safeImgSrc(q.solutionImageUrl)}" alt="Solution diagram">`
            : '';
        const hasSol = (q.solution && q.solution.trim().length > 0) || (q.solutionImageUrl && q.solutionImageUrl.length > 100);
        const solPeepBtn = hasSol
            ? `<div class="pq-ans-actions"><button class="pq-peep-btn" id="sr-peep-sol-btn" type="button" onclick="srOpenSolution()">REVIEW SOLUTION</button></div>`
            : '';
        const solDisplay = hasSol
            ? `<div class="sr-solution-display" id="sr-solution-display-zone" style="display:none;">` +
              `<div class="sr-sol-heading">Solution</div>` +
              (q.solution ? `<div class="sr-sol-body">${_esc(q.solution)}</div>` : '') +
              solImg +
              `</div>`
            : '';
        const isPass = result === 'correct';
        const kicker = isPass ? 'VERIFIED' : 'FAILED';
        const scarEchoHtml = _priorScarNote
            ? `<div class="sr-scar-note ${isPass ? 'is-cleared' : 'is-repeat'}">${_esc(_priorScarNote)}</div>`
            : '';
        zone.innerHTML = `
            <div class="sr-result-banner ${isPass ? 'correct' : 'incorrect'}">
                <div class="pq-ans-main">
                    <span class="pq-ans-kicker">${kicker}</span>
                    <div class="pq-ans-body">${bodyHtml}</div>
                </div>
                ${solPeepBtn}
            </div>
            ${scarEchoHtml}
            ${solDisplay}`;
        if (window.katex) {
            const ansBody = zone.querySelector('.pq-ans-body');
            if (ansBody) _renderKatexIn(ansBody);
        }
    }

    // Reveal the tagging stage
    const tagStage = document.getElementById('sr-tag-stage');
    if (tagStage) {
        tagStage.style.display = 'flex';
        const finalSw = document.getElementById('sr-final-stopwatch');
        if (finalSw) {
            const m = Math.floor(_drawerState.stopwatchSeconds / 60).toString().padStart(2, '0');
            const s = (_drawerState.stopwatchSeconds % 60).toString().padStart(2, '0');
            finalSw.textContent = `${m}:${s}`;
        }
    }

    // Hide the solve bar / confirm button
    const solveBar = document.querySelector('#sr-answer-stage .sr-solve-bar');
    if (solveBar) solveBar.style.display = 'none';
    const cb = document.getElementById('sr-confirm-btn');
    if (cb) cb.style.display = 'none';

    // Handle numeric input disabling & result styling
    const numInput = document.getElementById('sr-numeric-input');
    if (numInput) {
        numInput.disabled = true;
        numInput.classList.remove('correct', 'incorrect');
        numInput.classList.add(result === 'correct' ? 'correct' : 'incorrect');
    }

    if (source === 'auto') {
        // Mark MCQ options: correct → green, selected-wrong → red
        const correctSet = new Set(resolveMcqCorrectLetters(q));
        const priorSet = new Set(_priorWrongPick.toUpperCase().split(/[^A-Z]+/).filter(Boolean));
        document.querySelectorAll('.sr-mcq-option').forEach(opt => {
            opt.style.pointerEvents = 'none';
            const letter = opt.getAttribute('data-letter');
            const wasSelected = _drawerState.selectedOptions.includes(letter);
            opt.classList.remove('correct-mark', 'wrong-mark');
            if (correctSet.has(letter)) opt.classList.add('correct-mark');
            else if (wasSelected) {
                opt.classList.add('wrong-mark');
                if (result !== 'correct' && priorSet.has(letter) && !opt.querySelector('.pq-opt-repeat')) {
                    const tag = document.createElement('span');
                    tag.className = 'pq-opt-repeat';
                    tag.textContent = 'picked before';
                    opt.appendChild(tag);
                }
            }
        });
    } else {
        // Self-report: lock MCQ options if any, otherwise hide the answer stage
        const mcqOpts = document.querySelectorAll('.sr-mcq-option');
        if (mcqOpts.length) {
            // The pick that unlocked Confirm was never graded (no answer /
            // unresolvable answer) — leaving it badged "selected" under the
            // result banner implies it counted for something. Clear it.
            mcqOpts.forEach(o => { o.style.pointerEvents = 'none'; o.classList.remove('selected'); });
        } else {
            const as = document.getElementById('sr-answer-stage');
            if (as) as.style.display = 'none';
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // 🎮 GAMIFICATION + 🧠 ELO FEEDBACK — fired at the MOMENT OF TRUTH
    // (when the user clicks "Confirm Answer" / "Yes, correct" / "No,
    // incorrect"), NOT deferred to the "Log Attempt" button. This mirrors
    // the standard question-practice modal so the user instantly gets:
    //   • the red/green colour flash + correct/wrong sound effect
    //   • the streak update + glow/supercharged overlays
    //   • the +/- Elo chip popped into the header (the title bar that holds
    //     the streak visualizer & hide-image button), using the FROZEN time
    //     captured at the decision instant.
    // The frozen time + eloResult are stashed on _drawerState so the later
    // submitPracticeLog() reuses them instead of recomputing/double-counting.
    // ═══════════════════════════════════════════════════════════════════════
    const _safeSubjSnap = normSubjKeyStrict(q && q.subject);
    const _thetaKeySnap = (_safeSubjSnap && q && q.chapter)
        ? (_safeSubjSnap + '::' + String(q.chapter).trim().toLowerCase())
        : null;
    const _qSnap = {};
    for (const k of _BRIDGE_WRITTEN_FIELDS) _qSnap[k] = q[k];
    let _thetaNodeSnap = null;
    try {
        const node = _thetaKeySnap && AppState.chapterTheta && AppState.chapterTheta[_thetaKeySnap];
        if (node && isFinite(node.e)) _thetaNodeSnap = { e: node.e, n: node.n };
    } catch (_) {}
    const _abortSnap = {
        qFields: _qSnap,
        elo: {
            safeSubject: _safeSubjSnap,
            subjElo: (_safeSubjSnap && AppState.elo) ? AppState.elo[_safeSubjSnap] : undefined,
            globalElo: AppState.elo ? AppState.elo.global : undefined,
            rdSubj: (_safeSubjSnap && AppState.elo && AppState.elo.rd) ? AppState.elo.rd[_safeSubjSnap] : undefined,
            thetaKey: _thetaKeySnap,
            chapterThetaNode: _thetaNodeSnap,
            calibrationLogLen: Array.isArray(AppState.calibrationLog) ? AppState.calibrationLog.length : 0,
        },
        cnsLogged: false,
        preStreak: Number(AppState.practiceCorrectStreak) || 0,
        preComboBreak: !!AppState._ckComboBreak,
        preJustWonBounty: !!window._justWonBounty,
        preBountyPayoff: (AppState.bounty && Number.isFinite(Number(AppState.bounty.payoffCount))) ? Number(AppState.bounty.payoffCount) : null,
        preOverheatActive: document.body.classList.contains('overheat-active'),
        preCkSnap: (window.CK_ENGINE && typeof window.CK_ENGINE.snapshot === 'function') ? window.CK_ENGINE.snapshot() : null,
        overheatDelta: 0,
        overheatSubj: null,
    };
    _drawerState.preBridgeSnapshot = _abortSnap;

    if (_drawerState.result === 'incorrect') {
        AppState.practiceCorrectStreak = 0;
        if (q) {
            const pick = (_drawerState.selectedOptions && _drawerState.selectedOptions.length)
                ? _drawerState.selectedOptions.join(',')
                : (_drawerState.numericAnswer || '');
            if (pick) q.lastWrongPick = String(pick);
        }
        if (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function') {
            AppState._ckComboBreak = false;
            window.CK_ENGINE.onSolve({ correct: false, q, isVault: true });
        } else {
            AppState._ckComboBreak = true;
        }
        if (typeof window.triggerRedFlash === 'function') window.triggerRedFlash();
        if (typeof window.playWrongSound === 'function') window.playWrongSound();
    } else if (_drawerState.result === 'correct') {
        AppState.practiceCorrectStreak++;
        const _justBounty = !!window._justWonBounty;
        let forceCritLabel = null;
        if (_justBounty) {
            window._justWonBounty = false;
        } else if (document.body.classList.contains('overheat-active')) {
            // changeCount indexes solved[physics|chemistry|maths]. Use the STRICT
            // normalizer and skip a non-canonical subject: normSubjKey's
            // 'physics' catch-all would silently credit another subject's tally.
            const _overheatKey = normSubjKeyStrict(q && q.subject);
            // Ledger the bonus at the moment it lands, on the question it
            // belongs to. Without this the purge reversal subtracted only the
            // base +1 (or nothing at all, when the question was already
            // 'solved'), so every overheat solve leaked +2 into solved[].
            if (_overheatKey) {
                changeCount(_overheatKey, 2);
                q._solvedCredit = (Number(q._solvedCredit) || 0) + 2;
                _abortSnap.overheatDelta += 2;
                _abortSnap.overheatSubj = _overheatKey;
            }
            if (typeof window.deactivateOverheat === 'function') window.deactivateOverheat();
            forceCritLabel = 'OVERHEAT';
        } else if (AppState.bounty && AppState.bounty.payoffCount > 0) {
            AppState.bounty.payoffCount--;
            saveAllAsync().catch(console.error);
            forceCritLabel = 'BOUNTY';
        }

        const ckRes = (window.CK_ENGINE && typeof window.CK_ENGINE.onSolve === 'function')
            ? window.CK_ENGINE.onSolve({
                correct: true,
                q,
                secs: Math.max(0, Math.round((_drawerState.frozenTimeMins || 0) * 60)),
                targetSecs: (_drawerState.targetTimeMins || 5) * 60,
                isVault: true,
                forceCritLabel,
                suppressCrit: _justBounty,
            })
            : null;

        if (ckRes && ckRes.crit && !_justBounty) {
            if (typeof window._pqStampCritCard === 'function') {
                window._pqStampCritCard(overlay, ckRes.critLabel);
            }
            if (typeof window.showSupercharged === 'function') {
                window.showSupercharged({ sound: true, critLabel: ckRes.critLabel });
            }
        } else {
            if (typeof window.showNormalGlow === 'function') window.showNormalGlow();
            if (typeof window.playCorrectSound === 'function') window.playCorrectSound(AppState.practiceCorrectStreak);
        }
    }
    if (typeof window.updateStreakVisualizer === 'function') window.updateStreakVisualizer();

    // ── Cognitive MMR / Elo migration (uses the FROZEN decision time) ──
    let _eloResult = null;
    if (typeof window.calculateEloMigration === 'function' && q.subject) {
        try {
            // Calibration capture: publish the pre-reveal confidence for the
            // engine to consume synchronously inside this solve, then clear it
            // so it can never leak into an unrelated solve.
            window._pendingSolveConfidence = _drawerState.confidence || null;
            const _actualSeconds = Math.max(0, Math.round(_drawerState.frozenTimeMins * 60));
            const _score = _drawerState.result === 'correct' ? 1 : 0;
            const _health = (typeof window._getChapterHealth === 'function')
                ? window._getChapterHealth(q.subject, q.chapter)
                : 50;  // benign mid-default if the bridge is unavailable
            _eloResult = window.calculateEloMigration(
                q.subject,
                _actualSeconds,
                _score,
                _health,
                q
            );
            if (_safeSubjSnap && _eloResult) _abortSnap.cnsLogged = true;
        } catch (_eloErr) {
            console.error('Elo migration fault in _applyResult:', _eloErr);
        } finally {
            window._pendingSolveConfidence = null;
        }
    }
    _drawerState.eloResult = _eloResult;

    // Persist the Elo mutation immediately — don't wait for "Log Attempt".
    saveAllAsync().catch(console.error);

    // User ELO chip retired from SR drawer header.
    const _headerSlot = document.getElementById('sr-elo-header-slot');
    if (_headerSlot) _headerSlot.innerHTML = '';

    // ── Refresh the dashboard MMR matrix — DEFERRED to a macrotask. ──
    // At this point in _applyResult we've just fired the red/green flash
    // overlay, the streak-canvas flame update, the glow/supercharged overlay,
    // the +/- Elo chip injection, and the audio cues. All of those are
    // visual/animations that need compositor frames to render cleanly.
    // renderEloMatrix() is a layout-heavy synchronous SVG redraw of the entire
    // MMR grid — running it in the SAME frame as the flash/glow effects
    // hijacks the main thread and drops those feedback frames. Deferring it
    // via setTimeout(0) yields the current event loop so the compositor can
    // paint the feedback BEFORE the CPU-bound grid rebuild runs. (The drawer
    // is still open here, so the dashboard grid is off-screen anyway — the
    // user sees the result the moment the drawer closes in submitPracticeLog.)
    if (typeof window.renderEloMatrix === 'function') {
        setTimeout(() => {
            try { window.renderEloMatrix(); } catch (_) { /* never block */ }
        }, 0);
    }

    _updateDrawerUI();
}

// Shown when an MCQ cannot be auto-graded — either there is NO loaded answer,
// or the loaded answer exists but resolveMcqCorrectLetters() could not map it
// to option letters ("Option B", "A, C and D", prose). In both cases every
// pick would grade as wrong, so degrade to the self-report path rather than
// silently failing the user; the banner then reads "(self-reported)".
function _showSelfReportPrompt(q) {
    const overlay = document.getElementById('sr-practice-overlay');
    if (overlay) overlay.setAttribute('data-pq-phase', 'grade-pending');
    const zone = document.getElementById('sr-result-zone');
    if (zone) {
        zone.innerHTML = `
            <div class="sr-self-report">
                <div class="sr-self-report-label">${_hasLoadedAnswer(q) ? 'Stored answer could not be matched to any option — were you correct?' : 'No answer on file — were you correct?'}</div>
                <div class="sr-self-report-btns">
                    <button class="sr-self-btn correct" type="button" onclick="srSelfReport('correct')">VERIFIED</button>
                    <button class="sr-self-btn incorrect" type="button" onclick="srSelfReport('incorrect')">FAILED</button>
                </div>
            </div>`;
    }
    const solveBar = document.querySelector('#sr-answer-stage .sr-solve-bar');
    if (solveBar) solveBar.style.display = 'none';
    const cb = document.getElementById('sr-confirm-btn');
    if (cb) cb.style.display = 'none';
    // pointerEvents:none only blocks the mouse — drop the tiles out of the tab
    // order too, or a keyboard user could keep re-picking a pick that is
    // never graded.
    document.querySelectorAll('.sr-mcq-option').forEach(o => {
        o.style.pointerEvents = 'none';
        o.setAttribute('tabindex', '-1');
    });
}

function _renderKatexIn(el) {
    if (!el || !window.katex) return;
    // Delegate to app.js's global math engine: it escapes the prose BETWEEN
    // math fragments segment-by-segment before splicing KaTeX markup in.
    // The old single .replace() fed the raw source straight into innerHTML,
    // so any question text containing "<", ">" or "&" (e.g. "If a<b and
    // b<c, then ...") materialized phantom HTML tags that swallowed both
    // the prose and the KaTeX output — the "broken KaTeX" in the drawer.
    if (typeof window.processElementMath === 'function') {
        if (el.hasAttribute('data-math-rendered')) el.removeAttribute('data-math-rendered');
        window.processElementMath(el);
        return;
    }
    // Fallback (global engine unavailable): same algorithm, escaped per segment.
    const raw = el.textContent;
    // Auto-wrap delimiter-less \command fragments (shared with app.js's global
    // math engine) so Gem output without $...$ delimiters still hydrates.
    const wrapped = (typeof window._wrapBareLatex === 'function') ? window._wrapBareLatex(raw) : raw;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\$]+)\$|\\\(([\s\S]+?)\\\)/g;
    let out = '', last = 0, m;
    while ((m = re.exec(wrapped)) !== null) {
        out += esc(wrapped.slice(last, m.index));
        const isDisplay = !!(m[1] || m[2]);
        const rawExpr = m[1] || m[2] || m[3] || m[4];
        const expr = (!isDisplay && typeof window._sanitizeInlineMathExpr === 'function')
            ? window._sanitizeInlineMathExpr(rawExpr)
            : rawExpr;
        try { out += window.katex.renderToString(expr, { throwOnError: false, displayMode: isDisplay }); }
        catch (e) { out += esc(m[0]); }
        last = m.index + m[0].length;
    }
    out += esc(wrapped.slice(last));
    el.innerHTML = out;
}

function _postRenderDrawer(q) {
    // Render LaTeX inside the question text + MCQ option text
    if (window.katex) {
        const textEl = document.getElementById('sr-question-text');
        if (textEl) _renderKatexIn(textEl);
        const hintEl = document.getElementById('sr-hint-body');
        if (hintEl) _renderKatexIn(hintEl);
        document.querySelectorAll('.sr-mcq-text').forEach(el => _renderKatexIn(el));
    }
    // Lazy-load the drive image if the question only has a driveImageId
    if (!q.imageDataUrl && q.driveImageId) {
        const token = (typeof AppState.driveAccessToken !== 'undefined') ? AppState.driveAccessToken : null;
        const doFetch = (tok) => {
            if (!tok) return;
            fetchMediaFromDrive(q.driveImageId, tok).then(b64 => {
                if (!b64) return;
                q.imageDataUrl = b64;
                const img = document.getElementById('sr-question-img');
                if (img) img.src = b64;
            }).catch(() => {});
        };
        if (token) {
            doFetch(token);
        } else if (typeof waitForDriveToken === 'function') {
            // waitForDriveToken is CALLBACK-style (returns undefined) — the old
            // Promise.resolve(waitForDriveToken()).then(doFetch) never invoked
            // doFetch and the internal retry interval called undefined() every
            // 500ms. Pass the callback it expects.
            try { waitForDriveToken(() => doFetch((typeof AppState.driveAccessToken !== 'undefined') ? AppState.driveAccessToken : null)); } catch (e) {}
        }
    }
}

// ── Practice drawer: MCQ + image interaction handlers (exposed to window) ──

export function srSelectOption(el) {
    // 🔒 The result is committed — the tiles are inert. pointerEvents:none
    // stops the mouse but not Enter/Space on a focused tile.
    if (_drawerState.resultLocked) return;
    const q = _currentDrawerQuestion();
    if (!q) return;
    const isMulti = _drawerIsMultiAnswer(q);
    const letter = el.getAttribute('data-letter');
    if (isMulti) {
        const idx = _drawerState.selectedOptions.indexOf(letter);
        if (idx === -1) _drawerState.selectedOptions.push(letter);
        else _drawerState.selectedOptions.splice(idx, 1);
        el.classList.toggle('selected');
    } else {
        _drawerState.selectedOptions = [letter];
        document.querySelectorAll('.sr-mcq-option').forEach(o => o.classList.remove('selected'));
        el.classList.add('selected');
    }
    const cb = document.getElementById('sr-confirm-btn');
    if (cb) cb.disabled = _drawerState.selectedOptions.length === 0;
}

export function srConfirmAnswer() {
    const q = _currentDrawerQuestion();
    if (!q) return;

    if (q.type === 'numeric') {
        const userVal = String(_drawerState.numericAnswer || '').trim();
        if (!userVal) return;
        if (_hasLoadedAnswer(q)) {
            const correctRaw = Array.isArray(q.correctAnswer) ? q.correctAnswer[0] : q.correctAnswer;
            const uNum = parseFloat(userVal);
            const cNum = parseFloat(correctRaw);
            let isCorrect = false;
            if (Number.isFinite(uNum) && Number.isFinite(cNum)) {
                const tol = Math.max(0.05, Math.abs(cNum) * 0.01);
                isCorrect = Math.abs(uNum - cNum) <= tol;
            } else {
                isCorrect = userVal.toLowerCase() === String(correctRaw).trim().toLowerCase();
            }
            _applyResult(isCorrect ? 'correct' : 'incorrect', 'auto', q);
        } else {
            _showSelfReportPrompt(q);
        }
        return;
    }

    if (_drawerState.selectedOptions.length === 0) return;
    // An answer can be on file yet unresolvable to letters; with an empty
    // correct set EVERY pick compares as wrong, so route to the self-report
    // prompt instead of declaring the user wrong on a technicality.
    const correct = _hasLoadedAnswer(q) ? resolveMcqCorrectLetters(q).slice().sort() : [];
    if (correct.length) {
        const selected = [..._drawerState.selectedOptions].sort();
        const isCorrect = selected.length === correct.length && selected.every((l, i) => l === correct[i]);
        _applyResult(isCorrect ? 'correct' : 'incorrect', 'auto', q);
    } else {
        _showSelfReportPrompt(q);
    }
}

export function srSelfReport(result) {
    const q = _currentDrawerQuestion();
    if (!q) return;
    _applyResult(result, 'self', q);
}

// Non-MCQ with an answer on file: reveal the stored answer + self-report
// buttons ONLY after the user explicitly taps "Reveal Answer" (parity with
// the question-bank practice modal — the answer must stay hidden while the
// user is still attempting the question).
export function srRevealAnswer() {
    const q = _currentDrawerQuestion();
    if (!q) return;
    if (_drawerState.frozenActiveSeconds == null) {
        _drawerState.frozenActiveSeconds = _drawerState.activeSeconds || 0;
    }
    const stage = document.getElementById('sr-answer-stage');
    if (!stage) return;
    const overlay = document.getElementById('sr-practice-overlay');
    if (overlay) {
        overlay.setAttribute('data-pq-phase', 'grade-pending');
        overlay.classList.remove('pq-chrome-faded', 'pq-chrome-hidden');
    }
    const correctAns = typeof window.answerMathHTML === 'function'
        ? window.answerMathHTML(q.correctAnswer)
        : _esc(Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : q.correctAnswer);
    // Auto-cropped solution figure (Gem Diagram Map) renders above the reveal.
    const solImg = (q.solutionImageUrl && q.solutionImageUrl.length > 100)
        ? `<img class="sr-solution-img" src="${_safeImgSrc(q.solutionImageUrl)}" alt="Solution diagram">`
        : '';
    stage.innerHTML = `
        <div class="sr-self-report sr-self-report-inline">
            ${solImg}
            <div class="sr-answer-card">
                <div class="pq-ans-main">
                    <span class="pq-ans-kicker">ANSWER REVEALED</span>
                    <div class="pq-ans-body"><strong>${correctAns}</strong></div>
                </div>
            </div>
            <div class="sr-self-report-btns">
                <button class="sr-self-btn correct" type="button" onclick="srSelfReport('correct')">VERIFIED</button>
                <button class="sr-self-btn incorrect" type="button" onclick="srSelfReport('incorrect')">FAILED</button>
            </div>
        </div>`;
    // Hydrate LaTeX inside the freshly revealed answer WITHOUT stripping the
    // <strong> emphasis wrapper (_renderKatexIn replaces innerHTML, so run it
    // on the strong element itself).
    if (window.katex) {
        const answerEl = stage.querySelector('.sr-answer-card .pq-ans-body strong');
        if (answerEl) _renderKatexIn(answerEl);
    }
}

export function srToggleImage() {
    _drawerState.imageHidden = !_drawerState.imageHidden;
    // Toggle the whole media stage (question image + gem diagram) so hiding
    // the photo hides every visual — parity with the practice modal.
    const media = document.getElementById('sr-question-media');
    const overlay = document.getElementById('sr-practice-overlay');
    const btn = document.getElementById('sr-hide-img-btn');
    if (media) media.style.display = _drawerState.imageHidden ? 'none' : 'block';
    if (overlay) {
        const q = _currentDrawerQuestion();
        const hasText = !!(q && q.extractedText && q.extractedText.trim().length > 0);
        overlay.classList.toggle('pq-has-media', !_drawerState.imageHidden && hasText);
    }
    if (btn) {
        btn.innerHTML = _drawerState.imageHidden ? _SR_EYE_OFF_SVG : _SR_EYE_SVG;
        btn.setAttribute('aria-pressed', String(_drawerState.imageHidden));
    }
}

export function srToggleMetaDrawer(focusMode) {
    const drawer = document.getElementById('sr-meta-drawer');
    const toggleBtn = document.getElementById('sr-meta-toggle-btn');
    if (!drawer) return;
    const shouldOpen = focusMode ? true : drawer.hidden;
    drawer.hidden = !shouldOpen;
    if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(shouldOpen));
        toggleBtn.classList.toggle('is-open', shouldOpen);
    }
    if (shouldOpen && focusMode === 'time') {
        const manBtn = document.getElementById('sr-manual-toggle');
        const manInp = document.getElementById('sr-manual-input');
        if (manBtn && !manBtn.classList.contains('active')) {
            srToggleManualTime();
        }
        if (manInp) {
            setTimeout(() => { try { manInp.focus(); manInp.select(); } catch (_) {} }, 20);
        }
    }
}

// Reveal/hide the Gem-provided hint WITHOUT revealing the answer — aligns with
// the "💡 Hint Used" autonomy tag in the tagging stage.
export function srToggleHint() {
    const body = document.getElementById('sr-hint-body');
    if (!body) return;
    const hidden = body.style.display === 'none';
    body.style.display = hidden ? 'block' : 'none';
    const btn = document.getElementById('sr-hint-toggle');
    if (btn) btn.classList.toggle('revealed', hidden);
    if (hidden && _drawerState.autonomy === 'independent') {
        srSetAutonomy('hint_used');
    }
}

// ── Drawer Interaction Handlers (exposed to window) ────────────────────────

export function srSetResult(value) {
    _drawerState.result = value;
    document.querySelectorAll('[data-group="result"]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-value') === value);
    });
    _updateDrawerUI();
}

export function srSetAutonomy(value) {
    _drawerState.autonomy = value;
    document.querySelectorAll('[data-group="autonomy"]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-value') === value);
    });
    _updateDrawerUI();
}

export function srToggleFriction(ft) {
    const idx = _drawerState.frictionTypes.indexOf(ft);
    if (idx === -1) _drawerState.frictionTypes.push(ft);
    else _drawerState.frictionTypes.splice(idx, 1);

    document.querySelectorAll('.sr-friction-pill').forEach(pill => {
        pill.classList.toggle('active', _drawerState.frictionTypes.includes(pill.getAttribute('data-friction')));
    });
    _updateDrawerUI();
}

export function srToggleStopwatch() {
    // 🔒 Frozen at the result-decision instant — ignore toggles afterwards.
    if (_drawerState.resultLocked) return;
    const dot = document.getElementById('sr-pulse-dot');
    if (_drawerState.stopwatchInterval) {
        _pauseStopwatch();
        if (dot) dot.classList.remove('running');
    } else {
        _startStopwatch();
        if (dot) dot.classList.add('running');
    }
}

// Upper bound on a hand-entered solve time: 24h. Anything past that is a
// typo (a dropped exponent, a pasted ms figure), not a study session.
const MAX_MANUAL_TIME_MINS = 1440;

export function srToggleManualTime() {
    // NOT gated on resultLocked: this control is rendered inside the tag stage,
    // which _applyResult only reveals at the decision instant, so locking it
    // there made manual time permanently unusable. The stopwatch — not the
    // manual input — is what the result lock freezes.
    const toggle = document.getElementById('sr-manual-toggle');
    if (!toggle) return;
    const input = document.getElementById('sr-manual-input');
    const unit = document.getElementById('sr-manual-unit');
    const isManual = toggle.classList.toggle('active');
    if (input) input.style.display = isManual ? 'inline-block' : 'none';
    if (unit) unit.style.display = isManual ? 'inline' : 'none';
    const dot = document.getElementById('sr-pulse-dot');
    if (isManual) {
        // Manual becomes the active time source: pause the stopwatch.
        _pauseStopwatch();
        if (dot) dot.classList.remove('running');
    } else {
        // Turning Manual OFF hands the time source back to the stopwatch, so
        // the hand-entered minutes must be discarded here. Without this the
        // value persisted in _drawerState.timeSpentMins kept winning the
        // precedence at submitPracticeLog (`timeSpentMins > 0 ?
        // timeSpentMins : stopwatch / 60`): the log recorded a number the
        // user had just deliberately turned off, the footer still showed it,
        // studySecs inflated by up to 24h of phantom minutes, and the record
        // contradicted the frozen stopwatch display.
        // NOTE: _startStopwatch() is intentionally NOT called — the result
        // lock must freeze elapsed time, never re-accumulate it.
        _drawerState.timeSpentMins = 0;
        _updateDrawerUI();
        if (dot) dot.classList.add('running');
    }
}

export function srUpdateManualTime(val) {
    // Deliberately NOT gated on resultLocked — see srToggleManualTime. The
    // value is bounds-checked below and is only consumed by submitPracticeLog.
    const n = parseFloat(val);
    // "1e999" is a legal value for <input type="number"> and parses to
    // Infinity, which is truthy — the old `|| 0` let it straight through and
    // poisoned the subject's studySecs permanently. Empty, junk, negative and
    // out-of-range all read as "no manual time" (0 → stopwatch fallback).
    _drawerState.timeSpentMins = (Number.isFinite(n) && n >= 0 && n <= MAX_MANUAL_TIME_MINS) ? n : 0;
    _updateDrawerUI();
}

function _updateDrawerUI() {
    // Sync top-center time readout if manual time changed
    const topTimeVal = document.getElementById('sr-top-time-val');
    if (topTimeVal) {
        if (_drawerState.timeSpentMins > 0) {
            topTimeVal.textContent = `${Math.round(_drawerState.timeSpentMins * 10) / 10}m`;
        } else {
            const m = Math.floor(_drawerState.stopwatchSeconds / 60).toString().padStart(2, '0');
            const s = (_drawerState.stopwatchSeconds % 60).toString().padStart(2, '0');
            topTimeVal.textContent = `${m}:${s}`;
        }
    }

    // Update footer summary
    const summary = document.getElementById('sr-footer-summary');
    if (summary) {
        let parts = [];
        if (_drawerState.result) parts.push(_drawerState.result === 'correct' ? '<span class="sr-sum-ok">Verified</span>' : '<span class="sr-sum-bad">Failed</span>');
        if (_drawerState.autonomy) parts.push(`<span class="sr-sum-muted">${_esc(_drawerState.autonomy.replace('_', ' '))}</span>`);
        if (_drawerState.frictionTypes.length > 0) parts.push(`<span class="sr-sum-muted">${_drawerState.frictionTypes.length} friction${_drawerState.frictionTypes.length > 1 ? 's' : ''}</span>`);
        const tSpent = _drawerState.timeSpentMins > 0 ? _drawerState.timeSpentMins : _drawerState.stopwatchSeconds / 60;
        if (tSpent > 0) parts.push(`<span class="sr-sum-muted">${Math.round(tSpent * 10) / 10}m</span>`);
        summary.innerHTML = parts.join('<span class="sr-sum-dot"> · </span>');
    }

    // Enable/disable submit — a 0s answer must still be loggable: requiring
    // timeSpent > 0 left the button dead for instant answers.
    // Friction tags are OPTIONAL [AUDIT P1-7]: demanding ≥1 tag forced users
    // to invent a "friction type" even for flawless instant solves (~100+
    // taps per 15-card queue), the classic reason SR systems get abandoned.
    // Untagged logs flow into the report engine's untagged bucket, which
    // already exists; result + autonomy remain required (they drive SM-2).
    const canSubmit = _drawerState.result && _drawerState.autonomy;
    const btn = document.getElementById('sr-submit-btn');
    if (btn) btn.disabled = !canSubmit;
    const nextBtn = document.getElementById('sr-submit-next-btn');
    if (nextBtn) nextBtn.disabled = !canSubmit;
}

// ── Submit Practice Log ────────────────────────────────────────────────────

export function submitPracticeLog(opts) {
    const qId = _drawerState.qId;
    if (!qId) return;

    // Guard the id compare: `find` runs the predicate on EVERY row, so a
    // single bank entry with `id: null` threw here before any match could be
    // considered — killing the whole log commit (0 history logs, drawer stuck
    // open with the result already locked). Same shape as _findQByHandlerId.
    const q = AppState.questionBank.find(item => item.id != null && String(item.id) === String(qId));
    if (!q) return;

    // Bounty drawer disarm: _armBountySession (app.js) started a 1s timeout
    // that fires evaluateBountyOutcome(false) on expiry. A drawer solve must
    // own the outcome instead — otherwise the timeout fires after the win and
    // overwrites it with a lock + tax (or double-counts changeCount via both
    // the modal and drawer paths). Clear the timer and latch the submitted
    // flag now so the timeout handler is a no-op even if already queued.
    const _bountyQ = (typeof window !== 'undefined' && window._bountyQuestion) || null;
    const _isBountyDrawer = !!(AppState.bountyMode && _bountyQ && _bountyQ.id != null && String(_bountyQ.id) === String(qId));
    if (_isBountyDrawer) {
        try {
            if (AppState.practiceTimer) { clearInterval(AppState.practiceTimer); AppState.practiceTimer = null; }
            if (Array.isArray(AppState.practiceSubmittedFlags)) AppState.practiceSubmittedFlags[0] = true;
        } catch (_) { /* bounty disarm never blocks the log */ }
    }

    const timeSpent = _drawerState.timeSpentMins > 0 ? _drawerState.timeSpentMins : _drawerState.stopwatchSeconds / 60;

    // ── Undo the Elo-bridge EF nudge so computeSR sees the PRE-solve EF.
    // The Elo engine (app.js calculateEloMigration) flatly nudges easeFactor
    // (+0.15 / −0.2) at the moment of truth; computeSR then read that nudged
    // value as `currentEF` and applied SM-2's own q-driven move on top. One
    // logical review produced TWO ease-factor changes. The pre-solve EF is
    // restored for the duration of this commit (computeSR's own output is
    // clamped to the same [1.3, 3.0] band the nudge uses), so the persisted
    // EF is exactly SM-2's answer for this solve.
    // Delta-guarded: restore ONLY when the live value matches the known nudge
    // (pre+0.15 / pre−0.2 with the same clamp). A blind `!==` restore would
    // clobber a mid-drawer cloud/tab merge that moved EF underneath us.
    const _preSolveEF = Number.isFinite(_drawerState.preSolveEF) ? _drawerState.preSolveEF : Number(q.easeFactor);
    const _bridgedEF = Number(q.easeFactor);
    let _efWasNudged = false;
    if (Number.isFinite(_preSolveEF) && Number.isFinite(_bridgedEF) && _preSolveEF !== _bridgedEF) {
        const _up = Math.min(3.0, _preSolveEF + 0.15);
        const _down = Math.max(1.3, _preSolveEF - 0.2);
        if (Math.abs(_bridgedEF - _up) < 1e-9 || Math.abs(_bridgedEF - _down) < 1e-9) _efWasNudged = true;
    }
    if (_efWasNudged) q.easeFactor = _preSolveEF;

    // ── Cognitive Cortex v3: the PRE-commit memory state, captured at drawer
    // open (before the Elo bridge + kernel wrote stability and
    // lastReviewedAt). daysOverdue / age-at-solve / rBefore / sBefore all come
    // from here. A null snapshot means the capture threw; commitCortexReview
    // treats that as "no telemetry" rather than inventing a post-solve one. ──
    const _cortexSnap = _drawerState.cortexSnapshot || null;
    const _vaultFirstReview = !Array.isArray(q.historyLogs) || q.historyLogs.length === 0;

    // ── Lock the first-attempt result BEFORE pushing the new historyLog.
    // Accuracy only counts the FIRST attempt of each question, so re-solving
    // from the error matrix must NOT change it. We set firstAttemptResult only
    // when there are no prior historyLogs AND no existing firstAttemptResult
    // (i.e. this is truly the first time the question is being practiced).
    if (!q.firstAttemptResult && (!Array.isArray(q.historyLogs) || q.historyLogs.length === 0)) {
        q.firstAttemptResult = _drawerState.result;
    }

    const srResult = computeSR(q, {
        result: _drawerState.result,
        autonomy: _drawerState.autonomy,
        frictionTypes: [..._drawerState.frictionTypes],
        timeSpentMins: Math.round(timeSpent * 10) / 10,
    });

    // ── Unified FSRS-5/6 + Cognitive Cortex v4 commit ──
    // Replace the preliminary Elo-bridge proxy memory write with ONE
    // authoritative FSRS-5/6 update that incorporates the user's real honest
    // autonomy + friction severity + timeSpent signal. Legacy SM-2 output is
    // kept only as a fallback and for backward-compatible easeFactor telemetry.
    const _preInterval = Number.isFinite(Number(q.currentInterval)) ? Number(q.currentInterval) : 0;
    const _nowMs = Date.now();
    const _isCorrect = _drawerState.result === 'correct';

    // Baseline fallback (legacy easeFactor telemetry preserved)
    q.currentInterval = srResult.newInterval;
    q.easeFactor = srResult.newEaseFactor;
    q.nextReviewAt = srResult.nextReviewAt;
    q.isMastered = srResult.isMastered;

    let _cortexSummary = null;
    try {
        if (_drawerState.preSolveMemory) {
            const pm = _drawerState.preSolveMemory;
            if (pm.stability === undefined) delete q.stability; else q.stability = pm.stability;
            if (pm.difficultyD === undefined) delete q.difficultyD; else q.difficultyD = pm.difficultyD;
            if (pm.reps === undefined) delete q.reps; else q.reps = pm.reps;
            if (pm.lapses === undefined) delete q.lapses; else q.lapses = pm.lapses;
            if (pm.lastReviewedAt === undefined) delete q.lastReviewedAt; else q.lastReviewedAt = pm.lastReviewedAt;
        }
        updateMemoryOnReview(q, {
            correct: _isCorrect,
            performanceQ: srResult.performanceQ,
            frictionWeight: srResult.frictionWeight,
            nowMs: _nowMs,
        });
        _cortexSummary = commitCortexReview(q, _cortexSnap, {
            correct: _isCorrect,
            vaultFirst: _vaultFirstReview,
        }, _nowMs);
        const _sched = scheduleNextReview(q, {
            nowMs: _nowMs,
            examDateMs: _examDateMsSafe(),
            chapterWeight: _cortexCtxChapterWeight,
            dailyLoadMap: _buildVaultLoadMap(_nowMs),
            fuzz: _isCorrect,
            clampToExam: _isCorrect,
        });
        if (typeof _sched === 'string') {
            let _days = Math.max(0, (new Date(_sched).getTime() - _nowMs) / 86400000);
            if (!_isCorrect) {
                // On a lapse, ensure relearning horizon never expands past prior interval
                const lapseCap = _preInterval > 0 ? Math.max(1, Math.min(3, _preInterval * 0.5)) : 1.5;
                _days = Math.min(_days, lapseCap);
            }
            if (Number.isFinite(_days)) {
                q.currentInterval = _days;
                q.nextReviewAt = new Date(_nowMs + _days * 86400000).toISOString();
                q.isMastered = _days >= 30 && (Number(q.difficultyD) || 5) <= 6.5 && _isCorrect;
            }
        }
    } catch (_) { /* SM-2 baseline already on the question — safe fallback */ }

    // Append history log entry
    if (!Array.isArray(q.historyLogs)) q.historyLogs = [];
    q.historyLogs.push({
        id: 'log-' + Date.now(),
        timestamp: new Date().toISOString(),
        result: _drawerState.result,
        autonomy: _drawerState.autonomy,
        frictionTypes: JSON.stringify(_drawerState.frictionTypes),
        timeSpentMins: Math.round(timeSpent * 10) / 10,
        performanceQ: srResult.performanceQ,
        newInterval: Math.round((Number(q.currentInterval) || 0) * 100) / 100,
        newEaseFactor: srResult.newEaseFactor,
        // Calibration layer — pre-reveal confidence for this attempt.
        confidence: _drawerState.confidence || null,
        // ── Cognitive Cortex v4 attempt telemetry ──
        ageAtSolveDays: _cortexSnap ? _r1(_cortexSnap.ageAtSolveDays) : null,
        dueAtMs: _cortexSnap ? _cortexSnap.dueMs : null,
        daysOverdue: _cortexSnap ? _r1(_cortexSnap.daysOverdue) : null,
        rBefore: _cortexSnap ? Math.round(_cortexSnap.rBefore * 1000) / 1000 : null,
        sBefore: _cortexSnap ? Math.round(_cortexSnap.sBefore * 100) / 100 : null,
        sAfter: Number.isFinite(Number(q.stability)) ? Math.round(Number(q.stability) * 100) / 100 : null,
        dAfter: Number.isFinite(Number(q.difficultyD)) ? Math.round(Number(q.difficultyD) * 100) / 100 : null,
        ageClass: _cortexSummary ? _cortexSummary.ageClass : null,
        spacingCredit: _cortexSummary ? Math.round(_cortexSummary.spacingCredit * 1000) / 1000 : 0,
    });

    // ── Bound text-bloat: keep only the 30 most recent logs per question.
    // The UI renders the last 5 attempt dots / reversed list, so nothing
    // visible is lost while storage stays capped. ──
    if (q.historyLogs.length > 30) q.historyLogs = q.historyLogs.slice(-30);

    // ── lastReviewedAt: the kernel's own clock. ──
    // cortex.js effectiveStability() falls back to lastReviewedAt → createdAt
    // → epoch when q.lastReviewedAt is missing; without this stamp every vault
    // solve looked "never reviewed", so the age-at-solve priors and every
    // recency ordering keyed off a 1970 timestamp.
    q.lastReviewedAt = new Date().toISOString();

    // ── srUpdatedAt: per-question SR revision clock (epoch ms). ──
    // Cloud pull + sibling-tab adoption merge on this stamp, so a question
    // solved on device A today can never be overwritten by device B's stale
    // snapshot, and an idle tab's stale bank can never clobber a sibling
    // tab's fresh solve. Stamp only after every SR write above landed.
    q.srUpdatedAt = Date.now();

    // ── Every COUNTER write in this function uses the STRICT subject key.
    // normSubjKey()'s 'physics' catch-all silently credited a custom/foreign
    // subject to physics; a counter must be skipped, not misattributed. ──
    const subjKey = normSubjKeyStrict(q.subject);

    // ── Incremental nav counter: a correct SR commit bumps the CK engine's
    // "fixed today" ring in O(1) instead of it rescaming every log on the
    // next 1s tick. No-op if the CK engine isn't present — and skipped
    // entirely for a non-canonical subject, which used to be handed over RAW
    // while every neighbouring counter got the normalized key. ──
    try {
        if (_drawerState.result === 'correct' && subjKey &&
            typeof window.__ckBumpTodayFix === 'function') {
            window.__ckBumpTodayFix(subjKey);
        }
    } catch (_) {}

    // NOTE: the SR state (currentInterval / easeFactor / nextReviewAt /
    // isMastered) is written from srResult ABOVE, before the cortex block —
    // deliberately not re-assigned here, because that later write silently
    // discarded the cortex scheduler's target-retention schedule.
    //
    // ❌ q.errorReason is NOT derived from friction pills, and must not be.
    // It has exactly two owners: the error-reason modal (app.js
    // confirmErrorLog — an explicit user classification) and the manual Log
    // form. The old dominant-friction remap here was a third writer and was
    // wrong four ways at once: PERFECT ("Perfect Execution" — a flawless
    // solve) mapped to 'calculation'; the weight sort ran ASCENDING so [0]
    // was the LEAST severe pill, not the most; it had no `result` guard so it
    // fired on CORRECT solves too; and it silently overwrote the
    // classification the user had just chosen. APPROACH ("Application /
    // Approach Blank" — not knowing how to start) mapped to 'misread', which
    // makes report.js advise underlining qualifiers for a student who never
    // misread anything. Friction pills are solve telemetry that already feed
    // computeSR, the cortex and the report engine; two sources of truth
    // fighting over one field IS the bug, so the block is removed rather than
    // re-sorted. Do not re-add it.

    // ✅ FIXED: Restored legacy status fields & balanced structural brackets
    // Bounty drawer: the bounty state machine (evaluateBountyOutcome) owns the
    // counters/ledger/directive unit for this solve — running both would
    // double-count changeCount and stack a fix unit on top of bounty's solve.
    // The drawer still owns status + schedule + history below.
    if (_drawerState.result === 'correct' && q.status !== 'solved') {
        q.status = 'solved';
        if (subjKey && !_isBountyDrawer) {
            changeCount(subjKey, 1);   // canonical key — NaN guard
            // Ledger of what THIS question put into the global counters, so
            // removeErrorLog can hand it back instead of leaving the user's
            // solved ring inflated forever.
            q._solvedCredit = (Number(q._solvedCredit) || 0) + 1;
        }
    } else if (_drawerState.result === 'incorrect') {
        q.status = 'error';
        // Reverse the ledger produced by an earlier CORRECT solve of this
        // same question: the user has just failed it, so it is no longer a
        // solved count. Without this the status flipped to 'error' while
        // solved[subject] stayed inflated, and removeErrorLog then subtracted
        // the credit a second time during the purge — over-reversing.
        if (subjKey) {
            const credit = Number(q._solvedCredit) || 0;
            if (credit > 0) {
                changeCount(subjKey, -credit);
                q._solvedCredit = 0;
            }
        }
    }

    // Feed KLSR Heartbeat equally for verified Vault fixes and honest dissections.
    try {
        if (window.Heartbeat) {
            const activeSecs = _drawerState.frozenActiveSeconds != null
                ? _drawerState.frozenActiveSeconds
                : (_drawerState.activeSeconds || 0);
            if (_drawerState.result === 'incorrect' && typeof window.Heartbeat.recordFastWrongAttempt === 'function') {
                window.Heartbeat.recordFastWrongAttempt(q, activeSecs);
            }
            if (typeof window.Heartbeat.recordProblemUnit === 'function') {
                const hbRes = window.Heartbeat.recordProblemUnit(q, _drawerState.result === 'correct' ? 'solve' : 'dissection', {
                    wasAlreadySolved: _drawerState.preSolveStatus === 'solved' || Boolean(q._hbEverSolved),
                    isDue: Boolean(_drawerState.preSolveDue),
                    reason: q.errorReason,
                    note: q.dissectionNote,
                    activeSecs,
                    fromVaultDrawer: true,
                });
                if (hbRes && hbRes.antiExploitReason && typeof window.__jmaxAppToast === 'function') {
                    if (hbRes.antiExploitReason === 'blitz-floor') {
                        window.__jmaxAppToast(`⚡ Too fast (${activeSecs}s) for Heartbeat credit — slow down.`);
                    } else if (hbRes.antiExploitReason === 'vault-immature') {
                        window.__jmaxAppToast('⏳ Manual Vault entries need ≥12h maturation before paying solve credit.');
                    } else if (hbRes.antiExploitReason === 'blitz-fail-dissect') {
                        window.__jmaxAppToast('⚡ Same-day sub-floor blitz fail cannot be dissected for credit today.');
                    }
                }
            }
        }
    } catch (_) {}

    // ── Cognitive Cortex v3: commit the tag draft edited in the drawer.
    // Commits ONLY when the user actually changed the draft, and never drops
    // tags the editor never showed: _drawerTags() seeds the draft with
    // q.tags.slice(0, 6), so the old blind `q.tags = clean` destroyed
    // everything past index 6 and everything over 40 chars on EVERY log —
    // with no user interaction at all (the Array.isArray guard is always
    // true, so the "only runs when the user touched the editor" claim was
    // false). ──
    try {
        const draft = _drawerState.tagDraft;
        if (Array.isArray(draft)) {
            const existing = Array.isArray(q.tags) ? q.tags.map(String) : [];
            const seed = existing.slice(0, 6);
            const touched = draft.length !== seed.length ||
                draft.some((t, i) => String(t) !== seed[i]);
            if (touched) {
                const seen = new Set();
                const clean = [];
                const add = (val, cap) => {
                    const norm = normalizeTag(val);
                    if (!norm || seen.has(norm)) return;
                    seen.add(norm);
                    const s = String(val).trim();
                    clean.push(cap ? s.slice(0, 40) : s);
                };
                for (const raw of draft) add(raw, true);
                // Tags beyond the 6-chip window were never displayed, so they
                // cannot have been removed — carry them over verbatim.
                for (const raw of existing.slice(6)) add(raw, false);
                q.tags = clean;
                // Tags land AFTER the srUpdatedAt stamp above, so re-stamp when
                // the draft actually changed — otherwise the merge clock does
                // not cover the final row state.
                q.srUpdatedAt = Date.now();
            }
        }
    } catch (_) { /* tag persistence must never block the log */ }
    _bumpBankRev();

    // 🎮 Gamification effects (red flash / sounds / streak) and 🧠 Elo
    // migration now fire at the moment of truth in _applyResult() — i.e. when
    // the user clicks "Confirm Answer" / "Yes, correct" / "No, incorrect" —
    // so the feedback (colour flash, sound, +/- Elo chip in the header) shows
    // immediately, exactly like the standard question-practice modal. The
    // frozen time + eloResult are stashed on _drawerState and reused here.

    const secondsToInject = Math.round(timeSpent * 60);
    // ⚡ Pomodoro / countdown overlap guard — the practice-modal path this
    // mirrors (app.js _injectPracticeTimeIntoStudySecs) explicitly guards
    // "to avoid double counting". Without the same guard a student running a
    // Pomodoro and then drilling the Vault in the same tab had every vault
    // minute counted twice: once live by pomodoro.js and once again here.
    const pomoActive = document.body.classList.contains('pomo-active') ||
        document.body.classList.contains('timer-running') ||
        (typeof window._pomoRunning === 'boolean' && window._pomoRunning);
    if (secondsToInject > 0 && subjKey && !pomoActive) {
        // studySecs is keyed by the canonical subject. normSubjKeyStrict()
        // covers trim/lowercase plus the math aliases AND returns null for a
        // non-canonical subject, so a foreign subject can never be filed
        // under a neighbouring bucket (the local alias table this replaced
        // had no such notion — it happily keyed studySecs['biology']).
        if (subjKey in studySecs) {
            studySecs[subjKey] += secondsToInject;
            q._studySecsCredit = (Number(q._studySecsCredit) || 0) + secondsToInject;
            if (typeof window.updateStudyTimeHeader === 'function') {
                window.updateStudyTimeHeader();
            }
        }
    }

    // Autonomy honesty clawback — the Elo delta fired at the moment of truth,
    // BEFORE the user tagged their autonomy level. Reading the solution is not
    // retrieval practice, and a hint is not independence: reclaim the credit
    // gap now (helper lives in app.js next to the engine; no-op when the solve
    // earned nothing or autonomy was independent).
    try {
        if (typeof window._applyAutonomyClawback === 'function') {
            window._applyAutonomyClawback(q, _drawerState.eloResult, _drawerState.autonomy);
            _drawerState.confidence = null;   // consumed — never leaks to next log
        }
    } catch (_) { /* honesty adjustment must never block the log */ }

    // ── Mario recap: one entry per logged Vault card (skipped for Bounty, as in the Arena) ──
    if (!AppState.bountyMode) {
        try {
            const _secs = Math.max(0, Math.round((_drawerState.frozenTimeMins || timeSpent || 0) * 60));
            SessionRecap.record(q, {
                correct: _drawerState.result === 'correct',
                secs: _secs,
                targetSecs: Math.round((_drawerState.targetTimeMins || 5) * 60),
            });
        } catch (_) { /* recap must never block the log */ }
    }

    const _fmtIvl = (d) => {
        if (!Number.isFinite(d) || d <= 0) return 'now';
        if (d < 1) return Math.max(1, Math.round(d * 24)) + 'h';
        return (Math.round(d * 10) / 10) + 'd';
    };
    let _postRecallStr = '';
    try {
        const _rPost = currentRetrievability(q);
        if (Number.isFinite(_rPost)) _postRecallStr = ' · Recall ' + Math.round(_rPost * 100) + '%';
    } catch (_) {}
    const _receiptToast = (_drawerState.result === 'correct' ? '✓ Logged' : '↻ Reset')
        + ' · Next: ' + _fmtIvl(_preInterval) + ' → ' + _fmtIvl(Number(q.currentInterval) || 0)
        + _postRecallStr
        + (q.isMastered ? ' · 👑 Mastered' : '');

    // The bridge snapshot is CONSUMED: this log records the historyLog, the
    // schedule and the merge clock that the moment-of-truth write needed.
    // closePracticeDrawer must not roll it back. Capture the bounty verdict
    // first — closePracticeDrawer resets _drawerState.
    const _bountyVerdict = _drawerState.result === 'correct';
    _drawerState.preBridgeSnapshot = null;
    saveAllAsync().catch(console.error);
    if (!opts?.keepOpenForNext) {
        closePracticeDrawer();
    }
    if (typeof window !== 'undefined' && typeof window.__jmaxAppToast === 'function') {
        try { window.__jmaxAppToast(_receiptToast); } catch (_) {}
    }
    // Check if today's Daily Fix Queue was just 100% cleared — celebrate once per day.
    // Read ONLY an already-locked snapshot so background logs never prematurely lock Layer 2 queue IDs.
    try {
        const _todayQ = _todayKey();
        if (_dailyQueueCelebratedDate !== _todayQ) {
            let _snapIds = null;
            if (_dailyQueueSnapshot.date === _todayQ && Array.isArray(_dailyQueueSnapshot.ids)) {
                _snapIds = _dailyQueueSnapshot.ids;
            } else if (typeof localStorage !== 'undefined') {
                try {
                    const _rawSnap = localStorage.getItem(DAILY_QUEUE_LS_KEY);
                    if (_rawSnap) {
                        const _parsedSnap = JSON.parse(_rawSnap);
                        if (_parsedSnap && _parsedSnap.date === _todayQ && Array.isArray(_parsedSnap.ids)) {
                            _snapIds = _parsedSnap.ids;
                        }
                    }
                } catch (_) {}
            }
            if (Array.isArray(_snapIds) && _snapIds.length > 0) {
                const _byId = _bankByIdMap();
                const _targets = _snapIds.map(id => _byId.get(String(id))).filter(Boolean);
                if (_targets.length > 0 && _targets.every(_isCompletedToday)) {
                    _dailyQueueCelebratedDate = _todayQ;
                    if (typeof window !== 'undefined') {
                        if (typeof window.__jmaxAppToast === 'function') {
                            window.__jmaxAppToast('👑 Daily Core Queue cleared! Every fix stabilized today.');
                        }
                        if (typeof window.playSuperSound === 'function') window.playSuperSound();
                        if (typeof window.burstEmojis === 'function') {
                            window.burstEmojis(window.innerWidth / 2, window.innerHeight * 0.35, 36,
                                ['👑', '🔥', '✨', '⚡', '🎯', '💯'], 1.5);
                        }
                    }
                }
            }
        }
    } catch (_) {}
    // Bounty drawer convergence: the SR drawer wrote the schedule above, so
    // the bounty state machine still owns the win/loss bookkeeping. Without
    // this the bounty stayed live after a drawer solve (no payoff, no lock).
    if (_isBountyDrawer) {
        try {
            if (typeof window !== 'undefined' && typeof window.evaluateBountyOutcome === 'function') {
                window.evaluateBountyOutcome(_bountyVerdict);
            }
        } catch (_) { /* bounty bookkeeping never blocks the log */ }
    }

    // ── Staggered deferred UI rebuild ──────────────────────────────────────
    // The drawer-close transition, the green/red flash overlay, the streak
    // canvas flame, and the Elo chip injection all need compositor frames to
    // animate smoothly. Running renderErrorMatrixFromBank (N-card innerHTML
    // wipe), filterErrors (forced layout reads), renderErrorResolutionDashboard
    // (SVG sparkline rebuild), updateUI (full HUD recompute), and
    // renderEloMatrix (MMR grid rebuild) ALL in
    // one synchronous frame hijacks the main thread for 80-200ms on mobile
    // WebKit, dropping the close-transition + flash frames.
    //
    // Instead: a double-rAF lets the drawer-close animation's first frames
    // commit on the compositor, then _staggeredChain runs each heavy rebuild
    // in its own macrotask with one rAF yield between them so the compositor
    // gets a clean paint window in every gap.
    //
    // ✅ Each stage is still unconditionally invoked so the dashboard reflects
    // the just-injected study time + migrated Elo the instant the drawer
    // finishes closing.
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            _staggeredChain([
                () => renderErrorMatrixFromBank(),
                () => {
                    filterErrors();
                    renderErrorResolutionDashboard();
                },
                () => {
                    // updateUI() already calls renderEloMatrix() internally, but
                    // we re-run it explicitly so the subject monitors + deficit
                    // lockdown overlay reflect the just-migrated state even if
                    // updateUI short-circuited on a stale DOM cache.
                    if (typeof window.renderEloMatrix === 'function') {
                        try { window.renderEloMatrix(); } catch (_) { /* never block */ }
                    }
                },
            ]);
            // (Tier transition celebration + Elo chip injection now happen
            //  in _applyResult() at the moment of truth — nothing to do here.)
        });
    });
}

// ── Delete ──────────────────────────────────────────────────────────────────

/**
 * Hand back everything a deleted question put into app-wide state.
 *
 * removeErrorLog used to drop the row and reverse NOTHING: `solved[subject]`
 * stayed inflated, `studySecs` kept the seconds this question deposited, and
 * `_dailyQueueSnapshot.ids` (plus its `jeemax_daily_queue_snapshot`
 * localStorage mirror) kept naming a question that can never be served again —
 * silently shrinking the queue's "N/M done" denominator mid-day.
 *
 * submitPracticeLog ledgers each global write it makes (`_solvedCredit`,
 * `_studySecsCredit`) precisely so this reversal can be exact rather than a
 * guess. Questions logged before the ledger existed contribute nothing to
 * reverse here, which is the honest answer: we cannot know what they banked.
 */
export function _purgeDeletedQuestion(target, targetId) {
    const key = normSubjKeyStrict(target.subject);
    const solvedCredits = Math.max(0, Number(target._solvedCredit) || 0);
    const secsCredits = Math.max(0, Number(target._studySecsCredit) || 0);

    if (key && solvedCredits > 0) changeCount(key, -solvedCredits);
    if (key && secsCredits > 0 && (key in studySecs)) {
        studySecs[key] = Math.max(0, studySecs[key] - secsCredits);
        if (typeof window.updateStudyTimeHeader === 'function') {
            window.updateStudyTimeHeader();
        }
    }

    // Queue snapshot: in-memory first, then the localStorage mirror, so a
    // reload cannot resurrect the dead id. Compare as strings — callers pass
    // raw numeric ids (Date.now()+i fallback) while snapshots hold strings.
    const _targetStr = String(targetId);
    if (Array.isArray(_dailyQueueSnapshot.ids)) {
        _dailyQueueSnapshot.ids = _dailyQueueSnapshot.ids.filter(id => String(id) !== _targetStr);
    }
    if (typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem(DAILY_QUEUE_LS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && Array.isArray(parsed.ids)) {
                    parsed.ids = parsed.ids.filter(id => String(id) !== _targetStr);
                    localStorage.setItem(DAILY_QUEUE_LS_KEY, JSON.stringify(parsed));
                }
            }
        } catch (_) { /* corrupt mirror — the in-memory purge above still stands */ }
    }
}

export function removeErrorLog(id) {
    if (confirm("Confirm deletion of this friction point and all its attempt history?")) {
        // Accept percent-encoded (_jsId) or raw ids — see _findQByHandlerId.
        let target = _findQByHandlerId(id);
        if (!target) return;
        const targetId = String(target.id);
        _purgeDeletedQuestion(target, targetId);
        AppState.questionBank = AppState.questionBank.filter(q => q.id == null || String(q.id) !== targetId);
        id = targetId;
        // Tombstone the id so a stale cloud snapshot can never resurrect it.
        recordCloudTombstone(id).catch(console.error);
        _bumpBankRev();
        saveAllAsync().catch(console.error);
        closePracticeDrawer();
        // Defer heavy DOM rebuilds — staggered so the close animation + any
        // pending compositor frames get clean paint windows between each
        // layout-heavy rebuild (matrix cards, filter pass, dashboard SVG).
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                _staggeredChain([
                    () => renderErrorMatrixFromBank(),
                    () => {
                        filterErrors();
                        renderErrorResolutionDashboard();
                    },
                    () => { try { renderChapterDecayGrid(); } catch (_) {} },
                ]);
            });
        });
    }
}

// ── Filter ──────────────────────────────────────────────────────────────────

export function filterErrors() {
    if (_dailyQueueActive) {
        _renderDailyQueueCards();
        // The board is not on screen, so #matrix-meta must describe the QUEUE
        // — leaving the board's "N of M shown / ✕ Clear filters" line up meant
        // the header described cards the user could not see. The queue's own
        // empty state replaces the filter no-match node.
        _updateDailyQueueMeta();
        return;
    }

    const typeFilter = document.getElementById('filter-type') ? document.getElementById('filter-type').value : 'all';
    const statusFilter = document.getElementById('filter-status') ? document.getElementById('filter-status').value : 'all';
    const textFilter = document.getElementById('filter-tag') ? document.getElementById('filter-tag').value.toLowerCase().trim() : '';
    const chapFilter = document.getElementById('filter-chapter') ? document.getElementById('filter-chapter').value.toLowerCase().trim() : '';

    const blocks = document.querySelectorAll('#error-list-container .error-block');
    let visible = 0;
    let dueNow = 0;
    const shownByStatus = Object.create(null); // sr-status -> visible count (list/grid)
    const shownByChapter = Object.create(null); // chapKey -> { visible, due }

    blocks.forEach(block => {
        const bType = block.getAttribute('data-type');
        const bSrStatus = block.getAttribute('data-sr-status');
        const bSubj = block.getAttribute('data-subject');
        const bChapKey = block.getAttribute('data-chapter-key') || '';
        const haystack = (block.getAttribute('data-search-haystack') || '').toLowerCase();

        let textMatch = true;
        if (textFilter) {
            if (haystack) {
                textMatch = haystack.includes(textFilter);
            } else {
                const chapEl = block.querySelector('.error-chapter');
                const bChapter = chapEl ? chapEl.textContent.toLowerCase() : '';
                const tagEl = block.querySelector('.error-tag');
                const bTag = tagEl ? tagEl.textContent.toLowerCase() : '';
                textMatch = bChapter.includes(textFilter) || bTag.includes(textFilter);
            }
        }

        const typeMatch = (typeFilter === 'all' || typeFilter === bType);
        const subjMatch = (_normSubj(bSubj) === _normSubj(AppState.currentErrorSubject));
        const chapMatch = (!chapFilter || bChapKey === chapFilter);

        let statusMatch = true;
        if (statusFilter === 'ready')     statusMatch = bSrStatus === 'ready';
        else if (statusFilter === 'due_soon')   statusMatch = bSrStatus === 'due_soon';
        else if (statusFilter === 'scheduled')  statusMatch = bSrStatus === 'scheduled';
        else if (statusFilter === 'mastered')   statusMatch = bSrStatus === 'mastered';

        if (typeMatch && statusMatch && subjMatch && chapMatch && textMatch) {
            block.classList.remove('hidden');
            visible++;
            shownByStatus[bSrStatus] = (shownByStatus[bSrStatus] || 0) + 1;
            if (bSrStatus === 'ready') dueNow++;
            if (bChapKey) {
                const c = shownByChapter[bChapKey] || (shownByChapter[bChapKey] = { visible: 0, due: 0 });
                c.visible++;
                if (bSrStatus === 'ready') c.due++;
            }
        } else {
            block.classList.add('hidden');
        }
    });

    _updateMatrixMeta(visible, blocks.length, { typeFilter, statusFilter, textFilter, chapFilter }, dueNow);

    // Update Chapter Section Headers in Grouped Mode
    document.querySelectorAll('#error-list-container .vault-chap-group').forEach(group => {
        const ck = group.getAttribute('data-chapter-key') || '';
        const tally = shownByChapter[ck] || { visible: 0, due: 0 };
        group.hidden = tally.visible === 0;
        const cntEl = group.querySelector('.vch-count');
        if (cntEl) cntEl.textContent = String(tally.visible);
        const dueEl = group.querySelector('.vch-due');
        if (dueEl) {
            dueEl.textContent = tally.due > 0 ? `${tally.due} DUE` : '';
            dueEl.hidden = tally.due === 0;
        }
        if ((chapFilter && ck === chapFilter) || textFilter) {
            if (tally.visible > 0) {
                group.classList.remove('is-collapsed');
                const tBtn = group.querySelector('.vault-chap-toggle');
                if (tBtn) tBtn.setAttribute('aria-expanded', 'true');
            }
        }
    });

    // Section headers mirror their members in Flat Urgency List / Grid mode
    document.querySelectorAll('#error-list-container .em-group-head').forEach(head => {
        const st = head.getAttribute('data-group-status');
        const shown = shownByStatus[st] || 0;
        head.hidden = shown === 0;
        const cnt = head.querySelector('.emg-count');
        if (cnt) cnt.textContent = String(shown);
    });

    // If keyboard focus fell onto a hidden card, drop focus cleanly
    if (_kbFocusedQId) {
        const focusedStillVisible = _getFocusableVaultBlocks().some(el => el.getAttribute('data-qid') === String(_kbFocusedQId));
        if (!focusedStillVisible) _clearKbFocus();
    }
}

// ── Live result feedback ("how many / what's due / how to reset") ──────────
function _updateMatrixMeta(visible, total) {
    const meta = document.getElementById('matrix-meta');
    if (meta) {
        meta.hidden = true;
        meta.innerHTML = '';
    }
    if (total === 0) {
        _toggleNoMatchNode(false);
        return;
    }
    _toggleNoMatchNode(visible === 0);
}

// Queue mode has its own meta line: the board's "N of M shown / ✕ Clear
// filters" description is meaningless while the queue owns the container (and
// its Clear button would have done nothing — filterErrors() short-circuits).
function _updateDailyQueueMeta() {
    const meta = document.getElementById('matrix-meta');
    if (!meta) return;
    _toggleNoMatchNode(false);   // the queue renders its own empty state
    const targets = _getDailyQueueSnapshot()
        .map(id => (id == null ? null : (_bankByIdMap().get(String(id)) || null)))
        .filter(Boolean);
    if (targets.length === 0) { meta.hidden = true; meta.innerHTML = ''; return; }
    const done = targets.filter(_isCompletedToday).length;
    meta.hidden = false;
    meta.innerHTML =
        '<span class="matrix-meta-count"><b>' + done + '</b>&nbsp;of ' + targets.length + ' done</span>' +
        '<span class="matrix-meta-due">·&nbsp;<b>' + (targets.length - done) + '</b>&nbsp;left today</span>';
}

/** Bank lookup that tolerates rows with a null id (see submitPracticeLog). */
function _bankQuestionById(id) {
    if (id == null) return null;
    const s = String(id);
    return AppState.questionBank.find(q => q.id != null && String(q.id) === s) || null;
}

/**
 * id→question Map for lookups over MANY ids (queue renders, lazy loaders).
 * First-wins insertion matches `_bankQuestionById`'s Array.find semantics;
 * building it once turns bank×queue string scans into O(1) hits.
 */
function _bankByIdMap() {
    const m = new Map();
    for (const q of AppState.questionBank) {
        if (!q || q.id == null) continue;
        const k = String(q.id);
        if (!m.has(k)) m.set(k, q);
    }
    return m;
}

// Zero matches → inject a "way back" card instead of silent blank space.
function _toggleNoMatchNode(show) {
    const c = document.getElementById('error-list-container');
    if (!c) return;
    let node = document.getElementById('em-nomatch');
    if (show) {
        if (!node) {
            node = document.createElement('div');
            node.id = 'em-nomatch';
            c.appendChild(node);
        }
        node.className = 'em-empty em-empty--filter';
        node.innerHTML =
            '<div class="em-empty-icon" aria-hidden="true"><svg class="g"><use href="#g-target"></use></svg></div>' +
            '<div class="em-empty-title">Nothing matches those filters</div>' +
            '<div class="em-empty-desc">Every card is hidden by the current status / type / search combo.</div>' +
            '<div class="em-empty-actions"><button class="em-empty-secondary" onclick="clearMatrixFilters()" type="button">✕ Clear all filters</button></div>';
    } else if (node) {
        node.remove();
    }
}

// ==================== DAILY CORE QUEUE ====================

// Queue-mode counterpart to the board's filter dock. While the queue is up,
// filterErrors() returns before reading #filter-status / #filter-type /
// #filter-tag, so a stale carrier plus a fully enabled control was a dead
// control that still LOOKED live (and whose `.error-filters[data-active]`
// echo advertised a filter that was never applied). Reset the carriers to
// neutral and disable the controls rather than leave them silently inert; the
// queue's own progress line lives in #matrix-meta via _updateDailyQueueMeta.
function _setQueueFilterMode(on) {
    ['filter-status', 'filter-type'].forEach(id => {
        const carrier = document.getElementById(id);
        if (!carrier) return;
        if (on) carrier.value = 'all';
        carrier.disabled = !!on;
    });
    ['filter-tag', 'filter-chapter'].forEach(id => {
        const carrier = document.getElementById(id);
        if (!carrier) return;
        if (on) carrier.value = '';
        carrier.disabled = !!on;
    });
    const search = document.getElementById('matrix-search-input');
    if (search) {
        if (on) search.value = '';
        search.disabled = !!on;
    }
    const clearBtn = document.getElementById('matrix-search-clear');
    if (clearBtn) clearBtn.hidden = true;
    document.querySelectorAll('.error-filters .matrix-pill[data-emf-value]').forEach(p => {
        p.disabled = !!on;
        p.classList.toggle('active', p.getAttribute('data-emf-value') === 'all');
    });
    const vtBtn = document.getElementById('vault-view-toggle-btn');
    if (vtBtn) vtBtn.disabled = !!on;
    if (on && typeof window.syncDockedEcho === 'function') {
        try { window.syncDockedEcho(); } catch (_) {}
    }
}

function _showDailyQueue() {
    const btn = document.getElementById('daily-queue-btn');
    const title = document.getElementById('error-matrix-title');
    const badge = document.getElementById('daily-queue-badge');
    if (btn) {
        btn.classList.add('active');
        const lbl = btn.querySelector('.dq-btn-label');
        if (lbl) lbl.textContent = 'Exit Fix Queue';
    }
    const dueCountEl = document.getElementById('fix-queue-due-count');
    if (dueCountEl) dueCountEl.hidden = true;
    if (title) title.textContent = 'Daily Core Queue';
    _syncVaultSubjectUi(AppState.currentErrorSubject, true);
    if (badge) badge.style.display = 'inline-flex';
    const shell = document.querySelector('.vault-shell');
    if (shell) shell.classList.add('queue-active');
    const listEl = document.getElementById('error-list-container');
    if (listEl) {
        listEl.classList.add('is-daily-queue');
        listEl.classList.remove('vault-list--grid');
    }

    _setQueueFilterMode(true);
    _renderDailyQueueCards();
    _updateDailyQueueMeta();
}

function _hideDailyQueue() {
    const btn = document.getElementById('daily-queue-btn');
    const title = document.getElementById('error-matrix-title');
    const badge = document.getElementById('daily-queue-badge');
    if (btn) {
        btn.classList.remove('active');
        const lbl = btn.querySelector('.dq-btn-label');
        if (lbl) lbl.textContent = 'Start Fix Queue';
    }
    if (badge) badge.style.display = 'none';
    const shell = document.querySelector('.vault-shell');
    if (shell) shell.classList.remove('queue-active');
    const listEl = document.getElementById('error-list-container');
    if (listEl) listEl.classList.remove('is-daily-queue');
    _setQueueFilterMode(false);
    if (title) {
        const subj = AppState.currentErrorSubject;
        title.textContent = `${subj.charAt(0).toUpperCase() + subj.slice(1)} Matrix`;
    }
    _syncVaultSubjectUi(AppState.currentErrorSubject, false);
    renderErrorMatrixFromBank();
    filterErrors();
}

export function toggleDailyQueue() {
    _dailyQueueActive = !_dailyQueueActive;
    if (_dailyQueueActive) _showDailyQueue(); else _hideDailyQueue();
}

/** Force the queue ON (Daily Briefing landing) — never flips a stale toggle. */
export function activateDailyQueue() {
    if (_dailyQueueActive) return;
    _dailyQueueActive = true;
    _showDailyQueue();
}

/** Open the Vault drawer directly on the highest-priority pending Daily Queue card. */
export function startDailyFixQueue() {
    if (!_dailyQueueActive) activateDailyQueue();
    const byId = _bankByIdMap();
    const targets = _getDailyQueueSnapshot().map(id => (id == null ? null : (byId.get(String(id)) || null))).filter(Boolean);
    const nextQ = targets.find(q => !_isCompletedToday(q)) || targets[0];
    if (nextQ) openPracticeDrawer(nextQ.id);
}

function _getDailyQueueSnapshot() {
    const today = _todayKey();

    // ── Layer 0 — In-memory cache hit (already hydrated for today) ────────
    if (_dailyQueueSnapshot.date === today && Array.isArray(_dailyQueueSnapshot.ids)) {
        return _dailyQueueSnapshot.ids;
    }

    // ── Layer 1 — localStorage persistence hydration (cold-boot drift fix) ─
    // On a browser refresh the volatile in-memory snapshot is wiped, which
    // previously forced a fresh selection query and scrambled the queue mid-
    // day. Recover the locked-in ID list from localStorage so the queue stays
    // stable across page reloads within the same calendar day.
    if (typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem(DAILY_QUEUE_LS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed &&
                    parsed.date === today &&
                    Array.isArray(parsed.ids) &&
                    parsed.ids.every(id => typeof id === 'string')) {
                    _dailyQueueSnapshot = { date: parsed.date, ids: parsed.ids };
                    return _dailyQueueSnapshot.ids;
                }
            }
        } catch (err) {
            // Corrupt / unparsable payload — fall through to a fresh build.
            console.warn('[matrix] daily-queue snapshot parse failed, regenerating:', err);
        }
    }

    // ── Layer 2 — Fresh selection pipeline ────────────────────────────────
    // Gather every historical error block, then PIPE the array through the
    // SR engine's strict due-status validator BEFORE sorting/chunking. Only
    // items whose `getDueStatus(q).status === 'ready'` (i.e. actively overdue
    // RIGHT NOW) are eligible — this forcefully isolates the queue from
    // 'scheduled' / 'due_soon' leakage.
    const allErrors = AppState.questionBank.filter(q =>
        q.errorReason && (q.status === 'error' || q.status === 'solved' || q.status === 'wrong')
    );

    const readyErrors = allErrors.filter(q => {
        try {
            return getDueStatus(q).status === 'ready';
        } catch (err) {
            // Defensive: a malformed question must never crash the queue build.
            return false;
        }
    });

    const bySubject = { physics: [], maths: [], chemistry: [] };
    readyErrors.forEach(q => {
        // Canonical key (trim + alias map): a " Maths " question used to miss
        // the bucket here while matching everywhere else in the matrix.
        const subj = normSubjKey(q.subject);
        if (bySubject[subj]) bySubject[subj].push(q);
    });
    Object.keys(bySubject).forEach(subj => {
        // ── Cognitive Cortex v3 ordering ──
        // Composite priority field (urgency × overdue-stress × importance ×
        // tag-leak × neglect × contagion × fatigue-brake) replaces the flat
        // "weakest easeFactor first" rule. Falls back to the exact legacy
        // comparator if the cortex context fails to build — a brain hiccup
        // must never blank the queue.
        const ctx = _cortexCtx();
        if (ctx) {
            let subjLimit = DAILY_QUEUE_LIMITS[subj];
            try {
                const cns = (typeof window !== 'undefined' && window.CNSLoad && typeof window.CNSLoad.getLastCnsReading === 'function')
                    ? window.CNSLoad.getLastCnsReading(subj)
                    : null;
                if (Number.isFinite(cns) && cns >= 0.90) {
                    subjLimit = Math.max(2, Math.ceil(subjLimit * 0.6));
                }
            } catch (_) {}
            const picked = selectCortexQueue(bySubject[subj], ctx, {
                count: subjLimit,
                anchorTop: true,
            });
            bySubject[subj] = interleaveAndBurySiblings(picked);
            return;
        }
        // Legacy fallback: weakest-memory-first with a Memory-Kernel tiebreak.
        bySubject[subj].sort((a, b) => {
            const efDiff = _numOr(a.easeFactor, 2.5) - _numOr(b.easeFactor, 2.5);
            if (efDiff !== 0) return efDiff;
            try { return currentRetrievability(a) - currentRetrievability(b); }
            catch (_) { return 0; }
        });
    });
    const ids = [
        ...bySubject.physics.slice(0, DAILY_QUEUE_LIMITS.physics),
        ...bySubject.maths.slice(0, DAILY_QUEUE_LIMITS.maths),
        ...bySubject.chemistry.slice(0, DAILY_QUEUE_LIMITS.chemistry),
    ].filter(q => q && q.id != null).map(q => String(q.id));

    // ── Commit to in-memory cache AND persistent localStorage layer ───────
    _dailyQueueSnapshot = { date: today, ids };

    if (typeof localStorage !== 'undefined') {
        try {
            localStorage.setItem(
                DAILY_QUEUE_LS_KEY,
                JSON.stringify({ date: today, ids })
            );
        } catch (err) {
            // Quota exceeded / private mode — silently fall back to in-memory only.
            console.warn('[matrix] daily-queue snapshot persist failed:', err);
        }
    }

    return ids;
}

function _isCompletedToday(q) {
    if (!Array.isArray(q.historyLogs)) return false;
    const today = _todayKey();
    return q.historyLogs.some(log =>
        log && log.result === 'correct' && log.timestamp &&
        _todayKey(new Date(log.timestamp)) === today
    );
}

function _renderDailyQueueCards() {
    const c = document.getElementById('error-list-container');
    if (!c) return;

    const snapshotIds = _getDailyQueueSnapshot();
    const byId = _bankByIdMap();
    const targets = snapshotIds.map(id => (id == null ? null : (byId.get(String(id)) || null))).filter(Boolean);
    _renderVaultTelemetryStrip(targets.map(q => ({ q, st: getDueStatus(q).status })), { isQueue: true });

    if (targets.length === 0) {
        c.innerHTML = `
            <div class="em-empty em-empty--queue">
                <div class="em-empty-plate">${_voidVaultReticleSvg()}</div>
                <div class="em-empty-title">All meridian transits cleared for today</div>
                <div class="em-empty-desc">Nothing is due right now across any subject. Fresh fix slots unlock tomorrow — or log a new mistake to queue it up.</div>
                <div class="em-empty-actions">
                    <button class="btn btn-primary" onclick="toggleDailyQueue()">Back to Matrix</button>
                </div>
            </div>`;
        return;
    }

    const bySubject = { physics: [], maths: [], chemistry: [] };
    targets.forEach(q => {
        const subj = _normSubj(q.subject);
        if (bySubject[subj]) bySubject[subj].push(q);
    });

    const subjectMeta = {
        physics:   { icon: '<svg class="g"><use href="#g-physics"/></svg>',   label: 'Physics',   limit: DAILY_QUEUE_LIMITS.physics },
        maths:     { icon: '<svg class="g"><use href="#g-maths"/></svg>',     label: 'Maths',     limit: DAILY_QUEUE_LIMITS.maths },
        chemistry: { icon: '<svg class="g"><use href="#g-chemistry"/></svg>', label: 'Chemistry', limit: DAILY_QUEUE_LIMITS.chemistry },
    };

    // ── Batch: collect all HTML fragments into an array, then assign in a
    //    single innerHTML write. Avoids N sequential DOM mutations. ──
    const fragments = [];
    const totalDone = targets.filter(_isCompletedToday).length;
    const totalLeft = targets.length - totalDone;
    if (totalLeft > 0) {
        fragments.push(`
            <div class="dq-banner">
                <div class="dq-banner-copy">
                    <span class="dq-banner-kicker">// CORTEX PRIORITY QUEUE</span>
                    <strong>${totalDone}/${targets.length} cleared today</strong>
                    <span>Leakiest &amp; most overdue specimens ordered first</span>
                </div>
                <button class="dq-start-btn" id="dq-start-fix-btn" type="button" onclick="startDailyFixQueue()">▶ START FIX QUEUE (${totalLeft} LEFT)</button>
            </div>`);
    } else {
        fragments.push(`
            <div class="dq-banner dq-banner--cleared">
                <div class="dq-banner-copy">
                    <span class="dq-banner-kicker">// DAILY CORE STABILIZED</span>
                    <strong>✦ Daily Core Cleared · ${targets.length}/${targets.length} done</strong>
                    <span>Every scheduled fix stabilized for today.</span>
                </div>
                <button class="btn btn-primary" type="button" onclick="toggleDailyQueue()">Back to Matrix</button>
            </div>`);
    }
    let currentSubject = null;
    const studyTagMap = buildQuestionTagMap(AppState.studyTags);
    targets.forEach(q => {
        const subjKey = _normSubj(q.subject);
        if (subjKey !== currentSubject) {
            currentSubject = subjKey;
            const meta = subjectMeta[currentSubject] || { icon: '📋', label: q.subject || currentSubject, limit: 0 };
            const subjItems = bySubject[currentSubject] || [];
            const doneCount = subjItems.filter(_isCompletedToday).length;
            const remaining = subjItems.length - doneCount;
            const allTracked = AppState.questionBank.filter(qq =>
                qq.errorReason && (qq.status === 'error' || qq.status === 'solved' || qq.status === 'wrong') &&
                _normSubj(qq.subject) === currentSubject
            ).length;
            const pct = subjItems.length > 0 ? Math.round((doneCount / subjItems.length) * 100) : 0;
            const progressTxt = remaining > 0
                ? `${doneCount}/${subjItems.length} done · ${remaining} to go`
                : (subjItems.length > 0 ? `${doneCount}/${subjItems.length} done · ✓ complete` : '0/0');
            fragments.push(`
                <div class="daily-queue-subject-divider" data-subject="${currentSubject}">
                    <span class="dqs-label">${meta.icon} ${meta.label}</span>
                    <span class="dqs-track" aria-hidden="true"><i style="width:${pct}%"></i></span>
                    <span class="dqs-count">${progressTxt}</span>
                    <span class="daily-queue-subject-count">${allTracked} tracked</span>
                </div>
            `);
        }
        let cardHtml = _buildErrorCardHTML(q, undefined, { showChapter: true, studyTagMap });
        if (_isCompletedToday(q)) {
            // Inject the done class directly into the HTML string
            cardHtml = cardHtml.replace('class="error-block ', 'class="error-block daily-queue-done ');
        }
        fragments.push(cardHtml);
    });

    c.innerHTML = fragments.join('');

    if (typeof initErrorLazyLoaders === 'function') initErrorLazyLoaders();
}

// ==================== CARD HTML BUILDER ====================

function _vaultChapKey(ch) {
    return displayChapterName(String(ch || '').replace(/\s+/g, ' ').trim() || 'Uncategorized').toLowerCase();
}

function _vaultShortId(id) {
    const s = String(id == null ? '' : id).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!s) return '0000';
    return s.length > 6 ? s.slice(-4) : s;
}

function _vaultCleanSnippet(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.replace(/\s+/g, ' ').trim();
    if (!s || /^manual logged friction point$/i.test(s)) return '';
    // Tidy common LaTeX markers into readable card-line plain preview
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
    if (s.length > 150) s = s.slice(0, 148).trimEnd() + '…';
    return s;
}

function _vaultPlaceholderSvg(errReason) {
    if (errReason === 'calculation') {
        return '<svg class="error-img-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8"/><path d="M8 12h2M12 12h4M8 16h2M12 16h4"/></svg>';
    }
    if (errReason === 'misread') {
        return '<svg class="error-img-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
    }
    return '<svg class="error-img-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="3 2.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2"/></svg>';
}

function _vaultMemStats(rPct, q) {
    let pct = rPct;
    if (pct == null || Number.isNaN(pct)) {
        const ef = _numOr(q && q.easeFactor, 2.5);
        pct = Math.max(10, Math.min(99, Math.round(((ef - 1.3) / 1.7) * 80 + 15)));
    }
    let lit = 1;
    let tier = 'crit';
    if (pct >= 88)      { lit = 4; tier = 'ok'; }
    else if (pct >= 70) { lit = 3; tier = 'good'; }
    else if (pct >= 45) { lit = 2; tier = 'warn'; }
    return { pct, lit, tier };
}

function _renderVaultStudyTagsHtml(stags) {
    if (!Array.isArray(stags) || stags.length === 0) return '';
    const chips = stags.slice(0, 3).map(t => {
        const schedCls = t.dueDate ? ' is-scheduled' : '';
        const shortDue = t.dueDate ? formatShortDateLabel(t.dueDate) : '';
        const dueTxt = (shortDue && !t.name.toLowerCase().includes(shortDue.toLowerCase())) ? ` · ${_esc(shortDue)}` : '';
        return `<span class="jmax-stag-chip${schedCls}" title="${_esc(t.name)}">${t.dueDate ? '<span class="jmax-stag-dot" aria-hidden="true"></span>' : ''}${_esc(t.name)}${dueTxt}</span>`;
    }).join('');
    const extra = stags.length > 3 ? `<span class="jmax-stag-chip is-more">+${stags.length - 3}</span>` : '';
    return `<span class="sr-card-stags">${chips}${extra}</span>`;
}

function _buildErrorCardHTML(q, dueInfo, opts) {
    const typeKey = (q.errorReason === 'calculation' || q.errorReason === 'conceptual' || q.errorReason === 'misread')
        ? q.errorReason
        : 'conceptual';
    const tagStyle = TAG_STYLES[typeKey] || TAG_STYLES.conceptual;
    const tagLabel = TAG_SHORT_LABELS[typeKey] || TAG_LABELS[typeKey] || 'Concept';
    const due = dueInfo || getDueStatus(q);
    const chapDisplay = displayChapterName(q.chapter || 'Uncategorized');
    const chapKey = _vaultChapKey(q.chapter);
    const showChapterInCard = !!(opts && opts.showChapter);

    const tags = (Array.isArray(q.tags) ? q.tags : [])
        .map(t => String(t == null ? '' : t).trim())
        .filter(Boolean);
    const huntMirror = tags.length
        ? `<span class="sr-chapter-tags" aria-hidden="true" style="position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0;"> ${tags.map(t => '#' + _esc(t)).join(' ')} </span>`
        : '';

    let rPct = null, ageTxt = '';
    try { rPct = Math.round(cortexRetrievability(q) * 100); } catch (_) { rPct = null; }
    try {
        const cMs = new Date(q.createdAt || '').getTime();
        if (!isNaN(cMs)) {
            const d = Math.floor((Date.now() - cMs) / MS_PER_DAY);
            ageTxt = d <= 0 ? 'today' : (d >= 60 ? Math.floor(d / 30) + 'mo' : d + 'd');
        }
    } catch (_) { ageTxt = ''; }

    let lateDays = 0;
    if (due.status === 'ready') {
        try {
            const refIso = q.nextReviewAt || q.createdAt || '';
            const ts = new Date(refIso).getTime();
            if (!isNaN(ts)) lateDays = Math.max(0, Math.floor((Date.now() - ts) / MS_PER_DAY));
        } catch (_) { lateDays = 0; }
    }

    const mem = _vaultMemStats(rPct, q);
    const ivlDays = _numOr(q.currentInterval, 0);
    const easeVal = _numOr(q.easeFactor, 2.5).toFixed(2);
    const loggedMeta = ageTxt ? (ageTxt === 'today' ? 'Logged today' : 'Logged ' + ageTxt + ' ago') : 'Target ' + _numOr(q.targetTimeMins, 5) + 'm';
    const memTooltip = `Recall: ${rPct != null ? rPct + '%' : '—'} · Interval: ${ivlDays}d · Ease: ${easeVal} · ${loggedMeta}`;

    let imgHtml = '';
    let hasThumbImg = false;
    if ((q.imageDataUrl && q.imageDataUrl.length > 100) || q.driveImageId) {
        hasThumbImg = true;
        imgHtml = `<img class="lazy-error-img" data-drive-id="${_esc(q.driveImageId || '')}" data-qid="${_esc(q.id)}" src="${LAZY_IMG_PLACEHOLDER}" alt="Question preview" onclick="event.stopPropagation();">`;
    } else if (q.diagramImageUrl && q.diagramImageUrl.length > 100) {
        hasThumbImg = true;
        imgHtml = `<img class="lazy-error-img" data-diagram="1" data-qid="${_esc(q.id)}" src="${LAZY_IMG_PLACEHOLDER}" alt="Question diagram" onclick="event.stopPropagation();">`;
    } else {
        imgHtml = `<div class="error-img-placeholder error-img-placeholder--${typeKey}" aria-hidden="true">${_vaultPlaceholderSvg(typeKey)}</div>`;
    }

    const today = _todayKey();
    const isCurrentBounty = AppState.bounty.active && !AppState.bounty.done && AppState.bounty.date === today &&
        String(q.id) === String(AppState.bounty.questionId);
    const bountyClass = isCurrentBounty ? 'bounty-active-error' : '';
    const imgBoxClass = hasThumbImg ? 'error-img-box' : 'error-img-box error-img-box--placeholder';

    const noteRaw = q.takeaway || q.mistakeNote || q.note || q.extractedText || '';
    const snippet = _vaultCleanSnippet(noteRaw);
    const fallbackTitle = `Question #${_vaultShortId(q.id)} · ${loggedMeta}`;
    const headlineHtml = snippet
        ? `<span class="sr-card-title">${_esc(snippet)}</span>`
        : `<span class="sr-card-title sr-card-title--fallback">${_esc(fallbackTitle)}</span>`;

    const subTypeLabel = typeKey === 'calculation' ? 'Calculation' : (typeKey === 'misread' ? 'Misread' : 'Concept');
    const haystack = [
        chapDisplay,
        snippet,
        tags.map(t => '#' + t).join(' '),
        subTypeLabel,
        tagLabel,
        typeKey,
        String(q.id || '')
    ].filter(Boolean).join(' ').toLowerCase();

    const subTagsHtml = tags.length
        ? tags.slice(0, 3).map(t => `<span class="vrow-tag sr-card-usertag" title="Tap to filter #${_esc(t)}" data-hunt-tag="${_esc(_jsId(t))}" onclick="event.stopPropagation();window.__cortexHuntTag&&__cortexHuntTag(decodeURIComponent(this.getAttribute('data-hunt-tag')||''))">#${_esc(t)}</span>`).join(' ')
        : '';

    const subLineParts = [];
    if (showChapterInCard) subLineParts.push(`<span class="vrow-sub-chap">${_esc(chapDisplay)}</span>`);
    subLineParts.push(`<span class="vrow-sub-type">${subTypeLabel}</span>`);
    subLineParts.push(`<span class="vrow-sub-due vrow-due--${_esc(due.status)}">${_esc(_dueLabel(due, q))}</span>`);
    const ivlLabel = ivlDays >= 1
        ? (Math.round(ivlDays * 10) / 10) + 'd'
        : (ivlDays > 0 ? Math.max(1, Math.round(ivlDays * 24)) + 'h' : 'new');
    const recallDisplay = (rPct != null ? rPct : mem.pct) + '%';
    subLineParts.push(`<span class="vrow-sub-mem vrow-mem--${mem.tier}" title="${_esc(memTooltip)}">${recallDisplay} · ${ivlLabel}</span>`);
    if (subTagsHtml) subLineParts.push(`<span class="vrow-sub-tags">${subTagsHtml}</span>`);
    const _stagMap = (opts && opts.studyTagMap instanceof Map) ? opts.studyTagMap : buildQuestionTagMap(AppState.studyTags);
    const _stags = _stagMap.get(String(q.id)) || [];
    const _stagsHtml = _renderVaultStudyTagsHtml(_stags);
    if (_stagsHtml) subLineParts.push(_stagsHtml);
    if (isCurrentBounty) subLineParts.push(`<span class="vrow-sub-bounty">Bounty</span>`);

    return `
            <div class="error-block error-block--${typeKey} ${bountyClass}" id="err-block-${_jsId(q.id)}"
                 tabindex="-1"
                 data-qid="${_esc(q.id)}"
                 data-selectable-qid="${_esc(q.id)}"
                 data-type="${_esc(typeKey)}"
                 data-sr-status="${_esc(due.status)}"
                 data-subject="${_esc(q.subject)}"
                 data-chapter-key="${_esc(chapKey)}"
                 data-search-haystack="${_esc(haystack)}"
                 onclick="openPracticeDrawer('${_jsId(q.id)}')" title="Open practice session">
                <div class="vrow-visual">
                    <span class="vrow-type-dot vrow-type-dot--${typeKey}" title="${subTypeLabel}" aria-hidden="true"></span>
                    <div class="${imgBoxClass}">
                        ${imgHtml}
                        ${hasThumbImg ? `<button class="vimg-raw-btn" type="button" onclick="event.stopPropagation();this.closest('.error-img-box').classList.toggle('is-raw-img')" title="Toggle dark/original thumbnail colors" aria-label="Toggle thumbnail invert">orig</button>` : ''}
                    </div>
                </div>
                <div class="error-details">
                    <div class="sr-card-line1">
                        <span class="error-chapter">${_esc(chapDisplay)}${huntMirror}</span>
                        ${headlineHtml}
                    </div>
                    <div class="sr-card-line2">${subLineParts.join('<span class="vrow-dot-sep" aria-hidden="true">·</span>')}</div>
                </div>
                <div class="sr-card-actions">
                    <div class="sr-card-actions-sub">
                        <button class="sr-history-toggle" type="button" onclick="event.stopPropagation();window.Flashcards && window.Flashcards.forgeFromQuestion('${_jsId(q.id)}')" title="Make Flashcard from this error" aria-label="Make Flashcard">◈</button>
                        <button class="sr-history-toggle" type="button" onclick="event.stopPropagation();toggleCardHistory('${_jsId(q.id)}')" title="SRS metrics & attempt history" aria-label="Toggle attempt history">
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2.1 1.4"/></svg>
                            <span class="sr-chevron" id="sr-chevron-${_jsId(q.id)}">▾</span>
                        </button>
                        <button class="delete-btn" type="button" onclick="event.stopPropagation();removeErrorLog('${_jsId(q.id)}')" title="Delete" aria-label="Delete this mistake"><svg class="g"><use href="#g-trash"/></svg></button>
                    </div>
                    <button class="sr-practice-btn" type="button" onclick="event.stopPropagation();openPracticeDrawer('${_jsId(q.id)}')">Practice<span class="sr-btn-arrow"> →</span></button>
                </div>
                <div class="sr-expanded-history" id="sr-history-${_jsId(q.id)}" style="display:none;" onclick="event.stopPropagation();">
                    <div class="sr-history-header">Attempt History & SRS State</div>
                </div>
            </div>`;
}

// ── Add Error (manual) ─────────────────────────────────────────────────────

// Manual-log re-entrancy latch. The modal's submit button (index.html) carries
// no disabled state, so a double-click ran the whole handler twice: the second
// run read the ALREADY-CLEARED chapter field and filed a phantom
// "Uncategorized" mistake that the daily queue then resurfaced forever.
let _addErrorBusy = false;

export function addErrorBlock() {
    if (_addErrorBusy) return;

    const chapterEl = document.getElementById('new-err-chapter');
    const typeEl = document.getElementById('new-err-type');
    if (!chapterEl || !typeEl) return;
    const typeValue = typeEl.value;

    // A whitespace-only chapter is TRUTHY: it was stored verbatim and filed
    // under a chapter that matches no tile. Collapse, cap, and fall back to the
    // placeholder only when there is genuinely nothing left.
    const chapter = String(chapterEl.value || '').replace(/\s+/g, ' ').trim().slice(0, 120).trim() || 'Uncategorized';

    // Every manual log carries the SAME extractedText constant, so the chapter
    // is the only field that tells two manual entries apart — a second log of
    // the same chapter is an indistinguishable copy that the SR engine then
    // resurfaces on its own schedule.
    const chapterKey = chapter.toLowerCase();
    const duplicate = AppState.questionBank.some(q => q && q.errorReason &&
        (q.status === 'error' || q.status === 'solved' || q.status === 'wrong') &&
        _normSubj(q.subject) === _normSubj(AppState.currentErrorSubject) &&
        String(q.chapter || '').replace(/\s+/g, ' ').trim().toLowerCase() === chapterKey);
    if (duplicate) {
        (window.__jmaxAppToast || alert)('⚠ "' + chapter + '" is already in this vault — open that card and log an attempt on it instead of filing a copy.');
        return;
    }

    const modal = chapterEl.closest ? chapterEl.closest('.modal-content') : null;
    const submitBtn = modal ? modal.querySelector('button.btn-primary') : null;
    _addErrorBusy = true;
    if (submitBtn) submitBtn.disabled = true;
    // The body below is synchronous, so the double-click window is exactly this
    // turn. Release on the next macrotask: that also un-latches (and re-enables
    // the button) even if something below faults mid-save.
    setTimeout(() => { _addErrorBusy = false; if (submitBtn) submitBtn.disabled = false; }, 0);

    const newErrorQ = {
        id: 'err-manual-' + Date.now(),
        subject: AppState.currentErrorSubject,
        chapter: chapter,
        imageDataUrl: AppState.newErrorPicData || null,
        diagramImageUrl: null,
        extractedText: "Manual Logged Friction Point",
        options: [],
        correctAnswer: "",
        type: "text",
        status: 'error',
        errorReason: typeValue,
        timeTaken: 0,
        solution: "",
        currentInterval: 0,
        easeFactor: 2.5,
        nextReviewAt: new Date().toISOString(),
        targetTimeMins: 5,
        isMastered: false,
        historyLogs: [],
        // qElo schema — stamped at creation so a same-session drawer solve
        // routes through the engine identically to a post-reload one
        // (migrateQuestionBankSR would otherwise backfill these on next load).
        qElo: 1200,
        qEloSource: 'uncalibrated',
        qEloStampedBy: null,
        qEloStampedAt: null,
        solveCount: 0,
        lastReviewedAt: new Date().toISOString(),
        // Per-question SR revision clock (like confirmErrorLog): without this
        // a rev-0 manual row loses LWW to any stamped peer until its first
        // solve, and cloud/tab merges can silently drop it.
        srUpdatedAt: Date.now(),
        // Cognitive Cortex v3 — creation anchor for age-at-solve priors.
        createdAt: new Date().toISOString(),
        _hbManualVaultEntry: true,
    };

    AppState.questionBank.push(newErrorQ);
    _bumpBankRev();
    try {
        if (window.Heartbeat && typeof window.Heartbeat.recordProblemUnit === 'function') {
            window.Heartbeat.recordProblemUnit(newErrorQ, 'dissection', { activeSecs: 0, fromVaultDrawer: true });
        }
    } catch (_) {}
    saveAllAsync().catch(console.error);

    document.getElementById('new-err-chapter').value = '';
    AppState.newErrorPicData = "";
    const successEl = document.getElementById('err-img-success');
    if (successEl) successEl.style.display = 'none';
    // Saved successfully — the draft mirror has served its purpose.
    try { localStorage.removeItem(ADD_ERR_DRAFT_KEY); } catch (_) {}

    _closeModalStr('add-error-modal');
    // Defer heavy DOM rebuilds so the modal close transition completes first
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            renderErrorMatrixFromBank();
            filterErrors();
            try { renderChapterDecayGrid(); } catch (_) {}
        });
    });
}

// ==================== CARD RENDERING ====================

const TAG_STYLES = {
    calculation: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)' },
    conceptual:  { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)' },
    misread:     { color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.14)' },
};

const TAG_LABELS = {
    calculation: 'Calculation Error',
    conceptual:  'Conceptual Gap',
    misread:     'Misread Constraint',
};

const TAG_SHORT_LABELS = {
    calculation: 'Calc',
    conceptual:  'Concept',
    misread:     'Misread',
};

// Plain-language due badge. One glance → "do I need to act on this?"
// Vocabulary matches the filter pills exactly: Due now / Due soon / Later / Mastered.
// When an item is READY but has sat overdue, quantify it — "how long was this
// left due" is a first-class cortex signal, not silent pressure (Cortex v3).
function _dueLabel(dueInfo, q) {
    switch (dueInfo && dueInfo.status) {
        case 'ready': {
            let late = 0;
            try {
                const t = new Date((q && q.nextReviewAt) || '').getTime();
                if (!isNaN(t)) late = Math.max(0, (Date.now() - t) / MS_PER_DAY);
            } catch (_) { late = 0; }
            return late >= 1 ? 'Due now · ' + Math.floor(late) + 'd late' : 'Due now';
        }
        case 'due_soon':  return 'Due in ' + (dueInfo.daysUntil ?? '?') + 'd';
        case 'scheduled': return 'In ' + (dueInfo.daysUntil ?? '?') + 'd';
        case 'mastered':  return 'Mastered';
        default:          return (dueInfo && dueInfo.label) || '';
    }
}

function _buildAttemptDots(historyLogs) {
    // A truthy NON-array ('[]' stored as a string, or {}) passed the old
    // length guard and then threw on .slice() — and because the throw escaped
    // before c.innerHTML was assigned, it blanked the ENTIRE board (and every
    // caller above it: filterErrors, the dashboard). submitPracticeLog and
    // migrateQuestionBankSR both normalise this field; the render paths are the
    // only consumers that didn't.
    if (!Array.isArray(historyLogs) || historyLogs.length === 0) return '<span class="sr-dots-empty">No attempts yet</span>';

    const last5 = historyLogs.slice(-5).reverse();
    return last5.map(raw => {
        const log = raw && typeof raw === 'object' ? raw : {};
        const isCorrect = log.result === 'correct';
        const frictionTypes = _parseFrictionTypes(log.frictionTypes);
        // List EVERY pill, exactly as the history row does. frictionTypes[0] is
        // the first pill TAPPED (push order), not the dominant one, so the dot
        // could contradict its own card's tag.
        const frictionLabel = frictionTypes.length
            ? frictionTypes.map(f => SR_FRICTION_LABELS[f] || f).join(', ')
            : 'N/A';
        const ts = new Date(log.timestamp);
        const dateStr = isNaN(ts.getTime()) ? 'unknown date' : formatSRDate(log.timestamp);
        const timeStr = _numOr(log.timeSpentMins, 0) + 'm';
        // '\n' is a real newline: '\\n' inside a template literal is a literal
        // backslash + n, so every hover showed the escape on one run-on line.
        const tooltip = `title="${_esc(dateStr + '\nTime: ' + timeStr + '\nFriction: ' + frictionLabel)}"`;

        return `<div class="sr-attempt-dot ${isCorrect ? 'is-correct' : 'is-wrong'}" ${tooltip}></div>`;
    }).join('');
}

function _buildHistoryLogs(historyLogs) {
    // Same non-array blast radius as the attempt dots (see above): these two
    // render paths were the only unguarded consumers of historyLogs.
    if (!Array.isArray(historyLogs) || historyLogs.length === 0) return '';

    return historyLogs.slice().reverse().map(raw => {
        const log = raw && typeof raw === 'object' ? raw : {};
        const isCorrect = log.result === 'correct';
        const frictionTypes = _parseFrictionTypes(log.frictionTypes);
        const ts = new Date(log.timestamp);
        const dateStr = isNaN(ts.getTime())
            ? 'unknown date'
            : ts.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

        const frictionPills = frictionTypes.map(f =>
            `<span class="sr-log-friction-tag">${_esc(SR_FRICTION_LABELS[f] || f)}</span>`
        ).join('');

        return `
            <div class="sr-history-row">
                <div class="sr-history-dot ${isCorrect ? 'is-correct' : 'is-wrong'}"></div>
                <div class="sr-history-info">
                    <div class="sr-history-top">
                        <span class="${isCorrect ? 'is-correct' : 'is-wrong'}">${isCorrect ? 'Correct' : 'Incorrect'}</span>
                        <span class="sr-sep">·</span>
                        <span class="sr-hist-auto">${_esc(String(log.autonomy == null ? '' : log.autonomy).replace('_', ' '))}</span>
                    </div>
                    <div class="sr-history-frictions">${frictionPills}</div>
                </div>
                <div class="sr-history-meta">
                    <div class="sr-hist-date">${dateStr}</div>
                    <div class="sr-hist-ef">${_numOr(log.timeSpentMins, 0)}m · EF ${_numOr(log.newEaseFactor, 2.5).toFixed(2)}</div>
                </div>
            </div>
        `;
    }).join('');
}

function _updateFixQueueHeaderCta() {
    if (typeof document === 'undefined') return;
    const dueEl = document.getElementById('fix-queue-due-count');
    const btn = document.getElementById('daily-queue-btn');
    if (!dueEl || !btn) return;
    if (_dailyQueueActive) {
        dueEl.hidden = true;
        return;
    }
    let readyCount = 0;
    for (const q of AppState.questionBank) {
        if (!q || !q.errorReason || !['error', 'solved', 'wrong'].includes(q.status)) continue;
        try {
            if (getDueStatus(q).status === 'ready') readyCount++;
        } catch (_) {}
    }
    if (readyCount > 0) {
        dueEl.textContent = '(' + readyCount + ')';
        dueEl.hidden = false;
    } else {
        dueEl.textContent = '';
        dueEl.hidden = true;
    }
}

export function renderErrorMatrixFromBank() {
    let c = document.getElementById('error-list-container');
    if (!c) return;

    _syncVaultViewAttr();
    _syncVaultSubjectUi(AppState.currentErrorSubject, _dailyQueueActive);
    _updateFolderCounts();
    _updateFixQueueHeaderCta();

    if (_dailyQueueActive) return;
    c.classList.remove('is-daily-queue');

    let errs = AppState.questionBank.filter(q =>
        q.errorReason && (q.status === 'error' || q.status === 'solved' || q.status === 'wrong') && _normSubj(q.subject) === _normSubj(AppState.currentErrorSubject)
    );

    if (errs.length === 0) {
        _renderVaultTelemetryStrip([], { isQueue: false });
        c.innerHTML = _buildEmptyStateHTML();
    } else {
        const withStatus = errs.map(q => { const due = getDueStatus(q); return { q, due, st: due.status }; });
        _renderVaultTelemetryStrip(withStatus, { isQueue: false });
        const ctx = _cortexCtx();
        withStatus.sort((a, b) => {
            const sa = EM_STATUS_ORDER[a.st] ?? 9;
            const sb = EM_STATUS_ORDER[b.st] ?? 9;
            if (sa !== sb) return sa - sb;
            if (ctx) return _prioOf(b.q, ctx) - _prioOf(a.q, ctx);
            return _numOr(a.q.easeFactor, 2.5) - _numOr(b.q.easeFactor, 2.5);
        });

        const studyTagMap = buildQuestionTagMap(AppState.studyTags);
        if (_vaultViewMode === 'grouped') {
            c.innerHTML = _buildChapterGroupedBoardHTML(withStatus, studyTagMap);
        } else {
            c.innerHTML = _buildGroupedBoardHTML(errs, withStatus, { showChapter: true, studyTagMap });
        }
    }

    if (typeof initErrorLazyLoaders === 'function') initErrorLazyLoaders();
    try { if (typeof window !== 'undefined' && window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}

    // Restore keyboard focus highlight if target card survives re-render
    if (_kbFocusedQId) {
        const el = _getFocusableVaultBlocks().find(node => node.getAttribute('data-qid') === String(_kbFocusedQId));
        if (el) _applyKbFocus(el, { scroll: false, domFocus: false });
        else _kbFocusedQId = null;
    }
}

// ── Default Grouping: Borderless Chapter Sections & Flush Rows ─────────────
function _buildChapterGroupedBoardHTML(withStatus, studyTagMap) {
    const subj = _normSubj(AppState.currentErrorSubject || 'physics');
    const chapCarrier = typeof document !== 'undefined' ? document.getElementById('filter-chapter') : null;
    const activeChap = chapCarrier ? chapCarrier.value.toLowerCase().trim() : '';

    const groupsMap = new Map();
    const groupsOrder = [];

    for (const item of withStatus) {
        const chapKey = _vaultChapKey(item.q.chapter);
        let grp = groupsMap.get(chapKey);
        if (!grp) {
            grp = {
                key: chapKey,
                display: displayChapterName(item.q.chapter || 'Uncategorized'),
                items: [],
            };
            groupsMap.set(chapKey, grp);
            groupsOrder.push(grp);
        }
        grp.items.push(item);
    }

    if (activeChap && !groupsMap.has(activeChap) && chapCarrier) {
        chapCarrier.value = '';
    }

    const parts = [];
    for (const grp of groupsOrder) {
        const isCollapsed = _collapsedChapters.has(subj + '::' + grp.key);
        const dueCount = grp.items.filter(x => x.st === 'ready').length;
        parts.push(`<section class="vault-chap-group${isCollapsed ? ' is-collapsed' : ''}" data-chapter-key="${_esc(grp.key)}">`);
        parts.push(
            `<header class="vault-chap-head">` +
                `<button type="button" class="vault-chap-toggle" aria-expanded="${isCollapsed ? 'false' : 'true'}" onclick="toggleVaultChapter(this.closest('.vault-chap-group').getAttribute('data-chapter-key'))">` +
                    `<svg class="vch-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>` +
                    `<span class="vch-title">${_esc(grp.display)}</span>` +
                    `<span class="vch-count">${grp.items.length}</span>` +
                    `<span class="vch-due"${dueCount ? '' : ' hidden'}>${dueCount ? dueCount + ' DUE' : ''}</span>` +
                `</button>` +
                `<span class="vch-rule" aria-hidden="true"></span>` +
                `<button type="button" class="vault-chap-practice-btn" data-chap-key="${_esc(grp.key)}" onclick="event.stopPropagation();practiceVaultChapter(this.getAttribute('data-chap-key'))">Practice all →</button>` +
            `</header>`
        );
        parts.push('<div class="vault-chap-body">');
        for (const { q, due } of grp.items) {
            parts.push(_buildErrorCardHTML(q, due, { showChapter: false, studyTagMap }));
        }
        parts.push('</div></section>');
    }
    return parts.join('');
}

// ── Status-grouped urgency board (Flat List / Grid View) ───────────────────
const EM_STATUS_ORDER = { ready: 0, due_soon: 1, scheduled: 2, mastered: 3 };
const EM_GROUP_META = {
    ready:     { icon: '', label: 'Due Now',  blurb: 'act on these today' },
    due_soon:  { icon: '', label: 'Due Soon', blurb: 'within 3 days' },
    scheduled: { icon: '', label: 'Later',   blurb: 'parked in memory' },
    mastered:  { icon: '', label: 'Mastered', blurb: 'resting — no action needed' },
};

function _buildGroupedBoardHTML(errs, preSorted, cardOpts) {
    let withStatus = preSorted;
    if (!withStatus) {
        withStatus = errs.map(q => { const due = getDueStatus(q); return { q, due, st: due.status }; });
        const ctx = _cortexCtx();
        withStatus.sort((a, b) => {
            const sa = EM_STATUS_ORDER[a.st] ?? 9;
            const sb = EM_STATUS_ORDER[b.st] ?? 9;
            if (sa !== sb) return sa - sb;
            if (ctx) return _prioOf(b.q, ctx) - _prioOf(a.q, ctx);
            return _numOr(a.q.easeFactor, 2.5) - _numOr(b.q.easeFactor, 2.5);
        });
    }

    const countByStatus = {};
    withStatus.forEach(x => { countByStatus[x.st] = (countByStatus[x.st] || 0) + 1; });

    const opts = Object.assign({ showChapter: true }, cardOpts || {});
    if (!(opts.studyTagMap instanceof Map)) opts.studyTagMap = buildQuestionTagMap(AppState.studyTags);
    const parts = [];
    let lastStatus = null;
    for (const { q, st, due } of withStatus) {
        if (st !== lastStatus) {
            lastStatus = st;
            const meta = EM_GROUP_META[st] || { icon: '•', label: st, blurb: '' };
            parts.push(
                '<div class="em-group-head em-group--' + st + '" data-group-status="' + st + '">' +
                    '<span class="emg-dot" aria-hidden="true"></span>' +
                    '<span class="emg-label">' + (meta.icon ? meta.icon + ' ' : '') + meta.label + '</span>' +
                    '<span class="emg-count">' + (countByStatus[st] || 0) + '</span>' +
                    '<span class="emg-rule" aria-hidden="true"></span>' +
                    '<span class="emg-blurb">' + meta.blurb + '</span>' +
                '</div>'
            );
        }
        parts.push(_buildErrorCardHTML(q, due, opts));
    }
    return parts.join('');
}

// ── Guided empty state (subject matrix) ────────────────────────────────────
function _buildEmptyStateHTML() {
    return `
            <div class="em-empty">
                <div class="em-empty-plate">${_voidVaultReticleSvg()}</div>
                <div class="em-empty-title">No mistakes tracked here yet</div>
                <div class="em-empty-desc">Every wrong answer is a lever. Log one and the spaced-repetition engine will resurface it until it's dead.</div>
                <div class="em-empty-actions">
                    <button class="btn btn-primary" onclick="openModal('add-error-modal')">+ Log First Mistake</button>
                    <button class="em-empty-secondary" onclick="window.populateAiDumpChapters();openModal('ai-dump-modal')"><svg class="g"><use href="#g-eye"></use></svg> Mistake Report</button>
                </div>
            </div>`;
}

// ── Per-subject tracked counts on the folder cards ─────────────────────────
// One glance answers "where does my error load live?" without opening each folder.
function _updateFolderCounts() {
    const counts = { physics: 0, chemistry: 0, maths: 0 };
    for (const q of AppState.questionBank) {
        if (!q.errorReason || !(q.status === 'error' || q.status === 'solved' || q.status === 'wrong')) continue;
        const k = _normSubj(q.subject);
        if (k in counts) counts[k]++;
    }
    const idBySubj = { physics: 'folder-count-physics', chemistry: 'folder-count-chemistry', maths: 'folder-count-maths' };
    for (const subj of Object.keys(idBySubj)) {
        const el = document.getElementById(idBySubj[subj]);
        if (!el) continue;
        el.textContent = String(counts[subj]);
        el.classList.toggle('is-zero', counts[subj] === 0);
    }
}

export function toggleCardHistory(qId) {
    const el = document.getElementById(`sr-history-${qId}`);
    const chevron = document.getElementById(`sr-chevron-${qId}`);
    if (!el) return;
    // History rows build on FIRST open — pre-rendering them into every card
    // meant parsing up to 30 hidden log rows × N cards on each board render.
    if (!el.dataset.built) {
        el.dataset.built = '1';
        // Handler args arrive percent-encoded (_jsId); _findQByHandlerId
        // resolves both encoded and raw ids back to the bank row.
        const q = _findQByHandlerId(qId);
        let srsStrip = '';
        if (q) {
            let rPct = null;
            try { rPct = Math.round(cortexRetrievability(q) * 100); } catch (_) { rPct = null; }
            let ageStr = '—';
            try {
                const ms = new Date(q.createdAt || '').getTime();
                if (!isNaN(ms)) {
                    const d = Math.floor((Date.now() - ms) / MS_PER_DAY);
                    ageStr = d <= 0 ? 'today' : (d >= 60 ? Math.floor(d / 30) + 'mo ago' : d + 'd ago');
                }
            } catch (_) {}
            const ivl = _numOr(q.currentInterval, 0);
            const ef = _numOr(q.easeFactor, 2.5).toFixed(2);
            const chap = displayChapterName(q.chapter || 'Uncategorized');
            srsStrip = `<div class="sr-history-srs-strip">
                <span><b>${rPct != null ? rPct + '%' : '—'}</b> recall</span>
                <span><b>${ivl}d</b> interval</span>
                <span><b>${ef}</b> ease</span>
                <span>logged <b>${_esc(ageStr)}</b></span>
                <span>chapter <b>${_esc(chap)}</b></span>
            </div>`;
        }
        const rowsHtml = _buildHistoryLogs(q ? q.historyLogs : null);
        const bodyHtml = srsStrip + (rowsHtml || '<div class="sr-history-empty">No practice attempts logged yet.</div>');
        const frag = document.createElement('template');
        frag.innerHTML = bodyHtml;
        const header = el.querySelector('.sr-history-header');
        if (header) header.after(frag.content);
        else el.appendChild(frag.content);
    }
    const isVisible = el.style.display !== 'none';
    el.style.display = isVisible ? 'none' : 'block';
    if (chevron) chevron.style.transform = isVisible ? '' : 'rotate(180deg)';
}

// ==================== LAZY LOADING ====================

if (typeof document !== 'undefined') {
    waitForDriveToken(() => {
        if (typeof initErrorLazyLoaders === 'function') initErrorLazyLoaders();
    });
}

// Tiny SVG used both as the initial placeholder AND as the "unloaded" state
// for cards that have scrolled out of the viewport (frees the decoded bitmap).
// Fully-encoded data URI (raw `<`, `>`, `#` inside a src attribute are fragile).
const LAZY_IMG_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='44' height='44' viewBox='0 0 44 44'><rect width='44' height='44' rx='2' fill='#04060b'/><path d='M7 12V7h5M32 7h5v5M7 32v5h5M32 37h5v-5' fill='none' stroke='#9fd4ff' stroke-opacity='0.42' stroke-width='1.1' stroke-linecap='round'/><circle cx='22' cy='22' r='6.5' fill='none' stroke='#9fd4ff' stroke-opacity='0.30' stroke-width='1' stroke-dasharray='2 2'/><circle cx='22' cy='22' r='1.4' fill='#bce4ff' fill-opacity='0.7'/></svg>`)}`;

let _errorImgObserver = null;

export function initErrorLazyLoaders() {
    // Recreate a fresh observer per render (releases detached cards from the
    // previous list — no observer leak across innerHTML wipes).
    if (_errorImgObserver) _errorImgObserver.disconnect();
    _errorImgObserver = new IntersectionObserver((entries) => {
        entries.forEach(async entry => {
            const img = entry.target;
            const qId = img.getAttribute('data-qid');
            const driveId = img.getAttribute('data-drive-id');

            if (entry.isIntersecting) {
                // Already swapped in — nothing to do.
                if (img.dataset.loaded === '1') return;
                // Token guard: if the card is unloaded (or re-rendered) while
                // a slow Drive fetch is in flight, the token changes → bail,
                // so we never resurrect an off-screen image with a base64 blob.
                const token = (img._lazyToken = (img._lazyToken || 0) + 1);
                const isDiagram = img.getAttribute('data-diagram') === '1';
                // 1) Serve from the in-memory bank first (instant, offline-safe).
                let base64 = null;
                const q = AppState.questionBank.find(x => String(x.id) === String(qId));
                if (q && !isDiagram && q.imageDataUrl && q.imageDataUrl.length > 100) base64 = q.imageDataUrl;
                if (q && isDiagram && q.diagramImageUrl && q.diagramImageUrl.length > 100) base64 = q.diagramImageUrl;
                // 2) Fall back to Drive only when no local copy exists.
                if (!base64 && !isDiagram && driveId && AppState.driveAccessToken) {
                    try { base64 = await fetchMediaFromDrive(driveId, AppState.driveAccessToken); }
                    catch(e) { console.error("Lazy load failed", e); }
                }
                if (!base64 || img._lazyToken !== token || !img.isConnected) return;
                img.src = base64;
                // Card root opens the practice drawer on click, so the image
                // must keep the template's stopPropagation in BOTH states —
                // otherwise a loaded image fires the lightbox AND the drawer.
                img.onclick = (e) => { e.stopPropagation(); openLightbox(base64); };
                img.dataset.loaded = '1';
                if (q && !isDiagram && !q.imageDataUrl) q.imageDataUrl = base64;
            } else if (img.dataset.loaded === '1') {
                // Scrolled past → free the decoded bitmap. Reload is instant
                // from the in-memory bank when the card scrolls back.
                img._lazyToken = (img._lazyToken || 0) + 1;
                img.dataset.loaded = '';
                img.src = LAZY_IMG_PLACEHOLDER;
                img.onclick = (e) => e.stopPropagation();
            }
        });
    }, { rootMargin: '200px 0px 800px 0px' });   // on-screen + a few below (seamless scroll)
    document.querySelectorAll('.lazy-error-img').forEach(img => _errorImgObserver.observe(img));
}

export function openLightbox(src) {
    const img = document.getElementById('lightbox-img');
    if (!img) return;   // stripped DOM (lockdown/modal teardown) — never throw
    img.src = src;
    _openModal('lightbox-modal');
}

// ==================== SVG CHAPTER DECAY GRID ====================

/**
 * Chapter health — local mirror of app.js's `_getChapterHealth`, used by the
 * Chapter Decay Grid. Kept local to matrix.js to avoid a circular module
 * dependency on app.js (app.js already imports matrix.js); the ARITHMETIC is
 * not reimplemented here, it is delegated to the same Memory Kernel v2 the app
 * uses, so the grid, the Daily Briefing and the Elo engine can never disagree.
 *
 * Takes the chapter's FULL question population. Items without review evidence
 * (`hasReviewRecord`) contribute zero retention inside the kernel, which is what
 * stops a chapter you have barely touched from inheriting the 100% of the one
 * question you happened to log — see app.js `_getChapterHealth` for the full
 * rationale and the measured before/after.
 *
 * @param {object[]} universe  every bank question in the chapter
 * @returns {number} 10–100, or 50 when the chapter holds no questions at all.
 */
function _matrixChapterHealthContinuous(universe) {
    if (!Array.isArray(universe) || universe.length === 0) return 50;
    const reviewed = universe.filter(hasReviewRecord);
    if (reviewed.length === 0) return 10;  // material exists, none of it studied
    try {
        const stats = chapterMemoryStats(reviewed, { universe, nowMs: Date.now() });
        if (!stats) return 10;
        return Math.max(10, Math.min(100, stats.health));
    } catch (_) { return 50; }
}

// ── Chapter identity ────────────────────────────────────────────────────────
// ONE spelling for "which chapter is this?" across every chapter-keyed surface
// below (health lookup, decay-grid grouping + coverage, drilldown matching).

// Canonical chapter bucket key: <canonicalSubject>::<encodeURIComponent(name)>.
//   • normSubjKey folds Math/Mathematics into maths (same join the Chapter
//     Progress ledger uses — the old subject+'||'+chapter join corrupted
//     pairing whenever a chapter name contained '||').
//   • encodeURIComponent makes that join unambiguous.
//   • trim + lowercase on the chapter makes 'Mechanics', ' mechanics' and
//     'MECHANICS' ONE bucket instead of three row/coverage/drilldown splits.
function _chapterKey(subject, chapter) {
    const name = String(chapter == null ? '' : chapter).trim().toLowerCase() || 'Uncategorized';
    return normSubjKey(subject) + '::' + encodeURIComponent(name);
}

// Chapter-name equality for callers that already matched the subject half.
// Mirrors app.js's `_chaptersMatch` (trim + lowercase).
function _sameChapter(a, b) {
    return String(a == null ? '' : a).trim().toLowerCase() === String(b == null ? '' : b).trim().toLowerCase();
}

// Exposed for the Daily Briefing flow — the SAME health model the Chapter
// Health Grid renders, so the boot flow's "weakest chapter first" ordering
// always matches what the user sees in-app (no divergent reimplementation).
// UI bridges — guarded for Node (smoke tests import this module without a DOM).
if (typeof window !== 'undefined') {
window.getChapterHealth = (subject, chapter) => {
    try {
        const universe = AppState.questionBank.filter(q =>
            _normSubj(q.subject) === _normSubj(subject) && _sameChapter(q.chapter, chapter)
        );
        return _matrixChapterHealthContinuous(universe);
    } catch (_) { return 50; }
};

// Exposed for the Daily Briefing flow — the locked-in Daily Fix Queue in
// priority order (ready errors, cortex-priority first, 5P/5M/10C). The
// boot flow feeds this order straight into the practice queue.
window._getDailyQueueSnapshot = () => {
    try { return _getDailyQueueSnapshot(); } catch (_) { return []; }
};

// ── Cognitive Cortex v3 shared surfaces ─────────────────────────────────────

// Card tag chip → hunt this tag across the vault (reuses the search filter).
window.__cortexHuntTag = function (tag) {
    try {
        const input = document.getElementById('matrix-search-input');
        if (!input) return;
        input.value = String(tag == null ? '' : tag);
        if (typeof window.setMatrixSearch === 'function') window.setMatrixSearch(input.value);
        const errorsNav = document.querySelector('.nav-item[data-tab="errors"]');
        if (errorsNav && typeof window.switchTab === 'function') window.switchTab('errors', errorsNav);
    } catch (_) { /* navigation nicety — never crash on a chip tap */ }
};
} // end Node guard for UI bridges

let _cortexStylesInjected = false;
function _injectCortexStyles() {
    if (_cortexStylesInjected) return;
    _cortexStylesInjected = true;
    const style = document.createElement('style');
    style.id = 'cortex-v3-styles';
    style.textContent = `
.sr-stat--ok b { color:#34d399; }
.sr-stat--warn b { color:#fbbf24; }
.sr-stat--crit b { color:#f87171; }
.sr-card-usertag {
  display:inline-block; margin:2px 4px 0 0; padding:1px 7px; border-radius:999px;
  font-size:9.5px; letter-spacing:.3px; cursor:pointer;
  color:#93c5fd; background:rgba(147,197,253,0.08); border:1px solid rgba(147,197,253,0.18);
}
.sr-card-usertag:hover { background:rgba(147,197,253,0.16); }
.sr-tagedit { width:100%; }
.sr-tagedit-chips { display:flex; flex-wrap:wrap; gap:5px; margin-bottom:6px; min-height:18px; }
.sr-tagedit-none { font-size:10.5px; color:#66708a; }
.sr-tagedit-chip {
  display:inline-flex; align-items:center; gap:4px; padding:2px 4px 2px 8px;
  border-radius:999px; font-size:11px; color:#bfdbfe;
  background:rgba(96,165,250,0.12); border:1px solid rgba(96,165,250,0.25);
}
.sr-tagedit-x {
  background:none; border:none; color:#93c5fd; cursor:pointer; font-size:9px;
  padding:1px 4px; border-radius:50%; line-height:1;
}
.sr-tagedit-x:hover { background:rgba(239,68,68,0.25); color:#fecaca; }
.sr-tagedit-inputrow { display:flex; align-items:center; gap:8px; }
.sr-tagedit-input {
  flex:1; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.12);
  border-radius:8px; padding:6px 10px; color:#e8eefb; font-size:12px; outline:none;
}
.sr-tagedit-input:focus { border-color:rgba(96,165,250,0.5); }
.sr-tagedit-count { font-size:10px; color:#66708a; white-space:nowrap; }
.sr-tagedit-suggs { display:flex; flex-wrap:wrap; gap:5px; margin-top:6px; align-items:center; }
.sr-tagedit-sugg {
  background:none; border:1px dashed rgba(147,197,253,0.35); border-radius:999px;
  color:#93c5fd; font-size:10px; padding:2px 9px; cursor:pointer;
}
.sr-tagedit-sugg:hover { background:rgba(147,197,253,0.12); }
.dd-contagion {
  margin:8px 12px 0; padding:7px 10px; border-radius:9px; font-size:11px; line-height:1.5;
  background:rgba(251,113,133,0.09); border:1px solid rgba(251,113,133,0.28); color:#fda4af;
}
.dd-tagleaks { padding:6px 12px 2px; }
.dd-tagleak-row {
  display:flex; align-items:center; gap:8px; padding:4px 2px; font-size:11px;
  color:#cdd9f2; cursor:pointer; border-radius:6px;
}
.dd-tagleak-row:hover { background:rgba(255,255,255,0.05); }
.dd-tagleak-bar { flex:1; height:4px; border-radius:2px; background:rgba(255,255,255,0.07); overflow:hidden; }
.dd-tagleak-bar i { display:block; height:100%; border-radius:2px; }
`;
    document.head.appendChild(style);
}

/**
 * Cortex summary strip for the decay drilldown: contagion banner (recent
 * sibling lapses in this chapter) + top personal-tag leak bars. Pure reads,
 * fully guarded — renders nothing on any fault.
 */
function _renderCortexDrilldownExtras(subject, chapterName, items) {
    _injectCortexStyles();
    let html = '';
    try {
        const ctx = _cortexCtx();
        if (!ctx) return html;
        // Contagion banner — lapses among THIS chapter's items in the last 14d.
        try {
            const chapKey = String(chapterName || '').trim().toLowerCase();
            const ids = new Set(items.map(q => String(q.id)));
            const recent = (ctx.lapseEvents || []).filter(ev =>
                ev.chapter === chapKey && ids.has(ev.id));
            if (recent.length >= 2) {
                html += '<div class="dd-contagion">⚠ <b>' + recent.length +
                    ' sibling lapses here in the last ' + CORTEX_PARAMS.LAPSE_EVENT_WINDOW_DAYS + 'd</b> — these memories are entangled; one more lapse resurfaces all of them.</div>';
            }
        } catch (_) {}
        // Per-tag leak rows for the chapter's personal vocabulary.
        try {
            const counts = new Map();
            for (const q of items) {
                for (const raw of (Array.isArray(q.tags) ? q.tags : [])) {
                    const norm = normalizeTag(raw);
                    if (!norm) continue;
                    if (!counts.has(norm)) counts.set(norm, { label: String(raw).trim(), n: 0 });
                    counts.get(norm).n++;
                }
            }
            const rows = [...counts.entries()]
                .map(([norm, e]) => ({ norm, label: e.label, leak: leakOfSafe(ctx.profiles, 'p:' + norm), df: e.n }))
                .filter(r => r.leak != null)
                .sort((a, b) => (b.leak - a.leak) || (b.df - a.df))
                .slice(0, 5);
            if (rows.length) {
                html += '<div class="dd-tagleaks"><div style="font-size:10px;color:#8aa0c8;margin-bottom:2px;">Personal-tag leakiness (red = your passes don\'t hold):</div>' +
                    rows.map(r => {
                        const pct = Math.round(r.leak * 100);
                        const col = pct >= 60 ? '#f87171' : pct >= 40 ? '#fbbf24' : '#34d399';
                        return '<div class="dd-tagleak-row" data-hunt="' + _esc(r.label) + '" title="Tap to hunt #' + _esc(r.label) + ' across the vault">' +
                            '<span style="min-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">#' + _esc(r.label) + '</span>' +
                            '<span class="dd-tagleak-bar"><i style="width:' + pct + '%;background:' + col + '"></i></span>' +
                            '<span style="color:' + col + ';min-width:30px;text-align:right;">' + pct + '%</span></div>';
                    }).join('') + '</div>';
            }
        } catch (_) {}
    } catch (_) {}
    return html;
}

function leakOfSafe(profiles, key) {
    try { return leakOf(profiles, key); } catch (_) { return null; }
}

const MS_PER_DAY = 86400000;

// Trend baseline per chapter key — powers the ↑/↓ arrows. Value is
// { health, ts, sig }: `sig` is the chapter's member-id signature, so an
// edit to the chapter (an error deleted, a new one filed) invalidates the
// baseline instead of reporting a composition change as "decay".
// Module-scoped (resets on boot by design: trends compare within a session).
const _decayTrendCache = new Map();
// app.js re-renders this grid on EVERY updateUI, so a baseline written seconds
// ago measures nothing but the clock. A "trend" needs a real gap: compare
// against the oldest sample at least this old, then roll it forward.
const DECAY_TREND_MIN_AGE_MS = 60 * 60 * 1000;

function _examDateMsSafe() {
    try {
        const raw = AppState.examDate;
        if (!raw) return null;
        const t = new Date(raw).getTime();
        return isNaN(t) ? null : t;
    } catch (_) { return null; }
}

export function renderChapterDecayGrid() {
    const container = document.getElementById('chapter-decay-grid');
    if (!container) return;
    // Rows are built from EVERY non-mock bank question, not from the error
    // vault. Deriving rows from `errorReason && status∈(error|solved|wrong)`
    // made a chapter invisible unless it had a logged error, and left the
    // untouched majority of a chapter's questions out of the health
    // denominator entirely — so "6 of 79 studied" rendered as a near-full bar.
    // The population below is the honest denominator; the kernel splits it into
    // reviewed vs never-reviewed and scores the latter as zero retention.
    const chapterMap = {};
    AppState.questionBank.forEach(q => {
        if (isMockQuestion(q)) return;         // test bulk must not dilute coverage
        if (isMockChapterName(q.chapter)) return; // belt-and-braces: unstamped Mock tiles never surface
        const subject = q.subject || '';
        const chapter = q.chapter || 'Uncategorized';
        // Canonical bucket key (see _chapterKey): the raw subject+'||'+chapter
        // join corrupted pairing whenever a chapter name contained '||', and
        // split 'Mechanics' / 'mechanics' into two rows over ONE coverage
        // bucket — each then reporting a fraction of the real denominator in
        // its own title while both opened the same mixed drilldown.
        const key = _chapterKey(subject, chapter);
        if (!chapterMap[key]) chapterMap[key] = { key, name: chapter, subject, questions: [] };
        chapterMap[key].questions.push(q);
    });

    const examMs = _examDateMsSafe();
    const nowMs = Date.now();

    const chapters = Object.values(chapterMap).map(({ key, name, subject, questions }) => {
        const avgEF = questions.reduce((sum, q) => sum + _numOr(q.easeFactor, 2.5), 0) / questions.length;
        const reviewed = questions.filter(hasReviewRecord);
        const stats = reviewed.length > 0
            ? chapterMemoryStats(reviewed, { universe: questions, examDateMs: examMs, nowMs: nowMs })
            : null;
        const health = stats ? stats.health : 0;
        const forecast = stats ? stats.forecastHealth : null;
        const coverage = questions.length > 0 ? reviewed.length / questions.length : 1;
        // Exam-aware risk: JEE weightage × how much retention will be MISSING
        // at exam time (falls back to current health without an exam date).
        const weight = getChapterWeight(name);
        const retentionRef = (forecast != null) ? forecast : health;
        const risk = weight * (100 - Math.max(0, Math.min(100, retentionRef)));
        // Fluency: mean solve time vs the question's own band target — JEE Adv
        // is speed-under-pressure, so retention without fluency is half-blind.
        const timed = questions.filter(q => (Number(q.timeTaken) || 0) > 0 && _numOr(q.targetTimeMins, 0) > 0);
        const fluency = timed.length > 0
            ? timed.reduce((s, q) => s + (q.timeTaken / (_numOr(q.targetTimeMins, 5) * 60)), 0) / timed.length
            : null;
        const sig = questions.length + ':' + questions.map(q => String(q.id == null ? '' : q.id)).sort().join(',');
        const prev = _decayTrendCache.get(key);
        // A baseline only describes real decay if the chapter still holds the
        // same questions AND the sample is at least an hour old. Re-rendering
        // seconds later (every updateUI) or re-filing an error under the same
        // name must not draw an arrow against a stale reading.
        const baseline = (prev && prev.sig === sig && (nowMs - prev.ts) >= DECAY_TREND_MIN_AGE_MS) ? prev.health : null;
        const trend = (baseline == null || Math.abs(baseline - health) < 0.5) ? 0 : (health > baseline ? 1 : -1);
        return { key, name, subject, health, forecast, stats, coverage, weight, risk, fluency, trend, sig, questionCount: questions.length, avgEF };
    });
    // Prune baselines for chapters that no longer exist (errors deleted,
    // chapter renamed) so the map cannot grow unboundedly across a session.
    const liveKeys = new Set(chapters.map(ch => ch.key));
    _decayTrendCache.forEach((_v, k) => { if (!liveKeys.has(k)) _decayTrendCache.delete(k); });
    // Most exam-dangerous chapter first.
    chapters.sort((a, b) => b.risk - a.risk);
    if (chapters.length === 0) {
        container.innerHTML = '<div class="rh-empty">No chapters yet — add questions to a chapter and it will surface here.</div>';
        return;
    }

    // ── Render: “the ledger” — one whisper-thin gauge per chapter ─────────
    // Minimal rebuild: hairline rail, 2px retention stroke ending in ONE
    // quiet status dot, an --accent tick marking the exam-day projection,
    // large light numerals, generous rhythm. All color/theming flows through
    // CSS custom properties consumed in styles-retention.css; container
    // queries handle every width (no JS measuring).
    const COLLAPSED_ROWS = 8;
    const expanded = container.dataset.expanded === '1';
    const shown = expanded ? chapters : chapters.slice(0, COLLAPSED_ROWS);
    const hiddenCount = Math.max(0, chapters.length - shown.length);

    const rowsHtml = shown.map((ch, i) => {
        const h = Math.max(0, Math.min(100, ch.health));
        const band = h >= 90 ? 'ready' : (h >= 80 ? 'fading' : 'critical');
        const covPct = Math.round(Math.max(0, Math.min(1, ch.coverage)) * 100);
        const fc = (examMs != null && ch.forecast != null)
            ? Math.max(0, Math.min(100, ch.forecast)) : null;
        // Horizon: days until weighted retention crosses the critical line.
        let horizonTxt = '—', horizonCls = '';
        if (ch.stats && isFinite(ch.stats.criticalDays)) {
            const d = ch.stats.criticalDays;
            if (d <= 0) { horizonTxt = 'now'; horizonCls = 'is-now'; }
            else if (d <= 45) { horizonTxt = Math.ceil(d) + 'd'; horizonCls = 'is-soon'; }
            else horizonTxt = Math.ceil(d) + 'd';
        }
        const trend = ch.trend > 0 ? '<i class="rh-trend rh-up">↑</i>'
            : (ch.trend < 0 ? '<i class="rh-trend rh-dn">↓</i>' : '');
        // The stroke is HEALTH (retention × coverage), not raw retention — say
        // so, and show both factors, or a well-studied-but-shallow chapter and
        // a thoroughly-drilled one become indistinguishable on hover.
        const retTxt = ch.stats ? Math.round(ch.stats.retention) : null;
        const chDisplay = displayChapterName(ch.name);
        ch.title = `${chDisplay} — health ${Math.round(h)}%`
            + (retTxt != null ? ` · retention ${retTxt}%` : '')
            + ` · coverage ${covPct}% · ${ch.questionCount} items`
            + (retTxt != null ? ' · tap for item decay' : ' · nothing reviewed yet');
        return `<div class="rh-row rh-${band}" style="--i:${i}" role="button" tabindex="0"
                 data-subject="${_esc(encodeURIComponent(ch.subject || ''))}"
                 data-chapter="${_esc(encodeURIComponent(ch.name || ''))}"
                 aria-label="${_esc(chDisplay)}: ${Math.round(h)} percent health"
                 title="${_esc(ch.title)}"
><span class="rh-name"><span class="ch-full">${_esc(chDisplay)}</span><span class="ch-short" aria-hidden="true">${_esc(shortChapterName(ch.name))}</span></span><span class="rh-gauge" aria-hidden="true"><svg class="ret-svg" viewBox="0 0 100 14" preserveAspectRatio="none" focusable="false"><rect class="rh-cov" x="0" y="6" width="${covPct.toFixed(1)}" height="2.5"></rect><line class="rh-line ret-fill" x1="0" y1="7" x2="100" y2="7" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${(100 - h).toFixed(1)}"></line>${fc != null ? `<line class="rh-fc" x1="${fc.toFixed(1)}" y1="2" x2="${fc.toFixed(1)}" y2="14"></line>` : ''}</svg><i class="rh-dot" style="left:${h.toFixed(1)}%"></i></span><span class="rh-val">${Math.round(h)}<em>%</em>${trend}</span><span class="rh-hz ${horizonCls}">${_esc(horizonTxt)}</span></div>`;
    }).join('');

    // Commit this render's health as the NEXT baseline — but only once the
    // stored sample has aged past the trend window, so the baseline is a real
    // point in time instead of "whatever the previous render said".
    chapters.forEach(ch => {
        const cur = _decayTrendCache.get(ch.key);
        if (!cur || !cur.sig || (nowMs - cur.ts) >= DECAY_TREND_MIN_AGE_MS) {
            _decayTrendCache.set(ch.key, { health: ch.health, ts: nowMs, sig: ch.sig });
        }
    });

    container.innerHTML = `
        <div class="rh-ledger">
            <div class="rh-head" aria-hidden="true">
                <span>Chapter</span>
                <span class="rh-head-g">Retention<i>tick · exam day</i></span>
                <span class="rh-head-r">Health</span>
                <span class="rh-head-r rh-head-hz">Critical in</span>
            </div>
            ${rowsHtml}
        </div>
        ${hiddenCount > 0 ? `<button type="button" class="rh-more">${expanded ? 'Show fewer' : '+' + hiddenCount + ' more'}</button>` : ''}`;

    // One delegated listener per page life: rows open the item drilldown
    // (data attrs instead of inline onclick → any character in a chapter
    // name is safe), and the expander toggles full list vs top-risk slice.
    if (!container.__rhWired) {
        container.__rhWired = true;
        container.addEventListener('click', (e) => {
            const more = e.target.closest('.rh-more');
            if (more) {
                container.dataset.expanded = container.dataset.expanded === '1' ? '0' : '1';
                renderChapterDecayGrid();
                return;
            }
            const row = e.target.closest('.rh-row');
            if (row) window.openDecayDrilldown(row.dataset.subject, row.dataset.chapter);
        });
        container.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const row = e.target.closest('.rh-row');
            if (row) { e.preventDefault(); row.click(); }
        });
    }
}

// ── Item-level decay drilldown ────────────────────────────────────────────────
// Tapping a grid row opens a floating panel listing the chapter's vault items
// weakest-retrieval-first with a 60-day R(t) sparkline (30d past + projection).
let _decayDrillStylesInjected = false;

function _injectDecayDrilldownStyles() {
    if (_decayDrillStylesInjected) return;
    _decayDrillStylesInjected = true;
    const style = document.createElement('style');
    style.id = 'decay-drill-styles';
    style.textContent = `
.decay-drill-overlay {
  position: fixed; inset: 0; z-index: 99998;
  background: rgba(6,8,14,0.72); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center;
  animation: ddFade .18s ease;
}
@keyframes ddFade { from { opacity: 0; } to { opacity: 1; } }
.decay-drill-panel {
  width: min(560px, calc(100vw - 32px)); max-height: min(78vh, 640px);
  background: linear-gradient(160deg,#18181b,#12121a);
  border: 1px solid rgba(61,220,255,0.28); border-radius: 18px;
  box-shadow: 0 24px 80px rgba(0,0,0,.65);
  display: flex; flex-direction: column; overflow: hidden;
  font-family: 'Plus Jakarta Sans', system-ui, sans-serif; color: #e8eefb;
}
.decay-drill-head { padding: 14px 18px 10px; border-bottom: 1px solid rgba(255,255,255,0.07); display: flex; align-items: baseline; gap: 10px; }
.decay-drill-title { font-family:'Space Grotesk',monospace; font-weight:700; font-size:15px; letter-spacing:.3px; }
.decay-drill-sub { font-size: 11px; color: #8aa0c8; margin-left: auto; text-align: right; }
.decay-drill-close { background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); color:#e8eefb; border-radius: 8px; width:26px; height:26px; cursor:pointer; font-size:12px; flex: none; align-self: center; }
.decay-drill-list { overflow-y: auto; padding: 8px 12px 14px; }
.decay-item { display: flex; align-items: center; gap: 10px; padding: 8px 6px; border-bottom: 1px solid rgba(255,255,255,0.04); }
.decay-item:last-child { border-bottom: none; }
.dd-r { font-family:'Space Grotesk',monospace; font-weight:700; font-size:13px; width:44px; flex:none; text-align:right; }
.dd-spark { flex:none; }
.dd-meta { font-size: 10.5px; color:#8aa0c8; line-height: 1.45; flex: 1; }
.dd-meta b { color:#cdd9f2; font-weight:600; }
.decay-item--actionable { cursor: pointer; border-radius: 8px; transition: background 0.14s ease; }
.decay-item--actionable:hover, .decay-item--actionable:focus-visible { background: rgba(56, 189, 248, 0.1); outline: none; }
.dd-go { font-size: 10.5px; font-weight: 700; color: #38bdf8; opacity: 0.72; flex: none; margin-left: auto; }
.decay-item--actionable:hover .dd-go { opacity: 1; }
`;
    document.head.appendChild(style);
}

function _decaySparkline(q, examMs) {
    try {
        const mem = hydrateMemory(q);
        const W = 92, H = 22, SAMPLES = 22;
        const now = Date.now();
        const pastMs = now - 30 * MS_PER_DAY;
        const projDays = (examMs && examMs > now)
            ? Math.min(120, (examMs - now) / MS_PER_DAY)
            : 30;
        const endMs = now + projDays * MS_PER_DAY;
        const pts = [];
        for (let i = 0; i < SAMPLES; i++) {
            const t = pastMs + (i / (SAMPLES - 1)) * (endMs - pastMs);
            const deltaDays = isNaN(mem.lastMs) ? 0 : Math.max(0, (t - mem.lastMs) / MS_PER_DAY);
            const r = retrievabilityFrom(mem.stability, deltaDays);
            const x = ((t - pastMs) / (endMs - pastMs)) * W;
            const y = H - 2 - r * (H - 4);
            pts.push(x.toFixed(1) + ',' + y.toFixed(1));
        }
        const lastMsX = ((Math.min(now, mem.lastMs || pastMs) - pastMs) / (endMs - pastMs)) * W;
        return '<svg class="dd-spark" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
            '<line x1="0" y1="' + (H - 2 - 0.8 * (H - 4)) + '" x2="' + W + '" y2="' + (H - 2 - 0.8 * (H - 4)) + '" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 3"/>' +
            '<line x1="' + lastMsX.toFixed(1) + '" y1="0" x2="' + lastMsX.toFixed(1) + '" y2="' + H + '" stroke="rgba(61,220,255,0.35)" stroke-width="1"/>' +
            '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-linejoin="round"/>' +
            '</svg>';
    } catch (_) { return ''; }
}

export function openDecayDrilldown(subjectEnc, chapEnc) {
    let subject = '', chapterName = '';
    try { subject = decodeURIComponent(subjectEnc || ''); } catch (_) { subject = subjectEnc || ''; }
    try { chapterName = decodeURIComponent(chapEnc || ''); } catch (_) { chapterName = chapEnc || ''; }
    // SAME membership predicate the row's health number is computed over
    // (review evidence + non-mock) and the SAME canonical chapter key —
    // otherwise the panel header claims more "tracked items" than the row it
    // was opened from and lists items that row's numbers deliberately exclude.
    // Never-reviewed questions are excluded on purpose: their retrievability
    // reads as a misleading 100% (FSRS "new card" convention) and listing them
    // green beside genuinely decayed items would contradict the row.
    const key = _chapterKey(subject, chapterName);
    const items = AppState.questionBank.filter(q =>
        hasReviewRecord(q) && !isMockQuestion(q) && _chapterKey(q.subject, q.chapter) === key
    );
    if (!items.length) {
        // Malformed args (decodeURIComponent fell back to a still-encoded name)
        // used to return silently: the tap did nothing and the user was stuck
        // with no panel and no way back. Say so inside a dismissible panel.
        _injectDecayDrilldownStyles();
        document.querySelectorAll('.decay-drill-overlay').forEach(o => o.remove());
        const blank = document.createElement('div');
        blank.className = 'decay-drill-overlay';
        blank.innerHTML =
            '<div class="decay-drill-panel" role="dialog" aria-label="Item decay drilldown">' +
            '<div class="decay-drill-head">' +
            '<span class="decay-drill-title">🧠 ' + _esc(chapterName) + '</span>' +
            '<button class="decay-drill-close" type="button" aria-label="Close">✕</button>' +
            '</div>' +
            '<div class="decay-drill-list"><div class="decay-item">' +
            '<div class="dd-meta">No tracked items in this chapter — it may have been renamed, or its errors cleared.</div>' +
            '</div></div>' +
            '</div>';
        const closeBlank = () => { if (blank.parentNode) blank.parentNode.removeChild(blank); document.removeEventListener('keydown', onBlankKey, true); };
        const onBlankKey = (e) => { if (e.key === 'Escape') closeBlank(); };
        blank.querySelector('.decay-drill-close').addEventListener('click', closeBlank);
        blank.addEventListener('click', (e) => { if (e.target === blank) closeBlank(); });
        document.addEventListener('keydown', onBlankKey, true);
        document.body.appendChild(blank);
        return;
    }
    items.forEach(q => { try { q.__R = currentRetrievability(q); } catch (_) { q.__R = 0; } });
    items.sort((a, b) => a.__R - b.__R);

    _injectDecayDrilldownStyles();
    const examMs = _examDateMsSafe();
    // Chapter ability (θ_c) vs the chapter's item difficulty — "how you stack
    // up HERE", which subject Elo alone cannot answer.
    let thetaTxt = '';
    try {
        const th = window.getChapterTheta(subject, chapterName);
        const avgQ = items.reduce((s, q) => s + (Number(q.qElo) || 1200), 0) / items.length;
        const diff = Math.round(th.theta - avgQ);
        thetaTxt = ' · you ' + th.theta + ' (' + (diff >= 0 ? '+' : '') + diff + ' vs items)';
    } catch (_) {}
    // Weightage provenance — show WHY this chapter carries its risk weight.
    // Silent magic numbers are how trust dies; niche/renamed chapters show the
    // tier that resolved them (alias / typo-corrected / unit estimate / AI).
    let weightTxt = '';
    try {
        const wi = resolveChapterWeightInfo(chapterName);
        const srcLabel = { user: 'your override', exact: 'table', ai: 'AI-stamped', alias: 'matched', match: 'matched', typo: 'typo-corrected', unit: 'unit estimate', default: 'unknown — assumed' }[wi.source] || wi.source;
        weightTxt = ' · weight ' + wi.weight.toFixed(2) + ' (' + srcLabel + (wi.matched ? ': ' + wi.matched : '') + ')';
    } catch (_) {}

    const rows = items.slice(0, 60).map(q => {
        const rpct = Math.round((q.__R || 0) * 100);
        const col = rpct >= 90 ? '#22c55e' : (rpct >= 80 ? '#eab308' : '#ef4444');
        const rel = (() => {
            try {
                const t = new Date(q.lastReviewedAt || q.lastSolvedAt).getTime();
                if (isNaN(t)) return 'never';
                const d = Math.floor((Date.now() - t) / MS_PER_DAY);
                return d <= 0 ? 'today' : d + 'd ago';
            } catch (_) { return 'never'; }
        })();
        return '<div class="decay-item decay-item--actionable" data-qid="' + _esc(q.id) + '" role="button" tabindex="0" title="Open practice drawer for this item">' +
            '<div class="dd-r" style="color:' + col + '">' + rpct + '%</div>' +
            _decaySparkline(q, examMs) +
            '<div class="dd-meta"><b>S</b> ' + Number(q.stability || 0).toFixed(1) + 'd' +
            ' · <b>D</b> ' + Number(q.difficultyD || 0).toFixed(1) +
            ' · <b>' + (q.lapses || 0) + '</b>L/<b>' + (q.reps || 0) + '</b>R' +
            ' · EF ' + _numOr(q.easeFactor, 2.5).toFixed(2) +
            ' · ' + _esc(rel) + '</div>' +
            '<span class="dd-go" aria-hidden="true">Fix →</span>' +
            '</div>';
    }).join('');

    document.querySelectorAll('.decay-drill-overlay').forEach(o => o.remove());
    // Cognitive Cortex v3 — contagion banner + per-tag leak rows (guarded;
    // renders '' on any fault so the legacy panel is untouched).
    const cortexExtras = _renderCortexDrilldownExtras(subject, chapterName, items);
    const overlay = document.createElement('div');
    overlay.className = 'decay-drill-overlay';
    overlay.innerHTML =
        '<div class="decay-drill-panel" role="dialog" aria-label="Item decay drilldown">' +
        '<div class="decay-drill-head">' +
        '<span class="decay-drill-title">🧠 ' + _esc(chapterName) + '</span>' +
        '<span class="decay-drill-sub">' + items.length + ' tracked items · weakest first' + (examMs ? ' · projected to exam' : '') + _esc(thetaTxt) + '</span>' +
        '<div style=\'width:100%; font-size:10px; color:#8aa0c8; margin-top:2px;\'><span id=\'dd-weight-line\'>' + _esc(weightTxt) + '</span>' +
        '<button id=\'dd-weight-edit\' type=\'button\' style=\'margin-left:8px; background:none; border:none; color:#38bdf8; cursor:pointer; font-size:10px; padding:0;\'>✎ edit</button></div>' +
        '<button class="decay-drill-close" type="button" aria-label="Close">✕</button>' +
        '</div>' +
        cortexExtras +
        '<div class="decay-drill-list">' + rows + '</div>' +
        '</div>';
    // Cortex leak rows → hunt that tag; decay items → open drawer directly on that question.
    overlay.addEventListener('click', (e) => {
        const huntRow = e.target.closest && e.target.closest('.dd-tagleak-row');
        if (huntRow && typeof window.__cortexHuntTag === 'function') {
            close();
            window.__cortexHuntTag(huntRow.getAttribute('data-hunt'));
            return;
        }
        const itemRow = e.target.closest && e.target.closest('.decay-item[data-qid]');
        if (itemRow) {
            const qid = itemRow.getAttribute('data-qid');
            if (qid) {
                close();
                openPracticeDrawer(qid);
            }
        }
    });
    overlay.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const itemRow = e.target.closest && e.target.closest('.decay-item[data-qid]');
        if (!itemRow) return;
        e.preventDefault();
        const qid = itemRow.getAttribute('data-qid');
        if (qid) {
            close();
            openPracticeDrawer(qid);
        }
    });
    const close = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    // ✎ edit → user override tier. Blank input clears back to automatic
    // resolution. Grid re-renders so risk ordering reflects the correction.
    const editBtn = overlay.querySelector('#dd-weight-edit');
    if (editBtn) {
        editBtn.addEventListener('click', () => {
            let cur = 0.5;
            try { cur = resolveChapterWeightInfo(chapterName).weight; } catch (_) {}
            const inp = prompt('Exam weight for "' + chapterName + '"\n(0 to 1.5 — e.g. 1.0 = highest yield; blank = auto)', cur.toFixed(2));
            if (inp === null) return;
            const trimmed = inp.trim();
            const num = Number(trimmed);
            setChapterWeightOverride(chapterName, trimmed === '' ? null : (isFinite(num) && num > 0 ? num : null));
            try { renderChapterDecayGrid(); } catch (_) {}
            close();
            try { window.openDecayDrilldown(encodeURIComponent(subject), encodeURIComponent(chapterName)); } catch (_) {}
        });
    }
    overlay.querySelector('.decay-drill-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
}
if (typeof window !== 'undefined') window.openDecayDrilldown = openDecayDrilldown;

// ── Dashboard card: per-chapter completion, weakest first ──────────────────
// Mirrors the practice view's completion definition (app.js stats-row):
// progress = questions with status 'solved' / all questions in the chapter.
// Every registered chapter appears — untouched ones (0%) rise to the top.
//
// Visual language: a quiet ledger (styles-chapters.css). Fresh 'cpx-*'
// namespace — the global .cp-* rules in styles.css belong to Checkpoint and
// are deliberately NOT reused here. One accent (--accent), reserved for the
// single weakest chapter; everything else stays near-monochrome ink.
const CPX_MAX_VISIBLE = 7;

export function renderChapterProgressList() {
    const container = document.getElementById('chapter-progress-list');
    if (!container) return;

    const SUBJ_META = { physics: 'P', chemistry: 'C', maths: 'M' };
    // Chapter names arrive from two directions: bank rows carry their own
    // spelling, while a manual log (addErrorBlock) stores the raw free text
    // the user typed ("  Modern Physics "). Fold case + whitespace on BOTH
    // sides so a case/whitespace variant resolves to the chapter's REAL bank
    // totals instead of totals[key]||0 → pct 0 → is-void → sorted first.
    const normName = (n) => String(n == null ? '' : n).trim().toLowerCase();
    const totals = {};
    const solvedCounts = {};
    const displayName = {};   // first-seen raw spelling per key, kept for display

    // Keys are <canonicalSubject>::<encodeURIComponent(chapter)> — the old
    // subject+'||'+chapter join corrupted pairing whenever a chapter name
    // contained '||', and left raw subjects free to hit inline handlers.
    // Mock-test questions are dashboard-invisible: they file under
    // `Mock: *` chapters with their own tile + Test view, and must not move
    // chapter-progress percentages.
    AppState.questionBank.forEach(q => {
        if (isMockQuestion(q)) return;
        const key = normSubjKey(q.subject) + '::' + encodeURIComponent(normName(q.chapter));
        totals[key] = (totals[key] || 0) + 1;
        if (displayName[key] === undefined) displayName[key] = String(q.chapter == null ? '' : q.chapter).trim();
        if (q.status === 'solved') solvedCounts[key] = (solvedCounts[key] || 0) + 1;
    });

    const rows = [];
    ['physics', 'chemistry', 'maths'].forEach(subj => {
        (AppState.chapters[subj] || []).forEach(name => {
            if (isMockChapterName(name)) return;
            if (!String(name == null ? '' : name).trim()) return; // blank tiles can never render
            const key = subj + '::' + encodeURIComponent(normName(name));
            rows.push({ subj, norm: normName(name), name: String(name).trim(), total: totals[key] || 0, solved: solvedCounts[key] || 0 });
        });
    });

    // Self-heal: bank questions orphaned from the chapter list still get a row.
    Object.keys(totals).forEach(key => {
        const sep = key.indexOf('::');
        const subj = key.slice(0, sep);
        let name = '';
        try { name = decodeURIComponent(key.slice(sep + 2)); } catch (_) { name = key.slice(sep + 2); }
        if (isMockChapterName(name)) return;
        if (!String(name).trim()) return; // nameless ghosts stay invisible here; the vault purge row owns them
        if (!rows.some(r => r.subj === subj && r.norm === name)) {
            rows.push({ subj, norm: name, name: displayName[key] || name, total: totals[key], solved: solvedCounts[key] || 0 });
        }
    });

    rows.forEach(r => { r.pct = r.total > 0 ? Math.round((r.solved / r.total) * 100) : 0; });
    rows.sort((a, b) => a.pct - b.pct || b.total - a.total || a.name.localeCompare(b.name));

    const firstPaint = !container.dataset.cpxReady;
    container.dataset.cpxReady = '1';

    if (rows.length === 0) {
        container.innerHTML =
            '<div class="cpx-empty">' +
                '<span class="cpx-empty-title">Nothing to conquer yet</span>' +
                '<span class="cpx-empty-sub">Add a chapter in Grind Station — it surfaces here, weakest first.</span>' +
            '</div>';
        container.classList.remove('cpx-animate');
        container.classList.remove('is-expanded');   // no button left to collapse it
        return;
    }

    // Render the FULL ledger; styles-chapters.css shows a capped window
    // (first CPX_MAX_VISIBLE rows) and "+N more" expands it in place.
    const overflow = Math.max(0, rows.length - CPX_MAX_VISIBLE);
    const safeAttr = s => escapeHtml(s).replace(/"/g, '&quot;');

    const rowHtml = (r, i) => {
        const cls = ['cpx-row'];
        if (r.total === 0) cls.push('is-void');      // registered but untouched
        // THE weakest — only accent, and only for a chapter that actually has
        // bank questions. An untouched (`is-void`) row is a place-holder, not
        // the weakest chapter, and must never wear the single accent.
        if (i === 0 && r.total > 0) cls.push('is-flag');
        if (r.total > 0) cls.push(r.pct >= 100 ? 'is-done' : r.pct >= 60 ? 'is-high' : r.pct >= 25 ? 'is-mid' : 'is-low');
        const name = safeAttr(r.name);
        return `<div class="${cls.join(' ')}" role="button" tabindex="0"` +
               ` data-subj="${r.subj}" data-enc="${encodeURIComponent(r.name)}" data-pct="${r.pct}"` +
               ` aria-label="${name} · ${r.pct}% complete" title="${name} · ${r.pct}% complete">` +
               `<span class="cpx-subj" aria-hidden="true">${SUBJ_META[r.subj] || '·'}</span>` +
               `<span class="cpx-name"><span class="ch-full">${escapeHtml(displayChapterName(r.name))}</span><span class="ch-short" aria-hidden="true">${escapeHtml(shortChapterName(r.name))}</span></span>` +
               `<span class="cpx-track" aria-hidden="true"><i style="width:${r.pct}%"></i></span>` +
               `<span class="cpx-pct">${r.pct}<i>%</i></span>` +
           `</div>`;
    };

    // `is-expanded` lives on the CONTAINER and survives this innerHTML wipe,
    // so the rebuilt button must be re-derived from it — otherwise solving a
    // question (every updateUI re-renders here) leaves the rows expanded while
    // the button still reads "+N more" and the next tap COLLAPSES the list.
    const wasExpanded = container.classList.contains('is-expanded');
    container.innerHTML =
        '<div class="cpx-cols" aria-hidden="true">Chapter &middot; weakest first</div>' +
        '<div class="cpx-rows">' + rows.map(rowHtml).join('') + '</div>' +
        (overflow > 0
            ? `<button type="button" class="cpx-more" data-open="${wasExpanded ? '1' : '0'}"` +
              ` data-more-label="+ ${overflow} more" data-less-label="Show less">${wasExpanded ? 'Show less' : '+ ' + overflow + ' more'}</button>`
            : '');

    // Width-in animation only on the first paint after page load — later
    // re-renders (each solve triggers updateUI) must NOT replay the motion.
    container.classList.toggle('cpx-animate', firstPaint);
    container.classList.toggle('is-expanded', overflow > 0 && wasExpanded);

    // One delegated pair for the card's lifetime: row activation (click /
    // keyboard) routes through window.openChapterProgress exactly as before,
    // and the tail affordance expands the ledger in place.
    if (!container.dataset.cpxBound) {
        container.dataset.cpxBound = '1';
        container.addEventListener('click', e => {
            if (e.target.closest('.cpx-more')) { toggleCpxOverflow(container); return; }
            const row = e.target.closest('.cpx-row');
            if (row) window.openChapterProgress(row.dataset.subj, row.dataset.enc);
        });
        container.addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const row = e.target.closest('.cpx-row');
            if (!row) return;
            e.preventDefault();
            window.openChapterProgress(row.dataset.subj, row.dataset.enc);
        });
    }
}

// Expand / collapse the truncated tail. Rows never reorder — weakest stays on
// top whether capped or fully expanded.
function toggleCpxOverflow(container) {
    const btn = container.querySelector('.cpx-more');
    if (!btn) return;
    const expand = btn.dataset.open !== '1';
    btn.dataset.open = expand ? '1' : '0';
    btn.textContent = expand ? btn.dataset.lessLabel : btn.dataset.moreLabel;
    container.classList.toggle('is-expanded', expand);
}

// ── Dashboard card → jump into a chapter's question list in Grind Station ──
export function openChapterProgress(subj, encodedName) {
    try {
        const name = decodeURIComponent(encodedName);
        AppState.currentSubject = subj;
        const nav = document.querySelector('[data-tab="practice"]');
        if (typeof window.switchTab === 'function') window.switchTab('practice', nav);
        if (typeof window.selectSubject === 'function') window.selectSubject(subj);
        if (typeof window.openChapterDetail === 'function') window.openChapterDetail(name);
    } catch (e) { /* never block card clicks */ }
}

// ── Pillar 2 helper: lowest-health question for Checkpoint lockdown ──────────
// Returns the single lowest-memory-health question from the vault Chapter
// Decay Grid — the tracked item that is hardest to retrieve right now. This
// is what the Checkpoint serves during lockdown, so the pool must be the SAME
// set the grid counts (logged errors/mistakes, non-mock) and the ranking must
// be the SAME kernel metric the grid, drilldown and cards use.
export function getLowestHealthQuestion() {
    // Identical to the grid's membership predicate: an errorReason actually
    // logged under error/wrong/solved, and not mock-test bulk. Without the
    // errorReason test this handed out ordinary solved practice questions that
    // were never mistakes.
    const inVault = (q) => !!q && !!q.errorReason &&
        (q.status === 'error' || q.status === 'wrong' || q.status === 'solved') &&
        !isMockQuestion(q);
    const vault = AppState.questionBank.filter(inVault);
    // Fallback is the SAME tracked pool, never the whole bank — a mastered,
    // never-attempted or `Mock:` chapter question must not be served here.
    const due = vault.filter(q => getDueStatus(q).status === 'ready');
    const pool = due.length ? due : vault;
    if (!pool.length) return null;
    // Rank by memory-kernel retrievability — the exact value the Decay Grid
    // gauges and the drilldown sorts on. easeFactor said nothing about what is
    // about to be forgotten, and corrupt values hijacked the pick.
    const r = (q) => { try { return currentRetrievability(q); } catch (_) { return 1; } };
    const sorted = [...pool].sort((a, b) => r(a) - r(b));   // copy — never mutates state
    return sorted[0] || null;
}

// ==================== ERROR RESOLUTION ENGINE ====================

let _todayKeyCache = null;
let _lastRenderedDate = null;
let _rolloverWatchStarted = false;

// Null-safe numeric coercion: corrupt/legacy STRING values (e.g. "2.7") or
// NaN must never crash .toFixed() or poison comparators.
//
// nullish/blank/false must take the FALLBACK, not coerce to 0. `Number(null)`
// and `Number('')` are both 0, so a question with `easeFactor: null` rendered a
// physically impossible "EF 0.00" on its card and sorted FIRST in
// getLowestHealthQuestion — i.e. corrupt data hijacked Checkpoint lockdown.
function _numOr(v, fallback) {
    if (v === null || v === undefined || v === '' || v === false) return fallback;
    const n = Number(v);
    return isFinite(n) ? n : fallback;
}

/** Round to 1 decimal; null/NaN/corrupt ⇒ null (cortex log fields). */
function _r1(v) {
    // Number(null) === 0, which turned a MISSING createdAt into a persisted
    // ageAtSolveDays of 0 — "solved the instant it was created", flattering the
    // hot-strike / cold-revival priors with fabricated evidence.
    if (v === null || v === undefined || v === '' || v === false) return null;
    const n = Number(v);
    return isFinite(n) ? Math.round(n * 10) / 10 : null;
}

// ICU-safe local YYYY-MM-DD key (manual formatting — toLocaleDateString
// variants can emit non-ISO shapes on some ICU builds, corrupting day keys).
function _todayKey(date) {
    const d = date || new Date();
    if (!(d instanceof Date) || isNaN(d.getTime())) return null; // corrupt timestamp
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// frictionTypes may be a JSON STRING, a (legacy) raw array, or a bare legacy
// token. Delegates to the CANONICAL parser in storage.js so this module, cortex.js,
// report.js and app.js all agree — they previously split into two behaviours
// (drop vs keep bare tokens) and the same log row could show no pill on the card
// while the report counted a real mistake from it.
function _parseFrictionTypes(raw) {
    return parseFrictionTypes(raw);
}

export function refreshErrorDashboardIfStale() {
    const today = _todayKey();
    if (_lastRenderedDate !== today) {
        _lastRenderedDate = today;
        renderErrorResolutionDashboard();
        // The daily queue is the only other surface whose "done today" state is
        // derived from historyLogs, and nothing else re-rendered it on a date
        // change — so an open queue kept showing yesterday's completions struck
        // through with a stale "N/M done" until the user touched a filter.
        if (_dailyQueueActive) {
            try { _renderDailyQueueCards(); _updateDailyQueueMeta(); } catch (_) {}
        }
    }
}

// -- Filter dock ----------------------------------------------------------------
// V2: the toolbar is already a single slim row, so docking only tightens
// padding (.emf-docked) instead of collapsing to search-only. The sentinel
// + observer contract is unchanged (QA asserts the class toggles).
let _filterDockReady = false;
function _initFilterDock() {
    if (_filterDockReady) return;   // one observer for the page's lifetime
    const filters = document.querySelector('.error-filters');
    const sentinel = document.getElementById('emf-scroll-sentinel');
    if (!filters || !sentinel || typeof IntersectionObserver === 'undefined') return;
    _filterDockReady = true;
    const io = new IntersectionObserver(([entry]) => {
        filters.classList.toggle('emf-docked', !entry.isIntersecting);
    }, { rootMargin: '-1px 0px 0px 0px', threshold: 0 });
    io.observe(sentinel);
}
// Static markup — safe to wire at module eval (module scripts run after parse).
// Guarded: this module is also imported dynamically by Node QA harnesses, and an
// unguarded `document` deref aborted module evaluation before ANY export existed.
try { _initFilterDock(); } catch (_) {}

// ── Draft persistence for the manual Log-a-Mistake form [AUDIT P1-9] ──────
// A student typing a chapter/topic who swipes the PWA away (iPad app switcher
// is one gesture) used to lose everything typed. Text fields are mirrored to
// localStorage on every input and restored when the modal opens; cleared only
// after a successful save. The attached image is NOT persisted (multi-MB data
// URLs would blow the localStorage quota) — noted in the audit as accepted.
const ADD_ERR_DRAFT_KEY = 'jeemax_draft_add_error';
function _saveAddErrorDraft() {
    try {
        const ch = document.getElementById('new-err-chapter');
        const ty = document.getElementById('new-err-type');
        if (!ch || !ty) return;
        const v = { chapter: ch.value, type: ty.value };
        if (!v.chapter && !v.type) { localStorage.removeItem(ADD_ERR_DRAFT_KEY); return; }
        localStorage.setItem(ADD_ERR_DRAFT_KEY, JSON.stringify(v));
    } catch (_) {}
}
function _restoreAddErrorDraft() {
    try {
        const raw = localStorage.getItem(ADD_ERR_DRAFT_KEY);
        if (!raw) return;
        const d = JSON.parse(raw);
        const ch = document.getElementById('new-err-chapter');
        const ty = document.getElementById('new-err-type');
        // Never clobber what the user is currently looking at.
        if (ch && !ch.value && d.chapter) ch.value = d.chapter;
        if (ty && !ty.value && d.type) ty.value = d.type;
    } catch (_) {}
}
try {
    if (!window.__addErrorDraftWired) {
        window.__addErrorDraftWired = true;
        ['input', 'change'].forEach(evName => {
            document.addEventListener(evName, (e) => {
                const t = e.target;
                if (t && (t.id === 'new-err-chapter' || t.id === 'new-err-type')) _saveAddErrorDraft();
            });
        });
    }
} catch (_) {}
try { window.__restoreAddErrorDraft = _restoreAddErrorDraft; } catch (_) {}

function _startRolloverWatcher() {
    if (_rolloverWatchStarted) return;
    _rolloverWatchStarted = true;
    _lastRenderedDate = _todayKey();
    setInterval(refreshErrorDashboardIfStale, 60_000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshErrorDashboardIfStale();
    });
    window.addEventListener('focus', refreshErrorDashboardIfStale);
}

// The stage-top stat strip (per-subject bars + 15-day sparkline) was removed;
// this function now maintains ONLY the rail's squashed-today readout.
export function renderErrorResolutionDashboard() {
    _startRolloverWatcher();
    const todayStr = _todayKey();
    const subjects = ['physics', 'chemistry', 'maths'];

    const todayCounts = { physics: 0, chemistry: 0, maths: 0 };
    AppState.questionBank.forEach(q => {
        if (!q.historyLogs || !Array.isArray(q.historyLogs)) return;
        q.historyLogs.forEach(log => {
            if (log.result !== 'correct' || !log.timestamp) return;
            const logDate = _todayKey(new Date(log.timestamp));
            if (logDate === todayStr) {
                const subj = normSubjKey(q.subject);   // canonical — whitespace-safe
                if (todayCounts[subj] !== undefined) todayCounts[subj]++;
            }
        });
    });

    let totalToday = 0;
    subjects.forEach(subj => { totalToday += todayCounts[subj]; });

    _updateFixQueueHeaderCta();
    _syncVaultViewAttr();

    // Squashed-today readouts live in the vault rail (#rail-today-*).
    const railTotalEl = document.getElementById('rail-today-total');
    if (railTotalEl) {
        railTotalEl.textContent = String(totalToday);
        railTotalEl.classList.toggle('is-zero', !totalToday);   // a zero day must not glow
    }
    const railSubIds = { physics: 'rail-today-physics', chemistry: 'rail-today-chemistry', maths: 'rail-today-maths' };
    subjects.forEach(subj => {
        const el = document.getElementById(railSubIds[subj]);
        if (!el) return;
        el.textContent = String(todayCounts[subj]);
        el.classList.toggle('is-zero', !todayCounts[subj]);
    });
}

// ---------------------------------------------------------------------------
//  Chubby Custom Blitz: Core Vault SR Integration & Friction Patching
// ---------------------------------------------------------------------------

export function captureVaultPreSnapshot(q) {
    if (!q || typeof q !== 'object') return null;
    const rawEF = Number(q.easeFactor);
    const preSolveEF = Number.isFinite(rawEF) ? rawEF : 2.5;
    let preSolveReps = 0;
    let cortexSnapshot = null;
    try {
        const pre = hydrateMemory(q);
        preSolveReps = Number(pre && pre.reps) || 0;
    } catch (_) {}
    try {
        cortexSnapshot = preReviewSnapshot(q);
    } catch (_) {
        cortexSnapshot = null;
    }
    const dueInfo = getDueStatus(q);
    return {
        qId: q.id != null ? String(q.id) : '',
        wasVault: Boolean(q.errorReason || q.status === 'error' || q.status === 'wrong'),
        preSolveReps,
        preSolveMemory: {
            stability: q.stability,
            difficultyD: q.difficultyD,
            reps: q.reps,
            lapses: q.lapses,
            lastReviewedAt: q.lastReviewedAt,
        },
        preSolveEF,
        preSolveStatus: q.status || 'unsolved',
        preSolveDue: Boolean(dueInfo && (dueInfo.status === 'ready' || dueInfo.status === 'due_soon')),
        preLastReviewedAt: q.lastReviewedAt || null,
        preInterval: Number.isFinite(Number(q.currentInterval)) ? Number(q.currentInterval) : 0,
        preNextReviewAt: q.nextReviewAt || null,
        preIsMastered: Boolean(q.isMastered),
        cortexSnapshot,
    };
}

export function commitVaultBlitzReview(q, preSnap, {
    isCorrect,
    timeSecs = 0,
    activeSecs = 0,
    frictionTypes = null,
    autonomy = 'SOLO',
    confidence = null,
} = {}) {
    if (!q || typeof q !== 'object') return null;
    const snap = preSnap || captureVaultPreSnapshot(q);
    const round1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);
    const timeSpentMins = Math.round((Math.max(0, Number(timeSecs) || 0) / 60) * 10) / 10;

    // Reverse Elo-bridge EF nudge (+0.15 / -0.20) so SM-2 evaluates pre-solve EF once
    const preEF = Number.isFinite(snap.preSolveEF) ? snap.preSolveEF : (Number.isFinite(Number(q.easeFactor)) ? Number(q.easeFactor) : 2.5);
    const bridgedEF = Number(q.easeFactor);
    if (Number.isFinite(preEF) && Number.isFinite(bridgedEF) && preEF !== bridgedEF) {
        const up = Math.min(3.0, preEF + 0.15);
        const down = Math.max(1.3, preEF - 0.2);
        if (Math.abs(bridgedEF - up) < 1e-9 || Math.abs(bridgedEF - down) < 1e-9) {
            q.easeFactor = preEF;
        }
    }

    // Lock first-attempt accuracy on true first attempt only
    const vaultFirstReview = !Array.isArray(q.historyLogs) || q.historyLogs.length === 0;
    if (!q.firstAttemptResult && vaultFirstReview) {
        q.firstAttemptResult = isCorrect ? 'correct' : 'incorrect';
    }

    // Safe friction auto-default: 'PERFECT' only on correct solves; empty/unclassified on wrong solves
    const frictionUsed = (Array.isArray(frictionTypes) && frictionTypes.length > 0)
        ? [...frictionTypes]
        : (isCorrect ? ['PERFECT'] : []);

    // Early-review SR guard: if card is not due and reviewed < 12h ago, preserve interval & schedule
    const dueNow = getDueStatus(q);
    const isDue = Boolean(snap.preSolveDue || (dueNow && (dueNow.status === 'ready' || dueNow.status === 'due_soon')));
    const prevRevMs = snap.preLastReviewedAt ? Date.parse(snap.preLastReviewedAt) : 0;
    const isEarlyReview = !isDue && Number.isFinite(prevRevMs) && prevRevMs > 0 && (Date.now() - prevRevMs) < (12 * 3600 * 1000);

    const resultStr = isCorrect ? 'correct' : 'incorrect';
    const srResult = computeSR(q, {
        result: resultStr,
        autonomy,
        frictionTypes: frictionUsed,
        timeSpentMins,
    });

    let cortexSummary = null;
    if (!isEarlyReview) {
        const nowMs = Date.now();
        q.currentInterval = srResult.newInterval;
        q.easeFactor = srResult.newEaseFactor;
        q.nextReviewAt = srResult.nextReviewAt;
        q.isMastered = srResult.isMastered;

        try {
            if (snap.preSolveMemory) {
                const pm = snap.preSolveMemory;
                if (pm.stability === undefined) delete q.stability; else q.stability = pm.stability;
                if (pm.difficultyD === undefined) delete q.difficultyD; else q.difficultyD = pm.difficultyD;
                if (pm.reps === undefined) delete q.reps; else q.reps = pm.reps;
                if (pm.lapses === undefined) delete q.lapses; else q.lapses = pm.lapses;
                if (pm.lastReviewedAt === undefined) delete q.lastReviewedAt; else q.lastReviewedAt = pm.lastReviewedAt;
            }
            updateMemoryOnReview(q, {
                correct: Boolean(isCorrect),
                performanceQ: srResult.performanceQ,
                frictionWeight: srResult.frictionWeight,
                nowMs,
            });
            cortexSummary = commitCortexReview(q, snap.cortexSnapshot, {
                correct: Boolean(isCorrect),
                vaultFirst: vaultFirstReview,
            }, nowMs);
            const sched = scheduleNextReview(q, {
                nowMs,
                examDateMs: _examDateMsSafe(),
                chapterWeight: _cortexCtxChapterWeight,
                dailyLoadMap: _buildVaultLoadMap(nowMs),
                fuzz: Boolean(isCorrect),
                clampToExam: Boolean(isCorrect),
            });
            if (typeof sched === 'string') {
                let days = Math.max(0, (new Date(sched).getTime() - nowMs) / 86400000);
                if (!isCorrect) {
                    const lapseCap = snap.preInterval > 0 ? Math.max(1, Math.min(3, snap.preInterval * 0.5)) : 1.5;
                    days = Math.min(days, lapseCap);
                }
                if (Number.isFinite(days)) {
                    q.currentInterval = days;
                    q.nextReviewAt = new Date(nowMs + days * 86400000).toISOString();
                    q.isMastered = days >= 30 && (Number(q.difficultyD) || 5) <= 6.5 && Boolean(isCorrect);
                }
            }
        } catch (_) {}

        q.lastReviewedAt = new Date(nowMs).toISOString();
    } else {
        q.currentInterval = snap.preInterval;
        q.nextReviewAt = snap.preNextReviewAt;
        q.easeFactor = preEF;
        q.isMastered = snap.preIsMastered;
        if (snap.preLastReviewedAt) q.lastReviewedAt = snap.preLastReviewedAt;
    }

    if (!Array.isArray(q.historyLogs)) q.historyLogs = [];
    const logId = 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
    q.historyLogs.push({
        id: logId,
        timestamp: new Date().toISOString(),
        result: resultStr,
        autonomy,
        frictionTypes: JSON.stringify(frictionUsed),
        timeSpentMins,
        performanceQ: srResult.performanceQ,
        newInterval: Number(q.currentInterval) || 0,
        newEaseFactor: Number(q.easeFactor) || preEF,
        confidence: confidence || null,
        ageAtSolveDays: snap.cortexSnapshot ? round1(snap.cortexSnapshot.ageAtSolveDays) : null,
        dueAtMs: snap.cortexSnapshot ? snap.cortexSnapshot.dueMs : null,
        daysOverdue: snap.cortexSnapshot ? round1(snap.cortexSnapshot.daysOverdue) : null,
        rBefore: snap.cortexSnapshot ? Math.round(snap.cortexSnapshot.rBefore * 1000) / 1000 : null,
        sBefore: snap.cortexSnapshot ? Math.round(snap.cortexSnapshot.sBefore * 1000) / 1000 : null,
        ageClass: cortexSummary ? cortexSummary.ageClass : null,
        spacingCredit: cortexSummary ? Math.round(cortexSummary.spacingCredit * 1000) / 1000 : 0,
        earlyReviewGuarded: isEarlyReview,
        fromChubbyBlitz: true,
    });
    if (q.historyLogs.length > 30) q.historyLogs = q.historyLogs.slice(-30);

    q.srUpdatedAt = Date.now();

    const subjKey = normSubjKeyStrict(q.subject);
    try {
        if (isCorrect && subjKey && typeof window !== 'undefined' && typeof window.__ckBumpTodayFix === 'function') {
            window.__ckBumpTodayFix(subjKey);
        }
    } catch (_) {}

    if (isCorrect && q.status !== 'solved') {
        q.status = 'solved';
        if (subjKey) {
            changeCount(subjKey, 1);
            q._solvedCredit = (Number(q._solvedCredit) || 0) + 1;
        }
    } else if (!isCorrect) {
        q.status = 'error';
        if (subjKey) {
            const credit = Number(q._solvedCredit) || 0;
            if (credit > 0) {
                changeCount(subjKey, -credit);
                q._solvedCredit = 0;
            }
        }
    }

    let hbRes = null;
    try {
        if (typeof window !== 'undefined' && window.Heartbeat) {
            const act = Math.max(0, Number(activeSecs) || 0);
            if (!isCorrect && typeof window.Heartbeat.recordFastWrongAttempt === 'function') {
                window.Heartbeat.recordFastWrongAttempt(q, act);
            }
            if (typeof window.Heartbeat.recordProblemUnit === 'function') {
                hbRes = window.Heartbeat.recordProblemUnit(q, isCorrect ? 'solve' : 'dissection', {
                    wasAlreadySolved: snap.preSolveStatus === 'solved' || Boolean(q._hbEverSolved),
                    isDue: Boolean(snap.preSolveDue),
                    reason: q.errorReason,
                    note: q.dissectionNote,
                    activeSecs: act,
                    fromVaultDrawer: true,
                });
            }
        }
    } catch (_) {}

    _bumpBankRev();
    try { document.dispatchEvent(new CustomEvent('error-matrix:bank-mutated')); } catch (_) {}
    try { renderErrorMatrixFromBank(); } catch (_) {}
    try { renderChapterDecayGrid(); } catch (_) {}

    return {
        logId,
        earlyReviewGuarded: isEarlyReview,
        frictionUsed,
        hbRes,
    };
}

export function patchVaultLogFriction(qId, logId, { frictionTypes, errorReason } = {}) {
    if (qId == null) return false;
    const q = AppState.questionBank.find(item => item && item.id != null && String(item.id) === String(qId));
    if (!q) return false;

    let changed = false;
    if (Array.isArray(frictionTypes) && Array.isArray(q.historyLogs) && q.historyLogs.length > 0) {
        const idx = logId
            ? q.historyLogs.findIndex(l => l && String(l.id) === String(logId))
            : (q.historyLogs.length - 1);
        const targetIdx = idx >= 0 ? idx : (q.historyLogs.length - 1);
        if (q.historyLogs[targetIdx]) {
            q.historyLogs[targetIdx].frictionTypes = JSON.stringify(frictionTypes);
            changed = true;
        }
    }
    if (errorReason && ['conceptual', 'calculation', 'misread'].includes(errorReason)) {
        q.errorReason = errorReason;
        changed = true;
    }
    if (!changed) return false;

    q.srUpdatedAt = Date.now();
    _bumpBankRev();
    try { document.dispatchEvent(new CustomEvent('error-matrix:bank-mutated')); } catch (_) {}
    try { renderErrorMatrixFromBank(); } catch (_) {}
    try { renderChapterDecayGrid(); } catch (_) {}
    saveAllAsync().catch(console.error);
    return true;
}

if (typeof window !== 'undefined') {
    window.openPracticeDrawer = openPracticeDrawer;
    window.closePracticeDrawer = closePracticeDrawer;
    window.srSelectOption = srSelectOption;
    window.srConfirmAnswer = srConfirmAnswer;
    window.srSelfReport = srSelfReport;
    window.srRevealAnswer = srRevealAnswer;
    window.srToggleImage = srToggleImage;
    window.srToggleMetaDrawer = srToggleMetaDrawer;
    window.srToggleHint = srToggleHint;
    window.srSetResult = srSetResult;
    window.srSetAutonomy = srSetAutonomy;
    window.srToggleFriction = srToggleFriction;
    window.srToggleStopwatch = srToggleStopwatch;
    window.srToggleManualTime = srToggleManualTime;
    window.srUpdateManualTime = srUpdateManualTime;
    window.submitPracticeLog = submitPracticeLog;
    window.submitPracticeLogAndNext = submitPracticeLogAndNext;
    window.srPracticePrev = srPracticePrev;
    window.srPracticeNext = srPracticeNext;
    window.srOnNumericInput = srOnNumericInput;
    window.srOpenSolution = srOpenSolution;
    window._getActiveVaultQueue = _getActiveVaultQueue;
    window.setVaultViewMode = setVaultViewMode;
    window.toggleVaultGrouping = toggleVaultGrouping;
    window.toggleVaultChapter = toggleVaultChapter;
    window.practiceVaultChapter = practiceVaultChapter;
    window.startDailyFixQueue = startDailyFixQueue;
    if (!window.__matrixStudyTagListenerBound) {
        window.__matrixStudyTagListenerBound = true;
        document.addEventListener('jmax:study-tags-changed', () => {
            try {
                const container = document.getElementById('error-list-container');
                if (!container) return;
                const blocks = container.querySelectorAll('.error-block[data-qid]');
                if (!blocks.length) return;
                const map = buildQuestionTagMap(AppState.studyTags);
                blocks.forEach((el) => {
                    const qid = el.getAttribute('data-qid');
                    const line2 = el.querySelector('.sr-card-line2');
                    if (!qid || !line2) return;
                    const prev = line2.querySelector('.sr-card-stags');
                    if (prev) {
                        const prevSep = prev.previousElementSibling;
                        if (prevSep && prevSep.classList.contains('vrow-dot-sep')) prevSep.remove();
                        prev.remove();
                    }
                    const html = _renderVaultStudyTagsHtml(map.get(String(qid)) || []);
                    if (html) {
                        const bountyEl = line2.querySelector('.vrow-sub-bounty');
                        const sep = '<span class="vrow-dot-sep" aria-hidden="true">·</span>';
                        if (bountyEl) {
                            bountyEl.insertAdjacentHTML('beforebegin', html + sep);
                        } else {
                            line2.insertAdjacentHTML('beforeend', sep + html);
                        }
                    }
                });
            } catch (_) {}
        });
    }
}
