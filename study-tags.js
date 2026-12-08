/**
 * study-tags.js — Universal Study Tags & Intelligent Schedule Date Parser.
 *
 * Pure, zero-DOM ES module with zero dependency on storage.js so storage.js
 * can safely import mergeStudyTags without circular TDZ issues.
 *
 * Kept strictly separate from Cortex's mistake tags (`q.tags`) so temporal
 * or collection tags like "Complete by Dec 9" never pollute leak metrics.
 */

const DAY_ROLLOVER_HOUR = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LOOKUP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
};
const WEEKDAY_LOOKUP = {
    sun: 0, sunday: 0,
    mon: 1, monday: 1,
    tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5,
    sat: 6, saturday: 6,
};

function pad2(n) {
    return String(n).padStart(2, '0');
}

export function formatDayKey(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Matches storage.js todayLocalKey() 4:00 AM rollover boundary.
 */
export function localDayKey(nowMs = Date.now()) {
    const base = nowMs instanceof Date ? nowMs : new Date(Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now());
    return formatDayKey(new Date(base.getTime() - DAY_ROLLOVER_HOUR * 3600000));
}

export function parseDayKeyToNoonDate(dayKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || '').trim());
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10) - 1;
    const da = parseInt(m[3], 10);
    const d = new Date(y, mo, da, 12, 0, 0, 0);
    if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== da) return null;
    return d;
}

export function isValidDayKey(dayKey) {
    return Boolean(parseDayKeyToNoonDate(dayKey));
}

export function addDaysToKey(dayKey, deltaDays) {
    const d = parseDayKeyToNoonDate(dayKey);
    if (!d) return null;
    d.setDate(d.getDate() + (Number(deltaDays) || 0));
    return formatDayKey(d);
}

export function formatShortDateLabel(dayKey) {
    const d = parseDayKeyToNoonDate(dayKey);
    if (!d) return '';
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
}

