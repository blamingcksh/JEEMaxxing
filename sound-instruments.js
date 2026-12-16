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
 * Create a warm (~115 ms) wooden instrument body & close-studio resonance ConvolverNode.
 * Placed before hall reverb so piano, guitar, cello, Rhodes, and marimba resonate inside real wood.
 */
export function createBodyConvolver(ac, kind = 'soundboard') {
    const sr = ac.sampleRate || 44100;
    const durSecs = kind === 'celloBody' ? 0.125 : (kind === 'warmCab' ? 0.095 : 0.115);
    const len = Math.max(512, Math.floor(sr * durSecs));
    const ir = ac.createBuffer(2, len, sr);

    const modes = kind === 'celloBody'
        ? [[98, 0.50, 20], [186, 0.44, 28], [285, 0.36, 36], [465, 0.24, 52], [720, 0.14, 78]]
        : kind === 'warmCab'
            ? [[118, 0.46, 26], [248, 0.42, 36], [420, 0.28, 52], [780, 0.14, 82]]
            : [[96, 0.46, 22], [192, 0.42, 30], [312, 0.34, 42], [510, 0.22, 58], [860, 0.11, 88]];

    for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        let lp1 = 0, lp2 = 0;
        let sumSq = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            let s = i === 0 ? 0.52 : 0;
            for (let m = 0; m < modes.length; m++) {
                const [hz, amp, damp] = modes[m];
                const phaseShift = ch === 0 ? 0 : 0.42 * (m + 1);
                s += amp * Math.sin(2 * Math.PI * hz * t + phaseShift) * Math.exp(-damp * t);
            }
            // Warm wooden close-room diffuse reflection cloud (12–95 ms)
            const woodEnv = Math.min(1, t / 0.008) * Math.exp(-t * 34);
            const diffuse = (Math.random() + Math.random() - 1) * 0.20 * woodEnv;
            lp1 += (diffuse - lp1) * 0.20;
            lp2 += (lp1 - lp2) * 0.22;
            const tailFade = i > len - sr * 0.018 ? (len - i) / (sr * 0.018) : 1.0;
            const val = (s * 0.46 + lp2 * 0.85) * tailFade;
            data[i] = val;
            sumSq += val * val;
        }
        const rms = Math.sqrt(sumSq / len) || 1;
        const norm = 0.22 / rms;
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

/** Stretched-inharmonic felt piano key with warm soundboard resonance + soft felt hammer thud. */
function _bakeFeltPianoZone(ac, midi, durSecs = 2.8) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const B = 0.00024;
    const partials = [];
    for (let n = 1; n <= 11; n++) {
        const freq = f0 * n * Math.sqrt(1 + B * n * n);
        if (freq > sr * 0.42) break;
        // Realistic upright felt-piano spectral taper (strong warm 1-3, mellow woody upper harmonics)
        const evenWeight = (n % 2 === 0) ? 0.92 : 1.0;
        const amp = Math.pow(1 / n, 1.62) * evenWeight * (n === 1 ? 1.12 : 1.0);
        const decay = (1.85 + 1.95 * (60 / Math.max(36, midi))) / Math.pow(n, 0.88);
        partials.push({ freq, amp, decay });
    }

    let thudLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.009 ? (t / 0.009) : 1.0;
        let s = 0;
        for (let p = 0; p < partials.length; p++) {
            const pt = partials[p];
            const env = Math.exp(-t / pt.decay);
            // Warm trichord detuned string chorus on lower 4 partials
            const unison = p < 4 ? (0.24 * Math.sin(2 * Math.PI * pt.freq * 1.00055 * t) + 0.14 * Math.sin(2 * Math.PI * pt.freq * 0.99948 * t)) : 0;
            s += pt.amp * env * (Math.sin(2 * Math.PI * pt.freq * t) + unison);
        }
        // Soft felt-hammer wooden knock (0..36 ms)
        if (t < 0.036) {
            const hEnv = Math.exp(-t / 0.009);
            const raw = (Math.random() * 2 - 1) * 0.24 + Math.sin(2 * Math.PI * (145 - t * 1400) * t) * 0.20;
            thudLp += (raw - thudLp) * 0.14;
            s += thudLp * hEnv * 0.42;
        }
        const tailFade = i > len - sr * 0.18 ? (len - i) / (sr * 0.18) : 1.0;
        out[i] = s * atk * tailFade;
    }
    return _normalizeBuffer(buf, 0.76);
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

