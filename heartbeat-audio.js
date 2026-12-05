/**
 * heartbeat-audio.js — Studio-Grade Infinite Evolutionary Flow Soundscape Engine (v2)
 *
 * Built for multi-hour zero-fatigue deep analytical flow (JEE Advanced):
 *   - 100% procedural offline Web Audio synthesis (zero external files, iPad Safari/PWA tuned)
 *   - True stereo DSP chain:
 *       * Seamless dual-layer 22s stereo decorrelated Velvet Brown noise (-6 dB/oct, DC-blocked,
 *         2.5s equal-power crossfade, staggered coprime playback — zero harshness, zero loop bumps)
 *       * 3.6s diffused stereo Velvet Hall Convolver IR with Haas early reflections & progressive air damping
 *       * True L/R stereo Ping-Pong Tape Delay (ChannelMergerNode — zero mono collapse)
 *       * True Octave-Up (+12 / +19) Bowed Shimmer Halo through chorus-modulated stereo delays into Velvet Hall
 *       * Studio mastering bus: 32Hz sub-guard, 110Hz speaker warmth, 310Hz mud dip, 6.2kHz anti-fatigue shelf,
 *         asymmetric analog tape saturation, glue compressor, separate direct sub-kick bus + sidechain breathing
 *   - True musical non-repetition for hours:
 *       * Smooth 4-voice Markov voice-leading analog ensemble pads (3 detuned oscs + breathing resonant LPF)
 *       * Evolving melodic motif cells (mutates 1-2 notes every 4 bars — hypnotic hook, never loops)
 *       * Vibe-specific instruments (Prophet felt-pluck, celesta harmonics, resonant arp, vintage Rhodes/kalimba)
 *       * Rolling muted Moog-style melodic bassline + felt-mallet sub-thump + organic wood/velvet micro-percussion
 *       * 5-Chapter generative arrangement director (ignition → lock → ascent → peak → exhale) with
 *         2-bar pink-noise breath risers, clean drops, and Circle-of-Fifths modulation during Exhale tides
 *   - Neuroscience-grade Flow State Engine (v3):
 *       * Rapid Neural Amplitude Modulation (Woods et al. 2024): subtle phase-coherent 15–16.5 Hz Low-Beta/SMR
 *         (Aperture, Kinetic) and 10–10.8 Hz Alpha (Aether, Solstice) AM woven into the stereo pad/reverb/shimmer
 *         space (never on bass or noise, zero harsh binaural whine)
 *       * Solving-Mode Flow Plateau: suppresses mid-question beat drop-outs & risers while actively solving
 *       * Deep-Think Auto-Cocoon: >60s into a hard problem, progressively softens foreground plucks & deepens
 *         Beta/Alpha AM + velvet brown masking; subtle harmonic Solve Bloom on correct answers & streaks
 */

import { createInstrumentEngine, createBodyConvolver } from './sound-instruments.js';

const PREFS_KEY = 'jeemax_hb_audio_v1';
const BED_DB_NAME = 'jeemax_audio_beds_v1';
const BED_STORE = 'beds';

const SCHEDULE_AHEAD_SECS = 0.14;
const LOOKAHEAD_MS = 25;
const SILENT_WAV_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

// Circle-of-Fifths bass root pitches in MIDI (D2=38, A1=33, E2=40, B1=35, F#1=30->F#2=42, C#2=37, G#1->Ab1=32, Eb2=39, Bb1=34, F1->F2=41, C2=36, G1=31)
const COF_ROOT_MIDI = [38, 33, 40, 35, 42, 37, 32, 39, 34, 41, 36, 31];

export const VIBE_ORDER = ['aperture', 'aether', 'kinetic', 'solstice'];

export const VIBES = Object.freeze({
    aperture: Object.freeze({
        id: 'aperture',
        name: 'Aperture',
        label: 'APERTURE',
        subtitle: 'Chamber focus · 108 BPM · Intimate felt piano, cello pizzicato & muted wood pulse',
        ensemble: 'feltChamber',
        bpm: 108,
        scale: [0, 2, 4, 6, 7, 9, 11, 14, 16], // Lydian Add9
        motifLen: 12,
        leadTimbre: 'feltPiano',
        bassStyle: 'rolling',
        subStyle: 'steady',
        neuralAmHz: 15.0,    // Subliminal Low-Beta / SMR sustained attention peak
        neuralAmDepth: 0.08,
        atmosLevel: 0.085,
        atmosCutoff: 440,
        subLevel: 0.28,
        bassLevel: 0.16,
        padLevel: 0.18,
        motifLevel: 0.105,
        shimmerLevel: 0.22,
        reverbWet: 0.42,
        delayWet: 0.26,
        percLevel: 0.022,
        drive: 3.2,
        accent: '#7dd3fc',
        bedRootCofIdx: 0, // D
        chords: [
            { name: 'Imaj9',     pcs: [0, 4, 7, 11, 2],  next: [[1, 0.32], [3, 0.30], [4, 0.24], [5, 0.14]] },
            { name: 'IIadd9',    pcs: [2, 6, 9, 4, 11],  next: [[2, 0.40], [4, 0.34], [0, 0.26]] },
            { name: 'Vadd9',     pcs: [7, 11, 2, 9, 4],  next: [[0, 0.50], [3, 0.30], [5, 0.20]] },
            { name: 'VImin9',    pcs: [9, 0, 4, 7, 11],  next: [[4, 0.42], [1, 0.32], [2, 0.26]] },
            { name: 'IVmaj7#11', pcs: [5, 9, 0, 4, 11],  next: [[0, 0.38], [2, 0.38], [5, 0.24]] },
            { name: 'Isus2',     pcs: [0, 2, 7, 11, 4],  next: [[0, 0.28], [4, 0.36], [1, 0.20], [3, 0.16]] },
        ],
        arcs: [
            // Arc 0: Observatory Theme (Imaj9 -> IIadd9/I -> IVmaj7#11 -> Isus2 -> VImin9 -> Vadd9 -> IIadd9/I -> Imaj9)
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 6, 11] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 4],  colorPcs: [6, 9, 4] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 4, 9] },
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 4],  colorPcs: [2, 7, 0] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 7] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [9, 2, 11] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 4],  colorPcs: [6, 4, 9] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 7] },
            ],
            // Arc 1: Nocturne Drift
            [
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 9, 4] },
                { name: 'Vadd9/I',   bassPc: 0, pcs: [7, 9, 11, 2], colorPcs: [2, 11, 9] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [4, 0, 11] },
                { name: 'IIImin7',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 7] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [7, 4, 9] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 4],  colorPcs: [6, 9, 2] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [11, 2, 7] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [0, 4, 2] },
            ],
            // Arc 2: Horizon Lift
            [
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 4],  colorPcs: [2, 4, 7] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 4],  colorPcs: [6, 2, 9] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 0] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 7, 9] },
                { name: 'Vadd9/I',   bassPc: 0, pcs: [7, 9, 11, 2], colorPcs: [2, 9, 11] },
                { name: 'IIImin7',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [7, 2, 11] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 4, 6] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 4, 7] },
            ],
        ],
        ostinatoPatterns: [
            [0, 1, 2, 3, 2, 1, 3, -1],
            [0, 2, 1, 3, -1, 2, 1, -1],
            [0, 1, 3, 2, 1, -1, 2, 3],
        ],
    }),
    aether: Object.freeze({
        id: 'aether',
        name: 'Aether',
        label: 'AETHER',
        subtitle: 'Chamber drift · 84 BPM · Bowed cello ensemble, concert harp & airy hall shimmer',
        ensemble: 'chamberStrings',
        bpm: 84,
        scale: [0, 2, 4, 6, 7, 9, 11, 14, 18], // Wide Lydian Maj9#11
        motifLen: 13,
        leadTimbre: 'harp',
        bassStyle: 'dronePulse',
        subStyle: 'heartbeat',
        neuralAmHz: 10.0,    // Subliminal Alpha relaxed conceptual insight
        neuralAmDepth: 0.075,
        atmosLevel: 0.11,
        atmosCutoff: 380,
        subLevel: 0.21,
        bassLevel: 0.12,
        padLevel: 0.21,
        motifLevel: 0.088,
        shimmerLevel: 0.36,
        reverbWet: 0.54,
        delayWet: 0.28,
        percLevel: 0.010,
        drive: 2.4,
        accent: '#c4b5fd',
        bedRootCofIdx: 0, // D
        chords: [
            { name: 'Imaj9#11',  pcs: [0, 4, 7, 11, 6],  next: [[1, 0.35], [2, 0.35], [3, 0.30]] },
            { name: 'IVmaj9',    pcs: [5, 9, 0, 4, 7],   next: [[0, 0.42], [3, 0.34], [4, 0.24]] },
            { name: 'IIImin9',   pcs: [4, 7, 11, 2, 6],  next: [[1, 0.45], [3, 0.35], [0, 0.20]] },
            { name: 'VImin11',   pcs: [9, 0, 4, 7, 2],   next: [[1, 0.40], [4, 0.35], [0, 0.25]] },
            { name: 'V6/9',      pcs: [7, 11, 2, 4, 9],  next: [[0, 0.58], [2, 0.22], [3, 0.20]] },
        ],
        arcs: [
            // Arc 0: Celestial Halo
            [
                { name: 'Imaj9#11',  bassPc: 0, pcs: [4, 7, 11, 6], colorPcs: [6, 11, 4] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 4],  colorPcs: [6, 4, 9] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 4, 6] },
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 4],  colorPcs: [2, 7, 0] },
                { name: 'VImin11',   bassPc: 9, pcs: [9, 0, 4, 2],  colorPcs: [11, 4, 7] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 11, 7] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 4], colorPcs: [2, 9, 11] },
                { name: 'Imaj9#11',  bassPc: 0, pcs: [4, 7, 11, 6], colorPcs: [4, 2, 0] },
            ],
            // Arc 1: Deep Space Breath
            [
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 4],  colorPcs: [6, 2, 7] },
                { name: 'IIImin9',   bassPc: 4, pcs: [4, 7, 11, 6], colorPcs: [6, 11, 2] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 4, 9] },
                { name: 'Imaj9#11',  bassPc: 0, pcs: [4, 7, 11, 6], colorPcs: [6, 2, 11] },
                { name: 'VImin11',   bassPc: 9, pcs: [9, 0, 4, 2],  colorPcs: [4, 2, 0] },
                { name: 'IIImin9',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 7] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 9], colorPcs: [9, 4, 2] },
                { name: 'Imaj9#11',  bassPc: 0, pcs: [4, 7, 11, 6], colorPcs: [0, 4, 6] },
            ],
            // Arc 2: Weightless Tide
            [
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 9, 0, 7],  colorPcs: [7, 4, 11] },
                { name: 'IIadd9/I',  bassPc: 0, pcs: [2, 6, 9, 11], colorPcs: [6, 11, 2] },
                { name: 'VImin11',   bassPc: 9, pcs: [9, 0, 4, 2],  colorPcs: [2, 7, 4] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 4], colorPcs: [4, 2, 11] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4], colorPcs: [11, 6, 4] },
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 11], colorPcs: [11, 2, 7] },
                { name: 'IIImin9',   bassPc: 4, pcs: [4, 7, 11, 6], colorPcs: [6, 2, 11] },
                { name: 'Imaj9#11',  bassPc: 0, pcs: [4, 7, 11, 6], colorPcs: [2, 4, 7] },
            ],
        ],
        ostinatoPatterns: [
            [0, -1, 1, 2, 3, -1, 2, -1],
            [0, -1, 2, -1, 3, 1, -1, 2],
            [0, 1, -1, 2, -1, 3, 2, -1],
        ],
    }),
    kinetic: Object.freeze({
        id: 'kinetic',
        name: 'Kinetic',
        label: 'KINETIC',
        subtitle: 'Acoustic momentum · 122 BPM · Plucked nylon guitar, concert marimba & brushed groove',
        ensemble: 'acousticMomentum',
        bpm: 122,
        scale: [0, 2, 4, 7, 9, 10, 14, 16], // Bright Mixolydian Add9
        motifLen: 8,
        leadTimbre: 'marimba',
        bassStyle: 'syncopated',
        subStyle: 'drive',
        neuralAmHz: 16.5,    // Subliminal Mid-Beta alertness
        neuralAmDepth: 0.085,
        atmosLevel: 0.068,
        atmosCutoff: 500,
        subLevel: 0.33,
        bassLevel: 0.18,
        padLevel: 0.15,
        motifLevel: 0.11,
        shimmerLevel: 0.17,
        reverbWet: 0.32,
        delayWet: 0.25,
        percLevel: 0.032,
        drive: 4.5,
        accent: '#6ee7b7',
        bedRootCofIdx: 1, // A
        chords: [
            { name: 'Iadd9',     pcs: [0, 4, 7, 2, 10],  next: [[1, 0.36], [2, 0.34], [3, 0.30]] },
            { name: 'bVIImaj9',  pcs: [10, 2, 5, 9, 0],  next: [[2, 0.42], [0, 0.38], [4, 0.20]] },
            { name: 'IVadd9',    pcs: [5, 9, 0, 7, 2],   next: [[0, 0.44], [3, 0.32], [4, 0.24]] },
            { name: 'Vmin9',     pcs: [7, 10, 2, 5, 9],  next: [[2, 0.40], [1, 0.35], [0, 0.25]] },
            { name: 'IImin9',    pcs: [2, 5, 9, 0, 4],   next: [[3, 0.45], [0, 0.35], [2, 0.20]] },
        ],
        arcs: [
            // Arc 0: Momentum Vector
            [
                { name: 'Isus2',     bassPc: 0,  pcs: [0, 2, 7, 4],   colorPcs: [2, 7, 4] },
                { name: 'bVIImaj9/I',bassPc: 0,  pcs: [10, 2, 5, 9],  colorPcs: [9, 5, 2] },
                { name: 'IVadd9',    bassPc: 5,  pcs: [5, 7, 9, 0],   colorPcs: [7, 9, 0] },
                { name: 'Isus2',     bassPc: 0,  pcs: [0, 2, 7, 4],   colorPcs: [7, 2, 0] },
                { name: 'Vmin9',     bassPc: 7,  pcs: [7, 9, 10, 2],  colorPcs: [9, 2, 10] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 7, 9, 4],   colorPcs: [4, 9, 7] },
                { name: 'bVIIadd9',  bassPc: 10, pcs: [10, 0, 2, 5],  colorPcs: [0, 5, 2] },
                { name: 'Iadd9',     bassPc: 0,  pcs: [0, 2, 4, 7],   colorPcs: [4, 7, 2] },
            ],
            // Arc 1: Velocity Cascade
            [
                { name: 'VImin7',    bassPc: 9,  pcs: [9, 0, 4, 7],   colorPcs: [7, 4, 0] },
                { name: 'IVadd9',    bassPc: 5,  pcs: [5, 7, 9, 0],   colorPcs: [9, 7, 5] },
                { name: 'IImin9',    bassPc: 2,  pcs: [2, 4, 5, 9],   colorPcs: [4, 9, 0] },
                { name: 'bVIImaj9',  bassPc: 10, pcs: [10, 2, 5, 9],  colorPcs: [9, 2, 5] },
                { name: 'IVadd9',    bassPc: 5,  pcs: [5, 7, 9, 0],   colorPcs: [7, 0, 9] },
                { name: 'Vmin9',     bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [5, 2, 10] },
                { name: 'bVIIadd9',  bassPc: 10, pcs: [10, 0, 2, 5],  colorPcs: [2, 0, 5] },
                { name: 'Iadd9',     bassPc: 0,  pcs: [0, 2, 4, 7],   colorPcs: [0, 7, 4] },
            ],
            // Arc 2: Kinetic Lock
            [
                { name: 'Iadd9',     bassPc: 0,  pcs: [0, 2, 4, 7],   colorPcs: [2, 4, 7] },
                { name: 'Vmin9',     bassPc: 7,  pcs: [7, 9, 10, 2],  colorPcs: [2, 9, 10] },
                { name: 'bVIImaj9/I',bassPc: 0,  pcs: [10, 2, 5, 9],  colorPcs: [5, 9, 2] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 7, 9, 4],   colorPcs: [4, 7, 9] },
                { name: 'IImin9',    bassPc: 2,  pcs: [2, 4, 5, 9],   colorPcs: [4, 9, 5] },
                { name: 'VImin7',    bassPc: 9,  pcs: [9, 0, 4, 7],   colorPcs: [7, 2, 4] },
                { name: 'bVIIadd9',  bassPc: 10, pcs: [10, 0, 2, 5],  colorPcs: [0, 2, 5] },
                { name: 'Isus2',     bassPc: 0,  pcs: [0, 2, 7, 4],   colorPcs: [2, 7, 0] },
            ],
        ],
        ostinatoPatterns: [
            [0, 2, 1, 3, 2, 0, 3, 1],
            [0, 1, 3, 2, 0, 3, 1, -1],
            [0, 2, 3, 1, -1, 2, 0, 3],
        ],
    }),
    solstice: Object.freeze({
        id: 'solstice',
        name: 'Solstice',
        label: 'SOLSTICE',
        subtitle: 'Golden studio · 98 BPM · Vintage tine Rhodes, nylon guitar, upright pizzicato & brushes',
        ensemble: 'goldenStudio',
        bpm: 98,
        scale: [0, 2, 4, 7, 9, 11, 14, 16], // Golden Major 9 / Pentatonic-Add9
        motifLen: 11,
        leadTimbre: 'vintageRhodes',
        bassStyle: 'warmGroove',
        subStyle: 'warm',
        neuralAmHz: 10.8,    // Subliminal Upper-Alpha creative flow
        neuralAmDepth: 0.075,
        atmosLevel: 0.09,
        atmosCutoff: 460,
        subLevel: 0.26,
        bassLevel: 0.15,
        padLevel: 0.19,
        motifLevel: 0.11,
        shimmerLevel: 0.28,
        reverbWet: 0.44,
        delayWet: 0.28,
        percLevel: 0.020,
        drive: 2.8,
        accent: '#fcd34d',
        bedRootCofIdx: 0, // D
        chords: [
            { name: 'Imaj9',     pcs: [0, 4, 7, 11, 2],  next: [[1, 0.36], [2, 0.34], [3, 0.30]] },
            { name: 'IVmaj9',    pcs: [5, 9, 0, 4, 7],   next: [[0, 0.34], [4, 0.38], [2, 0.28]] },
            { name: 'VImin9',    pcs: [9, 0, 4, 7, 11],  next: [[1, 0.42], [3, 0.34], [4, 0.24]] },
            { name: 'IImin9',    pcs: [2, 5, 9, 0, 4],   next: [[4, 0.52], [1, 0.26], [0, 0.22]] },
            { name: 'V9sus4',    pcs: [7, 0, 2, 5, 9],   next: [[0, 0.62], [2, 0.22], [1, 0.16]] },
        ],
        arcs: [
            // Arc 0: Golden Hour
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 4] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 7] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 7, 9] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [2, 11, 9] },
                { name: 'IIImin7',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [11, 7, 2] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [4, 0, 11] },
                { name: 'IImin9',    bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 7] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 11] },
            ],
            // Arc 1: Dusk Cradle
            [
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [7, 4, 11] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 9, 2] },
                { name: 'IIImin7',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 7] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 0] },
                { name: 'IImin9',    bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 0] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [2, 9, 11] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [9, 4, 7] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 0] },
            ],
            // Arc 2: Quiet Triumph
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 7] },
                { name: 'IVmaj9/I',  bassPc: 0, pcs: [5, 7, 9, 4],  colorPcs: [7, 4, 9] },
                { name: 'IImin9',    bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 0] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 9] },
                { name: 'VImin9',    bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 7] },
                { name: 'IIImin7',   bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [7, 2, 11] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 9, 7] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 4, 0] },
            ],
        ],
        ostinatoPatterns: [
            [0, 1, 2, -1, 3, 2, 1, -1],
            [0, 2, -1, 1, 3, -1, 2, 1],
            [0, 1, -1, 3, 2, 1, -1, 2],
        ],
    }),
});

// Arrangement Chapters (non-repeating evolving journey; starts directly in 'lock' so first 3s feel lush & engaging)
const CHAPTER_SPEC = {
    ignition: { minBars: 8,  maxBars: 12, sub: 0.25, bass: 0.35, motif: 0.55, pad: 0.95, shimmer: 0.70, perc: 0.15, filter: 0.58, next: [['lock', 0.80], ['ascent', 0.20]] },
    lock:     { minBars: 16, maxBars: 24, sub: 0.95, bass: 0.92, motif: 0.72, pad: 0.88, shimmer: 0.55, perc: 0.65, filter: 0.76, next: [['ascent', 0.72], ['peak', 0.28]] },
    ascent:   { minBars: 16, maxBars: 24, sub: 1.00, bass: 1.00, motif: 0.96, pad: 0.96, shimmer: 0.82, perc: 0.88, filter: 0.90, next: [['peak', 0.78], ['exhale', 0.22]] },
    peak:     { minBars: 16, maxBars: 28, sub: 1.06, bass: 1.05, motif: 1.08, pad: 1.06, shimmer: 1.08, perc: 1.00, filter: 1.00, next: [['exhale', 0.74], ['lock', 0.26]] },
    exhale:   { minBars: 8,  maxBars: 12, sub: 0.08, bass: 0.22, motif: 0.42, pad: 1.10, shimmer: 1.15, perc: 0.08, filter: 0.52, next: [['lock', 0.82], ['ignition', 0.18]] },
};

// Sub-thump 16-step groove patterns per vibe subStyle
const SUB_GRIDS = {
    steady:    [1.0, 0, 0, 0,   0.86, 0, 0, 0.22,  0.96, 0, 0, 0,   0.88, 0, 0.28, 0],
    heartbeat: [0.95, 0, 0, 0,  0, 0, 0.34, 0,     0, 0, 0, 0,      0.62, 0, 0, 0],
    drive:     [1.0, 0, 0, 0.24, 0.94, 0, 0, 0.30, 0.98, 0, 0.24, 0, 0.92, 0, 0.38, 0.20],
    warm:      [1.0, 0, 0, 0,   0.78, 0, 0.26, 0,  0.92, 0, 0, 0,   0.80, 0, 0.32, 0],
};

// Breathable melodic bass velocity patterns (open air between notes — never heavy 16th-note club pressure)
const BASS_GRIDS = {
    rolling:    [0.86, 0,    0.42, 0,     0,    0,    0.64, 0,     0.80, 0,    0.48, 0,     0,    0,    0.66, 0],
    dronePulse: [0.82, 0,    0,    0,     0,    0,    0.48, 0,     0.72, 0,    0,    0,     0,    0,    0.42, 0],
    syncopated: [0.88, 0,    0,    0.58,  0,    0,    0.70, 0,     0.82, 0,    0.52, 0,     0,    0,    0.72, 0],
    warmGroove: [0.84, 0,    0,    0,     0.38, 0,    0.62, 0,     0.78, 0,    0.44, 0,     0,    0,    0.64, 0],
};

// Organic micro-percussion velocity grids (16 steps — sparse silky offbeats, zero constant hiss)
const SHAKER_GRID = [0,    0,    0.46, 0,     0,    0,    0.52, 0,     0,    0,    0.44, 0,     0,    0,    0.54, 0.18];
const RIM_GRID    = [0,    0,    0,    0.45,  0,    0,    0.62, 0,     0,    0.35, 0,    0,     0,    0,    0.58, 0.28];

// Precomputed 24 permutations of [0,1,2,3] for exact 4-voice voice-leading
const PERMS_4 = (() => {
    const out = [];
    const arr = [0, 1, 2, 3];
    const perm = (l) => {
        if (l === 3) { out.push(arr.slice()); return; }
        for (let i = l; i < 4; i++) {
            const t = arr[l]; arr[l] = arr[i]; arr[i] = t;
            perm(l + 1);
            arr[i] = arr[l]; arr[l] = t;
        }
    };
    perm(0);
    return out;
})();

// 4 curated Antecedent (Bars 0-1) -> Consequent (Bars 2-3) melodic phrase rhythm templates (8th-note grid 0..7)
// All preserve intentional breathing rests in Bar 1 (steps 4..7) & Bar 3 (steps 4..7) for cello counter-melodies.
const MELODY_TEMPLATES = [
    [ // 0: Classic Lyrical
        { 0: 'rootOrColor', 3: 'stepUp', 6: 'color' },
        { 0: 'tension', 2: 'openEnd' },
        { 0: 'color', 3: 'apex', 5: 'stepDown' },
        { 0: 'resolve', 2: 'cadence' },
    ],
    [ // 1: Sparse Contemplative (Aether / Ignition / Exhale)
        { 0: 'rootOrColor', 4: 'color' },
        { 0: 'openEnd' },
        { 0: 'color', 4: 'apex' },
        { 0: 'resolve', 2: 'cadence' },
    ],
    [ // 2: Flowing Arch (Ascent / Peak)
        { 0: 'rootOrColor', 2: 'stepUp', 5: 'color', 7: 'stepUp' },
        { 0: 'tension', 2: 'openEnd' },
        { 0: 'color', 2: 'apex', 4: 'stepDown', 6: 'color' },
        { 0: 'resolve', 2: 'cadence' },
    ],
    [ // 3: Syncopated Call (Kinetic / Solstice)
        { 0: 'rootOrColor', 3: 'color', 5: 'stepUp' },
        { 1: 'tension', 3: 'openEnd' },
        { 0: 'color', 3: 'apex', 6: 'stepDown' },
        { 0: 'resolve', 2: 'cadence' },
    ],
];

// 128-point equal-power crossfade curves (sin / cos) for zero-seam Far-Hall Chamber Bed looping
const _equalPowerCurves = (() => {
    const steps = 128;
    const fadeIn = new Float32Array(steps);
    const fadeOut = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        fadeIn[i] = Math.sin(t * Math.PI * 0.5);
        fadeOut[i] = Math.cos(t * Math.PI * 0.5);
    }
    return { fadeIn, fadeOut };
})();

// ── Math & PRNG Helpers ─────────────────────────────────────────────────────
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function _mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function _normalizeVibeId(id) {
    return (typeof id === 'string' && Object.prototype.hasOwnProperty.call(VIBES, id)) ? id : 'aperture';
}

function _loadPrefs() {
    let enabled = true;
    let vibe = 'aperture';
    let spatial3d = false;
    let farBedBalance = 0.55;
    let farBedCrossfade = 6.0;
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(PREFS_KEY);
            if (raw !== null) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.enabled === 'boolean') enabled = parsed.enabled;
                    vibe = _normalizeVibeId(parsed.vibe);
                    if (typeof parsed.spatial3d === 'boolean') spatial3d = parsed.spatial3d;
                    if (typeof parsed.farBedBalance === 'number' && Number.isFinite(parsed.farBedBalance)) {
                        farBedBalance = clamp(parsed.farBedBalance, 0, 1);
                    }
                    if (typeof parsed.farBedCrossfade === 'number' && Number.isFinite(parsed.farBedCrossfade)) {
                        farBedCrossfade = clamp(parsed.farBedCrossfade, 2, 12);
                    }
                }
            }
        }
    } catch (_) {}
    return { enabled, vibe, spatial3d, farBedBalance, farBedCrossfade };
}

