/**
 * memory.js — Memory Kernel v3 (Canonical FSRS-5/6 Three-State DSR Model).
 *
 * PURE module: zero DOM / zero AppState dependencies. Everything takes plain
 * question/card objects so it runs identically in the browser and under Node
 * (scripts/smoke-memory-model.mjs property-tests it directly).
 *
 * Grounded in Open Spaced Repetition FSRS-5/6 (Ye et al.) & Bjork's New Theory
 * of Disuse:
 *
 *     Difficulty   D ∈ [1, 10]        — intrinsic item difficulty FOR YOU
 *     Stability    S ∈ [0.5, ∞) days  — days until retrievability hits 90%
 *     Retrievability R(t) ∈ (0, 1]    — predicted recall prob at elapsed t
 *
 * Power-law forgetting curve:
 *
 *     R(t, S) = (1 + FACTOR · t / S)^DECAY      DECAY=-0.5, FACTOR=19/81
 *
 * so R(S) = 0.9 exactly — S is literally "days until 90% recall".
 *
 * FSRS-5 Recall Growth (desirable difficulty + grade-specific scaling):
 *
 *     S'_r(D, S, R, G) = S · (1 + e^w8 · (11 - D) · S^(-w9) · (e^(w10·(1-R)) - 1) · m(G))
 *
 * FSRS-5 Same-Day / Short-Term Consolidation (Δt < 1d):
 *
 *     S'_st(S, G)      = S · e^(scale(Δt) · w17 · (G - 3 + w18))
 *
 * FSRS-5 Post-Lapse Stability (strictly bounded ≤ S):
 *
 *     S'_f(D, S, R)    = min(0.85·S, max(S_min, w11 · D^(-w12) · ((S+1)^w13 - 1) · e^(w14·(1-R))))
 *
 * FSRS-5 Damped Difficulty Walk with Mean Reversion:
 *
 *     D' = clamp(w7 · D0(3) + (1 - w7) · (D - w6 · (G - 3) · (10 - D) / 9), 1, 10)
 */

export const MEMORY_MODEL_VERSION = 3;

export const FSRS_PARAMS = {
    DECAY: -0.5,             // power-law exponent (FSRS-4.5/5 canonical)
    FACTOR: 19 / 81,         // normalizer so R(S) === 0.9 exactly
    MIN_STABILITY: 0.5,      // days — post-lapse floor
    MAX_STABILITY: 3650,     // days — 10-year ceiling
    MAX_DIFFICULTY: 10,
    MIN_DIFFICULTY: 1,

    // First-review initial stabilities S0(G) in days (JEE-calibrated FSRS-5)
    S0_AGAIN: 0.5,           // G = 1 (relearning)
    S0_HARD: 1.0,            // G = 2
    S0_GOOD: 2.0,            // G = 3
    S0_EASY: 5.5,            // G = 4

    // Initial difficulty D0(G) = clamp(W4 - exp(W5 * (G - 1)) + 1, 1, 10)
    W4_D0: 7.1949,
    W5_D0: 0.5345,

    // Damped difficulty walk + mean reversion toward D0(3)
    W6_D_STEP: 1.4604,
    W7_D_REVERT: 0.0046,

    // Recall stability growth (FSRS-5 published defaults)
    W8_GAIN: 1.54575,        // exp(W8) ≈ 4.6915
    W9_S_DECAY: 0.1192,      // diminishing returns exponent on S
    W10_R_SALIENCE: 1.01925, // retrievability salience (low R ⇒ big gain)
    W15_HARD_PENALTY: 0.29,  // Hard rating multiplier on growth increment
    W16_EASY_BONUS: 2.61,    // Easy rating multiplier on growth increment

    // Same-day / short-term consolidation (FSRS-5)
    W17_SHORT_TERM: 0.51,
    W18_SHORT_TERM_OFFSET: 0.34,

    // Post-lapse stability (FSRS-5 published defaults)
    W11_FAIL_BASE: 1.9395,
    W12_FAIL_D: 0.11,
    W13_FAIL_S: 0.29605,
    W14_FAIL_R: 2.2698,

    // Leech detection thresholds
    LEECH_LAPSES: 5,
    LEECH_WATCH_LAPSES: 3,

    // Legacy parameter aliases kept read-compatible for external inspectors
    PASS_GAIN: Math.exp(1.54575),
    PASS_S: -0.1192,
    PASS_R: 1.01925,
    FAIL_BASE: 1.9395,
    FAIL_S: 0.29605,
    FAIL_R: 2.2698,
    FAIL_D: 0.11,
    D_STEP: 1.4604,
    D_REVERT: 0.0046,
    D_MEAN: 5.28,
};

const P = FSRS_PARAMS;
const MS_PER_DAY = 86400000;

