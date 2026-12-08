/**
 * selection-bar.js — Universal Hold-to-Select & Floating Obsidian OPTION Dock.
 *
 * Works across Chubby card grids, Chapter Question Bank, Error Vault / Matrix,
 * and Void Schedule Calendar via `[data-selectable-qid]` event delegation.
 *
 * Touch-hold hygiene:
 *   - Cancels 1-finger hold immediately if a 2nd pointer lands (protects 2-finger Chubby hold)
 *   - Suppresses `contextmenu` during pointer holds & right after hold-selection fires
 *   - Relies on `[data-selectable-qid] { user-select: none; -webkit-touch-callout: none }`
 */

import {
    AppState,
    saveAllAsync,
    flushSaves,
    todayLocalKey,
} from './storage.js';
import {
    parseIntelligentTagDate,
    upsertStudyTag,
    toggleQuestionsInTag,
    formatShortDateLabel,
} from './study-tags.js';

const HOLD_MS = 360;
const MOVE_TOLERANCE_PX = 12;

const _selectedIds = new Set();
const _activePointers = new Set();
let _lastSelectedId = null;
let _popoverOpen = false;
let _mounted = false;

let _holdTimer = 0;
let _holdCardEl = null;
let _holdQid = null;
let _holdPointerId = null;
let _holdStartX = 0;
let _holdStartY = 0;
let _suppressNextClickUntil = 0;
let _suppressClickQid = null;
let _suppressContextUntil = 0;

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function notifyTagsChanged() {
    try {
        document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
    } catch (_) {}
}

function ensureDom() {
    if (_mounted && document.getElementById('jmax-selection-dock')) return;
    _mounted = true;

    if (!document.getElementById('jmax-selection-dock')) {
        const dock = document.createElement('div');
        dock.id = 'jmax-selection-dock';
        dock.setAttribute('role', 'region');
        dock.setAttribute('aria-label', 'Question selection actions');
        dock.hidden = true;
        dock.innerHTML = `
            <div class="jmax-dock-bar">
                <span class="jmax-dock-count" id="jmax-sel-count">0 SELECTED</span>
                <span class="jmax-dock-sep" aria-hidden="true"></span>
                <button type="button" class="jmax-dock-btn is-primary" id="jmax-sel-tags-btn">TAGS</button>
                <button type="button" class="jmax-dock-btn is-blitz" id="jmax-sel-blitz-btn">SESSION</button>
                <button type="button" class="jmax-dock-btn is-clear" id="jmax-sel-clear-btn" aria-label="Clear selection" title="Clear selection (Esc)">×</button>
            </div>
        `;
        document.body.appendChild(dock);
    }

    if (!document.getElementById('jmax-tag-popover')) {
        const pop = document.createElement('div');
        pop.id = 'jmax-tag-popover';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', 'Tag selected questions');
        pop.hidden = true;
        pop.innerHTML = `
            <div class="jmax-tag-pop-head">
                <span class="jmax-tag-pop-title">TAG &amp; SCHEDULE (<span id="jmax-tag-pop-count">0</span>)</span>
                <button type="button" class="jmax-tag-pop-close" id="jmax-tag-pop-close" aria-label="Close tag popover">×</button>
            </div>
            <form class="jmax-tag-pop-form" id="jmax-tag-pop-form" autocomplete="off">
                <input id="jmax-tag-name-input" type="text" maxlength="64"
                    placeholder="Name tag or 'complete by tomorrow'..."
                    aria-label="Study tag name" />
                <button type="submit" class="jmax-tag-pop-apply">ADD</button>
            </form>
            <div class="jmax-tag-smart-preview" id="jmax-tag-smart-preview" hidden></div>
            <div class="jmax-tag-quick-row">
                <button type="button" class="jmax-tag-quick-chip" data-smart-preset="Complete by today">Today</button>
                <button type="button" class="jmax-tag-quick-chip" data-smart-preset="Complete by tomorrow">Tomorrow</button>
                <button type="button" class="jmax-tag-quick-chip" data-smart-preset="This weekend">This weekend</button>
            </div>
            <div class="jmax-tag-list" id="jmax-tag-pop-list"></div>
        `;
        document.body.appendChild(pop);
    }

    bindDockEvents();
}

