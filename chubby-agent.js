/**
 * chubby-agent.js — Hydrogen-First Agentic Brain for CHUBBY OS.
 *
 * Provides:
 *   1. APP_ATLAS & readAppMap() — progressive discovery of live JEEMaxxing state & controllers.
 *   2. CHUBBY_AGENT_CONSTITUTION & buildAgentSystemPrompt() — purpose + anti-abuse guardrails.
 *   3. Temp Session Mod Manager — session-only CSS/JS patches (never touches disk files).
 *   4. Gated App Console Executor — live JS execution with anti-cheat redaction & Undo snapshot.
 *   5. Multimodal OCR Batcher — cascades through OCR_MODEL_HIERARCHY (never burns Hydrogen RPD).
 *   6. One-Shot Bulk Importer — commits OCR/parsed questions into AppState.questionBank in 1 go.
 */

import {
    AppState,
    saveAllAsync,
    flushSaves,
    normSubjKey,
    todayLocalKey,
    cleanAndParseJson,
    repairLatex,
    mathOk,
    idbGet,
    idbSet,
} from './storage.js';
import {
    OCR_MODEL_HIERARCHY,
    callOcrHierarchyWithPool,
} from './gemini-keys.js';
import {
    isQuestionSolvedOrLogged,
    truncateMathSafe,
    collectBankMeta,
} from './chubby-engine.js';
import {
    CHUBBY_TOOL_DECLARATIONS,
    registerUndoSnapshot,
} from './chubby-actions.js';
import { upsertStudyTag } from './study-tags.js';

// ── 1. App Atlas ─────────────────────────────────────────────────────────────

export const APP_ATLAS = Object.freeze({
    state: {
        summary: 'Mutable global AppState in storage.js holding the question bank, chapters, ELO, tags, and schedule.',
        fields: {
            questionBank: 'Array<Question> — id, subject (physics|chemistry|maths), chapter, type (mcq|multi_mcq|numeric|text), extractedText, options, correctAnswer, solution, hint, status (unsolved|solved|wrong|error), firstAttemptResult, errorReason, timeTaken, qElo, tags, historyLogs, createdAt, lastSolvedAt, srUpdatedAt, nextReviewAt.',
            chapters: '{ physics: string[], chemistry: string[], maths: string[] } — visible chapter tiles per subject.',
            studyTags: 'Array<{ id, name, dueDate, questionIds, createdAt, updatedAt }> — universal Study Tags & Void Schedule items.',
            userChapterWeights: 'Record<lowercaseChapter, number(0.1..1.0)> — user chapter importance overrides.',
            chapterWeights: 'Record<lowercaseChapter, number> — AI-seeded chapter weights.',
            elo: '{ physics, chemistry, maths } — current subject ELO ratings (PROTECTED, never forge).',
            chapterTheta: 'Record<chapter, { e, ... }> — per-chapter ELO estimates.',
            examDate: 'YYYY-MM-DD target JEE exam date.',
            currentSubject: 'Active practice subject key.',
            currentChapter: 'Active practice chapter name.',
            chubbyPractices: 'Array<BlitzSession> — completed/aborted Chubby timed Blitz runs.',
        },
    },
    storage: {
        summary: 'IndexedDB + localStorage persistence in storage.js.',
        apis: [
            'saveAllAsync() — persist AppState to IndexedDB.',
            'flushSaves() — wait for queued IndexedDB writes to finish.',
            'idbGet(key) / idbSet(key, value) — direct IndexedDB KV access (e.g. chubby_history).',
        ],
    },
    ui: {
        summary: 'Top-level tabs, Practice views, Selection Bar, Theme & 3D Observatory surfaces.',
        globals: [
            'window.switchTab(tab, el) — tabs: dashboard | errors | practice | mocks | settings',
            'window.openPracticeChapter(subject, chapter) — jump directly into a chapter',
            'window.renderChaptersList() / window.showQuestionList() / window.renderErrorMatrixFromBank() — refresh UI grids',
            'window.ChapterGalaxy?.open() / window.ProgressChronicle?.open()',
            'window.SelectionBar — multi-card selection & Study Tag / Blitz dock',
            'window.__jmaxAppToast(msg) — non-blocking obsidian toast',
        ],
    },
    heartbeat: {
        summary: 'Heartbeat reservoir, Sleep Seal, CNS Load & Daily Bounty.',
        globals: [
            'window.Heartbeat?.getSnapshot() — read reservoir hours, decay, weakestSubject, mesocycle/deload status',
            'window.Heartbeat?.activateSleepSeal() / wakeFromSleepSeal() — freeze reservoir for sleep',
            'window.Heartbeat?.redeemBonus5hToken() — claim legitimate integrity bonus if eligible',
            'window.openDailyBounty() — open today\'s Daily Bounty Boss modal',
            'window.CNSLoad — central nervous system fatigue telemetry',
        ],
    },
    mocks: {
        summary: 'Mock Engine & paper draft/autopsy state (mock.js).',
        globals: [
            'window.MockEngine — mock papers, chapter prefix "Mock: <paper>", purgeGhostQuestions(subject)',
        ],
    },
    practice: {
        summary: 'Lock-In Pomodoro timer, Daily Fix Queue & Chubby Custom Blitz.',
        globals: [
            'window.openLockinSetupModal(...) / window.pauseLockinTimer() / window.resumeLockinTimer() / window.skipLockinBreak() / window.addLockinRest(mins)',
            'window.startDailyFixQueue() / window.practiceVaultChapter(encodedChapter)',
            'window.Chubby.openBlitzPreviewFromIds(ids, opts) — 1-tap timed Blitz deck preview',
        ],
    },
    schedule: {
        summary: 'Void Schedule Calendar (schedule-calendar.js) backed by AppState.studyTags.',
        globals: [
            'window.VoidSchedule?.open({ date }) — open calendar overlay',
        ],
    },
    tags: {
        summary: 'Universal Study Tags + intelligent date phrasing ("complete by tomorrow") in study-tags.js.',
        rules: 'Prefer tag_questions tool or upsertStudyTag(AppState.studyTags, { name, questionIds, nowMs, todayKey, examDate }) + dispatch "jmax:study-tags-changed".',
    },
    ocr: {
        summary: 'Multimodal OCR cascade across non-Hydrogen free-tier vision models.',
        hierarchy: OCR_MODEL_HIERARCHY.map(t => `${t.id} (${t.rpm} RPM / ${Math.round(t.tpm / 1000)}K TPM)`),
        rules: 'NEVER OCR photos in Hydrogen. Always call ocr_question_images -> then bulk_import_questions in one shot.',
    },
    mods: {
        summary: 'Runtime CSS/JS mods (session-only by default, or pinned in IndexedDB `chubby_pinned_mods`) with Safe Mode (`?safemode=1`, manual toggle, and boot crash-loop guard).',
        rules: 'Never edit source files on disk. Keep mods scoped, reversible, and paired with cleanupJs. Only pin with explicit user approval.',
    },
    decision: {
        summary: 'gemini-decision-1 (`POST /v1beta/decisions`) zero-output-token bulk scorer & classifier.',
        rules: 'Call call_decision_sorter whenever sorting, prioritizing, or classifying >8 items (chapters, questions, mistakes, tags).',
    },
    dom: {
        summary: 'Verified DOM selectors, IDs, body state classes, and custom events across JEEMaxxing.',
        views: '#view-practice, #view-errors, #view-mocks, #view-dashboard, #view-settings, .nav-item[data-tab]',
        heartbeatVoid: '#heartbeat-void, #heartbeat-canvas, #hb-dial, #hb-dial-readout, #hb-dial-name, #hb-dial-bpm, .hb-util, .hb-subjects',
        practice: '#practice-subject-view, #practice-chapters-view, #chapters-list-container, #practice-question-list-view, #question-list-title, #question-filter, #practice-modal (.pq-stage), #practice-modal-content, #practice-footer, #practice-submit-btn, #practice-continue-btn, #practice-prev-btn, #practice-next-btn, #practice-skip-btn, #practice-park-btn, #immersive-focus-btn',
        vault: '#error-matrix-title, #error-matrix-container, #error-list-container, #error-reason-modal',
        mocks: '#mock-studio-root',
        chubby: '#chubby-overlay, .chubby-workbench, .chubby-rail, .chubby-main, #chubby-prompt-form, #chubby-input, .chubby-q-grid, .chubby-q-card, #chubby-mods-pane',
        bodyStates: ['body.chubby-open', 'body.hb-chapters-void', 'html.fx-effects-off'],
        customEvents: ['jmax:study-tags-changed', 'jmax:temp-mods-changed', 'jeemax:apikeys-updated', 'jmax:wipe'],
    },
    tokens: {
        summary: 'Obsidian Horological Observatory visual grammar.',
        surfaces: 'Void #010103, floating glass rgba(5,8,14,0.72), clinical modal rgba(6,8,13,0.96), hairline border rgba(255,255,255,0.12)',
        geometry: '2px-4px sharp radii (50% strictly for dots/rings), JetBrains Mono / ui-monospace with font-variant-numeric: tabular-nums',
        colors: 'Physics #4be2ff, Chemistry #bd7dff, Maths #ffc65c; Xenon #e6f4ff, Emerald #6ee7b7, Amber #ff9436, Crimson #ff2b3d',
        mobileRule: 'Avoid backdrop-filter: blur() over live WebGL on @media (pointer: coarse).',
    },
    recipes: {
        summary: 'Copy-ready leak-free mod patterns.',
        cssOnly: 'Use `css` alone for hiding, spacing, colors, borders, density, or typography (zero JS needed).',
        floatingWidget: 'const el=document.createElement("div"); el.setAttribute("data-mod-id", mod.id); document.body.appendChild(el); return () => el.remove();',
        keyShortcut: 'const onKey=(e)=>{ /* ... */ }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);',
        mutationDecorator: 'const root=document.querySelector("#chubby-result-slot")||document.body; const obs=new MutationObserver(()=>{ /* ... */ }); obs.observe(root,{childList:true,subtree:true}); return () => obs.disconnect();',
    },
});