/** Safe-number coercion with fallback (NaN/undefined/corrupt tolerant). */
function _num(v, fallback) {
    const n = Number(v);
    return (typeof n === 'number' && isFinite(n)) ? n : fallback;
}

function _clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

/** Initial stability S0(G) for continuous or discrete grade G ∈ [1, 4]. */
export function initialStabilityForGrade(grade, params) {
    const p = params || P;
    const g = _clamp(_num(grade, 3), 1, 4);
    const anchors = [
        _num(p.S0_AGAIN, P.S0_AGAIN),
        _num(p.S0_HARD, P.S0_HARD),
        _num(p.S0_GOOD, P.S0_GOOD),
        _num(p.S0_EASY, P.S0_EASY),
    ];
    const idx = Math.min(2, Math.floor(g - 1));
    const frac = (g - 1) - idx;
    const s = anchors[idx] + frac * (anchors[idx + 1] - anchors[idx]);
    return _clamp(s, _num(p.MIN_STABILITY, P.MIN_STABILITY), _num(p.MAX_STABILITY, P.MAX_STABILITY));
}

/** Initial difficulty D0(G) for continuous or discrete grade G ∈ [1, 4]. */
export function initialDifficultyForGrade(grade, params) {
    const p = params || P;
    const g = _clamp(_num(grade, 3), 1, 4);
    const w4 = _num(p.W4_D0, P.W4_D0);
    const w5 = _num(p.W5_D0, P.W5_D0);
    return _clamp(w4 - Math.exp(w5 * (g - 1)) + 1, P.MIN_DIFFICULTY, P.MAX_DIFFICULTY);
}

/**
 * Map a review attempt to continuous FSRS grade G ∈ [1, 4].
 * Supports:
 *   • Explicit 4-button rating (1=Again, 2=Hard, 3=Good, 4=Easy)
 *   • Continuous Vault performanceQ [0..5] + optional frictionWeight [0.15..1.0]
 *   • Simple boolean { correct }
 */
export function resolveGradeFromAttempt(attempt) {
    if (!attempt || typeof attempt !== 'object') return { grade: 3, correct: true };
    const explicitRating = Number(attempt.rating);
    if (Number.isFinite(explicitRating) && explicitRating >= 1 && explicitRating <= 4) {
        return { grade: explicitRating, correct: explicitRating > 1 };
    }
    const correct = !!attempt.correct;
    if (!correct) return { grade: 1, correct: false };

    const hasQ = attempt.performanceQ !== undefined && attempt.performanceQ !== null && isFinite(Number(attempt.performanceQ));
    let grade = 3.0;
    if (hasQ) {
        const qp = _clamp(Number(attempt.performanceQ), 0, 5);
        // Smooth mapping: q=1.5→2.0 (Hard), q=3.8→3.0 (Good), q=5.0→3.9 (Easy)
        if (qp <= 3.8) {
            grade = 2.0 + ((qp - 1.5) / 2.3);
        } else {
            grade = 3.0 + ((qp - 3.8) / 1.2) * 0.9;
        }
        grade = _clamp(grade, 1.85, 4.0);
    }
    // Friction damping: a correct solve achieved with heavy conceptual/approach
    // friction shouldn't inflate stability like a clean recall.
    const wf = Number(attempt.frictionWeight);
    if (Number.isFinite(wf) && wf > 0 && wf < 0.85) {
        const penalty = (0.85 - wf) * 1.1; // up to ~0.77 grade pull toward Hard
        grade = Math.max(1.9, grade - penalty);
    }
    return { grade, correct: true };
}

/** Grade-specific multiplier on FSRS-5 recall growth increment. */
function _gradeGrowthMultiplier(grade, params) {
    const p = params || P;
    const hardMult = _num(p.W15_HARD_PENALTY, P.W15_HARD_PENALTY);
    const easyMult = _num(p.W16_EASY_BONUS, P.W16_EASY_BONUS);
    const g = _clamp(grade, 1, 4);
    if (g <= 2) return hardMult;
    if (g < 3) return hardMult + (g - 2) * (1.0 - hardMult);
    if (g === 3) return 1.0;
    return 1.0 + (g - 3) * (easyMult - 1.0);
}

/**
 * Hydrate the memory state of a question WITHOUT mutating it.
 * Falls back per the legacy blueprint: stability from currentInterval,
 * difficulty from easeFactor, reps/lapses from historyLogs.
 * @returns {{stability:number, difficultyD:number, reps:number, lapses:number, lastMs:number}}
 */
