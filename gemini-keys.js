/**
 * gemini-keys.js — Multi-API-key pool & per-model non-looping failure tracker.
 *
 * Strictly enforces dual-model usage (`gemini-4-hydrogen` and `gemini-decision-1`)
 * with zero model downgrades. When a key fails for a specific model, that key is
 * marked failed for THAT model only (until reset or local day rollover), and
 * requests automatically rotate to the next non-failed key without looping.
 */

export const HYDROGEN_MODEL = 'gemini-4-hydrogen';
export const DECISION_MODEL = 'gemini-decision-1';

const FAILED_STORAGE_KEY = 'jeemax_gemini_failed_keys_v1';

let _keys = [];
/** @type {Map<string, Map<string, { status: number, code: string, message: string, failedAt: number, dayKey: string }>>} */
const _failedByModel = new Map();
let _failuresHydrated = false;

function todayLocalDayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function notifyKeysUpdated() {
    try {
        if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
            document.dispatchEvent(new CustomEvent('jeemax:apikeys-updated'));
        }
    } catch (_) {}
}

function persistFailures() {
    try {
        if (typeof localStorage === 'undefined') return;
        const out = {};
        for (const [modelId, keyMap] of _failedByModel.entries()) {
            if (!keyMap || keyMap.size === 0) continue;
            out[modelId] = {};
            for (const [k, info] of keyMap.entries()) {
                out[modelId][k] = info;
            }
        }
        if (Object.keys(out).length === 0) {
            localStorage.removeItem(FAILED_STORAGE_KEY);
        } else {
            localStorage.setItem(FAILED_STORAGE_KEY, JSON.stringify(out));
        }
    } catch (_) {}
}