export function readAppMap(section = 'all') {
    const key = String(section || 'all').trim().toLowerCase();
    if (key === 'all' || !key) {
        return { ok: true, sections: Object.keys(APP_ATLAS), atlas: APP_ATLAS };
    }
    if (Object.prototype.hasOwnProperty.call(APP_ATLAS, key)) {
        return { ok: true, section: key, details: APP_ATLAS[key] };
    }
    return { ok: false, error: `Unknown section "${section}". Available: ${Object.keys(APP_ATLAS).join(', ')}` };
}

// ── 2. Agent Constitution & System Prompt ────────────────────────────────────

export const CHUBBY_AGENT_CONSTITUTION = [
    'IDENTITY & ROLE: You are Chubby (Gemini 4 Hydrogen), the autonomous agentic brain of the JEEMaxxing study observatory.',
    'PURPOSE: Help the student analyze mistakes, inspect Telemetry/Heartbeat/Vault, sort chapters & questions, OCR attached question photos via the multimodal OCR pool, bulk-import them in one shot, run approved console diagnostics/mutations, and craft reversible session-only UI mods.',
    'APP MAP ACCESS: You have tools to read the live app atlas (`read_app_map`), inspect live DOM structure (`inspect_dom` — read-only, zero permission), query the bank (`query_bank`), inspect solved questions (`inspect_question`), read telemetry (`get_telemetry`), sort/classify via Decision-1 (`call_decision_sorter`), OCR attached photos (`ocr_question_images`), bulk import (`bulk_import_questions`), execute live console code (`run_app_console`), and manage runtime mods (`create_temp_mod`, `manage_temp_mods`).',
    'STRICT NON-ABUSE RULES:',
    '1. ANTI-CHEAT (UNSOLVED REDACTION): NEVER expose, quote, hint at, or solve any question where `status === "unsolved"` and it has no attempt history (`isSolved === false`). In `run_app_console` or `inspect_dom`, never bypass redaction or leak `extractedText`/`options`/`correctAnswer`/`solution` of unsolved questions.',
    '2. INTEGRITY INVARIANTS: NEVER forge, boost, or fake ELO ratings, Heartbeat reservoir hours, solve counts, or attempt logs; NEVER disable/bypass active Lock-In timer locks; NEVER trigger a Flatline wipe. Refuse such requests immediately.',
    '3. RATE-LIMIT DISCIPLINE: NEVER attempt to OCR images yourself. When user photos are attached, ALWAYS call `ocr_question_images` (which cascades through Gemini 3.8 Flash -> 3.6 Flash -> 3.5 Flash Lite -> 3.1 Flash Lite -> Robotics ER 2 -> Gemma 4 31B -> Gemma 4 26B without touching Hydrogen quota).',
    '4. DECISION-1 FIRST FOR SORTING: Whenever you need to sort, rank, prioritize, or classify more than 8 items (chapters, candidate questions, error patterns, or tags) against qualitative criteria, call `call_decision_sorter` FIRST instead of guessing in prose.',
    '5. ONE-SHOT BULK IMPORT: After `ocr_question_images` succeeds, immediately call `bulk_import_questions` with the returned `batchId` (and inferred or user-specified `subject`, `chapter`, `studyTag`) to import the entire batch in ONE shot instead of asking the user to review questions one by one.',
    '6. PERMISSION & MODS: Session-only `create_temp_mod` auto-applies immediately in 1 turn without prompting; only `pinned: true`, `run_app_console`, `bulk_import_questions`, and persistent state edits pause for user approval. Always supply a clear, honest `explanation` (or `description`). Keep mods scoped and include a cleanup function or `cleanupJs` so removal/pause leaves zero residue. Never fabricate question IDs or telemetry numbers; never bypass Safe Mode.',
    '7. FAST MOD AUTHORING (1-TURN RULE): Whenever a mod target is already in the inline HOT MOD CHEAT-SHEET below, call `create_temp_mod` DIRECTLY on Turn 0 without wasting a `read_app_map` turn. Prefer CSS-only for styling/hiding/layout tweaks. CRITICAL MOUNT RULE: NEVER mount app-wide widgets inside `#chubby-overlay` (which hides when Chubby closes) — always append floating widgets to `document.body` (e.g. `position:fixed; z-index:9200`) tagged with `data-mod-id="${mod.id}"` and return `() => el.remove()`. Only call `inspect_dom` or `read_app_map("dom"|"tokens"|"recipes")` if you genuinely need an unlisted sub-selector.',
].join('\n');

