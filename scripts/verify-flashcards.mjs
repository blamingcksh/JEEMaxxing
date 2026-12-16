// End-to-end Playwright + visual QA for JEEMaxxing Flashcards
// Run: node scripts/verify-flashcards.mjs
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

const PORT = 8819;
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });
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

const SAMPLE_YAML = `
deck: Unrelated Deck Name
cards:
  - id: kin-01
    type: basic
    subtopic: Projectile Motion
    front: |
      What is the range $R$ of a projectile launched at speed $u$ and angle $\\theta$ on horizontal ground?
    back: |
      $$R = \\frac{u^2 \\sin(2\\theta)}{g}$$
    hints:
      - Flight time is $T = \\frac{2u\\sin\\theta}{g}$.
    trap: |
      Only valid when launch and landing elevations are identical!
    tags: [projectile, formula]

  - id: kin-02
    type: cloze
    subtopic: Relative Motion
    cloze: |
      For shortest path across a river of speed $v_r$ with swimmer speed $v_s > v_r$, swim upstream at $\\sin\\theta = {{c1::v_r / v_s::ratio}}$.
    tags: [river-boat]

  - id: kin-03
    type: steps
    subtopic: Equations of Motion
    front: |
      Derive $v^2 = u^2 + 2as$ for constant acceleration $a$.
    steps:
      - label: Chain Rule
        content: Write $a = \\frac{dv}{dt} = v\\frac{dv}{ds}$.
      - label: Integrate
        content: Integrate $\\int_u^v v\\,dv = \\int_0^s a\\,ds \\implies \\frac{v^2 - u^2}{2} = as$.

  - id: kin-04
    type: check
    checkKind: numeric
    subtopic: Free Fall
    front: |
      A ball dropped from rest falls for $t = 2\\,\\text{s}$ ($g = 10\\,\\text{m/s}^2$). Distance fallen in meters?
    answer: 20
    unit: m
    tolerance: 0.1
`;

