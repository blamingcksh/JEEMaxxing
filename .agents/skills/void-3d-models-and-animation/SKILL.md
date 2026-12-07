---
name: void-3d-models-and-animation
description: >-
  Codifies procedural 3D modeling, Three.js and WebGL2 optical rendering, shader
  effects, and framerate-independent motion choreography from the Heartbeat Void
  and hold-to-open 3D Progress Chronicle. Use when building or modifying 3D
  models, Three.js scenes, WebGL shaders, particle/filament systems,
  hold-to-disintegrate portals, rotary dials, or canvas animations.
---

# Void 3D Models & Animation

Follow the procedural geometry, optical shader, and motion patterns established in [heartbeat.js](../../../heartbeat.js) and [progress-chronicle.js](../../../progress-chronicle.js).

## 1. Procedural 3D Modeling & Instancing (`vendor/three/three.module.min.js`)

Build crisp architectural forms procedurally rather than loading external meshes:

- **Base-pivoted sculptural primitives**: Build 6-sided tapered crystal blades via `new THREE.CylinderGeometry(0.023, 0.032, 1.0, 6, 1, false)` and call `geo.translate(0, 0.5, 0)` + `geo.computeVertexNormals()` so scaling along `+Y` grows cleanly from the anchor.
- **Secondary micro-primitives**: Use `OctahedronGeometry(0.056, 0)` for active day cores, wireframe `OctahedronGeometry(0.125, 0)` for milestone markers, hair-thin `TorusGeometry(r, 0.0032–0.006, ...)` for astrolabe/reticle rings, and `CatmullRomCurve3` for spines and energy ribbons.
- **Procedural glow sprites**: Generate soft radial textures on an offscreen `96×96` 2D canvas (`CanvasTexture`) with exponential-like gradient stops (`1.0 → 0.85 → 0.28 → 0.06 → 0.0`) instead of bundling PNG sprite sheets.
- **Zero-allocation instancing**: Batch per-day geometry in `THREE.InstancedMesh` (`setUsage(THREE.DynamicDrawUsage)`, `frustumCulled = false`). Pre-allocate scratch `Object3D`, `Vector3`, and `Quaternion` instances on the renderer so the `render()` loop creates zero heap objects per frame. Hide inactive instances via `scale.setScalar(0.0001)`.
- **Forgiving raycast picking**: Pair slender visual meshes with invisible `SphereGeometry(0.22, 8, 8)` picking spheres in a dedicated `InstancedMesh`. Always clear `hitMesh.boundingSphere = null` and call `root.updateMatrixWorld(true)` before `raycaster.intersectObject(...)` whenever layout morphs move instances.

## 2. Dual-Layout Spatial Morphing

- Precompute deterministic target transforms per node for each spatial mode (e.g., `HELIX` 7-day weekly spiral vs. `MONOLITH` 7-column amphitheater deck with subtle quadratic arc lift) in `computeChronicleLayouts()`.
- Compress wide metric ranges logarithmically (`Math.log1p(count) / Math.log1p(ref * 1.45)`) so peak days never dwarf baseline days.
- Morph smoothly in a single pass using `lerp(helixPos, monolithPos, lensMix)`, `dummy.quaternion.copy(qH).slerp(qM, lensMix)`, and crossfaded visibility (`helixVis = clamp(1 - lensMix * 1.25, 0, 1)`, `monolithVis = clamp((lensMix - 0.15) * 1.25, 0, 1)`).

## 3. Lighting, Materials & Optical Post-Processing

### Three.js Transparent Stage
- Configure `WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })` with `setClearColor(0x000000, 0)`, `ACESFilmicToneMapping`, and `toneMappingExposure = 1.18` so the sculpture floats directly over the live Void canvas.
- Use a 3-point Observatory specular rig: cool `HemisphereLight(0xc8e4ff, 0x16122a, 0.72)`, crisp `DirectionalLight(0xeef6ff, 1.55)` key, violet `DirectionalLight(0xa76eff, 0.95)` rim, and warm `PointLight(0xffb85c, 1.2, 22, 1.4)` under-fill.
- Give solid blades faceted glass `MeshStandardMaterial({ metalness: 0.36, roughness: 0.14, transparent: true, opacity: 0.80 })` with per-subject emissive (`1.20–1.25`), dimming unfocused subjects to `opacity: 0.12` and `emissiveIntensity: 0.12`.
- Use `THREE.AdditiveBlending` + `depthWrite: false` on all glow sprites, reticles, spines, and ribbons.