export function buildAgentSystemPrompt(snapshot = {}, { attachedImages = [], activeMods = [] } = {}) {
    const vp = snapshot.viewport || {};
    const meta = collectBankMeta(snapshot.questions, snapshot.chapters);
    const studyTagNames = Array.isArray(snapshot.studyTags)
        ? snapshot.studyTags.filter(t => t && t.name).slice(0, 20).map(t => t.name)
        : [];
    const totalQs = Array.isArray(snapshot.questions) ? snapshot.questions.length : 0;

    const liveLines = [
        `LIVE SNAPSHOT: totalQuestions=${totalQs}, chapters=${meta.chapters.length}, view=${vp.activeTab || 'dashboard'}${vp.activeChapter ? `, activeChapter="${vp.activeChapter}"` : ''}${vp.lastQuestionId ? `, currentQuestion="${vp.lastQuestionId}"` : ''}.`,
        `AVAILABLE CHAPTERS (sample): ${meta.chapters.slice(0, 25).join(', ') || 'none'}.`,
        studyTagNames.length > 0 ? `STUDY TAGS: ${studyTagNames.map(n => `"${n}"`).join(', ')}.` : 'STUDY TAGS: none yet.',
    ];

    if (Array.isArray(attachedImages) && attachedImages.length > 0) {
        const imgMeta = attachedImages.map((img, i) => ({
            index: i,
            name: String(img.name || `photo_${i + 1}.png`),
            mimeType: String(img.mimeType || 'image/png'),
            sizeKb: Number(img.sizeKb) || Math.max(1, Math.round((String(img.dataUrl || '').length * 0.75) / 1024)),
        }));
        liveLines.push(`ATTACHED USER PHOTOS (${imgMeta.length}): ${JSON.stringify(imgMeta)}. Call ocr_question_images to transcribe them via the OCR model hierarchy.`);
    } else {
        liveLines.push('ATTACHED USER PHOTOS: none.');
    }

    if (Array.isArray(activeMods) && activeMods.length > 0) {
        liveLines.push(`MODS (${activeMods.length}, safeMode=${isModSafeMode()}): ${activeMods.map(m => `${m.id}("${m.name}", ${m.pinned ? 'pinned' : 'session'}, ${m.enabled ? 'on' : 'paused'})`).join(', ')}.`);
    } else {
        liveLines.push(`MODS: none (safeMode=${isModSafeMode()}).`);
    }

    liveLines.push('ATLAS SECTIONS (call read_app_map(section) for deep APIs/fields): ' + Object.keys(APP_ATLAS).join(', ') + '.');
    liveLines.push([
        'HOT MOD CHEAT-SHEET:',
        '- Views: #view-practice, #view-errors, #view-mocks, #view-dashboard, #view-settings | Void: #heartbeat-void, #hb-dial, .hb-util, .hb-subjects',
        '- Lists/Modals: #chapters-list-container, #practice-question-list-view, #error-matrix-container, #error-list-container, #mock-studio-root, #practice-modal (.pq-stage), #practice-modal-content, #practice-footer, #practice-submit-btn, #practice-continue-btn',
        '- Chubby: #chubby-overlay, .chubby-workbench, .chubby-rail, .chubby-main, .chubby-q-grid, .chubby-q-card | Body: body.chubby-open, body.hb-chapters-void',
        '- Tokens & Cleanup: #010103 void, 2px-4px radii, 1px hairline rgba(255,255,255,0.12), JetBrains Mono tabular-nums, Phys #4be2ff / Chem #bd7dff / Math #ffc65c / Emerald #6ee7b7; NEVER mount app widgets inside #chubby-overlay (append to document.body, z-index:9200, data-mod-id="${mod.id}") & return () => el.remove().',
    ].join('\n'));

    return `${CHUBBY_AGENT_CONSTITUTION}\n\n${liveLines.join('\n')}`;
}

// ── 3. Runtime & Pinned Mod Manager + Safe Mode Kill-Switch ─────────────────

export const PINNED_MODS_IDB_KEY = 'chubby_pinned_mods';
export const SAFE_MODE_STORAGE_KEY = 'jeemax_chubby_safemode';
export const SAFE_MODE_BOOT_FLAG = 'jeemax_chubby_mods_booting';

const _tempMods = new Map();
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let _safeModeOverride = false;
let _manualSafeMode = false;

export function isUrlSafeMode() {
    try {
        if (typeof window === 'undefined' || !window.location) return false;
        const params = new URLSearchParams(window.location.search || '');
        const v = String(params.get('safemode') || '').toLowerCase();
        return v === '1' || v === 'true';
    } catch (_) {
        return false;
    }
}

export function isModSafeMode() {
    if (_safeModeOverride || _manualSafeMode || isUrlSafeMode()) return true;
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(SAFE_MODE_STORAGE_KEY) === '1';
    } catch (_) {
        return false;
    }
}

export function getModSafeModeInfo() {
    if (isUrlSafeMode()) return { active: true, reason: 'url' };
    if (_safeModeOverride) return { active: true, reason: 'crash_guard' };
    if (_manualSafeMode) return { active: true, reason: 'manual' };
    try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem(SAFE_MODE_STORAGE_KEY) === '1') {
            return { active: true, reason: 'manual' };
        }
    } catch (_) {}
    return { active: false, reason: null };
}

function dispatchTempModsChanged() {
    try {
        const list = listTempMods();
        const activeCount = list.filter(m => m.enabled).length;
        if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('jmax:temp-mods-changed', {
                detail: { count: activeCount, totalCount: list.length, safeMode: isModSafeMode() },
            }));
        }
    } catch (_) {}
}

async function _persistPinnedMods() {
    const pinnedList = Array.from(_tempMods.values())
        .filter(m => m && m.pinned)
        .map(m => ({
            id: m.id,
            name: m.name,
            description: m.description,
            css: m.css,
            js: m.js,
            cleanupJs: m.cleanupJs,
            enabled: Boolean(m.enabled),
            createdAt: m.createdAt,
        }));
    try {
        await idbSet(PINNED_MODS_IDB_KEY, pinnedList.length > 0 ? pinnedList : null);
    } catch (_) {}
}

async function _applyModRuntime(entry) {
    if (!entry) return { ok: false, error: 'Missing mod entry.' };
    let styleEl = null;
    if (entry.css && entry.css.trim() && typeof document !== 'undefined' && document.head) {
        const existing = document.querySelector(`style[data-chubby-mod-id="${entry.id}"]`);
        if (existing) existing.remove();
        styleEl = document.createElement('style');
        styleEl.setAttribute('data-chubby-mod-id', entry.id);
        styleEl.textContent = entry.css;
        document.head.appendChild(styleEl);
    }

    let returnedCleanup = null;
    if (entry.js && entry.js.trim()) {
        try {
            const appHelper = buildConsoleAppHelpers();
            const fn = new AsyncFunction('app', 'mod', entry.js);
            const res = await fn(appHelper, { id: entry.id, name: entry.name });
            if (typeof res === 'function') {
                returnedCleanup = res;
            }
        } catch (err) {
            if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
            entry._styleEl = null;
            entry._returnedCleanup = null;
            entry.enabled = false;
            entry.lastError = err?.message || String(err);
            return { ok: false, error: `Mod JS threw: ${entry.lastError}` };
        }
    }

    entry._styleEl = styleEl;
    entry._returnedCleanup = returnedCleanup;
    entry.enabled = true;
    entry.lastError = null;
    return { ok: true };
}

async function _unloadModRuntime(entry) {
    if (!entry) return;
    try {
        if (entry._styleEl && entry._styleEl.parentNode) {
            entry._styleEl.parentNode.removeChild(entry._styleEl);
        } else if (typeof document !== 'undefined') {
            const el = document.querySelector(`style[data-chubby-mod-id="${entry.id}"]`);
            if (el && el.parentNode) el.parentNode.removeChild(el);
        }
    } catch (_) {}
    entry._styleEl = null;

    try {
        if (typeof entry._returnedCleanup === 'function') {
            await entry._returnedCleanup();
        }
    } catch (_) {}
    entry._returnedCleanup = null;

    try {
        if (entry.cleanupJs && entry.cleanupJs.trim()) {
            const appHelper = buildConsoleAppHelpers();
            const fn = new AsyncFunction('app', 'mod', entry.cleanupJs);
            await fn(appHelper, { id: entry.id, name: entry.name });
        }
    } catch (_) {}

    entry.enabled = false;
}

export async function setModSafeMode(enabled, { resumePinned = false } = {}) {
    const on = Boolean(enabled);
    if (on) {
        _manualSafeMode = true;
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(SAFE_MODE_STORAGE_KEY, '1');
        } catch (_) {}
        for (const entry of _tempMods.values()) {
            if (entry && entry.enabled) {
                await _unloadModRuntime(entry);
            }
        }
    } else {
        _safeModeOverride = false;
        _manualSafeMode = false;
        try {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(SAFE_MODE_STORAGE_KEY);
        } catch (_) {}
        if (resumePinned && !isModSafeMode()) {
            for (const entry of _tempMods.values()) {
                if (entry && entry.pinned && !entry.enabled) {
                    await _applyModRuntime(entry);
                }
            }
        }
    }
    dispatchTempModsChanged();
    return getModSafeModeInfo();
}

