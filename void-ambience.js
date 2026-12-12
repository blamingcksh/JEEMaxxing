/**
 * void-ambience.js — Extensible 3D Void Ambience Stage & Minecraft Lantern Scene
 *
 * Layers a transparent Three.js r160 spatial diorama over the pitch-black
 * #010103 Heartbeat Void (strictly behind the horological dial & HUD, and
 * strictly outside the central Heartbeat breathing aperture).
 *
 * Launches with the `solstice` (LANTERN) Minecraft shader-style hanging
 * lantern scene, architected via a pluggable vibe-scene registry so
 * Overworld (`aperture`), The End (`aether`), and Redstone (`kinetic`)
 * 3D environments drop in cleanly later.
 *
 * Pure layout, exclusion-zone, pendulum physics, and telemetry smoothing
 * helpers are exported cleanly with zero DOM/WebGL side effects at import time.
 */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
};

// ── Vibe-Scene Registry (Extensible for Overworld / The End / Redstone) ─────

export const VIBE_SCENE_META = Object.freeze({
    solstice: Object.freeze({ id: 'solstice', name: 'Lantern', implemented: true }),
    aperture: Object.freeze({ id: 'aperture', name: 'Overworld', implemented: true }),
    aether: Object.freeze({ id: 'aether', name: 'The End', implemented: true }),
    kinetic: Object.freeze({ id: 'kinetic', name: 'Redstone', implemented: true }),
});

export function hasAmbienceScene(vibeId) {
    return Boolean(VIBE_SCENE_META[vibeId] && VIBE_SCENE_META[vibeId].implemented);
}

// ── Lantern Musical Section Mood Profiles ───────────────────────────────────

export const LANTERN_SECTION_PROFILES = Object.freeze({
    hearthGroove: Object.freeze({
        glowGain: 1.00,
        swayAmp: 1.00,
        emberSpeed: 1.00,
        haloScale: 1.00,
        warmShift: 0.00, // classic golden amber
    }),
    wetHandsPiano: Object.freeze({
        glowGain: 1.08,
        swayAmp: 0.78,
        emberSpeed: 0.86,
        haloScale: 1.06,
        warmShift: 0.22, // slightly creamier crystalline gold
    }),
    guitarSway: Object.freeze({
        glowGain: 1.03,
        swayAmp: 1.24,
        emberSpeed: 0.96,
        haloScale: 1.02,
        warmShift: 0.08,
    }),
    midnightEmber: Object.freeze({
        glowGain: 0.92,
        swayAmp: 0.88,
        emberSpeed: 1.18,
        haloScale: 0.96,
        warmShift: -0.26, // deeper hearth orange-amber
    }),
});

export function getLanternSectionProfile(sectionName) {
    return LANTERN_SECTION_PROFILES[sectionName] || LANTERN_SECTION_PROFILES.hearthGroove;
}

// ── The End Musical Section Mood Profiles ───────────────────────────────────

export const END_SECTION_PROFILES = Object.freeze({
    openingPiano: Object.freeze({
        crystalGlow: 0.94,
        spinSpeed: 0.85,
        shardLift: 0.82,
        moteSpeed: 0.85,
        dragonBias: 0.35,
        violetShift: 0.14, // cooler ethereal lavender
    }),
    stringSwell: Object.freeze({
        crystalGlow: 1.12,
        spinSpeed: 1.16,
        shardLift: 1.18,
        moteSpeed: 1.12,
        dragonBias: 1.00, // prime moment for distant Ender Dragon glide
        violetShift: 0.00,
    }),
    cinematicPeak: Object.freeze({
        crystalGlow: 1.24,
        spinSpeed: 1.32,
        shardLift: 1.28,
        moteSpeed: 1.26,
        dragonBias: 1.15,
        violetShift: -0.18, // richer vivid magenta-amethyst
    }),
    endPoemFade: Object.freeze({
        crystalGlow: 0.84,
        spinSpeed: 0.68,
        shardLift: 0.65,
        moteSpeed: 0.72,
        dragonBias: 0.18,
        violetShift: 0.24, // hushed indigo twilight
    }),
});

export function getEndSectionProfile(sectionName) {
    return END_SECTION_PROFILES[sectionName] || END_SECTION_PROFILES.openingPiano;
}

// ── Redstone Musical Section Mood Profiles ──────────────────────────────────

export const REDSTONE_SECTION_PROFILES = Object.freeze({
    marimbaPulse: Object.freeze({
        pulseSpeed: 0.94,
        lampGain: 0.96,
        sparkSpeed: 0.92,
        bobAmp: 0.94,
        warmShift: 0.05,
    }),
    fullCircuit: Object.freeze({
        pulseSpeed: 1.38,
        lampGain: 1.20,
        sparkSpeed: 1.30,
        bobAmp: 1.12,
        warmShift: -0.06, // vivid energized crimson-amber
    }),
    guitarBreakdown: Object.freeze({
        pulseSpeed: 0.62,
        lampGain: 0.84,
        sparkSpeed: 0.68,
        bobAmp: 0.80,
        warmShift: 0.16, // warm lingering torchlight glow
    }),
    clockworkDrive: Object.freeze({
        pulseSpeed: 1.24,
        lampGain: 1.15,
        sparkSpeed: 1.18,
        bobAmp: 1.04,
        warmShift: -0.02,
    }),
});

export function getRedstoneSectionProfile(sectionName) {
    return REDSTONE_SECTION_PROFILES[sectionName] || REDSTONE_SECTION_PROFILES.marimbaPulse;
}

// ── Overworld Musical Section Mood Profiles ─────────────────────────────────

export const OVERWORLD_SECTION_PROFILES = Object.freeze({
    soloPiano: Object.freeze({
        fireflyGlow: 0.96,
        fireflyDrift: 0.90,
        leafFallRate: 1.00,
        cloudSpeed: 0.95,
        bobAmp: 0.92,
        moonGain: 1.00,
    }),
    celloBloom: Object.freeze({
        fireflyGlow: 1.12,
        fireflyDrift: 1.06,
        leafFallRate: 1.15,
        cloudSpeed: 1.10,
        bobAmp: 1.06,
        moonGain: 1.12,
    }),
    arpeggioFlow: Object.freeze({
        fireflyGlow: 1.22,
        fireflyDrift: 1.24,
        leafFallRate: 1.38,
        cloudSpeed: 1.18,
        bobAmp: 1.08,
        moonGain: 1.06,
    }),
    quietExhale: Object.freeze({
        fireflyGlow: 0.80,
        fireflyDrift: 0.68,
        leafFallRate: 0.70,
        cloudSpeed: 0.72,
        bobAmp: 0.78,
        moonGain: 0.92,
    }),
});

export function getOverworldSectionProfile(sectionName) {
    return OVERWORLD_SECTION_PROFILES[sectionName] || OVERWORLD_SECTION_PROFILES.soloPiano;
}

// ── Pure Layout & Zero-Center-Occlusion Geometry (Node-testable) ────────────

/**
 * Computes camera frustum half-extents at a given world Z depth for a camera at
 * (0, 0, camZ) looking down -Z with vertical FOV in degrees.
 */
export function frustumHalfExtentsAtZ(z, camZ = 10.5, fovDeg = 46, aspect = 1.6) {
    const dist = Math.max(0.5, camZ - z);
    const halfH = dist * Math.tan((fovDeg * Math.PI) / 360);
    const halfW = halfH * Math.max(0.35, aspect);
    return { halfW, halfH, dist };
}

/**
 * Generates deterministically staged Minecraft hanging lanterns framing the
 * peripheral Void across 3 depth planes (far / mid / near) while strictly
 * clearing the central Heartbeat & horological compass exclusion zone.
 *
 * Coordinates are normalized viewport offsets (nx in [-1, 1], ny in [-1, 1])
 * converted to exact world-space positions at each lantern's depth plane Z,
 * ensuring the framing stays balanced at every desktop, iPad, and mobile ratio.
 */
export function buildLanternLayout(aspect = 1.6, { camZ = 10.5, fovDeg = 46, isCompact = false } = {}) {
    const safeAspect = clamp(Number(aspect) || 1.6, 0.42, 2.8);
    const portrait = isCompact || safeAspect < 1.02;

    // Normalized screen-space definitions:
    // nx: horizontal screen position (-1 left edge .. +1 right edge)
    // ny: lantern body center vertical position (-1 bottom .. +1 top)
    // z:  world Z depth (negative = deeper into Void, positive = closer foreground)
    // scale: voxel lantern world scale
    // layer: 'far' | 'mid' | 'near'
    // Every slot strictly clears the central Heartbeat + dial exclusion circle
    // (radius ~0.46 on desktop, ~0.58 on portrait) AND leaves top-right util /
    // bottom subject buttons clean.
    const specs = portrait
        ? [
            // Portrait / compact mobile: 6 clean peripheral flank lanterns
            { nx: -0.78, ny: 0.42, z: -0.6, scale: 0.92, layer: 'mid',  phase: 0.4,  baseYaw: 0.38,  warmthBias: 0.05 },
            { nx: 0.77,  ny: 0.24, z: -0.9, scale: 0.88, layer: 'mid',  phase: 2.1,  baseYaw: -0.44, warmthBias: -0.04 },
            { nx: -0.74, ny: -0.34, z: -1.6, scale: 0.78, layer: 'mid', phase: 3.7,  baseYaw: 0.62,  warmthBias: -0.08 },
            { nx: 0.76,  ny: -0.42, z: -1.8, scale: 0.76, layer: 'mid', phase: 5.0,  baseYaw: -0.52, warmthBias: 0.06 },
            { nx: -0.46, ny: 0.66, z: -4.2, scale: 0.66, layer: 'far',  phase: 1.4,  baseYaw: 0.20,  warmthBias: -0.10 },
            { nx: 0.48,  ny: 0.62, z: -4.6, scale: 0.64, layer: 'far',  phase: 4.3,  baseYaw: -0.28, warmthBias: 0.02 },
        ]
        : [
            // Widescreen desktop / iPad: 9 layered chamber lanterns framing the Void
            // Foreground wing anchors (soft warm close-edge depth framing)
            { nx: -0.86, ny: 0.28, z: 1.5,  scale: 1.02, layer: 'near', phase: 0.6,  baseYaw: 0.42,  warmthBias: 0.04 },
            { nx: 0.87,  ny: -0.22, z: 1.2, scale: 0.96, layer: 'near', phase: 3.1,  baseYaw: -0.48, warmthBias: -0.05 },
            // Hero midground cathedral frame (crisp focal voxel craftsmanship)
            { nx: -0.62, ny: 0.36, z: -0.6, scale: 1.00, layer: 'mid',  phase: 1.3,  baseYaw: 0.32,  warmthBias: 0.08 },
            { nx: 0.64,  ny: 0.22, z: -0.8, scale: 0.96, layer: 'mid',  phase: 2.7,  baseYaw: -0.36, warmthBias: 0.02 },
            { nx: -0.67, ny: -0.34, z: -1.4, scale: 0.88, layer: 'mid', phase: 4.2,  baseYaw: 0.56,  warmthBias: -0.06 },
            { nx: 0.61,  ny: -0.38, z: -1.5, scale: 0.86, layer: 'mid', phase: 5.4,  baseYaw: -0.52, warmthBias: 0.05 },
            // Deep background atmospheric lanterns (spatial Void parallax & depth)
            { nx: -0.44, ny: 0.54, z: -4.4, scale: 0.72, layer: 'far',  phase: 0.9,  baseYaw: 0.24,  warmthBias: -0.10 },
            { nx: 0.46,  ny: 0.48, z: -4.8, scale: 0.70, layer: 'far',  phase: 3.8,  baseYaw: -0.30, warmthBias: -0.08 },
            { nx: -0.45, ny: -0.48, z: -5.2, scale: 0.66, layer: 'far', phase: 2.0,  baseYaw: 0.46,  warmthBias: -0.14 },
        ];

    const out = [];
    for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const { halfW, halfH } = frustumHalfExtentsAtZ(s.z, camZ, fovDeg, safeAspect);

        // Enforce radial exclusion clearance around center Heartbeat & horological dial
        let nx = s.nx;
        let ny = s.ny;
        // Convert normalized screen coordinates to aspect-corrected radial distance from center
        // where 1.0 = half viewport height. Dial outer halo radius is ~0.28..0.34 of halfH.
        const sx = nx * safeAspect;
        const sy = ny;
        const radial = Math.hypot(sx, sy);
        const minClearance = portrait ? 0.54 : 0.62;
        if (radial < minClearance && radial > 1e-4) {
            const push = minClearance / radial;
            nx = clamp((sx * push) / safeAspect, -0.92, 0.92);
            ny = clamp(sy * push, -0.76, 0.78);
        }

        const worldX = nx * halfW;
        const worldY = ny * halfH;
        // Anchor chain slightly above the top viewport frustum ceiling
        const anchorY = halfH + 0.85 * s.scale;
        const chainLen = Math.max(0.85, anchorY - worldY);

        // Natural physical pendulum frequency ~ sqrt(g / L)
        const swayFreq = Math.sqrt(3.4 / Math.max(1.2, chainLen));

        out.push({
            id: i,
            nx,
            ny,
            worldX,
            worldY,
            anchorX: worldX,
            anchorY,
            z: s.z,
            chainLen,
            scale: s.scale,
            layer: s.layer,
            phase: s.phase,
            baseYaw: s.baseYaw,
            swayFreq,
            warmthBias: s.warmthBias,
            depthDim: s.layer === 'far' ? 0.56 : s.layer === 'near' ? 0.88 : 1.0,
        });
    }
    return out;
}

/**
 * Pure damped harmonic pendulum integrator for hanging iron chains.
 * Updates `state` in place (zero allocations).
 */
export function stepPendulum(state, dt, {
    time = 0,
    swayFreq = 0.85,
    phase = 0,
    breezeAmp = 0.045,
    beatImpulse = 0,
    audioSub = 0,
    sectionSwayAmp = 1.0,
    sleepFreeze = 0,
    reducedMotion = false,
} = {}) {
    const safeDt = clamp(dt, 0.0005, 0.05);
    const motionScale = (reducedMotion ? 0.14 : 1.0) * lerp(1.0, 0.28, clamp(sleepFreeze, 0, 1)) * sectionSwayAmp;

    // Gentle multi-harmonic nocturnal air current + synchronized bass/cardiac nudge
    const w0 = swayFreq * 1.15;
    const breeze = (
        Math.sin(time * w0 * 0.62 + phase) * 0.65 +
        Math.sin(time * w0 * 1.13 + phase * 1.7) * 0.35
    ) * breezeAmp * motionScale;

    const pulseDir = Math.sin(time * 0.55 + phase * 1.3);
    const dynamicDrive = (beatImpulse * 0.055 + audioSub * 0.14) * pulseDir * motionScale;

    // Damped spring-pendulum ODE
    const stiffness = swayFreq * swayFreq * 2.1;
    const damping = 1.35;
    const targetTheta = breeze;
    const accel = -stiffness * (state.theta - targetTheta) - damping * state.omega + dynamicDrive;
    state.omega += accel * safeDt;
    state.theta = clamp(state.theta + state.omega * safeDt, -0.22, 0.22);

    // Subtle secondary depth sway (Z-axis swing) out of phase
    const targetPhi = Math.cos(time * w0 * 0.48 + phase * 1.9) * breezeAmp * 0.52 * motionScale;
    const accelPhi = -stiffness * 0.85 * (state.phi - targetPhi) - damping * 1.1 * state.phiVel;
    state.phiVel += accelPhi * safeDt;
    state.phi = clamp(state.phi + state.phiVel * safeDt, -0.14, 0.14);

    // Slow lantern yaw twist around chain axis
    state.yawOffset = Math.sin(time * 0.32 + phase * 2.3) * 0.18 * motionScale + state.theta * 0.35;
    return state;
}

/**
 * Pure exponential attack/release smoother for live audio telemetry.
 * Writes smoothed envelopes and transient impulse peaks into `cur` (zero alloc).
 */
export function smoothAudioTelemetry(cur, raw, dt) {
    const safeDt = clamp(dt, 0.0005, 0.05);
    const active = Boolean(raw && raw.active);
    const targetSub = active ? clamp(Number(raw.sub) || 0, 0, 1) : 0;
    const targetMid = active ? clamp(Number(raw.mid) || 0, 0, 1) : 0;
    const targetAir = active ? clamp(Number(raw.air) || 0, 0, 1) : 0;
    const targetRms = active ? clamp(Number(raw.rms) || 0, 0, 1) : 0;

    const attack = 1 - Math.exp(-safeDt * 18.0);
    const release = 1 - Math.exp(-safeDt * 4.2);

    const prevSub = cur.sub;
    const prevMid = cur.mid;

    cur.sub = lerp(cur.sub, targetSub, targetSub > cur.sub ? attack : release);
    cur.mid = lerp(cur.mid, targetMid, targetMid > cur.mid ? attack : release);
    cur.air = lerp(cur.air, targetAir, targetAir > cur.air ? attack : release);
    cur.rms = lerp(cur.rms, targetRms, targetRms > cur.rms ? attack : release);

    // Positive transient detectors for ember updraft bursts & glass shimmer
    const subDelta = Math.max(0, cur.sub - prevSub * 0.94);
    const midDelta = Math.max(0, cur.mid - prevMid * 0.95);
    cur.subHit = clamp(cur.subHit * Math.exp(-safeDt * 6.5) + subDelta * 3.8, 0, 1);
    cur.midSparkle = clamp(cur.midSparkle * Math.exp(-safeDt * 5.2) + midDelta * 3.2, 0, 1);
    cur.active = active;
    cur.lanternSection = (raw && raw.lanternSection) || cur.lanternSection || 'hearthGroove';
    cur.endSection = (raw && raw.endSection) || cur.endSection || 'openingPiano';
    cur.redstoneSection = (raw && raw.redstoneSection) || cur.redstoneSection || 'marimbaPulse';
    cur.overworldSection = (raw && raw.overworldSection) || cur.overworldSection || 'soloPiano';
    cur.stepCounter = (raw && Number.isFinite(raw.stepCounter)) ? raw.stepCounter : (cur.stepCounter || 0);
    return cur;
}

/**
 * Generates deterministically staged Minecraft obsidian pillars crowned with
 * spinning End Crystals framing the peripheral Void across 3 depth planes,
 * strictly clearing the central Heartbeat & horological compass exclusion zone.
 */
export function buildEndPillarLayout(aspect = 1.6, { camZ = 10.5, fovDeg = 46, isCompact = false } = {}) {
    const safeAspect = clamp(Number(aspect) || 1.6, 0.42, 2.8);
    const portrait = isCompact || safeAspect < 1.02;

    // nx: horizontal normalized screen coordinate (-1 left .. +1 right)
    // ny: hovering End Crystal center Y (-1 bottom .. +1 top)
    // Pillar rises from below the viewport bottom edge up to just beneath the End Crystal.
    const specs = portrait
        ? [
            { nx: -0.82, ny: 0.40,  z: -0.8, scale: 0.88, width: 0.70, layer: 'mid',  phase: 0.5, spinDir: 1 },
            { nx: 0.82,  ny: 0.32,  z: -1.1, scale: 0.84, width: 0.66, layer: 'mid',  phase: 2.3, spinDir: -1 },
            { nx: -0.68, ny: -0.42, z: -3.6, scale: 0.72, width: 0.62, layer: 'far',  phase: 4.1, spinDir: 1 },
            { nx: 0.70,  ny: -0.38, z: -4.0, scale: 0.70, width: 0.60, layer: 'far',  phase: 5.4, spinDir: -1 },
        ]
        : [
            // Near outer wing framing pillars (monumental obsidian edge depth)
            { nx: -0.86, ny: -0.02, z: 1.2,  scale: 1.02, width: 0.82, layer: 'near', phase: 0.4, spinDir: 1 },
            { nx: 0.87,  ny: -0.14, z: 1.0,  scale: 0.96, width: 0.78, layer: 'near', phase: 2.9, spinDir: -1 },
            // Hero midground obsidian towers flanking the central Heartbeat
            { nx: -0.63, ny: 0.24,  z: -0.8, scale: 0.98, width: 0.74, layer: 'mid',  phase: 1.4, spinDir: -1 },
            { nx: 0.64,  ny: 0.14,  z: -1.0, scale: 0.94, width: 0.72, layer: 'mid',  phase: 3.7, spinDir: 1 },
            { nx: -0.70, ny: -0.36, z: -1.8, scale: 0.82, width: 0.66, layer: 'mid',  phase: 4.9, spinDir: 1 },
            // Distant deep-cosmos monoliths (spatial depth in End Portal sky)
            { nx: -0.45, ny: 0.42,  z: -4.6, scale: 0.68, width: 0.62, layer: 'far',  phase: 2.1, spinDir: -1 },
            { nx: 0.48,  ny: 0.34,  z: -5.0, scale: 0.66, width: 0.60, layer: 'far',  phase: 5.2, spinDir: 1 },
        ];

    const out = [];
    for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const { halfW, halfH } = frustumHalfExtentsAtZ(s.z, camZ, fovDeg, safeAspect);

        let nx = s.nx;
        let ny = s.ny;
        const sx = nx * safeAspect;
        const sy = ny;
        const radial = Math.hypot(sx, sy);
        const minClearance = portrait ? 0.56 : 0.64;
        if (radial < minClearance && radial > 1e-4) {
            const push = minClearance / radial;
            nx = clamp((sx * push) / safeAspect, -0.92, 0.92);
            const clampedSx = nx * safeAspect;
            const remSq = minClearance * minClearance - clampedSx * clampedSx;
            if (remSq > 0) {
                const minNy = Math.sqrt(remSq);
                const signY = sy >= 0 ? 1 : -1;
                ny = clamp(signY * Math.max(Math.abs(sy * push), minNy), -0.72, 0.72);
            } else {
                ny = clamp(sy * push, -0.72, 0.72);
            }
        }

        const worldX = nx * halfW;
        const crystalY = ny * halfH;
        const baseY = -halfH - 1.35 * s.scale;
        // Bedrock pedestal sits cleanly below the hovering End Crystal
        const crownY = crystalY - 0.72 * s.scale;
        const pillarHeight = Math.max(1.2, crownY - baseY);

        out.push({
            id: i,
            nx,
            ny,
            worldX,
            crystalY,
            crownY,
            baseY,
            pillarHeight,
            width: s.width * s.scale,
            z: s.z,
            scale: s.scale,
            layer: s.layer,
            phase: s.phase,
            spinDir: s.spinDir,
            depthDim: s.layer === 'far' ? 0.58 : s.layer === 'near' ? 0.92 : 1.0,
        });
    }
    return out;
}

/**
 * Pure state integrator for the distant silent Ender Dragon silhouette gliding
 * across the upper amethyst cosmos on musical swells. Updates `state` in place.
 */
export function stepEnderDragonGlide(state, dt, {
    section = 'openingPiano',
    musicSwell = 0,
    reducedMotion = false,
    sleepFreeze = 0,
} = {}) {
    const safeDt = clamp(dt, 0.0005, 0.05);
    const motionScale = (reducedMotion ? 0.25 : 1.0) * lerp(1.0, 0.35, clamp(sleepFreeze, 0, 1));
    const profile = getEndSectionProfile(section);

    if (!state.active) {
        // Count down serenely; musical swells (stringSwell / cinematicPeak) hasten the glide naturally
        const swellAccel = 1.0 + profile.dragonBias * 1.65 + clamp(musicSwell, 0, 1.2) * 1.4;
        state.cooldown -= safeDt * swellAccel * motionScale;
        if (state.cooldown <= 0) {
            state.active = true;
            state.progress = 0;
            state.dir = state.dir >= 0 ? -1 : 1;
            state.duration = 16.0 + (state.flights % 3) * 3.5; // stately 16..23s silent crossing
            state.arcHeight = 0.52 + ((state.flights * 0.17) % 0.18); // strictly high above center Heartbeat
            state.flights = (state.flights || 0) + 1;
        }
        state.alpha = 0;
        return state;
    }

    state.progress += (safeDt / Math.max(8, state.duration)) * motionScale;
    state.wingPhase += safeDt * 3.1 * motionScale;
    state.spinePhase += safeDt * 2.6 * motionScale;

    if (state.progress >= 1.0) {
        state.active = false;
        state.progress = 0;
        state.alpha = 0;
        state.cooldown = 14.0 + ((state.flights * 5.3) % 10.0);
        return state;
    }

    const u = state.progress;
    // Fade smoothly out of the amethyst nebula on entry & dissolve back on exit
    state.alpha = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.84, 1.0, u));
    // Normalized X (-1.18 .. +1.18) and gentle high soaring parabolic arc in upper cosmos
    state.nx = lerp(-1.18, 1.18, u) * state.dir;
    state.ny = state.arcHeight + Math.sin(u * Math.PI) * 0.14 - Math.cos(state.wingPhase) * 0.012;
    state.bank = Math.cos(u * Math.PI) * 0.14 * state.dir;
    return state;
}