function _savePrefs(enabled = _enabled, vibe = _vibeId) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(PREFS_KEY, JSON.stringify({
                enabled: Boolean(enabled),
                vibe: _normalizeVibeId(vibe),
                spatial3d: Boolean(_spatial3d),
                farBedBalance: Number(_farBedBalance.toFixed(3)),
                farBedCrossfade: Number(_farBedCrossfade.toFixed(1)),
            }));
        }
    } catch (_) {}
}

// ── Module State ────────────────────────────────────────────────────────────
const _initPrefs = _loadPrefs();
let _enabled = _initPrefs.enabled;
let _vibeId = _initPrefs.vibe;
let _spatial3d = _initPrefs.spatial3d;
let _farBedBalance = _initPrefs.farBedBalance;
let _farBedCrossfade = _initPrefs.farBedCrossfade;

let _ac = null;
let _graphBuilt = false;
let _iosUnlockAudio = null;
let _iosSessionActivated = false;
let _running = false;
let _boundGestures = false;
let _lastVitals = null;

// DSP Bus Nodes
let _masterGain = null;
let _toneFilter = null;
let _duckBus = null;
let _bedDuckGain = null;
let _subDirectBus = null;
let _sfxBus = null;
let _warmthEq = null;
let _tapeDrive = null;
let _atmosGain = null;
let _atmosLpA = null;
let _atmosLpB = null;
let _reverbSend = null;
let _reverbWet = null;
let _shimmerSend = null;
let _shimmerWet = null;
let _neuralAmBus = null;
let _neuralAmOsc = null;
let _neuralAmDepthGain = null;
let _delaySend = null;
let _delayWet = null;
let _delayL = null;
let _delayR = null;
let _flatlineGain = null;
let _analyserL = null;
let _analyserR = null;

// Acoustic Instrument Engine & 3D Depth / Body Convolver Buses
let _instruments = null;
let _bodyPianoSend = null;
let _bodyStringSend = null;
let _bodyWarmSend = null;
let _closeBus = null;
let _midBus = null;
let _farBus = null;
let _lastSoloMidi = null;

// Far-Hall Chamber Bed DSP & Persistent-Bus 3D Chamber Space (HRTF)
let _farBedInput = null;
let _farBedHpf = null;
let _farBedScoop = null;
let _farBedAirShelf = null;
let _farBedStereoGain = null;
let _farBed3dGain = null;
let _farBedMixGain = null;
let _farBedPanL = null;
let _farBedPanR = null;
let _roomStereoGain = null;
let _room3dGain = null;
let _roomPanL = null;
let _roomPanR = null;
let _spatialAzimuth = 0;

// Far-Hall Bed Buffers, Metadata & Dual-Layer Scheduler State
const _farBedBuffers = Object.create(null);
const _farBedMeta = Object.create(null);
const _farBedDecoding = Object.create(null);
const _farBedSources = new Set();
let _farBedTimer = null;
let _farBedStatusError = '';

// Pre-built Buffers
let _velvetBrownBuffer = null;
let _crispNoiseBuffer = null;

// Sequencer & Generative Arrangement State
let _schedulerTimer = null;
let _modTimer = null;
let _watchdogTimer = null;
let _nextStepTime = 0;
let _stepCounter = 0;
let _barCount = 0;
let _nextPadBar = 0;
let _chordIdx = 0;
let _voicingMidi = [50, 57, 61, 64]; // D3, A3, C#4, E4 warm midrange seed
let _chapter = 'lock';
let _chapterStartBar = 0;
let _chapterEndBar = 18;
let _swellFiredForBar = -1;
let _sessionStartedAt = Date.now();
let _lastSliderBumpAt = 0;

// OST Composer Brain State (Multi-Arc Harmonies, Antecedent-Consequent Phrasing & Ostinato Rotation)
let _arcIdx = 0;
let _arcStepIdx = 0;
let _activeChord = null;
let _nextChordBar = 0;
let _ostinatoIdx = 0;
let _melTemplateIdx = 0;
let _lastMelMidi = 74;
let _phraseRole = 'antecedent';
let _arcsVisitedCount = 1;
let _phrasesCompleted = 0;

// Long-session iOS/WebKit stability state (zero leaks, zero param-timeline bloat, stall self-heal)
let _paramLast = Object.create(null);
let _lastWatchTime = -1;
let _stallCount = 0;
let _rebuilds = 0;
let _voicesCleaned = 0;
let _iosKeepaliveUrl = null;
let _rebuilding = false;

// Session PRNG & evolutionary fingerprint
let _rng = _mulberry32((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0);
let _cofIndex = Math.floor(_rng() * COF_ROOT_MIDI.length);
let _tidePhases = [_rng() * Math.PI * 2, _rng() * Math.PI * 2, _rng() * Math.PI * 2];
let _tempoOffsetBpm = (_rng() - 0.5) * 2.0; // subtle ±1 BPM unique session fingerprint
let _motifCell = [];

// Pact preview, Mario recap blend & live neural-flow solve state
let _pactPreviewActive = false;
let _pactPreviewValue = 72;
let _recapDuckActive = false;
let _solveBloomUntil = 0;
let _solveBloomStrength = 0;
let _lastCocoonLevel = 0;
let _lastSolvingActive = false;
let _plateauNextModBar = 112;
const _fallbackSfxMap = typeof WeakMap === 'function' ? new WeakMap() : null;

// ── Vibe, Pitch, Voice-Leading & Motif Evolution Engines ────────────────────
function _vibe() {
    return VIBES[_vibeId] || VIBES.aperture;
}

function _rootMidi() {
    return COF_ROOT_MIDI[_cofIndex % COF_ROOT_MIDI.length];
}

function _rootHz() {
    return midiToFreq(_rootMidi());
}

function _stepSecs() {
    const bpm = clamp(_vibe().bpm + _tempoOffsetBpm, 72, 136);
    return 60 / bpm / 4;
}

function _macroTide(elapsedSecs) {
    const t = Math.max(0, elapsedSecs || ((Date.now() - _sessionStartedAt) / 1000));
    const w = 0.52
        + 0.26 * Math.sin(t / 67 + _tidePhases[0])
        + 0.14 * Math.sin(t / 113 + _tidePhases[1])
        + 0.08 * Math.sin(t / 191 + _tidePhases[2]);
    return clamp(w, 0.10, 1.0);
}

function _scaleMidi(degreeIdx, octaveOffset = 0) {
    const scale = _vibe().scale;
    const idx = ((degreeIdx % scale.length) + scale.length) % scale.length;
    return _rootMidi() + scale[idx] + octaveOffset * 12;
}

function _scaleFreq(degreeIdx, octaveOffset = 0) {
    return midiToFreq(_scaleMidi(degreeIdx, octaveOffset));
}

function _isCustomBedActive(vibeId = _vibeId) {
    return Boolean(_farBedBuffers[vibeId] && _farBedMeta[vibeId]);
}

function _computeCocoonProfile(cocoon) {
    const c = clamp(Number(cocoon) || 0, 0, 1);
    return {
        softness: 1 + c * 3.5,          // 1.0x -> 4.5x attack & tine softening
        ostinatoDensity: 1 - c * 0.68,  // 100% -> 32% ostinato density
        bedLift: 1 + c * 0.24,          // +24% Far-Hall bed lift in deep cocoon
    };
}

function _computePhraseVelocityArc(phraseProgress, role) {
    const p = clamp(Number(phraseProgress) || 0, 0, 1);
    const arch = Math.sin(Math.pow(p, 0.85) * Math.PI);
    const base = role === 'antecedent' ? 0.58 : 0.52;
    const span = role === 'antecedent' ? 0.30 : 0.38;
    return clamp(base + arch * span, 0.52, 0.96);
}

/**
 * Exact 24-permutation 4-voice inner voice-leading solver within warm midrange [50..74].
 * Minimizes total semitone motion, prevents minor-2nd mud (< 2 semitones), avoids voice crossing,
 * and applies gentle register centering so multi-hour sessions never drift to extremes.
 */
function _voiceLeadChord(targetPcs, rootMidi, prevVoicing) {
    const lo = 50;
    const hi = 74;
    const desired = (Array.isArray(targetPcs) && targetPcs.length >= 4 ? targetPcs.slice(0, 4) : [0, 4, 7, 11])
        .map((pc) => ((rootMidi + pc) % 12 + 12) % 12);
    const prev = Array.isArray(prevVoicing) && prevVoicing.length === 4 ? prevVoicing : [50, 57, 62, 66];

    let bestCost = Infinity;
    let bestVoices = prev.slice().sort((a, b) => a - b);

    for (let p = 0; p < PERMS_4.length; p++) {
        const perm = PERMS_4[p];
        const cand = new Array(4);
        let cost = 0;

        for (let v = 0; v < 4; v++) {
            const pc = desired[perm[v]];
            const ref = prev[v];
            const idealCenter = 54 + v * 5;
            let bestNote = clamp(ref, lo, hi);
            let bestDist = Infinity;

            for (let m = lo; m <= hi; m++) {
                if (((m % 12) + 12) % 12 !== pc) continue;
                const d = Math.abs(m - ref) + Math.abs(m - idealCenter) * 0.12;
                if (d < bestDist) {
                    bestDist = d;
                    bestNote = m;
                }
            }
            cand[v] = bestNote;
            cost += bestDist;
        }

        const sorted = cand.slice().sort((a, b) => a - b);
        let penalty = 0;
        for (let i = 0; i < 3; i++) {
            if (sorted[i + 1] - sorted[i] < 2) penalty += 6;
        }
        for (let i = 0; i < 4; i++) {
            if (cand[i] !== sorted[i]) penalty += 3;
        }
        if (cost + penalty < bestCost) {
            bestCost = cost + penalty;
            bestVoices = sorted;
        }
    }

    return bestVoices;
}

/** Resolve conjunct, singing right-hand melody pitches from chord colors & active scale. */
function _chooseMelodicMidi(vibe, chord, intent, voicing) {
    const root = _rootMidi();
    const scale = vibe.scale || [0, 2, 4, 7, 9];
    const scalePcs = scale.map((deg) => ((root + deg) % 12 + 12) % 12);
    const colorPcs = (chord && Array.isArray(chord.colorPcs) && chord.colorPcs.length)
        ? chord.colorPcs
        : (chord && chord.pcs ? chord.pcs : [0, 4, 7]);
    const chordPcs = (chord && Array.isArray(chord.pcs) && chord.pcs.length) ? chord.pcs : [0, 4, 7, 11];
    const topVoice = (Array.isArray(voicing) && voicing.length >= 4) ? voicing[3] : 71;

    const nearestInRange = (relPc, minM = 66, maxM = 83) => {
        const pc = ((root + relPc) % 12 + 12) % 12;
        let best = clamp(_lastMelMidi, minM, maxM);
        let bestD = Infinity;
        for (let m = minM; m <= maxM; m++) {
            if (((m % 12) + 12) % 12 !== pc) continue;
            const d = Math.abs(m - _lastMelMidi);
            if (d < bestD) {
                bestD = d;
                best = m;
            }
        }
        return best;
    };

    const scaleStepFrom = (fromMidi, delta) => {
        const all = [];
        for (let m = 64; m <= 85; m++) {
            if (scalePcs.includes(((m % 12) + 12) % 12)) all.push(m);
        }
        if (!all.length) return clamp(fromMidi + delta * 2, 64, 84);
        let idx = 0;
        let minD = Infinity;
        for (let i = 0; i < all.length; i++) {
            const d = Math.abs(all[i] - fromMidi);
            if (d < minD) { minD = d; idx = i; }
        }
        return all[clamp(idx + delta, 0, all.length - 1)];
    };

    switch (intent) {
        case 'rootOrColor':
            return nearestInRange(colorPcs[0], 67, 79);
        case 'stepUp':
            return scaleStepFrom(_lastMelMidi, 1);
        case 'color':
            return nearestInRange(colorPcs[1] != null ? colorPcs[1] : chordPcs[3], 69, 81);
        case 'tension':
            return nearestInRange(colorPcs[0], 71, 83);
        case 'openEnd':
            return nearestInRange(scale[1] != null ? scale[1] : 2, 69, 78);
        case 'apex':
            return scaleStepFrom(Math.max(_lastMelMidi, topVoice + 5), 2);
        case 'stepDown':
            return scaleStepFrom(_lastMelMidi, -1);
        case 'resolve':
            return nearestInRange(chordPcs[0], 67, 77);
        case 'cadence':
            return nearestInRange(0, 66, 76);
        default:
            return nearestInRange(chordPcs[3] != null ? chordPcs[3] : 7, 67, 79);
    }
}

function _pickArcWeighted(vibe, prevArcIdx) {
    const arcs = vibe.arcs;
    if (!Array.isArray(arcs) || !arcs.length) return 0;
    if (arcs.length === 1) return 0;
    const candidates = [];
    for (let i = 0; i < arcs.length; i++) {
        if (i !== prevArcIdx) candidates.push(i);
    }
    if (_chapter === 'peak' || _chapter === 'ascent') {
        return candidates[Math.floor(_rng() * candidates.length)];
    }
    return candidates[Math.floor(_rng() * candidates.length)];
}

function _pickMelodyTemplateForState(vibe) {
    if (vibe.id === 'aether' || _chapter === 'ignition' || _chapter === 'exhale') {
        return _rng() < 0.72 ? 1 : 0;
    }
    if (_chapter === 'peak' || _chapter === 'ascent') {
        if (vibe.id === 'kinetic') return _rng() < 0.55 ? 2 : 3;
        return _rng() < 0.65 ? 2 : 0;
    }
    if (vibe.id === 'kinetic' || vibe.id === 'solstice') {
        return _rng() < 0.55 ? 3 : 0;
    }
    return _rng() < 0.6 ? 0 : 1;
}

function _advanceArcChord() {
    const v = _vibe();
    const arcs = v.arcs;
    if (!Array.isArray(arcs) || !arcs.length) {
        return _advanceChordMarkov();
    }
    let arc = arcs[_arcIdx % arcs.length];
    if (_arcStepIdx >= arc.length) {
        _arcStepIdx = 0;
        _arcIdx = _pickArcWeighted(v, _arcIdx % arcs.length);
        arc = arcs[_arcIdx];
        _arcsVisitedCount += 1;
        if (Array.isArray(v.ostinatoPatterns) && v.ostinatoPatterns.length) {
            _ostinatoIdx = (_ostinatoIdx + 1 + Math.floor(_rng() * v.ostinatoPatterns.length)) % v.ostinatoPatterns.length;
        }
        _melTemplateIdx = _pickMelodyTemplateForState(v);
    }
    const target = arc[_arcStepIdx];
    _arcStepIdx += 1;
    _activeChord = target;
    _voicingMidi = _voiceLeadChord(target.pcs, _rootMidi(), _voicingMidi);
    return target;
}

/** Build a musical seeded motif cell with natural melodic contour & groove accents. */
function _seedMotifCell(vibeObj) {
    const v = vibeObj || _vibe();
    const len = v.motifLen || 12;
    const scaleLen = v.scale.length;
    const cell = [];
    // Pick a melodic contour archetype: rising wave, descending cascade, arch, or syncopated hook
    const archetype = Math.floor(_rng() * 4);
    let cursor = Math.floor(_rng() * 3);

    for (let i = 0; i < len; i++) {
        const isAnchor = (i === 0 || i === Math.floor(len / 2));
        const density = v.id === 'aether' ? 0.36 : (v.id === 'kinetic' ? 0.74 : 0.62);
        const active = isAnchor || _rng() < density;
        if (!active) {
            cell.push(null);
            continue;
        }
        if (archetype === 0) cursor = (cursor + (i % 3 === 0 ? 2 : 1)) % scaleLen;
        else if (archetype === 1) cursor = (cursor + scaleLen - (i % 2 === 0 ? 1 : 2)) % scaleLen;
        else if (archetype === 2) cursor = (i < len / 2) ? (cursor + 1) % scaleLen : (cursor + scaleLen - 1) % scaleLen;
        else cursor = isAnchor ? (i === 0 ? 0 : 4) % scaleLen : (cursor + 1 + Math.floor(_rng() * 2)) % scaleLen;

        cell.push({
            deg: cursor,
            oct: (i % 4 === 3 && _rng() < 0.4) ? 3 : 2,
            vel: isAnchor ? 0.95 : (0.52 + _rng() * 0.38),
            pan: ((i % 5) - 2) * 0.28,
        });
    }
    return cell;
}

/** Gently evolve 1-2 slots of the motif cell every 4 bars: hypnotic hook + infinite drift. */
function _mutateMotifCell() {
    const v = _vibe();
    if (!_motifCell || _motifCell.length !== v.motifLen) {
        _motifCell = _seedMotifCell(v);
        return;
    }
    const scaleLen = v.scale.length;
    const mutations = _rng() < 0.4 ? 2 : 1;
    for (let m = 0; m < mutations; m++) {
        const slot = Math.floor(_rng() * _motifCell.length);
        const cur = _motifCell[slot];
        if (!cur) {
            // Wake a rest into a graceful neighboring tone
            if (_rng() < 0.55) {
                _motifCell[slot] = {
                    deg: Math.floor(_rng() * scaleLen),
                    oct: _rng() < 0.35 ? 3 : 2,
                    vel: 0.48 + _rng() * 0.38,
                    pan: ((slot % 5) - 2) * 0.28,
                };
            }
        } else if (slot > 0 && _rng() < 0.24) {
            // Rest a non-anchor slot for breathing room
            _motifCell[slot] = null;
        } else {
            // Step degree by ±1 or ±2 (melodic continuity)
            const delta = _rng() < 0.5 ? 1 : -1;
            cur.deg = ((cur.deg + delta) % scaleLen + scaleLen) % scaleLen;
            if (_rng() < 0.2) cur.oct = cur.oct === 2 ? 3 : 2;
            cur.vel = clamp(cur.vel + (_rng() - 0.5) * 0.18, 0.42, 0.98);
        }
    }
}

function _advanceChordMarkov() {
    const chords = _vibe().chords;
    const cur = chords[_chordIdx % chords.length];
    const r = _rng();
    let acc = 0;
    let next = cur.next[0][0];
    for (let i = 0; i < cur.next.length; i++) {
        acc += cur.next[i][1];
        if (r <= acc) { next = cur.next[i][0]; break; }
    }
    _chordIdx = next % chords.length;
    const target = chords[_chordIdx];
    _voicingMidi = _voiceLeadChord(target.pcs, _rootMidi(), _voicingMidi);
    return target;
}

function _advanceChapter(bar) {
    const spec = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
    const r = _rng();
    let acc = 0;
    let nextChap = spec.next[0][0];
    for (let i = 0; i < spec.next.length; i++) {
        acc += spec.next[i][1];
        if (r <= acc) { nextChap = spec.next[i][0]; break; }
    }
    _chapter = nextChap;
    const nextSpec = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
    _chapterStartBar = bar;
    const span = nextSpec.minBars + Math.floor(_rng() * (nextSpec.maxBars - nextSpec.minBars + 1));
    _chapterEndBar = bar + span;

    // Entering Exhale: smoothly modulate along Circle of Fifths (unless a Far-Hall Bed locks the key) + refresh motif
    if (_chapter === 'exhale') {
        if (!_isCustomBedActive()) {
            const dir = _rng() < 0.72 ? 1 : -1;
            _cofIndex = (_cofIndex + dir + COF_ROOT_MIDI.length) % COF_ROOT_MIDI.length;
        }
        _melTemplateIdx = _pickMelodyTemplateForState(_vibe());
        _mutateMotifCell();
    }
    return _chapter;
}

// Seed initial motif, harmonic arc & voice-leading state cleanly
_motifCell = _seedMotifCell(_vibe());
_activeChord = (_vibe().arcs && _vibe().arcs[0] && _vibe().arcs[0][0]) || _vibe().chords[0];
_arcStepIdx = 1;
_melTemplateIdx = _pickMelodyTemplateForState(_vibe());
_voicingMidi = _voiceLeadChord(_activeChord.pcs, _rootMidi(), _voicingMidi);

function _zoneForSlider(v) {
    const n = clamp(Math.round(Number(v) || 0), 0, 100);
    if (n <= 30) return 0; // Rest
    if (n <= 62) return 1; // Steady
    if (n <= 97) return 2; // Flow
    return 3;              // Hardcore
}

function _createStereoPanner(ac, panVal) {
    if (typeof ac.createStereoPanner === 'function') {
        const p = ac.createStereoPanner();
        p.pan.value = clamp(panVal, -1, 1);
        return p;
    }
    const g = ac.createGain();
    g.gain.value = 1.0;
    return g;
}

function _createHrtfPanner(ac, x, y, z) {
    if (!ac || typeof ac.createPanner !== 'function') {
        const g = ac.createGain();
        g.gain.value = 1.0;
        return g;
    }
    const p = ac.createPanner();
    try { p.panningModel = 'HRTF'; } catch (_) { try { p.panningModel = 'equalpower'; } catch (_) {} }
    p.distanceModel = 'inverse';
    p.refDistance = 1.6;
    p.maxDistance = 18;
    p.rolloffFactor = 0.55;
    p.coneInnerAngle = 360;
    _setPannerPos(p, x, y, z, ac.currentTime, false);
    return p;
}

function _setPannerPos(panner, x, y, z, time, smooth = true) {
    if (!panner) return;
    try {
        if (panner.positionX) {
            if (smooth) {
                panner.positionX.setTargetAtTime(x, time, 0.45);
                panner.positionY.setTargetAtTime(y, time, 0.45);
                panner.positionZ.setTargetAtTime(z, time, 0.45);
            } else {
                panner.positionX.setValueAtTime(x, time);
                panner.positionY.setValueAtTime(y, time);
                panner.positionZ.setValueAtTime(z, time);
            }
        } else if (typeof panner.setPosition === 'function') {
            panner.setPosition(x, y, z);
        }
    } catch (_) {}
}

function _spatialOrbitCoords(azRad, radius = 2.5, elev = 0.28) {
    return {
        x: Math.sin(azRad) * radius,
        y: elev,
        z: -Math.cos(azRad) * radius,
    };
}

function _nyquistSafe(ac, hz) {
    const maxHz = Math.max(1200, (ac && ac.sampleRate ? ac.sampleRate : 44100) * 0.44);
    return clamp(hz, 24, maxHz);
}

// ── iOS / iPadOS Audio Session & Context Unlock ─────────────────────────────
function _setIosSessionType(type) {
    try {
        if (typeof navigator !== 'undefined' && navigator.audioSession && 'type' in navigator.audioSession) {
            if (navigator.audioSession.type !== type) {
                navigator.audioSession.type = type;
            }
        }
    } catch (_) {}
}

/** Explicitly disconnect ephemeral voice nodes on end so iOS WebKit never accumulates dead graph inputs. */
function _autoDisconnect(sourceNode, nodes) {
    if (!sourceNode) return;
    sourceNode.onended = () => {
        _voicesCleaned += 1;
        for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            if (!n) continue;
            try { n.disconnect(); } catch (_) {}
        }
        try { sourceNode.onended = null; } catch (_) {}
    };
}

/**
 * Bounded AudioParam ramp: skips redundant updates (< eps) and cancels prior tails
 * so WebKit's AudioParamTimeline never grows unbounded over multi-hour sessions.
 */
function _rampParam(key, param, target, now, tc, eps = 0.002) {
    if (!param || !Number.isFinite(target) || !Number.isFinite(now)) return;
    const prev = _paramLast[key];
    if (prev !== undefined && Math.abs(target - prev) < eps) return;
    _paramLast[key] = target;
    try {
        if (typeof param.cancelAndHoldAtTime === 'function') {
            param.cancelAndHoldAtTime(now);
        } else {
            param.cancelScheduledValues(now);
            const cur = Number.isFinite(param.value) ? param.value : target;
            param.setValueAtTime(cur, now);
        }
        param.setTargetAtTime(target, now, tc);
    } catch (_) {}
}

/** Generate a tiny 2-second 8 kHz silent WAV Blob URL so looping costs ~0% CPU on iOS. */
function _getSilentLoopUrl() {
    if (_iosKeepaliveUrl) return _iosKeepaliveUrl;
    try {
        if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            const sampleRate = 8000;
            const numSamples = sampleRate * 2; // 2s mono 8-bit unsigned silence (0x80)
            const buf = new ArrayBuffer(44 + numSamples);
            const view = new DataView(buf);
            const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
            writeStr(0, 'RIFF');
            view.setUint32(4, 36 + numSamples, true);
            writeStr(8, 'WAVE');
            writeStr(12, 'fmt ');
            view.setUint32(16, 16, true);
            view.setUint16(20, 1, true); // PCM
            view.setUint16(22, 1, true); // mono
            view.setUint32(24, sampleRate, true);
            view.setUint32(28, sampleRate, true);
            view.setUint16(32, 1, true);
            view.setUint16(34, 8, true); // 8-bit unsigned
            writeStr(36, 'data');
            view.setUint32(40, numSamples, true);
            new Uint8Array(buf, 44).fill(128);
            _iosKeepaliveUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
            return _iosKeepaliveUrl;
        }
    } catch (_) {}
    return SILENT_WAV_URI;
}

function _syncIosKeepalive(active) {
    if (!_iosUnlockAudio) return;
    try {
        if (active) {
            if (_iosUnlockAudio.paused) {
                const p = _iosUnlockAudio.play();
                if (p && typeof p.catch === 'function') p.catch(() => {});
            }
        } else if (!_iosUnlockAudio.paused) {
            _iosUnlockAudio.pause();
        }
    } catch (_) {}
}

function _activateIosAudioSession() {
    _setIosSessionType('playback');
    if (typeof document === 'undefined') return;
    try {
        if (!_iosUnlockAudio) {
            const el = document.createElement('audio');
            el.setAttribute('playsinline', '');
            el.setAttribute('webkit-playsinline', '');
            el.loop = true;
            el.preload = 'auto';
            el.src = _getSilentLoopUrl();
            el.volume = 0.01;
            _iosUnlockAudio = el;
        }
        if (_enabled && !document.hidden) {
            const p = _iosUnlockAudio.play();
            if (p && typeof p.then === 'function') {
                p.then(() => { _iosSessionActivated = true; }).catch(() => {});
            } else {
                _iosSessionActivated = true;
            }
        }
    } catch (_) {}
}

function _playSilentPulse(ac) {
    try {
        const b = ac.createBuffer(1, 1, 22050);
        const s = ac.createBufferSource();
        s.buffer = b;
        s.connect(ac.destination);
        _autoDisconnect(s, [s]);
        s.start(0);
    } catch (_) {}
}

function _teardownGraph() {
    _stopLoops();
    const old = _ac;
    _ac = null;
    _graphBuilt = false;
    _masterGain = null;
    _toneFilter = null;
    _duckBus = null;
    _bedDuckGain = null;
    _subDirectBus = null;
    _sfxBus = null;
    _warmthEq = null;
    _tapeDrive = null;
    _atmosGain = null;
    _atmosLpA = null;
    _atmosLpB = null;
    _reverbSend = null;
    _reverbWet = null;
    _shimmerSend = null;
    _shimmerWet = null;
    _neuralAmBus = null;
    _neuralAmOsc = null;
    _neuralAmDepthGain = null;
    _delaySend = null;
    _delayWet = null;
    _delayL = null;
    _delayR = null;
    _flatlineGain = null;
    _analyserL = null;
    _analyserR = null;
    if (_instruments) {
        try { _instruments.dispose(); } catch (_) {}
        _instruments = null;
    }
    _bodyPianoSend = null;
    _bodyStringSend = null;
    _bodyWarmSend = null;
    _closeBus = null;
    _midBus = null;
    _farBus = null;
    _lastSoloMidi = null;
    _farBedInput = null;
    _farBedHpf = null;
    _farBedScoop = null;
    _farBedAirShelf = null;
    _farBedStereoGain = null;
    _farBed3dGain = null;
    _farBedMixGain = null;
    _farBedPanL = null;
    _farBedPanR = null;
    _roomStereoGain = null;
    _room3dGain = null;
    _roomPanL = null;
    _roomPanR = null;
    _velvetBrownBuffer = null;
    _crispNoiseBuffer = null;
    _paramLast = Object.create(null);
    _lastWatchTime = -1;
    _stallCount = 0;
    if (old) {
        try { old.close().catch(() => {}); } catch (_) {}
    }
}

