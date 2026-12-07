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

let decisionCalls = 0;
let hydrogenCalls = 0;
let hydrogenTestMode = null; // null | 'transient503' | 'heal400' | 'hard500'
let hydrogenProbeCalls = 0;
let hydrogenProbeRetriedWithoutThinking = false;

page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
page.on('console', (m) => {
    if (m.type() === 'error') {
        const txt = m.text();
        if (hydrogenTestMode && /Failed to load resource: the server responded with a status of (400|404|500|503)/i.test(txt)) {
            return;
        }
        if (!/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|fontsource|accounts\.google|gsi/i.test(txt)) {
            errors.push('console.error: ' + txt);
        }
    }
});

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

    if (url.includes('gemini-4-hydrogen:')) {
        if (hydrogenTestMode === 'transient503') {
            hydrogenProbeCalls++;
            if (hydrogenProbeCalls === 1) {
                await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"message":"overloaded"}}' });
                return;
            }
            const sse = 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Recovered on Hydrogen.' }] } }] }) + '\n\n';
            await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
            return;
        }
        if (hydrogenTestMode === 'heal400') {
            hydrogenProbeCalls++;
            let parsedBody = {};
            try { parsedBody = JSON.parse(postData || '{}'); } catch (_) {}
            if (hydrogenProbeCalls === 1) {
                await route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":{"message":"invalid thinkingConfig"}}' });
                return;
            }
            hydrogenProbeRetriedWithoutThinking = !(parsedBody?.generationConfig && 'thinkingConfig' in parsedBody.generationConfig);
            const sse = 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Self-healed on Hydrogen.' }] } }] }) + '\n\n';
            await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
            return;
        }
        if (hydrogenTestMode === 'hard500') {
            hydrogenProbeCalls++;
            await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"internal error"}}' });
            return;
        }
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
                            text: '### Focus Pattern\n\nYour pace slowdown in **Rotational Mechanics** centers on [jee-phys-rot-q1] (7:00, calculation tag).\n\n',
                        }],
                    },
                }],
            }),
            'data: ' + JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{
                            text: '1. Ignore ungrounded [jee-phys-fake-q999] and re-drill torque equations from [jee-phys-rot-q2].',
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

    if (url.includes('gemini-2.5-pro:')) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"message":"not found"}}' });
        return;
    }

    if (url.includes('gemini-2.5-flash:')) {
        const sse = 'data: ' + JSON.stringify({
            candidates: [{
                content: {
                    parts: [{ text: 'Fallback OK for [jee-phys-rot-q1].' }],
                },
            }],
        }) + '\n\n';
        await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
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
                type: 'numeric',
                correctAnswer: '42',
                status: 'wrong',
                firstAttemptResult: 'incorrect',
                errorReason: 'calculation',
                timeTaken: 420,
                qElo: 1880,
                tags: ['Torque', 'Rolling'],
                extractedText: 'A solid cylinder rolls without slipping down an inclined plane of angle theta.',
                currentInterval: 5,
                easeFactor: 2.5,
                lastReviewedAt: new Date(now - 2 * 3600 * 1000).toISOString(),
                nextReviewAt: new Date(now + 5 * 86400000).toISOString(),
                lastSolvedAt: iso(1),
                historyLogs: [{ timestamp: iso(1), result: 'incorrect', frictionTypes: '["CALC"]', timeSpentMins: 7 }],
            },
            {
                id: 'jee-phys-rot-q2',
                subject: 'physics',
                chapter: 'Rotational Mechanics',
                type: 'numeric',
                correctAnswer: '10',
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
        const greet = document.getElementById('chubby-live-greeting');
        const aura = document.getElementById('chubby-ambient-aura');
        const r = canvas?.getBoundingClientRect();
        if (!canvas || !r || r.width < 100 || r.height < 100) return false;
        const ctx = canvas.getContext('2d');
        const px = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
        return px[3] > 0 && Boolean(greet && !greet.hidden && greet.textContent.trim().length > 8) && Boolean(aura);
    });
    check(botVisible, 'Backtick opens Chubby with Ferro canvas, ambient aura, and live greeting');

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
        const bodyEl = document.getElementById('chubby-synth-body');
        const body = bodyEl?.textContent || '';
        const h4Text = bodyEl?.querySelector('h4')?.textContent?.trim() || '';
        const olItems = bodyEl ? bodyEl.querySelectorAll('ol li').length : 0;
        const chips = Array.from(document.querySelectorAll('.chubby-cite-chip')).map(c => c.textContent.trim());
        const mood = document.getElementById('chubby-bot-canvas')?.getAttribute('data-mood');
        const lane = document.getElementById('chubby-overlay')?.getAttribute('data-lane');
        const barOp = getComputedStyle(document.getElementById('chubby-hydrogen-bar')).opacity;
        return { body, h4Text, olItems, chips, mood, lane, barOp };
    });
    check(hydrogenCalls === 1, 'Lane B called Gemini 4 Hydrogen stream once');
    check(synthState.h4Text === 'Focus Pattern' && synthState.olItems === 1 && !synthState.body.includes('###'),
        'Synthesis Markdown renders ### headings as <h4> and numbered lists as <ol>');
    check(!synthState.body.includes('Internal thought'), 'Internal Hydrogen thought parts are never leaked');
    check(!synthState.body.includes('jee-phys-fake-q999'), 'Validator stripped hallucinated [jee-phys-fake-q999]');
    check(synthState.chips.includes('jee-phys-rot-q1') && synthState.chips.includes('jee-phys-rot-q2'),
        'Validator converted real [qid] references into clickable citation links');
    check(synthState.lane === 'synthesis' && synthState.mood === 'synthesized' && Number(synthState.barOp) > 0,
        'Synthesis lane activates Hydrogen shimmer bar & Ferro synthesized mood');

    // Verify Hydrogen self-healing (transient 503 + 400 thinkingConfig strip) and clean 500 fallback without double RPD burn
    const invokeSynth = () => page.evaluate(async () => {
        const api = await import('./chubby-api.js');
        return api.streamHydrogenSynthesis('test-gemini-key-123', {
            contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
            generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } },
        });
    });

    hydrogenTestMode = 'transient503';
    hydrogenProbeCalls = 0;
    const t503Res = await invokeSynth();
    await page.waitForTimeout(50);
    hydrogenTestMode = null;
    check(hydrogenProbeCalls === 2 && t503Res.modelBadge === 'HYDROGEN',
        `Transient Hydrogen 503 retries once after backoff and stays on HYDROGEN (calls=${hydrogenProbeCalls}, badge="${t503Res.modelBadge}")`);

    hydrogenTestMode = 'heal400';
    hydrogenProbeCalls = 0;
    hydrogenProbeRetriedWithoutThinking = false;
    const h400Res = await invokeSynth();
    await page.waitForTimeout(50);
    hydrogenTestMode = null;
    check(hydrogenProbeCalls === 2 && hydrogenProbeRetriedWithoutThinking && h400Res.modelBadge === 'HYDROGEN',
        `Hydrogen 400 strips thinkingConfig and self-heals on HYDROGEN (calls=${hydrogenProbeCalls}, badge="${h400Res.modelBadge}")`);

    hydrogenTestMode = 'hard500';
    hydrogenProbeCalls = 0;
    const fbRes = await invokeSynth();
    await page.waitForTimeout(50);
    hydrogenTestMode = null;
    check(hydrogenProbeCalls === 1 && fbRes.modelBadge === '2.5-FLASH FALLBACK',
        `Hydrogen 500 hits Hydrogen once (0 extra RPD burn) and falls back to 2.5-Flash (calls=${hydrogenProbeCalls}, badge="${fbRes.modelBadge}")`);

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

    console.log('── [5b] Chubby Custom Timed Blitz + Core Vault Parity + Practice History Tab ──');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.click('#chubby-tab-ask');
    await page.fill('#chubby-input', 'show me questions of the chapter i spend the most time on');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-q-row', { timeout: 5000 });

    const callsBeforeBlitz = decisionCalls + hydrogenCalls;
    await page.fill('#chubby-input', 'pick 2 out of them and make me a 10 min blitz');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-blitz-preview', { timeout: 5000 });

    const previewInfo = await page.evaluate(() => ({
        title: document.querySelector('.chubby-blitz-preview .chubby-headline')?.textContent || '',
        items: document.querySelectorAll('.chubby-blitz-item').length,
        vaultTags: document.querySelectorAll('.chubby-blitz-preview .chubby-vault-tag').length,
    }));
    check(decisionCalls + hydrogenCalls === callsBeforeBlitz, 'Blitz command parses follow-up workingSet locally with 0 extra API calls');
    check(previewInfo.items === 2 && previewInfo.vaultTags === 1 && previewInfo.title.includes('2'),
        `1-Tap Blitz Preview Card shows 2 questions (1 VAULT) (${previewInfo.title})`);

    const q1NextBefore = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const q = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q1');
        return { interval: q.currentInterval, nextReviewAt: q.nextReviewAt };
    });

    await page.click('#chubby-start-blitz-btn');
    await page.waitForSelector('#practice-modal.active', { timeout: 5000 });
    await page.waitForTimeout(200);

    const launchState = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const hud = document.getElementById('pq-blitz-hud');
        const idbPr = await storage.idbGet('chubby_practices');
        return {
            hudVisible: Boolean(hud && !hud.hidden && hud.textContent.includes('⚡')),
            locked: storage.SessionFocus.has('practice'),
            firstStatus: Array.isArray(idbPr) && idbPr[0] ? idbPr[0].status : null,
            firstItems: Array.isArray(idbPr) && idbPr[0] ? idbPr[0].items.length : -1,
        };
    });
    check(launchState.hudVisible && launchState.locked && launchState.firstStatus === 'in_progress' && launchState.firstItems === 0,
        'Blitz launches unified modal, acquires SessionFocus, and persists status="in_progress" to IDB immediately');

    // Submit Q1 (Vault item, not due, <12h) WRONG
    await page.fill('#numeric-answer-input', '99');
    await page.click('#practice-submit-btn');
    await page.waitForTimeout(250);

    const afterQ1 = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const q1 = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q1');
        const lastLog = q1.historyLogs[q1.historyLogs.length - 1];
        const idbPr = await storage.idbGet('chubby_practices');
        return {
            interval: q1.currentInterval,
            nextReviewAt: q1.nextReviewAt,
            lastFriction: lastLog ? lastLog.frictionTypes : null,
            earlyGuardedLog: Boolean(lastLog && lastLog.earlyReviewGuarded),
            idbItems: Array.isArray(idbPr) && idbPr[0] ? idbPr[0].items.length : 0,
            idbItemFriction: Array.isArray(idbPr) && idbPr[0]?.items?.[0]?.friction,
        };
    });
    check(afterQ1.idbItems === 1 && afterQ1.lastFriction === '[]' && afterQ1.idbItemFriction.length === 0,
        'Q1 wrong Vault submit commits atomically to IDB and stores empty unclassified friction (never fabricated)');
    check(afterQ1.earlyGuardedLog && afterQ1.interval === q1NextBefore.interval && afterQ1.nextReviewAt === q1NextBefore.nextReviewAt,
        'Early-review SR guard (<12h non-due Vault card) preserves currentInterval and nextReviewAt');

    // Next -> Q2 (normal bank item) CORRECT -> finish Blitz
    await page.click('#practice-continue-btn');
    await page.waitForTimeout(150);
    await page.fill('#numeric-answer-input', '10');
    await page.click('#practice-submit-btn');
    await page.waitForTimeout(150);
    await page.click('#practice-continue-btn');

    await page.waitForSelector('#chubby-overlay.is-open .chubby-autopsy-card', { timeout: 6000 });
    const postBlitz = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        await storage.flushSaves();
        const idbPr = await storage.idbGet('chubby_practices');
        const cardText = document.querySelector('.chubby-autopsy-card')?.textContent || '';
        return {
            unlocked: !storage.SessionFocus.has('practice'),
            status: idbPr?.[0]?.status,
            itemsLen: idbPr?.[0]?.items?.length,
            cardText,
        };
    });
    check(postBlitz.unlocked && postBlitz.status === 'completed' && postBlitz.itemsLen === 2,
        `Blitz teardown releases SessionFocus and marks chubby_practices "completed" (unlocked=${postBlitz.unlocked}, status=${postBlitz.status}, items=${postBlitz.itemsLen})`);
    check(postBlitz.cardText.includes('1/2 hit') && postBlitz.cardText.includes('SR interval preserved'),
        'Practice History tab auto-opens Autopsy card with accuracy, speed delta, and SR guard note');

    // Patch friction on Q1 directly from Autopsy card -> updates core bank historyLogs
    await page.click('[data-autopsy-tag="CALC"]');
    await page.waitForTimeout(200);
    const patchedFric = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const q1 = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q1');
        return q1.historyLogs[q1.historyLogs.length - 1]?.frictionTypes;
    });
    check(patchedFric === '["CALC"]', `Autopsy fault pill patches core Vault historyLogs friction (got ${patchedFric})`);

    // Verify orphaned in_progress run auto-seals as 'aborted' when Practice tab reconciles
    const orphanStatus = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        storage.AppState.chubbyPractices.push({
            sessionId: 'orphan_1',
            title: 'Orphaned Blitz',
            kind: 'blitz',
            status: 'in_progress',
            startedAt: Date.now() - 60000,
            updatedAt: Date.now() - 60000,
            plannedCount: 1,
            plannedQids: ['jee-phys-rot-q1'],
            items: [],
        });
        window.Chubby.switchTab('practice');
        return storage.AppState.chubbyPractices.find(s => s.sessionId === 'orphan_1')?.status;
    });
    check(orphanStatus === 'aborted', `Orphaned in_progress run auto-seals as "aborted" (got ${orphanStatus})`);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-practice-desktop.png') });

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    console.log('── [5b] Hey Chubby Translucent Mini Modal & Wake Flow ──');
    const miniOpenRes = await page.evaluate(() => {
        const triggered = window.Chubby.simulateWakePhrase('Hey Chubby');
        const modal = document.getElementById('chubby-mini-modal');
        const card = document.getElementById('chubby-mini-card');
        const canvas = document.getElementById('chubby-mini-canvas');
        const cardRect = card?.getBoundingClientRect();
        const canvasRect = canvas?.getBoundingClientRect();
        const cs = card ? getComputedStyle(card) : null;
        const backdrop = cs ? (cs.backdropFilter || cs.webkitBackdropFilter || 'none') : 'none';
        const centered = Boolean(cardRect && canvasRect && Math.abs((canvasRect.left + canvasRect.width / 2) - (cardRect.left + cardRect.width / 2)) < 4);
        return {
            triggered,
            isMiniOpen: window.Chubby.isMiniOpen(),
            hasOpenClass: Boolean(modal?.classList.contains('is-open')),
            backdrop,
            centered,
        };
    });
    check(miniOpenRes.triggered && miniOpenRes.isMiniOpen && miniOpenRes.hasOpenClass && miniOpenRes.centered && miniOpenRes.backdrop !== 'none',
        `Hey Chubby opens translucent mini modal with centered Ferro (backdrop=${miniOpenRes.backdrop})`);

    await page.fill('#chubby-mini-input', 'show slowest physics questions');
    await page.click('#chubby-mini-ask-btn');
    await page.waitForFunction(() => {
        const el = document.getElementById('chubby-mini-reply');
        return el && !el.hidden && el.textContent.trim().length > 0;
    }, null, { timeout: 6000 });
    const miniReplyTxt = await page.textContent('#chubby-mini-reply');
    check(miniReplyTxt.length > 0, 'Mini modal renders compact inline reply');
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-mini-desktop.png') });

    await page.click('#chubby-mini-expand');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.waitForTimeout(300);
    const expandedState = await page.evaluate(() => ({
        miniOpen: window.Chubby.isMiniOpen(),
        fullOpen: window.Chubby.isOpen(),
        hasResult: Boolean(document.querySelector('#chubby-result-slot .chubby-result')),
    }));
    check(!expandedState.miniOpen && expandedState.fullOpen && expandedState.hasResult,
        'Expand button closes mini modal and opens full Chubby preserving active result');

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // One-shot wake command ("Hey Chubby <command>")
    await page.evaluate(() => {
        window.Chubby.simulateWakePhrase('Hey Chubby show my slowest physics questions');
    });
    await page.waitForFunction(() => {
        const el = document.getElementById('chubby-mini-reply');
        return window.Chubby.isMiniOpen() && el && !el.hidden && el.textContent.trim().length > 0;
    }, null, { timeout: 6000 });
    check(await page.evaluate(() => window.Chubby.isMiniOpen()), 'One-shot wake phrase runs command inside mini modal');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => !window.Chubby.isMiniOpen()), 'Escape closes mini modal cleanly');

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

    // Flatline wipe clears chubby_history and chubby_practices from IDB and memory
    const postWipe = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        await storage.wipeAllAppData();
        const idbVal = await storage.idbGet('chubby_history');
        const idbPr = await storage.idbGet('chubby_practices');
        const memHist = await window.Chubby.getHistory();
        return { idbVal, idbPr, memLen: memHist.length, memPrLen: storage.AppState.chubbyPractices.length };
    });
    check(postWipe.idbVal === null && postWipe.idbPr === null && postWipe.memLen === 0 && postWipe.memPrLen === 0,
        'Flatline wipeAllAppData() erases chubby_history and chubby_practices from IDB and memory');

    console.log('── [7] Mobile 2-Finger Hold Feedback & Coarse-Pointer Layout (390×844) ──');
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

    // Simulate 2-finger hold via TouchEvents and verify active contact HUD immediately before 550ms completion
    const holdStart = await mobPage.evaluate(() => {
        window.__holdUpdates = [];
        const t1 = new Touch({ identifier: 1, target: document.body, clientX: 115, clientY: 460, pageX: 115, pageY: 460 });
        const t2 = new Touch({ identifier: 2, target: document.body, clientX: 275, clientY: 460, pageX: 275, pageY: 460 });
        window.dispatchEvent(new TouchEvent('touchstart', {
            touches: [t1, t2],
            targetTouches: [t1, t2],
            changedTouches: [t1, t2],
            bubbles: true,
            cancelable: true,
        }));
        const layer = document.getElementById('chubby-hold-layer');
        const ret = document.getElementById('chubby-hold-reticle');
        const scrim = document.getElementById('chubby-hold-scrim');
        const pct = document.getElementById('chubby-hold-pct')?.textContent || '';
        const f0 = document.getElementById('chubby-hold-f0-outer')?.getAttribute('cx');
        const f1 = document.getElementById('chubby-hold-f1-outer')?.getAttribute('cx');
        return {
            layerActive: layer?.classList.contains('is-active'),
            retActive: ret?.classList.contains('is-active'),
            scrimOp: Number(scrim ? (scrim.style.opacity || getComputedStyle(scrim).opacity) : 0),
            pct,
            hasRings: f0 === '115.0' && f1 === '275.0',
        };
    });
    check(holdStart.layerActive && holdStart.retActive && holdStart.hasRings && holdStart.scrimOp > 0.1 && /CHUBBY · [1-9]\d*%/.test(holdStart.pct),
        `2-finger hold renders active contact rings, scrim, and charge HUD ("${holdStart.pct}")`);

    await mobPage.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await mobPage.waitForTimeout(400);
    await mobPage.evaluate(() => {
        window.dispatchEvent(new TouchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [], bubbles: true }));
    });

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