/**
 * Generates deterministically staged Minecraft floating deepslate circuit
 * islands (with Redstone Lamps, Repeaters, Torches, and segmented dust traces)
 * across 3 depth planes, strictly clearing the central Heartbeat exclusion zone.
 */
export function buildRedstoneCircuitLayout(aspect = 1.6, { camZ = 10.5, fovDeg = 46, isCompact = false } = {}) {
    const safeAspect = clamp(Number(aspect) || 1.6, 0.42, 2.8);
    const portrait = isCompact || safeAspect < 1.02;

    const specs = portrait
        ? [
            { nx: -0.82, ny: 0.44,  z: -0.9, scale: 0.78, layer: 'mid',  phase: 0.4, yaw: 0.34,  pitch: 0.32, flipX: false, pulseRate: 0.44 },
            { nx: 0.82,  ny: 0.34,  z: -1.1, scale: 0.76, layer: 'mid',  phase: 2.1, yaw: -0.36, pitch: 0.30, flipX: true,  pulseRate: 0.50 },
            { nx: -0.74, ny: -0.44, z: -2.2, scale: 0.68, layer: 'far',  phase: 3.8, yaw: 0.28,  pitch: 0.26, flipX: false, pulseRate: 0.38 },
            { nx: 0.76,  ny: -0.40, z: -2.5, scale: 0.66, layer: 'far',  phase: 5.1, yaw: -0.30, pitch: 0.26, flipX: true,  pulseRate: 0.42 },
        ]
        : [
            // Near outer wing circuit platforms (tactile foreground deepslate & lamp depth)
            { nx: -0.86, ny: -0.16, z: 0.9,  scale: 0.92, layer: 'near', phase: 0.3, yaw: 0.42,  pitch: 0.30, flipX: false, pulseRate: 0.46 },
            { nx: 0.86,  ny: 0.14,  z: 0.7,  scale: 0.88, layer: 'near', phase: 2.6, yaw: -0.44, pitch: 0.28, flipX: true,  pulseRate: 0.50 },
            // Hero midground circuit islands framing the Heartbeat (clear dust traces & repeaters)
            { nx: -0.63, ny: 0.34,  z: -1.0, scale: 0.90, layer: 'mid',  phase: 1.4, yaw: 0.32,  pitch: 0.34, flipX: false, pulseRate: 0.42 },
            { nx: 0.64,  ny: -0.32, z: -1.2, scale: 0.86, layer: 'mid',  phase: 3.9, yaw: -0.34, pitch: 0.28, flipX: true,  pulseRate: 0.48 },
            // Deep cavern upper/lower circuit nodes (spatial parallax)
            { nx: -0.58, ny: -0.46, z: -3.4, scale: 0.72, layer: 'far',  phase: 4.8, yaw: 0.24,  pitch: 0.26, flipX: false, pulseRate: 0.36 },
            { nx: 0.56,  ny: 0.44,  z: -3.8, scale: 0.70, layer: 'far',  phase: 1.9, yaw: -0.26, pitch: 0.32, flipX: true,  pulseRate: 0.40 },
        ];

    const out = [];
    for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const { halfW, halfH } = frustumHalfExtentsAtZ(s.z, camZ, fovDeg, safeAspect);

        let nx = s.nx;
        let ny = s.ny;
        const sx = nx * safeAspect;
        const sy = ny;
        const radial = Math.hypot(sx, sy);
        const minClearance = portrait ? 0.56 : 0.64;
        if (radial < minClearance && radial > 1e-4) {
            const push = minClearance / radial;
            nx = clamp((sx * push) / safeAspect, -0.92, 0.92);
            const clampedSx = nx * safeAspect;
            const remSq = minClearance * minClearance - clampedSx * clampedSx;
            if (remSq > 0) {
                const minNy = Math.sqrt(remSq);
                const signY = sy >= 0 ? 1 : -1;
                ny = clamp(signY * Math.max(Math.abs(sy * push), minNy), -0.72, 0.72);
            } else {
                ny = clamp(sy * push, -0.72, 0.72);
            }
        }

        out.push({
            id: i,
            nx,
            ny,
            worldX: nx * halfW,
            worldY: ny * halfH,
            z: s.z,
            scale: s.scale,
            layer: s.layer,
            phase: s.phase,
            yaw: s.yaw,
            pitch: s.pitch,
            flipX: s.flipX,
            pulseRate: s.pulseRate,
            depthDim: s.layer === 'far' ? 0.62 : s.layer === 'near' ? 0.94 : 1.0,
        });
    }
    return out;
}

/**
 * Pure zero-allocation travelling redstone signal pulse integrator.
 * Drives the travelling signal head along a circuit's segmented dust wire
 * (0 = Redstone Torch -> 0.45..0.72 = Repeater -> 0.80..1.0 = Redstone Lamp)
 * and updates repeater pegs, lamp ignition power, torch flicker, and rock bob.
 */
export function stepRedstoneSignalPulse(state, dt, {
    time = 0,
    pulseRate = 0.45,
    phase = 0,
    section = 'marimbaPulse',
    beatWave = 0,
    subHit = 0,
    midSparkle = 0,
    sleepFreeze = 0,
    reducedMotion = false,
} = {}) {
    const safeDt = clamp(dt, 0.0005, 0.05);
    const profile = getRedstoneSectionProfile(section);
    const motionScale = (reducedMotion ? 0.22 : 1.0) * lerp(1.0, 0.30, clamp(sleepFreeze, 0, 1));

    // Advance travelling signal packet along dust trace; bass transients & beat nudge momentum
    const speed = pulseRate * profile.pulseSpeed * (1.0 + clamp(beatWave, 0, 1.2) * 0.28 + clamp(subHit, 0, 1) * 0.55);
    const prevPos = state.pulsePos || 0;
    let nextPos = prevPos + safeDt * speed * motionScale;
    let arrivedAtLamp = false;
    if (prevPos < 0.82 && nextPos >= 0.82) arrivedAtLamp = true;
    if (nextPos >= 1.0) nextPos -= Math.floor(nextPos);
    state.pulsePos = nextPos;

    // Sequential 2-peg repeater activation as the signal clicks through [0.42..0.78]
    const targetRepA = (nextPos >= 0.40 && nextPos <= 0.64) ? 1.0 : 0.0;
    const targetRepB = (nextPos >= 0.54 && nextPos <= 0.78) ? 1.0 : 0.0;
    const pegSnap = 1 - Math.exp(-safeDt * 22.0);
    const pegFade = 1 - Math.exp(-safeDt * 7.5);
    state.repeaterA = lerp(state.repeaterA || 0, targetRepA, targetRepA > (state.repeaterA || 0) ? pegSnap : pegFade);
    state.repeaterB = lerp(state.repeaterB || 0, targetRepB, targetRepB > (state.repeaterB || 0) ? pegSnap : pegFade);

    // Incandescent Redstone Lamp power curve: crisp strike on arrival + beat/kick reinforcement + warm decay
    let lp = (state.lampPower || 0.25) * Math.exp(-safeDt * (reducedMotion ? 1.4 : 2.6));
    if (arrivedAtLamp) lp = Math.max(lp, 0.96);
    if (nextPos >= 0.78 && nextPos <= 0.94) {
        lp = Math.max(lp, 0.72 + clamp(beatWave, 0, 1.2) * 0.22);
    }
    lp = clamp(lp + clamp(subHit, 0, 1) * 0.28 + clamp(midSparkle, 0, 1) * 0.10, 0.16, 1.15);
    state.lampPower = lp;

    // Organic redstone torch ember flicker
    const flick = 0.88 + 0.10 * Math.sin(time * 7.4 + phase * 3.1) + 0.06 * Math.sin(time * 13.7 + phase * 5.3);
    state.torchFlicker = clamp(flick + clamp(beatWave, 0, 1) * 0.14, 0.74, 1.22);

    // Gentle buoyant hover of the floating deepslate slab
    const bobScale = profile.bobAmp * motionScale;
    state.bobY = Math.sin(time * 0.92 + phase) * 0.095 * bobScale;
    state.tiltZ = Math.cos(time * 0.64 + phase * 1.4) * 0.032 * bobScale;
    return state;
}

/**
 * Generates deterministically staged floating Minecraft Overworld grass islands
 * (alternating sculpted voxel oak trees & wildflower blossom meadows) across 3
 * depth planes, strictly clearing the central Heartbeat & dial exclusion ring.
 */
export function buildOverworldIslandLayout(aspect = 1.6, { camZ = 10.5, fovDeg = 46, isCompact = false } = {}) {
    const safeAspect = clamp(Number(aspect) || 1.6, 0.42, 2.8);
    const portrait = isCompact || safeAspect < 1.02;

    const specs = portrait
        ? [
            { nx: -0.82, ny: 0.36,  z: -1.0, scale: 0.78, layer: 'mid',  archetype: 'oak',     phase: 0.5, yaw: 0.36,  pitch: 0.22 },
            { nx: 0.82,  ny: 0.28,  z: -1.3, scale: 0.74, layer: 'mid',  archetype: 'blossom', phase: 2.2, yaw: -0.34, pitch: 0.20 },
            { nx: -0.74, ny: -0.44, z: -2.4, scale: 0.68, layer: 'far',  archetype: 'blossom', phase: 3.9, yaw: 0.28,  pitch: 0.18 },
            { nx: 0.74,  ny: -0.42, z: -2.6, scale: 0.68, layer: 'far',  archetype: 'oak',     phase: 5.2, yaw: -0.28, pitch: 0.18 },
        ]
        : [
            // Near outer wing islands (tactile floating grass blocks, oak canopy & blossoms)
            { nx: -0.86, ny: -0.22, z: 0.8,  scale: 0.92, layer: 'near', archetype: 'oak',     phase: 0.4, yaw: 0.38,  pitch: 0.22 },
            { nx: 0.86,  ny: -0.14, z: 0.6,  scale: 0.88, layer: 'near', archetype: 'blossom', phase: 2.8, yaw: -0.40, pitch: 0.20 },
            // Hero midground islands framing the Heartbeat cleanly
            { nx: -0.63, ny: 0.28,  z: -1.1, scale: 0.88, layer: 'mid',  archetype: 'blossom', phase: 1.5, yaw: 0.30,  pitch: 0.24 },
            { nx: 0.64,  ny: 0.24,  z: -1.3, scale: 0.90, layer: 'mid',  archetype: 'oak',     phase: 4.1, yaw: -0.32, pitch: 0.22 },
            // Deep background twilight meadow islands (spatial parallax)
            { nx: -0.58, ny: -0.48, z: -3.6, scale: 0.72, layer: 'far',  archetype: 'blossom', phase: 5.0, yaw: 0.22,  pitch: 0.18 },
            { nx: 0.56,  ny: -0.46, z: -4.0, scale: 0.74, layer: 'far',  archetype: 'oak',     phase: 2.1, yaw: -0.24, pitch: 0.18 },
        ];

    const out = [];
    for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const { halfW, halfH } = frustumHalfExtentsAtZ(s.z, camZ, fovDeg, safeAspect);

        let nx = s.nx;
        let ny = s.ny;
        const sx = nx * safeAspect;
        const sy = ny;
        const radial = Math.hypot(sx, sy);
        const minClearance = portrait ? 0.56 : 0.64;
        if (radial < minClearance && radial > 1e-4) {
            const push = minClearance / radial;
            nx = clamp((sx * push) / safeAspect, -0.92, 0.92);
            const clampedSx = nx * safeAspect;
            const remSq = minClearance * minClearance - clampedSx * clampedSx;
            if (remSq > 0) {
                const minNy = Math.sqrt(remSq);
                const signY = sy >= 0 ? 1 : -1;
                ny = clamp(signY * Math.max(Math.abs(sy * push), minNy), -0.72, 0.72);
            } else {
                ny = clamp(sy * push, -0.72, 0.72);
            }
        }

        out.push({
            id: i,
            nx,
            ny,
            worldX: nx * halfW,
            worldY: ny * halfH,
            z: s.z,
            scale: s.scale,
            layer: s.layer,
            archetype: s.archetype,
            phase: s.phase,
            yaw: s.yaw,
            pitch: s.pitch,
            depthDim: s.layer === 'far' ? 0.64 : s.layer === 'near' ? 0.96 : 1.0,
        });
    }
    return out;
}

/**
 * Pure zero-allocation falling leaf flutter integrator for Overworld oak & blossom canopies.
 * Advances `leaf` downward in a soft figure-eight twilight breeze, accelerated gently by
 * felt-piano transients (`midSparkle`) and Overworld section mood.
 */
export function stepOverworldLeaf(leaf, dt, {
    time = 0,
    section = 'soloPiano',
    midSparkle = 0,
    beatWave = 0,
    sleepFreeze = 0,
    reducedMotion = false,
} = {}) {
    const safeDt = clamp(dt, 0.0005, 0.05);
    const profile = getOverworldSectionProfile(section);
    const motionScale = (reducedMotion ? 0.20 : 1.0) * lerp(1.0, 0.28, clamp(sleepFreeze, 0, 1));
    const pianoLift = 1.0 + clamp(midSparkle, 0, 1) * 0.95 + clamp(beatWave, 0, 1) * 0.16;

    const prevLife = leaf.life || 0;
    let nextLife = prevLife + safeDt * (leaf.speed || 0.16) * profile.leafFallRate * pianoLift * motionScale;
    let respawned = false;
    if (nextLife >= 1.0) {
        nextLife -= Math.floor(nextLife);
        respawned = true;
    }
    leaf.life = nextLife;
    leaf.respawned = respawned;

    // Soft figure-eight breeze sway & graceful tumble
    const w = (leaf.swayFreq || 1.6) * time + (leaf.phase || 0);
    leaf.dx = Math.sin(w) * (leaf.swayAmp || 0.24) + nextLife * 0.34;
    leaf.dy = -nextLife * (leaf.fallDist || 2.1);
    leaf.dz = Math.cos(w * 0.74) * (leaf.swayAmp || 0.24) * 0.65;
    leaf.rotX = Math.sin(w * 1.15) * 0.65;
    leaf.rotY = time * 0.7 * motionScale + (leaf.phase || 0);
    leaf.rotZ = Math.cos(w * 0.92) * 0.55;
    leaf.alpha = smoothstep(0.0, 0.12, nextLife) * (1.0 - smoothstep(0.76, 1.0, nextLife));
    return leaf;
}

/**
 * Pure physically-based 2D/3D surface lighting solver for Void UI controls.
 * Given a DOM element's cached screen rectangle `{ cx, cy, w, h }` and live
 * projected 3D lantern point lights `[{ px, py, zDepth, intensity }]`, computes:
 *   - inverse-square irradiance E = sum( I * refSq / (dx^2 + dy^2 + dz^2) )
 *   - incident light direction (lx, ly)
 *   - specular/diffuse hotspot position (hx, hy) in % on the element surface
 *   - exact Lambertian bevel irradiance on all 4 edge normals (top/right/bottom/left)
 *   - physical cast shadow offset (sx, sy) pointing strictly away from incident light
 * Writes into `out` with zero allocations.
 */
export function computeSurfaceLightPhysics(rect, lights, lightCount, out = {}) {
    let vecX = 0;
    let vecY = 0;
    let totalE = 0;
    let topE = 0;
    let rightE = 0;
    let bottomE = 0;
    let leftE = 0;

    const count = Math.min(lightCount || 0, lights ? lights.length : 0);
    // Physical reference distance squared (~280px)^2 for calibrated subtle studio-candle falloff
    const refSq = 280 * 280;

    for (let i = 0; i < count; i++) {
        const l = lights[i];
        if (!l || l.intensity <= 0.001) continue;
        const dx = l.px - rect.cx;
        const dy = l.py - rect.cy;
        // Virtual Z separation between floating lantern plane & UI glass plane (~180..320px)
        const dz = l.zDepth || 220;
        const distSq = dx * dx + dy * dy + dz * dz;
        const invDist = 1 / Math.sqrt(distSq);
        const dirX = dx * invDist;
        const dirY = dy * invDist;

        // Inverse-square irradiance with smooth physical roll-off
        const irr = (l.intensity * refSq) / distSq;
        totalE += irr;
        vecX += dirX * irr;
        vecY += dirY * irr;

        // Exact Lambertian dot product against each of the 4 physical bevel edge normals
        // Top normal = (0, -1), Right = (+1, 0), Bottom = (0, +1), Left = (-1, 0)
        if (dirY < 0) topE += (-dirY) * irr;
        else bottomE += dirY * irr;
        if (dirX > 0) rightE += dirX * irr;
        else leftE += (-dirX) * irr;
    }

    const vLen = Math.hypot(vecX, vecY);
    const lx = vLen > 1e-5 ? vecX / vLen : 0;
    const ly = vLen > 1e-5 ? vecY / vLen : -1;

    // Physical tone-mapped irradiance (Reinhard compression so nearby lights never clip harshly)
    const diff = totalE / (1.0 + totalE * 1.35);

    // Specular hotspot shifts across the element face toward the net incident light vector
    const hx = clamp(50 + lx * 48, 4, 96);
    const hy = clamp(50 + ly * 48, 4, 96);

    // Edge bevel specular catches grazing light proportional to exact edge-normal irradiance
    const compress = (e) => clamp((e * 1.45) / (1.0 + e * 1.15), 0, 1);

    // Physical cast shadow projects strictly opposite the net light vector
    const shadowStrength = clamp(diff * 1.35, 0, 1);
    const sx = -lx * (2.5 + shadowStrength * 6.5);
    const sy = -ly * (2.5 + shadowStrength * 6.5);

    out.hx = hx;
    out.hy = hy;
    out.top = compress(topE);
    out.right = compress(rightE);
    out.bottom = compress(bottomE);
    out.left = compress(leftE);
    out.diffuse = clamp(diff, 0, 1);
    out.sx = sx;
    out.sy = sy;
    return out;
}

// ── Procedural Minecraft Pixel-Art Textures & Voxel Geometry Helpers ────────

function _hash2(x, y, seed = 1) {
    const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return h - Math.floor(h);
}

function _createPixelCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

function _configureCrispTexture(THREE, canvas, { srgb = true, wrap = false } = {}) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (srgb && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    if (wrap) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
    }
    tex.needsUpdate = true;
    return tex;
}

/**
 * 16x16 forged Minecraft dark iron texture with subtle pixel bevels & rivets.
 */
function _createIronPixelTexture(THREE) {
    const c = _createPixelCanvas(16, 16);
    const ctx = c.getContext('2d');
    const palette = ['#191e26', '#212732', '#2a3240', '#354052', '#445166'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const border = x === 0 || y === 0 || x === 15 || y === 15;
            const innerRim = x === 1 || y === 1 || x === 14 || y === 14;
            const n = _hash2(x, y, 11);
            let idx = n < 0.25 ? 1 : n < 0.72 ? 2 : 3;
            if (border) idx = 0;
            else if (innerRim && n > 0.45) idx = 4;
            ctx.fillStyle = palette[idx];
            ctx.fillRect(x, y, 1, 1);
        }
    }
    // Forged corner rivets
    ctx.fillStyle = '#53627a';
    ctx.fillRect(2, 2, 1, 1);
    ctx.fillRect(13, 2, 1, 1);
    ctx.fillRect(2, 13, 1, 1);
    ctx.fillRect(13, 13, 1, 1);
    return _configureCrispTexture(THREE, c, { srgb: true });
}

/**
 * 16x16 authentic Minecraft lantern side glass texture + matching emissive mask.
 * Crisp dark iron pixel frame enclosing warm pixel-art glowing flame gradient.
 */
function _createLanternGlassTextures(THREE) {
    const diffuseC = _createPixelCanvas(16, 16);
    const emissiveC = _createPixelCanvas(16, 16);
    const dCtx = diffuseC.getContext('2d');
    const eCtx = emissiveC.getContext('2d');

    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const isFrame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
            const isMullion = (x === 7 || x === 8) && (y <= 2 || y >= 13);
            if (isFrame || isMullion) {
                const n = _hash2(x, y, 23);
                dCtx.fillStyle = n > 0.65 ? '#2c3442' : n > 0.25 ? '#1f2530' : '#151922';
                dCtx.fillRect(x, y, 1, 1);
                eCtx.fillStyle = '#000000';
                eCtx.fillRect(x, y, 1, 1);
                continue;
            }

            // Distance from warm inner flame center (slightly below vertical midpoint)
            const dx = (x - 7.5) / 5.5;
            const dy = (y - 8.4) / 5.6;
            const dist = Math.hypot(dx, dy);
            const grain = (_hash2(x, y, 41) - 0.5) * 0.14;
            const heat = clamp(1.0 - dist * 0.92 + grain, 0, 1);

            let diffCol, emisCol;
            if (heat > 0.78) {
                diffCol = '#fff8dc';
                emisCol = '#fff6cc';
            } else if (heat > 0.56) {
                diffCol = '#fde073';
                emisCol = '#fcd34d';
            } else if (heat > 0.34) {
                diffCol = '#f59e0b';
                emisCol = '#f59e0b';
            } else if (heat > 0.16) {
                diffCol = '#d97706';
                emisCol = '#c2590a';
            } else {
                diffCol = '#9a3412';
                emisCol = '#7c2d12';
            }
            dCtx.fillStyle = diffCol;
            dCtx.fillRect(x, y, 1, 1);
            eCtx.fillStyle = emisCol;
            eCtx.fillRect(x, y, 1, 1);
        }
    }

    // Subtle warm top-inner highlight band for realistic voxel lantern depth
    dCtx.fillStyle = '#fbbf24';
    eCtx.fillStyle = '#d97706';
    for (let x = 3; x <= 12; x++) {
        if (x !== 7 && x !== 8) {
            dCtx.fillRect(x, 2, 1, 1);
            eCtx.fillRect(x, 2, 1, 1);
        }
    }

    return {
        map: _configureCrispTexture(THREE, diffuseC, { srgb: true }),
        emissiveMap: _configureCrispTexture(THREE, emissiveC, { srgb: true }),
    };
}

/**
 * Merges an array of simple BoxGeometries (already positioned via translate)
 * into a single indexed BufferGeometry without external BufferGeometryUtils.
 */
