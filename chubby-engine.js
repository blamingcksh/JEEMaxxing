/**
 * chubby-engine.js — Pure, zero-DOM query, routing, evidence-packing, and
 * validation engine for CHUBBY (strictly read-only AI mode).
 *
 * Designed on the same pure contract as report.js and cortex.js:
 * runs identically in Node smoke tests and in the browser.
 */

import {
    ELO_BANDS,
    getEloBand,
    getDueStatus,
    todayLocalKey,
    normSubjKey,
    isMockQuestion,
} from './storage.js';
import {
    parseFrictionTypes,
    buildMistakeReport,
} from './report.js';

export const CHUBBY_INTENTS = [
    'find_questions',
    'rank_chapters',
    'stat_readout',
    'trend',
    'revision_due',
    'heartbeat_status',
    'explain',
    'plan',
    'compare',
    'refine_previous',
    'unsupported',
];

export const REASONING_INTENTS = new Set(['explain', 'plan', 'compare']);

export const DEFAULT_FILTERS = Object.freeze({
    intent: 'find_questions',
    subject: 'any',
    chapter: 'any',
    metric: 'total_time',
    sort: 'desc',
    range: 'all',
    resultFilter: 'any',
    tierFilter: 'any',
    mistakeTag: 'any',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_MISTAKE_TAGS = ['calculation', 'conceptual', 'misread', 'CALC', 'CONCEPT', 'FORMULA', 'APPROACH'];

// ── Pure Question Telemetry Helpers ──────────────────────────────────────────

/**
 * Exact parity with app.js _firstAttemptResult(q):
 * 1. q.firstAttemptResult (locked on first practice)
 * 2. earliest q.historyLogs entry result
 * 3. legacy q.status fallback
 */
export function firstAttemptResult(q) {
    if (!q || typeof q !== 'object') return null;
    if (q.firstAttemptResult === 'correct' || q.firstAttemptResult === 'incorrect') {
        return q.firstAttemptResult;
    }
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) {
        let earliest = q.historyLogs[0];
        let earliestMs = earliest && earliest.timestamp ? Date.parse(earliest.timestamp) : Infinity;
        for (const log of q.historyLogs) {
            if (!log || !log.timestamp) continue;
            const ms = Date.parse(log.timestamp);
            if (Number.isFinite(ms) && ms < earliestMs) {
                earliest = log;
                earliestMs = ms;
            }
        }
        if (earliest && (earliest.result === 'correct' || earliest.result === 'incorrect')) {
            return earliest.result;
        }
    }
    if (q.status === 'solved') return 'correct';
    if (q.status === 'wrong' || q.status === 'error') return 'incorrect';
    return null;
}

export function getQuestionTimestampMs(q) {
    if (!q || typeof q !== 'object') return 0;
    const candidates = [
        q.lastSolvedAt,
        q.lastReviewedAt,
        q.lastAttempted,
        q.srUpdatedAt,
    ];
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) {
        const lastLog = q.historyLogs[q.historyLogs.length - 1];
        if (lastLog && lastLog.timestamp) candidates.unshift(lastLog.timestamp);
    }
    candidates.push(q.createdAt);
    for (const c of candidates) {
        if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
        if (typeof c === 'string' && c.trim()) {
            const ms = Date.parse(c);
            if (Number.isFinite(ms) && ms > 0) return ms;
        }
    }
    return 0;
}

/**
 * Anti-cheat gate: only questions the user has already attempted/logged
 * may expose text, mistake notes, or tags to Gemini Hydrogen.
 */
export function isQuestionSolvedOrLogged(q) {
    if (!q || typeof q !== 'object') return false;
    if (q.status === 'solved' || q.status === 'wrong' || q.status === 'error') return true;
    if (q.firstAttemptResult === 'correct' || q.firstAttemptResult === 'incorrect') return true;
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) return true;
    if (q.lastSolvedAt || q.lastReviewedAt || q.errorReason) return true;
    return false;
}

export function getTierCode(q) {
    const band = getEloBand(Number(q && q.qElo));
    if (!band) return 'Unrated';
    return band.split('_')[0]; // 'T1'..'T7'
}

function matchesTierFilter(q, tierFilter) {
    if (!tierFilter || tierFilter === 'any') return true;
    const code = getTierCode(q);
    if (tierFilter === 'T1_T2') return code === 'T1' || code === 'T2';
    if (tierFilter === 'T3_T4') return code === 'T3' || code === 'T4';
    if (tierFilter === 'T5_PLUS') return code === 'T5' || code === 'T6' || code === 'T7';
    if (tierFilter === 'T5') return code === 'T5';
    if (tierFilter === 'T6_T7') return code === 'T6' || code === 'T7';
    return true;
}

function matchesRangeFilter(q, range, { todayKey, nowMs, mesocycleStartMs }) {
    if (!range || range === 'all') return true;
    const ts = getQuestionTimestampMs(q);
    if (!ts) return false;
    if (range === 'today') {
        return todayLocalKey(new Date(ts)) === todayKey;
    }
    if (range === '7d') {
        return ts >= (nowMs - 7 * DAY_MS);
    }
    if (range === '30d') {
        return ts >= (nowMs - 30 * DAY_MS);
    }
    if (range === 'mesocycle') {
        const start = Number.isFinite(mesocycleStartMs) && mesocycleStartMs > 0
            ? mesocycleStartMs
            : (nowMs - 28 * DAY_MS);
        return ts >= start;
    }
    return true;
}

function collectQuestionMistakes(q) {
    const tokens = [];
    if (q && q.errorReason) tokens.push(String(q.errorReason).toLowerCase());
    if (q && Array.isArray(q.historyLogs)) {
        for (const log of q.historyLogs) {
            if (!log) continue;
            for (const f of parseFrictionTypes(log.frictionTypes)) {
                tokens.push(String(f));
            }
        }
    }
    if (q && Array.isArray(q.tags)) {
        for (const t of q.tags) {
            if (t) tokens.push(String(t));
        }
    }
    return tokens;
}

function matchesMistakeTag(q, mistakeTag) {
    if (!mistakeTag || mistakeTag === 'any') return true;
    const needle = String(mistakeTag).toLowerCase().trim();
    const tokens = collectQuestionMistakes(q);
    return tokens.some(t => {
        const low = t.toLowerCase();
        if (low === needle) return true;
        if (needle === 'calculation' && low === 'calc') return true;
        if (needle === 'calc' && low === 'calculation') return true;
        if (needle === 'conceptual' && low === 'concept') return true;
        if (needle === 'concept' && low === 'conceptual') return true;
        return low.includes(needle);
    });
}

function matchesResultFilter(q, resultFilter, chapterAvgSecs) {
    if (!resultFilter || resultFilter === 'any') return true;
    const first = firstAttemptResult(q);
    const due = getDueStatus(q);
    if (resultFilter === 'wrong') {
        return q.status === 'wrong' || q.status === 'error' || first === 'incorrect' || Boolean(q.errorReason);
    }
    if (resultFilter === 'correct') {
        return q.status === 'solved' || first === 'correct';
    }
    if (resultFilter === 'due') {
        return (due.status === 'ready' || due.status === 'due_soon') && !q.isMastered;
    }
    if (resultFilter === 'incubating') {
        return Boolean(q._hbIncubating || Number(q._hbIncubateAdvanceRatio) > 0);
    }
    if (resultFilter === 'slow_2x') {
        return Number(q.timeTaken) > 0 && chapterAvgSecs > 0 && Number(q.timeTaken) >= (2 * chapterAvgSecs);
    }
    return true;
}

