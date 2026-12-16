/**
 * heartbeat-audio.js — Acoustic Study-OST Soundscape Engine (v3)
 *
 * Built for multi-hour zero-fatigue analytical flow (JEE Advanced):
 *   - Hybrid CC0 sample micro-kit + physical-modeling instrument engine (sound-instruments.js)
 *   - Zero-fatigue stereo DSP chain:
 *       * Seamless dual-layer 22s stereo decorrelated Velvet Brown masking bed (-6 dB/oct, DC-blocked)
 *       * 1.65s exponential Wood Hall Convolver IR (pre-LPF early reflections, 190 Hz HPF, single send per voice)
 *       * True stereo L/R Ping-Pong Tape Delay (ChannelMergerNode) + passive UI-only shimmer send
 *       * Mastering EQ: 32 Hz sub-guard, 110 Hz warmth, 310 Hz mud dip, -3.2 dB @ 3.1 kHz pinna fatigue notch,
 *         -3.0 dB @ 5.0 kHz air shelf, Butterworth Q=0.50 master LPF, linear headroom up to 0.72, glue compressor
 *   - 4 distinct Minecraft-inspired acoustic OST modes (key-locked to signature tonal centers):
 *       * Overworld (88 BPM, F Major): felt piano, bowed cello, nylon guitar across 4 rotating 8-bar sections
 *       * The End (54 BPM rubato, D Major): lazy rolled felt piano + overlapping bowed cello choir
 *       * Redstone (116 BPM, E Minor): rosewood marimba, nylon guitar, pizzicato bass, 4-bar cajon/rim/shaker grooves
 *       * Lantern (80 BPM swung, Bb Major 9): vintage Rhodes, nylon guitar, felt piano, upright bass, brushes
 *   - 24 hand-composed 4-bar themes with repeat-pass micro-variations, borrowed minor-iv b6 inflection,
 *     sustained-note clash resolution, smooth Deep-Think Cocoon fade, and opt-in Focus AM toggle (0% default).
 */

import { createInstrumentEngine, createBodyConvolver } from './sound-instruments.js';