function _mergeBoxGeometries(THREE, boxes) {
    let totalVerts = 0;
    let totalIdx = 0;
    for (const b of boxes) {
        totalVerts += b.attributes.position.count;
        totalIdx += b.index.count;
    }
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const idx = new Uint16Array(totalIdx);

    let vOff = 0;
    let iOff = 0;
    for (const b of boxes) {
        const p = b.attributes.position.array;
        const n = b.attributes.normal.array;
        const u = b.attributes.uv.array;
        const ix = b.index.array;
        pos.set(p, vOff * 3);
        norm.set(n, vOff * 3);
        uv.set(u, vOff * 2);
        for (let k = 0; k < ix.length; k++) {
            idx[iOff + k] = ix[k] + vOff;
        }
        vOff += b.attributes.position.count;
        iOff += ix.length;
        b.dispose();
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    merged.setIndex(new THREE.BufferAttribute(idx, 1));
    merged.computeBoundingSphere();
    return merged;
}

/**
 * Builds a single 3D hollow voxel iron chain link (4 crisp iron bars forming a
 * rectangular Minecraft link) centered at origin. Instanced across all chains.
 */
function _createVoxelChainLinkGeometry(THREE) {
    const w = 0.145;
    const h = 0.27;
    const t = 0.036;
    const left = new THREE.BoxGeometry(t, h, t);
    left.translate(-w * 0.5 + t * 0.5, 0, 0);
    const right = new THREE.BoxGeometry(t, h, t);
    right.translate(w * 0.5 - t * 0.5, 0, 0);
    const top = new THREE.BoxGeometry(w, t, t);
    top.translate(0, h * 0.5 - t * 0.5, 0);
    const bot = new THREE.BoxGeometry(w, t, t);
    bot.translate(0, -h * 0.5 + t * 0.5, 0);
    return _mergeBoxGeometries(THREE, [left, right, top, bot]);
}

/**
 * Builds the forged dark-iron voxel cage of a Minecraft hanging lantern:
 * bottom plate, top collar, stepped cap, 4 proud corner struts, and top hanging bail.
 * Origin (0,0,0) sits at the center of the glowing glass chamber; top bail reaches +0.62.
 */
function _createLanternIronCageGeometry(THREE) {
    const parts = [];
    const addBox = (bw, bh, bd, x, y, z) => {
        const g = new THREE.BoxGeometry(bw, bh, bd);
        g.translate(x, y, z);
        parts.push(g);
    };

    // Bottom iron base plate + tiny underside foot
    addBox(0.66, 0.10, 0.66, 0, -0.32, 0);
    addBox(0.48, 0.04, 0.48, 0, -0.39, 0);

    // Upper iron collar + stepped Minecraft roof cap
    addBox(0.66, 0.10, 0.66, 0, 0.32, 0);
    addBox(0.46, 0.13, 0.46, 0, 0.435, 0);
    addBox(0.24, 0.04, 0.24, 0, 0.52, 0);

    // 4 proud corner iron pillars framing the recessed glowing glass
    const cx = 0.285;
    addBox(0.085, 0.54, 0.085, -cx, 0, -cx);
    addBox(0.085, 0.54, 0.085,  cx, 0, -cx);
    addBox(0.085, 0.54, 0.085, -cx, 0,  cx);
    addBox(0.085, 0.54, 0.085,  cx, 0,  cx);

    // Top open iron hanging bail (connects seamlessly to lowest iron chain link)
    addBox(0.045, 0.16, 0.045, -0.075, 0.60, 0);
    addBox(0.045, 0.16, 0.045,  0.075, 0.60, 0);
    addBox(0.195, 0.045, 0.045, 0, 0.675, 0);

    return _mergeBoxGeometries(THREE, parts);
}

// ── Custom Shader-Style Volumetric Glow Shaders ─────────────────────────────

function _createVolumetricHaloMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uPulse: { value: 0 },
            uWarmShift: { value: 0 },
            uSeed: { value: 0 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uAlpha;
            uniform float uPulse;
            uniform float uWarmShift;
            uniform float uSeed;
            varying vec2 vUv;

            void main() {
                vec2 p = vUv * 2.0 - 1.0;
                float r = length(p);
                if (r >= 1.0) discard;

                // Subtle organic flame breathe & shimmer
                float ang = atan(p.y, p.x);
                float shimmer = 1.0 + 0.045 * sin(uTime * 3.4 + uSeed * 6.28 + ang * 2.0)
                                    + 0.030 * sin(uTime * 5.7 + uSeed * 11.3);

                // Multi-stage inverse-falloff shaderpack volumetric bloom (zero hard edge)
                float edgeMask = smoothstep(1.0, 0.22, r);
                float coreGlow = exp(-r * r * (10.5 - uPulse * 2.2)) * (0.48 + uPulse * 0.28);
                float midPool  = exp(-r * (3.6 - uPulse * 0.45)) * (0.26 + uPulse * 0.14);
                float farMist  = pow(max(0.0, 1.0 - r), 2.8) * (0.11 + uPulse * 0.06);

                float intensity = (coreGlow + midPool + farMist) * edgeMask * shimmer * uAlpha;

                // Warm shader color ramp: cream-gold core -> amber mid -> deep hearth edge
                vec3 colCore = mix(vec3(1.00, 0.94, 0.72), vec3(1.00, 0.97, 0.84), max(0.0, uWarmShift));
                vec3 colMid  = mix(vec3(0.98, 0.68, 0.18), vec3(0.94, 0.46, 0.10), max(0.0, -uWarmShift));
                vec3 colEdge = vec3(0.76, 0.26, 0.05);

                vec3 col = mix(colEdge, colMid, smoothstep(0.85, 0.28, r));
                col = mix(col, colCore, smoothstep(0.36, 0.0, r));

                // Clamp alpha <= 1 and keep RGB <= alpha for Safari/iPad premultiplied safety
                float a = clamp(intensity, 0.0, 0.92);
                gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);
            }
        `,
    });
}

function _createVolumetricConeMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uPulse: { value: 0 },
            uWarmShift: { value: 0 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            varying vec3 vNormalView;
            varying vec3 vViewPos;
            void main() {
                vUv = uv;
                vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
                vViewPos = -mvPos.xyz;
                vNormalView = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mvPos;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uAlpha;
            uniform float uPulse;
            uniform float uWarmShift;
            varying vec2 vUv;
            varying vec3 vNormalView;
            varying vec3 vViewPos;

            void main() {
                // Soft edge fade using view-normal Fresnel so cone edges dissolve seamlessly
                float ndotv = abs(dot(normalize(vNormalView), normalize(vViewPos)));
                float edgeSoft = pow(clamp(ndotv, 0.0, 1.0), 2.2);

                // Vertical fade: bright just below lantern (vUv.y = 1), vanishes downward (vUv.y = 0)
                float topFade = smoothstep(1.0, 0.84, vUv.y);
                float botFade = pow(clamp(vUv.y, 0.0, 1.0), 1.9);

                float dustRipple = 0.88 + 0.12 * sin(vUv.y * 9.0 - uTime * 0.9 + vUv.x * 6.2831);
                float alpha = edgeSoft * topFade * botFade * dustRipple * (0.065 + uPulse * 0.038) * uAlpha;

                vec3 warmTop = mix(vec3(1.0, 0.80, 0.34), vec3(1.0, 0.88, 0.56), max(0.0, uWarmShift));
                vec3 warmBot = mix(vec3(0.86, 0.38, 0.08), vec3(0.78, 0.24, 0.04), max(0.0, -uWarmShift));
                vec3 col = mix(warmBot, warmTop, vUv.y);

                gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(alpha, 0.0, 0.45));
            }
        `,
    });
}

function _createDustMoteMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uSparkle: { value: 0 },
            uPixelRatio: { value: 1 },
        },
        vertexShader: /* glsl */ `
            attribute float aSize;
            attribute float aPhase;
            uniform float uTime;
            uniform float uSparkle;
            uniform float uPixelRatio;
            varying float vTwinkle;
            void main() {
                vec3 pos = position;
                pos.y += mod(uTime * 0.14 + aPhase * 3.0, 4.2) - 2.1;
                pos.x += sin(uTime * 0.45 + aPhase * 6.2831) * 0.18;
                pos.z += cos(uTime * 0.38 + aPhase * 4.7123) * 0.12;
                vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
                gl_Position = projectionMatrix * mvPos;
                float dist = max(1.0, -mvPos.z);
                float twinkle = 0.42 + 0.58 * (0.5 + 0.5 * sin(uTime * 2.2 + aPhase * 17.3));
                vTwinkle = twinkle * (0.85 + uSparkle * 0.55);
                gl_PointSize = clamp((aSize * uPixelRatio * 26.0) / dist, 1.5, 11.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uAlpha;
            varying float vTwinkle;
            void main() {
                vec2 d = gl_PointCoord - 0.5;
                float r = length(d) * 2.0;
                if (r >= 1.0) discard;
                float soft = pow(1.0 - r, 2.2);
                vec3 col = mix(vec3(0.98, 0.62, 0.16), vec3(1.0, 0.94, 0.72), soft);
                gl_FragColor = vec4(col, clamp(soft * vTwinkle * 0.48 * uAlpha, 0.0, 0.85));
            }
        `,
    });
}

// ── Minecraft Lantern 3D Scene Builder ──────────────────────────────────────

class MinecraftLanternScene {
    constructor(THREE, { isSoftwareGl = false, isCompact = false } = {}) {
        this.THREE = THREE;
        this.isSoftwareGl = isSoftwareGl;
        this.isCompact = isCompact;

        this.root = new THREE.Group();
        this.disposables = [];

        // Reusable zero-allocation scratch objects
        this._dummy = new THREE.Object3D();
        this._tmpColor = new THREE.Color();
        this._tmpVecA = new THREE.Vector3();
        this._tmpVecB = new THREE.Vector3();
        this._colHot = new THREE.Color(0xfff4b8);
        this._colAmber = new THREE.Color(0xf59e0b);
        this._colDeep = new THREE.Color(0xb91c1c);

        // Build shared procedural pixel textures & voxel geometries
        this.ironTex = _createIronPixelTexture(THREE);
        const glassTexPair = _createLanternGlassTextures(THREE);
        this.glassMap = glassTexPair.map;
        this.glassEmissive = glassTexPair.emissiveMap;
        this.disposables.push(this.ironTex, this.glassMap, this.glassEmissive);

        this.ironCageGeo = _createLanternIronCageGeometry(THREE);
        this.glassBoxGeo = new THREE.BoxGeometry(0.54, 0.54, 0.54);
        this.flameGeo = new THREE.BoxGeometry(0.16, 0.22, 0.16);
        this.haloPlaneGeo = new THREE.PlaneGeometry(3.5, 3.5);
        this.coneGeo = new THREE.CylinderGeometry(0.16, 1.38, 3.1, 16, 1, true);
        this.coneGeo.translate(0, -1.55, 0);
        this.chainLinkGeo = _createVoxelChainLinkGeometry(THREE);
        this.emberGeo = new THREE.BoxGeometry(1, 1, 1);

        this.disposables.push(
            this.ironCageGeo,
            this.glassBoxGeo,
            this.flameGeo,
            this.haloPlaneGeo,
            this.coneGeo,
            this.chainLinkGeo,
            this.emberGeo,
        );

        // Shared forged iron material (catches warm amber point-light rim highlights)
        this.ironMat = new THREE.MeshStandardMaterial({
            map: this.ironTex,
            color: 0xbac6d8,
            roughness: 0.56,
            metalness: 0.72,
            transparent: true,
            opacity: 0,
        });
        this.chainMat = new THREE.MeshStandardMaterial({
            map: this.ironTex,
            color: 0x9aa8bd,
            roughness: 0.50,
            metalness: 0.78,
            transparent: true,
            opacity: 0,
        });
        this.disposables.push(this.ironMat, this.chainMat);

        // Scene lighting calibrated for obsidian Void contrast
        this.hemiLight = new THREE.HemisphereLight(0x283a56, 0x1a0e05, 0.65);
        this.rimBackLight = new THREE.DirectionalLight(0x526b92, 0.45);
        this.rimBackLight.position.set(0, 6, 4);
        this.root.add(this.hemiLight, this.rimBackLight);

        // Pooled warm amber point lights positioned at hero wing clusters (low GPU cost)
        this.wingLights = [];
        const lightCount = isSoftwareGl ? 2 : 3;
        for (let i = 0; i < lightCount; i++) {
            const pl = new THREE.PointLight(0xffb44c, 0, 14, 1.7);
            this.root.add(pl);
            this.wingLights.push(pl);
        }

        // Dynamic lantern assemblies + single instanced iron chain mesh
        this.lanternGroup = new THREE.Group();
        this.root.add(this.lanternGroup);
        this.lanterns = [];

        this.maxChainLinks = 260;
        this.chainMesh = new THREE.InstancedMesh(this.chainLinkGeo, this.chainMat, this.maxChainLinks);
        this.chainMesh.frustumCulled = false;
        this.chainMesh.count = 0;
        this.root.add(this.chainMesh);

        // Instanced rising square Minecraft voxel embers
        this.emberCount = isSoftwareGl ? 34 : (isCompact ? 48 : 82);
        this.emberMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.disposables.push(this.emberMat);
        this.emberMesh = new THREE.InstancedMesh(this.emberGeo, this.emberMat, this.emberCount);
        this.emberMesh.frustumCulled = false;
        this.root.add(this.emberMesh);
        this.embers = [];

        // Warm ambient dust motes near lantern glow pools
        this.moteCount = isSoftwareGl ? 24 : (isCompact ? 34 : 58);
        this.moteMat = _createDustMoteMaterial(THREE);
        this.disposables.push(this.moteMat);
        this.moteGeo = new THREE.BufferGeometry();
        this.disposables.push(this.moteGeo);
        this.motes = new THREE.Points(this.moteGeo, this.moteMat);
        this.motes.frustumCulled = false;
        this.root.add(this.motes);

        // Section mood smoother
        this._mood = { glowGain: 1, swayAmp: 1, emberSpeed: 1, haloScale: 1, warmShift: 0 };
        this._aspect = 1.6;
        this.rebuildLayout(1.6, isCompact);
    }

    rebuildLayout(aspect, isCompact = false) {
        const THREE = this.THREE;
        this._aspect = aspect;
        this.isCompact = isCompact;

        // Dispose per-lantern materials from previous layout
        for (const l of this.lanterns) {
            this.lanternGroup.remove(l.anchorGroup);
            if (l.glassMat) l.glassMat.dispose();
            if (l.flameMat) l.flameMat.dispose();
            if (l.haloMat) l.haloMat.dispose();
            if (l.coneMat) l.coneMat.dispose();
        }
        this.lanterns.length = 0;

        const slots = buildLanternLayout(aspect, { camZ: 10.5, fovDeg: 46, isCompact });
        for (const slot of slots) {
            const anchorGroup = new THREE.Group();
            anchorGroup.position.set(slot.anchorX, slot.anchorY, slot.z);

            const bodyPivot = new THREE.Group();
            bodyPivot.position.set(0, -slot.chainLen, 0);
            bodyPivot.scale.setScalar(slot.scale);

            const cageMesh = new THREE.Mesh(this.ironCageGeo, this.ironMat);

            const glassMat = new THREE.MeshStandardMaterial({
                map: this.glassMap,
                emissive: new THREE.Color(0xffb838),
                emissiveMap: this.glassEmissive,
                emissiveIntensity: 1.85,
                roughness: 0.35,
                metalness: 0.05,
                transparent: true,
                opacity: 0,
            });
            const glassMesh = new THREE.Mesh(this.glassBoxGeo, glassMat);

            const flameMat = new THREE.MeshBasicMaterial({
                color: 0xfff3b0,
                transparent: true,
                opacity: 0,
            });
            const flameMesh = new THREE.Mesh(this.flameGeo, flameMat);
            flameMesh.position.y = -0.02;

            const haloMat = _createVolumetricHaloMaterial(THREE);
            haloMat.uniforms.uSeed.value = (slot.id + 1) * 0.173;
            const haloMesh = new THREE.Mesh(this.haloPlaneGeo, haloMat);
            haloMesh.position.set(0, -0.02, -0.18);
            haloMesh.renderOrder = 2;

            let coneMesh = null;
            let coneMat = null;
            // Subtle volumetric downward shaft on midground & foreground lanterns
            if (slot.layer !== 'far' && !this.isSoftwareGl) {
                coneMat = _createVolumetricConeMaterial(THREE);
                coneMesh = new THREE.Mesh(this.coneGeo, coneMat);
                coneMesh.position.set(0, -0.24, 0);
                coneMesh.renderOrder = 1;
                bodyPivot.add(coneMesh);
            }

            bodyPivot.add(cageMesh, glassMesh, flameMesh, haloMesh);
            anchorGroup.add(bodyPivot);
            this.lanternGroup.add(anchorGroup);

            // Number of alternating 90° iron links from ceiling anchor down to top bail (+0.65 * scale)
            const linkStep = 0.215 * slot.scale;
            const topBailOffset = 0.63 * slot.scale;
            const usableLen = Math.max(0.25, slot.chainLen - topBailOffset);
            const linkCount = clamp(Math.ceil(usableLen / linkStep) + 1, 2, 34);

            this.lanterns.push({
                slot,
                anchorGroup,
                bodyPivot,
                cageMesh,
                glassMesh,
                glassMat,
                flameMesh,
                flameMat,
                haloMesh,
                haloMat,
                coneMesh,
                coneMat,
                linkCount,
                linkStep,
                pendulum: { theta: 0, omega: 0, phi: 0, phiVel: 0, yawOffset: 0 },
            });
        }

        // Position pooled warm point lights at hero left/right/upper-mid lantern centroids
        this._syncWingLightPositions();

        // Seed rising embers & warm dust motes around the lanterns
        this._seedEmbers();
        this._seedDustMotes();
    }

    _syncWingLightPositions() {
        if (!this.wingLights.length || !this.lanterns.length) return;
        const leftMid = this.lanterns.find((l) => l.slot.nx < 0 && l.slot.layer === 'mid') || this.lanterns[0];
        const rightMid = this.lanterns.find((l) => l.slot.nx > 0 && l.slot.layer === 'mid') || this.lanterns[this.lanterns.length - 1];
        const nearAccent = this.lanterns.find((l) => l.slot.layer === 'near') || leftMid;

        if (this.wingLights[0] && leftMid) {
            this.wingLights[0].position.set(leftMid.slot.worldX, leftMid.slot.worldY, leftMid.slot.z + 1.2);
        }
        if (this.wingLights[1] && rightMid) {
            this.wingLights[1].position.set(rightMid.slot.worldX, rightMid.slot.worldY, rightMid.slot.z + 1.2);
        }
        if (this.wingLights[2] && nearAccent) {
            this.wingLights[2].position.set(nearAccent.slot.worldX * 0.85, nearAccent.slot.worldY - 0.6, nearAccent.slot.z + 1.0);
        }
    }

    _seedEmbers() {
        this.embers.length = 0;
        const count = this.emberCount;
        for (let i = 0; i < count; i++) {
            const e = {
                x: 0, y: 0, z: 0,
                vx: 0, vy: 0,
                life: (i / count), // stagger initial lifecycle so screen starts softly populated
                maxLife: 3.8 + _hash2(i, 3, 7) * 4.4,
                size: 0.032 + _hash2(i, 9, 13) * 0.044,
                phase: _hash2(i, 17, 29) * Math.PI * 2,
                spinSpeed: 0.8 + _hash2(i, 31, 43) * 1.9,
                lanternIdx: i % Math.max(1, this.lanterns.length),
            };
            this._respawnEmber(e, true);
            this.embers.push(e);
        }
    }

    _respawnEmber(e, staggerHeight = false) {
        const l = this.lanterns[e.lanternIdx % Math.max(1, this.lanterns.length)];
        if (!l) return;
        const s = l.slot;
        const spreadX = (Math.random() - 0.5) * 2.1 * s.scale;
        const spreadZ = (Math.random() - 0.5) * 1.4;
        // Half spawn near/below a lantern, half drift up from lower peripheral Void beneath it
        const fromBelow = Math.random() < 0.45;
        const startY = fromBelow ? s.worldY - 2.4 - Math.random() * 1.8 : s.worldY - 0.55 + (Math.random() - 0.5) * 0.8;

        e.x = s.worldX + spreadX;
        e.y = staggerHeight ? startY + e.life * 3.2 : startY;
        e.z = s.z + spreadZ;
        e.vx = (Math.random() - 0.5) * 0.14;
        e.vy = 0.42 + Math.random() * 0.52;
        if (!staggerHeight) {
            e.life = 0;
            e.maxLife = 3.6 + Math.random() * 4.2;
        }
    }

    _seedDustMotes() {
        const THREE = this.THREE;
        const n = this.moteCount;
        const positions = new Float32Array(n * 3);
        const sizes = new Float32Array(n);
        const phases = new Float32Array(n);

        for (let i = 0; i < n; i++) {
            const l = this.lanterns[i % Math.max(1, this.lanterns.length)];
            const s = l ? l.slot : { worldX: 3.2, worldY: 0, z: -1, scale: 1 };
            const r1 = _hash2(i, 5, 19) - 0.5;
            const r2 = _hash2(i, 13, 37) - 0.5;
            const r3 = _hash2(i, 29, 53) - 0.5;
            positions[i * 3] = s.worldX + r1 * 2.8 * s.scale;
            positions[i * 3 + 1] = s.worldY + r2 * 3.4;
            positions[i * 3 + 2] = s.z + r3 * 1.6;
            sizes[i] = 0.55 + _hash2(i, 41, 61) * 1.15;
            phases[i] = _hash2(i, 67, 83);
        }

        this.moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        this.moteGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
        this.moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
        this.moteGeo.computeBoundingSphere();
    }

