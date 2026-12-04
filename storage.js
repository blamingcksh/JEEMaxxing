/**
 * storage.js — Data persistence, IndexedDB, cloud sync, and shared mutable state.
 *
 * Cross-module imports (resolved when other modules are extracted):
 *   - lockTargetsOnly  → from settings.js (or ui.js)
 *   - updateUI         → from ui.js
 *   - updateStudyTimeHeader → from ui.js
 *   - renderErrorMatrixFromBank → from ui.js
 *
 * These are imported lazily via getUiCallbacks() so the module can be
 * unit-tested without the full DOM graph present.
 */

// ── Memory Kernel v2 + Cognitive Cortex v3 + Chapter-Weights resolver —
// canonical pure implementations (zero DOM deps, Node-testable).
import { backfillMemoryFields } from './memory.js';
import { migrateCortexFields } from './cortex.js';
import {
    resolveChapterWeight as _resolveCW,
    DEFAULT_CHAPTER_WEIGHT as _DEFAULT_CHAPTER_W,
} from './chapter-weights.js';
import {
    FLOW_SLIDER_DEFAULT,
    clampFlowValue,
    modeForValue as flowModeForValue,
} from './flow-slider.js';

// ---------------------------------------------------------------------------
//  Lazy UI-callback bridge — set from app.js during bootstrap
// ---------------------------------------------------------------------------
let _uiCallbacks = {};

/** Called once by app.js to inject UI functions that storage depends on. */
export function registerUiCallbacks(callbacks) {
    _uiCallbacks = callbacks;
}

function _ui(fnName, ...args) {
    if (typeof _uiCallbacks[fnName] === 'function') return _uiCallbacks[fnName](...args);
}

// ── Multi-tab write reconciliation ──────────────────────────────────────────
// Two tabs each hold their own AppState copy; last-commit-wins used to make
// one tab's solves silently vanish (audit item [11]). When a save commits we
// broadcast a lightweight ping on a BroadcastChannel; every OTHER open tab
// merges the monotonic daily counters upward and pulls in any question ids
// this tab created (tombstone-aware, mirroring the cloud merge). The tabId
// stamp filters our own echo (BroadcastChannel also delivers to the poster),
// so there is no ping-pong and no time-cooldown that could drop a real update.
const TAB_SYNC_CHANNEL = 'jmax-tab-sync';
let _tabChannel = null;
// Per-tab identity stamped on every broadcast so we can drop our own echo
// (BroadcastChannel delivers to the posting context too) without relying on
// a time-based cooldown that could also swallow a real update from a sibling.
const _tabId = (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

function _broadcastTabSaved() {
    try {
        if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
        if (!_tabChannel) _tabChannel = new BroadcastChannel(TAB_SYNC_CHANNEL);
        _tabChannel.postMessage({
            type: 'jmax-saved',
            tabId: _tabId,
            at: Date.now(),
            solved: { physics: solved.physics, chemistry: solved.chemistry, maths: solved.maths },
            studySecs: { physics: studySecs.physics, chemistry: studySecs.chemistry, maths: studySecs.maths },
        });
    } catch (_) { /* BroadcastChannel unavailable (private mode / old WebKit) — no reconciliation, as before */ }
}

function _listenTabSync() {
    try {
        if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
        const ch = new BroadcastChannel(TAB_SYNC_CHANNEL);
        ch.onmessage = async (e) => {
            const msg = e && e.data;
            if (!msg || msg.type !== 'jmax-saved') return;
            // Never process our own echo — the data is already in our state.
            if (msg.tabId === _tabId) return;
            // A sibling committed — its bank write may carry per-question
            // updates we don't have. _doSaveAll adopts them before its own
            // full-bank rewrite so an idle tab can never clobber a sibling.
            _foreignCommitPending = true;
            // Tell app.js's switchTab a remote commit landed: its reload-on-
            // tab-switch is gated on this counter (no sibling save → the
            // in-memory state is already authoritative, skip the full IDB read).
            try { window.__jmaxRemoteSavedSeq = (window.__jmaxRemoteSavedSeq || 0) + 1; } catch (_) {}
            try {
                // Daily counters are monotonic within a day — merge upward.
                let changed = false;
                for (const k of ['physics', 'chemistry', 'maths']) {
                    const v = Number(msg.solved && msg.solved[k]) || 0;
                    if (v > (Number(solved[k]) || 0)) { solved[k] = v; changed = true; }
                    const s = Number(msg.studySecs && msg.studySecs[k]) || 0;
                    if (s > (Number(studySecs[k]) || 0)) { studySecs[k] = s; changed = true; }
                }
                // Pull in question ids the other tab created (image-less copies,
                // exactly like the cloud merge; lazy-loaders rehydrate images).
                const remote = await idbGet('jeemax_question_bank').catch(() => null);
                if (Array.isArray(remote) && remote.length) {
                    await _getTombstones();
                    const localIds = new Set(AppState.questionBank.map(q => String(q.id)));
                    for (const q of remote) {
                        if (!q || q.id === undefined || q.id === null) continue;
                        if (_isTombstoned(q.id)) continue;
                        if (!localIds.has(String(q.id))) {
                            AppState.questionBank.push(q);
                            localIds.add(String(q.id));
                            changed = true;
                        }
                    }
                    // New ids arrived from a sibling tab — matrix.js's cortex
                    // cache now holds profiles for a smaller bank.
                    _invalidateMatrixCtx();
                }
                if (changed) {
                    _ui('updateUI');
                    _ui('updateStudyTimeHeader');
                    _ui('renderErrorMatrixFromBank');
                }
            } catch (_) { /* a bad message must never crash the receiving tab */ }
        };
    } catch (_) { /* ignore */ }
}
_listenTabSync();

/**
 * Tell matrix.js its cortex ctx cache is stale.
 *
 * `AppState.questionBank` is mutated from three modules (matrix.js, this one,
 * app.js) but the cache key is a module-private rev counter that only
 * matrix.js's own paths bump. Without this hop, a chapter import, a
 * chapter-question delete, a duplicate purge, or a merge left the vault
 * sorting on pre-mutation profiles and lapse events.
 *
 * Dispatched as a DOM event rather than an import: matrix.js imports this
 * module at top level, so the reverse edge puts `AppState` in TDZ while
 * matrix.js's body runs.
 */
export function _invalidateMatrixCtx() {
    try { document.dispatchEvent(new CustomEvent('error-matrix:bank-mutated')); } catch (_) {}
}

// ── Multi-tab question-bank guard (audit residual of item [11]) ─────────────
/**
 * The canonical cross-device question-bank merge. Both cloud-pull entry points
 * (`executeUnifiedSync` and `loadStateFromCloud`) MUST route through this.
 * An earlier fix patched only `loadStateFromCloud`, leaving the other running
 * the original status-only merge — so the manual Sync button (and the poll)
 * silently reverted every SR field the background pull had just carried
 * across. One merge, one rule.
 *
 * @param {Array} cloudBank  parsed questionBank from the cloud snapshot
 * @param {Array} tombstones parsed tombstones from the cloud snapshot
 * @returns {Promise<number>} number of questions adopted or updated
 */
async function _mergeCloudQuestionBank(cloudBank, tombstones) {
    if (!Array.isArray(cloudBank)) return 0;
    // id → question Map (was .find() per cloud question — O(n·m))
    const localById = new Map(AppState.questionBank.map(q => [q.id, q]));
    // Union remote deletions BEFORE filtering, so a question deleted on
    // another device is dropped here too.
    await _mergeRemoteTombstones(tombstones);
    let touched = 0;
    cloudBank.forEach(cloudQ => {
        if (!cloudQ || cloudQ.id === undefined || cloudQ.id === null) return;
        if (_isTombstoned(cloudQ.id)) return; // user deleted this — never resurrect
        const localQ = localById.get(cloudQ.id);
        if (!localQ) {
            // A device that pushed this question stamped its own SR state; a
            // brand-new local row means this device booted before the pull, so
            // heal the imported copy in place rather than shipping raw cloud
            // fields straight into the bank.
            _healAdoptedQ(cloudQ);
            AppState.questionBank.push(cloudQ);
            localById.set(cloudQ.id, cloudQ);
            touched++;
            return;
        }
        // SR state is not a counter: it is a per-question revision clock
        // (srUpdatedAt, stamped by every SR write — see matrix.js
        // submitPracticeLog). The OLD rule merged only `status === 'solved'`
        // and ignored every schedule field, so a solve on one device never
        // reached the other: device B kept its stale due date and re-surfaced
        // an item already solved on device A. Nothing was overwritten there —
        // SR state simply never crossed the wire.
        const cloudSR = Number(cloudQ.srUpdatedAt) || 0;
        const localSR = Number(localQ.srUpdatedAt) || 0;
        // `status` is an SR field, so it moves only with the schedule it
        // belongs to. The old unconditional `status === 'solved'` flip ran
        // BEFORE this clock check, so a stale snapshot could stamp a card
        // 'solved' while the NEWER row's schedule/EF/historyLogs said it had
        // just failed — the card read "solved", the vault stopped surfacing
        // it, and the daily solved count diverged from the bank. One clock
        // decides the whole row: solved, interval and logs cannot disagree.
        // Strict `>`: on equal clocks neither side is newer, so keep local.
        // `>=` let a same-ms remote snapshot arbitrarily win and drop a local
        // solve; the tab path already uses `>`.
        if (cloudSR > localSR) {
            for (const k of SR_MERGE_FIELDS) {
                if (Object.prototype.hasOwnProperty.call(cloudQ, k)) localQ[k] = cloudQ[k];
            }
            localQ.srUpdatedAt = cloudSR;
            // Adopted rows can arrive from a client that never ran
            // migrateQuestionBankSR, so heal what the pull took: a NaN ease
            // factor or an unparsable due date must not enter the bank.
            // _healAdoptedQ only repairs missing/corrupt fields, so this is a
            // no-op on a row this device wrote itself.
            _healAdoptedQ(localQ);
            touched++;
        }
    });
    return touched;
}

// Spaced-repetition fields that a cross-device / cross-tab merge is allowed to
// move. These are exactly the fields the SR engine owns (SM-2 baseline from
// computeSR, kernel state from memory.js, cortex schedule from cortex.js) plus
// the per-question revision clock and the vault identity they hang off.
// Everything else (text, images, qElo, counters, telemetry) is NOT SR state and
// follows the pre-existing copy-wholesale merge.
const SR_MERGE_FIELDS = [
    'srUpdatedAt',        // the LWW clock itself
    'lastReviewedAt',     // kernel recency anchor (also drives cortex priors)
    'currentInterval',    // SM-2 I_next
    'nextReviewAt',       // SM-2 due date
    'easeFactor',         // SM-2 EF
    'isMastered',         // SM-2 derived flag
    'stability',          // Memory Kernel v2 S
    'difficultyD',        // Memory Kernel v2 D
    'reps',               // Memory Kernel v2 review count
    'lapses',             // Memory Kernel v2 lapse count
    'historyLogs',        // attempt ledger (bounded at 30 by both writers)
    'status',             // 'error' | 'solved' — the vault identity
    'errorReason',        // vault classification
    'firstAttemptResult', // locked first attempt (accuracy is immutable)
    'dissectionNote',     // >=30c written error dissection note
    'lastWrongPick',      // last wrong choice for repeated-trap callout
    '_hbVaultLocked30',        // Heartbeat 30% Vault unlock escrow flag
    '_hbEverSolved',           // Heartbeat cross-day repeat-solve guard
    '_hbIncubateAdvanceRatio', // Heartbeat 7m+ overnight incubation escrow advance
    'incubatedAt',             // ISO timestamp of overnight incubation start
    'incubateUntil',           // ISO timestamp when overnight incubation unlocks
    '_hbAnswerPeeked',         // Heartbeat peeked-answer cap (Edit / Reveal-and-bail)
    '_hbBlitzFailedDay',       // Heartbeat same-day blitz-fail dissection guard
    '_hbManualVaultEntry',     // Heartbeat manual Vault 12h maturation flag
];

/**
 * Heal a question row that entered the bank through a MERGE (cloud pull or tab
 * adoption) back into the canonical SR schema. migrateQuestionBankSR runs at
 * boot, BEFORE any merge, so imported rows arrived with raw fields and —
 * worse — adopted as the other device left them, including rows with an
 * interval but no nextReviewAt, a NaN easeFactor, or a historyLogs array that
 * was never bounded. Never throws; a heal failure leaves the row as-is.
 */
function _healAdoptedQ(q) {
    if (!q || typeof q !== 'object') return;
    try {
        const ef = Number(q.easeFactor);
        q.easeFactor = (Number.isFinite(ef) && ef >= 1.3 && ef <= 3.0) ? ef : 2.5;
        const iv = Number(q.currentInterval);
        q.currentInterval = Number.isFinite(iv) && iv >= 0 ? iv : 0;
        if (typeof q.nextReviewAt !== 'string' || q.nextReviewAt === '' || isNaN(Date.parse(q.nextReviewAt))) {
            // A scheduled item with no parsable due date is silently invisible
            // to every due filter; reschedule it from its interval. Use ms
            // math so fractional (sub-day) cortex horizons survive — setDate
            // truncates 0.04d to 0d (due now instead of in ~1h).
            q.nextReviewAt = new Date(Date.now() + Math.max(0, q.currentInterval) * 86400000).toISOString();
        }
        if (q.isMastered !== true) q.isMastered = false;
        if (!Array.isArray(q.historyLogs)) q.historyLogs = [];
        // Drop corrupt log elements (null / non-object) like
        // migrateQuestionBankSR does, so renderers never throw on .slice().
        for (let i = q.historyLogs.length - 1; i >= 0; i--) {
            if (!q.historyLogs[i] || typeof q.historyLogs[i] !== 'object') q.historyLogs.splice(i, 1);
        }
        if (q.historyLogs.length > 30) q.historyLogs = q.historyLogs.slice(-30);
        // Parity with migrateQuestionBankSR: adopted rows arrive from clients
        // that may never have run the boot migration, so heal the same
        // canonical fields here instead of letting corrupt values persist.
        if (q.targetTimeMins == null || !isFinite(Number(q.targetTimeMins)) || Number(q.targetTimeMins) <= 0) q.targetTimeMins = 5;
        if (q.qElo === undefined || q.qElo === null) q.qElo = 1200;
        if (q.isAnomaly === undefined) q.isAnomaly = false;
        if (q.qEloSource === undefined) q.qEloSource = 'uncalibrated';
        if (q.qEloStampedBy === undefined) q.qEloStampedBy = null;
        if (q.qEloStampedAt === undefined) q.qEloStampedAt = null;
        if (typeof q.solveCount !== 'number') q.solveCount = 0;
        if (q.lastSolvedAt === undefined) q.lastSolvedAt = null;
        if (!Array.isArray(q.tags)) q.tags = [];
        if (typeof q.skips !== 'number') q.skips = 0;
        if (q.lastSkippedAt === undefined) q.lastSkippedAt = null;
        if (!Array.isArray(q.skipReasons)) q.skipReasons = [];
        if (q.modeRetired === undefined) q.modeRetired = false;
        if (q.incubatedAt === undefined) q.incubatedAt = null;
        if (q.incubateUntil === undefined) q.incubateUntil = null;
        if (typeof q._hbIncubateAdvanceRatio !== 'number' || !isFinite(q._hbIncubateAdvanceRatio)) q._hbIncubateAdvanceRatio = 0;
        if (q._hbAnswerPeeked === undefined) q._hbAnswerPeeked = false;
        if (q._hbBlitzFailedDay === undefined) q._hbBlitzFailedDay = null;
        if (q._hbManualVaultEntry === undefined) q._hbManualVaultEntry = false;
        _repairQuestionLatexFields(q);
        backfillMemoryFields(q);
        migrateCortexFields(q);
    } catch (_) { /* healing is best-effort; never block a merge */ }
}

// A sibling tab's save used to be invisible to our full-bank rewrite: each tab
// holds its own AppState copy, so an idle tab running a pomodoro tick could
// commit a STALE bank over a sibling's fresh solve (per-question
// status/qElo/history are merged neither by the counter ping nor by the
// new-id pull). Before every commit we therefore re-read the committed bank
// and adopt remote copies of questions THIS tab has not touched since its own
// last load/commit.
let _foreignCommitPending = false;
const _bankSigs = new Map(); // String(q.id) -> signature of the copy we last loaded/committed

function _bankSig(q) {
    try {
        return JSON.stringify(q, (k, v) =>
            (k === 'imageDataUrl' || k === 'diagramImageUrl' || k === 'optionImageUrls' || k === 'solutionImageUrl') ? undefined : v);
    } catch (_) { return null; }
}

function _captureBankSigs() {
    _bankSigs.clear();
    for (const q of AppState.questionBank) {
        if (!q || q.id == null) continue;
        const sig = _bankSig(q);
        if (sig !== null) _bankSigs.set(String(q.id), sig);
    }
}

async function _adoptForeignBankUpdates() {
    try {
        const remote = await idbGet('jeemax_question_bank').catch(() => null);
        if (!Array.isArray(remote)) return;
        const localById = new Map(AppState.questionBank.map(q => [String(q && q.id), q]));
        let adopted = 0;
        for (const rq of remote) {
            if (!rq || rq.id == null) continue;
            const key = String(rq.id);
            const lq = localById.get(key);
            if (!lq) continue;                       // brand-new ids come via the ping path
            const rSig = _bankSig(rq);
            if (rSig === null) continue;
            const ourLastSig = _bankSigs.get(key);
            // Remote moved since we last saw it AND ours is untouched since our
            // last load/commit → take their fields (never clobbering local edits).
            if (rSig !== ourLastSig && _bankSig(lq) === ourLastSig) {
                // SR state is EXCLUDED here and handled separately: it moves
                // only on the per-question srUpdatedAt revision clock, never on
                // a JSON-signature heuristic. A tab's full-bank save carries
                // every untouched question too, so signature matching alone put
                // the sibling's schedule over ours for anything we had not
                // locally edited since our own last commit — i.e. a fresh solve
                // in this tab could be silently reverted by a sibling's save.
                for (const k of Object.keys(rq)) {
                    if (k === 'imageDataUrl' || k === 'diagramImageUrl' || k === 'optionImageUrls' || k === 'solutionImageUrl') continue;
                    if (SR_MERGE_FIELDS.includes(k)) continue;
                    lq[k] = rq[k];
                }
                // SR state: newest revision wins, per field-set.
                const cloudSR = Number(rq.srUpdatedAt) || 0;
                const localSR = Number(lq.srUpdatedAt) || 0;
                if (cloudSR > localSR) {
                    for (const k of SR_MERGE_FIELDS) {
                        if (Object.prototype.hasOwnProperty.call(rq, k)) lq[k] = rq[k];
                    }
                    lq.srUpdatedAt = cloudSR;
                } else if (localSR === 0 && cloudSR === 0) {
                    // Both sides are pre-clock (legacy rows with no stamp).
                    // Adopt only the scheduling shape, and heal it into the
                    // canonical schema so a rev-0 pair can never persist a
                    // NaN ease factor or a schedule with no parsable due date.
                    for (const k of SR_MERGE_FIELDS) {
                        if (Object.prototype.hasOwnProperty.call(rq, k)) lq[k] = rq[k];
                    }
                    _healAdoptedQ(lq);
                }
                // Record OUR post-merge copy, not the remote signature: when
                // local wins the SR clock, lq !== rq, and storing rSig poisons
                // the next check (`_bankSig(lq) === ourLastSig` fails forever),
                // stalling all future non-SR sync for this row.
                _bankSigs.set(key, _bankSig(lq));
                adopted++;
            }
        }
        if (adopted) {
            console.info('[tab-sync] adopted ' + adopted + ' remotely-updated question(s) before commit');
            // The bank changed underneath matrix.js's cortex cache, and the
            // cache key (_bankRev) is module-private. Force a rebuild or the
            // vault sorts on the pre-adoption profiles.
            _invalidateMatrixCtx();
        }
    } catch (_) { /* never block the save path */ }
}

// ==================== INDEXEDDB STORAGE LAYER ====================
export const DB_NAME = 'jeemaxxing_db';
export const DB_VERSION = 1;
let dbPromise = null;

export function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onerror = () => {
            dbPromise = null; // a failed open must NOT poison the session
            reject(request.error);
        };
        request.onsuccess = () => {
            const db = request.result;
            // Another tab upgrading/deleting the DB: close ours so it can
            // proceed, and drop the cached handle so the next call re-opens.
            db.onversionchange = () => {
                try { db.close(); } catch (_) {}
                dbPromise = null;
            };
            db.onblocked = () => { /* wait out the blocking tab */ };
            resolve(db);
        };
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('storage')) {
                db.createObjectStore('storage', { keyPath: 'key' });
            }
        };
    });
    return dbPromise;
}

export async function idbSet(key, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('storage', 'readwrite');
        const store = tx.objectStore('storage');
        store.put({ key, value });
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
            _reportPersistFailure(key, tx.error);
            reject(tx.error);
        };
    });
}

// ── Persistence-failure surfacing ──
// Every IDB write failure (quota in Safari private mode, disk full, image
// vault bloat) used to be swallowed by .catch(console.error) at ~40 call
// sites — the app kept running with zero persistence and reload lost
// everything, silently. Now a failed write flags the session and raises a
// single non-blocking banner (once per session) instead of vanishing.
let _persistBannerShown = false;

function _reportPersistFailure(key, err) {
    console.error(`[persist] write failed for "${key}":`, err);
    try { window.__jmaxPersistFailed = true; } catch (_) {}
    if (_persistBannerShown) return;
    _persistBannerShown = true;
    const show = () => {
        if (!document.body || document.getElementById('jmax-persist-banner')) return;
        const banner = document.createElement('div');
        banner.id = 'jmax-persist-banner';
        banner.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#7f1d1d;color:#fff;padding:10px 14px;padding-bottom:calc(10px + env(safe-area-inset-bottom));font:14px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 -2px 12px rgba(0,0,0,.4)';
        banner.textContent = '⚠ Local storage is failing (private mode / disk full). Your progress cannot be saved on this device.';
        const close = document.createElement('span');
        close.textContent = '✕';
        close.style.cssText = 'position:absolute;right:8px;top:4px;cursor:pointer;padding:4px';
        close.onclick = () => banner.remove();
        banner.appendChild(close);
        document.body.appendChild(banner);
    };
    if (typeof document !== 'undefined' && document.body) show();
    else setTimeout(show, 500);
}