try {
    console.log('── [1] Boot & Navigate into Chapter Flashcards ──');
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.Flashcards && window.openChapterDetail), { timeout: 15000 });
    await page.waitForTimeout(500);

    // Navigate to Physics -> Kinematics
    await page.evaluate(() => {
        window.selectSubject('physics');
        window.openChapterDetail('Kinematics');
    });
    await page.waitForSelector('#fc-ch-seg', { timeout: 5000 });
    check(await page.isVisible('#fc-ch-seg'), 'Chapter header displays QUESTIONS | FLASHCARDS segmented switch');

    await page.click('[data-fc-subtab="flashcards"]');
    await page.waitForSelector('#chapter-flashcards-stage:not([hidden])', { timeout: 5000 });
    check(await page.isVisible('#chapter-flashcards-stage'), 'Flashcards deck stage mounts inside chapter view');

    console.log('── [2] Universal YAML Import + Strict Target Chapter Routing ──');
    await page.click('[data-fc-act="open-import"]');
    await page.waitForSelector('#fc-imp-text', { timeout: 5000 });
    await page.fill('#fc-imp-text', SAMPLE_YAML);
    await page.waitForSelector('.fc-diff-new', { timeout: 5000 });
    const diffText = await page.textContent('.fc-diff-summary');
    check(diffText.includes('YAML') && diffText.includes('+4 new'), `Importer detects YAML & previews +4 new (${diffText.trim()})`);

    await page.click('#fc-imp-commit');
    await page.waitForSelector('.fc-card-tile', { timeout: 5000 });
    const tileCount = await page.locator('.fc-card-tile').count();
    check(tileCount === 4, `All 4 imported cards rendered in Kinematics deck (got ${tileCount})`);

    // Verify standing portrait aspect ratio & zero tag pills on card faces
    const tileGeom = await page.evaluate(() => {
        const el = document.querySelector('.fc-card-tile');
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), tagPills: el.querySelectorAll('.fc-tag-pill').length };
    });
    check(tileGeom.h > tileGeom.w * 1.2 && tileGeom.tagPills === 0, `Standing portrait deck card (${tileGeom.w}x${tileGeom.h}) with zero tag clutter`);

    // Verify long-press / right-click gesture opens action sheet
    await page.locator('.fc-card-tile').first().click({ button: 'right' });
    await page.waitForSelector('#fc-sheet-backdrop:not([hidden])', { timeout: 5000 });
    check(await page.isVisible('.fc-sheet-card'), 'Hold / right-click gesture opens clean Edit/Delete action sheet');
    await page.click('#fc-sheet-backdrop', { position: { x: 10, y: 10 } });

    // Verify KaTeX rendered inside tiles
    const hasKatex = await page.locator('#chapter-flashcards-stage .katex').count();
    check(hasKatex > 0, `KaTeX math rendered cleanly inside deck (${hasKatex} formulas)`);

    // Screenshot desktop deck
    await page.screenshot({ path: path.join(SHOTS_DIR, 'flashcards-desktop-deck.png') });

    console.log('── [3] Physical Stacked Deck Stage (3D Flip, Cloze, Steps, Check, Ink, FSRS) ──');
    await page.click('[data-fc-act="study-fsrs"]');
    await page.waitForSelector('#fc-stage-overlay:not([hidden])', { timeout: 5000 });
    check(await page.isVisible('#fc-stage-overlay'), 'Physical stacked deck review stage opens');

    const stackGeom = await page.evaluate(() => {
        const el = document.querySelector('.fc-deck-stack');
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), ghosts: document.querySelectorAll('.fc-stack-ghost').length };
    });
    check(stackGeom.h > stackGeom.w * 1.2 && stackGeom.ghosts === 2, `Standing portrait stage card (${stackGeom.w}x${stackGeom.h}) with ${stackGeom.ghosts} stacked cards underneath`);

    // Screenshot front of physical stacked card
    await page.screenshot({ path: path.join(SHOTS_DIR, 'flashcards-desktop-front.png') });

    // Card 1 (Basic): verify native Apple Pencil ink engine attached (no manual draw button!), flip in 3D, grade GOOD (3)
    const inkCheck = await page.evaluate(() => ({
        noManualDrawBtn: !document.getElementById('fc-stage-ink-toggle'),
        hasPencilInkCanvas: Boolean(document.querySelector('#fc-stage-overlay .pk-ink-canvas')),
        calloutNone: getComputedStyle(document.querySelector('.fc-card-face-front')).webkitTouchCallout === 'none' || getComputedStyle(document.querySelector('.fc-card-face-front')).userSelect === 'none',
    }));
    check(inkCheck.noManualDrawBtn && inkCheck.hasPencilInkCanvas, 'Native Apple Pencil auto-ink engine attached to card stage (zero draw button)');
    check(inkCheck.calloutNone, 'Card face disables text selection & iOS callout during hold gesture');
    await page.click('#fc-stage-reveal');
    await page.waitForSelector('#fc-card-flipper.is-flipped', { timeout: 5000 });
    await page.waitForTimeout(600);
    await page.waitForSelector('.fc-grade-btn[data-rating="3"]', { timeout: 5000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'flashcards-desktop-stage.png') });
    await page.click('.fc-grade-btn[data-rating="3"]');
    await page.waitForTimeout(250);

    // Card 2 (Cloze): tap cloze chip to reveal, grade GOOD
    await page.waitForSelector('.fc-cloze-chip', { timeout: 5000 });
    await page.click('.fc-cloze-chip');
    await page.waitForSelector('.fc-grade-btn[data-rating="3"]', { timeout: 5000 });
    check(await page.locator('.fc-cloze-chip.is-open').count() === 1, 'Cloze chip reveals inline and unlocks FSRS grade');
    await page.click('.fc-grade-btn[data-rating="3"]');

    // Card 3 (Steps): step-by-step reveal, grade EASY (4)
    await page.waitForSelector('#fc-stage-next-step', { timeout: 5000 });
    await page.click('#fc-stage-next-step');
    await page.click('#fc-stage-next-step');
    await page.waitForSelector('.fc-grade-btn[data-rating="4"]', { timeout: 5000 });
    check(await page.locator('.fc-step-node:not(.is-locked)').count() === 2, 'Step-by-step derivation reveals sequentially');
    await page.click('.fc-grade-btn[data-rating="4"]');

    // Card 4 (Numeric Quick-Check): enter 20, verify exact match, grade GOOD
    await page.waitForSelector('#fc-num-input', { timeout: 5000 });
    await page.fill('#fc-num-input', '20');
    await page.click('#fc-check-submit');
    await page.waitForSelector('.fc-check-verdict.is-ok', { timeout: 5000 });
    check(await page.isVisible('.fc-check-verdict.is-ok'), 'Quick-Check numeric answer verifies as EXACT MATCH');
    await page.click('.fc-grade-btn[data-rating="3"]');

    // Recap screen
    await page.waitForSelector('#fc-recap-done', { timeout: 5000 });
    check(await page.isVisible('#fc-recap-done'), 'Session recap screen renders after completing queue');
    await page.click('#fc-recap-done');

    console.log('── [4] Re-import Merge Preserves FSRS Progress + Pure Telemetry Check ──');
    const updatedYaml = SAMPLE_YAML.replace('What is the range $R$', 'Updated: What is the horizontal range $R$');
    await page.click('[data-fc-act="open-import"]');
    await page.waitForSelector('#fc-imp-text', { timeout: 5000 });
    await page.fill('#fc-imp-text', updatedYaml);
    await page.waitForSelector('.fc-diff-upd', { timeout: 5000 });
    const diff2 = await page.textContent('.fc-diff-summary');
    check(diff2.includes('~1 updated') && diff2.includes('=3 unchanged'), `Re-import diff detects ~1 updated and =3 unchanged (${diff2.trim()})`);
    await page.click('#fc-imp-commit');
    await page.waitForTimeout(300);

    const stateCheck = await page.evaluate(async () => {
        const { AppState, solved, studySecs } = await import('./storage.js');
        const c1 = (AppState.flashcards || []).find(c => c.id === 'kin-01');
        return {
            count: (AppState.flashcards || []).length,
            c1Reps: c1 ? c1.reps : 0,
            c1Front: c1 ? c1.front : '',
            physStudySecs: studySecs.physics,
            physSolved: solved.physics,
        };
    });
    check(stateCheck.count === 4 && stateCheck.c1Reps === 1 && stateCheck.c1Front.includes('Updated:'), 'Merge updated wording while preserving FSRS reps=1');
    check(stateCheck.physStudySecs > 0 && stateCheck.physSolved === 0, `Telemetry clean: studySecs.physics=${stateCheck.physStudySecs}s credited, solved.physics=${stateCheck.physSolved} untouched`);

    console.log('── [5] IndexedDB Reload Persistence + Hub + Schedule + Mobile ──');
    await page.waitForTimeout(600);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.Flashcards), { timeout: 15000 });
    await page.waitForTimeout(600);

    const persistedCount = await page.evaluate(async () => {
        const { AppState } = await import('./storage.js');
        return (AppState.flashcards || []).length;
    });
    check(persistedCount === 4, `All 4 flashcards persisted in IndexedDB across full reload (got ${persistedCount})`);

    // Open Cross-Chapter Hub from Void Nav
    await page.evaluate(() => window.Flashcards.openHub());
    await page.waitForSelector('#fc-hub-modal:not([hidden])', { timeout: 5000 });
    check(await page.locator('.fc-hub-row').count() >= 1, 'Cross-Chapter Flashcard Hub lists Kinematics deck');
    await page.click('#fc-hub-close');

    // Mobile viewport check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
        window.Flashcards.openChapterFlashcards('physics', 'Kinematics');
    });
    await page.waitForSelector('#chapter-flashcards-stage:not([hidden])', { timeout: 5000 });
    await page.click('[data-fc-act="study-cram"]');
    await page.waitForSelector('#fc-stage-overlay:not([hidden])', { timeout: 5000 });
    await page.click('#fc-stage-reveal');
    await page.waitForTimeout(600);
    await page.waitForSelector('.fc-grade-btn[data-rating="3"]', { timeout: 5000 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    check(!mobileOverflow, 'Mobile 390x844 review stage has zero horizontal overflow');
    await page.screenshot({ path: path.join(SHOTS_DIR, 'flashcards-mobile-stage.png') });
    await page.click('#fc-stage-close');

    check(errors.length === 0, `Zero console/page errors during full E2E run${errors.length ? ' — ' + errors.join(' | ') : ''}`);
} finally {
    await browser.close();
    server.close();
}

console.log(`\nPlaywright Flashcards QA: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