    update(dt, time, alpha, ctx) {
        const {
            camera,
            beatWave = 0,
            freezeMix = 0,
            audio,
            reducedMotion = false,
            pixelRatio = 1,
        } = ctx;

        // Smoothly morph scene mood across the 4 Lantern musical sections
        const targetMood = getLanternSectionProfile(audio.lanternSection);
        const moodLerp = 1 - Math.exp(-dt * 1.4);
        this._mood.glowGain = lerp(this._mood.glowGain, targetMood.glowGain, moodLerp);
        this._mood.swayAmp = lerp(this._mood.swayAmp, targetMood.swayAmp, moodLerp);
        this._mood.emberSpeed = lerp(this._mood.emberSpeed, targetMood.emberSpeed, moodLerp);
        this._mood.haloScale = lerp(this._mood.haloScale, targetMood.haloScale, moodLerp);
        this._mood.warmShift = lerp(this._mood.warmShift, targetMood.warmShift, moodLerp);

        // Blend Heartbeat lub-dub cardiac wave with live Lantern music energy
        const cardiac = clamp(beatWave, 0, 1.4);
        const musicGlow = audio.active
            ? (audio.mid * 0.42 + audio.air * 0.28 + audio.subHit * 0.24 + audio.midSparkle * 0.20)
            : 0;
        const combinedPulse = clamp(cardiac * 0.42 + musicGlow, 0, 1.35);

        // Gentle descent / fade-in choreography when entering Lantern vibe
        const easeAlpha = smoothstep(0, 1, alpha);
        const entryDropOffset = (1 - easeAlpha) * 0.55;

        this.ironMat.opacity = easeAlpha;
        this.chainMat.opacity = easeAlpha * 0.94;
        this.emberMat.opacity = easeAlpha * 0.95;

        // Update pooled warm point lights
        const lightBase = (2.2 + combinedPulse * 1.65) * this._mood.glowGain * easeAlpha;
        for (let i = 0; i < this.wingLights.length; i++) {
            const flicker = 0.94 + 0.06 * Math.sin(time * (4.1 + i * 1.3) + i * 2.1);
            this.wingLights[i].intensity = lightBase * flicker;
        }

        // Step each hanging lantern's pendulum physics, volumetric shaders & instanced iron chain links
        let chainWriteIdx = 0;
        const dummy = this._dummy;

        for (let i = 0; i < this.lanterns.length; i++) {
            const l = this.lanterns[i];
            const s = l.slot;

            stepPendulum(l.pendulum, dt, {
                time,
                swayFreq: s.swayFreq,
                phase: s.phase,
                breezeAmp: s.layer === 'far' ? 0.032 : 0.052,
                beatImpulse: cardiac * 0.55,
                audioSub: audio.active ? (audio.sub * 0.6 + audio.subHit * 0.8) : 0,
                sectionSwayAmp: this._mood.swayAmp,
                sleepFreeze: freezeMix,
                reducedMotion,
            });

            // Position & swing whole hanging assembly from ceiling anchor
            l.anchorGroup.position.set(s.anchorX, s.anchorY + entryDropOffset, s.z);
            l.anchorGroup.rotation.z = l.pendulum.theta;
            l.anchorGroup.rotation.x = l.pendulum.phi;

            // Lantern body hangs at chain bottom with subtle counter-inertia & slow axial yaw
            l.bodyPivot.rotation.y = s.baseYaw + l.pendulum.yawOffset;
            l.bodyPivot.rotation.z = -l.pendulum.theta * 0.24;

            // Keep volumetric halo billboard facing camera cleanly (zero allocations)
            l.anchorGroup.updateMatrixWorld();
            l.haloMesh.lookAt(camera.position);

            // Individual candle micro-flicker layered over synced Heartbeat + music pulse
            const microFlicker = 0.94
                + 0.04 * Math.sin(time * 6.3 + s.phase * 3.1)
                + 0.025 * Math.sin(time * 11.7 + s.phase * 5.7);
            const localPulse = clamp(combinedPulse * (0.85 + 0.15 * Math.sin(s.phase + time * 0.7)), 0, 1.4);
            const depthOpacity = easeAlpha * s.depthDim;

            // Glass & inner flame breathing
            l.glassMat.opacity = depthOpacity;
            l.glassMat.emissiveIntensity = (1.55 + localPulse * 1.05) * this._mood.glowGain * microFlicker * s.depthDim;

            l.flameMat.opacity = depthOpacity * (0.86 + 0.14 * microFlicker);
            const flameScaleY = 0.88 + localPulse * 0.28 + 0.08 * Math.sin(time * 9.2 + s.phase);
            l.flameMesh.scale.set(0.95 + localPulse * 0.10, flameScaleY, 0.95 + localPulse * 0.10);

            // Volumetric halo shader uniforms
            const haloScale = (0.96 + localPulse * 0.18) * this._mood.haloScale;
            l.haloMesh.scale.setScalar(haloScale);
            l.haloMat.uniforms.uTime.value = time;
            l.haloMat.uniforms.uAlpha.value = depthOpacity * (s.layer === 'far' ? 0.62 : 0.88) * this._mood.glowGain;
            l.haloMat.uniforms.uPulse.value = localPulse;
            l.haloMat.uniforms.uWarmShift.value = clamp(this._mood.warmShift + s.warmthBias, -0.5, 0.5);

            if (l.coneMat) {
                l.coneMat.uniforms.uTime.value = time;
                l.coneMat.uniforms.uAlpha.value = depthOpacity * 0.85 * this._mood.glowGain;
                l.coneMat.uniforms.uPulse.value = localPulse;
                l.coneMat.uniforms.uWarmShift.value = clamp(this._mood.warmShift + s.warmthBias, -0.5, 0.5);
            }

            // Populate instanced alternating-90° iron chain links along this lantern's swung axis
            const sinZ = Math.sin(l.pendulum.theta);
            const cosZ = Math.cos(l.pendulum.theta);
            const sinX = Math.sin(l.pendulum.phi);
            const cosX = Math.cos(l.pendulum.phi);
            const ax = s.anchorX;
            const ay = s.anchorY + entryDropOffset;
            const az = s.z;
            const topBailY = 0.64 * s.scale;

            for (let k = 0; k < l.linkCount && chainWriteIdx < this.maxChainLinks; k++) {
                // Distance down from ceiling anchor toward lantern bail
                const distFromLantern = topBailY + k * l.linkStep;
                const dDown = s.chainLen - distFromLantern;
                if (dDown < -0.35) break;

                // Exact Rx(phi) * Rz(theta) * (0, -dDown, 0) matching Three.js XYZ Euler order
                const lx = dDown * sinZ;
                const ly = -dDown * cosZ * cosX;
                const lz = -dDown * cosZ * sinX;

                dummy.position.set(ax + lx, ay + ly, az + lz);
                dummy.rotation.set(
                    l.pendulum.phi,
                    s.baseYaw + (k % 2 === 0 ? 0 : Math.PI * 0.5),
                    l.pendulum.theta,
                );
                dummy.scale.setScalar(s.scale);
                dummy.updateMatrix();
                this.chainMesh.setMatrixAt(chainWriteIdx++, dummy.matrix);
            }
        }

        this.chainMesh.count = chainWriteIdx;
        this.chainMesh.instanceMatrix.needsUpdate = true;

        // Update rising square Minecraft voxel embers
        const emberMotion = (reducedMotion ? 0.22 : 1.0) * lerp(1.0, 0.35, freezeMix) * this._mood.emberSpeed;
        const updraftBoost = 1.0 + cardiac * 0.42 + (audio.active ? (audio.subHit * 1.15 + audio.mid * 0.48) : 0);

        for (let i = 0; i < this.embers.length; i++) {
            const e = this.embers[i];
            e.life += dt * emberMotion * (0.85 + updraftBoost * 0.22);
            if (e.life >= e.maxLife) {
                this._respawnEmber(e, false);
            }

            const tLife = clamp(e.life / e.maxLife, 0, 1);
            const curlX = Math.sin(time * 1.4 + e.phase + tLife * 5.2) * 0.24;
            const curlZ = Math.cos(time * 1.1 + e.phase * 1.3 + tLife * 4.0) * 0.16;

            e.x += (e.vx + curlX) * dt * emberMotion;
            e.y += e.vy * updraftBoost * dt * emberMotion;
            e.z += curlZ * dt * emberMotion;

            // Fade-in & cool-out size envelope (keeps crisp square Minecraft ember silhouette)
            const env = smoothstep(0.0, 0.12, tLife) * (1.0 - smoothstep(0.58, 1.0, tLife));
            const pulseSize = 1.0 + combinedPulse * 0.26;
            const sc = e.size * env * pulseSize * easeAlpha;

            dummy.position.set(e.x, e.y, e.z);
            dummy.rotation.set(
                time * e.spinSpeed + e.phase,
                time * e.spinSpeed * 0.8 + e.phase,
                time * e.spinSpeed * 0.5,
            );
            dummy.scale.setScalar(Math.max(0.0001, sc));
            dummy.updateMatrix();
            this.emberMesh.setMatrixAt(i, dummy.matrix);

            // Heat color progression: hot pale gold -> rich amber -> deep burnt ember
            if (tLife < 0.35) {
                this._tmpColor.lerpColors(this._colHot, this._colAmber, tLife / 0.35);
            } else {
                this._tmpColor.lerpColors(this._colAmber, this._colDeep, (tLife - 0.35) / 0.65);
            }
            this.emberMesh.setColorAt(i, this._tmpColor);
        }
        this.emberMesh.instanceMatrix.needsUpdate = true;
        if (this.emberMesh.instanceColor) this.emberMesh.instanceColor.needsUpdate = true;

        // Update warm dust motes
        this.moteMat.uniforms.uTime.value = time * (reducedMotion ? 0.2 : lerp(1.0, 0.38, freezeMix));
        this.moteMat.uniforms.uAlpha.value = easeAlpha * this._mood.glowGain;
        this.moteMat.uniforms.uSparkle.value = combinedPulse;
        this.moteMat.uniforms.uPixelRatio.value = pixelRatio;

        this._lastAlpha = easeAlpha;
        this._lastPulse = combinedPulse;
    }

    /**
     * Projects the live swaying 3D lanterns into screen pixels (px, py) and
     * aspect-corrected Heartbeat shader coordinates (ax, ay) with zero allocations.
     * Prioritizes near & mid lanterns (closest real light contributors).
     */
    projectLights(camera, viewW, viewH, outLights) {
        if (!camera || !outLights || !outLights.length) return 0;
        const alpha = this._lastAlpha || 0;
        if (alpha <= 0.002) return 0;
        const pulse = this._lastPulse || 0;
        const aspect = Math.max(0.1, viewW / Math.max(1, viewH));
        const maxOut = outLights.length;
        const v = this._tmpVecA;
        let written = 0;

        // First pass: near & mid lanterns (strongest real point lights), then far if slots remain
        for (let pass = 0; pass < 2 && written < maxOut; pass++) {
            for (let i = 0; i < this.lanterns.length && written < maxOut; i++) {
                const l = this.lanterns[i];
                const isFar = l.slot.layer === 'far';
                if ((pass === 0 && isFar) || (pass === 1 && !isFar)) continue;

                l.bodyPivot.getWorldPosition(v);
                const worldZ = v.z;
                v.project(camera);
                if (v.z > 1.0) continue;

                const ndcX = v.x;
                const ndcY = v.y;
                const slot = outLights[written++];
                slot.px = (ndcX * 0.5 + 0.5) * viewW;
                slot.py = (0.5 - ndcY * 0.5) * viewH;
                // Matches Heartbeat COMPOSITE_FRAG `ac = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5)`
                slot.ax = (ndcX * 0.5) * aspect;
                slot.ay = ndcY * 0.5;
                // Physical Z separation in pixels (closer near lanterns have smaller dz -> stronger grazing)
                slot.zDepth = clamp(240 - worldZ * 32, 130, 380);
                // Shader-space Z elevation in front of/behind the central Heartbeat plane
                slot.az = clamp(0.42 + worldZ * 0.08, 0.16, 0.72);
                const layerGain = l.slot.layer === 'near' ? 1.12 : l.slot.layer === 'mid' ? 1.0 : 0.42;
                slot.intensity = alpha * layerGain * (0.76 + pulse * 0.34) * this._mood.glowGain;
            }
        }
        return written;
    }

    dispose() {
        for (const l of this.lanterns) {
            if (l.glassMat) l.glassMat.dispose();
            if (l.flameMat) l.flameMat.dispose();
            if (l.haloMat) l.haloMat.dispose();
            if (l.coneMat) l.coneMat.dispose();
        }
        this.lanterns.length = 0;
        for (const d of this.disposables) {
            if (d && typeof d.dispose === 'function') d.dispose();
        }
        this.disposables.length = 0;
    }
}

// ── Minecraft The End Procedural Textures, Crystal, Dragon & 3D Scene ───────

/**
 * 16x16 authentic Minecraft obsidian pixel-art texture (deep volcanic indigo-black
 * blocks with dark fractured amethyst crystalline streaks).
 */
function _createObsidianPixelTexture(THREE) {
    const c = _createPixelCanvas(16, 16);
    const ctx = c.getContext('2d');
    const palette = ['#080610', '#0e0a1a', '#160f29', '#20153a', '#2e1e52', '#422b73'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = _hash2(x, y, 73);
            const vein = _hash2((x + y) >> 1, y >> 1, 91);
            let idx = n < 0.28 ? 0 : n < 0.62 ? 1 : n < 0.85 ? 2 : 3;
            if (vein > 0.78 && n > 0.55) idx = 4;
            if (vein > 0.90 && n > 0.72) idx = 5;
            // Subtle voxel block seam at edges
            if (x === 0 || y === 0) idx = Math.max(0, idx - 1);
            ctx.fillStyle = palette[idx];
            ctx.fillRect(x, y, 1, 1);
        }
    }
    return _configureCrispTexture(THREE, c, { srgb: true, wrap: true });
}

/**
 * 16x16 dark Minecraft bedrock cap texture for obsidian pillar pedestals.
 */
function _createBedrockPixelTexture(THREE) {
    const c = _createPixelCanvas(16, 16);
    const ctx = c.getContext('2d');
    const palette = ['#0c0b12', '#171620', '#242230', '#333042', '#464258'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = _hash2(x, y, 107);
            const idx = n < 0.22 ? 0 : n < 0.50 ? 1 : n < 0.75 ? 2 : n < 0.90 ? 3 : 4;
            ctx.fillStyle = palette[idx];
            ctx.fillRect(x, y, 1, 1);
        }
    }
    return _configureCrispTexture(THREE, c, { srgb: true });
}

/**
 * Builds a hollow 12-edge 3D voxel cube frame for Minecraft End Crystal glass cages.
 */
function _createCrystalFrameGeometry(THREE, size = 0.64, thickness = 0.048) {
    const h = size * 0.5;
    const t = thickness;
    const parts = [];
    const addBar = (bw, bh, bd, x, y, z) => {
        const g = new THREE.BoxGeometry(bw, bh, bd);
        g.translate(x, y, z);
        parts.push(g);
    };
    // 4 vertical edges
    addBar(t, size, t, -h, 0, -h);
    addBar(t, size, t,  h, 0, -h);
    addBar(t, size, t, -h, 0,  h);
    addBar(t, size, t,  h, 0,  h);
    // 4 horizontal X edges
    addBar(size, t, t, 0, -h, -h);
    addBar(size, t, t, 0,  h, -h);
    addBar(size, t, t, 0, -h,  h);
    addBar(size, t, t, 0,  h,  h);
    // 4 horizontal Z edges
    addBar(t, t, size, -h, -h, 0);
    addBar(t, t, size,  h, -h, 0);
    addBar(t, t, size, -h,  h, 0);
    addBar(t, t, size,  h,  h, 0);
    return _mergeBoxGeometries(THREE, parts);
}

/**
 * Depth-tested additive volumetric amethyst-magenta halo behind each End Crystal.
 */
