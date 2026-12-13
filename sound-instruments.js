/**
 * sound-instruments.js — Hybrid Physical Modeling & CC0 Micro-Sample Engine
 *
 * Stage 1 (0 KB, ~25 ms boot bake):
 *   - 40 ms procedural instrument body Convolver IRs (soundboard, celloBody, warmCab)
 *   - Stretched-inharmonic Felt Piano buffers
 *   - Karplus-Strong Plucked Nylon Guitar, Concert Harp & Cello Pizzicato Bass
 *   - Modal Bar Marimba & acoustic procedural Foley fallbacks
 *
 * Stage 2 (<300 KB CC0 1.0 micro-kit, non-blocking upgrade):
 *   - Decodes 5 tiny 32 kHz mono MP3 sprites in assets/audio/, onset-trims every
 *     slice to defeat MP3 priming delay across Safari & Chromium, builds seamless
 *     equal-power bowed cello loop buffers, and atomically upgrades each bank.
 *
 * All ephemeral AudioNodes are explicitly disconnected on source.onended for
 * multi-hour iPadOS WebKit stability.
 */

import { KIT_MANIFEST } from './assets/audio/kit-manifest.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function _nyquistSafe(ac, hz) {
    const maxHz = Math.max(1200, (ac && ac.sampleRate ? ac.sampleRate : 44100) * 0.44);
    return clamp(hz, 24, maxHz);
}

function _createPanner(ac, panVal) {
    if (typeof ac.createStereoPanner === 'function') {
        const p = ac.createStereoPanner();
        p.pan.value = clamp(panVal || 0, -1, 1);
        return p;
    }
    const g = ac.createGain();
    g.gain.value = 1.0;
    return g;
}

/**
 * Create a tiny (~40 ms) procedural wooden instrument body ConvolverNode.
 * Placed before hall reverb so plucked/struck voices resonate inside real wood.
 */
export function createBodyConvolver(ac, kind = 'soundboard') {
    const sr = ac.sampleRate || 44100;
    const durSecs = kind === 'celloBody' ? 0.048 : (kind === 'warmCab' ? 0.032 : 0.042);
    const len = Math.max(256, Math.floor(sr * durSecs));
    const ir = ac.createBuffer(2, len, sr);

    const modes = kind === 'celloBody'
        ? [[104, 0.42, 34], [214, 0.34, 48], [435, 0.24, 70], [685, 0.16, 95], [1420, 0.08, 150]]
        : kind === 'warmCab'
            ? [[138, 0.36, 52], [355, 0.28, 78], [910, 0.14, 130]]
            : [[94, 0.34, 42], [182, 0.30, 56], [318, 0.24, 72], [548, 0.16, 98], [920, 0.09, 145]];

    for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        let lp = 0;
        let sumSq = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            let s = i === 0 ? 0.68 : 0;
            for (let m = 0; m < modes.length; m++) {
                const [hz, amp, damp] = modes[m];
                const phaseShift = ch === 0 ? 0 : 0.35 * (m + 1);
                s += amp * Math.sin(2 * Math.PI * hz * t + phaseShift) * Math.exp(-damp * t);
            }
            const noiseEnv = Math.exp(-t * 95);
            const diffuse = (Math.random() * 2 - 1) * 0.14 * noiseEnv;
            lp += (diffuse - lp) * 0.28;
            const val = (s * 0.45 + lp) * (1 - i / len);
            data[i] = val;
            sumSq += val * val;
        }
        const rms = Math.sqrt(sumSq / len) || 1;
        const norm = 0.16 / rms;
        for (let i = 0; i < len; i++) {
            data[i] = clamp(data[i] * norm, -0.92, 0.92);
        }
    }

    const conv = ac.createConvolver();
    conv.buffer = ir;
    return conv;
}

// ── Stage 1: Boot-Baked 0 KB Physical Modeling Synthesizers ─────────────────

function _normalizeBuffer(buf, targetPeak = 0.72) {
    const ch = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
    }
    if (peak > 1e-6) {
        const g = targetPeak / peak;
        for (let i = 0; i < ch.length; i++) ch[i] *= g;
    }
    return buf;
}

/** Stretched-inharmonic felt piano key with soft hammer thud + wooden bed tap. */
function _bakeFeltPianoZone(ac, midi, durSecs = 2.0) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const B = 0.00022;
    const partials = [];
    for (let n = 1; n <= 9; n++) {
        const freq = f0 * n * Math.sqrt(1 + B * n * n);
        if (freq > sr * 0.42) break;
        const amp = Math.pow(1 / n, 1.48) * (n === 2 ? 0.85 : 1.0);
        const decay = (1.35 + 1.45 * (60 / Math.max(36, midi))) / Math.pow(n, 0.72);
        partials.push({ freq, amp, decay });
    }

    let thudLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.007 ? (t / 0.007) : 1.0;
        let s = 0;
        for (let p = 0; p < partials.length; p++) {
            const pt = partials[p];
            const env = Math.exp(-t / pt.decay);
            // Twin-string slight unison beating on lower 3 partials
            const unison = p < 3 ? 0.22 * Math.sin(2 * Math.PI * pt.freq * 1.0007 * t) : 0;
            s += pt.amp * env * (Math.sin(2 * Math.PI * pt.freq * t) + unison);
        }
        // Soft felt-hammer low-mid knock (0..28 ms)
        if (t < 0.032) {
            const hEnv = Math.exp(-t / 0.0075);
            const raw = (Math.random() * 2 - 1) * 0.28 + Math.sin(2 * Math.PI * (135 - t * 1800) * t) * 0.22;
            thudLp += (raw - thudLp) * 0.18;
            s += thudLp * hEnv * 0.48;
        }
        const tailFade = i > len - sr * 0.12 ? (len - i) / (sr * 0.12) : 1.0;
        out[i] = s * atk * tailFade;
    }
    return _normalizeBuffer(buf, 0.72);
}

