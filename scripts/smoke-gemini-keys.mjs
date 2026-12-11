// smoke-gemini-keys.mjs — Pure Node tests for multi-key failover & dual-model restriction.
// Run: node scripts/smoke-gemini-keys.mjs

import {
    HYDROGEN_MODEL,
    DECISION_MODEL,
    parseApiKeysFromText,
    maskApiKey,
    setApiKeyPool,
    getApiKeyPool,
    addApiKeys,
    removeApiKey,
    isKeyFailedForModel,
    markKeyFailedForModel,
    resetFailedKeys,
    getCandidateKeysForModel,
    runWithModelKeyPool,
} from '../gemini-keys.js';
import {
    streamHydrogenSynthesis,
    runHydrogenAgentLoop,
    routePromptWithApi,
} from '../chubby-api.js';
import {
    MODEL_FALLBACK,
    callGeminiWithFallback,
} from '../storage.js';

let pass = 0;
let fail = 0;
function ok(cond, label) {
    if (cond) {
        pass++;
        console.log('  ✓', label);
    } else {
        fail++;
        console.error('  ✗ FAIL:', label);
    }
}

console.log('── [1] Key Parsing & Pool Operations ──');
{
    const rawTxt = `
        # Primary keys
        GEMINI_API_KEY="AIzaTestKeyAlpha1111" // comment
        KEY='AIzaTestKeyBeta2222', AIzaTestKeyGamma3333;
        AIzaTestKeyAlpha1111
        short
    `;
    const parsed = parseApiKeysFromText(rawTxt);
    ok(parsed.length === 3, 'parseApiKeysFromText extracts 3 deduplicated keys from text/comments/env');
    ok(parsed[0] === 'AIzaTestKeyAlpha1111' && parsed[1] === 'AIzaTestKeyBeta2222' && parsed[2] === 'AIzaTestKeyGamma3333', 'parsed keys preserve order and strip prefixes/quotes');

    const jsonArr = parseApiKeysFromText('["AIzaJsonOne11111", "AIzaJsonTwo22222", "AIzaJsonOne11111"]');
    ok(jsonArr.length === 2 && jsonArr[1] === 'AIzaJsonTwo22222', 'parseApiKeysFromText handles JSON string arrays');

    const jsonObjs = parseApiKeysFromText('[{"key":"AIzaObjOne11111"},{"apiKey":"AIzaObjTwo22222"},{"api_key":"AIzaObjThree333"}]');
    ok(jsonObjs.length === 3 && jsonObjs[2] === 'AIzaObjThree333', 'parseApiKeysFromText handles JSON object arrays');

    const jsonWrapper = parseApiKeysFromText('{"apiKeys":["AIzaWrapOne11111","AIzaWrapTwo22222"]}');
    ok(jsonWrapper.length === 2, 'parseApiKeysFromText handles JSON { apiKeys: [...] } wrapper');

    ok(maskApiKey('AIzaTestKeyAlpha1111') === 'AIzaTe…1111', 'maskApiKey masks middle characters');

    setApiKeyPool(['AIzaKeyOne1111', 'AIzaKeyTwo2222']);
    const added = addApiKeys(['AIzaKeyTwo2222', 'AIzaKeyThree333']);
    ok(added.addedCount === 1 && added.totalCount === 3, 'addApiKeys deduplicates and appends');
    removeApiKey(1);
    ok(getApiKeyPool().length === 2 && getApiKeyPool()[1] === 'AIzaKeyThree333', 'removeApiKey removes by index cleanly');
}

