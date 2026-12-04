// Smoke test — Flow State / Hardcore adaptive practice (Skip + Continue).
// Imports the REAL app.js (with stubbed browser globals + an ESM loader that
// short-circuits the https esm.sh import in leaderboard.js) and drives the
// real mode entry points, asserting:
//   • Next/Prev are no-ops inside a mode (advancement is Skip / Continue)
//   • Continue serves genuinely fresh, never-repeated questions
//   • exhausting the eligible pool exits the mode gracefully
//   • Skip is no-regret: no Elo/qElo/solveCount/status/time mutation
//   • Skip reason tunes the next pick ("too easy" → harder next)
//   • "already know" retires a question from future mode picks
//   • Hardcore keeps the ≥1800 floor; Flow/Hardcore pick different questions
//   • standard practice Prev/Next navigation is untouched
//
// Run: node scripts/smoke-practice-nav.mjs

import assert from 'node:assert';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
// register() requires a URL — a plain Windows path ("C:\…") parses as scheme
// "c:" and dies with ERR_UNSUPPORTED_ESM_URL_SCHEME before any test runs.
await register(pathToFileURL(path.join(HERE, 'loaders', 'esm-sh-stub.mjs')).href, import.meta.url);

// ── Browser-global stubs (mirror the smoke-boot-sequence pattern) ───────────
globalThis.window = globalThis;
globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } };
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.setInterval = () => Symbol('interval'); // no-op: timers are not needed
globalThis.clearInterval = () => {};
globalThis.alert = () => {};
globalThis.confirm = () => false;
globalThis.Image = class { set src(_) {} };
// The CK engine's boot touches stub DOM nodes at module eval and logs its own
// caught errors — harmless noise, filter it so real failures stay visible.
const _origError = console.error;
console.error = (...args) => {
    if (String(args[0] || '').startsWith('[CK engine tick]')) return;
    _origError(...args);
};

const localStorageStore = new Map();
globalThis.localStorage = {
    getItem: (k) => (localStorageStore.has(k) ? localStorageStore.get(k) : null),
    setItem: (k, v) => localStorageStore.set(k, String(v)),
    removeItem: (k) => localStorageStore.delete(k),
};

const ctx2d = new Proxy({}, { get: () => () => {} });
function fakeEl(tag) {
    const el = {
        tagName: String(tag || 'div').toUpperCase(),
        nodeType: 1, nodeValue: null, parentNode: null, children: [], childNodes: [],
        style: {
            setProperty() {}, getPropertyValue: () => '', removeProperty() {},
        },
        dataset: {}, textContent: '', innerText: '', scrollTop: 0, value: '',
        classList: {
            add() {}, remove() {}, toggle() {}, contains: () => false,
        },
        setAttribute() {}, hasAttribute: () => false, removeAttribute() {},
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
        remove() {}, addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => [], closest: () => null,
        focus() {}, blur() {}, click() {}, getBoundingClientRect: () => ({ width: 0, height: 0, left: 0, top: 0 }),
        getContext: () => ctx2d, toDataURL: () => '',
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return this._html || ''; },
        set(v) { this._html = String(v); this.children.length = 0; },
    });
    return el;
}
const els = new Map();
globalThis.document = {
    getElementById: (id) => { if (!els.has(id)) els.set(id, fakeEl('div')); return els.get(id); },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => fakeEl(tag),
    createElementNS: () => fakeEl('svg'),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), nodeValue: String(text) }),
    createTreeWalker: () => ({ nextNode: () => null }),
    addEventListener() {}, removeEventListener() {},
    body: fakeEl('body'), head: fakeEl('head'), documentElement: fakeEl('html'),
    readyState: 'complete', hidden: false,
};

// ── Import the real modules (the same instances app.js binds to) ────────────
const { AppState } = await import(pathToFileURL(path.join(ROOT, 'storage.js')).href);
const appMod = await import(pathToFileURL(path.join(ROOT, 'app.js')).href);
const { practiceNext, practicePrev } = appMod;

let passed = 0;
function ok(cond, msg) {
    assert.ok(cond, msg);
    passed++;
    console.log('  ✓ ' + msg);
}