const PREFS_KEY = 'jeemax_hb_audio_v1';
const LAST_OPEN_KEY = 'jeemax_hb_audio_last_open_v1';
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
        name: 'Overworld',
        label: 'OVERWORLD',
        subtitle: 'Overworld · 88 BPM · F Major · Felt piano, bowed cello, harp & gentle meadow suite',
        ensemble: 'feltChamber',
        bpm: 86,
        scale: [0, 2, 4, 5, 7, 9, 11, 12, 14, 16], // Warm nostalgic Major + 9th/10th
        leadTimbre: 'feltPiano',
        bassStyle: 'dronePulse',
        subStyle: 'none',
        neuralAmHz: 15.0,
        atmosLevel: 0.018,
        atmosCutoff: 320,
        subLevel: 0.0,
        bassLevel: 0.16,
        padLevel: 0.30,
        motifLevel: 0.215,
        reverbWet: 0.38,
        delayWet: 0.14,
        percLevel: 0.0,
        accent: '#7dd3fc',
        bedRootCofIdx: 9, // F (F2=41, sits right inside natural felt-piano & cello sample zones)
        tonalRegions: [
            { cofIdx: 9,  label: 'F Major',  weight: 0.42 },
            { cofIdx: 10, label: 'C Major',  weight: 0.24 },
            { cofIdx: 8,  label: 'Bb Major', weight: 0.22 },
            { cofIdx: 11, label: 'G Major',  weight: 0.12 },
        ],
        arcs: [
            // Arc 0: Morning Meadow (Sweden warmth)
            [
                { name: 'Imaj7',     bassPc: 0, pcs: [0, 4, 7, 11],  colorPcs: [7, 2, 4] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 0, 11] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 4],  colorPcs: [2, 4, 7] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2],  colorPcs: [2, 11, 7] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [0, 4, 7] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [9, 0, 5] },
                { name: 'V7sus4',    bassPc: 7, pcs: [7, 0, 2, 5],   colorPcs: [2, 0, 7] },
            ],
            // Arc 1: Sunlit Rain (Living Mice nostalgia)
            [
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [0, 4, 9] },
                { name: 'Imaj9/3',   bassPc: 4, pcs: [4, 7, 0, 2],   colorPcs: [2, 0, 7] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],   colorPcs: [4, 2, 0] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [11, 4, 0] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2],  colorPcs: [7, 2, 11] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [9, 4, 0] },
                { name: 'Iadd9',     bassPc: 0, pcs: [0, 2, 4, 7],   colorPcs: [2, 4, 0] },
            ],
            // Arc 2: Quiet Valley (Subwoofer Lullaby intimacy)
            [
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 2, 0] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [0, 9, 4] },
                { name: 'Imaj9',     bassPc: 0, pcs: [0, 4, 7, 2],   colorPcs: [2, 7, 4] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 4],  colorPcs: [4, 2, 11] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 0, 9] },
                { name: 'Vsus2',     bassPc: 7, pcs: [7, 9, 2, 4],   colorPcs: [2, 9, 7] },
                { name: 'Imaj7',     bassPc: 0, pcs: [0, 4, 7, 11],  colorPcs: [4, 2, 0] },
            ],
            // Arc 3: Dusk Horizon (bittersweet borrowed minor iv6 turn)
            [
                { name: 'Imaj7',     bassPc: 0, pcs: [0, 4, 7, 11],  colorPcs: [4, 7, 2] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2],  colorPcs: [2, 7, 11] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'iv6',       bassPc: 5, pcs: [5, 8, 0, 2],   colorPcs: [8, 2, 0] },
                { name: 'Imaj9/5',   bassPc: 7, pcs: [7, 0, 4, 2],   colorPcs: [4, 2, 0] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'V7sus4',    bassPc: 7, pcs: [7, 0, 2, 5],   colorPcs: [2, 0, 7] },
                { name: 'Iadd9',     bassPc: 0, pcs: [0, 2, 4, 7],   colorPcs: [2, 0, 4] },
            ],
            // Arc 4: Birch Forest Shade (reflective relative-minor centered drift)
            [
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 11, 0] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2],  colorPcs: [11, 7, 2] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 9, 0, 7],   colorPcs: [7, 0, 4] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'vi11',      bassPc: 9, pcs: [9, 0, 2, 4],   colorPcs: [2, 4, 0] },
                { name: 'V6/9',      bassPc: 7, pcs: [7, 11, 2, 4],  colorPcs: [4, 2, 11] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [9, 4, 0] },
                { name: 'Isus2',     bassPc: 0, pcs: [0, 2, 7, 11],  colorPcs: [2, 7, 11] },
            ],
            // Arc 5: Cloudbreak Over Hills (luminous Lydian IV & open-fifth swells)
            [
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4],  colorPcs: [11, 4, 9] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 11, 2, 9],  colorPcs: [9, 2, 11] },
                { name: 'Imaj9',     bassPc: 0, pcs: [0, 4, 7, 2],   colorPcs: [7, 2, 4] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2],  colorPcs: [2, 11, 7] },
                { name: 'IVmaj7#11', bassPc: 5, pcs: [5, 9, 11, 4],  colorPcs: [4, 11, 9] },
                { name: 'Imaj9/3',   bassPc: 4, pcs: [4, 7, 0, 2],   colorPcs: [2, 0, 7] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'Imaj9',     bassPc: 0, pcs: [0, 4, 7, 2],   colorPcs: [4, 2, 0] },
            ],
            // Arc 6: Still Pond Pedal (C418 sustained tonic/fifth meditation)
            [
                { name: 'Iadd9',     bassPc: 0, pcs: [0, 2, 4, 7],   colorPcs: [4, 7, 2] },
                { name: 'IVmaj7/1',  bassPc: 0, pcs: [0, 5, 9, 4],   colorPcs: [9, 4, 5] },
                { name: 'V6/1',      bassPc: 0, pcs: [0, 2, 7, 11],  colorPcs: [11, 7, 2] },
                { name: 'Imaj7',     bassPc: 0, pcs: [0, 4, 7, 11],  colorPcs: [7, 4, 11] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 0, 11] },
                { name: 'IVadd9',    bassPc: 5, pcs: [5, 7, 9, 0],   colorPcs: [7, 9, 0] },
                { name: 'ii11',      bassPc: 2, pcs: [2, 5, 7, 0],   colorPcs: [7, 5, 0] },
                { name: 'V7sus4',    bassPc: 7, pcs: [7, 0, 2, 5],   colorPcs: [2, 0, 7] },
            ],
            // Arc 7: Rain on Timber Roof (warm plagal cadence + nostalgic descent)
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [0, 4, 7, 2],   colorPcs: [2, 7, 4] },
                { name: 'Vadd9/7',   bassPc: 11, pcs: [11, 2, 7, 9], colorPcs: [9, 7, 2] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11],  colorPcs: [4, 11, 0] },
                { name: 'Imaj9/5',   bassPc: 7, pcs: [7, 0, 4, 2],   colorPcs: [2, 4, 0] },
                { name: 'IVmaj7',    bassPc: 5, pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'iv6',       bassPc: 5, pcs: [5, 8, 0, 2],   colorPcs: [8, 0, 2] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'Imaj7',     bassPc: 0, pcs: [0, 4, 7, 11],  colorPcs: [4, 7, 0] },
            ],
        ],
        ostinatoPatterns: [
            [0, -1, 1, 2, -1, 3, 2, -1],
            [0, 1, -1, 2, 3, -1, 1, -1],
            [0, -1, 2, -1, 1, 3, -1, 2],
            [0, -1, -1, 2, -1, 3, -1, -1],
            [0, 2, -1, 3, -1, 1, 2, -1],
            [0, -1, 1, -1, 3, -1, 2, 1],
            [0, -1, 3, 2, -1, 1, -1, -1],
            [0, -1, -1, 1, 2, -1, 3, -1],
        ],
    }),
    aether: Object.freeze({
        id: 'aether',
        name: 'The End',
        label: 'THE END',
        subtitle: 'The End · Free-breathing Cinematic · D Major · Rubato felt piano, cello choir & cosmos suite',
        ensemble: 'chamberStrings',
        bpm: 60,
        scale: [0, 2, 4, 5, 7, 9, 11, 12, 14], // Warm Major / Lydian color
        leadTimbre: 'feltPiano',
        bassStyle: 'none',
        subStyle: 'none',
        neuralAmHz: 10.0,
        atmosLevel: 0.028,
        atmosCutoff: 300,
        subLevel: 0.0,
        bassLevel: 0.0,
        padLevel: 0.31,
        motifLevel: 0.210,
        reverbWet: 0.46,
        delayWet: 0.24,
        percLevel: 0.0,
        accent: '#c4b5fd',
        bedRootCofIdx: 0, // D (D2=38)
        tonalRegions: [
            { cofIdx: 0,  label: 'D Major',  weight: 0.42 },
            { cofIdx: 11, label: 'G Major',  weight: 0.24 },
            { cofIdx: 1,  label: 'A Major',  weight: 0.22 },
            { cofIdx: 10, label: 'C Major',  weight: 0.12 },
        ],
        arcs: [
            // Arc 0: Alpha Credits (descending-bass triumphant nostalgic sweep)
            [
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [2, 4, 7] },
                { name: 'Vadd9/7',   bassPc: 11, pcs: [11, 2, 7, 9],  colorPcs: [9, 7, 2] },
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [4, 2, 0] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'Imaj9/3',   bassPc: 4,  pcs: [4, 7, 0, 2],   colorPcs: [2, 7, 0] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [9, 0, 5] },
                { name: 'IVmaj7#11', bassPc: 5,  pcs: [5, 9, 11, 4],  colorPcs: [11, 4, 9] },
                { name: 'V13sus4',   bassPc: 7,  pcs: [7, 0, 2, 4],   colorPcs: [4, 2, 0] },
            ],
            // Arc 1: Dreiton Horizon (luminous expansive Lydian lift)
            [
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [9, 4, 0] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [7, 4, 2] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [2, 4, 0] },
                { name: 'IVmaj7#11', bassPc: 5,  pcs: [5, 9, 11, 4],  colorPcs: [11, 9, 4] },
                { name: 'Vadd9',     bassPc: 7,  pcs: [7, 11, 2, 9],  colorPcs: [9, 2, 11] },
                { name: 'vi9',       bassPc: 9,  pcs: [9, 0, 4, 11],  colorPcs: [11, 4, 0] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [4, 2, 0] },
            ],
            // Arc 2: End Poem (solemn minor opening blooming into major light)
            [
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [4, 0, 2] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [0, 4, 9] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [2, 7, 4] },
                { name: 'Vadd9',     bassPc: 7,  pcs: [7, 11, 2, 9],  colorPcs: [9, 2, 7] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'V13sus4',   bassPc: 7,  pcs: [7, 0, 2, 4],   colorPcs: [2, 4, 0] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [4, 2, 0] },
            ],
            // Arc 3: Infinite Dawn (bittersweet C418 borrowed minor iv6 turn)
            [
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [4, 7, 2] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [9, 4, 0] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'iv6',       bassPc: 5,  pcs: [5, 8, 0, 2],   colorPcs: [8, 2, 0] },
                { name: 'Imaj9/5',   bassPc: 7,  pcs: [7, 0, 4, 2],   colorPcs: [4, 2, 0] },
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [2, 4, 0] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [4, 0, 9] },
                { name: 'Iadd9',     bassPc: 0,  pcs: [0, 2, 4, 7],   colorPcs: [2, 0, 4] },
            ],
            // Arc 4: Obsidian Monolith (contemplative vi -> iii -> IV suspended void)
            [
                { name: 'vi9',       bassPc: 9,  pcs: [9, 0, 4, 11],  colorPcs: [11, 4, 0] },
                { name: 'iii7',      bassPc: 4,  pcs: [4, 7, 11, 2],  colorPcs: [7, 2, 11] },
                { name: 'IVmaj7#11', bassPc: 5,  pcs: [5, 9, 11, 4],  colorPcs: [11, 4, 9] },
                { name: 'Isus2',     bassPc: 0,  pcs: [0, 2, 7, 11],  colorPcs: [2, 7, 11] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [4, 2, 0] },
                { name: 'V13sus4',   bassPc: 7,  pcs: [7, 0, 2, 4],   colorPcs: [2, 4, 0] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [7, 2, 4] },
            ],
            // Arc 5: Starfield Drift (weightless tonic-pedal cathedral harmonies)
            [
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [4, 2, 7] },
                { name: 'Vadd9/1',   bassPc: 0,  pcs: [0, 2, 7, 11],  colorPcs: [11, 7, 2] },
                { name: 'IVmaj9/1',  bassPc: 0,  pcs: [0, 4, 5, 9],   colorPcs: [9, 4, 0] },
                { name: 'Imaj7',     bassPc: 0,  pcs: [0, 4, 7, 11],  colorPcs: [7, 11, 4] },
                { name: 'iii7',      bassPc: 4,  pcs: [4, 7, 11, 2],  colorPcs: [2, 11, 7] },
                { name: 'IVmaj7#11', bassPc: 5,  pcs: [5, 9, 11, 4],  colorPcs: [11, 9, 4] },
                { name: 'iv6',       bassPc: 5,  pcs: [5, 8, 0, 2],   colorPcs: [8, 2, 0] },
                { name: 'Iadd9',     bassPc: 0,  pcs: [0, 2, 4, 7],   colorPcs: [2, 4, 7] },
            ],
            // Arc 6: Chorus of Glass (stepwise ascending cinematic lift)
            [
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [9, 5, 0] },
                { name: 'Imaj9/3',   bassPc: 4,  pcs: [4, 7, 0, 2],   colorPcs: [2, 7, 0] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [4, 9, 0] },
                { name: 'V13sus4',   bassPc: 7,  pcs: [7, 0, 2, 4],   colorPcs: [4, 2, 0] },
                { name: 'vi9',       bassPc: 9,  pcs: [9, 0, 4, 11],  colorPcs: [11, 4, 0] },
                { name: 'IVmaj7#11', bassPc: 5,  pcs: [5, 9, 11, 4],  colorPcs: [11, 4, 9] },
                { name: 'Vadd9',     bassPc: 7,  pcs: [7, 11, 2, 9],  colorPcs: [9, 2, 11] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [2, 4, 7] },
            ],
            // Arc 7: Event Horizon Sigh (soft deceptive turns into lingering tonic)
            [
                { name: 'Imaj7',     bassPc: 0,  pcs: [0, 4, 7, 11],  colorPcs: [7, 11, 4] },
                { name: 'iii7',      bassPc: 4,  pcs: [4, 7, 11, 2],  colorPcs: [11, 7, 2] },
                { name: 'vi11',      bassPc: 9,  pcs: [9, 0, 4, 2],   colorPcs: [4, 2, 0] },
                { name: 'ii9',       bassPc: 2,  pcs: [2, 5, 9, 0],   colorPcs: [0, 9, 5] },
                { name: 'IVmaj9',    bassPc: 5,  pcs: [5, 9, 0, 4],   colorPcs: [9, 4, 0] },
                { name: 'V6/9',      bassPc: 7,  pcs: [7, 11, 2, 4],  colorPcs: [4, 2, 11] },
                { name: 'IVadd9',    bassPc: 5,  pcs: [5, 7, 9, 0],   colorPcs: [7, 9, 0] },
                { name: 'Imaj9',     bassPc: 0,  pcs: [0, 4, 7, 2],   colorPcs: [4, 2, 0] },
            ],
        ],
        ostinatoPatterns: [], // Free-breathing cinematic rubato (zero metronome grid)
    }),
    kinetic: Object.freeze({
        id: 'kinetic',
        name: 'Redstone',
        label: 'REDSTONE',
        subtitle: 'Redstone · 116 BPM · E Minor · Marimba, kalimba, nylon guitar, pizz bass & rotating acoustic pockets',
        ensemble: 'acousticMomentum',
        bpm: 116,
        scale: [0, 2, 3, 5, 7, 8, 10, 12, 14], // Natural Minor (matches bVImaj9 & iv9 cleanly)
        leadTimbre: 'marimba',
        bassStyle: 'syncopated',
        subStyle: 'drive',
        neuralAmHz: 16.5,
        atmosLevel: 0.012,
        atmosCutoff: 360,
        subLevel: 0.11,
        bassLevel: 0.17,
        padLevel: 0.26,
        motifLevel: 0.235,
        reverbWet: 0.28,
        delayWet: 0.24,
        percLevel: 0.034,
        accent: '#6ee7b7',
        bedRootCofIdx: 2, // E (E2=40)
        tonalRegions: [
            { cofIdx: 2, label: 'E Minor', weight: 0.42 },
            { cofIdx: 1, label: 'A Minor', weight: 0.24 },
            { cofIdx: 3, label: 'B Minor', weight: 0.22 },
            { cofIdx: 0, label: 'D Minor', weight: 0.12 },
        ],
        arcs: [
            // Arc 0: Aria Math Pulse (hypnotic minor -> bVI -> bVII motion)
            [
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [2, 7, 3] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [7, 3, 0] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 7, 5] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [5, 2, 10] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [7, 0, 3] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [3, 7, 0] },
                { name: 'bVII6/9',   bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [5, 2, 7] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [3, 7, 2] },
            ],
            // Arc 1: Otherside Sprint (bright relative-major bIIImaj7 bloom)
            [
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [7, 3, 0] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [7, 5, 2] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [3, 2, 7] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [2, 10, 7] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [7, 0, 3] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [5, 2, 10] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 0, 5] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [0, 7, 3] },
            ],
            // Arc 2: Pigstep Pocket (funky minor groove with v7sus4 turnaround)
            [
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [7, 3, 2] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [10, 7, 2] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [3, 0, 7] },
                { name: 'v7sus4',    bassPc: 7,  pcs: [7, 0, 2, 5],   colorPcs: [5, 2, 0] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [2, 3, 7] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [0, 7, 3] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [7, 3, 0] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [5, 2, 0] },
            ],
            // Arc 3: Clockwork Circuit (stepwise rising drive back to tonic)
            [
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [0, 3, 7] },
                { name: 'bVII6/9',   bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 5, 7] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [3, 7, 2] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [2, 5, 10] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [0, 3, 7] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [7, 10, 2] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 7, 5] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [7, 3, 0] },
            ],
            // Arc 4: Deep Slate Pulse (hypnotic tonic-pedal ostinato progression)
            [
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [7, 2, 3] },
                { name: 'ivm7/1',    bassPc: 0,  pcs: [0, 5, 8, 3],   colorPcs: [8, 5, 3] },
                { name: 'bVIIadd9/1',bassPc: 0,  pcs: [0, 2, 5, 10],  colorPcs: [10, 5, 2] },
                { name: 'im11',      bassPc: 0,  pcs: [0, 3, 5, 7],   colorPcs: [5, 7, 3] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [3, 7, 0] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [7, 0, 8] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [2, 5, 10] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [3, 7, 2] },
            ],
            // Arc 5: Copper Relay (bright relative-major detour back to minor groove)
            [
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [10, 7, 2] },
                { name: 'bVII6/9',   bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [7, 5, 2] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [2, 7, 3] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [0, 7, 3] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [7, 2, 10] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [0, 3, 7] },
                { name: 'v7sus4',    bassPc: 7,  pcs: [7, 0, 2, 5],   colorPcs: [2, 5, 0] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [7, 3, 2] },
            ],
            // Arc 6: Cavern Gearworks (minor-fourth brooding tension & release)
            [
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [0, 7, 8] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [3, 7, 2] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [5, 2, 10] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [7, 3, 0] },
                { name: 'ivm11',     bassPc: 5,  pcs: [5, 8, 10, 0],  colorPcs: [10, 0, 8] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 7, 5] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [10, 2, 7] },
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [2, 3, 7] },
            ],
            // Arc 7: Signal Cascade (descending bassline momentum)
            [
                { name: 'im9',       bassPc: 0,  pcs: [0, 3, 7, 2],   colorPcs: [7, 3, 2] },
                { name: 'bVII6',     bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [5, 2, 7] },
                { name: 'bVImaj9',   bassPc: 8,  pcs: [8, 0, 3, 7],   colorPcs: [3, 0, 7] },
                { name: 'vm7',       bassPc: 7,  pcs: [7, 10, 2, 5],  colorPcs: [2, 5, 10] },
                { name: 'ivm9',      bassPc: 5,  pcs: [5, 8, 0, 7],   colorPcs: [7, 0, 3] },
                { name: 'bIIImaj7',  bassPc: 3,  pcs: [3, 7, 10, 2],  colorPcs: [7, 10, 2] },
                { name: 'bVII6/9',   bassPc: 10, pcs: [10, 2, 5, 7],  colorPcs: [2, 5, 7] },
                { name: 'im11',      bassPc: 0,  pcs: [0, 3, 5, 7],   colorPcs: [5, 3, 7] },
            ],
        ],
        ostinatoPatterns: [
            [0, 2, 1, 3, 0, 2, 3, 1],
            [0, 1, 3, 2, 0, 3, 1, 2],
            [0, -1, 2, 1, 3, -1, 2, 0],
            [0, -1, 1, -1, 2, 3, -1, 1],
            [0, 3, -1, 2, 1, -1, 3, -1],
            [0, -1, 2, 3, -1, 1, 2, -1],
            [0, 1, -1, 2, -1, 3, -1, 2],
            [0, -1, -1, 2, 0, -1, 3, 1],
        ],
    }),
    solstice: Object.freeze({
        id: 'solstice',
        name: 'Lantern',
        label: 'LANTERN',
        subtitle: 'Lantern · 80 BPM · Bb Major 9 · Warm Rhodes, nylon guitar, vibraphone, upright bass & swung brushes',
        ensemble: 'goldenStudio',
        bpm: 80,
        scale: [0, 2, 4, 7, 9, 11, 12, 14], // Warm Major 9 / Pentatonic-Add9
        leadTimbre: 'nylonGuitar',
        bassStyle: 'warmGroove',
        subStyle: 'warm',
        neuralAmHz: 10.8,
        atmosLevel: 0.022,
        atmosCutoff: 330,
        subLevel: 0.11,
        bassLevel: 0.18,
        padLevel: 0.28,
        motifLevel: 0.195,
        reverbWet: 0.34,
        delayWet: 0.17,
        percLevel: 0.032,
        accent: '#fcd34d',
        bedRootCofIdx: 8, // Bb (Bb1=34; phrase root normalized cleanly for contiguous melodies)
        tonalRegions: [
            { cofIdx: 8,  label: 'Bb Major', weight: 0.42 },
            { cofIdx: 9,  label: 'F Major',  weight: 0.24 },
            { cofIdx: 7,  label: 'Eb Major', weight: 0.22 },
            { cofIdx: 10, label: 'C Major',  weight: 0.12 },
        ],
        arcs: [
            // Arc 0: Wet Hands Glow (warm Major 9 sway)
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 4] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 7] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 7, 9] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [2, 11, 9] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [11, 7, 2] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [4, 0, 11] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 7] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 11] },
            ],
            // Arc 1: Haggstrom Dusk (gentle IV-V-iii-vi drift)
            [
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [7, 4, 11] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 9, 2] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [2, 11, 7] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 0] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 0] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [2, 9, 11] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [9, 4, 7] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 0] },
            ],
            // Arc 2: Danny Hearth (bittersweet borrowed minor iv6 turn)
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 11] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [7, 2, 11] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [9, 4, 7] },
                { name: 'iv6',       bassPc: 5, pcs: [5, 8, 0, 2],  colorPcs: [8, 2, 0] },
                { name: 'Imaj9/5',   bassPc: 7, pcs: [7, 0, 4, 2],  colorPcs: [4, 2, 0] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [0, 4, 11] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 5, 2] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 0] },
            ],
            // Arc 3: Dry Hands Midnight (late-night lounge turnaround)
            [
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [4, 11, 0] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 5] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 0] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 7, 4] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 9, 7] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [11, 7, 2] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 2] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 2, 0] },
            ],
            // Arc 4: Brass Lamp Study (intimate vi9 neo-soul groove)
            [
                { name: 'vi9',       bassPc: 9, pcs: [9, 0, 4, 11], colorPcs: [4, 11, 0] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [9, 4, 7] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 5] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [11, 7, 2] },
                { name: 'vi11',      bassPc: 9, pcs: [9, 0, 2, 4],  colorPcs: [2, 4, 0] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 0] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [7, 4, 9] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 4, 7] },
            ],
            // Arc 5: Porchlight Drizzle (stepwise descending jazz walk)
            [
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [9, 4, 7] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [7, 2, 11] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 5] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 7, 4] },
                { name: 'IVmaj9',    bassPc: 5, pcs: [5, 7, 9, 4],  colorPcs: [4, 7, 9] },
                { name: 'iv6',       bassPc: 5, pcs: [5, 8, 0, 2],  colorPcs: [8, 2, 0] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [2, 4, 0] },
                { name: 'I6/9',      bassPc: 0, pcs: [0, 4, 7, 9],  colorPcs: [9, 4, 7] },
            ],
            // Arc 6: Hearth Pedal Glow (warm sustained root with shifting upper Rhodes voicings)
            [
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [2, 4, 7] },
                { name: 'IVmaj9/1',  bassPc: 0, pcs: [0, 4, 7, 9],  colorPcs: [9, 4, 7] },
                { name: 'V6/1',      bassPc: 0, pcs: [0, 2, 7, 11], colorPcs: [11, 7, 2] },
                { name: 'Imaj9',     bassPc: 0, pcs: [4, 7, 11, 2], colorPcs: [4, 11, 2] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 5] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 0] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [11, 4, 0] },
                { name: 'Vadd9',     bassPc: 7, pcs: [7, 9, 11, 2], colorPcs: [2, 9, 11] },
            ],
            // Arc 7: Velvet Nightcap (tender turnaround resolving softly to I6/9)
            [
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [9, 4, 5] },
                { name: 'V13sus4',   bassPc: 7, pcs: [7, 0, 4, 5],  colorPcs: [4, 2, 0] },
                { name: 'iii7',      bassPc: 4, pcs: [4, 7, 11, 2], colorPcs: [11, 7, 2] },
                { name: 'vi9',       bassPc: 9, pcs: [9, 11, 0, 4], colorPcs: [4, 0, 11] },
                { name: 'ii9',       bassPc: 2, pcs: [2, 4, 5, 9],  colorPcs: [4, 9, 5] },
                { name: 'iv6',       bassPc: 5, pcs: [5, 8, 0, 2],  colorPcs: [8, 2, 0] },
                { name: 'Imaj9/5',   bassPc: 7, pcs: [7, 0, 4, 2],  colorPcs: [2, 4, 0] },
                { name: 'I6/9',      bassPc: 0, pcs: [0, 4, 7, 9],  colorPcs: [9, 4, 7] },
            ],
        ],
        ostinatoPatterns: [
            [0, -1, -1, 2, -1, 1, -1, 3],
            [0, -1, 2, -1, -1, 1, 3, -1],
            [0, -1, -1, 1, -1, 2, -1, 0],
            [0, -1, 1, -1, 3, -1, -1, 2],
            [0, -1, -1, -1, 2, -1, 3, -1],
            [0, 1, -1, -1, 2, -1, 1, -1],
            [0, -1, 3, -1, -1, 2, -1, 1],
            [0, -1, -1, 2, -1, -1, 1, 3],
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

// ── 6-Movement Macro Suite Director per Vibe (mapped cleanly onto the 4 3D Void Ambience visual profiles) ──
const SUITE_MOVEMENTS = Object.freeze({
    aperture: [
        { id: 'soloMeadow',     visualSection: 'soloPiano',    minBars: 12, maxBars: 20, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',     ostBank: 'feltPiano',   density: 0.90, reverbScale: 1.00, delayScale: 0.96, tempoShift: 0.0,  clearingChance: 0.45 },
        { id: 'celloBloom',     visualSection: 'celloBloom',   minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',     ostBank: 'feltPiano',   density: 0.98, reverbScale: 1.12, delayScale: 1.02, tempoShift: -0.6, clearingChance: 0.60 },
        { id: 'harpFlow',       visualSection: 'arpeggioFlow', minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'harp',      ostBank: 'harp',        density: 1.00, reverbScale: 1.08, delayScale: 1.14, tempoShift: 0.8,  clearingChance: 0.55 },
        { id: 'fluteCanopy',    visualSection: 'celloBloom',   minBars: 16, maxBars: 24, holdBars: 4, leadTimbre: 'feltPiano',   counterVoice: 'woodFlute', ostBank: 'nylonGuitar', density: 0.86, reverbScale: 1.18, delayScale: 1.10, tempoShift: -1.0, clearingChance: 0.70 },
        { id: 'twilightVibes',  visualSection: 'arpeggioFlow', minBars: 12, maxBars: 20, holdBars: 2, leadTimbre: 'warmVibes',   counterVoice: 'harp',      ostBank: 'kalimba',     density: 0.84, reverbScale: 1.15, delayScale: 1.18, tempoShift: -0.4, clearingChance: 0.75 },
        { id: 'quietExhale',    visualSection: 'quietExhale',  minBars: 12, maxBars: 16, holdBars: 4, leadTimbre: 'nylonGuitar', counterVoice: 'warmVibes', ostBank: 'feltPiano',   density: 0.68, reverbScale: 1.24, delayScale: 1.15, tempoShift: -1.4, clearingChance: 0.85 },
    ],
    aether: [
        { id: 'openingPiano',   visualSection: 'openingPiano',  minBars: 12, maxBars: 20, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',     ostBank: 'feltPiano',   density: 0.90, reverbScale: 1.00, delayScale: 1.00, tempoShift: 0.0,  clearingChance: 0.50 },
        { id: 'stringSwell',    visualSection: 'stringSwell',   minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',     ostBank: 'feltPiano',   density: 0.96, reverbScale: 1.14, delayScale: 1.08, tempoShift: -0.5, clearingChance: 0.65 },
        { id: 'harpNebula',     visualSection: 'openingPiano',  minBars: 12, maxBars: 20, holdBars: 3, leadTimbre: 'harp',        counterVoice: 'woodFlute', ostBank: 'harp',        density: 0.82, reverbScale: 1.20, delayScale: 1.22, tempoShift: -0.9, clearingChance: 0.75 },
        { id: 'cinematicPeak',  visualSection: 'cinematicPeak', minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',     ostBank: 'feltPiano',   density: 1.04, reverbScale: 1.18, delayScale: 1.14, tempoShift: 0.8,  clearingChance: 0.80 },
        { id: 'glassCathedral', visualSection: 'stringSwell',   minBars: 12, maxBars: 20, holdBars: 3, leadTimbre: 'warmVibes',   counterVoice: 'harp',      ostBank: 'feltPiano',   density: 0.78, reverbScale: 1.24, delayScale: 1.24, tempoShift: -1.2, clearingChance: 0.82 },
        { id: 'endPoemFade',    visualSection: 'endPoemFade',   minBars: 12, maxBars: 16, holdBars: 3, leadTimbre: 'nylonGuitar', counterVoice: 'woodFlute', ostBank: 'harp',        density: 0.66, reverbScale: 1.26, delayScale: 1.20, tempoShift: -1.4, clearingChance: 0.88 },
    ],
    kinetic: [
        { id: 'marimbaPulse',    visualSection: 'marimbaPulse',    minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'marimba',     counterVoice: 'nylonGuitar', ostBank: 'nylonGuitar', density: 0.94, reverbScale: 0.96, delayScale: 1.00, tempoShift: 0.0,  clearingChance: 0.40 },
        { id: 'fullCircuit',     visualSection: 'fullCircuit',     minBars: 16, maxBars: 28, holdBars: 2, leadTimbre: 'marimba',     counterVoice: 'kalimba',     ostBank: 'nylonGuitar', density: 1.02, reverbScale: 1.02, delayScale: 1.10, tempoShift: 1.0,  clearingChance: 0.55 },
        { id: 'kalimbaInterlock',visualSection: 'marimbaPulse',    minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'kalimba',     counterVoice: 'nylonGuitar', ostBank: 'nylonGuitar', density: 0.90, reverbScale: 1.10, delayScale: 1.18, tempoShift: -0.8, clearingChance: 0.55 },
        { id: 'guitarBreakdown', visualSection: 'guitarBreakdown', minBars: 12, maxBars: 20, holdBars: 2, leadTimbre: 'nylonGuitar', counterVoice: 'cello',       ostBank: 'feltPiano',   density: 0.78, reverbScale: 1.18, delayScale: 1.14, tempoShift: -1.4, clearingChance: 0.78 },
        { id: 'clockworkDrive',  visualSection: 'clockworkDrive',  minBars: 16, maxBars: 28, holdBars: 2, leadTimbre: 'marimba',     counterVoice: 'cello',       ostBank: 'nylonGuitar', density: 1.00, reverbScale: 1.04, delayScale: 1.08, tempoShift: 0.6,  clearingChance: 0.62 },
        { id: 'cavernHalfTime',  visualSection: 'guitarBreakdown', minBars: 12, maxBars: 20, holdBars: 4, leadTimbre: 'warmVibes',   counterVoice: 'nylonGuitar', ostBank: 'kalimba',     density: 0.74, reverbScale: 1.22, delayScale: 1.18, tempoShift: -1.2, clearingChance: 0.80 },
    ],
    solstice: [
        { id: 'hearthGroove',   visualSection: 'hearthGroove',  minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'nylonGuitar', counterVoice: 'warmVibes',   ostBank: 'rhodes',      density: 0.92, reverbScale: 1.00, delayScale: 1.00, tempoShift: 0.0,  clearingChance: 0.45 },
        { id: 'wetHandsPiano',  visualSection: 'wetHandsPiano', minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'feltPiano',   counterVoice: 'cello',       ostBank: 'rhodes',      density: 0.88, reverbScale: 1.08, delayScale: 1.04, tempoShift: -0.6, clearingChance: 0.55 },
        { id: 'vibraphoneGlow', visualSection: 'wetHandsPiano', minBars: 12, maxBars: 20, holdBars: 2, leadTimbre: 'warmVibes',   counterVoice: 'nylonGuitar', ostBank: 'rhodes',      density: 0.86, reverbScale: 1.16, delayScale: 1.16, tempoShift: -0.8, clearingChance: 0.68 },
        { id: 'guitarSway',     visualSection: 'guitarSway',    minBars: 16, maxBars: 24, holdBars: 2, leadTimbre: 'nylonGuitar', counterVoice: 'harp',        ostBank: 'rhodes',      density: 0.94, reverbScale: 1.04, delayScale: 1.08, tempoShift: 0.7,  clearingChance: 0.58 },
        { id: 'porchlightHarp', visualSection: 'guitarSway',    minBars: 12, maxBars: 20, holdBars: 4, leadTimbre: 'feltPiano',   counterVoice: 'harp',        ostBank: 'feltPiano',   density: 0.78, reverbScale: 1.18, delayScale: 1.16, tempoShift: -1.0, clearingChance: 0.75 },
        { id: 'midnightEmber',  visualSection: 'midnightEmber', minBars: 12, maxBars: 16, holdBars: 4, leadTimbre: 'warmVibes',   counterVoice: 'cello',       ostBank: 'rhodes',      density: 0.66, reverbScale: 1.24, delayScale: 1.18, tempoShift: -1.4, clearingChance: 0.85 },
    ],
});

// Vibe-specific multi-book bass patterns (4 distinct variations per style so bass never feels like a 1-bar loop)
const BASS_GRIDS = {
    none: [
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
    dronePulse: [
        [0.80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0.78, 0, 0, 0, 0, 0, 0, 0, 0.52, 0, 0, 0, 0, 0, 0, 0],
        [0.82, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.44, 0, 0, 0],
        [0.74, 0, 0, 0, 0, 0, 0.46, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
    syncopated: [
        [0.92, 0, 0, 0.56, 0, 0, 0.70, 0, 0.86, 0, 0.52, 0, 0, 0, 0.64, 0],
        [0.90, 0, 0, 0, 0, 0, 0.66, 0, 0.82, 0, 0, 0, 0, 0, 0.56, 0],
        [0.92, 0, 0.44, 0, 0, 0, 0.72, 0, 0, 0, 0.62, 0, 0.78, 0, 0, 0.46],
        [0.88, 0, 0, 0.52, 0, 0, 0, 0, 0.84, 0, 0, 0.58, 0, 0, 0.60, 0],
    ],
    warmGroove: [
        [0.86, 0, 0, 0, 0, 0, 0.54, 0, 0.74, 0, 0, 0.40, 0, 0, 0.48, 0],
        [0.84, 0, 0, 0, 0, 0, 0, 0, 0.76, 0, 0, 0, 0, 0, 0.46, 0],
        [0.88, 0, 0, 0.42, 0, 0, 0.58, 0, 0, 0, 0.66, 0, 0, 0, 0.44, 0],
        [0.82, 0, 0, 0, 0, 0.44, 0, 0, 0.72, 0, 0, 0.48, 0, 0, 0, 0],
    ],
};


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

// ── 48 Hand-Composed 4-Bar Themes (12 per Vibe) for Combinatorial Antecedent/Consequent Pairing ──
// Format: [bar0, bar1, bar2, bar3], each bar is a list of [step16 (0..15), scaleDeg (0..8), octShift (0|1), vel (0..1), durSteps]
const COMPOSED_THEMES = {
    aperture: [
        // Theme 0: Sweden Horizon (warm rising 5th -> 9th sigh -> tender resolution)
        [
            [[0, 0, 1, 0.70, 8], [8, 4, 1, 0.84, 8]],
            [[0, 2, 1, 0.78, 6], [6, 1, 1, 0.72, 10]],
            [[0, 0, 1, 0.72, 6], [6, 4, 1, 0.86, 6], [12, 5, 1, 0.88, 4]],
            [[0, 4, 1, 0.80, 6], [6, 2, 1, 0.70, 4], [10, 0, 1, 0.62, 12]],
        ],
        // Theme 1: Morning Dew (open 6th -> stepwise cascade -> quiet rest)
        [
            [[2, 5, 1, 0.72, 6], [8, 4, 1, 0.82, 8]],
            [[0, 2, 1, 0.74, 6], [6, 1, 1, 0.68, 6], [12, 0, 1, 0.62, 8]],
            [[2, 4, 1, 0.78, 6], [8, 7, 1, 0.90, 8]],
            [[0, 5, 1, 0.80, 6], [6, 4, 1, 0.72, 6], [12, 2, 1, 0.64, 10]],
        ],
        // Theme 2: Living Mice Echo (delicate pickup -> singing 3rd -> warm cadence)
        [
            [[0, 2, 1, 0.74, 6], [6, 4, 1, 0.82, 4], [10, 5, 1, 0.86, 6]],
            [[2, 4, 1, 0.76, 8], [10, 2, 1, 0.66, 8]],
            [[0, 1, 1, 0.72, 6], [6, 2, 1, 0.80, 4], [10, 4, 1, 0.88, 6]],
            [[0, 2, 1, 0.76, 6], [8, 0, 1, 0.64, 12]],
        ],
        // Theme 3: Subwoofer Lullaby Stillness (wide sparse breathing droplets)
        [
            [[0, 4, 1, 0.72, 10], [10, 2, 1, 0.78, 6]],
            [[4, 0, 1, 0.68, 12]],
            [[0, 5, 1, 0.82, 8], [8, 4, 1, 0.76, 8]],
            [[2, 1, 1, 0.70, 6], [8, 0, 1, 0.60, 12]],
        ],
        // Theme 4: Distant Window (octave leap -> descending sigh)
        [
            [[0, 0, 1, 0.68, 6], [6, 7, 1, 0.86, 10]],
            [[2, 6, 1, 0.78, 6], [8, 4, 1, 0.72, 10]],
            [[0, 5, 1, 0.82, 6], [6, 4, 1, 0.76, 6], [12, 2, 1, 0.72, 4]],
            [[2, 1, 1, 0.68, 6], [8, 2, 1, 0.64, 10]],
        ],
        // Theme 5: Golden Field (warm pentatonic climb -> soft suspended end)
        [
            [[0, 0, 1, 0.70, 4], [4, 1, 1, 0.74, 4], [8, 2, 1, 0.82, 8]],
            [[0, 4, 1, 0.84, 8], [8, 2, 1, 0.70, 8]],
            [[0, 2, 1, 0.76, 4], [4, 4, 1, 0.84, 4], [8, 5, 1, 0.88, 8]],
            [[0, 4, 1, 0.76, 6], [6, 2, 1, 0.68, 12]],
        ],
        // Theme 6: Birch Shadow (reflective 6th -> 3rd sigh -> open breathing rest)
        [
            [[0, 5, 1, 0.74, 8], [8, 2, 1, 0.78, 8]],
            [[4, 1, 1, 0.72, 6], [10, 2, 1, 0.70, 6]],
            [[0, 4, 1, 0.80, 6], [6, 5, 1, 0.84, 6], [12, 4, 1, 0.76, 4]],
            [[2, 2, 1, 0.72, 8], [10, 0, 1, 0.62, 10]],
        ],
        // Theme 7: Sunbeam Clearing (gentle syncopated offbeat bells)
        [
            [[4, 2, 1, 0.74, 6], [10, 4, 1, 0.82, 6]],
            [[2, 5, 1, 0.80, 8], [12, 4, 1, 0.70, 6]],
            [[4, 7, 1, 0.84, 6], [10, 5, 1, 0.78, 6]],
            [[0, 4, 1, 0.76, 6], [8, 2, 1, 0.66, 10]],
        ],
        // Theme 8: Mossy Brook (flowing three-note ripples with calm pauses)
        [
            [[0, 0, 1, 0.70, 4], [4, 2, 1, 0.76, 4], [8, 4, 1, 0.82, 8]],
            [[4, 5, 1, 0.80, 6], [10, 4, 1, 0.72, 6]],
            [[0, 2, 1, 0.74, 4], [4, 1, 1, 0.72, 4], [8, 0, 1, 0.70, 8]],
            [[4, 1, 1, 0.68, 6], [10, 2, 1, 0.66, 10]],
        ],
        // Theme 9: Cloud Observatory (high floating 9th descending gracefully)
        [
            [[0, 8, 1, 0.78, 8], [8, 7, 1, 0.82, 8]],
            [[2, 5, 1, 0.78, 6], [8, 4, 1, 0.74, 8]],
            [[0, 4, 1, 0.76, 6], [6, 5, 1, 0.84, 6], [12, 7, 1, 0.82, 4]],
            [[2, 4, 1, 0.74, 8], [10, 2, 1, 0.64, 10]],
        ],
        // Theme 10: Raindrop Eaves (minimalist two-note questions & answers)
        [
            [[2, 4, 1, 0.72, 8], [12, 5, 1, 0.76, 4]],
            [[4, 4, 1, 0.70, 10]],
            [[2, 2, 1, 0.74, 8], [12, 4, 1, 0.80, 4]],
            [[4, 2, 1, 0.68, 6], [10, 0, 1, 0.62, 10]],
        ],
        // Theme 11: Evening Lantern Walk (warm arch peaking on bar 2)
        [
            [[0, 1, 1, 0.70, 6], [6, 2, 1, 0.76, 6], [12, 4, 1, 0.80, 4]],
            [[2, 5, 1, 0.82, 10]],
            [[0, 4, 1, 0.78, 4], [4, 5, 1, 0.84, 4], [8, 7, 1, 0.86, 8]],
            [[0, 5, 1, 0.78, 6], [6, 4, 1, 0.70, 6], [12, 0, 1, 0.62, 10]],
        ],
    ],
    aether: [
        // Theme 0: Alpha Hymn (stately rising fifth -> warm bloom -> long breath)
        [
            [[0, 0, 1, 0.74, 10], [9, 4, 1, 0.84, 12]],
            [[3, 5, 1, 0.82, 10], [11, 4, 1, 0.74, 12]],
            [[0, 2, 1, 0.76, 8], [7, 4, 1, 0.86, 12]],
            [[4, 2, 1, 0.72, 14]],
        ],
        // Theme 1: Dreiton Horizon (expansive sweeping intervals with generous pauses)
        [
            [[0, 4, 1, 0.78, 10], [10, 5, 1, 0.84, 12]],
            [[5, 4, 1, 0.74, 14]],
            [[0, 0, 1, 0.74, 8], [7, 2, 1, 0.80, 8], [13, 6, 1, 0.86, 12]],
            [[6, 4, 1, 0.72, 16]],
        ],
        // Theme 2: End Poem (lyrical climbing phrase -> quiet sigh)
        [
            [[2, 2, 1, 0.74, 10], [11, 4, 1, 0.82, 12]],
            [[4, 5, 1, 0.84, 10], [12, 2, 1, 0.72, 12]],
            [[0, 1, 1, 0.74, 10], [9, 4, 1, 0.84, 12]],
            [[5, 0, 1, 0.68, 16]],
        ],
        // Theme 3: Ascending Light (Alpha climax lift -> suspended 9th hold)
        [
            [[0, 0, 1, 0.76, 9], [8, 4, 1, 0.86, 11]],
            [[2, 7, 1, 0.86, 12], [12, 6, 1, 0.76, 12]],
            [[3, 5, 1, 0.82, 10], [11, 4, 1, 0.76, 12]],
            [[5, 0, 1, 0.70, 16]],
        ],
        // Theme 4: Cathedral Choir (wide singing long tones)
        [
            [[0, 4, 1, 0.78, 14]],
            [[3, 5, 1, 0.82, 10], [11, 4, 1, 0.74, 12]],
            [[0, 2, 1, 0.76, 10], [9, 4, 1, 0.84, 12]],
            [[6, 0, 1, 0.68, 16]],
        ],
        // Theme 5: Quiet Epilogue (tender sparse farewell)
        [
            [[2, 5, 1, 0.72, 12]],
            [[5, 4, 1, 0.74, 12], [13, 2, 1, 0.68, 12]],
            [[3, 4, 1, 0.76, 14]],
            [[6, 0, 1, 0.64, 16]],
        ],
        // Theme 6: Amethyst Drift (floating high fifth -> warm inner descent)
        [
            [[0, 7, 1, 0.76, 12], [11, 6, 1, 0.78, 10]],
            [[4, 4, 1, 0.76, 14]],
            [[0, 5, 1, 0.80, 10], [9, 4, 1, 0.78, 12]],
            [[5, 2, 1, 0.70, 16]],
        ],
        // Theme 7: Distant Monolith (solemn low root rising slowly to 6th)
        [
            [[0, 0, 1, 0.72, 12], [10, 2, 1, 0.78, 10]],
            [[4, 5, 1, 0.82, 14]],
            [[2, 4, 1, 0.78, 10], [11, 2, 1, 0.74, 12]],
            [[6, 1, 1, 0.68, 16]],
        ],
        // Theme 8: Nebula Bell (crystalline upper-register droplets with vast air)
        [
            [[3, 8, 1, 0.74, 12]],
            [[0, 7, 1, 0.78, 10], [10, 4, 1, 0.72, 12]],
            [[4, 5, 1, 0.80, 12]],
            [[2, 4, 1, 0.72, 8], [10, 2, 1, 0.66, 14]],
        ],
        // Theme 9: Starlight Arch (graceful 3-note swell -> serene landing)
        [
            [[0, 2, 1, 0.72, 8], [7, 4, 1, 0.80, 8], [13, 5, 1, 0.84, 10]],
            [[6, 4, 1, 0.76, 14]],
            [[0, 1, 1, 0.72, 10], [9, 2, 1, 0.78, 12]],
            [[5, 0, 1, 0.68, 16]],
        ],
        // Theme 10: Cosmic Tide (suspended 9th leaning into warm 3rd)
        [
            [[2, 1, 1, 0.74, 10], [11, 2, 1, 0.80, 12]],
            [[5, 4, 1, 0.82, 14]],
            [[0, 6, 1, 0.80, 10], [9, 5, 1, 0.76, 12]],
            [[4, 4, 1, 0.72, 16]],
        ],
        // Theme 11: Horizon Silence (ultra-sparse contemplative shimmer)
        [
            [[4, 4, 1, 0.72, 14]],
            [[8, 2, 1, 0.70, 14]],
            [[2, 5, 1, 0.78, 12], [12, 4, 1, 0.72, 10]],
            [[6, 0, 1, 0.64, 16]],
        ],
    ],
    kinetic: [
        // Theme 0: Aria Math Interlock (3+3+2 hypnotic rosewood marimba syncopation)
        [
            [[0, 0, 1, 0.82, 3], [3, 2, 1, 0.76, 3], [6, 4, 1, 0.88, 4], [12, 3, 1, 0.76, 4]],
            [[0, 2, 1, 0.78, 4], [6, 0, 1, 0.72, 4], [10, 4, 1, 0.82, 5]],
            [[0, 4, 1, 0.86, 3], [3, 5, 1, 0.80, 3], [6, 7, 1, 0.90, 4], [12, 5, 1, 0.78, 4]],
            [[0, 4, 1, 0.82, 4], [6, 2, 1, 0.74, 4], [10, 0, 1, 0.76, 6]],
        ],
        // Theme 1: Piston Syncopation (buoyant bounce with breathing rests)
        [
            [[0, 4, 1, 0.84, 3], [4, 2, 1, 0.76, 3], [8, 4, 1, 0.86, 3], [11, 6, 1, 0.82, 5]],
            [[2, 4, 1, 0.76, 4], [8, 2, 1, 0.72, 4], [14, 1, 1, 0.68, 3]],
            [[0, 0, 1, 0.84, 3], [3, 2, 1, 0.78, 3], [6, 4, 1, 0.90, 4], [10, 6, 1, 0.84, 4]],
            [[0, 4, 1, 0.80, 4], [6, 2, 1, 0.74, 4], [12, 0, 1, 0.78, 5]],
        ],
        // Theme 2: Otherside Run (rising minor-6th arc -> warm melodic cascade)
        [
            [[0, 2, 1, 0.78, 3], [3, 4, 1, 0.82, 3], [6, 5, 1, 0.88, 4], [10, 7, 1, 0.84, 6]],
            [[2, 5, 1, 0.80, 4], [8, 4, 1, 0.74, 4], [12, 2, 1, 0.72, 4]],
            [[0, 0, 1, 0.82, 3], [4, 2, 1, 0.78, 3], [8, 5, 1, 0.88, 4], [12, 4, 1, 0.80, 4]],
            [[0, 3, 1, 0.78, 4], [6, 2, 1, 0.74, 4], [10, 0, 1, 0.76, 6]],
        ],
        // Theme 3: Pigstep Hook (laid-back syncopated swagger with off-beat answers)
        [
            [[0, 0, 1, 0.84, 4], [6, 3, 1, 0.80, 3], [9, 2, 1, 0.74, 3], [12, 4, 1, 0.86, 4]],
            [[2, 2, 1, 0.76, 4], [6, 0, 1, 0.74, 6]],
            [[0, 4, 1, 0.86, 4], [6, 6, 1, 0.84, 3], [9, 5, 1, 0.78, 3], [12, 4, 1, 0.82, 4]],
            [[2, 3, 1, 0.78, 4], [8, 2, 1, 0.74, 4], [12, 0, 1, 0.76, 5]],
        ],
        // Theme 4: Redstone Repeater (call-and-response pulse)
        [
            [[0, 4, 1, 0.82, 2], [3, 4, 1, 0.74, 2], [6, 5, 1, 0.86, 4], [12, 4, 1, 0.78, 4]],
            [[0, 2, 1, 0.78, 3], [6, 3, 1, 0.80, 4], [12, 2, 1, 0.72, 4]],
            [[0, 7, 1, 0.88, 3], [3, 5, 1, 0.80, 3], [6, 4, 1, 0.84, 4], [12, 2, 1, 0.76, 4]],
            [[0, 3, 1, 0.78, 4], [6, 1, 1, 0.72, 4], [10, 0, 1, 0.76, 6]],
        ],
        // Theme 5: Quiet Circuit (sparse breathing marimba droplets over acoustic pocket)
        [
            [[0, 0, 1, 0.78, 6], [10, 4, 1, 0.84, 6]],
            [[4, 2, 1, 0.76, 6], [12, 0, 1, 0.72, 5]],
            [[0, 5, 1, 0.84, 6], [10, 4, 1, 0.80, 6]],
            [[4, 2, 1, 0.76, 5], [10, 0, 1, 0.74, 6]],
        ],
        // Theme 6: Copper Pendulum (hypnotic 5-step cross-rhythm marimba sway)
        [
            [[0, 2, 1, 0.80, 3], [5, 4, 1, 0.84, 3], [10, 6, 1, 0.82, 4]],
            [[0, 4, 1, 0.78, 4], [6, 2, 1, 0.74, 4], [12, 3, 1, 0.76, 4]],
            [[0, 5, 1, 0.84, 3], [5, 4, 1, 0.80, 3], [10, 2, 1, 0.78, 4]],
            [[0, 0, 1, 0.76, 6], [8, 2, 1, 0.74, 6]],
        ],
        // Theme 7: Deepslate Echo (spacious half-time cavern bell phrasing)
        [
            [[0, 4, 1, 0.82, 5], [8, 3, 1, 0.78, 6]],
            [[2, 2, 1, 0.74, 6], [10, 0, 1, 0.72, 6]],
            [[0, 6, 1, 0.84, 5], [8, 4, 1, 0.80, 6]],
            [[4, 2, 1, 0.76, 5], [10, 0, 1, 0.74, 6]],
        ],
        // Theme 8: Quartz Hopper (crisp offbeat kalimba/marimba interplay)
        [
            [[2, 0, 1, 0.78, 3], [6, 2, 1, 0.82, 3], [10, 4, 1, 0.86, 4]],
            [[0, 3, 1, 0.78, 3], [4, 2, 1, 0.74, 4], [12, 1, 1, 0.72, 4]],
            [[2, 4, 1, 0.84, 3], [6, 5, 1, 0.86, 3], [10, 7, 1, 0.88, 4]],
            [[0, 5, 1, 0.80, 4], [6, 4, 1, 0.76, 4], [12, 2, 1, 0.72, 5]],
        ],
        // Theme 9: Torchlight Glide (smooth stepwise minor melody with warm air)
        [
            [[0, 7, 1, 0.84, 4], [4, 6, 1, 0.80, 4], [8, 4, 1, 0.82, 6]],
            [[2, 3, 1, 0.76, 4], [8, 2, 1, 0.74, 6]],
            [[0, 4, 1, 0.82, 4], [4, 3, 1, 0.78, 4], [8, 2, 1, 0.76, 6]],
            [[2, 1, 1, 0.74, 4], [8, 0, 1, 0.74, 8]],
        ],
        // Theme 10: Observer Tick (playful syncopated 2-note cells)
        [
            [[0, 0, 1, 0.80, 2], [3, 4, 1, 0.84, 4], [10, 3, 1, 0.78, 4]],
            [[2, 2, 1, 0.76, 3], [8, 0, 1, 0.74, 6]],
            [[0, 2, 1, 0.82, 2], [3, 5, 1, 0.86, 4], [10, 4, 1, 0.80, 4]],
            [[2, 3, 1, 0.78, 3], [8, 2, 1, 0.74, 6]],
        ],
        // Theme 11: Midnight Furnace (grounding low-register anchor)
        [
            [[0, 0, 1, 0.82, 4], [6, 2, 1, 0.78, 4], [12, 3, 1, 0.80, 4]],
            [[4, 2, 1, 0.74, 6], [12, 0, 1, 0.72, 4]],
            [[0, 4, 1, 0.84, 4], [6, 3, 1, 0.78, 4], [12, 2, 1, 0.76, 4]],
            [[4, 0, 1, 0.76, 10]],
        ],
    ],
    solstice: [
        // Theme 0: Wet Hands Cascade (warm pickups & tender 9th resolutions)
        [
            [[2, 1, 1, 0.72, 4], [6, 2, 1, 0.82, 4], [10, 4, 1, 0.86, 6]],
            [[2, 5, 1, 0.84, 6], [8, 4, 1, 0.74, 8]],
            [[2, 4, 1, 0.78, 4], [6, 6, 1, 0.86, 4], [10, 5, 1, 0.80, 6]],
            [[0, 4, 1, 0.76, 4], [6, 2, 1, 0.74, 4], [10, 1, 1, 0.70, 8]],
        ],
        // Theme 1: Haggstrom Guitar Call (laid-back fingerstyle call & rest)
        [
            [[0, 2, 1, 0.76, 6], [6, 4, 1, 0.84, 4], [10, 5, 1, 0.80, 6]],
            [[4, 4, 1, 0.74, 6], [10, 2, 1, 0.68, 6]],
            [[0, 6, 1, 0.84, 4], [4, 5, 1, 0.78, 4], [8, 4, 1, 0.76, 4], [12, 2, 1, 0.72, 4]],
            [[2, 1, 1, 0.74, 6], [8, 0, 1, 0.68, 8]],
        ],
        // Theme 2: Danny Porchlight (singing 6th-to-5th sigh)
        [
            [[0, 4, 1, 0.76, 6], [8, 3, 1, 0.80, 8]],
            [[2, 2, 1, 0.74, 6], [10, 1, 1, 0.70, 6]],
            [[0, 4, 1, 0.80, 4], [6, 5, 1, 0.84, 6], [12, 4, 1, 0.76, 4]],
            [[2, 2, 1, 0.74, 6], [10, 0, 1, 0.68, 8]],
        ],
        // Theme 3: Dry Hands Sway (gentle swung jazz walk)
        [
            [[0, 0, 1, 0.72, 4], [6, 2, 1, 0.78, 4], [10, 3, 1, 0.82, 6]],
            [[2, 4, 1, 0.80, 6], [10, 2, 1, 0.72, 6]],
            [[0, 3, 1, 0.76, 4], [6, 4, 1, 0.82, 4], [10, 5, 1, 0.86, 6]],
            [[0, 4, 1, 0.78, 5], [8, 2, 1, 0.70, 8]],
        ],
        // Theme 4: Cabin Rain (falling stepwise droplets over brushes)
        [
            [[2, 5, 1, 0.78, 5], [8, 4, 1, 0.74, 5], [14, 2, 1, 0.70, 4]],
            [[4, 1, 1, 0.72, 6], [10, 0, 1, 0.68, 8]],
            [[2, 4, 1, 0.76, 5], [8, 3, 1, 0.74, 5], [14, 2, 1, 0.72, 4]],
            [[4, 1, 1, 0.70, 6], [10, 2, 1, 0.68, 8]],
        ],
        // Theme 5: Quiet Ember (sparse late-night breath)
        [
            [[0, 2, 1, 0.72, 8], [10, 4, 1, 0.78, 8]],
            [[6, 3, 1, 0.70, 10]],
            [[0, 5, 1, 0.78, 8], [10, 4, 1, 0.74, 8]],
            [[4, 2, 1, 0.70, 6], [12, 0, 1, 0.66, 8]],
        ],
        // Theme 6: Amber Windowpane (warm upward major-7th stretch)
        [
            [[0, 1, 1, 0.74, 6], [8, 5, 1, 0.82, 8]],
            [[2, 4, 1, 0.76, 6], [10, 3, 1, 0.72, 6]],
            [[0, 2, 1, 0.76, 6], [8, 6, 1, 0.84, 8]],
            [[2, 4, 1, 0.74, 6], [10, 2, 1, 0.68, 8]],
        ],
        // Theme 7: Tea Kettle Steam (unhurried swung triplets feel)
        [
            [[0, 3, 1, 0.74, 5], [6, 4, 1, 0.80, 5], [12, 3, 1, 0.74, 4]],
            [[2, 2, 1, 0.72, 8], [12, 1, 1, 0.68, 4]],
            [[0, 2, 1, 0.74, 5], [6, 3, 1, 0.80, 5], [12, 4, 1, 0.82, 4]],
            [[4, 2, 1, 0.72, 6], [10, 0, 1, 0.68, 8]],
        ],
        // Theme 8: Hearthside Rhodes (neo-soul pickup into suspended 9th)
        [
            [[4, 2, 1, 0.76, 4], [8, 4, 1, 0.82, 8]],
            [[2, 3, 1, 0.76, 6], [10, 2, 1, 0.70, 6]],
            [[4, 5, 1, 0.82, 4], [8, 4, 1, 0.78, 6], [14, 3, 1, 0.72, 4]],
            [[4, 1, 1, 0.72, 10]],
        ],
        // Theme 9: Golden Dusk (delicate pentatonic shimmer)
        [
            [[0, 4, 1, 0.74, 4], [6, 5, 1, 0.80, 6], [12, 4, 1, 0.74, 4]],
            [[4, 2, 1, 0.72, 10]],
            [[0, 3, 1, 0.76, 4], [6, 4, 1, 0.82, 6], [12, 2, 1, 0.74, 4]],
            [[4, 0, 1, 0.68, 10]],
        ],
        // Theme 10: Candlelight Waltz-Sway (wide breathing 2-note sighs)
        [
            [[2, 6, 1, 0.78, 8], [10, 5, 1, 0.76, 6]],
            [[4, 4, 1, 0.74, 10]],
            [[2, 4, 1, 0.78, 8], [10, 3, 1, 0.74, 6]],
            [[4, 2, 1, 0.70, 6], [12, 1, 1, 0.66, 8]],
        ],
        // Theme 11: Midnight Lantern (low velvet resolution)
        [
            [[0, 0, 1, 0.72, 6], [8, 2, 1, 0.78, 8]],
            [[2, 3, 1, 0.76, 6], [10, 4, 1, 0.80, 6]],
            [[0, 3, 1, 0.76, 6], [8, 2, 1, 0.74, 8]],
            [[4, 1, 1, 0.70, 5], [10, 0, 1, 0.66, 9]],
        ],
    ],
};

// ── Multi-Book 4-Bar Acoustic Beat Charts (4 Distinct Books per Rhythmic Vibe) ──
const GROOVE_BOOKS = {
    kinetic: [
        // Book 0: Aria Pocket (signature driving cajon/rim/shaker)
        {
            name: 'ariaPocket',
            kick: [
                [0.95, 0, 0, 0,   0, 0, 0.42, 0,   0.86, 0, 0, 0,   0, 0, 0.48, 0],
                [0.95, 0, 0, 0,   0, 0, 0.46, 0,   0.88, 0, 0.34, 0, 0, 0, 0, 0],
                [0.95, 0, 0, 0,   0, 0, 0.42, 0,   0.86, 0, 0, 0,   0, 0, 0.48, 0],
                [0.95, 0, 0, 0,   0, 0, 0.50, 0,   0.84, 0, 0.38, 0, 0, 0.34, 0.52, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.82, 0, 0, 0.24,   0, 0, 0, 0,   0.86, 0, 0, 0.22],
                [0, 0, 0, 0,   0.82, 0, 0, 0.28,   0, 0.20, 0, 0, 0.88, 0, 0, 0],
                [0, 0, 0, 0,   0.82, 0, 0, 0.24,   0, 0, 0, 0,   0.86, 0, 0, 0.26],
                [0, 0, 0, 0,   0.84, 0, 0, 0.28,   0, 0, 0.34, 0, 0.88, 0, 0.38, 0.44],
            ],
            shaker: [
                [0.58, 0, 0.28, 0,  0.52, 0, 0.32, 0,  0.56, 0, 0.28, 0,  0.54, 0, 0.36, 0],
                [0.58, 0, 0.28, 0,  0.52, 0, 0.34, 0,  0.56, 0, 0.28, 0,  0.54, 0, 0.34, 0.20],
                [0.58, 0, 0.28, 0,  0.52, 0, 0.32, 0,  0.56, 0, 0.28, 0,  0.54, 0, 0.36, 0],
                [0.58, 0, 0.28, 0,  0.52, 0, 0.34, 0,  0.56, 0, 0.32, 0,  0.58, 0, 0.42, 0],
            ],
        },
        // Book 1: Half-Time Cavern (spacious beat-3 backbeat for wide breathing room)
        {
            name: 'halfTimeCavern',
            kick: [
                [0.92, 0, 0, 0,   0, 0, 0, 0,      0, 0, 0.44, 0,   0, 0, 0, 0],
                [0.92, 0, 0, 0,   0, 0, 0.36, 0,   0, 0, 0, 0,      0, 0, 0.40, 0],
                [0.92, 0, 0, 0,   0, 0, 0, 0,      0, 0, 0.46, 0,   0, 0, 0, 0],
                [0.92, 0, 0, 0,   0, 0, 0.42, 0,   0, 0, 0.38, 0,   0, 0, 0.48, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0, 0, 0, 0.22,      0.84, 0, 0, 0,   0, 0, 0.24, 0],
                [0, 0, 0, 0,   0, 0, 0.20, 0,      0.84, 0, 0, 0.22, 0, 0, 0, 0],
                [0, 0, 0, 0,   0, 0, 0, 0.24,      0.84, 0, 0, 0,   0, 0, 0.26, 0],
                [0, 0, 0, 0,   0, 0, 0.22, 0,      0.86, 0, 0, 0.28, 0, 0.24, 0.36, 0],
            ],
            shaker: [
                [0.48, 0, 0, 0,   0.42, 0, 0.24, 0,  0.48, 0, 0, 0,   0.44, 0, 0.28, 0],
                [0.48, 0, 0, 0,   0.42, 0, 0.26, 0,  0.48, 0, 0.20, 0, 0.44, 0, 0.26, 0],
                [0.48, 0, 0, 0,   0.42, 0, 0.24, 0,  0.48, 0, 0, 0,   0.44, 0, 0.28, 0],
                [0.48, 0, 0, 0,   0.44, 0, 0.28, 0,  0.50, 0, 0.24, 0, 0.48, 0, 0.34, 0],
            ],
        },
        // Book 2: Woodblock Syncopation (interlocking offbeat rim accents)
        {
            name: 'woodblockSync',
            kick: [
                [0.90, 0, 0, 0.42, 0, 0, 0, 0,     0.82, 0, 0, 0,   0, 0, 0.44, 0],
                [0.90, 0, 0, 0,    0, 0, 0.48, 0,  0.80, 0, 0.36, 0, 0, 0, 0, 0],
                [0.90, 0, 0, 0.44, 0, 0, 0, 0,     0.82, 0, 0, 0,   0, 0, 0.46, 0],
                [0.90, 0, 0, 0.40, 0, 0, 0.44, 0,  0.84, 0, 0, 0.34, 0, 0, 0.50, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.74, 0, 0.28, 0,   0, 0, 0.30, 0,   0.78, 0, 0, 0.24],
                [0, 0, 0.22, 0, 0.74, 0, 0, 0.26,  0, 0, 0.28, 0,   0.80, 0, 0.24, 0],
                [0, 0, 0, 0,   0.74, 0, 0.30, 0,   0, 0, 0.30, 0,   0.78, 0, 0, 0.26],
                [0, 0, 0.24, 0, 0.76, 0, 0.26, 0,  0, 0.28, 0, 0,   0.82, 0, 0.34, 0.38],
            ],
            shaker: [
                [0.52, 0, 0.30, 0,  0, 0, 0.36, 0,   0.50, 0, 0.30, 0,  0, 0, 0.38, 0],
                [0.52, 0, 0.28, 0,  0.34, 0, 0.34, 0, 0.50, 0, 0.28, 0, 0.34, 0, 0.36, 0],
                [0.52, 0, 0.30, 0,  0, 0, 0.36, 0,   0.50, 0, 0.30, 0,  0, 0, 0.38, 0],
                [0.52, 0, 0.30, 0,  0.38, 0, 0.36, 0, 0.52, 0, 0.32, 0, 0.42, 0, 0.42, 0],
            ],
        },
        // Book 3: Brushed Circuit (ultra-soft steady motion for deep-focus flow)
        {
            name: 'brushedCircuit',
            kick: [
                [0.84, 0, 0, 0,   0, 0, 0, 0,      0.74, 0, 0, 0,   0, 0, 0, 0],
                [0.84, 0, 0, 0,   0, 0, 0.38, 0,   0.74, 0, 0, 0,   0, 0, 0.36, 0],
                [0.84, 0, 0, 0,   0, 0, 0, 0,      0.74, 0, 0, 0,   0, 0, 0, 0],
                [0.84, 0, 0, 0,   0, 0, 0.40, 0,   0.76, 0, 0, 0,   0, 0, 0.42, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.64, 0, 0, 0,      0, 0, 0, 0,      0.68, 0, 0, 0],
                [0, 0, 0, 0,   0.64, 0, 0, 0.20,   0, 0, 0, 0,      0.68, 0, 0, 0],
                [0, 0, 0, 0,   0.64, 0, 0, 0,      0, 0, 0, 0,      0.68, 0, 0, 0.22],
                [0, 0, 0, 0,   0.66, 0, 0, 0.22,   0, 0, 0, 0,      0.70, 0, 0.26, 0],
            ],
            shaker: [
                [0.44, 0, 0.24, 0,  0.40, 0, 0.26, 0,  0.44, 0, 0.24, 0,  0.42, 0, 0.28, 0],
                [0.44, 0, 0.24, 0,  0.40, 0, 0.26, 0,  0.44, 0, 0.24, 0,  0.42, 0, 0.28, 0],
                [0.44, 0, 0.24, 0,  0.40, 0, 0.26, 0,  0.44, 0, 0.24, 0,  0.42, 0, 0.28, 0],
                [0.44, 0, 0.24, 0,  0.42, 0, 0.28, 0,  0.44, 0, 0.26, 0,  0.46, 0, 0.32, 0],
            ],
        },
    ],
    solstice: [
        // Book 0: Swung Hearth (classic laid-back Lantern pocket)
        {
            name: 'swungHearth',
            kick: [
                [0.88, 0, 0, 0,   0, 0, 0.44, 0,   0.76, 0, 0, 0,   0, 0, 0, 0],
                [0.88, 0, 0, 0,   0, 0, 0.42, 0,   0.74, 0, 0, 0,   0, 0, 0.34, 0],
                [0.88, 0, 0, 0,   0, 0, 0.46, 0,   0.78, 0, 0, 0,   0, 0, 0, 0],
                [0.88, 0, 0, 0,   0, 0, 0.42, 0,   0.74, 0, 0.32, 0, 0, 0, 0.38, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.74, 0, 0, 0,     0, 0, 0, 0,   0.78, 0, 0, 0.20],
                [0, 0, 0, 0,   0.74, 0, 0, 0.18,  0, 0, 0, 0,   0.78, 0, 0, 0],
                [0, 0, 0, 0,   0.74, 0, 0, 0,     0, 0, 0, 0,   0.78, 0, 0, 0.22],
                [0, 0, 0, 0,   0.76, 0, 0, 0.22,  0, 0, 0, 0,   0.80, 0, 0.30, 0.36],
            ],
            shaker: [
                [0.44, 0, 0, 0,   0.38, 0, 0.26, 0,  0.42, 0, 0, 0,   0.40, 0, 0.28, 0],
                [0.44, 0, 0, 0,   0.38, 0, 0.26, 0,  0.42, 0, 0, 0,   0.40, 0, 0.28, 0],
                [0.44, 0, 0, 0,   0.38, 0, 0.26, 0,  0.42, 0, 0, 0,   0.40, 0, 0.28, 0],
                [0.44, 0, 0, 0,   0.38, 0, 0.30, 0,  0.42, 0, 0, 0,   0.44, 0, 0.34, 0],
            ],
        },
        // Book 1: Minimal Rim Whisper (sparse nocturnal jazz rim clicks & breath)
        {
            name: 'minimalRim',
            kick: [
                [0.82, 0, 0, 0,   0, 0, 0, 0,      0, 0, 0, 0,      0, 0, 0, 0],
                [0.80, 0, 0, 0,   0, 0, 0, 0,      0.66, 0, 0, 0,   0, 0, 0, 0],
                [0.82, 0, 0, 0,   0, 0, 0, 0,      0, 0, 0, 0,      0, 0, 0.30, 0],
                [0.80, 0, 0, 0,   0, 0, 0.36, 0,   0.68, 0, 0, 0,   0, 0, 0, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.52, 0, 0, 0,     0, 0, 0, 0,      0.54, 0, 0, 0],
                [0, 0, 0, 0,   0.52, 0, 0, 0,     0, 0, 0.24, 0,   0.54, 0, 0, 0],
                [0, 0, 0, 0,   0.52, 0, 0, 0.18,  0, 0, 0, 0,      0.54, 0, 0, 0],
                [0, 0, 0, 0,   0.54, 0, 0, 0,     0, 0, 0, 0,      0.58, 0, 0.24, 0],
            ],
            shaker: [
                [0.36, 0, 0, 0,   0, 0, 0.22, 0,  0.34, 0, 0, 0,   0, 0, 0.24, 0],
                [0.36, 0, 0, 0,   0, 0, 0.22, 0,  0.34, 0, 0, 0,   0.26, 0, 0.24, 0],
                [0.36, 0, 0, 0,   0, 0, 0.22, 0,  0.34, 0, 0, 0,   0, 0, 0.24, 0],
                [0.36, 0, 0, 0,   0, 0, 0.24, 0,  0.36, 0, 0, 0,   0.28, 0, 0.28, 0],
            ],
        },
        // Book 2: Late-Night Brushes (gentle continuous brush sway, feather-light kick)
        {
            name: 'lateBrushes',
            kick: [
                [0.78, 0, 0, 0,   0, 0, 0.34, 0,   0, 0, 0, 0,      0, 0, 0.32, 0],
                [0.78, 0, 0, 0,   0, 0, 0, 0,      0.70, 0, 0, 0,   0, 0, 0, 0],
                [0.78, 0, 0, 0,   0, 0, 0.36, 0,   0, 0, 0, 0,      0, 0, 0.32, 0],
                [0.78, 0, 0, 0,   0, 0, 0.34, 0,   0.72, 0, 0, 0,   0, 0, 0.36, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0, 0, 0, 0,        0, 0, 0, 0,      0.66, 0, 0, 0],
                [0, 0, 0, 0,   0.62, 0, 0, 0,     0, 0, 0, 0,      0.66, 0, 0, 0.18],
                [0, 0, 0, 0,   0, 0, 0, 0,        0, 0, 0, 0,      0.66, 0, 0, 0],
                [0, 0, 0, 0,   0.64, 0, 0, 0.20,  0, 0, 0, 0,      0.70, 0, 0.26, 0],
            ],
            shaker: [
                [0.48, 0, 0.22, 0,  0.42, 0, 0.28, 0,  0.46, 0, 0.22, 0,  0.44, 0, 0.30, 0],
                [0.48, 0, 0.22, 0,  0.42, 0, 0.28, 0,  0.46, 0, 0.22, 0,  0.44, 0, 0.30, 0],
                [0.48, 0, 0.22, 0,  0.42, 0, 0.28, 0,  0.46, 0, 0.22, 0,  0.44, 0, 0.30, 0],
                [0.48, 0, 0.22, 0,  0.44, 0, 0.30, 0,  0.46, 0, 0.24, 0,  0.46, 0, 0.34, 0],
            ],
        },
        // Book 3: Warm Two-Step (breezy porchlight groove with syncopated turnaround)
        {
            name: 'warmTwoStep',
            kick: [
                [0.86, 0, 0, 0,   0, 0, 0, 0,      0.72, 0, 0.38, 0, 0, 0, 0, 0],
                [0.86, 0, 0, 0,   0, 0, 0.44, 0,   0.74, 0, 0, 0,    0, 0, 0, 0],
                [0.86, 0, 0, 0,   0, 0, 0, 0,      0.72, 0, 0.40, 0, 0, 0, 0.32, 0],
                [0.86, 0, 0, 0,   0, 0, 0.44, 0,   0.76, 0, 0, 0.32, 0, 0, 0.40, 0],
            ],
            rim: [
                [0, 0, 0, 0,   0.72, 0, 0, 0.20,  0, 0, 0, 0,      0.76, 0, 0, 0],
                [0, 0, 0, 0,   0.72, 0, 0, 0,     0, 0, 0.26, 0,   0.76, 0, 0, 0.22],
                [0, 0, 0, 0,   0.72, 0, 0, 0.20,  0, 0, 0, 0,      0.76, 0, 0, 0],
                [0, 0, 0, 0,   0.74, 0, 0, 0.24,  0, 0, 0.28, 0,   0.78, 0, 0.32, 0.34],
            ],
            shaker: [
                [0.42, 0, 0, 0,   0.38, 0, 0.26, 0,  0.40, 0, 0, 0,   0.38, 0, 0.28, 0],
                [0.42, 0, 0, 0,   0.38, 0, 0.28, 0,  0.40, 0, 0.20, 0, 0.38, 0, 0.28, 0],
                [0.42, 0, 0, 0,   0.38, 0, 0.26, 0,  0.40, 0, 0, 0,   0.38, 0, 0.28, 0],
                [0.42, 0, 0, 0,   0.40, 0, 0.30, 0,  0.42, 0, 0.22, 0, 0.42, 0, 0.32, 0],
            ],
        },
    ],
};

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
    let focusAm = false;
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
                    if (typeof parsed.focusAm === 'boolean') focusAm = parsed.focusAm;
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
    return { enabled, vibe, spatial3d, focusAm, farBedBalance, farBedCrossfade };
}

function _savePrefs(enabled = _enabled, vibe = _vibeId) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(PREFS_KEY, JSON.stringify({
                enabled: Boolean(enabled),
                vibe: _normalizeVibeId(vibe),
                spatial3d: Boolean(_spatial3d),
                focusAm: Boolean(_focusAmEnabled),
                farBedBalance: Number(_farBedBalance.toFixed(3)),
                farBedCrossfade: Number(_farBedCrossfade.toFixed(1)),
            }));
        }
    } catch (_) {}
}

function _loadLastOpening() {
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(LAST_OPEN_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') return parsed;
            }
        }
    } catch (_) {}
    return null;
}

function _saveLastOpening(fp) {
    try {
        if (typeof localStorage !== 'undefined' && fp) {
            localStorage.setItem(LAST_OPEN_KEY, JSON.stringify(fp));
        }
    } catch (_) {}
}

// ── Module State ────────────────────────────────────────────────────────────
const _initPrefs = _loadPrefs();
let _enabled = _initPrefs.enabled;
let _vibeId = _initPrefs.vibe;
let _spatial3d = _initPrefs.spatial3d;
let _focusAmEnabled = _initPrefs.focusAm;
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
let _visTimeBuf = null;
let _visFreqBuf = null;

// Acoustic Instrument Engine & 3D Depth / Body Convolver Buses
let _instruments = null;
let _bodyPianoSend = null;
let _bodyStringSend = null;
let _bodyWarmSend = null;
let _closeBus = null;
let _midBus = null;
let _farBus = null;
let _reverbConvolver = null;
let _reverbIrBuffer = null;
let _roomSplit = null;
let _bodyPianoConv = null;
let _bodyStringConv = null;
let _bodyWarmConv = null;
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
let _revWowDelay = null;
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

// OST Composer Brain State (Multi-Arc Harmonies, Suite Movements, C418 Clearings & Combinatorial Phrasing)
let _arcIdx = 0;
let _arcStepIdx = 0;
let _arcHistory = [0];
let _activeChord = null;
let _nextChordBar = 0;
let _ostinatoIdx = 0;
let _lastMelMidi = 74;
let _phraseRole = 'antecedent';
let _arcsVisitedCount = 1;
let _phrasesCompleted = 0;
const OVERWORLD_SECTIONS = ['soloPiano', 'celloBloom', 'arpeggioFlow', 'quietExhale'];
let _overworldSectionIdx = 0;
let _overworldGuitarSwap = false;
let _skipBoundaryAdvance = false;
let _overworldGraceActive = false;
const END_SECTIONS = ['openingPiano', 'stringSwell', 'cinematicPeak', 'endPoemFade'];
let _endSectionIdx = 0;
const REDSTONE_SECTIONS = ['marimbaPulse', 'fullCircuit', 'guitarBreakdown', 'clockworkDrive'];
let _redstoneSectionIdx = 0;
const LANTERN_SECTIONS = ['hearthGroove', 'wetHandsPiano', 'guitarSway', 'midnightEmber'];
let _lanternSectionIdx = 0;

// Macro Suite Movement Director, C418 Clearings, Related-Key Drift & Multi-Book Rotation
let _movementIdx = 0;
let _movementEndBar = 16;
let _movementHistory = [0];
let _movementsVisitedCount = 1;
let _clearingBarsRemaining = 0;
let _clearingLength = 0;
let _clearingsCount = 0;
let _clearingTotalBars = 0;
let _tonalRegionIdx = 0;
let _tonalShiftsCount = 0;
let _themeAIdx = 0;
let _themeBIdx = 0;
let _themeHistory = [0];
let _hybridPhrasesCount = 0;
let _grooveBookIdx = 0;
let _bassBookIdx = 0;
let _macroTempoShiftBpm = 0;
let _wetDipUntil = 0;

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
let _cofIndex = (VIBES[_vibeId] && VIBES[_vibeId].bedRootCofIdx != null) ? VIBES[_vibeId].bedRootCofIdx : 0;
let _tidePhases = [_rng() * Math.PI * 2, _rng() * Math.PI * 2, _rng() * Math.PI * 2];
let _tempoOffsetBpm = (_rng() - 0.5) * 2.0; // subtle ±1 BPM unique session fingerprint

// Unified Continuous Adaptive OST Director State (weaves all 4 territories into one living journey)
const ADAPTIVE_HYSTERESIS_MS = 9000; // restrained 9s stability gate so quick clicks never twitch the score
let _adaptiveEnabled = true;
let _liveBpm = (VIBES[_vibeId] && VIBES[_vibeId].bpm) ? VIBES[_vibeId].bpm : 88;
let _territoryHistory = [_vibeId];
let _territoryEnteredBar = 0;
let _territoryNextDriftBar = 32;
let _territoriesVisitedCount = 1;
let _territoryMorphsCount = 0;
let _pendingTerritory = null;              // { vibeId, reason, skipClearing }
let _pendingTerritoryAfterClearing = null; // { vibeId, reason }
let _candidateTerritory = null;            // { vibeId, reason, sinceMs }
let _userSteerUntilBar = 0;
let _lastActivityTag = 'void';
let _freshOpeningSeeded = false;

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

function _targetBpmFor(vibeId = _vibeId) {
    const v = VIBES[vibeId] || _vibe();
    return clamp(v.bpm + _tempoOffsetBpm + _macroTempoShiftBpm, 48, 136);
}

function _stepSecs() {
    const bpm = clamp(_liveBpm || _targetBpmFor(_vibeId), 48, 136);
    return 60 / bpm / 4;
}

function _glideLiveBpm(targetBpm, maxDeltaPerBar = 3.4) {
    const tgt = clamp(targetBpm, 48, 136);
    const diff = tgt - _liveBpm;
    if (Math.abs(diff) <= 0.15) {
        _liveBpm = tgt;
    } else {
        const step = clamp(diff * 0.36, -maxDeltaPerBar, maxDeltaPerBar);
        _liveBpm = clamp(_liveBpm + step, 48, 136);
    }
    return _liveBpm;
}

function _cofDistance(a, b) {
    const d = Math.abs((((a % 12) + 12) % 12) - (((b % 12) + 12) % 12));
    return Math.min(d, 12 - d);
}

function _pickClosestTonalRegion(vibe, fromCofIdx) {
    if (!vibe) return { idx: 0, cofIdx: 0, dist: 0 };
    if (_isCustomBedActive(vibe.id) || !Array.isArray(vibe.tonalRegions) || !vibe.tonalRegions.length) {
        const cof = vibe.bedRootCofIdx != null ? vibe.bedRootCofIdx : 0;
        return { idx: 0, cofIdx: cof, dist: _cofDistance(fromCofIdx, cof) };
    }
    let bestIdx = 0;
    let bestDist = 99;
    let bestWeight = -1;
    for (let i = 0; i < vibe.tonalRegions.length; i++) {
        const reg = vibe.tonalRegions[i];
        const dist = _cofDistance(fromCofIdx, reg.cofIdx);
        const w = reg.weight || 0.2;
        if (dist < bestDist || (dist === bestDist && w > bestWeight)) {
            bestDist = dist;
            bestWeight = w;
            bestIdx = i;
        }
    }
    return { idx: bestIdx, cofIdx: vibe.tonalRegions[bestIdx].cofIdx, dist: bestDist };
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
    // Normalize root into [36..47] (so octaveOffset=2 lands in [60..71] on all 4 vibes)
    // and use a 7-note diatonic major/minor scale so [0, 2, 4] is always a true 1-3-5 triad
    let base = _rootMidi();
    while (base < 36) base += 12;
    while (base > 47) base -= 12;
    const diatonic = _vibeId === 'kinetic' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    const octCarry = Math.floor(degreeIdx / 7);
    const idx = ((degreeIdx % 7) + 7) % 7;
    return base + diatonic[idx] + (octaveOffset + octCarry) * 12;
}

function _scaleFreq(degreeIdx, octaveOffset = 0) {
    return midiToFreq(_scaleMidi(degreeIdx, octaveOffset));
}

/** Normalize a phrase's root into [60..71] ONCE so melodies sing cleanly above [48..66] chords without octave wrap. */
function _resolvePhraseBaseRoot(theme4Bars, scale, maxMidi) {
    let base = _rootMidi();
    while (base < 60) base += 12;
    while (base > 71) base -= 12;
    let peakSemi = 0;
    if (Array.isArray(theme4Bars) && Array.isArray(scale) && scale.length) {
        for (let b = 0; b < theme4Bars.length; b++) {
            const barEvs = theme4Bars[b] || [];
            for (let i = 0; i < barEvs.length; i++) {
                const deg = barEvs[i][1] || 0;
                const octOff = ((barEvs[i][2] != null ? barEvs[i][2] : 1) - 1) * 12;
                const idx = ((deg % scale.length) + scale.length) % scale.length;
                const semi = scale[idx] + octOff;
                if (semi > peakSemi) peakSemi = semi;
            }
        }
    }
    if (base + peakSemi > maxMidi && (base - 12) >= 44) {
        base -= 12;
    }
    return base;
}

/** Fit melody pitch to active chord: flatten natural 6 on borrowed minor-iv, and magnetize strong/sustained tensions to lush chord/color tones. */
function _fitBorrowedMinorIv(midi, chord, durSteps = 0, isStrongBeat = false) {
    if (!chord || !Array.isArray(chord.pcs) || !chord.pcs.length) return midi;
    const root = _rootMidi();
    let m = midi;
    let relPc = ((m - root) % 12 + 12) % 12;
    // Borrowed minor-iv (e.g. Bbm6, Gm6, Ebm6): lower natural 6 -> b6
    if (chord.pcs.includes(8) && !chord.pcs.includes(9) && relPc === 9) {
        m -= 1;
        relPc = 8;
    }
    // For sustained notes (durSteps >= 4) or downbeats, resolve semitone rubs, tritones & avoid-note clashes to nearest lush chord/color tone
    if (durSteps >= 4 || isStrongBeat) {
        const chordPcs = chord.pcs.map((p) => ((p % 12) + 12) % 12);
        const sweetPcs = Array.isArray(chord.colorPcs)
            ? [...new Set([...chordPcs, ...chord.colorPcs.map((p) => ((p % 12) + 12) % 12)])]
            : chordPcs;
        if (!chordPcs.includes(relPc)) {
            const rootPc = chord.bassPc != null ? ((chord.bassPc % 12) + 12) % 12 : chordPcs[0];
            const isTritone = ((relPc - rootPc + 12) % 12) === 6;
            const hasSemitoneRub = chordPcs.some((cp) => {
                const d = (relPc - cp + 12) % 12;
                return d === 1 || d === 11;
            });
            const isUnwantedAvoid = isStrongBeat && !sweetPcs.includes(relPc);
            if (hasSemitoneRub || isTritone || isUnwantedAvoid) {
                const targetSet = (hasSemitoneRub || isTritone) ? chordPcs : sweetPcs;
                let bestShift = 0;
                let bestAbs = 99;
                for (let s = -2; s <= 2; s++) {
                    if (s === 0) continue;
                    const candPc = ((relPc + s) % 12 + 12) % 12;
                    if (targetSet.includes(candPc)) {
                        const absS = Math.abs(s);
                        if (absS < bestAbs || (absS === bestAbs && s < bestShift)) {
                            bestAbs = absS;
                            bestShift = s;
                        }
                    }
                }
                if (bestShift !== 0) m += bestShift;
            }
        }
    }
    return m;
}

/** Fold a MIDI pitch by whole octaves into [lo..hi] without ever distorting pitch class. */
function _foldMidiRange(midi, lo, hi) {
    let m = midi;
    while (m > hi) m -= 12;
    while (m < lo) m += 12;
    return m;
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
    const lo = 48;
    const hi = 66;
    const desired = (Array.isArray(targetPcs) && targetPcs.length >= 4 ? targetPcs.slice(0, 4) : [0, 4, 7, 11])
        .map((pc) => ((rootMidi + pc) % 12 + 12) % 12);
    const prev = Array.isArray(prevVoicing) && prevVoicing.length === 4 ? prevVoicing : [48, 53, 57, 62];

    let bestCost = Infinity;
    let bestVoices = prev.slice().sort((a, b) => a - b);

    for (let p = 0; p < PERMS_4.length; p++) {
        const perm = PERMS_4[p];
        const cand = new Array(4);
        let cost = 0;

        for (let v = 0; v < 4; v++) {
            const pc = desired[perm[v]];
            const ref = prev[v];
            const idealCenter = 51 + v * 4;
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

function _activeMovement(vibeId = _vibeId) {
    const list = SUITE_MOVEMENTS[vibeId] || SUITE_MOVEMENTS.aperture;
    return list[_movementIdx % list.length] || list[0];
}

function _activeTonalRegion(vibe = _vibe()) {
    const list = vibe && Array.isArray(vibe.tonalRegions) ? vibe.tonalRegions : null;
    if (!list || !list.length) {
        return { cofIdx: vibe ? vibe.bedRootCofIdx : 0, label: 'Home' };
    }
    return list[_tonalRegionIdx % list.length] || list[0];
}

function _syncVisualSectionFromMovement() {
    const mov = _activeMovement();
    if (!mov || !mov.visualSection) return;
    if (_vibeId === 'aperture') {
        const idx = OVERWORLD_SECTIONS.indexOf(mov.visualSection);
        if (idx >= 0) _overworldSectionIdx = idx;
    } else if (_vibeId === 'aether') {
        const idx = END_SECTIONS.indexOf(mov.visualSection);
        if (idx >= 0) _endSectionIdx = idx;
    } else if (_vibeId === 'kinetic') {
        const idx = REDSTONE_SECTIONS.indexOf(mov.visualSection);
        if (idx >= 0) _redstoneSectionIdx = idx;
    } else if (_vibeId === 'solstice') {
        const idx = LANTERN_SECTIONS.indexOf(mov.visualSection);
        if (idx >= 0) _lanternSectionIdx = idx;
    }
}

function _selectNextPhraseThemes(vibeId = _vibeId) {
    const pool = COMPOSED_THEMES[vibeId];
    if (!Array.isArray(pool) || !pool.length) {
        _themeAIdx = 0;
        _themeBIdx = 0;
        return;
    }
    if (pool.length === 1) {
        _themeAIdx = 0;
        _themeBIdx = 0;
        _themeHistory = [0];
        return;
    }
    const recentA = _themeHistory.slice(-3);
    const candA = [];
    for (let i = 0; i < pool.length; i++) {
        if (!recentA.includes(i)) candA.push(i);
    }
    const pickA = candA.length ? candA[Math.floor(_rng() * candA.length)] : ((_themeAIdx + 1) % pool.length);
    let pickB = pickA;
    // 35% intact 4-bar theme, 65% combinatorial A(bars 0-1) + B(bars 2-3) antecedent/consequent pairing
    if (pool.length >= 2 && _rng() < 0.65) {
        const recentB = _themeHistory.slice(-2);
        const candB = [];
        for (let i = 0; i < pool.length; i++) {
            if (i !== pickA && !recentB.includes(i)) candB.push(i);
        }
        if (candB.length) {
            pickB = candB[Math.floor(_rng() * candB.length)];
        } else {
            pickB = (pickA + 1 + Math.floor(_rng() * (pool.length - 1))) % pool.length;
        }
        _hybridPhrasesCount += 1;
    }
    _themeAIdx = pickA;
    _themeBIdx = pickB;
    _themeHistory.push(pickA);
    if (pickB !== pickA) _themeHistory.push(pickB);
    if (_themeHistory.length > 5) _themeHistory = _themeHistory.slice(-5);
}

/**
 * Seeds a fresh musical entry into `vibeId` with non-repeating movement, harmonic arc,
 * combinatorial theme pair, bass/groove books, and voice-led key bridge so sessions
 * never open on the same hardcoded bar-0 phrase.
 */
function _seedFreshTerritory(vibeId, opts = {}) {
    const {
        seamless = false,
        avoidLastOpening = false,
        bar = _barCount,
        inFlowPlateau = false,
    } = opts;
    const vibe = VIBES[vibeId] || VIBES.aperture;
    const prevCof = _cofIndex;
    const lastOpen = avoidLastOpening ? _loadLastOpening() : null;

    // 1. Fresh Suite Movement (never always movement 0; avoid repeating last opening movement)
    const movList = SUITE_MOVEMENTS[vibe.id] || SUITE_MOVEMENTS.aperture;
    const movCands = [];
    for (let i = 0; i < movList.length; i++) {
        if (lastOpen && lastOpen.vibe === vibe.id && lastOpen.mov === i && movList.length > 1) continue;
        movCands.push(i);
    }
    _movementIdx = movCands.length ? movCands[Math.floor(_rng() * movCands.length)] : 0;
    _movementHistory = [_movementIdx];
    const mov = _activeMovement(vibe.id);
    const movSpan = mov.minBars + Math.floor(_rng() * (mov.maxBars - mov.minBars + 1));
    _movementEndBar = bar + movSpan;
    _syncVisualSectionFromMovement();

    // 2. Fresh Harmonic Arc (8 curated arcs per territory)
    const arcs = Array.isArray(vibe.arcs) ? vibe.arcs : [];
    const arcCands = [];
    for (let i = 0; i < arcs.length; i++) {
        if (lastOpen && lastOpen.vibe === vibe.id && lastOpen.arc === i && arcs.length > 1) continue;
        arcCands.push(i);
    }
    _arcIdx = arcCands.length ? arcCands[Math.floor(_rng() * arcCands.length)] : 0;
    _arcHistory = [_arcIdx];
    _chordIdx = 0;
    const activeArc = arcs[_arcIdx] || arcs[0];
    _activeChord = activeArc ? activeArc[0] : null;
    _arcStepIdx = 1;

    // 3. Fresh Ostinato, Bass & Groove Books
    if (Array.isArray(vibe.ostinatoPatterns) && vibe.ostinatoPatterns.length) {
        _ostinatoIdx = Math.floor(_rng() * vibe.ostinatoPatterns.length);
    } else {
        _ostinatoIdx = 0;
    }
    const bassBooks = BASS_GRIDS[vibe.bassStyle];
    _bassBookIdx = (Array.isArray(bassBooks) && bassBooks.length > 1)
        ? Math.floor(_rng() * bassBooks.length)
        : 0;
    const grooveBooks = GROOVE_BOOKS[vibe.id];
    _grooveBookIdx = (Array.isArray(grooveBooks) && grooveBooks.length > 1)
        ? Math.floor(_rng() * grooveBooks.length)
        : 0;

    // 4. Fresh Combinatorial Theme Pair (from 12 hand-composed themes)
    const pool = COMPOSED_THEMES[vibe.id] || [];
    if (pool.length > 1) {
        const tCands = [];
        for (let i = 0; i < pool.length; i++) {
            if (lastOpen && lastOpen.vibe === vibe.id && lastOpen.themeA === i) continue;
            tCands.push(i);
        }
        const tA = tCands.length ? tCands[Math.floor(_rng() * tCands.length)] : Math.floor(_rng() * pool.length);
        let tB = tA;
        if (_rng() < 0.65) {
            tB = (tA + 1 + Math.floor(_rng() * (pool.length - 1))) % pool.length;
            _hybridPhrasesCount += 1;
        }
        _themeAIdx = tA;
        _themeBIdx = tB;
        _themeHistory = tB !== tA ? [tA, tB] : [tA];
    } else {
        _themeAIdx = 0;
        _themeBIdx = 0;
        _themeHistory = [0];
    }

    // 5. Key Selection: closest Circle-of-Fifths bridge on seamless morphs, or fresh weighted key on session open
    let keyDist = 0;
    if (seamless) {
        const closest = _pickClosestTonalRegion(vibe, prevCof);
        _tonalRegionIdx = closest.idx;
        _cofIndex = closest.cofIdx;
        keyDist = closest.dist;
    } else if (!_isCustomBedActive(vibe.id) && Array.isArray(vibe.tonalRegions) && vibe.tonalRegions.length > 1 && _rng() < 0.45) {
        let totalW = 0;
        for (let i = 0; i < vibe.tonalRegions.length; i++) totalW += (vibe.tonalRegions[i].weight || 0.25);
        let r = _rng() * totalW;
        let pickR = 0;
        for (let i = 0; i < vibe.tonalRegions.length; i++) {
            r -= (vibe.tonalRegions[i].weight || 0.25);
            if (r <= 0) { pickR = i; break; }
        }
        _tonalRegionIdx = pickR;
        _cofIndex = vibe.tonalRegions[pickR].cofIdx;
        keyDist = _cofDistance(prevCof, _cofIndex);
    } else {
        _tonalRegionIdx = 0;
        _cofIndex = vibe.bedRootCofIdx;
        keyDist = _cofDistance(prevCof, _cofIndex);
    }

    _macroTempoShiftBpm = inFlowPlateau
        ? clamp((mov.tempoShift || 0) * 0.45, -0.8, 0.8)
        : clamp(mov.tempoShift || 0, -2.0, 2.0);
    _voicingMidi = _voiceLeadChord((_activeChord || vibe.arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
    _overworldGuitarSwap = false;
    _overworldGraceActive = (vibe.id === 'aperture') && _rng() < 0.45;

    if (avoidLastOpening) {
        _saveLastOpening({
            vibe: vibe.id,
            mov: _movementIdx,
            arc: _arcIdx,
            themeA: _themeAIdx,
            at: Date.now(),
        });
    }
    return { keyDist, mov };
}

function _ensureFreshOpening() {
    if (_freshOpeningSeeded) return;
    _freshOpeningSeeded = true;
    const ctx = _readStudyContext();
    const lastOpen = _loadLastOpening();

    // In unified adaptive mode, choose a fresh context-aware opening territory (never trapped on one intro)
    if (_adaptiveEnabled && !_isCustomBedActive(_vibeId)) {
        const desired = _computeDesiredTerritory(ctx);
        let openId = desired ? desired.vibeId : _vibeId;
        // On calm Void entry, vary opening between natural atmospheric territories across sessions
        if (!ctx.solving && !ctx.isPomoBreak && !ctx.isVault && !ctx.isChubby) {
            const calmPool = ctx.isLateNight
                ? ['solstice', 'aether', 'aperture']
                : ['aperture', 'solstice', 'aether'];
            const freshPool = (lastOpen && lastOpen.vibe)
                ? calmPool.filter((id) => id !== lastOpen.vibe)
                : calmPool;
            if (freshPool.length && _rng() < 0.72) {
                openId = freshPool[Math.floor(_rng() * freshPool.length)];
            }
        }
        _vibeId = _normalizeVibeId(openId);
    }

    _territoryHistory = [_vibeId];
    _territoryEnteredBar = _barCount;
    _territoryNextDriftBar = _barCount + 28 + Math.floor(_rng() * 16);
    _seedFreshTerritory(_vibeId, { seamless: false, avoidLastOpening: true, bar: _barCount, inFlowPlateau: ctx.solving });
    _liveBpm = _targetBpmFor(_vibeId);
    _syncButtonUI();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('hb:vibe-change', {
                detail: { vibe: _vibeId, auto: true, reason: 'fresh-opening' },
            }));
        }
    } catch (_) {}
}

function _maybeDriftTonalRegion(vibe = _vibe(), inFlowPlateau = false) {
    if (!vibe) return false;
    // Strictly key-lock whenever a custom Far-Hall audio bed is loaded for this vibe
    if (_isCustomBedActive(vibe.id)) {
        _tonalRegionIdx = 0;
        if (_cofIndex !== vibe.bedRootCofIdx) {
            _cofIndex = vibe.bedRootCofIdx;
            _voicingMidi = _voiceLeadChord((_activeChord || vibe.arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
        }
        return false;
    }
    const regions = vibe.tonalRegions;
    if (!Array.isArray(regions) || regions.length < 2) return false;
    const driftChance = inFlowPlateau ? 0.34 : 0.48;
    if (_rng() >= driftChance) return false;

    // Gentle gravitational pull home when away, otherwise weighted drift to a closely related key
    let nextIdx = _tonalRegionIdx;
    if (_tonalRegionIdx !== 0 && _rng() < 0.38) {
        nextIdx = 0;
    } else {
        let totalW = 0;
        for (let i = 0; i < regions.length; i++) {
            if (i !== _tonalRegionIdx) totalW += (regions[i].weight || 0.25);
        }
        let r = _rng() * totalW;
        for (let i = 0; i < regions.length; i++) {
            if (i === _tonalRegionIdx) continue;
            r -= (regions[i].weight || 0.25);
            if (r <= 0) { nextIdx = i; break; }
        }
    }
    if (nextIdx === _tonalRegionIdx) return false;
    _tonalRegionIdx = nextIdx;
    _cofIndex = regions[nextIdx].cofIdx;
    _tonalShiftsCount += 1;
    _voicingMidi = _voiceLeadChord((_activeChord || vibe.arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
    return true;
}

function _advanceSuiteMovement(bar, inFlowPlateau = false) {
    const vibe = _vibe();
    const list = SUITE_MOVEMENTS[vibe.id] || SUITE_MOVEMENTS.aperture;
    const recent = _movementHistory.slice(-2);
    const cands = [];
    for (let i = 0; i < list.length; i++) {
        if (!recent.includes(i)) cands.push(i);
    }
    const nextIdx = cands.length ? cands[Math.floor(_rng() * cands.length)] : ((_movementIdx + 1) % list.length);
    _movementIdx = nextIdx;
    _movementHistory.push(nextIdx);
    if (_movementHistory.length > 4) _movementHistory = _movementHistory.slice(-4);
    _movementsVisitedCount += 1;

    const mov = _activeMovement(vibe.id);
    const span = mov.minBars + Math.floor(_rng() * (mov.maxBars - mov.minBars + 1));
    _movementEndBar = bar + span;
    _syncVisualSectionFromMovement();

    // Subtle macro tempo breathing (±1.4 BPM) across movements (restrained during active solving)
    _macroTempoShiftBpm = inFlowPlateau
        ? clamp((mov.tempoShift || 0) * 0.45, -0.8, 0.8)
        : clamp(mov.tempoShift || 0, -2.0, 2.0);

    // Open each new movement on a fresh curated harmonic arc so movements feel like distinct pieces in a suite
    if (Array.isArray(vibe.arcs) && vibe.arcs.length > 1) {
        _arcStepIdx = 0;
        _arcIdx = _pickArcWeighted(vibe, _arcIdx % vibe.arcs.length);
        _arcsVisitedCount += 1;
    }

    // Staggered rotation of ostinato, bass book & groove book across movements
    if (Array.isArray(vibe.ostinatoPatterns) && vibe.ostinatoPatterns.length > 1) {
        _ostinatoIdx = (_ostinatoIdx + 1 + Math.floor(_rng() * (vibe.ostinatoPatterns.length - 1))) % vibe.ostinatoPatterns.length;
    }
    const bassBooks = BASS_GRIDS[vibe.bassStyle];
    if (Array.isArray(bassBooks) && bassBooks.length > 1) {
        _bassBookIdx = (_bassBookIdx + 1 + Math.floor(_rng() * (bassBooks.length - 1))) % bassBooks.length;
    }
    const grooveBooks = GROOVE_BOOKS[vibe.id];
    if (Array.isArray(grooveBooks) && grooveBooks.length > 1) {
        _grooveBookIdx = (_grooveBookIdx + 1 + Math.floor(_rng() * (grooveBooks.length - 1))) % grooveBooks.length;
    }

    // Gentle related-key modulation when no custom Far-Hall bed is loaded
    _maybeDriftTonalRegion(vibe, inFlowPlateau);
    return mov;
}

function _maybeStartClearing(mov, inFlowPlateau = false) {
    if (_barCount < 12) return 0;
    const baseChance = (mov && mov.clearingChance != null) ? mov.clearingChance : 0.55;
    const effChance = inFlowPlateau ? baseChance * 0.72 : baseChance;
    if (_rng() >= effChance) return 0;

    // Natural C418 breathing pause: 4-8 bars in ambient vibes, 2-4 bars in Kinetic or active solving
    const shortBreath = (_vibeId === 'kinetic') || inFlowPlateau;
    const len = shortBreath
        ? (2 + Math.floor(_rng() * 3))
        : (4 + Math.floor(_rng() * 5));
    _clearingBarsRemaining = len;
    _clearingLength = len;
    _clearingsCount += 1;
    _clearingTotalBars += len;
    return len;
}

function _pickArcWeighted(vibe, prevArcIdx) {
    const arcs = vibe.arcs;
    if (!Array.isArray(arcs) || !arcs.length) return 0;
    if (arcs.length === 1) return 0;
    const recent = arcs.length > 3 ? _arcHistory.slice(-2) : [prevArcIdx];
    const candidates = [];
    for (let i = 0; i < arcs.length; i++) {
        if (i !== prevArcIdx && !recent.includes(i)) candidates.push(i);
    }
    const pool = candidates.length ? candidates : arcs.map((_, i) => i).filter((i) => i !== prevArcIdx);
    const chosen = pool[Math.floor(_rng() * pool.length)];
    _arcHistory.push(chosen);
    if (_arcHistory.length > 4) _arcHistory = _arcHistory.slice(-4);
    return chosen;
}

function _advanceArcChord() {
    const v = _vibe();
    const arcs = v.arcs;
    if (!Array.isArray(arcs) || !arcs.length) {
        return _activeChord;
    }
    let arc = arcs[_arcIdx % arcs.length];
    if (_arcStepIdx >= arc.length) {
        _arcStepIdx = 0;
        _arcIdx = _pickArcWeighted(v, _arcIdx % arcs.length);
        arc = arcs[_arcIdx];
        _arcsVisitedCount += 1;
        if (Array.isArray(v.ostinatoPatterns) && v.ostinatoPatterns.length > 1) {
            _ostinatoIdx = (_ostinatoIdx + 1 + Math.floor(_rng() * (v.ostinatoPatterns.length - 1))) % v.ostinatoPatterns.length;
        }
    }
    const target = arc[_arcStepIdx];
    _arcStepIdx += 1;
    _activeChord = target;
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
    return _chapter;
}

// Seed initial harmonic arc, movement span & voice-leading state cleanly
_activeChord = _vibe().arcs[0][0];
_arcStepIdx = 1;
_movementEndBar = _activeMovement().minBars;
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
    const shouldPlay = Boolean(active && _enabled && !(typeof document !== 'undefined' && document.hidden));
    try {
        if (shouldPlay) {
            if (_iosUnlockAudio.paused) {
                const p = _iosUnlockAudio.play();
                if (p && typeof p.catch === 'function') p.catch(() => {});
            }
        } else if (!_iosUnlockAudio.paused) {
            _iosUnlockAudio.pause();
        }
    } catch (_) {}
}

/**
 * Fully release iOS/iPadOS Safari's exclusive 'playback' audio session and silent
 * HTML5 <audio> keepalive so other apps (Spotify, Apple Music, YouTube) play
 * uninterrupted whenever Heartbeat Audio is muted.
 */
function _releaseIosAudioSession({ suspendContext = false } = {}) {
    _iosSessionActivated = false;
    if (_iosUnlockAudio) {
        try {
            _iosUnlockAudio.pause();
            _iosUnlockAudio.currentTime = 0;
            _iosUnlockAudio.removeAttribute('src');
            if (typeof _iosUnlockAudio.load === 'function') _iosUnlockAudio.load();
        } catch (_) {}
        _iosUnlockAudio = null;
    }
    _setIosSessionType('ambient');
    if (suspendContext) {
        try {
            if (_ac && _ac.state === 'running') {
                const p = _ac.suspend();
                if (p && typeof p.catch === 'function') p.catch(() => {});
            }
        } catch (_) {}
        try {
            if (typeof window !== 'undefined' && window.FX && typeof window.FX.suspend === 'function') {
                window.FX.suspend();
            }
        } catch (_) {}
        try {
            if (typeof window !== 'undefined' && window.__jmaxSharedAudio && window.__jmaxSharedAudio.state === 'running') {
                const p = window.__jmaxSharedAudio.suspend();
                if (p && typeof p.catch === 'function') p.catch(() => {});
            }
        } catch (_) {}
    }
}

function _activateIosAudioSession() {
    if (!_enabled) return;
    if (typeof document !== 'undefined' && document.hidden) return;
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
    _reverbConvolver = null;
    _reverbIrBuffer = null;
    _roomSplit = null;
    _bodyPianoConv = null;
    _bodyStringConv = null;
    _bodyWarmConv = null;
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
    _revWowDelay = null;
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
    const secs = 2.75;
    const sr = ac.sampleRate;
    const len = Math.floor(sr * secs);
    const ir = ac.createBuffer(2, len, sr);

    // Rich wooden studio room & concert observatory early reflections (11–78 ms)
    const erL = [0.011, 0.019, 0.031, 0.044, 0.059, 0.074];
    const erR = [0.014, 0.024, 0.036, 0.050, 0.065, 0.079];

    for (let c = 0; c < 2; c++) {
        const data = ir.getChannelData(c);
        const rawBuf = new Float32Array(len);
        const taps = c === 0 ? erL : erR;
        taps.forEach((tapSec, idx) => {
            const pos = Math.floor(tapSec * sr);
            if (pos < len) {
                const sign = ((idx + c) % 2 === 0) ? 1 : -1;
                rawBuf[pos] += sign * 0.28 * Math.pow(0.78, idx);
            }
        });

        let lpWarm = 0, lpAir = 0, hp = 0;
        const hpAlpha = 1 - Math.exp(-2 * Math.PI * 115 / sr);
        for (let i = 0; i < len; i++) {
            const t = i / len;
            const sec = i / sr;
            const bloom = Math.min(1.0, sec / 0.032);
            // Warm wooden room bloom: soft early wood presence melting rapidly into dark golden hall warmth
            const warmEnv = Math.exp(-3.6 * t) * bloom;
            const airEnv = Math.exp(-7.8 * t) * bloom;
            const g1 = (Math.random() + Math.random() + Math.random() - 1.5) * 0.58;
            const g2 = (Math.random() + Math.random() + Math.random() - 1.5) * 0.40;
            const warmIn = rawBuf[i] * 0.85 + g1 * warmEnv;
            const airIn = rawBuf[i] * 0.30 + g2 * airEnv;

            const warmDamp = (c === 0 ? 0.22 : 0.20) * Math.pow(1 - t, 1.45) + 0.036;
            const airDamp = (c === 0 ? 0.42 : 0.39) * Math.pow(1 - t, 2.0) + 0.055;
            lpWarm += (warmIn - lpWarm) * warmDamp;
            lpAir += (airIn - lpAir) * airDamp;
            const combined = lpWarm * 0.86 + lpAir * 0.22;
            hp += (combined - hp) * hpAlpha;
            const fadeOut = i > len - sr * 0.26 ? (len - i) / (sr * 0.26) : 1.0;
            data[i] = (combined - hp) * 1.18 * fadeOut;
        }
    }
    conv.buffer = ir;
    return conv;
}

function _makeTapeCurve() {
    // Authentic always-on analog tape/console harmonic warmth (subtle even-order 2nd + soft odd 3rd saturation, strictly DC-zeroed)
    const n = 2048;
    const curve = new Float32Array(n);
    const drive = 1.45;
    const denom = Math.tanh(drive);
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        const asym = x + 0.095 * x * x;
        curve[i] = Math.tanh(asym * drive) / denom;
    }
    const zeroBias = curve[n >> 1];
    for (let i = 0; i < n; i++) {
        curve[i] = clamp(curve[i] - zeroBias, -1, 1);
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
 * Inspect live app & problem-solving state without creating hard circular imports:
 *   - solving: #practice-modal is open and current question is not yet submitted
 *   - postSolve: #practice-modal is open and user is reviewing submitted answer
 *   - cocoon: 0..1 deep-think depth ramping smoothly from 60s -> 150s on a hard question
 *   - bloom: 0..1 decaying harmonic lift after cracking a question
 *   - intensity / hardcore / isVault / isPomoBreak / isChubby / isDashboard / isLateNight
 */
function _readStudyContext() {
    let solving = false;
    let postSolve = false;
    let questionSecs = 0;
    let streak = 0;
    let intensity = 72;
    let hardcore = false;
    let isVault = false;
    let isPomoBreak = false;
    let isChubby = false;
    let isDashboard = false;
    let inVoid = true;
    let isChapters = false;
    try {
        if (typeof document !== 'undefined' && document.body) {
            const bc = document.body.classList;
            inVoid = bc.contains('hb-void-active');
            isChapters = bc.contains('hb-chapters-void') || bc.contains('hb-qbank-void');
            isChubby = bc.contains('chubby-open');
            const errView = document.getElementById('view-errors');
            isVault = bc.contains('hb-vault-void') || Boolean(errView && errView.classList.contains('active'));
            const dashView = document.getElementById('view-dashboard');
            const setView = document.getElementById('view-settings');
            isDashboard = Boolean((dashView && dashView.classList.contains('active')) || (setView && setView.classList.contains('active')));

            const pm = document.getElementById('practice-modal');
            if (pm && pm.classList && pm.classList.contains('active')) {
                const st = (typeof window !== 'undefined' && window.AppState) ? window.AppState : null;
                const idx = st ? (st.currentPracticeIndex || 0) : 0;
                const submitted = Boolean(st && st.practiceSubmittedFlags && st.practiceSubmittedFlags[idx]);
                solving = !submitted;
                postSolve = submitted;
                questionSecs = st ? Math.max(0, Number(st.practiceSeconds) || 0) : 0;
                streak = st ? Math.max(0, Number(st.practiceCorrectStreak) || 0) : 0;
                if (st && st.practiceMode === 'hardcore') hardcore = true;
            }
        }
        if (typeof window !== 'undefined') {
            if (typeof window.__getFlowSliderState === 'function') {
                const fs = window.__getFlowSliderState();
                if (fs && Number.isFinite(fs.value)) intensity = fs.value;
                if (fs && fs.zone === 'hardcore') hardcore = true;
            } else if (window.AppState && Number.isFinite(window.AppState.flowSlider)) {
                intensity = window.AppState.flowSlider;
            }
            if (intensity >= 90) hardcore = true;
            if (window.__pomodoro && typeof window.__pomodoro.getPhase === 'function') {
                isPomoBreak = String(window.__pomodoro.getPhase() || '').toUpperCase() === 'BREAK';
            }
        }
    } catch (_) {}

    const hour = new Date().getHours();
    const isLateNight = hour >= 22 || hour < 5;
    const cocoon = solving ? clamp((questionSecs - 60) / 90, 0, 1) : 0;
    const nowMs = Date.now();
    const bloom = (_solveBloomUntil > nowMs)
        ? clamp(((_solveBloomUntil - nowMs) / 4500) * _solveBloomStrength, 0, 1)
        : 0;
    _lastCocoonLevel = cocoon;
    _lastSolvingActive = solving;

    let activityTag = 'void';
    if (isPomoBreak) activityTag = 'break';
    else if (isChubby) activityTag = 'chubby';
    else if (solving && (questionSecs >= 70 || (isVault && questionSecs >= 45))) activityTag = 'deep-think';
    else if (solving && (hardcore || streak >= 2 || (intensity >= 78 && questionSecs >= 16))) activityTag = 'momentum';
    else if (solving) activityTag = 'solving';
    else if (postSolve) activityTag = 'review';
    else if (isVault) activityTag = 'vault';
    else if (isDashboard) activityTag = 'analytics';
    else if (isChapters) activityTag = 'chapters';
    else if (isLateNight) activityTag = 'night-void';
    _lastActivityTag = activityTag;

    return {
        solving, postSolve, questionSecs, streak, cocoon, bloom,
        intensity, hardcore, isVault, isPomoBreak, isChubby, isDashboard,
        inVoid, isChapters, isLateNight, activityTag,
    };
}

function _computeDesiredTerritory(ctx) {
    if (!ctx) return { vibeId: 'aperture', reason: 'void' };
    if (ctx.isPomoBreak) return { vibeId: 'solstice', reason: 'break' };
    if (ctx.isChubby) return { vibeId: 'solstice', reason: 'chubby' };
    if (ctx.solving && (ctx.questionSecs >= 70 || (ctx.isVault && ctx.questionSecs >= 45))) {
        return { vibeId: 'aether', reason: 'deep-think' };
    }
    if (ctx.solving && (ctx.hardcore || ctx.streak >= 2 || (ctx.intensity >= 78 && ctx.questionSecs >= 16))) {
        return { vibeId: 'kinetic', reason: 'momentum' };
    }
    if (ctx.solving) return { vibeId: 'aperture', reason: 'solving' };
    if (ctx.postSolve) return { vibeId: 'solstice', reason: 'review' };
    if (ctx.isVault) return { vibeId: 'aether', reason: 'vault' };
    if (ctx.isDashboard) return { vibeId: 'solstice', reason: 'analytics' };
    return ctx.isLateNight
        ? { vibeId: 'solstice', reason: 'night-void' }
        : { vibeId: 'aperture', reason: 'void' };
}

function _pickOrganicNextTerritory(curId, ctx) {
    // Calm/cocoon/night stays spacious (no sudden percussion shock); active/daytime weaves all 4 territories
    const calmOnly = Boolean(ctx && (ctx.cocoon > 0.45 || ctx.isPomoBreak || ctx.isLateNight || ctx.isVault));
    const pool = calmOnly
        ? ['aperture', 'solstice', 'aether']
        : ['aperture', 'solstice', 'aether', 'kinetic'];
    const recent = _territoryHistory.slice(-2);
    let cands = pool.filter((id) => id !== curId && !recent.includes(id));
    if (!cands.length) cands = pool.filter((id) => id !== curId);
    if (!cands.length) return curId;
    return cands[Math.floor(_rng() * cands.length)];
}

function _evaluateAdaptiveDirector(bar, studyCtx) {
    if (!_adaptiveEnabled || _isCustomBedActive(_vibeId)) return;
    if (_pactPreviewActive || _recapDuckActive) return;
    if (_pendingTerritory || _pendingTerritoryAfterClearing) return;
    if (bar < _userSteerUntilBar) return;

    const nowMs = Date.now();
    const desired = _computeDesiredTerritory(studyCtx);

    // 1. Activity-driven territory morph (restrained 9-second stability gate prevents twitching)
    if (desired && desired.vibeId !== _vibeId && (bar - _territoryEnteredBar) >= 6) {
        if (!_candidateTerritory || _candidateTerritory.vibeId !== desired.vibeId) {
            _candidateTerritory = { vibeId: desired.vibeId, reason: desired.reason, sinceMs: nowMs };
        } else if ((nowMs - _candidateTerritory.sinceMs) >= ADAPTIVE_HYSTERESIS_MS) {
            _pendingTerritory = { vibeId: desired.vibeId, reason: desired.reason, skipClearing: false };
            _candidateTerritory = null;
            return;
        }
    } else {
        _candidateTerritory = null;
    }

    // 2. Organic macro journey drift even when staying in the same activity for 28-44 bars
    if (bar >= _territoryNextDriftBar && bar >= _movementEndBar) {
        const nextOrg = _pickOrganicNextTerritory(_vibeId, studyCtx);
        if (nextOrg && nextOrg !== _vibeId) {
            _pendingTerritory = { vibeId: nextOrg, reason: 'journey-drift', skipClearing: false };
        } else {
            _territoryNextDriftBar = bar + 28 + Math.floor(_rng() * 16);
        }
    }
}

function _rampDspForTerritory(vibe, rampSecs = 2.2) {
    if (!_ac || !_graphBuilt || !vibe) return;
    const now = _ac.currentTime;
    const step = _stepSecs();
    try {
        if (_atmosGain) _rampParam('atmos', _atmosGain.gain, vibe.atmosLevel, now, rampSecs, 0.001);
        if (_atmosLpA) _rampParam('atmosLpA', _atmosLpA.frequency, _nyquistSafe(_ac, vibe.atmosCutoff), now, rampSecs, 1);
        if (_atmosLpB) _rampParam('atmosLpB', _atmosLpB.frequency, _nyquistSafe(_ac, vibe.atmosCutoff * 1.18), now, rampSecs, 1);
        if (_neuralAmOsc) _rampParam('amHz', _neuralAmOsc.frequency, vibe.neuralAmHz, now, rampSecs, 0.01);
        if (_reverbWet && now >= _wetDipUntil) _rampParam('revWet', _reverbWet.gain, vibe.reverbWet, now, rampSecs, 0.001);
        if (_delayWet && now >= _wetDipUntil) _rampParam('delWet', _delayWet.gain, vibe.delayWet, now, rampSecs, 0.001);
        if (_delayL) _rampParam('delL', _delayL.delayTime, clamp(step * 3, 0.06, 1.45), now, Math.min(rampSecs, 0.9), 0.001);
        if (_delayR) _rampParam('delR', _delayR.delayTime, clamp(step * 3, 0.06, 1.45), now, Math.min(rampSecs, 0.9), 0.001);
        if (_tapeDrive) _tapeDrive.curve = _makeTapeCurve();
    } catch (_) {}
}

function _commitSeamlessTerritoryMorph(nextId, bar, inFlowPlateau, reason = 'adaptive') {
    const cleanId = _normalizeVibeId(nextId);
    const vibe = VIBES[cleanId] || VIBES.aperture;
    _vibeId = cleanId;
    _territoryEnteredBar = bar;
    _territoryNextDriftBar = bar + 28 + Math.floor(_rng() * 16);
    _territoriesVisitedCount += 1;
    _territoryMorphsCount += 1;
    _territoryHistory.push(cleanId);
    if (_territoryHistory.length > 5) _territoryHistory = _territoryHistory.slice(-5);

    _seedFreshTerritory(cleanId, { seamless: true, avoidLastOpening: false, bar, inFlowPlateau });
    _nextPadBar = bar;
    _nextChordBar = bar;
    _pendingTerritory = null;
    _pendingTerritoryAfterClearing = null;
    _candidateTerritory = null;

    _rampDspForTerritory(vibe, 2.2);
    _applyHealthModulation();
    _syncButtonUI();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('hb:vibe-change', {
                detail: { vibe: _vibeId, auto: reason !== 'user-steer', reason },
            }));
        }
    } catch (_) {}
    return vibe;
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

    // Warm Ribbon-Mic Studio Mastering EQ chain: rich wooden chest + silky analog rolloff
    _toneFilter = ac.createBiquadFilter();
    _toneFilter.type = 'lowpass';
    _toneFilter.frequency.value = _nyquistSafe(ac, 5400);
    _toneFilter.Q.value = 0.52;

    const subGuard = ac.createBiquadFilter();
    subGuard.type = 'highpass';
    subGuard.frequency.value = 32;
    subGuard.Q.value = 0.55;

    _warmthEq = ac.createBiquadFilter();
    _warmthEq.type = 'peaking';
    _warmthEq.frequency.value = 165;
    _warmthEq.Q.value = 0.65;
    _warmthEq.gain.value = 2.8; // rich wooden instrument chest warmth (piano soundboard, cello maple, guitar body, Rhodes)

    const clarityDip = ac.createBiquadFilter();
    clarityDip.type = 'peaking';
    clarityDip.frequency.value = 380;
    clarityDip.Q.value = 1.1;
    clarityDip.gain.value = -0.8; // gentle upper-boxiness cleanup while preserving 150-320 Hz wood warmth

    const fatigueNotch = ac.createBiquadFilter();
    fatigueNotch.type = 'peaking';
    fatigueNotch.frequency.value = 3200;
    fatigueNotch.Q.value = 0.78;
    fatigueNotch.gain.value = -2.2; // velvet comfort dip removing all digital/MP3 upper-mid glare

    const airShelf = ac.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.value = 4800;
    airShelf.gain.value = -3.2; // warm ribbon-mic silky top rolloff

    const tapePre = ac.createGain();
    tapePre.gain.value = 1.45;
    _tapeDrive = ac.createWaveShaper();
    _tapeDrive.curve = _makeTapeCurve();
    try { _tapeDrive.oversample = '2x'; } catch (_) {}
    const tapePost = ac.createGain();
    tapePost.gain.value = 0.74;

    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 2.8;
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

    // Dedicated SFX bus balanced cleanly against the upgraded studio music bed
    _sfxBus = ac.createGain();
    _sfxBus.gain.value = 0.44;
    _sfxBus.connect(_warmthEq);

    // 1. Rapid Neural AM Focus Bus (phase-coherent 10-16.5 Hz AM woven ONLY into stereo hall/pad/shimmer)
    // Modulates gain smoothly around (1 - depth/2) ± (depth/2) -> zero harsh binaural whine, zero bass wobble.
    _neuralAmBus = ac.createGain();
    const initAmDepth = _focusAmEnabled ? 0.055 : 0.0;
    _neuralAmBus.gain.value = 1.0 - initAmDepth * 0.5;

    _neuralAmOsc = ac.createOscillator();
    _neuralAmOsc.type = 'sine';
    _neuralAmOsc.frequency.value = v.neuralAmHz;

    _neuralAmDepthGain = ac.createGain();
    _neuralAmDepthGain.gain.value = initAmDepth * 0.5;
    _neuralAmOsc.connect(_neuralAmDepthGain).connect(_neuralAmBus.gain);
    _neuralAmOsc.start();
    _neuralAmBus.connect(_duckBus);

    // Clean dry depth buses (built before hall reverb so reverb routes into _farBus for true 3D HRTF wrap!)
    _closeBus = ac.createGain();
    _closeBus.gain.value = 1.0;
    _closeBus.connect(_duckBus);

    _midBus = ac.createGain();
    _midBus.gain.value = 1.0;
    _midBus.connect(_duckBus);

    _farBus = ac.createGain();
    _farBus.gain.value = 1.0;

    // 2. Lush 3.0s Wooden Concert Hall Convolver (wired below into Stereo + 3D HRTF room split)
    const reverb = _createVelvetHallReverb(ac);
    _reverbConvolver = reverb;
    _reverbIrBuffer = reverb.buffer;
    _reverbWet = ac.createGain();
    _reverbWet.gain.value = v.reverbWet;
    _reverbSend = ac.createGain();
    _reverbSend.gain.value = 0.90;
    _reverbSend.connect(reverb);
    reverb.connect(_reverbWet);

    // 2b. Passive UI Chime Shimmer Send (zero-CPU route into Concert Hall; no idle LFO oscillators)
    _shimmerSend = ac.createGain();
    _shimmerSend.gain.value = 0.85;
    _shimmerWet = ac.createGain();
    _shimmerWet.gain.value = 0.28;
    const shimBp = ac.createBiquadFilter();
    shimBp.type = 'bandpass';
    shimBp.frequency.value = 2100;
    shimBp.Q.value = 0.65;
    _shimmerSend.connect(shimBp).connect(_shimmerWet).connect(reverb);

    // 3. True Stereo L/R Ping-Pong Dotted-Eighth Tape Delay (ChannelMergerNode — true stereo!)
    _delaySend = ac.createGain();
    _delaySend.gain.value = 0.84;
    _delayWet = ac.createGain();
    _delayWet.gain.value = v.delayWet;

    _delayL = ac.createDelay(1.5);
    _delayR = ac.createDelay(1.5);
    _delayL.delayTime.value = clamp(step * 3, 0.06, 1.45);
    _delayR.delayTime.value = clamp(step * 3, 0.06, 1.45);

    const delayHp = ac.createBiquadFilter();
    delayHp.type = 'highpass';
    delayHp.frequency.value = 240;
    const delayLp = ac.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = _nyquistSafe(ac, 2500);
    const delayFb = ac.createGain();
    delayFb.gain.value = 0.26;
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

    // Persistent-bus 3D Chamber Space (HRTF) on _farBus + Hall Reverb + Ping-Pong Delay — zero per-note panner allocation
    _roomStereoGain = ac.createGain();
    _roomStereoGain.gain.value = _spatial3d ? 0.0001 : 1.0;
    _room3dGain = ac.createGain();
    _room3dGain.gain.value = _spatial3d ? 0.78 : 0.0001;
    _roomPanL = _createHrtfPanner(ac, -2.1, 0.25, -1.7);
    _roomPanR = _createHrtfPanner(ac, 2.1, 0.25, -1.7);
    const roomSplit = ac.createChannelSplitter(2);
    _roomSplit = roomSplit;
    // Subtle analog tape wow/drift on the hall reverb bus ONLY (0.34 Hz ±0.55 ms -> warm organic room depth, zero dry phasing)
    const revWowDelay = ac.createDelay(0.05);
    revWowDelay.delayTime.value = 0.008;
    _revWowDelay = revWowDelay;
    const revWowOsc = ac.createOscillator();
    const revWowG = ac.createGain();
    revWowOsc.type = 'sine';
    revWowOsc.frequency.value = 0.34;
    revWowG.gain.value = 0.00055;
    revWowOsc.connect(revWowG).connect(revWowDelay.delayTime);
    revWowOsc.start();

    _farBus.connect(_roomStereoGain).connect(_neuralAmBus);
    _farBus.connect(roomSplit);
    _reverbWet.connect(revWowDelay);
    revWowDelay.connect(_roomStereoGain);
    revWowDelay.connect(roomSplit);
    _delayWet.connect(_roomStereoGain);
    _delayWet.connect(roomSplit);
    roomSplit.connect(_roomPanL, 0);
    roomSplit.connect(_roomPanR, 1);
    _roomPanL.connect(_room3dGain);
    _roomPanR.connect(_room3dGain);
    _room3dGain.connect(_neuralAmBus);

    // Far bus stays clean without double-sending into room reverb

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

    // Warm 115 ms wooden soundboard, cello body & pine cabinet Convolver buses (genuinely audible wood resonance!)
    const _wireBodySend = (kind) => {
        const send = ac.createGain();
        send.gain.value = 0.65;
        const conv = createBodyConvolver(ac, kind);
        const bodyLp = ac.createBiquadFilter();
        bodyLp.type = 'lowpass';
        bodyLp.frequency.value = _nyquistSafe(ac, 2100);
        bodyLp.Q.value = 0.55;
        const wet = ac.createGain();
        wet.gain.value = 0.34;
        send.connect(conv).connect(bodyLp).connect(wet);
        wet.connect(_duckBus);
        return { send, conv };
    };
    const _bp = _wireBodySend('soundboard');
    _bodyPianoSend = _bp.send;
    _bodyPianoConv = _bp.conv;
    const _bs = _wireBodySend('celloBody');
    _bodyStringSend = _bs.send;
    _bodyStringConv = _bs.conv;
    const _bw = _wireBodySend('warmCab');
    _bodyWarmSend = _bw.send;
    _bodyWarmConv = _bw.conv;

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
    clarityDip.connect(fatigueNotch);
    fatigueNotch.connect(airShelf);
    airShelf.connect(tapePre);
    tapePre.connect(_tapeDrive);
    _tapeDrive.connect(tapePost);
    tapePost.connect(comp);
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

/** Organic Felt-Mallet Acoustic Kick & Subtle Studio Room Breath. */
function _schedSubThump(ac, time, vel, duckAmount, levelScale = 1.0) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const out = _subDirectBus || _toneFilter;

    // 1. Tight warm acoustic low-end punch (balanced with bass & mids, zero boomy sub bloat)
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.075);

    const peak = clamp(0.115 * vel * levelScale, 0.001, 0.165);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.009);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(g).connect(out);

    _autoDisconnect(osc, [osc, g]);
    osc.start(t);
    osc.stop(t + 0.22);

    // 2. Warm felt-beater acoustic bass drum sample
    if (_instruments) {
        _instruments.playFoley({
            id: 'kick',
            time: t,
            amp: clamp(0.135 * vel * levelScale, 0.002, 0.20),
            lpFreq: 1350,
            pitchJitter: 0.015,
            destinations: {
                dry: out,
                dryGain: 0.94,
                rev: _reverbSend,
                revGain: 0.08,
            },
        });
    }

    // Subtle breath only (never audible club pumping)
    if (_duckBus && duckAmount > 0.02) {
        const floor = clamp(1.0 - duckAmount * 0.36 * vel, 0.90, 0.99);
        try {
            const cur = clamp(Number.isFinite(_duckBus.gain.value) ? _duckBus.gain.value : 1.0, 0.15, 1.0);
            _duckBus.gain.cancelScheduledValues(t);
            _duckBus.gain.setValueAtTime(cur, t);
            _duckBus.gain.linearRampToValueAtTime(floor, t + 0.014);
            _duckBus.gain.linearRampToValueAtTime(1.0, t + 0.20);
        } catch (_) {}
    }
}

/** Acoustic Cello/Upright Pizzicato + Warm Rounded Sub-Bass Foundation. */
function _schedRollingBass(ac, time, midi, dur, vel, filterOpen = 0.5, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    const freq = midiToFreq(midi);

    // 1. Warm rounded low-passed sine foundation
    const sub = ac.createOscillator();
    const lp = ac.createBiquadFilter();
    const g = ac.createGain();

    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(_nyquistSafe(ac, 155), t);
    lp.Q.value = 0.55;

    const peak = clamp(0.068 * vel, 0.001, 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sub.connect(lp).connect(g).connect(_closeBus || _duckBus);
    _autoDisconnect(sub, [sub, lp, g]);
    sub.start(t);
    sub.stop(t + dur + 0.03);

    // 2. Real acoustic upright pizzicato (or deep warm bowed cello pedal for Overworld/The End)
    if (_instruments) {
        if (ensemble === 'chamberStrings' || ensemble === 'feltChamber') {
            _instruments.playBowedEnsembleNote({
                midi: midi + 12,
                time: t,
                dur: Math.max(1.8, dur * 1.35),
                vel: clamp(vel * 0.80, 0.15, 0.98),
                amp: 0.095,
                atk: 0.36,
                rel: 0.75,
                pan: -0.08,
                filterLift: filterOpen * 0.65,
                vibrato: false,
                destinations: {
                    dry: _closeBus || _duckBus,
                    dryGain: 0.82,
                    body: _bodyStringSend,
                    bodyGain: 0.45,
                    rev: _reverbSend,
                    revGain: 0.22,
                },
            });
        } else {
            _instruments.playZoneNote({
                bank: 'pizzBass',
                midi,
                time: t + 0.004,
                dur: Math.max(0.38, dur * 1.12),
                vel: clamp(vel, 0.15, 1.15),
                amp: 0.215,
                atk: 0.009,
                rel: Math.min(0.34, dur * 0.48),
                pan: ensemble === 'goldenStudio' ? -0.12 : 0.08,
                lpFreq: 920 + filterOpen * 620,
                destinations: {
                    dry: _closeBus || _duckBus,
                    dryGain: 0.92,
                    body: _bodyStringSend,
                    bodyGain: 0.48,
                    rev: _reverbSend,
                    revGain: 0.10,
                },
            });
        }
    }
}

/**
 * Expressive Chamber Ensemble Chords (Rolled Felt Piano / Bowed Cello Strings /
 * Strummed Nylon Guitar / Suitcase MkI Vintage Rhodes).
 */
function _schedEnsembleChord(ac, time, midiNotes, durSecs, level = 1.0, filterLift = 0.7, fastFirstBar = false, ensemble = 'feltChamber', cocoon = 0) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const pans = [-0.68, 0.64, -0.36, 0.46];
    const voiceContour = [0.80, 0.74, 0.88, 1.00];
    const rollStep = ensemble === 'chamberStrings'
        ? 0.105
        : (ensemble === 'acousticMomentum' ? 0.018 : (ensemble === 'feltChamber' ? 0.038 : 0.028));
    const isDownRoll = _chapter === 'exhale';

    // Subtle upright damper pedal breath on intimate piano/Rhodes chord changes
    if (_instruments && cocoon < 0.5 && (ensemble === 'feltChamber' || ensemble === 'goldenStudio')) {
        _instruments.playFoley({
            id: 'pedal',
            time: t,
            amp: clamp(0.024 * level, 0.002, 0.036),
            pan: -0.16,
            lpFreq: 1500,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.72,
                rev: _reverbSend,
                revGain: 0.36,
            },
        });
    }

    midiNotes.forEach((midi, idx) => {
        const orderIdx = isDownRoll ? (midiNotes.length - 1 - idx) : idx;
        const noteTime = t + orderIdx * rollStep + (_rng() - 0.5) * 0.008;
        const benchPan = clamp((midi - 58) / 22, -0.52, 0.52);
        const panVal = clamp(pans[idx % pans.length] * 0.55 + benchPan * 0.45, -0.78, 0.78);
        const vel = clamp(level * voiceContour[idx % voiceContour.length], 0.08, 1.20);

        if (_instruments && ensemble === 'feltChamber') {
            const owSec = OVERWORLD_SECTIONS[_overworldSectionIdx] || 'soloPiano';
            const pianoAmp = owSec === 'quietExhale' ? 0.145 : (owSec === 'soloPiano' ? 0.195 : 0.175);
            const pianoCut = (owSec === 'quietExhale' ? 1850 : 2150) + filterLift * 1050;
            // Intimate rolled Felt Piano with warm wooden soundboard resonance & felt hammer touch
            _instruments.playZoneNote({
                bank: 'feltPiano',
                midi,
                time: noteTime,
                dur: Math.min(durSecs * 1.08, 6.0),
                vel,
                amp: pianoAmp,
                atk: 0.012,
                rel: 2.0,
                pan: clamp(panVal * 0.92, -0.66, 0.66),
                lpFreq: pianoCut,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyPianoSend,
                    bodyGain: 0.52,
                    rev: _reverbSend,
                    revGain: 0.36,
                },
            });
            // Warm continuous cello sustain underneath Overworld chords (gentle single pedal always, lush 2-voice choir in celloBloom)
            const playCello = (owSec === 'celloBloom' && (idx === 0 || idx === 2 || idx === 3))
                || (idx === 0)
                || (owSec === 'arpeggioFlow' && idx === 2);
            if (playCello) {
                const isBassPedal = idx === 0;
                _instruments.playBowedEnsembleNote({
                    midi: isBassPedal ? midi - 12 : midi,
                    time: t + 0.12 + idx * 0.08,
                    dur: durSecs * 1.10,
                    vel: vel * (owSec === 'celloBloom' ? 0.84 : (owSec === 'soloPiano' ? 0.44 : 0.62)),
                    amp: owSec === 'celloBloom' ? 0.095 : (owSec === 'soloPiano' ? 0.062 : 0.075),
                    atk: fastFirstBar ? Math.min(1.1, durSecs * 0.20) : Math.min(2.1, durSecs * 0.30),
                    rel: Math.min(2.8, durSecs * 0.34),
                    pan: panVal * 0.82,
                    filterLift: filterLift * 0.78,
                    choir: owSec === 'celloBloom',
                    vibrato: false,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.84,
                        body: _bodyStringSend,
                        bodyGain: 0.24,
                        rev: _reverbSend,
                        revGain: 0.38,
                    },
                });
            }
            return;
        }

        if (_instruments && ensemble === 'chamberStrings') {
            const endSec = END_SECTIONS[_endSectionIdx] || 'openingPiano';
            // Lazy, unhurried cinematic felt-piano roll (spread ~105ms per voice like a human film pianist)
            const lazyPianoTime = t + orderIdx * (0.105 + _rng() * 0.025);
            if (endSec !== 'endPoemFade' || idx === 0 || idx === 2 || idx === 3) {
                _instruments.playZoneNote({
                    bank: 'feltPiano',
                    midi,
                    time: lazyPianoTime,
                    dur: Math.min(durSecs * 1.12, 6.2),
                    vel: vel * (endSec === 'openingPiano' ? 1.02 : 0.86),
                    amp: endSec === 'openingPiano' ? 0.195 : 0.158,
                    atk: 0.014,
                    rel: 2.3,
                    pan: clamp(panVal * 0.94, -0.68, 0.68),
                    lpFreq: 2050 + filterLift * 1050,
                    destinations: {
                        dry: _midBus || _duckBus,
                        dryGain: 0.84,
                        body: _bodyPianoSend,
                        bodyGain: 0.54,
                        rev: _reverbSend,
                        revGain: 0.42,
                        del: _delaySend,
                        delGain: 0.12,
                    },
                });
            }
            // Seamless overlapping Alpha/Dreiton film-score string choir swells (pitch-safe cello + lush upper string bloom)
            if ((endSec === 'openingPiano' || endSec === 'endPoemFade') && idx === 1) return;
            const stringAmp = endSec === 'cinematicPeak' ? 0.135 : (endSec === 'stringSwell' ? 0.118 : 0.088);
            const swellDur = durSecs * 1.20;
            _instruments.playBowedEnsembleNote({
                midi: idx === 0 ? midi - 12 : (idx === 3 && endSec === 'cinematicPeak' ? midi + 12 : midi),
                time: t + 0.14 + idx * 0.11,
                dur: swellDur,
                vel: vel * (idx === 3 ? 0.78 : 0.96),
                amp: stringAmp,
                atk: fastFirstBar ? Math.min(1.4, swellDur * 0.22) : Math.min(3.0, swellDur * 0.34),
                rel: Math.min(3.8, swellDur * 0.38),
                pan: panVal * 0.94,
                filterLift: filterLift * (endSec === 'cinematicPeak' ? 0.95 : 0.78),
                choir: true,
                vibrato: false,
                destinations: {
                    dry: _farBus || _neuralAmBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyStringSend,
                    bodyGain: 0.24,
                    rev: _reverbSend,
                    revGain: 0.44,
                },
            });
            return;
        }

        if (_instruments && ensemble === 'acousticMomentum') {
            const rsSec = REDSTONE_SECTIONS[_redstoneSectionIdx] || 'marimbaPulse';
            const guitarAmp = rsSec === 'guitarBreakdown' ? 0.185 : 0.162;
            // Wide stereo strummed Spanish Nylon Guitar Chord + subtle cello warmth
            _instruments.playZoneNote({
                bank: 'nylonGuitar',
                midi,
                time: noteTime,
                dur: Math.min(durSecs, 3.4),
                vel,
                amp: guitarAmp,
                atk: 0.007,
                rel: 1.05,
                pan: clamp(pans[idx % pans.length] * 0.95, -0.68, 0.68),
                lpFreq: 2250 + filterLift * 1250,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyWarmSend,
                    bodyGain: 0.50,
                    rev: _reverbSend,
                    revGain: 0.26,
                    del: _delaySend,
                    delGain: 0.16,
                },
            });
            const playGlueCello = (rsSec === 'clockworkDrive' && (idx === 0 || idx === 2))
                || ((rsSec === 'fullCircuit' || rsSec === 'guitarBreakdown') && idx === 0);
            if (playGlueCello) {
                _instruments.playBowedEnsembleNote({
                    midi: idx === 0 ? midi - 12 : midi,
                    time: t + idx * 0.08,
                    dur: durSecs * 0.98,
                    vel: vel * 0.64,
                    amp: rsSec === 'clockworkDrive' ? 0.072 : 0.056,
                    atk: fastFirstBar ? 0.75 : 1.4,
                    rel: 1.8,
                    pan: panVal * 0.85,
                    filterLift: filterLift * 0.74,
                    choir: rsSec === 'clockworkDrive',
                    vibrato: false,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.80,
                        body: _bodyStringSend,
                        bodyGain: 0.22,
                        rev: _reverbSend,
                        revGain: 0.30,
                    },
                });
            }
            return;
        }

        if (_instruments && ensemble === 'goldenStudio') {
            const lnSec = LANTERN_SECTIONS[_lanternSectionIdx] || 'hearthGroove';
            const rhodesAmp = lnSec === 'midnightEmber' ? 0.118 : 0.138;
            // Rolled 1973 Suitcase MkI Vintage Rhodes with lush stereo autopan + warm cello breath
            _instruments.playRhodesNote({
                midi,
                time: noteTime,
                dur: Math.min(durSecs * 1.06, 4.8),
                vel,
                amp: rhodesAmp,
                pan: clamp(pans[idx % pans.length] * 0.85, -0.66, 0.66),
                tremolo: idx >= 1,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.84,
                    body: _bodyWarmSend,
                    bodyGain: 0.52,
                    rev: _reverbSend,
                    revGain: 0.32,
                    del: _delaySend,
                    delGain: 0.14,
                },
            });
            const playLanternCello = (lnSec === 'midnightEmber' && (idx === 0 || idx === 2))
                || ((lnSec === 'hearthGroove' || lnSec === 'wetHandsPiano') && idx === 0);
            if (playLanternCello) {
                _instruments.playBowedEnsembleNote({
                    midi: idx === 0 ? midi - 12 : midi,
                    time: t + idx * 0.09,
                    dur: durSecs * 1.02,
                    vel: vel * (lnSec === 'midnightEmber' ? 0.74 : 0.56),
                    amp: lnSec === 'midnightEmber' ? 0.076 : 0.058,
                    atk: fastFirstBar ? 0.9 : 1.9,
                    rel: 2.4,
                    pan: panVal * 0.84,
                    filterLift: filterLift * 0.72,
                    choir: lnSec === 'midnightEmber',
                    vibrato: false,
                    destinations: {
                        dry: _farBus || _neuralAmBus || _duckBus,
                        dryGain: 0.80,
                        body: _bodyStringSend,
                        bodyGain: 0.22,
                        rev: _reverbSend,
                        revGain: 0.34,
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

    // Raw high-octave sine shimmer oscillators removed to prevent high-register ear fatigue
}

/** Vibe-specific acoustic lead motif voice (Felt Piano / Concert Harp / Marimba+Guitar / Vintage Tine Rhodes). */
function _schedMotifVoice(ac, time, freq, vel, panPos, timbre, filterOpen = 0.7, opts = {}) {
    const t = Math.max(ac.currentTime + 0.004, time);
    const midi = _freqToMidiFloat(freq);
    const vNorm = clamp(vel, 0.05, 1.35);
    const softness = clamp(opts && opts.softness != null ? opts.softness : 1.0, 1.0, 4.5);
    const durOverride = (opts && opts.dur > 0) ? opts.dur : null;
    const ampMul = (opts && opts.ampMul != null) ? opts.ampMul : 1.0;
    const mMidi = (opts && opts.foldRange) ? _foldMidiRange(midi, 52, ((opts && opts.maxMidi) || 78) + 2) : midi;

    if (_instruments) {
        if (timbre === 'feltPiano' || timbre === 'prophetPluck') {
            const benchPan = clamp((mMidi - 60) / 24, -0.45, 0.45);
            _instruments.playZoneNote({
                bank: 'feltPiano',
                midi: mMidi,
                time: t,
                dur: durOverride || 2.5,
                vel: vNorm,
                amp: 0.195 * ampMul,
                atk: clamp(0.011 * softness, 0.008, 0.048),
                rel: 1.05,
                pan: clamp(panPos * 0.55 + benchPan * 0.45, -0.68, 0.68),
                lpFreq: (2250 + filterOpen * 1250) / Math.pow(softness, 0.32),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.88,
                    body: _bodyPianoSend,
                    bodyGain: 0.50,
                    rev: _reverbSend,
                    revGain: 0.34,
                    del: _delaySend,
                    delGain: 0.16,
                },
            });
            return;
        }

        if (timbre === 'nylonGuitar') {
            _instruments.playZoneNote({
                bank: 'nylonGuitar',
                midi: mMidi,
                time: t,
                dur: durOverride || 2.5,
                vel: vNorm,
                amp: 0.205 * ampMul,
                atk: clamp(0.008 * softness, 0.006, 0.042),
                rel: 1.05,
                pan: clamp(panPos * 1.9, -0.72, 0.72),
                lpFreq: (2400 + filterOpen * 1450) / Math.pow(softness, 0.32),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyWarmSend,
                    bodyGain: 0.50,
                    rev: _reverbSend,
                    revGain: 0.32,
                    del: _delaySend,
                    delGain: 0.18,
                },
            });
            return;
        }

        if (timbre === 'harp' || timbre === 'feltCelesta') {
            _instruments.playZoneNote({
                bank: 'harp',
                midi: mMidi,
                time: t,
                dur: durOverride || 2.8,
                vel: vNorm,
                amp: 0.188 * ampMul,
                atk: clamp(0.010 * softness, 0.008, 0.045),
                rel: 1.25,
                pan: clamp(panPos * 2.1, -0.72, 0.72),
                lpFreq: (2300 + filterOpen * 1350) / Math.pow(softness, 0.30),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.84,
                    body: _bodyPianoSend,
                    bodyGain: 0.44,
                    rev: _reverbSend,
                    revGain: 0.38,
                    del: _delaySend,
                    delGain: 0.22,
                },
            });
            return;
        }

        if (timbre === 'marimba' || timbre === 'analogArp') {
            _instruments.playZoneNote({
                bank: 'marimba',
                midi: mMidi,
                time: t,
                dur: durOverride || 0.95,
                vel: vNorm,
                amp: 0.195 * ampMul,
                atk: clamp(0.006 * softness, 0.005, 0.036),
                rel: 0.44,
                pan: clamp(panPos * 1.45, -0.68, 0.68),
                lpFreq: (2450 + filterOpen * 1450) / Math.pow(softness, 0.30),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyWarmSend,
                    bodyGain: 0.48,
                    rev: _reverbSend,
                    revGain: 0.24,
                    del: _delaySend,
                    delGain: 0.26,
                },
            });
            return;
        }

        if (timbre === 'warmVibes') {
            _instruments.playZoneNote({
                bank: 'warmVibes',
                midi: mMidi,
                time: t,
                dur: durOverride || 3.0,
                vel: vNorm,
                amp: 0.185 * ampMul,
                atk: clamp(0.009 * softness, 0.007, 0.044),
                rel: 1.35,
                pan: clamp(panPos * 1.65, -0.68, 0.68),
                lpFreq: (2150 + filterOpen * 1200) / Math.pow(softness, 0.30),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.84,
                    body: _bodyWarmSend,
                    bodyGain: 0.46,
                    rev: _reverbSend,
                    revGain: 0.38,
                    del: _delaySend,
                    delGain: 0.20,
                },
            });
            return;
        }

        if (timbre === 'kalimba') {
            _instruments.playZoneNote({
                bank: 'kalimba',
                midi: mMidi,
                time: t,
                dur: durOverride || 1.65,
                vel: vNorm,
                amp: 0.185 * ampMul,
                atk: clamp(0.007 * softness, 0.006, 0.038),
                rel: 0.72,
                pan: clamp(panPos * 1.75, -0.70, 0.70),
                lpFreq: (2300 + filterOpen * 1300) / Math.pow(softness, 0.30),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.86,
                    body: _bodyWarmSend,
                    bodyGain: 0.48,
                    rev: _reverbSend,
                    revGain: 0.30,
                    del: _delaySend,
                    delGain: 0.22,
                },
            });
            return;
        }

        if (timbre === 'woodFlute' && typeof _instruments.playWoodFluteNote === 'function') {
            _instruments.playWoodFluteNote({
                midi: mMidi,
                time: t,
                dur: durOverride || 2.8,
                vel: vNorm * 0.92,
                amp: 0.145 * ampMul,
                pan: clamp(panPos * 1.5, -0.62, 0.62),
                filterLift: filterOpen,
                softness,
                destinations: {
                    dry: _farBus || _midBus || _duckBus,
                    dryGain: 0.76,
                    body: _bodyWarmSend,
                    bodyGain: 0.20,
                    rev: _reverbSend,
                    revGain: 0.42,
                    del: _delaySend,
                    delGain: 0.18,
                },
            });
            return;
        }

        if (timbre === 'vintageRhodes') {
            _instruments.playZoneNote({
                bank: 'nylonGuitar',
                midi: mMidi,
                time: t,
                dur: durOverride || 1.95,
                vel: vNorm * 0.96,
                amp: 0.188 * ampMul,
                atk: clamp(0.009 * softness, 0.007, 0.044),
                rel: 0.82,
                pan: clamp(panPos * 1.5, -0.64, 0.64),
                lpFreq: (3000 + filterOpen * 1950) / Math.pow(softness, 0.30),
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.88,
                    body: _bodyWarmSend,
                    bodyGain: 0.24,
                    rev: _reverbSend,
                    revGain: 0.30,
                    del: _delaySend,
                    delGain: 0.18,
                },
            });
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

/** Left-Hand Broken-Chord Ostinato Voice (cradles the 4-voice voice-led inner harmony across warm acoustic banks). */
function _schedOstinatoVoice(ac, time, midi, dur, vel, panPos, vibe, filterOpen = 0.7, softness = 1.0, ostBankOverride = null) {
    if (!_instruments) return;
    const t = Math.max(ac.currentTime + 0.004, time);
    const vNorm = clamp(vel, 0.05, 1.0);
    const soft = clamp(softness, 1.0, 4.5);

    const useRhodes = ostBankOverride === 'rhodes' || (!ostBankOverride && vibe.id === 'solstice');
    if (useRhodes) {
        _instruments.playRhodesNote({
            midi: _foldMidiRange(midi, 48, 66),
            time: t,
            dur: clamp(dur, 0.40, 2.4),
            vel: vNorm,
            amp: 0.078,
            softness: soft,
            pan: clamp(panPos * 1.4, -0.60, 0.60),
            tremolo: false,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.82,
                body: _bodyWarmSend,
                bodyGain: 0.24,
                rev: _reverbSend,
                revGain: 0.26,
                del: _delaySend,
                delGain: 0.10,
            },
        });
        return;
    }

    const owArpGuitar = (vibe.id === 'aperture' && OVERWORLD_SECTIONS[_overworldSectionIdx] === 'arpeggioFlow');
    const validBanks = ['feltPiano', 'nylonGuitar', 'harp', 'kalimba', 'warmVibes'];
    const bank = (ostBankOverride && validBanks.includes(ostBankOverride))
        ? ostBankOverride
        : ((vibe.id === 'kinetic' || owArpGuitar) ? 'nylonGuitar' : 'feltPiano');
    const isWarmBody = (bank === 'nylonGuitar' || bank === 'kalimba' || bank === 'warmVibes');
    _instruments.playZoneNote({
        bank,
        midi: _foldMidiRange(midi, 48, 66),
        time: t,
        dur: clamp(dur, 0.50, 2.2),
        vel: vNorm,
        amp: bank === 'harp' ? 0.084 : (bank === 'kalimba' ? 0.082 : 0.088),
        atk: clamp(0.011 * soft, 0.008, 0.048),
        rel: bank === 'harp' ? 0.95 : 0.68,
        pan: clamp(panPos * 1.65, -0.66, 0.66),
        lpFreq: (2250 + filterOpen * 1450) / Math.pow(soft, 0.3),
        destinations: {
            dry: _midBus || _duckBus,
            dryGain: 0.88,
            body: isWarmBody ? _bodyWarmSend : _bodyPianoSend,
            bodyGain: 0.22,
            rev: _reverbSend,
            revGain: bank === 'harp' ? 0.30 : 0.24,
            del: _delaySend,
            delGain: 0.12,
        },
    });
}

