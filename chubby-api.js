/**
 * chubby-api.js — Network client for CHUBBY's dual-model pipeline:
 *   1. Decision-1 (`POST /v1beta/decisions`) for closed-set prompt routing &
 *      candidate evidence scoring (high limits, 0 output tokens).
 *   2. Gemini 4 Hydrogen (`gemini-4-hydrogen:streamGenerateContent?alt=sse`)
 *      for grounded prose synthesis over capped evidence packs.
 *   3. Per-model multi-key failover (never downgrading to legacy 2.5 models,
 *      never looping on already-failed keys).
 */

import {
    buildRouterPayload,
    parseRouterResponse,
    routeLocally,
    buildEvidenceScorerPayload,
    buildChapterScorerPayload,
    buildPlanQuestionScorerPayload,
} from './chubby-engine.js';
import {
    HYDROGEN_MODEL,
    DECISION_MODEL,
    runWithModelKeyPool,
    getCandidateKeysForModel,
} from './gemini-keys.js';

const DECISIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/decisions';
const GENERATE_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class ChubbyApiError extends Error {
    constructor(message, { code = 'API_ERROR', status = 0, finishReason = null, blockReason = null } = {}) {
        super(message);
        this.name = 'ChubbyApiError';
        this.code = code;
        this.status = status;
        this.finishReason = finishReason;
        this.blockReason = blockReason;
    }
}

function createAbortSignal(userSignal, timeoutMs) {
    const controller = new AbortController();
    let timer = null;
    let timedOut = false;
    const onUserAbort = () => controller.abort();
    if (userSignal) {
        if (userSignal.aborted) controller.abort();
        else userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
    if (timeoutMs > 0) {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);
    }
    return {
        signal: controller.signal,
        isTimedOut: () => timedOut,
        isUserAborted: () => Boolean(userSignal && userSignal.aborted),
        cleanup: () => {
            if (timer) clearTimeout(timer);
            if (userSignal) userSignal.removeEventListener('abort', onUserAbort);
        },
    };
}

function isOnline() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
}

/**
 * Call Gemini Decisions API (`gemini-decision-1`) across non-failed keys.
 */
export async function callDecisionApi(apiKey, payload, { signal, timeoutMs = 12000 } = {}) {
    if (!isOnline()) throw new ChubbyApiError('Offline', { code: 'OFFLINE' });

    return runWithModelKeyPool(
        DECISION_MODEL,
        apiKey,
        async (key) => {
            const t0 = performance.now();
            const { signal: combinedSignal, cleanup, isUserAborted } = createAbortSignal(signal, timeoutMs);
            try {
                const res = await fetch(DECISIONS_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': key,
                    },
                    body: JSON.stringify(payload),
                    signal: combinedSignal,
                });
                const latencyMs = Math.round(performance.now() - t0);
                if (res.status === 429) {
                    throw new ChubbyApiError('Decision-1 rate limit reached (429).', { code: 'RATE_LIMIT', status: 429 });
                }
                if (res.status === 401 || res.status === 403) {
                    throw new ChubbyApiError(`Decision-1 auth/access error (${res.status}).`, { code: 'AUTH_OR_ACCESS', status: res.status });
                }
                if (!res.ok) {
                    const errTxt = await res.text().catch(() => '');
                    throw new ChubbyApiError(`Decision-1 failed (${res.status}): ${errTxt.slice(0, 140)}`, { code: 'HTTP_ERROR', status: res.status });
                }
                const data = await res.json();
                return { data, latencyMs };
            } catch (err) {
                if (err instanceof ChubbyApiError) throw err;
                if (err && err.name === 'AbortError') {
                    if (isUserAborted()) {
                        throw new ChubbyApiError('Decision request aborted.', { code: 'ABORTED' });
                    }
                    throw new ChubbyApiError('Decision request timed out — switching API key.', { code: 'TIMEOUT', status: 408 });
                }
                throw new ChubbyApiError(err ? err.message : 'Decision network error', { code: 'NETWORK_ERROR' });
            } finally {
                cleanup();
            }
        },
        {
            shouldAbort: (err) => Boolean(err && (err.code === 'ABORTED' || err.code === 'OFFLINE' || err.status === 400)),
            makeNoKeyError: () => new ChubbyApiError('No Gemini API key configured', { code: 'NO_KEY' }),
            makeAllFailedError: (last, total) => new ChubbyApiError(
                `All ${total} API key(s) failed for Decision-1${last ? `: ${last.message}` : ''}`,
                { code: 'ALL_KEYS_FAILED', status: last?.status || 0 }
            ),
        }
    );
}