async function _recoverAudioContext() {
    if (_rebuilding || !_enabled) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    _rebuilding = true;
    try {
        _rebuilds += 1;
        _teardownGraph();
        _activateIosAudioSession();
        const ac = _ensureContext();
        if (!ac) return false;
        if (ac.state !== 'running') {
            try { await ac.resume(); } catch (_) {}
            _playSilentPulse(ac);
        }
        _buildGraph();
        if (ac.state === 'running') {
            _nextPadBar = _barCount; // seamlessly re-bloom current voice-led chord
            _startLoops();
            _syncButtonUI();
            return true;
        }
    } catch (_) {
    } finally {
        _rebuilding = false;
    }
    return false;
}

function _watchdogTick() {
    if (!_enabled || !_ac || _rebuilding) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const st = _ac.state;
    // 1. iOS Safari proprietary 'interrupted' or unexpected 'suspended' state -> auto-resume
    if (st === 'interrupted' || st === 'suspended') {
        _stallCount += 1;
        try { _ac.resume().catch(() => {}); } catch (_) {}
        _syncIosKeepalive(true);
        if (_stallCount >= 3) _recoverAudioContext();
        return;
    }
    if (st === 'closed') {
        _recoverAudioContext();
        return;
    }

    // 2. Detect WebKit CoreAudio silent clock freeze or NaN feedback poisoning
    if (st === 'running' && _running) {
        const curT = _ac.currentTime;
        let hasNaN = false;
        if (_analyserL) {
            try {
                const probe = new Float32Array(64);
                _analyserL.getFloatTimeDomainData(probe);
                for (let i = 0; i < probe.length; i++) {
                    if (!Number.isFinite(probe[i])) { hasNaN = true; break; }
                }
            } catch (_) {}
        }
        if (hasNaN) {
            _recoverAudioContext();
            return;
        }
        if (_lastWatchTime >= 0 && Math.abs(curT - _lastWatchTime) < 0.05) {
            _stallCount += 1;
            if (_stallCount >= 2) {
                _recoverAudioContext();
                return;
            }
        } else {
            _stallCount = 0;
        }
        _lastWatchTime = curT;
    }
}

function _ensureContext() {
    if (_ac) return _ac;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    let ac;
    try { ac = new AudioCtx(); } catch (_) { return null; }
    _ac = ac;
    try {
        ac.addEventListener('statechange', () => {
            if (_ac !== ac) return;
            const hidden = typeof document !== 'undefined' && document.hidden;
            if (ac.state === 'running' && _enabled && !hidden) {
                _stallCount = 0;
                _buildGraph();
                if (!_running) {
                    _startLoops();
                    if (_rebuilds === 0) playBootIgnition();
                } else {
                    _applyHealthModulation();
                }
                _syncIosKeepalive(true);
                _syncButtonUI();
            } else if ((ac.state === 'interrupted' || ac.state === 'suspended') && _enabled && !hidden) {
                // Attempt immediate recovery after iOS notification / system interruption
                setTimeout(() => {
                    if (_ac === ac && _enabled && !(typeof document !== 'undefined' && document.hidden) && ac.state !== 'running') {
                        try { ac.resume().catch(() => {}); } catch (_) {}
                    }
                }, 450);
            }
        });
    } catch (_) {}
    return ac;
}

// ── Noise Buffers & Diffused Stereo Velvet Hall Convolver ───────────────────
function _ensureNoiseBuffers(ac) {
    if (_velvetBrownBuffer && _velvetBrownBuffer.sampleRate === ac.sampleRate) return;

    // 22.0s true stereo decorrelated Velvet Brown (-6 dB/oct) atmosphere buffer:
    //   1. Smooth leaky brown integrator (zero harsh 2-4kHz grit)
    //   2. Pre-seam 42 Hz DC-blocker/HPF so random-walk DC offset is strictly zero (eliminates loop bumps!)
    //   3. Pre-seam soft high-frequency silk smoothing (~680 Hz)
    //   4. RMS normalization + 2.5s equal-power crossfade tail-into-head for completely invisible looping
    const secs = 22.0;
    const sr = ac.sampleRate;
    const len = Math.floor(sr * secs);
    const xfade = Math.floor(sr * 2.5);
    const brownBuf = ac.createBuffer(2, len, sr);
    const hpAlpha = Math.exp(-2 * Math.PI * 42 / sr);
    const lpAlpha = 1 - Math.exp(-2 * Math.PI * 680 / sr);

    for (let ch = 0; ch < 2; ch++) {
        const data = brownBuf.getChannelData(ch);
        const total = len + xfade;
        const raw = new Float32Array(total);
        let brown = 0;
        let prevIn = 0;
        let hpOut = 0;
        let smooth = 0;

        // Warm up filters cleanly before recording samples
        for (let i = 0; i < 4096; i++) {
            const w = Math.random() * 2 - 1;
            brown = (brown + 0.032 * w) / 1.032;
            hpOut = hpAlpha * (hpOut + brown - prevIn);
            prevIn = brown;
            smooth += (hpOut - smooth) * lpAlpha;
        }

        let sumSq = 0;
        for (let i = 0; i < total; i++) {
            const w = Math.random() * 2 - 1;
            brown = (brown + 0.032 * w) / 1.032;
            hpOut = hpAlpha * (hpOut + brown - prevIn);
            prevIn = brown;
            smooth += (hpOut - smooth) * lpAlpha;
            raw[i] = smooth;
            sumSq += smooth * smooth;
        }

        const rms = Math.sqrt(sumSq / total) || 1;
        const gain = 0.22 / rms;

        for (let i = 0; i < len; i++) {
            if (i < xfade) {
                const t = i / xfade;
                const a = Math.sin(t * Math.PI * 0.5);
                const b = Math.cos(t * Math.PI * 0.5);
                data[i] = clamp((raw[i] * a + raw[len + i] * b) * gain, -0.95, 0.95);
            } else {
                data[i] = clamp(raw[i] * gain, -0.95, 0.95);
            }
        }
    }

    const crispBuf = ac.createBuffer(1, Math.floor(sr * 0.5), sr);
    const cCh = crispBuf.getChannelData(0);
    for (let i = 0; i < cCh.length; i++) cCh[i] = Math.random() * 2 - 1;

    _velvetBrownBuffer = brownBuf;
    _crispNoiseBuffer = crispBuf;
}

function _createVelvetHallReverb(ac) {
    const conv = ac.createConvolver();
    const secs = 3.6;
    const sr = ac.sampleRate;
    const len = Math.floor(sr * secs);
    const ir = ac.createBuffer(2, len, sr);

    // Wide Haas-decorrelated studio early reflections (ms)
    const erL = [0.011, 0.019, 0.029, 0.043, 0.059, 0.071];
    const erR = [0.014, 0.023, 0.034, 0.047, 0.062, 0.074];

    for (let c = 0; c < 2; c++) {
        const data = ir.getChannelData(c);
        let lp1 = 0, lp2 = 0, hp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / len;
            const sec = i / sr;
            const bloom = Math.min(1.0, sec / 0.028);
            const env = Math.pow(1 - t, 2.15) * bloom;
            // Diffused velvet noise + smooth Gaussian-like sum of two uniforms
            const raw = ((Math.random() + Math.random() - 1.0)) * env;
            // Two-pole progressive air damping: luminous early sheen, silky warm late tail
            const damp = (c === 0 ? 0.36 : 0.33) * Math.pow(1 - t, 1.35) + 0.042;
            lp1 += (raw - lp1) * damp;
            lp2 += (lp1 - lp2) * (damp * 0.85 + 0.04);
            hp += (lp2 - hp) * 0.016; // clean 120 Hz low-cut so reverb never muddies sub-bass
            data[i] = (lp2 - hp) * 1.48;
        }
        const taps = c === 0 ? erL : erR;
        taps.forEach((tapSec, idx) => {
            const pos = Math.floor(tapSec * sr);
            if (pos < len) {
                const sign = ((idx + c) % 2 === 0) ? 1 : -1;
                data[pos] += sign * 0.22 * Math.pow(0.78, idx);
            }
        });
    }
    conv.buffer = ir;
    return conv;
}

function _makeTapeCurve(drive = 7.5) {
    const n = 2048;
    const curve = new Float32Array(n);
    const k = 1 + drive * 0.085;
    const norm = Math.tanh(k);
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        // Subtle 2nd-harmonic asymmetric analog tape warmth
        curve[i] = Math.tanh((x + 0.035 * x * x) * k) / norm;
    }
    return curve;
}

// ── State Readers ───────────────────────────────────────────────────────────
function _readVitalsSafe() {
    try {
        if (typeof window !== 'undefined' && window.Heartbeat && typeof window.Heartbeat.getVitals === 'function') {
            return window.Heartbeat.getVitals();
        }
    } catch (_) {}
    return { reservoirHours: 18, reservoirRatio: 1, speed: 1, luminescence: 1, frozen: false, flatlined: false };
}

function _isVoidActive() {
    try {
        return typeof document !== 'undefined' && document.body && document.body.classList.contains('hb-void-active');
    } catch (_) { return true; }
}

/**
 * Inspect live problem-solving state without creating hard circular imports:
 *   - solving: #practice-modal is open and current question is not yet submitted
 *   - cocoon: 0..1 deep-think depth ramping smoothly from 60s -> 150s on a hard question
 *   - bloom: 0..1 decaying harmonic lift after cracking a question
 */
function _readStudyContext() {
    let solving = false;
    let questionSecs = 0;
    let streak = 0;
    try {
        if (typeof document !== 'undefined') {
            const pm = document.getElementById('practice-modal');
            if (pm && pm.classList && pm.classList.contains('active')) {
                const st = (typeof window !== 'undefined' && window.AppState) ? window.AppState : null;
                const idx = st ? (st.currentPracticeIndex || 0) : 0;
                const submitted = Boolean(st && st.practiceSubmittedFlags && st.practiceSubmittedFlags[idx]);
                solving = !submitted;
                questionSecs = st ? Math.max(0, Number(st.practiceSeconds) || 0) : 0;
                streak = st ? Math.max(0, Number(st.practiceCorrectStreak) || 0) : 0;
            }
        }
    } catch (_) {}

    const cocoon = solving ? clamp((questionSecs - 60) / 90, 0, 1) : 0;
    const nowMs = Date.now();
    const bloom = (_solveBloomUntil > nowMs)
        ? clamp(((_solveBloomUntil - nowMs) / 4500) * _solveBloomStrength, 0, 1)
        : 0;
    _lastCocoonLevel = cocoon;
    _lastSolvingActive = solving;
    return { solving, questionSecs, streak, cocoon, bloom };
}

// ── Studio DSP Graph Construction ───────────────────────────────────────────
function _buildGraph() {
    const ac = _ensureContext();
    if (!ac) return null;
    if (_graphBuilt) return ac;
    _graphBuilt = true;
    _ensureNoiseBuffers(ac);

    const v = _vibe();
    const step = _stepSecs();

    // Master tone, clarity & iPad-speaker-tuned warmth chain
    _toneFilter = ac.createBiquadFilter();
    _toneFilter.type = 'lowpass';
    _toneFilter.frequency.value = _nyquistSafe(ac, 5400);
    _toneFilter.Q.value = 0.7;

    const subGuard = ac.createBiquadFilter();
    subGuard.type = 'highpass';
    subGuard.frequency.value = 42; // removes infrasonic cabin-pressure rumble that causes headphone fatigue

    _warmthEq = ac.createBiquadFilter();
    _warmthEq.type = 'peaking';
    _warmthEq.frequency.value = 115;
    _warmthEq.Q.value = 0.85;
    _warmthEq.gain.value = 1.2; // subtle presence on iPad speakers without heavy headphone bass bloat

    const clarityDip = ac.createBiquadFilter();
    clarityDip.type = 'peaking';
    clarityDip.frequency.value = 220;
    clarityDip.Q.value = 0.9;
    clarityDip.gain.value = -2.5; // relieves 180-280 Hz "heavy-on-head" ear-pressure band

    const airShelf = ac.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = 5800;
    airShelf.gain.value = -1.6; // silky fatigue-free top end for 4+ hour sessions

    _tapeDrive = ac.createWaveShaper();
    _tapeDrive.curve = _makeTapeCurve(v.drive);
    try { _tapeDrive.oversample = '2x'; } catch (_) {}

    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 22;
    comp.ratio.value = 2.5; // open breathable dynamics — never squashed club loudness
    comp.attack.value = 0.012;
    comp.release.value = 0.24;

    _masterGain = ac.createGain();
    _masterGain.gain.value = 0.0001;

    _duckBus = ac.createGain();
    _duckBus.gain.value = 1.0;

    // Dedicated music-bed ducking bus (separate from kick sidechain so UI SFX & Mario Recap
    // glide the ambient bed smoothly down without fighting rhythmic pumping or ducking SFX)
    _bedDuckGain = ac.createGain();
    _bedDuckGain.gain.value = _recapDuckActive ? 0.14 : 1.0;

    // Direct sub-kick bus bypasses _duckBus so kicks punch cleanly while pumping the room around them
    _subDirectBus = ac.createGain();
    _subDirectBus.gain.value = 1.0;
    _subDirectBus.connect(_toneFilter);

    // Dedicated SFX bus so slider bumps & Pact seals share speaker warmth & limiter
    _sfxBus = ac.createGain();
    _sfxBus.gain.value = 0.94;
    _sfxBus.connect(_warmthEq);

    // 1. Rapid Neural AM Focus Bus (phase-coherent 10-16.5 Hz AM woven ONLY into stereo hall/pad/shimmer)
    // Modulates gain smoothly around (1 - depth/2) ± (depth/2) -> zero harsh binaural whine, zero bass wobble.
    _neuralAmBus = ac.createGain();
    _neuralAmBus.gain.value = 1.0 - v.neuralAmDepth * 0.5;

    _neuralAmOsc = ac.createOscillator();
    _neuralAmOsc.type = 'sine';
    _neuralAmOsc.frequency.value = v.neuralAmHz;

    _neuralAmDepthGain = ac.createGain();
    _neuralAmDepthGain.gain.value = v.neuralAmDepth * 0.5;
    _neuralAmOsc.connect(_neuralAmDepthGain).connect(_neuralAmBus.gain);
    _neuralAmOsc.start();
    _neuralAmBus.connect(_duckBus);

    // 2. Diffused 3.6s Stereo Velvet Hall Convolver (routed through _neuralAmBus for subtle neural phase-locking)
    const reverb = _createVelvetHallReverb(ac);
    _reverbWet = ac.createGain();
    _reverbWet.gain.value = v.reverbWet;
    _reverbSend = ac.createGain();
    _reverbSend.gain.value = 0.82;
    _reverbSend.connect(reverb);
    reverb.connect(_reverbWet);
    _reverbWet.connect(_neuralAmBus);

    // 2. True Stereo Chorus-Modulated Octave Shimmer Halo (merged L/R into Velvet Hall)
    _shimmerSend = ac.createGain();
    _shimmerSend.gain.value = 0.85;
    _shimmerWet = ac.createGain();
    _shimmerWet.gain.value = v.shimmerLevel;

    const shimBp = ac.createBiquadFilter();
    shimBp.type = 'bandpass';
    shimBp.frequency.value = 1750;
    shimBp.Q.value = 0.65;

    const shimDelL = ac.createDelay(1.2);
    const shimDelR = ac.createDelay(1.2);
    shimDelL.delayTime.value = 0.37;
    shimDelR.delayTime.value = 0.53;
    const shimFb = ac.createGain();
    shimFb.gain.value = 0.48;
    const shimLp = ac.createBiquadFilter();
    shimLp.type = 'lowpass';
    shimLp.frequency.value = _nyquistSafe(ac, 4200);

    const shimLfoA = ac.createOscillator();
    const shimLfoB = ac.createOscillator();
    const shimLfoGA = ac.createGain();
    const shimLfoGB = ac.createGain();
    shimLfoA.frequency.value = 0.19;
    shimLfoB.frequency.value = 0.27;
    shimLfoGA.gain.value = 0.0028;
    shimLfoGB.gain.value = 0.0031;
    shimLfoA.connect(shimLfoGA).connect(shimDelL.delayTime);
    shimLfoB.connect(shimLfoGB).connect(shimDelR.delayTime);
    shimLfoA.start();
    shimLfoB.start();

    const shimMerger = ac.createChannelMerger(2);
    _shimmerSend.connect(shimBp);
    shimBp.connect(shimDelL);
    shimDelL.connect(shimLp);
    shimLp.connect(shimDelR);
    shimDelR.connect(shimFb);
    shimFb.connect(shimDelL);
    shimDelL.connect(shimMerger, 0, 0);
    shimDelR.connect(shimMerger, 0, 1);
    shimMerger.connect(_shimmerWet);
    _shimmerWet.connect(reverb);

    // 3. True Stereo L/R Ping-Pong Dotted-Eighth Tape Delay (ChannelMergerNode — true stereo!)
    _delaySend = ac.createGain();
    _delaySend.gain.value = 0.78;
    _delayWet = ac.createGain();
    _delayWet.gain.value = v.delayWet;

    _delayL = ac.createDelay(1.5);
    _delayR = ac.createDelay(1.5);
    _delayL.delayTime.value = clamp(step * 3, 0.06, 1.45);
    _delayR.delayTime.value = clamp(step * 3, 0.06, 1.45);

    const delayHp = ac.createBiquadFilter();
    delayHp.type = 'highpass';
    delayHp.frequency.value = 220;
    const delayLp = ac.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = _nyquistSafe(ac, 2600);
    const delayFb = ac.createGain();
    delayFb.gain.value = 0.42;
    const delayMerger = ac.createChannelMerger(2);

    _delaySend.connect(_delayL);
    _delayL.connect(delayHp);
    delayHp.connect(delayLp);
    delayLp.connect(_delayR);
    _delayR.connect(delayFb);
    delayFb.connect(_delayL);
    _delayL.connect(delayMerger, 0, 0);
    _delayR.connect(delayMerger, 0, 1);
    delayMerger.connect(_delayWet);
    _delayWet.connect(_duckBus);
    // Subtle reverb tail on stereo ping-pong echoes for cavernous studio depth
    const delRevTap = ac.createGain();
    delRevTap.gain.value = 0.28;
    _delayWet.connect(delRevTap).connect(_reverbSend);

    // 3D Soundstage Depth Buses (Close-Mic / Mid-Room / Far Hall+Neural AM)
    _closeBus = ac.createGain();
    _closeBus.gain.value = 1.0;
    _closeBus.connect(_duckBus);
    const closeRevTap = ac.createGain();
    closeRevTap.gain.value = 0.12;
    _closeBus.connect(closeRevTap).connect(_reverbSend);

    _midBus = ac.createGain();
    _midBus.gain.value = 1.0;
    _midBus.connect(_duckBus);
    const midRevTap = ac.createGain();
    midRevTap.gain.value = 0.28;
    _midBus.connect(midRevTap).connect(_reverbSend);
    const midDelTap = ac.createGain();
    midDelTap.gain.value = 0.16;
    _midBus.connect(midDelTap).connect(_delaySend);

    _farBus = ac.createGain();
    _farBus.gain.value = 1.0;

    // Configure Web Audio 3D listener orientation (facing -Z, up +Y)
    try {
        const listener = ac.listener;
        if (listener) {
            if (listener.forwardX) {
                listener.forwardX.value = 0;
                listener.forwardY.value = 0;
                listener.forwardZ.value = -1;
                listener.upX.value = 0;
                listener.upY.value = 1;
                listener.upZ.value = 0;
            } else if (typeof listener.setOrientation === 'function') {
                listener.setOrientation(0, 0, -1, 0, 1, 0);
            }
        }
    } catch (_) {}

    // Persistent-bus 3D Chamber Space (HRTF) on _farBus — zero per-note panner allocation
    _roomStereoGain = ac.createGain();
    _roomStereoGain.gain.value = _spatial3d ? 0.0001 : 1.0;
    _room3dGain = ac.createGain();
    _room3dGain.gain.value = _spatial3d ? 0.62 : 0.0001;
    _roomPanL = _createHrtfPanner(ac, -2.1, 0.25, -1.7);
    _roomPanR = _createHrtfPanner(ac, 2.1, 0.25, -1.7);
    const roomSplit = ac.createChannelSplitter(2);
    _farBus.connect(_roomStereoGain).connect(_neuralAmBus);
    _farBus.connect(roomSplit);
    roomSplit.connect(_roomPanL, 0);
    roomSplit.connect(_roomPanR, 1);
    _roomPanL.connect(_room3dGain);
    _roomPanR.connect(_room3dGain);
    _room3dGain.connect(_neuralAmBus);

    const farRevTap = ac.createGain();
    farRevTap.gain.value = 0.48;
    _farBus.connect(farRevTap).connect(_reverbSend);

    // Far-Hall Chamber Bed Chain (45 Hz HPF -> 220 Hz -2.5 dB scoop -> 5.8 kHz -1.8 dB shelf -> Stereo/3D HRTF)
    _farBedInput = ac.createGain();
    _farBedInput.gain.value = 1.0;
    _farBedHpf = ac.createBiquadFilter();
    _farBedHpf.type = 'highpass';
    _farBedHpf.frequency.value = 45;
    _farBedHpf.Q.value = 0.707;
    _farBedScoop = ac.createBiquadFilter();
    _farBedScoop.type = 'peaking';
    _farBedScoop.frequency.value = 220;
    _farBedScoop.Q.value = 1.4;
    _farBedScoop.gain.value = -2.5;
    _farBedAirShelf = ac.createBiquadFilter();
    _farBedAirShelf.type = 'highshelf';
    _farBedAirShelf.frequency.value = 5800;
    _farBedAirShelf.gain.value = -1.8;

    _farBedStereoGain = ac.createGain();
    _farBedStereoGain.gain.value = _spatial3d ? 0.0001 : 1.0;
    _farBed3dGain = ac.createGain();
    _farBed3dGain.gain.value = _spatial3d ? 0.62 : 0.0001;
    _farBedPanL = _createHrtfPanner(ac, -2.2, 0.35, -1.6);
    _farBedPanR = _createHrtfPanner(ac, 2.2, 0.35, -1.6);
    _farBedMixGain = ac.createGain();
    _farBedMixGain.gain.value = _isCustomBedActive() ? _farBedBalance * 0.85 : 0.0001;

    _farBedInput.connect(_farBedHpf);
    _farBedHpf.connect(_farBedScoop);
    _farBedScoop.connect(_farBedAirShelf);
    const bedSplit = ac.createChannelSplitter(2);
    _farBedAirShelf.connect(_farBedStereoGain).connect(_farBedMixGain);
    _farBedAirShelf.connect(bedSplit);
    bedSplit.connect(_farBedPanL, 0);
    bedSplit.connect(_farBedPanR, 1);
    _farBedPanL.connect(_farBed3dGain);
    _farBedPanR.connect(_farBed3dGain);
    _farBed3dGain.connect(_farBedMixGain);
    // Bypass _duckBus so Far-Hall Chamber Bed never experiences kick-sidechain chop
    _farBedMixGain.connect(_toneFilter);

    // Lazily decode any persisted IndexedDB Far-Hall Bed for the active vibe
    if (_farBedMeta[_vibeId] && !_farBedBuffers[_vibeId] && !_farBedDecoding[_vibeId]) {
        _decodeStoredBedForVibe(_vibeId);
    }

    // 40 ms Procedural Instrument Body Convolvers (soundboard / cello cavity / warm cabinet)
    const _wireBodySend = (kind) => {
        const send = ac.createGain();
        send.gain.value = 0.40;
        const conv = createBodyConvolver(ac, kind);
        const wet = ac.createGain();
        wet.gain.value = 0.46;
        const revTap = ac.createGain();
        revTap.gain.value = 0.22;
        send.connect(conv).connect(wet);
        wet.connect(_duckBus);
        wet.connect(revTap).connect(_reverbSend);
        return send;
    };
    _bodyPianoSend = _wireBodySend('soundboard');
    _bodyStringSend = _wireBodySend('celloBody');
    _bodyWarmSend = _wireBodySend('warmCab');

    // Instantiate Hybrid Physical-Modeling + CC0 Micro-Kit Instrument Engine (non-blocking kit load)
    _instruments = createInstrumentEngine(ac, {
        onVoiceCleaned: () => { _voicesCleaned += 1; },
    });
    _instruments.loadMicroKit();

    // Master Chain Wiring (Music Bed goes through _bedDuckGain; _sfxBus enters cleanly at _warmthEq)
    _duckBus.connect(_toneFilter);
    _toneFilter.connect(_bedDuckGain);
    _bedDuckGain.connect(subGuard);
    subGuard.connect(_warmthEq);
    _warmthEq.connect(clarityDip);
    clarityDip.connect(airShelf);
    airShelf.connect(_tapeDrive);
    _tapeDrive.connect(comp);
    comp.connect(_masterGain);
    _masterGain.connect(ac.destination);

    // Passive stereo Analyser tap for QA telemetry (zero audio side effects)
    try {
        const split = ac.createChannelSplitter(2);
        _analyserL = ac.createAnalyser();
        _analyserR = ac.createAnalyser();
        _analyserL.fftSize = 1024;
        _analyserR.fftSize = 1024;
        _masterGain.connect(split);
        split.connect(_analyserL, 0);
        split.connect(_analyserR, 1);
    } catch (_) {}

    // 4. Seamless Dual-Layer Velvet Brown Atmosphere (zero harshness, zero loop bumps, zero sidechain chop)
    // Two staggered stereo loops at coprime playback rates (1.0 & 0.8317, 11s offset) through
    // a smooth 2-pole Butterworth lowpass (Q=0.5, no resonant hiss) wired directly to _toneFilter.
    const atmosSrcA = ac.createBufferSource();
    atmosSrcA.buffer = _velvetBrownBuffer;
    atmosSrcA.loop = true;
    atmosSrcA.playbackRate.value = 1.0;

    const atmosSrcB = ac.createBufferSource();
    atmosSrcB.buffer = _velvetBrownBuffer;
    atmosSrcB.loop = true;
    atmosSrcB.playbackRate.value = 0.8317; // incommensurate rate -> infinite non-repeating bed

    const mixA = ac.createGain();
    mixA.gain.value = 0.62;
    const mixB = ac.createGain();
    mixB.gain.value = 0.52;

    const atmosHp = ac.createBiquadFilter();
    atmosHp.type = 'highpass';
    atmosHp.frequency.value = 90; // removes continuous low-frequency rumble completely
    atmosHp.Q.value = 0.55;

    // Two cascaded gentle lowpass filters (Q=0.5 -> zero resonant sibilance or harsh top-end)
    _atmosLpA = ac.createBiquadFilter();
    _atmosLpA.type = 'lowpass';
    _atmosLpA.frequency.value = _nyquistSafe(ac, v.atmosCutoff);
    _atmosLpA.Q.value = 0.5;

    _atmosLpB = ac.createBiquadFilter();
    _atmosLpB.type = 'lowpass';
    _atmosLpB.frequency.value = _nyquistSafe(ac, v.atmosCutoff * 1.18);
    _atmosLpB.Q.value = 0.5;

    // Ultra-gentle 52-second warm horizon breath (±70 Hz only — never sounds like pumping)
    const atmosLfo = ac.createOscillator();
    const atmosLfoG = ac.createGain();
    atmosLfo.type = 'sine';
    atmosLfo.frequency.value = 0.019;
    atmosLfoG.gain.value = 70;
    atmosLfo.connect(atmosLfoG).connect(_atmosLpA.frequency);
    atmosLfo.start();

    _atmosGain = ac.createGain();
    _atmosGain.gain.value = v.atmosLevel;

    atmosSrcA.connect(mixA).connect(atmosHp);
    atmosSrcB.connect(mixB).connect(atmosHp);
    atmosHp.connect(_atmosLpA);
    _atmosLpA.connect(_atmosLpB);
    _atmosLpB.connect(_atmosGain);
    // Bypass _duckBus so the velvet brown room bed stays glass-smooth with zero kick-bump artifacts
    _atmosGain.connect(_toneFilter);

    atmosSrcA.start(0, 0);
    atmosSrcB.start(0, 11.0);

    // 5. Flatline Quiet Safety Drone (only audible at 0.0h)
    const flOsc = ac.createOscillator();
    flOsc.type = 'sine';
    flOsc.frequency.value = 110;
    _flatlineGain = ac.createGain();
    _flatlineGain.gain.value = 0.0001;
    flOsc.connect(_flatlineGain).connect(_masterGain);
    flOsc.start();

    return ac;
}

