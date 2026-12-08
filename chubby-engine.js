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
import { retrievabilityAt } from './memory.js';
import {
    buildTagInventory,
    computeTagProfiles,
    collectLapseEvents,
    cortexPriority,
} from './cortex.js';
import { getChapterWeight } from './chapter-weights.js';
import {
    buildQuestionTagMap,
    buildScheduleIndex,
    parseIntelligentTagDate,
    formatShortDateLabel,
} from './study-tags.js';

export const CHUBBY_INTENTS = [
    'find_questions',
    'rank_chapters',
    'stat_readout',
    'trend',
    'revision_due',
    'heartbeat_status',
    'elo_status',
    'cns_status',
    'mock_status',
    'cortex_leaks',
    'focus_status',
    'bounty_status',
    'chubby_practice_summary',
    'schedule_status',
    'study_tags_status',
    'explain',
    'plan',
    'compare',
    'agent_action',
    'refine_previous',
    'unsupported',
];

export const REASONING_INTENTS = new Set(['explain', 'plan', 'compare', 'agent_action']);

export const DEFAULT_FILTERS = Object.freeze({
    intent: 'find_questions',
    subject: 'any',
    chapter: 'any',
    metric: 'total_time',
    sort: 'desc',
    range: 'all',
    resultFilter: 'any',
    questionType: 'any',
    tierFilter: 'any',
    mistakeTag: 'any',
    studyTag: 'any',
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

/**
 * Truncate text containing KaTeX / LaTeX ($...$, $$...$$, \(...\), \[...\]) without
 * ever slicing through an open math delimiter or command.
 */
export function truncateMathSafe(raw, maxChars = 180, { inlineOnly = false } = {}) {
    let text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (inlineOnly) {
        text = text
            .replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner) => `$${String(inner).trim()}$`)
            .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner) => `$${String(inner).trim()}$`);
    }
    if (text.length <= maxChars) return text;

    const rx = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?!\s)[^$]+?(?<!\s)\$|\\\([\s\S]+?\\\)/g;
    const spans = [];
    let m;
    while ((m = rx.exec(text)) !== null) {
        spans.push({ start: m.index, end: m.index + m[0].length });
    }

    let cut = maxChars;
    const inside = spans.find(s => cut > s.start && cut < s.end);
    if (inside) {
        if (inside.end <= maxChars + 90 || (inside.start === 0 && inside.end <= maxChars + 180)) {
            cut = inside.end;
        } else {
            cut = inside.start;
        }
    } else {
        // Avoid cutting in the middle of a LaTeX command like "\frac" or trailing backslash
        let prefix = text.slice(0, cut);
        const cmdTail = prefix.match(/\\[a-zA-Z]*$/);
        if (cmdTail && cmdTail.index != null) {
            cut = cmdTail.index;
            prefix = text.slice(0, cut);
        }
        // Check for an unclosed single `$` outside matched spans
        let dollarCount = 0;
        let lastDollarIdx = -1;
        for (let i = 0; i < cut; i++) {
            const insideMatched = spans.some(s => i >= s.start && i < s.end);
            if (!insideMatched && text[i] === '$') {
                dollarCount++;
                lastDollarIdx = i;
            }
        }
        if (dollarCount % 2 === 1 && lastDollarIdx >= 0) {
            cut = lastDollarIdx;
        } else if (cut < text.length && !/\s/.test(text[cut])) {
            const lastSpace = prefix.lastIndexOf(' ');
            const insideOrEdge = spans.some(s => lastSpace > s.start && lastSpace < s.end);
            if (lastSpace > Math.floor(maxChars * 0.45) && !insideOrEdge) {
                cut = lastSpace;
            }
        }
    }

    const clipped = text.slice(0, Math.max(0, cut)).replace(/\\+$/, '').trimEnd();
    return clipped ? `${clipped}…` : '…';
}

export function isPlaceholderChapter(name) {
    return /^(?:dummy|test|sample|placeholder|temp|tmp|sandbox)\b/i.test(String(name || '').trim());
}

/**
 * Non-spoiler card title for unsolved questions so anti-cheat never prints raw UUIDs.
 */
export function formatLockedCardTitle(qOrRow) {
    const idx = Number(qOrRow && qOrRow.chapterIndex);
    return Number.isFinite(idx) && idx > 0 ? `Locked · Question #${idx}` : 'Locked · Question';
}