/** Karplus-Strong fractional waveguide string (Nylon Guitar / Harp / Cello Pizz). */
function _bakeKarplusZone(ac, midi, opts = {}) {
    const sr = ac.sampleRate || 44100;
    const durSecs = opts.durSecs || 1.65;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    const freq = midiToFreq(midi);
    const period = Math.max(4, sr / freq);
    const intDelay = Math.floor(period);
    const frac = period - intDelay;
    const delayBuf = new Float32Array(intDelay + 2);

    // Warm shaped pluck excitation + pick-position comb notch
    const pickPos = opts.pickPos != null ? opts.pickPos : 0.18;
    const combDelay = Math.max(1, Math.round(period * pickPos));
    const exc = new Float32Array(intDelay + 2);
    let lpExc = 0;
    const excSmooth = opts.excSmooth != null ? opts.excSmooth : 0.42;
    for (let i = 0; i < exc.length; i++) {
        const win = Math.sin(Math.PI * (i / exc.length));
        const w = (Math.random() * 2 - 1) * (0.45 + 0.55 * win);
        lpExc += (w - lpExc) * excSmooth;
        exc[i] = lpExc;
    }
    for (let i = 0; i < delayBuf.length; i++) {
        const j = i - combDelay;
        delayBuf[i] = exc[i] - (j >= 0 ? 0.65 * exc[j] : 0);
    }

    const damp = clamp(opts.damp != null ? opts.damp : 0.44, 0.12, 0.85);
    const decay = clamp(opts.decay != null ? opts.decay : 0.9968, 0.985, 0.9994);
    const bodyHz = opts.bodyHz || 110;
    let idx = 0;
    let lpState = 0;
    let prevOut = 0;
    let dcX = 0;
    let dcY = 0;

    for (let i = 0; i < len; i++) {
        const idxNext = (idx + 1) % delayBuf.length;
        const idxPrev = (idx + delayBuf.length - intDelay) % delayBuf.length;
        const idxPrev2 = (idx + delayBuf.length - intDelay - 1) % delayBuf.length;

        const delayed = delayBuf[idxPrev] * (1 - frac) + delayBuf[idxPrev2] * frac;
        lpState = lpState + damp * (delayed - lpState);
        const fed = lpState * decay;
        delayBuf[idx] = fed;

        // Subtle fingerboard / bridge thump on first 22 ms
        const t = i / sr;
        let sample = fed;
        if (t < 0.025 && opts.bodyAmp) {
            sample += Math.sin(2 * Math.PI * bodyHz * t) * Math.exp(-t / 0.006) * opts.bodyAmp;
        }
        // DC block
        dcY = sample - dcX + 0.996 * dcY;
        dcX = sample;
        prevOut = dcY;
        const fadeOut = i > len - sr * 0.12 ? (len - i) / (sr * 0.12) : 1.0;
        out[i] = prevOut * fadeOut;
        idx = idxNext;
    }
    return _normalizeBuffer(buf, opts.peak || 0.72);
}

/** Modal bar marimba synthesis (1 : 3.98 : 9.95 eigenratios + yarn mallet). */
function _bakeMarimbaZone(ac, midi, durSecs = 0.85) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const f1 = f0 * 3.98;
    const f2 = f0 * 9.95;
    let malletLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.004 ? t / 0.004 : 1.0;
        let s = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / 0.24);
        if (f1 < sr * 0.42) s += 0.30 * Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t / 0.055);
        if (f2 < sr * 0.42) s += 0.10 * Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t / 0.018);
        if (t < 0.014) {
            malletLp += ((Math.random() * 2 - 1) - malletLp) * 0.16;
            s += malletLp * Math.exp(-t / 0.0035) * 0.24;
        }
        out[i] = s * atk * (i > len - sr * 0.06 ? (len - i) / (sr * 0.06) : 1.0);
    }
    return _normalizeBuffer(buf, 0.72);
}

/** Warm Felt-Mallet Vibraphone bar synthesis (pure 1 : 3.99 modal bar + soft yarn knock, zero piercing ring). */
function _bakeVibraphoneZone(ac, midi, durSecs = 2.35) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const f1 = f0 * 3.99;
    const f2 = f0 * 2.001; // soft warm body resonance
    let yarnLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.008 ? t / 0.008 : 1.0;
        const fundDecay = 1.05 + 0.55 * (60 / Math.max(45, midi));
        // Gentle slow acoustic resonator beating (~3.4 Hz) baked cleanly into the sustain tail
        const motor = 0.88 + 0.12 * Math.sin(2 * Math.PI * 3.4 * t);
        let s = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / fundDecay) * motor;
        if (f2 < sr * 0.42) s += 0.11 * Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t / 0.34);
        if (f1 < sr * 0.42) s += 0.14 * Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t / 0.14);
        if (t < 0.022) {
            yarnLp += ((Math.random() * 2 - 1) - yarnLp) * 0.14;
            s += yarnLp * Math.exp(-t / 0.005) * 0.22;
        }
        const tailFade = i > len - sr * 0.14 ? (len - i) / (sr * 0.14) : 1.0;
        out[i] = s * atk * tailFade;
    }
    return _normalizeBuffer(buf, 0.70);
}