### Custom WebGL2 Pipeline (`KLSRWebGL2Renderer`)
- Render into `RGBA16F` (`EXT_color_buffer_float` / `half_float`, fallback `RGBA8`) offscreen targets.
- Use ping-pong `trailFBOs` for exponential motion persistence, a 5-level downsample/upsample bloom mip chain, and `COMPOSITE_FRAG` for ACES tonemapping (`acesToneMap`), subtle chromatic dispersion (`uLuminescence`), selective radial glow, film grain, and sparse procedural static arcs.
- Draw beams as screen-space tangent-extruded instanced quads with analytical Gaussian core + exponential halo falloff and depth-of-field circle-of-confusion (`vCoc`).

## 4. Motion Physics, Timing & Gesture Choreography

- **Clamped `dt` & exponential damping**: Clamp frame delta `dt = clamp((now - lastTime) * 0.001, 0.0005, 0.05)` and drive all continuous interpolation with `1 - Math.exp(-dt * k)` for framerate independence:
  - `k = 2.8–4.5`: clinical freeze, pact, mute, and vibe color blends
  - `k = 4.6–7.8`: asymmetric portal open/close & `HELIX ↔ MONOLITH` morph (`6.4`)
  - `k = 7.2`: camera orbit/zoom settle + inertial drag velocity decay `Math.exp(-dt * 3.4)`
  - `k = 11.5`: magnetic rotary dial detent settle
  - `k = 14.0 / 7.5`: fast hold-disintegration build vs. softer release recoil
- **Eased reveals**: Combine cubic/quartic ease-out (`1 - Math.pow(1 - t, 3..4)`), smoothstep dive curves (`t * t * (3 - 2 * t)`), sequential index stagger, and a double-peak Gaussian lub-dub pulse (`exp(-((p - 0.12)/0.07)^2) + 0.65 * exp(-((p - 0.30)/0.08)^2)`).
- **Hold-to-Disintegrate → Inside-the-Void Portal sequence**:
  1. `130ms` grace (`HOLD_GRACE_MS`) + `14px` movement cancel (`HOLD_MOVE_CANCEL_PX`) separates taps/drags from intentional holds.
  2. Over `590ms` (`HOLD_DURATION_MS`), increment `uDisintegrate`: shed phase-staggered nodes along `aScatter` with high-frequency micro-tremor, expand an iris aperture ring (`irisR`), and trigger escalating audio/haptic cues at `6%`, `45%`, and `82%`.
  3. At `100%`, fire a radial shockwave (`triggerShockwave`), boost pulse, and drive `uAperture` `0 → 1`: peripheral beams rush outward and fade while 3,600 interior sparkles unfurl edge-to-edge and the Three.js sculpture scales smoothly from `0.38 → 1.0`.
- **Pixel-locked camera & optical-eye zoom**: Compute `lockedCamDist = viewH / (2 * Math.tan(fov / 2) * dialRingPx)` so the 3D manifold aligns 1:1 with the SVG dial ring; for instant portals (Chapters Void), zoom `.hb-dial` symmetrically (`scale(15.5)`) straight through its central reticle.

## 5. Performance, Fallbacks & GPU Lifecycle

- **DPR cap**: Clamp `devicePixelRatio` to `Math.min(dpr, 2.0)` on both Three.js and raw WebGL2 canvases.
- **2.5D Canvas fallback**: Provide a lightweight 2D projection renderer (`Chronicle2DFallback` / `KLSR2DFallbackRenderer`) implementing the same `render(state)` / `pickAt()` API when WebGL is unavailable.
- **Idle budget**: Stop `requestAnimationFrame` in `_finishHide()` once close transitions settle (`openMix < 0.008`), and pace occluded background WebGL backdrops to ~20fps (`48ms` interval).
- **Explicit disposal**: Push every dynamically created geometry, material, and texture into `this.disposables` and dispose them before `rebuild()` and on `dispose()`.
- **Reduced motion**: When `prefers-reduced-motion: reduce` is active, snap `openMix` / `lensMix` / `replayProgress` immediately, halt auto-orbit and reticle spin, and disable particle pulse travel.

## 6. Verification

1. Syntax-check edited JS modules with `node --check`.
2. Run relevant Playwright verification scripts (`npm run verify:chronicle`, `npm run verify:mesocycle`, or targeted browser checks) confirming zero console/WebGL shader errors, clean hold-to-open & morph transitions, accurate raycast picking after morphing, and working `prefers-reduced-motion` / 2D fallback behavior.