export async function idbSetMany(entries) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('storage', 'readwrite');
        const store = tx.objectStore('storage');
        for (const [key, value] of entries) store.put({ key, value });
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
            _reportPersistFailure('idbSetMany', tx.error);
            reject(tx.error);
        };
        tx.onabort = () => {
            _reportPersistFailure('idbSetMany', tx.error || new Error('idbSetMany aborted'));
            reject(tx.error || new Error('idbSetMany aborted'));
        };
    });
}

async function idbClearAll() {
    try {
        const db = await openDB();
        return await new Promise((resolve) => {
            const tx = db.transaction('storage', 'readwrite');
            tx.objectStore('storage').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
        });
    } catch (_) {}
}

export async function idbGet(key) {
    const db = await openDB();
    const tx = db.transaction('storage', 'readonly');
    const store = tx.objectStore('storage');
    const request = store.get(key);
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result ? request.result.value : null);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Read many keys in ONE readwrite-free transaction. iPad Safari pays a fixed
 * per-transaction cost, so collapsing the ~20 boot reads into a single
 * transaction cuts cold-start time substantially.
 */
export async function idbGetMany(keys) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('storage', 'readonly');
        const store = tx.objectStore('storage');
        const out = {};
        for (const key of keys) {
            const req = store.get(key);
            req.onsuccess = () => { out[key] = req.result ? req.result.value : null; };
        }
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error);
    });
}

// ── Full Backup / Restore [AUDIT P1-1] · format v3 ─────────────────────────
// Until now the only exports were a lossy analytics .txt and a Gem-feed .json
// projection — no ids, no images, no counters/ELO/mocks/history/vault, and no
// import at all. A lost iPad meant total loss. This dumps EVERYTHING this app
// persists into one portable .json and puts it back:
//   · the whole main IndexedDB key-value store (bank, chapters, image vault,
//     gallery blobs, ELO, mocks, ledgers, directive, tokens) — idb[]
//   · the checkpoint subsystem's OWN database (checkpoint-db/kv), which used
//     to survive only via its localStorage dual-writes — cpdb[]
//   · a full localStorage snapshot (themes, prefs, soundscape, ledger…) — ls{}
//   · a manifest: per-section byte sizes + SHA-256 hashes, so restore can
//     PROVE nothing was left behind — manifest{}
// Deliberately NOT included (no user data there): ServiceWorker caches,
// sessionStorage, in-memory-only state (live streak, drafts), Drive-side
// blobs (their driveImageId refs + offline vault copies ARE included).
const BACKUP_MARKER = '__jmaxBackup';
const BACKUP_VERSION = 3;
// Rows above this size skip re-hashing on verify (byte-length compare
// instead) so an 80MB image vault doesn't stall the restore report.
const BACKUP_HASH_CAP = 8 * 1024 * 1024;

export async function idbGetAllEntries() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('storage', 'readonly');
        const store = tx.objectStore('storage');
        const keys = [], vals = [];
        const kreq = store.getAllKeys(), vreq = store.getAll();
        kreq.onsuccess = () => keys.push(...(kreq.result || []));
        vreq.onsuccess = () => vals.push(...(vreq.result || []));
        tx.oncomplete = () => resolve(keys.map((k, i) => [k, vals[i] ? vals[i].value : null]));
        tx.onerror = () => reject(tx.error);
    });
}

function _lsSnapshot() {
    const out = {};
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            out[k] = localStorage.getItem(k);
        }
    } catch (_) {}
    return out;
}

// ── checkpoint-db access (kept HERE, not imported from checkpoint.js — that
// module imports storage.js, so importing it back would be circular). Same
// shape as the main store dump: [[key, value], …], values stored raw.
const CPDB_NAME = 'checkpoint-db';
const CPDB_STORE = 'kv';
let _cpDbPromise = null;

function openCpDb() {
    if (_cpDbPromise) return _cpDbPromise;
    _cpDbPromise = new Promise((resolve) => {
        try {
            const req = indexedDB.open(CPDB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(CPDB_STORE)) db.createObjectStore(CPDB_STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { _cpDbPromise = null; resolve(null); };
            req.onblocked = () => { /* a second tab holds it — caller treats as empty */ };
        } catch (_) { _cpDbPromise = null; resolve(null); }
    });
    return _cpDbPromise;
}

export async function cpdbGetAllEntries() {
    const db = await openCpDb();
    if (!db) return [];
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(CPDB_STORE, 'readonly');
            const store = tx.objectStore(CPDB_STORE);
            const keys = [], vals = [];
            const kreq = store.getAllKeys(), vreq = store.getAll();
            kreq.onsuccess = () => keys.push(...(kreq.result || []));
            vreq.onsuccess = () => vals.push(...(vreq.result || []));
            tx.oncomplete = () => {
                try { db.close(); } catch (_) {}
                _cpDbPromise = null;
                resolve(keys.map((k, i) => [k, vals[i] ?? null]));
            };
            tx.onerror = () => resolve([]);
        } catch (_) { resolve([]); }
    });
}

async function cpdbSetMany(entries) {
    const db = await openCpDb();
    if (!db) throw new Error('checkpoint store unavailable');
    return new Promise((resolve, reject) => {
        try {
            const tx = db.transaction(CPDB_STORE, 'readwrite');
            const store = tx.objectStore(CPDB_STORE);
            for (const [key, value] of entries) store.put(value, key);
            tx.oncomplete = () => {
                try { db.close(); } catch (_) {}
                _cpDbPromise = null;
                resolve();
            };
            tx.onerror = () => reject(tx.error || new Error('checkpoint restore failed'));
        } catch (e) { reject(e); }
    });
}

async function cpdbClearAll() {
    try {
        const db = await openCpDb();
        if (!db) return;
        await new Promise((resolve) => {
            try {
                const tx = db.transaction(CPDB_STORE, 'readwrite');
                tx.objectStore(CPDB_STORE).clear();
                tx.oncomplete = () => {
                    try { db.close(); } catch (_) {}
                    _cpDbPromise = null;
                    resolve();
                };
                tx.onerror = () => resolve();
                tx.onabort = () => resolve();
            } catch (_) { resolve(); }
        });
    } catch (_) {}
}

// ── Heartbeat Wipe Epoch & Scorched-Earth Purge ────────────────────────────
export const WIPE_EPOCH_KEY = 'jeemax_wipe_epoch';

export function getWipeEpoch() {
    try {
        if (typeof localStorage !== 'undefined') {
            const n = Number(localStorage.getItem(WIPE_EPOCH_KEY)) || 0;
            if (n > 0) return n;
        }
    } catch (_) {}
    return 0;
}

export async function getWipeEpochAsync() {
    let lsEpoch = getWipeEpoch();
    let idbEpoch = 0;
    try {
        const v = await idbGet(WIPE_EPOCH_KEY);
        idbEpoch = Number(v) || 0;
    } catch (_) {}
    const best = Math.max(lsEpoch, idbEpoch);
    if (best > 0) {
        if (lsEpoch < best) {
            try { localStorage.setItem(WIPE_EPOCH_KEY, String(best)); } catch (_) {}
        }
        if (idbEpoch < best) {
            try { await idbSet(WIPE_EPOCH_KEY, best); } catch (_) {}
        }
    }
    return best;
}

async function _pushWipedCloudState(token, folderId, newEpoch) {
    if (!token || !folderId) return;
    try {
        const query = `name='system_state.json' and '${folderId}' in parents and trashed=false`;
        const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (!searchRes.ok) return;
        const searchData = await searchRes.json();
        let fileId = (searchData.files && searchData.files.length > 0) ? searchData.files[0].id : null;
        const emptyPayload = {
            date: todayLocalKey(),
            questionBank: [],
            chapters: { physics: [], chemistry: [], maths: [] },
            solved: { physics: 0, chemistry: 0, maths: 0 },
            studySecs: { physics: 0, chemistry: 0, maths: 0 },
            elo: { physics: 1200, chemistry: 1200, maths: 1200, global: 1200 },
            eloUpdatedAt: 0,
            examDate: null,
            dailyHistory: [],
            tombstones: [],
            wipeEpoch: newEpoch,
        };
        if (!fileId) {
            const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'system_state.json', parents: [folderId] }),
            });
            if (!createRes.ok) return;
            const created = await createRes.json();
            fileId = created.id;
        }
        if (fileId) {
            await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
                method: 'PATCH',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(emptyPayload),
            });
        }
    } catch (_) { /* cloud push on wipe is best-effort when offline */ }
}

/**
 * Total Scorched-Earth Wipe executed when the KLSR Heartbeat flatlines at 0.0h.
 * Clears jeemaxxing_db, checkpoint-db, and localStorage, stamps a monotonically
 * increasing wipeEpoch so pre-wipe cloud snapshots or JSON backups cannot be
 * resurrected, and resets all live in-memory AppState.
 */
export async function wipeAllAppData() {
    if (_degradedBootRead) {
        throw new Error('Storage boot read degraded — refusing destructive wipe to protect stored data.');
    }
    // Cancel any queued coalesced save so it cannot overwrite the wipe.
    if (_saveTimer) {
        clearTimeout(_saveTimer);
        _saveTimer = null;
    }
    if (_saveBatchResolve) {
        try { _saveBatchResolve(); } catch (_) {}
        _saveBatchResolve = null;
        _saveBatchReject = null;
        _saveBatch = null;
    }
    try { await _saveChain.catch(() => {}); } catch (_) {}

    const prevEpoch = await getWipeEpochAsync();
    const newEpoch = Math.max(Date.now(), prevEpoch + 1);
    const driveToken = AppState.driveAccessToken;
    const driveFolder = AppState.cloudFolderId;

    await Promise.all([idbClearAll(), cpdbClearAll()]);
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.clear();
        }
    } catch (_) {}

    // Reset in-memory state completely.
    AppState.questionBank = [];
    AppState.chapters = { physics: [], chemistry: [], maths: [] };
    AppState.mocks = [];
    AppState.mockDraftContext = null;
    AppState.mockFocus = {};
    AppState.imageFetchCache = {};
    AppState.chapterWeights = {};
    AppState.userChapterWeights = {};
    AppState.calibrationLog = [];
    AppState.chapterTheta = {};
    AppState.pendingWrongQ = null;
    AppState.currentQ = null;
    AppState.practiceQuestions = [];
    AppState.elo = { physics: 1200, chemistry: 1200, maths: 1200, global: 1200 };
    AppState.eloUpdatedAt = 0;
    AppState.driveAccessToken = null;
    AppState.cloudFolderId = null;
    solved.physics = 0;
    solved.chemistry = 0;
    solved.maths = 0;
    studySecs.physics = 0;
    studySecs.chemistry = 0;
    studySecs.maths = 0;
    _tombstones = new Set();
    _bankSigs.clear();
    _historyLastWritten = null;

    // Stamp permanent wipe epoch in both localStorage and IDB.
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(WIPE_EPOCH_KEY, String(newEpoch));
    } catch (_) {}
    try { await idbSet(WIPE_EPOCH_KEY, newEpoch); } catch (_) {}

    if (driveToken && driveFolder) {
        await _pushWipedCloudState(driveToken, driveFolder, newEpoch);
    }
    return newEpoch;
}

// ── Backup integrity primitives ──────────────────────────────────────────
const _te = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;
function _bytesOf(str) {
    try {
        if (_te) return _te.encode(str).length;
        return (str || '').length;
    } catch (_) { return 0; }
}

// SHA-256 over the canonical JSON of a section. Falls back to FNV-1a (tagged
// so a fallback hash can never compare equal to a real one) on non-secure
// contexts where crypto.subtle is unavailable (e.g. file://).
async function _hashSection(value) {
    const str = (typeof value === 'string') ? value : JSON.stringify(value);
    try {
        if (typeof crypto !== 'undefined' && crypto.subtle) {
            const digest = await crypto.subtle.digest('SHA-256', _te.encode(str));
            return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
        }
    } catch (_) { /* fall through to FNV-1a */ }
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return 'fnv1a-' + h.toString(16).padStart(8, '0');
}

export async function buildFullBackup() {
    throw new Error('Backups are permanently disabled — data exists solely inside the live Heartbeat.');
}

export async function applyFullBackup() {
    throw new Error('Backups are permanently disabled — data exists solely inside the live Heartbeat.');
}

// Legacy backup helpers retired (backups permanently disabled for Heartbeat stakes)
async function _legacyBuildFullBackupDisabled() {
    flushSaves().catch(() => {});          // fold any pending coalesced save in
    await new Promise(r => setTimeout(r, 650)); // > 600ms coalesce window
    const [idbEntries, cpEntries] = await Promise.all([idbGetAllEntries(), cpdbGetAllEntries()]);
    const ls = _lsSnapshot();
    // Manifest: one fingerprint per section. Giant rows record bytes only.
    const sections = [];
    let totalBytes = 0;
    const fingerprint = async (store, key, value) => {
        const str = (typeof value === 'string') ? value : JSON.stringify(value);
        const b = _bytesOf(str);
        totalBytes += b;
        sections.push({ s: store, k: key, b, h: b > BACKUP_HASH_CAP ? null : await _hashSection(value) });
    };
    for (const [k, v] of idbEntries) await fingerprint('idb', k, v);
    for (const [k, v] of cpEntries) await fingerprint('cpdb', k, v);
    for (const k of Object.keys(ls)) await fingerprint('ls', k, ls[k]);
    const wipeEpoch = await getWipeEpochAsync();
    return {
        [BACKUP_MARKER]: true,
        version: BACKUP_VERSION,
        app: 'JEEMaxxing',
        exportedAt: new Date().toISOString(),
        wipeEpoch,
        counts: { idbKeys: idbEntries.length, cpdbKeys: cpEntries.length, lsKeys: Object.keys(ls).length },
        manifest: { sections, totalBytes },
        cpdb: cpEntries,
        idb: idbEntries,
        ls,
    };
}

/**
 * Validate + apply a backup payload. Writes straight through to IndexedDB /
 * localStorage (NOT through _doSaveAll), then the caller reloads so every
 * module re-hydrates from the restored rows. Accepts v2 payloads (no
 * manifest/cpdb) and v3. Never prunes: keys created after the backup stay.
 * Returns a verification report (see _verifyBackupAgainst).
 */
async function _legacyApplyFullBackupDisabled(payload) {
    if (!payload || payload[BACKUP_MARKER] !== true) throw new Error('Not a JEEMaxxing backup file');
    if (!Array.isArray(payload.idb)) throw new Error('Backup is missing its data section');
    const minEpoch = await getWipeEpochAsync();
    if (minEpoch > 0) {
        const backupEpoch = Number(payload.wipeEpoch) || 0;
        if (backupEpoch < minEpoch) {
            throw new Error('Backup predates a Heartbeat Flatline wipe and cannot be restored.');
        }
    }
    // Structural sanity before touching anything.
    for (const entry of payload.idb) {
        if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
            throw new Error('Backup data section is malformed');
        }
    }
    if (payload.cpdb !== undefined) {
        if (!Array.isArray(payload.cpdb)) throw new Error('Backup checkpoint section is malformed');
        for (const entry of payload.cpdb) {
            if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string') {
                throw new Error('Backup checkpoint section is malformed');
            }
        }
    }
    if (payload.ls && typeof payload.ls !== 'object') throw new Error('Backup prefs section is malformed');
    // Freeze Heartbeat pagehide/timer auto-saves while applying a backup so the
    // outgoing page cannot overwrite the restored Heartbeat state on reload.
    try { if (typeof window !== 'undefined') window.__jmaxBackupRestoring = true; } catch (_) {}
    try {
        await idbSetMany(payload.idb);
    } catch (err) {
        try { if (typeof window !== 'undefined') window.__jmaxBackupRestoring = false; } catch (_) {}
        throw err;
    }
    let cpRestored = 0, cpError = null;
    if (Array.isArray(payload.cpdb) && payload.cpdb.length) {
        try { await cpdbSetMany(payload.cpdb); cpRestored = payload.cpdb.length; }
        catch (e) { cpError = (e && e.message) || String(e); }
    }
    try {
        localStorage.clear();
        for (const k of Object.keys(payload.ls || {})) {
            try { localStorage.setItem(k, String(payload.ls[k])); } catch (_) {}
        }
    } catch (_) {}
    if (minEpoch > 0) {
        const keepEpoch = Math.max(minEpoch, Number(payload.wipeEpoch) || 0);
        try { localStorage.setItem(WIPE_EPOCH_KEY, String(keepEpoch)); } catch (_) {}
        try { await idbSet(WIPE_EPOCH_KEY, keepEpoch); } catch (_) {}
    }
    const report = await _verifyBackupAgainst(payload);
    report.cpKeys = cpRestored;
    if (cpError) report.mismatches.push('cpdb: write failed (' + cpError + ')');
    // Rebase a living Heartbeat clock to now after integrity verification so
    // migrating a valid backup older than 30h does not self-destruct on reload.
    // Flatlined backups remain flatlined so dead saves cannot bypass permadeath.
    try {
        const hbEntry = payload.idb.find(([k]) => k === 'jeemax_heartbeat_v1');
        let hbRaw = hbEntry && hbEntry[1] && typeof hbEntry[1] === 'object' ? { ...hbEntry[1] } : null;
        if (!hbRaw && payload.ls && typeof payload.ls.jeemax_heartbeat_v1 === 'string') {
            hbRaw = JSON.parse(payload.ls.jeemax_heartbeat_v1);
        }
        const hrs = hbRaw ? Number(hbRaw.reservoirHours) : NaN;
        if (hbRaw && !hbRaw.flatlined && Number.isFinite(hrs) && hrs > 0) {
            const now = Date.now();
            hbRaw.lastTickAt = now;
            hbRaw.highWaterMark = now;
            try { localStorage.setItem('jeemax_heartbeat_v1', JSON.stringify(hbRaw)); } catch (_) {}
            try { await idbSet('jeemax_heartbeat_v1', hbRaw); } catch (_) {}
        }
    } catch (_) {}
    return { keys: payload.idb.length, lsKeys: Object.keys(payload.ls || {}).length, ...report };
}

/**
 * Re-read every store and compare against the backup's manifest (v3) or, for
 * v2 payloads, against the payload's own key sets. Extra live keys are NOT
 * mismatches (restore never prunes). Giant rows compare by byte length.
 */
async function _verifyBackupAgainst(payload) {
    const mismatches = [];
    let checked = 0;
    const note = (m) => { if (mismatches.length < 12) mismatches.push(m); mismatches.total = (mismatches.total || 0) + 1; };
    try {
        const liveIdb = new Map(await idbGetAllEntries());
        const liveCpdb = new Map(await cpdbGetAllEntries());
        let liveLs = {};
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                liveLs[k] = localStorage.getItem(k);
            }
        } catch (_) {}
        const liveOf = (s) => (s === 'idb' ? liveIdb : s === 'cpdb' ? liveCpdb : null);
        const checkOne = async (store, key, wantHash, wantBytes) => {
            checked++;
            let live;
            if (store === 'ls') {
                if (!(key in liveLs)) { note('ls: missing "' + key + '"'); return; }
                live = liveLs[key];
            } else {
                const map = liveOf(store);
                if (!map.has(key)) { note(store + ': missing "' + key + '"'); return; }
                live = map.get(key);
            }
            if (wantHash) {
                const got = await _hashSection(live);
                if (got !== wantHash) note(store + ': content differs for "' + key + '"');
            } else if (typeof wantBytes === 'number' && wantBytes > 0) {
                const str = (typeof live === 'string') ? live : JSON.stringify(live);
                if (_bytesOf(str) !== wantBytes) note(store + ': size differs for "' + key + '"');
            }
        };
        const manifestSections = payload.manifest && Array.isArray(payload.manifest.sections)
            ? payload.manifest.sections : null;
        if (manifestSections) {
            for (const sec of manifestSections) {
                if (!sec || typeof sec.k !== 'string') continue;
                await checkOne(sec.s, sec.k, sec.h || null, sec.b);
            }
        } else {
            // v2 payloads: prove presence of every backed-up key.
            for (const [k] of payload.idb) {
                checked++;
                if (!liveIdb.has(k)) note('idb: missing "' + k + '"');
            }
            for (const k of Object.keys(payload.ls || {})) {
                checked++;
                if (!(k in liveLs)) note('ls: missing "' + k + '"');
            }
        }
    } catch (e) {
        note('verify crashed: ' + ((e && e.message) || String(e)));
    }
    const bad = mismatches.total || 0;
    delete mismatches.total;
    return { checked, mismatches: mismatches, mismatchCount: bad, ok: bad === 0 };
}

export async function idbRemove(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('storage', 'readwrite');
        const store = tx.objectStore('storage');
        store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('idbRemove aborted'));
    });
}

// ==================== IMAGE VAULT (persistent, unbounded) ====================
// Every uploaded image is kept FOREVER — nothing is evicted or stashed. The
// bank itself persists lightweight (imageDataUrl / diagramImageUrl stripped)
// so saveAllAsync() stays a small text-only write; images live in this vault
// keyed by question id and are re-attached to the bank on load. Lag from many
// images is handled at RENDER time instead: cards draw a tiny placeholder and
// swap in the real base64 only when the card nears the viewport (see
// initErrorLazyLoaders / initPracticeLazyLoaders), so the DOM never embeds
// hundreds of blobs at once.
export const IMAGE_CACHE_KEY = 'jeemax_image_cache';

let _imageCache = {};                                   // qid -> { imageDataUrl, diagramImageUrl, ts }
let _imageCachePersistedSig = '';
let _imageCacheLoaded = false;                          // cold-boot IDB read happens once/session

function _imgSample(data) {
    // Tiny fingerprint sample (cheap — never copies the whole base64 payload).
    if (typeof data !== 'string' || data.length === 0) return '';
    return data.length + ':' + data.slice(0, 24) + data.slice(-24);
}

function _imgMapSample(map) {
    if (!map || typeof map !== 'object') return '';
    const keys = Object.keys(map).sort();
    let sig = '{';
    for (const k of keys) sig += k + ':' + _imgSample(map[k]) + ';';
    return sig + '}';
}

function _imageCacheSignature(cache) {
    const ids = Object.keys(cache).sort();
    let sig = ids.length + '|';
    for (const id of ids) {
        sig += id + '=' + _imgSample(cache[id].imageDataUrl) + '/' + _imgSample(cache[id].diagramImageUrl)
            + '/' + _imgMapSample(cache[id].optionImageUrls) + '/' + _imgSample(cache[id].solutionImageUrl) + ';';
    }
    return sig;
}