export function hydrateMemory(q) {
    let stability = _num(q && q.stability, NaN);
    if (!(stability > 0)) {
        const interval = _num(q && q.currentInterval, 0);
        // R(interval) ≈ 0.9 by construction, so the scheduled interval IS a
        // decent stability estimate for legacy items.
        stability = Math.max(P.MIN_STABILITY, interval > 0 ? interval : P.MIN_STABILITY);
    }
    let difficultyD = _num(q && q.difficultyD, NaN);
    if (!(difficultyD >= P.MIN_DIFFICULTY && difficultyD <= P.MAX_DIFFICULTY)) {
        const ef = _num(q && q.easeFactor, 2.5);
        difficultyD = Math.min(P.MAX_DIFFICULTY, Math.max(P.MIN_DIFFICULTY, 11 - 3 * ef));
    }
    let reps = _num(q && q.reps, 0);
    let lapses = _num(q && q.lapses, 0);
    if ((!q || q.reps == null) && Array.isArray(q && q.historyLogs)) {
        reps = q.historyLogs.length;
        lapses = q.historyLogs.filter(l => l && l.result !== 'correct').length;
    }
    let lastMs = NaN;
    const lra = q && q.lastReviewedAt;
    if (lra) { const t = new Date(lra).getTime(); if (!isNaN(t)) lastMs = t; }
    if (isNaN(lastMs) && Array.isArray(q && q.historyLogs)) {
        let latest = NaN;
        for (const log of q.historyLogs) {
            if (log && log.timestamp) { const t = new Date(log.timestamp).getTime(); if (!isNaN(t) && (isNaN(latest) || t > latest)) latest = t; }
        }
        lastMs = latest;
    }
    return { stability, difficultyD, reps, lapses, lastMs };
}

/**
 * One-time backfill of the additive memory fields onto a question.
 * Legacy fields are NEVER removed or overwritten — pure additive migration.
 * @returns {boolean} true if the question was mutated (caller persists).
 */
export function backfillMemoryFields(q) {
    if (!q) return false;
    // Decide ALL needs up front, then hydrate EXACTLY ONCE from the original
    // legacy state. (Assigning fields between hydrate calls made later calls
    // see partially-migrated data — e.g. a freshly written q.reps suppressed
    // the historyLogs recount and lapses silently stayed 0.)
    const needsStability = !(typeof q.stability === 'number' && q.stability > 0);
    const needsDifficulty = !(typeof q.difficultyD === 'number' && q.difficultyD >= P.MIN_DIFFICULTY && q.difficultyD <= P.MAX_DIFFICULTY);
    const needsReps = typeof q.reps !== 'number';
    const needsLapses = typeof q.lapses !== 'number';
    if (!needsStability && !needsDifficulty && !needsReps && !needsLapses) return false;
    const mem = hydrateMemory(q);
    if (needsStability) q.stability = mem.stability;
    if (needsDifficulty) q.difficultyD = mem.difficultyD;
    if (needsReps) q.reps = mem.reps;
    if (needsLapses) q.lapses = mem.lapses;
    return true;
}

/**
 * Power-law retrievability for an explicit stability + elapsed days.
 * Supports optional FSRS-6 custom decay exponent while guaranteeing R(S) = 0.9.
 */
export function retrievabilityFrom(stability, deltaDays, decay) {
    const s = Math.max(P.MIN_STABILITY, _num(stability, P.MIN_STABILITY));
    const t = Math.max(0, _num(deltaDays, 0));
    if (decay === undefined || decay === null || decay === P.DECAY) {
        return Math.pow(1 + P.FACTOR * t / s, P.DECAY);
    }
    const d = Math.min(-0.05, Math.max(-1.5, _num(decay, P.DECAY)));
    const factor = Math.pow(0.9, 1 / d) - 1;
    return Math.pow(1 + factor * t / s, d);
}

/** Retrievability of a question at an explicit wall-clock ms timestamp. */
export function retrievabilityAt(q, whenMs, decay) {
    const mem = hydrateMemory(q);
    const ref = isNaN(mem.lastMs) ? _num(whenMs, Date.now()) : mem.lastMs;
    const now = _num(whenMs, Date.now());
    const deltaDays = Math.max(0, (now - ref) / MS_PER_DAY);
    return retrievabilityFrom(mem.stability, deltaDays, decay);
}

/** Current retrievability of a question (Δt measured to Date.now()). */
export function currentRetrievability(q) {
    return retrievabilityAt(q, Date.now());
}

/**
 * Does this question carry objective evidence that it was ACTUALLY REVIEWED?
 *
 * The kernel needs this to separate "has a measured retention" from "is merely
 * present in the bank". `retrievabilityAt` treats a missing timestamp as
 * "seen right now" (the FSRS new-card convention), which is correct for
 * SCHEDULING but catastrophic for AGGREGATION: a chapter holding one freshly
 * logged error and 70 untouched questions would report near-perfect retention,
 * because the error is the only item carrying weight and it decays from Δt=0.
 *
 * Evidence is deliberately narrow — only fields the app WRITES at review time.
 * `status: 'solved'` is NOT evidence: bulk-seeded uploads ship as 'solved'
 * with no logs, no timestamps and stability at the floor. Verified against a
 * 680-question bank, where this rule and the wider `stability`/`currentInterval`
 * signals agree on every single row.
 *
 * @param {object} q
 * @returns {boolean}
 */