function renderDock() {
    ensureDom();
    const dock = document.getElementById('jmax-selection-dock');
    const pop = document.getElementById('jmax-tag-popover');
    const countEl = document.getElementById('jmax-sel-count');
    const popCountEl = document.getElementById('jmax-tag-pop-count');
    if (!dock) return;

    const n = _selectedIds.size;
    if (n === 0) {
        dock.hidden = true;
        dock.classList.remove('is-open');
        _popoverOpen = false;
        if (pop) {
            pop.hidden = true;
            pop.classList.remove('is-open');
        }
        document.body.classList.remove('jmax-selecting');
        return;
    }

    document.body.classList.add('jmax-selecting');
    dock.hidden = false;
    dock.classList.add('is-open');
    if (countEl) countEl.textContent = `${n} SELECTED`;
    if (popCountEl) popCountEl.textContent = String(n);
    if (pop) {
        pop.hidden = !_popoverOpen;
        pop.classList.toggle('is-open', _popoverOpen);
        if (_popoverOpen) renderTagPopoverList();
    }
}

export function syncDomHighlights() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-selectable-qid]').forEach((el) => {
        const qid = el.getAttribute('data-selectable-qid');
        const sel = Boolean(qid && _selectedIds.has(qid));
        el.classList.toggle('is-jmax-selected', sel);
        el.setAttribute('aria-selected', sel ? 'true' : 'false');
    });
}

function updateSmartPreview() {
    const input = document.getElementById('jmax-tag-name-input');
    const preview = document.getElementById('jmax-tag-smart-preview');
    if (!input || !preview) return;
    const val = input.value.trim();
    if (!val) {
        preview.hidden = true;
        preview.textContent = '';
        return;
    }
    const parsed = parseIntelligentTagDate(val, {
        todayKey: todayLocalKey(),
        examDate: AppState.examDate || null,
    });
    if (parsed.isScheduled) {
        preview.hidden = false;
        preview.innerHTML = `<span class="jmax-smart-dot" aria-hidden="true"></span><span>SCHEDULES · ${escapeHtml(parsed.label.toUpperCase())} (${escapeHtml(parsed.canonicalName)})</span>`;
    } else {
        preview.hidden = true;
        preview.textContent = '';
    }
}

function renderTagPopoverList() {
    const listEl = document.getElementById('jmax-tag-pop-list');
    if (!listEl) return;
    const tags = Array.isArray(AppState.studyTags) ? AppState.studyTags : [];
    const selected = Array.from(_selectedIds);

    if (tags.length === 0) {
        listEl.innerHTML = `<div class="jmax-tag-empty">No study tags yet — type above to create one.</div>`;
        return;
    }

    const sorted = [...tags].sort((a, b) => {
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    listEl.innerHTML = sorted.map((t) => {
        const qSet = new Set(Array.isArray(t.questionIds) ? t.questionIds.map(String) : []);
        const hitCount = selected.filter(id => qSet.has(id)).length;
        const state = hitCount === 0 ? 'none' : (hitCount === selected.length ? 'all' : 'some');
        const mark = state === 'all' ? '✓' : (state === 'some' ? '−' : '');
        const dueHtml = t.dueDate
            ? `<span class="jmax-tag-row-due">${escapeHtml(formatShortDateLabel(t.dueDate))}</span>`
            : '';
        return `
        <button type="button" class="jmax-tag-row is-${state}" data-toggle-tag-id="${escapeHtml(t.id)}">
            <span class="jmax-tag-check" aria-hidden="true">${mark}</span>
            <span class="jmax-tag-row-name">${escapeHtml(t.name)}</span>
            ${dueHtml}
            <span class="jmax-tag-row-count">${qSet.size}</span>
        </button>`;
    }).join('');
}

async function persistStudyTags(nextTags) {
    AppState.studyTags = nextTags;
    notifyTagsChanged();
    renderTagPopoverList();
    try {
        saveAllAsync().catch(() => {});
        await flushSaves().catch(() => {});
    } catch (_) {}
}

async function applyNewTagName(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean || _selectedIds.size === 0) return;
    const ids = Array.from(_selectedIds);
    const { tags: nextTags } = upsertStudyTag(AppState.studyTags, {
        name: clean,
        questionIds: ids,
        nowMs: Date.now(),
        todayKey: todayLocalKey(),
        examDate: AppState.examDate || null,
    });
    const input = document.getElementById('jmax-tag-name-input');
    if (input) input.value = '';
    updateSmartPreview();
    await persistStudyTags(nextTags);
    clearSelection();
}

function clearHoldTimer() {
    if (_holdTimer) {
        clearTimeout(_holdTimer);
        _holdTimer = 0;
    }
    if (_holdCardEl) {
        _holdCardEl.classList.remove('is-jmax-holding');
    }
    _holdCardEl = null;
    _holdQid = null;
    _holdPointerId = null;
}

function toggleRangeInSameContainer(targetEl, targetQid) {
    const container = targetEl.closest('.chubby-q-grid, #questions-grid-container, #error-list-container, .sched-q-grid') || document;
    const items = Array.from(container.querySelectorAll('[data-selectable-qid]'));
    const ids = items.map(el => el.getAttribute('data-selectable-qid')).filter(Boolean);
    const a = ids.indexOf(_lastSelectedId);
    const b = ids.indexOf(targetQid);
    if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        for (let i = lo; i <= hi; i++) _selectedIds.add(ids[i]);
    } else {
        _selectedIds.add(targetQid);
    }
    _lastSelectedId = targetQid;
    syncDomHighlights();
    renderDock();
}

