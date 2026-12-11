// End-to-end Playwright verification for 3:1 Permadeath Mesocycle (70% Deload) & Floating 8h Sleep Seal
// Run: node scripts/verify-mesocycle-sleep.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8802;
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
    console.log('── [0] Launch Deload Rollout Migration (Fresh, Pre-Update, Idempotence) ──');
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(300);

    await page.click('#hb-vitals-btn');
    await page.waitForSelector('#heartbeat-vitals-overlay:not([hidden])');
    const freshLaunch = await page.evaluate(() => ({
        meso: window.Heartbeat.getMesocycleStatus(),
        stateMeso: window.Heartbeat.getState().mesocycle,
        hudAbsent: !document.getElementById('hb-mortality-hud'),
        sleepHidden: Boolean(document.getElementById('hb-sleep-btn')?.hidden),
        vitalsClock: document.getElementById('hb-vitals-clock')?.textContent?.trim(),
        vitalsWeek: document.getElementById('hb-vitals-week')?.textContent?.trim(),
        fluxHidden: Boolean(document.getElementById('hb-vitals-flux-card')?.hidden),
    }));
    await page.click('#hb-vitals-close');

    check(freshLaunch.meso.isDeload === true && freshLaunch.meso.dayInPhase === 1 && freshLaunch.meso.timersHidden === true && freshLaunch.stateMeso.rolloutId === 'deload-launch-v1' && freshLaunch.hudAbsent && freshLaunch.sleepHidden && freshLaunch.vitalsClock === 'DELOAD WEEK' && freshLaunch.vitalsWeek === 'WEEK 4 · DELOAD' && freshLaunch.fluxHidden,
        `Fresh launch immediately starts on Deload Day 1/7 ("${freshLaunch.vitalsClock}", "${freshLaunch.vitalsWeek}", rolloutId=${freshLaunch.stateMeso.rolloutId})`);

    // Pre-update existing user on Day 10 Live Fire with stale 24h lastTickAt & partial units/floors
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const staleAt = now - 24 * 3600000;
        const legacyAnchor = mod.todayLocalKey(new Date(now - 9 * 86400000));
        const raw = {
            version: 1,
            reservoirHours: 4.5,
            lastTickAt: staleAt,
            highWaterMark: staleAt,
            seededAt: staleAt - 10 * 86400000,
            lastParity: 0.9,
            flatlined: false,
            integrityTokenRedeemed: true,
            integrityNoticeSeen: true,
            bonus5hTokenRedeemed: true,
            bonus5hNoticeSeen: true,
            daily: {
                date: mod.todayLocalKey(new Date(now)),
                units: { physics: 5, chemistry: 6, maths: 7 },
                effectiveUnits: { physics: 5, chemistry: 6, maths: 7 },
                morningRawUnits: { physics: 0, chemistry: 0, maths: 0 },
                incubatedCount: { physics: 0, chemistry: 0, maths: 0 },
                easyUnits: { physics: 0, chemistry: 0, maths: 0 },
                recentSolveTs: { physics: [], chemistry: [], maths: [] },
                recentFastWrongTs: [],
                sprayLockUntil: 0,
                pactMins: 45,
                creditedIds: [],
                creditedPactHours: 0,
                creditedSubjHours: { physics: 0, chemistry: 0, maths: 0 },
            },
            leash: { epoch: 2, floors: { physics: 24, chemistry: 22, maths: 20 }, pendingDays: [], history: [], lastCalibration: null },
            mesocycle: { anchorDate: legacyAnchor }, // No rolloutId!
            sleep: { mode: 'auto', flexSinceNight: null, active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] },
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(300);

    const legacyMigrated = await page.evaluate(() => ({
        meso: window.Heartbeat.getMesocycleStatus(),
        stateMeso: window.Heartbeat.getState().mesocycle,
        v: window.Heartbeat.getVitals(),
        flatlined: window.Heartbeat.isFlatlined(),
        hudAbsent: !document.getElementById('hb-mortality-hud'),
        sleepHidden: Boolean(document.getElementById('hb-sleep-btn')?.hidden),
    }));
    check(!legacyMigrated.flatlined && legacyMigrated.meso.isDeload === true && legacyMigrated.meso.dayInPhase === 1 && legacyMigrated.stateMeso.rolloutId === 'deload-launch-v1' && legacyMigrated.v.units.physics === 5 && legacyMigrated.v.units.chemistry === 6 && legacyMigrated.v.units.maths === 7 && legacyMigrated.v.leash.baseFloors.physics === 24 && legacyMigrated.v.leash.floors.physics === 17 && legacyMigrated.hudAbsent && legacyMigrated.sleepHidden,
        `Pre-update user migrates to Deload Day 1/7 with zero wipe, preserving 5/6/7 units & 24u->17u 70% floors`);

    // Already-migrated record on Deload Day 3/7 stays on Day 3/7 across reload (idempotent)
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        const day3Anchor = mod.todayLocalKey(new Date(now - 23 * 86400000));
        raw.mesocycle = {
            anchorDate: day3Anchor,
            resumedCycle: 1,
            rolloutId: 'deload-launch-v1',
            rolloutAt: now - 2 * 86400000,
        };
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    const idempMeso = await page.evaluate(() => window.Heartbeat.getMesocycleStatus());
    check(idempMeso.isDeload === true && idempMeso.dayInPhase === 3 && idempMeso.daysUntilPhaseChange === 5,
        `Reload idempotence preserves Deload Day 3/7 without resetting back to Day 1/7 (dayInPhase=${idempMeso.dayInPhase})`);

    console.log('── [1] 3:1 Mesocycle Phase Math, Deload Timer Suppression & 70% Targets ──');
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });

    const mesoResults = await page.evaluate(async () => {
        const hb = await import('./heartbeat.js');
        const st = await import('./storage.js');

        const mk = (dayOffset, hr = 15, min = 0) => new Date(2026, 5, 1 + dayOffset, hr, min, 0, 0).getTime();
        const anchor = st.todayLocalKey(new Date(mk(0)));

        const d1 = hb.getMesocycleStatus(mk(0), { anchorDate: anchor });
        const d21 = hb.getMesocycleStatus(mk(20), { anchorDate: anchor });
        const d22 = hb.getMesocycleStatus(mk(21), { anchorDate: anchor });
        const d28 = hb.getMesocycleStatus(mk(27), { anchorDate: anchor });
        const d29 = hb.getMesocycleStatus(mk(28), { anchorDate: anchor });

        return { d1, d21, d22, d28, d29 };
    });

    check(mesoResults.d1.dayInCycle === 1 && mesoResults.d1.phase === 'live' && mesoResults.d1.permadeathActive === true && mesoResults.d1.timersHidden === false && mesoResults.d1.showSleepControl === true,
        'Day 1 is Cycle 1 Live Fire (permadeathActive=true, timersHidden=false, sleepControl=true)');
    check(mesoResults.d21.dayInCycle === 21 && mesoResults.d21.phase === 'live' && mesoResults.d21.daysUntilPhaseChange === 1,
        'Day 21 is final Live Fire day (1d to Deload)');
    check(mesoResults.d22.dayInCycle === 22 && mesoResults.d22.phase === 'deload' && mesoResults.d22.timersHidden === true && mesoResults.d22.showSleepControl === false && mesoResults.d22.showResumeTomorrowNote === false && mesoResults.d22.volumeRatio === 0.70,
        'Day 22 Week 4 Deload hides timers & Sleep pill (timersHidden=true, showSleepControl=false, 70% vol)');
    check(mesoResults.d28.dayInCycle === 28 && mesoResults.d28.phase === 'deload' && mesoResults.d28.daysUntilPhaseChange === 1 && mesoResults.d28.timersHidden === true && mesoResults.d28.showResumeTomorrowNote === true && mesoResults.d28.showSleepControl === true,
        'Day 28 final Deload keeps timers hidden, enables resume-tomorrow note & re-shows Sleep control');
    check(mesoResults.d29.cycleNumber === 2 && mesoResults.d29.dayInCycle === 1 && mesoResults.d29.phase === 'live' && mesoResults.d29.timersHidden === false,
        'Day 29 (15:00 after sleep freeze) wraps cleanly to Cycle 2 Day 1 Live Fire');

    // Seed offline state into Day 22 (Deload Week 4) & verify:
    // - #hb-mortality-hud, #hb-sleep-btn, and #hb-deload-note are hidden on Days 22-27
    // - Vitals hides reservoir timer clock/forecast/grid & Sleep Seal card
    // - Reservoir does not drain during Deload, 14u/14u/14u + 168m Pact clears 70% Deload targets, and Leash skips Deload days
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const anchorDt = new Date(now - 21 * 86400000);
        const anchorKey = mod.todayLocalKey(anchorDt);
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 9.0;
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        raw.mesocycle = { anchorDate: anchorKey, resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now };
        raw.leash = {
            epoch: 1,
            floors: { physics: 20, chemistry: 20, maths: 20 },
            pendingDays: [],
            history: [],
            lastCalibration: null,
        };
        raw.daily.date = mod.todayLocalKey(new Date(now));
        raw.daily.units = { physics: 0, chemistry: 0, maths: 0 };
        raw.daily.effectiveUnits = { physics: 0, chemistry: 0, maths: 0 };
        raw.daily.creditedSubjHours = { physics: 0, chemistry: 0, maths: 0 };
        raw.daily.creditedPactHours = 0;
        raw.daily.pactMins = 0;
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(300);

    await page.click('#hb-vitals-btn');
    await page.waitForSelector('#heartbeat-vitals-overlay:not([hidden])');
    const deloadVitalsDom = await page.evaluate(() => {
        const hud = document.getElementById('hb-mortality-hud');
        const sleepBtn = document.getElementById('hb-sleep-btn');
        const note = document.getElementById('hb-deload-note');
        const forecastEl = document.getElementById('hb-forecast-panel');
        const fluxEl = document.getElementById('hb-vitals-flux-card');
        const clockEl = document.getElementById('hb-vitals-clock');
        return {
            hudAbsent: !hud,
            sleepHidden: Boolean(sleepBtn && sleepBtn.hidden && getComputedStyle(sleepBtn).display === 'none'),
            noteHidden: Boolean(note && note.hidden && getComputedStyle(note).display === 'none'),
            vitalsClock: clockEl?.textContent?.trim(),
            clockDisabled: Boolean(clockEl?.disabled),
            vitalsWeek: document.getElementById('hb-vitals-week')?.textContent?.trim(),
            forecastAbsent: !forecastEl,
            fluxHidden: Boolean(fluxEl && fluxEl.hidden && getComputedStyle(fluxEl).display === 'none'),
            vitalsText: document.getElementById('heartbeat-vitals-overlay')?.innerText || '',
        };
    });
    await page.click('#hb-vitals-close');

    check(deloadVitalsDom.hudAbsent && deloadVitalsDom.sleepHidden && deloadVitalsDom.noteHidden,
        'Day 22 removes #hb-mortality-hud and hides #hb-sleep-btn and #hb-deload-note');
    check(deloadVitalsDom.vitalsClock === 'DELOAD WEEK' && deloadVitalsDom.clockDisabled && deloadVitalsDom.vitalsWeek === 'WEEK 4 · DELOAD' && deloadVitalsDom.forecastAbsent && deloadVitalsDom.fluxHidden && !deloadVitalsDom.vitalsText.includes('EXPECTED DEATH'),
        `Day 22 Vitals shows minimal Deload view ("${deloadVitalsDom.vitalsClock}", "${deloadVitalsDom.vitalsWeek}")`);

    const deloadLiveTest = await page.evaluate(() => {
        const hb = window.Heartbeat;
        const v0 = hb.getVitals();
        const sleepBlocked = hb.activateSleepSeal();

        // Advance clock by 30h into Day 23 during Week 4 Deload -> must have 0 drain & never flatline
        const tFuture = Date.now() + 30 * 3600000;
        hb.tickClock(tFuture);
        const vAfterDrain = hb.getVitals(tFuture);

        // Advance clock to 14:00 on Day 23+ (always >= tFuture) and solve 14u P/C/M + 168m Pact -> clears 70% Deload targets
        const neutralDay = new Date(tFuture);
        neutralDay.setHours(14, 0, 0, 0);
        if (neutralDay.getTime() < tFuture) {
            neutralDay.setDate(neutralDay.getDate() + 1);
        }
        const nt = neutralDay.getTime();
        hb.tickClock(nt);
        window._pomoRunning = true;
        document.body.classList.add('pomo-active');
        hb.touchActivity(nt);
        for (const s of ['physics', 'chemistry', 'maths']) {
            for (let i = 0; i < 14; i++) {
                const ts = nt + i * 11 * 60000;
                hb.touchActivity(ts);
                hb.recordProblemUnit({
                    id: `deload-${s}-${i}`,
                    subject: s,
                    qElo: 1400,
                    qEloSource: 'gem-stamped',
                    extractedText: `Deload benchmark problem ${s} #${i} with full details.`,
                }, 'solve', { activeSecs: 65, nowMs: ts });
            }
        }
        const pactTs = nt + 14 * 11 * 60000;
        hb.touchActivity(pactTs);
        hb.recordPactBlock(168, 'physics', { nowMs: pactTs });
        window._pomoRunning = false;
        document.body.classList.remove('pomo-active');
        const vAfterDeloadWork = hb.getVitals(pactTs);
        const prescAfter = hb.getDiagnosticPrescription(vAfterDeloadWork);

        // Advance to next day (Day 24) -> completed Deload day must NOT pollute leash.pendingDays
        const nextDayMs = nt + 24 * 3600000;
        hb.tickClock(nextDayMs);
        const stateNext = hb.getState();

        return {
            v0Floors: v0.leash.floors,
            v0PactTarget: v0.leash.pactTargetMins,
            sleepBlocked,
            afterDrainHrs: vAfterDrain.reservoirHours,
            afterDrainFlatlined: vAfterDrain.flatlined,
            isFlatlinedApi: hb.isFlatlined(),
            gaps: prescAfter.gaps,
            verdict: prescAfter.verdict,
            pendingDaysAfterDeload: stateNext.leash.pendingDays.length,
            historyLenAfterDeload: stateNext.leash.history.length,
        };
    });

    check(deloadLiveTest.v0Floors.physics === 14 && deloadLiveTest.v0PactTarget === 168 && deloadLiveTest.sleepBlocked.reason === 'deload',
        `Day 22 scales targets to 70% (14u P/C/M, 168m Pact) and blocks Sleep Seal (reason=${deloadLiveTest.sleepBlocked.reason})`);
    check(Math.abs(deloadLiveTest.afterDrainHrs - 9.0) < 0.01 && deloadLiveTest.afterDrainFlatlined === false && deloadLiveTest.isFlatlinedApi === false,
        `Week 4 Deload has zero reservoir drain across 30h (${deloadLiveTest.afterDrainHrs.toFixed(2)}h preserved)`);
    check(deloadLiveTest.gaps.physics === 0 && deloadLiveTest.gaps.chemistry === 0 && deloadLiveTest.gaps.maths === 0 && deloadLiveTest.gaps.pactMins === 0 && deloadLiveTest.verdict.includes('DELOAD 70% CLEARED'),
        '70% Deload standard (14u + 168m Pact) completes clean recovery targets without timer copy');
    check(deloadLiveTest.pendingDaysAfterDeload === 0 && deloadLiveTest.historyLenAfterDeload >= 1,
        `Deload day excluded from leash.pendingDays (${deloadLiveTest.pendingDaysAfterDeload}) while kept in history (${deloadLiveTest.historyLenAfterDeload})`);

    console.log('── [2] Day 28 Pre-Resume Note, Sleep Button Reappear & Day 29 Full-Health Resume ──');
    // Live DOM check on Day 28 (day before Live Fire resumes)
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const anchorDt = new Date(now - 27 * 86400000);
        const anchorKey = mod.todayLocalKey(anchorDt);
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 6.5;
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        raw.mesocycle = { anchorDate: anchorKey, resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now };
        raw.sleep = { mode: 'auto', flexSinceNight: null, active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] };
        raw.daily = {
            date: mod.todayLocalKey(new Date(now)),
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
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(300);

    const day28Dom = await page.evaluate(() => {
        const hud = document.getElementById('hb-mortality-hud');
        const note = document.getElementById('hb-deload-note');
        const noteText = document.getElementById('hb-deload-note-text')?.textContent?.trim() || '';
        const sleepBtn = document.getElementById('hb-sleep-btn');
        return {
            hudAbsent: !hud,
            noteVisible: Boolean(note && !note.hidden && getComputedStyle(note).display !== 'none'),
            noteText,
            sleepVisible: Boolean(sleepBtn && !sleepBtn.hidden && getComputedStyle(sleepBtn).display !== 'none'),
        };
    });
    check(day28Dom.hudAbsent && day28Dom.noteVisible && /resumes tomorrow at full health/i.test(day28Dom.noteText) && day28Dom.sleepVisible,
        `Day 28 omits mortality HUD, shows home note ("${day28Dom.noteText}"), and re-shows Sleep button`);

    // Auto 00:00–08:00 handoff on Day 29 using explicit future timestamps relative to anchorDate
    const autoHandoff = await page.evaluate(async () => {
        const hb = window.Heartbeat;
        const st = await import('./storage.js');
        const now = Date.now();
        const curMeso = hb.getMesocycleStatus(now);
        // Set simulated future Day 28 = today + 4 days -> anchor must put Day 28 at +4d => anchor = today - 23d
        // Easier: pick anchor = curMeso.anchorDate (which is today - 27d, so Day 28 is today and Day 29 is tomorrow!)
        const todayDt = new Date(now);
        const y = todayDt.getFullYear(), m = todayDt.getMonth(), d = todayDt.getDate();
        const t28_1100 = new Date(y, m, d, 11, 0, 0, 0).getTime();
        const beforeRolloverBlock = hb.activateSleepSeal(t28_1100);
        const st28_1100 = hb.getSleepSealStatus(t28_1100);

        const t29_0400 = new Date(y, m, d + 1, 4, 0, 0, 0).getTime();
        const t29_0800 = new Date(y, m, d + 1, 8, 0, 0, 0).getTime();
        const t29_1000 = new Date(y, m, d + 1, 10, 0, 0, 0).getTime();

        hb.tickClock(t29_0400);
        const m04 = hb.getMesocycleStatus(t29_0400);
        const v04 = hb.getVitals(t29_0400);

        hb.tickClock(t29_0800);
        const m08 = hb.getMesocycleStatus(t29_0800);
        const v08 = hb.getVitals(t29_0800);

        hb.tickClock(t29_1000);
        const v10 = hb.getVitals(t29_1000);

        return {
            beforeRolloverBlock,
            st28_1100,
            m04,
            v04Hrs: v04.reservoirHours,
            m08,
            v08Hrs: v08.reservoirHours,
            v10Hrs: v10.reservoirHours,
        };
    });
    check(autoHandoff.beforeRolloverBlock.reason === 'before-rollover' && autoHandoff.st28_1100.waitingForTonightRollover === true,
        'Day 28 before 16:00 waits for tonight 16:00 rollover before sealing');
    check(autoHandoff.m04.timersHidden === true && autoHandoff.m04.awaitingResumeSleepEnd === true && autoHandoff.m04.resumedCycle === 1 && Math.abs(autoHandoff.v04Hrs - 18.0) < 0.01,
        `Day 29 @ 04:00 (Auto freeze): timers stay hidden, full health ${autoHandoff.v04Hrs.toFixed(2)}h ready`);
    check(autoHandoff.m08.timersHidden === false && autoHandoff.m08.resumedCycle === 2 && Math.abs(autoHandoff.v08Hrs - 18.0) < 0.01 && Math.abs(autoHandoff.v10Hrs - 16.0) < 0.02,
        `Day 29 @ 08:00 Auto sleep end returns timers at ${autoHandoff.v08Hrs.toFixed(2)}h and drains to ${autoHandoff.v10Hrs.toFixed(2)}h by 10:00`);

    // Flex floating 8h Sleep Seal handoff on Day 29 + Early Wake test
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const anchorDt = new Date(now - 27 * 86400000);
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 5.0;
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        raw.mesocycle = { anchorDate: mod.todayLocalKey(anchorDt), resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now };
        raw.sleep = {
            mode: 'flex',
            flexSinceNight: mod.todayLocalKey(new Date(now)),
            active: false,
            startedAt: null,
            endsAt: null,
            activeNightKey: null,
            seals: [],
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(250);

    const flexHandoff = await page.evaluate(() => {
        const hb = window.Heartbeat;
        const now = Date.now();
        const todayDt = new Date(now);
        const y = todayDt.getFullYear(), m = todayDt.getMonth(), d = todayDt.getDate();
        const t29_0200 = new Date(y, m, d + 1, 2, 0, 0, 0).getTime();
        const t29_0900 = new Date(y, m, d + 1, 9, 0, 0, 0).getTime();
        const t29_1000 = new Date(y, m, d + 1, 10, 0, 0, 0).getTime();
        const t29_1200 = new Date(y, m, d + 1, 12, 0, 0, 0).getTime();

        const sealed = hb.activateSleepSeal(t29_0200);
        hb.tickClock(t29_0900);
        const m09 = hb.getMesocycleStatus(t29_0900);
        const v09 = hb.getVitals(t29_0900);

        hb.tickClock(t29_1000);
        const m10 = hb.getMesocycleStatus(t29_1000);
        const v10 = hb.getVitals(t29_1000);

        hb.tickClock(t29_1200);
        const v12 = hb.getVitals(t29_1200);

        return {
            sealed,
            m09,
            v09Hrs: v09.reservoirHours,
            m10,
            v10Hrs: v10.reservoirHours,
            v12Hrs: v12.reservoirHours,
        };
    });
    check(flexHandoff.sealed.sealed === true && flexHandoff.m09.timersHidden === true && flexHandoff.m09.resumedCycle === 1 && Math.abs(flexHandoff.v09Hrs - 18.0) < 0.01,
        `Day 29 Flex Sleep Seal [02:00–10:00]: @ 09:00 timers still hidden, ${flexHandoff.v09Hrs.toFixed(2)}h ready`);
    check(flexHandoff.m10.timersHidden === false && flexHandoff.m10.resumedCycle === 2 && Math.abs(flexHandoff.v10Hrs - 18.0) < 0.01 && Math.abs(flexHandoff.v12Hrs - 16.0) < 0.02,
        `Day 29 Flex sleep end @ 10:00 returns timers at ${flexHandoff.v10Hrs.toFixed(2)}h and drains to ${flexHandoff.v12Hrs.toFixed(2)}h by 12:00`);

    // Early wake from Flex Sleep Seal on Day 29 immediately restores Live Fire timers at 18.0h
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const anchorDt = new Date(now - 27 * 86400000);
        const raw = JSON.parse(localStorage.getItem('jeemax_heartbeat_v1'));
        raw.reservoirHours = 5.0;
        raw.lastTickAt = now;
        raw.highWaterMark = now;
        raw.mesocycle = { anchorDate: mod.todayLocalKey(anchorDt), resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now };
        raw.sleep = {
            mode: 'flex',
            flexSinceNight: mod.todayLocalKey(new Date(now)),
            active: false,
            startedAt: null,
            endsAt: null,
            activeNightKey: null,
            seals: [],
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(250);

    const earlyWakeHandoff = await page.evaluate(() => {
        const hb = window.Heartbeat;
        const now = Date.now();
        const todayDt = new Date(now);
        const y = todayDt.getFullYear(), m = todayDt.getMonth(), d = todayDt.getDate();
        const t29_0200 = new Date(y, m, d + 1, 2, 0, 0, 0).getTime();
        const t29_0730 = new Date(y, m, d + 1, 7, 30, 0, 0).getTime();
        const t29_0930 = new Date(y, m, d + 1, 9, 30, 0, 0).getTime();

        hb.activateSleepSeal(t29_0200);
        const woke = hb.wakeFromSleepSeal(t29_0730);
        const mWake = hb.getMesocycleStatus(t29_0730);
        const vWake = hb.getVitals(t29_0730);
        hb.tickClock(t29_0930);
        const vLater = hb.getVitals(t29_0930);
        return { woke, mWake, vWakeHrs: vWake.reservoirHours, vLaterHrs: vLater.reservoirHours };
    });
    check(earlyWakeHandoff.woke.woke === true && earlyWakeHandoff.mWake.timersHidden === false && earlyWakeHandoff.mWake.resumedCycle === 2 && Math.abs(earlyWakeHandoff.vWakeHrs - 18.0) < 0.01 && Math.abs(earlyWakeHandoff.vLaterHrs - 16.0) < 0.02,
        `Day 29 early wake @ 07:30 immediately resumes Live Fire at ${earlyWakeHandoff.vWakeHrs.toFixed(2)}h and drains to ${earlyWakeHandoff.vLaterHrs.toFixed(2)}h by 09:30`);

    console.log('── [3] Floating 8.0h Sleep Seal, Anti-Double-Dip & Auto-Wake ──');
    // Fresh Live Fire state for deterministic Sleep Seal tests
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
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
                date: mod.todayLocalKey(new Date(now)),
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
            mesocycle: { anchorDate: mod.todayLocalKey(new Date(now)), resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now },
            sleep: { mode: 'auto', flexSinceNight: null, active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] },
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(400);

    // Pure time-travel Sleep Seal engine checks using future timestamps relative to Date.now()
    const sleepResults = await page.evaluate(async () => {
        const hb = await import('./heartbeat.js');
        const st = await import('./storage.js');
        const fBase = new Date(Date.now() + 3 * 86400000);
        const y = fBase.getFullYear(), m = fBase.getMonth(), d = fBase.getDate();
        const mkF = (dOff, hr, min = 0) => new Date(y, m, d + dOff, hr, min, 0, 0).getTime();
        const night0 = st.todayLocalKey(new Date(mkF(0, 12, 0)));
        const night1 = st.todayLocalKey(new Date(mkF(1, 12, 0)));

        // Test A: Auto mode early-seal at 22:30 -> freeze [22:30..06:30], 06:30..08:00 drains 1.5h (no double dip)
        const d0_2230 = mkF(0, 22, 30);
        const d1_0630 = mkF(1, 6, 30);
        const d1_0800 = mkF(1, 8, 0);
        const d1_0900 = mkF(1, 9, 0);
        const d1_1630 = mkF(1, 16, 30);

        const autoEarlySleepState = {
            mode: 'auto',
            flexSinceNight: null,
            active: false,
            startedAt: null,
            endsAt: null,
            activeNightKey: null,
            seals: [{ nightKey: night0, start: d0_2230, end: d1_0630 }],
        };
        const drainDuringEarlySeal = hb.computeDrainableMs(d0_2230, d1_0630, { sleepState: autoEarlySleepState }) / 3600000;
        const drainAfterEarlySealBefore8 = hb.computeDrainableMs(d1_0630, d1_0800, { sleepState: autoEarlySleepState }) / 3600000;

        // Test B: Flex mode late seal at 02:30 -> 00:00..02:30 drains 2.5h, 02:30..10:30 freezes 0h, 10:30..12:30 drains 2.0h
        const d1_0000 = mkF(1, 0, 0);
        const d1_0230 = mkF(1, 2, 30);
        const d1_1030 = mkF(1, 10, 30);
        const d1_1230 = mkF(1, 12, 30);
        const flexSleepState = {
            mode: 'flex',
            flexSinceNight: night0,
            active: true,
            startedAt: d1_0230,
            endsAt: d1_1030,
            activeNightKey: night0,
            seals: [{ nightKey: night0, start: d1_0230, end: d1_1030 }],
        };
        const drainPreFlexSeal = hb.computeDrainableMs(d1_0000, d1_0230, { sleepState: flexSleepState }) / 3600000;
        const drainInsideFlexSeal = hb.computeDrainableMs(d1_0230, d1_1030, { sleepState: flexSleepState }) / 3600000;
        const drainPostFlexSeal = hb.computeDrainableMs(d1_1030, d1_1230, { sleepState: flexSleepState }) / 3600000;
        const advAfterSeal = hb.advanceWakingMs(d1_0230, 2.0, { sleepState: flexSleepState });

        // Test C: Auto-mode anti-double-dip when 00-08 already ran -> cannot seal at 09:00
        const statusAfterAuto09 = (() => {
            hb.setSleepMode('auto', d1_0900);
            return hb.activateSleepSeal(d1_0900);
        })();

        // Test D: Switching to flex at 09:00 after auto ran -> flexSinceNight defers to next night (night1)
        const flexDeferred = hb.setSleepMode('flex', d1_0900);
        // After 16:00 (new sleep-night night1), sealing 8h works, second seal blocked, solve auto-wakes!
        const seal1 = hb.activateSleepSeal(d1_1630);
        const seal2Blocked = hb.activateSleepSeal(d1_1630 + 1800000);
        const wokeOnSolve = hb.recordProblemUnit({
            id: 'sleep-wake-q1',
            subject: 'physics',
            qElo: 1450,
            qEloSource: 'gem-stamped',
            extractedText: 'Thermodynamics adiabatic compression problem waking sleep seal.',
        }, 'solve', { activeSecs: 60, nowMs: d1_1630 + 3600000 });
        const afterSolveStatus = hb.getSleepSealStatus(d1_1630 + 3600000);
        const seal3Blocked = hb.activateSleepSeal(d1_1630 + 7200000);

        return {
            night1,
            drainDuringEarlySeal,
            drainAfterEarlySealBefore8,
            drainPreFlexSeal,
            drainInsideFlexSeal,
            drainPostFlexSeal,
            advAfterSealDiffMs: Math.abs(advAfterSeal - d1_1230),
            statusAfterAuto09,
            flexDeferred,
            seal1,
            seal2Blocked,
            wokeOnSolve,
            afterSolveStatus,
            seal3Blocked,
        };
    });

    check(sleepResults.drainDuringEarlySeal === 0 && Math.abs(sleepResults.drainAfterEarlySealBefore8 - 1.5) < 0.01,
        'Auto early-seal [22:30–06:30] freezes 8.0h and drains [06:30–08:00] = 1.5h (zero double-dip)');
    check(Math.abs(sleepResults.drainPreFlexSeal - 2.5) < 0.01 && sleepResults.drainInsideFlexSeal === 0 && Math.abs(sleepResults.drainPostFlexSeal - 2.0) < 0.01 && sleepResults.advAfterSealDiffMs < 1000,
        'Flex Sleep Seal [02:30–10:30]: drains 2.5h before, 0h inside, 2.0h after, and advanceWakingMs skips seal');
    check(sleepResults.statusAfterAuto09.sealed === false && sleepResults.statusAfterAuto09.reason === 'no-budget',
        'Anti-double-dip: after 00:00–08:00 auto-freeze, sealing at 09:00 is blocked (no-budget)');
    check(sleepResults.flexDeferred.flexSinceNight === sleepResults.night1 && sleepResults.flexDeferred.isFlexTonight === false,
        'Switching to Flex at 09:00 after auto-freeze defers Flex to 16:00 next night (no double-dip)');
    check(sleepResults.seal1.sealed === true && sleepResults.seal1.durationHours === 8 && sleepResults.seal2Blocked.sealed === false && sleepResults.seal2Blocked.reason === 'already-active',
        'Flex seal activates full 8.0h after 16:00 and blocks concurrent second seal');
    check(sleepResults.wokeOnSolve.credited === true && sleepResults.afterSolveStatus.active === false && sleepResults.afterSolveStatus.usedTonight === true && sleepResults.seal3Blocked.reason === 'used-tonight',
        'Solving a question mid-seal auto-wakes Sleep Seal and blocks re-sealing same night');

    console.log('── [3] Live Sleep Pill, Popover & Vitals Mesocycle UI ──');
    // Reset to clean current-time Live Fire state for UI popover interaction test
    await page.goto(`http://127.0.0.1:${PORT}/__offline_gap`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
        const mod = await import('./storage.js');
        const now = Date.now();
        const raw = {
            version: 1,
            reservoirHours: 16.0,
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
                date: mod.todayLocalKey(new Date(now)),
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
            mesocycle: { anchorDate: mod.todayLocalKey(new Date(now)), resumedCycle: 1, rolloutId: 'deload-launch-v1', rolloutAt: now },
            sleep: { mode: 'flex', flexSinceNight: '2020-01-01', active: false, startedAt: null, endsAt: null, activeNightKey: null, seals: [] },
        };
        localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(raw));
        await mod.idbSet('jeemax_heartbeat_v1', raw);
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.getElementById('heartbeat-void')?.classList.contains('hb-ready'), null, { timeout: 15000 });
    await page.waitForTimeout(950);

    await page.click('#hb-sleep-btn');
    await page.waitForSelector('#heartbeat-sleep-popover:not([hidden])');
    await page.waitForSelector('#hb-sp-seal:not([disabled])');
    await page.click('#hb-sp-seal');
    await page.waitForFunction(() => document.getElementById('hb-sleep-btn')?.classList.contains('is-sleeping'));
    const sleepUi = await page.evaluate(() => ({
        hudAbsent: !document.getElementById('hb-mortality-hud'),
        sleepBtnActive: Boolean(document.getElementById('hb-sleep-btn')?.classList.contains('is-sleeping')),
        title: document.title,
        sleepStatus: window.Heartbeat.getSleepSealStatus(),
    }));
    check(sleepUi.hudAbsent && sleepUi.sleepBtnActive && sleepUi.title.includes('SLEEP SEALED') && sleepUi.sleepStatus.active,
        `UI Sleep Seal activates .is-sleeping and sets title="${sleepUi.title}" (active=${sleepUi.sleepStatus.active})`);

    await page.click('#hb-vitals-btn');
    await page.waitForSelector('#heartbeat-vitals-overlay:not([hidden])');
    const vitalsCollapsed = await page.evaluate(() => {
        const ov = document.getElementById('heartbeat-vitals-overlay');
        return {
            accent: ov ? getComputedStyle(ov).getPropertyValue('--hb-accent').trim().toLowerCase() : '',
            week: document.getElementById('hb-vitals-week')?.textContent?.trim(),
            fluxHidden: Boolean(document.getElementById('hb-vitals-flux-card')?.hidden),
            barsText: document.getElementById('hb-vitals-bars')?.innerText || '',
        };
    });
    check(vitalsCollapsed.accent === '#6ee7b7' && vitalsCollapsed.week === 'WEEK 1' && vitalsCollapsed.fluxHidden && vitalsCollapsed.barsText.includes('Physics') && vitalsCollapsed.barsText.includes('Deep Pact'),
        `Minimal Vitals opens collapsed with frozen accent (${vitalsCollapsed.accent}), "${vitalsCollapsed.week}", and 4 bars`);

    await page.click('#hb-vitals-clock');
    await page.waitForSelector('#hb-vitals-flux-card:not([hidden])');
    const vitalsExpanded = await page.evaluate(() => ({
        rate: document.getElementById('hb-vitals-rate')?.textContent?.trim(),
        fluxText: document.getElementById('hb-vitals-flux-bars')?.innerText || '',
    }));
    check(/×$/.test(vitalsExpanded.rate || '') && ['Speed', 'Persistence', 'Luminescence', 'Spread'].every((k) => vitalsExpanded.fluxText.includes(k)),
        `Clicking Time expands Flux card (${vitalsExpanded.rate}) with Speed, Persistence, Luminescence, Spread`);
    await page.click('#hb-vitals-close');

    check(errors.length === 0, `Zero console/page errors (${errors.length} errors)`);
    if (errors.length > 0) console.error('Errors:', errors);
} finally {
    await browser.close().catch(() => {});
    server.close();
}

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0 || errors.length > 0) process.exit(1);