export function hasReviewRecord(q) {
    if (!q || typeof q !== 'object') return false;
    if (q.lastReviewedAt) return true;
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) return true;
    if (_num(q.reps, 0) >= 1) return true;
    if (_num(q.solveCount, 0) > 0) return true;
    return false;
}

/**
 * Update the memory state after ONE graded review using canonical FSRS-5/6.
 * Reads the PRE-review retrievability (using attempt.nowMs or Date.now()),
 * then mutates stability / difficultyD / reps / lapses in place.
 * Does NOT touch lastReviewedAt — callers own their review-stamp timing.
 *
 * @param {object} q       question or flashcard (mutated in place)
 * @param {object} attempt {
 *   correct?: boolean,
 *   rating?: 1|2|3|4,           // explicit FSRS rating (1=Again,2=Hard,3=Good,4=Easy)
 *   performanceQ?: number,      // continuous [0..5] Vault score
 *   frictionWeight?: number,    // optional [0.15..1.0] Vault friction damping
 *   nowMs?: number,             // explicit review timestamp (defaults Date.now())
 *   isFirstReview?: boolean,    // override first-review detection
 *   params?: object             // optional personalized FSRS weight overrides
 * }
 * @returns {{rBefore:number, stabilityBefore:number, stabilityAfter:number, difficultyBefore:number, difficultyAfter:number, grade:number}}
 */
export function updateMemoryOnReview(q, attempt) {
    if (!q) {
        return { rBefore: 0, stabilityBefore: 0, stabilityAfter: 0, difficultyBefore: P.D_MEAN, difficultyAfter: P.D_MEAN, grade: 3 };
    }
    const p = (attempt && attempt.params) ? Object.assign({}, P, attempt.params) : P;
    const now = _num(attempt && attempt.nowMs, Date.now());
    const mem = hydrateMemory(q);
    const { grade, correct } = resolveGradeFromAttempt(attempt);

    const isFirst = Boolean(
        (attempt && attempt.isFirstReview === true) ||
        ((attempt && attempt.isFirstReview !== false) && mem.reps === 0 && isNaN(mem.lastMs))
    );

    if (isFirst) {
        const s0 = initialStabilityForGrade(grade, p);
        const d0 = initialDifficultyForGrade(grade, p);
        q.stability = s0;
        q.difficultyD = d0;
        q.reps = 1;
        q.lapses = correct ? mem.lapses : mem.lapses + 1;
        return {
            rBefore: 1,
            stabilityBefore: mem.stability,
            stabilityAfter: q.stability,
            difficultyBefore: mem.difficultyD,
            difficultyAfter: q.difficultyD,
            grade,
        };
    }

    const deltaDays = isNaN(mem.lastMs)
        ? 0
        : Math.max(0, (now - mem.lastMs) / MS_PER_DAY);
    const rBefore = retrievabilityFrom(mem.stability, deltaDays, p.DECAY);
    const sCur = Math.max(p.MIN_STABILITY, mem.stability);
    const dCur = _clamp(mem.difficultyD, P.MIN_DIFFICULTY, P.MAX_DIFFICULTY);

    let sNew;
    if (correct) {
        const gradeMult = _gradeGrowthMultiplier(grade, p);
        const longInc = Math.exp(_num(p.W8_GAIN, P.W8_GAIN))
            * (11 - dCur)
            * Math.pow(sCur, -_num(p.W9_S_DECAY, P.W9_S_DECAY))
            * (Math.exp(_num(p.W10_R_SALIENCE, P.W10_R_SALIENCE) * (1 - rBefore)) - 1)
            * gradeMult;
        const sLong = sCur * (1 + Math.max(0, longInc));

        if (deltaDays < 1) {
            // FSRS-5 same-day consolidation, smoothly gated by elapsed fraction
            // so rapid accidental double-clicks can't spam stability while a
            // real intra-day retest earns modest consolidation.
            const w17 = _num(p.W17_SHORT_TERM, P.W17_SHORT_TERM);
            const w18 = _num(p.W18_SHORT_TERM_OFFSET, P.W18_SHORT_TERM_OFFSET);
            const dtGate = Math.min(1, deltaDays / 0.5);
            const stExp = dtGate * w17 * Math.max(0, (grade - 3) + w18);
            const sShort = sCur * Math.exp(stExp);
            // Smoothly blend into full long-term recall formula as Δt → 1 day
            sNew = Math.max(sLong, sShort);
        } else {
            sNew = sLong;
        }
        // A successful recall never shrinks stability; cap single-step explosion
        const maxJump = Math.max(sCur * 5.5, 25);
        sNew = _clamp(Math.max(sCur, sNew), p.MIN_STABILITY, Math.min(p.MAX_STABILITY, maxJump));
        q.reps = mem.reps + 1;
        q.lapses = mem.lapses;
    } else {
        // FSRS-5 post-lapse stability (strictly bounded below pre-lapse S)
        const w11 = _num(p.W11_FAIL_BASE, P.W11_FAIL_BASE);
        const w12 = _num(p.W12_FAIL_D, P.W12_FAIL_D);
        const w13 = _num(p.W13_FAIL_S, P.W13_FAIL_S);
        const w14 = _num(p.W14_FAIL_R, P.W14_FAIL_R);
        const sFail = w11
            * Math.pow(dCur, -w12)
            * (Math.pow(sCur + 1, w13) - 1)
            * Math.exp(w14 * (1 - rBefore));
        const upperCap = sCur > p.MIN_STABILITY ? Math.max(p.MIN_STABILITY, sCur * 0.85) : p.MIN_STABILITY;
        sNew = _clamp(sFail, p.MIN_STABILITY, upperCap);
        q.reps = mem.reps + 1;
        q.lapses = mem.lapses + 1;
    }
    q.stability = sNew;

    // FSRS-5 linear-damped difficulty walk + mean reversion toward D0(Good)
    const w6 = _num(p.W6_D_STEP, P.W6_D_STEP);
    const w7 = _num(p.W7_D_REVERT, P.W7_D_REVERT);
    const d0Good = initialDifficultyForGrade(3, p);
    const dDelta = -w6 * (grade - 3);
    const dDamped = dCur + dDelta * ((10 - dCur) / 9);
    const dRaw = w7 * d0Good + (1 - w7) * dDamped;
    q.difficultyD = _clamp(dRaw, P.MIN_DIFFICULTY, P.MAX_DIFFICULTY);

    return {
        rBefore,
        stabilityBefore: mem.stability,
        stabilityAfter: q.stability,
        difficultyBefore: mem.difficultyD,
        difficultyAfter: q.difficultyD,
        grade,
    };
}

