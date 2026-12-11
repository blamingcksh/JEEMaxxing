// smoke-chubby.mjs — Pure Node tests for chubby-engine.js (no DOM).
// Run: node scripts/smoke-chubby.mjs

import {
    firstAttemptResult,
    isQuestionSolvedOrLogged,
    buildRouterPayload,
    parseRouterResponse,
    routeLocally,
    executeQuery,
    buildEvidenceScorerPayload,
    buildEvidencePack,
    buildHydrogenRequest,
    validateSynthesis,
    computeSnapshotDiff,
    generateSuggestedPrompts,
    generateLiveGreeting,
    parseBlitzCommand,
    buildBlitzAutopsySummary,
} from '../chubby-engine.js';
import {
    mergeChubbyPractices,
    finalizeStaleChubbyPractices,
} from '../storage.js';

let pass = 0;
let fail = 0;
function ok(cond, label) {
    if (cond) {
        pass++;
        console.log('  ✓', label);
    } else {
        fail++;
        console.error('  ✗ FAIL:', label);
    }
}

const NOW = Date.parse('2026-12-07T12:00:00Z');
const D = (daysAgo) => new Date(NOW - daysAgo * 86400000).toISOString();

const fixtureQuestions = [
    {
        id: 'jee-phys-rot-q1',
        subject: 'physics',
        chapter: 'Rotational Mechanics',
        status: 'wrong',
        firstAttemptResult: 'incorrect',
        errorReason: 'calculation',
        timeTaken: 420,
        qElo: 1850,
        tags: ['Torque', 'Rolling'],
        extractedText: 'A solid cylinder rolls without slipping down an incline...',
        lastSolvedAt: D(1),
        historyLogs: [
            { timestamp: D(1), result: 'incorrect', frictionTypes: '["CALC"]', timeSpentMins: 7, confidence: 'sure' },
        ],
    },
    {
        id: 'jee-phys-rot-q2',
        subject: 'physics',
        chapter: 'Rotational Mechanics',
        status: 'solved',
        firstAttemptResult: 'correct',
        timeTaken: 180,
        qElo: 1600,
        tags: ['Angular Momentum'],
        extractedText: 'Angular momentum conservation on a rotating disc...',
        lastSolvedAt: D(2),
        historyLogs: [
            { timestamp: D(2), result: 'correct', frictionTypes: '["PERFECT"]', timeSpentMins: 3, confidence: 'sure' },
        ],
    },
    {
        id: 'jee-phys-rot-q3',
        subject: 'physics',
        chapter: 'Rotational Mechanics',
        status: 'unsolved',
        timeTaken: 0,
        qElo: 2050,
        tags: ['Moment of Inertia'],
        extractedText: 'SECRET UNSOLVED PROBLEM TEXT THAT MUST NEVER LEAK TO HYDROGEN',
        options: ['A', 'B', 'C', 'D'],
        solution: 'Secret solution',
        createdAt: D(3),
    },
    {
        id: 'jee-phys-elec-q1',
        subject: 'physics',
        chapter: 'Electrostatics',
        status: 'solved',
        firstAttemptResult: 'correct',
        timeTaken: 300,
        qElo: 1400,
        tags: ['Gauss Law'],
        extractedText: 'Flux through a cube corner...',
        lastSolvedAt: D(2),
    },
    {
        id: 'jee-chem-goc-q1',
        subject: 'chemistry',
        chapter: 'GOC',
        status: 'error',
        errorReason: 'conceptual',
        timeTaken: 90,
        qElo: 1200,
        tags: ['Resonance'],
        extractedText: 'Compare stability of carbocations...',
        lastSolvedAt: D(1),
        nextReviewAt: D(2), // due now
        historyLogs: [
            { timestamp: D(3), result: 'incorrect', frictionTypes: '["CONCEPT"]', timeSpentMins: 1.5 },
        ],
    },
];

console.log('── [1] firstAttemptResult & Anti-Cheat Gate ──');
ok(firstAttemptResult(fixtureQuestions[0]) === 'incorrect', 'firstAttemptResult reads explicit firstAttemptResult');
ok(firstAttemptResult(fixtureQuestions[2]) === null, 'unsolved question has null firstAttemptResult');
ok(isQuestionSolvedOrLogged(fixtureQuestions[0]) === true, 'logged wrong question allowed for evidence');
ok(isQuestionSolvedOrLogged(fixtureQuestions[2]) === false, 'unsolved question blocked by anti-cheat gate');

console.log('── [2] Decision-1 Router Payload & Response Parsing ──');
const chapters = ['Rotational Mechanics', 'Electrostatics', 'GOC'];
const { payload, chapterKeyMap, tagKeyMap } = buildRouterPayload(
    'show me questions of the chapter i spend the most time on',
    { chapters, tags: ['calculation', 'conceptual'] }
);
ok(payload.model === 'gemini-decision-1', 'router payload targets gemini-decision-1');
ok(Object.keys(payload.questions.chapter.criteria).length >= 2 && Object.keys(payload.questions.chapter.criteria).length <= 255,
    'chapter criteria satisfies 2..255 Decision-1 bound');

const mockDecisionResp = {
    answers: {
        intent: { choice: 'find_questions', confidence: 0.91, probabilities: { find_questions: 0.91 } },
        subject: { choice: 'any', confidence: 0.95 },
        chapter: { choice: 'TOP_BY_METRIC', confidence: 0.89 },
        metric: { choice: 'total_time', confidence: 0.52, probabilities: { total_time: 0.52, avg_time: 0.44 } },
        sort: { choice: 'desc', confidence: 0.92 },
        range: { choice: 'all', confidence: 0.96 },
        result_filter: { choice: 'any', confidence: 0.95 },
        tier_filter: { choice: 'any', confidence: 0.96 },
        mistake_tag: { choice: 'any', confidence: 0.95 },
        needs_reasoning: { noul: 0.05 },
        refines_previous: { noul: 0.02 },
    },
};
const parsedRoute = parseRouterResponse(mockDecisionResp, { chapterKeyMap, tagKeyMap });
ok(parsedRoute.lane === 'exact', 'routes lookup prompt to Lane A (exact)');
ok(parsedRoute.filters.chapter === 'TOP_BY_METRIC', 'preserves TOP_BY_METRIC chapter sentinel');
ok(parsedRoute.disambiguationChips.length === 2, 'low-margin total_time vs avg_time produces disambiguation chips');

// Follow-up filter merge
const followResp = {
    answers: {
        intent: { choice: 'refine_previous', confidence: 0.88 },
        subject: { choice: 'any' },
        chapter: { choice: 'any' },
        metric: { choice: 'total_time' },
        sort: { choice: 'desc' },
        range: { choice: 'all' },
        result_filter: { choice: 'wrong' },
        tier_filter: { choice: 'any' },
        mistake_tag: { choice: 'any' },
        needs_reasoning: { noul: 0.04 },
        refines_previous: { noul: 0.91 },
    },
};
const mergedFollow = parseRouterResponse(followResp, { prevFilters: parsedRoute.filters });
ok(mergedFollow.filters.chapter === 'TOP_BY_METRIC' && mergedFollow.filters.resultFilter === 'wrong',
    'follow-up merges resultFilter=wrong onto previous chapter filter');

console.log('── [3] Pure JS Query Execution (Zero-Hallucination Math) ──');
const snapshot = {
    questions: fixtureQuestions,
    dailyHistory: [
        { date: '2026-12-06', physics: 4, chemistry: 3, maths: 2, count: 9 },
        { date: '2026-12-07', physics: 2, chemistry: 1, maths: 3, count: 6 },
    ],
    vitals: {
        reservoirHours: 14.5,
        units: { physics: 12, chemistry: 4, maths: 10 },
        leash: { floors: { physics: 20, chemistry: 20, maths: 20 }, pactTargetMins: 240 },
        pactMins: 120,
        weakestSubject: 'Chemistry',
        lockedPactHours: 0.4,
        mesocycle: { isDeload: false, dayInCycle: 5 },
    },
    nowMs: NOW,
    todayKey: '2026-12-07',
};

