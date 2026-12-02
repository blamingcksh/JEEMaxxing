/**
 * progress-chronicle.js — 3D Day-by-Day Progress Sculpture ("Chronicle")
 *
 * Emerges from the micro-disintegrated, parted KLSR Aizawa Heartbeat manifold
 * when the user presses and holds the home-screen diagram.
 *
 * Pure data & layout functions are exported cleanly (zero DOM/WebGL side effects
 * at import time) so Node unit/smoke scripts can test them directly.
 *
 * Rendering uses vendored Three.js r160 (lazy-imported from
 * ./vendor/three/three.module.min.js) over the parted Aizawa WebGL2 backdrop,
 * with a clean 2.5D Canvas fallback if WebGL is unavailable.
 */

const SUBJECTS = ['physics', 'chemistry', 'maths'];
const DAY_MS = 86400000;
const MIN_VALID_DATE_KEY = '2023-01-01';
const MAX_TIMELINE_DAYS = 540;
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

function _escHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function _normSubj(raw) {
    const k = String(raw || '').toLowerCase().trim();
    if (k === 'physics' || k === 'phys' || k === 'p') return 'physics';
    if (k === 'chemistry' || k === 'chem' || k === 'c') return 'chemistry';
    if (k === 'maths' || k === 'math' || k === 'mathematics' || k === 'm') return 'maths';
    return null;
}

function _isDateKey(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function _parseDateKey(key) {
    if (!_isDateKey(key)) return null;
    const parts = key.split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0, 0);
}

function _formatDateKey(dt) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function _timestampToDateKey(ts) {
    if (!ts) return null;
    if (_isDateKey(ts)) return ts;
    const dt = new Date(ts);
    if (Number.isNaN(dt.getTime())) return null;
    // Match JEEmaxxing 4:00 AM local day boundary
    const shifted = new Date(dt.getTime() - 4 * 3600000);
    return _formatDateKey(shifted);
}

function _addDays(dateKey, delta) {
    const dt = _parseDateKey(dateKey);
    if (!dt) return dateKey;
    dt.setDate(dt.getDate() + delta);
    return _formatDateKey(dt);
}