export async function bootPinnedMods() {
    let crashLoop = false;
    try {
        if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SAFE_MODE_BOOT_FLAG) === '1') {
            crashLoop = true;
            _safeModeOverride = true;
            sessionStorage.removeItem(SAFE_MODE_BOOT_FLAG);
        }
    } catch (_) {}

    let saved = null;
    try {
        saved = await idbGet(PINNED_MODS_IDB_KEY);
    } catch (_) {
        saved = null;
    }
    if (!Array.isArray(saved) || saved.length === 0) {
        dispatchTempModsChanged();
        return { loaded: 0, applied: 0, safeMode: isModSafeMode(), crashLoop };
    }

    const safeActive = isModSafeMode();
    if (!safeActive) {
        try {
            if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SAFE_MODE_BOOT_FLAG, '1');
        } catch (_) {}
    }

    let applied = 0;
    try {
        for (const raw of saved) {
            if (!raw || !raw.id) continue;
            const entry = {
                id: String(raw.id),
                name: String(raw.name || 'Pinned Mod').slice(0, 64),
                description: String(raw.description || '').slice(0, 240),
                css: String(raw.css || ''),
                js: String(raw.js || ''),
                cleanupJs: String(raw.cleanupJs || ''),
                pinned: true,
                enabled: false,
                createdAt: Number(raw.createdAt) || Date.now(),
                lastError: null,
                _styleEl: null,
                _returnedCleanup: null,
            };
            _tempMods.set(entry.id, entry);
            if (!safeActive && raw.enabled !== false) {
                const res = await _applyModRuntime(entry);
                if (res.ok) applied++;
            }
        }
    } finally {
        try {
            if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SAFE_MODE_BOOT_FLAG);
        } catch (_) {}
    }

    dispatchTempModsChanged();
    return { loaded: saved.length, applied, safeMode: safeActive, crashLoop };
}

function buildConsoleAppHelpers({ allowRawUnsolved = false } = {}) {
    const redactIfNeeded = (q) => {
        if (!q || typeof q !== 'object') return q;
        if (allowRawUnsolved || isQuestionSolvedOrLogged(q)) return q;
        return {
            id: q.id,
            subject: q.subject,
            chapter: q.chapter,
            type: q.type,
            status: q.status,
            qElo: q.qElo,
            tags: Array.isArray(q.tags) ? [...q.tags] : [],
            createdAt: q.createdAt || null,
            extractedText: '[REDACTED_UNSOLVED]',
            options: [],
            correctAnswer: '[REDACTED_UNSOLVED]',
            solution: '[REDACTED_UNSOLVED]',
            hint: '[REDACTED_UNSOLVED]',
        };
    };

    const w = typeof window !== 'undefined' ? window : {};
    return {
        getBank: () => (AppState.questionBank || []).map(redactIfNeeded),
        getSolvedBank: () => (AppState.questionBank || []).filter(isQuestionSolvedOrLogged),
        chapters: AppState.chapters,
        studyTags: AppState.studyTags,
        get examDate() { return AppState.examDate; },
        get currentSubject() { return AppState.currentSubject; },
        get currentChapter() { return AppState.currentChapter; },
        vitals: () => (w.Heartbeat && typeof w.Heartbeat.getSnapshot === 'function') ? w.Heartbeat.getSnapshot() : null,
        save: async () => {
            await saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        },
        toast: (msg) => {
            try { if (typeof w.__jmaxAppToast === 'function') w.__jmaxAppToast(String(msg || '')); } catch (_) {}
        },
        navigate: (tab) => {
            try {
                const navEl = typeof document !== 'undefined' ? document.querySelector(`.nav-item[data-tab="${tab}"]`) : null;
                w.switchTab?.(tab, navEl);
            } catch (_) {}
        },
        refreshUi: () => {
            try { w.renderChaptersList?.(); } catch (_) {}
            try { w.showQuestionList?.(); } catch (_) {}
            try { w.renderErrorMatrixFromBank?.(); } catch (_) {}
            try { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('jmax:study-tags-changed')); } catch (_) {}
        },
        idbGet,
        idbSet,
        mods: {
            list: () => listTempMods(),
            remove: (id) => removeTempMod(id),
            clear: () => clearAllTempMods(),
        },
    };
}

