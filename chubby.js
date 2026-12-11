/**
 * chubby.js — CHUBBY Obsidian Horological Study Workbench for JEEMaxxing.
 *
 * Sketch-faithful layout:
 *   • Left Rail: TAGS & HISTORY (with QUERIES | BLITZES toggle inside History)
 *   • Idle Stage: Centered Ferrofluid Core + Sharp Hairline Ask Bar
 *   • Active Stage: Top Ask Bar + Docked Top-Right Ferro + 2–3 Col Question Card Grid
 *   • Universal Hold-to-Select -> Floating OPTION Dock (TAGS | BLITZ)
 *   • Multi-turn Hydrogen agent loop with rich telemetry, Blitz parity & Undo
 */

import {
    AppState,
    SessionFocus,
    idbGet,
    idbSet,
    saveAllAsync,
    flushSaves,
    mergeChubbyPractices,
    finalizeStaleChubbyPractices,
    getDailyHistory,
    todayLocalKey,
} from './storage.js';
import {
    DEFAULT_FILTERS,
    collectBankMeta,
    executeQuery,
    buildEvidencePack,
    buildHydrogenRequest,
    validateSynthesis,
    computeSnapshotDiff,
    generateSuggestedPrompts,
    generateLiveGreeting,
    formatDurationCompact,
    parseBlitzCommand,
    buildBlitzAutopsySummary,
    matchWakePhrase,
    truncateMathSafe,
    formatLockedCardTitle,
    isQuestionSolvedOrLogged,
    firstAttemptResult,
    getTierCode,
    collectPlanCandidateChapters,
    buildPlanBlueprint,
} from './chubby-engine.js';
import {
    routePromptWithApi,
    scoreEvidenceWithApi,
    scorePlanChaptersWithApi,
    scorePlanQuestionsWithApi,
    streamHydrogenSynthesis,
    runHydrogenAgentLoop,
    callDecisionSorterWithApi,
} from './chubby-api.js';
import {
    CHUBBY_TOOL_DECLARATIONS,
    parseFastAction,
    executeChubbyAction,
    undoChubbyAction,
} from './chubby-actions.js';
import {
    CHUBBY_AGENT_TOOL_DECLARATIONS,
    GATED_AGENT_TOOLS,
    readAppMap,
    buildAgentSystemPrompt,
    createTempMod,
    listTempMods,
    removeTempMod,
    clearAllTempMods,
    bootPinnedMods,
    pinMod,
    unpinMod,
    toggleModEnabled,
    disableAllMods,
    wipePinnedMods,
    isModSafeMode,
    getModSafeModeInfo,
    setModSafeMode,
    inspectDom,
    executeAppConsole,
    runChubbyOcrBatch,
    bulkImportQuestions,
    getOcrBatch,
} from './chubby-agent.js';
import {
    buildQuestionTagMap,
    parseIntelligentTagDate,
    upsertStudyTag,
    deleteStudyTag,
    formatShortDateLabel,
    isScheduledQuestionDone,
} from './study-tags.js';

const HISTORY_IDB_KEY = 'chubby_history';
const WAKE_PREF_KEY = 'jeemax_chubby_wake_v1';
const AGENT_MODE_PREF_KEY = 'jeemax_chubby_agent_mode';
const MAX_HISTORY_ENTRIES = 500;
const HOLD_DURATION_MS = 550;
const HOLD_MOVE_TOLERANCE_PX = 40;
const RETICLE_RADIUS = 44;
const RETICLE_CIRCUMFERENCE = 2 * Math.PI * RETICLE_RADIUS;

// ── Ferro Procedural Canvas Constants ────────────────────────────────────────

const STAGE = 360;
const XENON = [230, 244, 255];
const UV    = [168, 100, 255];
const CYAN  = [75, 226, 255];
const AMBER = [255, 198, 92];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp  = (a, b, k) => a + (b - a) * k;
const approach = (v, t, st) => (v < t ? Math.min(t, v + st) : Math.max(t, v - st));
const mix = (a, b, k) => [
    Math.round(lerp(a[0], b[0], k)),
    Math.round(lerp(a[1], b[1], k)),
    Math.round(lerp(a[2], b[2], k)),
];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function spring(x, v, target, k, d, dt) {
    v += (k * (target - x) - d * v) * dt;
    x += v * dt;
    return [x, v];
}
function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// ── Module State ─────────────────────────────────────────────────────────────

let _mounted = false;
let _isOpen = false;
let _isMiniOpen = false;
let _activeTab = 'ask'; // 'ask' | 'tags' | 'logbook'
let _historySubMode = 'queries'; // 'queries' | 'blitzes'
let _selectedTagId = null;
let _mood = 'idle'; // idle | listening | routing | exact | synthesizing | synthesized | offline | error
let _historyLoaded = false;
let _history = [];
let _noticeAck = false;
let _activeResult = null;
let _prevFilters = null;
let _workingSet = null; // { prompt, filters, resolvedChapter, questionIds }
let _sessionTurns = []; // Multi-turn Hydrogen conversation history
let _activePlan = null; // { totalMins, focusGoal, targetSubjects, blocks, allQuestionIds }
let _planGridSubject = 'all'; // 'all' | 'physics' | 'chemistry' | 'maths'
let _expandedPracticeId = null;
let _practiceFilter = 'all'; // 'all' | 'completed' | 'timed_out' | 'aborted'
let _abortController = null;
let _agentMode = (() => {
    try {
        return localStorage.getItem(AGENT_MODE_PREF_KEY) === 'classic' ? 'classic' : 'agent';
    } catch (_) {
        return 'agent';
    }
})();
let _attachedImages = []; // [{ id, name, mimeType, dataUrl, sizeKb }]
let _pendingApproval = null; // { resolve, kind, signal }
let _blockedTimer = null;
let _closeTimer = null;
let _focusTimer = null;
let _miniCloseTimer = null;
let _miniFocusTimer = null;
let _miniDictating = false;
let _miniRec = null;
let _fullDictating = false;
let _wakeEnabled = false;
let _wakeState = 'off';
let _wakeRec = null;
let _wakeRestartTimer = null;
let _wakeCooldownUntil = 0;
let _wakeInterimTimer = null;
let _wakeGestureArmed = false;
let _logFilter = 'all';
let _logSearch = '';

let _ferroRaf = 0;
let _ferroLastMs = 0;
let _ferroPtr = null;
const _ferro = {
    mood: 'idle',
    moodSince: 0,
    mt: 0,
    think: 0,
    happy: 0,
    listening: 0,
    gx: 0, gy: 0, gvx: 0, gvy: 0,
    blink: 1,
    blinkAt: -10,
    nextBlink: 1.4,
    inside: false,
    lx: STAGE / 2,
    ly: STAGE / 2,
    pokeAt: -10,
    offline: false,
    L: {},
};

let _holdState = {
    active: false,
    source: null,
    startTime: 0,
    rafId: 0,
    timerId: 0,
    midTicked: false,
    cx: 0,
    cy: 0,
    p0: { x: 0, y: 0 },
    p1: { x: 0, y: 0 },
    starts: [],
};
const _touchPointers = new Map();
let _holdBlockTimer = null;

// ── Safe HTML, Citation & Markdown Formatting ────────────────────────────────

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildEvidenceLookup(evidencePack, rows) {
    const map = new Map();
    const add = (r) => {
        if (!r) return;
        const id = String(r.qid || r.id || '').trim();
        if (!id || map.has(id)) return;
        const ch = String(r.chapter || 'General').replace(/\s+/g, ' ').trim();
        const shortCh = ch.length > 18 ? ch.slice(0, 16) + '…' : ch;
        const tier = r.tier && r.tier !== 'Unrated' ? r.tier : '';
        const t = Number(r.timeTakenSecs ?? r.timeTaken) || 0;
        const labelParts = [shortCh, tier, t > 0 ? formatDurationCompact(t) : ''].filter(Boolean);
        map.set(id, labelParts.join(' · ') || id);
    };
    if (evidencePack && Array.isArray(evidencePack.evidenceRows)) {
        evidencePack.evidenceRows.forEach(add);
    }
    if (Array.isArray(rows)) rows.forEach(add);
    return map;
}

function renderSafeSynthesisHtml(rawText, verifiedQids, evidenceLookup = null) {
    const allowed = new Set(Array.isArray(verifiedQids) ? verifiedQids : []);
    const escaped = escapeHtml(rawText || '');

    const inlineFormat = (line) => {
        let out = line
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>')
            .replace(/`([^`]+)`/g, '<code>$1</code>');
        out = out.replace(/\[([A-Za-z0-9_.:-]{3,64})\]/g, (full, id) => {
            if (allowed.has(id)) {
                const label = (evidenceLookup && evidenceLookup.get(id)) || id;
                return `<button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(id)}" title="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
            }
            return full;
        });
        return out;
    };

    const lines = escaped.split(/\r?\n/);
    const htmlParts = [];
    let listType = null;
    const closeList = () => {
        if (listType) {
            htmlParts.push(`</${listType}>`);
            listType = null;
        }
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            closeList();
            continue;
        }
        const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
        const olMatch = line.match(/^(\d+)\.\s+(.+)$/);
        if (headingMatch) {
            closeList();
            htmlParts.push(`<h4>${inlineFormat(headingMatch[1])}</h4>`);
        } else if (/^[-*_]{3,}$/.test(line)) {
            closeList();
            htmlParts.push('<hr class="chubby-synth-hr" />');
        } else if (/^[-*•]\s+/.test(line)) {
            if (listType !== 'ul') { closeList(); htmlParts.push('<ul>'); listType = 'ul'; }
            htmlParts.push(`<li>${inlineFormat(line.replace(/^[-*•]\s+/, ''))}</li>`);
        } else if (olMatch) {
            if (listType !== 'ol') {
                closeList();
                const startNum = parseInt(olMatch[1], 10);
                htmlParts.push(startNum > 1 ? `<ol start="${startNum}">` : '<ol>');
                listType = 'ol';
            }
            htmlParts.push(`<li>${inlineFormat(olMatch[2])}</li>`);
        } else {
            closeList();
            htmlParts.push(`<p>${inlineFormat(line)}</p>`);
        }
    }
    closeList();
    return htmlParts.join('') || '<p>No response returned.</p>';
}

// ── Active Timer / Enforcement Lockout Guard ─────────────────────────────────

export function getBlockReason() {
    try {
        if (AppState.practiceTimer) return 'ACTIVE QUESTION TIMER';
        if (SessionFocus && typeof SessionFocus.has === 'function') {
            if (SessionFocus.has('practice')) return 'ACTIVE PRACTICE SESSION';
            if (SessionFocus.has('vault-drawer')) return 'ACTIVE VAULT REVIEW';
        }
        if (typeof document !== 'undefined') {
            const b = document.body;
            if (b && b.classList.contains('pq-active')) return 'ACTIVE QUESTION TIMER';
            if (b && b.classList.contains('mock-running')) return 'MOCK EXAM RUNNING';
            if (document.getElementById('sr-practice-overlay')) return 'ACTIVE VAULT REVIEW';
            const enforcers = ['timer-notify-modal', 'checkpoint-modal', 'crop-modal', 'bounty-modal'];
            for (const id of enforcers) {
                const el = document.getElementById(id);
                if (el && el.classList.contains('active') && el.style.display !== 'none') {
                    return 'ACTIVE SESSION LOCK';
                }
            }
        }
        if (typeof window !== 'undefined') {
            if (window._mockRunnerActive) return 'MOCK EXAM RUNNING';
            if (window.Heartbeat && typeof window.Heartbeat.isFlatlined === 'function' && window.Heartbeat.isFlatlined()) {
                return 'HEARTBEAT FLATLINED';
            }
        }
        if (AppState.bountyMode) return 'BOUNTY HUNT ACTIVE';
    } catch (_) {}
    return null;
}

export function isChubbyBlocked() {
    return getBlockReason() !== null;
}

function showBlockedWhisper(reason) {
    ensureMounted();
    const el = document.getElementById('chubby-blocked-whisper');
    if (!el) return;
    el.innerHTML = `<span>CHUBBY LOCKED · ${escapeHtml(reason)}</span>`;
    el.classList.add('is-visible');
    if (_blockedTimer) clearTimeout(_blockedTimer);
    _blockedTimer = setTimeout(() => {
        el.classList.remove('is-visible');
    }, 1900);
}

// ── FERRO: Refined Obsidian Magnetic Ferrofluid Core ─────────────────────────