export function formatDurationCompact(totalSecs) {
    const secs = Math.max(0, Math.round(Number(totalSecs) || 0));
    if (secs >= 3600) {
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        return `${h}h ${String(m).padStart(2, '0')}m`;
    }
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

export function collectBankMeta(questions, appChapters) {
    const chapterSet = new Set();
    const tagSet = new Set(BASE_MISTAKE_TAGS);
    if (appChapters && typeof appChapters === 'object') {
        for (const subj of ['physics', 'chemistry', 'maths']) {
            const list = appChapters[subj];
            if (Array.isArray(list)) {
                for (const c of list) {
                    if (c && String(c).trim()) chapterSet.add(String(c).trim());
                }
            }
        }
    }
    for (const q of (Array.isArray(questions) ? questions : [])) {
        if (!q || isMockQuestion(q)) continue;
        if (q.chapter && String(q.chapter).trim()) chapterSet.add(String(q.chapter).trim());
        if (q.errorReason) tagSet.add(String(q.errorReason).trim());
        if (Array.isArray(q.tags)) {
            for (const t of q.tags) {
                if (t && String(t).trim()) tagSet.add(String(t).trim());
            }
        }
    }
    return {
        chapters: Array.from(chapterSet).sort((a, b) => a.localeCompare(b)),
        tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
    };
}

// ── Decision-1 Router Payload & Response Parsing ─────────────────────────────

/**
 * Build a single batched POST /v1beta/decisions payload for routing a user prompt.
 * Every choice criteria map strictly satisfies 2 <= keys <= 255.
 */
export function buildRouterPayload(prompt, opts = {}) {
    const cleanPrompt = String(prompt || '').trim();
    const rawChapters = Array.isArray(opts.chapters) ? opts.chapters : [];
    const rawTags = Array.isArray(opts.tags) ? opts.tags : BASE_MISTAKE_TAGS;
    const prev = opts.prevFilters || null;

    const chapterKeyMap = {};
    const chapterCriteria = {
        any: 'No specific chapter requested; include all chapters.',
        TOP_BY_METRIC: 'User refers dynamically to whichever chapter ranks highest on the metric (e.g., "chapter I spend the most time on", "most wrong chapter").',
        BOTTOM_BY_METRIC: 'User refers dynamically to whichever chapter ranks lowest on the metric (e.g., "worst accuracy chapter", "fastest chapter").',
    };
    const cappedChapters = rawChapters.filter(Boolean).slice(0, 245);
    cappedChapters.forEach((ch, idx) => {
        const key = `ch_${idx}`;
        chapterKeyMap[key] = ch;
        chapterCriteria[key] = `Exact chapter: ${ch}`;
    });

    const tagKeyMap = {};
    const tagCriteria = {
        any: 'No specific mistake tag or error type filter requested.',
    };
    const seenTags = new Set(['any']);
    let tIdx = 0;
    for (const rawTag of [...BASE_MISTAKE_TAGS, ...rawTags]) {
        const t = String(rawTag || '').trim();
        if (!t || seenTags.has(t.toLowerCase())) continue;
        seenTags.add(t.toLowerCase());
        if (tIdx >= 245) break;
        const key = `tag_${tIdx++}`;
        tagKeyMap[key] = t;
        tagCriteria[key] = `Mistake or topic tag: ${t}`;
    }

    const inputText = prev
        ? `User prompt: "${cleanPrompt}"\nPrevious active filters: ${JSON.stringify(prev)}`
        : `User prompt: "${cleanPrompt}"`;

    const payload = {
        model: 'gemini-decision-1',
        input: inputText,
        questions: {
            intent: {
                type: 'choice',
                instructions: 'Classify the user query intent for a JEE study stats & question bank assistant.',
                criteria: {
                    find_questions: 'User wants a list of specific questions matching filters or from a top/bottom chapter.',
                    rank_chapters: 'User wants chapters ranked/compared in a table by time, accuracy, or errors.',
                    stat_readout: 'User wants summary stats or counts across their bank.',
                    trend: 'User wants daily or multi-day progress/time trend over days.',
                    revision_due: 'User asks which questions or chapters are due for spaced-repetition revision.',
                    heartbeat_status: 'User asks about Heartbeat survival clock, remaining hours, daily targets, Pact minutes, or sleep seal.',
                    explain: 'User asks WHY something is happening or asks to explain a pattern/mistake.',
                    plan: 'User asks for a study plan, schedule, or priority strategy.',
                    compare: 'User asks to compare two time windows, subjects, or chapters with reasoning.',
                    refine_previous: 'User modifies the previous query ("only the wrong ones", "now in Maths", "switch to average").',
                    unsupported: 'Prompt is unrelated to JEE study data, stats, questions, or Heartbeat.',
                },
            },
            subject: {
                type: 'choice',
                instructions: 'Which JEE subject does the prompt target?',
                criteria: {
                    any: 'All three subjects or unspecified.',
                    physics: 'Physics.',
                    chemistry: 'Chemistry (Organic, Inorganic, Physical).',
                    maths: 'Mathematics.',
                },
            },
            chapter: {
                type: 'choice',
                instructions: 'Which chapter does the prompt ask for, or does it ask for the top/bottom ranked chapter?',
                criteria: chapterCriteria,
            },
            metric: {
                type: 'choice',
                instructions: 'Which quantitative metric should rank or sort results?',
                criteria: {
                    total_time: 'Total cumulative time spent.',
                    avg_time: 'Average time spent per question.',
                    accuracy: 'First-attempt accuracy percentage.',
                    attempts: 'Number of questions or attempts.',
                    wrong_count: 'Count of wrong/flagged mistakes.',
                    qelo: 'Difficulty rating (qElo / tier).',
                    time_vs_avg: 'Time relative to the chapter average.',
                },
            },
            sort: {
                type: 'choice',
                instructions: 'Sort direction requested by the user.',
                criteria: {
                    desc: 'Highest / slowest / most / worst mistakes first.',
                    asc: 'Lowest / fastest / least / worst accuracy first.',
                },
            },
            range: {
                type: 'choice',
                instructions: 'Time window requested by the user.',
                criteria: {
                    all: 'All time / unspecified.',
                    today: 'Today only.',
                    '7d': 'Last 7 days / this week.',
                    '30d': 'Last 30 days / this month.',
                    mesocycle: 'Current 28-day mesocycle.',
                },
            },
            result_filter: {
                type: 'choice',
                instructions: 'Question outcome or status filter.',
                criteria: {
                    any: 'All statuses.',
                    wrong: 'Wrong, flagged, or error-vault questions.',
                    correct: 'Solved / correct questions.',
                    due: 'Due for spaced-repetition revision.',
                    incubating: 'Skipped/incubating questions.',
                    slow_2x: 'Questions taking >= 2x the chapter average time.',
                },
            },
            tier_filter: {
                type: 'choice',
                instructions: 'Difficulty tier filter (T1-T7).',
                criteria: {
                    any: 'Any difficulty tier.',
                    T1_T2: 'Easy / Foundation / Core Mains (T1-T2).',
                    T3_T4: 'Standard Mains / Adv Easy (T3-T4).',
                    T5_PLUS: 'Hard / JEE Advanced / Elite / Olympiad (T5+).',
                    T6_T7: 'Elite / Olympiad only (T6-T7).',
                },
            },
            mistake_tag: {
                type: 'choice',
                instructions: 'Specific mistake tag or friction type filter.',
                criteria: tagCriteria,
            },
            needs_reasoning: {
                type: 'noul',
                instructions: 'Does answering require free-form explanation, comparison prose, or a custom study plan (true) rather than deterministic stats/question lookup (false)?',
            },
            refines_previous: {
                type: 'noul',
                instructions: 'Is this prompt a short follow-up refining the previous query rather than a brand new topic?',
            },
        },
    };

    return { payload, chapterKeyMap, tagKeyMap };
}

function getChoiceProb(ans, key) {
    if (!ans || !ans.probabilities) return 0;
    return Number(ans.probabilities[key]) || 0;
}

/**
 * Parse a /v1beta/decisions response into normalized router output.
 */
export function parseRouterResponse(apiResponse, opts = {}) {
    const answers = (apiResponse && apiResponse.answers) || {};
    const chapterKeyMap = opts.chapterKeyMap || {};
    const tagKeyMap = opts.tagKeyMap || {};
    const prev = opts.prevFilters || null;

    const intentAns = answers.intent || {};
    const subjAns = answers.subject || {};
    const chapAns = answers.chapter || {};
    const metricAns = answers.metric || {};
    const sortAns = answers.sort || {};
    const rangeAns = answers.range || {};
    const resAns = answers.result_filter || {};
    const tierAns = answers.tier_filter || {};
    const tagAns = answers.mistake_tag || {};
    const reasonAns = answers.needs_reasoning || {};
    const refineAns = answers.refines_previous || {};

    let rawChapter = chapAns.choice || 'any';
    if (chapterKeyMap[rawChapter]) rawChapter = chapterKeyMap[rawChapter];

    let rawTag = tagAns.choice || 'any';
    if (tagKeyMap[rawTag]) rawTag = tagKeyMap[rawTag];

    const picked = {
        intent: CHUBBY_INTENTS.includes(intentAns.choice) ? intentAns.choice : 'find_questions',
        subject: subjAns.choice || 'any',
        chapter: rawChapter,
        metric: metricAns.choice || 'total_time',
        sort: sortAns.choice === 'asc' ? 'asc' : 'desc',
        range: rangeAns.choice || 'all',
        resultFilter: resAns.choice || 'any',
        tierFilter: tierAns.choice || 'any',
        mistakeTag: rawTag,
    };

    const refinesPrev = Boolean(
        prev && (
            Number(refineAns.noul) >= 0.6 ||
            picked.intent === 'refine_previous'
        )
    );

    const filters = refinesPrev
        ? mergeFiltersWithPrev(prev, picked)
        : picked;

    if (filters.intent === 'refine_previous') {
        filters.intent = (prev && prev.intent && prev.intent !== 'refine_previous')
            ? prev.intent
            : 'find_questions';
    }

    const needsReasoning = Number(reasonAns.noul) >= 0.6 || REASONING_INTENTS.has(filters.intent);
    const lane = (filters.intent === 'unsupported')
        ? 'exact'
        : (needsReasoning ? 'synthesis' : 'exact');

    const confidences = {
        intent: Number(intentAns.confidence ?? getChoiceProb(intentAns, intentAns.choice)) || 0.8,
        metric: Number(metricAns.confidence ?? getChoiceProb(metricAns, metricAns.choice)) || 0.8,
        chapter: Number(chapAns.confidence ?? getChoiceProb(chapAns, chapAns.choice)) || 0.8,
        needsReasoning: Number(reasonAns.noul) || 0,
    };

    // Ambiguity handling: surface quick chips when metric or intent confidence is low
    const disambiguationChips = [];
    const totalP = getChoiceProb(metricAns, 'total_time');
    const avgP = getChoiceProb(metricAns, 'avg_time');
    if (
        (filters.metric === 'total_time' || filters.metric === 'avg_time') &&
        (confidences.metric < 0.62 || (totalP > 0.25 && avgP > 0.25 && Math.abs(totalP - avgP) < 0.25))
    ) {
        disambiguationChips.push(
            { label: 'TOTAL TIME', patch: { metric: 'total_time', sort: 'desc' } },
            { label: 'AVG / QUESTION', patch: { metric: 'avg_time', sort: 'desc' } }
        );
    }

    return {
        lane,
        filters,
        confidences,
        disambiguationChips,
        refinedFromPrev: refinesPrev,
    };
}

function mergeFiltersWithPrev(prev, next) {
    const merged = { ...DEFAULT_FILTERS, ...prev };
    if (next.intent && next.intent !== 'refine_previous') merged.intent = next.intent;
    if (next.subject && next.subject !== 'any') merged.subject = next.subject;
    if (next.chapter && next.chapter !== 'any') merged.chapter = next.chapter;
    if (next.metric && next.metric !== DEFAULT_FILTERS.metric) merged.metric = next.metric;
    if (next.range && next.range !== 'all') merged.range = next.range;
    if (next.resultFilter && next.resultFilter !== 'any') merged.resultFilter = next.resultFilter;
    if (next.tierFilter && next.tierFilter !== 'any') merged.tierFilter = next.tierFilter;
    if (next.mistakeTag && next.mistakeTag !== 'any') merged.mistakeTag = next.mistakeTag;
    if (next.sort) merged.sort = next.sort;
    return merged;
}

// ── Deterministic Local Router (Offline & Zero-Key Fallback) ─────────────────

function findBestChapterMatch(lowPrompt, chapters) {
    if (!Array.isArray(chapters) || chapters.length === 0) return null;
    // Prefer longest exact substring match first
    const sorted = [...chapters].sort((a, b) => b.length - a.length);
    for (const ch of sorted) {
        const cl = ch.toLowerCase();
        if (cl.length >= 3 && lowPrompt.includes(cl)) return ch;
    }
    // Check partial aliases like "rotation" -> "Rotational Mechanics", "electro" -> "Electrostatics"
    const words = lowPrompt.split(/[^a-z0-9]+/).filter(w => w.length >= 5);
    for (const w of words) {
        const hit = sorted.find(ch => ch.toLowerCase().includes(w));
        if (hit) return hit;
    }
    return null;
}

export function routeLocally(prompt, opts = {}) {
    const text = String(prompt || '').trim();
    const low = text.toLowerCase();
    const chapters = Array.isArray(opts.chapters) ? opts.chapters : [];
    const tags = Array.isArray(opts.tags) ? opts.tags : BASE_MISTAKE_TAGS;
    const prev = opts.prevFilters || null;

    // Follow-up refinements like "only the wrong ones", "now maths", "avg instead"
    const isShortFollowup = Boolean(prev) && (
        text.split(/\s+/).length <= 7 &&
        /\b(only|now|switch|instead|same|wrong ones|solved ones|average|avg|total|physics|chemistry|maths|math|today|week)\b/i.test(low)
    );

    const filters = { ...DEFAULT_FILTERS };

    // Subject detection
    if (/\b(physics|phys|phy)\b/i.test(low)) filters.subject = 'physics';
    else if (/\b(chemistry|chem|organic|inorganic|physical chem)\b/i.test(low)) filters.subject = 'chemistry';
    else if (/\b(maths|math|mathematics)\b/i.test(low)) filters.subject = 'maths';

    // Range detection
    if (/\b(today|tonight)\b/i.test(low)) filters.range = 'today';
    else if (/\b(7d|7 days|this week|last week|week|weekly)\b/i.test(low)) filters.range = '7d';
    else if (/\b(30d|30 days|this month|last month|month)\b/i.test(low)) filters.range = '30d';
    else if (/\b(mesocycle|cycle)\b/i.test(low)) filters.range = 'mesocycle';

    // Tier detection
    if (/\b(t5\+|t5\s*plus|hard|advanced|t5 and above)\b/i.test(low)) filters.tierFilter = 'T5_PLUS';
    else if (/\b(t6|t7|elite|olympiad)\b/i.test(low)) filters.tierFilter = 'T6_T7';
    else if (/\b(t1|t2|easy|foundation)\b/i.test(low)) filters.tierFilter = 'T1_T2';
    else if (/\b(t3|t4|mains)\b/i.test(low)) filters.tierFilter = 'T3_T4';

    // Result filter detection
    if (/\b(2x|twice|double|more than 2|slower than avg)\b/i.test(low)) filters.resultFilter = 'slow_2x';
    else if (/\b(wrong|incorrect|mistake|mistakes|error|errors|failed|flagged)\b/i.test(low)) filters.resultFilter = 'wrong';
    else if (/\b(due|revision|revise|review|spaced repetition|sr)\b/i.test(low)) filters.resultFilter = 'due';
    else if (/\b(incubat|skipped)\b/i.test(low)) filters.resultFilter = 'incubating';
    else if (/\b(correct|solved|verified)\b/i.test(low)) filters.resultFilter = 'correct';

    // Mistake tag detection
    for (const t of tags) {
        const tl = String(t).toLowerCase();
        if (tl.length >= 4 && new RegExp(`\\b${tl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(low)) {
            filters.mistakeTag = t;
            break;
        }
    }

    // Chapter match
    const matchedChap = findBestChapterMatch(low, chapters);
    if (matchedChap) filters.chapter = matchedChap;

    // Metric & Sort
    if (/\b(avg|average|per question|mean time)\b/i.test(low)) {
        filters.metric = 'avg_time';
        filters.sort = /\b(fast|fastest|lowest|least|quickest)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(accuracy|hit rate|score)\b/i.test(low)) {
        filters.metric = 'accuracy';
        filters.sort = /\b(worst|lowest|bad|weakest|poor)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(qelo|hardest|toughest|elo|difficulty)\b/i.test(low)) {
        filters.metric = 'qelo';
        filters.sort = /\b(easiest|lowest)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(slow|slowest|most time|longest|spend the most|spent the most|time)\b/i.test(low)) {
        filters.metric = 'total_time';
        filters.sort = /\b(fast|fastest|least)\b/i.test(low) ? 'asc' : 'desc';
        if (/\b(slowest questions?|longest questions?)\b/i.test(low)) {
            filters.metric = 'avg_time';
        }
    } else if (/\b(most wrong|most mistakes|worst mistakes)\b/i.test(low)) {
        filters.metric = 'wrong_count';
        filters.sort = 'desc';
    }

    // Dynamic chapter ("chapter I spend the most time on")
    if (!matchedChap && /\b(chapter|topic)\b.*\b(most|highest|longest|worst|lowest|best|least)\b|\b(most|highest|worst|lowest)\b.*\b(chapter|topic)\b/i.test(low)) {
        const wantsBottom = /\b(worst|lowest|least|weakest|fastest)\b/i.test(low) && filters.metric !== 'wrong_count';
        filters.chapter = wantsBottom ? 'BOTTOM_BY_METRIC' : 'TOP_BY_METRIC';
    }

    // Intent classification
    const wantsReasoning = /\b(why|explain|reason|pattern|plan|schedule|strategy|compare|what changed|advice|suggest|how do i fix|how should i)\b/i.test(low);
    if (wantsReasoning) {
        if (/\b(plan|schedule|next \d+ hour|target|strategy)\b/i.test(low)) filters.intent = 'plan';
        else if (/\b(compare|vs|versus|changed)\b/i.test(low)) filters.intent = 'compare';
        else filters.intent = 'explain';
    } else if (/\b(heartbeat|clock|reservoir|hours left|sleep|pact|target|quota|survive|deload|wipe|leash|vitals)\b/i.test(low)) {
        filters.intent = 'heartbeat_status';
    } else if (/\b(trend|daily|per day|over the last|last \d+ days|history)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'trend';
    } else if (/\b(rank|which chapters?|table|breakdown|chapters by|worst.*chapters?|best.*chapters?)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'rank_chapters';
    } else if (filters.resultFilter === 'due' && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'revision_due';
    } else if (/\b(stats|summary|overview|how am i doing|accuracy overall)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'stat_readout';
    } else {
        filters.intent = 'find_questions';
    }

    const finalFilters = isShortFollowup ? mergeFiltersWithPrev(prev, filters) : filters;
    const lane = REASONING_INTENTS.has(finalFilters.intent) ? 'synthesis' : 'exact';

    const disambiguationChips = [];
    if (
        (finalFilters.chapter === 'TOP_BY_METRIC' || finalFilters.intent === 'rank_chapters') &&
        (finalFilters.metric === 'total_time' || finalFilters.metric === 'avg_time')
    ) {
        disambiguationChips.push(
            { label: 'TOTAL TIME', patch: { metric: 'total_time', sort: 'desc' } },
            { label: 'AVG / QUESTION', patch: { metric: 'avg_time', sort: 'desc' } }
        );
    }

    return {
        lane,
        filters: finalFilters,
        confidences: { intent: 0.78, metric: 0.72, chapter: 0.78, needsReasoning: lane === 'synthesis' ? 0.85 : 0.1 },
        disambiguationChips,
        refinedFromPrev: isShortFollowup,
    };
}

// ── Pure JS Query Execution Engine (Deterministic, Zero Hallucinations) ──────

function computeChapterAggregates(questions) {
    const byChap = new Map();
    for (const q of questions) {
        const ch = (q.chapter && String(q.chapter).trim()) || 'Uncategorized';
        const subj = normSubjKey(q.subject);
        const key = `${subj}::${ch}`;
        let bucket = byChap.get(key);
        if (!bucket) {
            bucket = {
                key,
                subject: subj,
                chapter: ch,
                questions: [],
                totalCount: 0,
                timedCount: 0,
                totalTimeSecs: 0,
                firstAttempted: 0,
                firstCorrect: 0,
                wrongCount: 0,
                dueCount: 0,
                qEloSum: 0,
                qEloCount: 0,
                mistakeCounts: {},
            };
            byChap.set(key, bucket);
        }
        bucket.questions.push(q);
        bucket.totalCount += 1;

        const tt = Number(q.timeTaken) || 0;
        if (tt > 0) {
            bucket.timedCount += 1;
            bucket.totalTimeSecs += tt;
        }
        const first = firstAttemptResult(q);
        if (first === 'correct' || first === 'incorrect') {
            bucket.firstAttempted += 1;
            if (first === 'correct') bucket.firstCorrect += 1;
        }
        if (q.status === 'wrong' || q.status === 'error' || first === 'incorrect' || q.errorReason) {
            bucket.wrongCount += 1;
        }
        const due = getDueStatus(q);
        if ((due.status === 'ready' || due.status === 'due_soon') && !q.isMastered) {
            bucket.dueCount += 1;
        }
        const elo = Number(q.qElo);
        if (Number.isFinite(elo) && elo > 0) {
            bucket.qEloSum += elo;
            bucket.qEloCount += 1;
        }
        if (q.errorReason) {
            const m = String(q.errorReason).toLowerCase();
            bucket.mistakeCounts[m] = (bucket.mistakeCounts[m] || 0) + 1;
        }
    }

    const rows = [];
    for (const b of byChap.values()) {
        const avgTimeSecs = b.timedCount > 0 ? Math.round(b.totalTimeSecs / b.timedCount) : 0;
        const accuracyPct = b.firstAttempted > 0 ? Math.round((b.firstCorrect / b.firstAttempted) * 100) : null;
        const avgQElo = b.qEloCount > 0 ? Math.round(b.qEloSum / b.qEloCount) : null;
        let dominantMistake = null;
        let maxM = 0;
        for (const [m, c] of Object.entries(b.mistakeCounts)) {
            if (c > maxM) { maxM = c; dominantMistake = m; }
        }
        rows.push({
            subject: b.subject,
            chapter: b.chapter,
            totalCount: b.totalCount,
            timedCount: b.timedCount,
            totalTimeSecs: Math.round(b.totalTimeSecs),
            avgTimeSecs,
            firstAttempted: b.firstAttempted,
            firstCorrect: b.firstCorrect,
            accuracyPct,
            wrongCount: b.wrongCount,
            dueCount: b.dueCount,
            avgQElo,
            dominantMistake,
            questions: b.questions,
        });
    }
    return rows;
}

function metricValueForChapter(chRow, metric) {
    if (metric === 'total_time') return chRow.totalTimeSecs;
    if (metric === 'avg_time') return chRow.avgTimeSecs;
    if (metric === 'accuracy') return chRow.accuracyPct == null ? -1 : chRow.accuracyPct;
    if (metric === 'wrong_count') return chRow.wrongCount;
    if (metric === 'attempts') return chRow.firstAttempted || chRow.totalCount;
    if (metric === 'qelo') return chRow.avgQElo == null ? 0 : chRow.avgQElo;
    return chRow.totalTimeSecs;
}

function sortChaptersByMetric(chapterRows, metric, sortDir) {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...chapterRows].sort((a, b) => {
        // Put chapters without accuracy data at the end when sorting by accuracy
        if (metric === 'accuracy') {
            if (a.accuracyPct == null && b.accuracyPct == null) return 0;
            if (a.accuracyPct == null) return 1;
            if (b.accuracyPct == null) return -1;
        }
        const av = metricValueForChapter(a, metric);
        const bv = metricValueForChapter(b, metric);
        if (av !== bv) return (av - bv) * dir;
        return b.totalTimeSecs - a.totalTimeSecs;
    });
}

function questionSortValue(q, metric, chapterAvgMap) {
    const tt = Number(q.timeTaken) || 0;
    const key = `${normSubjKey(q.subject)}::${q.chapter || 'Uncategorized'}`;
    const chAvg = chapterAvgMap.get(key) || 0;
    if (metric === 'total_time' || metric === 'avg_time') return tt;
    if (metric === 'time_vs_avg') return chAvg > 0 ? (tt - chAvg) : tt;
    if (metric === 'qelo') return Number(q.qElo) || 0;
    if (metric === 'wrong_count') return (q.status === 'wrong' || q.status === 'error' || q.errorReason) ? 1 : 0;
    if (metric === 'accuracy') return firstAttemptResult(q) === 'correct' ? 1 : 0;
    return tt;
}

function mapQuestionRow(q, chapterAvgMap) {
    const subj = normSubjKey(q.subject);
    const ch = (q.chapter && String(q.chapter).trim()) || 'Uncategorized';
    const chAvgSecs = chapterAvgMap.get(`${subj}::${ch}`) || 0;
    const timeTaken = Math.max(0, Math.round(Number(q.timeTaken) || 0));
    const timeDeltaSecs = (timeTaken > 0 && chAvgSecs > 0) ? (timeTaken - chAvgSecs) : null;
    const timeRatio = (timeTaken > 0 && chAvgSecs > 0) ? Number((timeTaken / chAvgSecs).toFixed(2)) : null;
    const due = getDueStatus(q);
    const solved = isQuestionSolvedOrLogged(q);
    const rawSnippet = solved ? String(q.extractedText || '').replace(/\s+/g, ' ').trim() : '';
    const snippet = rawSnippet.length > 140 ? rawSnippet.slice(0, 137) + '...' : rawSnippet;
    return {
        id: String(q.id),
        subject: subj,
        chapter: ch,
        status: q.status || 'unsolved',
        firstResult: firstAttemptResult(q),
        timeTaken,
        chapterAvgSecs: chAvgSecs,
        timeDeltaSecs,
        timeRatio,
        qElo: Number.isFinite(Number(q.qElo)) ? Math.round(Number(q.qElo)) : null,
        tier: getTierCode(q),
        errorReason: q.errorReason || null,
        tags: Array.isArray(q.tags) ? q.tags.slice(0, 6) : [],
        dueStatus: due.status,
        dueLabel: due.label,
        isSolved: solved,
        snippet,
        timestampMs: getQuestionTimestampMs(q),
    };
}

export function executeQuery(rawFilters, dataSnapshot = {}) {
    const filters = { ...DEFAULT_FILTERS, ...(rawFilters || {}) };
    const nowMs = Number.isFinite(dataSnapshot.nowMs) ? dataSnapshot.nowMs : Date.now();
    const todayKey = dataSnapshot.todayKey || todayLocalKey(new Date(nowMs));
    const vitals = dataSnapshot.vitals || null;
    const forecast = dataSnapshot.forecast || null;
    const prescription = dataSnapshot.prescription || null;
    const mesocycleStartMs = vitals && vitals.mesocycle && vitals.mesocycle.cycleStartAt
        ? Date.parse(vitals.mesocycle.cycleStartAt)
        : null;

    const allQuestions = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && q.id != null && !isMockQuestion(q))
        : [];

    // 1. Base scope: subject + range + tier + mistakeTag
    const scopedQuestions = allQuestions.filter(q => {
        if (filters.subject !== 'any' && normSubjKey(q.subject) !== filters.subject) return false;
        if (!matchesRangeFilter(q, filters.range, { todayKey, nowMs, mesocycleStartMs })) return false;
        if (!matchesTierFilter(q, filters.tierFilter)) return false;
        if (!matchesMistakeTag(q, filters.mistakeTag)) return false;
        return true;
    });

    const chapterRowsAll = computeChapterAggregates(scopedQuestions);
    const chapterAvgMap = new Map(
        chapterRowsAll.map(r => [`${r.subject}::${r.chapter}`, r.avgTimeSecs])
    );

    // 2. Resolve dynamic TOP_BY_METRIC / BOTTOM_BY_METRIC or explicit chapter
    let resolvedChapter = null;
    let resolvedChapterSummary = null;
    let effectiveQuestions = scopedQuestions;

    if (filters.chapter === 'TOP_BY_METRIC' || filters.chapter === 'BOTTOM_BY_METRIC') {
        const dir = filters.chapter === 'BOTTOM_BY_METRIC'
            ? (filters.sort === 'asc' ? 'asc' : 'asc')
            : (filters.sort === 'asc' ? 'asc' : 'desc');
        // Exclude 0-time chapters if ranking by time so empty chapters don't win BOTTOM
        const rankPool = (filters.metric === 'total_time' || filters.metric === 'avg_time')
            ? chapterRowsAll.filter(r => r.timedCount > 0)
            : chapterRowsAll;
        const ranked = sortChaptersByMetric(rankPool.length ? rankPool : chapterRowsAll, filters.metric, dir);
        if (ranked.length > 0) {
            resolvedChapterSummary = ranked[0];
            resolvedChapter = ranked[0].chapter;
            effectiveQuestions = ranked[0].questions;
        }
    } else if (filters.chapter && filters.chapter !== 'any') {
        const targetLow = filters.chapter.toLowerCase();
        effectiveQuestions = scopedQuestions.filter(q => String(q.chapter || '').toLowerCase() === targetLow);
        if (effectiveQuestions.length === 0) {
            effectiveQuestions = scopedQuestions.filter(q => String(q.chapter || '').toLowerCase().includes(targetLow));
        }
        resolvedChapter = filters.chapter;
        resolvedChapterSummary = chapterRowsAll.find(r => r.chapter.toLowerCase() === targetLow) || null;
    }

    // 3. Apply result filter (wrong, correct, due, incubating, slow_2x)
    const filteredQuestions = effectiveQuestions.filter(q => {
        const key = `${normSubjKey(q.subject)}::${q.chapter || 'Uncategorized'}`;
        return matchesResultFilter(q, filters.resultFilter, chapterAvgMap.get(key) || 0);
    });

    // 4. Sort questions
    const sortDir = filters.sort === 'asc' ? 1 : -1;
    const sortedQuestions = [...filteredQuestions].sort((a, b) => {
        const av = questionSortValue(a, filters.metric, chapterAvgMap);
        const bv = questionSortValue(b, filters.metric, chapterAvgMap);
        if (av !== bv) return (av - bv) * sortDir;
        return (Number(b.timeTaken) || 0) - (Number(a.timeTaken) || 0);
    });

    // 5. Compute aggregates over filteredQuestions
    const timed = filteredQuestions.filter(q => Number(q.timeTaken) > 0);
    const totalTimeSecs = Math.round(timed.reduce((s, q) => s + (Number(q.timeTaken) || 0), 0));
    const avgTimeSecs = timed.length > 0 ? Math.round(totalTimeSecs / timed.length) : 0;
    const firstAttempted = filteredQuestions.filter(q => {
        const r = firstAttemptResult(q);
        return r === 'correct' || r === 'incorrect';
    });
    const firstCorrect = firstAttempted.filter(q => firstAttemptResult(q) === 'correct').length;
    const accuracyPct = firstAttempted.length > 0 ? Math.round((firstCorrect / firstAttempted.length) * 100) : null;
    const wrongCount = filteredQuestions.filter(q => {
        const r = firstAttemptResult(q);
        return q.status === 'wrong' || q.status === 'error' || r === 'incorrect' || q.errorReason;
    }).length;
    const dueCount = filteredQuestions.filter(q => {
        const d = getDueStatus(q);
        return (d.status === 'ready' || d.status === 'due_soon') && !q.isMastered;
    }).length;

    const aggregates = {
        questionCount: filteredQuestions.length,
        timedCount: timed.length,
        totalTimeSecs,
        avgTimeSecs,
        accuracyPct,
        firstAttempted: firstAttempted.length,
        firstCorrect,
        wrongCount,
        dueCount,
    };

    const rankedChapters = sortChaptersByMetric(chapterRowsAll, filters.metric, filters.sort)
        .map(({ questions: _q, ...rest }) => rest);

    // 6. Trend days (dailyHistory + live today)
    const trendDays = buildTrendDays(dataSnapshot.dailyHistory, filters.range, todayKey, nowMs);

    // 7. Heartbeat summary view
    const vitalsView = vitals ? {
        reservoirHours: Number(vitals.reservoirHours) || 0,
        isDeload: Boolean(vitals.mesocycle && vitals.mesocycle.isDeload),
        mesocycleDay: vitals.mesocycle ? vitals.mesocycle.dayInCycle : null,
        units: vitals.units || { physics: 0, chemistry: 0, maths: 0 },
        floors: (vitals.leash && vitals.leash.floors) || { physics: 20, chemistry: 20, maths: 20 },
        pactMins: Number(vitals.pactMins) || 0,
        pactTargetMins: (vitals.leash && vitals.leash.pactTargetMins) || 240,
        weakestSubject: vitals.weakestSubject || null,
        lockedPactHours: Number(vitals.lockedPactHours) || 0,
        verdict: prescription ? prescription.verdict : '',
        expectedDeathLabel: forecast ? forecast.expectedDeathLabel : '',
        sleepSealActive: Boolean(vitals.sleepSeal && vitals.sleepSeal.active),
    } : null;

    // 8. Build headline & subtitle
    const rows = sortedQuestions.slice(0, 60).map(q => mapQuestionRow(q, chapterAvgMap));
    const { headline, subtitle } = buildReadoutTitles(filters, {
        resolvedChapter,
        resolvedChapterSummary,
        aggregates,
        rankedChapters,
        trendDays,
        vitalsView,
    });

    const resultSnapshot = rows.slice(0, 25).map(r => ({
        qid: r.id,
        subject: r.subject,
        chapter: r.chapter,
        timeTaken: r.timeTaken,
        status: r.status,
        firstResult: r.firstResult,
        qElo: r.qElo,
    }));

    return {
        intent: filters.intent,
        filters,
        resolvedChapter,
        resolvedChapterSummary: resolvedChapterSummary
            ? (({ questions: _q, ...rest }) => rest)(resolvedChapterSummary)
            : null,
        headline,
        subtitle,
        aggregates,
        rows,
        allFilteredCount: filteredQuestions.length,
        chapterRows: rankedChapters.slice(0, 30),
        trendDays,
        vitalsView,
        resultSnapshot,
        rawCandidateQuestions: sortedQuestions,
    };
}

function buildTrendDays(dailyHistory, range, todayKey, nowMs) {
    const daysCount = range === 'today' ? 1 : (range === '30d' ? 30 : 7);
    const map = new Map();
    if (Array.isArray(dailyHistory)) {
        for (const item of dailyHistory) {
            if (!item || !item.date) continue;
            map.set(item.date, {
                date: item.date,
                physics: Number(item.physics) || 0,
                chemistry: Number(item.chemistry) || 0,
                maths: Number(item.maths) || 0,
                count: Number(item.count) || ((Number(item.physics) || 0) + (Number(item.chemistry) || 0) + (Number(item.maths) || 0)),
            });
        }
    }
    const out = [];
    for (let i = daysCount - 1; i >= 0; i--) {
        const dKey = todayLocalKey(new Date(nowMs - i * DAY_MS));
        out.push(map.get(dKey) || { date: dKey, physics: 0, chemistry: 0, maths: 0, count: 0 });
    }
    return out;
}

function buildReadoutTitles(filters, ctx) {
    const subjLabel = filters.subject === 'any' ? 'ALL SUBJECTS' : filters.subject.toUpperCase();
    if (filters.intent === 'unsupported') {
        return {
            headline: 'OUTSIDE OBSERVATORY SCOPE',
            subtitle: 'Chubby only inspects your JEE question bank, attempt stats, mistakes, and Heartbeat telemetry.',
        };
    }
    if (filters.intent === 'heartbeat_status') {
        if (!ctx.vitalsView) {
            return { headline: 'HEARTBEAT TELEMETRY', subtitle: 'Live Heartbeat state unavailable.' };
        }
        return {
            headline: ctx.vitalsView.isDeload
                ? `DELOAD DAY ${ctx.vitalsView.mesocycleDay || '—'} · DRAIN PAUSED`
                : `${ctx.vitalsView.reservoirHours.toFixed(2)}h RESERVOIR REMAINING`,
            subtitle: ctx.vitalsView.verdict || `${subjLabel} · Pact ${ctx.vitalsView.pactMins}/${ctx.vitalsView.pactTargetMins}m`,
        };
    }
    if (filters.intent === 'trend') {
        const total = ctx.trendDays.reduce((s, d) => s + d.count, 0);
        return {
            headline: `${ctx.trendDays.length}-DAY SOLVE CADENCE · ${total} SOLVED`,
            subtitle: `${subjLabel} · daily solved breakdown across Physics, Chemistry & Maths`,
        };
    }
    if (filters.intent === 'rank_chapters') {
        const top = ctx.rankedChapters[0];
        return {
            headline: top
                ? `${top.chapter.toUpperCase()} LEADS (${ctx.rankedChapters.length} CHAPTERS)`
                : 'CHAPTER RANKING',
            subtitle: `${subjLabel} · sorted by ${filters.metric.replace('_', ' ')} (${filters.sort})`,
        };
    }
    if (filters.intent === 'revision_due') {
        return {
            headline: `${ctx.aggregates.dueCount} DUE FOR SPACED REVISION`,
            subtitle: `${subjLabel}${ctx.resolvedChapter ? ' · ' + ctx.resolvedChapter : ''}`,
        };
    }
    if (filters.intent === 'stat_readout') {
        return {
            headline: `${ctx.aggregates.questionCount} QUESTIONS · ${formatDurationCompact(ctx.aggregates.totalTimeSecs)} LOGGED`,
            subtitle: `First-attempt accuracy ${ctx.aggregates.accuracyPct != null ? ctx.aggregates.accuracyPct + '%' : '—'} · ${ctx.aggregates.wrongCount} flagged`,
        };
    }
    // find_questions (or fallback)
    if (ctx.resolvedChapter) {
        const ch = ctx.resolvedChapterSummary;
        const timeStr = ch ? formatDurationCompact(ch.totalTimeSecs) : formatDurationCompact(ctx.aggregates.totalTimeSecs);
        const avgStr = ch ? formatDurationCompact(ch.avgTimeSecs) : formatDurationCompact(ctx.aggregates.avgTimeSecs);
        return {
            headline: `${ctx.resolvedChapter} — ${timeStr} across ${ctx.aggregates.questionCount} questions`,
            subtitle: `Avg ${avgStr}/q · ${ctx.aggregates.accuracyPct != null ? ctx.aggregates.accuracyPct + '% first-hit' : 'unattempted'} · ${ctx.aggregates.wrongCount} wrong`,
        };
    }
    return {
        headline: `${ctx.aggregates.questionCount} MATCHING QUESTIONS`,
        subtitle: `${subjLabel} · ${formatDurationCompact(ctx.aggregates.totalTimeSecs)} total · avg ${formatDurationCompact(ctx.aggregates.avgTimeSecs)}/q`,
    };
}

// ── Lane B: Decision-1 Evidence Scorer & Capped Evidence Pack ────────────────

function summarizeCandidateCompact(q, idx) {
    const solved = isQuestionSolvedOrLogged(q);
    const tt = Math.round(Number(q.timeTaken) || 0);
    const first = firstAttemptResult(q) || 'none';
    const frictions = [];
    if (Array.isArray(q.historyLogs)) {
        for (const l of q.historyLogs) {
            if (l) frictions.push(...parseFrictionTypes(l.frictionTypes));
        }
    }
    const tags = Array.isArray(q.tags) ? q.tags.slice(0, 3).join(',') : '';
    const err = q.errorReason || 'none';
    // Anti-cheat: unsolved questions NEVER include extractedText or notes
    const snippet = solved
        ? String(q.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 72)
        : '[UNSOLVED_REDACTED]';
    return `[${idx}] id=${q.id} ch=${q.chapter || '?'} tier=${getTierCode(q)} t=${tt}s res=${first} err=${err} fric=${frictions.slice(0, 3).join(',') || 'none'} tags=${tags || 'none'} txt="${snippet}"`;
}

export function buildEvidenceScorerPayload(prompt, candidates) {
    const pool = (Array.isArray(candidates) ? candidates : []).slice(0, 150);
    const lines = pool.map((q, i) => summarizeCandidateCompact(q, i));
    const questions = {};
    pool.forEach((q, i) => {
        questions[`q_${i}`] = {
            type: 'score',
            instructions: `Rate relevance of item [${i}] (${q.id}) to answering the user's question: 0=irrelevant, 1=low, 2=moderate, 3=high diagnostic signal.`,
            legend: {
                '0': 'Irrelevant',
                '1': 'Low relevance',
                '2': 'Moderate relevance',
                '3': 'High diagnostic relevance',
            },
        };
    });
    return {
        model: 'gemini-decision-1',
        input: `User query: "${String(prompt || '').trim()}"\nCandidate items:\n${lines.join('\n')}`,
        questions,
    };
}

function deterministicSalienceScore(q) {
    let s = 0;
    if (firstAttemptResult(q) === 'incorrect' || q.errorReason) s += 3;
    if (Number(q.timeTaken) > 240) s += 2;
    if (Array.isArray(q.historyLogs) && q.historyLogs.length > 0) s += 1;
    if (isQuestionSolvedOrLogged(q)) s += 1;
    return s;
}

export function buildEvidencePack(prompt, filters, queryResult, candidates, scoreResponse, dataSnapshot = {}) {
    const pool = (Array.isArray(candidates) ? candidates : []).slice(0, 150);
    const scoreAnswers = (scoreResponse && scoreResponse.answers) || {};

    const scored = pool.map((q, i) => {
        const ans = scoreAnswers[`q_${i}`];
        const modelScore = ans && Number.isFinite(Number(ans.score)) ? Number(ans.score) : null;
        const salience = deterministicSalienceScore(q);
        return {
            q,
            rankScore: modelScore != null ? (modelScore * 10 + salience) : salience,
            modelScore,
        };
    });

    scored.sort((a, b) => b.rankScore - a.rankScore);
    const selected = scored.slice(0, 15).map(item => item.q);

    // Run report.js deterministic mistake summary over the candidate slice (solved/logged only)
    const loggedPool = pool.filter(isQuestionSolvedOrLogged);
    const mistakeReport = loggedPool.length > 0
        ? buildMistakeReport(loggedPool.slice(0, 120), {
            elo: dataSnapshot.elo,
            scopeText: queryResult.resolvedChapter || filters.subject || 'All',
        })
        : null;

    const evidenceRows = selected.map(q => {
        const solved = isQuestionSolvedOrLogged(q);
        const recentLogs = Array.isArray(q.historyLogs)
            ? q.historyLogs.slice(-3).map(l => ({
                result: l.result,
                timeSpentMins: l.timeSpentMins,
                friction: parseFrictionTypes(l.frictionTypes),
                confidence: l.confidence || null,
            }))
            : [];
        return {
            qid: String(q.id),
            subject: normSubjKey(q.subject),
            chapter: q.chapter || 'Uncategorized',
            tier: getTierCode(q),
            qElo: Number.isFinite(Number(q.qElo)) ? Math.round(Number(q.qElo)) : null,
            timeTakenSecs: Math.round(Number(q.timeTaken) || 0),
            firstAttemptResult: firstAttemptResult(q),
            status: q.status || 'unsolved',
            errorReason: q.errorReason || null,
            tags: Array.isArray(q.tags) ? q.tags.slice(0, 6) : [],
            recentLogs,
            // Anti-cheat: strictly omit question text / notes for unsolved questions
            textExcerpt: solved
                ? String(q.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 260)
                : '[REDACTED_UNSOLVED]',
            mistakeNote: solved && q.mistakeNote ? String(q.mistakeNote).slice(0, 180) : null,
        };
    });

    // Enforce hard char cap (~12,000 chars ≈ 3,000 tokens)
    const pack = {
        prompt: String(prompt || '').trim(),
        filters,
        resolvedChapter: queryResult.resolvedChapter || null,
        aggregates: queryResult.aggregates,
        topChapters: (queryResult.chapterRows || []).slice(0, 8),
        vitals: queryResult.vitalsView || null,
        mistakeSignals: mistakeReport ? mistakeReport.signals : [],
        topMistakeTags: mistakeReport ? mistakeReport.tagRows.slice(0, 6) : [],
        questions: evidenceRows,
    };

    let serialized = JSON.stringify(pack);
    while (serialized.length > 12000 && pack.questions.length > 5) {
        pack.questions.pop();
        serialized = JSON.stringify(pack);
    }

    return {
        pack,
        serialized,
        estimatedTokens: Math.ceil(serialized.length / 4),
        evidenceQids: pack.questions.map(q => q.qid),
        evidenceRows: pack.questions,
    };
}

// ── Lane B: Gemini 4 Hydrogen Request & Citation Validator ───────────────────

export function buildHydrogenRequest(prompt, evidencePackObj, opts = {}) {
    const level = ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'].includes(opts.thinkingLevel)
        ? opts.thinkingLevel
        : 'MEDIUM';
    const packJson = typeof evidencePackObj === 'string'
        ? evidencePackObj
        : (evidencePackObj && evidencePackObj.serialized) || JSON.stringify(evidencePackObj);

    const systemText = [
        'You are Chubby, a concise, sharp, supportive read-only JEE prep telemetry analyst inside JEEMaxxing.',
        'STRICT GROUNDING RULES:',
        '1. Use ONLY the numbers, chapters, tags, and question IDs present in the EVIDENCE_PACK JSON below.',
        '2. NEVER invent question IDs, solve times, counts, or accuracy numbers not in EVIDENCE_PACK.',
        '3. Whenever referencing a specific question from EVIDENCE_PACK, cite its exact ID in square brackets like [jee-phys-rot-q12].',
        '4. If a question shows "[REDACTED_UNSOLVED]", do not guess or reconstruct its problem statement.',
        '5. Keep the response crisp, actionable, and structured in clean short sections or bullet points (under 280 words).',
    ].join('\n');

    return {
        systemInstruction: {
            parts: [{ text: systemText }],
        },
        contents: [
            {
                role: 'user',
                parts: [
                    {
                        text: `USER_QUESTION:\n${String(prompt || '').trim()}\n\nEVIDENCE_PACK:\n${packJson}`,
                    },
                ],
            },
        ],
        generationConfig: {
            thinkingConfig: {
                thinkingLevel: level,
            },
        },
    };
}

/**
 * Validate Hydrogen output against the Evidence Pack.
 * Strips/flags any [qid] or bare jee-... ID that is NOT in evidencePack.evidenceQids.
 */
export function validateSynthesis(rawText, evidencePack) {
    const text = String(rawText || '');
    const allowed = new Set(
        Array.isArray(evidencePack)
            ? evidencePack
            : ((evidencePack && evidencePack.evidenceQids) || [])
    );
    const verifiedSet = new Set();
    const droppedSet = new Set();

    // First replace bracketed citations like [jee-phys-rot-q12] or [rot-1]
    let cleanText = text.replace(/\[([A-Za-z0-9_.:-]{3,64})\]/g, (full, inner) => {
        if (allowed.has(inner)) {
            verifiedSet.add(inner);
            return `[${inner}]`;
        }
        // Only strip bracketed tokens that look like question IDs
        if (/^(jee-|q\d+|rot|calc|phys|chem|math|[a-z]+-[a-z0-9-]+q?\d+)/i.test(inner)) {
            droppedSet.add(inner);
            return '[unverified ref removed]';
        }
        return full;
    });

    // Also catch bare unbracketed jee-... tokens
    cleanText = cleanText.replace(/\b(jee-[a-z0-9-]+)\b/gi, (full, id) => {
        // Skip if already wrapped in brackets
        if (allowed.has(id)) {
            verifiedSet.add(id);
            return id;
        }
        droppedSet.add(id);
        return '[unverified ref removed]';
    });

    return {
        cleanText,
        verifiedCitations: Array.from(verifiedSet),
        droppedCitations: Array.from(droppedSet),
    };
}

// ── History Re-Ask Snapshot Diff ─────────────────────────────────────────────

export function computeSnapshotDiff(oldEntry, freshResult) {
    const oldAgg = (oldEntry && oldEntry.aggregates) || {};
    const newAgg = (freshResult && freshResult.aggregates) || {};
    const avgTimeDeltaSecs = (Number.isFinite(oldAgg.avgTimeSecs) && Number.isFinite(newAgg.avgTimeSecs))
        ? (newAgg.avgTimeSecs - oldAgg.avgTimeSecs)
        : null;
    const totalTimeDeltaSecs = (Number.isFinite(oldAgg.totalTimeSecs) && Number.isFinite(newAgg.totalTimeSecs))
        ? (newAgg.totalTimeSecs - oldAgg.totalTimeSecs)
        : null;
    const accuracyDeltaPct = (oldAgg.accuracyPct != null && newAgg.accuracyPct != null)
        ? (newAgg.accuracyPct - oldAgg.accuracyPct)
        : null;
    const wrongCountDelta = (Number.isFinite(oldAgg.wrongCount) && Number.isFinite(newAgg.wrongCount))
        ? (newAgg.wrongCount - oldAgg.wrongCount)
        : null;
    const rowCountDelta = (Number.isFinite(oldAgg.questionCount) && Number.isFinite(newAgg.questionCount))
        ? (newAgg.questionCount - oldAgg.questionCount)
        : null;

    const summaryLines = [];
    if (avgTimeDeltaSecs != null && avgTimeDeltaSecs !== 0) {
        summaryLines.push(
            `Avg pace ${formatDurationCompact(oldAgg.avgTimeSecs)} → ${formatDurationCompact(newAgg.avgTimeSecs)} (${avgTimeDeltaSecs > 0 ? '+' : '−'}${formatDurationCompact(Math.abs(avgTimeDeltaSecs))})`
        );
    }
    if (accuracyDeltaPct != null && accuracyDeltaPct !== 0) {
        summaryLines.push(
            `First-hit accuracy ${oldAgg.accuracyPct}% → ${newAgg.accuracyPct}% (${accuracyDeltaPct > 0 ? '+' : ''}${accuracyDeltaPct}%)`
        );
    }
    if (wrongCountDelta != null && wrongCountDelta !== 0) {
        summaryLines.push(
            `Wrong/flagged ${oldAgg.wrongCount} → ${newAgg.wrongCount} (${wrongCountDelta > 0 ? '+' : ''}${wrongCountDelta})`
        );
    }
    if (rowCountDelta != null && rowCountDelta !== 0) {
        summaryLines.push(
            `Matching questions ${oldAgg.questionCount} → ${newAgg.questionCount}`
        );
    }
    if (summaryLines.length === 0) {
        summaryLines.push('No change since snapshot.');
    }

    return {
        avgTimeDeltaSecs,
        totalTimeDeltaSecs,
        accuracyDeltaPct,
        wrongCountDelta,
        rowCountDelta,
        summaryLines,
    };
}

// ── Suggested Prompts (Live State Aware) ─────────────────────────────────────

export function generateSuggestedPrompts(dataSnapshot = {}) {
    const questions = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && !isMockQuestion(q))
        : [];
    const vitals = dataSnapshot.vitals || null;

    const suggestions = [
        { label: 'Most-time chapter', prompt: 'Show me questions of the chapter I spend the most time on', lane: 'exact' },
    ];

    if (vitals && vitals.weakestSubject) {
        suggestions.push({
            label: `${vitals.weakestSubject} status`,
            prompt: `How are my Heartbeat targets looking, especially ${vitals.weakestSubject}?`,
            lane: 'exact',
        });
    } else {
        suggestions.push({
            label: 'Heartbeat status',
            prompt: 'How many hours are left on my Heartbeat clock and how close am I to targets?',
            lane: 'exact',
        });
    }

    const chapterRows = computeChapterAggregates(questions);
    const topChapter = sortChaptersByMetric(chapterRows.filter(r => r.timedCount > 0), 'total_time', 'desc')[0];
    if (topChapter) {
        suggestions.push({
            label: `Why slow in ${topChapter.chapter}`,
            prompt: `Why am I slow in ${topChapter.chapter}?`,
            lane: 'synthesis',
        });
    } else {
        suggestions.push({
            label: 'Worst-accuracy chapters',
            prompt: 'Which chapters have my worst accuracy?',
            lane: 'exact',
        });
    }

    suggestions.push({
        label: 'Plan next 2 hours',
        prompt: 'Plan my next 2 hours based on my weak chapters and today targets',
        lane: 'synthesis',
    });

    return suggestions.slice(0, 4);
}

