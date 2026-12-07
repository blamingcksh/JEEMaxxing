// End-to-end Playwright QA for Long Multi-Part Question Stage (Practice + Vault SR)
// Run: node scripts/verify-long-question-stage.mjs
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

const PORT = 8841;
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
const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
const page = await context.newPage();

page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
page.on('console', (m) => {
    if (m.type() === 'error') {
        const txt = m.text();
        if (/favicon/i.test(txt)) return;
        errors.push('console.error: ' + txt);
    }
});

function rectsOverlap(a, b) {
    if (!a || !b) return false;
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return ox > 1 && oy > 1;
}

try {
    console.log('── [1] Boot & Seed Multi-Part Capacitance + Short Normal Questions ──');
    await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.AppState && window.openPracticeDrawer && window.openChapterDetail), { timeout: 12000 });
    await page.waitForTimeout(800);

    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const now = Date.now();
        const iso = (d) => new Date(now + d * 86400000).toISOString();

        storage.AppState.chapters.physics = ['Capacitance'];

        // Crisp paper-white physics schematic SVG diagram (a), (b), (c)
        const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="320" viewBox="0 0 420 320"><rect width="100%" height="100%" fill="#ffffff"/><g stroke="#141414" fill="none" stroke-width="2" font-family="serif" font-size="18"><rect x="40" y="25" width="130" height="55" fill="#f7f7f7"/><line x1="40" y1="35" x2="65" y2="80"/><line x1="65" y1="25" x2="95" y2="80"/><line x1="95" y1="25" x2="125" y2="80"/><line x1="125" y1="25" x2="155" y2="80"/><text x="100" y="60" fill="#141414" stroke="none" font-style="italic">K</text><rect x="200" y="25" width="160" height="55" fill="#f7f7f7"/><line x1="200" y1="25" x2="360" y2="25" stroke-width="3.5"/><line x1="200" y1="80" x2="360" y2="80" stroke-width="3.5"/><text x="270" y="60" fill="#141414" stroke="none" font-style="italic">2K</text><text x="195" y="102" fill="#141414" stroke="none" font-family="sans-serif" font-size="14">(a)</text><rect x="75" y="120" width="125" height="55" fill="#f7f7f7"/><rect x="200" y="120" width="125" height="55" fill="#f7f7f7"/><line x1="120" y1="117" x2="280" y2="117" stroke-width="3.5"/><line x1="120" y1="178" x2="280" y2="178" stroke-width="3.5"/><text x="132" y="154" fill="#141414" stroke="none" font-style="italic">K</text><text x="255" y="154" fill="#141414" stroke="none" font-style="italic">2K</text><text x="195" y="198" fill="#141414" stroke="none" font-family="sans-serif" font-size="14">(b)</text><rect x="55" y="218" width="155" height="55" fill="#f7f7f7"/><line x1="55" y1="216" x2="210" y2="216" stroke-width="3.5"/><line x1="55" y1="275" x2="210" y2="275" stroke-width="3.5"/><text x="128" y="252" fill="#141414" stroke="none" font-style="italic">K</text><rect x="235" y="218" width="125" height="55" fill="#f7f7f7"/><text x="288" y="252" fill="#141414" stroke="none" font-style="italic">2K</text><text x="195" y="295" fill="#141414" stroke="none" font-family="sans-serif" font-size="14">(c)</text></g></svg>`;
        const diagramSvg = 'data:image/svg+xml;base64,' + btoa(rawSvg);

        storage.AppState.questionBank = [
            {
                id: 'cap_long_156',
                subject: 'physics',
                chapter: 'Capacitance',
                type: 'text',
                status: 'wrong',
                firstAttemptResult: 'incorrect',
                errorReason: 'conceptual',
                timeTaken: 210,
                qElo: 1980,
                qEloSource: 'gem-stamped',
                diagramImageUrl: diagramSvg,
                hint: 'Use energy change at constant potential difference V: W_ext + W_battery = ΔU.',
                correctAnswer: '(a) W_ext = (1/2) K C V^2 (b) External agent pushed right-to-left (F_2) since field pulls 2K stronger (c) The 2K slab experiences twice the force.',
                extractedText: 'An air core parallel plate capacitor has capacitance $C$. It is completely filled with a dielectric slab having dielectric constant $2K$. The capacitor is now connected to a battery of emf $V$. It was planned to replace the dielectric slab of the capacitor while it remains connected to the battery. Another dielectric slab (which fits exactly between the plates) is inserted slowly so as to push out the earlier slab. The new slab has a dielectric constant $K$ [see Figure (a) to (c)]. (a) By energy considerations calculate the mechanical work that must be done against the electric forces in order to complete the process. (b) Looking at the expression of mechanical work obtained in (a), tell what was the direction of force applied by the external agent - from left to right (as indicated by $F_1$ in Figure) or from right to left (as indicated by $F_2$). (c) Which dielectric slab experienced higher force of attraction from the capacitor plates during the process?',
                tags: ['dielectric', 'work-energy'],
                nextReviewAt: iso(-1),
                createdAt: iso(-5),
                currentInterval: 1,
                easeFactor: 1.9,
                stability: 1.1,
                historyLogs: []
            },
            {
                id: 'cap_short_2',
                subject: 'physics',
                chapter: 'Capacitance',
                type: 'mcq',
                options: ['C', '2C', '4C', 'C/2'],
                correctAnswer: 'B',
                status: 'unsolved',
                qElo: 1520,
                qEloSource: 'gem-stamped',
                extractedText: 'Two capacitors of capacitance $C$ each are connected in parallel. Find the equivalent capacitance.'
            },
            {
                id: 'cap_roman_heat',
                subject: 'physics',
                chapter: 'Capacitance',
                type: 'text',
                status: 'unsolved',
                extractedText: '100 g of ice at -40 C is supplied heat using a heater for 5 minutes until it reaches equilibrium. (i) Find $t_1$ and $t_2$ (ii) Find final temperature of the sample when the heater is switched off. (iii) Compute total heat.'
            },
            {
                id: 'cap_long_practice',
                subject: 'physics',
                chapter: 'Capacitance',
                type: 'text',
                status: 'unsolved',
                qElo: 1980,
                qEloSource: 'gem-stamped',
                diagramImageUrl: diagramSvg,
                hint: 'Use energy change at constant potential difference V: W_ext + W_battery = ΔU.',
                correctAnswer: '(a) W_ext = (1/2) K C V^2 (b) External agent pushed right-to-left (F_2) (c) The 2K slab experiences twice the force.',
                extractedText: 'An air core parallel plate capacitor has capacitance $C$. It is completely filled with a dielectric slab having dielectric constant $2K$. The capacitor is now connected to a battery of emf $V$. It was planned to replace the dielectric slab of the capacitor while it remains connected to the battery. Another dielectric slab (which fits exactly between the plates) is inserted slowly so as to push out the earlier slab. The new slab has a dielectric constant $K$ [see Figure (a) to (c)]. (a) By energy considerations calculate the mechanical work that must be done against the electric forces in order to complete the process. (b) Looking at the expression of mechanical work obtained in (a), tell what was the direction of force applied by the external agent - from left to right (as indicated by $F_1$ in Figure) or from right to left (as indicated by $F_2$). (c) Which dielectric slab experienced higher force of attraction from the capacitor plates during the process?'
            }
        ];

        // Activate Parchment + real Chroma Wash for realistic stage test
        document.body.classList.remove('immersive-active');
        if (window.ChromaWash && window.ChromaWash.setEnabled) {
            window.ChromaWash.setEnabled(true);
        } else {
            document.documentElement.classList.add('cw-wash-active');
        }
    });

    console.log('── [2] Vault SR Stage — iPad Landscape (1180×820) Parchment + Chroma Wash ──');
    await page.evaluate(() => window.openPracticeDrawer('cap_long_156'));
    await page.waitForSelector('#sr-practice-overlay .pq-subpart', { timeout: 6000 });
    await page.waitForTimeout(450);

    const srMetricsTop = await page.evaluate(() => {
        const overlay = document.getElementById('sr-practice-overlay');
        const subparts = Array.from(overlay.querySelectorAll('.pq-subpart'));
        const labels = subparts.map(el => el.querySelector('.pq-sub-label')?.textContent?.trim());
        const kickerCount = overlay.querySelectorAll('.pq-parts-kicker').length;
        const qtClone = overlay.querySelector('#sr-question-text')?.cloneNode(true);
        qtClone?.querySelector('.question-goal')?.remove();
        const stemOnlyText = qtClone?.textContent || '';
        const confRect = document.getElementById('sr-conf-seg')?.getBoundingClientRect();
        const hintRect = document.getElementById('sr-hint-toggle')?.getBoundingClientRect();
        const holdRect = document.getElementById('sr-hold-hint')?.getBoundingClientRect();
        const topMetaRect = document.getElementById('sr-top-meta')?.getBoundingClientRect();
        const textRect = overlay.querySelector('.pq-qa-text')?.getBoundingClientRect();
        const bodyRect = overlay.querySelector('.pq-body')?.getBoundingClientRect();
        const mediaEl = overlay.querySelector('.pq-qa-media');
        const mediaRect = mediaEl?.getBoundingClientRect();
        const mediaStyle = mediaEl ? getComputedStyle(mediaEl) : null;
        const qtStyle = getComputedStyle(document.getElementById('sr-question-text'));
        const pseudoBefore = getComputedStyle(mediaEl, '::before').content;
        const firstSubStyle = subparts[0] ? getComputedStyle(subparts[0]) : null;
        const firstLabelStyle = subparts[0]?.querySelector('.pq-sub-label') ? getComputedStyle(subparts[0].querySelector('.pq-sub-label')) : null;
        return {
            density: overlay.getAttribute('data-pq-density'),
            subpartCount: subparts.length,
            labels,
            kickerCount,
            zoomTagCount: overlay.querySelectorAll('.pq-zoom-tag').length,
            diagramLabelCount: overlay.querySelectorAll('.sr-diagram-label').length,
            confLabelCount: overlay.querySelectorAll('.sr-conf-label').length,
            subBorderBottom: firstSubStyle?.borderBottomWidth || '',
            labelBorderTop: firstLabelStyle?.borderTopWidth || '',
            labelBg: firstLabelStyle?.backgroundColor || '',
            stemHasFigureRef: /\[see Figure \(a\) to \(c\)\]/.test(stemOnlyText),
            brokenFirstSubpart: labels[0] === '(a)' && /to \(c\)/.test(subparts[0]?.textContent || ''),
            diagLoaded: Boolean(document.getElementById('sr-question-diagram-img')?.complete && document.getElementById('sr-question-diagram-img')?.naturalWidth > 0),
            hintTop: hintRect ? Math.round(hintRect.top) : null,
            confTop: confRect ? Math.round(confRect.top) : null,
            confBottom: confRect ? Math.round(confRect.bottom) : null,
            holdTop: holdRect ? Math.round(holdRect.top) : null,
            holdOverlapConf: Boolean(confRect && holdRect && Math.min(confRect.bottom, holdRect.bottom) - Math.max(confRect.top, holdRect.top) > 1),
            topMetaBottom: topMetaRect ? Math.round(topMetaRect.bottom) : null,
            textTop: textRect ? Math.round(textRect.top) : null,
            bodyTop: bodyRect ? Math.round(bodyRect.top) : null,
            bodyBottom: bodyRect ? Math.round(bodyRect.bottom) : null,
            mediaTop: mediaRect ? Math.round(mediaRect.top) : null,
            mediaHeight: mediaRect ? Math.round(mediaRect.height) : null,
            mediaPos: mediaStyle?.position,
            mediaBg: mediaStyle?.backgroundColor,
            mediaBorder: mediaStyle?.borderTopWidth,
            mediaOverflow: mediaStyle?.overflow,
            mediaBeforeContent: pseudoBefore,
            fontSize: parseFloat(qtStyle.fontSize),
            scrollHeight: overlay.scrollHeight,
            clientHeight: overlay.clientHeight
        };
    });

    check(srMetricsTop.density === 'long', `Vault long question density="long" (got ${srMetricsTop.density})`);
    check(srMetricsTop.subpartCount === 3, `Exactly 3 real subparts extracted (got ${srMetricsTop.subpartCount}: ${JSON.stringify(srMetricsTop.labels)})`);
    check(srMetricsTop.labels.join(',') === '(a),(b),(c)', `Subpart labels are (a),(b),(c) (got ${srMetricsTop.labels.join(',')})`);
    check(srMetricsTop.stemHasFigureRef && !srMetricsTop.brokenFirstSubpart, 'Figure reference [see Figure (a) to (c)] kept intact in stem');
    check(srMetricsTop.diagLoaded, 'Diagram image decoded cleanly (naturalWidth > 0)');
    check(srMetricsTop.kickerCount === 0 && srMetricsTop.zoomTagCount === 0 && srMetricsTop.diagramLabelCount === 0 && srMetricsTop.confLabelCount === 0,
        'No SUB-QUESTIONS, TAP TO ZOOM, Diagram, or CONF clutter labels rendered');
    check(srMetricsTop.subBorderBottom === '0px' && srMetricsTop.labelBorderTop === '0px' && srMetricsTop.labelBg === 'rgba(0, 0, 0, 0)',
        `Subpart rows have no separator lines and labels are boxless (line=${srMetricsTop.subBorderBottom}, boxBg=${srMetricsTop.labelBg})`);
    check(srMetricsTop.fontSize >= 17 && srMetricsTop.fontSize <= 18, `Long stem font stepped cleanly (${srMetricsTop.fontSize}px)`);
    check(srMetricsTop.mediaPos === 'sticky', `Diagram column is sticky on iPad landscape (got ${srMetricsTop.mediaPos})`);
    check(srMetricsTop.mediaBg === 'rgba(0, 0, 0, 0)' && srMetricsTop.mediaBorder === '0px' && srMetricsTop.mediaOverflow === 'visible',
        `Parchment diagram container is borderless, transparent & unclipped (${srMetricsTop.mediaBg}, border=${srMetricsTop.mediaBorder}, overflow=${srMetricsTop.mediaOverflow})`);
    check(srMetricsTop.mediaBeforeContent === 'none', `Chroma-wash sticker ::before disabled in Parchment (got ${srMetricsTop.mediaBeforeContent})`);
    check(srMetricsTop.bodyTop > 95,
        `Vertical centering active on iPad landscape (bodyTop=${srMetricsTop.bodyTop}, mediaTop=${srMetricsTop.mediaTop})`);
    check(srMetricsTop.hintTop !== null && srMetricsTop.confTop !== null && Math.abs(srMetricsTop.hintTop - srMetricsTop.confTop) <= 14,
        `HINT and CONF share unified pre-bar row (hintTop=${srMetricsTop.hintTop}, confTop=${srMetricsTop.confTop})`);

    await page.screenshot({ path: path.join(SHOTS_DIR, 'long-q-ipad-parchment.png') });

    // Test interactive subpart check-off without triggering hold-to-reveal
    const firstSubBtn = page.locator('#sr-practice-overlay .pq-subpart').first().locator('.pq-sub-label');
    await firstSubBtn.click();
    await page.waitForTimeout(200);
    const checkState = await page.evaluate(() => {
        const overlay = document.getElementById('sr-practice-overlay');
        const firstRow = overlay.querySelector('.pq-subpart');
        const btn = firstRow?.querySelector('.pq-sub-label');
        const cs = btn ? getComputedStyle(btn) : null;
        return {
            checked: firstRow?.classList.contains('is-checked'),
            pressed: btn?.getAttribute('aria-pressed'),
            stageState: overlay.getAttribute('data-pq-state'),
            checkedBg: cs?.backgroundColor,
            checkedBorder: cs?.borderTopWidth,
            checkedColor: cs?.color
        };
    });
    check(checkState.checked && checkState.pressed === 'true' && checkState.stageState === 'solving' && checkState.checkedBg === 'rgba(0, 0, 0, 0)' && checkState.checkedBorder === '0px',
        `Tapping boxless subpart label checks off part without unlocking (bg=${checkState.checkedBg}, border=${checkState.checkedBorder}, fg=${checkState.checkedColor})`);
    await firstSubBtn.click();
    await page.evaluate(() => document.activeElement?.blur && document.activeElement.blur());
    await page.waitForTimeout(200);

    // Expand HINT and test scrolled view on compact height (440px) so overlay genuinely overflows, hits sticky stop, and exercises top/bottom veils
    await page.click('#sr-hint-toggle');
    await page.setViewportSize({ width: 1180, height: 440 });
    await page.waitForTimeout(200);
    const srScrolled = await page.evaluate(() => {
        const overlay = document.getElementById('sr-practice-overlay');
        overlay.scrollTop = overlay.scrollHeight;
        const confRect = document.getElementById('sr-conf-seg')?.getBoundingClientRect();
        const hintRect = document.getElementById('sr-hint-toggle')?.getBoundingClientRect();
        const holdRect = document.getElementById('sr-hold-hint')?.getBoundingClientRect();
        const mediaRect = overlay.querySelector('.pq-qa-media')?.getBoundingClientRect();
        return {
            scrollTop: Math.round(overlay.scrollTop),
            mediaTop: mediaRect ? Math.round(mediaRect.top) : null,
            confBottom: confRect ? Math.round(confRect.bottom) : null,
            hintBottom: hintRect ? Math.round(hintRect.bottom) : null,
            holdHintTop: holdRect ? Math.round(holdRect.top) : null,
            overlapConfHold: Boolean(confRect && holdRect && Math.min(confRect.bottom, holdRect.bottom) - Math.max(confRect.top, holdRect.top) > 1),
            overlapHintHold: Boolean(hintRect && holdRect && Math.min(hintRect.bottom, holdRect.bottom) - Math.max(hintRect.top, holdRect.top) > 1),
        };
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'long-q-ipad-scrolled.png') });

    check(srScrolled.scrollTop > 100, `Compact height exercised deep scroll (scrollTop=${srScrolled.scrollTop}px)`);
    check(!srScrolled.overlapConfHold && !srScrolled.overlapHintHold,
        `At bottom scroll (${srScrolled.scrollTop}px), CONF/HINT sit cleanly above hold hint band (confB=${srScrolled.confBottom}, holdT=${srScrolled.holdHintTop})`);
    check(srScrolled.mediaTop !== null && srScrolled.mediaTop >= 55 && srScrolled.mediaTop <= 95,
        `Sticky diagram stayed anchored near top on scroll (mediaTop=${srScrolled.mediaTop})`);

    // Restore iPad Landscape 1180×820 & switch to Roast Dark Mode
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.click('#sr-hint-toggle');
    await page.evaluate(() => {
        const overlay = document.getElementById('sr-practice-overlay');
        overlay.scrollTop = 0;
        if (window.toggleImmersiveTheme) window.toggleImmersiveTheme();
        else document.body.classList.add('immersive-active');
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'long-q-ipad-roast.png') });
    const roastStats = await page.evaluate(() => {
        const overlay = document.getElementById('sr-practice-overlay');
        const mediaEl = overlay.querySelector('.pq-qa-media');
        const btnA = overlay.querySelector('.pq-sub-label');
        return {
            stageBg: getComputedStyle(overlay).backgroundColor,
            mediaBg: mediaEl ? getComputedStyle(mediaEl).backgroundColor : '',
            btnABg: btnA ? getComputedStyle(btnA).backgroundColor : '',
            btnAColor: btnA ? getComputedStyle(btnA).color : ''
        };
    });
    check(roastStats.stageBg === 'rgb(27, 19, 13)', `Roast mode canvas fully transitioned to dark Espresso (${roastStats.stageBg})`);
    check(roastStats.mediaBg !== 'rgba(0, 0, 0, 0)', `Roast mode renders cream diagram plate (${roastStats.mediaBg})`);
    check(roastStats.btnAColor === 'rgb(143, 124, 96)' || (roastStats.btnAColor && roastStats.btnAColor !== 'rgba(0, 0, 0, 0)'),
        `Boxless subpart label keeps legible ink in Roast (${roastStats.btnAColor})`);

    await page.evaluate(() => window.closePracticeDrawer && window.closePracticeDrawer({ recap: false }));
    await page.waitForTimeout(200);

    console.log('── [3] Practice Stage (#practice-modal.pq-stage) Long + Short Density Check ──');
    await page.evaluate(async () => {
        document.body.classList.remove('immersive-active');
        const storage = await import('./storage.js');
        if (!storage.AppState.questionBank.some(q => q.id === 'cap_long_practice')) {
            const rawSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="320" viewBox="0 0 420 320"><rect width="100%" height="100%" fill="#ffffff"/><g stroke="#141414" fill="none" stroke-width="2"><rect x="40" y="25" width="130" height="55"/><text x="100" y="60" fill="#141414" stroke="none">K</text></g></svg>`;
            storage.AppState.questionBank.push(
                { id: 'cap_long_practice', subject: 'physics', chapter: 'Capacitance', type: 'text', status: 'unsolved', diagramImageUrl: 'data:image/svg+xml;base64,' + btoa(rawSvg), extractedText: 'An air core parallel plate capacitor has capacitance $C$. It is completely filled with a dielectric slab having dielectric constant $2K$. The capacitor is now connected to a battery of emf $V$. It was planned to replace the dielectric slab of the capacitor while it remains connected to the battery. Another dielectric slab (which fits exactly between the plates) is inserted slowly so as to push out the earlier slab. The new slab has a dielectric constant $K$ [see Figure (a) to (c)]. (a) By energy considerations calculate the mechanical work that must be done against the electric forces in order to complete the process. (b) Looking at the expression of mechanical work obtained in (a), tell what was the direction of force applied by the external agent - from left to right (as indicated by $F_1$ in Figure) or from right to left (as indicated by $F_2$). (c) Which dielectric slab experienced higher force of attraction from the capacitor plates during the process?' },
                { id: 'cap_short_2', subject: 'physics', chapter: 'Capacitance', type: 'mcq', options: ['C', '2C', '4C', 'C/2'], correctAnswer: 'B', status: 'unsolved', extractedText: 'Two capacitors of capacitance $C$ each are connected in parallel. Find the equivalent capacitance.' }
            );
        }
        const pair = storage.AppState.questionBank.filter(q => q.id === 'cap_long_practice' || q.id === 'cap_short_2');
        const longIdx = pair.findIndex(q => q.id === 'cap_long_practice');
        if (window.startPracticeWithQuestion && longIdx !== -1) {
            window.startPracticeWithQuestion(pair, longIdx);
        }
    });
    await page.waitForSelector('#practice-modal.active .pq-subpart', { timeout: 6000 });
    await page.waitForTimeout(300);

    const pqLong = await page.evaluate(() => {
        const m = document.getElementById('practice-modal');
        const subparts = m.querySelectorAll('.pq-subpart');
        return {
            density: m.getAttribute('data-pq-density'),
            subpartCount: subparts.length,
            kickerCount: m.querySelectorAll('.pq-parts-kicker').length,
            zoomTagCount: m.querySelectorAll('.pq-zoom-tag').length,
            fontSize: parseFloat(getComputedStyle(document.getElementById('latex-render')).fontSize),
            mediaPos: getComputedStyle(m.querySelector('.pq-qa-media')).position
        };
    });
    check(pqLong.density === 'long', `Practice modal sets data-pq-density="long" (got ${pqLong.density})`);
    check(pqLong.subpartCount === 3, `Practice modal renders 3 clean subparts (got ${pqLong.subpartCount})`);
    check(pqLong.kickerCount === 0 && pqLong.zoomTagCount === 0, 'Practice modal renders zero clutter labels');
    check(pqLong.mediaPos === 'sticky', `Practice modal diagram column is sticky (${pqLong.mediaPos})`);

    // Verify Roman subpart (i)/(ii)/(iii) never wraps onto 2 lines in Practice stage
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        let romanQ = storage.AppState.questionBank.find(q => q.id === 'cap_roman_heat');
        if (!romanQ) {
            romanQ = {
                id: 'cap_roman_heat', subject: 'physics', chapter: 'Capacitance', type: 'text', status: 'unsolved',
                extractedText: '100 g of ice at -40 C is supplied heat using a heater for 5 minutes until it reaches equilibrium. (i) Find $t_1$ and $t_2$ (ii) Find final temperature of the sample when the heater is switched off. (iii) Compute total heat.'
            };
        }
        if (window.closePracticeModal) window.closePracticeModal();
        if (window.startPracticeWithQuestion) window.startPracticeWithQuestion([romanQ], 0);
    });
    await page.waitForSelector('#practice-modal.active .pq-subpart', { timeout: 6000 });
    await page.waitForTimeout(200);
    const romanStats = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll('#practice-modal .pq-sub-label'));
        return labels.map(el => ({ text: el.textContent.trim(), height: Math.round(el.getBoundingClientRect().height) }));
    });
    check(romanStats.length === 3 && romanStats.every(x => x.height > 0 && x.height < 30),
        `Roman subparts (i)/(ii)/(iii) stay single-line (${JSON.stringify(romanStats)})`);

    // Navigate to short question #2 and confirm data-pq-density="normal" stays 21px
    await page.evaluate(async () => {
        const storage = await import('./storage.js');
        const shortQ = storage.AppState.questionBank.find(q => q.id === 'cap_short_2');
        if (window.closePracticeModal) window.closePracticeModal();
        if (window.startPracticeWithQuestion && shortQ) window.startPracticeWithQuestion([shortQ], 0);
    });
    await page.waitForSelector('#practice-modal.active #latex-render', { timeout: 6000 });
    await page.waitForTimeout(250);
    const pqShort = await page.evaluate(() => {
        const m = document.getElementById('practice-modal');
        return {
            density: m.getAttribute('data-pq-density'),
            fontSize: parseFloat(getComputedStyle(document.getElementById('latex-render')).fontSize)
        };
    });
    check(pqShort.density === 'normal', `Short question uses data-pq-density="normal" (got ${pqShort.density})`);
    check(pqShort.fontSize >= 20, `Short question keeps 21px reading scale (got ${pqShort.fontSize}px)`);
    await page.evaluate(() => window.closePracticeModal && window.closePracticeModal());

    console.log('── [4] Desktop (1440×900) Sanity Check ──');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
        document.getElementById('practice-modal')?.classList.remove('active');
        window.openPracticeDrawer('cap_long_156');
    });
    await page.waitForSelector('#sr-practice-overlay .pq-subpart', { timeout: 6000 });
    await page.waitForTimeout(250);
    const desktopStats = await page.evaluate(() => {
        const shell = document.querySelector('#sr-practice-overlay .pq-shell');
        return {
            shellW: shell ? Math.round(shell.getBoundingClientRect().width) : 0,
            noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth
        };
    });
    check(desktopStats.shellW >= 960 && desktopStats.noHorizOverflow,
        `Desktop 1440×900 widens long-split shell (${desktopStats.shellW}px) with zero horizontal overflow`);

    check(errors.length === 0, `Zero console/page errors (${errors.length})${errors.length ? ': ' + errors.join('; ') : ''}`);

    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exitCode = 1;
} finally {
    await browser.close();
    server.close();
}