function seedBank(n, subject, chapter, baseElo, userElo) {
    AppState.questionBank = [];
    for (let i = 0; i < n; i++) {
        AppState.questionBank.push({
            id: 'q' + i, subject, chapter, status: 'unsolved', type: 'mcq',
            options: ['A', 'B', 'C', 'D'], correctAnswer: 'A',
            qElo: baseElo + i * 10, extractedText: 'Question ' + i,
        });
    }
    AppState.currentSubject = subject;
    AppState.currentChapter = chapter;
    AppState.elo = { physics: userElo, chemistry: userElo, maths: userElo, global: userElo };
    AppState.practiceFlowMode = 'standard';
    AppState.flowSlider = 72;
    AppState._pqServedMode = 'standard';
    AppState._flowSessionActive = false;
    AppState.practiceQuestions = [];
    AppState.practiceSubmittedFlags = [];
    AppState.currentPracticeIndex = 0;
    AppState.practiceSeconds = 0;
    AppState.practiceActiveSeconds = 0;
    AppState.practiceTimer = null;
}

const mk = (id, qElo, extra) => ({
    id, subject: 'physics', chapter: 'Thermo', status: 'unsolved', type: 'mcq',
    options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', qElo, extractedText: 'Thermodynamics problem statement ' + id,
    ...(extra || {}),
});

const currentId = () => {
    const q = AppState.practiceQuestions[AppState.currentPracticeIndex];
    return q && q.id;
};
const currentSubmitted = () => AppState.practiceSubmittedFlags[AppState.currentPracticeIndex];

console.log('── Flow mode: Next/Prev no-ops; Continue advances ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('f0', 1000), mk('f1', 1010), mk('f2', 1020), mk('f3', 1030)];
    globalThis.startFlowPractice();
    const q1 = currentId();
    ok(AppState.practiceFlowMode === 'flow', 'startFlowPractice activates flow mode');
    ok(AppState.practiceQuestions.length === 1, 'mode keeps a single-question pool');

    practiceNext();
    ok(currentId() === q1, 'Next is a no-op in Flow mode');
    practicePrev();
    ok(currentId() === q1, 'Prev is a no-op in Flow mode');

    globalThis.continuePractice();
    const q2 = currentId();
    ok(q2 !== q1, 'Continue serves a fresh question');
    globalThis.continuePractice();
    const q3 = currentId();
    ok(q3 !== q1 && q3 !== q2, 'Continue never re-serves an earlier question');
    globalThis.continuePractice();
    ok(currentId() !== q1 && currentId() !== q2 && currentId() !== q3, 'Continue drains all four questions');
    ok(AppState.practiceFlowMode === 'flow', 'Continue keeps Flow mode active');

    // Untouched-only: once every untouched question has been seen, the mode
    // exits to standard instead of recycling a solved question.
    globalThis.continuePractice();
    ok(AppState.practiceFlowMode === 'standard', 'exhausting untouched pool exits the mode');
    ok(AppState.practiceQuestions.length === 0, 'queue is cleared on exhaustion');
}

console.log('── Flow mode: Skip is no-regret and advances ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('s0', 1300), mk('s1', 1320), mk('s2', 1340)];
    globalThis.startFlowPractice();
    const q0 = currentId();
    const q0Obj = AppState.practiceQuestions[0];
    const eloBefore = AppState.elo.physics;
    const globalBefore = AppState.elo.global;

    globalThis.skipQuestion('too hard');

    ok(currentId() !== q0, 'Skip advances to a fresh question');
    ok(AppState.practiceFlowMode === 'flow', 'Skip keeps Flow mode active');
    ok(q0Obj.status === 'unsolved', 'Skip does not change status');
    ok((q0Obj.solveCount || 0) === 0, 'Skip does not increment solveCount');
    ok(q0Obj.qElo === 1300, 'Skip does not drift qElo');
    ok((q0Obj.skips || 0) === 1, 'Skip stamps skips=1');
    ok(Array.isArray(q0Obj.skipReasons) && q0Obj.skipReasons.includes('too hard'), 'Skip records the reason');
    ok(AppState.elo.physics === eloBefore && AppState.elo.global === globalBefore, 'Skip does not change Elo');
    ok(q0Obj.lastReviewedAt === undefined && q0Obj.timeTaken === undefined && !q0Obj.firstAttemptResult, 'Skip leaves review/time/attempt untouched');
}

