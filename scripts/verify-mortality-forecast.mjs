// End-to-end Playwright verification for EXPECTED DEATH & Circadian Window Disclaimer Engine
// Run: node scripts/verify-mortality-forecast.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8801;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = `http://127.0.0.1:${PORT}/index.html`;

const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
    '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
    '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg',
};

const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
        let p = decodeURIComponent((req.url || '/').split('?')[0]);
        if (p === '/__offline_gap') {
            res.writeHead(200, { 'Content-Type': 'text/html' });
            res.end('<!doctype html><html><head><link rel="icon" href="data:,"></head><body>offline</body></html>');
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

try {
    console.log('── [1] Boot & Live UI / Non-Overlap Checks (1440x900) ──');
    // Seed a clean Cycle 1 Day 1 Live Fire state (with rolloutId stamped) so Live Fire Void HUD & forecast tests run cleanly
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const today = mod.todayLocalKey(new Date(now));
        const raw = {
            version: 1,
            reservoirHours: 18.0,
            lastTickAt: now,
            highWaterMark: now,
            seededAt: now,
            lastParity: 1.0,
            flatlined: false,
            integrityTokenRedeemed: true,
            integrityNoticeSeen: true,
            bonus5hTokenRedeemed: true,
            bonus5hNoticeSeen: true,
            daily: {
                date: today,
                units: { physics: 0, chemistry: 0, maths: 0 },
                effectiveUnits: { physics: 0, chemistry: 0, maths: 0 },
                morningRawUnits: { physics: 0, chemistry: 0, maths: 0 },
                incubatedCount: { physics: 0, chemistry: 0, maths: 0 },
                easyUnits: { physics: 0, chemistry: 0, maths: 0 },
                recentSolveTs: { physics: [], chemistry: [], maths: [] },
                recentFastWrongTs: [],
                sprayLockUntil: 0,
                pactMins: 0,
                creditedIds: [],
                creditedPactHours: 0,
                creditedSubjHours: { physics: 0, chemistry: 0, maths: 0 },
            },
            leash: { epoch: 1, floors: { physics: 20, chemistry: 20, maths: 20 }, pendingDays: [], history: [], lastCalibration: null },
            mesocycle: { anchorDate: today, resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now },
            sleep: { mode: 'auto', flexSinceNight: null, active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] },
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#hb-mortality-hud', { timeout: 10000 });

    const bootingPointer = await page.evaluate(() => {
        const el = document.getElementById('hb-mortality-hud');
        return getComputedStyle(el).pointerEvents;
    });
    check(bootingPointer === 'none', '#hb-mortality-hud is non-interactive during .hb-booting');

    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(950);

    const desktopUi = await page.evaluate(() => {
        const hud = document.getElementById('hb-mortality-hud');
        const util = document.querySelector('.hb-util');
        const dial = document.getElementById('hb-dial');
        const readout = document.getElementById('hb-dial-readout');
        const hb = hud.getBoundingClientRect();
        const ub = util.getBoundingClientRect();
        const rb = readout.getBoundingClientRect();
        const overlaps = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        const cx = 720, cy = 450;
        const coversCenter = cx >= hb.left && cx <= hb.right && cy >= hb.top && cy <= hb.bottom;
        const svg = document.querySelector('#hb-mort-diagram svg.hb-mort-spark');
        const svgPaths = svg ? Array.from(svg.querySelectorAll('path')).map(p => p.getAttribute('d') || '') : [];
        const bars = document.querySelectorAll('#hb-mort-bars .hb-mort-bar-item').length;
        return {
            visible: getComputedStyle(hud).opacity === '1' && hb.width > 120 && hb.height > 30,
            stamp: document.getElementById('hb-mort-stamp')?.textContent?.trim(),
            win: document.getElementById('hb-mort-window')?.textContent?.trim(),
            disc: document.getElementById('hb-mort-disclaimer')?.textContent?.trim(),
            hasSparkSvg: !!svg && svgPaths.length >= 2,
            sparkNoNaN: svgPaths.every(d => !d.includes('NaN') && !d.includes('undefined')),
            bars,
            overlapsUtil: overlaps(hb, ub),
            overlapsReadout: overlaps(hb, rb),
            coversCenter,
            hasDial: !!dial,
        };
    });
    check(desktopUi.visible && desktopUi.stamp && desktopUi.win && desktopUi.disc,
        `Desktop Void HUD renders live readout (${desktopUi.stamp} | ${desktopUi.win})`);
    check(desktopUi.hasSparkSvg && desktopUi.sparkNoNaN && desktopUi.bars === 3,
        `Desktop Void HUD renders fork SVG diagram (${desktopUi.bars} subject gauges, zero NaN)`);
    check(!desktopUi.overlapsUtil && !desktopUi.overlapsReadout && !desktopUi.coversCenter,
        'Desktop #hb-mortality-hud does not overlap .hb-util, #hb-dial-readout, or dial center (720,450)');
    await page.screenshot({ path: path.join(ROOT, '.qa-shots', 'mortality-desktop.png') });

    // Click #hb-mortality-hud -> opens Vitals modal with #hb-forecast-panel populated
    await page.click('#hb-mortality-hud');
    await page.waitForSelector('#heartbeat-vitals-overlay:not([hidden])');
    const panelInfo = await page.evaluate(() => {
        const p = document.getElementById('hb-forecast-panel');
        const chart = p ? p.querySelector('svg.hb-fc-chart') : null;
        const chartPaths = chart ? Array.from(chart.querySelectorAll('path')).map(el => el.getAttribute('d') || '') : [];
        return {
            exists: !!p,
            text: p ? p.innerText : '',
            hasChartSvg: !!chart && chartPaths.length >= 3,
            chartNoNaN: chartPaths.every(d => !d.includes('NaN') && !d.includes('undefined')),
            eodBars: p ? p.querySelectorAll('.hb-fc-eod-row').length : 0,
        };
    });
    check(panelInfo.exists && panelInfo.hasChartSvg && panelInfo.chartNoNaN && panelInfo.eodBars === 3 && panelInfo.text.includes('EXPECTED DEATH') && panelInfo.text.includes('IF WINDOW DONE') && panelInfo.text.includes('HARD MAX IF MISSED'),
        'Clicking #hb-mortality-hud opens Vitals with SVG survival curve & 3 EOD comparison bars (zero NaN)');
    await page.screenshot({ path: path.join(ROOT, '.qa-shots', 'mortality-vitals.png') });
    await page.click('#hb-vitals-close');

    // Capture a doomed-state preview by draining reservoir to 1.5h via offline page & reloading
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 1.5;
        raw.lastTickAt = Date.now();
        raw.highWaterMark = Date.now();
        raw.integrityNoticeSeen = true;
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        const mod = await import('./storage.js');
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(950);
    const doomedSev = await page.evaluate(() => document.getElementById('hb-mortality-hud')?.getAttribute('data-severity'));
    check(doomedSev === 'doomed', `Doomed 1.5h state renders data-severity="doomed" on Void HUD (got ${doomedSev})`);
    await page.screenshot({ path: path.join(ROOT, '.qa-shots', 'mortality-doomed.png') });

    // Activating Pact -> severity="frozen" and document.title shows PACT FROZEN
    const pactFrozenState = await page.evaluate(() => {
        window._pomoRunning = true;
        document.body.classList.add('pomo-active');
        window.Heartbeat.tickClock(Date.now());
        // trigger immediate HUD refresh via openVitals/closeVitals or solve-less refresh
        window.Heartbeat.openVitals();
        window.Heartbeat.closeVitals();
        const hud = document.getElementById('hb-mortality-hud');
        const sev = hud?.getAttribute('data-severity');
        const stamp = document.getElementById('hb-mort-stamp')?.textContent?.trim();
        const title = document.title;
        window._pomoRunning = false;
        document.body.classList.remove('pomo-active');
        return { sev, stamp, title };
    });
    check(pactFrozenState.sev === 'frozen' && pactFrozenState.stamp === 'PAUSED · PACT' && pactFrozenState.title.includes('PACT FROZEN'),
        `Active Pact sets data-severity="frozen", stamp="PAUSED · PACT", and title="${pactFrozenState.title}"`);

    console.log('── [2] Mobile Viewport Non-Overlap Check (390x844) ──');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const mobileUi = await page.evaluate(() => {
        const hud = document.getElementById('hb-mortality-hud');
        const util = document.querySelector('.hb-util');
        const readout = document.getElementById('hb-dial-readout');
        const hb = hud.getBoundingClientRect();
        const ub = util.getBoundingClientRect();
        const rb = readout.getBoundingClientRect();
        const overlaps = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        return {
            hb, ub, rb,
            overlapsUtil: overlaps(hb, ub),
            overlapsReadout: overlaps(hb, rb),
        };
    });
    check(!mobileUi.overlapsUtil && !mobileUi.overlapsReadout,
        `Mobile 390x844 #hb-mortality-hud clear of .hb-util (bottom ${Math.round(mobileUi.ub.bottom)} vs top ${Math.round(mobileUi.hb.top)}) & #hb-dial-readout (bottom ${Math.round(mobileUi.hb.bottom)} vs top ${Math.round(mobileUi.rb.top)})`);
    await page.screenshot({ path: path.join(ROOT, '.qa-shots', 'mortality-mobile.png') });

    console.log('── [3] Pure Forecast Engine Math & Counterfactual Verification ──');
    const mathResults = await page.evaluate(async () => {
        const hb = await import('./heartbeat.js');
        const st = await import('./storage.js');

        // Helper for local timestamp on a fixed base date (2026-06-15, well clear of DST issues)
        const mkTime = (dayOffset, hr, min = 0) => new Date(2026, 5, 15 + dayOffset, hr, min, 0, 0).getTime();

        // A. advanceWakingMs exact round-trip across sleep freeze & multi-day spans
        const tStart = mkTime(0, 21, 0); // 21:00
        const tAfter6h = hb.advanceWakingMs(tStart, 6.0); // 3h today (21->24), sleep 00->08, 3h tomorrow -> 11:00
        const drained6h = hb.computeDrainableMs(tStart, tAfter6h) / 3600000;
        const tAfter20h = hb.advanceWakingMs(mkTime(0, 10, 0), 20.0);
        const drained20h = hb.computeDrainableMs(mkTime(0, 10, 0), tAfter20h) / 3600000;

        // Seed 5 prior days (June 10..14) with evening-only records (15:00-22:00)
        const leashHistory = [];
        const questionBank = [];
        for (let d = -5; d <= -1; d++) {
            const dt = new Date(2026, 5, 15 + d, 12, 0, 0, 0);
            const dk = st.todayLocalKey(dt);
            leashHistory.push({
                date: dk,
                units: { physics: 10, chemistry: 10, maths: 10 },
                pactMins: 60,
                floors: { physics: 20, chemistry: 20, maths: 20 },
            });
            for (const s of ['physics', 'chemistry', 'maths']) {
                for (let k = 0; k < 10; k++) {
                    const hr = k < 4 ? 15 : 19; // 4u in 14-17, 6u in 17-24
                    questionBank.push({
                        id: `hist-${d}-${s}-${k}`,
                        subject: s,
                        status: 'solved',
                        qElo: 1450,
                        qEloSource: 'gem-stamped',
                        extractedText: `Historical benchmark problem ${d} ${s} #${k} with sufficient detail.`,
                        historyLogs: [{
                            result: 'correct',
                            timestamp: new Date(2026, 5, 15 + d, hr, 15, 0, 0).toISOString(),
                        }],
                    });
                }
            }
        }

        const makeVitals = (nowMs, reservoirHours, units = { physics: 0, chemistry: 0, maths: 0 }, mornRaw = { physics: 0, chemistry: 0, maths: 0 }, pactMins = 0) => {
            const floors = { physics: 20, chemistry: 20, maths: 20 };
            const caps = { physics: 26, chemistry: 26, maths: 26 };
            const credSubj = {
                physics: Math.min(3.9, units.physics * 0.15),
                chemistry: Math.min(3.9, units.chemistry * 0.15),
                maths: Math.min(3.9, units.maths * 0.15),
            };
            const minP = Math.min(units.physics / 20, units.chemistry / 20, units.maths / 20);
            const credPact = Math.min(280, pactMins) * (4 / 240) * (0.25 + 0.75 * minP);
            return {
                reservoirHours,
                maxReservoirHours: 18,
                reservoirRatio: reservoirHours / 18,
                frozen: false,
                pactFrozen: false,
                sleepFrozen: new Date(nowMs).getHours() < 8,
                freezeReason: new Date(nowMs).getHours() < 8 ? 'sleep' : null,
                circadian: hb.getCircadianContext(nowMs, { fromExplicitNow: true }),
                flatlined: reservoirHours <= 0,
                speed: 0.5,
                luminescence: 0.5,
                persistence: 0.5,
                klsrPersistence: 0.5,
                klsrLuminescence: 1.0,
                spread: 0.25,
                spectrum: hb.interpolateSpectrum(reservoirHours),
                parity: 1,
                minP,
                pactMultiplier: 0.25 + 0.75 * minP,
                lockedPactHours: 0,
                weakestSubject: 'Physics',
                units,
                effectiveUnits: { ...units },
                morningRawUnits: mornRaw,
                totalUnits: units.physics + units.chemistry + units.maths,
                pactMins,
                creditedPactHours: credPact,
                creditedSubjHours: credSubj,
                creditedHoursToday: credSubj.physics + credSubj.chemistry + credSubj.maths + credPact,
                leash: {
                    epoch: 1,
                    dayInEpoch: 6,
                    epochDays: 7,
                    pendingCount: 5,
                    floors,
                    caps,
                    hoursPerUnit: { physics: 0.15, chemistry: 0.15, maths: 0.15 },
                    totalTarget: 60,
                    trailingAvgs: null,
                    projectedFloors: floors,
                    lastCalibration: null,
                },
            };
        };

        // B. Morning x1.20 (11:00) with 5d records + reservoir 10h
        const fMorningOk = hb.getMortalityForecast(mkTime(0, 11, 0), {
            vitals: makeVitals(mkTime(0, 11, 0), 10.0),
            leashHistory,
            questionBank,
        });

        // C. Morning x1.20 (11:00) with reservoir 2.0h (< 3.0h to 14:00) -> flatlinesBeforeWindowEnd
        const fMorningDoomed = hb.getMortalityForecast(mkTime(0, 11, 0), {
            vitals: makeVitals(mkTime(0, 11, 0), 2.0),
            leashHistory,
            questionBank,
        });

        // D. Neutral x1.00 (16:00) with 0/0/0 -> circadian 14:00-00:00, missing 00:00 loses full 11.70h cap
        const fNeutralCap = hb.getMortalityForecast(mkTime(0, 16, 0), {
            vitals: makeVitals(mkTime(0, 16, 0), 10.0),
            leashHistory: [],
            questionBank: [],
        });

        // E. Morning x1.20 (11:00) with 14/14/14 (0 morning raw) and 6.0h reservoir -> questionsAloneDoomed, Pact can save
        const fNeutralQDoomed = hb.getMortalityForecast(mkTime(0, 11, 0), {
            vitals: makeVitals(mkTime(0, 11, 0), 6.0, { physics: 14, chemistry: 14, maths: 14 }, { physics: 0, chemistry: 0, maths: 0 }),
            leashHistory: [],
            questionBank: [],
        });

        // F. Neutral x1.00 (16:00) with 0.5h reservoir -> noQuestionsCanSave (wipes at 16:30 before 00:00)
        const fNeutralHardDoom = hb.getMortalityForecast(mkTime(0, 16, 0), {
            vitals: makeVitals(mkTime(0, 16, 0), 0.5),
            leashHistory: [],
            questionBank: [],
        });

        // G. Neutral x1.00 (21:00) with 2.0h reservoir -> wipes at 23:00 before 00:00
        const fEveningDoom = hb.getMortalityForecast(mkTime(0, 21, 0), {
            vitals: makeVitals(mkTime(0, 21, 0), 2.0),
            leashHistory: [],
            questionBank: [],
        });

        // H. Neutral x1.00 (21:00) with 6.0h reservoir -> eodIfMissedPace ~ 3.0h, missedWindowDeathMs = tomorrow 11:00
        const fEvening6h = hb.getMortalityForecast(mkTime(0, 21, 0), {
            vitals: makeVitals(mkTime(0, 21, 0), 6.0),
            leashHistory: [],
            questionBank: [],
        });
        const tomorrow1100 = mkTime(1, 11, 0);

        // I. Pre-morning 04:30 with normal multi-day history (runway > 36h) -> isPreMorningWait & calm
        const calmLeash = [];
        for (let d = -5; d <= -1; d++) {
            calmLeash.push({
                date: st.todayLocalKey(new Date(2026, 5, 15 + d, 12, 0, 0, 0)),
                units: { physics: 20, chemistry: 20, maths: 20 },
                pactMins: 240,
                floors: { physics: 20, chemistry: 20, maths: 20 },
            });
        }
        const fPreMorning = hb.getMortalityForecast(mkTime(0, 4, 30), {
            vitals: makeVitals(mkTime(0, 4, 30), 12.0),
            leashHistory: calmLeash,
            questionBank: [],
        });

        // J. Secured & sustaining pace (15:00 with 24/24/24 + 240m Pact + sustaining 7d records)
        const sustainLeash = [];
        for (let d = -5; d <= -1; d++) {
            sustainLeash.push({
                date: st.todayLocalKey(new Date(2026, 5, 15 + d, 12, 0, 0, 0)),
                units: { physics: 26, chemistry: 26, maths: 26 },
                pactMins: 280,
                floors: { physics: 20, chemistry: 20, maths: 20 },
            });
        }
        const fSustaining = hb.getMortalityForecast(mkTime(0, 15, 0), {
            vitals: makeVitals(mkTime(0, 15, 0), 16.0, { physics: 24, chemistry: 24, maths: 24 }, { physics: 14, chemistry: 14, maths: 14 }, 240),
            leashHistory: sustainLeash,
            questionBank: [],
        });

        return {
            tAfter6hHour: new Date(tAfter6h).getHours(),
            tAfter6hDay: new Date(tAfter6h).getDate(),
            drained6h,
            drained20h,
            fMorningOk,
            fMorningDoomed,
            fNeutralCap,
            fNeutralQDoomed,
            fNeutralHardDoom,
            fEveningDoom,
            fEvening6h,
            tomorrow1100,
            fPreMorning,
            fSustaining,
        };
    });

    check(Math.abs(mathResults.drained6h - 6.0) < 0.01 && mathResults.tAfter6hHour === 11 && mathResults.tAfter6hDay === 16 && Math.abs(mathResults.drained20h - 20.0) < 0.01,
        `advanceWakingMs round-trips exact waking hours & skips 00:00–08:00 sleep freeze (21:00+6h -> day 16 at 11:00)`);

    check(mathResults.fMorningOk.windowRemUnits.physics === 14 && mathResults.fMorningOk.windowRemUnits.chemistry === 14 && mathResults.fMorningOk.windowRemUnits.maths === 14
        && mathResults.fMorningOk.paceSource === 'records' && mathResults.fMorningOk.recordDaysCount === 5,
        `Morning x1.20 (11:00) computes 14.0u P/C/M quota & uses 5-day records (${mathResults.fMorningOk.eodIfMissedPace.toFixed(2)}h missed EOD vs ${mathResults.fMorningOk.eodIfWindowCompleted.toFixed(2)}h secured)`);

    check(mathResults.fMorningDoomed.flatlinesBeforeWindowEnd === true
        && mathResults.fMorningDoomed.noQuestionsCanSave === true
        && mathResults.fMorningDoomed.severity === 'doomed'
        && mathResults.fMorningDoomed.disclaimerLine.includes('NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS'),
        'Morning (11:00) with 2.0h reservoir flags flatlinesBeforeWindowEnd & NO AMOUNT OF QUESTIONS CAN PREVENT DATA LOSS');

    check(mathResults.fNeutralCap.circadian.multiplier === 1.00 && mathResults.fNeutralCap.circadian.label === '14:00–00:00' && Math.abs(mathResults.fNeutralCap.permanentCapLostHours - 11.70) < 0.05,
        `Neutral (16:00) 0/0/0 spans 14:00–00:00 at x1.00 with permanentCapLostHours = ${mathResults.fNeutralCap.permanentCapLostHours.toFixed(2)}h`);

    check(mathResults.fNeutralQDoomed.questionsAloneDoomed === true && mathResults.fNeutralQDoomed.noQuestionsCanSave === false && mathResults.fNeutralQDoomed.maxEodAbsolute > 0,
        `Morning (11:00) 14/14/14 @ 6.0h flags questionsAloneDoomed (Q-only ${mathResults.fNeutralQDoomed.maxEodQuestionsOnlyRaw.toFixed(2)}h <= 0) while Pact saves (${mathResults.fNeutralQDoomed.maxEodAbsolute.toFixed(2)}h)`);

    check(mathResults.fNeutralHardDoom.flatlinesBeforeWindowEnd === true && mathResults.fNeutralHardDoom.noQuestionsCanSave === true,
        'Neutral (16:00) @ 0.5h flags noQuestionsCanSave (wipes at 16:30 before 00:00)');

    check(mathResults.fEveningDoom.flatlinesBeforeWindowEnd === true && mathResults.fEveningDoom.noQuestionsCanSave === true && mathResults.fEveningDoom.missedStamp.includes('23:00'),
        `Neutral (21:00) @ 2.0h flags flatlinesBeforeWindowEnd & wipe at ${mathResults.fEveningDoom.missedStamp}`);

    check(mathResults.fEvening6h.circadian.multiplier === 1.00 && Math.abs(mathResults.fEvening6h.eodIfMissedPace - 3.0) < 0.05 && Math.abs(mathResults.fEvening6h.missedWindowDeathMs - mathResults.tomorrow1100) < 60000,
        `Neutral (21:00) @ 6.0h pays x1.00, projects EOD ${mathResults.fEvening6h.eodIfMissedPace.toFixed(2)}h and wipe ${mathResults.fEvening6h.missedStamp}`);

    check(mathResults.fPreMorning.circadian.isPreMorningWait === true && mathResults.fPreMorning.noQuestionsCanSave === false && mathResults.fPreMorning.severity === 'calm',
        'Pre-morning (04:30) sets isPreMorningWait=true and calm severity');

    check(mathResults.fSustaining.windowSecured === true && mathResults.fSustaining.isSustaining === true && mathResults.fSustaining.paceDeathMs === null && mathResults.fSustaining.severity === 'calm',
        `Sustaining pace & secured window shows STABLE (${mathResults.fSustaining.deathLabel})`);

    check(errors.length === 0, `Zero console/page errors (${errors.length} errors)`);
    if (errors.length > 0) console.error('Errors:', errors);

    console.log('── [4] Token Claim Removal & Claimed-Effect Preservation Verification ──');
    // Fresh user: no token banners, no claim buttons in Vitals or Integrity overlay, and claim APIs locked
    const freshCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const freshPage = await freshCtx.newPage();
    freshPage.on('pageerror', (e) => errors.push('fresh pageerror: ' + String(e)));
    await freshPage.goto(BASE, { waitUntil: 'domcontentloaded' });
    await freshPage.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await freshPage.waitForTimeout(400);
    await freshPage.click('#hb-vitals-btn');
    await freshPage.waitForSelector('#heartbeat-vitals-overlay:not([hidden])');
    const noAccessFresh = await freshPage.evaluate(() => {
        const beforeHrs = window.Heartbeat.getVitals().reservoirHours;
        const r5 = window.Heartbeat.redeemBonus5hToken();
        const r1 = window.Heartbeat.redeemIntegrityToken();
        const afterHrs = window.Heartbeat.getVitals().reservoirHours;
        window.Heartbeat.openIntegrityBriefing();
        const res = {
            hasBonusBanner: Boolean(document.getElementById('heartbeat-bonus5h-banner')),
            hasIntBanner: Boolean(document.getElementById('heartbeat-integrity-banner')),
            hasVitalsB5hBtn: Boolean(document.getElementById('hb-vitals-b5h-claim-btn')),
            hasVitalsIntBtn: Boolean(document.getElementById('hb-vitals-claim-btn')),
            hasIntModalClaimBtn: Boolean(document.getElementById('hb-int-claim-btn')),
            r5,
            r1,
            beforeHrs,
            afterHrs,
            b5Status: window.Heartbeat.getBonus5hStatus(),
            intStatus: window.Heartbeat.getIntegrityStatus(),
        };
        window.Heartbeat.closeIntegrityBriefing();
        return res;
    });
    await freshPage.click('#hb-vitals-close');
    check(!noAccessFresh.hasBonusBanner && !noAccessFresh.hasIntBanner && !noAccessFresh.hasVitalsB5hBtn && !noAccessFresh.hasVitalsIntBtn && !noAccessFresh.hasIntModalClaimBtn,
        'All token claim banners & buttons are removed from Void, Vitals, and Integrity Rules');
    check(noAccessFresh.r5.redeemed === false && noAccessFresh.r5.reason === 'claims-closed' && noAccessFresh.r1.redeemed === false && noAccessFresh.r1.reason === 'claims-closed' && Math.abs(noAccessFresh.afterHrs - noAccessFresh.beforeHrs) < 0.001 && noAccessFresh.b5Status.claimEnabled === false && noAccessFresh.intStatus.claimEnabled === false,
        'Programmatic redeemBonus5hToken() & redeemIntegrityToken() are permanently closed');

    // Existing user who already claimed tokens keeps full boosted reservoir (>18h, e.g. 23.0h) with zero claim UI
    await freshPage.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await freshPage.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const today = mod.todayLocalKey(new Date(now));
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 23.0;
        raw.integrityTokenRedeemed = true;
        raw.integrityNoticeSeen = true;
        raw.bonus5hTokenRedeemed = true;
        raw.bonus5hNoticeSeen = true;
        raw.mesocycle = { anchorDate: today, resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now };
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await freshPage.goto(BASE, { waitUntil: 'domcontentloaded' });
    await freshPage.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    const preservedClaim = await freshPage.evaluate(() => ({
        hrs: window.Heartbeat.getVitals().reservoirHours,
        b5: window.Heartbeat.getBonus5hStatus(),
        intS: window.Heartbeat.getIntegrityStatus(),
        hasBonusBanner: Boolean(document.getElementById('heartbeat-bonus5h-banner')),
        r5: window.Heartbeat.redeemBonus5hToken(),
    }));
    check(preservedClaim.hrs >= 22.95 && preservedClaim.hrs <= 23.05 && preservedClaim.b5.redeemed === true && preservedClaim.intS.redeemed === true && !preservedClaim.hasBonusBanner && preservedClaim.r5.reason === 'claims-closed',
        `Previously claimed 23.00h token balance preserved intact on reload (got ${preservedClaim.hrs.toFixed(2)}h, claims disabled)`);
    await freshCtx.close();
} finally {
    await browser.close().catch(() => {});
    server.close();
}

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0 || errors.length > 0) process.exit(1);