function _collectImageCacheFromBank() {
    const cache = {};
    const now = Date.now();
    for (const q of AppState.questionBank) {
        if (!q || q.id == null) continue;
        const id = String(q.id);
        const img = (q.imageDataUrl && q.imageDataUrl.length > 100) ? q.imageDataUrl : null;
        const diag = (q.diagramImageUrl && q.diagramImageUrl.length > 100) ? q.diagramImageUrl : null;
        let opts = null;
        if (q.optionImageUrls && typeof q.optionImageUrls === 'object') {
            const filtered = {};
            for (const k of Object.keys(q.optionImageUrls)) {
                const v = q.optionImageUrls[k];
                if (typeof v === 'string' && v.length > 100) filtered[k] = v;
            }
            if (Object.keys(filtered).length) opts = filtered;
        }
        const sol = (q.solutionImageUrl && q.solutionImageUrl.length > 100) ? q.solutionImageUrl : null;
        if (!img && !diag && !opts && !sol) continue;
        const prev = _imageCache[id];
        // Keep the previous timestamp when content is unchanged (prevents
        // recency churn from the constant saves).
        const samePrev = prev
            && prev.imageDataUrl === img && prev.diagramImageUrl === diag
            && JSON.stringify(prev.optionImageUrls || null) === JSON.stringify(opts)
            && prev.solutionImageUrl === sol;
        const ts = samePrev ? prev.ts : now;
        cache[id] = { imageDataUrl: img, diagramImageUrl: diag, optionImageUrls: opts, solutionImageUrl: sol, ts };
    }
    return cache;
}

/**
 * Strip heavy image payloads off a bank question before it touches the
 * lightweight bank write — the image vault re-attaches them on load.
 * Tiny (≤100 char) solution/option payloads are preserved: the vault only
 * caches heavy ones and the IDB bank keeps the same two-field shape, so
 * nulling them here lost them cross-device for good.
 */
function _stripBankImages(q) {
    const copy = { ...q };
    copy.imageDataUrl = null;
    copy.diagramImageUrl = null;
    if (typeof copy.solutionImageUrl === 'string' && copy.solutionImageUrl.length > 100) {
        copy.solutionImageUrl = null;
    }
    if (copy.optionImageUrls && typeof copy.optionImageUrls === 'object') {
        const kept = {};
        for (const k of Object.keys(copy.optionImageUrls)) {
            const v = copy.optionImageUrls[k];
            if (typeof v === 'string' && v.length <= 100) kept[k] = v;
        }
        copy.optionImageUrls = Object.keys(kept).length ? kept : null;
    }
    return copy;
}

/**
 * Persist the image vault. Cheap no-op on the hot save path when contents are
 * unchanged (signature compare — no base64 serialization).
 */
export async function persistImageCacheIfChanged() {
    // Fast no-image path: when the persisted cache is already empty, a bank
    // with no vault-sized image payloads can only collect {} (sig '0|') — skip
    // the full-bank scan + signature build entirely in that case. Semantics
    // mirror _collectImageCacheFromBank's >100-char filtering exactly.
    if (_imageCachePersistedSig === '0|') {
        let hasAny = false;
        for (const q of AppState.questionBank) {
            if (q && (
                (typeof q.imageDataUrl === 'string' && q.imageDataUrl.length > 100) ||
                (typeof q.diagramImageUrl === 'string' && q.diagramImageUrl.length > 100) ||
                (typeof q.solutionImageUrl === 'string' && q.solutionImageUrl.length > 100) ||
                (q.optionImageUrls && typeof q.optionImageUrls === 'object')
            )) { hasAny = true; break; }
        }
        if (!hasAny) return;
    }
    const cache = _collectImageCacheFromBank();
    const sig = _imageCacheSignature(cache);
    if (sig === _imageCachePersistedSig) return;
    // Write FIRST, then advance the persisted-signature — if the write fails
    // (quota exceeded / private mode), the sig stays stale so the next save
    // retries instead of silently dropping the cache update.
    await idbSet(IMAGE_CACHE_KEY, cache);
    _imageCachePersistedSig = sig;
    _imageCache = cache;
}

/**
 * Load the image cache from IndexedDB and re-attach cached images onto the
 * live bank so rendering stays instant without a Drive round-trip.
 */
export async function hydrateImageCache() {
    // In-session the in-memory cache mirror is always current (saveAllAsync
    // updates it on every persist), so we skip the (up to ~60MB) IndexedDB
    // re-read on every tab switch — it only happens on cold boot.
    if (!_imageCacheLoaded) {
        try {
            const cached = await idbGet(IMAGE_CACHE_KEY);
            _imageCache = (cached && typeof cached === 'object') ? cached : {};
        } catch (_) {
            _imageCache = {};
        }
        _imageCacheLoaded = true;
        _imageCachePersistedSig = _imageCacheSignature(_imageCache);
    }
    for (const q of AppState.questionBank) {
        if (!q || q.id == null) continue;
        const e = _imageCache[String(q.id)];
        if (!e) continue;
        // Never clobber a fresh image fetched in-session with older cache data.
        if (!q.imageDataUrl && e.imageDataUrl) q.imageDataUrl = e.imageDataUrl;
        if (!q.diagramImageUrl && e.diagramImageUrl) q.diagramImageUrl = e.diagramImageUrl;
        if (!q.optionImageUrls && e.optionImageUrls) q.optionImageUrls = e.optionImageUrls;
        if (!q.solutionImageUrl && e.solutionImageUrl) q.solutionImageUrl = e.solutionImageUrl;
    }
}

// ==================== GLOBAL STATE ====================
export const AppState = {
    // User-specified reactive states
    currentSubject: 'physics',
    currentChapter: '',
    currentChapterQuestions: [],
    currentChapterSelection: null,
    practiceQuestions: [],
    currentPracticeIndex: 0,
    practiceSeconds: 0,
    practiceActiveSeconds: 0,
    _frozenActiveSeconds: 0,
    selectedMcq: null,
    currentQ: null,
    pendingWrongQ: null,
    photoHidden: false,
    practiceSubmittedFlags: [],
    currentFilter: 'all',
    bountyMode: false,
    profilePicData: null,
    profileMediaMeta: { pfpDriveId: null, pfpUpdatedAt: 0 },
    personalPlates: [],
    personalPlatesUpdatedAt: 0,
    newErrorPicData: null,
    moodMultiplier: 1.0,
    currentErrorSubject: 'physics',
    calMonthOffset: 0,
    geminiApiKey: '',
    practiceCorrectStreak: 0,
    extractedItems: [],
    practiceFlowMode: 'standard',
    // Single source of truth for Flow intensity. practiceFlowMode is derived
    // from this value (98–100 = hardcore) and remains the binary reward gate.
    flowSlider: FLOW_SLIDER_DEFAULT,
    // Live dock visibility. Hidden by default; the top-right toggle opts in.
    // Persisted so the choice survives reloads.
    flowSliderVisible: false,
    // Target exam date (YYYY-MM-DD) for the countdown chip + AIR popup.
    // Persisted to IDB (jeemax_exam_date); null = not set.
    examDate: null,
    // Additional cross-module mutable state
    questionBank: [],
    practiceTimer: null,
    chapters: { physics: ["Kinematics", "Thermodynamics"], chemistry: ["Mole Concept"], maths: ["Calculus"] },
    bounty: {
        date: null,
        questionId: null,
        timeLimit: 0,
        active: false,
        payoffCount: 0,
        done: false
    },
    activeTargets: { physics: 10, chemistry: 10, maths: 10 },
    driveAccessToken: null,
    cloudFolderId: null,
    tokenClient: undefined,
    imageFetchCache: {},
    cropState: {
        currentBase64: null,
        questions: [],
        resolve: null,
        canvas: null,
        ctx: null,
        imageElement: null,
        startX: 0,
        startY: 0,
        drawing: false,
        rect: null,
        isDiagramCrop: false
    },
    visualMode: 'bar',
    // ── Error Matrix: active practice log drawer state ──
    activePracticeDrawerId: null,
    // ── Cognitive MMR / Elo Matrix ──
    // Subject-segregated, uncapped matchmaking ratings with a consolidated
    // global meta-MMR. Foundational baseline = 1200 for every axis. These are
    // hydrated instantly in loadDataAsync() with protective fallback defaults
    // so a missing/corrupt profile never produces data gaps.
    elo: {
        physics: 1200,
        chemistry: 1200,
        maths: 1200,
        global: 1200,
    },
    // Epoch-ms stamp of the last local Elo write. Drives last-write-wins
    // cloud merge so a real (downward) rating change propagates instead of
    // being swallowed by the old high-water-mark Math.max merge.
    eloUpdatedAt: 0,
    // ── Chapter weightage dynamic tiers (chapter-weights.js resolver) ──
    // ai: Gemini-stamped during ingestion (gemini gem prompt.txt optional
    //     chapterWeight field) — fills gaps for renamed/niche chapters.
    // user: explicit overrides from the UI — highest authority.
    chapterWeights: {},
    userChapterWeights: {},
    // ── Mock Mode state (mock.js owns semantics; storage owns persistence) ──
    // mocks[]: draft/ready/in-progress/done papers. mockDraftContext: while set,
    // every Save-All commit links its new questions into that draft section.
    // mockFocus: chapter::pattern loss-mass from completed papers (×0.7 weekly).
    mocks: [],
    mockDraftContext: null,
    mockFocus: {},
};


export const baseTargets = { physics: 10, chemistry: 10, maths: 10 };
export const baseErrorTargets = { physics: 5, chemistry: 5, maths: 5 };
export const solved = { physics: 0, chemistry: 0, maths: 0 };

// ── SessionFocus: shared "the user is mid-activity" registry ────────────────
// Five independent systems can interrupt with modals/lockdowns (focus-block
// notifications, Night Guard, checkpoints, bounty, boot briefing). Historically
// none of them knew whether the user was mid-solve or mid-mock, and z-index
// ties buried them invisibly while they still mutated state. Anything that
// owns the user's attention acquires a reason here; interrupters consult
// isBusy() and defer instead of stacking.
//
// 'practice'     — question practice modal is open (app.js)
// 'vault-drawer' — Error Vault SR practice drawer is open (matrix.js)
// mock exams     — detected via body.mock-running (set by mock.js openRunner)
export const _sessionFocusReasons = new Set();
export const SessionFocus = {
    acquire(reason) { if (reason) _sessionFocusReasons.add(String(reason)); },
    release(reason) {
        if (!_sessionFocusReasons.delete(String(reason))) return;
        // Let queued interrupters know the stage may be free now.
        try {
            document.dispatchEvent(new CustomEvent('jmax:focus-released', { detail: { reason: String(reason) } }));
        } catch (_) {}
    },
    has(reason) { return _sessionFocusReasons.has(String(reason)); },
    isBusy() {
        if (_sessionFocusReasons.size > 0) return true;
        try { if (document.body && document.body.classList.contains('mock-running')) return true; } catch (_) {}
        return false;
    },
};
export const studySecs = { physics: 0, chemistry: 0, maths: 0 };
// Single source of truth for the "day" boundary: LOCAL calendar date
// (YYYY-MM-DD). All daily counters, cloud payloads and history keys must use
// this so counters reset at local midnight, not UTC midnight.
/**
 * ICU-safe YYYY-MM-DD local-date key.
 * toLocaleDateString('en-CA') returns YYYY-MM-DD on standard ICU builds, but
 * some platform ICU variants (older Android WebView, rare macOS locales) can
 * emit a different shape — and every consumer (ledger keys, deload windows,
 * checkpoint dates) compares these strings, so a silent format mismatch would
 * corrupt day bucketing. Manual formatting is deterministic everywhere.
 */
export function formatDateKey(date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

export const DAY_ROLLOVER_HOUR = 4;
export function todayLocalKey(date) {
    const base = date instanceof Date ? date : new Date(date != null ? date : Date.now());
    return formatDateKey(new Date(base.getTime() - DAY_ROLLOVER_HOUR * 3600000));
}
const _SUBJ_KEYS = ['physics', 'chemistry', 'maths'];
export function normSubjKey(s) {
    s = String(s || '').toLowerCase().trim();
    if (s === 'math' || s === 'mathematics') return 'maths';
    return _SUBJ_KEYS.indexOf(s) >= 0 ? s : 'physics';
}

/**
 * STRICT variant of normSubjKey: returns the canonical key, or `null` when the
 * subject is not one of the three real subjects.
 *
 * normSubjKey's `'physics'` catch-all is fine for DISPLAY/GROUPING (an unknown
 * subject needs *some* bucket) but is actively harmful for COUNTERS — a
 * "Biology" question silently incremented solved.physics while the study-time
 * injector dropped the same seconds, so one attempt produced two different
 * wrong answers on screen. Counter writes must use this and SKIP on null.
 */
export function normSubjKeyStrict(s) {
    s = String(s == null ? '' : s).toLowerCase().trim();
    if (s === 'math' || s === 'mathematics') return 'maths';
    return _SUBJ_KEYS.indexOf(s) >= 0 ? s : null;
}

// ── Mock-test chapter labelling (single canonical home) ─────────────────
// Mock uploads file their questions under `Mock: <paper name>` chapters so
// they are visible, labelled tiles in the vault — never invisible orphans.
// q.mockSource / q.reservedForMock remain the inclusion stamps; the chapter
// prefix is the display contract the dashboard filters on.
export const MOCK_CHAPTER_PREFIX = 'Mock: ';
export function mockChapterName(mockName) {
    const n = String(mockName == null ? '' : mockName).trim();
    return MOCK_CHAPTER_PREFIX + (n || 'Untitled');
}
export function isMockChapterName(ch) {
    return String(ch == null ? '' : ch).trim().toLowerCase().indexOf('mock:') === 0;
}
export function isMockQuestion(q) {
    if (!q) return false;
    if (q.isMock) return true;
    if (isMockChapterName(q.chapter)) return true;
    // Syllabus questions pulled into a mock carry borrowedFromBank (or a real non-Mock chapter);
    // keep them visible in Chapter Decay Grid, Matrix, Bridge, and SR instead of hiding them.
    if (q.borrowedFromBank) return false;
    const ch = String(q.chapter == null ? '' : q.chapter).trim();
    if (ch) return false;
    if (q.mockSource || q.reservedForMock) return true;
    return false;
}
export const monthNamesCal = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

// Core data mutation: increment/decrement solved counter for a subject
// Core data mutation: increment/decrement solved counter for a subject
export function changeCount(subject, delta) {
    // Canonicalize: solved only ever has the three core keys. A raw "Physics"
    // or custom subject would read undefined here and turn +delta into a NaN
    // that then persists through every save.
    const key = normSubjKey(subject);
    solved[key] = Math.max(0, (Number(solved[key]) || 0) + (Number(delta) || 0));
    // Daily Directive LU pricing: every solve unit flows through here so no
    // logging path (steppers, practice, SR fix, mock, bounty) can be missed.
    if (delta > 0) _ui('onSolveLogged', key, delta);
    saveAllAsync().catch(console.error);
    
    // ⚡ INSTANT DASHBOARD HOT-RELOAD: Push data updates live to the UI without forcing a page refresh
    _ui('updateUI');
    _ui('updateStudyTimeHeader');
    _ui('renderErrorMatrixFromBank');
}

// ==================== SPACED REPETITION ENGINE ====================
// Multi-variable SM-2 variant for JEEMaxxing Error Matrix.

export const SR_FRICTION_WEIGHTS = {
    PERFECT:  1.20,
    CALC:     0.85,
    FORMULA:  0.60,
    CONCEPT:  0.35,
    APPROACH: 0.15,
};

/**
 * CANONICAL frictionTypes parser — the single definition every module shares.
 *
 * `historyLogs[i].frictionTypes` is written as JSON.stringify(array) by
 * matrix.js, but legacy/hand-edited banks hold a raw array or a bare token.
 * matrix.js and cortex.js used to DROP bare tokens (returning []) while
 * report.js and app.js KEPT them (returning [token]) — so one legacy row showed
 * no friction pill on the card while the Smart Mistake Report counted a real
 * mistake from it. A bare non-JSON token IS a real legacy value, so it is
 * preserved. Malformed input still degrades to []; elements are coerced to
 * strings and empty ones dropped.
 */
export function parseFrictionTypes(raw) {
    let list = raw;
    if (typeof list === 'string') {
        try { list = JSON.parse(list); }
        catch (_) { list = [raw]; }          // bare legacy token
    }
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const v of list) {
        const s = String(v == null ? '' : v).trim();
        if (s && out.indexOf(s) === -1) out.push(s);
    }
    return out;
}

export const SR_FRICTION_LABELS = {
    PERFECT:  'Perfect Execution',
    CALC:     'Calculation Error',
    FORMULA:  'Formula / Property Lapse',
    CONCEPT:  'Conceptual Gap',
    APPROACH: 'Application / Approach Blank',
};

export const SR_AUTONOMY_SCORES = {
    independent:   1.0,
    hint_used:     0.5,
    solution_read: 0.0,
};

export const SR_FRICTION_TYPES = ['PERFECT', 'CALC', 'FORMULA', 'CONCEPT', 'APPROACH'];

// ─────────────────────────────────────────────────────────────────────────────
//  MEMORY KERNEL v2 bridge — canonical implementation lives in memory.js
//  (pure, DOM-free, Node-testable). Re-exported here so existing consumers of
//  storage.js see one coherent surface. See memory.js header for the math.
// ─────────────────────────────────────────────────────────────────────────────
export {
    MEMORY_MODEL_VERSION,
    FSRS_PARAMS,
    hydrateMemory,
    backfillMemoryFields,
    retrievabilityFrom,
    retrievabilityAt,
    hasReviewRecord,
    updateMemoryOnReview,
    refineDifficultyAfterTag,
    weightedRetention,
    chapterMemoryStats,
    RETENTION_CRITICAL,
} from './memory.js';

/**
 * Rating-uncertainty tuning (Glicko-lite). Every subject carries a rating
 * deviation (rd): wide ⇒ the Elo estimate is young/stale and moves fast;
 * narrow ⇒ well-calibrated and stable. K_eff scales with rd instead of the
 * legacy fixed K=32.
 */
export const RD_TUNING = {
    START: 350,             // fresh profile — nothing is known yet
    FLOOR: 45,              // fully calibrated floor
    SHRINK_PER_SOLVE: 40,   // variance removed per solve (√(rd²−C²) model)
    DRIFT_PER_DAY: 12,      // staleness widening per idle day
    CAP: 350,
    K_REF_RD: 150,          // rd at which K_eff === legacy K_user
    K_MIN: 8,               // calibrated floor for the effective K
    K_MAX: 64,              // fresh-profile ceiling for the effective K
};

/** Pre-reveal confidence anchors for calibration capture (Brier scoring). */
export const CONFIDENCE_ANCHORS = { sure: 0.92, likely: 0.70, guess: 0.45 };
export const CALIBRATION_LOG_CAP = 240;

// ─────────────────────────────────────────────────────────────────────────────
// MOCK MODE — real marking schemes (JEE Advanced style). Editable data.
// ─────────────────────────────────────────────────────────────────────────────
export const MARKS_SCHEMES = {
    'adv-single':  { id: 'adv-single',  label: 'Single correct',   correct: 4, wrong: -1, skipped: 0 },
    'adv-numeric': { id: 'adv-numeric', label: 'Numeric',         correct: 4, wrong: 0,  skipped: 0 },
    'adv-multi':   { id: 'adv-multi',   label: 'Multi correct',   full: 4, partialPerCorrect: 1, anyWrongPenalty: -2, skipped: 0 },
};

/** Pattern resolver — multi is encoded as an array correctAnswer everywhere. */
export function getPatternForQuestion(q) {
    if (!q) return 'numeric';
    if (q.type === 'numeric') return 'numeric';
    if (q.type === 'mcq') return Array.isArray(q.correctAnswer) ? 'multi' : 'single';
    return 'numeric'; // text/free-response mocks treat like numeric-neutral
}

/** Scheme id for a question based on its pattern. */
export function getSchemeIdForQuestion(q) {
    const p = getPatternForQuestion(q);
    return p === 'multi' ? 'adv-multi' : p === 'single' ? 'adv-single' : 'adv-numeric';
}

// ---------------------------------------------------------------------------
// Chapter weightage - canonical resolver lives in chapter-weights.js (pure).
// storage.js supplies the DYNAMIC tiers (user overrides + AI-stamped weights
// learned during Gem ingestion) on top of the static calibrated table.
// Tiers: user > exact-table > ai > alias > fuzzy-match > typo > unit > default.
// ---------------------------------------------------------------------------
export {
    JEE_CHAPTER_WEIGHTS,
    CHAPTER_ALIASES,
    UNIT_KEYWORD_RULES,
    DEFAULT_CHAPTER_WEIGHT,
} from './chapter-weights.js';

/** Full provenance lookup: {weight, source, matched} - for UI trust display. */
export function resolveChapterWeightInfo(chapter) {
    return _resolveCW(chapter, {
        overrides: AppState.userChapterWeights,
        ai: AppState.chapterWeights,
    });
}

/** Numeric shortcut for hot paths (grid risk math). Accepts the same optional
 *  maps shape directive.js uses ({overrides, ai}); when supplied the resolver
 *  honors them instead of re-reading AppState, so matrix.js cortex call sites
 *  actually bind their maps instead of silently dropping them. */
export function getChapterWeight(chapter, maps) {
    try {
        if (maps && (maps.overrides !== undefined || maps.ai !== undefined)) {
            return _resolveCW(chapter, maps).weight;
        }
        return resolveChapterWeightInfo(chapter).weight;
    } catch (_) {
        return _DEFAULT_CHAPTER_W;
    }
}

