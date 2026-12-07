/**
 * chubby.js — CHUBBY Read-Only Dual-Model AI Mode for JEEMaxxing.
 *
 * Strictly read-only: inspects IndexedDB bank, history, and Heartbeat telemetry
 * via chubby-engine.js without mutating any game/study state.
 * Visual centerpiece: FERRO — procedural 60fps magnetic ferrofluid plush canvas.
 * Persists only its own query logbook under IDB key 'chubby_history' (wiped
 * automatically on Heartbeat Flatline via idbClearAll + 'jmax:wipe' event).
 */

import {
    AppState,
    SessionFocus,
    idbGet,
    idbSet,
    saveAllAsync,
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
} from './chubby-engine.js';
import {
    routePromptWithApi,
    scoreEvidenceWithApi,
    streamHydrogenSynthesis,
    runHydrogenAgentLoop,
} from './chubby-api.js';
import {
    CHUBBY_TOOL_DECLARATIONS,
    parseFastAction,
    executeChubbyAction,
    undoChubbyAction,
} from './chubby-actions.js';

const HISTORY_IDB_KEY = 'chubby_history';
const WAKE_PREF_KEY = 'jeemax_chubby_wake_v1';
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
const ROSE  = [255, 120, 175];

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
let _activeTab = 'ask'; // 'ask' | 'practice' | 'logbook'
let _mood = 'idle'; // idle | listening | routing | exact | synthesizing | synthesized | offline | error
let _historyLoaded = false;
let _history = [];
let _noticeAck = false;
let _activeResult = null;
let _prevFilters = null;
let _workingSet = null; // Multi-turn working memory: { prompt, filters, resolvedChapter, questionIds }
let _expandedPracticeId = null;
let _practiceFilter = 'all'; // 'all' | 'completed' | 'timed_out' | 'aborted'
let _abortController = null;
let _blockedTimer = null;
let _closeTimer = null;
let _focusTimer = null;
let _miniCloseTimer = null;
let _miniFocusTimer = null;
let _miniDictating = false;
let _miniRec = null;
let _fullDictating = false;
let _wakeEnabled = false;
let _wakeState = 'off'; // 'off' | 'standby' | 'listening' | 'paused' | 'denied' | 'unsupported'
let _wakeRec = null;
let _wakeRestartTimer = null;
let _wakeCooldownUntil = 0;
let _wakeInterimTimer = null;
let _wakeGestureArmed = false;
let _logFilter = 'all'; // 'all' | 'exact' | 'synthesis' | 'pinned'
let _logSearch = '';

// Ferro live canvas animation state (runs ONLY while Chubby or Mini Chubby is open)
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