/**
 * Route a user prompt reliably:
 * Decision-1 (across non-failed keys) -> deterministic local router.
 * Never downgrades to legacy models and never loops over failed keys.
 */
function applyRouterSafetyNets(parsed, prompt, ctx = {}) {
    if (!parsed || !parsed.filters) return parsed;
    const low = String(prompt || '').trim().toLowerCase();
    const studyTags = Array.isArray(ctx.studyTags) ? ctx.studyTags : [];
    if ((!parsed.filters.studyTag || parsed.filters.studyTag === 'any') && studyTags.length > 0) {
        const sortedSt = [...studyTags].filter(t => t && t.name).sort((a, b) => b.name.length - a.name.length);
        for (const st of sortedSt) {
            const sn = String(st.name).toLowerCase();
            if (sn.length >= 3 && low.includes(sn)) {
                parsed.filters.studyTag = st.name;
                break;
            }
        }
    }
    const isStudyTagList = (!parsed.filters.studyTag || parsed.filters.studyTag === 'any')
        && !/\bquestions?\b/i.test(low)
        && /\b(?:my\s+(?:study\s+)?tags?|list\s+(?:my\s+)?(?:study\s+)?tags?|show\s+(?:my\s+)?(?:study\s+)?tags?|all\s+(?:study\s+)?tags?|what\s+(?:study\s+)?tags?\s+do\s+i\s+have)\b/i.test(low);
    if (isStudyTagList) {
        parsed.filters.intent = 'study_tags_status';
        parsed.lane = 'exact';
    }
    if (!parsed.sessionAction) parsed.sessionAction = 'none';
    if (!parsed.focusGoal) parsed.focusGoal = 'balanced';
    if (!parsed.targetSubjects) parsed.targetSubjects = 'all_three';

    // Safety net for active plan follow-ups/launches & explicit multi-subject requests
    const localHint = routeLocally(prompt, ctx);
    if (ctx.activeContext && ctx.activeContext.hasActivePlan && parsed.sessionAction === 'none' && localHint.sessionAction && localHint.sessionAction !== 'none') {
        parsed.sessionAction = localHint.sessionAction;
        if (localHint.sessionAction === 'tweak_plan') {
            parsed.filters.intent = 'plan';
            parsed.lane = 'synthesis';
        } else if (localHint.sessionAction === 'ask_followup') {
            parsed.lane = 'synthesis';
        }
    }
    if (parsed.targetSubjects === 'all_three' && localHint.targetSubjects && localHint.targetSubjects !== 'all_three') {
        parsed.targetSubjects = localHint.targetSubjects;
    }
    if (parsed.focusGoal === 'balanced' && localHint.focusGoal && localHint.focusGoal !== 'balanced') {
        parsed.focusGoal = localHint.focusGoal;
    }
    return parsed;
}

export async function routePromptWithApi(apiKey, prompt, ctx = {}) {
    const t0 = performance.now();
    const { allKeys, availableKeys } = getCandidateKeysForModel(DECISION_MODEL, apiKey);
    if (availableKeys.length > 0 && isOnline()) {
        try {
            const { payload, chapterKeyMap, tagKeyMap, studyTagKeyMap } = buildRouterPayload(prompt, ctx);
            const { data, latencyMs } = await callDecisionApi(apiKey, payload, { signal: ctx.signal });
            const parsed = applyRouterSafetyNets(parseRouterResponse(data, {
                chapterKeyMap,
                tagKeyMap,
                studyTagKeyMap,
                prevFilters: ctx.prevFilters,
            }), prompt, ctx);
            return {
                ...parsed,
                routerEngine: 'DECISION-1',
                latencyMs,
                fallbackNotice: null,
            };
        } catch (err) {
            if (ctx.signal && ctx.signal.aborted) throw err;
            // Fall through directly to deterministic local router (no legacy model downgrade)
        }
    }

    const local = routeLocally(prompt, ctx);
    const { availableKeys: remainingAfterAttempt } = getCandidateKeysForModel(DECISION_MODEL, apiKey);
    return {
        ...local,
        routerEngine: 'LOCAL',
        latencyMs: Math.round(performance.now() - t0),
        fallbackNotice: !isOnline()
            ? 'Offline · local exact router'
            : (allKeys.length === 0
                ? 'No API key · local exact router'
                : (remainingAfterAttempt.length === 0
                    ? 'All Decision-1 keys failed · local exact router'
                    : 'Decision-1 unavailable · local exact router')),
    };
}

