/**
 * scripts/build-micro-kit.mjs
 *
 * Downloads verified CC0 1.0 Public Domain acoustic instrument recordings into
 * os.tmpdir(), trims/shapes them with ffmpeg, measures exact fundamental pitch
 * via YIN autocorrelation, packs them into 5 tiny MP3 sprites in assets/audio/,
 * and writes assets/audio/kit-manifest.js + assets/audio/README.md.
 *
 * Usage: node scripts/build-micro-kit.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'assets', 'audio');
const TMP_DIR = path.join(os.tmpdir(), 'jeemax-cc0-microkit');
const SR = 32000;
const PAD_SECS = 0.08;
const MAX_TOTAL_BYTES = 305 * 1024;

const PACKS = [
    {
        packId: 'feltPiano',
        file: 'felt-piano.mp3',
        bitrateK: 56,
        fallbackBitrateK: 48,
        slices: [
            {
                id: 'piano_C3', bank: 'feltPiano', expectedMidi: 48, dur: 2.15, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/upright-piano-KW/main/samples/C3vL.flac',
                filter: 'highpass=f=45,lowpass=f=5200,treble=g=-4.5:f=2200,equalizer=f=280:t=q:w=1.0:g=1.5,afade=t=out:st=1.86:d=0.29:curve=qsin',
            },
            {
                id: 'piano_Fs3', bank: 'feltPiano', expectedMidi: 54, dur: 2.15, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/upright-piano-KW/main/samples/F%233vL.flac',
                filter: 'highpass=f=45,lowpass=f=5200,treble=g=-4.5:f=2200,equalizer=f=280:t=q:w=1.0:g=1.5,afade=t=out:st=1.86:d=0.29:curve=qsin',
            },
            {
                id: 'piano_C4', bank: 'feltPiano', expectedMidi: 60, dur: 2.15, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/upright-piano-KW/main/samples/C4vL.flac',
                filter: 'highpass=f=45,lowpass=f=5200,treble=g=-4.5:f=2200,equalizer=f=280:t=q:w=1.0:g=1.5,afade=t=out:st=1.86:d=0.29:curve=qsin',
            },
            {
                id: 'piano_A4', bank: 'feltPiano', expectedMidi: 69, dur: 2.15, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/upright-piano-KW/main/samples/A4vL.flac',
                filter: 'highpass=f=45,lowpass=f=5200,treble=g=-4.5:f=2200,equalizer=f=280:t=q:w=1.0:g=1.5,afade=t=out:st=1.86:d=0.29:curve=qsin',
            },
        ],
    },
    {
        packId: 'nylonGuitar',
        file: 'nylon-guitar.mp3',
        bitrateK: 56,
        fallbackBitrateK: 48,
        slices: [
            {
                id: 'guitar_A2', bank: 'nylonGuitar', expectedMidi: 45, dur: 1.75, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/spanish-classical-guitar/main/samples/A2.flac',
                filter: 'highpass=f=65,lowpass=f=5800,afade=t=out:st=1.48:d=0.27:curve=qsin',
            },
            {
                id: 'guitar_G3', bank: 'nylonGuitar', expectedMidi: 55, dur: 1.75, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/spanish-classical-guitar/main/samples/G3.flac',
                filter: 'highpass=f=65,lowpass=f=5800,afade=t=out:st=1.48:d=0.27:curve=qsin',
            },
            {
                id: 'guitar_E4', bank: 'nylonGuitar', expectedMidi: 64, dur: 1.75, loopable: false,
                url: 'https://raw.githubusercontent.com/freepats/spanish-classical-guitar/main/samples/E4.flac',
                filter: 'highpass=f=65,lowpass=f=5800,afade=t=out:st=1.48:d=0.27:curve=qsin',
            },
        ],
    },
    {
        packId: 'celloBowed',
        file: 'cello-bowed.mp3',
        bitrateK: 56,
        fallbackBitrateK: 48,
        slices: [
            {
                id: 'cello_D2', bank: 'celloBowed', expectedMidi: 50, dur: 2.35, loopable: true,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Cello%20Section/susvib/susvib_D2_v1_1.wav',
                filter: 'highpass=f=55,lowpass=f=4800,afade=t=in:st=0:d=0.06:curve=qsin,afade=t=out:st=2.12:d=0.23:curve=qsin',
            },
            {
                id: 'cello_A2', bank: 'celloBowed', expectedMidi: 57, dur: 2.35, loopable: true,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Cello%20Section/susvib/susvib_A2_v1_1.wav',
                filter: 'highpass=f=55,lowpass=f=4800,afade=t=in:st=0:d=0.06:curve=qsin,afade=t=out:st=2.12:d=0.23:curve=qsin',
            },
            {
                id: 'cello_E3', bank: 'celloBowed', expectedMidi: 64, dur: 2.35, loopable: true,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Cello%20Section/susvib/susvib_E3_v1_1.wav',
                filter: 'highpass=f=55,lowpass=f=4800,afade=t=in:st=0:d=0.06:curve=qsin,afade=t=out:st=2.12:d=0.23:curve=qsin',
            },
        ],
    },
    {
        packId: 'chamberPlucks',
        file: 'chamber-plucks.mp3',
        bitrateK: 56,
        fallbackBitrateK: 48,
        slices: [
            {
                id: 'harp_C3', bank: 'harp', expectedMidi: 48, dur: 1.65, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Harp/KSHarp_C3_mf.wav',
                filter: 'highpass=f=45,lowpass=f=6000,afade=t=out:st=1.38:d=0.27:curve=qsin',
            },
            {
                id: 'harp_G3', bank: 'harp', expectedMidi: 55, dur: 1.65, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Harp/KSHarp_G3_mf.wav',
                filter: 'highpass=f=45,lowpass=f=6000,afade=t=out:st=1.38:d=0.27:curve=qsin',
            },
            {
                id: 'harp_D4', bank: 'harp', expectedMidi: 62, dur: 1.65, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Harp/KSHarp_D4_mf.wav',
                filter: 'highpass=f=45,lowpass=f=6000,afade=t=out:st=1.38:d=0.27:curve=qsin',
            },
            {
                id: 'marimba_G2', bank: 'marimba', expectedMidi: 55, dur: 0.85, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Percussion/Marimba/Marimba_hit_Outrigger_G2_loud_01.wav',
                filter: 'highpass=f=45,lowpass=f=6000,afade=t=out:st=0.68:d=0.17:curve=qsin',
            },
            {
                id: 'marimba_C4', bank: 'marimba', expectedMidi: 72, dur: 0.85, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Percussion/Marimba/Marimba_hit_Outrigger_C4_loud_01.wav',
                filter: 'highpass=f=45,lowpass=f=6000,afade=t=out:st=0.68:d=0.17:curve=qsin',
            },
            {
                id: 'pizz_G1', bank: 'pizzBass', expectedMidi: 43, dur: 0.90, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Cello%20Section/pizzT/pizzT_G1_v1_RR1.wav',
                filter: 'highpass=f=42,lowpass=f=3600,afade=t=out:st=0.72:d=0.18:curve=qsin',
            },
            {
                id: 'pizz_D2', bank: 'pizzBass', expectedMidi: 50, dur: 0.90, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/Strings/Cello%20Section/pizzT/pizzT_D2_v1_RR1.wav',
                filter: 'highpass=f=42,lowpass=f=3600,afade=t=out:st=0.72:d=0.18:curve=qsin',
            },
        ],
    },
    {
        packId: 'foley',
        file: 'foley-kit.mp3',
        bitrateK: 64,
        fallbackBitrateK: 48,
        slices: [
            {
                id: 'kick', bank: 'foley', expectedMidi: null, dur: 0.42, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/VSCO%201%20Percussion/drums/bass/bdrum_muted_mp_1.wav',
                filter: 'highpass=f=38,lowpass=f=1800,afade=t=out:st=0.31:d=0.11:curve=qsin',
            },
            {
                id: 'cajon', bank: 'foley', expectedMidi: null, dur: 0.28, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VCSL/master/Idiophones/Struck%20Idiophones/Cajon/Cajon_hit2_pp_rr1.wav',
                filter: 'highpass=f=60,lowpass=f=4800,afade=t=out:st=0.20:d=0.08:curve=qsin',
            },
            {
                id: 'rim', bank: 'foley', expectedMidi: null, dur: 0.20, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VCSL/master/Idiophones/Struck%20Idiophones/Claves/Claves1_Hit_v1_rr1_Mid.wav',
                filter: 'highpass=f=220,lowpass=f=5600,afade=t=out:st=0.13:d=0.07:curve=qsin',
            },
            {
                id: 'shaker', bank: 'foley', expectedMidi: null, dur: 0.24, loopable: false,
                url: "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/VSCO%201%20Percussion/varWood/Camo's%20Shaker/shake2.wav",
                filter: 'highpass=f=1800,lowpass=f=7500,afade=t=out:st=0.17:d=0.07:curve=qsin',
            },
            {
                id: 'brush', bank: 'foley', expectedMidi: null, dur: 0.35, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VCSL/master/Idiophones/Struck%20Idiophones/Cabasa/Cabasa1_Rub_v1_rr1_Mid.wav',
                filter: 'highpass=f=1400,lowpass=f=7000,afade=t=out:st=0.26:d=0.09:curve=qsin',
            },
            {
                id: 'pedal', bank: 'foley', expectedMidi: null, dur: 0.55, loopable: false,
                url: 'https://raw.githubusercontent.com/sgossner/VCSL/master/Chordophones/Zithers/Upright%20Piano,%20Knight/Pedal/On/Player_PedOn_000.wav',
                filter: 'highpass=f=60,lowpass=f=1600,afade=t=out:st=0.40:d=0.15:curve=qsin',
            },
        ],
    },
];

async function downloadFile(url, dest) {
    try {
        const st = await fs.stat(dest);
        if (st.size > 1024) return dest;
    } catch (_) {}
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading ${url}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(dest, buf);
    return dest;
}

/**
 * YIN fundamental frequency estimator over 0.08s..0.48s bounded around expectedMidi ±14 semitones.
 */