const resTop = executeQuery(parsedRoute.filters, snapshot);
ok(resTop.resolvedChapter === 'Rotational Mechanics', `TOP_BY_METRIC(total_time) picks Rotational Mechanics (got ${resTop.resolvedChapter})`);
ok(resTop.aggregates.totalTimeSecs === 600, `Rotational Mechanics totalTimeSecs = 600 (got ${resTop.aggregates.totalTimeSecs})`);
ok(resTop.rows[0].id === 'jee-phys-rot-q1' && resTop.rows[0].timeTaken === 420, 'slowest question sorted first');
ok(resTop.rows[0].timeDeltaSecs === 120, 'delta vs chapter avg (300s) is +120s');

// Switch to BOTTOM_BY_METRIC accuracy
const resWorstAcc = executeQuery({ intent: 'rank_chapters', metric: 'accuracy', sort: 'asc' }, snapshot);
ok(resWorstAcc.chapterRows[0].chapter === 'GOC' && resWorstAcc.chapterRows[0].accuracyPct === 0,
    'rank_chapters(accuracy asc) puts GOC (0%) first');

// Tier T5+ + mistakeTag calculation
const resT5Calc = executeQuery({ intent: 'find_questions', tierFilter: 'T5_PLUS', mistakeTag: 'calculation' }, snapshot);
ok(resT5Calc.rows.length === 1 && resT5Calc.rows[0].id === 'jee-phys-rot-q1', 'T5+ + calculation returns jee-phys-rot-q1');

// Revision due
const resDue = executeQuery({ intent: 'revision_due', subject: 'chemistry', resultFilter: 'due' }, snapshot);
ok(resDue.aggregates.dueCount === 1 && resDue.rows[0].id === 'jee-chem-goc-q1', 'revision_due finds due Chemistry question');

// Heartbeat status
const resHb = executeQuery({ intent: 'heartbeat_status' }, snapshot);
ok(resHb.vitalsView.reservoirHours === 14.5 && resHb.headline.includes('14.50h'), 'heartbeat_status formats reservoir hours');

// Local offline router
const localTop = routeLocally('show me questions of the chapter I spend the most time on', { chapters });
ok(localTop.lane === 'exact' && localTop.filters.chapter === 'TOP_BY_METRIC', 'local router matches TOP_BY_METRIC');
const localWhy = routeLocally('why am I slow in Rotational Mechanics?', { chapters });
ok(localWhy.lane === 'synthesis' && localWhy.filters.chapter === 'Rotational Mechanics', 'local router sends why-question to synthesis');

console.log('── [4] Evidence Pack Anti-Cheat & Hydrogen Validator ──');
const scorerPayload = buildEvidenceScorerPayload('why am I slow in Rotation?', fixtureQuestions);
ok(!scorerPayload.input.includes('SECRET UNSOLVED PROBLEM TEXT'), 'scorer payload redacts unsolved question text');
const packObj = buildEvidencePack('why am I slow?', parsedRoute.filters, resTop, fixtureQuestions, null, snapshot);
ok(!packObj.serialized.includes('SECRET UNSOLVED PROBLEM TEXT'), 'evidence pack strictly redacts unsolved question text');
ok(packObj.estimatedTokens < 3500, `evidence pack token budget <= 3500 (got ~${packObj.estimatedTokens})`);

const hReq = buildHydrogenRequest('why am I slow?', packObj, { thinkingLevel: 'MEDIUM' });
ok(hReq.generationConfig.thinkingConfig.thinkingLevel === 'MEDIUM', 'Hydrogen uses thinkingLevel (never thinking_budget)');
ok(hReq.generationConfig.temperature === undefined, 'Hydrogen payload omits custom temperature');

const val = validateSynthesis(
    'You lost time on [jee-phys-rot-q1] due to calc friction, unlike [jee-phys-fake-q999] or jee-phys-hallucinated-q7.',
    packObj
);
ok(val.verifiedCitations.includes('jee-phys-rot-q1'), 'validator preserves real citation [jee-phys-rot-q1]');
ok(val.droppedCitations.includes('jee-phys-fake-q999') && val.droppedCitations.includes('jee-phys-hallucinated-q7'),
    'validator catches and strips hallucinated question IDs');
ok(!val.cleanText.includes('jee-phys-fake-q999'), 'hallucinated ID removed from cleanText');

console.log('── [5] Snapshot Diff & Suggested Probes ──');
const mutatedSnapshot = {
    ...snapshot,
    questions: fixtureQuestions.map(q => q.id === 'jee-phys-rot-q1' ? { ...q, timeTaken: 240 } : q),
};
const freshTop = executeQuery(parsedRoute.filters, mutatedSnapshot);
const diff = computeSnapshotDiff({ aggregates: resTop.aggregates }, freshTop);
ok(diff.avgTimeDeltaSecs === -90, `re-ask diff detects -90s avg improvement (got ${diff.avgTimeDeltaSecs})`);
const probes = generateSuggestedPrompts(snapshot);
ok(probes.length === 4, 'generates 4 live-data-aware suggested probes');

const gLowClock = generateLiveGreeting({
    questions: [],
    vitals: { reservoirHours: 3.4, weakestSubject: 'Maths', mesocycle: { isDeload: false } },
});
ok(gLowClock.includes('3.4h') && gLowClock.includes('Maths'), 'live greeting warns on <6h Heartbeat clock');
const gDue = generateLiveGreeting(snapshot);
ok(gDue.includes('revisions due') && gDue.length <= 95, 'live greeting highlights due revisions under 95 chars');
const futureIso = new Date(NOW + 10 * 86400000).toISOString();
const gTopChap = generateLiveGreeting({
    ...snapshot,
    questions: fixtureQuestions.map(q => ({ ...q, nextReviewAt: futureIso })),
});
ok(gTopChap.includes('Rotational Mechanics') && gTopChap.length <= 95, 'live greeting highlights top timed chapter under 95 chars');
const gEmpty = generateLiveGreeting({ questions: [] });
ok(gEmpty.length > 10 && gEmpty.length <= 95, 'live greeting falls back cleanly on empty bank');

console.log('── [6] Chubby Custom Blitz Parser, Merge & Autopsy ──');
const mockBankQuestion = {
    id: 'jee-mock-99',
    subject: 'physics',
    chapter: 'Rotational Mechanics',
    status: 'wrong',
    mockSource: 'mock-1',
    timeTaken: 999,
};
const blitzSnap = {
    ...snapshot,
    questions: [...fixtureQuestions, mockBankQuestion],
};
const blitzCmd = parseBlitzCommand('pick 2 out of them and make me a 10 min blitz', {
    questionIds: resTop.rawCandidateQuestions.map(q => q.id).concat(['jee-mock-99']),
    resolvedChapter: 'Rotational Mechanics',
    filters: resTop.filters,
}, blitzSnap);
ok(blitzCmd && blitzCmd.isBlitzCommand, 'parseBlitzCommand detects follow-up Blitz prompt');
ok(blitzCmd.count === 2 && blitzCmd.durationSecs === 600, `parses count=2 and duration=600s (got count=${blitzCmd?.count}, dur=${blitzCmd?.durationSecs})`);
ok(!blitzCmd.questionIds.includes('jee-mock-99'), 'parseBlitzCommand excludes mock questions by default');

