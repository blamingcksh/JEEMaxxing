// Smoke test — Embedded PFP & Personal Plates (identity-media, heartbeat, pomodoro, gallery-break, sw).
// Run: node scripts/smoke-identity-media.mjs

import assert from 'node:assert';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
await register(pathToFileURL(path.join(HERE, 'loaders', 'esm-sh-stub.mjs')).href, import.meta.url);

// Minimal browser/DOM stubs matching existing Node smoke tests
globalThis.window = globalThis;
globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } };
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.setInterval = () => Symbol('interval');
globalThis.clearInterval = () => {};
globalThis.alert = () => {};
globalThis.confirm = () => false;
globalThis.Image = class { set src(_) {} };

const localStorageStore = new Map();
globalThis.localStorage = {
    getItem: (k) => (localStorageStore.has(k) ? localStorageStore.get(k) : null),
    setItem: (k, v) => localStorageStore.set(k, String(v)),
    removeItem: (k) => localStorageStore.delete(k),
};

const ctx2d = new Proxy({}, { get: () => () => {} });
function fakeEl(tag, id) {
    const classes = new Set();
    const attrs = new Map();
    const styleMap = new Map();
    const el = {
        id: id || '',
        tagName: String(tag || 'div').toUpperCase(),
        nodeType: 1, nodeValue: null, parentNode: null, children: [], childNodes: [],
        style: {
            setProperty(k, v) { styleMap.set(k, String(v)); },
            getPropertyValue(k) { return styleMap.get(k) || ''; },
            removeProperty(k) { styleMap.delete(k); },
        },
        dataset: {}, textContent: '', innerText: '', scrollTop: 0, value: '', hidden: false,
        classList: {
            add: (...cs) => cs.forEach(c => classes.add(c)),
            remove: (...cs) => cs.forEach(c => classes.delete(c)),
            toggle: (c, force) => {
                const on = force === undefined ? !classes.has(c) : !!force;
                if (on) classes.add(c); else classes.delete(c);
                return on;
            },
            contains: (c) => classes.has(c),
        },
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'src') this.src = String(v); },
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        hasAttribute: (k) => attrs.has(k),
        removeAttribute(k) { attrs.delete(k); if (k === 'src') delete this.src; },
        appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
        remove() {}, addEventListener() {}, removeEventListener() {},
        querySelector: () => null, querySelectorAll: () => [], closest: () => null,
        focus() {}, blur() {}, click() {}, getBoundingClientRect: () => ({ width: 0, height: 0, left: 0, top: 0 }),
        getContext: () => ctx2d, toDataURL: () => '',
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return this._html || ''; },
        set(v) { this._html = String(v); this.children.length = 0; },
    });
    return el;
}

const els = new Map();
globalThis.document = {
    getElementById: (id) => { if (!els.has(id)) els.set(id, fakeEl('div', id)); return els.get(id); },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => fakeEl(tag),
    createElementNS: () => fakeEl('svg'),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), nodeValue: String(text) }),
    createTreeWalker: () => ({ nextNode: () => null }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    body: fakeEl('body'), head: fakeEl('head'), documentElement: fakeEl('html'),
    readyState: 'complete', hidden: false,
};

const { AppState } = await import(pathToFileURL(path.join(ROOT, 'storage.js')).href);
const {
    MAX_PLATES,
    CAPTION_MAX_LEN,
    FRAME_INNER_W,
    FRAME_INNER_H,
    computeCoverCropRect,
    computePixelRgbFromRgba,
    normalizePlates,
} = await import(pathToFileURL(path.join(ROOT, 'identity-media.js')).href);
const { GalleryBreak } = await import(pathToFileURL(path.join(ROOT, 'gallery-break.js')).href);
const { duelAvatarHtml, _renderDuelAutopsyHtml } = await import(pathToFileURL(path.join(ROOT, 'pomodoro.js')).href);
const { Heartbeat } = await import(pathToFileURL(path.join(ROOT, 'heartbeat.js')).href);

let passed = 0;
function ok(cond, msg) {
    assert.ok(cond, msg);
    passed++;
    console.log('  ✓ ' + msg);
}