export function formatScheduleDayHeading(dayKey) {
    const d = parseDayKeyToNoonDate(dayKey);
    if (!d) return String(dayKey || '');
    return `${WEEKDAYS_SHORT[d.getDay()].toUpperCase()} · ${pad2(d.getDate())} ${MONTHS_SHORT[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
}

function normalizeTagName(name) {
    return String(name || '').replace(/\s+/g, ' ').trim();
}

function normalizedTagKey(name) {
    return normalizeTagName(name).toLowerCase();
}

function capitalizeLeading(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function resolveMonthDayToKey(baseKey, monthNum, dayNum) {
    const base = parseDayKeyToNoonDate(baseKey);
    if (!base || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) return null;
    let year = base.getFullYear();
    let cand = new Date(year, monthNum - 1, dayNum, 12, 0, 0, 0);
    if (cand.getMonth() !== monthNum - 1 || cand.getDate() !== dayNum) return null;
    // If more than 14 days in the past, assume next year
    if (cand.getTime() < base.getTime() - 14 * DAY_MS) {
        year += 1;
        cand = new Date(year, monthNum - 1, dayNum, 12, 0, 0, 0);
        if (cand.getMonth() !== monthNum - 1 || cand.getDate() !== dayNum) return null;
    }
    return formatDayKey(cand);
}

/**
 * Deterministic offline intelligent tag date parser.
 * Canonicalizes relative temporal phrases ("complete by tomorrow") into
 * anchored date labels ("Complete by Dec 9") so they never drift or collide.
 */
export function parseIntelligentTagDate(rawName, { nowMs = Date.now(), todayKey = null, examDate = null } = {}) {
    const clean = normalizeTagName(rawName);
    if (!clean) {
        return { isScheduled: false, dueDate: null, canonicalName: '', label: null, matchedPhrase: null, isRelative: false };
    }

    const baseKey = isValidDayKey(todayKey) ? todayKey : localDayKey(nowMs);
    const baseDate = parseDayKeyToNoonDate(baseKey);
    const low = clean.toLowerCase();

    let dueDate = null;
    let matchedPhrase = null;
    let matchedSpan = null;
    let isRelative = false;

    const tryMatch = (rx, computeDateFn, rel) => {
        if (dueDate) return;
        const m = rx.exec(low);
        if (!m) return;
        const resolved = computeDateFn(m);
        if (resolved && isValidDayKey(resolved)) {
            dueDate = resolved;
            matchedPhrase = m[0];
            matchedSpan = [m.index, m.index + m[0].length];
            isRelative = rel;
        }
    };

    // 1. Explicit ISO date (YYYY-MM-DD)
    tryMatch(/\b(\d{4}-\d{2}-\d{2})\b/i, (m) => m[1], false);

    // 2. Relative multi-word first: "day after tomorrow" before "tomorrow"
    tryMatch(/\bday\s+after\s+tomorrow\b/i, () => addDaysToKey(baseKey, 2), true);
    tryMatch(/\b(?:tomorrow|tmrw|tmr)\b/i, () => addDaysToKey(baseKey, 1), true);
    tryMatch(/\b(?:today|tonight|eod)\b/i, () => baseKey, true);
    tryMatch(/\bin\s+(\d{1,3})\s+days?\b/i, (m) => {
        const n = parseInt(m[1], 10);
        return (n >= 0 && n <= 365) ? addDaysToKey(baseKey, n) : null;
    }, true);
    tryMatch(/\bthis\s+weekend\b/i, () => {
        const dow = baseDate.getDay();
        const delta = dow === 6 || dow === 0 ? 0 : (6 - dow);
        return addDaysToKey(baseKey, delta);
    }, true);
    tryMatch(/\bnext\s+week\b/i, () => addDaysToKey(baseKey, 7), true);

    // 3. Before / by exam
    if (!dueDate && examDate && isValidDayKey(examDate)) {
        tryMatch(/\b(?:before|by)\s+(?:my\s+)?(?:jee\s+)?exam\b/i, () => addDaysToKey(examDate, -1) || examDate, true);
    }

    // 4. Weekdays: "friday", "next friday", "on mon"
    tryMatch(/\b(?:(next)\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thu|friday|fri|saturday|sat|sunday|sun)\b/i, (m) => {
        const hasNext = Boolean(m[1]);
        const targetDow = WEEKDAY_LOOKUP[m[2].toLowerCase()];
        if (targetDow == null) return null;
        const curDow = baseDate.getDay();
        let delta = (targetDow - curDow + 7) % 7;
        if (delta === 0) delta = 7;
        if (hasNext && delta <= 2) delta += 7;
        return addDaysToKey(baseKey, delta);
    }, true);

    // 5. Explicit month+day ("15 dec", "dec 15", "15th december")
    tryMatch(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\b/i, (m) => {
        return resolveMonthDayToKey(baseKey, MONTH_LOOKUP[m[2].toLowerCase()], parseInt(m[1], 10));
    }, false);
    tryMatch(/\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => {
        return resolveMonthDayToKey(baseKey, MONTH_LOOKUP[m[1].toLowerCase()], parseInt(m[2], 10));
    }, false);

    // 6. Numeric DD/MM or DD-MM
    tryMatch(/\b(\d{1,2})[\/-](\d{1,2})\b/i, (m) => {
        const d = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        return resolveMonthDayToKey(baseKey, mo, d);
    }, false);

    if (!dueDate) {
        return {
            isScheduled: false,
            dueDate: null,
            canonicalName: clean,
            label: null,
            matchedPhrase: null,
            isRelative: false,
        };
    }

    const shortLabel = formatShortDateLabel(dueDate);
    let canonicalName = clean;
    if (isRelative && matchedSpan) {
        const before = clean.slice(0, matchedSpan[0]);
        const after = clean.slice(matchedSpan[1]);
        const replaced = `${before}${shortLabel}${after}`.replace(/\s+/g, ' ').trim();
        canonicalName = capitalizeLeading(replaced);
    }

    return {
        isScheduled: true,
        dueDate,
        canonicalName,
        label: shortLabel,
        matchedPhrase,
        isRelative,
    };
}

function normSubject(s) {
    const k = String(s || '').toLowerCase().trim();
    if (k === 'math' || k === 'mathematics') return 'maths';
    if (k === 'chemistry' || k === 'chem') return 'chemistry';
    if (k === 'maths') return 'maths';
    return 'physics';
}

function sanitizeTagRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = raw.id != null ? String(raw.id).trim() : '';
    const name = normalizeTagName(raw.name);
    if (!id || !name) return null;
    const dueDate = isValidDayKey(raw.dueDate) ? String(raw.dueDate) : null;
    const qSet = new Set();
    for (const qid of (Array.isArray(raw.questionIds) ? raw.questionIds : [])) {
        if (qid != null && String(qid).trim()) qSet.add(String(qid).trim());
    }
    const createdAt = Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0 ? Number(raw.createdAt) : Date.now();
    const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : createdAt;
    const addedAtByQid = {};
    const rawMap = (raw.addedAtByQid && typeof raw.addedAtByQid === 'object') ? raw.addedAtByQid : {};
    for (const qid of qSet) {
        const ts = Number(rawMap[qid]);
        addedAtByQid[qid] = (Number.isFinite(ts) && ts > 0) ? ts : createdAt;
    }
    return {
        id,
        name: name.slice(0, 64),
        rawPhrase: raw.rawPhrase ? normalizeTagName(raw.rawPhrase).slice(0, 64) : null,
        dueDate,
        smartSource: raw.smartSource ? String(raw.smartSource).slice(0, 32) : null,
        questionIds: Array.from(qSet),
        addedAtByQid,
        createdAt,
        updatedAt,
    };
}

/**
 * Create or merge a StudyTag.
 * Temporal collision guard: scheduled tags key on composite (normalizedName, dueDate)
 * after canonicalizing relative phrases, so "complete by tomorrow" on two different
 * days NEVER collides.
 */
export function upsertStudyTag(tags, {
    name,
    questionIds = [],
    dueDate = undefined,
    nowMs = Date.now(),
    todayKey = null,
    examDate = null,
} = {}) {
    const cleanInput = normalizeTagName(name);
    if (!cleanInput) return { tags: Array.isArray(tags) ? [...tags] : [], tag: null, created: false };

    const parsed = parseIntelligentTagDate(cleanInput, { nowMs, todayKey, examDate });
    const finalDueDate = dueDate !== undefined
        ? (isValidDayKey(dueDate) ? dueDate : null)
        : parsed.dueDate;

    const finalName = (dueDate === undefined && parsed.isRelative && parsed.canonicalName)
        ? parsed.canonicalName
        : cleanInput;

    const rawPhrase = (dueDate === undefined && parsed.isRelative && parsed.canonicalName && normalizedTagKey(parsed.canonicalName) !== normalizedTagKey(cleanInput))
        ? cleanInput
        : null;

    const list = (Array.isArray(tags) ? tags : []).map(sanitizeTagRecord).filter(Boolean);
    const targetNameKey = normalizedTagKey(finalName);
    const targetDateKey = finalDueDate || '';

    const incomingIds = Array.from(new Set(
        (Array.isArray(questionIds) ? questionIds : [])
            .filter(id => id != null && String(id).trim())
            .map(id => String(id).trim())
    ));

    const existingIdx = list.findIndex(t =>
        normalizedTagKey(t.name) === targetNameKey && (t.dueDate || '') === targetDateKey
    );

    if (existingIdx >= 0) {
        const cur = list[existingIdx];
        const nextIds = Array.from(new Set([...cur.questionIds, ...incomingIds]));
        const nextAdded = { ...(cur.addedAtByQid || {}) };
        for (const qid of incomingIds) {
            if (!Number.isFinite(Number(nextAdded[qid]))) {
                nextAdded[qid] = nowMs;
            }
        }
        const updated = {
            ...cur,
            rawPhrase: cur.rawPhrase || rawPhrase,
            smartSource: cur.smartSource || parsed.matchedPhrase || null,
            questionIds: nextIds,
            addedAtByQid: nextAdded,
            updatedAt: nowMs,
        };
        list[existingIdx] = updated;
        return { tags: list, tag: updated, created: false };
    }

    const addedAtByQid = {};
    for (const qid of incomingIds) addedAtByQid[qid] = nowMs;

    const createdTag = {
        id: `stag_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        name: finalName.slice(0, 64),
        rawPhrase,
        dueDate: finalDueDate,
        smartSource: parsed.matchedPhrase || null,
        questionIds: incomingIds,
        addedAtByQid,
        createdAt: nowMs,
        updatedAt: nowMs,
    };

    return {
        tags: [createdTag, ...list],
        tag: createdTag,
        created: true,
    };
}