function _createEndCrystalHaloMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uPulse: { value: 0 },
            uVioletShift: { value: 0 },
            uSeed: { value: 0 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uAlpha;
            uniform float uPulse;
            uniform float uVioletShift;
            uniform float uSeed;
            varying vec2 vUv;

            void main() {
                vec2 p = vUv * 2.0 - 1.0;
                float r = length(p);
                if (r >= 1.0) discard;

                float ang = atan(p.y, p.x);
                // Delicate 4-point crystalline diffraction star + smooth radial amethyst bloom
                float crossRay = pow(max(0.0, abs(cos(ang * 2.0 + uTime * 0.4 + uSeed * 6.28))), 8.0)
                                 * exp(-r * 3.8) * (0.14 + uPulse * 0.12);
                float edgeMask = smoothstep(1.0, 0.20, r);
                float coreGlow = exp(-r * r * (11.5 - uPulse * 2.4)) * (0.44 + uPulse * 0.26);
                float midPool  = exp(-r * (3.8 - uPulse * 0.45)) * (0.24 + uPulse * 0.14);
                float farMist  = pow(max(0.0, 1.0 - r), 2.9) * (0.10 + uPulse * 0.05);

                float intensity = (coreGlow + midPool + farMist + crossRay) * edgeMask * uAlpha;

                vec3 colCore = mix(vec3(0.98, 0.86, 1.00), vec3(0.92, 0.90, 1.00), max(0.0, uVioletShift));
                vec3 colMid  = mix(vec3(0.76, 0.44, 0.98), vec3(0.90, 0.34, 0.94), max(0.0, -uVioletShift));
                vec3 colEdge = vec3(0.38, 0.14, 0.68);

                vec3 col = mix(colEdge, colMid, smoothstep(0.86, 0.28, r));
                col = mix(col, colCore, smoothstep(0.34, 0.0, r));

                float a = clamp(intensity, 0.0, 0.88);
                gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);
            }
        `,
    });
}

/**
 * Builds an articulated low-poly Minecraft Ender Dragon silhouette rig with
 * hinged inner/outer flapping wings, segmented undulating neck & tail, and
 * tiny faint magenta-violet eyes.
 */
function _buildEnderDragonRig(THREE) {
    const root = new THREE.Group();
    const disposables = [];

    const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x090712,
        emissive: 0x160c28,
        emissiveIntensity: 0.42,
        roughness: 0.72,
        metalness: 0.24,
        transparent: true,
        opacity: 0,
    });
    const wingMembraneMat = new THREE.MeshStandardMaterial({
        color: 0x0e0a1c,
        emissive: 0x22123c,
        emissiveIntensity: 0.32,
        roughness: 0.85,
        metalness: 0.10,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
    });
    const eyeMat = new THREE.MeshBasicMaterial({
        color: 0xf0abfc,
        transparent: true,
        opacity: 0,
    });
    disposables.push(bodyMat, wingMembraneMat, eyeMat);

    // Core torso facing +X (rotated by root.rotation.y when gliding left/right)
    const torsoGeo = new THREE.BoxGeometry(1.55, 0.48, 0.56);
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    root.add(torso);
    disposables.push(torsoGeo);

    // Subtle dorsal spine ridge blocks on torso
    const spineGeo = new THREE.BoxGeometry(0.18, 0.14, 0.10);
    disposables.push(spineGeo);
    for (let s = -1; s <= 1; s++) {
        const sp = new THREE.Mesh(spineGeo, bodyMat);
        sp.position.set(s * 0.42, 0.30, 0);
        root.add(sp);
    }

    // Articulated neck (4 voxel segments) + sculpted snouted head & tiny violet eyes
    const neckSegGeo = new THREE.BoxGeometry(0.28, 0.24, 0.24);
    disposables.push(neckSegGeo);
    const neckJoints = [];
    let neckParent = root;
    for (let i = 0; i < 4; i++) {
        const j = new THREE.Group();
        j.position.set(i === 0 ? 0.80 : 0.27, i === 0 ? 0.08 : 0, 0);
        const seg = new THREE.Mesh(neckSegGeo, bodyMat);
        seg.position.set(0.12, 0, 0);
        j.add(seg);
        neckParent.add(j);
        neckJoints.push(j);
        neckParent = j;
    }

    const headGroup = new THREE.Group();
    headGroup.position.set(0.32, 0.02, 0);
    const skullGeo = new THREE.BoxGeometry(0.46, 0.34, 0.36);
    const snoutGeo = new THREE.BoxGeometry(0.36, 0.18, 0.24);
    const eyeGeo = new THREE.BoxGeometry(0.06, 0.05, 0.04);
    disposables.push(skullGeo, snoutGeo, eyeGeo);
    const skull = new THREE.Mesh(skullGeo, bodyMat);
    const snout = new THREE.Mesh(snoutGeo, bodyMat);
    snout.position.set(0.34, -0.05, 0);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.16, 0.05, 0.185);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.16, 0.05, -0.185);
    headGroup.add(skull, snout, eyeL, eyeR);
    neckParent.add(headGroup);

    // Articulated trailing tail (7 tapered voxel segments)
    const tailJoints = [];
    let tailParent = root;
    for (let i = 0; i < 7; i++) {
        const j = new THREE.Group();
        j.position.set(i === 0 ? -0.82 : -0.34, 0, 0);
        const sc = 1.0 - i * 0.095;
        const tGeo = new THREE.BoxGeometry(0.34, 0.24 * sc, 0.24 * sc);
        disposables.push(tGeo);
        const seg = new THREE.Mesh(tGeo, bodyMat);
        seg.position.set(-0.15, 0, 0);
        j.add(seg);
        tailParent.add(j);
        tailJoints.push(j);
        tailParent = j;
    }

    // Hinged inner & outer Minecraft wings (left +Z, right -Z)
    const innerSparGeo = new THREE.BoxGeometry(0.16, 0.12, 1.55);
    const innerWebGeo = new THREE.BoxGeometry(0.95, 0.03, 1.48);
    const outerSparGeo = new THREE.BoxGeometry(0.12, 0.10, 1.75);
    const outerWebGeo = new THREE.BoxGeometry(0.84, 0.025, 1.68);
    disposables.push(innerSparGeo, innerWebGeo, outerSparGeo, outerWebGeo);

    const makeWing = (side) => {
        const innerPivot = new THREE.Group();
        innerPivot.position.set(0.22, 0.16, side * 0.28);
        const spar1 = new THREE.Mesh(innerSparGeo, bodyMat);
        spar1.position.set(0.12, 0, side * 0.76);
        const web1 = new THREE.Mesh(innerWebGeo, wingMembraneMat);
        web1.position.set(-0.34, -0.02, side * 0.74);
        innerPivot.add(spar1, web1);

        const outerPivot = new THREE.Group();
        outerPivot.position.set(0.10, 0, side * 1.52);
        const spar2 = new THREE.Mesh(outerSparGeo, bodyMat);
        spar2.position.set(0.02, 0, side * 0.86);
        const web2 = new THREE.Mesh(outerWebGeo, wingMembraneMat);
        web2.position.set(-0.38, -0.02, side * 0.84);
        outerPivot.add(spar2, web2);

        innerPivot.add(outerPivot);
        root.add(innerPivot);
        return { innerPivot, outerPivot };
    };

    const wingL = makeWing(1);
    const wingR = makeWing(-1);

    return {
        root,
        bodyMat,
        wingMembraneMat,
        eyeMat,
        neckJoints,
        tailJoints,
        wingL,
        wingR,
        dispose() {
            for (const d of disposables) d.dispose();
        },
    };
}

class MinecraftEndScene {
    constructor(THREE, { isSoftwareGl = false, isCompact = false } = {}) {
        this.THREE = THREE;
        this.isSoftwareGl = isSoftwareGl;
        this.isCompact = isCompact;

        this.root = new THREE.Group();
        this.disposables = [];

        // Pre-allocated zero-allocation scratch math
        this._dummy = new THREE.Object3D();
        this._tmpColor = new THREE.Color();
        this._tmpVecA = new THREE.Vector3();
        this._colWhiteViolet = new THREE.Color(0xf5d0fe);
        this._colAmethyst = new THREE.Color(0xc084fc);
        this._colIndigo = new THREE.Color(0x6366f1);

        // Shared procedural Minecraft textures
        this.obsidianTex = _createObsidianPixelTexture(THREE);
        this.bedrockTex = _createBedrockPixelTexture(THREE);
        this.disposables.push(this.obsidianTex, this.bedrockTex);

        // Shared End Crystal voxel geometries
        this.outerCageGeo = _createCrystalFrameGeometry(THREE, 0.68, 0.044);
        this.innerCageGeo = _createCrystalFrameGeometry(THREE, 0.50, 0.036);
        this.coreGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
        this.haloPlaneGeo = new THREE.PlaneGeometry(3.2, 3.2);
        this.shardGeo = new THREE.BoxGeometry(1, 1, 1);
        this.moteGeo = new THREE.BoxGeometry(1, 1, 1);
        this.disposables.push(
            this.outerCageGeo,
            this.innerCageGeo,
            this.coreGeo,
            this.haloPlaneGeo,
            this.shardGeo,
            this.moteGeo,
        );

        // Shared materials for End Crystal glass frames, bedrock, shards & portal motes
        this.outerCageMat = new THREE.MeshStandardMaterial({
            color: 0xe9d5ff,
            emissive: 0x7e22ce,
            emissiveIntensity: 0.42,
            roughness: 0.18,
            metalness: 0.25,
            transparent: true,
            opacity: 0,
        });
        this.innerCageMat = new THREE.MeshStandardMaterial({
            color: 0xf5d0fe,
            emissive: 0xa855f7,
            emissiveIntensity: 0.65,
            roughness: 0.14,
            metalness: 0.20,
            transparent: true,
            opacity: 0,
        });
        this.bedrockMat = new THREE.MeshStandardMaterial({
            map: this.bedrockTex,
            color: 0xa19eb8,
            roughness: 0.78,
            metalness: 0.18,
            transparent: true,
            opacity: 0,
        });
        this.shardMat = new THREE.MeshStandardMaterial({
            map: this.obsidianTex,
            color: 0x9b8ec4,
            roughness: 0.58,
            metalness: 0.36,
            transparent: true,
            opacity: 0,
        });
        this.moteMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        });
        this.disposables.push(this.outerCageMat, this.innerCageMat, this.bedrockMat, this.shardMat, this.moteMat);

        // Calibrated End dimension lighting: cool moonlight zenith + pooled amethyst crystal lights
        this.hemiLight = new THREE.HemisphereLight(0x4c3a82, 0x0b0818, 0.72);
        this.rimLight = new THREE.DirectionalLight(0x8b6fd6, 0.48);
        this.rimLight.position.set(0, 5, 6);
        this.root.add(this.hemiLight, this.rimLight);

        this.wingLights = [];
        const lightCount = isSoftwareGl ? 2 : 3;
        for (let i = 0; i < lightCount; i++) {
            const pl = new THREE.PointLight(0xd084fc, 0, 15, 1.65);
            this.root.add(pl);
            this.wingLights.push(pl);
        }

        this.pillarGroup = new THREE.Group();
        this.root.add(this.pillarGroup);
        this.pillars = [];

        // Instanced zero-gravity floating obsidian shards
        this.shardCount = isSoftwareGl ? 18 : (isCompact ? 24 : 42);
        this.shardMesh = new THREE.InstancedMesh(this.shardGeo, this.shardMat, this.shardCount);
        this.shardMesh.frustumCulled = false;
        this.root.add(this.shardMesh);
        this.shards = [];

        // Instanced drifting purple End portal motes
        this.moteCount = isSoftwareGl ? 30 : (isCompact ? 42 : 76);
        this.moteMesh = new THREE.InstancedMesh(this.moteGeo, this.moteMat, this.moteCount);
        this.moteMesh.frustumCulled = false;
        this.root.add(this.moteMesh);
        this.motes = [];

        // Distant silent articulated Ender Dragon silhouette (deep cosmic background z = -11.5)
        this.dragon = _buildEnderDragonRig(THREE);
        this.dragon.root.visible = false;
        this.root.add(this.dragon.root);
        this.dragonState = {
            active: false,
            progress: 0,
            cooldown: 4.5, // first serene crossing appears shortly after settling in The End
            dir: 1,
            duration: 17.5,
            arcHeight: 0.56,
            wingPhase: 0,
            spinePhase: 0,
            alpha: 0,
            nx: 0,
            ny: 0.56,
            bank: 0,
            flights: 0,
        };

        this._mood = { crystalGlow: 1, spinSpeed: 1, shardLift: 1, moteSpeed: 1, dragonBias: 0.5, violetShift: 0 };
        this._lastAlpha = 0;
        this._lastPulse = 0;
        this._aspect = 1.6;
        this.rebuildLayout(1.6, isCompact);
    }

    rebuildLayout(aspect, isCompact = false) {
        const THREE = this.THREE;
        this._aspect = aspect;
        this.isCompact = isCompact;

        for (const p of this.pillars) {
            this.pillarGroup.remove(p.group);
            if (p.columnGeo) p.columnGeo.dispose();
            if (p.pedestalGeo) p.pedestalGeo.dispose();
            if (p.pillarTex) p.pillarTex.dispose();
            if (p.pillarMat) p.pillarMat.dispose();
            if (p.coreMat) p.coreMat.dispose();
            if (p.haloMat) p.haloMat.dispose();
        }
        this.pillars.length = 0;

        const slots = buildEndPillarLayout(aspect, { camZ: 10.5, fovDeg: 46, isCompact });
        for (const slot of slots) {
            const group = new THREE.Group();
            group.position.set(slot.worldX, 0, slot.z);

            // Cloned repeating obsidian texture so square pixel tiles match each pillar's height
            const pillarTex = this.obsidianTex.clone();
            pillarTex.needsUpdate = true;
            pillarTex.wrapS = THREE.RepeatWrapping;
            pillarTex.wrapT = THREE.RepeatWrapping;
            pillarTex.repeat.set(1, Math.max(1, Math.round(slot.pillarHeight / Math.max(0.35, slot.width))));

            const pillarMat = new THREE.MeshStandardMaterial({
                map: pillarTex,
                color: slot.layer === 'far' ? 0x6f6496 : 0xb4a4db,
                roughness: 0.62,
                metalness: 0.34,
                transparent: true,
                opacity: 0,
            });

            const columnGeo = new THREE.BoxGeometry(slot.width, slot.pillarHeight, slot.width);
            const columnMesh = new THREE.Mesh(columnGeo, pillarMat);
            columnMesh.position.y = slot.baseY + slot.pillarHeight * 0.5;
            columnMesh.rotation.y = (slot.id % 2 === 0 ? 0.24 : -0.28);

            const pedW = slot.width * 0.88;
            const pedH = 0.22 * slot.scale;
            const pedestalGeo = new THREE.BoxGeometry(pedW, pedH, pedW);
            const pedestalMesh = new THREE.Mesh(pedestalGeo, this.bedrockMat);
            pedestalMesh.position.y = slot.crownY + pedH * 0.5;
            pedestalMesh.rotation.y = columnMesh.rotation.y;

            // Hovering counter-rotating End Crystal assembly
            const crystalPivot = new THREE.Group();
            crystalPivot.position.set(0, slot.crystalY, 0);
            crystalPivot.scale.setScalar(slot.scale);

            const outerCage = new THREE.Mesh(this.outerCageGeo, this.outerCageMat);
            const innerCage = new THREE.Mesh(this.innerCageGeo, this.innerCageMat);
            const coreMat = new THREE.MeshStandardMaterial({
                color: 0xf5d0fe,
                emissive: new THREE.Color(0xd946ef),
                emissiveIntensity: 2.0,
                roughness: 0.20,
                metalness: 0.15,
                transparent: true,
                opacity: 0,
            });
            const coreMesh = new THREE.Mesh(this.coreGeo, coreMat);

            const haloMat = _createEndCrystalHaloMaterial(THREE);
            haloMat.uniforms.uSeed.value = (slot.id + 1) * 0.231;
            const haloMesh = new THREE.Mesh(this.haloPlaneGeo, haloMat);
            haloMesh.position.set(0, 0, -0.22);
            haloMesh.renderOrder = 2;

            crystalPivot.add(outerCage, innerCage, coreMesh, haloMesh);
            group.add(columnMesh, pedestalMesh, crystalPivot);
            this.pillarGroup.add(group);

            this.pillars.push({
                slot,
                group,
                columnGeo,
                pedestalGeo,
                pillarTex,
                pillarMat,
                crystalPivot,
                outerCage,
                innerCage,
                coreMesh,
                coreMat,
                haloMesh,
                haloMat,
                spinAngle: slot.phase,
            });
        }

        this._syncWingLightPositions();
        this._seedShards();
        this._seedMotes();
    }

    _syncWingLightPositions() {
        if (!this.wingLights.length || !this.pillars.length) return;
        const leftHero = this.pillars.find((p) => p.slot.nx < 0 && p.slot.layer === 'mid') || this.pillars[0];
        const rightHero = this.pillars.find((p) => p.slot.nx > 0 && p.slot.layer === 'mid') || this.pillars[this.pillars.length - 1];
        const nearAccent = this.pillars.find((p) => p.slot.layer === 'near') || leftHero;
        if (this.wingLights[0] && leftHero) {
            this.wingLights[0].position.set(leftHero.slot.worldX, leftHero.slot.crystalY, leftHero.slot.z + 1.3);
        }
        if (this.wingLights[1] && rightHero) {
            this.wingLights[1].position.set(rightHero.slot.worldX, rightHero.slot.crystalY, rightHero.slot.z + 1.3);
        }
        if (this.wingLights[2] && nearAccent) {
            this.wingLights[2].position.set(nearAccent.slot.worldX * 0.9, nearAccent.slot.crystalY + 0.3, nearAccent.slot.z + 1.1);
        }
    }

    _seedShards() {
        this.shards.length = 0;
        for (let i = 0; i < this.shardCount; i++) {
            const p = this.pillars[i % Math.max(1, this.pillars.length)];
            const s = p ? p.slot : { worldX: 3.4, crystalY: 0, z: -1, scale: 1 };
            const r1 = _hash2(i, 3, 19) - 0.5;
            const r2 = _hash2(i, 11, 31) - 0.5;
            const r3 = _hash2(i, 23, 47) - 0.5;
            this.shards.push({
                baseX: s.worldX + r1 * 2.5 * s.scale,
                baseY: s.crystalY + r2 * 3.6 + 0.35,
                baseZ: s.z + r3 * 1.8,
                sx: 0.08 + _hash2(i, 5, 7) * 0.14,
                sy: 0.07 + _hash2(i, 13, 17) * 0.18,
                sz: 0.08 + _hash2(i, 29, 37) * 0.14,
                phase: _hash2(i, 41, 53) * Math.PI * 2,
                bobSpeed: 0.32 + _hash2(i, 59, 67) * 0.42,
                bobAmp: 0.14 + _hash2(i, 71, 79) * 0.24,
                spinX: (_hash2(i, 83, 89) - 0.5) * 0.55,
                spinY: (_hash2(i, 97, 101) - 0.5) * 0.65,
            });
        }
    }

    _seedMotes() {
        this.motes.length = 0;
        for (let i = 0; i < this.moteCount; i++) {
            const m = {
                x: 0, y: 0, z: 0,
                vx: 0, vy: 0,
                life: i / Math.max(1, this.moteCount),
                maxLife: 4.2 + _hash2(i, 7, 13) * 4.6,
                size: 0.028 + _hash2(i, 19, 29) * 0.038,
                phase: _hash2(i, 37, 43) * Math.PI * 2,
                pillarIdx: i % Math.max(1, this.pillars.length),
            };
            this._respawnMote(m, true);
            this.motes.push(m);
        }
    }

    _respawnMote(m, staggerHeight = false) {
        const p = this.pillars[m.pillarIdx % Math.max(1, this.pillars.length)];
        if (!p) return;
        const s = p.slot;
        m.x = s.worldX + (Math.random() - 0.5) * 2.4 * s.scale;
        const startY = s.crystalY - 1.6 + (Math.random() - 0.5) * 1.4;
        m.y = staggerHeight ? startY + m.life * 2.8 : startY;
        m.z = s.z + (Math.random() - 0.5) * 1.6;
        m.vx = (Math.random() - 0.5) * 0.16;
        m.vy = 0.28 + Math.random() * 0.36;
        if (!staggerHeight) {
            m.life = 0;
            m.maxLife = 4.0 + Math.random() * 4.5;
        }
    }

    update(dt, time, alpha, ctx) {
        const {
            camera,
            beatWave = 0,
            freezeMix = 0,
            audio,
            reducedMotion = false,
        } = ctx;

        const targetMood = getEndSectionProfile(audio.endSection);
        const moodLerp = 1 - Math.exp(-dt * 1.2);
        this._mood.crystalGlow = lerp(this._mood.crystalGlow, targetMood.crystalGlow, moodLerp);
        this._mood.spinSpeed = lerp(this._mood.spinSpeed, targetMood.spinSpeed, moodLerp);
        this._mood.shardLift = lerp(this._mood.shardLift, targetMood.shardLift, moodLerp);
        this._mood.moteSpeed = lerp(this._mood.moteSpeed, targetMood.moteSpeed, moodLerp);
        this._mood.dragonBias = lerp(this._mood.dragonBias, targetMood.dragonBias, moodLerp);
        this._mood.violetShift = lerp(this._mood.violetShift, targetMood.violetShift, moodLerp);

        const cardiac = clamp(beatWave, 0, 1.4);
        const musicSwell = audio.active
            ? (audio.mid * 0.55 + audio.air * 0.35 + audio.rms * 0.32 + audio.midSparkle * 0.24)
            : 0;
        const combinedPulse = clamp(cardiac * 0.38 + musicSwell, 0, 1.35);

        const easeAlpha = smoothstep(0, 1, alpha);
        const riseOffset = (1 - easeAlpha) * 0.65;

        this.outerCageMat.opacity = easeAlpha * 0.74;
        this.innerCageMat.opacity = easeAlpha * 0.82;
        this.bedrockMat.opacity = easeAlpha;
        this.shardMat.opacity = easeAlpha * 0.92;
        this.moteMat.opacity = easeAlpha * 0.92;

        // Pooled violet point lights breathing with piano & cello swells
        const lightBase = (2.1 + combinedPulse * 1.7) * this._mood.crystalGlow * easeAlpha;
        for (let i = 0; i < this.wingLights.length; i++) {
            const breathe = 0.92 + 0.08 * Math.sin(time * (1.8 + i * 0.7) + i * 1.9);
            this.wingLights[i].intensity = lightBase * breathe;
        }

        const motionScale = (reducedMotion ? 0.16 : 1.0) * lerp(1.0, 0.32, freezeMix);

        // Update obsidian pillars & counter-rotating End Crystals
        for (let i = 0; i < this.pillars.length; i++) {
            const p = this.pillars[i];
            const s = p.slot;

            p.group.position.set(s.worldX, -riseOffset, s.z);
            p.pillarMat.opacity = easeAlpha * s.depthDim;

            const spinRate = (0.72 + combinedPulse * 0.42) * this._mood.spinSpeed * motionScale;
            p.spinAngle += dt * spinRate * s.spinDir;

            const bob = Math.sin(time * 1.25 + s.phase) * 0.14 * s.scale * motionScale;
            p.crystalPivot.position.y = s.crystalY + bob;

            // Classic Minecraft End Crystal skewed double-frame counter-rotation
            p.outerCage.rotation.set(
                0.58 + p.spinAngle * 0.62,
                p.spinAngle,
                0.42 + p.spinAngle * 0.38,
            );
            p.innerCage.rotation.set(
                -0.65 - p.spinAngle * 0.78,
                -p.spinAngle * 1.18,
                0.52 - p.spinAngle * 0.44,
            );
            p.coreMesh.rotation.set(
                Math.PI * 0.25 + p.spinAngle * 0.9,
                p.spinAngle * 1.35,
                Math.PI * 0.25,
            );
            const coreScale = 0.94 + combinedPulse * 0.18;
            p.coreMesh.scale.setScalar(coreScale);

            const depthOp = easeAlpha * s.depthDim;
            p.coreMat.opacity = depthOp;
            p.coreMat.emissiveIntensity = (1.65 + combinedPulse * 1.25) * this._mood.crystalGlow * s.depthDim;

            // Keep volumetric crystal halo cleanly billboarded toward camera
            p.group.updateMatrixWorld();
            p.haloMesh.lookAt(camera.position);
            p.haloMesh.scale.setScalar(0.92 + combinedPulse * 0.20);
            p.haloMat.uniforms.uTime.value = time;
            p.haloMat.uniforms.uAlpha.value = depthOp * (s.layer === 'far' ? 0.56 : 0.84) * this._mood.crystalGlow;
            p.haloMat.uniforms.uPulse.value = combinedPulse;
            p.haloMat.uniforms.uVioletShift.value = this._mood.violetShift;
        }

        // Update zero-gravity floating obsidian shards
        const dummy = this._dummy;
        for (let i = 0; i < this.shards.length; i++) {
            const sh = this.shards[i];
            const lift = Math.sin(time * sh.bobSpeed + sh.phase) * sh.bobAmp * this._mood.shardLift * motionScale
                       + combinedPulse * 0.08 * motionScale;
            dummy.position.set(
                sh.baseX + Math.cos(time * sh.bobSpeed * 0.7 + sh.phase) * 0.09 * motionScale,
                sh.baseY + lift - riseOffset * 0.6,
                sh.baseZ,
            );
            dummy.rotation.set(
                sh.phase + time * sh.spinX * motionScale,
                sh.phase * 1.3 + time * sh.spinY * motionScale,
                sh.phase * 0.7,
            );
            dummy.scale.set(sh.sx * easeAlpha, sh.sy * easeAlpha, sh.sz * easeAlpha);
            dummy.updateMatrix();
            this.shardMesh.setMatrixAt(i, dummy.matrix);
        }
        this.shardMesh.instanceMatrix.needsUpdate = true;

        // Update drifting purple End portal pixel motes
        const moteMove = motionScale * this._mood.moteSpeed;
        for (let i = 0; i < this.motes.length; i++) {
            const m = this.motes[i];
            m.life += dt * moteMove * (0.85 + combinedPulse * 0.25);
            if (m.life >= m.maxLife) this._respawnMote(m, false);

            const tLife = clamp(m.life / m.maxLife, 0, 1);
            m.x += (m.vx + Math.sin(time * 0.9 + m.phase + tLife * 4.5) * 0.22) * dt * moteMove;
            m.y += m.vy * (1.0 + combinedPulse * 0.45) * dt * moteMove;
            m.z += Math.cos(time * 0.8 + m.phase * 1.4) * 0.14 * dt * moteMove;

            const env = smoothstep(0.0, 0.16, tLife) * (1.0 - smoothstep(0.62, 1.0, tLife));
            const sc = m.size * env * (1.0 + combinedPulse * 0.28) * easeAlpha;
            dummy.position.set(m.x, m.y, m.z);
            dummy.rotation.set(time * 0.7 + m.phase, time * 0.9 + m.phase, 0);
            dummy.scale.setScalar(Math.max(0.0001, sc));
            dummy.updateMatrix();
            this.moteMesh.setMatrixAt(i, dummy.matrix);

            if (tLife < 0.45) {
                this._tmpColor.lerpColors(this._colWhiteViolet, this._colAmethyst, tLife / 0.45);
            } else {
                this._tmpColor.lerpColors(this._colAmethyst, this._colIndigo, (tLife - 0.45) / 0.55);
            }
            this.moteMesh.setColorAt(i, this._tmpColor);
        }
        this.moteMesh.instanceMatrix.needsUpdate = true;
        if (this.moteMesh.instanceColor) this.moteMesh.instanceColor.needsUpdate = true;

        // Update distant silent articulated Ender Dragon gliding across the far upper cosmos
        const ds = stepEnderDragonGlide(this.dragonState, dt, {
            section: audio.endSection,
            musicSwell,
            reducedMotion,
            sleepFreeze: freezeMix,
        });
        const dragonAlpha = ds.alpha * easeAlpha;
        this.dragon.root.visible = dragonAlpha > 0.004;
        if (this.dragon.root.visible) {
            const dragonZ = -11.5;
            const { halfW, halfH } = frustumHalfExtentsAtZ(dragonZ, 10.5, 46, this._aspect);
            this.dragon.root.position.set(ds.nx * halfW, ds.ny * halfH, dragonZ);
            // Face travel direction (+X when dir = +1, -X when dir = -1) with slight depth angle
            this.dragon.root.rotation.set(ds.bank, ds.dir >= 0 ? -0.18 : Math.PI + 0.18, Math.cos(ds.progress * Math.PI) * 0.07);
            const dragonScale = this.isCompact ? 0.52 : 0.74;
            this.dragon.root.scale.setScalar(dragonScale);

            this.dragon.bodyMat.opacity = dragonAlpha * 0.88;
            this.dragon.wingMembraneMat.opacity = dragonAlpha * 0.72;
            this.dragon.eyeMat.opacity = dragonAlpha * (0.72 + combinedPulse * 0.25);

            // Realistic Minecraft Ender Dragon inner/outer wingbeat phase lag
            const flapIn = Math.sin(ds.wingPhase) * 0.52;
            const flapOut = Math.sin(ds.wingPhase - 0.72) * 0.58;
            this.dragon.wingL.innerPivot.rotation.x = flapIn;
            this.dragon.wingL.outerPivot.rotation.x = flapOut;
            this.dragon.wingR.innerPivot.rotation.x = -flapIn;
            this.dragon.wingR.outerPivot.rotation.x = -flapOut;

            // Traveling sine undulation along neck & trailing tail
            for (let k = 0; k < this.dragon.neckJoints.length; k++) {
                this.dragon.neckJoints[k].rotation.z = Math.sin(ds.spinePhase + k * 0.45) * 0.06;
            }
            for (let k = 0; k < this.dragon.tailJoints.length; k++) {
                this.dragon.tailJoints[k].rotation.z = Math.sin(ds.spinePhase - k * 0.46) * 0.085;
                this.dragon.tailJoints[k].rotation.y = Math.cos(ds.spinePhase * 0.7 - k * 0.38) * 0.05;
            }
        }

        this._lastAlpha = easeAlpha;
        this._lastPulse = combinedPulse;
    }

    /**
     * Projects the live bobbing 3D End Crystals into screen pixels (px, py) and
     * Heartbeat shader coordinates (ax, ay) for real-time violet crystal light physics.
     */
    projectLights(camera, viewW, viewH, outLights) {
        if (!camera || !outLights || !outLights.length) return 0;
        const alpha = this._lastAlpha || 0;
        if (alpha <= 0.002) return 0;
        const pulse = this._lastPulse || 0;
        const aspect = Math.max(0.1, viewW / Math.max(1, viewH));
        const maxOut = outLights.length;
        const v = this._tmpVecA;
        let written = 0;

        for (let pass = 0; pass < 2 && written < maxOut; pass++) {
            for (let i = 0; i < this.pillars.length && written < maxOut; i++) {
                const p = this.pillars[i];
                const isFar = p.slot.layer === 'far';
                if ((pass === 0 && isFar) || (pass === 1 && !isFar)) continue;

                p.crystalPivot.getWorldPosition(v);
                const worldZ = v.z;
                v.project(camera);
                if (v.z > 1.0) continue;

                const ndcX = v.x;
                const ndcY = v.y;
                const slot = outLights[written++];
                slot.px = (ndcX * 0.5 + 0.5) * viewW;
                slot.py = (0.5 - ndcY * 0.5) * viewH;
                slot.ax = (ndcX * 0.5) * aspect;
                slot.ay = ndcY * 0.5;
                slot.zDepth = clamp(245 - worldZ * 30, 140, 380);
                slot.az = clamp(0.44 + worldZ * 0.08, 0.18, 0.74);
                const layerGain = p.slot.layer === 'near' ? 1.10 : p.slot.layer === 'mid' ? 1.0 : 0.45;
                slot.intensity = alpha * layerGain * (0.78 + pulse * 0.36) * this._mood.crystalGlow;
            }
        }
        return written;
    }

    dispose() {
        for (const p of this.pillars) {
            if (p.columnGeo) p.columnGeo.dispose();
            if (p.pedestalGeo) p.pedestalGeo.dispose();
            if (p.pillarTex) p.pillarTex.dispose();
            if (p.pillarMat) p.pillarMat.dispose();
            if (p.coreMat) p.coreMat.dispose();
            if (p.haloMat) p.haloMat.dispose();
        }
        this.pillars.length = 0;
        if (this.dragon) this.dragon.dispose();
        for (const d of this.disposables) {
            if (d && typeof d.dispose === 'function') d.dispose();
        }
        this.disposables.length = 0;
    }
}

// ── Procedural Minecraft Redstone Voxel Textures & Shaders ──────────────────

function _createDeepslateTileTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    // Deep charcoal-slate base
    fill(0, 0, 16, 16, '#23252e');

    // Authentic Minecraft Deepslate Tiles masonry layout (staggered 8x8 stone tiles)
    const palette = ['#1d1f28', '#252833', '#2c303d', '#343948', '#1a1c24'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const h = Math.sin(x * 19.3 + y * 47.1 + 3.7) * 43758.5453;
            const f = h - Math.floor(h);
            const idx = Math.floor(f * palette.length) % palette.length;
            fill(x, y, 1, 1, palette[idx]);
        }
    }

    // Crisp mortar grooves + subtle top-left chisel highlight on each tile
    fill(0, 7, 16, 1, '#121319');
    fill(0, 15, 16, 1, '#121319');
    fill(7, 0, 1, 7, '#121319');
    fill(15, 0, 1, 7, '#121319');
    fill(3, 8, 1, 7, '#121319');
    fill(11, 8, 1, 7, '#121319');

    // Subtle crisp mineral edge catchlights
    fill(0, 0, 7, 1, '#3b4052');
    fill(8, 0, 7, 1, '#383d4e');
    fill(4, 8, 7, 1, '#3b4052');
    fill(12, 8, 4, 1, '#383d4e');

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createRedstoneLampTexture(THREE, lit = false) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    if (!lit) {
        // Unlit Minecraft Redstone Lamp: warm forged bronze-brown glass panes + dark obsidian-iron lattice
        fill(0, 0, 16, 16, '#482817');
        fill(2, 2, 12, 12, '#5e361e');
        fill(4, 4, 8, 8, '#714326');
        fill(6, 6, 4, 4, '#7f4d2c');
        // Dark iron frame + classic Minecraft diamond/cross lattice
        fill(0, 0, 16, 2, '#1f1512');
        fill(0, 14, 16, 2, '#1f1512');
        fill(0, 0, 2, 16, '#1f1512');
        fill(14, 0, 2, 16, '#1f1512');
        // Interior cross struts & corner rivets
        fill(7, 2, 2, 12, '#2a1a14');
        fill(2, 7, 12, 2, '#2a1a14');
        fill(2, 2, 2, 2, '#241612');
        fill(12, 2, 2, 2, '#241612');
        fill(2, 12, 2, 2, '#241612');
        fill(12, 12, 2, 2, '#241612');
        // Subtle metallic rim pixels
        fill(1, 1, 14, 1, '#34221b');
        fill(1, 1, 1, 14, '#34221b');
    } else {
        // Lit Redstone Lamp emissive map: incandescent amber-crimson panes masked cleanly by the dark iron lattice
        fill(0, 0, 16, 16, '#000000');
        // Four glowing glass quadrants (deep crimson-orange edge -> molten amber -> creamy hot core)
        fill(2, 2, 12, 12, '#c8341c');
        fill(3, 3, 10, 10, '#f06224');
        fill(4, 4, 8, 8, '#ff9a3c');
        fill(5, 5, 6, 6, '#ffc86e');
        fill(6, 6, 4, 4, '#ffebb0');
        // Re-mask iron cross struts & corners dark so the iconic Minecraft lamp grid stays razor-sharp!
        fill(7, 2, 2, 12, '#220906');
        fill(2, 7, 12, 2, '#220906');
        fill(2, 2, 2, 2, '#180605');
        fill(12, 2, 2, 2, '#180605');
        fill(2, 12, 2, 2, '#180605');
        fill(12, 12, 2, 2, '#180605');
        // Outer dark forged border
        fill(0, 0, 16, 2, '#000000');
        fill(0, 14, 16, 2, '#000000');
        fill(0, 0, 2, 16, '#000000');
        fill(14, 0, 2, 16, '#000000');
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createRepeaterStoneTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    // Smooth stone slab base
    fill(0, 0, 16, 16, '#6e727c');
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = Math.sin(x * 13.7 + y * 31.3) * 43758.5453;
            const f = n - Math.floor(n);
            if (f > 0.72) fill(x, y, 1, 1, '#7c818c');
            else if (f < 0.22) fill(x, y, 1, 1, '#5d616b');
        }
    }
    // Recessed border frame
    fill(0, 0, 16, 1, '#858a96');
    fill(0, 15, 16, 1, '#444750');
    fill(0, 0, 1, 16, '#858a96');
    fill(15, 0, 1, 16, '#444750');
    // Dark recessed center slot track & directional stone arrow
    fill(6, 2, 4, 12, '#3c3f48');
    fill(7, 3, 2, 10, '#2a2c34');
    // Subtle redstone diode chevron markings
    fill(4, 6, 8, 1, '#8b2323');
    fill(5, 5, 6, 1, '#a62c2c');

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createRedstoneHaloMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uAlpha: { value: 0 },
            uColorCore: { value: new THREE.Color('#ffcf78') },
            uColorMid: { value: new THREE.Color('#ff5a2a') },
            uColorOuter: { value: new THREE.Color('#b81822') },
            uPulse: { value: 1.0 },
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uAlpha;
            uniform vec3 uColorCore;
            uniform vec3 uColorMid;
            uniform vec3 uColorOuter;
            uniform float uPulse;
            varying vec2 vUv;
            void main() {
                vec2 p = vUv * 2.0 - 1.0;
                float r = length(p);
                if (r > 1.0) discard;
                float core = exp(-r * r * 12.0) * 0.42;
                float mid  = exp(-r * r * 4.2) * 0.30;
                float soft = pow(max(0.0, 1.0 - r), 2.4) * 0.14;
                vec3 col = uColorCore * core + uColorMid * mid + uColorOuter * soft;
                float a = clamp((core + mid + soft) * uAlpha * uPulse, 0.0, 0.86);
                gl_FragColor = vec4(col * uAlpha * uPulse, a);
            }
        `,
    });
}

