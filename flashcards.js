/**
 * flashcards.js — Tactile Physical Card Deck for JEEMaxxing.
 * Standing portrait cards, zero clutter, true 3D flip, physical deck stack,
 * swipe-to-grade, long-press gesture sheet (edit / hint / ink / delete),
 * plus full YAML/JSON/Markdown/CSV/TSV import, Gemini AI Forge & Image Occlusion.
 */

import {
    AppState,
    studySecs,
    saveAllAsync,
    saveFlashcardImage,
    loadFlashcardImage,
    deleteFlashcardImage,
    todayLocalKey,
} from './storage.js';
import {
    runWithModelKeyPool,
    getApiKeyPool,
} from './gemini-keys.js';
import {
    CARD_TYPES,
    normalizeSubject,
    normalizeChapterKey,
    normalizeTags,
    generateCardId,
    parseFlashcardsImport,
    planFlashcardImportDiff,
    applyFlashcardImport,
    exportCardsToYaml,
    exportCardsToJson,
    parseClozeSegments,
    getCardDueState,
    previewCardIntervals,
    gradeFlashcard,
    buildStudyQueue,
    computeChapterFlashcardStats,
    buildFlashcardScheduleMap,
    checkQuickAnswer,
    checkClozeInput,
    isLeech,
    buildDailyLoadMap,
} from './flashcards-core.js';
import { getChapterWeight } from './chapter-weights.js';
import {
    buildTagInventory,
    computeTagProfiles,
    collectLapseEvents,
} from './cortex.js';
import {
    smilesPlaceholderHtml,
    hydrateSmilesDiagrams,
    renderCustomChemSvg,
} from './chem-render.js';

// ── Live SR Context Helpers (Cortex + Exam Date + CNS Load + Calendar Balance) ─

function _getExamDateMsSafe() {
    try {
        const raw = AppState.examDate;
        if (!raw) return NaN;
        const t = new Date(raw).getTime();
        return Number.isFinite(t) ? t : NaN;
    } catch (_) { return NaN; }
}

function _getChapterWeightSafe(chapter) {
    try {
        return getChapterWeight(chapter, {
            overrides: AppState.userChapterWeights,
            ai: AppState.chapterWeights,
        });
    } catch (_) { return 0.5; }
}

function _getCnsLoadSafe(subject) {
    try {
        const cns = typeof window !== 'undefined' ? window.CNSLoad : null;
        if (!cns) return null;
        if (subject && subject !== 'all' && typeof cns.getLastCnsReading === 'function') {
            const v = cns.getLastCnsReading(normalizeSubject(subject));
            return Number.isFinite(v) ? v : null;
        }
        if (typeof cns.getMaxCnsReading === 'function') {
            const v = cns.getMaxCnsReading();
            return Number.isFinite(v) ? v : null;
        }
    } catch (_) {}
    return null;
}

function _getFlashcardCortexCtx(nowMs = Date.now()) {
    try {
        const bank = Array.isArray(AppState.questionBank) ? AppState.questionBank : [];
        const cards = getAllCards();
        const combined = bank.length ? [...bank, ...cards] : cards;
        const inventory = buildTagInventory(combined);
        const { profiles } = computeTagProfiles(combined, { nowMs });
        const lapseEvents = collectLapseEvents(combined, { nowMs });
        return {
            nowMs,
            examDateMs: _getExamDateMsSafe(),
            chapterWeight: _getChapterWeightSafe,
            inventory,
            profiles,
            lapseEvents,
        };
    } catch (_) {
        return {
            nowMs,
            examDateMs: _getExamDateMsSafe(),
            chapterWeight: _getChapterWeightSafe,
        };
    }
}

function _getLiveSchedulingOpts(nowMs = Date.now(), { withLoadMap = false } = {}) {
    const opts = {
        nowMs,
        examDateMs: _getExamDateMsSafe(),
        chapterWeight: _getChapterWeightSafe,
        clampToExam: true,
    };
    if (withLoadMap) {
        const items = [
            ...getAllCards(),
            ...(Array.isArray(AppState.questionBank) ? AppState.questionBank : []),
        ];
        opts.dailyLoadMap = buildDailyLoadMap(items, nowMs);
        opts.fuzz = true;
    }
    return opts;
}

// ── Constants & Gem Prompt ───────────────────────────────────────────────────

const FLASHCARD_GEM_PROMPT = `ROLE: JEE Advanced Flashcard Architect for JEEMaxxing.
Return ONLY raw YAML (no markdown code fences or prose outside YAML).
Use block scalars (\`|\`) for any field with LaTeX ($...$, \\frac, \\int, \\rightarrow) so ZERO backslash escaping is needed.
Mix card types naturally: basic, cloze ({{c1::answer::hint}}), steps (derivation/reaction sequence), check (mcq | true_false | numeric).

SCHEMA:
cards:
  - id: unique-slug-01
    type: basic
    subtopic: Subtopic Name
    front: |
      Sharp active-recall question with $LaTeX$
    back: |
      Concise exact answer / formula
    hints:
      - Progressive hint 1
    trap: |
      Common JEE sign/edge-case trap or mnemonic
    tags: [high-yield, formula]

  - id: unique-slug-02
    type: cloze
    subtopic: Named Reaction
    cloze: |
      Reagent {{c1::conc. NaOH::reagent}} converts non-enolizable aldehydes into {{c2::carboxylate + alcohol}}.
    extra: |
      RDS is hydride transfer.
    tags: [organic]

  - id: unique-slug-03
    type: steps
    front: Derive key relation
    steps:
      - label: Step 1
        content: Starting law
      - label: Step 2
        content: Final closed form
    tags: [derivation]

  - id: unique-slug-04
    type: check
    checkKind: true_false
    front: Statement testing a classic JEE misconception
    answer: false
    back: Why it is false + counterexample
    tags: [trap]`;

const TYPE_LABELS = {
    basic: 'Q&A',
    cloze: 'Cloze',
    steps: 'Steps',
    check: 'Check',
    occlusion: 'Occlusion',
};

// ── Local UI State ───────────────────────────────────────────────────────────

const UI = {
    chapterSubTab: 'questions', // 'questions' | 'flashcards'
    showSearch: false,
    filterStatus: 'all',
    filterType: 'all',
    filterTag: '',
    search: '',
    newCap: 20,
    stage: null,
    editor: null,
    importer: null,
    hub: null,
};

// ── Utilities ────────────────────────────────────────────────────────────────

function esc(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toast(msg) {
    try {
        if (typeof window.__jmaxAppToast === 'function') {
            window.__jmaxAppToast(msg);
            return;
        }
    } catch (_) {}
    console.log('[Flashcards]', msg);
}

function playTick(kind = 'tap') {
    try {
        if (kind === 'good' && window.FX && typeof window.FX.playCorrect === 'function') {
            window.FX.playCorrect();
            return;
        }
        if (kind === 'again' && window.FX && typeof window.FX.playWrong === 'function') {
            window.FX.playWrong();
            return;
        }
        if (window.HeartbeatAudio && typeof window.HeartbeatAudio.playClick === 'function') {
            window.HeartbeatAudio.playClick();
        }
    } catch (_) {}
}

function renderMathIn(el) {
    if (!el) return;
    try {
        if (typeof window.renderLatexInElement === 'function') {
            window.renderLatexInElement(el);
            return;
        }
    } catch (_) {}
    if (typeof window.katex === 'undefined') return;
    try {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let n;
        while ((n = walker.nextNode())) {
            if (n.nodeValue && n.nodeValue.includes('$')) nodes.push(n);
        }
        for (const tn of nodes) {
            const txt = tn.nodeValue;
            const frag = document.createDocumentFragment();
            const re = /\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g;
            let last = 0, m;
            let changed = false;
            while ((m = re.exec(txt)) !== null) {
                if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
                const span = document.createElement('span');
                try {
                    span.innerHTML = window.katex.renderToString(m[1] || m[2], {
                        displayMode: Boolean(m[1]),
                        throwOnError: false,
                    });
                } catch (_) {
                    span.textContent = m[0];
                }
                frag.appendChild(span);
                last = m.index + m[0].length;
                changed = true;
            }
            if (changed) {
                if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
                tn.parentNode.replaceChild(frag, tn);
            }
        }
    } catch (_) {}
}

function formatClock(secs) {
    const s = Math.max(0, Math.floor(Number(secs) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
}

function notifyFlashcardsChanged() {
    try { document.dispatchEvent(new CustomEvent('jmax:flashcards-changed')); } catch (_) {}
    refreshNavBadges();
    try { if (window.VoidSchedule && typeof window.VoidSchedule.refreshBadge === 'function') window.VoidSchedule.refreshBadge(); } catch (_) {}
    try { if (typeof window.renderChaptersList === 'function' && document.getElementById('practice-chapters-view')?.classList.contains('active')) window.renderChaptersList(); } catch (_) {}
}

function getAllCards() {
    if (!Array.isArray(AppState.flashcards)) AppState.flashcards = [];
    return AppState.flashcards;
}

function getCurrentScope() {
    return {
        subject: normalizeSubject(AppState.currentSubject || 'physics'),
        chapter: String(AppState.currentChapter || '').trim(),
    };
}

function getChapterCards(subject, chapter) {
    const subj = normalizeSubject(subject);
    const chKey = normalizeChapterKey(chapter);
    return getAllCards().filter(c =>
        c && normalizeSubject(c.subject) === subj && normalizeChapterKey(c.chapter) === chKey
    );
}

// ── Refresh Global & Chapter Due Badges ──────────────────────────────────────

export function getTotalDueFlashcards(subject = null) {
    const nowMs = Date.now();
    const subj = subject ? normalizeSubject(subject) : null;
    let due = 0;
    let total = 0;
    for (const c of getAllCards()) {
        if (!c) continue;
        if (subj && normalizeSubject(c.subject) !== subj) continue;
        total++;
        const st = getCardDueState(c, nowMs);
        if (st.isDue) due++;
    }
    return { due, total };
}

export function refreshNavBadges() {
    const { due, total } = getTotalDueFlashcards();
    const navSub = document.getElementById('hb-nav-fc-sub');
    if (navSub) {
        navSub.textContent = due > 0 ? `${due} DUE` : (total > 0 ? `${total} CARDS` : 'DECKS');
    }
    const vaultBtn = document.getElementById('vault-fc-hub-btn');
    if (vaultBtn) {
        const b = vaultBtn.querySelector('.fc-vault-due-ct');
        if (b) b.textContent = due > 0 ? `${due} due` : String(total);
    }
    const { subject, chapter } = getCurrentScope();
    if (chapter) {
        const stats = computeChapterFlashcardStats(getAllCards(), subject, chapter);
        const segBadge = document.getElementById('fc-ch-seg-badge');
        if (segBadge) {
            segBadge.textContent = stats.due > 0 ? String(stats.due) : String(stats.total);
            segBadge.classList.toggle('is-due', stats.due > 0);
        }
    }
}

// ── Quick Gesture Action Sheet (Long-Press / Right-Click on any Card) ────────

function closeCardSheet() {
    const el = document.getElementById('fc-sheet-backdrop');
    if (el) el.hidden = true;
}

function openCardSheet(items) {
    let el = document.getElementById('fc-sheet-backdrop');
    if (!el) {
        el = document.createElement('div');
        el.id = 'fc-sheet-backdrop';
        el.className = 'fc-sheet-backdrop';
        el.hidden = true;
        el.addEventListener('click', (e) => {
            if (e.target === el) closeCardSheet();
        });
        document.body.appendChild(el);
    }
    el.innerHTML = `
        <div class="fc-sheet-card" role="menu">
            ${items.map((it, idx) => `
                <button type="button" class="fc-sheet-item ${it.danger ? 'is-danger' : ''}" data-sheet-idx="${idx}">
                    <span>${esc(it.label)}</span>
                    ${it.meta ? `<span style="font-size:12px;color:var(--fc-ink-muted);">${esc(it.meta)}</span>` : ''}
                </button>
            `).join('')}
        </div>
    `;
    el.querySelectorAll('[data-sheet-idx]').forEach(btn => {
        btn.onclick = () => {
            const idx = Number(btn.getAttribute('data-sheet-idx'));
            closeCardSheet();
            const item = items[idx];
            if (item && typeof item.onSelect === 'function') item.onSelect();
        };
    });
    el.hidden = false;
}

// ── 1. CHAPTER-NATIVE DECK SHELF (Clean Standing Cards, Zero Clutter) ────────

function ensureChapterDeckMounted() {
    const qView = document.getElementById('practice-question-list-view');
    if (!qView) return;

    const topRight = qView.querySelector('.qb-top-right');
    if (topRight && !document.getElementById('fc-ch-seg')) {
        const seg = document.createElement('div');
        seg.id = 'fc-ch-seg';
        seg.className = 'fc-ch-seg';
        seg.setAttribute('role', 'tablist');
        seg.setAttribute('aria-label', 'Chapter workspace mode');
        seg.innerHTML = `
            <button type="button" class="fc-ch-seg-btn is-active" data-fc-subtab="questions" role="tab" aria-selected="true">Questions</button>
            <button type="button" class="fc-ch-seg-btn" data-fc-subtab="flashcards" role="tab" aria-selected="false">
                Cards <span class="fc-ch-seg-badge" id="fc-ch-seg-badge">0</span>
            </button>
        `;
        seg.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-fc-subtab]');
            if (!btn) return;
            setChapterSubTab(btn.getAttribute('data-fc-subtab'));
        });
        topRight.prepend(seg);
    }

    const qbStage = qView.querySelector('.qb-stage');
    if (qbStage && !document.getElementById('chapter-flashcards-stage')) {
        const stage = document.createElement('div');
        stage.id = 'chapter-flashcards-stage';
        stage.className = 'fc-deck-stage';
        stage.hidden = true;
        qbStage.appendChild(stage);
    }
}