export function toggleQuestionsInTag(tags, tagId, questionIds, forceAdd = null, nowMs = Date.now()) {
    const list = (Array.isArray(tags) ? tags : []).map(sanitizeTagRecord).filter(Boolean);
    const idx = list.findIndex(t => t.id === String(tagId || ''));
    if (idx < 0) return list;

    const cur = list[idx];
    const targetIds = Array.from(new Set(
        (Array.isArray(questionIds) ? questionIds : [])
            .filter(id => id != null && String(id).trim())
            .map(id => String(id).trim())
    ));
    if (targetIds.length === 0) return list;

    const curSet = new Set(cur.questionIds);
    const allPresent = targetIds.every(id => curSet.has(id));
    const shouldAdd = forceAdd === true ? true : (forceAdd === false ? false : !allPresent);
    const nextAdded = { ...(cur.addedAtByQid || {}) };

    if (shouldAdd) {
        for (const id of targetIds) {
            curSet.add(id);
            if (!Number.isFinite(Number(nextAdded[id]))) nextAdded[id] = nowMs;
        }
    } else {
        for (const id of targetIds) {
            curSet.delete(id);
            delete nextAdded[id];
        }
    }

    list[idx] = {
        ...cur,
        questionIds: Array.from(curSet),
        addedAtByQid: nextAdded,
        updatedAt: nowMs,
    };
    return list;
}