/** Normalize a chapter name the same way the resolver does. */
function _cwKey(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** AI tier writer - Gem ingestion stamps what the model believes per chapter. */
export function setAiChapterWeight(name, w) {
    const n = Number(w);
    if (!isFinite(n) || n <= 0) return false;
    const key = _cwKey(name);
    if (!key) return false;
    if (!AppState.chapterWeights || typeof AppState.chapterWeights !== 'object') AppState.chapterWeights = {};
    AppState.chapterWeights[key] = Math.max(0.05, Math.min(1.5, n));
    saveAllAsync().catch(() => {});
    return true;
}

/** User override writer - highest authority; pass null/undefined to clear. */
export function setChapterWeightOverride(name, w) {
    const key = _cwKey(name);
    if (!key) return false;
    if (!AppState.userChapterWeights || typeof AppState.userChapterWeights !== 'object') AppState.userChapterWeights = {};
    if (w === null || w === undefined) { delete AppState.userChapterWeights[key]; saveAllAsync().catch(() => {}); return true; }
    const n = Number(w);
    if (!isFinite(n) || n <= 0) return false;
    AppState.userChapterWeights[key] = Math.max(0.05, Math.min(1.5, n));
    saveAllAsync().catch(() => {});
    return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cognitive MMR / qElo band system
// ─────────────────────────────────────────────────────────────────────────────
// 7-band implied-difficulty rating grid (universal across physics / chemistry / maths).
// The grid is calibrated against JEEMaxxing's existing anchor points:
//   • forest-juice.js:378 — easy=1000, medium=1600, hard=2500 (±70 noise)
//   • app.js — dark oak is a ~10% per-solved-question roll (q.oak stamped at solve)
//   • storage.js:~352 — global qElo fallback = 1200 (used as the chapter
//     baseline when no chapter history exists)
//   • app.js:3555 — auto-quarantine (isAnomaly) when |newQ − chapterAvg| > 600

export const ELO_BANDS = {
    T1_FOUNDATION:   [800, 1099],
    T2_CORE_MAINS:   [1100, 1299],
    T3_STD_MAINS:    [1300, 1549],
    T4_ADV_EASY:     [1550, 1799],
    T5_PAPER_ADV:    [1800, 2099],
    T6_ELITE:        [2100, 2299],
    T7_OLYMP:        [2300, 2550],
};

export const BAND_TARGET_TIME = { T1: 2, T2: 3, T3: 5, T4: 7, T5: 9, T6: 11, T7: 15 };

/**
 * Lookup the band key for an integer qElo. Returns 'T1_FOUNDATION' .. 'T7_OLYMP'
 * or null if the value falls outside the calibrated grid.
 */
export function getEloBand(qElo) {
    if (typeof qElo !== 'number' || !isFinite(qElo)) return null;
    if (qElo < ELO_BANDS.T1_FOUNDATION[0]) return null;
    if (qElo <= ELO_BANDS.T1_FOUNDATION[1]) return 'T1_FOUNDATION';
    if (qElo <= ELO_BANDS.T2_CORE_MAINS[1])   return 'T2_CORE_MAINS';
    if (qElo <= ELO_BANDS.T3_STD_MAINS[1])    return 'T3_STD_MAINS';
    if (qElo <= ELO_BANDS.T4_ADV_EASY[1])     return 'T4_ADV_EASY';
    if (qElo <= ELO_BANDS.T5_PAPER_ADV[1])   return 'T5_PAPER_ADV';
    if (qElo <= ELO_BANDS.T6_ELITE[1])        return 'T6_ELITE';
    if (qElo <= ELO_BANDS.T7_OLYMP[1])        return 'T7_OLYMP';
    return null; // above ceiling — out of calibration
}

/**
 * Tune constants for the delta-based ELO reward branch (app.js
 * calculateEloMigration). These fire when the question's qElo is already
 * trusted — either because Gemini stamped it during ingestion
 * (qEloSource === 'gem-stamped') or because the engine has accumulated enough
 * solves to consider it calibrated (qEloSource === 'learned' and
 * solveCount ≥ CALIBRATED_SOLVE_THRESHOLD).
 *
 *   K_user  = the standard chess-style K-factor for the subject ELO update.
 *   K_q     = tiny K-factor for the question qElo drift (we trust the stamp,
 *             so drift is intentionally tiny).
 *   STINGINESS_MULT = extra penalty on misfires (underdog upset only).
 *
 * The math is the canonical ELO update:
 *   rawSubjectDelta = K_user · (S − P_win) · timeMult   (S=1 for correct, 0 for wrong)
 *   qEloDrift      = K_q     · ((1 − S) − P_q_win)      (question also moves)
 * where P_win = 1 / (1 + 10^((Q − E) / 400)) is the user's expected win prob.
 * This naturally rewards upsets (low E beats high Q) and stingily rewards
 * favourites (high E beats low Q) without ad-hoc piecewise multipliers.
 */
export const ELO_GEM_STAMP_TUNING = {
    K_user: 32,                 // Subject ELO swing per solve
    K_q: 6,                     // qElo drift per solve (small — trust the stamp)
    misfireExtraMult: 1.4,      // Extra penalty on wrong solves on easier-than-you questions
    timeMin: 0.5,               // τ lower clamp
    physicsTauBuffer: 0.85,     // Mirror app.js legacy physics calculation buffer
    chemistrySlowThreshold: 1.25,
    chemistrySlowPenalty: 0.4,
    ceiling: 2999.99,           // Hard cap on subject ELO (matches existing cap)
};

/** Number of solves required before a legacy/uncalibrated qElo is trusted. */
export const CALIBRATED_SOLVE_THRESHOLD = 1;

// Per-chapter Practice Modes: Flow State vs Hardcore / Overclock
export const PRACTICE_MODES = ['standard', 'flow', 'hardcore'];

/**
 * Mode tuning constants. Drive BOTH:
 *   1. The picker's P_win window filter (which problems the mode surfaces)
 *   2. The reward deltas during calculateEloMigration (mode multipliers
 *      on the subject-ELO delta, on the escrow/legendary bonus, and on
 *      the time-curve inflection points).
 *
 * P_win math: P_win = 1 / (1 + 10^((Q − E) / 400))
 *   • Flow     Pwin 0.75 → 0.85  ≈ qElo in [userElo+50,  userElo+120]
 *   • Hardcore Pwin 0.35 → 0.50  ≈ qElo in [userElo+300, userElo+500]
 */
export const MODE_TUNING = {
    standard: {
        winsMultiplier: 1.0,
        lossMultiplier: 1.0,
        escrowBonusMultiplier: 1.0,
        winSweetSpot: 0.8,
        lossFastGrace: 0.5,
    },
    flow: {
        PwinMin: 0.75, PwinMax: 0.85,
        PwinFallbackMin: 0.65, PwinFallbackMax: 0.90,
        winsMultiplier: 1.0,
        lossMultiplier: 1.0,
        escrowBonusMultiplier: 1.0,
        winSweetSpot: 0.6,            // gentle fast bonus zone
        lossFastGrace: 0.5,
        label: '🎯 FLOW STATE',
    },
    hardcore: {
        PwinMin: 0.35, PwinMax: 0.50,
        PwinFallbackMin: 0.20, PwinFallbackMax: 0.65,
        minQeloFloor: 1800,
        winsMultiplier: 1.8,            // 1.8× subject-ELO payout on win
        lossMultiplier: 0.6,            // sympathy multiplier on underdog misfire
        escrowBonusMultiplier: 2.0,    // doubled legendary drop rate
        winSweetSpot: 0.45,
        lossFastGrace: 0.3,
        label: '⚡ HARDCORE / OVERCLOCK',
    },
};

/**
 * Step 1 — Friction Severity Weight (Wf)
 * Uses the worst (lowest) friction weight among selections.
 */
export function calculateFrictionWeight(frictionTypes) {
    if (!frictionTypes || frictionTypes.length === 0) return 0.60;
    const weights = frictionTypes.map(f => SR_FRICTION_WEIGHTS[f] ?? 0.60);
    return Math.min(...weights);
}

/**
 * Step 2 — Performance Quality (q), clamped [0.0, 5.0]
 *
 * q = (A × 3.0) + max(0.0, 2.0 − Rt)
 *   A  = autonomy score
 *   Rt = timeSpentMins / targetTimeMins
 */
export function calculatePerformanceQ(autonomy, timeSpentMins, targetTimeMins) {
    const A  = SR_AUTONOMY_SCORES[autonomy] ?? 0.5;
    const Rt = targetTimeMins > 0 ? timeSpentMins / targetTimeMins : 1.0;
    const q  = (A * 3.0) + Math.max(0.0, 2.0 - Rt);
    return Math.min(5.0, Math.max(0.0, q));
}

/**
 * Step 3 — Update Ease Factor (EF)
 *
 * EF_new = EF_current + (0.1 − (5.0 − q) × (0.08 + (5.0 − q) × 0.02))
 * Clamp: [1.3, 3.0]
 *
 * Correct answers (q >= 3.0) must NEVER lower EF — a correct-but-slow review
 * should not shorten the next interval.
 *
 * The 3.0 CEILING is deliberate and unifying: the practice-submit inline nudge
 * path (app.js) has always capped EF at 3.0, and memory.js's model documents
 * "[1.3, 3.0]" — only this canonical SM-2 path was uncapped, so vault items
 * could out-grow practice items on the same question and diverge scheduling.
 */
export function calculateNewEaseFactor(currentEF, performanceQ) {
    const qGap      = 5.0 - performanceQ;
    let adjustment  = 0.1 - qGap * (0.08 + qGap * 0.02);
    if (performanceQ >= 3.0) adjustment = Math.max(0, adjustment);
    const newEF     = currentEF + adjustment;
    return Math.min(3.0, Math.max(1.3, newEF));
}

/**
 * Step 4 — Compute Next Interval (I_next)
 *
 * Correct:
 *   I_current == 0 → 1 day
 *   I_current == 1 → 3 days
 *   else           → ceil(I_current × EF_new × Wf)
 *
 * Incorrect:
 *   max(1, floor(I_current × Wf))
 *
 * Interval growth uses a floor on the friction weight so even APPROACH-heavy
 * questions (Wf = 0.15) can eventually reach the mastered threshold (30d+);
 * the incorrect-answer compression path keeps the raw weight.
 */
const SR_MIN_GROWTH_WEIGHT = 0.35;

export function calculateNextInterval(currentInterval, result, newEaseFactor, frictionWeight) {
    currentInterval = Number(currentInterval);
    if (!isFinite(currentInterval) || currentInterval < 0) currentInterval = 0;
    if (result === 'correct') {
        if (currentInterval === 0) return 1;
        if (currentInterval === 1) return 3;
        const growthWf = Math.max(Number(frictionWeight) || 0.6, SR_MIN_GROWTH_WEIGHT);
        return Math.ceil(currentInterval * newEaseFactor * growthWf);
    } else {
        const shrinkWf = Number(frictionWeight) || 0.6;
        return Math.max(1, Math.floor(currentInterval * shrinkWf));
    }
}

/**
 * Master pipeline — runs all 4 SR steps and returns computed values.
 *
 * @param {Object} question  — question object from AppState.questionBank
 * @param {Object} attempt   — { result, autonomy, frictionTypes[], timeSpentMins }
 * @returns {{ newInterval, newEaseFactor, performanceQ, frictionWeight, nextReviewAt, isMastered }}
 */
export function computeSR(question, attempt) {
    // Coerce + guard: corrupt/legacy string or NaN inputs must never produce
    // an Invalid Date (which would crash submitPracticeLog at toISOString()).
    let currentInterval = Number(question.currentInterval ?? 0);
    if (!isFinite(currentInterval) || currentInterval < 0) currentInterval = 0;
    let currentEF = Number(question.easeFactor ?? 2.5);
    if (!isFinite(currentEF)) currentEF = 2.5;
    let targetTime = Number(question.targetTimeMins ?? 5);
    if (!isFinite(targetTime) || targetTime <= 0) targetTime = 5;

    const Wf = calculateFrictionWeight(attempt.frictionTypes);
    let q  = calculatePerformanceQ(attempt.autonomy, attempt.timeSpentMins, targetTime);
    if (!isFinite(q)) q = 0.5;
    const EF = calculateNewEaseFactor(currentEF, q);
    const In = calculateNextInterval(currentInterval, attempt.result, EF, Wf);
    const safeIn = isFinite(In) && In >= 0 ? In : 0;

    const nextReviewAt = new Date();
    nextReviewAt.setDate(nextReviewAt.getDate() + safeIn);

    const isMastered = safeIn > 30 && EF > 2.5 && attempt.result === 'correct';

    return {
        newInterval:     In,
        newEaseFactor:   Math.round(EF * 1000) / 1000,
        performanceQ:    Math.round(q * 100) / 100,
        frictionWeight:  Wf,
        nextReviewAt:    nextReviewAt.toISOString(),
        isMastered,
    };
}

/**
 * Derive a human-readable due status from a question's SR state.
 *
 * Returns: { status: 'ready'|'due_soon'|'scheduled'|'mastered', label: string, daysUntil: number }
 */
export function getDueStatus(question) {
    if (question.isMastered) {
        return { status: 'mastered', label: '💤 Mastered', daysUntil: Infinity };
    }

    const next = new Date(question.nextReviewAt || question.createdAt || Date.now());
    const now  = new Date();
    const diffMs = next.getTime() - now.getTime();
    const daysUntil = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (!isFinite(diffMs)) {
        // Corrupt/Invalid date — surface as due now rather than "Due in NaNd".
        return { status: 'ready', label: '🟢 Ready', daysUntil: 0 };
    }
    if (daysUntil <= 0) {
        return { status: 'ready', label: '🟢 Ready', daysUntil: 0 };
    }
    if (daysUntil <= 3) {
        return { status: 'due_soon', label: `⏳ Due in ${daysUntil}d`, daysUntil };
    }
    return { status: 'scheduled', label: `📅 Due in ${daysUntil}d`, daysUntil };
}

/**
 * Format a Date for tooltip display.
 */
export function formatSRDate(isoString) {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

/**
 * One-time migration: backfill SR fields onto every question in the bank
 * that doesn't have them yet.  Call once from initApp().
 */
export function migrateQuestionBankSR() {
    let dirty = false;
    for (const q of AppState.questionBank) {
        // Heal nullish AND non-finite values, not just `undefined`. A legitimate
        // JSON `null` (hand-edited backup, a cloud payload that stripped the
        // field, an export/import round-trip) survived this migration untouched,
        // and `Number(null) === 0` then rendered a physically impossible "EF
        // 0.00" on the card — the SM-2 engine floors at 1.3 — and sorted the
        // question FIRST in getLowestHealthQuestion, so corrupt data hijacked
        // Checkpoint lockdown. See the qElo row below, which already did this.
        if (q.currentInterval == null || !isFinite(Number(q.currentInterval)) || Number(q.currentInterval) < 0) { q.currentInterval = 0; dirty = true; }
        if (q.easeFactor      == null || !isFinite(Number(q.easeFactor)))      { q.easeFactor      = 2.5; dirty = true; }
        if (q.targetTimeMins  == null || !isFinite(Number(q.targetTimeMins)) || Number(q.targetTimeMins) <= 0) { q.targetTimeMins = 5; dirty = true; }
        if (q.isMastered      == null) { q.isMastered      = false; dirty = true; }
        if (!q.nextReviewAt || isNaN(new Date(q.nextReviewAt).getTime())) { q.nextReviewAt = new Date().toISOString(); dirty = true; }
        if (!Array.isArray(q.historyLogs)) { q.historyLogs = []; dirty = true; }
        // Attempt-log rows are rendered directly into card HTML, so a corrupt
        // element (null, or a non-object) must not survive into the renderer.
        let logsHealed = false;
        for (let i = q.historyLogs.length - 1; i >= 0; i--) {
            if (!q.historyLogs[i] || typeof q.historyLogs[i] !== 'object') { q.historyLogs.splice(i, 1); logsHealed = true; }
        }
        if (logsHealed) dirty = true;
        // ── Bound text-bloat: keep only the most recent attempt logs per
        // question (the UI renders the last 5 dots / reversed list anyway). ──
        if (q.historyLogs.length > 30) { q.historyLogs = q.historyLogs.slice(-30); dirty = true; }
        // ── Cognitive MMR: backfill the dynamic question difficulty rating
        // (qElo = Implied Difficulty Rating). Legacy questions default to
        // 1200; the engine retro-mutates this toward its true implied
        // difficulty on every subsequent attempt. isAnomaly flags questions
        // whose qElo shoots >600 pts past their chapter baseline so they are
        // dropped from normal Elo iteration filters. ──
        if (q.qElo === undefined || q.qElo === null) { q.qElo = 1200; dirty = true; }
        if (q.isAnomaly === undefined) { q.isAnomaly = false; dirty = true; }
        // ── NEW (pre-ELO schema, post-Cognitive MMR): provenance tracking.
        // qEloSource tells calculateEloMigration whether to use the legacy
        // R_perf warmup formula (uncalibrated) or the new delta-based reward
        // (gem-stamped | learned). solveCount flips an 'uncalibrated' question
        // to 'learned' once it crosses CALIBRATED_SOLVE_THRESHOLD solves —
        // the existing R_perf migration has produced enough signal at that
        // point that we can trust qElo and switch to the calibrated branch.
        if (q.qEloSource  === undefined) { q.qEloSource   = 'uncalibrated'; dirty = true; }
        if (q.qEloStampedBy === undefined) { q.qEloStampedBy = null; dirty = true; }
        if (q.qEloStampedAt === undefined) { q.qEloStampedAt = null; dirty = true; }
        if (typeof q.solveCount !== 'number') { q.solveCount = 0; dirty = true; }
        if (q.lastSolvedAt === undefined) { q.lastSolvedAt = null; dirty = true; }
        // ── No-regret skip ledger (Flow/Hardcore) ──
        // A skip is non-destructive: it only stamps these counters so the mode
        // picker can deprioritize the question. Elo/qElo/solveCount/status are
        // never touched by the skip action.
        if (typeof q.skips !== 'number') { q.skips = 0; dirty = true; }
        if (q.lastSkippedAt === undefined) { q.lastSkippedAt = null; dirty = true; }
        if (!Array.isArray(q.skipReasons)) { q.skipReasons = []; dirty = true; }
        if (q.modeRetired === undefined) { q.modeRetired = false; dirty = true; }
        if (q.incubatedAt === undefined) { q.incubatedAt = null; dirty = true; }
        if (q.incubateUntil === undefined) { q.incubateUntil = null; dirty = true; }
        if (typeof q._hbIncubateAdvanceRatio !== 'number' || !isFinite(q._hbIncubateAdvanceRatio)) { q._hbIncubateAdvanceRatio = 0; dirty = true; }
        if (q._hbAnswerPeeked === undefined) { q._hbAnswerPeeked = false; dirty = true; }
        if (q._hbBlitzFailedDay === undefined) { q._hbBlitzFailedDay = null; dirty = true; }
        if (q._hbManualVaultEntry === undefined) { q._hbManualVaultEntry = false; dirty = true; }
        // Anti-cheat flags populated by processGemTextDump on ingest.
        if (q.stampBatchSuspiciousDistribution === undefined) { q.stampBatchSuspiciousDistribution = false; dirty = true; }
        if (q.stampBatchSuspiciousStdev === undefined) { q.stampBatchSuspiciousStdev = false; dirty = true; }
        // Carry over the canonical tags field so qElo picker can filter later.
        if (!Array.isArray(q.tags)) { q.tags = []; dirty = true; }
        // ── Memory Kernel v2 backfill (additive-only): stability / difficultyD /
        // reps / lapses derived from legacy SR state. Legacy fields are never
        // touched — see memory.js backfillMemoryFields. ──
        try { if (backfillMemoryFields(q)) dirty = true; } catch (_) { /* never block boot */ }
        // ── Cognitive Cortex v3 backfill (additive-only): createdAt derived
        // from the earliest attempt → lastSolvedAt → lastReviewedAt chain so
        // age-at-solve priors work on pre-cortex data. Idempotent. ──
        try { if (migrateCortexFields(q)) dirty = true; } catch (_) { /* never block boot */ }
    }
    if (dirty) saveAllAsync().catch(console.error);
}

// ==================== CLOUD INFRASTRUCTURE (G-DRIVE) ====================
export const MODEL_FALLBACK = ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"];
export const CLIENT_ID = '463564668669-2vplpgdd8li1kn47f65f1d0t1q3bb57p.apps.googleusercontent.com';
export const SCOPES = 'https://www.googleapis.com/auth/drive.file';

let syncIntervalId = null;

export function waitForDriveToken(callback) {
    if (AppState.driveAccessToken) {
        callback();
    } else {
        let attempts = 0;
        const interval = setInterval(() => {
            attempts++;
            if (AppState.driveAccessToken) {
                clearInterval(interval);
                callback();
            } else if (attempts > 20) {
                clearInterval(interval);
                console.warn('Drive token never arrived – lazy loading aborted');
            }
        }, 500);
    }
}

export function handleDriveAuth() {
    return;
}

export async function handleAuthExpiry() {
    await idbRemove('jeemax_drive_token');
    AppState.driveAccessToken = null;
    AppState.cloudFolderId = null;

    document.getElementById('btn-drive-auth').style.display = 'inline-block';
    document.getElementById('drive-status').style.display = 'none';

    const subText = document.getElementById('sync-sub-text');
    if (subText) {
        subText.textContent = "Session Expired. Reconnect Drive.";
        subText.style.color = "var(--glow-red)";
    }
    hideLoading();
}

// ==================== UTILITY FUNCTIONS ====================
export function cleanAndParseJson(rawText) {
    let sanitized = rawText.replace(/```json|```/g, '').trim();
    // ── Bare-backslash LaTeX corruption repair ───────────────────────────────
    // Gemini dumps routinely emit single-backslash LaTeX inside JSON strings
    // (`"\frac{1}{2}"`). JSON.parse does NOT reject that — it silently maps
    // `\f` → form-feed, `\t` → tab, `\b` → backspace, `\r` → CR, so `\frac`
    // arrives as "\f" + "rac" and the math is mangled beyond repair. This is
    // exactly why the same dump renders fine in the Gemini app (which never
    // JSON-decodes it) but comes out broken here.
    //
    // Strategy: parse the raw text CLEAN first — valid dumps keep their real
    // `\n` newlines untouched. If any decoded value carries a control char
    // that clean question text never contains (form-feed / backspace / tab /
    // CR), the dump was silently corrupted → re-parse with bare backslashes
    // pre-doubled before b/f/n/r/t/u macro starts. Properly escaped `\\frac`
    // and real `\n` / `\u0041` escapes are never touched; the `\n`+Capital
    // literal artifact this can create is healed downstream by repairLatex's
    // `\n`→newline rule.
    //
    // NOTE: the corruption check + re-parse is whole-document by design — a
    // single stray control char anywhere re-runs preEscape over every string.
    // It only fires on already-corrupted dumps, so the cost is bounded. Do NOT
    // add `\n` to the corruption class: real newlines are legitimate in clean
    // dumps, and `\neq`-corruption (`\n`+eq) is indistinguishable from a real
    // newline at the raw-text level — it is the one macro that may still
    // degrade silently in single-backslash dumps.
    const hasCorruption = (val) => {
        if (typeof val === 'string') return /[\x08\x0c\t\r]/.test(val);
        if (Array.isArray(val)) return val.some(hasCorruption);
        if (val && typeof val === 'object') return Object.keys(val).some(k => hasCorruption(val[k]));
        return false;
    };
    const preEscape = (s) => s.replace(/(^|[^\\])\\([bfnrtu])(?=[a-zA-Z])/g, '$1\\\\$2');
    try {
        const parsed = JSON.parse(sanitized);
        if (!hasCorruption(parsed)) return parsed;
        return JSON.parse(preEscape(sanitized));
    } catch (initialError) {
        try {
            // Fallback for genuinely invalid JSON: pre-escape macro starts
            // (so `\underbrace` etc. survive), then normalize CONTIGUOUS
            // backslash runs as a whole. The old single-slash regex matched
            // only the second slash of a valid pair (`\\iff` → `\\\iff`) and
            // turned valid JSON into invalid JSON. Even-length runs are
            // already validly paired (`\\iff`, `\\{`, `\\}`, `\\\\`), so they
            // pass through; only an ODD run whose trailing slash does not
            // begin a valid JSON escape gets one extra slash.
            const normalizeBackslashRuns = (s) => preEscape(s).replace(/(\\+)([\s\S])/g, (match, slashes, next) => {
                if (slashes.length % 2 === 0) return match;
                if (/^["\\\/bfnrtu]$/.test(next)) return match;
                return slashes + '\\' + next;
            });
            return JSON.parse(normalizeBackslashRuns(sanitized));
        } catch (secondaryError) {
            throw new Error("Unable to parse JSON: " + secondaryError.message);
        }
    }
}

// ==================== DETERMINISTIC LATEX REPAIR ====================
// LLMs are statistically unable to count backslashes, so this is the code-side
// safety net that runs on EVERY string field at ingestion and on existing rows
// at load (see _repairQuestionBank) and cloud/tab adoption (see _healAdoptedQ).
// It is idempotent: already-correct input passes through unchanged, so it is
// safe to run repeatedly.
//
// NOTE: All regexes here MUST stay lookbehind-free (`(?<!` / `(?<=` throw a
// SyntaxError on Safari < 16.4 / older iPads).
//
// Responsibilities (code eliminates what the prompt can only reduce):
//   1. Unicode math glyphs → LaTeX commands (LATEX_UNICODE_MAP).
//   2. Literal "\nList"-style string escapes → real newlines.
//   3. Over-escaped macro names/braces (`\\frac`, `\\{`) → `\frac`, `\{`.
//   4. Unsupported KaTeX environments (`align`, `equation`, `eqnarray`,
//      `gather`, `flalign`, `multline`) → `aligned`.
//   5. Context-aware `\\ ` vs `\ ` handling:
//      - Inside inline math (`$...$`, `\(...\)`) outside row environments,
//        `\\ ` (spurious newline, often from an earlier `\ ` doubling) is
//        healed back to `\ ` so units/tokens stay inline.
//      - Inside display math (`$$...$$`, `\[...\]`), `\\ ` before SI/chem
//        unit macros (`\text{dm}`, `\text{mol}`, `\text{kJ/mol}`, `\Omega`,
//        etc.) is healed to `\ `, while real display line breaks (`\\ `) are
//        preserved.
//      - Inside multi-row environments (`pmatrix`, `cases`, `aligned`, etc.),
//        unit `\\ ` artifacts are healed to `\ `, while real `\\` row breaks
//        are preserved and genuinely collapsed row breaks (`\1`, `\-3`, or
//        `\ ` inside matrix/multi-column envs lacking any `\\`) are repaired.
const LATEX_UNICODE_MAP = {
    '≠': '\\neq',
    '≢': '\\neq',
    '≤': '\\le',
    '≥': '\\ge',
    '±': '\\pm',
    '×': '\\times',
    '∞': '\\infty',
    '≡': '\\equiv',
    '→': '\\to',
    '°': '\\degree',
    'µ': '\\text{μ}',
};

const ROW_ENV_RE = /^(?:(?:p|b|B|v|V|small)?matrix|array|r?cases|aligned(?:at)?|align(?:at)?\*?|gathered|gather\*?|split|flalign\*?|multline\*?|eqnarray\*?|equation\*?|sub(?:stack|array))$/;
const MATRIX_LIKE_ENV_RE = /^(?:p|b|B|v|V|small)?matrix$|^array$|^r?cases$|^sub(?:stack|array)$/;
const UNIT_TOKEN_RE = /^(?:dm|cm|mm|km|nm|pm|fm|µm|μm|Å|mol|mmol|kmol|kg|mg|µg|μg|kJ|MJ|mJ|kW|MW|mW|kPa|MPa|GPa|hPa|kHz|MHz|GHz|Hz|mL|dL|cL|kV|mV|µV|μV|mA|µA|μA|mT|µT|μT|kN|mN|kΩ|MΩ|Ω|cal|kcal|atm|bar|torr|mmHg|Pa|eV|MeV|GeV|keV|rad|sr|deg|min|hr|hrs|sec|amu|Da|ppm|ppb|rpm|Wb|Bq|Gy|Sv|lm|lx|cd|N|J|W|V|A|C|F|H|T|S|K|L|M|g|m|s|h|u|°C|°F|%)(?:\^(?:\{-?\d+\}|-?\d+)|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+)?$/;

function _isUnitTextArg(content) {
    if (typeof content !== 'string') return false;
    const trimmed = content.trim();
    if (!trimmed || trimmed.length > 48) return false;
    const tokens = trimmed.split(/[\s/·⋅*]+/).filter(Boolean);
    if (tokens.length === 0) return false;
    for (let i = 0; i < tokens.length; i++) {
        if (!UNIT_TOKEN_RE.test(tokens[i])) return false;
    }
    return true;
}

function _healUnitDoubleBackslashSpace(seg) {
    if (typeof seg !== 'string' || seg.indexOf('\\\\') === -1) return seg;
    return seg
        .replace(/(\\+)([ \t]+)(\\(?:text|mathrm|rm|textrm|mathsf|mathbf|operatorname)\{((?:[^{}]|\{[^}]*\})*)\})/g, (m, slashes, ws, macro, inner) => {
            if (slashes.length !== 2) return m;
            return _isUnitTextArg(inner) ? ('\\' + ws + macro) : m;
        })
        .replace(/(\\+)([ \t]+)(?=\\(?:Omega|mu|degree|circ|AA)\b|\\%|\^\\circ|\^\\degree)/g, (m, slashes, ws) => {
            return slashes.length === 2 ? ('\\' + ws) : m;
        });
}

function _healInlineDoubleBackslashSpace(seg) {
    if (typeof seg !== 'string' || seg.indexOf('\\\\') === -1) return seg;
    return seg.replace(/(\\+)(?=[ \t])/g, (m, slashes) => (slashes.length === 2 ? '\\' : m));
}

function _healProseBareUnitSlash(seg) {
    if (typeof seg !== 'string' || seg.indexOf('\\\\') === -1) return seg;
    return seg.replace(/(\\+)(?=[ \t]+\\(?:text|mathrm|rm|textrm|mathsf|mathbf|operatorname|Omega|mu|circ|degree|times|cdot|pm|le|ge|neq|to|frac)\b)/g, (m, slashes) => {
        return slashes.length === 2 ? '' : m;
    });
}

function _repairRowEnvOwnText(parts, envName) {
    const joined = parts.join('');
    const hasRowBreak = /\\\\/.test(joined);
    const ampMatches = joined.match(/&/g);
    const ampCount = ampMatches ? ampMatches.length : 0;
    const repairSpaces = !hasRowBreak && (MATRIX_LIKE_ENV_RE.test(envName) || ampCount >= 2);
    return parts.map(part => {
        let fixed = _healUnitDoubleBackslashSpace(part)
            .replace(/(\\+)(?=[\d\-\r\n])/g, (m, slashes) => (slashes.length === 1 ? '\\\\' : m));
        if (repairSpaces) {
            fixed = fixed.replace(/(\\+)(?=[ \t]+(?!\\(?:text|mathrm|rm|textrm|mathsf|mathbf|operatorname|si|unit)\b))/g, (m, slashes) => (slashes.length === 1 ? '\\\\' : m));
        }
        return fixed;
    });
}

function _processEnvsInSegment(seg, transformOutside) {
    if (typeof seg !== 'string' || !seg) return seg;
    if (seg.indexOf('\\begin{') === -1) return transformOutside(seg);

    // Split `seg` into alternating outside-text gaps and outermost
    // `\begin{env}...\end{env}` blocks (nesting-aware so a nested `\begin{cases}`
    // never closes an outer `\begin{aligned}`).
    const openRe = /\\begin\{([^}]*)\}/g;
    const chunks = [];
    let cursor = 0;
    let om;
    while ((om = openRe.exec(seg)) !== null) {
        if (om.index < cursor) continue;
        let depth = 1;
        const scan = /\\begin\{([^}]*)\}|\\end\{([^}]*)\}/g;
        scan.lastIndex = om.index + om[0].length;
        let sm;
        let closeStart = -1;
        let closeEnd = -1;
        while ((sm = scan.exec(seg)) !== null) {
            if (sm[1] !== undefined) {
                depth++;
            } else {
                depth--;
                if (depth === 0) {
                    closeStart = sm.index;
                    closeEnd = sm.index + sm[0].length;
                    break;
                }
            }
        }
        if (closeStart === -1) break;

        if (om.index > cursor) {
            chunks.push({ isEnv: false, text: seg.slice(cursor, om.index) });
        }
        const envName = om[1];
        const openTag = om[0];
        const inner = seg.slice(om.index + openTag.length, closeStart);
        const closeTag = seg.slice(closeStart, closeEnd);

        // Recurse on `inner` first to handle any nested environments, then
        // apply this environment's own-text transform over its non-nested chunks.
        let processedInner;
        if (ROW_ENV_RE.test(envName)) {
            processedInner = _processEnvInnerWithRowRepair(inner, envName);
        } else {
            processedInner = _processEnvsInSegment(inner, _healUnitDoubleBackslashSpace);
        }
        chunks.push({ isEnv: true, text: openTag + processedInner + closeTag });
        cursor = closeEnd;
        openRe.lastIndex = closeEnd;
    }
    if (cursor < seg.length) {
        chunks.push({ isEnv: false, text: seg.slice(cursor) });
    }
    return chunks.map(c => (c.isEnv ? c.text : transformOutside(c.text))).join('');
}

function _processEnvInnerWithRowRepair(inner, envName) {
    if (inner.indexOf('\\begin{') === -1) {
        return _repairRowEnvOwnText([inner], envName)[0];
    }
    const openRe = /\\begin\{([^}]*)\}/g;
    const segments = [];
    const ownIndices = [];
    let cursor = 0;
    let om;
    while ((om = openRe.exec(inner)) !== null) {
        if (om.index < cursor) continue;
        let depth = 1;
        const scan = /\\begin\{([^}]*)\}|\\end\{([^}]*)\}/g;
        scan.lastIndex = om.index + om[0].length;
        let sm;
        let closeStart = -1;
        let closeEnd = -1;
        while ((sm = scan.exec(inner)) !== null) {
            if (sm[1] !== undefined) depth++;
            else {
                depth--;
                if (depth === 0) {
                    closeStart = sm.index;
                    closeEnd = sm.index + sm[0].length;
                    break;
                }
            }
        }
        if (closeStart === -1) break;
        if (om.index > cursor) {
            ownIndices.push(segments.length);
            segments.push(inner.slice(cursor, om.index));
        }
        const nestedEnv = om[1];
        const openTag = om[0];
        const nestedInner = inner.slice(om.index + openTag.length, closeStart);
        const closeTag = inner.slice(closeStart, closeEnd);
        const processedNested = ROW_ENV_RE.test(nestedEnv)
            ? _processEnvInnerWithRowRepair(nestedInner, nestedEnv)
            : _processEnvsInSegment(nestedInner, _healUnitDoubleBackslashSpace);
        segments.push(openTag + processedNested + closeTag);
        cursor = closeEnd;
        openRe.lastIndex = closeEnd;
    }
    if (cursor < inner.length) {
        ownIndices.push(segments.length);
        segments.push(inner.slice(cursor));
    }
    const repairedOwn = _repairRowEnvOwnText(ownIndices.map(idx => segments[idx]), envName);
    for (let i = 0; i < ownIndices.length; i++) {
        segments[ownIndices[i]] = repairedOwn[i];
    }
    return segments.join('');
}