/** Lyrical Call-and-Response Counter-Voice (Solo Legato Cello / Wood Flute / Harp / Vibraphone / Kalimba / Nylon Guitar). */
function _scheduleCounterPhrase(ac, time, stepSecs, ensemble, filterOpen, level, isCadenceEcho = false, counterVoice = null) {
    if (!_instruments || !_voicingMidi || _voicingMidi.length < 3) return;
    const octBoost = ensemble === 'chamberStrings' ? 12 : 0;
    const voice = counterVoice || ((ensemble === 'feltChamber' || ensemble === 'chamberStrings') ? 'cello' : 'nylonGuitar');

    const playSingleCounter = (midi, fromMidi, startTime, durS, velVal, panVal) => {
        if (voice === 'cello') {
            _instruments.playZoneNote({
                bank: 'celloBowed',
                midi,
                fromMidi: fromMidi != null ? fromMidi : midi + 2,
                glideSecs: 0.075,
                time: startTime,
                dur: durS,
                vel: velVal,
                amp: isCadenceEcho ? 0.074 : 0.084,
                atk: 0.20,
                rel: 0.90,
                pan: panVal,
                lpFreq: 1300 + filterOpen * 1150,
                loop: true,
                delayedVibrato: true,
                destinations: {
                    dry: _farBus || _neuralAmBus || _duckBus,
                    dryGain: 0.72,
                    body: _bodyStringSend,
                    bodyGain: 0.24,
                    rev: _reverbSend,
                    revGain: 0.26,
                },
            });
            _lastSoloMidi = midi;
            return;
        }
        if (voice === 'woodFlute' && typeof _instruments.playWoodFluteNote === 'function') {
            _instruments.playWoodFluteNote({
                midi: _foldMidiRange(midi + 12, 62, 77),
                time: startTime,
                dur: Math.max(1.4, durS),
                vel: velVal * 0.82,
                amp: 0.078,
                pan: panVal,
                lpFreq: 1350 + filterOpen * 450,
                softness: 1.25,
                destinations: {
                    dry: _farBus || _midBus || _duckBus,
                    dryGain: 0.72,
                    body: _bodyWarmSend,
                    bodyGain: 0.20,
                    rev: _reverbSend,
                    revGain: 0.36,
                    del: _delaySend,
                    delGain: 0.14,
                },
            });
            return;
        }
        if (voice === 'harp' || voice === 'warmVibes' || voice === 'kalimba') {
            const folded = _foldMidiRange(midi + 12, 57, 76);
            _instruments.playZoneNote({
                bank: voice,
                midi: folded,
                time: startTime,
                dur: Math.max(1.5, durS),
                vel: velVal * 0.78,
                amp: voice === 'kalimba' ? 0.068 : 0.072,
                atk: 0.012,
                rel: voice === 'kalimba' ? 0.65 : 1.05,
                pan: panVal,
                lpFreq: 1550 + filterOpen * 850,
                destinations: {
                    dry: _midBus || _duckBus,
                    dryGain: 0.76,
                    body: voice === 'harp' ? _bodyPianoSend : _bodyWarmSend,
                    bodyGain: 0.22,
                    rev: _reverbSend,
                    revGain: 0.32,
                    del: _delaySend,
                    delGain: 0.14,
                },
            });
            return;
        }
        // Default: intimate Nylon Guitar answer
        _instruments.playZoneNote({
            bank: 'nylonGuitar',
            midi: _foldMidiRange(midi + 12, 55, 76),
            time: startTime,
            dur: Math.max(1.5, durS),
            vel: velVal * 0.76,
            amp: isCadenceEcho ? 0.068 : 0.075,
            atk: 0.010,
            rel: 0.80,
            pan: panVal,
            lpFreq: 1950 + filterOpen * 1250,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.78,
                body: _bodyWarmSend,
                bodyGain: 0.24,
                rev: _reverbSend,
                revGain: 0.26,
                del: _delaySend,
                delGain: 0.10,
            },
        });
    };

    if (isCadenceEcho) {
        const sighPc = (_activeChord && _activeChord.pcs && _activeChord.pcs[0] != null) ? _activeChord.pcs[0] : 0;
        let sighMidi = _rootMidi() + sighPc;
        while (sighMidi < 48) sighMidi += 12;
        while (sighMidi > 62) sighMidi -= 12;
        sighMidi += octBoost;
        const tEcho = time + stepSecs * 1.5 + (_rng() - 0.5) * 0.008;
        playSingleCounter(sighMidi, _lastSoloMidi, tEcho, stepSecs * 5.4, level * 0.78, 0.26);
        return;
    }

    const pA = _voicingMidi[1] + octBoost;
    const pB = _voicingMidi[2] + octBoost;
    const tA = time + stepSecs * 1.5 + (_rng() - 0.5) * 0.008;
    const tB = time + stepSecs * 5.0 + (_rng() - 0.5) * 0.008;
    playSingleCounter(pA, _lastSoloMidi != null ? _lastSoloMidi : pA - 2, tA, stepSecs * 3.8, level, -0.26);
    playSingleCounter(pB, pA, tB, stepSecs * 4.5, level * 0.90, 0.24);
}