function _daysBetween(aKey, bKey) {
    const a = _parseDateKey(aKey);
    const b = _parseDateKey(bKey);
    if (!a || !b) return 0;
    return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

export function formatShortDate(dateKey) {
    const dt = _parseDateKey(dateKey);
    if (!dt) return String(dateKey || '');
    return `${String(dt.getDate()).padStart(2, '0')} ${MONTH_NAMES[dt.getMonth()]}`;
}

export function formatFullDate(dateKey) {
    const dt = _parseDateKey(dateKey);
    if (!dt) return String(dateKey || '');
    return `${WEEKDAY_NAMES[dt.getDay()]} · ${String(dt.getDate()).padStart(2, '0')} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
}

// ── Pure Timeline Aggregator (Node-testable) ────────────────────────────────

/**
 * Unifies all historical progress stores into a continuous, chronological
 * day-by-day array from Day 1 (first active day) through Today.
 */
export function buildChronicleTimeline({
    dailyHistory = [],
    hbState = null,
    questionBank = [],
    mocks = [],
    liveSolved = null,
    liveStudySecs = null,
    todayKey = null,
} = {}) {
    const resolvedToday = _isDateKey(todayKey)
        ? todayKey
        : _timestampToDateKey(Date.now());

    const byDate = new Map();
    const ensure = (d) => {
        if (!_isDateKey(d) || d < MIN_VALID_DATE_KEY || d > resolvedToday) return null;
        let rec = byDate.get(d);
        if (!rec) {
            rec = {
                date: d,
                physics: 0,
                chemistry: 0,
                maths: 0,
                units: { physics: 0, chemistry: 0, maths: 0 },
                pactMins: 0,
                studyMins: 0,
                attempts: 0,
                correctAttempts: 0,
                peakElo: 0,
                chapterCounts: new Map(),
                mocks: [],
            };
            byDate.set(d, rec);
        }
        return rec;
    };

    // 1. Permanent unbounded daily solved history ledger
    if (Array.isArray(dailyHistory)) {
        for (const entry of dailyHistory) {
            if (!entry || !_isDateKey(entry.date)) continue;
            const rec = ensure(entry.date);
            if (!rec) continue;
            rec.physics = Math.max(rec.physics, Math.max(0, Math.round(Number(entry.physics) || 0)));
            rec.chemistry = Math.max(rec.chemistry, Math.max(0, Math.round(Number(entry.chemistry) || 0)));
            rec.maths = Math.max(rec.maths, Math.max(0, Math.round(Number(entry.maths) || 0)));
        }
    }

    // 2. Heartbeat state: leash history, pending days, and today's live bucket
    if (hbState && typeof hbState === 'object') {
        const hbBuckets = [];
        if (hbState.leash && Array.isArray(hbState.leash.history)) hbBuckets.push(...hbState.leash.history);
        if (hbState.leash && Array.isArray(hbState.leash.pendingDays)) hbBuckets.push(...hbState.leash.pendingDays);
        if (hbState.daily && _isDateKey(hbState.daily.date)) hbBuckets.push(hbState.daily);

        for (const b of hbBuckets) {
            if (!b || !_isDateKey(b.date)) continue;
            const rec = ensure(b.date);
            if (!rec) continue;
            const u = b.units || {};
            for (const s of SUBJECTS) {
                const uv = Math.max(0, Number(u[s]) || 0);
                if (uv > rec.units[s]) rec.units[s] = Math.round(uv * 100) / 100;
            }
            const pm = Math.max(0, Number(b.pactMins) || 0);
            if (pm > rec.pactMins) rec.pactMins = Math.round(pm);
        }
    }

    // 3. Question bank: per-day accuracy, chapters touched, peak qElo, plus solve fallback
    if (Array.isArray(questionBank)) {
        const bankSolvedByDate = new Map();
        for (const q of questionBank) {
            if (!q || typeof q !== 'object') continue;
            const subj = _normSubj(q.subject);
            const ch = typeof q.chapter === 'string' && q.chapter.trim() ? q.chapter.trim() : null;
            const qElo = Number(q.qElo) || 0;

            if (q.status === 'solved' && subj) {
                const dKey = _timestampToDateKey(q.lastReviewedAt || q.solvedAt || q.ts || q.date);
                if (dKey) {
                    const rec = ensure(dKey);
                    if (rec) {
                        let counts = bankSolvedByDate.get(dKey);
                        if (!counts) {
                            counts = { physics: 0, chemistry: 0, maths: 0 };
                            bankSolvedByDate.set(dKey, counts);
                        }
                        counts[subj]++;
                        if (qElo > rec.peakElo) rec.peakElo = Math.round(qElo);
                        if (ch) rec.chapterCounts.set(ch, (rec.chapterCounts.get(ch) || 0) + 1);
                    }
                }
            }

            if (Array.isArray(q.historyLogs)) {
                for (const log of q.historyLogs) {
                    if (!log || typeof log !== 'object') continue;
                    const lKey = _timestampToDateKey(log.ts || log.at || log.date || log.timestamp);
                    if (!lKey) continue;
                    const rec = ensure(lKey);
                    if (!rec) continue;
                    rec.attempts++;
                    const isOk = log.result === 'correct' || log.correct === true || log.status === 'solved' || log.outcome === 'correct';
                    if (isOk) {
                        rec.correctAttempts++;
                        if (qElo > rec.peakElo) rec.peakElo = Math.round(qElo);
                    }
                    if (ch) rec.chapterCounts.set(ch, (rec.chapterCounts.get(ch) || 0) + 1);
                }
            }
        }
        for (const [dKey, counts] of bankSolvedByDate.entries()) {
            const rec = ensure(dKey);
            if (!rec) continue;
            rec.physics = Math.max(rec.physics, counts.physics);
            rec.chemistry = Math.max(rec.chemistry, counts.chemistry);
            rec.maths = Math.max(rec.maths, counts.maths);
        }
    }

    // 4. Completed Mocks
    if (Array.isArray(mocks)) {
        for (const m of mocks) {
            if (!m || typeof m !== 'object') continue;
            const status = String(m.status || '').toLowerCase();
            if (status !== 'done' && status !== 'completed' && !m.completedAt && !m.finishedAt) continue;
            const mKey = _timestampToDateKey(m.completedAt || m.finishedAt || m.date);
            if (!mKey) continue;
            const rec = ensure(mKey);
            if (!rec) continue;
            rec.mocks.push({
                title: String(m.title || m.name || 'Mock Exam').slice(0, 36),
                score: Number.isFinite(Number(m.score)) ? Number(m.score) : null,
                maxScore: Number.isFinite(Number(m.maxScore)) ? Number(m.maxScore) : null,
            });
        }
    }

    // 5. Fold today's live solved & study counters
    const todayRec = ensure(resolvedToday);
    if (todayRec && liveSolved && typeof liveSolved === 'object') {
        todayRec.physics = Math.max(todayRec.physics, Math.max(0, Math.round(Number(liveSolved.physics) || 0)));
        todayRec.chemistry = Math.max(todayRec.chemistry, Math.max(0, Math.round(Number(liveSolved.chemistry) || 0)));
        todayRec.maths = Math.max(todayRec.maths, Math.max(0, Math.round(Number(liveSolved.maths) || 0)));
    }
    if (todayRec && liveStudySecs && typeof liveStudySecs === 'object') {
        const totalSecs = (Number(liveStudySecs.physics) || 0)
            + (Number(liveStudySecs.chemistry) || 0)
            + (Number(liveStudySecs.maths) || 0);
        todayRec.studyMins = Math.max(todayRec.studyMins, Math.round(totalSecs / 60));
    }

    // Determine Day 1 (earliest active date; fall back to today if brand-new account)
    const activeDates = [];
    for (const [d, rec] of byDate.entries()) {
        const rawTot = rec.physics + rec.chemistry + rec.maths;
        const unitTot = rec.units.physics + rec.units.chemistry + rec.units.maths;
        if (rawTot > 0 || unitTot > 0 || rec.pactMins > 0 || rec.mocks.length > 0) {
            activeDates.push(d);
        }
    }
    activeDates.sort();

    let firstDate = activeDates.length > 0 ? activeDates[0] : resolvedToday;
    const spanDays = _daysBetween(firstDate, resolvedToday) + 1;
    if (spanDays > MAX_TIMELINE_DAYS) {
        firstDate = _addDays(resolvedToday, -(MAX_TIMELINE_DAYS - 1));
    }

    const totalDays = Math.max(1, _daysBetween(firstDate, resolvedToday) + 1);
    const rawDays = [];
    const activeTotals = [];

    for (let i = 0; i < totalDays; i++) {
        const dKey = _addDays(firstDate, i);
        const rec = byDate.get(dKey);
        const p = rec ? rec.physics : 0;
        const c = rec ? rec.chemistry : 0;
        const m = rec ? rec.maths : 0;
        const uP = rec ? rec.units.physics : 0;
        const uC = rec ? rec.units.chemistry : 0;
        const uM = rec ? rec.units.maths : 0;
        // If ledger only recorded weighted units (e.g. direct Heartbeat credits), reflect rounded units gracefully
        const effP = p > 0 ? p : Math.round(uP);
        const effC = c > 0 ? c : Math.round(uC);
        const effM = m > 0 ? m : Math.round(uM);
        const total = effP + effC + effM;
        const pactMins = rec ? rec.pactMins : 0;
        const studyMins = rec ? Math.max(rec.studyMins, pactMins) : 0;
        const dayMocks = rec ? rec.mocks : [];
        const active = total > 0 || pactMins > 0 || dayMocks.length > 0;
        if (total > 0) activeTotals.push(total);

        const chapters = rec && rec.chapterCounts.size > 0
            ? Array.from(rec.chapterCounts.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3)
                .map(([name]) => name)
            : [];

        const dt = _parseDateKey(dKey);
        rawDays.push({
            index: i,
            dayNumber: i + 1,
            date: dKey,
            shortDate: formatShortDate(dKey),
            fullDate: formatFullDate(dKey),
            weekday: dt ? dt.getDay() : 0,
            weekdayLabel: dt ? WEEKDAY_NAMES[dt.getDay()] : '',
            weekIndex: Math.floor(i / 7),
            dayInWeek: i % 7,
            physics: effP,
            chemistry: effC,
            maths: effM,
            total,
            units: { physics: uP, chemistry: uC, maths: uM },
            pactMins,
            studyMins,
            attempts: rec ? rec.attempts : 0,
            accuracy: (rec && rec.attempts > 0) ? Math.round((rec.correctAttempts / rec.attempts) * 100) : null,
            peakElo: rec ? rec.peakElo : 0,
            chapters,
            mocks: dayMocks,
            balanced: effP > 0 && effC > 0 && effM > 0,
            active,
            isToday: dKey === resolvedToday,
            streakAtDay: 0,
            cumulativeTotal: 0,
            intensity: 0,
        });
    }

    // Reference 92nd-percentile daily output so normal days & peak days both pop cleanly
    const sortedTotals = activeTotals.slice().sort((a, b) => a - b);
    const p92 = sortedTotals.length > 0
        ? sortedTotals[Math.min(sortedTotals.length - 1, Math.floor(sortedTotals.length * 0.92))]
        : 24;
    const refDailyMax = Math.max(18, p92);
    const refSubjMax = Math.max(8, Math.ceil(refDailyMax * 0.48));

    let runningStreak = 0;
    let bestStreak = 0;
    let cumulative = 0;
    let activeDays = 0;
    let totalPactMins = 0;
    let peakDay = rawDays[rawDays.length - 1];
    const subjectTotals = { physics: 0, chemistry: 0, maths: 0 };

    for (let i = 0; i < rawDays.length; i++) {
        const d = rawDays[i];
        cumulative += d.total;
        d.cumulativeTotal = cumulative;
        subjectTotals.physics += d.physics;
        subjectTotals.chemistry += d.chemistry;
        subjectTotals.maths += d.maths;
        totalPactMins += d.pactMins;

        if (d.active) {
            runningStreak++;
            activeDays++;
            if (runningStreak > bestStreak) bestStreak = runningStreak;
        } else {
            runningStreak = 0;
        }
        d.streakAtDay = runningStreak;
        d.intensity = d.total > 0
            ? clamp(Math.log1p(d.total) / Math.log1p(refDailyMax), 0.14, 1.0)
            : (d.pactMins > 0 ? 0.18 : 0);

        if (d.total > (peakDay ? peakDay.total : -1)) {
            peakDay = d;
        }
    }

    // Current streak: include yesterday if today hasn't logged solves yet
    let currentStreak = rawDays[rawDays.length - 1].streakAtDay;
    if (currentStreak === 0 && rawDays.length >= 2) {
        currentStreak = rawDays[rawDays.length - 2].streakAtDay;
    }

    return {
        days: rawDays,
        summary: {
            totalDays: rawDays.length,
            activeDays,
            totalSolved: cumulative,
            currentStreak,
            bestStreak,
            totalPactMins,
            peakDay: peakDay ? { date: peakDay.date, shortDate: peakDay.shortDate, dayNumber: peakDay.dayNumber, total: peakDay.total } : null,
            subjectTotals,
            firstDate,
            todayKey: resolvedToday,
            refDailyMax,
            refSubjMax,
            isSeedState: activeDays === 0,
        },
    };
}

// ── Pure 3D Dual-Lens Coordinate Solver (Node-testable) ─────────────────────

/**
 * Computes 3D anchor positions, crystal fin lengths, and stacked monolith heights
 * for BOTH lenses ('helix' & 'monolith') so the renderer can spring-morph smoothly.
 */
export function computeChronicleLayouts(timeline) {
    const days = (timeline && Array.isArray(timeline.days)) ? timeline.days : [];
    const summary = (timeline && timeline.summary) || { refDailyMax: 24, refSubjMax: 10 };
    const n = days.length;
    const refSubj = Math.max(6, summary.refSubjMax || 10);

    // ── HELIX GEOMETRY (7 days = 1 full 360° weekly revolution) ──
    const turns = Math.max(1, n / 7);
    const helixHeight = n <= 1
        ? 0.0
        : clamp(1.85 + Math.pow(n, 0.68) * 0.24, 1.9, 6.4);
    const baseRadius = n <= 7 ? 0.98 : clamp(1.12 - Math.min(0.22, n * 0.001), 0.88, 1.12);
    const angleStep = (Math.PI * 2) / 7;

    // ── MONOLITH GEOMETRY (7-column curved 3D weekly calendar deck) ──
    const weeks = Math.max(1, Math.ceil(n / 7));
    const colSpacing = 0.58;
    const rowSpacing = clamp(0.62 - Math.max(0, weeks - 8) * 0.014, 0.38, 0.62);
    const deckCurveRad = Math.min(0.055, 0.026 + weeks * 0.0012);
    const monolithBaseY = -0.72;

    const finLen = (count) => {
        if (!count || count <= 0) return 0;
        const norm = Math.log1p(count) / Math.log1p(refSubj * 1.45);
        return clamp(0.15 + norm * 0.68, 0.15, 0.92);
    };

    const stackH = (count) => {
        if (!count || count <= 0) return 0;
        const norm = Math.log1p(count) / Math.log1p(refSubj * 1.45);
        return clamp(0.12 + norm * 0.68, 0.12, 0.88);
    };

    const nodes = new Array(n);
    const weekRings = [];

    for (let i = 0; i < n; i++) {
        const d = days[i];
        const frac = n > 1 ? i / (n - 1) : 0.5;
        const theta = i * angleStep - Math.PI * 0.5;
        // Subtle sculptural taper: slightly wider in upper active crest, balanced root
        const radius = n === 1 ? 0.0 : baseRadius * (0.88 + 0.22 * Math.sin(frac * Math.PI * 0.85 + 0.25));
        const hy = n === 1 ? 0.0 : (frac - 0.5) * helixHeight;
        const hx = Math.cos(theta) * radius;
        const hz = Math.sin(theta) * radius;

        const dirX = n === 1 ? 1.0 : Math.cos(theta);
        const dirZ = n === 1 ? 0.0 : Math.sin(theta);

        // Monolith coordinates: Mon..Sun (or Day 1..7) across X, weeks receding/advancing along Z
        const col = i % 7;
        const row = Math.floor(i / 7);
        const cx = (col - 3) * colSpacing;
        const cz = (row - (weeks - 1) * 0.5) * rowSpacing;
        // Gentle amphitheater arc so outer columns angle subtly inward
        const arcLift = Math.pow(col - 3, 2) * 0.018;
        const mx = cx;
        const mz = cz - Math.pow(col - 3, 2) * deckCurveRad;
        const my = monolithBaseY + arcLift;

        const pFin = finLen(d.physics);
        const cFin = finLen(d.chemistry);
        const mFin = finLen(d.maths);

        const pH = stackH(d.physics);
        const cH = stackH(d.chemistry);
        const mH = stackH(d.maths);

        // Vertical separation between the 3 radial fins on each helix day node
        const finSpreadY = clamp(helixHeight / Math.max(14, n * 1.65), 0.022, 0.072);
        const finSpreadAng = 0.145;

        nodes[i] = {
            index: i,
            day: d,
            helix: {
                pos: [hx, hy, hz],
                theta,
                radius,
                dir: [dirX, 0, dirZ],
                fins: {
                    physics:   { len: pFin, angle: theta - finSpreadAng, yOff: finSpreadY },
                    chemistry: { len: cFin, angle: theta,                yOff: 0 },
                    maths:     { len: mFin, angle: theta + finSpreadAng, yOff: -finSpreadY },
                },
            },
            monolith: {
                pos: [mx, my, mz],
                col,
                row,
                heights: { physics: pH, chemistry: cH, maths: mH },
                totalHeight: pH + cH + mH,
            },
        };

        if (i % 7 === 0 && n > 1) {
            weekRings.push({
                weekNumber: Math.floor(i / 7) + 1,
                y: hy,
                radius: radius * 1.04,
                date: d.shortDate,
            });
        }
    }

    if (n === 1) {
        weekRings.push({
            weekNumber: 1,
            y: 0,
            radius: 1.05,
            date: days[0].shortDate,
        });
    }

    return {
        nodes,
        weekRings,
        bounds: {
            helixHeight,
            baseRadius,
            turns,
            weeks,
            monolithWidth: 7 * colSpacing,
            monolithDepth: weeks * rowSpacing,
        },
    };
}

// ── Procedural Geometry & Optical Glow Helpers (Browser Only) ───────────────

function _createCrystalBladeGeometry(THREE) {
    // Sleek faceted 6-sided optical crystal spire anchored at local Y=0, pointing along +Y (unit height 1.0).
    // Clean minimal architectural taper reads as razor-sharp glass light-blades in Helix and monoliths in Skyline.
    const geo = new THREE.CylinderGeometry(0.023, 0.032, 1.0, 6, 1, false);
    geo.translate(0, 0.5, 0);
    geo.computeVertexNormals();
    return geo;
}

function _createRadialGlowTexture(THREE) {
    const size = 96;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const half = size * 0.5;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0.00, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.14, 'rgba(230, 245, 255, 0.85)');
    g.addColorStop(0.38, 'rgba(130, 200, 255, 0.28)');
    g.addColorStop(0.72, 'rgba(90, 140, 255, 0.06)');
    g.addColorStop(1.00, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

// ── 2.5D Fallback Renderer (Zero-WebGL environments) ────────────────────────

class Chronicle2DFallback {
    constructor(canvas, controller) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.ctrl = controller;
        this.width = 800;
        this.height = 600;
        this.dpr = 1;
        this.projected = [];
        this.resize();
    }
    resize() {
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(2, window.innerWidth || 800);
        const h = Math.max(2, window.innerHeight || 600);
        this.width = w;
        this.height = h;
        this.canvas.width = Math.floor(w * this.dpr);
        this.canvas.height = Math.floor(h * this.dpr);
    }
    rebuild() {}
    pickAt(clientX, clientY) {
        let best = -1;
        let bestD = 28;
        for (let i = 0; i < this.projected.length; i++) {
            const p = this.projected[i];
            if (!p) continue;
            const d = Math.hypot(p.x - clientX, p.y - clientY);
            if (d < bestD) { bestD = d; best = i; }
        }
        return best;
    }
    render(state) {
        const ctx = this.ctx;
        if (!ctx) return;
        ctx.save();
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);

        const { layout, cam, openMix, lensMix, selectedIdx, replayMaxIdx, subjectFilter } = state;
        if (!layout || !layout.nodes.length || openMix < 0.01) {
            ctx.restore();
            return;
        }

        const cx = this.width * 0.5;
        const cy = this.height * 0.5;
        const fov = Math.min(this.width, this.height) * 0.82;
        const cyaw = Math.cos(cam.yaw), syaw = Math.sin(cam.yaw);
        const cpitch = Math.cos(cam.pitch), spitch = Math.sin(cam.pitch);

        const proj = (x, y, z) => {
            const rx = x * cyaw - z * syaw;
            const rz = x * syaw + z * cyaw;
            const py = (y - cam.panY) * cpitch - rz * spitch;
            const pz = (y - cam.panY) * spitch + rz * cpitch + cam.dist;
            if (pz <= 0.25) return null;
            const s = fov / pz;
            return { x: cx + rx * s, y: cy - py * s, z: pz, s };
        };

        const nodes = layout.nodes;
        this.projected = new Array(nodes.length);

        const SUBJ_COL = {
            physics:   '#54deff',
            chemistry: '#b97cff',
            maths:     '#ffc85c',
        };

        ctx.globalAlpha = clamp(openMix, 0, 1);

        // Spine polyline
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= Math.min(nodes.length - 1, replayMaxIdx); i++) {
            const nd = nodes[i];
            const x = lerp(nd.helix.pos[0], nd.monolith.pos[0], lensMix) * openMix;
            const y = lerp(nd.helix.pos[1], nd.monolith.pos[1], lensMix) * openMix;
            const z = lerp(nd.helix.pos[2], nd.monolith.pos[2], lensMix) * openMix;
            const p = proj(x, y, z);
            this.projected[i] = p;
            if (!p) continue;
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = 'rgba(170, 215, 255, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Day nodes + 3 subject bars
        for (let i = 0; i <= Math.min(nodes.length - 1, replayMaxIdx); i++) {
            const nd = nodes[i];
            const p = this.projected[i];
            if (!p) continue;
            const x = lerp(nd.helix.pos[0], nd.monolith.pos[0], lensMix) * openMix;
            const y = lerp(nd.helix.pos[1], nd.monolith.pos[1], lensMix) * openMix;
            const z = lerp(nd.helix.pos[2], nd.monolith.pos[2], lensMix) * openMix;

            let stackAcc = 0;
            for (const s of SUBJECTS) {
                if (subjectFilter !== 'all' && subjectFilter !== s) continue;
                const f = nd.helix.fins[s];
                const h = nd.monolith.heights[s];
                if (f.len <= 0 && h <= 0) continue;

                const hx0 = x, hy0 = y + f.yOff * (1 - lensMix), hz0 = z;
                const hx1 = hx0 + Math.cos(f.angle) * f.len * openMix;
                const hz1 = hz0 + Math.sin(f.angle) * f.len * openMix;

                const mx0 = x, my0 = y + stackAcc * openMix, mz0 = z;
                const my1 = my0 + h * openMix;
                stackAcc += h;

                const p0 = proj(lerp(hx0, mx0, lensMix), lerp(hy0, my0, lensMix), lerp(hz0, mz0, lensMix));
                const p1 = proj(lerp(hx1, mx0, lensMix), lerp(hy0, my1, lensMix), lerp(hz1, mz0, lensMix));
                if (!p0 || !p1) continue;
                ctx.strokeStyle = SUBJ_COL[s];
                ctx.lineWidth = i === selectedIdx ? 3.4 : 2.1;
                ctx.beginPath();
                ctx.moveTo(p0.x, p0.y);
                ctx.lineTo(p1.x, p1.y);
                ctx.stroke();
            }

            ctx.fillStyle = i === selectedIdx ? '#ffffff' : (nd.day.active ? '#cde9ff' : 'rgba(180,200,235,0.28)');
            ctx.beginPath();
            ctx.arc(p.x, p.y, i === selectedIdx ? 4.8 : (nd.day.active ? 2.6 : 1.6), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
    dispose() {}
}

// ── Three.js r160 Sculptural 3D Engine ──────────────────────────────────────

class ChronicleThreeRenderer {
    constructor(canvas, THREE) {
        this.canvas = canvas;
        this.THREE = THREE;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false,
        });
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.18;

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(44, 1, 0.1, 80);

        // Observatory 3-point specular lighting
        const hemi = new THREE.HemisphereLight(0xc8e4ff, 0x16122a, 0.72);
        const keyLight = new THREE.DirectionalLight(0xeef6ff, 1.55);
        keyLight.position.set(4.5, 7.5, 5.5);
        const rimViolet = new THREE.DirectionalLight(0xa76eff, 0.95);
        rimViolet.position.set(-6.0, 2.5, -4.5);
        const fillAmber = new THREE.PointLight(0xffb85c, 1.2, 22, 1.4);
        fillAmber.position.set(2.0, -4.5, 3.2);
        this.scene.add(hemi, keyLight, rimViolet, fillAmber);

        this.root = new THREE.Group();
        this.scene.add(this.root);

        this.glowTex = _createRadialGlowTexture(THREE);
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.dummy = new THREE.Object3D();
        this.upVec = new THREE.Vector3(0, 1, 0);
        this.tmpDir = new THREE.Vector3();
        this.tmpPosA = new THREE.Vector3();
        this.tmpPosB = new THREE.Vector3();
        this.tmpQuatA = new THREE.Quaternion();
        this.tmpQuatB = new THREE.Quaternion();

        this.disposables = [];
        this.dayGroups = null;
        this.hitMesh = null;
        this.reticleGroup = null;
        this.todayHalo = null;
        this.pulseSprites = [];
        this.helixRibbons = [];
        this.weekRingMeshes = [];
        this.monolithGrid = null;
        this.spineLine = null;
        this.activeSpineSegments = null;
        this.subjectMeshes = {};
        this.coreMesh = null;
        this.ghostRingMesh = null;
        this.balancedRingMesh = null;
        this.mockDiamondMesh = null;

        this._buildReticle();
        this.resize();
    }

    _buildReticle() {
        const THREE = this.THREE;
        const group = new THREE.Group();
        const outerGeo = new THREE.TorusGeometry(0.24, 0.006, 12, 48);
        const innerGeo = new THREE.TorusGeometry(0.16, 0.005, 10, 36);
        const outerMat = new THREE.MeshBasicMaterial({
            color: 0xe6f4ff,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        const innerMat = new THREE.MeshBasicMaterial({
            color: 0x72e0ff,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.reticleOuter = new THREE.Mesh(outerGeo, outerMat);
        this.reticleInner = new THREE.Mesh(innerGeo, innerMat);
        this.reticleInner.rotation.x = Math.PI * 0.35;

        const haloMat = new THREE.SpriteMaterial({
            map: this.glowTex,
            color: 0x9fe4ff,
            transparent: true,
            opacity: 0.65,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.reticleHalo = new THREE.Sprite(haloMat);
        this.reticleHalo.scale.set(0.95, 0.95, 1);

        group.add(this.reticleOuter, this.reticleInner, this.reticleHalo);
        group.visible = false;
        this.root.add(group);
        this.reticleGroup = group;
    }

    _clearDynamicScene() {
        while (this.root.children.length > 0) {
            const child = this.root.children[0];
            if (child === this.reticleGroup) break;
            this.root.remove(child);
        }
        // Remove any children added after reticleGroup too
        for (let i = this.root.children.length - 1; i >= 0; i--) {
            if (this.root.children[i] !== this.reticleGroup) {
                this.root.remove(this.root.children[i]);
            }
        }
        for (const d of this.disposables) {
            try { d.dispose(); } catch (_) {}
        }
        this.disposables = [];
        this.pulseSprites = [];
        this.helixRibbons = [];
        this.weekRingMeshes = [];
        this.subjectMeshes = {};
        this.hitMesh = null;
        this.todayHalo = null;
        this.monolithGrid = null;
        this.spineLine = null;
        this.activeSpineSegments = null;
        this.coreMesh = null;
        this.ghostRingMesh = null;
        this.balancedRingMesh = null;
        this.mockDiamondMesh = null;
    }

    rebuild(layout) {
        const THREE = this.THREE;
        this._clearDynamicScene();
        if (!layout || !layout.nodes.length) return;

        const nodes = layout.nodes;
        const n = nodes.length;
        const track = (x) => { this.disposables.push(x); return x; };

        // 1. Central Temporal Axis Filament (subtle glass spine)
        const axisH = Math.max(2.2, layout.bounds.helixHeight + 0.9);
        const axisGeo = track(new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, -axisH * 0.5, 0),
            new THREE.Vector3(0, axisH * 0.5, 0),
        ]));
        const axisMat = track(new THREE.LineBasicMaterial({
            color: 0x8ec5ff,
            transparent: true,
            opacity: 0.14,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.axisLine = new THREE.Line(axisGeo, axisMat);
        this.root.add(this.axisLine);

        // 2. Weekly Epoch Astrolabe Halo Rings (Helix architectural strata)
        const ringMatBase = track(new THREE.MeshBasicMaterial({
            color: 0x7cb8ff,
            transparent: true,
            opacity: 0.13,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        for (const wr of layout.weekRings) {
            const rg = track(new THREE.TorusGeometry(wr.radius, 0.0032, 8, 72));
            const rm = new THREE.Mesh(rg, ringMatBase);
            rm.rotation.x = Math.PI * 0.5;
            rm.position.y = wr.y;
            this.root.add(rm);
            this.weekRingMeshes.push(rm);
        }

        // 3. Monolith Obsidian Astrolabe Deck Grid (visible smoothly as lensMix -> 1)
        const gridGroup = new THREE.Group();
        const cols = 7;
        const weeks = layout.bounds.weeks;
        const gridPts = [];
        const baseY = -0.76;
        const colSp = 0.58;
        const xMin = -3.45 * colSp;
        const xMax = 3.45 * colSp;
        const rowSp = clamp(0.62 - Math.max(0, weeks - 8) * 0.014, 0.38, 0.62);
        const zMin = (-0.5 - (weeks - 1) * 0.5) * rowSp;
        const zMax = (weeks - 0.5 - (weeks - 1) * 0.5) * rowSp;
        for (let c = 0; c <= cols; c++) {
            const x = (c - 3.5) * colSp;
            gridPts.push(new THREE.Vector3(x, baseY, zMin), new THREE.Vector3(x, baseY, zMax));
        }
        for (let r = 0; r <= weeks; r++) {
            const z = (r - 0.5 - (weeks - 1) * 0.5) * rowSp;
            gridPts.push(new THREE.Vector3(xMin, baseY, z), new THREE.Vector3(xMax, baseY, z));
        }
        const gridGeo = track(new THREE.BufferGeometry().setFromPoints(gridPts));
        this.monolithGridMat = track(new THREE.LineBasicMaterial({
            color: 0x7bb4ff,
            transparent: true,
            opacity: 0.0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        const gridLines = new THREE.LineSegments(gridGeo, this.monolithGridMat);
        gridGroup.add(gridLines);
        this.root.add(gridGroup);
        this.monolithGrid = gridGroup;

        // 4. Sculpted Faceted Optical Glass Crystal Fins / Pillars (3 InstancedMeshes: Physics, Chemistry, Maths)
        const bladeGeo = track(_createCrystalBladeGeometry(THREE));
        const SUBJ_SPECS = {
            physics:   { color: 0x42deff, emissive: 0x0ea5e9, ei: 1.25 },
            chemistry: { color: 0xbc82ff, emissive: 0x7c3aed, ei: 1.20 },
            maths:     { color: 0xffc456, emissive: 0xd97706, ei: 1.22 },
        };
        for (const s of SUBJECTS) {
            const sp = SUBJ_SPECS[s];
            const mat = track(new THREE.MeshStandardMaterial({
                color: sp.color,
                emissive: sp.emissive,
                emissiveIntensity: sp.ei,
                metalness: 0.36,
                roughness: 0.14,
                transparent: true,
                opacity: 0.80,
            }));
            const mesh = new THREE.InstancedMesh(bladeGeo, mat, n);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            this.root.add(mesh);
            this.subjectMeshes[s] = { mesh, mat, baseEi: sp.ei };
        }

        // 5. Day Core Octahedrons (active days glow bright; rest days recede)
        const coreGeo = track(new THREE.OctahedronGeometry(0.056, 0));
        const coreMat = track(new THREE.MeshStandardMaterial({
            color: 0xe6f4ff,
            emissive: 0x6cbaff,
            emissiveIntensity: 1.05,
            metalness: 0.2,
            roughness: 0.18,
            transparent: true,
            opacity: 0.95,
        }));
        this.coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, n);
        this.coreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.coreMesh.frustumCulled = false;
        this.root.add(this.coreMesh);

        // 6. Quiet Rest-Day Ghost Rings + Balanced 3-Subject Equilibrium Halos + Mock Diamonds
        const ghostGeo = track(new THREE.TorusGeometry(0.068, 0.0055, 8, 24));
        const ghostMat = track(new THREE.MeshBasicMaterial({
            color: 0x6f84ad,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
        }));
        this.ghostRingMesh = new THREE.InstancedMesh(ghostGeo, ghostMat, n);
        this.ghostRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.ghostRingMesh.frustumCulled = false;
        this.root.add(this.ghostRingMesh);

        const balGeo = track(new THREE.TorusGeometry(0.115, 0.005, 8, 28));
        const balMat = track(new THREE.MeshBasicMaterial({
            color: 0xeef7ff,
            transparent: true,
            opacity: 0.56,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.balancedRingMesh = new THREE.InstancedMesh(balGeo, balMat, n);
        this.balancedRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.balancedRingMesh.frustumCulled = false;
        this.root.add(this.balancedRingMesh);

        const mockGeo = track(new THREE.OctahedronGeometry(0.125, 0));
        const mockMat = track(new THREE.MeshBasicMaterial({
            color: 0xffe08a,
            wireframe: true,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.mockDiamondMesh = new THREE.InstancedMesh(mockGeo, mockMat, n);
        this.mockDiamondMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mockDiamondMesh.frustumCulled = false;
        this.root.add(this.mockDiamondMesh);

        // 7. Forgiving Invisible Picking Spheres (for instant click/hover day inspection)
        const hitGeo = track(new THREE.SphereGeometry(0.22, 8, 8));
        const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
        this.hitMesh = new THREE.InstancedMesh(hitGeo, hitMat, n);
        this.hitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.hitMesh.frustumCulled = false;
        this.root.add(this.hitMesh);

        // 8. Continuous Chronological Spine + Streak Synaptic Bridges + 3 Neural Subject Ribbons
        if (n >= 2) {
            const spinePts = nodes.map(nd => new THREE.Vector3(...nd.helix.pos));
            const spineCurve = new THREE.CatmullRomCurve3(spinePts);
            const sampledCount = clamp(n * 5, 28, 720);
            const spineGeo = track(new THREE.BufferGeometry().setFromPoints(spineCurve.getPoints(sampledCount)));
            this.spineMat = track(new THREE.LineBasicMaterial({
                color: 0x9ad2ff,
                transparent: true,
                opacity: 0.28,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }));
            this.spineLine = new THREE.Line(spineGeo, this.spineMat);
            this.root.add(this.spineLine);
            this.spineCurve = spineCurve;

            // Bright synaptic nerve segments strictly connecting consecutive ACTIVE streak days
            const streakPts = [];
            for (let i = 1; i < n; i++) {
                if (nodes[i - 1].day.active && nodes[i].day.active) {
                    streakPts.push(
                        new THREE.Vector3(...nodes[i - 1].helix.pos),
                        new THREE.Vector3(...nodes[i].helix.pos)
                    );
                }
            }
            if (streakPts.length > 0) {
                const stGeo = track(new THREE.BufferGeometry().setFromPoints(streakPts));
                this.streakMat = track(new THREE.LineBasicMaterial({
                    color: 0xdff5ff,
                    transparent: true,
                    opacity: 0.62,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }));
                this.activeSpineSegments = new THREE.LineSegments(stGeo, this.streakMat);
                this.root.add(this.activeSpineSegments);
            }

            // 3 gossamer subject crest energy threads weaving along outer fin tips
            const ribbonColors = { physics: 0x48dcff, chemistry: 0xb77cff, maths: 0xffc65c };
            for (const s of SUBJECTS) {
                const pts = nodes.map(nd => {
                    const f = nd.helix.fins[s];
                    const rOff = 0.08 + f.len;
                    return new THREE.Vector3(
                        nd.helix.pos[0] + Math.cos(f.angle) * rOff,
                        nd.helix.pos[1] + f.yOff,
                        nd.helix.pos[2] + Math.sin(f.angle) * rOff
                    );
                });
                const curve = new THREE.CatmullRomCurve3(pts);
                const rGeo = track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(sampledCount)));
                const rMat = track(new THREE.LineBasicMaterial({
                    color: ribbonColors[s],
                    transparent: true,
                    opacity: 0.34,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }));
                const rLine = new THREE.Line(rGeo, rMat);
                this.root.add(rLine);
                this.helixRibbons.push({ subject: s, line: rLine, mat: rMat, curve });
            }

            // Travelling synaptic pulse orbs climbing from Day 1 -> Today
            const pulseCount = Math.min(7, Math.max(3, Math.floor(n / 6)));
            const pulsePalette = [0x6be8ff, 0xc38cff, 0xffd06e, 0xe8f6ff];
            for (let p = 0; p < pulseCount; p++) {
                const sm = track(new THREE.SpriteMaterial({
                    map: this.glowTex,
                    color: pulsePalette[p % pulsePalette.length],
                    transparent: true,
                    opacity: 0.68,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }));
                const sp = new THREE.Sprite(sm);
                sp.scale.set(0.24, 0.24, 1);
                this.root.add(sp);
                this.pulseSprites.push({ sprite: sp, mat: sm, offset: p / pulseCount, speed: 0.085 + (p % 3) * 0.022 });
            }
        } else {
            this.spineCurve = null;
        }

        // 9. Today Crown Glow Halo Sprite
        const todayMat = track(new THREE.SpriteMaterial({
            map: this.glowTex,
            color: 0xc2ebff,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }));
        this.todayHalo = new THREE.Sprite(todayMat);
        this.todayHalo.scale.set(0.75, 0.75, 1);
        this.root.add(this.todayHalo);
    }

    resize() {
        const w = Math.max(2, window.innerWidth || 800);
        const h = Math.max(2, window.innerHeight || 600);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.renderer.setPixelRatio(dpr);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    pickAt(clientX, clientY) {
        if (!this.hitMesh) return -1;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return -1;
        this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);
        // Clear cached boundingSphere so raycast stays exact after HELIX <-> MONOLITH morphs
        this.hitMesh.boundingSphere = null;
        this.root.updateMatrixWorld(true);
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hits = this.raycaster.intersectObject(this.hitMesh, false);
        if (hits && hits.length > 0 && typeof hits[0].instanceId === 'number') {
            return hits[0].instanceId;
        }
        return -1;
    }

    render(state) {
        const {
            layout, cam, openMix, lensMix, selectedIdx, hoveredIdx,
            replayProgress, subjectFilter, timeSec, beatWave, reducedMotion,
        } = state;
        if (!layout || !layout.nodes.length || openMix <= 0.002) {
            this.renderer.clear();
            return;
        }

        const nodes = layout.nodes;
        const n = nodes.length;
        const THREE = this.THREE;

        // Position camera smoothly on spherical orbit around panY
        const cp = Math.cos(cam.pitch);
        this.camera.position.set(
            cam.dist * cp * Math.sin(cam.yaw),
            cam.panY + cam.dist * Math.sin(cam.pitch),
            cam.dist * cp * Math.cos(cam.yaw)
        );
        this.camera.lookAt(0, cam.panY, 0);

        // Smooth scale emergence directly from the opened Heartbeat core
        const easeOpen = 1 - Math.pow(1 - clamp(openMix, 0, 1), 3);
        const sculptureScale = lerp(0.38, 1.0, easeOpen);
        this.root.scale.setScalar(sculptureScale);

        const helixVis = clamp(1 - lensMix * 1.25, 0, 1) * easeOpen;
        const monolithVis = clamp((lensMix - 0.15) * 1.25, 0, 1) * easeOpen;

        if (this.axisLine) {
            this.axisLine.visible = helixVis > 0.01;
            this.axisLine.material.opacity = 0.14 * helixVis;
        }
        for (let w = 0; w < this.weekRingMeshes.length; w++) {
            const rm = this.weekRingMeshes[w];
            rm.visible = helixVis > 0.01;
            rm.material.opacity = 0.12 * helixVis;
        }
        if (this.spineLine && this.spineMat) {
            this.spineLine.visible = helixVis > 0.01;
            this.spineMat.opacity = 0.28 * helixVis;
        }
        if (this.activeSpineSegments && this.streakMat) {
            this.activeSpineSegments.visible = helixVis > 0.01;
            this.streakMat.opacity = 0.62 * helixVis;
        }
        for (const rb of this.helixRibbons) {
            const matchFilter = subjectFilter === 'all' || subjectFilter === rb.subject;
            rb.line.visible = helixVis > 0.01;
            rb.mat.opacity = (matchFilter ? 0.36 : 0.05) * helixVis;
        }
        if (this.monolithGrid && this.monolithGridMat) {
            this.monolithGrid.visible = monolithVis > 0.01;
            this.monolithGridMat.opacity = 0.22 * monolithVis;
        }

        // Update subject emissive intensities based on focus filter
        for (const s of SUBJECTS) {
            const entry = this.subjectMeshes[s];
            if (!entry) continue;
            const focused = subjectFilter === 'all' || subjectFilter === s;
            entry.mat.opacity = (focused ? 0.80 : 0.12) * easeOpen;
            entry.mat.emissiveIntensity = focused ? entry.baseEi : 0.12;
        }

        const dummy = this.dummy;
        const upVec = this.upVec;
        const tmpDir = this.tmpDir;
        const qH = this.tmpQuatA;
        const qM = this.tmpQuatB;
        qM.identity();

        let selPos = null;
        let todayPos = null;

        for (let i = 0; i < n; i++) {
            const nd = nodes[i];
            const d = nd.day;
            const dayFrac = n > 1 ? i / (n - 1) : 0;

            // Sequential unfurl during open & during day-by-day Replay
            const openStagger = clamp((openMix - dayFrac * 0.42) / 0.58, 0, 1);
            const openReveal = 1 - Math.pow(1 - openStagger, 3);
            const replayMask = replayProgress >= 0.999
                ? 1.0
                : clamp((replayProgress * n - i) * 1.45, 0, 1);
            const reveal = openReveal * replayMask;

            const isSel = i === selectedIdx;
            const isHov = i === hoveredIdx;
            const pulseGain = d.isToday ? (1.0 + beatWave * 0.14) : 1.0;

            // Interpolate day anchor between HELIX & MONOLITH
            const ax = lerp(nd.helix.pos[0], nd.monolith.pos[0], lensMix);
            const ay = lerp(nd.helix.pos[1], nd.monolith.pos[1], lensMix);
            const az = lerp(nd.helix.pos[2], nd.monolith.pos[2], lensMix);

            if (isSel) selPos = [ax, ay, az];
            if (d.isToday) todayPos = [ax, ay, az];

            // Forgiving picking sphere
            dummy.position.set(ax, ay + (lensMix * nd.monolith.totalHeight * 0.35), az);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(reveal > 0.05 ? 1.0 : 0.0001);
            dummy.updateMatrix();
            this.hitMesh.setMatrixAt(i, dummy.matrix);

            // Day core jewel
            if (d.active && reveal > 0.02) {
                const cScale = (0.72 + d.intensity * 0.65) * (isSel ? 1.55 : isHov ? 1.3 : 1.0) * pulseGain * reveal;
                dummy.position.set(ax, ay, az);
                dummy.rotation.set(timeSec * 0.45 + i * 0.3, timeSec * 0.65 + i * 0.5, 0);
                dummy.scale.setScalar(cScale);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.coreMesh.setMatrixAt(i, dummy.matrix);

            // Quiet rest-day ghost ring
            if (!d.active && reveal > 0.02) {
                dummy.position.set(ax, ay, az);
                dummy.rotation.set(Math.PI * 0.5, 0, 0);
                dummy.scale.setScalar((isSel ? 1.5 : 1.0) * reveal);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.ghostRingMesh.setMatrixAt(i, dummy.matrix);

            // Balanced 3-subject equilibrium xenon halo
            if (d.balanced && reveal > 0.02) {
                dummy.position.set(ax, ay, az);
                dummy.rotation.set(Math.PI * 0.5, 0, timeSec * 0.4 + i);
                dummy.scale.setScalar((0.92 + d.intensity * 0.42) * (isSel ? 1.35 : 1.0) * pulseGain * reveal);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.balancedRingMesh.setMatrixAt(i, dummy.matrix);

            // Mock exam milestone wireframe diamond
            if (d.mocks.length > 0 && reveal > 0.02) {
                const mLift = lensMix > 0.5 ? (nd.monolith.totalHeight + 0.24) : 0.20;
                dummy.position.set(ax, ay + mLift, az);
                dummy.rotation.set(timeSec * 0.7, timeSec * 1.1 + i, 0);
                dummy.scale.setScalar((isSel ? 1.35 : 1.0) * reveal);
            } else {
                dummy.position.set(ax, ay, az);
                dummy.scale.setScalar(0.0001);
            }
            dummy.updateMatrix();
            this.mockDiamondMesh.setMatrixAt(i, dummy.matrix);

            // 3 Subject sculpted crystal blades (smoothly rotating from radial helix fins -> vertical monolith stacks!)
            let stackY = 0;
            for (const s of SUBJECTS) {
                const sm = this.subjectMeshes[s];
                if (!sm) continue;
                const f = nd.helix.fins[s];
                const h = nd.monolith.heights[s];
                const len = lerp(f.len, h, lensMix) * reveal;

                if (len <= 0.004) {
                    dummy.position.set(ax, ay, az);
                    dummy.scale.setScalar(0.0001);
                    dummy.updateMatrix();
                    sm.mesh.setMatrixAt(i, dummy.matrix);
                    continue;
                }

                // Helix orientation: pointing radially outward along f.angle
                tmpDir.set(Math.cos(f.angle), 0, Math.sin(f.angle)).normalize();
                qH.setFromUnitVectors(upVec, tmpDir);

                const px = ax;
                const py = lerp(ay + f.yOff, ay + stackY, lensMix);
                const pz = az;
                const segGap = lensMix > 0.02 ? 0.032 * lensMix * reveal : 0;
                stackY += h * reveal + segGap;

                dummy.position.set(px, py, pz);
                dummy.quaternion.copy(qH).slerp(qM, lensMix);
                const girth = lerp(0.76, 1.08, lensMix) * (isSel ? 1.32 : isHov ? 1.15 : 1.0) * pulseGain;
                dummy.scale.set(girth, len * pulseGain, girth);
                dummy.updateMatrix();
                sm.mesh.setMatrixAt(i, dummy.matrix);
            }
        }

        this.hitMesh.instanceMatrix.needsUpdate = true;
        this.coreMesh.instanceMatrix.needsUpdate = true;
        this.ghostRingMesh.instanceMatrix.needsUpdate = true;
        this.balancedRingMesh.instanceMatrix.needsUpdate = true;
        this.mockDiamondMesh.instanceMatrix.needsUpdate = true;
        for (const s of SUBJECTS) {
            if (this.subjectMeshes[s]) this.subjectMeshes[s].mesh.instanceMatrix.needsUpdate = true;
        }

        // Animated selection reticle
        if (selPos && this.reticleGroup) {
            const selNode = nodes[selectedIdx];
            const yExtra = lensMix * (selNode ? selNode.monolith.totalHeight * 0.5 : 0);
            this.reticleGroup.visible = true;
            this.reticleGroup.position.set(selPos[0], selPos[1] + yExtra, selPos[2]);
            if (!reducedMotion) {
                this.reticleOuter.rotation.z = timeSec * 0.7;
                this.reticleOuter.rotation.x = Math.PI * 0.5 + Math.sin(timeSec * 0.8) * 0.16;
                this.reticleInner.rotation.y = -timeSec * 1.1;
            }
            this.reticleHalo.material.opacity = (0.48 + 0.18 * beatWave) * easeOpen;
        } else if (this.reticleGroup) {
            this.reticleGroup.visible = false;
        }

        // Today crown beacon halo
        if (todayPos && this.todayHalo) {
            const lastNode = nodes[n - 1];
            const yOff = lensMix * (lastNode ? lastNode.monolith.totalHeight + 0.08 : 0);
            this.todayHalo.visible = replayProgress > 0.96;
            this.todayHalo.position.set(todayPos[0], todayPos[1] + yOff, todayPos[2]);
            const hs = (0.58 + beatWave * 0.24) * easeOpen;
            this.todayHalo.scale.set(hs, hs, 1);
            this.todayHalo.material.opacity = (0.48 + beatWave * 0.34) * easeOpen;
        }

        // Travelling synaptic light packets ascending the Helix spine
        if (this.spineCurve && this.pulseSprites.length) {
            for (let p = 0; p < this.pulseSprites.length; p++) {
                const ps = this.pulseSprites[p];
                if (reducedMotion || helixVis < 0.08) {
                    ps.sprite.visible = false;
                    continue;
                }
                const u = (timeSec * ps.speed + ps.offset) % 1.0;
                if (u > replayProgress) {
                    ps.sprite.visible = false;
                    continue;
                }
                ps.sprite.visible = true;
                this.spineCurve.getPointAt(u, ps.sprite.position);
                const fadeEnds = Math.sin(u * Math.PI);
                ps.mat.opacity = 0.72 * fadeEnds * helixVis;
            }
        }

        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        this._clearDynamicScene();
        try { this.glowTex.dispose(); } catch (_) {}
        try { this.renderer.dispose(); } catch (_) {}
    }
}

// ── Chronicle Controller (Singleton attached to #heartbeat-void) ────────────

let _threePromise = null;
function _loadThree() {
    if (!_threePromise) {
        _threePromise = import('./vendor/three/three.module.min.js').catch(() => null);
    }
    return _threePromise;
}

function _prefersReducedMotion() {
    try {
        return typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_) {
        return false;
    }
}

class ProgressChronicleController {
    constructor() {
        this.isOpen = false;
        this.openMix = 0;
        this.targetOpen = 0;
        this.lens = 'helix'; // 'helix' | 'monolith'
        this.lensMix = 0;
        this.targetLensMix = 0;
        this.subjectFilter = 'all'; // 'all' | 'physics' | 'chemistry' | 'maths'
        this.timeline = null;
        this.layout = null;
        this.selectedIdx = 0;
        this.hoveredIdx = -1;
        this.replaying = false;
        this.replayProgress = 1.0;
        this.replayLastDay = -1;
        this.renderer = null;
        this.rafId = null;
        this.lastFrame = 0;
        this.callbacks = {};

        this.cam = {
            yaw: 0.42,
            pitch: 0.24,
            dist: 4.8,
            panY: 0,
            targetYaw: 0.42,
            targetPitch: 0.24,
            targetDist: 4.8,
            targetPanY: 0,
            velYaw: 0,
            velPitch: 0,
            dragging: false,
            lastX: 0,
            lastY: 0,
        };

        this.layerEl = null;
        this.canvasEl = null;
        this.domBound = false;
        this._keyHandler = null;
        this._resizeHandler = null;
    }

    _ensureDom() {
        if (typeof document === 'undefined') return null;
        const voidEl = document.getElementById('heartbeat-void');
        if (!voidEl) return null;

        let layer = document.getElementById('hb-chronicle-layer');
        if (!layer) {
            layer = document.createElement('div');
            layer.id = 'hb-chronicle-layer';
            layer.className = 'hb-chronicle-layer';
            layer.hidden = true;
            layer.setAttribute('aria-hidden', 'true');
            layer.innerHTML = `
                <canvas id="hb-chronicle-canvas" class="hb-chronicle-canvas"></canvas>

                <div class="hb-chr-top">
                    <button type="button" class="hb-chr-btn hb-chr-back" id="hb-chr-close-btn">← HEARTBEAT</button>
                    <div class="hb-chr-title-wrap">
                        <div class="hb-chr-kicker">CHRONICLE // ALL-TIME 3D PROGRESS</div>
                        <div class="hb-chr-summary" id="hb-chr-summary">DAY 01 · 0 SOLVED</div>
                    </div>
                    <div class="hb-chr-controls">
                        <div class="hb-chr-seg" id="hb-chr-lens-seg" role="group" aria-label="3D Figure Lens">
                            <button type="button" class="hb-chr-seg-btn is-active" data-chr-lens="helix" aria-pressed="true">HELIX</button>
                            <button type="button" class="hb-chr-seg-btn" data-chr-lens="monolith" aria-pressed="false">MONOLITH</button>
                        </div>
                        <div class="hb-chr-seg hb-chr-subj-seg" id="hb-chr-subj-seg" role="group" aria-label="Subject Filter">
                            <button type="button" class="hb-chr-seg-btn is-active" data-chr-subj="all" aria-pressed="true">ALL</button>
                            <button type="button" class="hb-chr-seg-btn" data-chr-subj="physics" aria-pressed="false"><i class="hb-chr-dot is-p"></i>P</button>
                            <button type="button" class="hb-chr-seg-btn" data-chr-subj="chemistry" aria-pressed="false"><i class="hb-chr-dot is-c"></i>C</button>
                            <button type="button" class="hb-chr-seg-btn" data-chr-subj="maths" aria-pressed="false"><i class="hb-chr-dot is-m"></i>M</button>
                        </div>
                    </div>
                </div>

                <div class="hb-chr-dock" id="hb-chr-dock">
                    <div class="hb-chr-inspector" id="hb-chr-inspector">
                        <div class="hb-chr-insp-head">
                            <div class="hb-chr-day-badge" id="hb-chr-day-badge">DAY 01</div>
                            <div class="hb-chr-day-date" id="hb-chr-day-date">TODAY</div>
                            <div class="hb-chr-day-tags" id="hb-chr-day-tags"></div>
                        </div>
                        <div class="hb-chr-metrics">
                            <div class="hb-chr-metric is-p"><span class="hb-chr-m-lbl">PHYS</span><span class="hb-chr-m-val" id="hb-chr-val-p">0</span></div>
                            <div class="hb-chr-metric is-c"><span class="hb-chr-m-lbl">CHEM</span><span class="hb-chr-m-val" id="hb-chr-val-c">0</span></div>
                            <div class="hb-chr-metric is-m"><span class="hb-chr-m-lbl">MATH</span><span class="hb-chr-m-val" id="hb-chr-val-m">0</span></div>
                            <div class="hb-chr-metric is-tot"><span class="hb-chr-m-lbl">TOTAL</span><span class="hb-chr-m-val" id="hb-chr-val-tot">0</span></div>
                            <div class="hb-chr-metric is-cum"><span class="hb-chr-m-lbl">CUMUL.</span><span class="hb-chr-m-val" id="hb-chr-val-cum">0</span></div>
                        </div>
                        <div class="hb-chr-meta" id="hb-chr-day-meta"></div>
                    </div>

                    <div class="hb-chr-scrubber-row">
                        <button type="button" class="hb-chr-btn hb-chr-replay" id="hb-chr-replay-btn" aria-label="Replay progress day by day">▶ REPLAY</button>
                        <span class="hb-chr-rail-end" id="hb-chr-start-lbl">D01</span>
                        <input type="range" class="hb-chr-slider" id="hb-chr-slider" min="0" max="0" step="1" value="0" aria-label="Scrub day by day">
                        <span class="hb-chr-rail-end" id="hb-chr-end-lbl">TODAY</span>
                    </div>
                </div>
            `;
            voidEl.appendChild(layer);
        }

        this.layerEl = layer;
        this.canvasEl = document.getElementById('hb-chronicle-canvas');

        if (!this.domBound) {
            this.domBound = true;
            this._bindDomControls();
            this._bindCanvasGestures();
        }
        return layer;
    }

    _bindDomControls() {
        const closeBtn = document.getElementById('hb-chr-close-btn');
        if (closeBtn) {
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.close();
            });
        }

        const lensSeg = document.getElementById('hb-chr-lens-seg');
        if (lensSeg) {
            lensSeg.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-chr-lens]');
                if (!btn) return;
                e.stopPropagation();
                this.setLens(btn.getAttribute('data-chr-lens'));
            });
        }

        const subjSeg = document.getElementById('hb-chr-subj-seg');
        if (subjSeg) {
            subjSeg.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-chr-subj]');
                if (!btn) return;
                e.stopPropagation();
                this.setSubjectFilter(btn.getAttribute('data-chr-subj'));
            });
        }

        const slider = document.getElementById('hb-chr-slider');
        if (slider) {
            slider.addEventListener('input', (e) => {
                e.stopPropagation();
                this.stopReplay();
                const idx = clamp(Number(slider.value) || 0, 0, Math.max(0, (this.timeline?.days.length || 1) - 1));
                this.selectDay(idx, { focusCamera: true, playSound: true });
            });
        }

        const replayBtn = document.getElementById('hb-chr-replay-btn');
        if (replayBtn) {
            replayBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.replaying) this.stopReplay();
                else this.startReplay();
            });
        }

        this._keyHandler = (e) => {
            if (!this.isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.stopReplay();
                this.selectDay(Math.max(0, this.selectedIdx - 1), { focusCamera: true, playSound: true });
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.stopReplay();
                const maxIdx = Math.max(0, (this.timeline?.days.length || 1) - 1);
                this.selectDay(Math.min(maxIdx, this.selectedIdx + 1), { focusCamera: true, playSound: true });
            }
        };
        document.addEventListener('keydown', this._keyHandler);

        this._resizeHandler = () => {
            if (this.renderer) this.renderer.resize();
        };
        window.addEventListener('resize', this._resizeHandler);
    }

    _bindCanvasGestures() {
        const canvas = this.canvasEl;
        if (!canvas) return;
        const activePointers = new Map();
        let lastPinch = 0;
        let lastMidY = 0;
        let lastMoveTime = 0;
        let downInfo = null;
        let lastTapAt = 0;

        const pinchStats = () => {
            const pts = Array.from(activePointers.values());
            if (pts.length < 2) return { dist: 0, midY: 0 };
            return {
                dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
                midY: (pts[0].y + pts[1].y) * 0.5,
            };
        };

        canvas.addEventListener('pointerdown', (e) => {
            if (!this.isOpen) return;
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.cam.dragging = activePointers.size === 1;
            this.cam.lastX = e.clientX;
            this.cam.lastY = e.clientY;
            this.cam.velYaw = 0;
            this.cam.velPitch = 0;
            lastMoveTime = performance.now();
            if (activePointers.size === 1) {
                downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: lastMoveTime, shift: e.shiftKey };
            } else {
                downInfo = null;
                const ps = pinchStats();
                lastPinch = ps.dist;
                lastMidY = ps.midY;
            }
            try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!this.isOpen) return;
            if (activePointers.has(e.pointerId)) {
                activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }
            if (activePointers.size === 2) {
                const ps = pinchStats();
                if (lastPinch > 0) {
                    this.cam.targetDist = clamp(this.cam.targetDist + (lastPinch - ps.dist) * 0.011, 2.0, 12.5);
                }
                const dyMid = ps.midY - lastMidY;
                const maxPan = Math.max(1.2, (this.layout?.bounds?.helixHeight || 2.4) * 0.55);
                this.cam.targetPanY = clamp(this.cam.targetPanY + dyMid * 0.008, -maxPan, maxPan);
                lastPinch = ps.dist;
                lastMidY = ps.midY;
                return;
            }
            if (this.cam.dragging && activePointers.size === 1) {
                const nowT = performance.now();
                const dtDrag = clamp((nowT - lastMoveTime) * 0.001, 0.004, 0.05);
                lastMoveTime = nowT;
                const dx = e.clientX - this.cam.lastX;
                const dy = e.clientY - this.cam.lastY;
                this.cam.lastX = e.clientX;
                this.cam.lastY = e.clientY;
                if (e.shiftKey || (downInfo && downInfo.shift)) {
                    const maxPan = Math.max(1.2, (this.layout?.bounds?.helixHeight || 2.4) * 0.55);
                    this.cam.targetPanY = clamp(this.cam.targetPanY + dy * 0.0085, -maxPan, maxPan);
                } else {
                    const dYaw = -dx * 0.0062;
                    const dPitch = dy * 0.0056;
                    this.cam.targetYaw += dYaw;
                    this.cam.targetPitch = clamp(this.cam.targetPitch + dPitch, -1.18, 1.28);
                    this.cam.velYaw = lerp(this.cam.velYaw, clamp(dYaw / dtDrag, -5.5, 5.5), 0.55);
                    this.cam.velPitch = lerp(this.cam.velPitch, clamp(dPitch / dtDrag, -3.5, 3.5), 0.55);
                }
            } else if (e.pointerType === 'mouse' && this.renderer) {
                const hit = this.renderer.pickAt(e.clientX, e.clientY);
                if (hit !== this.hoveredIdx) {
                    this.hoveredIdx = hit;
                    canvas.style.cursor = hit >= 0 ? 'pointer' : 'grab';
                }
            }
        });

        const endPointer = (e) => {
            if (downInfo && downInfo.id === e.pointerId && e.type === 'pointerup') {
                const moveDist = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
                const elapsed = performance.now() - downInfo.t;
                if (moveDist < 12 && elapsed < 360) {
                    const hit = this.renderer ? this.renderer.pickAt(e.clientX, e.clientY) : -1;
                    if (hit >= 0) {
                        this.stopReplay();
                        this.selectDay(hit, { focusCamera: false, playSound: true });
                    } else {
                        const nowMs = performance.now();
                        if (nowMs - lastTapAt < 320) {
                            this._resetCameraForLens();
                        }
                        lastTapAt = nowMs;
                    }
                }
            }
            downInfo = null;
            activePointers.delete(e.pointerId);
            if (activePointers.size < 2) lastPinch = 0;
            if (activePointers.size === 1) {
                const rem = Array.from(activePointers.values())[0];
                this.cam.lastX = rem.x;
                this.cam.lastY = rem.y;
                this.cam.dragging = true;
            } else {
                this.cam.dragging = false;
            }
        };
        canvas.addEventListener('pointerup', endPointer);
        canvas.addEventListener('pointercancel', endPointer);
        canvas.addEventListener('wheel', (e) => {
            if (!this.isOpen) return;
            e.preventDefault();
            if (e.shiftKey) {
                const maxPan = Math.max(1.2, (this.layout?.bounds?.helixHeight || 2.4) * 0.55);
                this.cam.targetPanY = clamp(this.cam.targetPanY - e.deltaY * 0.0025, -maxPan, maxPan);
            } else {
                this.cam.targetDist = clamp(this.cam.targetDist + e.deltaY * 0.0024, 2.0, 12.5);
            }
        }, { passive: false });
    }

    async _ensureRenderer() {
        if (this.renderer || !this.canvasEl) return this.renderer;
        const THREE = await _loadThree();
        if (THREE) {
            try {
                this.renderer = new ChronicleThreeRenderer(this.canvasEl, THREE);
                return this.renderer;
            } catch (_) {
                // Fall through cleanly to 2.5D Canvas fallback
            }
        }
        this.renderer = new Chronicle2DFallback(this.canvasEl, this);
        return this.renderer;
    }

    _resetCameraForLens() {
        const b = this.layout ? this.layout.bounds : { helixHeight: 2.5, weeks: 2 };
        if (this.lens === 'monolith') {
            this.cam.targetYaw = 0.52;
            this.cam.targetPitch = 0.44;
            this.cam.targetDist = clamp(4.6 + b.weeks * 0.34, 4.8, 10.2);
            this.cam.targetPanY = -0.22;
        } else {
            this.cam.targetYaw = 0.48;
            this.cam.targetPitch = 0.22;
            this.cam.targetDist = clamp(4.2 + b.helixHeight * 0.68, 4.4, 9.8);
            this.cam.targetPanY = -0.32;
        }
    }

    setLens(nextLens) {
        const clean = nextLens === 'monolith' ? 'monolith' : 'helix';
        if (this.lens === clean) return;
        this.lens = clean;
        this.targetLensMix = clean === 'monolith' ? 1.0 : 0.0;
        this._resetCameraForLens();
        try { this.callbacks.onClickSfx && this.callbacks.onClickSfx(); } catch (_) {}
        const seg = document.getElementById('hb-chr-lens-seg');
        if (seg) {
            seg.querySelectorAll('[data-chr-lens]').forEach(btn => {
                const active = btn.getAttribute('data-chr-lens') === clean;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', String(active));
            });
        }
    }

    setSubjectFilter(subj) {
        const clean = (subj === 'physics' || subj === 'chemistry' || subj === 'maths') ? subj : 'all';
        this.subjectFilter = clean;
        try { this.callbacks.onClickSfx && this.callbacks.onClickSfx(); } catch (_) {}
        const seg = document.getElementById('hb-chr-subj-seg');
        if (seg) {
            seg.querySelectorAll('[data-chr-subj]').forEach(btn => {
                const active = btn.getAttribute('data-chr-subj') === clean;
                btn.classList.toggle('is-active', active);
                btn.setAttribute('aria-pressed', String(active));
            });
        }
    }

    selectDay(idx, opts = {}) {
        const days = this.timeline ? this.timeline.days : [];
        if (!days.length) return;
        const clean = clamp(Math.round(Number(idx) || 0), 0, days.length - 1);
        this.selectedIdx = clean;
        const d = days[clean];

        const slider = document.getElementById('hb-chr-slider');
        if (slider && Number(slider.value) !== clean) slider.value = String(clean);

        this._renderDayInspector(d);

        if (opts.focusCamera && this.layout && this.layout.nodes[clean]) {
            const nd = this.layout.nodes[clean];
            if (this.lens === 'helix') {
                this.cam.targetPanY = clamp(nd.helix.pos[1] * 0.72, -3.4, 3.4);
            } else {
                this.cam.targetPanY = -0.15;
            }
        }
        if (opts.playSound) {
            try {
                const norm = days.length > 1 ? clean / (days.length - 1) : 1;
                this.callbacks.onDayTick && this.callbacks.onDayTick(norm, d.intensity);
            } catch (_) {}
        }
    }

    _renderSummaryHeader() {
        const sumEl = document.getElementById('hb-chr-summary');
        const startLbl = document.getElementById('hb-chr-start-lbl');
        const endLbl = document.getElementById('hb-chr-end-lbl');
        const slider = document.getElementById('hb-chr-slider');
        if (!this.timeline) return;
        const s = this.timeline.summary;
        const days = this.timeline.days;

        if (sumEl) {
            if (s.isSeedState) {
                sumEl.textContent = 'DAY 01 · ORIGIN SEED · SOLVE TO GROW YOUR 3D HELIX';
            } else {
                const streakTxt = s.currentStreak > 0 ? ` · ${s.currentStreak}D STREAK` : '';
                const bestTxt = s.bestStreak > 1 ? ` · BEST ${s.bestStreak}D` : '';
                sumEl.textContent = `${s.totalDays} ${s.totalDays === 1 ? 'DAY' : 'DAYS'} · ${s.totalSolved} SOLVED${streakTxt}${bestTxt}`;
            }
        }
        if (startLbl) startLbl.textContent = days[0] ? days[0].shortDate : 'D01';
        if (endLbl) endLbl.textContent = days.length > 1 ? 'TODAY' : 'D01';
        if (slider) {
            slider.min = '0';
            slider.max = String(Math.max(0, days.length - 1));
            slider.value = String(this.selectedIdx);
        }
    }

    _renderDayInspector(d) {
        if (!d) return;
        const badge = document.getElementById('hb-chr-day-badge');
        const dateEl = document.getElementById('hb-chr-day-date');
        const tagsEl = document.getElementById('hb-chr-day-tags');
        const valP = document.getElementById('hb-chr-val-p');
        const valC = document.getElementById('hb-chr-val-c');
        const valM = document.getElementById('hb-chr-val-m');
        const valTot = document.getElementById('hb-chr-val-tot');
        const valCum = document.getElementById('hb-chr-val-cum');
        const metaEl = document.getElementById('hb-chr-day-meta');

        if (badge) badge.textContent = `DAY ${String(d.dayNumber).padStart(2, '0')}`;
        if (dateEl) dateEl.textContent = d.isToday ? `${d.fullDate} · TODAY` : d.fullDate;
        if (valP) valP.textContent = String(d.physics);
        if (valC) valC.textContent = String(d.chemistry);
        if (valM) valM.textContent = String(d.maths);
        if (valTot) valTot.textContent = String(d.total);
        if (valCum) valCum.textContent = String(d.cumulativeTotal);

        if (tagsEl) {
            const pills = [];
            if (d.isToday) pills.push('<span class="hb-chr-tag is-live">LIVE</span>');
            if (d.balanced) pills.push('<span class="hb-chr-tag is-bal">PCM BALANCED</span>');
            if (d.streakAtDay >= 2) pills.push(`<span class="hb-chr-tag is-streak">${d.streakAtDay}D CHAIN</span>`);
            if (!d.active) pills.push('<span class="hb-chr-tag is-rest">REST / QUIET</span>');
            if (d.mocks.length > 0) {
                const mk = d.mocks[0];
                const sc = mk.score != null && mk.maxScore != null ? ` ${mk.score}/${mk.maxScore}` : '';
                pills.push(`<span class="hb-chr-tag is-mock">MOCK${_escHtml(sc)}</span>`);
            }
            tagsEl.innerHTML = pills.join('');
        }

        if (metaEl) {
            const parts = [];
            if (d.pactMins > 0) parts.push(`PACT ${d.pactMins}m`);
            else if (d.studyMins > 0) parts.push(`FOCUS ${d.studyMins}m`);
            if (d.accuracy !== null) parts.push(`ACC ${d.accuracy}%`);
            if (d.peakElo >= 1500) parts.push(`PEAK ELO ${d.peakElo}`);
            if (d.chapters.length > 0) parts.push(d.chapters.slice(0, 2).join(' · '));
            if (parts.length === 0) {
                if (this.timeline && this.timeline.summary.isSeedState) {
                    parts.push('Solve problems in Physics, Chemistry, or Maths to crystallize Day 01');
                } else {
                    parts.push(d.active ? 'Recorded in permanent daily ledger' : 'No logged solves on this date');
                }
            }
            metaEl.textContent = parts.join('  ·  ');
        }
    }

    startReplay() {
        const n = this.timeline ? this.timeline.days.length : 0;
        if (n <= 1) {
            this.selectDay(0, { focusCamera: true, playSound: true });
            return;
        }
        this.replaying = true;
        this.replayProgress = 0.0;
        this.replayLastDay = -1;
        this._syncReplayButton();
    }

    stopReplay() {
        if (!this.replaying && this.replayProgress >= 1.0) return;
        this.replaying = false;
        this.replayProgress = 1.0;
        this.replayLastDay = -1;
        this._syncReplayButton();
    }

    _syncReplayButton() {
        const btn = document.getElementById('hb-chr-replay-btn');
        if (!btn) return;
        btn.textContent = this.replaying ? '■ STOP' : '▶ REPLAY';
        btn.classList.toggle('is-active', this.replaying);
    }

    async open(timelineInput, callbacks = {}) {
        this.callbacks = callbacks || {};
        this._ensureDom();
        if (!this.layerEl) return false;

        this.timeline = timelineInput;
        this.layout = computeChronicleLayouts(timelineInput);
        this.selectedIdx = Math.max(0, this.timeline.days.length - 1);
        this.hoveredIdx = -1;
        this.replaying = false;
        this.replayProgress = 1.0;
        this.isOpen = true;
        this.targetOpen = 1.0;

        this._resetCameraForLens();
        // Start slightly zoomed & rotated for dramatic spatial emerge
        this.cam.yaw = this.cam.targetYaw - 0.35;
        this.cam.pitch = this.cam.targetPitch - 0.10;
        this.cam.dist = this.cam.targetDist * 1.18;
        this.cam.panY = this.cam.targetPanY;

        this._renderSummaryHeader();
        this._renderDayInspector(this.timeline.days[this.selectedIdx]);
        this._syncReplayButton();

        this.layerEl.hidden = false;
        this.layerEl.setAttribute('aria-hidden', 'false');
        const voidEl = document.getElementById('heartbeat-void');
        if (voidEl) voidEl.classList.add('hb-chronicle-open');

        // Trigger CSS entrance on next frame so transitions run smoothly
        requestAnimationFrame(() => {
            if (this.isOpen && this.layerEl) this.layerEl.classList.add('is-visible');
        });

        await this._ensureRenderer();
        if (this.renderer) {
            this.renderer.resize();
            this.renderer.rebuild(this.layout);
        }

        if (_prefersReducedMotion()) {
            this.openMix = 1.0;
        }

        this._ensureLoop();
        return true;
    }

    close(opts = {}) {
        if (!this.isOpen && this.openMix <= 0.001) return;
        this.isOpen = false;
        this.targetOpen = 0.0;
        this.stopReplay();

        if (this.layerEl) {
            this.layerEl.classList.remove('is-visible');
            this.layerEl.setAttribute('aria-hidden', 'true');
        }
        const voidEl = document.getElementById('heartbeat-void');
        if (voidEl) voidEl.classList.remove('hb-chronicle-open');

        if (!opts.silent) {
            try { this.callbacks.onClose && this.callbacks.onClose(); } catch (_) {}
        }
        if (_prefersReducedMotion()) {
            this.openMix = 0.0;
            this._finishHide();
        } else {
            this._ensureLoop();
        }
    }

    _finishHide() {
        if (this.layerEl && !this.isOpen) {
            this.layerEl.hidden = true;
        }
        if (this.rafId != null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    _ensureLoop() {
        if (this.rafId != null || typeof requestAnimationFrame !== 'function') return;
        this.lastFrame = performance.now();
        const tick = (now) => {
            this.rafId = requestAnimationFrame(tick);
            const dt = clamp((now - this.lastFrame) * 0.001, 0.001, 0.05);
            this.lastFrame = now;
            this._step(now * 0.001, dt);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    _step(timeSec, dt) {
        const reduced = _prefersReducedMotion();
        const openRate = this.targetOpen > this.openMix ? 5.8 : 7.8;
        this.openMix = reduced
            ? this.targetOpen
            : lerp(this.openMix, this.targetOpen, 1 - Math.exp(-dt * openRate));

        if (!this.isOpen && this.openMix < 0.008) {
            this.openMix = 0;
            if (this.renderer && this.renderer.renderer) this.renderer.renderer.clear();
            this._finishHide();
            return;
        }

        // Smooth morph between HELIX (0) and MONOLITH (1)
        this.lensMix = reduced
            ? this.targetLensMix
            : lerp(this.lensMix, this.targetLensMix, 1 - Math.exp(-dt * 6.4));

        // Day-by-day chronological replay driver
        if (this.replaying && this.timeline && this.timeline.days.length > 1) {
            const n = this.timeline.days.length;
            const totalDuration = clamp(2.8 + Math.log2(n) * 0.85, 3.0, 7.2);
            this.replayProgress = Math.min(1.0, this.replayProgress + dt / totalDuration);
            const curDay = clamp(Math.floor(this.replayProgress * (n - 1)), 0, n - 1);
            if (curDay !== this.replayLastDay) {
                this.replayLastDay = curDay;
                this.selectDay(curDay, { focusCamera: true, playSound: true });
            }
            if (this.replayProgress >= 1.0) {
                this.replaying = false;
                this._syncReplayButton();
            }
        }

        // Smooth inertial orbit & gentle ambient sculpture turn
        if (!this.cam.dragging) {
            const autoSpeed = reduced ? 0 : (this.lens === 'helix' ? 0.14 : 0.035);
            this.cam.targetYaw += (this.cam.velYaw + autoSpeed) * dt;
            this.cam.targetPitch = clamp(this.cam.targetPitch + this.cam.velPitch * dt, -1.18, 1.28);
            const damp = Math.exp(-dt * 3.4);
            this.cam.velYaw *= damp;
            this.cam.velPitch *= damp;
            if (Math.abs(this.cam.velYaw) < 0.001) this.cam.velYaw = 0;
            if (Math.abs(this.cam.velPitch) < 0.001) this.cam.velPitch = 0;
        }
        const camSmooth = 1 - Math.exp(-dt * 7.2);
        this.cam.yaw += (this.cam.targetYaw - this.cam.yaw) * camSmooth;
        this.cam.pitch += (this.cam.targetPitch - this.cam.pitch) * camSmooth;
        this.cam.dist += (this.cam.targetDist - this.cam.dist) * camSmooth;
        this.cam.panY += (this.cam.targetPanY - this.cam.panY) * camSmooth;

        // Subtle cardiac lub-dub pulse for Today's crown node
        const beatPhase = (timeSec * 0.92) % 1.0;
        const beatWave = Math.exp(-Math.pow((beatPhase - 0.12) / 0.07, 2))
            + Math.exp(-Math.pow((beatPhase - 0.30) / 0.08, 2)) * 0.65;

        if (this.renderer) {
            const n = this.timeline ? this.timeline.days.length : 0;
            this.renderer.render({
                layout: this.layout,
                cam: this.cam,
                openMix: this.openMix,
                lensMix: this.lensMix,
                selectedIdx: this.selectedIdx,
                hoveredIdx: this.hoveredIdx,
                replayProgress: this.replayProgress,
                replayMaxIdx: Math.max(0, Math.floor(this.replayProgress * Math.max(0, n - 1))),
                subjectFilter: this.subjectFilter,
                timeSec,
                beatWave,
                reducedMotion: reduced,
            });
        }
    }

    getSnapshot() {
        return {
            isOpen: this.isOpen,
            openMix: this.openMix,
            lens: this.lens,
            subjectFilter: this.subjectFilter,
            selectedIdx: this.selectedIdx,
            replaying: this.replaying,
            totalDays: this.timeline ? this.timeline.days.length : 0,
            summary: this.timeline ? this.timeline.summary : null,
            selectedDay: (this.timeline && this.timeline.days[this.selectedIdx]) || null,
        };
    }
}

export const ProgressChronicle = new ProgressChronicleController();

try {
    if (typeof window !== 'undefined') window.ProgressChronicle = ProgressChronicle;
} catch (_) {}