export function renameStudyTag(tags, tagId, newName, { nowMs = Date.now(), todayKey = null, examDate = null } = {}) {
    const clean = normalizeTagName(newName);
    if (!clean) return Array.isArray(tags) ? [...tags] : [];
    const list = (Array.isArray(tags) ? tags : []).map(sanitizeTagRecord).filter(Boolean);
    const idx = list.findIndex(t => t.id === String(tagId || ''));
    if (idx < 0) return list;
    const cur = list[idx];
    const parsed = parseIntelligentTagDate(clean, { nowMs, todayKey, examDate });
    const nextName = (parsed.isRelative && parsed.canonicalName) ? parsed.canonicalName : clean;
    list[idx] = {
        ...cur,
        name: nextName.slice(0, 64),
        dueDate: parsed.isScheduled ? parsed.dueDate : cur.dueDate,
        smartSource: parsed.matchedPhrase || cur.smartSource,
        updatedAt: nowMs,
    };
    return list;
}

export function rescheduleStudyTag(tags, tagId, newDueDate, nowMs = Date.now()) {
    const list = (Array.isArray(tags) ? tags : []).map(sanitizeTagRecord).filter(Boolean);
    const idx = list.findIndex(t => t.id === String(tagId || ''));
    if (idx < 0) return list;
    const cur = list[idx];
    const nextDue = newDueDate && isValidDayKey(newDueDate) ? newDueDate : null;
    list[idx] = {
        ...cur,
        dueDate: nextDue,
        updatedAt: nowMs,
    };
    return list;
}

export function deleteStudyTag(tags, tagId) {
    const target = String(tagId || '');
    return (Array.isArray(tags) ? tags : [])
        .map(sanitizeTagRecord)
        .filter(t => t && t.id !== target);
}