/**
 * Minecraft Redstone 3D Scene (`kinetic`):
 * - 6 desktop / 4 mobile floating deepslate circuit islands framing the Heartbeat
 * - Multi-part voxel craft: stepped deepslate slabs + basalt rock nibs, Redstone
 *   Torches, segmented dust traces, 2-peg Repeaters, and Redstone Lamps
 * - Travelling signal pulses racing through dust wires & repeaters into lamps
 * - Instanced rising crimson redstone dust spark motes
 * - Real-time projected lamp coordinates & live lampPower for crimson-amber light physics
 */
class MinecraftRedstoneScene {
    constructor(THREE, { isSoftwareGl = false, isCompact = false } = {}) {
        this.THREE = THREE;
        this.isSoftwareGl = isSoftwareGl;
        this.isCompact = isCompact;
        this.root = new THREE.Group();
        this.root.name = 'MinecraftRedstoneScene';
        this.disposables = [];

        // Calibrated subterranean cavern lighting rig
        this.hemiLight = new THREE.HemisphereLight(0x4c546e, 0x2a1014, 0.62);
        this.root.add(this.hemiLight);

        this.rimLight = new THREE.DirectionalLight(0x8899c2, 0.72);
        this.rimLight.position.set(-4.5, 6.5, 5.5);
        this.root.add(this.rimLight);

        this.redFillLight = new THREE.DirectionalLight(0xff5232, 0.56);
        this.redFillLight.position.set(4.5, -3.5, 4.0);
        this.root.add(this.redFillLight);

        // Shared procedural nearest-neighbor Minecraft textures
        this.deepslateTex = _createDeepslateTileTexture(THREE);
        this.lampUnlitTex = _createRedstoneLampTexture(THREE, false);
        this.lampLitTex = _createRedstoneLampTexture(THREE, true);
        this.repeaterTex = _createRepeaterStoneTexture(THREE);
        this.disposables.push(this.deepslateTex, this.lampUnlitTex, this.lampLitTex, this.repeaterTex);

        // Shared geometries
        this.slabTopGeo = new THREE.BoxGeometry(2.55, 0.34, 1.32);
        this.slabMidGeo = new THREE.BoxGeometry(2.10, 0.24, 1.04);
        this.rockNibGeo = new THREE.BoxGeometry(0.46, 0.28, 0.44);
        this.lampGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
        this.repeaterBaseGeo = new THREE.BoxGeometry(0.62, 0.10, 0.62);
        this.pegStickGeo = new THREE.BoxGeometry(0.08, 0.18, 0.08);
        this.pegTipGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
        this.torchStickGeo = new THREE.BoxGeometry(0.11, 0.38, 0.11);
        this.torchHeadGeo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
        this.dustSegGeo = new THREE.BoxGeometry(0.16, 0.036, 0.16);
        this.haloPlaneGeo = new THREE.PlaneGeometry(2.45, 2.45);
        this.disposables.push(
            this.slabTopGeo, this.slabMidGeo, this.rockNibGeo, this.lampGeo,
            this.repeaterBaseGeo, this.pegStickGeo, this.pegTipGeo,
            this.torchStickGeo, this.torchHeadGeo, this.dustSegGeo, this.haloPlaneGeo
        );

        // Shared base materials
        this.deepslateMat = new THREE.MeshStandardMaterial({
            map: this.deepslateTex,
            roughness: 0.90,
            metalness: 0.08,
            transparent: true,
            opacity: 1,
        });
        this.basaltMat = new THREE.MeshStandardMaterial({
            color: 0x161820,
            roughness: 0.95,
            metalness: 0.06,
            transparent: true,
            opacity: 1,
        });
        this.repeaterMat = new THREE.MeshStandardMaterial({
            map: this.repeaterTex,
            roughness: 0.84,
            metalness: 0.06,
            transparent: true,
            opacity: 1,
        });
        this.woodMat = new THREE.MeshStandardMaterial({
            color: 0x6b472a,
            roughness: 0.92,
            metalness: 0.02,
            transparent: true,
            opacity: 1,
        });
        this.disposables.push(this.deepslateMat, this.basaltMat, this.repeaterMat, this.woodMat);

        this.circuitGroup = new THREE.Group();
        this.root.add(this.circuitGroup);
        this.islands = [];

        // Instanced rising crimson redstone dust sparks
        this.sparkCount = isCompact ? 38 : (isSoftwareGl ? 46 : 72);
        this.sparkGeo = new THREE.BoxGeometry(0.052, 0.052, 0.052);
        this.sparkMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, this.sparkCount);
        this.sparkMesh.frustumCulled = false;
        this.root.add(this.sparkMesh);
        this.disposables.push(this.sparkGeo, this.sparkMat);

        this.sparks = Array.from({ length: this.sparkCount }, (_, i) => ({
            islandIdx: i % 6,
            originKind: i % 3, // 0 = torch, 1 = dust trace, 2 = powered lamp
            life: Math.random(),
            speed: 0.24 + Math.random() * 0.34,
            offsetX: (Math.random() - 0.5) * 0.44,
            offsetZ: (Math.random() - 0.5) * 0.38,
            driftFreq: 1.4 + Math.random() * 2.2,
            driftAmp: 0.05 + Math.random() * 0.11,
            phase: Math.random() * Math.PI * 2,
            scale: 0.65 + Math.random() * 0.85,
        }));

        // Reusable zero-allocation math scratch objects
        this._dummy = new THREE.Object3D();
        this._tmpColor = new THREE.Color();
        this._tmpVec = new THREE.Vector3();
        this._lampWorldPos = new THREE.Vector3();
        this._invQuat = new THREE.Quaternion();
        this._dustOffColor = new THREE.Color('#420d11');
        this._dustMidColor = new THREE.Color('#c81c20');
        this._dustHotColor = new THREE.Color('#ff5e36');
        this._lampEmissiveWarm = new THREE.Color('#ff9642');
        this._lampEmissiveHot = new THREE.Color('#ffb864');
        this._mood = { pulseSpeed: 1, lampGain: 1, sparkSpeed: 1, bobAmp: 1, warmShift: 0 };
        this._lastAlpha = 0;

        this.rebuildLayout(1.6, isCompact);
    }

    rebuildLayout(aspect, isCompact = false) {
        const THREE = this.THREE;
        this.isCompact = isCompact;

        // Clean previous circuit island groups & per-island materials
        for (const isl of this.islands) {
            this.circuitGroup.remove(isl.group);
            if (isl.lampMat) isl.lampMat.dispose();
            if (isl.haloMat) isl.haloMat.dispose();
            if (isl.torchHeadMat) isl.torchHeadMat.dispose();
            if (isl.pegAMat) isl.pegAMat.dispose();
            if (isl.pegBMat) isl.pegBMat.dispose();
            for (const dm of isl.dustMats) dm.dispose();
        }
        this.islands.length = 0;

        const layout = buildRedstoneCircuitLayout(aspect, { isCompact });

        // Local circuit layout coordinates on top of slab (yTop = +0.17)
        // Torch at x = -0.96 -> 7 segmented dust nodes along an L-jogged circuit -> Repeater at x = +0.02 -> Lamp at x = +0.86
        const dustCoords = [
            { x: -0.76, z: 0.08,  t: 0.10 },
            { x: -0.58, z: 0.08,  t: 0.20 },
            { x: -0.58, z: -0.10, t: 0.30 },
            { x: -0.40, z: -0.10, t: 0.38 },
            { x: 0.36,  z: -0.10, t: 0.72 },
            { x: 0.44,  z: 0.02,  t: 0.79 },
            { x: 0.50,  z: 0.02,  t: 0.85 },
        ];

        for (let i = 0; i < layout.length; i++) {
            const slot = layout[i];
            const group = new THREE.Group();
            group.position.set(slot.worldX, slot.worldY, slot.z);
            group.rotation.set(slot.pitch, slot.yaw, 0);
            group.scale.setScalar(slot.scale);

            const dirX = slot.flipX ? -1 : 1;

            // 1. Stepped Deepslate Platform + dark basalt underside stalactite nibs
            const slabTop = new THREE.Mesh(this.slabTopGeo, this.deepslateMat);
            slabTop.position.set(0, 0, 0);
            group.add(slabTop);

            const slabMid = new THREE.Mesh(this.slabMidGeo, this.deepslateMat);
            slabMid.position.set(0.06 * dirX, -0.26, 0.02);
            group.add(slabMid);

            const nibA = new THREE.Mesh(this.rockNibGeo, this.basaltMat);
            nibA.position.set(-0.62 * dirX, -0.44, -0.12);
            nibA.scale.set(0.95, 1.15, 0.85);
            group.add(nibA);

            const nibB = new THREE.Mesh(this.rockNibGeo, this.basaltMat);
            nibB.position.set(0.18 * dirX, -0.48, 0.16);
            nibB.scale.set(1.15, 1.30, 0.95);
            group.add(nibB);

            const nibC = new THREE.Mesh(this.rockNibGeo, this.basaltMat);
            nibC.position.set(0.76 * dirX, -0.40, -0.06);
            nibC.scale.set(0.85, 0.90, 0.90);
            group.add(nibC);

            const yTop = 0.17;

            // 2. Redstone Torch mounted at the signal source end
            const torchGroup = new THREE.Group();
            torchGroup.position.set(-0.98 * dirX, yTop, 0.08);
            torchGroup.rotation.z = 0.08 * dirX;
            const torchStick = new THREE.Mesh(this.torchStickGeo, this.woodMat);
            torchStick.position.y = 0.19;
            torchGroup.add(torchStick);
            const torchHeadMat = new THREE.MeshStandardMaterial({
                color: 0xff4028,
                emissive: new THREE.Color('#ff341e'),
                emissiveIntensity: 1.5,
                roughness: 0.3,
                metalness: 0.0,
                transparent: true,
                opacity: 1,
            });
            const torchHead = new THREE.Mesh(this.torchHeadGeo, torchHeadMat);
            torchHead.position.y = 0.41;
            torchGroup.add(torchHead);
            group.add(torchGroup);

            // 3. Segmented Redstone Dust Wire Trace across the top slab
            const dustMats = [];
            const dustMeshes = [];
            for (let d = 0; d < dustCoords.length; d++) {
                const dc = dustCoords[d];
                const dMat = new THREE.MeshStandardMaterial({
                    color: 0x5c1115,
                    emissive: new THREE.Color('#ff2b20'),
                    emissiveIntensity: 0.15,
                    roughness: 0.55,
                    metalness: 0.05,
                    transparent: true,
                    opacity: 1,
                });
                const dMesh = new THREE.Mesh(this.dustSegGeo, dMat);
                dMesh.position.set(dc.x * dirX, yTop + 0.018, dc.z);
                group.add(dMesh);
                dustMats.push(dMat);
                dustMeshes.push({ mesh: dMesh, mat: dMat, t: dc.t });
            }

            // 4. Authentic 2-Peg Minecraft Redstone Repeater seated mid-circuit
            const repGroup = new THREE.Group();
            repGroup.position.set(-0.02 * dirX, yTop + 0.05, -0.10);
            const repBase = new THREE.Mesh(this.repeaterBaseGeo, this.repeaterMat);
            repGroup.add(repBase);

            const pegAMat = new THREE.MeshStandardMaterial({
                color: 0x7c1618,
                emissive: new THREE.Color('#ff3420'),
                emissiveIntensity: 0.2,
                roughness: 0.35,
                transparent: true,
                opacity: 1,
            });
            const pegBMat = pegAMat.clone();

            const pegAStick = new THREE.Mesh(this.pegStickGeo, this.woodMat);
            pegAStick.position.set(-0.16 * dirX, 0.12, 0);
            repGroup.add(pegAStick);
            const pegATip = new THREE.Mesh(this.pegTipGeo, pegAMat);
            pegATip.position.set(-0.16 * dirX, 0.24, 0);
            repGroup.add(pegATip);

            const pegBStick = new THREE.Mesh(this.pegStickGeo, this.woodMat);
            pegBStick.position.set(0.14 * dirX, 0.12, 0);
            repGroup.add(pegBStick);
            const pegBTip = new THREE.Mesh(this.pegTipGeo, pegBMat);
            pegBTip.position.set(0.14 * dirX, 0.24, 0);
            repGroup.add(pegBTip);
            group.add(repGroup);

            // 5. Hero Redstone Lamp block (unlit forged lattice map + lit crimson-amber emissiveMap!)
            const lampMat = new THREE.MeshStandardMaterial({
                map: this.lampUnlitTex,
                emissiveMap: this.lampLitTex,
                emissive: new THREE.Color('#ff9a46'),
                emissiveIntensity: 0.45,
                roughness: 0.72,
                metalness: 0.16,
                transparent: true,
                opacity: 1,
            });
            const lampMesh = new THREE.Mesh(this.lampGeo, lampMat);
            lampMesh.position.set(0.84 * dirX, yTop + 0.38, 0.02);
            group.add(lampMesh);

            // Depth-tested crimson-amber volumetric halo centered on the Redstone Lamp
            const haloMat = _createRedstoneHaloMaterial(THREE);
            const haloMesh = new THREE.Mesh(this.haloPlaneGeo, haloMat);
            haloMesh.position.set(0.84 * dirX, yTop + 0.38, 0.02);
            haloMesh.renderOrder = 2;
            group.add(haloMesh);

            this.circuitGroup.add(group);

            this.islands.push({
                slot,
                group,
                lampMesh,
                lampMat,
                haloMesh,
                haloMat,
                torchHead,
                torchHeadMat,
                pegAMat,
                pegBMat,
                dustMats,
                dustMeshes,
                signalState: {
                    pulsePos: (slot.phase * 0.19) % 1.0,
                    repeaterA: 0,
                    repeaterB: 0,
                    lampPower: 0.35,
                    torchFlicker: 1.0,
                    bobY: 0,
                    tiltZ: 0,
                },
            });
        }

        // Rebind spark motes evenly across rebuilt islands
        for (let i = 0; i < this.sparks.length; i++) {
            this.sparks[i].islandIdx = i % Math.max(1, this.islands.length);
        }
    }

    update(dt, time, alpha, ctx) {
        this._lastAlpha = alpha;
        const {
            camera,
            beatWave = 0,
            freezeMix = 0,
            audio = null,
            reducedMotion = false,
        } = ctx || {};

        const section = (audio && audio.redstoneSection) || 'marimbaPulse';
        const targetMood = getRedstoneSectionProfile(section);
        const moodRate = 1 - Math.exp(-dt * 2.2);
        this._mood.pulseSpeed = lerp(this._mood.pulseSpeed, targetMood.pulseSpeed, moodRate);
        this._mood.lampGain = lerp(this._mood.lampGain, targetMood.lampGain, moodRate);
        this._mood.sparkSpeed = lerp(this._mood.sparkSpeed, targetMood.sparkSpeed, moodRate);
        this._mood.bobAmp = lerp(this._mood.bobAmp, targetMood.bobAmp, moodRate);
        this._mood.warmShift = lerp(this._mood.warmShift, targetMood.warmShift, moodRate);

        const subHit = audio ? audio.subHit : 0;
        const midSparkle = audio ? audio.midSparkle : 0;
        const audioRms = audio ? audio.rms : 0;
        const motionScale = (reducedMotion ? 0.22 : 1.0) * lerp(1.0, 0.30, freezeMix);

        // Shared material fade
        this.deepslateMat.opacity = alpha;
        this.basaltMat.opacity = alpha;
        this.repeaterMat.opacity = alpha;
        this.woodMat.opacity = alpha;

        // 1. Step travelling signal pulses, repeaters, Redstone Lamps, and island buoyancy
        for (let i = 0; i < this.islands.length; i++) {
            const isl = this.islands[i];
            const st = isl.signalState;
            stepRedstoneSignalPulse(st, dt, {
                time,
                pulseRate: isl.slot.pulseRate,
                phase: isl.slot.phase,
                section,
                beatWave,
                subHit,
                midSparkle,
                sleepFreeze: freezeMix,
                reducedMotion,
            });

            // Buoyant deepslate hover
            isl.group.position.y = isl.slot.worldY + st.bobY;
            isl.group.rotation.z = st.tiltZ;

            // Redstone torch ember shimmer
            isl.torchHeadMat.opacity = alpha;
            isl.torchHeadMat.emissiveIntensity = (1.15 + st.torchFlicker * 0.72) * isl.slot.depthDim;

            // Segmented dust wire travelling pulse wave
            const head = st.pulsePos;
            for (let d = 0; d < isl.dustMeshes.length; d++) {
                const seg = isl.dustMeshes[d];
                // Circular forward-trailing wave behind the travelling signal head
                let dist = head - seg.t;
                if (dist < 0) dist += 1.0;
                const wave = dist < 0.26 ? Math.pow(1.0 - dist / 0.26, 1.55) : 0.0;
                const boost = clamp(wave * 1.15 + st.lampPower * 0.14, 0, 1);
                seg.mat.opacity = alpha;
                this._tmpColor.copy(this._dustOffColor).lerp(this._dustMidColor, clamp(boost * 1.25, 0, 1));
                if (boost > 0.65) {
                    this._tmpColor.lerp(this._dustHotColor, (boost - 0.65) / 0.35);
                }
                seg.mat.color.copy(this._tmpColor);
                seg.mat.emissiveIntensity = (0.14 + boost * 2.15) * isl.slot.depthDim;
            }

            // 2-peg Repeater sequential flash
            isl.pegAMat.opacity = alpha;
            isl.pegBMat.opacity = alpha;
            isl.pegAMat.emissiveIntensity = (0.22 + st.repeaterA * 2.15) * isl.slot.depthDim;
            isl.pegBMat.emissiveIntensity = (0.22 + st.repeaterB * 2.15) * isl.slot.depthDim;

            // Hero Redstone Lamp ignition + depth-tested crimson-amber volumetric halo
            const lampPower = clamp(st.lampPower * this._mood.lampGain, 0.14, 1.35);
            isl.lampMat.opacity = alpha;
            isl.lampMat.emissive.copy(this._lampEmissiveWarm).lerp(this._lampEmissiveHot, clamp(lampPower - 0.3, 0, 1));
            isl.lampMat.emissiveIntensity = (0.18 + lampPower * 1.65) * isl.slot.depthDim;

            if (camera) {
                isl.haloMesh.quaternion.copy(camera.quaternion);
                // Counter-rotate parent island rotation so billboard stays cleanly camera-facing (zero-alloc)
                this._invQuat.copy(isl.group.quaternion).invert();
                isl.haloMesh.quaternion.premultiply(this._invQuat);
            }
            const haloScale = 0.72 + lampPower * 0.42 + beatWave * 0.08;
            isl.haloMesh.scale.set(haloScale, haloScale, 1);
            isl.haloMat.uniforms.uAlpha.value = alpha * isl.slot.depthDim * (0.22 + lampPower * 0.62);
            isl.haloMat.uniforms.uPulse.value = 0.90 + audioRms * 0.25 + beatWave * 0.16;
        }

        // 2. Update instanced rising crimson redstone dust sparks
        this.sparkMat.opacity = alpha * 0.88;
        const dummy = this._dummy;
        const col = this._tmpColor;
        const wPos = this._lampWorldPos;
        const nIsl = this.islands.length;
        if (nIsl > 0) {
            this.root.updateMatrixWorld(true);
            for (let i = 0; i < this.sparkCount; i++) {
                const sp = this.sparks[i];
                const isl = this.islands[sp.islandIdx % nIsl];
                const lp = isl.signalState.lampPower;
                const sparkVel = sp.speed * this._mood.sparkSpeed * (0.78 + lp * 0.55 + subHit * 0.6) * motionScale;
                sp.life += dt * sparkVel;
                if (sp.life >= 1.0) {
                    sp.life -= Math.floor(sp.life);
                    sp.offsetX = (Math.random() - 0.5) * 0.42;
                    sp.offsetZ = (Math.random() - 0.5) * 0.34;
                }

                // Spawn above Torch, Dust Trace, or Redstone Lamp in world space
                if (sp.originKind === 0) {
                    isl.torchHead.getWorldPosition(wPos);
                } else if (sp.originKind === 2) {
                    isl.lampMesh.getWorldPosition(wPos);
                    wPos.y += 0.24 * isl.slot.scale;
                } else {
                    isl.group.getWorldPosition(wPos);
                    wPos.y += 0.16 * isl.slot.scale;
                }

                const rise = sp.life * (1.25 + lp * 0.45) * isl.slot.scale;
                const swayX = Math.sin(time * sp.driftFreq + sp.phase) * sp.driftAmp;
                const swayZ = Math.cos(time * sp.driftFreq * 0.82 + sp.phase) * sp.driftAmp * 0.7;
                dummy.position.set(
                    wPos.x + sp.offsetX * isl.slot.scale + swayX,
                    wPos.y + rise,
                    wPos.z + sp.offsetZ * isl.slot.scale + swayZ
                );
                dummy.rotation.set(time * 0.7 + sp.phase, time * 1.1 + sp.phase, 0);

                const env = smoothstep(0.0, 0.14, sp.life) * (1.0 - smoothstep(0.62, 1.0, sp.life));
                const s = sp.scale * isl.slot.scale * env * (0.7 + lp * 0.45);
                dummy.scale.setScalar(Math.max(0.0001, s));
                dummy.updateMatrix();
                this.sparkMesh.setMatrixAt(i, dummy.matrix);

                // Electric crimson-scarlet sparks shifting toward warm amber at peak lamp power
                col.setRGB(
                    1.0,
                    lerp(0.16, 0.54, sp.originKind === 2 ? lp * 0.85 : env * 0.45),
                    lerp(0.12, 0.24, env * 0.5)
                );
                this.sparkMesh.setColorAt(i, col);
            }
            this.sparkMesh.instanceMatrix.needsUpdate = true;
            if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
        }
    }

    /**
     * Projects up to 4 closest live powered Redstone Lamps into screen & aspect-normalized
     * shader coordinates for real-time crimson-amber button & Heartbeat filament light physics.
     */
    projectLights(camera, viewW, viewH, outLights) {
        const alpha = this._lastAlpha || 0;
        if (!camera || alpha <= 0.002 || !outLights || !outLights.length) return 0;

        this.root.updateMatrixWorld(true);
        const aspect = viewW / Math.max(1, viewH);
        const v = this._tmpVec;
        let written = 0;

        for (let pass = 0; pass < 2 && written < outLights.length; pass++) {
            for (let i = 0; i < this.islands.length && written < outLights.length; i++) {
                const isl = this.islands[i];
                const isPriority = isl.slot.layer === 'near' || isl.slot.layer === 'mid';
                if (pass === 0 && !isPriority) continue;
                if (pass === 1 && isPriority) continue;

                isl.lampMesh.getWorldPosition(v);
                const worldZ = v.z;
                v.project(camera);
                if (v.z > 1.0) continue;

                const ndcX = v.x;
                const ndcY = v.y;
                const slot = outLights[written++];
                slot.px = (ndcX * 0.5 + 0.5) * viewW;
                slot.py = (0.5 - ndcY * 0.5) * viewH;
                slot.ax = (ndcX * 0.5) * aspect;
                slot.ay = ndcY * 0.5;
                slot.zDepth = clamp(235 - worldZ * 30, 140, 380);
                slot.az = clamp(0.42 + worldZ * 0.08, 0.18, 0.74);
                const layerGain = isl.slot.layer === 'near' ? 1.12 : isl.slot.layer === 'mid' ? 1.0 : 0.48;
                const livePower = 0.42 + clamp(isl.signalState.lampPower, 0, 1.2) * 0.84;
                slot.intensity = alpha * layerGain * livePower * this._mood.lampGain;
            }
        }
        return written;
    }

    dispose() {
        for (const isl of this.islands) {
            if (isl.lampMat) isl.lampMat.dispose();
            if (isl.haloMat) isl.haloMat.dispose();
            if (isl.torchHeadMat) isl.torchHeadMat.dispose();
            if (isl.pegAMat) isl.pegAMat.dispose();
            if (isl.pegBMat) isl.pegBMat.dispose();
            for (const dm of isl.dustMats) dm.dispose();
        }
        this.islands.length = 0;
        for (const d of this.disposables) {
            if (d && typeof d.dispose === 'function') d.dispose();
        }
        this.disposables.length = 0;
    }
}

