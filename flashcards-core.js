/**
 * flashcards-core.js — Pure Flashcard Engine, YAML/JSON/Markdown/CSV/TSV
 * Importer/Exporter, Diff-Merge Planner, and FSRS v2 Scheduler.
 *
 * PURE module: zero DOM / zero AppState dependencies so it runs identically
 * in the browser and under Node (scripts/smoke-flashcards.mjs).
 */

import {
    FSRS_PARAMS,
    hydrateMemory,
    retrievabilityFrom,
    retrievabilityAt,
    updateMemoryOnReview,
    hasReviewRecord,
    isLeech,
    computeCalibrationMetrics,
    optimizeFsrsParams,
} from './memory.js';
import {
    targetRFor,
    intervalForTargetR,
    fuzzIntervalDays,
    clampIntervalForExam,
    backlogRescuePriority,
    interleaveAndBurySiblings,
    buildDailyLoadMap,
} from './cortex.js';

const MS_PER_DAY = 86400000;
const MS_PER_HOUR = 3600000;

export const CARD_TYPES = ['basic', 'cloze', 'steps', 'check', 'occlusion'];

// ── General Utilities ────────────────────────────────────────────────────────

export function normalizeSubject(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'phys' || s === 'phy' || s.startsWith('phys')) return 'physics';
    if (s === 'chem' || s.startsWith('chem')) return 'chemistry';
    if (s === 'math' || s === 'maths' || s.startsWith('math')) return 'maths';
    return 'physics';
}