console.log('── identity-media: computeCoverCropRect ──');
{
    const r1 = computeCoverCropRect(1000, 500, 260, 260, 1, 9999, 9999);
    ok(r1.sx >= 0 && r1.sy >= 0 && r1.sx + r1.sw <= 1000.001 && r1.sy + r1.sh <= 500.001, 'landscape crop stays strictly in bounds');
    ok(Math.abs(r1.sw - 500) < 1e-6 && Math.abs(r1.sh - 500) < 1e-6, '1000x500 in 1:1 cover yields 500x500 crop');
    ok(r1.clampedPanY === 0 && r1.maxPanY === 0, 'vertical pan locked at 0 for landscape at 1x');

    const r2 = computeCoverCropRect(600, 1200, 260, 260, 2.0, -5000, 5000);
    ok(r2.sx >= 0 && r2.sy >= 0 && r2.sx + r2.sw <= 600.001 && r2.sy + r2.sh <= 1200.001, 'portrait zoomed crop stays strictly in bounds');
    ok(Math.abs(r2.sw - 300) < 1e-6 && Math.abs(r2.sh - 300) < 1e-6, '2x zoom halves crop window size');

    const r3 = computeCoverCropRect(400, 400, 200, 200, 99, 0, 0);
    ok(Math.abs(r3.sw - 400 / 3) < 1e-4, 'zoom clamped to max 3x');
}

console.log('── identity-media: computePixelRgbFromRgba ──');
{
    const w = 28, h = 20;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            rgba[idx] = Math.round((x / (w - 1)) * 240);
            rgba[idx + 1] = 100;
            rgba[idx + 2] = Math.round((y / (h - 1)) * 200);
            rgba[idx + 3] = 255;
        }
    }
    const rgb = computePixelRgbFromRgba(rgba, w, h, FRAME_INNER_W, FRAME_INNER_H);
    ok(rgb.length === FRAME_INNER_W * FRAME_INNER_H * 3, 'pixelRgb length is 14*10*3 = 420');
    ok(rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255), 'all quantized RGB channels are integers 0..255');
    ok(rgb[(0 * FRAME_INNER_W + (FRAME_INNER_W - 1)) * 3] > rgb[0], 'horizontal gradient direction preserved');

    // Non-square tall source center-crops cleanly
    const tallRgba = new Uint8ClampedArray(10 * 40 * 4).fill(200);
    const tallRgb = computePixelRgbFromRgba(tallRgba, 10, 40, FRAME_INNER_W, FRAME_INNER_H);
    ok(tallRgb.length === 420 && tallRgb.every(v => v >= 0 && v <= 255), 'tall portrait buffer downsamples to 420 ints');
}

console.log('── identity-media: normalizePlates ──');
{
    const longCap = 'x'.repeat(200);
    const raw = Array.from({ length: 8 }, (_, i) => ({
        id: 'p' + i,
        caption: i === 0 ? `  ${longCap}  ` : `note ${i}`,
        dataUrl: 'data:image/webp;base64,AA==',
        pixelRgb: i === 0 ? new Array(420).fill(128) : [1, 2, 3],
    }));
    const norm = normalizePlates(raw);
    ok(norm.length === MAX_PLATES, 'caps plates at MAX_PLATES (5)');
    ok(norm[0].caption.length === CAPTION_MAX_LEN, 'clamps caption to 120 chars');
    ok(Array.isArray(norm[0].pixelRgb) && norm[0].pixelRgb.length === 420, 'keeps valid 420-length pixelRgb');
    ok(norm[1].pixelRgb === null, 'drops malformed pixelRgb');
}

console.log('── gallery-break: personal plate alternation ──');
{
    localStorageStore.clear();
    AppState.personalPlates = [];
    const m1 = GalleryBreak.pickBreakItem();
    ok(m1.kind === 'museum', 'falls back to museum painting when no personal plates exist');

    AppState.personalPlates = [
        { id: 'pl_1', caption: 'Late night desk', dataUrl: 'data:image/webp;base64,AAA=', createdAt: 1764000000000 },
    ];
    localStorageStore.clear();
    const p1 = GalleryBreak.pickBreakItem();
    const p2 = GalleryBreak.pickBreakItem();
    const p3 = GalleryBreak.pickBreakItem();
    ok(p1.kind === 'plate' && p1.plateId === 'pl_1', 'first break picks personal plate when available');
    ok(p2.kind === 'museum', 'second break alternates to museum painting');
    ok(p3.kind === 'plate' && p3.plateId === 'pl_1', 'third break alternates back to personal plate');
}