// 2-finger hold gesture state
let _holdState = {
    active: false,
    source: null, // 'touch' | 'pointer'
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

// ── Safe HTML & Markdown Formatting ──────────────────────────────────────────

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderSafeSynthesisHtml(rawText, verifiedQids) {
    const allowed = new Set(Array.isArray(verifiedQids) ? verifiedQids : []);
    const escaped = escapeHtml(rawText || '');

    const inlineFormat = (line) => {
        let out = line
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/`([^`]+)`/g, '<code>$1</code>');
        out = out.replace(/\[([A-Za-z0-9_.:-]{3,64})\]/g, (full, id) => {
            if (allowed.has(id)) {
                return `<button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(id)}">${escapeHtml(id)}</button>`;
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
        if (headingMatch) {
            closeList();
            htmlParts.push(`<h4>${inlineFormat(headingMatch[1])}</h4>`);
        } else if (/^[-*•]\s+/.test(line)) {
            if (listType !== 'ul') { closeList(); htmlParts.push('<ul>'); listType = 'ul'; }
            htmlParts.push(`<li>${inlineFormat(line.replace(/^[-*•]\s+/, ''))}</li>`);
        } else if (/^\d+\.\s+/.test(line)) {
            if (listType !== 'ol') { closeList(); htmlParts.push('<ol>'); listType = 'ol'; }
            htmlParts.push(`<li>${inlineFormat(line.replace(/^\d+\.\s+/, ''))}</li>`);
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
    el.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path d="M5 13 C5 7, 19 7, 19 13 C19 18, 15 19, 12 19 C9 19, 5 18, 5 13 Z"></path>
            <circle cx="9.5" cy="13" r="1.1" fill="currentColor"></circle>
            <circle cx="14.5" cy="13" r="1.1" fill="currentColor"></circle>
        </svg>
        <span>CHUBBY LOCKED · ${escapeHtml(reason)}</span>
    `;
    el.classList.add('is-visible');
    if (_blockedTimer) clearTimeout(_blockedTimer);
    _blockedTimer = setTimeout(() => {
        el.classList.remove('is-visible');
    }, 1900);
}

// ── FERRO: Magnetic Ferrofluid Plush Canvas Renderer ──────────────────────────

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
        L.sqV -= 5.2;
        L.spikeV += 6.0;
        for (let i = 0; i < 8; i++) {
            const a = Math.random() * Math.PI * 2;
            const spd = 70 + Math.random() * 90;
            L.drops.push({ a, dist: 56, v: spd, r: 4 + Math.random() * 4.5, life: 1 });
        }
    }
    if (s.mood === 'happy' && !L.lastHappy) {
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI * 0.9 + (i / 9) * Math.PI * 0.8 + (Math.random() - 0.5) * 0.15;
            L.drops.push({ a, dist: 52, v: 95 + Math.random() * 65, r: 4.5 + Math.random() * 4, life: 1 });
        }
    }
    L.lastHappy = s.mood === 'happy';

    let sqTarget = 1 + 0.03 * Math.sin(t * 2.4);
    let hop = 0;
    if (s.mood === 'happy') {
        const ph = (s.mt * 2.3) % 1;
        sqTarget = ph < 0.15 ? 0.76 : (ph < 0.48 ? 1.15 : 1);
        hop = ph > 0.14 ? Math.sin(((ph - 0.14) / 0.86) * Math.PI) * 24 : 0;
    }
    [L.sq, L.sqV] = spring(L.sq, L.sqV, sqTarget, 220, 8.5, dt);

    const spikeTarget = s.think * 1.0 + (s.inside ? 0.42 : 0.08);
    [L.spikeAmt, L.spikeV] = spring(L.spikeAmt, L.spikeV, spikeTarget, 110, 9, dt);

    const cy = W * 0.56 - hop + Math.sin(t * 1.9) * 3;
    const baseAccent = s.offline ? AMBER : CYAN;
    const accent = mix(mix(baseAccent, UV, s.think * 0.9), AMBER, s.happy * 0.55);

    if (s.inside) {
        const dx = s.lx - cx, dy = s.ly - cy;
        L.magAng = Math.atan2(dy, dx);
        const dist = Math.hypot(dx, dy);
        L.magPull = approach(L.magPull, clamp(1 - dist / 190, 0.15, 1), dt * 4.5);
    } else {
        L.magPull = approach(L.magPull, 0, dt * 3.0);
    }

    // Floor magnetic reflection pool
    const poolG = ctx.createRadialGradient(cx, W * 0.78, 6, cx, W * 0.78, 86);
    poolG.addColorStop(0, rgba(accent, clamp(0.2 - hop * 0.004, 0.06, 0.24)));
    poolG.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = poolG;
    ctx.beginPath();
    ctx.ellipse(cx, W * 0.78, 82 - hop * 0.5, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cyan sonar rings when actively listening to voice
    if (s.listening > 0.05) {
        ctx.save();
        for (let k = 0; k < 2; k++) {
            const ph = ((t * 0.85 + k * 0.5) % 1);
            const rr = 66 + ph * 64;
            ctx.strokeStyle = rgba(CYAN, (1 - ph) * 0.34 * s.listening);
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.ellipse(cx, cy + 4, rr, rr * 0.78, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();
    }

    // Magnetic field rings when thinking
    if (s.think > 0.05) {
        ctx.save();
        for (let k = 0; k < 2; k++) {
            const ph = ((t * 0.9 + k * 0.5) % 1);
            const rr = 66 + ph * 68;
            ctx.strokeStyle = rgba(UV, (1 - ph) * 0.32 * s.think);
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(cx, cy + 4, rr, rr * 0.78, 0, 0, Math.PI * 2);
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
        const bottomWeight = 1 + 0.1 * Math.sin(a) + 0.05 * Math.cos(2 * a);
        const topMask = clamp(0.35 + 0.65 * Math.max(0, -Math.sin(a)), 0.2, 1);
        const wave1 = Math.pow(Math.max(0, Math.sin(a * 9 + t * (2.4 + s.think * 4.5))), 2.6);
        const wave2 = Math.pow(Math.max(0, Math.sin(a * 13 - t * (1.8 + s.think * 3.8))), 3.0);
        const spike = (wave1 * 15 + wave2 * 9) * clamp(L.spikeAmt, 0, 1.5) * topMask;

        const angDiff = Math.atan2(Math.sin(a - L.magAng), Math.cos(a - L.magAng));
        const pullGauss = Math.exp(-(angDiff * angDiff) / 0.22);
        const magBulge = pullGauss * L.magPull * (14 + 7 * Math.pow(Math.max(0, Math.cos(angDiff * 14)), 2));

        const pokeRipple = poked ? Math.sin(a * 8 + pokeAgo * 22) * Math.exp(-pokeAgo * 4.5) * 9 : 0;

        const r = baseR * bottomWeight + spike + magBulge + pokeRipple;
        const x = cx + Math.cos(a) * r * sx;
        const y = cy + Math.sin(a) * r * sy * 0.92;
        pts.push([x, y]);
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
    ctx.shadowColor = rgba(accent, 0.32 + s.think * 0.25);
    ctx.shadowBlur = 28;
    const metalG = ctx.createRadialGradient(cx - 24, cy - 30, 6, cx, cy, 98);
    metalG.addColorStop(0, '#36415c');
    metalG.addColorStop(0.28, '#171c2b');
    metalG.addColorStop(0.68, '#080a12');
    metalG.addColorStop(1, '#020307');
    ctx.fillStyle = metalG;
    ctx.fill(blob);
    ctx.restore();

    ctx.save();
    ctx.clip(blob);

    const underG = ctx.createRadialGradient(cx + s.gx * 18, cy + 54, 4, cx, cy + 48, 72);
    underG.addColorStop(0, rgba(accent, 0.36));
    underG.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = underG;
    ctx.fillRect(cx - 120, cy - 120, 240, 240);

    ctx.fillStyle = 'rgba(230, 246, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(cx - 26 + s.gx * 5, cy - 32 * sy, 26, 11, -0.52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.beginPath();
    ctx.ellipse(cx - 32 + s.gx * 5, cy - 36 * sy, 10, 3.8, -0.52, 0, Math.PI * 2);
    ctx.fill();

    if (L.magPull > 0.05) {
        const mx = cx + Math.cos(L.magAng) * 66;
        const my = cy + Math.sin(L.magAng) * 60;
        const mg = ctx.createRadialGradient(mx, my, 2, mx, my, 48);
        mg.addColorStop(0, rgba(CYAN, 0.42 * L.magPull));
        mg.addColorStop(1, rgba(CYAN, 0));
        ctx.fillStyle = mg;
        ctx.fillRect(cx - 120, cy - 120, 240, 240);
    }
    ctx.restore();

    ctx.strokeStyle = rgba(mix(XENON, accent, 0.55), 0.48);
    ctx.lineWidth = 1.5;
    ctx.stroke(blob);

    // Pop-off Ferrofluid Droplets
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

    // Expressive Liquid-Glass Eyes & Cheek Blushes
    const fx = cx + s.gx * 15;
    const fy = cy - 4 * sy + s.gy * 9;
    const eyeCol = s.offline
        ? AMBER
        : mix(mix(XENON, CYAN, 0.45), UV, s.think * 0.8);

    const cheekAlpha = s.happy > 0.3 ? 0.32 : 0.11;
    const cheekCol = s.happy > 0.3 ? ROSE : accent;
    for (const side of [-1, 1]) {
        const cg = ctx.createRadialGradient(fx + side * 32, fy + 13, 1, fx + side * 32, fy + 13, 12);
        cg.addColorStop(0, rgba(cheekCol, cheekAlpha));
        cg.addColorStop(1, rgba(cheekCol, 0));
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(fx + side * 32, fy + 13, 12, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.save();
    ctx.shadowColor = rgba(eyeCol, 0.9);
    ctx.shadowBlur = 16;
    ctx.fillStyle = rgba(eyeCol, 1);
    ctx.strokeStyle = rgba(eyeCol, 1);
    ctx.lineCap = 'round';

    for (const side of [-1, 1]) {
        const ex = fx + side * 19;
        if (s.happy > 0.55) {
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(ex, fy + 5, 8.5, Math.PI * 1.12, Math.PI * 1.88);
            ctx.stroke();
        } else if (poked) {
            ctx.lineWidth = 3.2;
            ctx.beginPath();
            ctx.moveTo(ex - side * 7, fy - 6);
            ctx.lineTo(ex + side * 5, fy);
            ctx.lineTo(ex - side * 7, fy + 6);
            ctx.stroke();
        } else if (s.offline) {
            ctx.lineWidth = 3.2;
            ctx.beginPath();
            ctx.arc(ex, fy + 1, 7.5, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.stroke();
        } else {
            const w = lerp(10.5, 13, s.think);
            const h = Math.max(2.6, lerp(14.5, 5.2, s.think) * Math.max(0.08, s.blink));
            ctx.save();
            ctx.translate(ex, fy);
            ctx.rotate(side * -0.08 * (1 - s.think));
            roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) / 2);
            ctx.fill();
            if (h > 6) {
                ctx.shadowBlur = 0;
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(-w * 0.18, -h * 0.22, 2.0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = rgba(eyeCol, 1);
            }
            ctx.restore();
        }
    }

    ctx.shadowBlur = 8;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (s.happy > 0.55) {
        ctx.arc(fx, fy + 13, 6.5, 0.12 * Math.PI, 0.88 * Math.PI);
    } else if (s.think > 0.5) {
        for (let k = -8; k <= 8; k += 2) {
            const mx = fx + k;
            const my = fy + 16 + Math.sin(k * 0.65 - t * 8) * 1.6;
            if (k === -8) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
        }
    } else {
        ctx.moveTo(fx - 5, fy + 15);
        ctx.quadraticCurveTo(fx, fy + 18.5, fx + 5, fy + 15);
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

// ── DOM Construction (Zero-Clutter Floating Chamber) ─────────────────────────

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
                <defs>
                    <linearGradient id="chubby-hold-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stop-color="#4be2ff"></stop>
                        <stop offset="100%" stop-color="#a864ff"></stop>
                    </linearGradient>
                </defs>
                <line class="chubby-hold-tether" id="chubby-hold-tether" x1="0" y1="0" x2="0" y2="0"></line>
                <circle class="chubby-hold-finger" id="chubby-hold-f0-outer" cx="0" cy="0" r="28"></circle>
                <circle class="chubby-hold-finger-inner" id="chubby-hold-f0-inner" cx="0" cy="0" r="4"></circle>
                <circle class="chubby-hold-finger" id="chubby-hold-f1-outer" cx="0" cy="0" r="28"></circle>
                <circle class="chubby-hold-finger-inner" id="chubby-hold-f1-inner" cx="0" cy="0" r="4"></circle>
            </svg>
            <div id="chubby-hold-reticle">
                <svg viewBox="0 0 112 112" width="112" height="112">
                    <defs>
                        <linearGradient id="chubby-reticle-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stop-color="#4be2ff"></stop>
                            <stop offset="100%" stop-color="#a864ff"></stop>
                        </linearGradient>
                    </defs>
                    <circle class="chubby-reticle-track" cx="56" cy="56" r="${RETICLE_RADIUS}"></circle>
                    <circle class="chubby-reticle-arc" id="chubby-reticle-arc" cx="56" cy="56" r="${RETICLE_RADIUS}"
                        stroke-dasharray="${RETICLE_CIRCUMFERENCE.toFixed(2)}"
                        stroke-dashoffset="${RETICLE_CIRCUMFERENCE.toFixed(2)}"></circle>
                    <g id="chubby-reticle-core" class="chubby-reticle-core">
                        <path d="M43 58 C43 46, 69 46, 69 58 C69 66, 63 68, 56 68 C49 68, 43 66, 43 58 Z"></path>
                        <circle cx="52" cy="56.5" r="2" fill="#7dd3fc" stroke="none"></circle>
                        <circle cx="60" cy="56.5" r="2" fill="#7dd3fc" stroke="none"></circle>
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
        ov.setAttribute('aria-label', 'Chubby Read-Only AI');
        ov.setAttribute('data-lane', 'exact');
        ov.setAttribute('data-state', 'idle');
        ov.hidden = true;

        ov.innerHTML = `
            <div id="chubby-open-bloom" aria-hidden="true"></div>
            <div id="chubby-ambient-aura" aria-hidden="true"></div>
            <div class="chubby-shell">
                <header class="chubby-topbar" id="chubby-topbar">
                    <button type="button" class="chubby-ghost-nav is-active" id="chubby-tab-ask">Ask</button>
                    <button type="button" class="chubby-ghost-nav" id="chubby-tab-practice">Practice (<span id="chubby-practice-count">0</span>)</button>
                    <button type="button" class="chubby-ghost-nav" id="chubby-tab-logbook">History (<span id="chubby-log-count">0</span>)</button>
                    <button type="button" class="chubby-ghost-nav" id="chubby-wake-toggle" hidden>Mic Off</button>
                    <button type="button" class="chubby-ghost-nav" id="chubby-close-btn" aria-label="Close Chubby">Esc</button>
                </header>

                <main class="chubby-body" id="chubby-body">
                    <section class="chubby-stage" id="chubby-stage">
                        <canvas id="chubby-bot-canvas" data-mood="idle" title="Click to poke Ferro"></canvas>
                        <div class="chubby-stage-whisper" id="chubby-stage-whisper"></div>
                    </section>

                    <section id="chubby-ask-pane">
                        <p class="chubby-live-greeting" id="chubby-live-greeting" hidden></p>
                        <div class="chubby-prompt-wrap">
                            <form class="chubby-prompt-form" id="chubby-prompt-form" autocomplete="off">
                                <span class="chubby-beam-spark" aria-hidden="true">✦</span>
                                <input id="chubby-input" type="text" maxlength="400"
                                    placeholder="Ask Chubby anything..."
                                    aria-label="Ask Chubby a question about your study stats" />
                                <button type="submit" class="chubby-ask-btn" id="chubby-ask-btn" aria-label="Ask Chubby">↑</button>
                            </form>
                            <div id="chubby-hydrogen-bar" aria-hidden="true"></div>
                        </div>

                        <div class="chubby-whispers" id="chubby-lenses-wrap" hidden></div>
                        <div class="chubby-whispers" id="chubby-suggestions-wrap"></div>

                        <div id="chubby-result-slot"></div>
                    </section>

                    <section id="chubby-practice-pane" hidden></section>
                    <section id="chubby-logbook-pane" hidden></section>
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
                <div class="chubby-mini-walls" aria-hidden="true"></div>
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
                    <button type="submit" class="chubby-mini-send-btn" id="chubby-mini-ask-btn" aria-label="Send">↑</button>
                </form>
            </div>
        `;
        document.body.appendChild(mini);
        bindMiniEvents(mini);
    }

    syncWakeUi();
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

// ── Live Read-Only Data Snapshot ─────────────────────────────────────────────

async function buildDataSnapshot() {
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
        dailyHistory,
        vitals,
        forecast,
        prescription,
        todayKey: todayLocalKey(),
        nowMs: Date.now(),
        ..._buildExtendedSnapshot(),
    };
}

function _buildExtendedSnapshot() {
    const out = {};
    try {
        const w = typeof window !== 'undefined' ? window : {};
        const cns = {};
        let maxScore = 0;
        if (w.CNSLoad && typeof w.CNSLoad.getLastCnsReading === 'function') {
            for (const s of ['physics', 'chemistry', 'maths']) {
                const r = w.CNSLoad.getLastCnsReading(s);
                if (r) cns[s] = r;
            }
            const m = typeof w.CNSLoad.getMaxCnsReading === 'function' ? w.CNSLoad.getMaxCnsReading() : null;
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

// ── History Logbook Persistence (IDB: 'chubby_history') ───────────────────────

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

// ── Question Launcher ────────────────────────────────────────────────────────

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

// ── Rendering: Quiet Whispers, Lane A & Lane B Results ───────────────────────

function renderSuggestions(snapshot) {
    const wrap = document.getElementById('chubby-suggestions-wrap');
    const greet = document.getElementById('chubby-live-greeting');
    if (greet) {
        if (_activeResult) {
            greet.hidden = true;
            greet.textContent = '';
        } else {
            greet.hidden = false;
            greet.textContent = generateLiveGreeting(snapshot);
        }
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
        <button type="button" class="chubby-whisper-link ${item.lane === 'synthesis' ? 'is-synth' : ''}" data-suggest-prompt="${escapeHtml(item.prompt)}">
            ${item.lane === 'synthesis' ? '<span aria-hidden="true">✦</span>' : ''}<span>${escapeHtml(item.label)}</span>
        </button>
    `).join('');
}