/** Soft Wooden Kalimba / Thumb-Piano tine synthesis (warm wooden cavity + rounded tine pluck). */
function _bakeKalimbaZone(ac, midi, durSecs = 1.15) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const fWood = Math.min(sr * 0.38, f0 * 2.02);
    const fTine = f0 * 6.24;
    let thumbLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.004 ? t / 0.004 : 1.0;
        let s = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / 0.42);
        s += 0.20 * Math.sin(2 * Math.PI * fWood * t) * Math.exp(-t / 0.11);
        if (fTine < sr * 0.40) s += 0.065 * Math.sin(2 * Math.PI * fTine * t) * Math.exp(-t / 0.026);
        if (t < 0.015) {
            thumbLp += ((Math.random() * 2 - 1) - thumbLp) * 0.18;
            s += thumbLp * Math.exp(-t / 0.0038) * 0.24;
        }
        const tailFade = i > len - sr * 0.08 ? (len - i) / (sr * 0.08) : 1.0;
        out[i] = s * atk * tailFade;
    }
    return _normalizeBuffer(buf, 0.72);
}

/** Acoustic procedural Foley hits so offline/pre-load never sounds synthetic. */
function _bakeFoleyBank(ac) {
    const sr = ac.sampleRate || 44100;
    const make = (secs, fn, peak = 0.76) => {
        const len = Math.max(64, Math.floor(sr * secs));
        const buf = ac.createBuffer(1, len, sr);
        fn(buf.getChannelData(0), len, sr);
        return _normalizeBuffer(buf, peak);
    };

    const kick = make(0.38, (d, len) => {
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const f = 46 + 72 * Math.exp(-t / 0.028);
            const body = Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.11);
            lp += ((Math.random() * 2 - 1) - lp) * 0.12;
            const felt = lp * Math.exp(-t / 0.008) * 0.35;
            const atk = t < 0.004 ? t / 0.004 : 1.0;
            d[i] = (body + felt) * atk;
        }
    }, 0.78);

    const cajon = make(0.24, (d, len) => {
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const wood = Math.sin(2 * Math.PI * (168 - 55 * (1 - Math.exp(-t / 0.015))) * t) * Math.exp(-t / 0.048);
            const tap = Math.sin(2 * Math.PI * 520 * t) * Math.exp(-t / 0.016) * 0.35;
            lp += ((Math.random() * 2 - 1) - lp) * 0.25;
            d[i] = (wood + tap + lp * Math.exp(-t / 0.012) * 0.30) * (t < 0.002 ? t / 0.002 : 1.0);
        }
    }, 0.74);

    const rim = make(0.16, (d, len) => {
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const s = (Math.sin(2 * Math.PI * 1080 * t) + 0.42 * Math.sin(2 * Math.PI * 2460 * t)) * Math.exp(-t / 0.014);
            d[i] = s * (t < 0.0015 ? t / 0.0015 : 1.0);
        }
    }, 0.72);

    const shaker = make(0.18, (d, len) => {
        let hpPrev = 0, lp = 0, prevIn = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const env = (t < 0.008 ? t / 0.008 : 1.0) * Math.exp(-Math.max(0, t - 0.006) / 0.024);
            const w = Math.random() * 2 - 1;
            const hp = 0.82 * (hpPrev + w - prevIn);
            prevIn = w;
            hpPrev = hp;
            lp += (hp - lp) * 0.45;
            d[i] = lp * env;
        }
    }, 0.65);

    const brush = make(0.28, (d, len) => {
        let hpPrev = 0, lp = 0, prevIn = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const env = (t < 0.022 ? t / 0.022 : 1.0) * Math.exp(-Math.max(0, t - 0.022) / 0.055);
            const w = (Math.random() + Math.random() - 1) * 0.7;
            const hp = 0.85 * (hpPrev + w - prevIn);
            prevIn = w;
            hpPrev = hp;
            lp += (hp - lp) * 0.36;
            d[i] = lp * env;
        }
    }, 0.62);

    const pedal = make(0.36, (d, len) => {
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const env = (t < 0.018 ? t / 0.018 : 1.0) * Math.exp(-t / 0.09);
            const w = (Math.random() * 2 - 1) * 0.45 + Math.sin(2 * Math.PI * 105 * t) * 0.25;
            lp += (w - lp) * 0.08;
            d[i] = lp * env;
        }
    }, 0.50);

    return { kick, cajon, rim, shaker, brush, pedal };
}