/**
 * Concise, zero-API, live-data-aware greeting shown when Chubby opens idle.
 */
export function generateLiveGreeting(dataSnapshot = {}) {
    const questions = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && !isMockQuestion(q))
        : [];
    const vitals = dataSnapshot.vitals || null;

    if (vitals && !(vitals.mesocycle && vitals.mesocycle.isDeload)) {
        const hrs = Number(vitals.reservoirHours);
        if (Number.isFinite(hrs) && hrs > 0 && hrs < 6) {
            const weak = vitals.weakestSubject ? ` · ${vitals.weakestSubject} lags` : '';
            return `${hrs.toFixed(1)}h left on your Heartbeat clock${weak}.`.slice(0, 95);
        }
    }

    const readyDue = questions.filter(q => {
        const d = getDueStatus(q);
        return d.status === 'ready' && !q.isMastered;
    });
    if (readyDue.length >= 3) {
        const subjCounts = {};
        for (const q of readyDue) {
            const s = normSubjKey(q.subject);
            subjCounts[s] = (subjCounts[s] || 0) + 1;
        }
        const topSubj = Object.entries(subjCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
        const label = topSubj ? ` (mostly ${topSubj})` : '';
        return `${readyDue.length} revisions due${label} — ask what to clear first.`.slice(0, 95);
    }

    const chapterRows = computeChapterAggregates(questions);
    const topChapter = sortChaptersByMetric(chapterRows.filter(r => r.timedCount >= 2), 'total_time', 'desc')[0];
    if (topChapter) {
        const line = `${topChapter.chapter} has ${formatDurationCompact(topChapter.totalTimeSecs)} logged (${formatDurationCompact(topChapter.avgTimeSecs)}/q) — dig in?`;
        return line.length <= 95 ? line : `${topChapter.chapter}: ${formatDurationCompact(topChapter.totalTimeSecs)} logged (${formatDurationCompact(topChapter.avgTimeSecs)}/q).`.slice(0, 95);
    }

    if (vitals && vitals.weakestSubject) {
        return `${vitals.weakestSubject} is your slowest subject toward today's floor.`.slice(0, 95);
    }

    return 'Ask anything about your questions, solve pace, mistakes, or Heartbeat.';
}