/**
 * Render-time defensive pass for inline KaTeX expressions (`$...$`, `\(...\)`).
 * Collapses spurious `\\ ` newlines back to `\ ` outside row environments
 * while preserving `\\` row separators inside nested `\begin{cases}` /
 * `\begin{pmatrix}` / `\begin{aligned}` etc.
 */
export function sanitizeInlineMathExpr(expr) {
    if (typeof expr !== 'string' || expr.indexOf('\\\\') === -1) return expr;
    return _processEnvsInSegment(expr, _healInlineDoubleBackslashSpace);
}

export function repairLatex(s) {
    if (typeof s !== 'string') return s;
    const normalized = s
        // Unicode first so the backslashes it introduces (\times, \neq) sit
        // before a LETTER.
        .replace(/[≠≢≤≥±×∞≡→°µ]/g, (c) => LATEX_UNICODE_MAP[c] || c)
        .replace(/\\n(?=[A-Z])/g, '\n')
        // Surviving double-backslash artifacts before macro names / braces
        // (`\\frac`, `\\{`, `\\}`) are normalized to a single backslash. Real
        // row breaks (`\\ `, `\\[4pt]`, `\\\n`) are untouched because their
        // next character is not a letter or brace.
        .replace(/\\\\(?=[a-zA-Z{}])/g, '\\')
        // KaTeX has no align/equation/eqnarray/gather environments — Gemini
        // dumps love them, and KaTeX renders the env name as red raw source.
        // Normalize to `aligned` BEFORE environment scanning so row-env rules
        // apply uniformly.
        .replace(/\\begin\{(align|equation|eqnarray|gather|flalign|multline)\*?\}/g, '\\begin{aligned}')
        .replace(/\\end\{(align|equation|eqnarray|gather|flalign|multline)\*?\}/g, '\\end{aligned}');

    const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\$]+)\$|\\\(([\s\S]+?)\\\)/g;
    let out = '';
    let last = 0;
    let m;
    while ((m = MATH.exec(normalized)) !== null) {
        if (m.index > last) {
            out += _processEnvsInSegment(normalized.slice(last, m.index), _healProseBareUnitSlash);
        }
        const dbl = m[1], brk = m[2], inl = m[3], paren = m[4];
        if (dbl !== undefined) {
            out += '$$' + _processEnvsInSegment(dbl, _healUnitDoubleBackslashSpace) + '$$';
        } else if (brk !== undefined) {
            out += '\\[' + _processEnvsInSegment(brk, _healUnitDoubleBackslashSpace) + '\\]';
        } else if (inl !== undefined) {
            out += '$' + _processEnvsInSegment(inl, _healInlineDoubleBackslashSpace) + '$';
        } else if (paren !== undefined) {
            out += '\\(' + _processEnvsInSegment(paren, _healInlineDoubleBackslashSpace) + '\\)';
        } else {
            out += m[0];
        }
        last = m.index + m[0].length;
    }
    if (last < normalized.length) {
        out += _processEnvsInSegment(normalized.slice(last), _healProseBareUnitSlash);
    }
    return out;
}

/**
 * Belt-and-suspenders math validator. Renders every `$...$` segment through
 * KaTeX with throwOnError; returns false if ANY segment fails AFTER repair.
 * Non-blocking by design — callers flag the row instead of aborting ingestion,
 * because KaTeX is loaded asynchronously by the watchdog and may not be present
 * at ingest time (guarded here by the window.katex check).
 */
export function mathOk(s) {
    if (typeof s !== 'string' || !s) return true;
    if (typeof window === 'undefined' || typeof window.katex !== 'object' || !window.katex.renderToString) return true;
    const render = (body) => {
        try { window.katex.renderToString(body, { throwOnError: true }); return true; }
        catch (_) { return false; }
    };
    // (1) every delimited segment must render
    const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^\$]+)\$|\\\(([\s\S]+?)\\\)/g;
    let m;
    while ((m = MATH.exec(s)) !== null) {
        const body = m[1] || m[2] || m[3] || m[4];
        if (body !== undefined && body !== '' && !render(body)) return false;
    }
    // (2) every BARE \begin{env}...\end{env} (outside any delimiter) must
    //     render, mirroring the render-time _wrapBareLatex environment wrap.
    const inMath = new Array(s.length).fill(false);
    MATH.lastIndex = 0;
    while ((m = MATH.exec(s)) !== null) { for (let k = m.index; k < m.index + m[0].length; k++) inMath[k] = true; }
    const openRe = /\\begin\{([^}]*)\}/g;
    let om;
    while ((om = openRe.exec(s)) !== null) {
        if (inMath[om.index]) continue;
        let depth = 1;
        const scan = /\\begin\{([^}]*)\}|\\end\{([^}]*)\}/g;
        scan.lastIndex = om.index + om[0].length;
        let sm, endIdx = -1;
        while ((sm = scan.exec(s)) !== null) {
            if (sm[1] !== undefined) { depth++; }
            else { depth--; if (depth === 0) { endIdx = sm.index; break; } }
        }
        if (endIdx !== -1) {
            const closeRe = /\\end\{([^}]*)\}/.exec(s.slice(endIdx));
            const end = endIdx + (closeRe ? closeRe[0].length : 2);
            if (!render(s.slice(om.index, end))) return false;
        }
    }
    return true;
}

export async function callGeminiWithFallback(apiKey, prompt, imageBase64Data, mimeType, statusCallback, isJson) {
    let lastError = null;
    for (let model of MODEL_FALLBACK) {
        try {
            if (statusCallback) statusCallback(`Trying model: ${model}...`);
            const parts = [{ text: prompt }];
            if (imageBase64Data && mimeType) parts.push({ inline_data: { mime_type: mimeType,
                    data: imageBase64Data.split(',')[1] } });
            const payload = { contents: [{ parts }] };
            if (isJson) payload.generationConfig = { responseMimeType: "application/json",
                temperature: 0.0 };
            const response = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!response.ok) throw new Error(`${model} failed (${response.status})`);
            const data = await response.json();
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!text) throw new Error(`${model} returned empty response`);
            if (statusCallback) statusCallback(`✅ Used model: ${model}`);
            return { text, model };
        } catch (err) { lastError = err; if (statusCallback) statusCallback(
                `⚠️ ${model} failed, trying next...`); }
    }
    throw new Error(`All models failed. Last error: ${lastError?.message}`);
}

export async function cropImageFromBBox(originalDataUrl, bbox) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const width = img.width, height = img.height;
            const x = bbox.x * width, y = bbox.y * height,
                  w = bbox.w * width, h = bbox.h * height;
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
            resolve(canvas.toDataURL('image/png'));
        };
        // A failed decode (oversized/corrupt crop, memory pressure) must
        // settle the promise — a permanently-pending promise hung the spinner
        // forever with no recovery path.
        img.onerror = () => resolve(null);
        img.src = originalDataUrl;
    });
}

// Quotes are escaped too: this helper also builds double-quoted HTML attribute
// values (e.g. value="${escapeHtml(answerDisplay)}"), where a raw " in
// ingested Gemini/user text would terminate the attribute and inject markup.
// Null/undefined-safe: a bare `str.replace` threw on any nullish argument.
export function escapeHtml(str) { return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]); }

export function escapeAttribute(str) {
  return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
}

let loadingTimeout = null;

export function showLoading(msg) {
    document.getElementById('loading-text').innerText = msg;
    document.getElementById('loading-overlay').classList.add('active');
    clearTimeout(loadingTimeout);
    loadingTimeout = setTimeout(() => {
        console.warn('⚠️ Loading overlay auto-hidden after 10s (possible hang)');
        hideLoading();
    }, 10000);
}

export function hideLoading() {
    clearTimeout(loadingTimeout);
    document.getElementById('loading-overlay').classList.remove('active');
}

export function readFileAsBase64(file) {
    return new Promise((resolve, reject) => { let r = new FileReader();
        r.onload = e => resolve(e.target.result);
        r.onerror = reject;
        r.readAsDataURL(file); });
}