// ── Studio-Grade Hybrid Acoustic Instruments & Performance Brain ────────────

const _freqToMidiFloat = (hz) => 69 + 12 * Math.log2(Math.max(20, hz) / 440);

/** Chord-tone gravity: pull strong beats toward active chord pitches while keeping smooth contour. */
function _resolveMotifMidi(deg, oct, isStrongBeat) {
    const base = _scaleMidi(deg, oct);
    if (!isStrongBeat) return base;
    const vibe = _vibe();
    const chord = _activeChord || vibe.chords[_chordIdx % vibe.chords.length];
    if (!chord || !chord.pcs || !chord.pcs.length) return base;
    const root = _rootMidi();
    let best = base;
    let bestDist = Infinity;
    for (let i = 0; i < chord.pcs.length; i++) {
        const pc = ((root + chord.pcs[i]) % 12 + 12) % 12;
        for (let shift = -12; shift <= 12; shift++) {
            const cand = base + shift;
            if (((cand % 12) + 12) % 12 !== pc) continue;
            const d = Math.abs(shift);
            if (d < bestDist) {
                bestDist = d;
                best = cand;
            }
        }
    }
    return bestDist <= 3 ? best : base;
}

/** Organic Felt-Mallet Sub-Thump + Muted Acoustic Bass Kick & NaN-safe room sidechain pump. */
function _schedSubThump(ac, time, vel, duckAmount, levelScale = 1.0) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const out = _subDirectBus || _toneFilter;

    // 1. Sub body (soft rounded heartbeat sweep — felt without ear-pressure slam)
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.088);
    osc.frequency.exponentialRampToValueAtTime(41, t + 0.21);

    const peak = clamp(0.28 * vel * levelScale, 0.001, 0.38);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g).connect(out);

    // 2. Warm felt-mallet chest knock (audible on iPad & laptop speakers)
    const knock = ac.createOscillator();
    const kg = ac.createGain();
    knock.type = 'triangle';
    knock.frequency.setValueAtTime(220, t);
    knock.frequency.exponentialRampToValueAtTime(76, t + 0.048);
    kg.gain.setValueAtTime(0.0001, t);
    kg.gain.linearRampToValueAtTime(peak * 0.20, t + 0.003);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.056);
    knock.connect(kg).connect(out);

    _autoDisconnect(osc, [osc, g, knock, kg]);
    osc.start(t);
    knock.start(t);
    osc.stop(t + 0.28);
    knock.stop(t + 0.066);

    // 3. Acoustic muted studio bass-drum skin layer (real felt beater resonance)
    if (_instruments) {
        _instruments.playFoley({
            id: 'kick',
            time: t,
            amp: clamp(0.095 * vel * levelScale, 0.002, 0.17),
            lpFreq: 1400,
            pitchJitter: 0.03,
            destinations: {
                dry: out,
                dryGain: 1.0,
                rev: _reverbSend,
                revGain: 0.08,
            },
        });
    }

    // Smooth hypnotic sidechain breathing (linearRamp = 100% immune to WebKit zero-crossing NaN!)
    if (_duckBus && duckAmount > 0.03) {
        const floor = clamp(1.0 - duckAmount * vel, 0.58, 0.96);
        try {
            const cur = clamp(Number.isFinite(_duckBus.gain.value) ? _duckBus.gain.value : 1.0, 0.15, 1.0);
            _duckBus.gain.cancelScheduledValues(t);
            _duckBus.gain.setValueAtTime(cur, t);
            _duckBus.gain.linearRampToValueAtTime(floor, t + 0.016);
            _duckBus.gain.linearRampToValueAtTime(1.0, t + 0.22);
        } catch (_) {}
    }
}

/** Acoustic Cello/Upright Pizzicato + Warm Rounded Sub-Bass Foundation. */
function _schedRollingBass(ac, time, midi, dur, vel, filterOpen = 0.5, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    const freq = midiToFreq(midi);

    // 1. Clean warm sub anchor (guarantees consistent sub weight on headphones & speakers)
    const sub = ac.createOscillator();
    const warm = ac.createOscillator();
    const lp = ac.createBiquadFilter();
    const g = ac.createGain();

    sub.type = 'sine';
    warm.type = 'triangle';
    sub.frequency.setValueAtTime(freq, t);
    warm.frequency.setValueAtTime(freq, t);
    warm.detune.value = -4;

    const fPeak = _nyquistSafe(ac, 190 + filterOpen * 260 * vel);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(fPeak, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(85, freq * 1.35), t + Math.min(dur, 0.24));
    lp.Q.value = 1.1;

    const peak = clamp(0.115 * vel, 0.001, 0.18);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sub.connect(lp);
    warm.connect(lp);
    lp.connect(g).connect(_closeBus || _duckBus);

    _autoDisconnect(sub, [sub, warm, lp, g]);
    sub.start(t);
    warm.start(t);
    sub.stop(t + dur + 0.03);
    warm.stop(t + dur + 0.03);

    // 2. Acoustic fingered cello pizzicato (or deep bowed cello swell for Aether)
    if (_instruments) {
        if (ensemble === 'chamberStrings') {
            _instruments.playBowedEnsembleNote({
                midi: midi + 12,
                time: t,
                dur: Math.max(1.2, dur * 1.35),
                vel: clamp(vel * 0.78, 0.15, 1.0),
                amp: 0.068,
                atk: 0.28,
                rel: 0.55,
                pan: -0.08,
                filterLift: filterOpen * 0.75,
                vibrato: true,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.68,
                    body: _bodyStringSend,
                    bodyGain: 0.55,
                    rev: _reverbSend,
                    revGain: 0.36,
                },
            });
        } else {
            _instruments.playZoneNote({
                bank: 'pizzBass',
                midi,
                time: t,
                dur: Math.max(0.28, dur * 1.1),
                vel: clamp(vel, 0.15, 1.15),
                amp: 0.145,
                atk: 0.004,
                rel: Math.min(0.26, dur * 0.45),
                pan: ensemble === 'goldenStudio' ? -0.10 : 0.06,
                lpFreq: 950 + filterOpen * 950,
                destinations: {
                    dry: _closeBus || _duckBus,
                    dryGain: 0.88,
                    body: _bodyStringSend,
                    bodyGain: 0.52,
                    rev: _reverbSend,
                    revGain: 0.14,
                },
            });
        }
    }
}

/**
 * Expressive Chamber Ensemble Chords (Rolled Felt Piano / Bowed Cello Strings /
 * Strummed Nylon Guitar / Vintage Tine Rhodes) + Octave-Up Bowed Shimmer Halo.
 */
function _schedEnsembleChord(ac, time, midiNotes, durSecs, level = 1.0, filterLift = 0.7, fastFirstBar = false, ensemble = 'feltChamber', cocoon = 0) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const pans = [-0.58, 0.54, -0.28, 0.34];
    const voiceContour = [0.78, 0.72, 0.86, 0.98];
    const rollStep = ensemble === 'chamberStrings'
        ? 0.115
        : (ensemble === 'acousticMomentum' ? 0.022 : 0.036);
    const isDownRoll = _chapter === 'exhale';

    // Subtle upright damper pedal breath on intimate piano/Rhodes chord changes
    if (_instruments && cocoon < 0.5 && (ensemble === 'feltChamber' || ensemble === 'goldenStudio')) {
        _instruments.playFoley({
            id: 'pedal',
            time: t,
            amp: clamp(0.018 * level, 0.002, 0.028),
            pan: -0.14,
            lpFreq: 1200,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.7,
                rev: _reverbSend,
                revGain: 0.35,
            },
        });
    }

    midiNotes.forEach((midi, idx) => {
        const orderIdx = isDownRoll ? (midiNotes.length - 1 - idx) : idx;
        const noteTime = t + orderIdx * rollStep + (_rng() - 0.5) * 0.006;
        const panVal = pans[idx % pans.length];
        const vel = clamp(level * voiceContour[idx % voiceContour.length], 0.08, 1.15);

        if (_instruments && ensemble === 'feltChamber') {
            // Rolled Intimate Felt Piano + subtle warm bowed cello cushion on lower/inner voices
            _instruments.playZoneNote({
                bank: 'feltPiano',
                midi,
                time: noteTime,
                dur: Math.min(durSecs, 4.4),
                vel,
                amp: 0.115,
                atk: 0.008,
                rel: 1.45,
                pan: panVal * 0.75,
                lpFreq: 2100 + filterLift * 1800,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.85,
                    body: _bodyPianoSend,
                    bodyGain: 0.62,
                    rev: _reverbSend,
                    revGain: 0.40,
                },
            });
            if (idx === 0 || idx === 2) {
                _instruments.playBowedEnsembleNote({
                    midi,
                    time: t + idx * 0.08,
                    dur: durSecs,
                    vel: vel * 0.68,
                    amp: 0.048,
                    atk: fastFirstBar ? Math.min(1.0, durSecs * 0.18) : Math.min(2.5, durSecs * 0.32),
                    rel: Math.min(3.4, durSecs * 0.35),
                    pan: panVal,
                    filterLift,
                    vibrato: true,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.78,
                        body: _bodyStringSend,
                        bodyGain: 0.42,
                        rev: _reverbSend,
                        revGain: 0.48,
                    },
                });
            }
            return;
        }

        if (_instruments && ensemble === 'chamberStrings') {
            // Lush Bowed Cello & Chamber Strings Ensemble
            _instruments.playBowedEnsembleNote({
                midi: idx === 3 ? midi + 12 : midi,
                time: noteTime,
                dur: durSecs,
                vel: vel * (idx === 3 ? 0.72 : 0.92),
                amp: 0.072,
                atk: fastFirstBar ? Math.min(1.1, durSecs * 0.16) : Math.min(2.8, durSecs * 0.32),
                rel: Math.min(3.6, durSecs * 0.36),
                pan: panVal,
                filterLift,
                vibrato: true,
                destinations: {
                    dry: _farBus || _neuralAmBus || _duckBus,
                    dryGain: 0.85,
                    body: _bodyStringSend,
                    bodyGain: 0.54,
                    rev: _reverbSend,
                    revGain: 0.56,
                },
            });
            return;
        }

        if (_instruments && ensemble === 'acousticMomentum') {
            // Strummed Nylon Guitar Chord + gentle warm string glue underneath
            _instruments.playZoneNote({
                bank: 'nylonGuitar',
                midi,
                time: noteTime,
                dur: Math.min(durSecs, 3.2),
                vel,
                amp: 0.105,
                atk: 0.005,
                rel: 0.95,
                pan: panVal * 0.7,
                lpFreq: 2500 + filterLift * 2000,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyWarmSend,
                    bodyGain: 0.58,
                    rev: _reverbSend,
                    revGain: 0.32,
                    del: _delaySend,
                    delGain: 0.16,
                },
            });
            if (idx === 1 || idx === 3) {
                _instruments.playBowedEnsembleNote({
                    midi,
                    time: t + idx * 0.09,
                    dur: durSecs,
                    vel: vel * 0.56,
                    amp: 0.042,
                    atk: fastFirstBar ? 0.9 : 2.2,
                    rel: 2.8,
                    pan: panVal,
                    filterLift,
                    vibrato: true,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.75,
                        body: _bodyStringSend,
                        bodyGain: 0.38,
                        rev: _reverbSend,
                        revGain: 0.42,
                    },
                });
            }
            return;
        }

        if (_instruments && ensemble === 'goldenStudio') {
            // Rolled Vintage Tine Rhodes + Stereo Tremolo + warm string bed
            _instruments.playRhodesNote({
                midi,
                time: noteTime,
                dur: Math.min(durSecs, 3.8),
                vel,
                amp: 0.072,
                pan: panVal * 0.72,
                tremolo: idx >= 2,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.82,
                    body: _bodyWarmSend,
                    bodyGain: 0.52,
                    rev: _reverbSend,
                    revGain: 0.42,
                    del: _delaySend,
                    delGain: 0.14,
                },
            });
            if (idx === 0 || idx === 2) {
                _instruments.playBowedEnsembleNote({
                    midi,
                    time: t + idx * 0.09,
                    dur: durSecs,
                    vel: vel * 0.62,
                    amp: 0.044,
                    atk: fastFirstBar ? 1.0 : 2.4,
                    rel: 3.0,
                    pan: panVal,
                    filterLift,
                    vibrato: true,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.74,
                        body: _bodyStringSend,
                        bodyGain: 0.38,
                        rev: _reverbSend,
                        revGain: 0.44,
                    },
                });
            }
            return;
        }

        // Ultra-safe analog fallback if instruments engine wasn't built
        const freq = midiToFreq(midi);
        const oTri = ac.createOscillator();
        const oSin = ac.createOscillator();
        const lp = ac.createBiquadFilter();
        const pan = _createStereoPanner(ac, panVal);
        const g = ac.createGain();
        oTri.type = 'triangle';
        oSin.type = 'sine';
        oTri.frequency.setValueAtTime(freq, noteTime);
        oSin.frequency.setValueAtTime(freq, noteTime);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(_nyquistSafe(ac, 620 + filterLift * 880), noteTime);
        const attack = fastFirstBar ? Math.min(1.1, durSecs * 0.16) : Math.min(2.8, durSecs * 0.30);
        const release = Math.min(3.8, durSecs * 0.36);
        const voicePeak = clamp(0.032 * level, 0.0008, 0.062);
        g.gain.setValueAtTime(0.0001, noteTime);
        g.gain.linearRampToValueAtTime(voicePeak, noteTime + attack);
        g.gain.setValueAtTime(voicePeak, noteTime + Math.max(attack + 0.25, durSecs - release));
        g.gain.exponentialRampToValueAtTime(0.0001, noteTime + durSecs + 0.25);
        oTri.connect(lp);
        oSin.connect(lp);
        lp.connect(pan).connect(g);
        g.connect(_neuralAmBus || _duckBus);
        g.connect(_reverbSend);
        _autoDisconnect(oTri, [oTri, oSin, lp, pan, g]);
        oTri.start(noteTime);
        oSin.start(noteTime);
        oTri.stop(noteTime + durSecs + 0.35);
        oSin.stop(noteTime + durSecs + 0.35);
    });

    // True Octave-Up (+12) Bowed Shimmer Halo Voices
    if (_shimmerSend && midiNotes.length >= 3) {
        const shimPitches = [midiNotes[2] + 12, midiNotes[3] + 12];
        shimPitches.forEach((sm, idx) => {
            const osc = ac.createOscillator();
            const pan = _createStereoPanner(ac, idx === 0 ? -0.48 : 0.48);
            const sg = ac.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(midiToFreq(sm), t);
            osc.detune.value = (idx === 0 ? -4 : 4) + (Math.random() - 0.5) * 3.5;
            const sPeak = clamp(0.020 * level * (0.5 + 0.5 * filterLift), 0.0005, 0.048);
            sg.gain.setValueAtTime(0.0001, t);
            sg.gain.linearRampToValueAtTime(sPeak, t + Math.min(2.2, durSecs * 0.35));
            sg.gain.exponentialRampToValueAtTime(0.0001, t + durSecs + 0.2);
            osc.connect(pan).connect(sg).connect(_shimmerSend);
            _autoDisconnect(osc, [osc, pan, sg]);
            osc.start(t);
            osc.stop(t + durSecs + 0.3);
        });
    }
}

/** Vibe-specific acoustic lead motif voice (Felt Piano / Concert Harp / Marimba+Guitar / Vintage Tine Rhodes). */
function _schedMotifVoice(ac, time, freq, vel, panPos, timbre, filterOpen = 0.7, opts = {}) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const midi = _freqToMidiFloat(freq);
    const vNorm = clamp(vel, 0.05, 1.35);
    const softness = clamp(opts && opts.softness != null ? opts.softness : 1.0, 1.0, 4.5);
    const durOverride = (opts && opts.dur > 0) ? opts.dur : null;
    const ampMul = (opts && opts.ampMul != null) ? opts.ampMul : 1.0;

    if (_instruments) {
        if (timbre === 'feltPiano' || timbre === 'prophetPluck') {
            _instruments.playZoneNote({
                bank: 'feltPiano',
                midi,
                time: t,
                dur: durOverride || 1.85,
                vel: vNorm,
                amp: 0.115 * ampMul,
                atk: clamp(0.005 * softness, 0.004, 0.045),
                rel: 0.72,
                pan: panPos,
                lpFreq: (2100 + filterOpen * 2200) / Math.sqrt(softness),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.85,
                    body: _bodyPianoSend,
                    bodyGain: 0.65,
                    rev: _reverbSend,
                    revGain: 0.36,
                    del: _delaySend,
                    delGain: 0.22,
                },
            });
            return;
        }

        if (timbre === 'harp' || timbre === 'feltCelesta') {
            _instruments.playZoneNote({
                bank: 'harp',
                midi,
                time: t,
                dur: durOverride || 2.05,
                vel: vNorm,
                amp: 0.11 * ampMul,
                atk: clamp(0.006 * softness, 0.005, 0.045),
                rel: 0.85,
                pan: panPos,
                lpFreq: (2400 + filterOpen * 2400) / Math.sqrt(softness),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.76,
                    body: _bodyPianoSend,
                    bodyGain: 0.56,
                    rev: _reverbSend,
                    revGain: 0.50,
                    del: _delaySend,
                    delGain: 0.26,
                    shim: _shimmerSend,
                    shimGain: 0.28,
                },
            });
            return;
        }

        if (timbre === 'marimba' || timbre === 'analogArp') {
            const useGuitar = _rng() < 0.42;
            _instruments.playZoneNote({
                bank: useGuitar ? 'nylonGuitar' : 'marimba',
                midi,
                time: t,
                dur: durOverride || (useGuitar ? 1.25 : 0.75),
                vel: vNorm,
                amp: (useGuitar ? 0.11 : 0.115) * ampMul,
                atk: clamp(0.004 * softness, 0.004, 0.040),
                rel: useGuitar ? 0.48 : 0.32,
                pan: panPos,
                lpFreq: (2600 + filterOpen * 2400) / Math.sqrt(softness),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.88,
                    body: _bodyWarmSend,
                    bodyGain: 0.58,
                    rev: _reverbSend,
                    revGain: 0.28,
                    del: _delaySend,
                    delGain: 0.26,
                },
            });
            return;
        }

        if (timbre === 'vintageRhodes') {
            if (_rng() < 0.24) {
                _instruments.playZoneNote({
                    bank: 'nylonGuitar',
                    midi,
                    time: t,
                    dur: durOverride || 1.45,
                    vel: vNorm * 0.92,
                    amp: 0.105 * ampMul,
                    atk: clamp(0.005 * softness, 0.004, 0.045),
                    rel: 0.55,
                    pan: panPos,
                    lpFreq: (2400 + filterOpen * 2000) / Math.sqrt(softness),
                    destinations: {
                        dry: _midBus || _duckBus,
                        dryGain: 0.84,
                        body: _bodyWarmSend,
                        bodyGain: 0.56,
                        rev: _reverbSend,
                        revGain: 0.36,
                        del: _delaySend,
                        delGain: 0.24,
                    },
                });
            } else {
                _instruments.playRhodesNote({
                    freq,
                    time: t,
                    dur: durOverride || 1.45,
                    vel: vNorm,
                    amp: 0.105 * ampMul,
                    softness,
                    pan: panPos,
                    tremolo: false,
                    destinations: {
                        dry: _midBus || _duckBus,
                        dryGain: 0.86,
                        body: _bodyWarmSend,
                        bodyGain: 0.52,
                        rev: _reverbSend,
                        revGain: 0.38,
                        del: _delaySend,
                        delGain: 0.24,
                    },
                });
            }
            return;
        }
    }

    // Fallback pure synthesis if called on fallback FX context
    const pan = _createStereoPanner(ac, panPos);
    const g = ac.createGain();
    const car = ac.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(freq, t);
    const peak = clamp(0.075 * vNorm * ampMul, 0.0006, 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + clamp(0.008 * softness, 0.005, 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, t + (durOverride || 1.1));
    car.connect(pan).connect(g);
    g.connect(_duckBus);
    g.connect(_reverbSend);
    _autoDisconnect(car, [car, pan, g]);
    car.start(t);
    car.stop(t + (durOverride || 1.1) + 0.05);
}

/** Left-Hand Broken-Chord Ostinato Voice (cradles the 4-voice voice-led inner harmony). */
function _schedOstinatoVoice(ac, time, midi, dur, vel, panPos, vibe, filterOpen = 0.7, softness = 1.0) {
    if (!_instruments) return;
    const t = Math.max(ac.currentTime + 0.004, time);
    const vNorm = clamp(vel, 0.05, 1.0);
    const soft = clamp(softness, 1.0, 4.5);

    if (vibe.id === 'solstice') {
        _instruments.playRhodesNote({
            midi,
            time: t,
            dur: clamp(dur, 0.35, 2.2),
            vel: vNorm,
            amp: 0.050,
            softness: soft,
            pan: panPos,
            tremolo: false,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.80,
                body: _bodyWarmSend,
                bodyGain: 0.44,
                rev: _reverbSend,
                revGain: 0.34,
            },
        });
        return;
    }

    const bank = vibe.id === 'aether'
        ? 'harp'
        : (vibe.id === 'kinetic' ? 'marimba' : 'feltPiano');
    _instruments.playZoneNote({
        bank,
        midi,
        time: t,
        dur: clamp(dur, 0.35, 2.2),
        vel: vNorm,
        amp: bank === 'marimba' ? 0.054 : 0.058,
        atk: clamp(0.007 * soft, 0.005, 0.05),
        rel: 0.55,
        pan: panPos,
        lpFreq: (1750 + filterOpen * 1650) / Math.sqrt(soft),
        destinations: {
            dry: _midBus || _duckBus,
            dryGain: 0.82,
            body: bank === 'marimba' ? _bodyWarmSend : _bodyPianoSend,
            bodyGain: 0.50,
            rev: _reverbSend,
            revGain: 0.36,
            del: _delaySend,
            delGain: 0.14,
        },
    });
}

/** Lyrical Call-and-Response Counter-Voice (Solo Legato Cello / Nylon Guitar singing inside melody rests). */
function _scheduleCounterPhrase(ac, time, stepSecs, ensemble, filterOpen, level, isCadenceEcho = false) {
    if (!_instruments || !_voicingMidi || _voicingMidi.length < 3) return;
    const octBoost = ensemble === 'chamberStrings' ? 12 : 0;

    if (isCadenceEcho) {
        const sighPc = (_activeChord && _activeChord.pcs && _activeChord.pcs[0] != null) ? _activeChord.pcs[0] : 0;
        let sighMidi = _rootMidi() + sighPc;
        while (sighMidi < 48) sighMidi += 12;
        while (sighMidi > 62) sighMidi -= 12;
        sighMidi += octBoost;
        const tEcho = time + stepSecs * 1.5 + (_rng() - 0.5) * 0.008;
        if (ensemble === 'feltChamber' || ensemble === 'chamberStrings') {
            _instruments.playZoneNote({
                bank: 'celloBowed',
                midi: sighMidi,
                fromMidi: _lastSoloMidi != null ? _lastSoloMidi : sighMidi + 2,
                glideSecs: 0.075,
                time: tEcho,
                dur: stepSecs * 5.4,
                vel: level * 0.78,
                amp: 0.074,
                atk: 0.22,
                rel: 0.95,
                pan: 0.26,
                lpFreq: 1250 + filterOpen * 1100,
                loop: true,
                delayedVibrato: true,
                destinations: {
                    dry: _farBus || _neuralAmBus || _duckBus,
                    dryGain: 0.72,
                    body: _bodyStringSend,
                    bodyGain: 0.56,
                    rev: _reverbSend,
                    revGain: 0.52,
                },
            });
            _lastSoloMidi = sighMidi;
        } else {
            _instruments.playZoneNote({
                bank: 'nylonGuitar',
                midi: sighMidi + 12,
                time: tEcho,
                dur: 1.8,
                vel: level * 0.72,
                amp: 0.068,
                atk: 0.010,
                rel: 0.85,
                pan: 0.28,
                lpFreq: 1950 + filterOpen * 1300,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.76,
                    body: _bodyWarmSend,
                    bodyGain: 0.54,
                    rev: _reverbSend,
                    revGain: 0.48,
                    del: _delaySend,
                    delGain: 0.24,
                },
            });
        }
        return;
    }

    const pA = _voicingMidi[1] + octBoost;
    const pB = _voicingMidi[2] + octBoost;
    const tA = time + stepSecs * 1.5 + (_rng() - 0.5) * 0.008;
    const tB = time + stepSecs * 5.0 + (_rng() - 0.5) * 0.008;

    if (ensemble === 'feltChamber' || ensemble === 'chamberStrings') {
        const fromA = _lastSoloMidi != null ? _lastSoloMidi : pA - 2;
        _instruments.playZoneNote({
            bank: 'celloBowed',
            midi: pA,
            fromMidi: fromA,
            glideSecs: 0.072,
            time: tA,
            dur: stepSecs * 3.8,
            vel: level,
            amp: 0.088,
            atk: 0.18,
            rel: 0.65,
            pan: -0.26,
            lpFreq: 1350 + filterOpen * 1250,
            loop: true,
            delayedVibrato: true,
            destinations: {
                dry: _farBus || _neuralAmBus || _duckBus,
                dryGain: 0.72,
                body: _bodyStringSend,
                bodyGain: 0.62,
                rev: _reverbSend,
                revGain: 0.48,
            },
        });
        _instruments.playZoneNote({
            bank: 'celloBowed',
            midi: pB,
            fromMidi: pA,
            glideSecs: 0.078,
            time: tB,
            dur: stepSecs * 4.5,
            vel: level * 0.92,
            amp: 0.082,
            atk: 0.16,
            rel: 0.85,
            pan: 0.22,
            lpFreq: 1350 + filterOpen * 1250,
            loop: true,
            delayedVibrato: true,
            destinations: {
                dry: _farBus || _neuralAmBus || _duckBus,
                dryGain: 0.72,
                body: _bodyStringSend,
                bodyGain: 0.62,
                rev: _reverbSend,
                revGain: 0.52,
            },
        });
        _lastSoloMidi = pB;
    } else {
        const bank = 'nylonGuitar';
        _instruments.playZoneNote({
            bank,
            midi: pA + 12,
            time: tA,
            dur: 1.5,
            vel: level * 0.85,
            amp: 0.078,
            atk: 0.008,
            rel: 0.65,
            pan: -0.32,
            lpFreq: 2100 + filterOpen * 1400,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.78,
                body: _bodyWarmSend,
                bodyGain: 0.58,
                rev: _reverbSend,
                revGain: 0.42,
                del: _delaySend,
                delGain: 0.24,
            },
        });
        _instruments.playZoneNote({
            bank,
            midi: pB + 12,
            time: tB,
            dur: 1.7,
            vel: level * 0.78,
            amp: 0.072,
            atk: 0.008,
            rel: 0.75,
            pan: 0.34,
            lpFreq: 2100 + filterOpen * 1400,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.78,
                body: _bodyWarmSend,
                bodyGain: 0.58,
                rev: _reverbSend,
                revGain: 0.46,
                del: _delaySend,
                delGain: 0.28,
            },
        });
    }
}

