// End-to-end Playwright verification for Hybrid Instrumental Sound Engine (Stage 1 + Stage 2)
// Run: node scripts/verify-sound-engine.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8798;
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
    browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
} catch {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
}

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
    console.log('── [1] Legacy Bloat Removal & Micro-Kit Size Check ──');
    check(!fs.existsSync(path.join(ROOT, 'assets', 'sounds')), 'Legacy assets/sounds/ directory removed');
    const audioFiles = ['felt-piano.mp3', 'nylon-guitar.mp3', 'cello-bowed.mp3', 'chamber-plucks.mp3', 'foley-kit.mp3', 'kit-manifest.js'];
    let totalBytes = 0;
    for (const f of audioFiles) {
        const fp = path.join(ROOT, 'assets', 'audio', f);
        const exists = fs.existsSync(fp);
        check(exists, `assets/audio/${f} exists`);
        if (exists) totalBytes += fs.statSync(fp).size;
    }
    check(totalBytes > 50 * 1024 && totalBytes <= 305 * 1024, `Micro-kit total size is ${(totalBytes / 1024).toFixed(1)} KB (<= 305 KB)`);

    console.log('── [2] Stage 2 Hybrid CC0 Kit Load & Multi-Vibe Stereo Telemetry ──');
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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

    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.HeartbeatAudio, null, { timeout: 15000 });
    await page.evaluate(async () => { await window.HeartbeatAudio.unlock(); });
    await page.waitForFunction(() => {
        const d = window.HeartbeatAudio?.getDiagnostics?.();
        return d && d.instrumentEngine && d.instrumentEngine.loadedPacks === 5;
    }, null, { timeout: 15000 });

    const initDiag = await page.evaluate(() => window.HeartbeatAudio.getDiagnostics());
    check(initDiag.ctxState === 'running', `AudioContext running (${initDiag.ctxState})`);
    check(initDiag.bodyIrActive === true, '40 ms wooden instrument body Convolvers active');
    check(initDiag.instrumentEngine.kitMode === 'hybrid-cc0' && initDiag.instrumentEngine.loadedPacks === 5,
        `Stage 2 Hybrid CC0 kit loaded (${initDiag.instrumentEngine.loadedPacks}/${initDiag.instrumentEngine.totalPacks} packs, banks: ${initDiag.instrumentEngine.activeBanks.join(',')})`);

    // Test all 4 Vibes
    for (const vibeId of ['aperture', 'aether', 'kinetic', 'solstice']) {
        await page.evaluate((v) => window.HeartbeatAudio.setVibe(v), vibeId);
        await page.waitForTimeout(1600);
        // Sample analyser several times to catch peak/RMS cleanly across beat envelopes
        const stats = await page.evaluate(async () => {
            let maxRmsL = 0, maxRmsR = 0, maxDiff = 0, maxPeak = 0, badSample = false;
            for (let i = 0; i < 12; i++) {
                const d = window.HeartbeatAudio.getDiagnostics();
                if (!Number.isFinite(d.rmsL) || !Number.isFinite(d.rmsR) || !Number.isFinite(d.peak)) badSample = true;
                if (d.rmsL > maxRmsL) maxRmsL = d.rmsL;
                if (d.rmsR > maxRmsR) maxRmsR = d.rmsR;
                if (d.stereoDiff > maxDiff) maxDiff = d.stereoDiff;
                if (d.peak > maxPeak) maxPeak = d.peak;
                await new Promise((r) => setTimeout(r, 75));
            }
            const finalD = window.HeartbeatAudio.getDiagnostics();
            return { maxRmsL, maxRmsR, maxDiff, maxPeak, badSample, voicesCleaned: finalD.voicesCleaned, vibe: finalD.vibe };
        });
        check(
            !stats.badSample && stats.vibe === vibeId && stats.maxRmsL > 0.001 && stats.maxRmsR > 0.001 && stats.maxDiff > 0.0002 && stats.maxPeak < 0.98,
            `Vibe "${vibeId}": stereo output healthy (rmsL=${stats.maxRmsL.toFixed(4)}, rmsR=${stats.maxRmsR.toFixed(4)}, diff=${stats.maxDiff.toFixed(4)}, peak=${stats.maxPeak.toFixed(3)}, cleaned=${stats.voicesCleaned})`
        );
    }

    console.log('── [3] Acoustic UI SFX, Pact Seal & Generative Simulation ──');
    const sfxOk = await page.evaluate(async () => {
        const ha = window.HeartbeatAudio;
        ha.playClick();
        ha.playUiSfx('confirm');
        ha.playUiSfx('correct', { streak: 3 });
        ha.playUiSfx('wrong');
        ha.playUiSfx('super');
        ha.playUiSfx('bell');
        ha.playSliderBump(72, 20, { context: 'pact' });
        const sealed = ha.playPactSeal(84);
        const mod = await import('./heartbeat-audio.js');
        const sim = mod._simulateBars(64);
        return { sealed, sim };
    });
    check(sfxOk.sealed === true, 'All UI SFX & playPactSeal fired cleanly');
    check(sfxOk.sim.chordTransitions >= 6 && sfxOk.sim.avgSemitoneMovePerVoice > 0 && sfxOk.sim.avgSemitoneMovePerVoice < 4.5,
        `Voice-leading 64-bar sim smooth (transitions=${sfxOk.sim.chordTransitions}, avgMove=${sfxOk.sim.avgSemitoneMovePerVoice} semi, arcs=${sfxOk.sim.arcsVisited}, chapters=${sfxOk.sim.chapters.join(',')})`);
    check(sfxOk.sim.arcsVisited >= 2, `OST harmonic arc rotation active (${sfxOk.sim.arcsVisited} arcs visited)`);

    console.log('── [3b] OST Composer Brain, 3D Chamber Space & Dual-Layer Far-Hall Bed ──');
    const ostDiag = await page.evaluate(() => window.HeartbeatAudio.getDiagnostics());
    check(
        typeof ostDiag.chordName === 'string' && ostDiag.chordName.length > 0 &&
        (ostDiag.phraseRole === 'antecedent' || ostDiag.phraseRole === 'consequent'),
        `OST Composer Brain state live (chord=${ostDiag.chordName}, phrase=${ostDiag.phraseRole}, arc=${ostDiag.arcIndex})`
    );

    await page.evaluate(() => window.HeartbeatAudio.setSpatial3d(true));
    await page.waitForTimeout(450);
    const spStats = await page.evaluate(async () => {
        let maxPeak = 0, bad = false;
        for (let i = 0; i < 6; i++) {
            const d = window.HeartbeatAudio.getDiagnostics();
            if (!Number.isFinite(d.rmsL) || !Number.isFinite(d.rmsR) || !Number.isFinite(d.peak)) bad = true;
            if (d.peak > maxPeak) maxPeak = d.peak;
            await new Promise((r) => setTimeout(r, 60));
        }
        return { d: window.HeartbeatAudio.getDiagnostics(), maxPeak, bad };
    });
    check(
        spStats.d.spatial3d === true && !spStats.bad && spStats.maxPeak < 0.98,
        `3D Chamber Space (HRTF) active & clean (peak=${spStats.maxPeak.toFixed(3)})`
    );
    await page.evaluate(() => window.HeartbeatAudio.setSpatial3d(false));

    const bedTest = await page.evaluate(async () => {
        const ha = window.HeartbeatAudio;
        // Synthesize a clean 3-second stereo WAV ArrayBuffer (D2 + A2 open fifth)
        const sr = 24000;
        const secs = 3;
        const ch = 2;
        const frames = sr * secs;
        const buf = new ArrayBuffer(44 + frames * ch * 2);
        const view = new DataView(buf);
        const wStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
        wStr(0, 'RIFF');
        view.setUint32(4, 36 + frames * ch * 2, true);
        wStr(8, 'WAVE');
        wStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, ch, true);
        view.setUint32(24, sr, true);
        view.setUint32(28, sr * ch * 2, true);
        view.setUint16(32, ch * 2, true);
        view.setUint16(34, 16, true);
        wStr(36, 'data');
        view.setUint32(40, frames * ch * 2, true);
        let p = 44;
        for (let i = 0; i < frames; i++) {
            const t = i / sr;
            const sL = Math.round(0.18 * Math.sin(2 * Math.PI * 73.42 * t) * 32767);
            const sR = Math.round(0.16 * Math.sin(2 * Math.PI * 110.0 * t) * 32767);
            view.setInt16(p, sL, true);
            view.setInt16(p + 2, sR, true);
            p += 4;
        }
        const loadedInfo = await ha.loadFarBed(buf, { fileName: 'test-bed.wav', persist: false });
        const duringDiag = ha.getDiagnostics();
        let maxRms = 0, maxPeak = 0, bad = false;
        for (let i = 0; i < 10; i++) {
            const d = ha.getDiagnostics();
            if (!Number.isFinite(d.rmsL) || !Number.isFinite(d.rmsR) || !Number.isFinite(d.peak)) bad = true;
            if (d.rmsL > maxRms) maxRms = d.rmsL;
            if (d.peak > maxPeak) maxPeak = d.peak;
            await new Promise((r) => setTimeout(r, 80));
        }
        await ha.clearFarBed();
        const afterDiag = ha.getDiagnostics();
        return { loadedInfo, duringDiag, maxRms, maxPeak, bad, afterDiag };
    });
    check(
        bedTest.duringDiag.farBed.loaded === true &&
        bedTest.duringDiag.farBed.active === true &&
        bedTest.duringDiag.farBed.keyLocked === true &&
        !bedTest.bad && bedTest.maxRms > 0.001 && bedTest.maxPeak < 0.98 &&
        bedTest.afterDiag.farBed.loaded === false &&
        bedTest.afterDiag.farBed.active === false,
        `Dual-Layer Far-Hall Bed load, key-lock, crossfade & clear clean (dur=${bedTest.loadedInfo.duration.toFixed(1)}s, rms=${bedTest.maxRms.toFixed(4)}, peak=${bedTest.maxPeak.toFixed(3)})`
    );

    console.log('── [4] Stage 1 Zero-KB Procedural Fallback Verification ──');
    const pageOff = await context.newPage();
    pageOff.on('pageerror', (e) => errors.push('offline pageerror: ' + String(e)));
    await pageOff.route('**/assets/audio/*.mp3', (route) => route.abort());
    await pageOff.goto(BASE, { waitUntil: 'domcontentloaded' });
    await pageOff.waitForFunction(() => !!window.HeartbeatAudio, null, { timeout: 15000 });
    await pageOff.evaluate(async () => { await window.HeartbeatAudio.unlock(); });
    await pageOff.waitForTimeout(1600);
    const offDiag = await pageOff.evaluate(async () => {
        let maxRms = 0, maxDiff = 0;
        for (let i = 0; i < 10; i++) {
            const d = window.HeartbeatAudio.getDiagnostics();
            if (d.rmsL > maxRms) maxRms = d.rmsL;
            if (d.stereoDiff > maxDiff) maxDiff = d.stereoDiff;
            await new Promise((r) => setTimeout(r, 75));
        }
        return { d: window.HeartbeatAudio.getDiagnostics(), maxRms, maxDiff };
    });
    check(
        offDiag.d.instrumentEngine.kitMode === 'procedural' && offDiag.d.instrumentEngine.proceduralReady === true &&
        offDiag.maxRms > 0.001 && offDiag.maxDiff > 0.0002,
        `Stage 1 procedural physical-modeling fallback plays stereo audio cleanly (mode=${offDiag.d.instrumentEngine.kitMode}, rms=${offDiag.maxRms.toFixed(4)})`
    );

    check(errors.length === 0, `Zero uncaught runtime errors (${errors.length} seen${errors.length ? ': ' + errors.join(' | ') : ''})`);
    await context.close();
} finally {
    await browser.close();
    server.close();
}

console.log(`\nSummary: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