export function formatTime(sec) {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

export function formatStudyDuration(totalSecs) {
    totalSecs = Math.max(0, totalSecs || 0);
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

// ==================== DATA PERSISTENCE ====================
// ── Save coalescing ────────────────────────────────────────────────────────
// Every solve fires multiple full-bank commits back-to-back (changeCount →
// saveAllAsync, practiceSubmit → saveAllAsync, …), each serializing the
// ENTIRE bank (every question × up to 30 history logs) to IndexedDB. As the
// bank grows that per-solve cost grows with it. All saveAllAsync() calls
// landing within one trailing 600ms window now share a single commit;
// `await saveAllAsync()` still resolves only after the real commit lands, so
// durability semantics are unchanged. pagehide / visibility-hidden flush the
// tail so a burst is never lost when leaving the page.
let _saveTimer = null;
let _saveBatch = null;
let _saveBatchResolve = null;
let _saveBatchReject = null;
let _saveChain = Promise.resolve();

// ── Wipe-propagation latch (set by loadDataAsync on a failed boot read) ──
// While set, every full-bank persistence commit is refused: the in-memory
// state was never populated, so committing it would overwrite good rows on
// disk with an empty bank. The banner already tells the user data won't
// survive; this guarantees it also can't be silently DESTROYED.
let _degradedBootRead = false;
let _degradedBlockWarned = false;
export function isDegradedBoot() {
    return _degradedBootRead;
}

export function saveAllAsync() {
    if (!_saveTimer) {
        _saveBatch = new Promise((resolve, reject) => {
            _saveBatchResolve = resolve;
            _saveBatchReject = reject;
        });
        _saveTimer = setTimeout(_commitCoalescedSave, 600);
    }
    return _saveBatch;
}

function _commitCoalescedSave() {
    _saveTimer = null;
    const resolve = _saveBatchResolve, reject = _saveBatchReject;
    _saveBatchResolve = null;
    _saveBatchReject = null;
    // Serialize commits; a failed commit must never wedge the chain and block
    // all future saves.
    _saveChain = _saveChain
        .catch(() => {})
        .then(() => _doSaveAll())
        .then(() => { if (resolve) resolve(); }, (e) => { if (reject) reject(e); });
}

/** Force any pending coalesced save to commit immediately. */
export function flushSaves() {
    if (_saveTimer) {
        clearTimeout(_saveTimer);
        _commitCoalescedSave();
    }
    return _saveBatch || Promise.resolve();
}

try {
    window.addEventListener('pagehide', () => { flushSaves().catch(() => {}); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves().catch(() => {}); });
} catch (_) {}

async function _doSaveAll() {
    // ── Wipe-propagation guard: never commit a gutted in-memory state ──
    if (_degradedBootRead) {
        if (!_degradedBlockWarned) {
            _degradedBlockWarned = true;
            console.error('[storage] Save blocked: boot read failed earlier this session — refusing to overwrite stored data with an empty state. Reload once storage is available.');
        }
        return; // resolve "successfully" so callers/flushes never wedge
    }
    // Persist the bank WITHOUT inline images (kept in the bounded image cache)
    // so every save is a small text-only payload — this was the intent of
    // `lightweightBank`; the previous code saved the image-laden bank instead,
    // which serialized megabytes of base64 on every solve / pomodoro tick.
    // Multi-tab guard: pull in sibling-tab question updates for questions we
    // did NOT touch ourselves, so our full-bank write can't erase them.
    if (_foreignCommitPending) {
        _foreignCommitPending = false;
        await _adoptForeignBankUpdates();
    }

    // Clone ONLY questions that still carry inline images — the vault keeps
    // images out of the bank, so the steady-state save spreads nothing at all
    // (IDB structured-clones at put() time, so sharing refs here is safe).
    const lightweightBank = AppState.questionBank.map(q =>
        ((q && q.imageDataUrl == null && q.diagramImageUrl == null) ? q
            : { ...q, imageDataUrl: null, diagramImageUrl: null }));

    // ── Single-transaction commit: ~15 sequential IDB transactions used to
    //    fire per save; now one commit. The image vault is signature-gated
    //    separately below (only rewrites when an image actually changed). ──
    const entries = [];
    entries.push(['jeemax_question_bank', lightweightBank]);
    entries.push(['jeemax_chapters', AppState.chapters]);
    entries.push(['jeemax_solved', solved]);
    entries.push(['jeemax_study_secs', studySecs]);
    entries.push(['jeemax_bounty', AppState.bounty]);
    // ── Hydrate Cognitive MMR / Elo Matrix (subject + global meta-MMR) ──
    // rd: Glicko-lite rating deviation per subject (Elo v2) rides along so
    // uncertainty survives reloads instead of resetting to "young rating".
    entries.push(['jeemax_elo', {
        physics:   AppState.elo.physics   ?? 1200,
        chemistry: AppState.elo.chemistry ?? 1200,
        maths:     AppState.elo.maths     ?? 1200,
        global:    AppState.elo.global    ?? 1200,
        rd: (AppState.elo.rd && typeof AppState.elo.rd === 'object') ? AppState.elo.rd : {},
    }]);
    entries.push(['jeemax_elo_updated_at', Number(AppState.eloUpdatedAt) || 0]);
    entries.push(['jeemax_practice_mode', AppState.practiceFlowMode || 'standard']);
    entries.push(['jeemax_flow_slider', clampFlowValue(AppState.flowSlider)]);
    entries.push(['jeemax_flow_slider_visible', AppState.flowSliderVisible === true]);
    // ── Long-lived stat state that used to be MEMORY-ONLY (every reload wiped
    //    it back to zero, so these stats only ever reflected the current
    //    session): Brier calibration history · chapter ability θ_c · chapter
    //    weights (AI-stamped + user overrides) · mock papers + focus mass. ──
    const _isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    entries.push(['jeemax_calibration_log', Array.isArray(AppState.calibrationLog) ? AppState.calibrationLog : []]);
    entries.push(['jeemax_chapter_theta', _isObj(AppState.chapterTheta) ? AppState.chapterTheta : {}]);
    entries.push(['jeemax_chapter_weights_ai', _isObj(AppState.chapterWeights) ? AppState.chapterWeights : {}]);
    entries.push(['jeemax_chapter_weights_user', _isObj(AppState.userChapterWeights) ? AppState.userChapterWeights : {}]);
    entries.push(['jeemax_mocks', Array.isArray(AppState.mocks) ? AppState.mocks : []]);
    entries.push(['jeemax_mock_focus', _isObj(AppState.mockFocus) ? AppState.mockFocus : {}]);
    // Target exam date (YYYY-MM-DD) — validated so a corrupt value can never persist.
    entries.push(['jeemax_exam_date', (typeof AppState.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(AppState.examDate) && !isNaN(new Date(AppState.examDate).getTime())) ? AppState.examDate : null]);
    // Guarded DOM read: a missing element used to throw mid-commit and
    // reject the ENTIRE save transaction (every key, not just the username).
    entries.push(['jeemax_username', (document.getElementById('display-username') || {}).textContent || AppState.username || 'Grindset']);
    entries.push(['bounty_data', AppState.bounty]);

    // Persist error resolution targets under separate keys
    entries.push(['baseErrPhys', baseErrorTargets.physics]);
    entries.push(['baseErrChem', baseErrorTargets.chemistry]);
    entries.push(['baseErrMath', baseErrorTargets.maths]);

    entries.push(['jeemax_profile_pic', AppState.profilePicData || null]);
    entries.push(['jeemax_profile_meta', (AppState.profileMediaMeta && typeof AppState.profileMediaMeta === 'object')
        ? { pfpDriveId: AppState.profileMediaMeta.pfpDriveId || null, pfpUpdatedAt: Number(AppState.profileMediaMeta.pfpUpdatedAt) || 0 }
        : { pfpDriveId: null, pfpUpdatedAt: 0 }]);
    entries.push(['jeemax_personal_plates_v1', Array.isArray(AppState.personalPlates) ? AppState.personalPlates.slice(0, 5) : []]);
    entries.push(['jeemax_plates_updated_at', Number(AppState.personalPlatesUpdatedAt) || 0]);

    await idbSetMany(entries);

    // Baseline for the next multi-tab adoption pass: this commit is now the
    // newest known state of every question this tab holds.
    _captureBankSigs();

    // Only touch the image vault when its signature actually changed. A vault
    // failure (quota) must NOT stall the ledger, cloud sync or the multi-tab
    // broadcast — the stale signature makes the next save retry the vault.
    try {
        await persistImageCacheIfChanged();
    } catch (e) {
        console.error('image vault persist failed:', e);
    }
    await updateDailyHistory();

    // ── Bump the app-wide "data changed" counter so memoized derivations
    //    (nav rings / badges) can invalidate instantly instead of polling. ──
    try { window.__jmaxDataDirty = (window.__jmaxDataDirty || 0) + 1; } catch (_) {}

    if (typeof AppState.driveAccessToken !== 'undefined' && AppState.driveAccessToken) {
        syncStateToCloud();
    }

    // Tell sibling tabs a commit landed so they can merge counters/ids
    // (multi-tab reconciliation — audit item [11]).
    _broadcastTabSaved();
}

/**
 * One-time defensive repair for banked questions that can never be valid
 * as stored (legacy ingestion bugs):
 *   1. type 'mcq' with NO options — an impossible state. The old parser
 *      comma-split free-text answers ("(a) ..., (b)(i) ...") into arrays and
 *      forced type='mcq', which rendered a "Reveal Answer" button while
 *      practiceSubmit demanded an option selection. Downgrade to 'text' so
 *      every flow (practice modal, matrix drawer, checkpoint) treats them as
 *      self-report instead of blocking on a selection that can't exist.
 *   2. Array answers with NO options — arrays only mean anything for
 *      multi-correct MCQs (which always carry options). Collapse back to a
 *      single joined string so checkpoint's getQuestionMode can't take the
 *      'multi' branch with zero options to render.
 * Type values are also lower-cased so exotic casing ("MCQ", "Text") can never
 * bypass the canonical 'mcq'/'numeric'/'text' checks.
 *
 * Idempotent and non-destructive: valid questions (mcq+options, arrays with
 * options, numeric, subjective, etc.) are never touched. Runs at every cold
 * load; the repaired shape persists on the next save.
 */
function _repairQuestionLatexFields(q) {
    if (!q || typeof q !== 'object') return;
    // ── Deterministic LaTeX repair migration ──────────────────────────
    // Heals old batches (broken matrix row breaks, spurious `\\ ` inline
    // unit breaks, literal "\nList", and raw unicode math glyphs) WITHOUT
    // re-stamping. Idempotent — already correct fields pass through
    // untouched. Persists on the next save.
    for (const field of ['extractedText', 'correctAnswer', 'solution', 'hint']) {
        if (typeof q[field] === 'string') q[field] = repairLatex(q[field]);
    }
    if (Array.isArray(q.correctAnswer)) {
        for (let i = 0; i < q.correctAnswer.length; i++) {
            if (typeof q.correctAnswer[i] === 'string') q.correctAnswer[i] = repairLatex(q.correctAnswer[i]);
        }
    }
    if (Array.isArray(q.options)) {
        for (let i = 0; i < q.options.length; i++) {
            if (typeof q.options[i] === 'string') {
                // Self-heal legacy imports that stored the raw Gem option
                // marker ("A) ...", "B. ..."): the UI already renders its
                // own letter badge, so keep only the option body.
                q.options[i] = repairLatex(q.options[i].replace(/^\(?[A-Da-d][)\.]\s+/, '').trim());
            }
        }
    }
}

function _repairQuestionBank() {
    const bank = AppState.questionBank;
    if (!Array.isArray(bank)) return;
    for (const q of bank) {
        if (!q || typeof q !== 'object') continue;
        if (typeof q.type === 'string') q.type = q.type.trim().toLowerCase();
        const noOptions = !Array.isArray(q.options) || q.options.length === 0;
        if (q.type === 'mcq' && noOptions) q.type = 'text';
        if (Array.isArray(q.correctAnswer) && q.correctAnswer.length > 0 && noOptions) {
            q.correctAnswer = q.correctAnswer.join(', ');
        }
        _repairQuestionLatexFields(q);
    }
}

export async function loadDataAsync() {
    // ── Single-transaction cold boot: ~20 sequential IDB reads used to run
    //    one after another; now they resolve in one transaction. ──
    let g;
    try {
        g = await idbGetMany([
            'jeemax_question_bank', 'jeemax_chapters', 'bounty_data',
            'jeemax_solved', 'jeemax_study_secs',
            'jeemax_elo', 'jeemax_elo_updated_at', 'jeemax_practice_mode', 'jeemax_flow_slider', 'jeemax_flow_slider_visible',
            'jeemax_calibration_log', 'jeemax_chapter_theta',
            'jeemax_chapter_weights_ai', 'jeemax_chapter_weights_user',
            'jeemax_mocks', 'jeemax_mock_focus',
            'jeemax_exam_date',
            'jeemax_username', 'jeemax_profile_pic', 'jeemax_profile_meta',
            'jeemax_personal_plates_v1', 'jeemax_plates_updated_at', 'gemini_api_key',
            'jeeTargetLockDate', 'basePhys', 'baseChem', 'baseMath',
            'baseErrPhys', 'baseErrChem', 'baseErrMath',
        ]);
        // Storage answered — this session may persist again.
        _degradedBootRead = false;
    } catch (e) {
        // A failed open/read must NOT hang or kill boot (private mode,
        // eviction). Fall back to a clean slate; the persistence banner
        // explains that nothing will survive a reload.
        _reportPersistFailure('loadDataAsync', e);
        g = {};
        // ── Wipe-propagation latch ──
        // The in-memory state is now EMPTY while the real rows may still be
        // intact on disk (the failure can be transient). Any full-bank commit
        // or auto cloud push made from this gutted state would permanently
        // destroy the local AND off-device copies, so every destructive write
        // path checks _degradedBootRead and refuses until a reload succeeds.
        _degradedBootRead = true;
        console.error('[storage] Boot read failed — persistence writes are BLOCKED this session to protect existing data.');
    }

    // Ask the browser to make our storage persistent (never evicted under
    // pressure). Months of question banks + solve history live here, so
    // best-effort storage is the wrong default. Silent no-op where denied.
    try {
        if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
            navigator.storage.persist().catch(() => {});
        }
    } catch (_) {}
    const bank = g['jeemax_question_bank'];
    const ch = g['jeemax_chapters'];
    const savedBounty = g['bounty_data'];
    const s = g['jeemax_solved'];
    const secs = g['jeemax_study_secs'];
    const savedElo = g['jeemax_elo'];
    const savedEloUpdatedAt = g['jeemax_elo_updated_at'];
    const savedMode = g['jeemax_practice_mode'];
    const savedFlowSlider = g['jeemax_flow_slider'];
    const savedFlowSliderVisible = g['jeemax_flow_slider_visible'];
    const username = g['jeemax_username'];
    const pfp = g['jeemax_profile_pic'];
    const savedProfileMeta = g['jeemax_profile_meta'];
    const savedPersonalPlates = g['jeemax_personal_plates_v1'];
    const savedPlatesUpdatedAt = g['jeemax_plates_updated_at'];
    const savedKey = g['gemini_api_key'];
    const lockDate = g['jeeTargetLockDate'];
    const basePhys = g['basePhys'];
    const baseChem = g['baseChem'];
    const baseMath = g['baseMath'];
    const errPhys = g['baseErrPhys'];
    const errChem = g['baseErrChem'];
    const errMath = g['baseErrMath'];
    const savedExamDate = g['jeemax_exam_date'];

    if (bank) AppState.questionBank = bank;
    _repairQuestionBank();

    // Re-attach cached images (bounded LRU cache) onto the live bank.
    await hydrateImageCache();

    // Baseline for multi-tab adoption: what we just loaded is "ours".
    _captureBankSigs();

    if (ch) AppState.chapters = ch;

    if (savedBounty) {
        AppState.bounty.date = savedBounty.date;
        AppState.bounty.active = savedBounty.active;
        AppState.bounty.questionId = savedBounty.questionId;
        AppState.bounty.timeLimit = savedBounty.timeLimit;
        AppState.bounty.payoffCount = savedBounty.payoffCount;
        AppState.bounty.done = savedBounty.done;
    }

    if (s) {
        // Coerce to numbers — a stored STRING "5" would otherwise concatenate
        // in changeCount ("5"+1 = "51") and corrupt the daily counters.
        solved.physics = Number(s.physics) || 0;
        solved.chemistry = Number(s.chemistry) || 0;
        solved.maths = Number(s.maths) || 0;
    }

    if (secs) {
        studySecs.physics = Number(secs.physics) || 0;
        studySecs.chemistry = Number(secs.chemistry) || 0;
        studySecs.maths = Number(secs.maths) || 0;
    }

    // ── Hydrate Cognitive MMR / Elo Matrix instantly with fallback defaults ──
    // Every axis is guarded so a missing/corrupt profile field can never
    // produce a NaN data gap — it always falls back to the 1200 baseline.
    if (savedElo && typeof savedElo === 'object') {
        AppState.elo.physics   = (typeof savedElo.physics   === 'number' && isFinite(savedElo.physics))   ? savedElo.physics   : 1200;
        AppState.elo.chemistry = (typeof savedElo.chemistry === 'number' && isFinite(savedElo.chemistry)) ? savedElo.chemistry : 1200;
        AppState.elo.maths     = (typeof savedElo.maths     === 'number' && isFinite(savedElo.maths))     ? savedElo.maths     : 1200;
        AppState.elo.global    = (typeof savedElo.global    === 'number' && isFinite(savedElo.global))    ? savedElo.global    : 1200;
    } else {
        AppState.elo.physics   = 1200;
        AppState.elo.chemistry = 1200;
        AppState.elo.maths     = 1200;
        AppState.elo.global    = 1200;
    }
    AppState.eloUpdatedAt = (typeof savedEloUpdatedAt === 'number' && isFinite(savedEloUpdatedAt)) ? savedEloUpdatedAt : 0;

    // ── Elo v2 + metacognition hydration (these were session-only before —
    //    every reload used to reset them, so stats never accumulated). Every
    //    field is defensively validated; corrupt/missing entries fall back to
    //    the same clean-slate defaults _ensureEloV2State() would create. ──
    const calLog = g['jeemax_calibration_log'];
    if (Array.isArray(calLog)) {
        AppState.calibrationLog = calLog
            .filter(e => e && typeof e === 'object')
            .map(e => ({
                t: Number(e.t) || 0,
                p: Math.min(1, Math.max(0, Number(e.p) || 0)),
                s: Math.min(1, Math.max(0, Number(e.s) || 0)),
            }))
            .filter(e => e.t > 0)
            .slice(-CALIBRATION_LOG_CAP);
    }
    if (savedElo && typeof savedElo === 'object' && savedElo.rd && typeof savedElo.rd === 'object') {
        const rd = {};
        for (const k of Object.keys(savedElo.rd)) {
            const n = Number(savedElo.rd[k]);
            if (isFinite(n) && n > 0) rd[k] = n;
        }
        AppState.elo.rd = rd;
    }
    const savedTheta = g['jeemax_chapter_theta'];
    if (savedTheta && typeof savedTheta === 'object' && !Array.isArray(savedTheta)) {
        const theta = {};
        for (const k of Object.keys(savedTheta)) {
            const node = savedTheta[k];
            if (node && typeof node === 'object' && isFinite(Number(node.e))) {
                theta[k] = { e: Number(node.e), n: Math.max(0, Math.round(Number(node.n) || 0)) };
            }
        }
        AppState.chapterTheta = theta;
    }
    const savedAiWeights = g['jeemax_chapter_weights_ai'];
    if (savedAiWeights && typeof savedAiWeights === 'object' && !Array.isArray(savedAiWeights)) {
        AppState.chapterWeights = savedAiWeights;
    }
    const savedUserWeights = g['jeemax_chapter_weights_user'];
    if (savedUserWeights && typeof savedUserWeights === 'object' && !Array.isArray(savedUserWeights)) {
        AppState.userChapterWeights = savedUserWeights;
    }
    const savedMocks = g['jeemax_mocks'];
    if (Array.isArray(savedMocks)) AppState.mocks = savedMocks;
    // Target exam date — strict YYYY-MM-DD, otherwise null (never corrupt state).
    AppState.examDate = (typeof savedExamDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(savedExamDate) && !isNaN(new Date(savedExamDate).getTime())) ? savedExamDate : null;
    const savedMockFocus = g['jeemax_mock_focus'];
    if (savedMockFocus && typeof savedMockFocus === 'object' && !Array.isArray(savedMockFocus)) {
        AppState.mockFocus = savedMockFocus;
    }

    // The slider is the source of truth: a saved flow/hardcore mode is rebuilt
    // from the saved dial so the two can never disagree after a reload.
    if (isFinite(Number(savedFlowSlider))) AppState.flowSlider = clampFlowValue(savedFlowSlider);
    // Live dock visibility: strict boolean, hidden by default.
    AppState.flowSliderVisible = savedFlowSliderVisible === true;
    if (savedMode && PRACTICE_MODES.includes(savedMode)) {
        AppState.practiceFlowMode = (savedMode === 'standard')
            ? 'standard'
            : flowModeForValue(AppState.flowSlider);
    }

    if (username) {
        document.getElementById('display-username').textContent = username;
        document.getElementById('set-username').value = username;
    }

    AppState.profilePicData = (typeof pfp === 'string' && pfp.length > 0) ? pfp : null;
    try {
        const pfpEl = document.getElementById('display-pfp');
        if (pfpEl && AppState.profilePicData) pfpEl.src = AppState.profilePicData;
    } catch (_) {}

    AppState.profileMediaMeta = (savedProfileMeta && typeof savedProfileMeta === 'object' && !Array.isArray(savedProfileMeta))
        ? {
            pfpDriveId: savedProfileMeta.pfpDriveId || null,
            pfpUpdatedAt: Number(savedProfileMeta.pfpUpdatedAt) || 0,
        }
        : { pfpDriveId: null, pfpUpdatedAt: 0 };

    AppState.personalPlates = Array.isArray(savedPersonalPlates)
        ? savedPersonalPlates.filter(p => p && typeof p === 'object' && p.id).slice(0, 5)
        : [];
    AppState.personalPlatesUpdatedAt = Number(savedPlatesUpdatedAt) || 0;

    try {
        if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('jeemax:mediaupdate', { detail: { kind: 'all' } }));
        }
    } catch (_) {}

    if (savedKey) {
        AppState.geminiApiKey = savedKey;
    }
    const geminiKeyInput = document.getElementById('gemini-key');
    if (geminiKeyInput) geminiKeyInput.value = AppState.geminiApiKey;

    if (lockDate) {
        const diff = (new Date() - new Date(lockDate)) / (1000 * 60 * 60 * 24);
        if (diff < 1) _ui('lockTargetsOnly');
    }

    if (basePhys !== null) baseTargets.physics = parseInt(basePhys);
    if (baseChem !== null) baseTargets.chemistry = parseInt(baseChem);
    if (baseMath !== null) baseTargets.maths = parseInt(baseMath);

    // Legacy quota inputs were removed with the Daily Directive (v2) — guard
    // the hydration so a missing element can never abort loadDataAsync.
    const _tgtPhysEl = document.getElementById('set-tgt-phys');
    const _tgtChemEl = document.getElementById('set-tgt-chem');
    const _tgtMathEl = document.getElementById('set-tgt-math');
    if (_tgtPhysEl) _tgtPhysEl.value = baseTargets.physics;
    if (_tgtChemEl) _tgtChemEl.value = baseTargets.chemistry;
    if (_tgtMathEl) _tgtMathEl.value = baseTargets.maths;

    // ── Load error resolution targets from separate IndexedDB keys ──
    if (errPhys !== null) baseErrorTargets.physics = parseInt(errPhys);
    if (errChem !== null) baseErrorTargets.chemistry = parseInt(errChem);
    if (errMath !== null) baseErrorTargets.maths = parseInt(errMath);

    const errPhysEl = document.getElementById('set-err-phys');
    const errChemEl = document.getElementById('set-err-chem');
    const errMathEl = document.getElementById('set-err-math');
    if (errPhysEl) errPhysEl.value = baseErrorTargets.physics;
    if (errChemEl) errChemEl.value = baseErrorTargets.chemistry;
    if (errMathEl) errMathEl.value = baseErrorTargets.maths;

    // ── Backfill SR fields on legacy question data ──
    migrateQuestionBankSR();
}

// ==================== DRIVE MEDIA HANDLERS ====================

export async function uploadMediaToDrive(base64, filename, folderId, token) {
    const boundary = '-------314159265358979323846';
    const delimiter = "\r\n--" + boundary + "\r\n";
    const close_delim = "\r\n--" + boundary + "--";

    const contentType = base64.split(';')[0].split(':')[1];
    const base64Data = base64.split(',')[1];

    const metadata = { name: filename, mimeType: contentType, parents: [folderId] };

    const multipartRequestBody =
        delimiter +
        'Content-Type: application/json\r\n\r\n' +
        JSON.stringify(metadata) +
        delimiter +
        'Content-Type: ' + contentType + '\r\n' +
        'Content-Transfer-Encoding: base64\r\n\r\n' +
        base64Data +
        close_delim;

    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
            'Authorization': 'Bearer ' + token,
            'Content-Type': 'multipart/related; boundary=' + boundary
        },
        body: multipartRequestBody
    });
    const data = await res.json();
    return data.id;
}