function renderLenses() {
    const wrap = document.getElementById('chubby-lenses-wrap');
    if (!wrap) return;
    const pinned = _history.filter(e => e && e.pinned).slice(0, 5);
    if (!pinned.length) {
        wrap.hidden = true;
        wrap.innerHTML = '';
        return;
    }
    wrap.hidden = false;
    wrap.innerHTML = pinned.map(e => `
        <button type="button" class="chubby-whisper-link is-lens" data-lens-id="${escapeHtml(e.id)}">★ ${escapeHtml(e.prompt.length > 34 ? e.prompt.slice(0, 31) + '…' : e.prompt)}</button>
    `).join('');
}

let _activeRowMetric = 'total_time';

function buildQuestionRowsHtml(rows, metric) {
    _activeRowMetric = metric || 'total_time';
    if (!rows || rows.length === 0) {
        return `<div class="chubby-q-sub" style="padding:10px 0;">No matching questions in this slice.</div>`;
    }
    return `<div class="chubby-q-list">${rows.map((r, idx) => {
        const timeStr = r.timeTaken > 0 ? formatDurationCompact(r.timeTaken) : '—';
        let timeCls = '';
        let deltaHtml = '';
        if (r.timeDeltaSecs != null) {
            const sign = r.timeDeltaSecs >= 0 ? '+' : '−';
            timeCls = r.timeDeltaSecs > 0 ? 'is-slow' : 'is-fast';
            deltaHtml = `<div class="chubby-q-delta">${sign}${formatDurationCompact(Math.abs(r.timeDeltaSecs))}</div>`;
        }
        const isWrong = r.status === 'wrong' || r.status === 'error' || r.firstResult === 'incorrect';
        const statusCls = isWrong ? 'chubby-q-status-wrong' : (r.status === 'solved' ? 'chubby-q-status-solved' : '');
        const statusTxt = r.errorReason || (r.status === 'solved' ? 'solved' : (r.status || 'unsolved'));
        const unsolvedTag = (!r.isSolved && !isWrong) ? `<span class="chubby-unsolved-tag">UNSOLVED</span>` : '';
        const metricKey = _activeRowMetric;
        let metricHtml = '';
        if (metricKey === 'qelo' && r.qElo != null) metricHtml = `<div class="chubby-q-time chubby-metric-elo">${r.qElo} ELO</div>`;
        else if (metricKey === 'retrievability' && r.retrievability != null) metricHtml = `<div class="chubby-q-time">${r.retrievability}% recall</div>`;
        else if (metricKey === 'lapses') metricHtml = `<div class="chubby-q-time">${r.lapses} lapse${r.lapses === 1 ? '' : 's'}</div>`;
        else if (metricKey === 'chapter_weight') metricHtml = `<div class="chubby-q-time">${r.chapterWeight} wt</div>`;
        const titleTxt = r.snippet || `${r.chapter} · ${r.id}`;
        return `
        <button type="button" class="chubby-q-row" style="--i:${Math.min(idx, 12)}" data-open-qid="${escapeHtml(r.id)}">
            <div class="chubby-q-main">
                <div class="chubby-q-title">${escapeHtml(titleTxt)}</div>
                <div class="chubby-q-sub">
                    <span class="chubby-subj-dot is-${escapeHtml(r.subject)}" aria-hidden="true"></span>
                    <span>${escapeHtml(r.id)}</span>
                    <span>·</span>
                    <span>${escapeHtml(r.tier)}</span>
                    <span>·</span>
                    <span class="${statusCls}">${escapeHtml(statusTxt)}</span>
                    ${unsolvedTag}
                </div>
            </div>
            <div class="chubby-q-metrics">
                ${metricHtml || `<div class="chubby-q-time ${timeCls}">${escapeHtml(timeStr)}</div>`}
                ${metricHtml ? '' : deltaHtml}
            </div>
        </button>`;
    }).join('')}</div>`;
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
    if (q.intent === 'mock_status' && q.mockView && q.mockView.focusRows.length) {
        return `<div class="chubby-hb-list">${q.mockView.focusRows.map(f => `<div class="chubby-hb-row"><span>${escapeHtml(f.key)}</span><strong>${f.mass}</strong></div>`).join('')}</div>`;
    }
    if (['cns_status', 'focus_status', 'bounty_status', 'chubby_practice_summary', 'elo_status', 'mock_status'].includes(q.intent)) return '';

    return buildQuestionRowsHtml(q.rows, q.filters && q.filters.metric);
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
        form.classList.toggle('has-text', Boolean(input.value && input.value.trim().length > 0));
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

    if (r.lane === 'action') {
        const a = r.action || {};
        const isPending = r.state === 'pending';
        const isRefused = r.state === 'refused';
        const bodyHtml = [
            r.agentText ? `<div class="chubby-mini-synth-body">${renderSafeSynthesisHtml(r.agentText, [])}</div>` : '',
            r.summary ? `<div class="chubby-mini-sub">${escapeHtml(r.summary)}</div>` : '',
        ].join('');
        reply.innerHTML = `
            <div class="chubby-mini-res${isRefused ? ' is-refused' : ''}">
                <div class="chubby-mini-head-line">${escapeHtml(a.title || (isRefused ? 'PROTECTED' : 'ACTION'))}</div>
                ${bodyHtml}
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
                <div class="chubby-mini-head-line">⚡ ${escapeHtml(bp.title)}</div>
                <div class="chubby-mini-sub">${escapeHtml(meta)}</div>
                <div class="chubby-mini-actions">
                    <button type="button" class="chubby-start-blitz-btn" id="chubby-mini-launch-blitz" ${bp.questions.length === 0 ? 'disabled' : ''}>Launch Blitz →</button>
                    <button type="button" class="chubby-foot-link" data-mini-expand="1">Adjust in Full ↗</button>
                </div>
            </div>
        `;
        return;
    }

    if (r.lane === 'synthesis') {
        const cursorHtml = r.isStreaming ? '<span class="chubby-stream-cursor" aria-hidden="true"></span>' : '';
        reply.innerHTML = `
            <div class="chubby-mini-res is-synthesis">
                <div class="chubby-mini-synth-body" id="chubby-mini-synth-body">
                    ${r.synthError
                        ? `<p style="color:#ff8e98;">${escapeHtml(r.synthError)}</p>`
                        : (renderSafeSynthesisHtml(r.answerText || 'Thinking…', r.verifiedCitations) + cursorHtml)}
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

function renderActiveResult() {
    const slot = document.getElementById('chubby-result-slot');
    if (!slot) {
        if (_isMiniOpen) renderMiniReply();
        return;
    }

    const suggWrap = document.getElementById('chubby-suggestions-wrap');
    const greet = document.getElementById('chubby-live-greeting');
    if (!_activeResult) {
        slot.innerHTML = '';
        if (suggWrap) suggWrap.hidden = false;
        if (greet && greet.textContent) greet.hidden = false;
        if (_isMiniOpen) renderMiniReply();
        return;
    }
    if (suggWrap) suggWrap.hidden = true;
    if (greet) greet.hidden = true;

    const r = _activeResult;
    if (r.lane === 'action') {
        const a = r.action || {};
        const isPending = r.state === 'pending';
        const isRefused = r.state === 'refused';
        const body = [r.agentText ? `<div class="chubby-synth-body">${escapeHtml(r.agentText)}</div>` : '', r.summary ? `<div class="chubby-q-sub" style="padding:6px 0;">${escapeHtml(r.summary)}</div>` : ''].join('');
        slot.innerHTML = `
        <div class="chubby-result chubby-action-card${isRefused ? ' is-refused' : ''}" data-action-state="${escapeHtml(r.state)}">
            <div class="chubby-headline">${escapeHtml(a.title || (isRefused ? 'PROTECTED INVARIANT' : 'ACTION'))}</div>
            ${body}
            ${isPending ? `<div class="chubby-action-btns"><button type="button" class="chubby-foot-link is-uv" data-action-apply="1">apply</button><button type="button" class="chubby-foot-link" data-action-dismiss="1">dismiss</button></div>` : ''}
            ${r.undoId && r.state === 'done' ? `<div class="chubby-undo-bar"><span>Applied</span><button type="button" class="chubby-foot-link is-uv" data-action-undo="${escapeHtml(r.undoId)}">undo</button></div>` : ''}
        </div>`;
        if (_isMiniOpen) renderMiniReply();
        return;
    }
    if (r.lane === 'blitz-preview' && r.blitzPlan) {
        const bp = r.blitzPlan;
        const poolLen = Array.isArray(bp.poolIds) ? bp.poolIds.length : bp.questions.length;
        const countChoices = Array.from(new Set([2, 3, 5, 8, 10].filter(n => n <= poolLen)));
        if (bp.count > 0 && !countChoices.includes(bp.count) && bp.count <= poolLen) {
            countChoices.push(bp.count);
            countChoices.sort((a, b) => a - b);
        }
        const durChoices = [
            [300, '5m'],
            [600, '10m'],
            [900, '15m'],
            [1200, '20m'],
            [0, 'Untimed'],
        ];
        if (bp.durationSecs > 0 && !durChoices.some(([s]) => s === bp.durationSecs)) {
            durChoices.unshift([bp.durationSecs, formatDurationCompact(bp.durationSecs)]);
        }

        const timeLabel = bp.durationSecs > 0 ? formatDurationCompact(bp.durationSecs) : 'Untimed';
        const subBits = [
            `${bp.questions.length} ${bp.questions.length === 1 ? 'question' : 'questions'}`,
            timeLabel,
            bp.vaultCount ? `${bp.vaultCount} vault` : null,
            bp.normalCount ? `${bp.normalCount} bank` : null,
            bp.prevTotalSecs > 0 ? `prior pace ${formatDurationCompact(bp.prevTotalSecs)}` : null,
        ].filter(Boolean).join(' · ');

        const rowsHtml = bp.questions.length > 0
            ? bp.questions.map((item, idx) => {
                const qid = String(item.id);
                const isVault = Boolean(item.errorReason || item.status === 'error' || item.status === 'wrong');
                const snip = String(item.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 72) || `${item.chapter || 'Question'} · ${qid}`;
                const tStr = Number(item.timeTaken) > 0 ? formatDurationCompact(item.timeTaken) : '—';
                return `
                <div class="chubby-blitz-item">
                    <div class="chubby-blitz-item-main">
                        <div class="chubby-q-title">${idx + 1}. ${escapeHtml(snip)}</div>
                        <div class="chubby-q-sub">
                            <span class="chubby-subj-dot is-${escapeHtml((item.subject || 'physics').toLowerCase())}" aria-hidden="true"></span>
                            <span>${escapeHtml(item.chapter || 'General')}</span>
                            ${isVault ? `<span class="chubby-vault-tag">VAULT</span>` : ''}
                            <span>·</span>
                            <span>${escapeHtml(tStr)}</span>
                        </div>
                    </div>
                    <button type="button" class="chubby-blitz-drop" data-blitz-drop="${escapeHtml(qid)}" aria-label="Remove question">×</button>
                </div>`;
            }).join('')
            : `<div class="chubby-q-sub" style="padding:10px 0;">No matching questions available for this Blitz.</div>`;

        slot.innerHTML = `
        <div class="chubby-result chubby-blitz-preview">
            <div class="chubby-result-head">
                <h3 class="chubby-headline">⚡ ${escapeHtml(bp.title)}</h3>
                <div class="chubby-head-meta"><span>${escapeHtml(subBits)}</span></div>
            </div>
            ${bp.missingCount > 0 ? `<div class="chubby-autopsy-note">${bp.missingCount} deleted question(s) skipped from original set.</div>` : ''}
            <div class="chubby-blitz-controls">
                ${countChoices.length > 1 ? `
                <div class="chubby-blitz-ctrl-group">
                    <span class="chubby-ctrl-lbl">COUNT</span>
                    ${countChoices.map(n => `<button type="button" class="chubby-ctrl-pill ${bp.questions.length === n ? 'is-active' : ''}" data-blitz-count="${n}">${n}</button>`).join('')}
                </div>` : ''}
                <div class="chubby-blitz-ctrl-group">
                    <span class="chubby-ctrl-lbl">TIMER</span>
                    ${durChoices.map(([sec, lbl]) => `<button type="button" class="chubby-ctrl-pill ${bp.durationSecs === sec ? 'is-active' : ''}" data-blitz-dur="${sec}">${escapeHtml(lbl)}</button>`).join('')}
                </div>
            </div>
            <div class="chubby-blitz-list">${rowsHtml}</div>
            <div class="chubby-blitz-cta-row">
                <button type="button" class="chubby-start-blitz-btn" id="chubby-start-blitz-btn" ${bp.questions.length === 0 ? 'disabled' : ''}>Start Blitz →</button>
                <button type="button" class="chubby-foot-link" id="chubby-cancel-blitz-btn">Cancel</button>
            </div>
        </div>`;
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
        slot.innerHTML = `
        <div class="chubby-result is-synthesis">
            ${diffBannerHtml}
            <div class="chubby-synth-body" id="chubby-synth-body">
                ${r.synthError
                    ? `<p style="color:#ff8e98;">${escapeHtml(r.synthError)}</p>`
                    : (renderSafeSynthesisHtml(r.answerText || 'Thinking…', r.verifiedCitations) + cursorHtml)}
            </div>
            <div class="chubby-result-foot">
                <div class="chubby-foot-links">
                    ${r.evidencePack ? `<button type="button" class="chubby-foot-link is-uv" id="chubby-toggle-evidence">✦ ${escapeHtml(modelLabel)} · ${sourceCount} sources</button>` : ''}
                    ${r.id ? `<button type="button" class="chubby-foot-link ${isPinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(r.id)}">${isPinned ? '★ pinned' : '☆ pin'}</button>` : ''}
                </div>
            </div>
            ${r.evidencePack ? `
                <div class="chubby-evidence-drawer" id="chubby-evidence-drawer" ${r.showEvidence ? '' : 'hidden'}>
                    ${r.evidencePack.evidenceRows.map(er => `
                        <div>
                            <button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(er.qid)}">${escapeHtml(er.qid)}</button>
                            <span>${escapeHtml(er.chapter)} · ${escapeHtml(er.tier)} · ${escapeHtml(formatDurationCompact(er.timeTakenSecs))} · ${escapeHtml(er.firstAttemptResult || er.status)}</span>
                        </div>
                    `).join('')}
                </div>` : ''}
        </div>`;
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
                ${q.rows && q.rows.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-quick-blitz-btn">⚡ Blitz top ${Math.min(5, q.rows.length)}</button>` : ''}
                <button type="button" class="chubby-foot-link is-uv" id="chubby-escalate-btn">Ask Hydrogen why →</button>
                ${r.id ? `<button type="button" class="chubby-foot-link ${isPinned ? 'is-active' : ''}" data-pin-id="${escapeHtml(r.id)}">${isPinned ? '★ pinned' : '☆ pin'}</button>` : ''}
            </div>
        </div>` : ''}
    </div>`;
    if (_isMiniOpen) renderMiniReply();
}