export function normalizeChapterKey(ch) {
    return String(ch || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function slugTag(raw) {
    return String(raw || '')
        .trim()
        .replace(/^#+/, '')
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9_:/-]/g, '')
        .toLowerCase();
}

export function normalizeTags(raw) {
    if (!raw) return [];
    const list = Array.isArray(raw)
        ? raw
        : String(raw).split(/[,;]+|\s+(?=#)/);
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const cleaned = String(item == null ? '' : item).trim().replace(/^#+/, '');
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(cleaned);
    }
    return out;
}

export function generateCardId(prefix = 'fc') {
    const rand = Math.random().toString(36).slice(2, 8);
    const ts = Date.now().toString(36);
    return `${prefix}_${ts}_${rand}`;
}

export function computeCardFingerprint(card) {
    if (!card || typeof card !== 'object') return '';
    const type = String(card.type || 'basic').toLowerCase();
    let core = '';
    if (type === 'cloze') {
        core = String(card.cloze || card.front || '');
    } else if (type === 'steps') {
        const stepsStr = Array.isArray(card.steps)
            ? card.steps.map(s => (typeof s === 'string' ? s : `${s.label || ''}:${s.content || ''}`)).join('|')
            : '';
        core = `${card.front || ''}||${stepsStr}`;
    } else if (type === 'occlusion') {
        const maskCount = Array.isArray(card.masks) ? card.masks.length : 0;
        core = `${card.front || ''}||${card.imageRef || card.imageId || ''}||${maskCount}`;
    } else {
        core = `${card.front || ''}||${card.back || ''}`;
    }
    return `${type}::${core.toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

// ── Self-Contained YAML 1.2 Parser (Zero Dependencies) ───────────────────────
// Supports mappings, sequences, nested structures, multi-line block scalars
// (|, |-, |+, >, >-, >+), single/double quoted strings, flow arrays [...],
// flow objects {...}, comments #, booleans/numbers/null, and multi-doc (---).
// Preserves LaTeX backslashes in unquoted scalars and block scalars untouched!

function _stripInlineComment(str) {
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (escaped) { escaped = false; continue; }
        if (inDouble && ch === '\\') { escaped = true; continue; }
        if (!inDouble && ch === "'") {
            if (inSingle && str[i + 1] === "'") { i++; continue; }
            inSingle = !inSingle;
            continue;
        }
        if (!inSingle && ch === '"') { inDouble = !inDouble; continue; }
        if (!inSingle && !inDouble && ch === '#' && (i === 0 || /\s/.test(str[i - 1]))) {
            return str.slice(0, i).trimEnd();
        }
    }
    return str.trimEnd();
}

function _unescapeDoubleQuoted(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
        if (s[i] === '\\' && i + 1 < s.length) {
            const nxt = s[i + 1];
            if (nxt === 'n') { out += '\n'; i++; }
            else if (nxt === 't') { out += '\t'; i++; }
            else if (nxt === 'r') { out += '\r'; i++; }
            else if (nxt === '"') { out += '"'; i++; }
            else if (nxt === '\\') { out += '\\'; i++; }
            else if (nxt === '/') { out += '/'; i++; }
            else if (nxt === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
                out += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16));
                i += 5;
            } else {
                // Keep unknown escapes (like \frac or \alpha in double-quoted LaTeX!) intact
                out += '\\' + nxt;
                i++;
            }
        } else {
            out += s[i];
        }
    }
    return out;
}

function _splitFlowItems(inner) {
    const items = [];
    let cur = '';
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (escaped) { cur += ch; escaped = false; continue; }
        if (inDouble && ch === '\\') { cur += ch; escaped = true; continue; }
        if (!inDouble && ch === "'") {
            if (inSingle && inner[i + 1] === "'") { cur += "''"; i++; continue; }
            inSingle = !inSingle;
            cur += ch;
            continue;
        }
        if (!inSingle && ch === '"') { inDouble = !inDouble; cur += ch; continue; }
        if (!inSingle && !inDouble) {
            if (ch === '[' || ch === '{') depth++;
            else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
            else if (ch === ',' && depth === 0) {
                items.push(cur.trim());
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim().length > 0) items.push(cur.trim());
    return items;
}

function _findMappingColon(text) {
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (escaped) { escaped = false; continue; }
        if (inDouble && ch === '\\') { escaped = true; continue; }
        if (!inDouble && ch === "'") {
            if (inSingle && text[i + 1] === "'") { i++; continue; }
            inSingle = !inSingle;
            continue;
        }
        if (!inSingle && ch === '"') { inDouble = !inDouble; continue; }
        if (inSingle || inDouble) continue;
        if (ch === '[' || ch === '{') { depth++; continue; }
        if (ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue; }
        if (depth === 0 && ch === ':' && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
            return i;
        }
    }
    return -1;
}

function _parseScalar(raw) {
    const s = _stripInlineComment(String(raw || '')).trim();
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2)) {
        return _unescapeDoubleQuoted(s.slice(1, -1));
    }
    if ((s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
        return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s.startsWith('[') && s.endsWith(']')) {
        const inner = s.slice(1, -1).trim();
        if (!inner) return [];
        return _splitFlowItems(inner).map(it => _parseScalar(it));
    }
    if (s.startsWith('{') && s.endsWith('}')) {
        const inner = s.slice(1, -1).trim();
        if (!inner) return {};
        const obj = {};
        for (const pair of _splitFlowItems(inner)) {
            const ci = _findMappingColon(pair);
            if (ci === -1) continue;
            const k = String(_parseScalar(pair.slice(0, ci))).trim();
            const v = _parseScalar(pair.slice(ci + 1));
            obj[k] = v;
        }
        return obj;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
        const n = Number(s);
        if (Number.isFinite(n)) return n;
    }
    return s;
}

export function parseYaml(yamlText) {
    const normalized = String(yamlText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const rawLines = normalized.split('\n');

    // Split multi-document streams on top-level `---` (ignoring `...` end markers)
    const docs = [];
    let currentDoc = [];
    for (let i = 0; i < rawLines.length; i++) {
        const ln = rawLines[i];
        if (/^---\s*(#.*)?$/.test(ln)) {
            if (currentDoc.some(l => l.trim() && !l.trim().startsWith('#'))) {
                docs.push(currentDoc);
            }
            currentDoc = [];
        } else if (/^\.\.\.\s*(#.*)?$/.test(ln)) {
            if (currentDoc.some(l => l.trim() && !l.trim().startsWith('#'))) {
                docs.push(currentDoc);
            }
            currentDoc = [];
        } else {
            currentDoc.push(ln);
        }
    }
    if (currentDoc.some(l => l.trim() && !l.trim().startsWith('#'))) {
        docs.push(currentDoc);
    }

    if (docs.length === 0) return null;
    if (docs.length === 1) return _parseYamlLines(docs[0]);
    return docs.map(d => _parseYamlLines(d));
}

function _parseYamlLines(rawLines) {
    // Convert tabs used for leading indent to 2 spaces safely
    const lines = rawLines.map(ln => ln.replace(/^\t+/, m => '  '.repeat(m.length)));
    const state = { idx: 0 };

    function skipIgnorable() {
        while (state.idx < lines.length) {
            const t = lines[state.idx].trim();
            if (t === '' || t.startsWith('#')) state.idx++;
            else break;
        }
    }

    function lineIndent(i) {
        const m = lines[i].match(/^ */);
        return m ? m[0].length : 0;
    }

    function readBlockScalar(header, parentIndent) {
        const style = header[0]; // '|' or '>'
        const chomp = header.includes('-') ? 'strip' : (header.includes('+') ? 'keep' : 'clip');
        const explicitMatch = header.match(/([1-9])/);
        const explicitIndent = explicitMatch ? parentIndent + parseInt(explicitMatch[1], 10) : null;

        const blockLines = [];
        let contentIndent = explicitIndent;

        while (state.idx < lines.length) {
            const ln = lines[state.idx];
            if (ln.trim() === '') {
                blockLines.push('');
                state.idx++;
                continue;
            }
            const ind = lineIndent(state.idx);
            if (contentIndent === null) {
                if (ind <= parentIndent) break;
                contentIndent = ind;
            } else if (ind < contentIndent) {
                break;
            }
            blockLines.push(ln.slice(contentIndent));
            state.idx++;
        }

        // Trim trailing empty lines according to chomp mode
        let trailingEmpties = 0;
        while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
            blockLines.pop();
            trailingEmpties++;
        }

        let text;
        if (style === '|') {
            text = blockLines.join('\n');
        } else {
            // Folded '>' — join single newlines with spaces, keep blank lines & indented lines
            let out = '';
            for (let i = 0; i < blockLines.length; i++) {
                const cur = blockLines[i];
                const prev = i > 0 ? blockLines[i - 1] : null;
                if (i === 0) {
                    out += cur;
                } else if (cur === '') {
                    out += '\n';
                } else if (prev === '') {
                    out += '\n' + cur;
                } else if (/^\s/.test(cur) || (prev && /^\s/.test(prev))) {
                    out += '\n' + cur;
                } else {
                    out += ' ' + cur;
                }
            }
            text = out;
        }

        if (chomp === 'keep') {
            text += '\n'.repeat(trailingEmpties + (blockLines.length ? 1 : 0));
        } else if (chomp === 'clip' && blockLines.length > 0) {
            // Clip normally keeps a single trailing newline; for flashcard prose trimEnd is nicer unless keep
            text = text.replace(/\n+$/, '');
        }
        return text;
    }

    function parseNode(minIndent) {
        skipIgnorable();
        if (state.idx >= lines.length) return null;
        const ind = lineIndent(state.idx);
        if (ind < minIndent) return null;
        const trimmed = lines[state.idx].slice(ind);
        if (/^-(?:\s|$)/.test(trimmed)) {
            return parseSequence(ind);
        }
        if (_findMappingColon(trimmed) !== -1) {
            return parseMapping(ind);
        }
        state.idx++;
        return _parseScalar(trimmed);
    }

    function parseSequence(seqIndent) {
        const arr = [];
        while (state.idx < lines.length) {
            skipIgnorable();
            if (state.idx >= lines.length) break;
            const ind = lineIndent(state.idx);
            if (ind !== seqIndent) break;
            const trimmed = lines[state.idx].slice(ind);
            if (!/^-(?:\s|$)/.test(trimmed)) break;

            const afterDash = trimmed.slice(1);
            const afterTrim = afterDash.trim();

            if (afterTrim === '' || afterTrim.startsWith('#')) {
                state.idx++;
                arr.push(parseNode(seqIndent + 1));
                continue;
            }

            // Block scalar directly on sequence item: `- |` or `- >`
            if (/^[|>][+-]?[1-9]?(\s+#.*)?$/.test(afterTrim)) {
                state.idx++;
                arr.push(readBlockScalar(afterTrim.split(/\s/)[0], seqIndent));
                continue;
            }

            // Inline mapping starting on the same line as `- `: e.g. `- front: foo`
            const colonIdx = _findMappingColon(afterTrim);
            if (colonIdx !== -1 && !afterTrim.startsWith('{') && !afterTrim.startsWith('[')) {
                // Compute effective indent of the inline key (seqIndent + '-' + spaces)
                const leadSpaces = (afterDash.match(/^ */) || [''])[0].length;
                const mapIndent = seqIndent + 1 + leadSpaces;
                // Rewrite current line virtually by parsing first key-value then continuing mapping
                const obj = {};
                const keyRaw = afterTrim.slice(0, colonIdx).trim();
                const valRaw = _stripInlineComment(afterTrim.slice(colonIdx + 1)).trim();
                const key = String(_parseScalar(keyRaw));
                state.idx++;
                if (/^[|>][+-]?[1-9]?$/.test(valRaw)) {
                    obj[key] = readBlockScalar(valRaw, mapIndent);
                } else if (valRaw === '') {
                    obj[key] = parseNode(mapIndent + 1);
                } else {
                    obj[key] = _parseScalar(valRaw);
                }
                // Parse remaining keys at mapIndent
                parseMappingInto(obj, mapIndent);
                arr.push(obj);
                continue;
            }

            state.idx++;
            arr.push(_parseScalar(afterTrim));
        }
        return arr;
    }

    function parseMapping(mapIndent) {
        const obj = {};
        parseMappingInto(obj, mapIndent);
        return obj;
    }

    function parseMappingInto(obj, mapIndent) {
        while (state.idx < lines.length) {
            skipIgnorable();
            if (state.idx >= lines.length) break;
            const ind = lineIndent(state.idx);
            if (ind !== mapIndent) break;
            const trimmed = lines[state.idx].slice(ind);
            if (/^-(?:\s|$)/.test(trimmed)) break;
            const colonIdx = _findMappingColon(trimmed);
            if (colonIdx === -1) break;

            const keyRaw = trimmed.slice(0, colonIdx).trim();
            const valRaw = _stripInlineComment(trimmed.slice(colonIdx + 1)).trim();
            const key = String(_parseScalar(keyRaw));
            state.idx++;

            if (/^[|>][+-]?[1-9]?$/.test(valRaw)) {
                obj[key] = readBlockScalar(valRaw, mapIndent);
            } else if (valRaw === '') {
                // Look ahead: YAML allows sequences indented at the same indent as the mapping key!
                skipIgnorable();
                if (state.idx < lines.length) {
                    const nextInd = lineIndent(state.idx);
                    const nextTrim = lines[state.idx].slice(nextInd);
                    if (nextInd === mapIndent && /^-(?:\s|$)/.test(nextTrim)) {
                        obj[key] = parseSequence(nextInd);
                    } else if (nextInd > mapIndent) {
                        obj[key] = parseNode(nextInd);
                    } else {
                        obj[key] = null;
                    }
                } else {
                    obj[key] = null;
                }
            } else {
                obj[key] = _parseScalar(valRaw);
            }
        }
    }

    return parseNode(0);
}

// ── Clean Block-Scalar YAML Serializer ───────────────────────────────────────

function _yamlQuoteKey(k) {
    return /^[a-zA-Z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
}

function _yamlFormatScalar(val, indent = 0) {
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'boolean' || typeof val === 'number') return String(val);
    const s = String(val);
    if (s === '') return '""';
    if (s.includes('\n')) {
        const pad = ' '.repeat(indent + 2);
        return '|-\n' + s.split('\n').map(line => pad + line).join('\n');
    }
    // Use block scalar or single quotes when LaTeX backslashes or YAML specials exist
    const needsQuote = /^[\s\-\?:,\[\]\{\}#&*!|>'"%@`]|:\s|\s#|^(true|false|null|~|yes|no)$/i.test(s)
        || /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s);
    if (s.includes('\\') && !s.includes("'")) {
        return `'${s}'`;
    }
    if (needsQuote) {
        if (!s.includes("'")) return `'${s}'`;
        return JSON.stringify(s);
    }
    return s;
}

export function exportCardsToYaml(cards, { subject, chapter, includeProgress = false } = {}) {
    const lines = [];
    if (subject) lines.push(`subject: ${normalizeSubject(subject)}`);
    if (chapter) lines.push(`chapter: ${_yamlFormatScalar(chapter)}`);
    lines.push('cards:');
    for (const c of (cards || [])) {
        lines.push(`  - id: ${_yamlFormatScalar(c.id || generateCardId())}`);
        lines.push(`    type: ${c.type || 'basic'}`);
        if (c.subtopic) lines.push(`    subtopic: ${_yamlFormatScalar(c.subtopic, 4)}`);
        if (c.type === 'cloze') {
            lines.push(`    cloze: ${_yamlFormatScalar(c.cloze || c.front || '', 4)}`);
            if (c.back) lines.push(`    extra: ${_yamlFormatScalar(c.back, 4)}`);
        } else if (c.type === 'steps') {
            lines.push(`    front: ${_yamlFormatScalar(c.front || '', 4)}`);
            lines.push('    steps:');
            for (const st of (c.steps || [])) {
                if (typeof st === 'string') {
                    lines.push(`      - ${_yamlFormatScalar(st, 6)}`);
                } else {
                    lines.push(`      - label: ${_yamlFormatScalar(st.label || '', 8)}`);
                    lines.push(`        content: ${_yamlFormatScalar(st.content || '', 8)}`);
                }
            }
            if (c.back) lines.push(`    back: ${_yamlFormatScalar(c.back, 4)}`);
        } else if (c.type === 'check') {
            lines.push(`    checkKind: ${c.checkKind || 'mcq'}`);
            lines.push(`    front: ${_yamlFormatScalar(c.front || '', 4)}`);
            if (Array.isArray(c.options) && c.options.length) {
                lines.push('    options:');
                for (const opt of c.options) {
                    lines.push(`      - ${_yamlFormatScalar(opt, 6)}`);
                }
            }
            if (Array.isArray(c.answer)) {
                lines.push(`    answer: [${c.answer.map(a => _yamlFormatScalar(a)).join(', ')}]`);
            } else if (c.answer !== undefined && c.answer !== null) {
                lines.push(`    answer: ${_yamlFormatScalar(c.answer, 4)}`);
            }
            if (typeof c.tolerance === 'number' && c.tolerance > 0) {
                lines.push(`    tolerance: ${c.tolerance}`);
            }
            if (c.back) lines.push(`    back: ${_yamlFormatScalar(c.back, 4)}`);
        } else if (c.type === 'occlusion') {
            lines.push(`    front: ${_yamlFormatScalar(c.front || 'Identify the occluded regions', 4)}`);
            if (c.imageId) lines.push(`    imageId: ${_yamlFormatScalar(c.imageId, 4)}`);
            if (c.occlusionMode) lines.push(`    occlusionMode: ${c.occlusionMode}`);
            if (Array.isArray(c.masks) && c.masks.length) {
                lines.push('    masks:');
                for (const m of c.masks) {
                    lines.push(`      - { id: ${_yamlFormatScalar(m.id || 'm1')}, x: ${Number(m.x).toFixed(4)}, y: ${Number(m.y).toFixed(4)}, w: ${Number(m.w).toFixed(4)}, h: ${Number(m.h).toFixed(4)}, label: ${_yamlFormatScalar(m.label || '')} }`);
                }
            }
            if (c.back) lines.push(`    back: ${_yamlFormatScalar(c.back, 4)}`);
        } else {
            lines.push(`    front: ${_yamlFormatScalar(c.front || '', 4)}`);
            lines.push(`    back: ${_yamlFormatScalar(c.back || '', 4)}`);
        }
        if (Array.isArray(c.hints) && c.hints.length) {
            lines.push('    hints:');
            for (const h of c.hints) lines.push(`      - ${_yamlFormatScalar(h, 6)}`);
        }
        if (c.trap) lines.push(`    trap: ${_yamlFormatScalar(c.trap, 4)}`);
        if (Array.isArray(c.tags) && c.tags.length) {
            lines.push(`    tags: [${c.tags.map(t => _yamlFormatScalar(t)).join(', ')}]`);
        }
        if (c.sourceQuestionId) lines.push(`    sourceQuestionId: ${_yamlFormatScalar(c.sourceQuestionId, 4)}`);
        if (includeProgress && hasReviewRecord(c)) {
            lines.push('    fsrs:');
            lines.push(`      stability: ${Number(c.stability || 0.5).toFixed(4)}`);
            lines.push(`      difficultyD: ${Number(c.difficultyD || 4).toFixed(4)}`);
            lines.push(`      reps: ${Number(c.reps || 0)}`);
            lines.push(`      lapses: ${Number(c.lapses || 0)}`);
            if (c.lastReviewedAt) lines.push(`      lastReviewedAt: ${_yamlFormatScalar(c.lastReviewedAt)}`);
            if (c.dueAt) lines.push(`      dueAt: ${_yamlFormatScalar(c.dueAt)}`);
        }
    }
    return lines.join('\n') + '\n';
}

export function exportCardsToJson(cards, { subject, chapter, includeProgress = true } = {}) {
    const cleaned = (cards || []).map(c => {
        const copy = { ...c };
        if (!includeProgress) {
            delete copy.stability;
            delete copy.difficultyD;
            delete copy.reps;
            delete copy.lapses;
            delete copy.lastReviewedAt;
            delete copy.dueAt;
            delete copy.historyLogs;
        }
        return copy;
    });
    return JSON.stringify({
        version: 1,
        exportedAt: new Date().toISOString(),
        subject: subject ? normalizeSubject(subject) : undefined,
        chapter: chapter || undefined,
        cards: cleaned,
    }, null, 2);
}

// ── Flexible Card Normalizer (Auto-Detects Type & Aliases) ───────────────────

const CLOZE_REGEX = /\{\{c(\d+)::([\s\S]+?)(?:::([\s\S]*?))?\}\}/g;

export function hasClozeSyntax(text) {
    if (typeof text !== 'string') return false;
    CLOZE_REGEX.lastIndex = 0;
    return CLOZE_REGEX.test(text);
}

export function parseClozeSegments(text) {
    const str = String(text || '');
    const segments = [];
    let last = 0;
    let match;
    CLOZE_REGEX.lastIndex = 0;
    while ((match = CLOZE_REGEX.exec(str)) !== null) {
        if (match.index > last) {
            segments.push({ kind: 'text', text: str.slice(last, match.index) });
        }
        segments.push({
            kind: 'cloze',
            index: Number(match[1]) || 1,
            answer: match[2],
            hint: match[3] || '',
        });
        last = match.index + match[0].length;
    }
    if (last < str.length) {
        segments.push({ kind: 'text', text: str.slice(last) });
    }
    return segments;
}

function _extractDeckName(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'object') {
        return String(raw.title || raw.short_title || raw.shortTitle || raw.name || raw.id || '').trim();
    }
    return '';
}