function drawFerro(ctx, t, dt, s) {
    const L = s.L;
    if (!L.init) {
        L.init = 1;
        L.sq = 1; L.sqV = 0;
        L.spikeAmt = 0; L.spikeV = 0;
        L.magAng = -Math.PI / 2;
        L.magPull = 0;
        L.drops = [];
        L.lastHappy = false;
        L.lastPoke = 0;
    }

    const W = STAGE, cx = W / 2;
    const pokeAgo = t - s.pokeAt;
    const poked = pokeAgo < 0.65;
    if (s.pokeAt !== L.lastPoke) {
        L.lastPoke = s.pokeAt;
        L.sqV -= 4.8;
        L.spikeV += 5.5;
        for (let i = 0; i < 6; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 70 + Math.random() * 80;
            L.drops.push({ a, dist: 56, v: spd, r: 3.5 + Math.random() * 3.5, life: 1 });
        }
    }
    if (s.mood === 'happy' && !L.lastHappy) {
        for (let i = 0; i < 8; i++) {
            const a = -Math.PI * 0.9 + (i / 7) * Math.PI * 0.8 + (Math.random() - 0.5) * 0.14;
            L.drops.push({ a, dist: 52, v: 90 + Math.random() * 55, r: 3.5 + Math.random() * 3.5, life: 1 });
        }
    }
    L.lastHappy = s.mood === 'happy';

    let sqTarget = 1 + 0.024 * Math.sin(t * 2.2);
    let hop = 0;
    if (s.mood === 'happy') {
        const ph = (s.mt * 2.1) % 1;
        sqTarget = ph < 0.16 ? 0.86 : (ph < 0.48 ? 1.09 : 1);
        hop = ph > 0.14 ? Math.sin(((ph - 0.14) / 0.86) * Math.PI) * 14 : 0;
    }
    [L.sq, L.sqV] = spring(L.sq, L.sqV, sqTarget, 220, 9.5, dt);

    const spikeTarget = s.think * 1.0 + (s.inside ? 0.45 : 0.1);
    [L.spikeAmt, L.spikeV] = spring(L.spikeAmt, L.spikeV, spikeTarget, 115, 9, dt);

    const cy = W * 0.54 - hop + Math.sin(t * 1.8) * 2.5;
    const baseAccent = s.offline ? AMBER : CYAN;
    const accent = mix(mix(baseAccent, UV, s.think * 0.85), XENON, s.happy * 0.45);

    if (s.inside) {
        const dx = s.lx - cx, dy = s.ly - cy;
        L.magAng = Math.atan2(dy, dx);
        const dist = Math.hypot(dx, dy);
        L.magPull = approach(L.magPull, clamp(1 - dist / 190, 0.15, 1), dt * 4.5);
    } else {
        L.magPull = approach(L.magPull, 0, dt * 3.0);
    }

    // Subtle floor pool
    const poolG = ctx.createRadialGradient(cx, W * 0.78, 6, cx, W * 0.78, 82);
    poolG.addColorStop(0, rgba(accent, clamp(0.18 - hop * 0.004, 0.05, 0.2)));
    poolG.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = poolG;
    ctx.beginPath();
    ctx.ellipse(cx, W * 0.78, 76 - hop * 0.4, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sonar / magnetic pulse rings when listening or thinking
    if (s.listening > 0.05 || s.think > 0.05) {
        const ringAlpha = Math.max(s.listening, s.think);
        const ringCol = s.think > s.listening ? UV : CYAN;
        ctx.save();
        for (let k = 0; k < 2; k++) {
            const ph = ((t * 0.88 + k * 0.5) % 1);
            const rr = 68 + ph * 64;
            ctx.strokeStyle = rgba(ringCol, (1 - ph) * 0.32 * ringAlpha);
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(cx, cy + 3, rr, rr * 0.8, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();
    }

    // Polar Ferrofluid Silhouette Path
    const sy = L.sq, sx = 1 / Math.sqrt(sy);
    const N = 128;
    const pts = [];
    const baseR = 64;
    for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const bottomWeight = 1 + 0.09 * Math.sin(a) + 0.04 * Math.cos(2 * a);
        const topMask = clamp(0.35 + 0.65 * Math.max(0, -Math.sin(a)), 0.22, 1);
        const wave1 = Math.pow(Math.max(0, Math.sin(a * 9 + t * (2.3 + s.think * 4.5))), 2.6);
        const wave2 = Math.pow(Math.max(0, Math.sin(a * 13 - t * (1.7 + s.think * 3.8))), 3.0);
        const spike = (wave1 * 15 + wave2 * 9) * clamp(L.spikeAmt, 0, 1.5) * topMask;

        const angDiff = Math.atan2(Math.sin(a - L.magAng), Math.cos(a - L.magAng));
        const pullGauss = Math.exp(-(angDiff * angDiff) / 0.22);
        const magBulge = pullGauss * L.magPull * (14 + 7 * Math.pow(Math.max(0, Math.cos(angDiff * 14)), 2));
        const pokeRipple = poked ? Math.sin(a * 8 + pokeAgo * 22) * Math.exp(-pokeAgo * 4.5) * 9 : 0;

        const r = baseR * bottomWeight + spike + magBulge + pokeRipple;
        pts.push([cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy * 0.93]);
    }

    const blob = new Path2D();
    for (let i = 0; i < N; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % N];
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5;
        if (i === 0) blob.moveTo(mx, my);
        else blob.quadraticCurveTo(p0[0], p0[1], mx, my);
    }
    blob.closePath();

    ctx.save();
    ctx.shadowColor = rgba(accent, 0.28 + s.think * 0.22);
    ctx.shadowBlur = 24;
    const metalG = ctx.createRadialGradient(cx - 24, cy - 30, 6, cx, cy, 98);
    metalG.addColorStop(0, '#36425e');
    metalG.addColorStop(0.28, '#141a28');
    metalG.addColorStop(0.68, '#070910');
    metalG.addColorStop(1, '#010205');
    ctx.fillStyle = metalG;
    ctx.fill(blob);
    ctx.restore();

    ctx.save();
    ctx.clip(blob);

    const underG = ctx.createRadialGradient(cx + s.gx * 18, cy + 54, 4, cx, cy + 48, 72);
    underG.addColorStop(0, rgba(accent, 0.34));
    underG.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = underG;
    ctx.fillRect(cx - 120, cy - 120, 240, 240);

    ctx.fillStyle = 'rgba(230, 246, 255, 0.14)';
    ctx.beginPath();
    ctx.ellipse(cx - 26 + s.gx * 5, cy - 32 * sy, 26, 10, -0.52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
    ctx.beginPath();
    ctx.ellipse(cx - 32 + s.gx * 5, cy - 36 * sy, 9.5, 3.5, -0.52, 0, Math.PI * 2);
    ctx.fill();

    if (L.magPull > 0.05) {
        const mx = cx + Math.cos(L.magAng) * 66;
        const my = cy + Math.sin(L.magAng) * 60;
        const mg = ctx.createRadialGradient(mx, my, 2, mx, my, 46);
        mg.addColorStop(0, rgba(CYAN, 0.4 * L.magPull));
        mg.addColorStop(1, rgba(CYAN, 0));
        ctx.fillStyle = mg;
        ctx.fillRect(cx - 120, cy - 120, 240, 240);
    }
    ctx.restore();

    ctx.strokeStyle = rgba(mix(XENON, accent, 0.55), 0.52);
    ctx.lineWidth = 1.5;
    ctx.stroke(blob);

    // Ferrofluid Droplets
    L.drops = L.drops.filter(d => d.life > 0);
    for (const d of L.drops) {
        d.life -= dt * 1.15;
        d.v -= 220 * dt;
        d.dist = Math.max(40, d.dist + d.v * dt);
        const dx = cx + Math.cos(d.a) * d.dist;
        const dy = cy + Math.sin(d.a) * d.dist * 0.9;
        const rad = d.r * clamp(d.life * 1.4, 0, 1);
        if (rad > 0.6) {
            const dg = ctx.createRadialGradient(dx - rad * 0.3, dy - rad * 0.3, 0.5, dx, dy, rad);
            dg.addColorStop(0, '#c8e4ff');
            dg.addColorStop(0.5, rgba(accent, 0.9));
            dg.addColorStop(1, '#0d1220');
            ctx.fillStyle = dg;
            ctx.beginPath();
            ctx.arc(dx, dy, rad, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // Precision Horological Optical Eyes (Zero anime blush / cartoon mouth)
    const fx = cx + s.gx * 15;
    const fy = cy - 2 * sy + s.gy * 9;
    const eyeCol = s.offline ? AMBER : mix(mix(XENON, CYAN, 0.45), UV, s.think * 0.78);

    ctx.save();
    ctx.shadowColor = rgba(eyeCol, 0.9);
    ctx.shadowBlur = 14;
    ctx.fillStyle = rgba(eyeCol, 1);
    ctx.strokeStyle = rgba(eyeCol, 1);
    ctx.lineCap = 'round';

    for (const side of [-1, 1]) {
        const ex = fx + side * 19;
        if (poked) {
            ctx.lineWidth = 3.0;
            ctx.beginPath();
            ctx.moveTo(ex - side * 7, fy - 5);
            ctx.lineTo(ex + side * 5, fy);
            ctx.lineTo(ex - side * 7, fy + 5);
            ctx.stroke();
        } else if (s.offline) {
            ctx.lineWidth = 3.0;
            ctx.beginPath();
            ctx.moveTo(ex - 7, fy);
            ctx.lineTo(ex + 7, fy);
            ctx.stroke();
        } else {
            const w = lerp(9.5, 13, Math.max(s.think, s.happy * 0.6));
            const h = Math.max(2.6, lerp(13.5, 4.5, s.think) * Math.max(0.08, s.blink));
            ctx.save();
            ctx.translate(ex, fy);
            roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) / 2);
            ctx.fill();
            ctx.restore();
        }
    }

    // Subtle horological horizontal aperture line instead of a cartoon mouth
    ctx.shadowBlur = 6;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = rgba(eyeCol, 0.55);
    ctx.beginPath();
    if (s.think > 0.4) {
        const pulseW = 10 + 4 * Math.sin(t * 7);
        ctx.moveTo(fx - pulseW, fy + 16);
        ctx.lineTo(fx + pulseW, fy + 16);
    } else {
        ctx.moveTo(fx - 7, fy + 16);
        ctx.lineTo(fx + 7, fy + 16);
    }
    ctx.stroke();
    ctx.restore();
}

function isReducedMotion() {
    try {
        if (document.documentElement.classList.contains('fx-effects-off')) return true;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch (_) {}
    return false;
}

function renderFerroFrame(nowMs) {
    const canvas = _isMiniOpen
        ? document.getElementById('chubby-mini-canvas')
        : document.getElementById('chubby-bot-canvas');
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetSize = Math.round(STAGE * dpr);
    if (canvas.width !== targetSize || canvas.height !== targetSize) {
        canvas.width = targetSize;
        canvas.height = targetSize;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dt = _ferroLastMs ? Math.min(0.05, Math.max(0.001, (nowMs - _ferroLastMs) / 1000)) : 0.016;
    _ferroLastMs = nowMs;
    const t = nowMs / 1000;

    _ferro.mt = t - _ferro.moodSince;
    _ferro.think = approach(_ferro.think, _ferro.mood === 'think' ? 1 : 0, dt * 3.6);
    _ferro.happy = approach(_ferro.happy, _ferro.mood === 'happy' ? 1 : 0, dt * 4.8);
    _ferro.listening = approach(_ferro.listening, (_mood === 'listening' && (_miniDictating || _fullDictating)) ? 1 : 0, dt * 4.2);

    if (t >= _ferro.nextBlink) {
        _ferro.blinkAt = t;
        _ferro.nextBlink = t + (Math.random() < 0.22 ? 0.28 : 2.2 + Math.random() * 3.6);
    }
    const bk = (t - _ferro.blinkAt) / 0.16;
    _ferro.blink = bk >= 0 && bk < 1 ? 1 - Math.sin(bk * Math.PI) : 1;

    const r = canvas.getBoundingClientRect();
    let tgx, tgy;
    if (_ferroPtr && r.width > 0) {
        tgx = clamp((_ferroPtr.x - (r.left + r.width / 2)) / 240, -1, 1);
        tgy = clamp((_ferroPtr.y - (r.top + r.height / 2)) / 240, -1, 1);
        _ferro.inside = _ferroPtr.x >= r.left && _ferroPtr.x <= r.right && _ferroPtr.y >= r.top && _ferroPtr.y <= r.bottom;
        _ferro.lx = ((_ferroPtr.x - r.left) / r.width) * STAGE;
        _ferro.ly = ((_ferroPtr.y - r.top) / r.height) * STAGE;
    } else {
        tgx = Math.sin(t * 0.55) * 0.35;
        tgy = Math.sin(t * 0.41) * 0.22;
        _ferro.inside = false;
    }
    tgx = lerp(tgx, 0.55 * Math.sin(t * 1.1), _ferro.think * 0.5);
    tgy = lerp(tgy, -0.55, _ferro.think * 0.7);
    [_ferro.gx, _ferro.gvx] = spring(_ferro.gx, _ferro.gvx, tgx, 85, 13, dt);
    [_ferro.gy, _ferro.gvy] = spring(_ferro.gy, _ferro.gvy, tgy, 85, 13, dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, STAGE, STAGE);
    ctx.save();
    drawFerro(ctx, t, dt, _ferro);
    ctx.restore();
}

function startFerroLoop() {
    if (_ferroRaf) return;
    _ferroLastMs = performance.now();
    renderFerroFrame(_ferroLastMs);
    if (isReducedMotion()) return;
    const loop = (now) => {
        if (!_isOpen && !_isMiniOpen) { _ferroRaf = 0; return; }
        renderFerroFrame(now);
        _ferroRaf = requestAnimationFrame(loop);
    };
    _ferroRaf = requestAnimationFrame(loop);
}

function stopFerroLoop() {
    if (_ferroRaf) {
        cancelAnimationFrame(_ferroRaf);
        _ferroRaf = 0;
    }
    _ferroLastMs = 0;
}

// ── DOM Construction (Sketch-Faithful Obsidian Workbench) ────────────────────

function ensureMounted() {
    if (_mounted && document.getElementById('chubby-overlay') && document.getElementById('chubby-mini-modal')) return;
    _mounted = true;

    if (!document.getElementById('chubby-hold-layer')) {
        const layer = document.createElement('div');
        layer.id = 'chubby-hold-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `
            <div id="chubby-hold-scrim"></div>
            <svg id="chubby-hold-svg">
                <line class="chubby-hold-tether" id="chubby-hold-tether" x1="0" y1="0" x2="0" y2="0"></line>
                <circle class="chubby-hold-finger" id="chubby-hold-f0-outer" cx="0" cy="0" r="28"></circle>
                <circle class="chubby-hold-finger-inner" id="chubby-hold-f0-inner" cx="0" cy="0" r="4"></circle>
                <circle class="chubby-hold-finger" id="chubby-hold-f1-outer" cx="0" cy="0" r="28"></circle>
                <circle class="chubby-hold-finger-inner" id="chubby-hold-f1-inner" cx="0" cy="0" r="4"></circle>
            </svg>
            <div id="chubby-hold-reticle">
                <svg viewBox="0 0 112 112" width="112" height="112">
                    <circle class="chubby-reticle-track" cx="56" cy="56" r="${RETICLE_RADIUS}"></circle>
                    <circle class="chubby-reticle-arc" id="chubby-reticle-arc" cx="56" cy="56" r="${RETICLE_RADIUS}"
                        stroke-dasharray="${RETICLE_CIRCUMFERENCE.toFixed(2)}"
                        stroke-dashoffset="${RETICLE_CIRCUMFERENCE.toFixed(2)}"></circle>
                    <g id="chubby-reticle-core" class="chubby-reticle-core">
                        <path d="M43 58 C43 46, 69 46, 69 58 C69 66, 63 68, 56 68 C49 68, 43 66, 43 58 Z"></path>
                        <rect x="49" y="54" width="3.5" height="5" rx="1.5" fill="#7dd3fc" stroke="none"></rect>
                        <rect x="59.5" y="54" width="3.5" height="5" rx="1.5" fill="#7dd3fc" stroke="none"></rect>
                    </g>
                </svg>
                <span id="chubby-hold-pct">CHUBBY · 0%</span>
            </div>
        `;
        document.body.appendChild(layer);
    }

    if (!document.getElementById('chubby-blocked-whisper')) {
        const w = document.createElement('div');
        w.id = 'chubby-blocked-whisper';
        w.setAttribute('role', 'status');
        w.setAttribute('aria-live', 'polite');
        document.body.appendChild(w);
    }

    if (!document.getElementById('chubby-overlay')) {
        const ov = document.createElement('div');
        ov.id = 'chubby-overlay';
        ov.setAttribute('role', 'dialog');
        ov.setAttribute('aria-modal', 'true');
        ov.setAttribute('aria-label', 'Chubby Study Workbench');
        ov.setAttribute('data-lane', 'exact');
        ov.setAttribute('data-state', 'idle');
        ov.hidden = true;

        ov.innerHTML = `
            <div class="chubby-workbench">
                <aside class="chubby-rail" id="chubby-rail">
                    <div class="chubby-rail-top">
                        <div class="chubby-rail-brand">
                            <span class="chubby-rail-title">CHUBBY</span>
                            <span class="chubby-rail-dot" aria-hidden="true"></span>
                        </div>
                        <nav class="chubby-rail-nav" aria-label="Chubby views">
                            <button type="button" class="chubby-rail-btn is-active" id="chubby-tab-ask">
                                <span>ASK</span>
                            </button>
                            <button type="button" class="chubby-rail-btn" id="chubby-tab-tags">
                                <span>TAGS</span>
                                <span class="chubby-rail-count" id="chubby-tags-count">0</span>
                            </button>
                            <button type="button" class="chubby-rail-btn" id="chubby-tab-logbook">
                                <span>HISTORY</span>
                                <span class="chubby-rail-count" id="chubby-log-count">0</span>
                            </button>
                            <button type="button" class="chubby-rail-btn" id="chubby-tab-mods">
                                <span>MODS</span>
                                <span class="chubby-rail-count" id="chubby-mods-count">0</span>
                            </button>
                        </nav>
                    </div>
                    <div class="chubby-rail-foot">
                        <button type="button" class="chubby-rail-util" id="chubby-new-btn" title="New prompt / clear view">
                            <span>NEW</span><span class="chubby-hide-mob">CLR</span>
                        </button>
                        <button type="button" class="chubby-rail-util is-agent" id="chubby-mode-toggle" title="Toggle Hydrogen-first Agent mode vs Classic router">
                            <span>AGENT</span>
                        </button>
                        <button type="button" class="chubby-rail-util chubby-mods-pill" id="chubby-mods-pill" title="Clear active session mods" hidden>
                            <span>MODS · 0</span>
                        </button>
                        <button type="button" class="chubby-rail-util" id="chubby-open-schedule-btn" title="Open Void Schedule Calendar">
                            <span>SCHEDULE</span><span class="chubby-hide-mob">↗</span>
                        </button>
                        <button type="button" class="chubby-rail-util" id="chubby-wake-toggle" hidden>WAKE OFF</button>
                        <button type="button" class="chubby-rail-util" id="chubby-close-btn" aria-label="Close Chubby">
                            <span>ESC</span>
                        </button>
                    </div>
                </aside>

                <main class="chubby-main" id="chubby-body">
                    <section id="chubby-ask-pane" data-stage-mode="idle">
                        <div class="chubby-stage-header">
                            <div class="chubby-prompt-wrap">
                                <form class="chubby-prompt-form" id="chubby-prompt-form" autocomplete="off">
                                    <span class="chubby-prompt-prefix" aria-hidden="true">&gt;</span>
                                    <input id="chubby-input" type="text" maxlength="400"
                                        placeholder="Ask Chubby anything..."
                                        aria-label="Ask Chubby a question about your study stats" />
                                    <button type="button" class="chubby-photo-btn" id="chubby-photo-btn" title="Attach question photos for OCR (uses multimodal OCR hierarchy)">IMG</button>
                                    <input type="file" id="chubby-photo-input" accept="image/*" multiple hidden />
                                    <button type="submit" class="chubby-ask-btn" id="chubby-ask-btn" aria-label="Ask Chubby">↵</button>
                                </form>
                                <div class="chubby-attachments-bar" id="chubby-attachments-bar" hidden></div>
                                <div id="chubby-hydrogen-bar" aria-hidden="true"></div>
                                <div class="chubby-thread-bar" id="chubby-thread-bar" hidden></div>
                            </div>
                            <div class="chubby-stage-ferro" id="chubby-stage">
                                <div class="chubby-stage-whisper" id="chubby-stage-whisper"></div>
                                <canvas id="chubby-bot-canvas" data-mood="idle" title="Click to poke Ferro"></canvas>
                            </div>
                        </div>

                        <p class="chubby-live-greeting" id="chubby-live-greeting" hidden></p>
                        <div class="chubby-whispers" id="chubby-lenses-wrap" hidden></div>
                        <div class="chubby-whispers" id="chubby-suggestions-wrap"></div>

                        <div id="chubby-result-slot"></div>
                    </section>

                    <section id="chubby-tags-pane" hidden></section>
                    <section id="chubby-logbook-pane" hidden></section>
                    <section id="chubby-mods-pane" hidden></section>
                </main>
            </div>
        `;

        document.body.appendChild(ov);
        bindOverlayEvents(ov);
    }

    if (!document.getElementById('chubby-wake-pill')) {
        const srSupported = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.id = 'chubby-wake-pill';
        pill.className = 'chubby-wake-pill';
        pill.setAttribute('data-wake-state', srSupported ? _wakeState : 'unsupported');
        pill.setAttribute('aria-pressed', 'false');
        pill.title = 'Toggle hands-free "Hey Chubby" voice listener';
        pill.hidden = !srSupported;
        pill.innerHTML = `<span class="chubby-wake-dot" aria-hidden="true"></span><span class="chubby-wake-lbl">HEY CHUBBY</span>`;
        pill.addEventListener('click', () => { toggleWakeWord(); });
        document.body.appendChild(pill);
    }

    if (!document.getElementById('chubby-mini-modal')) {
        const srSupported = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
        const mini = document.createElement('div');
        mini.id = 'chubby-mini-modal';
        mini.setAttribute('role', 'dialog');
        mini.setAttribute('aria-modal', 'true');
        mini.setAttribute('aria-label', 'Hey Chubby');
        mini.setAttribute('data-lane', 'exact');
        mini.setAttribute('data-state', 'idle');
        mini.hidden = true;
        mini.innerHTML = `
            <div class="chubby-mini-card" id="chubby-mini-card">
                <header class="chubby-mini-head">
                    <span class="chubby-mini-badge">
                        <i class="chubby-mini-dot" aria-hidden="true"></i>
                        <span id="chubby-mini-status-lbl">HEY CHUBBY</span>
                    </span>
                    <div class="chubby-mini-head-actions">
                        <button type="button" class="chubby-mini-icon-btn" id="chubby-mini-expand" title="Expand to full Chubby">EXPAND ↗</button>
                        <button type="button" class="chubby-mini-icon-btn" id="chubby-mini-close" aria-label="Close Hey Chubby">✕</button>
                    </div>
                </header>
                <div class="chubby-mini-stage" id="chubby-mini-stage">
                    <canvas id="chubby-mini-canvas" data-mood="idle" title="Click to poke Ferro"></canvas>
                    <div class="chubby-mini-whisper" id="chubby-mini-whisper"></div>
                </div>
                <div class="chubby-mini-reply" id="chubby-mini-reply" hidden></div>
                <form class="chubby-mini-form" id="chubby-mini-form" autocomplete="off">
                    <input id="chubby-mini-input" type="text" maxlength="400"
                        placeholder="Ask or speak to Chubby..."
                        aria-label="Ask Chubby" />
                    <button type="button" class="chubby-mini-mic-btn" id="chubby-mini-mic" aria-label="Voice input" title="Speak" ${srSupported ? '' : 'hidden'}>●</button>
                    <button type="submit" class="chubby-mini-send-btn" id="chubby-mini-ask-btn" aria-label="Send">↵</button>
                </form>
            </div>
        `;
        document.body.appendChild(mini);
        bindMiniEvents(mini);
    }

    syncWakeUi();
    syncAgentModeUi();
    syncModsPill();
    renderAttachmentsBar();
    updateTagsCountBadge();
}

function syncStageMode() {
    const askPane = document.getElementById('chubby-ask-pane');
    if (askPane) {
        askPane.setAttribute('data-stage-mode', _activeResult ? 'active' : 'idle');
    }
}

function setMood(mood, whisperText) {
    _mood = mood || 'idle';
    const canvas = document.getElementById('chubby-bot-canvas');
    const ov = document.getElementById('chubby-overlay');
    const whisper = document.getElementById('chubby-stage-whisper');
    const miniModal = document.getElementById('chubby-mini-modal');
    const miniCanvas = document.getElementById('chubby-mini-canvas');
    const miniWhisper = document.getElementById('chubby-mini-whisper');
    const miniStatusLbl = document.getElementById('chubby-mini-status-lbl');

    const nowS = performance.now() / 1000;
    const isSynth = _mood === 'synthesizing' || _mood === 'synthesized';

    let nextFerro = 'idle';
    if (_mood === 'routing' || _mood === 'synthesizing') nextFerro = 'think';
    else if (_mood === 'exact' || _mood === 'synthesized') nextFerro = 'happy';
    else nextFerro = 'idle';

    if (_ferro.mood !== nextFerro) {
        _ferro.mood = nextFerro;
        _ferro.moodSince = nowS;
    }
    _ferro.offline = _mood === 'offline';
    if (_mood === 'error') {
        _ferro.pokeAt = nowS;
    }

    const offlineFlag = isOfflineNow() ? '1' : '0';
    const laneName = isSynth ? 'synthesis' : 'exact';
    if (canvas) canvas.setAttribute('data-mood', _mood);
    if (ov) {
        ov.setAttribute('data-lane', laneName);
        ov.setAttribute('data-state', _mood);
        ov.setAttribute('data-offline', offlineFlag);
    }
    if (miniCanvas) miniCanvas.setAttribute('data-mood', _mood);
    if (miniModal) {
        miniModal.setAttribute('data-lane', laneName);
        miniModal.setAttribute('data-state', _mood);
        miniModal.setAttribute('data-offline', offlineFlag);
    }
    if (miniStatusLbl) {
        if (_mood === 'listening') miniStatusLbl.textContent = _miniDictating ? 'LISTENING' : 'HEY CHUBBY';
        else if (_mood === 'routing' || _mood === 'synthesizing') miniStatusLbl.textContent = 'THINKING';
        else if (_mood === 'offline') miniStatusLbl.textContent = 'OFFLINE';
        else if (_mood === 'exact' || _mood === 'synthesized') miniStatusLbl.textContent = 'READY';
        else if (_mood === 'error') miniStatusLbl.textContent = 'ERROR';
        else miniStatusLbl.textContent = 'HEY CHUBBY';
    }
    const applyWhisper = (el) => {
        if (!el || whisperText === undefined) return;
        const isThinking = _mood === 'routing' || _mood === 'synthesizing';
        el.classList.toggle('is-thinking', isThinking && Boolean(whisperText));
        if (isThinking && whisperText) {
            el.innerHTML = `<span class="chubby-pulse-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="chubby-thinking-text">${escapeHtml(whisperText)}</span>`;
        } else {
            el.textContent = whisperText || '';
        }
    };
    applyWhisper(whisper);
    applyWhisper(miniWhisper);
    if ((_isOpen || _isMiniOpen) && isReducedMotion()) {
        renderFerroFrame(performance.now());
    }
}

function isOfflineNow() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
}

// ── Live Viewport Context & Snapshot ─────────────────────────────────────────

function getViewportContext() {
    try {
        if (typeof document === 'undefined') return {};
        const activeView = document.querySelector('.view-section.active');
        const activeTab = activeView ? (activeView.id || '').replace(/^view-/, '') : 'void';
        const chapHead = document.getElementById('chapter-detail-title') || document.getElementById('current-chapter-title');
        const activeChapter = chapHead && chapHead.textContent ? chapHead.textContent.trim() : null;
        const lastQId = AppState.currentQ && AppState.currentQ.id != null ? String(AppState.currentQ.id) : null;
        return { activeTab, activeChapter, lastQuestionId: lastQId };
    } catch (_) {
        return {};
    }
}

async function buildDataSnapshot(rawPrompt = '') {
    let dailyHistory = [];
    try {
        dailyHistory = await getDailyHistory();
    } catch (_) {
        dailyHistory = (typeof window !== 'undefined' && Array.isArray(window._dailyHistoryCache))
            ? window._dailyHistoryCache
            : [];
    }

    let vitals = null;
    let forecast = null;
    let prescription = null;
    try {
        if (typeof window !== 'undefined' && window.Heartbeat) {
            if (typeof window.Heartbeat.getVitals === 'function') vitals = window.Heartbeat.getVitals();
            if (typeof window.Heartbeat.getMortalityForecast === 'function') forecast = window.Heartbeat.getMortalityForecast();
            if (typeof window.Heartbeat.getDiagnosticPrescription === 'function') prescription = window.Heartbeat.getDiagnosticPrescription(vitals);
        }
    } catch (_) {}

    return {
        questions: Array.isArray(AppState.questionBank) ? AppState.questionBank : [],
        chapters: AppState.chapters || {},
        elo: AppState.elo || { physics: 1200, chemistry: 1200, maths: 1200, global: 1200 },
        mocks: Array.isArray(AppState.mocks) ? AppState.mocks : [],
        studyTags: Array.isArray(AppState.studyTags) ? AppState.studyTags : [],
        dailyHistory,
        vitals,
        forecast,
        prescription,
        todayKey: todayLocalKey(),
        nowMs: Date.now(),
        _rawPrompt: rawPrompt,
        viewport: getViewportContext(),
        ..._buildExtendedSnapshot(),
    };
}

function _buildExtendedSnapshot() {
    const out = {};
    try {
        const w = typeof window !== 'undefined' ? window : {};
        const cnsApi = w.__cnsLoad || w.CNSLoad;
        const cns = {};
        let maxScore = 0;
        if (cnsApi && typeof cnsApi.getLastCnsReading === 'function') {
            for (const s of ['physics', 'chemistry', 'maths']) {
                const r = cnsApi.getLastCnsReading(s);
                if (r) cns[s] = r;
            }
            const m = typeof cnsApi.getMaxCnsReading === 'function' ? cnsApi.getMaxCnsReading() : null;
            maxScore = Number(m && (m.score ?? m)) || 0;
            if (Object.keys(cns).length || maxScore) out.cns = { ...cns, maxScore };
        }
        if (w.__pomodoro && typeof w.__pomodoro.getLedger === 'function') out.focusLedger = w.__pomodoro.getLedger();
        if (AppState.bounty) out.bounty = AppState.bounty;
        if (AppState.chapterTheta) out.chapterTheta = AppState.chapterTheta;
        if (AppState.mockFocus) out.mockFocus = AppState.mockFocus;
        out.chubbyPractices = Array.isArray(AppState.chubbyPractices) ? AppState.chubbyPractices : [];
        if (AppState.examDate) out.examDate = AppState.examDate;
        if (AppState.userChapterWeights) out.userChapterWeights = AppState.userChapterWeights;
        if (AppState.chapterWeights) out.chapterWeights = AppState.chapterWeights;
    } catch (_) {}
    return out;
}

// ── History & Badge Sync ─────────────────────────────────────────────────────

async function loadHistory() {
    if (_historyLoaded) return _history;
    try {
        const stored = await idbGet(HISTORY_IDB_KEY);
        if (stored && Array.isArray(stored.entries)) {
            _history = stored.entries;
            _noticeAck = Boolean(stored.noticeAck);
        } else if (Array.isArray(stored)) {
            _history = stored;
        }
    } catch (_) {
        _history = [];
    }
    _historyLoaded = true;
    updateLogCountBadge();
    return _history;
}

async function saveHistory() {
    if (_history.length > MAX_HISTORY_ENTRIES) {
        const pinned = _history.filter(e => e.pinned);
        const unpinned = _history.filter(e => !e.pinned).slice(0, Math.max(0, MAX_HISTORY_ENTRIES - pinned.length));
        _history = [...pinned, ...unpinned].sort((a, b) => b.ts - a.ts);
    }
    updateLogCountBadge();
    try {
        await idbSet(HISTORY_IDB_KEY, {
            noticeAck: _noticeAck,
            entries: _history,
        });
    } catch (_) {}
}

function updateLogCountBadge() {
    const el = document.getElementById('chubby-log-count');
    if (el) el.textContent = String(_history.length);
}

function updateTagsCountBadge() {
    const el = document.getElementById('chubby-tags-count');
    const list = Array.isArray(AppState.studyTags) ? AppState.studyTags : [];
    if (el) el.textContent = String(list.length);
}

function updatePracticeCountBadge() {
    const el = document.getElementById('chubby-practice-count');
    const list = Array.isArray(AppState.chubbyPractices) ? AppState.chubbyPractices : [];
    if (el) el.textContent = String(list.length);
}

function _reconcileStalePracticesInState() {
    const cur = Array.isArray(AppState.chubbyPractices) ? AppState.chubbyPractices : [];
    const activeSid = AppState.chubbyBlitz && AppState.chubbyBlitz.sessionId ? AppState.chubbyBlitz.sessionId : null;
    const { list, changed } = finalizeStaleChubbyPractices(cur, activeSid);
    if (changed) {
        AppState.chubbyPractices = list;
        idbSet('chubby_practices', mergeChubbyPractices(list, [], 200)).catch(() => {});
    }
    updatePracticeCountBadge();
}

async function appendHistoryEntry(entry) {
    await loadHistory();
    _history.unshift(entry);
    await saveHistory();
    renderLenses();
}

function openQuestionInApp(qid) {
    const targetId = String(qid || '');
    const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
    const q = bank.find(item => item && String(item.id) === targetId);
    if (!q) return;
    if (_isMiniOpen) closeMiniChubby();
    closeChubby();
    try {
        if (typeof window.startPracticeWithQuestion === 'function') {
            window.startPracticeWithQuestion([q], 0);
        }
    } catch (_) {}
}

// ── Rendering: Idle Whispers & Question Card Grid ────────────────────────────

function renderSuggestions(snapshot) {
    const wrap = document.getElementById('chubby-suggestions-wrap');
    const greet = document.getElementById('chubby-live-greeting');
    const lenses = document.getElementById('chubby-lenses-wrap');
    if (greet) {
        if (_activeResult) {
            greet.hidden = true;
            greet.textContent = '';
        } else {
            greet.hidden = false;
            greet.textContent = generateLiveGreeting(snapshot);
        }
    }
    if (lenses && _activeResult) {
        lenses.hidden = true;
    }
    if (!wrap) return;
    if (_activeResult) {
        wrap.hidden = true;
        wrap.innerHTML = '';
        return;
    }
    wrap.hidden = false;
    const items = generateSuggestedPrompts(snapshot);
    wrap.innerHTML = items.map(item => `
        <button type="button" class="chubby-whisper-link" data-suggest-prompt="${escapeHtml(item.prompt)}">
            <span>${escapeHtml(item.label)}</span>
        </button>
    `).join('');
}

function renderLenses() {
    const wrap = document.getElementById('chubby-lenses-wrap');
    if (!wrap) return;
    const pinned = _history.filter(e => e && e.pinned).slice(0, 5);
    if (!pinned.length || _activeResult) {
        wrap.hidden = true;
        if (!pinned.length) wrap.innerHTML = '';
        return;
    }
    wrap.hidden = false;
    wrap.innerHTML = pinned.map(e => `
        <button type="button" class="chubby-whisper-link is-lens" data-lens-id="${escapeHtml(e.id)}">★ ${escapeHtml(e.prompt.length > 34 ? e.prompt.slice(0, 31) + '…' : e.prompt)}</button>
    `).join('');
}

let _activeRowMetric = 'total_time';

function renderStudyTagsStripHtml(stags) {
    if (!Array.isArray(stags) || stags.length === 0) return '';
    const chips = stags.slice(0, 3).map(t => {
        const schedCls = t.dueDate ? ' is-scheduled' : '';
        const shortDue = t.dueDate ? formatShortDateLabel(t.dueDate) : '';
        const dueTxt = (shortDue && !t.name.toLowerCase().includes(shortDue.toLowerCase())) ? ` · ${escapeHtml(shortDue)}` : '';
        return `<span class="jmax-stag-chip${schedCls}" title="${escapeHtml(t.name)}">${t.dueDate ? '<span class="jmax-stag-dot" aria-hidden="true"></span>' : ''}${escapeHtml(t.name)}${dueTxt}</span>`;
    }).join('');
    const extra = stags.length > 3 ? `<span class="jmax-stag-chip is-more">+${stags.length - 3}</span>` : '';
    return `<div class="chubby-q-card-tags">${chips}${extra}</div>`;
}

function hydrateChubbyMath(el) {
    if (!el || typeof window === 'undefined') return;
    try {
        el.removeAttribute('data-math-rendered');
        if (typeof window.processElementMath === 'function') {
            window.processElementMath(el);
        }
    } catch (_) {}
}

/**
 * Render hold-selectable 2–3 column Question Card Grid using O(1) studyTagMap.
 */
function buildQuestionGridHtml(rows, metric, studyTagMapOverride = null) {
    _activeRowMetric = metric || 'total_time';
    if (!rows || rows.length === 0) {
        return `<div class="chubby-q-sub" style="padding:10px 0;">No matching questions in this slice.</div>`;
    }
    const tagMap = studyTagMapOverride instanceof Map ? studyTagMapOverride : buildQuestionTagMap(AppState.studyTags || []);

    const cardsHtml = rows.map((r) => {
        const qid = String(r.id);
        const timeTaken = Number(r.timeTaken) || 0;
        const timeStr = timeTaken > 0 ? formatDurationCompact(timeTaken) : '—';
        let timeCls = '';
        let deltaStr = '';
        if (r.timeDeltaSecs != null) {
            const sign = r.timeDeltaSecs >= 0 ? '+' : '−';
            timeCls = r.timeDeltaSecs > 0 ? 'is-slow' : 'is-fast';
            deltaStr = ` (${sign}${formatDurationCompact(Math.abs(r.timeDeltaSecs))})`;
        }
        const isWrong = r.status === 'wrong' || r.status === 'error' || r.firstResult === 'incorrect';
        const isLocked = !r.isSolved && !isWrong;
        const statusCls = isWrong ? 'chubby-q-status-wrong' : (r.status === 'solved' ? 'chubby-q-status-solved' : '');
        const statusTxt = r.errorReason || (r.status === 'solved' ? 'solved' : (r.status || 'unsolved'));
        const statusHtml = isLocked
            ? `<span class="chubby-unsolved-tag">UNSOLVED</span>`
            : `<span class="${statusCls}">${escapeHtml(statusTxt)}</span>`;
        const metricKey = _activeRowMetric;
        let metricStr = `${timeStr}${deltaStr}`;
        if (metricKey === 'qelo' && r.qElo != null) metricStr = `${r.qElo} ELO`;
        else if (metricKey === 'retrievability' && r.retrievability != null) metricStr = `${r.retrievability}% recall`;
        else if (metricKey === 'lapses') metricStr = `${r.lapses || 0} lapses`;
        else if (metricKey === 'chapter_weight') metricStr = `${r.chapterWeight} wt`;

        const typeBadge = r.hasImage
            ? 'IMG'
            : (r.questionType === 'mcq' ? 'MCQ' : (r.questionType === 'multi_mcq' ? 'MULTI' : ((r.questionType === 'numeric' || r.questionType === 'integer') ? 'NUM' : '')));
        const tierTxt = (r.tier && r.tier !== 'Unrated') ? r.tier : '';
        const topMeta = isLocked
            ? [typeBadge, tierTxt].filter(Boolean).join(' · ')
            : tierTxt;

        const titleTxt = isLocked
            ? formatLockedCardTitle(r)
            : (r.snippet || (r.chapterIndex ? `Question #${r.chapterIndex}` : `${r.chapter || 'Question'} · ${qid.slice(0, 8)}`));
        const stags = tagMap.get(qid) || r.studyTags || [];
        const tagsHtml = renderStudyTagsStripHtml(stags);

        return `
        <button type="button" class="chubby-q-card chubby-q-row" data-open-qid="${escapeHtml(qid)}" data-selectable-qid="${escapeHtml(qid)}">
            <div class="chubby-q-card-top">
                <span class="chubby-q-card-chap">
                    <span class="chubby-subj-dot is-${escapeHtml(r.subject || 'physics')}" aria-hidden="true"></span>
                    <span>${escapeHtml(r.chapter || 'General')}</span>
                </span>
                <span>${escapeHtml(topMeta)}</span>
            </div>
            <div class="chubby-q-card-title${isLocked ? ' is-locked' : ''}">${escapeHtml(titleTxt)}</div>
            ${tagsHtml}
            <div class="chubby-q-card-foot">
                ${statusHtml}
                <span class="chubby-q-time ${timeCls}">${escapeHtml(metricStr)}</span>
            </div>
        </button>`;
    }).join('');

    return `
        <div class="chubby-hold-tip">HOLD CARD TO SELECT · TAG / SCHEDULE / SESSION</div>
        <div class="chubby-q-grid">${cardsHtml}</div>
    `;
}

function buildIntentBodyHtml(res) {
    const q = res.queryResult;
    if (q.intent === 'unsupported') return '';

    if (q.intent === 'rank_chapters') {
        if (!q.chapterRows.length) return `<div class="chubby-q-sub" style="padding:10px 0;">No chapter data logged yet.</div>`;
        return `
        <div class="chubby-table-wrap">
            <table class="chubby-table">
                <thead>
                    <tr>
                        <th>CHAPTER</th>
                        <th>TIME</th>
                        <th>AVG</th>
                        <th>HIT%</th>
                        <th>QS</th>
                    </tr>
                </thead>
                <tbody>
                    ${q.chapterRows.map(ch => `
                        <tr class="is-clickable" data-drill-chapter="${escapeHtml(ch.chapter)}" data-drill-subject="${escapeHtml(ch.subject)}">
                            <td><span class="chubby-subj-dot is-${escapeHtml(ch.subject)}" style="display:inline-block;margin-right:6px;"></span>${escapeHtml(ch.chapter)}</td>
                            <td>${escapeHtml(formatDurationCompact(ch.totalTimeSecs))}</td>
                            <td>${escapeHtml(formatDurationCompact(ch.avgTimeSecs))}</td>
                            <td>${ch.accuracyPct != null ? escapeHtml(ch.accuracyPct + '%') : '—'}</td>
                            <td>${escapeHtml(String(ch.totalCount))}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>`;
    }

    if (q.intent === 'trend') {
        const maxDay = Math.max(1, ...q.trendDays.map(d => d.count));
        return `
        <div class="chubby-trend-bars">
            ${q.trendDays.map(d => {
                const pH = Math.round((d.physics / maxDay) * 82);
                const cH = Math.round((d.chemistry / maxDay) * 82);
                const mH = Math.round((d.maths / maxDay) * 82);
                return `
                <div class="chubby-trend-col" title="${escapeHtml(`${d.date}: P ${d.physics} · C ${d.chemistry} · M ${d.maths}`)}">
                    <div class="chubby-trend-stack">
                        <div class="chubby-trend-seg is-physics" style="height:${pH}px"></div>
                        <div class="chubby-trend-seg is-chemistry" style="height:${cH}px"></div>
                        <div class="chubby-trend-seg is-maths" style="height:${mH}px"></div>
                    </div>
                    <span class="chubby-trend-lbl">${escapeHtml(d.date.slice(5))}</span>
                </div>`;
            }).join('')}
        </div>`;
    }

    if (q.intent === 'heartbeat_status' && q.vitalsView) {
        const v = q.vitalsView;
        return `
        <div class="chubby-hb-list">
            <div class="chubby-hb-row"><span>Reservoir</span><strong>${v.reservoirHours.toFixed(2)}h</strong></div>
            <div class="chubby-hb-row"><span>Physics</span><strong>${Number(v.units.physics || 0).toFixed(1)} / ${Number(v.floors.physics || 20).toFixed(0)}u</strong></div>
            <div class="chubby-hb-row"><span>Chemistry</span><strong>${Number(v.units.chemistry || 0).toFixed(1)} / ${Number(v.floors.chemistry || 20).toFixed(0)}u</strong></div>
            <div class="chubby-hb-row"><span>Maths</span><strong>${Number(v.units.maths || 0).toFixed(1)} / ${Number(v.floors.maths || 20).toFixed(0)}u</strong></div>
            <div class="chubby-hb-row"><span>Lock-In Pact</span><strong>${Math.round(v.pactMins)} / ${Math.round(v.pactTargetMins)}m</strong></div>
        </div>`;
    }

    if (q.intent === 'cortex_leaks') {
        const leaks = q.cortexLeaks || [];
        if (!leaks.length) return `<div class="chubby-q-sub" style="padding:10px 0;">No leak signals yet.</div>`;
        return `<div class="chubby-hb-list">${leaks.map(l => `<div class="chubby-hb-row"><span>${escapeHtml(l.tag)} · ${escapeHtml(l.namespace)}</span><strong>${l.leakPct}%</strong></div>`).join('')}</div>`;
    }

    if (q.intent === 'elo_status' && q.eloView) {
        const ev = q.eloView;
        const top = (ev.topChapters || []).map(c => `<div class="chubby-hb-row"><span>${escapeHtml(c.chapter)}</span><strong>${c.theta}</strong></div>`).join('');
        return `<div class="chubby-hb-list"><div class="chubby-hb-row"><span>Physics</span><strong>${ev.physics}</strong></div><div class="chubby-hb-row"><span>Chemistry</span><strong>${ev.chemistry}</strong></div><div class="chubby-hb-row"><span>Maths</span><strong>${ev.maths}</strong></div>${top}</div>`;
    }

    if (q.intent === 'mock_status' && q.mockView) {
        const mv = q.mockView;
        const focus = (mv.focusRows || []).map(f => `<div class="chubby-hb-row"><span>${escapeHtml(f.key)}</span><strong>${f.mass}</strong></div>`).join('');
        return `<div class="chubby-hb-list"><div class="chubby-hb-row"><span>Completed</span><strong>${mv.completedCount} / ${mv.totalCount}</strong></div>${mv.latest?.scoreText ? `<div class="chubby-hb-row"><span>Latest</span><strong>${escapeHtml(mv.latest.scoreText)}</strong></div>` : ''}${focus}</div>`;
    }

    if (q.intent === 'cns_status') {
        const cv = q.cnsView;
        if (!cv) return `<div class="chubby-q-sub">No active CNS load reading logged yet today.</div>`;
        const rows = ['physics', 'chemistry', 'maths'].map(s => {
            const r = cv[s];
            const val = r ? `${Math.round((Number(r.cnsLoad) || 0) * 100)}%${r.badge ? ' · ' + r.badge : ''}` : '—';
            return `<div class="chubby-hb-row"><span>${s.toUpperCase()}</span><strong>${escapeHtml(val)}</strong></div>`;
        }).join('');
        return `<div class="chubby-hb-list"><div class="chubby-hb-row"><span>Peak CNS</span><strong>${Math.round((Number(cv.maxScore) || 0) * 100)}%</strong></div>${rows}</div>`;
    }

    if (q.intent === 'focus_status') {
        const fv = q.focusView || { done: 0, forfeit: 0, chain: 0, best: 0, deep: 0 };
        const deepMins = Math.round((Number(fv.deep) || 0) / 60);
        return `
        <div class="chubby-hb-list">
            <div class="chubby-hb-row"><span>Completed Blocks</span><strong>${fv.done}</strong></div>
            <div class="chubby-hb-row"><span>Deep Work</span><strong>${deepMins}m</strong></div>
            <div class="chubby-hb-row"><span>Chain / Best</span><strong>${fv.chain} / ${fv.best}</strong></div>
            <div class="chubby-hb-row"><span>Forfeits</span><strong>${fv.forfeit}</strong></div>
        </div>`;
    }

    if (q.intent === 'bounty_status') {
        const bv = q.bountyView;
        if (!bv || !bv.active) return `<div class="chubby-q-sub">No active Daily Bounty today.</div>`;
        return `
        <div class="chubby-hb-list">
            <div class="chubby-hb-row"><span>Status</span><strong>${bv.done ? 'CLEARED' : 'LIVE'}</strong></div>
            <div class="chubby-hb-row"><span>Target</span><strong>${escapeHtml(bv.chapter || 'General')}</strong></div>
            <div class="chubby-hb-row"><span>Time Limit</span><strong>${escapeHtml(formatDurationCompact(bv.timeLimitSecs))}</strong></div>
        </div>`;
    }

    if (q.intent === 'chubby_practice_summary') {
        const pv = q.practiceSummaryView;
        return `
        <div class="chubby-hb-list">
            <div class="chubby-hb-row"><span>Sessions Run</span><strong>${pv.sessionCount} (${pv.completedCount} done)</strong></div>
            <div class="chubby-hb-row"><span>Accuracy</span><strong>${pv.avgAccuracyPct != null ? pv.avgAccuracyPct + '%' : '—'}</strong></div>
            <div class="chubby-hb-row"><span>Active Time</span><strong>${escapeHtml(formatDurationCompact(pv.totalRunSecs))}</strong></div>
            <div class="chubby-hb-row"><span>Pace Delta</span><strong>${pv.timeSavedSecs >= 0 ? '−' : '+'}${escapeHtml(formatDurationCompact(Math.abs(pv.timeSavedSecs)))}</strong></div>
        </div>`;
    }

    if (q.intent === 'study_tags_status') {
        const list = Array.isArray(q.studyTagsView) ? q.studyTagsView : [];
        if (!list.length) return `<div class="chubby-q-sub" style="padding:8px 0;">No personal Study Tags created yet.</div>`;
        return `<div class="chubby-hb-list">${list.map(t => `
            <button type="button" class="chubby-hb-row chubby-hb-tag-btn" data-study-tag-filter="${escapeHtml(t.name)}">
                <span>${escapeHtml(t.name)}${t.dueLabel ? ` · <em>${escapeHtml(t.dueLabel)}</em>` : ''}</span>
                <strong>${t.count} Qs${t.dueDate ? ` (${t.doneCount}/${t.count})` : ''}</strong>
            </button>`).join('')}</div>`;
    }

    if (q.intent === 'schedule_status') {
        const sv = q.scheduleView || { dueTodayCount: 0, overdueCount: 0, upcomingDays: [] };
        const daysHtml = (sv.upcomingDays || []).map(d =>
            `<div class="chubby-hb-row"><span>${escapeHtml(d.label)}</span><strong>${d.doneCount}/${d.total}</strong></div>`
        ).join('');
        const statsStrip = `<div class="chubby-hb-list">
            <div class="chubby-hb-row"><span>Due Today</span><strong>${sv.dueTodayCount}</strong></div>
            <div class="chubby-hb-row"><span>Overdue</span><strong>${sv.overdueCount}</strong></div>
            ${daysHtml}
        </div>`;
        const gridHtml = (q.rows && q.rows.length > 0)
            ? buildQuestionGridHtml(q.rows, 'total_time')
            : `<div class="chubby-q-sub" style="padding:8px 0;">No questions scheduled yet — hold-select any card and tag it e.g. "complete by tomorrow".</div>`;
        return statsStrip + gridHtml;
    }

    return buildQuestionGridHtml(q.rows, q.filters && q.filters.metric);
}

function buildCompactHeadSummary(r) {
    const q = r.queryResult;
    if (q.intent === 'unsupported' || q.intent === 'heartbeat_status') return '';
    const bits = [];
    if (q.aggregates.totalTimeSecs > 0) bits.push(`${formatDurationCompact(q.aggregates.totalTimeSecs)} total`);
    if (q.aggregates.avgTimeSecs > 0) bits.push(`${formatDurationCompact(q.aggregates.avgTimeSecs)} avg`);
    if (q.aggregates.accuracyPct != null) bits.push(`${q.aggregates.accuracyPct}% hit`);
    return bits.join(' · ');
}

function buildDisambigToggleHtml(r) {
    if (!Array.isArray(r.disambiguationChips) || r.disambiguationChips.length < 2) return '';
    const currentMetric = r.queryResult?.filters?.metric;
    const altIdx = r.disambiguationChips.findIndex(c => c.patch && c.patch.metric !== currentMetric);
    const targetIdx = altIdx >= 0 ? altIdx : 1;
    const isTotal = currentMetric === 'total_time';
    const label = isTotal ? 'total ⇄ avg' : 'avg ⇄ total';
    return `<button type="button" class="chubby-inline-toggle" data-disambig-idx="${targetIdx}" title="Switch ranking between total and average time">${label}</button>`;
}

function syncPromptHasText() {
    const form = document.getElementById('chubby-prompt-form');
    const input = document.getElementById('chubby-input');
    if (form && input) {
        form.classList.toggle('has-text', Boolean((input.value && input.value.trim().length > 0) || _attachedImages.length > 0));
    }
}

function renderMiniReply() {
    const reply = document.getElementById('chubby-mini-reply');
    if (!reply) return;
    if (!_activeResult) {
        reply.hidden = true;
        reply.innerHTML = '';
        return;
    }

    const r = _activeResult;
    reply.hidden = false;

    if (r.lane === 'permission' && r.permission) {
        const perm = r.permission;
        const canPin = perm.kind === 'create_temp_mod';
        reply.innerHTML = `
            <div class="chubby-mini-res chubby-perm-mini">
                <div class="chubby-mini-head-line">${escapeHtml(perm.title || 'PERMISSION REQUIRED')}</div>
                <div class="chubby-mini-sub">${escapeHtml(perm.explanation || '')}</div>
                ${perm.code ? `<pre class="chubby-code-preview is-mini">${escapeHtml(perm.code.slice(0, 420))}${perm.code.length > 420 ? '\n…' : ''}</pre>` : ''}
                <div class="chubby-mini-actions">
                    <button type="button" class="chubby-foot-link is-uv" data-perm-approve="1">Approve &amp; Run</button>
                    ${canPin ? `<button type="button" class="chubby-foot-link is-uv" data-perm-approve-pin="1">Approve &amp; Pin</button>` : ''}
                    <button type="button" class="chubby-foot-link" data-perm-deny="1">Deny</button>
                    <button type="button" class="chubby-foot-link" data-mini-expand="1">Inspect ↗</button>
                </div>
            </div>
        `;
        return;
    }

    if (r.lane === 'action') {
        const a = r.action || {};
        const isPending = r.state === 'pending';
        const isRefused = r.state === 'refused';
        const evMap = buildEvidenceLookup(null, r.rows);
        const liveMod = r.modId ? listTempMods().find(m => m.id === r.modId) : null;
        const modBtnsHtml = liveMod
            ? `<div class="chubby-mini-actions">
                <button type="button" class="chubby-foot-link ${liveMod.pinned ? 'is-active' : 'is-uv'}" data-mod-pin="${escapeHtml(liveMod.id)}">${liveMod.pinned ? 'unpin' : 'pin across reloads'}</button>
                <button type="button" class="chubby-foot-link" data-mod-toggle="${escapeHtml(liveMod.id)}">${liveMod.enabled ? 'pause' : 'enable'}</button>
                <button type="button" class="chubby-foot-link" data-open-mods-tab="1">MODS ↗</button>
                <button type="button" class="chubby-foot-link" data-mod-del="${escapeHtml(liveMod.id)}">delete</button>
            </div>`
            : '';
        const bodyHtml = [
            r.agentText ? `<div class="chubby-mini-synth-body">${renderSafeSynthesisHtml(r.agentText, Array.from(evMap.keys()), evMap)}</div>` : '',
            r.summary ? `<div class="chubby-mini-sub">${escapeHtml(r.summary)}</div>` : '',
        ].join('');
        reply.innerHTML = `
            <div class="chubby-mini-res${isRefused ? ' is-refused' : ''}">
                <div class="chubby-mini-head-line">${escapeHtml(a.title || (isRefused ? 'PROTECTED' : 'ACTION'))}</div>
                ${bodyHtml}
                ${modBtnsHtml}
                ${isPending ? `<div class="chubby-mini-actions"><button type="button" class="chubby-foot-link is-uv" data-action-apply="1">apply</button><button type="button" class="chubby-foot-link" data-action-dismiss="1">dismiss</button></div>` : ''}
                ${r.undoId && r.state === 'done' ? `<div class="chubby-mini-actions"><button type="button" class="chubby-foot-link is-uv" data-action-undo="${escapeHtml(r.undoId)}">undo</button></div>` : ''}
            </div>
        `;
        return;
    }

    if (r.lane === 'blitz-preview' && r.blitzPlan) {
        const bp = r.blitzPlan;
        const timeLabel = bp.durationSecs > 0 ? formatDurationCompact(bp.durationSecs) : 'Untimed';
        const meta = `${bp.questions.length} ${bp.questions.length === 1 ? 'question' : 'questions'} · ${timeLabel}`;
        reply.innerHTML = `
            <div class="chubby-mini-res">
                <div class="chubby-mini-head-line">◈ ${escapeHtml(bp.title)}</div>
                <div class="chubby-mini-sub">${escapeHtml(meta)}</div>
                <div class="chubby-mini-actions">
                    <button type="button" class="chubby-start-blitz-btn" id="chubby-mini-launch-blitz" ${bp.questions.length === 0 ? 'disabled' : ''}>Launch Session →</button>
                    <button type="button" class="chubby-foot-link" data-mini-expand="1">Adjust in Full ↗</button>
                </div>
            </div>
        `;
        return;
    }

    if (r.lane === 'synthesis') {
        const cursorHtml = r.isStreaming ? '<span class="chubby-stream-cursor" aria-hidden="true"></span>' : '';
        const evMap = buildEvidenceLookup(r.evidencePack, r.queryResult?.rows);
        reply.innerHTML = `
            <div class="chubby-mini-res is-synthesis">
                <div class="chubby-mini-synth-body" id="chubby-mini-synth-body">
                    ${r.synthError
                        ? `<p style="color:#ff8e98;">${escapeHtml(r.synthError)}</p>`
                        : (renderSafeSynthesisHtml(r.answerText || 'Thinking…', r.verifiedCitations, evMap) + cursorHtml)}
                </div>
                <div class="chubby-mini-actions">
                    <button type="button" class="chubby-foot-link is-uv" data-mini-expand="1">Open full view →</button>
                </div>
            </div>
        `;
        return;
    }

    const q = r.queryResult;
    if (!q) {
        reply.hidden = true;
        reply.innerHTML = '';
        return;
    }
    const titleText = q.resolvedChapter || q.headline;
    const metaText = buildCompactHeadSummary(r);
    let bodyHtml = '';

    if (q.intent === 'heartbeat_status' && q.vitalsView) {
        const v = q.vitalsView;
        bodyHtml = `<div class="chubby-mini-sub">Reservoir ${v.reservoirHours.toFixed(1)}h · P ${Number(v.units.physics || 0).toFixed(0)}/${Number(v.floors.physics || 20).toFixed(0)} · C ${Number(v.units.chemistry || 0).toFixed(0)}/${Number(v.floors.chemistry || 20).toFixed(0)} · M ${Number(v.units.maths || 0).toFixed(0)}/${Number(v.floors.maths || 20).toFixed(0)} · Pact ${Math.round(v.pactMins)}/${Math.round(v.pactTargetMins)}m</div>`;
    } else if (q.intent === 'elo_status' && q.eloView) {
        const ev = q.eloView;
        bodyHtml = `<div class="chubby-mini-sub">P ${ev.physics} · C ${ev.chemistry} · M ${ev.maths}</div>`;
    } else if (q.intent === 'cortex_leaks' && Array.isArray(q.cortexLeaks) && q.cortexLeaks.length) {
        bodyHtml = `<div class="chubby-mini-rows">${q.cortexLeaks.slice(0, 3).map(l => `<div class="chubby-mini-row"><span>${escapeHtml(l.tag)} · ${escapeHtml(l.namespace)}</span><strong>${l.leakPct}%</strong></div>`).join('')}</div>`;
    } else if (q.intent === 'rank_chapters' && Array.isArray(q.chapterRows) && q.chapterRows.length) {
        bodyHtml = `<div class="chubby-mini-rows">${q.chapterRows.slice(0, 3).map(ch => `<div class="chubby-mini-row"><span>${escapeHtml(ch.chapter)}</span><strong>${escapeHtml(formatDurationCompact(ch.avgTimeSecs))} avg · ${ch.accuracyPct != null ? `${ch.accuracyPct}%` : '—'}</strong></div>`).join('')}</div>`;
    } else if (Array.isArray(q.rows) && q.rows.length) {
        bodyHtml = `<div class="chubby-mini-rows">${q.rows.slice(0, 3).map(row => {
            const snip = row.snippet || `${row.chapter} · ${row.id}`;
            const tStr = row.timeTaken > 0 ? formatDurationCompact(row.timeTaken) : '—';
            return `<button type="button" class="chubby-mini-q-btn" data-open-qid="${escapeHtml(row.id)}"><span class="chubby-mini-q-title">${escapeHtml(snip)}</span><span class="chubby-mini-q-meta">${escapeHtml(row.tier)} · ${escapeHtml(tStr)}</span></button>`;
        }).join('')}</div>`;
    } else if (q.subtitle) {
        bodyHtml = `<div class="chubby-mini-sub">${escapeHtml(q.subtitle)}</div>`;
    }

    reply.innerHTML = `
        <div class="chubby-mini-res">
            <div class="chubby-mini-head-line">${escapeHtml(titleText)}</div>
            ${metaText ? `<div class="chubby-mini-meta">${escapeHtml(metaText)}</div>` : ''}
            ${bodyHtml}
            <div class="chubby-mini-actions">
                <button type="button" class="chubby-foot-link is-uv" data-mini-expand="1">Open full view →</button>
            </div>
        </div>
    `;
}

function syncThreadBar() {
    const bar = document.getElementById('chubby-thread-bar');
    if (!bar) return;
    if (_activePlan || _sessionTurns.length > 0) {
        bar.hidden = false;
        bar.textContent = _activePlan
            ? '↩ Plan thread active · reply to tweak, say "start chemistry" / "yes", or press NEW'
            : '↩ Thread active · ask a follow-up or press NEW to reset';
    } else {
        bar.hidden = true;
        bar.textContent = '';
    }
}

function parsePlanSections(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { intro: '', sections: new Map(), outro: '' };
    const lines = text.split(/\r?\n/);
    let introLines = [];
    let currentSubj = null;
    const sections = new Map();
    const outroLines = [];
    for (const line of lines) {
        const hm = line.trim().match(/^#{1,4}\s+(physics|chemistry|maths)\b.*$/i);
        if (hm) {
            currentSubj = hm[1].toLowerCase();
            if (!sections.has(currentSubj)) sections.set(currentSubj, []);
            continue;
        }
        if (currentSubj) {
            if (/^\s*(?:ready\s+to\s+start|would\s+you\s+like\s+to\s+start|want\s+to\s+start|shall\s+i\s+start)/i.test(line.trim())) {
                outroLines.push(line);
                currentSubj = null;
            } else {
                sections.get(currentSubj).push(line);
            }
        } else {
            introLines.push(line);
        }
    }
    return {
        intro: introLines.join('\n').trim(),
        sections,
        outro: outroLines.join('\n').trim(),
    };
}

function renderStructuredPlanHtml(plan, answerText, verifiedCitations, evMap, queryResult) {
    const parsed = parsePlanSections(answerText);
    const introHtml = parsed.intro
        ? `<div class="chubby-synth-panel"><div class="chubby-synth-body" id="chubby-synth-body">${renderSafeSynthesisHtml(parsed.intro, verifiedCitations, evMap)}</div></div>`
        : '';

    const cardsHtml = plan.blocks.map((b) => {
        const subjUpper = b.subject.toUpperCase();
        const sectionLines = parsed.sections.get(b.subject) || [];
        const sectionBody = sectionLines.length > 0
            ? renderSafeSynthesisHtml(sectionLines.join('\n'), verifiedCitations, evMap)
            : `<ul><li><strong>Mix:</strong> ${b.reviewCount} review + ${b.unsolvedCountInSet} unsolved · pace cap ${escapeHtml(formatDurationCompact(b.paceCapSecs))}/q${b.dominantError ? ` · focus on ${escapeHtml(b.dominantError)} errors` : ''}</li></ul>`;
        const statsBits = [
            b.accuracyPct != null ? `${b.accuracyPct}% HIT` : 'NEW',
            `${b.unsolvedTotal} UNSOLVED`,
            `ELO ${b.subjectElo}`,
            `PACE ${formatDurationCompact(b.paceCapSecs)}/Q`,
        ];
        if (b.dominantError) statsBits.push(`LEAK: ${String(b.dominantError).toUpperCase()}`);

        return `
        <div class="chubby-subj-card is-${escapeHtml(b.subject)}">
            <div class="chubby-subj-card-head">
                <div class="chubby-subj-card-title-group">
                    <span class="chubby-subj-pill is-${escapeHtml(b.subject)}">${subjUpper}</span>
                    <span class="chubby-subj-chap">${escapeHtml(b.chapter)}</span>
                </div>
                <span class="chubby-subj-mins">${b.minutes}m</span>
            </div>
            <div class="chubby-subj-card-stats">${escapeHtml(statsBits.join(' · '))}</div>
            <div class="chubby-subj-card-body chubby-synth-body">${sectionBody}</div>
            <div class="chubby-subj-card-foot">
                <button type="button" class="chubby-plan-launch-btn" data-plan-launch-subject="${escapeHtml(b.subject)}" ${b.questionIds.length ? '' : 'disabled'}>▶ Start ${subjUpper} Session (${b.questionIds.length} Qs · ${b.minutes}m)</button>
            </div>
        </div>`;
    }).join('');

    const handoffHtml = `
    <div class="chubby-plan-handoff">
        <div class="chubby-plan-handoff-copy">
            <span>Ready to start a session, or tweak this plan?</span>
        </div>
        <div class="chubby-plan-handoff-actions">
            <button type="button" class="chubby-start-blitz-btn" data-plan-launch-subject="all" ${plan.allQuestionIds.length ? '' : 'disabled'}>▶ Start Full Session (${plan.allQuestionIds.length} Qs · ${plan.totalMins}m)</button>
            <button type="button" class="chubby-foot-link" data-suggest-prompt="Make it 90 mins">Make it 90m</button>
            <button type="button" class="chubby-foot-link" data-suggest-prompt="Only unsolved questions">Only unsolved</button>
            ${plan.blocks.length === 3 ? `<button type="button" class="chubby-foot-link" data-suggest-prompt="Only Physics and Maths">Physics &amp; Maths</button>` : ''}
        </div>
    </div>`;

    const allPlanRows = Array.isArray(queryResult?.rows)
        ? queryResult.rows.filter(row => plan.allQuestionIds.includes(String(row.id)))
        : [];
    const filterTabs = ['all', ...plan.blocks.map(b => b.subject)];
    const shownSubj = filterTabs.includes(_planGridSubject) ? _planGridSubject : 'all';
    const filteredRows = shownSubj === 'all'
        ? allPlanRows
        : allPlanRows.filter(row => row.subject === shownSubj);
    const tabsHtml = allPlanRows.length > 0 ? `
        <div class="chubby-plan-subj-tabs">
            ${filterTabs.map(s => `<button type="button" class="chubby-ctrl-pill ${shownSubj === s ? 'is-active' : ''}" data-plan-grid-subj="${escapeHtml(s)}">${s === 'all' ? `ALL (${allPlanRows.length})` : s.toUpperCase()}</button>`).join('')}
        </div>
        ${buildQuestionGridHtml(filteredRows, 'qelo')}` : '';

    return {
        bodyHtml: `${introHtml}<div class="chubby-plan-grid">${cardsHtml}</div>${handoffHtml}`,
        tabsHtml,
    };
}

function renderActiveResult() {
    syncThreadBar();
    syncStageMode();
    const slot = document.getElementById('chubby-result-slot');
    if (!slot) {
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    const suggWrap = document.getElementById('chubby-suggestions-wrap');
    const lensesWrap = document.getElementById('chubby-lenses-wrap');
    const greet = document.getElementById('chubby-live-greeting');

    if (!_activeResult) {
        slot.innerHTML = '';
        if (suggWrap) suggWrap.hidden = false;
        if (greet && greet.textContent) greet.hidden = false;
        renderLenses();
        if (_isMiniOpen) renderMiniReply();
        return;
    }
    if (suggWrap) suggWrap.hidden = true;
    if (lensesWrap) lensesWrap.hidden = true;
    if (greet) greet.hidden = true;

    const r = _activeResult;
    if (r.lane === 'permission' && r.permission) {
        const perm = r.permission;
        const canPin = perm.kind === 'create_temp_mod';
        slot.innerHTML = `
        <div class="chubby-result chubby-perm-card" data-perm-kind="${escapeHtml(perm.kind || '')}">
            <div class="chubby-perm-head">
                <span class="chubby-perm-badge">${escapeHtml(perm.badge || 'PERMISSION')}</span>
                <span class="chubby-headline">${escapeHtml(perm.title || 'Approval Required')}</span>
            </div>
            ${perm.explanation ? `<div class="chubby-perm-explain">${escapeHtml(perm.explanation)}</div>` : ''}
            ${perm.code ? `<pre class="chubby-code-preview"><code>${escapeHtml(perm.code)}</code></pre>` : ''}
            <div class="chubby-action-btns">
                <button type="button" class="chubby-foot-link is-uv" data-perm-approve="1">Approve &amp; Run</button>
                ${canPin ? `<button type="button" class="chubby-foot-link is-uv" data-perm-approve-pin="1">Approve &amp; Pin</button>` : ''}
                <button type="button" class="chubby-foot-link" data-perm-deny="1">Deny</button>
            </div>
        </div>`;
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    if (r.lane === 'action') {
        const a = r.action || {};
        const isPending = r.state === 'pending';
        const isRefused = r.state === 'refused';
        const evMap = buildEvidenceLookup(null, r.rows);
        const liveMod = r.modId ? listTempMods().find(m => m.id === r.modId) : null;
        const modBtnsHtml = liveMod
            ? `<div class="chubby-action-btns">
                <button type="button" class="chubby-foot-link ${liveMod.pinned ? 'is-active' : 'is-uv'}" data-mod-pin="${escapeHtml(liveMod.id)}">${liveMod.pinned ? 'unpin' : 'pin across reloads'}</button>
                <button type="button" class="chubby-foot-link" data-mod-toggle="${escapeHtml(liveMod.id)}">${liveMod.enabled ? 'pause' : 'enable'}</button>
                <button type="button" class="chubby-foot-link" data-open-mods-tab="1">manage in MODS ↗</button>
                <button type="button" class="chubby-foot-link" data-mod-del="${escapeHtml(liveMod.id)}">delete</button>
            </div>`
            : '';
        const traceHtml = (Array.isArray(r.toolTrace) && r.toolTrace.length > 0)
            ? `<div class="chubby-tool-trace">${r.toolTrace.map(t => `<span class="chubby-trace-chip">${escapeHtml(t)}</span>`).join('')}</div>`
            : '';
        const body = [
            traceHtml,
            r.agentText ? `<div class="chubby-synth-panel"><div class="chubby-synth-body">${renderSafeSynthesisHtml(r.agentText, Array.from(evMap.keys()), evMap)}</div></div>` : '',
            r.summary ? `<div class="chubby-q-sub" style="padding:4px 0;">${escapeHtml(r.summary)}</div>` : '',
            (Array.isArray(r.rows) && r.rows.length > 0) ? buildQuestionGridHtml(r.rows, 'total_time') : '',
        ].join('');
        slot.innerHTML = `
        <div class="chubby-result chubby-action-card${isRefused ? ' is-refused' : ''}" data-action-state="${escapeHtml(r.state)}">
            <div class="chubby-headline">${escapeHtml(a.title || (isRefused ? 'PROTECTED INVARIANT' : 'ACTION'))}</div>
            ${body}
            ${modBtnsHtml}
            ${isPending ? `<div class="chubby-action-btns"><button type="button" class="chubby-foot-link is-uv" data-action-apply="1">apply</button><button type="button" class="chubby-foot-link" data-action-dismiss="1">dismiss</button></div>` : ''}
            ${r.undoId && r.state === 'done' ? `<div class="chubby-undo-bar"><span>Applied</span><button type="button" class="chubby-foot-link is-uv" data-action-undo="${escapeHtml(r.undoId)}">undo</button></div>` : ''}
        </div>`;
        hydrateChubbyMath(slot);
        try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    if (r.lane === 'blitz-preview' && r.blitzPlan) {
        const bp = r.blitzPlan;
        const poolLen = Array.isArray(bp.poolQuestions)
            ? bp.poolQuestions.length
            : (Array.isArray(bp.poolIds) ? bp.poolIds.length : bp.questions.length);
        const countPresets = [5, 10, poolLen]
            .filter((n, idx, arr) => n >= 1 && n <= poolLen && arr.indexOf(n) === idx)
            .sort((a, b) => a - b);
        const durPresets = [
            [300, '5m'],
            [600, '10m'],
            [900, '15m'],
            [0, '∞'],
        ];
        const minsVal = bp.durationSecs > 0 ? Math.max(1, Math.round(bp.durationSecs / 60)) : '';

        const timeLabel = bp.durationSecs > 0 ? formatDurationCompact(bp.durationSecs) : 'Untimed';
        const subBits = [
            `${bp.questions.length}${poolLen > bp.questions.length ? `/${poolLen}` : ''} ${bp.questions.length === 1 ? 'q' : 'qs'}`,
            timeLabel,
            bp.vaultCount ? `${bp.vaultCount} vault` : null,
            bp.normalCount ? `${bp.normalCount} bank` : null,
            bp.prevTotalSecs > 0 ? `prior ${formatDurationCompact(bp.prevTotalSecs)}` : null,
        ].filter(Boolean).join(' · ');

        const rowsHtml = bp.questions.length > 0
            ? bp.questions.map((item, idx) => {
                const qid = String(item.id);
                const isVault = Boolean(item.errorReason || item.status === 'error' || item.status === 'wrong');
                const solved = isQuestionSolvedOrLogged(item);
                const titleStr = solved
                    ? (truncateMathSafe(item.extractedText || '', 160, { inlineOnly: true }) || `${item.chapter || 'Question'} · #${idx + 1}`)
                    : `Locked · Question #${idx + 1}`;
                const tStr = Number(item.timeTaken) > 0 ? formatDurationCompact(item.timeTaken) : '—';
                return `
                <div class="chubby-blitz-item">
                    <div class="chubby-blitz-item-main">
                        <div class="chubby-q-title${solved ? '' : ' is-locked'}">${idx + 1}. ${escapeHtml(titleStr)}</div>
                        <div class="chubby-q-sub">
                            <span class="chubby-subj-dot is-${escapeHtml((item.subject || 'physics').toLowerCase())}" aria-hidden="true"></span>
                            <span>${escapeHtml(item.chapter || 'General')}</span>
                            ${isVault ? `<span class="chubby-vault-tag">VAULT</span>` : (!solved ? `<span class="chubby-unsolved-tag">UNSOLVED</span>` : '')}
                            <span>·</span>
                            <span>${escapeHtml(tStr)}</span>
                        </div>
                    </div>
                    <button type="button" class="chubby-blitz-drop" data-blitz-drop="${escapeHtml(qid)}" aria-label="Remove question">×</button>
                </div>`;
            }).join('')
            : `<div class="chubby-q-sub" style="padding:10px 0;">No matching questions available for this session.</div>`;

        slot.innerHTML = `
        <div class="chubby-result chubby-blitz-preview">
            <div class="chubby-blitz-head">
                <div class="chubby-blitz-head-left">
                    <h3 class="chubby-headline">◈ ${escapeHtml(bp.title)}</h3>
                    <div class="chubby-head-meta"><span>${escapeHtml(subBits)}</span></div>
                </div>
                <div class="chubby-blitz-cta-row">
                    <button type="button" class="chubby-start-blitz-btn" id="chubby-start-blitz-btn" ${bp.questions.length === 0 ? 'disabled' : ''}>Start Session →</button>
                    <button type="button" class="chubby-foot-link" id="chubby-cancel-blitz-btn">Cancel</button>
                </div>
            </div>
            ${bp.missingCount > 0 ? `<div class="chubby-autopsy-note">${bp.missingCount} deleted question(s) skipped from original set.</div>` : ''}
            <div class="chubby-blitz-bar">
                <div class="chubby-blitz-ctrl-group">
                    <span class="chubby-ctrl-lbl">QS</span>
                    <div class="chubby-blitz-stepper">
                        <button type="button" class="chubby-ctrl-pill" data-blitz-count-step="-1" ${bp.questions.length <= 1 ? 'disabled' : ''} aria-label="Fewer questions">−</button>
                        <input type="number" id="chubby-blitz-count-input" class="chubby-blitz-num-input" min="1" max="${Math.max(1, poolLen)}" value="${bp.questions.length}" aria-label="Number of questions" />
                        <button type="button" class="chubby-ctrl-pill" data-blitz-count-step="1" ${bp.questions.length >= poolLen ? 'disabled' : ''} aria-label="More questions">+</button>
                    </div>
                    ${countPresets.map(n => `<button type="button" class="chubby-ctrl-pill ${bp.questions.length === n ? 'is-active' : ''}" data-blitz-count="${n}">${(n === poolLen && poolLen > 10) ? 'ALL' : n}</button>`).join('')}
                    ${poolLen > 1 ? `<button type="button" class="chubby-ctrl-pill" id="chubby-blitz-shuffle-btn" title="Shuffle question pool" aria-label="Shuffle pool">⇄</button>` : ''}
                </div>
                <div class="chubby-blitz-ctrl-group">
                    <span class="chubby-ctrl-lbl">TIME</span>
                    ${durPresets.map(([sec, lbl]) => `<button type="button" class="chubby-ctrl-pill ${bp.durationSecs === sec ? 'is-active' : ''}" data-blitz-dur="${sec}">${escapeHtml(lbl)}</button>`).join('')}
                    <label class="chubby-blitz-mins-wrap" aria-label="Custom minutes">
                        <input type="number" id="chubby-blitz-mins-input" class="chubby-blitz-num-input" min="1" max="180" placeholder="min" value="${escapeHtml(minsVal)}" aria-label="Custom timer in minutes" />
                        <span class="chubby-blitz-mins-unit">m</span>
                    </label>
                </div>
            </div>
            <div class="chubby-blitz-list">${rowsHtml}</div>
        </div>`;
        hydrateChubbyMath(slot);
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    const q = r.queryResult;
    const isSynth = r.lane === 'synthesis';
    const historyMatch = _history.find(h => h.id === r.id);
    const isPinned = Boolean(historyMatch && historyMatch.pinned);

    const diffBannerHtml = r.diffBanner ? `
        <div class="chubby-diff-banner">
            vs ${escapeHtml(new Date(r.diffFromTs).toLocaleDateString())}: ${r.diffBanner.summaryLines.map(l => escapeHtml(l)).join(' · ')}
        </div>` : '';

    if (isSynth) {
        const sourceCount = r.evidencePack ? r.evidencePack.evidenceRows.length : 0;
        const modelLabel = r.modelBadge && r.modelBadge !== 'HYDROGEN' ? r.modelBadge : 'Hydrogen';
        const cursorHtml = r.isStreaming ? '<span class="chubby-stream-cursor" aria-hidden="true"></span>' : '';
        const evMap = buildEvidenceLookup(r.evidencePack, q && q.rows);
        const isStructuredPlan = !r.isStreaming && !r.synthError && r.planBlueprint && Array.isArray(r.planBlueprint.blocks) && r.planBlueprint.blocks.length > 0;
        if (isStructuredPlan) {
            const planRender = renderStructuredPlanHtml(r.planBlueprint, r.answerText, r.verifiedCitations, evMap, q);
            slot.innerHTML = `
            <div class="chubby-result is-synthesis is-plan">
                ${diffBannerHtml}
                ${planRender.bodyHtml}
                <div class="chubby-result-foot">
                    <div class="chubby-foot-links">
                        ${r.evidencePack ? `<button type="button" class="chubby-foot-link is-uv" id="chubby-toggle-evidence">${escapeHtml(modelLabel)} · ${sourceCount} sources</button>` : ''}
                        ${r.id ? `<button type="button" class="chubby-foot-link ${isPinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(r.id)}">${isPinned ? '★ pinned' : '☆ pin'}</button>` : ''}
                    </div>
                </div>
                ${r.evidencePack ? `
                    <div class="chubby-evidence-drawer" id="chubby-evidence-drawer" ${r.showEvidence ? '' : 'hidden'}>
                        ${r.evidencePack.evidenceRows.map(er => `
                            <div>
                                <button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(er.qid)}">${escapeHtml(evMap.get(er.qid) || er.qid)}</button>
                                <span>${escapeHtml(er.firstAttemptResult || er.status)}</span>
                            </div>
                        `).join('')}
                    </div>` : ''}
                ${planRender.tabsHtml}
            </div>`;
            hydrateChubbyMath(slot);
            try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
            if (_isMiniOpen) renderMiniReply();
            return;
        }
        const gridRows = (q && Array.isArray(q.rows)) ? q.rows.slice(0, 12) : [];
        const gridHtml = gridRows.length > 0 ? buildQuestionGridHtml(gridRows, q.filters && q.filters.metric) : '';
        slot.innerHTML = `
        <div class="chubby-result is-synthesis">
            ${diffBannerHtml}
            <div class="chubby-synth-panel">
                <div class="chubby-synth-body" id="chubby-synth-body">
                    ${r.synthError
                        ? `<p style="color:#ff8e98;">${escapeHtml(r.synthError)}</p>`
                        : (renderSafeSynthesisHtml(r.answerText || 'Thinking…', r.verifiedCitations, evMap) + cursorHtml)}
                </div>
                <div class="chubby-result-foot">
                    <div class="chubby-foot-links">
                        ${gridRows.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-quick-blitz-btn">▶ Start Session (${Math.min(5, gridRows.length)})</button>` : ''}
                        ${r.evidencePack ? `<button type="button" class="chubby-foot-link is-uv" id="chubby-toggle-evidence">${escapeHtml(modelLabel)} · ${sourceCount} sources</button>` : ''}
                        ${r.id ? `<button type="button" class="chubby-foot-link ${isPinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(r.id)}">${isPinned ? '★ pinned' : '☆ pin'}</button>` : ''}
                    </div>
                </div>
                ${r.evidencePack ? `
                    <div class="chubby-evidence-drawer" id="chubby-evidence-drawer" ${r.showEvidence ? '' : 'hidden'}>
                        ${r.evidencePack.evidenceRows.map(er => `
                            <div>
                                <button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(er.qid)}">${escapeHtml(evMap.get(er.qid) || er.qid)}</button>
                                <span>${escapeHtml(er.firstAttemptResult || er.status)}</span>
                            </div>
                        `).join('')}
                    </div>` : ''}
            </div>
            ${gridHtml}
        </div>`;
        hydrateChubbyMath(slot);
        try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    const titleText = q.resolvedChapter || q.headline;
    const metaText = buildCompactHeadSummary(r);
    const toggleHtml = buildDisambigToggleHtml(r);

    slot.innerHTML = `
    <div class="chubby-result">
        ${diffBannerHtml}
        <div class="chubby-result-head">
            <h3 class="chubby-headline">${escapeHtml(titleText)}</h3>
            ${(metaText || toggleHtml) ? `<div class="chubby-head-meta">${metaText ? `<span>${escapeHtml(metaText)}</span>` : ''}${toggleHtml}</div>` : ''}
        </div>
        ${buildIntentBodyHtml(r)}
        ${q.intent !== 'unsupported' ? `
        <div class="chubby-result-foot">
            <div class="chubby-foot-links">
                ${q.rows && q.rows.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-quick-blitz-btn">▶ Start Session (${Math.min(5, q.rows.length)})</button>` : ''}
                <button type="button" class="chubby-foot-link is-uv" id="chubby-escalate-btn">Ask Hydrogen why →</button>
                ${r.id ? `<button type="button" class="chubby-foot-link ${isPinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(r.id)}">${isPinned ? '★ pinned' : '☆ pin'}</button>` : ''}
            </div>
        </div>` : ''}
    </div>`;
    hydrateChubbyMath(slot);
    try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
    if (_isMiniOpen) renderMiniReply();
}

// ── Rendering: TAGS Explorer & Tag Detail Card Grid ──────────────────────────

function renderTagsPane() {
    const pane = document.getElementById('chubby-tags-pane');
    if (!pane) return;
    updateTagsCountBadge();

    const tags = Array.isArray(AppState.studyTags) ? AppState.studyTags : [];
    const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
    const byId = new Map(bank.filter(q => q && q.id != null).map(q => [String(q.id), q]));
    const studyTagMap = buildQuestionTagMap(tags);

    if (_selectedTagId) {
        const tag = tags.find(t => t && t.id === _selectedTagId);
        if (!tag) {
            _selectedTagId = null;
        } else {
            const liveQs = (tag.questionIds || []).map(id => byId.get(String(id))).filter(Boolean);
            const rows = liveQs.map((q, idx) => {
                const solved = isQuestionSolvedOrLogged(q);
                return {
                    id: String(q.id),
                    chapterIndex: idx + 1,
                    subject: (q.subject || 'physics').toLowerCase(),
                    chapter: q.chapter || 'General',
                    questionType: String(q.type || 'text').toLowerCase(),
                    hasImage: Boolean(q.imageDataUrl || q.driveImageId || q.diagramImageUrl),
                    status: q.status || 'unsolved',
                    firstResult: q.firstAttemptResult || null,
                    timeTaken: Number(q.timeTaken) || 0,
                    tier: q.qElo ? `E${Math.round(q.qElo)}` : '',
                    errorReason: q.errorReason || null,
                    isSolved: solved,
                    snippet: solved ? truncateMathSafe(q.extractedText || q.mistakeNote || '', 180, { inlineOnly: true }) : '',
                };
            });
            const dueBadge = tag.dueDate
                ? `<span class="chubby-tag-due-badge">SCHEDULED · ${escapeHtml(formatShortDateLabel(tag.dueDate))}</span>`
                : '';

            pane.innerHTML = `
                <div class="chubby-pane-head">
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                        <button type="button" class="chubby-foot-link" id="chubby-tag-back">← TAGS</button>
                        <h3 class="chubby-pane-title">${escapeHtml(tag.name)}</h3>
                        ${dueBadge}
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                        ${tag.dueDate ? `<button type="button" class="chubby-foot-link" data-open-sched-date="${escapeHtml(tag.dueDate)}">CALENDAR ↗</button>` : ''}
                        <button type="button" class="chubby-start-blitz-btn" id="chubby-tag-blitz-btn" ${rows.length ? '' : 'disabled'}>▶ SESSION (${rows.length})</button>
                    </div>
                </div>
                ${buildQuestionGridHtml(rows, 'total_time', studyTagMap)}
            `;
            hydrateChubbyMath(pane);
            try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
            return;
        }
    }

    const sorted = [...tags].sort((a, b) => {
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    const listHtml = sorted.length === 0
        ? `<div class="chubby-log-sub" style="padding:18px 0;">No study tags yet. Hold-select any question card or create an intelligent tag like "complete by tomorrow".</div>`
        : `<div class="chubby-tag-list-stack">${sorted.map(t => {
            const liveQs = (t.questionIds || []).map(id => byId.get(String(id))).filter(Boolean);
            let doneCount = 0;
            if (t.dueDate) {
                for (const q of liveQs) {
                    const thr = Number(t.addedAtByQid?.[String(q.id)]) || t.createdAt || 0;
                    if (isScheduledQuestionDone(q, thr, AppState.chubbyPractices || [])) doneCount++;
                }
            }
            const dueHtml = t.dueDate
                ? `<span class="chubby-tag-due-badge">${escapeHtml(formatShortDateLabel(t.dueDate))} · ${doneCount}/${liveQs.length}</span>`
                : '';
            return `
            <div class="chubby-tag-bar" data-open-tag-id="${escapeHtml(t.id)}">
                <div class="chubby-tag-bar-main">
                    <span class="chubby-tag-bar-name">${escapeHtml(t.name)}</span>
                    ${dueHtml}
                </div>
                <div class="chubby-tag-bar-actions">
                    <span class="chubby-tag-count">${liveQs.length} Qs</span>
                    <button type="button" class="chubby-foot-link" data-blitz-tag-id="${escapeHtml(t.id)}" ${liveQs.length ? '' : 'disabled'}>▶ session</button>
                    <button type="button" class="chubby-foot-link" data-del-tag-id="${escapeHtml(t.id)}" aria-label="Delete tag">×</button>
                </div>
            </div>`;
        }).join('')}</div>`;

    pane.innerHTML = `
        <div class="chubby-pane-head">
            <h3 class="chubby-pane-title">STUDY TAGS (${tags.length})</h3>
            <form class="chubby-tag-create-form" id="chubby-tag-create-form" autocomplete="off">
                <input type="text" id="chubby-tag-new-input" maxlength="64" placeholder="New tag or 'complete by tomorrow'..." aria-label="Create study tag" />
                <button type="submit" class="chubby-foot-link is-uv">+ CREATE</button>
            </form>
        </div>
        ${listHtml}
    `;
}

// ── Rendering: HISTORY (QUERIES | BLITZES Segmented Toggle) ──────────────────

const AUTOPSY_FRICTION_TAGS = ['CALC', 'CONCEPT', 'FORMULA', 'APPROACH'];

function _statusLabelForPractice(st) {
    if (st === 'completed') return ['DONE', 'is-done'];
    if (st === 'timed_out') return ['TIME UP', 'is-timeout'];
    if (st === 'in_progress') return ['LIVE', 'is-live'];
    return ['ABORTED', 'is-aborted'];
}

function renderAutopsyDetailHtml(session) {
    const sum = buildBlitzAutopsySummary(session);
    const items = Array.isArray(session.items) ? session.items : [];
    const plannedQids = Array.isArray(session.plannedQids) ? session.plannedQids : [];
    const submittedSet = new Set(items.map(it => String(it.qid)));
    const unsubmittedQids = plannedQids.filter(id => !submittedSet.has(String(id)));

    const runStr = formatDurationCompact(sum.totalRunSecs);
    const prevStr = sum.totalPrevSecs > 0 ? formatDurationCompact(sum.totalPrevSecs) : null;
    const deltaSign = sum.timeDeltaSecs <= 0 ? '−' : '+';
    const pctStr = sum.pctChange != null ? ` (${sum.pctChange <= 0 ? '' : '+'}${sum.pctChange}%)` : '';
    const paceSummary = prevStr
        ? `${runStr} vs ${prevStr} prior · ${deltaSign}${formatDurationCompact(Math.abs(sum.timeDeltaSecs))}${pctStr}`
        : `Total active time ${runStr}`;

    const rowsHtml = items.map((it) => {
        const isCorrect = it.result === 'correct';
        const prevT = it.prevTimeSecs > 0 ? formatDurationCompact(it.prevTimeSecs) : '—';
        const runT = formatDurationCompact(it.runTimeSecs);
        const eloStr = it.eloDelta ? `${it.eloDelta > 0 ? '+' : ''}${it.eloDelta} ELO` : '';
        const curFrics = Array.isArray(it.friction) ? it.friction : [];
        const frictionPicker = (it.wasVault && !isCorrect) ? `
            <div class="chubby-friction-row">
                <span class="chubby-friction-lbl">${curFrics.length ? 'Tagged:' : 'Unclassified — tag fault:'}</span>
                <div class="chubby-friction-pills">
                    ${AUTOPSY_FRICTION_TAGS.map(tag => `
                        <button type="button" class="chubby-ctrl-pill ${curFrics.includes(tag) ? 'is-active' : ''}"
                            data-autopsy-sid="${escapeHtml(session.sessionId)}"
                            data-autopsy-qid="${escapeHtml(it.qid)}"
                            data-autopsy-log="${escapeHtml(it.logId || '')}"
                            data-autopsy-tag="${tag}">${tag}</button>
                    `).join('')}
                </div>
            </div>` : '';

        return `
        <div class="chubby-autopsy-item">
            <div class="chubby-autopsy-item-top">
                <div class="chubby-autopsy-item-id">
                    <button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(it.qid)}">${escapeHtml(it.chapter || it.qid)} · ${escapeHtml(it.tier || '')}</button>
                    ${it.wasVault ? `<span class="chubby-vault-tag">VAULT</span>` : ''}
                </div>
                <div class="chubby-autopsy-item-metrics">
                    <span class="${isCorrect ? 'chubby-q-status-solved' : 'chubby-q-status-wrong'}">${isCorrect ? 'HIT' : 'WRONG'}</span>
                    <span class="chubby-mono">${escapeHtml(prevT)} → ${escapeHtml(runT)}</span>
                    ${eloStr ? `<span class="chubby-mono">${escapeHtml(eloStr)}</span>` : ''}
                </div>
            </div>
            ${frictionPicker}
        </div>`;
    }).join('');

    const skippedHtml = unsubmittedQids.length > 0 ? `
        <div class="chubby-autopsy-note">Timed out / unsubmitted (${unsubmittedQids.length} untouched in bank)</div>` : '';

    return `
    <div class="chubby-autopsy-card">
        <div class="chubby-diff-banner">${sum.correct}/${sum.planned} hit${sum.accuracyPct != null ? ` (${sum.accuracyPct}%)` : ''} · ${escapeHtml(paceSummary)}</div>
        ${sum.earlyGuardedCount > 0 ? `<div class="chubby-autopsy-note">SR interval preserved (&lt;12h) on ${sum.earlyGuardedCount} non-due Vault ${sum.earlyGuardedCount === 1 ? 'card' : 'cards'}.</div>` : ''}
        <div class="chubby-autopsy-list">${rowsHtml || '<div class="chubby-q-sub">No questions submitted in this run.</div>'}</div>
        ${skippedHtml}
    </div>`;
}

async function renderLogbook() {
    const pane = document.getElementById('chubby-logbook-pane');
    if (!pane) return;
    _reconcileStalePracticesInState();
    await loadHistory();

    const practiceList = Array.isArray(AppState.chubbyPractices) ? AppState.chubbyPractices : [];
    const headerHtml = `
        <div class="chubby-pane-head">
            <h3 class="chubby-pane-title">HISTORY</h3>
            <div class="chubby-seg-track" role="tablist" aria-label="History type">
                <button type="button" class="chubby-seg-btn ${_historySubMode === 'queries' ? 'is-active' : ''}" data-hist-mode="queries">QUERIES (${_history.length})</button>
                <button type="button" class="chubby-seg-btn ${_historySubMode === 'blitzes' ? 'is-active' : ''}" data-hist-mode="blitzes">SESSIONS (<span id="chubby-practice-count">${practiceList.length}</span>)</button>
            </div>
        </div>
    `;

    if (_historySubMode === 'blitzes') {
        const filtered = practiceList.filter((s) => {
            if (!s) return false;
            if (_practiceFilter === 'all') return true;
            return s.status === _practiceFilter;
        });
        const filterBtns = [
            ['all', 'all'],
            ['completed', 'done'],
            ['timed_out', 'time up'],
            ['aborted', 'aborted'],
        ].map(([k, lbl]) => `
            <button type="button" class="chubby-log-filter-btn ${(_practiceFilter === k) ? 'is-active' : ''}" data-practice-filter="${k}">${lbl}</button>
        `).join('');

        const groups = new Map();
        for (const s of filtered) {
            const dKey = todayLocalKey(new Date(s.startedAt || s.updatedAt || Date.now()));
            if (!groups.has(dKey)) groups.set(dKey, []);
            groups.get(dKey).push(s);
        }

        let bodyHtml = '';
        if (filtered.length === 0) {
            bodyHtml = `<div class="chubby-log-sub" style="padding:14px 0;">No Chubby sessions yet. Hold-select cards or ask Chubby to start a session.</div>`;
        } else {
            for (const [dKey, entries] of groups.entries()) {
                bodyHtml += `<div class="chubby-log-day-lbl">${escapeHtml(dKey)}</div>`;
                for (const s of entries) {
                    const sum = buildBlitzAutopsySummary(s);
                    const [stLbl, stCls] = _statusLabelForPractice(s.status);
                    const tStr = new Date(s.startedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    const isExp = _expandedPracticeId === s.sessionId;
                    const items = Array.isArray(s.items) ? s.items : [];
                    const wrongSet = new Set(items.filter(it => it.result !== 'correct').map(it => String(it.qid)));
                    const submittedSet = new Set(items.map(it => String(it.qid)));
                    const missedCount = (Array.isArray(s.plannedQids) ? s.plannedQids : []).filter(id => wrongSet.has(String(id)) || !submittedSet.has(String(id))).length;
                    const subStr = `${sum.correct}/${sum.planned} hit · ${formatDurationCompact(sum.totalRunSecs)}${sum.totalPrevSecs > 0 ? ` (was ${formatDurationCompact(sum.totalPrevSecs)})` : ''}`;

                    bodyHtml += `
                    <div class="chubby-practice-entry">
                        <div class="chubby-log-entry-top">
                            <div class="chubby-log-prompt" data-practice-toggle="${escapeHtml(s.sessionId)}">◈ ${escapeHtml(s.title || 'Custom Session')} <span class="chubby-practice-pill ${stCls}">${stLbl}</span></div>
                            <span class="chubby-log-time">${escapeHtml(tStr)}</span>
                        </div>
                        <div class="chubby-log-sub">${escapeHtml(subStr)}</div>
                        <div class="chubby-log-actions">
                            <button type="button" class="chubby-foot-link is-uv" data-practice-toggle="${escapeHtml(s.sessionId)}">${isExp ? 'hide autopsy' : 'autopsy'}</button>
                            <button type="button" class="chubby-foot-link" data-practice-rerun="${escapeHtml(s.sessionId)}">re-run</button>
                            ${missedCount > 0 ? `<button type="button" class="chubby-foot-link" data-practice-rematch="${escapeHtml(s.sessionId)}">rematch missed (${missedCount})</button>` : ''}
                            <button type="button" class="chubby-foot-link" data-practice-del="${escapeHtml(s.sessionId)}">delete</button>
                        </div>
                        ${isExp ? renderAutopsyDetailHtml(s) : ''}
                    </div>`;
                }
            }
        }

        pane.innerHTML = `
            ${headerHtml}
            <div class="chubby-logbook-controls">
                <div class="chubby-log-filters">${filterBtns}</div>
                ${practiceList.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-clear-practices">clear</button>` : ''}
            </div>
            ${bodyHtml}
        `;
        return;
    }

    // Queries logbook
    const needle = _logSearch.trim().toLowerCase();
    const filtered = _history.filter(e => {
        if (!e) return false;
        if (_logFilter === 'exact' && e.lane !== 'exact') return false;
        if (_logFilter === 'synthesis' && e.lane !== 'synthesis') return false;
        if (_logFilter === 'pinned' && !e.pinned) return false;
        if (needle) {
            const hay = `${e.prompt || ''} ${e.headline || ''} ${e.answer || ''}`.toLowerCase();
            if (!hay.includes(needle)) return false;
        }
        return true;
    });

    const groups = new Map();
    for (const e of filtered) {
        const dKey = todayLocalKey(new Date(e.ts || Date.now()));
        if (!groups.has(dKey)) groups.set(dKey, []);
        groups.get(dKey).push(e);
    }

    const filterBtns = [
        ['all', 'all'],
        ['exact', 'exact'],
        ['synthesis', 'hydrogen'],
        ['pinned', 'pinned'],
    ].map(([k, lbl]) => `
        <button type="button" class="chubby-log-filter-btn ${(_logFilter === k) ? 'is-active' : ''}" data-log-filter="${k}">${lbl}</button>
    `).join('');

    let listHtml = '';
    if (filtered.length === 0) {
        listHtml = `<div class="chubby-log-sub" style="padding:14px 0;">Nothing logged yet.</div>`;
    } else {
        for (const [dKey, items] of groups.entries()) {
            listHtml += `<div class="chubby-log-day-lbl">${escapeHtml(dKey)}</div>`;
            for (const e of items) {
                const timeStr = new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                listHtml += `
                <div class="chubby-log-entry">
                    <div class="chubby-log-entry-top">
                        <div class="chubby-log-prompt" data-log-open="${escapeHtml(e.id)}">${escapeHtml(e.prompt)}</div>
                        <span class="chubby-log-time">${escapeHtml(timeStr)}</span>
                    </div>
                    <div class="chubby-log-sub">${escapeHtml(e.headline || '')}</div>
                    <div class="chubby-log-actions">
                        <button type="button" class="chubby-foot-link" data-log-open="${escapeHtml(e.id)}">open</button>
                        <button type="button" class="chubby-foot-link is-uv" data-log-reask="${escapeHtml(e.id)}">re-ask today</button>
                        <button type="button" class="chubby-foot-link ${e.pinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(e.id)}">${e.pinned ? '★ pinned' : '☆ pin'}</button>
                        <button type="button" class="chubby-foot-link" data-log-del="${escapeHtml(e.id)}">delete</button>
                    </div>
                </div>`;
            }
        }
    }

    pane.innerHTML = `
        ${headerHtml}
        <div class="chubby-logbook-controls">
            <div class="chubby-log-filters">${filterBtns}</div>
            <input type="search" class="chubby-log-search" id="chubby-log-search" value="${escapeHtml(_logSearch)}" placeholder="search history…" aria-label="Search history" />
            ${_history.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-clear-history">clear</button>` : ''}
        </div>
        ${listHtml}
    `;
    hydrateChubbyMath(pane);
}

// ── Query Execution Orchestrator & Rich Agent Loop ───────────────────────────

const TELEMETRY_DOMAIN_INTENT = {
    heartbeat: 'heartbeat_status', elo: 'elo_status', cns: 'cns_status', cortex: 'cortex_leaks',
    mocks: 'mock_status', focus: 'focus_status', bounty: 'bounty_status', practices: 'chubby_practice_summary',
    schedule: 'schedule_status', study_tags: 'study_tags_status',
};
let _undoTimer = null;

function buildBlitzPlanFromIds(ids, title, durationSecs, snapshot, sourcePrompt) {
    const byId = new Map((snapshot.questions || []).map(q => [String(q.id), q]));
    const picked = (ids || []).map(String).map(id => byId.get(id)).filter(Boolean).slice(0, 30);
    const vaultCount = picked.filter(q => q.errorReason || q.status === 'error' || q.status === 'wrong').length;
    return {
        isBlitzCommand: true,
        title: title || `Custom Session (${picked.length})`,
        sourcePrompt: sourcePrompt || '',
        durationSecs: Math.max(0, Math.round(Number(durationSecs) || 0)),
        requestedCount: picked.length,
        count: picked.length,
        selectionMode: 'top',
        useWorkingSet: false,
        missingCount: 0,
        poolQuestions: picked,
        poolIds: picked.map(q => String(q.id)),
        questions: picked,
        questionIds: picked.map(q => String(q.id)),
        prevTotalSecs: picked.reduce((s, q) => s + Math.max(0, Math.round(Number(q.timeTaken) || 0)), 0),
        vaultCount,
        normalCount: picked.length - vaultCount,
    };
}

export async function openBlitzPreviewFromIds(ids, opts = {}) {
    const reason = getBlockReason();
    if (reason) {
        showBlockedWhisper(reason);
        return false;
    }
    const cleanIds = Array.from(new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean)));
    if (!cleanIds.length) return false;
    try { if (window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
    const snapshot = await buildDataSnapshot();
    const durSecs = Number.isFinite(Number(opts.durationSecs)) ? Number(opts.durationSecs) : Math.max(300, cleanIds.length * 120);
    const plan = buildBlitzPlanFromIds(cleanIds, opts.title || `Custom Session (${cleanIds.length})`, durSecs, snapshot, opts.sourcePrompt || 'Selected cards');
    _activeResult = {
        id: `blitz_prev_${Date.now()}`,
        prompt: opts.title || 'Selected Session',
        lane: 'blitz-preview',
        blitzPlan: plan,
    };
    await openChubby({ origin: opts.origin || 'system', preserveResult: true, tab: 'ask' });
    renderActiveResult();
    setMood('exact', '');
    return true;
}

async function handleFastAction(fast, prompt, snapshot) {
    const id = `act_${Date.now()}`;
    if (fast.kind === 'blitz_preview') {
        const plan = buildBlitzPlanFromIds(fast.questionIds, fast.title, fast.durationSecs, snapshot, fast.sourcePrompt);
        _activeResult = { id, prompt, lane: 'blitz-preview', blitzPlan: plan };
        renderActiveResult();
        setMood(plan.questions.length ? 'exact' : 'error', plan.questions.length ? '' : 'No matching questions found');
        return;
    }
    if (fast.tier === 3) {
        _activeResult = { id, prompt, lane: 'action', action: fast, state: 'refused', summary: fast.summary };
        renderActiveResult();
        setMood('exact', '');
        return;
    }
    if (fast.tier === 2) {
        _activeResult = { id, prompt, lane: 'action', action: fast, state: 'pending', summary: fast.summary };
        renderActiveResult();
        setMood('exact', '');
        return;
    }
    const res = await executeChubbyAction(fast);
    _activeResult = { id, prompt, lane: 'action', action: { ...fast, title: fast.title || 'DONE' }, state: res.ok ? 'done' : 'refused', summary: res.summary || fast.summary };
    renderActiveResult();
    setMood('exact', '');
    if (res.ok && res.closeOverlay) {
        setTimeout(() => {
            try {
                if (_isMiniOpen) closeMiniChubby();
                if (_isOpen) closeChubby();
            } catch (_) {}
        }, 250);
    }
}

function syncAgentModeUi() {
    const btn = document.getElementById('chubby-mode-toggle');
    if (btn) {
        const isAgent = _agentMode === 'agent';
        btn.classList.toggle('is-agent', isAgent);
        const span = btn.querySelector('span');
        if (span) span.textContent = isAgent ? 'AGENT' : 'CLASSIC';
        else btn.textContent = isAgent ? 'AGENT' : 'CLASSIC';
        btn.title = isAgent
            ? 'Agent Mode ON (Hydrogen orchestrates + calls Decision-1 & OCR hierarchy). Click for Classic.'
            : 'Classic Mode ON (Decision-1 front-door router). Click for Agent Mode.';
    }
    const input = document.getElementById('chubby-input');
    if (input) {
        input.placeholder = _agentMode === 'agent'
            ? 'Ask Chubby anything or attach photos (IMG)…'
            : 'Ask Chubby anything...';
    }
}

function syncModsPill() {
    const mods = listTempMods();
    const activeMods = mods.filter(m => m.enabled);
    const safeInfo = getModSafeModeInfo();

    const countEl = document.getElementById('chubby-mods-count');
    if (countEl) countEl.textContent = String(mods.length);

    const pill = document.getElementById('chubby-mods-pill');
    if (!pill) return;
    if (safeInfo.active) {
        pill.hidden = false;
        pill.classList.add('is-safemode');
        const span = pill.querySelector('span');
        if (span) span.textContent = 'SAFE MODE';
        else pill.textContent = 'SAFE MODE';
        pill.title = 'Safe Mode is active (mods paused). Click to inspect MODS.';
        return;
    }

    pill.classList.remove('is-safemode');
    pill.hidden = activeMods.length === 0;
    const span = pill.querySelector('span');
    const lbl = `MODS · ${activeMods.length}`;
    if (span) span.textContent = lbl;
    else pill.textContent = lbl;
    if (activeMods.length > 0) {
        pill.title = `${activeMods.length} active mod(s): ${activeMods.map(m => m.name).join(', ')}. Click to manage, pin, pause, or clear.`;
    }
}

function renderModsPane() {
    const pane = document.getElementById('chubby-mods-pane');
    if (!pane) return;
    const mods = listTempMods();
    const activeCount = mods.filter(m => m.enabled).length;
    const pinnedCount = mods.filter(m => m.pinned).length;
    const sessionCount = mods.filter(m => !m.pinned).length;
    const safeInfo = getModSafeModeInfo();

    const reasonLabel = safeInfo.reason === 'url'
        ? 'URL flag (?safemode=1)'
        : (safeInfo.reason === 'crash_guard' ? 'automatic boot crash guard' : 'manual Safe Mode toggle');

    const safeBannerHtml = safeInfo.active
        ? `<div class="chubby-safemode-banner">
            <div class="chubby-safemode-banner-title">SAFE MODE ACTIVE (${escapeHtml(reasonLabel)})</div>
            <div class="chubby-safemode-banner-copy">All mod CSS &amp; JS execution is paused so you can inspect, unpin, or delete any broken mod safely.${safeInfo.reason === 'url' ? ' Remove <code>?safemode=1</code> from the URL to resume normal boot.' : ''}</div>
        </div>`
        : '';

    const listHtml = mods.length === 0
        ? `<div class="chubby-mods-empty">No mods yet. Ask Chubby in <strong>AGENT</strong> mode to create a runtime CSS/JS mod, then click <em>Approve &amp; Run</em> (session) or <em>Approve &amp; Pin</em> (persists across reloads). Recovery URL: <code>?safemode=1</code>.</div>`
        : mods.map(m => {
            const dotClass = m.lastError ? 'is-err' : (m.enabled ? 'is-live' : 'is-paused');
            const statusText = m.lastError ? 'ERROR' : (m.enabled ? 'ACTIVE' : 'PAUSED');
            const scopeText = m.pinned ? 'PINNED' : 'SESSION';
            const kindBits = [m.hasCss ? 'CSS' : '', m.hasJs ? 'JS' : ''].filter(Boolean).join(' + ');
            const codePreview = [
                m.css ? `/* CSS */\n${m.css}` : '',
                m.js ? `// JS\n${m.js}` : '',
                m.cleanupJs ? `// Cleanup JS\n${m.cleanupJs}` : '',
            ].filter(Boolean).join('\n\n');
            return `
            <div class="chubby-mod-card ${m.enabled ? 'is-enabled' : 'is-paused'}" data-mod-id="${escapeHtml(m.id)}">
                <div class="chubby-mod-head">
                    <span class="chubby-mod-dot ${dotClass}" aria-hidden="true"></span>
                    <span class="chubby-mod-name">${escapeHtml(m.name)}</span>
                    <span class="chubby-mod-badge ${m.pinned ? 'is-pinned' : ''}">${scopeText}</span>
                    ${kindBits ? `<span class="chubby-mod-badge">${escapeHtml(kindBits)}</span>` : ''}
                    <span class="chubby-mod-status">${statusText}</span>
                </div>
                ${m.description ? `<div class="chubby-mod-desc">${escapeHtml(m.description)}</div>` : ''}
                ${m.lastError ? `<div class="chubby-mod-err">Error: ${escapeHtml(m.lastError)}</div>` : ''}
                ${codePreview ? `<details class="chubby-mod-code"><summary>Inspect code</summary><pre class="chubby-code-preview is-mini"><code>${escapeHtml(codePreview)}</code></pre></details>` : ''}
                <div class="chubby-mod-actions">
                    <button type="button" class="chubby-foot-link ${m.enabled ? '' : 'is-uv'}" data-mod-toggle="${escapeHtml(m.id)}" ${(safeInfo.active && !m.enabled) ? 'disabled' : ''}>${m.enabled ? 'pause' : 'enable'}</button>
                    <button type="button" class="chubby-foot-link ${m.pinned ? 'is-active' : ''}" data-mod-pin="${escapeHtml(m.id)}">${m.pinned ? 'unpin' : 'pin across reloads'}</button>
                    <button type="button" class="chubby-foot-link" data-mod-del="${escapeHtml(m.id)}">delete</button>
                </div>
            </div>`;
        }).join('');

    pane.innerHTML = `
        <div class="chubby-mods-header">
            <div>
                <div class="chubby-headline">RUNTIME MODS</div>
                <div class="chubby-q-sub">${activeCount} active · ${pinnedCount} pinned · ${sessionCount} session</div>
            </div>
            <div class="chubby-mods-toolbar">
                <button type="button" class="chubby-safemode-btn ${safeInfo.active ? 'is-on' : ''}" id="chubby-safemode-toggle">${safeInfo.active ? 'SAFE MODE · ON' : 'SAFE MODE · OFF'}</button>
                ${activeCount > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-mods-disable-all">pause all</button>` : ''}
                ${sessionCount > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-mods-clear-session">clear session</button>` : ''}
            </div>
        </div>
        ${safeBannerHtml}
        <div class="chubby-mods-list">${listHtml}</div>
    `;
}

function renderAttachmentsBar() {
    const bar = document.getElementById('chubby-attachments-bar');
    if (!bar) return;
    if (!_attachedImages.length) {
        bar.hidden = true;
        bar.innerHTML = '';
        return;
    }
    bar.hidden = false;
    bar.innerHTML = _attachedImages.map((img, idx) => `
        <div class="chubby-attach-chip" data-attach-idx="${idx}">
            <img class="chubby-attach-thumb" src="${escapeHtml(img.dataUrl)}" alt="${escapeHtml(img.name)}" />
            <span class="chubby-attach-name">${escapeHtml(img.name)}</span>
            <button type="button" class="chubby-attach-rm" data-remove-attach="${idx}" aria-label="Remove photo">×</button>
        </div>
    `).join('');
}

async function addAttachedImageFiles(fileList) {
    const files = Array.from(fileList || []).filter(f => f && String(f.type || '').startsWith('image/'));
    if (!files.length) return;
    for (const file of files) {
        if (_attachedImages.length >= 12) break;
        const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
        });
        if (!dataUrl) continue;
        _attachedImages.push({
            id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            name: file.name || `photo_${_attachedImages.length + 1}.png`,
            mimeType: file.type || 'image/png',
            dataUrl,
            sizeKb: Math.max(1, Math.round((file.size || dataUrl.length * 0.75) / 1024)),
        });
    }
    renderAttachmentsBar();
    syncPromptHasText();
}

function resolvePendingApproval(approved, { aborted = false, pin = false } = {}) {
    const pending = _pendingApproval;
    if (!pending) return false;
    _pendingApproval = null;
    try {
        pending.resolve({ approved: Boolean(approved), aborted: Boolean(aborted), pin: Boolean(pin) });
    } catch (_) {}
    return true;
}

function requestUserApproval({ kind, badge, title, explanation, code = '', signal } = {}) {
    if (signal && signal.aborted) {
        return Promise.resolve({ approved: false, aborted: true });
    }
    if (_pendingApproval) {
        resolvePendingApproval(false, { aborted: true });
    }
    return new Promise((resolve) => {
        const onAbort = () => {
            resolvePendingApproval(false, { aborted: true });
        };
        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }
        _pendingApproval = {
            kind,
            resolve: (res) => {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve(res);
            },
        };
        _activeResult = {
            id: `perm_${Date.now()}`,
            prompt: title || 'Approval Required',
            lane: 'permission',
            permission: {
                kind,
                badge: badge || 'PERMISSION',
                title: title || 'Approval Required',
                explanation: explanation || '',
                code: code || '',
            },
        };
        setMood('exact', 'Awaiting your approval…');
        renderActiveResult();
    });
}

function getActiveApiKeys() {
    if (Array.isArray(AppState.geminiApiKeys) && AppState.geminiApiKeys.length > 0) {
        return AppState.geminiApiKeys;
    }
    return AppState.geminiApiKey || '';
}

async function runAgentTurn(prompt, snapshot, signal, { attachedImages = [] } = {}) {
    let pendingBlitz = null;
    let surfacedRows = [];
    let lastUndoId = null;
    let createdModId = null;
    const toolTrace = [];
    const pushTrace = (lbl) => {
        if (lbl && !toolTrace.includes(lbl)) toolTrace.push(lbl);
    };
    const apiKeys = getActiveApiKeys();

    const systemText = buildAgentSystemPrompt(snapshot, {
        attachedImages,
        activeMods: listTempMods(),
    });

    const exec = async (name, args) => {
        if (name === 'read_app_map') {
            pushTrace('APP ATLAS');
            return readAppMap(args.section);
        }
        if (name === 'inspect_dom') {
            pushTrace('DOM INSPECT');
            return inspectDom(args);
        }
        if (name === 'call_decision_sorter') {
            setMood('synthesizing', 'Decision-1 · sorting candidates…');
            const sorted = await callDecisionSorterWithApi(apiKeys, args, { signal });
            pushTrace(sorted.engine === 'DECISION-1' ? 'DECISION-1' : 'SORTER');
            return sorted;
        }
        if (name === 'ocr_question_images') {
            const imgs = (Array.isArray(args.imageIndices) && args.imageIndices.length > 0)
                ? args.imageIndices.map(i => attachedImages[Number(i)]).filter(Boolean)
                : attachedImages;
            if (!imgs.length) {
                return { ok: false, error: 'No attached photos found in this request.' };
            }
            const ocrRes = await runChubbyOcrBatch(imgs, {
                apiKey: apiKeys,
                hint: args.hint || prompt,
                signal,
                onStatus: (msg) => setMood('synthesizing', msg),
            });
            if (ocrRes.ok) {
                pushTrace(`OCR · ${ocrRes.modelLabel || ocrRes.model}`);
            }
            return ocrRes;
        }
        if (name === 'manage_temp_mods') {
            const act = String(args.action || 'list').toLowerCase();
            if (act === 'safe_mode_status') {
                return { ok: true, ...getModSafeModeInfo(), mods: listTempMods() };
            }
            if (act === 'remove') {
                const res = await removeTempMod(args.modId);
                syncModsPill();
                return res;
            }
            if (act === 'clear_all') {
                const res = await clearAllTempMods({ includePinned: false });
                syncModsPill();
                return res;
            }
            if (act === 'unpin') {
                const res = await unpinMod(args.modId);
                syncModsPill();
                return res;
            }
            if (act === 'disable') {
                const res = await toggleModEnabled(args.modId, false);
                syncModsPill();
                return res;
            }
            if (act === 'pin' || act === 'enable') {
                const decision = await requestUserApproval({
                    kind: 'manage_temp_mods',
                    badge: act === 'pin' ? 'PIN MOD' : 'ENABLE MOD',
                    title: `${act === 'pin' ? 'Pin Mod Across Reloads' : 'Enable Mod'} (${args.modId || ''})`,
                    explanation: act === 'pin'
                        ? 'Persist this runtime mod in IndexedDB so it automatically runs on future reloads.'
                        : 'Activate this paused runtime mod for the current session.',
                    code: JSON.stringify(args, null, 2),
                    signal,
                });
                if (!decision.approved) {
                    return { ok: false, approved: false, message: decision.aborted ? 'Aborted.' : 'User denied permission.' };
                }
                const res = act === 'pin' ? await pinMod(args.modId) : await toggleModEnabled(args.modId, true);
                syncModsPill();
                return res;
            }
            return { ok: true, safeMode: getModSafeModeInfo(), mods: listTempMods() };
        }
        if (name === 'run_app_console') {
            const code = String(args.code || '');
            const explanation = String(args.explanation || 'Execute JavaScript in live app console.');
            const decision = await requestUserApproval({
                kind: 'run_app_console',
                badge: 'CONSOLE EXEC',
                title: 'Run App Console',
                explanation,
                code,
                signal,
            });
            if (!decision.approved) {
                return { ok: false, approved: false, message: decision.aborted ? 'Aborted.' : 'User denied permission.' };
            }
            setMood('synthesizing', 'Executing approved console snippet…');
            const res = await executeAppConsole(code, { explanation });
            if (res.undoId) lastUndoId = res.undoId;
            if (res.ok) pushTrace('CONSOLE');
            return res;
        }
        if (name === 'create_temp_mod') {
            let shouldPin = Boolean(args.pinned);
            if (shouldPin) {
                const codePreview = [
                    args.css ? `/* CSS */\n${args.css}` : '',
                    args.js ? `// JS\n${args.js}` : '',
                    args.cleanupJs ? `// Cleanup JS\n${args.cleanupJs}` : '',
                ].filter(Boolean).join('\n\n');
                const decision = await requestUserApproval({
                    kind: 'create_temp_mod',
                    badge: 'PIN MOD',
                    title: `Pin Mod · ${args.name || 'Mod'}`,
                    explanation: String(args.description || 'Persist runtime mod across reloads in IndexedDB.'),
                    code: codePreview,
                    signal,
                });
                if (!decision.approved) {
                    return { ok: false, approved: false, message: decision.aborted ? 'Aborted.' : 'User denied permission.' };
                }
                shouldPin = Boolean(decision.pin);
            }
            setMood('synthesizing', shouldPin ? 'Pinning & applying mod…' : 'Applying session mod…');
            const res = await createTempMod({ ...args, pinned: shouldPin });
            syncModsPill();
            if (res.ok) {
                createdModId = res.id;
                pushTrace(shouldPin ? 'PINNED MOD' : 'SESSION MOD');
                return { ...res, _stopLoop: true };
            }
            return res;
        }
        if (name === 'bulk_import_questions') {
            const batch = args.batchId ? getOcrBatch(args.batchId) : null;
            const list = batch ? batch.items : (Array.isArray(args.items) ? args.items : []);
            const targetSubj = String(args.subject || AppState.currentSubject || 'physics').toUpperCase();
            const targetChap = String(args.chapter || AppState.currentChapter || 'General');
            const previewLines = list.slice(0, 8).map((q, idx) =>
                `${idx + 1}. [${q.type || 'q'}] ${truncateMathSafe(q.extractedText || q.text || '', 96, { inlineOnly: true })}`
            );
            if (list.length > 8) previewLines.push(`… and ${list.length - 8} more question(s).`);
            const decision = await requestUserApproval({
                kind: 'bulk_import_questions',
                badge: 'BULK IMPORT',
                title: `Import ${list.length} Question(s) → ${targetSubj} · ${targetChap}`,
                explanation: args.studyTag
                    ? `One-shot import of ${list.length} question(s) into ${targetSubj} / ${targetChap} tagged "${args.studyTag}".`
                    : `One-shot import of ${list.length} question(s) into ${targetSubj} / ${targetChap}.`,
                code: previewLines.join('\n'),
                signal,
            });
            if (!decision.approved) {
                return { ok: false, approved: false, message: decision.aborted ? 'Aborted.' : 'User denied permission.' };
            }
            setMood('synthesizing', `Importing ${list.length} question(s)…`);
            const res = await bulkImportQuestions(args);
            if (res.undoId) lastUndoId = res.undoId;
            if (res.ok) pushTrace(`IMPORT · ${res.importedCount}`);
            return res;
        }
        if (name === 'query_bank') {
            const qr = executeQuery({ ...DEFAULT_FILTERS, intent: 'find_questions', ...args }, snapshot);
            const lim = Math.min(30, Math.max(1, Number(args.limit) || 15));
            const rows = (qr.rows || []).slice(0, lim);
            surfacedRows = rows;
            pushTrace('BANK QUERY');
            return {
                headline: qr.headline,
                aggregates: qr.aggregates,
                rows: rows.map(r => ({
                    id: r.id,
                    chapter: r.chapter,
                    subject: r.subject,
                    status: r.status,
                    qElo: r.qElo,
                    tier: r.tier,
                    timeTaken: r.timeTaken,
                    errorReason: r.errorReason,
                    tags: r.tags,
                    studyTags: r.studyTags,
                    snippet: r.isSolved ? r.snippet : '[REDACTED_UNSOLVED]',
                })),
            };
        }
        if (name === 'get_telemetry') {
            const intent = TELEMETRY_DOMAIN_INTENT[args.domain] || 'heartbeat_status';
            const qr = executeQuery({ ...DEFAULT_FILTERS, intent }, snapshot);
            pushTrace(`TELEMETRY · ${String(args.domain || 'heartbeat').toUpperCase()}`);
            return {
                headline: qr.headline,
                subtitle: qr.subtitle,
                vitals: qr.vitalsView,
                elo: qr.eloView,
                cns: qr.cnsView,
                cortexLeaks: qr.cortexLeaks,
                mocks: qr.mockView,
                focus: qr.focusView,
                bounty: qr.bountyView,
                schedule: qr.scheduleView,
                studyTags: qr.studyTagsView,
            };
        }
        if (name === 'prepare_blitz_preview') {
            pendingBlitz = buildBlitzPlanFromIds(args.questionIds, args.title, (Number(args.durationMinutes) || 0) * 60, snapshot, prompt);
            pushTrace('BLITZ');
            return { ok: true, count: pendingBlitz.questions.length };
        }
        if (name === 'inspect_question') {
            pushTrace('INSPECT');
            return await executeChubbyAction({ tier: 1, kind: 'inspect_question', questionId: args.questionId });
        }

        const isGated = GATED_AGENT_TOOLS.has(name);
        const fast = { tier: isGated ? 2 : 1, kind: name, ...args };
        if (isGated) {
            const decision = await requestUserApproval({
                kind: name,
                badge: 'STATE EDIT',
                title: name.replace(/_/g, ' ').toUpperCase(),
                explanation: `Run ${name.replace(/_/g, ' ')} with args: ${JSON.stringify(args || {}).slice(0, 200)}`,
                code: JSON.stringify(args || {}, null, 2),
                signal,
            });
            if (!decision.approved) {
                return { ok: false, approved: false, message: decision.aborted ? 'Aborted.' : 'User denied permission.' };
            }
        }
        const r = await executeChubbyAction(fast);
        if (r.undoId) lastUndoId = r.undoId;
        if (r.ok) pushTrace(name.toUpperCase().replace(/_/g, ' '));
        return { ok: r.ok, summary: r.summary, undoId: r.undoId || null };
    };

    const out = await runHydrogenAgentLoop(
        apiKeys,
        systemText,
        prompt,
        CHUBBY_AGENT_TOOL_DECLARATIONS,
        exec,
        {
            signal,
            maxTurns: 8,
            conversationHistory: _sessionTurns,
            onStatus: (toolName) => setMood('synthesizing', `TOOL · ${String(toolName || '').toUpperCase().replace(/_/g, ' ')}`),
            onKeySwitch: (meta, err) => setMood('synthesizing', `Key #${meta.keyIndex + 1} (${err?.status || err?.code || 'err'}) → switching key…`),
        }
    );

    if (out.text) {
        _sessionTurns.push({ role: 'user', parts: [{ text: prompt }] });
        _sessionTurns.push({ role: 'model', parts: [{ text: out.text }] });
        if (_sessionTurns.length > 12) _sessionTurns = _sessionTurns.slice(-12);
    }

    if (attachedImages.length > 0) {
        _attachedImages = [];
        renderAttachmentsBar();
    }

    const id = `agent_${Date.now()}`;
    if (pendingBlitz && pendingBlitz.questions.length) {
        _activeResult = { id, prompt, lane: 'blitz-preview', blitzPlan: pendingBlitz };
    } else if (out.text || out.toolCalls.length) {
        const toolSummaries = out.toolCalls.map(t => t.result && t.result.summary).filter(Boolean).join(' ');
        const fallbackSummary = out.partialError ? `Completed action; wrap-up note: ${out.partialError}` : '';
        _activeResult = {
            id,
            prompt,
            lane: 'action',
            action: { title: 'HYDROGEN AGENT' },
            state: 'done',
            summary: fallbackSummary,
            agentText: out.text || toolSummaries,
            rows: surfacedRows,
            undoId: lastUndoId,
            modId: createdModId,
            toolTrace,
        };
    } else {
        return false;
    }
    renderActiveResult();
    setMood('synthesized', '');
    return true;
}