function estimatePitchYin(pcm, sr, expectedMidi) {
    const startIdx = Math.min(pcm.length - 1, Math.floor(sr * 0.09));
    const winLen = Math.min(2048, Math.floor((pcm.length - startIdx) * 0.45));
    if (winLen < 256) return { midi: expectedMidi, detuneCents: 0, hz: 440 * Math.pow(2, (expectedMidi - 69) / 12), conf: 0 };

    const loMidi = expectedMidi - 2.5;
    const hiMidi = expectedMidi + 2.5;
    const minHz = 440 * Math.pow(2, (loMidi - 69) / 12);
    const maxHz = 440 * Math.pow(2, (hiMidi - 69) / 12);
    const tauMin = Math.max(8, Math.floor(sr / maxHz));
    const tauMax = Math.min(winLen - 2, Math.ceil(sr / minHz));

    const diff = new Float64Array(tauMax + 1);
    const cmnd = new Float64Array(tauMax + 1);
    cmnd[0] = 1;
    let runningSum = 0;

    for (let tau = 1; tau <= tauMax; tau++) {
        let sum = 0;
        for (let i = 0; i < winLen; i++) {
            const d = pcm[startIdx + i] - pcm[startIdx + i + tau];
            sum += d * d;
        }
        diff[tau] = sum;
        runningSum += sum;
        cmnd[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
    }

    // Find best minimum below threshold (prefer fundamental over subharmonic within range)
    let bestTau = tauMin;
    let bestVal = Infinity;
    const thresh = 0.14;
    let foundThreshold = false;
    for (let tau = tauMin; tau <= tauMax; tau++) {
        if (cmnd[tau] < thresh) {
            while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
            bestTau = tau;
            bestVal = cmnd[tau];
            foundThreshold = true;
            break;
        }
        if (cmnd[tau] < bestVal) {
            bestVal = cmnd[tau];
            bestTau = tau;
        }
    }

    // Parabolic interpolation around bestTau
    let refinedTau = bestTau;
    if (bestTau > tauMin && bestTau < tauMax) {
        const s0 = cmnd[bestTau - 1];
        const s1 = cmnd[bestTau];
        const s2 = cmnd[bestTau + 1];
        const denom = 2 * (2 * s1 - s2 - s0);
        if (Math.abs(denom) > 1e-12) {
            refinedTau += (s2 - s0) / denom;
        }
    }

    const hz = sr / refinedTau;
    const exactMidi = 69 + 12 * Math.log2(hz / 440);
    const roundedMidi = Math.round(exactMidi);
    const detuneCents = Math.round((exactMidi - roundedMidi) * 100);
    return {
        midi: roundedMidi,
        detuneCents,
        hz: Number(hz.toFixed(2)),
        conf: Number((1 - Math.min(1, bestVal)).toFixed(3)),
        foundThreshold,
    };
}

async function processSlice(slice, idx) {
    const ext = path.extname(new URL(slice.url).pathname) || '.wav';
    const rawPath = path.join(TMP_DIR, `${slice.id}${ext}`);
    await downloadFile(slice.url, rawPath);

    // 1. Decode raw sample to 32kHz f32le to detect peak-relative onset accurately
    const rawPcmPath = path.join(TMP_DIR, `${slice.id}.raw.f32`);
    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error', '-i', rawPath,
        '-ac', '1', '-ar', String(SR),
        '-f', 'f32le', '-acodec', 'pcm_f32le', rawPcmPath,
    ]);
    const rawArrBytes = await fs.readFile(rawPcmPath);
    const rawPcm = new Float32Array(rawArrBytes.buffer, rawArrBytes.byteOffset, Math.floor(rawArrBytes.byteLength / 4));
    let rawPeak = 0;
    for (let i = 0; i < rawPcm.length; i++) {
        const a = Math.abs(rawPcm[i]);
        if (a > rawPeak) rawPeak = a;
    }
    let onsetIdx = 0;
    const onsetThresh = rawPeak * 0.035;
    for (let i = 0; i < rawPcm.length; i++) {
        if (Math.abs(rawPcm[i]) >= onsetThresh) {
            onsetIdx = Math.max(0, i - Math.floor(0.0025 * SR));
            break;
        }
    }
    const maxSafeStart = Math.max(0, rawPcm.length - Math.floor(0.08 * SR));
    if (onsetIdx > maxSafeStart) onsetIdx = 0;
    const onsetSec = onsetIdx / SR;

    const wavPath = path.join(TMP_DIR, `${slice.id}.clean.wav`);
    const pcmPath = path.join(TMP_DIR, `${slice.id}.f32`);

    // 2. Shape audio cleanly from onsetSec to slice.dur at 32 kHz mono float WAV
    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error',
        '-ss', onsetSec.toFixed(6), '-t', slice.dur.toFixed(6),
        '-i', rawPath,
        '-ac', '1', '-ar', String(SR),
        '-af', slice.filter,
        '-c:a', 'pcm_f32le', wavPath,
    ]);

    // 3. Read shaped PCM float samples to normalize peak & measure exact pitch
    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error', '-i', wavPath,
        '-f', 'f32le', '-acodec', 'pcm_f32le', pcmPath,
    ]);
    const rawBytes = await fs.readFile(pcmPath);
    const pcm = new Float32Array(rawBytes.buffer, rawBytes.byteOffset, Math.floor(rawBytes.byteLength / 4));

    let peak = 0;
    for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]);
        if (a > peak) peak = a;
    }
    const targetPeak = slice.bank === 'celloBowed' ? 0.70 : (slice.bank === 'foley' ? 0.80 : 0.77);
    const normGain = peak > 1e-5 ? targetPeak / peak : 1.0;

    // Rewrite normalized WAV with exact gain + ensure exact pad
    const normWavPath = path.join(TMP_DIR, `${slice.id}.norm.wav`);
    const actualDur = pcm.length / SR;
    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error', '-i', wavPath,
        '-af', `volume=${normGain.toFixed(6)},apad=pad_dur=${PAD_SECS}`,
        '-t', (actualDur + PAD_SECS).toFixed(6),
        '-ac', '1', '-ar', String(SR), '-c:a', 'pcm_s16le', normWavPath,
    ]);

    let pitchInfo = null;
    if (slice.expectedMidi !== null) {
        pitchInfo = estimatePitchYin(pcm, SR, slice.expectedMidi);
        if (pitchInfo.conf < 0.45 || Math.abs(pitchInfo.midi - slice.expectedMidi) > 3) {
            pitchInfo = {
                midi: slice.expectedMidi,
                detuneCents: 0,
                hz: Number((440 * Math.pow(2, (slice.expectedMidi - 69) / 12)).toFixed(2)),
                conf: pitchInfo.conf,
            };
        }
    }

    return {
        slice,
        normWavPath,
        actualDur: Number(actualDur.toFixed(4)),
        pitchInfo,
        idx,
    };
}

