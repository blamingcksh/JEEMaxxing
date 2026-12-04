/* ============================================================================
 * sw.js — JEEMaxxing service worker
 *
 * Strategy: network-first for the HTML shell (so a cached index.html can
 * never pin old code), stale-while-revalidate for JS/CSS/fonts/CDN assets,
 * so the add-to-home-screen (PWA) build on iPad / iPhone opens instantly
 * with zero network waits and keeps working offline. NEVER caches
 * Drive/Gemini API calls (only GET requests to static assets are
 * intercepted).
 * ============================================================================ */
'use strict';

// v51 — FAIR DIFFICULTY MIX: auto-build and the weak-points drill now allot
//        questions across Easy/Medium/Hard qElo tiers (<1300 / 1300–1699 /
//        1700+) with mix presets (JEE Main, Advanced, Foundation, Balanced)
//        plus editable custom percentages. Largest-remainder allotment
//        degrades to neighbouring tiers when one runs dry so papers still
//        fill; the From-bank picker gains tier filter chips with counts.
// v50 — WEAK POINTS IN THE STUDIO: the chapter-selection + mistake-analysis
//        engine (Smart Mistake Report) is now embeddable — the Mocks view
//        gains a "Weak points & analysis" screen with the mock-loss map
//        (AppState.mockFocus was write-only before), weak-chapter pre-ticks,
//        and a one-click targeted paper builder scoped to the selected
//        chapters. The modal + sidebar entry keep working (shared internals).
// v49 — DUMP-LINK FIX + GEM PROMPT: mock builder "Link AI dumps" opens the
//        real Feed Questions modal on the Gem Text Track (it used to open
//        the Smart Mistake Report modal — an export screen with nowhere to
//        paste). Adds a copyable GEM_DUMP_PROMPT (schema, letter answers,
//        LaTeX double-backslash escaping, difficulty mix) into the text-track
//        panel + a mock-link banner in the upload modal; option "A)" prefixes
//        are stripped at ingest and cross-subject dumps no longer pollute a
//        linked panel. index.html + app.js + mock.js + styles.css changed.
// v48 — MOCK MODE v2: grading now scores against the PAPER'S OWN answer key
//        (sections.keys) instead of the bank's stored answers; builder gains
//        a bank picker + one-click auto-build; key pass gains bulk paste and
//        stays editable after finalize; results gain per-question review with
//        one-tap Vault logging; runner gains exit-while-clock-runs, HH:MM:SS
//        clock, palette legend, keyboard shortcuts. mock.js + styles.css
//        changed in place — no new files, cache bump forces the swap.
// v47 — SPROUT ISLE: the dashboard forest is replaced. grove-islands.js is
//        out of the precache; sprout-isle.js (living study island engine +
//        app bridge) takes its place. The engine loads the vendored
//        vendor/three/three.module.min.js FIRST (CDNs are only fallbacks),
//        so offline launches still get the 3D isle.
// v46 — DAILY DIRECTIVE (target-system v2): directive.js + directive.css join
//        the shell precache (directive.js is statically imported by app.js and
//        matrix.js — a first offline launch without it would hard-fail). The
//        static 10/10/10 + 5/5/5 quotas and their 24h lock are replaced by a
//        computed LU contract (see docs/daily-directive-design.md).
// v45 — KaTeX practice-view hotfix: the math engine's ancestor-stamp walk
//        escaped the scan root, so document.body's init-sweep stamp vetoed
//        every math fragment in shallow modals — practice-modal question
//        stems rendered as raw LaTeX while chapter previews worked. Walk
//        now stops at the scan root; the vault drawer's _renderKatexIn
//        delegates to the global engine (its raw-innerHTML replace mangled
//        any prose containing < > &), and the MCQ option double-decode
//        (DOMParser over already-decoded attribute values) that made
//        "<"-containing options unselectable is gone. Cache bump forces
//        the fixed app.js / matrix.js out of stale-while-revalidate.
// v44 — iPad hardening layer: styles-ipad.css joins the shell precache
//        (16px inputs, slider hit-boxes, FAB de-collision, safe-area insets,
//        wide-modal Slide Over fix, invisible hit expansions).
// v43 — Offline-completeness audit: metronome.js, the three dashboard
//        redesign stylesheets (styles-daily/retention/chapters.css) and the
//        vendored three.js build join the shell precache, so first OFFLINE
//        launches get the full UI (previously the grove fell back to CDNs,
//        which are unreachable offline). Network-first navigations now fall
//        back to the cached shell on non-ok / non-HTML responses instead of
//        caching captive-portal or error pages over index.html.
// v42 — Smart Mistake Report: report.js joins the shell precache. AI Dump
//        modal becomes a live tag×difficulty mistake analysis (inline preview
//        + bounded .txt download; raw export demoted to .json), and finished
//        mocks gain a cached mistake autopsy on their scorecard.
// v41 — Mock Mode hotfix: inline onclick handlers referenced a module-scoped
//        alias instead of window (ReferenceError on every real button click).
// v40 — Mock Mode: mock.js exam engine joins the shell precache.
// v39 — Chapter-Weights tiered resolver (chapter-weights.js precache):
//        alias/fuzzy/typo/unit tiers + AI-stamped + user-override weights.
// v38 — Memory Kernel v2 + Elo v2: memory.js joins the shell precache.
// v37 — Soundscape v5.2: calm grain canvases — global smoothed loudness
// envelope baked into recordings before granulation + drifting grain walk
// + safety-only compressor curve (no more ~1s level churn or fade-in/
// fade-out feel on Rain; no compressor pumping).
// v35 — Soundscape v5 iPad fixes: real-loop scheduler never starts in the
// past (no catch-up blasts after interruptions/app switches), grain canvas
// hop-aligned (perfect wrap seam), statechange/focus resume for iOS audio-
// session interruptions. Rain + café MP3s now precached so the default bed
// works offline on first launch of the installed app.
// v34 — Analysis tab removed (analysis.js gone from shell + precache).
// v33 — Soundscape v4: grain-loop expansion (no splice jumps), graph-vs-graph
// preset crossfade, headroom trims, ±8dB shelves, slider fill feedback;
// regenerated v3 ambient WAVs (equal-power seams, AGC, matched loudness).
// v52 — iPadOS standalone top clearance: styles-ipad.css gains the --sat
//        inset token (Home-Screen status-bar/Liquid-Glass blur), the glass
//        top bar + sticky rails + fullscreen headers inherit it, and a
//        standalone-only blurred status strip keeps the clock readable.
//        index.html load order fixed (ipad layer last) + pre-paint
//        .jmax-standalone flag. Cache bump pushes it to installed bookmarks.
// v53 — Backup v3: checkpoint-db joins the full backup (own cpdb section),
//        per-section SHA-256 manifest + post-restore verification report,
//        timed filenames, Data Vault busy state. Cache bump ships it.
// v54 — Standalone top-inset tuning: --sat fallback 47px → 24px (iPad
//        status-bar height; iPhones keep the real inset via max()), stale
//        collapsed margin-top hack cancelled in standalone, dead 1181px
//        rule removed. Cache bump pushes it to installed bookmarks.
// v55 — TRANSPARENT BOXES: the four Grind-Hub cards (Today's Progress,
//        Consistency, Retention Health, Chapter Progress) drop the dark glass
//        fill + backdrop-filter and become true see-through boxes, with an
//        inherited ink shadow for legibility and a ~18% scrim only while the
//        World wallpaper is on. Card fill lives in styles.css (appended at EOF,
//        (1,3,1), so it beats the DESIGN SYSTEM v4 / forest / drag / iPad-diet
//        fills); styles-ipad.css gains comment notes about the superseded fill
//        — its backdrop-filter kill is still load-bearing. No new files.
// v57 — PRACTICE FLOW OVERHAUL: Practice stage stripped from 4 skins to strictly
//        2 warm skins (Roast dark coffee & Parchment light paper). Clock island and
//        thick bars replaced with a 2px ambient pace line; centered 720px focus column
//        scaled for 60cm desk viewing; multiply diagram blend on warm paper; saccadic
//        highlights for parameters; isolated question goal; hold-to-reveal flow gate.
// v56 — SEPIA THEME: 8th accent theme (aged paper · warm ink) with paper
//        surfaces in Midnight mode, plus a roast/parchment practice-stage
//        pair that follows data-theme in both moon states. theme.js,
//        styles.css, styles-practice-fullscreen.css + QA map changed in
// v63 — PRACTICE MATH ESCAPE: _pqDecorateText now escapes HTML characters
//        (<, &, >) inside math delimiters before wrapping them in param-highlight
//        spans, preventing browser tag parser corruption (e.g. $10<n\le 100$)
//        and unclosed nowrap overflow. app.js updated.
// v61 — HEMINGWAY BRIDGE & TUCK-IN RITUAL: bridge.js, bridge.css, tuckin.js,
//        tuckin.css join the shell precache. Zero-friction morning bridge with
//        single-tap resume and curiosity gap, plus 15-second evening Tuck-In
//        ritual with peak-end receipt, hold-to-seal ring, Isle sleep sync,
//        and overnight Dawn Capsule delivery.
// v64 — INTEGRATED PRACTICE LOCK-IN: the standalone Pomodoro "Focus Mode" tab,
//        floating sprint widget and focus-sound.js ambient soundscape are gone.
//        A mode-reactive Lock-In Ritual Chamber (#lockin-setup-modal) + earned
//        Museum Break HUD (#lockin-break-hud) now live inside Flow/Hardcore
//        practice, with escrow time accounting, silent expiry, an Arena Cleared
//        victory banner and a Contract Breach guard. index.html, pomodoro.js,
//        app.js, styles.css and styles-practice-fullscreen.css changed;
//        focus-sound.js removed from the shell.
// v66 — COMMAND DECK PASS: dashboard action deck compacted (bridge/tuck-in
//        banners + quick-action pills), hero progress digit set to mono,
//        horizon-plate white measurement lines dimmed 60%, WARM START bolt +
//        ELO tier glyphs replace emojis, Consistency streak chip, exam
//        countdown "Nd to exam" un-clip, Stoichiometry display fix.
//        app.js, bridge.js, glyphs.js, matrix.js, index.html,
//        observatory.css, atlas/atmos-i-horizon-{night,dusk}.svg changed.
// v67 — PERF PASS (behavior-identical): storage.js commit-path elisions
//        (clone-only-image-questions, no-image vault fast path, daily-ledger
//        write elision), app.js O(n²)→Map rewrites (yield index, quick launch,
//        chapters list) + switchTab drops its unconditional IDB reload,
//        matrix.js single-pass filter tallies + lazy history rows + id Map,
//        mock picker debounce + pool cache, sprout-isle hidden-panel/poll gates
//        + loop allocation hoisting + pause under the break overlay,
//        atmosphere observer narrowed + rAF coalescing, fx AudioContext lazy
//        for sound-off users, tracker conic ring → composited rotation, hidden
//        HUDs release their backdrop blurs via visibility.
// v76 — COGNITIVE-DENSITY GRADIENT: new styles-telemetry.css layer
//        (Domain Zone, Question Matrix reticle, solver Stage A/B, Tier 1).
// v77 — TELEMETRY POLISH: chapter-global QM resolved metrics under filters,
//        contained Stage A confidence ghost, full-height retention gauges with
//        a single dash segment, restored QM edit affordance, Delete All copy.
// v78 — Practice diagrams return to the original multiply blend + paper backing.
// v79 — Removed the morning mood prompt; capacity resets to neutral daily.
// v80 — SESSION RECAP: mario-recap.js/.css join the shell precache. Answered
//        practice questions become a side-scrolling pixel block run (green
//        correct, purple under target time, red wrong) before the stage closes.
// v81 — NATIVE RECAP PASS: translucent blurred veil, quieter compact run,
//        single live-count/summary pill, tap/Esc skip, 5s auto-fade, synchronous
//        trigger, sound engine removed. app.js/mario-recap.js/.css changed.
// v82 — RECAP ELO POPS + SKIPPED BLOCKS: per-block Elo delta pop (+N / −N / ±0),
//        grey skipped blocks + muted dud sound, net Elo & skipped count in summary pill.
// v83 — RECAP FINALE: all blocks smoothly merge into a Big Block (green/red/grey),
//        pop net Elo on hit, and transition to the Mario Castle + Princess Peach finale.
// v84 — RECAP CASTLE PAYOFFS & FLAG: neutral/all-skipped shrug-to-sleep idle with
//        floating pixel Z's, net-negative peeking Goomba + rooftop chimney dark smoke,
//        and outcome-reactive castle rooftop flag (green/red/grey/yellow on Big Block settle).
// v85 — MATRIX RECAP + PARCHMENT DEFAULT: the Vault SR drawer feeds the same
//        SessionRecap ledger and plays the Mario run on close (grey skips on ‹ / ›),
//        and both stages now open in Parchment with the moon toggling to Roast.
//        app.js/matrix.js changed.
// v86 - SIGNAL COLOURS: styles-signal.css joins the shell precache. Critical
//        analysis numbers, bars and chips glow semantic red/amber/green/cyan.
// v95 - SMB1 NES JINGLES: smb-jingles.js joins the shell precache for
//        mode-aware Mario recap win/lose fanfares.
// v96 - HARDCORE HIGHEST-ELO FALLBACK: when no qElo >= 1800 questions remain
//        in the chapter selection, Hardcore serves the highest-qElo remaining
//        eligible question until the bank is exhausted.
// v97 - HARDCORE RECAP FINALE: Hardcore wins feature the Big Castle + fireworks
//        finale; Hardcore losses replace the Goomba with Bowser firing a fire
//        shot across the courtyard to hit Mario. mario-recap.js/app.js changed.
// v98 - MODE RITUAL REDESIGN: Flow State & Hardcore authentic Observatory-native
//        ritual across Chapters deck, multi-chapter scope picker, lock-in chamber,
//        and clean question-list controls. styles-modes.css joins shell precache.
// v99 - MODE MINIMAL PASS: Flow/Hardcore chrome stripped to plain text + hairlines.
// v100 - FLOW INTENSITY SLIDER: standalone Hardcore folded into the 0–100
//        slider-resident dial (98+ = Hardcore). flow-slider.js /
//        slider-resident.js + slider-resident.css join shell precache.
// v101 - FLOW UNTOUCHED-ONLY: Flow/Hardcore offer only untouched questions
//        (solved/attempted never served, mode exits when pool drains).
// v102 - M11 SERVICE WORKER CACHE COMPLETENESS + DEAD CODE CLEANUP:
//        Added cortex.js, styles-dashboard.css, and styles-practice-fullscreen.css?v=10 to SHELL.
// v103 - Remove candlestick graph and Sprout Isle from Dashboard and precache.
// v104 - Practice modal single-rail layout & MCQ dock sync.
// v105 - Confidence calibration removed from normal practice modal (kept for Error Matrix / mocks).
// v106 - LOCK-IN SCOPE SWITCH & REFILL GATE: mid-run subject/chapter switching during/after break,
//        bounded 2:00 refill gate on pool exhaustion, per-subject segment & ELO accounting.
// v107 - SHADOW DUEL: opt-in Ghost Rival (Yesterday You, +100 Rival, AIR 5000/1000/500),
//        opt-in ELO/Shield stakes, post-solve split reveals, Sudden Death tie-breaker,
//        turning-point receipt, and Run-It-Back rematch. shadow-duel.js joins shell precache.
// v112 - PRACTICE SURGE BORDER FIX: remove vertical glowing box-shadow lines on
//        .pq-shell / .sr-practice-modal during Crit / Overheat surge; bump stylesheet
//        cache-buster to styles-practice-fullscreen.css?v=12.
// v120 - SPOTIFY CONNECT DECK: zero-backend PKCE OAuth, Connect playback,
//        playlists/library/queue/search, 4 quick-pins, Practice haze &
//        Void Drown Mode, plus iPadOS-safe Heartbeat Audio yield handoff.
// v121 - PRACTICE HAZE & CHROME FADE: album-art colour buff on attached
//        Practice/Vault diagrams + complete vanish fade on micro-pill.
// v122 - HOLD-GESTURE ANTI-SELECTION & IPAD REVEAL POLISH: suppress text
//        selection/callouts during hold-to-reveal gestures and declutter/fix
//        iPad answer reveal layout across Practice & Vault SR stages.
// v123 - 7-DAY PER-SUBJECT HEARTBEAT LEASH: strict one-way progressive
//        overload ratchet calibrating per-subject unit floors every 7 days.
// v124 - FIX IPAD HOLD-REVEAL ON SPOTIFY DECK CLOSE: use dedicated
//        pq:chrome-activity event instead of synthetic pointerdown, and guard
//        Practice & Vault SR hold listeners against untrusted/overlay pointers.
// v125 - SLIM PRACTICE & VAULT SR STAGES: move Practice telemetry into a
//        1-line top-center readout + compact 2-band post-reveal dock, and
//        rebuild Error Matrix SR modal onto shared v2 tokens and 1-row reflection.
// v126 - MINIMALIST SOLVE, CRIT & MISS FEEDBACK: synchronous CK_ENGINE.onSolve
//        (0ms crit/miss evaluation, 3-pip charge HUD, UNDER PACE / REDEEMED),
//        perimeter-only edge flashes, pitch-escalating streak audio, and
//        crisp damped wrong-answer tactile misfire.
// v127 - MINIMAL IPAD MISTAKE LOOP: keep MCQ options on paper with visual collision +
//        repeated-pick detection, numeric inline diff, 600ms audio vacuum + deeper thud,
//        kill random error Streak Shield, 1.2s Continue beat lock, silent auto-vault with
//        3 inline 44px touch reason words (Concept/Calc/Misread), quiet 4-question-later
//        Rematch engine with optional 2nd-miss hairline reminder, 600ms hold-option Sure,
//        and surface dissectionNote/lastWrongPick in Vault drawer. styles-practice-fullscreen.css?v=14.
// v128 - RESTORE 70/30 HEARTBEAT SPLIT ON PRACTICE MISSES: require both 1-tap reason
//        (Concept/Calc/Misread) and brief written note (>=8 chars) via always-available
//        inline hairline input on missed practice items to award 70% immediately (+30%
//        unlocked on Rematch pass or due Vault solve). styles-practice-fullscreen.css?v=15.
// v129 - HEARTBEAT 18h/13h ECONOMY, 00:00–08:00 SLEEP FREEZE & CIRCADIAN MULTIPLIER:
//        heartbeat.js updated with 8h sleep freeze, grandfathered 18h reservoir,
//        and x1.20 / x1.00 / x0.70 circadian yield; sw.js stops auto-reloading
//        active study sessions on update.
// v130 - PDF MULTI-PAGE AUTO-CROP & REVIEW EDIT CROPPER:
//        Vendored PDF.js legacy build (vendor/pdfjs/pdf.min.mjs + worker) for
//        Images-vs-PDF diagram ingestion, automatic multi-page PDF cropping,
//        and review-screen interactive crop-box adjustment on the original page.
// v131 - SIGN THE PACT CHAMBER OVERHAUL:
//        Two-column Observatory Instrument Folio layout for #lockin-setup-modal,
//        genuine Flow (starlight/brass) vs Hardcore (forge ember) reactive
//        atmosphere, hairline stepper bay, rival dossier strip, and zero-scroll fit.
// v132 - ATMOSPHERE DIMMING FIX & CELESTIAL CONSTELLATION ATLAS:
//        Fix atmosphere.js data-obs-focus stuck-on bug (hasAttribute vs !!""),
//        and replace Practice background moon plates with an intricate celestial
//        star constellation planisphere (atmos-i-horizon-night/dusk.svg).
// v133 - ASTROLABE GALAXY CHAPTER NAVIGATOR:
//        Add Hybrid Astrolabe Galaxy chapter navigator (Constellations by
//        Syllabus Unit + spring-morphed Urgency Orrery lens, 2.5D canvas,
//        collision-resolved labels, Flow flight-path selector, Galaxy/Ledger
//        toggle, and interruptible radial warp into questions).
// v134 - ASTROLABE GALAXY PERFORMANCE PASS:
//        Pre-baked offscreen nebula/dial/star sprites, batched canvas paths,
//        dirty-flagged diffed DOM label updates (zero idle mutations),
//        adaptive 30fps idle cadence, and removal of live HUD backdrop-filter.
// v135 - NEURAL FLOW AUDIO & GENERATIVE CHROMA WASH:
//        Remove Spotify Connect Deck & replace album haze with standalone
//        procedural painterly OKLCH light-plates (chroma-wash.js/css) for
//        Practice & Vault stages + Neural Flow v3 audio engine.
// v136 - IOS LONG-SESSION AUDIO HARDENING:
//        Explicit onended node disconnection (fixes 30m WebKit graph leak),
//        bounded AudioParam timelines, NaN-safe linear sidechain, 2s silent
//        WAV iOS session keepalive, and automatic stall/NaN self-heal watchdog.
// v137 - UNIFIED STUDIO SFX ENGINE & MARIO BLEND:
//        Replace all harsh/sawtooth/metallic UI, solve, mode, and timer SFX
//        with a unified Circle-of-Fifths + Velvet Hall studio palette in
//        heartbeat-audio.js, and blend Mario Recap/Coin via smooth bed ducking
//        without modifying any Mario sounds.
// v138 - GEM DUMP QELO PRESERVATION:
//        Fix app.js Gem dump ingestion so T5/T6/T7 qElo stamps (1800-2550) are
//        not crushed to 1800 by the chapter-ceiling clamp, preserving 1.35u/1.75u
//        Heartbeat unit weights.
// v139 - KLSR AIZAWA CINEMA OPTICS & TOUCH PHYSICS:
//        Upgrade heartbeat.js WebGL2 renderer with gossamer streamline skeleton,
//        subdivided curved laser ribbons, 9-tap tent bloom + anamorphic Xenon
//        lens streak, DoF bokeh, 3-subject harmonic bands, cryo sleep-freeze
//        aurora, volumetric core aura, singularity boot ignition, and iPad
//        orbital inertia + tap shockwave.
// v140 - ANALOG WARMTH & OVERTONE STRETCH:
//        Add zero-node per-note analog detune drift and subtle 2.0025x tine/
//        overtone stretch to heartbeat-audio.js pad & motif voices.
// v141 - LATEX SPACED-UNIT LINE-BREAK REPAIR:
//        Fix storage.js repairLatex() doubling `\ ` into `\\ ` globally
//        (which forced KaTeX `.newline` block breaks on spaced units like
//        `10^{-2}\ \text{dm}^3\ \text{mol}^{-1}\ \text{s}^{-1}`), heal
//        persisted/adopted rows on load & cloud sync, and guard inline KaTeX
//        renders in app.js / matrix.js while preserving matrix/cases `\\`.
// v142 - SUBTLE CHROMA WASH:
//        Soften Practice & Vault OKLCH chroma-wash harmonies, blob alphas, and
//        CSS saturation/opacities so background tints stay gentle and calm.
// v143 - EMBEDDED PFP & PERSONAL PLATES:
//        Add identity-media.js/css (inline pan/zoom cropper, Drive sync, 5
//        Personal Plates), VITALS biometric PFP ring, Shadow Duel ghost-you
//        portrait, Earned Rest personal plates, and pixel-room wall frame.
// v144 - MINIMAL GALAXY CHAPTER HEADER:
//        Hide duplicate ← VOID and Chapters heading in #practice-chapters-view,
//        align action controls onto the single top bar, and expand the
//        constellation canvas cleanly to match top/bottom viewport margins.
// v145 - 3D PROGRESS CHRONICLE & HOLD MICRO-DISINTEGRATION:
//        Press-and-hold on the home Heartbeat Aizawa diagram triggers subtle GPU
//        micro-disintegration & radial aperture parting into a 3D day-by-day
//        progress sculpture (Helix + Monolith skyline lenses, day inspector,
//        scrubber & chronological replay) via progress-chronicle.js/css.
// v146 - PRECISION OPTICAL DIAL BEZEL & UNIFIED 3-GESTURE HEARTBEAT:
//        Anchor the Heartbeat manifold inside a minimalist Leica-style optical
//        dial bezel, drop redundant top-bar Audio/Vibe pills, tap center dial
//        to toggle audio ON/OFF, and rotate with micro-detent ticks + magnetic
//        90-degree snaps to switch Focus Vibes directly on the manifold.
// v147 - UNIFIED CELESTIAL COMPASS-HEART CHRONOMETER:
//        Fuse the beating Aizawa heart concentrically inside a sculpted 360-deg
//        direction compass rose (dual-faceted N/W/S/E Vibe spearheads, engraved
//        azimuth graduations, WebGL2 sub-pixel optical rim glow, poised static
//        framing, and live 000-deg compass heading).
// v148 - STATIC CURLED COMPASS-BRAIN CHRONOMETER:
//        Compact the compass frame to a balanced footprint and curl the chaotic
//        Aizawa neural filaments toroidally onto the compass bezel itself with
//        a strictly static head-on camera and 1:1 in-plane Vibe dial rotation.
// v149 - VINE-WRAPPED COMPASS-BRAIN & CRISP CLINICAL SPECTRUM:
//        Replace uniform donut ring with 4 asymmetric climbing Aizawa neural
//        vines & curling tendril offshoots around the bare compass hoop, strip
//        blurry bezel fog/streaks, and preserve true clinical spectrum colours.
// v150 - LUSH 48-STRAND NEURAL VINE FILIGREE AROUND COMPASS:
//        Boost line density (3400 pts / 48 interwoven Aizawa streams with 6
//        asymmetric trunks, 12 sweeping outer & inner curling tendrils, 12
//        capillary rootlets, cross-vein filigree ribs, and 14 crisp runners).
// v151 - INWARD COMPLEX CORTICAL-MANDALA & RIM-VINE COMPASS:
//        Extend the rim-hugging Aizawa vines inward into 10 counter-sweeping
//        neural arches, a 3-fold + 5-fold interwoven cortical rose, and 6
//        brain-sulci spirals converging around the central optical reticle.
// v152 - INSIDE-THE-HEARTBEAT FULL-BACKDROP CHRONICLE IMMERSION:
//        On long-press into the 3D Progress Chronicle, dive forward through the
//        portal shell so all 3,600 living Heartbeat sparkles and subtle ambient
//        synapses spread evenly across the entire 3D background with zero ring edge.
// v153 - CALM UNSYNCED INTERIOR BACKDROP WITH FAINT ELECTROSTATIC CRACKLES:
//        Decouple the inside-Chronicle sparkle cosmos from the heartbeat pulse
//        and add faint asynchronous localized static micro-arcs here and there.
// v154 - PITCH-BLACK INTERIOR VOID & SHARP FAINT FORKED STATIC ARCS:
//        Drop interior nebula lift to true pitch black (leaving only particle
//        glow) and replace grainy static with sparse sharp energetic micro-arcs.
// v155 - RENAME CHAPTERS:
//        Add chapter rename support across Ledger, Galaxy inspector, and
//        Question List header with full state migration (questions, chapterTheta,
//        weights, mockFocus).
// v156 - COMPASS CENTER-CIRCLE PORTAL & SOLSTICE VOID CHAPTER NAVIGATOR:
//        Connect Home Void and Chapter Selection via a continuous compass
//        center-circle zoom portal over the live WebGL Void interior; re-skin
//        Constellations, Orrery, and Ledger into the Home Void aesthetic with
//        crisp luminous star-nodes, ultra-fine hairline orbits, slim floating
//        top bar + inline subject switcher, and obstacle-aware unit headers.
// v157 - PURE-BLACK NIGHT-SKY CHAPTER VIEW & BRIGHT ASTRONOMICAL STARS:
//        Reserve WebGL 3D particles & forked static sparks exclusively for
//        long-press 3D Chronicle; switch Chapter Selection to a pure #010103
//        sky with sparse faint static star pinpoints, very occasional faint
//        falling stars, and brighter sculptural multi-layered chapter stars.
// v158 - LUMINOUS BEATING COMPASS CENTER GLOW:
//        Upgrade the Home Void compass heart-eye glow to a 3-tier optical
//        radial core + systolic pulse halo locked to the compass radius so
//        each lub-dub heartbeat illuminates the center vividly without hazing
//        the outer bezel or interior Chronicle backdrop.
// v159 - REFINED RESTRAINED STAR LUMINANCE & FINER DIFFRACTION NEEDLES:
//        Dial back chapter star halo radius/alpha, thin starburst needles,
//        simplify orbital loops to a single crisp hairline ring, and soften
//        filaments/static pinpoints for calmer horological restraint.
// v160 - ACOUSTIC INSTRUMENTAL SOUND ENGINE & 26MB BLOAT REMOVAL:
//        Delete legacy unused assets/sounds/ (~26MB), add sound-instruments.js
//        (0KB physical modeling + 40ms body IRs) and <300KB CC0 real acoustic
//        micro-kit sprites in assets/audio/ for 4 chamber ensembles.
// v161 - TOP-CENTER SMB1 DIORAMA RECAP REMAKE:
//        Replace full-screen overlay with non-blocking top-center NES SMB1
//        diorama featuring time-of-day biomes (1-1 Day, Sunset Dusk, 3-1 Night,
//        1-4 Castle), Warp Pipe iris entrance, brick shatter, and Flagpole finale.
// v162 - 7M+ OVERNIGHT INCUBATION SKIP & HEARTBEAT ESCROW:
//        Active visible-tab timer gates a 40% Heartbeat advance (max 3/subj/day)
//        on >=7m "Too hard" skips with an 18h overnight cooldown, Day-2 fresh-eyes
//        resurfacing, and exact escrow deduction on solve or Vault dissection.
// v163 - BULLETPROOF ANTI-EXPLOIT ENGINE & +1.0H TRANSITION TOKEN:
//        Subject x Tier active-time gates (Chem speed-solve safe), 10m velocity
//        cap, MCQ spray lock, easy-tier daily budget, 7d content-hash dedupe,
//        dissection entropy + blitz-fail guard, manual Vault 12h maturation,
//        peeked-answer caps, zero-touch existing hours + 1.0h transition token.
// v164 - EXPECTED DEATH & CIRCADIAN WINDOW DISCLAIMER ENGINE:
//        Add real-time pace-based mortality projection (skipping 00:00-08:00
//        sleep freeze), time-of-day historical record counterfactuals, and hard
//        point-of-no-return disclaimers ("miss this window -> no amount of
//        questions can prevent data loss") to Void HUD, Vitals & tab title.
// v165 - VISUAL TRAJECTORY DIAGRAMS FOR EXPECTED DEATH & VITALS FORECAST:
//        Replace word-heavy HUD and Vitals disclaimer copy with inline SVG
//        fork/survival curves, circadian multiplier timeline ribbons, 3-subject
//        window progress gauges, and shared-scale EOD comparison bars.
// v166 - +5.0H UNIVERSAL BONUS TOKEN FOR ALL USERS:
//        Add one-time +5.0h reservoir bonus token claimable by all existing
//        and new users via Void banner and Vitals modal.
// v167 - 3:1 PERMADEATH MESOCYCLE (70% DELOAD) & FLOATING 8H SLEEP SEAL:
//        Add 28-day periodized mesocycle (21d Live Fire / 7d Deload at 70%
//        volume with permadeath suspended at 4.0h floor and Leash paused) plus
//        floating 8.0h manual Sleep Seal with anti-double-dip & auto-wake.
// v168 - DELOAD TIMER SUPPRESSION & SLEEP-END FULL-HEALTH RESUME:
//        Hide all Heartbeat/forecast/timer UI and Sleep button during Deload
//        Days 22-27; show light "resumes tomorrow at full health" note + re-show
//        Sleep Seal pill on Day 28; wait for night sleep freeze end on Day 29
//        before restarting timers at full 18.0h health.
// v169 - LAUNCH DELOAD WEEK ROLLOUT:
//        Start all fresh and existing users immediately on Day 1 of Deload Week
//        upon landing this update (one-time launch migration without wipes).
// v170 - RETIRE TOKEN CLAIM ACCESS:
//        Remove all UI and API access to claiming bonus/transition tokens
//        while preserving the reservoir hours already claimed by existing users.
const VERSION = 'jeemax-v170';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './heartbeat.css',
  './heartbeat.js',
  './heartbeat-audio.js',
  './sound-instruments.js',
  './assets/audio/kit-manifest.js',
  './progress-chronicle.css',
  './progress-chronicle.js',
  './identity-media.css',
  './identity-media.js',
  './chroma-wash.css',
  './chroma-wash.js',
  './chapter-galaxy.js',
  './styles-chapter-galaxy.css',
  './styles.css',
  './styles-daily.css',
  './styles-retention.css',
  './styles-chapters.css',
  './styles-ipad.css',
  './styles-signal.css',
  './directive.css',
  './bridge.css',
  './tuckin.css',
  './mario-recap.css',
  './app.js',
  './storage.js',
  './flow-slider.js',
  './slider-resident.js',
  './slider-resident.css',
  './directive.js',
  './bridge.js',
  './tuckin.js',
  './mario-recap.js',
  './smb-jingles.js',
  './memory.js',
  './chapter-weights.js',
  './mock.js',
  './report.js',
  './checkpoint.js',
  './fx.js',
  './observatory.css',
  './styles-telemetry.css',
  './styles-modes.css',
  './styles-dashboard.css',
  './styles-practice-fullscreen.css?v=15',
  './atmosphere.js',
  './glyphs.js',
  './matrix.js',
  './pomodoro.js',
  './shadow-duel.js',
  './metronome.js',
  './theme.js',
  './dashboard-clean.js',
  './forest-bg.js',
  './gallery-break.js',
  './cns-load.js',
  './deload.js',
  './lifeline.js',
  './nightguard.js',
  './cortex.js',
  './vendor/three/three.module.min.js',
  './vendor/pdfjs/pdf.min.mjs',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon-180.png',
  // CC0 acoustic micro-kit sprites (<300 KB total) replacing legacy 26 MB
  // unused soundscape beds so real felt piano, guitar, cello, harp, marimba,
  // and brushed foley work offline on first launch.
  './assets/audio/felt-piano.mp3',
  './assets/audio/nylon-guitar.mp3',
  './assets/audio/cello-bowed.mp3',
  './assets/audio/chamber-plucks.mp3',
  './assets/audio/foley-kit.mp3',
  // KaTeX engine + CSS + fonts — vendored locally so math rendering works
  // offline and never depends on a CDN being reachable.
  './vendor/katex/katex.min.js',
  './vendor/katex/katex.min.css',
  './vendor/katex/fonts/KaTeX_AMS-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Main-Bold.woff2',
  './vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2',
  './vendor/katex/fonts/KaTeX_Main-Italic.woff2',
  './vendor/katex/fonts/KaTeX_Main-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2',
  './vendor/katex/fonts/KaTeX_Math-Italic.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2',
  './vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Script-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size1-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size2-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size3-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Size4-Regular.woff2',
  './vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2'
];