async function applyPendingAction() {
    const r = _activeResult;
    if (!r || r.lane !== 'action' || r.state !== 'pending') return;
    const res = await executeChubbyAction(r.action);
    try { if (res.ok && window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
    r.state = res.ok ? 'done' : 'refused';
    r.summary = res.summary || r.summary;
    r.undoId = res.undoId || null;
    renderActiveResult();
    if (_undoTimer) clearTimeout(_undoTimer);
    if (r.undoId) {
        _undoTimer = setTimeout(() => {
            if (_activeResult === r) { r.undoId = null; renderActiveResult(); }
        }, 10000);
    }
    if (res.ok && res.closeOverlay) {
        setTimeout(() => {
            try {
                if (_isMiniOpen) closeMiniChubby();
                if (_isOpen) closeChubby();
            } catch (_) {}
        }, 250);
    }
}

async function openSessionFromPlanBlock(subjectOrAll, snapshotOverride = null) {
    if (!_activePlan || !Array.isArray(_activePlan.blocks) || _activePlan.blocks.length === 0) return false;
    const snap = snapshotOverride || await buildDataSnapshot();
    const targetSubj = String(subjectOrAll || 'all').toLowerCase();
    let ids = [];
    let durSecs = 0;
    let title = '';
    if (targetSubj === 'all' || targetSubj === 'full') {
        ids = [..._activePlan.allQuestionIds];
        durSecs = _activePlan.totalMins * 60;
        title = `Full Plan Session (${ids.length})`;
    } else {
        const blk = _activePlan.blocks.find(b => b.subject === targetSubj);
        if (!blk || !blk.questionIds.length) return false;
        ids = [...blk.questionIds];
        durSecs = blk.minutes * 60;
        title = `${blk.chapter} Session (${ids.length})`;
    }
    const plan = buildBlitzPlanFromIds(ids, title, durSecs, snap, _activeResult?.prompt || title);
    _activeResult = {
        id: `blitz_prev_${Date.now()}`,
        prompt: title,
        lane: 'blitz-preview',
        blitzPlan: plan,
    };
    renderActiveResult();
    setMood('exact', '');
    return true;
}

async function runAskPrompt(rawPrompt, opts = {}) {
    let prompt = String(rawPrompt || '').trim();
    const attachedSnapshot = [..._attachedImages];
    if (!prompt && attachedSnapshot.length > 0) {
        prompt = 'OCR attached photos and bulk import them.';
    }
    if (!prompt) return;

    if (_pendingApproval) {
        resolvePendingApproval(false, { aborted: true });
    }
    if (_abortController) {
        try { _abortController.abort(); } catch (_) {}
    }
    _abortController = new AbortController();
    const signal = _abortController.signal;

    const askBtn = document.getElementById('chubby-ask-btn');
    const miniAskBtn = document.getElementById('chubby-mini-ask-btn');
    if (askBtn) askBtn.disabled = true;
    if (miniAskBtn) miniAskBtn.disabled = true;

    try {
        setMood('routing', attachedSnapshot.length > 0 ? 'Preparing attached photos…' : 'Scanning question bank…');
        const snapshot = await buildDataSnapshot(prompt);

        const activeContext = (_activePlan || _sessionTurns.length > 0)
            ? {
                hasActivePlan: Boolean(_activePlan),
                totalMins: _activePlan?.totalMins || 0,
                blocks: _activePlan ? _activePlan.blocks.map(b => ({ subject: b.subject, chapter: b.chapter, minutes: b.minutes })) : [],
                hasConversation: _sessionTurns.length > 0,
                lastPrompt: _activeResult?.prompt || '',
            }
            : null;

        // Hydrogen-first Agentic Mode (default when online + API key present)
        const hasAnyKey = Boolean((Array.isArray(AppState.geminiApiKeys) && AppState.geminiApiKeys.length > 0) || AppState.geminiApiKey);
        if (!opts.forcedFilters && _agentMode === 'agent' && hasAnyKey && !isOfflineNow()) {
            if (attachedSnapshot.length === 0) {
                const blitzPlan = parseBlitzCommand(prompt, _workingSet, snapshot);
                if (blitzPlan) {
                    _activeResult = {
                        id: `blitz_prev_${Date.now()}`,
                        prompt,
                        lane: 'blitz-preview',
                        blitzPlan,
                    };
                    renderActiveResult();
                    setMood(blitzPlan.questions.length ? 'exact' : 'error', blitzPlan.questions.length ? '' : 'No matching questions found');
                    return;
                }
                const fast = parseFastAction(prompt, _workingSet, snapshot);
                if (fast && (fast.tier === 3 || (fast.tier === 1 && fast.kind !== 'blitz_preview'))) {
                    await handleFastAction(fast, prompt, snapshot);
                    return;
                }
            }
            setMood('synthesizing', 'Hydrogen Agent thinking…');
            const handled = await runAgentTurn(prompt, snapshot, signal, { attachedImages: attachedSnapshot });
            if (handled) return;
        }

        // Handle explicit active-plan launch replies BEFORE standalone command parsing ("yes start chemistry")
        if (!opts.forcedFilters && _activePlan) {
            const metaQuick = collectBankMeta(snapshot.questions, snapshot.chapters);
            const preCheck = activeContext ? await routePromptWithApi(AppState.geminiApiKey, prompt, {
                chapters: metaQuick.chapters,
                tags: metaQuick.tags,
                studyTags: snapshot.studyTags,
                prevFilters: _prevFilters,
                activeContext,
                signal,
            }) : null;
            if (preCheck && /^start_(full_plan|physics|chemistry|maths)$/.test(preCheck.sessionAction || '')) {
                const subMap = { start_full_plan: 'all', start_physics: 'physics', start_chemistry: 'chemistry', start_maths: 'maths' };
                if (await openSessionFromPlanBlock(subMap[preCheck.sessionAction], snapshot)) return;
            }
            opts._preRouted = preCheck;
        }

        if (!opts.forcedFilters) {
            const blitzPlan = parseBlitzCommand(prompt, _workingSet, snapshot);
            if (blitzPlan) {
                _activeResult = {
                    id: `blitz_prev_${Date.now()}`,
                    prompt,
                    lane: 'blitz-preview',
                    blitzPlan,
                };
                renderActiveResult();
                setMood(blitzPlan.questions.length ? 'exact' : 'error', blitzPlan.questions.length ? '' : 'No matching questions found');
                return;
            }
        }

        if (!opts.forcedFilters) {
            const fast = parseFastAction(prompt, _workingSet, snapshot);
            if (fast) {
                await handleFastAction(fast, prompt, snapshot);
                return;
            }
        }

        const meta = collectBankMeta(snapshot.questions, snapshot.chapters);

        const routed = opts.forcedFilters
            ? {
                lane: opts.forceSynthesis ? 'synthesis' : 'exact',
                filters: opts.forcedFilters,
                confidences: { intent: 1, metric: 1, chapter: 1 },
                disambiguationChips: [],
                routerEngine: 'FILTER-CHIP',
                latencyMs: 0,
                fallbackNotice: null,
                sessionAction: 'none',
                focusGoal: 'balanced',
                targetSubjects: 'all_three',
            }
            : (opts._preRouted || await routePromptWithApi(AppState.geminiApiKey, prompt, {
                chapters: meta.chapters,
                tags: meta.tags,
                studyTags: snapshot.studyTags,
                prevFilters: _prevFilters,
                activeContext,
                signal,
            }));

        if (!opts.forcedFilters && _activePlan && /^start_(full_plan|physics|chemistry|maths)$/.test(routed.sessionAction || '')) {
            const subMap = { start_full_plan: 'all', start_physics: 'physics', start_chemistry: 'chemistry', start_maths: 'maths' };
            if (await openSessionFromPlanBlock(subMap[routed.sessionAction], snapshot)) return;
        }

        if (!opts.forcedFilters && routed.filters && routed.filters.intent === 'agent_action' && AppState.geminiApiKey && !isOfflineNow()) {
            try {
                const handled = await runAgentTurn(prompt, snapshot, signal);
                if (handled) return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
            }
        }

        _prevFilters = routed.filters;
        let queryResult = executeQuery(routed.filters, snapshot);

        let planBlueprint = null;
        let scoreResponse = null;
        if (routed.lane === 'synthesis' && queryResult.intent === 'plan' && !opts.forcedFilters) {
            setMood('synthesizing', 'Decision-1 ranking chapters across P / C / M…');
            const candidateChapters = collectPlanCandidateChapters(snapshot);
            const chapterScoreResponse = await scorePlanChaptersWithApi(AppState.geminiApiKey, prompt, candidateChapters, {
                focusGoal: routed.focusGoal,
                vitals: snapshot.vitals,
                signal,
            });
            const prelimBlueprint = buildPlanBlueprint(prompt, snapshot, {
                focusGoal: routed.focusGoal,
                targetSubjects: routed.targetSubjects,
                sessionAction: routed.sessionAction,
                prevPlan: _activePlan,
                candidateChapters,
                chapterScoreResponse,
                explicitChapter: routed.filters.chapter,
                tierFilter: routed.filters.tierFilter,
                resultFilter: routed.filters.resultFilter,
            });
            const candidateQs = [];
            for (const blk of prelimBlueprint.blocks) {
                const sameChapQs = (snapshot.questions || []).filter(q =>
                    q && q.id != null && String(q.chapter || '').toLowerCase() === blk.chapter.toLowerCase()
                ).slice(0, 15);
                candidateQs.push(...sameChapQs);
            }
            const cappedPlanQs = candidateQs.slice(0, 45);
            let questionScoreResponse = null;
            if (cappedPlanQs.length > 0) {
                setMood('synthesizing', 'Decision-1 picking exact questions per subject…');
                questionScoreResponse = await scorePlanQuestionsWithApi(AppState.geminiApiKey, prompt, cappedPlanQs, {
                    focusGoal: routed.focusGoal,
                    signal,
                });
            }
            planBlueprint = buildPlanBlueprint(prompt, snapshot, {
                focusGoal: routed.focusGoal,
                targetSubjects: routed.targetSubjects,
                sessionAction: routed.sessionAction,
                prevPlan: _activePlan,
                candidateChapters,
                chapterScoreResponse,
                questionScoreResponse,
                scoredQuestionIds: cappedPlanQs.map(q => String(q.id)),
                explicitChapter: routed.filters.chapter,
                tierFilter: routed.filters.tierFilter,
                resultFilter: routed.filters.resultFilter,
            });
            _activePlan = planBlueprint;
            _planGridSubject = 'all';
            queryResult = { ...queryResult, planBlueprint };
            // Replace grid rows with ONLY the exact planned questions cleanly (never clipped by 60-row cap)
            const allPlanQs = planBlueprint.blocks.flatMap(b => b.questions);
            if (allPlanQs.length > 0) {
                const planSubjRows = executeQuery({
                    ...routed.filters,
                    range: 'all',
                    chapter: 'any',
                    subject: 'any',
                    resultFilter: 'any',
                    tierFilter: 'any',
                    mistakeTag: 'any',
                    studyTag: 'any',
                }, snapshot).rows || [];
                const byId = new Map(planSubjRows.map(r => [String(r.id), r]));
                const studyTagMap = buildQuestionTagMap(snapshot.studyTags || []);
                const chapIdxCounters = new Map();
                const chapIdxById = new Map();
                for (const sq of (snapshot.questions || [])) {
                    if (!sq || sq.id == null) continue;
                    const cKey = String(sq.chapter || 'General').toLowerCase();
                    const nextIdx = (chapIdxCounters.get(cKey) || 0) + 1;
                    chapIdxCounters.set(cKey, nextIdx);
                    chapIdxById.set(String(sq.id), nextIdx);
                }
                const fallbackRowFromQ = (q) => {
                    const qid = String(q.id);
                    const solved = isQuestionSolvedOrLogged(q);
                    return {
                        id: qid,
                        chapterIndex: chapIdxById.get(qid) || null,
                        subject: String(q.subject || 'physics').toLowerCase(),
                        chapter: q.chapter || 'General',
                        questionType: String(q.type || 'text').toLowerCase(),
                        hasImage: Boolean(q.imageDataUrl || q.driveImageId || q.diagramImageUrl),
                        status: q.status || 'unsolved',
                        firstResult: firstAttemptResult(q),
                        timeTaken: Math.max(0, Math.round(Number(q.timeTaken) || 0)),
                        qElo: Number.isFinite(Number(q.qElo)) ? Math.round(Number(q.qElo)) : null,
                        tier: getTierCode(q),
                        errorReason: q.errorReason || null,
                        isSolved: solved,
                        snippet: solved ? truncateMathSafe(q.extractedText || q.mistakeNote || '', 180, { inlineOnly: true }) : '',
                        studyTags: (studyTagMap.get(qid) || []).map(t => ({ id: t.id, name: t.name, dueDate: t.dueDate || null })),
                    };
                };
                const rawById = new Map(allPlanQs.map(q => [String(q.id), q]));
                const orderedPlanRows = planBlueprint.allQuestionIds
                    .map(id => byId.get(String(id)) || (rawById.has(String(id)) ? fallbackRowFromQ(rawById.get(String(id))) : null))
                    .filter(Boolean);
                if (orderedPlanRows.length > 0) queryResult.rows = orderedPlanRows;
            }
        } else if (routed.lane !== 'synthesis' || (queryResult.intent !== 'plan' && routed.sessionAction !== 'ask_followup')) {
            _activePlan = null;
            _planGridSubject = 'all';
        }

        if (planBlueprint && Array.isArray(planBlueprint.allQuestionIds) && planBlueprint.allQuestionIds.length > 0) {
            _workingSet = {
                prompt,
                filters: queryResult.filters,
                resolvedChapter: null,
                questionIds: [...planBlueprint.allQuestionIds],
            };
        } else if (queryResult.intent !== 'unsupported' && Array.isArray(queryResult.rawCandidateQuestions)) {
            _workingSet = {
                prompt,
                filters: queryResult.filters,
                resolvedChapter: queryResult.resolvedChapter,
                questionIds: queryResult.rawCandidateQuestions.map(x => String(x.id)),
            };
        }
        const entryId = `chub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

        if (routed.lane !== 'synthesis' || queryResult.intent === 'unsupported') {
            _activeResult = {
                id: entryId,
                prompt,
                lane: 'exact',
                routerEngine: routed.routerEngine,
                fallbackNotice: routed.fallbackNotice,
                latencyMs: routed.latencyMs,
                disambiguationChips: routed.disambiguationChips,
                queryResult,
            };
            renderActiveResult();
            setMood(isOfflineNow() ? 'offline' : 'exact', '');

            await appendHistoryEntry({
                id: entryId,
                ts: Date.now(),
                prompt,
                lane: 'exact',
                headline: queryResult.headline,
                router: {
                    engine: routed.routerEngine,
                    filters: queryResult.filters,
                    confidences: routed.confidences,
                },
                aggregates: queryResult.aggregates,
                resultSnapshot: queryResult.resultSnapshot,
                answer: null,
                evidenceQids: [],
                model: routed.routerEngine,
                latencyMs: routed.latencyMs,
                pinned: false,
                feedback: null,
            });
            return;
        }

        const candidates = queryResult.rawCandidateQuestions || [];
        if (!planBlueprint) {
            setMood('synthesizing', 'Decision-1 selecting top evidence…');
            scoreResponse = await scoreEvidenceWithApi(AppState.geminiApiKey, prompt, candidates, { signal });
        }
        const evidencePack = buildEvidencePack(prompt, queryResult.filters, queryResult, candidates, scoreResponse, snapshot, { planBlueprint });
        const evLookup = buildEvidenceLookup(evidencePack, queryResult.rows);

        _activeResult = {
            id: entryId,
            prompt,
            lane: 'synthesis',
            routerEngine: routed.routerEngine,
            modelBadge: 'Hydrogen',
            latencyMs: routed.latencyMs,
            disambiguationChips: routed.disambiguationChips,
            queryResult,
            planBlueprint,
            evidencePack,
            answerText: '',
            verifiedCitations: evidencePack.evidenceQids,
            isStreaming: true,
            showEvidence: false,
        };
        renderActiveResult();

        setMood('synthesizing', `Hydrogen synthesizing from ${evidencePack.evidenceRows.length} items…`);
        const reqBody = buildHydrogenRequest(prompt, evidencePack, { thinkingLevel: 'LOW', conversationHistory: _sessionTurns });
        const synthRes = await streamHydrogenSynthesis(AppState.geminiApiKey, reqBody, {
            signal,
            onChunk: (_delta, fullSoFar) => {
                if (!_activeResult || _activeResult.id !== entryId) return;
                _activeResult.answerText = fullSoFar;
                const html = renderSafeSynthesisHtml(fullSoFar, evidencePack.evidenceQids, evLookup) + '<span class="chubby-stream-cursor" aria-hidden="true"></span>';
                const bodyEl = document.getElementById('chubby-synth-body');
                if (bodyEl) bodyEl.innerHTML = html;
                const miniBodyEl = document.getElementById('chubby-mini-synth-body');
                if (miniBodyEl) miniBodyEl.innerHTML = html;
            },
        });

        const validated = validateSynthesis(synthRes.text, evidencePack);
        _activeResult.isStreaming = false;
        _activeResult.answerText = validated.cleanText;
        _activeResult.verifiedCitations = validated.verifiedCitations;
        _activeResult.modelBadge = synthRes.modelBadge;
        _activeResult.latencyMs = (routed.latencyMs || 0) + (synthRes.latencyMs || 0);
        _sessionTurns.push({ role: 'user', parts: [{ text: prompt }] });
        _sessionTurns.push({ role: 'model', parts: [{ text: validated.cleanText }] });
        if (_sessionTurns.length > 12) _sessionTurns = _sessionTurns.slice(-12);

        renderActiveResult();
        setMood('synthesized', '');

        await appendHistoryEntry({
            id: entryId,
            ts: Date.now(),
            prompt,
            lane: 'synthesis',
            headline: queryResult.headline,
            router: {
                engine: routed.routerEngine,
                filters: queryResult.filters,
                confidences: routed.confidences,
            },
            aggregates: queryResult.aggregates,
            resultSnapshot: queryResult.resultSnapshot,
            answer: validated.cleanText,
            evidenceQids: evidencePack.evidenceQids,
            verifiedCitations: validated.verifiedCitations,
            model: synthRes.model,
            modelBadge: synthRes.modelBadge,
            latencyMs: _activeResult.latencyMs,
            tokensIn: evidencePack.estimatedTokens,
            pinned: false,
            feedback: null,
        });
    } catch (err) {
        if (err && err.name === 'AbortError') return;
        const msg = (err && err.message) ? err.message : 'Something went wrong.';
        if (_activeResult && _activeResult.lane === 'synthesis') {
            _activeResult.isStreaming = false;
            _activeResult.synthError = msg;
            renderActiveResult();
        } else {
            _activeResult = {
                id: `err_${Date.now()}`,
                prompt,
                lane: 'action',
                action: { title: 'CHUBBY' },
                state: 'refused',
                summary: msg,
            };
            renderActiveResult();
        }
        setMood(err && err.code === 'OFFLINE' ? 'offline' : 'error', msg.slice(0, 72));
    } finally {
        if (askBtn) askBtn.disabled = false;
        if (miniAskBtn) miniAskBtn.disabled = false;
    }
}

async function applyLocalFilterUpdate(patch) {
    if (!_activeResult || !_activeResult.queryResult) return;
    const nextFilters = { ..._activeResult.queryResult.filters, ...patch };
    const snapshot = await buildDataSnapshot(_activeResult.prompt);
    const fresh = executeQuery(nextFilters, snapshot);
    _prevFilters = nextFilters;
    _workingSet = {
        prompt: _activeResult.prompt,
        filters: fresh.filters,
        resolvedChapter: fresh.resolvedChapter,
        questionIds: (fresh.rawCandidateQuestions || []).map(x => String(x.id)),
    };
    _activeResult = {
        ..._activeResult,
        queryResult: fresh,
        routerEngine: 'LOCAL-TOGGLE',
    };
    renderActiveResult();
}

// ── Tab Switching & Event Binding ────────────────────────────────────────────

function switchChubbyTab(tab) {
    if (tab === 'practice') {
        _activeTab = 'logbook';
        _historySubMode = 'blitzes';
    } else if (tab === 'tags') {
        _activeTab = 'tags';
    } else if (tab === 'logbook') {
        _activeTab = 'logbook';
    } else if (tab === 'mods') {
        _activeTab = 'mods';
    } else {
        _activeTab = 'ask';
    }

    const askPane = document.getElementById('chubby-ask-pane');
    const tagsPane = document.getElementById('chubby-tags-pane');
    const logPane = document.getElementById('chubby-logbook-pane');
    const modsPane = document.getElementById('chubby-mods-pane');
    const askBtn = document.getElementById('chubby-tab-ask');
    const tagsBtn = document.getElementById('chubby-tab-tags');
    const logBtn = document.getElementById('chubby-tab-logbook');
    const modsBtn = document.getElementById('chubby-tab-mods');

    if (askPane) askPane.hidden = (_activeTab !== 'ask');
    if (tagsPane) tagsPane.hidden = (_activeTab !== 'tags');
    if (logPane) logPane.hidden = (_activeTab !== 'logbook');
    if (modsPane) modsPane.hidden = (_activeTab !== 'mods');

    if (askBtn) askBtn.classList.toggle('is-active', _activeTab === 'ask');
    if (tagsBtn) tagsBtn.classList.toggle('is-active', _activeTab === 'tags');
    if (logBtn) logBtn.classList.toggle('is-active', _activeTab === 'logbook');
    if (modsBtn) modsBtn.classList.toggle('is-active', _activeTab === 'mods');

    if (_activeTab === 'tags') renderTagsPane();
    else if (_activeTab === 'logbook') {
        _reconcileStalePracticesInState();
        void renderLogbook();
    } else if (_activeTab === 'mods') {
        renderModsPane();
    }
}

function bindOverlayEvents(ov) {
    document.getElementById('chubby-close-btn')?.addEventListener('click', () => closeChubby());
    document.getElementById('chubby-wake-toggle')?.addEventListener('click', () => toggleWakeWord());
    document.getElementById('chubby-mode-toggle')?.addEventListener('click', () => {
        _agentMode = _agentMode === 'agent' ? 'classic' : 'agent';
        try { localStorage.setItem(AGENT_MODE_PREF_KEY, _agentMode); } catch (_) {}
        syncAgentModeUi();
    });
    document.getElementById('chubby-mods-pill')?.addEventListener('click', () => {
        switchChubbyTab('mods');
    });
    document.getElementById('chubby-new-btn')?.addEventListener('click', () => {
        if (_pendingApproval) resolvePendingApproval(false, { aborted: true });
        _activeResult = null;
        _prevFilters = null;
        _workingSet = null;
        _sessionTurns = [];
        _activePlan = null;
        _planGridSubject = 'all';
        _attachedImages = [];
        renderAttachmentsBar();
        const inp = document.getElementById('chubby-input');
        if (inp) inp.value = '';
        syncPromptHasText();
        switchChubbyTab('ask');
        renderActiveResult();
        setMood('idle', '');
    });
    document.getElementById('chubby-open-schedule-btn')?.addEventListener('click', () => {
        closeChubby();
        if (window.VoidSchedule && typeof window.VoidSchedule.open === 'function') {
            window.VoidSchedule.open();
        }
    });

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeChubby();
    });

    document.getElementById('chubby-bot-canvas')?.addEventListener('click', (e) => {
        e.stopPropagation();
        _ferro.pokeAt = performance.now() / 1000;
        if (isReducedMotion()) renderFerroFrame(performance.now());
    });

    ov.addEventListener('pointermove', (e) => {
        _ferroPtr = { x: e.clientX, y: e.clientY };
    }, { passive: true });
    ov.addEventListener('pointerleave', () => {
        _ferroPtr = null;
    }, { passive: true });

    document.getElementById('chubby-tab-ask')?.addEventListener('click', () => switchChubbyTab('ask'));
    document.getElementById('chubby-tab-tags')?.addEventListener('click', () => {
        _selectedTagId = null;
        switchChubbyTab('tags');
    });
    document.getElementById('chubby-tab-logbook')?.addEventListener('click', () => switchChubbyTab('logbook'));
    document.getElementById('chubby-tab-mods')?.addEventListener('click', () => switchChubbyTab('mods'));

    const form = document.getElementById('chubby-prompt-form');
    const input = document.getElementById('chubby-input');
    const photoBtn = document.getElementById('chubby-photo-btn');
    const photoInput = document.getElementById('chubby-photo-input');
    const attachBar = document.getElementById('chubby-attachments-bar');
    if (photoBtn && photoInput) {
        photoBtn.addEventListener('click', () => {
            try { photoInput.click(); } catch (_) {}
        });
        photoInput.addEventListener('change', async () => {
            if (photoInput.files && photoInput.files.length > 0) {
                await addAttachedImageFiles(photoInput.files);
                photoInput.value = '';
            }
        });
    }
    if (attachBar) {
        attachBar.addEventListener('click', (e) => {
            const rm = e.target.closest('[data-remove-attach]');
            if (!rm) return;
            const idx = Number(rm.getAttribute('data-remove-attach'));
            if (Number.isInteger(idx) && idx >= 0 && idx < _attachedImages.length) {
                _attachedImages.splice(idx, 1);
                renderAttachmentsBar();
                syncPromptHasText();
            }
        });
    }
    if (input) {
        input.addEventListener('focus', () => {
            if (_mood === 'idle') setMood('listening');
        });
        input.addEventListener('blur', () => {
            if (_mood === 'listening') setMood('idle');
        });
        input.addEventListener('input', syncPromptHasText);
        input.addEventListener('paste', async (e) => {
            const items = Array.from(e.clipboardData?.items || []);
            const imgFiles = items.filter(it => it.kind === 'file' && String(it.type || '').startsWith('image/')).map(it => it.getAsFile()).filter(Boolean);
            if (imgFiles.length > 0) {
                e.preventDefault();
                await addAttachedImageFiles(imgFiles);
            }
        });
    }
    if (form && input) {
        form.addEventListener('dragover', (e) => {
            if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
                e.preventDefault();
                form.classList.add('is-dragover');
            }
        });
        form.addEventListener('dragleave', () => form.classList.remove('is-dragover'));
        form.addEventListener('drop', async (e) => {
            form.classList.remove('is-dragover');
            if (e.dataTransfer?.files?.length) {
                e.preventDefault();
                await addAttachedImageFiles(e.dataTransfer.files);
            }
        });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            syncPromptHasText();
            void runAskPrompt(input.value);
        });
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR && form && input && !document.getElementById('chubby-mic-btn')) {
        const mic = document.createElement('button');
        mic.type = 'button';
        mic.id = 'chubby-mic-btn';
        mic.className = 'chubby-mic-btn';
        mic.setAttribute('aria-label', 'Speak to Chubby');
        mic.textContent = '\u25CF';
        form.insertBefore(mic, document.getElementById('chubby-ask-btn'));
        mic.addEventListener('click', () => {
            try {
                stopWakeListener({ keepEnabled: true });
                const rec = new SR();
                rec.lang = 'en-IN';
                rec.interimResults = false;
                _fullDictating = true;
                mic.classList.add('is-live');
                setMood('listening', 'Listening…');
                rec.onresult = (ev) => {
                    const t = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
                    if (t) { input.value = t; syncPromptHasText(); void runAskPrompt(t); }
                };
                const done = () => {
                    _fullDictating = false;
                    mic.classList.remove('is-live');
                    if (_mood === 'listening') setMood('idle', '');
                    if (_wakeEnabled && !_isOpen && !_isMiniOpen) scheduleWakeRestart();
                };
                rec.onend = done;
                rec.onerror = done;
                rec.start();
            } catch (_) {
                _fullDictating = false;
                mic.classList.remove('is-live');
            }
        });
    }

    ov.addEventListener('submit', async (e) => {
        if (e.target && e.target.id === 'chubby-tag-create-form') {
            e.preventDefault();
            const inp = document.getElementById('chubby-tag-new-input');
            const val = inp ? inp.value.trim() : '';
            if (!val) return;
            const { tags: nextTags } = upsertStudyTag(AppState.studyTags || [], {
                name: val,
                questionIds: [],
                nowMs: Date.now(),
                todayKey: todayLocalKey(),
                examDate: AppState.examDate || null,
            });
            AppState.studyTags = nextTags;
            document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
            renderTagsPane();
        }
    });

    ov.addEventListener('click', async (e) => {
        if (e.target.closest('[data-perm-approve-pin]')) { resolvePendingApproval(true, { pin: true }); return; }
        if (e.target.closest('[data-perm-approve]')) { resolvePendingApproval(true); return; }
        if (e.target.closest('[data-perm-deny]')) { resolvePendingApproval(false); return; }
        if (e.target.closest('#chubby-safemode-toggle')) {
            await setModSafeMode(!isModSafeMode());
            syncModsPill();
            renderModsPane();
            return;
        }
        if (e.target.closest('#chubby-mods-disable-all')) {
            await disableAllMods();
            syncModsPill();
            renderModsPane();
            return;
        }
        if (e.target.closest('#chubby-mods-clear-session')) {
            await clearAllTempMods({ includePinned: false });
            syncModsPill();
            renderModsPane();
            return;
        }
        if (e.target.closest('[data-open-mods-tab]')) {
            switchChubbyTab('mods');
            return;
        }
        const modToggleBtn = e.target.closest('[data-mod-toggle]');
        if (modToggleBtn) {
            const mid = modToggleBtn.getAttribute('data-mod-toggle');
            const res = await toggleModEnabled(mid);
            syncModsPill();
            if (_activeTab === 'mods') renderModsPane();
            else if (_activeResult && _activeResult.modId === mid) renderActiveResult();
            if (!res.ok && res.error) setMood('error', res.error.slice(0, 72));
            return;
        }
        const modPinBtn = e.target.closest('[data-mod-pin]');
        if (modPinBtn) {
            const mid = modPinBtn.getAttribute('data-mod-pin');
            const existing = listTempMods().find(m => m.id === mid);
            if (existing) {
                if (existing.pinned) await unpinMod(mid);
                else await pinMod(mid);
                syncModsPill();
                if (_activeTab === 'mods') renderModsPane();
                else if (_activeResult && _activeResult.modId === mid) renderActiveResult();
            }
            return;
        }
        const modDelBtn = e.target.closest('[data-mod-del]');
        if (modDelBtn) {
            const mid = modDelBtn.getAttribute('data-mod-del');
            await removeTempMod(mid);
            syncModsPill();
            if (_activeTab === 'mods') renderModsPane();
            else if (_activeResult && _activeResult.modId === mid) {
                _activeResult.summary = 'Mod deleted.';
                renderActiveResult();
            }
            return;
        }
        if (e.target.closest('[data-action-apply]')) { await applyPendingAction(); return; }
        if (e.target.closest('[data-action-dismiss]')) { _activeResult = null; renderActiveResult(); return; }
        const undoBtn = e.target.closest('[data-action-undo]');
        if (undoBtn) {
            const res = await undoChubbyAction(undoBtn.getAttribute('data-action-undo'));
            if (_activeResult && _activeResult.lane === 'action') {
                _activeResult.undoId = null;
                _activeResult.summary = res.summary || 'Undone.';
                renderActiveResult();
            }
            return;
        }

        // TAGS Pane interactions
        const histModeBtn = e.target.closest('[data-hist-mode]');
        if (histModeBtn) {
            _historySubMode = histModeBtn.getAttribute('data-hist-mode') === 'blitzes' ? 'blitzes' : 'queries';
            void renderLogbook();
            return;
        }
        if (e.target.closest('#chubby-tag-back')) {
            _selectedTagId = null;
            renderTagsPane();
            return;
        }
        const schedLink = e.target.closest('[data-open-sched-date]');
        if (schedLink) {
            const d = schedLink.getAttribute('data-open-sched-date');
            closeChubby();
            if (window.VoidSchedule && typeof window.VoidSchedule.open === 'function') {
                window.VoidSchedule.open({ date: d });
            }
            return;
        }
        const blitzTagBtn = e.target.closest('[data-blitz-tag-id], #chubby-tag-blitz-btn');
        if (blitzTagBtn) {
            e.stopPropagation();
            try { if (window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
            const tid = blitzTagBtn.getAttribute('data-blitz-tag-id') || _selectedTagId;
            const tag = (AppState.studyTags || []).find(t => t && t.id === tid);
            if (tag && tag.questionIds.length) {
                void openBlitzPreviewFromIds(tag.questionIds, { title: `${tag.name} (${tag.questionIds.length})` });
            }
            return;
        }
        const delTagBtn = e.target.closest('[data-del-tag-id]');
        if (delTagBtn) {
            e.stopPropagation();
            const tid = delTagBtn.getAttribute('data-del-tag-id');
            AppState.studyTags = deleteStudyTag(AppState.studyTags || [], tid);
            if (_selectedTagId === tid) _selectedTagId = null;
            document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
            renderTagsPane();
            return;
        }
        const openTagBar = e.target.closest('[data-open-tag-id]');
        if (openTagBar) {
            _selectedTagId = openTagBar.getAttribute('data-open-tag-id');
            renderTagsPane();
            return;
        }

        const planLaunchBtn = e.target.closest('[data-plan-launch-subject]');
        if (planLaunchBtn) {
            const target = planLaunchBtn.getAttribute('data-plan-launch-subject') || 'all';
            try { if (window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
            void openSessionFromPlanBlock(target);
            return;
        }

        const planGridSubjBtn = e.target.closest('[data-plan-grid-subj]');
        if (planGridSubjBtn) {
            _planGridSubject = planGridSubjBtn.getAttribute('data-plan-grid-subj') || 'all';
            renderActiveResult();
            return;
        }

        const suggestBtn = e.target.closest('[data-suggest-prompt]');
        if (suggestBtn) {
            const p = suggestBtn.getAttribute('data-suggest-prompt');
            if (input) input.value = p;
            syncPromptHasText();
            void runAskPrompt(p);
            return;
        }

        const lensBtn = e.target.closest('[data-lens-id]');
        if (lensBtn) {
            const id = lensBtn.getAttribute('data-lens-id');
            const entry = _history.find(h => h.id === id);
            if (entry) {
                if (input) input.value = entry.prompt;
                syncPromptHasText();
                void runAskPrompt(entry.prompt, { forcedFilters: entry.router?.filters });
            }
            return;
        }

        const openQBtn = e.target.closest('[data-open-qid]');
        if (openQBtn) {
            if (window.SelectionBar && window.SelectionBar.isActive()) return;
            openQuestionInApp(openQBtn.getAttribute('data-open-qid'));
            return;
        }

        const disBtn = e.target.closest('[data-disambig-idx]');
        if (disBtn && _activeResult && Array.isArray(_activeResult.disambiguationChips)) {
            const idx = Number(disBtn.getAttribute('data-disambig-idx'));
            const chip = _activeResult.disambiguationChips[idx];
            if (chip && chip.patch) void applyLocalFilterUpdate(chip.patch);
            return;
        }

        const studyTagFilterBtn = e.target.closest('[data-study-tag-filter]');
        if (studyTagFilterBtn) {
            const name = studyTagFilterBtn.getAttribute('data-study-tag-filter');
            if (name) void applyLocalFilterUpdate({ intent: 'find_questions', studyTag: name });
            return;
        }

        const drillRow = e.target.closest('[data-drill-chapter]');
        if (drillRow) {
            const ch = drillRow.getAttribute('data-drill-chapter');
            const subj = drillRow.getAttribute('data-drill-subject') || 'any';
            void applyLocalFilterUpdate({ intent: 'find_questions', chapter: ch, subject: subj });
            return;
        }

        if (e.target.closest('#chubby-quick-blitz-btn') && _activeResult && _activeResult.queryResult) {
            try { if (window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
            const rows = Array.isArray(_activeResult.queryResult.rawCandidateQuestions) ? _activeResult.queryResult.rawCandidateQuestions : [];
            const picked = rows.slice(0, Math.min(5, rows.length));
            if (picked.length > 0) {
                const durSecs = Math.max(300, picked.length * 120);
                const prevTotalSecs = picked.reduce((s, item) => s + Math.max(0, Math.round(Number(item.timeTaken) || 0)), 0);
                const vaultCount = picked.filter(item => item && (item.errorReason || item.status === 'error' || item.status === 'wrong')).length;
                const ch = _activeResult.queryResult.resolvedChapter || 'Custom';
                _activeResult = {
                    id: `blitz_prev_${Date.now()}`,
                    prompt: `Session ${picked.length} from ${ch}`,
                    lane: 'blitz-preview',
                    blitzPlan: {
                        isBlitzCommand: true,
                        title: `${ch} Session (${picked.length})`,
                        sourcePrompt: _activeResult.prompt || '',
                        durationSecs: durSecs,
                        requestedCount: picked.length,
                        count: picked.length,
                        selectionMode: 'top',
                        useWorkingSet: true,
                        missingCount: 0,
                        poolQuestions: rows,
                        poolIds: rows.map(x => String(x.id)),
                        questions: picked,
                        questionIds: picked.map(x => String(x.id)),
                        prevTotalSecs,
                        vaultCount,
                        normalCount: picked.length - vaultCount,
                    },
                };
                renderActiveResult();
            }
            return;
        }

        const countStepBtn = e.target.closest('[data-blitz-count-step]');
        if (countStepBtn && _activeResult && _activeResult.blitzPlan) {
            const step = parseInt(countStepBtn.getAttribute('data-blitz-count-step'), 10);
            const bp = _activeResult.blitzPlan;
            const poolLen = Array.isArray(bp.poolQuestions) ? bp.poolQuestions.length : bp.questions.length;
            const nextN = Math.max(1, Math.min(poolLen, bp.questions.length + (Number.isFinite(step) ? step : 0)));
            if (nextN !== bp.questions.length && Array.isArray(bp.poolQuestions)) {
                bp.questions = bp.poolQuestions.slice(0, nextN);
                bp.questionIds = bp.questions.map(x => String(x.id));
                bp.count = bp.questions.length;
                bp.prevTotalSecs = bp.questions.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
                bp.vaultCount = bp.questions.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
                bp.normalCount = bp.questions.length - bp.vaultCount;
                bp.title = bp.title.replace(/\(\d+\)$/, `(${bp.questions.length})`);
                renderActiveResult();
            }
            return;
        }

        if (e.target.closest('#chubby-blitz-shuffle-btn') && _activeResult && _activeResult.blitzPlan) {
            const bp = _activeResult.blitzPlan;
            if (Array.isArray(bp.poolQuestions) && bp.poolQuestions.length > 1) {
                for (let i = bp.poolQuestions.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [bp.poolQuestions[i], bp.poolQuestions[j]] = [bp.poolQuestions[j], bp.poolQuestions[i]];
                }
                bp.poolIds = bp.poolQuestions.map(x => String(x.id));
                const keepN = Math.max(1, Math.min(bp.poolQuestions.length, bp.questions.length || 5));
                bp.questions = bp.poolQuestions.slice(0, keepN);
                bp.questionIds = bp.questions.map(x => String(x.id));
                bp.count = bp.questions.length;
                bp.prevTotalSecs = bp.questions.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
                bp.vaultCount = bp.questions.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
                bp.normalCount = bp.questions.length - bp.vaultCount;
                bp.title = bp.title.replace(/\(\d+\)$/, `(${bp.questions.length})`);
                renderActiveResult();
            }
            return;
        }

        const countBtn = e.target.closest('[data-blitz-count]');
        if (countBtn && _activeResult && _activeResult.blitzPlan) {
            const n = parseInt(countBtn.getAttribute('data-blitz-count'), 10);
            const bp = _activeResult.blitzPlan;
            if (Number.isFinite(n) && n > 0 && Array.isArray(bp.poolQuestions)) {
                bp.questions = bp.poolQuestions.slice(0, n);
                bp.questionIds = bp.questions.map(x => String(x.id));
                bp.count = bp.questions.length;
                bp.prevTotalSecs = bp.questions.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
                bp.vaultCount = bp.questions.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
                bp.normalCount = bp.questions.length - bp.vaultCount;
                bp.title = bp.title.replace(/\(\d+\)$/, `(${bp.questions.length})`);
                renderActiveResult();
            }
            return;
        }

        const durBtn = e.target.closest('[data-blitz-dur]');
        if (durBtn && _activeResult && _activeResult.blitzPlan) {
            const s = parseInt(durBtn.getAttribute('data-blitz-dur'), 10);
            if (Number.isFinite(s) && s >= 0) {
                _activeResult.blitzPlan.durationSecs = s;
                renderActiveResult();
            }
            return;
        }

        const dropBtn = e.target.closest('[data-blitz-drop]');
        if (dropBtn && _activeResult && _activeResult.blitzPlan) {
            const dropId = dropBtn.getAttribute('data-blitz-drop');
            const bp = _activeResult.blitzPlan;
            bp.questions = bp.questions.filter(x => String(x.id) !== String(dropId));
            bp.questionIds = bp.questions.map(x => String(x.id));
            bp.count = bp.questions.length;
            bp.prevTotalSecs = bp.questions.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
            bp.vaultCount = bp.questions.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
            bp.normalCount = bp.questions.length - bp.vaultCount;
            bp.title = bp.title.replace(/\(\d+\)$/, `(${bp.questions.length})`);
            renderActiveResult();
            return;
        }

        if (e.target.closest('#chubby-start-blitz-btn') && _activeResult && _activeResult.blitzPlan) {
            try { if (window.SelectionBar) window.SelectionBar.clearSelection(); } catch (_) {}
            const bp = _activeResult.blitzPlan;
            if (bp.questionIds.length > 0 && typeof window.startChubbyBlitzSession === 'function') {
                const payload = {
                    title: bp.title,
                    sourcePrompt: bp.sourcePrompt,
                    durationSecs: bp.durationSecs,
                    questionIds: [...bp.questionIds],
                };
                closeChubby();
                window.startChubbyBlitzSession(payload);
            }
            return;
        }

        if (e.target.closest('#chubby-cancel-blitz-btn')) {
            _activeResult = null;
            renderActiveResult();
            setMood('idle', '');
            return;
        }

        const pracFilterBtn = e.target.closest('[data-practice-filter]');
        if (pracFilterBtn) {
            _practiceFilter = pracFilterBtn.getAttribute('data-practice-filter') || 'all';
            void renderLogbook();
            return;
        }

        if (e.target.closest('#chubby-clear-practices')) {
            AppState.chubbyPractices = [];
            _expandedPracticeId = null;
            updatePracticeCountBadge();
            saveAllAsync().catch(console.error);
            void renderLogbook();
            return;
        }

        const pracToggleBtn = e.target.closest('[data-practice-toggle]');
        if (pracToggleBtn) {
            const sid = pracToggleBtn.getAttribute('data-practice-toggle');
            _expandedPracticeId = (_expandedPracticeId === sid) ? null : sid;
            void renderLogbook();
            return;
        }

        const pracDelBtn = e.target.closest('[data-practice-del]');
        if (pracDelBtn) {
            const sid = pracDelBtn.getAttribute('data-practice-del');
            AppState.chubbyPractices = (AppState.chubbyPractices || []).filter(s => s && s.sessionId !== sid);
            if (_expandedPracticeId === sid) _expandedPracticeId = null;
            updatePracticeCountBadge();
            saveAllAsync().catch(console.error);
            void renderLogbook();
            return;
        }

        const pracRerunBtn = e.target.closest('[data-practice-rerun],[data-practice-rematch]');
        if (pracRerunBtn) {
            const isRematch = pracRerunBtn.hasAttribute('data-practice-rematch');
            const sid = pracRerunBtn.getAttribute(isRematch ? 'data-practice-rematch' : 'data-practice-rerun');
            const sess = (AppState.chubbyPractices || []).find(s => s && s.sessionId === sid);
            if (sess) {
                const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
                const byId = new Map(bank.filter(x => x && x.id != null).map(x => [String(x.id), x]));
                const items = Array.isArray(sess.items) ? sess.items : [];
                const wrongSet = new Set(items.filter(it => it.result !== 'correct').map(it => String(it.qid)));
                const subSet = new Set(items.map(it => String(it.qid)));
                const targetIds = (Array.isArray(sess.plannedQids) ? sess.plannedQids : [])
                    .filter(id => !isRematch || wrongSet.has(String(id)) || !subSet.has(String(id)));
                const live = [];
                let missing = 0;
                for (const id of targetIds) {
                    const found = byId.get(String(id));
                    if (found) live.push(found);
                    else missing++;
                }
                const prevTotalSecs = live.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
                const vaultCount = live.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
                _activeResult = {
                    id: `blitz_prev_${Date.now()}`,
                    prompt: sess.sourcePrompt || sess.title,
                    lane: 'blitz-preview',
                    blitzPlan: {
                        isBlitzCommand: true,
                        title: isRematch ? `Rematch (${live.length})` : `${sess.title.replace(/\s*\(\d+\)$/, '')} (${live.length})`,
                        sourcePrompt: sess.sourcePrompt || '',
                        durationSecs: Number(sess.durationSecs) || 0,
                        requestedCount: live.length,
                        count: live.length,
                        selectionMode: 'top',
                        useWorkingSet: true,
                        missingCount: missing,
                        poolQuestions: live,
                        poolIds: live.map(x => String(x.id)),
                        questions: live,
                        questionIds: live.map(x => String(x.id)),
                        prevTotalSecs,
                        vaultCount,
                        normalCount: live.length - vaultCount,
                    },
                };
                switchChubbyTab('ask');
                renderActiveResult();
            }
            return;
        }

        const fricBtn = e.target.closest('[data-autopsy-tag]');
        if (fricBtn) {
            const sid = fricBtn.getAttribute('data-autopsy-sid');
            const qid = fricBtn.getAttribute('data-autopsy-qid');
            const logId = fricBtn.getAttribute('data-autopsy-log');
            const tag = fricBtn.getAttribute('data-autopsy-tag');
            const sess = (AppState.chubbyPractices || []).find(s => s && s.sessionId === sid);
            const item = sess && Array.isArray(sess.items) ? sess.items.find(it => String(it.qid) === String(qid)) : null;
            if (item && tag) {
                item.friction = [tag];
                sess.updatedAt = Date.now();
                if (typeof window.patchVaultLogFriction === 'function') {
                    window.patchVaultLogFriction(qid, logId || item.logId, { frictionTypes: [tag] });
                } else {
                    saveAllAsync().catch(console.error);
                }
                void renderLogbook();
            }
            return;
        }

        if (e.target.closest('#chubby-escalate-btn') && _activeResult && _activeResult.queryResult) {
            const qr = _activeResult.queryResult;
            const whyPrompt = qr.resolvedChapter
                ? `Why am I performing like this in ${qr.resolvedChapter}? Analyze my time, accuracy, and mistakes.`
                : `Analyze these matching questions and explain what pattern stands out.`;
            if (input) input.value = whyPrompt;
            syncPromptHasText();
            void runAskPrompt(whyPrompt, { forcedFilters: qr.filters, forceSynthesis: true });
            return;
        }

        if (e.target.closest('#chubby-toggle-evidence') && _activeResult) {
            _activeResult.showEvidence = !_activeResult.showEvidence;
            const dr = document.getElementById('chubby-evidence-drawer');
            if (dr) dr.hidden = !_activeResult.showEvidence;
            return;
        }

        const pinBtn = e.target.closest('[data-pin-id]');
        if (pinBtn) {
            const id = pinBtn.getAttribute('data-pin-id');
            const item = _history.find(h => h.id === id);
            if (item) {
                item.pinned = !item.pinned;
                await saveHistory();
                renderLenses();
                if (_activeTab === 'ask') renderActiveResult();
                else await renderLogbook();
            }
            return;
        }

        const logFilterBtn = e.target.closest('[data-log-filter]');
        if (logFilterBtn) {
            _logFilter = logFilterBtn.getAttribute('data-log-filter') || 'all';
            await renderLogbook();
            return;
        }

        if (e.target.closest('#chubby-clear-history')) {
            _history = [];
            await saveHistory();
            renderLenses();
            await renderLogbook();
            return;
        }

        const delBtn = e.target.closest('[data-log-del]');
        if (delBtn) {
            const id = delBtn.getAttribute('data-log-del');
            _history = _history.filter(h => h.id !== id);
            await saveHistory();
            renderLenses();
            await renderLogbook();
            return;
        }

        const openLogBtn = e.target.closest('[data-log-open]');
        if (openLogBtn) {
            const id = openLogBtn.getAttribute('data-log-open');
            const entry = _history.find(h => h.id === id);
            if (entry) {
                const snapshot = await buildDataSnapshot(entry.prompt);
                const filters = (entry.router && entry.router.filters) || DEFAULT_FILTERS;
                const qr = executeQuery(filters, snapshot);
                _activeResult = {
                    id: entry.id,
                    prompt: entry.prompt,
                    lane: entry.lane,
                    routerEngine: (entry.router && entry.router.engine) || 'HISTORY',
                    modelBadge: entry.modelBadge || (entry.lane === 'synthesis' ? 'Hydrogen' : null),
                    latencyMs: entry.latencyMs || 0,
                    queryResult: qr,
                    answerText: entry.answer,
                    verifiedCitations: entry.verifiedCitations || entry.evidenceQids || [],
                };
                if (input) input.value = entry.prompt;
                syncPromptHasText();
                switchChubbyTab('ask');
                renderActiveResult();
                setMood(entry.lane === 'synthesis' ? 'synthesized' : 'exact', '');
            }
            return;
        }

        const reaskBtn = e.target.closest('[data-log-reask]');
        if (reaskBtn) {
            const id = reaskBtn.getAttribute('data-log-reask');
            const entry = _history.find(h => h.id === id);
            if (entry) {
                const snapshot = await buildDataSnapshot(entry.prompt);
                const filters = (entry.router && entry.router.filters) || DEFAULT_FILTERS;
                const fresh = executeQuery(filters, snapshot);
                const diff = computeSnapshotDiff(entry, fresh);
                _activeResult = {
                    id: entry.id,
                    prompt: entry.prompt,
                    lane: 'exact',
                    routerEngine: 'RE-ASK TODAY',
                    latencyMs: 0,
                    queryResult: fresh,
                    diffBanner: diff,
                    diffFromTs: entry.ts,
                };
                if (input) input.value = entry.prompt;
                syncPromptHasText();
                switchChubbyTab('ask');
                renderActiveResult();
                setMood('exact', '');
            }
            return;
        }
    });

    ov.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'chubby-log-search') {
            _logSearch = e.target.value || '';
            void renderLogbook();
            return;
        }
        if (e.target && e.target.id === 'chubby-blitz-mins-input' && _activeResult && _activeResult.blitzPlan) {
            const mins = parseInt(e.target.value, 10);
            if (Number.isFinite(mins) && mins >= 1 && mins <= 180) {
                const bp = _activeResult.blitzPlan;
                bp.durationSecs = mins * 60;
                const poolLen = Array.isArray(bp.poolQuestions) ? bp.poolQuestions.length : bp.questions.length;
                const metaSpan = document.querySelector('.chubby-blitz-preview .chubby-head-meta span');
                if (metaSpan) {
                    const bits = [
                        `${bp.questions.length}${poolLen > bp.questions.length ? `/${poolLen}` : ''} ${bp.questions.length === 1 ? 'q' : 'qs'}`,
                        formatDurationCompact(bp.durationSecs),
                        bp.vaultCount ? `${bp.vaultCount} vault` : null,
                        bp.normalCount ? `${bp.normalCount} bank` : null,
                        bp.prevTotalSecs > 0 ? `prior ${formatDurationCompact(bp.prevTotalSecs)}` : null,
                    ].filter(Boolean);
                    metaSpan.textContent = bits.join(' · ');
                }
                document.querySelectorAll('.chubby-blitz-preview [data-blitz-dur]').forEach(btn => {
                    btn.classList.toggle('is-active', parseInt(btn.getAttribute('data-blitz-dur'), 10) === bp.durationSecs);
                });
            }
        }
    });

    ov.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'chubby-blitz-count-input' && _activeResult && _activeResult.blitzPlan) {
            const bp = _activeResult.blitzPlan;
            const poolLen = Array.isArray(bp.poolQuestions) ? bp.poolQuestions.length : bp.questions.length;
            const raw = parseInt(e.target.value, 10);
            const n = Number.isFinite(raw) ? Math.max(1, Math.min(poolLen, raw)) : bp.questions.length;
            if (Array.isArray(bp.poolQuestions)) {
                bp.questions = bp.poolQuestions.slice(0, n);
                bp.questionIds = bp.questions.map(x => String(x.id));
                bp.count = bp.questions.length;
                bp.prevTotalSecs = bp.questions.reduce((s, x) => s + Math.max(0, Math.round(Number(x.timeTaken) || 0)), 0);
                bp.vaultCount = bp.questions.filter(x => x && (x.errorReason || x.status === 'error' || x.status === 'wrong')).length;
                bp.normalCount = bp.questions.length - bp.vaultCount;
                bp.title = bp.title.replace(/\(\d+\)$/, `(${bp.questions.length})`);
                renderActiveResult();
            }
            return;
        }
        if (e.target && e.target.id === 'chubby-blitz-mins-input' && _activeResult && _activeResult.blitzPlan) {
            const raw = parseInt(e.target.value, 10);
            if (!e.target.value.trim()) {
                _activeResult.blitzPlan.durationSecs = 0;
            } else if (Number.isFinite(raw)) {
                _activeResult.blitzPlan.durationSecs = Math.max(1, Math.min(180, raw)) * 60;
            }
            renderActiveResult();
        }
    });

    ov.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target && (e.target.id === 'chubby-blitz-count-input' || e.target.id === 'chubby-blitz-mins-input')) {
            e.preventDefault();
            e.target.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
}

// ── Mini Quick-Bar & Hands-Free Wake-Word Engine ─────────────────────────────

function syncWakeUi() {
    const srSupported = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const pill = document.getElementById('chubby-wake-pill');
    const toggleBtn = document.getElementById('chubby-wake-toggle');
    const effectiveState = !srSupported ? 'unsupported' : _wakeState;

    if (pill) {
        pill.hidden = !srSupported;
        pill.setAttribute('data-wake-state', effectiveState);
        pill.setAttribute('aria-pressed', _wakeEnabled ? 'true' : 'false');
        const lbl = pill.querySelector('.chubby-wake-lbl');
        if (lbl) {
            lbl.textContent = effectiveState === 'denied'
                ? 'MIC DENIED'
                : (effectiveState === 'listening' ? 'HEY CHUBBY · ON' : (_wakeEnabled ? 'HEY CHUBBY · PAUSED' : 'HEY CHUBBY'));
        }
    }
    if (toggleBtn) {
        toggleBtn.hidden = !srSupported;
        toggleBtn.classList.toggle('is-active', _wakeEnabled);
        toggleBtn.textContent = effectiveState === 'listening'
            ? 'WAKE ON'
            : (_wakeEnabled ? 'WAKE PAUSED' : 'WAKE OFF');
    }
}

function stopMiniDictation() {
    _miniDictating = false;
    const mic = document.getElementById('chubby-mini-mic');
    if (mic) mic.classList.remove('is-live');
    if (_miniRec) {
        try { _miniRec.onresult = null; _miniRec.onend = null; _miniRec.onerror = null; _miniRec.stop(); } catch (_) {}
        _miniRec = null;
    }
}

function startMiniDictation() {
    const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    const mic = document.getElementById('chubby-mini-mic');
    const miniInput = document.getElementById('chubby-mini-input');
    if (!SR || !miniInput) return false;
    if (_miniDictating) {
        stopMiniDictation();
        if (_mood === 'listening') setMood('idle', '');
        return false;
    }

    stopWakeListener({ keepEnabled: true });
    try {
        const rec = new SR();
        rec.lang = 'en-IN';
        rec.interimResults = true;
        _miniRec = rec;
        _miniDictating = true;
        if (mic) mic.classList.add('is-live');
        setMood('listening', 'Listening…');

        let submitted = false;
        rec.onresult = (ev) => {
            if (!_isMiniOpen || submitted) return;
            const res = ev.results && ev.results[ev.results.length - 1];
            const txt = res && res[0] ? String(res[0].transcript || '').trim() : '';
            if (!txt) return;
            miniInput.value = txt;
            if (res.isFinal) {
                submitted = true;
                stopMiniDictation();
                void runAskPrompt(txt);
            }
        };
        const finish = () => {
            const hadTxt = miniInput.value && miniInput.value.trim();
            stopMiniDictation();
            if (!submitted && _isMiniOpen && hadTxt && _mood === 'listening') {
                submitted = true;
                void runAskPrompt(hadTxt);
            } else if (_mood === 'listening') {
                setMood('idle', '');
            }
        };
        rec.onend = finish;
        rec.onerror = (ev) => {
            const err = ev && ev.error ? String(ev.error) : '';
            stopMiniDictation();
            if (err === 'not-allowed' || err === 'service-not-allowed') {
                setMood('error', 'Mic permission denied');
            } else if (_mood === 'listening') {
                setMood('idle', '');
            }
        };
        rec.start();
        return true;
    } catch (_) {
        stopMiniDictation();
        if (_mood === 'listening') setMood('idle', '');
        return false;
    }
}

function expandMiniToFull() {
    const miniInput = document.getElementById('chubby-mini-input');
    const val = miniInput ? miniInput.value : '';
    void openChubby({ origin: 'mini', preserveResult: true, initialInput: val });
}

function bindMiniEvents(mini) {
    mini.addEventListener('click', (e) => {
        if (e.target === mini) closeMiniChubby();
    });

    document.getElementById('chubby-mini-close')?.addEventListener('click', () => closeMiniChubby());
    document.getElementById('chubby-mini-expand')?.addEventListener('click', () => expandMiniToFull());

    document.getElementById('chubby-mini-canvas')?.addEventListener('click', (e) => {
        e.stopPropagation();
        _ferro.pokeAt = performance.now() / 1000;
        if (isReducedMotion()) renderFerroFrame(performance.now());
    });

    const card = document.getElementById('chubby-mini-card');
    if (card) {
        card.addEventListener('pointermove', (e) => {
            _ferroPtr = { x: e.clientX, y: e.clientY };
        }, { passive: true });
        card.addEventListener('pointerleave', () => {
            _ferroPtr = null;
        }, { passive: true });
    }

    const form = document.getElementById('chubby-mini-form');
    const miniInput = document.getElementById('chubby-mini-input');
    if (miniInput) {
        miniInput.addEventListener('focus', () => {
            if (_mood === 'idle') setMood('listening');
        });
        miniInput.addEventListener('blur', () => {
            if (_mood === 'listening' && !_miniDictating) setMood('idle');
        });
    }
    if (form && miniInput) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            stopMiniDictation();
            void runAskPrompt(miniInput.value);
        });
    }

    document.getElementById('chubby-mini-mic')?.addEventListener('click', () => {
        startMiniDictation();
    });

    const reply = document.getElementById('chubby-mini-reply');
    if (reply) {
        reply.addEventListener('click', async (e) => {
            if (e.target.closest('[data-perm-approve-pin]')) { resolvePendingApproval(true, { pin: true }); return; }
            if (e.target.closest('[data-perm-approve]')) { resolvePendingApproval(true); return; }
            if (e.target.closest('[data-perm-deny]')) { resolvePendingApproval(false); return; }
            if (e.target.closest('[data-open-mods-tab]')) {
                await openChubby({ origin: 'system', preserveResult: true, tab: 'mods' });
                return;
            }
            const miniModToggle = e.target.closest('[data-mod-toggle]');
            if (miniModToggle) {
                const mid = miniModToggle.getAttribute('data-mod-toggle');
                await toggleModEnabled(mid);
                syncModsPill();
                renderMiniReply();
                return;
            }
            const miniModPin = e.target.closest('[data-mod-pin]');
            if (miniModPin) {
                const mid = miniModPin.getAttribute('data-mod-pin');
                const existing = listTempMods().find(m => m.id === mid);
                if (existing) {
                    if (existing.pinned) await unpinMod(mid);
                    else await pinMod(mid);
                    syncModsPill();
                    renderMiniReply();
                }
                return;
            }
            const miniModDel = e.target.closest('[data-mod-del]');
            if (miniModDel) {
                await removeTempMod(miniModDel.getAttribute('data-mod-del'));
                syncModsPill();
                if (_activeResult) _activeResult.summary = 'Mod deleted.';
                renderMiniReply();
                return;
            }
            if (e.target.closest('[data-mini-expand]')) { expandMiniToFull(); return; }
            if (e.target.closest('[data-action-apply]')) { await applyPendingAction(); return; }
            if (e.target.closest('[data-action-dismiss]')) { _activeResult = null; renderActiveResult(); return; }
            const undoBtn = e.target.closest('[data-action-undo]');
            if (undoBtn) {
                const res = await undoChubbyAction(undoBtn.getAttribute('data-action-undo'));
                if (_activeResult && _activeResult.lane === 'action') {
                    _activeResult.undoId = null;
                    _activeResult.summary = res.summary || 'Undone.';
                    renderActiveResult();
                }
                return;
            }
            const openQBtn = e.target.closest('[data-open-qid]');
            if (openQBtn) {
                openQuestionInApp(openQBtn.getAttribute('data-open-qid'));
                return;
            }
            if (e.target.closest('#chubby-mini-launch-blitz') && _activeResult && _activeResult.blitzPlan) {
                const bp = _activeResult.blitzPlan;
                if (bp.questionIds.length > 0 && typeof window.startChubbyBlitzSession === 'function') {
                    const payload = {
                        title: bp.title,
                        sourcePrompt: bp.sourcePrompt,
                        durationSecs: bp.durationSecs,
                        questionIds: [...bp.questionIds],
                    };
                    closeMiniChubby();
                    window.startChubbyBlitzSession(payload);
                }
            }
        });
    }
}

function stopWakeListener({ keepEnabled = false } = {}) {
    if (_wakeRestartTimer) { clearTimeout(_wakeRestartTimer); _wakeRestartTimer = null; }
    if (_wakeInterimTimer) { clearTimeout(_wakeInterimTimer); _wakeInterimTimer = null; }
    if (_wakeRec) {
        try { _wakeRec.onresult = null; _wakeRec.onend = null; _wakeRec.onerror = null; _wakeRec.stop(); } catch (_) {}
        _wakeRec = null;
    }
    if (!keepEnabled) _wakeState = 'off';
    else if (_wakeEnabled && _wakeState !== 'denied') _wakeState = 'paused';
    syncWakeUi();
}

function scheduleWakeRestart() {
    if (_wakeRestartTimer) clearTimeout(_wakeRestartTimer);
    _wakeRestartTimer = setTimeout(() => {
        _wakeRestartTimer = null;
        if (_wakeEnabled && !document.hidden && !_isMiniOpen && !_isOpen && !_miniDictating && !_fullDictating && _wakeState !== 'denied') {
            startWakeListener();
        }
    }, 500);
}

function handleWakeTranscript(transcript, { isFinal = false } = {}) {
    const parsed = matchWakePhrase(transcript);
    if (!parsed.matched) return false;

    const now = performance.now();
    if (now < _wakeCooldownUntil) return false;

    const reason = getBlockReason();
    if (reason) {
        _wakeCooldownUntil = now + 1800;
        showBlockedWhisper(reason);
        return false;
    }

    if (_wakeInterimTimer) { clearTimeout(_wakeInterimTimer); _wakeInterimTimer = null; }

    const fire = (cmd) => {
        _wakeCooldownUntil = performance.now() + 1800;
        stopWakeListener({ keepEnabled: true });
        if (cmd) void openMiniChubby({ origin: 'voice', command: cmd });
        else void openMiniChubby({ origin: 'voice', autoListen: true });
    };

    if (isFinal) {
        fire(parsed.command);
        return true;
    }

    const delay = parsed.command ? 650 : 450;
    _wakeInterimTimer = setTimeout(() => {
        _wakeInterimTimer = null;
        if (performance.now() >= _wakeCooldownUntil) fire(parsed.command);
    }, delay);
    return true;
}

function startWakeListener() {
    const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) {
        _wakeEnabled = false;
        _wakeState = 'unsupported';
        syncWakeUi();
        return false;
    }
    if (!_wakeEnabled || _isMiniOpen || _isOpen || _miniDictating || _fullDictating || document.hidden) {
        if (_wakeEnabled && _wakeState !== 'denied') _wakeState = 'paused';
        syncWakeUi();
        return false;
    }
    if (_wakeRec) return true;

    try {
        const rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-IN';
        _wakeRec = rec;
        _wakeState = 'listening';
        syncWakeUi();

        rec.onresult = (ev) => {
            if (!_wakeEnabled || _isMiniOpen || _isOpen) return;
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
                const res = ev.results[i];
                const txt = res && res[0] ? res[0].transcript : '';
                if (txt && handleWakeTranscript(txt, { isFinal: Boolean(res.isFinal) })) break;
            }
        };
        rec.onerror = (ev) => {
            const err = ev && ev.error ? String(ev.error) : '';
            if (_wakeRec === rec) _wakeRec = null;
            if (err === 'not-allowed' || err === 'service-not-allowed') {
                _wakeEnabled = false;
                _wakeState = 'denied';
                try { localStorage.setItem(WAKE_PREF_KEY, '0'); } catch (_) {}
                showBlockedWhisper('MIC PERMISSION DENIED');
                syncWakeUi();
                return;
            }
            if (_wakeEnabled) {
                _wakeState = 'paused';
                syncWakeUi();
                scheduleWakeRestart();
            }
        };
        rec.onend = () => {
            if (_wakeRec === rec) _wakeRec = null;
            if (_wakeEnabled && !document.hidden && !_isMiniOpen && !_isOpen && !_miniDictating && !_fullDictating && _wakeState !== 'denied') {
                _wakeState = 'paused';
                syncWakeUi();
                scheduleWakeRestart();
            } else {
                syncWakeUi();
            }
        };
        rec.start();
        return true;
    } catch (_) {
        _wakeRec = null;
        if (_wakeEnabled) {
            _wakeState = 'standby';
            syncWakeUi();
        }
        return false;
    }
}

export function enableWakeWord() {
    ensureMounted();
    const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) {
        _wakeEnabled = false;
        _wakeState = 'unsupported';
        syncWakeUi();
        return false;
    }
    _wakeEnabled = true;
    _wakeState = 'standby';
    try { localStorage.setItem(WAKE_PREF_KEY, '1'); } catch (_) {}
    syncWakeUi();
    return startWakeListener();
}

export function disableWakeWord() {
    _wakeEnabled = false;
    try { localStorage.setItem(WAKE_PREF_KEY, '0'); } catch (_) {}
    stopWakeListener({ keepEnabled: false });
}

export function toggleWakeWord() {
    if (_wakeEnabled) {
        disableWakeWord();
        return false;
    }
    return enableWakeWord();
}

export async function openMiniChubby(opts = {}) {
    const reason = getBlockReason();
    if (reason) {
        showBlockedWhisper(reason);
        return false;
    }

    ensureMounted();
    const modal = document.getElementById('chubby-mini-modal');
    if (!modal) return false;

    if (_isOpen) closeChubby();
    if (_miniCloseTimer) { clearTimeout(_miniCloseTimer); _miniCloseTimer = null; }
    if (_miniFocusTimer) { clearTimeout(_miniFocusTimer); _miniFocusTimer = null; }
    stopWakeListener({ keepEnabled: true });

    modal.hidden = false;
    _isMiniOpen = true;
    document.body.classList.add('chubby-mini-open');

    void modal.offsetWidth;
    modal.classList.add('is-open');

    startFerroLoop();
    _ferro.pokeAt = performance.now() / 1000;
    if (opts.origin === 'voice') {
        try { if (window.HeartbeatAudio?.playDialTick) window.HeartbeatAudio.playDialTick(1); } catch (_) {}
    }

    const miniInput = document.getElementById('chubby-mini-input');
    if (opts.command) {
        _activeResult = null;
        renderMiniReply();
        if (miniInput) miniInput.value = opts.command;
        void runAskPrompt(opts.command);
        return true;
    }

    if (opts.autoListen) {
        _activeResult = null;
        renderMiniReply();
        if (miniInput) miniInput.value = '';
        setMood('listening', 'Listening…');
        startMiniDictation();
        return true;
    }

    if (!opts.preserveResult) {
        _activeResult = null;
        if (miniInput) miniInput.value = '';
    }
    renderMiniReply();

    if (isOfflineNow()) setMood('offline', 'offline · exact mode only');
    else if (!_activeResult) setMood('idle', '');

    _miniFocusTimer = setTimeout(() => {
        _miniFocusTimer = null;
        if (_isMiniOpen && miniInput && opts.origin !== 'touch' && opts.origin !== 'voice') {
            try { miniInput.focus(); } catch (_) {}
        }
    }, 100);

    return true;
}

export function closeMiniChubby(opts = {}) {
    if (!opts.preserveResult && _pendingApproval) {
        resolvePendingApproval(false, { aborted: true });
    }
    if (!opts.preserveResult && _abortController) {
        try { _abortController.abort(); } catch (_) {}
        _abortController = null;
    }
    stopMiniDictation();
    if (_miniFocusTimer) { clearTimeout(_miniFocusTimer); _miniFocusTimer = null; }
    if (_miniCloseTimer) { clearTimeout(_miniCloseTimer); _miniCloseTimer = null; }

    _isMiniOpen = false;
    if (!_isOpen) stopFerroLoop();
    if (typeof document !== 'undefined' && document.body) {
        document.body.classList.remove('chubby-mini-open');
    }
    const modal = document.getElementById('chubby-mini-modal');
    if (modal) {
        try {
            if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
        } catch (_) {}
        modal.classList.remove('is-open');
        _miniCloseTimer = setTimeout(() => {
            _miniCloseTimer = null;
            if (!_isMiniOpen && modal) modal.hidden = true;
        }, 220);
    }

    if (!opts.skipResumeWake && _wakeEnabled && !_isOpen) {
        scheduleWakeRestart();
    }
}

// ── Public Open / Close / Toggle API ─────────────────────────────────────────

export async function openChubby(opts = {}) {
    const reason = getBlockReason();
    if (reason) {
        showBlockedWhisper(reason);
        return false;
    }

    ensureMounted();
    const ov = document.getElementById('chubby-overlay');
    if (!ov) return false;

    const fromMini = Boolean(_isMiniOpen);
    if (fromMini) {
        closeMiniChubby({ preserveResult: Boolean(opts.preserveResult), skipResumeWake: true });
    }
    stopWakeListener({ keepEnabled: true });

    if (_closeTimer) { clearTimeout(_closeTimer); _closeTimer = null; }
    if (_focusTimer) { clearTimeout(_focusTimer); _focusTimer = null; }

    const ox = Number.isFinite(opts.originX) ? `${Math.round(opts.originX)}px` : '50vw';
    const oy = Number.isFinite(opts.originY) ? `${Math.round(opts.originY)}px` : '50vh';
    document.documentElement.style.setProperty('--chubby-ox', ox);
    document.documentElement.style.setProperty('--chubby-oy', oy);

    ov.hidden = false;
    _isOpen = true;
    document.body.classList.add('chubby-open');

    void ov.offsetWidth;
    ov.classList.add('is-open');

    startFerroLoop();

    if (opts.initialInput != null) {
        const input = document.getElementById('chubby-input');
        if (input) input.value = String(opts.initialInput);
    }

    await loadHistory();
    _reconcileStalePracticesInState();
    updateTagsCountBadge();
    if (!_isOpen) return false;
    if (opts.tab) {
        switchChubbyTab(opts.tab);
    } else if (opts.preserveResult) {
        switchChubbyTab('ask');
    }
    const snapshot = await buildDataSnapshot();
    if (!_isOpen) return false;
    renderSuggestions(snapshot);
    renderLenses();
    if (opts.preserveResult || _activeResult) renderActiveResult();
    else syncStageMode();
    syncPromptHasText();

    if (opts.origin === 'touch') {
        _ferro.pokeAt = performance.now() / 1000;
    }

    if (isOfflineNow()) setMood('offline', 'offline · exact mode only');
    else if (!_activeResult) setMood('idle', '');

    if (!_noticeAck) {
        _noticeAck = true;
        void saveHistory();
    }

    _focusTimer = setTimeout(() => {
        _focusTimer = null;
        const input = document.getElementById('chubby-input');
        if (_isOpen && input && _activeTab === 'ask' && opts.origin !== 'touch') {
            try { input.focus(); } catch (_) {}
        }
    }, 120);

    return true;
}

export function closeChubby() {
    if (_pendingApproval) {
        resolvePendingApproval(false, { aborted: true });
    }
    if (_abortController) {
        try { _abortController.abort(); } catch (_) {}
        _abortController = null;
    }
    if (_focusTimer) { clearTimeout(_focusTimer); _focusTimer = null; }
    if (_closeTimer) { clearTimeout(_closeTimer); _closeTimer = null; }

    _isOpen = false;
    if (!_isMiniOpen) stopFerroLoop();
    if (typeof document !== 'undefined' && document.body) {
        document.body.classList.remove('chubby-open');
    }
    const ov = document.getElementById('chubby-overlay');
    if (!ov) return;
    try {
        if (document.activeElement && ov.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
    } catch (_) {}
    ov.classList.remove('is-open');
    _closeTimer = setTimeout(() => {
        _closeTimer = null;
        if (!_isOpen && ov) ov.hidden = true;
    }, 240);

    if (_wakeEnabled && !_isMiniOpen) {
        scheduleWakeRestart();
    }
}

export function toggleChubby(opts = {}) {
    if (_isOpen) {
        closeChubby();
        return false;
    }
    return openChubby(opts);
}

// ── Global Triggers (Backtick / Ctrl+Space / Escape + 2-Finger Hold) ─────────

function updateHoldVisuals(p) {
    const layer = document.getElementById('chubby-hold-layer');
    const scrim = document.getElementById('chubby-hold-scrim');
    const ret = document.getElementById('chubby-hold-reticle');
    const arc = document.getElementById('chubby-reticle-arc');
    const core = document.getElementById('chubby-reticle-core');
    const pct = document.getElementById('chubby-hold-pct');
    const f0o = document.getElementById('chubby-hold-f0-outer');
    const f0i = document.getElementById('chubby-hold-f0-inner');
    const f1o = document.getElementById('chubby-hold-f1-outer');
    const f1i = document.getElementById('chubby-hold-f1-inner');
    const tether = document.getElementById('chubby-hold-tether');

    const { p0, p1, cx, cy } = _holdState;
    const vw = window.innerWidth || 800;
    const vh = window.innerHeight || 600;
    const rx = Math.max(66, Math.min(vw - 66, cx));
    const ry = Math.max(66, Math.min(vh - 76, cy > 140 ? cy - 56 : cy));

    if (layer) {
        layer.style.setProperty('--hold-x', `${Math.round(cx)}px`);
        layer.style.setProperty('--hold-y', `${Math.round(cy)}px`);
    }
    if (scrim) scrim.style.opacity = (0.18 + 0.72 * p).toFixed(3);
    if (f0o && f0i && f1o && f1i && tether) {
        const ringR = Math.round(30 - 9 * p);
        f0o.setAttribute('cx', p0.x.toFixed(1));
        f0o.setAttribute('cy', p0.y.toFixed(1));
        f0o.setAttribute('r', String(ringR));
        f0i.setAttribute('cx', p0.x.toFixed(1));
        f0i.setAttribute('cy', p0.y.toFixed(1));
        f1o.setAttribute('cx', p1.x.toFixed(1));
        f1o.setAttribute('cy', p1.y.toFixed(1));
        f1o.setAttribute('r', String(ringR));
        f1i.setAttribute('cx', p1.x.toFixed(1));
        f1i.setAttribute('cy', p1.y.toFixed(1));
        tether.setAttribute('x1', p0.x.toFixed(1));
        tether.setAttribute('y1', p0.y.toFixed(1));
        tether.setAttribute('x2', p1.x.toFixed(1));
        tether.setAttribute('y2', p1.y.toFixed(1));
    }
    if (ret) {
        ret.style.left = `${Math.round(rx)}px`;
        ret.style.top = `${Math.round(ry)}px`;
    }
    if (arc) {
        arc.style.strokeDashoffset = (RETICLE_CIRCUMFERENCE * (1 - p)).toFixed(2);
    }
    if (core) {
        const sc = 0.58 + 0.52 * p;
        core.style.transform = `scale(${sc.toFixed(3)})`;
    }
    if (pct) {
        const n = Math.round(p * 100);
        pct.textContent = p >= 0.99 ? 'OPENING CHUBBY' : `CHUBBY · ${n}%`;
    }
}

function cancelHoldGesture() {
    if (_holdState.rafId) cancelAnimationFrame(_holdState.rafId);
    if (_holdState.timerId) clearInterval(_holdState.timerId);
    _holdState.active = false;
    _holdState.source = null;
    _holdState.rafId = 0;
    _holdState.timerId = 0;
    _holdState.midTicked = false;
    const layer = document.getElementById('chubby-hold-layer');
    const scrim = document.getElementById('chubby-hold-scrim');
    const ret = document.getElementById('chubby-hold-reticle');
    const arc = document.getElementById('chubby-reticle-arc');
    const pct = document.getElementById('chubby-hold-pct');
    if (layer) layer.classList.remove('is-active');
    if (scrim) scrim.style.opacity = '0';
    if (ret) ret.classList.remove('is-active');
    if (arc) arc.style.strokeDashoffset = RETICLE_CIRCUMFERENCE.toFixed(2);
    if (pct) pct.textContent = 'CHUBBY · 0%';
}

function beginTwoFingerHold(source, p0, p1) {
    const cx = (p0.x + p1.x) / 2;
    const cy = (p0.y + p1.y) / 2;
    const reason = getBlockReason();
    ensureMounted();

    if (reason) {
        showBlockedWhisper(reason);
        const layer = document.getElementById('chubby-hold-layer');
        _holdState.p0 = { x: p0.x, y: p0.y };
        _holdState.p1 = { x: p1.x, y: p1.y };
        _holdState.cx = cx;
        _holdState.cy = cy;
        updateHoldVisuals(0.12);
        if (layer) {
            layer.classList.add('is-active', 'is-blocked');
            if (_holdBlockTimer) clearTimeout(_holdBlockTimer);
            _holdBlockTimer = setTimeout(() => {
                layer.classList.remove('is-active', 'is-blocked');
            }, 380);
        }
        return;
    }

    _holdState = {
        active: true,
        source,
        startTime: performance.now(),
        rafId: 0,
        timerId: 0,
        midTicked: false,
        cx,
        cy,
        p0: { x: p0.x, y: p0.y },
        p1: { x: p1.x, y: p1.y },
        starts: [
            { id: p0.id, x: p0.x, y: p0.y },
            { id: p1.id, x: p1.x, y: p1.y },
        ],
    };

    const layer = document.getElementById('chubby-hold-layer');
    const ret = document.getElementById('chubby-hold-reticle');
    if (layer) {
        layer.classList.remove('is-blocked');
        layer.classList.add('is-active');
    }
    if (ret) ret.classList.add('is-active');
    updateHoldVisuals(0.04);

    try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
    try { if (window.HeartbeatAudio?.playDialTick) window.HeartbeatAudio.playDialTick(1); } catch (_) {}

    _holdState.timerId = setInterval(() => {
        if (_holdState.active) stepHoldGesture(true);
    }, 32);
    _holdState.rafId = requestAnimationFrame(() => stepHoldGesture(false));
}

function stepHoldGesture(fromInterval = false) {
    if (!_holdState.active) return;
    const elapsed = performance.now() - _holdState.startTime;
    const p = Math.max(0, Math.min(1, elapsed / HOLD_DURATION_MS));
    updateHoldVisuals(p);

    if (p >= 0.5 && !_holdState.midTicked) {
        _holdState.midTicked = true;
        try { if (navigator.vibrate) navigator.vibrate(10); } catch (_) {}
    }

    if (p >= 1) {
        const { cx, cy } = _holdState;
        cancelHoldGesture();
        try { if (navigator.vibrate) navigator.vibrate([14, 22, 16]); } catch (_) {}
        try { if (window.HeartbeatAudio?.playDialTick) window.HeartbeatAudio.playDialTick(1); } catch (_) {}
        void openChubby({ originX: cx, originY: cy, origin: 'touch' });
        return;
    }
    if (!fromInterval) {
        _holdState.rafId = requestAnimationFrame(() => stepHoldGesture(false));
    }
}

function installGlobalTriggers() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    document.addEventListener('keydown', (e) => {
        if (_isMiniOpen && e.key === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeMiniChubby();
            return;
        }
        if (_isOpen && e.key === 'Escape') {
            if (window.SelectionBar && window.SelectionBar.isActive()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            closeChubby();
            return;
        }

        const t = e.target;
        const inClosedChubby = Boolean(t && t.closest && ((t.closest('#chubby-overlay') && !_isOpen) || (t.closest('#chubby-mini-modal') && !_isMiniOpen)));
        const isEditable = !inClosedChubby && Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));

        const isBacktick = e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
        const isCtrlSpace = e.code === 'Space' && e.ctrlKey && !e.metaKey && !e.altKey;

        if (isBacktick && isEditable) return;
        if (isBacktick || isCtrlSpace) {
            e.preventDefault();
            e.stopImmediatePropagation();
            void toggleChubby({ origin: 'key' });
        }
    }, true);

    window.addEventListener('touchstart', (e) => {
        if (_isOpen) return;
        if (!e.touches || e.touches.length !== 2) {
            if (_holdState.active && _holdState.source === 'touch') cancelHoldGesture();
            return;
        }
        if (_holdState.active) return;
        const t0 = e.touches[0], t1 = e.touches[1];
        beginTwoFingerHold(
            'touch',
            { id: t0.identifier, x: t0.clientX, y: t0.clientY },
            { id: t1.identifier, x: t1.clientX, y: t1.clientY }
        );
    }, { capture: true, passive: true });

    window.addEventListener('touchmove', (e) => {
        if (!_holdState.active || _holdState.source !== 'touch') return;
        if (!e.touches || e.touches.length !== 2) {
            cancelHoldGesture();
            return;
        }
        const t0 = e.touches[0], t1 = e.touches[1];
        for (const t of [t0, t1]) {
            const ref = _holdState.starts.find(s => s.id === t.identifier);
            if (!ref) continue;
            if (Math.hypot(t.clientX - ref.x, t.clientY - ref.y) > HOLD_MOVE_TOLERANCE_PX) {
                cancelHoldGesture();
                return;
            }
        }
        _holdState.p0 = { x: t0.clientX, y: t0.clientY };
        _holdState.p1 = { x: t1.clientX, y: t1.clientY };
        _holdState.cx = (t0.clientX + t1.clientX) / 2;
        _holdState.cy = (t0.clientY + t1.clientY) / 2;
    }, { capture: true, passive: true });

    window.addEventListener('touchend', (e) => {
        if (_holdState.active && _holdState.source === 'touch' && (!e.touches || e.touches.length < 2)) {
            cancelHoldGesture();
        }
    }, { capture: true, passive: true });

    window.addEventListener('touchcancel', () => {
        if (_holdState.active && _holdState.source === 'touch') cancelHoldGesture();
    }, { capture: true, passive: true });

    window.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        _touchPointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
        if (_isOpen) return;
        if (_touchPointers.size === 2 && !_holdState.active) {
            const pts = Array.from(_touchPointers.values());
            beginTwoFingerHold('pointer', pts[0], pts[1]);
        } else if (_touchPointers.size > 2 && _holdState.active && _holdState.source === 'pointer') {
            cancelHoldGesture();
        }
    }, { capture: true, passive: true });

    window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch') return;
        if (_touchPointers.has(e.pointerId)) {
            _touchPointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
        }
        if (!_holdState.active || _holdState.source !== 'pointer') return;
        const ref = _holdState.starts.find(s => s.id === e.pointerId);
        if (ref && Math.hypot(e.clientX - ref.x, e.clientY - ref.y) > HOLD_MOVE_TOLERANCE_PX) {
            cancelHoldGesture();
            return;
        }
        if (_touchPointers.size === 2) {
            const [p0, p1] = Array.from(_touchPointers.values());
            _holdState.p0 = { x: p0.x, y: p0.y };
            _holdState.p1 = { x: p1.x, y: p1.y };
            _holdState.cx = (p0.x + p1.x) / 2;
            _holdState.cy = (p0.y + p1.y) / 2;
        }
    }, { capture: true, passive: true });

    const onPointerEnd = (e) => {
        if (e.pointerType !== 'touch') return;
        _touchPointers.delete(e.pointerId);
        if (_holdState.active && _holdState.source === 'pointer' && _touchPointers.size < 2) {
            cancelHoldGesture();
        }
    };
    window.addEventListener('pointerup', onPointerEnd, { capture: true, passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { capture: true, passive: true });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopWakeListener({ keepEnabled: true });
        } else if (_wakeEnabled && !_isOpen && !_isMiniOpen) {
            scheduleWakeRestart();
        }
    });

    document.addEventListener('jmax:study-tags-changed', () => {
        updateTagsCountBadge();
        if (_isOpen) {
            if (_activeTab === 'tags') renderTagsPane();
            else if (_activeTab === 'ask' && _activeResult) renderActiveResult();
        }
    });

    try {
        const srSupported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
        if (srSupported && localStorage.getItem(WAKE_PREF_KEY) === '1') {
            _wakeEnabled = true;
            _wakeState = 'standby';
            const armOnce = () => {
                if (_wakeGestureArmed) return;
                _wakeGestureArmed = true;
                window.removeEventListener('pointerdown', armOnce, true);
                window.removeEventListener('keydown', armOnce, true);
                if (_wakeEnabled && !_isOpen && !_isMiniOpen) startWakeListener();
            };
            window.addEventListener('pointerdown', armOnce, { capture: true, passive: true });
            window.addEventListener('keydown', armOnce, { capture: true });
        }
    } catch (_) {}

    document.addEventListener('jmax:temp-mods-changed', () => {
        syncModsPill();
        if (_isOpen && _activeTab === 'mods') renderModsPane();
    });

    window.addEventListener('jmax:wipe', () => {
        if (_pendingApproval) resolvePendingApproval(false, { aborted: true });
        void wipePinnedMods();
        _attachedImages = [];
        renderAttachmentsBar();
        syncModsPill();
        _history = [];
        _historyLoaded = true;
        _noticeAck = false;
        _activeResult = null;
        _prevFilters = null;
        _workingSet = null;
        _sessionTurns = [];
        _activePlan = null;
        _planGridSubject = 'all';
        _selectedTagId = null;
        _expandedPracticeId = null;
        AppState.chubbyPractices = [];
        AppState.studyTags = [];
        updateLogCountBadge();
        updateTagsCountBadge();
        updatePracticeCountBadge();
        renderLenses();
        renderActiveResult();
        closeMiniChubby();
        closeChubby();
        disableWakeWord();
        try { localStorage.removeItem(WAKE_PREF_KEY); } catch (_) {}
    });
}

export async function openPracticeAutopsy(sessionId) {
    _expandedPracticeId = sessionId ? String(sessionId) : null;
    return openChubby({ origin: 'system', tab: 'practice' });
}

// ── Boot & Public Namespace ──────────────────────────────────────────────────

export const Chubby = {
    open: openChubby,
    close: closeChubby,
    toggle: toggleChubby,
    openMini: openMiniChubby,
    closeMini: closeMiniChubby,
    isMiniOpen: () => _isMiniOpen,
    enableWakeWord,
    disableWakeWord,
    toggleWakeWord,
    isWakeWordEnabled: () => _wakeEnabled,
    getWakeState: () => _wakeState,
    simulateWakePhrase: (txt) => handleWakeTranscript(txt, { isFinal: true }),
    openPracticeAutopsy,
    openBlitzPreviewFromIds,
    switchTab: switchChubbyTab,
    isOpen: () => _isOpen,
    isBlocked: isChubbyBlocked,
    getBlockReason,
    ask: runAskPrompt,
    getHistory: async () => { await loadHistory(); return [..._history]; },
    setMood,
    poke: () => { _ferro.pokeAt = performance.now() / 1000; },
    setAgentMode: (mode) => {
        _agentMode = mode === 'classic' ? 'classic' : 'agent';
        try { localStorage.setItem(AGENT_MODE_PREF_KEY, _agentMode); } catch (_) {}
        syncAgentModeUi();
        return _agentMode;
    },
    getAgentMode: () => _agentMode,
    getTempMods: () => listTempMods(),
    clearTempMods: async (opts = {}) => {
        const res = await clearAllTempMods(opts);
        syncModsPill();
        return res;
    },
    pinMod: async (id) => {
        const res = await pinMod(id);
        syncModsPill();
        return res;
    },
    unpinMod: async (id) => {
        const res = await unpinMod(id);
        syncModsPill();
        return res;
    },
    toggleModEnabled: async (id, enabled = null) => {
        const res = await toggleModEnabled(id, enabled);
        syncModsPill();
        return res;
    },
    isModSafeMode,
    setModSafeMode: async (enabled, opts) => {
        const res = await setModSafeMode(enabled, opts);
        syncModsPill();
        return res;
    },
    bootPinnedMods: async () => {
        const res = await bootPinnedMods();
        syncModsPill();
        return res;
    },
    attachImagesForTest: (images) => {
        _attachedImages = (Array.isArray(images) ? images : []).slice(0, 12).map((img, i) => ({
            id: `test_img_${i}`,
            name: String(img?.name || `photo_${i + 1}.png`),
            mimeType: String(img?.mimeType || 'image/png'),
            dataUrl: String(img?.dataUrl || ''),
            sizeKb: Number(img?.sizeKb) || 12,
        })).filter(x => x.dataUrl);
        renderAttachmentsBar();
        syncPromptHasText();
        return _attachedImages.length;
    },
};

if (typeof window !== 'undefined') {
    window.Chubby = Chubby;
    installGlobalTriggers();
    const bootChubby = () => {
        ensureMounted();
        void bootPinnedMods().then(() => syncModsPill());
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootChubby, { once: true });
    } else {
        bootChubby();
    }
}
