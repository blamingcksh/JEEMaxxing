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
let decisionSorterCalls = 0;
let chapterScorerCalls = 0;
let planQuestionScorerCalls = 0;
let hydrogenCalls = 0;
let hydrogenAgentCalls = 0;
let hydrogenReceivedImageBytes = false;
let ocr38Calls = 0;
let ocr36Calls = 0;
let ocrCascadeTestActive = false;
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
        if (ocrCascadeTestActive && /Failed to load resource: the server responded with a status of 429/i.test(txt)) {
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

    if (url.includes('/v1beta/models?')) {
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                models: [
                    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
                    { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
                ],
            }),
        });
        return;
    }

    if (url.includes('gemini-3.8-flash:')) {
        ocr38Calls++;
        await route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":{"message":"rate limit"}}' });
        return;
    }

    if (url.includes('gemini-3.6-flash:')) {
        ocr36Calls++;
        const ocrItems = [
            {
                imageIndex: 0,
                extractedText: 'A convex lens of focal length $f = 20 ~ \\text{cm}$ forms a real image.',
                options: ['A) $10 ~ \\text{cm}$', 'B) $40 ~ \\text{cm}$'],
                correctAnswer: 'B',
                type: 'mcq',
                tags: ['Lens'],
                subject: 'physics',
                chapter: 'Ray Optics',
            },
            {
                imageIndex: 0,
                extractedText: 'Refractive index of glass is $\\mu = 1.5$. Find critical angle.',
                options: [],
                correctAnswer: '41.8',
                type: 'numeric',
                tags: ['TIR'],
                subject: 'physics',
                chapter: 'Ray Optics',
            },
        ];
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                candidates: [{ content: { parts: [{ text: JSON.stringify(ocrItems) }] } }],
            }),
        });
        return;
    }

    if (url.includes('/v1beta/decisions')) {
        decisionCalls++;
        let parsed = {};
        try { parsed = JSON.parse(postData); } catch (_) {}
        const input = String(parsed.input || '').toLowerCase();

        // Check if this is a scoring call (evidence q_*, plan chapters ch_*, plan questions pq_*, or generic sorter item_*)
        if (parsed.questions && (parsed.questions.q_0 || parsed.questions.ch_0 || parsed.questions.pq_0 || parsed.questions.item_0)) {
            if (parsed.questions.ch_0) chapterScorerCalls++;
            if (parsed.questions.pq_0) planQuestionScorerCalls++;
            if (parsed.questions.item_0) decisionSorterCalls++;
            const answers = {};
            for (const k of Object.keys(parsed.questions)) {
                const high = (k === 'q_0' || k === 'ch_0' || k === 'pq_0' || k === 'item_1');
                answers[k] = { type: 'score', score: high ? 3 : 2, choice: high ? 'Top priority' : 'Strong', confidence: 0.92 };
            }
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ answers }),
            });
            return;
        }

        const isWhy = input.includes('why');
        const isHighestUnsolved = input.includes('highest elo') && input.includes('havent practiced');
        const isStudyTagList = input.includes('show my study tags');
        const isPlan2h = input.includes('"plan next 2 hours"');
        const isStartPhysicsReply = input.includes('"yes start physics"');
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
            : isPlan2h
            ? {
                intent: { choice: 'plan', confidence: 0.96 },
                subject: { choice: 'any', confidence: 0.95 },
                chapter: { choice: 'any', confidence: 0.95 },
                metric: { choice: 'total_time', confidence: 0.9 },
                sort: { choice: 'desc', confidence: 0.9 },
                range: { choice: 'all', confidence: 0.95 },
                result_filter: { choice: 'any', confidence: 0.95 },
                tier_filter: { choice: 'any', confidence: 0.95 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                session_action: { choice: 'none', confidence: 0.95 },
                focus_goal: { choice: 'fix_weakest', confidence: 0.95 },
                target_subjects: { choice: 'all_three', confidence: 0.95 },
                needs_reasoning: { noul: 0.98 },
                refines_previous: { noul: 0.02 },
            }
            : isStartPhysicsReply
            ? {
                intent: { choice: 'find_questions', confidence: 0.9 },
                subject: { choice: 'physics', confidence: 0.95 },
                chapter: { choice: 'any', confidence: 0.9 },
                metric: { choice: 'total_time', confidence: 0.9 },
                sort: { choice: 'desc', confidence: 0.9 },
                range: { choice: 'all', confidence: 0.95 },
                result_filter: { choice: 'any', confidence: 0.95 },
                tier_filter: { choice: 'any', confidence: 0.95 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                session_action: { choice: 'start_physics', confidence: 0.96 },
                needs_reasoning: { noul: 0.02 },
                refines_previous: { noul: 0.05 },
            }
            : isHighestUnsolved
            ? {
                intent: { choice: 'find_questions', confidence: 0.96 },
                subject: { choice: 'physics', confidence: 0.96 },
                chapter: { choice: 'any', confidence: 0.92 },
                metric: { choice: 'qelo', confidence: 0.95 },
                sort: { choice: 'desc', confidence: 0.96 },
                range: { choice: 'all', confidence: 0.96 },
                result_filter: { choice: 'unsolved', confidence: 0.95 },
                tier_filter: { choice: 'any', confidence: 0.96 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                needs_reasoning: { noul: 0.02 },
                refines_previous: { noul: 0.02 },
            }
            : isStudyTagList
            ? {
                intent: { choice: 'study_tags_status', confidence: 0.95 },
                subject: { choice: 'any', confidence: 0.95 },
                chapter: { choice: 'any', confidence: 0.95 },
                metric: { choice: 'total_time', confidence: 0.9 },
                sort: { choice: 'desc', confidence: 0.9 },
                range: { choice: 'all', confidence: 0.95 },
                result_filter: { choice: 'any', confidence: 0.95 },
                tier_filter: { choice: 'any', confidence: 0.95 },
                mistake_tag: { choice: 'any', confidence: 0.95 },
                needs_reasoning: { noul: 0.02 },
                refines_previous: { noul: 0.02 },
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

        // Also map Rotational Mechanics if explicitly asked (or on why)
        if ((isWhy || input.includes('"show rotational mechanics questions"')) && parsed.questions?.chapter?.criteria) {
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

    if (url.includes('gemini-4-hydrogen:generateContent')) {
        hydrogenAgentCalls++;
        let parsedBody = {};
        try { parsedBody = JSON.parse(postData || '{}'); } catch (_) {}
        const contents = Array.isArray(parsedBody.contents) ? parsedBody.contents : [];
        for (const turn of contents) {
            for (const p of (turn?.parts || [])) {
                if (p && (p.inlineData || p.inline_data)) {
                    hydrogenReceivedImageBytes = true;
                }
            }
        }
        let lastTextUserIdx = -1;
        for (let i = contents.length - 1; i >= 0; i--) {
            const t = contents[i];
            if (t && t.role === 'user' && (t.parts || []).some(p => typeof p.text === 'string')) {
                lastTextUserIdx = i;
                break;
            }
        }
        const userText = lastTextUserIdx >= 0
            ? (contents[lastTextUserIdx].parts || []).map(p => p.text || '').join(' ').toLowerCase()
            : '';
        const funcResps = contents
            .slice(Math.max(0, lastTextUserIdx + 1))
            .filter(t => t && t.role === 'user')
            .flatMap(t => t.parts || [])
            .filter(p => p && p.functionResponse)
            .map(p => p.functionResponse);
        const lastResp = funcResps[funcResps.length - 1];

        let replyParts = [{ text: 'Agent turn complete.' }];
        if (userText.includes('decision sorter')) {
            if (!lastResp) {
                replyParts = [{
                    thoughtSignature: 'sig_dec_1',
                    functionCall: {
                        name: 'call_decision_sorter',
                        args: {
                            mode: 'score',
                            instruction: 'Rank chapters by priority',
                            items: [
                                { id: 'rot', label: 'Rotational Mechanics', summary: '1 wrong' },
                                { id: 'goc', label: 'GOC', summary: '2 wrong' },
                            ],
                            topK: 2,
                        },
                    },
                }];
            } else {
                const topLabel = lastResp.response?.result?.results?.[0]?.label || 'GOC';
                replyParts = [{ text: `Decision-1 prioritized **${topLabel}** first.` }];
            }
        } else if (userText.includes('ocr') && userText.includes('import')) {
            if (!lastResp) {
                replyParts = [{
                    thoughtSignature: 'sig_ocr_1',
                    functionCall: { name: 'ocr_question_images', args: { hint: 'Physics Ray Optics' } },
                }];
            } else if (lastResp.name === 'ocr_question_images') {
                const batchId = lastResp.response?.result?.batchId || '';
                replyParts = [{
                    thoughtSignature: 'sig_imp_1',
                    functionCall: { name: 'bulk_import_questions', args: { batchId, subject: 'physics', chapter: 'Ray Optics' } },
                }];
            } else {
                const cnt = lastResp.response?.result?.importedCount ?? 0;
                replyParts = [{ text: `Imported ${cnt} Ray Optics questions in one shot.` }];
            }
        } else if (userText.includes('console')) {
            if (!lastResp) {
                replyParts = [{
                    thoughtSignature: 'sig_con_1',
                    functionCall: {
                        name: 'run_app_console',
                        args: {
                            explanation: 'Update target JEE examDate to 2027-01-24.',
                            code: "AppState.examDate = '2027-01-24'; console.log('updated examDate'); return AppState.examDate;",
                        },
                    },
                }];
            } else {
                const approved = lastResp.response?.result?.approved !== false && lastResp.response?.result?.ok === true;
                replyParts = [{
                    text: approved
                        ? 'Console updated exam date to **2027-01-24**.'
                        : 'Console execution was denied by user.',
                }];
            }
        } else if (userText.includes('temporary') || userText.includes('mod')) {
            if (!lastResp) {
                replyParts = [{
                    thoughtSignature: 'sig_mod_1',
                    functionCall: {
                        name: 'create_temp_mod',
                        args: {
                            name: 'Neon Border',
                            description: 'Session-only cyan workbench border',
                            css: '#chubby-overlay .chubby-workbench { border-color: rgba(75, 226, 255, 0.9) !important; }',
                        },
                    },
                }];
            } else {
                replyParts = [{ text: 'Session mod **Neon Border** is active.' }];
            }
        }

        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                candidates: [{ content: { role: 'model', parts: replyParts } }],
            }),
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
        const isPlanSynth = String(postData || '').includes('PLAN FORMAT RULES:');
        if (isPlanSynth) {
            const ssePlan = 'data: ' + JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{
                            text: 'Here is a 120m plan aligned with your weak subjects.\n\n### PHYSICS — Rotational Mechanics (60m)\n- Review [jee-phys-rot-q1] calculation slips and clear unsolved items.\n\n### CHEMISTRY — GOC (60m)\n- Fix conceptual errors starting with [jee-chem-goc-q1].\n\nReady to start a session now or tweak anything?',
                        }],
                    },
                }],
            }) + '\n\n';
            await route.fulfill({ status: 200, contentType: 'text/event-stream', body: ssePlan });
            return;
        }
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
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 25000 });
    await page.waitForTimeout(450);

    console.log('── [2] Backtick Trigger, Idle Ferro Canvas & Escape Close ──');
    const defaultAgentMode = await page.evaluate(() => window.Chubby.getAgentMode());
    check(defaultAgentMode === 'agent', `Fresh boot defaults to Hydrogen-first Agent Mode (got "${defaultAgentMode}")`);
    await page.evaluate(() => window.Chubby.setAgentMode('classic'));

    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await page.waitForTimeout(260);
    const botVisible = await page.evaluate(() => {
        const canvas = document.getElementById('chubby-bot-canvas');
        const greet = document.getElementById('chubby-live-greeting');
        const askPane = document.getElementById('chubby-ask-pane');
        const r = canvas?.getBoundingClientRect();
        if (!canvas || !r || r.width < 100 || r.height < 100) return false;
        const ctx = canvas.getContext('2d');
        const px = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
        return px[3] > 0 && Boolean(greet && !greet.hidden && greet.textContent.trim().length > 8) && askPane?.getAttribute('data-stage-mode') === 'idle';
    });
    check(botVisible, 'Backtick opens Chubby in Idle mode with centered Ferro canvas and live greeting');
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-idle-desktop.png') });

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('chubby-overlay')?.hidden === true && !window.Chubby.isOpen(), null, { timeout: 3000 });
    const closedAfterEsc = await page.evaluate(() => document.getElementById('chubby-overlay')?.hidden === true);
    check(closedAfterEsc, 'Escape closes Chubby cleanly');

    console.log('── [3] Lane A Active Card Grid, Docked Ferro & Inline Toggle (0-API) ──');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });
    await page.fill('#chubby-input', 'show me questions of the chapter i spend the most time on');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-result:not(.is-synthesis)', { timeout: 12000 });
    await page.waitForTimeout(280);

    const exactState = await page.evaluate(() => {
        const headline = document.querySelector('.chubby-headline')?.textContent || '';
        const firstRowId = document.querySelector('.chubby-q-card')?.getAttribute('data-open-qid');
        const mood = document.getElementById('chubby-bot-canvas')?.getAttribute('data-mood');
        const lane = document.getElementById('chubby-overlay')?.getAttribute('data-lane');
        const stageMode = document.getElementById('chubby-ask-pane')?.getAttribute('data-stage-mode');
        const ferroRect = document.getElementById('chubby-bot-canvas')?.getBoundingClientRect();
        const askRect = document.getElementById('chubby-prompt-form')?.getBoundingClientRect();
        return {
            headline,
            firstRowId,
            mood,
            lane,
            stageMode,
            ferroDockedRight: Boolean(ferroRect && askRect && ferroRect.width <= 52 && ferroRect.left >= askRect.right),
        };
    });
    check(decisionCalls === 1, `Lane A called Decision-1 router once (calls=${decisionCalls})`);
    check(exactState.lane === 'exact' && exactState.stageMode === 'active' && exactState.ferroDockedRight,
        'Lane A morphs to Active mode with Ask bar at top and Ferro docked top-right beside it');
    check(exactState.headline.includes('Rotational Mechanics'), `Lane A resolves top-time chapter (got "${exactState.headline}")`);
    check(exactState.firstRowId === 'jee-phys-rot-q1', 'Slowest question jee-phys-rot-q1 listed first in card grid');
    check(exactState.mood === 'exact', 'Ferro switches to "exact" mood');

    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-exact-desktop.png') });

    // Click inline total ⇄ avg toggle and verify 0 extra API calls, then toggle back to 2-card Rotational Mechanics slice
    const callsBeforeChip = decisionCalls;
    await page.click('.chubby-inline-toggle[data-disambig-idx]');
    await page.waitForTimeout(150);
    check(decisionCalls === callsBeforeChip, 'Inline metric toggle recalculates locally with 0 extra API calls');
    await page.click('.chubby-inline-toggle[data-disambig-idx]');
    await page.waitForTimeout(150);

    console.log('── [3b] Universal Hold-to-Select -> OPTION Dock -> Intelligent Tag -> Void Schedule ──');
    const holdCardInfo = await page.evaluate(async () => {
        const cards = Array.from(document.querySelectorAll('.chubby-q-card[data-selectable-qid]'));
        const first = cards[0];
        const second = cards[1];
        if (!first || !second) return { ok: false };
        const cs = getComputedStyle(first);
        const r = first.getBoundingClientRect();
        // Verify contextmenu is suppressed during pointer hold
        first.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: r.left + 20, clientY: r.top + 20 }));
        const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        const ctxAllowed = first.dispatchEvent(ctxEv);
        await new Promise(res => setTimeout(res, 410));
        first.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1, clientX: r.left + 20, clientY: r.top + 20 }));
        second.click();
        return {
            ok: true,
            userSelect: cs.userSelect || cs.webkitUserSelect || '',
            ctxSuppressed: !ctxAllowed,
            dockVisible: document.getElementById('jmax-selection-dock')?.hidden === false,
            selCount: document.getElementById('jmax-sel-count')?.textContent || '',
        };
    });
    check(holdCardInfo.ok && holdCardInfo.ctxSuppressed && holdCardInfo.dockVisible && holdCardInfo.selCount.includes('2 SELECTED'),
        `Hold-to-select highlights cards, suppresses contextmenu, and opens OPTION dock (${holdCardInfo.selCount})`);

    await page.click('#jmax-sel-tags-btn');
    await page.waitForSelector('#jmax-tag-popover.is-open', { timeout: 3000 });
    await page.fill('#jmax-tag-name-input', 'complete by tomorrow');
    await page.waitForTimeout(80);
    const smartPrev = await page.textContent('#jmax-tag-smart-preview');
    check(smartPrev.includes('SCHEDULES'), `Tag popover shows live intelligent-date preview ("${smartPrev.trim()}")`);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-selection-desktop.png') });

    await page.click('.jmax-tag-pop-apply');
    await page.waitForTimeout(200);
    const afterTagConfirm = await page.evaluate(() => ({
        dockHidden: document.getElementById('jmax-selection-dock')?.hidden === true,
        popHidden: document.getElementById('jmax-tag-popover')?.hidden === true,
        selActive: window.SelectionBar ? window.SelectionBar.isActive() : null,
    }));
    check(afterTagConfirm.dockHidden && afterTagConfirm.popHidden && afterTagConfirm.selActive === false,
        'Confirming a Study Tag auto-deselects selected cards and closes dock');

    const tagPersist = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const chipText = document.querySelector('.chubby-q-card .jmax-stag-chip')?.textContent || '';
        const q2 = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q2');
        return {
            tagsCount: storage.AppState.studyTags.length,
            tagName: storage.AppState.studyTags[0]?.name || '',
            dueDate: storage.AppState.studyTags[0]?.dueDate || null,
            chipText,
            cortexUntouched: Array.isArray(q2?.tags) && q2.tags.length === 1 && q2.tags[0] === 'Angular Momentum',
        };
    });
    check(tagPersist.tagsCount === 1 && tagPersist.dueDate && tagPersist.chipText.length > 0 && tagPersist.cortexUntouched,
        `Study tag "${tagPersist.tagName}" (${tagPersist.dueDate}) renders on Chubby card without polluting Cortex q.tags`);

    // Verify TAGS Rail -> Tag List -> Tag Detail Card Grid
    await page.click('#chubby-tab-tags');
    await page.waitForSelector('.chubby-tag-bar', { timeout: 3000 });
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-tags-desktop.png') });
    await page.click('.chubby-tag-bar');
    await page.waitForSelector('#chubby-tag-back', { timeout: 3000 });
    const tagGridCount = await page.evaluate(() => document.querySelectorAll('#chubby-tags-pane .chubby-q-card').length);
    check(tagGridCount === 2, `TAGS Explorer opens Tag Detail Card Grid with both tagged questions (${tagGridCount})`);

    // Verify Void Schedule Calendar shows tomorrow's 0/2 post-creation count (even though q2 was historically solved!)
    await page.click('#chubby-open-schedule-btn');
    await page.waitForSelector('#void-schedule-overlay:not([hidden])', { timeout: 4000 });
    const schedState = await page.evaluate((dueDate) => {
        const cell = document.querySelector(`.vsched-cell[data-sched-date="${dueDate}"]`);
        if (cell) cell.click();
        return {
            ratio: cell?.querySelector('.vsched-ratio')?.textContent || '',
            inspSub: document.querySelector('.vsched-insp-sub')?.textContent || '',
            cards: document.querySelectorAll('#void-schedule-overlay .sched-q-card').length,
        };
    }, tagPersist.dueDate);
    check(schedState.ratio === '0/2' && schedState.cards === 2,
        `Void Schedule Calendar enforces post-creation completion (${schedState.ratio}) & renders 2 cards`);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chubby-schedule-desktop.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    // Reopen Chubby for Lane B Synthesis verification
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.click('#chubby-tab-ask');

    console.log('── [4] Lane B Hydrogen Synthesis, Shimmer & Validator ──');
    await page.fill('#chubby-input', 'why am I slow in Rotation?');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-result.is-synthesis', { timeout: 12000 });
    await page.waitForFunction(() => document.getElementById('chubby-toggle-evidence')?.textContent?.includes('sources'), null, { timeout: 12000 });

    const synthState = await page.evaluate(() => {
        const bodyEl = document.getElementById('chubby-synth-body');
        const body = bodyEl?.textContent || '';
        const h4Text = bodyEl?.querySelector('h4')?.textContent?.trim() || '';
        const olItems = bodyEl ? bodyEl.querySelectorAll('ol li').length : 0;
        const chips = Array.from(document.querySelectorAll('.chubby-cite-chip')).map(c => ({
            text: c.textContent.trim(),
            qid: c.getAttribute('data-open-qid') || '',
        }));
        const mood = document.getElementById('chubby-bot-canvas')?.getAttribute('data-mood');
        const lane = document.getElementById('chubby-overlay')?.getAttribute('data-lane');
        const barOp = getComputedStyle(document.getElementById('chubby-hydrogen-bar')).opacity;
        return { body, h4Text, olItems, chips, mood, lane, barOp };
    });
    check(hydrogenCalls === 1, 'Lane B called Gemini 4 Hydrogen stream once');
    check(synthState.h4Text === 'Focus Pattern' && synthState.olItems === 1 && !synthState.body.includes('###'),
        'Synthesis Markdown renders ### headings as <h4> and numbered lists as <ol>');
    check(!synthState.body.includes('Internal thought'), 'Internal Hydrogen thought parts are never leaked');
    check(!synthState.body.includes('jee-phys-fake-q999') && !synthState.body.includes('unverified ref removed'),
        'Validator stripped hallucinated [jee-phys-fake-q999] cleanly without ugly marker text');
    check(synthState.chips.some(c => c.qid === 'jee-phys-rot-q1' && !c.text.startsWith('jee-phys-')) &&
        synthState.chips.some(c => c.qid === 'jee-phys-rot-q2' && !c.text.startsWith('jee-phys-')),
        'Validator converted real [qid] references into human-readable clickable citation chips');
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
    const fbRes = await page.evaluate(async () => {
        const api = await import('./chubby-api.js');
        const keys = await import('./gemini-keys.js');
        try {
            const out = await api.streamHydrogenSynthesis('test-gemini-key-123', {
                contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
                generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } },
            });
            return { ok: true, out };
        } catch (err) {
            keys.resetFailedKeys();
            return { ok: false, code: err?.code || null, message: err?.message || '' };
        }
    });
    await page.waitForTimeout(50);
    hydrogenTestMode = null;
    check(hydrogenProbeCalls === 1 && fbRes.ok === false && fbRes.code === 'ALL_KEYS_FAILED',
        `Hydrogen 500 hits Hydrogen once (0 legacy downgrade) and fails cleanly with ALL_KEYS_FAILED (calls=${hydrogenProbeCalls}, code="${fbRes.code}")`);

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
    await page.click('#chubby-new-btn');
    await page.waitForTimeout(80);
    const lensVisible = await page.evaluate(() => document.getElementById('chubby-lenses-wrap')?.hidden === false);
    check(lensVisible, 'Pinned query renders under quiet pinned lenses on Idle Ask view');

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    console.log('── [5b] Chubby Custom Timed Blitz + Core Vault Parity + Practice History Tab ──');
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.click('#chubby-tab-ask');
    await page.fill('#chubby-input', 'show me questions of the chapter i spend the most time on');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-q-row', { timeout: 12000 });

    const callsBeforeBlitz = decisionCalls + hydrogenCalls;
    await page.fill('#chubby-input', 'pick 2 out of them and make me a 10 min blitz');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-blitz-preview', { timeout: 10000 });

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
            hudVisible: Boolean(hud && !hud.hidden && hud.textContent.includes('◈')),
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

    await page.waitForSelector('#chubby-overlay.is-open .chubby-autopsy-card', { timeout: 12000 });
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

    console.log('── [5b] Hey Chubby Quick-Bar Mini Modal & Wake Flow ──');
    const miniOpenRes = await page.evaluate(() => {
        const triggered = window.Chubby.simulateWakePhrase('Hey Chubby');
        const modal = document.getElementById('chubby-mini-modal');
        const card = document.getElementById('chubby-mini-card');
        const canvas = document.getElementById('chubby-mini-canvas');
        const cardRect = card?.getBoundingClientRect();
        const canvasRect = canvas?.getBoundingClientRect();
        const centered = Boolean(cardRect && canvasRect && Math.abs((canvasRect.left + canvasRect.width / 2) - (cardRect.left + cardRect.width / 2)) < 4);
        return {
            triggered,
            isMiniOpen: window.Chubby.isMiniOpen(),
            hasOpenClass: Boolean(modal?.classList.contains('is-open')),
            centered,
        };
    });
    check(miniOpenRes.triggered && miniOpenRes.isMiniOpen && miniOpenRes.hasOpenClass && miniOpenRes.centered,
        'Hey Chubby opens sharp Obsidian quick-bar mini modal with centered Ferro');

    await page.fill('#chubby-mini-input', 'show slowest physics questions');
    await page.click('#chubby-mini-ask-btn');
    await page.waitForFunction(() => {
        const el = document.getElementById('chubby-mini-reply');
        return el && !el.hidden && el.textContent.trim().length > 0;
    }, null, { timeout: 12000 });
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
    }, null, { timeout: 12000 });
    check(await page.evaluate(() => window.Chubby.isMiniOpen()), 'One-shot wake phrase runs command inside mini modal');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(await page.evaluate(() => !window.Chubby.isMiniOpen()), 'Escape closes mini modal cleanly');

    console.log('── [5c] Locked Cards, KaTeX Hydration, Study Tag Discovery & Sleek Blitz Deck ──');
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const q2 = storage.AppState.questionBank.find(x => x.id === 'jee-phys-rot-q2');
        if (q2) q2.extractedText = 'Conservation of angular momentum with $\\frac{1}{2} I \\omega^2$ kinetic energy.';
        if (!storage.AppState.questionBank.some(x => x.id === '7e1d7fcc-a010-48de-b05e-483b441dd2c3')) {
            storage.AppState.questionBank.push({
                id: '7e1d7fcc-a010-48de-b05e-483b441dd2c3',
                subject: 'physics',
                chapter: 'Electrostatics',
                type: 'mcq',
                status: 'unsolved',
                qElo: 2050,
                extractedText: 'Secret unsolved question text should stay redacted.',
            });
        }
    });
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.click('#chubby-tab-ask');

    // 1. Locked card hides UUID + removes duplicate "unsolved UNSOLVED" + shows 2050 ELO
    await page.fill('#chubby-input', 'highest elo questions of physics i havent practiced');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('#chubby-result-slot .chubby-q-card[data-open-qid="7e1d7fcc-a010-48de-b05e-483b441dd2c3"]', { timeout: 12000 });
    const lockedCardCheck = await page.evaluate(() => {
        const card = document.querySelector('#chubby-result-slot .chubby-q-card[data-open-qid="7e1d7fcc-a010-48de-b05e-483b441dd2c3"]');
        const title = card?.querySelector('.chubby-q-card-title')?.textContent?.trim() || '';
        const footLeft = card?.querySelector('.chubby-q-card-foot > span:first-child')?.textContent?.trim() || '';
        const footMetric = card?.querySelector('.chubby-q-time')?.textContent?.trim() || '';
        return { title, footLeft, footMetric, text: card?.textContent || '' };
    });
    check(
        lockedCardCheck.title.startsWith('Locked · Question #')
        && !lockedCardCheck.text.includes('7e1d7fcc')
        && !lockedCardCheck.text.includes('Secret unsolved')
        && lockedCardCheck.footLeft === 'UNSOLVED'
        && lockedCardCheck.footMetric === '2050 ELO',
        `Locked unsolved card renders "${lockedCardCheck.title}" without UUID or duplicate badge (${lockedCardCheck.footLeft}, ${lockedCardCheck.footMetric})`
    );

    // 2. Solved card hydrates KaTeX cleanly in grid
    await page.fill('#chubby-input', 'show rotational mechanics questions');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('#chubby-result-slot .chubby-q-card[data-open-qid="jee-phys-rot-q2"]', { timeout: 12000 });
    await page.waitForTimeout(100);
    const cardKatexCount = await page.evaluate(() =>
        document.querySelectorAll('#chubby-result-slot .chubby-q-card[data-open-qid="jee-phys-rot-q2"] .chubby-q-card-title .katex').length
    );
    check(cardKatexCount >= 1, `KaTeX renders inside solved Chubby card preview (.katex count=${cardKatexCount})`);

    // 3. "show my study tags" lists tags and drills on click
    await page.fill('#chubby-input', 'show my study tags');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('#chubby-result-slot .chubby-hb-tag-btn', { timeout: 12000 });
    const tagListOk = await page.evaluate(() => document.querySelector('#chubby-result-slot .chubby-hb-tag-btn')?.textContent?.includes('Complete by'));
    check(tagListOk, '"show my study tags" lists user Study Tags');
    await page.click('#chubby-result-slot .chubby-hb-tag-btn');
    await page.waitForSelector('#chubby-result-slot .chubby-q-card', { timeout: 12000 });

    // 4. Sleek Blitz deck controls: stepper, shuffle, custom minutes input without losing focus
    await page.fill('#chubby-input', 'blitz 3 physics questions');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-blitz-bar', { timeout: 12000 });
    await page.click('[data-blitz-count-step="-1"]');
    await page.waitForTimeout(80);
    await page.fill('#chubby-blitz-mins-input', '12');
    await page.waitForTimeout(80);
    const blitzDeckCheck = await page.evaluate(() => ({
        items: document.querySelectorAll('.chubby-blitz-item').length,
        headMeta: document.querySelector('.chubby-blitz-preview .chubby-head-meta')?.textContent || '',
        hasShuffle: Boolean(document.getElementById('chubby-blitz-shuffle-btn')),
        hasStepper: Boolean(document.getElementById('chubby-blitz-count-input')),
        minsStillFocused: document.activeElement?.id === 'chubby-blitz-mins-input',
    }));
    check(
        blitzDeckCheck.items === 2 && blitzDeckCheck.headMeta.includes('12:00')
        && blitzDeckCheck.hasShuffle && blitzDeckCheck.hasStepper && blitzDeckCheck.minsStillFocused,
        `Sleek Blitz deck updates count=${blitzDeckCheck.items}, live mins=12:00 without blurring input`
    );

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // 5. Upload showPreviewModal hydrates KaTeX even with imageDataUrl + truncation
    const uploadPrevCheck = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        storage.AppState.extractedItems = [{
            type: 'mcq',
            extractedText: 'Compute the integral $\\int_0^1 x^2 dx + \\frac{a}{b}$ for a uniform rod of length $L$ where ' + 'word '.repeat(25) + '$x=1$.',
            imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
            options: ['$\\frac{1}{3}$', '$\\frac{1}{2}$'],
            correctAnswer: 'A',
        }];
        window.showPreviewModal();
        await new Promise(r => setTimeout(r, 80));
        const list = document.getElementById('extracted-questions-list');
        const katexCount = list ? list.querySelectorAll('.katex').length : 0;
        const ok = katexCount >= 2;
        window.forceHideModal?.('preview-modal');
        return { katexCount, ok };
    });
    check(uploadPrevCheck.ok, `Upload showPreviewModal hydrates KaTeX cleanly with math-safe truncation (.katex=${uploadPrevCheck.katexCount})`);

    console.log('── [5d] Structured Per-Subject Plan, Decision-1 Scorers & Follow-up Session Launch ──');
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        if (!storage.AppState.questionBank.some(x => x.id === 'jee-phys-dummy-q1')) {
            storage.AppState.questionBank.push({
                id: 'jee-phys-dummy-q1',
                subject: 'physics',
                chapter: 'Dummy',
                status: 'wrong',
                qElo: 2200,
                errorReason: 'calculation',
                timeTaken: 999,
            });
        }
    });
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    await page.click('#chubby-tab-ask');
    await page.fill('#chubby-input', 'Plan next 2 hours');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-plan-grid .chubby-subj-card', { timeout: 15000 });

    const planUi = await page.evaluate(() => ({
        cards: document.querySelectorAll('.chubby-plan-grid .chubby-subj-card').length,
        hasHandoff: (document.querySelector('.chubby-plan-handoff')?.textContent || '').includes('Ready to start a session'),
        hasPhysLaunch: Boolean(document.querySelector('[data-plan-launch-subject="physics"]')),
        hasDummyChap: Array.from(document.querySelectorAll('.chubby-subj-chap')).some(el => el.textContent.trim().toLowerCase() === 'dummy'),
        hasSessionTabs: document.querySelectorAll('[data-plan-grid-subj]').length >= 2,
    }));
    check(
        chapterScorerCalls >= 1 && planQuestionScorerCalls >= 1 && planUi.cards >= 2 && planUi.hasHandoff && planUi.hasPhysLaunch && !planUi.hasDummyChap && planUi.hasSessionTabs,
        `Plan uses Decision-1 scorers (ch=${chapterScorerCalls}, q=${planQuestionScorerCalls}), renders ${planUi.cards} subject cards, skips Dummy, asks to start session`
    );

    await page.fill('#chubby-input', 'yes start physics');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-blitz-preview', { timeout: 10000 });
    const planLaunch = await page.evaluate(() => ({
        title: document.querySelector('.chubby-blitz-preview .chubby-headline')?.textContent || '',
        cta: document.getElementById('chubby-start-blitz-btn')?.textContent || '',
    }));
    check(planLaunch.title.includes('Session') && planLaunch.cta.includes('Session'),
        `Follow-up "yes start physics" launches Session Preview ("${planLaunch.title}")`);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    console.log('── [8] Hydrogen Agentic Brain: Decision-1 Sorter, OCR Hierarchy + Bulk Import, Gated Console & Temp Mods ──');
    await page.evaluate(() => window.Chubby.setAgentMode('agent'));
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 8000 });

    // 8a. Hydrogen invokes Decision-1 sorter tool on its own
    await page.fill('#chubby-input', 'use decision sorter to rank my chapters');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-action-card', { timeout: 12000 });
    const sorterUi = await page.evaluate(() => ({
        text: document.querySelector('.chubby-action-card .chubby-synth-body')?.textContent || '',
        trace: Array.from(document.querySelectorAll('.chubby-trace-chip')).map(e => e.textContent.trim()),
    }));
    check(
        decisionSorterCalls >= 1 && sorterUi.text.includes('GOC') && sorterUi.trace.includes('DECISION-1'),
        `Agent called Decision-1 sorter tool and rendered trace chip (${sorterUi.trace.join(', ')})`
    );

    // 8b. Attach photo -> Hydrogen calls ocr_question_images (3.8 Flash 429 -> 3.6 Flash 200) -> bulk_import_questions (1-shot permission card -> Approve -> Undo)
    ocrCascadeTestActive = true;
    await page.evaluate(() => {
        window.Chubby.attachImagesForTest([{
            name: 'optics_sheet.png',
            mimeType: 'image/png',
            dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            sizeKb: 4,
        }]);
    });
    const hasAttachChip = await page.locator('.chubby-attach-chip').count();
    await page.fill('#chubby-input', 'ocr and import into physics Ray Optics');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-perm-card[data-perm-kind="bulk_import_questions"]', { timeout: 12000 });
    ocrCascadeTestActive = false;

    const permBatchInfo = await page.evaluate(() => ({
        badge: document.querySelector('.chubby-perm-badge')?.textContent?.trim() || '',
        preview: document.querySelector('.chubby-code-preview')?.textContent || '',
    }));
    check(
        ocr38Calls === 1 && ocr36Calls === 1 && !hydrogenReceivedImageBytes && permBatchInfo.badge === 'BULK IMPORT' && permBatchInfo.preview.includes('convex lens'),
        `OCR cascaded 3.8 Flash (429) -> 3.6 Flash (200) with zero image bytes to Hydrogen, paused on BULK IMPORT card`
    );

    await page.click('[data-perm-approve="1"]');
    await page.waitForSelector('.chubby-action-card .chubby-undo-bar', { timeout: 12000 });
    const postBulk = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const rayQs = storage.AppState.questionBank.filter(q => q.chapter === 'Ray Optics');
        return {
            rayCount: rayQs.length,
            agentText: document.querySelector('.chubby-action-card .chubby-synth-body')?.textContent || '',
        };
    });
    check(
        postBulk.rayCount === 2 && postBulk.agentText.includes('Imported 2'),
        `Bulk import committed ${postBulk.rayCount} Ray Optics questions in one shot`
    );

    await page.click('.chubby-action-card [data-action-undo]');
    await page.waitForTimeout(200);
    const afterBulkUndo = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        return storage.AppState.questionBank.filter(q => q.chapter === 'Ray Optics').length;
    });
    check(afterBulkUndo === 0, '1-click Undo cleanly removed bulk-imported questions');

    // 8c. Gated App Console: Deny first, then Approve & Undo
    await page.fill('#chubby-input', 'run console to update exam date');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-perm-card[data-perm-kind="run_app_console"]', { timeout: 12000 });
    await page.click('[data-perm-deny="1"]');
    await page.waitForSelector('.chubby-action-card', { timeout: 12000 });
    const deniedText = await page.evaluate(() => document.querySelector('.chubby-action-card .chubby-synth-body')?.textContent || '');
    check(deniedText.includes('denied'), `Console execution respects Deny ("${deniedText.trim()}")`);

    await page.fill('#chubby-input', 'run console to update exam date');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-perm-card[data-perm-kind="run_app_console"]', { timeout: 12000 });
    await page.click('[data-perm-approve="1"]');
    await page.waitForSelector('.chubby-action-card .chubby-undo-bar', { timeout: 12000 });
    const consoleApplied = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        return storage.AppState.examDate;
    });
    check(consoleApplied === '2027-01-24', `Approved console snippet updated AppState.examDate to ${consoleApplied}`);
    await page.click('.chubby-action-card [data-action-undo]');
    await page.waitForTimeout(150);

    // 8d. Auto-Drive Session Mod (1 API call, zero prompt) -> survives Chubby close/reopen -> MODS pill opens list
    const agentCallsBeforeMod = hydrogenAgentCalls;
    await page.fill('#chubby-input', 'apply a temporary neon border mod');
    await page.click('#chubby-ask-btn');
    await page.waitForSelector('.chubby-action-card [data-mod-pin]', { timeout: 12000 });
    const modLive = await page.evaluate(() => ({
        agentCallsDelta: 0,
        styleCount: document.querySelectorAll('style[data-chubby-mod-id]').length,
        pillHidden: document.getElementById('chubby-mods-pill')?.hidden,
        pillText: document.getElementById('chubby-mods-pill')?.textContent?.trim() || '',
    }));
    const agentCallsDelta = hydrogenAgentCalls - agentCallsBeforeMod;
    check(
        agentCallsDelta === 1 && modLive.styleCount === 1 && modLive.pillHidden === false && modLive.pillText.includes('1'),
        `Session mod auto-applied in 1 Hydrogen call with zero permission card and revealed "${modLive.pillText}"`
    );

    // Close Chubby with Escape, verify mod stays live, reopen Chubby, verify mod is STILL live
    await page.keyboard.press('Escape');
    await page.waitForTimeout(260);
    const modWhileClosed = await page.evaluate(() => ({
        isOpen: window.Chubby.isOpen(),
        styleCount: document.querySelectorAll('style[data-chubby-mod-id]').length,
        modsCount: window.Chubby.getTempMods().filter(m => m.enabled).length,
    }));
    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    const modAfterReopen = await page.evaluate(() => ({
        styleCount: document.querySelectorAll('style[data-chubby-mod-id]').length,
        modsCount: window.Chubby.getTempMods().filter(m => m.enabled).length,
    }));
    check(
        !modWhileClosed.isOpen && modWhileClosed.styleCount === 1 && modWhileClosed.modsCount === 1 &&
        modAfterReopen.styleCount === 1 && modAfterReopen.modsCount === 1,
        'Session mod stays active after closing and reopening Chubby'
    );

    // Clicking MODS pill opens MODS tab without deleting the mod
    await page.click('#chubby-mods-pill');
    await page.waitForSelector('#chubby-mods-pane .chubby-mod-card', { timeout: 5000 });
    const pillOpenedList = await page.evaluate(() => ({
        paneVisible: document.getElementById('chubby-mods-pane')?.hidden === false,
        cards: document.querySelectorAll('#chubby-mods-pane .chubby-mod-card').length,
        styles: document.querySelectorAll('style[data-chubby-mod-id]').length,
    }));
    check(pillOpenedList.paneVisible && pillOpenedList.cards === 1 && pillOpenedList.styles === 1,
        'Clicking MODS pill opens MODS tab without deleting active session mod');

    // 8e. Pin Mod from MODS list, Pause/Enable & Safe Mode (?safemode=1 recovery)
    await page.click('#chubby-mods-pane [data-mod-pin]');
    await page.waitForTimeout(150);
    const pinnedUi = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const stored = await storage.idbGet('chubby_pinned_mods');
        const card = document.querySelector('#chubby-mods-pane .chubby-mod-card');
        return {
            hasPinnedBadge: Boolean(card?.querySelector('.chubby-mod-badge.is-pinned')),
            storedLen: Array.isArray(stored) ? stored.length : 0,
            styleCount: document.querySelectorAll('style[data-chubby-mod-id]').length,
        };
    });
    check(pinnedUi.hasPinnedBadge && pinnedUi.storedLen === 1 && pinnedUi.styleCount === 1,
        'Pin across reloads persists mod to IDB and displays PINNED card in MODS tab');

    // Pause -> Enable -> Safe Mode ON -> Safe Mode OFF
    await page.click('#chubby-mods-pane [data-mod-toggle]');
    await page.waitForTimeout(100);
    const pausedStyles = await page.evaluate(() => document.querySelectorAll('style[data-chubby-mod-id]').length);
    await page.click('#chubby-mods-pane [data-mod-toggle]');
    await page.waitForTimeout(100);
    const resumedStyles = await page.evaluate(() => document.querySelectorAll('style[data-chubby-mod-id]').length);
    check(pausedStyles === 0 && resumedStyles === 1, 'MODS list Pause/Enable toggles live <style> cleanly');

    await page.click('#chubby-safemode-toggle');
    await page.waitForSelector('.chubby-safemode-banner', { timeout: 3000 });
    const safeModeCheck = await page.evaluate(() => ({
        styles: document.querySelectorAll('style[data-chubby-mod-id]').length,
        toggleDisabled: Boolean(document.querySelector('#chubby-mods-pane [data-mod-toggle]')?.disabled),
        pillText: document.getElementById('chubby-mods-pill')?.textContent?.trim() || '',
    }));
    check(safeModeCheck.styles === 0 && safeModeCheck.toggleDisabled && safeModeCheck.pillText === 'SAFE MODE',
        'Manual Safe Mode ON pauses all mods, disables enable button, and displays SAFE MODE pill');
    await page.click('#chubby-safemode-toggle');
    await page.waitForTimeout(100);
    await page.click('#chubby-mods-pane [data-mod-toggle]');
    await page.waitForTimeout(100);

    // Reload with ?safemode=1 and verify pinned mod does NOT execute on boot, then delete it
    await page.goto(`${BASE}?safemode=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 25000 });
    await page.waitForTimeout(300);
    const urlSafeBoot = await page.evaluate(() => ({
        isSafe: window.Chubby.isModSafeMode(),
        styles: document.querySelectorAll('style[data-chubby-mod-id]').length,
        mods: window.Chubby.getTempMods().map(m => ({ name: m.name, pinned: m.pinned, enabled: m.enabled })),
    }));
    check(
        urlSafeBoot.isSafe === true && urlSafeBoot.styles === 0 && urlSafeBoot.mods.length === 1 && urlSafeBoot.mods[0].pinned && !urlSafeBoot.mods[0].enabled,
        '?safemode=1 boot loads pinned mod in paused state without executing CSS/JS'
    );

    await page.keyboard.press('Backquote');
    await page.waitForSelector('#chubby-overlay.is-open', { timeout: 5000 });
    const domInspectCheck = await page.evaluate(async () => {
        const agent = await import('./chubby-agent.js');
        return agent.inspectDom({ selector: '#chubby-overlay .chubby-workbench', depth: 1, includeComputed: true });
    });
    check(
        domInspectCheck.ok &&
        domInspectCheck.matchedCount === 1 &&
        domInspectCheck.nodes[0].classes.includes('chubby-workbench') &&
        Boolean(domInspectCheck.nodes[0].computed?.display) &&
        !JSON.stringify(domInspectCheck).includes('Secret unsolved'),
        'inspectDom returns exact live DOM classes, rect, and computed styles without leaking unsolved text'
    );
    await page.click('#chubby-tab-mods');
    await page.waitForSelector('[data-mod-del]', { timeout: 3000 });
    await page.click('[data-mod-del]');
    await page.waitForTimeout(150);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 25000 });
    await page.waitForTimeout(250);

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

    // Flatline wipe clears chubby_history, chubby_practices, and study_tags from IDB and memory
    const postWipe = await page.evaluate(async () => {
        const storage = await import('./storage.js');
        await storage.wipeAllAppData();
        const idbVal = await storage.idbGet('chubby_history');
        const idbPr = await storage.idbGet('chubby_practices');
        const idbTags = await storage.idbGet('study_tags');
        const memHist = await window.Chubby.getHistory();
        return { idbVal, idbPr, idbTags, memLen: memHist.length, memPrLen: storage.AppState.chubbyPractices.length, memTagsLen: storage.AppState.studyTags.length };
    });
    check(postWipe.idbVal === null && postWipe.idbPr === null && postWipe.idbTags === null && postWipe.memLen === 0 && postWipe.memPrLen === 0 && postWipe.memTagsLen === 0,
        'Flatline wipeAllAppData() erases chubby_history, chubby_practices, and study_tags from IDB and memory');

    console.log('── [7] Mobile 2-Finger Hold Feedback & Coarse-Pointer Layout (390×844) ──');
    await context.close();
    const mobContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
    });
    const mobPage = await mobContext.newPage();
    mobPage.on('pageerror', (e) => errors.push('mobile pageerror: ' + String(e)));
    await mobPage.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mobPage.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 30000 });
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

    await mobPage.waitForFunction(() => {
        const ov = document.getElementById('chubby-overlay');
        return Boolean(ov && !ov.hidden && ov.classList.contains('is-open'));
    }, null, { timeout: 8000 });
    await mobPage.waitForTimeout(350);
    await mobPage.evaluate(() => {
        window.dispatchEvent(new TouchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [], bubbles: true }));
    });

    const mobChecks = await mobPage.evaluate(() => {
        const ov = document.getElementById('chubby-overlay');
        const cs = getComputedStyle(ov);
        const scrollOverflow = document.documentElement.scrollWidth > window.innerWidth;
        const askRect = document.getElementById('chubby-ask-btn')?.getBoundingClientRect();
        const navRect = document.querySelector('.chubby-rail-top')?.getBoundingClientRect();
        const footRect = document.querySelector('.chubby-rail-foot')?.getBoundingClientRect();
        const railNoOverlap = Boolean(navRect && footRect && navRect.bottom <= footRect.top + 1);
        return {
            backdrop: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
            scrollOverflow,
            askInBounds: Boolean(askRect && askRect.right <= window.innerWidth),
            railNoOverlap,
        };
    });
    check(mobChecks.backdrop === 'none', `Coarse pointer disables backdrop-filter (got "${mobChecks.backdrop}")`);
    check(!mobChecks.scrollOverflow && mobChecks.askInBounds && mobChecks.railNoOverlap,
        'Mobile 390×844 layout has zero horizontal overflow and zero header rail overlap');
    await mobPage.screenshot({ path: path.join(SHOT_DIR, 'chubby-mobile.png') });
    await mobContext.close();

    check(errors.length === 0, `Zero console/page errors (${errors.join('; ')})`);
} finally {
    await browser.close();
    server.close();
}

console.log(`\nVerify summary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