// ── Chubby Custom Blitz Command Parser & Autopsy Helpers ─────────────────────

function _extractBlitzCount(cleanPrompt, fallbackCount = 5) {
    // Strip explicit time expressions first so "10 min" is never misread as count=10
    const noTime = cleanPrompt.replace(/\b\d+(?:\.\d+)?\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|sec|secs|second|seconds|m|s)\b/gi, ' ');
    const patterns = [
        /\b(\d{1,2})\s*(?:questions?|qs?|problems?|items?)\b/i,
        /\b(\d{1,2})\s*(?:out\s+of|from)\s+(?:them|these|those|above|list)\b/i,
        /\b(?:pick|take|select|give|choose|top|worst|slowest|random|shuffle)\s+(?:me\s+)?(?:the\s+)?(\d{1,2})\b/i,
        /\b(\d{1,2})\b/,
    ];
    for (const rx of patterns) {
        const m = noTime.match(rx);
        if (m) {
            const n = parseInt(m[1], 10);
            if (Number.isFinite(n) && n >= 1 && n <= 30) return n;
        }
    }
    return fallbackCount;
}

function _extractBlitzDurationSecs(cleanPrompt, count) {
    if (/\b(untimed|no\s+timer|no\s+time\s+limit)\b/i.test(cleanPrompt)) return 0;
    const minMatch = cleanPrompt.match(/\b(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|m)\b/i);
    if (minMatch) {
        const mins = parseFloat(minMatch[1]);
        if (Number.isFinite(mins) && mins > 0) return Math.round(Math.min(180, mins) * 60);
    }
    const secMatch = cleanPrompt.match(/\b(\d+)\s*(?:sec|secs|second|seconds|s)\b/i);
    if (secMatch) {
        const secs = parseInt(secMatch[1], 10);
        if (Number.isFinite(secs) && secs >= 15) return Math.min(3600, secs);
    }
    const hrMatch = cleanPrompt.match(/\b(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours)\b/i);
    if (hrMatch) {
        const hrs = parseFloat(hrMatch[1]);
        if (Number.isFinite(hrs) && hrs > 0) return Math.round(Math.min(3, hrs) * 3600);
    }
    return Math.max(300, Math.min(30, count) * 120);
}