/** Warm Yarn-Mallet Vibraphone bar synthesis (soft wool strike + warm resonator tube + gentle motor shimmer). */
function _bakeVibraphoneZone(ac, midi, durSecs = 2.55) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const f2 = f0 * 2.002;
    const f3 = f0 * 2.994;
    const f4 = f0 * 3.99;
    let yarnLp1 = 0, yarnLp2 = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.011 ? t / 0.011 : 1.0;
        const fundDecay = 1.25 + 0.65 * (60 / Math.max(45, midi));
        const motor = 0.87 + 0.13 * Math.sin(2 * Math.PI * 3.2 * t);
        let s = (Math.sin(2 * Math.PI * f0 * t) + 0.12 * Math.sin(2 * Math.PI * f0 * 1.0006 * t)) * Math.exp(-t / fundDecay) * motor;
        if (f2 < sr * 0.40) s += 0.22 * Math.sin(2 * Math.PI * f2 * t) * Math.exp(-t / 0.46);
        if (f3 < sr * 0.40) s += 0.08 * Math.sin(2 * Math.PI * f3 * t) * Math.exp(-t / 0.22);
        if (f4 < sr * 0.40) s += 0.12 * Math.sin(2 * Math.PI * f4 * t) * Math.exp(-t / 0.12);
        // Warm wool-yarn mallet thump + wooden bar body knock (0..45 ms)
        if (t < 0.048) {
            const raw = (Math.random() * 2 - 1) * 0.40 + Math.sin(2 * Math.PI * (190 - t * 1800) * t) * 0.35;
            yarnLp1 += (raw - yarnLp1) * 0.12;
            yarnLp2 += (yarnLp1 - yarnLp2) * 0.18;
            s += yarnLp2 * Math.exp(-t / 0.011) * 0.55;
        }
        const tailFade = i > len - sr * 0.18 ? (len - i) / (sr * 0.18) : 1.0;
        out[i] = s * atk * tailFade;
    }
    return _normalizeBuffer(buf, 0.72);
}

/** Warm Mahogany-Box Kalimba / Thumb-Piano (resonant hollow wood cavity + warm thumb pluck). */
function _bakeKalimbaZone(ac, midi, durSecs = 1.25) {
    const sr = ac.sampleRate || 44100;
    const len = Math.floor(sr * durSecs);
    const buf = ac.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const f0 = midiToFreq(midi);
    const fWood = Math.min(sr * 0.38, f0 * 2.015);
    const fTine = f0 * 6.24;
    let thumbLp = 0;
    for (let i = 0; i < len; i++) {
        const t = i / sr;
        const atk = t < 0.005 ? t / 0.005 : 1.0;
        let s = Math.sin(2 * Math.PI * f0 * t) * Math.exp(-t / 0.48);
        s += 0.26 * Math.sin(2 * Math.PI * fWood * t) * Math.exp(-t / 0.14);
        // Hollow mahogany soundbox cavity resonance (165 Hz & 335 Hz)
        s += (0.18 * Math.sin(2 * Math.PI * 165 * t) + 0.12 * Math.sin(2 * Math.PI * 335 * t)) * Math.exp(-t / 0.028);
        if (fTine < sr * 0.38) s += 0.055 * Math.sin(2 * Math.PI * fTine * t) * Math.exp(-t / 0.022);
        if (t < 0.022) {
            thumbLp += ((Math.random() * 2 - 1) - thumbLp) * 0.14;
            s += thumbLp * Math.exp(-t / 0.005) * 0.32;
        }
        const tailFade = i > len - sr * 0.10 ? (len - i) / (sr * 0.10) : 1.0;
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

    const brushSnare = make(0.32, (d, len) => {
        // Silky jazz wire-brush snare swish + warm muted wood shell body (never sharp or clicking)
        let hpPrev = 0, lp1 = 0, lp2 = 0, prevIn = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const swishEnv = (t < 0.016 ? t / 0.016 : 1.0) * Math.exp(-Math.max(0, t - 0.014) / 0.072);
            const w = (Math.random() + Math.random() + Math.random() - 1.5) * 0.55;
            const hp = 0.84 * (hpPrev + w - prevIn);
            prevIn = w;
            hpPrev = hp;
            lp1 += (hp - lp1) * 0.42;
            lp2 += (lp1 - lp2) * 0.36;
            const shell = Math.sin(2 * Math.PI * (186 - 24 * (1 - Math.exp(-t / 0.018))) * t) * Math.exp(-t / 0.042) * 0.34;
            const atk = t < 0.005 ? t / 0.005 : 1.0;
            d[i] = (lp2 * swishEnv * 0.92 + shell * atk);
        }
    }, 0.68);

    const softRim = make(0.14, (d, len) => {
        // Warm wooden acoustic sidestick (no piercing 2.5 kHz clave ping)
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const body = (Math.sin(2 * Math.PI * 465 * t) * 0.78 + Math.sin(2 * Math.PI * 940 * t) * 0.32) * Math.exp(-t / 0.016);
            lp += ((Math.random() * 2 - 1) - lp) * 0.24;
            const stick = lp * Math.exp(-t / 0.005) * 0.26;
            d[i] = (body + stick) * (t < 0.002 ? t / 0.002 : 1.0);
        }
    }, 0.68);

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

    return { kick, cajon, rim, softRim, shaker, brush, brushSnare, pedal };
}

