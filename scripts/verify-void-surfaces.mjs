// End-to-end Playwright visual & functional QA for the remade Void Question Bank & Error Matrix
// Run: node scripts/verify-void-surfaces.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(ROOT, '.qa-shots');
if (!fs.existsSync(SHOTS_DIR)) fs.mkdirSync(SHOTS_DIR, { recursive: true });

let passed = 0;
let failed = 0;
function check(cond, msg) {
    if (cond) {
        passed++;
        console.log('  ✓', msg);
    } else {
        failed++;
        console.error('  ✗ FAIL:', msg);
    }
}

const PORT = 8839;
const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
    '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
    '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg',
};

const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
        let p = decodeURIComponent((req.url || '/').split('?')[0]);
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

await page.addInitScript(() => {
    try { localStorage.setItem('jeemax_boot_seq_date', new Date().toLocaleDateString('en-CA')); } catch {}
    try { localStorage.setItem('jeemax_nightguard_v1', JSON.stringify({ dismissed: true })); } catch {}
});

function rectsOverlap(a, b) {
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return ox > 1 && oy > 1;
}

try {
    console.log('── [1] Boot & Seed Realistic Question Bank + Error Matrix ──');
    await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.AppState && window.openChapterDetail && window.openErrorMatrix), { timeout: 12000 });
    await page.waitForTimeout(450);

    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const now = Date.now();
        const iso = (d) => new Date(now + d * 86400000).toISOString();

        storage.AppState.chapters.physics = ['Rotational Mechanics', 'Electrostatics'];
        storage.AppState.chapters.chemistry = ['Chemical Bonding'];
        storage.AppState.chapters.maths = ['Definite Integration'];

        const svgPlate = (lbl) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="180" viewBox="0 0 380 180"><rect width="100%" height="100%" fill="#060911"/><rect x="12" y="12" width="356" height="156" fill="none" stroke="#4be2ff" stroke-opacity="0.35"/><text x="190" y="96" font-family="monospace" font-size="14" text-anchor="middle" fill="#e6f4ff">${lbl}</text></svg>`
        );

        storage.AppState.questionBank = [
            // Question Bank — Rotational Mechanics (6 mixed questions)
            {
                id: 'qb_rot_1', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'mcq', options: ['MR^2/2', 'MR^2', '2MR^2/5', 'ML^2/12'], correctAnswer: 'A',
                status: 'solved', firstAttemptResult: 'correct', timeTaken: 78, qElo: 1450, qEloSource: 'gem-stamped',
                extractedText: 'Find the moment of inertia of a uniform solid disc of mass $M$ and radius $R$ about its symmetry axis.',
                tags: ['inertia', 'disc'],
            },
            {
                id: 'qb_rot_2', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'numeric', correctAnswer: '4', status: 'solved', firstAttemptResult: 'correct', timeTaken: 142, qElo: 1920, qEloSource: 'gem-stamped',
                extractedText: 'A solid sphere rolls without slipping down an inclined plane of angle $30^\\circ$. Find the ratio of translational to rotational kinetic energy times $8/5$.',
                tags: ['rolling', 'energy'],
            },
            {
                id: 'qb_rot_3', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'mcq', options: ['1', '2', '3', '4'], correctAnswer: 'B',
                status: 'unsolved', qElo: 1840, qEloSource: 'gem-stamped',
                extractedText: 'A rod of length $L$ hinged at one end is released from horizontal position. Find its angular velocity when vertical.',
                tags: ['hinge', 'conservation'],
            },
            {
                id: 'qb_rot_4', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'mcq', options: ['A', 'B', 'C', 'D'], correctAnswer: 'C',
                status: 'wrong', firstAttemptResult: 'incorrect', errorReason: 'conceptual', timeTaken: 165,
                qElo: 1960, qEloSource: 'gem-stamped',
                extractedText: 'Instantaneous axis of rotation for a spool pulled horizontally by a string wound around inner radius $r$.',
                takeaway: 'Check torque sign about contact point before assuming slip direction',
                tags: ['iaor', 'torque'],
                nextReviewAt: iso(-2), createdAt: iso(-9), currentInterval: 1, easeFactor: 1.9, stability: 1.2,
                historyLogs: [{ result: 'incorrect', timestamp: iso(-3), autonomy: 'with_hint', frictionTypes: ['conceptual'], timeSpentMins: 3, newEaseFactor: 1.9 }],
            },
            {
                id: 'qb_rot_5', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'numeric', correctAnswer: '12', status: 'error', firstAttemptResult: 'incorrect', errorReason: 'calculation', timeTaken: 210,
                qElo: 1680, qEloSource: 'gem-stamped',
                imageDataUrl: svgPlate('ANGULAR MOMENTUM IMPULSE // PLATE 05'),
                extractedText: 'Impulse applied eccentrically to a free uniform rod on a smooth horizontal table.',
                takeaway: 'Missed factor of 1/12 in I_cm about center when solving angular impulse',
                tags: ['impulse', 'rod'],
                nextReviewAt: iso(-4), createdAt: iso(-12), currentInterval: 2, easeFactor: 1.75, stability: 0.9,
                historyLogs: [
                    { result: 'incorrect', timestamp: iso(-6), autonomy: 'with_solution', frictionTypes: ['calculation'], timeSpentMins: 4, newEaseFactor: 1.85 },
                    { result: 'incorrect', timestamp: iso(-4), autonomy: 'independent', frictionTypes: ['calculation'], timeSpentMins: 3, newEaseFactor: 1.75 },
                ],
            },
            {
                id: 'qb_rot_6', subject: 'physics', chapter: 'Rotational Mechanics',
                type: 'mcq', options: ['P', 'Q', 'R', 'S'], correctAnswer: 'D',
                status: 'unsolved', qElo: 2150, qEloSource: 'gem-stamped',
                imageDataUrl: svgPlate('CONICAL PENDULUM PRECESSION // PLATE 06'),
                extractedText: 'Precession rate of a spinning gyroscope tilted at $\\theta$ under gravity.',
                tags: ['gyroscope', 'precession'],
            },

            // Additional Error Matrix items across Physics, Chemistry, Maths (all 4 SRS buckets)
            {
                id: 'vm_phy_soon', subject: 'physics', chapter: 'Electrostatics',
                type: 'mcq', options: ['E/2', 'E', '2E', '0'], correctAnswer: 'A',
                status: 'wrong', errorReason: 'misread', qElo: 1520, qEloSource: 'gem-stamped',
                extractedText: 'Electric field just outside a conducting shell with cavity charge $q$.',
                takeaway: 'Read "non-conducting" vs "conducting" shell constraint carefully',
                tags: ['gauss', 'cavity'],
                nextReviewAt: iso(2), createdAt: iso(-6), currentInterval: 4, easeFactor: 2.3, stability: 5.5,
                historyLogs: [{ result: 'correct', timestamp: iso(-2), autonomy: 'independent', frictionTypes: ['misread'], timeSpentMins: 2, newEaseFactor: 2.3 }],
            },
            {
                id: 'vm_phy_sched', subject: 'physics', chapter: 'Electrostatics',
                type: 'numeric', correctAnswer: '6', status: 'solved', errorReason: 'conceptual', qElo: 1740, qEloSource: 'gem-stamped',
                extractedText: 'Work done by battery while inserting dielectric slab at constant potential.',
                takeaway: 'Account for U_final - U_initial + heat dissipated; W_batt = \\Delta Q \\cdot V',
                tags: ['capacitor', 'dielectric'],
                nextReviewAt: iso(9), createdAt: iso(-15), currentInterval: 10, easeFactor: 2.55, stability: 12,
                historyLogs: [{ result: 'correct', timestamp: iso(-1), autonomy: 'independent', frictionTypes: [], timeSpentMins: 2, newEaseFactor: 2.55 }],
            },
            {
                id: 'vm_phy_mast', subject: 'physics', chapter: 'Electrostatics',
                type: 'mcq', options: ['1', '2', '3', '4'], correctAnswer: 'B',
                status: 'solved', errorReason: 'calculation', qElo: 1380, qEloSource: 'gem-stamped', isMastered: true,
                extractedText: 'Equivalent capacitance of symmetric Wheatstone bridge capacitor network.',
                takeaway: 'Verify bridge balance C1/C2 = C3/C4 before eliminating central branch',
                tags: ['symmetry', 'bridge'],
                nextReviewAt: iso(35), createdAt: iso(-40), currentInterval: 35, easeFactor: 2.8, stability: 45,
                historyLogs: [{ result: 'correct', timestamp: iso(-2), autonomy: 'independent', frictionTypes: [], timeSpentMins: 1, newEaseFactor: 2.8 }],
            },
            {
                id: 'vm_chem_due', subject: 'chemistry', chapter: 'Chemical Bonding',
                type: 'mcq', options: ['sp2', 'sp3', 'sp3d', 'dsp2'], correctAnswer: 'C',
                status: 'error', errorReason: 'conceptual', qElo: 1410, qEloSource: 'gem-stamped',
                extractedText: 'Hybridization and lone-pair geometry of XeF4 and I3-.',
                takeaway: 'Place lone pairs on equatorial sites in sp3d trigonal bipyramidal',
                tags: ['vsepr', 'hybridization'],
                nextReviewAt: iso(-1), createdAt: iso(-5), currentInterval: 1, easeFactor: 2.0, stability: 1.4,
                historyLogs: [{ result: 'incorrect', timestamp: iso(-2), autonomy: 'independent', frictionTypes: ['conceptual'], timeSpentMins: 1, newEaseFactor: 2.0 }],
            },
            {
                id: 'vm_math_due', subject: 'maths', chapter: 'Definite Integration',
                type: 'numeric', correctAnswer: '0.5', status: 'error', errorReason: 'calculation', qElo: 1890, qEloSource: 'gem-stamped',
                extractedText: 'Evaluate $\\int_0^{\\pi/2} \\frac{\\sin^4 x}{\\sin^4 x + \\cos^4 x}\\,dx$.',
                takeaway: 'Apply King property f(a+b-x) and divide by 2 at end — forgot the 1/2 factor',
                tags: ['king-rule', 'definite'],
                nextReviewAt: iso(-3), createdAt: iso(-10), currentInterval: 1, easeFactor: 1.8, stability: 1.0,
                historyLogs: [{ result: 'incorrect', timestamp: iso(-4), autonomy: 'with_hint', frictionTypes: ['calculation'], timeSpentMins: 3, newEaseFactor: 1.8 }],
            },
        ];

        await storage.saveAllAsync();
    });

    console.log('\n── [2] Desktop Question Bank (1440×900) ──');
    await page.evaluate(() => {
        window.AppState.currentSubject = 'physics';
        window.openChapterDetail('Rotational Mechanics');
    });
    await page.waitForSelector('#practice-question-list-view.active .question-card', { timeout: 5000 });
    await page.waitForTimeout(350);

    const qbDesk = await page.evaluate(() => {
        const backBtn = document.getElementById('hb-back-void-btn').getBoundingClientRect();
        const headerBtns = Array.from(document.querySelectorAll('#practice-question-list-view .practice-header button')).map(el => el.getBoundingClientRect());
        const cards = Array.from(document.querySelectorAll('#practice-question-list-view .question-card'));
        const firstCard = cards[0];
        const viewEl = document.getElementById('practice-question-list-view');
        const atmos = document.getElementById('obs-atmos');
        const titleCs = getComputedStyle(document.getElementById('question-list-title'));
        const cardCs = getComputedStyle(firstCard);
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const maxCardRadius = Math.max(...cards.map(c => parseFloat(getComputedStyle(c).borderTopLeftRadius) || 0));
        const maxBtnRadius = Math.max(...Array.from(document.querySelectorAll('#practice-question-list-view button')).map(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0));
        const anyHeaderOverlap = headerBtns.some(r => {
            const ox = Math.min(backBtn.right, r.right) - Math.max(backBtn.left, r.left);
            const oy = Math.min(backBtn.bottom, r.bottom) - Math.max(backBtn.top, r.top);
            return ox > 1 && oy > 1;
        });
        return {
            hasQbankClass: document.body.classList.contains('hb-qbank-void'),
            bodyBg,
            atmosOpacity: atmos ? getComputedStyle(atmos).opacity : '0',
            cardCount: cards.length,
            titleText: document.getElementById('question-list-title').textContent.trim(),
            titleFont: titleCs.fontFamily,
            cardFont: cardCs.fontFamily,
            maxCardRadius,
            maxBtnRadius,
            anyHeaderOverlap,
            statsHtml: document.getElementById('stats-row').innerText,
            viewMode: viewEl.getAttribute('data-qb-view'),
        };
    });
    check(qbDesk.hasQbankClass, 'body.hb-qbank-void is active on Question Bank');
    check(qbDesk.bodyBg === 'rgb(1, 1, 3)', `Question Bank optical chamber is pure #010103 (${qbDesk.bodyBg})`);
    check(qbDesk.atmosOpacity === '0', `Legacy #obs-atmos hidden in Question Bank (opacity=${qbDesk.atmosOpacity})`);
    check(!qbDesk.anyHeaderOverlap, 'Zero overlap between [ ← VOID ] and Question Bank top rail');
    check(qbDesk.cardCount === 6, `Renders all 6 seeded question plates (${qbDesk.cardCount})`);
    check(qbDesk.maxCardRadius <= 4 && qbDesk.maxBtnRadius <= 4, `Sharp architectural radii <= 4px (card=${qbDesk.maxCardRadius}px, btn=${qbDesk.maxBtnRadius}px)`);
    check(qbDesk.titleFont.toLowerCase().includes('mono'), `Question Bank title uses mono stack (${qbDesk.titleFont})`);
    check(qbDesk.statsHtml.includes('HIT RATE') && qbDesk.statsHtml.includes('RESOLVED') && qbDesk.statsHtml.includes('AVG PACE') && qbDesk.statsHtml.includes('FLAGGED'), 'Stats strip renders all 4 horological readouts');
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-qbank-desktop.png') });

    // Segmented Filter + Search + Ledger Toggle
    await page.click('#qb-filter-seg [data-qb-filter="unsolved"]');
    await page.waitForTimeout(150);
    const qbFiltered = await page.evaluate(() => ({
        nativeVal: document.getElementById('question-filter').value,
        cards: document.querySelectorAll('#practice-question-list-view .question-card').length,
        meta: document.getElementById('qb-result-meta').textContent.trim(),
    }));
    check(qbFiltered.nativeVal === 'unsolved' && qbFiltered.cards === 2, `UNTOUCHED segmented filter syncs #question-filter and filters to 2 plates (${JSON.stringify(qbFiltered)})`);

    await page.click('#qb-filter-seg [data-qb-filter="all"]');
    await page.waitForTimeout(150);
    await page.fill('#qb-search-input', 'gyroscope');
    await page.waitForTimeout(220);
    const qbSearched = await page.evaluate(() => document.querySelectorAll('#practice-question-list-view .question-card').length);
    check(qbSearched === 1, `Search locates 1 matching plate ("gyroscope", got ${qbSearched})`);
    await page.click('#qb-search-clear');
    await page.waitForTimeout(150);

    await page.click('#qb-view-seg [data-qb-view-btn="ledger"]');
    await page.waitForTimeout(180);
    const qbLedger = await page.evaluate(() => ({
        attr: document.getElementById('practice-question-list-view').getAttribute('data-qb-view'),
        stored: localStorage.getItem('jeemax_qbank_view'),
    }));
    check(qbLedger.attr === 'ledger' && qbLedger.stored === 'ledger', 'GRID ↔ LEDGER toggle switches view and persists to localStorage');
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-qbank-ledger.png') });

    // Switch back to grid for mobile check & verify card click opens practice modal
    await page.click('#qb-view-seg [data-qb-view-btn="grid"]');
    await page.waitForTimeout(120);
    await page.click('#practice-question-list-view .question-card');
    await page.waitForSelector('#practice-modal.active', { timeout: 4000 });
    check(true, 'Clicking a question plate opens #practice-modal');
    await page.click('#practice-modal .pq-corner-close');
    await page.waitForTimeout(200);

    console.log('\n── [3] Desktop Error Matrix / The Vault (1440×900) ──');
    await page.evaluate(() => {
        if (window.switchTab) window.switchTab('errors', null);
    });
    await page.waitForSelector('#view-errors.active .error-block', { timeout: 5000 });
    await page.waitForTimeout(350);

    const vaultDesk = await page.evaluate(() => {
        const backBtn = document.getElementById('hb-back-void-btn').getBoundingClientRect();
        const topControls = Array.from(document.querySelectorAll('#view-errors .vault-topbar button, #view-errors .vault-topbar .subject-folder')).map(el => el.getBoundingClientRect());
        const anyOverlap = topControls.some(r => {
            const ox = Math.min(backBtn.right, r.right) - Math.max(backBtn.left, r.left);
            const oy = Math.min(backBtn.bottom, r.bottom) - Math.max(backBtn.top, r.top);
            return ox > 1 && oy > 1;
        });
        const atmos = document.getElementById('obs-atmos');
        const blocks = Array.from(document.querySelectorAll('#error-list-container .error-block'));
        const maxBlockRadius = Math.max(...blocks.map(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0));
        const maxPillRadius = Math.max(...Array.from(document.querySelectorAll('#view-errors .matrix-pill, #view-errors .vt-actions button')).map(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) || 0));
        return {
            hasVaultClass: document.body.classList.contains('hb-vault-void'),
            bodyBg: getComputedStyle(document.body).backgroundColor,
            atmosOpacity: atmos ? getComputedStyle(atmos).opacity : '0',
            anyOverlap,
            blockCount: blocks.length,
            chapGroups: document.querySelectorAll('#error-list-container .vault-chap-group').length,
            telemetryText: document.getElementById('vault-telemetry-strip').innerText,
            decaySegs: document.querySelectorAll('#vault-telemetry-strip .vt-seg').length,
            maxBlockRadius,
            maxPillRadius,
        };
    });
    check(vaultDesk.hasVaultClass, 'body.hb-vault-void is active on Error Matrix');
    check(vaultDesk.bodyBg === 'rgb(1, 1, 3)', `Error Matrix optical chamber is pure #010103 (${vaultDesk.bodyBg})`);
    check(vaultDesk.atmosOpacity === '0', `Legacy #obs-atmos hidden in Error Matrix (opacity=${vaultDesk.atmosOpacity})`);
    check(!vaultDesk.anyOverlap, 'Zero overlap between [ ← VOID ] and Error Matrix top rail');
    check(vaultDesk.blockCount === 5 && vaultDesk.chapGroups === 2, `Physics Matrix renders 5 error specimens across 2 chapter groups (${JSON.stringify({ blocks: vaultDesk.blockCount, groups: vaultDesk.chapGroups })})`);
    check(vaultDesk.decaySegs === 4 && vaultDesk.telemetryText.includes('DUE NOW') && vaultDesk.telemetryText.includes('MEAN RECALL'), 'Vault telemetry strip renders 4-segment clinical decay bar and readouts');
    check(vaultDesk.maxBlockRadius <= 4 && vaultDesk.maxPillRadius <= 4, `Sharp architectural radii <= 4px on Vault controls & rows (row=${vaultDesk.maxBlockRadius}px, btn=${vaultDesk.maxPillRadius}px)`);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-vault-desktop.png') });

    // Keyboard navigation (j/k), grouping toggle (g), history toggle, and filters
    await page.keyboard.press('j');
    await page.waitForTimeout(80);
    const kbFocused = await page.evaluate(() => document.querySelectorAll('#error-list-container .error-block.is-kb-focused').length);
    check(kbFocused === 1, 'Pressing "j" sets .is-kb-focused on the first error specimen');

    await page.keyboard.press('g');
    await page.waitForTimeout(150);
    const flatCheck = await page.evaluate(() => ({
        attr: document.querySelector('#view-errors .vault-shell').getAttribute('data-vault-view'),
        heads: document.querySelectorAll('#error-list-container .em-group-head').length,
    }));
    check(flatCheck.attr === 'list' && flatCheck.heads >= 3, `Pressing "g" toggles to flat urgency list (${JSON.stringify(flatCheck)})`);
    await page.keyboard.press('g');
    await page.waitForTimeout(150);

    // History drawer expand
    await page.click('#error-list-container .error-block .sr-history-toggle');
    await page.waitForTimeout(150);
    const histOpen = await page.evaluate(() => {
        const el = document.querySelector('#error-list-container .error-block .sr-expanded-history');
        return el && el.style.display !== 'none' && el.innerText.includes('recall');
    });
    check(histOpen, 'History toggle expands SRS strip & attempt log');

    // Subject Triad switch -> Chemistry
    await page.click('.vault-subjects .subject-folder[data-subject="chemistry"]');
    await page.waitForTimeout(180);
    const chemCheck = await page.evaluate(() => ({
        title: document.getElementById('error-matrix-title').textContent.trim(),
        kicker: document.getElementById('vault-subject-kicker').textContent.trim(),
        count: document.querySelectorAll('#error-list-container .error-block').length,
    }));
    check(chemCheck.title === 'Chemistry Matrix' && chemCheck.kicker.includes('CHEMISTRY') && chemCheck.count === 1, `Subject Triad switch updates masthead & specimen list (${JSON.stringify(chemCheck)})`);
    await page.click('.vault-subjects .subject-folder[data-subject="physics"]');
    await page.waitForTimeout(180);

    // Daily Fix Queue toggle & sharp button check
    await page.click('#daily-queue-btn');
    await page.waitForTimeout(220);
    const dqCheck = await page.evaluate(() => {
        const startBtn = document.getElementById('dq-start-fix-btn');
        const radius = startBtn ? parseFloat(getComputedStyle(startBtn).borderTopLeftRadius) : -1;
        return {
            title: document.getElementById('error-matrix-title').textContent.trim(),
            hasStartBtn: !!startBtn,
            radius,
            dividers: document.querySelectorAll('#error-list-container .daily-queue-subject-divider').length,
        };
    });
    check(dqCheck.title === 'Daily Core Queue' && dqCheck.hasStartBtn && dqCheck.radius <= 4 && dqCheck.dividers === 3,
        `Daily Core Queue renders 3 subject dividers and sharp <=4px Start CTA (${JSON.stringify(dqCheck)})`);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-vault-queue.png') });

    // Exit queue & open SR drawer on specimen click
    await page.click('#daily-queue-btn');
    await page.waitForTimeout(180);
    await page.click('#error-list-container .error-block');
    await page.waitForSelector('#sr-practice-overlay.pq-stage', { timeout: 4000 });
    check(true, 'Clicking Vault specimen opens #sr-practice-overlay');
    await page.click('#sr-practice-overlay .sr-drawer-close');
    await page.waitForTimeout(200);

    console.log('\n── [4] Mobile Responsive Non-Overlap & Overflow Checks (390×844) ──');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);

    // Mobile Vault
    const mobVault = await page.evaluate(() => {
        const backBtn = document.getElementById('hb-back-void-btn').getBoundingClientRect();
        const targets = Array.from(document.querySelectorAll('#view-errors .vault-topbar button, #view-errors .vault-topbar .subject-folder, #view-errors .error-filters button, #view-errors .error-filters input'));
        const collisions = [];
        for (const t of targets) {
            const r = t.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const ox = Math.min(backBtn.right, r.right) - Math.max(backBtn.left, r.left);
            const oy = Math.min(backBtn.bottom, r.bottom) - Math.max(backBtn.top, r.top);
            if (ox > 1 && oy > 1) collisions.push(t.className || t.id || t.tagName);
        }
        return {
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            collisions,
        };
    });
    check(!mobVault.overflow && mobVault.collisions.length === 0,
        `Mobile Vault (390×844) has 0 collisions & 0 horizontal overflow (${JSON.stringify(mobVault)})`);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-vault-mobile.png') });

    // Mobile Question Bank
    await page.evaluate(() => {
        if (window.switchTab) window.switchTab('practice', null);
        window.openChapterDetail('Rotational Mechanics');
    });
    await page.waitForSelector('#practice-question-list-view.active .question-card', { timeout: 5000 });
    await page.waitForTimeout(250);

    const mobQb = await page.evaluate(() => {
        const backBtn = document.getElementById('hb-back-void-btn').getBoundingClientRect();
        const targets = Array.from(document.querySelectorAll('#practice-question-list-view .practice-header button, #practice-question-list-view .qb-command-bar button, #practice-question-list-view .qb-command-bar input'));
        const collisions = [];
        for (const t of targets) {
            const r = t.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const ox = Math.min(backBtn.right, r.right) - Math.max(backBtn.left, r.left);
            const oy = Math.min(backBtn.bottom, r.bottom) - Math.max(backBtn.top, r.top);
            if (ox > 1 && oy > 1) collisions.push(t.className || t.id || t.tagName);
        }
        return {
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            collisions,
        };
    });
    check(!mobQb.overflow && mobQb.collisions.length === 0,
        `Mobile Question Bank (390×844) has 0 collisions & 0 horizontal overflow (${JSON.stringify(mobQb)})`);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'void-qbank-mobile.png') });

    check(errors.length === 0, `Zero console/page errors (${errors.length} errors)`);
    if (errors.length) console.error('Errors:', errors);
} finally {
    await browser.close();
    server.close();
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