console.log('── Flow mode: Skip "too easy" serves a harder next question ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('e0', 1000), mk('e1', 1300), mk('e2', 1600), mk('e3', 1900)];
    globalThis.startFlowPractice();
    const first = AppState.practiceQuestions[0];
    ok(first.id === 'e0', 'Flow starts on the easiest question (got ' + first.id + ')');
    globalThis.skipQuestion('too easy');
    const next = AppState.practiceQuestions[0];
    ok(next.id !== 'e0', 'Skip advances past the skipped question');
    ok(next.qElo > first.qElo, 'Skip "too easy" serves a harder next question (' + next.qElo + ' > ' + first.qElo + ')');
}

console.log('── Flow mode: "already know" retires the question from mode picks ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('k0', 1000), mk('k1', 1300), mk('k2', 1600)];
    globalThis.startFlowPractice();
    const q0 = AppState.practiceQuestions[0];
    globalThis.skipQuestion('already know');
    ok(q0.modeRetired === true, '"already know" sets modeRetired');
    ok(q0.status === 'unsolved' && (q0.solveCount || 0) === 0, 'retired-but-unattempted question is otherwise untouched');

    globalThis.exitPracticeMode();
    globalThis.startFlowPractice();
    const firstAgain = AppState.practiceQuestions[0];
    ok(firstAgain.id !== 'k0', 'a modeRetired question is never re-served (got ' + firstAgain.id + ')');
}

console.log('── Hardcore via slider 100: high-Elo pick + Continue advances ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('h0', 1850), mk('h1', 1900), mk('h2', 1950)];
    globalThis.__setFlowSlider(100);
    globalThis.startHardcorePractice();
    ok(AppState.flowSlider === 100, 'Hardcore entry pins the dial to 100');
    ok(AppState.practiceFlowMode === 'hardcore', 'startHardcorePractice activates hardcore mode at 100');
    ok(AppState._pqServedMode === 'hardcore', 'served mode is stamped hardcore');
    const hElo = AppState.practiceQuestions[0] && AppState.practiceQuestions[0].qElo;
    ok(hElo >= 1800, 'Hardcore serves a ≥1800 question (got ' + hElo + ')');
    const q1 = currentId();
    globalThis.continuePractice();
    ok(currentId() !== q1, 'Hardcore Continue serves a different question');
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore Continue keeps mode active');
}

console.log('── Hardcore via slider: Gaussian centre + untouched exhaustion ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [
        mk('low1', 1410),
        mk('hc1', 1880),
        mk('low3', 1720),
        mk('low2', 1580),
    ];
    globalThis.__setFlowSlider(100);
    globalThis.startHardcorePractice();
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore starts when mixed bank has >=1800');
    // Centre at 100 is ~1611 (30% upward anchor toward 2300), so the Gaussian
    // picks closest to centre first, not the absolute ceiling.
    ok(currentId() === 'low2', 'Hardcore Gaussian picks closest-to-centre 1580 first (got ' + currentId() + ')');

    globalThis.continuePractice();
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore stays active on second question');
    ok(currentId() === 'low3', 'Hardcore picks next-closest 1720 (got ' + currentId() + ')');

    globalThis.continuePractice();
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore stays active on third question');
    ok(currentId() === 'low1', 'Hardcore picks 1410 next (got ' + currentId() + ')');

    globalThis.continuePractice();
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore stays active on fourth question');
    ok(currentId() === 'hc1', 'Hardcore picks the 1880 ceiling last (got ' + currentId() + ')');

    globalThis.continuePractice();
    ok(AppState.practiceFlowMode === 'standard', 'Hardcore exits to standard once untouched pool is drained');
    ok(AppState.practiceQuestions.length === 0, 'Queue is empty once all untouched questions end');
}

