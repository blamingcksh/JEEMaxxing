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

/**
 * Multimodal OCR model cascade ordered strictly by quality & free-tier quota
 * from AI Studio (never burns Hydrogen's rate limit on OCR).
 */
export const OCR_MODEL_HIERARCHY = Object.freeze([
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', rpm: 5, tpm: 250000, prefixes: ['gemini-3.8-flash'] },
    { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', rpm: 5, tpm: 250000, prefixes: ['gemini-3.6-flash'] },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', rpm: 15, tpm: 250000, prefixes: ['gemini-3.5-flash-lite'] },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', rpm: 15, tpm: 250000, prefixes: ['gemini-3.1-flash-lite'] },
    { id: 'gemini-robotics-er-2-preview', label: 'Gemini Robotics ER 2 Preview', rpm: 5, tpm: 250000, prefixes: ['gemini-robotics-er-2'] },
    { id: 'gemma-4-31b-it', label: 'Gemma 4 31B', rpm: 30, tpm: 16000, prefixes: ['gemma-4-31b'] },
    { id: 'gemma-4-26b-a4b-it', label: 'Gemma 4 26B', rpm: 30, tpm: 16000, prefixes: ['gemma-4-26b'] },
]);

const GENERATE_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
let _resolvedOcrCache = null; // { at: number, tiers: Array }
let _resolvedOcrInflight = null;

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
    { shouldAbort, onKeyFailed, makeNoKeyError, makeAllFailedError, startOffset = 0 } = {}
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

    const offset = availableKeys.length > 1
        ? (((Number(startOffset) || 0) % availableKeys.length) + availableKeys.length) % availableKeys.length
        : 0;
    const orderedKeys = offset > 0
        ? [...availableKeys.slice(offset), ...availableKeys.slice(0, offset)]
        : availableKeys;

    const tried = new Set();
    let lastError = null;
    for (let i = 0; i < orderedKeys.length; i++) {
        const key = orderedKeys[i];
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

// ── Multimodal OCR Hierarchy & Discovery Cascade ─────────────────────────────

export function resetOcrModelCache() {
    _resolvedOcrCache = null;
    _resolvedOcrInflight = null;
}

function isExcludedOcrVariant(modelId) {
    const low = String(modelId || '').toLowerCase();
    return /(?:tts|image|transcribe|audio|embedding|live|robotics-.*audio|veo|lyria)/.test(low);
}

/**
 * Query `/v1beta/models` once per session to resolve live preview/instruct model IDs
 * matching `OCR_MODEL_HIERARCHY` prefixes; falls back cleanly to static IDs.
 */
export async function resolveOcrModelHierarchy(explicitKeyOrKeys = null, { signal } = {}) {
    const staticTiers = OCR_MODEL_HIERARCHY.map(t => ({ ...t }));
    if (_resolvedOcrCache && (Date.now() - _resolvedOcrCache.at) < 30 * 60 * 1000) {
        return _resolvedOcrCache.tiers.map(t => ({ ...t }));
    }
    if (_resolvedOcrInflight) {
        return _resolvedOcrInflight;
    }

    const { allKeys } = getCandidateKeysForModel(OCR_MODEL_HIERARCHY[0].id, explicitKeyOrKeys);
    const key = allKeys[0];
    if (!key || typeof fetch !== 'function') {
        return staticTiers;
    }

    _resolvedOcrInflight = (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const onUserAbort = () => ctrl.abort();
        if (signal) {
            if (signal.aborted) ctrl.abort();
            else signal.addEventListener('abort', onUserAbort, { once: true });
        }
        try {
            const res = await fetch(`${GENERATE_BASE}?key=${encodeURIComponent(key)}`, {
                method: 'GET',
                signal: ctrl.signal,
            });
            if (!res.ok) {
                _resolvedOcrCache = { at: Date.now(), tiers: staticTiers };
                return staticTiers;
            }
            const data = await res.json();
            const rawModels = Array.isArray(data?.models) ? data.models : [];
            const usableIds = rawModels
                .filter(m => {
                    const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
                    return methods.length === 0 || methods.includes('generateContent');
                })
                .map(m => String(m?.name || '').replace(/^models\//, '').trim())
                .filter(id => id && !isExcludedOcrVariant(id));

            const resolved = staticTiers.map(tier => {
                if (usableIds.includes(tier.id)) return tier;
                const matched = usableIds.find(id =>
                    tier.prefixes.some(pref => id === pref || id.startsWith(`${pref}-`))
                );
                return matched ? { ...tier, id: matched } : tier;
            });
            _resolvedOcrCache = { at: Date.now(), tiers: resolved };
            return resolved.map(t => ({ ...t }));
        } catch (_) {
            return staticTiers;
        } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onUserAbort);
            _resolvedOcrInflight = null;
        }
    })();

    return _resolvedOcrInflight;
}

