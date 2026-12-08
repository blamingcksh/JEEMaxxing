/**
 * chubby-api.js — Network client for CHUBBY's dual-model pipeline:
 *   1. Decision-1 (`POST /v1beta/decisions`) for closed-set prompt routing &
 *      candidate evidence scoring (high limits, 0 output tokens).
 *   2. Gemini 4 Hydrogen (`gemini-4-hydrogen:streamGenerateContent?alt=sse`)
 *      for grounded prose synthesis over capped evidence packs.
 *   3. Resilient fallbacks: Flash-Lite JSON router -> deterministic local router;
 *      Hydrogen -> 2.5-Pro -> 2.5-Flash (never crashing on offline/CORS/404).
 */

import {
    CHUBBY_INTENTS,
    DEFAULT_FILTERS,
    REASONING_INTENTS,
    buildRouterPayload,
    parseRouterResponse,
    routeLocally,
    buildEvidenceScorerPayload,
} from './chubby-engine.js';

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
    const onUserAbort = () => controller.abort();
    if (userSignal) {
        if (userSignal.aborted) controller.abort();
        else userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
    if (timeoutMs > 0) {
        timer = setTimeout(() => controller.abort(), timeoutMs);
    }
    return {
        signal: controller.signal,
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
 * Call Gemini Decisions API (`gemini-decision-1`).
 */
export async function callDecisionApi(apiKey, payload, { signal, timeoutMs = 12000 } = {}) {
    if (!apiKey) throw new ChubbyApiError('No Gemini API key configured', { code: 'NO_KEY' });
    if (!isOnline()) throw new ChubbyApiError('Offline', { code: 'OFFLINE' });

    const t0 = performance.now();
    const { signal: combinedSignal, cleanup } = createAbortSignal(signal, timeoutMs);
    try {
        const res = await fetch(DECISIONS_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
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
            throw new ChubbyApiError('Decision request timed out or aborted.', { code: 'ABORTED' });
        }
        throw new ChubbyApiError(err ? err.message : 'Decision network error', { code: 'NETWORK_ERROR' });
    } finally {
        cleanup();
    }
}

/**
 * Structured JSON fallback router using gemini-2.5-flash-lite if /v1beta/decisions
 * is unavailable or blocked by CORS.
 */
export async function callFlashLiteRouterFallback(apiKey, prompt, opts = {}) {
    if (!apiKey || !isOnline()) {
        throw new ChubbyApiError('Unavailable for Flash-Lite router fallback', { code: 'UNAVAILABLE' });
    }
    const chapters = Array.isArray(opts.chapters) ? opts.chapters.slice(0, 180) : [];
    const tags = Array.isArray(opts.tags) ? opts.tags.slice(0, 80) : [];
    const studyTagNames = Array.isArray(opts.studyTags)
        ? opts.studyTags.filter(t => t && t.name).map(t => t.name).slice(0, 80)
        : [];
    const prev = opts.prevFilters ? JSON.stringify(opts.prevFilters) : 'none';

    const routerPrompt = [
        'Return a JSON object classifying this JEE prep query.',
        `Allowed intent: ${CHUBBY_INTENTS.join(', ')}`,
        'Allowed subject: any, physics, chemistry, maths',
        `Allowed chapter: any, TOP_BY_METRIC, BOTTOM_BY_METRIC, or one of: ${chapters.join(' | ')}`,
        'Allowed metric: total_time, avg_time, accuracy, attempts, wrong_count, qelo, time_vs_avg, retrievability, lapses, chapter_weight',
        'Allowed questionType: any, mcq, numerical, integer, multi',
        'Allowed sort: desc, asc',
        'Allowed range: all, today, 7d, 30d, mesocycle',
        'Allowed resultFilter: any, wrong, correct, incubating, due, slow_2x, unsolved, attempted, overdue, mastered, low_recall, high_lapse, fast_wrong, has_image, mock_wrong',
        'Allowed tierFilter: any, T1_T2, T3_T4, T5_PLUS, T6_T7',
        `Allowed mistakeTag: any or one of: ${tags.join(' | ')}`,
        `Allowed studyTag: any or one of: ${studyTagNames.join(' | ')}`,
        'Also include boolean fields: needsReasoning, refinesPrevious.',
        `Previous filters: ${prev}`,
        `User prompt: "${String(prompt || '').trim()}"`,
    ].join('\n');

    const t0 = performance.now();
    const { signal: combinedSignal, cleanup } = createAbortSignal(opts.signal, 12000);
    try {
        const res = await fetch(`${GENERATE_BASE}/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: routerPrompt }] }],
                generationConfig: {
                    responseMimeType: 'application/json',
                    temperature: 0.0,
                },
            }),
            signal: combinedSignal,
        });
        const latencyMs = Math.round(performance.now() - t0);
        if (res.status === 429) throw new ChubbyApiError('Rate limit (429)', { code: 'RATE_LIMIT', status: 429 });
        if (!res.ok) throw new ChubbyApiError(`Flash-Lite router failed (${res.status})`, { code: 'HTTP_ERROR', status: res.status });
        const raw = await res.json();
        const text = raw?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) throw new ChubbyApiError('Flash-Lite router returned empty JSON', { code: 'EMPTY' });
        const parsed = JSON.parse(text);

        const intent = CHUBBY_INTENTS.includes(parsed.intent) ? parsed.intent : 'find_questions';
        const filters = {
            ...DEFAULT_FILTERS,
            intent,
            subject: ['any', 'physics', 'chemistry', 'maths'].includes(parsed.subject) ? parsed.subject : 'any',
            chapter: parsed.chapter || 'any',
            metric: parsed.metric || 'total_time',
            sort: parsed.sort === 'asc' ? 'asc' : 'desc',
            range: parsed.range || 'all',
            resultFilter: parsed.resultFilter || 'any',
            questionType: parsed.questionType || 'any',
            tierFilter: parsed.tierFilter || 'any',
            mistakeTag: parsed.mistakeTag || 'any',
            studyTag: parsed.studyTag || 'any',
        };
        const lane = (intent === 'unsupported')
            ? 'exact'
            : ((Boolean(parsed.needsReasoning) || REASONING_INTENTS.has(intent)) ? 'synthesis' : 'exact');
        return {
            lane,
            filters,
            confidences: { intent: 0.85, metric: 0.8, chapter: 0.8, needsReasoning: lane === 'synthesis' ? 0.9 : 0.1 },
            disambiguationChips: [],
            refinedFromPrev: Boolean(parsed.refinesPrevious),
            latencyMs,
        };
    } finally {
        cleanup();
    }
}

/**
 * Route a user prompt reliably:
 * Decision-1 -> Flash-Lite JSON fallback -> deterministic local router.
 * Never throws for Lane A; reports exact routerEngine used.
 */
function applyStudyTagPostPass(parsed, prompt, ctx = {}) {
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
    return parsed;
}

export async function routePromptWithApi(apiKey, prompt, ctx = {}) {
    const t0 = performance.now();
    if (apiKey && isOnline()) {
        try {
            const { payload, chapterKeyMap, tagKeyMap, studyTagKeyMap } = buildRouterPayload(prompt, ctx);
            const { data, latencyMs } = await callDecisionApi(apiKey, payload, { signal: ctx.signal });
            const parsed = applyStudyTagPostPass(parseRouterResponse(data, {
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
            // Try Flash-Lite structured fallback before local deterministic router
            try {
                const fl = applyStudyTagPostPass(await callFlashLiteRouterFallback(apiKey, prompt, ctx), prompt, ctx);
                return {
                    ...fl,
                    routerEngine: 'FLASH-LITE',
                    fallbackNotice: err?.status ? `Decision-1 (${err.status}) → Flash-Lite` : 'Decision-1 unavailable → Flash-Lite',
                };
            } catch (_) {
                // Fall through to local router
            }
        }
    }

    const local = routeLocally(prompt, ctx);
    return {
        ...local,
        routerEngine: 'LOCAL',
        latencyMs: Math.round(performance.now() - t0),
        fallbackNotice: !isOnline()
            ? 'Offline · local exact router'
            : (!apiKey ? 'No API key · local exact router' : 'Remote router unavailable · local exact router'),
    };
}

/**
 * Score candidate evidence questions using Decision-1 (`score` rubric).
 * Skips the network call if <= 15 candidates or offline/no-key, returning null
 * so buildEvidencePack uses deterministic salience ranking cleanly.
 */
export async function scoreEvidenceWithApi(apiKey, prompt, candidates, { signal } = {}) {
    if (!Array.isArray(candidates) || candidates.length <= 15) return null;
    if (!apiKey || !isOnline()) return null;
    try {
        const payload = buildEvidenceScorerPayload(prompt, candidates);
        const { data } = await callDecisionApi(apiKey, payload, { signal, timeoutMs: 12000 });
        return data;
    } catch (_) {
        return null;
    }
}

// ── Gemini 4 Hydrogen Streaming & Fallback Synthesis ─────────────────────────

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

function stripThinkingConfigForLegacy(body) {
    const cloned = stripThinkingConfigOnly(body);
    cloned.generationConfig = cloned.generationConfig || {};
    if (cloned.generationConfig.temperature === undefined) {
        cloned.generationConfig.temperature = 0.25;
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
    const body = modelId.startsWith('gemini-4-') ? requestBody : stripThinkingConfigForLegacy(requestBody);
    const t0 = performance.now();
    const { signal: combinedSignal, cleanup } = createAbortSignal(signal, timeoutMs);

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
            throw new ChubbyApiError('Synthesis request aborted or timed out.', { code: 'ABORTED' });
        }
        throw new ChubbyApiError(err ? err.message : 'Network error during synthesis', { code: 'NETWORK_ERROR' });
    } finally {
        cleanup();
    }
}

async function runSingleNonStream(apiKey, modelId, requestBody, { signal, timeoutMs = 90000 } = {}) {
    const url = `${GENERATE_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = modelId.startsWith('gemini-4-') ? requestBody : stripThinkingConfigForLegacy(requestBody);
    const t0 = performance.now();
    const { signal: combinedSignal, cleanup } = createAbortSignal(signal, timeoutMs);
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
            throw new ChubbyApiError('Synthesis request aborted or timed out.', { code: 'ABORTED' });
        }
        throw new ChubbyApiError(err ? err.message : 'Network error during synthesis', { code: 'NETWORK_ERROR' });
    } finally {
        cleanup();
    }
}

/**
 * Stream synthesis from Gemini 4 Hydrogen (`gemini-4-hydrogen`), with targeted
 * Hydrogen self-healing (`400` -> retry without `thinkingConfig`, `503` -> brief
 * backoff retry, `NETWORK_ERROR` -> non-stream retry) and clean fallback to
 * `gemini-2.5-pro` -> `gemini-2.5-flash`. Never exposes fallback errors in UI.
 */
export async function streamHydrogenSynthesis(apiKey, requestBody, { onChunk, signal } = {}) {
    if (!apiKey) {
        throw new ChubbyApiError('Add your Gemini API key in Config to unlock Gemini 4 Hydrogen answers.', { code: 'NO_KEY' });
    }
    if (!isOnline()) {
        throw new ChubbyApiError('Offline · Gemini 4 Hydrogen synthesis requires an internet connection.', { code: 'OFFLINE' });
    }

    const models = ['gemini-4-hydrogen', 'gemini-2.5-pro', 'gemini-2.5-flash'];
    let lastError = null;
    const makeBadge = (modelId) => (modelId === 'gemini-4-hydrogen'
        ? 'HYDROGEN'
        : `${modelId.replace('gemini-', '').toUpperCase()} FALLBACK`);

    for (let i = 0; i < models.length; i++) {
        const modelId = models[i];
        const isFallback = i > 0;
        try {
            const res = await runSingleHydrogenStream(apiKey, modelId, requestBody, { onChunk, signal });
            return {
                text: res.text,
                model: modelId,
                modelBadge: makeBadge(modelId),
                isFallback,
                latencyMs: res.latencyMs,
            };
        } catch (err) {
            lastError = err;
            if (err && (err.code === 'RATE_LIMIT' || err.code === 'ABORTED' || err.code === 'OFFLINE' || err.code === 'NO_KEY')) {
                throw err;
            }
            recordDiag({
                model: modelId,
                code: err?.code || 'ERR',
                status: err?.status || 0,
                finishReason: err?.finishReason || null,
                blockReason: err?.blockReason || null,
                message: err?.message || '',
            });

            // Self-healing retries on Hydrogen (400 thinkingConfig reject or transient 503) or pure stream transport failures
            let retryPromise = null;
            if (modelId === 'gemini-4-hydrogen' && err && err.code === 'BAD_REQUEST') {
                retryPromise = runSingleHydrogenStream(apiKey, modelId, stripThinkingConfigOnly(requestBody), { onChunk, signal });
            } else if (modelId === 'gemini-4-hydrogen' && err && err.status === 503) {
                await sleepMs(1200, signal);
                retryPromise = runSingleHydrogenStream(apiKey, modelId, requestBody, { onChunk, signal });
            } else if (err && err.code === 'NETWORK_ERROR') {
                retryPromise = runSingleNonStream(apiKey, modelId, requestBody, { signal }).then((r) => {
                    if (typeof onChunk === 'function') onChunk(r.text, r.text);
                    return r;
                });
            }

            if (retryPromise) {
                try {
                    const retryRes = await retryPromise;
                    recordDiag({ model: modelId, recovered: true });
                    return {
                        text: retryRes.text,
                        model: modelId,
                        modelBadge: makeBadge(modelId),
                        isFallback,
                        latencyMs: retryRes.latencyMs,
                    };
                } catch (err2) {
                    lastError = err2;
                    if (err2 && (err2.code === 'RATE_LIMIT' || err2.code === 'ABORTED' || err2.code === 'OFFLINE' || err2.code === 'NO_KEY')) {
                        throw err2;
                    }
                    recordDiag({
                        model: modelId,
                        retryFailed: true,
                        code: err2?.code || 'ERR',
                        status: err2?.status || 0,
                        finishReason: err2?.finishReason || null,
                        blockReason: err2?.blockReason || null,
                        message: err2?.message || '',
                    });
                }
            }

            if (i < models.length - 1) {
                console.warn('[Chubby]', modelId, 'failed -> fallback:', lastError?.code || 'ERR', lastError?.status || '', lastError?.message || '');
            }
        }
    }

    throw lastError || new ChubbyApiError('All synthesis models failed.', { code: 'ALL_FAILED' });
}


/**
 * Native function-calling loop on Gemini 4 Hydrogen. The raw model `content`
 * (including every `thoughtSignature`) is echoed back verbatim each turn.
 * `executeTool(name, args)` returns a JSON-serialisable result object.
 * Falls back to gemini-2.5-flash (no thinkingConfig) if Hydrogen is unavailable.
 */
export async function runHydrogenAgentLoop(apiKey, systemText, userPrompt, toolDeclarations, executeTool, {
    signal, onStatus, thinkingLevel = 'LOW', maxTurns = 4, conversationHistory = [],
} = {}) {
    if (!apiKey) throw new ChubbyApiError('Missing API key.', { code: 'NO_KEY' });
    if (!isOnline()) throw new ChubbyApiError('Offline.', { code: 'OFFLINE' });

    const priorTurns = Array.isArray(conversationHistory)
        ? conversationHistory.slice(-6).filter(t => t && (t.role === 'user' || t.role === 'model') && Array.isArray(t.parts) && t.parts.length > 0)
        : [];
    const contents = [...priorTurns, { role: 'user', parts: [{ text: String(userPrompt || '') }] }];
    let modelId = 'gemini-4-hydrogen';
    let useThinking = true;
    let text = '';
    const toolCalls = [];

    const call = async () => {
        const body = {
            systemInstruction: { parts: [{ text: systemText || '' }] },
            contents,
            tools: [{ functionDeclarations: toolDeclarations }],
        };
        if (modelId === 'gemini-4-hydrogen') {
            if (useThinking) body.generationConfig = { thinkingConfig: { thinkingLevel } };
        } else {
            body.generationConfig = { temperature: 0.3 };
        }
        const url = `${GENERATE_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const { signal: sig, cleanup } = createAbortSignal(signal, 60000);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: sig,
            });
            if (!res.ok) throw new ChubbyApiError(`${modelId} agent failed (${res.status})`, { code: res.status === 429 ? 'RATE_LIMIT' : 'HTTP_ERROR', status: res.status });
            return await res.json();
        } catch (err) {
            if (err instanceof ChubbyApiError) throw err;
            if (err && err.name === 'AbortError') throw new ChubbyApiError('Aborted.', { code: 'ABORTED' });
            throw new ChubbyApiError(err ? err.message : 'Network error', { code: 'NETWORK_ERROR' });
        } finally {
            cleanup();
        }
    };

    for (let turn = 0; turn < maxTurns; turn++) {
        let data;
        try {
            data = await call();
        } catch (err) {
            if (err.code === 'RATE_LIMIT' || err.code === 'ABORTED') throw err;
            if (modelId === 'gemini-4-hydrogen' && err.status === 400 && useThinking) {
                useThinking = false;
                data = await call();
            } else if (modelId === 'gemini-4-hydrogen' && err.status === 503) {
                await sleepMs(1200, signal);
                try { data = await call(); } catch (_) { data = null; }
            }
            if (!data) {
                if (modelId !== 'gemini-4-hydrogen') throw err;
                // Different models use different signatures; restart on fallback model.
                modelId = 'gemini-2.5-flash';
                contents.length = priorTurns.length + 1;
                toolCalls.length = 0;
                data = await call();
            }
        }
        const content = data?.candidates?.[0]?.content;
        const parts = Array.isArray(content?.parts) ? content.parts : [];
        const calls = parts.filter((p) => p && p.functionCall);
        const visible = extractVisibleTextFromParts(parts);
        if (visible) text = visible;
        if (!calls.length) break;

        contents.push(content); // verbatim, thoughtSignature intact
        const responseParts = [];
        const inlineImages = [];
        for (const p of calls) {
            const { name, args } = p.functionCall;
            if (typeof onStatus === 'function') onStatus(name, args);
            let result;
            try { result = await executeTool(name, args || {}); }
            catch (e) { result = { error: String(e && e.message || e) }; }
            if (result && result._inlineImage && result._inlineImage.mimeType && result._inlineImage.data) {
                inlineImages.push(result._inlineImage);
                const { _inlineImage: _omit, ...cleanResult } = result;
                result = cleanResult;
            }
            toolCalls.push({ name, args: args || {}, result });
            responseParts.push({ functionResponse: { name, response: { result } } });
        }
        for (const img of inlineImages) {
            responseParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
        }
        contents.push({ role: 'user', parts: responseParts });
    }

    return { text, toolCalls, model: modelId };
}