/** Acoustic Wood Clave / Cajon micro-percussion (laid-back human pocket). */
function _schedMicroRim(ac, time, vel, panPos, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    if (_instruments) {
        const useCajon = ensemble === 'goldenStudio' || (ensemble === 'feltChamber' && _rng() < 0.45);
        _instruments.playFoley({
            id: useCajon ? 'cajon' : 'rim',
            time: t,
            amp: clamp((useCajon ? 0.068 : 0.052) * vel, 0.001, 0.11),
            pan: panPos,
            lpFreq: useCajon ? 2800 : 4200,
            pitchJitter: 0.05,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.88,
                del: _delaySend,
                delGain: 0.24,
                rev: _reverbSend,
                revGain: 0.22,
            },
        });
        return;
    }

    const osc = ac.createOscillator();
    const bp = ac.createBiquadFilter();
    const pan = _createStereoPanner(ac, panPos);
    const g = ac.createGain();
    const base = 920 + _rng() * 480;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.58, t + 0.028);
    bp.type = 'bandpass';
    bp.frequency.value = base * 1.1;
    bp.Q.value = 2.6;
    const peak = clamp(0.052 * vel, 0.0004, 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
    osc.connect(bp).connect(pan).connect(g);
    g.connect(_duckBus);
    _autoDisconnect(osc, [osc, bp, pan, g]);
    osc.start(t);
    osc.stop(t + 0.045);
}

/** Real Organic Acoustic Shaker / Brushed Cabasa (zero harsh 3kHz synth hiss). */
function _schedVelvetShaker(ac, time, vel, panPos, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    if (_instruments) {
        const useBrush = ensemble === 'goldenStudio' || ensemble === 'chamberStrings' || _rng() < 0.40;
        _instruments.playFoley({
            id: useBrush ? 'brush' : 'shaker',
            time: t,
            amp: clamp((useBrush ? 0.034 : 0.030) * vel, 0.001, 0.065),
            pan: panPos,
            hpFreq: 1800,
            lpFreq: 5600,
            pitchJitter: 0.06,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.85,
                rev: _reverbSend,
                revGain: 0.16,
            },
        });
        return;
    }

    if (!_crispNoiseBuffer) return;
    const src = ac.createBufferSource();
    src.buffer = _crispNoiseBuffer;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5400 + _rng() * 1100;
    bp.Q.value = 1.1;
    const pan = _createStereoPanner(ac, panPos);
    const g = ac.createGain();
    const peak = clamp(0.014 * vel, 0.0002, 0.026);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);
    src.connect(bp).connect(pan).connect(g);
    g.connect(_duckBus);
    _autoDisconnect(src, [src, bp, pan, g]);
    src.start(t, _rng() * 0.25, 0.05);
}

/** 2-Bar Warm Velvet Ocean Swell right into a clean chapter drop (zero harsh hiss). */
function _schedBreathSwell(ac, time, durSecs, level = 1.0) {
    if (!_velvetBrownBuffer) return;
    const t = Math.max(ac.currentTime + 0.004, time);
    const src = ac.createBufferSource();
    src.buffer = _velvetBrownBuffer;
    src.loop = true;

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.85;
    lp.frequency.setValueAtTime(180, t);
    lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, 980), t + durSecs);

    const g = ac.createGain();
    const peak = clamp(0.085 * level, 0.001, 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + durSecs * 0.92);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durSecs + 0.12);

    src.connect(lp).connect(g);
    g.connect(_reverbSend);
    g.connect(_duckBus);
    _autoDisconnect(src, [src, lp, g]);
    src.start(t, _rng() * 14.0, durSecs + 0.16);
}

// ── Sample-Accurate Generative Arrangement Sequencer ────────────────────────
function _scheduleStep(stepIndex, time) {
    const v = _lastVitals || _readVitalsSafe();
    if (v.flatlined) return;

    const vibe = _vibe();
    const ensemble = vibe.ensemble || 'feltChamber';
    const step = stepIndex % 16;
    const bar = Math.floor(stepIndex / 16);
    const inVoid = _isVoidActive();
    const studyCtx = _readStudyContext();
    const inFlowPlateau = studyCtx.solving && !_pactPreviewActive;
    const tide = _macroTide();
    const stepSecs = _stepSecs();

    // Bar boundary housekeeping: arrangement chapters, harmonic arcs, phrase contour, risers
    const barInPhrase = bar % 4;
    _phraseRole = barInPhrase < 2 ? 'antecedent' : 'consequent';

    if (step === 0) {
        _barCount = bar;
        if (inFlowPlateau) {
            if (bar >= _plateauNextModBar) {
                if (!_isCustomBedActive()) {
                    const dir = _rng() < 0.72 ? 1 : -1;
                    _cofIndex = (_cofIndex + dir + COF_ROOT_MIDI.length) % COF_ROOT_MIDI.length;
                }
                _plateauNextModBar = bar + 96 + Math.floor(_rng() * 48);
                _mutateMotifCell();
            }
        } else {
            if (bar >= _chapterEndBar) {
                _advanceChapter(bar);
            }
            if ((_chapter === 'exhale' || _chapter === 'ignition') && bar === _chapterEndBar - 2 && _swellFiredForBar !== bar) {
                _swellFiredForBar = bar;
                _schedBreathSwell(_ac, time, 32 * stepSecs, inVoid ? 1.0 : 0.45);
            }
        }
        if (bar > 0 && bar % 4 === 0) {
            _phrasesCompleted += 1;
            _mutateMotifCell();
        }
        // Advance curated 8-chord OST harmonic arc every 2 bars (4 bars for Aether / Exhale)
        if (bar >= _nextPadBar) {
            const isFirst = (bar === 0);
            const holdBars = (vibe.id === 'aether' || _chapter === 'exhale') ? 4 : 2;
            _nextPadBar = bar + holdBars;
            _nextChordBar = _nextPadBar;
            if (!isFirst) _advanceArcChord();
            else _voicingMidi = _voiceLeadChord((_activeChord || vibe.chords[0]).pcs, _rootMidi(), _voicingMidi);
            const chap = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
            const padLift = inFlowPlateau ? (0.70 - studyCtx.cocoon * 0.16 + studyCtx.bloom * 0.25) : chap.filter * (0.7 + 0.3 * tide);
            const padLv = vibe.padLevel * 5.2 * (holdBars === 2 ? 0.68 : 0.92) * (inFlowPlateau ? 0.94 : chap.pad) * (0.84 + 0.20 * tide) * (inVoid ? 1.0 : 0.90);
            _schedEnsembleChord(_ac, time, _voicingMidi, holdBars * 16 * stepSecs * 1.06, padLv, padLift, isFirst, ensemble, studyCtx.cocoon);
        }
    }

    const chap = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
    const cp = _computeCocoonProfile(studyCtx.cocoon);

    // Live Pact Preview or Solving-Mode Flow Plateau + Deep-Think Auto-Cocoon scaling
    let subScale = inFlowPlateau ? 0.88 : chap.sub;
    let bassScale = inFlowPlateau ? (0.84 - studyCtx.cocoon * 0.16) : chap.bass;
    let motifScale = inFlowPlateau ? (0.58 - studyCtx.cocoon * 0.34 + studyCtx.bloom * 0.35) : chap.motif;
    let percScale = inFlowPlateau ? (0.24 - studyCtx.cocoon * 0.20) : chap.perc;
    let filterOpen = inFlowPlateau
        ? clamp(0.66 - studyCtx.cocoon * 0.22 + studyCtx.bloom * 0.28, 0.32, 1.0)
        : chap.filter * (0.65 + 0.35 * tide);

    if (_pactPreviewActive) {
        const pv = clamp(_pactPreviewValue, 0, 100);
        if (pv <= 30) {
            subScale = 0.14; bassScale = 0.20; motifScale = 0.38; percScale = 0.05; filterOpen = 0.32;
        } else if (pv <= 62) {
            subScale = 0.72; bassScale = 0.72; motifScale = 0.68; percScale = 0.45; filterOpen = 0.64;
        } else if (pv <= 97) {
            subScale = 1.04; bassScale = 1.02; motifScale = 1.05; percScale = 0.90; filterOpen = 0.92;
        } else {
            subScale = 1.26; bassScale = 1.22; motifScale = 1.18; percScale = 1.22; filterOpen = 1.12;
        }
    }

    const studyMotifTrim = (inVoid || inFlowPlateau) ? 1.0 : 0.62;
    const studyPercTrim = (inVoid || inFlowPlateau) ? 1.0 : 0.38;
    const studySubTrim = (inVoid || inFlowPlateau) ? 1.0 : 0.84;

    // Singing Call-and-Response Counter-Voice inside Antecedent Question Rest (Bar 1) & Cadence Echo (Bar 3)
    if (step === 8 && (barInPhrase === 1 || barInPhrase === 3) && _chapter !== 'exhale' && studyCtx.cocoon < 0.55 && !_recapDuckActive) {
        const isEcho = barInPhrase === 3;
        const cLv = clamp((1 - studyCtx.cocoon * 1.45) * (inVoid ? 0.84 : 0.66) * (0.75 + 0.25 * tide), 0.15, 0.95);
        _scheduleCounterPhrase(_ac, time, stepSecs, ensemble, filterOpen, cLv, isEcho);
    }

    // 1. Felt-Mallet Sub-Thump + Muted Acoustic Kick + Sidechain Breathing
    const subGrid = SUB_GRIDS[vibe.subStyle] || SUB_GRIDS.steady;
    let subVel = subGrid[step];
    if (subVel === 0 && (step === 10 || step === 14) && chap.sub > 0.8 && _rng() < 0.20) {
        subVel = 0.32;
    }
    if (subVel > 0 && subScale > 0.06) {
        const thumpScale = (vibe.subLevel / 0.30) * subScale * studySubTrim;
        const duckAmt = (inVoid ? 0.20 : 0.13) * clamp(subScale, 0.2, 1.2);
        const kickHuman = (_rng() - 0.5) * 0.003;
        _schedSubThump(_ac, time + kickHuman, subVel, duckAmt, thumpScale);
    }

    // 2. Acoustic Cello Pizzicato + Warm Sub-Bass (anchored to active OST chord bass / fifth)
    const bassGrid = BASS_GRIDS[vibe.bassStyle] || BASS_GRIDS.rolling;
    const bassVel = bassGrid[step];
    if (bassVel > 0 && bassScale > 0.12) {
        const chord = _activeChord || vibe.chords[_chordIdx % vibe.chords.length];
        const useFifth = (step === 6 || step === 14) && _rng() < 0.45;
        const rootBassPc = chord.bassPc != null ? chord.bassPc : chord.pcs[0];
        const fifthPc = chord.pcs[1] != null ? chord.pcs[1] : chord.pcs[0];
        const bassPc = useFifth ? fifthPc : rootBassPc;
        let bMidi = _rootMidi() + bassPc;
        while (bMidi > 46) bMidi -= 12;
        while (bMidi < 31) bMidi += 12;
        const bDur = vibe.bassStyle === 'dronePulse' ? stepSecs * 4.5 : (step % 4 === 0 ? stepSecs * 2.1 : stepSecs * 1.4);
        const bLevel = (vibe.bassLevel / 0.16) * bassVel * bassScale * (inVoid ? 1.0 : 0.82) * (0.90 + _rng() * 0.18);
        const bassHuman = (_rng() - 0.5) * 0.005;
        _schedRollingBass(_ac, time + bassHuman, bMidi, bDur, bLevel, filterOpen, ensemble);
    }

    // 3. OST Composer Brain (Even 8th-note steps: Left-Hand Broken-Chord Ostinato + Right-Hand Antecedent/Consequent Melody)
    if (step % 2 === 0) {
        const eighth = step >> 1;
        const phraseProgress = (barInPhrase * 8 + eighth) / 32;
        const velArc = _computePhraseVelocityArc(phraseProgress, _phraseRole);
        const rubatoJitter = (_rng() - 0.5) * 0.018;
        const cadenceLean = phraseProgress > 0.82 ? 0.003 : 0;
        const rubatoSecs = clamp(rubatoJitter + cadenceLean, -0.011, 0.011);
        const noteTime = Math.max(_ac.currentTime + 0.005, time + rubatoSecs);
        const chord = _activeChord || vibe.chords[_chordIdx % vibe.chords.length];

        // 3a. Left-Hand Broken-Chord Ostinato (thins smoothly in Deep-Think Cocoon so the bed leads)
        const ostPatterns = vibe.ostinatoPatterns;
        if (Array.isArray(ostPatterns) && ostPatterns.length && motifScale > 0.12) {
            const pat = ostPatterns[_ostinatoIdx % ostPatterns.length];
            const slot = pat[eighth];
            const keepOst = eighth === 0 || eighth === 4 || _rng() < cp.ostinatoDensity;
            if (slot >= 0 && keepOst && _voicingMidi && _voicingMidi.length >= 4) {
                const bassPc = chord.bassPc != null ? chord.bassPc : 0;
                let ostMidi = eighth === 0 ? (_rootMidi() + bassPc + 12) : _voicingMidi[slot % 4];
                while (ostMidi < 48) ostMidi += 12;
                while (ostMidi > 74) ostMidi -= 12;
                const ostAmp = clamp((eighth === 0 ? 0.84 : 0.64) * velArc * (vibe.motifLevel / 0.115) * clamp(0.45 + 0.55 * chap.pad, 0.4, 1.05) * (inVoid ? 1.0 : 0.78), 0.18, 0.96);
                _schedOstinatoVoice(_ac, noteTime, ostMidi, stepSecs * 5.2, ostAmp, (slot - 1.5) * 0.22, vibe, filterOpen, cp.softness);
            }
        }

        // 3b. Right-Hand Lyrical Melody (Question -> Rest -> Answer -> Rest)
        const tpl = MELODY_TEMPLATES[_melTemplateIdx % MELODY_TEMPLATES.length];
        const melIntent = tpl[barInPhrase] ? tpl[barInPhrase][eighth] : null;
        if (melIntent && motifScale > 0.14) {
            const melPlayProb = _chapter === 'exhale' ? 0.72 : 0.94;
            if (_rng() < melPlayProb) {
                const mMidi = _chooseMelodicMidi(vibe, chord, melIntent, _voicingMidi);
                _lastMelMidi = mMidi;
                const isCadence = melIntent === 'openEnd' || melIntent === 'cadence';
                const melDur = isCadence ? stepSecs * 9.2 : stepSecs * 5.0;
                const melVel = (melIntent === 'apex' ? 0.90 : 0.76) * velArc * (vibe.motifLevel / 0.115) * clamp(motifScale, 0.28, 1.12) * studyMotifTrim;
                const melPan = ((barInPhrase + eighth) % 2 === 0 ? 0.18 : 0.28) * (_phraseRole === 'antecedent' ? 1 : -0.75);
                _schedMotifVoice(_ac, noteTime + 0.004, midiToFreq(mMidi), melVel, melPan, vibe.leadTimbre, filterOpen, {
                    dur: melDur,
                    softness: cp.softness,
                    ampMul: 0.86,
                });
            }
        } else if (_chapter === 'peak' && studyCtx.cocoon < 0.25 && motifScale > 0.45 && _motifCell && _motifCell.length > 0) {
            // Subtle high-register motif sparkle during Peak chapters when melody rests
            const note = _motifCell[stepIndex % _motifCell.length];
            if (note && _rng() < 0.34) {
                const mMidi = _resolveMotifMidi(note.deg, note.oct, step % 4 === 0);
                const mVel = note.vel * (vibe.motifLevel / 0.115) * motifScale * studyMotifTrim * 0.72;
                _schedMotifVoice(_ac, noteTime, midiToFreq(mMidi), mVel, note.pan, vibe.leadTimbre, filterOpen, {
                    softness: cp.softness * 1.15,
                    ampMul: 0.48,
                });
            }
        }
    }

    // 4. Organic Acoustic Micro-Percussion Groove (Laid-back Clave/Cajon + Brushed Shaker)
    if (percScale > 0.12 && vibe.percLevel > 0.005) {
        const shVel = SHAKER_GRID[step];
        if (shVel > 0 && _rng() < 0.86) {
            const sv = shVel * (vibe.percLevel / 0.030) * percScale * studyPercTrim * (0.85 + _rng() * 0.28);
            if (sv > 0.08) {
                const shHuman = (_rng() - 0.5) * 0.006;
                _schedVelvetShaker(_ac, time + shHuman, sv, (step % 2 === 0) ? -0.26 : 0.26, ensemble);
            }
        }
        const rimVel = RIM_GRID[step];
        if (rimVel > 0 && ensemble !== 'chamberStrings' && _rng() < 0.68) {
            const rv = rimVel * (vibe.percLevel / 0.030) * percScale * studyPercTrim * (0.84 + _rng() * 0.28);
            if (rv > 0.12) {
                const rimLaidBack = 0.004 + _rng() * 0.007;
                _schedMicroRim(_ac, time + rimLaidBack, rv, (step === 6) ? -0.45 : 0.45, ensemble);
            }
        }
    }
}

function _schedulerTick() {
    if (!_running || !_enabled || !_ac || _ac.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) {
        _nextStepTime = _ac.currentTime + 0.05;
        return;
    }
    // Snap cleanly forward if JS timers were throttled by iOS inactivity (never schedule stacked past hits)
    if (_nextStepTime < _ac.currentTime - 0.04) {
        _nextStepTime = _ac.currentTime + 0.02;
    }
    const stepSecs = _stepSecs();
    let scheduled = 0;
    while (_nextStepTime < _ac.currentTime + SCHEDULE_AHEAD_SECS && scheduled < 2) {
        const swing = (_stepCounter % 2 === 1) ? stepSecs * 0.04 : 0;
        _scheduleStep(_stepCounter, Math.max(_ac.currentTime + 0.008, _nextStepTime + swing));
        _nextStepTime += stepSecs;
        _stepCounter += 1;
        scheduled += 1;
    }
}

// ── Context, Reservoir & Pact Preview Modulation ────────────────────────────
function _applyHealthModulation() {
    if (!_ac || !_masterGain || !_toneFilter) return;
    const v = _readVitalsSafe();
    _lastVitals = v;
    const now = _ac.currentTime;
    const hidden = typeof document !== 'undefined' && document.hidden;

    if (!_enabled || hidden) {
        _rampParam('master', _masterGain.gain, 0.0001, now, 0.12, 0.0001);
        _syncIosKeepalive(false);
        return;
    }

    if (v.flatlined) {
        _rampParam('master', _masterGain.gain, 0.26, now, 0.25, 0.005);
        _rampParam('tone', _toneFilter.frequency, _nyquistSafe(_ac, 320), now, 0.3, 12);
        if (_atmosGain) _rampParam('atmos', _atmosGain.gain, 0.02, now, 0.3, 0.003);
        if (_flatlineGain) _rampParam('flatline', _flatlineGain.gain, 0.032, now, 0.35, 0.002);
        return;
    }

    if (_flatlineGain) _rampParam('flatline', _flatlineGain.gain, 0.0001, now, 0.15, 0.0005);

    const vibe = _vibe();
    const inVoid = _isVoidActive();
    const studyCtx = _readStudyContext();
    const tide = _macroTide();
    const chap = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
    const cp = _computeCocoonProfile(studyCtx.cocoon);
    const hasCustomBed = _isCustomBedActive();

    let targetVol = inVoid ? 0.46 : (v.frozen ? 0.34 : 0.36);
    let targetCutoff = inVoid
        ? (3600 + chap.filter * 2200)
        : (2550 - studyCtx.cocoon * 500 + studyCtx.bloom * 1000);
    let atmosTarget = vibe.atmosLevel * (inVoid ? (0.88 + 0.16 * tide) : (0.92 + studyCtx.cocoon * 0.18));
    if (hasCustomBed) atmosTarget *= 0.42;
    let atmosCut = vibe.atmosCutoff * (inVoid ? (0.92 + 0.16 * tide) : (0.88 - studyCtx.cocoon * 0.08));

    // Subliminal Neural AM depth (7-12.5% -> gentle phase-locking, zero headphone flutter fatigue)
    const amDepth = clamp(
        vibe.neuralAmDepth + (studyCtx.solving ? 0.025 : 0) + studyCtx.cocoon * 0.02,
        0.05,
        0.13
    );

    if (_pactPreviewActive) {
        const pv = clamp(_pactPreviewValue, 0, 100);
        const norm = pv / 100;
        targetVol = 0.32 + norm * 0.24;
        targetCutoff = pv <= 30 ? 1500 : (pv <= 62 ? 3200 : (pv <= 97 ? 5200 : 6800));
        atmosTarget = vibe.atmosLevel * (0.78 + norm * 0.28) * (hasCustomBed ? 0.42 : 1.0);
        atmosCut = vibe.atmosCutoff * (0.85 + norm * 0.32);
    }

    // During Mario Recap, soften the Flow horizon like a warm velvet curtain so Mario's iconic
    // NES jingles sit crystal-clear on top with zero key clash (and never touch Mario's sound).
    if (_recapDuckActive) {
        targetCutoff = Math.min(targetCutoff, 980);
    }

    _rampParam('master', _masterGain.gain, targetVol, now, 0.24, 0.006);
    _rampParam('tone', _toneFilter.frequency, _nyquistSafe(_ac, targetCutoff), now, 0.26, 25);
    if (_atmosGain) _rampParam('atmos', _atmosGain.gain, atmosTarget, now, 0.32, 0.004);
    if (_atmosLpA) _rampParam('atmosLpA', _atmosLpA.frequency, _nyquistSafe(_ac, atmosCut), now, 0.35, 10);
    if (_atmosLpB) _rampParam('atmosLpB', _atmosLpB.frequency, _nyquistSafe(_ac, atmosCut * 1.18), now, 0.35, 10);
    if (_farBedMixGain) {
        const bedTarget = hasCustomBed ? clamp(_farBedBalance * 0.88 * cp.bedLift, 0.0001, 1.2) : 0.0001;
        _rampParam('farBedMix', _farBedMixGain.gain, bedTarget, now, 0.24, 0.003);
    }
    if (_neuralAmBus) _rampParam('amBus', _neuralAmBus.gain, 1.0 - amDepth * 0.5, now, 0.35, 0.003);
    if (_neuralAmDepthGain) _rampParam('amDepth', _neuralAmDepthGain.gain, amDepth * 0.5, now, 0.35, 0.003);
    if (_neuralAmOsc) _rampParam('amHz', _neuralAmOsc.frequency, vibe.neuralAmHz, now, 0.4, 0.05);

    if (_spatial3d && _running) {
        _spatialAzimuth = (_spatialAzimuth + 0.24) % (Math.PI * 2);
        const posBL = _spatialOrbitCoords(_spatialAzimuth - Math.PI * 0.42, 2.5, 0.32 + Math.sin(_spatialAzimuth) * 0.20);
        const posBR = _spatialOrbitCoords(_spatialAzimuth + Math.PI * 0.42, 2.5, 0.32 - Math.sin(_spatialAzimuth) * 0.20);
        const posRL = _spatialOrbitCoords(_spatialAzimuth - Math.PI * 0.36, 2.2, 0.22);
        const posRR = _spatialOrbitCoords(_spatialAzimuth + Math.PI * 0.36, 2.2, 0.22);
        _setPannerPos(_farBedPanL, posBL.x, posBL.y, posBL.z, now, true);
        _setPannerPos(_farBedPanR, posBR.x, posBR.y, posBR.z, now, true);
        _setPannerPos(_roomPanL, posRL.x, posRL.y, posRL.z, now, true);
        _setPannerPos(_roomPanR, posRR.x, posRR.y, posRR.z, now, true);
    }
}

function _applySpatial3d() {
    if (!_ac || !_graphBuilt) return;
    const now = _ac.currentTime;
    const sTarget = _spatial3d ? 0.0001 : 1.0;
    const dTarget = _spatial3d ? 0.62 : 0.0001;
    if (_farBedStereoGain) _rampParam('bedStereo', _farBedStereoGain.gain, sTarget, now, 0.16, 0.001);
    if (_farBed3dGain) _rampParam('bed3d', _farBed3dGain.gain, dTarget, now, 0.16, 0.001);
    if (_roomStereoGain) _rampParam('roomStereo', _roomStereoGain.gain, sTarget, now, 0.16, 0.001);
    if (_room3dGain) _rampParam('room3d', _room3dGain.gain, dTarget, now, 0.16, 0.001);
}

// ── Far-Hall Chamber Bed Deck: Dual-Layer Equal-Power Loop & IndexedDB ──────
function _stopFarBedLoops() {
    if (_farBedTimer) {
        clearTimeout(_farBedTimer);
        _farBedTimer = null;
    }
    for (const src of _farBedSources) {
        try { src.stop(); } catch (_) {}
    }
    _farBedSources.clear();
}

function _scheduleFarBedLayer(vibeId, startTime, isFirst) {
    if (!_running || !_enabled || !_ac || _ac.state !== 'running' || !_farBedInput || _vibeId !== vibeId) return;
    const buf = _farBedBuffers[vibeId];
    if (!buf) return;

    const dur = Math.max(0.25, buf.duration);
    const fade = clamp(Math.min(_farBedCrossfade, dur * 0.36), 0.10, Math.max(0.10, dur * 0.42));
    const fadeOutStart = startTime + dur - fade;

    const src = _ac.createBufferSource();
    src.buffer = buf;
    const env = _ac.createGain();

    if (isFirst) {
        env.gain.setValueAtTime(0.0001, startTime);
        env.gain.linearRampToValueAtTime(1.0, startTime + Math.min(0.6, dur * 0.25));
    } else {
        env.gain.setValueAtTime(0.0001, startTime);
        env.gain.setValueCurveAtTime(_equalPowerCurves.fadeIn, startTime, fade);
    }
    env.gain.setValueCurveAtTime(_equalPowerCurves.fadeOut, fadeOutStart, fade);

    src.connect(env).connect(_farBedInput);
    _autoDisconnect(src, [src, env]);
    src.addEventListener('ended', () => { _farBedSources.delete(src); });
    _farBedSources.add(src);

    src.start(startTime, 0);
    src.stop(startTime + dur + 0.05);

    const delayMs = Math.max(80, (fadeOutStart - _ac.currentTime - 0.22) * 1000);
    _farBedTimer = setTimeout(() => {
        _scheduleFarBedLayer(vibeId, fadeOutStart, false);
    }, delayMs);
}