/** Custom band-limited warm bowed cello PeriodicWave for Stage 1 procedural strings. */
function _getCelloWave(ac) {
    const N = 24;
    const real = new Float32Array(N + 1);
    const imag = new Float32Array(N + 1);
    for (let n = 1; n <= N; n++) {
        // Warm sawtooth-like bow spectrum rolled off gently above 7th harmonic
        imag[n] = (1 / Math.pow(n, 1.32)) * Math.exp(-n * 0.06);
    }
    return ac.createPeriodicWave(real, imag);
}

// ── Stage 2: Onset-Trimmed Sprite Slicer & Seamless Bowed Cello Loop Builder ──

function _sliceAndTrim(ac, decoded, sliceSpec) {
    const sr = decoded.sampleRate;
    const chData = decoded.getChannelData(0);

    // Widen search window by -15ms/+35ms to absorb MP3 encoder priming delay cleanly
    const searchStart = Math.max(0, Math.floor((sliceSpec.start - 0.015) * sr));
    const searchEnd = Math.min(chData.length, Math.floor((sliceSpec.start + sliceSpec.dur + 0.035) * sr));
    const scanLimit = Math.min(searchEnd, searchStart + Math.floor(0.11 * sr));

    let onset = searchStart;
    const thresh = sliceSpec.bank === 'foley' ? 0.005 : 0.006;
    for (let i = searchStart; i < scanLimit; i++) {
        if (Math.abs(chData[i]) >= thresh) {
            onset = Math.max(searchStart, i - Math.floor(0.0025 * sr));
            break;
        }
    }

    const maxSamples = Math.min(searchEnd - onset, Math.floor(sliceSpec.dur * sr));
    const len = Math.max(128, maxSamples);
    const outBuf = ac.createBuffer(1, len, sr);
    const out = outBuf.getChannelData(0);

    const fadeIn = Math.min(Math.floor(0.003 * sr), Math.floor(len * 0.1));
    const fadeOut = Math.min(Math.floor(0.028 * sr), Math.floor(len * 0.25));

    let peak = 0;
    for (let i = 0; i < len; i++) {
        let s = chData[onset + i] || 0;
        if (i < fadeIn) s *= i / fadeIn;
        if (i >= len - fadeOut) s *= (len - i) / fadeOut;
        out[i] = s;
        const a = Math.abs(s);
        if (a > peak) peak = a;
    }

    const targetPeak = sliceSpec.bank === 'celloBowed' ? 0.66 : (sliceSpec.bank === 'foley' ? 0.76 : 0.72);
    if (peak > 1e-5) {
        const g = targetPeak / peak;
        for (let i = 0; i < len; i++) out[i] *= g;
    }

    // Build seamless equal-power loop core for bowed cello sustain
    let loopBuffer = null;
    if (sliceSpec.loopable && len > Math.floor(sr * 1.1)) {
        const coreStart = Math.floor(0.32 * sr);
        const coreEnd = Math.min(len - Math.floor(0.10 * sr), Math.floor(1.95 * sr));
        const xfade = Math.floor(0.28 * sr);
        const loopLen = coreEnd - coreStart - xfade;
        if (loopLen > Math.floor(sr * 0.45)) {
            loopBuffer = ac.createBuffer(1, loopLen, sr);
            const lOut = loopBuffer.getChannelData(0);
            for (let i = 0; i < loopLen; i++) {
                if (i < xfade) {
                    const p = i / xfade;
                    const a = Math.sin(p * Math.PI * 0.5);
                    const b = Math.cos(p * Math.PI * 0.5);
                    lOut[i] = out[coreStart + i] * a + out[coreStart + loopLen + i] * b;
                } else {
                    lOut[i] = out[coreStart + i];
                }
            }
        }
    }

    return {
        id: sliceSpec.id,
        bank: sliceSpec.bank,
        midi: sliceSpec.midi,
        detuneCents: sliceSpec.detuneCents || 0,
        buffer: outBuf,
        loopBuffer,
    };
}

// ── Instrument Engine Factory ───────────────────────────────────────────────