function ensureFailuresHydrated() {
    if (_failuresHydrated) return;
    _failuresHydrated = true;
    try {
        if (typeof localStorage === 'undefined') return;
        const raw = localStorage.getItem(FAILED_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;
        const today = todayLocalDayKey();
        let prunedAny = false;
        for (const [modelId, entries] of Object.entries(parsed)) {
            if (!entries || typeof entries !== 'object') continue;
            const map = new Map();
            for (const [key, info] of Object.entries(entries)) {
                if (!key || !info || typeof info !== 'object') {
                    prunedAny = true;
                    continue;
                }
                if (info.dayKey !== today) {
                    prunedAny = true;
                    continue;
                }
                map.set(key, info);
            }
            if (map.size > 0) _failedByModel.set(modelId, map);
        }
        if (prunedAny) persistFailures();
    } catch (_) {}
}

function normalizeKeyList(keys) {
    const out = [];
    const seen = new Set();
    if (!Array.isArray(keys)) return out;
    for (const raw of keys) {
        if (typeof raw !== 'string') continue;
        const k = raw.trim();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(k);
    }
    return out;
}

function pruneRemovedKeyFailures() {
    ensureFailuresHydrated();
    const valid = new Set(_keys);
    let changed = false;
    for (const [modelId, map] of _failedByModel.entries()) {
        for (const k of Array.from(map.keys())) {
            if (!valid.has(k)) {
                map.delete(k);
                changed = true;
            }
        }
        if (map.size === 0) _failedByModel.delete(modelId);
    }
    if (changed) persistFailures();
}

/**
 * Parse API keys from pasted text or uploaded file contents (.txt, .csv, .json).
 */
export function parseApiKeysFromText(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return [];

    // 1. Try JSON parsing first
    if (text.startsWith('[') || text.startsWith('{')) {
        try {
            const parsed = JSON.parse(text);
            const extracted = [];
            const pushVal = (v) => {
                if (typeof v === 'string') {
                    const t = v.trim();
                    if (t.length >= 8) extracted.push(t);
                } else if (v && typeof v === 'object') {
                    const candidate = v.key ?? v.apiKey ?? v.api_key ?? v.token ?? v.value;
                    if (typeof candidate === 'string' && candidate.trim().length >= 8) {
                        extracted.push(candidate.trim());
                    }
                }
            };
            if (Array.isArray(parsed)) {
                for (const item of parsed) pushVal(item);
            } else if (parsed && typeof parsed === 'object') {
                const arr = parsed.keys ?? parsed.apiKeys ?? parsed.api_keys;
                if (Array.isArray(arr)) {
                    for (const item of arr) pushVal(item);
                } else {
                    pushVal(parsed);
                }
            }
            const norm = normalizeKeyList(extracted);
            if (norm.length > 0) return norm;
        } catch (_) {
            // Fall through to line/token parsing
        }
    }

    // 2. Plain text / CSV / .env line-by-line parsing
    const found = [];
    const lines = text.split(/\r?\n/);
    for (let line of lines) {
        // Strip full-line or inline comments (# ... or // ...)
        line = line.replace(/(^|\s)(#|\/\/).*$/, '').trim();
        if (!line) continue;

        const tokens = line.split(/[\s,;]+/);
        for (let tok of tokens) {
            if (!tok) continue;
            // Strip optional KEY= / GEMINI_API_KEY= prefix
            tok = tok.replace(/^(?:[A-Za-z0-9_]*KEY[A-Za-z0-9_]*|API_KEY|KEY)\s*=\s*/i, '');
            // Strip surrounding quotes
            tok = tok.replace(/^["'`]+|["'`]+$/g, '').trim();
            if (tok.length >= 8) {
                found.push(tok);
            }
        }
    }
    return normalizeKeyList(found);
}

/**
 * Mask an API key for safe display in the UI.
 */
export function maskApiKey(key) {
    const k = String(key || '').trim();
    if (!k) return '';
    return k.length > 10 ? `${k.slice(0, 6)}…${k.slice(-4)}` : '••••';
}

/**
 * Replace the active API key pool with a normalized, deduplicated list.
 */
export function setApiKeyPool(keys) {
    _keys = normalizeKeyList(keys);
    pruneRemovedKeyFailures();
    notifyKeysUpdated();
    return [..._keys];
}

/**
 * Return a shallow copy of the current API key pool.
 */
export function getApiKeyPool() {
    return [..._keys];
}

/**
 * Append new keys (deduplicated) to the pool and return summary.
 */
export function addApiKeys(newKeys) {
    const incoming = normalizeKeyList(newKeys);
    const seen = new Set(_keys);
    let addedCount = 0;
    for (const k of incoming) {
        if (!seen.has(k)) {
            seen.add(k);
            _keys.push(k);
            addedCount++;
        }
    }
    if (addedCount > 0) {
        notifyKeysUpdated();
    }
    return {
        addedCount,
        totalCount: _keys.length,
        keys: [..._keys],
    };
}

/**
 * Remove an API key by index or exact key string.
 */
export function removeApiKey(keyOrIndex) {
    if (typeof keyOrIndex === 'number') {
        if (keyOrIndex >= 0 && keyOrIndex < _keys.length) {
            _keys.splice(keyOrIndex, 1);
        }
    } else if (typeof keyOrIndex === 'string') {
        const target = keyOrIndex.trim();
        _keys = _keys.filter(k => k !== target);
    }
    pruneRemovedKeyFailures();
    notifyKeysUpdated();
    return [..._keys];
}

/**
 * Return failure metadata if `key` has failed for `modelId` today, else null.
 */
export function getFailedInfoForModel(modelId, key) {
    ensureFailuresHydrated();
    const map = _failedByModel.get(modelId);
    if (!map) return null;
    const info = map.get(key);
    if (!info) return null;
    if (info.dayKey !== todayLocalDayKey()) {
        map.delete(key);
        if (map.size === 0) _failedByModel.delete(modelId);
        persistFailures();
        return null;
    }
    return { ...info };
}

/**
 * Return true if `key` is currently marked failed for `modelId`.
 */
export function isKeyFailedForModel(modelId, key) {
    return getFailedInfoForModel(modelId, key) !== null;
}

/**
 * Mark `key` as failed for `modelId` so future requests skip it without looping.
 */
export function markKeyFailedForModel(modelId, key, err) {
    if (!modelId || !key) return;
    ensureFailuresHydrated();
    let map = _failedByModel.get(modelId);
    if (!map) {
        map = new Map();
        _failedByModel.set(modelId, map);
    }
    map.set(key, {
        status: Number(err?.status) || 0,
        code: String(err?.code || 'ERR'),
        message: String(err?.message || '').slice(0, 140),
        failedAt: Date.now(),
        dayKey: todayLocalDayKey(),
    });
    persistFailures();
    notifyKeysUpdated();
}

/**
 * Clear recorded key failures for one model or all models.
 */
export function resetFailedKeys(modelId = null) {
    ensureFailuresHydrated();
    if (modelId) {
        _failedByModel.delete(modelId);
    } else {
        _failedByModel.clear();
    }
    persistFailures();
    notifyKeysUpdated();
}

/**
 * Resolve all configured keys and filter out keys already marked failed for `modelId`.
 */
export function getCandidateKeysForModel(modelId, explicitKeyOrKeys = null) {
    let allKeys = [];
    if (Array.isArray(explicitKeyOrKeys) && explicitKeyOrKeys.length > 0) {
        allKeys = normalizeKeyList(explicitKeyOrKeys);
    } else if (_keys.length > 0) {
        allKeys = [..._keys];
        if (typeof explicitKeyOrKeys === 'string') {
            const extra = explicitKeyOrKeys.trim();
            if (extra && !allKeys.includes(extra)) {
                allKeys.push(extra);
            }
        }
    } else if (typeof explicitKeyOrKeys === 'string' && explicitKeyOrKeys.trim()) {
        allKeys = [explicitKeyOrKeys.trim()];
    }

    const availableKeys = allKeys.filter(k => !isKeyFailedForModel(modelId, k));
    return {
        allKeys,
        availableKeys,
        skippedCount: allKeys.length - availableKeys.length,
    };
}

/**
 * Execute `attemptFn` across non-failed keys for `modelId`.
 * Each failed key is recorded per-model so subsequent calls never loop over dead keys.
 */
export async function runWithModelKeyPool(
    modelId,
    explicitKeyOrKeys,
    attemptFn,
    { shouldAbort, onKeyFailed, makeNoKeyError, makeAllFailedError } = {}
) {
    const { allKeys, availableKeys } = getCandidateKeysForModel(modelId, explicitKeyOrKeys);
    if (allKeys.length === 0) {
        throw (makeNoKeyError ? makeNoKeyError() : new Error('No Gemini API key configured.'));
    }
    if (availableKeys.length === 0) {
        throw (makeAllFailedError
            ? makeAllFailedError(null, allKeys.length)
            : new Error(`All ${allKeys.length} API key(s) have already failed for ${modelId}. Reset key status or add new keys.`));
    }

    const tried = new Set();
    let lastError = null;
    for (let i = 0; i < availableKeys.length; i++) {
        const key = availableKeys[i];
        if (tried.has(key)) continue;
        tried.add(key);
        const meta = {
            keyIndex: allKeys.indexOf(key),
            totalKeys: allKeys.length,
            attemptNumber: i + 1,
        };
        try {
            return await attemptFn(key, meta);
        } catch (err) {
            lastError = err;
            if (shouldAbort && shouldAbort(err)) {
                throw err;
            }
            markKeyFailedForModel(modelId, key, err);
            if (typeof onKeyFailed === 'function') {
                try { onKeyFailed(key, err, meta); } catch (_) {}
            }
        }
    }

    throw (makeAllFailedError
        ? makeAllFailedError(lastError, allKeys.length)
        : (lastError || new Error(`All ${allKeys.length} API key(s) failed for ${modelId}.`)));
}