// ── Procedural Minecraft Overworld Voxel Textures & Moon Halo Shader ────────

function _createGrassTopTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    // Serene moonlit nocturnal Overworld meadow turf mosaic
    const palette = ['#2a5c32', '#336c3b', '#3d7d44', '#244d2a', '#488d4d'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = Math.sin(x * 23.1 + y * 57.7 + 1.9) * 43758.5453;
            const f = n - Math.floor(n);
            fill(x, y, 1, 1, palette[Math.floor(f * palette.length) % palette.length]);
        }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createGrassSideTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    // Voxel dirt body
    const dirt = ['#4a3423', '#5a402c', '#3d2a1c', '#664932', '#422e1f'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = Math.sin(x * 17.3 + y * 43.9 + 5.1) * 43758.5453;
            const f = n - Math.floor(n);
            fill(x, y, 1, 1, dirt[Math.floor(f * dirt.length) % dirt.length]);
        }
    }
    // Iconic stepped overhanging Minecraft grass turf fringe along top edge
    const fringe = [4, 5, 4, 6, 5, 4, 5, 6, 4, 5, 6, 5, 4, 5, 4, 5];
    const grass = ['#346f3c', '#3e8045', '#2a5a30', '#49924f'];
    for (let x = 0; x < 16; x++) {
        const h = fringe[x];
        for (let y = 0; y < h; y++) {
            const n = Math.sin(x * 13.1 + y * 29.3) * 43758.5453;
            const f = n - Math.floor(n);
            fill(x, y, 1, 1, grass[Math.floor(f * grass.length) % grass.length]);
        }
        // Soft shadow pixel directly under hanging turf
        fill(x, h, 1, 1, '#2b1d13');
    }

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createOakBarkTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    const bark = ['#42301f', '#523c27', '#352518', '#5e462e'];
    for (let x = 0; x < 16; x++) {
        const colBase = bark[x % bark.length];
        fill(x, 0, 1, 16, colBase);
        for (let y = 0; y < 16; y++) {
            const n = Math.sin(x * 11.7 + y * 19.3) * 43758.5453;
            const f = n - Math.floor(n);
            if (f > 0.72) fill(x, y, 1, 1, '#684e34');
            else if (f < 0.24) fill(x, y, 1, 1, '#2d1f14');
        }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createOakLeavesTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    const leaf = ['#1e4c2a', '#265d33', '#2e6e3b', '#173b21', '#3b8248'];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
            const n = Math.sin(x * 31.7 + y * 41.1 + 7.3) * 43758.5453;
            const f = n - Math.floor(n);
            fill(x, y, 1, 1, leaf[Math.floor(f * leaf.length) % leaf.length]);
        }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createVoxelMoonTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d');
    const fill = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

    // Crisp classic Minecraft pixelated silver-blue full moon
    fill(0, 0, 16, 16, '#dbeeff');
    fill(1, 1, 14, 14, '#eaf5ff');
    // Subtle lunar mare craters
    fill(3, 3, 4, 3, '#b8d4ee');
    fill(4, 4, 2, 2, '#9ec0e2');
    fill(10, 4, 3, 4, '#c2dcf3');
    fill(11, 5, 2, 2, '#a7c8e6');
    fill(5, 10, 5, 3, '#b5d2ec');
    fill(7, 11, 2, 2, '#97badc');
    fill(2, 9, 2, 2, '#c8dff5');
    // Crisp sunlit inner rim
    fill(1, 1, 14, 1, '#f7fbff');
    fill(1, 1, 1, 14, '#f7fbff');

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
}

