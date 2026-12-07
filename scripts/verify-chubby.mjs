// End-to-end Playwright verification for CHUBBY Read-Only Dual-Model AI Mode
// Run: node scripts/verify-chubby.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8812;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const SHOT_DIR = path.join(ROOT, '.qa-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
    '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
    '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg',
};

const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
        let p = decodeURIComponent((req.url || '/').split('?')[0]);
        if (p === '/__seed') {
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end('<!doctype html><html><head><link rel="icon" href="data:,"></head><body>seed</body></html>');
            return;
        }
        if (p === '/') p = '/index.html';
        const full = path.normalize(path.join(ROOT, p));
        if (!full.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        fs.readFile(full, (err, data) => {
            if (err) { res.writeHead(404); res.end('not found'); return; }
            res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
            res.end(data);
        });
    });
    s.listen(PORT, '127.0.0.1', () => resolve(s));
});

let browser;
try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
} catch {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
}

const errors = [];
let pass = 0;
let fail = 0;
function check(cond, label) {
    if (cond) {
        pass++;
        console.log('  ✓', label);
    } else {
        fail++;
        console.error('  ✗ FAIL:', label);
    }
}

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
page.on('console', (m) => {
    if (m.type() === 'error') {
        const txt = m.text();
        if (!/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|fontsource|accounts\.google|gsi/i.test(txt)) {
            errors.push('console.error: ' + txt);
        }
    }
});

let decisionCalls = 0;
let hydrogenCalls = 0;

// Intercept Decision-1 and Gemini 4 Hydrogen endpoints
await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const url = route.request().url();
    const postData = route.request().postData() || '';

    if (url.includes('/v1beta/decisions')) {
        decisionCalls++;
        let parsed = {};
        try { parsed = JSON.parse(postData); } catch (_) {}
        const input = String(parsed.input || '').toLowerCase();

        // Check if this is an evidence-scoring call vs router call
        if (parsed.questions && parsed.questions.q_0) {
            const answers = {};
            for (const k of Object.keys(parsed.questions)) {
                answers[k] = { type: 'score', score: k === 'q_0' ? 3 : 2, confidence: 0.9 };
            }
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ answers }),
            });
            return;
        }

        const isWhy = input.includes('why');
        const answers = isWhy
            ? {
                intent: { choice: 'explain', confidence: 0.94 },
                subject: { choice: 'physics', confidence: 0.95 },
                chapter: { choice: 'any', confidence: 0.7 },
                metric: { choice: 'avg_time', confidence: 0.88 },
                sort: { choice: 'desc', confidence: 0.9 },
                range: { choice: 'all', confidence: 0.95 },
                result_filter: { choice: 'any', confidence: 0.9 },
                tier_filter: { choice: 'any', confidence: 0.95 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                needs_reasoning: { noul: 0.96 },
                refines_previous: { noul: 0.04 },
            }
            : {
                intent: { choice: 'find_questions', confidence: 0.93 },
                subject: { choice: 'any', confidence: 0.95 },
                chapter: { choice: 'TOP_BY_METRIC', confidence: 0.91 },
                metric: { choice: 'total_time', confidence: 0.54, probabilities: { total_time: 0.54, avg_time: 0.42 } },
                sort: { choice: 'desc', confidence: 0.95 },
                range: { choice: 'all', confidence: 0.96 },
                result_filter: { choice: 'any', confidence: 0.95 },
                tier_filter: { choice: 'any', confidence: 0.96 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                needs_reasoning: { noul: 0.04 },
                refines_previous: { noul: 0.02 },
            };

        // Also map Rotational Mechanics if present in criteria
        if (isWhy && parsed.questions?.chapter?.criteria) {
            for (const [k, desc] of Object.entries(parsed.questions.chapter.criteria)) {
                if (String(desc).toLowerCase().includes('rotational mechanics')) {
                    answers.chapter = { choice: k, confidence: 0.92 };
                    break;
                }
            }
        }

        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ answers }),
        });
        return;
    }

    if (url.includes('gemini-4-hydrogen:streamGenerateContent')) {
        hydrogenCalls++;
        const sse = [
            'data: ' + JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{ thought: true, text: 'Internal thought must stay hidden' }],
                    },
                }],
            }),
            'data: ' + JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{
                            text: 'Your pace slowdown in **Rotational Mechanics** centers on [jee-phys-rot-q1] (7:00, calculation tag). ',
                        }],
                    },
                }],
            }),
            'data: ' + JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{
                            text: 'Ignore ungrounded [jee-phys-fake-q999] — focus first on re-drilling torque equations from [jee-phys-rot-q2].',
                        }],
                    },
                }],
            }),
        ].join('\n\n') + '\n\n';

        await route.fulfill({
            status: 200,
            contentType: 'text/event-stream',
            body: sse,
        });
        return;
    }

    await route.continue();
});