export function isActive() {
    return _selectedIds.size > 0;
}

export function getSelectedIds() {
    return Array.from(_selectedIds);
}

export function clearSelection() {
    clearHoldTimer();
    _selectedIds.clear();
    _lastSelectedId = null;
    _popoverOpen = false;
    syncDomHighlights();
    renderDock();
}

export function toggleId(qid) {
    const key = String(qid || '').trim();
    if (!key) return;
    if (_selectedIds.has(key)) _selectedIds.delete(key);
    else {
        _selectedIds.add(key);
        _lastSelectedId = key;
    }
    syncDomHighlights();
    renderDock();
}

export function openTagPopover() {
    if (_selectedIds.size === 0) return;
    ensureDom();
    _popoverOpen = true;
    renderDock();
    setTimeout(() => {
        const inp = document.getElementById('jmax-tag-name-input');
        if (inp) inp.focus();
    }, 30);
}

function bindDockEvents() {
    const tagsBtn = document.getElementById('jmax-sel-tags-btn');
    const blitzBtn = document.getElementById('jmax-sel-blitz-btn');
    const clearBtn = document.getElementById('jmax-sel-clear-btn');
    const popClose = document.getElementById('jmax-tag-pop-close');
    const popForm = document.getElementById('jmax-tag-pop-form');
    const popInput = document.getElementById('jmax-tag-name-input');
    const pop = document.getElementById('jmax-tag-popover');

    if (tagsBtn && !tagsBtn._bound) {
        tagsBtn._bound = true;
        tagsBtn.addEventListener('click', () => {
            _popoverOpen = !_popoverOpen;
            renderDock();
            if (_popoverOpen && popInput) setTimeout(() => popInput.focus(), 20);
        });
    }
    if (clearBtn && !clearBtn._bound) {
        clearBtn._bound = true;
        clearBtn.addEventListener('click', () => clearSelection());
    }
    if (popClose && !popClose._bound) {
        popClose._bound = true;
        popClose.addEventListener('click', () => {
            _popoverOpen = false;
            renderDock();
        });
    }
    if (popInput && !popInput._bound) {
        popInput._bound = true;
        popInput.addEventListener('input', updateSmartPreview);
    }
    if (popForm && !popForm._bound) {
        popForm._bound = true;
        popForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (popInput && popInput.value.trim()) {
                await applyNewTagName(popInput.value);
            }
        });
    }
    if (pop && !pop._bound) {
        pop._bound = true;
        pop.addEventListener('click', async (e) => {
            const presetBtn = e.target.closest('[data-smart-preset]');
            if (presetBtn) {
                const phrase = presetBtn.getAttribute('data-smart-preset');
                if (phrase) await applyNewTagName(phrase);
                return;
            }
            const tagRow = e.target.closest('[data-toggle-tag-id]');
            if (tagRow) {
                const tagId = tagRow.getAttribute('data-toggle-tag-id');
                if (tagId && _selectedIds.size > 0) {
                    const nextTags = toggleQuestionsInTag(AppState.studyTags, tagId, Array.from(_selectedIds), null, Date.now());
                    await persistStudyTags(nextTags);
                    clearSelection();
                }
            }
        });
    }
    if (blitzBtn && !blitzBtn._bound) {
        blitzBtn._bound = true;
        blitzBtn.addEventListener('click', () => {
            const ids = Array.from(_selectedIds);
            if (!ids.length) return;
            clearSelection();
            try {
                if (window.VoidSchedule?.isOpen?.()) window.VoidSchedule.close();
            } catch (_) {}
            if (window.Chubby && typeof window.Chubby.openBlitzPreviewFromIds === 'function') {
                window.Chubby.openBlitzPreviewFromIds(ids, { title: `Selected Session (${ids.length})` });
            } else {
                const q = (AppState.questionBank || []).find(item => item && String(item.id) === ids[0]);
                if (q && typeof window.startPracticeWithQuestion === 'function') {
                    window.startPracticeWithQuestion([q], 0);
                }
            }
        });
    }
}