function _createMoonHaloMaterial(THREE) {
    return new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
            uAlpha: { value: 0 },
            uColorCore: { value: new THREE.Color('#dceeff') },
            uColorOuter: { value: new THREE.Color('#4c8ad8') },
            uPulse: { value: 1.0 },
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uAlpha;
            uniform vec3 uColorCore;
            uniform vec3 uColorOuter;
            uniform float uPulse;
            varying vec2 vUv;
            void main() {
                vec2 p = vUv * 2.0 - 1.0;
                float r = length(p);
                if (r > 1.0) discard;
                float core = exp(-r * r * 7.5) * 0.34;
                float veil = pow(max(0.0, 1.0 - r), 2.3) * 0.22;
                vec3 col = uColorCore * core + uColorOuter * veil;
                float a = clamp((core + veil) * uAlpha * uPulse, 0.0, 0.78);
                gl_FragColor = vec4(col * uAlpha * uPulse, a);
            }
        `,
    });
}

/**
 * Minecraft Overworld 3D Scene (`aperture`):
 * - 6 desktop / 4 mobile floating grass islands with voxel oak trees & wildflower blossoms
 * - Upper-left pixelated Minecraft Moon + depth-tested silver-blue atmospheric halo
 * - Blocky 3D translucent Minecraft clouds drifting serenely across the upper sky
 * - Instanced breathing warm fireflies & piano-triggered gently falling oak/blossom leaves
 * - Live Moon + firefly cluster 3D light projection for real silver-blue + warm light physics
 */
class MinecraftOverworldScene {
    constructor(THREE, { isSoftwareGl = false, isCompact = false } = {}) {
        this.THREE = THREE;
        this.isSoftwareGl = isSoftwareGl;
        this.isCompact = isCompact;
        this.root = new THREE.Group();
        this.root.name = 'MinecraftOverworldScene';
        this.disposables = [];

        // Serene moonlit nocturnal Overworld 3-point lighting rig
        this.hemiLight = new THREE.HemisphereLight(0x7eb4e8, 0x1b2d22, 0.72);
        this.root.add(this.hemiLight);

        this.moonKeyLight = new THREE.DirectionalLight(0xc2e2ff, 0.92);
        this.moonKeyLight.position.set(-7.0, 8.0, 5.0);
        this.root.add(this.moonKeyLight);

        this.fireflyFillLight = new THREE.DirectionalLight(0xf6df82, 0.36);
        this.fireflyFillLight.position.set(5.5, -2.5, 4.5);
        this.root.add(this.fireflyFillLight);

        // Shared procedural 16x16 nearest-neighbor Minecraft textures
        this.grassTopTex = _createGrassTopTexture(THREE);
        this.grassSideTex = _createGrassSideTexture(THREE);
        this.oakBarkTex = _createOakBarkTexture(THREE);
        this.oakLeavesTex = _createOakLeavesTexture(THREE);
        this.moonTex = _createVoxelMoonTexture(THREE);
        this.disposables.push(
            this.grassTopTex, this.grassSideTex, this.oakBarkTex, this.oakLeavesTex, this.moonTex
        );

        // Shared geometries
        this.islandTopGeo = new THREE.BoxGeometry(2.15, 0.46, 1.50);
        this.islandSubGeo = new THREE.BoxGeometry(1.56, 0.34, 1.10);
        this.rootNibGeo = new THREE.BoxGeometry(0.50, 0.34, 0.48);
        this.trunkGeo = new THREE.BoxGeometry(0.32, 1.05, 0.32);
        this.canopyLowerGeo = new THREE.BoxGeometry(1.36, 0.46, 1.36);
        this.canopyMidGeo = new THREE.BoxGeometry(1.04, 0.40, 1.04);
        this.canopyTopGeo = new THREE.BoxGeometry(0.62, 0.30, 0.62);
        this.stemGeo = new THREE.BoxGeometry(0.06, 0.24, 0.06);
        this.blossomGeo = new THREE.BoxGeometry(0.16, 0.14, 0.16);
        this.tuftGeo = new THREE.BoxGeometry(0.10, 0.18, 0.10);
        this.cloudMainGeo = new THREE.BoxGeometry(2.8, 0.28, 1.25);
        this.cloudSubGeo = new THREE.BoxGeometry(1.55, 0.26, 0.96);
        this.moonGeo = new THREE.PlaneGeometry(1.75, 1.75);
        this.moonHaloGeo = new THREE.PlaneGeometry(5.6, 5.6);
        this.disposables.push(
            this.islandTopGeo, this.islandSubGeo, this.rootNibGeo, this.trunkGeo,
            this.canopyLowerGeo, this.canopyMidGeo, this.canopyTopGeo,
            this.stemGeo, this.blossomGeo, this.tuftGeo,
            this.cloudMainGeo, this.cloudSubGeo, this.moonGeo, this.moonHaloGeo
        );

        // Shared materials
        this.grassTopMat = new THREE.MeshStandardMaterial({
            map: this.grassTopTex, roughness: 0.90, metalness: 0.02, transparent: true, opacity: 1,
        });
        this.grassSideMat = new THREE.MeshStandardMaterial({
            map: this.grassSideTex, roughness: 0.92, metalness: 0.02, transparent: true, opacity: 1,
        });
        this.dirtMat = new THREE.MeshStandardMaterial({
            color: 0x453020, roughness: 0.96, metalness: 0.02, transparent: true, opacity: 1,
        });
        this.stoneNibMat = new THREE.MeshStandardMaterial({
            color: 0x3b4250, roughness: 0.94, metalness: 0.06, transparent: true, opacity: 1,
        });
        // Multi-face grass block material array [+x, -x, +y, -y, +z, -z]
        this.grassBoxMats = [
            this.grassSideMat, this.grassSideMat,
            this.grassTopMat, this.dirtMat,
            this.grassSideMat, this.grassSideMat,
        ];
        this.oakBarkMat = new THREE.MeshStandardMaterial({
            map: this.oakBarkTex, roughness: 0.92, metalness: 0.02, transparent: true, opacity: 1,
        });
        this.oakLeavesMat = new THREE.MeshStandardMaterial({
            map: this.oakLeavesTex, roughness: 0.88, metalness: 0.02, transparent: true, opacity: 1,
        });
        this.pinkBlossomMat = new THREE.MeshStandardMaterial({
            color: 0xf4a4c6, emissive: new THREE.Color('#8e3d62'), emissiveIntensity: 0.25,
            roughness: 0.78, transparent: true, opacity: 1,
        });
        this.goldBlossomMat = new THREE.MeshStandardMaterial({
            color: 0xfbe288, emissive: new THREE.Color('#9c7b28'), emissiveIntensity: 0.28,
            roughness: 0.76, transparent: true, opacity: 1,
        });
        this.stemMat = new THREE.MeshStandardMaterial({
            color: 0x2f6b38, roughness: 0.88, transparent: true, opacity: 1,
        });
        this.cloudMat = new THREE.MeshStandardMaterial({
            color: 0xc2d8f0, emissive: new THREE.Color('#2b4b72'), emissiveIntensity: 0.32,
            roughness: 0.95, metalness: 0.0, transparent: true, opacity: 0.30, depthWrite: false,
        });
        this.moonMat = new THREE.MeshBasicMaterial({
            map: this.moonTex, transparent: true, opacity: 0.95, depthWrite: false,
        });
        this.moonHaloMat = _createMoonHaloMaterial(THREE);
        this.disposables.push(
            this.grassTopMat, this.grassSideMat, this.dirtMat, this.stoneNibMat,
            this.oakBarkMat, this.oakLeavesMat, this.pinkBlossomMat, this.goldBlossomMat,
            this.stemMat, this.cloudMat, this.moonMat, this.moonHaloMat
        );

        // Distant pixelated Minecraft Moon in upper-left sky
        this.moonGroup = new THREE.Group();
        this.moonMesh = new THREE.Mesh(this.moonGeo, this.moonMat);
        this.moonHaloMesh = new THREE.Mesh(this.moonHaloGeo, this.moonHaloMat);
        this.moonHaloMesh.position.z = -0.06;
        this.moonGroup.add(this.moonHaloMesh);
        this.moonGroup.add(this.moonMesh);
        this.root.add(this.moonGroup);

        // Blocky translucent Minecraft clouds drifting across the upper twilight sky
        this.cloudGroup = new THREE.Group();
        this.root.add(this.cloudGroup);
        this.clouds = [];

        // Floating grass islands group
        this.islandGroup = new THREE.Group();
        this.root.add(this.islandGroup);
        this.islands = [];

        // Instanced warm glowing Fireflies orbiting the islands
        this.fireflyCount = isCompact ? 26 : (isSoftwareGl ? 32 : 48);
        this.fireflyGeo = new THREE.BoxGeometry(0.062, 0.062, 0.062);
        this.fireflyMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this.fireflyMesh = new THREE.InstancedMesh(this.fireflyGeo, this.fireflyMat, this.fireflyCount);
        this.fireflyMesh.frustumCulled = false;
        this.root.add(this.fireflyMesh);
        this.disposables.push(this.fireflyGeo, this.fireflyMat);

        this.fireflies = Array.from({ length: this.fireflyCount }, (_, i) => ({
            islandIdx: i % 6,
            orbitR: 0.55 + (i % 5) * 0.24,
            orbitSpeed: (0.28 + (i % 7) * 0.08) * (i % 2 === 0 ? 1 : -1),
            yBase: 0.35 + (i % 4) * 0.34,
            bobAmp: 0.16 + (i % 3) * 0.09,
            blinkFreq: 1.1 + (i % 6) * 0.35,
            phase: (i * 1.73) % (Math.PI * 2),
            scale: 0.72 + (i % 4) * 0.18,
            warmth: (i % 3) / 2,
        }));

        // Instanced gently falling Oak & Cherry Blossom Leaves
        this.leafCount = isCompact ? 24 : (isSoftwareGl ? 28 : 44);
        this.leafGeo = new THREE.BoxGeometry(0.088, 0.018, 0.068);
        this.leafMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.80,
            metalness: 0.02,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
        });
        this.leafMesh = new THREE.InstancedMesh(this.leafGeo, this.leafMat, this.leafCount);
        this.leafMesh.frustumCulled = false;
        this.root.add(this.leafMesh);
        this.disposables.push(this.leafGeo, this.leafMat);

        this.leaves = Array.from({ length: this.leafCount }, (_, i) => ({
            islandIdx: i % 6,
            life: (i / this.leafCount) % 1.0,
            speed: 0.12 + (i % 5) * 0.032,
            spawnX: ((i * 37) % 100 - 50) * 0.014,
            spawnZ: ((i * 53) % 100 - 50) * 0.014,
            swayFreq: 1.2 + (i % 5) * 0.35,
            swayAmp: 0.16 + (i % 4) * 0.07,
            fallDist: 1.7 + (i % 4) * 0.42,
            phase: (i * 2.17) % (Math.PI * 2),
            isBlossom: i % 3 === 0,
            scale: 0.78 + (i % 4) * 0.16,
            dx: 0, dy: 0, dz: 0, rotX: 0, rotY: 0, rotZ: 0, alpha: 0, respawned: false,
        }));

        // Zero-allocation scratch helpers
        this._dummy = new THREE.Object3D();
        this._tmpColor = new THREE.Color();
        this._tmpVec = new THREE.Vector3();
        this._worldPos = new THREE.Vector3();
        this._mood = { fireflyGlow: 1, fireflyDrift: 1, leafFallRate: 1, cloudSpeed: 1, bobAmp: 1, moonGain: 1 };
        this._lastAlpha = 0;
        this._aspect = 1.6;

        this.rebuildLayout(1.6, isCompact);
    }

    rebuildLayout(aspect, isCompact = false) {
        const THREE = this.THREE;
        this.isCompact = isCompact;
        this._aspect = clamp(Number(aspect) || 1.6, 0.42, 2.8);

        // Position distant Voxel Moon cleanly in upper-left sky vault
        const moonZ = -10.5;
        const { halfW: mHalfW, halfH: mHalfH } = frustumHalfExtentsAtZ(moonZ, 10.5, 46, this._aspect);
        this.moonGroup.position.set(
            (isCompact ? -0.64 : -0.70) * mHalfW,
            (isCompact ? 0.68 : 0.66) * mHalfH,
            moonZ
        );
        const moonScale = isCompact ? 0.84 : 1.0;
        this.moonGroup.scale.setScalar(moonScale);

        // Rebuild blocky upper-sky Minecraft clouds
        for (const cl of this.clouds) this.cloudGroup.remove(cl.group);
        this.clouds.length = 0;
        const cloudZ = -8.2;
        const { halfW: cHalfW, halfH: cHalfH } = frustumHalfExtentsAtZ(cloudZ, 10.5, 46, this._aspect);
        const cloudSpecs = isCompact
            ? [
                { nx: -0.55, ny: 0.72, scale: 0.76, speed: 0.045 },
                { nx: 0.48,  ny: 0.62, scale: 0.70, speed: 0.036 },
                { nx: 0.08,  ny: 0.80, scale: 0.64, speed: 0.052 },
            ]
            : [
                { nx: -0.78, ny: 0.74, scale: 0.96, speed: 0.042 },
                { nx: -0.18, ny: 0.80, scale: 0.82, speed: 0.032 },
                { nx: 0.44,  ny: 0.72, scale: 1.04, speed: 0.048 },
                { nx: 0.86,  ny: 0.56, scale: 0.86, speed: 0.038 },
                { nx: -0.52, ny: 0.54, scale: 0.76, speed: 0.030 },
            ];
        for (let i = 0; i < cloudSpecs.length; i++) {
            const cs = cloudSpecs[i];
            const cg = new THREE.Group();
            const m1 = new THREE.Mesh(this.cloudMainGeo, this.cloudMat);
            const m2 = new THREE.Mesh(this.cloudSubGeo, this.cloudMat);
            m2.position.set(0.65, 0.08, 0.25);
            const m3 = new THREE.Mesh(this.cloudSubGeo, this.cloudMat);
            m3.position.set(-0.78, -0.04, -0.22);
            m3.scale.set(0.85, 0.9, 0.85);
            cg.add(m1, m2, m3);
            cg.position.set(cs.nx * cHalfW, cs.ny * cHalfH, cloudZ - (i % 3) * 0.9);
            cg.scale.setScalar(cs.scale);
            this.cloudGroup.add(cg);
            this.clouds.push({
                group: cg,
                baseY: cs.ny * cHalfH,
                spanX: cHalfW * 1.45,
                x: cs.nx * cHalfW,
                speed: cs.speed,
                phase: i * 1.4,
            });
        }

        // Rebuild floating Minecraft grass islands
        for (const isl of this.islands) this.islandGroup.remove(isl.group);
        this.islands.length = 0;

        const layout = buildOverworldIslandLayout(this._aspect, { isCompact });
        for (let i = 0; i < layout.length; i++) {
            const slot = layout[i];
            const group = new THREE.Group();
            group.position.set(slot.worldX, slot.worldY, slot.z);
            group.rotation.set(slot.pitch, slot.yaw, 0);
            group.scale.setScalar(slot.scale);

            // 1. Stepped Minecraft Grass/Dirt Island Slab + Tapered Underside Stone/Dirt Root Nibs
            const topSlab = new THREE.Mesh(this.islandTopGeo, this.grassBoxMats);
            group.add(topSlab);

            const subSlab = new THREE.Mesh(this.islandSubGeo, this.dirtMat);
            subSlab.position.set(0.05, -0.36, -0.04);
            group.add(subSlab);

            const nibA = new THREE.Mesh(this.rootNibGeo, this.stoneNibMat);
            nibA.position.set(-0.46, -0.56, 0.14);
            nibA.scale.set(0.95, 1.15, 0.90);
            group.add(nibA);

            const nibB = new THREE.Mesh(this.rootNibGeo, this.dirtMat);
            nibB.position.set(0.24, -0.64, -0.10);
            nibB.scale.set(1.10, 1.35, 1.00);
            group.add(nibB);

            const nibC = new THREE.Mesh(this.rootNibGeo, this.stoneNibMat);
            nibC.position.set(0.58, -0.50, 0.18);
            nibC.scale.set(0.75, 0.85, 0.80);
            group.add(nibC);

            const yTop = 0.23;

            // 2. Sculpted Voxel Oak Tree OR Wildflower Blossom Meadow
            let canopyAnchorY = yTop + 0.55;
            if (slot.archetype === 'oak') {
                const trunk = new THREE.Mesh(this.trunkGeo, this.oakBarkMat);
                trunk.position.set(-0.18, yTop + 0.50, -0.06);
                group.add(trunk);

                const cLow = new THREE.Mesh(this.canopyLowerGeo, this.oakLeavesMat);
                cLow.position.set(-0.18, yTop + 1.08, -0.06);
                group.add(cLow);

                const cMid = new THREE.Mesh(this.canopyMidGeo, this.oakLeavesMat);
                cMid.position.set(-0.18, yTop + 1.46, -0.06);
                group.add(cMid);

                const cTop = new THREE.Mesh(this.canopyTopGeo, this.oakLeavesMat);
                cTop.position.set(-0.18, yTop + 1.76, -0.06);
                group.add(cTop);

                // Tucked cherry blossom bud accent beside the oak trunk
                const stem = new THREE.Mesh(this.stemGeo, this.stemMat);
                stem.position.set(0.56, yTop + 0.11, 0.24);
                group.add(stem);
                const bud = new THREE.Mesh(this.pinkBlossomMat ? this.blossomGeo : this.blossomGeo, this.pinkBlossomMat);
                bud.position.set(0.56, yTop + 0.24, 0.24);
                group.add(bud);

                canopyAnchorY = yTop + 1.25;
            } else {
                // Wildflower & Cherry Blossom Meadow Island with miniature bonsai sapling
                const bushA = new THREE.Mesh(this.canopyTopGeo, this.oakLeavesMat);
                bushA.position.set(-0.48, yTop + 0.24, -0.18);
                bushA.scale.set(1.15, 1.05, 1.05);
                group.add(bushA);

                const bushB = new THREE.Mesh(this.canopyTopGeo, this.oakLeavesMat);
                bushB.position.set(-0.22, yTop + 0.44, -0.14);
                bushB.scale.set(0.82, 0.85, 0.82);
                group.add(bushB);

                const flowers = [
                    { x: 0.34, z: 0.16, mat: this.pinkBlossomMat, h: 0.26 },
                    { x: 0.62, z: -0.12, mat: this.goldBlossomMat, h: 0.22 },
                    { x: 0.06, z: 0.34, mat: this.pinkBlossomMat, h: 0.20 },
                    { x: -0.56, z: 0.28, mat: this.goldBlossomMat, h: 0.24 },
                ];
                for (let f = 0; f < flowers.length; f++) {
                    const fl = flowers[f];
                    const st = new THREE.Mesh(this.stemGeo, this.stemMat);
                    st.position.set(fl.x, yTop + fl.h * 0.45, fl.z);
                    group.add(st);
                    const bl = new THREE.Mesh(this.blossomGeo, fl.mat);
                    bl.position.set(fl.x, yTop + fl.h, fl.z);
                    group.add(bl);
                }
                const tuft = new THREE.Mesh(this.tuftGeo, this.stemMat);
                tuft.position.set(0.46, yTop + 0.09, 0.32);
                group.add(tuft);
                canopyAnchorY = yTop + 0.56;
            }

            // Firefly cluster light anchor floating gently beside the island's foliage
            const fireflyAnchor = new THREE.Object3D();
            fireflyAnchor.position.set(0.22, canopyAnchorY + 0.22, 0.35);
            group.add(fireflyAnchor);

            this.islandGroup.add(group);
            this.islands.push({
                slot,
                group,
                fireflyAnchor,
                canopyAnchorY,
                clusterGlow: 0.8,
            });
        }

        const nIsl = Math.max(1, this.islands.length);
        for (let i = 0; i < this.fireflies.length; i++) this.fireflies[i].islandIdx = i % nIsl;
        for (let i = 0; i < this.leaves.length; i++) this.leaves[i].islandIdx = i % nIsl;
    }

    update(dt, time, alpha, ctx) {
        this._lastAlpha = alpha;
        const {
            beatWave = 0,
            freezeMix = 0,
            audio = null,
            reducedMotion = false,
        } = ctx || {};

        const section = (audio && audio.overworldSection) || 'soloPiano';
        const targetMood = getOverworldSectionProfile(section);
        const moodRate = 1 - Math.exp(-dt * 2.0);
        this._mood.fireflyGlow = lerp(this._mood.fireflyGlow, targetMood.fireflyGlow, moodRate);
        this._mood.fireflyDrift = lerp(this._mood.fireflyDrift, targetMood.fireflyDrift, moodRate);
        this._mood.leafFallRate = lerp(this._mood.leafFallRate, targetMood.leafFallRate, moodRate);
        this._mood.cloudSpeed = lerp(this._mood.cloudSpeed, targetMood.cloudSpeed, moodRate);
        this._mood.bobAmp = lerp(this._mood.bobAmp, targetMood.bobAmp, moodRate);
        this._mood.moonGain = lerp(this._mood.moonGain, targetMood.moonGain, moodRate);

        const midSparkle = audio ? audio.midSparkle : 0;
        const audioRms = audio ? audio.rms : 0;
        const motionScale = (reducedMotion ? 0.20 : 1.0) * lerp(1.0, 0.30, freezeMix);

        // 1. Fade shared materials gracefully
        this.grassTopMat.opacity = alpha;
        this.grassSideMat.opacity = alpha;
        this.dirtMat.opacity = alpha;
        this.stoneNibMat.opacity = alpha;
        this.oakBarkMat.opacity = alpha;
        this.oakLeavesMat.opacity = alpha;
        this.pinkBlossomMat.opacity = alpha;
        this.goldBlossomMat.opacity = alpha;
        this.stemMat.opacity = alpha;
        this.cloudMat.opacity = alpha * 0.28;
        this.moonMat.opacity = alpha * 0.94;
        this.moonHaloMat.uniforms.uAlpha.value = alpha * 0.62 * this._mood.moonGain;
        this.moonHaloMat.uniforms.uPulse.value = 0.94 + beatWave * 0.08 + audioRms * 0.08;

        // 2. Drift blocky 3D Minecraft clouds across the upper twilight sky
        for (let i = 0; i < this.clouds.length; i++) {
            const cl = this.clouds[i];
            cl.x += dt * cl.speed * this._mood.cloudSpeed * motionScale * 3.2;
            if (cl.x > cl.spanX) cl.x = -cl.spanX;
            cl.group.position.x = cl.x;
            cl.group.position.y = cl.baseY + Math.sin(time * 0.22 + cl.phase) * 0.08 * motionScale;
        }

        // 3. Gentle buoyant floating grass islands
        for (let i = 0; i < this.islands.length; i++) {
            const isl = this.islands[i];
            const p = isl.slot.phase;
            const bob = Math.sin(time * 0.72 + p) * 0.11 * this._mood.bobAmp * motionScale;
            const tilt = Math.cos(time * 0.52 + p * 1.3) * 0.028 * this._mood.bobAmp * motionScale;
            isl.group.position.y = isl.slot.worldY + bob;
            isl.group.rotation.z = tilt;
            isl.clusterGlow = (0.72 + 0.28 * Math.sin(time * 1.15 + p * 1.7) + midSparkle * 0.35) * this._mood.fireflyGlow;
        }

        this.root.updateMatrixWorld(true);
        const dummy = this._dummy;
        const col = this._tmpColor;
        const wPos = this._worldPos;
        const nIsl = this.islands.length;

        // 4. Update instanced warm breathing Fireflies orbiting the islands
        this.fireflyMat.opacity = alpha * 0.94;
        if (nIsl > 0) {
            for (let i = 0; i < this.fireflyCount; i++) {
                const ff = this.fireflies[i];
                const isl = this.islands[ff.islandIdx % nIsl];
                isl.group.getWorldPosition(wPos);
                const sc = isl.slot.scale;
                const ang = time * ff.orbitSpeed * this._mood.fireflyDrift * motionScale + ff.phase;
                const rx = Math.cos(ang) * ff.orbitR * sc;
                const rz = Math.sin(ang) * ff.orbitR * 0.72 * sc;
                const ry = (ff.yBase + Math.sin(time * 0.95 + ff.phase * 1.6) * ff.bobAmp) * sc;
                dummy.position.set(wPos.x + rx, wPos.y + ry, wPos.z + rz);
                dummy.rotation.set(0, ang, 0);

                // Organic bioluminescent firefly blink brightened by piano notes
                const blink = 0.24 + 0.76 * Math.pow(0.5 + 0.5 * Math.sin(time * ff.blinkFreq + ff.phase * 2.1), 1.8);
                const energy = clamp(blink * this._mood.fireflyGlow + midSparkle * 0.42 + beatWave * 0.12, 0.12, 1.35);
                const s = ff.scale * sc * (0.58 + energy * 0.52);
                dummy.scale.setScalar(Math.max(0.0001, s));
                dummy.updateMatrix();
                this.fireflyMesh.setMatrixAt(i, dummy.matrix);

                // Warm chartreuse-gold firefly hue
                col.setRGB(
                    clamp(lerp(0.84, 1.0, ff.warmth) * energy, 0, 1),
                    clamp(lerp(0.98, 0.86, ff.warmth) * energy, 0, 1),
                    clamp(lerp(0.46, 0.34, ff.warmth) * energy, 0, 1)
                );
                this.fireflyMesh.setColorAt(i, col);
            }
            this.fireflyMesh.instanceMatrix.needsUpdate = true;
            if (this.fireflyMesh.instanceColor) this.fireflyMesh.instanceColor.needsUpdate = true;

            // 5. Update instanced gently falling Oak & Blossom Leaves triggered by piano sparkles
            this.leafMat.opacity = alpha * 0.90;
            for (let i = 0; i < this.leafCount; i++) {
                const lf = this.leaves[i];
                const isl = this.islands[lf.islandIdx % nIsl];
                stepOverworldLeaf(lf, dt, {
                    time,
                    section,
                    midSparkle,
                    beatWave,
                    sleepFreeze: freezeMix,
                    reducedMotion,
                });
                isl.group.getWorldPosition(wPos);
                const sc = isl.slot.scale;
                dummy.position.set(
                    wPos.x + (lf.spawnX + lf.dx) * sc,
                    wPos.y + (isl.canopyAnchorY + lf.dy) * sc,
                    wPos.z + (lf.spawnZ + lf.dz) * sc
                );
                dummy.rotation.set(lf.rotX, lf.rotY, lf.rotZ);
                const s = lf.scale * sc * lf.alpha;
                dummy.scale.setScalar(Math.max(0.0001, s));
                dummy.updateMatrix();
                this.leafMesh.setMatrixAt(i, dummy.matrix);

                if (lf.isBlossom) {
                    col.setRGB(0.96, 0.68, 0.80); // delicate cherry blossom petal
                } else {
                    col.setRGB(0.32, 0.66, 0.38); // moonlit emerald oak leaf
                }
                this.leafMesh.setColorAt(i, col);
            }
            this.leafMesh.instanceMatrix.needsUpdate = true;
            if (this.leafMesh.instanceColor) this.leafMesh.instanceColor.needsUpdate = true;
        }
    }

    /**
     * Projects the high Voxel Moon (slot 0) + up to 3 closest live warm firefly
     * cluster anchors around the hero islands for real silver-blue moonlight +
     * warm firefly light physics on Void buttons and Heartbeat filaments.
     */
    projectLights(camera, viewW, viewH, outLights) {
        const alpha = this._lastAlpha || 0;
        if (!camera || alpha <= 0.002 || !outLights || !outLights.length) return 0;

        this.root.updateMatrixWorld(true);
        const aspect = viewW / Math.max(1, viewH);
        const v = this._tmpVec;
        let written = 0;

        // Slot 0: High silver-blue Minecraft Moon anchor
        this.moonGroup.getWorldPosition(v);
        v.project(camera);
        if (v.z <= 1.0 && written < outLights.length) {
            const slot = outLights[written++];
            slot.px = (v.x * 0.5 + 0.5) * viewW;
            slot.py = (0.5 - v.y * 0.5) * viewH;
            slot.ax = (v.x * 0.5) * aspect;
            slot.ay = v.y * 0.5;
            slot.zDepth = 290;
            slot.az = 0.58;
            slot.intensity = alpha * 1.18 * this._mood.moonGain;
        }

        // Slots 1..3: Closest warm firefly cluster anchors around near/mid floating islands
        for (let pass = 0; pass < 2 && written < outLights.length; pass++) {
            for (let i = 0; i < this.islands.length && written < outLights.length; i++) {
                const isl = this.islands[i];
                const isPriority = isl.slot.layer === 'near' || isl.slot.layer === 'mid';
                if (pass === 0 && !isPriority) continue;
                if (pass === 1 && isPriority) continue;

                isl.fireflyAnchor.getWorldPosition(v);
                const worldZ = v.z;
                v.project(camera);
                if (v.z > 1.0) continue;

                const slot = outLights[written++];
                slot.px = (v.x * 0.5 + 0.5) * viewW;
                slot.py = (0.5 - v.y * 0.5) * viewH;
                slot.ax = (v.x * 0.5) * aspect;
                slot.ay = v.y * 0.5;
                slot.zDepth = clamp(245 - worldZ * 28, 145, 380);
                slot.az = clamp(0.42 + worldZ * 0.08, 0.18, 0.72);
                const layerGain = isl.slot.layer === 'near' ? 0.86 : isl.slot.layer === 'mid' ? 0.76 : 0.42;
                slot.intensity = alpha * layerGain * clamp(isl.clusterGlow, 0.45, 1.25);
            }
        }
        return written;
    }

    dispose() {
        this.islands.length = 0;
        this.clouds.length = 0;
        for (const d of this.disposables) {
            if (d && typeof d.dispose === 'function') d.dispose();
        }
        this.disposables.length = 0;
    }
}

// ── Void 3D Ambience Stage Controller ───────────────────────────────────────

function _detectSoftwareWebGL(gl) {
    try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (!ext) return false;
        const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
        return /SwiftShader|llvmpipe|Software|Mesa OffScreen|Basic Render/i.test(renderer);
    } catch (_) {
        return false;
    }
}

let _threeModulePromise = null;
function _loadThree() {
    if (!_threeModulePromise) {
        _threeModulePromise = import('./vendor/three/three.module.min.js');
    }
    return _threeModulePromise;
}

/**
 * Creates the Void 3D Ambience controller bound to `<canvas id="hb-void-ambience">`.
 * Driven synchronously by the Heartbeat Void's frame loop via `step(frame)` so
 * pause/resume, Chronicle dive, Chapters zoom, and cardiac sync stay 100% locked.
 */
export function createVoidAmbienceStage(canvas) {
    let THREE = null;
    let renderer = null;
    let scene = null;
    let camera = null;
    let activeScenes = new Map();
    let destroyed = false;
    let contextLost = false;
    let isSoftwareGl = false;
    let initStarted = false;
    let lastW = 0;
    let lastH = 0;
    let lastPixelRatio = 1;
    let lastRenderedCleared = true;

    // Crossfade alphas per vibe scene id (all 4 Void vibes implemented)
    const vibeAlphas = { solstice: 0, aether: 0, kinetic: 0, aperture: 0 };

    // Reusable zero-allocation smoothed audio state
    const smoothedAudio = {
        active: false,
        sub: 0,
        mid: 0,
        air: 0,
        rms: 0,
        subHit: 0,
        midSparkle: 0,
        stepCounter: 0,
        lanternSection: 'hearthGroove',
        endSection: 'openingPiano',
        redstoneSection: 'marimbaPulse',
        overworldSection: 'soloPiano',
    };

    const _onContextLost = (e) => {
        try { e.preventDefault(); } catch (_) {}
        contextLost = true;
    };
    const _onContextRestored = () => {
        contextLost = false;
        _syncSize(true);
    };

    function _isEffectsOff() {
        return typeof document !== 'undefined'
            && document.documentElement
            && document.documentElement.classList.contains('fx-effects-off');
    }

    function _isReducedMotion() {
        try {
            return typeof window !== 'undefined'
                && window.matchMedia
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (_) {
            return false;
        }
    }

    function _syncSize(force = false) {
        if (!renderer || !camera || !canvas) return;
        const w = Math.max(1, (typeof window !== 'undefined' && window.innerWidth) || canvas.clientWidth || 800);
        const h = Math.max(1, (typeof window !== 'undefined' && window.innerHeight) || canvas.clientHeight || 600);
        const dprCap = isSoftwareGl ? 1.0 : 2.0;
        const pr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, dprCap);
        const changed = force || Math.abs(w - lastW) > 1 || Math.abs(h - lastH) > 1 || pr !== lastPixelRatio;
        if (!changed) return;

        lastW = w;
        lastH = h;
        lastPixelRatio = pr;

        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h, false);

        const isCompact = w <= 720 || (w / h) < 1.02;
        for (const sc of activeScenes.values()) {
            if (typeof sc.rebuildLayout === 'function') sc.rebuildLayout(w / h, isCompact);
        }
    }

    function _ensureScene(vibeId) {
        if (!THREE || !scene || !hasAmbienceScene(vibeId)) return null;
        if (activeScenes.has(vibeId)) return activeScenes.get(vibeId);

        let built = null;
        const w = lastW || (typeof window !== 'undefined' && window.innerWidth) || 1280;
        const h = lastH || (typeof window !== 'undefined' && window.innerHeight) || 720;
        const isCompact = w <= 720 || (w / h) < 1.02;
        if (vibeId === 'solstice') {
            built = new MinecraftLanternScene(THREE, { isSoftwareGl, isCompact });
        } else if (vibeId === 'aether') {
            built = new MinecraftEndScene(THREE, { isSoftwareGl, isCompact });
        } else if (vibeId === 'kinetic') {
            built = new MinecraftRedstoneScene(THREE, { isSoftwareGl, isCompact });
        } else if (vibeId === 'aperture') {
            built = new MinecraftOverworldScene(THREE, { isSoftwareGl, isCompact });
        }
        if (built) {
            scene.add(built.root);
            activeScenes.set(vibeId, built);
        }
        return built;
    }

    async function _bootThree() {
        if (initStarted || destroyed || !canvas) return;
        initStarted = true;
        try {
            THREE = await _loadThree();
            if (destroyed || !canvas) return;

            renderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: true,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: false,
            });
            const gl = renderer.getContext();
            isSoftwareGl = _detectSoftwareWebGL(gl);
            renderer.setClearColor(0x000000, 0);
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.08;
            if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;

            scene = new THREE.Scene();
            camera = new THREE.PerspectiveCamera(46, 1.6, 0.1, 60);
            camera.position.set(0, 0, 10.5);
            camera.lookAt(0, 0, 0);

            canvas.addEventListener('webglcontextlost', _onContextLost, false);
            canvas.addEventListener('webglcontextrestored', _onContextRestored, false);

            _syncSize(true);
        } catch (_) {
            renderer = null;
        }
    }

    function step(frame) {
        if (destroyed || !canvas) return;

        const {
            dt = 0.016,
            time = 0,
            vibe = 'aperture',
            beatWave = 0,
            ignition = 1,
            freezeMix = 0,
            disintegrate = 0,
            aperture = 0,
            chaptersDim = 0,
            rawAudio = null,
        } = frame || {};

        const fxOff = _isEffectsOff();
        const wantsAmbience = !fxOff && hasAmbienceScene(vibe);

        // Lazily initialize Three.js only once an ambience-enabled vibe is actually selected
        if (wantsAmbience && !initStarted) {
            void _bootThree();
            return;
        }
        if (!renderer || contextLost) return;

        // Smooth live audio telemetry even during fade-out
        smoothAudioTelemetry(smoothedAudio, rawAudio, dt);

        // Compute global visibility gate:
        // - Fades in gracefully after boot ignition completes
        // - Retreats cleanly when holding to open 3D Chronicle or zooming into Chapters
        // - Zero when fx-effects-off is toggled
        const bootGate = smoothstep(0.28, 0.96, ignition);
        const holdGate = 1.0 - smoothstep(0.06, 0.72, disintegrate);
        const apertureGate = 1.0 - smoothstep(0.0, 0.32, aperture);
        const chaptersGate = 1.0 - smoothstep(0.0, 0.35, chaptersDim);
        const globalGate = fxOff ? 0 : (bootGate * holdGate * apertureGate * chaptersGate);

        // Smooth vibe crossfade (~0.85s fade-in, ~0.65s fade-out) for each implemented 3D vibe
        const targetSolstice = vibe === 'solstice' ? globalGate : 0;
        const rateSol = targetSolstice > vibeAlphas.solstice ? 2.4 : 3.6;
        vibeAlphas.solstice = lerp(vibeAlphas.solstice, targetSolstice, 1 - Math.exp(-dt * rateSol));
        if (vibeAlphas.solstice < 0.0015 && targetSolstice === 0) vibeAlphas.solstice = 0;

        const targetAether = vibe === 'aether' ? globalGate : 0;
        const rateAet = targetAether > vibeAlphas.aether ? 2.2 : 3.6;
        vibeAlphas.aether = lerp(vibeAlphas.aether, targetAether, 1 - Math.exp(-dt * rateAet));
        if (vibeAlphas.aether < 0.0015 && targetAether === 0) vibeAlphas.aether = 0;

        const targetKinetic = vibe === 'kinetic' ? globalGate : 0;
        const rateKin = targetKinetic > vibeAlphas.kinetic ? 2.4 : 3.6;
        vibeAlphas.kinetic = lerp(vibeAlphas.kinetic, targetKinetic, 1 - Math.exp(-dt * rateKin));
        if (vibeAlphas.kinetic < 0.0015 && targetKinetic === 0) vibeAlphas.kinetic = 0;

        const targetAperture = vibe === 'aperture' ? globalGate : 0;
        const rateAp = targetAperture > vibeAlphas.aperture ? 2.1 : 3.6;
        vibeAlphas.aperture = lerp(vibeAlphas.aperture, targetAperture, 1 - Math.exp(-dt * rateAp));
        if (vibeAlphas.aperture < 0.0015 && targetAperture === 0) vibeAlphas.aperture = 0;

        const maxAlpha = Math.max(vibeAlphas.solstice, vibeAlphas.aether, vibeAlphas.kinetic, vibeAlphas.aperture);

        // Zero-GPU idle skip when completely invisible
        if (maxAlpha <= 0.0015) {
            if (!lastRenderedCleared) {
                renderer.clear(true, true, true);
                lastRenderedCleared = true;
            }
            return;
        }

        _syncSize(false);

        const reducedMotion = _isReducedMotion();
        const updateCtx = {
            camera,
            beatWave,
            freezeMix,
            audio: smoothedAudio,
            reducedMotion,
            pixelRatio: lastPixelRatio,
        };

        if (vibeAlphas.solstice > 0.0015 || activeScenes.has('solstice')) {
            const lanternScene = vibeAlphas.solstice > 0.0015 ? _ensureScene('solstice') : activeScenes.get('solstice');
            if (lanternScene) {
                lanternScene.root.visible = vibeAlphas.solstice > 0.0015;
                if (lanternScene.root.visible) {
                    lanternScene.update(dt, time, vibeAlphas.solstice, updateCtx);
                }
            }
        }

        if (vibeAlphas.aether > 0.0015 || activeScenes.has('aether')) {
            const endScene = vibeAlphas.aether > 0.0015 ? _ensureScene('aether') : activeScenes.get('aether');
            if (endScene) {
                endScene.root.visible = vibeAlphas.aether > 0.0015;
                if (endScene.root.visible) {
                    endScene.update(dt, time, vibeAlphas.aether, updateCtx);
                }
            }
        }

        if (vibeAlphas.kinetic > 0.0015 || activeScenes.has('kinetic')) {
            const redstoneScene = vibeAlphas.kinetic > 0.0015 ? _ensureScene('kinetic') : activeScenes.get('kinetic');
            if (redstoneScene) {
                redstoneScene.root.visible = vibeAlphas.kinetic > 0.0015;
                if (redstoneScene.root.visible) {
                    redstoneScene.update(dt, time, vibeAlphas.kinetic, updateCtx);
                }
            }
        }

        if (vibeAlphas.aperture > 0.0015 || activeScenes.has('aperture')) {
            const overworldScene = vibeAlphas.aperture > 0.0015 ? _ensureScene('aperture') : activeScenes.get('aperture');
            if (overworldScene) {
                overworldScene.root.visible = vibeAlphas.aperture > 0.0015;
                if (overworldScene.root.visible) {
                    overworldScene.update(dt, time, vibeAlphas.aperture, updateCtx);
                }
            }
        }

        // Ultra-subtle breathing camera parallax (keeps peripheral 3D structures gently alive)
        const camMotion = reducedMotion ? 0.12 : lerp(1.0, 0.35, freezeMix);
        camera.position.x = Math.sin(time * 0.16) * 0.12 * camMotion;
        camera.position.y = Math.cos(time * 0.13) * 0.08 * camMotion;
        camera.lookAt(0, 0, 0);

        renderer.render(scene, camera);
        lastRenderedCleared = false;
    }

    function clear() {
        if (renderer && !contextLost && !lastRenderedCleared) {
            renderer.clear(true, true, true);
            lastRenderedCleared = true;
        }
    }

    function resize() {
        _syncSize(true);
    }

    function destroy() {
        destroyed = true;
        if (canvas) {
            canvas.removeEventListener('webglcontextlost', _onContextLost, false);
            canvas.removeEventListener('webglcontextrestored', _onContextRestored, false);
        }
        for (const sc of activeScenes.values()) {
            if (scene && sc.root) scene.remove(sc.root);
            if (typeof sc.dispose === 'function') sc.dispose();
        }
        activeScenes.clear();
        if (renderer) {
            try { renderer.dispose(); } catch (_) {}
            renderer = null;
        }
        scene = null;
        camera = null;
    }

    function getProjectedLights(outLights, viewW, viewH) {
        if (!renderer || !camera || contextLost) return 0;
        const w = viewW || lastW || 1280;
        const h = viewH || lastH || 720;
        // Project lights from the currently dominant visible 3D vibe scene across all 4 vibes
        const s = vibeAlphas.solstice || 0;
        const a = vibeAlphas.aether || 0;
        const k = vibeAlphas.kinetic || 0;
        const o = vibeAlphas.aperture || 0;
        const top = Math.max(s, a, k, o);
        if (top <= 0.002) return 0;
        if (o >= top - 1e-4) {
            const owScene = activeScenes.get('aperture');
            if (owScene && owScene.root.visible) return owScene.projectLights(camera, w, h, outLights);
        }
        if (k >= top - 1e-4) {
            const rsScene = activeScenes.get('kinetic');
            if (rsScene && rsScene.root.visible) return rsScene.projectLights(camera, w, h, outLights);
        }
        if (a >= top - 1e-4) {
            const endScene = activeScenes.get('aether');
            if (endScene && endScene.root.visible) return endScene.projectLights(camera, w, h, outLights);
        }
        if (s > 0.002) {
            const lanternScene = activeScenes.get('solstice');
            if (lanternScene && lanternScene.root.visible) return lanternScene.projectLights(camera, w, h, outLights);
        }
        return 0;
    }

    function getActiveLightTint(outRgb) {
        const s = vibeAlphas.solstice || 0;
        const a = vibeAlphas.aether || 0;
        const k = vibeAlphas.kinetic || 0;
        const o = vibeAlphas.aperture || 0;
        const sum = s + a + k + o;
        if (sum <= 0.001) {
            outRgb[0] = 0.78; outRgb[1] = 0.90; outRgb[2] = 1.00;
            return outRgb;
        }
        const ws = s / sum;
        const wa = a / sum;
        const wk = k / sum;
        const wo = o / sum;
        // Smooth physical light tint blend across all 4 Minecraft worlds:
        // Lantern (tungsten) <-> The End (amethyst) <-> Redstone (crimson-amber) <-> Overworld (silver-blue moonlight)
        outRgb[0] = 1.00 * ws + 0.82 * wa + 1.00 * wk + 0.78 * wo;
        outRgb[1] = 0.78 * ws + 0.56 * wa + 0.42 * wk + 0.90 * wo;
        outRgb[2] = 0.40 * ws + 1.00 * wa + 0.24 * wk + 1.00 * wo;
        return outRgb;
    }

    function getVibeAlpha(vibeId = 'solstice') {
        return vibeAlphas[vibeId] || 0;
    }

    return {
        step,
        clear,
        resize,
        destroy,
        getProjectedLights,
        getActiveLightTint,
        getVibeAlpha,
        getDebugState: () => ({
            initialized: Boolean(renderer),
            softwareGl: isSoftwareGl,
            vibeAlphas: { ...vibeAlphas },
            audio: { ...smoothedAudio },
        }),
    };
}