export function pruneDeletedQuestionIds(tags, liveIdSet) {
    if (!(liveIdSet instanceof Set)) return Array.isArray(tags) ? [...tags] : [];
    return (Array.isArray(tags) ? tags : []).map(raw => {
        const t = sanitizeTagRecord(raw);
        if (!t) return null;
        const kept = t.questionIds.filter(id => liveIdSet.has(id));
        if (kept.length === t.questionIds.length) return t;
        const nextAdded = {};
        for (const id of kept) nextAdded[id] = t.addedAtByQid[id] || t.createdAt;
        return { ...t, questionIds: kept, addedAtByQid: nextAdded };
    }).filter(Boolean);
}

/**
 * O(1) lookup map builder: Map<string, StudyTag[]>.
 * Call once per render pass so app.js, matrix.js, schedule-calendar.js, and
 * chubby.js never scan all tags per card.
 */
export function buildQuestionTagMap(studyTags) {
    const map = new Map();
    const list = (Array.isArray(studyTags) ? studyTags : []).map(sanitizeTagRecord).filter(Boolean);
    // Scheduled tags first (earliest dueDate first), then alphabetical
    list.sort((a, b) => {
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        return a.name.localeCompare(b.name);
    });
    for (const tag of list) {
        for (const qid of tag.questionIds) {
            let bucket = map.get(qid);
            if (!bucket) {
                bucket = [];
                map.set(qid, bucket);
            }
            bucket.push(tag);
        }
    }
    return map;
}

function parseTimestampMs(val) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string' && val.trim()) {
        const ms = Date.parse(val);
        if (Number.isFinite(ms) && ms > 0) return ms;
    }
    return 0;
}

/**
 * Post-creation completion semantics:
 * NEVER counts a scheduled question as done based on bare historical q.status === 'solved'.
 * Counts as done ONLY if attempted/solved at ts >= thresholdMs OR completed in a
 * Chubby Blitz session item recorded at >= thresholdMs.
 */
export function isScheduledQuestionDone(q, thresholdMs, chubbyPractices = []) {
    if (!q || q.id == null) return false;
    const qid = String(q.id);
    const t0 = Number(thresholdMs) || 0;

    // 1. Direct question solve/review/attempt timestamps post-tag
    for (const cand of [q.lastSolvedAt, q.lastReviewedAt, q.lastAttempted]) {
        const ts = parseTimestampMs(cand);
        if (ts >= t0 && ts > 0) return true;
    }

    // 2. Question historyLogs entries post-tag
    if (Array.isArray(q.historyLogs)) {
        for (const log of q.historyLogs) {
            if (!log) continue;
            const ts = parseTimestampMs(log.timestamp || log.at || log.ts);
            if (ts >= t0 && ts > 0 && (log.result === 'correct' || log.result === 'incorrect')) {
                return true;
            }
        }
    }

    // 3. Chubby Blitz runs post-tag
    if (Array.isArray(chubbyPractices)) {
        for (const sess of chubbyPractices) {
            if (!sess || typeof sess !== 'object') continue;
            const sessTs = parseTimestampMs(sess.endedAt || sess.updatedAt || sess.startedAt);
            if (sessTs < t0) continue;
            if (!Array.isArray(sess.items)) continue;
            for (const it of sess.items) {
                if (!it || String(it.qid) !== qid) continue;
                const itemTs = parseTimestampMs(it.submittedAt || it.at || sessTs);
                if (itemTs >= t0 && (it.result === 'correct' || it.result === 'incorrect')) {
                    return true;
                }
            }
        }
    }

    return false;
}

/**
 * Build schedule calendar index grouped by YYYY-MM-DD, with overdue rollup
 * and strict post-creation completion tracking.
 */
