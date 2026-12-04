/**
 * heartbeat.js — KLSR Aizawa Toroidal Flux Engine & 30h Leaky Reservoir
 *
 * Psychological survival engine for JEEMaxxing:
 *   - Exclusively renders the Aizawa Toroidal Flux Manifold (WebGL2 HDR + 2D fallback)
 *   - 18.0h waking reservoir draining -1.0h per waking hour (-16.0h/day; 00:00–08:00 sleep freeze)
 *   - Decay freezes during 00:00–08:00 local sleep hours AND while locked into an active Pact / study session
 *   - Circadian multiplier: ×1.20 before 14:00 (up to 70% floor), ×1.00 14:00–17:00, ×0.70 after 17:00, ×0.50 00:30–05:00
 *   - Speed, Luminescence, Persistence, and Spread (0.50 max, reverse collapse)
 *     each measure a distinct clinical pillar
 *   - Continuous 5-stage RGB light spectrum (Xenon -> Ion -> UV -> Amber -> Crimson)
 *   - Boot sequence ignites at 100% Peak State then drains to true real-time vitals over 2.5s
 *   - Flatline at 0.0h triggers an unskippable Death Sequence and scorched-earth data wipe
 */

import {
    AppState,
    solved,
    studySecs,
    getDailyHistory,
    idbGet,
    idbSet,
    todayLocalKey,
    DAY_ROLLOVER_HOUR,
    normSubjKeyStrict,
    getEloBand,
    getDueStatus,
    isDegradedBoot,
    wipeAllAppData,
} from './storage.js';
import { HeartbeatAudio } from './heartbeat-audio.js';
import { ProgressChronicle, buildChronicleTimeline } from './progress-chronicle.js';

// ── Constants ───────────────────────────────────────────────────────────────
export const MAX_RESERVOIR_HOURS = 18.0;
export const LEGACY_MAX_RESERVOIR_HOURS = 30.0; // Grandfather existing pre-overhaul balances >18h without chopping
export const SLEEP_FREEZE_START_HOUR = 0;       // 00:00 local
export const SLEEP_FREEZE_END_HOUR = 8;         // 08:00 local (8h sleep freeze -> 16.0h waking drain/day)
export const DAILY_UNIT_TARGET = 20.0;          // starting bedrock per subject (60.0u/day total)
export const DAILY_UNIT_CAP = 26.0;             // starting overflow ceiling (1.3x floor)
export const SUBJECT_TARGET_HOURS = 3.0;        // break-even hours paid at 100% of each subject's floor (+9.0h total)
export const HOURS_PER_UNIT = SUBJECT_TARGET_HOURS / DAILY_UNIT_TARGET; // 0.15h/u at 20u floor
export const OVERFLOW_CAP_RATIO = 1.3;          // 1.3x subject floor = +3.9h max per subject (+11.7h total)
export const LEASH_EPOCH_DAYS = 7;              // 7-day rolling calibration window
export const LEASH_MIN_FLOOR = DAILY_UNIT_TARGET; // 20.0u bedrock per subject (strictly one-way upward)
export const LEASH_MAX_FLOOR = 40.0;            // hard per-subject ceiling (120.0u/day total)
export const LEASH_TIGHTEN_THRESHOLD = 1.05;    // tighten if 7d trimmed avg >= 1.05x current floor
export const LEASH_STEP_BLEND = 0.50;           // move 50% of surplus above current floor
export const LEASH_MAX_STEP_RATIO = 1.08;       // cap per-epoch jump at +8%
export const DAILY_PACT_TARGET_MINS = 240;      // 4h/day deep Pact standard
export const DAILY_PACT_CAP_MINS = 280;         // overflow ceiling (+4.67h raw)
export const PACT_TARGET_HOURS = 4.0;           // +4.0h for 240m Pact (+1.0h per Pact hour)
export const HOURS_PER_PACT_MIN = PACT_TARGET_HOURS / DAILY_PACT_TARGET_MINS;
export const MORNING_BONUS_START_HOUR = 5;      // 05:00 local
export const MORNING_BONUS_END_HOUR = 14;       // 14:00 local
export const MORNING_BONUS_FLOOR_RATIO = 0.70;  // x1.20 applies up to 70% of each subject's floor
export const MORNING_MULTIPLIER = 1.20;
export const EVENING_DRAG_START_HOUR = 17;      // 17:00 local
export const EVENING_MULTIPLIER = 0.70;         // x0.70 on fresh solves after 17:00
export const LATE_NIGHT_START_MIN = 30;         // 00:30 local
export const LATE_NIGHT_END_HOUR = 5;           // 05:00 local
export const LATE_NIGHT_MULTIPLIER = 0.50;      // x0.50 during 00:30–05:00 to block freeze-farming
export const FREEZE_IDLE_LIMIT_MS = 35 * 60 * 1000;     // 35m max without solve/interaction
export const STOPWATCH_MAX_FREEZE_MS = 3 * 3600 * 1000; // 3h continuous freeze cap
export const INCUBATE_MIN_ACTIVE_SECS = 420;            // 7m active visible time before incubate-skip pays advance
export const INCUBATE_ADVANCE_RATIO = 0.40;             // 40% advance (strictly below Dissection's 70%)
export const INCUBATE_DAILY_CAP = 3;                    // max 3 credited incubations per subject per day
export const INCUBATE_GLOBAL_DAILY_CAP = 4;             // max 4 credited incubations per day across all subjects
export const INCUBATE_COOLDOWN_MS = 18 * 60 * 60 * 1000; // 18h overnight incubation window
export const INTEGRITY_BONUS_HOURS = 1.0;               // one-time transition token for existing students
export const GRANT_5H_BONUS_HOURS = 5.0;                // one-time +5.0h bonus token for all users
export const MESOCYCLE_LIVE_DAYS = 21;                  // 3 weeks live permadeath
export const MESOCYCLE_DELOAD_DAYS = 7;                 // 1 week deload recovery
export const MESOCYCLE_LENGTH_DAYS = 28;                // 28-day 3:1 periodized cycle
export const MESOCYCLE_DELOAD_LAUNCH_ID = 'deload-launch-v1'; // One-time rollout: start all users on Deload Day 1
export const DELOAD_VOLUME_RATIO = 0.70;                // 70% daily targets during Week 4 deload
export const DELOAD_RESERVOIR_FLOOR_HOURS = 4.0;        // permadeath floor during Week 4 deload
export const SLEEP_SEAL_DURATION_MS = 8 * 3600 * 1000;  // 8.0h floating sleep freeze
export const SLEEP_NIGHT_ROLLOVER_HOUR = 16;            // 16:00 local sleep-night boundary
export const EASY_BUDGET_FULL = { physics: 5.0, chemistry: 8.0, maths: 5.0 };
export const EASY_BUDGET_HARD_CAP = { physics: 6.5, chemistry: 10.0, maths: 6.5 };
export const EASY_OVER_UNIT = { physics: 0.20, chemistry: 0.25, maths: 0.20 };
export const VELOCITY_WINDOW_MS = 10 * 60 * 1000;       // 10m rolling anti-blitz window
export const VELOCITY_MAX_SOLVES = { physics: 6, chemistry: 14, maths: 6 };
export const VELOCITY_THROTTLE_MULT = 0.35;
export const SPRAY_WINDOW_MS = 10 * 60 * 1000;          // 10m rolling fast-wrong window
export const SPRAY_FAST_WRONG_SECS = 15;                // <15s wrong counts toward MCQ spray lock
export const SPRAY_THRESHOLD = 4;                       // 4 fast wrongs arm a 10m spray lock
export const SPRAY_LOCK_MS = 10 * 60 * 1000;
export const SPRAY_LOCK_MULT = 0.25;
export const CONTENT_HASH_TTL_MS = 7 * 24 * 3600 * 1000; // 7-day delete+reimport content dedupe
export const MANUAL_VAULT_MATURE_MS = 12 * 3600 * 1000;  // 12h maturation for manual Vault inserts
export const UNCALIBRATED_SUBSTANTIVE_WEIGHT = 0.75;
export const UNCALIBRATED_LOW_WEIGHT = 0.60;

const STORAGE_KEY = 'jeemax_heartbeat_v1';
const HB_SYNC_CHANNEL = 'jmax-hb-sync';
const MIN_VALID_EPOCH_MS = 1704067200000; // 2024-01-01T00:00:00Z
const MAX_SINGLE_JUMP_MS = 365 * 24 * 3600 * 1000; // 1 year sanity ceiling
const SUBJECTS = ['physics', 'chemistry', 'maths'];
const BOOT_HOLD_MS = 900;
const BOOT_DRAIN_MS = 1600;
const BOOT_TOTAL_MS = BOOT_HOLD_MS + BOOT_DRAIN_MS;

const SPECTRUM_STOPS = [
    { r: 0.00, name: 'ARTERIAL CRIMSON', core: [1.0, 0.38, 0.38],  edge: [0.88, 0.03, 0.06], accent: [1.0, 0.12, 0.16], css: '#ff2b3d' },
    { r: 0.10, name: 'AMBER ARC',        core: [1.0, 0.96, 0.88],  edge: [1.0, 0.54, 0.16],  accent: [1.0, 0.78, 0.36], css: '#ff9436' },
    { r: 0.27, name: 'UV LASER',         core: [0.99, 0.95, 1.0],  edge: [0.64, 0.32, 1.0],  accent: [0.34, 0.86, 1.0], css: '#a864ff' },
    { r: 0.53, name: 'ION SILVER',       core: [0.97, 0.98, 1.0],  edge: [0.46, 0.56, 0.98], accent: [0.72, 0.62, 1.0], css: '#86a2ff' },
    { r: 0.80, name: 'XENON WHITE',      core: [1.0, 0.995, 0.985], edge: [0.34, 0.72, 1.0], accent: [0.66, 0.88, 1.0], css: '#bce4ff' },
    { r: 1.00, name: 'XENON WHITE',      core: [1.0, 0.995, 0.985], edge: [0.34, 0.72, 1.0], accent: [0.66, 0.88, 1.0], css: '#e6f4ff' },
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round2 = (v) => Math.round(v * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;
const lerp = (a, b, t) => a + (b - a) * t;
const lerpVec3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function _safeTodayKey(nowMs) {
    const d = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
    try { return todayLocalKey(d); } catch (_) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
}

function _parseDateKey(key) {
    if (typeof key !== 'string') return null;
    const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

function _formatDateKey(dt) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function _addCalendarDays(dateKey, deltaDays) {
    const dt = _parseDateKey(dateKey);
    if (!dt) return dateKey;
    dt.setDate(dt.getDate() + deltaDays);
    return _formatDateKey(dt);
}

function _daysBetweenKeys(fromKey, toKey) {
    const a = _parseDateKey(fromKey);
    const b = _parseDateKey(toKey);
    if (!a || !b) return 0;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function _normalizeFloorVal(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return LEASH_MIN_FLOOR;
    const snapped = Math.round(n * 2) / 2;
    return clamp(snapped, LEASH_MIN_FLOOR, LEASH_MAX_FLOOR);
}

function _freshLeashState() {
    return {
        epoch: 1,
        floors: { physics: LEASH_MIN_FLOOR, chemistry: LEASH_MIN_FLOOR, maths: LEASH_MIN_FLOOR },
        pendingDays: [],
        history: [],
        lastCalibration: null,
    };
}

function _normalizeDayRecord(rec) {
    if (!rec || typeof rec !== 'object' || typeof rec.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) {
        return null;
    }
    const u = rec.units && typeof rec.units === 'object' ? rec.units : {};
    const f = rec.floors && typeof rec.floors === 'object' ? rec.floors : {};
    return {
        date: rec.date,
        units: {
            physics: round2(Math.max(0, Number(u.physics) || 0)),
            chemistry: round2(Math.max(0, Number(u.chemistry) || 0)),
            maths: round2(Math.max(0, Number(u.maths) || 0)),
        },
        pactMins: round2(Math.max(0, Number(rec.pactMins) || 0)),
        floors: {
            physics: _normalizeFloorVal(f.physics),
            chemistry: _normalizeFloorVal(f.chemistry),
            maths: _normalizeFloorVal(f.maths),
        },
    };
}

function _mergeDayArrays(arrA, arrB, limit) {
    const byDate = new Map();
    for (const src of [arrA, arrB]) {
        if (!Array.isArray(src)) continue;
        for (const raw of src) {
            const norm = _normalizeDayRecord(raw);
            if (!norm) continue;
            const prev = byDate.get(norm.date);
            if (!prev) {
                byDate.set(norm.date, norm);
            } else {
                byDate.set(norm.date, {
                    date: norm.date,
                    units: {
                        physics: Math.max(prev.units.physics, norm.units.physics),
                        chemistry: Math.max(prev.units.chemistry, norm.units.chemistry),
                        maths: Math.max(prev.units.maths, norm.units.maths),
                    },
                    pactMins: Math.max(prev.pactMins, norm.pactMins),
                    floors: {
                        physics: Math.max(prev.floors.physics, norm.floors.physics),
                        chemistry: Math.max(prev.floors.chemistry, norm.floors.chemistry),
                        maths: Math.max(prev.floors.maths, norm.floors.maths),
                    },
                });
            }
        }
    }
    const sorted = Array.from(byDate.values()).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
    return limit > 0 ? sorted.slice(-limit) : sorted;
}

function _normalizeCalibration(cal) {
    if (!cal || typeof cal !== 'object' || typeof cal.date !== 'string') return null;
    const prevFloors = {};
    const nextFloors = {};
    const trimmedAvgs = {};
    for (const s of SUBJECTS) {
        prevFloors[s] = _normalizeFloorVal(cal.prevFloors && cal.prevFloors[s]);
        nextFloors[s] = Math.max(prevFloors[s], _normalizeFloorVal(cal.nextFloors && cal.nextFloors[s]));
        trimmedAvgs[s] = round2(Math.max(0, Number(cal.trimmedAvgs && cal.trimmedAvgs[s]) || 0));
    }
    const tightened = SUBJECTS.filter(s => nextFloors[s] > prevFloors[s]);
    return {
        epoch: Math.max(2, Math.floor(Number(cal.epoch) || 2)),
        date: cal.date,
        prevFloors,
        nextFloors,
        trimmedAvgs,
        tightened,
    };
}

function _freshDaily(dateKey) {
    return {
        date: dateKey || _safeTodayKey(),
        units: { physics: 0, chemistry: 0, maths: 0 },
        effectiveUnits: { physics: 0, chemistry: 0, maths: 0 },
        morningRawUnits: { physics: 0, chemistry: 0, maths: 0 },
        incubatedCount: { physics: 0, chemistry: 0, maths: 0 },
        easyUnits: { physics: 0, chemistry: 0, maths: 0 },
        recentSolveTs: { physics: [], chemistry: [], maths: [] },
        recentFastWrongTs: [],
        sprayLockUntil: 0,
        pactMins: 0,
        creditedIds: [],
        creditedPactHours: 0,
        creditedSubjHours: { physics: 0, chemistry: 0, maths: 0 },
    };
}

function _freshHeartbeatState(now = Date.now(), opts = {}) {
    const todayKey = _safeTodayKey(now);
    const startLive = Boolean(opts && opts.startInLiveFire);
    return {
        version: 1,
        reservoirHours: MAX_RESERVOIR_HOURS,
        lastTickAt: now,
        highWaterMark: now,
        seededAt: now,
        lastParity: 1.0,
        flatlined: false,
        integrityTokenRedeemed: false,
        integrityTokenRedeemedAt: null,
        integrityNoticeSeen: false,
        bonus5hTokenRedeemed: false,
        bonus5hTokenRedeemedAt: null,
        bonus5hNoticeSeen: false,
        recentContentHashes: [],
        daily: _freshDaily(todayKey),
        leash: _freshLeashState(),
        mesocycle: {
            anchorDate: startLive ? todayKey : _addCalendarDays(todayKey, -MESOCYCLE_LIVE_DAYS),
            resumedCycle: 1,
            rolloutId: MESOCYCLE_DELOAD_LAUNCH_ID,
            rolloutAt: now,
        },
        sleep: {
            mode: 'auto',
            flexSinceNight: null,
            active: false,
            startedAt: null,
            endsAt: null,
            activeNightKey: null,
            seals: [],
        },
    };
}

// ── Module State ────────────────────────────────────────────────────────────
let _hb = _freshHeartbeatState();
let _initialized = false;
let _hadPersistedRecordOnBoot = false;
let _clockTimer = null;
let _bootTimer = null;
let _integrityBootTimer = null;
let _bootStartedAt = 0;
let _pulseBoost = 0;
let _pendingShockwave = false;
let _flatlineActive = false;
let _flatlineWipeDone = false;
let _flatlineStartedAt = 0;
let _voidEngine = null;
let _renderingPaused = false;
let _vitalsOpen = false;
let _navMenuOpen = false;
let _sleepMenuOpen = false;
let _chronicleOpen = false;
let _chaptersPortalOpen = false;
let _chaptersPortalSettled = false;
let _chaptersPauseTimer = null;
let _lastActivityAt = Date.now();
let _freezeStartedAt = null;
let _hbStorageDegraded = false;
let _flatlinePromise = null;
let _hbChannel = null;
let _lastLivePerfMs = null;
let _lastLiveWallMs = null;
let _lastVitalsPfpSrc = null;
let _lastVitalsRingPct = null;
let _lastVitalsRingColor = null;
let _paceProfileCache = { key: null, builtAt: 0, data: null };
let _lastMortHudKey = null;
let _lastPrescKey = null;
let _baseDocumentTitle = null;

function _invalidatePaceProfileCache() {
    _paceProfileCache = { key: null, builtAt: 0, data: null };
}
const _hbTabId = (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : 'hb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

// ── Persistence & Multi-Tab Reconciliation ──────────────────────────────────
function _saveState(opts = {}) {
    if (_hbStorageDegraded || isDegradedBoot()) return;
    if (typeof window !== 'undefined' && window.__jmaxBackupRestoring) return;
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(_hb));
        }
    } catch (_) {}
    try {
        if (typeof indexedDB !== 'undefined') {
            idbSet(STORAGE_KEY, _hb).catch(() => {});
        }
    } catch (_) {}
    if (!opts.silentBroadcast) {
        try {
            if (typeof BroadcastChannel !== 'undefined') {
                if (!_hbChannel) _hbChannel = new BroadcastChannel(HB_SYNC_CHANNEL);
                _hbChannel.postMessage({ type: 'hb-update', tabId: _hbTabId, state: _hb });
            }
        } catch (_) {}
    }
}

function _isValidEpoch(v) {
    const n = Number(v);
    return Number.isFinite(n) && n >= MIN_VALID_EPOCH_MS;
}

function _normalizeTsList(arr, cutoffMs, maxLen) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const v of arr) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0 && (!cutoffMs || n >= cutoffMs)) out.push(n);
    }
    out.sort((x, y) => x - y);
    return maxLen > 0 ? out.slice(-maxLen) : out;
}

function _mergeTsLists(arrA, arrB, cutoffMs, maxLen) {
    const set = new Set([
        ..._normalizeTsList(arrA, cutoffMs, 0),
        ..._normalizeTsList(arrB, cutoffMs, 0),
    ]);
    const sorted = Array.from(set).sort((x, y) => x - y);
    return maxLen > 0 ? sorted.slice(-maxLen) : sorted;
}

function _normalizeContentHashes(arr, now = Date.now()) {
    if (!Array.isArray(arr)) return [];
    const cutoff = now - CONTENT_HASH_TTL_MS;
    const byHash = new Map();
    for (const item of arr) {
        if (!item || typeof item !== 'object' || typeof item.h !== 'string' || !item.h) continue;
        const ts = Number(item.ts);
        if (!Number.isFinite(ts) || ts < cutoff) continue;
        const prev = byHash.get(item.h) || 0;
        if (ts > prev) byHash.set(item.h, ts);
    }
    return Array.from(byHash.entries())
        .map(([h, ts]) => ({ h, ts }))
        .sort((x, y) => x.ts - y.ts)
        .slice(-600);
}

function _mergeContentHashes(arrA, arrB, now = Date.now()) {
    return _normalizeContentHashes([...(Array.isArray(arrA) ? arrA : []), ...(Array.isArray(arrB) ? arrB : [])], now);
}

function _sleepNightKey(nowMs = Date.now()) {
    const base = Number.isFinite(nowMs) ? nowMs : Date.now();
    return _formatDateKey(new Date(base - SLEEP_NIGHT_ROLLOVER_HOUR * 3600000));
}

function _isValidDateKey(k) {
    return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
}

function _normalizeSleepSeals(arr) {
    if (!Array.isArray(arr)) return [];
    const byNight = new Map();
    for (const raw of arr) {
        if (!raw || typeof raw !== 'object' || !_isValidDateKey(raw.nightKey)) continue;
        const start = Number(raw.start);
        const end = Number(raw.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
        const clampedEnd = Math.min(end, start + SLEEP_SEAL_DURATION_MS);
        const prev = byNight.get(raw.nightKey);
        if (!prev) {
            byNight.set(raw.nightKey, { nightKey: raw.nightKey, start, end: clampedEnd });
        } else {
            const sMin = Math.min(prev.start, start);
            const eMax = Math.min(sMin + SLEEP_SEAL_DURATION_MS, Math.max(prev.end, clampedEnd));
            byNight.set(raw.nightKey, { nightKey: raw.nightKey, start: sMin, end: eMax });
        }
    }
    return Array.from(byNight.values())
        .sort((a, b) => (a.nightKey < b.nightKey ? -1 : a.nightKey > b.nightKey ? 1 : 0))
        .slice(-14);
}

function _normalizeSleepState(rawSleep, now = Date.now()) {
    const src = rawSleep && typeof rawSleep === 'object' ? rawSleep : {};
    const mode = src.mode === 'flex' ? 'flex' : 'auto';
    const flexSinceNight = _isValidDateKey(src.flexSinceNight) ? src.flexSinceNight : null;
    let seals = _normalizeSleepSeals(src.seals);
    let active = Boolean(src.active);
    let startedAt = Number.isFinite(Number(src.startedAt)) ? Number(src.startedAt) : null;
    let endsAt = Number.isFinite(Number(src.endsAt)) ? Number(src.endsAt) : null;
    let activeNightKey = _isValidDateKey(src.activeNightKey) ? src.activeNightKey : null;
    if (active && (!startedAt || !endsAt || endsAt <= startedAt)) {
        active = false;
        startedAt = null;
        endsAt = null;
        activeNightKey = null;
    }
    if (active && endsAt <= now) {
        if (activeNightKey && startedAt) {
            seals = _normalizeSleepSeals([...seals, { nightKey: activeNightKey, start: startedAt, end: endsAt }]);
        }
        active = false;
        startedAt = null;
        endsAt = null;
        activeNightKey = null;
    }
    return { mode, flexSinceNight, active, startedAt, endsAt, activeNightKey, seals };
}

function _normalizeMesocycleState(rawMeso, seededAt, now) {
    const effNow = Number.isFinite(now) ? now : Date.now();
    const todayKey = _safeTodayKey(effNow);
    const hasLaunchRollout = Boolean(
        rawMeso &&
        typeof rawMeso === 'object' &&
        rawMeso.rolloutId === MESOCYCLE_DELOAD_LAUNCH_ID &&
        _isValidDateKey(rawMeso.anchorDate)
    );
    if (!hasLaunchRollout) {
        return {
            anchorDate: _addCalendarDays(todayKey, -MESOCYCLE_LIVE_DAYS),
            resumedCycle: 1,
            rolloutId: MESOCYCLE_DELOAD_LAUNCH_ID,
            rolloutAt: effNow,
            _migratedNow: true,
        };
    }
    const anchor = rawMeso.anchorDate;
    const elapsedDays = Math.max(0, _daysBetweenKeys(anchor, todayKey));
    const cycleNumber = Math.floor(elapsedDays / MESOCYCLE_LENGTH_DAYS) + 1;
    const dayInCycle = (elapsedDays % MESOCYCLE_LENGTH_DAYS) + 1;
    let resumedCycle;
    if (rawMeso.resumedCycle !== undefined && rawMeso.resumedCycle !== null && Number.isFinite(Number(rawMeso.resumedCycle))) {
        resumedCycle = Math.max(1, Math.floor(Number(rawMeso.resumedCycle)));
    } else {
        resumedCycle = (cycleNumber > 1 && dayInCycle === 1) ? (cycleNumber - 1) : cycleNumber;
    }
    return {
        anchorDate: anchor,
        resumedCycle,
        rolloutId: MESOCYCLE_DELOAD_LAUNCH_ID,
        rolloutAt: _isValidEpoch(rawMeso.rolloutAt) ? Number(rawMeso.rolloutAt) : effNow,
    };
}

function _normalizeLoadedState(raw, now = Date.now()) {
    const base = _freshHeartbeatState(now);
    if (!raw || typeof raw !== 'object') return base;
    const d = raw.daily && typeof raw.daily === 'object' ? raw.daily : {};
    const normUnits = {
        physics: Math.max(0, Number(d.units && d.units.physics) || 0),
        chemistry: Math.max(0, Number(d.units && d.units.chemistry) || 0),
        maths: Math.max(0, Number(d.units && d.units.maths) || 0),
    };
    const hasEff = d.effectiveUnits && typeof d.effectiveUnits === 'object';
    const normEffUnits = {
        physics: hasEff ? Math.max(0, Number(d.effectiveUnits.physics) || 0) : normUnits.physics,
        chemistry: hasEff ? Math.max(0, Number(d.effectiveUnits.chemistry) || 0) : normUnits.chemistry,
        maths: hasEff ? Math.max(0, Number(d.effectiveUnits.maths) || 0) : normUnits.maths,
    };
    const normMorningRaw = {
        physics: Math.max(0, Number(d.morningRawUnits && d.morningRawUnits.physics) || 0),
        chemistry: Math.max(0, Number(d.morningRawUnits && d.morningRawUnits.chemistry) || 0),
        maths: Math.max(0, Number(d.morningRawUnits && d.morningRawUnits.maths) || 0),
    };
    const normIncubated = {
        physics: Math.max(0, Math.floor(Number(d.incubatedCount && d.incubatedCount.physics) || 0)),
        chemistry: Math.max(0, Math.floor(Number(d.incubatedCount && d.incubatedCount.chemistry) || 0)),
        maths: Math.max(0, Math.floor(Number(d.incubatedCount && d.incubatedCount.maths) || 0)),
    };
    const normEasyUnits = {
        physics: round2(Math.max(0, Number(d.easyUnits && d.easyUnits.physics) || 0)),
        chemistry: round2(Math.max(0, Number(d.easyUnits && d.easyUnits.chemistry) || 0)),
        maths: round2(Math.max(0, Number(d.easyUnits && d.easyUnits.maths) || 0)),
    };
    const velCut = now - VELOCITY_WINDOW_MS;
    const normRecentSolveTs = {
        physics: _normalizeTsList(d.recentSolveTs && d.recentSolveTs.physics, velCut, 40),
        chemistry: _normalizeTsList(d.recentSolveTs && d.recentSolveTs.chemistry, velCut, 40),
        maths: _normalizeTsList(d.recentSolveTs && d.recentSolveTs.maths, velCut, 40),
    };
    const normFastWrongTs = _normalizeTsList(d.recentFastWrongTs, now - SPRAY_WINDOW_MS, 30);
    const normSubjHrs = {
        physics: Math.max(0, Number(d.creditedSubjHours && d.creditedSubjHours.physics) || 0),
        chemistry: Math.max(0, Number(d.creditedSubjHours && d.creditedSubjHours.chemistry) || 0),
        maths: Math.max(0, Number(d.creditedSubjHours && d.creditedSubjHours.maths) || 0),
    };
    // Guard against corrupt NaN / "" / non-finite reservoirHours turning into 0 and falsely wiping.
    // Allow legacy balances up to LEGACY_MAX_RESERVOIR_HOURS so existing users never lose hours on upgrade.
    const rawHrs = raw.reservoirHours;
    const parsedHrs = (rawHrs === null || rawHrs === undefined || rawHrs === '') ? NaN : Number(rawHrs);
    const safeHrs = Number.isFinite(parsedHrs) ? clamp(parsedHrs, 0, LEGACY_MAX_RESERVOIR_HOURS) : MAX_RESERVOIR_HOURS;
    const rawParity = raw.lastParity;
    const parsedParity = (rawParity === null || rawParity === undefined || rawParity === '') ? NaN : Number(rawParity);
    const safeParity = Number.isFinite(parsedParity) ? clamp(parsedParity, 0, 1) : 1.0;

    const lRaw = raw.leash && typeof raw.leash === 'object' ? raw.leash : {};
    const leash = {
        epoch: Math.max(1, Math.floor(Number(lRaw.epoch) || 1)),
        floors: {
            physics: _normalizeFloorVal(lRaw.floors && lRaw.floors.physics),
            chemistry: _normalizeFloorVal(lRaw.floors && lRaw.floors.chemistry),
            maths: _normalizeFloorVal(lRaw.floors && lRaw.floors.maths),
        },
        pendingDays: _mergeDayArrays(lRaw.pendingDays, [], 0),
        history: _mergeDayArrays(lRaw.history, [], 28),
        lastCalibration: _normalizeCalibration(lRaw.lastCalibration),
    };

    const seededAt = _isValidEpoch(raw.seededAt) ? Number(raw.seededAt) : now;
    const normMeso = _normalizeMesocycleState(raw.mesocycle, seededAt, now);
    const migratedToDeload = Boolean(normMeso._migratedNow);
    const mesocycle = {
        anchorDate: normMeso.anchorDate,
        resumedCycle: normMeso.resumedCycle,
        rolloutId: normMeso.rolloutId,
        rolloutAt: normMeso.rolloutAt,
    };
    const isFlatlined = Boolean(raw.flatlined) && safeHrs <= 0;
    let safeLastTick = _isValidEpoch(raw.lastTickAt) ? Number(raw.lastTickAt) : now;
    let safeHwm = _isValidEpoch(raw.highWaterMark) ? Number(raw.highWaterMark) : now;
    if (migratedToDeload && !isFlatlined) {
        safeLastTick = Math.max(safeLastTick, now);
        safeHwm = Math.max(safeHwm, now);
    }

    return {
        version: 1,
        reservoirHours: safeHrs,
        lastTickAt: safeLastTick,
        highWaterMark: safeHwm,
        seededAt,
        lastParity: safeParity,
        flatlined: isFlatlined,
        integrityTokenRedeemed: Boolean(raw.integrityTokenRedeemed),
        integrityTokenRedeemedAt: _isValidEpoch(raw.integrityTokenRedeemedAt) ? Number(raw.integrityTokenRedeemedAt) : null,
        integrityNoticeSeen: Boolean(raw.integrityNoticeSeen),
        bonus5hTokenRedeemed: Boolean(raw.bonus5hTokenRedeemed),
        bonus5hTokenRedeemedAt: _isValidEpoch(raw.bonus5hTokenRedeemedAt) ? Number(raw.bonus5hTokenRedeemedAt) : null,
        bonus5hNoticeSeen: Boolean(raw.bonus5hNoticeSeen),
        recentContentHashes: _normalizeContentHashes(raw.recentContentHashes, now),
        daily: {
            date: typeof d.date === 'string' && d.date ? d.date : _safeTodayKey(now),
            units: normUnits,
            effectiveUnits: normEffUnits,
            morningRawUnits: normMorningRaw,
            incubatedCount: normIncubated,
            easyUnits: normEasyUnits,
            recentSolveTs: normRecentSolveTs,
            recentFastWrongTs: normFastWrongTs,
            sprayLockUntil: Math.max(0, Number(d.sprayLockUntil) || 0),
            pactMins: Math.max(0, Number(d.pactMins) || 0),
            creditedIds: Array.isArray(d.creditedIds) ? d.creditedIds.slice(-1500).map(String) : [],
            creditedPactHours: Math.max(0, Number(d.creditedPactHours) || 0),
            creditedSubjHours: normSubjHrs,
        },
        leash,
        mesocycle,
        sleep: _normalizeSleepState(raw.sleep, now),
    };
}

function _dailyProgressScore(d) {
    if (!d || typeof d !== 'object') return 0;
    const u = d.units || {};
    return (Number(u.physics) || 0) + (Number(u.chemistry) || 0) + (Number(u.maths) || 0) + (Number(d.pactMins) || 0) * 0.1;
}

function _mergeHeartbeatRecords(localRaw, remoteRaw, now = Date.now()) {
    const a = _normalizeLoadedState(localRaw, now);
    const b = _normalizeLoadedState(remoteRaw, now);

    // Newer life (e.g. sibling tab clicked BEGIN FROM ZERO after flatline) always wins cleanly.
    if (b.seededAt > a.seededAt + 500) return b;
    if (a.seededAt > b.seededAt + 500) return a;

    // Within the same life, if one side is genuinely flatlined at a newer-or-equal clock, flatline wins.
    if (a.flatlined || b.flatlined) {
        if (a.flatlined && !b.flatlined && b.highWaterMark > a.highWaterMark + 2000 && b.reservoirHours > 0) return b;
        if (b.flatlined && !a.flatlined && a.highWaterMark > b.highWaterMark + 2000 && a.reservoirHours > 0) return a;
        return a.flatlined ? a : b;
    }

    // Merge daily buckets upward so sibling solves/Pact blocks are never lost.
    let daily;
    if (b.daily.date > a.daily.date) {
        daily = b.daily;
    } else if (a.daily.date > b.daily.date) {
        daily = a.daily;
    } else {
        const ids = Array.from(new Set([...a.daily.creditedIds, ...b.daily.creditedIds])).slice(-1500);
        daily = {
            date: a.daily.date,
            units: {
                physics: Math.max(a.daily.units.physics, b.daily.units.physics),
                chemistry: Math.max(a.daily.units.chemistry, b.daily.units.chemistry),
                maths: Math.max(a.daily.units.maths, b.daily.units.maths),
            },
            effectiveUnits: {
                physics: Math.max(a.daily.effectiveUnits.physics, b.daily.effectiveUnits.physics),
                chemistry: Math.max(a.daily.effectiveUnits.chemistry, b.daily.effectiveUnits.chemistry),
                maths: Math.max(a.daily.effectiveUnits.maths, b.daily.effectiveUnits.maths),
            },
            morningRawUnits: {
                physics: Math.max(a.daily.morningRawUnits.physics, b.daily.morningRawUnits.physics),
                chemistry: Math.max(a.daily.morningRawUnits.chemistry, b.daily.morningRawUnits.chemistry),
                maths: Math.max(a.daily.morningRawUnits.maths, b.daily.morningRawUnits.maths),
            },
            incubatedCount: {
                physics: Math.max((a.daily.incubatedCount && a.daily.incubatedCount.physics) || 0, (b.daily.incubatedCount && b.daily.incubatedCount.physics) || 0),
                chemistry: Math.max((a.daily.incubatedCount && a.daily.incubatedCount.chemistry) || 0, (b.daily.incubatedCount && b.daily.incubatedCount.chemistry) || 0),
                maths: Math.max((a.daily.incubatedCount && a.daily.incubatedCount.maths) || 0, (b.daily.incubatedCount && b.daily.incubatedCount.maths) || 0),
            },
            easyUnits: {
                physics: Math.max((a.daily.easyUnits && a.daily.easyUnits.physics) || 0, (b.daily.easyUnits && b.daily.easyUnits.physics) || 0),
                chemistry: Math.max((a.daily.easyUnits && a.daily.easyUnits.chemistry) || 0, (b.daily.easyUnits && b.daily.easyUnits.chemistry) || 0),
                maths: Math.max((a.daily.easyUnits && a.daily.easyUnits.maths) || 0, (b.daily.easyUnits && b.daily.easyUnits.maths) || 0),
            },
            recentSolveTs: {
                physics: _mergeTsLists(a.daily.recentSolveTs && a.daily.recentSolveTs.physics, b.daily.recentSolveTs && b.daily.recentSolveTs.physics, now - VELOCITY_WINDOW_MS, 40),
                chemistry: _mergeTsLists(a.daily.recentSolveTs && a.daily.recentSolveTs.chemistry, b.daily.recentSolveTs && b.daily.recentSolveTs.chemistry, now - VELOCITY_WINDOW_MS, 40),
                maths: _mergeTsLists(a.daily.recentSolveTs && a.daily.recentSolveTs.maths, b.daily.recentSolveTs && b.daily.recentSolveTs.maths, now - VELOCITY_WINDOW_MS, 40),
            },
            recentFastWrongTs: _mergeTsLists(a.daily.recentFastWrongTs, b.daily.recentFastWrongTs, now - SPRAY_WINDOW_MS, 30),
            sprayLockUntil: Math.max(a.daily.sprayLockUntil || 0, b.daily.sprayLockUntil || 0),
            pactMins: Math.max(a.daily.pactMins, b.daily.pactMins),
            creditedIds: ids,
            creditedPactHours: Math.max(a.daily.creditedPactHours, b.daily.creditedPactHours),
            creditedSubjHours: {
                physics: Math.max(a.daily.creditedSubjHours.physics, b.daily.creditedSubjHours.physics),
                chemistry: Math.max(a.daily.creditedSubjHours.chemistry, b.daily.creditedSubjHours.chemistry),
                maths: Math.max(a.daily.creditedSubjHours.maths, b.daily.creditedSubjHours.maths),
            },
        };
    }

    // Strictly monotonic ratchet merge within the same life: floors & epoch only move upward.
    const la = a.leash;
    const lb = b.leash;
    const maxEpoch = Math.max(la.epoch, lb.epoch);
    const mergedPending = la.epoch !== lb.epoch
        ? (lb.epoch > la.epoch ? lb.pendingDays : la.pendingDays)
        : _mergeDayArrays(la.pendingDays, lb.pendingDays, 0);
    const mergedCal = lb.epoch > la.epoch
        ? lb.lastCalibration
        : (la.epoch > lb.epoch ? la.lastCalibration : (lb.lastCalibration || la.lastCalibration));
    const leash = {
        epoch: maxEpoch,
        floors: {
            physics: Math.max(la.floors.physics, lb.floors.physics),
            chemistry: Math.max(la.floors.chemistry, lb.floors.chemistry),
            maths: Math.max(la.floors.maths, lb.floors.maths),
        },
        pendingDays: mergedPending,
        history: _mergeDayArrays(la.history, lb.history, 28),
        lastCalibration: mergedCal,
    };

    // Align both records to the newer wall-clock instant (excluding 00:00-08:00 sleep freeze)
    // before taking the max so a stale background tab can neither pull reservoir down nor inject phantom hours.
    const maxTick = Math.max(a.lastTickAt, b.lastTickAt);
    const maxHwm = Math.max(a.highWaterMark, b.highWaterMark);
    const effA = Math.max(0, a.reservoirHours - computeDrainableMs(a.lastTickAt, maxTick) / 3600000);
    const effB = Math.max(0, b.reservoirHours - computeDrainableMs(b.lastTickAt, maxTick) / 3600000);
    const reservoirHours = Math.max(effA, effB);
    const ceiling = Math.min(LEGACY_MAX_RESERVOIR_HOURS, Math.max(MAX_RESERVOIR_HOURS, a.reservoirHours, b.reservoirHours));

    const rawAHasRollout = Boolean(localRaw && localRaw.mesocycle && localRaw.mesocycle.rolloutId === MESOCYCLE_DELOAD_LAUNCH_ID && _isValidDateKey(localRaw.mesocycle.anchorDate));
    const rawBHasRollout = Boolean(remoteRaw && remoteRaw.mesocycle && remoteRaw.mesocycle.rolloutId === MESOCYCLE_DELOAD_LAUNCH_ID && _isValidDateKey(remoteRaw.mesocycle.anchorDate));
    let mergedMesoAnchor;
    let mergedRolloutAt = now;
    if (rawAHasRollout && !rawBHasRollout) {
        mergedMesoAnchor = a.mesocycle.anchorDate;
        mergedRolloutAt = _isValidEpoch(a.mesocycle.rolloutAt) ? Number(a.mesocycle.rolloutAt) : now;
    } else if (rawBHasRollout && !rawAHasRollout) {
        mergedMesoAnchor = b.mesocycle.anchorDate;
        mergedRolloutAt = _isValidEpoch(b.mesocycle.rolloutAt) ? Number(b.mesocycle.rolloutAt) : now;
    } else {
        mergedMesoAnchor = (a.mesocycle && _isValidDateKey(a.mesocycle.anchorDate) && b.mesocycle && _isValidDateKey(b.mesocycle.anchorDate))
            ? (a.mesocycle.anchorDate <= b.mesocycle.anchorDate ? a.mesocycle.anchorDate : b.mesocycle.anchorDate)
            : ((a.mesocycle && _isValidDateKey(a.mesocycle.anchorDate) ? a.mesocycle.anchorDate : null) ||
               (b.mesocycle && _isValidDateKey(b.mesocycle.anchorDate) ? b.mesocycle.anchorDate : null) ||
               _safeTodayKey(Math.max(a.seededAt, b.seededAt)));
        const rA = _isValidEpoch(a.mesocycle && a.mesocycle.rolloutAt) ? Number(a.mesocycle.rolloutAt) : Infinity;
        const rB = _isValidEpoch(b.mesocycle && b.mesocycle.rolloutAt) ? Number(b.mesocycle.rolloutAt) : Infinity;
        const rMin = Math.min(rA, rB);
        mergedRolloutAt = Number.isFinite(rMin) ? rMin : now;
    }

    const sleepSrc = (b.highWaterMark > a.highWaterMark) ? b.sleep : a.sleep;
    const mergedSeals = _normalizeSleepSeals([
        ...((a.sleep && a.sleep.seals) || []),
        ...((b.sleep && b.sleep.seals) || []),
    ]);
    const mergedSleep = _normalizeSleepState({
        ...(sleepSrc || {}),
        seals: mergedSeals,
    }, now);

    return {
        version: 1,
        reservoirHours: clamp(reservoirHours, 0, ceiling),
        lastTickAt: maxTick,
        highWaterMark: maxHwm,
        seededAt: Math.max(a.seededAt, b.seededAt),
        lastParity: Math.max(a.lastParity, b.lastParity),
        flatlined: false,
        integrityTokenRedeemed: Boolean(a.integrityTokenRedeemed || b.integrityTokenRedeemed),
        integrityTokenRedeemedAt: Math.max(Number(a.integrityTokenRedeemedAt) || 0, Number(b.integrityTokenRedeemedAt) || 0) || null,
        integrityNoticeSeen: Boolean(a.integrityNoticeSeen || b.integrityNoticeSeen),
        bonus5hTokenRedeemed: Boolean(a.bonus5hTokenRedeemed || b.bonus5hTokenRedeemed),
        bonus5hTokenRedeemedAt: Math.max(Number(a.bonus5hTokenRedeemedAt) || 0, Number(b.bonus5hTokenRedeemedAt) || 0) || null,
        bonus5hNoticeSeen: Boolean(a.bonus5hNoticeSeen || b.bonus5hNoticeSeen),
        recentContentHashes: _mergeContentHashes(a.recentContentHashes, b.recentContentHashes, now),
        daily,
        leash,
        mesocycle: {
            anchorDate: mergedMesoAnchor,
            resumedCycle: Math.max((a.mesocycle && a.mesocycle.resumedCycle) || 1, (b.mesocycle && b.mesocycle.resumedCycle) || 1),
            rolloutId: MESOCYCLE_DELOAD_LAUNCH_ID,
            rolloutAt: mergedRolloutAt,
        },
        sleep: mergedSleep,
    };
}

async function _readPersistedHeartbeat() {
    let lsRaw = null;
    try {
        if (typeof localStorage !== 'undefined') {
            const s = localStorage.getItem(STORAGE_KEY);
            if (s) lsRaw = JSON.parse(s);
        }
    } catch (_) {}
    let idbRaw = null;
    let idbFailed = false;
    try {
        if (typeof indexedDB !== 'undefined') {
            idbRaw = await idbGet(STORAGE_KEY);
        }
    } catch (_) {
        idbFailed = true;
    }
    return { lsRaw, idbRaw, idbFailed };
}

async function _loadState() {
    const now = Date.now();
    const { lsRaw, idbRaw, idbFailed } = await _readPersistedHeartbeat();
    _hbStorageDegraded = Boolean(idbFailed || isDegradedBoot());
    _hadPersistedRecordOnBoot = Boolean(lsRaw || idbRaw);

    let chosen = null;
    if (lsRaw && idbRaw) {
        chosen = _mergeHeartbeatRecords(lsRaw, idbRaw, now);
    } else {
        chosen = idbRaw || lsRaw;
    }
    _hb = _normalizeLoadedState(chosen, now);
    _calibrateLeashIfReady(_safeTodayKey(now));
    _saveState({ silentBroadcast: true });
}

function _adoptRemoteState(remoteRaw) {
    if (!remoteRaw || typeof remoteRaw !== 'object') return;
    const now = Date.now();
    const merged = _mergeHeartbeatRecords(_hb, remoteRaw, now);
    _hb = merged;
    _calibrateLeashIfReady(_safeTodayKey(now));
    _invalidatePaceProfileCache();
    if (!_hb.flatlined && _hb.reservoirHours > 0 && _flatlineActive && !_flatlineWipeDone) {
        _flatlineActive = false;
        const fl = typeof document !== 'undefined' ? document.getElementById('heartbeat-flatline-overlay') : null;
        if (fl) fl.hidden = true;
    }
    _refreshHudAndVitals();
}

// ── 3:1 Permadeath Mesocycle (21d Live Fire -> 7d Deload @ 70%) ────────────
function _isDateInDeload(dateKey, anchorDate) {
    const anchor = _isValidDateKey(anchorDate) ? anchorDate : ((_hb.mesocycle && _hb.mesocycle.anchorDate) || dateKey);
    const elapsedDays = Math.max(0, _daysBetweenKeys(anchor, dateKey));
    const dayInCycle = (elapsedDays % MESOCYCLE_LENGTH_DAYS) + 1;
    return dayInCycle > MESOCYCLE_LIVE_DAYS;
}

export function getMesocycleStatus(nowMs = Date.now(), opts = {}) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const todayKey = _safeTodayKey(effNow);
    const anchorDate = (opts && _isValidDateKey(opts.anchorDate))
        ? opts.anchorDate
        : ((_hb.mesocycle && _isValidDateKey(_hb.mesocycle.anchorDate)) ? _hb.mesocycle.anchorDate : todayKey);
    const elapsedDays = Math.max(0, _daysBetweenKeys(anchorDate, todayKey));
    const cycleNumber = Math.floor(elapsedDays / MESOCYCLE_LENGTH_DAYS) + 1;
    const dayInCycle = (elapsedDays % MESOCYCLE_LENGTH_DAYS) + 1;
    const isDeload = dayInCycle > MESOCYCLE_LIVE_DAYS;
    const daysUntilPhaseChange = isDeload
        ? (MESOCYCLE_LENGTH_DAYS - dayInCycle + 1)
        : (MESOCYCLE_LIVE_DAYS - dayInCycle + 1);

    const cycleStartDateKey = _addCalendarDays(anchorDate, (cycleNumber - 1) * MESOCYCLE_LENGTH_DAYS);
    const cycleStartDt = _parseDateKey(cycleStartDateKey);
    const rolloverHr = Number.isFinite(DAY_ROLLOVER_HOUR) ? DAY_ROLLOVER_HOUR : 4;
    const cycleStartMidnightMs = cycleStartDt
        ? new Date(cycleStartDt.getFullYear(), cycleStartDt.getMonth(), cycleStartDt.getDate(), rolloverHr, 0, 0, 0).getTime()
        : null;
    const deloadStartDateKey = _addCalendarDays(cycleStartDateKey, MESOCYCLE_LIVE_DAYS);
    const deloadStartDt = _parseDateKey(deloadStartDateKey);
    const deloadStartMs = deloadStartDt
        ? new Date(deloadStartDt.getFullYear(), deloadStartDt.getMonth(), deloadStartDt.getDate(), rolloverHr, 0, 0, 0).getTime()
        : null;

    let prevDeloadStartMs = null;
    let resumeAtMs = null;
    if (cycleNumber >= 2 && cycleStartDt && cycleStartMidnightMs !== null) {
        const prevDeloadKey = _addCalendarDays(cycleStartDateKey, -MESOCYCLE_DELOAD_DAYS);
        const prevDeloadDt = _parseDateKey(prevDeloadKey);
        if (prevDeloadDt) {
            prevDeloadStartMs = new Date(prevDeloadDt.getFullYear(), prevDeloadDt.getMonth(), prevDeloadDt.getDate(), rolloverHr, 0, 0, 0).getTime();
        }
        const resumeNightKey = _addCalendarDays(cycleStartDateKey, -1);
        const sleepSt = (opts && opts.sleepState) || _hb.sleep;
        const interval = _getSleepFreezeIntervalForNight(resumeNightKey, sleepSt);
        if (interval) {
            resumeAtMs = Math.max(cycleStartMidnightMs, interval[1]);
        } else {
            resumeAtMs = Math.max(
                cycleStartMidnightMs,
                new Date(cycleStartDt.getFullYear(), cycleStartDt.getMonth(), cycleStartDt.getDate(), SLEEP_FREEZE_END_HOUR, 0, 0, 0).getTime()
            );
        }
    }

    const resumedCycle = Math.max(1, Math.floor(Number((opts && opts.resumedCycle !== undefined ? opts.resumedCycle : (_hb.mesocycle && _hb.mesocycle.resumedCycle)) || 1)));
    const pendingFullHealthResume = !isDeload && cycleNumber > resumedCycle;
    const awaitingResumeSleepEnd = Boolean(pendingFullHealthResume && resumeAtMs !== null && effNow < resumeAtMs);
    const timersHidden = Boolean(isDeload || awaitingResumeSleepEnd);
    const showResumeTomorrowNote = Boolean(isDeload && daysUntilPhaseChange === 1);
    const showSleepControl = Boolean(!isDeload || daysUntilPhaseChange === 1);

    return {
        anchorDate,
        resumedCycle,
        cycleNumber,
        dayInCycle,
        weekInCycle: Math.ceil(dayInCycle / 7),
        phase: isDeload ? 'deload' : 'live',
        isDeload,
        permadeathActive: !timersHidden,
        timersHidden,
        showResumeTomorrowNote,
        showSleepControl,
        pendingFullHealthResume,
        awaitingResumeSleepEnd,
        resumeAtMs,
        deloadStartMs,
        prevDeloadStartMs,
        volumeRatio: isDeload ? DELOAD_VOLUME_RATIO : 1.0,
        dayInPhase: isDeload ? (dayInCycle - MESOCYCLE_LIVE_DAYS) : dayInCycle,
        phaseDays: isDeload ? MESOCYCLE_DELOAD_DAYS : MESOCYCLE_LIVE_DAYS,
        daysUntilPhaseChange,
    };
}

function _getEffectiveSubjectFloor(subj, nowMs = Date.now()) {
    const base = _getSubjectFloor(subj);
    if (getMesocycleStatus(nowMs).isDeload) {
        return Math.max(1.0, Math.round(base * DELOAD_VOLUME_RATIO * 2) / 2);
    }
    return base;
}

function _getEffectiveSubjectCap(subj, nowMs = Date.now()) {
    return round2(_getEffectiveSubjectFloor(subj, nowMs) * OVERFLOW_CAP_RATIO);
}

function _getEffectivePactTarget(nowMs = Date.now()) {
    return getMesocycleStatus(nowMs).isDeload
        ? Math.round(DAILY_PACT_TARGET_MINS * DELOAD_VOLUME_RATIO)
        : DAILY_PACT_TARGET_MINS;
}

function _getEffectivePactCap(nowMs = Date.now()) {
    return getMesocycleStatus(nowMs).isDeload
        ? Math.round(DAILY_PACT_CAP_MINS * DELOAD_VOLUME_RATIO)
        : DAILY_PACT_CAP_MINS;
}

// ── 7-Day Per-Subject Leash Ratchet ─────────────────────────────────────────
function _getSubjectFloor(subj) {
    const f = _hb.leash && _hb.leash.floors && _hb.leash.floors[subj];
    return _normalizeFloorVal(f);
}

function _getSubjectCap(subj) {
    return round2(_getSubjectFloor(subj) * OVERFLOW_CAP_RATIO);
}

function _getSubjectHoursPerUnit(subj) {
    return SUBJECT_TARGET_HOURS / _getSubjectFloor(subj);
}

function _trimmedMean(values) {
    const nums = (values || []).map(v => Math.max(0, Number(v) || 0));
    if (nums.length === 0) return 0;
    const sorted = nums.slice().sort((a, b) => a - b);
    const core = sorted.length >= 3 ? sorted.slice(1, -1) : sorted;
    const sum = core.reduce((acc, x) => acc + x, 0);
    return round2(sum / core.length);
}

function _computeNextSubjectFloor(currentFloor, trimmedAvg) {
    const cur = _normalizeFloorVal(currentFloor);
    if (!Number.isFinite(trimmedAvg) || trimmedAvg < cur * LEASH_TIGHTEN_THRESHOLD) {
        return cur;
    }
    if (cur >= LEASH_MAX_FLOOR) return LEASH_MAX_FLOOR;
    const rawNext = Math.min(cur + LEASH_STEP_BLEND * (trimmedAvg - cur), cur * LEASH_MAX_STEP_RATIO);
    const snapped = Math.round(rawNext * 2) / 2;
    const next = Math.min(LEASH_MAX_FLOOR, Math.max(cur + 0.5, snapped));
    return Math.max(cur, next);
}

function _recordCompletedDay(dayEntry) {
    const norm = _normalizeDayRecord(dayEntry);
    if (!norm) return;
    if (!_hb.leash || typeof _hb.leash !== 'object') _hb.leash = _freshLeashState();
    const isDeloadDay = _isDateInDeload(norm.date);
    _hb.leash.history = _mergeDayArrays(_hb.leash.history, [norm], 28);
    if (!isDeloadDay) {
        _hb.leash.pendingDays = _mergeDayArrays(_hb.leash.pendingDays, [norm], 0);
    }
}

function _calibrateLeashIfReady(calDate) {
    if (!_hb.leash || !Array.isArray(_hb.leash.pendingDays)) return;
    while (_hb.leash.pendingDays.length >= LEASH_EPOCH_DAYS) {
        const window7 = _hb.leash.pendingDays.splice(0, LEASH_EPOCH_DAYS);
        const prevFloors = {
            physics: _getSubjectFloor('physics'),
            chemistry: _getSubjectFloor('chemistry'),
            maths: _getSubjectFloor('maths'),
        };
        const nextFloors = {};
        const trimmedAvgs = {};
        const tightened = [];
        for (const s of SUBJECTS) {
            const avg = _trimmedMean(window7.map(d => (d.units && d.units[s]) || 0));
            trimmedAvgs[s] = avg;
            nextFloors[s] = _computeNextSubjectFloor(prevFloors[s], avg);
            if (nextFloors[s] > prevFloors[s]) tightened.push(s);
        }
        _hb.leash.epoch = Math.max(1, Number(_hb.leash.epoch) || 1) + 1;
        _hb.leash.floors = nextFloors;
        _hb.leash.lastCalibration = {
            epoch: _hb.leash.epoch,
            date: calDate || _safeTodayKey(),
            prevFloors,
            nextFloors,
            trimmedAvgs,
            tightened,
        };
    }
}

// ── Freeze, Floating 8h Sleep Seal & Real-Time Wall-Clock Drain ─────────────
export function touchActivity(nowMs = Date.now()) {
    if (Number.isFinite(nowMs) && nowMs > 0) _lastActivityAt = nowMs;
}

function _settleExpiredSleepSeal(nowMs = Date.now()) {
    if (!_hb.sleep || typeof _hb.sleep !== 'object') {
        _hb.sleep = _normalizeSleepState(null, nowMs);
        return false;
    }
    if (_hb.sleep.active && Number.isFinite(_hb.sleep.endsAt) && _hb.sleep.endsAt <= nowMs) {
        if (_hb.sleep.activeNightKey && _hb.sleep.startedAt) {
            _hb.sleep.seals = _normalizeSleepSeals([
                ...(_hb.sleep.seals || []),
                { nightKey: _hb.sleep.activeNightKey, start: _hb.sleep.startedAt, end: _hb.sleep.endsAt },
            ]);
        }
        _hb.sleep.active = false;
        _hb.sleep.startedAt = null;
        _hb.sleep.endsAt = null;
        _hb.sleep.activeNightKey = null;
        return true;
    }
    return false;
}

function _getSleepFreezeIntervalForNight(nightKey, sleepState, opts = {}) {
    const st = sleepState || {};
    const seals = Array.isArray(st.seals) ? st.seals : [];
    const seal = seals.find(s => s && s.nightKey === nightKey);
    if (seal) {
        return [seal.start, Math.min(seal.end, seal.start + SLEEP_SEAL_DURATION_MS)];
    }
    if (st.active && st.activeNightKey === nightKey && Number.isFinite(st.startedAt) && Number.isFinite(st.endsAt)) {
        return [st.startedAt, Math.min(st.endsAt, st.startedAt + SLEEP_SEAL_DURATION_MS)];
    }
    const isFlex = st.mode === 'flex' && (!st.flexSinceNight || nightKey >= st.flexSinceNight);
    if (isFlex && !opts.proxyFutureFlex) {
        return null;
    }
    const dt = _parseDateKey(nightKey);
    if (!dt) return null;
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const d = dt.getDate();
    return [
        new Date(y, m, d + 1, SLEEP_FREEZE_START_HOUR, 0, 0, 0).getTime(),
        new Date(y, m, d + 1, SLEEP_FREEZE_END_HOUR, 0, 0, 0).getTime(),
    ];
}

export function isSleepFreezeTime(nowMs = Date.now()) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    _settleExpiredSleepSeal(effNow);
    const nightKey = _sleepNightKey(effNow);
    const interval = _getSleepFreezeIntervalForNight(nightKey, _hb.sleep);
    return Boolean(interval && effNow >= interval[0] && effNow < interval[1]);
}

export function getSleepSealStatus(nowMs = Date.now()) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    _settleExpiredSleepSeal(effNow);
    const st = _hb.sleep || { mode: 'auto', flexSinceNight: null, active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] };
    const nightKey = _sleepNightKey(effNow);
    const seals = Array.isArray(st.seals) ? st.seals : [];
    const tonightSeal = seals.find(s => s && s.nightKey === nightKey) || null;
    const active = Boolean(st.active && Number.isFinite(st.endsAt) && effNow < st.endsAt);
    const usedTonight = Boolean(tonightSeal && !active);
    const isFlexTonight = st.mode === 'flex' && (!st.flexSinceNight || nightKey >= st.flexSinceNight);

    let autoUsedTonightMs = 0;
    if (!isFlexTonight && !tonightSeal && !active) {
        const dt = _parseDateKey(nightKey);
        if (dt) {
            const y = dt.getFullYear();
            const m = dt.getMonth();
            const d = dt.getDate();
            const autoStart = new Date(y, m, d + 1, SLEEP_FREEZE_START_HOUR, 0, 0, 0).getTime();
            const autoEnd = new Date(y, m, d + 1, SLEEP_FREEZE_END_HOUR, 0, 0, 0).getTime();
            if (effNow > autoStart) {
                autoUsedTonightMs = Math.max(0, Math.min(effNow, autoEnd) - autoStart);
            }
        }
    }

    const meso = getMesocycleStatus(effNow);
    const todayKey = _safeTodayKey(effNow);
    const deloadHidden = Boolean(meso.isDeload && meso.daysUntilPhaseChange > 1);
    const waitingForTonightRollover = Boolean(meso.isDeload && meso.daysUntilPhaseChange === 1 && nightKey < todayKey);
    const availableMs = (active || usedTonight)
        ? 0
        : Math.max(0, SLEEP_SEAL_DURATION_MS - autoUsedTonightMs);
    const remainingActiveMs = active ? Math.max(0, st.endsAt - effNow) : 0;
    const canSeal = Boolean(!deloadHidden && !waitingForTonightRollover && !active && !usedTonight && availableMs >= 15 * 60 * 1000 && !_hb.flatlined && _hb.reservoirHours > 0);
    const nextDt = _parseDateKey(_addCalendarDays(nightKey, 1));
    const nextSealOpensAt = nextDt
        ? new Date(nextDt.getFullYear(), nextDt.getMonth(), nextDt.getDate(), SLEEP_NIGHT_ROLLOVER_HOUR, 0, 0, 0).getTime()
        : null;

    return {
        mode: st.mode === 'flex' ? 'flex' : 'auto',
        isFlexTonight,
        flexSinceNight: st.flexSinceNight || null,
        nightKey,
        active,
        startedAt: active ? st.startedAt : null,
        endsAt: active ? st.endsAt : null,
        remainingActiveMs,
        usedTonight,
        autoUsedTonightMs,
        availableMs,
        canSeal,
        deloadHidden,
        waitingForTonightRollover,
        nextSealOpensAt,
    };
}

export function setSleepMode(mode, nowMs = Date.now()) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    _settleExpiredSleepSeal(effNow);
    const nextMode = mode === 'flex' ? 'flex' : 'auto';
    if (!_hb.sleep || typeof _hb.sleep !== 'object') {
        _hb.sleep = _normalizeSleepState(null, effNow);
    }
    const statusBefore = getSleepSealStatus(effNow);
    _hb.sleep.mode = nextMode;
    if (nextMode === 'flex') {
        // If auto-freeze already started tonight, flex starts tomorrow night so no double-dip.
        _hb.sleep.flexSinceNight = statusBefore.autoUsedTonightMs > 0
            ? _addCalendarDays(statusBefore.nightKey, 1)
            : statusBefore.nightKey;
    } else {
        _hb.sleep.flexSinceNight = null;
    }
    _invalidatePaceProfileCache();
    _saveState();
    _refreshHudAndVitals();
    return getSleepSealStatus(effNow);
}

export function activateSleepSeal(nowMs = Date.now()) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    tickClock(effNow);
    if (_hb.flatlined || _hb.reservoirHours <= 0) {
        return { sealed: false, reason: 'flatlined' };
    }
    const st = getSleepSealStatus(effNow);
    if (st.deloadHidden) return { sealed: false, reason: 'deload' };
    if (st.waitingForTonightRollover) return { sealed: false, reason: 'before-rollover' };
    if (st.active) return { sealed: false, reason: 'already-active' };
    if (st.usedTonight) return { sealed: false, reason: 'used-tonight' };
    if (!st.canSeal || st.availableMs <= 0) return { sealed: false, reason: 'no-budget' };

    const endMs = effNow + st.availableMs;
    let sealStart = effNow;
    if (st.autoUsedTonightMs > 0) {
        const dt = _parseDateKey(st.nightKey);
        if (dt) {
            sealStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1, SLEEP_FREEZE_START_HOUR, 0, 0, 0).getTime();
        }
    }
    _hb.sleep.active = true;
    _hb.sleep.startedAt = effNow;
    _hb.sleep.endsAt = endMs;
    _hb.sleep.activeNightKey = st.nightKey;
    _hb.sleep.seals = _normalizeSleepSeals([
        ...(_hb.sleep.seals || []),
        { nightKey: st.nightKey, start: sealStart, end: endMs },
    ]);
    _invalidatePaceProfileCache();
    try { HeartbeatAudio.playClick(); } catch (_) {}
    _saveState();
    _refreshHudAndVitals();
    return {
        sealed: true,
        nightKey: st.nightKey,
        startedAt: effNow,
        endsAt: endMs,
        durationHours: round2((endMs - effNow) / 3600000),
    };
}

export function wakeFromSleepSeal(nowMs = Date.now(), opts = {}) {
    const effNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (!_hb.sleep || !_hb.sleep.active) return { woke: false };
    const startedAt = _hb.sleep.startedAt || effNow;
    const nightKey = _hb.sleep.activeNightKey || _sleepNightKey(startedAt);
    const sleptMs = Math.max(0, Math.min(effNow, _hb.sleep.endsAt || effNow) - startedAt);
    const seals = Array.isArray(_hb.sleep.seals) ? _hb.sleep.seals : [];
    const nextSeals = seals.map((s) => {
        if (s && s.nightKey === nightKey) {
            return { nightKey, start: s.start, end: Math.max(s.start, Math.min(s.end, effNow)) };
        }
        return s;
    });
    if (!nextSeals.some(s => s && s.nightKey === nightKey)) {
        nextSeals.push({ nightKey, start: startedAt, end: Math.max(startedAt, effNow) });
    }
    _hb.sleep.seals = _normalizeSleepSeals(nextSeals);
    _hb.sleep.active = false;
    _hb.sleep.startedAt = null;
    _hb.sleep.endsAt = null;
    _hb.sleep.activeNightKey = null;
    if (!(opts && opts.skipTick)) {
        tickClock(effNow);
    }
    _invalidatePaceProfileCache();
    _saveState();
    _refreshHudAndVitals();
    return { woke: true, sleptHours: round2(sleptMs / 3600000), nightKey };
}

/**
 * Integrate waking-hour drainable milliseconds across [fromMs, toMs),
 * excluding each sleep-night's single freeze window (either manual Sleep Seal
 * or auto 00:00–08:00).
 */
export function computeDrainableMs(fromMs, toMs, opts = {}) {
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
    const sleepState = (opts && opts.sleepState) ? opts.sleepState : _hb.sleep;
    const totalMs = toMs - fromMs;
    const startNight = _addCalendarDays(_sleepNightKey(fromMs), -1);
    let frozenMs = 0;
    for (let i = 0; i <= 405; i++) {
        const nk = i === 0 ? startNight : _addCalendarDays(startNight, i);
        const dt = _parseDateKey(nk);
        if (!dt) break;
        const nightStart = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), SLEEP_NIGHT_ROLLOVER_HOUR, 0, 0, 0).getTime();
        if (nightStart >= toMs) break;
        const interval = _getSleepFreezeIntervalForNight(nk, sleepState);
        if (interval) {
            const ovStart = Math.max(fromMs, interval[0]);
            const ovEnd = Math.min(toMs, interval[1]);
            if (ovEnd > ovStart) frozenMs += (ovEnd - ovStart);
        }
    }
    return Math.max(0, totalMs - frozenMs);
}

export function isDecayFrozen(nowMs = Date.now()) {
    let rawActive = false;
    try {
        if (typeof window !== 'undefined' && window._pomoRunning) rawActive = true;
        else if (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('pomo-active')) {
            rawActive = true;
        }
    } catch (_) {}
    if (!rawActive) {
        _freezeStartedAt = null;
        return false;
    }
    if (_freezeStartedAt === null) {
        _freezeStartedAt = nowMs;
    }
    // Expire freeze after 35 minutes without interaction or 3 hours continuous run.
    if (nowMs - _lastActivityAt > FREEZE_IDLE_LIMIT_MS) return false;
    if (nowMs - _freezeStartedAt > STOPWATCH_MAX_FREEZE_MS) return false;
    return true;
}

function _ensureTodayBucket(nowMs) {
    if (!_hb.leash || typeof _hb.leash !== 'object') _hb.leash = _freshLeashState();
    const targetKey = _safeTodayKey(nowMs);
    if (_hb.daily && _hb.daily.date === targetKey) return;
    if (_hb.daily && _hb.daily.date && targetKey < _hb.daily.date) return;
    if (_hb.daily) {
        const fP = _getSubjectFloor('physics');
        const fC = _getSubjectFloor('chemistry');
        const fM = _getSubjectFloor('maths');
        const pP = clamp((_hb.daily.units.physics || 0) / fP, 0, 1);
        const pC = clamp((_hb.daily.units.chemistry || 0) / fC, 0, 1);
        const pM = clamp((_hb.daily.units.maths || 0) / fM, 0, 1);
        const avgP = (pP + pC + pM) / 3;
        const minP = Math.min(pP, pC, pM);
        _hb.lastParity = avgP > 0 ? clamp(0.35 * avgP + 0.65 * minP, 0, 1) : 0;

        if (_hb.daily.date) {
            _recordCompletedDay({
                date: _hb.daily.date,
                units: { ..._hb.daily.units },
                pactMins: _hb.daily.pactMins || 0,
                floors: { physics: fP, chemistry: fC, maths: fM },
            });
            const gapDays = _daysBetweenKeys(_hb.daily.date, targetKey);
            if (gapDays > 1) {
                const backfill = Math.min(gapDays - 1, LEASH_EPOCH_DAYS - 1);
                for (let k = 1; k <= backfill; k++) {
                    _recordCompletedDay({
                        date: _addCalendarDays(_hb.daily.date, k),
                        units: { physics: 0, chemistry: 0, maths: 0 },
                        pactMins: 0,
                        floors: { physics: fP, chemistry: fC, maths: fM },
                    });
                }
            }
            _calibrateLeashIfReady(targetKey);
        }
    }
    _hb.daily = _freshDaily(targetKey);
    _invalidatePaceProfileCache();
    if (_initialized) _saveState({ silentBroadcast: true });
}

export function tickClock(nowMs = Date.now(), opts = {}) {
    if (!Number.isFinite(nowMs) || nowMs < MIN_VALID_EPOCH_MS) return;
    if (!Number.isFinite(_hb.reservoirHours)) _hb.reservoirHours = MAX_RESERVOIR_HOURS;

    if (_hb.flatlined) {
        if (!_flatlineActive && !_hbStorageDegraded && !isDegradedBoot()) {
            _flatlinePromise = _enterFlatlineSequence();
        }
        return;
    }

    // Live OS/NTP clock-jump guard: if wall clock leaps >2h while the tab is visibly open
    // and monotonic performance.now() only advanced <60s, ignore the spike instead of wiping.
    if (opts && opts.fromLiveTimer && typeof document !== 'undefined' && !document.hidden && typeof performance !== 'undefined') {
        const perfNow = performance.now();
        if (_lastLiveWallMs !== null && _lastLivePerfMs !== null) {
            const wallDelta = nowMs - _lastLiveWallMs;
            const perfDelta = perfNow - _lastLivePerfMs;
            if (wallDelta > 2 * 3600000 && perfDelta >= 0 && perfDelta < 60000) {
                console.warn('[heartbeat] Ignored anomalous live OS clock jump:', Math.round(wallDelta / 60000), 'mins');
                _lastLiveWallMs = nowMs;
                _lastLivePerfMs = perfNow;
                return;
            }
        }
        _lastLiveWallMs = nowMs;
        _lastLivePerfMs = perfNow;
    }

    const lastTick = _isValidEpoch(_hb.lastTickAt) ? _hb.lastTickAt : nowMs;
    const hwm = Math.max(_isValidEpoch(_hb.highWaterMark) ? _hb.highWaterMark : nowMs, lastTick);
    // Anti-rollback guard: system clock moving backward yields 0 elapsed hours, never negative drain.
    const effNow = Math.max(nowMs, hwm);
    const deltaMs = Math.max(0, effNow - lastTick);
    // Absurd forward jump guard (>1 year, e.g. CMOS reset to 2099): refuse to wipe on bogus clock.
    if (deltaMs > MAX_SINGLE_JUMP_MS) {
        console.warn('[heartbeat] Ignored absurd >1yr clock jump; refusing false flatline.');
        return;
    }

    _settleExpiredSleepSeal(effNow);
    const elapsedHours = computeDrainableMs(lastTick, effNow) / 3600000;
    const meso = getMesocycleStatus(effNow);
    const afkDeloadStartMs = meso.isDeload
        ? meso.deloadStartMs
        : (meso.pendingFullHealthResume ? meso.prevDeloadStartMs : null);
    const skipLaunchAfkGuard = Boolean(_hb.mesocycle && Number.isFinite(_hb.mesocycle.rolloutAt) && afkDeloadStartMs && afkDeloadStartMs <= _hb.mesocycle.rolloutAt);
    if (afkDeloadStartMs && lastTick < afkDeloadStartMs && !skipLaunchAfkGuard) {
        const preDeloadDrainHrs = computeDrainableMs(lastTick, afkDeloadStartMs) / 3600000;
        if (_hb.reservoirHours - preDeloadDrainHrs <= 0) {
            if (_hbStorageDegraded || isDegradedBoot()) {
                console.warn('[heartbeat] Storage degraded — refusing destructive flatline wipe.');
                return;
            }
            _flatlinePromise = _enterFlatlineSequence(effNow, { bypassDeloadGuard: true });
            return;
        }
    }

    let nextHours = _hb.reservoirHours;
    let forceSave = false;
    if (meso.isDeload) {
        nextHours = _hb.reservoirHours;
    } else if (meso.awaitingResumeSleepEnd) {
        nextHours = Math.max(_hb.reservoirHours, MAX_RESERVOIR_HOURS);
    } else if (meso.pendingFullHealthResume) {
        if (!_hb.mesocycle || typeof _hb.mesocycle !== 'object') {
            _hb.mesocycle = { anchorDate: meso.anchorDate, resumedCycle: meso.cycleNumber, rolloutId: MESOCYCLE_DELOAD_LAUNCH_ID, rolloutAt: effNow };
        } else {
            _hb.mesocycle.resumedCycle = meso.cycleNumber;
            if (!_hb.mesocycle.rolloutId) _hb.mesocycle.rolloutId = MESOCYCLE_DELOAD_LAUNCH_ID;
        }
        const startHours = Math.max(_hb.reservoirHours, MAX_RESERVOIR_HOURS);
        const drainFrom = Number.isFinite(meso.resumeAtMs) ? Math.max(lastTick, meso.resumeAtMs) : lastTick;
        const postElapsedHours = computeDrainableMs(drainFrom, effNow) / 3600000;
        nextHours = (!isDecayFrozen(effNow) && postElapsedHours > 0)
            ? Math.max(0, startHours - postElapsedHours)
            : startHours;
        forceSave = true;
    } else {
        nextHours = (!isDecayFrozen(effNow) && elapsedHours > 0)
            ? Math.max(0, _hb.reservoirHours - elapsedHours)
            : _hb.reservoirHours;
    }

    if (nextHours <= 0) {
        if (_hbStorageDegraded || isDegradedBoot()) {
            console.warn('[heartbeat] Storage degraded — refusing destructive flatline wipe.');
            return;
        }
        // Defer persisting flatlined:true until _enterFlatlineSequence verifies
        // against persisted storage (prevents a stale background tab from falsely wiping).
        _flatlinePromise = _enterFlatlineSequence(effNow);
        return;
    }

    _ensureTodayBucket(effNow);
    _hb.reservoirHours = nextHours;
    _hb.lastTickAt = effNow;
    _hb.highWaterMark = effNow;

    if (forceSave || elapsedHours > 0.0002 || (effNow - lastTick) > 60000) {
        _saveState();
    }
}

// ── Problem Weighting, Anti-Exploit Guards & Reservoir Recharge ──────────────
function _fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

function _normalizeQuestionText(q) {
    const raw = String((q && (q.extractedText || q.text || q.question)) || '').trim().toLowerCase();
    return raw
        .replace(/^(?:q(?:uestion)?\s*\d+[\.\:\)\-]?|\(\d+\)|\d+[\.\)])\s*/i, '')
        .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
        .trim();
}

function _hasQuestionMedia(q) {
    return Boolean(q && (q.imageDataUrl || q.diagramImageUrl || q.driveImageId || q.driveDiagramId));
}

function _isPlaceholderText(normText) {
    return !normText || normText === 'manual logged friction point';
}

function _getQuestionSubstance(q) {
    const hasMedia = _hasQuestionMedia(q);
    const norm = _normalizeQuestionText(q);
    if (!hasMedia && (_isPlaceholderText(norm) || norm.length < 12)) return 'none';
    if (!hasMedia && norm.length < 20) return 'low';
    return 'substantive';
}

function _computeContentHash(q) {
    const norm = _normalizeQuestionText(q);
    if (norm.length >= 20 && !_isPlaceholderText(norm)) {
        return 't:' + _fnv1a(norm.slice(0, 200));
    }
    if (q && q.driveImageId) {
        return 'd:' + String(q.driveImageId);
    }
    const img = q && (q.imageDataUrl || q.diagramImageUrl);
    if (typeof img === 'string' && img.length > 120) {
        const mid = Math.floor(img.length / 2);
        const sample = `${img.length}|${img.slice(mid, mid + 48)}|${img.slice(-48)}`;
        return 'i:' + _fnv1a(sample);
    }
    return null;
}

function _hasRealNoteEntropy(note, minChars, minWords) {
    const s = String(note || '').trim();
    if (s.length < minChars) return false;
    if (/(.)\1{5,}/.test(s)) return false;
    const tokens = s.toLowerCase().match(/[a-z0-9\u0900-\u097f]{2,}/g) || [];
    const uniq = new Set(tokens);
    return uniq.size >= minWords;
}

function _getQuestionTier(q) {
    const qElo = Number(q && q.qElo);
    if (!Number.isFinite(qElo) || qElo <= 0) return 'UNCAL';
    if (qElo === 1200 && (!q.qEloSource || q.qEloSource === 'uncalibrated')) return 'UNCAL';
    const band = getEloBand(qElo);
    if (band === 'T1_FOUNDATION') return 'T1';
    if (band === 'T2_CORE_MAINS') return 'T2';
    if (band === 'T3_STD_MAINS') return 'T3';
    if (band === 'T4_ADV_EASY') return 'T4';
    if (band === 'T5_PAPER_ADV') return 'T5';
    if (band === 'T6_ELITE') return 'T6';
    if (band === 'T7_OLYMP') return 'T7';
    return qElo < 800 ? 'T1' : (qElo > 2550 ? 'T7' : 'T3');
}

function _getTimeThresholds(subj, tier, q, isReducedFloor) {
    let hard = 25;
    let full = 60;
    let midCap = null;
    if (subj === 'chemistry') {
        if (tier === 'T5' || tier === 'T6' || tier === 'T7') {
            hard = 20; full = 55; midCap = 0.90;
        } else if (q && q.type === 'numeric') {
            hard = 20; full = 45; midCap = null;
        } else {
            hard = 7; full = 14; midCap = null;
        }
    } else {
        if (tier === 'T1' || tier === 'T2') {
            hard = 15; full = 35; midCap = null;
        } else if (tier === 'T5') {
            hard = 45; full = 105; midCap = 0.80;
        } else if (tier === 'T6' || tier === 'T7') {
            hard = 60; full = 150; midCap = 0.85;
        } else {
            hard = 25; full = 60; midCap = 0.75;
        }
    }
    if (isReducedFloor) {
        hard = Math.max(subj === 'chemistry' ? 6 : 12, Math.round(hard * 0.5));
        full = Math.max(hard + 6, Math.round(full * 0.5));
    }
    return { hard, full, midCap };
}

function _hasCalibratedHigherTierInBank(subj) {
    const bank = AppState && Array.isArray(AppState.questionBank) ? AppState.questionBank : null;
    if (!bank || bank.length === 0) return false;
    let count = 0;
    for (let i = 0; i < bank.length; i++) {
        const b = bank[i];
        if (!b || normSubjKeyStrict(b.subject) !== subj) continue;
        if (b.status && b.status !== 'unsolved' && b.status !== 'unexecuted') continue;
        if (b.qEloSource && b.qEloSource !== 'uncalibrated' && Number(b.qElo) >= 1300) {
            count++;
            if (count >= 5) return true;
        }
    }
    return false;
}

export function getQuestionUnitWeight(q) {
    const tier = _getQuestionTier(q);
    let w = 1.00;
    if (tier === 'UNCAL') {
        const norm = _normalizeQuestionText(q);
        const substantiveUncal = _hasQuestionMedia(q) || (norm.length >= 50 && !_isPlaceholderText(norm));
        w = substantiveUncal ? UNCALIBRATED_SUBSTANTIVE_WEIGHT : UNCALIBRATED_LOW_WEIGHT;
    } else if (tier === 'T1' || tier === 'T2') {
        w = 0.75;
    } else if (tier === 'T3' || tier === 'T4') {
        w = 1.00;
    } else if (tier === 'T5') {
        w = 1.35;
    } else if (tier === 'T6' || tier === 'T7') {
        w = 1.75;
    }
    if (q && (q.stampBatchSuspiciousDistribution || q.stampBatchSuspiciousStdev)) {
        w = Math.min(w, 0.75);
    }
    return w;
}

export function recordFastWrongAttempt(q, activeSecs = 0, opts = {}) {
    const explicitNow = Boolean(opts && Number.isFinite(opts.nowMs));
    const circNowMs = explicitNow ? opts.nowMs : Date.now();
    if (_hb.sleep && _hb.sleep.active && circNowMs < (_hb.sleep.endsAt || 0)) {
        wakeFromSleepSeal(circNowMs, { auto: true, skipTick: true });
        tickClock(circNowMs);
    }
    _ensureTodayBucket(circNowMs);
    const subj = normSubjKeyStrict((q && q.subject) || (AppState && AppState.currentSubject)) || 'physics';
    const cleanSecs = Math.max(0, Number(activeSecs) || 0);
    const effNow = Math.max(circNowMs, _hb.highWaterMark || 0);

    if (!Array.isArray(_hb.daily.recentFastWrongTs)) _hb.daily.recentFastWrongTs = [];
    if (cleanSecs < SPRAY_FAST_WRONG_SECS) {
        _hb.daily.recentFastWrongTs.push(effNow);
    }
    _hb.daily.recentFastWrongTs = _normalizeTsList(_hb.daily.recentFastWrongTs, effNow - SPRAY_WINDOW_MS, 30);
    if (_hb.daily.recentFastWrongTs.length >= SPRAY_THRESHOLD) {
        _hb.daily.sprayLockUntil = Math.max(_hb.daily.sprayLockUntil || 0, effNow + SPRAY_LOCK_MS);
    }

    const tier = _getQuestionTier(q);
    const baseThresh = _getTimeThresholds(subj, tier, q, false);
    const dissectMinSecs = Math.max(subj === 'chemistry' ? 6 : 12, Math.round(baseThresh.hard * 0.5));
    const blitzFailed = cleanSecs < dissectMinSecs;
    if (blitzFailed && q && typeof q === 'object') {
        q._hbBlitzFailedDay = _safeTodayKey(circNowMs);
    }
    _saveState();
    return {
        sprayLocked: effNow < (_hb.daily.sprayLockUntil || 0),
        sprayLockUntil: _hb.daily.sprayLockUntil || 0,
        blitzFailed,
    };
}

export function getCircadianContext(nowMs = Date.now(), opts = {}) {
    const dt = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
    const h = dt.getHours();
    const mins = h * 60 + dt.getMinutes();

    // Anti-rollback guard: if live clock moved backward vs highWaterMark, strip morning bonus.
    const rolledBack = !(opts && opts.fromExplicitNow) &&
        _hb && _isValidEpoch(_hb.highWaterMark) &&
        Number.isFinite(nowMs) && nowMs < _hb.highWaterMark - 5 * 60 * 1000;

    if (mins >= LATE_NIGHT_START_MIN && h < LATE_NIGHT_END_HOUR) {
        return { window: 'night', multiplier: LATE_NIGHT_MULTIPLIER, label: '00:30–05:00' };
    }
    if (h >= MORNING_BONUS_START_HOUR && h < MORNING_BONUS_END_HOUR) {
        return {
            window: 'morning',
            multiplier: rolledBack ? 1.0 : MORNING_MULTIPLIER,
            label: '05:00–14:00',
        };
    }
    if (h >= MORNING_BONUS_END_HOUR && h < EVENING_DRAG_START_HOUR) {
        return { window: 'neutral', multiplier: 1.0, label: '14:00–17:00' };
    }
    if (opts && opts.isVaultEveningExempt) {
        return { window: 'evening-vault', multiplier: 1.0, label: '17:00–00:30' };
    }
    return { window: 'evening', multiplier: EVENING_MULTIPLIER, label: '17:00–00:30' };
}

function _applyDailyRechargeDelta(nowMs = Date.now()) {
    let added = 0;
    const d = _hb.daily;
    const maxSubjHours = SUBJECT_TARGET_HOURS * OVERFLOW_CAP_RATIO;
    for (const s of SUBJECTS) {
        const floor = _getEffectiveSubjectFloor(s, nowMs);
        const effUnits = (d.effectiveUnits && Number(d.effectiveUnits[s])) || 0;
        const earnedSubjHours = Math.min(maxSubjHours, effUnits * (SUBJECT_TARGET_HOURS / floor));
        const prevCredited = d.creditedSubjHours[s] || 0;
        if (earnedSubjHours > prevCredited) {
            added += earnedSubjHours - prevCredited;
            d.creditedSubjHours[s] = earnedSubjHours;
        }
    }

    const pP = clamp((d.units.physics || 0) / _getEffectiveSubjectFloor('physics', nowMs), 0, 1);
    const pC = clamp((d.units.chemistry || 0) / _getEffectiveSubjectFloor('chemistry', nowMs), 0, 1);
    const pM = clamp((d.units.maths || 0) / _getEffectiveSubjectFloor('maths', nowMs), 0, 1);
    const minP = Math.min(pP, pC, pM);

    const cappedPactMins = Math.min(_getEffectivePactCap(nowMs), d.pactMins || 0);
    const rawPactHours = cappedPactMins * (PACT_TARGET_HOURS / _getEffectivePactTarget(nowMs));
    const effectivePactHours = rawPactHours * (0.25 + 0.75 * minP);
    if (effectivePactHours > (d.creditedPactHours || 0)) {
        added += effectivePactHours - (d.creditedPactHours || 0);
        d.creditedPactHours = effectivePactHours;
    }

    if (added > 0) {
        // Grandfather existing >18h balances while capping normal recharges at MAX_RESERVOIR_HOURS
        const cap = Math.max(MAX_RESERVOIR_HOURS, _hb.reservoirHours);
        _hb.reservoirHours = Math.min(cap, Math.max(0, _hb.reservoirHours + added));
    }
    return added;
}

/**
 * Credit a verified solve OR an Error-Matrix dissection toward the Heartbeat.
 * - First-time solves pay 100%; due SR repeats pay 50%; non-due repeats pay 0%.
 * - Dissections require both a reason tag AND a >=30 char note to pay 70% now,
 *   locking 30% until the item is cleanly solved when due in the Vault.
 */
export function recordProblemUnit(q, kind = 'solve', opts = {}) {
    touchActivity();
    tickClock();
    if (_hb.flatlined || _hb.reservoirHours <= 0) return { credited: false, reason: 'flatlined' };
    const subj = normSubjKeyStrict((q && q.subject) || (AppState && AppState.currentSubject));
    if (!subj) return { credited: false, reason: 'invalid-subject' };

    const qid = (q && q.id != null && q.id !== '') ? String(q.id) : null;
    const explicitNow = Boolean(opts && Number.isFinite(opts.nowMs));
    const circNowMs = explicitNow ? opts.nowMs : Date.now();
    if (_hb.sleep && _hb.sleep.active && circNowMs < (_hb.sleep.endsAt || 0)) {
        wakeFromSleepSeal(circNowMs, { auto: true, skipTick: true });
        tickClock(circNowMs);
    }
    _ensureTodayBucket(circNowMs);
    const effNow = Math.max(circNowMs, _hb.highWaterMark || 0);
    const activeSecs = Math.max(0, Number(opts && opts.activeSecs) || 0);

    const substance = _getQuestionSubstance(q);
    if (substance === 'none') {
        return { credited: false, reason: 'low-substance', antiExploitReason: 'low-substance', subject: subj, weight: 0, hoursAdded: 0 };
    }

    const tier = _getQuestionTier(q);
    const baseWeight = getQuestionUnitWeight(q);
    let weight = baseWeight;
    let isVaultEveningExempt = false;
    const antiExploitReasons = [];
    const pushReason = (r) => { if (r && !antiExploitReasons.includes(r)) antiExploitReasons.push(r); };

    let cHash = null;
    let recordSolveVelocity = false;
    let addEasyUnits = 0;
    let onCommitMutateQ = null;

    if (kind === 'incubate') {
        if (activeSecs < INCUBATE_MIN_ACTIVE_SECS) {
            return { credited: false, reason: 'too-short', subject: subj, weight: 0, hoursAdded: 0 };
        }
        if (q && (q._hbEverSolved || (q.solveCount || 0) > 0 || q._hbVaultLocked30)) {
            return { credited: false, reason: 'already-attempted', subject: subj, weight: 0, hoursAdded: 0 };
        }
        if (q && Number(q._hbIncubateAdvanceRatio) > 0) {
            return { credited: false, reason: 'already-incubated', subject: subj, weight: 0, hoursAdded: 0 };
        }
        const incKey = qid ? `incubate:${qid}` : null;
        if (qid && (_hb.daily.creditedIds.includes(qid) || _hb.daily.creditedIds.includes(`dissect:${qid}`) || _hb.daily.creditedIds.includes(incKey))) {
            return { credited: false, reason: 'duplicate', subject: subj };
        }
        if (!_hb.daily.incubatedCount || typeof _hb.daily.incubatedCount !== 'object') {
            _hb.daily.incubatedCount = { physics: 0, chemistry: 0, maths: 0 };
        }
        const curInc = _hb.daily.incubatedCount[subj] || 0;
        const totalInc = (_hb.daily.incubatedCount.physics || 0) + (_hb.daily.incubatedCount.chemistry || 0) + (_hb.daily.incubatedCount.maths || 0);
        if (curInc >= INCUBATE_DAILY_CAP || totalInc >= INCUBATE_GLOBAL_DAILY_CAP) {
            return { credited: false, reason: 'daily-cap', subject: subj, weight: 0, hoursAdded: 0 };
        }
        weight = round2(baseWeight * INCUBATE_ADVANCE_RATIO);
        if (substance === 'low') {
            weight = Math.min(weight, 0.25);
            pushReason('low-substance');
        }
        if (incKey) _hb.daily.creditedIds.push(incKey);
        _hb.daily.incubatedCount[subj] = curInc + 1;
        if (q && typeof q === 'object') {
            q._hbIncubateAdvanceRatio = INCUBATE_ADVANCE_RATIO;
            q.incubatedAt = new Date(circNowMs).toISOString();
            q.incubateUntil = new Date(circNowMs + INCUBATE_COOLDOWN_MS).toISOString();
        }
    } else if (kind === 'dissection') {
        const reason = String((opts && opts.reason) ?? (q && q.errorReason) ?? '').trim();
        const note = String((opts && opts.note) ?? (q && q.dissectionNote) ?? '').trim();
        const quickTag = Boolean(opts && opts.quickTag);
        const minNoteLen = quickTag ? 12 : 30;
        const minWords = quickTag ? 3 : 5;
        if (!reason || !_hasRealNoteEntropy(note, minNoteLen, minWords)) {
            return { credited: false, reason: 'dissection-incomplete', subject: subj, weight: 0, hoursAdded: 0 };
        }
        const dissectKey = qid ? `dissect:${qid}` : null;
        if (qid && (_hb.daily.creditedIds.includes(qid) || _hb.daily.creditedIds.includes(dissectKey))) {
            return { credited: false, reason: 'duplicate', subject: subj };
        }
        const todayKey = _safeTodayKey(circNowMs);
        if (q && q._hbBlitzFailedDay && q._hbBlitzFailedDay === todayKey) {
            return { credited: false, reason: 'blitz-fail-dissect', antiExploitReason: 'blitz-fail-dissect', subject: subj, weight: 0, hoursAdded: 0 };
        }
        const baseThresh = _getTimeThresholds(subj, tier, q, false);
        const dissectMinSecs = Math.max(subj === 'chemistry' ? 6 : 12, Math.round(baseThresh.hard * 0.5));
        if (activeSecs < dissectMinSecs) {
            return { credited: false, reason: 'blitz-floor', antiExploitReason: 'blitz-floor', subject: subj, weight: 0, hoursAdded: 0 };
        }
        const prevIncRatio = clamp(Number(q && q._hbIncubateAdvanceRatio) || 0, 0, 0.70);
        weight = round2(baseWeight * Math.max(0, round3(0.70 - prevIncRatio)));
        if (substance === 'low') {
            weight = Math.min(weight, 0.25);
            pushReason('low-substance');
        }
        if (dissectKey) _hb.daily.creditedIds.push(dissectKey);
        if (q && typeof q === 'object') {
            q._hbVaultLocked30 = true;
            q._hbIncubateAdvanceRatio = 0;
            q.incubateUntil = null;
            if (note) q.dissectionNote = note;
        }
        const priorCreated = q && q.createdAt && Number.isFinite(Date.parse(q.createdAt)) && _safeTodayKey(Date.parse(q.createdAt)) < todayKey;
        const priorReviewed = q && q.lastReviewedAt && Number.isFinite(Date.parse(q.lastReviewedAt)) && _safeTodayKey(Date.parse(q.lastReviewedAt)) < todayKey;
        isVaultEveningExempt = Boolean(opts && opts.fromVaultDrawer) && Boolean(priorCreated || priorReviewed);
    } else {
        if (qid && _hb.daily.creditedIds.includes(qid)) {
            return { credited: false, reason: 'duplicate', subject: subj };
        }
        const isVault30 = Boolean(q && q._hbVaultLocked30);
        const wasAlreadySolved = !isVault30 && Boolean(
            (opts && opts.wasAlreadySolved !== undefined)
                ? opts.wasAlreadySolved
                : (q && (q._hbEverSolved || (q.solveCount || 0) > 0))
        );
        const isDue = Boolean(
            opts && opts.isDue !== undefined
                ? opts.isDue
                : (q && q.nextReviewAt ? getDueStatus(q).status === 'ready' : isVault30)
        );
        const isRematchPass = Boolean(opts && opts.isRematchPass);

        if (isVault30 && !isDue && !isRematchPass) {
            return { credited: false, reason: 'not-due', subject: subj, weight: 0, hoursAdded: 0 };
        }
        if (!isVault30 && wasAlreadySolved && !isDue) {
            return { credited: false, reason: 'repeat-not-due', subject: subj, weight: 0, hoursAdded: 0 };
        }
        if (opts && opts.fromVaultDrawer && q && q._hbManualVaultEntry && q.createdAt && Number.isFinite(Date.parse(q.createdAt))) {
            if ((circNowMs - Date.parse(q.createdAt)) < MANUAL_VAULT_MATURE_MS) {
                return { credited: false, reason: 'vault-immature', antiExploitReason: 'vault-immature', subject: subj, weight: 0, hoursAdded: 0 };
            }
        }

        const isFreshSolve = !isVault30 && !wasAlreadySolved;
        if (isFreshSolve) {
            _hb.recentContentHashes = _normalizeContentHashes(_hb.recentContentHashes, effNow);
            cHash = _computeContentHash(q);
            if (cHash && _hb.recentContentHashes.some(x => x && x.h === cHash)) {
                return { credited: false, reason: 'duplicate-content', antiExploitReason: 'duplicate-content', subject: subj, weight: 0, hoursAdded: 0 };
            }
        }

        const isIncubateRetry = Boolean(
            q && (Number(q._hbIncubateAdvanceRatio) > 0 || (q.incubateUntil && Number.isFinite(Date.parse(q.incubateUntil)) && Date.parse(q.incubateUntil) <= circNowMs))
        );
        const isReducedFloor = Boolean(
            isVault30 ||
            (wasAlreadySolved && isDue) ||
            isRematchPass ||
            isIncubateRetry ||
            (opts && opts.isParkedResume) ||
            (opts && opts.isBounty)
        );

        const { hard, full, midCap } = _getTimeThresholds(subj, tier, q, isReducedFloor);
        if (activeSecs < hard) {
            return { credited: false, reason: 'blitz-floor', antiExploitReason: 'blitz-floor', subject: subj, weight: 0, hoursAdded: 0 };
        }

        let escrowRatio = 1.00;
        if (isVault30) {
            escrowRatio = 0.30;
            const todayKey = _safeTodayKey(circNowMs);
            const createdPriorDay = !q.createdAt || !Number.isFinite(Date.parse(q.createdAt)) || _safeTodayKey(Date.parse(q.createdAt)) < todayKey;
            isVaultEveningExempt = !isRematchPass && createdPriorDay;
        } else if (wasAlreadySolved && isDue) {
            escrowRatio = 0.50;
            isVaultEveningExempt = true;
        } else {
            const prevIncRatio = clamp(Number(q && q._hbIncubateAdvanceRatio) || 0, 0, 0.99);
            escrowRatio = Math.max(0, round3(1.00 - prevIncRatio));
        }

        weight = round2(baseWeight * escrowRatio);
        if (activeSecs < full) {
            const isFreshCreated = q && q.createdAt && Number.isFinite(Date.parse(q.createdAt)) && (circNowMs - Date.parse(q.createdAt)) < 10 * 60 * 1000;
            const isSuspiciousFresh = isFreshCreated && (tier === 'UNCAL' || q.stampBatchSuspiciousDistribution || q.stampBatchSuspiciousStdev);
            const floorFrac = isSuspiciousFresh ? 0.25 : 0.30;
            const rampMult = clamp(floorFrac + (1 - floorFrac) * ((activeSecs - hard) / Math.max(1, full - hard)), floorFrac, 1.0);
            weight = round2(weight * rampMult);
            if (midCap != null) {
                const applyMidCap = (tier === 'T5' || tier === 'T6' || tier === 'T7') || activeSecs < (isReducedFloor ? 22 : 45);
                if (applyMidCap) weight = Math.min(weight, round2(midCap * escrowRatio));
            }
            pushReason('tier-time-cap');
        }

        if (q && q._hbAnswerPeeked) {
            weight = round2(weight * 0.25);
            pushReason('answer-peeked');
        } else if (opts && opts.isMcqSelfReportBypass) {
            weight = round2(weight * 0.50);
            pushReason('mcq-self-report');
        }

        if (substance === 'low') {
            weight = Math.min(weight, 0.25);
            pushReason('low-substance');
        }

        if (!_hb.daily.recentSolveTs || typeof _hb.daily.recentSolveTs !== 'object') {
            _hb.daily.recentSolveTs = { physics: [], chemistry: [], maths: [] };
        }
        _hb.daily.recentSolveTs[subj] = _normalizeTsList(_hb.daily.recentSolveTs[subj], effNow - VELOCITY_WINDOW_MS, 40);
        if (_hb.daily.recentSolveTs[subj].length >= (VELOCITY_MAX_SOLVES[subj] || 6)) {
            weight = round2(weight * VELOCITY_THROTTLE_MULT);
            pushReason('velocity-throttle');
        }

        const isMcq = Boolean(q && (q.type === 'mcq' || (Array.isArray(q.options) && q.options.length > 0)));
        if (isMcq && effNow < (_hb.daily.sprayLockUntil || 0)) {
            weight = round2(weight * SPRAY_LOCK_MULT);
            pushReason('spray-lock');
        }

        const isEasyTier = isFreshSolve && (
            tier === 'T1' || tier === 'T2' ||
            (tier === 'UNCAL' && _hasCalibratedHigherTierInBank(subj))
        );
        if (isEasyTier) {
            if (!_hb.daily.easyUnits || typeof _hb.daily.easyUnits !== 'object') {
                _hb.daily.easyUnits = { physics: 0, chemistry: 0, maths: 0 };
            }
            const usedEasy = Number(_hb.daily.easyUnits[subj]) || 0;
            const fullLim = EASY_BUDGET_FULL[subj] || 5.0;
            const hardCap = EASY_BUDGET_HARD_CAP[subj] || 6.5;
            const overUnit = EASY_OVER_UNIT[subj] || 0.20;
            if (usedEasy >= hardCap) {
                return { credited: false, reason: 'easy-budget', antiExploitReason: 'easy-budget', subject: subj, weight: 0, hoursAdded: 0 };
            }
            if (usedEasy >= fullLim) {
                weight = Math.min(weight, overUnit, round2(hardCap - usedEasy));
                pushReason('easy-budget');
            } else if (usedEasy + weight > fullLim) {
                const fullPart = round2(fullLim - usedEasy);
                const overPart = Math.min(round2(weight - fullPart), overUnit, round2(hardCap - fullLim));
                weight = round2(fullPart + Math.max(0, overPart));
                pushReason('easy-budget');
            }
            addEasyUnits = weight;
        }

        recordSolveVelocity = true;
        onCommitMutateQ = () => {
            if (q && typeof q === 'object') {
                if (isVault30) q._hbVaultLocked30 = false;
                q._hbEverSolved = true;
                if (isFreshSolve) {
                    q._hbIncubateAdvanceRatio = 0;
                    q.incubateUntil = null;
                }
            }
        };
    }

    if (onCommitMutateQ) onCommitMutateQ();
    if (qid && kind === 'solve') _hb.daily.creditedIds.push(qid);
    if (recordSolveVelocity) {
        if (!_hb.daily.recentSolveTs || typeof _hb.daily.recentSolveTs !== 'object') {
            _hb.daily.recentSolveTs = { physics: [], chemistry: [], maths: [] };
        }
        _hb.daily.recentSolveTs[subj] = _normalizeTsList([...(_hb.daily.recentSolveTs[subj] || []), effNow], effNow - VELOCITY_WINDOW_MS, 40);
    }
    if (addEasyUnits > 0) {
        if (!_hb.daily.easyUnits || typeof _hb.daily.easyUnits !== 'object') {
            _hb.daily.easyUnits = { physics: 0, chemistry: 0, maths: 0 };
        }
        _hb.daily.easyUnits[subj] = round2((_hb.daily.easyUnits[subj] || 0) + addEasyUnits);
    }
    if (cHash) {
        _hb.recentContentHashes = _normalizeContentHashes([...(_hb.recentContentHashes || []), { h: cHash, ts: effNow }], effNow);
    }

    const circ = getCircadianContext(circNowMs, { isVaultEveningExempt, fromExplicitNow: explicitNow });

    if (!_hb.daily.effectiveUnits || typeof _hb.daily.effectiveUnits !== 'object') {
        _hb.daily.effectiveUnits = {
            physics: Number(_hb.daily.units.physics) || 0,
            chemistry: Number(_hb.daily.units.chemistry) || 0,
            maths: Number(_hb.daily.units.maths) || 0,
        };
    }
    if (!_hb.daily.morningRawUnits || typeof _hb.daily.morningRawUnits !== 'object') {
        _hb.daily.morningRawUnits = { physics: 0, chemistry: 0, maths: 0 };
    }

    const floor = _getEffectiveSubjectFloor(subj, circNowMs);
    const rawCap = _getEffectiveSubjectCap(subj, circNowMs);
    const morningCap = round2(floor * MORNING_BONUS_FLOOR_RATIO);
    const prevRaw = _hb.daily.units[subj] || 0;
    const billableRaw = Math.max(0, Math.min(weight, rawCap - prevRaw));

    let effectiveWeight = 0;
    if (circ.window === 'morning') {
        const prevMorn = _hb.daily.morningRawUnits[subj] || 0;
        const bonusPart = Math.max(0, Math.min(billableRaw, morningCap - prevMorn));
        const normalPart = Math.max(0, billableRaw - bonusPart);
        effectiveWeight = bonusPart * circ.multiplier + normalPart;
        _hb.daily.morningRawUnits[subj] = round2(prevMorn + billableRaw);
    } else {
        effectiveWeight = billableRaw * circ.multiplier;
    }

    _hb.daily.units[subj] = round2(prevRaw + weight);
    _hb.daily.effectiveUnits[subj] = round2((_hb.daily.effectiveUnits[subj] || 0) + effectiveWeight);
    const hoursAdded = _applyDailyRechargeDelta(circNowMs);
    _invalidatePaceProfileCache();
    _pulseBoost = 1.0;
    _pendingShockwave = true;
    try { HeartbeatAudio.playChamberLoad(); } catch (_) {}
    _saveState();
    _refreshHudAndVitals();

    return {
        credited: true,
        kind,
        subject: subj,
        weight,
        effectiveWeight: round2(effectiveWeight),
        multiplier: billableRaw > 0 ? round2(effectiveWeight / billableRaw) : circ.multiplier,
        circadianWindow: circ.window,
        hoursAdded,
        antiExploitReason: antiExploitReasons[0] || null,
        antiExploitReasons,
    };
}

/**
 * Credit completed Deep Pact block minutes toward Persistence & Reservoir.
 * Scaled dynamically by weakest-subject unit progress (minP) so all 3 subjects
 * must advance toward daily target before full Pact escrow releases.
 */
export function recordPactBlock(mins, subj, opts = {}) {
    const effNow = (opts && Number.isFinite(opts.nowMs)) ? opts.nowMs : Date.now();
    if (_hb.sleep && _hb.sleep.active && effNow < (_hb.sleep.endsAt || 0)) {
        wakeFromSleepSeal(effNow, { auto: true, skipTick: true });
    }
    tickClock(effNow);
    if (_hb.flatlined || _hb.reservoirHours <= 0) return { credited: false, reason: 'flatlined' };
    const cleanMins = Math.max(0, Number(mins) || 0);
    if (cleanMins <= 0) return { credited: false, reason: 'zero-mins' };

    _hb.daily.pactMins = round2((_hb.daily.pactMins || 0) + cleanMins);
    const hoursAdded = _applyDailyRechargeDelta(effNow);
    _invalidatePaceProfileCache();
    _pulseBoost = 1.0;
    _pendingShockwave = true;
    try { HeartbeatAudio.playChamberLoad(); } catch (_) {}
    _saveState();
    _refreshHudAndVitals();

    return { credited: true, mins: cleanMins, subject: subj || null, hoursAdded };
}

// ── Vitals & Continuous 5-Stage Spectrum ────────────────────────────────────
export function interpolateSpectrum(reservoirHours) {
    const ratio = clamp((Number(reservoirHours) || 0) / MAX_RESERVOIR_HOURS, 0, 1);
    let lo = SPECTRUM_STOPS[0];
    let hi = SPECTRUM_STOPS[SPECTRUM_STOPS.length - 1];
    for (let i = 0; i < SPECTRUM_STOPS.length - 1; i++) {
        if (ratio >= SPECTRUM_STOPS[i].r && ratio <= SPECTRUM_STOPS[i + 1].r) {
            lo = SPECTRUM_STOPS[i];
            hi = SPECTRUM_STOPS[i + 1];
            break;
        }
    }
    const span = Math.max(0.0001, hi.r - lo.r);
    const t = clamp((ratio - lo.r) / span, 0, 1);

    let stageName = 'ARTERIAL CRIMSON';
    if (ratio >= 0.80) stageName = 'XENON WHITE';
    else if (ratio >= 0.53) stageName = 'ION SILVER';
    else if (ratio >= 0.27) stageName = 'UV LASER';
    else if (ratio >= 0.10) stageName = 'AMBER ARC';

    const edge = lerpVec3(lo.edge, hi.edge, t);
    const accent = lerpVec3(lo.accent, hi.accent, t);
    const css = ratio >= 0.80 ? '#bce4ff' : ratio >= 0.53 ? '#86a2ff' : ratio >= 0.27 ? '#a864ff' : ratio >= 0.10 ? '#ff9436' : '#ff2b3d';

    return {
        name: stageName,
        core: lerpVec3(lo.core, hi.core, t),
        edge,
        accent,
        css,
    };
}

function _computeVitalsSnapshot(effNow, opts = {}) {
    const explicitNow = Boolean(opts.explicitNow);
    const readOnly = Boolean(opts.readOnly);
    const targetKey = _safeTodayKey(effNow);
    let daily = _hb.daily;
    if (!readOnly) {
        _ensureTodayBucket(effNow);
        daily = _hb.daily;
    } else if (!daily || daily.date !== targetKey) {
        daily = _freshDaily(targetKey);
    }

    const reservoirHours = clamp(_hb.reservoirHours, 0, LEGACY_MAX_RESERVOIR_HOURS);
    const reservoirRatio = clamp(reservoirHours / MAX_RESERVOIR_HOURS, 0, 1);

    const uP = (daily.units && daily.units.physics) || 0;
    const uC = (daily.units && daily.units.chemistry) || 0;
    const uM = (daily.units && daily.units.maths) || 0;
    const totalUnits = uP + uC + uM;
    const pactMins = daily.pactMins || 0;

    const fP = _getEffectiveSubjectFloor('physics', effNow);
    const fC = _getEffectiveSubjectFloor('chemistry', effNow);
    const fM = _getEffectiveSubjectFloor('maths', effNow);
    const totalTarget = round2(fP + fC + fM);
    const pactTargetMins = _getEffectivePactTarget(effNow);
    const pactCapMins = _getEffectivePactCap(effNow);

    const pP = clamp(uP / fP, 0, 1);
    const pC = clamp(uC / fC, 0, 1);
    const pM = clamp(uM / fM, 0, 1);
    const avgP = (pP + pC + pM) / 3;
    const minP = Math.min(pP, pC, pM);
    const parity = avgP > 0 ? clamp(minP / avgP, 0, 1) : 0;

    // 1. Speed (0.05..1.00): Reservoir Life Remaining
    const speed = clamp(0.05 + 0.95 * reservoirRatio, 0.05, 1.0);

    // 2. Luminescence (0.00..1.00): 3-Subject Balance & Parity
    // Smooth cold-start blend across the weakest floor so first morning solve never cliffs.
    const rawTodayLum = clamp(0.35 * avgP + 0.65 * minP, 0, 1);
    const dNow = new Date(effNow);
    const rawHour = dNow.getHours() + dNow.getMinutes() / 60;
    const hoursIntoDay = (rawHour - 4 + 24) % 24;
    const morningFade = clamp(1 - hoursIntoDay / 12, 0, 1);
    const morningCarry = (_hb.lastParity || 0) * morningFade * 0.72;
    const carryWeight = clamp(1 - totalUnits / Math.min(fP, fC, fM), 0, 1);
    const luminescenceScore = clamp(
        Math.max(rawTodayLum, morningCarry * carryWeight + rawTodayLum * (1 - carryWeight)),
        0,
        1
    );

    // 3. Persistence (0.00..1.00 normalized -> 0.35..0.88 crisp KLSR trail): Deep Pact + Weighted Output
    const rawTodayPers = clamp(
        0.55 * Math.min(1, pactMins / pactTargetMins) +
        0.45 * Math.min(1, totalUnits / totalTarget),
        0,
        1
    );
    let persistenceScore = rawTodayPers;
    if (totalUnits === 0 && pactMins === 0) {
        const ageHours = Math.max(0, (effNow - (_hb.seededAt || effNow)) / 3600000);
        if (ageHours < 6) {
            const seedFade = clamp(1 - ageHours / 6, 0, 1);
            persistenceScore = clamp(Math.max(rawTodayPers, reservoirRatio * seedFade * 0.7), 0, 1);
        }
    }
    const klsrPersistence = 0.35 + persistenceScore * 0.53;

    // 4. Spread (0.00..0.50 max, reverse collapse): 0.50 at full cap, 0.00 at 0h
    const spread = round2(0.50 * reservoirRatio);

    const spectrum = interpolateSpectrum(reservoirHours);

    const cappedPactMins = Math.min(pactCapMins, pactMins);
    const rawPactHours = cappedPactMins * (PACT_TARGET_HOURS / pactTargetMins);
    const creditedPactHours = daily.creditedPactHours || 0;
    const lockedPactHours = round2(Math.max(0, rawPactHours - creditedPactHours));
    const subjEntries = [
        { key: 'physics', label: 'Physics', u: uP, r: pP },
        { key: 'chemistry', label: 'Chemistry', u: uC, r: pC },
        { key: 'maths', label: 'Maths', u: uM, r: pM },
    ].sort((a, b) => (a.r - b.r) || (a.u - b.u));
    const weakestSubject = subjEntries[0].label;

    const pending = (_hb.leash && Array.isArray(_hb.leash.pendingDays)) ? _hb.leash.pendingDays : [];
    const pendingCount = pending.length;
    const floors = { physics: fP, chemistry: fC, maths: fM };
    const baseFloors = {
        physics: _getSubjectFloor('physics'),
        chemistry: _getSubjectFloor('chemistry'),
        maths: _getSubjectFloor('maths'),
    };
    const caps = {
        physics: _getEffectiveSubjectCap('physics', effNow),
        chemistry: _getEffectiveSubjectCap('chemistry', effNow),
        maths: _getEffectiveSubjectCap('maths', effNow),
    };
    const hoursPerUnit = {
        physics: round3(SUBJECT_TARGET_HOURS / fP),
        chemistry: round3(SUBJECT_TARGET_HOURS / fC),
        maths: round3(SUBJECT_TARGET_HOURS / fM),
    };
    const trailingAvgs = pendingCount > 0
        ? {
            physics: _trimmedMean(pending.map(d => (d.units && d.units.physics) || 0)),
            chemistry: _trimmedMean(pending.map(d => (d.units && d.units.chemistry) || 0)),
            maths: _trimmedMean(pending.map(d => (d.units && d.units.maths) || 0)),
        }
        : null;
    const projectedFloors = {
        physics: trailingAvgs ? _computeNextSubjectFloor(baseFloors.physics, trailingAvgs.physics) : baseFloors.physics,
        chemistry: trailingAvgs ? _computeNextSubjectFloor(baseFloors.chemistry, trailingAvgs.chemistry) : baseFloors.chemistry,
        maths: trailingAvgs ? _computeNextSubjectFloor(baseFloors.maths, trailingAvgs.maths) : baseFloors.maths,
    };
    const leash = {
        epoch: (_hb.leash && Number(_hb.leash.epoch)) || 1,
        dayInEpoch: clamp(pendingCount + 1, 1, LEASH_EPOCH_DAYS),
        epochDays: LEASH_EPOCH_DAYS,
        pendingCount,
        floors,
        baseFloors,
        caps,
        hoursPerUnit,
        totalTarget,
        pactTargetMins,
        pactCapMins,
        trailingAvgs,
        projectedFloors,
        lastCalibration: (_hb.leash && _hb.leash.lastCalibration) || null,
    };
    const mesocycle = getMesocycleStatus(effNow);
    const sleepSeal = getSleepSealStatus(effNow);

    const pactFrozen = isDecayFrozen(effNow);
    const sleepFrozen = isSleepFreezeTime(effNow);
    const frozen = pactFrozen || sleepFrozen;
    const freezeReason = pactFrozen ? 'pact' : (sleepFrozen ? 'sleep' : null);
    const circadian = getCircadianContext(effNow, { fromExplicitNow: explicitNow });
    const mornRaw = (daily && daily.morningRawUnits) || { physics: 0, chemistry: 0, maths: 0 };
    const effUnitsObj = (daily && daily.effectiveUnits) || { physics: uP, chemistry: uC, maths: uM };
    const creditedSubjObj = (daily && daily.creditedSubjHours) || { physics: 0, chemistry: 0, maths: 0 };

    return {
        reservoirHours,
        maxReservoirHours: MAX_RESERVOIR_HOURS,
        reservoirRatio,
        frozen,
        pactFrozen,
        sleepFrozen,
        freezeReason,
        circadian,
        flatlined: Boolean(_hb.flatlined || reservoirHours <= 0),
        speed: round2(speed),
        luminescence: round2(luminescenceScore),
        persistence: round2(persistenceScore),
        klsrPersistence,
        klsrLuminescence: 0.42 + luminescenceScore * 1.48,
        spread,
        spectrum,
        parity: round2(parity),
        minP: round2(minP),
        pactMultiplier: round2(0.25 + 0.75 * minP),
        lockedPactHours,
        weakestSubject,
        units: { physics: round2(uP), chemistry: round2(uC), maths: round2(uM) },
        effectiveUnits: {
            physics: round2(effUnitsObj.physics || 0),
            chemistry: round2(effUnitsObj.chemistry || 0),
            maths: round2(effUnitsObj.maths || 0),
        },
        morningRawUnits: {
            physics: round2(mornRaw.physics || 0),
            chemistry: round2(mornRaw.chemistry || 0),
            maths: round2(mornRaw.maths || 0),
        },
        totalUnits: round2(totalUnits),
        pactMins: round2(pactMins),
        creditedPactHours: round2(creditedPactHours),
        creditedSubjHours: {
            physics: round2(creditedSubjObj.physics || 0),
            chemistry: round2(creditedSubjObj.chemistry || 0),
            maths: round2(creditedSubjObj.maths || 0),
        },
        creditedHoursToday: round2(
            (creditedSubjObj.physics || 0) +
            (creditedSubjObj.chemistry || 0) +
            (creditedSubjObj.maths || 0) +
            (creditedPactHours || 0)
        ),
        leash,
        mesocycle,
        sleepSeal,
    };
}

export function getVitals(nowMs) {
    const explicitNow = nowMs !== undefined && Number.isFinite(nowMs);
    const effNow = explicitNow ? nowMs : Date.now();
    return _computeVitalsSnapshot(effNow, { explicitNow, readOnly: false });
}

export function getLeashStatus() {
    return getVitals().leash;
}

export function getDiagnosticPrescription(v = getVitals()) {
    const floors = (v.leash && v.leash.floors) || {
        physics: DAILY_UNIT_TARGET,
        chemistry: DAILY_UNIT_TARGET,
        maths: DAILY_UNIT_TARGET,
    };
    const pactTargetMins = (v.leash && v.leash.pactTargetMins) || DAILY_PACT_TARGET_MINS;
    const isDeload = Boolean(v.mesocycle && v.mesocycle.isDeload);
    const showResumeTomorrow = Boolean(isDeload && v.mesocycle && v.mesocycle.showResumeTomorrowNote);
    const gaps = {
        physics: Math.max(0, round2(floors.physics - v.units.physics)),
        chemistry: Math.max(0, round2(floors.chemistry - v.units.chemistry)),
        maths: Math.max(0, round2(floors.maths - v.units.maths)),
        pactMins: Math.max(0, Math.round(pactTargetMins - v.pactMins)),
    };

    const ratios = [
        { name: 'Physics', r: v.units.physics / floors.physics, gap: gaps.physics },
        { name: 'Chemistry', r: v.units.chemistry / floors.chemistry, gap: gaps.chemistry },
        { name: 'Maths', r: v.units.maths / floors.maths, gap: gaps.maths },
    ];
    ratios.sort((a, b) => a.r - b.r);
    const maxR = Math.max(ratios[0].r, ratios[1].r, ratios[2].r);
    const minR = ratios[0].r;
    const lagging = ratios.filter(x => x.gap > 0 && (maxR - x.r > 0.2 || x.r < 0.5)).map(x => x.name);

    const multPct = Math.round((v.pactMultiplier ?? (0.25 + 0.75 * (v.minP || 0))) * 100);
    const lockNote = (!isDeload && v.lockedPactHours > 0.05)
        ? ` (+${v.lockedPactHours.toFixed(2)}h LOCKED — feed ${v.weakestSubject} to release)`
        : '';

    let verdict = '';
    let critical = false;
    if (v.reservoirHours < 4.0 && !isDeload) {
        critical = true;
        verdict = `CRITICAL RESERVOIR (${v.reservoirHours.toFixed(1)}h left). Complete ${gaps.pactMins > 0 ? gaps.pactMins + 'm Pact + ' : ''}balanced P/C/M solves or Error-Matrix dissections immediately to avert total data wipe.${lockNote}`;
    } else if (maxR - minR > 0.22 && lagging.length > 0) {
        verdict = isDeload
            ? `3-SUBJECT IMBALANCE: ${lagging.join(' & ')} lagging behind 70% recovery targets.${showResumeTomorrow ? ' Live Fire resumes tomorrow at full health.' : ''}`
            : `3-SUBJECT IMBALANCE: ${lagging.join(' & ')} lagging. Luminescence & Pact recharge multiplier (${multPct}%) are throttled until all 3 subjects advance.${lockNote}`;
    } else if (gaps.pactMins > 0 && v.persistence < 0.7) {
        verdict = isDeload
            ? `ENDURANCE DEFICIT: ${gaps.pactMins}m of Deload Lock-In Pact blocks remaining today.${showResumeTomorrow ? ' Live Fire resumes tomorrow at full health.' : ''}`
            : `ENDURANCE DEFICIT: ${gaps.pactMins}m of completed Lock-In Pact blocks remaining today to maximize Persistence and seal the +4.0h focus injection.${lockNote}`;
    } else if (gaps.physics > 0 || gaps.chemistry > 0 || gaps.maths > 0) {
        const parts = [];
        if (gaps.physics > 0) parts.push(`${gaps.physics}u Phys`);
        if (gaps.chemistry > 0) parts.push(`${gaps.chemistry}u Chem`);
        if (gaps.maths > 0) parts.push(`${gaps.maths}u Math`);
        verdict = isDeload
            ? `DELOAD 70% TARGETS: Need ${parts.join(', ')}${gaps.pactMins > 0 ? ` + ${gaps.pactMins}m Pact` : ''} to complete today's recovery volume.${showResumeTomorrow ? ' Live Fire resumes tomorrow at full health.' : ''}`
            : `DAILY STANDARD INCOMPLETE: Need ${parts.join(', ')}${gaps.pactMins > 0 ? ` + ${gaps.pactMins}m Pact` : ''} to hit +13.0h base.${lockNote}`;
    } else {
        verdict = isDeload
            ? `DELOAD 70% CLEARED: Recovery volume complete for today.${showResumeTomorrow ? ' Live Fire resumes tomorrow at full health.' : ''}`
            : `DAILY STANDARD CLEARED (+13.0h base locked). Overflow units & Pact blocks recover lost reservoir life up to +16.4h/day.`;
    }

    return { gaps, verdict, critical };
}

// ── Mortality Forecast & Circadian Window Disclaimer Engine ─────────────────
const SHORT_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function _escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function _formatClockHHMM(ms) {
    if (!Number.isFinite(ms)) return '--:--';
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function _formatDeathStamp(ms, nowMs) {
    if (ms == null || !Number.isFinite(ms)) return 'STABLE';
    const d = new Date(ms);
    const n = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
    const hhmm = _formatClockHHMM(ms);
    const dayDiff = Math.round(
        (new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime() -
         new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12).getTime()) / 86400000
    );
    if (dayDiff <= 0) return `TODAY ${hhmm}`;
    if (dayDiff === 1) return `TOMORROW ${hhmm}`;
    if (dayDiff <= 6) return `${SHORT_DAYS[d.getDay()]} ${hhmm}`;
    return `${String(d.getDate()).padStart(2, '0')} ${SHORT_MONTHS[d.getMonth()]} ${hhmm}`;
}

function _formatCountdownShort(ms) {
    const totalMins = Math.max(0, Math.floor((Number(ms) || 0) / 60000));
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/**
 * Exact analytical inverse of computeDrainableMs(fromMs, toMs):
 * advances fromMs by `wakingHours` of waking time, skipping active/scheduled
 * sleep-freeze windows (active Sleep Seal, past seals, or 00:00–08:00 proxy).
 */
export function advanceWakingMs(fromMs, wakingHours, opts = {}) {
    if (!Number.isFinite(fromMs)) return Date.now();
    if (!Number.isFinite(wakingHours) || wakingHours <= 0) return Math.round(fromMs);
    const sleepState = (opts && opts.sleepState) ? opts.sleepState : _hb.sleep;
    let remMs = Math.min(wakingHours, 365 * 16) * 3600000;
    let cursor = fromMs;
    const startNight = _addCalendarDays(_sleepNightKey(fromMs), -1);
    for (let i = 0; i <= 410; i++) {
        const nk = i === 0 ? startNight : _addCalendarDays(startNight, i);
        const interval = _getSleepFreezeIntervalForNight(nk, sleepState, { proxyFutureFlex: true });
        if (!interval) continue;
        const [fStart, fEnd] = interval;
        if (fEnd <= cursor) continue;
        const wakingBeforeFreeze = Math.max(0, fStart - cursor);
        if (remMs <= wakingBeforeFreeze) {
            return Math.round(cursor + remMs);
        }
        remMs -= wakingBeforeFreeze;
        cursor = Math.max(cursor, fEnd);
    }
    return Math.round(cursor);
}

function _getCircadianWindowSchedule(nowMs) {
    const dt = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const d = dt.getDate();
    const h = dt.getHours();
    const mins = h * 60 + dt.getMinutes();

    if (h === 4) {
        return {
            band: 'pre-morning',
            window: 'night',
            multiplier: LATE_NIGHT_MULTIPLIER,
            label: '04:00–05:00',
            isPreMorningWait: true,
            windowStartMs: new Date(y, m, d, 4, 0, 0, 0).getTime(),
            windowEndMs: new Date(y, m, d, 5, 0, 0, 0).getTime(),
            eodMs: new Date(y, m, d + 1, 0, 0, 0, 0).getTime(),
            afterFreshMult: MORNING_MULTIPLIER,
            nextWindowLabel: '×1.20 MORNING',
            quotaMode: 'wait-morning',
            afterClockRangeLabel: '05:00–24:00',
            afterStartHour: 5,
            currentHourFloat: h + dt.getMinutes() / 60,
        };
    }
    if (h >= MORNING_BONUS_START_HOUR && h < MORNING_BONUS_END_HOUR) {
        return {
            band: 'morning',
            window: 'morning',
            multiplier: MORNING_MULTIPLIER,
            label: '05:00–14:00',
            isPreMorningWait: false,
            windowStartMs: new Date(y, m, d, 5, 0, 0, 0).getTime(),
            windowEndMs: new Date(y, m, d, 14, 0, 0, 0).getTime(),
            eodMs: new Date(y, m, d + 1, 0, 0, 0, 0).getTime(),
            afterFreshMult: 1.00,
            nextWindowLabel: '×1.00 NEUTRAL',
            quotaMode: 'morning-cap',
            afterClockRangeLabel: '14:00–24:00',
            afterStartHour: 14,
            currentHourFloat: h + dt.getMinutes() / 60,
        };
    }
    if (h >= MORNING_BONUS_END_HOUR && h < EVENING_DRAG_START_HOUR) {
        return {
            band: 'neutral',
            window: 'neutral',
            multiplier: 1.00,
            label: '14:00–17:00',
            isPreMorningWait: false,
            windowStartMs: new Date(y, m, d, 14, 0, 0, 0).getTime(),
            windowEndMs: new Date(y, m, d, 17, 0, 0, 0).getTime(),
            eodMs: new Date(y, m, d + 1, 0, 0, 0, 0).getTime(),
            afterFreshMult: EVENING_MULTIPLIER,
            nextWindowLabel: '×0.70 EVENING',
            quotaMode: 'floor',
            afterClockRangeLabel: '17:00–24:00',
            afterStartHour: 17,
            currentHourFloat: h + dt.getMinutes() / 60,
        };
    }
    if (h >= EVENING_DRAG_START_HOUR) {
        const endMs = new Date(y, m, d + 1, 0, 0, 0, 0).getTime();
        return {
            band: 'evening',
            window: 'evening',
            multiplier: EVENING_MULTIPLIER,
            label: '17:00–00:00',
            isPreMorningWait: false,
            windowStartMs: new Date(y, m, d, 17, 0, 0, 0).getTime(),
            windowEndMs: endMs,
            eodMs: endMs,
            afterFreshMult: LATE_NIGHT_MULTIPLIER,
            nextWindowLabel: '00:00 SLEEP',
            quotaMode: 'floor',
            afterClockRangeLabel: '17:00–24:00',
            afterStartHour: 24,
            currentHourFloat: h + dt.getMinutes() / 60,
        };
    }
    if (h === 0 && mins < LATE_NIGHT_START_MIN) {
        return {
            band: 'evening-late',
            window: 'evening',
            multiplier: EVENING_MULTIPLIER,
            label: '00:00–00:30',
            isPreMorningWait: false,
            windowStartMs: new Date(y, m, d, 0, 0, 0, 0).getTime(),
            windowEndMs: new Date(y, m, d, 0, 30, 0, 0).getTime(),
            eodMs: new Date(y, m, d, 4, 0, 0, 0).getTime(),
            afterFreshMult: LATE_NIGHT_MULTIPLIER,
            nextWindowLabel: '×0.50 NIGHT',
            quotaMode: 'floor',
            afterClockRangeLabel: '00:30–04:00',
            afterStartHour: 24,
            currentHourFloat: 24,
        };
    }
    const rolloverEndMs = new Date(y, m, d, 4, 0, 0, 0).getTime();
    return {
        band: 'night-rollover',
        window: 'night',
        multiplier: LATE_NIGHT_MULTIPLIER,
        label: '00:30–04:00',
        isPreMorningWait: false,
        windowStartMs: new Date(y, m, d, 0, 30, 0, 0).getTime(),
        windowEndMs: rolloverEndMs,
        eodMs: rolloverEndMs,
        afterFreshMult: LATE_NIGHT_MULTIPLIER,
        nextWindowLabel: '04:00 RESET',
        quotaMode: 'floor',
        afterClockRangeLabel: '00:30–04:00',
        afterStartHour: 24,
        currentHourFloat: 24,
    };
}

function _hourCircadianMultiplier(h) {
    if (h >= MORNING_BONUS_START_HOUR && h < MORNING_BONUS_END_HOUR) return MORNING_MULTIPLIER;
    if (h >= MORNING_BONUS_END_HOUR && h < EVENING_DRAG_START_HOUR) return 1.00;
    if (h >= EVENING_DRAG_START_HOUR || h === 0) return EVENING_MULTIPLIER;
    return LATE_NIGHT_MULTIPLIER;
}

function _emptyHourlyBins() {
    const out = [];
    for (let h = 0; h < 24; h++) out.push({ physics: 0, chemistry: 0, maths: 0 });
    return out;
}

function _getHistoricalPaceProfile(effNow, opts = {}) {
    const todayKey = _safeTodayKey(effNow);
    const hasCustomInputs = Boolean(opts && (opts.questionBank !== undefined || opts.leashHistory !== undefined));
    if (!hasCustomInputs && _paceProfileCache.key === todayKey && (Date.now() - _paceProfileCache.builtAt) < 60000 && _paceProfileCache.data) {
        return _paceProfileCache.data;
    }

    const rawLeash = (opts && Array.isArray(opts.leashHistory))
        ? _mergeDayArrays(opts.leashHistory, [], 28)
        : _mergeDayArrays(_hb.leash && _hb.leash.history, _hb.leash && _hb.leash.pendingDays, 28);
    const leashByDate = new Map();
    for (const rec of rawLeash) {
        if (rec && rec.date < todayKey && _daysBetweenKeys(rec.date, todayKey) <= 14) {
            leashByDate.set(rec.date, rec);
        }
    }

    const bank = (opts && Array.isArray(opts.questionBank))
        ? opts.questionBank
        : (AppState && Array.isArray(AppState.questionBank) ? AppState.questionBank : []);

    const vaultDueUnits = { physics: 0, chemistry: 0, maths: 0 };
    const byDay = new Map();
    const aggHourly = _emptyHourlyBins();

    const ensureDay = (dk) => {
        let entry = byDay.get(dk);
        if (!entry) {
            entry = {
                hourly: _emptyHourlyBins(),
                loggedSubj: { physics: 0, chemistry: 0, maths: 0 },
                hasEvents: false,
            };
            byDay.set(dk, entry);
        }
        return entry;
    };

    for (let i = 0; i < bank.length; i++) {
        const q = bank[i];
        if (!q || typeof q !== 'object') continue;
        const s = normSubjKeyStrict(q.subject);
        if (!s) continue;

        const w = getQuestionUnitWeight(q);

        // Count due prior-day Vault items that get x1.00 evening exemption
        let isReadyVault = Boolean(q._hbVaultLocked30);
        if (!isReadyVault && q.status && q.status !== 'unsolved' && q.status !== 'unexecuted') {
            try {
                isReadyVault = Boolean(q.nextReviewAt && getDueStatus(q).status === 'ready');
            } catch (_) {
                isReadyVault = false;
            }
        }
        if (isReadyVault) {
            const createdMs = q.createdAt ? Date.parse(q.createdAt) : NaN;
            const createdBeforeToday = !Number.isFinite(createdMs) || _safeTodayKey(createdMs) < todayKey;
            if (createdBeforeToday) {
                vaultDueUnits[s] = round2(vaultDueUnits[s] + w * (q._hbVaultLocked30 ? 0.30 : 0.50));
            }
        }

        // Scan timestamped solve events over the last 14 completed days
        const logs = Array.isArray(q.historyLogs) ? q.historyLogs : [];
        let matchedLog = false;
        for (let j = 0; j < logs.length; j++) {
            const log = logs[j];
            if (!log || log.result !== 'correct' || !log.timestamp) continue;
            const tMs = typeof log.timestamp === 'number' ? log.timestamp : Date.parse(log.timestamp);
            if (!Number.isFinite(tMs)) continue;
            const dk = _safeTodayKey(tMs);
            if (dk >= todayKey) continue;
            const ageDays = _daysBetweenKeys(dk, todayKey);
            if (ageDays < 1 || ageDays > 14) continue;
            const dt = new Date(tMs);
            const hr = dt.getHours();
            const entry = ensureDay(dk);
            entry.hourly[hr][s] += w;
            entry.loggedSubj[s] += w;
            entry.hasEvents = true;
            aggHourly[hr][s] += w;
            matchedLog = true;
        }
        if (!matchedLog && q.lastSolvedAt) {
            const tMs = typeof q.lastSolvedAt === 'number' ? q.lastSolvedAt : Date.parse(q.lastSolvedAt);
            if (Number.isFinite(tMs)) {
                const dk = _safeTodayKey(tMs);
                const ageDays = _daysBetweenKeys(dk, todayKey);
                if (dk < todayKey && ageDays >= 1 && ageDays <= 14) {
                    const hr = new Date(tMs).getHours();
                    const entry = ensureDay(dk);
                    entry.hourly[hr][s] += w;
                    entry.loggedSubj[s] += w;
                    entry.hasEvents = true;
                    aggHourly[hr][s] += w;
                }
            }
        }
    }

    const dayKeySet = new Set(leashByDate.keys());
    if (dayKeySet.size === 0) {
        for (const dk of byDay.keys()) dayKeySet.add(dk);
    }
    const recordDays = Array.from(dayKeySet).sort().slice(-7);
    const numRecordDays = recordDays.length;

    const aggTotalBySubj = { physics: 0, chemistry: 0, maths: 0 };
    for (let h = 0; h < 24; h++) {
        for (const s of SUBJECTS) aggTotalBySubj[s] += aggHourly[h][s];
    }

    const _wakingShare = (startHour, endHour) => {
        const lo = Math.max(SLEEP_FREEZE_END_HOUR, startHour);
        const hi = Math.min(24, endHour);
        return hi > lo ? (hi - lo) / 16 : 0;
    };

    const _intervalClockHours = (startHour, endHour) => {
        const a = Math.floor(clamp(startHour, 0, 24));
        const b = Math.ceil(clamp(endHour, 0, 24));
        if (b <= a) return [];
        const list = [];
        for (let h = a; h < b; h++) {
            const lo = Math.max(h, startHour);
            const hi = Math.min(h + 1, endHour);
            const frac = clamp(hi - lo, 0, 1);
            if (frac > 0) list.push({ h, frac });
        }
        return list;
    };

    const avgForHourInterval = (startHour, endHour) => {
        const units = { physics: 0, chemistry: 0, maths: 0 };
        const effUnits = { physics: 0, chemistry: 0, maths: 0 };
        let pactMins = 0;
        if (numRecordDays === 0 || startHour >= endHour) {
            return { units, effUnits, pactMins };
        }
        const slices = _intervalClockHours(startHour, endHour);
        const wakingFallback = _wakingShare(startHour, endHour);

        for (const dk of recordDays) {
            const lRec = leashByDate.get(dk);
            const dRec = byDay.get(dk);
            const floorMap = (lRec && lRec.floors) || {
                physics: _getSubjectFloor('physics'),
                chemistry: _getSubjectFloor('chemistry'),
                maths: _getSubjectFloor('maths'),
            };
            let dayTotalUnits = 0;
            let dayIntervalUnits = 0;

            for (const s of SUBJECTS) {
                const lUnits = lRec && lRec.units ? (lRec.units[s] || 0) : 0;
                const loggedTot = dRec ? (dRec.loggedSubj[s] || 0) : 0;
                const morningCap = floorMap[s] * MORNING_BONUS_FLOOR_RATIO;
                let morningUsedBefore = 0;
                if (dRec && dRec.hasEvents && loggedTot > 0) {
                    const cal = lRec ? clamp(lUnits / loggedTot, 0.5, 1.5) : 1.0;
                    for (let hr = MORNING_BONUS_START_HOUR; hr < Math.min(MORNING_BONUS_END_HOUR, Math.floor(startHour)); hr++) {
                        morningUsedBefore += (dRec.hourly[hr][s] || 0) * cal;
                    }
                    let uSum = 0;
                    let eSum = 0;
                    for (const sl of slices) {
                        const rawH = (dRec.hourly[sl.h][s] || 0) * sl.frac * cal;
                        uSum += rawH;
                        if (sl.h >= MORNING_BONUS_START_HOUR && sl.h < MORNING_BONUS_END_HOUR) {
                            const bonusRoom = Math.max(0, morningCap - morningUsedBefore);
                            const bonusPart = Math.min(rawH, bonusRoom);
                            const normalPart = Math.max(0, rawH - bonusPart);
                            morningUsedBefore += rawH;
                            eSum += bonusPart * MORNING_MULTIPLIER + normalPart;
                        } else {
                            eSum += rawH * _hourCircadianMultiplier(sl.h);
                        }
                    }
                    units[s] += uSum;
                    effUnits[s] += eSum;
                    dayTotalUnits += Math.max(lUnits, loggedTot);
                    dayIntervalUnits += uSum;
                } else if (lUnits > 0) {
                    let share = 0;
                    if (aggTotalBySubj[s] > 0) {
                        let aggSlice = 0;
                        for (const sl of slices) aggSlice += (aggHourly[sl.h][s] || 0) * sl.frac;
                        share = aggSlice / aggTotalBySubj[s];
                    } else {
                        share = wakingFallback;
                    }
                    const uSum = lUnits * share;
                    let eSum = 0;
                    if (slices.length > 0 && share > 0) {
                        if (aggTotalBySubj[s] > 0) {
                            for (const sl of slices) {
                                const partShare = ((aggHourly[sl.h][s] || 0) * sl.frac) / aggTotalBySubj[s];
                                const uPart = lUnits * partShare;
                                eSum += uPart * _hourCircadianMultiplier(sl.h);
                            }
                        } else {
                            let wSum = 0;
                            let wCount = 0;
                            for (const sl of slices) {
                                if (sl.h >= SLEEP_FREEZE_END_HOUR) {
                                    wSum += sl.frac * _hourCircadianMultiplier(sl.h);
                                    wCount += sl.frac;
                                }
                            }
                            eSum = uSum * (wCount > 0 ? wSum / wCount : 1.0);
                        }
                    }
                    units[s] += uSum;
                    effUnits[s] += eSum;
                    dayTotalUnits += lUnits;
                    dayIntervalUnits += uSum;
                }
            }

            if (lRec && lRec.pactMins > 0) {
                const pShare = dayTotalUnits > 0 ? clamp(dayIntervalUnits / dayTotalUnits, 0, 1) : wakingFallback;
                pactMins += lRec.pactMins * pShare;
            }
        }

        for (const s of SUBJECTS) {
            units[s] = round2(units[s] / numRecordDays);
            effUnits[s] = round2(effUnits[s] / numRecordDays);
        }
        pactMins = round2(pactMins / numRecordDays);
        return { units, effUnits, pactMins };
    };

    let trailingNetDailyHours = 0;
    if (numRecordDays > 0) {
        let netSum = 0;
        for (const dk of recordDays) {
            const lRec = leashByDate.get(dk);
            const dRec = byDay.get(dk);
            const floorMap = (lRec && lRec.floors) || {
                physics: _getSubjectFloor('physics'),
                chemistry: _getSubjectFloor('chemistry'),
                maths: _getSubjectFloor('maths'),
            };
            let subjH = 0;
            let minP = 1;
            for (const s of SUBJECTS) {
                const rawU = lRec && lRec.units ? (lRec.units[s] || 0) : (dRec ? dRec.loggedSubj[s] : 0);
                minP = Math.min(minP, clamp(rawU / floorMap[s], 0, 1));
                let dayEff = 0;
                if (dRec && dRec.hasEvents && dRec.loggedSubj[s] > 0) {
                    const cal = lRec ? clamp(rawU / dRec.loggedSubj[s], 0.5, 1.5) : 1.0;
                    const morningCap = floorMap[s] * MORNING_BONUS_FLOOR_RATIO;
                    let mUsed = 0;
                    for (let h = 0; h < 24; h++) {
                        const uH = (dRec.hourly[h][s] || 0) * cal;
                        if (h >= MORNING_BONUS_START_HOUR && h < MORNING_BONUS_END_HOUR) {
                            const b = Math.min(uH, Math.max(0, morningCap - mUsed));
                            dayEff += b * MORNING_MULTIPLIER + Math.max(0, uH - b);
                            mUsed += uH;
                        } else {
                            dayEff += uH * _hourCircadianMultiplier(h);
                        }
                    }
                } else {
                    dayEff = rawU;
                }
                const sH = Math.min(SUBJECT_TARGET_HOURS * OVERFLOW_CAP_RATIO, dayEff * (SUBJECT_TARGET_HOURS / floorMap[s]));
                subjH += sH;
            }
            const pMins = lRec ? (lRec.pactMins || 0) : 0;
            const pactCredit = Math.min(DAILY_PACT_CAP_MINS, pMins) * HOURS_PER_PACT_MIN * (0.25 + 0.75 * minP);
            const pactFreeze = Math.min(16, pMins / 60);
            netSum += (subjH + pactCredit) - (16.0 - pactFreeze);
        }
        trailingNetDailyHours = round2(netSum / numRecordDays);
    }

    const result = {
        todayKey,
        numRecordDays,
        vaultDueUnits,
        trailingNetDailyHours,
        avgForHourInterval,
    };
    if (!hasCustomInputs) {
        _paceProfileCache = { key: todayKey, builtAt: Date.now(), data: result };
    }
    return result;
}

function _simulateAddedWork(baseState, addRawUnits, addEffUnits, addPactMins, drainHours, startingReservoir) {
    const maxSubjH = SUBJECT_TARGET_HOURS * OVERFLOW_CAP_RATIO;
    let deltaSubjH = 0;
    let nextMinP = 1;
    for (const s of SUBJECTS) {
        const floor = baseState.floors[s];
        const nextEff = (baseState.effUnits[s] || 0) + Math.max(0, addEffUnits[s] || 0);
        const nextSubjH = Math.min(maxSubjH, nextEff * (SUBJECT_TARGET_HOURS / floor));
        deltaSubjH += Math.max(0, nextSubjH - (baseState.creditedSubj[s] || 0));
        const nextU = (baseState.units[s] || 0) + Math.max(0, addRawUnits[s] || 0);
        nextMinP = Math.min(nextMinP, clamp(nextU / floor, 0, 1));
    }
    const pactTargetMins = baseState.pactTargetMins || DAILY_PACT_TARGET_MINS;
    const pactCapMins = baseState.pactCapMins || DAILY_PACT_CAP_MINS;
    const nextPactMins = Math.min(pactCapMins, (baseState.pactMins || 0) + Math.max(0, addPactMins || 0));
    const nextPactH = nextPactMins * (PACT_TARGET_HOURS / pactTargetMins) * (0.25 + 0.75 * nextMinP);
    const deltaPactH = Math.max(0, nextPactH - (baseState.creditedPact || 0));
    const pactFreezeH = Math.min(Math.max(0, drainHours), Math.max(0, addPactMins || 0) / 60);
    const netDrain = Math.max(0, drainHours - pactFreezeH);
    const rawResult = startingReservoir + deltaSubjH + deltaPactH - netDrain;
    return {
        rawEod: round2(rawResult),
        clampedEod: round2(clamp(rawResult, 0, Math.max(MAX_RESERVOIR_HOURS, startingReservoir))),
        gain: round2(deltaSubjH + deltaPactH),
        netDrain: round2(netDrain),
    };
}

/**
 * Compute read-only mortality & circadian multiplier window forecast.
 * Strictly pure/non-mutating: never mutates _hb.daily or persists storage.
 */
export function getMortalityForecast(nowMs, opts = {}) {
    const explicitNow = nowMs !== undefined && Number.isFinite(nowMs);
    const effNow = explicitNow ? nowMs : Date.now();
    const v = (opts && opts.vitals) ? opts.vitals : _computeVitalsSnapshot(effNow, { explicitNow, readOnly: true });
    const sched = _getCircadianWindowSchedule(effNow);
    const hist = _getHistoricalPaceProfile(effNow, opts);
    const meso = v.mesocycle || getMesocycleStatus(effNow);
    const sleepSeal = v.sleepSeal || getSleepSealStatus(effNow);

    const reservoirHours = v.reservoirHours;
    const floors = v.leash.floors;
    const caps = v.leash.caps;
    const pactTargetMins = (v.leash && v.leash.pactTargetMins) || DAILY_PACT_TARGET_MINS;
    const pactCapMins = (v.leash && v.leash.pactCapMins) || DAILY_PACT_CAP_MINS;
    const units = v.units;
    const effUnits = v.effectiveUnits || units;
    const mornRaw = v.morningRawUnits || { physics: 0, chemistry: 0, maths: 0 };
    const creditedSubj = v.creditedSubjHours || { physics: 0, chemistry: 0, maths: 0 };
    const pactMins = v.pactMins || 0;
    const creditedPact = v.creditedPactHours || 0;

    const baseState = { floors, pactTargetMins, pactCapMins, units, effUnits, creditedSubj, pactMins, creditedPact };

    // 1. Current window remaining quota per subject
    const windowTarget = { physics: 0, chemistry: 0, maths: 0 };
    const windowRemUnits = { physics: 0, chemistry: 0, maths: 0 };
    for (const s of SUBJECTS) {
        if (sched.quotaMode === 'morning-cap') {
            windowTarget[s] = round2(floors[s] * MORNING_BONUS_FLOOR_RATIO);
            windowRemUnits[s] = Math.max(0, round2(windowTarget[s] - (mornRaw[s] || 0)));
        } else if (sched.quotaMode === 'floor') {
            windowTarget[s] = round2(floors[s]);
            windowRemUnits[s] = Math.max(0, round2(floors[s] - (units[s] || 0)));
        } else {
            windowTarget[s] = round2(floors[s] * MORNING_BONUS_FLOOR_RATIO);
            windowRemUnits[s] = 0;
        }
    }
    const windowQuotaRemainingTotal = round2(windowRemUnits.physics + windowRemUnits.chemistry + windowRemUnits.maths);
    const windowSecured = !sched.isPreMorningWait && windowQuotaRemainingTotal <= 0.05;

    // 2. Waking drain segments
    const wakingToWindowEnd = computeDrainableMs(effNow, sched.windowEndMs) / 3600000;
    const wakingAfterEnd = computeDrainableMs(sched.windowEndMs, sched.eodMs) / 3600000;
    const wakingRemainingToday = computeDrainableMs(effNow, sched.eodMs) / 3600000;
    const rAtWindowEndRaw = round2(reservoirHours - wakingToWindowEnd);
    const flatlinesBeforeWindowEnd = !sched.isPreMorningWait && !windowSecured && wakingToWindowEnd > 0 && rAtWindowEndRaw <= 0;

    // Waking elapsed today (from 04:00 rollover of the current logical day — works for auto 00-08 & flex Sleep Seal)
    const dtNow = new Date(effNow);
    const wakingElapsedToday = dtNow.getHours() < 4
        ? 16.0
        : computeDrainableMs(new Date(dtNow.getFullYear(), dtNow.getMonth(), dtNow.getDate(), 4, 0, 0, 0).getTime(), effNow) / 3600000;

    // 3. Hard mathematical ceilings if you miss windowEndMs (0 solves before windowEndMs)
    const remRawCap = { physics: 0, chemistry: 0, maths: 0 };
    const maxAfterRaw = { physics: 0, chemistry: 0, maths: 0 };
    const maxAfterEff = { physics: 0, chemistry: 0, maths: 0 };
    const maxInWindowEff = { physics: 0, chemistry: 0, maths: 0 };
    const maxSubjH = SUBJECT_TARGET_HOURS * OVERFLOW_CAP_RATIO;
    let permanentCapLostHours = 0;
    const noPostWindowToday = sched.afterStartHour >= 24;

    for (const s of SUBJECTS) {
        remRawCap[s] = Math.max(0, round2(caps[s] - (units[s] || 0)));
        if (!noPostWindowToday) {
            maxAfterRaw[s] = remRawCap[s];
            const vaultBonus = (sched.afterFreshMult === EVENING_MULTIPLIER)
                ? Math.min(remRawCap[s], hist.vaultDueUnits[s] || 0)
                : 0;
            maxAfterEff[s] = round2(remRawCap[s] * sched.afterFreshMult + vaultBonus * (1.0 - sched.afterFreshMult));
        }
        if (sched.quotaMode === 'morning-cap') {
            const mornRoom = Math.max(0, round2(floors[s] * MORNING_BONUS_FLOOR_RATIO - (mornRaw[s] || 0)));
            const bonusPart = Math.min(remRawCap[s], mornRoom);
            const normalPart = Math.max(0, remRawCap[s] - bonusPart);
            maxInWindowEff[s] = round2(bonusPart * MORNING_MULTIPLIER + normalPart * 1.00);
        } else if (sched.window === 'neutral') {
            maxInWindowEff[s] = round2(remRawCap[s] * 1.00);
        } else {
            const vaultBonus = (sched.multiplier === EVENING_MULTIPLIER)
                ? Math.min(remRawCap[s], hist.vaultDueUnits[s] || 0)
                : 0;
            maxInWindowEff[s] = round2(remRawCap[s] * sched.multiplier + vaultBonus * (1.0 - sched.multiplier));
        }
        const hpu = SUBJECT_TARGET_HOURS / floors[s];
        const maxHNow = Math.min(maxSubjH, (effUnits[s] + maxInWindowEff[s]) * hpu);
        const maxHAfter = Math.min(maxSubjH, (effUnits[s] + maxAfterEff[s]) * hpu);
        permanentCapLostHours += Math.max(0, maxHNow - maxHAfter);
    }
    permanentCapLostHours = round2(permanentCapLostHours);

    const remClockMinsAfter = Math.max(0, (sched.eodMs - sched.windowEndMs) / 60000);
    const maxAddPactAfter = noPostWindowToday ? 0 : Math.max(0, Math.min(pactCapMins - pactMins, remClockMinsAfter));

    const maxEodQuestionsOnly = _simulateAddedWork(baseState, maxAfterRaw, maxAfterEff, 0, wakingAfterEnd, rAtWindowEndRaw);
    const maxEodAbsolute = _simulateAddedWork(baseState, maxAfterRaw, maxAfterEff, maxAddPactAfter, wakingAfterEnd, rAtWindowEndRaw);

    let noQuestionsCanSave = !meso.isDeload && !sched.isPreMorningWait && !windowSecured && (
        flatlinesBeforeWindowEnd ||
        (wakingAfterEnd > 0 && maxEodAbsolute.rawEod <= 0) ||
        (noPostWindowToday && wakingToWindowEnd > 0 && rAtWindowEndRaw <= 0)
    );
    let questionsAloneDoomed = !meso.isDeload && !sched.isPreMorningWait && !windowSecured && !noQuestionsCanSave && (
        (wakingAfterEnd > 0 && maxEodQuestionsOnly.rawEod <= 0)
    );

    // 4. Pace-based EOD projections
    let paceSource = 'baseline';
    const postRaw = { physics: 0, chemistry: 0, maths: 0 };
    const postEff = { physics: 0, chemistry: 0, maths: 0 };
    let postPactMins = 0;

    const remRaw = { physics: 0, chemistry: 0, maths: 0 };
    const remEff = { physics: 0, chemistry: 0, maths: 0 };
    let remPactMins = 0;

    if (hist.numRecordDays >= 1) {
        paceSource = 'records';
        const postAvg = hist.avgForHourInterval(sched.afterStartHour, 24);
        const remAvg = hist.avgForHourInterval(sched.currentHourFloat, 24);

        let scale = 1.0;
        if (wakingElapsedToday >= 3.0) {
            const beforeNow = hist.avgForHourInterval(0, sched.currentHourFloat);
            const histBeforeTotal = beforeNow.units.physics + beforeNow.units.chemistry + beforeNow.units.maths;
            if (histBeforeTotal > 1.0) {
                const ratio = clamp(v.totalUnits / histBeforeTotal, 0.35, 1.15);
                scale = 0.70 + 0.30 * ratio;
            }
        }
        for (const s of SUBJECTS) {
            const pU = postAvg.units[s] * scale;
            postRaw[s] = Math.min(remRawCap[s], round2(pU));
            const pRatio = pU > 0 ? clamp(postRaw[s] / pU, 0, 1) : 0;
            postEff[s] = round2(postAvg.effUnits[s] * scale * pRatio);

            const rU = remAvg.units[s] * scale;
            remRaw[s] = Math.min(remRawCap[s], round2(rU));
            const rRatio = rU > 0 ? clamp(remRaw[s] / rU, 0, 1) : 0;
            remEff[s] = round2(remAvg.effUnits[s] * scale * rRatio);
        }
        postPactMins = Math.min(maxAddPactAfter, round2(postAvg.pactMins * scale));
        remPactMins = Math.min(Math.max(0, pactCapMins - pactMins), round2(remAvg.pactMins * scale));
    } else if (wakingElapsedToday >= 1.0 && (v.totalUnits > 0 || pactMins > 0)) {
        paceSource = 'today-pace';
        const pactRatePerHr = pactMins / wakingElapsedToday;
        postPactMins = noPostWindowToday ? 0 : Math.min(maxAddPactAfter, round2(pactRatePerHr * wakingAfterEnd));
        remPactMins = Math.min(Math.max(0, pactCapMins - pactMins), round2(pactRatePerHr * wakingRemainingToday));

        // Integrate remaining circadian hours smoothly for today-only pace
        const curHr = sched.currentHourFloat;
        const hrsMorningRem = Math.max(0, Math.min(MORNING_BONUS_END_HOUR, 24) - Math.max(MORNING_BONUS_START_HOUR, curHr));
        const hrsNeutralRem = Math.max(0, Math.min(EVENING_DRAG_START_HOUR, 24) - Math.max(MORNING_BONUS_END_HOUR, curHr));
        const hrsEveningRem = Math.max(0, 24 - Math.max(EVENING_DRAG_START_HOUR, curHr));

        for (const s of SUBJECTS) {
            const rate = (units[s] || 0) / wakingElapsedToday;
            if (!noPostWindowToday) {
                const pU = Math.min(remRawCap[s], round2(rate * wakingAfterEnd));
                postRaw[s] = pU;
                postEff[s] = round2(pU * sched.afterFreshMult);
            }
            const rU = Math.min(remRawCap[s], round2(rate * wakingRemainingToday));
            remRaw[s] = rU;
            if (wakingRemainingToday > 0 && rU > 0) {
                const effM = Math.min(rate * hrsMorningRem, Math.max(0, floors[s] * MORNING_BONUS_FLOOR_RATIO - (mornRaw[s] || 0)));
                const normM = Math.max(0, rate * hrsMorningRem - effM);
                const rawSum = rate * (hrsMorningRem + hrsNeutralRem + hrsEveningRem);
                const effSum = effM * MORNING_MULTIPLIER + normM + rate * hrsNeutralRem + rate * hrsEveningRem * EVENING_MULTIPLIER;
                const avgMult = rawSum > 0 ? effSum / rawSum : sched.multiplier;
                remEff[s] = round2(rU * avgMult);
            }
        }
    }

    const eodIfMissedPace = _simulateAddedWork(baseState, postRaw, postEff, postPactMins, wakingAfterEnd, rAtWindowEndRaw);
    const eodAtCurrentPace = _simulateAddedWork(baseState, remRaw, remEff, remPactMins, wakingRemainingToday, reservoirHours);

    let eodIfWindowCompleted;
    let rAtWindowEndIfDone;
    if (windowSecured) {
        eodIfWindowCompleted = eodAtCurrentPace;
        const winOnlyRaw = {
            physics: Math.max(0, remRaw.physics - postRaw.physics),
            chemistry: Math.max(0, remRaw.chemistry - postRaw.chemistry),
            maths: Math.max(0, remRaw.maths - postRaw.maths),
        };
        const winOnlyEff = {
            physics: Math.max(0, remEff.physics - postEff.physics),
            chemistry: Math.max(0, remEff.chemistry - postEff.chemistry),
            maths: Math.max(0, remEff.maths - postEff.maths),
        };
        const winOnlyPact = Math.max(0, remPactMins - postPactMins);
        rAtWindowEndIfDone = _simulateAddedWork(baseState, winOnlyRaw, winOnlyEff, winOnlyPact, wakingToWindowEnd, reservoirHours).clampedEod;
    } else {
        const winOnlyRaw = { physics: 0, chemistry: 0, maths: 0 };
        const winOnlyEff = { physics: 0, chemistry: 0, maths: 0 };
        const compRaw = { physics: 0, chemistry: 0, maths: 0 };
        const compEff = { physics: 0, chemistry: 0, maths: 0 };
        for (const s of SUBJECTS) {
            const winU = Math.min(remRawCap[s], windowRemUnits[s]);
            let winEff = 0;
            let winVaultUsed = 0;
            if (sched.quotaMode === 'morning-cap') {
                winEff = winU * MORNING_MULTIPLIER;
            } else if (sched.window === 'neutral') {
                winEff = winU * 1.00;
            } else {
                winVaultUsed = Math.min(winU, hist.vaultDueUnits[s] || 0);
                winEff = winU * sched.multiplier + winVaultUsed * (1.0 - sched.multiplier);
            }
            winOnlyRaw[s] = round2(winU);
            winOnlyEff[s] = round2(winEff);
            const postRoom = Math.max(0, remRawCap[s] - winU);
            const pU = noPostWindowToday ? 0 : Math.min(postRoom, postRaw[s]);
            const pRatio = postRaw[s] > 0 ? clamp(pU / postRaw[s], 0, 1) : 0;
            const pEff = postEff[s] * pRatio;
            compRaw[s] = round2(winU + pU);
            compEff[s] = round2(winEff + pEff);
        }
        const compPact = Math.min(Math.max(0, pactCapMins - pactMins), Math.max(remPactMins, postPactMins));
        const winOnlyPact = Math.max(0, compPact - postPactMins);
        rAtWindowEndIfDone = _simulateAddedWork(baseState, winOnlyRaw, winOnlyEff, winOnlyPact, wakingToWindowEnd, reservoirHours).clampedEod;
        eodIfWindowCompleted = _simulateAddedWork(baseState, compRaw, compEff, compPact, wakingRemainingToday, reservoirHours);
    }

    const windowDoneUnits = { physics: 0, chemistry: 0, maths: 0 };
    const windowPct = { physics: 0, chemistry: 0, maths: 0 };
    for (const s of SUBJECTS) {
        windowDoneUnits[s] = round2(Math.max(0, windowTarget[s] - windowRemUnits[s]));
        windowPct[s] = windowTarget[s] > 0 ? clamp(Math.round((windowDoneUnits[s] / windowTarget[s]) * 100), 0, 100) : 100;
    }

    // 5. Net daily burn rate & EXPECTED DEATH timestamps
    const rStartToday = reservoirHours + Math.max(0, wakingElapsedToday - pactMins / 60) - v.creditedHoursToday;
    const todayProjectedNet = eodAtCurrentPace.rawEod - rStartToday;
    let netDailyHours;
    if (hist.numRecordDays >= 1) {
        const todayWeight = 0.25 * clamp(wakingElapsedToday / 6.0, 0, 1);
        netDailyHours = round2(hist.trailingNetDailyHours * (1 - todayWeight) + todayProjectedNet * todayWeight);
    } else {
        netDailyHours = round2(todayProjectedNet);
    }

    const idleDeathMs = advanceWakingMs(effNow, reservoirHours);
    let paceDeathMs = null;
    if (eodAtCurrentPace.rawEod <= 0 && wakingRemainingToday > 0) {
        const rate = Math.max(0.05, (reservoirHours - eodAtCurrentPace.rawEod) / wakingRemainingToday);
        paceDeathMs = advanceWakingMs(effNow, reservoirHours / rate);
    } else if (netDailyHours < -0.05) {
        const daysAfterEod = Math.max(0, eodAtCurrentPace.clampedEod) / Math.abs(netDailyHours);
        paceDeathMs = advanceWakingMs(sched.eodMs, daysAfterEod * 16.0);
    }
    const isSustaining = paceDeathMs === null;

    let missedWindowDeathMs = null;
    if (flatlinesBeforeWindowEnd) {
        missedWindowDeathMs = advanceWakingMs(effNow, reservoirHours);
    } else if (eodIfMissedPace.rawEod <= 0 && wakingAfterEnd > 0) {
        const rate = Math.max(0.05, (rAtWindowEndRaw - eodIfMissedPace.rawEod) / wakingAfterEnd);
        missedWindowDeathMs = advanceWakingMs(sched.windowEndMs, rAtWindowEndRaw / rate);
    } else if (netDailyHours < -0.05) {
        const daysAfterEod = Math.max(0, eodIfMissedPace.clampedEod) / Math.abs(netDailyHours);
        missedWindowDeathMs = advanceWakingMs(sched.eodMs, daysAfterEod * 16.0);
    } else {
        missedWindowDeathMs = advanceWakingMs(sched.eodMs, Math.max(0, eodIfMissedPace.clampedEod));
    }

    const paceWipesTonightIfMissed = !meso.isDeload && !sched.isPreMorningWait && !windowSecured && !flatlinesBeforeWindowEnd && (
        (eodIfMissedPace.rawEod <= 0 && (wakingAfterEnd > 0 || rAtWindowEndRaw <= 0))
    );
    const effectiveFlatlinesBeforeEnd = !meso.isDeload && flatlinesBeforeWindowEnd;

    // 6. Severity & psychological disclaimer copy
    let rawSeverity = 'calm';
    if (meso.isDeload) {
        rawSeverity = 'deload';
    } else if (v.flatlined || noQuestionsCanSave || questionsAloneDoomed || paceWipesTonightIfMissed) {
        rawSeverity = 'doomed';
    } else if (reservoirHours < 4.5 || (!isSustaining && paceDeathMs !== null && (paceDeathMs - effNow) < 36 * 3600000)) {
        rawSeverity = 'danger';
    } else if (!windowSecured && !sched.isPreMorningWait && (permanentCapLostHours >= 0.4 || eodIfMissedPace.clampedEod < 6.0 || !isSustaining)) {
        rawSeverity = 'warn';
    }
    const severity = (v.pactFrozen || sleepSeal.active) ? 'frozen' : rawSeverity;

    const deathStamp = meso.isDeload
        ? 'PERMADEATH OFF'
        : (isSustaining ? 'STABLE' : _formatDeathStamp(paceDeathMs, effNow));
    const deathLabel = meso.isDeload
        ? 'PERMADEATH OFF'
        : (isSustaining ? `STABLE (+${Math.max(0, netDailyHours).toFixed(1)}h/d)` : deathStamp);
    const idleStamp = _formatDeathStamp(idleDeathMs, effNow);
    const missedStamp = _formatDeathStamp(missedWindowDeathMs, effNow);
    const endHHMM = _formatClockHHMM(sched.windowEndMs);
    const msUntilWindowEnd = Math.max(0, sched.windowEndMs - effNow);
    const windowCountdown = _formatCountdownShort(msUntilWindowEnd);

    const paceTag = paceSource === 'records'
        ? `${hist.numRecordDays}D REC`
        : (paceSource === 'today-pace' ? 'LIVE PACE' : 'IDLE PACE');
    const paceBadge = paceSource === 'records'
        ? `${hist.numRecordDays}d records`
        : (paceSource === 'today-pace' ? 'live pace' : 'idle pace');
    const paceBasisText = paceSource === 'records'
        ? `Based on ${hist.numRecordDays} prior day${hist.numRecordDays > 1 ? 's' : ''}' ${sched.afterClockRangeLabel} records + today's pace`
        : (paceSource === 'today-pace'
            ? 'No prior completed days — extrapolating today\'s hourly pace'
            : 'No prior completed days — 0u/hr baseline (start solving to bend trajectory)');

    let windowLine = '';
    if (sleepSeal.active) {
        windowLine = `☾ ${_formatCountdownShort(sleepSeal.remainingActiveMs)} SLEEP LEFT · AUTO-WAKES ON SOLVE`;
    } else if (sched.isPreMorningWait) {
        windowLine = `×0.50 NIGHT · ×1.20 IN ${windowCountdown}`;
    } else if (windowSecured) {
        windowLine = `×${sched.multiplier.toFixed(2)} SECURED ✓ · ${windowCountdown} → ${sched.nextWindowLabel}`;
    } else {
        windowLine = `×${sched.multiplier.toFixed(2)} · ${windowCountdown} left (ends ${endHHMM})`;
    }

    let disclaimerLine = '';
    let shortVerdict = '';
    let detailDisclaimer = '';
    let vitalsVerdict = '';

    if (meso.isDeload) {
        disclaimerLine = `DELOAD WK 4 (70% VOL) · WIPE SUSPENDED (${meso.daysUntilPhaseChange}d → LIVE)`;
        shortVerdict = `DELOAD 70% · WIPE OFF (${meso.daysUntilPhaseChange}d → LIVE)`;
        detailDisclaimer = `WEEK 4 DELOAD (${meso.dayInPhase}/7): Permadeath wipe is suspended (reservoir floors at ${DELOAD_RESERVOIR_FLOOR_HOURS.toFixed(1)}h), targets scale to 70%, and the 7-day Leash ratchet pauses.`;
        vitalsVerdict = `Week 4 Deload: permadeath suspended (${DELOAD_RESERVOIR_FLOOR_HOURS.toFixed(1)}h floor), 70% targets, Leash paused.`;
    } else if (effectiveFlatlinesBeforeEnd) {
        disclaimerLine = `MISS THIS WINDOW → WIPE AT ${missedStamp} · NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS`;
        shortVerdict = `WIPE ${missedStamp} · NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS`;
        detailDisclaimer = `POINT OF NO RETURN: Reservoir hits 0.0h at ${missedStamp} before ${endHHMM} even arrives. Without immediate Pact/solves now, no amount of questions later today can prevent database wipe.`;
        vitalsVerdict = `Hits 0.0h at ${missedStamp} before ${endHHMM} — start Pact or solves immediately.`;
    } else if (noQuestionsCanSave) {
        disclaimerLine = `MISS ${endHHMM} → NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS TODAY`;
        shortVerdict = `MISS ${endHHMM} · NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS`;
        detailDisclaimer = `HARD MATHEMATICAL CEILING: If you miss ${endHHMM} (${sched.label}), even maxing out every remaining overflow question AND maximum Pact blocks afterward only reaches ${maxEodAbsolute.rawEod.toFixed(2)}h — no amount of questions can prevent data wipe tonight.`;
        vitalsVerdict = `Miss ${endHHMM} → hard max afterward is 0.0h; no questions can save tonight.`;
    } else if (questionsAloneDoomed) {
        disclaimerLine = `MISS ${endHHMM} → NO AMOUNT OF QUESTIONS ALONE PREVENTS WIPE TODAY (PACT REQUIRED)`;
        shortVerdict = `MISS ${endHHMM} · QUESTIONS ALONE HIT 0h (PACT ONLY)`;
        detailDisclaimer = `MULTIPLIER CLIFF: Missing ${endHHMM} permanently slashes max question yield to ${maxEodQuestionsOnly.rawEod.toFixed(2)}h at EOD — no amount of questions alone can save your database tonight without deep Pact freeze hours (max w/ Pact: ${maxEodAbsolute.clampedEod.toFixed(2)}h).`;
        vitalsVerdict = `Miss ${endHHMM} → Q-only max drops to 0.0h; only Pact freeze saves (${maxEodAbsolute.clampedEod.toFixed(1)}h max).`;
    } else if (paceWipesTonightIfMissed) {
        disclaimerLine = `MISS ${endHHMM} → AT ${paceTag} YOU FLATLINE AT ${missedStamp}`;
        shortVerdict = `MISS ${endHHMM} · PAST PACE WIPES AT ${missedStamp}`;
        detailDisclaimer = `${paceBasisText}: skipping this ×${sched.multiplier.toFixed(2)} quota leaves ${rAtWindowEndRaw.toFixed(2)}h at ${endHHMM} and flatlines your database at ${missedStamp} (absolute hard max if you grind everything afterward: ${maxEodAbsolute.clampedEod.toFixed(2)}h).`;
        vitalsVerdict = `Skip ${endHHMM} → ${paceBadge} hits 0.0h at ${missedStamp} (hard max ${maxEodAbsolute.clampedEod.toFixed(1)}h).`;
    } else if (!windowSecured && !sched.isPreMorningWait && permanentCapLostHours >= 0.4) {
        disclaimerLine = `MISS ${endHHMM} → −${permanentCapLostHours.toFixed(1)}h CAP GONE · EOD ${eodIfMissedPace.clampedEod.toFixed(1)}h (${paceTag}) · WIPE ${missedStamp}`;
        shortVerdict = `MISS ${endHHMM} · −${permanentCapLostHours.toFixed(1)}h CAP LOST FOREVER`;
        detailDisclaimer = `${paceBasisText}: missing ${endHHMM} permanently erases ${permanentCapLostHours.toFixed(2)}h of today's cap and leaves ${eodIfMissedPace.clampedEod.toFixed(2)}h at EOD (vs ${eodIfWindowCompleted.clampedEod.toFixed(2)}h if secured; absolute max afterward ${maxEodAbsolute.clampedEod.toFixed(2)}h). Next projected wipe: ${missedStamp}.`;
        vitalsVerdict = `Miss ${endHHMM} → loses ${permanentCapLostHours.toFixed(1)}h max cap permanently; EOD ${eodIfMissedPace.clampedEod.toFixed(1)}h vs ${eodIfWindowCompleted.clampedEod.toFixed(1)}h.`;
    } else if (!windowSecured && !sched.isPreMorningWait) {
        disclaimerLine = `MISS ${endHHMM} → ${eodIfMissedPace.clampedEod.toFixed(1)}h LEFT AT EOD (${paceTag}) · WIPE ${missedStamp}`;
        shortVerdict = `MISS ${endHHMM} → ${eodIfMissedPace.clampedEod.toFixed(1)}h EOD · WIPE ${missedStamp}`;
        detailDisclaimer = `${paceBasisText}: missing ${endHHMM} leaves ${eodIfMissedPace.clampedEod.toFixed(2)}h at EOD (vs ${eodIfWindowCompleted.clampedEod.toFixed(2)}h if secured) and puts wipe at ${missedStamp}.`;
        vitalsVerdict = `Miss ${endHHMM} → ${eodIfMissedPace.clampedEod.toFixed(1)}h EOD (${paceBadge}); projected wipe ${missedStamp}.`;
    } else if (sched.isPreMorningWait) {
        disclaimerLine = `×1.20 MORNING OPENS IN ${windowCountdown} · SLEEP FREEZE ACTIVE`;
        shortVerdict = `×1.20 OPENS IN ${windowCountdown} · SLEEP FREEZE`;
        detailDisclaimer = `Sleep freeze holds until 08:00. Wait until 05:00 for the ×1.20 morning multiplier window (${paceBasisText}).`;
        vitalsVerdict = `Sleep freeze active · ×1.20 morning window opens in ${windowCountdown}.`;
    } else if (v.lockedPactHours > 0.05) {
        disclaimerLine = `${v.weakestSubject.toUpperCase()} HOLDING +${v.lockedPactHours.toFixed(2)}h PACT HOSTAGE`;
        shortVerdict = `${v.weakestSubject.toUpperCase()} LOCKING +${v.lockedPactHours.toFixed(2)}h PACT`;
        detailDisclaimer = `Window secured ✓. EOD projection: ${eodAtCurrentPace.clampedEod.toFixed(2)}h (${paceTag}). ${v.weakestSubject} is locking +${v.lockedPactHours.toFixed(2)}h Pact recharge — feed ${v.weakestSubject} to release. Idle runway: ${idleStamp}.`;
        vitalsVerdict = `Window secured ✓ · feed ${v.weakestSubject} to unlock +${v.lockedPactHours.toFixed(2)}h Pact escrow.`;
    } else {
        disclaimerLine = `WINDOW SECURED ✓ · EOD PROJ ${eodAtCurrentPace.clampedEod.toFixed(1)}h · IDLE RUNWAY ${idleStamp}`;
        shortVerdict = `SECURED ✓ · IDLE RUNWAY ${idleStamp}`;
        detailDisclaimer = `Current window secured ✓. Projected EOD reservoir: ${eodAtCurrentPace.clampedEod.toFixed(2)}h (${paceBasisText}). If you go completely idle from now: flatline at ${idleStamp}.`;
        vitalsVerdict = `Window secured ✓ · EOD ${eodAtCurrentPace.clampedEod.toFixed(1)}h (${paceBadge}); idle runway ${idleStamp}.`;
    }

    return {
        nowMs: effNow,
        reservoirHours,
        mesocycle: meso,
        sleepSeal,
        circadian: {
            band: sched.band,
            window: sched.window,
            multiplier: sched.multiplier,
            label: sched.label,
            isPreMorningWait: sched.isPreMorningWait,
            windowEndMs: sched.windowEndMs,
            endHHMM,
            msUntilWindowEnd,
            windowCountdown,
            afterFreshMult: sched.afterFreshMult,
            nextWindowLabel: sched.nextWindowLabel,
            afterClockRangeLabel: sched.afterClockRangeLabel,
            currentHourFloat: sched.currentHourFloat,
        },
        windowTarget,
        windowDoneUnits,
        windowRemUnits,
        windowPct,
        windowQuotaRemainingTotal,
        windowSecured,
        wakingToWindowEnd: round2(wakingToWindowEnd),
        wakingAfterEnd: round2(wakingAfterEnd),
        wakingRemainingToday: round2(wakingRemainingToday),
        rAtWindowEnd: Math.max(0, rAtWindowEndRaw),
        rAtWindowEndRaw,
        rAtWindowEndIfDone,
        flatlinesBeforeWindowEnd: effectiveFlatlinesBeforeEnd,
        permanentCapLostHours,
        maxEodQuestionsOnly: maxEodQuestionsOnly.clampedEod,
        maxEodQuestionsOnlyRaw: maxEodQuestionsOnly.rawEod,
        maxEodAbsolute: maxEodAbsolute.clampedEod,
        maxEodAbsoluteRaw: maxEodAbsolute.rawEod,
        noQuestionsCanSave,
        questionsAloneDoomed,
        paceSource,
        paceBadge,
        recordDaysCount: hist.numRecordDays,
        paceBasisText,
        eodIfMissedPace: eodIfMissedPace.clampedEod,
        eodIfMissedPaceRaw: eodIfMissedPace.rawEod,
        eodAtCurrentPace: eodAtCurrentPace.clampedEod,
        eodAtCurrentPaceRaw: eodAtCurrentPace.rawEod,
        eodIfWindowCompleted: eodIfWindowCompleted.clampedEod,
        eodIfWindowCompletedRaw: eodIfWindowCompleted.rawEod,
        netDailyHours,
        isSustaining,
        idleDeathMs,
        paceDeathMs,
        missedWindowDeathMs,
        paceWipesTonightIfMissed,
        deathStamp,
        deathLabel,
        idleStamp,
        missedStamp,
        rawSeverity,
        severity,
        windowLine,
        disclaimerLine,
        shortVerdict,
        detailDisclaimer,
        vitalsVerdict,
    };
}

export function getState() {
    return JSON.parse(JSON.stringify(_hb));
}

// ── KLSR Aizawa Flux Mathematical Manifold (rim-vine + inward complex cortical filigree) ──
const POINT_COUNT = 3600;
const TIGHT_K = 16;
const ARC_K = 12;

function createRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function normalizeVec3(x, y, z, fx = 0, fy = 1, fz = 0) {
    const len = Math.hypot(x, y, z);
    if (len < 1e-7 || !Number.isFinite(len)) return [fx, fy, fz];
    return [x / len, y / len, z / len];
}

function genAizawaFlux(count, rng) {
    const positions = new Float32Array(count * 3);
    const flows = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const bands = new Float32Array(count);
    const skeletonPairs = [];

    const a = 0.95 + (rng() - 0.5) * 0.04;
    const b = 0.70 + (rng() - 0.5) * 0.04;
    const c = 0.60 + (rng() - 0.5) * 0.03;
    const d = 3.50 + (rng() - 0.5) * 0.35;
    const e = 0.25 + (rng() - 0.5) * 0.04;
    const f = 0.10 + (rng() - 0.5) * 0.03;
    const dt = 0.009;

    function deriv(x, y, z) {
        const r2 = x * x + y * y;
        return [
            (z - b) * x - d * y,
            d * x + (z - b) * y,
            c + a * z - (z * z * z) / 3.0 - r2 * (1.0 + e * z) + f * z * x * x * x,
        ];
    }

    // Unified 4-layer 48-strand neural vine + complex inward cortical filigree (3600 pts):
    //   Layer A (0..17):  6 asymmetric rim vine trunks (3 braided strands each) gripping r = 1.0
    //   Layer B (18..25): 8 sweeping outer spiral tendrils curling off the compass hoop (keeping 12 & 6 clear)
    //   Layer C (26..35): 10 counter-sweeping inward neural arches rooted at the rim & curving around the core
    //   Layer D (36..47): 12 inner complex cortical-mandala & brain-sulci spiral filaments filling r = 0.14..0.86
    const TRUNKS = [
        { uStart: -0.34, uSpan: 1.68, twistTurns: 2.6, swell: 0.185, bandId: 0 }, // NE lush climbing cluster
        { uStart:  1.66, uSpan: 1.46, twistTurns: 2.3, swell: 0.172, bandId: 1 }, // NW tangled mass
        { uStart:  3.18, uSpan: 1.64, twistTurns: 2.5, swell: 0.195, bandId: 2 }, // SW heavy sweeping cluster
        { uStart:  4.86, uSpan: 1.24, twistTurns: 2.0, swell: 0.160, bandId: 0 }, // SE climbing vine
        { uStart: -0.78, uSpan: 1.88, twistTurns: 3.1, swell: 0.108, bandId: 1 }, // E-side bridging creeper
        { uStart:  2.38, uSpan: 1.96, twistTurns: 3.2, swell: 0.110, bandId: 2 }, // W-side bridging creeper
    ];
    const OUTER_TENDRILS = [
        { uStart:  0.10, uSpan: 0.58, reach: 0.27, curlDir:  1, bandId: 0 },
        { uStart:  0.84, uSpan: 0.52, reach: 0.24, curlDir: -1, bandId: 2 },
        { uStart:  2.02, uSpan: 0.56, reach: 0.26, curlDir:  1, bandId: 1 },
        { uStart:  2.72, uSpan: 0.48, reach: 0.22, curlDir: -1, bandId: 0 },
        { uStart:  3.46, uSpan: 0.54, reach: 0.27, curlDir: -1, bandId: 2 },
        { uStart:  3.96, uSpan: 0.46, reach: 0.23, curlDir:  1, bandId: 0 },
        { uStart:  5.28, uSpan: 0.50, reach: 0.24, curlDir: -1, bandId: 1 },
        { uStart:  5.74, uSpan: 0.44, reach: 0.21, curlDir:  1, bandId: 2 },
    ];
    const INWARD_ARCHES = [
        { uStart:  0.18, deltaU:  2.15, rMin: 0.24, twistDir:  1, bandId: 0 },
        { uStart:  0.82, deltaU: -2.05, rMin: 0.34, twistDir: -1, bandId: 1 },
        { uStart:  1.45, deltaU:  2.35, rMin: 0.28, twistDir:  1, bandId: 2 },
        { uStart:  2.08, deltaU: -2.20, rMin: 0.22, twistDir: -1, bandId: 0 },
        { uStart:  2.72, deltaU:  2.00, rMin: 0.36, twistDir:  1, bandId: 1 },
        { uStart:  3.34, deltaU: -2.30, rMin: 0.25, twistDir: -1, bandId: 2 },
        { uStart:  3.98, deltaU:  2.18, rMin: 0.32, twistDir:  1, bandId: 0 },
        { uStart:  4.60, deltaU: -1.95, rMin: 0.26, twistDir: -1, bandId: 1 },
        { uStart:  5.24, deltaU:  2.28, rMin: 0.38, twistDir:  1, bandId: 2 },
        { uStart:  5.86, deltaU: -2.12, rMin: 0.23, twistDir: -1, bandId: 0 },
    ];
    const totalStreams = 48; // 18 rim trunks + 8 outer tendrils + 10 inward arches + 12 inner cortical-mandala
    const perStream = Math.floor(count / totalStreams);
    const streamStarts = new Int32Array(totalStreams);
    const streamLens = new Int32Array(totalStreams);
    let idx = 0;

    for (let s = 0; s < totalStreams && idx < count; s++) {
        streamStarts[s] = idx;
        const nPts = (s === totalStreams - 1) ? (count - idx) : Math.min(perStream, count - idx);
        streamLens[s] = nPts;

        let x = 0.1 + (rng() - 0.5) * 0.36;
        let y = (rng() - 0.5) * 0.36;
        let z = (rng() - 0.5) * 0.36;

        for (let w = 0; w < 340; w++) {
            const [k1x, k1y, k1z] = deriv(x, y, z);
            const [k2x, k2y, k2z] = deriv(x + 0.5 * dt * k1x, y + 0.5 * dt * k1y, z + 0.5 * dt * k1z);
            const [k3x, k3y, k3z] = deriv(x + 0.5 * dt * k2x, y + 0.5 * dt * k2y, z + 0.5 * dt * k2z);
            const [k4x, k4y, k4z] = deriv(x + dt * k3x, y + dt * k3y, z + dt * k3z);
            x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
            y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
            z += (dt / 6) * (k1z + 2 * k2z + 2 * k3z + k4z);
            if (!Number.isFinite(x) || Math.abs(x) > 10 || Math.abs(y) > 10 || Math.abs(z) > 10) {
                x = 0.1; y = 0.0; z = 0.0;
            }
        }

        const phiBias = s * 1.6180339 * Math.PI;
        let bandId = s % 3;
        if (s < 18) bandId = (TRUNKS[Math.floor(s / 3)].bandId + (s % 3 === 2 ? 1 : 0)) % 3;
        else if (s < 26) bandId = OUTER_TENDRILS[s - 18].bandId;
        else if (s < 36) bandId = INWARD_ARCHES[s - 26].bandId;
        else bandId = (s - 36) % 3;

        let prevStreamIdx = -1;
        let prevPx = 0, prevPy = 0, prevPz = 0;

        for (let p = 0; p < nPts && idx < count; p++) {
            let didReset = false;
            for (let sub = 0; sub < 3; sub++) {
                const [k1x, k1y, k1z] = deriv(x, y, z);
                const [k2x, k2y, k2z] = deriv(x + 0.5 * dt * k1x, y + 0.5 * dt * k1y, z + 0.5 * dt * k1z);
                const [k3x, k3y, k3z] = deriv(x + 0.5 * dt * k2x, y + 0.5 * dt * k2y, z + 0.5 * dt * k2z);
                const [k4x, k4y, k4z] = deriv(x + dt * k3x, y + dt * k3y, z + dt * k3z);
                x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
                y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
                z += (dt / 6) * (k1z + 2 * k2z + 2 * k3z + k4z);
                if (!Number.isFinite(x) || Math.abs(x) > 6 || Math.abs(y) > 6 || Math.abs(z) > 6) {
                    x = 0.1; y = 0.05; z = 0.0;
                    didReset = true;
                }
            }

            const aizRho = Math.hypot(x, y);
            const aizCrossX = clamp((aizRho - 0.76) * 0.85, -1.15, 1.15);
            const aizCrossY = clamp((z - 0.65) * 0.72, -1.15, 1.15);
            const aizAng = Math.atan2(aizCrossY, aizCrossX);
            const aizMag = clamp(Math.hypot(aizCrossX, aizCrossY), 0.30, 1.28);

            const tFrac = p / Math.max(1, nPts - 1);
            const env = Math.pow(Math.sin(clamp(tFrac, 0.001, 0.999) * Math.PI), 0.55);

            let u, ringRad, zOff;
            if (s < 18) {
                // Layer A: 6 asymmetric rim vine trunks (3 braided strands each) gripping r = 1.0
                const trunkObj = TRUNKS[Math.floor(s / 3)];
                const subK = s % 3;
                const radScale = subK === 0 ? 0.55 : subK === 1 ? 0.82 : 1.05;
                const twistMult = subK === 0 ? 1.05 : subK === 1 ? 1.45 : 1.95;
                u = trunkObj.uStart + tFrac * trunkObj.uSpan + aizCrossX * 0.03 * env;
                const phi = tFrac * trunkObj.twistTurns * twistMult * Math.PI * 2 + phiBias + aizAng * 0.52;
                const rTube = 0.015 + trunkObj.swell * radScale * env * (0.46 + 0.56 * aizMag);
                ringRad = 1.0 + Math.cos(phi) * rTube;
                zOff = Math.sin(phi) * rTube * 1.35;
            } else if (s < 26) {
                // Layer B: 8 outer sweeping spiral vine tendrils curling gracefully off the compass hoop
                const tend = OUTER_TENDRILS[s - 18];
                u = tend.uStart + tFrac * tend.uSpan;
                const baseWiggle = Math.sin(tFrac * Math.PI * 3.0 + phiBias) * 0.024 + aizCrossY * 0.016;
                if (tFrac <= 0.30) {
                    const lt = tFrac / 0.30;
                    ringRad = 1.0 + baseWiggle * lt;
                    zOff = Math.cos(lt * Math.PI * 1.5 + phiBias) * 0.042;
                } else {
                    const ct = (tFrac - 0.30) / 0.70;
                    const spiralAng = ct * ct * 5.0 * tend.curlDir;
                    const lift = Math.pow(ct, 0.82) * tend.reach * (0.82 + 0.28 * aizMag);
                    const curlR = tend.reach * 0.35 * Math.sin(ct * Math.PI * 0.92);
                    ringRad = 1.0 + lift + Math.sin(spiralAng) * curlR + baseWiggle;
                    u += (Math.cos(spiralAng) - 1.0) * curlR * 0.65;
                    zOff = Math.sin(spiralAng * 0.75 + phiBias) * (0.04 + curlR * 0.9);
                }
            } else if (s < 36) {
                // Layer C: 10 counter-sweeping inward neural arches rooted at r = 1.0 curving deep around the core
                const arch = INWARD_ARCHES[s - 26];
                const dip = Math.sin(tFrac * Math.PI);
                const archEnv = Math.pow(dip, 0.82);
                const baseR = 1.0 - archEnv * (1.0 - arch.rMin);
                const spiralU = arch.uStart + tFrac * arch.deltaU + Math.sin(tFrac * Math.PI * 2.0) * 0.16 * arch.twistDir;
                const helicalPhi = tFrac * Math.PI * 5.2 + phiBias + aizAng * 0.55;
                ringRad = clamp(baseR + aizCrossX * 0.052 * archEnv + Math.cos(helicalPhi) * 0.026 * archEnv, 0.14, 1.06);
                u = spiralU + aizCrossY * 0.062 * archEnv;
                zOff = (Math.sin(helicalPhi) * 0.072 + aizCrossY * 0.09) * archEnv;
            } else if (s < 42) {
                // Layer D1: 6 interwoven 3-fold & 5-fold chaotic Aizawa cortical-mandala rose ribbons inside the eye
                const innerIdx = s - 36;
                const lobes = (innerIdx % 2 === 0) ? 3.0 : 5.0;
                const phaseOff = (innerIdx * Math.PI) / 3.0;
                u = phaseOff + tFrac * Math.PI * 2.0 * 1.10 + aizCrossX * 0.085;
                const petalWave = Math.cos(lobes * u + phaseOff * 0.7) * 0.18 + Math.sin((lobes + 2.0) * u - phaseOff) * 0.075;
                const baseR = (innerIdx % 2 === 0 ? 0.54 : 0.39) + petalWave + aizCrossY * 0.06;
                const helicalPhi = u * 4.0 + phiBias + aizAng * 0.58;
                ringRad = clamp(baseR + Math.cos(helicalPhi) * 0.032, 0.14, 0.88);
                zOff = Math.sin(helicalPhi) * 0.088 + aizCrossX * 0.105;
            } else {
                // Layer D2: 6 inward-spiraling meandering brain-sulci tendrils linking rim lip to the inner heart ring
                const subIdx = s - 42;
                const rDecay = lerp(0.92, 0.15, Math.pow(tFrac, 0.86));
                const sulciWave = Math.sin(tFrac * Math.PI * 6.5 + phiBias) * 0.058 * (1.0 - tFrac * 0.42);
                const dir = subIdx % 2 === 0 ? 1 : -1;
                u = (subIdx / 6) * Math.PI * 2.0 + tFrac * Math.PI * 1.85 * dir + aizCrossX * 0.10;
                ringRad = clamp(rDecay + sulciWave + aizCrossY * 0.045, 0.13, 0.96);
                zOff = (Math.cos(tFrac * Math.PI * 5.0 + phiBias) * 0.078 + aizCrossY * 0.078) * Math.sin(tFrac * Math.PI);
            }

            const cosU = Math.cos(u), sinU = Math.sin(u);
            const px = ringRad * cosU;
            const py = ringRad * sinU;
            const pz = zOff;

            positions[idx * 3] = px;
            positions[idx * 3 + 1] = py;
            positions[idx * 3 + 2] = pz;

            let fx, fy, fz;
            if (prevStreamIdx >= 0 && !didReset) {
                [fx, fy, fz] = normalizeVec3(px - prevPx, py - prevPy, pz - prevPz);
            } else {
                [fx, fy, fz] = normalizeVec3(-sinU, cosU, 0.15);
            }
            flows[idx * 3] = fx;
            flows[idx * 3 + 1] = fy;
            flows[idx * 3 + 2] = fz;
            phases[idx] = (s / totalStreams + tFrac) % 1;
            bands[idx] = bandId;

            if (prevStreamIdx >= 0 && !didReset) {
                const d = Math.hypot(px - prevPx, py - prevPy, pz - prevPz);
                if (d < 0.24) skeletonPairs.push(prevStreamIdx, idx);
            }
            prevStreamIdx = idx;
            prevPx = px; prevPy = py; prevPz = pz;
            idx++;
        }
    }

    // Add fine organic cross-vein filigree ribs within rim trunks AND synaptic bridges inside the cortical rose
    for (let t = 0; t < TRUNKS.length; t++) {
        const s0 = t * 3;
        const len = Math.min(streamLens[s0], streamLens[s0 + 1], streamLens[s0 + 2]);
        for (let p = 5; p < len - 5; p += 5) {
            const aIdx = streamStarts[s0 + (p % 3)] + p;
            const bIdx = streamStarts[s0 + ((p + 1) % 3)] + Math.min(len - 1, p + 2);
            const d = Math.hypot(
                positions[aIdx * 3] - positions[bIdx * 3],
                positions[aIdx * 3 + 1] - positions[bIdx * 3 + 1],
                positions[aIdx * 3 + 2] - positions[bIdx * 3 + 2]
            );
            if (d > 0.015 && d < 0.115) skeletonPairs.push(aIdx, bIdx);
        }
    }
    // Delicate cross-synapse ribs knitting the inward arches & cortical rose into a cohesive complex filigree
    for (let a = 26; a < 42; a++) {
        const b = 36 + ((a - 26) % 12);
        const len = Math.min(streamLens[a], streamLens[b]);
        for (let p = 6; p < len - 6; p += 6) {
            const aIdx = streamStarts[a] + p;
            const bIdx = streamStarts[b] + p;
            const d = Math.hypot(
                positions[aIdx * 3] - positions[bIdx * 3],
                positions[aIdx * 3 + 1] - positions[bIdx * 3 + 1],
                positions[aIdx * 3 + 2] - positions[bIdx * 3 + 2]
            );
            if (d > 0.02 && d < 0.13) skeletonPairs.push(aIdx, bIdx);
        }
    }

    return { positions, flows, phases, bands, skeletonIndices: new Uint16Array(skeletonPairs) };
}

function normalizeAndBuildScatter(positions, flows, count, rng) {
    // Preserve exact R = 1.0 compass-ring alignment; only build outward scatter vectors
    // used during Press-and-Hold micro-disintegration into the 3D Progress Chronicle.
    const scatter = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const x = positions[i * 3];
        const y = positions[i * 3 + 1];
        const z = positions[i * 3 + 2];
        const rxy = Math.hypot(x, y) || 1.0;
        const radX = x / rxy, radY = y / rxy;

        const th = rng() * Math.PI * 2;
        const ph = Math.acos(2 * rng() - 1);
        const rx = Math.sin(ph) * Math.cos(th);
        const ry = Math.sin(ph) * Math.sin(th);
        const rz = Math.cos(ph);

        const fx = flows[i * 3], fy = flows[i * 3 + 1], fz = flows[i * 3 + 2];
        const [sx, sy, sz] = normalizeVec3(
            radX * 0.65 + rx * 0.55 + fx * 0.25,
            radY * 0.65 + ry * 0.55 + fy * 0.25,
            z * 0.45 + rz * 0.55 + fz * 0.25
        );
        const mag = 0.28 + Math.pow(rng(), 1.5) * 1.12;
        scatter[i * 3] = sx * mag;
        scatter[i * 3 + 1] = sy * mag;
        scatter[i * 3 + 2] = sz * mag;
    }
    return scatter;
}

function buildNeighborGraph(positions, flows, count, rng) {
    const GRID = 12;
    const CELLS = GRID * GRID * GRID;
    const cellHead = new Int32Array(CELLS).fill(-1);
    const cellNext = new Int32Array(count);
    const cellOf = (v) => clamp(Math.floor(((v + 1.48) / 2.96) * GRID), 0, GRID - 1);

    for (let i = 0; i < count; i++) {
        const c = (cellOf(positions[i * 3 + 2]) * GRID + cellOf(positions[i * 3 + 1])) * GRID + cellOf(positions[i * 3]);
        cellNext[i] = cellHead[c];
        cellHead[c] = i;
    }

    const tightNeighbors = new Uint16Array(count * TIGHT_K);
    const arcNeighbors = new Uint16Array(count * ARC_K);
    const MAX_CANDS = 32;
    const candIds = new Int32Array(MAX_CANDS);
    const candDots = new Float32Array(MAX_CANDS);
    const fallbackIds = new Int32Array(MAX_CANDS);

    for (let i = 0; i < count; i++) {
        const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
        const fx = flows[i * 3], fy = flows[i * 3 + 1], fz = flows[i * 3 + 2];
        const gx = cellOf(px), gy = cellOf(py), gz = cellOf(pz);
        let candCount = 0, fallbackCount = 0;

        for (let dz = -1; dz <= 1 && candCount < 28; dz++) {
            const cz = gz + dz; if (cz < 0 || cz >= GRID) continue;
            for (let dy = -1; dy <= 1 && candCount < 28; dy++) {
                const cy = gy + dy; if (cy < 0 || cy >= GRID) continue;
                for (let dx = -1; dx <= 1 && candCount < 28; dx++) {
                    const cx = gx + dx; if (cx < 0 || cx >= GRID) continue;
                    let j = cellHead[(cz * GRID + cy) * GRID + cx];
                    while (j !== -1 && candCount < 28) {
                        if (j !== i) {
                            const qx = positions[j * 3], qy = positions[j * 3 + 1], qz = positions[j * 3 + 2];
                            const ddx = qx - px, ddy = qy - py, ddz = qz - pz;
                            const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
                            if (d2 >= 0.0014 && d2 <= 0.050) {
                                const mx = (px + qx) * 0.5, my = (py + qy) * 0.5, mz = (pz + qz) * 0.5;
                                if (mx * mx + my * my + mz * mz > 0.015) {
                                    const dot = (ddx * fx + ddy * fy + ddz * fz) / Math.sqrt(d2);
                                    if (dot > -0.15) {
                                        candIds[candCount] = j; candDots[candCount] = dot; candCount++;
                                    } else if (fallbackCount < MAX_CANDS) {
                                        fallbackIds[fallbackCount++] = j;
                                    }
                                }
                            }
                        }
                        j = cellNext[j];
                    }
                }
            }
        }

        for (let a = 1; a < candCount; a++) {
            const idA = candIds[a], dotA = candDots[a];
            let b = a - 1;
            while (b >= 0 && candDots[b] < dotA) {
                candIds[b + 1] = candIds[b]; candDots[b + 1] = candDots[b]; b--;
            }
            candIds[b + 1] = idA; candDots[b + 1] = dotA;
        }

        const tightOffset = i * TIGHT_K;
        let filled = 0;
        if (candCount >= TIGHT_K) {
            const pool = Math.min(candCount, TIGHT_K + 8);
            for (let k = 0; k < TIGHT_K; k++) {
                const pick = k < 4 ? k : Math.floor(rng() * pool);
                tightNeighbors[tightOffset + k] = candIds[pick];
            }
        } else {
            for (let k = 0; k < candCount && filled < TIGHT_K; k++) tightNeighbors[tightOffset + filled++] = candIds[k];
            for (let k = 0; k < fallbackCount && filled < TIGHT_K; k++) tightNeighbors[tightOffset + filled++] = fallbackIds[k];
            while (filled < TIGHT_K) {
                let bestJ = (i + 1 + filled) % count, bestD = 1e9;
                for (let probe = 0; probe < 10; probe++) {
                    const j = Math.floor(rng() * count); if (j === i) continue;
                    const qx = positions[j * 3], qy = positions[j * 3 + 1], qz = positions[j * 3 + 2];
                    const d2 = (qx - px) ** 2 + (qy - py) ** 2 + (qz - pz) ** 2;
                    const mx = (px + qx) * 0.5, my = (py + qy) * 0.5, mz = (pz + qz) * 0.5;
                    if (d2 > 0.0025 && (mx * mx + my * my + mz * mz) > 0.05 && d2 < bestD) { bestD = d2; bestJ = j; }
                }
                tightNeighbors[tightOffset + filled++] = bestJ;
            }
        }

        const arcOffset = i * ARC_K;
        for (let k = 0; k < ARC_K; k++) {
            let chosen = -1, fallbackBest = tightNeighbors[tightOffset], fallbackScore = -1e9;
            for (let probe = 0; probe < 18; probe++) {
                const j = Math.floor(rng() * count); if (j === i) continue;
                const qx = positions[j * 3], qy = positions[j * 3 + 1], qz = positions[j * 3 + 2];
                const d2 = (qx - px) ** 2 + (qy - py) ** 2 + (qz - pz) ** 2;
                const mx = (px + qx) * 0.5, my = (py + qy) * 0.5, mz = (pz + qz) * 0.5;
                const midR2 = mx * mx + my * my + mz * mz;
                // Allow short organic synaptic arcs across rim vines, inward arches & the inner cortical mandala (avoiding center pupil)
                if (d2 >= 0.022 && d2 <= 0.135 && midR2 > 0.018) { chosen = j; break; }
                const score = midR2 * 0.9 - Math.abs(d2 - 0.075);
                if (midR2 > 0.016 && d2 < 0.17 && score > fallbackScore) { fallbackScore = score; fallbackBest = j; }
            }
            arcNeighbors[arcOffset + k] = chosen >= 0 ? chosen : fallbackBest;
        }
    }
    return { tightNeighbors, arcNeighbors };
}

function buildAizawaManifold(seed = 2049) {
    const rng = createRng(seed);
    const { positions, flows, phases, bands, skeletonIndices } = genAizawaFlux(POINT_COUNT, rng);
    const scatterDirs = normalizeAndBuildScatter(positions, flows, POINT_COUNT, rng);
    const { tightNeighbors, arcNeighbors } = buildNeighborGraph(positions, flows, POINT_COUNT, rng);
    return {
        count: POINT_COUNT,
        tightK: TIGHT_K,
        arcK: ARC_K,
        basePositions: positions,
        scatterDirs,
        flowDirs: flows,
        phases,
        bands,
        skeletonIndices,
        tightNeighbors,
        arcNeighbors,
    };
}

// ── WebGL2 HDR Optical Laser & Bloom Renderer (with 2D fallback) ────────────
const FULLSCREEN_VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
    vec2 p = POS[gl_VertexID];
    vUv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`;

const SKELETON_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aFlow;
layout(location = 2) in float aPhase;
layout(location = 3) in float aBand;
layout(location = 4) in vec3 aScatter;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uBeatPulse;
uniform float uIgnition;
uniform float uScale;
uniform float uDisintegrate;
uniform float uAperture;
uniform vec3 uRippleOrigin;
uniform float uRippleRadius;
uniform float uRippleStrength;
out float vPhase;
out float vBand;
out float vDepth;
out float vRipple;
out float vShed;
void main() {
    float ig = 0.04 + 0.96 * uIgnition;
    vec3 p = aPos * uScale * ig;
    // Poised static lock onto the compass frame: whisper-tight cardiac breath (~1%) without detaching
    float breath = 1.0 + uBeatPulse * 0.010 + sin(uTime * 0.85 + aPhase * 6.283185) * 0.003;
    p = p * breath + aFlow * (sin(uTime * 1.2 + aPhase * 18.8495) * 0.004 * ig);
    float shed = smoothstep(0.0, 0.72, uDisintegrate - fract(aPhase * 3.71) * 0.28);
    vec3 radDir = normalize(p + vec3(1e-4, 2e-4, -1e-4));
    float dive = uAperture * uAperture * (3.0 - 2.0 * uAperture);
    // As we dive inside the Heartbeat, the compass-vine portal shell rushes past the viewer's periphery
    p += aScatter * (shed * 0.16 + dive * 1.45);
    p += aFlow * (shed * 0.035 * sin(uTime * 5.2 + aPhase * 22.0));
    p += radDir * (uDisintegrate * 0.055) + p * (dive * 3.6) + vec3(0.0, 0.0, dive * 4.2);
    float rDist = length(p - uRippleOrigin);
    float ring = exp(-pow((rDist - uRippleRadius) / 0.24, 2.0)) * uRippleStrength;
    p += radDir * (ring * 0.055);
    vec4 clip = uViewProj * vec4(p, 1.0);
    gl_Position = clip;
    vPhase = aPhase;
    vBand = aBand;
    vDepth = clip.w;
    vRipple = ring;
    vShed = shed;
}`;

const SKELETON_FRAG = `#version 300 es
precision highp float;
in float vPhase;
in float vBand;
in float vDepth;
in float vRipple;
in float vShed;
uniform float uTime;
uniform float uLuminescence;
uniform float uSkeletonAlpha;
uniform float uFreezeMix;
uniform float uDisintegrate;
uniform float uAperture;
uniform vec3 uSubjBalance;
uniform vec3 uColorCore;
uniform vec3 uColorEdge;
uniform vec3 uColorAccent;
out vec4 fragColor;
void main() {
    if (vDepth <= 0.08) discard;
    float w0 = step(vBand, 0.5);
    float w1 = step(0.5, vBand) * step(vBand, 1.5);
    float w2 = step(1.5, vBand);
    float bandBal = w0 * uSubjBalance.x + w1 * uSubjBalance.y + w2 * uSubjBalance.z;
    float minBal = min(uSubjBalance.x, min(uSubjBalance.y, uSubjBalance.z));
    vec3 subjCol = w0 * vec3(0.40, 0.86, 1.0) + w1 * vec3(0.74, 0.50, 1.0) + w2 * vec3(1.0, 0.80, 0.46);
    vec3 baseCol = mix(uColorEdge, uColorAccent, fract(vPhase * 2.31));
    vec3 col = mix(baseCol, subjCol, (1.0 - minBal) * 0.55);
    col = mix(col, vec3(0.32, 0.90, 0.80), uFreezeMix * 0.65);
    float shimmer = 0.62 + 0.38 * sin(vPhase * 36.0 - uTime * 2.1);
    float fracture = 0.48 + 0.52 * sin(vPhase * 42.0 - uTime * 9.5);
    float balGain = mix(0.35, 1.15, bandBal);
    float depthAtten = clamp(3.1 / max(vDepth, 0.9), 0.30, 1.25);
    float disAtten = mix(1.0, 0.44 * fracture, vShed) * (1.0 - smoothstep(0.08, 0.56, uAperture));
    float alpha = (uSkeletonAlpha * shimmer * balGain * depthAtten * (0.65 + 0.45 * uLuminescence) + vRipple * 0.32) * disAtten;
    fragColor = vec4((col + uColorCore * (vRipple * 0.85 + vShed * 0.25)) * alpha, 1.0);
}`;

const BEAM_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aQuad;
layout(location = 1) in vec3 aP0;
layout(location = 2) in vec3 aP1;
layout(location = 3) in float aEnergy;
layout(location = 4) in float aWidth;
layout(location = 5) in float aTint;
layout(location = 6) in float aCurve;
uniform mat4 uViewProj;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uLuminescence;
uniform float uTime;
uniform float uBeatPulse;
uniform float uIgnition;
uniform float uCamDist;
uniform float uDisintegrate;
uniform float uAperture;
uniform vec3 uRippleOrigin;
uniform float uRippleRadius;
uniform float uRippleStrength;
out float vAcross;
out float vHalfPx;
out float vEnergy;
out float vWidth;
out float vTint;
out float vDepth;
out float vAlong;
out float vCoc;
vec3 evalBeamPos(float t, vec3 p0, vec3 p1, float curve, float tintId) {
    float ig = 0.04 + 0.96 * uIgnition;
    float breath = 1.0 + uBeatPulse * 0.010;
    vec3 p = mix(p0, p1, t) * ig * breath;
    vec3 radDir = normalize(p + vec3(1e-4, 2e-4, -1e-4));
    float arc = sin(t * 3.14159265) * curve * 0.52 * ig;
    float vib = (step(0.10, curve) + uDisintegrate * 0.65) * sin(t * 18.8495 + uTime * 22.0) * sin(t * 3.14159265) * (0.008 + uDisintegrate * 0.015);
    p += radDir * (arc + vib + uDisintegrate * 0.075);
    float rDist = length(p - uRippleOrigin);
    float ring = exp(-pow((rDist - uRippleRadius) / 0.24, 2.0)) * uRippleStrength;
    p += radDir * (ring * 0.055);
    // As the viewer dives inside the Heartbeat, the rim beams rush smoothly past the periphery & dissolve cleanly
    if (uAperture > 0.001) {
        float dive = uAperture * uAperture * (3.0 - 2.0 * uAperture);
        p += p * (dive * 3.4) + vec3(0.0, 0.0, dive * 4.0);
    }
    return p;
}
void main() {
    float t = aQuad.x;
    vec4 clip = uViewProj * vec4(evalBeamPos(t, aP0, aP1, aCurve, aTint), 1.0);
    if (clip.w <= 0.08) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vEnergy = 0.0;
        return;
    }
    vec4 cPrev = uViewProj * vec4(evalBeamPos(max(0.0, t - 0.035), aP0, aP1, aCurve, aTint), 1.0);
    vec4 cNext = uViewProj * vec4(evalBeamPos(min(1.0, t + 0.035), aP0, aP1, aCurve, aTint), 1.0);
    vec2 halfRes = uResolution * 0.5;
    vec2 px = (clip.xy / clip.w) * halfRes;
    vec2 dir = vec2(1.0, 0.0);
    if (cPrev.w > 0.08 && cNext.w > 0.08) {
        vec2 delta = (cNext.xy / cNext.w - cPrev.xy / cPrev.w) * halfRes;
        float len = length(delta);
        if (len > 0.001) dir = delta / len;
    }
    vec2 norm = vec2(-dir.y, dir.x);
    float coc = clamp(abs(clip.w - uCamDist) / 1.5, 0.0, 1.0);
    float lumScale = 0.64 + 0.30 * uLuminescence;
    float halfPx = (0.78 + aWidth * (0.72 + aEnergy * 0.98) * lumScale + coc * 0.85) * uDpr;
    vec2 posPx = px + norm * (aQuad.y * halfPx);
    gl_Position = vec4(posPx / halfRes, 0.0, 1.0);
    vAcross = aQuad.y;
    vHalfPx = halfPx;
    vEnergy = aEnergy * (1.0 + uDisintegrate * 0.22) * (1.0 - smoothstep(0.08, 0.58, uAperture));
    vWidth = aWidth;
    vTint = aTint;
    vDepth = clip.w;
    vAlong = t;
    vCoc = coc;
}`;

const BEAM_FRAG = `#version 300 es
precision highp float;
in float vAcross;
in float vHalfPx;
in float vEnergy;
in float vWidth;
in float vTint;
in float vDepth;
in float vAlong;
in float vCoc;
uniform float uDpr;
uniform float uLuminescence;
uniform float uFreezeMix;
uniform vec3 uColorCore;
uniform vec3 uColorEdge;
uniform vec3 uColorAccent;
out vec4 fragColor;
void main() {
    if (vEnergy <= 0.002) discard;
    float distPx = abs(vAcross) * (vHalfPx / max(uDpr, 1.0));
    float coreSigma = 0.26 + vWidth * (0.24 + vEnergy * 0.22) + vCoc * 0.55;
    float haloSigma = 0.85 + vWidth * (0.95 + uLuminescence * 0.55) + vCoc * 1.15;
    float core = exp(-(distPx * distPx) / (coreSigma * coreSigma)) / (1.0 + vCoc * 1.1);
    float halo = exp(-distPx / haloSigma);
    float endCap = smoothstep(0.0, 0.07, vAlong) * smoothstep(1.0, 0.93, vAlong);
    float tipBoost = mix(0.45, 1.55, smoothstep(0.0, 1.0, vAlong)) * endCap;
    float energyPow = pow(vEnergy, 1.25) * tipBoost;
    float depthAtten = clamp(3.3 / max(vDepth, 0.9), 0.38, 1.35);
    vec3 tintCol = mix(uColorEdge, uColorAccent, clamp(vTint, 0.0, 1.0));
    tintCol = mix(tintCol, vec3(0.32, 0.92, 0.82), uFreezeMix * 0.50);
    // Preserve true clinical spectrum saturation instead of blowing out to white glare
    vec3 coreCol = mix(tintCol, uColorCore, 0.28);
    vec3 col = (coreCol * core * 1.16 + tintCol * halo * 0.82) * energyPow * (0.60 + 0.40 * uLuminescence) * depthAtten;
    fragColor = vec4(col, 1.0);
}`;

const NODE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aFlash;
layout(location = 2) in float aPhase;
layout(location = 3) in vec3 aFlow;
layout(location = 4) in float aBand;
layout(location = 5) in vec3 aScatter;
uniform mat4 uViewProj;
uniform float uDpr;
uniform float uLuminescence;
uniform float uDormantAlpha;
uniform float uTime;
uniform float uBeatPulse;
uniform float uIgnition;
uniform float uCamDist;
uniform float uDisintegrate;
uniform float uAperture;
uniform vec3 uRippleOrigin;
uniform float uRippleRadius;
uniform float uRippleStrength;
out float vFlash;
out float vPhase;
out float vDepth;
out float vBand;
out float vCoc;
out float vRipple;
out float vShed;
void main() {
    float ig = 0.04 + 0.96 * uIgnition;
    vec3 p = aPos * ig;
    float breath = 1.0 + uBeatPulse * 0.010 + sin(uTime * 0.85 + aPhase * 6.283185) * 0.003;
    p = p * breath + aFlow * (sin(uTime * 1.2 + aPhase * 18.8495) * 0.004 * ig);
    // Surgical micro-disintegration while holding: outer-phase grains shed slightly first
    float shed = smoothstep(0.0, 0.70, uDisintegrate - fract(aPhase * 3.71) * 0.30);
    vec3 radDir = normalize(p + vec3(1e-4, 2e-4, -1e-4));
    vec3 tremor = vec3(
        sin(uTime * 19.0 + aPhase * 43.0),
        cos(uTime * 17.0 + aPhase * 31.0),
        sin(uTime * 21.0 + aPhase * 59.0)
    ) * (0.0055 * shed);
    p += aScatter * (shed * 0.175) + tremor;
    p += aFlow * (shed * 0.042 * sin(uTime * 4.8 + aPhase * 20.0));
    p += radDir * (uDisintegrate * 0.06);
    float rDist = length(p - uRippleOrigin);
    float ring = exp(-pow((rDist - uRippleRadius) / 0.24, 2.0)) * uRippleStrength;
    p += radDir * (ring * 0.055);

    // Inside-the-Heartbeat volumetric immersion: smoothly unfurl all 3,600 sparkles across
    // the entire edge-to-edge 3D backdrop surrounding the camera (zero fixed circle boundary!)
    float dive = uAperture * uAperture * (3.0 - 2.0 * uAperture);
    if (dive > 0.0005) {
        vec3 h = fract(sin(vec3(
            aPhase * 127.1 + aBand * 31.7 + aScatter.z * 19.3,
            aPhase * 269.5 + aScatter.x * 43.3 + aBand * 17.1,
            aPhase * 419.2 + aScatter.y * 71.9 + aPhase * 13.7
        )) * 43758.5453) * 2.0 - 1.0;
        float iz = mix(-5.6, 2.1, h.z * 0.5 + 0.5);
        float zFromCam = max(1.2, 3.6 - iz);
        vec3 insidePos = vec3(
            h.x * zFromCam * 0.86 + sin(uTime * 0.19 + aPhase * 19.0) * 0.18,
            h.y * zFromCam * 0.50 + cos(uTime * 0.16 + aPhase * 23.0) * 0.14,
            iz + sin(uTime * 0.22 + aPhase * 13.0) * 0.20
        );
        // Brief outward rush past the viewer during early dive before settling into the calm cosmic interior
        vec3 rush = radDir * sin(dive * 3.14159265) * 0.65;
        p = mix(p, insidePos, dive) + rush;
    }

    vec4 clip = uViewProj * vec4(p, 1.0);
    if (clip.w <= 0.12) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vFlash = 0.0;
        vShed = 0.0;
        return;
    }
    gl_Position = clip;
    float coc = clamp(abs(clip.w - uCamDist) / mix(1.45, 3.4, dive), 0.0, 1.0);
    float distScale = clamp(mix(2.8, 3.6, dive) / clip.w, 0.35, 2.6);
    float insideSize = 1.4 + pow(fract(aPhase * 17.31), 2.0) * 4.4;
    float baseSize = mix(1.8 + uDormantAlpha * 10.0 + shed * 2.2, insideSize, dive);
    float flashSize = aFlash * (9.5 + uLuminescence * 4.5) * (1.0 - dive);
    gl_PointSize = (baseSize + flashSize + coc * mix(3.0, 2.6, dive) + ring * 5.5) * distScale * uDpr;
    vFlash = aFlash;
    vPhase = aPhase;
    vDepth = clip.w;
    vBand = aBand;
    vCoc = coc;
    vRipple = ring;
    vShed = shed;
}`;

const NODE_FRAG = `#version 300 es
precision highp float;
in float vFlash;
in float vPhase;
in float vDepth;
in float vBand;
in float vCoc;
in float vRipple;
in float vShed;
uniform float uLuminescence;
uniform float uDormantAlpha;
uniform float uTime;
uniform float uBeatPulse;
uniform float uFreezeMix;
uniform float uDisintegrate;
uniform float uAperture;
uniform vec3 uSubjBalance;
uniform vec3 uColorCore;
uniform vec3 uColorEdge;
uniform vec3 uColorAccent;
out vec4 fragColor;
void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;
    float r = sqrt(r2);
    float depthAtten = clamp(mix(3.2, 4.4, uAperture) / max(vDepth, 0.9), 0.28, 1.35);
    float w0 = step(vBand, 0.5);
    float w1 = step(0.5, vBand) * step(vBand, 1.5);
    float w2 = step(1.5, vBand);
    float bandBal = w0 * uSubjBalance.x + w1 * uSubjBalance.y + w2 * uSubjBalance.z;
    float minBal = min(uSubjBalance.x, min(uSubjBalance.y, uSubjBalance.z));
    vec3 subjCol = w0 * vec3(0.40, 0.86, 1.0) + w1 * vec3(0.74, 0.50, 1.0) + w2 * vec3(1.0, 0.80, 0.46);
    vec3 baseCol = mix(uColorEdge, uColorAccent, fract(vPhase * 1.73));
    baseCol = mix(baseCol, subjCol, (1.0 - minBal) * 0.52);
    baseCol = mix(baseCol, vec3(0.32, 0.90, 0.80), uFreezeMix * 0.58);
    float balGain = mix(0.40, 1.15, bandBal);
    float dofSoft = 1.0 / (1.0 + vCoc * 1.35);
    float dormant = exp(-r2 * mix(8.5, 4.2, vCoc)) * (uDormantAlpha + vShed * 0.032) * 0.50 * balGain;
    float spikeCore = exp(-r2 * mix(22.0, 8.0, vCoc)) * dofSoft;
    float spikeHalo = exp(-r * mix(5.2, 3.0, vCoc));
    float crossGlint = (exp(-abs(uv.x) * 28.0) + exp(-abs(uv.y) * 28.0)) * exp(-r * 4.4) * 0.42 * (1.0 - vCoc * 0.7);
    float activeFlash = vFlash + vRipple * 1.25 + vShed * 0.22;
    float flashStrength = pow(max(activeFlash, 0.0), 1.35) * (1.35 + uLuminescence * 1.45);
    vec3 coreSpark = mix(baseCol, uColorCore, 0.46);
    vec3 outsideCol = baseCol * dormant +
        (coreSpark * (spikeCore * 1.55 + crossGlint * 0.65) + baseCol * spikeHalo * 0.95) * flashStrength;

    // Calm independent cosmic sparkles inside (decoupled from heartbeat pulse)
    float twinkleFreq = 0.65 + fract(vPhase * 9.13) * 1.45;
    float twinkle = 0.30 + 0.70 * pow(0.5 + 0.5 * sin(uTime * twinkleFreq + vPhase * 53.0), 2.2);
    float starTier = step(0.82, fract(vPhase * 19.7));
    float insideEnergy = twinkle * (0.34 + 0.22 * uLuminescence + starTier * 0.46) * balGain;
    vec3 insideCol = (coreSpark * (spikeCore * 0.92 + crossGlint * (0.30 + starTier * 0.52)) + baseCol * spikeHalo * 0.40) * insideEnergy;

    vec3 col = mix(outsideCol, insideCol, uAperture);
    fragColor = vec4(col * depthAtten, 1.0);
}`;

const PERSIST_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSceneTex;
uniform sampler2D uPrevTrailTex;
uniform float uDecay;
out vec4 fragColor;
void main() {
    vec3 scene = texture(uSceneTex, vUv).rgb;
    vec3 prev = texture(uPrevTrailTex, vUv).rgb * uDecay;
    vec3 trailCompressed = prev / (1.0 + max(prev.r, max(prev.g, prev.b)) * 0.22);
    vec3 combined = trailCompressed + scene;
    fragColor = vec4(min(combined, vec3(12.0)), 1.0);
}`;

const THRESHOLD_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;
out vec4 fragColor;
vec3 sampleSoft(vec2 uv) {
    vec3 c = texture(uTex, uv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = (soft * soft) / (4.0 * uKnee + 1e-5);
    float contrib = max(soft, br - uThreshold) / max(br, 1e-5);
    return c * max(contrib, 0.0);
}
void main() {
    vec2 d = uTexelSize;
    vec3 s = sampleSoft(vUv) * 0.4;
    s += sampleSoft(vUv + vec2(-d.x, -d.y)) * 0.15;
    s += sampleSoft(vUv + vec2( d.x, -d.y)) * 0.15;
    s += sampleSoft(vUv + vec2(-d.x,  d.y)) * 0.15;
    s += sampleSoft(vUv + vec2( d.x,  d.y)) * 0.15;
    fragColor = vec4(s, 1.0);
}`;

const DOWNSAMPLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
out vec4 fragColor;
void main() {
    vec2 d = uTexelSize;
    vec3 sum = texture(uTex, vUv).rgb * 0.25;
    sum += texture(uTex, vUv + vec2(-d.x,  0.0)).rgb * 0.125;
    sum += texture(uTex, vUv + vec2( d.x,  0.0)).rgb * 0.125;
    sum += texture(uTex, vUv + vec2( 0.0, -d.y)).rgb * 0.125;
    sum += texture(uTex, vUv + vec2( 0.0,  d.y)).rgb * 0.125;
    sum += texture(uTex, vUv + vec2(-d.x, -d.y)).rgb * 0.0625;
    sum += texture(uTex, vUv + vec2( d.x, -d.y)).rgb * 0.0625;
    sum += texture(uTex, vUv + vec2(-d.x,  d.y)).rgb * 0.0625;
    sum += texture(uTex, vUv + vec2( d.x,  d.y)).rgb * 0.0625;
    fragColor = vec4(sum, 1.0);
}`;

const UPSAMPLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uRadius;
out vec4 fragColor;
void main() {
    vec2 d = uTexelSize * uRadius;
    vec3 sum = texture(uTex, vUv).rgb * 4.0;
    sum += texture(uTex, vUv + vec2(-d.x,  0.0)).rgb * 2.0;
    sum += texture(uTex, vUv + vec2( d.x,  0.0)).rgb * 2.0;
    sum += texture(uTex, vUv + vec2( 0.0, -d.y)).rgb * 2.0;
    sum += texture(uTex, vUv + vec2( 0.0,  d.y)).rgb * 2.0;
    sum += texture(uTex, vUv + vec2(-d.x, -d.y)).rgb;
    sum += texture(uTex, vUv + vec2( d.x, -d.y)).rgb;
    sum += texture(uTex, vUv + vec2(-d.x,  d.y)).rgb;
    sum += texture(uTex, vUv + vec2( d.x,  d.y)).rgb;
    fragColor = vec4(sum * 0.0625, 1.0);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTrailTex;
uniform sampler2D uBloomTex;
uniform sampler2D uStreakTex;
uniform float uStreakTexelX;
uniform float uAspect;
uniform float uBloomStrength;
uniform float uLuminescence;
uniform float uTime;
uniform float uBeatPulse;
uniform float uFreezeMix;
uniform float uPactMix;
uniform float uIgnition;
uniform float uDisintegrate;
uniform float uAperture;
uniform float uMuteMix;
uniform float uCompassOuterR;
uniform vec3 uVibeColor;
uniform vec3 uColorCore;
uniform vec3 uColorEdge;
uniform vec3 uColorAccent;
out vec4 fragColor;
vec3 acesToneMap(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float segDist(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
}
// Sharp, energetic, faint jagged static arcs matching the Home Screen laser filaments (sparse & restrained)
float sharpStaticArc(vec2 p, float scale, float t) {
    vec2 g = p * scale;
    vec2 cell = floor(g);
    vec2 local = fract(g) - 0.5;
    float h0 = hash12(cell * 17.3 + 3.1);
    float rate = 2.6 + h0 * 3.8;
    float slot = floor(t * rate + h0 * 41.0);
    float f = fract(t * rate + h0 * 41.0);
    float fire = step(0.935, hash12(cell * 31.7 + slot * 19.3));
    if (fire < 0.5) return 0.0;
    float env = smoothstep(0.0, 0.07, f) * pow(1.0 - f, 1.75) * (0.68 + 0.32 * sin(f * 42.0));
    float h1 = hash12(cell * 43.1 + slot * 7.9);
    float h2 = hash12(cell * 59.7 + slot * 13.1);
    float h3 = hash12(cell * 71.3 + slot * 23.7);
    float h4 = hash12(cell * 89.1 + slot * 29.3);
    vec2 q = local - (vec2(h1, h2) - 0.5) * 0.34;
    float a = h3 * 6.283185;
    float ca = cos(a), sa = sin(a);
    q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
    float len = 0.14 + h4 * 0.14;
    vec2 p0 = vec2(-len, 0.0);
    vec2 p1 = vec2(-len * 0.34, (h1 - 0.5) * 0.105);
    vec2 p2 = vec2( len * 0.28, (h2 - 0.5) * 0.105);
    vec2 p3 = vec2( len, (h3 - 0.5) * 0.04);
    float d = min(segDist(q, p0, p1), min(segDist(q, p1, p2), segDist(q, p2, p3)));
    if (h4 > 0.52) {
        vec2 forkEnd = p1 + vec2(len * 0.38, (h3 - 0.5) * 0.13);
        d = min(d, segDist(q, p1, forkEnd) * 1.15);
    }
    float core = exp(-d * 340.0);
    float halo = exp(-d * 78.0) * 0.26;
    return (core + halo) * env;
}
void main() {
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 disp = centered * (0.0014 * uLuminescence * (0.4 + r2));
    float r = texture(uTrailTex, vUv + disp).r;
    float g = texture(uTrailTex, vUv).g;
    float b = texture(uTrailTex, vUv - disp).b;
    vec3 hdr = vec3(r, g, b) + texture(uBloomTex, vUv).rgb * uBloomStrength;

    // Crisp trails + tight selective sparkle bloom (zero hazy horizontal streak or compass blur)
    vec2 ac = vec2(centered.x * uAspect, centered.y);
    float rad = length(ac);
    float ang = atan(ac.y, ac.x);
    float nRad = rad / max(uCompassOuterR, 0.08);
    float beat = clamp(uBeatPulse, 0.0, 1.6);
    float lumGain = clamp(0.68 + 0.34 * uLuminescence, 0.60, 1.38);
    float centerVis = uIgnition * (1.0 - uAperture) * (1.0 - uMuteMix * 0.24);
    float coreFalloff = 1.0 / (1.0 + 0.34 * beat);
    float pupilCore = exp(-nRad * nRad * 140.0 * coreFalloff) * (0.14 + 0.74 * beat + 0.42 * uDisintegrate);
    float innerSpread = 5.0 / (1.0 + 0.34 * beat);
    float innerGlow = exp(-nRad * innerSpread) * (0.085 + 0.38 * beat + 0.18 * uDisintegrate);
    float outerCorona = exp(-nRad * nRad * 3.6) * (0.026 + 0.115 * beat + 0.08 * uDisintegrate);
    float pulseRingR = 0.07 + beat * 0.16;
    float pulseRingD = nRad - pulseRingR;
    float beatHalo = exp(-pulseRingD * pulseRingD * 82.0) * beat * 0.16;
    vec3 coreCol = mix(uColorCore, vec3(0.76, 0.99, 0.94), uFreezeMix * 0.55);
    vec3 auraCol = mix(mix(uColorEdge, uColorAccent, 0.38), vec3(0.24, 0.85, 0.76), uFreezeMix * 0.72);
    vec3 deepAuraCol = mix(uColorEdge, vec3(0.18, 0.82, 0.72), uFreezeMix * 0.72);
    vec3 hotMidCol = mix(auraCol, coreCol, 0.20);
    hdr += (coreCol * pupilCore + hotMidCol * (innerGlow + beatHalo) + deepAuraCol * outerCorona) * lumGain * centerVis;

    // Subtle iris aperture ring warming the core as hold micro-disintegrates & opens
    if (uDisintegrate > 0.01 && uAperture < 0.95) {
        float irisR = 0.07 + uDisintegrate * 0.14 + uAperture * 0.46;
        float irisD = abs(rad - irisR);
        float irisGlow = exp(-irisD * irisD * 3800.0) * uDisintegrate * (1.0 - uAperture) * 0.28;
        hdr += mix(uColorAccent, vec3(0.86, 0.95, 1.0), 0.55) * irisGlow;
    }

    // Whisper-thin optical containment halo while locked into an active Pact
    if (uPactMix > 0.01) {
        float ringDist = abs(rad - 0.36);
        float pactRing = exp(-ringDist * ringDist * 14000.0) * uPactMix * (0.14 + 0.05 * sin(ang * 6.0 - uTime * 1.4));
        hdr += mix(uColorAccent, vec3(0.45, 0.94, 0.80), 0.55) * pactRing;
    }

    // Pitch-black interior backdrop (aside from particle glow) + sparse sharp faint Home-Screen-style static arcs
    if (uAperture > 0.01) {
        float arcA = sharpStaticArc(ac, 3.6, uTime);
        float arcB = sharpStaticArc(ac + vec2(1.41, -1.87), 5.6, uTime * 1.17 + 7.3);
        vec3 arcCol = mix(auraCol, vec3(0.88, 0.95, 1.0), 0.32);
        hdr += arcCol * (arcA * 0.24 + arcB * 0.17) * uAperture;
    }

    float vig = 1.0 - smoothstep(0.32, 1.15, r2 * mix(1.45, 0.95, uAperture));
    hdr *= mix(mix(0.65, 0.88, uAperture), 1.0, vig);
    hdr += vec3(0.0022, 0.0026, 0.0042) * vig * (1.0 - uAperture);
    vec3 srgb = pow(acesToneMap(hdr), vec3(1.0 / 2.2));
    float grain = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 193.0) - 0.5) * 0.010 * (1.0 - uAperture * 0.85);
    fragColor = vec4(clamp(srgb + grain, 0.0, 1.0), 1.0);
}`;

function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error('Shader compile error: ' + log);
    }
    return shader;
}

function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
}

function getUniforms(gl, prog, names) {
    const map = {};
    for (const n of names) map[n] = gl.getUniformLocation(prog, n);
    return map;
}

function createRenderTarget(gl, width, height, useFloat) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (useFloat) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width, height };
}

function destroyRenderTarget(gl, rt) {
    if (!rt) return;
    gl.deleteFramebuffer(rt.fbo);
    gl.deleteTexture(rt.tex);
}

class KLSRWebGL2Renderer {
    constructor(canvas, maxSegments, nodeCount) {
        this.canvas = canvas;
        this.maxSegments = maxSegments;
        this.nodeCount = nodeCount;
        const gl = canvas.getContext('webgl2', {
            alpha: false, antialias: false, depth: false, stencil: false,
            powerPreference: 'high-performance', preserveDrawingBuffer: false,
        });
        if (!gl) throw new Error('WebGL2 unavailable');
        this.gl = gl;
        const extFloat = gl.getExtension('EXT_color_buffer_float');
        const extHalf = gl.getExtension('EXT_color_buffer_half_float');
        this.useFloat = Boolean(extFloat || extHalf);
        this.width = 1;
        this.height = 1;
        this.dpr = 1;
        this.trailIdx = 0;
        this.skeletonCount = 0;
        this.instanceStrideFloats = 10;
        this.instanceData = new Float32Array(this.maxSegments * this.instanceStrideFloats);
        this._initShaders();
        this._initBuffers();
        this.resize();
    }

    _initShaders() {
        const gl = this.gl;
        this.skeletonProg = createProgram(gl, SKELETON_VERT, SKELETON_FRAG);
        this.skeletonU = getUniforms(gl, this.skeletonProg, [
            'uViewProj', 'uTime', 'uBeatPulse', 'uIgnition', 'uScale', 'uLuminescence', 'uSkeletonAlpha', 'uFreezeMix',
            'uDisintegrate', 'uAperture',
            'uRippleOrigin', 'uRippleRadius', 'uRippleStrength', 'uSubjBalance', 'uColorCore', 'uColorEdge', 'uColorAccent',
        ]);
        this.beamProg = createProgram(gl, BEAM_VERT, BEAM_FRAG);
        this.beamU = getUniforms(gl, this.beamProg, [
            'uViewProj', 'uResolution', 'uDpr', 'uLuminescence', 'uTime', 'uBeatPulse', 'uIgnition', 'uCamDist',
            'uFreezeMix', 'uDisintegrate', 'uAperture',
            'uRippleOrigin', 'uRippleRadius', 'uRippleStrength', 'uColorCore', 'uColorEdge', 'uColorAccent',
        ]);
        this.nodeProg = createProgram(gl, NODE_VERT, NODE_FRAG);
        this.nodeU = getUniforms(gl, this.nodeProg, [
            'uViewProj', 'uDpr', 'uLuminescence', 'uDormantAlpha', 'uTime', 'uBeatPulse', 'uIgnition', 'uCamDist',
            'uFreezeMix', 'uDisintegrate', 'uAperture',
            'uRippleOrigin', 'uRippleRadius', 'uRippleStrength', 'uSubjBalance', 'uColorCore', 'uColorEdge', 'uColorAccent',
        ]);
        this.persistProg = createProgram(gl, FULLSCREEN_VERT, PERSIST_FRAG);
        this.persistU = getUniforms(gl, this.persistProg, ['uSceneTex', 'uPrevTrailTex', 'uDecay']);
        this.threshProg = createProgram(gl, FULLSCREEN_VERT, THRESHOLD_FRAG);
        this.threshU = getUniforms(gl, this.threshProg, ['uTex', 'uTexelSize', 'uThreshold', 'uKnee']);
        this.downProg = createProgram(gl, FULLSCREEN_VERT, DOWNSAMPLE_FRAG);
        this.downU = getUniforms(gl, this.downProg, ['uTex', 'uTexelSize']);
        this.upProg = createProgram(gl, FULLSCREEN_VERT, UPSAMPLE_FRAG);
        this.upU = getUniforms(gl, this.upProg, ['uTex', 'uTexelSize', 'uRadius']);
        this.compProg = createProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG);
        this.compU = getUniforms(gl, this.compProg, [
            'uTrailTex', 'uBloomTex', 'uStreakTex', 'uStreakTexelX', 'uAspect', 'uBloomStrength',
            'uLuminescence', 'uTime', 'uBeatPulse', 'uFreezeMix', 'uPactMix', 'uIgnition',
            'uDisintegrate', 'uAperture', 'uMuteMix', 'uCompassOuterR', 'uVibeColor', 'uColorCore', 'uColorEdge', 'uColorAccent',
        ]);
    }

    _initBuffers() {
        const gl = this.gl;
        this.emptyVao = gl.createVertexArray();
        this.beamVao = gl.createVertexArray();
        gl.bindVertexArray(this.beamVao);

        const segs = 8;
        const quadVerts = new Float32Array((segs + 1) * 4);
        for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            quadVerts[i * 4] = t;
            quadVerts[i * 4 + 1] = -1;
            quadVerts[i * 4 + 2] = t;
            quadVerts[i * 4 + 3] = 1;
        }
        this.beamQuadVertCount = (segs + 1) * 2;
        this.quadVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
        gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        this.instanceVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.instanceData.byteLength, gl.DYNAMIC_DRAW);
        const stride = this.instanceStrideFloats * 4;
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(1, 1);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 12); gl.vertexAttribDivisor(2, 1);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24); gl.vertexAttribDivisor(3, 1);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 28); gl.vertexAttribDivisor(4, 1);
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(5, 1);
        gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 1, gl.FLOAT, false, stride, 36); gl.vertexAttribDivisor(6, 1);

        this.nodeVao = gl.createVertexArray();
        gl.bindVertexArray(this.nodeVao);
        this.nodePosVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodePosVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 3 * 4, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

        this.nodeFlashVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeFlashVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 4, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);

        this.nodePhaseVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodePhaseVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 4, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);

        this.nodeFlowVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeFlowVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 3 * 4, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 0, 0);

        this.nodeBandVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeBandVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 4, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 0, 0);

        this.nodeScatterVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeScatterVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 3 * 4, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 3, gl.FLOAT, false, 0, 0);

        this.skeletonVao = gl.createVertexArray();
        gl.bindVertexArray(this.skeletonVao);
        this.skeletonPosVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.skeletonPosVbo);
        gl.bufferData(gl.ARRAY_BUFFER, this.nodeCount * 3 * 4, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeFlowVbo);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodePhaseVbo);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeBandVbo);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeScatterVbo);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 0, 0);
        this.skeletonIbo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.skeletonIbo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, 4, gl.STATIC_DRAW);

        gl.bindVertexArray(null);
    }

    resize() {
        const gl = this.gl;
        this.dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2.0);
        const w = Math.max(2, Math.floor(((typeof window !== 'undefined' && window.innerWidth) || 800) * this.dpr));
        const h = Math.max(2, Math.floor(((typeof window !== 'undefined' && window.innerHeight) || 600) * this.dpr));
        if (w === this.width && h === this.height && this.sceneFBO) return;
        this.width = w; this.height = h;
        this.canvas.width = w; this.canvas.height = h;

        destroyRenderTarget(gl, this.sceneFBO);
        destroyRenderTarget(gl, this.trailFBOs && this.trailFBOs[0]);
        destroyRenderTarget(gl, this.trailFBOs && this.trailFBOs[1]);
        if (this.bloomMips) this.bloomMips.forEach((m) => destroyRenderTarget(gl, m));

        this.sceneFBO = createRenderTarget(gl, w, h, this.useFloat);
        this.trailFBOs = [createRenderTarget(gl, w, h, this.useFloat), createRenderTarget(gl, w, h, this.useFloat)];
        this.clearTrails();

        this.bloomMips = [];
        let bw = w, bh = h;
        for (let level = 0; level < 5; level++) {
            bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
            this.bloomMips.push(createRenderTarget(gl, bw, bh, this.useFloat));
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    clearTrails() {
        const gl = this.gl;
        if (!this.trailFBOs) return;
        for (let i = 0; i < 2; i++) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailFBOs[i].fbo);
            gl.viewport(0, 0, this.width, this.height);
            gl.clearColor(0, 0, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    uploadPhases(phases) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.nodePhaseVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, phases);
    }

    uploadFlows(flows) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.nodeFlowVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, flows);
    }

    uploadBands(bands) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.nodeBandVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, bands);
    }

    uploadScatter(scatterDirs) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.nodeScatterVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, scatterDirs);
    }

    uploadSkeletonPositions(basePositions) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.skeletonPosVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, basePositions);
    }

    uploadSkeleton(indices) {
        if (!indices || !indices.length) return;
        this.skeletonCount = indices.length;
        this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, this.skeletonIbo);
        this.gl.bufferData(this.gl.ELEMENT_ARRAY_BUFFER, indices, this.gl.STATIC_DRAW);
    }

    uploadNodePositions(nodePositions) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.nodePosVbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, nodePositions);
    }

    render({
        viewProj, nodeFlashes, segmentCount, luminescence, persistence, dormantAlpha,
        spec, time, dt, beatPulse = 0, ignition = 1, camDist = 5.55,
        freezeMix = 0, pactMix = 0, muteMix = 0, disintegrate = 0, aperture = 0,
        compassOuterR = 0.29, vibeColor = [0.49, 0.83, 0.99],
        skeletonAlpha = 0.14, skeletonScale = 1.0,
        subjBalance = [1, 1, 1], rippleOrigin = [0, 0, 0], rippleRadius = 0, rippleStrength = 0,
    }) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fbo);
        gl.viewport(0, 0, this.width, this.height);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);

        if (this.skeletonCount > 0 && skeletonAlpha > 0.002 && aperture < 0.65) {
            gl.useProgram(this.skeletonProg);
            gl.uniformMatrix4fv(this.skeletonU.uViewProj, false, viewProj);
            gl.uniform1f(this.skeletonU.uTime, time);
            gl.uniform1f(this.skeletonU.uBeatPulse, beatPulse);
            gl.uniform1f(this.skeletonU.uIgnition, ignition);
            gl.uniform1f(this.skeletonU.uScale, skeletonScale);
            gl.uniform1f(this.skeletonU.uLuminescence, luminescence);
            gl.uniform1f(this.skeletonU.uSkeletonAlpha, skeletonAlpha);
            gl.uniform1f(this.skeletonU.uFreezeMix, freezeMix);
            gl.uniform1f(this.skeletonU.uDisintegrate, disintegrate);
            gl.uniform1f(this.skeletonU.uAperture, aperture);
            gl.uniform3fv(this.skeletonU.uRippleOrigin, rippleOrigin);
            gl.uniform1f(this.skeletonU.uRippleRadius, rippleRadius);
            gl.uniform1f(this.skeletonU.uRippleStrength, rippleStrength);
            gl.uniform3fv(this.skeletonU.uSubjBalance, subjBalance);
            gl.uniform3fv(this.skeletonU.uColorCore, spec.core);
            gl.uniform3fv(this.skeletonU.uColorEdge, spec.edge);
            gl.uniform3fv(this.skeletonU.uColorAccent, spec.accent);
            gl.bindVertexArray(this.skeletonVao);
            gl.drawElements(gl.LINES, this.skeletonCount, gl.UNSIGNED_SHORT, 0);
        }

        gl.bindBuffer(gl.ARRAY_BUFFER, this.nodeFlashVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, nodeFlashes);
        gl.useProgram(this.nodeProg);
        gl.uniformMatrix4fv(this.nodeU.uViewProj, false, viewProj);
        gl.uniform1f(this.nodeU.uDpr, this.dpr);
        gl.uniform1f(this.nodeU.uLuminescence, luminescence);
        gl.uniform1f(this.nodeU.uDormantAlpha, dormantAlpha);
        gl.uniform1f(this.nodeU.uTime, time);
        gl.uniform1f(this.nodeU.uBeatPulse, beatPulse);
        gl.uniform1f(this.nodeU.uIgnition, ignition);
        gl.uniform1f(this.nodeU.uCamDist, camDist);
        gl.uniform1f(this.nodeU.uFreezeMix, freezeMix);
        gl.uniform1f(this.nodeU.uDisintegrate, disintegrate);
        gl.uniform1f(this.nodeU.uAperture, aperture);
        gl.uniform3fv(this.nodeU.uRippleOrigin, rippleOrigin);
        gl.uniform1f(this.nodeU.uRippleRadius, rippleRadius);
        gl.uniform1f(this.nodeU.uRippleStrength, rippleStrength);
        gl.uniform3fv(this.nodeU.uSubjBalance, subjBalance);
        gl.uniform3fv(this.nodeU.uColorCore, spec.core);
        gl.uniform3fv(this.nodeU.uColorEdge, spec.edge);
        gl.uniform3fv(this.nodeU.uColorAccent, spec.accent);
        gl.bindVertexArray(this.nodeVao);
        gl.drawArrays(gl.POINTS, 0, this.nodeCount);

        if (segmentCount > 0 && aperture < 0.65) {
            const count = Math.min(segmentCount, this.maxSegments);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceVbo);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instanceData.subarray(0, count * this.instanceStrideFloats));
            gl.useProgram(this.beamProg);
            gl.uniformMatrix4fv(this.beamU.uViewProj, false, viewProj);
            gl.uniform2f(this.beamU.uResolution, this.width, this.height);
            gl.uniform1f(this.beamU.uDpr, this.dpr);
            gl.uniform1f(this.beamU.uLuminescence, luminescence);
            gl.uniform1f(this.beamU.uTime, time);
            gl.uniform1f(this.beamU.uBeatPulse, beatPulse);
            gl.uniform1f(this.beamU.uIgnition, ignition);
            gl.uniform1f(this.beamU.uCamDist, camDist);
            gl.uniform1f(this.beamU.uFreezeMix, freezeMix);
            gl.uniform1f(this.beamU.uDisintegrate, disintegrate);
            gl.uniform1f(this.beamU.uAperture, aperture);
            gl.uniform3fv(this.beamU.uRippleOrigin, rippleOrigin);
            gl.uniform1f(this.beamU.uRippleRadius, rippleRadius);
            gl.uniform1f(this.beamU.uRippleStrength, rippleStrength);
            gl.uniform3fv(this.beamU.uColorCore, spec.core);
            gl.uniform3fv(this.beamU.uColorEdge, spec.edge);
            gl.uniform3fv(this.beamU.uColorAccent, spec.accent);
            gl.bindVertexArray(this.beamVao);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.beamQuadVertCount, count);
        }

        gl.disable(gl.BLEND);
        gl.bindVertexArray(this.emptyVao);

        const srcTrail = this.trailFBOs[this.trailIdx];
        const dstTrail = this.trailFBOs[1 - this.trailIdx];
        const frameNormDecay = Math.pow(persistence, Math.max(dt, 0.001) * 60.0);

        gl.bindFramebuffer(gl.FRAMEBUFFER, dstTrail.fbo);
        gl.viewport(0, 0, this.width, this.height);
        gl.useProgram(this.persistProg);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex); gl.uniform1i(this.persistU.uSceneTex, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, srcTrail.tex); gl.uniform1i(this.persistU.uPrevTrailTex, 1);
        gl.uniform1f(this.persistU.uDecay, frameNormDecay);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.trailIdx = 1 - this.trailIdx;

        const mip0 = this.bloomMips[0];
        gl.bindFramebuffer(gl.FRAMEBUFFER, mip0.fbo);
        gl.viewport(0, 0, mip0.width, mip0.height);
        gl.useProgram(this.threshProg);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dstTrail.tex); gl.uniform1i(this.threshU.uTex, 0);
        gl.uniform2f(this.threshU.uTexelSize, 1.0 / this.width, 1.0 / this.height);
        gl.uniform1f(this.threshU.uThreshold, Math.max(0.48, 1.02 - luminescence * 0.16));
        gl.uniform1f(this.threshU.uKnee, 0.32);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.useProgram(this.downProg);
        for (let i = 0; i < this.bloomMips.length - 1; i++) {
            const from = this.bloomMips[i], to = this.bloomMips[i + 1];
            gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
            gl.viewport(0, 0, to.width, to.height);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform1i(this.downU.uTex, 0);
            gl.uniform2f(this.downU.uTexelSize, 1.0 / from.width, 1.0 / from.height);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(this.upProg);
        for (let i = this.bloomMips.length - 1; i > 0; i--) {
            const from = this.bloomMips[i], to = this.bloomMips[i - 1];
            gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
            gl.viewport(0, 0, to.width, to.height);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform1i(this.upU.uTex, 0);
            gl.uniform2f(this.upU.uTexelSize, 1.0 / from.width, 1.0 / from.height);
            gl.uniform1f(this.upU.uRadius, 1.05 + luminescence * 0.12);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.BLEND);

        const streakMip = this.bloomMips[2] || this.bloomMips[this.bloomMips.length - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.width, this.height);
        gl.useProgram(this.compProg);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dstTrail.tex); gl.uniform1i(this.compU.uTrailTex, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mip0.tex); gl.uniform1i(this.compU.uBloomTex, 1);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, streakMip.tex); gl.uniform1i(this.compU.uStreakTex, 2);
        gl.uniform1f(this.compU.uStreakTexelX, 1.0 / Math.max(1, streakMip.width));
        gl.uniform1f(this.compU.uAspect, this.width / Math.max(1, this.height));
        gl.uniform1f(this.compU.uBloomStrength, 0.06 + luminescence * 0.07);
        gl.uniform1f(this.compU.uLuminescence, luminescence);
        gl.uniform1f(this.compU.uTime, time);
        gl.uniform1f(this.compU.uBeatPulse, beatPulse);
        gl.uniform1f(this.compU.uFreezeMix, freezeMix);
        gl.uniform1f(this.compU.uPactMix, pactMix);
        gl.uniform1f(this.compU.uIgnition, ignition);
        gl.uniform1f(this.compU.uDisintegrate, disintegrate);
        gl.uniform1f(this.compU.uAperture, aperture);
        gl.uniform1f(this.compU.uMuteMix, muteMix);
        gl.uniform1f(this.compU.uCompassOuterR, compassOuterR);
        gl.uniform3fv(this.compU.uVibeColor, vibeColor);
        gl.uniform3fv(this.compU.uColorCore, spec.core);
        gl.uniform3fv(this.compU.uColorEdge, spec.edge);
        gl.uniform3fv(this.compU.uColorAccent, spec.accent);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
    }
}

class KLSR2DFallbackRenderer {
    constructor(canvas, maxSegments, nodeCount) {
        this.canvas = canvas;
        this.maxSegments = maxSegments;
        this.nodeCount = nodeCount;
        this.instanceStrideFloats = 10;
        this.instanceData = new Float32Array(maxSegments * this.instanceStrideFloats);
        this.ctx = canvas.getContext ? canvas.getContext('2d') : null;
        this.nodePositions = new Float32Array(nodeCount * 3);
        this.resize();
    }
    resize() {
        const w = Math.max(2, (typeof window !== 'undefined' && window.innerWidth) || 800);
        const h = Math.max(2, (typeof window !== 'undefined' && window.innerHeight) || 600);
        this.canvas.width = w; this.canvas.height = h;
        this.width = w; this.height = h;
    }
    clearTrails() {
        if (!this.ctx) return;
        this.ctx.fillStyle = '#010103';
        this.ctx.fillRect(0, 0, this.width, this.height);
    }
    uploadPhases() {}
    uploadFlows() {}
    uploadBands() {}
    uploadScatter(scatterDirs) { this.scatterDirs = scatterDirs; }
    uploadSkeletonPositions() {}
    uploadSkeleton() {}
    uploadNodePositions(pos) { this.nodePositions.set(pos); }
    render({ viewProj, segmentCount, luminescence, persistence, spec, beatPulse = 0, ignition = 1, muteMix = 0, compassOuterR = 0.29, disintegrate = 0, aperture = 0 }) {
        const ctx = this.ctx;
        if (!ctx) return;
        const w = this.width, h = this.height;
        ctx.fillStyle = `rgba(1, 1, 3, ${clamp(1 - persistence * 0.9, 0.08, 0.65)})`;
        ctx.fillRect(0, 0, w, h);

        if (aperture < 0.95 && ignition > 0.01) {
            const beat = clamp(beatPulse, 0, 1.6);
            const vis = ignition * (1 - aperture) * (1 - muteMix * 0.24) * clamp(0.68 + 0.34 * luminescence, 0.60, 1.38);
            const outerPx = Math.max(24, compassOuterR * h * (0.62 + 0.18 * beat));
            const coreRgb = spec.core.map(c => Math.round(clamp(c, 0, 1) * 255));
            const edgeRgb = spec.edge.map(c => Math.round(clamp(c, 0, 1) * 255));
            const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, outerPx);
            grad.addColorStop(0.0, `rgba(${coreRgb[0]}, ${coreRgb[1]}, ${coreRgb[2]}, ${clamp((0.22 + 0.52 * beat + 0.24 * disintegrate) * vis, 0, 0.92)})`);
            grad.addColorStop(0.24, `rgba(${edgeRgb[0]}, ${edgeRgb[1]}, ${edgeRgb[2]}, ${clamp((0.12 + 0.30 * beat + 0.14 * disintegrate) * vis, 0, 0.62)})`);
            grad.addColorStop(0.60, `rgba(${edgeRgb[0]}, ${edgeRgb[1]}, ${edgeRgb[2]}, ${clamp((0.03 + 0.10 * beat) * vis, 0, 0.24)})`);
            grad.addColorStop(1.0, `rgba(${edgeRgb[0]}, ${edgeRgb[1]}, ${edgeRgb[2]}, 0)`);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.5, outerPx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        const project = (x, y, z) => {
            const cx = viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12];
            const cy = viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13];
            const cw = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15];
            if (cw <= 0.1) return null;
            return [(cx / cw * 0.5 + 0.5) * w, (-cy / cw * 0.5 + 0.5) * h];
        };

        const ec = spec.edge.map(c => Math.round(clamp(c, 0, 1) * 255));
        const nodeAlpha = clamp(0.12 * luminescence + disintegrate * 0.08 + aperture * 0.16, 0.03, 0.42);
        ctx.fillStyle = `rgba(${ec[0]}, ${ec[1]}, ${ec[2]}, ${nodeAlpha})`;
        const scat = this.scatterDirs;
        const spreadBoost = 1 + disintegrate * 0.08;
        for (let i = 0; i < this.nodeCount; i += 4) {
            if (aperture > 0.02) {
                const hx = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
                const hy = Math.abs(Math.sin(i * 78.233) * 43758.5453) % 1;
                const p0 = project(this.nodePositions[i * 3] * spreadBoost, this.nodePositions[i * 3 + 1] * spreadBoost, this.nodePositions[i * 3 + 2] * spreadBoost);
                const px = p0 ? lerp(p0[0], hx * w, aperture) : hx * w;
                const py = p0 ? lerp(p0[1], hy * h, aperture) : hy * h;
                ctx.fillRect(px, py, 1.4, 1.4);
                continue;
            }
            const sx = scat ? scat[i * 3] * (disintegrate * 0.16) : 0;
            const sy = scat ? scat[i * 3 + 1] * (disintegrate * 0.16) : 0;
            const sz = scat ? scat[i * 3 + 2] * (disintegrate * 0.16) : 0;
            const p = project(
                this.nodePositions[i * 3] * spreadBoost + sx,
                this.nodePositions[i * 3 + 1] * spreadBoost + sy,
                this.nodePositions[i * 3 + 2] * spreadBoost + sz
            );
            if (p) ctx.fillRect(p[0], p[1], 1.3 + disintegrate * 0.6, 1.3 + disintegrate * 0.6);
        }

        if (aperture < 0.85) {
            const cc = spec.core.map(c => Math.round(clamp(c, 0, 1) * 255));
            ctx.lineWidth = 1.4;
            for (let i = 0; i < segmentCount; i++) {
                const o = i * this.instanceStrideFloats;
                const p0 = project(this.instanceData[o] * spreadBoost, this.instanceData[o + 1] * spreadBoost, this.instanceData[o + 2] * spreadBoost);
                const p1 = project(this.instanceData[o + 3] * spreadBoost, this.instanceData[o + 4] * spreadBoost, this.instanceData[o + 5] * spreadBoost);
                if (!p0 || !p1) continue;
                const alpha = clamp(this.instanceData[o + 6] * 0.55 * luminescence * (1 - aperture * 0.85), 0.03, 1.0);
                ctx.strokeStyle = `rgba(${cc[0]}, ${cc[1]}, ${cc[2]}, ${alpha})`;
                ctx.beginPath();
                ctx.moveTo(p0[0], p0[1]);
                ctx.lineTo(p1[0], p1[1]);
                ctx.stroke();
            }
        }
    }
}

function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1.0 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1.0; out[14] = 2.0 * far * near * nf;
    return out;
}

function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1.0; zx /= len; zy /= len; zz /= len;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1.0; xx /= len; xy /= len; xz /= len;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    const out = new Float32Array(16);
    out[0] = xx; out[4] = xy; out[8] = xz; out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[1] = yx; out[5] = yy; out[9] = yz; out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
}

function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
        const b0 = b[col * 4], b1 = b[col * 4 + 1], b2 = b[col * 4 + 2], b3 = b[col * 4 + 3];
        out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
        out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
        out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
}

function _createVoidEngine(canvas) {
    const MAX_SEGMENTS = 560;
    const MAX_RUNNERS = 14;
    const CHAIN_CAP = 20;
    const MAX_RICOCHETS = 72;

    let renderer;
    try {
        renderer = new KLSRWebGL2Renderer(canvas, MAX_SEGMENTS, POINT_COUNT);
    } catch (_) {
        renderer = new KLSR2DFallbackRenderer(canvas, MAX_SEGMENTS, POINT_COUNT);
    }

    const manifold = buildAizawaManifold(2049);
    const activePositions = new Float32Array(POINT_COUNT * 3);
    const nodeFlashes = new Float32Array(POINT_COUNT);
    const ricochetSegments = Array.from({ length: MAX_RICOCHETS }, () => ({ a: 0, b: 0, energy: 0, width: 1, tint: 0, curve: 0.22 }));
    let ricochetWriteIdx = 0;
    let lastSpread = -1;

    const cam = {
        yaw: 0.32, pitch: 0.20, dist: 5.55,
        targetYaw: 0.32, targetPitch: 0.20, targetDist: 5.55,
        velYaw: 0, velPitch: 0,
        mouseX: 0, mouseY: 0, dragging: false, lastX: 0, lastY: 0,
    };

    const ripple = {
        origin: [0, 0, 0],
        radius: 0,
        strength: 0,
    };

    let freezeMix = 0;
    let pactMix = 0;
    let muteMix = 0;
    let disintegrateMix = 0;
    let apertureMix = 0;
    let targetAperture = 0;
    let chaptersDimMix = 0;
    let targetChaptersDim = 0;

    // ── Precision Optical Dial State (Tap = Audio ON/OFF · Rotate = 90° Vibe Snap) ──
    const DIAL_VIBES = (HeartbeatAudio && Array.isArray(HeartbeatAudio.VIBE_ORDER))
        ? HeartbeatAudio.VIBE_ORDER
        : ['aperture', 'aether', 'kinetic', 'solstice'];
    const DIAL_DEG_PER_PX = 0.42;
    const DIAL_TICK_STEP_DEG = 12;
    const DIAL_SNAP_THRESHOLD_DEG = 50;
    const _initVibeIdx = Math.max(0, DIAL_VIBES.indexOf((HeartbeatAudio && HeartbeatAudio.getVibe && HeartbeatAudio.getVibe()) || 'aperture'));
    const VIBE_RGB = {
        aperture: [0.49, 0.83, 0.99],
        aether:   [0.77, 0.71, 0.99],
        kinetic:  [0.43, 0.91, 0.72],
        solstice: [0.99, 0.83, 0.30],
    };
    const VIBE_CARDINAL = ['N', 'W', 'S', 'E'];
    const vibeColorCur = (VIBE_RGB[DIAL_VIBES[_initVibeIdx]] || VIBE_RGB.aperture).slice();
    const dial = {
        angle: _initVibeIdx * 90,
        targetAngle: _initVibeIdx * 90,
        activeSlot: _initVibeIdx,
        lastTickBucket: Math.round((_initVibeIdx * 90) / DIAL_TICK_STEP_DEG),
        turning: false,
        snapTimer: null,
        whisperTimer: null,
        lastRenderedDeg: null,
        lastHeadingInt: null,
    };

    function _dialVibeMeta(id) {
        const map = (HeartbeatAudio && HeartbeatAudio.VIBES) || {};
        return map[id] || { id, label: String(id || 'APERTURE').toUpperCase(), bpm: 108 };
    }

    function _buildDialRotor() {
        if (typeof document === 'undefined') return;
        const rotor = document.getElementById('hb-dial-rotor');
        if (!rotor || rotor.dataset.hbBuilt) return;
        rotor.dataset.hbBuilt = '1';
        const svgNS = 'http://www.w3.org/2000/svg';
        const frag = document.createDocumentFragment();
        const cx = 240, cy = 240;

        // 144 fine 2.5-degree horological graduations straddling the main bezel ring (r = 196)
        for (let i = 0; i < 144; i++) {
            const deg = i * 2.5;
            if (Math.abs(deg % 90) < 0.01) continue; // cardinal spearheads occupy 0/90/180/270
            const isMajor = Math.abs(deg % 30) < 0.01;
            const isMid = !isMajor && Math.abs(deg % 10) < 0.01;
            const rad = ((deg - 90) * Math.PI) / 180;
            const rOut = 205.5;
            const rIn = isMajor ? 191.5 : isMid ? 196.0 : 200.5;
            const line = document.createElementNS(svgNS, 'line');
            line.setAttribute('x1', (cx + Math.cos(rad) * rIn).toFixed(2));
            line.setAttribute('y1', (cy + Math.sin(rad) * rIn).toFixed(2));
            line.setAttribute('x2', (cx + Math.cos(rad) * rOut).toFixed(2));
            line.setAttribute('y2', (cy + Math.sin(rad) * rOut).toFixed(2));
            line.setAttribute('class', isMajor ? 'hb-dial-tick is-major' : isMid ? 'hb-dial-tick is-mid' : 'hb-dial-tick');
            frag.appendChild(line);
        }

        // Crisp tangential azimuth degree markings tucked cleanly inside the calm inner eye (r = 151)
        for (let deg = 30; deg < 360; deg += 30) {
            if (deg % 90 === 0) continue;
            const rad = ((deg - 90) * Math.PI) / 180;
            const tx = cx + Math.cos(rad) * 151;
            const ty = cy + Math.sin(rad) * 151;
            const txt = document.createElementNS(svgNS, 'text');
            txt.setAttribute('x', tx.toFixed(2));
            txt.setAttribute('y', ty.toFixed(2));
            txt.setAttribute('class', 'hb-dial-deg');
            txt.setAttribute('transform', `rotate(${deg} ${tx.toFixed(2)} ${ty.toFixed(2)})`);
            txt.textContent = String(deg).padStart(3, '0');
            frag.appendChild(txt);
        }

        // 4 subtle intercardinal compass darts (45° / 135° / 225° / 315°) tucked at the inner track
        for (let deg = 45; deg < 360; deg += 90) {
            const g = document.createElementNS(svgNS, 'g');
            g.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`);
            const dart = document.createElementNS(svgNS, 'polygon');
            dart.setAttribute('points', `${cx},76 ${cx - 2.4},85 ${cx},92 ${cx + 2.4},85`);
            dart.setAttribute('class', 'hb-dial-intercard');
            g.appendChild(dart);
            frag.appendChild(g);
        }

        // 4 Sculpted Dual-Faceted Cardinal Compass Needles placed at -k*90° so +90° CW brings VIBE_ORDER[k] to 12 o'clock
        for (let k = 0; k < DIAL_VIBES.length; k++) {
            const vId = DIAL_VIBES[k];
            const deg = -k * 90;
            const g = document.createElementNS(svgNS, 'g');
            g.setAttribute('class', 'hb-dial-cardinal-group');
            g.setAttribute('data-vibe', vId);
            g.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`);

            // Left lit half + right shaded half of a classic Swiss compass diamond spearhead (r = 191 -> r = 148)
            const leftHalf = document.createElementNS(svgNS, 'polygon');
            leftHalf.setAttribute('points', `${cx},49 ${cx - 5.0},67 ${cx},92`);
            leftHalf.setAttribute('class', 'hb-dial-spear-lit');
            g.appendChild(leftHalf);

            const rightHalf = document.createElementNS(svgNS, 'polygon');
            rightHalf.setAttribute('points', `${cx},49 ${cx + 5.0},67 ${cx},92`);
            rightHalf.setAttribute('class', 'hb-dial-spear-shade');
            g.appendChild(rightHalf);

            // Precision jewel detent pip sitting right on the main bezel ring (r = 196 -> y = 44)
            const dot = document.createElementNS(svgNS, 'circle');
            dot.setAttribute('cx', String(cx));
            dot.setAttribute('cy', '44');
            dot.setAttribute('r', '2.5');
            dot.setAttribute('data-vibe', vId);
            dot.setAttribute('class', 'hb-dial-cardinal');
            g.appendChild(dot);

            // Engraved cardinal letter (N / W / S / E) cleanly inside the calm eye (r = 138 -> y = 102)
            const lbl = document.createElementNS(svgNS, 'text');
            lbl.setAttribute('x', String(cx));
            lbl.setAttribute('y', '102.5');
            lbl.setAttribute('class', 'hb-dial-card-lbl');
            lbl.textContent = VIBE_CARDINAL[k] || '';
            g.appendChild(lbl);

            frag.appendChild(g);
        }
        rotor.appendChild(frag);
    }

    function _showDialWhisper(text, ms = 1650) {
        if (typeof document === 'undefined') return;
        const dialEl = document.getElementById('hb-dial');
        const el = document.getElementById('hb-dial-whisper');
        if (!el) return;
        el.textContent = text;
        el.classList.add('is-visible');
        if (dialEl) dialEl.classList.add('has-whisper');
        if (dial.whisperTimer) clearTimeout(dial.whisperTimer);
        dial.whisperTimer = setTimeout(() => {
            el.classList.remove('is-visible');
            if (dialEl) dialEl.classList.remove('has-whisper');
        }, ms);
    }

    function _syncDialUI() {
        if (typeof document === 'undefined') return;
        const dialEl = document.getElementById('hb-dial');
        if (!dialEl) return;
        const audioOn = Boolean(HeartbeatAudio && typeof HeartbeatAudio.isEnabled === 'function' ? HeartbeatAudio.isEnabled() : true);
        const vibeId = (HeartbeatAudio && typeof HeartbeatAudio.getVibe === 'function' ? HeartbeatAudio.getVibe() : 'aperture') || 'aperture';
        const meta = _dialVibeMeta(vibeId);

        dialEl.setAttribute('data-vibe', vibeId);
        dialEl.classList.toggle('is-muted', !audioOn);
        dialEl.classList.toggle('is-turning', dial.turning);

        const nameEl = document.getElementById('hb-dial-name');
        const bpmEl = document.getElementById('hb-dial-bpm');
        if (nameEl) nameEl.textContent = audioOn ? meta.label : 'MUTED';
        if (bpmEl) bpmEl.textContent = audioOn ? `${meta.bpm} BPM` : meta.label;

        dialEl.querySelectorAll('.hb-dial-cardinal-group, .hb-dial-cardinal').forEach(node => {
            node.classList.toggle('is-active', node.getAttribute('data-vibe') === vibeId);
        });
    }

    function _renderDialRotor(angleDeg) {
        if (typeof document === 'undefined') return;
        if (dial.lastRenderedDeg !== null && Math.abs(angleDeg - dial.lastRenderedDeg) < 0.04) return;
        dial.lastRenderedDeg = angleDeg;
        const rotor = document.getElementById('hb-dial-rotor');
        if (rotor) {
            rotor.style.transform = `rotate(${angleDeg.toFixed(2)}deg)`;
        }
        const headingInt = ((Math.round(angleDeg) % 360) + 360) % 360;
        if (headingInt !== dial.lastHeadingInt) {
            dial.lastHeadingInt = headingInt;
            const hEl = document.getElementById('hb-dial-heading');
            if (hEl) hEl.textContent = `${String(headingInt).padStart(3, '0')}°`;
        }
    }

    function _syncDialSlotToVibe(vibeId) {
        const idx = DIAL_VIBES.indexOf(vibeId);
        if (idx < 0) return;
        const curMod = ((dial.activeSlot % 4) + 4) % 4;
        if (curMod !== idx) {
            let diff = idx - curMod;
            if (diff > 2) diff -= 4;
            if (diff < -2) diff += 4;
            dial.activeSlot += diff;
            dial.targetAngle = dial.activeSlot * 90;
        }
        _syncDialUI();
    }

    _buildDialRotor();
    _syncDialUI();
    _renderDialRotor(dial.angle);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('hb:vibe-change', (e) => {
            const vId = e && e.detail && e.detail.vibe;
            if (vId) _syncDialSlotToVibe(vId);
            else _syncDialUI();
        });
        window.addEventListener('hb:audio-change', () => {
            _syncDialUI();
        });
    }

    const HOLD_GRACE_MS = 130;
    const HOLD_DURATION_MS = 590;
    const HOLD_MOVE_CANCEL_PX = 14;
    const HOLD_CIRCUMFERENCE = 2 * Math.PI * 36;
    const hold = {
        active: false,
        committed: false,
        pointerId: null,
        x: 0,
        y: 0,
        startMs: 0,
        progress: 0,
        pulseStage: 0,
    };

    function _syncHoldReticle(visible, x, y, progress) {
        if (typeof document === 'undefined') return;
        const voidEl = document.getElementById('heartbeat-void');
        const reticle = document.getElementById('hb-hold-reticle');
        const arc = document.getElementById('hb-hold-reticle-arc');
        if (voidEl && voidEl.classList) {
            voidEl.classList.toggle('hb-holding', Boolean(visible));
        }
        if (!reticle) return;
        if (visible) {
            const p = clamp(progress, 0, 1);
            const scale = 0.94 + p * 0.14;
            reticle.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
            reticle.classList.add('is-active');
            if (arc) {
                arc.style.strokeDasharray = `${HOLD_CIRCUMFERENCE.toFixed(2)}`;
                arc.style.strokeDashoffset = `${(HOLD_CIRCUMFERENCE * (1 - p)).toFixed(2)}`;
            }
        } else {
            reticle.classList.remove('is-active');
        }
    }

    function _cancelHold() {
        hold.active = false;
        hold.pointerId = null;
        hold.progress = 0;
        hold.pulseStage = 0;
        _syncHoldReticle(false, 0, 0, 0);
    }

    function _canStartHold() {
        if (_flatlineActive || _vitalsOpen || _navMenuOpen || _chronicleOpen || _chaptersPortalOpen || _renderingPaused) return false;
        if (typeof document !== 'undefined') {
            const voidEl = document.getElementById('heartbeat-void');
            if (voidEl && voidEl.classList && !voidEl.classList.contains('hb-ready')) return false;
        }
        return true;
    }

    function triggerShockwave(origin = [0, 0, 0], strength = 1.0) {
        ripple.origin[0] = origin[0];
        ripple.origin[1] = origin[1];
        ripple.origin[2] = origin[2];
        ripple.radius = 0.02;
        ripple.strength = strength;
    }

    const runners = Array.from({ length: MAX_RUNNERS }, (_, i) => ({
        mode: 'SNAP', curr: 0, prev: 0, next: 1,
        hopAccum: Math.random() * 0.5, burstRemaining: 6 + (i % 5) * 2, holdTimer: 0,
        speedMult: 0.80 + (i / MAX_RUNNERS) * 0.40, tint: i / MAX_RUNNERS, chainHead: 0,
        chain: Array.from({ length: CHAIN_CAP }, () => ({ a: 0, b: 0, energy: 0, width: 1, tint: 0, curve: 0.04 })),
    }));

    function updatePositions(spread) {
        if (Math.abs(spread - lastSpread) < 0.0008) return;
        lastSpread = spread;
        const base = manifold.basePositions;
        // Rim vines stay locked onto R = 1.0 (compass hoop) while clinical spread modulates lush curl reach;
        // inward arches & the inner complex cortical mandala bloom/tighten organically without detaching from the rim.
        const rimCurlGain = 0.60 + spread * 0.92;
        const innerScale = 0.78 + spread * 0.46;
        for (let i = 0; i < POINT_COUNT; i++) {
            const o = i * 3;
            const bx = base[o], by = base[o + 1], bz = base[o + 2];
            const ringR = Math.hypot(bx, by) || 1e-4;
            // Smooth blend: <= 0.78 uses inner mandala bloom; >= 0.92 anchors squarely to the r = 1.0 compass hoop
            const rimMix = clamp((ringR - 0.78) / 0.14, 0, 1);
            const sMix = rimMix * rimMix * (3 - 2 * rimMix);
            const cx = bx / ringR, cy = by / ringR;
            const rimX = cx + (bx - cx) * rimCurlGain;
            const rimY = cy + (by - cy) * rimCurlGain;
            const rimZ = bz * rimCurlGain;
            const inX = bx * innerScale;
            const inY = by * innerScale;
            const inZ = bz * innerScale;
            activePositions[o] = lerp(inX, rimX, sMix);
            activePositions[o + 1] = lerp(inY, rimY, sMix);
            activePositions[o + 2] = lerp(inZ, rimZ, sMix);
        }
        renderer.uploadNodePositions(activePositions);
        if (typeof renderer.uploadSkeletonPositions === 'function') {
            renderer.uploadSkeletonPositions(activePositions);
        }
    }

    function pickNextNode(currIdx, prevIdx, spread) {
        const tightOffset = currIdx * manifold.tightK;
        const arcOffset = currIdx * manifold.arcK;
        if (Math.random() < Math.min(0.65, 0.06 + spread * 0.24)) {
            for (let t = 0; t < 4; t++) {
                const c = manifold.arcNeighbors[arcOffset + Math.floor(Math.random() * manifold.arcK)];
                if (c !== currIdx && c !== prevIdx) return c;
            }
            return manifold.arcNeighbors[arcOffset];
        }
        const fx = manifold.flowDirs[currIdx * 3], fy = manifold.flowDirs[currIdx * 3 + 1], fz = manifold.flowDirs[currIdx * 3 + 2];
        const px = activePositions[currIdx * 3], py = activePositions[currIdx * 3 + 1], pz = activePositions[currIdx * 3 + 2];
        let best = manifold.tightNeighbors[tightOffset], bestScore = -1e9;
        for (let probe = 0; probe < 4; probe++) {
            const cand = manifold.tightNeighbors[tightOffset + Math.floor(Math.random() * manifold.tightK)];
            if (cand === currIdx || cand === prevIdx) continue;
            const dx = activePositions[cand * 3] - px, dy = activePositions[cand * 3 + 1] - py, dz = activePositions[cand * 3 + 2] - pz;
            const d = Math.hypot(dx, dy, dz) + 1e-5;
            const score = ((dx * fx + dy * fy + dz * fz) / d) * 0.85 + Math.random() * 0.75;
            if (score > bestScore) { bestScore = score; best = cand; }
        }
        return best;
    }

    for (let i = 0; i < MAX_RUNNERS; i++) {
        const r = runners[i];
        const start = Math.floor((i / MAX_RUNNERS) * POINT_COUNT + Math.random() * 60) % POINT_COUNT;
        r.prev = start; r.curr = start; r.next = manifold.tightNeighbors[start * manifold.tightK];
    }
    updatePositions(0.50);
    renderer.uploadPhases(manifold.phases);
    renderer.uploadFlows(manifold.flowDirs);
    renderer.uploadBands(manifold.bands);
    if (typeof renderer.uploadScatter === 'function') renderer.uploadScatter(manifold.scatterDirs);
    renderer.uploadSkeleton(manifold.skeletonIndices);
    renderer.uploadSkeletonPositions(manifold.basePositions);

    // Static locked Compass-Brain interaction: Tap = Audio ON/OFF · Drag = 1:1 In-Plane Dial Rotation · Hold = 3D Chronicle
    if (typeof canvas.addEventListener === 'function') {
        const activePointers = new Map();
        let lastMoveTime = 0;
        let downPointer = null;
        canvas.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            cam.dragging = activePointers.size === 1;
            cam.lastX = e.clientX; cam.lastY = e.clientY;
            lastMoveTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (activePointers.size === 1) {
                downPointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: lastMoveTime };
                if (_canStartHold()) {
                    hold.active = true;
                    hold.committed = false;
                    hold.pointerId = e.pointerId;
                    hold.x = e.clientX;
                    hold.y = e.clientY;
                    hold.startMs = lastMoveTime;
                    hold.progress = 0;
                    hold.pulseStage = 0;
                }
            } else {
                downPointer = null;
                _cancelHold();
            }
            try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        });
        canvas.addEventListener('pointermove', (e) => {
            if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (activePointers.size >= 2) {
                downPointer = null;
                _cancelHold();
                return;
            }
            if (cam.dragging && activePointers.size === 1) {
                if (hold.active && hold.pointerId === e.pointerId) {
                    const moveFromOrigin = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
                    if (moveFromOrigin > HOLD_MOVE_CANCEL_PX) {
                        _cancelHold();
                    } else if (hold.progress > 0.01) {
                        cam.lastX = e.clientX; cam.lastY = e.clientY;
                        return;
                    }
                }
                const dx = e.clientX - cam.lastX, dy = e.clientY - cam.lastY;
                cam.lastX = e.clientX; cam.lastY = e.clientY;

                // Locked in-plane rotary coupling: compass bezel & curled neural brain rotate 1:1 together
                const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth || 800, height: window.innerHeight || 600 };
                const relX = e.clientX - (rect.left + rect.width * 0.5);
                let turnDeltaPx = dx;
                if (Math.abs(dy) > Math.abs(dx) && Math.abs(relX) > 65) {
                    turnDeltaPx = relX > 0 ? dy : -dy;
                }

                if (downPointer && Math.hypot(e.clientX - downPointer.x, e.clientY - downPointer.y) > 8 && Math.abs(turnDeltaPx) > 0.01) {
                    if (!dial.turning) {
                        dial.turning = true;
                        _syncDialUI();
                    }
                    dial.angle += turnDeltaPx * DIAL_DEG_PER_PX;
                    dial.targetAngle = dial.angle;
                    const tickBucket = Math.floor(dial.angle / DIAL_TICK_STEP_DEG);
                    if (tickBucket !== dial.lastTickBucket) {
                        const dir = tickBucket > dial.lastTickBucket ? 1 : -1;
                        dial.lastTickBucket = tickBucket;
                        try { HeartbeatAudio.playDialTick(dir); } catch (_) {}
                        try { if (window.FX?.haptic) window.FX.haptic([4]); } catch (_) {}
                    }

                    const deltaFromDetent = dial.angle - dial.activeSlot * 90;
                    if (Math.abs(deltaFromDetent) >= DIAL_SNAP_THRESHOLD_DEG) {
                        const stepDir = deltaFromDetent > 0 ? 1 : -1;
                        dial.activeSlot += stepDir;
                        const nextIdx = ((dial.activeSlot % DIAL_VIBES.length) + DIAL_VIBES.length) % DIAL_VIBES.length;
                        const nextVibe = DIAL_VIBES[nextIdx];
                        try { HeartbeatAudio.setVibe(nextVibe); } catch (_) {}
                        try { HeartbeatAudio.playDialSnap(stepDir); } catch (_) {}
                        try { if (window.FX?.haptic) window.FX.haptic([8, 16, 10]); } catch (_) {}
                        triggerShockwave([0, 0, 0], 0.85);
                        _pulseBoost = Math.max(_pulseBoost, 0.44);
                        const meta = _dialVibeMeta(nextVibe);
                        _showDialWhisper(`${meta.label} · ${meta.bpm} BPM`);
                        const dialEl = document.getElementById('hb-dial');
                        if (dialEl) {
                            dialEl.classList.add('is-snapped');
                            if (dial.snapTimer) clearTimeout(dial.snapTimer);
                            dial.snapTimer = setTimeout(() => dialEl.classList.remove('is-snapped'), 520);
                        }
                        _syncDialUI();
                        try {
                            if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
                                document.dispatchEvent(new CustomEvent('jeemax:vibechange', { detail: { vibe: nextVibe } }));
                            }
                        } catch (_) {}
                    }
                }
            }
        });
        const endDrag = (e) => {
            const wasCommittedHold = hold.committed && hold.pointerId === e.pointerId;
            const heldDuration = downPointer ? ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - downPointer.t) : 0;
            if (hold.pointerId === e.pointerId) {
                _cancelHold();
            }
            if (dial.turning) {
                dial.turning = false;
                dial.targetAngle = dial.activeSlot * 90;
                dial.lastTickBucket = Math.round(dial.targetAngle / DIAL_TICK_STEP_DEG);
                _syncDialUI();
            }
            if (!wasCommittedHold && downPointer && downPointer.id === e.pointerId && e.type === 'pointerup') {
                const moveDist = Math.hypot(e.clientX - downPointer.x, e.clientY - downPointer.y);
                if (moveDist < 12 && heldDuration < 340) {
                    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth || 800, height: window.innerHeight || 600 };
                    const cxPx = rect.left + rect.width * 0.5;
                    const cyPx = rect.top + rect.height * 0.5;
                    const distFromCenter = Math.hypot(e.clientX - cxPx, e.clientY - cyPx);
                    const dialSizePx = rect.width <= 600
                        ? Math.min(rect.width * 0.78, 356)
                        : Math.min(Math.min(rect.width, rect.height) * 0.56, 464);
                    const dialRadiusPx = dialSizePx * 0.54;

                    if (distFromCenter <= dialRadiusPx && !_chronicleOpen && !_flatlineActive && !_vitalsOpen) {
                        const nowOn = Boolean(HeartbeatAudio && typeof HeartbeatAudio.toggle === 'function' ? HeartbeatAudio.toggle() : true);
                        const vMeta = _dialVibeMeta(HeartbeatAudio && HeartbeatAudio.getVibe ? HeartbeatAudio.getVibe() : 'aperture');
                        if (nowOn) {
                            try { HeartbeatAudio.playAudioToggleCue(true); } catch (_) {}
                            try { if (window.FX?.haptic) window.FX.haptic([10]); } catch (_) {}
                            triggerShockwave([0, 0, 0], 1.12);
                            _pulseBoost = Math.max(_pulseBoost, 0.58);
                            _showDialWhisper(`${vMeta.label} · AUDIO ON`);
                        } else {
                            try { if (window.FX?.haptic) window.FX.haptic([6]); } catch (_) {}
                            triggerShockwave([0, 0, 0], 0.42);
                            _showDialWhisper('AUDIO MUTED · TAP TO RESUME');
                        }
                        _syncDialUI();
                    } else {
                        triggerShockwave([0, 0, 0], 0.85);
                        _pulseBoost = Math.max(_pulseBoost, 0.30);
                    }
                }
            }
            downPointer = null;
            hold.committed = false;
            activePointers.delete(e.pointerId);
            if (activePointers.size === 1) {
                const rem = Array.from(activePointers.values())[0];
                cam.lastX = rem.x; cam.lastY = rem.y; cam.dragging = true;
            } else cam.dragging = false;
        };
        canvas.addEventListener('pointerup', endDrag);
        canvas.addEventListener('pointercancel', endDrag);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', () => renderer.resize());
    }

    let lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let lastInteriorFrameMs = 0;
    let rafId = null;

    function computeVisualParams(nowPerf) {
        const vitals = getVitals(Date.now());
        if (_flatlineActive) {
            const elapsed = Math.max(0, (Date.now() - _flatlineStartedAt) / 1400);
            const collapse = clamp(1 - elapsed, 0, 1);
            return {
                speed: 0.03 + 0.08 * collapse,
                klsrLuminescence: 0.35 + 0.55 * collapse,
                klsrPersistence: 0.35 + 0.35 * collapse,
                spread: 0.01 * collapse,
                ignition: 1.0,
                sleepFrozen: false,
                pactFrozen: false,
                subjBalance: [1, 1, 1],
                spec: SPECTRUM_STOPS[0],
            };
        }
        const bootElapsed = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - _bootStartedAt);
        const igT = clamp(bootElapsed / 1050, 0, 1);
        const ignition = 1 - Math.pow(1 - igT, 4);
        let bootBlend = 0; // 1 = max ignition, 0 = real-time live state
        if (bootElapsed < BOOT_HOLD_MS) {
            bootBlend = 1.0;
        } else if (bootElapsed < BOOT_TOTAL_MS) {
            const p = (bootElapsed - BOOT_HOLD_MS) / BOOT_DRAIN_MS;
            const eased = 1 - Math.pow(1 - p, 3);
            bootBlend = 1.0 - eased;
        }

        const floors = (vitals.leash && vitals.leash.floors) || { physics: DAILY_UNIT_TARGET, chemistry: DAILY_UNIT_TARGET, maths: DAILY_UNIT_TARGET };
        const hasAnyUnits = (vitals.units.physics + vitals.units.chemistry + vitals.units.maths) > 0.01;
        const pP = hasAnyUnits ? clamp(vitals.units.physics / Math.max(1, floors.physics), 0, 1) : vitals.luminescence;
        const pC = hasAnyUnits ? clamp(vitals.units.chemistry / Math.max(1, floors.chemistry), 0, 1) : vitals.luminescence;
        const pM = hasAnyUnits ? clamp(vitals.units.maths / Math.max(1, floors.maths), 0, 1) : vitals.luminescence;

        const isDeloadVisual = Boolean(vitals.mesocycle && vitals.mesocycle.timersHidden);
        const effSpeed = isDeloadVisual ? 1.0 : vitals.speed;
        const effKlsrLum = isDeloadVisual ? 1.55 : vitals.klsrLuminescence;
        const effKlsrPers = isDeloadVisual ? 0.88 : vitals.klsrPersistence;
        const effSpread = isDeloadVisual ? 0.44 : vitals.spread;
        const peakSpec = SPECTRUM_STOPS[SPECTRUM_STOPS.length - 1];
        const effSpec = isDeloadVisual
            ? {
                core: lerpVec3(SPECTRUM_STOPS[2].core, peakSpec.core, 0.55),
                edge: lerpVec3(SPECTRUM_STOPS[2].edge, peakSpec.edge, 0.55),
                accent: lerpVec3(SPECTRUM_STOPS[2].accent, peakSpec.accent, 0.55),
            }
            : vitals.spectrum;
        const boost = _pulseBoost * 0.35;
        return {
            speed: lerp(effSpeed, 1.0, bootBlend) + boost * 0.25,
            klsrLuminescence: lerp(effKlsrLum, 1.90, bootBlend) + boost,
            klsrPersistence: lerp(effKlsrPers, 0.88, bootBlend),
            spread: lerp(effSpread, 0.50, bootBlend),
            ignition,
            sleepFrozen: Boolean(vitals.sleepFrozen),
            pactFrozen: Boolean(vitals.pactFrozen),
            subjBalance: [
                lerp(pP, 1.0, bootBlend),
                lerp(pC, 1.0, bootBlend),
                lerp(pM, 1.0, bootBlend),
            ],
            spec: {
                core: lerpVec3(effSpec.core, peakSpec.core, bootBlend),
                edge: lerpVec3(effSpec.edge, peakSpec.edge, bootBlend),
                accent: lerpVec3(effSpec.accent, peakSpec.accent, bootBlend),
            },
        };
    }

    function step(now) {
        rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(step) : null;
        if (_renderingPaused) { lastTime = now; return; }
        // Once settled inside Chapters Void, gently pace the drifting interior backdrop (~20fps)
        // so the 2D constellation canvas owns full frame budget with zero contention.
        const settledChaptersBackdrop = _chaptersPortalOpen && !_chronicleOpen && apertureMix >= 0.94 && Math.abs(targetAperture - apertureMix) < 0.06;
        if (settledChaptersBackdrop && (now - lastInteriorFrameMs) < 48) {
            return;
        }
        lastInteriorFrameMs = now;

        const rawDt = (now - lastTime) * 0.001;
        lastTime = now;
        const dt = clamp(rawDt, 0.0005, 0.05);
        const timeSec = now * 0.001;

        if (_pulseBoost > 0.001) _pulseBoost *= Math.exp(-dt * 2.8);
        else _pulseBoost = 0;

        if (_pendingShockwave) {
            _pendingShockwave = false;
            triggerShockwave([0, 0, 0], 1.15);
        }
        if (ripple.strength > 0.002) {
            ripple.radius += dt * 1.95;
            ripple.strength *= Math.exp(-dt * 2.4);
        } else {
            ripple.strength = 0;
        }

        const vp = computeVisualParams(now);
        const stateBlend = 1 - Math.exp(-dt * 2.8);
        freezeMix = lerp(freezeMix, vp.sleepFrozen ? 1.0 : 0.0, stateBlend);
        pactMix = lerp(pactMix, vp.pactFrozen ? 1.0 : 0.0, stateBlend);
        const audioOn = Boolean(HeartbeatAudio && typeof HeartbeatAudio.isEnabled === 'function' ? HeartbeatAudio.isEnabled() : true);
        muteMix = lerp(muteMix, audioOn ? 0.0 : 1.0, stateBlend);

        // Smooth magnetic settle of the optical dial rotor into its 90° Vibe detent
        if (!dial.turning) {
            dial.angle = lerp(dial.angle, dial.targetAngle, 1 - Math.exp(-dt * 11.5));
            if (Math.abs(dial.targetAngle - dial.angle) < 0.05) dial.angle = dial.targetAngle;
        }
        _renderDialRotor(dial.angle);

        // Press-and-hold micro-disintegration progression (continuous 1:1 with pointer)
        let targetDis = 0;
        if (hold.active) {
            const heldMs = Math.max(0, now - hold.startMs);
            if (heldMs >= HOLD_GRACE_MS) {
                const p = clamp((heldMs - HOLD_GRACE_MS) / HOLD_DURATION_MS, 0, 1);
                hold.progress = p;
                targetDis = p;
                _syncHoldReticle(true, hold.x, hold.y, p);
                if (hold.pulseStage === 0 && p >= 0.06) {
                    hold.pulseStage = 1;
                    try { HeartbeatAudio.playChronicleHoldPulse(0.15); } catch (_) {}
                    try { if (window.FX?.haptic) window.FX.haptic([7]); } catch (_) {}
                } else if (hold.pulseStage === 1 && p >= 0.45) {
                    hold.pulseStage = 2;
                    try { HeartbeatAudio.playChronicleHoldPulse(0.52); } catch (_) {}
                    try { if (window.FX?.haptic) window.FX.haptic([9]); } catch (_) {}
                } else if (hold.pulseStage === 2 && p >= 0.82) {
                    hold.pulseStage = 3;
                    try { HeartbeatAudio.playChronicleHoldPulse(0.88); } catch (_) {}
                }
                if (p >= 1.0) {
                    hold.committed = true;
                    _cancelHold();
                    triggerShockwave([0, 0, 0], 1.35);
                    _pulseBoost = Math.max(_pulseBoost, 0.72);
                    try { void openChronicle({ fromHold: true }); } catch (_) {}
                }
            }
        }
        const disRate = targetDis > disintegrateMix ? 14.0 : 7.5;
        disintegrateMix = lerp(disintegrateMix, _chronicleOpen ? 0.42 : targetDis, 1 - Math.exp(-dt * disRate));
        const apRate = _chaptersPortalOpen
            ? (targetAperture > apertureMix ? 6.4 : 5.8)
            : (targetAperture > apertureMix ? 4.6 : 5.4);
        apertureMix = lerp(apertureMix, targetAperture, 1 - Math.exp(-dt * apRate));
        chaptersDimMix = lerp(chaptersDimMix, targetChaptersDim, 1 - Math.exp(-dt * 5.2));
        if (Math.abs(disintegrateMix) < 0.0005) disintegrateMix = 0;
        if (Math.abs(apertureMix) < 0.0005) apertureMix = 0;
        if (Math.abs(chaptersDimMix) < 0.0005) chaptersDimMix = 0;

        updatePositions(vp.spread);

        // Compute exact pixel-locked camera distance when on the Compass-Brain Void (aperture = 0);
        // smoothly dive forward INSIDE the living 3D Heartbeat interior when opening Chronicle (aperture -> 1).
        const viewW = (typeof window !== 'undefined' && window.innerWidth) || 800;
        const viewH = Math.max(1, (typeof window !== 'undefined' && window.innerHeight) || 600);
        const dialSizePx = viewW <= 600
            ? Math.min(viewW * 0.78, 356)
            : Math.min(Math.min(viewW, viewH) * 0.56, 464);
        const dialRingPx = dialSizePx * (196 / 480);
        const tanHalfFov = Math.tan((46 * Math.PI) / 360);
        const lockedCamDist = viewH / Math.max(1, 2.0 * tanHalfFov * dialRingPx);
        const diveMix = apertureMix * apertureMix * (3 - 2 * apertureMix);
        cam.dist = lerp(lockedCamDist, 3.6, diveMix);

        const activeVibeKey = (HeartbeatAudio && typeof HeartbeatAudio.getVibe === 'function' ? HeartbeatAudio.getVibe() : 'aperture') || 'aperture';
        const targetVibeRgb = VIBE_RGB[activeVibeKey] || VIBE_RGB.aperture;
        const vibeBlend = 1 - Math.exp(-dt * 4.5);
        vibeColorCur[0] = lerp(vibeColorCur[0], targetVibeRgb[0], vibeBlend);
        vibeColorCur[1] = lerp(vibeColorCur[1], targetVibeRgb[1], vibeBlend);
        vibeColorCur[2] = lerp(vibeColorCur[2], targetVibeRgb[2], vibeBlend);

        // Strictly static head-on camera locked to the compass plane on Home Void;
        // gentle volumetric interior parallax drift once inside the Heartbeat.
        const rollRad = ((dial.angle * Math.PI) / 180) * (1 - diveMix);
        const eye = [
            Math.sin(timeSec * 0.16) * 0.24 * diveMix,
            Math.cos(timeSec * 0.13) * 0.16 * diveMix,
            cam.dist,
        ];
        const lookTarget = [0, 0, -1.2 * diveMix];
        const upVec = [-Math.sin(rollRad), Math.cos(rollRad), 0];
        const aspect = Math.max(0.1, viewW / viewH);
        const viewProj = mat4Mul(mat4Perspective((46 * Math.PI) / 180, aspect, 0.08, 40.0), mat4LookAt(eye, lookTarget, upVec));

        const segDecaySnap = Math.exp(-dt * (18.0 - vp.klsrPersistence * 13.5));
        const segDecayHold = Math.exp(-dt * (28.0 - vp.klsrPersistence * 16.0));
        for (let i = 0; i < MAX_RICOCHETS; i++) {
            const s = ricochetSegments[i];
            s.energy = s.energy > 0.01 ? s.energy * segDecaySnap : 0;
        }
        const flashDecay = Math.exp(-dt * 10.5);
        for (let i = 0; i < POINT_COUNT; i++) {
            nodeFlashes[i] = nodeFlashes[i] > 0.002 ? nodeFlashes[i] * flashDecay : 0;
        }

        // Lub-dub biological cardiac micro-cadence layered over base speed
        const bpm = (42 + vp.speed * 68) * lerp(1.0, 0.52, freezeMix);
        const beatPhase = ((timeSec * (bpm / 60)) % 1.0);
        const lub = Math.exp(-Math.pow((beatPhase - 0.12) / 0.07, 2));
        const dub = Math.exp(-Math.pow((beatPhase - 0.30) / 0.08, 2)) * 0.72;
        const beatWave = lub + dub;
        const cardiacPulse = 0.68 + 0.55 * beatWave;

        const activeCount = clamp(Math.round(4 + vp.speed * 9.6), 4, MAX_RUNNERS);
        const baseHopsPerSec = (14.0 + vp.speed * 86.0) * cardiacPulse * lerp(1.0, 0.34, freezeMix);

        const inst = renderer.instanceData;
        let writeCount = 0;
        const pushInstance = (a, b, energy, width, tint, curve = 0.04) => {
            if (writeCount >= MAX_SEGMENTS) return;
            const a3 = a * 3, b3 = b * 3, o = writeCount * renderer.instanceStrideFloats;
            inst[o] = activePositions[a3]; inst[o + 1] = activePositions[a3 + 1]; inst[o + 2] = activePositions[a3 + 2];
            inst[o + 3] = activePositions[b3]; inst[o + 4] = activePositions[b3 + 1]; inst[o + 5] = activePositions[b3 + 2];
            inst[o + 6] = energy; inst[o + 7] = width; inst[o + 8] = tint; inst[o + 9] = curve;
            writeCount++;
        };

        if (apertureMix < 0.65) {
        for (let r = 0; r < activeCount; r++) {
            const runner = runners[r];
            const decay = runner.mode === 'HOLD' ? segDecayHold : segDecaySnap;
            for (let c = 0; c < CHAIN_CAP; c++) {
                const seg = runner.chain[c];
                seg.energy = seg.energy > 0.01 ? seg.energy * decay : 0;
            }
            if (runner.mode === 'HOLD') {
                runner.holdTimer -= dt;
                nodeFlashes[runner.curr] = Math.max(nodeFlashes[runner.curr], 0.72);
                if (runner.holdTimer <= 0) {
                    runner.mode = 'SNAP';
                    runner.hopAccum = 0.65;
                    runner.burstRemaining = 4 + Math.floor(Math.random() * (5 + vp.speed * 5));
                    if (Math.random() < 0.65) {
                        const fresh = Math.random() < 0.45 + vp.spread * 0.18
                            ? Math.floor(Math.random() * POINT_COUNT)
                            : manifold.arcNeighbors[runner.curr * manifold.arcK + Math.floor(Math.random() * manifold.arcK)];
                        runner.prev = fresh; runner.curr = fresh; runner.next = pickNextNode(fresh, fresh, vp.spread);
                        nodeFlashes[fresh] = Math.min(1.25, nodeFlashes[fresh] + 0.9);
                    } else {
                        const target = manifold.arcNeighbors[runner.curr * manifold.arcK + Math.floor(Math.random() * manifold.arcK)];
                        const rs = ricochetSegments[ricochetWriteIdx];
                        rs.a = runner.curr; rs.b = target; rs.energy = 1.35; rs.width = 1.15; rs.tint = (runner.tint + 0.15) % 1;
                        rs.curve = 0.18 + Math.random() * 0.16;
                        ricochetWriteIdx = (ricochetWriteIdx + 1) % MAX_RICOCHETS;
                        nodeFlashes[target] = Math.min(1.35, nodeFlashes[target] + 1.25);
                        runner.prev = runner.curr; runner.curr = target; runner.next = pickNextNode(target, runner.prev, vp.spread);
                    }
                }
            } else {
                runner.hopAccum += baseHopsPerSec * runner.speedMult * dt;
                let subHops = 0;
                while (runner.hopAccum >= 1.0 && runner.burstRemaining > 0 && subHops < 6) {
                    runner.hopAccum -= 1.0; runner.burstRemaining--; subHops++;
                    const fromIdx = runner.curr, toIdx = runner.next;
                    const cs = runner.chain[runner.chainHead];
                    cs.a = fromIdx; cs.b = toIdx; cs.energy = 1.15; cs.width = 1.0; cs.tint = runner.tint; cs.curve = 0.04;
                    runner.chainHead = (runner.chainHead + 1) % CHAIN_CAP;
                    nodeFlashes[toIdx] = Math.min(1.35, nodeFlashes[toIdx] + 1.25);
                    runner.prev = fromIdx; runner.curr = toIdx; runner.next = pickNextNode(toIdx, fromIdx, vp.spread);
                    runner.tint = (runner.tint + 0.018) % 1.0;
                    if (runner.burstRemaining <= 0) {
                        runner.mode = 'HOLD';
                        runner.holdTimer = (0.035 + Math.random() * 0.065) / (0.4 + vp.speed * 0.75);
                        break;
                    }
                }
            }

            for (let age = 0; age < CHAIN_CAP; age++) {
                const seg = runner.chain[(runner.chainHead - 1 - age + CHAIN_CAP) % CHAIN_CAP];
                if (seg.energy <= 0.015) continue;
                const headBoost = age === 0 && runner.mode === 'SNAP' ? 1.45 : 1.0;
                const tailTaper = Math.pow(1.0 - age / CHAIN_CAP, 1.1);
                const w = age === 0 ? 1.18 : Math.max(0.45, 0.95 - age * 0.035);
                pushInstance(seg.a, seg.b, seg.energy * headBoost * tailTaper, w, seg.tint, seg.curve);
            }
        }

        for (let i = 0; i < MAX_RICOCHETS && writeCount < MAX_SEGMENTS; i++) {
            const s = ricochetSegments[i];
            if (s.energy > 0.015) pushInstance(s.a, s.b, s.energy, s.width, s.tint, s.curve);
        }
        }

        const dormantAlpha = 0.016 + Math.min(0.022, vp.spread * 0.02);
        const effectiveFboPersistence = 0.16 + Math.pow(vp.klsrPersistence, 2.2) * 0.50;
        const skeletonAlpha = clamp((0.24 + vp.klsrLuminescence * 0.15) * (0.85 + 0.25 * freezeMix) * (1 - muteMix * 0.14), 0.18, 0.46);
        const skeletonScale = 1.0;
        const renderLum = vp.klsrLuminescence * (1 - muteMix * 0.18) * (1 - chaptersDimMix * 0.42);
        const renderSpec = freezeMix > 0.005 ? {
            core: lerpVec3(vp.spec.core, [0.94, 1.0, 0.99], freezeMix * 0.7),
            edge: lerpVec3(vp.spec.edge, [0.28, 0.88, 0.78], freezeMix * 0.75),
            accent: lerpVec3(vp.spec.accent, [0.48, 0.84, 1.0], freezeMix * 0.75),
        } : vp.spec;

        const compassOuterR = (dialSizePx * (196 / 480)) / viewH;

        renderer.render({
            viewProj,
            nodeFlashes,
            segmentCount: writeCount,
            luminescence: renderLum,
            persistence: effectiveFboPersistence,
            dormantAlpha,
            spec: renderSpec,
            time: timeSec,
            dt,
            beatPulse: beatWave + _pulseBoost * 0.5,
            ignition: vp.ignition,
            camDist: cam.dist,
            freezeMix,
            pactMix,
            muteMix,
            disintegrate: disintegrateMix,
            aperture: apertureMix,
            compassOuterR,
            vibeColor: vibeColorCur,
            skeletonAlpha,
            skeletonScale,
            subjBalance: vp.subjBalance,
            rippleOrigin: ripple.origin,
            rippleRadius: ripple.radius,
            rippleStrength: ripple.strength,
        });
    }

    if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(step);
    }

    return {
        resize: () => renderer.resize(),
        setChronicleOpen: (open) => {
            targetAperture = open ? 1.0 : 0.0;
            if (!open) _cancelHold();
            else {
                triggerShockwave([0, 0, 0], 1.25);
                _pulseBoost = Math.max(_pulseBoost, 0.55);
            }
        },
        setChaptersOpen: (open, { instant = false } = {}) => {
            // Reserve uAperture interior particles & forked static sparks strictly for long-press 3D Chronicle.
            targetAperture = _chronicleOpen ? 1.0 : 0.0;
            targetChaptersDim = 0.0;
            if (instant && !_chronicleOpen) {
                apertureMix = 0.0;
                chaptersDimMix = 0.0;
            }
            if (open) {
                _cancelHold();
                if (!instant) {
                    triggerShockwave([0, 0, 0], 0.9);
                    _pulseBoost = Math.max(_pulseBoost, 0.42);
                }
            }
        },
        getHoldTelemetry: () => ({
            holding: hold.active,
            holdProgress: hold.progress,
            disintegrate: disintegrateMix,
            aperture: apertureMix,
        }),
        getDialState: () => ({
            angle: dial.angle,
            targetAngle: dial.targetAngle,
            activeSlot: dial.activeSlot,
            turning: dial.turning,
            vibe: HeartbeatAudio && HeartbeatAudio.getVibe ? HeartbeatAudio.getVibe() : 'aperture',
            audioEnabled: HeartbeatAudio && HeartbeatAudio.isEnabled ? HeartbeatAudio.isEnabled() : true,
        }),
        destroy: () => {
            _cancelHold();
            if (rafId != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        },
    };
}

// ── UI, Modals, Boot Intro & Flatline Death Sequence ────────────────────────
function _formatCountdown(hours) {
    const totalSecs = Math.max(0, Math.floor(hours * 3600));
    const hh = Math.floor(totalSecs / 3600);
    const mm = Math.floor((totalSecs % 3600) / 60);
    const ss = totalSecs % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function _ensureDomContainers() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!document.getElementById('heartbeat-vitals-overlay')) {
        const vitals = document.createElement('div');
        vitals.id = 'heartbeat-vitals-overlay';
        vitals.className = 'hb-vitals-overlay';
        vitals.hidden = true;
        vitals.innerHTML = `<div class="hb-vitals-card" role="dialog" aria-modal="true" aria-labelledby="hb-vitals-clock">
            <div class="hb-vitals-head">
                <div>
                    <div class="hb-vitals-kicker">KLSR // AIZAWA FLUX TELEMETRY</div>
                    <div class="hb-vitals-clock" id="hb-vitals-clock">18:00:00</div>
                    <div class="hb-vitals-sub" id="hb-vitals-sub">18.0h / 18.0h RESERVOIR</div>
                </div>
                <div style="display:flex;align-items:center;gap:10px;">
                    <span class="hb-vitals-stage" id="hb-vitals-stage">XENON WHITE</span>
                    <button type="button" class="hb-vitals-close" id="hb-vitals-close" aria-label="Close vitals">✕</button>
                </div>
            </div>
            <div class="hb-vitals-grid" id="hb-vitals-grid"></div>
            <div class="hb-forecast-panel" id="hb-forecast-panel"></div>
            <div class="hb-prescription" id="hb-prescription"></div>
        </div>`;
        vitals.addEventListener('click', (e) => { if (e.target === vitals) closeVitals(); });
        document.body.appendChild(vitals);
        const closeBtn = document.getElementById('hb-vitals-close');
        if (closeBtn) closeBtn.addEventListener('click', closeVitals);
    }

    if (!document.getElementById('heartbeat-nav-menu')) {
        const menu = document.createElement('div');
        menu.id = 'heartbeat-nav-menu';
        menu.className = 'hb-nav-menu';
        menu.hidden = true;
        menu.innerHTML = `
            <button type="button" class="hb-nav-item" data-hb-nav="errors"><span>THE VAULT</span><span class="hb-nav-item-sub">ERRORS</span></button>
            <button type="button" class="hb-nav-item" data-hb-nav="mocks"><span>MOCKS</span><span class="hb-nav-item-sub">EXAMS</span></button>
            <button type="button" class="hb-nav-item" data-hb-nav="settings"><span>CONFIG</span><span class="hb-nav-item-sub">SYSTEM</span></button>
        `;
        menu.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-hb-nav]');
            if (!btn) return;
            const tab = btn.getAttribute('data-hb-nav');
            closeNavMenu();
            if (typeof window.switchTab === 'function') window.switchTab(tab, null);
        });
        document.body.appendChild(menu);
    }

    if (!document.getElementById('heartbeat-sleep-popover')) {
        const pop = document.createElement('div');
        pop.id = 'heartbeat-sleep-popover';
        pop.className = 'hb-sleep-popover';
        pop.hidden = true;
        pop.innerHTML = `<div class="hb-sp-body" id="hb-sp-body"></div>`;
        document.body.appendChild(pop);
    }

    if (!document.getElementById('heartbeat-flatline-overlay')) {
        const fl = document.createElement('div');
        fl.id = 'heartbeat-flatline-overlay';
        fl.className = 'hb-flatline-overlay';
        fl.hidden = true;
        fl.innerHTML = `
            <div class="hb-flatline-line"></div>
            <div class="hb-flatline-title">FLATLINE // RESERVOIR EXHAUSTED</div>
            <div class="hb-flatline-msg" id="hb-flatline-msg">Terminating all local stores...</div>
            <button type="button" class="hb-flatline-reset" id="hb-flatline-reset-btn" disabled>PURGING DATA...</button>
        `;
        document.body.appendChild(fl);
        const resetBtn = document.getElementById('hb-flatline-reset-btn');
        if (resetBtn) resetBtn.addEventListener('click', resetFromFlatline);
    }

    if (!document.getElementById('heartbeat-integrity-banner')) {
        const banner = document.createElement('div');
        banner.id = 'heartbeat-integrity-banner';
        banner.className = 'hb-integrity-banner';
        banner.hidden = true;
        banner.innerHTML = `
            <span class="hb-integrity-banner-txt">INTEGRITY ENGINE · HOURS UNTOUCHED · +1.0H TOKEN READY</span>
            <div class="hb-integrity-banner-btns">
                <button type="button" class="hb-int-btn is-primary" id="hb-int-banner-claim">CLAIM +1.0H</button>
                <button type="button" class="hb-int-btn" id="hb-int-banner-rules">RULES</button>
                <button type="button" class="hb-int-btn is-dim" id="hb-int-banner-dismiss" aria-label="Dismiss">✕</button>
            </div>
        `;
        document.body.appendChild(banner);
        document.getElementById('hb-int-banner-claim')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = redeemIntegrityToken();
            if (r && r.redeemed && typeof window.__jmaxAppToast === 'function') {
                window.__jmaxAppToast(`⚡ +${INTEGRITY_BONUS_HOURS.toFixed(1)}h transition token added (${r.reservoirHours.toFixed(2)}h).`);
            }
        });
        document.getElementById('hb-int-banner-rules')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openIntegrityBriefing();
        });
        document.getElementById('hb-int-banner-dismiss')?.addEventListener('click', (e) => {
            e.stopPropagation();
            dismissIntegrityNotice();
        });
    }

    if (!document.getElementById('heartbeat-bonus5h-banner')) {
        const b5 = document.createElement('div');
        b5.id = 'heartbeat-bonus5h-banner';
        b5.className = 'hb-integrity-banner';
        b5.hidden = true;
        b5.innerHTML = `
            <span class="hb-integrity-banner-txt">BONUS TOKEN · +${GRANT_5H_BONUS_HOURS.toFixed(1)}H AVAILABLE FOR ALL USERS</span>
            <div class="hb-integrity-banner-btns">
                <button type="button" class="hb-int-btn is-primary" id="hb-b5h-banner-claim">CLAIM +${GRANT_5H_BONUS_HOURS.toFixed(1)}H</button>
                <button type="button" class="hb-int-btn is-dim" id="hb-b5h-banner-dismiss" aria-label="Dismiss">✕</button>
            </div>
        `;
        document.body.appendChild(b5);
        document.getElementById('hb-b5h-banner-claim')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const r = redeemBonus5hToken();
            if (r && r.redeemed && typeof window.__jmaxAppToast === 'function') {
                window.__jmaxAppToast(`⚡ +${GRANT_5H_BONUS_HOURS.toFixed(1)}h bonus token added (${r.reservoirHours.toFixed(2)}h).`);
            }
        });
        document.getElementById('hb-b5h-banner-dismiss')?.addEventListener('click', (e) => {
            e.stopPropagation();
            dismissBonus5hNotice();
        });
    }

    if (!document.getElementById('heartbeat-integrity-overlay')) {
        const ov = document.createElement('div');
        ov.id = 'heartbeat-integrity-overlay';
        ov.className = 'hb-vitals-overlay hb-integrity-overlay';
        ov.hidden = true;
        ov.innerHTML = `<div class="hb-vitals-card hb-integrity-modal" role="dialog" aria-modal="true" aria-labelledby="hb-int-title">
            <div class="hb-vitals-head">
                <div>
                    <div class="hb-vitals-kicker">KLSR // FAIR-PLAY INTEGRITY ENGINE</div>
                    <div class="hb-int-title" id="hb-int-title">NEW HEARTBEAT RULES</div>
                    <div class="hb-vitals-sub">Your existing reservoir hours &amp; progress are 100% untouched.</div>
                </div>
                <button type="button" class="hb-vitals-close" id="hb-int-close" aria-label="Close rules">✕</button>
            </div>
            <div class="hb-integrity-rules">
                <div class="hb-int-rule"><b>1. SUBJECT × TIER TIME FLOORS</b><span>Physics &amp; Maths: T1–T2 ≥15s (full ≥35s), T3–T4 ≥25s (full ≥60s), T5 ≥45s, T6–T7 ≥60s. Chemistry MCQ/recall stays fast: ≥7s floor, 100% credit at ≥14s (Chem Numerical/T5+ ≥20s).</span></div>
                <div class="hb-int-rule"><b>2. EASY-TIER DAILY BUDGET</b><span>T1/T2 warmups pay full up to 5.0u/day (Phy/Math) or 8.0u/day (Chem), then taper to 0.20–0.25u (hard cap 6.5u / 10.0u). T3+ drives your daily floor.</span></div>
                <div class="hb-int-rule"><b>3. ANTI-BLITZ &amp; ANTI-SPRAY</b><span>Max 6 full solves/10m in Phy/Math (14/10m in Chem) before velocity taper (0.35×). ≥4 fast wrong (&lt;15s) clicks arm a 10m 0.25× spray lock.</span></div>
                <div class="hb-int-rule"><b>4. 7M+ OVERNIGHT INCUBATION</b><span>Skipping "Too hard" after ≥7m active time pays 40% advance (max 3/subj, 4 global/day) &amp; resurfaces tomorrow with a 50% time floor so fresh-eyes clutches pay full remaining 60%.</span></div>
                <div class="hb-int-rule"><b>5. GENUINE VAULT &amp; NO DUPES</b><span>Real dissection notes &amp; ≥12h Vault maturation required; delete+reimport content duplicates and low-substance/peeked solves are blocked or capped.</span></div>
            </div>
            <div class="hb-integrity-actions" id="hb-int-actions">
                <button type="button" class="hb-int-btn is-primary" id="hb-int-claim-btn">CLAIM +1.0H TRANSITION TOKEN</button>
                <button type="button" class="hb-int-btn" id="hb-int-save-btn">SAVE TOKEN IN VITALS</button>
            </div>
        </div>`;
        ov.addEventListener('click', (e) => { if (e.target === ov) closeIntegrityBriefing(); });
        document.body.appendChild(ov);
        document.getElementById('hb-int-close')?.addEventListener('click', closeIntegrityBriefing);
        document.getElementById('hb-int-save-btn')?.addEventListener('click', () => {
            dismissIntegrityNotice();
            closeIntegrityBriefing();
        });
        document.getElementById('hb-int-claim-btn')?.addEventListener('click', () => {
            const r = redeemIntegrityToken();
            if (r && r.redeemed && typeof window.__jmaxAppToast === 'function') {
                window.__jmaxAppToast(`⚡ +${INTEGRITY_BONUS_HOURS.toFixed(1)}h transition token added (${r.reservoirHours.toFixed(2)}h).`);
            }
        });
    }

    const voidEl = document.getElementById('heartbeat-void');
    if (voidEl && !document.getElementById('hb-hold-reticle')) {
        const ret = document.createElement('div');
        ret.id = 'hb-hold-reticle';
        ret.className = 'hb-hold-reticle';
        ret.setAttribute('aria-hidden', 'true');
        ret.innerHTML = `
            <svg viewBox="0 0 88 88" aria-hidden="true">
                <circle class="hb-hold-reticle-track" cx="44" cy="44" r="36"></circle>
                <circle class="hb-hold-reticle-arc" id="hb-hold-reticle-arc" cx="44" cy="44" r="36"></circle>
            </svg>
            <div class="hb-hold-reticle-lbl">OPENING CHRONICLE</div>
        `;
        voidEl.appendChild(ret);
    }
}

function _syncVitalsPfp(v) {
    if (typeof document === 'undefined') return;
    const vitalsBtn = document.getElementById('hb-vitals-btn');
    const ring = document.getElementById('hb-vitals-ring');
    const pfpImg = document.getElementById('hb-vitals-pfp');
    const dot = document.getElementById('hb-vitals-dot');
    if (!vitalsBtn || !ring || !pfpImg || !dot) return;

    const pfp = (AppState && typeof AppState.profilePicData === 'string' && AppState.profilePicData.startsWith('data:image/'))
        ? AppState.profilePicData
        : null;

    if (pfp) {
        if (_lastVitalsPfpSrc !== pfp) {
            _lastVitalsPfpSrc = pfp;
            pfpImg.src = pfp;
        }
        ring.hidden = false;
        dot.hidden = true;
        if (vitalsBtn.classList) vitalsBtn.classList.add('has-pfp');

        const vitals = v || getVitals();
        const isDeloadVisual = Boolean(vitals.mesocycle && vitals.mesocycle.timersHidden);
        const pct = isDeloadVisual
            ? '100%'
            : (Math.round(clamp(vitals.reservoirRatio, 0, 1) * 100) + '%');
        const ringColor = isDeloadVisual
            ? '#7dd3fc'
            : (vitals.frozen
                ? '#6ee7b7'
                : ((vitals.spectrum && vitals.spectrum.css) || '#9fd4ff'));

        if (_lastVitalsRingPct !== pct && ring.style) {
            _lastVitalsRingPct = pct;
            ring.style.setProperty('--hb-ring-pct', pct);
        }
        if (_lastVitalsRingColor !== ringColor && ring.style) {
            _lastVitalsRingColor = ringColor;
            ring.style.setProperty('--hb-ring-color', ringColor);
        }
    } else {
        if (_lastVitalsPfpSrc !== null) {
            _lastVitalsPfpSrc = null;
            pfpImg.removeAttribute('src');
        }
        ring.hidden = true;
        dot.hidden = false;
        if (vitalsBtn.classList) vitalsBtn.classList.remove('has-pfp');
    }
}

function _syncDocumentTitle(v, forecast) {
    if (typeof document === 'undefined') return;
    if (_baseDocumentTitle === null) {
        _baseDocumentTitle = document.title || 'JEEMaxxing';
    }
    const ss = v.sleepSeal || (forecast && forecast.sleepSeal);
    const meso = v.mesocycle || (forecast && forecast.mesocycle);
    let prefix = '';
    if (v.flatlined) {
        prefix = '[FLATLINE]';
    } else if (meso && meso.isDeload) {
        prefix = 'DELOAD WEEK';
    } else if (meso && meso.awaitingResumeSleepEnd) {
        prefix = '☾ SLEEP FREEZE';
    } else if (ss && ss.active) {
        prefix = '☾ SLEEP SEALED';
    } else if (v.pactFrozen) {
        prefix = '● PACT FROZEN';
    } else if (forecast && (forecast.noQuestionsCanSave || forecast.questionsAloneDoomed)) {
        prefix = `[NO RETURN · ${_formatCountdown(v.reservoirHours).slice(0, 5)}]`;
    } else if (v.reservoirHours < 6.0 && !v.sleepFrozen) {
        prefix = `[${_formatCountdown(v.reservoirHours).slice(0, 5)} LEFT]`;
    }
    try {
        if (typeof window !== 'undefined') window.__hbTitlePrefix = prefix;
    } catch (_) {}
    const base = (typeof window !== 'undefined' && window.__hbBaseTitle) || _baseDocumentTitle;
    const nextTitle = prefix ? `${prefix} · ${base}` : base;
    if (document.title !== nextTitle) {
        document.title = nextTitle;
    }
}

function _renderSleepControls(v) {
    if (typeof document === 'undefined') return;
    const meso = v.mesocycle || getMesocycleStatus();
    const ss = v.sleepSeal || getSleepSealStatus();
    const btn = document.getElementById('hb-sleep-btn');
    const lbl = document.getElementById('hb-sleep-btn-lbl');
    if (!meso.showSleepControl) {
        if (btn) btn.hidden = true;
        if (_sleepMenuOpen) closeSleepMenu();
        return;
    }
    if (btn) btn.hidden = false;
    if (btn && btn.classList) {
        btn.classList.toggle('is-sleeping', ss.active);
        btn.classList.toggle('is-flex', ss.mode === 'flex');
    }
    if (lbl) {
        lbl.textContent = ss.active
            ? (meso.timersHidden ? 'SEALED' : _formatCountdown(ss.remainingActiveMs / 3600000).slice(0, 5))
            : (ss.mode === 'flex' ? 'FLEX' : 'SLEEP');
    }

    if (!_sleepMenuOpen) return;
    const body = document.getElementById('hb-sp-body');
    if (!body) return;
    const popKey = `${ss.mode}|${ss.active}|${ss.usedTonight}|${ss.canSeal}|${Boolean(meso.timersHidden)}|${Boolean(ss.waitingForTonightRollover)}|${meso.timersHidden ? 0 : Math.floor(ss.remainingActiveMs / 60000)}|${Math.floor(ss.availableMs / 60000)}`;
    if (body.dataset.hbSpKey === popKey) return;
    body.dataset.hbSpKey = popKey;

    let statusLine = '';
    if (ss.waitingForTonightRollover) {
        statusLine = "TONIGHT'S SEAL OPENS 16:00 · LIVE FIRE TOMORROW";
    } else if (ss.active && meso.timersHidden) {
        statusLine = 'SLEEP SEAL ACTIVE · LIVE FIRE STARTS WHEN SLEEP ENDS';
    } else if (ss.active) {
        statusLine = `SEAL ACTIVE · ${_formatCountdownShort(ss.remainingActiveMs)} left (ends ${_formatClockHHMM(ss.endsAt)})`;
    } else if (ss.usedTonight) {
        statusLine = `SEAL USED TONIGHT · Next opens 16:00`;
    } else if (ss.mode === 'flex') {
        statusLine = `${(ss.availableMs / 3600000).toFixed(1)}h FLEX SEAL READY`;
    } else if (ss.autoUsedTonightMs > 0) {
        const availH = (ss.availableMs / 3600000).toFixed(1);
        statusLine = ss.canSeal
            ? `${availH}h remaining of tonight's 8h budget`
            : `AUTO 00–08 USED TONIGHT · Next opens 16:00`;
    } else {
        statusLine = `AUTO 00–08 ARMED · Can early-seal 8.0h`;
    }

    const ctaDisabledLabel = ss.waitingForTonightRollover ? 'OPENS AT 16:00' : 'SLEEP BUDGET USED TONIGHT';
    const actionHtml = ss.active
        ? `<button type="button" class="hb-sp-cta is-wake" id="hb-sp-wake">☀ WAKE UP EARLY</button>`
        : `<button type="button" class="hb-sp-cta" id="hb-sp-seal" ${ss.canSeal ? '' : 'disabled'}>${ss.canSeal ? `☾ SEAL ${(ss.availableMs / 3600000).toFixed(1)}H SLEEP` : ctaDisabledLabel}</button>`;

    body.innerHTML = `
        <div class="hb-sp-head">SLEEP SEAL // 8.0H BUDGET</div>
        <div class="hb-sp-seg" role="group" aria-label="Sleep freeze mode">
            <button type="button" class="hb-sp-seg-btn${ss.mode === 'auto' ? ' is-active' : ''}" data-sleep-mode="auto">AUTO 00–08</button>
            <button type="button" class="hb-sp-seg-btn${ss.mode === 'flex' ? ' is-active' : ''}" data-sleep-mode="flex">FLEX 8H SEAL</button>
        </div>
        <div class="hb-sp-status">${_escapeHtml(statusLine)}</div>
        ${actionHtml}
        <div class="hb-sp-note">1× per night (16:00–16:00) · auto-wakes on solve or Pact</div>
    `;
    body.querySelectorAll('[data-sleep-mode]').forEach((mBtn) => {
        mBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const mode = mBtn.getAttribute('data-sleep-mode');
            setSleepMode(mode);
        });
    });
    document.getElementById('hb-sp-seal')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = activateSleepSeal();
        if (r && r.sealed && typeof window.__jmaxAppToast === 'function') {
            window.__jmaxAppToast(`☾ Sleep sealed for ${r.durationHours.toFixed(1)}h (until ${_formatClockHHMM(r.endsAt)}).`);
        }
    });
    document.getElementById('hb-sp-wake')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = wakeFromSleepSeal();
        if (r && r.woke && typeof window.__jmaxAppToast === 'function') {
            window.__jmaxAppToast(`☀ Woke from Sleep Seal (${r.sleptHours.toFixed(2)}h frozen).`);
        }
    });
}

function _resolveSvgLabelPositions(items, minGap, yMin, yMax) {
    const sorted = items.slice().sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].y - sorted[i - 1].y < minGap) {
            sorted[i].y = sorted[i - 1].y + minGap;
        }
    }
    if (sorted.length > 0 && sorted[sorted.length - 1].y > yMax) {
        sorted[sorted.length - 1].y = yMax;
        for (let i = sorted.length - 2; i >= 0; i--) {
            if (sorted[i + 1].y - sorted[i].y < minGap) {
                sorted[i].y = sorted[i + 1].y - minGap;
            }
        }
    }
    for (let i = 0; i < sorted.length; i++) {
        sorted[i].y = Math.round(clamp(sorted[i].y, yMin, yMax) * 10) / 10;
    }
    return sorted;
}

function _buildMiniForkSvg(forecast) {
    const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);
    const x0 = 6;
    const xEnd = 198;
    const yTop = 8;
    const yZero = 43;
    const yMax = Math.max(MAX_RESERVOIR_HOURS, Number(forecast.reservoirHours) || 0, Number(forecast.eodIfWindowCompleted) || 0, Number(forecast.maxEodAbsolute) || 0, 18);
    const yOf = (h) => r1(yZero - clamp((Number.isFinite(h) ? h : 0) / yMax, 0, 1) * (yZero - yTop));

    const wTot = Number(forecast.wakingRemainingToday) || 0;
    const wWin = Number(forecast.wakingToWindowEnd) || 0;
    const wAfter = Number(forecast.wakingAfterEnd) || 0;
    let xWin = xEnd;
    if (wTot <= 0.01) {
        xWin = 102;
    } else if (wAfter > 0.01) {
        xWin = r1(x0 + clamp(wWin / wTot, 0.22, 0.78) * (xEnd - x0));
    }
    const hasCliff = xWin < xEnd - 12;

    const yNow = yOf(forecast.reservoirHours);
    const yWinDone = yOf(forecast.rAtWindowEndIfDone);
    const yDoneEod = yOf(forecast.eodIfWindowCompleted);
    const yWinMiss = yOf(forecast.rAtWindowEnd);
    const yMissEod = yOf(forecast.eodIfMissedPace);

    const donePath = hasCliff
        ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod}`
        : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod}`;

    let missPath = '';
    let wedgePath = '';
    let crashPt = null;

    if (forecast.flatlinesBeforeWindowEnd) {
        const denom = Math.max(0.01, forecast.reservoirHours - forecast.rAtWindowEndRaw);
        const frac = clamp(forecast.reservoirHours / denom, 0.08, 0.96);
        const xCrash = r1(x0 + frac * ((hasCliff ? xWin : xEnd) - x0));
        crashPt = { x: xCrash, y: yZero };
        missPath = `M ${x0} ${yNow} L ${xCrash} ${yZero}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} Z`;
    } else if (forecast.paceWipesTonightIfMissed) {
        const denom = Math.max(0.01, forecast.rAtWindowEnd - forecast.eodIfMissedPaceRaw);
        const frac = clamp(forecast.rAtWindowEnd / denom, 0.08, 0.96);
        const xCrash = hasCliff ? r1(xWin + frac * (xEnd - xWin)) : xEnd;
        crashPt = { x: xCrash, y: yZero };
        missPath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinMiss} L ${xCrash} ${yZero}`
            : `M ${x0} ${yNow} L ${xCrash} ${yZero}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} L ${xWin} ${yWinMiss} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xCrash} ${yZero} Z`;
    } else {
        missPath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinMiss} L ${xEnd} ${yMissEod}`
            : `M ${x0} ${yNow} L ${xEnd} ${yMissEod}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yMissEod} L ${xWin} ${yWinMiss} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xEnd} ${yMissEod} Z`;
    }

    const missColor = crashPt ? '#ff4d5e' : '#fbbf24';
    const labels = _resolveSvgLabelPositions([
        { key: 'done', y: yDoneEod, text: `${forecast.eodIfWindowCompleted.toFixed(1)}h`, color: '#6ee7b7' },
        { key: 'miss', y: crashPt ? yZero : yMissEod, text: crashPt ? '0h' : `${forecast.eodIfMissedPace.toFixed(1)}h`, color: missColor },
    ], 11, 9, 43);

    const endTicks = hasCliff && xWin < xEnd - 28 && xWin > x0 + 24
        ? `<text x="${xWin}" y="53" text-anchor="middle" class="hb-spark-axis">${_escapeHtml(forecast.circadian.endHHMM)}</text>`
        : '';
    const cliffLine = hasCliff
        ? `<line x1="${xWin}" y1="${yTop - 2}" x2="${xWin}" y2="${yZero}" class="hb-spark-cliff" />`
        : '';

    return `<svg class="hb-mort-spark" viewBox="0 0 248 56" width="100%" height="56" aria-hidden="true">
        <line x1="${x0}" y1="${yZero}" x2="${xEnd}" y2="${yZero}" class="hb-spark-floor" />
        ${cliffLine}
        <path d="${wedgePath}" fill="rgba(255, 77, 94, 0.14)" stroke="none" />
        <path d="${donePath}" fill="none" stroke="#6ee7b7" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${missPath}" fill="none" stroke="${missColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${x0}" cy="${yNow}" r="2.1" fill="#e2e8f0" />
        <circle cx="${xEnd}" cy="${yDoneEod}" r="2.2" fill="#6ee7b7" />
        ${crashPt
            ? `<circle cx="${crashPt.x}" cy="${yZero}" r="3.4" fill="rgba(255,77,94,0.28)" /><circle cx="${crashPt.x}" cy="${yZero}" r="2.1" fill="#ff4d5e" />`
            : `<circle cx="${xEnd}" cy="${yMissEod}" r="2.2" fill="${missColor}" />`}
        ${labels.map(l => `<text x="${xEnd + 5}" y="${r1(l.y + 3)}" fill="${l.color}" class="hb-spark-val">${l.text}</text>`).join('')}
        <text x="${x0}" y="53" text-anchor="start" class="hb-spark-axis">NOW</text>
        ${endTicks}
        <text x="${xEnd}" y="53" text-anchor="end" class="hb-spark-axis">00:00</text>
    </svg>`;
}

function _buildVitalsCurveSvg(forecast) {
    const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);
    const x0 = 34;
    const xEnd = 408;
    const yTop = 14;
    const yZero = 104;
    const yMid = r1((yTop + yZero) / 2);
    const yMax = Math.max(MAX_RESERVOIR_HOURS, Number(forecast.reservoirHours) || 0, Number(forecast.eodIfWindowCompleted) || 0, Number(forecast.maxEodAbsolute) || 0, 18);
    const yOf = (h) => r1(yZero - clamp((Number.isFinite(h) ? h : 0) / yMax, 0, 1) * (yZero - yTop));

    const wTot = Number(forecast.wakingRemainingToday) || 0;
    const wWin = Number(forecast.wakingToWindowEnd) || 0;
    const wAfter = Number(forecast.wakingAfterEnd) || 0;
    let xWin = xEnd;
    if (wTot <= 0.01) {
        xWin = r1((x0 + xEnd) / 2);
    } else if (wAfter > 0.01) {
        xWin = r1(x0 + clamp(wWin / wTot, 0.20, 0.80) * (xEnd - x0));
    }
    const hasCliff = xWin < xEnd - 14;

    const yNow = yOf(forecast.reservoirHours);
    const yWinDone = yOf(forecast.rAtWindowEndIfDone);
    const yDoneEod = yOf(forecast.eodIfWindowCompleted);
    const yWinMiss = yOf(forecast.rAtWindowEnd);
    const yMissEod = yOf(forecast.eodIfMissedPace);
    const yMaxAbs = yOf(forecast.maxEodAbsolute);

    const donePath = hasCliff
        ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod}`
        : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod}`;
    const maxPath = hasCliff
        ? `M ${x0} ${yNow} L ${xWin} ${yWinMiss} L ${xEnd} ${yMaxAbs}`
        : `M ${x0} ${yNow} L ${xEnd} ${yMaxAbs}`;

    let missPath = '';
    let wedgePath = '';
    let crashPt = null;

    if (forecast.flatlinesBeforeWindowEnd) {
        const denom = Math.max(0.01, forecast.reservoirHours - forecast.rAtWindowEndRaw);
        const frac = clamp(forecast.reservoirHours / denom, 0.08, 0.96);
        const xCrash = r1(x0 + frac * ((hasCliff ? xWin : xEnd) - x0));
        crashPt = { x: xCrash, y: yZero };
        missPath = `M ${x0} ${yNow} L ${xCrash} ${yZero}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} Z`;
    } else if (forecast.paceWipesTonightIfMissed) {
        const denom = Math.max(0.01, forecast.rAtWindowEnd - forecast.eodIfMissedPaceRaw);
        const frac = clamp(forecast.rAtWindowEnd / denom, 0.08, 0.96);
        const xCrash = hasCliff ? r1(xWin + frac * (xEnd - xWin)) : xEnd;
        crashPt = { x: xCrash, y: yZero };
        missPath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinMiss} L ${xCrash} ${yZero}`
            : `M ${x0} ${yNow} L ${xCrash} ${yZero}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yZero} L ${xCrash} ${yZero} L ${xWin} ${yWinMiss} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xCrash} ${yZero} Z`;
    } else {
        missPath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinMiss} L ${xEnd} ${yMissEod}`
            : `M ${x0} ${yNow} L ${xEnd} ${yMissEod}`;
        wedgePath = hasCliff
            ? `M ${x0} ${yNow} L ${xWin} ${yWinDone} L ${xEnd} ${yDoneEod} L ${xEnd} ${yMissEod} L ${xWin} ${yWinMiss} Z`
            : `M ${x0} ${yNow} L ${xEnd} ${yDoneEod} L ${xEnd} ${yMissEod} Z`;
    }

    const missColor = crashPt ? '#ff4d5e' : '#fbbf24';

    // Circadian multiplier ribbon across [curHr .. 24]
    const curHr = clamp(Number(forecast.circadian.currentHourFloat ?? 12), 0, 24);
    const spanHr = Math.max(0.5, 24 - curHr);
    const xOfHr = (hr) => r1(x0 + clamp((hr - curHr) / spanHr, 0, 1) * (xEnd - x0));
    const bands = [
        { s: 0, e: 5, color: '#a864ff', op: 0.45 },
        { s: 5, e: 14, color: '#7dd3fc', op: 0.65 },
        { s: 14, e: 17, color: '#94a3b8', op: 0.50 },
        { s: 17, e: 24, color: '#fbbf24', op: 0.55 },
    ];
    const ribbonRects = bands.map((b) => {
        const lo = Math.max(curHr, b.s);
        const hi = Math.min(24, b.e);
        if (hi <= lo) return '';
        const bx = xOfHr(lo);
        const bw = Math.max(2, r1(xOfHr(hi) - bx));
        return `<rect x="${bx}" y="109" width="${bw}" height="5" rx="1" fill="${b.color}" fill-opacity="${b.op}" />`;
    }).join('');

    const rightLabels = _resolveSvgLabelPositions([
        { key: 'done', y: yDoneEod, text: `DONE ${forecast.eodIfWindowCompleted.toFixed(1)}h`, color: '#6ee7b7' },
        { key: 'max', y: yMaxAbs, text: `MAX ${forecast.maxEodAbsolute.toFixed(1)}h`, color: '#93c5fd' },
        { key: 'miss', y: crashPt ? yZero : yMissEod, text: crashPt ? 'MISS 0h' : `MISS ${forecast.eodIfMissedPace.toFixed(1)}h`, color: missColor },
    ], 13, 14, 104);

    const cliffUi = hasCliff
        ? `<line x1="${xWin}" y1="${yTop}" x2="${xWin}" y2="${yZero}" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-dasharray="3 3" />
           <text x="${xWin}" y="10" text-anchor="middle" class="hb-fc-svg-tag">×${forecast.circadian.multiplier.toFixed(2)} → ${forecast.circadian.afterFreshMult.toFixed(2)} @ ${_escapeHtml(forecast.circadian.endHHMM)}</text>`
        : `<text x="${xEnd}" y="10" text-anchor="end" class="hb-fc-svg-tag">×${forecast.circadian.multiplier.toFixed(2)} UNTIL ${_escapeHtml(forecast.circadian.endHHMM)}</text>`;

    const cliffTick = hasCliff && xWin < xEnd - 36 && xWin > x0 + 34
        ? `<text x="${xWin}" y="129" text-anchor="middle" class="hb-fc-svg-axis">${_escapeHtml(forecast.circadian.endHHMM)}</text>`
        : '';

    return `<svg class="hb-fc-chart" viewBox="0 0 480 136" width="100%" height="136" aria-hidden="true">
        <line x1="${x0}" y1="${yTop}" x2="${xEnd}" y2="${yTop}" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
        <line x1="${x0}" y1="${yMid}" x2="${xEnd}" y2="${yMid}" stroke="rgba(255,255,255,0.06)" stroke-width="1" stroke-dasharray="2 3" />
        <line x1="${x0}" y1="${yZero}" x2="${xEnd}" y2="${yZero}" stroke="rgba(255,77,94,0.45)" stroke-width="1" />
        <text x="${x0 - 5}" y="${yTop + 3}" text-anchor="end" class="hb-fc-svg-axis">${Math.round(yMax)}h</text>
        <text x="${x0 - 5}" y="${yMid + 3}" text-anchor="end" class="hb-fc-svg-axis">${Math.round(yMax / 2)}h</text>
        <text x="${x0 - 5}" y="${yZero + 3}" text-anchor="end" class="hb-fc-svg-axis is-zero">0h</text>
        ${cliffUi}
        <path d="${wedgePath}" fill="rgba(255, 77, 94, 0.13)" stroke="none" />
        <path d="${maxPath}" fill="none" stroke="#93c5fd" stroke-width="1.35" stroke-dasharray="4 3" stroke-opacity="0.85" />
        <path d="${donePath}" fill="none" stroke="#6ee7b7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${missPath}" fill="none" stroke="${missColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${x0}" cy="${yNow}" r="3" fill="#ffffff" />
        <circle cx="${xEnd}" cy="${yDoneEod}" r="2.8" fill="#6ee7b7" />
        <circle cx="${xEnd}" cy="${yMaxAbs}" r="2.4" fill="#93c5fd" />
        ${crashPt
            ? `<circle cx="${crashPt.x}" cy="${yZero}" r="5.5" fill="rgba(255,77,94,0.28)" />
               <circle cx="${crashPt.x}" cy="${yZero}" r="2.8" fill="#ff4d5e" />
               <text x="${crashPt.x}" y="${yZero - 8}" text-anchor="middle" fill="#ff4d5e" class="hb-fc-svg-lbl">✕ WIPE</text>`
            : `<circle cx="${xEnd}" cy="${yMissEod}" r="2.8" fill="${missColor}" />`}
        ${rightLabels.map(l => `<text x="${xEnd + 6}" y="${r1(l.y + 3)}" fill="${l.color}" class="hb-fc-svg-lbl">${l.text}</text>`).join('')}
        ${ribbonRects}
        <text x="${x0}" y="129" text-anchor="start" class="hb-fc-svg-axis">NOW</text>
        ${cliffTick}
        <text x="${xEnd}" y="129" text-anchor="end" class="hb-fc-svg-axis">00:00</text>
    </svg>`;
}

function _renderMortalityHud(v, forecast) {
    if (typeof document === 'undefined') return;
    const hud = document.getElementById('hb-mortality-hud');
    const noteEl = document.getElementById('hb-deload-note');
    const noteTxt = document.getElementById('hb-deload-note-text');
    const meso = forecast.mesocycle || v.mesocycle || getMesocycleStatus();

    if (meso.timersHidden) {
        if (hud) hud.hidden = true;
        _lastMortHudKey = null;
        if (noteEl) {
            if (meso.showResumeTomorrowNote) {
                noteEl.hidden = false;
                if (noteTxt) noteTxt.textContent = 'Live Fire resumes tomorrow at full health · Set Sleep Seal tonight';
            } else if (meso.awaitingResumeSleepEnd) {
                noteEl.hidden = false;
                if (noteTxt) noteTxt.textContent = 'Sleep freeze active · Live Fire begins when sleep ends';
            } else {
                noteEl.hidden = true;
            }
        }
        return;
    }

    if (noteEl) noteEl.hidden = true;
    if (!hud) return;
    hud.hidden = false;
    const kickerEl = hud.querySelector('.hb-mort-kicker span:last-child');
    const rateEl = document.getElementById('hb-mort-rate');
    const stampEl = document.getElementById('hb-mort-stamp');
    const winEl = document.getElementById('hb-mort-window');
    const diagEl = document.getElementById('hb-mort-diagram');
    const barsEl = document.getElementById('hb-mort-bars');
    const discEl = document.getElementById('hb-mort-disclaimer');

    const ss = forecast.sleepSeal || v.sleepSeal || getSleepSealStatus();
    const kickerText = meso.isDeload
        ? `DELOAD · WK 4 (${meso.dayInPhase}/7)`
        : 'EXPECTED DEATH';
    const netSign = forecast.netDailyHours >= 0 ? '+' : '−';
    const rateText = ss.active
        ? 'SLEEP SEAL'
        : (v.pactFrozen ? 'FROZEN' : (meso.isDeload ? '70% VOL' : `${netSign}${Math.abs(forecast.netDailyHours).toFixed(1)}h/d`));
    const stampText = ss.active
        ? 'SLEEP SEALED'
        : (v.pactFrozen ? 'PAUSED · PACT' : forecast.deathLabel);
    const sev = forecast.severity || 'calm';

    const barsKey = SUBJECTS.map(s => `${forecast.windowPct[s]}:${forecast.windowRemUnits[s].toFixed(1)}`).join(',');
    const renderKey = `${sev}|${kickerText}|${rateText}|${stampText}|${forecast.windowLine}|${barsKey}|${forecast.shortVerdict}|${forecast.reservoirHours.toFixed(2)}|${forecast.eodIfWindowCompleted.toFixed(2)}|${forecast.eodIfMissedPace.toFixed(2)}`;
    if (_lastMortHudKey === renderKey) return;
    _lastMortHudKey = renderKey;

    hud.setAttribute('data-severity', sev);
    if (kickerEl) kickerEl.textContent = kickerText;
    if (rateEl) rateEl.textContent = rateText;
    if (stampEl) stampEl.textContent = stampText;
    if (winEl) winEl.textContent = forecast.windowLine;
    if (diagEl) diagEl.innerHTML = _buildMiniForkSvg(forecast);
    if (barsEl) {
        barsEl.innerHTML = SUBJECTS.map((s) => {
            const lbl = s === 'physics' ? 'P' : (s === 'chemistry' ? 'C' : 'M');
            const pct = forecast.windowPct[s] || 0;
            const rem = forecast.windowRemUnits[s] || 0;
            const done = !forecast.circadian.isPreMorningWait && rem <= 0.05;
            const valTxt = forecast.circadian.isPreMorningWait
                ? `${forecast.windowTarget[s].toFixed(0)}u`
                : (done ? '✓' : `${Math.ceil(rem)}u`);
            return `<div class="hb-mort-bar-item${done ? ' is-done' : ''}">
                <span class="hb-mort-bar-lbl">${lbl}</span>
                <span class="hb-mort-bar-track"><span class="hb-mort-bar-fill" style="width:${pct}%"></span></span>
                <span class="hb-mort-bar-val">${valTxt}</span>
            </div>`;
        }).join('');
    }
    if (discEl) discEl.textContent = forecast.shortVerdict;
}

function _renderVitals() {
    if (typeof document === 'undefined') return;
    const v = getVitals();
    const forecast = getMortalityForecast(undefined, { vitals: v });
    const { gaps, verdict, critical } = getDiagnosticPrescription(v);
    try {
        document.documentElement.style.setProperty('--hb-spectrum-color', v.spectrum.css);
    } catch (_) {}

    const meso = v.mesocycle || getMesocycleStatus();
    const ss = v.sleepSeal || getSleepSealStatus();
    const vitalsBtn = document.getElementById('hb-vitals-btn');
    if (vitalsBtn && vitalsBtn.classList) {
        vitalsBtn.classList.toggle('is-frozen', v.frozen || Boolean(meso.timersHidden));
    }
    _syncVitalsPfp(v);
    _renderSleepControls(v);
    _renderMortalityHud(v, forecast);
    _syncDocumentTitle(v, forecast);

    if (!_vitalsOpen) return;
    const clockEl = document.getElementById('hb-vitals-clock');
    const subEl = document.getElementById('hb-vitals-sub');
    const stageEl = document.getElementById('hb-vitals-stage');
    const gridEl = document.getElementById('hb-vitals-grid');
    const forecastEl = document.getElementById('hb-forecast-panel');
    const prescEl = document.getElementById('hb-prescription');

    if (meso.timersHidden) {
        if (clockEl) clockEl.textContent = meso.isDeload ? 'DELOAD WEEK' : 'SLEEP FREEZE';
        if (subEl) {
            if (meso.showResumeTomorrowNote) {
                subEl.textContent = 'FINAL DELOAD DAY (7/7) · LIVE FIRE RESUMES TOMORROW AT FULL HEALTH';
            } else if (meso.isDeload) {
                subEl.textContent = `DAY ${meso.dayInPhase} OF ${MESOCYCLE_DELOAD_DAYS} · 70% VOLUME · PERMADEATH OFF`;
            } else {
                subEl.textContent = 'FULL HEALTH READY · TIMERS RETURN WHEN SLEEP FREEZE ENDS';
            }
        }
        if (stageEl) {
            stageEl.textContent = meso.isDeload ? 'DELOAD RECOVERY' : 'SLEEP FREEZE';
            stageEl.style.color = '#7dd3fc';
            stageEl.style.borderColor = '#7dd3fc';
        }
        if (gridEl) gridEl.hidden = true;
        if (forecastEl) forecastEl.hidden = true;
    } else {
        if (gridEl) gridEl.hidden = false;
        if (forecastEl) forecastEl.hidden = false;
        const lockedSub = v.lockedPactHours > 0.05
            ? ` · +${v.lockedPactHours.toFixed(2)}h LOCKED (feed ${v.weakestSubject})`
            : '';
        const freezeLabel = v.freezeReason === 'pact'
            ? 'FROZEN IN PACT'
            : (v.freezeReason === 'sleep'
                ? (ss.active ? `SLEEP SEALED (${_formatCountdownShort(ss.remainingActiveMs)} LEFT)` : 'SLEEP FREEZE (00:00–08:00)')
                : (ss.mode === 'flex' ? '−1.0h / HR · FLEX 8H SEAL' : '−1.0h / HR · 00–08 SLEEP FREEZE'));
        const rateLabel = `RATE ×${v.circadian.multiplier.toFixed(2)} (${v.circadian.label})`;
        if (clockEl) clockEl.textContent = _formatCountdown(v.reservoirHours);
        if (subEl) subEl.textContent = `${v.reservoirHours.toFixed(2)}h / ${MAX_RESERVOIR_HOURS.toFixed(1)}h · ${freezeLabel} · ${rateLabel} · +${v.creditedHoursToday.toFixed(2)}h TODAY${lockedSub}`;
        if (stageEl) {
            stageEl.textContent = v.spectrum.name;
            stageEl.style.color = v.spectrum.css;
            stageEl.style.borderColor = v.spectrum.css;
        }

        if (gridEl) {
            const multPct = Math.round((v.pactMultiplier ?? (0.25 + 0.75 * (v.minP || 0))) * 100);
            gridEl.innerHTML = `
                <div class="hb-vital-box">
                    <div class="hb-vital-top"><span>SPEED</span><span class="hb-vital-val">${v.speed.toFixed(2)} / 1.00</span></div>
                    <div class="hb-vital-bar"><div class="hb-vital-bar-fill" style="width:${Math.round(v.speed * 100)}%"></div></div>
                    <div class="hb-vital-desc">18h reservoir life remaining (${Math.round(v.reservoirRatio * 100)}%). Decays toward 0.05 stutter.</div>
                </div>
                <div class="hb-vital-box">
                    <div class="hb-vital-top"><span>LUMINESCENCE</span><span class="hb-vital-val">${v.luminescence.toFixed(2)} / 1.00</span></div>
                    <div class="hb-vital-bar"><div class="hb-vital-bar-fill" style="width:${Math.round(v.luminescence * 100)}%"></div></div>
                    <div class="hb-vital-desc">3-subject balance (${Math.round(v.parity * 100)}% parity · ${multPct}% Pact pay). Full release at weakest subject floor.</div>
                </div>
                <div class="hb-vital-box">
                    <div class="hb-vital-top"><span>PERSISTENCE</span><span class="hb-vital-val">${v.persistence.toFixed(2)} / 1.00</span></div>
                    <div class="hb-vital-bar"><div class="hb-vital-bar-fill" style="width:${Math.round(v.persistence * 100)}%"></div></div>
                    <div class="hb-vital-desc">Deep Pact endurance + difficulty-weighted solves &amp; Vault dissections.</div>
                </div>
                <div class="hb-vital-box">
                    <div class="hb-vital-top"><span>SPREAD</span><span class="hb-vital-val">${v.spread.toFixed(2)} / 0.50</span></div>
                    <div class="hb-vital-bar"><div class="hb-vital-bar-fill" style="width:${Math.round((v.spread / 0.50) * 100)}%"></div></div>
                    <div class="hb-vital-desc">Aizawa volume (${v.spread.toFixed(2)} max 0.50). Collapses inward toward 0.00 as health dies.</div>
                </div>
            `;
        }
    }

    if (forecastEl && !meso.timersHidden) {
        const netSign = forecast.netDailyHours >= 0 ? '+' : '−';
        const netAbs = Math.abs(forecast.netDailyHours).toFixed(1);
        const sevCls = forecast.rawSeverity === 'deload'
            ? 'is-deload'
            : (forecast.rawSeverity === 'doomed'
                ? 'is-doomed'
                : (forecast.rawSeverity === 'danger' ? 'is-danger' : (forecast.rawSeverity === 'warn' ? 'is-warn' : '')));
        const scaleMax = Math.max(MAX_RESERVOIR_HOURS, forecast.reservoirHours, forecast.eodIfWindowCompleted, forecast.maxEodAbsolute, 18);
        const barPct = (h) => clamp(Math.round(((Number.isFinite(h) ? h : 0) / scaleMax) * 100), 0, 100);

        const gaugesHtml = SUBJECTS.map((s) => {
            const name = s === 'physics' ? 'PHYSICS' : (s === 'chemistry' ? 'CHEM' : 'MATHS');
            const done = forecast.windowDoneUnits[s] || 0;
            const target = forecast.windowTarget[s] || 0;
            const rem = forecast.windowRemUnits[s] || 0;
            const pct = forecast.windowPct[s] || 0;
            const isComplete = !forecast.circadian.isPreMorningWait && rem <= 0.05;
            const rightTxt = forecast.circadian.isPreMorningWait
                ? `05:00 (${target.toFixed(0)}u)`
                : (isComplete ? '✓ SECURED' : `−${rem.toFixed(1)}u (~${Math.ceil(rem)}Q)`);
            return `<div class="hb-fc-gauge${isComplete ? ' is-done' : ''}">
                <div class="hb-fc-gauge-top">
                    <span>${name}</span>
                    <span>${done.toFixed(1)}/${target.toFixed(0)}u</span>
                </div>
                <div class="hb-fc-gauge-track"><div class="hb-fc-gauge-fill" style="width:${pct}%"></div></div>
                <div class="hb-fc-gauge-sub">${rightTxt}</div>
            </div>`;
        }).join('');

        const qOnlyPct = barPct(forecast.maxEodQuestionsOnly);
        const missBarCls = forecast.paceWipesTonightIfMissed ? 'is-zero' : 'is-warn';
        const maxBarCls = forecast.noQuestionsCanSave ? 'is-zero' : 'is-max';

        forecastEl.innerHTML = `
            <div class="hb-fc-head">
                <div>
                    <div class="hb-fc-kicker">EXPECTED DEATH · ${_escapeHtml(forecast.paceBadge.toUpperCase())}</div>
                    <div class="hb-fc-death-row">
                        <span class="hb-fc-death ${sevCls}">${_escapeHtml(forecast.deathLabel)}</span>
                        <span class="hb-fc-rate-pill">${netSign}${netAbs}h/d</span>
                    </div>
                </div>
                <div class="hb-fc-meta">
                    <div>IF IDLE NOW: <b>${_escapeHtml(forecast.idleStamp)}</b></div>
                    <div>WINDOW: <b>×${forecast.circadian.multiplier.toFixed(2)} (${_escapeHtml(forecast.circadian.windowCountdown)})</b></div>
                </div>
            </div>
            <div class="hb-fc-chart-wrap">${_buildVitalsCurveSvg(forecast)}</div>
            <div class="hb-fc-legend">
                <span><i class="hb-fc-dot is-done"></i>Finish window</span>
                <span><i class="hb-fc-dot is-miss"></i>Miss (${_escapeHtml(forecast.paceBadge)})</span>
                <span><i class="hb-fc-dot is-max"></i>Hard max</span>
                <span><i class="hb-fc-dot is-zero"></i>0h Wipe</span>
            </div>
            <div class="hb-fc-gauges">${gaugesHtml}</div>
            <div class="hb-fc-eod-bars">
                <div class="hb-fc-eod-row">
                    <span class="hb-fc-eod-lbl">IF WINDOW DONE</span>
                    <div class="hb-fc-eod-track"><div class="hb-fc-eod-fill is-done" style="width:${barPct(forecast.eodIfWindowCompleted)}%"></div></div>
                    <span class="hb-fc-eod-val">${forecast.eodIfWindowCompleted.toFixed(1)}h</span>
                </div>
                <div class="hb-fc-eod-row">
                    <span class="hb-fc-eod-lbl">IF MISSED (PACE)</span>
                    <div class="hb-fc-eod-track"><div class="hb-fc-eod-fill ${missBarCls}" style="width:${barPct(forecast.eodIfMissedPace)}%"></div></div>
                    <span class="hb-fc-eod-val ${forecast.paceWipesTonightIfMissed ? 'is-zero' : ''}">${forecast.eodIfMissedPace.toFixed(1)}h · ${_escapeHtml(forecast.missedStamp)}</span>
                </div>
                <div class="hb-fc-eod-row">
                    <span class="hb-fc-eod-lbl">HARD MAX IF MISSED</span>
                    <div class="hb-fc-eod-track">
                        <div class="hb-fc-eod-fill ${maxBarCls}" style="width:${barPct(forecast.maxEodAbsolute)}%"></div>
                        <span class="hb-fc-qtick" style="left:${qOnlyPct}%" title="Questions-only max: ${forecast.maxEodQuestionsOnly.toFixed(1)}h"></span>
                    </div>
                    <span class="hb-fc-eod-val ${forecast.noQuestionsCanSave ? 'is-zero' : ''}">${forecast.maxEodAbsolute.toFixed(1)}h (Q:${forecast.maxEodQuestionsOnly.toFixed(1)}h)</span>
                </div>
            </div>
            <div class="hb-forecast-disclaimer ${sevCls}">${_escapeHtml(forecast.vitalsVerdict)}</div>
        `;
    }

    if (prescEl) {
        const SUBJ_META = {
            physics: { name: 'PHYSICS', short: 'PHYS' },
            chemistry: { name: 'CHEMISTRY', short: 'CHEM' },
            maths: { name: 'MATHS', short: 'MATH' },
        };
        const L = v.leash || {
            epoch: 1,
            dayInEpoch: 1,
            epochDays: LEASH_EPOCH_DAYS,
            pendingCount: 0,
            floors: { physics: DAILY_UNIT_TARGET, chemistry: DAILY_UNIT_TARGET, maths: DAILY_UNIT_TARGET },
            hoursPerUnit: { physics: HOURS_PER_UNIT, chemistry: HOURS_PER_UNIT, maths: HOURS_PER_UNIT },
            trailingAvgs: null,
            projectedFloors: { physics: DAILY_UNIT_TARGET, chemistry: DAILY_UNIT_TARGET, maths: DAILY_UNIT_TARGET },
            lastCalibration: null,
        };
        const pct = (val, tgt) => clamp(Math.round((val / tgt) * 100), 0, 100);
        const cls = (val, tgt) => val >= tgt ? 'is-complete' : (val < tgt * 0.4 ? 'is-lagging' : '');
        const lockedRow = (!meso.timersHidden && v.lockedPactHours > 0.05)
            ? `<div class="hb-presc-locked">+${v.lockedPactHours.toFixed(2)}h LOCKED — feed ${v.weakestSubject} to release</div>`
            : '';
        const subjRowsHtml = SUBJECTS.map(s => {
            const val = v.units[s];
            const tgt = L.floors[s];
            const gap = gaps[s];
            return `
                <div class="hb-presc-row">
                    <span class="hb-presc-lbl">${SUBJ_META[s].name}</span>
                    <div class="hb-presc-track"><div class="hb-presc-fill ${cls(val, tgt)}" style="width:${pct(val, tgt)}%"></div></div>
                    <span class="hb-presc-num">${val.toFixed(1)} / ${tgt.toFixed(1)}u${gap > 0 ? ` (−${gap.toFixed(1)})` : ' ✓'}</span>
                </div>`;
        }).join('');
        const leashCellsHtml = SUBJECTS.map(s => {
            const fl = L.floors[s];
            const hpu = L.hoursPerUnit[s];
            const avg = L.trailingAvgs ? L.trailingAvgs[s] : null;
            const proj = L.projectedFloors ? L.projectedFloors[s] : fl;
            const tightenedCls = fl > LEASH_MIN_FLOOR ? ' is-tightened' : '';
            let trendHtml = `<div class="hb-leash-trend">CALIBRATING (${L.dayInEpoch}/${L.epochDays})</div>`;
            if (avg !== null && avg !== undefined) {
                trendHtml = proj > fl
                    ? `<div class="hb-leash-trend is-rising">AVG ${avg.toFixed(1)}u → ↑ ${proj.toFixed(1)}u</div>`
                    : `<div class="hb-leash-trend">AVG ${avg.toFixed(1)}u → HOLD</div>`;
            }
            const yieldLine = meso.timersHidden
                ? '70% DELOAD TARGET'
                : `${hpu.toFixed(2)}h / u · +${SUBJECT_TARGET_HOURS.toFixed(1)}h floor`;
            return `
                <div class="hb-leash-cell${tightenedCls}">
                    <div class="hb-leash-top">
                        <span class="hb-leash-subj">${SUBJ_META[s].short}</span>
                        <span class="hb-leash-floor">${fl.toFixed(1)}u</span>
                    </div>
                    <div class="hb-leash-yield">${yieldLine}</div>
                    ${trendHtml}
                </div>`;
        }).join('');
        const cal = L.lastCalibration;
        const calLogHtml = (cal && Array.isArray(cal.tightened) && cal.tightened.length > 0)
            ? `<div class="hb-leash-log">EPOCH ${String(cal.epoch).padStart(2, '0')} TIGHTENED: ${cal.tightened.map(s => `${SUBJ_META[s].short} +${(cal.nextFloors[s] - cal.prevFloors[s]).toFixed(1)}u`).join(' · ')}</div>`
            : '';
        const bonus5hStatus = getBonus5hStatus();
        const intStatus = getIntegrityStatus();
        const pactTargetMins = (L && L.pactTargetMins) || DAILY_PACT_TARGET_MINS;
        const prescKey = `${verdict}|${critical}|${v.units.physics}|${v.units.chemistry}|${v.units.maths}|${Math.round(v.pactMins)}|${meso.timersHidden ? 0 : v.lockedPactHours}|${L.epoch}|${L.dayInEpoch}|${bonus5hStatus.redeemed}|${intStatus.redeemed}|${meso.dayInCycle}|${meso.cycleNumber}|${Boolean(meso.timersHidden)}|${Boolean(meso.showSleepControl)}|${Boolean(meso.showResumeTomorrowNote)}|${Boolean(ss.waitingForTonightRollover)}|${ss.mode}|${ss.active}|${ss.usedTonight}|${ss.canSeal}`;
        if (_lastPrescKey !== prescKey) {
            _lastPrescKey = prescKey;
            const mesoWeeksHtml = [1, 2, 3, 4].map((wk) => {
                const isDeloadWk = wk === 4;
                const isCurr = meso.weekInCycle === wk;
                const isPast = meso.weekInCycle > wk;
                const lbl = isDeloadWk ? 'W4 DELOAD 70%' : `W${wk} LIVE`;
                return `<div class="hb-meso-wk${isDeloadWk ? ' is-deload' : ''}${isCurr ? ' is-current' : ''}${isPast ? ' is-past' : ''}">${lbl}</div>`;
            }).join('');
            const mesoBadge = meso.showResumeTomorrowNote
                ? 'RESUMES TOMORROW · FULL HEALTH'
                : (meso.isDeload ? 'PERMADEATH OFF · 70% VOL' : `LIVE FIRE · ${meso.daysUntilPhaseChange}D TO DELOAD`);
            const mesoTitle = meso.isDeload
                ? `3:1 MESOCYCLE // DELOAD DAY ${meso.dayInPhase}/${MESOCYCLE_DELOAD_DAYS}`
                : `3:1 MESOCYCLE // CYCLE ${String(meso.cycleNumber).padStart(2, '0')} · DAY ${meso.dayInCycle}/${MESOCYCLE_LENGTH_DAYS}`;
            const mesoHtml = `
                <div class="hb-meso-panel">
                    <div class="hb-meso-head">
                        <span class="hb-presc-title">${mesoTitle}</span>
                        <span class="hb-leash-badge">${mesoBadge}</span>
                    </div>
                    <div class="hb-meso-bar">${mesoWeeksHtml}</div>
                </div>
            `;
            const sleepVitalsSub = ss.waitingForTonightRollover
                ? "Tonight's seal opens 16:00 · Live Fire tomorrow"
                : (ss.active
                    ? (meso.timersHidden ? 'Sleep Seal active · Live Fire begins when sleep ends' : `Sealed (${_formatCountdownShort(ss.remainingActiveMs)} left)`)
                    : (ss.usedTonight ? 'Used tonight · next opens 16:00' : (ss.canSeal ? `${(ss.availableMs / 3600000).toFixed(1)}h ready tonight` : '00–08 budget used tonight')));
            const sleepRowHtml = meso.showSleepControl ? `
                <div class="hb-sleep-card">
                    <div>
                        <div class="hb-presc-title">SLEEP SEAL // ${ss.mode === 'flex' ? 'FLEX 8H SEAL' : 'AUTO 00–08'}</div>
                        <div class="hb-int-sub">${sleepVitalsSub}</div>
                    </div>
                    <div class="hb-integrity-banner-btns">
                        <button type="button" class="hb-int-btn" id="hb-vitals-sleep-mode-btn">${ss.mode === 'flex' ? 'SWITCH AUTO' : 'USE FLEX 8H'}</button>
                        ${ss.active
                            ? '<button type="button" class="hb-int-btn is-primary" id="hb-vitals-sleep-wake-btn">WAKE EARLY</button>'
                            : `<button type="button" class="hb-int-btn is-primary" id="hb-vitals-sleep-seal-btn" ${ss.canSeal ? '' : 'disabled'}>${ss.waitingForTonightRollover ? 'OPENS 16:00' : 'SEAL 8H'}</button>`}
                    </div>
                </div>
            ` : '';
            const bonus5hHtml = bonus5hStatus.redeemed
                ? `<div class="hb-integrity-card is-claimed">
                        <span class="hb-presc-title">BONUS TOKEN // +${GRANT_5H_BONUS_HOURS.toFixed(1)}H CLAIMED ✓</span>
                   </div>`
                : `<div class="hb-integrity-card">
                        <div>
                            <div class="hb-presc-title">BONUS TOKEN // +${GRANT_5H_BONUS_HOURS.toFixed(1)}H READY</div>
                            <div class="hb-int-sub">One-time +5.0h reservoir boost for all users.</div>
                        </div>
                        <div class="hb-integrity-banner-btns">
                            <button type="button" class="hb-int-btn is-primary" id="hb-vitals-b5h-claim-btn">CLAIM +${GRANT_5H_BONUS_HOURS.toFixed(1)}H</button>
                        </div>
                   </div>`;
            const intHtml = intStatus.redeemed
                ? `<div class="hb-integrity-card is-claimed">
                        <span class="hb-presc-title">INTEGRITY ENGINE // ACTIVE · EXISTING HOURS PRESERVED</span>
                        <button type="button" class="hb-int-btn" id="hb-vitals-rules-btn">VIEW RULES</button>
                   </div>`
                : `<div class="hb-integrity-card">
                        <div>
                            <div class="hb-presc-title">TRANSITION TOKEN // +${INTEGRITY_BONUS_HOURS.toFixed(1)}H READY</div>
                            <div class="hb-int-sub">One-time +1.0h bonus for existing students. Existing hours untouched.</div>
                        </div>
                        <div class="hb-integrity-banner-btns">
                            <button type="button" class="hb-int-btn is-primary" id="hb-vitals-claim-btn">CLAIM +1.0H</button>
                            <button type="button" class="hb-int-btn" id="hb-vitals-rules-btn">RULES</button>
                        </div>
                   </div>`;

            const stdTitle = meso.timersHidden
                ? 'DELOAD VOLUME TARGETS (70% · PERMADEATH OFF)'
                : 'DAILY RECHARGE STANDARD (+13.0H BASE · +16.4H OVERFLOW · SLEEP SEAL)';
            prescEl.innerHTML = `
                <div class="hb-presc-title">${stdTitle}</div>
                <div class="hb-presc-rows">
                    ${subjRowsHtml}
                    <div class="hb-presc-row">
                        <span class="hb-presc-lbl">DEEP PACT</span>
                        <div class="hb-presc-track"><div class="hb-presc-fill ${cls(v.pactMins, pactTargetMins)}" style="width:${pct(v.pactMins, pactTargetMins)}%"></div></div>
                        <span class="hb-presc-num">${Math.round(v.pactMins)} / ${pactTargetMins}m${gaps.pactMins > 0 ? ` (−${gaps.pactMins}m)` : ' ✓'}</span>
                    </div>
                    ${lockedRow}
                </div>
                <div class="hb-presc-verdict ${critical ? 'is-critical' : ''}">${verdict}</div>
                ${mesoHtml}
                ${sleepRowHtml}
                <div class="hb-leash-panel">
                    <div class="hb-leash-head">
                        <span class="hb-presc-title">7-DAY LEASH // EPOCH ${String(L.epoch).padStart(2, '0')} · DAY ${L.dayInEpoch}/${L.epochDays}</span>
                        <span class="hb-leash-badge">${meso.isDeload ? 'PAUSED IN DELOAD' : 'ONE-WAY RATCHET'}</span>
                    </div>
                    <div class="hb-leash-grid">${leashCellsHtml}</div>
                    ${calLogHtml}
                </div>
                ${bonus5hHtml}
                ${intHtml}
            `;
            document.getElementById('hb-vitals-sleep-mode-btn')?.addEventListener('click', () => {
                setSleepMode(ss.mode === 'flex' ? 'auto' : 'flex');
            });
            document.getElementById('hb-vitals-sleep-seal-btn')?.addEventListener('click', () => {
                const r = activateSleepSeal();
                if (r && r.sealed && typeof window.__jmaxAppToast === 'function') {
                    window.__jmaxAppToast(`☾ Sleep sealed for ${r.durationHours.toFixed(1)}h.`);
                }
            });
            document.getElementById('hb-vitals-sleep-wake-btn')?.addEventListener('click', () => {
                const r = wakeFromSleepSeal();
                if (r && r.woke && typeof window.__jmaxAppToast === 'function') {
                    window.__jmaxAppToast(`☀ Woke from Sleep Seal (${r.sleptHours.toFixed(2)}h frozen).`);
                }
            });
            document.getElementById('hb-vitals-b5h-claim-btn')?.addEventListener('click', () => {
                const r = redeemBonus5hToken();
                if (r && r.redeemed && typeof window.__jmaxAppToast === 'function') {
                    window.__jmaxAppToast(`⚡ +${GRANT_5H_BONUS_HOURS.toFixed(1)}h bonus token added (${r.reservoirHours.toFixed(2)}h).`);
                }
            });
            document.getElementById('hb-vitals-claim-btn')?.addEventListener('click', () => {
                const r = redeemIntegrityToken();
                if (r && r.redeemed && typeof window.__jmaxAppToast === 'function') {
                    window.__jmaxAppToast(`⚡ +${INTEGRITY_BONUS_HOURS.toFixed(1)}h transition token added (${r.reservoirHours.toFixed(2)}h).`);
                }
            });
            document.getElementById('hb-vitals-rules-btn')?.addEventListener('click', () => {
                openIntegrityBriefing();
            });
        }
    }
}

export function getIntegrityStatus() {
    return {
        redeemed: Boolean(_hb && _hb.integrityTokenRedeemed),
        redeemedAt: (_hb && _hb.integrityTokenRedeemedAt) || null,
        noticeSeen: Boolean(_hb && _hb.integrityNoticeSeen),
        bonusHours: INTEGRITY_BONUS_HOURS,
    };
}

export function getBonus5hStatus() {
    return {
        redeemed: Boolean(_hb && _hb.bonus5hTokenRedeemed),
        redeemedAt: (_hb && _hb.bonus5hTokenRedeemedAt) || null,
        noticeSeen: Boolean(_hb && _hb.bonus5hNoticeSeen),
        bonusHours: GRANT_5H_BONUS_HOURS,
    };
}

export function dismissBonus5hNotice() {
    if (!_hb.bonus5hNoticeSeen) {
        _hb.bonus5hNoticeSeen = true;
        _saveState();
    }
    _syncIntegrityBannerVisibility();
    _refreshHudAndVitals();
    return true;
}

export function redeemBonus5hToken() {
    tickClock();
    if (_hb.flatlined || _hb.reservoirHours <= 0) {
        return { redeemed: false, reason: 'flatlined', hoursAdded: 0, reservoirHours: _hb.reservoirHours || 0 };
    }
    if (_hb.bonus5hTokenRedeemed) {
        return { redeemed: false, reason: 'already-redeemed', hoursAdded: 0, reservoirHours: _hb.reservoirHours };
    }
    const prev = _hb.reservoirHours;
    _hb.reservoirHours = Math.min(LEGACY_MAX_RESERVOIR_HOURS, round3(prev + GRANT_5H_BONUS_HOURS));
    const added = round3(_hb.reservoirHours - prev);
    _hb.bonus5hTokenRedeemed = true;
    _hb.bonus5hTokenRedeemedAt = Date.now();
    _hb.bonus5hNoticeSeen = true;
    _invalidatePaceProfileCache();
    _pulseBoost = 1.0;
    _pendingShockwave = true;
    try { HeartbeatAudio.playChamberLoad(); } catch (_) {}
    _saveState();
    _syncIntegrityBannerVisibility();
    _refreshHudAndVitals();
    return { redeemed: true, hoursAdded: added, reservoirHours: _hb.reservoirHours };
}

function _syncIntegrityBannerVisibility() {
    if (typeof document === 'undefined') return;
    const bonusBanner = document.getElementById('heartbeat-bonus5h-banner');
    const showBonus5h = Boolean(
        _hb &&
        !_hb.flatlined &&
        _hb.reservoirHours > 0 &&
        !_hb.bonus5hTokenRedeemed &&
        !_hb.bonus5hNoticeSeen
    );
    if (bonusBanner) bonusBanner.hidden = !showBonus5h;

    const banner = document.getElementById('heartbeat-integrity-banner');
    if (!banner) return;
    const show = Boolean(
        !showBonus5h &&
        _hadPersistedRecordOnBoot &&
        _hb &&
        !_hb.flatlined &&
        _hb.reservoirHours > 0 &&
        !_hb.integrityTokenRedeemed &&
        !_hb.integrityNoticeSeen
    );
    banner.hidden = !show;
}

export function openIntegrityBriefing() {
    _ensureDomContainers();
    const ov = document.getElementById('heartbeat-integrity-overlay');
    const claimBtn = document.getElementById('hb-int-claim-btn');
    const saveBtn = document.getElementById('hb-int-save-btn');
    const redeemed = Boolean(_hb && _hb.integrityTokenRedeemed);
    if (claimBtn) {
        claimBtn.disabled = redeemed || Boolean(_hb.flatlined) || (_hb.reservoirHours <= 0);
        claimBtn.textContent = redeemed ? 'TOKEN ALREADY CLAIMED ✓' : `CLAIM +${INTEGRITY_BONUS_HOURS.toFixed(1)}H TRANSITION TOKEN`;
    }
    if (saveBtn) {
        saveBtn.textContent = redeemed ? 'CLOSE' : 'SAVE TOKEN IN VITALS';
    }
    if (ov) ov.hidden = false;
}

export function closeIntegrityBriefing() {
    if (typeof document === 'undefined') return;
    const ov = document.getElementById('heartbeat-integrity-overlay');
    if (ov) ov.hidden = true;
}

export function dismissIntegrityNotice() {
    if (!_hb.integrityNoticeSeen) {
        _hb.integrityNoticeSeen = true;
        _saveState();
    }
    _syncIntegrityBannerVisibility();
    _refreshHudAndVitals();
    return true;
}

export function redeemIntegrityToken() {
    tickClock();
    if (_hb.flatlined || _hb.reservoirHours <= 0) {
        return { redeemed: false, reason: 'flatlined', hoursAdded: 0, reservoirHours: _hb.reservoirHours || 0 };
    }
    if (_hb.integrityTokenRedeemed) {
        return { redeemed: false, reason: 'already-redeemed', hoursAdded: 0, reservoirHours: _hb.reservoirHours };
    }
    const prev = _hb.reservoirHours;
    _hb.reservoirHours = Math.min(LEGACY_MAX_RESERVOIR_HOURS, round3(prev + INTEGRITY_BONUS_HOURS));
    const added = round3(_hb.reservoirHours - prev);
    _hb.integrityTokenRedeemed = true;
    _hb.integrityTokenRedeemedAt = Date.now();
    _hb.integrityNoticeSeen = true;
    _pulseBoost = 1.0;
    _pendingShockwave = true;
    try { HeartbeatAudio.playChamberLoad(); } catch (_) {}
    _saveState();
    closeIntegrityBriefing();
    _syncIntegrityBannerVisibility();
    _refreshHudAndVitals();
    return { redeemed: true, hoursAdded: added, reservoirHours: _hb.reservoirHours };
}

function _refreshHudAndVitals() {
    _renderVitals();
}

export function openVitals() {
    closeNavMenu();
    closeSleepMenu();
    if (_chronicleOpen) closeChronicle({ silent: true });
    _ensureDomContainers();
    _vitalsOpen = true;
    const overlay = document.getElementById('heartbeat-vitals-overlay');
    if (overlay) overlay.hidden = false;
    _renderVitals();
}

export async function getChronicleData() {
    let dailyHistory = [];
    try {
        dailyHistory = await getDailyHistory();
    } catch (_) {
        dailyHistory = (typeof window !== 'undefined' && Array.isArray(window._dailyHistoryCache))
            ? window._dailyHistoryCache
            : [];
    }
    return buildChronicleTimeline({
        dailyHistory,
        hbState: _hb,
        questionBank: (AppState && Array.isArray(AppState.questionBank)) ? AppState.questionBank : [],
        mocks: (AppState && Array.isArray(AppState.mocks)) ? AppState.mocks : [],
        liveSolved: solved,
        liveStudySecs: studySecs,
        todayKey: _safeTodayKey(),
    });
}

export async function openChronicle(opts = {}) {
    if (_flatlineActive || _chronicleOpen) return false;
    closeVitals();
    closeNavMenu();
    _ensureDomContainers();
    _chronicleOpen = true;
    if (_voidEngine && typeof _voidEngine.setChronicleOpen === 'function') {
        _voidEngine.setChronicleOpen(true);
    }
    try { HeartbeatAudio.playChronicleOpen(); } catch (_) {}
    try { if (window.FX?.haptic) window.FX.haptic([12, 26, 18]); } catch (_) {}

    const timeline = await getChronicleData();
    if (!_chronicleOpen) return false;

    await ProgressChronicle.open(timeline, {
        onClose: () => {
            _chronicleOpen = false;
            if (_voidEngine && typeof _voidEngine.setChronicleOpen === 'function') {
                _voidEngine.setChronicleOpen(false);
            }
            try { HeartbeatAudio.playChronicleClose(); } catch (_) {}
        },
        onClickSfx: () => {
            try { HeartbeatAudio.playClick(); } catch (_) {}
        },
        onDayTick: (norm, intensity) => {
            try { HeartbeatAudio.playChronicleDayTick(norm, intensity); } catch (_) {}
        },
    });
    return true;
}

export function closeChronicle(opts = {}) {
    if (!_chronicleOpen && !(ProgressChronicle && ProgressChronicle.isOpen)) return;
    _chronicleOpen = false;
    if (_voidEngine && typeof _voidEngine.setChronicleOpen === 'function') {
        _voidEngine.setChronicleOpen(false);
    }
    ProgressChronicle.close({ silent: true });
    if (!opts.silent) {
        try { HeartbeatAudio.playChronicleClose(); } catch (_) {}
    }
}

export function isChronicleOpen() {
    return Boolean(_chronicleOpen);
}

export function closeVitals() {
    _vitalsOpen = false;
    const overlay = document.getElementById('heartbeat-vitals-overlay');
    if (overlay) overlay.hidden = true;
}

export function toggleNavMenu() {
    _ensureDomContainers();
    closeSleepMenu();
    _navMenuOpen = !_navMenuOpen;
    const menu = document.getElementById('heartbeat-nav-menu');
    if (menu) menu.hidden = !_navMenuOpen;
}

export function closeNavMenu() {
    _navMenuOpen = false;
    const menu = document.getElementById('heartbeat-nav-menu');
    if (menu) menu.hidden = true;
}

export function toggleSleepMenu() {
    _ensureDomContainers();
    closeNavMenu();
    _sleepMenuOpen = !_sleepMenuOpen;
    const pop = document.getElementById('heartbeat-sleep-popover');
    if (pop) pop.hidden = !_sleepMenuOpen;
    if (_sleepMenuOpen) _renderSleepControls(getVitals());
}

export function closeSleepMenu() {
    _sleepMenuOpen = false;
    const pop = document.getElementById('heartbeat-sleep-popover');
    if (pop) pop.hidden = true;
}

function _startBootIntro() {
    if (typeof document === 'undefined') return;
    const voidEl = document.getElementById('heartbeat-void');
    if (!voidEl) return;
    _bootStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    _pendingShockwave = true;
    voidEl.classList.remove('hb-ready');
    voidEl.classList.add('hb-booting');
    if (_bootTimer) clearTimeout(_bootTimer);
    _bootTimer = setTimeout(() => {
        voidEl.classList.remove('hb-booting');
        voidEl.classList.add('hb-ready');
    }, BOOT_TOTAL_MS);
}

async function _enterFlatlineSequence(checkNowMs = Date.now(), opts = {}) {
    if (_flatlineActive) return _flatlinePromise;
    if (!(opts && opts.bypassDeloadGuard) && getMesocycleStatus(checkNowMs).isDeload) return false;
    if (_hbStorageDegraded || isDegradedBoot()) {
        console.warn('[heartbeat] Storage degraded — flatline wipe aborted.');
        return false;
    }
    _flatlineActive = true;
    _flatlineWipeDone = false;

    // Pre-wipe verification: re-read localStorage & IDB BEFORE wiping so a stale
    // background tab can never trigger a false wipe when another tab is alive.
    try {
        const { lsRaw, idbRaw, idbFailed } = await _readPersistedHeartbeat();
        if (idbFailed || isDegradedBoot()) {
            _hbStorageDegraded = true;
            _flatlineActive = false;
            console.warn('[heartbeat] Pre-wipe IDB read failed — aborting wipe to protect data.');
            return false;
        }
        const persistedRaw = (lsRaw && idbRaw)
            ? _mergeHeartbeatRecords(lsRaw, idbRaw, checkNowMs)
            : (idbRaw || lsRaw);
        if (persistedRaw) {
            const p = _normalizeLoadedState(persistedRaw, checkNowMs);
            if (!p.flatlined && p.reservoirHours > 0) {
                const eff = Math.max(checkNowMs, p.highWaterMark, p.lastTickAt);
                const elapsed = computeDrainableMs(p.lastTickAt, eff) / 3600000;
                const remaining = p.reservoirHours - elapsed;
                if (remaining > 0.001) {
                    _hb = { ...p, reservoirHours: clamp(remaining, 0, LEGACY_MAX_RESERVOIR_HOURS), lastTickAt: eff, highWaterMark: eff, flatlined: false };
                    _flatlineActive = false;
                    _saveState({ silentBroadcast: true });
                    _refreshHudAndVitals();
                    return false;
                }
            }
        }
    } catch (err) {
        console.warn('[heartbeat] Pre-wipe check fault — aborting wipe to protect data:', err);
        _flatlineActive = false;
        return false;
    }

    _flatlineStartedAt = Date.now();
    _hb.flatlined = true;
    _hb.reservoirHours = 0;
    try { HeartbeatAudio.playFlatlineDrop(); } catch (_) {}
    _saveState();

    if (typeof document !== 'undefined') {
        _ensureDomContainers();
        closeVitals();
        closeNavMenu();
        closeChronicle({ silent: true });
        const fl = document.getElementById('heartbeat-flatline-overlay');
        const msg = document.getElementById('hb-flatline-msg');
        const btn = document.getElementById('hb-flatline-reset-btn');
        if (fl) fl.hidden = false;
        if (msg) msg.textContent = '18.0h reservoir exhausted. Scorched-earth termination in progress — all local databases, question bank, Vault, Mocks, history & checkpoints are being wiped.';
        if (btn) { btn.disabled = true; btn.textContent = 'TERMINATING DATA...'; }
    }

    try {
        await wipeAllAppData();
        // Re-persist ONLY the flatline flag so refreshing mid-death screen cannot dodge the wipe.
        _hb = {
            ..._freshHeartbeatState(Date.now(), { startInLiveFire: true }),
            reservoirHours: 0,
            flatlined: true,
        };
        _saveState();
        try { if (typeof indexedDB !== 'undefined') await idbSet(STORAGE_KEY, _hb); } catch (_) {}
    } catch (err) {
        console.error('[heartbeat] wipe fault:', err);
    }

    _flatlineWipeDone = true;
    if (typeof document !== 'undefined') {
        const msg = document.getElementById('hb-flatline-msg');
        const btn = document.getElementById('hb-flatline-reset-btn');
        if (msg) msg.textContent = 'ALL DATA TERMINATED. Pre-wipe backups and cloud snapshots are permanently locked out.';
        if (btn) { btn.disabled = false; btn.textContent = 'BEGIN FROM ZERO'; }
    }
    return true;
}

export async function resetFromFlatline() {
    if (!_flatlineWipeDone && _flatlineActive) return;
    const now = Date.now();
    const prevSeeded = Number(_hb && _hb.seededAt) || 0;
    const prevSleepMode = (_hb && _hb.sleep && _hb.sleep.mode === 'flex') ? 'flex' : 'auto';
    _flatlineActive = false;
    _flatlineWipeDone = false;
    _flatlinePromise = null;
    _hb = _freshHeartbeatState(now, { startInLiveFire: true });
    _hb.sleep.mode = prevSleepMode;
    _hb.sleep.flexSinceNight = prevSleepMode === 'flex' ? _sleepNightKey(now) : null;
    _invalidatePaceProfileCache();
    // Guarantee strictly newer life epoch (>500ms) so an immediate reload can never merge back into the dead flatline record.
    _hb.seededAt = Math.max(now, prevSeeded + 1000);
    _hb.integrityTokenRedeemed = true;
    _hb.integrityNoticeSeen = true;
    _hb.bonus5hTokenRedeemed = true;
    _hb.bonus5hNoticeSeen = true;
    _hadPersistedRecordOnBoot = false;
    _saveState();
    try { if (typeof indexedDB !== 'undefined') await idbSet(STORAGE_KEY, _hb); } catch (_) {}

    if (typeof document !== 'undefined') {
        const fl = document.getElementById('heartbeat-flatline-overlay');
        if (fl) fl.hidden = true;
    }
    try {
        if (typeof window.updateUI === 'function') await window.updateUI();
        if (typeof window.renderErrorMatrixFromBank === 'function') window.renderErrorMatrixFromBank();
    } catch (_) {}
    _startBootIntro();
    _refreshHudAndVitals();
}

export function getActiveVibe() {
    try {
        if (HeartbeatAudio && typeof HeartbeatAudio.getVibe === 'function') {
            return HeartbeatAudio.getVibe() || 'aperture';
        }
    } catch (_) {}
    if (typeof document !== 'undefined') {
        const dialEl = document.getElementById('hb-dial');
        if (dialEl && dialEl.dataset && dialEl.dataset.vibe) return dialEl.dataset.vibe;
    }
    return 'aperture';
}

export function isChaptersPortalOpen() {
    return Boolean(_chaptersPortalOpen);
}

export function enterChaptersPortal({ instant = false } = {}) {
    closeVitals();
    closeNavMenu();
    if (_chronicleOpen) closeChronicle({ silent: true });
    if (_chaptersPauseTimer) { clearTimeout(_chaptersPauseTimer); _chaptersPauseTimer = null; }
    _chaptersPortalOpen = true;
    _chaptersPortalSettled = Boolean(instant);
    if (typeof document !== 'undefined') {
        const voidEl = document.getElementById('heartbeat-void');
        if (voidEl && voidEl.classList) {
            if (instant) {
                voidEl.classList.add('hb-portal-instant');
            } else {
                voidEl.classList.remove('hb-portal-instant');
            }
            voidEl.classList.add('hb-portal-chapters');
            if (instant) {
                // Keep class crisp without transition flash when arriving from Question List
                void voidEl.offsetWidth;
                requestAnimationFrame(() => voidEl.classList.remove('hb-portal-instant'));
            }
        }
    }
    if (_voidEngine && typeof _voidEngine.setChaptersOpen === 'function') {
        _voidEngine.setChaptersOpen(true, { instant });
    }
    syncVoidState();
    if (!instant && typeof setTimeout === 'function') {
        _chaptersPauseTimer = setTimeout(() => {
            _chaptersPauseTimer = null;
            if (_chaptersPortalOpen) {
                _chaptersPortalSettled = true;
                syncVoidState();
            }
        }, 460);
    }
}

export function exitChaptersPortal({ instant = false } = {}) {
    if (_chaptersPauseTimer) { clearTimeout(_chaptersPauseTimer); _chaptersPauseTimer = null; }
    _chaptersPortalOpen = false;
    _chaptersPortalSettled = false;
    if (typeof document !== 'undefined') {
        const voidEl = document.getElementById('heartbeat-void');
        if (voidEl && voidEl.classList) {
            if (instant) voidEl.classList.add('hb-portal-instant');
            else voidEl.classList.remove('hb-portal-instant');
            voidEl.classList.remove('hb-portal-chapters');
            if (instant) {
                void voidEl.offsetWidth;
                requestAnimationFrame(() => voidEl.classList.remove('hb-portal-instant'));
            }
        }
    }
    if (_voidEngine && typeof _voidEngine.setChaptersOpen === 'function') {
        _voidEngine.setChaptersOpen(false, { instant });
    }
    syncVoidState();
}

export function syncVoidState() {
    if (typeof document === 'undefined' || !document.body) return;
    const practiceView = document.getElementById('view-practice');
    const subjectView = document.getElementById('practice-subject-view');
    const chaptersView = document.getElementById('practice-chapters-view');
    const practiceActive = !!(practiceView && practiceView.classList && practiceView.classList.contains('active'));
    const isVoidActive = !!(
        practiceActive &&
        subjectView && subjectView.classList && subjectView.classList.contains('active')
    );
    const isChaptersVoid = !!(
        practiceActive &&
        chaptersView && chaptersView.classList && chaptersView.classList.contains('active')
    );

    if (!isChaptersVoid && _chaptersPortalOpen) {
        if (_chaptersPauseTimer) { clearTimeout(_chaptersPauseTimer); _chaptersPauseTimer = null; }
        _chaptersPortalOpen = false;
        _chaptersPortalSettled = false;
        const voidEl = document.getElementById('heartbeat-void');
        if (voidEl && voidEl.classList) voidEl.classList.remove('hb-portal-chapters');
        if (_voidEngine && typeof _voidEngine.setChaptersOpen === 'function') {
            _voidEngine.setChaptersOpen(false, { instant: !isVoidActive });
        }
    }

    document.body.classList.toggle('hb-void-active', isVoidActive);
    document.body.classList.toggle('hb-chapters-void', isChaptersVoid);
    // Keep WebGL live on Home Void and briefly during the 440ms compass zoom-in,
    // then pause completely once settled inside pure-black Chapters Void (0 GPU cost).
    const activeChaptersZoom = isChaptersVoid && _chaptersPortalOpen && !_chaptersPortalSettled;
    _renderingPaused = !(isVoidActive || activeChaptersZoom);
    if (!isVoidActive && _chronicleOpen) {
        closeChronicle({ silent: true });
    }
    if (isVoidActive || activeChaptersZoom) {
        closeNavMenu();
        if (_voidEngine) _voidEngine.resize();
    }
}

export function returnToVoid() {
    closeVitals();
    closeNavMenu();
    closeChronicle({ silent: true });
    const wasChapters = _chaptersPortalOpen || (typeof document !== 'undefined' && document.body && document.body.classList.contains('hb-chapters-void'));
    if (typeof window.switchTab === 'function') window.switchTab('practice', null);
    if (typeof window.goToSubjects === 'function') window.goToSubjects();
    if (wasChapters) exitChaptersPortal({ instant: false });
    else syncVoidState();
}

export function openPactFromVoid() {
    closeNavMenu();
    let subj = (AppState && AppState.currentSubject) || 'physics';
    let availChapters = [];
    try {
        if (typeof window.__getLockinScopeCatalog === 'function') {
            const cat = window.__getLockinScopeCatalog('flow');
            if (cat) {
                if (!(cat[subj] && cat[subj].totalEligible > 0)) {
                    const alt = SUBJECTS.find(s => cat[s] && cat[s].totalEligible > 0);
                    if (alt) subj = alt;
                }
                const list = (cat[subj] && cat[subj].chapters) || [];
                availChapters = list.filter(c => c.count > 0).map(c => c.name);
            }
        }
    } catch (_) {}

    const ctx = {
        subject: subj,
        chapter: availChapters.length === 1 ? availChapters[0] : availChapters.join(' • '),
        chapterSelection: availChapters.length > 1 ? availChapters : null,
    };

    if (typeof window.openLockinSetupModal === 'function') {
        window.openLockinSetupModal('flow', ctx, () => {
            if (availChapters.length > 0 && typeof window.__launchLockinScope === 'function') {
                window.__launchLockinScope(ctx);
            } else if (typeof window.__jmaxAppToast === 'function') {
                window.__jmaxAppToast('Pact timer armed — open any subject to solve problems.');
            }
        });
    }
}

export async function initHeartbeat() {
    if (_initialized) {
        tickClock();
        syncVoidState();
        _refreshHudAndVitals();
        return;
    }
    _initialized = true;
    await _loadState();
    _ensureDomContainers();
    tickClock();

    if (typeof document !== 'undefined') {
        if (_baseDocumentTitle === null) {
            _baseDocumentTitle = document.title || 'JEEMaxxing';
        }
        const canvas = document.getElementById('heartbeat-canvas');
        if (canvas && !_voidEngine) {
            _voidEngine = _createVoidEngine(canvas);
        }
        const mortHud = document.getElementById('hb-mortality-hud');
        if (mortHud && !mortHud.dataset.hbBound) {
            mortHud.dataset.hbBound = '1';
            mortHud.addEventListener('click', (e) => {
                e.stopPropagation();
                try { HeartbeatAudio.playClick(); } catch (_) {}
                openVitals();
            });
        }
        const deloadNote = document.getElementById('hb-deload-note');
        if (deloadNote && !deloadNote.dataset.hbBound) {
            deloadNote.dataset.hbBound = '1';
            deloadNote.addEventListener('click', (e) => {
                e.stopPropagation();
                try { HeartbeatAudio.playClick(); } catch (_) {}
                openVitals();
            });
        }
        const sleepBtn = document.getElementById('hb-sleep-btn');
        if (sleepBtn && !sleepBtn.dataset.hbBound) {
            sleepBtn.dataset.hbBound = '1';
            sleepBtn.addEventListener('click', (e) => { e.stopPropagation(); try { HeartbeatAudio.playClick(); } catch (_) {} toggleSleepMenu(); });
        }
        const vitalsBtn = document.getElementById('hb-vitals-btn');
        if (vitalsBtn && !vitalsBtn.dataset.hbBound) {
            vitalsBtn.dataset.hbBound = '1';
            vitalsBtn.addEventListener('click', (e) => { e.stopPropagation(); try { HeartbeatAudio.playClick(); } catch (_) {} openVitals(); });
        }
        const pactBtn = document.getElementById('hb-pact-btn');
        if (pactBtn && !pactBtn.dataset.hbBound) {
            pactBtn.dataset.hbBound = '1';
            pactBtn.addEventListener('click', (e) => { e.stopPropagation(); try { HeartbeatAudio.playClick(); } catch (_) {} openPactFromVoid(); });
        }
        const navBtn = document.getElementById('hb-nav-btn');
        if (navBtn && !navBtn.dataset.hbBound) {
            navBtn.dataset.hbBound = '1';
            navBtn.addEventListener('click', (e) => { e.stopPropagation(); try { HeartbeatAudio.playClick(); } catch (_) {} toggleNavMenu(); });
        }
        const holdHintBtn = document.getElementById('hb-hold-hint');
        if (holdHintBtn && !holdHintBtn.dataset.hbBound) {
            holdHintBtn.dataset.hbBound = '1';
            holdHintBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                void openChronicle({ fromHint: true });
            });
        }
        document.querySelectorAll('.hb-subj-btn').forEach(btn => {
            if (!btn.dataset.hbSfxBound) {
                btn.dataset.hbSfxBound = '1';
                btn.addEventListener('click', () => { try { HeartbeatAudio.playClick(); } catch (_) {} });
            }
        });
        try { HeartbeatAudio.init(); } catch (_) {}
        document.addEventListener('click', (e) => {
            if (_navMenuOpen) {
                const menu = document.getElementById('heartbeat-nav-menu');
                const btn = document.getElementById('hb-nav-btn');
                if (menu && !menu.contains(e.target) && (!btn || !btn.contains(e.target))) {
                    closeNavMenu();
                }
            }
            if (_sleepMenuOpen) {
                const pop = document.getElementById('heartbeat-sleep-popover');
                const btn = document.getElementById('hb-sleep-btn');
                if (pop && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
                    closeSleepMenu();
                }
            }
        });
        document.addEventListener('jeemax:mediaupdate', () => { _syncVitalsPfp(); });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                _saveState({ silentBroadcast: true });
                _lastLivePerfMs = null;
                _lastLiveWallMs = null;
            } else {
                _lastLivePerfMs = typeof performance !== 'undefined' ? performance.now() : null;
                _lastLiveWallMs = Date.now();
                tickClock();
                _refreshHudAndVitals();
            }
        });
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('focus', () => { tickClock(); _refreshHudAndVitals(); });
            window.addEventListener('pagehide', () => { _saveState({ silentBroadcast: true }); });
            window.addEventListener('storage', (e) => {
                if (!e || e.key !== STORAGE_KEY || !e.newValue) return;
                try { _adoptRemoteState(JSON.parse(e.newValue)); } catch (_) {}
            });
        }
        try {
            if (typeof BroadcastChannel !== 'undefined') {
                if (!_hbChannel) _hbChannel = new BroadcastChannel(HB_SYNC_CHANNEL);
                _hbChannel.onmessage = (e) => {
                    const msg = e && e.data;
                    if (!msg || msg.type !== 'hb-update' || msg.tabId === _hbTabId) return;
                    _adoptRemoteState(msg.state);
                };
            }
        } catch (_) {}
        let _lastDomTouch = 0;
        const _onUserTouch = () => {
            const t = Date.now();
            if (t - _lastDomTouch > 5000) {
                _lastDomTouch = t;
                touchActivity(t);
            }
        };
        document.addEventListener('pointerdown', _onUserTouch, { passive: true });
        document.addEventListener('keydown', _onUserTouch, { passive: true });
        document.addEventListener('wheel', _onUserTouch, { passive: true });
        document.addEventListener('touchstart', _onUserTouch, { passive: true });
    }

    if (_flatlinePromise) {
        try { await _flatlinePromise; } catch (_) {}
    }

    if (!_hb.flatlined && _hb.reservoirHours > 0) {
        _startBootIntro();
        if (_integrityBootTimer) clearTimeout(_integrityBootTimer);
        if (typeof setTimeout === 'function') {
            _integrityBootTimer = setTimeout(() => { _syncIntegrityBannerVisibility(); }, BOOT_TOTAL_MS + 180);
        }
    }
    syncVoidState();
    _refreshHudAndVitals();

    if (_clockTimer) clearInterval(_clockTimer);
    if (typeof setInterval === 'function') {
        _lastLivePerfMs = typeof performance !== 'undefined' ? performance.now() : null;
        _lastLiveWallMs = Date.now();
        _clockTimer = setInterval(() => {
            tickClock(Date.now(), { fromLiveTimer: true });
            _refreshHudAndVitals();
        }, 1000);
    }
}

export const Heartbeat = {
    init: initHeartbeat,
    tickClock,
    getState,
    getVitals,
    getLeashStatus,
    getDiagnosticPrescription,
    getMortalityForecast,
    advanceWakingMs,
    getMesocycleStatus,
    getSleepSealStatus,
    setSleepMode,
    activateSleepSeal,
    wakeFromSleepSeal,
    toggleSleepMenu,
    closeSleepMenu,
    getQuestionUnitWeight,
    recordProblemUnit,
    recordPactBlock,
    touchActivity,
    isDecayFrozen,
    isSleepFreezeTime,
    computeDrainableMs,
    getCircadianContext,
    isFlatlined: () => Boolean(_hb.flatlined || _flatlineActive),
    openVitals,
    closeVitals,
    openChronicle,
    closeChronicle,
    isChronicleOpen,
    enterChaptersPortal,
    exitChaptersPortal,
    isChaptersPortalOpen,
    getActiveVibe,
    getChronicleData,
    getHoldTelemetry: () => (_voidEngine && typeof _voidEngine.getHoldTelemetry === 'function' ? _voidEngine.getHoldTelemetry() : { holding: false, holdProgress: 0, disintegrate: 0, aperture: 0 }),
    getDialState: () => (_voidEngine && typeof _voidEngine.getDialState === 'function' ? _voidEngine.getDialState() : { angle: 0, targetAngle: 0, activeSlot: 0, turning: false, vibe: 'aperture', audioEnabled: true }),
    toggleNavMenu,
    closeNavMenu,
    syncVoidState,
    syncVitalsPfp: _syncVitalsPfp,
    returnToVoid,
    openPactFromVoid,
    resetFromFlatline,
    interpolateSpectrum,
    recordFastWrongAttempt,
    redeemIntegrityToken,
    dismissIntegrityNotice,
    openIntegrityBriefing,
    closeIntegrityBriefing,
    getIntegrityStatus,
    redeemBonus5hToken,
    dismissBonus5hNotice,
    getBonus5hStatus,
    INCUBATE_MIN_ACTIVE_SECS,
    INCUBATE_ADVANCE_RATIO,
    INCUBATE_DAILY_CAP,
    INCUBATE_GLOBAL_DAILY_CAP,
    INCUBATE_COOLDOWN_MS,
    INTEGRITY_BONUS_HOURS,
    GRANT_5H_BONUS_HOURS,
    MESOCYCLE_LIVE_DAYS,
    MESOCYCLE_DELOAD_DAYS,
    MESOCYCLE_LENGTH_DAYS,
    MESOCYCLE_DELOAD_LAUNCH_ID,
    DELOAD_VOLUME_RATIO,
    DELOAD_RESERVOIR_FLOOR_HOURS,
    SLEEP_SEAL_DURATION_MS,
};

try {
    if (typeof window !== 'undefined') window.Heartbeat = Heartbeat;
} catch (_) {}