/**
 * Score candidate evidence questions using Decision-1 (`score` rubric).
 * Skips the network call if <= 15 candidates or offline/no available key, returning null
 * so buildEvidencePack uses deterministic salience ranking cleanly.
 */
export async function scoreEvidenceWithApi(apiKey, prompt, candidates, { signal } = {}) {
    if (!Array.isArray(candidates) || candidates.length <= 15) return null;
    if (!isOnline() || getCandidateKeysForModel(DECISION_MODEL, apiKey).availableKeys.length === 0) return null;
    try {
        const payload = buildEvidenceScorerPayload(prompt, candidates);
        const { data } = await callDecisionApi(apiKey, payload, { signal, timeoutMs: 12000 });
        return data;
    } catch (_) {
        return null;
    }
}

export async function scorePlanChaptersWithApi(apiKey, prompt, candidateChapters, opts = {}) {
    if (!Array.isArray(candidateChapters) || candidateChapters.length <= 1) return null;
    if (!isOnline() || getCandidateKeysForModel(DECISION_MODEL, apiKey).availableKeys.length === 0) return null;
    try {
        const payload = buildChapterScorerPayload(prompt, candidateChapters, opts);
        const { data } = await callDecisionApi(apiKey, payload, { signal: opts.signal, timeoutMs: 12000 });
        return data;
    } catch (_) {
        return null;
    }
}

export async function scorePlanQuestionsWithApi(apiKey, prompt, candidates, opts = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    if (!isOnline() || getCandidateKeysForModel(DECISION_MODEL, apiKey).availableKeys.length === 0) return null;
    try {
        const payload = buildPlanQuestionScorerPayload(prompt, candidates, opts);
        const { data } = await callDecisionApi(apiKey, payload, { signal: opts.signal, timeoutMs: 12000 });
        return data;
    } catch (_) {
        return null;
    }
}

/**
 * On-demand Decision-1 sorter/classifier tool callable directly by Hydrogen.
 * Supports `mode: 'score'` (rank up to 60 items by criteria) or `mode: 'classify'`
 * (bucket items into `options`).
 */