function _stripHtmlToText(html) {
    return String(html || '')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function _sanitizeRichHtml(html) {
    if (typeof html !== 'string' || !html.trim()) return '';
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript\s*:/gi, '');
}

function _extractSmilesList(val) {
    if (!val) return [];
    if (typeof val === 'string') return [{ smiles: val }];
    if (Array.isArray(val)) {
        return val.map(x => (typeof x === 'string' ? { smiles: x } : (x && typeof x === 'object' ? x : null))).filter(Boolean);
    }
    if (typeof val === 'object') return [val];
    return [];
}

export function normalizeRawCard(raw, { subject, chapter, sourceDeckTag = '', defaultTags = [] } = {}) {
    if (!raw || typeof raw !== 'object') return null;

    const entryKind = String(raw.kind || '').trim().toLowerCase();
    const isChemReaction = entryKind === 'reaction' || (raw.reactant !== undefined && (raw.product !== undefined || raw.product_label !== undefined));
    const isChemCompare = entryKind === 'compare' && Array.isArray(raw.items);
    const isChemTest = entryKind === 'test';
    const isRichHtmlCard = typeof raw.frontHtml === 'string' || typeof raw.backHtml === 'string';

    // Pull aliased fields (supporting standard YAML, OC YAML entries, and decks.json)
    let front = String(
        raw.front ?? raw.q ?? raw.question ?? raw.prompt ?? raw.statement ?? raw.title ?? raw.test_name ?? raw.name ?? ''
    ).trim();
    let back = String(
        raw.back ?? raw.a ?? raw.answer_text ?? raw.explanation ?? raw.extra ?? raw.summary ?? ''
    ).trim();

    // Handle OC chemistry `reaction` cards cleanly
    if (isChemReaction) {
        const rName = String(raw.name || '').trim();
        const rLabel = String(raw.reactant_label || '').trim();
        const rAbove = String(raw.reagent_above || '').trim();
        const rBelow = String(raw.reagent_below || '').trim();
        const pLabel = String(raw.product_label || raw.answer || '').trim();
        if (!raw.prompt) {
            const parts = [];
            if (rName) parts.push(rName);
            const arrow = raw.equilibrium ? '⇌' : '→';
            const reagent = [rAbove, rBelow].filter(Boolean).join(' / ');
            if (rLabel || reagent) {
                parts.push(`${rLabel || 'Substrate'}  ${reagent ? `—[ ${reagent} ]${arrow}` : arrow}  ?`);
            }
            front = parts.join('\n') || rName || 'Predict the product';
        }
        if (!back) {
            back = [pLabel, raw.key_point].filter(Boolean).join('\n\n').trim();
        }
    } else if (isRichHtmlCard && !front) {
        front = String(raw.searchTitle || _stripHtmlToText(raw.frontHtml) || '').trim();
        if (!back) back = _stripHtmlToText(raw.backHtml);
    } else {
        // Concept / Compare / Test entries with `answer` + `key_point`
        if (!back && raw.answer !== undefined && raw.answer !== null && !Array.isArray(raw.options) && !Array.isArray(raw.choices) && raw.true_false === undefined && raw.numeric === undefined) {
            back = [String(raw.answer).trim(), raw.key_point ? String(raw.key_point).trim() : ''].filter(Boolean).join('\n\n');
        } else if (back && raw.key_point && !back.includes(String(raw.key_point).trim())) {
            back = `${back}\n\n${String(raw.key_point).trim()}`;
        }
    }

    const clozeRaw = String(raw.cloze ?? raw.text ?? '').trim();
    const stepsRaw = Array.isArray(raw.steps)
        ? raw.steps
        : (Array.isArray(raw.derivation) ? raw.derivation : (Array.isArray(raw.sequence) ? raw.sequence : null));
    const optionsRaw = Array.isArray(raw.options)
        ? raw.options
        : (Array.isArray(raw.choices) ? raw.choices : null);
    const masksRaw = Array.isArray(raw.masks) ? raw.masks : null;

    // Infer type cleanly
    let type = String(raw.type || '').trim().toLowerCase();
    if (type === 'qa' || type === 'standard' || type === 'concept' || type === 'compare' || type === 'test') type = 'basic';
    if (type === 'derivation' || type === 'sequence') type = 'steps';
    if (type === 'mcq' || type === 'numeric' || type === 'true_false' || type === 'tf' || type === 'quiz') type = 'check';
    if (type === 'image_occlusion' || type === 'image') type = 'occlusion';

    if (!CARD_TYPES.includes(type)) {
        if (masksRaw && masksRaw.length > 0) type = 'occlusion';
        else if (stepsRaw && stepsRaw.length > 0) type = 'steps';
        else if (optionsRaw && optionsRaw.length >= 2) type = 'check';
        else if (raw.true_false !== undefined || raw.isTrue !== undefined || raw.numeric !== undefined || raw.exact !== undefined) type = 'check';
        else if (clozeRaw || hasClozeSyntax(front)) type = 'cloze';
        else type = 'basic';
    }

    // Hints
    let hints = [];
    const rawHints = raw.hints ?? raw.hint ?? raw.reverse_hint;
    if (Array.isArray(rawHints)) {
        hints = rawHints.map(h => String(h == null ? '' : h).trim()).filter(Boolean);
    } else if (typeof rawHints === 'string' && rawHints.trim()) {
        hints = [rawHints.trim()];
    }

    // Trap / Mnemonic / Mechanism
    const trap = String(raw.trap ?? raw.mnemonic ?? raw.mech ?? raw.note ?? raw.warning ?? '').trim();

    // Subtopic & Tags (preserve imported deck/topic name as tag while routing strictly to selected chapter)
    const rawSourceDeck = _extractDeckName(raw.deck ?? raw.chapter ?? raw.section ?? sourceDeckTag);
    const subtopic = String(raw.subtopic ?? raw.topic ?? '').trim();
    const tags = normalizeTags([
        ...(normalizeTags(raw.tags)),
        ...(raw.tier ? [String(raw.tier)] : []),
        ...(normalizeTags(defaultTags)),
        ...(rawSourceDeck && normalizeChapterKey(rawSourceDeck) !== normalizeChapterKey(chapter)
            ? [`deck:${slugTag(rawSourceDeck)}`]
            : []),
    ]);

    const card = {
        id: raw.id ? String(raw.id).trim() : generateCardId(),
        subject: normalizeSubject(subject),
        chapter: String(chapter || '').trim(),
        type,
        front,
        back,
        hints,
        trap,
        subtopic,
        tags,
        sourceQuestionId: raw.sourceQuestionId ? String(raw.sourceQuestionId).trim() : null,
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };

    // Preserve structured chemistry visuals (SMILES, compare items, reaction arrow, test tubes, custom diagrams)
    if (isChemReaction || isChemCompare || isChemTest || raw.front_mol || raw.front_mols || raw.front_custom || raw.back_custom || raw.visual) {
        card.chem = {
            kind: entryKind || (isChemReaction ? 'reaction' : (isChemCompare ? 'compare' : 'concept')),
            name: raw.name || raw.test_name || '',
            reactantLabel: raw.reactant_label || '',
            reagentAbove: raw.reagent_above || '',
            reagentBelow: raw.reagent_below || '',
            productLabel: raw.product_label || '',
            equilibrium: Boolean(raw.equilibrium),
            frontMols: _extractSmilesList(raw.front_mol || raw.front_mols || raw.reactant),
            backMols: _extractSmilesList(raw.product),
            items: isChemCompare ? raw.items : undefined,
            visual: raw.visual || undefined,
            frontCustom: raw.front_custom || undefined,
            backCustom: raw.back_custom || undefined,
        };
    }

    if (isRichHtmlCard) {
        card.richFrontHtml = _sanitizeRichHtml(raw.frontHtml);
        card.richBackHtml = _sanitizeRichHtml(raw.backHtml);
        if (raw.mechHtml) card.richMechHtml = _sanitizeRichHtml(raw.mechHtml);
    }

    if (type === 'cloze') {
        const clozeText = clozeRaw || front;
        if (!clozeText) return null;
        card.cloze = clozeText;
        if (!card.front) card.front = clozeText;
        if (!card.back && typeof raw.answer === 'string') card.back = raw.answer.trim();
    } else if (type === 'steps') {
        const steps = (stepsRaw || []).map((st, idx) => {
            if (typeof st === 'string') return { label: `Step ${idx + 1}`, content: st.trim() };
            if (st && typeof st === 'object') {
                return {
                    label: String(st.label ?? st.title ?? `Step ${idx + 1}`).trim(),
                    content: String(st.content ?? st.body ?? st.text ?? '').trim(),
                };
            }
            return null;
        }).filter(s => s && s.content);
        if (!front && steps.length === 0) return null;
        card.steps = steps;
    } else if (type === 'check') {
        const rawType = String(raw.type || '').trim().toLowerCase();
        let checkKind = String(raw.checkKind || '').trim().toLowerCase();
        if (!checkKind) {
            if (rawType === 'true_false' || rawType === 'tf' || raw.true_false !== undefined || raw.isTrue !== undefined || typeof raw.answer === 'boolean') {
                checkKind = 'true_false';
            } else if (rawType === 'numeric' || raw.numeric !== undefined || raw.exact !== undefined || (!optionsRaw && raw.answer !== undefined)) {
                checkKind = 'numeric';
            } else {
                checkKind = 'mcq';
            }
        }
        card.checkKind = checkKind;
        if (checkKind === 'mcq') {
            card.options = (optionsRaw || []).map(o => String(o == null ? '' : o).replace(/^\(?[A-Da-d][).]\s+/, '').trim()).filter(Boolean);
            let ans = raw.answer ?? raw.correct ?? raw.correctAnswer;
            if (Array.isArray(ans)) {
                card.answer = ans.map(a => String(a).trim().toUpperCase());
            } else if (typeof ans === 'number' && Number.isInteger(ans) && ans >= 0 && ans < 10) {
                card.answer = String.fromCharCode(65 + ans);
            } else {
                card.answer = String(ans == null ? 'A' : ans).trim().toUpperCase();
            }
        } else if (checkKind === 'true_false') {
            const ansVal = raw.answer ?? raw.isTrue ?? raw.true_false;
            card.answer = (ansVal === true || String(ansVal).trim().toLowerCase() === 'true');
            if (!card.front && typeof raw.true_false === 'string') card.front = raw.true_false.trim();
        } else {
            card.answer = String(raw.numeric ?? raw.exact ?? raw.answer ?? '').trim();
            card.tolerance = Number.isFinite(Number(raw.tolerance)) ? Math.max(0, Number(raw.tolerance)) : 0.01;
            card.unit = String(raw.unit || '').trim();
        }
        if (!card.front) return null;
    } else if (type === 'occlusion') {
        card.front = front || 'Identify the occluded regions';
        card.imageId = raw.imageId ? String(raw.imageId).trim() : null;
        if (typeof raw.imageDataUrl === 'string' && raw.imageDataUrl.startsWith('data:image/')) {
            card._inlineImageDataUrl = raw.imageDataUrl;
        } else if (typeof raw.image === 'string' && raw.image.startsWith('data:image/')) {
            card._inlineImageDataUrl = raw.image;
        }
        card.occlusionMode = raw.occlusionMode === 'hide-all-one' ? 'hide-all-one' : 'all-tap';
        card.masks = (masksRaw || []).map((m, i) => ({
            id: String(m.id || `m${i + 1}`),
            x: Math.max(0, Math.min(1, Number(m.x) || 0)),
            y: Math.max(0, Math.min(1, Number(m.y) || 0)),
            w: Math.max(0.02, Math.min(1, Number(m.w) || 0.15)),
            h: Math.max(0.02, Math.min(1, Number(m.h) || 0.1)),
            label: String(m.label || `#${i + 1}`).trim(),
        }));
    } else {
        // Basic Q&A
        if (!card.back && raw.answer !== undefined && raw.answer !== null) {
            card.back = String(raw.answer).trim();
        }
        if (!card.front && !card.back) return null;
    }

    // Preserve imported FSRS state if present (e.g. JSON backup or YAML export with progress)
    const fsrs = (raw.fsrs && typeof raw.fsrs === 'object') ? raw.fsrs : raw;
    if (typeof fsrs.stability === 'number' && fsrs.stability > 0) card.stability = fsrs.stability;
    if (typeof fsrs.difficultyD === 'number' && fsrs.difficultyD >= 1 && fsrs.difficultyD <= 10) card.difficultyD = fsrs.difficultyD;
    if (typeof fsrs.reps === 'number' && fsrs.reps >= 0) card.reps = fsrs.reps;
    if (typeof fsrs.lapses === 'number' && fsrs.lapses >= 0) card.lapses = fsrs.lapses;
    if (fsrs.lastReviewedAt) card.lastReviewedAt = fsrs.lastReviewedAt;
    if (fsrs.dueAt) card.dueAt = fsrs.dueAt;
    if (Array.isArray(raw.historyLogs)) card.historyLogs = raw.historyLogs.slice(-40);

    return card;
}