export function extractPlanMinutes(prompt, fallbackMins = 90) {
    const clean = String(prompt || '').trim();
    if (!clean) return fallbackMins;
    const hrM = clean.match(/\b(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours)\b/i);
    if (hrM) {
        const hrs = parseFloat(hrM[1]);
        if (Number.isFinite(hrs) && hrs > 0) return Math.max(15, Math.min(240, Math.round(hrs * 60)));
    }
    const minM = clean.match(/\b(\d{1,3})\s*(?:min|mins|minute|minutes|m)\b/i);
    if (minM) {
        const mins = parseInt(minM[1], 10);
        if (Number.isFinite(mins) && mins >= 10) return Math.max(15, Math.min(240, mins));
    }
    return fallbackMins;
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

function matchesResultFilter(q, resultFilter, chapterAvgSecs, nowMs = Date.now()) {
    if (!resultFilter || resultFilter === 'any') return true;
    const first = firstAttemptResult(q);
    const due = getDueStatus(q);
    const solvedOrLogged = isQuestionSolvedOrLogged(q);
    const isWrong = q.status === 'wrong' || q.status === 'error' || first === 'incorrect' || Boolean(q.errorReason);

    if (resultFilter === 'unsolved') {
        return !solvedOrLogged;
    }
    if (resultFilter === 'attempted') {
        return solvedOrLogged;
    }
    if (resultFilter === 'wrong') {
        return isWrong;
    }
    if (resultFilter === 'correct') {
        return q.status === 'solved' || first === 'correct';
    }
    if (resultFilter === 'due') {
        return (due.status === 'ready' || due.status === 'due_soon') && !q.isMastered;
    }
    if (resultFilter === 'overdue') {
        const dueMs = q.nextReviewAt ? Date.parse(q.nextReviewAt) : NaN;
        return !q.isMastered && Number.isFinite(dueMs) && dueMs < nowMs;
    }
    if (resultFilter === 'mastered') {
        return Boolean(q.isMastered);
    }
    if (resultFilter === 'low_recall') {
        return solvedOrLogged && retrievabilityAt(q, nowMs) < 0.70;
    }
    if (resultFilter === 'high_lapse') {
        const wrongs = Array.isArray(q.historyLogs) ? q.historyLogs.filter(l => l && l.result === 'incorrect').length : 0;
        return (Number(q.lapses) || 0) >= 2 || wrongs >= 2;
    }
    if (resultFilter === 'fast_wrong') {
        return isWrong && Number(q.timeTaken) > 0 && Number(q.timeTaken) < 45;
    }
    if (resultFilter === 'has_image') {
        return Boolean(q.imageDataUrl || q.driveImageId || q.diagramImageUrl);
    }
    if (resultFilter === 'mock_wrong') {
        return isMockQuestion(q) && isWrong;
    }
    if (resultFilter === 'incubating') {
        return Boolean(q._hbIncubating || Number(q._hbIncubateAdvanceRatio) > 0);
    }
    if (resultFilter === 'slow_2x') {
        return Number(q.timeTaken) > 0 && chapterAvgSecs > 0 && Number(q.timeTaken) >= (2 * chapterAvgSecs);
    }
    return true;
}

function matchesQuestionType(q, questionType) {
    if (!questionType || questionType === 'any') return true;
    const t = String(q && q.type || '').trim().toLowerCase();
    const hasArr = Array.isArray(q && q.correctAnswer);
    if (questionType === 'mcq') return t === 'mcq' && !hasArr;
    if (questionType === 'multi_mcq') return t === 'mcq' && hasArr;
    if (questionType === 'numeric') return t === 'numeric';
    if (questionType === 'text') return !t || (t !== 'mcq' && t !== 'numeric');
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

    const studyTagKeyMap = {};
    const studyTagCriteria = {
        any: 'No specific personal Study Tag filter requested.',
    };
    const rawStudyTags = Array.isArray(opts.studyTags) ? opts.studyTags : [];
    rawStudyTags
        .filter(t => t && t.name)
        .slice(0, 240)
        .forEach((st, idx) => {
            const key = `stag_${idx}`;
            studyTagKeyMap[key] = st.name;
            studyTagCriteria[key] = st.dueDate
                ? `Personal Study Tag: ${st.name} (due ${st.dueDate})`
                : `Personal Study Tag: ${st.name}`;
        });

    const activeCtx = opts.activeContext || null;
    const ctxBits = [];
    if (activeCtx && activeCtx.hasActivePlan && Array.isArray(activeCtx.blocks)) {
        const bStr = activeCtx.blocks.map(b => `${b.subject}:${b.chapter}(${b.minutes}m)`).join(', ');
        ctxBits.push(`Active study plan (${activeCtx.totalMins}m): ${bStr}`);
    }
    if (activeCtx && activeCtx.lastPrompt) {
        ctxBits.push(`Previous prompt: "${String(activeCtx.lastPrompt).slice(0, 120)}"`);
    }
    if (prev) {
        ctxBits.push(`Previous active filters: ${JSON.stringify(prev)}`);
    }
    const inputText = ctxBits.length
        ? `User prompt: "${cleanPrompt}"\n${ctxBits.join('\n')}`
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
                    rank_chapters: 'User wants chapters ranked/compared in a table by time, accuracy, errors, weight, or unsolved count.',
                    stat_readout: 'User wants summary stats or counts across their bank.',
                    trend: 'User wants daily or multi-day progress/time trend over days.',
                    revision_due: 'User asks which questions or chapters are due for spaced-repetition revision.',
                    heartbeat_status: 'User asks about Heartbeat survival clock, remaining hours, daily targets, Pact minutes, or sleep seal.',
                    elo_status: 'User asks about their ELO ratings (Physics/Chem/Maths/Global), Glicko RD, or chapter Theta.',
                    cns_status: 'User asks about CNS Load fatigue index, junk-rep yield multiplier, or overtraining state.',
                    mock_status: 'User asks about mock exam scores, history, or mock loss-focus chapters.',
                    cortex_leaks: 'User asks about top Cortex leak tags, error clusters, or weak concept tags.',
                    focus_status: 'User asks about today\'s Pomodoro / deep-work blocks, streaks, or forfeits.',
                    bounty_status: 'User asks about today\'s Daily Bounty boss question or bounty status.',
                    chubby_practice_summary: 'User asks about summary stats of their Chubby Blitz sessions.',
                    schedule_status: 'User asks what questions are scheduled on their calendar / Study Tags today, tomorrow, or overdue.',
                    study_tags_status: 'User asks to list, inspect, or count their personal Study Tags.',
                    explain: 'User asks WHY something is happening or asks to explain a pattern/mistake.',
                    plan: 'User asks for a study plan, schedule, or priority strategy.',
                    compare: 'User asks to compare two time windows, subjects, or chapters with reasoning.',
                    agent_action: 'User requests a multi-step compound command combining querying, modifying, and/or launching sessions.',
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
                    retrievability: 'FSRS memory recall percentage (retrievability).',
                    lapses: 'Repeat lapse count.',
                    chapter_weight: 'JEE exam chapter weightage (0.3-1.0).',
                    cortex_priority: 'Cortex priority / urgency score.',
                    recency: 'Most recently or oldest attempted timestamp.',
                    unsolved_count: 'Count of unattempted / unsolved questions remaining.',
                },
            },
            sort: {
                type: 'choice',
                instructions: 'Sort direction requested by the user.',
                criteria: {
                    desc: 'Highest / slowest / most / worst mistakes / newest first.',
                    asc: 'Lowest / fastest / least / worst accuracy / oldest first.',
                },
            },
            range: {
                type: 'choice',
                instructions: 'Time window requested by the user.',
                criteria: {
                    all: 'All time / unspecified, OR when user asks to plan/prioritize based on weak chapters and today\'s targets (do NOT restrict historical chapter stats to today).',
                    today: 'Strictly filtering to questions attempted/solved today only (NOT for "today\'s targets" or study plans).',
                    '7d': 'Last 7 days / this week.',
                    '30d': 'Last 30 days / this month.',
                    mesocycle: 'Current 28-day mesocycle.',
                },
            },
            result_filter: {
                type: 'choice',
                instructions: 'Question outcome or practice status filter.',
                criteria: {
                    any: 'All statuses (solved, wrong, or unsolved).',
                    unsolved: 'Untouched / unattempted / never practiced questions ("haven\'t practiced", "unsolved").',
                    attempted: 'Already attempted / solved / logged questions.',
                    wrong: 'Wrong, flagged, or error-vault questions.',
                    correct: 'Solved / correct questions.',
                    due: 'Due or coming due for spaced-repetition revision.',
                    overdue: 'Strictly past due date for revision.',
                    mastered: 'Graduated / mastered questions.',
                    low_recall: 'Low FSRS recall / forgetting (<70% retrievability).',
                    high_lapse: 'Repeat-lapse mistakes (>=2 failures).',
                    fast_wrong: 'Quick/silly wrong (<45s).',
                    has_image: 'Questions with an attached image or diagram.',
                    mock_wrong: 'Wrong questions originally from mock tests.',
                    incubating: 'Skipped/incubating questions.',
                    slow_2x: 'Questions taking >= 2x the chapter average time.',
                },
            },
            question_type: {
                type: 'choice',
                instructions: 'Format/type of question requested.',
                criteria: {
                    any: 'Any question format.',
                    mcq: 'Single-correct MCQ.',
                    multi_mcq: 'Multi-correct MCQ.',
                    numeric: 'Numerical / integer-type question.',
                    text: 'Free-response / text / subjective question.',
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
            ...(Object.keys(studyTagKeyMap).length > 0 ? {
                study_tag: {
                    type: 'choice',
                    instructions: 'Personal Study Tag (custom folder or scheduled tag) filter.',
                    criteria: studyTagCriteria,
                },
            } : {}),
            session_action: {
                type: 'choice',
                instructions: 'Does the user want to launch a session from the active plan, tweak the active plan, or ask a follow-up?',
                criteria: {
                    none: 'Not replying to or launching from an active study plan.',
                    start_full_plan: 'User agrees to start the full planned session ("yes", "start it", "let\'s go", "start full session").',
                    start_physics: 'User wants to start specifically the Physics block of the active plan ("start physics", "do block 1 physics").',
                    start_chemistry: 'User wants to start specifically the Chemistry block of the active plan ("start chemistry", "do chem").',
                    start_maths: 'User wants to start specifically the Maths block of the active plan ("start maths", "do math").',
                    tweak_plan: 'User wants to adjust the current study plan (duration, subjects, swap chapter, focus filter, difficulty).',
                    ask_followup: 'User asks a conversational follow-up question about the current answer or plan ("why that chapter", "how many Qs", "break down").',
                },
            },
            focus_goal: {
                type: 'choice',
                instructions: 'Primary study optimization goal requested by the user.',
                criteria: {
                    balanced: 'Balanced mix across accuracy, due revisions, unsolved practice, and speed.',
                    fix_weakest: 'Focus specifically on weakest ELO / lowest-accuracy chapters and top mistakes.',
                    clear_vault_due: 'Prioritize Error Vault / spaced-repetition due & wrong review items.',
                    clear_unsolved: 'Prioritize untouched / unsolved questions.',
                    speed_drill: 'Focus on slow chapters/questions to improve solving speed.',
                    high_weight_yield: 'Focus on highest JEE exam weightage chapters.',
                },
            },
            target_subjects: {
                type: 'choice',
                instructions: 'Which subject combination is targeted (important for multi-subject plans like "Physics and Maths")?',
                criteria: {
                    all_three: 'All three subjects (Physics, Chemistry, Maths) or unspecified.',
                    physics: 'Physics only.',
                    chemistry: 'Chemistry only.',
                    maths: 'Mathematics only.',
                    physics_chem: 'Both Physics and Chemistry.',
                    physics_maths: 'Both Physics and Maths.',
                    chem_maths: 'Both Chemistry and Maths.',
                },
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

    return { payload, chapterKeyMap, tagKeyMap, studyTagKeyMap };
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
    const studyTagKeyMap = opts.studyTagKeyMap || {};
    const prev = opts.prevFilters || null;

    const intentAns = answers.intent || {};
    const subjAns = answers.subject || {};
    const chapAns = answers.chapter || {};
    const metricAns = answers.metric || {};
    const sortAns = answers.sort || {};
    const rangeAns = answers.range || {};
    const resAns = answers.result_filter || {};
    const qTypeAns = answers.question_type || {};
    const tierAns = answers.tier_filter || {};
    const tagAns = answers.mistake_tag || {};
    const studyTagAns = answers.study_tag || {};
    const sessionActAns = answers.session_action || {};
    const focusGoalAns = answers.focus_goal || {};
    const targetSubjAns = answers.target_subjects || {};
    const reasonAns = answers.needs_reasoning || {};
    const refineAns = answers.refines_previous || {};

    const sessionAction = sessionActAns.choice || 'none';
    const focusGoal = focusGoalAns.choice || 'balanced';
    const targetSubjects = targetSubjAns.choice || 'all_three';

    let rawChapter = chapAns.choice || 'any';
    if (chapterKeyMap[rawChapter]) rawChapter = chapterKeyMap[rawChapter];

    let rawTag = tagAns.choice || 'any';
    if (tagKeyMap[rawTag]) rawTag = tagKeyMap[rawTag];

    let rawStudyTag = studyTagAns.choice || 'any';
    if (studyTagKeyMap[rawStudyTag]) rawStudyTag = studyTagKeyMap[rawStudyTag];

    const picked = {
        intent: CHUBBY_INTENTS.includes(intentAns.choice) ? intentAns.choice : 'find_questions',
        subject: subjAns.choice || 'any',
        chapter: rawChapter,
        metric: metricAns.choice || 'total_time',
        sort: sortAns.choice === 'asc' ? 'asc' : 'desc',
        range: rangeAns.choice || 'all',
        resultFilter: resAns.choice || 'any',
        questionType: qTypeAns.choice || 'any',
        tierFilter: tierAns.choice || 'any',
        mistakeTag: rawTag,
        studyTag: rawStudyTag,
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
    if (sessionAction === 'tweak_plan') {
        filters.intent = 'plan';
    } else if (sessionAction === 'ask_followup' && prev && REASONING_INTENTS.has(prev.intent)) {
        filters.intent = prev.intent;
    }

    const needsReasoning = Number(reasonAns.noul) >= 0.6
        || REASONING_INTENTS.has(filters.intent)
        || sessionAction === 'tweak_plan'
        || sessionAction === 'ask_followup';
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
        sessionAction,
        focusGoal,
        targetSubjects,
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
    if (next.questionType && next.questionType !== 'any') merged.questionType = next.questionType;
    if (next.tierFilter && next.tierFilter !== 'any') merged.tierFilter = next.tierFilter;
    if (next.mistakeTag && next.mistakeTag !== 'any') merged.mistakeTag = next.mistakeTag;
    if (next.studyTag && next.studyTag !== 'any') merged.studyTag = next.studyTag;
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

    // Multi-subject target detection
    const hasPhysWord = /\b(physics|phys|phy)\b/i.test(low);
    const hasChemWord = /\b(chemistry|chem|organic|inorganic|physical chem)\b/i.test(low);
    const hasMathWord = /\b(maths|math|mathematics)\b/i.test(low);
    let targetSubjects = 'all_three';
    if (hasPhysWord && hasChemWord && !hasMathWord) targetSubjects = 'physics_chem';
    else if (hasPhysWord && hasMathWord && !hasChemWord) targetSubjects = 'physics_maths';
    else if (hasChemWord && hasMathWord && !hasPhysWord) targetSubjects = 'chem_maths';
    else if (hasPhysWord && !hasChemWord && !hasMathWord) targetSubjects = 'physics';
    else if (hasChemWord && !hasPhysWord && !hasMathWord) targetSubjects = 'chemistry';
    else if (hasMathWord && !hasPhysWord && !hasChemWord) targetSubjects = 'maths';

    // Focus goal detection
    let focusGoal = 'balanced';
    if (/\b(weak|weakest|lowest\s+elo|mistakes?|wrong)\b/i.test(low)) focusGoal = 'fix_weakest';
    else if (/\b(vault|due|revis|sr)\b/i.test(low)) focusGoal = 'clear_vault_due';
    else if (/\b(unsolved|unpracticed|new\s+questions|untouched)\b/i.test(low)) focusGoal = 'clear_unsolved';
    else if (/\b(slow|speed|faster|pace)\b/i.test(low)) focusGoal = 'speed_drill';
    else if (/\b(weight|weightage|high\s+yield)\b/i.test(low)) focusGoal = 'high_weight_yield';

    // Conversational plan follow-up & session launch detection
    let sessionAction = 'none';
    const activeCtx = opts.activeContext || null;
    if (activeCtx && activeCtx.hasActivePlan) {
        const blocks = Array.isArray(activeCtx.blocks) ? activeCtx.blocks : [];
        const isLaunchAffirm = /^(?:yes|yeah|yep|sure|ok|okay|let'?s\s+go|go\s+ahead|start|launch|begin)\b/i.test(low)
            || /\b(?:start|launch|begin|run|open)\s+(?:the\s+|that\s+|full\s+|my\s+)?(?:plan|session|block\s*[123]|physics|chem|chemistry|maths|math)\b/i.test(low);
        const blockNumM = low.match(/\bblock\s*([123])\b/i);
        if (isLaunchAffirm && !/\b(?:make\s+it|swap|change|instead|only\s+if)\b/i.test(low)) {
            if (hasPhysWord) sessionAction = 'start_physics';
            else if (hasChemWord) sessionAction = 'start_chemistry';
            else if (hasMathWord) sessionAction = 'start_maths';
            else if (blockNumM && blocks[parseInt(blockNumM[1], 10) - 1]) {
                sessionAction = `start_${blocks[parseInt(blockNumM[1], 10) - 1].subject}`;
            } else {
                sessionAction = 'start_full_plan';
            }
        } else if (/\b(make\s+it|change\s+to|instead|swap|replace|drop|skip|only|more\s+time|less\s+time|harder|easier|\d+\s*(?:m|min|mins|h|hr|hrs|hour|hours))\b/i.test(low)) {
            sessionAction = 'tweak_plan';
        } else if (/\b(why|how|which|what\s+about|explain|break\s+down|more\s+specific|give\s+me)\b/i.test(low) || low.endsWith('?')) {
            sessionAction = 'ask_followup';
        }
    }

    // Subject detection
    if (hasPhysWord && !hasChemWord && !hasMathWord) filters.subject = 'physics';
    else if (hasChemWord && !hasPhysWord && !hasMathWord) filters.subject = 'chemistry';
    else if (hasMathWord && !hasPhysWord && !hasChemWord) filters.subject = 'maths';

    // Range detection (do NOT treat "today's targets" / planning queries as attempted-today-only filter)
    const isPlanLike = /\b(plan|strategy|weak\s+chapters?|today'?s?\s+targets?|next\s+\d+\s*(?:h|hr|hrs|hour|hours|m|min|mins))\b/i.test(low);
    if (!isPlanLike && /\b(today|tonight)\b/i.test(low)) filters.range = 'today';
    else if (/\b(7d|7 days|this week|last week|week|weekly)\b/i.test(low)) filters.range = '7d';
    else if (/\b(30d|30 days|this month|last month|month)\b/i.test(low)) filters.range = '30d';
    else if (/\b(mesocycle|cycle)\b/i.test(low)) filters.range = 'mesocycle';

    // Tier detection
    if (/\b(t5\+|t5\s*plus|hard|advanced|t5 and above)\b/i.test(low)) filters.tierFilter = 'T5_PLUS';
    else if (/\b(t6|t7|elite|olympiad)\b/i.test(low)) filters.tierFilter = 'T6_T7';
    else if (/\b(t1|t2|easy|foundation)\b/i.test(low)) filters.tierFilter = 'T1_T2';
    else if (/\b(t3|t4|mains)\b/i.test(low)) filters.tierFilter = 'T3_T4';

    // Result filter detection
    if (/\b(haven'?t\s+practiced|have\s+not\s+practiced|not\s+practiced|never\s+(?:practiced|solved|tried|attempted)|unsolved|unpracticed|unattempted|untouched|brand\s+new)\b/i.test(low)) {
        filters.resultFilter = 'unsolved';
    } else if (/\bmock\b.*\b(wrong|mistake|missed|error)\b|\b(wrong|mistake|missed)\b.*\bmock\b/i.test(low)) {
        filters.resultFilter = 'mock_wrong';
    } else if (/\b(2x|twice|double|more than 2|slower than avg)\b/i.test(low)) {
        filters.resultFilter = 'slow_2x';
    } else if (/\b(fast\s+wrong|silly\s+(?:wrong|mistake)|rushed\s+(?:wrong|mistake))\b/i.test(low)) {
        filters.resultFilter = 'fast_wrong';
    } else if (/\b(repeat\s+mistakes?|multi[- ]?lapse|lapses?\s*(?:>=?|more\s+than)\s*2)\b/i.test(low)) {
        filters.resultFilter = 'high_lapse';
    } else if (/\b(overdue|past\s+due)\b/i.test(low)) {
        filters.resultFilter = 'overdue';
    } else if (/\b(mastered|graduated)\b/i.test(low)) {
        filters.resultFilter = 'mastered';
    } else if (/\b(forgetting|decaying|low\s+recall|fading)\b/i.test(low)) {
        filters.resultFilter = 'low_recall';
    } else if (/\b(with\s+(?:image|diagram|photo)|has\s+image)\b/i.test(low)) {
        filters.resultFilter = 'has_image';
    } else if (/\b(already\s+(?:attempted|practiced|solved)|attempted)\b/i.test(low)) {
        filters.resultFilter = 'attempted';
    } else if (/\b(wrong|incorrect|mistake|mistakes|error|errors|failed|flagged)\b/i.test(low)) {
        filters.resultFilter = 'wrong';
    } else if (/\b(due|revision|revise|review|spaced repetition|sr)\b/i.test(low)) {
        filters.resultFilter = 'due';
    } else if (/\b(incubat|skipped)\b/i.test(low)) {
        filters.resultFilter = 'incubating';
    } else if (/\b(correct|solved|verified)\b/i.test(low)) {
        filters.resultFilter = 'correct';
    }

    // Question type detection
    if (/\b(multi[- ]?(?:correct|choice|mcq)|multiple[- ]?correct)\b/i.test(low)) filters.questionType = 'multi_mcq';
    else if (/\b(mcqs?|single[- ]?choice)\b/i.test(low)) filters.questionType = 'mcq';
    else if (/\b(numeric|numerical|integer)\b/i.test(low)) filters.questionType = 'numeric';
    else if (/\b(subjective|free[- ]?response|text\s+questions?)\b/i.test(low)) filters.questionType = 'text';

    // Mistake tag detection
    for (const t of tags) {
        const tl = String(t).toLowerCase();
        if (tl.length >= 4 && new RegExp(`\\b${tl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(low)) {
            filters.mistakeTag = t;
            break;
        }
    }

    // Study Tag detection (matches existing studyTags by name or explicit "tagged <name>")
    const studyTags = Array.isArray(opts.studyTags) ? opts.studyTags : [];
    if (studyTags.length > 0) {
        const sortedSt = [...studyTags].filter(t => t && t.name).sort((a, b) => b.name.length - a.name.length);
        for (const st of sortedSt) {
            const sn = String(st.name).toLowerCase();
            if (sn.length >= 3 && low.includes(sn)) {
                filters.studyTag = st.name;
                break;
            }
        }
    }
    if (filters.studyTag === 'any') {
        const taggedM = text.match(/\b(?:tagged|in\s+tag|study\s+tag)\s+["'`]?([A-Za-z0-9_.: /'-]{2,48})["'`]?/i);
        if (taggedM) filters.studyTag = taggedM[1].trim();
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
        filters.sort = /\b(easiest|lowest|weakest)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(retrievability|recall|forgetting|decaying)\b/i.test(low)) {
        filters.metric = 'retrievability';
        filters.sort = /\b(highest|strongest|best)\b/i.test(low) ? 'desc' : 'asc';
    } else if (/\b(lapses?|most\s+lapsed)\b/i.test(low)) {
        filters.metric = 'lapses';
        filters.sort = 'desc';
    } else if (/\b(weight|weightage|high\s+yield)\b/i.test(low)) {
        filters.metric = 'chapter_weight';
        filters.sort = /\b(lowest|least)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(cortex|priority|urgent|salien)\b/i.test(low)) {
        filters.metric = 'cortex_priority';
        filters.sort = 'desc';
    } else if (/\b(recent|newest|latest|oldest)\b/i.test(low)) {
        filters.metric = 'recency';
        filters.sort = /\b(oldest)\b/i.test(low) ? 'asc' : 'desc';
    } else if (/\b(most\s+unsolved|unpracticed\s+left|unsolved\s+left)\b/i.test(low)) {
        filters.metric = 'unsolved_count';
        filters.sort = 'desc';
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
    const hasCompoundAction = /\b(find|pick|tag|set|build|start|run|launch|open|purge|update)\b.*\b(and|then)\b.*\b(tag|set|build|start|run|launch|open|blitz|timer|duel|mock)\b/i.test(low);
    const isDissectAsk = /\b(dissect|inspect|walk\s+me\s+through)\b.*\b(question|mistake|problem|diagram|this|that)\b/i.test(low)
        || /\bexplain\s+(?:this|that|my)\s+(?:question|mistake|problem)\b/i.test(low);
    const isScheduleRead = /\b(on\s+my\s+schedule|my\s+schedule|calendar|scheduled)\b/i.test(low)
        || (/\b(due|complete\s+by)\b/i.test(low) && /\b(today|tomorrow|weekend|overdue)\b/i.test(low));
    const isStudyTagList = filters.studyTag === 'any'
        && !/\bquestions?\b/i.test(low)
        && /\b(?:my\s+(?:study\s+)?tags?|list\s+(?:my\s+)?(?:study\s+)?tags?|show\s+(?:my\s+)?(?:study\s+)?tags?|all\s+(?:study\s+)?tags?|what\s+(?:study\s+)?tags?\s+do\s+i\s+have)\b/i.test(low);
    const wantsReasoning = !isScheduleRead && !isStudyTagList && /\b(why|explain|reason|pattern|plan|schedule|strategy|compare|what changed|advice|suggest|how do i fix|how should i)\b/i.test(low);
    if (hasCompoundAction || isDissectAsk) {
        filters.intent = 'agent_action';
    } else if (sessionAction === 'tweak_plan') {
        filters.intent = 'plan';
    } else if (sessionAction === 'ask_followup' && prev && REASONING_INTENTS.has(prev.intent)) {
        filters.intent = prev.intent;
    } else if (isStudyTagList) {
        filters.intent = 'study_tags_status';
    } else if (isScheduleRead) {
        filters.intent = 'schedule_status';
    } else if (wantsReasoning) {
        if (/\b(plan|schedule|next \d+ hour|target|strategy)\b/i.test(low)) filters.intent = 'plan';
        else if (/\b(compare|vs|versus|changed)\b/i.test(low)) filters.intent = 'compare';
        else filters.intent = 'explain';
    } else if (/\b(cns|fatigue|junk\s*reps?|yield\s*multiplier|overtrain)\b/i.test(low)) {
        filters.intent = 'cns_status';
    } else if (/\b(elo|rating|theta|rd)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'elo_status';
    } else if (/\b(mocks?|mock\s+tests?|mock\s+papers?|mock\s+focus)\b/i.test(low) && filters.resultFilter !== 'mock_wrong') {
        filters.intent = 'mock_status';
    } else if (/\b(cortex|leak\s+tags?|friction\s+profile|weakest\s+tags?)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'cortex_leaks';
    } else if (/\b(pomodoro|focus\s+ledger|deep\s+work|pomo\s+streak|chain)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'focus_status';
    } else if (/\b(bounty|daily\s+boss)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        filters.intent = 'bounty_status';
    } else if (/\b(blitz\s+summary|chubby\s+practice|blitz\s+stats)\b/i.test(low)) {
        filters.intent = 'chubby_practice_summary';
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
    const lane = (REASONING_INTENTS.has(finalFilters.intent) || sessionAction === 'tweak_plan' || sessionAction === 'ask_followup')
        ? 'synthesis'
        : 'exact';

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
        sessionAction,
        focusGoal,
        targetSubjects,
    };
}

// ── Pure JS Query Execution Engine (Deterministic, Zero Hallucinations) ──────

function computeChapterAggregates(questions, weightMaps = {}) {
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
                unsolvedCount: 0,
                timedCount: 0,
                totalTimeSecs: 0,
                firstAttempted: 0,
                firstCorrect: 0,
                wrongCount: 0,
                dueCount: 0,
                qEloSum: 0,
                qEloCount: 0,
                chapterWeight: getChapterWeight(ch, weightMaps),
                mistakeCounts: {},
            };
            byChap.set(key, bucket);
        }
        bucket.questions.push(q);
        bucket.totalCount += 1;
        if (!isQuestionSolvedOrLogged(q)) {
            bucket.unsolvedCount += 1;
        }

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
            unsolvedCount: b.unsolvedCount,
            timedCount: b.timedCount,
            totalTimeSecs: Math.round(b.totalTimeSecs),
            avgTimeSecs,
            firstAttempted: b.firstAttempted,
            firstCorrect: b.firstCorrect,
            accuracyPct,
            wrongCount: b.wrongCount,
            dueCount: b.dueCount,
            avgQElo,
            chapterWeight: b.chapterWeight,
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
    if (metric === 'chapter_weight') return chRow.chapterWeight || 0.5;
    if (metric === 'unsolved_count') return chRow.unsolvedCount || 0;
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

function questionSortValue(q, metric, chapterAvgMap, weightMaps = {}, nowMs = Date.now(), cortexCtx = null) {
    const tt = Number(q.timeTaken) || 0;
    const key = `${normSubjKey(q.subject)}::${q.chapter || 'Uncategorized'}`;
    const chAvg = chapterAvgMap.get(key) || 0;
    if (metric === 'total_time' || metric === 'avg_time') return tt;
    if (metric === 'time_vs_avg') return chAvg > 0 ? (tt - chAvg) : tt;
    if (metric === 'qelo') return Number(q.qElo) || 0;
    if (metric === 'wrong_count') return (q.status === 'wrong' || q.status === 'error' || q.errorReason) ? 1 : 0;
    if (metric === 'accuracy') return firstAttemptResult(q) === 'correct' ? 1 : 0;
    if (metric === 'retrievability') return isQuestionSolvedOrLogged(q) ? Math.round(retrievabilityAt(q, nowMs) * 1000) : -1;
    if (metric === 'lapses') {
        const wrongLogs = Array.isArray(q.historyLogs) ? q.historyLogs.filter(l => l && l.result === 'incorrect').length : 0;
        return Math.max(Number(q.lapses) || 0, wrongLogs);
    }
    if (metric === 'chapter_weight') return getChapterWeight(q.chapter, weightMaps);
    if (metric === 'cortex_priority') return cortexCtx ? cortexPriority(q, cortexCtx) : 0;
    if (metric === 'recency') return getQuestionTimestampMs(q);
    if (metric === 'unsolved_count') return isQuestionSolvedOrLogged(q) ? 0 : 1;
    return tt;
}

function mapQuestionRow(q, chapterAvgMap, weightMaps = {}, nowMs = Date.now(), studyTagMap = null, chapterIndexMap = null) {
    const subj = normSubjKey(q.subject);
    const ch = (q.chapter && String(q.chapter).trim()) || 'Uncategorized';
    const chAvgSecs = chapterAvgMap.get(`${subj}::${ch}`) || 0;
    const timeTaken = Math.max(0, Math.round(Number(q.timeTaken) || 0));
    const timeDeltaSecs = (timeTaken > 0 && chAvgSecs > 0) ? (timeTaken - chAvgSecs) : null;
    const timeRatio = (timeTaken > 0 && chAvgSecs > 0) ? Number((timeTaken / chAvgSecs).toFixed(2)) : null;
    const due = getDueStatus(q);
    const solved = isQuestionSolvedOrLogged(q);
    const snippet = solved ? truncateMathSafe(q.extractedText || '', 180, { inlineOnly: true }) : '';
    const wrongLogs = Array.isArray(q.historyLogs) ? q.historyLogs.filter(l => l && l.result === 'incorrect').length : 0;
    const stags = studyTagMap instanceof Map ? (studyTagMap.get(String(q.id)) || []) : [];
    const chapterIndex = chapterIndexMap instanceof Map ? (chapterIndexMap.get(String(q.id)) || null) : null;
    return {
        id: String(q.id),
        chapterIndex,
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
        questionType: String(q.type || 'text').toLowerCase(),
        errorReason: q.errorReason || null,
        tags: Array.isArray(q.tags) ? q.tags.slice(0, 6) : [],
        studyTags: stags.map(t => ({ id: t.id, name: t.name, dueDate: t.dueDate || null })),
        dueStatus: due.status,
        dueLabel: due.label,
        isSolved: solved,
        isMastered: Boolean(q.isMastered),
        hasImage: Boolean(q.imageDataUrl || q.driveImageId || q.diagramImageUrl),
        retrievability: solved ? Math.round(retrievabilityAt(q, nowMs) * 100) : null,
        lapses: Math.max(Number(q.lapses) || 0, wrongLogs),
        chapterWeight: Number(getChapterWeight(ch, weightMaps).toFixed(2)),
        snippet,
        timestampMs: getQuestionTimestampMs(q),
    };
}

function buildEloView(dataSnapshot) {
    const elo = dataSnapshot.elo || { physics: 1200, chemistry: 1200, maths: 1200, global: 1200, rd: {} };
    const thetaObj = dataSnapshot.chapterTheta && typeof dataSnapshot.chapterTheta === 'object' ? dataSnapshot.chapterTheta : {};
    const chapList = Object.entries(thetaObj)
        .filter(([, v]) => v && Number.isFinite(Number(v.e)) && (Number(v.n) || 0) > 0)
        .map(([ch, v]) => ({ chapter: ch, theta: Math.round(Number(v.e)), count: Number(v.n) || 0 }))
        .sort((a, b) => b.theta - a.theta);
    return {
        global: Math.round(Number(elo.global) || 1200),
        physics: Math.round(Number(elo.physics) || 1200),
        chemistry: Math.round(Number(elo.chemistry) || 1200),
        maths: Math.round(Number(elo.maths) || 1200),
        rd: elo.rd || {},
        topChapters: chapList.slice(0, 4),
        weakChapters: chapList.slice(-4).reverse(),
    };
}

function buildMockView(dataSnapshot) {
    const mocks = Array.isArray(dataSnapshot.mocks) ? dataSnapshot.mocks : [];
    const completed = mocks.filter(m => m && (m.status === 'done' || m.status === 'completed' || m.submittedAt));
    const latestRaw = completed[completed.length - 1] || mocks[mocks.length - 1] || null;
    const focusObj = dataSnapshot.mockFocus && typeof dataSnapshot.mockFocus === 'object' ? dataSnapshot.mockFocus : {};
    const focusRows = Object.entries(focusObj)
        .map(([k, v]) => ({ key: k, mass: Math.round(Number(v) * 100) / 100 }))
        .filter(x => x.mass > 0)
        .sort((a, b) => b.mass - a.mass)
        .slice(0, 6);
    return {
        totalCount: mocks.length,
        completedCount: completed.length,
        latest: latestRaw ? {
            id: latestRaw.id,
            name: latestRaw.name || 'Mock Paper',
            status: latestRaw.status || 'draft',
            scoreText: latestRaw.scorecard ? `${latestRaw.scorecard.score}/${latestRaw.scorecard.maxScore}` : null,
            accuracyPct: latestRaw.scorecard && Number.isFinite(Number(latestRaw.scorecard.accuracyPct)) ? Math.round(Number(latestRaw.scorecard.accuracyPct)) : null,
        } : null,
        focusRows,
    };
}

function buildCortexLeaksView(allQuestions, nowMs) {
    if (!Array.isArray(allQuestions) || allQuestions.length === 0) return [];
    try {
        const inventory = buildTagInventory(allQuestions);
        const profiles = computeTagProfiles(allQuestions, { nowMs, inventory });
        return Array.from(profiles.entries())
            .filter(([k, prof]) => prof && prof.attempts >= 1 && (k.startsWith('p:') || k.startsWith('c:') || k.startsWith('f:')))
            .map(([key, prof]) => {
                const label = key.replace(/^[pcf]:/, '');
                const leak = Math.max(0, Math.min(1, Number(prof.leak) || 0));
                return {
                    key,
                    namespace: key[0] === 'p' ? 'tag' : (key[0] === 'c' ? 'error' : 'friction'),
                    tag: label,
                    leakPct: Math.round(leak * 100),
                    attempts: Math.round(Number(prof.attempts) || 0),
                };
            })
            .sort((a, b) => (b.leakPct * 10 + b.attempts) - (a.leakPct * 10 + a.attempts))
            .slice(0, 8);
    } catch (_) {
        return [];
    }
}

function buildPracticeSummaryView(chubbyPractices) {
    const list = Array.isArray(chubbyPractices) ? chubbyPractices.filter(Boolean) : [];
    const done = list.filter(s => s.status === 'completed' || s.status === 'timed_out');
    let totalHit = 0;
    let totalSub = 0;
    let totalRunSecs = 0;
    let totalPrevSecs = 0;
    for (const s of list) {
        const sum = buildBlitzAutopsySummary(s);
        totalHit += sum.correct;
        totalSub += sum.submitted;
        totalRunSecs += sum.totalRunSecs;
        totalPrevSecs += sum.totalPrevSecs;
    }
    return {
        sessionCount: list.length,
        completedCount: done.length,
        totalSubmitted: totalSub,
        totalCorrect: totalHit,
        avgAccuracyPct: totalSub > 0 ? Math.round((totalHit / totalSub) * 100) : null,
        totalRunSecs,
        totalPrevSecs,
        timeSavedSecs: totalPrevSecs > 0 ? (totalPrevSecs - totalRunSecs) : 0,
    };
}

export function executeQuery(rawFilters, dataSnapshot = {}) {
    const filters = { ...DEFAULT_FILTERS, ...(rawFilters || {}) };
    const nowMs = Number.isFinite(dataSnapshot.nowMs) ? dataSnapshot.nowMs : Date.now();
    const todayKey = dataSnapshot.todayKey || todayLocalKey(new Date(nowMs));
    const vitals = dataSnapshot.vitals || null;
    const forecast = dataSnapshot.forecast || null;
    const prescription = dataSnapshot.prescription || null;
    const weightMaps = {
        overrides: dataSnapshot.userChapterWeights || {},
        ai: dataSnapshot.chapterWeights || {},
    };
    const mesocycleStartMs = vitals && vitals.mesocycle && vitals.mesocycle.cycleStartAt
        ? Date.parse(vitals.mesocycle.cycleStartAt)
        : null;

    const includeMocks = filters.resultFilter === 'mock_wrong';
    const rawQuestions = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && q.id != null)
        : [];
    const nonMockQuestions = rawQuestions.filter(q => !isMockQuestion(q));
    const allQuestions = includeMocks ? rawQuestions : nonMockQuestions;

    const studyTags = Array.isArray(dataSnapshot.studyTags) ? dataSnapshot.studyTags : [];
    const studyTagMap = buildQuestionTagMap(studyTags);
    const targetStudyTagNeedle = (filters.studyTag && filters.studyTag !== 'any')
        ? String(filters.studyTag).toLowerCase().trim()
        : null;

    // Build 1-based chapter index map across non-mock questions for non-spoiler "Locked · Question #N" labels
    const chapterIndexMap = new Map();
    const chapCounters = new Map();
    for (const q of nonMockQuestions) {
        const key = `${normSubjKey(q.subject)}::${(q.chapter && String(q.chapter).trim()) || 'Uncategorized'}`;
        const nextIdx = (chapCounters.get(key) || 0) + 1;
        chapCounters.set(key, nextIdx);
        chapterIndexMap.set(String(q.id), nextIdx);
    }

    // 1. Base scope: subject + range + tier + mistakeTag + questionType + studyTag
    const matchesBaseWithoutRange = (q) => {
        if (filters.subject !== 'any' && normSubjKey(q.subject) !== filters.subject) return false;
        if (!matchesTierFilter(q, filters.tierFilter)) return false;
        if (!matchesMistakeTag(q, filters.mistakeTag)) return false;
        if (!matchesQuestionType(q, filters.questionType)) return false;
        if (targetStudyTagNeedle) {
            const qStags = studyTagMap.get(String(q.id)) || [];
            if (!qStags.some(t => t.name.toLowerCase() === targetStudyTagNeedle || t.name.toLowerCase().includes(targetStudyTagNeedle))) {
                return false;
            }
        }
        return true;
    };

    const todaySolvedCount = allQuestions.filter(q => isQuestionSolvedOrLogged(q) && matchesRangeFilter(q, 'today', { todayKey, nowMs, mesocycleStartMs })).length;
    let scopedQuestions = allQuestions.filter(q => matchesBaseWithoutRange(q) && matchesRangeFilter(q, filters.range, { todayKey, nowMs, mesocycleStartMs }));
    if ((filters.intent === 'plan' || (REASONING_INTENTS.has(filters.intent) && scopedQuestions.length === 0)) && filters.range !== 'all') {
        const widened = allQuestions.filter(matchesBaseWithoutRange);
        if (widened.length > 0) scopedQuestions = widened;
    }

    const chapterRowsAll = computeChapterAggregates(scopedQuestions, weightMaps);
    const chapterAvgMap = new Map(
        chapterRowsAll.map(r => [`${r.subject}::${r.chapter}`, r.avgTimeSecs])
    );

    // 2. Resolve dynamic TOP_BY_METRIC / BOTTOM_BY_METRIC or explicit chapter
    let resolvedChapter = null;
    let resolvedChapterSummary = null;
    let effectiveQuestions = scopedQuestions;

    if (filters.chapter === 'TOP_BY_METRIC' || filters.chapter === 'BOTTOM_BY_METRIC') {
        const dir = filters.chapter === 'BOTTOM_BY_METRIC' ? 'asc' : (filters.sort === 'asc' ? 'asc' : 'desc');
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

    // 3. Apply result filter
    const filteredQuestions = effectiveQuestions.filter(q => {
        const key = `${normSubjKey(q.subject)}::${q.chapter || 'Uncategorized'}`;
        return matchesResultFilter(q, filters.resultFilter, chapterAvgMap.get(key) || 0, nowMs);
    });

    // Optional lazy Cortex priority context
    let cortexCtx = null;
    if (filters.metric === 'cortex_priority' && filteredQuestions.length > 0) {
        try {
            const inventory = buildTagInventory(nonMockQuestions);
            const profiles = computeTagProfiles(nonMockQuestions, { nowMs, inventory });
            const lapseEvents = collectLapseEvents(nonMockQuestions, nowMs);
            cortexCtx = {
                nowMs,
                examDateMs: dataSnapshot.examDate ? Date.parse(dataSnapshot.examDate) : null,
                inventory,
                profiles,
                lapseEvents,
                chapterWeight: (ch) => getChapterWeight(ch, weightMaps),
            };
        } catch (_) {
            cortexCtx = null;
        }
    }

    // 4. Sort questions
    const sortDir = filters.sort === 'asc' ? 1 : -1;
    const sortedQuestions = [...filteredQuestions].sort((a, b) => {
        const av = questionSortValue(a, filters.metric, chapterAvgMap, weightMaps, nowMs, cortexCtx);
        const bv = questionSortValue(b, filters.metric, chapterAvgMap, weightMaps, nowMs, cortexCtx);
        if (av !== bv) return (av - bv) * sortDir;
        return (Number(b.qElo) || 0) - (Number(a.qElo) || 0);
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
    const unsolvedCount = filteredQuestions.filter(q => !isQuestionSolvedOrLogged(q)).length;

    const aggregates = {
        questionCount: filteredQuestions.length,
        unsolvedCount,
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

    // 7. Telemetry views (Heartbeat, ELO, CNS, Mocks, Cortex, Focus, Bounty, Chubby Practices)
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

    const eloView = buildEloView(dataSnapshot);
    const cnsView = dataSnapshot.cns || null;
    const mockView = buildMockView(dataSnapshot);
    const cortexLeaks = (filters.intent === 'cortex_leaks' || filters.intent === 'plan' || filters.intent === 'explain')
        ? buildCortexLeaksView(nonMockQuestions, nowMs)
        : [];
    const focusView = dataSnapshot.focusLedger || null;
    const rawBounty = dataSnapshot.bounty || null;
    const bountyQ = rawBounty && rawBounty.questionId != null
        ? rawQuestions.find(x => x && String(x.id) === String(rawBounty.questionId))
        : null;
    const bountyView = rawBounty ? {
        active: Boolean(rawBounty.active),
        done: Boolean(rawBounty.done),
        questionId: rawBounty.questionId || null,
        chapter: bountyQ ? (bountyQ.chapter || 'Unknown') : null,
        subject: bountyQ ? normSubjKey(bountyQ.subject) : null,
        timeLimitSecs: Number(rawBounty.timeLimit) || 180,
    } : null;
    const practiceSummaryView = buildPracticeSummaryView(dataSnapshot.chubbyPractices);
    let scheduleView = null;
    let effectiveRowsPool = sortedQuestions;
    if (filters.intent === 'schedule_status' || filters.intent === 'plan') {
        const schedIdx = buildScheduleIndex(studyTags, nonMockQuestions, todayKey, dataSnapshot.chubbyPractices || []);
        const parsedTarget = parseIntelligentTagDate(String(dataSnapshot._rawPrompt || ''), {
            nowMs,
            todayKey,
            examDate: dataSnapshot.examDate || null,
        });
        const focusKey = parsedTarget.dueDate || todayKey;
        const focusBucket = schedIdx.byDate.get(focusKey) || null;
        const focusEntries = focusBucket ? focusBucket.entries : [];
        const fallbackEntries = focusEntries.length > 0
            ? focusEntries
            : Array.from(schedIdx.byDate.values()).flatMap(b => b.entries);
        scheduleView = {
            focusDateKey: focusKey,
            focusDateLabel: formatShortDateLabel(focusKey),
            dueTodayCount: schedIdx.dueTodayCount,
            overdueCount: schedIdx.overdueCount,
            totalScheduledCount: schedIdx.totalScheduledCount,
            focusTotal: focusBucket ? focusBucket.total : 0,
            focusDone: focusBucket ? focusBucket.doneCount : 0,
            upcomingDays: Array.from(schedIdx.byDate.values())
                .filter(b => b.dateKey >= todayKey)
                .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
                .slice(0, 7)
                .map(b => ({ dateKey: b.dateKey, label: formatShortDateLabel(b.dateKey), total: b.total, doneCount: b.doneCount })),
        };
        if (filters.intent === 'schedule_status' && fallbackEntries.length > 0) {
            effectiveRowsPool = fallbackEntries.map(e => e.question);
        }
    }

    const bankById = new Map(rawQuestions.map(x => [String(x.id), x]));
    const studyTagsView = [...studyTags]
        .filter(t => t && t.name)
        .sort((a, b) => {
            if (a.dueDate && !b.dueDate) return -1;
            if (!a.dueDate && b.dueDate) return 1;
            if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
            return (b.updatedAt || 0) - (a.updatedAt || 0);
        })
        .map(t => {
            const qids = Array.isArray(t.questionIds) ? t.questionIds.map(String) : [];
            const liveQs = qids.map(id => bankById.get(id)).filter(Boolean);
            let doneCount = 0;
            if (t.dueDate) {
                for (const q of liveQs) {
                    const thr = Number(t.addedAtByQid?.[String(q.id)]) || t.createdAt || 0;
                    if (isQuestionSolvedOrLogged(q) && getQuestionTimestampMs(q) >= thr) doneCount++;
                }
            }
            return {
                id: t.id,
                name: t.name,
                count: liveQs.length,
                doneCount,
                dueDate: t.dueDate || null,
                dueLabel: t.dueDate ? formatShortDateLabel(t.dueDate) : null,
            };
        });

    // 8. Build headline & subtitle
    const rows = effectiveRowsPool.slice(0, 60).map(q => mapQuestionRow(q, chapterAvgMap, weightMaps, nowMs, studyTagMap, chapterIndexMap));
    const { headline, subtitle } = buildReadoutTitles(filters, {
        resolvedChapter,
        resolvedChapterSummary,
        aggregates,
        rankedChapters,
        trendDays,
        vitalsView,
        eloView,
        cnsView,
        mockView,
        cortexLeaks,
        focusView,
        bountyView,
        practiceSummaryView,
        scheduleView,
        studyTagsView,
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
        eloView,
        cnsView,
        mockView,
        cortexLeaks,
        focusView,
        bountyView,
        practiceSummaryView,
        scheduleView,
        studyTagsView,
        todaySolvedCount,
        resultSnapshot,
        rawCandidateQuestions: effectiveRowsPool,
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
    if (filters.intent === 'elo_status') {
        const ev = ctx.eloView || { global: 1200, physics: 1200, chemistry: 1200, maths: 1200 };
        return {
            headline: `${ev.global} GLOBAL ELO`,
            subtitle: `Physics ${ev.physics} · Chemistry ${ev.chemistry} · Maths ${ev.maths}`,
        };
    }
    if (filters.intent === 'cns_status') {
        const cv = ctx.cnsView;
        if (!cv) return { headline: 'CNS FATIGUE LOAD', subtitle: 'No live CNS load reading recorded yet.' };
        const pct = Math.round((Number(cv.maxScore) || 0) * 100);
        return {
            headline: `${pct}% PEAK CNS LOAD`,
            subtitle: `Yield multipliers active across P / C / M`,
        };
    }
    if (filters.intent === 'mock_status') {
        const mv = ctx.mockView || { totalCount: 0, completedCount: 0, latest: null };
        return {
            headline: `${mv.completedCount} COMPLETED MOCKS (${mv.totalCount} TOTAL)`,
            subtitle: mv.latest ? `Latest: ${mv.latest.name}${mv.latest.scoreText ? ' · ' + mv.latest.scoreText : ''}` : 'No mock papers logged yet.',
        };
    }
    if (filters.intent === 'cortex_leaks') {
        const leaks = ctx.cortexLeaks || [];
        const top = leaks[0];
        return {
            headline: top ? `TOP LEAK: ${top.tag.toUpperCase()} (${top.leakPct}%)` : 'CORTEX LEAK MAP',
            subtitle: `${leaks.length} active failure signals tracked across your Vault`,
        };
    }
    if (filters.intent === 'focus_status') {
        const fv = ctx.focusView || { done: 0, forfeit: 0, chain: 0, best: 0, deep: 0 };
        const deepMins = Math.round((Number(fv.deep) || 0) / 60);
        return {
            headline: `${fv.done} FOCUS BLOCKS · ${deepMins}M DEEP WORK`,
            subtitle: `Chain ${fv.chain} · Best ${fv.best} · Forfeits ${fv.forfeit}`,
        };
    }
    if (filters.intent === 'bounty_status') {
        const bv = ctx.bountyView;
        if (!bv || !bv.active) {
            return { headline: 'NO ACTIVE DAILY BOUNTY', subtitle: 'Miss a marked-wrong review to spawn tomorrow\'s Bounty Boss.' };
        }
        return {
            headline: bv.done ? 'DAILY BOUNTY CLEARED' : `BOUNTY BOSS LIVE · ${bv.chapter || 'TARGET'}`,
            subtitle: `${bv.subject ? bv.subject.toUpperCase() + ' · ' : ''}Limit ${formatDurationCompact(bv.timeLimitSecs)}`,
        };
    }
    if (filters.intent === 'schedule_status') {
        const sv = ctx.scheduleView || { dueTodayCount: 0, overdueCount: 0, totalScheduledCount: 0, focusDateLabel: '' };
        return {
            headline: `${sv.totalScheduledCount} SCHEDULED · ${sv.dueTodayCount} DUE TODAY`,
            subtitle: sv.overdueCount > 0
                ? `${sv.overdueCount} overdue · Focus ${sv.focusDateLabel}`
                : `0 overdue · Focus ${sv.focusDateLabel}`,
        };
    }
    if (filters.intent === 'study_tags_status') {
        const list = Array.isArray(ctx.studyTagsView) ? ctx.studyTagsView : [];
        if (list.length === 0) {
            return { headline: 'NO STUDY TAGS YET', subtitle: 'Hold any question card to tag or schedule it.' };
        }
        const totalTagged = list.reduce((s, t) => s + (t.count || 0), 0);
        const schedCount = list.filter(t => t.dueDate).length;
        return {
            headline: `${list.length} STUDY TAG${list.length === 1 ? '' : 'S'} · ${totalTagged} TAGGED`,
            subtitle: schedCount > 0 ? `${schedCount} scheduled on Void Calendar · tap any tag to filter` : 'Tap any tag below to inspect its questions or launch a Blitz.',
        };
    }
    if (filters.intent === 'chubby_practice_summary') {
        const pv = ctx.practiceSummaryView;
        return {
            headline: `${pv.sessionCount} CHUBBY SESSIONS`,
            subtitle: `${pv.totalCorrect}/${pv.totalSubmitted} hit${pv.avgAccuracyPct != null ? ` (${pv.avgAccuracyPct}%)` : ''}${pv.timeSavedSecs > 0 ? ` · ${formatDurationCompact(pv.timeSavedSecs)} faster than prior pace` : ''}`,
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
    const filterTag = filters.resultFilter && filters.resultFilter !== 'any'
        ? ` · ${filters.resultFilter.replace('_', ' ')}`
        : '';
    const paceOrCount = filters.resultFilter === 'unsolved'
        ? `${subjLabel}${filterTag} · sorted by ${filters.metric.replace('_', ' ')}`
        : `${subjLabel}${filterTag} · ${formatDurationCompact(ctx.aggregates.totalTimeSecs)} total · avg ${formatDurationCompact(ctx.aggregates.avgTimeSecs)}/q`;
    return {
        headline: `${ctx.aggregates.questionCount} MATCHING QUESTIONS`,
        subtitle: paceOrCount,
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

function buildWeakChaptersBySubject(allNonMockQuestions, weightMaps = {}, chapterTheta = {}) {
    const chRows = computeChapterAggregates(allNonMockQuestions, weightMaps);
    const thetaObj = chapterTheta && typeof chapterTheta === 'object' ? chapterTheta : {};
    const grouped = { physics: [], chemistry: [], maths: [] };
    for (const r of chRows) {
        const subj = grouped[r.subject] ? r.subject : 'physics';
        grouped[subj].push(r);
    }
    const out = { physics: [], chemistry: [], maths: [] };
    for (const subj of ['physics', 'chemistry', 'maths']) {
        const rawList = grouped[subj];
        const realOnly = rawList.filter(r => !isPlaceholderChapter(r.chapter));
        const pool = realOnly.length > 0 ? realOnly : rawList;
        out[subj] = pool
            .map(r => {
                const tEntry = thetaObj[r.chapter];
                const theta = (tEntry && Number.isFinite(Number(tEntry.e))) ? Math.round(Number(tEntry.e)) : null;
                const accPenalty = r.accuracyPct != null ? (100 - r.accuracyPct) / 20 : 0;
                const urgency = ((r.wrongCount * 3) + (r.dueCount * 2) + accPenalty + (r.unsolvedCount > 0 ? 1 : 0)) * (Number(r.chapterWeight) || 0.5);
                let dominantError = null;
                if (r.mistakeCounts && typeof r.mistakeCounts === 'object') {
                    const topErr = Object.entries(r.mistakeCounts).sort((a, b) => b[1] - a[1])[0];
                    if (topErr && topErr[1] > 0) dominantError = topErr[0];
                }
                return {
                    subject: subj,
                    chapter: r.chapter,
                    accuracyPct: r.accuracyPct,
                    wrongCount: r.wrongCount,
                    dueCount: r.dueCount,
                    unsolvedCount: r.unsolvedCount,
                    totalCount: r.totalCount,
                    avgTimeSecs: r.avgTimeSecs,
                    chapterWeight: Number((Number(r.chapterWeight) || 0.5).toFixed(2)),
                    theta,
                    dominantError,
                    _urgency: urgency,
                };
            })
            .sort((a, b) => (b._urgency - a._urgency) || (b.wrongCount - a.wrongCount) || (b.totalCount - a.totalCount))
            .slice(0, 5)
            .map(({ _urgency, ...clean }) => clean);
    }
    return out;
}

export function collectPlanCandidateChapters(dataSnapshot = {}) {
    const rawNonMock = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && q.id != null && !isMockQuestion(q))
        : [];
    const weightMaps = {
        overrides: dataSnapshot.userChapterWeights || {},
        ai: dataSnapshot.chapterWeights || {},
    };
    const chRows = computeChapterAggregates(rawNonMock, weightMaps);
    const thetaObj = dataSnapshot.chapterTheta && typeof dataSnapshot.chapterTheta === 'object' ? dataSnapshot.chapterTheta : {};
    const out = [];
    for (const subj of ['physics', 'chemistry', 'maths']) {
        const subjRows = chRows.filter(r => r.subject === subj);
        const realOnly = subjRows.filter(r => !isPlaceholderChapter(r.chapter));
        const pool = realOnly.length > 0 ? realOnly : subjRows;
        const ranked = pool
            .map(r => {
                const tEntry = thetaObj[r.chapter];
                const theta = (tEntry && Number.isFinite(Number(tEntry.e))) ? Math.round(Number(tEntry.e)) : null;
                const accPenalty = r.accuracyPct != null ? (100 - r.accuracyPct) / 20 : 0;
                const urgency = ((r.wrongCount * 3) + (r.dueCount * 2) + accPenalty + (r.unsolvedCount > 0 ? 1 : 0)) * (Number(r.chapterWeight) || 0.5);
                const topErr = r.mistakeCounts ? Object.entries(r.mistakeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null : null;
                return {
                    subject: subj,
                    chapter: r.chapter,
                    accuracyPct: r.accuracyPct,
                    wrongCount: r.wrongCount,
                    dueCount: r.dueCount,
                    unsolvedCount: r.unsolvedCount,
                    totalCount: r.totalCount,
                    avgTimeSecs: r.avgTimeSecs,
                    chapterWeight: Number((Number(r.chapterWeight) || 0.5).toFixed(2)),
                    theta,
                    dominantError: topErr,
                    _urgency: urgency,
                };
            })
            .sort((a, b) => (b._urgency - a._urgency) || (b.wrongCount - a.wrongCount) || (b.totalCount - a.totalCount))
            .slice(0, 12);
        out.push(...ranked);
    }
    return out;
}

export function buildChapterScorerPayload(prompt, candidateChapters, opts = {}) {
    const list = (Array.isArray(candidateChapters) ? candidateChapters : []).slice(0, 36);
    const focusGoal = opts.focusGoal || 'balanced';
    const vitals = opts.vitals || null;
    const vitalsLine = vitals
        ? `Weakest subject=${vitals.weakestSubject || 'none'}, Reservoir=${Number(vitals.reservoirHours || 0).toFixed(1)}h, Deload=${Boolean(vitals.mesocycle?.isDeload)}`
        : 'Vitals unavailable';
    const lines = list.map((c, i) =>
        `[${i}] subj=${c.subject} ch="${c.chapter}" acc=${c.accuracyPct != null ? c.accuracyPct + '%' : 'unattempted'} wrong=${c.wrongCount} due=${c.dueCount} unsolved=${c.unsolvedCount} avg=${c.avgTimeSecs}s wt=${c.chapterWeight} theta=${c.theta ?? 'none'} err=${c.dominantError || 'none'}`
    );
    const questions = {};
    list.forEach((c, i) => {
        questions[`ch_${i}`] = {
            type: 'score',
            instructions: `Score priority (0=low, 1=moderate, 2=strong, 3=top priority) of "${c.chapter}" (${c.subject}) for focusGoal=${focusGoal} given prompt.`,
            legend: { '0': 'Low', '1': 'Moderate', '2': 'Strong', '3': 'Top priority' },
        };
    });
    return {
        model: 'gemini-decision-1',
        input: `User plan prompt: "${String(prompt || '').trim()}"\nFocusGoal: ${focusGoal}\n${vitalsLine}\nCandidate chapters:\n${lines.join('\n')}`,
        questions,
    };
}

export function buildPlanQuestionScorerPayload(prompt, perSubjectCandidates, opts = {}) {
    const list = (Array.isArray(perSubjectCandidates) ? perSubjectCandidates : []).slice(0, 45);
    const focusGoal = opts.focusGoal || 'balanced';
    const lines = list.map((q, i) => {
        const due = getDueStatus(q);
        const solved = isQuestionSolvedOrLogged(q);
        const snippet = solved ? String(q.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '[UNSOLVED_REDACTED]';
        return `[${i}] id=${q.id} subj=${normSubjKey(q.subject)} ch="${q.chapter || '?'}" tier=${getTierCode(q)} status=${q.status || 'unsolved'} due=${due.status} err=${q.errorReason || 'none'} t=${Math.round(Number(q.timeTaken) || 0)}s txt="${snippet}"`;
    });
    const questions = {};
    list.forEach((q, i) => {
        questions[`pq_${i}`] = {
            type: 'score',
            instructions: `Score usefulness (0=skip, 1=low, 2=good, 3=essential) of including question [${i}] in this study block (goal=${focusGoal}).`,
            legend: { '0': 'Skip', '1': 'Low', '2': 'Good', '3': 'Essential' },
        };
    });
    return {
        model: 'gemini-decision-1',
        input: `User plan prompt: "${String(prompt || '').trim()}"\nFocusGoal: ${focusGoal}\nCandidate questions:\n${lines.join('\n')}`,
        questions,
    };
}

function _resolveTargetSubjectsList(targetSubjects, prompt, prevPlan) {
    if (targetSubjects === 'physics') return ['physics'];
    if (targetSubjects === 'chemistry') return ['chemistry'];
    if (targetSubjects === 'maths') return ['maths'];
    if (targetSubjects === 'physics_chem') return ['physics', 'chemistry'];
    if (targetSubjects === 'physics_maths') return ['physics', 'maths'];
    if (targetSubjects === 'chem_maths') return ['chemistry', 'maths'];
    if (prevPlan && Array.isArray(prevPlan.blocks) && prevPlan.blocks.length > 0 && !/\ball\b/i.test(String(prompt || ''))) {
        const low = String(prompt || '').toLowerCase();
        const dropM = low.match(/\b(?:drop|skip|without|no)\s+(physics|phys|chemistry|chem|maths|math)\b/i);
        if (dropM) {
            const dropS = dropM[1].startsWith('phy') ? 'physics' : (dropM[1].startsWith('ch') ? 'chemistry' : 'maths');
            const filtered = prevPlan.blocks.map(b => b.subject).filter(s => s !== dropS);
            if (filtered.length > 0) return filtered;
        }
        if (/\b(?:make\s+it|swap|change|more\s+time|less\s+time|only\s+unsolved|harder|easier)\b/i.test(low)) {
            return prevPlan.blocks.map(b => b.subject);
        }
    }
    return ['physics', 'chemistry', 'maths'];
}

function _allocatePlanMinutes(subjects, totalMins, dataSnapshot) {
    const n = subjects.length;
    if (n === 0) return {};
    if (n === 1) return { [subjects[0]]: totalMins };
    const elo = dataSnapshot.elo || { physics: 1200, chemistry: 1200, maths: 1200 };
    const vitals = dataSnapshot.vitals || null;
    const units = (vitals && vitals.units) || {};
    const floors = (vitals && vitals.leash && vitals.leash.floors) || {};
    const step = 5;
    const minEach = Math.min(15, Math.max(5, Math.floor((totalMins / n) / step) * step));
    const baseTotal = minEach * n;
    let rem = Math.max(0, totalMins - baseTotal);
    const weights = subjects.map(s => {
        const e = Number(elo[s]) || 1200;
        const eloNeed = Math.max(100, 1700 - e) / 200;
        const fl = Number(floors[s]) || 20;
        const u = Number(units[s]) || 0;
        const unitNeed = Math.max(0.1, 1 - Math.min(1, u / Math.max(1, fl)));
        const weakBonus = (vitals && vitals.weakestSubject && normSubjKey(vitals.weakestSubject) === s) ? 0.5 : 0;
        return { s, w: eloNeed + unitNeed + weakBonus };
    });
    const sumW = weights.reduce((acc, x) => acc + x.w, 0) || 1;
    const minsMap = {};
    for (const x of weights) {
        const extra = Math.floor(((rem * (x.w / sumW)) / step)) * step;
        minsMap[x.s] = minEach + extra;
    }
    let allocated = Object.values(minsMap).reduce((a, b) => a + b, 0);
    const sorted = [...weights].sort((a, b) => b.w - a.w);
    let idx = 0;
    while (allocated + step <= totalMins) {
        const key = sorted[idx % sorted.length].s;
        minsMap[key] += step;
        allocated += step;
        idx++;
    }
    if (allocated < totalMins && sorted[0]) {
        minsMap[sorted[0].s] += (totalMins - allocated);
    }
    return minsMap;
}

export function buildPlanBlueprint(prompt, dataSnapshot = {}, opts = {}) {
    const cleanPrompt = String(prompt || '').trim();
    const prevPlan = opts.prevPlan || null;
    const totalMins = extractPlanMinutes(cleanPrompt, (prevPlan && prevPlan.totalMins) || 90);
    const focusGoal = opts.focusGoal || (prevPlan && prevPlan.focusGoal) || 'balanced';
    const targetSubjects = opts.targetSubjects || 'all_three';

    const rawNonMock = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && q.id != null && !isMockQuestion(q))
        : [];
    const candidateChapters = Array.isArray(opts.candidateChapters) && opts.candidateChapters.length > 0
        ? opts.candidateChapters
        : collectPlanCandidateChapters(dataSnapshot);
    const chScores = (opts.chapterScoreResponse && opts.chapterScoreResponse.answers) || {};
    const qScores = (opts.questionScoreResponse && opts.questionScoreResponse.answers) || {};
    const scoredQIds = Array.isArray(opts.scoredQuestionIds) ? opts.scoredQuestionIds : [];
    const qScoreById = new Map();
    scoredQIds.forEach((id, i) => {
        const sc = qScores[`pq_${i}`]?.score;
        if (Number.isFinite(Number(sc))) qScoreById.set(String(id), Number(sc));
    });

    const wantedSubjects = _resolveTargetSubjectsList(targetSubjects, cleanPrompt, prevPlan);
    const activeSubjects = wantedSubjects.filter(s =>
        candidateChapters.some(c => c.subject === s) || rawNonMock.some(q => normSubjKey(q.subject) === s)
    );
    const finalSubjects = activeSubjects.length > 0 ? activeSubjects : wantedSubjects;
    const minsMap = _allocatePlanMinutes(finalSubjects, totalMins, dataSnapshot);

    const blocks = [];
    const low = cleanPrompt.toLowerCase();
    for (let bIdx = 0; bIdx < finalSubjects.length; bIdx++) {
        const subj = finalSubjects[bIdx];
        const subjChaps = candidateChapters
            .map((c, gIdx) => ({ ...c, _globalIdx: gIdx }))
            .filter(c => c.subject === subj);
        if (subjChaps.length === 0) continue;

        let chosenChap = null;
        if (opts.explicitChapter && opts.explicitChapter !== 'any' && opts.explicitChapter !== 'TOP_BY_METRIC' && opts.explicitChapter !== 'BOTTOM_BY_METRIC') {
            chosenChap = subjChaps.find(c => c.chapter.toLowerCase() === String(opts.explicitChapter).toLowerCase()) || null;
        }
        if (!chosenChap) {
            const matchedInPrompt = findBestChapterMatch(low, subjChaps.map(c => c.chapter));
            if (matchedInPrompt) {
                chosenChap = subjChaps.find(c => c.chapter === matchedInPrompt) || null;
            }
        }
        if (!chosenChap && prevPlan && Array.isArray(prevPlan.blocks) && opts.sessionAction === 'tweak_plan') {
            const prevBlk = prevPlan.blocks.find(b => b.subject === subj);
            if (prevBlk && !/\bswap|replace|different|other\b/i.test(low)) {
                chosenChap = subjChaps.find(c => c.chapter === prevBlk.chapter) || null;
            }
        }
        if (!chosenChap) {
            chosenChap = [...subjChaps].sort((a, b) => {
                const sa = Number(chScores[`ch_${a._globalIdx}`]?.score);
                const sb = Number(chScores[`ch_${b._globalIdx}`]?.score);
                if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sb - sa;
                return (b._urgency || 0) - (a._urgency || 0);
            })[0];
        }

        const chapQs = rawNonMock.filter(q =>
            normSubjKey(q.subject) === subj &&
            String(q.chapter || 'Uncategorized').trim().toLowerCase() === chosenChap.chapter.toLowerCase()
        );
        const filteredPool = chapQs.filter(q => {
            if (opts.tierFilter && opts.tierFilter !== 'any' && !matchesTierFilter(q, opts.tierFilter)) return false;
            if (opts.resultFilter === 'unsolved' && isQuestionSolvedOrLogged(q)) return false;
            if (opts.resultFilter === 'wrong' && !(q.status === 'wrong' || q.status === 'error' || firstAttemptResult(q) === 'incorrect' || q.errorReason)) return false;
            return true;
        });
        const qPool = filteredPool.length > 0 ? filteredPool : chapQs;
        const rankedQs = [...qPool].sort((a, b) => {
            const dA = qScoreById.get(String(a.id));
            const dB = qScoreById.get(String(b.id));
            if (dA != null && dB != null && dA !== dB) return dB - dA;
            const dueA = getDueStatus(a).status === 'ready' ? 3 : 0;
            const dueB = getDueStatus(b).status === 'ready' ? 3 : 0;
            const wrongA = (a.status === 'wrong' || a.status === 'error' || firstAttemptResult(a) === 'incorrect') ? 2 : 0;
            const wrongB = (b.status === 'wrong' || b.status === 'error' || firstAttemptResult(b) === 'incorrect') ? 2 : 0;
            const unsolA = !isQuestionSolvedOrLogged(a) ? 1.5 : 0;
            const unsolB = !isQuestionSolvedOrLogged(b) ? 1.5 : 0;
            const wA = (focusGoal === 'clear_unsolved' ? unsolA * 3 + dueA + wrongA : dueA + wrongA + unsolA);
            const wB = (focusGoal === 'clear_unsolved' ? unsolB * 3 + dueB + wrongB : dueB + wrongB + unsolB);
            if (wA !== wB) return wB - wA;
            return (Number(b.qElo) || 0) - (Number(a.qElo) || 0);
        });

        const blockMins = minsMap[subj] || 30;
        const desiredCount = Math.max(3, Math.min(6, Math.round(blockMins / 7)));
        const pickedQs = rankedQs.slice(0, desiredCount);
        const reviewCount = pickedQs.filter(q => isQuestionSolvedOrLogged(q)).length;
        const unsolvedCountInSet = pickedQs.length - reviewCount;
        const paceCapSecs = pickedQs.length > 0
            ? Math.max(90, Math.min(480, Math.round((blockMins * 60) / pickedQs.length)))
            : 240;

        blocks.push({
            subject: subj,
            chapter: chosenChap.chapter,
            minutes: blockMins,
            accuracyPct: chosenChap.accuracyPct,
            wrongCount: chosenChap.wrongCount,
            dueCount: chosenChap.dueCount,
            unsolvedTotal: chosenChap.unsolvedCount,
            avgTimeSecs: chosenChap.avgTimeSecs,
            chapterWeight: chosenChap.chapterWeight,
            theta: chosenChap.theta,
            subjectElo: Math.round(Number(dataSnapshot.elo?.[subj]) || 1200),
            dominantError: chosenChap.dominantError,
            reviewCount,
            unsolvedCountInSet,
            paceCapSecs,
            questionIds: pickedQs.map(q => String(q.id)),
            questions: pickedQs,
        });
    }

    const allQuestionIds = blocks.flatMap(b => b.questionIds);
    return {
        totalMins,
        focusGoal,
        targetSubjects,
        blocks,
        allQuestionIds,
    };
}

export function buildEvidencePack(prompt, filters, queryResult, candidates, scoreResponse, dataSnapshot = {}, opts = {}) {
    const rawNonMock = Array.isArray(dataSnapshot.questions)
        ? dataSnapshot.questions.filter(q => q && q.id != null && !isMockQuestion(q))
        : [];
    const blueprint = opts.planBlueprint || queryResult?.planBlueprint || null;
    const blueprintQuestions = blueprint && Array.isArray(blueprint.blocks)
        ? blueprint.blocks.flatMap(b => Array.isArray(b.questions) ? b.questions : [])
        : [];
    const baseCandidates = blueprintQuestions.length > 0
        ? blueprintQuestions
        : ((Array.isArray(candidates) && candidates.length > 0)
            ? candidates
            : (REASONING_INTENTS.has(filters?.intent) ? rawNonMock : []));
    const pool = baseCandidates.slice(0, 150);
    const scoreAnswers = (scoreResponse && scoreResponse.answers) || {};

    let selected;
    if (blueprintQuestions.length > 0) {
        selected = blueprintQuestions.slice(0, 18);
    } else {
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
        selected = scored.slice(0, 15).map(item => item.q);
    }

    // Run report.js deterministic mistake summary over the candidate slice (solved/logged only)
    const loggedPool = pool.filter(isQuestionSolvedOrLogged);
    const mistakeReport = loggedPool.length > 0
        ? buildMistakeReport(loggedPool.slice(0, 120), {
            elo: dataSnapshot.elo,
            scopeText: queryResult.resolvedChapter || filters.subject || 'All',
        })
        : null;

    const studyTagMap = buildQuestionTagMap(dataSnapshot.studyTags || []);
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
            studyTags: (studyTagMap.get(String(q.id)) || []).map(t => ({ name: t.name, dueDate: t.dueDate || null })),
            recentLogs,
            // Anti-cheat: strictly omit question text / notes for unsolved questions
            textExcerpt: solved
                ? String(q.extractedText || '').replace(/\s+/g, ' ').trim().slice(0, 260)
                : '[REDACTED_UNSOLVED]',
            mistakeNote: solved && q.mistakeNote ? String(q.mistakeNote).slice(0, 180) : null,
        };
    });

    const weightMaps = {
        overrides: dataSnapshot.userChapterWeights || {},
        ai: dataSnapshot.chapterWeights || {},
    };
    const chaptersBySubject = buildWeakChaptersBySubject(rawNonMock, weightMaps, dataSnapshot.chapterTheta);

    const compactBlueprint = blueprint && Array.isArray(blueprint.blocks)
        ? {
            totalMins: blueprint.totalMins,
            focusGoal: blueprint.focusGoal,
            blocks: blueprint.blocks.map(b => ({
                subject: b.subject,
                chapter: b.chapter,
                minutes: b.minutes,
                accuracyPct: b.accuracyPct,
                wrongCount: b.wrongCount,
                dueCount: b.dueCount,
                unsolvedTotal: b.unsolvedTotal,
                subjectElo: b.subjectElo,
                dominantError: b.dominantError,
                reviewCount: b.reviewCount,
                unsolvedCountInSet: b.unsolvedCountInSet,
                paceCapSecs: b.paceCapSecs,
                questionIds: b.questionIds,
            })),
        }
        : null;

    // Enforce hard char cap (~12,000 chars ≈ 3,000 tokens)
    const pack = {
        prompt: String(prompt || '').trim(),
        filters,
        resolvedChapter: queryResult.resolvedChapter || null,
        todaySolvedCount: Number(queryResult.todaySolvedCount) || 0,
        aggregates: queryResult.aggregates,
        topChapters: (queryResult.chapterRows || []).slice(0, 8),
        chaptersBySubject,
        planBlueprint: compactBlueprint,
        elo: queryResult.eloView || null,
        vitals: queryResult.vitalsView || null,
        cortexLeaks: (queryResult.cortexLeaks || []).slice(0, 6),
        schedule: queryResult.scheduleView || null,
        mistakeSignals: mistakeReport ? mistakeReport.signals : [],
        topMistakeTags: mistakeReport ? mistakeReport.tagRows.slice(0, 6) : [],
        studyTagsSummary: (Array.isArray(dataSnapshot.studyTags) ? dataSnapshot.studyTags : []).slice(0, 25).map(t => ({
            name: t.name,
            count: Array.isArray(t.questionIds) ? t.questionIds.length : 0,
            dueDate: t.dueDate || null,
        })),
        questions: evidenceRows,
    };

    let serialized = JSON.stringify(pack);
    while (serialized.length > 12000 && pack.questions.length > 3) {
        pack.questions.pop();
        serialized = JSON.stringify(pack);
    }
    if (serialized.length > 12000 && pack.topChapters?.length > 4) {
        pack.topChapters = pack.topChapters.slice(0, 4);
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

    const hasBlueprint = Boolean(evidencePackObj && evidencePackObj.pack && evidencePackObj.pack.planBlueprint);
    const planRules = hasBlueprint
        ? [
            'PLAN FORMAT RULES:',
            '- Open with ONE concise sentence linking today\'s target/reservoir to the planned minutes.',
            '- Output ONE markdown section per planned block using EXACT heading syntax: `### SUBJECT — Chapter (XXm)` (e.g. `### PHYSICS — Electrostatics (45m)`).',
            '- Under each block heading, give 2-3 ultra-specific bullet points citing the block\'s exact question mix (`reviewCount` review + `unsolvedCountInSet` unsolved), pace cap in minutes/seconds, dominant mistake/leak pattern, and clickable `[qid]` references from that block.',
            '- Close with one short sentence asking whether the student wants to start a study session now or tweak anything.',
        ]
        : [];

    const systemText = [
        'You are Chubby, a concise, sharp, supportive read-only JEE prep telemetry analyst inside JEEMaxxing.',
        'STRICT GROUNDING RULES:',
        '1. Use ONLY the numbers, chapters, tags, and question IDs present in the EVIDENCE_PACK JSON below.',
        '2. NEVER invent question IDs, solve times, counts, or accuracy numbers not in EVIDENCE_PACK.',
        '3. Whenever referencing a specific question from EVIDENCE_PACK, cite its exact ID in square brackets like [jee-phys-rot-q12].',
        '4. If a question shows "[REDACTED_UNSOLVED]", do not guess or reconstruct its problem statement.',
        '5. Keep the response crisp, actionable, and structured cleanly (under 300 words).',
        '6. Never mention raw internal JSON field names like "EVIDENCE_PACK", "topChapters", "planBlueprint", or "chaptersBySubject" — write naturally for the student.',
        ...planRules,
    ].join('\n');

    const rawHistory = Array.isArray(opts.conversationHistory) ? opts.conversationHistory : [];
    const priorTurns = rawHistory
        .slice(-6)
        .filter(t => t && (t.role === 'user' || t.role === 'model') && Array.isArray(t.parts) && t.parts.some(p => p && typeof p.text === 'string' && p.text.trim()))
        .map(t => ({
            role: t.role,
            parts: t.parts
                .filter(p => p && typeof p.text === 'string' && p.text.trim())
                .map(p => ({ text: p.text.slice(0, 1200) })),
        }));

    return {
        systemInstruction: {
            parts: [{ text: systemText }],
        },
        contents: [
            ...priorTurns,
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
        // Only strip bracketed tokens that look like question IDs cleanly (no ugly marker prose)
        if (/^(jee-|q\d+|rot|calc|phys|chem|math|[a-z]+-[a-z0-9-]+q?\d+)/i.test(inner)) {
            droppedSet.add(inner);
            return '';
        }
        return full;
    });

    // Also catch bare unbracketed jee-... tokens
    cleanText = cleanText.replace(/\b(jee-[a-z0-9-]+)\b/gi, (full, id) => {
        if (allowed.has(id)) {
            verifiedSet.add(id);
            return id;
        }
        droppedSet.add(id);
        return '';
    });

    cleanText = cleanText
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([,.;:!?])/g, '$1')
        .trim();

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

    const hasExplicitBlitzWord = /\b(session|focus\s+session|study\s+session|practice\s+session|blitz|custom\s+practice|timed\s+drill|timed\s+practice|practice\s+set|timed\s+set)\b/i.test(clean);
    const hasPickTimedPattern = /\b(pick|take|give|start|run|make|build|generate|create|set)\b/i.test(clean)
        && /\b(them|these|those|above|that\s+list|\d+\s*(?:questions?|qs?|min|mins|minutes?|m|secs?|s))\b/i.test(clean)
        && /\b(practice|drill|session|blitz|set|test|timed|timer|min|mins|minutes?|secs?)\b/i.test(clean);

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
    const localRoute = routeLocally(clean, { chapters: meta.chapters, tags: meta.tags, studyTags: dataSnapshot.studyTags });
    const hasExplicitScope = localRoute.filters.chapter !== 'any'
        || localRoute.filters.subject !== 'any'
        || localRoute.filters.studyTag !== 'any';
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
        resolvedLabel = (workingSet && (workingSet.resolvedChapter || (workingSet.filters && workingSet.filters.studyTag !== 'any' ? workingSet.filters.studyTag : '') || (workingSet.filters && workingSet.filters.subject !== 'any' ? workingSet.filters.subject : ''))) || 'Selected';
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
        resolvedLabel = (filters.studyTag && filters.studyTag !== 'any')
            ? filters.studyTag
            : (qr.resolvedChapter || (filters.subject !== 'any' ? filters.subject : 'Custom'));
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
        ? `${resolvedLabel.charAt(0).toUpperCase()}${resolvedLabel.slice(1)} Session`
        : 'Custom Session';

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

/**
 * Detect a "Hey Chubby" voice wake phrase and extract any trailing command.
 * Pure string helper (safe for Node & browser).
 */
export function matchWakePhrase(transcript) {
    const clean = String(transcript || '').replace(/\s+/g, ' ').trim();
    if (!clean) return { matched: false, command: '' };
    const m = clean.match(/\b(?:hey|hay|hi|ok|okay)\s+(?:chubby|chabby|chuby|chubi|chubbie|chubby's|chobby)\b[,:\s?!.-]*(.*)$/i);
    if (!m) return { matched: false, command: '' };
    return {
        matched: true,
        command: String(m[1] || '').replace(/^[,:\s?!.-]+/, '').trim(),
    };
}