console.log('── [2] Per-Model Failure Isolation & Non-Looping Failover ──');
{
    resetFailedKeys();
    setApiKeyPool(['AIzaPoolKey1111', 'AIzaPoolKey2222']);

    markKeyFailedForModel(HYDROGEN_MODEL, 'AIzaPoolKey1111', { status: 429, code: 'RATE_LIMIT', message: 'Quota' });
    ok(isKeyFailedForModel(HYDROGEN_MODEL, 'AIzaPoolKey1111') === true, 'Key 1 marked failed for Hydrogen');
    ok(isKeyFailedForModel(DECISION_MODEL, 'AIzaPoolKey1111') === false, 'Key 1 remains available for Decision-1');

    const candH = getCandidateKeysForModel(HYDROGEN_MODEL);
    ok(candH.availableKeys.length === 1 && candH.availableKeys[0] === 'AIzaPoolKey2222', 'Hydrogen skips Key 1');

    // Run 1: Key 2 succeeds without trying Key 1
    let attempts = [];
    const r1 = await runWithModelKeyPool(HYDROGEN_MODEL, null, async (key) => {
        attempts.push(key);
        return `ok:${key}`;
    });
    ok(r1 === 'ok:AIzaPoolKey2222' && attempts.length === 1 && attempts[0] === 'AIzaPoolKey2222', 'runWithModelKeyPool skips previously failed key');

    // Run 2: Key 2 fails -> no keys left -> Run 3 does 0 attempts (no looping)
    let failThrows = false;
    try {
        await runWithModelKeyPool(HYDROGEN_MODEL, null, async () => {
            const e = new Error('Key 2 dead');
            e.status = 429;
            throw e;
        });
    } catch (_) {
        failThrows = true;
    }
    ok(failThrows, 'throws when all remaining keys fail');

    let thirdCallAttempts = 0;
    let thirdCallFailedFast = false;
    try {
        await runWithModelKeyPool(HYDROGEN_MODEL, null, async () => {
            thirdCallAttempts++;
            return 'should not run';
        });
    } catch (_) {
        thirdCallFailedFast = true;
    }
    ok(thirdCallFailedFast && thirdCallAttempts === 0, 'does not loop over failed keys on subsequent call');

    resetFailedKeys(HYDROGEN_MODEL);
    ok(getCandidateKeysForModel(HYDROGEN_MODEL).availableKeys.length === 2, 'resetFailedKeys restores Hydrogen keys');

    // ABORTED does not mark key failed
    let abortCaught = false;
    try {
        await runWithModelKeyPool(
            HYDROGEN_MODEL,
            null,
            async () => {
                const e = new Error('Aborted');
                e.code = 'ABORTED';
                throw e;
            },
            { shouldAbort: (e) => e.code === 'ABORTED' }
        );
    } catch (_) {
        abortCaught = true;
    }
    ok(abortCaught && !isKeyFailedForModel(HYDROGEN_MODEL, 'AIzaPoolKey1111'), 'aborted request does not mark key failed');
}