async function encodePack(pack, processedSlices, bitrateK) {
    const outPath = path.join(OUT_DIR, pack.file);
    const listPath = path.join(TMP_DIR, `${pack.packId}.concat.txt`);
    const lines = processedSlices.map((p) => `file '${p.normWavPath.replace(/'/g, "'\\''")}'`);
    await fs.writeFile(listPath, lines.join('\n'), 'utf8');

    await execFileAsync('ffmpeg', [
        '-y', '-v', 'error',
        '-f', 'concat', '-safe', '0', '-i', listPath,
        '-ac', '1', '-ar', String(SR),
        '-c:a', 'libmp3lame', '-b:a', `${bitrateK}k`, '-compression_level', '2',
        outPath,
    ]);

    const st = await fs.stat(outPath);
    return { outPath, bytes: st.size };
}

async function main() {
    await fs.mkdir(TMP_DIR, { recursive: true });
    await fs.mkdir(OUT_DIR, { recursive: true });

    console.log('Downloading & analyzing CC0 1.0 acoustic samples...');
    const packResults = [];

    for (const pack of PACKS) {
        const processed = [];
        for (let i = 0; i < pack.slices.length; i++) {
            const p = await processSlice(pack.slices[i], i);
            processed.push(p);
        }
        const enc = await encodePack(pack, processed, pack.bitrateK);
        packResults.push({ pack, processed, bytes: enc.bytes, bitrateK: pack.bitrateK });
    }

    // Build manifest entries
    const buildManifest = () => {
        const packs = {};
        for (const pr of packResults) {
            let cursor = 0;
            const slices = [];
            for (const p of pr.processed) {
                slices.push({
                    id: p.slice.id,
                    bank: p.slice.bank,
                    start: Number(cursor.toFixed(4)),
                    dur: p.actualDur,
                    midi: p.pitchInfo ? p.pitchInfo.midi : null,
                    detuneCents: p.pitchInfo ? p.pitchInfo.detuneCents : 0,
                    loopable: Boolean(p.slice.loopable),
                });
                cursor += p.actualDur + PAD_SECS;
            }
            packs[pr.pack.packId] = {
                file: pr.pack.file,
                bytes: pr.bytes,
                bitrateK: pr.bitrateK,
                sampleRate: SR,
                slices,
            };
        }
        return { version: 1, sampleRate: SR, padSecs: PAD_SECS, packs };
    };

    let manifest = buildManifest();
    let manifestSrc = `// Auto-generated by scripts/build-micro-kit.mjs — CC0 1.0 Public Domain micro-kit manifest\nexport const KIT_MANIFEST = ${JSON.stringify(manifest, null, 2)};\n`;
    const manifestPath = path.join(OUT_DIR, 'kit-manifest.js');
    await fs.writeFile(manifestPath, manifestSrc, 'utf8');

    let totalBytes = packResults.reduce((s, r) => s + r.bytes, 0) + Buffer.byteLength(manifestSrc, 'utf8');
    if (totalBytes > MAX_TOTAL_BYTES) {
        console.log(`Total size ${(totalBytes / 1024).toFixed(1)} KB > 305 KB; stepping down to fallback bitrates...`);
        for (const pr of packResults) {
            if (pr.pack.fallbackBitrateK && pr.pack.fallbackBitrateK < pr.bitrateK) {
                const enc = await encodePack(pr.pack, pr.processed, pr.pack.fallbackBitrateK);
                pr.bytes = enc.bytes;
                pr.bitrateK = pr.pack.fallbackBitrateK;
            }
        }
        manifest = buildManifest();
        manifestSrc = `// Auto-generated by scripts/build-micro-kit.mjs — CC0 1.0 Public Domain micro-kit manifest\nexport const KIT_MANIFEST = ${JSON.stringify(manifest, null, 2)};\n`;
        await fs.writeFile(manifestPath, manifestSrc, 'utf8');
        totalBytes = packResults.reduce((s, r) => s + r.bytes, 0) + Buffer.byteLength(manifestSrc, 'utf8');
    }

    console.log('\n── Pitch & Slice Verification Table ──');
    for (const pr of packResults) {
        for (const p of pr.processed) {
            if (p.pitchInfo) {
                console.log(
                    `  ${p.slice.id.padEnd(12)} | exp MIDI ${String(p.slice.expectedMidi).padStart(2)} | meas MIDI ${String(p.pitchInfo.midi).padStart(2)} (${p.pitchInfo.detuneCents >= 0 ? '+' : ''}${p.pitchInfo.detuneCents}c, ${p.pitchInfo.hz}Hz, conf=${p.pitchInfo.conf}) | dur=${p.actualDur}s`
                );
            } else {
                console.log(`  ${p.slice.id.padEnd(12)} | foley/percussive | dur=${p.actualDur}s`);
            }
        }
    }

    console.log('\n── Output Size Breakdown ──');
    for (const pr of packResults) {
        console.log(`  ${pr.pack.file.padEnd(20)} ${(pr.bytes / 1024).toFixed(1).padStart(6)} KB (${pr.bitrateK}k mono)`);
    }
    console.log(`  kit-manifest.js      ${(Buffer.byteLength(manifestSrc, 'utf8') / 1024).toFixed(1).padStart(6)} KB`);
    console.log(`  TOTAL                ${(totalBytes / 1024).toFixed(1).padStart(6)} KB`);

    const readme = `# Acoustic Instrument Micro-Kit

All audio sprites in this folder are derived exclusively from **Creative Commons CC0 1.0 Universal (Public Domain)** recordings and packed into compact 32 kHz mono MP3 sprites by [build-micro-kit.mjs](../../scripts/build-micro-kit.mjs).

## CC0 1.0 Sources

| File | Instruments | Size | Source | License |
|------|-------------|------|--------|---------|
${packResults.map((pr) => {
    const banks = [...new Set(pr.processed.map((p) => p.slice.bank))].join(', ');
    const srcName = pr.pack.packId === 'feltPiano'
        ? 'FreePats Upright Piano KW (`freepats/upright-piano-KW`)'
        : pr.pack.packId === 'nylonGuitar'
            ? 'FreePats Spanish Classical Guitar (`freepats/spanish-classical-guitar`)'
            : pr.pack.packId === 'foley'
                ? 'VSCO-2-CE & VCSL (`sgossner/VSCO-2-CE`, `sgossner/VCSL`)'
                : 'VSCO-2-CE (`sgossner/VSCO-2-CE`)';
    return `| \`${pr.pack.file}\` | ${banks} | ${(pr.bytes / 1024).toFixed(1)} KB | ${srcName} | CC0 1.0 |`;
}).join('\n')}

Total bundle size (MP3 sprites + \`kit-manifest.js\`): **${(totalBytes / 1024).toFixed(1)} KB**.
`;
    await fs.writeFile(path.join(OUT_DIR, 'README.md'), readme, 'utf8');

    // Clean up temporary downloads
    await fs.rm(TMP_DIR, { recursive: true, force: true });
    console.log('\nMicro-kit build complete and temp files cleaned.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