export async function callDecisionSorterWithApi(apiKey, {
    mode = 'score',
    instruction = '',
    items = [],
    criteria,
    options,
    topK = 15,
} = {}, { signal } = {}) {
    const cleanItems = (Array.isArray(items) ? items : []).slice(0, 60).map((it, idx) => {
        if (it && typeof it === 'object') {
            return {
                id: String(it.id ?? idx),
                label: String(it.label ?? it.name ?? it.chapter ?? it.id ?? `Item ${idx}`).slice(0, 80),
                summary: String(it.summary ?? it.text ?? it.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
            };
        }
        return { id: String(idx), label: String(it ?? `Item ${idx}`).slice(0, 80), summary: '' };
    });

    if (cleanItems.length === 0) {
        return { ok: true, engine: 'DECISION-1', mode, results: [] };
    }

    const limit = Math.max(1, Math.min(60, Number(topK) || 15));
    const isClassify = mode === 'classify' && Array.isArray(options) && options.length >= 2;
    const scoreCriteria = (Array.isArray(criteria) && criteria.length >= 2)
        ? criteria.map(String).slice(0, 6)
        : ['Low', 'Moderate', 'Strong', 'Top priority'];
    const classifyOptions = isClassify ? options.map(String).slice(0, 12) : [];

    const lines = cleanItems.map((it, i) =>
        `[${i}] id=${it.id} label="${it.label}"${it.summary ? ` info="${it.summary}"` : ''}`
    );
    const questions = {};
    cleanItems.forEach((it, i) => {
        if (isClassify) {
            questions[`item_${i}`] = {
                type: 'classify',
                instructions: `Classify item [${i}] (${it.label}) per: ${instruction || 'best matching category'}.`,
                options: classifyOptions,
            };
        } else {
            questions[`item_${i}`] = {
                type: 'score',
                instructions: `Score item [${i}] (${it.label}) for: ${instruction || 'relevance and priority'}.`,
                criteria: scoreCriteria,
            };
        }
    });

    const payload = {
        model: DECISION_MODEL,
        input: `Sorting task: ${String(instruction || 'Rank candidates').trim()}\nItems:\n${lines.join('\n')}`,
        questions,
    };

    if (!isOnline() || getCandidateKeysForModel(DECISION_MODEL, apiKey).availableKeys.length === 0) {
        return {
            ok: true,
            engine: 'FALLBACK',
            mode: isClassify ? 'classify' : 'score',
            note: !isOnline() ? 'Offline' : 'No Decision-1 API key available',
            results: cleanItems.slice(0, limit).map((it, i) => ({
                ...it,
                rank: i + 1,
                score: null,
                choice: isClassify ? classifyOptions[0] : null,
                confidence: null,
            })),
        };
    }

    try {
        const { data, latencyMs } = await callDecisionApi(apiKey, payload, { signal, timeoutMs: 12000 });
        const answers = (data && data.answers) || {};
        const scored = cleanItems.map((it, i) => {
            const ans = answers[`item_${i}`] || {};
            const numericScore = Number.isFinite(Number(ans.score)) ? Number(ans.score) : null;
            const confidence = Number.isFinite(Number(ans.confidence)) ? Number(ans.confidence) : null;
            return {
                ...it,
                index: i,
                score: numericScore,
                choice: ans.choice ?? null,
                confidence,
            };
        });
        if (!isClassify) {
            scored.sort((a, b) => ((b.score ?? -1) - (a.score ?? -1)) || ((b.confidence ?? 0) - (a.confidence ?? 0)) || (a.index - b.index));
        }
        return {
            ok: true,
            engine: 'DECISION-1',
            mode: isClassify ? 'classify' : 'score',
            latencyMs,
            results: scored.slice(0, limit).map((r, idx) => ({
                rank: idx + 1,
                id: r.id,
                label: r.label,
                score: r.score,
                choice: r.choice,
                confidence: r.confidence,
            })),
        };
    } catch (err) {
        if (signal && signal.aborted) throw err;
        return {
            ok: true,
            engine: 'FALLBACK',
            mode: isClassify ? 'classify' : 'score',
            note: err?.message || 'Decision-1 unavailable',
            results: cleanItems.slice(0, limit).map((it, i) => ({
                ...it,
                rank: i + 1,
                score: null,
                choice: isClassify ? classifyOptions[0] : null,
                confidence: null,
            })),
        };
    }
}

// ── Gemini 4 Hydrogen Streaming & Multi-Key Failover ─────────────────────────

function extractVisibleTextFromParts(parts) {
    if (!Array.isArray(parts)) return '';
    let out = '';
    for (const p of parts) {
        if (!p || p.thought === true) continue;
        if (typeof p.text === 'string') out += p.text;
    }
    return out;
}

function stripThinkingConfigOnly(body) {
    const cloned = JSON.parse(JSON.stringify(body || {}));
    if (cloned.generationConfig && 'thinkingConfig' in cloned.generationConfig) {
        delete cloned.generationConfig.thinkingConfig;
        if (Object.keys(cloned.generationConfig).length === 0) {
            delete cloned.generationConfig;
        }
    }
    return cloned;
}

function sleepMs(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
            reject(new ChubbyApiError('Synthesis request aborted or timed out.', { code: 'ABORTED' }));
            return;
        }
        let timer = null;
        const onAbort = () => {
            if (timer) clearTimeout(timer);
            reject(new ChubbyApiError('Synthesis request aborted or timed out.', { code: 'ABORTED' }));
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => {
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
    });
}

function recordDiag(entry) {
    try {
        if (typeof window !== 'undefined') {
            window.__chubbyLastDiag = { ts: Date.now(), ...entry };
        }
    } catch (_) {}
}