function installGlobalDelegation() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (window.__jmaxSelectionInstalled) return;
    window.__jmaxSelectionInstalled = true;

    document.addEventListener('pointerdown', (e) => {
        _activePointers.add(e.pointerId);
        // If 2+ pointers are down (e.g. 2-finger Chubby hold), abort any 1-finger card hold immediately
        if (_activePointers.size > 1) {
            clearHoldTimer();
            return;
        }
        if (e.button && e.button !== 0) return;

        // Ignore clicks inside dock or popover
        if (e.target.closest('#jmax-selection-dock, #jmax-tag-popover')) return;

        const card = e.target.closest('[data-selectable-qid]');
        if (!card) return;
        // Don't start hold if user tapped a nested action button inside the card (allow when the card itself is a <button>)
        const innerCtrl = e.target.closest('button, a, input, select, textarea, .card-close-btn, .qm-card-edit, .delete-btn, .sr-history-toggle, .sr-practice-btn, .vrow-tag, .vimg-raw-btn');
        if (innerCtrl && innerCtrl !== card) {
            return;
        }

        const qid = card.getAttribute('data-selectable-qid');
        if (!qid) return;

        // When selection mode is already active, quick tap handles toggle in click listener
        if (_selectedIds.size > 0) return;

        clearHoldTimer();
        _holdCardEl = card;
        _holdQid = qid;
        _holdPointerId = e.pointerId;
        _holdStartX = e.clientX;
        _holdStartY = e.clientY;
        _suppressContextUntil = Date.now() + HOLD_MS + 550;
        card.classList.add('is-jmax-holding');

        _holdTimer = setTimeout(() => {
            const firedEl = _holdCardEl;
            const firedQid = _holdQid;
            clearHoldTimer();
            if (!firedEl || !firedQid || _activePointers.size > 1) return;
            _selectedIds.add(firedQid);
            _lastSelectedId = firedQid;
            _suppressNextClickUntil = Date.now() + 500;
            _suppressClickQid = firedQid;
            _suppressContextUntil = Date.now() + 700;
            try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
            syncDomHighlights();
            renderDock();
        }, HOLD_MS);
    }, true);

    document.addEventListener('pointermove', (e) => {
        if (!_holdTimer || e.pointerId !== _holdPointerId) return;
        const dist = Math.hypot(e.clientX - _holdStartX, e.clientY - _holdStartY);
        if (dist > MOVE_TOLERANCE_PX) {
            clearHoldTimer();
        }
    }, true);

    const endPointer = (e) => {
        _activePointers.delete(e.pointerId);
        if (e.pointerId === _holdPointerId) {
            clearHoldTimer();
        }
    };
    document.addEventListener('pointerup', endPointer, true);
    document.addEventListener('pointercancel', endPointer, true);

    // Touch-hold hygiene: suppress native context menu while holding or right after hold-select
    document.addEventListener('contextmenu', (e) => {
        if (_holdTimer || Date.now() < _suppressContextUntil) {
            if (e.target.closest('[data-selectable-qid]')) {
                e.preventDefault();
                e.stopPropagation();
            }
        }
    }, true);

    // Capture-phase click handling: swallow trailing click on the held card itself, or toggle when selecting
    document.addEventListener('click', (e) => {
        const clickedCard = e.target.closest('[data-selectable-qid]');
        if (Date.now() < _suppressNextClickUntil && clickedCard && clickedCard.getAttribute('data-selectable-qid') === _suppressClickQid) {
            _suppressClickQid = null;
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (_selectedIds.size === 0) return;
        if (e.target.closest('#jmax-selection-dock, #jmax-tag-popover')) return;

        const card = clickedCard;
        if (!card) return;
        // Let explicit inner controls still work only if not card itself
        const qid = card.getAttribute('data-selectable-qid');
        if (!qid) return;

        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey && _lastSelectedId) {
            toggleRangeInSameContainer(card, qid);
        } else {
            toggleId(qid);
        }
    }, true);

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (_popoverOpen) {
            e.preventDefault();
            e.stopPropagation();
            _popoverOpen = false;
            renderDock();
            return;
        }
        if (_selectedIds.size > 0) {
            e.preventDefault();
            e.stopPropagation();
            clearSelection();
        }
    }, true);

    document.addEventListener('jmax:wipe', () => {
        clearSelection();
    });

    document.addEventListener('jmax:study-tags-changed', () => {
        if (_popoverOpen) renderTagPopoverList();
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { ensureDom(); installGlobalDelegation(); });
    } else {
        ensureDom();
        installGlobalDelegation();
    }
}

if (typeof window !== 'undefined') {
    window.SelectionBar = {
        isActive,
        getSelectedIds,
        clearSelection,
        syncDomHighlights,
        openTagPopover,
        toggleId,
    };
}