console.log('── Standard practice: classic index navigation is untouched ──');
{
    seedBank(0, 'physics', 'Thermo', 920, 1200); // clear mode state
    AppState.practiceFlowMode = 'standard';
    const qs = [0, 1, 2].map(i => ({
        id: 's' + i, subject: 'physics', chapter: 'Thermo', status: 'unsolved', type: 'mcq',
        options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', qElo: 1200, extractedText: 'S' + i,
    }));
    appMod.startPracticeWithQuestion(qs, 0);
    ok(AppState.practiceFlowMode === 'standard', 'standard session does not enter a mode');
    ok(currentId() === 's0', 'standard session starts at the given index');
    practiceNext();
    ok(currentId() === 's1', 'standard Next advances the index');
    practiceNext();
    ok(currentId() === 's2', 'standard Next advances to the last question');
    practicePrev();
    ok(currentId() === 's1', 'standard Prev walks back one');
    practicePrev();
    practicePrev();
    ok(currentId() === 's0', 'standard Prev clamps at the first question');
    practiceNext();
    practiceNext();
    practiceNext();
    ok(AppState.practiceQuestions.length === 3 && AppState.practiceFlowMode === 'standard',
        'standard end-of-queue closes without mode interference');
}

console.log('── Flow (72) vs Hardcore (100) serve DIFFERENT questions ──');
{
    const mixed = [
        mk('e0', 1200), mk('e1', 1250), mk('e2', 1300),
        mk('h0', 1900), mk('h1', 1950), mk('h2', 2000),
    ];

    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = mixed.slice();
    globalThis.__setFlowSlider(72);
    globalThis.startFlowPractice();
    const flowPick = currentId();
    const flowElo = AppState.practiceQuestions[0] && AppState.practiceQuestions[0].qElo;
    ok(AppState.practiceFlowMode === 'flow', 'Flow activates on a mixed chapter');
    ok(flowElo < 1800, 'Flow serves a non-hardcore question (got ' + flowElo + ')');

    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = mixed.slice();
    globalThis.__setFlowSlider(100);
    globalThis.startHardcorePractice();
    const hardPick = currentId();
    const hardElo = AppState.practiceQuestions[0] && AppState.practiceQuestions[0].qElo;
    ok(AppState.practiceFlowMode === 'hardcore', 'Hardcore activates on a mixed chapter');
    ok(hardElo >= 1800, 'Hardcore serves a ≥1800 question (got ' + hardElo + ')');
    ok(hardPick !== flowPick, 'Flow and Hardcore do NOT serve the same question (' + flowPick + ' vs ' + hardPick + ')');
}

console.log('── Flow/Hardcore: top-left Skip advances after answer, Continue btn stays hidden, MCQ submit btn hidden ──');
{
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('m0', 1200), mk('m1', 1250), mk('m2', 1300)];
    globalThis.startFlowPractice();
    const firstId = currentId();
    ok(document.getElementById('practice-submit-btn').style.display === 'none', 'MCQ hides #practice-submit-btn (hold-to-reveal only)');
    ok(document.getElementById('practice-continue-btn').style.display === 'none', '#practice-continue-btn hidden while solving in Flow');
    ok(document.getElementById('practice-skip-btn').style.display === '', '#practice-skip-btn visible while solving in Flow');

    // Holding screen without selecting an MCQ option enters self-report reveal flow
    appMod.practiceSubmit();
    ok(currentSubmitted() === true, 'MCQ hold-submit without selection reveals answer');
    ok(document.getElementById('practice-continue-btn').style.display === 'none', '#practice-continue-btn stays hidden after reveal in Flow');
    ok(document.getElementById('practice-skip-btn').style.display === '', '#practice-skip-btn stays visible after reveal in Flow');

    // Clicking top-left ⏭ (openSkipPopover) when already answered advances directly to next question
    globalThis.openSkipPopover();
    const secondId = currentId();
    ok(secondId !== firstId, 'Top-left ⏭ advances directly to next question when current is answered');
    ok(currentSubmitted() === false, 'New question starts unanswered');

    // Selecting an MCQ option reveals Lock-In and shows Continue after graded submit in Flow
    appMod.toggleMcqOption(document.createElement('div'), 'A');
    ok(document.getElementById('practice-submit-btn').style.display !== 'none', '#practice-submit-btn appears once MCQ option selected');
    AppState.selectedMcq = 'A';
    appMod.practiceSubmit();
    ok(currentSubmitted() === true, 'MCQ lock-in with selection grades answer');
    ok(document.getElementById('practice-continue-btn').style.display !== 'none', '#practice-continue-btn shown after graded MCQ in Flow');
    ok(document.getElementById('practice-skip-btn').style.display === '', '#practice-skip-btn stays visible after graded MCQ in Flow');
    globalThis.continuePractice();
    ok(currentId() !== secondId, 'continuePractice() advances after graded MCQ in Flow');
}