async function runSingleHydrogenStream(apiKey, modelId, requestBody, { onChunk, signal, timeoutMs = 90000 } = {}) {
    const url = `${GENERATE_BASE}/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const body = requestBody;
    const t0 = performance.now();
    const { signal: combinedSignal, cleanup, isUserAborted } = createAbortSignal(signal, timeoutMs);

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: combinedSignal,
        });

        if (res.status === 429) {
            throw new ChubbyApiError(`${modelId} rate limit reached (429). Wait a moment and retry.`, { code: 'RATE_LIMIT', status: 429 });
        }
        if (res.status === 400) {
            const msg = await res.text().catch(() => '');
            throw new ChubbyApiError(`${modelId} invalid request (400): ${msg.slice(0, 140)}`, { code: 'BAD_REQUEST', status: 400 });
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
            throw new ChubbyApiError(`${modelId} unavailable (${res.status})`, { code: 'MODEL_UNAVAILABLE', status: res.status });
        }
        if (!res.ok) {
            const msg = await res.text().catch(() => '');
            throw new ChubbyApiError(`${modelId} failed (${res.status}): ${msg.slice(0, 140)}`, { code: 'HTTP_ERROR', status: res.status });
        }

        const ctype = (res.headers && res.headers.get('content-type')) || '';
        // If server/proxy returned a plain JSON response instead of SSE stream
        if (!res.body || ctype.includes('application/json')) {
            const data = await res.json();
            const full = Array.isArray(data)
                ? data.map(d => extractVisibleTextFromParts(d?.candidates?.[0]?.content?.parts)).join('')
                : extractVisibleTextFromParts(data?.candidates?.[0]?.content?.parts);
            if (!full) throw new ChubbyApiError(`${modelId} returned empty response`, { code: 'EMPTY' });
            if (typeof onChunk === 'function') onChunk(full, full);
            return { text: full, latencyMs: Math.round(performance.now() - t0) };
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let accumulated = '';
        let inlineError = null;
        let lastFinishReason = null;
        let blockReason = null;

        const processLine = (line) => {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) return;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr || jsonStr === '[DONE]') return;
            try {
                const chunkObj = JSON.parse(jsonStr);
                if (chunkObj && chunkObj.error) {
                    inlineError = {
                        status: Number(chunkObj.error.code) || 0,
                        message: String(chunkObj.error.message || 'Stream error'),
                    };
                    return;
                }
                if (chunkObj?.candidates?.[0]?.finishReason) {
                    lastFinishReason = chunkObj.candidates[0].finishReason;
                }
                if (chunkObj?.promptFeedback?.blockReason) {
                    blockReason = chunkObj.promptFeedback.blockReason;
                }
                const delta = extractVisibleTextFromParts(chunkObj?.candidates?.[0]?.content?.parts);
                if (delta) {
                    accumulated += delta;
                    if (typeof onChunk === 'function') onChunk(delta, accumulated);
                }
            } catch (_) {
                // Ignore partial/keepalive SSE frames
            }
        };

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';
            for (const line of lines) processLine(line);
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
            for (const line of buffer.split(/\r?\n/)) processLine(line);
        }

        if (!accumulated && inlineError) {
            const st = inlineError.status;
            const code = st === 429
                ? 'RATE_LIMIT'
                : (st === 400 ? 'BAD_REQUEST' : ((st === 401 || st === 403 || st === 404) ? 'MODEL_UNAVAILABLE' : 'HTTP_ERROR'));
            throw new ChubbyApiError(`${modelId} stream error (${st || 'ERR'}): ${inlineError.message.slice(0, 140)}`, { code, status: st });
        }

        if (!accumulated) {
            throw new ChubbyApiError(`${modelId} stream ended with empty output`, {
                code: 'EMPTY',
                finishReason: lastFinishReason,
                blockReason,
            });
        }
        return { text: accumulated, latencyMs: Math.round(performance.now() - t0) };
    } catch (err) {
        if (err instanceof ChubbyApiError) throw err;
        if (err && err.name === 'AbortError') {
            if (isUserAborted()) {
                throw new ChubbyApiError('Synthesis request aborted.', { code: 'ABORTED' });
            }
            throw new ChubbyApiError('Synthesis stream timed out — switching API key.', { code: 'TIMEOUT', status: 408 });
        }
        throw new ChubbyApiError(err ? err.message : 'Network error during synthesis', { code: 'NETWORK_ERROR' });
    } finally {
        cleanup();
    }
}

async function runSingleNonStream(apiKey, modelId, requestBody, { signal, timeoutMs = 90000 } = {}) {
    const url = `${GENERATE_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = requestBody;
    const t0 = performance.now();
    const { signal: combinedSignal, cleanup, isUserAborted } = createAbortSignal(signal, timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: combinedSignal,
        });
        if (res.status === 429) throw new ChubbyApiError(`${modelId} rate limit (429)`, { code: 'RATE_LIMIT', status: 429 });
        if (res.status === 400) {
            const msg = await res.text().catch(() => '');
            throw new ChubbyApiError(`${modelId} invalid request (400): ${msg.slice(0, 140)}`, { code: 'BAD_REQUEST', status: 400 });
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
            throw new ChubbyApiError(`${modelId} unavailable (${res.status})`, { code: 'MODEL_UNAVAILABLE', status: res.status });
        }
        if (!res.ok) {
            const msg = await res.text().catch(() => '');
            throw new ChubbyApiError(`${modelId} failed (${res.status}): ${msg.slice(0, 140)}`, { code: 'HTTP_ERROR', status: res.status });
        }
        const data = await res.json();
        const text = extractVisibleTextFromParts(data?.candidates?.[0]?.content?.parts);
        if (!text) {
            throw new ChubbyApiError(`${modelId} returned empty text`, {
                code: 'EMPTY',
                finishReason: data?.candidates?.[0]?.finishReason || null,
                blockReason: data?.promptFeedback?.blockReason || null,
            });
        }
        return { text, latencyMs: Math.round(performance.now() - t0) };
    } catch (err) {
        if (err instanceof ChubbyApiError) throw err;
        if (err && err.name === 'AbortError') {
            if (isUserAborted()) {
                throw new ChubbyApiError('Synthesis request aborted.', { code: 'ABORTED' });
            }
            throw new ChubbyApiError('Synthesis request timed out — switching API key.', { code: 'TIMEOUT', status: 408 });
        }
        throw new ChubbyApiError(err ? err.message : 'Network error during synthesis', { code: 'NETWORK_ERROR' });
    } finally {
        cleanup();
    }
}

