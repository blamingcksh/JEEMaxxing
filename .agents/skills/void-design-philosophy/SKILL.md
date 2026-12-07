---
name: void-design-philosophy
description: >-
  Codifies the Obsidian Horological Observatory visual and interaction design
  philosophy of the Heartbeat Void and hold-to-open 3D Progress Chronicle.
  Use when designing, restyling, or reviewing any UI surface, HUD, overlay,
  modal, dial, pill control, or typography in this project.
---

# Void Design Philosophy

Follow the visual grammar of [heartbeat.css](../../../heartbeat.css) and [progress-chronicle.css](../../../progress-chronicle.css): a pitch-black living vacuum punctuated only by precision telemetry, hairline optics, and direct manipulation.

## 1. Core Aesthetic: Obsidian Horological Observatory

- **Active negative space**: `#010103` is not an empty placeholder—it is the optical chamber. Never fill the viewport with gray panels, boxed headers, or decorative cards.
- **Precision instrument chrome**: Prefer hairline strokes (`0.6px–1.35px`), SVG sighting verniers, fiducial crowns, and open readouts with thin fading rules over boxy pills or heavy drop-shadows.
- **Spatial continuity**: Keep the live Void canvas mounted underneath portals (e.g., `body.hb-chapters-void #practice-subject-view` stays mounted with `pointer-events: none`) and part peripheral UI outward rather than snapping between disconnected pages.

## 2. Color & Spectral Token System

Color is strictly semantic or emissive telemetry—never decorative SaaS gradients.

| Role | Token / Value | Usage |
| :--- | :--- | :--- |
| **Void Canvas** | `#010103` | Full-viewport background for Home Void & Chapters Void |
| **Floating Glass** | `rgba(5, 8, 14, 0.62–0.74)` | Pills (`.hb-pill-btn`), controls, inspector dock (`.hb-chr-dock`) |
| **Clinical Modal** | `rgba(6, 8, 13, 0.96)` | Vitals / Integrity overlays (`box-shadow: 0 28px 80px rgba(0, 0, 0, 0.92)`) |
| **Hairline Border** | `rgba(255, 255, 255, 0.11–0.14)` | Default stroke; lifts to `0.34–0.44` on desktop hover |
| **Ink Primary** | `#ffffff` | Active labels, hover states, primary numeric values |
| **Ink Control** | `rgba(232, 240, 255, 0.82–0.88)` | Default button/HUD text |
| **Ink Kicker** | `rgba(182, 208, 240, 0.54–0.56)` | Section kickers, axis sublabels, whisper hints |

### Semantic Palettes

- **Clinical Health Spectrum** (`SPECTRUM_STOPS` in `heartbeat.js`):
  - Xenon White `#e6f4ff` / `#bce4ff` (peak health) → Ion Silver `#86a2ff` → UV Laser `#a864ff` → Amber Arc `#ff9436` → Arterial Crimson `#ff2b3d` (critical / flatline).
  - Frozen state (Sleep / Pact): Emerald `#6ee7b7`.
- **Subject Triad** (consistent across 3D blades, dots, and metric values):
  - Physics: Cyan `#4be2ff` / `#56e3ff` (`is-p`)
  - Chemistry: Violet `#bd7dff` / `#c488ff` (`is-c`)
  - Maths: Amber `#ffc65c` / `#ffca62` (`is-m`)
- **Vibe Dial Accents**: Aperture `#7dd3fc`, Aether `#c4b5fd`, Kinetic `#6ee7b7`, Solstice `#fcd34d`.

## 3. Typography & Telemetry Discipline

- **Font stack**: `'JetBrains Mono', 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`.
- **Uppercase micro-scales**:
  - Kickers / whispers: `8.5px–9.5px`, `letter-spacing: 0.22em–0.28em`
  - Controls / pills / segmented buttons: `10px–11.5px`, `weight: 500`, `letter-spacing: 0.16em–0.24em`
  - Live metric values / clocks: `14px–26px`, `weight: 600`