/**
 * Deterministic parser for Chubby Blitz / Custom Timed Practice commands.
 * Resolves workingSet references ("pick 5 out of them") or fresh bank queries
 * locally with zero Hydrogen RPD usage.
 */
export function parseBlitzCommand(prompt, workingSet = null, dataSnapshot = {}) {
    const clean = String(prompt || '').trim();
    if (!clean) return null;

    const hasExplicitBlitzWord = /\b(blitz|custom\s+practice|timed\s+drill|timed\s+practice|practice\s+set|timed\s+set)\b/i.test(clean);
    const hasPickTimedPattern = /\b(pick|take|give|start|run|make|build|generate|create|set)\b/i.test(clean)
        && /\b(them|these|those|above|that\s+list|\d+\s*(?:questions?|qs?|min|mins|minutes?|m|secs?|s))\b/i.test(clean)
        && /\b(practice|drill|blitz|set|test|timed|timer|min|mins|minutes?|secs?)\b/i.test(clean);

    if (!hasExplicitBlitzWord && !hasPickTimedPattern) return null;

    const allQuestions = Array.isArray(dataSnapshot.questions) ? dataSnapshot.questions : [];
    const allowMock = /\bmock\b/i.test(clean);
    const liveById = new Map();
    for (const q of allQuestions) {
        if (!q || q.id == null) continue;
        if (!allowMock && isMockQuestion(q)) continue;
        liveById.set(String(q.id), q);
    }

    const requestedCount = _extractBlitzCount(clean, 5);
    const durationSecs = _extractBlitzDurationSecs(clean, requestedCount);
    const selectionMode = /\b(random|shuffle|mix)\b/i.test(clean)
        ? 'random'
        : (/\b(wrong|mistake|vault|error)\b/i.test(clean) ? 'wrong_only' : 'top');

    const wsIds = (workingSet && Array.isArray(workingSet.questionIds)) ? workingSet.questionIds.map(String) : [];
    const refersToPrevious = /\b(them|these|those|above|that\s+list|out\s+of\s+them|from\s+them|from\s+these)\b/i.test(clean);
    const meta = collectBankMeta(allQuestions, dataSnapshot.chapters);
    const localRoute = routeLocally(clean, { chapters: meta.chapters, tags: meta.tags });
    const hasExplicitScope = localRoute.filters.chapter !== 'any' || localRoute.filters.subject !== 'any';
    const useWorkingSet = wsIds.length > 0 && (refersToPrevious || !hasExplicitScope);

    let pool = [];
    let missingCount = 0;
    let resolvedLabel = '';

    if (useWorkingSet) {
        for (const id of wsIds) {
            const q = liveById.get(id);
            if (q) pool.push(q);
            else missingCount++;
        }
        resolvedLabel = (workingSet && (workingSet.resolvedChapter || (workingSet.filters && workingSet.filters.subject !== 'any' ? workingSet.filters.subject : ''))) || 'Selected';
    } else {
        const filters = {
            ...localRoute.filters,
            intent: 'find_questions',
            resultFilter: selectionMode === 'wrong_only' ? 'wrong' : localRoute.filters.resultFilter,
        };
        const qr = executeQuery(filters, {
            ...dataSnapshot,
            questions: Array.from(liveById.values()),
        });
        pool = Array.isArray(qr.rawCandidateQuestions) ? qr.rawCandidateQuestions : [];
        resolvedLabel = qr.resolvedChapter || (filters.subject !== 'any' ? filters.subject : 'Custom');
    }

    if (selectionMode === 'wrong_only') {
        const onlyWrong = pool.filter(q => q.errorReason || q.status === 'error' || q.status === 'wrong' || firstAttemptResult(q) === 'incorrect');
        if (onlyWrong.length > 0) pool = onlyWrong;
    }

    let ordered = [...pool];
    if (selectionMode === 'random' && ordered.length > 1) {
        for (let i = ordered.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        }
    }

    const picked = ordered.slice(0, Math.min(requestedCount, ordered.length));
    const prevTotalSecs = picked.reduce((s, q) => s + Math.max(0, Math.round(Number(q.timeTaken) || 0)), 0);
    const vaultCount = picked.filter(q => q && (q.errorReason || q.status === 'error' || q.status === 'wrong')).length;

    const niceLabel = resolvedLabel
        ? `${resolvedLabel.charAt(0).toUpperCase()}${resolvedLabel.slice(1)} Blitz`
        : 'Custom Blitz';

    return {
        isBlitzCommand: true,
        title: `${niceLabel} (${picked.length})`,
        sourcePrompt: clean,
        durationSecs,
        requestedCount,
        count: picked.length,
        selectionMode,
        useWorkingSet,
        missingCount,
        poolQuestions: ordered,
        poolIds: ordered.map(q => String(q.id)),
        questions: picked,
        questionIds: picked.map(q => String(q.id)),
        prevTotalSecs,
        vaultCount,
        normalCount: picked.length - vaultCount,
    };
}