/**
 * Stream synthesis strictly from Gemini 4 Hydrogen (`gemini-4-hydrogen`),
 * with targeted per-key self-healing (`400` -> retry without `thinkingConfig`,
 * `503` -> brief backoff retry, `NETWORK_ERROR` -> non-stream retry) and
 * non-looping failover across configured API keys. Never downgrades models.
 */
export async function streamHydrogenSynthesis(apiKey, requestBody, { onChunk, signal } = {}) {
    if (!isOnline()) {
        throw new ChubbyApiError('Offline · Gemini 4 Hydrogen synthesis requires an internet connection.', { code: 'OFFLINE' });
    }

    return runWithModelKeyPool(
        HYDROGEN_MODEL,
        apiKey,
        async (key, meta) => {
            try {
                const res = await runSingleHydrogenStream(key, HYDROGEN_MODEL, requestBody, { onChunk, signal });
                return {
                    text: res.text,
                    model: HYDROGEN_MODEL,
                    modelBadge: 'HYDROGEN',
                    isFallback: false,
                    latencyMs: res.latencyMs,
                    keyIndex: meta.keyIndex,
                };
            } catch (err) {
                if (err && (err.code === 'ABORTED' || err.code === 'OFFLINE')) {
                    throw err;
                }
                recordDiag({
                    model: HYDROGEN_MODEL,
                    keyIndex: meta.keyIndex,
                    code: err?.code || 'ERR',
                    status: err?.status || 0,
                    finishReason: err?.finishReason || null,
                    blockReason: err?.blockReason || null,
                    message: err?.message || '',
                });

                // Self-healing retries on the SAME key (400 thinkingConfig reject, transient 503, or stream transport error)
                let retryPromise = null;
                if (err && err.code === 'BAD_REQUEST') {
                    retryPromise = runSingleHydrogenStream(key, HYDROGEN_MODEL, stripThinkingConfigOnly(requestBody), { onChunk, signal });
                } else if (err && err.status === 503) {
                    await sleepMs(1200, signal);
                    retryPromise = runSingleHydrogenStream(key, HYDROGEN_MODEL, requestBody, { onChunk, signal });
                } else if (err && err.code === 'NETWORK_ERROR') {
                    retryPromise = runSingleNonStream(key, HYDROGEN_MODEL, requestBody, { signal }).then((r) => {
                        if (typeof onChunk === 'function') onChunk(r.text, r.text);
                        return r;
                    });
                }

                if (retryPromise) {
                    try {
                        const retryRes = await retryPromise;
                        recordDiag({ model: HYDROGEN_MODEL, keyIndex: meta.keyIndex, recovered: true });
                        return {
                            text: retryRes.text,
                            model: HYDROGEN_MODEL,
                            modelBadge: 'HYDROGEN',
                            isFallback: false,
                            latencyMs: retryRes.latencyMs,
                            keyIndex: meta.keyIndex,
                        };
                    } catch (err2) {
                        recordDiag({
                            model: HYDROGEN_MODEL,
                            keyIndex: meta.keyIndex,
                            retryFailed: true,
                            code: err2?.code || 'ERR',
                            status: err2?.status || 0,
                            finishReason: err2?.finishReason || null,
                            blockReason: err2?.blockReason || null,
                            message: err2?.message || '',
                        });
                        throw err2;
                    }
                }
                throw err;
            }
        },
        {
            shouldAbort: (err) => Boolean(err && (err.code === 'ABORTED' || err.code === 'OFFLINE')),
            onKeyFailed: (_key, err, meta) => {
                console.warn('[Chubby]', HYDROGEN_MODEL, `key #${meta.keyIndex + 1} failed -> next key:`, err?.code || 'ERR', err?.status || '', err?.message || '');
            },
            makeNoKeyError: () => new ChubbyApiError('Add your Gemini API key in Config to unlock Gemini 4 Hydrogen answers.', { code: 'NO_KEY' }),
            makeAllFailedError: (last, total) => new ChubbyApiError(
                `All ${total} API key(s) failed for Gemini 4 Hydrogen${last ? `: ${last.message}` : '.'}`,
                { code: 'ALL_KEYS_FAILED', status: last?.status || 0 }
            ),
        }
    );
}