// CDN assets fetched lazily at runtime (three.js, fonts) — never part of the
// install-critical shell. KaTeX is vendored locally and lives in SHELL above.
const CDN_SHELL = [];

const CDN_PREFIXES = [
  'https://cdn.jsdelivr.net',      // katex, fonts, three.js fallbacks
  'https://esm.sh',                // three.js primary
  'https://unpkg.com',             // three.js fallback
  'https://accounts.google.com/gsi/client'
];

self.addEventListener('install', (event) => {
  // ALL-SETTLED SHELL PRECACHE — a single 404 must never brick updates.
  // cache.addAll() rejects the WHOLE install when any shell asset fails to
  // fetch (a stale CDN, a not-yet-deployed file, a dropped font request). A
  // failed install means the previous SW version stays active forever, and
  // that stale worker keeps serving the OLD app.js against the NEW
  // index.html — the exact "Analysis tab is dead / new nav does nothing"
  // failure. With allSettled, every asset that CAN be cached is, activation
  // always proceeds, and the network-first HTML fetch + stale-while-
  // revalidate asset path cover anything that missed the cache.
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) =>
        Promise.allSettled([
          ...SHELL.map((u) => cache.add(u)),
          ...CDN_SHELL.map((u) => cache.add(u)),
        ])
      )
  );
});

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isCDN(url) {
  return CDN_PREFIXES.some((p) => url.startsWith(p));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never touch Drive / Gemini endpoints.
  if (
    url.origin === 'https://www.googleapis.com' ||
    url.origin === 'https://generativelanguage.googleapis.com'
  ) {
    return;
  }

  const isLocal = url.origin === self.location.origin;
  const isCdn = isCDN(req.url);
  if (!isLocal && !isCdn) return;

  // ── HTML navigations: network-first ────────────────────────────────────
  // Stale-while-revalidate for the SHELL HTML is what left devices running
  // OLD code after an update: the cached index.html (which references the old
  // app.js) is served first, indefinitely, and even a hard refresh never
  // bypasses a service worker. Serve the FRESH shell on every load and fall
  // back to the cached copy only when offline.
  if (isLocal && (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(
      fetch(req).then((res) => {
        // Only a healthy HTML shell may be returned AND cached. A 404/500 or
        // a captive-portal interception must never replace (or poison) the
        // cached copy — fall through to the good cached shell instead.
        const ct = res && res.headers ? (res.headers.get('content-type') || '') : '';
        if (!res || !res.ok || !ct.includes('text/html')) {
          throw new Error('bad-shell-response ' + (res ? res.status : 'network'));
        }
        if (!url.searchParams.has('code') && !url.searchParams.has('error')) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => { try { cache.put(req, copy); } catch (_) {} });
        }
        return res;
      }).catch(() =>
        caches.match(req, { ignoreSearch: true }).then((cached) => cached || caches.match('./'))
      )
    );
    return;
  }

  // Only cache same-origin http(s) + cross-origin CDN GETs (skip query-noise
  // for local files — index.html is served with ?v= hashing in some setups).
  // .html included so the manifest start_url (./index.html) is served from
  // cache offline; .woff2 for the vendored KaTeX fonts.
  if (isLocal && url.pathname.includes('.') && !/(\.m?js|\.css|\.png|\.webmanifest|\.ico|\.woff2?|\.html|\.mp3|\.wav|\.svg|\.json)$/.test(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: isLocal });
      const fetchPromise = fetch(req).then((res) => {
        if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
          try { cache.put(req, res.clone()); } catch (_) {}
        }
        return res;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