console.log('── shadow-duel: YOU vs Ghost-You avatars ──');
{
    const testPfp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    AppState.profilePicData = testPfp;
    const yesterdayDuel = {
        preset: 'yesterday', label: 'Yesterday You', shortLabel: 'YESTERDAY',
        outcome: 'win', userPts: 5, ghostPts: 3, gradedCount: 4, paceAvgGapSecs: 4,
        userStats: { pts: 5, graded: 4, correct: 3, accuracyPct: 75, avgSecs: 40 },
        ghostStats: { pts: 3, elo: 1200, graded: 4, correct: 2, accuracyPct: 50, avgSecs: 44 },
        splits: [],
    };
    const yHtml = _renderDuelAutopsyHtml({ elapsed: 600, netElo: 12, chain: 1 }, yesterdayDuel);
    ok(yHtml.includes('da-avatar--user') && yHtml.includes(testPfp), 'user side renders PFP');
    ok(yHtml.includes('da-avatar--ghost'), 'yesterday opponent renders mirrored ghost-you PFP');

    const airDuel = { ...yesterdayDuel, preset: 'air1000', label: 'AIR 1000', shortLabel: 'AIR-1000' };
    const aHtml = _renderDuelAutopsyHtml({ elapsed: 600, netElo: 12, chain: 1 }, airDuel);
    ok(aHtml.includes('da-avatar--user'), 'user keeps PFP against AIR target');
    ok(!aHtml.includes('da-avatar--ghost') && aHtml.includes('da-avatar--mark'), 'AIR opponent gets geometric reticle instead of human PFP');

    AppState.profilePicData = null;
    const noPfpUser = duelAvatarHtml('user', yesterdayDuel);
    const noPfpOpp = duelAvatarHtml('opponent', yesterdayDuel);
    ok(noPfpUser.includes('da-avatar--mark') && noPfpOpp.includes('da-avatar--mark'), 'falls back to reticle marks when no PFP is set');
}

console.log('── heartbeat: VITALS biometric PFP ring ──');
{
    const btn = document.getElementById('hb-vitals-btn');
    const ring = document.getElementById('hb-vitals-ring');
    const img = document.getElementById('hb-vitals-pfp');
    const dot = document.getElementById('hb-vitals-dot');

    const testPfp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    AppState.profilePicData = testPfp;
    Heartbeat.syncVitalsPfp({ reservoirRatio: 0.72, frozen: false, spectrum: { css: '#a864ff' } });
    ok(btn.classList.contains('has-pfp'), 'hb-vitals-btn gains has-pfp when PFP set');
    ok(ring.hidden === false && dot.hidden === true, 'ring shown and plain dot hidden when PFP set');
    ok(img.src === testPfp, 'PFP image src synced');
    ok(ring.style.getPropertyValue('--hb-ring-pct') === '72%', 'ring percentage reflects reservoirRatio');
    ok(ring.style.getPropertyValue('--hb-ring-color') === '#a864ff', 'ring color tracks Heartbeat spectrum');

    Heartbeat.syncVitalsPfp({ reservoirRatio: 0.5, frozen: true, spectrum: { css: '#a864ff' } });
    ok(ring.style.getPropertyValue('--hb-ring-color') === '#6ee7b7', 'ring turns cryo green when frozen');

    AppState.profilePicData = null;
    Heartbeat.syncVitalsPfp({ reservoirRatio: 0.5, frozen: false, spectrum: { css: '#a864ff' } });
    ok(!btn.classList.contains('has-pfp') && ring.hidden === true && dot.hidden === false, 'ring hides and dot restores when PFP cleared');
}

console.log('── sw.js: precache + version bump ──');
{
    const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const m = swSrc.match(/const VERSION = 'jeemax-v(\d+)'/);
    ok(m && Number(m[1]) >= 143, 'sw.js VERSION bumped to >= v143');
    ok(swSrc.includes("'./identity-media.js'") && swSrc.includes("'./identity-media.css'"), 'sw.js precaches identity-media.js and identity-media.css');
}

console.log(`\nAll identity-media assertions passed (${passed} checks).`);
process.exit(0);