export async function fetchMediaFromDrive(fileId, token) {
    if (AppState.imageFetchCache[fileId]) {
        return AppState.imageFetchCache[fileId];
    }

    const fetchPromise = (async () => {
        try {
            const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
                headers: { 'Authorization': 'Bearer ' + token }
            });
            if (!res.ok) return null;
            const blob = await res.blob();
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        } catch (err) {
            console.error(`Fault fetching file ${fileId}:`, err);
            return null;
        }
    })();

    AppState.imageFetchCache[fileId] = fetchPromise;
    // A failed fetch (offline / expired token / transient 4xx-5xx) must not be
    // memoized for the whole session — drop the entry so the next lazy-load
    // retries once connectivity or the token recovers.
    fetchPromise.then(url => { if (!url) delete AppState.imageFetchCache[fileId]; },
                     () => { delete AppState.imageFetchCache[fileId]; });
    return fetchPromise;
}

export async function cacheAllDriveImages() {
    return;
}
async function _legacyCacheAllDriveImagesDisabled() {
  if (!AppState.driveAccessToken) { alert('Please connect Google Drive first.'); return; }
  showLoading('Caching all Drive images locally…');
  let fixed = 0;
  try {
    for (const q of AppState.questionBank) {
      if (q.driveImageId && !q.imageDataUrl) {
        try { const url = await fetchMediaFromDrive(q.driveImageId, AppState.driveAccessToken); if (url) { q.imageDataUrl = url; fixed++; } } catch (e) {}
      }
      if (q.driveDiagramId && !q.diagramImageUrl) {
        try { const url = await fetchMediaFromDrive(q.driveDiagramId, AppState.driveAccessToken); if (url) { q.diagramImageUrl = url; fixed++; } } catch (e) {}
      }
    }
    await saveAllAsync();
  } finally {
    hideLoading();
  }
  if (fixed > 0) { alert(`✅ Cached ${fixed} images locally — they're kept on this device for good.`); }
  else { alert('All images are already cached locally.'); }
}

// ==================== DRIVE MEDIA DELETION ENGINE ====================
export async function deleteMediaFromDrive(fileId, token) {
    if (!fileId || !token) return;
    try {
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
            method: 'DELETE', headers: { 'Authorization': 'Bearer ' + token }
        });
        if (res.ok) console.log(`🗑️ Successfully deleted orphaned cloud asset: ${fileId}`);
        else if (res.status === 404) console.warn(`Cloud asset ${fileId} already absent or deleted from Drive.`);
        else console.warn(`Drive API delete request for file ${fileId} returned status: ${res.status}`);
    } catch (err) { console.error(`Network fault while trying to delete file ${fileId} from Drive:`, err); }
}

// ==================== DRIVE INIT & HEARTBEAT ====================

export async function initDrive() {
    return;
}
async function _legacyInitDriveDisabled() {
    // Guard: Google Identity Services is loaded from a CDN. If that script
    // failed to load (network block, offline boot), google.accounts is
    // undefined — a TypeError here would abort initApp() before the math
    // watchdog attached, leaving every $...$ fragment raw forever.
    //
    // PERF: the GSI <script> is now async (off the DCL critical path), so it
    // may legitimately still be downloading when initDrive runs. Wait a
    // bounded window for it before declaring it absent — full Drive
    // functionality preserved, zero main-thread blocking either way.
    const gsiDeadline = Date.now() + 8000;
    while ((typeof google === 'undefined' || !google.accounts || typeof google.accounts.oauth2 !== 'object')
        && Date.now() < gsiDeadline) {
        await new Promise(r => setTimeout(r, 250));
    }
    if (typeof google === 'undefined' || !google.accounts || typeof google.accounts.oauth2 !== 'object') {
        console.warn('[initDrive] Google Identity Services unavailable — Drive sync disabled.');
        return;
    }
    AppState.tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (tokenResponse) => {
            if (tokenResponse && tokenResponse.access_token) {
                AppState.driveAccessToken = tokenResponse.access_token;
                idbSet('jeemax_drive_token', AppState.driveAccessToken);
                document.getElementById('btn-drive-auth').style.display = 'none';
                document.getElementById('drive-status').style.display = 'block';
                initializeCloudFolder();
                setupSyncHeartbeat();
            }
        },
    });

    let savedToken = await idbGet('jeemax_drive_token');
    if (savedToken) {
        AppState.driveAccessToken = savedToken;
        isDriveTokenValid().then(isValid => {
            if (isValid) {
                document.getElementById('btn-drive-auth').style.display = 'none';
                document.getElementById('drive-status').style.display = 'block';
                initializeCloudFolder().catch(console.error);
                setupSyncHeartbeat();
            } else { AppState.driveAccessToken = null; }
        }).catch(err => console.error("Background token validation failed", err));
    } else {
        document.getElementById('btn-drive-auth').style.display = 'inline-block';
        document.getElementById('drive-status').style.display = 'none';
    }
}

export function setupSyncHeartbeat() {
    if (syncIntervalId) { clearInterval(syncIntervalId); syncIntervalId = null; }
}

export async function isDriveTokenValid() {
    if (!AppState.driveAccessToken) return false;
    try {
        const response = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
            headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
        });
        if (response.ok) return true;
        await idbRemove('jeemax_drive_token');
        AppState.driveAccessToken = null;
        AppState.cloudFolderId = null;
        document.getElementById('btn-drive-auth').style.display = 'inline-block';
        document.getElementById('drive-status').style.display = 'none';
        const syncSubText = document.getElementById('sync-sub-text');
        if (syncSubText) { syncSubText.textContent = "Drive disconnected – reconnect in Settings"; syncSubText.style.color = "var(--glow-red)"; }
        return false;
    } catch (err) { console.error("Token validation error:", err); return false; }
}

export async function initializeCloudFolder() {
    const query = "mimeType='application/vnd.google-apps.folder' and name='JEEMaxxing_Cloud' and trashed=false";
    try {
        let response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, {
            headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
        });
        let data = await response.json();
        if (data.files && data.files.length > 0) {
            AppState.cloudFolderId = data.files[0].id;
            await loadStateFromCloud();
        } else {
            let createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
                method: 'POST',
                headers: { Authorization: `Bearer ${AppState.driveAccessToken}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'JEEMaxxing_Cloud', mimeType: 'application/vnd.google-apps.folder' })
            });
            let createData = await createRes.json();
            AppState.cloudFolderId = createData.id;
            syncStateToCloud();
        }
    } catch (e) { console.error("Cloud Folder Init Failed:", e); }
}

// ==================== CLOUD SYNC OPERATIONS ====================

export async function getCloudSnapshotStatus() {
    try {
        const query = `name='system_state.json' and '${AppState.cloudFolderId}' in parents and trashed=false`;
        let searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, {
            headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
        });
        let searchData = await searchRes.json();
        if (searchData.files && searchData.files.length > 0) {
            let fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${searchData.files[0].id}?alt=media`, {
                headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
            });
            let cloudState = await fileRes.json();
            return {
                total: (cloudState.solved?.physics || 0) + (cloudState.solved?.chemistry || 0) + (cloudState.solved?.maths || 0),
                wipeEpoch: Number(cloudState.wipeEpoch) || 0,
            };
        }
        return { total: 0, wipeEpoch: 0 };
    } catch (e) {}
    return null;
}

export async function getCloudSolvedTotal() {
    const st = await getCloudSnapshotStatus();
    return st ? st.total : null;
}

export async function syncIdentityMediaToDrive() {
    if (!AppState.driveAccessToken || !AppState.cloudFolderId) return false;
    let changed = false;
    try {
        if (!AppState.profileMediaMeta || typeof AppState.profileMediaMeta !== 'object') {
            AppState.profileMediaMeta = { pfpDriveId: null, pfpUpdatedAt: 0 };
        }
        if (AppState.profilePicData && typeof AppState.profilePicData === 'string' && AppState.profilePicData.startsWith('data:image/') && !AppState.profileMediaMeta.pfpDriveId) {
            try {
                const ext = AppState.profilePicData.includes('image/webp') ? 'webp' : 'jpg';
                const fid = await uploadMediaToDrive(AppState.profilePicData, `PFP_current.${ext}`, AppState.cloudFolderId, AppState.driveAccessToken);
                if (fid) {
                    AppState.profileMediaMeta.pfpDriveId = fid;
                    if (!AppState.profileMediaMeta.pfpUpdatedAt) AppState.profileMediaMeta.pfpUpdatedAt = Date.now();
                    changed = true;
                }
            } catch (e) { console.warn('[cloud] PFP upload fault:', e); }
        }
        if (Array.isArray(AppState.personalPlates)) {
            for (const plate of AppState.personalPlates) {
                if (plate && plate.dataUrl && typeof plate.dataUrl === 'string' && plate.dataUrl.startsWith('data:image/') && !plate.driveImageId) {
                    try {
                        const ext = plate.dataUrl.includes('image/webp') ? 'webp' : 'jpg';
                        const fid = await uploadMediaToDrive(plate.dataUrl, `Plate_${plate.id}.${ext}`, AppState.cloudFolderId, AppState.driveAccessToken);
                        if (fid) {
                            plate.driveImageId = fid;
                            changed = true;
                        }
                    } catch (e) { console.warn('[cloud] Plate upload fault:', e); }
                }
            }
        }
        if (changed) {
            await idbSetMany([
                ['jeemax_profile_meta', AppState.profileMediaMeta],
                ['jeemax_personal_plates_v1', Array.isArray(AppState.personalPlates) ? AppState.personalPlates.slice(0, 5) : []],
            ]);
        }
    } catch (e) {
        console.warn('[cloud] syncIdentityMediaToDrive fault:', e);
    }
    return changed;
}