function _startFarBedLoops(vibeId = _vibeId) {
    _stopFarBedLoops();
    if (!_running || !_enabled || !_ac || _ac.state !== 'running' || !_farBedInput) return;
    if (!_farBedBuffers[vibeId]) return;
    _scheduleFarBedLayer(vibeId, _ac.currentTime + 0.04, true);
}

function _idbOpenBeds() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB unavailable'));
            return;
        }
        try {
            const req = indexedDB.open(BED_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(BED_STORE)) {
                    db.createObjectStore(BED_STORE, { keyPath: 'vibe' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
        } catch (err) {
            reject(err);
        }
    });
}

async function _idbPutBed(record) {
    try {
        const db = await _idbOpenBeds();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(BED_STORE, 'readwrite');
            tx.objectStore(BED_STORE).put(record);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
    } catch (_) {}
}

async function _idbGetBed(vibeId) {
    try {
        const db = await _idbOpenBeds();
        const res = await new Promise((resolve, reject) => {
            const tx = db.transaction(BED_STORE, 'readonly');
            const req = tx.objectStore(BED_STORE).get(vibeId);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
        db.close();
        return res;
    } catch (_) {
        return null;
    }
}

async function _idbDeleteBed(vibeId) {
    try {
        const db = await _idbOpenBeds();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(BED_STORE, 'readwrite');
            tx.objectStore(BED_STORE).delete(vibeId);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
    } catch (_) {}
}

async function _idbListBedMeta() {
    try {
        const db = await _idbOpenBeds();
        const rows = await new Promise((resolve, reject) => {
            const tx = db.transaction(BED_STORE, 'readonly');
            const req = tx.objectStore(BED_STORE).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => reject(req.error);
        });
        db.close();
        return rows;
    } catch (_) {
        return [];
    }
}

async function _decodeStoredBedForVibe(vibeId) {
    if (_farBedDecoding[vibeId] || !_ac || _ac.state === 'closed') return false;
    _farBedDecoding[vibeId] = true;
    try {
        const rec = await _idbGetBed(vibeId);
        if (!rec || !rec.bytes || !_ac || _ac.state === 'closed') return false;
        const decoded = await _ac.decodeAudioData(rec.bytes.slice(0));
        _farBedBuffers[vibeId] = decoded;
        _farBedMeta[vibeId] = {
            fileName: rec.fileName || `${vibeId}-bed`,
            duration: decoded.duration,
            channels: decoded.numberOfChannels,
            sampleRate: decoded.sampleRate,
        };
        if (vibeId === _vibeId) {
            _cofIndex = _vibe().bedRootCofIdx;
            _voicingMidi = _voiceLeadChord((_activeChord || _vibe().chords[0]).pcs, _rootMidi(), _voicingMidi);
            _applyHealthModulation();
            if (_running) _startFarBedLoops(vibeId);
            _syncButtonUI();
        }
        return true;
    } catch (_) {
        return false;
    } finally {
        _farBedDecoding[vibeId] = false;
    }
}

async function _hydrateSavedBeds() {
    const rows = await _idbListBedMeta();
    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r.vibe) continue;
        _farBedMeta[r.vibe] = {
            fileName: r.fileName || `${r.vibe}-bed`,
            duration: Number(r.duration) || 0,
            channels: Number(r.channels) || 2,
            sampleRate: Number(r.sampleRate) || 48000,
        };
    }
    _syncButtonUI();
    if (_ac && _graphBuilt && _farBedMeta[_vibeId] && !_farBedBuffers[_vibeId]) {
        _decodeStoredBedForVibe(_vibeId);
    }
}

function _startLoops() {
    if (_running || !_ac) return;
    _running = true;
    _nextStepTime = _ac.currentTime + 0.05;
    _lastWatchTime = _ac.currentTime;
    _stallCount = 0;
    if (_schedulerTimer) clearInterval(_schedulerTimer);
    _schedulerTimer = setInterval(_schedulerTick, LOOKAHEAD_MS);
    if (_modTimer) clearInterval(_modTimer);
    _modTimer = setInterval(_applyHealthModulation, 1000);
    if (_watchdogTimer) clearInterval(_watchdogTimer);
    _watchdogTimer = setInterval(_watchdogTick, 4000);
    _syncIosKeepalive(true);
    _applySpatial3d();
    _applyHealthModulation();
    if (_farBedBuffers[_vibeId]) _startFarBedLoops(_vibeId);
}

function _stopLoops() {
    _running = false;
    _stopFarBedLoops();
    if (_schedulerTimer) { clearInterval(_schedulerTimer); _schedulerTimer = null; }
    if (_modTimer) { clearInterval(_modTimer); _modTimer = null; }
    if (_watchdogTimer) { clearInterval(_watchdogTimer); _watchdogTimer = null; }
    _syncIosKeepalive(false);
}

// ── UI Sync (Void HUD & Settings Vibe Picker) ───────────────────────────────
function _syncButtonUI() {
    if (typeof document === 'undefined') return;
    const vibe = _vibe();

    const btn = document.getElementById('hb-audio-btn');
    if (btn) {
        btn.classList.toggle('is-audio-on', _enabled);
        btn.classList.toggle('is-audio-off', !_enabled);
        btn.setAttribute('aria-pressed', _enabled ? 'true' : 'false');
        btn.title = _enabled ? 'Flow audio on — tap to mute' : 'Flow audio muted — tap to enable';
        const lbl = btn.querySelector('.hb-audio-lbl');
        if (lbl) lbl.textContent = _enabled ? 'AUDIO' : 'MUTED';
    }

    const vibeBtn = document.getElementById('hb-vibe-btn');
    if (vibeBtn) {
        vibeBtn.dataset.vibe = vibe.id;
        vibeBtn.style.setProperty('--hb-vibe-accent', vibe.accent);
        vibeBtn.classList.toggle('is-dimmed', !_enabled);
        vibeBtn.title = `${vibe.name} — ${vibe.subtitle} (tap to switch)`;
        const vLbl = vibeBtn.querySelector('.hb-vibe-lbl');
        if (vLbl) vLbl.textContent = vibe.label;
    }

    const picker = document.getElementById('hb-vibe-picker');
    if (picker && typeof picker.querySelectorAll === 'function') {
        picker.querySelectorAll('[data-hb-vibe]').forEach((chip) => {
            const active = chip.dataset && chip.dataset.hbVibe === vibe.id;
            chip.classList.toggle('active', active);
            chip.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    const desc = document.getElementById('hb-vibe-desc');
    if (desc) desc.textContent = vibe.subtitle;

    const spatialEl = document.getElementById('hb-spatial-3d');
    if (spatialEl) spatialEl.checked = Boolean(_spatial3d);

    const bedStatusEl = document.getElementById('hb-bed-status');
    const bedClearBtn = document.getElementById('hb-bed-clear');
    const bedRangeEl = document.getElementById('hb-bed-level');
    const meta = _farBedMeta[_vibeId];
    if (bedStatusEl) {
        if (_farBedStatusError) {
            bedStatusEl.textContent = _farBedStatusError;
        } else if (meta) {
            const durLabel = meta.duration ? ` (${meta.duration.toFixed(1)}s · key-locked)` : '';
            bedStatusEl.textContent = `Active bed: ${meta.fileName}${durLabel}`;
        } else {
            bedStatusEl.textContent = `Built-in Velvet Hall · Drop an AI bed (.mp3/.wav/.ogg) for ${vibe.name}`;
        }
    }
    if (bedClearBtn) bedClearBtn.hidden = !meta;
    if (bedRangeEl) bedRangeEl.value = String(Math.round(_farBedBalance * 100));
}

// ── Public Lifecycle & Vibe Controls ────────────────────────────────────────
export async function unlockAudio() {
    if (!_enabled) return false;
    _activateIosAudioSession();
    const ac = _ensureContext();
    if (!ac) return false;

    let resumePromise = null;
    if (ac.state !== 'running') {
        try { resumePromise = ac.resume(); } catch (_) {}
        _playSilentPulse(ac);
    }

    _buildGraph();

    if (resumePromise) {
        try { await resumePromise; } catch (_) {}
    }
    if (ac.state === 'running') {
        if (!_running) {
            _startLoops();
            playBootIgnition();
        } else {
            _applyHealthModulation();
        }
        _syncButtonUI();
        return true;
    }
    return false;
}

export function setAudioEnabled(on) {
    _enabled = Boolean(on);
    _savePrefs(_enabled, _vibeId);
    _syncButtonUI();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('hb:audio-change', { detail: { enabled: _enabled, vibe: _vibeId } }));
        }
    } catch (_) {}
    if (_enabled) {
        unlockAudio();
    } else if (_ac && _masterGain) {
        _rampParam('master', _masterGain.gain, 0.0001, _ac.currentTime, 0.08, 0.0001);
        _stopLoops();
    }
    return _enabled;
}

export function toggleAudio() {
    const next = setAudioEnabled(!_enabled);
    if (next) playClick();
    return next;
}

export function isAudioEnabled() {
    return _enabled;
}

export function getVibe() {
    return _vibeId;
}

export function getVibes() {
    return VIBE_ORDER.map((id) => VIBES[id]);
}

export function setVibe(id) {
    const nextId = _normalizeVibeId(id);
    _vibeId = nextId;
    _farBedStatusError = '';
    _savePrefs(_enabled, _vibeId);

    // Seed fresh OST harmonic arc, phrasing template & voice-leading for the newly chosen vibe
    const vibe = _vibe();
    _chordIdx = 0;
    _arcIdx = 0;
    _arcStepIdx = 0;
    _ostinatoIdx = 0;
    _melTemplateIdx = _pickMelodyTemplateForState(vibe);
    _activeChord = (vibe.arcs && vibe.arcs[0] && vibe.arcs[0][0]) || vibe.chords[0];
    _arcStepIdx = 1;
    if (_isCustomBedActive(_vibeId)) {
        _cofIndex = vibe.bedRootCofIdx;
    }
    _motifCell = _seedMotifCell(vibe);
    _voicingMidi = _voiceLeadChord(_activeChord.pcs, _rootMidi(), _voicingMidi);
    _nextPadBar = _barCount; // invite the new vibe's pad cleanly on the very next bar
    _stopFarBedLoops();
    _syncButtonUI();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('hb:vibe-change', { detail: { vibe: _vibeId } }));
        }
    } catch (_) {}

    if (_enabled) {
        if (!_ac || _ac.state !== 'running') {
            unlockAudio();
        } else if (_graphBuilt) {
            const now = _ac.currentTime;
            const step = _stepSecs();
            try {
                if (_atmosGain) _rampParam('atmos', _atmosGain.gain, vibe.atmosLevel, now, 0.35, 0.001);
                if (_atmosLpA) _rampParam('atmosLpA', _atmosLpA.frequency, _nyquistSafe(_ac, vibe.atmosCutoff), now, 0.35, 1);
                if (_atmosLpB) _rampParam('atmosLpB', _atmosLpB.frequency, _nyquistSafe(_ac, vibe.atmosCutoff * 1.18), now, 0.35, 1);
                if (_neuralAmOsc) _rampParam('amHz', _neuralAmOsc.frequency, vibe.neuralAmHz, now, 0.4, 0.01);
                if (_neuralAmBus) _rampParam('amBus', _neuralAmBus.gain, 1.0 - vibe.neuralAmDepth * 0.5, now, 0.35, 0.001);
                if (_neuralAmDepthGain) _rampParam('amDepth', _neuralAmDepthGain.gain, vibe.neuralAmDepth * 0.5, now, 0.35, 0.001);
                if (_reverbWet) _rampParam('revWet', _reverbWet.gain, vibe.reverbWet, now, 0.35, 0.001);
                if (_shimmerWet) _rampParam('shimWet', _shimmerWet.gain, vibe.shimmerLevel, now, 0.35, 0.001);
                if (_delayWet) _rampParam('delWet', _delayWet.gain, vibe.delayWet, now, 0.35, 0.001);
                if (_delayL) _rampParam('delL', _delayL.delayTime, clamp(step * 3, 0.06, 1.45), now, 0.25, 0.001);
                if (_delayR) _rampParam('delR', _delayR.delayTime, clamp(step * 3, 0.06, 1.45), now, 0.25, 0.001);
                if (_tapeDrive) _tapeDrive.curve = _makeTapeCurve(vibe.drive);
            } catch (_) {}
            _applyHealthModulation();
            if (_farBedBuffers[_vibeId]) {
                _startFarBedLoops(_vibeId);
            } else if (_farBedMeta[_vibeId] && !_farBedDecoding[_vibeId]) {
                _decodeStoredBedForVibe(_vibeId);
            }
            // Signature 2-note stereo preview in the new vibe's actual lead timbre
            try {
                _schedMotifVoice(_ac, now + 0.02, _scaleFreq(2, 2), 0.78, -0.35, vibe.leadTimbre, 0.85);
                _schedMotifVoice(_ac, now + 0.11, _scaleFreq(4, 3), 0.72, +0.35, vibe.leadTimbre, 0.92);
            } catch (_) {}
        }
    }
    return _vibeId;
}

export async function loadFarBed(fileOrArrayBuffer, opts = {}) {
    const vibeId = _normalizeVibeId((opts && opts.vibe) || _vibeId);
    _farBedStatusError = '';
    try {
        let ab;
        let fileName = (opts && opts.fileName) || '';
        if (fileOrArrayBuffer && typeof fileOrArrayBuffer.arrayBuffer === 'function') {
            if (!fileName && fileOrArrayBuffer.name) fileName = fileOrArrayBuffer.name;
            ab = await fileOrArrayBuffer.arrayBuffer();
        } else if (fileOrArrayBuffer instanceof ArrayBuffer) {
            ab = fileOrArrayBuffer;
        } else if (fileOrArrayBuffer && ArrayBuffer.isView(fileOrArrayBuffer)) {
            ab = fileOrArrayBuffer.buffer.slice(
                fileOrArrayBuffer.byteOffset,
                fileOrArrayBuffer.byteOffset + fileOrArrayBuffer.byteLength
            );
        } else {
            throw new Error('Unsupported audio input');
        }
        if (!fileName) fileName = `${vibeId}-far-bed`;

        const ac = _buildGraph() || _ensureContext();
        if (!ac || ac.state === 'closed') throw new Error('AudioContext unavailable');
        const decoded = await ac.decodeAudioData(ab.slice(0));

        _farBedBuffers[vibeId] = decoded;
        _farBedMeta[vibeId] = {
            fileName,
            duration: decoded.duration,
            channels: decoded.numberOfChannels,
            sampleRate: decoded.sampleRate,
        };

        if (!opts || opts.persist !== false) {
            await _idbPutBed({
                vibe: vibeId,
                fileName,
                bytes: ab,
                duration: decoded.duration,
                channels: decoded.numberOfChannels,
                sampleRate: decoded.sampleRate,
                updatedAt: Date.now(),
            });
        }

        if (vibeId === _vibeId) {
            _cofIndex = _vibe().bedRootCofIdx;
            _voicingMidi = _voiceLeadChord((_activeChord || _vibe().chords[0]).pcs, _rootMidi(), _voicingMidi);
            _applyHealthModulation();
            if (_running && _enabled && ac.state === 'running') {
                _startFarBedLoops(vibeId);
            }
        }
        _syncButtonUI();
        return {
            vibe: vibeId,
            fileName,
            duration: decoded.duration,
            channels: decoded.numberOfChannels,
            sampleRate: decoded.sampleRate,
        };
    } catch (err) {
        _farBedStatusError = `Could not decode audio: ${err && err.message ? err.message : 'invalid file'}`;
        _syncButtonUI();
        throw err;
    }
}

export async function clearFarBed(vibeId = _vibeId) {
    const vId = _normalizeVibeId(vibeId);
    delete _farBedBuffers[vId];
    delete _farBedMeta[vId];
    _farBedStatusError = '';
    await _idbDeleteBed(vId);
    if (vId === _vibeId) {
        _stopFarBedLoops();
        _applyHealthModulation();
    }
    _syncButtonUI();
    return true;
}

export function setFarBedBalance(norm) {
    _farBedBalance = clamp(Number(norm) || 0, 0, 1);
    _savePrefs();
    _applyHealthModulation();
    _syncButtonUI();
    return _farBedBalance;
}

export function getFarBedStatus() {
    const meta = _farBedMeta[_vibeId] || null;
    return {
        vibe: _vibeId,
        loaded: Boolean(meta),
        active: _isCustomBedActive(),
        fileName: meta ? meta.fileName : null,
        duration: meta ? meta.duration : 0,
        balance: _farBedBalance,
        crossfadeSecs: _farBedCrossfade,
        keyLocked: _isCustomBedActive(),
    };
}

export function setSpatial3d(on) {
    _spatial3d = Boolean(on);
    _savePrefs();
    _applySpatial3d();
    _applyHealthModulation();
    _syncButtonUI();
    return _spatial3d;
}

export function isSpatial3d() {
    return _spatial3d;
}

export function cycleVibe() {
    const idx = VIBE_ORDER.indexOf(_vibeId);
    const next = VIBE_ORDER[(idx + 1) % VIBE_ORDER.length];
    return setVibe(next);
}

// ── Tactile Precision SFX, Unified Studio UI/Solve Engine & Pact Seal ───────

function _ensureFallbackSfxBus(fxAc) {
    if (!fxAc) return null;
    const cached = _fallbackSfxMap ? _fallbackSfxMap.get(fxAc) : fxAc.__jmaxFallbackSfx;
    if (cached) return cached;

    const out = fxAc.createGain();
    out.gain.value = 0.96;

    const hp = fxAc.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 50;

    const warmth = fxAc.createBiquadFilter();
    warmth.type = 'peaking';
    warmth.frequency.value = 118;
    warmth.Q.value = 0.85;
    warmth.gain.value = 1.0;

    const clarity = fxAc.createBiquadFilter();
    clarity.type = 'peaking';
    clarity.frequency.value = 220;
    clarity.Q.value = 0.9;
    clarity.gain.value = -2.2;

    const air = fxAc.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 5600;
    air.gain.value = -1.8;

    const comp = fxAc.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 20;
    comp.ratio.value = 2.5;
    comp.attack.value = 0.008;
    comp.release.value = 0.18;

    out.connect(hp);
    hp.connect(warmth);
    warmth.connect(clarity);
    clarity.connect(air);
    air.connect(comp);
    comp.connect(fxAc.destination);

    // Lightweight 1.15s stereo Mini Velvet Room so SFX stay lush even when Flow music is muted
    let rev = null;
    try {
        const sr = fxAc.sampleRate;
        const secs = 1.15;
        const len = Math.floor(sr * secs);
        const ir = fxAc.createBuffer(2, len, sr);
        for (let c = 0; c < 2; c++) {
            const data = ir.getChannelData(c);
            let lp = 0, hpS = 0;
            for (let i = 0; i < len; i++) {
                const t = i / len;
                const bloom = Math.min(1, (i / sr) / 0.018);
                const env = Math.pow(1 - t, 2.35) * bloom;
                const raw = (Math.random() + Math.random() - 1) * env;
                const damp = (c === 0 ? 0.34 : 0.31) * Math.pow(1 - t, 1.2) + 0.05;
                lp += (raw - lp) * damp;
                hpS += (lp - hpS) * 0.02;
                data[i] = (lp - hpS) * 1.35;
            }
        }
        const conv = fxAc.createConvolver();
        conv.buffer = ir;
        const revSend = fxAc.createGain();
        revSend.gain.value = 0.85;
        const revWet = fxAc.createGain();
        revWet.gain.value = 0.32;
        revSend.connect(conv);
        conv.connect(revWet);
        revWet.connect(clarity);
        rev = revSend;
    } catch (_) { rev = null; }

    const nLen = Math.max(64, Math.floor(fxAc.sampleRate * 0.35));
    const noise = fxAc.createBuffer(1, nLen, fxAc.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < nLen; i++) ch[i] = Math.random() * 2 - 1;

    const bundle = { out, rev, noise };
    if (_fallbackSfxMap) _fallbackSfxMap.set(fxAc, bundle);
    else fxAc.__jmaxFallbackSfx = bundle;
    return bundle;
}

function _resolveSfxCtx(opts = {}) {
    const ignoreFxGate = Boolean(opts && opts.ignoreFxGate);
    let fxVol = 0.7;
    try {
        if (typeof window !== 'undefined' && window.FX) {
            if (!ignoreFxGate && typeof window.FX.wantSound === 'function' && !window.FX.wantSound()) {
                return null;
            }
            if (typeof window.FX.vol === 'function') fxVol = window.FX.vol();
        }
    } catch (_) {}
    if (opts && typeof opts.vol === 'number' && Number.isFinite(opts.vol)) {
        fxVol = clamp(opts.vol, 0, 1);
    }
    if (fxVol <= 0.001) return null;

    if (_enabled) {
        const ac = _buildGraph();
        if (ac && ac.state !== 'closed') {
            if (ac.state !== 'running') {
                try { ac.resume().catch(() => {}); } catch (_) {}
            }
            const mCur = (_masterGain && Number.isFinite(_masterGain.gain.value) && _masterGain.gain.value > 0.08)
                ? _masterGain.gain.value : 0.38;
            const gainScale = clamp((fxVol / 0.7) * (0.44 / clamp(mCur, 0.24, 0.55)), 0, 2.0);
            return {
                ac,
                out: _sfxBus || ac.destination,
                rev: _reverbSend,
                del: _delaySend,
                shim: _shimmerSend,
                noise: _crispNoiseBuffer,
                gainScale,
                isFxFallback: false,
            };
        }
    }
    try {
        if (typeof window !== 'undefined' && window.FX) {
            const fxAc = typeof window.FX.ctx === 'function' ? window.FX.ctx() : null;
            if (fxAc && fxAc.state !== 'closed') {
                if (fxAc.state !== 'running') {
                    try { fxAc.resume().catch(() => {}); } catch (_) {}
                }
                const fb = _ensureFallbackSfxBus(fxAc);
                const gainScale = clamp((fxVol / 0.7) * 0.56, 0, 1.25);
                return {
                    ac: fxAc,
                    out: fb ? fb.out : fxAc.destination,
                    rev: fb ? fb.rev : null,
                    del: null,
                    shim: null,
                    noise: fb ? fb.noise : null,
                    gainScale,
                    isFxFallback: true,
                };
            }
        }
    } catch (_) {}
    return null;
}

function _sfxConnectSends(ctxInfo, srcNode, cleanList, revAmt, delAmt, shimAmt) {
    const { ac, out, rev, del, shim } = ctxInfo;
    srcNode.connect(out);
    if (rev && revAmt > 0.01) {
        const rg = ac.createGain();
        rg.gain.value = clamp(revAmt, 0, 1.0);
        srcNode.connect(rg).connect(rev);
        cleanList.push(rg);
    }
    if (del && delAmt > 0.01) {
        const dg = ac.createGain();
        dg.gain.value = clamp(delAmt, 0, 0.85);
        srcNode.connect(dg).connect(del);
        cleanList.push(dg);
    }
    if (shim && shimAmt > 0.01) {
        const sg = ac.createGain();
        sg.gain.value = clamp(shimAmt, 0, 0.85);
        srcNode.connect(sg).connect(shim);
        cleanList.push(sg);
    }
}

/** Pure fatigue-free tonal voice (sine/triangle only, soft attack, explicit onended disconnect). */
function _sfxTone(ctxInfo, p) {
    const { ac, gainScale } = ctxInfo;
    const t = Math.max(ac.currentTime, p.start != null ? p.start : ac.currentTime);
    const dur = Math.max(0.016, p.dur || 0.12);
    const atk = clamp(p.atk != null ? p.atk : 0.005, 0.003, dur * 0.45);
    const peak = clamp((p.amp != null ? p.amp : 0.10) * gainScale, 0.0002, 0.42);

    const osc = ac.createOscillator();
    osc.type = p.type === 'triangle' ? 'triangle' : 'sine';
    const f1 = Math.max(36, p.freq || 440);
    osc.frequency.setValueAtTime(f1, t);
    if (p.freq2) osc.frequency.exponentialRampToValueAtTime(Math.max(36, p.freq2), t + dur);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const cleanList = [osc, g];
    let chain = osc;
    if (p.lpFreq && p.lpFreq > 0) {
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = clamp(p.lpQ || 0.72, 0.5, 1.4);
        lp.frequency.setValueAtTime(_nyquistSafe(ac, p.lpFreq), t);
        if (p.lpFreq2) lp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, Math.max(80, p.lpFreq2)), t + dur);
        chain.connect(lp);
        chain = lp;
        cleanList.push(lp);
    }
    const pan = _createStereoPanner(ac, p.pan || 0);
    chain.connect(pan);
    pan.connect(g);
    cleanList.push(pan);

    _sfxConnectSends(ctxInfo, g, cleanList, p.revAmt || 0, p.delAmt || 0, p.shimAmt || 0);
    _autoDisconnect(osc, cleanList);
    osc.start(t);
    osc.stop(t + dur + 0.04);
}

/** Luminous warm Rhodes / Celesta harmonic note (pure 1x + soft 2x/3x overtones, zero metallic clang). */
function _sfxRhodes(ctxInfo, p) {
    const { ac, gainScale } = ctxInfo;
    const t = Math.max(ac.currentTime, p.start != null ? p.start : ac.currentTime);
    const dur = Math.max(0.04, p.dur || 0.30);
    const freq = Math.max(80, p.freq || 587.33);
    const peak = clamp((p.amp != null ? p.amp : 0.09) * gainScale, 0.0002, 0.34);

    const o1 = ac.createOscillator();
    const o2 = ac.createOscillator();
    const g1 = ac.createGain();
    const g2 = ac.createGain();
    const sum = ac.createGain();
    const pan = _createStereoPanner(ac, p.pan || 0);

    o1.type = 'sine';
    o2.type = 'sine';
    o1.frequency.setValueAtTime(freq, t);
    o2.frequency.setValueAtTime(freq * 2.0, t);

    const atk = clamp(p.atk != null ? p.atk : 0.006, 0.003, 0.03);
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(peak, t + atk);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const ovAmp = clamp(peak * (p.overtone != null ? p.overtone : 0.24), 0.0001, 0.14);
    const ovDur = Math.max(0.035, dur * 0.44);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(ovAmp, t + atk);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + ovDur);

    o1.connect(g1).connect(sum);
    o2.connect(g2).connect(sum);
    sum.connect(pan);

    const cleanList = [o1, o2, g1, g2, sum, pan];
    _sfxConnectSends(ctxInfo, pan, cleanList, p.revAmt != null ? p.revAmt : 0.38, p.delAmt || 0, p.shimAmt || 0);
    _autoDisconnect(o1, cleanList);
    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.05); o2.stop(t + ovDur + 0.05);
}