- **Tabular figures**: Set `font-variant-numeric: tabular-nums` on every timer, angle, count, and telemetry readout so digits never jitter.
- **Legibility over live WebGL**: Pair open text (`.hb-dial-readout`, `.hb-dial-heading`, `.hb-chr-summary`, `.hb-hold-reticle-lbl`) with `text-shadow: 0 2px 14px rgba(0, 0, 0, 0.85–0.95)` instead of wrapping them in opaque boxes.

## 4. Layout, Geometry & Chrome Rules

- **Sharp architectural radii**: Use `2px–4px` on buttons, segmented tracks, docks, and modal cards. Reserve `50%` strictly for optical rings, `5px–6px` status dots, avatar rings, and slider thumbs.
- **Edge-anchored peripherals**: Anchor utility clusters and back pills with `env(safe-area-inset-*)` (`top: calc(18px + env(safe-area-inset-top, 0px))`, `bottom: calc(28px + env(safe-area-inset-bottom, 0px))`).
- **Floating inspector dock**: Center bottom telemetry docks at `width: min(580px, calc(100vw - 28px))` with `backdrop-filter: blur(14px–18px)` on desktop.
- **Segmented toggles**: `2px` track padding, `1px solid transparent` inactive tabs, and either subtle illuminated tint (`rgba(255, 255, 255, 0.11)`) or inverted xenon-white active pill (`#04070e` ink on `rgba(190, 232, 255, 0.92)`).
- **Fixed-chrome protection**: Never leave `will-change: transform` or `transform` active on ancestor view sections (like `#view-practice`) while void chrome is active—override to `will-change: auto !important; transform: none !important;` so `position: fixed` HUDs stay pinned to the viewport.

## 5. Direct Manipulation & Progressive Disclosure

- **Calm stage first**: Keep controls hidden during the `2.5s` boot ignition (`.hb-controls` at `opacity: 0; pointer-events: none`), revealing them smoothly only once `.hb-ready` is set (`0.85s cubic-bezier(0.22, 1, 0.36, 1)`).
- **Multi-gesture central instrument**: Layer interactions onto the central canvas/dial (`Tap` = Audio toggle, `Drag` = 1:1 rotary Vibe detent, `Hold` = 3D Chronicle portal) surfaced through a single quiet whisper (`TAP AUDIO · ROTATE VIBE · HOLD 3D`).
- **Unmistakable optical feedback**:
  - Muted state swaps the outer dial ring to `stroke-dasharray: 4 7` with hollow center dot—zero extra top-bar icon needed.
  - Hold-to-open anchors a whisper-thin `88×88px` SVG arc reticle directly under the pointer while fading out `.hb-util`, `.hb-subjects`, and `.hb-hold-hint`.
  - Transient 6 o'clock whispers (`.hb-dial-state-whisper`) temporarily replace the azimuth heading on snap/mute instead of spawning toasts.

## 6. Responsive, Touch & Accessibility Rules

- **Hover gating**: Wrap hover rules in `@media (hover: hover) and (pointer: fine)` so touch devices never get sticky hover highlights.
- **Coarse-pointer WebGL budget**: Inside `@media (pointer: coarse)`, disable `backdrop-filter: blur()` over full-screen WebGL (`backdrop-filter: none !important; background: rgba(6, 9, 16, 0.92);`) and enlarge range thumbs to `18px`.
- **Reduced motion & FX off**: Under `@media (prefers-reduced-motion: reduce)` and `html.fx-effects-off`, collapse spatial transforms/zooms to clean `0.18s–0.20s` opacity fades.

## 7. Anti-Patterns & Verification

Never introduce rounded (`>6px`) pill cards, multi-stop pastel gradients, persistent backdrop blur on mobile coarse pointers over WebGL, non-tabular counters, or HUDs that collide with the central dial or top-right utility cluster.

Verify UI changes by checking:
1. Desktop (`1440×900`) and mobile (`390×844`) non-overlap between HUDs, `.hb-util`, and the central dial (see `scripts/verify-mortality-forecast.mjs`).
2. Contrast and `text-shadow` legibility over an active WebGL background.
3. Zero console/page errors and clean `.hb-booting` → `.hb-ready` transition.