export function buildScheduleIndex(studyTags, questions = [], todayKey = null, chubbyPractices = []) {
    const effectiveToday = isValidDayKey(todayKey) ? todayKey : localDayKey(Date.now());
    const qById = new Map();
    for (const q of (Array.isArray(questions) ? questions : [])) {
        if (q && q.id != null) qById.set(String(q.id), q);
    }

    const byDate = new Map();
    const overdueMap = new Map(); // qid -> entry (deduped)

    const tags = (Array.isArray(studyTags) ? studyTags : []).map(sanitizeTagRecord).filter(Boolean);
    for (const tag of tags) {
        if (!tag.dueDate) continue;
        let bucket = byDate.get(tag.dueDate);
        if (!bucket) {
            bucket = {
                dateKey: tag.dueDate,
                tags: [],
                entriesByQid: new Map(),
                questionIds: [],
                doneIds: [],
                total: 0,
                doneCount: 0,
                subjects: { physics: 0, chemistry: 0, maths: 0 },
            };
            byDate.set(tag.dueDate, bucket);
        }
        bucket.tags.push(tag);

        for (const qid of tag.questionIds) {
            const q = qById.get(qid);
            if (!q) continue;
            const thresholdMs = Number(tag.addedAtByQid?.[qid]) || tag.createdAt || 0;
            const done = isScheduledQuestionDone(q, thresholdMs, chubbyPractices);
            const subj = normSubject(q.subject);

            const prevEntry = bucket.entriesByQid.get(qid);
            if (!prevEntry) {
                bucket.entriesByQid.set(qid, {
                    qid,
                    question: q,
                    subject: subj,
                    done,
                    tagIds: [tag.id],
                    tagNames: [tag.name],
                });
            } else {
                prevEntry.tagIds.push(tag.id);
                prevEntry.tagNames.push(tag.name);
                // If multiple tags schedule the same qid on the same date, count done if latest threshold satisfied
                if (prevEntry.done && !done) prevEntry.done = false;
            }
        }
    }

    for (const bucket of byDate.values()) {
        const entries = Array.from(bucket.entriesByQid.values());
        bucket.entries = entries;
        bucket.questionIds = entries.map(e => e.qid);
        bucket.doneIds = entries.filter(e => e.done).map(e => e.qid);
        bucket.total = entries.length;
        bucket.doneCount = bucket.doneIds.length;
        for (const e of entries) {
            bucket.subjects[e.subject] = (bucket.subjects[e.subject] || 0) + 1;
            if (bucket.dateKey < effectiveToday && !e.done && !overdueMap.has(e.qid)) {
                overdueMap.set(e.qid, { ...e, dueDate: bucket.dateKey });
            }
        }
    }

    const overdueEntries = Array.from(overdueMap.values());
    const overdueSubjects = { physics: 0, chemistry: 0, maths: 0 };
    for (const e of overdueEntries) {
        overdueSubjects[e.subject] = (overdueSubjects[e.subject] || 0) + 1;
    }

    const todayBucket = byDate.get(effectiveToday);
    const dueTodayCount = todayBucket ? Math.max(0, todayBucket.total - todayBucket.doneCount) : 0;
    const overdueCount = overdueEntries.length;

    let totalScheduledCount = 0;
    for (const b of byDate.values()) totalScheduledCount += b.total;

    return {
        todayKey: effectiveToday,
        byDate,
        overdue: {
            entries: overdueEntries,
            questionIds: overdueEntries.map(e => e.qid),
            total: overdueCount,
            subjects: overdueSubjects,
        },
        dueTodayCount,
        overdueCount,
        totalScheduledCount,
    };
}

/**
 * Conflict-free union merge for multi-tab / IDB synchronization.
 */
export function mergeStudyTags(localList, remoteList, cap = 300) {
    const byId = new Map();
    const consider = (raw) => {
        const entry = sanitizeTagRecord(raw);
        if (!entry) return;
        const cur = byId.get(entry.id);
        if (!cur) {
            byId.set(entry.id, entry);
            return;
        }
        if (entry.updatedAt > cur.updatedAt) {
            byId.set(entry.id, entry);
        } else if (entry.updatedAt === cur.updatedAt) {
            const mergedIds = Array.from(new Set([...cur.questionIds, ...entry.questionIds]));
            const mergedAdded = { ...(cur.addedAtByQid || {}), ...(entry.addedAtByQid || {}) };
            byId.set(entry.id, { ...cur, questionIds: mergedIds, addedAtByQid: mergedAdded });
        }
    };
    if (Array.isArray(localList)) localList.forEach(consider);
    if (Array.isArray(remoteList)) remoteList.forEach(consider);
    return Array.from(byId.values())
        .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
        .slice(0, cap);
}