/** Silky paper/felt air breath (low-Q warm bandpass, zero piercing hiss). */
function _sfxAir(ctxInfo, p) {
    if (!ctxInfo.noise) return;
    const { ac, gainScale } = ctxInfo;
    const t = Math.max(ac.currentTime, p.start != null ? p.start : ac.currentTime);
    const dur = Math.max(0.012, p.dur || 0.04);
    const peak = clamp((p.amp != null ? p.amp : 0.025) * gainScale, 0.0001, 0.12);

    const src = ac.createBufferSource();
    src.buffer = ctxInfo.noise;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = clamp(p.bpQ || 0.85, 0.5, 1.6);
    bp.frequency.setValueAtTime(_nyquistSafe(ac, p.bpFreq || 1650), t);
    if (p.bpFreq2) bp.frequency.exponentialRampToValueAtTime(_nyquistSafe(ac, Math.max(180, p.bpFreq2)), t + dur);

    const pan = _createStereoPanner(ac, p.pan || 0);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.008, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(bp).connect(pan).connect(g);
    const cleanList = [src, bp, pan, g];
    _sfxConnectSends(ctxInfo, g, cleanList, p.revAmt != null ? p.revAmt : 0.22, 0, 0);
    _autoDisconnect(src, cleanList);
    src.start(t, Math.random() * 0.16, dur + 0.025);
}

/**
 * Unified Studio UI, Gameplay & Timer SFX Engine.
 * Every interaction across the entire app shares the live Circle-of-Fifths scale,
 * Velvet Hall acoustic space, warmth/clarity EQ, and zero-leak cleanup.
 */
export function playUiSfx(name, opts = {}) {
    const ctxInfo = _resolveSfxCtx(opts);
    if (!ctxInfo) return false;
    const now = ctxInfo.ac.currentTime;

    switch (name) {
        case 'click':
            _sfxTone(ctxInfo, { freq: 255, freq2: 108, dur: 0.040, amp: 0.125, atk: 0.003, revAmt: 0.16 });
            _sfxAir(ctxInfo, { dur: 0.014, amp: 0.030, bpFreq: 1850, bpQ: 1.0, revAmt: 0.12 });
            return true;

        case 'soft':
            _sfxTone(ctxInfo, { freq: 225, freq2: 126, dur: 0.048, amp: 0.088, atk: 0.005, revAmt: 0.20 });
            _sfxAir(ctxInfo, { dur: 0.015, amp: 0.018, bpFreq: 1450, bpQ: 0.9, revAmt: 0.14 });
            return true;

        case 'tick':
            _sfxTone(ctxInfo, { freq: 285, freq2: 162, dur: 0.022, amp: 0.068, atk: 0.003, revAmt: 0.12 });
            _sfxTone(ctxInfo, { freq: _scaleFreq(4, 3), dur: 0.032, amp: 0.068, atk: 0.003, revAmt: 0.18 });
            return true;

        case 'hover':
            _sfxTone(ctxInfo, { freq: _scaleFreq(4, 3) * 1.25, dur: 0.022, amp: 0.024, atk: 0.004, revAmt: 0.24 });
            return true;

        case 'blip':
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(2, 3), dur: 0.068, amp: 0.078, overtone: 0.20, revAmt: 0.28 });
            return true;

        case 'select':
            _sfxTone(ctxInfo, { freq: 310, freq2: 175, dur: 0.036, amp: 0.072, atk: 0.003, revAmt: 0.16 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(2, 3), start: now + 0.003, dur: 0.092, amp: 0.076, overtone: 0.22, revAmt: 0.28 });
            return true;

        case 'toggle':
            _sfxTone(ctxInfo, { freq: 240, freq2: 148, dur: 0.028, amp: 0.068, atk: 0.003, revAmt: 0.16 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(4, 3), start: now + 0.022, dur: 0.068, amp: 0.074, overtone: 0.20, revAmt: 0.28 });
            return true;

        case 'tab':
            // Silky luminous harmonic fifth glide + whisper paper turn (replaces sawtooth bandpass fart!)
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(0, 3), start: now, dur: 0.115, amp: 0.068, atk: 0.007, pan: -0.18, overtone: 0.20, revAmt: 0.40 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(4, 3), start: now + 0.034, dur: 0.175, amp: 0.062, atk: 0.008, pan: 0.18, overtone: 0.22, revAmt: 0.44, delAmt: 0.10 });
            _sfxAir(ctxInfo, { start: now, dur: 0.058, amp: 0.020, bpFreq: 1350, bpFreq2: 2050, bpQ: 0.72, revAmt: 0.28 });
            return true;

        case 'modalClose':
            // Calm descending felt hush + soft low-passed air exhale
            _sfxTone(ctxInfo, { freq: _scaleFreq(4, 2), freq2: _scaleFreq(0, 2), dur: 0.125, amp: 0.082, atk: 0.007, revAmt: 0.34 });
            _sfxAir(ctxInfo, { start: now + 0.004, dur: 0.092, amp: 0.022, bpFreq: 920, bpFreq2: 390, bpQ: 0.68, revAmt: 0.26 });
            return true;

        case 'delete':
            // Clean damped warm wood/marimba descending two-note drop (zero buzzy sawtooth!)
            _sfxTone(ctxInfo, { freq: 152, freq2: 74, dur: 0.082, amp: 0.088, atk: 0.005, revAmt: 0.18 });
            _sfxTone(ctxInfo, { type: 'triangle', freq: _scaleFreq(2, 2), freq2: _scaleFreq(2, 2) * 0.94, start: now, dur: 0.11, amp: 0.086, atk: 0.006, lpFreq: 560, lpFreq2: 280, pan: 0.12, revAmt: 0.24 });
            _sfxTone(ctxInfo, { freq: _scaleFreq(0, 2) * 0.89, freq2: _scaleFreq(0, 2) * 0.84, start: now + 0.042, dur: 0.145, amp: 0.082, atk: 0.006, pan: -0.12, revAmt: 0.26 });
            return true;

        case 'confirm':
            _sfxTone(ctxInfo, { freq: 124, freq2: 58, dur: 0.095, amp: 0.135, atk: 0.005, revAmt: 0.20 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(0, 3), start: now + 0.008, dur: 0.24, amp: 0.092, pan: -0.20, overtone: 0.24, revAmt: 0.42, delAmt: 0.14 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(4, 3), start: now + 0.056, dur: 0.32, amp: 0.094, pan: 0.22, overtone: 0.26, revAmt: 0.46, delAmt: 0.18 });
            if (_instruments && !ctxInfo.isFxFallback) {
                _instruments.playZoneNote({
                    bank: 'feltPiano', midi: _scaleMidi(4, 3), time: now + 0.056, dur: 0.55,
                    amp: 0.048 * ctxInfo.gainScale, pan: 0.22,
                    destinations: { dry: ctxInfo.out, dryGain: 0.8, body: _bodyPianoSend, bodyGain: 0.5, rev: ctxInfo.rev, revGain: 0.36 },
                });
            }
            return true;

        case 'success':
            duck(0.55, 0.55);
            _sfxTone(ctxInfo, { freq: 120, freq2: 54, dur: 0.18, amp: 0.155, atk: 0.006, revAmt: 0.24 });
            [0, 2, 4].forEach((deg, idx) => {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(deg, 3),
                    start: now + 0.012 + idx * 0.058,
                    dur: 0.36 + idx * 0.08,
                    amp: 0.096,
                    pan: (idx - 1) * 0.28,
                    overtone: 0.26,
                    revAmt: 0.50,
                    delAmt: 0.22,
                    shimAmt: idx === 2 ? 0.24 : 0,
                });
                if (_instruments && !ctxInfo.isFxFallback) {
                    _instruments.playZoneNote({
                        bank: 'harp', midi: _scaleMidi(deg, 3), time: now + 0.012 + idx * 0.058, dur: 0.65,
                        amp: 0.046 * ctxInfo.gainScale, pan: (idx - 1) * 0.28,
                        destinations: { dry: ctxInfo.out, dryGain: 0.7, body: _bodyPianoSend, bodyGain: 0.48, rev: ctxInfo.rev, revGain: 0.42 },
                    });
                }
            });
            return true;

        case 'modeFlow':
            duck(0.45, 0.58);
            _sfxTone(ctxInfo, { freq: 98, freq2: 56, dur: 0.20, amp: 0.145, atk: 0.010, revAmt: 0.28 });
            [0, 2, 4].forEach((deg, idx) => {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(deg, idx === 2 ? 3 : 2),
                    start: now + idx * 0.044,
                    dur: 0.42,
                    amp: 0.095,
                    pan: (idx - 1) * 0.26,
                    overtone: 0.22,
                    revAmt: 0.50,
                    delAmt: 0.18,
                    shimAmt: 0.22,
                });
            });
            return true;

        case 'modeHardcore':
            duck(0.65, 0.42);
            _sfxTone(ctxInfo, { freq: 136, freq2: 44, dur: 0.28, amp: 0.24, atk: 0.005, revAmt: 0.28 });
            _sfxTone(ctxInfo, { type: 'triangle', freq: _rootHz() * 2, dur: 0.30, amp: 0.115, atk: 0.006, lpFreq: 1100, lpFreq2: 260, pan: -0.18, revAmt: 0.34 });
            _sfxTone(ctxInfo, { type: 'triangle', freq: _rootHz() * 3, dur: 0.32, amp: 0.095, atk: 0.006, lpFreq: 1200, lpFreq2: 290, pan: 0.18, revAmt: 0.34 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(4, 3), start: now + 0.032, dur: 0.34, amp: 0.096, pan: -0.24, overtone: 0.28, revAmt: 0.48, delAmt: 0.20 });
            _sfxRhodes(ctxInfo, { freq: _scaleFreq(6, 3), start: now + 0.072, dur: 0.40, amp: 0.092, pan: 0.24, overtone: 0.26, revAmt: 0.50, delAmt: 0.22 });
            return true;

        case 'holdTick': {
            const isCrit = Boolean(opts && opts.crit);
            _sfxTone(ctxInfo, { freq: 270, freq2: 155, dur: 0.018, amp: 0.052, atk: 0.003, revAmt: 0.12 });
            _sfxTone(ctxInfo, { freq: isCrit ? _scaleFreq(6, 3) : _scaleFreq(4, 3), dur: 0.028, amp: 0.060, atk: 0.003, revAmt: 0.20 });
            return true;
        }

        case 'correct': {
            const st = clamp(Number(opts && opts.streak) || 1, 1, 6);
            const baseDeg = st - 1;
            const octBase = st >= 5 ? 3 : 2;
            const octHi = 3;
            duck(0.48, 0.56);
            // Soft rounded felt chest confirm
            _sfxTone(ctxInfo, { freq: 114, freq2: 54, dur: 0.145, amp: 0.155, atk: 0.005, revAmt: 0.22 });
            // Luminous harmonic Rhodes interval climbing cleanly with streak in the active Flow key
            _sfxRhodes(ctxInfo, {
                freq: _scaleFreq(baseDeg, octBase + (st >= 5 ? 0 : 1)),
                start: now + 0.004,
                dur: 0.34,
                amp: 0.105,
                pan: -0.22,
                overtone: 0.25,
                revAmt: 0.48,
                delAmt: 0.20,
            });
            _sfxRhodes(ctxInfo, {
                freq: _scaleFreq(baseDeg + 2, octHi),
                start: now + 0.058,
                dur: 0.44,
                amp: 0.112,
                pan: 0.26,
                overtone: 0.28,
                revAmt: 0.52,
                delAmt: 0.24,
                shimAmt: st >= 3 ? 0.22 : 0,
            });
            if (st >= 3) {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(baseDeg + 4, octHi),
                    start: now + 0.112,
                    dur: 0.50,
                    amp: 0.088,
                    pan: 0,
                    overtone: 0.24,
                    revAmt: 0.56,
                    delAmt: 0.26,
                    shimAmt: 0.30,
                });
            }
            return true;
        }

        case 'super': {
            // Critical Hit / Tier Up: crystalline felt-pin sparkle -> 26ms breath -> warm sub bloom + stereo Maj9 shimmer
            duck(0.85, 0.40);
            _sfxTone(ctxInfo, { freq: _scaleFreq(4, 4), dur: 0.032, amp: 0.068, atk: 0.003, revAmt: 0.30 });
            _sfxAir(ctxInfo, { dur: 0.018, amp: 0.034, bpFreq: 2200, bpQ: 1.0, revAmt: 0.20 });

            const t0 = now + 0.036;
            _sfxTone(ctxInfo, { freq: 126, freq2: 44, start: t0, dur: 0.36, amp: 0.24, atk: 0.007, revAmt: 0.30 });
            const chord = [
                { deg: 0, oct: 2, pan: -0.44, amp: 0.105 },
                { deg: 2, oct: 3, pan: -0.16, amp: 0.100 },
                { deg: 4, oct: 3, pan: 0.18, amp: 0.102 },
                { deg: 6, oct: 3, pan: 0.46, amp: 0.094 },
            ];
            chord.forEach((n, idx) => {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(n.deg, n.oct),
                    start: t0 + idx * 0.022,
                    dur: 0.72,
                    amp: n.amp,
                    pan: n.pan,
                    overtone: 0.28,
                    revAmt: 0.58,
                    delAmt: 0.30,
                    shimAmt: 0.38,
                });
            });
            return true;
        }

        case 'wrong':
            // Calm, tilt-proof muted low marimba/felt double-knock (never a buzzer, fart, or 2% silence drop!)
            duck(0.42, 0.50);
            _sfxTone(ctxInfo, { freq: 108, freq2: 64, start: now, dur: 0.092, amp: 0.092, atk: 0.005, revAmt: 0.18 });
            _sfxTone(ctxInfo, {
                type: 'triangle',
                freq: _scaleFreq(2, 2),
                freq2: _scaleFreq(2, 2) * 0.96,
                start: now,
                dur: 0.115,
                amp: 0.118,
                atk: 0.006,
                lpFreq: 480,
                lpFreq2: 260,
                pan: -0.10,
                revAmt: 0.22,
            });
            _sfxTone(ctxInfo, {
                type: 'triangle',
                freq: _scaleFreq(0, 2),
                freq2: _scaleFreq(0, 2) * 0.94,
                start: now + 0.078,
                dur: 0.165,
                amp: 0.108,
                atk: 0.007,
                lpFreq: 440,
                lpFreq2: 210,
                pan: 0.10,
                revAmt: 0.26,
            });
            return true;

        case 'bell': {
            // Warm hand-hammered studio singing bowl / resonant glass bell (zero metallic 2.756/1.414 clang!)
            duck(1.5, 0.34);
            const fRoot = _scaleFreq(0, 2);
            const fFifth = _scaleFreq(4, 2);
            const fOct = _scaleFreq(0, 3);
            const fHiFifth = _scaleFreq(4, 3);
            _sfxTone(ctxInfo, { freq: fRoot, start: now, dur: 2.55, amp: 0.125, atk: 0.018, pan: -0.18, revAmt: 0.65, shimAmt: 0.36 });
            _sfxTone(ctxInfo, { freq: fRoot * 1.0045, start: now, dur: 2.35, amp: 0.068, atk: 0.022, pan: 0.18, revAmt: 0.65 });
            _sfxTone(ctxInfo, { freq: fFifth, start: now + 0.018, dur: 2.25, amp: 0.088, atk: 0.018, pan: 0.24, revAmt: 0.64, shimAmt: 0.42 });
            _sfxRhodes(ctxInfo, { freq: fOct, start: now + 0.17, dur: 1.85, amp: 0.072, atk: 0.016, pan: -0.26, overtone: 0.20, revAmt: 0.66, delAmt: 0.22, shimAmt: 0.45 });
            _sfxRhodes(ctxInfo, { freq: fHiFifth, start: now + 0.24, dur: 1.65, amp: 0.056, atk: 0.016, pan: 0.28, overtone: 0.18, revAmt: 0.66, delAmt: 0.22, shimAmt: 0.45 });
            return true;
        }

        case 'startChime':
            // Uplifting warm harmonic swell + resolving fifth for starting a focus block
            duck(0.85, 0.45);
            _sfxTone(ctxInfo, { freq: _rootHz() * 2, freq2: _rootHz() * 3, start: now, dur: 0.36, amp: 0.115, atk: 0.042, revAmt: 0.48 });
            [0, 2, 4].forEach((deg, idx) => {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(deg, idx === 2 ? 3 : 2),
                    start: now + 0.03 + idx * 0.078,
                    dur: 0.68,
                    amp: 0.095,
                    pan: (idx - 1) * 0.30,
                    overtone: 0.22,
                    revAmt: 0.56,
                    delAmt: 0.24,
                    shimAmt: idx === 2 ? 0.32 : 0.16,
                });
            });
            return true;

        case 'galleryChime':
            [0, 2, 4].forEach((deg, idx) => {
                _sfxRhodes(ctxInfo, {
                    freq: _scaleFreq(deg, 3),
                    start: now + idx * 0.115,
                    dur: 1.25,
                    amp: 0.074,
                    atk: 0.018,
                    pan: (idx - 1) * 0.32,
                    overtone: 0.16,
                    revAmt: 0.62,
                    shimAmt: 0.34,
                });
            });
            return true;

        default:
            return false;
    }
}

/** Tactile damped ceramic switch click. */
export function playClick() {
    if (playUiSfx('click', { ignoreFxGate: true })) return;
}

/** Warm 3-stage harmonic lock sound (Pact / Heartbeat feed). */
export function playChamberLoad() {
    if (!_enabled) return;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;

    const sub = ac.createOscillator();
    const sg = ac.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(122, now + 0.07);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.26);
    sg.gain.setValueAtTime(0.0001, now + 0.07);
    sg.gain.linearRampToValueAtTime(0.28, now + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);
    sub.connect(sg).connect(_sfxBus || ac.destination);
    _autoDisconnect(sub, [sub, sg]);
    sub.start(now + 0.07);
    sub.stop(now + 0.33);

    const timbre = _vibe().leadTimbre;
    [0, 2, 4].forEach((deg, idx) => {
        _schedMotifVoice(ac, now + idx * 0.048, _scaleFreq(deg, 2), 0.78 + idx * 0.12, (idx - 1) * 0.32, timbre, 0.88);
    });
}

/** Luminous warm sub-bloom + voice-led Maj9 shimmer on audio ignition. */
export function playBootIgnition() {
    if (!_enabled) return;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;

    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(40, now);
    osc.frequency.exponentialRampToValueAtTime(_rootHz(), now + 0.32);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
    osc.connect(g).connect(_sfxBus || ac.destination);
    if (_reverbSend) g.connect(_reverbSend);
    _autoDisconnect(osc, [osc, g]);
    osc.start(now);
    osc.stop(now + 1.3);

    const timbre = _vibe().leadTimbre;
    [0, 2, 4, 6].forEach((deg, idx) => {
        _schedMotifVoice(ac, now + 0.04 + idx * 0.065, _scaleFreq(deg, 2), 0.65, (idx - 1.5) * 0.32, timbre, 0.82);
    });
}

/** Soft low power-down drop on 0.0h Flatline. */
export function playFlatlineDrop() {
    if (!_enabled) return;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;

    const osc = ac.createOscillator();
    const lp = ac.createBiquadFilter();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.0);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + 1.0);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
    osc.connect(lp).connect(g).connect(_sfxBus || ac.destination);
    if (_reverbSend) g.connect(_reverbSend);
    _autoDisconnect(osc, [osc, lp, g]);
    osc.start(now);
    osc.stop(now + 1.15);
}

/**
 * Tactile layered bass bumps + resonant analog plucks on the Pact / Live Flow slider (0..100).
 * Escalates physically across Rest (0-30), Steady (31-62), Flow (63-97), and Hardcore (98-100).
 */
export function playSliderBump(value, prevValue, opts = {}) {
    const next = clamp(Math.round(Number(value) || 0), 0, 100);
    const prev = prevValue === undefined || prevValue === null ? next : clamp(Math.round(Number(prevValue) || 0), 0, 100);
    const nextZone = _zoneForSlider(next);
    const prevZone = _zoneForSlider(prev);
    const zoneChanged = nextZone !== prevZone;
    const hitEdge = (next === 0 || next === 100) && next !== prev;

    const nowMs = Date.now();
    if (!zoneChanged && !hitEdge && nowMs - _lastSliderBumpAt < 42) return;
    _lastSliderBumpAt = nowMs;

    if (_enabled && (!_ac || _ac.state !== 'running')) {
        try { unlockAudio(); } catch (_) {}
    }

    const ctxInfo = _resolveSfxCtx({ ignoreFxGate: _enabled });
    if (!ctxInfo) return;
    const { ac, out, rev, del, shim, isFxFallback } = ctxInfo;
    const now = ac.currentTime;
    const norm = next / 100;
    const isUp = next >= prev;
    const ctxScale = opts && opts.context === 'live' ? 0.50 : 1.0;
    const fxVol = isFxFallback && typeof window !== 'undefined' && window.FX && typeof window.FX.vol === 'function'
        ? window.FX.vol() : 1.0;
    const scale = ctxScale * fxVol;

    // 1. Chest Sub-Bass Bump (heavier, deeper & punchier as 0 -> 100 climbs)
    const sub = ac.createOscillator();
    const subG = ac.createGain();
    sub.type = 'sine';
    const startHz = isUp ? (92 + norm * 68) : (84 + norm * 32);
    const endHz = Math.max(30, 46 - norm * 12);
    sub.frequency.setValueAtTime(startHz, now);
    sub.frequency.exponentialRampToValueAtTime(endHz, now + (isUp ? 0.095 : 0.065));

    const subAmp = clamp((isUp ? (0.12 + norm * 0.26) : (0.07 + norm * 0.11)) * scale, 0.001, 0.42);
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.linearRampToValueAtTime(subAmp, now + 0.004);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + (0.12 + norm * 0.08));
    sub.connect(subG).connect(out);
    _autoDisconnect(sub, [sub, subG]);
    sub.start(now);
    sub.stop(now + 0.22);

    // 2. Above 62 (Flow / Hardcore): add resonant Moog bass-pluck layer on upward ticks
    if (isUp && next >= 63) {
        const moog = ac.createOscillator();
        const mlp = ac.createBiquadFilter();
        const mg = ac.createGain();
        const bFreq = _rootHz() * (next >= 98 ? 1.5 : 2.0);
        moog.type = 'sawtooth';
        moog.frequency.setValueAtTime(bFreq, now);
        mlp.type = 'lowpass';
        mlp.Q.value = 3.2;
        mlp.frequency.setValueAtTime(_nyquistSafe(ac, 420 + norm * 900), now);
        mlp.frequency.exponentialRampToValueAtTime(110, now + 0.11);
        mg.gain.setValueAtTime(0.0001, now);
        mg.gain.linearRampToValueAtTime(0.11 * scale, now + 0.004);
        mg.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        moog.connect(mlp).connect(mg).connect(out);
        _autoDisconnect(moog, [moog, mlp, mg]);
        moog.start(now);
        moog.stop(now + 0.14);
    }

    // 3. Ascending Lydian Resonant Pluck climbing across 0..100 into stereo ping-pong delay
    const stepDeg = Math.min(13, Math.floor(norm * 14));
    const scaleArr = _vibe().scale;
    const oct = Math.floor(stepDeg / scaleArr.length) + 2;
    const deg = stepDeg % scaleArr.length;
    const pluckFreq = _scaleFreq(deg, oct);

    const pOsc = ac.createOscillator();
    const pLp = ac.createBiquadFilter();
    const pG = ac.createGain();
    pOsc.type = isUp ? (next >= 63 ? 'sawtooth' : 'triangle') : 'sine';
    pOsc.frequency.setValueAtTime(pluckFreq, now);
    pLp.type = 'lowpass';
    pLp.Q.value = isUp ? 2.2 : 1.0;
    pLp.frequency.setValueAtTime(_nyquistSafe(ac, isUp ? (1300 + norm * 3000) : 900), now);
    pLp.frequency.exponentialRampToValueAtTime(320, now + (isUp ? 0.18 : 0.10));

    const pAmp = clamp((isUp ? (0.048 + norm * 0.058) : 0.028) * scale, 0.0005, 0.14);
    pG.gain.setValueAtTime(0.0001, now);
    pG.gain.linearRampToValueAtTime(pAmp, now + 0.004);
    pG.gain.exponentialRampToValueAtTime(0.0001, now + (isUp ? 0.28 : 0.12));

    pOsc.connect(pLp).connect(pG).connect(out);
    if (rev) pG.connect(rev);
    if (del && isUp) pG.connect(del);
    const pClean = [pOsc, pLp, pG];
    if (shim && isUp && next >= 63) {
        const st = ac.createGain();
        st.gain.value = 0.45;
        pG.connect(st).connect(shim);
        pClean.push(st);
    }
    _autoDisconnect(pOsc, pClean);
    pOsc.start(now);
    pOsc.stop(now + 0.30);

    // 4. Zone-Crossing Gear-Shift Bass Drops (31 Steady / 63 Flow / 98 Hardcore)
    if (zoneChanged) {
        if (isUp) {
            if (nextZone === 1) {
                // Crossing 31 -> Steady: warm chest thump + luminous fifth
                const k = ac.createOscillator();
                const kg = ac.createGain();
                k.type = 'sine';
                k.frequency.setValueAtTime(124, now);
                k.frequency.exponentialRampToValueAtTime(44, now + 0.13);
                kg.gain.setValueAtTime(0.0001, now);
                kg.gain.linearRampToValueAtTime(0.28 * scale, now + 0.004);
                kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
                k.connect(kg).connect(out);
                _autoDisconnect(k, [k, kg]);
                k.start(now); k.stop(now + 0.23);
                try { if (window.FX?.haptic) window.FX.haptic([7]); } catch (_) {}
            } else if (nextZone === 2) {
                // Crossing 63 -> Flow: deep resonant kick + lush Maj9 stereo shimmer chord bloom
                const k = ac.createOscillator();
                const kg = ac.createGain();
                k.type = 'sine';
                k.frequency.setValueAtTime(140, now);
                k.frequency.exponentialRampToValueAtTime(40, now + 0.17);
                kg.gain.setValueAtTime(0.0001, now);
                kg.gain.linearRampToValueAtTime(0.34 * scale, now + 0.004);
                kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);
                k.connect(kg).connect(out);
                if (rev) kg.connect(rev);
                _autoDisconnect(k, [k, kg]);
                k.start(now); k.stop(now + 0.31);

                if (rev && !isFxFallback) {
                    const timbre = _vibe().leadTimbre;
                    [0, 2, 4, 6].forEach((d, i) => {
                        _schedMotifVoice(ac, now + i * 0.032, _scaleFreq(d, 2), 0.82 * scale, (i - 1.5) * 0.34, timbre, 0.95);
                    });
                }
                try { if (window.FX?.haptic) window.FX.haptic([10, 20, 14]); } catch (_) {}
            } else if (nextZone === 3) {
                // Crossing 98 -> Hardcore: massive 808 sub-drop + warm saw brass stab + air impact!
                duck(0.55, 0.42);
                const drop = ac.createOscillator();
                const dg = ac.createGain();
                drop.type = 'sine';
                drop.frequency.setValueAtTime(165, now);
                drop.frequency.exponentialRampToValueAtTime(34, now + 0.25);
                dg.gain.setValueAtTime(0.0001, now);
                dg.gain.linearRampToValueAtTime(0.44 * scale, now + 0.004);
                dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
                drop.connect(dg).connect(out);
                if (rev) dg.connect(rev);
                _autoDisconnect(drop, [drop, dg]);
                drop.start(now); drop.stop(now + 0.45);

                // Crunchy warm analog saw/brass stab (root + fifth)
                [_rootHz() * 2, _rootHz() * 3].forEach((sf, i) => {
                    const sOsc = ac.createOscillator();
                    const slp = ac.createBiquadFilter();
                    const sg = ac.createGain();
                    sOsc.type = 'sawtooth';
                    sOsc.frequency.setValueAtTime(sf, now);
                    sOsc.detune.value = i === 0 ? -7 : 7;
                    slp.type = 'lowpass';
                    slp.Q.value = 3.5;
                    slp.frequency.setValueAtTime(_nyquistSafe(ac, 2600), now);
                    slp.frequency.exponentialRampToValueAtTime(220, now + 0.28);
                    sg.gain.setValueAtTime(0.0001, now);
                    sg.gain.linearRampToValueAtTime(0.14 * scale, now + 0.006);
                    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
                    sOsc.connect(slp).connect(sg).connect(out);
                    if (rev) sg.connect(rev);
                    _autoDisconnect(sOsc, [sOsc, slp, sg]);
                    sOsc.start(now); sOsc.stop(now + 0.35);
                });

                // Stereo air punch burst
                if (ctxInfo.noise) {
                    const nSrc = ac.createBufferSource();
                    nSrc.buffer = ctxInfo.noise;
                    const nBp = ac.createBiquadFilter();
                    nBp.type = 'bandpass';
                    nBp.frequency.value = 1800;
                    nBp.Q.value = 1.1;
                    const nG = ac.createGain();
                    nG.gain.setValueAtTime(0.0001, now);
                    nG.gain.linearRampToValueAtTime(0.14 * scale, now + 0.003);
                    nG.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
                    nSrc.connect(nBp).connect(nG).connect(out);
                    if (rev) nG.connect(rev);
                    _autoDisconnect(nSrc, [nSrc, nBp, nG]);
                    nSrc.start(now, 0, 0.11);
                }

                if (rev && !isFxFallback) {
                    [4, 6, 7].forEach((d, i) => {
                        _schedMotifVoice(ac, now + 0.015 + i * 0.024, _scaleFreq(d, 3), 0.96 * scale, (i - 1) * 0.42, 'analogArp', 1.0);
                    });
                }
                try { if (window.FX?.haptic) window.FX.haptic([18, 25, 32]); } catch (_) {}
            }
        } else {
            // Downward zone release thud
            const rel = ac.createOscillator();
            const rg = ac.createGain();
            rel.type = 'sine';
            rel.frequency.setValueAtTime(94, now);
            rel.frequency.exponentialRampToValueAtTime(36, now + 0.12);
            rg.gain.setValueAtTime(0.0001, now);
            rg.gain.linearRampToValueAtTime(0.16 * scale, now + 0.006);
            rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
            rel.connect(rg).connect(out);
            _autoDisconnect(rel, [rel, rg]);
            rel.start(now); rel.stop(now + 0.18);
        }
    }
}