export function buildBlitzAutopsySummary(session) {
    if (!session || typeof session !== 'object') {
        return {
            submitted: 0, planned: 0, correct: 0, wrong: 0, timedOut: 0,
            accuracyPct: null, totalRunSecs: 0, totalPrevSecs: 0, timeDeltaSecs: 0, pctChange: null,
            earlyGuardedCount: 0, unclassifiedWrongCount: 0,
        };
    }
    const items = Array.isArray(session.items) ? session.items : [];
    const planned = Math.max(items.length, Number(session.plannedCount) || 0);
    const submitted = items.length;
    const correct = items.filter(it => it && it.result === 'correct').length;
    const wrong = items.filter(it => it && it.result === 'incorrect').length;
    const timedOut = Math.max(0, planned - submitted);
    const accuracyPct = submitted > 0 ? Math.round((correct / submitted) * 100) : null;
    const totalRunSecs = items.reduce((s, it) => s + Math.max(0, Number(it?.runTimeSecs) || 0), 0);
    const totalPrevSecs = items.reduce((s, it) => s + Math.max(0, Number(it?.prevTimeSecs) || 0), 0);
    const timeDeltaSecs = totalPrevSecs > 0 ? (totalRunSecs - totalPrevSecs) : 0;
    const pctChange = totalPrevSecs > 0 ? Math.round(((totalRunSecs - totalPrevSecs) / totalPrevSecs) * 100) : null;
    const earlyGuardedCount = items.filter(it => Boolean(it && it.earlyReviewGuarded)).length;
    const unclassifiedWrongCount = items.filter(it => it && it.wasVault && it.result === 'incorrect' && (!Array.isArray(it.friction) || it.friction.length === 0)).length;

    return {
        submitted,
        planned,
        correct,
        wrong,
        timedOut,
        accuracyPct,
        totalRunSecs,
        totalPrevSecs,
        timeDeltaSecs,
        pctChange,
        earlyGuardedCount,
        unclassifiedWrongCount,
    };
}