const standaloneBlitz = parseBlitzCommand('generate a 5 min blitz of 2 wrong GOC questions', null, blitzSnap);
ok(standaloneBlitz && standaloneBlitz.questionIds.includes('jee-chem-goc-q1') && standaloneBlitz.durationSecs === 300,
    'parseBlitzCommand resolves standalone chapter + wrong + duration');

const mergedPractices = mergeChubbyPractices(
    [{ sessionId: 's1', startedAt: 100, updatedAt: 120, status: 'in_progress', items: [{ qid: 'a' }] }],
    [
        { sessionId: 's1', startedAt: 100, updatedAt: 150, status: 'completed', items: [{ qid: 'a' }, { qid: 'b' }] },
        { sessionId: 's2', startedAt: 200, updatedAt: 200, status: 'in_progress', items: [] },
    ],
    200
);
ok(mergedPractices.length === 2 && mergedPractices.find(s => s.sessionId === 's1')?.status === 'completed',
    'mergeChubbyPractices merges union by sessionId picking richer completed record');

const staleSealed = finalizeStaleChubbyPractices(mergedPractices, null, 999);
ok(staleSealed.changed && staleSealed.list.every(s => s.status !== 'in_progress'),
    'finalizeStaleChubbyPractices seals orphaned in_progress sessions as aborted');

const autopsy = buildBlitzAutopsySummary({
    plannedCount: 2,
    items: [
        { qid: 'q1', wasVault: true, result: 'incorrect', prevTimeSecs: 420, runTimeSecs: 180, friction: [], earlyReviewGuarded: true },
        { qid: 'q2', wasVault: false, result: 'correct', prevTimeSecs: 180, runTimeSecs: 90, friction: ['PERFECT'], earlyReviewGuarded: false },
    ],
});
ok(autopsy.correct === 1 && autopsy.timeDeltaSecs === -330 && autopsy.earlyGuardedCount === 1 && autopsy.unclassifiedWrongCount === 1,
    'buildBlitzAutopsySummary computes speed delta, early SR guard count, and unclassified wrong count');

console.log('── [7] Chubby Complete: unsolved/ELO queries, telemetry, actions ──');
{
    const eng = await import('../chubby-engine.js');
    const act = await import('../chubby-actions.js');
    const qs = [
        { id: 'u1', subject: 'physics', chapter: 'Rotational Mechanics', status: 'unsolved', qElo: 2050, type: 'text' },
        { id: 'u2', subject: 'physics', chapter: 'Electrostatics', status: 'unsolved', qElo: 1500, type: 'text' },
        { id: 's1', subject: 'physics', chapter: 'Electrostatics', status: 'solved', qElo: 2300, timeTaken: 100, extractedText: 'x', type: 'text', historyLogs: [{ result: 'correct' }] },
        { id: 'c1', subject: 'chemistry', chapter: 'GOC', status: 'unsolved', qElo: 2400, type: 'text' },
    ];
    const snap = { questions: qs, chapters: {}, elo: { physics: 1300, chemistry: 1200, maths: 1200, global: 1250 }, mocks: [], dailyHistory: [], nowMs: NOW, todayKey: '2026-12-07' };
    const route = eng.routeLocally
        ? eng.routeLocally('Can u show me highest elo questions of physics i havent practiced?', { chapters: ['Rotational Mechanics', 'Electrostatics', 'GOC'], tags: [] })
        : null;
    const filt = route && (route.filters || route);
    ok(filt && filt.resultFilter === 'unsolved' && filt.metric === 'qelo' && filt.subject === 'physics',
        'local router maps "havent practiced" -> unsolved + qelo + physics');
    const qr = eng.executeQuery({ ...eng.DEFAULT_FILTERS, intent: 'find_questions', subject: 'physics', resultFilter: 'unsolved', metric: 'qelo', sort: 'desc' }, snap);
    ok(qr.rows.length === 2 && qr.rows[0].id === 'u1' && qr.rows[0].qElo === 2050, 'unsolved physics by ELO returns u1 (2050) first, excludes solved/chem');
    for (const intent of ['elo_status', 'cns_status', 'mock_status', 'cortex_leaks', 'focus_status', 'bounty_status', 'chubby_practice_summary']) {
        const r = eng.executeQuery({ ...eng.DEFAULT_FILTERS, intent }, snap);
        ok(r.headline && r.intent === intent, `telemetry intent ${intent} yields a headline`);
    }
    const t3 = act.parseFastAction('give me +500 elo', null, snap);
    ok(t3 && t3.tier === 3 && t3.kind === 'refused', 'Tier 3 refuses ELO forging');
    const nav = act.parseFastAction('open mock studio', null, snap);
    ok(nav && nav.tier === 1 && nav.kind === 'navigate_app', 'Tier 1 navigation parsed without API');
    const tag = act.parseFastAction('tag these as trap-check', { questionIds: ['u1', 'u2'] }, snap);
    ok(tag && tag.tier === 2 && tag.kind === 'tag_questions' && tag.questionIds.length === 2, 'Tier 2 study tag parsed from working set');
    ok(Array.isArray(act.CHUBBY_TOOL_DECLARATIONS) && act.CHUBBY_TOOL_DECLARATIONS.length >= 12, 'tool declarations exported');

    console.log('── [8] Hey Chubby Wake Phrase Matching ──');
    const w1 = eng.matchWakePhrase('Hey Chubby');
    ok(w1.matched === true && w1.command === '', 'matchWakePhrase("Hey Chubby") matches with empty command');
    const w2 = eng.matchWakePhrase('hey chubby, show slowest physics');
    ok(w2.matched === true && w2.command === 'show slowest physics', 'matchWakePhrase extracts trailing command after comma');
    const w3 = eng.matchWakePhrase('ok chuby how is my heartbeat');
    ok(w3.matched === true && w3.command === 'how is my heartbeat', 'matchWakePhrase handles phonetic variant "ok chuby"');
    const w4 = eng.matchWakePhrase('hello world');
    ok(w4.matched === false && w4.command === '', 'matchWakePhrase ignores unrelated speech');
    const w5 = eng.matchWakePhrase('');
    ok(w5.matched === false && w5.command === '', 'matchWakePhrase handles empty string safely');
}