/**
 * Post-tag difficulty refinement — called when an explicit self-grade or
 * friction tag arrives AFTER an initial solve. Nudges ONLY difficulty.
 * @returns {number} the new difficultyD
 */
export function refineDifficultyAfterTag(q, performanceQ) {
    if (!q) return P.D_MEAN;
    const cur = _num(q.difficultyD, hydrateMemory(q).difficultyD);
    const qp = _clamp(_num(performanceQ, 3), 0, 5);
    const { grade } = resolveGradeFromAttempt({ correct: qp >= 2, performanceQ: qp });
    const d0Good = initialDifficultyForGrade(3);
    const dDelta = -P.W6_D_STEP * (grade - 3) * 0.5;
    const dDamped = cur + dDelta * ((10 - cur) / 9);
    const dRaw = P.W7_D_REVERT * d0Good + (1 - P.W7_D_REVERT) * dDamped;
    q.difficultyD = _clamp(dRaw, P.MIN_DIFFICULTY, P.MAX_DIFFICULTY);
    return q.difficultyD;
}

// ─────────────────────────────────────────────────────────────────────────────
// Leech detection, empirical calibration & personal FSRS parameter optimizer
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detect chronic "leech" items that repeatedly fail and burn study time
 * without consolidating (signalling a broken card or deep conceptual gap).
 *
 * @param {object} item question or flashcard
 * @param {object} [opts] { threshold?:number, watchThreshold?:number }
 * @returns {{isLeech:boolean, severity:'none'|'watch'|'leech'|'critical', lapses:number, reps:number, lapseRate:number, reason:string|null}}
 */
export function isLeech(item, opts) {
    const o = opts || {};
    const threshold = Math.max(2, _num(o.threshold, P.LEECH_LAPSES));
    const watchThreshold = Math.max(1, _num(o.watchThreshold, P.LEECH_WATCH_LAPSES));
    if (!item || typeof item !== 'object') {
        return { isLeech: false, severity: 'none', lapses: 0, reps: 0, lapseRate: 0, reason: null };
    }
    const mem = hydrateMemory(item);
    const lapses = Math.max(0, mem.lapses);
    const reps = Math.max(lapses, mem.reps);
    const lapseRate = reps > 0 ? lapses / reps : 0;

    if (lapses >= threshold + 3 || (lapses >= threshold && mem.stability <= 1.2 && lapseRate >= 0.5)) {
        return {
            isLeech: true,
            severity: 'critical',
            lapses,
            reps,
            lapseRate,
            reason: `${lapses} lapses (${Math.round(lapseRate * 100)}% fail rate) — rewrite card or rebuild concept`,
        };
    }
    if (lapses >= threshold || (lapses >= Math.max(3, threshold - 1) && reps >= 6 && mem.stability <= 2.0 && lapseRate >= 0.45)) {
        return {
            isLeech: true,
            severity: 'leech',
            lapses,
            reps,
            lapseRate,
            reason: `${lapses} lapses with low stability (${mem.stability.toFixed(1)}d) — consider splitting or re-deriving`,
        };
    }
    if (lapses >= watchThreshold && mem.stability <= 3.0) {
        return {
            isLeech: false,
            severity: 'watch',
            lapses,
            reps,
            lapseRate,
            reason: `${lapses} lapses — approaching leech threshold`,
        };
    }
    return { isLeech: false, severity: 'none', lapses, reps, lapseRate, reason: null };
}