/** Live sound-system reactivity while the Pact Sign modal is open. */
export function setPactPreview(active, value) {
    _pactPreviewActive = Boolean(active);
    if (value !== undefined && value !== null) {
        _pactPreviewValue = clamp(Math.round(Number(value) || 0), 0, 100);
    }
    _applyHealthModulation();
}

/** Resolving Pact Seal: deep sub-drop + wide stereo Maj9 shimmer bloom into active solving. */
export function playPactSeal(sliderValue) {
    const val = clamp(Math.round(Number(sliderValue) || 72), 0, 100);
    const isHardcore = val >= 98;
    if (!_enabled) return false;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;

    const now = ac.currentTime;
    duck(0.95, 0.30);

    const drop = ac.createOscillator();
    const dg = ac.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(isHardcore ? 156 : 130, now);
    drop.frequency.exponentialRampToValueAtTime(34, now + 0.32);
    dg.gain.setValueAtTime(0.0001, now);
    dg.gain.linearRampToValueAtTime(isHardcore ? 0.42 : 0.32, now + 0.008);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.50);
    drop.connect(dg).connect(_sfxBus || ac.destination);
    if (_reverbSend) dg.connect(_reverbSend);
    _autoDisconnect(drop, [drop, dg]);
    drop.start(now);
    drop.stop(now + 0.54);

    // Wide voice-led resolving chord shimmer
    _schedEnsembleChord(ac, now + 0.02, _voicingMidi, 2.4, isHardcore ? 1.25 : 1.05, 1.0, true, _vibe().ensemble || 'feltChamber', 0);
    const timbre = _vibe().leadTimbre;
    const degrees = isHardcore ? [0, 2, 4, 6, 8] : [0, 2, 4, 6];
    degrees.forEach((d, idx) => {
        _schedMotifVoice(ac, now + 0.02 + idx * 0.052, _scaleFreq(d, idx >= 3 ? 3 : 2), 0.90, (idx - 1.5) * 0.35, timbre, 0.98);
    });
    return true;
}

/**
 * Subtle musical Solve Bloom when cracking a problem (reinforces flow channel without breaking trance).
 * Wrong answers stay calm and tilt-proof (no gloomy drop).
 */
export function onSolveResult(isCorrect, streak = 1) {
    if (!isCorrect) {
        _solveBloomUntil = 0;
        _solveBloomStrength = 0;
        return false;
    }
    const st = clamp(Number(streak) || 1, 1, 8);
    _solveBloomStrength = clamp(0.65 + (st - 1) * 0.08, 0.65, 1.0);
    _solveBloomUntil = Date.now() + 4500;
    _applyHealthModulation();

    if (!_enabled || !_ac || _ac.state !== 'running' || !_graphBuilt) return false;
    try {
        const now = _ac.currentTime;
        const timbre = _vibe().leadTimbre;
        // Soft harmonically locked Maj9 shimmer halo behind the win SFX
        const notes = st >= 3 ? [2, 4, 6] : [2, 4];
        notes.forEach((deg, idx) => {
            _schedMotifVoice(_ac, now + 0.14 + idx * 0.065, _scaleFreq(deg, 3), 0.42 * _solveBloomStrength, (idx - 1) * 0.38, timbre, 0.92);
        });
    } catch (_) {}
    return true;
}

/**
 * Smooth sustained velvet duck while Mario Recap is on screen so Mario's iconic
 * untouched NES jingles & coins blend cleanly with zero harmonic clash, then
 * bloom gently back into full Flow when Mario closes.
 */
export function setRecapDuck(active) {
    _recapDuckActive = Boolean(active);
    if (_ac && _bedDuckGain && _ac.state === 'running') {
        try {
            const now = _ac.currentTime;
            const cur = clamp(Number.isFinite(_bedDuckGain.gain.value) ? _bedDuckGain.gain.value : 1.0, 0.08, 1.0);
            const target = _recapDuckActive ? 0.14 : 1.0;
            const dur = _recapDuckActive ? 0.42 : 1.15;
            _bedDuckGain.gain.cancelScheduledValues(now);
            _bedDuckGain.gain.setValueAtTime(cur, now);
            _bedDuckGain.gain.linearRampToValueAtTime(target, now + dur);
        } catch (_) {}
    }
    _applyHealthModulation();
    return _recapDuckActive;
}

/** Briefly duck the ambient bed so SFX & Mario coins sit cleanly in the pocket (NaN-safe linear ramp). */
export function duck(secs = 0.75, floor = 0.32) {
    const bus = _bedDuckGain || _duckBus;
    if (!_enabled || !_ac || !bus || _ac.state !== 'running') return;
    try {
        const now = _ac.currentTime;
        const hold = clamp(Number(secs) || 0.75, 0.15, 3.0);
        const rawFloor = Number(floor);
        const restTarget = _recapDuckActive ? 0.14 : 1.0;
        const targetFloor = Number.isFinite(rawFloor) ? Math.min(restTarget, clamp(rawFloor, 0.08, 0.92)) : Math.min(restTarget, 0.32);
        const cur = clamp(Number.isFinite(bus.gain.value) ? bus.gain.value : restTarget, 0.08, 1.0);
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(cur, now);
        bus.gain.linearRampToValueAtTime(targetFloor, now + 0.025);
        bus.gain.linearRampToValueAtTime(restTarget, now + hold);
    } catch (_) {}
}

let _lastChronicleStepAt = 0;
let _lastDialTickAt = 0;

/**
 * Ultra-crisp Leica-lens / Digital-Crown micro-detent tick while rotating the Heartbeat dial.
 * Respects mute strictly (zero sound when audio is disabled).
 */
export function playDialTick(direction = 1) {
    if (!_enabled) return false;
    const nowMs = Date.now();
    if (nowMs - _lastDialTickAt < 26) return false;
    _lastDialTickAt = nowMs;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const now = ac.currentTime;
        const out = _sfxBus || ac.destination;
        const dir = direction >= 0 ? 1 : -1;

        // Micro mechanical-glass tick: short resonant bandpass impulse + whisper harmonic ping
        const osc = ac.createOscillator();
        const bp = ac.createBiquadFilter();
        const g = ac.createGain();
        osc.type = 'triangle';
        const baseHz = dir > 0 ? 1480 : 1260;
        osc.frequency.setValueAtTime(baseHz, now);
        osc.frequency.exponentialRampToValueAtTime(baseHz * 0.56, now + 0.016);

        bp.type = 'bandpass';
        bp.frequency.value = dir > 0 ? 1850 : 1550;
        bp.Q.value = 2.4;

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.062, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

        osc.connect(bp).connect(g).connect(out);
        if (_reverbSend) {
            const rv = ac.createGain();
            rv.gain.value = 0.14;
            g.connect(rv).connect(_reverbSend);
            _autoDisconnect(osc, [osc, bp, g, rv]);
        } else {
            _autoDisconnect(osc, [osc, bp, g]);
        }
        osc.start(now);
        osc.stop(now + 0.028);
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Magnetic 90-degree Vibe detent lock-in chime: tactile warm sub-notch + active Vibe harmonic fifth.
 */
export function playDialSnap(direction = 1) {
    if (!_enabled) return false;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const now = ac.currentTime;
        const out = _sfxBus || ac.destination;
        const dir = direction >= 0 ? 1 : -1;

        // Soft weighted detent thump
        const thump = ac.createOscillator();
        const tg = ac.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(dir > 0 ? 116 : 98, now);
        thump.frequency.exponentialRampToValueAtTime(48, now + 0.085);
        tg.gain.setValueAtTime(0.0001, now);
        tg.gain.linearRampToValueAtTime(0.18, now + 0.004);
        tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        thump.connect(tg).connect(out);
        _autoDisconnect(thump, [thump, tg]);
        thump.start(now);
        thump.stop(now + 0.13);

        // Luminous 2-note interval in the newly snapped Vibe's musical scale
        const timbre = _vibe().leadTimbre || 'feltCelesta';
        const degs = dir > 0 ? [0, 4] : [4, 0];
        degs.forEach((deg, idx) => {
            _schedMotifVoice(ac, now + 0.008 + idx * 0.036, _scaleFreq(deg, 2 + (idx === 1 && dir > 0 ? 1 : 0)), 0.62, (idx - 0.5) * 0.34, timbre, 0.90);
        });
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Clean tactile toggle cue when tapping the Heartbeat center to turn audio ON or OFF.
 */
export function playAudioToggleCue(isNowOn) {
    if (isNowOn) {
        const ac = _buildGraph();
        if (!ac || ac.state !== 'running') return false;
        try {
            const now = ac.currentTime;
            const timbre = _vibe().leadTimbre || 'feltCelesta';
            [0, 2, 4].forEach((deg, idx) => {
                _schedMotifVoice(ac, now + idx * 0.036, _scaleFreq(deg, 2), 0.54, (idx - 1) * 0.28, timbre, 0.88);
            });
            return true;
        } catch (_) {
            return false;
        }
    }
    return false;
}

/**
 * Tactile crystalline pulse while holding the Aizawa manifold to open the 3D Chronicle.
 * Climbs harmonically along the active Vibe's musical scale as hold progress advances 0..1.
 */
export function playChronicleHoldPulse(progress = 0.5) {
    if (!_enabled) return false;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const p = clamp(Number(progress) || 0, 0, 1);
        const now = ac.currentTime;
        const out = _sfxBus || ac.destination;
        const scaleLen = _vibe().scale.length;
        const deg = Math.min(scaleLen - 1, Math.floor(p * Math.min(7, scaleLen)));
        const freq = _scaleFreq(deg, 2);

        const osc = ac.createOscillator();
        const overtone = ac.createOscillator();
        const otGain = ac.createGain();
        const lp = ac.createBiquadFilter();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * (1.012 + p * 0.02), now + 0.18);
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2.0025, now);
        otGain.gain.value = 0.16 + p * 0.16;

        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(_nyquistSafe(ac, 920 + p * 2100), now);
        lp.Q.value = 1.4;

        const amp = 0.032 + p * 0.034;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

        osc.connect(lp);
        overtone.connect(otGain).connect(lp);
        lp.connect(g).connect(out);
        if (_reverbSend) g.connect(_reverbSend);
        _autoDisconnect(osc, [osc, overtone, otGain, lp, g]);
        osc.start(now);
        overtone.start(now);
        osc.stop(now + 0.26);
        overtone.stop(now + 0.26);
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Lush harmonic bloom when the micro-disintegrated manifold parts into the 3D Progress Chronicle.
 */
export function playChronicleOpen() {
    if (!_enabled) return false;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const now = ac.currentTime;
        const out = _sfxBus || ac.destination;
        duck(0.9, 0.36);

        const sub = ac.createOscillator();
        const subG = ac.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(118, now);
        sub.frequency.exponentialRampToValueAtTime(46, now + 0.34);
        subG.gain.setValueAtTime(0.0001, now);
        subG.gain.linearRampToValueAtTime(0.24, now + 0.015);
        subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
        sub.connect(subG).connect(out);
        if (_reverbSend) subG.connect(_reverbSend);
        _autoDisconnect(sub, [sub, subG]);
        sub.start(now);
        sub.stop(now + 0.50);

        const timbre = _vibe().leadTimbre || 'feltCelesta';
        [0, 2, 4, 6, 7].forEach((deg, idx) => {
            const oct = idx >= 3 ? 3 : 2;
            _schedMotifVoice(ac, now + 0.01 + idx * 0.048, _scaleFreq(deg, oct), 0.72, (idx - 2) * 0.32, timbre, 0.96);
        });
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Gentle inward resolve chime when folding the 3D Chronicle back into the beating Heartbeat.
 */
export function playChronicleClose() {
    if (!_enabled) return false;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const now = ac.currentTime;
        const timbre = _vibe().leadTimbre || 'feltCelesta';
        [4, 2, 0].forEach((deg, idx) => {
            _schedMotifVoice(ac, now + idx * 0.042, _scaleFreq(deg, 2), 0.46, (1 - idx) * 0.24, timbre, 0.78);
        });
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * Feather-light glass tick when scrubbing or replaying day-by-day along the 3D Chronicle spine.
 */
export function playChronicleDayTick(normProgress = 0.5, intensity = 0.5) {
    if (!_enabled) return false;
    const nowMs = Date.now();
    if (nowMs - _lastChronicleStepAt < 48) return false;
    _lastChronicleStepAt = nowMs;
    const ac = _buildGraph();
    if (!ac || ac.state !== 'running') return false;
    try {
        const now = ac.currentTime;
        const out = _sfxBus || ac.destination;
        const p = clamp(Number(normProgress) || 0, 0, 1);
        const inten = clamp(Number(intensity) || 0, 0, 1);
        const scaleLen = _vibe().scale.length;
        const step = Math.floor(p * (scaleLen + 2));
        const deg = step % scaleLen;
        const oct = 2 + (step >= scaleLen ? 1 : 0);
        const freq = _scaleFreq(deg, oct);

        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        const amp = 0.016 + inten * 0.032;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.connect(g).connect(out);
        if (_reverbSend) g.connect(_reverbSend);
        _autoDisconnect(osc, [osc, g]);
        osc.start(now);
        osc.stop(now + 0.16);
        return true;
    } catch (_) {
        return false;
    }
}

/** Read-only diagnostic & audio telemetry snapshot (for QA verification). */
export function getDiagnostics() {
    let rmsL = 0, rmsR = 0, stereoDiff = 0, peak = 0;
    let subEnergy = 0, midEnergy = 0, airEnergy = 0;
    try {
        if (_analyserL && _analyserR && _ac && _ac.state === 'running') {
            const n = _analyserL.fftSize;
            const tL = new Float32Array(n);
            const tR = new Float32Array(n);
            _analyserL.getFloatTimeDomainData(tL);
            _analyserR.getFloatTimeDomainData(tR);
            let sL = 0, sR = 0, sDiff = 0;
            for (let i = 0; i < n; i++) {
                const l = tL[i], r = tR[i];
                sL += l * l;
                sR += r * r;
                sDiff += (l - r) * (l - r);
                const p = Math.max(Math.abs(l), Math.abs(r));
                if (p > peak) peak = p;
            }
            rmsL = Math.sqrt(sL / n);
            rmsR = Math.sqrt(sR / n);
            stereoDiff = Math.sqrt(sDiff / n);

            const fL = new Float32Array(_analyserL.frequencyBinCount);
            _analyserL.getFloatFrequencyData(fL);
            const binHz = _ac.sampleRate / n;
            const bandAvg = (loHz, hiHz) => {
                const lo = Math.max(1, Math.floor(loHz / binHz));
                const hi = Math.min(fL.length - 1, Math.ceil(hiHz / binHz));
                let sum = 0, cnt = 0;
                for (let b = lo; b <= hi; b++) {
                    if (Number.isFinite(fL[b])) { sum += Math.pow(10, fL[b] / 20); cnt++; }
                }
                return cnt ? sum / cnt : 0;
            };
            subEnergy = bandAvg(35, 140);
            midEnergy = bandAvg(200, 1200);
            airEnergy = bandAvg(1500, 5000);
        }
    } catch (_) {}
    return {
        vibe: _vibeId,
        chapter: _chapter,
        barCount: _barCount,
        stepCounter: _stepCounter,
        rootMidi: _rootMidi(),
        rootHz: _rootHz(),
        voicingMidi: _voicingMidi.slice(),
        motifLen: _motifCell.length,
        tide: _macroTide(),
        neuralAmHz: _vibe().neuralAmHz,
        neuralAmDepth: _neuralAmDepthGain ? Number((_neuralAmDepthGain.gain.value * 2).toFixed(3)) : _vibe().neuralAmDepth,
        flowPlateau: _lastSolvingActive,
        cocoonLevel: Number(_lastCocoonLevel.toFixed(3)),
        voicesCleaned: _voicesCleaned,
        rebuilds: _rebuilds,
        ctxState: _ac ? _ac.state : 'uncreated',
        bodyIrActive: Boolean(_bodyPianoSend),
        instrumentEngine: _instruments
            ? _instruments.getStatus()
            : { kitMode: 'unbuilt', loadedPacks: 0, totalPacks: 5, proceduralReady: false, activeBanks: [] },
        arcIndex: _arcIdx,
        arcStep: _arcStepIdx,
        chordName: _activeChord ? _activeChord.name : '',
        phraseRole: _phraseRole,
        spatial3d: _spatial3d,
        farBed: getFarBedStatus(),
        rmsL, rmsR, stereoDiff, peak,
        subEnergy, midEnergy, airEnergy,
    };
}

/** Pure generative progression test hook (advances N bars without AudioContext). */
export function _simulateBars(count = 64) {
    const chaptersSeen = new Set([_chapter]);
    const rootsSeen = new Set([_rootMidi()]);
    let totalVoiceMoves = 0;
    let chordTransitions = 0;
    let mutations = 0;
    let phrasesCompleted = 0;
    const startArcs = _arcsVisitedCount;
    let prevVoicing = _voicingMidi.slice();
    const startBar = _barCount;
    for (let b = startBar; b < startBar + count; b++) {
        _barCount = b;
        if (b >= _chapterEndBar) {
            _advanceChapter(b);
            chaptersSeen.add(_chapter);
            rootsSeen.add(_rootMidi());
        }
        if (b > 0 && b % 4 === 0) {
            _mutateMotifCell();
            mutations++;
            phrasesCompleted++;
        }
        if (b >= _nextPadBar) {
            const holdBars = (_vibe().id === 'aether' || _chapter === 'exhale') ? 4 : 2;
            _nextPadBar = b + holdBars;
            _advanceArcChord();
            let move = 0;
            for (let i = 0; i < 4; i++) move += Math.abs(_voicingMidi[i] - prevVoicing[i]);
            totalVoiceMoves += move / 4;
            chordTransitions++;
            prevVoicing = _voicingMidi.slice();
        }
    }
    return {
        chapters: Array.from(chaptersSeen),
        uniqueRoots: rootsSeen.size,
        chordTransitions,
        avgSemitoneMovePerVoice: chordTransitions ? Number((totalVoiceMoves / chordTransitions).toFixed(2)) : 0,
        mutations,
        arcsVisited: Math.max(1, _arcsVisitedCount - startArcs + 1),
        phrasesCompleted,
    };
}

// ── Gesture Unlock & Foreground Resume ──────────────────────────────────────
function _bindUnlockGestures() {
    if (_boundGestures || typeof document === 'undefined') return;
    _boundGestures = true;

    const onGesture = (e) => {
        if (!_enabled) return;
        const target = e && e.target;
        if (target && typeof target.closest === 'function' && target.closest('#hb-audio-btn, #hb-vibe-btn')) return;
        if (!_ac || _ac.state !== 'running' || !_running) {
            unlockAudio();
        }
    };

    document.addEventListener('touchend', onGesture, { capture: true, passive: true });
    document.addEventListener('click', onGesture, { capture: true, passive: true });
    document.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    document.addEventListener('touchstart', onGesture, { capture: true, passive: true });
    document.addEventListener('keydown', onGesture, { capture: true, passive: true });

    const onForeground = () => {
        if (_enabled && !(typeof document !== 'undefined' && document.hidden)) {
            _activateIosAudioSession();
            if (_ac) {
                if (_ac.state === 'closed') {
                    _recoverAudioContext();
                    return;
                }
                if (_ac.state !== 'running') {
                    try { _ac.resume().catch(() => {}); } catch (_) {}
                }
                if (_ac.state === 'running' && !_running) {
                    _startLoops();
                } else if (_ac.state === 'running' && _running && _farBedBuffers[_vibeId] && _farBedSources.size === 0) {
                    _startFarBedLoops(_vibeId);
                }
            }
            _syncIosKeepalive(true);
        } else {
            _stopFarBedLoops();
            _syncIosKeepalive(false);
        }
        _applyHealthModulation();
    };
    document.addEventListener('visibilitychange', onForeground);
    if (typeof window !== 'undefined') {
        window.addEventListener('pageshow', onForeground);
        window.addEventListener('focus', onForeground);
    }
}

export function initHeartbeatAudio() {
    _syncButtonUI();
    _bindUnlockGestures();
    if (typeof document === 'undefined') return;

    const audioBtn = document.getElementById('hb-audio-btn');
    if (audioBtn && !audioBtn.dataset.hbAudioBound) {
        audioBtn.dataset.hbAudioBound = '1';
        audioBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleAudio();
        });
    }

    const vibeBtn = document.getElementById('hb-vibe-btn');
    if (vibeBtn && !vibeBtn.dataset.hbVibeBound) {
        vibeBtn.dataset.hbVibeBound = '1';
        vibeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            cycleVibe();
        });
    }

    const picker = document.getElementById('hb-vibe-picker');
    if (picker && !picker.dataset.hbPickerBound) {
        picker.dataset.hbPickerBound = '1';
        picker.addEventListener('click', (e) => {
            const chip = e.target && e.target.closest ? e.target.closest('[data-hb-vibe]') : null;
            if (!chip) return;
            setVibe(chip.dataset.hbVibe);
        });
    }

    const spatialEl = document.getElementById('hb-spatial-3d');
    if (spatialEl && !spatialEl.dataset.hbBound) {
        spatialEl.dataset.hbBound = '1';
        spatialEl.checked = Boolean(_spatial3d);
        spatialEl.addEventListener('change', () => {
            setSpatial3d(spatialEl.checked);
        });
    }

    const bedZone = document.getElementById('hb-bed-dropzone');
    const bedInput = document.getElementById('hb-bed-input');
    const bedLoadBtn = document.getElementById('hb-bed-load');
    const bedClearBtn = document.getElementById('hb-bed-clear');
    const bedRange = document.getElementById('hb-bed-level');

    const handleBedFile = async (file) => {
        if (!file) return;
        const statusEl = document.getElementById('hb-bed-status');
        if (statusEl) statusEl.textContent = `Decoding ${file.name}…`;
        try {
            await loadFarBed(file, { fileName: file.name });
        } catch (_) {}
    };

    if (bedLoadBtn && bedInput && !bedLoadBtn.dataset.hbBound) {
        bedLoadBtn.dataset.hbBound = '1';
        bedLoadBtn.addEventListener('click', () => bedInput.click());
    }
    if (bedInput && !bedInput.dataset.hbBound) {
        bedInput.dataset.hbBound = '1';
        bedInput.addEventListener('change', () => {
            const f = bedInput.files && bedInput.files[0];
            if (f) void handleBedFile(f);
            bedInput.value = '';
        });
    }
    if (bedClearBtn && !bedClearBtn.dataset.hbBound) {
        bedClearBtn.dataset.hbBound = '1';
        bedClearBtn.addEventListener('click', () => {
            void clearFarBed(_vibeId);
        });
    }
    if (bedRange && !bedRange.dataset.hbBound) {
        bedRange.dataset.hbBound = '1';
        bedRange.value = String(Math.round(_farBedBalance * 100));
        bedRange.addEventListener('input', () => {
            setFarBedBalance(Number(bedRange.value) / 100);
        });
    }
    if (bedZone && !bedZone.dataset.hbBound) {
        bedZone.dataset.hbBound = '1';
        ['dragenter', 'dragover'].forEach((ev) => {
            bedZone.addEventListener(ev, (e) => {
                e.preventDefault();
                bedZone.classList.add('is-dragover');
            });
        });
        ['dragleave', 'drop'].forEach((ev) => {
            bedZone.addEventListener(ev, (e) => {
                e.preventDefault();
                bedZone.classList.remove('is-dragover');
            });
        });
        bedZone.addEventListener('drop', (e) => {
            const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) void handleBedFile(f);
        });
    }
}

_bindUnlockGestures();
_hydrateSavedBeds();

export const HeartbeatAudio = {
    init: initHeartbeatAudio,
    unlock: unlockAudio,
    toggle: toggleAudio,
    setEnabled: setAudioEnabled,
    isEnabled: isAudioEnabled,
    VIBES,
    VIBE_ORDER,
    getVibe,
    getVibes,
    setVibe,
    cycleVibe,
    loadFarBed,
    clearFarBed,
    setFarBedBalance,
    getFarBedStatus,
    setSpatial3d,
    isSpatial3d,
    playClick,
    playUiSfx,
    playChamberLoad,
    playBootIgnition,
    playFlatlineDrop,
    playSliderBump,
    playDialTick,
    playDialSnap,
    playAudioToggleCue,
    setPactPreview,
    playPactSeal,
    onSolveResult,
    setRecapDuck,
    duck,
    playChronicleHoldPulse,
    playChronicleOpen,
    playChronicleClose,
    playChronicleDayTick,
    getDiagnostics,
};

try {
    if (typeof window !== 'undefined') window.HeartbeatAudio = HeartbeatAudio;
} catch (_) {}