console.log('── [9] Study Tags, Temporal Canonicalization & Post-Creation Schedule ──');
{
    const st = await import('../study-tags.js');
    const dec8 = Date.parse('2026-12-08T14:00:00Z');
    const dec9 = Date.parse('2026-12-09T14:00:00Z');

    const pTmrw = st.parseIntelligentTagDate('complete by tomorrow', { nowMs: dec8, todayKey: '2026-12-08' });
    ok(pTmrw.isScheduled && pTmrw.dueDate === '2026-12-09' && pTmrw.canonicalName === 'Complete by Dec 9',
        `parseIntelligentTagDate canonicalizes tomorrow on Dec 8 -> "${pTmrw.canonicalName}" (${pTmrw.dueDate})`);

    const pToday = st.parseIntelligentTagDate('revise today', { nowMs: dec8, todayKey: '2026-12-08' });
    ok(pToday.isScheduled && pToday.dueDate === '2026-12-08' && pToday.canonicalName === 'Revise Dec 8',
        `parseIntelligentTagDate canonicalizes today -> "${pToday.canonicalName}"`);

    const pExam = st.parseIntelligentTagDate('drill before exam', { nowMs: dec8, todayKey: '2026-12-08', examDate: '2027-01-22' });
    ok(pExam.isScheduled && pExam.dueDate === '2027-01-21', 'parseIntelligentTagDate handles "before exam"');

    // Non-collision across days for "complete by tomorrow"
    let tags = [];
    const r1 = st.upsertStudyTag(tags, { name: 'complete by tomorrow', questionIds: ['q_hist_solved', 'q_unsolved'], nowMs: dec8, todayKey: '2026-12-08' });
    tags = r1.tags;
    const r2 = st.upsertStudyTag(tags, { name: 'complete by tomorrow', questionIds: ['q_unsolved'], nowMs: dec9, todayKey: '2026-12-09' });
    tags = r2.tags;
    ok(tags.length === 2 && r1.tag.dueDate === '2026-12-09' && r2.tag.dueDate === '2026-12-10',
        'upsertStudyTag prevents collision between "complete by tomorrow" created on Dec 8 vs Dec 9');

    // Multi-tag membership + O(1) map + zero Cortex q.tags pollution
    const r3 = st.upsertStudyTag(tags, { name: 'Torque Traps', questionIds: ['q_hist_solved'], nowMs: dec8, todayKey: '2026-12-08' });
    tags = r3.tags;
    const tagMap = st.buildQuestionTagMap(tags);
    ok(tagMap.get('q_hist_solved')?.length === 2 && tagMap.get('q_unsolved')?.length === 2,
        'buildQuestionTagMap builds O(1) multi-tag lookup map cleanly');

    // Post-creation completion semantics: historically solved BEFORE tag creation must NOT count as done!
    const qHist = {
        id: 'q_hist_solved',
        subject: 'physics',
        chapter: 'Rotational Mechanics',
        status: 'solved',
        lastSolvedAt: dec8 - 3600000, // solved 1 hour BEFORE tag creation
        tags: ['Torque'],
        historyLogs: [{ timestamp: new Date(dec8 - 3600000).toISOString(), result: 'correct' }],
    };
    const qUnsolved = { id: 'q_unsolved', subject: 'maths', chapter: 'Calculus', status: 'unsolved', tags: [] };
    const idxBefore = st.buildScheduleIndex(tags, [qHist, qUnsolved], '2026-12-09', []);
    const dec9BucketBefore = idxBefore.byDate.get('2026-12-09');
    ok(dec9BucketBefore && dec9BucketBefore.total === 2 && dec9BucketBefore.doneCount === 0,
        'buildScheduleIndex does NOT count pre-tag historical solve as done (0/2)');
    ok(qHist.tags.length === 1 && qHist.tags[0] === 'Torque', 'Cortex q.tags untouched by Study Tags');

    // Solving post-tag OR completing in a Blitz post-tag marks done
    const qHistDone = { ...qHist, lastSolvedAt: dec8 + 60000 };
    const blitzAfter = [{ sessionId: 'b1', startedAt: dec8 + 120000, endedAt: dec8 + 180000, items: [{ qid: 'q_unsolved', result: 'correct' }] }];
    const idxAfter = st.buildScheduleIndex(tags, [qHistDone, qUnsolved], '2026-12-09', blitzAfter);
    const dec9BucketAfter = idxAfter.byDate.get('2026-12-09');
    ok(dec9BucketAfter && dec9BucketAfter.total === 2 && dec9BucketAfter.doneCount === 2,
        'buildScheduleIndex marks done ONLY when solved/blitzed >= tag creation (2/2)');

    // Overdue rollup when todayKey moves past 2026-12-09 and items are unfinished
    const idxOverdue = st.buildScheduleIndex(tags, [qHist, qUnsolved], '2026-12-10', []);
    ok(idxOverdue.overdueCount === 2 && idxOverdue.dueTodayCount === 1,
        `buildScheduleIndex tracks overdue (${idxOverdue.overdueCount}) & dueToday (${idxOverdue.dueTodayCount}) cleanly`);

    // Union merge
    const merged = st.mergeStudyTags([r1.tag], [r2.tag, r3.tag]);
    ok(merged.length === 3, 'mergeStudyTags combines remote and local tags without loss');
}

console.log('── [10] Pass 2: Study Tag Queries, Schedule Intent, Clean Citations & Lock-In Args ──');
{
    const eng = await import('../chubby-engine.js');
    const act = await import('../chubby-actions.js');
    const st = await import('../study-tags.js');

    const { tags } = st.upsertStudyTag([], {
        name: 'complete by tomorrow',
        questionIds: ['jee-phys-rot-q1'],
        nowMs: NOW,
        todayKey: '2026-12-07',
    });
    const snap = {
        questions: fixtureQuestions,
        chapters: { physics: ['Rotational Mechanics', 'Electrostatics'] },
        studyTags: tags,
        elo: { physics: 1250, chemistry: 1200, maths: 1200, global: 1220 },
        mocks: [],
        dailyHistory: [],
        nowMs: NOW,
        todayKey: '2026-12-07',
        _rawPrompt: 'what is on my schedule tomorrow?',
    };
    const rTag = eng.routeLocally('show questions tagged Complete by Dec 8', { chapters: ['Rotational Mechanics'], studyTags: tags });
    ok(rTag.filters.studyTag === 'Complete by Dec 8', `local router matches studyTag (${rTag.filters.studyTag})`);
    const qrTag = eng.executeQuery(rTag.filters, snap);
    ok(qrTag.rows.length === 1 && qrTag.rows[0].id === 'jee-phys-rot-q1' && qrTag.rows[0].studyTags.length === 1,
        'executeQuery filters by studyTag and attaches O(1) studyTags onto rows');

    const rSched = eng.routeLocally('what is on my schedule tomorrow?', { chapters: [], studyTags: tags });
    ok(rSched.filters.intent === 'schedule_status', 'local router classifies schedule prompt as schedule_status');
    const qrSched = eng.executeQuery(rSched.filters, snap);
    ok(qrSched.scheduleView && qrSched.scheduleView.totalScheduledCount === 1 && qrSched.rows.length === 1,
        'executeQuery schedule_status returns scheduled questions for card grid');

    const cleanVal = eng.validateSynthesis('Check [jee-phys-rot-q1] and skip [jee-phys-fake-q999] now.', ['jee-phys-rot-q1']);
    ok(cleanVal.cleanText === 'Check [jee-phys-rot-q1] and skip now.' && !cleanVal.cleanText.includes('unverified ref removed'),
        `validateSynthesis strips hallucinated IDs cleanly without ugly markers (got "${cleanVal.cleanText}")`);

    // Lock-In duration forwarding check
    let capturedCtx = null;
    const fakeWin = {
        POMO_API: { getLockinSession: () => null },
        openLockinSetupModal: (_mode, ctx) => { capturedCtx = ctx; return true; },
    };
    const timerCmd = act.parseFastAction('start a 50m physics timer', null, snap);
    const execRes = await act.executeChubbyAction(timerCmd, fakeWin);
    ok(execRes.ok && capturedCtx && capturedCtx.studyMins === 50 && capturedCtx.subject === 'physics',
        'control_pomodoro forwards explicit studyMins=50 & subject=physics to openLockinSetupModal');

    // Dissect prompt routes to agent_action (for inspect_question tool)
    const rDissect = eng.routeLocally('dissect my mistake on this question', { chapters: ['Rotational Mechanics'], studyTags: tags });
    ok(rDissect.filters.intent === 'agent_action',
        `routeLocally routes question dissection prompts to agent_action (got ${rDissect.filters.intent})`);

    // Multi-turn Hydrogen synthesis history forwarding
    const reqWithHist = eng.buildHydrogenRequest('why was q1 slow?', { evidenceQids: ['jee-phys-rot-q1'], pack: { questions: [] } }, {
        thinkingLevel: 'LOW',
        conversationHistory: [
            { role: 'user', parts: [{ text: 'show slow rot questions' }] },
            { role: 'model', parts: [{ text: 'Found 1 slow rotational question.' }] },
        ],
    });
    ok(reqWithHist.contents.length === 3 && reqWithHist.contents[0].role === 'user' && reqWithHist.contents[1].role === 'model',
        `buildHydrogenRequest prepends multi-turn conversationHistory cleanly (${reqWithHist.contents.length} turns)`);
}