console.log('── 7m+ Overnight Incubation Skip: active-time gate, cooldown, Day-2 resurfacing & escrow ──');
{
    // Verify active timer only increments when document.hidden is false
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    AppState.questionBank = [mk('inc0', 1200), mk('inc1', 1250)];
    let capturedTick = null;
    const origSetInterval = globalThis.setInterval;
    globalThis.setInterval = (fn) => { capturedTick = fn; return Symbol('iv'); };
    globalThis.startFlowPractice();
    globalThis.setInterval = origSetInterval;

    globalThis.document.hidden = true;
    capturedTick();
    capturedTick();
    ok(AppState.practiceSeconds === 2 && AppState.practiceActiveSeconds === 0,
        'practiceActiveSeconds pauses when document.hidden is true');
    globalThis.document.hidden = false;
    capturedTick();
    ok(AppState.practiceSeconds === 3 && AppState.practiceActiveSeconds === 1,
        'practiceActiveSeconds increments when document.hidden is false');

    // Quick skip (<7m active) behaves as normal skip: increments skips, no incubateUntil
    const qQuick = AppState.practiceQuestions[0];
    AppState.practiceSeconds = 120;
    AppState.practiceActiveSeconds = 120;
    globalThis.skipQuestion('too hard');
    ok((qQuick.skips || 0) === 1 && !qQuick.incubateUntil,
        'Quick <7m "too hard" skip increments skips and does not incubate');

    // Fresh question with >=7m (420s) active time shows Incubate preview and incubates cleanly
    const qHard = AppState.practiceQuestions[0];
    AppState.practiceSeconds = 425;
    AppState.practiceActiveSeconds = 425;
    globalThis.openSkipPopover();
    const popEl = (document.body.children || []).slice().reverse().find(c => c && c.id === 'skip-popover');
    const popHtml = (popEl && popEl.innerHTML) || '';
    ok(popHtml.includes('Incubate (+0.30u)'),
        'Skip popover previews 40% incubate advance after 7m+ active time');
    globalThis.skipQuestion('too hard');
    ok((qHard.skips || 0) === 0 && !qHard.modeRetired && qHard._hbIncubateAdvanceRatio === 0.40 && !!qHard.incubateUntil,
        '7m+ "too hard" skip incubates without incrementing skips or retiring question');

    // During cooldown, qHard is excluded from Flow picks (pool exhausts once inc0 is skipped/seen or retired)
    seedBank(0, 'physics', 'Thermo', 0, 1200);
    qQuick.modeRetired = true;
    AppState.questionBank = [qQuick, qHard];
    const startedDuringCooldown = globalThis.startFlowPractice();
    ok(startedDuringCooldown === false,
        'Incubating question is excluded from Flow picks during 18h cooldown');

    // Once incubateUntil passes (Day 2), qHard resurfaces with Second Look cue
    qHard.incubateUntil = new Date(Date.now() - 60 * 1000).toISOString();
    const startedAfterCooldown = globalThis.startFlowPractice();
    ok(startedAfterCooldown === true && currentId() === qHard.id,
        'Incubated question resurfaces cleanly once incubateUntil has elapsed');
    const diagCue = document.getElementById('pq-diag')?.innerHTML || '';
    ok(diagCue.includes('Second Look'),
        'Resurfaced incubated question displays Second Look cue before submission');

    // Heartbeat unit-level escrow checks (too-short, 40% advance, cap=3, Day-2 solve 60%, Day-2 dissect+Vault)
    const hb = globalThis.Heartbeat;
    const neutralTs = new Date().setHours(15, 0, 0, 0);
    const shortQ = { id: 'hb-inc-short', subject: 'maths', qElo: 1920, qEloSource: 'gem-stamped', extractedText: 'Calculus definite integral problem short attempt' };
    const rShort = hb.recordProblemUnit(shortQ, 'incubate', { activeSecs: 300, nowMs: neutralTs });
    ok(!rShort.credited && rShort.reason === 'too-short',
        'Heartbeat incubate rejects <7m active time (300s)');

    const incT5 = { id: 'hb-inc-t5', subject: 'maths', qElo: 1920, qEloSource: 'gem-stamped', extractedText: 'Complex numbers locus geometry T5 problem' };
    const rIncT5 = hb.recordProblemUnit(incT5, 'incubate', { activeSecs: 420, nowMs: neutralTs });
    ok(rIncT5.credited && rIncT5.weight === 0.54 && incT5._hbIncubateAdvanceRatio === 0.40,
        'Heartbeat T5 incubate pays 40% advance (0.54u)');

    const rReInc = hb.recordProblemUnit(incT5, 'incubate', { activeSecs: 500, nowMs: neutralTs + 3600000 });
    ok(!rReInc.credited && rReInc.reason === 'already-incubated',
        'Heartbeat blocks re-incubating an already-incubated question');

    const cap2 = hb.recordProblemUnit({ id: 'hb-inc-c2', subject: 'maths', qElo: 1400, qEloSource: 'gem-stamped', extractedText: 'Matrices determinant rank problem cap 2' }, 'incubate', { activeSecs: 420, nowMs: neutralTs });
    const cap3 = hb.recordProblemUnit({ id: 'hb-inc-c3', subject: 'maths', qElo: 1400, qEloSource: 'gem-stamped', extractedText: 'Probability conditional Bayes problem cap 3' }, 'incubate', { activeSecs: 420, nowMs: neutralTs });
    const cap4 = hb.recordProblemUnit({ id: 'hb-inc-c4', subject: 'maths', qElo: 1400, qEloSource: 'gem-stamped', extractedText: 'Vectors scalar triple product problem cap 4' }, 'incubate', { activeSecs: 420, nowMs: neutralTs });
    ok(cap2.credited && cap3.credited && !cap4.credited && cap4.reason === 'daily-cap',
        'Heartbeat enforces per-subject daily incubation cap (3/day)');

    const day2Ts = neutralTs + 24 * 3600 * 1000;
    const rSolveT5 = hb.recordProblemUnit(incT5, 'solve', { activeSecs: 105, nowMs: day2Ts });
    ok(rSolveT5.credited && rSolveT5.weight === 0.81 && incT5._hbIncubateAdvanceRatio === 0 && incT5.incubateUntil === null,
        'Day-2 cold solve on incubated T5 pays remaining 60% (0.81u) and clears escrow');

    const incT7 = { id: 'hb-inc-t7', subject: 'chemistry', qElo: 2350, qEloSource: 'gem-stamped', extractedText: 'Electrochemistry Nernst equation Olympiad T7 problem' };
    const rIncT7 = hb.recordProblemUnit(incT7, 'incubate', { activeSecs: 480, nowMs: day2Ts });
    incT7.errorReason = 'conceptual';
    const rDissectInc = hb.recordProblemUnit(incT7, 'dissection', {
        reason: 'conceptual',
        note: 'Missed boundary condition when separating variables on second look.',
        activeSecs: 60,
        nowMs: day2Ts + 19 * 3600 * 1000,
    });
    const rVaultUnlockInc = hb.recordProblemUnit(incT7, 'solve', {
        isDue: true,
        activeSecs: 60,
        nowMs: day2Ts + 48 * 3600 * 1000,
    });
    ok(rIncT7.credited && rIncT7.weight === 0.70 && rDissectInc.credited && rDissectInc.weight === 0.53 && rVaultUnlockInc.credited && rVaultUnlockInc.weight === 0.53,
        'Incubated T7 -> Day-2 dissection -> Vault due solve pays exact escrow split (0.70u + 0.53u + 0.53u)');
}

console.log('\nAll practice-nav assertions passed (' + passed + ' checks).');
// Boot machinery (KaTeX watchdog, coalesced-save timers, …) keeps the event
// loop alive in a stub environment — exit explicitly. Failures above throw
// and crash with a nonzero code before this line runs.
process.exit(0);