// ── Rendering: Borderless History Logbook ────────────────────────────────────

async function renderLogbook() {
    const pane = document.getElementById('chubby-logbook-pane');
    if (!pane) return;
    await loadHistory();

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
                const laneMark = e.lane === 'synthesis' ? '✦ ' : '';
                listHtml += `
                <div class="chubby-log-entry">
                    <div class="chubby-log-entry-top">
                        <div class="chubby-log-prompt" data-log-open="${escapeHtml(e.id)}">${laneMark}${escapeHtml(e.prompt)}</div>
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
        <div class="chubby-logbook-controls">
            <div class="chubby-log-filters">${filterBtns}</div>
            <input type="search" class="chubby-log-search" id="chubby-log-search" value="${escapeHtml(_logSearch)}" placeholder="search history…" aria-label="Search history" />
            ${_history.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-clear-history">clear</button>` : ''}
        </div>
        ${listHtml}
    `;
}

// ── Rendering: Chubby Practice History & Autopsy Tab ─────────────────────────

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
                    <button type="button" class="chubby-cite-chip" data-open-qid="${escapeHtml(it.qid)}">${escapeHtml(it.qid)}</button>
                    <span class="chubby-q-sub" style="display:inline-flex;">${escapeHtml(it.chapter || '')} · ${escapeHtml(it.tier || '')}</span>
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
        <div class="chubby-autopsy-note">Timed out / unsubmitted (${unsubmittedQids.length} untouched in bank): ${unsubmittedQids.map(id => escapeHtml(id)).join(', ')}</div>` : '';

    return `
    <div class="chubby-autopsy-card">
        <div class="chubby-diff-banner">${sum.correct}/${sum.planned} hit${sum.accuracyPct != null ? ` (${sum.accuracyPct}%)` : ''} · ${escapeHtml(paceSummary)}</div>
        ${sum.earlyGuardedCount > 0 ? `<div class="chubby-autopsy-note">SR interval preserved (&lt;12h) on ${sum.earlyGuardedCount} non-due Vault ${sum.earlyGuardedCount === 1 ? 'card' : 'cards'}.</div>` : ''}
        <div class="chubby-autopsy-list">${rowsHtml || '<div class="chubby-q-sub">No questions submitted in this run.</div>'}</div>
        ${skippedHtml}
    </div>`;
}