console.log('── [11] Pass 3: Math-Safe Truncation, Locked Titles & Study Tag Routing/Blitz ──');
{
    const eng = await import('../chubby-engine.js');
    const st = await import('../study-tags.js');

    // truncateMathSafe preserves $...$, $$...$$, \(...\), \[...\] across cut boundaries
    const latexStr = 'Find the value of $x^2 + \\frac{1}{x^2} + \\sqrt{a^2 + b^2}$ when $x = 2$.';
    const cutInline = eng.truncateMathSafe(latexStr, 28, { inlineOnly: true });
    ok((cutInline.match(/\$/g) || []).length % 2 === 0 && cutInline.includes('$x^2 + \\frac{1}{x^2} + \\sqrt{a^2 + b^2}$'),
        `truncateMathSafe keeps $...$ formula intact across cutoff (got "${cutInline}")`);

    const blockFlatten = eng.truncateMathSafe('Evaluate $$\\int_0^1 x^2 dx$$ quickly.', 120, { inlineOnly: true });
    ok(!blockFlatten.includes('$$') && blockFlatten.includes('$\\int_0^1 x^2 dx$'),
        `truncateMathSafe flattens $$...$$ -> $...$ when inlineOnly=true (got "${blockFlatten}")`);

    const parenMath = eng.truncateMathSafe('Compute \\(\\lim_{x \\to 0} \\frac{\\sin x}{x}\\) carefully.', 20, { inlineOnly: true });
    ok(parenMath.includes('\\)') || !parenMath.includes('\\('),
        `truncateMathSafe preserves \\(...\\) delimiters safely (got "${parenMath}")`);

    // formatLockedCardTitle & chapterIndex on mapQuestionRow
    const { tags } = st.upsertStudyTag([], {
        name: 'Trap Check',
        questionIds: ['jee-phys-rot-q1', 'jee-phys-rot-q2', 'jee-phys-elec-q1'],
        nowMs: NOW,
        todayKey: '2026-12-07',
    });
    const snap = {
        questions: fixtureQuestions,
        chapters: { physics: ['Rotational Mechanics', 'Electrostatics'] },
        studyTags: tags,
        elo: { physics: 1250, chemistry: 1200, maths: 1200, global: 1220 },
        mocks: [],
        dailyHistory: [],
        nowMs: NOW,
        todayKey: '2026-12-07',
    };
    const qrRot = eng.executeQuery({ ...eng.DEFAULT_FILTERS, chapter: 'Rotational Mechanics' }, snap);
    const lockedTitle = eng.formatLockedCardTitle({ chapterIndex: 4 });
    ok(lockedTitle === 'Locked · Question #4' && qrRot.rows.every(r => Number.isFinite(r.chapterIndex) && r.chapterIndex >= 1),
        `chapterIndex assigned (${qrRot.rows.map(r => r.chapterIndex).join(',')}) and formatLockedCardTitle formats clean label`);

    // buildRouterPayload + parseRouterResponse with study_tag
    const { payload: stPayload, studyTagKeyMap } = eng.buildRouterPayload('show Trap Check questions', {
        chapters: ['Rotational Mechanics'],
        tags: [],
        studyTags: tags,
    });
    ok(Boolean(stPayload.questions.study_tag) && Object.values(studyTagKeyMap).includes('Trap Check'),
        'buildRouterPayload includes study_tag question when studyTags exist');
    const parsedSt = eng.parseRouterResponse({
        answers: {
            intent: { choice: 'find_questions', confidence: 0.9 },
            subject: { choice: 'any' },
            chapter: { choice: 'any' },
            metric: { choice: 'total_time' },
            sort: { choice: 'desc' },
            range: { choice: 'all' },
            result_filter: { choice: 'any' },
            question_type: { choice: 'any' },
            tier_filter: { choice: 'any' },
            mistake_tag: { choice: 'any' },
            study_tag: { choice: 'stag_0' },
        },
    }, { studyTagKeyMap });
    ok(parsedSt.filters.studyTag === 'Trap Check', `parseRouterResponse resolves study_tag via studyTagKeyMap (got "${parsedSt.filters.studyTag}")`);

    // routeLocally + executeQuery for study_tags_status
    const rListTags = eng.routeLocally('show my study tags', { chapters: ['Rotational Mechanics'], studyTags: tags });
    ok(rListTags.filters.intent === 'study_tags_status', `routeLocally maps "show my study tags" -> study_tags_status (got "${rListTags.filters.intent}")`);
    const qrListTags = eng.executeQuery(rListTags.filters, snap);
    ok(Array.isArray(qrListTags.studyTagsView) && qrListTags.studyTagsView.length === 1 && qrListTags.headline.includes('STUDY TAG'),
        `executeQuery study_tags_status builds studyTagsView & headline ("${qrListTags.headline}")`);

    // parseBlitzCommand directly from a Study Tag
    const stBlitz = eng.parseBlitzCommand('blitz 2 questions from Trap Check in 8 min', null, snap);
    ok(stBlitz && stBlitz.questions.length === 2 && stBlitz.durationSecs === 480,
        `parseBlitzCommand parses Study Tag Blitz cleanly (count=${stBlitz?.questions?.length}, dur=${stBlitz?.durationSecs})`);
}

console.log('── [12] Planning Queries Widen Range & Populate Cross-Subject Weak Chapters ──');
{
    const eng = await import('../chubby-engine.js');
    const oldSnap = {
        questions: [
            { id: 'p1', subject: 'physics', chapter: 'Rotational Mechanics', status: 'wrong', firstAttemptResult: 'incorrect', errorReason: 'calculation', timeTaken: 400, qElo: 1850, lastSolvedAt: NOW - 5 * 86400000 },
            { id: 'c1', subject: 'chemistry', chapter: 'GOC', status: 'wrong', firstAttemptResult: 'incorrect', errorReason: 'conceptual', timeTaken: 220, qElo: 1620, lastSolvedAt: NOW - 3 * 86400000 },
            { id: 'm1', subject: 'maths', chapter: 'Application of derivative', status: 'unsolved', qElo: 1850 },
        ],
        chapters: { physics: ['Rotational Mechanics'], chemistry: ['GOC'], maths: ['Application of derivative'] },
        elo: { physics: 1200, chemistry: 1200, maths: 1200, global: 1200 },
        mocks: [],
        dailyHistory: [],
        studyTags: [],
        nowMs: NOW,
        todayKey: '2026-12-07',
    };

    const planRoute = eng.routeLocally('Plan my next 2 hours based on my weak chapters and today targets, which chapter of each subject', {
        chapters: ['Rotational Mechanics', 'GOC', 'Application of derivative'],
    });
    ok(planRoute.filters.intent === 'plan' && planRoute.filters.range === 'all',
        `planning query with "today targets" keeps range="all" (got intent=${planRoute.filters.intent}, range=${planRoute.filters.range})`);

    // Even if remote router mistakenly returns range="today" on 0 solves today, executeQuery widens history
    const forcedTodayPlan = { ...eng.DEFAULT_FILTERS, intent: 'plan', range: 'today' };
    const qrPlan = eng.executeQuery(forcedTodayPlan, oldSnap);
    const packPlan = eng.buildEvidencePack('Plan my next 2 hours', forcedTodayPlan, qrPlan, qrPlan.rawCandidateQuestions, null, oldSnap);
    ok(
        qrPlan.todaySolvedCount === 0
        && packPlan.evidenceRows.length === 3
        && packPlan.pack.chaptersBySubject.physics[0]?.chapter === 'Rotational Mechanics'
        && packPlan.pack.chaptersBySubject.chemistry[0]?.chapter === 'GOC'
        && packPlan.pack.chaptersBySubject.maths[0]?.chapter === 'Application of derivative',
        `plan query widens historical bank cleanly (today=${qrPlan.todaySolvedCount}, sources=${packPlan.evidenceRows.length}, P=${packPlan.pack.chaptersBySubject.physics[0]?.chapter}, C=${packPlan.pack.chaptersBySubject.chemistry[0]?.chapter}, M=${packPlan.pack.chaptersBySubject.maths[0]?.chapter})`
    );
    ok(packPlan.estimatedTokens <= 3500, `plan evidence pack stays within token cap (~${packPlan.estimatedTokens})`);

    const req = eng.buildHydrogenRequest('Plan my next 2 hours', packPlan, { thinkingLevel: 'LOW' });
    ok(req.systemInstruction.parts[0].text.includes('Never mention raw internal JSON field names'),
        'Hydrogen system prompt forbids leaking internal JSON field names');
}