export async function executeUnifiedSync() {
    return;
}
async function _legacyExecuteUnifiedSyncDisabled() {
    const valid = await isDriveTokenValid();
    if (!valid || !AppState.driveAccessToken || !AppState.cloudFolderId) {
        alert("Google Drive connection lost. Please reconnect in Settings."); return;
    }
    const btn = document.getElementById('manual-sync-btn');
    const subText = document.getElementById('sync-sub-text');
    if (btn) btn.classList.add('spinning');
    if (subText) subText.textContent = "Downloading cloud dataset...";

    try {
        const query = `name='system_state.json' and '${AppState.cloudFolderId}' in parents and trashed=false`;
        let searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, {
            headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
        });
        let fileId = null;
        const localWipeEpoch = await getWipeEpochAsync();
        let blockedPreWipeCloud = false;
        if (searchRes.ok) {
            let searchData = await searchRes.json();
            if (searchData.files && searchData.files.length > 0) {
                fileId = searchData.files[0].id;
                let fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
                    headers: { Authorization: `Bearer ${AppState.driveAccessToken}` }
                });
                if (fileRes.ok) {
                    let cloudState = await fileRes.json();
                    const cloudWipeEpoch = Number(cloudState && cloudState.wipeEpoch) || 0;
                    if (localWipeEpoch > 0 && cloudWipeEpoch < localWipeEpoch) {
                        blockedPreWipeCloud = true;
                        console.warn('[cloud] Refusing pre-wipe cloud snapshot; overwriting cloud with post-wipe state.');
                    } else {
                        if (subText) subText.textContent = "Merging runtime variables...";
                        if (cloudState.questionBank) {
                            const adopted = await _mergeCloudQuestionBank(cloudState.questionBank, cloudState.tombstones);
                            if (adopted > 0) _invalidateMatrixCtx();
                        }
                        if (cloudState.chapters) {
                            for (let subj in cloudState.chapters) {
                                if (!AppState.chapters[subj]) AppState.chapters[subj] = [];
                                cloudState.chapters[subj].forEach(ch => { if (!AppState.chapters[subj].includes(ch)) AppState.chapters[subj].push(ch); });
                            }
                        }
                        const todayStr = todayLocalKey();
                        if (cloudState.date === todayStr) {
                            if (cloudState.solved) {
                                solved.physics   = Math.max(solved.physics,   cloudState.solved.physics || 0);
                                solved.chemistry = Math.max(solved.chemistry, cloudState.solved.chemistry || 0);
                                solved.maths    = Math.max(solved.maths,    cloudState.solved.maths || 0);
                            }
                            if (cloudState.studySecs) {
                                studySecs.physics   = Math.max(studySecs.physics,   cloudState.studySecs.physics || 0);
                                studySecs.chemistry = Math.max(studySecs.chemistry, cloudState.studySecs.chemistry || 0);
                                studySecs.maths    = Math.max(studySecs.maths,    cloudState.studySecs.maths || 0);
                            }
                        }
                        _mergeEloFromCloud(cloudState.elo, cloudState.eloUpdatedAt);
                        if (!AppState.examDate && typeof cloudState.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cloudState.examDate) && !isNaN(new Date(cloudState.examDate).getTime())) {
                            AppState.examDate = cloudState.examDate;
                            try { saveAllAsync().catch(() => {}); } catch (_) {}
                        }
                        let identityMediaPulled = false;
                        if (cloudState.profileMeta && typeof cloudState.profileMeta === 'object') {
                            const remotePfpAt = Number(cloudState.profileMeta.pfpUpdatedAt) || 0;
                            const localPfpAt = Number(AppState.profileMediaMeta && AppState.profileMediaMeta.pfpUpdatedAt) || 0;
                            if (remotePfpAt > localPfpAt) {
                                const remoteDriveId = cloudState.profileMeta.pfpDriveId || null;
                                if (remoteDriveId) {
                                    try {
                                        const fetchedPfp = await fetchMediaFromDrive(remoteDriveId, AppState.driveAccessToken);
                                        if (fetchedPfp) {
                                            AppState.profilePicData = fetchedPfp;
                                            AppState.profileMediaMeta = { pfpDriveId: remoteDriveId, pfpUpdatedAt: remotePfpAt };
                                            identityMediaPulled = true;
                                        }
                                    } catch (_) {}
                                } else {
                                    AppState.profilePicData = null;
                                    AppState.profileMediaMeta = { pfpDriveId: null, pfpUpdatedAt: remotePfpAt };
                                    identityMediaPulled = true;
                                }
                            }
                        }
                        if (Array.isArray(cloudState.personalPlates)) {
                            const remotePlatesAt = Number(cloudState.personalPlatesUpdatedAt) || 0;
                            const localPlatesAt = Number(AppState.personalPlatesUpdatedAt) || 0;
                            const localList = Array.isArray(AppState.personalPlates) ? AppState.personalPlates : [];
                            if (remotePlatesAt > localPlatesAt || (localList.length === 0 && cloudState.personalPlates.length > 0)) {
                                const byId = new Map(localList.map(p => [p.id, p]));
                                const nextPlates = [];
                                for (const rp of cloudState.personalPlates.slice(0, 5)) {
                                    if (!rp || !rp.id) continue;
                                    const existing = byId.get(rp.id);
                                    let dataUrl = (existing && existing.dataUrl) || null;
                                    let thumbUrl = (existing && existing.thumbUrl) || null;
                                    if (!dataUrl && rp.driveImageId) {
                                        try { dataUrl = await fetchMediaFromDrive(rp.driveImageId, AppState.driveAccessToken); } catch (_) {}
                                    }
                                    if (dataUrl || rp.driveImageId) {
                                        nextPlates.push({
                                            id: String(rp.id),
                                            caption: typeof rp.caption === 'string' ? rp.caption.slice(0, 120) : '',
                                            dataUrl: dataUrl || null,
                                            thumbUrl: thumbUrl || dataUrl || null,
                                            pixelRgb: Array.isArray(rp.pixelRgb) && rp.pixelRgb.length === 420 ? rp.pixelRgb : (existing ? existing.pixelRgb : null),
                                            driveImageId: rp.driveImageId || null,
                                            createdAt: Number(rp.createdAt) || Date.now(),
                                            updatedAt: Number(rp.updatedAt) || Date.now(),
                                        });
                                    }
                                }
                                AppState.personalPlates = nextPlates;
                                AppState.personalPlatesUpdatedAt = remotePlatesAt || Date.now();
                                identityMediaPulled = true;
                            }
                        }
                        if (identityMediaPulled) {
                            try {
                                const pfpEl = document.getElementById('display-pfp');
                                if (pfpEl && AppState.profilePicData) pfpEl.src = AppState.profilePicData;
                            } catch (_) {}
                            try {
                                if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
                                    document.dispatchEvent(new CustomEvent('jeemax:mediaupdate', { detail: { kind: 'all' } }));
                                }
                            } catch (_) {}
                        }
                    }
                }
            }
        }
        if (subText) subText.textContent = "Updating interface fields...";
        // Same two-field shape as _doSaveAll — the pull's four-field strip
        // nulled solutionImageUrl/optionImageUrls, which the image vault
        // never cached (payloads ≤100 chars), so they were lost for good.
        await idbSet('jeemax_question_bank', AppState.questionBank.map(q => ({ ...q, imageDataUrl: null, diagramImageUrl: null })));
        await persistImageCacheIfChanged();
        await idbSet('jeemax_chapters', AppState.chapters);
        await idbSet('jeemax_solved', solved);
        await idbSet('jeemax_study_secs', studySecs);
        await idbSet('jeemax_profile_pic', AppState.profilePicData || null);
        await idbSet('jeemax_profile_meta', AppState.profileMediaMeta || { pfpDriveId: null, pfpUpdatedAt: 0 });
        await idbSet('jeemax_personal_plates_v1', Array.isArray(AppState.personalPlates) ? AppState.personalPlates.slice(0, 5) : []);
        await idbSet('jeemax_plates_updated_at', Number(AppState.personalPlatesUpdatedAt) || 0);
        await updateDailyHistory();
        _ui('updateUI'); _ui('updateStudyTimeHeader'); _ui('renderErrorMatrixFromBank');

        if (subText) subText.textContent = "Uploading consolidated data...";
        const localTotal = (solved.physics || 0) + (solved.chemistry || 0) + (solved.maths || 0);
        if (!blockedPreWipeCloud && localTotal === 0 && AppState.questionBank.length === 0) {
            const cloudTotal = await getCloudSolvedTotal();
            // cloudTotal > 0: cloud holds data — never overwrite it with an
            // empty local state. cloudTotal === null: cloud could not be
            // verified — refuse as well rather than risk a blind clobber.
            if (cloudTotal !== 0) {
                if (subText) { subText.textContent = "Sync skipped – preserving cloud data"; subText.style.color = "#fbbf24"; setTimeout(() => { subText.textContent = "System Idle"; subText.style.color = "#fff"; }, 3000); }
                return;
            }
        }
        // Upload any un-synced PFP / Personal Plates before pushing state JSON
        try { await syncIdentityMediaToDrive(); } catch (_) {}
        // Strip inline images from the cloud payload (mirrors syncStateToCloud)
        // — driveImageId re-fetches them on demand; keeps Drive JSON lean.
        const strippedPlates = (Array.isArray(AppState.personalPlates) ? AppState.personalPlates : []).slice(0, 5).map(p => ({
            id: p.id,
            caption: p.caption || '',
            pixelRgb: Array.isArray(p.pixelRgb) ? p.pixelRgb : null,
            driveImageId: p.driveImageId || null,
            createdAt: Number(p.createdAt) || 0,
            updatedAt: Number(p.updatedAt) || 0,
        }));
        const payload = {
            date: todayLocalKey(),
            questionBank: AppState.questionBank.map(_stripBankImages),
            chapters: AppState.chapters,
            solved,
            studySecs,
            elo: { ...AppState.elo },
            eloUpdatedAt: AppState.eloUpdatedAt || 0,
            examDate: AppState.examDate || null,
            profileMeta: {
                pfpDriveId: (AppState.profileMediaMeta && AppState.profileMediaMeta.pfpDriveId) || null,
                pfpUpdatedAt: Number(AppState.profileMediaMeta && AppState.profileMediaMeta.pfpUpdatedAt) || 0,
            },
            personalPlatesUpdatedAt: Number(AppState.personalPlatesUpdatedAt) || 0,
            personalPlates: strippedPlates,
            dailyHistory: await getDailyHistory(),
            tombstones: [...(await _getTombstones())],
            wipeEpoch: localWipeEpoch,
        };
        if (!fileId) {
            let createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
                method: 'POST', headers: { Authorization: `Bearer ${AppState.driveAccessToken}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'system_state.json', parents: [AppState.cloudFolderId] })
            });
            let createData = await createRes.json(); fileId = createData.id;
        }
        await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
            method: 'PATCH', headers: { Authorization: `Bearer ${AppState.driveAccessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (subText) { subText.textContent = "Synced & Secured ✔"; subText.style.color = "var(--glow-green)"; setTimeout(() => { subText.textContent = "System Idle"; subText.style.color = "#fff"; }, 3000); }
    } catch (e) {
        console.error("Unified Manual Synchronization pipeline error:", e);
        if (subText) { subText.textContent = "Execution Error ✖"; subText.style.color = "var(--glow-red)"; }
    } finally { if (btn) btn.classList.remove('spinning'); }
}

// Coalesce auto cloud pushes: the full bank (minus images) is uploaded on
// every save when Drive is linked — that is megabytes of JSON + image uploads
// per solve on iPad. Throttle to one push per 30s (manual sync bypasses).
const CLOUD_PUSH_THROTTLE_MS = 30000;
let _lastCloudPushAt = 0;
let _cachedCloudFileId = null;   // system_state.json fileId, resolved once per session
let _cloudSyncInFlight = false;
let _cloudSyncQueued = false;

// ── Cloud tombstones ──
// Question ids the user explicitly deleted are recorded here (persisted in
// IDB) so a later heartbeat/manual merge from a stale cloud snapshot can
// never resurrect them. Lazy-loaded on first use.
const CLOUD_TOMBSTONE_KEY = 'jeemax_cloud_tombstones';
let _tombstones = null;

async function _getTombstones() {
    if (_tombstones) return _tombstones;
    let list = [];
    try { list = (await idbGet(CLOUD_TOMBSTONE_KEY)) || []; } catch (e) { list = []; }
    _tombstones = new Set(Array.isArray(list) ? list.map(String) : []);
    return _tombstones;
}

/** Record a question id the user deleted so cloud merges never revive it. */
export async function recordCloudTombstone(id) {
    if (id === undefined || id === null || id === '') return;
    try {
        const t = await _getTombstones();
        t.add(String(id));
        await idbSet(CLOUD_TOMBSTONE_KEY, [...t]);
    } catch (e) { /* tombstones are best-effort */ }
}

function _isTombstoned(id) {
    return !!_tombstones && _tombstones.has(String(id));
}

/**
 * Union remote tombstones into the local set and persist once [AUDIT P2].
 * Without this, a deletion on device A never reached device B: B kept the
 * deleted question, and its next push resurrected it in the cloud forever.
 */
async function _mergeRemoteTombstones(remoteList) {
    if (!Array.isArray(remoteList) || remoteList.length === 0) return;
    const t = await _getTombstones();
    let added = false;
    for (const id of remoteList) {
        const s = String(id);
        if (s && !t.has(s)) { t.add(s); added = true; }
    }
    if (!added) return;
    try { await idbSet(CLOUD_TOMBSTONE_KEY, [...t]); } catch (e) { /* best-effort */ }
}

// ── Elo last-write-wins ──
// Both payloads carry `eloUpdatedAt` (epoch ms, stamped on every local Elo
// write). The side with the NEWER stamp wins wholesale; if both sides are
// legacy (stamp 0), fall back to the old high-water-mark merge so no one
// loses progress during migration.
function _mergeEloFromCloud(cloudElo, cloudUpdatedAt) {
    if (!cloudElo || typeof cloudElo !== 'object') return;
    const cloudAt = Number(cloudUpdatedAt) || 0;
    const localAt = Number(AppState.eloUpdatedAt) || 0;
    if (cloudAt > localAt) {
        AppState.elo.physics   = (typeof cloudElo.physics   === 'number' && isFinite(cloudElo.physics))   ? cloudElo.physics   : AppState.elo.physics;
        AppState.elo.chemistry = (typeof cloudElo.chemistry === 'number' && isFinite(cloudElo.chemistry)) ? cloudElo.chemistry : AppState.elo.chemistry;
        AppState.elo.maths     = (typeof cloudElo.maths     === 'number' && isFinite(cloudElo.maths))     ? cloudElo.maths     : AppState.elo.maths;
        AppState.elo.global    = (typeof cloudElo.global    === 'number' && isFinite(cloudElo.global))    ? cloudElo.global    : AppState.elo.global;
        AppState.eloUpdatedAt = cloudAt;
        return;
    }
    if (cloudAt === 0 && localAt === 0) {
        if (typeof cloudElo.physics   === 'number' && isFinite(cloudElo.physics))   AppState.elo.physics   = Math.max(AppState.elo.physics,   cloudElo.physics);
        if (typeof cloudElo.chemistry === 'number' && isFinite(cloudElo.chemistry)) AppState.elo.chemistry = Math.max(AppState.elo.chemistry, cloudElo.chemistry);
        if (typeof cloudElo.maths     === 'number' && isFinite(cloudElo.maths))     AppState.elo.maths     = Math.max(AppState.elo.maths,     cloudElo.maths);
        if (typeof cloudElo.global    === 'number' && isFinite(cloudElo.global))    AppState.elo.global    = Math.max(AppState.elo.global,    cloudElo.global);
    }
    // cloudAt < localAt (or equal stamps): local state is newer — keep local.
}

export async function syncStateToCloud() {
    return;
}
async function _legacySyncStateToCloudDisabled(force = false) {
    if (!AppState.driveAccessToken || !AppState.cloudFolderId) return;
    if (_cloudSyncInFlight) { _cloudSyncQueued = true; return; } // coalesce overlapping pushes
    if (!force) {
        const now = Date.now();
        if (now - _lastCloudPushAt < CLOUD_PUSH_THROTTLE_MS) return; // coalesced
        if (document.hidden) return;                                  // skip when backgrounded
        _lastCloudPushAt = now;
    }
    _cloudSyncInFlight = true;
    try {
        const subText = document.getElementById('sync-sub-text');
        if (subText) subText.textContent = "Processing media files...";

        // ── Wipe-propagation guards (mirror executeUnifiedSync's protection) ──
        // 1) A failed boot read leaves the in-memory state empty; pushing it
        //    would destroy the off-device copy. The manual sync path already
        //    refuses this — the automatic path must refuse it too.
        if (_degradedBootRead) {
            console.warn('[cloud] Auto-push skipped: boot read degraded this session — refusing to overwrite cloud state with an unverified local state.');
            return;
        }
        // 2) Genuinely-empty local state (fresh-looking): verify the cloud is
        //    also empty before overwriting. If the cloud holds data — or can't
        //    be checked — refuse rather than clobber.
        const localWipeEpoch = await getWipeEpochAsync();
        {
            const _localTotal = (solved.physics || 0) + (solved.chemistry || 0) + (solved.maths || 0);
            if (_localTotal === 0 && AppState.questionBank.length === 0) {
                let _cloudSt = null;
                try { _cloudSt = await getCloudSnapshotStatus(); } catch (_) { _cloudSt = null; }
                const _preWipeOverride = (_cloudSt && localWipeEpoch > 0 && _cloudSt.wipeEpoch < localWipeEpoch);
                if (!_preWipeOverride && (!_cloudSt || _cloudSt.total !== 0)) {
                    console.warn('[cloud] Auto-push refused: local bank/counters are empty' +
                        (_cloudSt && _cloudSt.total > 0 ? ' while the cloud mirror holds data.' : ' and the cloud state could not be verified.') +
                        ' Possible storage degradation — nothing was overwritten.');
                    return;
                }
            }
        }

        let cloudQuestionBank = [];
        let newlyUploaded = false;
        for (let i = 0; i < AppState.questionBank.length; i++) {
            let q = AppState.questionBank[i];
            if (q.imageDataUrl && q.imageDataUrl.length > 100 && !q.driveImageId) {
                try { q.driveImageId = await uploadMediaToDrive(q.imageDataUrl, `Q_${q.id}.png`, AppState.cloudFolderId, AppState.driveAccessToken); newlyUploaded = true; } catch (err) { console.error(`Failed to upload asset frame for Q_${q.id}:`, err); }
            }
            if (q.diagramImageUrl && q.diagramImageUrl.length > 100 && !q.driveDiagramId) {
                try { q.driveDiagramId = await uploadMediaToDrive(q.diagramImageUrl, `Diag_${q.id}.png`, AppState.cloudFolderId, AppState.driveAccessToken); newlyUploaded = true; } catch (err) { console.error(`Failed to upload diagram frame for Q_${q.id}:`, err); }
            }
            let cloudQ = _stripBankImages(q);
            cloudQuestionBank.push(cloudQ);
        }
        if (newlyUploaded) {
            // Local IDB keeps the small in-bank image fields; only the four-
            // field strip above is the cloud payload shape. The vault only
            // caches payloads >100 chars, so nulling solutionImageUrl /
            // optionImageUrls here destroyed every short one on the next pull.
            await idbSet('jeemax_question_bank', AppState.questionBank.map(q => ({ ...q, imageDataUrl: null, diagramImageUrl: null })));
            await persistImageCacheIfChanged();
        }
        if (subText) subText.textContent = "Syncing system state...";
        const payload = { date: todayLocalKey(), questionBank: cloudQuestionBank, chapters: AppState.chapters, solved, studySecs, elo: { ...AppState.elo }, eloUpdatedAt: AppState.eloUpdatedAt || 0, examDate: AppState.examDate || null, dailyHistory: await getDailyHistory(), tombstones: [...(await _getTombstones())], wipeEpoch: localWipeEpoch };
        // fileId cache [AUDIT P1-11 staging]: every push used to re-run the
        // Drive file-search round-trip. Cache per session; invalidate on 404
        // (folder/file deleted mid-session) so the next push recreates it.
        let fileId = _cachedCloudFileId;
        if (!fileId) {
            const query = `name='system_state.json' and '${AppState.cloudFolderId}' in parents and trashed=false`;
            let searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, { headers: { Authorization: `Bearer ${AppState.driveAccessToken}` } });
            if (!searchRes.ok) { if (searchRes.status === 404) throw new Error("Target cloud storage folder directory not found."); throw new Error(`Drive connection interface dropped with code: ${searchRes.status}`); }
            let searchData = await searchRes.json();
            fileId = searchData.files && searchData.files.length > 0 ? searchData.files[0].id : null;
        }
        if (!fileId) {
            let createRes = await fetch('https://www.googleapis.com/drive/v3/files', { method: 'POST', headers: { Authorization: `Bearer ${AppState.driveAccessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'system_state.json', parents: [AppState.cloudFolderId] }) });
            if (!createRes.ok) throw new Error(`Failed to generate system JSON metadata container file shell.`);
            let createData = await createRes.json(); fileId = createData.id;
        }
        if (fileId) {
            let uploadRes = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, { method: 'PATCH', headers: { Authorization: `Bearer ${AppState.driveAccessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            if (!uploadRes.ok) {
                if (uploadRes.status === 404) _cachedCloudFileId = null; // file deleted mid-session — re-search next push
                throw new Error(`State content array matrix synchronization delivery fault.`);
            }
            _cachedCloudFileId = fileId;
            if (subText) { subText.textContent = "Sync Complete ✔"; subText.style.color = "var(--glow-green)"; setTimeout(() => { subText.textContent = "System Idle"; subText.style.color = "#fff"; }, 3000); }
        }
    } catch (e) {
        console.error("Sync Engine Exception:", e);
        const subText = document.getElementById('sync-sub-text');
        if (subText) { subText.textContent = "Sync Failed ✖"; subText.style.color = "var(--glow-red)"; }
    } finally {
        _cloudSyncInFlight = false;
        if (_cloudSyncQueued) {
            // A save landed while we were pushing — run once more so the
            // newest state still reaches the cloud. Bypass the throttle so
            // the queued push actually executes.
            _cloudSyncQueued = false;
            _lastCloudPushAt = 0;
            syncStateToCloud(true);
        }
    }
}

export async function loadStateFromCloud() {
    return;
}
async function _legacyLoadStateFromCloudDisabled(isBackground = false) {
    if (!AppState.driveAccessToken || !AppState.cloudFolderId) return;
    if (!isBackground) showLoading("Syncing with cloud architecture...");
    const query = `name='system_state.json' and '${AppState.cloudFolderId}' in parents and trashed=false`;
    try {
        let searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}`, { headers: { Authorization: `Bearer ${AppState.driveAccessToken}` } });
        let searchData = await searchRes.json();
        if (searchData.files && searchData.files.length > 0) {
            const fileId = searchData.files[0].id;
            let fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { headers: { Authorization: `Bearer ${AppState.driveAccessToken}` } });
            let cloudState = await fileRes.json();
            const localWipeEpoch = await getWipeEpochAsync();
            const cloudWipeEpoch = Number(cloudState && cloudState.wipeEpoch) || 0;
            if (localWipeEpoch > 0 && cloudWipeEpoch < localWipeEpoch) {
                console.warn('[cloud] Ignoring pre-wipe cloud snapshot; pushing post-wipe state.');
                await _pushWipedCloudState(AppState.driveAccessToken, AppState.cloudFolderId, localWipeEpoch);
                return;
            }
            if (cloudState.questionBank) {
                // One merge, one rule — shared with executeUnifiedSync so the
                // two pull paths can never drift apart again.
                const adopted = await _mergeCloudQuestionBank(cloudState.questionBank, cloudState.tombstones);
                if (adopted > 0) {
                    // The bank changed underneath the cortex: its memoised ctx
                    // is keyed on matrix.js's _bankRev, which only matrix.js
                    // bumps. Force a full re-render on the Error Matrix the
                    // next time it opens, or the vault sorts on the pre-pull
                    // profiles/lapse events.
                    _invalidateMatrixCtx();
                }
            }
            if (cloudState.chapters) {
                for (let subj in cloudState.chapters) { if (!AppState.chapters[subj]) AppState.chapters[subj] = []; cloudState.chapters[subj].forEach(ch => { if (!AppState.chapters[subj].includes(ch)) AppState.chapters[subj].push(ch); }); }
            }
            if (cloudState.dailyHistory) {
                let ledger = {}; try { ledger = await getSolvedByDate(); } catch (e) { ledger = {}; }
                cloudState.dailyHistory.forEach(entry => {
                    if (!entry || !entry.date) return;
                    const e = ledger[entry.date] || (ledger[entry.date] = { date: entry.date, physics: 0, chemistry: 0, maths: 0 });
                    const c = Number(entry.count) || 0;
                    const curTotal = (Number(e.physics) || 0) + (Number(e.chemistry) || 0) + (Number(e.maths) || 0);
                    if (entry.physics != null || entry.chemistry != null || entry.maths != null) {
                        e.physics = Math.max(Number(e.physics) || 0, Number(entry.physics) || 0);
                        e.chemistry = Math.max(Number(e.chemistry) || 0, Number(entry.chemistry) || 0);
                        e.maths = Math.max(Number(e.maths) || 0, Number(entry.maths) || 0);
                    } else if (c > curTotal) {
                        // Cloud carries only a total; attribute the extra to physics to preserve the figure.
                        e.physics = (Number(e.physics) || 0) + (c - curTotal);
                    }
                    e.count = (Number(e.physics) || 0) + (Number(e.chemistry) || 0) + (Number(e.maths) || 0);
                    e.date = e.date || entry.date;
                });
                try { await idbSet(DAILY_SOLVED_LEDGER, ledger); } catch (e) {}
                const mergedArr = Object.keys(ledger).map(d => ({ date: d, ...(ledger[d] || {}) })).sort((a, b) => a.date.localeCompare(b.date));
                try { await idbSet('jeemax_daily_history', mergedArr); } catch (e) {}
                _historyLastWritten = mergedArr; // keep the write-elision marker truthful
            }
            // ══════════════════════════════════════════════════════════════════════
            // ✅ FIX: SAFE ROLLOVER — preserve local progress on date mismatch
            //
            // Previous code had a destructive `else` branch that zeroed out
            // `solved` and `studySecs` whenever cloudState.date !== todayStr.
            // This wiped today's local progress whenever a date-rollover or
            // a stale cloud sync occurred.
            //
            // New strategy:
            //   • Same-date  → merge via Math.max (no data loss, unchanged).
            //   • Stale-date → leave local counters INTACT. The cloud data
            //     belongs to a previous day and must NOT overwrite today's
            //     tracking. A stale cloud snapshot is simply ignored for
            //     daily counters; it was already folded into dailyHistory
            //     above. Local state is always authoritative for the
            //     *current* tracking window.
            // ══════════════════════════════════════════════════════════════════════
            const todayStr = todayLocalKey();
            if (cloudState.date === todayStr) {
                // Cloud is current — high-water-mark merge preserves the
                // larger of local vs. cloud for each subject.
                if (cloudState.solved) {
                    solved.physics   = Math.max(solved.physics,   cloudState.solved.physics   || 0);
                    solved.chemistry = Math.max(solved.chemistry, cloudState.solved.chemistry || 0);
                    solved.maths     = Math.max(solved.maths,     cloudState.solved.maths     || 0);
                }
                if (cloudState.studySecs) {
                    studySecs.physics   = Math.max(studySecs.physics,   cloudState.studySecs.physics   || 0);
                    studySecs.chemistry = Math.max(studySecs.chemistry, cloudState.studySecs.chemistry || 0);
                    studySecs.maths     = Math.max(studySecs.maths,     cloudState.studySecs.maths     || 0);
                }
            }
            // ── Elo Matrix: last-write-wins via eloUpdatedAt stamp. Ratings
            // are cumulative skill capital — unlike daily counters, they are
            // NOT date-scoped. LWW lets real (downward) changes propagate
            // instead of the old high-water-mark merge. ──
            _mergeEloFromCloud(cloudState.elo, cloudState.eloUpdatedAt);
            // else: stale cloud date — LOCAL WINS. Intentionally no-op.
            // The daily counters belong to the current local day; a
            // yesterday-cloud snapshot has no authority to zero them out.
            _ui('updateUI'); _ui('updateStudyTimeHeader'); _ui('renderErrorMatrixFromBank');
        }
    } catch (e) { console.error("Failed to download state from cloud:", e); } finally { if (!isBackground) hideLoading(); }
}

// ==================== PERMANENT DAILY HISTORY TRACKER ====================
// Daily solved counts are stored in IndexedDB and NEVER deleted. Every date a
// question was solved is reconstructed from the question bank (which itself
// lives permanently in IndexedDB), merged with today's live counters, and
// written back. Old days are never shifted out.
const DAILY_SOLVED_LEDGER = 'jeemax_solved_by_date_v1';

// Snapshot a ledger for the unchanged-write check below (entries are mutated
// in place by the merge + normalization loops).
function _snapshotLedger(ledger) {
    const snap = {};
    for (const d in ledger) {
        const e = ledger[d];
        if (!e || typeof e !== 'object') { snap[d] = null; continue; }
        snap[d] = { date: e.date, physics: e.physics, chemistry: e.chemistry, maths: e.maths, count: e.count };
    }
    return snap;
}
function _ledgerEquals(ledger, snap) {
    const keys = Object.keys(ledger);
    if (keys.length !== Object.keys(snap).length) return false;
    for (const d of keys) {
        const e = ledger[d], s = snap[d];
        if (!e || typeof e !== 'object') { if (s !== null) return false; continue; }
        if (!s) return false;
        if ((e.date || undefined) !== (s.date || undefined)) return false;
        if ((Number(e.physics) || 0) !== (Number(s.physics) || 0)) return false;
        if ((Number(e.chemistry) || 0) !== (Number(s.chemistry) || 0)) return false;
        if ((Number(e.maths) || 0) !== (Number(s.maths) || 0)) return false;
        if ((Number(e.count) || 0) !== (Number(s.count) || 0)) return false;
    }
    return true;
}

export async function persistSolvedByDate() {
    // 1) Rebuild every date from the question bank's solve timestamps.
    const byDate = {};
    const qb = AppState.questionBank || [];
    for (const q of qb) {
        if (!q || q.status !== 'solved') continue;
        const t = q.lastReviewedAt || q.solvedAt || q.ts || q.date;
        if (!t) continue;
        const d = formatDateKey(new Date(t));
        if (!byDate[d]) byDate[d] = { physics: 0, chemistry: 0, maths: 0 };
        byDate[d][normSubjKey(q.subject)]++;
    }
    // 2) Always fold today's live counters in (they may not be in the bank yet).
    const today = todayLocalKey();
    const todayE = byDate[today] || (byDate[today] = { physics: 0, chemistry: 0, maths: 0 });
    todayE.physics = Math.max(todayE.physics, solved.physics || 0);
    todayE.chemistry = Math.max(todayE.chemistry, solved.chemistry || 0);
    todayE.maths = Math.max(todayE.maths, solved.maths || 0);
    // 3) Merge into the permanent ledger — max per subject, union of all dates.
    let ledger = {};
    try { ledger = (await idbGet(DAILY_SOLVED_LEDGER)) || {}; } catch (e) { ledger = {}; }
    // This call just read the freshest stored ledger, so a skipped write below
    // only ever elides a write of byte-identical content (multi-tab safe).
    const asRead = _snapshotLedger(ledger);
    for (const d in byDate) {
        const cur = ledger[d];
        const b = byDate[d];
        if (cur && typeof cur === 'object') {
            cur.physics   = Math.max(Number(cur.physics)   || 0, b.physics);
            cur.chemistry = Math.max(Number(cur.chemistry) || 0, b.chemistry);
            cur.maths     = Math.max(Number(cur.maths)     || 0, b.maths);
        } else {
            ledger[d] = { date: d, physics: b.physics, chemistry: b.chemistry, maths: b.maths };
        }
    }
    for (const d in ledger) {
        const e = ledger[d];
        if (e && typeof e === 'object') {
            e.date = e.date || d;
            e.count = (Number(e.physics) || 0) + (Number(e.chemistry) || 0) + (Number(e.maths) || 0);
        }
    }
    if (_ledgerEquals(ledger, asRead)) return ledger;
    try { await idbSet(DAILY_SOLVED_LEDGER, ledger); } catch (e) {}
    return ledger;
}

export async function getSolvedByDate() {
    try { return (await idbGet(DAILY_SOLVED_LEDGER)) || {}; } catch (e) { return {}; }
}

/**
 * Fold the live daily counters into a SPECIFIC day's ledger entry.
 * Called by the midnight rollover with YESTERDAY's key BEFORE the live
 * counters are zeroed — otherwise a solve at 23:59:59 whose save lands
 * after the reset is credited to neither day (and pollutes the new day).
 */
export async function settleDayCounters(dateKey) {
    if (!dateKey || typeof dateKey !== 'string') return;
    try {
        const ledger = (await idbGet(DAILY_SOLVED_LEDGER)) || {};
        const e = ledger[dateKey] || (ledger[dateKey] = { date: dateKey, physics: 0, chemistry: 0, maths: 0 });
        e.physics   = Math.max(Number(e.physics)   || 0, Number(solved.physics)   || 0);
        e.chemistry = Math.max(Number(e.chemistry) || 0, Number(solved.chemistry) || 0);
        e.maths     = Math.max(Number(e.maths)     || 0, Number(solved.maths)     || 0);
        e.count     = e.physics + e.chemistry + e.maths;
        await idbSet(DAILY_SOLVED_LEDGER, ledger);
    } catch (e) { /* ledger is best-effort; the bank rebuild covers most cases */ }
}

let _historyLastWritten = null; // exact arr object last written to 'jeemax_daily_history'
function _historyEquals(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const x = a[i], y = b[i];
        if (x === y) continue;
        if (!x || !y) return false;
        if (x.date !== y.date) return false;
        if ((Number(x.physics) || 0) !== (Number(y.physics) || 0)) return false;
        if ((Number(x.chemistry) || 0) !== (Number(y.chemistry) || 0)) return false;
        if ((Number(x.maths) || 0) !== (Number(y.maths) || 0)) return false;
        if ((Number(x.count) || 0) !== (Number(y.count) || 0)) return false;
    }
    return true;
}

export async function getDailyHistory() {
    const ledger = await persistSolvedByDate();
    const arr = Object.keys(ledger)
        .map(d => ({ date: d, ...(ledger[d] || {}) }))
        .sort((a, b) => a.date.localeCompare(b.date));
    // Elide the IDB mirror write when the content matches what's already
    // stored — this runs on every save / render / streak refresh, and the
    // array is identical almost every time.
    if (!_historyEquals(arr, _historyLastWritten)) {
        try { await idbSet('jeemax_daily_history', arr); _historyLastWritten = arr; } catch (e) {}
    }
    try { window._dailyHistoryCache = arr; } catch (_) {}
    return arr;
}

export async function updateDailyHistory() { await getDailyHistory(); }