function renderPracticeHistory() {
    const pane = document.getElementById('chubby-practice-pane');
    if (!pane) return;
    _reconcileStalePracticesInState();

    const list = Array.isArray(AppState.chubbyPractices) ? AppState.chubbyPractices : [];
    const filtered = list.filter((s) => {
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
        bodyHtml = `<div class="chubby-log-sub" style="padding:14px 0;">No Chubby practice runs yet. Ask Chubby for a Blitz to start one.</div>`;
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
                        <div class="chubby-log-prompt" data-practice-toggle="${escapeHtml(s.sessionId)}">⚡ ${escapeHtml(s.title || 'Custom Blitz')} <span class="chubby-practice-pill ${stCls}">${stLbl}</span></div>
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
        <div class="chubby-logbook-controls">
            <div class="chubby-log-filters">${filterBtns}</div>
            ${list.length > 0 ? `<button type="button" class="chubby-foot-link" id="chubby-clear-practices">clear</button>` : ''}
        </div>
        ${bodyHtml}
    `;
}

// ── Query Execution Orchestrator (Lane A & Lane B) ───────────────────────────

const TELEMETRY_DOMAIN_INTENT = {
    heartbeat: 'heartbeat_status', elo: 'elo_status', cns: 'cns_status', cortex: 'cortex_leaks',
    mocks: 'mock_status', focus: 'focus_status', bounty: 'bounty_status', practices: 'chubby_practice_summary',
};
let _undoTimer = null;

function buildBlitzPlanFromIds(ids, title, durationSecs, snapshot, sourcePrompt) {
    const byId = new Map((snapshot.questions || []).map(q => [String(q.id), q]));
    const picked = (ids || []).map(String).map(id => byId.get(id)).filter(Boolean).slice(0, 30);
    const vaultCount = picked.filter(q => q.errorReason || q.status === 'error' || q.status === 'wrong').length;
    return {
        isBlitzCommand: true,
        title: title || `Custom Blitz (${picked.length})`,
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

async function runAgentTurn(prompt, snapshot, signal) {
    let pendingBlitz = null;
    let pendingTier2 = null;
    const systemText = 'You are Chubby, the JEEMaxxing study OS agent. Use tools to read data and perform actions. Never invent question IDs. Be brief. Never falsify ELO, Heartbeat, or solve history.';
    const exec = async (name, args) => {
        if (name === 'query_bank') {
            const qr = executeQuery({ ...DEFAULT_FILTERS, intent: 'find_questions', ...args }, snapshot);
            const lim = Math.min(30, Math.max(1, Number(args.limit) || 15));
            return { headline: qr.headline, rows: (qr.rows || []).slice(0, lim).map(r => ({ id: r.id, chapter: r.chapter, subject: r.subject, status: r.status, qElo: r.qElo, tier: r.tier })) };
        }
        if (name === 'get_telemetry') {
            const intent = TELEMETRY_DOMAIN_INTENT[args.domain] || 'heartbeat_status';
            const qr = executeQuery({ ...DEFAULT_FILTERS, intent }, snapshot);
            return { headline: qr.headline, subtitle: qr.subtitle };
        }
        if (name === 'prepare_blitz_preview') {
            pendingBlitz = buildBlitzPlanFromIds(args.questionIds, args.title, (Number(args.durationMinutes) || 0) * 60, snapshot, prompt);
            return { ok: true, count: pendingBlitz.questions.length };
        }
        const fast = { tier: ['toggle_sleep_seal', 'bulk_tag_questions', 'set_chapter_weight', 'set_exam_date'].includes(name) ? 2 : 1, kind: name, ...args };
        if (fast.tier === 2) {
            fast.title = fast.title || name.replace(/_/g, ' ');
            fast.summary = fast.summary || `Run ${name.replace(/_/g, ' ')}. Undo available for 10s.`;
            pendingTier2 = fast;
            return { pending_user_confirmation: true };
        }
        const r = await executeChubbyAction(fast);
        return { ok: r.ok, summary: r.summary };
    };
    const out = await runHydrogenAgentLoop(AppState.geminiApiKey, systemText, prompt, CHUBBY_TOOL_DECLARATIONS, exec, { signal });
    const id = `agent_${Date.now()}`;
    if (pendingBlitz && pendingBlitz.questions.length) {
        _activeResult = { id, prompt, lane: 'blitz-preview', blitzPlan: pendingBlitz };
    } else if (pendingTier2) {
        _activeResult = { id, prompt, lane: 'action', action: pendingTier2, state: 'pending', summary: pendingTier2.summary, agentText: out.text };
    } else if (out.text || out.toolCalls.length) {
        _activeResult = { id, prompt, lane: 'action', action: { title: 'CHUBBY' }, state: 'done', summary: '', agentText: out.text || out.toolCalls.map(t => t.result && t.result.summary).filter(Boolean).join(' ') };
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

async function runAskPrompt(rawPrompt, opts = {}) {
    const prompt = String(rawPrompt || '').trim();
    if (!prompt) return;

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
        setMood('routing', 'Scanning question bank…');
        const snapshot = await buildDataSnapshot();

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
            }
            : await routePromptWithApi(AppState.geminiApiKey, prompt, {
                chapters: meta.chapters,
                tags: meta.tags,
                prevFilters: _prevFilters,
                signal,
            });

        if (!opts.forcedFilters && routed.filters && routed.filters.intent === 'agent_action' && AppState.geminiApiKey && !isOfflineNow()) {
            try {
                const handled = await runAgentTurn(prompt, snapshot, signal);
                if (handled) return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
                // fall through to normal lanes silently
            }
        }

        _prevFilters = routed.filters;
        const queryResult = executeQuery(routed.filters, snapshot);
        if (queryResult.intent !== 'unsupported' && Array.isArray(queryResult.rawCandidateQuestions)) {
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

        // ── Lane B: Decision-1 Evidence Scorer -> Capped Pack -> Gemini 4 Hydrogen ──
        setMood('synthesizing', 'Decision-1 selecting top evidence…');
        const candidates = queryResult.rawCandidateQuestions || [];
        const scoreResponse = await scoreEvidenceWithApi(AppState.geminiApiKey, prompt, candidates, { signal });
        const evidencePack = buildEvidencePack(prompt, queryResult.filters, queryResult, candidates, scoreResponse, snapshot);

        _activeResult = {
            id: entryId,
            prompt,
            lane: 'synthesis',
            routerEngine: routed.routerEngine,
            modelBadge: 'Hydrogen',
            latencyMs: routed.latencyMs,
            disambiguationChips: routed.disambiguationChips,
            queryResult,
            evidencePack,
            answerText: '',
            verifiedCitations: evidencePack.evidenceQids,
            isStreaming: true,
            showEvidence: false,
        };
        renderActiveResult();

        setMood('synthesizing', `Gemini 4 Hydrogen synthesizing from ${evidencePack.evidenceRows.length} items…`);
        const reqBody = buildHydrogenRequest(prompt, evidencePack, { thinkingLevel: 'LOW' });
        const synthRes = await streamHydrogenSynthesis(AppState.geminiApiKey, reqBody, {
            signal,
            onChunk: (_delta, fullSoFar) => {
                if (!_activeResult || _activeResult.id !== entryId) return;
                _activeResult.answerText = fullSoFar;
                const html = renderSafeSynthesisHtml(fullSoFar, evidencePack.evidenceQids) + '<span class="chubby-stream-cursor" aria-hidden="true"></span>';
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
        }
        setMood(
            err && err.code === 'OFFLINE' ? 'offline' : 'error',
            msg.slice(0, 72)
        );
    } finally {
        if (askBtn) askBtn.disabled = false;
        if (miniAskBtn) miniAskBtn.disabled = false;
    }
}

async function applyLocalFilterUpdate(patch) {
    if (!_activeResult || !_activeResult.queryResult) return;
    const nextFilters = { ..._activeResult.queryResult.filters, ...patch };
    _prevFilters = nextFilters;
    const snapshot = await buildDataSnapshot();
    const t0 = performance.now();
    const nextQr = executeQuery(nextFilters, snapshot);
    _activeResult = {
        ..._activeResult,
        lane: 'exact',
        routerEngine: 'LOCAL-CHIP',
        fallbackNotice: null,
        latencyMs: Math.round(performance.now() - t0),
        queryResult: nextQr,
    };
    renderActiveResult();
    setMood('exact', '');
}

// ── Event Binding ────────────────────────────────────────────────────────────

function switchChubbyTab(tab) {
    _activeTab = (tab === 'logbook' || tab === 'practice') ? tab : 'ask';
    const askPane = document.getElementById('chubby-ask-pane');
    const practicePane = document.getElementById('chubby-practice-pane');
    const logPane = document.getElementById('chubby-logbook-pane');
    const stage = document.getElementById('chubby-stage');
    const askBtn = document.getElementById('chubby-tab-ask');
    const pracBtn = document.getElementById('chubby-tab-practice');
    const logBtn = document.getElementById('chubby-tab-logbook');

    if (askPane) askPane.hidden = (_activeTab !== 'ask');
    if (practicePane) practicePane.hidden = (_activeTab !== 'practice');
    if (logPane) logPane.hidden = (_activeTab !== 'logbook');
    if (stage) stage.hidden = (_activeTab !== 'ask');

    if (askBtn) askBtn.classList.toggle('is-active', _activeTab === 'ask');
    if (pracBtn) pracBtn.classList.toggle('is-active', _activeTab === 'practice');
    if (logBtn) logBtn.classList.toggle('is-active', _activeTab === 'logbook');

    if (_activeTab === 'practice') renderPracticeHistory();
    else if (_activeTab === 'logbook') void renderLogbook();
}

function bindOverlayEvents(ov) {
    document.getElementById('chubby-close-btn')?.addEventListener('click', () => closeChubby());
    document.getElementById('chubby-wake-toggle')?.addEventListener('click', () => toggleWakeWord());

    ov.addEventListener('click', (e) => {
        if (e.target === ov) closeChubby();
    });

    // Poke Ferro!
    document.getElementById('chubby-bot-canvas')?.addEventListener('click', (e) => {
        e.stopPropagation();
        _ferro.pokeAt = performance.now() / 1000;
        if (isReducedMotion()) renderFerroFrame(performance.now());
    });

    // Cursor gaze & live magnetic pull over Ferro
    ov.addEventListener('pointermove', (e) => {
        _ferroPtr = { x: e.clientX, y: e.clientY };
    }, { passive: true });
    ov.addEventListener('pointerleave', () => {
        _ferroPtr = null;
    }, { passive: true });

    // Swipe-down on topbar to dismiss on touch
    const topbar = document.getElementById('chubby-topbar');
    if (topbar) {
        let swipeY = null;
        topbar.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) swipeY = e.touches[0].clientY;
        }, { passive: true });
        topbar.addEventListener('touchmove', (e) => {
            if (swipeY != null && e.touches.length === 1 && e.touches[0].clientY - swipeY > 68) {
                swipeY = null;
                closeChubby();
            }
        }, { passive: true });
        topbar.addEventListener('touchend', () => { swipeY = null; }, { passive: true });
    }

    // Ask <-> Practice <-> History navigation
    document.getElementById('chubby-tab-ask')?.addEventListener('click', () => {
        switchChubbyTab('ask');
    });
    document.getElementById('chubby-tab-practice')?.addEventListener('click', () => {
        switchChubbyTab('practice');
    });
    document.getElementById('chubby-tab-logbook')?.addEventListener('click', () => {
        switchChubbyTab('logbook');
    });

    // Prompt form
    const form = document.getElementById('chubby-prompt-form');
    const input = document.getElementById('chubby-input');
    if (input) {
        input.addEventListener('focus', () => {
            if (_mood === 'idle') setMood('listening');
        });
        input.addEventListener('blur', () => {
            if (_mood === 'listening') setMood('idle');
        });
        input.addEventListener('input', syncPromptHasText);
    }
    if (form && input) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            syncPromptHasText();
            void runAskPrompt(input.value);
        });
    }

    // Optional push-to-talk (hidden when unsupported)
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

    // Delegated clicks across ASK & LOGBOOK panes
    ov.addEventListener('click', async (e) => {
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
        const suggestBtn = e.target.closest('[data-suggest-prompt]');
        if (suggestBtn) {
            const p = suggestBtn.getAttribute('data-suggest-prompt');
            if (input) input.value = p;
            void runAskPrompt(p);
            return;
        }

        const lensBtn = e.target.closest('[data-lens-id]');
        if (lensBtn) {
            const id = lensBtn.getAttribute('data-lens-id');
            const entry = _history.find(h => h.id === id);
            if (entry) {
                if (input) input.value = entry.prompt;
                void runAskPrompt(entry.prompt, { forcedFilters: entry.router?.filters });
            }
            return;
        }

        const openQBtn = e.target.closest('[data-open-qid]');
        if (openQBtn) {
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

        const drillRow = e.target.closest('[data-drill-chapter]');
        if (drillRow) {
            const ch = drillRow.getAttribute('data-drill-chapter');
            const subj = drillRow.getAttribute('data-drill-subject') || 'any';
            void applyLocalFilterUpdate({ intent: 'find_questions', chapter: ch, subject: subj });
            return;
        }

        if (e.target.closest('#chubby-quick-blitz-btn') && _activeResult && _activeResult.queryResult) {
            const rows = Array.isArray(_activeResult.queryResult.rawCandidateQuestions) ? _activeResult.queryResult.rawCandidateQuestions : [];
            const picked = rows.slice(0, Math.min(5, rows.length));
            if (picked.length > 0) {
                const durSecs = Math.max(300, picked.length * 120);
                const prevTotalSecs = picked.reduce((s, item) => s + Math.max(0, Math.round(Number(item.timeTaken) || 0)), 0);
                const vaultCount = picked.filter(item => item && (item.errorReason || item.status === 'error' || item.status === 'wrong')).length;
                const ch = _activeResult.queryResult.resolvedChapter || 'Custom';
                _activeResult = {
                    id: `blitz_prev_${Date.now()}`,
                    prompt: `Blitz ${picked.length} from ${ch}`,
                    lane: 'blitz-preview',
                    blitzPlan: {
                        isBlitzCommand: true,
                        title: `${ch} Blitz (${picked.length})`,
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
            renderPracticeHistory();
            return;
        }

        if (e.target.closest('#chubby-clear-practices')) {
            AppState.chubbyPractices = [];
            _expandedPracticeId = null;
            updatePracticeCountBadge();
            saveAllAsync().catch(console.error);
            renderPracticeHistory();
            return;
        }

        const pracToggleBtn = e.target.closest('[data-practice-toggle]');
        if (pracToggleBtn) {
            const sid = pracToggleBtn.getAttribute('data-practice-toggle');
            _expandedPracticeId = (_expandedPracticeId === sid) ? null : sid;
            renderPracticeHistory();
            return;
        }

        const pracDelBtn = e.target.closest('[data-practice-del]');
        if (pracDelBtn) {
            const sid = pracDelBtn.getAttribute('data-practice-del');
            AppState.chubbyPractices = (AppState.chubbyPractices || []).filter(s => s && s.sessionId !== sid);
            if (_expandedPracticeId === sid) _expandedPracticeId = null;
            updatePracticeCountBadge();
            saveAllAsync().catch(console.error);
            renderPracticeHistory();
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
                renderPracticeHistory();
            }
            return;
        }

        if (e.target.closest('#chubby-escalate-btn') && _activeResult && _activeResult.queryResult) {
            const qr = _activeResult.queryResult;
            const whyPrompt = qr.resolvedChapter
                ? `Why am I performing like this in ${qr.resolvedChapter}? Analyze my time, accuracy, and mistakes.`
                : `Analyze these matching questions and explain what pattern stands out.`;
            if (input) input.value = whyPrompt;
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
                const snapshot = await buildDataSnapshot();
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
                const snapshot = await buildDataSnapshot();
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
        }
    });
}

// ── Mini Translucent Modal & Hands-Free Wake-Word Engine ─────────────────────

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
        pill.title = _wakeEnabled
            ? 'Hands-free "Hey Chubby" active — click to turn off'
            : 'Click to turn on hands-free "Hey Chubby" voice wake';
    }
    if (toggleBtn) {
        toggleBtn.hidden = !srSupported;
        toggleBtn.classList.toggle('is-active', _wakeEnabled);
        toggleBtn.textContent = effectiveState === 'listening'
            ? 'Wake On'
            : (_wakeEnabled ? 'Wake Paused' : 'Wake Off');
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
    if (!keepEnabled) {
        _wakeState = 'off';
    } else if (_wakeEnabled && _wakeState !== 'denied') {
        _wakeState = 'paused';
    }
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
        if (cmd) {
            void openMiniChubby({ origin: 'voice', command: cmd });
        } else {
            void openMiniChubby({ origin: 'voice', autoListen: true });
        }
    };

    if (isFinal) {
        fire(parsed.command);
        return true;
    }

    const delay = parsed.command ? 650 : 450;
    _wakeInterimTimer = setTimeout(() => {
        _wakeInterimTimer = null;
        if (performance.now() >= _wakeCooldownUntil) {
            fire(parsed.command);
        }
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
                if (txt && handleWakeTranscript(txt, { isFinal: Boolean(res.isFinal) })) {
                    break;
                }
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

    if (isOfflineNow()) {
        setMood('offline', 'offline · exact mode only');
    } else if (!_activeResult) {
        setMood('idle', '');
    }

    _miniFocusTimer = setTimeout(() => {
        _miniFocusTimer = null;
        if (_isMiniOpen && miniInput && opts.origin !== 'touch' && opts.origin !== 'voice') {
            try { miniInput.focus(); } catch (_) {}
        }
    }, 100);

    return true;
}

export function closeMiniChubby(opts = {}) {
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
        }, 240);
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
    if (!_isOpen) return false;
    if (opts.tab) {
        switchChubbyTab(opts.tab);
    } else if (opts.preserveResult) {
        switchChubbyTab('ask');
    }
    renderLenses();
    const snapshot = await buildDataSnapshot();
    if (!_isOpen) return false;
    renderSuggestions(snapshot);
    if (opts.preserveResult) renderActiveResult();
    syncPromptHasText();

    if (opts.origin === 'touch') {
        _ferro.pokeAt = performance.now() / 1000;
    }

    if (isOfflineNow()) {
        setMood('offline', 'offline · exact mode only');
    } else if (!_activeResult) {
        setMood('idle', '');
    }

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
    }, 280);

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

    // ── Capture-phase TouchEvents (primary for iPad / Android / mobile) ──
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

    // ── Capture-phase PointerEvents fallback (Windows touchscreens / multi-touch pointers) ──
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

    window.addEventListener('jmax:wipe', () => {
        _history = [];
        _historyLoaded = true;
        _noticeAck = false;
        _activeResult = null;
        _prevFilters = null;
        _workingSet = null;
        _expandedPracticeId = null;
        AppState.chubbyPractices = [];
        updateLogCountBadge();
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
    switchTab: switchChubbyTab,
    isOpen: () => _isOpen,
    isBlocked: isChubbyBlocked,
    getBlockReason,
    ask: runAskPrompt,
    getHistory: async () => { await loadHistory(); return [..._history]; },
    setMood,
    poke: () => { _ferro.pokeAt = performance.now() / 1000; },
};

if (typeof window !== 'undefined') {
    window.Chubby = Chubby;
    installGlobalTriggers();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { ensureMounted(); }, { once: true });
    } else {
        ensureMounted();
    }
}