// ── Markdown Importer (Obsidian / RemNote / Logseq) ──────────────────────────

export function parseMarkdownFlashcards(mdText, ctx) {
    let text = String(mdText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let frontmatter = {};
    const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?/);
    if (fmMatch) {
        try {
            const parsed = parseYaml(fmMatch[1]);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) frontmatter = parsed;
        } catch (_) {}
        text = text.slice(fmMatch[0].length);
    }

    const baseTags = normalizeTags(frontmatter.tags);
    const sourceDeck = String(frontmatter.deck || frontmatter.chapter || frontmatter.title || '').trim();
    const cards = [];
    let currentHeading = '';

    // Check if document uses explicit `---` card blocks
    const blocks = text.split(/\n---+\n/);
    for (const block of blocks) {
        const lines = block.split('\n');
        let i = 0;
        while (i < lines.length) {
            const ln = lines[i];
            const trim = ln.trim();
            if (!trim) { i++; continue; }

            // Heading sets subtopic
            const hMatch = trim.match(/^#{1,4}\s+(.+)$/);
            if (hMatch) {
                currentHeading = hMatch[1].trim();
                i++;
                continue;
            }

            // Inline Q::A or Front :: Back (Obsidian Spaced Repetition / RemNote)
            const doubleColonIdx = trim.indexOf('::');
            if (doubleColonIdx > 0 && !trim.includes('{{c')) {
                const q = trim.slice(0, doubleColonIdx).replace(/^[-*]\s+/, '').trim();
                const a = trim.slice(doubleColonIdx + 2).trim();
                if (q && a) {
                    const c = normalizeRawCard({
                        front: q,
                        back: a,
                        subtopic: currentHeading,
                        tags: baseTags,
                    }, { ...ctx, sourceDeckTag: sourceDeck });
                    if (c) cards.push(c);
                    i++;
                    continue;
                }
            }

            // Cloze line or paragraph containing {{c1::...}}
            if (hasClozeSyntax(trim)) {
                const paraLines = [trim.replace(/^[-*]\s+/, '')];
                i++;
                while (i < lines.length && lines[i].trim() !== '' && !/^#{1,4}\s+/.test(lines[i].trim()) && !/^(?:\*\*Q:|Q:)/i.test(lines[i].trim())) {
                    paraLines.push(lines[i].trim());
                    i++;
                }
                const c = normalizeRawCard({
                    type: 'cloze',
                    cloze: paraLines.join('\n'),
                    subtopic: currentHeading,
                    tags: baseTags,
                }, { ...ctx, sourceDeckTag: sourceDeck });
                if (c) cards.push(c);
                continue;
            }

            // Q: ... / A: ... (or **Q:** ... / **A:** ...) multi-line pair
            const qLabel = trim.match(/^(?:\*\*|__)?(?:Q|Question|Front)\s*(?::(?:\*\*|__)?|(?:\*\*|__)\s*:)\s*(.*)$/i);
            if (qLabel) {
                const qBuf = [qLabel[1].trim()];
                const aBuf = [];
                const hints = [];
                let trap = '';
                let mode = 'q';
                i++;
                while (i < lines.length) {
                    const t = lines[i].trim();
                    if (/^#{1,4}\s+/.test(t) || /^(?:\*\*|__)?(?:Q|Question|Front)\s*(?::(?:\*\*|__)?|(?:\*\*|__)\s*:)/i.test(t)) break;
                    const aLabel = t.match(/^(?:\*\*|__)?(?:A|Answer|Back)\s*(?::(?:\*\*|__)?|(?:\*\*|__)\s*:)\s*(.*)$/i);
                    const hLabel = t.match(/^(?:\*\*|__)?(?:Hint|Hints)\s*(?::(?:\*\*|__)?|(?:\*\*|__)\s*:)\s*(.*)$/i);
                    const tLabel = t.match(/^(?:\*\*|__)?(?:Trap|Mnemonic|Note)\s*(?::(?:\*\*|__)?|(?:\*\*|__)\s*:)\s*(.*)$/i);
                    if (aLabel) { mode = 'a'; if (aLabel[1].trim()) aBuf.push(aLabel[1].trim()); }
                    else if (hLabel) { mode = 'h'; if (hLabel[1].trim()) hints.push(hLabel[1].trim()); }
                    else if (tLabel) { mode = 't'; trap = tLabel[1].trim(); }
                    else if (t !== '') {
                        if (mode === 'q') qBuf.push(lines[i]);
                        else if (mode === 'a') aBuf.push(lines[i]);
                        else if (mode === 'h') hints.push(t);
                        else if (mode === 't') trap += (trap ? '\n' : '') + t;
                    }
                    i++;
                }
                const qStr = qBuf.join('\n').trim();
                const aStr = aBuf.join('\n').trim();
                if (qStr && aStr) {
                    const c = normalizeRawCard({
                        front: qStr,
                        back: aStr,
                        hints,
                        trap,
                        subtopic: currentHeading,
                        tags: baseTags,
                    }, { ...ctx, sourceDeckTag: sourceDeck });
                    if (c) cards.push(c);
                }
                continue;
            }

            // Obsidian multi-line `?` separator (Front \n ? \n Back)
            let qSepIdx = -1;
            for (let j = i + 1; j < lines.length; j++) {
                if (lines[j].trim() === '?') { qSepIdx = j; break; }
                if (lines[j].trim() === '' || /^#{1,4}\s+/.test(lines[j].trim())) break;
            }
            if (qSepIdx !== -1) {
                const qStr = lines.slice(i, qSepIdx).join('\n').trim();
                let end = qSepIdx + 1;
                while (end < lines.length && lines[end].trim() !== '' && !/^#{1,4}\s+/.test(lines[end].trim())) end++;
                const aStr = lines.slice(qSepIdx + 1, end).join('\n').trim();
                if (qStr && aStr) {
                    const c = normalizeRawCard({
                        front: qStr,
                        back: aStr,
                        subtopic: currentHeading,
                        tags: baseTags,
                    }, { ...ctx, sourceDeckTag: sourceDeck });
                    if (c) cards.push(c);
                }
                i = end;
                continue;
            }

            i++;
        }
    }

    return cards;
}

// ── RFC-4180 CSV / TSV Parser with Auto-Delimiter & Column Mapping ───────────

export function detectDelimiter(text) {
    const sample = String(text || '').split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#')).slice(0, 8);
    if (!sample.length) return '\t';
    const candidates = ['\t', ',', ';'];
    let best = '\t';
    let bestScore = -1;
    for (const d of candidates) {
        const counts = sample.map(line => {
            let inQ = false, c = 0;
            for (let i = 0; i < line.length; i++) {
                if (line[i] === '"') inQ = !inQ;
                else if (!inQ && line[i] === d) c++;
            }
            return c;
        });
        const min = Math.min(...counts);
        const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
        const score = min > 0 ? avg * 2 + 10 : avg;
        if (score > bestScore && avg > 0) {
            bestScore = score;
            best = d;
        }
    }
    return best;
}

export function parseDelimitedRows(rawText, delimiter) {
    const text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const delim = delimiter || detectDelimiter(text);
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else {
                field += ch;
            }
        } else {
            if (ch === '"' && field === '') {
                inQuotes = true;
            } else if (ch === delim) {
                row.push(field.trim());
                field = '';
            } else if (ch === '\n') {
                row.push(field.trim());
                if (row.some(cell => cell !== '')) rows.push(row);
                row = [];
                field = '';
            } else {
                field += ch;
            }
        }
    }
    if (field !== '' || row.length > 0) {
        row.push(field.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
    }
    // Strip Anki `#separator:` / `#html:` metadata header lines
    return rows.filter(r => !(r.length === 1 && /^#[a-z]+:/i.test(r[0])));
}

const KNOWN_HEADERS = {
    front: ['front', 'q', 'question', 'prompt', 'term', 'cloze'],
    back: ['back', 'a', 'answer', 'definition', 'explanation', 'extra'],
    tags: ['tags', 'tag', 'labels'],
    hints: ['hint', 'hints'],
    trap: ['trap', 'mnemonic', 'note', 'notes'],
    subtopic: ['subtopic', 'topic', 'section', 'deck', 'chapter'],
    type: ['type', 'kind'],
    id: ['id', 'uid', 'guid'],
};

export function inferColumnMap(rows) {
    if (!rows.length) return { hasHeader: false, map: { front: 0, back: 1, tags: 2 } };
    const first = rows[0].map(c => c.toLowerCase().trim());
    const map = {};
    let hits = 0;
    for (let col = 0; col < first.length; col++) {
        const h = first[col];
        for (const [field, aliases] of Object.entries(KNOWN_HEADERS)) {
            if (aliases.includes(h) && map[field] === undefined) {
                map[field] = col;
                hits++;
                break;
            }
        }
    }
    if (hits >= 2 || (hits === 1 && first.length === 1)) {
        return { hasHeader: true, map };
    }
    // Default Anki/Quizlet positional order: Front, Back, Tags, Hints, Trap
    return {
        hasHeader: false,
        map: {
            front: 0,
            back: 1,
            tags: first.length >= 3 ? 2 : undefined,
            hints: first.length >= 4 ? 3 : undefined,
            trap: first.length >= 5 ? 4 : undefined,
        },
    };
}

export function parseCsvTsvFlashcards(rawText, ctx, { delimiter, columnMap, hasHeader } = {}) {
    const delim = delimiter || detectDelimiter(rawText);
    const rows = parseDelimitedRows(rawText, delim);
    if (!rows.length) return { cards: [], rows, delimiter: delim, hasHeader: false, columnMap: {} };

    const inferred = inferColumnMap(rows);
    const useHeader = typeof hasHeader === 'boolean' ? hasHeader : inferred.hasHeader;
    const map = columnMap && Object.keys(columnMap).length ? columnMap : inferred.map;
    const dataRows = useHeader ? rows.slice(1) : rows;

    const cards = [];
    for (const r of dataRows) {
        const get = (field) => {
            const idx = map[field];
            return (typeof idx === 'number' && idx >= 0 && idx < r.length) ? r[idx] : '';
        };
        const front = get('front');
        const back = get('back');
        if (!front && !back) continue;
        const c = normalizeRawCard({
            id: get('id') || undefined,
            type: get('type') || undefined,
            front,
            back,
            tags: get('tags'),
            hints: get('hints'),
            trap: get('trap'),
            subtopic: get('subtopic'),
        }, ctx);
        if (c) cards.push(c);
    }
    return { cards, rows, delimiter: delim, hasHeader: useHeader, columnMap: map };
}

// ── Universal Format Auto-Detector & Importer ────────────────────────────────

export function detectImportFormat(rawText, filename = '') {
    const ext = String(filename || '').toLowerCase().split('.').pop();
    if (ext === 'yaml' || ext === 'yml') return 'yaml';
    if (ext === 'json') return 'json';
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (ext === 'tsv') return 'tsv';
    if (ext === 'csv') return 'csv';

    const s = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!s) return 'yaml';
    if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
        try { JSON.parse(s); return 'json'; } catch (_) {}
    }
    // Check Markdown with optional YAML frontmatter first
    const fmStripped = s.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
    const looksLikeMdBody = /^#{1,4}\s+/m.test(fmStripped)
        || (/::/.test(fmStripped) && !/^(?:cards|items|flashcards)\s*:/m.test(fmStripped))
        || /^(?:\*\*|__)?(?:Q|Question)(?:\*\*|__)?\s*:/im.test(fmStripped)
        || /\n\?\n/.test(fmStripped);
    const hasStrongYamlCards = /^(?:cards|entries|items|flashcards|questions)\s*:/m.test(s)
        || /^-\s+(?:front|q|question|prompt|cloze|type|kind|steps|id)\s*:/m.test(s);
    if (looksLikeMdBody && !hasStrongYamlCards) {
        return 'markdown';
    }
    // Check strong YAML markers
    if (hasStrongYamlCards || /^(?:deck|subject|chapter)\s*:/m.test(s)) {
        return 'yaml';
    }
    // Check Tab-separated (Anki export) or CSV
    const lines = s.split(/\r?\n/).filter(l => l.trim());
    if (lines.length >= 1 && lines.every(l => l.includes('\t'))) return 'tsv';
    if (lines.length >= 1 && lines.filter(l => l.includes(',')).length >= Math.ceil(lines.length * 0.7)) {
        if (!/^-\s+/m.test(s)) return 'csv';
    }
    return 'yaml';
}

export function parseFlashcardsImport(rawText, {
    format = 'auto',
    filename = '',
    subject = 'physics',
    chapter = '',
    defaultTags = [],
    csvOptions = {},
} = {}) {
    const warnings = [];
    const chosenFormat = (format && format !== 'auto') ? format : detectImportFormat(rawText, filename);
    const ctx = { subject: normalizeSubject(subject), chapter: String(chapter || '').trim(), defaultTags };
    let cards = [];
    let meta = { format: chosenFormat };

    try {
        const extractListFromObject = (obj, inheritedDeck = '', inheritedTags = []) => {
            if (!obj || typeof obj !== 'object') return;
            if (Array.isArray(obj)) {
                for (const item of obj) {
                    if (item && typeof item === 'object' && (Array.isArray(item.cards) || Array.isArray(item.entries) || Array.isArray(item.chapters))) {
                        extractListFromObject(item, inheritedDeck, inheritedTags);
                    } else {
                        const c = normalizeRawCard(item, { ...ctx, sourceDeckTag: inheritedDeck, defaultTags: [...defaultTags, ...inheritedTags] });
                        if (c) cards.push(c);
                        else warnings.push('Skipped an incomplete card entry.');
                    }
                }
                return;
            }
            const deckTag = _extractDeckName(obj.deck ?? obj.chapter ?? obj.title ?? obj.short_title ?? obj.shortTitle) || inheritedDeck;
            const docTags = [...inheritedTags, ...normalizeTags(obj.tags)];

            // Multi-chapter JSON/YAML (e.g. jee-adv-oc-flashcards dist/decks.json)
            if (Array.isArray(obj.chapters)) {
                for (const chObj of obj.chapters) {
                    extractListFromObject(chObj, _extractDeckName(chObj) || deckTag, docTags);
                }
                return;
            }

            const list = Array.isArray(obj.cards)
                ? obj.cards
                : (Array.isArray(obj.entries)
                    ? obj.entries
                    : (Array.isArray(obj.items)
                        ? obj.items
                        : (Array.isArray(obj.flashcards)
                            ? obj.flashcards
                            : (Array.isArray(obj.questions) ? obj.questions : [obj]))));

            for (const item of list) {
                const c = normalizeRawCard(item, {
                    ...ctx,
                    sourceDeckTag: deckTag,
                    defaultTags: [...defaultTags, ...docTags],
                });
                if (c) cards.push(c);
                else warnings.push('Skipped an incomplete card entry.');
            }
        };

        if (chosenFormat === 'json') {
            const parsed = JSON.parse(String(rawText || '').trim());
            extractListFromObject(parsed);
        } else if (chosenFormat === 'yaml') {
            const parsed = parseYaml(rawText);
            extractListFromObject(parsed);
        } else if (chosenFormat === 'markdown') {
            cards = parseMarkdownFlashcards(rawText, ctx);
        } else if (chosenFormat === 'csv' || chosenFormat === 'tsv') {
            const res = parseCsvTsvFlashcards(rawText, ctx, {
                delimiter: chosenFormat === 'tsv' ? '\t' : csvOptions.delimiter,
                columnMap: csvOptions.columnMap,
                hasHeader: csvOptions.hasHeader,
            });
            cards = res.cards;
            meta.csv = {
                rows: res.rows.slice(0, 6),
                totalRows: res.rows.length,
                delimiter: res.delimiter,
                hasHeader: res.hasHeader,
                columnMap: res.columnMap,
            };
        }
    } catch (err) {
        return {
            ok: false,
            error: err && err.message ? err.message : 'Failed to parse input.',
            format: chosenFormat,
            cards: [],
            warnings,
            meta,
        };
    }

    return {
        ok: true,
        format: chosenFormat,
        cards,
        warnings,
        meta,
    };
}

// ── Diff & Merge Planner (Preserves FSRS Progress on Re-Import) ──────────────

function _cardContentSignature(c) {
    return JSON.stringify({
        type: c.type,
        front: c.front || '',
        back: c.back || '',
        cloze: c.cloze || '',
        steps: c.steps || [],
        checkKind: c.checkKind || '',
        options: c.options || [],
        answer: c.answer ?? null,
        tolerance: c.tolerance ?? null,
        unit: c.unit || '',
        hints: c.hints || [],
        trap: c.trap || '',
        subtopic: c.subtopic || '',
        tags: [...(c.tags || [])].sort(),
        masks: c.masks || [],
        occlusionMode: c.occlusionMode || '',
    });
}

export function planFlashcardImportDiff(existingCards, incomingCards, { subject, chapter } = {}) {
    const subj = normalizeSubject(subject);
    const chKey = normalizeChapterKey(chapter);
    const scoped = (existingCards || []).filter(c =>
        c && normalizeSubject(c.subject) === subj && normalizeChapterKey(c.chapter) === chKey
    );

    const byId = new Map();
    const byFp = new Map();
    for (const c of scoped) {
        if (c.id) byId.set(String(c.id), c);
        const fp = computeCardFingerprint(c);
        if (fp && !byFp.has(fp)) byFp.set(fp, c);
    }

    const added = [];
    const updated = [];
    const unchanged = [];
    const seenIncomingFps = new Set();

    for (const inc of (incomingCards || [])) {
        const routed = { ...inc, subject: subj, chapter: String(chapter || '').trim() };
        const fp = computeCardFingerprint(routed);
        // Deduplicate within the incoming batch itself
        if (fp && seenIncomingFps.has(fp)) {
            unchanged.push({ incoming: routed, existing: null, reason: 'batch-duplicate' });
            continue;
        }
        if (fp) seenIncomingFps.add(fp);

        const match = (routed.id && byId.get(String(routed.id))) || (fp && byFp.get(fp)) || null;
        if (!match) {
            added.push({ incoming: routed });
        } else if (_cardContentSignature(match) === _cardContentSignature(routed)) {
            unchanged.push({ incoming: routed, existing: match, reason: 'identical' });
        } else {
            updated.push({ incoming: routed, existing: match });
        }
    }

    return { added, updated, unchanged };
}

export function applyFlashcardImport(existingCards, diffPlan, mode = 'merge') {
    // mode: 'merge' (update content, keep FSRS) | 'skip' (only add new) | 'replace' (overwrite matched cards fresh)
    const next = (existingCards || []).slice();
    const idxById = new Map();
    next.forEach((c, i) => { if (c && c.id) idxById.set(String(c.id), i); });

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = (diffPlan.unchanged || []).length;

    for (const entry of (diffPlan.added || [])) {
        next.push(entry.incoming);
        idxById.set(String(entry.incoming.id), next.length - 1);
        addedCount++;
    }

    for (const entry of (diffPlan.updated || [])) {
        if (mode === 'skip') {
            skippedCount++;
            continue;
        }
        const existing = entry.existing;
        const idx = existing && idxById.has(String(existing.id)) ? idxById.get(String(existing.id)) : -1;
        if (idx === -1) {
            next.push(entry.incoming);
            addedCount++;
            continue;
        }
        if (mode === 'replace') {
            next[idx] = { ...entry.incoming, id: existing.id, createdAt: existing.createdAt };
            updatedCount++;
        } else {
            // Merge: update content fields while preserving ALL FSRS progress & source links
            next[idx] = {
                ...existing,
                ...entry.incoming,
                id: existing.id,
                createdAt: existing.createdAt,
                stability: existing.stability,
                difficultyD: existing.difficultyD,
                reps: existing.reps,
                lapses: existing.lapses,
                lastReviewedAt: existing.lastReviewedAt,
                dueAt: existing.dueAt,
                historyLogs: existing.historyLogs,
                sourceQuestionId: entry.incoming.sourceQuestionId || existing.sourceQuestionId || null,
                imageId: entry.incoming.imageId || existing.imageId || null,
            };
            updatedCount++;
        }
    }

    return { cards: next, addedCount, updatedCount, skippedCount };
}

// ── FSRS-5/6 + Cortex v4 Scheduling Wrapper (Built on memory.js + cortex.js) ─

// Rating mapping: 1 = Again (lapse), 2 = Hard, 3 = Good, 4 = Easy
const RATING_SPEC = {
    1: { key: 'again', label: 'Again', correct: false, performanceQ: 1.0 },
    2: { key: 'hard',  label: 'Hard',  correct: true,  performanceQ: 2.3 },
    3: { key: 'good',  label: 'Good',  correct: true,  performanceQ: 3.9 },
    4: { key: 'easy',  label: 'Easy',  correct: true,  performanceQ: 5.0 },
};

export function getCardDueState(card, nowMs = Date.now()) {
    if (!card || !hasReviewRecord(card)) {
        return {
            status: 'new',
            retrievability: 1,
            dueAtMs: nowMs,
            overdueDays: 0,
            isDue: false,
            isNew: true,
            isLapsed: false,
            leech: { isLeech: false, severity: 'none', lapses: 0, reps: 0, lapseRate: 0, reason: null },
        };
    }
    const mem = hydrateMemory(card);
    const r = retrievabilityAt(card, nowMs);
    let dueAtMs = card.dueAt ? new Date(card.dueAt).getTime() : NaN;
    if (!Number.isFinite(dueAtMs)) {
        const ref = Number.isFinite(mem.lastMs) ? mem.lastMs : nowMs;
        dueAtMs = ref + mem.stability * MS_PER_DAY;
    }
    const diffMs = nowMs - dueAtMs;
    const overdueDays = Math.max(0, diffMs / MS_PER_DAY);
    const isLapsed = (mem.lapses || 0) > 0 && (r < 0.75 || mem.stability <= 1.2);
    const leech = isLeech(card);
    let status = 'scheduled';
    if (diffMs >= 0 || r < 0.88) status = 'due';
    else if (dueAtMs - nowMs <= MS_PER_DAY) status = 'soon';

    return {
        status,
        retrievability: r,
        dueAtMs,
        overdueDays,
        isDue: status === 'due',
        isNew: false,
        isLapsed,
        leech,
    };
}

export function formatIntervalCompact(days) {
    const d = Math.max(0, Number(days) || 0);
    if (d < 1 / 24) {
        const mins = Math.max(5, Math.round(d * 24 * 60));
        return `${mins}m`;
    }
    if (d < 1) {
        const hrs = Math.max(1, Math.round(d * 24));
        return `${hrs}h`;
    }
    if (d < 30) return `${Math.max(1, Math.round(d))}d`;
    if (d < 365) return `${(d / 30).toFixed(1).replace(/\.0$/, '')}mo`;
    return `${(d / 365).toFixed(1).replace(/\.0$/, '')}y`;
}

function _computeRawIntervalForRating(card, rating, nowMs, opts = {}) {
    const spec = RATING_SPEC[rating] || RATING_SPEC[3];
    const clone = {
        chapter: card.chapter,
        subject: card.subject,
        stability: card.stability,
        difficultyD: card.difficultyD,
        reps: card.reps,
        lapses: card.lapses,
        lastReviewedAt: card.lastReviewedAt,
        historyLogs: Array.isArray(card.historyLogs) ? card.historyLogs.slice(-5) : [],
    };
    const isBrandNew = !hasReviewRecord(clone);

    const upd = updateMemoryOnReview(clone, {
        rating,
        correct: spec.correct,
        nowMs,
        isFirstReview: isBrandNew,
        params: opts.params || null,
    });

    const targetR = targetRFor(card, {
        nowMs,
        examDateMs: opts.examDateMs,
        chapterWeight: opts.chapterWeight,
    });

    let intervalDays;
    if (!spec.correct) {
        // Again: short intra-session relearning step (10m–4h) while FSRS-5
        // sets the underlying post-lapse stability on clone.stability.
        intervalDays = isBrandNew
            ? (10 / 1440)
            : Math.min(4 / 24, Math.max(10 / 1440, (10 / 1440) + clone.stability * 0.02));
    } else {
        intervalDays = intervalForTargetR(clone.stability, targetR);
        // On same-day reviews where Δt ≈ 0, guarantee clean spacing steps
        if (!isBrandNew && rating === 2) {
            intervalDays = Math.max(0.25, Math.min(intervalDays, Math.max(0.5, clone.stability * 0.85)));
        }
        if (opts.clampToExam !== false && Number.isFinite(opts.examDateMs)) {
            intervalDays = clampIntervalForExam(intervalDays, clone, {
                nowMs,
                examDateMs: opts.examDateMs,
                chapterWeight: opts.chapterWeight,
            });
        }
    }
    return { intervalDays, nextMem: clone, updateResult: upd };
}

function _computeNextIntervalDays(card, rating, nowMs, opts = {}) {
    // Compute Hard/Good/Easy baselines when needed to guarantee strict
    // monotonic intervals (Again < Hard < Good < Easy) even on immediate
    // same-day previews.
    const res = _computeRawIntervalForRating(card, rating, nowMs, opts);
    if (rating === 3 || rating === 4) {
        const hard = _computeRawIntervalForRating(card, 2, nowMs, opts);
        if (rating === 3) {
            res.intervalDays = Math.max(res.intervalDays, hard.intervalDays * 1.25);
        } else {
            const good = _computeRawIntervalForRating(card, 3, nowMs, opts);
            const goodMin = Math.max(good.intervalDays, hard.intervalDays * 1.25);
            res.intervalDays = Math.max(res.intervalDays, goodMin * 1.3);
        }
    }
    if (opts.fuzz === true && rating >= 2 && res.intervalDays >= 2.5) {
        res.intervalDays = fuzzIntervalDays(res.intervalDays, {
            nowMs,
            dailyLoadMap: opts.dailyLoadMap,
            rng: opts.rng,
        });
    }
    return res;
}

export function previewCardIntervals(card, nowMs = Date.now(), opts = {}) {
    const out = {};
    for (const r of [1, 2, 3, 4]) {
        const { intervalDays } = _computeNextIntervalDays(card, r, nowMs, { ...opts, fuzz: false });
        out[r] = {
            rating: r,
            key: RATING_SPEC[r].key,
            label: RATING_SPEC[r].label,
            days: intervalDays,
            text: formatIntervalCompact(intervalDays),
        };
    }
    return out;
}

export function gradeFlashcard(card, rating, {
    responseMs = 0,
    confidence = null,
    nowMs = Date.now(),
    examDateMs = NaN,
    chapterWeight = null,
    dailyLoadMap = null,
    fuzz = false,
    clampToExam = true,
    params = null,
} = {}) {
    const rNum = [1, 2, 3, 4].includes(Number(rating)) ? Number(rating) : 3;
    const spec = RATING_SPEC[rNum];
    const prevS = hasReviewRecord(card) ? hydrateMemory(card).stability : 0;
    const prevR = hasReviewRecord(card) ? retrievabilityAt(card, nowMs) : 1;
    const { intervalDays, nextMem } = _computeNextIntervalDays(card, rNum, nowMs, {
        examDateMs,
        chapterWeight,
        dailyLoadMap,
        fuzz: Boolean(fuzz || dailyLoadMap instanceof Map),
        clampToExam,
        params,
    });

    card.stability = nextMem.stability;
    card.difficultyD = nextMem.difficultyD;
    card.reps = nextMem.reps;
    card.lapses = nextMem.lapses;
    card.lastReviewedAt = new Date(nowMs).toISOString();
    card.dueAt = new Date(nowMs + Math.round(intervalDays * MS_PER_DAY)).toISOString();
    card.updatedAt = card.lastReviewedAt;

    if (!Array.isArray(card.historyLogs)) card.historyLogs = [];
    card.historyLogs.push({
        timestamp: card.lastReviewedAt,
        rating: rNum,
        result: spec.correct ? 'correct' : 'wrong',
        responseMs: Math.max(0, Math.round(Number(responseMs) || 0)),
        confidence: confidence || null,
        intervalDays: Number(intervalDays.toFixed(3)),
        rBefore: Math.round(prevR * 1000) / 1000,
        sBefore: Math.round(prevS * 100) / 100,
        sAfter: Math.round(card.stability * 100) / 100,
        dAfter: Math.round(card.difficultyD * 100) / 100,
    });
    if (card.historyLogs.length > 50) card.historyLogs = card.historyLogs.slice(-50);

    const leech = isLeech(card);
    return {
        rating: rNum,
        correct: spec.correct,
        rBefore: prevR,
        stabilityAfter: card.stability,
        difficultyAfter: card.difficultyD,
        intervalDays,
        intervalText: formatIntervalCompact(intervalDays),
        dueAt: card.dueAt,
        leech,
    };
}

// ── Study Queue Builder & Chapter/Schedule Telemetry ─────────────────────────

export function buildStudyQueue(cards, {
    mode = 'fsrs',
    subject = null,
    chapter = null,
    tag = '',
    subtopic = '',
    cardType = 'all',
    newCap = 20,
    nowMs = Date.now(),
    examDateMs = NaN,
    chapterWeight = null,
    cortexCtx = null,
    cnsLoad = null,
    interleave = true,
} = {}) {
    const subjFilter = subject && subject !== 'all' ? normalizeSubject(subject) : null;
    const chFilter = chapter ? normalizeChapterKey(chapter) : null;
    const tagFilter = String(tag || '').trim().toLowerCase().replace(/^#+/, '');
    const subFilter = String(subtopic || '').trim().toLowerCase();

    const pool = (cards || []).filter(c => {
        if (!c) return false;
        if (subjFilter && normalizeSubject(c.subject) !== subjFilter) return false;
        if (chFilter && normalizeChapterKey(c.chapter) !== chFilter) return false;
        if (cardType && cardType !== 'all' && c.type !== cardType) return false;
        if (tagFilter && !(c.tags || []).some(t => String(t).toLowerCase() === tagFilter)) return false;
        if (subFilter && String(c.subtopic || '').toLowerCase() !== subFilter) return false;
        return true;
    });

    if (mode === 'cram') {
        const shuffled = pool.slice();
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return interleave ? interleaveAndBurySiblings(shuffled) : shuffled;
    }

    if (mode === 'weak') {
        const weak = pool
            .map(c => ({ c, st: getCardDueState(c, nowMs) }))
            .filter(x => !x.st.isNew && (x.st.isLapsed || x.st.leech.isLeech || x.st.retrievability < 0.85 || (x.c.lapses || 0) > 0))
            .sort((a, b) => (b.st.leech.isLeech ? 1 : 0) - (a.st.leech.isLeech ? 1 : 0)
                || a.st.retrievability - b.st.retrievability
                || (b.c.lapses || 0) - (a.c.lapses || 0))
            .map(x => x.c);
        return interleave ? interleaveAndBurySiblings(weak) : weak;
    }

    // Default 'fsrs': backlog-rescue + Cortex-aware ordering + sibling interleaving
    // + CNS-load new-card throttling when fatigued.
    const prioCtx = {
        ...(cortexCtx || {}),
        nowMs,
        examDateMs: Number.isFinite(examDateMs) ? examDateMs : (cortexCtx && cortexCtx.examDateMs),
        chapterWeight: typeof chapterWeight === 'function' ? chapterWeight : (cortexCtx && cortexCtx.chapterWeight),
    };

    const due = [];
    const fresh = [];
    for (const c of pool) {
        const st = getCardDueState(c, nowMs);
        if (st.isNew) fresh.push(c);
        else if (st.isDue) due.push({ c, st, p: backlogRescuePriority(c, prioCtx) });
    }
    due.sort((a, b) => b.p - a.p || b.st.overdueDays - a.st.overdueDays);

    let cap = Math.max(0, Number.isFinite(Number(newCap)) ? Number(newCap) : 20);
    if (cnsLoad !== null && cnsLoad !== undefined && Number.isFinite(Number(cnsLoad))) {
        const load = Number(cnsLoad);
        if (load >= 0.90) cap = 0;
        else if (load >= 0.75) cap = Math.round(cap * 0.25);
        else if (load > 0.55) cap = Math.round(cap * 0.60);
    }

    const orderedDue = interleave ? interleaveAndBurySiblings(due.map(x => x.c)) : due.map(x => x.c);
    const orderedFresh = interleave ? interleaveAndBurySiblings(fresh.slice(0, cap)) : fresh.slice(0, cap);
    return [...orderedDue, ...orderedFresh];
}

export { isLeech, computeCalibrationMetrics, optimizeFsrsParams, buildDailyLoadMap };

export function computeChapterFlashcardStats(cards, subject, chapter, nowMs = Date.now()) {
    const subj = normalizeSubject(subject);
    const chKey = normalizeChapterKey(chapter);
    let total = 0, due = 0, newCount = 0, lapsed = 0, mastered = 0, leechCount = 0;
    let recallSum = 0, stabilitySum = 0, reviewedCount = 0;
    let nextDueAt = Infinity;

    for (const c of (cards || [])) {
        if (!c || normalizeSubject(c.subject) !== subj || normalizeChapterKey(c.chapter) !== chKey) continue;
        total++;
        const st = getCardDueState(c, nowMs);
        if (st.isNew) {
            newCount++;
        } else {
            reviewedCount++;
            recallSum += st.retrievability;
            stabilitySum += hydrateMemory(c).stability;
            if (st.isDue) due++;
            if (st.isLapsed) lapsed++;
            if (st.leech && st.leech.isLeech) leechCount++;
            if ((c.stability || 0) >= 14 && st.retrievability >= 0.85) mastered++;
            if (st.dueAtMs < nextDueAt) nextDueAt = st.dueAtMs;
        }
    }

    return {
        total,
        due,
        newCount,
        lapsed,
        leechCount,
        mastered,
        avgRecall: reviewedCount > 0 ? Math.round((recallSum / reviewedCount) * 100) : null,
        avgStability: reviewedCount > 0 ? Math.round((stabilitySum / reviewedCount) * 10) / 10 : null,
        nextDueAt: Number.isFinite(nextDueAt) ? nextDueAt : null,
    };
}

export function buildFlashcardScheduleMap(cards, todayKey, nowMs = Date.now()) {
    // Returns { byDate: Map<YYYY-MM-DD, card[]>, dueTodayCount, overdueCount, overdueCards }
    const byDate = new Map();
    const overdueCards = [];
    const addDay = (key, card) => {
        if (!byDate.has(key)) byDate.set(key, []);
        byDate.get(key).push(card);
    };

    const toLocalKey = (ms) => {
        const d = new Date(ms);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    for (const c of (cards || [])) {
        if (!c || !hasReviewRecord(c)) continue;
        const st = getCardDueState(c, nowMs);
        const dKey = toLocalKey(st.dueAtMs);
        if (dKey < todayKey) {
            overdueCards.push(c);
            addDay(todayKey, c);
        } else {
            addDay(dKey, c);
        }
    }

    const todayList = byDate.get(todayKey) || [];
    return {
        byDate,
        dueTodayCount: todayList.length,
        overdueCount: overdueCards.length,
        overdueCards,
    };
}

// ── Quick-Check Evaluator (MCQ / True-False / Numeric / Symbolic) ────────────

function _cleanSymbolic(str) {
    return String(str == null ? '' : str)
        .replace(/\$+/g, '')
        .replace(/\\(?:left|right|,|;|!|\s)/g, '')
        .replace(/\s+/g, '')
        .toLowerCase();
}

export function checkQuickAnswer(card, userInput) {
    if (!card || card.type !== 'check') return { correct: false, expected: '' };
    const kind = card.checkKind || 'mcq';

    if (kind === 'true_false') {
        const expectedBool = Boolean(card.answer);
        const userBool = (userInput === true || String(userInput).trim().toLowerCase() === 'true');
        return { correct: userBool === expectedBool, expected: expectedBool ? 'TRUE' : 'FALSE' };
    }

    if (kind === 'mcq') {
        if (Array.isArray(card.answer)) {
            const expSet = new Set(card.answer.map(x => String(x).trim().toUpperCase()));
            const gotArr = Array.isArray(userInput) ? userInput : [userInput];
            const gotSet = new Set(gotArr.map(x => String(x).trim().toUpperCase()).filter(Boolean));
            const ok = expSet.size === gotSet.size && [...expSet].every(k => gotSet.has(k));
            return { correct: ok, expected: [...expSet].sort().join(', ') };
        }
        const exp = String(card.answer || 'A').trim().toUpperCase();
        const got = String(userInput || '').trim().toUpperCase();
        return { correct: got === exp, expected: exp };
    }

    // Numeric / Symbolic
    const expectedRaw = String(card.answer ?? '').trim();
    const gotRaw = String(userInput ?? '').trim();
    const expNum = Number(expectedRaw);
    const gotNum = Number(gotRaw.replace(/,/g, ''));
    if (expectedRaw !== '' && Number.isFinite(expNum) && Number.isFinite(gotNum)) {
        const tol = Number.isFinite(Number(card.tolerance)) ? Number(card.tolerance) : 0.01;
        return {
            correct: Math.abs(gotNum - expNum) <= Math.max(tol, Math.abs(expNum) * 0.005),
            expected: card.unit ? `${expectedRaw} ${card.unit}` : expectedRaw,
        };
    }
    return {
        correct: _cleanSymbolic(gotRaw) === _cleanSymbolic(expectedRaw) && gotRaw !== '',
        expected: card.unit ? `${expectedRaw} ${card.unit}` : expectedRaw,
    };
}

export function checkClozeInput(expected, userInput) {
    const exp = String(expected || '').trim();
    const got = String(userInput || '').trim();
    if (!got) return false;
    const expNum = Number(exp);
    const gotNum = Number(got);
    if (Number.isFinite(expNum) && Number.isFinite(gotNum)) {
        return Math.abs(expNum - gotNum) <= Math.max(0.01, Math.abs(expNum) * 0.01);
    }
    return _cleanSymbolic(got) === _cleanSymbolic(exp);
}