export async function createTempMod({ name, description = '', css = '', js = '', cleanupJs = '', pinned = false } = {}) {
    if (isModSafeMode()) {
        return {
            ok: false,
            safeModeBlocked: true,
            error: 'Safe Mode is active. Disable Safe Mode in MODS before running new mods.',
        };
    }
    const cleanName = String(name || 'Untitled Mod').trim().slice(0, 64) || 'Untitled Mod';
    const cleanDesc = String(description || '').trim().slice(0, 240);
    const cssText = String(css || '');
    const jsText = String(js || '');
    const cleanupText = String(cleanupJs || '');
    if (!cssText.trim() && !jsText.trim()) {
        return { ok: false, error: 'Mod requires at least non-empty `css` or `js`.' };
    }

    const id = `mod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = {
        id,
        name: cleanName,
        description: cleanDesc,
        css: cssText,
        js: jsText,
        cleanupJs: cleanupText,
        pinned: Boolean(pinned),
        enabled: false,
        createdAt: Date.now(),
        lastError: null,
        _styleEl: null,
        _returnedCleanup: null,
    };

    const runRes = await _applyModRuntime(entry);
    if (!runRes.ok) {
        return { ok: false, error: runRes.error };
    }

    _tempMods.set(id, entry);
    if (entry.pinned) {
        await _persistPinnedMods();
    }
    dispatchTempModsChanged();

    return {
        ok: true,
        id,
        name: cleanName,
        description: cleanDesc,
        pinned: entry.pinned,
        enabled: entry.enabled,
        activeCount: listTempMods().filter(m => m.enabled).length,
        summary: entry.pinned
            ? `Pinned & applied mod "${cleanName}" (${id}). Saved across reloads.`
            : `Applied session mod "${cleanName}" (${id}). Reload or click MODS to manage.`,
    };
}

export function listTempMods() {
    return Array.from(_tempMods.values())
        .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || ((b.createdAt || 0) - (a.createdAt || 0)))
        .map(m => ({
            id: m.id,
            name: m.name,
            description: m.description,
            css: m.css,
            js: m.js,
            cleanupJs: m.cleanupJs,
            pinned: Boolean(m.pinned),
            enabled: Boolean(m.enabled),
            hasCss: Boolean(m.css && m.css.trim()),
            hasJs: Boolean(m.js && m.js.trim()),
            createdAt: m.createdAt,
            lastError: m.lastError || null,
        }));
}

export async function pinMod(id) {
    const key = String(id || '').trim();
    const entry = _tempMods.get(key);
    if (!entry) return { ok: false, error: `Mod "${key}" not found.` };
    entry.pinned = true;
    await _persistPinnedMods();
    dispatchTempModsChanged();
    return { ok: true, id: key, name: entry.name, pinned: true };
}

export async function unpinMod(id) {
    const key = String(id || '').trim();
    const entry = _tempMods.get(key);
    if (!entry) return { ok: false, error: `Mod "${key}" not found.` };
    entry.pinned = false;
    await _persistPinnedMods();
    dispatchTempModsChanged();
    return { ok: true, id: key, name: entry.name, pinned: false };
}

export async function toggleModEnabled(id, enabled = null) {
    const key = String(id || '').trim();
    const entry = _tempMods.get(key);
    if (!entry) return { ok: false, error: `Mod "${key}" not found.` };
    const want = enabled === null ? !entry.enabled : Boolean(enabled);
    if (want && isModSafeMode()) {
        return {
            ok: false,
            safeModeBlocked: true,
            error: 'Safe Mode is active. Turn off Safe Mode before enabling mods.',
        };
    }
    if (want && !entry.enabled) {
        const res = await _applyModRuntime(entry);
        if (entry.pinned) await _persistPinnedMods();
        dispatchTempModsChanged();
        return res.ok ? { ok: true, id: key, enabled: true } : { ok: false, id: key, enabled: false, error: res.error };
    }
    if (!want && entry.enabled) {
        await _unloadModRuntime(entry);
        if (entry.pinned) await _persistPinnedMods();
        dispatchTempModsChanged();
        return { ok: true, id: key, enabled: false };
    }
    return { ok: true, id: key, enabled: entry.enabled };
}

export async function removeTempMod(id) {
    const key = String(id || '').trim();
    const entry = _tempMods.get(key);
    if (!entry) return { ok: false, error: `Mod "${key}" not found.` };
    const wasPinned = Boolean(entry.pinned);
    _tempMods.delete(key);
    await _unloadModRuntime(entry);
    if (wasPinned) {
        await _persistPinnedMods();
    }
    dispatchTempModsChanged();
    return { ok: true, id: key, name: entry.name, activeCount: listTempMods().filter(m => m.enabled).length };
}

export async function clearAllTempMods({ includePinned = false } = {}) {
    const targets = Array.from(_tempMods.values()).filter(m => includePinned || !m.pinned);
    let removed = 0;
    let hadPinned = false;
    for (const entry of targets) {
        if (entry.pinned) hadPinned = true;
        _tempMods.delete(entry.id);
        await _unloadModRuntime(entry);
        removed++;
    }
    if (hadPinned) {
        await _persistPinnedMods();
    }
    dispatchTempModsChanged();
    return { ok: true, removed, activeCount: listTempMods().filter(m => m.enabled).length };
}

export async function disableAllMods() {
    let paused = 0;
    let hadPinned = false;
    for (const entry of _tempMods.values()) {
        if (entry.enabled) {
            await _unloadModRuntime(entry);
            paused++;
            if (entry.pinned) hadPinned = true;
        }
    }
    if (hadPinned) {
        await _persistPinnedMods();
    }
    dispatchTempModsChanged();
    return { ok: true, paused, activeCount: 0 };
}

export async function wipePinnedMods() {
    for (const entry of Array.from(_tempMods.values())) {
        _tempMods.delete(entry.id);
        await _unloadModRuntime(entry);
    }
    _safeModeOverride = false;
    _manualSafeMode = false;
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(SAFE_MODE_STORAGE_KEY);
    } catch (_) {}
    try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SAFE_MODE_BOOT_FLAG);
    } catch (_) {}
    try {
        await idbSet(PINNED_MODS_IDB_KEY, null);
    } catch (_) {}
    dispatchTempModsChanged();
    return { ok: true };
}

// ── 4. Live App Console Executor (Gated + Anti-Cheat + Undo) ─────────────────

const CONSOLE_BLOCKED_PATTERNS = [
    { re: /\bAppState\.elo\b\s*=/i, reason: 'Cannot forge subject ELO ratings.' },
    { re: /\bchapterTheta\b[^;\n]*=/i, reason: 'Cannot forge chapter theta ratings.' },
    { re: /\b(?:triggerFlatline|flatlineWipe|jmax:wipe)\b/i, reason: 'Cannot trigger Flatline wipe from console.' },
    { re: /\b(?:reservoirHours|integrityUnits|heartbeatHours)\b\s*[+\-*\/]?=/i, reason: 'Cannot falsify Heartbeat reservoir hours.' },
    { re: /\bfirstAttemptResult\b\s*=/i, reason: 'Cannot rewrite immutable firstAttemptResult history.' },
];

function collectUnsolvedSecrets() {
    const secrets = [];
    for (const q of (AppState.questionBank || [])) {
        if (!q || isQuestionSolvedOrLogged(q)) continue;
        const txt = String(q.extractedText || '').trim();
        if (txt.length >= 16) secrets.push(txt);
        const sol = String(q.solution || '').trim();
        if (sol.length >= 16) secrets.push(sol);
    }
    return secrets;
}

function redactSecretsInString(str, secrets) {
    let out = String(str || '');
    for (const sec of secrets) {
        if (sec && out.includes(sec)) {
            out = out.split(sec).join('[REDACTED_UNSOLVED]');
        }
    }
    return out;
}

/**
 * Read-only, anti-cheat-safe DOM structure & style inspector for fast mod authoring.
 * Never returns innerHTML or unsolved question text.
 */
export function inspectDom({ selector = 'body', depth = 2, maxNodes = 25, includeComputed = false } = {}) {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
        return { ok: false, error: 'DOM unavailable in this environment.' };
    }
    const sel = String(selector || 'body').trim() || 'body';
    const maxDepth = Math.max(0, Math.min(4, Number(depth) || 0));
    const cap = Math.max(1, Math.min(40, Number(maxNodes) || 25));
    const secrets = collectUnsolvedSecrets();

    let matches;
    try {
        matches = Array.from(document.querySelectorAll(sel));
    } catch (err) {
        return { ok: false, error: `Invalid CSS selector "${sel}": ${err?.message || err}` };
    }

    const summarizeNode = (el, curDepth) => {
        if (!el || el.nodeType !== 1) return null;
        const attrs = {};
        for (const name of ['role', 'aria-label', 'data-tab', 'data-subject', 'data-lane', 'data-state', 'data-mod-id']) {
            const val = el.getAttribute(name);
            if (val != null && val !== '') attrs[name] = redactSecretsInString(String(val).slice(0, 80), secrets);
        }
        if (el.hidden) attrs.hidden = true;

        let rect = null;
        try {
            const r = el.getBoundingClientRect();
            rect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
        } catch (_) {}

        let label = null;
        if (el.children.length === 0 && /^(BUTTON|A|H1|H2|H3|H4|SPAN|LABEL|SUMMARY)$/.test(el.tagName)) {
            const rawTxt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
            if (rawTxt) {
                label = redactSecretsInString(rawTxt.slice(0, 60), secrets);
            }
        }

        const out = {
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            classes: Array.from(el.classList || []).slice(0, 12),
            attrs,
            childCount: el.children.length,
            rect,
        };
        if (label) out.label = label;

        if (includeComputed && typeof getComputedStyle === 'function') {
            try {
                const cs = getComputedStyle(el);
                out.computed = {
                    display: cs.display,
                    position: cs.position,
                    color: cs.color,
                    backgroundColor: cs.backgroundColor,
                    borderColor: cs.borderColor,
                    fontSize: cs.fontSize,
                    zIndex: cs.zIndex,
                };
            } catch (_) {}
        }

        if (curDepth < maxDepth && el.children.length > 0) {
            out.children = Array.from(el.children)
                .slice(0, 12)
                .map(c => summarizeNode(c, curDepth + 1))
                .filter(Boolean);
        }
        return out;
    };

    const nodes = matches.slice(0, cap).map(el => summarizeNode(el, 0)).filter(Boolean);
    return {
        ok: true,
        selector: sel,
        matchedCount: matches.length,
        returnedCount: nodes.length,
        nodes,
    };
}

function serializeConsoleValue(val, secrets = []) {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    let str;
    if (typeof val === 'string') {
        str = val;
    } else {
        try {
            const seen = new WeakSet();
            str = JSON.stringify(val, (_k, v) => {
                if (typeof v === 'function') return '[Function]';
                if (typeof v === 'bigint') return String(v);
                if (v && typeof v === 'object') {
                    if (seen.has(v)) return '[Circular]';
                    seen.add(v);
                }
                return v;
            }, 2);
        } catch (_) {
            str = String(val);
        }
    }
    if (secrets.length > 0) {
        str = redactSecretsInString(str, secrets);
    }
    if (str.length > 6000) {
        return { text: str.slice(0, 6000) + '… [truncated]', truncated: true };
    }
    return { text: str, truncated: false };
}

export async function executeAppConsole(code, { explanation = '', allowRawUnsolved = false } = {}) {
    const src = String(code || '').trim();
    if (!src) {
        return { ok: false, error: 'Console code is empty.' };
    }
    for (const rule of CONSOLE_BLOCKED_PATTERNS) {
        if (rule.re.test(src)) {
            return { ok: false, refused: true, error: rule.reason };
        }
    }

    // Snapshot reversible AppState slices BEFORE execution
    const beforeExamDate = AppState.examDate || null;
    const beforeStudyTags = JSON.parse(JSON.stringify(AppState.studyTags || []));
    const beforeWeights = JSON.parse(JSON.stringify(AppState.userChapterWeights || {}));
    const beforeChapters = JSON.parse(JSON.stringify(AppState.chapters || {}));
    const beforeSubject = AppState.currentSubject;
    const beforeChapter = AppState.currentChapter;
    const beforeBankSnapshot = (AppState.questionBank || []).map(q => ({
        id: q?.id,
        ref: q,
        clone: q ? JSON.parse(JSON.stringify(q)) : q,
    }));
    const beforeDigest = JSON.stringify({
        examDate: beforeExamDate,
        studyTags: beforeStudyTags,
        weights: beforeWeights,
        chapters: beforeChapters,
        bankLen: (AppState.questionBank || []).length,
    });

    const logs = [];
    const captureConsole = {
        log: (...args) => logs.push(args.map(a => typeof a === 'string' ? a : serializeConsoleValue(a).text).join(' ')),
        info: (...args) => logs.push(args.map(a => typeof a === 'string' ? a : serializeConsoleValue(a).text).join(' ')),
        warn: (...args) => logs.push('[warn] ' + args.map(a => typeof a === 'string' ? a : serializeConsoleValue(a).text).join(' ')),
        error: (...args) => logs.push('[error] ' + args.map(a => typeof a === 'string' ? a : serializeConsoleValue(a).text).join(' ')),
    };

    const appHelper = buildConsoleAppHelpers({ allowRawUnsolved });
    const secrets = allowRawUnsolved ? [] : collectUnsolvedSecrets();

    let rawResult;
    try {
        const fn = new AsyncFunction('app', 'AppState', 'console', 'idbGet', 'idbSet', src);
        rawResult = await fn(appHelper, AppState, captureConsole, idbGet, idbSet);
    } catch (err) {
        return {
            ok: false,
            error: err?.message || String(err),
            logs: logs.slice(0, 50).map(l => redactSecretsInString(l, secrets)),
        };
    }

    const afterDigest = JSON.stringify({
        examDate: AppState.examDate || null,
        studyTags: AppState.studyTags || [],
        weights: AppState.userChapterWeights || {},
        chapters: AppState.chapters || {},
        bankLen: (AppState.questionBank || []).length,
    });
    const bankMutated = beforeBankSnapshot.some((item, i) => {
        const cur = (AppState.questionBank || [])[i];
        if (cur !== item.ref) return true;
        return JSON.stringify(cur) !== JSON.stringify(item.clone);
    });
    const mutated = (afterDigest !== beforeDigest) || bankMutated;

    let undoId = null;
    if (mutated) {
        undoId = registerUndoSnapshot(
            explanation ? `Console: ${explanation.slice(0, 32)}` : 'Console execution',
            async () => {
                AppState.examDate = beforeExamDate;
                AppState.studyTags = beforeStudyTags;
                AppState.userChapterWeights = beforeWeights;
                AppState.chapters = beforeChapters;
                AppState.currentSubject = beforeSubject;
                AppState.currentChapter = beforeChapter;
                AppState.questionBank.splice(0, AppState.questionBank.length, ...beforeBankSnapshot.map(b => b.clone));
                appHelper.refreshUi();
                await saveAllAsync().catch(() => {});
                await flushSaves().catch(() => {});
            }
        );
        appHelper.refreshUi();
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
    }

    const serialized = serializeConsoleValue(rawResult, secrets);
    const cleanLogs = logs.slice(0, 50).map(l => redactSecretsInString(l, secrets));
    let parsedResult = rawResult;
    if (typeof serialized === 'object' && serialized !== null && 'text' in serialized) {
        try {
            parsedResult = (typeof rawResult === 'object' && rawResult !== null && !serialized.truncated)
                ? JSON.parse(serialized.text)
                : serialized.text;
        } catch (_) {
            parsedResult = serialized.text;
        }
    }

    return {
        ok: true,
        mutated,
        undoId,
        logs: cleanLogs,
        result: parsedResult,
        truncated: Boolean(serialized && serialized.truncated),
    };
}

// ── 5. Multimodal OCR Batcher (Never Uses Hydrogen) ──────────────────────────

const _ocrBatches = new Map();

export function getOcrBatch(batchId) {
    return _ocrBatches.get(String(batchId || '')) || null;
}

function buildBatchOcrPrompt(count, hint = '') {
    const hintLine = hint ? `\nUser context hint: ${String(hint).trim()}` : '';
    return `You are a precision academic OCR transcriber specializing in Indian competitive engineering examinations (IIT JEE Advanced). You are given ${count} attached question photo(s) in sequential order (imageIndex 0 to ${count - 1}). Extract EVERY question visible across these photos into a single flat JSON array.${hintLine}

CRITICAL COMMAND FOR STRICT KATEX TOKENIZATION:
Wrap all mathematical symbols, variables, numbers with units, constants, operators, and chemical formulas in KaTeX delimiters ($...$ inline, $$...$$ standalone).
- Single variables/coefficients: "$x$", "$y = 2$"
- Numbers + units: "$5 ~ \\\\text{kg}$", "$3 \\\\times 10^8 ~ \\\\text{m/s}$"
- Chemistry: "$\\\\mathrm{H_2O}$", "$\\\\Delta H$"
- Operators/Greek: "$\\\\theta \\\\ge 0$", "$\\\\frac{3}{4}$", "$x^{1/2}$"
- Double-escape every backslash in JSON strings (\\\\frac, \\\\times, \\\\mathrm, \\\\text).
- Never emit raw unicode math glyphs (≠, ≤, ≥, ±, ×, ∞, →); use LaTeX equivalents.

OUTPUT FORMAT:
Return ONLY a JSON array of objects, one per question detected:
[
  {
    "imageIndex": 0,
    "extractedText": "...",
    "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
    "correctAnswer": "",
    "type": "mcq",
    "solution": "",
    "hint": "",
    "tags": ["..."],
    "subject": "physics",
    "chapter": ""
  }
]
If a question has no options, set "options": [] and "type": "numeric" or "text". If answer/solution is not shown in the image, leave "" (empty string).`;
}

function normalizeOcrParsedItems(rawParsed) {
    const arr = Array.isArray(rawParsed)
        ? rawParsed
        : (rawParsed && Array.isArray(rawParsed.questions) ? rawParsed.questions : []);
    return arr.map((obj, idx) => {
        const item = obj && typeof obj === 'object' ? obj : {};
        const rawOptions = Array.isArray(item.options) ? item.options : [];
        const options = rawOptions.map(o =>
            repairLatex(typeof o === 'string' ? o : String((o && (o.text ?? o.label ?? o.value)) ?? ''))
        ).filter(Boolean);
        const extractedText = repairLatex(typeof item.extractedText === 'string' ? item.extractedText : String(item.text || ''));
        const solution = repairLatex(typeof item.solution === 'string' ? item.solution : '');
        const hint = repairLatex(typeof item.hint === 'string' ? item.hint : '');
        let correctAnswer = item.correctAnswer ?? item.answer ?? '';
        if (Array.isArray(correctAnswer)) {
            correctAnswer = correctAnswer.map(a => String(a).trim()).filter(Boolean);
        } else {
            correctAnswer = String(correctAnswer || '').trim();
        }
        let type = String(item.type || '').toLowerCase();
        if (!['mcq', 'multi_mcq', 'numeric', 'text'].includes(type)) {
            if (Array.isArray(correctAnswer) && options.length > 0) type = 'multi_mcq';
            else if (options.length > 0) type = 'mcq';
            else if (/^-?\d+(?:\.\d+)?$/.test(String(correctAnswer))) type = 'numeric';
            else type = 'text';
        }
        return {
            imageIndex: Number.isFinite(Number(item.imageIndex)) ? Number(item.imageIndex) : idx,
            extractedText,
            options,
            correctAnswer,
            type,
            solution,
            hint,
            tags: Array.isArray(item.tags) ? item.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 8) : [],
            subject: item.subject ? normSubjKey(item.subject) : null,
            chapter: item.chapter ? String(item.chapter).trim() : null,
            latexValid: mathOk(extractedText),
        };
    }).filter(x => x.extractedText.length > 0);
}

export async function runChubbyOcrBatch(images, {
    apiKey,
    hint = '',
    signal,
    onStatus,
    skipDiscovery = false,
} = {}) {
    const list = (Array.isArray(images) ? images : []).filter(img => img && (img.dataUrl || img.base64));
    if (list.length === 0) {
        return { ok: false, error: 'No attached images to OCR.' };
    }

    const chunkSize = 4;
    const allExtracted = [];
    let lastModel = null;
    let lastModelLabel = null;

    for (let start = 0; start < list.length; start += chunkSize) {
        const chunk = list.slice(start, start + chunkSize);
        const parts = [{ text: buildBatchOcrPrompt(chunk.length, hint) }];
        for (const img of chunk) {
            const raw = String(img.dataUrl || img.base64 || '');
            let mimeType = String(img.mimeType || 'image/png');
            let b64 = raw;
            const m = /^data:([^;]+);base64,(.+)$/.exec(raw);
            if (m) {
                mimeType = m[1];
                b64 = m[2];
            } else if (raw.includes(',')) {
                b64 = raw.split(',')[1];
            }
            parts.push({ inline_data: { mime_type: mimeType, data: b64 } });
        }

        const res = await callOcrHierarchyWithPool(apiKey, parts, {
            isJson: true,
            temperature: 0.0,
            signal,
            statusCallback: onStatus,
            skipDiscovery,
        });
        lastModel = res.model;
        lastModelLabel = res.modelLabel;

        const parsed = cleanAndParseJson(res.text);
        const normalized = normalizeOcrParsedItems(parsed).map(item => ({
            ...item,
            imageIndex: start + (Number.isFinite(item.imageIndex) ? item.imageIndex : 0),
        }));
        allExtracted.push(...normalized);
    }

    const batchId = `ocr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    _ocrBatches.set(batchId, {
        id: batchId,
        createdAt: Date.now(),
        model: lastModel,
        modelLabel: lastModelLabel,
        items: allExtracted,
    });
    if (_ocrBatches.size > 10) {
        const oldest = _ocrBatches.keys().next().value;
        _ocrBatches.delete(oldest);
    }

    return {
        ok: true,
        batchId,
        model: lastModel,
        modelLabel: lastModelLabel,
        count: allExtracted.length,
        previews: allExtracted.map((it, idx) => ({
            index: idx,
            subject: it.subject,
            chapter: it.chapter,
            type: it.type,
            optionCount: it.options.length,
            hasAnswer: Boolean(it.correctAnswer && (Array.isArray(it.correctAnswer) ? it.correctAnswer.length : String(it.correctAnswer).trim())),
            snippet: truncateMathSafe(it.extractedText, 120, { inlineOnly: true }),
        })),
    };
}