/**
 * Compute empirical calibration metrics across review histories that recorded
 * predicted `rBefore` and actual `result` ('correct' vs wrong).
 * Measures whether "90% predicted recall" actually yields 90% empirical recall.
 *
 * @param {object[]} items questions and/or flashcards
 * @returns {{count:number, logLoss:number|null, brier:number|null, ece:number|null, meanPredicted:number|null, meanActual:number|null, bins:Array<{lo:number,hi:number,count:number,predMean:number,actualMean:number}>}}
 */
export function computeCalibrationMetrics(items) {
    const obs = [];
    if (Array.isArray(items)) {
        for (const it of items) {
            if (!it || !Array.isArray(it.historyLogs)) continue;
            for (const log of it.historyLogs) {
                if (!log) continue;
                const r = Number(log.rBefore);
                if (!Number.isFinite(r) || r <= 0 || r > 1) continue;
                const y = String(log.result || '') === 'correct' ? 1 : 0;
                obs.push({ r: _clamp(r, 1e-4, 1 - 1e-4), y });
            }
        }
    }
    if (obs.length === 0) {
        return { count: 0, logLoss: null, brier: null, ece: null, meanPredicted: null, meanActual: null, bins: [] };
    }
    let ll = 0, brier = 0, sumR = 0, sumY = 0;
    const binCount = 5;
    const buckets = Array.from({ length: binCount }, (_, i) => ({
        lo: i / binCount,
        hi: (i + 1) / binCount,
        count: 0,
        sumR: 0,
        sumY: 0,
    }));
    for (const o of obs) {
        ll += -(o.y * Math.log(o.r) + (1 - o.y) * Math.log(1 - o.r));
        const diff = o.r - o.y;
        brier += diff * diff;
        sumR += o.r;
        sumY += o.y;
        const bi = Math.min(binCount - 1, Math.floor(o.r * binCount));
        buckets[bi].count++;
        buckets[bi].sumR += o.r;
        buckets[bi].sumY += o.y;
    }
    let ece = 0;
    const bins = [];
    for (const b of buckets) {
        if (b.count === 0) continue;
        const predMean = b.sumR / b.count;
        const actualMean = b.sumY / b.count;
        ece += (b.count / obs.length) * Math.abs(predMean - actualMean);
        bins.push({
            lo: b.lo,
            hi: b.hi,
            count: b.count,
            predMean: Math.round(predMean * 1000) / 1000,
            actualMean: Math.round(actualMean * 1000) / 1000,
        });
    }
    return {
        count: obs.length,
        logLoss: Math.round((ll / obs.length) * 10000) / 10000,
        brier: Math.round((brier / obs.length) * 10000) / 10000,
        ece: Math.round(ece * 10000) / 10000,
        meanPredicted: Math.round((sumR / obs.length) * 1000) / 1000,
        meanActual: Math.round((sumY / obs.length) * 1000) / 1000,
        bins,
    };
}

/**
 * Pure-JS personal FSRS optimizer. Replays chronological item review histories
 * and fits the three highest-leverage personal parameters [W8_GAIN, W11_FAIL_BASE,
 * W10_R_SALIENCE] via L2-regularized coordinate descent to minimize binary
 * cross-entropy (log-loss) against your real recall outcomes.
 *
 * Safe by design: requires ≥ minTransitions (default 60) spaced review pairs
 * (Δt ≥ 0.25d), clamps every parameter inside empirically safe bounds, and
 * rejects updates that don't strictly improve loss.
 *
 * @param {object[]} items questions and/or flashcards
 * @param {object} [opts] { minTransitions?:number, maxIters?:number, reg?:number }
 * @returns {{ok:boolean, reason?:string, trainedOn:number, lossBefore:number|null, lossAfter:number|null, params:object}}
 */
