/**
 * chubby-actions.js — Pure fast-action parser, Gemini 4 Hydrogen tool schemas,
 * and Tier-1 / Tier-2 / Tier-3 dispatcher with Undo support for CHUBBY OS.
 *
 * Imports only storage.js & chubby-engine.js so parseFastAction and Tier-2 Undo
 * run cleanly in Node smoke tests as well as in the browser.
 */

import {
    AppState,
    saveAllAsync,
    flushSaves,
    normSubjKey,
    isMockQuestion,
    setChapterWeightOverride,
    getDueStatus,
    todayLocalKey,
} from './storage.js';
import {
    executeQuery,
    routeLocally,
    collectBankMeta,
    formatDurationCompact,
    isQuestionSolvedOrLogged,
} from './chubby-engine.js';
import {
    upsertStudyTag,
    parseIntelligentTagDate,
    buildQuestionTagMap,
} from './study-tags.js';

// ── Gemini 4 Hydrogen Native Function Declarations ───────────────────────────

export const CHUBBY_TOOL_DECLARATIONS = [
    {
        name: 'query_bank',
        description: 'Filter, rank, and inspect JEE questions or chapter stats from the live IndexedDB bank.',
        parameters: {
            type: 'OBJECT',
            properties: {
                subject: { type: 'STRING', description: 'any, physics, chemistry, or maths' },
                chapter: { type: 'STRING', description: 'Exact chapter name, any, TOP_BY_METRIC, or BOTTOM_BY_METRIC' },
                resultFilter: { type: 'STRING', description: 'any, unsolved, attempted, wrong, correct, due, overdue, mastered, low_recall, high_lapse, fast_wrong, has_image, slow_2x, incubating' },
                questionType: { type: 'STRING', description: 'any, mcq, multi_mcq, numeric, text' },
                tierFilter: { type: 'STRING', description: 'any, T1_T2, T3_T4, T5_PLUS, T6_T7' },
                studyTag: { type: 'STRING', description: 'Optional exact Study Tag name or any' },
                metric: { type: 'STRING', description: 'total_time, avg_time, accuracy, wrong_count, qelo, retrievability, lapses, chapter_weight, cortex_priority, recency, unsolved_count' },
                sort: { type: 'STRING', description: 'desc or asc' },
                limit: { type: 'INTEGER', description: 'Max number of questions to return (default 15, max 30)' },
            },
        },
    },
    {
        name: 'get_telemetry',
        description: 'Read live telemetry across Heartbeat, ELO, CNS Load, Cortex leaks, Mocks, Focus Pact ledger, Daily Bounty, Chubby Blitz history, Void Schedule, or Study Tags.',
        parameters: {
            type: 'OBJECT',
            properties: {
                domain: { type: 'STRING', description: 'heartbeat, elo, cns, cortex, mocks, focus, bounty, practices, schedule, study_tags' },
            },
            required: ['domain'],
        },
    },
    {
        name: 'prepare_blitz_preview',
        description: 'Build a 1-tap Chubby Custom Timed Blitz Preview Card from a list of question IDs.',
        parameters: {
            type: 'OBJECT',
            properties: {
                title: { type: 'STRING', description: 'Short descriptive Blitz title' },
                questionIds: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Ordered list of question IDs (1..30)' },
                durationMinutes: { type: 'NUMBER', description: 'Total countdown minutes (0 for untimed)' },
            },
            required: ['questionIds'],
        },
    },
    {
        name: 'navigate_app',
        description: 'Navigate JEEMaxxing to a tab, subject, chapter, Chapter Galaxy, Progress Chronicle, or toggle Roast/Parchment theme.',
        parameters: {
            type: 'OBJECT',
            properties: {
                target: { type: 'STRING', description: 'dashboard, errors, practice, mocks, settings, galaxy, chronicle, theme_toggle, chapter' },
                subject: { type: 'STRING', description: 'Optional physics, chemistry, or maths' },
                chapter: { type: 'STRING', description: 'Optional chapter name when target is chapter' },
            },
            required: ['target'],
        },
    },
    {
        name: 'control_pomodoro',
        description: 'Start, pause, resume, skip break, or extend the Focus Pact / Pomodoro timer.',
        parameters: {
            type: 'OBJECT',
            properties: {
                action: { type: 'STRING', description: 'start, pause, resume, skip_break, add_break' },
                workMinutes: { type: 'INTEGER', description: 'Work sprint length in minutes (e.g. 25 or 50)' },
                breakMinutes: { type: 'INTEGER', description: 'Break length in minutes (e.g. 5 or 10)' },
                subject: { type: 'STRING', description: 'physics, chemistry, or maths' },
            },
            required: ['action'],
        },
    },
    {
        name: 'start_vault_queue',
        description: 'Launch the Daily Fix Queue or a chapter-specific Error Vault SR review drawer.',
        parameters: {
            type: 'OBJECT',
            properties: {
                mode: { type: 'STRING', description: 'daily_queue or chapter' },
                chapter: { type: 'STRING', description: 'Chapter name when mode is chapter' },
            },
            required: ['mode'],
        },
    },
    {
        name: 'open_daily_bounty',
        description: 'Open today\'s Daily Bounty Boss modal.',
        parameters: { type: 'OBJECT', properties: {} },
    },
    {
        name: 'toggle_sleep_seal',
        description: 'Tier 2: Activate or wake from the Heartbeat Sleep Seal.',
        parameters: {
            type: 'OBJECT',
            properties: {
                activate: { type: 'BOOLEAN', description: 'true to seal sleep, false to wake' },
            },
            required: ['activate'],
        },
    },
    {
        name: 'bulk_tag_questions',
        description: 'Tier 2 (with Undo): Add a personal study tag and/or optional mistake note to up to 20 matching questions.',
        parameters: {
            type: 'OBJECT',
            properties: {
                questionIds: { type: 'ARRAY', items: { type: 'STRING' } },
                tag: { type: 'STRING', description: 'Tag to add (1..40 chars)' },
                errorReason: { type: 'STRING', description: 'Optional conceptual, calculation, or misread' },
            },
            required: ['questionIds', 'tag'],
        },
    },
    {
        name: 'set_chapter_weight',
        description: 'Tier 2 (with Undo): Override a JEE chapter\'s importance weightage (0.1 to 1.0).',
        parameters: {
            type: 'OBJECT',
            properties: {
                chapter: { type: 'STRING' },
                weight: { type: 'NUMBER', description: 'Importance weight between 0.1 and 1.0' },
            },
            required: ['chapter', 'weight'],
        },
    },
    {
        name: 'set_exam_date',
        description: 'Tier 2 (with Undo): Update the target JEE exam date (YYYY-MM-DD).',
        parameters: {
            type: 'OBJECT',
            properties: {
                date: { type: 'STRING', description: 'YYYY-MM-DD' },
            },
            required: ['date'],
        },
    },
    {
        name: 'tag_questions',
        description: 'Tier 2 (with Undo): Create or assign a universal Study Tag (including intelligent date phrases like "complete by tomorrow" which auto-schedule onto the Void Calendar) to matching questions.',
        parameters: {
            type: 'OBJECT',
            properties: {
                questionIds: { type: 'ARRAY', items: { type: 'STRING' } },
                tag: { type: 'STRING', description: 'Study tag name or temporal schedule phrase (e.g. "Torque Traps" or "complete by tomorrow")' },
            },
            required: ['questionIds', 'tag'],
        },
    },
    {
        name: 'inspect_question',
        description: 'Inspect full text, mistake notes, friction history, study tags, and diagram image for an already-attempted/Vault question. Strictly redacts unsolved questions.',
        parameters: {
            type: 'OBJECT',
            properties: {
                questionId: { type: 'STRING', description: 'Question ID to inspect' },
            },
            required: ['questionId'],
        },
    },
    {
        name: 'open_schedule',
        description: 'Open the Void Schedule Calendar overlay, optionally focused on a YYYY-MM-DD date.',
        parameters: {
            type: 'OBJECT',
            properties: {
                date: { type: 'STRING', description: 'Optional YYYY-MM-DD date' },
            },
        },
    },
];