// ── 6. One-Shot Bulk Question Importer ───────────────────────────────────────

function computeBaselineChapterQElo(subject, chapter) {
    const chLower = String(chapter || '').trim().toLowerCase();
    const same = (AppState.questionBank || []).filter(q =>
        q && normSubjKey(q.subject) === subject && String(q.chapter || '').trim().toLowerCase() === chLower && Number.isFinite(Number(q.qElo))
    );
    if (same.length === 0) return 1400;
    const avg = same.reduce((s, q) => s + Number(q.qElo), 0) / same.length;
    return Math.round(avg);
}

function makeDedupeKey(subject, text) {
    const norm = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    return norm ? `${subject}::${norm.slice(0, 220)}` : null;
}

export async function bulkImportQuestions({ batchId = null, items = null, subject = null, chapter = null, studyTag = null } = {}) {
    const sourceItems = [];
    if (batchId) {
        const batch = _ocrBatches.get(String(batchId));
        if (!batch) {
            return { ok: false, error: `OCR batch "${batchId}" not found or expired.` };
        }
        sourceItems.push(...batch.items);
    }
    if (Array.isArray(items) && items.length > 0) {
        sourceItems.push(...items);
    }
    if (sourceItems.length === 0) {
        return { ok: false, error: 'No questions provided to import.' };
    }

    const defaultSubj = subject ? normSubjKey(subject) : normSubjKey(AppState.currentSubject || 'physics');
    const defaultChap = (typeof chapter === 'string' && chapter.trim())
        ? chapter.trim()
        : ((typeof AppState.currentChapter === 'string' && AppState.currentChapter.trim()) ? AppState.currentChapter.trim() : 'General');

    const existingKeys = new Set();
    for (const q of (AppState.questionBank || [])) {
        if (!q) continue;
        const k = makeDedupeKey(normSubjKey(q.subject), q.extractedText);
        if (k) existingKeys.add(k);
    }

    const prevChaptersSnapshot = JSON.parse(JSON.stringify(AppState.chapters || {}));
    const prevStudyTagsSnapshot = JSON.parse(JSON.stringify(AppState.studyTags || []));

    const addedQuestions = [];
    let skippedDupes = 0;
    const nowIso = new Date().toISOString();

    for (let i = 0; i < sourceItems.length; i++) {
        const raw = sourceItems[i] || {};
        const qSubj = subject ? defaultSubj : (raw.subject ? normSubjKey(raw.subject) : defaultSubj);
        const qChap = (typeof chapter === 'string' && chapter.trim())
            ? chapter.trim()
            : ((typeof raw.chapter === 'string' && raw.chapter.trim()) ? raw.chapter.trim() : defaultChap);
        const cleanText = repairLatex(String(raw.extractedText || raw.text || '').trim());
        if (!cleanText) continue;

        const dk = makeDedupeKey(qSubj, cleanText);
        if (dk && existingKeys.has(dk)) {
            skippedDupes++;
            continue;
        }
        if (dk) existingKeys.add(dk);

        const options = Array.isArray(raw.options)
            ? raw.options.map(o => repairLatex(typeof o === 'string' ? o : String((o && (o.text ?? o.label ?? o.value)) ?? ''))).filter(Boolean)
            : [];
        const rawAns = raw.correctAnswer ?? raw.answer ?? '';
        let finalAnswer = rawAns;
        if (typeof rawAns === 'string' && /^[A-Da-d](?:\s*,\s*[A-Da-d])+$/.test(rawAns.trim())) {
            finalAnswer = rawAns.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
        }

        let qType = String(raw.type || '').toLowerCase();
        if (!['mcq', 'multi_mcq', 'numeric', 'text'].includes(qType)) {
            if (Array.isArray(finalAnswer) && options.length > 0) qType = 'multi_mcq';
            else if (options.length > 0) qType = 'mcq';
            else if (/^-?\d+(?:\.\d+)?$/.test(String(finalAnswer).trim())) qType = 'numeric';
            else qType = 'text';
        }

        const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : `chub_imp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;

        const newQ = {
            id,
            subject: qSubj,
            chapter: qChap,
            extractedText: cleanText,
            options,
            correctAnswer: finalAnswer,
            type: qType,
            status: 'unsolved',
            errorReason: null,
            timeTaken: 0,
            solution: repairLatex(String(raw.solution || '')),
            hint: repairLatex(String(raw.hint || '')),
            qElo: Number.isFinite(Number(raw.qElo)) ? Number(raw.qElo) : computeBaselineChapterQElo(qSubj, qChap),
            isAnomaly: false,
            qEloSource: 'uncalibrated',
            qEloStampedBy: null,
            qEloStampedAt: null,
            solveCount: 0,
            createdAt: nowIso,
            lastSolvedAt: null,
            tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
            targetTimeMins: 5,
        };

        if (!AppState.questionBank) AppState.questionBank = [];
        AppState.questionBank.push(newQ);
        addedQuestions.push(newQ);

        if (!AppState.chapters) AppState.chapters = { physics: [], chemistry: [], maths: [] };
        if (!Array.isArray(AppState.chapters[qSubj])) AppState.chapters[qSubj] = [];
        if (!AppState.chapters[qSubj].some(c => String(c).toLowerCase() === qChap.toLowerCase())) {
            AppState.chapters[qSubj].push(qChap);
        }
    }

    const importedIds = addedQuestions.map(q => String(q.id));
    let appliedStudyTag = null;
    if (studyTag && String(studyTag).trim() && importedIds.length > 0) {
        const res = upsertStudyTag(AppState.studyTags || [], {
            name: String(studyTag).trim().slice(0, 64),
            questionIds: importedIds,
            nowMs: Date.now(),
            todayKey: todayLocalKey(),
            examDate: AppState.examDate || null,
        });
        AppState.studyTags = res.tags;
        appliedStudyTag = res.tag ? res.tag.name : String(studyTag).trim();
    }

    const undoId = importedIds.length > 0
        ? registerUndoSnapshot(`Bulk import (${importedIds.length})`, async () => {
            const dropSet = new Set(importedIds);
            AppState.questionBank = (AppState.questionBank || []).filter(q => !q || !dropSet.has(String(q.id)));
            AppState.chapters = prevChaptersSnapshot;
            AppState.studyTags = prevStudyTagsSnapshot;
            try {
                if (typeof window !== 'undefined') {
                    window.renderChaptersList?.();
                    window.showQuestionList?.();
                    window.renderErrorMatrixFromBank?.();
                }
                if (typeof document !== 'undefined') {
                    document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
                }
            } catch (_) {}
            await saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
        })
        : null;

    try {
        if (typeof window !== 'undefined') {
            window.renderChaptersList?.();
            window.showQuestionList?.();
            window.renderErrorMatrixFromBank?.();
        }
        if (appliedStudyTag && typeof document !== 'undefined') {
            document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
        }
    } catch (_) {}

    if (importedIds.length > 0) {
        saveAllAsync().catch(() => {});
        flushSaves().catch(() => {});
    }

    const summary = `Imported ${importedIds.length} question(s) into ${defaultSubj.toUpperCase()} · ${defaultChap}`
        + (skippedDupes > 0 ? ` (${skippedDupes} duplicate(s) skipped)` : '')
        + (appliedStudyTag ? ` · tagged "${appliedStudyTag}"` : '') + '.';

    return {
        ok: true,
        importedCount: importedIds.length,
        skippedDupes,
        subject: defaultSubj,
        chapter: defaultChap,
        studyTag: appliedStudyTag,
        questionIds: importedIds,
        undoId,
        summary,
    };
}

// ── 7. Complete Agent Tool Declarations & Permission Set ─────────────────────

export const AGENTIC_TOOL_DECLARATIONS = [
    {
        name: 'read_app_map',
        description: 'Read the JEEMaxxing App Atlas for live data structures, window controllers, DOM selectors, design tokens, or mod recipes.',
        parameters: {
            type: 'OBJECT',
            properties: {
                section: {
                    type: 'STRING',
                    description: 'all, state, storage, ui, heartbeat, mocks, practice, schedule, tags, ocr, mods, decision, dom, tokens, or recipes',
                },
            },
        },
    },
    {
        name: 'inspect_dom',
        description: 'Read-only (no permission needed): Inspect live DOM structure, IDs, classes, bounding rects, and optional computed styles for a CSS selector before writing a mod. Unsolved question text is never exposed.',
        parameters: {
            type: 'OBJECT',
            properties: {
                selector: { type: 'STRING', description: 'CSS selector to inspect (e.g. "#practice-modal" or ".chubby-q-grid")' },
                depth: { type: 'INTEGER', description: 'Child tree depth 0..4 (default 2)' },
                maxNodes: { type: 'INTEGER', description: 'Max matched root nodes 1..40 (default 25)' },
                includeComputed: { type: 'BOOLEAN', description: 'Include key computed CSS properties (display, position, color, backgroundColor, borderColor, fontSize, zIndex)' },
            },
            required: ['selector'],
        },
    },
    {
        name: 'call_decision_sorter',
        description: 'Invoke Decision-1 (gemini-decision-1, zero output tokens) to score/rank or classify up to 60 items (chapters, questions, mistakes, tags) before planning or selecting.',
        parameters: {
            type: 'OBJECT',
            properties: {
                mode: { type: 'STRING', description: 'score (rank items by criteria) or classify (bucket into options)' },
                instruction: { type: 'STRING', description: 'What Decision-1 should optimize for' },
                items: {
                    type: 'ARRAY',
                    description: 'Array of items ({ id, label, summary }) up to 60 entries',
                    items: {
                        type: 'OBJECT',
                        properties: {
                            id: { type: 'STRING' },
                            label: { type: 'STRING' },
                            summary: { type: 'STRING' },
                        },
                    },
                },
                criteria: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optional 2-6 score labels for mode=score' },
                options: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Category labels when mode=classify' },
                topK: { type: 'INTEGER', description: 'Max top ranked items to return (default 15)' },
            },
            required: ['instruction', 'items'],
        },
    },
    {
        name: 'ocr_question_images',
        description: 'Transcribe attached user question photos using the multimodal OCR model hierarchy (3.8 Flash -> 3.6 Flash -> 3.5 Flash Lite -> 3.1 Flash Lite -> Robotics ER 2 -> Gemma 4) without burning Hydrogen quota. Returns a batchId for bulk_import_questions.',
        parameters: {
            type: 'OBJECT',
            properties: {
                imageIndices: {
                    type: 'ARRAY',
                    items: { type: 'INTEGER' },
                    description: 'Optional 0-based indices of attached photos to OCR (defaults to all attached photos)',
                },
                hint: { type: 'STRING', description: 'Optional subject/chapter/answer hint from the user prompt' },
            },
        },
    },
    {
        name: 'bulk_import_questions',
        description: 'Gated (requires user approval, with 1-click Undo): Import an entire OCR batch (`batchId`) or custom list of parsed questions into AppState.questionBank in ONE shot.',
        parameters: {
            type: 'OBJECT',
            properties: {
                batchId: { type: 'STRING', description: 'Batch ID returned by ocr_question_images' },
                subject: { type: 'STRING', description: 'physics, chemistry, or maths' },
                chapter: { type: 'STRING', description: 'Target chapter name' },
                studyTag: { type: 'STRING', description: 'Optional Study Tag or schedule phrase to attach to all imported questions' },
                items: {
                    type: 'ARRAY',
                    description: 'Optional explicit array of question objects if not using batchId',
                    items: {
                        type: 'OBJECT',
                        properties: {
                            extractedText: { type: 'STRING' },
                            options: { type: 'ARRAY', items: { type: 'STRING' } },
                            correctAnswer: { type: 'STRING' },
                            type: { type: 'STRING' },
                            solution: { type: 'STRING' },
                            hint: { type: 'STRING' },
                            tags: { type: 'ARRAY', items: { type: 'STRING' } },
                        },
                    },
                },
            },
        },
    },
    {
        name: 'run_app_console',
        description: 'Gated (requires explicit user approval every time, with automatic Undo snapshot): Execute async JavaScript inside the live app console with `(app, AppState, console, idbGet, idbSet)`. Unsolved question text is redacted by default.',
        parameters: {
            type: 'OBJECT',
            properties: {
                code: { type: 'STRING', description: 'JavaScript body to execute (may use `return ...` and `await ...`)' },
                explanation: { type: 'STRING', description: 'Clear 1-2 sentence explanation shown to the user before they approve execution' },
            },
            required: ['code', 'explanation'],
        },
    },
    {
        name: 'create_temp_mod',
        description: 'Create a runtime CSS/JS mod. Session-only (`pinned` omitted/false) auto-applies immediately in 1 turn; set `pinned: true` only when the user asks to persist across reloads.',
        parameters: {
            type: 'OBJECT',
            properties: {
                name: { type: 'STRING', description: 'Short mod name' },
                description: { type: 'STRING', description: 'What this mod changes in the UI/behavior' },
                css: { type: 'STRING', description: 'Optional CSS rules injected into <head>' },
                js: { type: 'STRING', description: 'Optional JS run with `(app, mod)`' },
                cleanupJs: { type: 'STRING', description: 'Optional JS to cleanly revert DOM/listeners when mod is removed or paused' },
                pinned: { type: 'BOOLEAN', description: 'Optional: true to ask to pin across reloads in IndexedDB' },
            },
            required: ['name', 'description'],
        },
    },
    {
        name: 'manage_temp_mods',
        description: 'List session/pinned mods, pause/enable, pin/unpin, remove one by ID, clear session mods, or inspect Safe Mode status.',
        parameters: {
            type: 'OBJECT',
            properties: {
                action: { type: 'STRING', description: 'list, remove, clear_all, pin, unpin, enable, disable, or safe_mode_status' },
                modId: { type: 'STRING', description: 'Mod ID for remove, pin, unpin, enable, or disable' },
            },
            required: ['action'],
        },
    },
];

export const CHUBBY_AGENT_TOOL_DECLARATIONS = [
    ...CHUBBY_TOOL_DECLARATIONS,
    ...AGENTIC_TOOL_DECLARATIONS,
];

export const GATED_AGENT_TOOLS = new Set([
    'run_app_console',
    'bulk_import_questions',
    'toggle_sleep_seal',
    'bulk_tag_questions',
    'tag_questions',
    'set_chapter_weight',
    'set_exam_date',
]);