export function optimizeFsrsParams(items, opts) {
    const o = opts || {};
    const minTransitions = Math.max(10, _num(o.minTransitions, 60));
    const maxIters = Math.max(5, Math.min(40, _num(o.maxIters, 18)));
    const reg = Math.max(0, _num(o.reg, 0.015));

    const sequences = [];
    let transitionCount = 0;
    if (Array.isArray(items)) {
        for (const it of items) {
            if (!it || !Array.isArray(it.historyLogs) || it.historyLogs.length < 2) continue;
            const logs = it.historyLogs
                .map(l => ({
                    ts: l && l.timestamp ? Date.parse(l.timestamp) : NaN,
                    correct: String((l && l.result) || '') === 'correct',
                    rating: Number(l && l.rating),
                    performanceQ: l && l.performanceQ,
                }))
                .filter(l => Number.isFinite(l.ts))
                .sort((a, b) => a.ts - b.ts);
            if (logs.length < 2) continue;
            let usable = 0;
            for (let i = 1; i < logs.length; i++) {
                if ((logs[i].ts - logs[i - 1].ts) / MS_PER_DAY >= 0.25) usable++;
            }
            if (usable > 0) {
                sequences.push(logs);
                transitionCount += usable;
            }
        }
    }

    const baseParams = {
        W8_GAIN: P.W8_GAIN,
        W11_FAIL_BASE: P.W11_FAIL_BASE,
        W10_R_SALIENCE: P.W10_R_SALIENCE,
    };

    if (transitionCount < minTransitions) {
        return {
            ok: false,
            reason: `Need at least ${minTransitions} spaced reviews to personalize (have ${transitionCount})`,
            trainedOn: transitionCount,
            lossBefore: null,
            lossAfter: null,
            params: baseParams,
        };
    }

    const evalLoss = (cand) => {
        let ll = 0;
        let n = 0;
        for (const seq of sequences) {
            const sim = {};
            for (let i = 0; i < seq.length; i++) {
                const ev = seq[i];
                const res = updateMemoryOnReview(sim, {
                    correct: ev.correct,
                    rating: (ev.rating >= 1 && ev.rating <= 4) ? ev.rating : undefined,
                    performanceQ: ev.performanceQ,
                    nowMs: ev.ts,
                    isFirstReview: i === 0,
                    params: cand,
                });
                if (i > 0 && (ev.ts - seq[i - 1].ts) / MS_PER_DAY >= 0.25) {
                    const r = _clamp(res.rBefore, 1e-4, 1 - 1e-4);
                    const y = ev.correct ? 1 : 0;
                    ll += -(y * Math.log(r) + (1 - y) * Math.log(1 - r));
                    n++;
                }
                sim.lastReviewedAt = new Date(ev.ts).toISOString();
            }
        }
        const dataLoss = n > 0 ? ll / n : Infinity;
        const l2 = reg * (
            Math.pow(cand.W8_GAIN - P.W8_GAIN, 2) +
            Math.pow(cand.W11_FAIL_BASE - P.W11_FAIL_BASE, 2) +
            Math.pow(cand.W10_R_SALIENCE - P.W10_R_SALIENCE, 2)
        );
        return { total: dataLoss + l2, dataLoss };
    };

    const bounds = {
        W8_GAIN: [0.6, 2.4],
        W11_FAIL_BASE: [0.7, 3.5],
        W10_R_SALIENCE: [0.4, 1.8],
    };
    const keys = Object.keys(bounds);
    const cur = { ...baseParams };
    const startEval = evalLoss(cur);
    let bestTotal = startEval.total;
    let bestData = startEval.dataLoss;
    let step = 0.25;

    for (let iter = 0; iter < maxIters; iter++) {
        let improved = false;
        for (const k of keys) {
            const [lo, hi] = bounds[k];
            for (const dir of [-1, 1]) {
                const nextVal = _clamp(cur[k] + dir * step, lo, hi);
                if (Math.abs(nextVal - cur[k]) < 1e-6) continue;
                const trial = { ...cur, [k]: nextVal };
                const ev = evalLoss(trial);
                if (ev.total + 1e-6 < bestTotal) {
                    cur[k] = nextVal;
                    bestTotal = ev.total;
                    bestData = ev.dataLoss;
                    improved = true;
                }
            }
        }
        if (!improved) {
            step *= 0.5;
            if (step < 0.015) break;
        }
    }

    const improvedEnough = bestData < startEval.dataLoss - 1e-4;
    return {
        ok: true,
        trainedOn: transitionCount,
        lossBefore: Math.round(startEval.dataLoss * 10000) / 10000,
        lossAfter: Math.round((improvedEnough ? bestData : startEval.dataLoss) * 10000) / 10000,
        params: improvedEnough
            ? {
                W8_GAIN: Math.round(cur.W8_GAIN * 10000) / 10000,
                W11_FAIL_BASE: Math.round(cur.W11_FAIL_BASE * 10000) / 10000,
                W10_R_SALIENCE: Math.round(cur.W10_R_SALIENCE * 10000) / 10000,
            }
            : baseParams,
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// Chapter aggregation
// ─────────────────────────────────────────────────────────────────────────────

/** Item weight — qElo-weighted with a sane floor so fresh rows never zero out. */
function _itemWeight(q) {
    const e = _num(q && q.qElo, 1200);
    return Math.max(200, e);
}

/** Weighted mean retention of `items`, optionally projected `daysAhead`. */
export function weightedRetention(items, daysAhead, nowMs) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const now = _num(nowMs, Date.now());
    let wSum = 0, rSum = 0;
    for (const q of items) {
        const w = _itemWeight(q);
        rSum += w * retrievabilityAt(q, now + Math.max(0, _num(daysAhead, 0)) * MS_PER_DAY);
        wSum += w;
    }
    return wSum > 0 ? rSum / wSum : null;
}

export const RETENTION_CRITICAL = 0.80;   // "exam-ready" threshold
const MAX_FORECAST_HORIZON_DAYS = 730;

/**
 * Full chapter memory statistics for the Decay Grid v2.
 *
 * COVERAGE-AWARE BY CONSTRUCTION. `items` is the chapter's REVIEWED set (rows
 * carrying review evidence) and `opts.universe` is EVERY question in the
 * chapter. Health is the weighted mean retention over the WHOLE chapter:
 *
 *   health = Σ_all ( w_i · R_i ) / Σ_all ( w_i ) × 100,   R_i = 0 if unreviewed
 *
 * An item with no review record contributes ZERO — not "just seen at Δt=0".
 * That single term is what makes an untouched chapter read as untouched: you
 * cannot answer what you have never studied, so 6 reviewed items inside a
 * 79-question chapter cap the chapter near 6/79 instead of reporting the
 * handful you happened to touch. Retention and coverage stay separable for the
 * UI (the grid draws coverage as its rail and retention as its stroke) because
 * both factors are returned, but only their product drives `health`.
 *
 * `opts.universe` is REQUIRED — omitting it silently reverts to the
 * coverage-blind reading this replaced, so there is no default to fall into.
 *
 * @param {object[]} items  reviewed questions belonging to one chapter
 * @param {object} opts     { universe: object[], examDateMs?:number, nowMs?:number }
 * @returns {{count:number, health:number, retention:number, coverage:number,
 *             forecastHealth:number|null, forecastRetention:number|null,
 *             criticalDays:number, weakest:{id:string,R:number}|null}|null}
 */
export function chapterMemoryStats(items, opts) {
    if (!Array.isArray(items) || items.length === 0) return null;
    const o = opts || {};
    const universe = Array.isArray(o.universe) ? o.universe : null;
    if (!universe || universe.length === 0) return null;
    const now = _num(o.nowMs, Date.now());

    const retention01 = weightedRetention(items, 0, now);
    if (retention01 == null) return null;

    // Coverage: reviewed weight over the whole chapter's weight. Weight-based
    // (not a raw count) so a chapter's qElo spread cannot masquerade as progress.
    let wUniverse = 0;
    for (const q of universe) wUniverse += _itemWeight(q);
    let wReviewed = 0;
    for (const q of items) wReviewed += _itemWeight(q);
    const coverage = wUniverse > 0 ? Math.min(1, wReviewed / wUniverse) : 0;

    // Forecast projects the REVIEWED set forward over the SAME universe
    // denominator: material never studied stays at zero on exam day, because
    // decay alone will not teach it.
    let forecastHealth = null;
    let forecastRetention = null;
    if (typeof o.examDateMs === 'number' && isFinite(o.examDateMs)) {
        const daysToExam = Math.max(0, (o.examDateMs - now) / MS_PER_DAY);
        const projected = weightedRetention(items, daysToExam, now);
        forecastRetention = projected == null ? null : projected * 100;
        forecastHealth = coverage > 0 ? (projected || 0) * coverage * 100 : 0;
    }

    // Days until the RETENTION of what you actually learned crosses the critical
    // line — a pure decay horizon over the reviewed set. Folding coverage in here
    // would pin every under-covered chapter to "now" and destroy the signal the
    // horizon exists to carry.
    let criticalDays = retention01 < RETENTION_CRITICAL ? 0 : Infinity;
    if (criticalDays === Infinity) {
        let lo = 0, hi = MAX_FORECAST_HORIZON_DAYS;
        if (weightedRetention(items, hi, now) >= RETENTION_CRITICAL) {
            criticalDays = Infinity; // rock solid beyond horizon
        } else {
            for (let i = 0; i < 40; i++) {
                const mid = (lo + hi) / 2;
                if (weightedRetention(items, mid, now) < RETENTION_CRITICAL) hi = mid; else lo = mid;
            }
            criticalDays = hi;
        }
    }
    let weakest = null;
    for (const q of items) {
        const R = retrievabilityAt(q, now);
        if (!weakest || R < weakest.R) weakest = { id: String(q.id), R };
    }
    return {
        count: items.length,
        total: universe.length,
        health: retention01 * coverage * 100,
        retention: retention01 * 100,
        coverage,
        forecastHealth,
        forecastRetention,
        criticalDays,
        weakest,
    };
}