export function createInstrumentEngine(ac, opts = {}) {
    const onVoiceCleaned = typeof opts.onVoiceCleaned === 'function' ? opts.onVoiceCleaned : () => {};
    let _disposed = false;
    let _loadingStarted = false;
    let _loadedPacks = 0;
    const _totalPacks = Object.keys(KIT_MANIFEST.packs || {}).length;

    const _procBanks = {
        feltPiano: [48, 54, 60, 66, 72].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeFeltPianoZone(ac, m, 1.95) })),
        nylonGuitar: [45, 52, 59, 66].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 1.60, pickPos: 0.18, damp: 0.44, decay: 0.9966, excSmooth: 0.46, bodyHz: 108, bodyAmp: 0.08 }),
        })),
        harp: [48, 55, 62, 69].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 1.85, pickPos: 0.28, damp: 0.52, decay: 0.9978, excSmooth: 0.58, peak: 0.70 }),
        })),
        pizzBass: [36, 43, 50].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 0.90, pickPos: 0.14, damp: 0.26, decay: 0.9942, excSmooth: 0.28, bodyHz: 88, bodyAmp: 0.18, peak: 0.76 }),
        })),
        marimba: [48, 60, 72].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeMarimbaZone(ac, m, 0.85) })),
        warmVibes: [54, 62, 70, 78].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeVibraphoneZone(ac, m, 2.35) })),
        kalimba: [55, 63, 71].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeKalimbaZone(ac, m, 1.15) })),
    };
    const _procFoley = _bakeFoleyBank(ac);
    const _celloWave = _getCelloWave(ac);

    // Gentle asymmetric tape/tube warmth curve for vintage Rhodes loud notes
    const _rhodesDriveCurve = (() => {
        const n = 512;
        const c = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const x = (i * 2) / n - 1;
            c[i] = Math.tanh((x + 0.06 * x * x) * 1.45) / Math.tanh(1.45);
        }
        return c;
    })();

    const _sampleBanks = Object.create(null);
    let _sampleFoley = null;

    function _autoClean(src, nodes) {
        if (!src) return;
        src.onended = () => {
            onVoiceCleaned();
            for (let i = 0; i < nodes.length; i++) {
                if (!nodes[i]) continue;
                try { nodes[i].disconnect(); } catch (_) {}
            }
            try { src.onended = null; } catch (_) {}
        };
    }

    function _pickZone(bank, midi) {
        const zones = _sampleBanks[bank] || _procBanks[bank];
        if (!zones || !zones.length) return null;
        let best = zones[0];
        let bestDist = Infinity;
        for (let i = 0; i < zones.length; i++) {
            const d = Math.abs(zones[i].midi - midi);
            if (d < bestDist) {
                bestDist = d;
                best = zones[i];
            }
        }
        return best;
    }

    function _wireDestinations(node, cleanList, dests) {
        if (!dests) return;
        const pairs = [
            [dests.dry, dests.dryGain != null ? dests.dryGain : 1.0],
            [dests.body, dests.bodyGain != null ? dests.bodyGain : 0],
            [dests.rev, dests.revGain != null ? dests.revGain : 0],
            [dests.del, dests.delGain != null ? dests.delGain : 0],
            [dests.shim, dests.shimGain != null ? dests.shimGain : 0],
        ];
        for (let i = 0; i < pairs.length; i++) {
            const [target, amt] = pairs[i];
            if (!target || !(amt > 0.002)) continue;
            if (Math.abs(amt - 1.0) < 0.01) {
                node.connect(target);
            } else {
                const sg = ac.createGain();
                sg.gain.value = clamp(amt, 0, 1.5);
                node.connect(sg).connect(target);
                cleanList.push(sg);
            }
        }
    }

    async function loadMicroKit() {
        if (_disposed || _loadingStarted) return false;
        _loadingStarted = true;
        if (typeof fetch !== 'function' || !KIT_MANIFEST || !KIT_MANIFEST.packs) return false;

        const entries = Object.entries(KIT_MANIFEST.packs);
        await Promise.allSettled(entries.map(async ([packId, pack]) => {
            try {
                const url = `./assets/audio/${pack.file}`;
                const res = await fetch(url);
                if (!res || !res.ok) return;
                const ab = await res.arrayBuffer();
                if (_disposed || !ac || ac.state === 'closed') return;
                const decoded = await ac.decodeAudioData(ab);
                if (_disposed || !decoded) return;

                const grouped = Object.create(null);
                const foleyMap = Object.create(null);

                for (let i = 0; i < pack.slices.length; i++) {
                    const sl = pack.slices[i];
                    const item = _sliceAndTrim(ac, decoded, sl);
                    if (sl.bank === 'foley') {
                        foleyMap[sl.id] = item.buffer;
                    } else {
                        if (!grouped[sl.bank]) grouped[sl.bank] = [];
                        grouped[sl.bank].push(item);
                    }
                }

                if (Object.keys(foleyMap).length > 0) {
                    _sampleFoley = Object.assign({}, _sampleFoley || {}, foleyMap);
                }
                for (const [bankName, list] of Object.entries(grouped)) {
                    _sampleBanks[bankName] = list;
                }
                _loadedPacks += 1;
            } catch (_) {
                // Silent fallback to Stage 1 procedural physical models
            }
        }));
        return _loadedPacks > 0;
    }

    /** Play a pitched sample/physical-model zone with velocity filter, legato glide & delayed vibrato. */
    function playZoneNote(p) {
        if (_disposed) return false;
        const zone = _pickZone(p.bank, p.midi);
        if (!zone || !zone.buffer) return false;

        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const vel = clamp(p.vel != null ? p.vel : 0.7, 0.02, 1.4);
        const dur = Math.max(0.08, p.dur || 1.2);
        const driftCents = (Math.random() - 0.5) * 1.4;

        const useLoop = Boolean(p.loop && zone.loopBuffer);
        const src = ac.createBufferSource();
        src.buffer = useLoop ? zone.loopBuffer : zone.buffer;
        if (useLoop) src.loop = true;

        const semitones = (p.midi - zone.midi) + (driftCents - (zone.detuneCents || 0)) / 100;
        const targetRate = clamp(Math.pow(2, semitones / 12), 0.35, 2.8);
        if (p.fromMidi != null && Math.abs(p.fromMidi - p.midi) >= 0.5 && Math.abs(p.fromMidi - p.midi) <= 14) {
            const fromSemi = (p.fromMidi - zone.midi) + (driftCents - (zone.detuneCents || 0)) / 100;
            const startRate = clamp(Math.pow(2, fromSemi / 12), 0.35, 2.8);
            src.playbackRate.setValueAtTime(startRate, t);
            src.playbackRate.exponentialRampToValueAtTime(targetRate, t + (p.glideSecs || 0.068));
        } else {
            src.playbackRate.setValueAtTime(targetRate, t);
        }

        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = p.lpQ != null ? p.lpQ : 0.55;
        const baseCut = p.lpFreq || (p.bank === 'pizzBass' ? 1250 : 4200);
        lp.frequency.setValueAtTime(_nyquistSafe(ac, baseCut * (0.55 + 0.55 * clamp(vel, 0.2, 1.1))), t);

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : 0.006, 0.002, dur * 0.45);
        const rel = clamp(p.rel != null ? p.rel : Math.min(0.45, dur * 0.38), 0.04, dur * 0.85);
        const peak = clamp((p.amp != null ? p.amp : 0.18) * vel, 0.0005, 0.55);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        if (dur > atk + rel + 0.02) {
            g.gain.setValueAtTime(peak * (p.sustainMul != null ? p.sustainMul : 0.92), t + dur - rel);
        }
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const cleanList = [src, lp, pan, g];

        // Delayed vibrato for lyrical bowed solo lines (enters gently ~0.5s after onset)
        let vibOsc = null;
        if (p.delayedVibrato && dur > 0.7 && src.detune) {
            vibOsc = ac.createOscillator();
            const vibG = ac.createGain();
            vibOsc.type = 'sine';
            vibOsc.frequency.value = 5.1 + (Math.random() - 0.5) * 0.3;
            vibG.gain.setValueAtTime(0.001, t);
            vibG.gain.linearRampToValueAtTime(4.5, t + Math.min(dur * 0.7, 1.35));
            vibOsc.connect(vibG).connect(src.detune);
            vibOsc.start(t);
            vibOsc.stop(t + dur + 0.06);
            cleanList.push(vibOsc, vibG);
        }

        src.connect(lp).connect(pan).connect(g);
        _wireDestinations(g, cleanList, p.destinations);

        const playDur = useLoop ? (dur + 0.05) : Math.min(dur + 0.05, (src.buffer.duration / targetRate) + 0.03);
        _autoClean(src, cleanList);
        src.start(t);
        src.stop(t + Math.max(0.06, playDur));
        return true;
    }

    /** Vintage Tine Rhodes: separate 40 ms metallic tine-ping + warm reed body + stereo tremolo. */
    function playRhodesNote(p) {
        if (_disposed) return false;
        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const freq = clamp(p.freq || midiToFreq(p.midi || 60), 65, 2400);
        const vel = clamp(p.vel != null ? p.vel : 0.75, 0.02, 1.35);
        const dur = clamp(p.dur || 1.45, 0.14, 4.5);
        const softness = clamp(p.softness != null ? p.softness : 1.0, 1.0, 4.5);
        const atk = clamp(p.atk != null ? p.atk : 0.006 * softness, 0.003, dur * 0.35);
        const peak = clamp((p.amp != null ? p.amp : 0.105) * vel, 0.0005, 0.28);
        const drift = (Math.random() - 0.5) * 1.4;

        // 1. Warm reed body (fundamental + soft 2.0025x overtone)
        const car = ac.createOscillator();
        const ov = ac.createOscillator();
        const ovG = ac.createGain();
        car.type = 'sine';
        ov.type = 'sine';
        car.frequency.setValueAtTime(freq, t);
        ov.frequency.setValueAtTime(freq * 2.0025, t);
        car.detune.value = drift;
        ov.detune.value = drift;
        ovG.gain.setValueAtTime(0.24 * vel, t);
        ovG.gain.exponentialRampToValueAtTime(0.001, t + Math.min(dur * 0.55, 0.65));

        // 2. Separate 42 ms metallic bell-tine transient (7.01x FM burst)
        const tineCar = ac.createOscillator();
        const tineMod = ac.createOscillator();
        const tineModG = ac.createGain();
        const tineG = ac.createGain();
        tineCar.type = 'sine';
        tineMod.type = 'sine';
        tineCar.frequency.setValueAtTime(freq, t);
        tineMod.frequency.setValueAtTime(freq * 3.004, t);
        tineModG.gain.setValueAtTime(freq * (0.16 + 0.24 * clamp(vel, 0.1, 1.0)), t);
        tineModG.gain.exponentialRampToValueAtTime(1.0, t + 0.028);
        tineG.gain.setValueAtTime(0.0001, t);
        tineG.gain.linearRampToValueAtTime((peak * (0.07 + 0.06 * clamp(vel, 0.1, 1.0))) / softness, t + 0.004);
        tineG.gain.exponentialRampToValueAtTime(0.0001, t + 0.044);

        const sum = ac.createGain();
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.55;
        lp.frequency.setValueAtTime(_nyquistSafe(ac, (1350 + vel * 1350) / Math.sqrt(softness)), t);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, Math.max(420, freq * 2.4)), t + Math.min(dur, 0.85));

        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const cleanList = [car, ov, ovG, tineCar, tineMod, tineModG, tineG, sum, lp, g, pan];

        car.connect(sum);
        ov.connect(ovG).connect(sum);
        tineMod.connect(tineModG).connect(tineCar.frequency);
        tineCar.connect(tineG).connect(sum);

        let post = sum;
        if (vel > 0.94) {
            const bark = ac.createWaveShaper();
            bark.curve = _rhodesDriveCurve;
            post.connect(bark);
            post = bark;
            cleanList.push(bark);
        }

        post.connect(lp).connect(pan).connect(g);

        if (p.tremolo && dur > 0.9 && pan.pan) {
            const trOsc = ac.createOscillator();
            const trG = ac.createGain();
            trOsc.type = 'sine';
            trOsc.frequency.value = 3.6;
            trG.gain.value = 0.26;
            trOsc.connect(trG).connect(pan.pan);
            trOsc.start(t);
            trOsc.stop(t + dur + 0.05);
            cleanList.push(trOsc, trG);
        }

        _wireDestinations(g, cleanList, p.destinations);
        _autoClean(car, cleanList);
        car.start(t);
        ov.start(t);
        tineCar.start(t);
        tineMod.start(t);
        car.stop(t + dur + 0.05);
        ov.stop(t + dur + 0.05);
        tineCar.stop(t + 0.08);
        tineMod.stop(t + 0.08);
        return true;
    }

    /** Bowed Chamber String Voice (real CC0 looped cello when loaded, else formant PeriodicWave). */
    function playBowedEnsembleNote(p) {
        if (_disposed) return false;
        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const dur = Math.max(0.8, p.dur || 6.0);
        const vel = clamp(p.vel != null ? p.vel : 0.7, 0.02, 1.3);
        const filterLift = clamp(p.filterLift != null ? p.filterLift : 0.7, 0.1, 1.2);

        if (_sampleBanks.celloBowed && _sampleBanks.celloBowed.length > 0) {
            return playZoneNote({
                bank: 'celloBowed',
                midi: p.midi,
                time: t,
                dur,
                vel,
                amp: p.amp != null ? p.amp : 0.115,
                atk: p.atk != null ? p.atk : Math.min(2.2, dur * 0.28),
                rel: p.rel != null ? p.rel : Math.min(3.0, dur * 0.34),
                pan: p.pan || 0,
                lpFreq: 720 + filterLift * 980,
                lpQ: 0.55,
                loop: true,
                delayedVibrato: p.vibrato === true,
                sustainMul: 0.94,
                destinations: p.destinations,
            });
        }

        // Stage 1 fallback: Formant-filtered band-limited cello/viola bow + delayed vibrato
        const freq = midiToFreq(p.midi);
        const oA = ac.createOscillator();
        const oB = ac.createOscillator();
        oA.setPeriodicWave(_celloWave);
        oB.setPeriodicWave(_celloWave);
        oA.frequency.setValueAtTime(freq, t);
        oB.frequency.setValueAtTime(freq, t);
        const drift = (Math.random() - 0.5) * 4.0;
        oA.detune.value = -5 + drift;
        oB.detune.value = 5 + drift;

        const formant = ac.createBiquadFilter();
        formant.type = 'peaking';
        formant.frequency.value = clamp(freq * 1.9, 190, 480);
        formant.Q.value = 1.35;
        formant.gain.value = 3.2;

        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.72;
        lp.frequency.setValueAtTime(_nyquistSafe(ac, 420), t);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, 780 + filterLift * 980), t + dur * 0.45);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, 440), t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : Math.min(2.4, dur * 0.30), 0.08, dur * 0.55);
        const rel = clamp(p.rel != null ? p.rel : Math.min(3.2, dur * 0.35), 0.15, dur * 0.65);
        const peak = clamp((p.amp != null ? p.amp : 0.068) * vel, 0.0005, 0.22);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        g.gain.setValueAtTime(peak * 0.92, t + Math.max(atk + 0.2, dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const vibOsc = ac.createOscillator();
        const vibG = ac.createGain();
        vibOsc.type = 'sine';
        vibOsc.frequency.value = 5.0 + (Math.random() - 0.5) * 0.35;
        vibG.gain.setValueAtTime(0.001, t);
        vibG.gain.linearRampToValueAtTime(10, t + Math.min(1.6, dur * 0.6));
        vibOsc.connect(vibG);
        vibG.connect(oA.detune);
        vibG.connect(oB.detune);

        const cleanList = [oA, oB, formant, lp, pan, g, vibOsc, vibG];
        oA.connect(formant);
        oB.connect(formant);
        formant.connect(lp).connect(pan).connect(g);
        _wireDestinations(g, cleanList, p.destinations);

        _autoClean(oA, cleanList);
        oA.start(t);
        oB.start(t);
        vibOsc.start(t);
        oA.stop(t + dur + 0.08);
        oB.stop(t + dur + 0.08);
        vibOsc.stop(t + dur + 0.08);
        return true;
    }

    /** Breathy Alto Wood-Flute / Ocarina Swell (zero-shrillness distant counter-voice for blooms & clearings). */
    function playWoodFluteNote(p) {
        if (_disposed) return false;
        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const dur = clamp(p.dur || 2.8, 0.45, 7.5);
        const vel = clamp(p.vel != null ? p.vel : 0.65, 0.02, 1.2);
        const midi = clamp(p.midi || 69, 52, 81);
        const freq = midiToFreq(midi);
        const fromFreq = (p.fromMidi != null && Math.abs(p.fromMidi - midi) >= 0.5 && Math.abs(p.fromMidi - midi) <= 12)
            ? midiToFreq(p.fromMidi)
            : null;
        const drift = (Math.random() - 0.5) * 2.2;

        // Warm hollow fundamental + gentle 2nd harmonic
        const fOsc = ac.createOscillator();
        const o2 = ac.createOscillator();
        const o2G = ac.createGain();
        fOsc.type = 'sine';
        o2.type = 'triangle';
        if (fromFreq) {
            fOsc.frequency.setValueAtTime(fromFreq, t);
            fOsc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.11, dur * 0.14));
            o2.frequency.setValueAtTime(fromFreq * 2, t);
            o2.frequency.exponentialRampToValueAtTime(freq * 2, t + Math.min(0.11, dur * 0.14));
        } else {
            fOsc.frequency.setValueAtTime(freq, t);
            o2.frequency.setValueAtTime(freq * 2, t);
        }
        fOsc.detune.value = drift;
        o2.detune.value = drift + 1.2;
        o2G.gain.value = 0.11;

        const sum = ac.createGain();
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.55;
        const cut = _nyquistSafe(ac, Math.min(1850, 920 + (p.filterLift != null ? p.filterLift : 0.6) * 760));
        lp.frequency.setValueAtTime(cut * 0.72, t);
        lp.frequency.exponentialRampToValueAtTime(cut, t + dur * 0.40);
        lp.frequency.exponentialRampToValueAtTime(cut * 0.70, t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : Math.min(0.68, dur * 0.28), 0.08, dur * 0.50);
        const rel = clamp(p.rel != null ? p.rel : Math.min(1.15, dur * 0.36), 0.14, dur * 0.60);
        const peak = clamp((p.amp != null ? p.amp : 0.058) * vel, 0.0004, 0.14);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        g.gain.setValueAtTime(peak * 0.90, t + Math.max(atk + 0.08, dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const cleanList = [fOsc, o2, o2G, sum, lp, pan, g];

        // Gentle delayed breath vibrato (enters softly mid-note)
        if (dur > 0.9) {
            const vib = ac.createOscillator();
            const vibG = ac.createGain();
            vib.type = 'sine';
            vib.frequency.value = 4.6 + (Math.random() - 0.5) * 0.3;
            vibG.gain.setValueAtTime(0.001, t);
            vibG.gain.linearRampToValueAtTime(5.5, t + Math.min(1.2, dur * 0.58));
            vib.connect(vibG);
            vibG.connect(fOsc.detune);
            vibG.connect(o2.detune);
            vib.start(t);
            vib.stop(t + dur + 0.06);
            cleanList.push(vib, vibG);
        }

        fOsc.connect(sum);
        o2.connect(o2G).connect(sum);
        sum.connect(lp).connect(pan).connect(g);
        _wireDestinations(g, cleanList, p.destinations);

        _autoClean(fOsc, cleanList);
        fOsc.start(t);
        o2.start(t);
        fOsc.stop(t + dur + 0.06);
        o2.stop(t + dur + 0.06);
        return true;
    }

    /** Acoustic Foley Hit (CC0 real foley when loaded, else procedural physical fallback). */
    function playFoley(p) {
        if (_disposed) return false;
        const buf = (_sampleFoley && _sampleFoley[p.id]) || _procFoley[p.id];
        if (!buf) return false;

        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const src = ac.createBufferSource();
        src.buffer = buf;
        const jitter = p.pitchJitter != null ? p.pitchJitter : 0.04;
        src.playbackRate.value = clamp(1 + (Math.random() * 2 - 1) * jitter, 0.78, 1.28);

        let chain = src;
        const cleanList = [src];
        if (p.hpFreq) {
            const hp = ac.createBiquadFilter();
            hp.type = 'highpass';
            hp.frequency.value = _nyquistSafe(ac, p.hpFreq);
            chain.connect(hp);
            chain = hp;
            cleanList.push(hp);
        }
        if (p.lpFreq) {
            const lp = ac.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = _nyquistSafe(ac, p.lpFreq);
            chain.connect(lp);
            chain = lp;
            cleanList.push(lp);
        }

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const amp = clamp(p.amp != null ? p.amp : 0.10, 0.0002, 0.45);
        g.gain.setValueAtTime(amp, t);
        chain.connect(pan).connect(g);
        cleanList.push(pan, g);

        _wireDestinations(g, cleanList, p.destinations);
        _autoClean(src, cleanList);
        src.start(t);
        return true;
    }

    function getStatus() {
        const activeBanks = Object.keys(_sampleBanks);
        if (_sampleFoley) activeBanks.push('foley');
        return {
            kitMode: _loadedPacks > 0 ? 'hybrid-cc0' : 'procedural',
            loadedPacks: _loadedPacks,
            totalPacks: _totalPacks,
            proceduralReady: true,
            activeBanks,
        };
    }

    function dispose() {
        _disposed = true;
        for (const k of Object.keys(_procBanks)) delete _procBanks[k];
        for (const k of Object.keys(_sampleBanks)) delete _sampleBanks[k];
        _sampleFoley = null;
    }

    return {
        loadMicroKit,
        playZoneNote,
        playRhodesNote,
        playBowedEnsembleNote,
        playWoodFluteNote,
        playFoley,
        getStatus,
        dispose,
    };
}
