// End-to-end Playwright + Node verification for the Hold-to-Disintegrate 3D Progress Chronicle
// Run: node scripts/verify-progress-chronicle.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildChronicleTimeline, computeChronicleLayouts } from '../progress-chronicle.js';

const PORT = 8809;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const SHOT_DIR = path.join(ROOT, '.qa-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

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

console.log('── [1] Pure Node Data & 3D Dual-Lens Layout Verification ──');
{
    const seed = buildChronicleTimeline({ dailyHistory: [], todayKey: '2026-12-02' });
    check(seed.days.length === 1 && seed.summary.isSeedState === true && seed.days[0].isToday,
        'Empty history creates a clean 1-day Origin Seed');
    const seedLayout = computeChronicleLayouts(seed);
    check(seedLayout.nodes.length === 1 && seedLayout.weekRings.length === 1,
        'Origin Seed produces valid single-node helix + equatorial horizon ring');

    const sampleHistory = [
        { date: '2026-11-20', physics: 12, chemistry: 10, maths: 8 },
        { date: '2026-11-21', physics: 15, chemistry: 0,  maths: 14 },
        // 2026-11-22 deliberately omitted (rest gap)
        { date: '2026-11-23', physics: 20, chemistry: 18, maths: 22 },
        { date: '2026-11-24', physics: 10, chemistry: 12, maths: 11 },
    ];
    const tl = buildChronicleTimeline({
        dailyHistory: sampleHistory,
        mocks: [{ title: 'AIT-04 Full Syllabus', status: 'done', completedAt: '2026-11-23T15:00:00Z', score: 214, maxScore: 300 }],
        liveSolved: { physics: 9, chemistry: 7, maths: 6 },
        todayKey: '2026-11-25',
    });
    check(tl.days.length === 6, `Continuous calendar span fills rest gap cleanly (got ${tl.days.length} days)`);
    check(tl.days[2].date === '2026-11-22' && !tl.days[2].active && tl.days[2].streakAtDay === 0,
        'Gap day marked inactive with streak reset to 0');
    check(tl.days[3].balanced && tl.days[3].mocks.length === 1 && tl.days[3].mocks[0].score === 214,
        'Peak balanced day preserves PCM balance & Mock Exam milestone');
    check(tl.summary.totalSolved === (30 + 29 + 0 + 60 + 33 + 22) && tl.summary.currentStreak === 3 && tl.summary.bestStreak === 3,
        `Summary totals & streak exact (${tl.summary.totalSolved} solved, ${tl.summary.currentStreak}d streak)`);

    const layout = computeChronicleLayouts(tl);
    check(layout.nodes.length === 6 && layout.nodes.every(n => Number.isFinite(n.helix.pos[0]) && Number.isFinite(n.monolith.pos[2])),
        'Dual-lens 3D coordinates (Helix & Monolith) are finite for every day');
}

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

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
page.on('console', (m) => {
    if (m.type() === 'error') {
        const txt = m.text();
        if (!/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|fontsource|accounts\.google|gsi/i.test(txt)) {
            errors.push('console.error: ' + txt);
        }
    }
});

try {
    console.log('── [2] Seeding 28-Day JEE Journey into IndexedDB ──');
    await page.goto(`http://127.0.0.1:${PORT}/__seed`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const today = mod.todayLocalKey();
        const parse = (k) => {
            const [y, m, d] = k.split('-').map(Number);
            return new Date(y, m - 1, d, 12, 0, 0, 0);
        };
        const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const addDays = (k, delta) => { const dt = parse(k); dt.setDate(dt.getDate() + delta); return fmt(dt); };

        const ledger = {};
        const hbHistory = [];
        const bank = [];
        const pattern = [
            [10, 8, 7],   [14, 11, 9],  [12, 14, 10], [8, 6, 12],   [18, 15, 14], [22, 16, 19], [16, 12, 15],
            [0, 0, 0],    [11, 13, 8],  [15, 10, 14], [19, 17, 16], [14, 12, 11], [24, 20, 18], [20, 18, 22],
            [12, 9, 13],  [16, 14, 11], [0, 0, 0],    [14, 16, 15], [21, 19, 17], [26, 22, 24], [18, 15, 20],
            [15, 14, 13], [19, 17, 21], [23, 21, 19], [28, 24, 25], [20, 18, 17], [22, 20, 23], [16, 14, 15],
        ];
        const chapters = {
            physics: ['Rotational Mechanics', 'Electrostatics', 'Wave Optics', 'Modern Physics'],
            chemistry: ['Chemical Equilibrium', 'General Organic Chemistry', 'Electrochemistry', 'Coordination'],
            maths: ['Definite Integration', 'Vectors & 3D', 'Conic Sections', 'Probability'],
        };

        for (let i = 0; i < pattern.length; i++) {
            const dKey = addDays(today, -(pattern.length - 1 - i));
            const [p, c, m] = pattern[i];
            const total = p + c + m;
            ledger[dKey] = { date: dKey, physics: p, chemistry: c, maths: m, count: total };
            hbHistory.push({
                date: dKey,
                units: { physics: p, chemistry: c, maths: m },
                pactMins: total > 0 ? Math.min(270, 90 + total * 3) : 0,
                floors: { physics: 20, chemistry: 20, maths: 20 },
            });
            if (total > 0) {
                const ts = parse(dKey).toISOString();
                bank.push({
                    id: `seed-q-${i}`,
                    subject: i % 3 === 0 ? 'physics' : (i % 3 === 1 ? 'chemistry' : 'maths'),
                    chapter: chapters[i % 3 === 0 ? 'physics' : (i % 3 === 1 ? 'chemistry' : 'maths')][i % 4],
                    status: 'solved',
                    qElo: 1450 + (i % 5) * 160,
                    lastReviewedAt: ts,
                    historyLogs: [{ ts, result: 'correct' }, { ts, result: i % 4 === 0 ? 'wrong' : 'correct' }],
                });
            }
        }

        const mockDay = addDays(today, -3);
        const mocks = [{
            id: 'mock-seed-1',
            title: 'JEE Adv Paper 1',
            status: 'done',
            completedAt: parse(mockDay).toISOString(),
            score: 228,
            maxScore: 300,
        }];

        await mod.idbSet('jeemax_solved_by_date_v1', ledger);
        await mod.idbSet('jeemax_daily_history', Object.values(ledger));
        await mod.idbSet('jeemax_solved', { physics: 16, chemistry: 14, maths: 15 });
        await mod.idbSet('jeemax_study_secs', { physics: 3800, chemistry: 3100, maths: 3500 });
        await mod.idbSet('jeemax_question_bank', bank);
        await mod.idbSet('jeemax_mocks', mocks);
        await mod.idbSet('jeemax_date', today);

        const hbRec = {
            version: 1,
            reservoirHours: 16.4,
            lastTickAt: Date.now(),
            highWaterMark: Date.now(),
            seededAt: Date.now() - 28 * 86400000,
            lastParity: 0.94,
            flatlined: false,
            daily: {
                date: today,
                units: { physics: 16, chemistry: 14, maths: 15 },
                effectiveUnits: { physics: 16, chemistry: 14, maths: 15 },
                morningRawUnits: { physics: 10, chemistry: 8, maths: 9 },
                pactMins: 215,
                creditedIds: [],
                creditedPactHours: 3.1,
                creditedSubjHours: { physics: 2.4, chemistry: 2.1, maths: 2.25 },
            },
            leash: {
                epoch: 4,
                floors: { physics: 20, chemistry: 20, maths: 20 },
                pendingDays: hbHistory.slice(-5),
                history: hbHistory,
                lastCalibration: null,
            },
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(hbRec));
        await mod.idbSet('jeemax_heartbeat_v1', hbRec);
    });

    console.log('── [3] Boot Heartbeat Void & Capture Idle State ──');
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-01-heartbeat.png') });

    const hintVisible = await page.evaluate(() => {
        const el = document.getElementById('hb-hold-hint');
        const dial = document.getElementById('hb-dial');
        const pills = Array.from(document.querySelectorAll('.hb-util .hb-pill-btn')).map(b => b.textContent.trim());
        return {
            hintOk: !!el && parseFloat(getComputedStyle(el).opacity) > 0.5,
            dialOk: !!dial && dial.querySelectorAll('.hb-dial-cardinal').length === 4,
            pills,
        };
    });
    check(hintVisible.hintOk && hintVisible.dialOk && hintVisible.pills.length === 3,
        `Optical dial bezel (4 Vibe detents), micro-hint & clean 3-pill top bar (${hintVisible.pills.join(' · ')}) visible after boot`);

    console.log('── [3b] Optical Dial: Rotate to Switch Vibe & Tap Center to Toggle Mute ──');
    // Drag horizontally across the manifold (>140px -> >50° snap) to rotate APERTURE -> AETHER
    await page.mouse.move(620, 450);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++) {
        await page.mouse.move(620 + step * 20, 450);
        await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-01b-dial-aether.png') });
    const afterRotate = await page.evaluate(() => ({
        dial: window.Heartbeat?.getDialState(),
        name: document.getElementById('hb-dial-name')?.textContent,
        vibeAttr: document.getElementById('hb-dial')?.getAttribute('data-vibe'),
    }));
    check(afterRotate.dial?.vibe === 'aether' && afterRotate.name === 'AETHER' && afterRotate.vibeAttr === 'aether' && Math.round(afterRotate.dial?.targetAngle) === 90,
        `Rotating manifold snapped cleanly APERTURE → AETHER (angle=${afterRotate.dial?.angle?.toFixed(1)}°, target=${afterRotate.dial?.targetAngle}°)`);

    // Tap center of dial -> mutes audio cleanly & shows muted bezel state
    await page.mouse.click(720, 450);
    await page.waitForTimeout(260);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-01c-dial-muted.png') });
    const afterMuteTap = await page.evaluate(() => ({
        enabled: window.HeartbeatAudio?.isEnabled(),
        name: document.getElementById('hb-dial-name')?.textContent,
        mutedCls: document.getElementById('hb-dial')?.classList.contains('is-muted'),
    }));
    check(afterMuteTap.enabled === false && afterMuteTap.name === 'MUTED' && afterMuteTap.mutedCls === true,
        'Tapping center dial toggles Audio OFF with hushed dashed standby bezel');

    // Tap center again -> restores Audio ON
    await page.mouse.click(720, 450);
    await page.waitForTimeout(220);
    const afterUnmuteTap = await page.evaluate(() => ({
        enabled: window.HeartbeatAudio?.isEnabled(),
        name: document.getElementById('hb-dial-name')?.textContent,
        mutedCls: document.getElementById('hb-dial')?.classList.contains('is-muted'),
    }));
    check(afterUnmuteTap.enabled === true && afterUnmuteTap.name === 'AETHER' && afterUnmuteTap.mutedCls === false,
        'Second center tap restores Audio ON cleanly back to AETHER');

    console.log('── [4] Press-and-Hold Early Release (Micro-Disintegration Snap-Back) ──');
    await page.mouse.move(720, 450);
    await page.mouse.down();
    await page.waitForTimeout(360);
    const midEarly = await page.evaluate(() => ({
        telemetry: window.Heartbeat.getHoldTelemetry(),
        holdingClass: document.getElementById('heartbeat-void')?.classList.contains('hb-holding'),
        reticleActive: document.getElementById('hb-hold-reticle')?.classList.contains('is-active'),
    }));
    await page.mouse.up();
    await page.waitForTimeout(350);
    const afterCancel = await page.evaluate(() => ({
        isOpen: window.Heartbeat.isChronicleOpen(),
        telemetry: window.Heartbeat.getHoldTelemetry(),
    }));
    check(midEarly.telemetry.holding && midEarly.telemetry.disintegrate > 0.08 && midEarly.reticleActive,
        `Early hold engages subtle micro-disintegration (${midEarly.telemetry.disintegrate.toFixed(2)}) & SVG hold reticle`);
    check(!afterCancel.isOpen && afterCancel.telemetry.disintegrate < 0.15,
        `Releasing early cancels cleanly without opening Chronicle and snaps back (disintegrate=${afterCancel.telemetry.disintegrate.toFixed(3)})`);

    console.log('── [5] Full Press-and-Hold -> Micro-Disintegration -> Opens 3D Helix Chronicle ──');
    await page.mouse.move(720, 450);
    await page.mouse.down();
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-02-disintegrating.png') });
    await page.waitForTimeout(550);
    await page.mouse.up();

    await page.waitForFunction(() => window.Heartbeat?.isChronicleOpen() === true, null, { timeout: 5000 });
    await page.waitForTimeout(850); // allow 3D helix bloom & aperture parting to settle
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-03-helix-3d.png') });

    const helixSnap = await page.evaluate(() => {
        const snap = window.ProgressChronicle?.getSnapshot();
        const tel = window.Heartbeat?.getHoldTelemetry();
        const canvas = document.getElementById('hb-chronicle-canvas');
        const layer = document.getElementById('hb-chronicle-layer');
        return {
            snap,
            tel,
            layerVisible: layer && !layer.hidden && layer.classList.contains('is-visible'),
            canvasW: canvas?.width || 0,
            canvasH: canvas?.height || 0,
            summaryText: document.getElementById('hb-chr-summary')?.textContent || '',
            dayBadge: document.getElementById('hb-chr-day-badge')?.textContent || '',
            valP: document.getElementById('hb-chr-val-p')?.textContent || '',
            valTot: document.getElementById('hb-chr-val-tot')?.textContent || '',
        };
    });
    check(helixSnap.layerVisible && helixSnap.snap.isOpen && helixSnap.tel.aperture > 0.75,
        `Full hold parted Aizawa aperture (${helixSnap.tel.aperture.toFixed(2)}) and opened 3D Chronicle`);
    check(helixSnap.snap.totalDays === 28 && helixSnap.dayBadge === 'DAY 28' && helixSnap.valP === '16' && helixSnap.valTot === '45',
        `Loaded all 28 chronological days accurately (${helixSnap.summaryText} · Today=${helixSnap.valTot})`);
    check(helixSnap.canvasW >= 1440 && helixSnap.canvasH >= 900,
        `3D Chronicle canvas mounted at full viewport (${helixSnap.canvasW}×${helixSnap.canvasH})`);

    console.log('── [6] Morph Lens HELIX -> MONOLITH & Day Scrubber / Replay / Subject Filter ──');
    await page.click('[data-chr-lens="monolith"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOT_DIR, 'chronicle-04-monolith-3d.png') });

    const monolithState = await page.evaluate(() => window.ProgressChronicle?.getSnapshot());
    check(monolithState.lens === 'monolith', 'Switched smoothly to MONOLITH 3D Calendar Skyline lens');

    // Scrub directly to the Mock Exam peak day (index 24 = Day 25, 3 days before Today)
    await page.evaluate(() => {
        const slider = document.getElementById('hb-chr-slider');
        slider.value = '24';
        slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(260);
    const mockDayReadout = await page.evaluate(() => ({
        badge: document.getElementById('hb-chr-day-badge')?.textContent || '',
        tags: document.getElementById('hb-chr-day-tags')?.innerText || '',
        tot: document.getElementById('hb-chr-val-tot')?.textContent || '',
        meta: document.getElementById('hb-chr-day-meta')?.textContent || '',
    }));
    check(mockDayReadout.badge === 'DAY 25' && mockDayReadout.tags.includes('MOCK 228/300') && mockDayReadout.tot === '77',
        `Day scrubber selects DAY 25 with exact stats & Mock milestone (${mockDayReadout.tags} · ${mockDayReadout.tot} solved)`);

    // Test Replay start -> interrupt -> close back to Heartbeat
    await page.click('#hb-chr-replay-btn');
    await page.waitForTimeout(240);
    const replayActive = await page.evaluate(() => window.ProgressChronicle?.getSnapshot()?.replaying);
    check(replayActive === true, 'Chronological day-by-day REPLAY activates smoothly');
    await page.click('#hb-chr-replay-btn');
    await page.waitForTimeout(120);

    // Switch back to Helix + filter Physics
    await page.click('[data-chr-lens="helix"]');
    await page.click('[data-chr-subj="physics"]');
    await page.waitForTimeout(250);
    const subjState = await page.evaluate(() => window.ProgressChronicle?.getSnapshot()?.subjectFilter);
    check(subjState === 'physics', 'Subject focus filter switches cleanly to Physics');

    // Close via ← HEARTBEAT button -> verifies smooth fold back into beating Heartbeat
    await page.click('#hb-chr-close-btn');
    await page.waitForTimeout(750);
    const closedState = await page.evaluate(() => ({
        isOpen: window.Heartbeat?.isChronicleOpen(),
        layerHidden: document.getElementById('hb-chronicle-layer')?.hidden,
        tel: window.Heartbeat?.getHoldTelemetry(),
        voidHasClass: document.getElementById('heartbeat-void')?.classList.contains('hb-chronicle-open'),
    }));
    check(!closedState.isOpen && closedState.layerHidden && !closedState.voidHasClass && closedState.tel.aperture < 0.15,
        `Closing Chronicle folds cleanly back into the beating Heartbeat (aperture=${closedState.tel.aperture.toFixed(3)})`);

    check(errors.length === 0, `Zero uncaught runtime errors (${errors.length}${errors.length ? ': ' + errors.join(' | ') : ''})`);
} finally {
    await browser.close();
    server.close();
}

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