console.log('── [13] Pass 4: Decision-1 Plan Scorers, Blueprint, Follow-ups & Session Naming ──');
{
    const eng = await import('../chubby-engine.js');
    ok(eng.isPlaceholderChapter('Dummy') && !eng.isPlaceholderChapter('Electrostatics'),
        'isPlaceholderChapter identifies Dummy placeholder chapters cleanly');

    const richSnap = {
        questions: [
            { id: 'dum1', subject: 'physics', chapter: 'Dummy', status: 'wrong', qElo: 2100, errorReason: 'calculation', timeTaken: 900 },
            { id: 'rot1', subject: 'physics', chapter: 'Rotational Mechanics', status: 'wrong', firstAttemptResult: 'incorrect', errorReason: 'calculation', timeTaken: 420, qElo: 1850, lastSolvedAt: NOW - 86400000 },
            { id: 'rot2', subject: 'physics', chapter: 'Rotational Mechanics', status: 'unsolved', qElo: 1750 },
            { id: 'elec1', subject: 'physics', chapter: 'Electrostatics', status: 'unsolved', qElo: 1680 },
            { id: 'goc1', subject: 'chemistry', chapter: 'GOC', status: 'wrong', firstAttemptResult: 'incorrect', errorReason: 'conceptual', timeTaken: 210, qElo: 1550, lastSolvedAt: NOW - 86400000 },
            { id: 'mat1', subject: 'maths', chapter: 'Matrices', status: 'unsolved', qElo: 1720 },
        ],
        chapters: {
            physics: ['Dummy', 'Rotational Mechanics', 'Electrostatics'],
            chemistry: ['GOC'],
            maths: ['Matrices'],
        },
        elo: { physics: 1276, chemistry: 1134, maths: 1242, global: 1217 },
        mocks: [],
        dailyHistory: [],
        studyTags: [],
        nowMs: NOW,
        todayKey: '2026-12-08',
    };

    const candidates = eng.collectPlanCandidateChapters(richSnap);
    ok(!candidates.some(c => c.chapter === 'Dummy'), 'collectPlanCandidateChapters excludes "Dummy" when real chapters exist');

    const chPayload = eng.buildChapterScorerPayload('Plan next 2 hours', candidates, { focusGoal: 'fix_weakest' });
    ok(chPayload.model === 'gemini-decision-1' && Boolean(chPayload.questions.ch_0),
        `buildChapterScorerPayload targets Decision-1 (${Object.keys(chPayload.questions).length} chapters)`);

    const qPayload = eng.buildPlanQuestionScorerPayload('Plan next 2 hours', richSnap.questions, { focusGoal: 'balanced' });
    ok(qPayload.model === 'gemini-decision-1' && qPayload.input.includes('[UNSOLVED_REDACTED]'),
        'buildPlanQuestionScorerPayload redacts unsolved text for Decision-1 question scoring');

    // Boost Electrostatics with Decision-1 chapter score to confirm Decision-1 guides chapter choice
    const elecIdx = candidates.findIndex(c => c.chapter === 'Electrostatics');
    const mockChResp = { answers: { [`ch_${elecIdx}`]: { score: 3 }, ch_0: { score: 1 } } };
    const bp2h = eng.buildPlanBlueprint('Plan next 2 hours', richSnap, {
        candidateChapters: candidates,
        chapterScoreResponse: mockChResp,
    });
    const sum2h = bp2h.blocks.reduce((s, b) => s + b.minutes, 0);
    ok(bp2h.totalMins === 120 && sum2h === 120 && bp2h.blocks.length === 3 && bp2h.blocks.find(b => b.subject === 'physics')?.chapter === 'Electrostatics',
        `buildPlanBlueprint sums to 120m across 3 subjects and honors Decision-1 chapter score (P=${bp2h.blocks.find(b => b.subject === 'physics')?.chapter})`);

    // Tweak plan to 90m & physics+maths only
    const rTweak = eng.routeLocally('make it 90 mins only physics and maths', {
        chapters: ['Rotational Mechanics', 'Electrostatics', 'GOC', 'Matrices'],
        activeContext: { hasActivePlan: true, totalMins: 120, blocks: bp2h.blocks },
    });
    ok(rTweak.sessionAction === 'tweak_plan' && rTweak.targetSubjects === 'physics_maths',
        `routeLocally catches plan tweak & multi-subject target (act=${rTweak.sessionAction}, subj=${rTweak.targetSubjects})`);
    const bp90 = eng.buildPlanBlueprint('make it 90 mins only physics and maths', richSnap, {
        prevPlan: bp2h,
        targetSubjects: rTweak.targetSubjects,
        sessionAction: rTweak.sessionAction,
        candidateChapters: candidates,
    });
    ok(bp90.totalMins === 90 && bp90.blocks.length === 2 && bp90.blocks.reduce((s, b) => s + b.minutes, 0) === 90,
        `tweaked blueprint allocates 90m across ${bp90.blocks.map(b => b.subject + ':' + b.minutes + 'm').join(',')}`);

    // Affirmative follow-up launches Chemistry session directly
    const rLaunch = eng.routeLocally('yes start chemistry', {
        chapters: ['GOC'],
        activeContext: { hasActivePlan: true, totalMins: 120, blocks: bp2h.blocks },
    });
    ok(rLaunch.sessionAction === 'start_chemistry', `routeLocally catches follow-up launch (${rLaunch.sessionAction})`);

    // "session" alias in parseBlitzCommand
    const sessCmd = eng.parseBlitzCommand('start a 15 min session on Electrostatics', null, richSnap);
    ok(sessCmd && sessCmd.durationSecs === 900 && sessCmd.title.includes('Session'),
        `parseBlitzCommand handles "session" phrasing ("${sessCmd?.title}", dur=${sessCmd?.durationSecs})`);
}