// ── Undo Stack (In-Memory Session Snapshots) ─────────────────────────────────

const _undoStore = new Map();

function _recordUndoSnapshot(label, restoreFn) {
    const undoId = `undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    _undoStore.set(undoId, { id: undoId, label, restoreFn, createdAt: Date.now() });
    if (_undoStore.size > 20) {
        const oldestKey = _undoStore.keys().next().value;
        _undoStore.delete(oldestKey);
    }
    return undoId;
}

export function registerUndoSnapshot(label, restoreFn) {
    return _recordUndoSnapshot(label, restoreFn);
}

// ── Fast Zero-API Action Parser ──────────────────────────────────────────────

function _findChapterInPrompt(low, chapters) {
    if (!Array.isArray(chapters)) return null;
    const sorted = [...chapters].filter(Boolean).sort((a, b) => b.length - a.length);
    for (const ch of sorted) {
        if (ch.length >= 3 && low.includes(ch.toLowerCase())) return ch;
    }
    return null;
}

function _detectSubjectInPrompt(low) {
    if (/\b(physics|phys|phy)\b/i.test(low)) return 'physics';
    if (/\b(chemistry|chem|organic|inorganic|physical chem)\b/i.test(low)) return 'chemistry';
    if (/\b(maths|math|mathematics)\b/i.test(low)) return 'maths';
    return null;
}

/**
 * Deterministically intercept direct commands (Tier 3 refusals, Tier 1 nav/timers/launchers,
 * Tier 2 quick edits) without spending Hydrogen RPD.
 */
export function parseFastAction(prompt, workingSet = null, dataSnapshot = {}) {
    const clean = String(prompt || '').trim();
    if (!clean) return null;
    const low = clean.toLowerCase();

    // Compound multi-step actions go to Gemini 4 Hydrogen tool-calling loop
    if (/\b(find|pick|select|get)\b.*\b(and|then)\b.*\b(tag|set|build|start|launch|open|purge|update|blitz|timer)\b/i.test(low) && !/\b(out of them|from them)\b/i.test(low)) {
        return null;
    }

    // 1. Tier 3 Hard Invariants (NEVER bypassed)
    if (
        /\b(give|add|fake|forge|boost|hack|cheat|inflate)\b.*\b(elo|rating|heartbeat\s*hours?|reservoir|units|solved\s*count)\b/i.test(low) ||
        /\b(mark|set|flip)\b.*\b(unsolved|all)\b.*\bsolved\b/i.test(low) ||
        /\b(bypass|disable|unlock)\b.*\b(timer\s*lock|anti[- ]?cheat|lockout)\b/i.test(low) ||
        /\b(trigger|run|execute)\b.*\b(flatline|wipe\s*all)\b/i.test(low)
    ) {
        return {
            tier: 3,
            kind: 'refused',
            title: 'PROTECTED INVARIANT',
            summary: 'Chubby cannot falsify ELO, Heartbeat hours, solve history, Flatline wipe, or bypass active timer locks.',
        };
    }

    const chapters = collectBankMeta(dataSnapshot.questions, dataSnapshot.chapters).chapters;
    const subj = _detectSubjectInPrompt(low);
    const matchedChap = _findChapterInPrompt(low, chapters);

    // 2. Heartbeat Rescue Blitz (builds instant Tier 1 Preview Plan)
    if (/\b(heartbeat\s*rescue|rescue\s*(?:drill|blitz)|save\s*(?:my\s*)?heartbeat)\b/i.test(low)) {
        const weakSubj = (dataSnapshot.vitals && dataSnapshot.vitals.weakestSubject)
            ? normSubjKey(dataSnapshot.vitals.weakestSubject)
            : (subj || 'physics');
        const qr = executeQuery({
            intent: 'find_questions',
            subject: weakSubj,
            resultFilter: 'any',
            metric: 'chapter_weight',
            sort: 'desc',
        }, dataSnapshot);
        const candidates = (qr.rawCandidateQuestions || [])
            .filter(q => !isMockQuestion(q) && (!isQuestionSolvedOrLogged(q) || q.status === 'wrong' || q.status === 'error'))
            .slice(0, 5);
        const ids = candidates.length > 0
            ? candidates.map(q => String(q.id))
            : (qr.rawCandidateQuestions || []).slice(0, 5).map(q => String(q.id));
        if (ids.length > 0) {
            return {
                tier: 1,
                kind: 'blitz_preview',
                title: `${weakSubj.toUpperCase()} Heartbeat Rescue (${ids.length})`,
                questionIds: ids,
                durationSecs: Math.max(300, ids.length * 180),
                sourcePrompt: clean,
            };
        }
    }

    // 3. Tier 1 — Navigation & Theme
    if (/^(?:open|go\s+to|switch\s+to|show)\b/i.test(low) && !/\bquestions?\b/i.test(low)) {
        if (/\b(schedule|calendar)\b/i.test(low)) {
            const pDate = parseIntelligentTagDate(clean, { todayKey: todayLocalKey(), examDate: dataSnapshot.examDate || null });
            return { tier: 1, kind: 'open_schedule', date: pDate.dueDate || null, summary: 'Opened Void Schedule Calendar.' };
        }
        if (/\b(vault|error\s*matrix|mistakes\s*tab)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'errors', subject: subj, summary: 'Opened The Vault.' };
        }
        if (/\b(mocks?|mock\s*studio)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'mocks', summary: 'Opened Mock Studio.' };
        }
        if (/\b(analysis|analytics|dashboard|hub)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'dashboard', summary: 'Opened Analysis Hub.' };
        }
        if (/\b(arena|grind\s*station|practice\s*(?:hub|tab|view))\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'practice', summary: 'Opened Grind Station.' };
        }
        if (/\b(config|settings)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'settings', summary: 'Opened Config.' };
        }
        if (/\b(galaxy|constellation|orrery)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'galaxy', subject: subj || 'physics', summary: `Opened Chapter Galaxy (${(subj || 'physics').toUpperCase()}).` };
        }
        if (/\b(chronicle|3d\s*chronicle|progress\s*chronicle)\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'chronicle', summary: 'Opening 3D Progress Chronicle.' };
        }
        if (matchedChap && !/\bvault\b/i.test(low)) {
            return { tier: 1, kind: 'navigate_app', target: 'chapter', chapter: matchedChap, summary: `Opened ${matchedChap}.` };
        }
    }

    if (/\b(toggle|switch)\b.*\b(roast|parchment|immersive|theme)\b/i.test(low)) {
        return { tier: 1, kind: 'navigate_app', target: 'theme_toggle', summary: 'Toggled practice theme.' };
    }

    // 4. Tier 1 — Pomodoro / Focus Pact Controls
    if (/\bpause\s+(?:the\s+)?(?:pomo|pomodoro|timer|pact|sprint)\b/i.test(low)) {
        return { tier: 1, kind: 'control_pomodoro', action: 'pause', summary: 'Paused focus timer.' };
    }
    if (/\bresume\s+(?:the\s+)?(?:pomo|pomodoro|timer|pact|sprint)\b/i.test(low)) {
        return { tier: 1, kind: 'control_pomodoro', action: 'resume', summary: 'Resumed focus timer.' };
    }
    if (/\bskip\s+(?:the\s+)?break\b/i.test(low)) {
        return { tier: 1, kind: 'control_pomodoro', action: 'skip_break', summary: 'Skipped break.' };
    }
    const addBreakM = low.match(/\badd\s+(\d+)\s*(?:m|min|mins|minutes?)?\s*break\b/i);
    if (addBreakM) {
        const mins = Math.max(1, Math.min(60, parseInt(addBreakM[1], 10)));
        return { tier: 1, kind: 'control_pomodoro', action: 'add_break', breakMinutes: mins, summary: `Added ${mins}m to break.` };
    }
    const presetMatch = low.match(/\b(?:start|run|launch)\s+(?:a\s+)?(\d{2})\/(\d{1,2})\b/i);
    if (presetMatch) {
        const workMinutes = Math.max(5, Math.min(180, parseInt(presetMatch[1], 10)));
        const breakMinutes = Math.max(1, Math.min(60, parseInt(presetMatch[2], 10)));
        return {
            tier: 1,
            kind: 'control_pomodoro',
            action: 'start',
            workMinutes,
            breakMinutes,
            subject: subj || 'physics',
            summary: `Started ${workMinutes}/${breakMinutes} ${(subj || 'physics').toUpperCase()} Focus Pact sprint.`,
        };
    }
    const timerMatch = low.match(/\b(?:start|run|launch|set)\s+(?:a\s+)?(\d{1,3})\s*(?:m|min|mins|minutes?)\s+(?:physics|chem|chemistry|maths|math)?\s*(?:timer|sprint|pact|pomodoro|pomo|focus)\b/i)
        || low.match(/\b(?:start|run|launch)\s+(?:a\s+)?(?:physics|chem|chemistry|maths|math)?\s*(?:timer|sprint|pact|pomodoro|pomo)\s*(?:for\s+)?(\d{1,3})\s*(?:m|min|mins|minutes?)\b/i);
    if (timerMatch) {
        const workMinutes = Math.max(5, Math.min(180, parseInt(timerMatch[1], 10)));
        return {
            tier: 1,
            kind: 'control_pomodoro',
            action: 'start',
            workMinutes,
            breakMinutes: workMinutes >= 45 ? 10 : 5,
            subject: subj || 'physics',
            summary: `Started ${workMinutes}m ${(subj || 'physics').toUpperCase()} Focus Pact timer.`,
        };
    }

    // 5. Tier 1 — Direct Launchers (Daily Bounty / Daily Fix / Vault Chapter / Flow)
    if (/\b(?:start|open|launch)\s+(?:today'?s\s+)?(?:daily\s+)?bounty\b/i.test(low)) {
        return { tier: 1, kind: 'open_daily_bounty', summary: 'Opened Daily Bounty modal.' };
    }
    if (/\b(?:start|open|launch)\s+(?:today'?s\s+)?daily\s+(?:fix|queue|vault)\b/i.test(low)) {
        return { tier: 1, kind: 'start_vault_queue', mode: 'daily_queue', summary: 'Launched Daily Fix Queue.' };
    }
    if (/\b(?:start|open|launch)\s+(?:vault|sr|review)\b/i.test(low) && matchedChap) {
        return { tier: 1, kind: 'start_vault_queue', mode: 'chapter', chapter: matchedChap, summary: `Started Vault review for ${matchedChap}.` };
    }

    // 6. Tier 2 — Confirmable Mutations (with Undo)
    const schedMatch = clean.match(/\b(?:schedule|tag|add)\s+(?:them|these|those|all|matching)\s+(?:to|as|for)\s+["'`]?([A-Za-z0-9_.: /'-]{2,54})["'`]?/i)
        || clean.match(/\b(?:tag|label)\s+(?:them|these|those|all|matching)\s+(?:as\s+)?["'`]?([A-Za-z0-9_.: /'-]{2,54})["'`]?/i)
        || clean.match(/\badd\s+tag\s+["'`]?([A-Za-z0-9_.: /'-]{2,54})["'`]?\s+to\s+(?:them|these|those|all)/i);
    if (schedMatch) {
        const tag = schedMatch[1].trim();
        const ids = (workingSet && Array.isArray(workingSet.questionIds)) ? workingSet.questionIds.slice(0, 30) : [];
        if (ids.length === 0) {
            return {
                tier: 3,
                kind: 'refused',
                title: 'NO ACTIVE SELECTION',
                summary: 'Query or hold-select a set of questions first before tagging "them".',
            };
        }
        const parsedDate = parseIntelligentTagDate(tag, { todayKey: todayLocalKey(), examDate: dataSnapshot.examDate || null });
        const schedNote = parsedDate.isScheduled ? ` Scheduled for ${parsedDate.label} (${parsedDate.dueDate}).` : '';
        return {
            tier: 2,
            kind: 'tag_questions',
            title: `Study Tag ${ids.length} question${ids.length === 1 ? '' : 's'}`,
            summary: `Assign "${parsedDate.canonicalName}" to ${ids.length} question(s).${schedNote} Undo available for 10s.`,
            questionIds: ids,
            tag,
        };
    }

    const examMatch = clean.match(/\bset\s+(?:my\s+)?exam\s+date\s+(?:to\s+)?(\d{4}-\d{2}-\d{2})\b/i);
    if (examMatch) {
        const dateStr = examMatch[1];
        if (!isNaN(Date.parse(dateStr))) {
            return {
                tier: 2,
                kind: 'set_exam_date',
                title: `Set Exam Date → ${dateStr}`,
                summary: `Update your target JEE exam date to ${dateStr} across Heartbeat & Cortex.`,
                date: dateStr,
            };
        }
    }

    const weightMatch = clean.match(/\bset\s+(.+?)\s+weight(?:age)?\s+(?:to\s+)?(0?\.\d+|1(?:\.0+)?)\b/i);
    if (weightMatch) {
        const targetChap = _findChapterInPrompt(weightMatch[1].toLowerCase(), chapters) || weightMatch[1].trim();
        const w = Math.max(0.1, Math.min(1.0, parseFloat(weightMatch[2])));
        return {
            tier: 2,
            kind: 'set_chapter_weight',
            title: `Override Weight · ${targetChap}`,
            summary: `Set "${targetChap}" chapter weight override to ${w.toFixed(2)}.`,
            chapter: targetChap,
            weight: w,
        };
    }

    if (/\b(?:activate|enable|seal|turn\s+on)\s+sleep\s*(?:seal|mode)\b/i.test(low)) {
        return {
            tier: 2,
            kind: 'toggle_sleep_seal',
            title: 'Activate Sleep Seal',
            summary: 'Seal your Heartbeat clock for sleep freeze until morning.',
            activate: true,
        };
    }
    if (/\b(?:wake|disable|break|turn\s+off)\s+(?:from\s+)?sleep\s*(?:seal|mode)\b/i.test(low)) {
        return {
            tier: 2,
            kind: 'toggle_sleep_seal',
            title: 'Wake From Sleep Seal',
            summary: 'End sleep seal early and resume Heartbeat clock tracking.',
            activate: false,
        };
    }

    if (/\bredeem\s+bonus\s*5h\b/i.test(low)) {
        return {
            tier: 2,
            kind: 'redeem_bonus_token',
            title: 'Redeem Bonus 5h Token',
            summary: 'Claim the integrity bonus 5h reservoir extension if eligible.',
        };
    }

    if (/\bpurge\s+ghost\s+questions?\b/i.test(low)) {
        return {
            tier: 2,
            kind: 'purge_ghost_questions',
            title: 'Purge Ghost Mock Questions',
            summary: `Remove unlinked mock ghost questions${subj ? ' in ' + subj : ''}.`,
            subject: subj || 'physics',
        };
    }

    return null;
}

// ── Executor & Undo Runtime ──────────────────────────────────────────────────

function _win(deps) {
    return deps || (typeof window !== 'undefined' ? window : {});
}

export async function executeChubbyAction(action, deps = null) {
    if (!action || typeof action !== 'object') return { ok: false, summary: 'No action specified.' };
    if (action.tier === 3 || action.kind === 'refused') {
        return { ok: false, refused: true, summary: action.summary || 'Action blocked by protected invariant.' };
    }

    const w = _win(deps);
    const kind = action.kind || action.name;

    if (kind === 'navigate_app') {
        const target = action.target;
        try {
            if (target === 'chronicle') {
                await w.Heartbeat?.openChronicle?.();
                return { ok: true, closeOverlay: true, summary: action.summary || 'Opened Progress Chronicle.' };
            }
            if (target === 'theme_toggle') {
                w.toggleImmersive?.();
                return { ok: true, closeOverlay: false, summary: 'Toggled practice theme.' };
            }
            if (target === 'galaxy') {
                const s = action.subject || 'physics';
                w.switchTab?.('practice', typeof document !== 'undefined' ? document.querySelector('.nav-item[data-tab="practice"]') : null);
                w.selectSubject?.(s);
                return { ok: true, closeOverlay: true, summary: `Opened Chapter Galaxy (${s.toUpperCase()}).` };
            }
            if (target === 'chapter' && action.chapter) {
                w.switchTab?.('practice', typeof document !== 'undefined' ? document.querySelector('.nav-item[data-tab="practice"]') : null);
                w.openChapterDetail?.(action.chapter);
                return { ok: true, closeOverlay: true, summary: `Opened ${action.chapter}.` };
            }
            const tab = ['dashboard', 'errors', 'practice', 'mocks', 'settings'].includes(target) ? target : 'dashboard';
            w.switchTab?.(tab, typeof document !== 'undefined' ? document.querySelector(`.nav-item[data-tab="${tab}"]`) : null);
            return { ok: true, closeOverlay: true, summary: action.summary || `Switched to ${tab}.` };
        } catch (err) {
            return { ok: false, summary: err?.message || 'Navigation failed.' };
        }
    }

    if (kind === 'control_pomodoro') {
        const act = action.action;
        try {
            const lockin = w.POMO_API?.getLockinSession?.();
            if (act === 'pause') {
                if (lockin && lockin.active) {
                    return { ok: false, summary: 'Lock-In blocks cannot be paused mid-session.' };
                }
                return { ok: false, summary: 'No active timer to pause.' };
            }
            if (act === 'resume') {
                if (lockin && lockin.active && !lockin.running) {
                    w.stayLockedIn?.();
                    return { ok: true, closeOverlay: true, summary: 'Resumed Lock-In block.' };
                }
                return { ok: false, summary: 'No paused timer to resume.' };
            }
            if (act === 'skip_break') {
                if (lockin && lockin.active && lockin.phase === 'BREAK') {
                    w.skipLockinRest?.();
                    return { ok: true, closeOverlay: true, summary: 'Skipped Lock-In break.' };
                }
                return { ok: false, summary: 'No active break to skip.' };
            }
            if (act === 'add_break') {
                const mins = Number(action.breakMinutes) || 5;
                if (lockin && lockin.active && lockin.phase === 'BREAK') {
                    w.addLockinRest?.(mins);
                    return { ok: true, closeOverlay: false, summary: `Added ${mins}m to break.` };
                }
                return { ok: false, summary: 'No active break to extend.' };
            }
            if (act === 'start') {
                const work = Math.max(5, Math.min(180, Number(action.workMinutes) || 25));
                const brk = Math.max(1, Math.min(60, Number(action.breakMinutes) || 5));
                const subj = action.subject || 'physics';
                if (typeof w.openLockinSetupModal === 'function') {
                    const onConfirm = typeof w.__launchLockinScope === 'function'
                        ? (sess) => w.__launchLockinScope(sess)
                        : undefined;
                    const opened = w.openLockinSetupModal('flow', {
                        subject: subj,
                        chapter: action.chapter || '',
                        studyMins: work,
                        breakMins: brk,
                    }, onConfirm);
                    if (opened) {
                        return { ok: true, closeOverlay: true, summary: `Opened Lock-In setup (${work}/${brk} ${subj.toUpperCase()}).` };
                    }
                }
                return { ok: false, summary: 'Lock-In timer setup unavailable.' };
            }
        } catch (err) {
            return { ok: false, summary: err?.message || 'Timer command failed.' };
        }
    }

    if (kind === 'open_schedule') {
        if (w.VoidSchedule && typeof w.VoidSchedule.open === 'function') {
            w.VoidSchedule.open({ date: action.date || null });
            return { ok: true, closeOverlay: true, summary: action.date ? `Opened Void Schedule (${action.date}).` : 'Opened Void Schedule Calendar.' };
        }
        return { ok: false, summary: 'Void Schedule Calendar unavailable.' };
    }

    if (kind === 'inspect_question') {
        const qid = String(action.questionId || '').trim();
        const q = (AppState.questionBank || []).find(item => item && String(item.id) === qid);
        if (!q) return { ok: false, summary: `Question ${qid} not found.` };
        const solved = isQuestionSolvedOrLogged(q);
        const tagMap = buildQuestionTagMap(AppState.studyTags || []);
        const stags = (tagMap.get(qid) || []).map(t => ({ name: t.name, dueDate: t.dueDate }));
        if (!solved) {
            return {
                ok: true,
                questionId: qid,
                redacted: true,
                chapter: q.chapter || 'General',
                subject: normSubjKey(q.subject),
                qElo: q.qElo || null,
                studyTags: stags,
                extractedText: '[REDACTED_UNSOLVED]',
            };
        }
        let inlineImg = null;
        const rawUrl = q.imageDataUrl || q.diagramImageUrl || '';
        const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(rawUrl);
        if (m) inlineImg = { mimeType: m[1], data: m[2] };
        return {
            ok: true,
            questionId: qid,
            redacted: false,
            chapter: q.chapter || 'General',
            subject: normSubjKey(q.subject),
            status: q.status,
            timeTaken: q.timeTaken || 0,
            errorReason: q.errorReason || null,
            mistakeNote: q.mistakeNote || null,
            cortexTags: Array.isArray(q.tags) ? q.tags : [],
            studyTags: stags,
            extractedText: q.extractedText || '',
            historyLogs: Array.isArray(q.historyLogs) ? q.historyLogs.slice(-5) : [],
            _inlineImage: inlineImg,
        };
    }

    if (kind === 'tag_questions') {
        const ids = Array.from(new Set((Array.isArray(action.questionIds) ? action.questionIds : []).slice(0, 30).map(String).filter(Boolean)));
        const tagName = String(action.tag || '').trim().slice(0, 64);
        if (!ids.length || !tagName) return { ok: false, summary: 'Missing question IDs or study tag name.' };
        const prevSnapshot = JSON.parse(JSON.stringify(AppState.studyTags || []));
        const { tags: nextTags, tag } = upsertStudyTag(AppState.studyTags || [], {
            name: tagName,
            questionIds: ids,
            nowMs: Date.now(),
            todayKey: todayLocalKey(),
            examDate: AppState.examDate || null,
        });
        AppState.studyTags = nextTags;
        try { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('jmax:study-tags-changed')); } catch (_) {}
        const undoId = _recordUndoSnapshot(`Study Tag "${tag.name}"`, async () => {
            AppState.studyTags = prevSnapshot;
            try { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('jmax:study-tags-changed')); } catch (_) {}
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        });
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
        const schedMsg = tag && tag.dueDate ? ` (scheduled ${tag.dueDate})` : '';
        return {
            ok: true,
            closeOverlay: false,
            undoId,
            summary: `Tagged ${ids.length} question(s) under "${tag ? tag.name : tagName}"${schedMsg}.`,
        };
    }

    if (kind === 'open_daily_bounty') {
        w.openDailyBounty?.();
        return { ok: true, closeOverlay: true, summary: 'Opened Daily Bounty modal.' };
    }

    if (kind === 'start_vault_queue') {
        if (action.mode === 'chapter' && action.chapter) {
            w.switchTab?.('errors', typeof document !== 'undefined' ? document.querySelector('.nav-item[data-tab="errors"]') : null);
            w.practiceVaultChapter?.(encodeURIComponent(action.chapter));
            return { ok: true, closeOverlay: true, summary: `Started Vault review for ${action.chapter}.` };
        }
        w.startDailyFixQueue?.();
        return { ok: true, closeOverlay: true, summary: 'Started Daily Fix Queue.' };
    }

    if (kind === 'toggle_sleep_seal') {
        const hb = w.Heartbeat;
        if (!hb) return { ok: false, summary: 'Heartbeat module unavailable.' };
        if (action.activate) {
            const r = hb.activateSleepSeal?.();
            return { ok: Boolean(r && r.sealed), closeOverlay: false, summary: r?.sealed ? `Sleep sealed (${r.durationHours?.toFixed(1) || '8.0'}h).` : 'Could not activate Sleep Seal.' };
        }
        hb.wakeFromSleepSeal?.();
        return { ok: true, closeOverlay: false, summary: 'Woke from Sleep Seal.' };
    }

    if (kind === 'redeem_bonus_token') {
        const r = w.Heartbeat?.redeemBonus5hToken?.();
        return {
            ok: Boolean(r && r.redeemed),
            closeOverlay: false,
            summary: r && r.redeemed ? 'Redeemed +5h integrity bonus.' : `Not eligible (${r?.reason || 'unavailable'}).`,
        };
    }

    if (kind === 'purge_ghost_questions') {
        const purge = w.MockEngine?.purgeGhostQuestions || w.purgeGhostQuestions;
        const pr = purge ? purge(action.subject || 'physics') : 0;
        const n = Number(typeof pr === 'object' && pr ? (pr.removed ?? pr.count ?? 0) : pr) || 0;
        return { ok: true, closeOverlay: false, summary: `Purged ${n} ghost mock question(s).` };
    }

    // ── Tier 2 Mutable Operations with Exact Pre-State Undo Snapshots ──

    if (kind === 'bulk_tag_questions') {
        const ids = new Set((Array.isArray(action.questionIds) ? action.questionIds : []).slice(0, 20).map(String));
        const tag = String(action.tag || '').trim().slice(0, 40);
        if (!ids.size || !tag) return { ok: false, summary: 'Missing question IDs or tag.' };

        const snapshots = [];
        for (const q of (AppState.questionBank || [])) {
            if (!q || q.id == null || !ids.has(String(q.id))) continue;
            snapshots.push({
                id: String(q.id),
                prevTags: Array.isArray(q.tags) ? [...q.tags] : [],
                prevErrorReason: q.errorReason || null,
                prevSrUpdatedAt: q.srUpdatedAt || 0,
            });
            const nextTags = Array.isArray(q.tags) ? [...q.tags] : [];
            if (!nextTags.some(t => String(t).toLowerCase() === tag.toLowerCase())) {
                nextTags.push(tag);
            }
            q.tags = nextTags;
            if (action.errorReason && ['conceptual', 'calculation', 'misread'].includes(action.errorReason)) {
                q.errorReason = action.errorReason;
            }
            q.srUpdatedAt = Date.now();
        }
        if (snapshots.length === 0) return { ok: false, summary: 'No matching questions found in bank.' };

        const undoId = _recordUndoSnapshot(`Tag "${tag}" (${snapshots.length})`, async () => {
            const byId = new Map((AppState.questionBank || []).filter(x => x && x.id != null).map(x => [String(x.id), x]));
            for (const snap of snapshots) {
                const live = byId.get(snap.id);
                if (!live) continue;
                live.tags = [...snap.prevTags];
                if (snap.prevErrorReason) live.errorReason = snap.prevErrorReason;
                else delete live.errorReason;
                live.srUpdatedAt = Date.now();
            }
            try { w.renderErrorMatrixFromBank?.(); } catch (_) {}
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        });

        try { w.renderErrorMatrixFromBank?.(); } catch (_) {}
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
        return {
            ok: true,
            closeOverlay: false,
            undoId,
            summary: `Tagged ${snapshots.length} question(s) as "${tag}".`,
        };
    }

    if (kind === 'set_exam_date') {
        const dateStr = String(action.date || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || isNaN(Date.parse(dateStr))) {
            return { ok: false, summary: 'Invalid date format (expected YYYY-MM-DD).' };
        }
        const prevDate = AppState.examDate || null;
        AppState.examDate = dateStr;
        const undoId = _recordUndoSnapshot(`Exam Date → ${prevDate || 'unset'}`, async () => {
            AppState.examDate = prevDate;
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        });
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
        return { ok: true, closeOverlay: false, undoId, summary: `Target exam date set to ${dateStr}.` };
    }

    if (kind === 'set_chapter_weight') {
        const ch = String(action.chapter || '').trim();
        const weight = Math.max(0.1, Math.min(1.0, Number(action.weight)));
        if (!ch || !Number.isFinite(weight)) return { ok: false, summary: 'Invalid chapter or weight.' };
        const key = ch.toLowerCase();
        const prevVal = AppState.userChapterWeights && Object.prototype.hasOwnProperty.call(AppState.userChapterWeights, key)
            ? AppState.userChapterWeights[key]
            : undefined;
        setChapterWeightOverride(ch, weight);
        const undoId = _recordUndoSnapshot(`Weight ${ch}`, async () => {
            if (prevVal === undefined) {
                if (AppState.userChapterWeights) delete AppState.userChapterWeights[key];
            } else {
                setChapterWeightOverride(ch, prevVal);
            }
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        });
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
        return { ok: true, closeOverlay: false, undoId, summary: `Set ${ch} weight override to ${weight.toFixed(2)}.` };
    }

    return { ok: false, summary: `Unknown action "${kind}".` };
}

export async function undoChubbyAction(undoId) {
    const entry = _undoStore.get(String(undoId || ''));
    if (!entry || typeof entry.restoreFn !== 'function') {
        return { ok: false, summary: 'Undo window expired.' };
    }
    _undoStore.delete(entry.id);
    await entry.restoreFn();
    return { ok: true, summary: `Reverted: ${entry.label}` };
}