/**
 * Natural C418 Breathing Clearing: sparse open-fifth exhale + Velvet Hall room air
 * between suite movements so long study sessions reset listener ear fatigue cleanly.
 */
function _schedClearingBreath(ac, time, stepSecs, vibe, mov, barIntoClearing, clearingLen, filterOpen, cocoon) {
    if (!_instruments) return;
    const t = Math.max(ac.currentTime + 0.006, time);
    const soft = 1.45 + clamp(cocoon || 0, 0, 1) * 1.8;

    // Bar 0 of clearing: single whisper-soft open-fifth chord that dissolves into room air
    if (barIntoClearing === 0) {
        let rootM = _rootMidi();
        while (rootM < 48) rootM += 12;
        while (rootM > 59) rootM -= 12;
        const breathBank = (vibe.id === 'solstice' || (mov && mov.leadTimbre === 'warmVibes')) ? 'warmVibes' : 'feltPiano';
        const openNotes = [rootM, rootM + 7, rootM + 14];
        openNotes.forEach((m, idx) => {
            _instruments.playZoneNote({
                bank: breathBank,
                midi: m,
                time: t + idx * 0.14 + (_rng() - 0.5) * 0.012,
                dur: Math.min(6.4, stepSecs * 26),
                vel: 0.42 - idx * 0.05,
                amp: 0.082,
                atk: clamp(0.024 * soft, 0.02, 0.08),
                rel: 2.4,
                pan: (idx - 1) * 0.34,
                lpFreq: 1320 + filterOpen * 420,
                destinations: {
                    dry: _farBus || _midBus || _duckBus,
                    dryGain: 0.68,
                    body: breathBank === 'warmVibes' ? _bodyWarmSend : _bodyPianoSend,
                    bodyGain: 0.24,
                    rev: _reverbSend,
                    revGain: 0.46,
                    del: _delaySend,
                    delGain: 0.14,
                },
            });
        });
        return;
    }

    // Mid-clearing distant harmonic echo on longer breaths (bars 4..7)
    if (barIntoClearing === 4 && clearingLen >= 6) {
        let baseM = _rootMidi();
        while (baseM < 60) baseM += 12;
        while (baseM > 71) baseM -= 12;
        const echoMidi = baseM + (_rng() < 0.5 ? 7 : 12);
        const echoVoice = (mov && (mov.counterVoice === 'woodFlute' || mov.counterVoice === 'harp' || mov.counterVoice === 'warmVibes'))
            ? mov.counterVoice
            : 'harp';
        _schedMotifVoice(ac, t + stepSecs * 2.5, midiToFreq(echoMidi), 0.38, (_rng() < 0.5 ? -0.36 : 0.36), echoVoice, 0.45, {
            dur: stepSecs * 14,
            softness: soft * 1.2,
            ampMul: 0.68,
            foldRange: true,
            maxMidi: 76,
        });
    }
}