/**
 * Native function-calling loop strictly on Gemini 4 Hydrogen (`gemini-4-hydrogen`).
 * The raw model `content` (including every `thoughtSignature`) is echoed back verbatim each turn.
 * `executeTool(name, args)` returns a JSON-serialisable result object.
 * Rotates across non-failed keys on failure without downgrading models.
 */
function sanitizeJsonValue(val) {
    if (val === undefined) return null;
    try {
        return JSON.parse(JSON.stringify(val));
    } catch (_) {
        return { summary: String(val) };
    }
}

export async function runHydrogenAgentLoop(apiKey, systemText, userPrompt, toolDeclarations, executeTool, {
    signal, onStatus, onKeySwitch, thinkingLevel = 'LOW', maxTurns = 8, conversationHistory = [],
} = {}) {
    if (!isOnline()) throw new ChubbyApiError('Offline.', { code: 'OFFLINE' });

    const priorTurns = Array.isArray(conversationHistory)
        ? conversationHistory.slice(-6).filter(t => t && (t.role === 'user' || t.role === 'model') && Array.isArray(t.parts) && t.parts.length > 0)
        : [];
    const contents = [...priorTurns, { role: 'user', parts: [{ text: String(userPrompt || '') }] }];
    let useThinking = true;
    let text = '';
    const toolCalls = [];

    const callWithKey = async (key, thinkingEnabled) => {
        const body = {
            systemInstruction: { parts: [{ text: systemText || '' }] },
            contents,
            tools: [{ functionDeclarations: toolDeclarations }],
        };
        if (thinkingEnabled) {
            body.generationConfig = { thinkingConfig: { thinkingLevel } };
        }
        const url = `${GENERATE_BASE}/${encodeURIComponent(HYDROGEN_MODEL)}:generateContent?key=${encodeURIComponent(key)}`;
        const { signal: sig, cleanup, isUserAborted } = createAbortSignal(signal, 90000);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: sig,
            });
            if (!res.ok) {
                const errTxt = await res.text().catch(() => '');
                const code = res.status === 429
                    ? 'RATE_LIMIT'
                    : ((res.status === 401 || res.status === 403 || res.status === 404) ? 'MODEL_UNAVAILABLE' : (res.status === 400 ? 'BAD_REQUEST' : 'HTTP_ERROR'));
                throw new ChubbyApiError(`${HYDROGEN_MODEL} agent failed (${res.status})${errTxt ? `: ${errTxt.slice(0, 140)}` : ''}`, { code, status: res.status });
            }
            return await res.json();
        } catch (err) {
            if (err instanceof ChubbyApiError) throw err;
            if (err && err.name === 'AbortError') {
                if (isUserAborted()) {
                    throw new ChubbyApiError('Aborted.', { code: 'ABORTED' });
                }
                throw new ChubbyApiError(`${HYDROGEN_MODEL} agent timed out — switching key.`, { code: 'TIMEOUT', status: 408 });
            }
            throw new ChubbyApiError(err ? err.message : 'Network error', { code: 'NETWORK_ERROR' });
        } finally {
            cleanup();
        }
    };

    for (let turn = 0; turn < maxTurns; turn++) {
        let data;
        try {
            data = await runWithModelKeyPool(
                HYDROGEN_MODEL,
                apiKey,
                async (key, meta) => {
                    try {
                        return await callWithKey(key, useThinking);
                    } catch (err) {
                        if (err && (err.code === 'ABORTED' || err.code === 'OFFLINE')) throw err;
                        recordDiag({
                            model: HYDROGEN_MODEL,
                            agentTurn: turn,
                            keyIndex: meta.keyIndex,
                            code: err?.code || 'ERR',
                            status: err?.status || 0,
                            message: err?.message || '',
                        });
                        if (err && err.status === 400 && useThinking) {
                            useThinking = false;
                            return await callWithKey(key, false);
                        }
                        if (err && err.status === 503) {
                            await sleepMs(1200, signal);
                            return await callWithKey(key, useThinking);
                        }
                        throw err;
                    }
                },
                {
                    startOffset: turn,
                    shouldAbort: (err) => Boolean(err && (err.code === 'ABORTED' || err.code === 'OFFLINE')),
                    onKeyFailed: (_key, err, meta) => {
                        console.warn('[Chubby]', HYDROGEN_MODEL, `agent turn ${turn} key #${meta.keyIndex + 1} failed -> switching key:`, err?.code || 'ERR', err?.status || '', err?.message || '');
                        if (typeof onKeySwitch === 'function') {
                            try { onKeySwitch(meta, err); } catch (_) {}
                        }
                    },
                    makeNoKeyError: () => new ChubbyApiError('Missing API key.', { code: 'NO_KEY' }),
                    makeAllFailedError: (last, total) => new ChubbyApiError(
                        `All ${total} API key(s) failed for ${HYDROGEN_MODEL} agent${last ? `: ${last.message}` : '.'}`,
                        { code: 'ALL_KEYS_FAILED', status: last?.status || 0 }
                    ),
                }
            );
        } catch (err) {
            const hasSucceededTool = toolCalls.some(t => t && t.result && t.result.ok);
            if (turn > 0 && hasSucceededTool && err && err.code !== 'ABORTED') {
                return {
                    text,
                    toolCalls,
                    model: HYDROGEN_MODEL,
                    partialError: err.message || String(err),
                };
            }
            throw err;
        }
        const content = data?.candidates?.[0]?.content;
        const parts = Array.isArray(content?.parts) ? content.parts : [];
        const calls = parts.filter((p) => p && p.functionCall);
        const visible = extractVisibleTextFromParts(parts);
        if (visible) text = visible;
        if (!calls.length) break;

        contents.push({ role: content.role || 'model', parts: content.parts }); // verbatim, thoughtSignature intact
        const responseParts = [];
        const inlineImages = [];
        let shouldStopLoop = false;
        let turnAllOk = true;
        const turnSummaries = [];
        for (const p of calls) {
            const { name, args } = p.functionCall;
            if (typeof onStatus === 'function') onStatus(name, args, turn);
            let result;
            try { result = await executeTool(name, args || {}); }
            catch (e) { result = { error: String(e && e.message || e) }; }
            if (result && result._stopLoop === true) {
                shouldStopLoop = true;
                const { _stopLoop: _omitStop, ...rest } = result;
                result = rest;
            }
            if (result && result._inlineImage && result._inlineImage.mimeType && result._inlineImage.data) {
                inlineImages.push(result._inlineImage);
                const { _inlineImage: _omit, ...cleanResult } = result;
                result = cleanResult;
            }
            const safeResult = sanitizeJsonValue(result);
            if (!safeResult || safeResult.ok === false || safeResult.error) {
                turnAllOk = false;
            } else if (safeResult.summary) {
                turnSummaries.push(String(safeResult.summary));
            }
            toolCalls.push({ name, args: args || {}, result: safeResult });
            responseParts.push({ functionResponse: { name, response: { result: safeResult } } });
        }
        if (shouldStopLoop && turnAllOk) {
            if (!text && turnSummaries.length > 0) {
                text = turnSummaries.join(' ');
            }
            break;
        }
        for (const img of inlineImages) {
            responseParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
        contents.push({ role: 'user', parts: responseParts });
    }

    return { text, toolCalls, model: HYDROGEN_MODEL };
}