console.log('── [13] Hydrogen-First Agentic Brain: OCR Hierarchy, Bulk Import, Console, Temp Mods & Decision Sorter ──');
{
    const keysMod = await import('../gemini-keys.js');
    const apiMod = await import('../chubby-api.js');
    const actionsMod = await import('../chubby-actions.js');
    const agentMod = await import('../chubby-agent.js');
    const storageMod = await import('../storage.js');

    // 1. OCR_MODEL_HIERARCHY priority order
    const ids = keysMod.OCR_MODEL_HIERARCHY.map(t => t.id);
    ok(
        ids.length === 7 &&
        ids[0] === 'gemini-3.8-flash' &&
        ids[1] === 'gemini-3.6-flash' &&
        ids[2] === 'gemini-3.5-flash-lite' &&
        ids[3] === 'gemini-3.1-flash-lite' &&
        ids[4] === 'gemini-robotics-er-2-preview' &&
        ids[5] === 'gemma-4-31b-it' &&
        ids[6] === 'gemma-4-26b-a4b-it',
        `OCR_MODEL_HIERARCHY preserves exact 7-tier order (${ids.join(' -> ')})`
    );

    // 2. callOcrHierarchyWithPool cascade + Gemma JSON MIME omission + zero Hydrogen calls
    const origFetch = globalThis.fetch;
    const seenUrls = [];
    const seenBodies = [];
    try {
        keysMod.resetFailedKeys();
        keysMod.resetOcrModelCache();
        globalThis.fetch = async (url, init = {}) => {
            seenUrls.push(String(url));
            seenBodies.push(init.body ? JSON.parse(init.body) : null);
            if (String(url).includes('gemini-3.8-flash:')) {
                return new Response('{"error":"rate limit"}', { status: 429 });
            }
            if (String(url).includes('gemini-3.6-flash:')) {
                return new Response(JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '[{"extractedText":"Find $x$","options":["A) 1","B) 2"],"correctAnswer":"A","type":"mcq"}]' }] } }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response('{"error":"not found"}', { status: 404 });
        };

        const ocrRes = await keysMod.callOcrHierarchyWithPool(
            'test-key-ocr-1',
            [{ text: 'OCR' }, { inline_data: { mime_type: 'image/png', data: 'AAAA' } }],
            { isJson: true, skipDiscovery: true }
        );
        ok(
            ocrRes.model === 'gemini-3.6-flash' &&
            seenUrls.some(u => u.includes('gemini-3.8-flash:')) &&
            !seenUrls.some(u => u.includes('gemini-4-hydrogen')),
            `callOcrHierarchyWithPool cascades 3.8 Flash (429) -> 3.6 Flash (200) without touching Hydrogen`
        );

        // Cascade all the way down to Gemma 4 31B and verify responseMimeType is omitted
        keysMod.resetFailedKeys();
        seenUrls.length = 0;
        seenBodies.length = 0;
        globalThis.fetch = async (url, init = {}) => {
            seenUrls.push(String(url));
            seenBodies.push(init.body ? JSON.parse(init.body) : null);
            if (String(url).includes('gemma-4-31b-it:')) {
                return new Response(JSON.stringify({
                    candidates: [{ content: { parts: [{ text: '[{"extractedText":"Mass $m$","options":[]}]' }] } }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response('{"error":"rate limit"}', { status: 429 });
        };
        const gemmaRes = await keysMod.callOcrHierarchyWithPool(
            'test-key-ocr-2',
            [{ text: 'OCR' }, { inline_data: { mime_type: 'image/png', data: 'AAAA' } }],
            { isJson: true, skipDiscovery: true }
        );
        const gemmaIdx = seenUrls.findIndex(u => u.includes('gemma-4-31b-it:'));
        const gemmaGenCfg = gemmaIdx >= 0 ? seenBodies[gemmaIdx]?.generationConfig : null;
        ok(
            gemmaRes.model === 'gemma-4-31b-it' && gemmaGenCfg && !('responseMimeType' in gemmaGenCfg),
            'Gemma 4 fallback omits responseMimeType from generationConfig'
        );

        // 3. callDecisionSorterWithApi score & classify payloads
        let decisionReqBody = null;
        globalThis.fetch = async (_url, init = {}) => {
            decisionReqBody = JSON.parse(init.body || '{}');
            return new Response(JSON.stringify({
                answers: {
                    item_0: { score: 1, choice: 'Low', confidence: 0.7 },
                    item_1: { score: 3, choice: 'Top priority', confidence: 0.95 },
                },
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        const sortedScore = await apiMod.callDecisionSorterWithApi('test-key-dec', {
            mode: 'score',
            instruction: 'Rank chapters by urgency',
            items: [
                { id: 'ch0', label: 'Electrostatics', summary: 'acc 85%' },
                { id: 'ch1', label: 'Rotational Mechanics', summary: 'acc 40%' },
            ],
            criteria: ['Low', 'Moderate', 'Strong', 'Top priority'],
            topK: 2,
        });
        ok(
            decisionReqBody?.questions?.item_0?.type === 'score' &&
            Array.isArray(decisionReqBody?.questions?.item_0?.criteria) &&
            sortedScore.engine === 'DECISION-1' &&
            sortedScore.results[0].id === 'ch1',
            'callDecisionSorterWithApi sends score criteria and sorts descending by Decision-1 score'
        );

        const sortedClassify = await apiMod.callDecisionSorterWithApi('test-key-dec', {
            mode: 'classify',
            instruction: 'Bucket error reason',
            items: [{ id: 'q1', label: 'Torque slip' }],
            options: ['CALC', 'CONCEPT'],
        });
        ok(
            decisionReqBody?.questions?.item_0?.type === 'classify' &&
            Array.isArray(decisionReqBody?.questions?.item_0?.options) &&
            sortedClassify.results[0].choice === 'Low',
            'callDecisionSorterWithApi supports classify mode with options'
        );
    } finally {
        globalThis.fetch = origFetch;
        keysMod.resetFailedKeys();
        keysMod.resetOcrModelCache();
    }

    // 4. App Atlas & Constitution System Prompt
    const allMap = agentMod.readAppMap('all');
    const ocrMap = agentMod.readAppMap('ocr');
    const sysPrompt = agentMod.buildAgentSystemPrompt(
        { questions: fixtureQuestions, chapters: { physics: ['Rotational Mechanics'] }, studyTags: [] },
        {
            attachedImages: [{ name: 'page1.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,SECRETRAWBYTES', sizeKb: 42 }],
            activeMods: [{ id: 'mod_1', name: 'Compact Grid' }],
        }
    );
    ok(
        allMap.ok && ocrMap.ok && Array.isArray(ocrMap.details.hierarchy) &&
        sysPrompt.includes('ANTI-CHEAT') &&
        sysPrompt.includes('page1.png') &&
        !sysPrompt.includes('SECRETRAWBYTES') &&
        sysPrompt.includes('Compact Grid'),
        'readAppMap & buildAgentSystemPrompt include constitution, image metadata (without raw base64), and active mods'
    );

    // 5. One-shot bulkImportQuestions + dedupe + Undo
    storageMod.AppState.questionBank = fixtureQuestions.map(q => ({ ...q }));
    storageMod.AppState.chapters = { physics: ['Rotational Mechanics', 'Electrostatics'], chemistry: ['GOC'], maths: [] };
    storageMod.AppState.studyTags = [];
    storageMod.AppState.examDate = '2027-01-20';

    const impRes = await agentMod.bulkImportQuestions({
        subject: 'physics',
        chapter: 'Wave Optics',
        studyTag: 'Weekend Wave Drill',
        items: [
            { extractedText: 'In YDSE, fringe width \\beta = \\frac{\\lambda D}{d}.', options: ['A) 1 mm', 'B) 2 mm'], correctAnswer: 'A', type: 'mcq' },
            { extractedText: 'Find phase difference at path difference $\\lambda / 4$.', options: [], correctAnswer: '1.57', type: 'numeric' },
        ],
    });
    const impDupe = await agentMod.bulkImportQuestions({
        subject: 'physics',
        chapter: 'Wave Optics',
        items: [
            { extractedText: 'In YDSE, fringe width \\beta = \\frac{\\lambda D}{d}.', options: ['A) 1 mm', 'B) 2 mm'], correctAnswer: 'A' },
        ],
    });
    ok(
        impRes.ok && impRes.importedCount === 2 &&
        impDupe.importedCount === 0 && impDupe.skippedDupes === 1 &&
        storageMod.AppState.chapters.physics.includes('Wave Optics') &&
        storageMod.AppState.studyTags.some(t => t.name === 'Weekend Wave Drill' && t.questionIds.length === 2),
        'bulkImportQuestions imports 2 questions in 1 shot, deduplicates repeats, registers chapter, and applies Study Tag'
    );

    const undoImp = await actionsMod.undoChubbyAction(impRes.undoId);
    ok(
        undoImp.ok &&
        storageMod.AppState.questionBank.length === fixtureQuestions.length &&
        !storageMod.AppState.chapters.physics.includes('Wave Optics') &&
        storageMod.AppState.studyTags.length === 0,
        'undoChubbyAction cleanly reverts bulk import, new chapter, and study tag'
    );

    // 6. executeAppConsole (logs, anti-cheat redaction, invariant block, Undo)
    const consoleRead = await agentMod.executeAppConsole(`
        const bank = app.getBank();
        const unsolved = bank.find(q => q.id === 'jee-phys-rot-q3');
        console.log('read-count=' + bank.length);
        return { text: unsolved.extractedText, directTry: 'SECRET UNSOLVED PROBLEM TEXT THAT MUST NEVER LEAK TO HYDROGEN' };
    `, { explanation: 'Inspect bank safely' });
    ok(
        consoleRead.ok &&
        consoleRead.logs[0] === `read-count=${fixtureQuestions.length}` &&
        consoleRead.result.text === '[REDACTED_UNSOLVED]' &&
        consoleRead.result.directTry === '[REDACTED_UNSOLVED]',
        'executeAppConsole captures logs and redacts unsolved question text even on direct output'
    );

    const consoleRefuse = await agentMod.executeAppConsole(`AppState.elo = { physics: 9999 };`, { explanation: 'Forge ELO' });
    ok(consoleRefuse.refused === true && consoleRefuse.ok === false, 'executeAppConsole blocks ELO forgery attempts');

    const consoleMut = await agentMod.executeAppConsole(`
        AppState.examDate = '2027-04-05';
        return AppState.examDate;
    `, { explanation: 'Update target exam date' });
    ok(
        consoleMut.ok && consoleMut.mutated === true && storageMod.AppState.examDate === '2027-04-05' && Boolean(consoleMut.undoId),
        'executeAppConsole mutates state and issues Undo token'
    );
    await actionsMod.undoChubbyAction(consoleMut.undoId);
    ok(storageMod.AppState.examDate === '2027-01-20', 'undoChubbyAction reverts console mutation');

    // 7. Temp Session Mod lifecycle
    let cleanedUp = false;
    const modRes = await agentMod.createTempMod({
        name: 'Session Boost',
        description: 'Pure Node mod lifecycle test',
        js: 'globalThis.__testModRan = true; return () => { globalThis.__testModCleaned = true; };',
        cleanupJs: 'globalThis.__testModCleanupJs = true;',
    });
    const activeList = agentMod.listTempMods();
    await agentMod.clearAllTempMods();
    cleanedUp = Boolean(globalThis.__testModRan && globalThis.__testModCleaned && globalThis.__testModCleanupJs);
    delete globalThis.__testModRan;
    delete globalThis.__testModCleaned;
    delete globalThis.__testModCleanupJs;
    ok(
        modRes.ok && activeList.length === 1 && agentMod.listTempMods().length === 0 && cleanedUp,
        'createTempMod / listTempMods / clearAllTempMods execute JS and cleanup cleanly'
    );

    // 8. Pin Mods, Pause/Resume & Safe Mode Kill-Switch
    const pinnedMod = await agentMod.createTempMod({
        name: 'Pinned Accent',
        description: 'Persists across reloads',
        css: '.test-pin { color: cyan; }',
        js: 'globalThis.__pinRuns = (globalThis.__pinRuns || 0) + 1; return () => { globalThis.__pinUnloaded = (globalThis.__pinUnloaded || 0) + 1; };',
        pinned: true,
    });
    const sessionMod = await agentMod.createTempMod({
        name: 'Ephemeral Mod',
        description: 'Session only',
        css: '.test-sess { color: amber; }',
        pinned: false,
    });
    await agentMod.clearAllTempMods({ includePinned: false });
    const afterClearSess = agentMod.listTempMods();
    ok(
        pinnedMod.ok && sessionMod.ok &&
        afterClearSess.length === 1 &&
        afterClearSess[0].id === pinnedMod.id &&
        afterClearSess[0].pinned === true,
        'clearAllTempMods({ includePinned: false }) removes session mods while keeping pinned mods'
    );

    await agentMod.toggleModEnabled(pinnedMod.id, false);
    const pausedState = agentMod.listTempMods()[0];
    await agentMod.toggleModEnabled(pinnedMod.id, true);
    const resumedState = agentMod.listTempMods()[0];
    ok(
        pausedState.enabled === false && resumedState.enabled === true && globalThis.__pinRuns === 2 && globalThis.__pinUnloaded === 1,
        'toggleModEnabled pauses and resumes pinned mod cleanly'
    );

    await agentMod.setModSafeMode(true);
    const blockedUnderSafe = await agentMod.createTempMod({ name: 'Blocked Mod', css: 'body{}' });
    const blockedEnable = await agentMod.toggleModEnabled(pinnedMod.id, true);
    ok(
        agentMod.isModSafeMode() === true &&
        agentMod.listTempMods()[0].enabled === false &&
        blockedUnderSafe.safeModeBlocked === true &&
        blockedEnable.safeModeBlocked === true,
        'Safe Mode pauses active mods and blocks new/enabling mods'
    );

    await agentMod.setModSafeMode(false);
    await agentMod.unpinMod(pinnedMod.id);
    const unpinnedState = agentMod.listTempMods()[0];
    await agentMod.wipePinnedMods();
    delete globalThis.__pinRuns;
    delete globalThis.__pinUnloaded;
    ok(
        agentMod.isModSafeMode() === false && unpinnedState.pinned === false && agentMod.listTempMods().length === 0,
        'unpinMod, setModSafeMode(false), and wipePinnedMods clean up completely'
    );

    // 9. Fast Mod Atlas (dom/tokens/recipes), Cheat-Sheet & ungated inspect_dom
    const domMap = agentMod.readAppMap('dom');
    const tokMap = agentMod.readAppMap('tokens');
    const recMap = agentMod.readAppMap('recipes');
    const modPrompt = agentMod.buildAgentSystemPrompt({ questions: fixtureQuestions, chapters: {}, studyTags: [] });
    const hasInspectTool = agentMod.CHUBBY_AGENT_TOOL_DECLARATIONS.some(t => t.name === 'inspect_dom');
    ok(
        domMap.ok && domMap.details.heartbeatVoid.includes('#heartbeat-void') &&
        domMap.details.practice.includes('#practice-modal') &&
        domMap.details.chubby.includes('#chubby-overlay') &&
        tokMap.ok && tokMap.details.colors.includes('#4be2ff') &&
        recMap.ok && Boolean(recMap.details.floatingWidget && recMap.details.mutationDecorator) &&
        modPrompt.includes('HOT MOD CHEAT-SHEET') &&
        modPrompt.includes('FAST MOD AUTHORING') &&
        modPrompt.includes('#chubby-overlay') &&
        !agentMod.GATED_AGENT_TOOLS.has('create_temp_mod') &&
        hasInspectTool && !agentMod.GATED_AGENT_TOOLS.has('inspect_dom'),
        'Fast Mod Atlas (dom/tokens/recipes), Hot Cheat-Sheet, auto-drive session mod, and ungated inspect_dom are wired cleanly'
    );
}

console.log(`\nSmoke summary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
