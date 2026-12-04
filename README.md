# JEEMaxxing

Offline-first JEE preparation app written in vanilla ES6 modules with zero build step. The home screen is an empty black canvas running a WebGL2 KLSR Aizawa toroidal flux manifold (`heartbeat.js`), a 4-vibe acoustic compass dial, and the Solstice Void chapter portal wired to an `18.0h` waking survival clock.

## How the Heartbeat works

- **18.0h waking reservoir (`-16.0h/day` waking drain)**: Drains `-1.0h` per waking hour whether the tab is open or closed. Clock rollbacks are clamped against a monotonic `highWaterMark`, and grandfathered pre-overhaul balances stay preserved up to `30.0h`.
- **Floating 8.0h Sleep Seal & Pact freeze**:
  - Each `16:00–16:00` sleep-night carries a single `8.0h` freeze budget (`AUTO 00–08` with optional early seal, or `FLEX 8H SEAL` triggered via `☾ SLEEP`), with anti-double-dip deferral and automatic wake when you solve a problem or log a Pact block.
  - Real-time decay also freezes during an active Lock-In Pact / study session (`window._pomoRunning` / `body.pomo-active`), expiring after `35m` without interaction (`3h` continuous cap).
- **3:1 Permadeath Mesocycle (`21d Live Fire` -> `7d Deload`)**:
  - **Live Fire (Days 1–21)**: `100%` daily targets, permadeath active, and 7-day Leash calibration active.
  - **Deload Week (Days 22–28; launch rollout starts all users on Deload Day 1/7)**: Daily volume targets scale to `70%` (`14.0u` base per subject, `168m` Pact), reservoir drain and permadeath are paused, Leash pending days skip Deload, and all timer HUDs and the Sleep pill stay hidden on Days 1–6.
  - **Day 7 -> Cycle Resume**: On the final Deload day, a light home-screen note announces Live Fire resuming tomorrow at full health and the Sleep Seal control reappears (opening at `16:00` rollover). Live Fire timers automatically restart at full `18.0h` health once that night's sleep freeze ends (or on early wake).
- **Daily recharge standard (`+13.0h` base / `+16.4h` overflow)**:
  - `20.0u` starting bedrock per subject across Physics, Chemistry, and Maths (`+3.0h` each = `+9.0h` total; `1.3x` overflow cap = `26.0u` / `+11.7h`).
  - `240m` of completed Lock-In Pact blocks (`+4.0h` base; overflow cap `280m` = `+4.67h`). Forfeited blocks pay `0h`.
  - **Parity-gated Pact escrow**: Pact credit multiplies by `0.25 + 0.75 * minP`, where `minP` is your weakest subject's progress toward its floor. Withheld hours release automatically once the lagging subject catches up.
- **7-Day Per-Subject Leash Ratchet**: Every 7 completed Live Fire days (excluding Deload), each subject's bedrock ratchets upward (`20.0u` to `40.0u`) by `+50%` of surplus if the trimmed mean reaches `>= 1.05x` the current floor, capped at `+8%` per epoch.
- **Circadian multipliers**: `×1.20` Morning (`05:00–14:00`, up to `70%` of floor), `×1.00` Neutral (`14:00–17:00`), `×0.70` Evening (`17:00–00:30`), `×0.50` Late Night (`00:30–05:00`).
- **Expected Death Forecast HUD**: Live Void HUD card and Vitals SVG survival curve projecting expected wipe time, counterfactual EOD bars (window secured vs. missed at your multi-day pace vs. hard ceiling), 3-subject window gauges, and no-return warnings during Live Fire.
- **Difficulty weights, Fair-Play Integrity & Overnight Incubation**:
  - `qElo` weights: `T1/T2 = 0.75u`, `T3/T4 = 1.00u`, `T5 = 1.35u`, `T6/T7 = 1.75u`.
  - Anti-exploit guards: subject × tier active-time floors, easy-tier daily budget (`5.0u` Phy/Math, `8.0u` Chem full; `6.5u` / `10.0u` cap), 10m velocity throttle (`6` Phy/Math, `14` Chem full solves), 10m `0.25×` spray lock after `4` fast wrongs (`<15s`), 7-day delete+reimport content dedupe, and `>= 12h` manual Vault maturation.
  - First-time solves pay `100%`; due spaced-repetition repeats pay `50%`; non-due repeats pay `0%`. Error dissections require a mistake tag plus `>= 30`-character note (`70%` now, `30%` locked until solved when due).
  - **Overnight Incubation (`7m+`)**: Skipping after `>= 7m` active time pays `40%` advance (max `3/subj`, `4/day`) and resurfaces after `18h` cooldown for the remaining `60%`.
- **4:00 AM day rollover & Flatline wipe (`0.0h`)**: Daily quotas reset at `04:00` local time (`DAY_ROLLOVER_HOUR = 4`). Exhausting the `18.0h` clock in Live Fire wipes `jeemaxxing_db`, `checkpoint-db`, and `localStorage`, and stamps a monotonic `jeemax_wipe_epoch`.

## Manifold vitals & spectrum

During Live Fire, the `[ VITALS ]` panel reports the four manifold parameters:

- **Speed** (`0.05..1.00`): Remaining reservoir life (`reservoirHours / 18`).
- **Luminescence** (`0.00..1.00`): Three-subject balance (`0.35 * avgP + 0.65 * minP`).
- **Persistence** (`0.00..1.00` normalized): Weighted problem output + Pact endurance.
- **Spread** (`0.00..0.50` max): Inward collapse proportional to remaining reservoir ratio (`0.50` at `18h` -> `0.00` at `0h`).

Color stages interpolate continuously across 5 bands (`18.0h` scale):
`14.4–18.0h` Xenon White -> `9.5–14.4h` Ion Silver -> `4.9–9.5h` UV Laser -> `1.8–4.9h` Amber Arc -> `0.0–1.8h` Arterial Crimson.

## Core modules

- `index.html` — Application shell, void canvas stage, optical dial controls, practice modal, error/lock-in dialogs
- `heartbeat.js` / `heartbeat.css` / `heartbeat-audio.js` / `sound-instruments.js` — KLSR Aizawa Flux WebGL2 renderer (with 2D fallback), `18.0h` waking clock, 3:1 Mesocycle & Sleep Seal engine, Expected Death Forecast HUD, Vitals UI, physical-modeling audio engine, flatline wipe sequence
- `chapter-galaxy.js` / `progress-chronicle.js` / `mario-recap.js` — Solstice Void chapter portal, 3D Chronicle timeline, and daily recap diorama
- `storage.js` — `AppState`, IndexedDB (`jeemaxxing_db`), multi-tab sync, wipe-epoch guards (local-only; backups & Drive sync disabled)
- `app.js` — Routing, question bank management, practice grader, difficulty calibration
- `matrix.js` / `memory.js` — Spaced-repetition Error Vault and memory stability model
- `pomodoro.js` / `shadow-duel.js` — Lock-In Pact timers, stopwatch caps, focus ledger
- `mock.js` — Timed mock exam runner and auto-grading
- `sw.js` — Service worker (`jeemax-v170`, network-first HTML + offline KaTeX/audio cache)

## Running locally

```bash
node scripts/dev-server.mjs
```

Opens at `http://localhost:8123`.

## Tests

```bash
node scripts/verify-mesocycle-sleep.mjs
node scripts/verify-mortality-forecast.mjs
npm run smoke
npm run smoke:memory
npm run smoke:weights
```