try {
    console.log('── [1] Seed IndexedDB & Boot Void ──');
    await page.goto(`http://127.0.0.1:${PORT}/__seed`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const now = Date.now();
        const iso = (dAgo) => new Date(now - dAgo * 86400000).toISOString();
        const questions = [
            {
                id: 'jee-phys-rot-q1',
                subject: 'physics',
                chapter: 'Rotational Mechanics',
                status: 'wrong',
                firstAttemptResult: 'incorrect',
                errorReason: 'calculation',
                timeTaken: 420,
                qElo: 1880,
                tags: ['Torque', 'Rolling'],
                extractedText: 'A solid cylinder rolls without slipping down an inclined plane of angle theta.',
                lastSolvedAt: iso(1),
                historyLogs: [{ timestamp: iso(1), result: 'incorrect', frictionTypes: '["CALC"]', timeSpentMins: 7 }],
            },
            {
                id: 'jee-phys-rot-q2',
                subject: 'physics',
                chapter: 'Rotational Mechanics',
                status: 'solved',
                firstAttemptResult: 'correct',
                timeTaken: 180,
                qElo: 1580,
                tags: ['Angular Momentum'],
                extractedText: 'Conservation of angular momentum on a frictionless turntable.',
                lastSolvedAt: iso(2),
                historyLogs: [{ timestamp: iso(2), result: 'correct', frictionTypes: '["PERFECT"]', timeSpentMins: 3 }],
            },
            {
                id: 'jee-phys-elec-q1',
                subject: 'physics',
                chapter: 'Electrostatics',
                status: 'solved',
                firstAttemptResult: 'correct',
                timeTaken: 360,
                qElo: 1450,
                tags: ['Gauss Law'],
                extractedText: 'Electric flux through one face of a cube with a charge at a corner.',
                lastSolvedAt: iso(2),
                historyLogs: [{ timestamp: iso(2), result: 'correct', frictionTypes: '["PERFECT"]', timeSpentMins: 6 }],
            },
            {
                id: 'jee-chem-goc-q1',
                subject: 'chemistry',
                chapter: 'GOC',
                status: 'error',
                firstAttemptResult: 'incorrect',
                errorReason: 'conceptual',
                timeTaken: 95,
                qElo: 1220,
                tags: ['Resonance'],
                extractedText: 'Compare carbocation stability across bicyclic systems.',
                lastSolvedAt: iso(1),
                historyLogs: [{ timestamp: iso(1), result: 'incorrect', frictionTypes: '["CONCEPT"]', timeSpentMins: 1.6 }],
            },
        ];
        await storage.idbSet('jeemax_question_bank', questions);
        await storage.idbSet('jeemax_chapters', {
            physics: ['Rotational Mechanics', 'Electrostatics'],
            chemistry: ['GOC'],
            maths: ['Definite Integration'],
        });
        await storage.idbSet('gemini_api_key', 'test-gemini-key-123');
    });

    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(450);

    console.log('── [2] Backtick Trigger, Ferro Canvas & Escape Close ──');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await page.waitForTimeout(220);
    const botVisible = await page.evaluate(() => {
        const canvas = document.getElementById('chubby-bot-canvas');
        const r = canvas?.getBoundingClientRect();
        if (!canvas || !r || r.width < 100 || r.height < 100) return false;
        const ctx = canvas.getContext('2d');
        const px = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
        return px[3] > 0;
    });
    check(botVisible, 'Backtick opens Chubby overlay with non-blank Ferro canvas visible');

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('chubby-overlay')?.hidden === true && !window.Chubby.isOpen(), null, { timeout: 3000 });
    const closedAfterEsc = await page.evaluate(() => document.getElementById('chubby-overlay')?.hidden === true);
    check(closedAfterEsc, 'Escape closes Chubby cleanly');

    console.log('── [3] Lane A Exact Query & Inline Toggle (0-API) ──');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await page.fill('#chubby-input', 'show me questions of the chapter i spend the most time on');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-result:not(.is-synthesis)', { timeout: 5000 });

    const exactState = await page.evaluate(() => {
        const headline = document.querySelector('.chubby-headline')?.textContent || '';
        const firstRowId = document.querySelector('.chubby-q-row')?.getAttribute('data-open-qid');
        const mood = document.getElementById('chubby-bot-canvas')?.getAttribute('data-mood');
        const lane = document.getElementById('chubby-overlay')?.getAttribute('data-lane');
        return { headline, firstRowId, mood, lane };
    });
    check(decisionCalls === 1, `Lane A called Decision-1 router once (calls=${decisionCalls})`);
    check(exactState.lane === 'exact', 'Lane A sets exact lane');
    check(exactState.headline.includes('Rotational Mechanics'), `Lane A resolves top-time chapter (got "${exactState.headline}")`);
    check(exactState.firstRowId === 'jee-phys-rot-q1', 'Slowest question jee-phys-rot-q1 listed first');
    check(exactState.mood === 'exact', 'Ferro switches to happy "exact" mood');

    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-exact-desktop.png') });

    // Click inline total ⇄ avg toggle and verify 0 extra API calls
    const callsBeforeChip = decisionCalls;
    await page.click('.chubby-inline-toggle[data-disambig-idx]');
    await page.waitForTimeout(150);
    check(decisionCalls === callsBeforeChip, 'Inline metric toggle recalculates locally with 0 extra API calls');

    console.log('── [4] Lane B Hydrogen Synthesis, Shimmer & Validator ──');
    await page.fill('#chubby-input', 'why am I slow in Rotation?');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-result.is-synthesis', { timeout: 5000 });
    await page.waitForFunction(() => document.getElementById('chubby-toggle-evidence')?.textContent?.includes('sources'), null, { timeout: 5000 });

    const synthState = await page.evaluate(() => {
        const body = document.getElementById('chubby-synth-body')?.textContent || '';
        const chips = Array.from(document.querySelectorAll('.chubby-cite-chip')).map(c => c.textContent.trim());
        const mood = document.getElementById('chubby-bot-canvas')?.getAttribute('data-mood');
        const lane = document.getElementById('chubby-overlay')?.getAttribute('data-lane');
        const barOp = getComputedStyle(document.getElementById('chubby-hydrogen-bar')).opacity;
        return { body, chips, mood, lane, barOp };
    });
    check(hydrogenCalls === 1, 'Lane B called Gemini 4 Hydrogen stream once');
    check(!synthState.body.includes('Internal thought'), 'Internal Hydrogen thought parts are never leaked');
    check(!synthState.body.includes('jee-phys-fake-q999'), 'Validator stripped hallucinated [jee-phys-fake-q999]');
    check(synthState.chips.includes('jee-phys-rot-q1') && synthState.chips.includes('jee-phys-rot-q2'),
        'Validator converted real [qid] references into clickable citation links');
    check(synthState.lane === 'synthesis' && synthState.mood === 'synthesized' && Number(synthState.barOp) > 0,
        'Synthesis lane activates Hydrogen shimmer bar & Ferro synthesized mood');

    // Toggle Evidence drawer open for visual QA screenshot
    await page.click('#chubby-toggle-evidence');
    const drawerVisible = await page.evaluate(() => document.getElementById('chubby-evidence-drawer')?.hidden === false);
    check(drawerVisible, 'Evidence sources drawer expands cleanly');
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-synthesis-desktop.png') });

    console.log('── [5] History Logbook, Pinning Lens & Re-Ask Today Diff ──');
    await page.click('#chubby-tab-logbook');
    await page.waitForSelector('.chubby-log-entry', { timeout: 3000 });
    const logCount = await page.evaluate(() => document.querySelectorAll('.chubby-log-entry').length);
    check(logCount === 2, `Logbook recorded both prompts (count=${logCount})`);

    // Pin first entry and verify it renders as a quiet Lens link on Ask view
    await page.click('.chubby-log-entry [data-pin-id]');
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-logbook-desktop.png') });

    // Mutate jee-phys-rot-q1 timeTaken in AppState, then click Re-Ask Today on the Exact entry
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const q = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q1');
        if (q) q.timeTaken = 240; // improved from 420s -> 240s (-90s avg)
    });
    await page.click('.chubby-log-entry:last-of-type [data-log-reask]');
    await page.waitForSelector('.chubby-diff-banner', { timeout: 3000 });
    const diffText = await page.evaluate(() => document.querySelector('.chubby-diff-banner')?.textContent || '');
    check(diffText.includes('5:00') && diffText.includes('3:30'),
        `Re-Ask Today displays snapshot improvement delta ("${diffText.trim()}")`);
    const lensVisible = await page.evaluate(() => document.getElementById('chubby-lenses-wrap')?.hidden === false);
    check(lensVisible, 'Pinned query renders under quiet pinned lenses on Ask view');

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    console.log('── [6] Active Timer Lockout & Flatline Wipe ──');
    const blockTest = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        storage.AppState.practiceTimer = 999;
        const opened = await window.Chubby.open();
        const isOpen = window.Chubby.isOpen();
        const whisperText = document.getElementById('chubby-blocked-whisper')?.textContent || '';
        storage.AppState.practiceTimer = null;
        return { opened, isOpen, whisperText };
    });
    check(blockTest.opened === false && blockTest.isOpen === false && blockTest.whisperText.includes('CHUBBY LOCKED'),
        'Active question timer strictly blocks Chubby and displays lock whisper');

    // Flatline wipe clears chubby_history from IDB and memory
    const postWipe = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        await storage.wipeAllAppData();
        const idbVal = await storage.idbGet('chubby_history');
        const memHist = await window.Chubby.getHistory();
        return { idbVal, memLen: memHist.length };
    });
    check(postWipe.idbVal === null && postWipe.memLen === 0, 'Flatline wipeAllAppData() erases chubby_history from IDB and memory');

    console.log('── [7] Mobile Coarse-Pointer Layout (390×844) ──');
    const mobContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
    });
    const mobPage = await mobContext.newPage();
    mobPage.on('pageerror', (e) => errors.push('mobile pageerror: ' + String(e)));
    await mobPage.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mobPage.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await mobPage.waitForTimeout(450);
    await mobPage.evaluate(() => window.Chubby.open({ origin: 'touch', originX: 195, originY: 422 }));
    await mobPage.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await mobPage.waitForTimeout(400);

    const mobChecks = await mobPage.evaluate(() => {
        const ov = document.getElementById('chubby-overlay');
        const cs = getComputedStyle(ov);
        const scrollOverflow = document.documentElement.scrollWidth > window.innerWidth;
        const askRect = document.getElementById('chubby-ask-btn')?.getBoundingClientRect();
        return {
            backdrop: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
            scrollOverflow,
            askInBounds: Boolean(askRect && askRect.right <= window.innerWidth),
        };
    });
    check(mobChecks.backdrop === 'none', `Coarse pointer disables backdrop-filter (got "${mobChecks.backdrop}")`);
    check(!mobChecks.scrollOverflow && mobChecks.askInBounds, 'Mobile 390×844 layout has zero horizontal overflow');
    await mobPage.screenshot({ path: path.join(SHOT_DIR, 'chubby-mobile.png') });
    await mobContext.close();

    check(errors.length === 0, `Zero console/page errors (${errors.join('; ')})`);
} finally {
    await browser.close();
    server.close();
}

console.log(`\nVerify summary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