console.log('── [3] Model Downgrade Removal & Mocked Fetch Failover ──');
{
    ok(
        Array.isArray(MODEL_FALLBACK) && MODEL_FALLBACK.length === 1 && MODEL_FALLBACK[0] === 'gemini-4-hydrogen',
        'storage.js MODEL_FALLBACK contains strictly gemini-4-hydrogen'
    );

    const origFetch = globalThis.fetch;
    const requestedUrls = [];

    try {
        resetFailedKeys();
        setApiKeyPool(['AIzaMockKey1111', 'AIzaMockKey2222']);

        // Mock fetch for Hydrogen synthesis, Agent loop, Decision-1, and callGeminiWithFallback
        globalThis.fetch = async (url, init = {}) => {
            const u = String(url);
            requestedUrls.push(u);
            const headerKey = init?.headers?.['x-goog-api-key'] || init?.headers?.['X-Goog-Api-Key'] || '';

            if (u.includes('/v1beta/decisions')) {
                if (headerKey === 'AIzaMockKey1111') {
                    return new Response('rate limit', { status: 429 });
                }
                return new Response(JSON.stringify({
                    answers: {
                        intent: { choice: 'find_questions' },
                        subject: { choice: 'physics' },
                    },
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }

            if (u.includes('key=AIzaMockKey1111')) {
                return new Response('quota exceeded', { status: 429 });
            }

            if (u.includes(':streamGenerateContent')) {
                const sse = 'data: ' + JSON.stringify({
                    candidates: [{ content: { parts: [{ text: 'Hydrogen stream reply' }] } }],
                }) + '\n\n';
                return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
            }

            return new Response(JSON.stringify({
                candidates: [{ content: { parts: [{ text: 'Hydrogen generateContent reply' }] } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };

        // 3a. streamHydrogenSynthesis rotates from Key 1 -> Key 2 on 429
        const synthRes = await streamHydrogenSynthesis('AIzaMockKey1111', {
            contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
        });
        ok(synthRes.model === 'gemini-4-hydrogen' && synthRes.isFallback === false && synthRes.text === 'Hydrogen stream reply', 'streamHydrogenSynthesis fails over to Key 2 on gemini-4-hydrogen');

        // 3b. Second stream call skips Key 1 completely
        const beforeCount = requestedUrls.length;
        await streamHydrogenSynthesis('AIzaMockKey1111', {
            contents: [{ role: 'user', parts: [{ text: 'hi again' }] }],
        });
        const newUrls = requestedUrls.slice(beforeCount);
        ok(newUrls.length === 1 && newUrls[0].includes('AIzaMockKey2222'), 'second streamHydrogenSynthesis call skips failed Key 1');

        // 3c. Reset and test runHydrogenAgentLoop failover (Key 1 fails -> Key 2 succeeds)
        resetFailedKeys();
        const agentRes = await runHydrogenAgentLoop('AIzaMockKey1111', 'sys', 'hello', [], async () => ({ ok: true }));
        ok(agentRes.model === 'gemini-4-hydrogen' && agentRes.text === 'Hydrogen generateContent reply', 'runHydrogenAgentLoop fails over to Key 2 on gemini-4-hydrogen');

        // 3d. routePromptWithApi fails over Key 1 -> Key 2 on Decision-1
        resetFailedKeys();
        const routeRes = await routePromptWithApi('AIzaMockKey1111', 'show physics wrong questions');
        ok(routeRes.routerEngine === 'DECISION-1' && routeRes.filters.subject === 'physics', 'routePromptWithApi fails over Key 1 -> Key 2 on Decision-1');

        // 3e. If all Decision-1 keys fail, routePromptWithApi falls straight to LOCAL (never Flash-Lite)
        markKeyFailedForModel(DECISION_MODEL, 'AIzaMockKey2222', { status: 429, code: 'RATE_LIMIT' });
        const localRes = await routePromptWithApi('AIzaMockKey1111', 'show physics wrong questions');
        ok(localRes.routerEngine === 'LOCAL', 'routePromptWithApi uses LOCAL router when all Decision-1 keys fail (no Flash-Lite fallback)');

        // 3f. callGeminiWithFallback rotates Key 1 -> Key 2 on gemini-4-hydrogen only
        resetFailedKeys();
        const ocrRes = await callGeminiWithFallback('AIzaMockKey1111', 'extract', null, null, null, false);
        ok(ocrRes.model === 'gemini-4-hydrogen' && ocrRes.text === 'Hydrogen generateContent reply', 'callGeminiWithFallback rotates keys strictly on gemini-4-hydrogen');

        const legacyHit = requestedUrls.some(u => /gemini-2\.5-(pro|flash|flash-lite)/i.test(u));
        ok(!legacyHit, 'zero requests ever sent to legacy gemini-2.5-* models');

        // 3g. Multi-turn Agent loop switches keys seamlessly mid-loop on 429 after tool call
        resetFailedKeys();
        setApiKeyPool(['AIzaAgentKey1111', 'AIzaAgentKey2222']);
        let switchNotices = 0;
        globalThis.fetch = async (url, init = {}) => {
            const u = String(url);
            const body = JSON.parse(init.body || '{}');
            const hasFuncResp = (body.contents || []).some(t => (t.parts || []).some(p => p.functionResponse));
            // Turn 0 succeeds on Key 1 with a tool call; Turn 1 fails 429 on Key 2 and switches to Key 1 cleanly
            if (!hasFuncResp) {
                return new Response(JSON.stringify({
                    candidates: [{
                        content: {
                            role: 'model',
                            parts: [{ functionCall: { name: 'create_temp_mod', args: { name: 'Glow', description: 'test' } } }],
                        },
                    }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (u.includes('key=AIzaAgentKey2222')) {
                return new Response('rate limit on key 2', { status: 429 });
            }
            return new Response(JSON.stringify({
                candidates: [{ content: { role: 'model', parts: [{ text: 'Mod Glow applied after key switch.' }] } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        const multiTurnOut = await runHydrogenAgentLoop(
            ['AIzaAgentKey1111', 'AIzaAgentKey2222'],
            'sys',
            'make a glow mod',
            [],
            async (name) => ({ ok: true, name }),
            { onKeySwitch: () => { switchNotices++; } }
        );
        ok(
            multiTurnOut.text.includes('Mod Glow applied') && multiTurnOut.toolCalls.length === 1 && switchNotices === 1,
            'runHydrogenAgentLoop seamlessly switches keys mid-loop on post-tool 429 without aborting'
        );

        // 3h. Timeout AbortError (without user signal abort) rotates to next key instead of aborting
        resetFailedKeys();
        setApiKeyPool(['AIzaTimeoutKey11', 'AIzaTimeoutKey22']);
        let timeoutAttempts = 0;
        globalThis.fetch = async (url) => {
            timeoutAttempts++;
            if (String(url).includes('key=AIzaTimeoutKey11')) {
                const err = new Error('The operation was aborted due to timeout');
                err.name = 'AbortError';
                throw err;
            }
            return new Response(JSON.stringify({
                candidates: [{ content: { role: 'model', parts: [{ text: 'Recovered from timeout on Key 2' }] } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        const timeoutOut = await runHydrogenAgentLoop(
            ['AIzaTimeoutKey11', 'AIzaTimeoutKey22'],
            'sys',
            'hello',
            [],
            async () => ({ ok: true })
        );
        ok(
            timeoutAttempts === 2 && timeoutOut.text.includes('Recovered from timeout on Key 2'),
            'timeout AbortError rotates to next key instead of aborting'
        );

        // 3i. If a tool already succeeded and final wrap-up turn exhausts all keys, preserve toolCalls + partialError
        resetFailedKeys();
        setApiKeyPool(['AIzaWrapKey11111']);
        globalThis.fetch = async (_url, init = {}) => {
            const body = JSON.parse(init.body || '{}');
            const hasFuncResp = (body.contents || []).some(t => (t.parts || []).some(p => p.functionResponse));
            if (!hasFuncResp) {
                return new Response(JSON.stringify({
                    candidates: [{
                        content: {
                            role: 'model',
                            parts: [{ functionCall: { name: 'create_temp_mod', args: { name: 'KeepMod' } } }],
                        },
                    }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return new Response('all keys exhausted', { status: 429 });
        };
        const partialOut = await runHydrogenAgentLoop(
            ['AIzaWrapKey11111'],
            'sys',
            'make KeepMod',
            [],
            async () => ({ ok: true, summary: 'Applied KeepMod.' })
        );
        ok(
            partialOut.toolCalls.length === 1 && partialOut.toolCalls[0].result.ok === true && Boolean(partialOut.partialError),
            'wrap-up exhaustion after successful tool call preserves toolCalls and returns partialError cleanly'
        );

        // 3j. _stopLoop: true exits loop after Turn 0 with exactly 1 fetch call (no wrap-up burn)
        resetFailedKeys();
        setApiKeyPool(['AIzaOneShotKey11']);
        let oneShotCalls = 0;
        globalThis.fetch = async () => {
            oneShotCalls++;
            return new Response(JSON.stringify({
                candidates: [{
                    content: {
                        role: 'model',
                        parts: [{ functionCall: { name: 'create_temp_mod', args: { name: 'OneShotMod' } } }],
                    },
                }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        const oneShotOut = await runHydrogenAgentLoop(
            ['AIzaOneShotKey11'],
            'sys',
            'make OneShotMod',
            [],
            async () => ({ ok: true, summary: 'Applied OneShotMod in 1 call.', _stopLoop: true })
        );
        ok(
            oneShotCalls === 1 && oneShotOut.toolCalls.length === 1 && oneShotOut.text.includes('Applied OneShotMod'),
            '_stopLoop: true finishes runHydrogenAgentLoop in 1 API call without extra wrap-up turn'
        );
    } finally {
        globalThis.fetch = origFetch;
        resetFailedKeys();
    }
}

console.log(`\nResults: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