async function fetchSingleOcrAttempt(modelId, key, payload, signal) {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
    }, 45000);
    const onUserAbort = () => ctrl.abort();
    if (signal) {
        if (signal.aborted) ctrl.abort();
        else signal.addEventListener('abort', onUserAbort, { once: true });
    }
    try {
        const res = await fetch(`${GENERATE_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(key)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: ctrl.signal,
        });
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            const err = new Error(`${modelId} failed (${res.status})${errTxt ? `: ${errTxt.slice(0, 100)}` : ''}`);
            err.status = res.status;
            err.code = res.status === 429
                ? 'RATE_LIMIT'
                : (res.status === 404 ? 'MODEL_NOT_FOUND' : (res.status === 400 ? 'BAD_REQUEST' : 'HTTP_ERROR'));
            throw err;
        }
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts;
        const text = Array.isArray(parts)
            ? parts.filter(p => p && p.thought !== true && typeof p.text === 'string').map(p => p.text).join('')
            : '';
        if (!text || !text.trim()) {
            const err = new Error(`${modelId} returned empty response`);
            err.code = 'EMPTY';
            throw err;
        }
        return text;
    } catch (err) {
        if (err && err.name === 'AbortError') {
            if (timedOut && !(signal && signal.aborted)) {
                const to = new Error(`${modelId} timed out after 45s — switching key/tier.`);
                to.code = 'TIMEOUT';
                to.status = 408;
                throw to;
            }
            const ab = new Error('OCR request aborted.');
            ab.code = 'ABORTED';
            throw ab;
        }
        throw err;
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onUserAbort);
    }
}

/**
 * Execute an OCR / multimodal vision call across `OCR_MODEL_HIERARCHY` with per-model
 * multi-key failover. Strictly NEVER uses `HYDROGEN_MODEL` (`gemini-4-hydrogen`).
 */
export async function callOcrHierarchyWithPool(apiKey, parts, {
    isJson = true,
    temperature = 0.0,
    signal,
    statusCallback,
    skipDiscovery = false,
} = {}) {
    if (signal && signal.aborted) {
        const err = new Error('OCR request aborted.');
        err.code = 'ABORTED';
        throw err;
    }

    const tiers = skipDiscovery
        ? OCR_MODEL_HIERARCHY.map(t => ({ ...t }))
        : await resolveOcrModelHierarchy(apiKey, { signal });

    const attempts = [];
    let lastError = null;
    let hadAnyKey = false;

    for (let tierIndex = 0; tierIndex < tiers.length; tierIndex++) {
        const tier = tiers[tierIndex];
        const { allKeys, availableKeys } = getCandidateKeysForModel(tier.id, apiKey);
        if (allKeys.length > 0) hadAnyKey = true;
        if (allKeys.length === 0) {
            throw new Error('No Gemini API key configured.');
        }
        if (availableKeys.length === 0) {
            attempts.push({ model: tier.id, skipped: true, reason: 'all_keys_failed' });
            continue;
        }

        const isGemma = tier.id.toLowerCase().startsWith('gemma-');
        const buildPayload = (withJsonMime) => {
            const generationConfig = { temperature };
            if (withJsonMime) {
                generationConfig.responseMimeType = 'application/json';
            }
            return { contents: [{ parts }], generationConfig };
        };

        let modelNotFound = false;
        try {
            const res = await runWithModelKeyPool(
                tier.id,
                apiKey,
                async (key, meta) => {
                    if (typeof statusCallback === 'function') {
                        statusCallback(`OCR · ${tier.label} (key #${meta.keyIndex + 1}/${meta.totalKeys})…`, tier, meta);
                    }
                    const wantJsonMime = Boolean(isJson && !isGemma);
                    try {
                        const text = await fetchSingleOcrAttempt(tier.id, key, buildPayload(wantJsonMime), signal);
                        return { text, keyIndex: meta.keyIndex };
                    } catch (err) {
                        if (err && err.code === 'ABORTED') throw err;
                        if (err && err.status === 404) {
                            modelNotFound = true;
                            throw err;
                        }
                        if (err && err.status === 400 && wantJsonMime) {
                            const text = await fetchSingleOcrAttempt(tier.id, key, buildPayload(false), signal);
                            return { text, keyIndex: meta.keyIndex };
                        }
                        throw err;
                    }
                },
                {
                    shouldAbort: (err) => Boolean(err && (err.code === 'ABORTED' || err.status === 404)),
                    onKeyFailed: (_key, err, meta) => {
                        attempts.push({ model: tier.id, keyIndex: meta.keyIndex, status: err?.status || 0, code: err?.code || 'ERR' });
                        if (typeof statusCallback === 'function') {
                            statusCallback(`⚠️ ${tier.label} key #${meta.keyIndex + 1} failed (${err?.code || err?.status || 'err'}), cascading…`, tier, meta);
                        }
                    },
                }
            );
            attempts.push({ model: tier.id, keyIndex: res.keyIndex, ok: true });
            if (typeof statusCallback === 'function') {
                statusCallback(`✅ OCR via ${tier.label} (key #${res.keyIndex + 1})`, tier, { keyIndex: res.keyIndex });
            }
            return {
                text: res.text,
                model: tier.id,
                modelLabel: tier.label,
                tierIndex,
                keyIndex: res.keyIndex,
                attempts,
            };
        } catch (err) {
            if (err && err.code === 'ABORTED') throw err;
            lastError = err;
            if (modelNotFound) {
                attempts.push({ model: tier.id, skipped: true, reason: '404_not_found' });
                if (typeof statusCallback === 'function') {
                    statusCallback(`⏭ ${tier.label} unavailable (404), trying next tier…`, tier, null);
                }
            }
        }
    }

    if (!hadAnyKey) {
        throw new Error('No Gemini API key configured.');
    }
    throw new Error(
        `All OCR model tiers exhausted (${tiers.map(t => t.id).join(' → ')})${lastError ? `: ${lastError.message}` : ''}`
    );
}