export function setChapterSubTab(tab) {
    ensureChapterDeckMounted();
    const next = tab === 'flashcards' ? 'flashcards' : 'questions';
    UI.chapterSubTab = next;

    const qView = document.getElementById('practice-question-list-view');
    const seg = document.getElementById('fc-ch-seg');
    if (seg) {
        seg.querySelectorAll('[data-fc-subtab]').forEach(b => {
            const active = b.getAttribute('data-fc-subtab') === next;
            b.classList.toggle('is-active', active);
            b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }

    const fcStage = document.getElementById('chapter-flashcards-stage');
    const kicker = document.getElementById('qb-subject-kicker');
    const titleEl = document.getElementById('question-list-title');
    const { subject, chapter } = getCurrentScope();

    if (qView) qView.setAttribute('data-fc-subtab', next);

    const capSubj = subject[0].toUpperCase() + subject.slice(1);
    if (next === 'flashcards') {
        if (fcStage) {
            fcStage.hidden = false;
            fcStage.setAttribute('data-fc-subject', subject);
        }
        if (kicker) kicker.textContent = `${capSubj} · Cards`;
        if (titleEl && chapter) {
            if (!titleEl.dataset.qbOrigTitle) titleEl.dataset.qbOrigTitle = titleEl.textContent;
            titleEl.textContent = chapter;
        }
        renderChapterDeck();
    } else {
        if (fcStage) fcStage.hidden = true;
        if (kicker) kicker.textContent = capSubj;
        if (titleEl && titleEl.dataset.qbOrigTitle) {
            titleEl.textContent = titleEl.dataset.qbOrigTitle;
            delete titleEl.dataset.qbOrigTitle;
        }
    }
}

export function onChapterOpen(chapter, opts = {}) {
    ensureChapterDeckMounted();
    UI.showSearch = false;
    UI.filterStatus = 'all';
    UI.filterType = 'all';
    UI.filterTag = '';
    UI.search = '';
    refreshNavBadges();
    setChapterSubTab(opts.openFlashcards ? 'flashcards' : 'questions');
}

export function renderChapterDeck() {
    ensureChapterDeckMounted();
    const container = document.getElementById('chapter-flashcards-stage');
    if (!container) return;

    const { subject, chapter } = getCurrentScope();
    container.setAttribute('data-fc-subject', subject);
    const cards = getChapterCards(subject, chapter);
    const nowMs = Date.now();
    const stats = computeChapterFlashcardStats(getAllCards(), subject, chapter, nowMs);
    refreshNavBadges();

    const tagSet = new Set();
    for (const c of cards) {
        if (c.subtopic) tagSet.add(`sub:${c.subtopic}`);
        for (const t of (c.tags || [])) tagSet.add(t);
    }
    const allTagOpts = Array.from(tagSet).sort();

    const q = UI.search.trim().toLowerCase();
    const filtered = cards.filter(c => {
        const st = getCardDueState(c, nowMs);
        if (UI.filterStatus === 'due' && !st.isDue) return false;
        if (UI.filterStatus === 'new' && !st.isNew) return false;
        if (UI.filterStatus === 'lapsed' && !st.isLapsed && !(c.lapses > 0)) return false;
        if (UI.filterType !== 'all' && c.type !== UI.filterType) return false;
        if (UI.filterTag) {
            if (UI.filterTag.startsWith('sub:')) {
                if (String(c.subtopic || '') !== UI.filterTag.slice(4)) return false;
            } else if (!(c.tags || []).includes(UI.filterTag)) {
                return false;
            }
        }
        if (q) {
            const hay = `${c.front || ''} ${c.back || ''} ${c.cloze || ''} ${c.trap || ''} ${c.subtopic || ''} ${(c.tags || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const fsrsDueOrNew = stats.due + Math.min(stats.newCount, UI.newCap);
    const summaryParts = [];
    if (stats.due > 0) summaryParts.push(`${stats.due} due`);
    summaryParts.push(`${stats.total} card${stats.total === 1 ? '' : 's'}`);
    if (stats.avgRecall != null) summaryParts.push(`${stats.avgRecall}% recall`);

    container.innerHTML = `
        <div class="fc-deck-bar">
            <div class="fc-deck-summary">
                <span class="fc-deck-dot" aria-hidden="true"></span>
                <span>${summaryParts.join(' · ')}</span>
            </div>
            <div class="fc-deck-actions">
                ${cards.length > 0 ? `
                    <button type="button" class="fc-btn fc-btn-primary" data-fc-act="study-fsrs" ${fsrsDueOrNew === 0 ? 'disabled' : ''}>
                        Study${fsrsDueOrNew > 0 ? ` (${fsrsDueOrNew})` : ''}
                    </button>
                    <button type="button" class="fc-btn" data-fc-act="study-cram">Shuffle all</button>
                ` : ''}
                <button type="button" class="fc-btn" data-fc-act="new-card">+ New</button>
                <button type="button" class="fc-btn" data-fc-act="open-import">Import</button>
                ${cards.length > 0 ? `
                    <button type="button" class="fc-btn fc-btn-ghost fc-btn-sm" data-fc-act="toggle-search" title="Search & filter">⌕</button>
                    <button type="button" class="fc-btn fc-btn-ghost fc-btn-sm" data-fc-act="open-export" title="Export deck">↑</button>
                ` : ''}
            </div>
        </div>

        ${UI.showSearch && cards.length > 0 ? `
            <div class="fc-search-row">
                <input type="text" class="fc-search-input" id="fc-deck-search" placeholder="Find a card…" value="${esc(UI.search)}" autocomplete="off" style="flex:1;min-width:160px;">
                <div class="fc-seg">
                    ${[['all', 'All'], ['due', 'Due'], ['new', 'New'], ['lapsed', 'Weak']].map(([s, lbl]) => `
                        <button type="button" class="fc-seg-btn ${UI.filterStatus === s ? 'is-active' : ''}" data-fc-fstatus="${s}">${lbl}</button>
                    `).join('')}
                </div>
                <select class="fc-select" id="fc-filter-type" aria-label="Filter by type">
                    <option value="all" ${UI.filterType === 'all' ? 'selected' : ''}>All types</option>
                    ${CARD_TYPES.map(t => `<option value="${t}" ${UI.filterType === t ? 'selected' : ''}>${TYPE_LABELS[t]}</option>`).join('')}
                </select>
                ${allTagOpts.length ? `
                    <select class="fc-select" id="fc-filter-tag" aria-label="Filter by tag">
                        <option value="">All topics</option>
                        ${allTagOpts.map(t => `<option value="${esc(t)}" ${UI.filterTag === t ? 'selected' : ''}>${esc(t.startsWith('sub:') ? t.slice(4) : '#' + t)}</option>`).join('')}
                    </select>
                ` : ''}
                ${filtered.length > 0 && (UI.filterStatus !== 'all' || UI.filterType !== 'all' || UI.filterTag || UI.search) ? `
                    <button type="button" class="fc-btn fc-btn-sm fc-btn-primary" data-fc-act="study-filtered">Study (${filtered.length})</button>
                ` : ''}
            </div>
        ` : ''}

        ${cards.length === 0 ? `
            <div class="fc-empty-chamber">
                <div class="fc-empty-card-ghost" aria-hidden="true">+</div>
                <h3 class="fc-empty-title">Start your deck</h3>
                <p class="fc-empty-sub">Import YAML, Markdown, JSON, or Anki CSV/TSV straight into ${esc(chapter || 'this chapter')}, or craft cards one by one.</p>
                <div class="fc-deck-actions">
                    <button type="button" class="fc-btn fc-btn-primary" data-fc-act="open-import">Import deck</button>
                    <button type="button" class="fc-btn" data-fc-act="open-ai">Generate with AI</button>
                    <button type="button" class="fc-btn" data-fc-act="new-card">Create card</button>
                </div>
            </div>
        ` : filtered.length === 0 ? `
            <div class="fc-empty-chamber">
                <p class="fc-empty-sub">No cards match your filter.</p>
                <button type="button" class="fc-btn" data-fc-act="clear-filters">Clear filter</button>
            </div>
        ` : `
            <div class="fc-cards-grid" id="fc-cards-grid">
                ${filtered.map(c => renderCardTile(c, nowMs)).join('')}
            </div>
        `}
    `;

    bindChapterDeckEvents(container, filtered, subject, chapter);
    renderMathIn(container);
    hydrateSmilesDiagrams(container);
}

function renderCardTile(card, nowMs) {
    const st = getCardDueState(card, nowMs);
    const statusCls = st.isDue ? 'is-due' : (st.isNew ? 'is-new' : ((card.stability || 0) >= 14 ? 'is-mastered' : ''));
    const previewFront = card.type === 'cloze'
        ? String(card.cloze || card.front || '').replace(/\{\{c\d+::([\s\S]+?)(?:::[\s\S]*?)?\}\}/g, '···')
        : (card.front || 'Untitled card');

    let tileDiagram = '';
    if (card.chem) {
        const firstMol = (Array.isArray(card.chem.frontMols) && card.chem.frontMols[0] && card.chem.frontMols[0].smiles)
            || (Array.isArray(card.chem.items) && card.chem.items[0] && card.chem.items[0].smiles)
            || '';
        if (firstMol) {
            tileDiagram = smilesPlaceholderHtml(firstMol, { compact: true });
        } else if (card.chem.frontCustom) {
            tileDiagram = `<div class="fc-tile-svg-wrap">${renderCustomChemSvg(card.chem.frontCustom)}</div>`;
        }
    }

    return `
        <article class="fc-card-tile ${statusCls}" data-fc-card-id="${esc(card.id)}" title="Tap to study · Hold to edit">
            <span class="fc-tile-pip" aria-hidden="true"></span>
            ${tileDiagram}
            <div class="fc-tile-front">${esc(previewFront)}</div>
            <span class="fc-tile-hint-whisper">Hold to edit</span>
        </article>
    `;
}

function bindChapterDeckEvents(container, filtered, subject, chapter) {
    // Gesture handling on standing cards: Tap = Study from card, Hold (~500ms) or Right-click = Edit/Delete sheet!
    let holdTimer = null;
    let holdFired = false;
    let holdTile = null;
    let downPos = null;

    const clearHold = () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (holdTile) { holdTile.classList.remove('is-pressing'); holdTile = null; }
    };

    const openTileMenu = (card) => {
        openCardSheet([
            { label: 'Edit card', onSelect: () => openEditor({ card, subject, chapter }) },
            { label: 'Study just this card', onSelect: () => openReviewStage([card], { title: chapter, subject, chapter }) },
            ...(card.sourceQuestionId ? [{
                label: 'Open linked problem',
                onSelect: () => jumpToSourceQuestion(card.sourceQuestionId),
            }] : []),
            { label: 'Delete card', danger: true, onSelect: () => deleteFlashcard(card.id) },
        ]);
    };

    container.onselectstart = (e) => {
        if (e.target && e.target.closest && e.target.closest('.fc-card-tile')) e.preventDefault();
    };

    container.onpointerdown = (e) => {
        const tile = e.target.closest('.fc-card-tile');
        if (!tile || e.button === 2 || e.pointerType === 'pen') return;
        holdFired = false;
        holdTile = tile;
        downPos = { x: e.clientX, y: e.clientY };
        tile.classList.add('is-pressing');
        const id = tile.getAttribute('data-fc-card-id');
        holdTimer = setTimeout(() => {
            holdFired = true;
            clearHold();
            try { window.getSelection && window.getSelection().removeAllRanges(); } catch (_) {}
            const card = getAllCards().find(c => String(c.id) === String(id));
            if (card) {
                playTick('tap');
                openTileMenu(card);
            }
        }, 480);
    };

    container.onpointermove = (e) => {
        if (!downPos || !holdTimer) return;
        if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 10) clearHold();
    };

    container.onpointerup = clearHold;
    container.onpointercancel = clearHold;

    container.oncontextmenu = (e) => {
        const tile = e.target.closest('.fc-card-tile');
        if (!tile) return;
        e.preventDefault();
        clearHold();
        const id = tile.getAttribute('data-fc-card-id');
        const card = getAllCards().find(c => String(c.id) === String(id));
        if (card) openTileMenu(card);
    };

    container.onclick = (e) => {
        const fBtn = e.target.closest('[data-fc-fstatus]');
        if (fBtn) {
            UI.filterStatus = fBtn.getAttribute('data-fc-fstatus');
            renderChapterDeck();
            return;
        }

        const actBtn = e.target.closest('[data-fc-act]');
        if (actBtn) {
            const act = actBtn.getAttribute('data-fc-act');
            if (act === 'study-fsrs') {
                const nowMs = Date.now();
                const q = buildStudyQueue(getAllCards(), {
                    mode: 'fsrs',
                    subject,
                    chapter,
                    newCap: UI.newCap,
                    nowMs,
                    cortexCtx: _getFlashcardCortexCtx(nowMs),
                    cnsLoad: _getCnsLoadSafe(subject),
                });
                if (!q.length) return toast('All caught up!');
                openReviewStage(q, { title: chapter, subject, chapter });
            } else if (act === 'study-cram') {
                const q = buildStudyQueue(getAllCards(), { mode: 'cram', subject, chapter });
                if (q.length) openReviewStage(q, { title: chapter, subject, chapter });
            } else if (act === 'study-filtered') {
                if (filtered.length) openReviewStage(filtered.slice(), { title: chapter, subject, chapter });
            } else if (act === 'new-card') {
                openEditor({ subject, chapter });
            } else if (act === 'open-import') {
                openImporter({ subject, chapter, initialTab: 'import' });
            } else if (act === 'open-ai') {
                openImporter({ subject, chapter, initialTab: 'ai' });
            } else if (act === 'open-export') {
                openImporter({ subject, chapter, initialTab: 'export' });
            } else if (act === 'toggle-search') {
                UI.showSearch = !UI.showSearch;
                renderChapterDeck();
                if (UI.showSearch) {
                    const inp = document.getElementById('fc-deck-search');
                    if (inp) inp.focus();
                }
            } else if (act === 'clear-filters') {
                UI.filterStatus = 'all';
                UI.filterType = 'all';
                UI.filterTag = '';
                UI.search = '';
                renderChapterDeck();
            }
            return;
        }

        const tile = e.target.closest('.fc-card-tile');
        if (tile) {
            if (holdFired) { holdFired = false; return; }
            const id = tile.getAttribute('data-fc-card-id');
            const idx = filtered.findIndex(c => String(c.id) === String(id));
            if (idx !== -1) {
                const ordered = [...filtered.slice(idx), ...filtered.slice(0, idx)];
                openReviewStage(ordered, { title: chapter, subject, chapter });
            }
        }
    };

    const typeSel = container.querySelector('#fc-filter-type');
    if (typeSel) typeSel.onchange = () => { UI.filterType = typeSel.value; renderChapterDeck(); };

    const tagSel = container.querySelector('#fc-filter-tag');
    if (tagSel) tagSel.onchange = () => { UI.filterTag = tagSel.value; renderChapterDeck(); };

    const searchEl = container.querySelector('#fc-deck-search');
    if (searchEl) {
        searchEl.oninput = () => {
            UI.search = searchEl.value;
            const pos = searchEl.selectionStart;
            renderChapterDeck();
            const nextInput = document.getElementById('fc-deck-search');
            if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(pos, pos); }
        };
    }
}

function jumpToSourceQuestion(qId) {
    if (!qId) return;
    if (typeof window.openPracticeDrawer === 'function') {
        window.openPracticeDrawer(qId);
    } else if (typeof window.startPracticeWithQuestion === 'function') {
        const q = (AppState.questionBank || []).find(x => String(x.id) === String(qId));
        if (q) window.startPracticeWithQuestion(q);
    }
}

async function deleteFlashcard(cardId) {
    const list = getAllCards();
    const idx = list.findIndex(c => String(c.id) === String(cardId));
    if (idx === -1) return;
    if (!confirm('Delete this card?')) return;
    const removed = list.splice(idx, 1)[0];
    if (removed && removed.imageId) {
        deleteFlashcardImage(removed.imageId).catch(() => {});
    }
    await saveAllAsync().catch(console.error);
    notifyFlashcardsChanged();
    if (UI.stage && !UI.stage.finished) {
        UI.stage.queue = UI.stage.queue.filter(c => String(c.id) !== String(cardId));
        if (UI.stage.index >= UI.stage.queue.length) {
            if (UI.stage.queue.length === 0) closeReviewStage();
            else { UI.stage.finished = true; renderStageRecap(); }
        } else {
            resetCardInteractionState();
            renderStage();
        }
    }
    if (UI.chapterSubTab === 'flashcards') renderChapterDeck();
    if (UI.hub) renderHubModal();
    toast('Card deleted.');
}

// ── 2. PHYSICAL STACKED DECK REVIEW STAGE (3D Flip · Swipe · Hold-to-Edit) ──

function ensureStageOverlay() {
    let el = document.getElementById('fc-stage-overlay');
    if (el) {
        if (!el.querySelector('#fc-stage-inner')) {
            const inner = document.createElement('div');
            inner.id = 'fc-stage-inner';
            inner.className = 'fc-stage-inner';
            el.prepend(inner);
        }
        return el;
    }
    el = document.createElement('div');
    el.id = 'fc-stage-overlay';
    el.className = 'fc-stage-overlay';
    el.hidden = true;
    const inner = document.createElement('div');
    inner.id = 'fc-stage-inner';
    inner.className = 'fc-stage-inner';
    el.appendChild(inner);
    document.body.appendChild(el);
    return el;
}

export function openReviewStage(queue, opts = {}) {
    const list = Array.isArray(queue) ? queue.filter(Boolean) : [];
    if (!list.length) {
        toast('No cards to study.');
        return;
    }

    const overlay = ensureStageOverlay();
    const firstSubj = normalizeSubject(opts.subject || list[0].subject || 'physics');
    overlay.setAttribute('data-fc-subject', firstSubj);
    overlay.hidden = false;

    if (UI.stage && UI.stage.timerHandle) clearInterval(UI.stage.timerHandle);

    UI.stage = {
        queue: list.slice(),
        index: 0,
        title: opts.title || list[0].chapter || 'Deck',
        revealed: false,
        hintLevel: 0,
        stepLevel: 0,
        clozeOpen: new Set(),
        occOpen: new Set(),
        occTargetIdx: 0,
        checkSelected: null,
        checkVerified: null,
        blitzMode: Boolean(opts.blitzMode),
        blitzLimit: 15,
        cardStartMs: Date.now(),
        sessionSecs: 0,
        requeueCounts: new Map(),
        results: { 1: 0, 2: 0, 3: 0, 4: 0, lapsedCards: [] },
        finished: false,
        timerHandle: null,
    };

    try { window.Heartbeat && typeof window.Heartbeat.touchActivity === 'function' && window.Heartbeat.touchActivity(); } catch (_) {}

    UI.stage.timerHandle = setInterval(() => {
        if (!UI.stage || UI.stage.finished || !UI.stage.blitzMode) return;
        const elapsed = Math.floor((Date.now() - UI.stage.cardStartMs) / 1000);
        const rem = Math.max(0, UI.stage.blitzLimit - elapsed);
        const bEl = document.getElementById('fc-stage-blitz-pill');
        if (bEl) bEl.textContent = `${rem}s`;
        if (rem === 0 && !UI.stage.revealed) flipCurrentCard(true);
    }, 250);

    document.addEventListener('keydown', onStageKeyDown);
    renderStage();
}

export function closeReviewStage() {
    closeCardSheet();
    const overlay = document.getElementById('fc-stage-overlay');
    if (overlay) overlay.hidden = true;
    if (UI.stage && UI.stage.timerHandle) clearInterval(UI.stage.timerHandle);
    UI.stage = null;
    document.removeEventListener('keydown', onStageKeyDown);
    if (UI.chapterSubTab === 'flashcards') renderChapterDeck();
    if (UI.hub) renderHubModal();
    refreshNavBadges();
}

function resetCardInteractionState() {
    const st = UI.stage;
    if (!st) return;
    const card = st.queue[st.index];
    st.revealed = false;
    st.hintLevel = 0;
    st.stepLevel = 0;
    st.clozeOpen = new Set();
    st.occOpen = new Set();
    st.occTargetIdx = (card && card.type === 'occlusion' && Array.isArray(card.masks) && card.masks.length)
        ? Math.floor(Math.random() * card.masks.length)
        : 0;
    st.checkSelected = (card && card.type === 'check' && Array.isArray(card.answer)) ? [] : null;
    st.checkVerified = null;
    st.cardStartMs = Date.now();
}

function flipCurrentCard(forceReveal = null) {
    const st = UI.stage;
    if (!st || st.finished) return;
    const card = st.queue[st.index];
    if (!card) return;

    const nextRevealed = forceReveal !== null ? Boolean(forceReveal) : !st.revealed;
    playTick('tap');
    st.revealed = nextRevealed;

    if (nextRevealed) {
        if (card.type === 'cloze') {
            const segs = parseClozeSegments(card.cloze || card.front || '');
            segs.forEach((s, idx) => { if (s.kind === 'cloze') st.clozeOpen.add(idx); });
        } else if (card.type === 'steps') {
            st.stepLevel = (card.steps || []).length;
        } else if (card.type === 'occlusion') {
            (card.masks || []).forEach(m => st.occOpen.add(m.id));
        }
    }

    // For basic cards, animate pure 3D flip in-place without re-creating DOM!
    const flipper = document.getElementById('fc-card-flipper');
    if (card.type === 'basic' && flipper) {
        flipper.classList.toggle('is-flipped', st.revealed);
        renderStageDock(card);
        return;
    }

    renderStage();
}

async function submitStageGrade(rating, swipeDir = null) {
    const st = UI.stage;
    if (!st || st.finished) return;
    const card = st.queue[st.index];
    if (!card) return;

    const dragEl = document.getElementById('fc-card-drag');
    const fxOff = document.documentElement.classList.contains('fx-effects-off')
        || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // Smooth physical flick-off-the-deck animation
    if (dragEl && !fxOff) {
        const dir = swipeDir || (rating === 1 ? 'left' : (rating === 2 ? 'down' : (rating === 4 ? 'up' : 'right')));
        const tx = dir === 'left' ? -420 : (dir === 'right' ? 420 : 0);
        const ty = dir === 'up' ? -420 : (dir === 'down' ? 420 : -24);
        const rot = dir === 'left' ? -18 : (dir === 'right' ? 18 : 0);
        dragEl.classList.remove('is-dragging');
        dragEl.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)`;
        dragEl.style.opacity = '0';
        await new Promise(r => setTimeout(r, 170));
    }

    const elapsedMs = Math.max(500, Date.now() - st.cardStartMs);
    const creditSecs = Math.min(180, Math.max(1, Math.round(elapsedMs / 1000)));
    st.sessionSecs += creditSecs;

    const subj = normalizeSubject(card.subject);
    studySecs[subj] = (Number(studySecs[subj]) || 0) + creditSecs;
    try { window.Heartbeat && typeof window.Heartbeat.touchActivity === 'function' && window.Heartbeat.touchActivity(); } catch (_) {}

    const nowMs = Date.now();
    const gradeRes = gradeFlashcard(card, rating, {
        responseMs: elapsedMs,
        ..._getLiveSchedulingOpts(nowMs, { withLoadMap: true }),
    });

    st.results[rating] = (st.results[rating] || 0) + 1;
    if (rating === 1) {
        if (!st.results.lapsedCards.some(c => c.id === card.id)) st.results.lapsedCards.push(card);
        // True intra-session relearning loop: re-insert missed card 3–4 slots
        // ahead (capped at 3 retries per card) so it's actively re-tested now.
        const rqMap = st.requeueCounts instanceof Map ? st.requeueCounts : (st.requeueCounts = new Map());
        const prevRetries = rqMap.get(card.id) || 0;
        const maxRetries = st.queue.length <= 2 ? 1 : 3;
        if (prevRetries < maxRetries) {
            const insertAt = Math.min(st.queue.length, st.index + 4);
            st.queue.splice(insertAt, 0, card);
            rqMap.set(card.id, prevRetries + 1);
        }
        if (gradeRes && gradeRes.leech && gradeRes.leech.isLeech) {
            toast(`Leech (${gradeRes.leech.lapses} lapses) — hold card to edit or simplify`);
        }
        playTick('again');
    } else {
        playTick('good');
    }

    saveAllAsync().catch(console.error);
    notifyFlashcardsChanged();

    st.index++;
    if (st.index >= st.queue.length) {
        st.finished = true;
        if (st.timerHandle) clearInterval(st.timerHandle);
        renderStageRecap();
    } else {
        resetCardInteractionState();
        renderStage();
    }
}

function renderStage() {
    const st = UI.stage;
    const overlay = document.getElementById('fc-stage-overlay');
    const inner = overlay && overlay.querySelector('#fc-stage-inner');
    if (!st || !overlay || !inner) return;
    const card = st.queue[st.index];
    if (!card) return;

    const subj = normalizeSubject(card.subject);
    overlay.setAttribute('data-fc-subject', subj);
    overlay.dataset.fcCardKey = `${card.id}:${st.index}`;

    const remaining = st.queue.length - st.index - 1;
    const pct = Math.round((st.index / Math.max(1, st.queue.length)) * 100);
    const usesTwoSidedFlip = card.type === 'basic';

    inner.innerHTML = `
        <header class="fc-stage-top">
            <div class="fc-stage-top-l">
                <button type="button" class="fc-round-btn" id="fc-stage-close" aria-label="Close deck">✕</button>
                <span class="fc-stage-chapter">${esc(card.chapter || st.title)}</span>
            </div>
            <div class="fc-stage-top-r">
                ${(() => { const lk = isLeech(card); return lk && lk.isLeech ? `<span class="fc-stage-counter" style="color:var(--fc-again);" title="${esc(lk.reason || 'Chronic leech')}">Leech · ${lk.lapses}L</span>` : ''; })()}
                ${st.blitzMode ? `<span class="fc-stage-counter" id="fc-stage-blitz-pill" style="color:var(--fc-hard);">${st.blitzLimit}s</span>` : ''}
                <span class="fc-stage-counter">${st.index + 1} / ${st.queue.length}</span>
            </div>
        </header>

        <div class="fc-stage-progress-track"><div class="fc-stage-progress-fill" style="width:${pct}%"></div></div>

        <main class="fc-stage-center" id="fc-stage-center">
            <div class="fc-deck-stack" id="fc-deck-stack">
                ${remaining >= 2 ? `<div class="fc-stack-ghost fc-stack-ghost-2" aria-hidden="true"></div>` : ''}
                ${remaining >= 1 ? `<div class="fc-stack-ghost fc-stack-ghost-1" aria-hidden="true"></div>` : ''}

                <div class="fc-card-drag" id="fc-card-drag">
                    <div class="fc-swipe-stamp" id="fc-swipe-stamp" aria-hidden="true"></div>
                    <div class="fc-card-flipper ${usesTwoSidedFlip && st.revealed ? 'is-flipped' : ''}" id="fc-card-flipper">
                        <article class="fc-card-face fc-card-face-front" id="fc-card-front">
                            <div class="fc-card-scroll ${card.type !== 'basic' ? 'is-dense' : ''}">
                                ${renderCardFrontHtml(card, st)}
                            </div>
                        </article>
                        ${usesTwoSidedFlip ? `
                            <article class="fc-card-face fc-card-face-back" id="fc-card-back">
                                <div class="fc-card-scroll">
                                    ${renderCardBackHtml(card)}
                                </div>
                            </article>
                        ` : ''}
                    </div>
                </div>
            </div>
        </main>

        <footer class="fc-stage-dock" id="fc-stage-dock"></footer>
    `;

    renderStageDock(card);
    bindStageInteractions(inner, card);
    const flipperEl = document.getElementById('fc-card-flipper');
    renderMathIn(flipperEl);
    hydrateSmilesDiagrams(flipperEl);
    if (card.type === 'occlusion') hydrateOcclusionImage(card);
    try { window.PencilInk && typeof window.PencilInk.sync === 'function' && window.PencilInk.sync(); } catch (_) {}
}

function renderStageDock(card) {
    const st = UI.stage;
    const dock = document.getElementById('fc-stage-dock');
    if (!st || !dock || !card) return;

    const nowMs = Date.now();
    const intervals = previewCardIntervals(card, nowMs, _getLiveSchedulingOpts(nowMs, { withLoadMap: false }));
    const hints = Array.isArray(card.hints) ? card.hints : [];
    const hasMoreHints = st.hintLevel < hints.length;

    if (!st.revealed) {
        dock.innerHTML = `
            <div class="fc-dock-inner">
                ${card.type === 'steps' && st.stepLevel < (card.steps || []).length ? `
                    <div style="display:flex;gap:8px;width:100%;justify-content:center;">
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-stage-next-step">Next step (${st.stepLevel + 1}/${(card.steps || []).length})</button>
                        <button type="button" class="fc-btn" id="fc-stage-reveal">Reveal all</button>
                    </div>
                ` : `
                    <div style="display:flex;gap:8px;align-items:center;">
                        ${hasMoreHints ? `<button type="button" class="fc-btn fc-btn-sm" id="fc-stage-hint">Hint</button>` : ''}
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-stage-reveal">Flip card</button>
                    </div>
                `}
                <div class="fc-whisper">Tap card to flip · Hold card for options</div>
            </div>
        `;
    } else {
        dock.innerHTML = `
            <div class="fc-dock-inner">
                <div class="fc-grade-grid">
                    <button type="button" class="fc-grade-btn" data-rating="1"><span class="fc-grade-lbl">Again</span><span class="fc-grade-int">${esc(intervals[1].text)}</span></button>
                    <button type="button" class="fc-grade-btn" data-rating="2"><span class="fc-grade-lbl">Hard</span><span class="fc-grade-int">${esc(intervals[2].text)}</span></button>
                    <button type="button" class="fc-grade-btn" data-rating="3"><span class="fc-grade-lbl">Good</span><span class="fc-grade-int">${esc(intervals[3].text)}</span></button>
                    <button type="button" class="fc-grade-btn" data-rating="4"><span class="fc-grade-lbl">Easy</span><span class="fc-grade-int">${esc(intervals[4].text)}</span></button>
                </div>
                <div class="fc-whisper">Swipe card or tap rating · Hold to edit</div>
            </div>
        `;
    }

    const revealBtn = dock.querySelector('#fc-stage-reveal');
    if (revealBtn) revealBtn.onclick = () => flipCurrentCard(true);

    const nextStepBtn = dock.querySelector('#fc-stage-next-step');
    if (nextStepBtn) nextStepBtn.onclick = () => {
        playTick('tap');
        st.stepLevel++;
        if (st.stepLevel >= (card.steps || []).length) st.revealed = true;
        renderStage();
    };

    const hintBtn = dock.querySelector('#fc-stage-hint');
    if (hintBtn) hintBtn.onclick = () => {
        playTick('tap');
        st.hintLevel++;
        renderStage();
    };

    dock.querySelectorAll('[data-rating]').forEach(b => {
        b.onclick = () => submitStageGrade(Number(b.getAttribute('data-rating')));
    });
}

function renderChemVisual(chem, side) {
    if (!chem || typeof chem !== 'object') return '';
    const parts = [];

    if (side === 'front') {
        if (Array.isArray(chem.items) && chem.items.length) {
            parts.push(`<div class="fc-chem-grid">${chem.items.map(it => `
                <div class="fc-chem-item">
                    <span class="fc-chem-lbl">${esc(it.label || '')}</span>
                    ${it.smiles ? smilesPlaceholderHtml(it.smiles, { compact: true }) : ''}
                    ${it.caption ? `<span class="fc-chem-cap">${esc(it.caption)}</span>` : ''}
                </div>
            `).join('')}</div>`);
        } else if (chem.kind === 'reaction') {
            const molsHtml = (Array.isArray(chem.frontMols) ? chem.frontMols : [])
                .map(m => (m && m.smiles ? smilesPlaceholderHtml(m.smiles, { compact: chem.frontMols.length > 1 }) : ''))
                .filter(Boolean).join('<span class="fc-rxn-plus">+</span>');
            if (molsHtml) parts.push(`<div class="fc-rxn-mols">${molsHtml}</div>`);
            const reagent = [chem.reagentAbove, chem.reagentBelow].filter(Boolean).join(' / ');
            if (reagent) {
                parts.push(`<div class="fc-rxn-arrow">${esc(reagent)} ${chem.equilibrium ? '⇌' : '→'} ?</div>`);
            }
        } else if (Array.isArray(chem.frontMols) && chem.frontMols.length) {
            parts.push(`<div class="fc-rxn-mols">${chem.frontMols.map(m =>
                m && m.smiles ? smilesPlaceholderHtml(m.smiles, { compact: chem.frontMols.length > 1, caption: m.label || m.caption || '' }) : ''
            ).join('')}</div>`);
        }
        if (chem.frontCustom) {
            const svg = renderCustomChemSvg(chem.frontCustom);
            if (svg) parts.push(`<div class="fc-chem-custom-wrap">${svg}</div>`);
        }
    } else {
        if (Array.isArray(chem.backMols) && chem.backMols.length) {
            parts.push(`<div class="fc-rxn-mols">${chem.backMols.map(m =>
                m && m.smiles ? smilesPlaceholderHtml(m.smiles, { compact: chem.backMols.length > 1, caption: m.label || m.caption || '' }) : ''
            ).join('')}</div>`);
        }
        if (chem.visual) {
            const svg = renderCustomChemSvg(chem.visual);
            if (svg) parts.push(`<div class="fc-chem-custom-wrap">${svg}</div>`);
        }
        if (chem.backCustom) {
            const svg = renderCustomChemSvg(chem.backCustom);
            if (svg) parts.push(`<div class="fc-chem-custom-wrap">${svg}</div>`);
        }
    }
    return parts.join('');
}

function renderCardFrontHtml(card, st) {
    const hints = Array.isArray(card.hints) ? card.hints : [];
    const hintsHtml = st.hintLevel > 0 ? hints.slice(0, st.hintLevel).map(h => `
        <div class="fc-hint-item">${esc(h)}</div>
    `).join('') : '';

    if (card.type === 'cloze') {
        const segs = parseClozeSegments(card.cloze || card.front || '');
        const rendered = segs.map((seg, idx) => {
            if (seg.kind === 'text') return esc(seg.text);
            const open = st.revealed || st.clozeOpen.has(idx);
            const hintTxt = seg.hint ? seg.hint : '···';
            return `<button type="button" class="fc-cloze-chip ${open ? 'is-open' : ''}" data-fc-cloze-idx="${idx}">${open ? esc(seg.answer) : esc(hintTxt)}</button>`;
        }).join('');
        const firstClosed = segs.findIndex((s, i) => s.kind === 'cloze' && !st.clozeOpen.has(i));
        return `
            <div class="fc-prose">${rendered}</div>
            ${!st.revealed && firstClosed !== -1 ? `
                <div class="fc-cloze-type-row">
                    <input type="text" class="fc-input fc-cloze-type-input" id="fc-cloze-input" placeholder="Type blank…" autocomplete="off">
                    <button type="button" class="fc-btn fc-btn-sm fc-btn-primary" id="fc-cloze-check-btn">Check</button>
                </div>
            ` : ''}
            ${hintsHtml}
            ${st.revealed && card.back ? `<div class="fc-hint-item">${esc(card.back)}</div>` : ''}
            ${st.revealed && card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : ''}
        `;
    }

    if (card.type === 'steps') {
        const steps = Array.isArray(card.steps) ? card.steps : [];
        return `
            <div class="fc-prose is-left">${esc(card.front || '')}</div>
            <div class="fc-steps-rail">
                ${steps.map((s, i) => {
                    const shown = st.revealed || i < st.stepLevel;
                    if (shown) {
                        return `
                            <div class="fc-step-node">
                                <span class="fc-step-num">${i + 1}</span>
                                <div style="flex:1;">
                                    ${s.label ? `<span class="fc-step-lbl">${esc(s.label)}</span>` : ''}
                                    <div style="font-size:14px;line-height:1.5;">${esc(s.content || '')}</div>
                                </div>
                            </div>
                        `;
                    }
                    return `
                        <button type="button" class="fc-step-node is-locked" data-fc-unlock-step="${i + 1}">
                            <span class="fc-step-num">${i + 1}</span>
                            <span>${esc(s.label || `Step ${i + 1}`)}</span>
                        </button>
                    `;
                }).join('')}
            </div>
            ${hintsHtml}
            ${st.revealed && card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : ''}
        `;
    }

    if (card.type === 'check') {
        const kind = card.checkKind || 'mcq';
        let interactiveHtml = '';
        if (kind === 'mcq') {
            const opts = Array.isArray(card.options) ? card.options : [];
            const isMulti = Array.isArray(card.answer);
            const expectedSet = new Set(isMulti ? card.answer.map(x => String(x).toUpperCase()) : [String(card.answer || 'A').toUpperCase()]);
            interactiveHtml = `
                <div class="fc-check-options">
                    ${opts.map((opt, idx) => {
                        const letter = String.fromCharCode(65 + idx);
                        const isSel = isMulti
                            ? (Array.isArray(st.checkSelected) && st.checkSelected.includes(letter))
                            : st.checkSelected === letter;
                        let cls = isSel ? 'is-selected' : '';
                        if (st.revealed || st.checkVerified) {
                            if (expectedSet.has(letter)) cls = 'is-correct';
                            else if (isSel) cls = 'is-wrong';
                        }
                        return `
                            <button type="button" class="fc-check-opt ${cls}" data-fc-mcq="${letter}">
                                <span class="fc-check-letter">${letter}</span>
                                <span>${esc(opt)}</span>
                            </button>
                        `;
                    }).join('')}
                </div>
                ${isMulti && !st.checkVerified ? `<button type="button" class="fc-btn fc-btn-primary fc-btn-sm" id="fc-check-submit" style="align-self:center;">Check</button>` : ''}
            `;
        } else if (kind === 'true_false') {
            const expBool = Boolean(card.answer);
            const tfCls = (val) => {
                if (st.revealed || st.checkVerified) {
                    if (val === expBool) return 'is-correct';
                    if (st.checkSelected === val) return 'is-wrong';
                }
                return st.checkSelected === val ? 'is-selected' : '';
            };
            interactiveHtml = `
                <div class="fc-check-options">
                    <button type="button" class="fc-check-opt ${tfCls(true)}" data-fc-tf="true"><span class="fc-check-letter">T</span><span>True</span></button>
                    <button type="button" class="fc-check-opt ${tfCls(false)}" data-fc-tf="false"><span class="fc-check-letter">F</span><span>False</span></button>
                </div>
            `;
        } else {
            interactiveHtml = `
                <div class="fc-cloze-type-row">
                    <input type="text" class="fc-input fc-cloze-type-input" id="fc-num-input" placeholder="Answer${card.unit ? ` (${card.unit})` : ''}…" value="${esc(st.checkSelected || '')}" autocomplete="off">
                    <button type="button" class="fc-btn fc-btn-primary fc-btn-sm" id="fc-check-submit">Check</button>
                </div>
            `;
        }

        const verdictHtml = st.checkVerified
            ? `<div class="fc-check-verdict ${st.checkVerified.correct ? 'is-ok' : 'is-bad'}">${st.checkVerified.correct ? 'Correct' : `Answer: ${esc(st.checkVerified.expected)}`}</div>`
            : '';

        return `
            <div class="fc-prose is-left">${esc(card.front || '')}</div>
            ${interactiveHtml}
            ${verdictHtml}
            ${hintsHtml}
            ${st.revealed && card.back ? `<div class="fc-hint-item">${esc(card.back)}</div>` : ''}
            ${st.revealed && card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : ''}
        `;
    }

    if (card.type === 'occlusion') {
        const masks = Array.isArray(card.masks) ? card.masks : [];
        const hideAllOne = card.occlusionMode === 'hide-all-one';
        return `
            <div class="fc-prose" style="font-size:14.5px;">${esc(card.front || 'Tap to reveal')}</div>
            <div class="fc-occ-frame" id="fc-occ-frame">
                <img class="fc-occ-img" id="fc-occ-img" alt="Occlusion diagram">
                <div class="fc-occ-layer">
                    ${masks.map((m, idx) => {
                        const isTarget = hideAllOne && idx === st.occTargetIdx;
                        const isOpen = st.revealed || st.occOpen.has(m.id);
                        return `
                            <button type="button"
                                class="fc-occ-mask ${isTarget ? 'is-target' : ''} ${isOpen ? 'is-revealed' : ''}"
                                data-fc-occ-mask="${esc(m.id)}"
                                style="left:${(m.x * 100).toFixed(2)}%;top:${(m.y * 100).toFixed(2)}%;width:${(m.w * 100).toFixed(2)}%;height:${(m.h * 100).toFixed(2)}%;">
                                ${isOpen ? '' : esc(m.label || `${idx + 1}`)}
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
            ${st.revealed && card.back ? `<div class="fc-hint-item">${esc(card.back)}</div>` : ''}
            ${st.revealed && card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : ''}
        `;
    }

    // Basic Q&A — clean standing card front
    if (card.richFrontHtml) {
        return `<div class="fc-rich-html">${card.richFrontHtml}</div>${hintsHtml}`;
    }
    return `
        <div class="fc-prose">${esc(card.front || '')}</div>
        ${renderChemVisual(card.chem, 'front')}
        ${hintsHtml}
    `;
}

function renderCardBackHtml(card) {
    if (card.richBackHtml) {
        return `
            <div class="fc-rich-html">${card.richBackHtml}</div>
            ${card.richMechHtml ? `<div class="fc-trap-box">${card.richMechHtml}</div>` : (card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : '')}
        `;
    }
    return `
        <div class="fc-back-sub-prompt">${esc((card.front || '').slice(0, 110))}${(card.front || '').length > 110 ? '…' : ''}</div>
        <div class="fc-prose">${esc(card.back || '')}</div>
        ${renderChemVisual(card.chem, 'back')}
        ${card.trap ? `<div class="fc-trap-box">${esc(card.trap)}</div>` : ''}
    `;
}

async function hydrateOcclusionImage(card) {
    const img = document.getElementById('fc-occ-img');
    if (!img || !card) return;
    if (card._inlineImageDataUrl) {
        img.src = card._inlineImageDataUrl;
        return;
    }
    if (card.imageId) {
        const dataUrl = await loadFlashcardImage(card.imageId);
        if (dataUrl && document.getElementById('fc-occ-img')) {
            document.getElementById('fc-occ-img').src = dataUrl;
        }
    }
}

function openStageCardGestureMenu(card) {
    const st = UI.stage;
    if (!st || !card) return;
    const hints = Array.isArray(card.hints) ? card.hints : [];
    const items = [
        { label: 'Edit card', onSelect: () => openEditor({ card, subject: card.subject, chapter: card.chapter, onSaved: () => renderStage() }) },
        ...(st.hintLevel < hints.length ? [{
            label: 'Show hint',
            meta: `${st.hintLevel + 1}/${hints.length}`,
            onSelect: () => { st.hintLevel++; renderStage(); },
        }] : []),
        {
            label: 'Clear Pencil ink',
            onSelect: () => { try { window.PencilInk && window.PencilInk.clear(); } catch (_) {} },
        },
        {
            label: st.blitzMode ? 'Turn off 15s Speed Blitz' : 'Turn on 15s Speed Blitz',
            onSelect: () => { st.blitzMode = !st.blitzMode; st.cardStartMs = Date.now(); renderStage(); },
        },
        ...(card.sourceQuestionId ? [{
            label: 'Open linked problem',
            onSelect: () => { const id = card.sourceQuestionId; closeReviewStage(); jumpToSourceQuestion(id); },
        }] : []),
        { label: 'Delete card', danger: true, onSelect: () => deleteFlashcard(card.id) },
    ];
    openCardSheet(items);
}

function bindStageInteractions(overlay, card) {
    const st = UI.stage;
    if (!st) return;

    const byId = (id) => overlay.querySelector('#' + id);
    const closeBtn = byId('fc-stage-close');
    if (closeBtn) closeBtn.onclick = closeReviewStage;

    // Cloze chip toggle
    overlay.querySelectorAll('[data-fc-cloze-idx]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            playTick('tap');
            const idx = Number(b.getAttribute('data-fc-cloze-idx'));
            if (st.clozeOpen.has(idx)) st.clozeOpen.delete(idx);
            else st.clozeOpen.add(idx);
            const allCloze = parseClozeSegments(card.cloze || card.front || '').filter(s => s.kind === 'cloze');
            if (st.clozeOpen.size >= allCloze.length) st.revealed = true;
            renderStage();
        };
    });

    const clozeCheckBtn = byId('fc-cloze-check-btn');
    const clozeInput = byId('fc-cloze-input');
    if (clozeCheckBtn && clozeInput) {
        const doCheck = () => {
            const segs = parseClozeSegments(card.cloze || card.front || '');
            const idx = segs.findIndex((s, i) => s.kind === 'cloze' && !st.clozeOpen.has(i));
            if (idx === -1) return;
            const ok = checkClozeInput(segs[idx].answer, clozeInput.value);
            if (ok) {
                playTick('good');
                st.clozeOpen.add(idx);
                const totalCloze = segs.filter(s => s.kind === 'cloze').length;
                if (st.clozeOpen.size >= totalCloze) st.revealed = true;
                renderStage();
            } else {
                playTick('again');
                clozeInput.style.borderColor = 'var(--fc-again)';
                toast('Not quite — try again or tap blank.');
            }
        };
        clozeCheckBtn.onclick = (e) => { e.stopPropagation(); doCheck(); };
        clozeInput.onclick = (e) => e.stopPropagation();
        clozeInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doCheck(); } };
    }

    // Steps individual unlock
    overlay.querySelectorAll('[data-fc-unlock-step]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            playTick('tap');
            st.stepLevel = Math.max(st.stepLevel, Number(b.getAttribute('data-fc-unlock-step')));
            if (st.stepLevel >= (card.steps || []).length) st.revealed = true;
            renderStage();
        };
    });

    // Quick-Check MCQ / TF / Numeric
    overlay.querySelectorAll('[data-fc-mcq]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            const letter = b.getAttribute('data-fc-mcq');
            if (Array.isArray(card.answer)) {
                const arr = Array.isArray(st.checkSelected) ? st.checkSelected.slice() : [];
                const i = arr.indexOf(letter);
                if (i === -1) arr.push(letter);
                else arr.splice(i, 1);
                st.checkSelected = arr;
                renderStage();
            } else {
                st.checkSelected = letter;
                st.checkVerified = checkQuickAnswer(card, letter);
                playTick(st.checkVerified.correct ? 'good' : 'again');
                st.revealed = true;
                renderStage();
            }
        };
    });

    overlay.querySelectorAll('[data-fc-tf]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            const val = b.getAttribute('data-fc-tf') === 'true';
            st.checkSelected = val;
            st.checkVerified = checkQuickAnswer(card, val);
            playTick(st.checkVerified.correct ? 'good' : 'again');
            st.revealed = true;
            renderStage();
        };
    });

    const checkSubmitBtn = byId('fc-check-submit');
    const numInput = byId('fc-num-input');
    if (checkSubmitBtn) {
        const doVerify = () => {
            const val = numInput ? numInput.value : st.checkSelected;
            st.checkSelected = val;
            st.checkVerified = checkQuickAnswer(card, val);
            playTick(st.checkVerified.correct ? 'good' : 'again');
            st.revealed = true;
            renderStage();
        };
        checkSubmitBtn.onclick = (e) => { e.stopPropagation(); doVerify(); };
        if (numInput) {
            numInput.onclick = (e) => e.stopPropagation();
            numInput.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doVerify(); } };
        }
    }

    // Occlusion mask tap
    overlay.querySelectorAll('[data-fc-occ-mask]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            playTick('tap');
            const mid = b.getAttribute('data-fc-occ-mask');
            if (st.occOpen.has(mid)) st.occOpen.delete(mid);
            else st.occOpen.add(mid);
            const masks = card.masks || [];
            if (card.occlusionMode === 'hide-all-one') {
                const target = masks[st.occTargetIdx];
                if (target && st.occOpen.has(target.id)) st.revealed = true;
            } else if (st.occOpen.size >= masks.length) {
                st.revealed = true;
            }
            renderStage();
        };
    });

    // Direct Card Gestures: Tap = Flip, Hold (~500ms) / Right-click = Gesture Menu, Drag (when revealed) = Physical Swipe-to-Grade!
    // Apple Pencil (`pointerType === 'pen'`) is ignored here so pencil-ink.js auto-draws cleanly!
    const dragEl = byId('fc-card-drag');
    const stampEl = byId('fc-swipe-stamp');
    if (dragEl) {
        let start = null;
        let moved = false;
        let holdTimer = null;
        let holdFired = false;

        const clearHold = () => {
            if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
            dragEl.classList.remove('is-holding');
        };

        dragEl.onselectstart = (e) => {
            if (e.target && e.target.closest && e.target.closest('input, textarea')) return;
            e.preventDefault();
        };

        dragEl.oncontextmenu = (e) => {
            e.preventDefault();
            clearHold();
            openStageCardGestureMenu(card);
        };

        dragEl.onpointerdown = (e) => {
            if (e.button === 2 || e.pointerType === 'pen') return;
            if (e.target.closest('button, input, textarea, select')) return;
            start = { x: e.clientX, y: e.clientY, t: Date.now() };
            moved = false;
            holdFired = false;
            dragEl.classList.add('is-holding');
            holdTimer = setTimeout(() => {
                holdFired = true;
                clearHold();
                try { window.getSelection && window.getSelection().removeAllRanges(); } catch (_) {}
                playTick('tap');
                openStageCardGestureMenu(card);
            }, 500);
        };

        dragEl.onpointermove = (e) => {
            if (!start) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) > 10) {
                moved = true;
                clearHold();
            }
            if (!moved || !st.revealed) return;
            dragEl.classList.add('is-dragging');
            dragEl.style.transform = `translate3d(${dx * 0.72}px, ${dy * 0.55}px, 0) rotate(${(dx * 0.045).toFixed(2)}deg)`;
            if (stampEl) {
                let dir = null;
                if (dx < -68 && Math.abs(dx) > Math.abs(dy)) dir = { cls: 'is-again', txt: 'Again' };
                else if (dx > 68 && Math.abs(dx) > Math.abs(dy)) dir = { cls: 'is-good', txt: 'Good' };
                else if (dy < -68 && Math.abs(dy) > Math.abs(dx)) dir = { cls: 'is-easy', txt: 'Easy' };
                else if (dy > 68 && Math.abs(dy) > Math.abs(dx)) dir = { cls: 'is-hard', txt: 'Hard' };
                stampEl.className = `fc-swipe-stamp ${dir ? `is-visible ${dir.cls}` : ''}`;
                stampEl.textContent = dir ? dir.txt : '';
            }
        };

        const finishPointer = (e) => {
            if (!start) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            start = null;
            clearHold();
            dragEl.classList.remove('is-dragging');
            if (stampEl) stampEl.className = 'fc-swipe-stamp';

            if (holdFired) {
                dragEl.style.transform = '';
                return;
            }

            if (moved && st.revealed) {
                if (dx < -85 && Math.abs(dx) > Math.abs(dy)) { submitStageGrade(1, 'left'); return; }
                if (dx > 85 && Math.abs(dx) > Math.abs(dy)) { submitStageGrade(3, 'right'); return; }
                if (dy < -85 && Math.abs(dy) > Math.abs(dx)) { submitStageGrade(4, 'up'); return; }
                if (dy > 85 && Math.abs(dy) > Math.abs(dx)) { submitStageGrade(2, 'down'); return; }
                dragEl.style.transform = '';
                return;
            }

            dragEl.style.transform = '';
            // Clean Tap on the card flips it (for Basic, or reveals remaining for other types)
            if (!moved) {
                if (card.type === 'basic') {
                    flipCurrentCard();
                } else if (!st.revealed) {
                    if (card.type === 'steps' && st.stepLevel < (card.steps || []).length) {
                        playTick('tap');
                        st.stepLevel++;
                        if (st.stepLevel >= (card.steps || []).length) st.revealed = true;
                        renderStage();
                    } else if (card.type !== 'check' && card.type !== 'occlusion') {
                        flipCurrentCard(true);
                    }
                }
            }
        };

        dragEl.onpointerup = finishPointer;
        dragEl.onpointercancel = () => {
            start = null;
            clearHold();
            dragEl.classList.remove('is-dragging');
            dragEl.style.transform = '';
            if (stampEl) stampEl.className = 'fc-swipe-stamp';
        };
    }
}

function renderStageRecap() {
    const st = UI.stage;
    const overlay = document.getElementById('fc-stage-overlay');
    const inner = overlay && overlay.querySelector('#fc-stage-inner');
    if (!st || !overlay || !inner) return;
    overlay.dataset.fcCardKey = 'recap';
    try { window.PencilInk && typeof window.PencilInk.sync === 'function' && window.PencilInk.sync(); } catch (_) {}
    const total = st.results[1] + st.results[2] + st.results[3] + st.results[4];
    const passed = st.results[2] + st.results[3] + st.results[4];
    const pct = total > 0 ? Math.round((passed / total) * 100) : 100;

    inner.innerHTML = `
        <main class="fc-stage-center">
            <div class="fc-modal-card" style="max-width:360px;text-align:center;">
                <div class="fc-modal-body" style="padding:32px 24px;align-items:center;">
                    <div class="fc-modal-kicker">${esc(st.title)}</div>
                    <h3 class="fc-empty-title" style="font-size:30px;">Deck complete</h3>
                    <div style="font-size:14px;color:var(--fc-ink-soft);font-variant-numeric:tabular-nums;">
                        ${total} cards · ${pct}% recall · ${formatClock(st.sessionSecs)}
                    </div>
                    <div class="fc-diff-summary" style="justify-content:center;width:100%;">
                        <span style="color:var(--fc-again)">Again ${st.results[1]}</span>
                        <span style="color:var(--fc-hard)">Hard ${st.results[2]}</span>
                        <span style="color:var(--fc-good)">Good ${st.results[3]}</span>
                        <span style="color:var(--fc-easy)">Easy ${st.results[4]}</span>
                    </div>
                    <div class="fc-deck-actions" style="justify-content:center;margin-top:8px;">
                        ${st.results.lapsedCards.length > 0 ? `
                            <button type="button" class="fc-btn" id="fc-recap-retry">Retry ${st.results.lapsedCards.length} missed</button>
                        ` : ''}
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-recap-done">Done</button>
                    </div>
                </div>
            </div>
        </main>
    `;
    const retryBtn = overlay.querySelector('#fc-recap-retry');
    if (retryBtn) {
        retryBtn.onclick = () => openReviewStage(st.results.lapsedCards.slice(), { title: st.title });
    }
    const doneBtn = overlay.querySelector('#fc-recap-done');
    if (doneBtn) doneBtn.onclick = closeReviewStage;
}

function onStageKeyDown(e) {
    const st = UI.stage;
    if (!st) return;
    if (UI.editor || UI.importer) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') {
        e.preventDefault();
        closeReviewStage();
        return;
    }
    if (typing || st.finished) return;

    const card = st.queue[st.index];
    if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        if (!st.revealed) {
            if (card && card.type === 'steps' && st.stepLevel < (card.steps || []).length) {
                playTick('tap');
                st.stepLevel++;
                if (st.stepLevel >= (card.steps || []).length) st.revealed = true;
                renderStage();
            } else {
                flipCurrentCard(true);
            }
        } else if (card && card.type === 'basic') {
            flipCurrentCard(false);
        }
    } else if (st.revealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        submitStageGrade(Number(e.key));
    } else if (e.key.toLowerCase() === 'h' && !st.revealed) {
        const hints = Array.isArray(card && card.hints) ? card.hints : [];
        if (st.hintLevel < hints.length) {
            e.preventDefault();
            st.hintLevel++;
            renderStage();
        }
    } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        try { window.PencilInk && window.PencilInk.clear(); } catch (_) {}
    } else if (e.key.toLowerCase() === 'e' && card) {
        e.preventDefault();
        openEditor({ card, subject: card.subject, chapter: card.chapter, onSaved: () => renderStage() });
    }
}

// ── 3. FORM-FIRST VISUAL EDITOR + INTERACTIVE IMAGE OCCLUSION CANVAS ─────────

function ensureModalBackdrop(id) {
    let el = document.getElementById(id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    el.className = 'fc-modal-backdrop';
    el.hidden = true;
    el.addEventListener('click', (e) => {
        if (e.target === el) {
            el.hidden = true;
            if (id === 'fc-editor-modal') UI.editor = null;
            if (id === 'fc-importer-modal') UI.importer = null;
            if (id === 'fc-hub-modal') UI.hub = null;
        }
    });
    document.body.appendChild(el);
    return el;
}

export async function openEditor({ card = null, subject, chapter, prefill = null, onSaved = null } = {}) {
    const subj = normalizeSubject(subject || (card && card.subject) || AppState.currentSubject || 'physics');
    const ch = String(chapter || (card && card.chapter) || AppState.currentChapter || '').trim();
    const src = card || prefill || {};

    let occImageData = src._inlineImageDataUrl || null;
    if (!occImageData && src.imageId) {
        occImageData = await loadFlashcardImage(src.imageId);
    }

    UI.editor = {
        isEdit: Boolean(card),
        existingId: card ? card.id : null,
        subject: subj,
        chapter: ch,
        type: CARD_TYPES.includes(src.type) ? src.type : 'basic',
        front: src.front || '',
        back: src.back || '',
        cloze: src.cloze || '',
        steps: Array.isArray(src.steps) && src.steps.length
            ? src.steps.map(s => ({ label: s.label || '', content: s.content || '' }))
            : [{ label: 'Step 1', content: '' }, { label: 'Step 2', content: '' }],
        checkKind: src.checkKind || 'mcq',
        options: Array.isArray(src.options) && src.options.length ? src.options.slice() : ['', '', '', ''],
        answer: src.answer !== undefined ? src.answer : 'A',
        tolerance: src.tolerance ?? 0.01,
        unit: src.unit || '',
        hintsText: Array.isArray(src.hints) ? src.hints.join('\n') : '',
        trap: src.trap || '',
        subtopic: src.subtopic || '',
        tagsText: Array.isArray(src.tags) ? src.tags.join(', ') : '',
        sourceQuestionId: src.sourceQuestionId || null,
        occlusionMode: src.occlusionMode || 'all-tap',
        imageId: src.imageId || null,
        imageDataUrl: occImageData,
        masks: Array.isArray(src.masks) ? src.masks.map(m => ({ ...m })) : [],
        onSaved,
    };

    const modal = ensureModalBackdrop('fc-editor-modal');
    modal.setAttribute('data-fc-subject', subj);
    modal.hidden = false;
    renderEditorModal();
}

function renderEditorModal() {
    const ed = UI.editor;
    const modal = document.getElementById('fc-editor-modal');
    if (!ed || !modal) return;

    const studyTagChips = (Array.isArray(AppState.studyTags) ? AppState.studyTags : [])
        .map(t => t && t.name).filter(Boolean).slice(0, 10);

    modal.innerHTML = `
        <div class="fc-modal-card" role="dialog" aria-modal="true" aria-label="Flashcard Editor">
            <header class="fc-modal-head">
                <div>
                    <div class="fc-modal-kicker">${esc(ed.chapter || 'Chapter')}</div>
                    <h3 class="fc-modal-title">${ed.isEdit ? 'Edit card' : 'New card'}</h3>
                </div>
                <button type="button" class="fc-round-btn" id="fc-ed-close" aria-label="Close">✕</button>
            </header>
            <div class="fc-modal-body">
                <div class="fc-seg" role="tablist" aria-label="Card Type" style="align-self:flex-start;">
                    ${CARD_TYPES.map(t => `
                        <button type="button" class="fc-seg-btn ${ed.type === t ? 'is-active' : ''}" data-ed-type="${t}">${TYPE_LABELS[t]}</button>
                    `).join('')}
                </div>

                ${renderEditorTypeFields(ed)}

                <div class="fc-grid-2">
                    <div class="fc-field">
                        <label class="fc-field-lbl">Hints (1 per line)</label>
                        <textarea class="fc-textarea" id="fc-ed-hints" rows="2" placeholder="Optional hint…">${esc(ed.hintsText)}</textarea>
                    </div>
                    <div class="fc-field">
                        <label class="fc-field-lbl">Trap or mnemonic</label>
                        <textarea class="fc-textarea" id="fc-ed-trap" rows="2" placeholder="Common sign slip or edge case…">${esc(ed.trap)}</textarea>
                    </div>
                </div>

                <div class="fc-grid-2">
                    <div class="fc-field">
                        <label class="fc-field-lbl">Topic (optional)</label>
                        <input type="text" class="fc-input" id="fc-ed-subtopic" value="${esc(ed.subtopic)}" placeholder="e.g. Rolling Motion">
                    </div>
                    <div class="fc-field">
                        <label class="fc-field-lbl">Tags (optional, hidden on card face)</label>
                        <input type="text" class="fc-input" id="fc-ed-tags" value="${esc(ed.tagsText)}" placeholder="formula, trap">
                    </div>
                </div>

                ${studyTagChips.length ? `
                    <div class="fc-tile-tags">
                        ${studyTagChips.map(t => `<button type="button" class="fc-btn fc-btn-sm" data-ed-addtag="${esc(t)}">+ #${esc(t)}</button>`).join('')}
                    </div>
                ` : ''}

                <div class="fc-field">
                    <span class="fc-field-lbl">Preview</span>
                    <div class="fc-preview-pane" id="fc-ed-preview"></div>
                </div>
            </div>
            <footer class="fc-modal-foot">
                <span class="fc-modal-kicker">Supports $LaTeX$ math</span>
                <div class="fc-deck-actions">
                    <button type="button" class="fc-btn" id="fc-ed-cancel">Cancel</button>
                    <button type="button" class="fc-btn fc-btn-primary" id="fc-ed-save">${ed.isEdit ? 'Save' : 'Add card'}</button>
                </div>
            </footer>
        </div>
    `;

    bindEditorEvents(modal);
    updateEditorPreview();
}

function renderEditorTypeFields(ed) {
    if (ed.type === 'cloze') {
        return `
            <div class="fc-field">
                <label class="fc-field-lbl">Cloze text — wrap blanks in {{c1::answer}} or {{c1::answer::hint}}</label>
                <textarea class="fc-textarea" id="fc-ed-cloze" rows="4" placeholder="For adiabatic process, $PV^{{c1::\\gamma::exponent}} = \\text{const}$">${esc(ed.cloze)}</textarea>
                <div><button type="button" class="fc-btn fc-btn-sm" id="fc-ed-wrap-cloze">Wrap selection as blank</button></div>
            </div>
            <div class="fc-field">
                <label class="fc-field-lbl">Extra note (optional)</label>
                <textarea class="fc-textarea" id="fc-ed-back" rows="2">${esc(ed.back)}</textarea>
            </div>
        `;
    }

    if (ed.type === 'steps') {
        return `
            <div class="fc-field">
                <label class="fc-field-lbl">Prompt</label>
                <textarea class="fc-textarea" id="fc-ed-front" rows="2" placeholder="Derive or trace mechanism…">${esc(ed.front)}</textarea>
            </div>
            <div class="fc-field">
                <label class="fc-field-lbl">Steps</label>
                <div id="fc-ed-steps-list" style="display:flex;flex-direction:column;gap:8px;">
                    ${ed.steps.map((s, idx) => `
                        <div style="display:flex;gap:8px;align-items:flex-start;">
                            <input type="text" class="fc-input" style="width:140px;" data-step-lbl="${idx}" value="${esc(s.label)}" placeholder="Step ${idx + 1}">
                            <textarea class="fc-textarea" rows="2" data-step-body="${idx}" placeholder="Step content…">${esc(s.content)}</textarea>
                            <button type="button" class="fc-btn fc-btn-sm fc-btn-danger" data-step-del="${idx}">✕</button>
                        </div>
                    `).join('')}
                </div>
                <button type="button" class="fc-btn fc-btn-sm" id="fc-ed-add-step" style="align-self:flex-start;">+ Add step</button>
            </div>
        `;
    }

    if (ed.type === 'check') {
        return `
            <div class="fc-seg" style="align-self:flex-start;">
                ${[['mcq', 'MCQ'], ['true_false', 'True / False'], ['numeric', 'Numeric']].map(([k, lbl]) => `
                    <button type="button" class="fc-seg-btn ${ed.checkKind === k ? 'is-active' : ''}" data-ed-ckind="${k}">${lbl}</button>
                `).join('')}
            </div>
            <div class="fc-field">
                <label class="fc-field-lbl">Question</label>
                <textarea class="fc-textarea" id="fc-ed-front" rows="3">${esc(ed.front)}</textarea>
            </div>
            ${ed.checkKind === 'mcq' ? `
                <div class="fc-grid-2">
                    ${ed.options.map((o, i) => {
                        const letter = String.fromCharCode(65 + i);
                        return `
                            <div class="fc-field">
                                <label class="fc-field-lbl">Option ${letter}</label>
                                <input type="text" class="fc-input" data-ed-opt="${i}" value="${esc(o)}">
                            </div>
                        `;
                    }).join('')}
                </div>
                <div class="fc-field">
                    <label class="fc-field-lbl">Answer (e.g. B or A, C)</label>
                    <input type="text" class="fc-input" id="fc-ed-ans" value="${esc(Array.isArray(ed.answer) ? ed.answer.join(', ') : String(ed.answer || 'A'))}">
                </div>
            ` : ed.checkKind === 'true_false' ? `
                <div class="fc-seg" style="align-self:flex-start;">
                    <button type="button" class="fc-seg-btn ${ed.answer === true || ed.answer === 'true' ? 'is-active' : ''}" data-ed-tfval="true">True</button>
                    <button type="button" class="fc-seg-btn ${ed.answer === false || ed.answer === 'false' ? 'is-active' : ''}" data-ed-tfval="false">False</button>
                </div>
            ` : `
                <div class="fc-grid-2">
                    <div class="fc-field">
                        <label class="fc-field-lbl">Exact answer</label>
                        <input type="text" class="fc-input" id="fc-ed-ans" value="${esc(String(ed.answer ?? ''))}" placeholder="e.g. 20">
                    </div>
                    <div class="fc-field">
                        <label class="fc-field-lbl">Unit / Tolerance</label>
                        <div style="display:flex;gap:8px;">
                            <input type="text" class="fc-input" id="fc-ed-unit" value="${esc(ed.unit)}" placeholder="Unit">
                            <input type="number" step="0.001" class="fc-input" id="fc-ed-tol" style="width:100px;" value="${esc(ed.tolerance)}">
                        </div>
                    </div>
                </div>
            `}
            <div class="fc-field">
                <label class="fc-field-lbl">Explanation (optional)</label>
                <textarea class="fc-textarea" id="fc-ed-back" rows="2">${esc(ed.back)}</textarea>
            </div>
        `;
    }

    if (ed.type === 'occlusion') {
        return `
            <div class="fc-grid-2">
                <div class="fc-field">
                    <label class="fc-field-lbl">Prompt</label>
                    <input type="text" class="fc-input" id="fc-ed-front" value="${esc(ed.front || 'Tap to reveal')}">
                </div>
                <div class="fc-field">
                    <label class="fc-field-lbl">Mode</label>
                    <div class="fc-seg">
                        <button type="button" class="fc-seg-btn ${ed.occlusionMode === 'all-tap' ? 'is-active' : ''}" data-ed-occmode="all-tap">Tap each</button>
                        <button type="button" class="fc-seg-btn ${ed.occlusionMode === 'hide-all-one' ? 'is-active' : ''}" data-ed-occmode="hide-all-one">Guess one</button>
                    </div>
                </div>
            </div>
            <div class="fc-field">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <span class="fc-field-lbl">Drag on image to draw masks (${ed.masks.length})</span>
                    <div style="display:flex;gap:6px;">
                        <input type="file" id="fc-occ-file" accept="image/*" hidden>
                        <button type="button" class="fc-btn fc-btn-sm" id="fc-occ-upload-btn">Upload image</button>
                        ${ed.masks.length ? `<button type="button" class="fc-btn fc-btn-sm fc-btn-danger" id="fc-occ-clear-masks">Clear masks</button>` : ''}
                    </div>
                </div>
                <div class="fc-occ-editor-wrap" id="fc-occ-editor-wrap">
                    ${ed.imageDataUrl ? `
                        <div class="fc-occ-canvas-stage" id="fc-occ-canvas-stage">
                            <img src="${ed.imageDataUrl}" alt="Diagram" draggable="false">
                            ${ed.masks.map((m, idx) => `
                                <div class="fc-occ-box-edit" data-mask-idx="${idx}"
                                    style="left:${(m.x * 100).toFixed(2)}%;top:${(m.y * 100).toFixed(2)}%;width:${(m.w * 100).toFixed(2)}%;height:${(m.h * 100).toFixed(2)}%;">
                                    <span>${esc(m.label || `${idx + 1}`)}</span>
                                    <button type="button" class="fc-occ-box-del" data-mask-del="${idx}">×</button>
                                    <span class="fc-occ-box-resize" data-mask-resize="${idx}"></span>
                                </div>
                            `).join('')}
                        </div>
                    ` : `
                        <div style="padding:28px;text-align:center;font-size:13px;color:var(--fc-ink-muted);">
                            Upload an image or paste a screenshot (Ctrl+V / Cmd+V)
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    return `
        <div class="fc-grid-2">
            <div class="fc-field">
                <label class="fc-field-lbl">Front</label>
                <textarea class="fc-textarea" id="fc-ed-front" rows="5" placeholder="Question or prompt…">${esc(ed.front)}</textarea>
            </div>
            <div class="fc-field">
                <label class="fc-field-lbl">Back</label>
                <textarea class="fc-textarea" id="fc-ed-back" rows="5" placeholder="Answer or formula…">${esc(ed.back)}</textarea>
            </div>
        </div>
    `;
}

function syncEditorFromDom(modal) {
    const ed = UI.editor;
    if (!ed || !modal) return;
    const val = (id) => {
        const el = modal.querySelector('#' + id);
        return el ? el.value : null;
    };
    if (val('fc-ed-front') !== null) ed.front = val('fc-ed-front');
    if (val('fc-ed-back') !== null) ed.back = val('fc-ed-back');
    if (val('fc-ed-cloze') !== null) ed.cloze = val('fc-ed-cloze');
    if (val('fc-ed-hints') !== null) ed.hintsText = val('fc-ed-hints');
    if (val('fc-ed-trap') !== null) ed.trap = val('fc-ed-trap');
    if (val('fc-ed-subtopic') !== null) ed.subtopic = val('fc-ed-subtopic');
    if (val('fc-ed-tags') !== null) ed.tagsText = val('fc-ed-tags');
    if (val('fc-ed-unit') !== null) ed.unit = val('fc-ed-unit');
    if (val('fc-ed-tol') !== null) ed.tolerance = Number(val('fc-ed-tol')) || 0.01;
    if (val('fc-ed-ans') !== null) {
        const raw = val('fc-ed-ans').trim();
        if (ed.type === 'check' && ed.checkKind === 'mcq' && raw.includes(',')) {
            ed.answer = raw.split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
        } else {
            ed.answer = raw;
        }
    }
    modal.querySelectorAll('[data-step-lbl]').forEach(el => {
        const i = Number(el.getAttribute('data-step-lbl'));
        if (ed.steps[i]) ed.steps[i].label = el.value;
    });
    modal.querySelectorAll('[data-step-body]').forEach(el => {
        const i = Number(el.getAttribute('data-step-body'));
        if (ed.steps[i]) ed.steps[i].content = el.value;
    });
    modal.querySelectorAll('[data-ed-opt]').forEach(el => {
        const i = Number(el.getAttribute('data-ed-opt'));
        ed.options[i] = el.value;
    });
}

function updateEditorPreview() {
    const ed = UI.editor;
    const pane = document.getElementById('fc-ed-preview');
    if (!ed || !pane) return;
    if (ed.type === 'cloze') {
        const segs = parseClozeSegments(ed.cloze || '');
        pane.innerHTML = segs.map(s =>
            s.kind === 'text' ? esc(s.text) : `<span class="fc-cloze-chip is-open">${esc(s.answer)}</span>`
        ).join('') || '<span style="color:var(--fc-ink-muted)">Live preview…</span>';
    } else if (ed.type === 'steps') {
        pane.innerHTML = `<div style="margin-bottom:8px;"><strong>${esc(ed.front || 'Prompt')}</strong></div>`
            + ed.steps.filter(s => s.content).map((s, i) => `<div><strong>${i + 1}.</strong> ${esc(s.content)}</div>`).join('');
    } else {
        pane.innerHTML = `
            <div>${esc(ed.front || 'Front preview…')}</div>
            ${ed.back ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);color:var(--fc-ink-soft);">${esc(ed.back)}</div>` : ''}
        `;
    }
    renderMathIn(pane);
}

function bindEditorEvents(modal) {
    const ed = UI.editor;
    if (!ed) return;
    const close = () => { modal.hidden = true; UI.editor = null; };
    modal.querySelector('#fc-ed-close').onclick = close;
    modal.querySelector('#fc-ed-cancel').onclick = close;

    modal.oninput = () => {
        syncEditorFromDom(modal);
        updateEditorPreview();
    };

    modal.querySelectorAll('[data-ed-type]').forEach(b => {
        b.onclick = () => { syncEditorFromDom(modal); ed.type = b.getAttribute('data-ed-type'); renderEditorModal(); };
    });

    modal.querySelectorAll('[data-ed-ckind]').forEach(b => {
        b.onclick = () => {
            syncEditorFromDom(modal);
            ed.checkKind = b.getAttribute('data-ed-ckind');
            if (ed.checkKind === 'true_false') ed.answer = true;
            else if (ed.checkKind === 'mcq') ed.answer = 'A';
            else ed.answer = '';
            renderEditorModal();
        };
    });

    modal.querySelectorAll('[data-ed-tfval]').forEach(b => {
        b.onclick = () => { syncEditorFromDom(modal); ed.answer = b.getAttribute('data-ed-tfval') === 'true'; renderEditorModal(); };
    });

    modal.querySelectorAll('[data-ed-occmode]').forEach(b => {
        b.onclick = () => { syncEditorFromDom(modal); ed.occlusionMode = b.getAttribute('data-ed-occmode'); renderEditorModal(); };
    });

    const wrapCloze = modal.querySelector('#fc-ed-wrap-cloze');
    if (wrapCloze) {
        wrapCloze.onclick = () => {
            const ta = modal.querySelector('#fc-ed-cloze');
            if (!ta) return;
            const s = ta.selectionStart, e = ta.selectionEnd;
            const existingCount = (ta.value.match(/\{\{c\d+::/g) || []).length;
            const selected = ta.value.slice(s, e) || 'answer';
            const snippet = `{{c${existingCount + 1}::${selected}}}`;
            ta.value = ta.value.slice(0, s) + snippet + ta.value.slice(e);
            syncEditorFromDom(modal);
            updateEditorPreview();
            ta.focus();
        };
    }

    const addStep = modal.querySelector('#fc-ed-add-step');
    if (addStep) {
        addStep.onclick = () => { syncEditorFromDom(modal); ed.steps.push({ label: `Step ${ed.steps.length + 1}`, content: '' }); renderEditorModal(); };
    }

    modal.querySelectorAll('[data-step-del]').forEach(b => {
        b.onclick = () => {
            syncEditorFromDom(modal);
            const i = Number(b.getAttribute('data-step-del'));
            if (ed.steps.length > 1) ed.steps.splice(i, 1);
            renderEditorModal();
        };
    });

    modal.querySelectorAll('[data-ed-addtag]').forEach(b => {
        b.onclick = () => {
            syncEditorFromDom(modal);
            const t = b.getAttribute('data-ed-addtag');
            ed.tagsText = normalizeTags([...normalizeTags(ed.tagsText), t]).join(', ');
            renderEditorModal();
        };
    });

    const occFile = modal.querySelector('#fc-occ-file');
    const occUpBtn = modal.querySelector('#fc-occ-upload-btn');
    if (occUpBtn && occFile) {
        occUpBtn.onclick = () => occFile.click();
        occFile.onchange = () => {
            const f = occFile.files && occFile.files[0];
            if (!f) return;
            const reader = new FileReader();
            reader.onload = () => { syncEditorFromDom(modal); ed.imageDataUrl = String(reader.result || ''); renderEditorModal(); };
            reader.readAsDataURL(f);
        };
    }

    const clearMasksBtn = modal.querySelector('#fc-occ-clear-masks');
    if (clearMasksBtn) {
        clearMasksBtn.onclick = () => { syncEditorFromDom(modal); ed.masks = []; renderEditorModal(); };
    }

    if (ed.type === 'occlusion') {
        modal.onpaste = (e) => {
            const items = e.clipboardData && e.clipboardData.items;
            if (!items) return;
            for (const item of items) {
                if (item.type && item.type.startsWith('image/')) {
                    const blob = item.getAsFile();
                    if (!blob) continue;
                    const reader = new FileReader();
                    reader.onload = () => { syncEditorFromDom(modal); ed.imageDataUrl = String(reader.result || ''); renderEditorModal(); };
                    reader.readAsDataURL(blob);
                    e.preventDefault();
                    break;
                }
            }
        };
        bindOcclusionCanvasStage(modal);
    } else {
        modal.onpaste = null;
    }

    modal.querySelector('#fc-ed-save').onclick = async () => {
        syncEditorFromDom(modal);
        const hints = ed.hintsText.split('\n').map(x => x.trim()).filter(Boolean);
        const tags = normalizeTags(ed.tagsText);

        if (ed.type === 'basic' && !ed.front.trim() && !ed.back.trim()) return toast('Enter front and back text.');
        if (ed.type === 'cloze' && !ed.cloze.trim()) return toast('Enter cloze text.');
        if (ed.type === 'steps' && !ed.steps.some(s => s.content.trim())) return toast('Add at least one step.');
        if (ed.type === 'check' && !ed.front.trim()) return toast('Enter a question.');
        if (ed.type === 'occlusion' && !ed.imageDataUrl) return toast('Upload or paste an image.');

        let imageId = ed.imageId;
        if (ed.type === 'occlusion' && ed.imageDataUrl) {
            if (!imageId) imageId = generateCardId('fcimg');
            await saveFlashcardImage(imageId, ed.imageDataUrl);
        }

        const list = getAllCards();
        const nowIso = new Date().toISOString();
        const existingIdx = ed.isEdit ? list.findIndex(c => String(c.id) === String(ed.existingId)) : -1;
        const base = existingIdx !== -1 ? { ...list[existingIdx] } : {
            id: generateCardId(),
            subject: ed.subject,
            chapter: ed.chapter,
            createdAt: nowIso,
        };

        const updated = {
            ...base,
            subject: ed.subject,
            chapter: ed.chapter,
            type: ed.type,
            front: ed.type === 'cloze' ? ed.cloze.trim() : ed.front.trim(),
            back: ed.back.trim(),
            hints,
            trap: ed.trap.trim(),
            subtopic: ed.subtopic.trim(),
            tags,
            sourceQuestionId: ed.sourceQuestionId || base.sourceQuestionId || null,
            updatedAt: nowIso,
        };

        if (ed.type === 'cloze') updated.cloze = ed.cloze.trim();
        if (ed.type === 'steps') updated.steps = ed.steps.filter(s => s.content.trim()).map((s, i) => ({ label: s.label.trim() || `Step ${i + 1}`, content: s.content.trim() }));
        if (ed.type === 'check') {
            updated.checkKind = ed.checkKind;
            if (ed.checkKind === 'mcq') updated.options = ed.options.map(o => o.trim()).filter(Boolean);
            updated.answer = ed.answer;
            updated.tolerance = ed.tolerance;
            updated.unit = ed.unit.trim();
        }
        if (ed.type === 'occlusion') {
            updated.imageId = imageId;
            updated.occlusionMode = ed.occlusionMode;
            updated.masks = ed.masks.map((m, i) => ({
                id: m.id || `m${i + 1}`,
                x: m.x, y: m.y, w: m.w, h: m.h,
                label: m.label || `${i + 1}`,
            }));
        }

        if (existingIdx !== -1) list[existingIdx] = updated;
        else list.push(updated);

        await saveAllAsync().catch(console.error);
        notifyFlashcardsChanged();
        const cb = ed.onSaved;
        close();
        if (typeof cb === 'function') cb(updated);
        if (UI.chapterSubTab === 'flashcards') renderChapterDeck();
        toast(existingIdx !== -1 ? 'Card saved.' : 'Card added.');
    };
}

function bindOcclusionCanvasStage(modal) {
    const ed = UI.editor;
    const stage = modal.querySelector('#fc-occ-canvas-stage');
    if (!stage || !ed) return;

    stage.querySelectorAll('[data-mask-del]').forEach(btn => {
        btn.onpointerdown = (e) => e.stopPropagation();
        btn.onclick = (e) => {
            e.stopPropagation();
            ed.masks.splice(Number(btn.getAttribute('data-mask-del')), 1);
            renderEditorModal();
        };
    });

    let action = null;

    stage.onpointerdown = (e) => {
        if (e.target.closest('[data-mask-del]')) return;
        const rect = stage.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

        const resizeEl = e.target.closest('[data-mask-resize]');
        if (resizeEl) {
            e.preventDefault();
            const idx = Number(resizeEl.getAttribute('data-mask-resize'));
            action = { kind: 'resize', idx, startX: nx, startY: ny, orig: { ...ed.masks[idx] } };
            stage.setPointerCapture(e.pointerId);
            return;
        }

        const boxEl = e.target.closest('[data-mask-idx]');
        if (boxEl) {
            e.preventDefault();
            const idx = Number(boxEl.getAttribute('data-mask-idx'));
            action = { kind: 'move', idx, startX: nx, startY: ny, orig: { ...ed.masks[idx] } };
            stage.setPointerCapture(e.pointerId);
            return;
        }

        e.preventDefault();
        const newMask = { id: `m${Date.now().toString(36)}`, x: nx, y: ny, w: 0.02, h: 0.02, label: `${ed.masks.length + 1}` };
        ed.masks.push(newMask);
        action = { kind: 'draw', idx: ed.masks.length - 1, startX: nx, startY: ny };
        stage.setPointerCapture(e.pointerId);
    };

    stage.onpointermove = (e) => {
        if (!action) return;
        const rect = stage.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const m = ed.masks[action.idx];
        if (!m) return;

        if (action.kind === 'draw') {
            m.x = Math.min(action.startX, nx);
            m.y = Math.min(action.startY, ny);
            m.w = Math.max(0.03, Math.abs(nx - action.startX));
            m.h = Math.max(0.03, Math.abs(ny - action.startY));
        } else if (action.kind === 'move') {
            m.x = Math.max(0, Math.min(1 - m.w, action.orig.x + (nx - action.startX)));
            m.y = Math.max(0, Math.min(1 - m.h, action.orig.y + (ny - action.startY)));
        } else if (action.kind === 'resize') {
            m.w = Math.max(0.04, Math.min(1 - m.x, action.orig.w + (nx - action.startX)));
            m.h = Math.max(0.04, Math.min(1 - m.y, action.orig.h + (ny - action.startY)));
        }

        let box = stage.querySelector(`[data-mask-idx="${action.idx}"]`);
        if (!box) {
            box = document.createElement('div');
            box.className = 'fc-occ-box-edit';
            box.setAttribute('data-mask-idx', String(action.idx));
            box.innerHTML = `<span>${esc(m.label)}</span>`;
            stage.appendChild(box);
        }
        box.style.left = (m.x * 100).toFixed(2) + '%';
        box.style.top = (m.y * 100).toFixed(2) + '%';
        box.style.width = (m.w * 100).toFixed(2) + '%';
        box.style.height = (m.h * 100).toFixed(2) + '%';
    };

    stage.onpointerup = () => {
        if (!action) return;
        const m = ed.masks[action.idx];
        if (action.kind === 'draw' && m && (m.w < 0.035 && m.h < 0.035)) ed.masks.splice(action.idx, 1);
        action = null;
        renderEditorModal();
    };
}

// ── 4. UNIVERSAL IMPORTER + GEMINI AI FORGE + EXPORT MODAL ───────────────────

export function openImporter({ subject, chapter, initialTab = 'import' } = {}) {
    const subj = normalizeSubject(subject || AppState.currentSubject || 'physics');
    const chList = (AppState.chapters && AppState.chapters[subj]) || [];
    const ch = String(chapter || AppState.currentChapter || chList[0] || '').trim();

    UI.importer = {
        tab: initialTab,
        subject: subj,
        chapter: ch,
        format: 'auto',
        filename: '',
        rawText: '',
        mergeMode: 'merge',
        csvColumnMap: null,
        csvHasHeader: undefined,
        aiInput: '',
        aiCount: 10,
        aiBusy: false,
        aiStatus: '',
        exportFormat: 'yaml',
        exportScope: 'chapter',
        exportProgress: false,
    };

    const modal = ensureModalBackdrop('fc-importer-modal');
    modal.setAttribute('data-fc-subject', subj);
    modal.hidden = false;
    renderImporterModal();
}

function renderImporterModal() {
    const imp = UI.importer;
    const modal = document.getElementById('fc-importer-modal');
    if (!imp || !modal) return;
    modal.setAttribute('data-fc-subject', imp.subject);

    const chaptersForSubj = ((AppState.chapters && AppState.chapters[imp.subject]) || []).slice();
    if (imp.chapter && !chaptersForSubj.includes(imp.chapter)) {
        chaptersForSubj.unshift(imp.chapter);
    }

    let parsed = null;
    let diff = null;
    if (imp.tab === 'import' && imp.rawText.trim()) {
        parsed = parseFlashcardsImport(imp.rawText, {
            format: imp.format,
            filename: imp.filename,
            subject: imp.subject,
            chapter: imp.chapter,
            csvOptions: { columnMap: imp.csvColumnMap || undefined, hasHeader: imp.csvHasHeader },
        });
        if (parsed.ok) {
            diff = planFlashcardImportDiff(getAllCards(), parsed.cards, { subject: imp.subject, chapter: imp.chapter });
        }
    }

    modal.innerHTML = `
        <div class="fc-modal-card" role="dialog" aria-modal="true" aria-label="Import and Export Flashcards">
            <header class="fc-modal-head">
                <div>
                    <div class="fc-modal-kicker">YAML · JSON · Markdown · CSV / TSV</div>
                    <h3 class="fc-modal-title">${imp.tab === 'ai' ? 'Generate with AI' : (imp.tab === 'export' ? 'Export deck' : 'Import cards')}</h3>
                </div>
                <div class="fc-deck-actions">
                    <div class="fc-seg">
                        <button type="button" class="fc-seg-btn ${imp.tab === 'import' ? 'is-active' : ''}" data-imp-tab="import">Import</button>
                        <button type="button" class="fc-seg-btn ${imp.tab === 'ai' ? 'is-active' : ''}" data-imp-tab="ai">AI</button>
                        <button type="button" class="fc-seg-btn ${imp.tab === 'export' ? 'is-active' : ''}" data-imp-tab="export">Export</button>
                    </div>
                    <button type="button" class="fc-round-btn" id="fc-imp-close" aria-label="Close">✕</button>
                </div>
            </header>

            <div class="fc-modal-body">
                ${imp.tab === 'import' ? renderImporterTabHtml(imp, chaptersForSubj, parsed, diff)
                    : imp.tab === 'ai' ? renderAiForgeTabHtml(imp, chaptersForSubj)
                    : renderExportTabHtml(imp)}
            </div>

            <footer class="fc-modal-foot">
                ${imp.tab === 'import' ? `
                    <span class="fc-modal-kicker">Always imports into selected chapter</span>
                    <div class="fc-deck-actions">
                        <button type="button" class="fc-btn fc-btn-sm" id="fc-imp-copy-prompt">Copy Gem prompt</button>
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-imp-commit" ${(!parsed || !parsed.ok || !parsed.cards.length) ? 'disabled' : ''}>
                            Import ${diff ? `(${diff.added.length + (imp.mergeMode === 'skip' ? 0 : diff.updated.length)})` : ''}
                        </button>
                    </div>
                ` : imp.tab === 'ai' ? `
                    <span class="fc-modal-kicker">${esc(imp.aiStatus || 'Uses your Gemini API keys from Config')}</span>
                    <div class="fc-deck-actions">
                        <button type="button" class="fc-btn fc-btn-sm" id="fc-imp-copy-prompt">Copy Gem prompt</button>
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-ai-run" ${imp.aiBusy ? 'disabled' : ''}>
                            ${imp.aiBusy ? 'Generating…' : 'Generate cards'}
                        </button>
                    </div>
                ` : `
                    <span class="fc-modal-kicker">Clean YAML or lossless JSON</span>
                    <div class="fc-deck-actions">
                        <button type="button" class="fc-btn" id="fc-exp-copy">Copy</button>
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-exp-download">Download</button>
                    </div>
                `}
            </footer>
        </div>
    `;

    bindImporterEvents(modal, parsed, diff);
}

function renderTargetChapterSelector(imp, chaptersForSubj) {
    return `
        <div class="fc-route-banner">
            <span>Target chapter</span>
            <div style="display:flex;gap:6px;align-items:center;">
                <select class="fc-select" id="fc-imp-subj" aria-label="Target subject">
                    ${['physics', 'chemistry', 'maths'].map(s => `<option value="${s}" ${imp.subject === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
                </select>
                <select class="fc-select" id="fc-imp-chap" aria-label="Target chapter">
                    ${chaptersForSubj.map(c => `<option value="${esc(c)}" ${imp.chapter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                </select>
            </div>
        </div>
    `;
}

function renderImporterTabHtml(imp, chaptersForSubj, parsed, diff) {
    const csvInfo = parsed && parsed.ok && parsed.meta && parsed.meta.csv;
    const maxCols = csvInfo && csvInfo.rows.length ? Math.max(...csvInfo.rows.map(r => r.length)) : 0;

    return `
        ${renderTargetChapterSelector(imp, chaptersForSubj)}

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <div class="fc-seg">
                ${[['auto', 'Auto'], ['yaml', 'YAML'], ['json', 'JSON'], ['markdown', 'Markdown'], ['csv', 'CSV'], ['tsv', 'TSV']].map(([k, lbl]) => `
                    <button type="button" class="fc-seg-btn ${imp.format === k ? 'is-active' : ''}" data-imp-fmt="${k}">${lbl}</button>
                `).join('')}
            </div>
            <div class="fc-seg">
                ${[['merge', 'Merge (keep progress)'], ['skip', 'Skip dups'], ['replace', 'Replace']].map(([k, lbl]) => `
                    <button type="button" class="fc-seg-btn ${imp.mergeMode === k ? 'is-active' : ''}" data-imp-merge="${k}">${lbl}</button>
                `).join('')}
            </div>
        </div>

        <div class="fc-dropzone" id="fc-imp-dropzone">
            <input type="file" id="fc-imp-file" accept=".yaml,.yml,.json,.md,.markdown,.csv,.tsv,.txt" hidden>
            ${imp.filename ? `Loaded <strong>${esc(imp.filename)}</strong> — click or drop another file` : 'Drop a .yaml, .json, .md, .csv, or .tsv file here — or click to browse'}
        </div>

        <div class="fc-field">
            <label class="fc-field-lbl">Or paste directly</label>
            <textarea class="fc-textarea" id="fc-imp-text" rows="8" spellcheck="false" style="font-family:var(--fc-mono);font-size:12px;" placeholder="cards:&#10;  - q: Acceleration down an incline?&#10;    a: $a = \\frac{g\\sin\\theta}{1 + k^2/R^2}$">${esc(imp.rawText)}</textarea>
        </div>

        ${csvInfo && maxCols > 0 ? `
            <div class="fc-field">
                <span class="fc-field-lbl">Column mapping (${csvInfo.totalRows} rows)</span>
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                    ${['front', 'back', 'tags', 'hints', 'trap', 'subtopic'].map(field => {
                        const cur = (imp.csvColumnMap || csvInfo.columnMap)[field];
                        return `
                            <label style="display:flex;align-items:center;gap:4px;font-size:12px;">
                                <span>${field}:</span>
                                <select class="fc-select" data-csv-col="${field}">
                                    <option value="">—</option>
                                    ${Array.from({ length: maxCols }, (_, i) => `<option value="${i}" ${cur === i ? 'selected' : ''}>Col ${i + 1}${csvInfo.rows[0][i] ? ` (${csvInfo.rows[0][i].slice(0, 14)})` : ''}</option>`).join('')}
                                </select>
                            </label>
                        `;
                    }).join('')}
                </div>
            </div>
        ` : ''}

        ${parsed ? (parsed.ok ? `
            <div class="fc-diff-summary">
                <span>Detected: <strong>${esc(parsed.format.toUpperCase())}</strong></span>
                <span class="fc-diff-new">+${diff.added.length} new</span>
                <span class="fc-diff-upd">~${diff.updated.length} updated</span>
                <span class="fc-diff-dup">=${diff.unchanged.length} unchanged</span>
            </div>
            ${parsed.cards.length ? `
                <div class="fc-preview-pane" style="max-height:150px;overflow-y:auto;">
                    ${parsed.cards.slice(0, 8).map(c => `
                        <div style="padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:13px;">
                            <span style="color:var(--fc-ink-muted);margin-right:8px;">${TYPE_LABELS[c.type]}</span>
                            ${esc((c.front || c.cloze || '').slice(0, 90))}
                        </div>
                    `).join('')}
                    ${parsed.cards.length > 8 ? `<div style="padding-top:6px;font-size:12px;color:var(--fc-ink-muted);">and ${parsed.cards.length - 8} more…</div>` : ''}
                </div>
            ` : ''}
        ` : `
            <div class="fc-check-verdict is-bad">Parse error: ${esc(parsed.error)}</div>
        `) : ''}
    `;
}

function renderAiForgeTabHtml(imp, chaptersForSubj) {
    const weakErrors = (AppState.questionBank || []).filter(q =>
        q && normalizeSubject(q.subject) === imp.subject
        && normalizeChapterKey(q.chapter) === normalizeChapterKey(imp.chapter)
        && (q.status === 'wrong' || q.status === 'error' || (q.lapses || 0) > 0 || q.takeaway)
    );
    return `
        ${renderTargetChapterSelector(imp, chaptersForSubj)}
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
                <span class="fc-field-lbl">Cards</span>
                <input type="number" class="fc-input" id="fc-ai-count" min="3" max="30" style="width:74px;" value="${imp.aiCount}">
            </div>
            <button type="button" class="fc-btn fc-btn-sm" id="fc-ai-pull-vault" ${weakErrors.length === 0 ? 'disabled' : ''}>
                Pull ${weakErrors.length} Vault mistakes
            </button>
        </div>
        <div class="fc-field">
            <label class="fc-field-lbl">Paste notes, formulas, reactions, or takeaways</label>
            <textarea class="fc-textarea" id="fc-ai-input" rows="8" placeholder="Paste your notes or click Pull Vault mistakes…">${esc(imp.aiInput)}</textarea>
        </div>
    `;
}

function renderExportTabHtml(imp) {
    const cards = imp.exportScope === 'chapter'
        ? getChapterCards(imp.subject, imp.chapter)
        : (imp.exportScope === 'subject'
            ? getAllCards().filter(c => normalizeSubject(c.subject) === imp.subject)
            : getAllCards());

    const preview = imp.exportFormat === 'yaml'
        ? exportCardsToYaml(cards, { subject: imp.subject, chapter: imp.chapter, includeProgress: imp.exportProgress })
        : exportCardsToJson(cards, { subject: imp.subject, chapter: imp.chapter, includeProgress: imp.exportProgress });

    return `
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <div class="fc-seg">
                ${[['chapter', `Chapter (${getChapterCards(imp.subject, imp.chapter).length})`], ['subject', imp.subject[0].toUpperCase() + imp.subject.slice(1)], ['all', `All (${getAllCards().length})`]].map(([k, lbl]) => `
                    <button type="button" class="fc-seg-btn ${imp.exportScope === k ? 'is-active' : ''}" data-exp-scope="${k}">${lbl}</button>
                `).join('')}
            </div>
            <div class="fc-seg">
                <button type="button" class="fc-seg-btn ${imp.exportFormat === 'yaml' ? 'is-active' : ''}" data-exp-fmt="yaml">YAML</button>
                <button type="button" class="fc-seg-btn ${imp.exportFormat === 'json' ? 'is-active' : ''}" data-exp-fmt="json">JSON</button>
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
                <input type="checkbox" id="fc-exp-prog" ${imp.exportProgress ? 'checked' : ''}> Include FSRS progress
            </label>
        </div>
        <textarea class="fc-textarea" id="fc-exp-output" rows="12" readonly spellcheck="false" style="font-family:var(--fc-mono);font-size:12px;">${esc(preview)}</textarea>
    `;
}

function bindImporterEvents(modal, parsed, diff) {
    const imp = UI.importer;
    if (!imp) return;

    const close = () => { modal.hidden = true; UI.importer = null; };
    const closeBtn = modal.querySelector('#fc-imp-close');
    if (closeBtn) closeBtn.onclick = close;

    modal.querySelectorAll('[data-imp-tab]').forEach(b => {
        b.onclick = () => { imp.tab = b.getAttribute('data-imp-tab'); renderImporterModal(); };
    });

    const subjSel = modal.querySelector('#fc-imp-subj');
    if (subjSel) {
        subjSel.onchange = () => {
            imp.subject = subjSel.value;
            const list = (AppState.chapters && AppState.chapters[imp.subject]) || [];
            imp.chapter = list[0] || '';
            renderImporterModal();
        };
    }
    const chapSel = modal.querySelector('#fc-imp-chap');
    if (chapSel) chapSel.onchange = () => { imp.chapter = chapSel.value; renderImporterModal(); };

    const copyPrompt = modal.querySelector('#fc-imp-copy-prompt');
    if (copyPrompt) {
        copyPrompt.onclick = async () => {
            try { await navigator.clipboard.writeText(FLASHCARD_GEM_PROMPT); toast('Gem prompt copied!'); }
            catch (_) { toast('Copy failed.'); }
        };
    }

    if (imp.tab === 'import') {
        modal.querySelectorAll('[data-imp-fmt]').forEach(b => {
            b.onclick = () => { imp.format = b.getAttribute('data-imp-fmt'); renderImporterModal(); };
        });
        modal.querySelectorAll('[data-imp-merge]').forEach(b => {
            b.onclick = () => { imp.mergeMode = b.getAttribute('data-imp-merge'); renderImporterModal(); };
        });

        const dz = modal.querySelector('#fc-imp-dropzone');
        const fi = modal.querySelector('#fc-imp-file');
        const readFileObj = (f) => {
            if (!f) return;
            imp.filename = f.name || '';
            const reader = new FileReader();
            reader.onload = () => { imp.rawText = String(reader.result || ''); imp.csvColumnMap = null; renderImporterModal(); };
            reader.readAsText(f);
        };
        if (dz && fi) {
            dz.onclick = () => fi.click();
            fi.onchange = () => readFileObj(fi.files && fi.files[0]);
            dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('is-dragover'); };
            dz.ondragleave = () => dz.classList.remove('is-dragover');
            dz.ondrop = (e) => {
                e.preventDefault();
                dz.classList.remove('is-dragover');
                readFileObj(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
            };
        }

        const ta = modal.querySelector('#fc-imp-text');
        if (ta) {
            ta.oninput = () => {
                imp.rawText = ta.value;
                const pos = ta.selectionStart;
                renderImporterModal();
                const nextTa = document.getElementById('fc-imp-text');
                if (nextTa) { nextTa.focus(); nextTa.setSelectionRange(pos, pos); }
            };
        }

        modal.querySelectorAll('[data-csv-col]').forEach(sel => {
            sel.onchange = () => {
                const base = imp.csvColumnMap || (parsed && parsed.meta && parsed.meta.csv ? { ...parsed.meta.csv.columnMap } : {});
                const f = sel.getAttribute('data-csv-col');
                if (sel.value === '') delete base[f];
                else base[f] = Number(sel.value);
                imp.csvColumnMap = base;
                renderImporterModal();
            };
        });

        const commitBtn = modal.querySelector('#fc-imp-commit');
        if (commitBtn && parsed && parsed.ok && diff) {
            commitBtn.onclick = async () => {
                if (!imp.chapter) return toast('Select a target chapter first.');
                for (const entry of [...diff.added, ...diff.updated]) {
                    const c = entry.incoming;
                    if (c._inlineImageDataUrl) {
                        const imgId = c.imageId || generateCardId('fcimg');
                        await saveFlashcardImage(imgId, c._inlineImageDataUrl);
                        c.imageId = imgId;
                        delete c._inlineImageDataUrl;
                    }
                }
                const applied = applyFlashcardImport(getAllCards(), diff, imp.mergeMode);
                AppState.flashcards = applied.cards;
                await saveAllAsync().catch(console.error);
                notifyFlashcardsChanged();
                close();
                if (UI.chapterSubTab === 'flashcards') renderChapterDeck();
                toast(`Added ${applied.addedCount}, updated ${applied.updatedCount} in ${imp.chapter}.`);
            };
        }
    } else if (imp.tab === 'ai') {
        const aiTa = modal.querySelector('#fc-ai-input');
        if (aiTa) aiTa.oninput = () => { imp.aiInput = aiTa.value; };
        const aiCount = modal.querySelector('#fc-ai-count');
        if (aiCount) aiCount.oninput = () => { imp.aiCount = Math.max(3, Math.min(30, Number(aiCount.value) || 10)); };

        const pullBtn = modal.querySelector('#fc-ai-pull-vault');
        if (pullBtn) {
            pullBtn.onclick = () => {
                const weak = (AppState.questionBank || []).filter(q =>
                    q && normalizeSubject(q.subject) === imp.subject
                    && normalizeChapterKey(q.chapter) === normalizeChapterKey(imp.chapter)
                    && (q.status === 'wrong' || q.status === 'error' || (q.lapses || 0) > 0 || q.takeaway)
                ).slice(0, 15);
                imp.aiInput = weak.map((q, i) => [
                    `Mistake #${i + 1}:`,
                    q.extractedText ? `Problem: ${q.extractedText.slice(0, 260)}` : '',
                    q.takeaway ? `Takeaway: ${q.takeaway}` : '',
                    q.correctAnswer ? `Answer: ${Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : q.correctAnswer}` : '',
                ].filter(Boolean).join('\n')).join('\n\n');
                renderImporterModal();
            };
        }

        const runBtn = modal.querySelector('#fc-ai-run');
        if (runBtn) {
            runBtn.onclick = async () => {
                if (!imp.aiInput.trim()) return toast('Paste notes or pull Vault mistakes first.');
                if (!getApiKeyPool().length) return toast('Add a Gemini API key in Config first.');
                imp.aiBusy = true;
                imp.aiStatus = 'Generating YAML cards…';
                renderImporterModal();
                try {
                    const fullPrompt = `${FLASHCARD_GEM_PROMPT}\n\nTARGET: ${imp.subject.toUpperCase()} — ${imp.chapter}\nQUANTITY: ${imp.aiCount} cards.\n\nSOURCE:\n${imp.aiInput.trim()}`;
                    const res = await runWithModelKeyPool({
                        contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
                    });
                    let yamlOut = String(res && res.text || '').trim();
                    yamlOut = yamlOut.replace(/^```(?:ya?ml)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
                    imp.rawText = yamlOut;
                    imp.format = 'yaml';
                    imp.tab = 'import';
                    imp.aiBusy = false;
                    imp.aiStatus = '';
                    renderImporterModal();
                    toast('Cards ready — review and click Import.');
                } catch (err) {
                    imp.aiBusy = false;
                    imp.aiStatus = err && err.message ? err.message : 'Generation failed';
                    renderImporterModal();
                }
            };
        }
    } else if (imp.tab === 'export') {
        modal.querySelectorAll('[data-exp-scope]').forEach(b => {
            b.onclick = () => { imp.exportScope = b.getAttribute('data-exp-scope'); renderImporterModal(); };
        });
        modal.querySelectorAll('[data-exp-fmt]').forEach(b => {
            b.onclick = () => { imp.exportFormat = b.getAttribute('data-exp-fmt'); renderImporterModal(); };
        });
        const progChk = modal.querySelector('#fc-exp-prog');
        if (progChk) progChk.onchange = () => { imp.exportProgress = progChk.checked; renderImporterModal(); };

        const copyBtn = modal.querySelector('#fc-exp-copy');
        if (copyBtn) {
            copyBtn.onclick = async () => {
                const out = modal.querySelector('#fc-exp-output');
                if (!out) return;
                try { await navigator.clipboard.writeText(out.value); toast('Copied!'); }
                catch (_) { out.select(); document.execCommand('copy'); toast('Copied!'); }
            };
        }

        const dlBtn = modal.querySelector('#fc-exp-download');
        if (dlBtn) {
            dlBtn.onclick = () => {
                const out = modal.querySelector('#fc-exp-output');
                if (!out) return;
                const ext = imp.exportFormat === 'yaml' ? 'yaml' : 'json';
                const slug = (imp.exportScope === 'chapter' ? imp.chapter : imp.exportScope).toLowerCase().replace(/[^a-z0-9]+/g, '-');
                const blob = new Blob([out.value], { type: imp.exportFormat === 'yaml' ? 'text/yaml' : 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `jeemaxxing-cards-${slug}.${ext}`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            };
        }
    }
}

// ── 5. CROSS-CHAPTER DUE HUB ─────────────────────────────────────────────────

export function openHub({ subject = 'all' } = {}) {
    UI.hub = { subject };
    const modal = ensureModalBackdrop('fc-hub-modal');
    modal.hidden = false;
    renderHubModal();
}

function renderHubModal() {
    const hub = UI.hub;
    const modal = document.getElementById('fc-hub-modal');
    if (!hub || !modal) return;
    if (hub.subject !== 'all') modal.setAttribute('data-fc-subject', hub.subject);
    else modal.removeAttribute('data-fc-subject');

    const nowMs = Date.now();
    const cards = getAllCards();
    const hubCortexCtx = _getFlashcardCortexCtx(nowMs);
    const allDueQueue = buildStudyQueue(cards, {
        mode: 'fsrs',
        subject: hub.subject,
        newCap: UI.newCap,
        nowMs,
        cortexCtx: hubCortexCtx,
        cnsLoad: _getCnsLoadSafe(hub.subject),
    });

    const rows = [];
    const subjectsToScan = hub.subject === 'all' ? ['physics', 'chemistry', 'maths'] : [hub.subject];
    for (const s of subjectsToScan) {
        const chNames = new Set((AppState.chapters && AppState.chapters[s]) || []);
        for (const c of cards) {
            if (normalizeSubject(c.subject) === s && c.chapter) chNames.add(c.chapter);
        }
        for (const ch of chNames) {
            const st = computeChapterFlashcardStats(cards, s, ch, nowMs);
            if (st.total > 0) rows.push({ subject: s, chapter: ch, stats: st });
        }
    }
    rows.sort((a, b) => b.stats.due - a.stats.due || b.stats.newCount - a.stats.newCount || a.chapter.localeCompare(b.chapter));

    const totalCards = rows.reduce((a, r) => a + r.stats.total, 0);
    const totalDue = rows.reduce((a, r) => a + r.stats.due, 0);

    modal.innerHTML = `
        <div class="fc-modal-card" role="dialog" aria-modal="true" aria-label="Flashcard Decks">
            <header class="fc-modal-head">
                <div>
                    <div class="fc-modal-kicker">${totalDue > 0 ? `${totalDue} due · ` : ''}${totalCards} cards</div>
                    <h3 class="fc-modal-title">Decks</h3>
                </div>
                <div class="fc-deck-actions">
                    <button type="button" class="fc-btn fc-btn-sm" id="fc-hub-import">Import</button>
                    <button type="button" class="fc-round-btn" id="fc-hub-close" aria-label="Close">✕</button>
                </div>
            </header>
            <div class="fc-modal-body">
                <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
                    <div class="fc-seg">
                        ${[['all', 'All'], ['physics', 'Physics'], ['chemistry', 'Chemistry'], ['maths', 'Maths']].map(([k, lbl]) => `
                            <button type="button" class="fc-seg-btn ${hub.subject === k ? 'is-active' : ''}" data-hub-subj="${k}">${lbl}</button>
                        `).join('')}
                    </div>
                    <button type="button" class="fc-btn fc-btn-primary" id="fc-hub-study-all" ${allDueQueue.length === 0 ? 'disabled' : ''}>
                        Study due (${allDueQueue.length})
                    </button>
                </div>

                ${rows.length === 0 ? `
                    <div class="fc-empty-chamber">
                        <div class="fc-empty-card-ghost" aria-hidden="true">+</div>
                        <h4 class="fc-empty-title">No decks yet</h4>
                        <p class="fc-empty-sub">Import YAML, Markdown, JSON, or CSV into any chapter to start your deck.</p>
                        <button type="button" class="fc-btn fc-btn-primary" id="fc-hub-empty-import">Import deck</button>
                    </div>
                ` : `
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        ${rows.map(r => `
                            <div class="fc-hub-row" data-fc-subject="${r.subject}" data-hub-open-subj="${r.subject}" data-hub-open-chap="${esc(r.chapter)}">
                                <div style="display:flex;align-items:center;gap:12px;">
                                    <span class="fc-deck-dot" aria-hidden="true"></span>
                                    <div>
                                        <div style="font-size:14px;font-weight:550;color:#fff;">${esc(r.chapter)}</div>
                                        <div style="font-size:12px;color:var(--fc-ink-muted);">
                                            ${r.stats.total} cards${r.stats.due > 0 ? ` · ${r.stats.due} due` : ''}
                                        </div>
                                    </div>
                                </div>
                                <button type="button" class="fc-btn fc-btn-sm" data-hub-study-subj="${r.subject}" data-hub-study-chap="${esc(r.chapter)}">Study</button>
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        </div>
    `;

    const close = () => { modal.hidden = true; UI.hub = null; };
    modal.querySelector('#fc-hub-close').onclick = close;
    modal.querySelector('#fc-hub-import').onclick = () => { close(); openImporter({ subject: hub.subject === 'all' ? AppState.currentSubject : hub.subject }); };
    const emptyImp = modal.querySelector('#fc-hub-empty-import');
    if (emptyImp) emptyImp.onclick = () => { close(); openImporter({ subject: AppState.currentSubject }); };

    modal.querySelectorAll('[data-hub-subj]').forEach(b => {
        b.onclick = () => { hub.subject = b.getAttribute('data-hub-subj'); renderHubModal(); };
    });

    const studyAll = modal.querySelector('#fc-hub-study-all');
    if (studyAll) {
        studyAll.onclick = () => {
            close();
            openReviewStage(allDueQueue, { title: hub.subject === 'all' ? 'All Decks' : hub.subject[0].toUpperCase() + hub.subject.slice(1) });
        };
    }

    modal.querySelectorAll('[data-hub-study-chap]').forEach(b => {
        b.onclick = (e) => {
            e.stopPropagation();
            const s = b.getAttribute('data-hub-study-subj');
            const ch = b.getAttribute('data-hub-study-chap');
            const qNow = Date.now();
            const q = buildStudyQueue(cards, {
                mode: 'fsrs',
                subject: s,
                chapter: ch,
                newCap: UI.newCap,
                nowMs: qNow,
                cortexCtx: hubCortexCtx,
                cnsLoad: _getCnsLoadSafe(s),
            });
            const run = q.length ? q : buildStudyQueue(cards, { mode: 'cram', subject: s, chapter: ch });
            close();
            openReviewStage(run, { title: ch, subject: s, chapter: ch });
        };
    });

    modal.querySelectorAll('[data-hub-open-chap]').forEach(row => {
        row.onclick = () => {
            const s = row.getAttribute('data-hub-open-subj');
            const ch = row.getAttribute('data-hub-open-chap');
            close();
            openChapterFlashcards(s, ch);
        };
    });
}

// ── 6. NAVIGATION HELPERS & ERROR-TO-FLASHCARD FORGE ─────────────────────────

export function openChapterFlashcards(subject, chapter) {
    const subj = normalizeSubject(subject || AppState.currentSubject || 'physics');
    try {
        if (typeof window.switchTab === 'function') window.switchTab('practice', null);
        if (typeof window.selectSubject === 'function' && normalizeSubject(AppState.currentSubject) !== subj) {
            window.selectSubject(subj, { inPlace: true });
        }
        if (typeof window.openChapterDetail === 'function') {
            window.openChapterDetail(chapter, { openFlashcards: true });
        }
        setTimeout(() => setChapterSubTab('flashcards'), 20);
    } catch (e) {
        console.error('[Flashcards] openChapterFlashcards failed:', e);
    }
}

export async function forgeFromQuestion(questionId) {
    const q = (AppState.questionBank || []).find(x => x && String(x.id) === String(questionId));
    if (!q) return toast('Source question not found.');
    const subj = normalizeSubject(q.subject || AppState.currentSubject || 'physics');
    const ch = String(q.chapter || AppState.currentChapter || '').trim();
    const ans = Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : String(q.correctAnswer || '');
    const frontParts = [q.extractedText || `Recall key concept from ${ch}`].filter(Boolean);
    const backParts = [
        ans ? `Answer: ${ans}` : '',
        q.solution ? q.solution.slice(0, 600) : '',
    ].filter(Boolean);

    const imgUrl = q.diagramImageUrl || q.imageDataUrl || null;
    await openEditor({
        subject: subj,
        chapter: ch,
        prefill: {
            type: 'basic',
            front: frontParts.join('\n').trim(),
            back: backParts.join('\n\n').trim(),
            trap: q.takeaway || (q.mistakeType ? `Watch out for ${q.mistakeType} mistake` : ''),
            tags: normalizeTags([q.mistakeType, 'from-error']),
            sourceQuestionId: String(q.id),
            _inlineImageDataUrl: imgUrl,
        },
    });
}

export function renameChapterFlashcards(subject, oldName, newName) {
    const subj = normalizeSubject(subject);
    const oldKey = normalizeChapterKey(oldName);
    let moved = 0;
    for (const c of getAllCards()) {
        if (c && normalizeSubject(c.subject) === subj && normalizeChapterKey(c.chapter) === oldKey) {
            c.chapter = newName;
            moved++;
        }
    }
    if (moved > 0) notifyFlashcardsChanged();
    return moved;
}

export function deleteChapterFlashcards(subject, chapterName) {
    const subj = normalizeSubject(subject);
    const chKey = normalizeChapterKey(chapterName);
    const list = getAllCards();
    let removed = 0;
    for (let i = list.length - 1; i >= 0; i--) {
        const c = list[i];
        if (c && normalizeSubject(c.subject) === subj && normalizeChapterKey(c.chapter) === chKey) {
            if (c.imageId) deleteFlashcardImage(c.imageId).catch(() => {});
            list.splice(i, 1);
            removed++;
        }
    }
    if (removed > 0) notifyFlashcardsChanged();
    return removed;
}

// ── 7. BOOTSTRAP & PUBLIC API ────────────────────────────────────────────────

function mountVaultHubButton() {
    const strip = document.getElementById('vault-telemetry-strip');
    if (!strip || document.getElementById('vault-fc-hub-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'vault-fc-hub-btn';
    btn.className = 'fc-forge-inline-btn';
    btn.style.marginLeft = '8px';
    btn.innerHTML = `Cards <span class="fc-vault-due-ct">0</span>`;
    btn.onclick = () => openHub({ subject: AppState.currentErrorSubject || 'all' });
    strip.parentNode && strip.parentNode.appendChild(btn);
}

function mountPracticeForgeButton() {
    const footer = document.getElementById('practice-footer');
    if (!footer || document.getElementById('pq-forge-fc-btn')) return;
    const actions = footer.querySelector('.pq-center-actions');
    if (!actions) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pq-forge-fc-btn';
    btn.className = 'fc-forge-inline-btn';
    btn.title = 'Turn this problem into a card';
    btn.textContent = '+ Card';
    btn.onclick = () => {
        if (!AppState.currentQ) return toast('No active problem.');
        forgeFromQuestion(AppState.currentQ.id);
    };
    actions.prepend(btn);
}

function boot() {
    ensureChapterDeckMounted();
    mountVaultHubButton();
    mountPracticeForgeButton();
    refreshNavBadges();

    document.addEventListener('jmax:flashcards-changed', () => {
        refreshNavBadges();
        if (UI.chapterSubTab === 'flashcards') renderChapterDeck();
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
} else {
    boot();
}
window.addEventListener('load', () => {
    mountVaultHubButton();
    mountPracticeForgeButton();
    refreshNavBadges();
});

export const FlashcardsAPI = {
    onChapterOpen,
    setChapterSubTab,
    renderChapterDeck,
    openReviewStage,
    closeReviewStage,
    openEditor,
    openImporter,
    openHub,
    openChapterFlashcards,
    forgeFromQuestion,
    renameChapterFlashcards,
    deleteChapterFlashcards,
    getTotalDueFlashcards,
    computeChapterStats: (subject, chapter, nowMs) => computeChapterFlashcardStats(getAllCards(), subject, chapter, nowMs),
    getScheduleMap: (todayKey, nowMs) => buildFlashcardScheduleMap(getAllCards(), todayKey || todayLocalKey(), nowMs),
    refreshNavBadges,
};

if (typeof window !== 'undefined') {
    window.Flashcards = FlashcardsAPI;
}