/** Acoustic Brushed Jazz Snare / Warm Cajon / Soft Wooden Sidestick (zero harsh clave clicks). */
function _schedMicroRim(ac, time, vel, panPos, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    if (_instruments) {
        const isGolden = ensemble === 'goldenStudio';
        const isBackbeat = vel > (isGolden ? 0.42 : 0.52);
        const foleyId = isGolden
            ? (isBackbeat ? 'brushSnare' : 'softRim')
            : (isBackbeat ? 'cajon' : 'softRim');
        const ampBase = isGolden
            ? (isBackbeat ? 0.115 : 0.048)
            : (isBackbeat ? 0.118 : 0.058);
        _instruments.playFoley({
            id: foleyId,
            time: t,
            amp: clamp(ampBase * vel, 0.001, 0.165),
            pan: clamp(panPos * 1.35, -0.52, 0.52),
            hpFreq: isGolden && isBackbeat ? 160 : undefined,
            lpFreq: isGolden ? (isBackbeat ? 5600 : 1900) : (isBackbeat ? 2600 : 2200),
            pitchJitter: 0.028,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.88,
                rev: _reverbSend,
                revGain: isGolden ? 0.22 : 0.14,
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

/** Real Organic Acoustic Shaker / Brushed Cabasa (silky air, wide stereo pocket). */
function _schedVelvetShaker(ac, time, vel, panPos, ensemble = 'feltChamber') {
    const t = Math.max(ac.currentTime + 0.004, time);
    if (_instruments) {
        const useBrush = ensemble === 'goldenStudio' || ensemble === 'chamberStrings' || _rng() < 0.45;
        _instruments.playFoley({
            id: useBrush ? 'brush' : 'shaker',
            time: t,
            amp: clamp((useBrush ? 0.046 : 0.042) * vel, 0.001, 0.078),
            pan: clamp(panPos * 1.65, -0.58, 0.58),
            hpFreq: 1850,
            lpFreq: 6400,
            pitchJitter: 0.055,
            destinations: {
                dry: _midBus || _duckBus,
                dryGain: 0.84,
                rev: _reverbSend,
                revGain: 0.22,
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

    let vibe = _vibe();
    let ensemble = vibe.ensemble || 'feltChamber';
    const step = stepIndex % 16;
    const bar = Math.floor(stepIndex / 16);
    const inVoid = _isVoidActive();
    const studyCtx = _readStudyContext();
    const inFlowPlateau = studyCtx.solving && !_pactPreviewActive;
    const tide = _macroTide();

    // Bar boundary housekeeping: smooth BPM glide, adaptive territory morphs, C418 clearings, harmonic arcs & phrase pairing
    const barInPhrase = bar % 4;
    _phraseRole = barInPhrase < 2 ? 'antecedent' : 'consequent';
    let isClearingBar = _clearingBarsRemaining > 0;

    if (step === 0) {
        const skipBoundary = _skipBoundaryAdvance;
        _skipBoundaryAdvance = false;
        _barCount = bar;

        // Smooth tempo glide (fast across silent C418 Clearing bridges, gentle ~3.4 BPM/bar during active grooves)
        if (_pendingTerritoryAfterClearing) {
            const nextTgtBpm = _targetBpmFor(_pendingTerritoryAfterClearing.vibeId);
            _glideLiveBpm(nextTgtBpm, 34.0);
        } else {
            _glideLiveBpm(_targetBpmFor(_vibeId), 3.4);
        }

        // Evaluate Unified Continuous Adaptive OST Director on every bar boundary
        if (!skipBoundary) {
            _evaluateAdaptiveDirector(bar, studyCtx);
        }

        if (inFlowPlateau) {
            if (bar >= _plateauNextModBar) {
                _plateauNextModBar = bar + 96 + Math.floor(_rng() * 48);
            }
        } else {
            if (bar >= _chapterEndBar) {
                _advanceChapter(bar);
            }
            if ((_chapter === 'exhale' || _chapter === 'ignition') && bar === _chapterEndBar - 2 && _swellFiredForBar !== bar) {
                _swellFiredForBar = bar;
                _schedBreathSwell(_ac, time, 32 * _stepSecs(), inVoid ? 1.0 : 0.45);
            }
        }

        // C418 Breathing Clearing countdown, Seamless Territory Bridges & Macro Suite Movement transitions
        if (_clearingBarsRemaining > 0) {
            isClearingBar = true;
            const movBefore = _activeMovement();
            const barIntoClearing = Math.max(0, _clearingLength - _clearingBarsRemaining);
            _schedClearingBreath(_ac, time, _stepSecs(), vibe, movBefore, barIntoClearing, _clearingLength, 0.56, studyCtx.cocoon);
            _clearingBarsRemaining -= 1;
            if (_clearingBarsRemaining === 0) {
                if (_pendingTerritoryAfterClearing) {
                    const pending = _pendingTerritoryAfterClearing;
                    vibe = _commitSeamlessTerritoryMorph(pending.vibeId, bar + 1, inFlowPlateau, pending.reason);
                    ensemble = vibe.ensemble || 'feltChamber';
                    _liveBpm = _targetBpmFor(vibe.id);
                } else {
                    _advanceSuiteMovement(bar + 1, inFlowPlateau);
                    _nextPadBar = bar + 1;
                    _nextChordBar = bar + 1;
                }
            }
        } else if (!skipBoundary && _pendingTerritory && (bar % 2 === 0 || bar >= _nextPadBar)) {
            const pending = _pendingTerritory;
            const nextVibeSpec = VIBES[pending.vibeId] || vibe;
            const bpmGap = Math.abs(nextVibeSpec.bpm - _liveBpm);
            if (bpmGap > 16 && !pending.skipClearing) {
                // Smooth 2-bar C418 Clearing bridge for wide tempo shifts (zero jarring groove jump)
                _clearingBarsRemaining = 2;
                _clearingLength = 2;
                _clearingsCount += 1;
                _clearingTotalBars += 2;
                _pendingTerritoryAfterClearing = { vibeId: pending.vibeId, reason: pending.reason };
                _pendingTerritory = null;
                isClearingBar = true;
                _glideLiveBpm(_targetBpmFor(pending.vibeId), 34.0);
                _schedClearingBreath(_ac, time, _stepSecs(), vibe, _activeMovement(), 0, 2, 0.56, studyCtx.cocoon);
                _clearingBarsRemaining -= 1;
            } else {
                vibe = _commitSeamlessTerritoryMorph(pending.vibeId, bar, inFlowPlateau, pending.reason);
                ensemble = vibe.ensemble || 'feltChamber';
                _glideLiveBpm(_targetBpmFor(vibe.id), 4.5);
            }
        } else if (!skipBoundary && bar >= _movementEndBar) {
            const movEnding = _activeMovement();
            const startedClearing = _maybeStartClearing(movEnding, inFlowPlateau);
            if (startedClearing > 0) {
                isClearingBar = true;
                _schedClearingBreath(_ac, time, _stepSecs(), vibe, movEnding, 0, _clearingLength, 0.56, studyCtx.cocoon);
                _clearingBarsRemaining -= 1;
                if (_clearingBarsRemaining === 0) {
                    _advanceSuiteMovement(bar + 1, inFlowPlateau);
                    _nextPadBar = bar + 1;
                    _nextChordBar = bar + 1;
                }
            } else {
                _advanceSuiteMovement(bar, inFlowPlateau);
            }
        }

        if (!isClearingBar && !skipBoundary && bar > 0 && bar % 4 === 0) {
            _phrasesCompleted += 1;
            _selectNextPhraseThemes(vibe.id);
            // Staggered mid-movement rotation of bass & percussion books so pockets never feel loopy
            const bassBooksNow = BASS_GRIDS[vibe.bassStyle];
            if (_phrasesCompleted % 2 === 0 && Array.isArray(bassBooksNow) && bassBooksNow.length > 1) {
                _bassBookIdx = (_bassBookIdx + 1) % bassBooksNow.length;
            }
            const grooveBooksNow = GROOVE_BOOKS[vibe.id];
            if (_phrasesCompleted % 3 === 0 && Array.isArray(grooveBooksNow) && grooveBooksNow.length > 1) {
                _grooveBookIdx = (_grooveBookIdx + 1) % grooveBooksNow.length;
            }
            if (_vibeId === 'aperture') {
                const sec = OVERWORLD_SECTIONS[_overworldSectionIdx];
                _overworldGuitarSwap = (sec === 'quietExhale') && (_phrasesCompleted % 2 === 1);
                _overworldGraceActive = (sec !== 'quietExhale') && _rng() < 0.50;
            }
        }

        // Advance curated 8-chord harmonic arc on variable movement hold cadence (2 / 4 / 6 bars)
        if (!isClearingBar && bar >= _nextPadBar) {
            const isFirst = (bar === 0);
            const movNow = _activeMovement();
            const baseHold = (movNow && movNow.holdBars) ? movNow.holdBars : ((vibe.id === 'kinetic') ? 2 : 4);
            const holdBars = (_chapter === 'exhale') ? Math.max(4, baseHold) : baseHold;
            _nextPadBar = bar + holdBars;
            _nextChordBar = _nextPadBar;
            if (!isFirst && !skipBoundary && bar !== _territoryEnteredBar) _advanceArcChord();
            else _voicingMidi = _voiceLeadChord((_activeChord || vibe.arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
            const chap = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
            const padLift = inFlowPlateau ? (0.64 - studyCtx.cocoon * 0.16 + studyCtx.bloom * 0.20) : chap.filter * (0.65 + 0.28 * tide);
            const padLv = vibe.padLevel * 4.4 * (holdBars === 2 ? 0.70 : 0.88) * (inFlowPlateau ? 0.90 : chap.pad) * (0.86 + 0.16 * tide) * (inVoid ? 1.0 : 0.90);
            _schedEnsembleChord(_ac, time, _voicingMidi, holdBars * 16 * _stepSecs() * 0.88, padLv, padLift, isFirst, ensemble, studyCtx.cocoon);
        }
    }

    const stepSecs = _stepSecs();

    // During a C418 breathing clearing, let the room air & soft exhale ring cleanly without busy layers
    if (isClearingBar) return;

    const movNow = _activeMovement();
    const movDensity = clamp((movNow && movNow.density != null) ? movNow.density : 0.90, 0.50, 1.08);
    const chap = CHAPTER_SPEC[_chapter] || CHAPTER_SPEC.lock;
    const cp = _computeCocoonProfile(studyCtx.cocoon);

    // Live Pact Preview or Solving-Mode Flow Plateau + Deep-Think Auto-Cocoon scaling
    let subScale = inFlowPlateau ? 0.88 : chap.sub;
    let bassScale = inFlowPlateau ? (0.84 - studyCtx.cocoon * 0.16) : chap.bass;
    let motifScale = inFlowPlateau ? ((0.58 - studyCtx.cocoon * 0.34 + studyCtx.bloom * 0.35) * 0.65) : chap.motif;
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

    // Gentle cadence sigh in Bar 3's empty space (only when Bar 3 of the active consequent theme has no late notes)
    if (step === 8 && barInPhrase === 3 && _chapter !== 'exhale' && studyCtx.cocoon < 0.45 && !_recapDuckActive) {
        const poolNow = COMPOSED_THEMES[vibe.id];
        const bar3Evs = (poolNow && poolNow.length)
            ? ((poolNow[_themeBIdx % poolNow.length] || [])[3] || [])
            : [];
        const hasLateBar3Note = bar3Evs.some((ev) => ev[0] >= 8);
        if (!hasLateBar3Note) {
            const cLv = clamp((1 - studyCtx.cocoon * 1.45) * (inVoid ? 0.62 : 0.48) * (0.78 + 0.20 * tide), 0.12, 0.72);
            const counterVoice = inFlowPlateau ? null : (movNow && movNow.counterVoice ? movNow.counterVoice : null);
            _scheduleCounterPhrase(_ac, time, stepSecs, ensemble, filterOpen, cLv, true, counterVoice);
        }
    }

    // 1. Multi-Book Acoustic Kick & Pocket (4 distinct 4-bar groove books per rhythmic vibe)
    const grooveList = GROOVE_BOOKS[vibe.id];
    const grooveBook = Array.isArray(grooveList)
        ? grooveList[_grooveBookIdx % grooveList.length]
        : (grooveList || null);
    const subGrid = (grooveBook && grooveBook.kick[barInPhrase]) || BASS_GRIDS.none[0];
    const subVel = subGrid[step] || 0;
    const rsSecNow = vibe.id === 'kinetic' ? (REDSTONE_SECTIONS[_redstoneSectionIdx] || 'marimbaPulse') : null;
    const lnSecNow = vibe.id === 'solstice' ? (LANTERN_SECTIONS[_lanternSectionIdx] || 'hearthGroove') : null;
    const kickAllowed = (!rsSecNow || rsSecNow === 'fullCircuit' || rsSecNow === 'clockworkDrive')
        && (!lnSecNow || lnSecNow === 'hearthGroove' || lnSecNow === 'guitarSway');
    if (kickAllowed && subVel > 0 && subScale > 0.06 && vibe.subLevel > 0.01) {
        const thumpScale = (vibe.subLevel / 0.28) * subScale * studySubTrim;
        const duckAmt = (inVoid ? 0.18 : 0.12) * clamp(subScale, 0.2, 1.15);
        _schedSubThump(_ac, time, subVel, duckAmt, thumpScale);
    }

    // 2. Multi-Book Acoustic Cello Pizzicato + Warm Sub-Bass (anchored to active OST chord bass / fifth)
    const owSecNow = vibe.id === 'aperture' ? (OVERWORLD_SECTIONS[_overworldSectionIdx] || 'soloPiano') : null;
    const bassList = BASS_GRIDS[vibe.bassStyle] || BASS_GRIDS.none;
    const bassGrid = Array.isArray(bassList[0]) ? bassList[_bassBookIdx % bassList.length] : bassList;
    const bassVel = bassGrid[step] || 0;
    if (bassVel > 0 && bassScale > 0.12 && vibe.bassLevel > 0.01 && owSecNow !== 'soloPiano') {
        const chord = _activeChord || vibe.arcs[0][0];
        const useFifth = (step === 6 || step === 14) && _rng() < 0.45;
        const rootBassPc = chord.bassPc != null ? chord.bassPc : chord.pcs[0];
        const fifthPc = chord.pcs[1] != null ? chord.pcs[1] : chord.pcs[0];
        const bassPc = useFifth ? fifthPc : rootBassPc;
        let bMidi = _rootMidi() + bassPc;
        while (bMidi > 46) bMidi -= 12;
        while (bMidi < 31) bMidi += 12;
        const bDur = vibe.bassStyle === 'dronePulse' ? stepSecs * 4.5 : (step % 4 === 0 ? stepSecs * 2.1 : stepSecs * 1.4);
        const bLevel = (vibe.bassLevel / 0.16) * bassVel * bassScale * (inVoid ? 1.0 : 0.82) * (0.90 + _rng() * 0.18);
        _schedRollingBass(_ac, time, bMidi, bDur, bLevel, filterOpen, ensemble);
    }

    // 3. Combinatorial 4-Bar Theme Engine (12 themes per vibe = 144 natural A+B pairings + gentle living variation)
    const noteTime = Math.max(_ac.currentTime + 0.005, time);
    const chord = _activeChord || vibe.arcs[0][0];
    const phraseProgress = (barInPhrase * 16 + step) / 64;
    const velArc = _computePhraseVelocityArc(phraseProgress, _phraseRole);
    let melodyFired = false;

    const themePool = COMPOSED_THEMES[vibe.id];
    const owSec = vibe.id === 'aperture' ? (OVERWORLD_SECTIONS[_overworldSectionIdx] || 'soloPiano') : null;
    const endSec = vibe.id === 'aether' ? (END_SECTIONS[_endSectionIdx] || 'openingPiano') : null;
    if (themePool && themePool.length && motifScale > 0.05) {
        const themePass = Math.floor(_phrasesCompleted / themePool.length);
        const themeA = themePool[_themeAIdx % themePool.length];
        const themeB = themePool[_themeBIdx % themePool.length];
        const activeTheme = [themeA[0], themeA[1], themeB[2], themeB[3]];
        const barEvents = activeTheme[barInPhrase] || [];
        // Keep Lantern (Bb) melody in [70..82] cleanly above [48..66] Rhodes chords
        const maxMidi = vibe.id === 'solstice' ? 82 : 78;
        const phraseBase = _resolvePhraseBaseRoot(activeTheme, vibe.scale, maxMidi);
        for (let i = 0; i < barEvents.length; i++) {
            const [evStep, deg, octShift, evVel, durSteps] = barEvents[i];
            if (evStep !== step) continue;
            if (((_chapter === 'exhale' && endSec !== 'cinematicPeak' && rsSecNow !== 'clockworkDrive') || owSec === 'quietExhale' || (inFlowPlateau && vibe.id === 'kinetic')) && i > 1) continue;
            // Subtle focus-safe rhythmic omission on short offbeat passing notes after opening phrases
            if (_phrasesCompleted >= 2 && (durSteps || 5) <= 3 && evStep % 4 !== 0 && i > 0 && _rng() < 0.16) continue;
            melodyFired = true;
            // Subtle repeat-pass variation (pass >= 1): occasional ±1 passing-tone inflection on short weak beats
            let effDeg = deg;
            if (themePass >= 1 && (durSteps || 5) <= 3 && evStep % 4 !== 0 && i > 0 && _rng() < 0.22) {
                effDeg = deg + (_rng() < 0.5 ? 1 : -1);
            }
            const sIdx = ((effDeg % vibe.scale.length) + vibe.scale.length) % vibe.scale.length;
            const octOff = ((octShift != null ? octShift : 1) - 1) * 12;
            let rawMidi = phraseBase + vibe.scale[sIdx] + octOff;
            // Gentle upper-octave shimmer on bar-2 pickups during every 3rd repeat pass (stays inside maxMidi)
            if (themePass >= 2 && themePass % 3 === 2 && barInPhrase === 2 && i === 0 && (rawMidi + 12) <= maxMidi) {
                rawMidi += 12;
            }
            const mMidi = _fitBorrowedMinorIv(rawMidi, chord, durSteps || 5, (evStep % 4 === 0));
            _lastMelMidi = mMidi;
            const isPhraseEnd = (barInPhrase === 3 && i === barEvents.length - 1);
            const melDur = stepSecs * Math.max(2.5, (durSteps || 5) * (isPhraseEnd ? 1.35 : 1.0));
            const cocoonFade = inFlowPlateau ? (1 - studyCtx.cocoon * 0.65) : 1.0;
            const melVel = evVel * velArc * (vibe.motifLevel / 0.115) * clamp(motifScale, 0.05, 1.05) * cocoonFade * studyMotifTrim;
            const melPan = vibe.id === 'aether'
                ? ((i % 2 === 0 ? -0.56 : 0.56))
                : (vibe.id === 'kinetic'
                    ? (((barInPhrase + i) % 2 === 0) ? -0.52 : 0.54)
                    : (_phraseRole === 'antecedent' ? 0.34 : -0.32));
            // True cinematic rubato for The End (leans gently mid-phrase, ritardandos up to +165ms at phrase endings),
            // +14ms breath on Overworld phrase endings, +6ms jazz layback on Lantern
            const endRubato = vibe.id === 'aether'
                ? (Math.sin(phraseProgress * Math.PI) * -0.042 + Math.pow(phraseProgress, 2.2) * 0.165 + (_rng() - 0.5) * 0.022)
                : 0;
            const pocketOffset = vibe.id === 'aether'
                ? Math.max(-0.04, endRubato)
                : (vibe.id === 'solstice' ? 0.006 : (vibe.id === 'aperture' && isPhraseEnd ? 0.014 : 0));

            // Freeze timbre swaps during active solving so instrument color shifts never hijack working memory
            let leadVoice = vibe.leadTimbre;
            if (!inFlowPlateau) {
                if (movNow && movNow.leadTimbre) {
                    leadVoice = movNow.leadTimbre;
                }
                if (vibe.id === 'aether' && endSec === 'endPoemFade' && (barInPhrase % 2 === 1)) {
                    leadVoice = 'nylonGuitar';
                } else if (vibe.id === 'aperture' && _overworldGuitarSwap && owSec === 'quietExhale') {
                    leadVoice = 'nylonGuitar';
                }
            }

            // Delicate grace-note ornament (Overworld active grace OR repeat-pass breath on The End / Lantern when not in deep cocoon)
            const allowGrace = (vibe.id === 'aperture' && _overworldGraceActive)
                || (!inFlowPlateau && studyCtx.cocoon < 0.4 && themePass >= 1 && (vibe.id === 'aether' || vibe.id === 'solstice') && _rng() < 0.30);
            if (allowGrace && i === 0 && (barInPhrase === 0 || barInPhrase === 2) && deg > 0 && (noteTime - 0.036 >= _ac.currentTime + 0.006)) {
                const gIdx = (((deg - 1) % vibe.scale.length) + vibe.scale.length) % vibe.scale.length;
                const graceMidi = _fitBorrowedMinorIv(phraseBase + vibe.scale[gIdx], chord);
                _schedMotifVoice(_ac, noteTime - 0.036, midiToFreq(graceMidi), melVel * 0.44, melPan, leadVoice, filterOpen * 0.72, {
                    dur: stepSecs * 2.2,
                    softness: cp.softness * 1.30,
                    ampMul: 0.76,
                    foldRange: true,
                    maxMidi,
                });
            }

            _schedMotifVoice(_ac, Math.max(_ac.currentTime + 0.005, noteTime + pocketOffset), midiToFreq(mMidi), melVel, melPan, leadVoice, filterOpen, {
                dur: vibe.id === 'aether' ? melDur * 1.25 : melDur,
                softness: cp.softness * (vibe.id === 'aether' ? 1.24 : 1.12),
                ampMul: endSec === 'endPoemFade' ? 0.74 : (endSec === 'cinematicPeak' ? 1.04 : 0.92),
                foldRange: true,
                maxMidi,
            });

            // Warm delayed acoustic fifth-harmony answer in cinematicPeak (sweeping Alpha film-score depth)
            if (vibe.id === 'aether' && endSec === 'cinematicPeak' && i === 0 && (barInPhrase === 0 || barInPhrase === 2) && _rng() < 0.65) {
                let fifthMidi = _fitBorrowedMinorIv(mMidi + 7, chord, durSteps || 6);
                if (fifthMidi > 78) fifthMidi -= 12;
                _schedMotifVoice(_ac, Math.max(_ac.currentTime + 0.005, noteTime + pocketOffset + 0.14), midiToFreq(fifthMidi), melVel * 0.56, -melPan * 0.76, 'nylonGuitar', filterOpen * 0.82, {
                    dur: melDur * 1.3,
                    softness: cp.softness * 1.22,
                    ampMul: 0.80,
                    foldRange: true,
                    maxMidi,
                });
            } else if (!inFlowPlateau && studyCtx.cocoon < 0.35 && barInPhrase === 2 && i === 0 && (durSteps || 5) >= 6 && _rng() < 0.30) {
                // Soft warm acoustic glint (vibraphone or harp upper-3rd/5th bloom on sustained consequent phrasing)
                let glintMidi = _fitBorrowedMinorIv(mMidi + (_rng() < 0.55 ? 7 : 4), chord, durSteps || 6);
                if (glintMidi > maxMidi) glintMidi -= 12;
                const glintVoice = (vibe.id === 'solstice' || vibe.id === 'kinetic') ? 'warmVibes' : 'harp';
                _schedMotifVoice(_ac, Math.max(_ac.currentTime + 0.005, noteTime + pocketOffset + 0.11), midiToFreq(glintMidi), melVel * 0.44, -melPan * 0.85, glintVoice, filterOpen * 0.76, {
                    dur: melDur * 1.2,
                    softness: cp.softness * 1.30,
                    ampMul: 0.72,
                    foldRange: true,
                    maxMidi,
                });
            }
        }
    }

    // 3b. Idiomatic Accompaniment (Even 8th-note grid: Piano arpeggio / Harp / Kalimba / Guitar drive / Rhodes comping)
    if (step % 2 === 0) {
        const eighth = step >> 1;
        const ostPatterns = vibe.ostinatoPatterns;
        if ((!melodyFired || eighth === 0) && Array.isArray(ostPatterns) && ostPatterns.length && motifScale > 0.05 && _voicingMidi && _voicingMidi.length >= 4) {
            const pat = ostPatterns[_ostinatoIdx % ostPatterns.length];
            const slot = pat[eighth];
            const keepOst = vibe.id === 'kinetic'
                ? true
                : (vibe.id === 'aperture'
                    ? (owSec === 'arpeggioFlow' ? true : (owSec === 'quietExhale' ? (eighth === 0 || eighth === 4) : (eighth === 0 || eighth === 2 || eighth === 4 || eighth === 6)))
                    : (eighth === 0 || eighth === 3 || eighth === 5));
            if (slot >= 0 && keepOst) {
                const bassPc = chord.bassPc != null ? chord.bassPc : 0;
                let ostMidi = eighth === 0 ? (_rootMidi() + bassPc + 12) : _voicingMidi[slot % 4];
                while (ostMidi < 48) ostMidi += 12;
                while (ostMidi > 72) ostMidi -= 12;
                const accent = (eighth === 0 ? (melodyFired ? 0.64 : 0.80) : (eighth === 4 ? 0.72 : 0.56));
                const ostCocoon = inFlowPlateau ? (1 - studyCtx.cocoon * 0.55) : 1.0;
                const ostAmp = clamp(accent * velArc * (vibe.motifLevel / 0.115) * clamp(0.55 + 0.45 * chap.pad, 0.40, 0.96) * ostCocoon * movDensity * (inVoid ? 1.0 : 0.78), 0.08, 0.86);
                const ostBank = inFlowPlateau ? null : (movNow && movNow.ostBank ? movNow.ostBank : null);
                const ostPan = vibe.id === 'kinetic'
                    ? (((eighth % 2 === 0) ? 0.56 : -0.52))
                    : ((slot - 1.5) * 0.34);
                _schedOstinatoVoice(_ac, noteTime, ostMidi, stepSecs * (vibe.id === 'kinetic' ? 2.8 : 5.2), ostAmp, ostPan, vibe, filterOpen, cp.softness, ostBank);
            }
        }
        // The End delicate floating harp/piano droplet on beat 3 of odd bars so long cinematic swells sparkle
        if (vibe.id === 'aether' && step === 8 && (barInPhrase % 2 === 1) && !melodyFired && _instruments && _voicingMidi && _voicingMidi.length >= 4 && studyCtx.cocoon < 0.6) {
            const dropMidi = _foldMidiRange(_voicingMidi[2] + 12, 62, 78);
            const dropVoice = (endSec === 'endPoemFade' || endSec === 'openingPiano') ? 'harp' : 'feltPiano';
            _schedMotifVoice(_ac, noteTime + 0.03, midiToFreq(dropMidi), 0.54 * velArc, (barInPhrase === 1 ? -0.46 : 0.46), dropVoice, filterOpen * 0.85, {
                dur: stepSecs * 12,
                softness: cp.softness * 1.18,
                ampMul: 0.78,
                foldRange: true,
                maxMidi: 78,
            });
        }
        // Redstone soft mid-chord guitar offbeat re-touch on bar-1 beat 3 for wide acoustic pocket glue
        if (vibe.id === 'kinetic' && step === 8 && (bar % 2 === 1) && _instruments && _voicingMidi && _voicingMidi.length >= 4 && motifScale > 0.2 && studyCtx.cocoon < 0.55) {
            [_voicingMidi[1], _voicingMidi[2], _voicingMidi[3]].forEach((gm, idx) => {
                _instruments.playZoneNote({
                    bank: 'nylonGuitar',
                    midi: gm,
                    time: noteTime + idx * 0.014,
                    dur: stepSecs * 5.5,
                    vel: 0.56 * velArc,
                    amp: 0.115,
                    atk: 0.007,
                    rel: 0.65,
                    pan: (idx - 1) * 0.44,
                    lpFreq: 2600 + filterOpen * 1400,
                    destinations: {
                        dry: _midBus || _duckBus,
                        dryGain: 0.84,
                        body: _bodyWarmSend,
                        bodyGain: 0.24,
                        rev: _reverbSend,
                        revGain: 0.26,
                        del: _delaySend,
                        delGain: 0.16,
                    },
                });
            });
        }
        // Solstice Neo-Soul Rhodes anticipated comping stab on Bar 1 & Bar 3 beat '& of 3' (step 10)
        if (vibe.id === 'solstice' && step === 10 && (barInPhrase === 1 || barInPhrase === 3) && _instruments && _voicingMidi && _voicingMidi.length >= 4 && !melodyFired && motifScale > 0.25 && lnSecNow !== 'midnightEmber' && _chapter !== 'exhale' && studyCtx.cocoon < 0.5) {
            const stabNotes = [_voicingMidi[1], _voicingMidi[2], _voicingMidi[3]];
            stabNotes.forEach((sm, idx) => {
                _instruments.playRhodesNote({
                    midi: sm,
                    time: noteTime + idx * 0.018 + 0.005,
                    dur: stepSecs * 5.2,
                    vel: 0.58 * velArc,
                    amp: 0.095,
                    pan: (idx - 1) * 0.36,
                    tremolo: true,
                    destinations: {
                        dry: _midBus || _duckBus,
                        dryGain: 0.84,
                        rev: _reverbSend,
                        revGain: 0.30,
                        del: _delaySend,
                        delGain: 0.12,
                    },
                });
            });
        }
    }

    // 4. Multi-Book Acoustic Percussion Groove (Ghost Notes, Accented Shaker & Laid-Back Snare Pocket)
    if (percScale > 0.12 && vibe.percLevel > 0.005 && grooveBook && lnSecNow !== 'midnightEmber') {
        const shVel = grooveBook.shaker[barInPhrase][step] || 0;
        if (shVel > 0) {
            const sv = shVel * (vibe.percLevel / 0.032) * percScale * studyPercTrim * movDensity;
            if (sv > 0.06) {
                _schedVelvetShaker(_ac, time, sv, (step % 4 === 0) ? -0.18 : 0.20, ensemble);
            }
        }
        const rimVel = grooveBook.rim[barInPhrase][step] || 0;
        if (rimVel > 0) {
            const rv = rimVel * (vibe.percLevel / 0.032) * percScale * studyPercTrim * movDensity;
            if (rv > 0.06) {
                // Intentional laid-back snare/brush pocket on Solstice (+7ms) vs crisp on-grid Kinetic
                const snarePocket = vibe.id === 'solstice' ? 0.007 : 0;
                _schedMicroRim(_ac, time + snarePocket, rv, (step === 4 || step === 12) ? 0.04 : -0.24, ensemble);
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
        const swingAmt = _vibeId === 'solstice' ? 0.09 : (_vibeId === 'aperture' ? 0.015 : 0);
        const swing = (_stepCounter % 2 === 1) ? stepSecs * swingAmt : 0;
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

    let targetVol = inVoid ? 1.12 : (v.frozen ? 0.84 : 0.92);
    const vibeBrightOffset = vibe.id === 'kinetic' ? 700 : (vibe.id === 'aether' ? -450 : (vibe.id === 'solstice' ? -350 : 0));
    let targetCutoff = inVoid
        ? (4400 + chap.filter * 1500 + vibeBrightOffset)
        : Math.max(2200, 4200 - studyCtx.cocoon * 1900 + studyCtx.bloom * 650 + vibeBrightOffset);
    // Quieter in Void; lift masking floor to 0.055-0.080 (360-385 Hz) while actively solving to mask room noise
    let atmosTarget = studyCtx.solving
        ? clamp(0.058 + studyCtx.cocoon * 0.018, 0.055, 0.080)
        : vibe.atmosLevel * (0.88 + 0.14 * tide);
    if (hasCustomBed) atmosTarget *= 0.42;
    let atmosCut = studyCtx.solving
        ? (385 - studyCtx.cocoon * 25)
        : vibe.atmosCutoff * (0.92 + 0.12 * tide);

    // Explicit Focus AM decision: 0% pure acoustic by default, 5.5% functional beta/alpha entrainment when toggled on
    const amDepth = _focusAmEnabled ? 0.055 : 0.0;

    if (_pactPreviewActive) {
        const pv = clamp(_pactPreviewValue, 0, 100);
        const norm = pv / 100;
        targetVol = 0.32 + norm * 0.20;
        targetCutoff = pv <= 30 ? 1400 : (pv <= 62 ? 2600 : (pv <= 97 ? 3800 : 4500));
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
    // Subtle movement-level acoustic room breathing (reverb & delay swell gently between movements)
    if (now >= _wetDipUntil) {
        const movRoom = _activeMovement();
        const revScale = (movRoom && movRoom.reverbScale) ? movRoom.reverbScale : 1.0;
        const delScale = (movRoom && movRoom.delayScale) ? movRoom.delayScale : 1.0;
        if (_reverbWet) _rampParam('revWet', _reverbWet.gain, clamp(vibe.reverbWet * revScale, 0.14, 0.46), now, 0.65, 0.004);
        if (_delayWet) _rampParam('delWet', _delayWet.gain, clamp(vibe.delayWet * delScale, 0.03, 0.22), now, 0.65, 0.003);
    }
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
    const dTarget = _spatial3d ? 0.78 : 0.0001;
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
            _tonalRegionIdx = 0;
            _cofIndex = _vibe().bedRootCofIdx;
            _voicingMidi = _voiceLeadChord((_activeChord || _vibe().arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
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
    _ensureFreshOpening();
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

    const focusAmEl = document.getElementById('hb-focus-am');
    if (focusAmEl) focusAmEl.checked = Boolean(_focusAmEnabled);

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
    } else {
        _stopLoops();
        if (_ac && _masterGain) {
            _rampParam('master', _masterGain.gain, 0.0001, _ac.currentTime, 0.05, 0.0001);
        }
        // Immediately drop Safari's silent <audio> keepalive & exclusive 'playback' session
        _releaseIosAudioSession({ suspendContext: false });
        // Suspend WebAudio contexts cleanly once the 60ms fade-out completes so iOS hands audio hardware back to other apps
        setTimeout(() => {
            if (!_enabled) {
                _releaseIosAudioSession({ suspendContext: true });
            }
        }, 95);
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

function _retireMusicBuses(nowFade, fadeSecs, nextRevWet, nextDelWet) {
    let dippedRev = false;
    let dippedDel = false;
    if (!_ac || !_graphBuilt) return { dippedRev, dippedDel };
    const oldBuses = [
        _closeBus, _midBus, _farBus, _reverbSend, _delaySend,
        _bodyPianoSend, _bodyStringSend, _bodyWarmSend,
    ].filter(Boolean);
    try {
        if (_duckBus) {
            _closeBus = _ac.createGain();
            _closeBus.gain.value = 1.0;
            _closeBus.connect(_duckBus);
            _midBus = _ac.createGain();
            _midBus.gain.value = 1.0;
            _midBus.connect(_duckBus);
        }
        if (_roomStereoGain && _roomSplit) {
            _farBus = _ac.createGain();
            _farBus.gain.value = 1.0;
            _farBus.connect(_roomStereoGain);
            _farBus.connect(_roomSplit);
        }
        if (_reverbConvolver) {
            // On full vibe switch (nextRevWet != null), spin up a fresh ConvolverNode with the cached IR
            // so zero old-key energy inside the previous convolver buffer can leak back out
            if (nextRevWet != null && _reverbIrBuffer && _neuralAmBus) {
                const oldConv = _reverbConvolver;
                const oldRevWet = _reverbWet;
                const freshConv = _ac.createConvolver();
                freshConv.buffer = _reverbIrBuffer;
                const freshRevWet = _ac.createGain();
                const targetRev = Math.max(0.0001, nextRevWet);
                freshRevWet.gain.value = targetRev;
                freshConv.connect(freshRevWet);
                if (_revWowDelay) {
                    freshRevWet.connect(_revWowDelay);
                } else if (_roomStereoGain && _roomSplit) {
                    freshRevWet.connect(_roomStereoGain);
                    freshRevWet.connect(_roomSplit);
                } else {
                    freshRevWet.connect(_neuralAmBus);
                }
                _reverbConvolver = freshConv;
                _reverbWet = freshRevWet;
                _paramLast['revWet'] = targetRev;
                dippedRev = true;
                if (oldRevWet) {
                    oldBuses.push(oldRevWet);
                    try {
                        oldRevWet.gain.cancelScheduledValues(nowFade);
                        oldRevWet.gain.setValueAtTime(Math.max(0.0001, oldRevWet.gain.value || 0.0001), nowFade);
                        oldRevWet.gain.linearRampToValueAtTime(0.0001, nowFade + fadeSecs);
                    } catch (_) {}
                }
                if (oldConv) oldBuses.push(oldConv);
                // Re-point UI shimmer wet to the fresh convolver too
                if (_shimmerWet) {
                    try { _shimmerWet.disconnect(); _shimmerWet.connect(freshConv); } catch (_) {}
                }
            }
            _reverbSend = _ac.createGain();
            _reverbSend.gain.value = 0.82;
            _reverbSend.connect(_reverbConvolver);
        }
        if (_delayL) {
            _delaySend = _ac.createGain();
            _delaySend.gain.value = 0.78;
            _delaySend.connect(_delayL);
        }
        if (_bodyPianoConv) {
            _bodyPianoSend = _ac.createGain();
            _bodyPianoSend.gain.value = 0.65;
            _bodyPianoSend.connect(_bodyPianoConv);
        }
        if (_bodyStringConv) {
            _bodyStringSend = _ac.createGain();
            _bodyStringSend.gain.value = 0.65;
            _bodyStringSend.connect(_bodyStringConv);
        }
        if (_bodyWarmConv) {
            _bodyWarmSend = _ac.createGain();
            _bodyWarmSend.gain.value = 0.65;
            _bodyWarmSend.connect(_bodyWarmConv);
        }
        for (let i = 0; i < oldBuses.length; i++) {
            const b = oldBuses[i];
            try {
                b.gain.cancelScheduledValues(nowFade);
                b.gain.setValueAtTime(Math.max(0.0001, b.gain.value || 0.0001), nowFade);
                b.gain.linearRampToValueAtTime(0.0001, nowFade + fadeSecs);
            } catch (_) {}
        }
        if (!dippedRev && nextRevWet != null && _reverbWet) {
            try {
                const targetRev = Math.max(0.0001, nextRevWet);
                _reverbWet.gain.cancelScheduledValues(nowFade);
                _reverbWet.gain.setValueAtTime(Math.max(0.0001, _reverbWet.gain.value || 0.0001), nowFade);
                _reverbWet.gain.linearRampToValueAtTime(0.0001, nowFade + 0.14);
                _reverbWet.gain.setValueAtTime(0.0001, nowFade + 0.21);
                _reverbWet.gain.linearRampToValueAtTime(targetRev, nowFade + 0.26);
                _paramLast['revWet'] = targetRev;
                _wetDipUntil = Math.max(_wetDipUntil, nowFade + 0.34);
                dippedRev = true;
            } catch (_) {}
        }
        if (nextDelWet != null && _delayWet) {
            try {
                const targetDel = Math.max(0.0001, nextDelWet);
                _delayWet.gain.cancelScheduledValues(nowFade);
                _delayWet.gain.setValueAtTime(Math.max(0.0001, _delayWet.gain.value || 0.0001), nowFade);
                _delayWet.gain.linearRampToValueAtTime(0.0001, nowFade + 0.14);
                _delayWet.gain.setValueAtTime(0.0001, nowFade + 0.21);
                _delayWet.gain.linearRampToValueAtTime(targetDel, nowFade + 0.26);
                _paramLast['delWet'] = targetDel;
                dippedDel = true;
            } catch (_) {}
        }
        setTimeout(() => {
            for (let i = 0; i < oldBuses.length; i++) {
                try { oldBuses[i].disconnect(); } catch (_) {}
            }
        }, Math.round(fadeSecs * 1000) + 60);
    } catch (_) {}
    return { dippedRev, dippedDel };
}

function _jumpToSection(vibeKey) {
    if (_running && _ac && _ac.state === 'running' && _vibeId === vibeKey) {
        const nowFade = _ac.currentTime;
        _retireMusicBuses(nowFade, 0.09, null, null);
        _stepCounter = Math.floor(_stepCounter / 64) * 64;
        _barCount = Math.floor(_stepCounter / 16);
        _nextPadBar = _barCount;
        _skipBoundaryAdvance = true;
        _nextStepTime = nowFade + 0.10;
    }
}

function _syncMovementToVisualSection(vibeKey, secName) {
    const list = SUITE_MOVEMENTS[vibeKey];
    if (!Array.isArray(list)) return;
    const found = list.findIndex((m) => m.visualSection === secName);
    if (found >= 0) {
        _movementIdx = found;
        _clearingBarsRemaining = 0;
    }
}

export function _nextEndSection() {
    _endSectionIdx = (_endSectionIdx + 1) % END_SECTIONS.length;
    const sec = END_SECTIONS[_endSectionIdx];
    _syncMovementToVisualSection('aether', sec);
    _jumpToSection('aether');
    return sec;
}

export function _nextLanternSection() {
    _lanternSectionIdx = (_lanternSectionIdx + 1) % LANTERN_SECTIONS.length;
    const sec = LANTERN_SECTIONS[_lanternSectionIdx];
    _syncMovementToVisualSection('solstice', sec);
    _jumpToSection('solstice');
    return sec;
}

export function _nextRedstoneSection() {
    _redstoneSectionIdx = (_redstoneSectionIdx + 1) % REDSTONE_SECTIONS.length;
    const sec = REDSTONE_SECTIONS[_redstoneSectionIdx];
    _syncMovementToVisualSection('kinetic', sec);
    _jumpToSection('kinetic');
    return sec;
}

export function _nextOverworldSection() {
    _overworldSectionIdx = (_overworldSectionIdx + 1) % OVERWORLD_SECTIONS.length;
    const sec = OVERWORLD_SECTIONS[_overworldSectionIdx];
    _syncMovementToVisualSection('aperture', sec);
    _jumpToSection('aperture');
    return sec;
}

export function getLiveBpm() {
    return Math.round(clamp(_liveBpm || _targetBpmFor(_vibeId), 48, 136));
}

export function isAdaptiveEnabled() {
    return _adaptiveEnabled;
}

export function setAdaptiveEnabled(on) {
    _adaptiveEnabled = Boolean(on);
    return _adaptiveEnabled;
}

/**
 * Smoothly steers the unified continuous OST toward `id` (e.g. when spinning the Void dial).
 * Honors the user's chosen territory for a full movement (~18-24 bars) before the Adaptive
 * Director gently resumes organic evolution — zero bar-0 restarts or harsh silence gaps.
 */
export function steerVibe(id) {
    return setVibe(id, { seamless: true, reason: 'user-steer' });
}

export function setVibe(id, opts = {}) {
    const nextId = _normalizeVibeId(id);
    const seamless = Boolean(opts && opts.seamless);
    const reason = (opts && opts.reason) || (seamless ? 'user-steer' : 'direct');
    const wasRunning = Boolean(_running && _ac && _ac.state === 'running');
    _vibeId = nextId;
    _farBedStatusError = '';
    _savePrefs(_enabled, _vibeId);

    const vibe = _vibe();
    const ctx = _readStudyContext();
    _freshOpeningSeeded = true;
    _pendingTerritory = null;
    _pendingTerritoryAfterClearing = null;
    _candidateTerritory = null;
    _clearingBarsRemaining = 0;
    _clearingLength = 0;

    const targetBar = wasRunning ? Math.ceil(_stepCounter / 16) : 0;

    // Seed a fresh non-repeating movement, arc, theme pair & voice-led key bridge
    const { keyDist, mov } = _seedFreshTerritory(nextId, {
        seamless: wasRunning || seamless,
        avoidLastOpening: !wasRunning,
        bar: targetBar,
        inFlowPlateau: ctx.solving,
    });

    if (wasRunning) {
        // Keep transport flowing continuously (no reset to bar 0!) and align to next clean phrase entry
        _stepCounter = targetBar * 16;
        _barCount = targetBar;
        _territoryEnteredBar = targetBar;
        _territoryNextDriftBar = targetBar + 28 + Math.floor(_rng() * 16);
        _userSteerUntilBar = targetBar + Math.max(16, (mov && mov.minBars) || 18);
        _territoriesVisitedCount += 1;
        _territoryMorphsCount += 1;
        _territoryHistory.push(nextId);
        if (_territoryHistory.length > 5) _territoryHistory = _territoryHistory.slice(-5);

        _nextPadBar = targetBar;
        _nextChordBar = targetBar;
        _skipBoundaryAdvance = true;
        // Glide BPM cleanly if close, or step smoothly into the target groove
        const targetBpm = _targetBpmFor(nextId);
        if (Math.abs(targetBpm - _liveBpm) <= 14) {
            _glideLiveBpm(targetBpm, 6.0);
        } else {
            _liveBpm = targetBpm;
        }
    } else {
        _stepCounter = 0;
        _barCount = 0;
        _nextPadBar = 0;
        _nextChordBar = 0;
        _phrasesCompleted = 0;
        _territoryEnteredBar = 0;
        _territoryNextDriftBar = 28 + Math.floor(_rng() * 16);
        _userSteerUntilBar = Math.max(16, (mov && mov.minBars) || 18);
        _chapter = 'lock';
        _chapterStartBar = 0;
        _chapterEndBar = CHAPTER_SPEC.lock.minBars;
        _liveBpm = _targetBpmFor(nextId);
    }
    _swellFiredForBar = -1;

    let dippedRev = false;
    let dippedDel = false;
    if (_ac && _ac.state === 'running') {
        const nowFade = _ac.currentTime;
        // Only retire old reverb tail when jumping across distant keys (>1 fifth away); otherwise let harmony glide seamlessly!
        if (keyDist > 1 || !seamless) {
            ({ dippedRev, dippedDel } = _retireMusicBuses(nowFade, seamless ? 0.28 : 0.18, vibe.reverbWet, vibe.delayWet));
            _nextStepTime = nowFade + (seamless ? 0.34 : 0.44);
        } else {
            _nextStepTime = nowFade + 0.14;
        }
    }
    _stopFarBedLoops();
    _syncButtonUI();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('hb:vibe-change', {
                detail: { vibe: _vibeId, auto: false, reason },
            }));
        }
    } catch (_) {}

    if (_enabled) {
        if (!_ac || _ac.state !== 'running') {
            unlockAudio();
        } else if (_graphBuilt) {
            const now = _ac.currentTime;
            const rampSecs = seamless ? 1.4 : 0.35;
            _rampDspForTerritory(vibe, rampSecs);
            try {
                const curAm = _focusAmEnabled ? 0.055 : 0.0;
                if (_neuralAmBus) _rampParam('amBus', _neuralAmBus.gain, 1.0 - curAm * 0.5, now, 0.35, 0.001);
                if (_neuralAmDepthGain) _rampParam('amDepth', _neuralAmDepthGain.gain, curAm * 0.5, now, 0.35, 0.001);
                if (!dippedRev && _reverbWet) _rampParam('revWet', _reverbWet.gain, vibe.reverbWet, now, rampSecs, 0.001);
                if (_shimmerWet) _rampParam('shimWet', _shimmerWet.gain, 0.26, now, 0.35, 0.001);
                if (!dippedDel && _delayWet) _rampParam('delWet', _delayWet.gain, vibe.delayWet, now, rampSecs, 0.001);
            } catch (_) {}
            _applyHealthModulation();
            if (_farBedBuffers[_vibeId]) {
                _startFarBedLoops(_vibeId);
            } else if (_farBedMeta[_vibeId] && !_farBedDecoding[_vibeId]) {
                _decodeStoredBedForVibe(_vibeId);
            }
            // Delicate 2-note fifth cue on explicit manual switch (skipped during auto-adaptive morphs)
            if (!seamless) {
                try {
                    let pBase = _rootMidi();
                    while (pBase < 60) pBase += 12;
                    while (pBase > 71) pBase -= 12;
                    _schedMotifVoice(_ac, now + 0.22, midiToFreq(pBase), 0.72, -0.32, vibe.leadTimbre, 0.85);
                    _schedMotifVoice(_ac, now + 0.32, midiToFreq(pBase + 7), 0.68, +0.32, vibe.leadTimbre, 0.92);
                } catch (_) {}
            }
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
            _tonalRegionIdx = 0;
            _cofIndex = _vibe().bedRootCofIdx;
            _voicingMidi = _voiceLeadChord((_activeChord || _vibe().arcs[0][0]).pcs, _rootMidi(), _voicingMidi);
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

export function setFocusAm(enabled) {
    _focusAmEnabled = Boolean(enabled);
    _savePrefs(_enabled, _vibeId);
    _applyHealthModulation();
    return _focusAmEnabled;
}

export function isFocusAm() {
    return _focusAmEnabled;
}

export function cycleVibe() {
    const idx = VIBE_ORDER.indexOf(_vibeId);
    const next = VIBE_ORDER[(idx + 1) % VIBE_ORDER.length];
    return steerVibe(next);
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
    // Never wake/resume WebAudio on Safari while the user has muted Heartbeat Audio
    // (otherwise iOS interrupts background music playing in Spotify / Apple Music).
    if (!_enabled) return null;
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
    let pBase = _rootMidi();
    while (pBase < 60) pBase += 12;
    while (pBase > 71) pBase -= 12;
    const isMinor = _vibeId === 'kinetic';
    const sealIntervals = isHardcore
        ? (isMinor ? [0, 3, 7, 10, 14] : [0, 4, 7, 11, 14])
        : (isMinor ? [0, 3, 7, 10] : [0, 4, 7, 11]);
    sealIntervals.forEach((semi, idx) => {
        _schedMotifVoice(ac, now + 0.02 + idx * 0.052, midiToFreq(pBase + semi), 0.90, (idx - 1.5) * 0.35, timbre, 0.98);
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
    const themePoolDiag = COMPOSED_THEMES[_vibeId];
    const activeDiagPhrase = (themePoolDiag && themePoolDiag.length)
        ? [
            themePoolDiag[_themeAIdx % themePoolDiag.length][0],
            themePoolDiag[_themeAIdx % themePoolDiag.length][1],
            themePoolDiag[_themeBIdx % themePoolDiag.length][2],
            themePoolDiag[_themeBIdx % themePoolDiag.length][3],
        ]
        : [];
    const movDiag = _activeMovement();
    const regionDiag = _activeTonalRegion();
    const grooveListDiag = GROOVE_BOOKS[_vibeId];
    const grooveBookDiag = Array.isArray(grooveListDiag)
        ? grooveListDiag[_grooveBookIdx % grooveListDiag.length]
        : (grooveListDiag || null);
    return {
        vibe: _vibeId,
        adaptive: _adaptiveEnabled,
        liveBpm: Number(_liveBpm.toFixed(1)),
        activityTag: _lastActivityTag,
        territoriesVisited: _territoriesVisitedCount,
        territoryMorphs: _territoryMorphsCount,
        pendingTerritory: _pendingTerritory ? _pendingTerritory.vibeId : (_pendingTerritoryAfterClearing ? _pendingTerritoryAfterClearing.vibeId : null),
        chapter: _chapter,
        movement: movDiag ? movDiag.id : '',
        clearingActive: _clearingBarsRemaining > 0,
        clearingsCount: _clearingsCount,
        tonalRegion: regionDiag ? regionDiag.label : '',
        tonalShiftsCount: _tonalShiftsCount,
        grooveBook: grooveBookDiag ? grooveBookDiag.name : null,
        bassBookIndex: _bassBookIdx,
        hybridPhrasesCount: _hybridPhrasesCount,
        barCount: _barCount,
        stepCounter: _stepCounter,
        rootMidi: _rootMidi(),
        rootHz: _rootHz(),
        voicingMidi: _voicingMidi.slice(),
        motifLen: activeDiagPhrase.reduce((n, bar) => n + (bar ? bar.length : 0), 0),
        tide: _macroTide(),
        neuralAmHz: _vibe().neuralAmHz,
        neuralAmDepth: _neuralAmDepthGain ? Number((_neuralAmDepthGain.gain.value * 2).toFixed(3)) : (_focusAmEnabled ? 0.055 : 0),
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
        overworldSection: OVERWORLD_SECTIONS[_overworldSectionIdx] || 'soloPiano',
        endSection: END_SECTIONS[_endSectionIdx] || 'openingPiano',
        redstoneSection: REDSTONE_SECTIONS[_redstoneSectionIdx] || 'marimbaPulse',
        lanternSection: LANTERN_SECTIONS[_lanternSectionIdx] || 'hearthGroove',
        phraseRole: _phraseRole,
        spatial3d: _spatial3d,
        focusAm: _focusAmEnabled,
        farBed: getFarBedStatus(),
        rmsL, rmsR, stereoDiff, peak,
        subEnergy, midEnergy, airEnergy,
    };
}

/**
 * Zero-allocation per-frame audio reactivity telemetry for 3D Void Ambience.
 * Writes normalized 0..1 sub/mid/air/rms energy + active vibe/section into `out`.
 */
export function getVisualTelemetry(out = {}) {
    let sub = 0, mid = 0, air = 0, rms = 0;
    const active = Boolean(_enabled && _ac && _ac.state === 'running' && _analyserL);
    if (active) {
        try {
            const n = _analyserL.fftSize || 1024;
            const binCount = _analyserL.frequencyBinCount || (n >> 1);
            if (!_visTimeBuf || _visTimeBuf.length !== n) _visTimeBuf = new Float32Array(n);
            if (!_visFreqBuf || _visFreqBuf.length !== binCount) _visFreqBuf = new Float32Array(binCount);

            _analyserL.getFloatTimeDomainData(_visTimeBuf);
            let sumSq = 0;
            for (let i = 0; i < n; i++) {
                const s = _visTimeBuf[i];
                sumSq += s * s;
            }
            const rawRms = Math.sqrt(sumSq / n);
            rms = Math.min(1, rawRms * 5.2);

            _analyserL.getFloatFrequencyData(_visFreqBuf);
            const binHz = (_ac.sampleRate || 48000) / n;
            const sampleBand = (loHz, hiHz, gain) => {
                const lo = Math.max(1, Math.floor(loHz / binHz));
                const hi = Math.min(binCount - 1, Math.ceil(hiHz / binHz));
                let acc = 0, cnt = 0;
                for (let b = lo; b <= hi; b++) {
                    const db = _visFreqBuf[b];
                    if (Number.isFinite(db)) {
                        // Map -72dB..-14dB perceptually into 0..1
                        const norm = (db + 72) / 58;
                        if (norm > 0) acc += norm * norm;
                        cnt++;
                    }
                }
                return cnt ? Math.min(1, (acc / cnt) * gain) : 0;
            };
            sub = sampleBand(35, 145, 2.1);
            mid = sampleBand(200, 1250, 2.3);
            air = sampleBand(1500, 5200, 2.8);
        } catch (_) {}
    }

    const v = _vibe();
    out.active = active;
    out.vibe = _vibeId;
    out.bpm = v ? v.bpm : 80;
    out.sub = sub;
    out.mid = mid;
    out.air = air;
    out.rms = rms;
    out.tide = _macroTide();
    out.barCount = _barCount;
    out.stepCounter = _stepCounter;
    out.lanternSection = LANTERN_SECTIONS[_lanternSectionIdx] || 'hearthGroove';
    out.endSection = END_SECTIONS[_endSectionIdx] || 'openingPiano';
    out.overworldSection = OVERWORLD_SECTIONS[_overworldSectionIdx] || 'soloPiano';
    out.redstoneSection = REDSTONE_SECTIONS[_redstoneSectionIdx] || 'marimbaPulse';
    return out;
}

/** Pure generative progression test hook (advances N bars without AudioContext). */
export function _simulateBars(count = 64) {
    const chaptersSeen = new Set([_chapter]);
    const rootsSeen = new Set([_rootMidi()]);
    const movementsSeen = new Set([_activeMovement().id]);
    const territoriesSeen = new Set([_vibeId]);
    const grooveBooksSeen = new Set();
    const bassBooksSeen = new Set([_bassBookIdx]);
    let totalVoiceMoves = 0;
    let chordTransitions = 0;
    let mutations = 0;
    let phrasesCompleted = 0;
    const startArcs = _arcsVisitedCount;
    const startClearings = _clearingsCount;
    const startHybrids = _hybridPhrasesCount;
    const startTonalShifts = _tonalShiftsCount;
    const startMorphs = _territoryMorphsCount;
    let prevVoicing = _voicingMidi.slice();
    const startBar = _barCount;
    const initGList = GROOVE_BOOKS[_vibeId];
    if (Array.isArray(initGList) && initGList.length) grooveBooksSeen.add(initGList[_grooveBookIdx % initGList.length].name);

    for (let b = startBar; b < startBar + count; b++) {
        _barCount = b;
        if (b >= _chapterEndBar) {
            _advanceChapter(b);
            chaptersSeen.add(_chapter);
            rootsSeen.add(_rootMidi());
        }
        let clearingBar = false;
        if (_clearingBarsRemaining > 0) {
            clearingBar = true;
            _clearingBarsRemaining -= 1;
            if (_clearingBarsRemaining === 0) {
                if (_pendingTerritoryAfterClearing) {
                    const p = _pendingTerritoryAfterClearing;
                    _commitSeamlessTerritoryMorph(p.vibeId, b + 1, false, p.reason);
                    territoriesSeen.add(_vibeId);
                } else {
                    _advanceSuiteMovement(b + 1, false);
                    _nextPadBar = b + 1;
                }
                movementsSeen.add(_activeMovement().id);
                rootsSeen.add(_rootMidi());
                bassBooksSeen.add(_bassBookIdx);
                const gListNow = GROOVE_BOOKS[_vibeId];
                if (Array.isArray(gListNow) && gListNow.length) grooveBooksSeen.add(gListNow[_grooveBookIdx % gListNow.length].name);
            }
        } else if (_adaptiveEnabled && b >= _territoryNextDriftBar && b >= _movementEndBar && b >= _userSteerUntilBar) {
            const nextOrg = _pickOrganicNextTerritory(_vibeId, { cocoon: 0, isPomoBreak: false, isLateNight: false, isVault: false });
            if (nextOrg && nextOrg !== _vibeId) {
                const bpmGap = Math.abs(VIBES[nextOrg].bpm - _liveBpm);
                if (bpmGap > 16) {
                    _clearingBarsRemaining = 2;
                    _clearingLength = 2;
                    _clearingsCount += 1;
                    _clearingTotalBars += 2;
                    _pendingTerritoryAfterClearing = { vibeId: nextOrg, reason: 'journey-drift' };
                    clearingBar = true;
                    _clearingBarsRemaining -= 1;
                } else {
                    _commitSeamlessTerritoryMorph(nextOrg, b, false, 'journey-drift');
                    territoriesSeen.add(_vibeId);
                    movementsSeen.add(_activeMovement().id);
                    rootsSeen.add(_rootMidi());
                    bassBooksSeen.add(_bassBookIdx);
                }
                _liveBpm = _targetBpmFor(nextOrg);
            }
        } else if (b >= _movementEndBar) {
            const started = _maybeStartClearing(_activeMovement(), false);
            if (started > 0) {
                clearingBar = true;
                _clearingBarsRemaining -= 1;
                if (_clearingBarsRemaining === 0) {
                    _advanceSuiteMovement(b + 1, false);
                    movementsSeen.add(_activeMovement().id);
                    rootsSeen.add(_rootMidi());
                    bassBooksSeen.add(_bassBookIdx);
                    const gListNow = GROOVE_BOOKS[_vibeId];
                    if (Array.isArray(gListNow) && gListNow.length) grooveBooksSeen.add(gListNow[_grooveBookIdx % gListNow.length].name);
                    _nextPadBar = b + 1;
                }
            } else {
                _advanceSuiteMovement(b, false);
                movementsSeen.add(_activeMovement().id);
                rootsSeen.add(_rootMidi());
                bassBooksSeen.add(_bassBookIdx);
                const gListNow = GROOVE_BOOKS[_vibeId];
                if (Array.isArray(gListNow) && gListNow.length) grooveBooksSeen.add(gListNow[_grooveBookIdx % gListNow.length].name);
            }
        }

        if (!clearingBar && b > 0 && b % 4 === 0) {
            mutations++;
            phrasesCompleted++;
            _phrasesCompleted++;
            _selectNextPhraseThemes(_vibeId);
            const bassBooksNow = BASS_GRIDS[_vibe().bassStyle];
            if (_phrasesCompleted % 2 === 0 && Array.isArray(bassBooksNow) && bassBooksNow.length > 1) {
                _bassBookIdx = (_bassBookIdx + 1) % bassBooksNow.length;
                bassBooksSeen.add(_bassBookIdx);
            }
            const gListNow = GROOVE_BOOKS[_vibeId];
            if (_phrasesCompleted % 3 === 0 && Array.isArray(gListNow) && gListNow.length > 1) {
                _grooveBookIdx = (_grooveBookIdx + 1) % gListNow.length;
                grooveBooksSeen.add(gListNow[_grooveBookIdx % gListNow.length].name);
            }
        }
        if (!clearingBar && b >= _nextPadBar) {
            const movNow = _activeMovement();
            const baseHold = (movNow && movNow.holdBars) ? movNow.holdBars : ((_vibe().id === 'kinetic') ? 2 : 4);
            const holdBars = (_chapter === 'exhale') ? Math.max(4, baseHold) : baseHold;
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
        territoriesSeen: Array.from(territoriesSeen),
        territoryMorphs: _territoryMorphsCount - startMorphs,
        uniqueRoots: rootsSeen.size,
        chordTransitions,
        avgSemitoneMovePerVoice: chordTransitions ? Number((totalVoiceMoves / chordTransitions).toFixed(2)) : 0,
        mutations,
        arcsVisited: Math.max(1, _arcsVisitedCount - startArcs + 1),
        phrasesCompleted,
        movementsVisited: movementsSeen.size,
        clearings: _clearingsCount - startClearings,
        hybridPhrases: _hybridPhrasesCount - startHybrids,
        tonalShifts: _tonalShiftsCount - startTonalShifts,
        grooveBooksVisited: grooveBooksSeen.size,
        bassBooksVisited: bassBooksSeen.size,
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
            _applyHealthModulation();
        } else {
            _stopFarBedLoops();
            if (!_enabled) {
                _releaseIosAudioSession({ suspendContext: true });
            } else {
                _syncIosKeepalive(false);
                _applyHealthModulation();
            }
        }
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
            steerVibe(chip.dataset.hbVibe);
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

    const focusAmEl = document.getElementById('hb-focus-am');
    if (focusAmEl && !focusAmEl.dataset.hbBound) {
        focusAmEl.dataset.hbBound = '1';
        focusAmEl.checked = Boolean(_focusAmEnabled);
        focusAmEl.addEventListener('change', () => {
            setFocusAm(focusAmEl.checked);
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
if (!_enabled) {
    _setIosSessionType('ambient');
}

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
    getLiveBpm,
    isAdaptiveEnabled,
    setAdaptiveEnabled,
    steerVibe,
    setVibe,
    cycleVibe,
    loadFarBed,
    clearFarBed,
    setFarBedBalance,
    getFarBedStatus,
    setSpatial3d,
    isSpatial3d,
    setFocusAm,
    isFocusAm,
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
    getVisualTelemetry,
    _nextOverworldSection,
    _nextEndSection,
    _nextRedstoneSection,
    _nextLanternSection,
};

try {
    if (typeof window !== 'undefined') window.HeartbeatAudio = HeartbeatAudio;
} catch (_) {}