/** Custom band-limited warm gut-string cello PeriodicWave for Stage 1 procedural strings (zero brassy buzz). */
function _getCelloWave(ac) {
    const N = 16;
    const real = new Float32Array(N + 1);
    const imag = new Float32Array(N + 1);
    for (let n = 1; n <= N; n++) {
        // Silky gut-string cello rolloff (rich 1st-4th partials, velvety taper above 5th)
        imag[n] = (1 / Math.pow(n, 1.62)) * Math.exp(-n * 0.11);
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

    // Build silky equal-power loop core for bowed cello sustain (wide 0.42s cosine crossfade eliminates seam pulse)
    let loopBuffer = null;
    if (sliceSpec.loopable && len > Math.floor(sr * 1.1)) {
        const coreStart = Math.floor(0.28 * sr);
        const coreEnd = Math.min(len - Math.floor(0.08 * sr), Math.floor(2.05 * sr));
        const xfade = Math.floor(0.42 * sr);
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
        feltPiano: [48, 54, 60, 66, 72].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeFeltPianoZone(ac, m, 2.8) })),
        nylonGuitar: [45, 52, 59, 66].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 1.85, pickPos: 0.18, damp: 0.44, decay: 0.9972, excSmooth: 0.46, bodyHz: 108, bodyAmp: 0.08 }),
        })),
        harp: [48, 55, 62, 69].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 2.15, pickPos: 0.28, damp: 0.52, decay: 0.9982, excSmooth: 0.58, peak: 0.72 }),
        })),
        pizzBass: [36, 43, 50].map((m) => ({
            midi: m, detuneCents: 0,
            buffer: _bakeKarplusZone(ac, m, { durSecs: 0.95, pickPos: 0.14, damp: 0.26, decay: 0.9945, excSmooth: 0.28, bodyHz: 88, bodyAmp: 0.18, peak: 0.78 }),
        })),
        marimba: [48, 55, 62, 69, 76].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeMarimbaZone(ac, m, 0.92) })),
        warmVibes: [54, 62, 70, 78].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeVibraphoneZone(ac, m, 2.55) })),
        kalimba: [55, 63, 71].map((m) => ({ midi: m, detuneCents: 0, buffer: _bakeKalimbaZone(ac, m, 1.25) })),
    };
    const _procFoley = _bakeFoleyBank(ac);
    const _celloWave = _getCelloWave(ac);
    const _fluteAirBuf = (() => {
        const sr = ac.sampleRate || 44100;
        const len = Math.floor(sr * 1.2);
        const b = ac.createBuffer(1, len, sr);
        const d = b.getChannelData(0);
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const w = (Math.random() + Math.random() - 1) * 0.7;
            lp += (w - lp) * 0.35;
            d[i] = lp;
        }
        return b;
    })();

    // Tactile felt-hammer / wooden keybed thump buffer (38 ms) for intimate real-instrument physicality
    const _hammerThumpBuf = (() => {
        const sr = ac.sampleRate || 44100;
        const len = Math.floor(sr * 0.042);
        const b = ac.createBuffer(1, len, sr);
        const d = b.getChannelData(0);
        let lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
            const t = i / sr;
            const atk = t < 0.004 ? t / 0.004 : 1.0;
            const env = Math.exp(-t / 0.0095);
            const felt = (Math.random() * 2 - 1) * 0.42;
            const wood = Math.sin(2 * Math.PI * (128 - t * 1100) * t) * 0.52 + Math.sin(2 * Math.PI * 265 * t) * 0.18;
            lp1 += (felt + wood - lp1) * 0.14;
            lp2 += (lp1 - lp2) * 0.22;
            d[i] = lp2 * atk * env;
        }
        return _normalizeBuffer(b, 0.65);
    })();

    // Creamy asymmetric tube-preamp warmth curve for Suitcase MkI Vintage Rhodes (DC-zeroed)
    const _rhodesDriveCurve = (() => {
        const n = 512;
        const c = new Float32Array(n);
        const denom = Math.tanh(1.85);
        for (let i = 0; i < n; i++) {
            const x = (i * 2) / n - 1;
            c[i] = Math.tanh((x + 0.11 * x * x) * 1.85) / denom;
        }
        const mid = c[n >> 1];
        for (let i = 0; i < n; i++) c[i] -= mid;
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
        lp.Q.value = p.lpQ != null ? p.lpQ : 0.60;
        const baseCut = p.lpFreq || (p.bank === 'pizzBass' ? 1200 : 3400);
        const velCut = _nyquistSafe(ac, baseCut * (0.62 + 0.52 * clamp(vel, 0.2, 1.15)));
        // Natural acoustic pluck/strike transient brightness that mellows into warm wooden sustain
        if (!useLoop && (p.bank === 'feltPiano' || p.bank === 'nylonGuitar' || p.bank === 'harp' || p.bank === 'marimba' || p.bank === 'warmVibes' || p.bank === 'kalimba')) {
            const atkCut = _nyquistSafe(ac, velCut * 1.22);
            const susCut = _nyquistSafe(ac, Math.max(580, velCut * 0.64));
            lp.frequency.setValueAtTime(atkCut, t);
            lp.frequency.exponentialRampToValueAtTime(susCut, t + Math.min(dur * 0.70, 0.75));
        } else {
            lp.frequency.setValueAtTime(velCut, t);
        }

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : 0.006, 0.002, dur * 0.45);
        const rel = clamp(p.rel != null ? p.rel : Math.min(0.45, dur * 0.38), 0.04, dur * 0.85);
        const peak = clamp((p.amp != null ? p.amp : 0.18) * vel, 0.0005, 0.65);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        if (dur > atk + rel + 0.02) {
            g.gain.setValueAtTime(peak * (p.sustainMul != null ? p.sustainMul : 0.92), t + dur - rel);
        }
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const cleanList = [src, lp, pan, g];

        // Warm acoustic wooden-chest peaking warmth on real wood instruments (piano, guitar, cello, upright bass)
        let preChain = src;
        if (p.bank === 'feltPiano' || p.bank === 'nylonGuitar' || p.bank === 'celloBowed' || p.bank === 'pizzBass') {
            const woodEq = ac.createBiquadFilter();
            woodEq.type = 'peaking';
            woodEq.frequency.value = p.bank === 'pizzBass' ? 145 : (p.bank === 'celloBowed' ? 235 : 215);
            woodEq.Q.value = 0.82;
            woodEq.gain.value = p.bank === 'celloBowed' ? 2.6 : 2.2;
            preChain.connect(woodEq);
            preChain = woodEq;
            cleanList.push(woodEq);
        }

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

        preChain.connect(lp).connect(pan).connect(g);
        _wireDestinations(g, cleanList, p.destinations);

        // Intimate felt-hammer mechanical cushion on Felt Piano strikes (Nils Frahm close-mic warmth)
        if (!useLoop && p.bank === 'feltPiano' && _hammerThumpBuf) {
            const thSrc = ac.createBufferSource();
            thSrc.buffer = _hammerThumpBuf;
            thSrc.playbackRate.value = clamp(0.88 + ((p.midi - 48) / 48) * 0.28 + (Math.random() - 0.5) * 0.05, 0.75, 1.25);
            const thG = ac.createGain();
            const thPan = _createPanner(ac, clamp((p.pan || 0) * 0.8, -0.7, 0.7));
            thG.gain.value = clamp(peak * 0.24, 0.001, 0.075);
            const thClean = [thSrc, thG, thPan];
            thSrc.connect(thG).connect(thPan);
            _wireDestinations(thPan, thClean, p.destinations);
            _autoClean(thSrc, thClean);
            thSrc.start(t);
        }

        // Subtle warm soundboard tail extension for held Felt Piano notes (>1.9s) — low-passed & damped so it never sounds like a sine synth
        const rawPlayDur = useLoop ? (dur + 0.05) : ((src.buffer.duration / targetRate) + 0.02);
        if (!useLoop && p.bank === 'feltPiano' && dur > 1.9 && rawPlayDur < dur + 0.35) {
            const symFreq = midiToFreq(p.midi);
            const symOsc1 = ac.createOscillator();
            const symOsc2 = ac.createOscillator();
            const symLp = ac.createBiquadFilter();
            const symG = ac.createGain();
            const symPan = _createPanner(ac, clamp((p.pan || 0) * 0.85, -0.8, 0.8));
            symOsc1.type = 'triangle';
            symOsc2.type = 'sine';
            symOsc1.frequency.setValueAtTime(symFreq, t);
            symOsc2.frequency.setValueAtTime(symFreq * 1.00055, t);
            symOsc1.detune.value = driftCents - 0.6;
            symOsc2.detune.value = driftCents + 0.8;
            symLp.type = 'lowpass';
            symLp.Q.value = 0.55;
            symLp.frequency.setValueAtTime(_nyquistSafe(ac, Math.min(950, symFreq * 2.1)), t);
            symLp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, Math.max(180, symFreq * 1.15)), t + Math.min(dur, 4.5));
            const symPeak = clamp(peak * 0.14, 0.0003, 0.062);
            const symEnd = t + Math.min(dur * 1.02, 5.4);
            symG.gain.setValueAtTime(0.0001, t);
            symG.gain.linearRampToValueAtTime(symPeak, t + 0.45);
            symG.gain.exponentialRampToValueAtTime(0.0001, symEnd);
            const symClean = [symOsc1, symOsc2, symLp, symG, symPan];
            symOsc1.connect(symLp);
            symOsc2.connect(symLp);
            symLp.connect(symG).connect(symPan);
            _wireDestinations(symPan, symClean, p.destinations);
            _autoClean(symOsc1, symClean);
            symOsc1.start(t);
            symOsc2.start(t);
            symOsc1.stop(symEnd + 0.04);
            symOsc2.stop(symEnd + 0.04);
        }

        const playDur = useLoop ? (dur + 0.05) : Math.min(dur + 0.05, rawPlayDur);
        _autoClean(src, cleanList);
        src.start(t);
        src.stop(t + Math.max(0.06, playDur));
        return true;
    }

    /** Warm 1973 Suitcase MkI Rhodes: felt-hammer thump + rich reed bark + mellow woody tine + warm pine cabinet + stereo vibrato. */
    function playRhodesNote(p) {
        if (_disposed) return false;
        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const freq = clamp(p.freq || midiToFreq(p.midi || 60), 65, 2400);
        const vel = clamp(p.vel != null ? p.vel : 0.78, 0.02, 1.35);
        const dur = clamp(p.dur || 1.65, 0.14, 5.2);
        const softness = clamp(p.softness != null ? p.softness : 1.0, 1.0, 4.5);
        const atk = clamp(p.atk != null ? p.atk : 0.006 * softness, 0.003, dur * 0.35);
        const peak = clamp((p.amp != null ? p.amp : 0.148) * vel, 0.0005, 0.38);
        const drift = (Math.random() - 0.5) * 2.4;

        // 1. Warm asymmetric reed body (fundamental + warm 2nd + woody 3rd + gentle unison thickness)
        const car = ac.createOscillator();
        const carWarm = ac.createOscillator();
        const ov2 = ac.createOscillator();
        const ov3 = ac.createOscillator();
        const carWarmG = ac.createGain();
        const ov2G = ac.createGain();
        const ov3G = ac.createGain();
        car.type = 'sine';
        carWarm.type = 'triangle';
        ov2.type = 'sine';
        ov3.type = 'sine';
        car.frequency.setValueAtTime(freq, t);
        carWarm.frequency.setValueAtTime(freq, t);
        ov2.frequency.setValueAtTime(freq * 2.0012, t);
        ov3.frequency.setValueAtTime(freq * 3.0028, t);
        car.detune.value = drift;
        carWarm.detune.value = drift - 2.2;
        ov2.detune.value = drift + 1.4;
        ov3.detune.value = drift - 1.6;

        carWarmG.gain.value = 0.24;
        ov2G.gain.setValueAtTime(0.42 * clamp(vel, 0.25, 1.2), t);
        ov2G.gain.exponentialRampToValueAtTime(0.028, t + Math.min(dur * 0.78, 1.45));
        ov3G.gain.setValueAtTime(0.18 * clamp(vel, 0.25, 1.2) / Math.sqrt(softness), t);
        ov3G.gain.exponentialRampToValueAtTime(0.004, t + Math.min(dur * 0.46, 0.62));

        // 2. Mellow wooden-bell tine attack (warm 4x/2x chime, never brittle high FM)
        const tineCar = ac.createOscillator();
        const tineMod = ac.createOscillator();
        const tineModG = ac.createGain();
        const tineG = ac.createGain();
        tineCar.type = 'sine';
        tineMod.type = 'sine';
        tineCar.frequency.setValueAtTime(freq * 2.0, t);
        tineMod.frequency.setValueAtTime(freq * 2.003, t);
        tineModG.gain.setValueAtTime(freq * (0.22 + 0.34 * clamp(vel, 0.15, 1.1)), t);
        tineModG.gain.exponentialRampToValueAtTime(1.5, t + 0.048);
        const tinePeak = clamp((0.15 + 0.14 * clamp(vel, 0.15, 1.1)) / Math.sqrt(softness), 0.02, 0.32);
        tineG.gain.setValueAtTime(0.0001, t);
        tineG.gain.linearRampToValueAtTime(tinePeak, t + 0.004);
        tineG.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

        const sum = ac.createGain();
        const driveIn = ac.createGain();
        driveIn.gain.value = 0.92 + clamp(vel, 0.2, 1.2) * 0.42;
        const bark = ac.createWaveShaper();
        bark.curve = _rhodesDriveCurve;

        // Warm Fender Twin pine-cabinet body resonance (+3.2 dB @ 255 Hz)
        const cabWarm = ac.createBiquadFilter();
        cabWarm.type = 'peaking';
        cabWarm.frequency.value = 255;
        cabWarm.Q.value = 0.78;
        cabWarm.gain.value = 3.2;

        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.65;
        const openCut = (1750 + vel * 1450) / Math.pow(softness, 0.35);
        const warmCut = Math.max(580, freq * 2.6);
        lp.frequency.setValueAtTime(_nyquistSafe(ac, openCut), t);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, warmCut), t + Math.min(dur * 0.72, 1.15));

        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        if (dur > atk + 0.35) {
            g.gain.exponentialRampToValueAtTime(peak * 0.58, t + Math.min(dur * 0.42, 0.95));
        }
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const cleanList = [car, carWarm, carWarmG, ov2, ov3, ov2G, ov3G, tineCar, tineMod, tineModG, tineG, sum, driveIn, bark, cabWarm, lp, g, pan];

        // Tactile felt/neoprene Rhodes hammer thump on key strike
        if (_hammerThumpBuf) {
            const thSrc = ac.createBufferSource();
            thSrc.buffer = _hammerThumpBuf;
            thSrc.playbackRate.value = clamp(0.85 + (freq / 650) * 0.35, 0.75, 1.35);
            const thG = ac.createGain();
            thG.gain.value = clamp(0.24 / Math.sqrt(softness), 0.05, 0.28);
            thSrc.connect(thG).connect(sum);
            thSrc.start(t);
            cleanList.push(thSrc, thG);
        }

        car.connect(sum);
        carWarm.connect(carWarmG).connect(sum);
        ov2.connect(ov2G).connect(sum);
        ov3.connect(ov3G).connect(sum);
        tineMod.connect(tineModG).connect(tineCar.frequency);
        tineCar.connect(tineG).connect(sum);

        sum.connect(driveIn).connect(bark).connect(cabWarm).connect(lp).connect(pan).connect(g);

        if (p.tremolo && dur > 0.7 && pan.pan) {
            const trOsc = ac.createOscillator();
            const trG = ac.createGain();
            trOsc.type = 'sine';
            trOsc.frequency.value = 2.9;
            trG.gain.value = 0.38;
            trOsc.connect(trG).connect(pan.pan);
            trOsc.start(t);
            trOsc.stop(t + dur + 0.05);
            cleanList.push(trOsc, trG);
        }

        _wireDestinations(g, cleanList, p.destinations);
        _autoClean(car, cleanList);
        car.start(t);
        carWarm.start(t);
        ov2.start(t);
        ov3.start(t);
        tineCar.start(t);
        tineMod.start(t);
        car.stop(t + dur + 0.05);
        carWarm.stop(t + dur + 0.05);
        ov2.stop(t + dur + 0.05);
        ov3.stop(t + dur + 0.05);
        tineCar.stop(t + 0.12);
        tineMod.stop(t + 0.12);
        return true;
    }

    /** Authentic Double-Tracked CC0 Bowed Chamber Strings (100% real recorded cello wood & bow, zero synth-pad oscillators). */
    function playBowedEnsembleNote(p) {
        if (_disposed) return false;
        const t = Math.max(ac.currentTime + 0.004, p.time || ac.currentTime);
        const dur = Math.max(0.8, p.dur || 6.0);
        const vel = clamp(p.vel != null ? p.vel : 0.7, 0.02, 1.3);
        const filterLift = clamp(p.filterLift != null ? p.filterLift : 0.7, 0.1, 1.25);

        if (_sampleBanks.celloBowed && _sampleBanks.celloBowed.length > 0) {
            // Pitch-safe guard: cello slices start at MIDI 50 (D3); keep real bow samples warm & natural (>= 45)
            const needsSubAnchor = p.midi < 45;
            const sampleMidi = needsSubAnchor ? (p.midi + 12) : p.midi;
            const basePan = p.pan || 0;
            const bowLp = 920 + filterLift * 1120;
            const ok = playZoneNote({
                bank: 'celloBowed',
                midi: sampleMidi,
                time: t,
                dur,
                vel: needsSubAnchor ? vel * 0.74 : vel,
                amp: p.amp != null ? p.amp : 0.135,
                atk: p.atk != null ? p.atk : Math.min(1.9, dur * 0.28),
                rel: p.rel != null ? p.rel : Math.min(2.6, dur * 0.34),
                pan: basePan,
                lpFreq: bowLp,
                lpQ: 0.55,
                loop: true,
                delayedVibrato: p.vibrato === true,
                sustainMul: 0.94,
                destinations: p.destinations,
            });
            // Pure deeply low-passed contrabass wood chest when pitch < MIDI 45 (warm sub-body only, zero buzz)
            if (needsSubAnchor) {
                const subFreq = midiToFreq(p.midi);
                const subO = ac.createOscillator();
                const subLp = ac.createBiquadFilter();
                const subPan = _createPanner(ac, clamp(basePan * 0.35, -0.30, 0.30));
                const subG = ac.createGain();
                subO.type = 'sine';
                subO.frequency.setValueAtTime(subFreq, t);
                subLp.type = 'lowpass';
                subLp.frequency.setValueAtTime(_nyquistSafe(ac, 165), t);
                const subAtk = clamp(p.atk != null ? p.atk : Math.min(1.6, dur * 0.26), 0.1, dur * 0.5);
                const subRel = clamp(p.rel != null ? p.rel : Math.min(2.2, dur * 0.34), 0.15, dur * 0.6);
                const subPeak = clamp((p.amp != null ? p.amp : 0.12) * vel * 0.64, 0.0005, 0.19);
                subG.gain.setValueAtTime(0.0001, t);
                subG.gain.linearRampToValueAtTime(subPeak, t + subAtk);
                subG.gain.setValueAtTime(subPeak * 0.92, t + Math.max(subAtk + 0.1, dur - subRel));
                subG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
                const subClean = [subO, subLp, subPan, subG];
                subO.connect(subLp).connect(subPan).connect(subG);
                _wireDestinations(subG, subClean, p.destinations);
                _autoClean(subO, subClean);
                subO.start(t);
                subO.stop(t + dur + 0.06);
            }
            // Authentic chamber ensemble doubling: 2nd real CC0 cello gently micro-detuned & staggered (+42 ms) — ZERO synth oscillators!
            if (p.choir && dur >= 2.2) {
                const choirPan = clamp(basePan * 1.12 + (basePan >= 0 ? 0.16 : -0.16), -0.88, 0.88);
                playZoneNote({
                    bank: 'celloBowed',
                    midi: sampleMidi + 0.06, // +6 cents organic ensemble unison richness
                    time: t + 0.042,
                    dur: dur * 0.98,
                    vel: vel * 0.52,
                    amp: p.amp != null ? p.amp : 0.125,
                    atk: clamp(dur * 0.34, 0.35, 2.6),
                    rel: clamp(dur * 0.38, 0.4, 3.0),
                    pan: choirPan,
                    lpFreq: bowLp * 0.86,
                    lpQ: 0.55,
                    loop: true,
                    delayedVibrato: false,
                    sustainMul: 0.92,
                    destinations: p.destinations,
                });
            }
            return ok;
        }

        // Stage 1 fallback: 3-voice detuned gut-string chamber ensemble (warm, zero brassy synth buzz)
        const freq = midiToFreq(p.midi);
        const oA = ac.createOscillator();
        const oB = ac.createOscillator();
        const oC = ac.createOscillator();
        oA.setPeriodicWave(_celloWave);
        oB.setPeriodicWave(_celloWave);
        oC.setPeriodicWave(_celloWave);
        oA.frequency.setValueAtTime(freq, t);
        oB.frequency.setValueAtTime(freq, t);
        oC.frequency.setValueAtTime(freq, t);
        const drift = (Math.random() - 0.5) * 3.0;
        oA.detune.value = -7 + drift;
        oB.detune.value = 0 + drift;
        oC.detune.value = 7 + drift;

        const bodyRes = ac.createBiquadFilter();
        bodyRes.type = 'peaking';
        bodyRes.frequency.value = clamp(freq * 1.5, 180, 380);
        bodyRes.Q.value = 0.95;
        bodyRes.gain.value = 2.4;

        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.52;
        lp.frequency.setValueAtTime(_nyquistSafe(ac, 480), t);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, 960 + filterLift * 1150), t + dur * 0.45);
        lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, 520), t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : Math.min(2.2, dur * 0.30), 0.08, dur * 0.55);
        const rel = clamp(p.rel != null ? p.rel : Math.min(2.8, dur * 0.35), 0.15, dur * 0.65);
        const peak = clamp((p.amp != null ? p.amp : 0.082) * vel, 0.0005, 0.24);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        g.gain.setValueAtTime(peak * 0.92, t + Math.max(atk + 0.2, dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const vibOsc = ac.createOscillator();
        const vibG = ac.createGain();
        vibOsc.type = 'sine';
        vibOsc.frequency.value = 4.7 + (Math.random() - 0.5) * 0.35;
        vibG.gain.setValueAtTime(0.001, t);
        vibG.gain.linearRampToValueAtTime(6.5, t + Math.min(1.8, dur * 0.6));
        vibOsc.connect(vibG);
        vibG.connect(oA.detune);
        vibG.connect(oB.detune);
        vibG.connect(oC.detune);

        const cleanList = [oA, oB, oC, bodyRes, lp, pan, g, vibOsc, vibG];
        oA.connect(bodyRes);
        oB.connect(bodyRes);
        oC.connect(bodyRes);
        bodyRes.connect(lp).connect(pan).connect(g);
        _wireDestinations(g, cleanList, p.destinations);

        _autoClean(oA, cleanList);
        oA.start(t);
        oB.start(t);
        oC.start(t);
        vibOsc.start(t);
        oA.stop(t + dur + 0.08);
        oB.stop(t + dur + 0.08);
        oC.stop(t + dur + 0.08);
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
        const cut = _nyquistSafe(ac, Math.min(2650, 1280 + (p.filterLift != null ? p.filterLift : 0.7) * 950));
        lp.frequency.setValueAtTime(cut * 0.78, t);
        lp.frequency.exponentialRampToValueAtTime(cut, t + dur * 0.36);
        lp.frequency.exponentialRampToValueAtTime(cut * 0.72, t + dur);

        const pan = _createPanner(ac, p.pan || 0);
        const g = ac.createGain();
        const atk = clamp(p.atk != null ? p.atk : Math.min(0.55, dur * 0.25), 0.08, dur * 0.50);
        const rel = clamp(p.rel != null ? p.rel : Math.min(1.10, dur * 0.36), 0.14, dur * 0.60);
        const peak = clamp((p.amp != null ? p.amp : 0.095) * vel, 0.0004, 0.22);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + atk);
        g.gain.setValueAtTime(peak * 0.90, t + Math.max(atk + 0.08, dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        const cleanList = [fOsc, o2, o2G, sum, lp, pan, g];

        // Subtle acoustic embouchure breath-air whisper on attack
        if (_fluteAirBuf) {
            const airSrc = ac.createBufferSource();
            airSrc.buffer = _fluteAirBuf;
            airSrc.loop = true;
            const airBp = ac.createBiquadFilter();
            airBp.type = 'bandpass';
            airBp.frequency.value = _nyquistSafe(ac, clamp(freq * 2.2, 1100, 2600));
            airBp.Q.value = 1.6;
            const airG = ac.createGain();
            airG.gain.setValueAtTime(0.0001, t);
            airG.gain.linearRampToValueAtTime(0.14, t + atk * 0.65);
            airG.gain.exponentialRampToValueAtTime(0.028, t + Math.min(dur * 0.6, 0.9));
            airG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            airSrc.connect(airBp).connect(airG).connect(sum);
            airSrc.start(t);
            airSrc.stop(t + dur + 0.06);
            cleanList.push(airSrc, airBp, airG);
        }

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
        // Micro 2.5ms anti-click onset ramp so layered beat-1 percussion never spikes
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.0025);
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
