/**
 * schedule-calendar.js — Obsidian Void Schedule Calendar Overlay.
 *
 * Driven by AppState.studyTags (via study-tags.js buildScheduleIndex) with strict
 * post-creation completion semantics and universal hold-to-select card grids.
 */

import {
    AppState,
    saveAllAsync,
    flushSaves,
    todayLocalKey,
    normSubjKey,
} from './storage.js';
import {
    buildScheduleIndex,
    buildQuestionTagMap,
    rescheduleStudyTag,
    addDaysToKey,
    formatDayKey,
    formatShortDateLabel,
    formatScheduleDayHeading,
    parseDayKeyToNoonDate,
} from './study-tags.js';
import {
    isQuestionSolvedOrLogged,
    truncateMathSafe,
    formatLockedCardTitle,
} from './chubby-engine.js';
import { buildFlashcardScheduleMap } from './flashcards-core.js';

const MONTHS_FULL = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

let _mounted = false;
let _isOpen = false;
let _viewYear = 0;
let _viewMonth = 0; // 0..11
let _selectedDateKey = null;
let _viewingOverdue = false;

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function ensureMounted() {
    if (_mounted && document.getElementById('void-schedule-overlay')) return;
    _mounted = true;
    const ov = document.createElement('div');
    ov.id = 'void-schedule-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'Study Schedule Calendar');
    ov.hidden = true;
    ov.innerHTML = `
        <div class="vsched-shell">
            <header class="vsched-head">
                <div class="vsched-title-grp">
                    <span class="vsched-kicker">VOID SCHEDULE</span>
                    <button type="button" class="vsched-overdue-pill" id="vsched-overdue-btn" hidden>OVERDUE · 0</button>
                </div>
                <div class="vsched-head-actions">
                    <button type="button" class="vsched-btn" id="vsched-today-btn">TODAY</button>
                    <button type="button" class="vsched-btn" id="vsched-close-btn">ESC</button>
                </div>
            </header>
            <div class="vsched-body">
                <section class="vsched-cal-pane">
                    <div class="vsched-month-bar">
                        <span class="vsched-month-lbl" id="vsched-month-lbl"></span>
                        <div class="vsched-nav-grp">
                            <button type="button" class="vsched-btn" id="vsched-prev-month" aria-label="Previous month">‹</button>
                            <button type="button" class="vsched-btn" id="vsched-next-month" aria-label="Next month">›</button>
                        </div>
                    </div>
                    <div class="vsched-weekdays">
                        <span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span><span>SUN</span>
                    </div>
                    <div class="vsched-grid" id="vsched-grid"></div>
                </section>
                <section class="vsched-inspector" id="vsched-inspector"></section>
            </div>
        </div>
    `;
    document.body.appendChild(ov);
    bindOverlayEvents(ov);
}

function getLiveScheduleIndex() {
    const todayKey = todayLocalKey();
    return buildScheduleIndex(
        AppState.studyTags || [],
        AppState.questionBank || [],
        todayKey,
        AppState.chubbyPractices || []
    );
}

export function refreshBadge() {
    if (typeof document === 'undefined') return;
    const badge = document.getElementById('hb-schedule-count');
    if (!badge) return;
    const idx = getLiveScheduleIndex();
    const fcSched = buildFlashcardScheduleMap(AppState.flashcards || [], idx.todayKey);
    const pending = idx.dueTodayCount + idx.overdueCount + (fcSched.dueTodayCount || 0);
    if (pending > 0) {
        badge.textContent = String(pending);
        badge.hidden = false;
    } else {
        badge.textContent = '0';
        badge.hidden = true;
    }
}

function renderCalendar() {
    const ov = document.getElementById('void-schedule-overlay');
    if (!ov) return;
    const idx = getLiveScheduleIndex();
    const todayKey = idx.todayKey;

    if (!_selectedDateKey) _selectedDateKey = todayKey;
    if (!_viewYear) {
        const d = parseDayKeyToNoonDate(_selectedDateKey) || new Date();
        _viewYear = d.getFullYear();
        _viewMonth = d.getMonth();
    }

    const overdueBtn = document.getElementById('vsched-overdue-btn');
    if (overdueBtn) {
        overdueBtn.hidden = idx.overdueCount === 0;
        overdueBtn.textContent = `OVERDUE · ${idx.overdueCount}`;
        overdueBtn.classList.toggle('is-active', _viewingOverdue);
    }

    const monthLbl = document.getElementById('vsched-month-lbl');
    if (monthLbl) {
        monthLbl.textContent = `${MONTHS_FULL[_viewMonth]} ${_viewYear}`;
    }

    const grid = document.getElementById('vsched-grid');
    if (grid) {
        const firstOfMonth = new Date(_viewYear, _viewMonth, 1, 12, 0, 0, 0);
        const mondayOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0 .. Sun=6
        const gridStart = new Date(_viewYear, _viewMonth, 1 - mondayOffset, 12, 0, 0, 0);

        const fcSched = buildFlashcardScheduleMap(AppState.flashcards || [], todayKey);
        const cells = [];
        for (let i = 0; i < 42; i++) {
            const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i, 12, 0, 0, 0);
            const key = formatDayKey(d);
            const inMonth = d.getMonth() === _viewMonth;
            const bucket = idx.byDate.get(key) || null;
            const fcDay = fcSched.byDate.get(key) || [];
            const isToday = key === todayKey;
            const isSel = !_viewingOverdue && key === _selectedDateKey;
            const isDone = Boolean(bucket && bucket.total > 0 && bucket.doneCount >= bucket.total && fcDay.length === 0);

            let footHtml = '';
            if ((bucket && bucket.total > 0) || fcDay.length > 0) {
                const pips = [
                    bucket && bucket.subjects.physics ? '<i class="vsched-pip is-p"></i>' : '',
                    bucket && bucket.subjects.chemistry ? '<i class="vsched-pip is-c"></i>' : '',
                    bucket && bucket.subjects.maths ? '<i class="vsched-pip is-m"></i>' : '',
                ].join('');
                const ratioTxt = bucket && bucket.total > 0
                    ? `${bucket.doneCount}/${bucket.total}${fcDay.length ? ` · ${fcDay.length}◈` : ''}`
                    : `${fcDay.length}◈`;
                footHtml = `
                    <div class="vsched-cell-foot">
                        <span class="vsched-pips">${pips}</span>
                        <span class="vsched-ratio">${ratioTxt}</span>
                    </div>`;
            }

            cells.push(`
                <button type="button"
                    class="vsched-cell${inMonth ? '' : ' is-out'}${isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}${isDone ? ' is-done' : ''}"
                    data-sched-date="${escapeHtml(key)}">
                    <span class="vsched-day-num">${d.getDate()}</span>
                    ${footHtml}
                </button>
            `);
        }
        grid.innerHTML = cells.join('');
    }

    renderInspector(idx);
}

function renderQuestionCardsHtml(entries, tagMap) {
    if (!entries || entries.length === 0) {
        return `<div class="vsched-empty">No questions scheduled for this day yet. Hold-select cards in Chubby, Chapter Bank, or Vault and tag them with e.g. "complete by tomorrow".</div>`;
    }
    return `<div class="sched-q-grid">${entries.map((entry, idx) => {
        const q = entry.question;
        const qid = entry.qid;
        const subj = normSubjKey(q.subject);
        const solved = isQuestionSolvedOrLogged(q);
        const snip = solved
            ? (truncateMathSafe(q.extractedText || q.mistakeNote || '', 160, { inlineOnly: true }) || `${q.chapter || 'Question'} · #${idx + 1}`)
            : formatLockedCardTitle({ chapterIndex: idx + 1 });
        const stags = tagMap.get(qid) || [];
        const chipsHtml = stags.slice(0, 3).map(t => {
            const schedCls = t.dueDate ? ' is-scheduled' : '';
            return `<span class="jmax-stag-chip${schedCls}">${t.dueDate ? '<span class="jmax-stag-dot"></span>' : ''}${escapeHtml(t.name)}</span>`;
        }).join('');
        return `
            <button type="button" class="sched-q-card${entry.done ? ' is-done' : ''}" data-open-sched-qid="${escapeHtml(qid)}" data-selectable-qid="${escapeHtml(qid)}">
                <div class="sched-q-top">
                    <span class="sched-q-chap"><span class="sched-q-dot is-${escapeHtml(subj)}"></span>${escapeHtml(q.chapter || 'General')}</span>
                    <span class="sched-q-state">${entry.done ? 'DONE' : 'DUE'}</span>
                </div>
                <div class="sched-q-snip">${escapeHtml(snip)}</div>
                ${chipsHtml ? `<div class="sched-q-tags">${chipsHtml}</div>` : ''}
            </button>
        `;
    }).join('')}</div>`;
}

function renderInspector(idx) {
    const insp = document.getElementById('vsched-inspector');
    if (!insp) return;
    const tagMap = buildQuestionTagMap(AppState.studyTags || []);

    if (_viewingOverdue) {
        const entries = idx.overdue.entries || [];
        const blitzIds = entries.map(e => e.qid);
        insp.innerHTML = `
            <div class="vsched-insp-head">
                <div>
                    <div class="vsched-insp-date">OVERDUE ROLLUP</div>
                    <div class="vsched-insp-sub">${entries.length} unfinished scheduled question${entries.length === 1 ? '' : 's'}</div>
                </div>
                <button type="button" class="vsched-btn is-primary" data-sched-blitz="${escapeHtml(blitzIds.join(','))}" ${blitzIds.length ? '' : 'disabled'}>▶ SESSION OVERDUE (${blitzIds.length})</button>
            </div>
            ${renderQuestionCardsHtml(entries, tagMap)}
        `;
        try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
        return;
    }

    const bucket = idx.byDate.get(_selectedDateKey) || null;
    const entries = bucket ? bucket.entries : [];
    const pendingIds = entries.filter(e => !e.done).map(e => e.qid);
    const allIds = entries.map(e => e.qid);
    const blitzIds = pendingIds.length > 0 ? pendingIds : allIds;

    const tagsHtml = (bucket && bucket.tags.length)
        ? `<div class="vsched-tag-strip">${bucket.tags.map(t => `
            <span class="vsched-tag-pill">
                <span>${escapeHtml(t.name)}</span>
                <button type="button" class="vsched-tag-mini-act" data-sched-bump="${escapeHtml(t.id)}" title="Move deadline +1 day">+1D</button>
                <button type="button" class="vsched-tag-mini-act" data-sched-unsched="${escapeHtml(t.id)}" title="Remove due date (keeps tag)">×</button>
            </span>`).join('')}</div>`
        : '';

    const fcSched = buildFlashcardScheduleMap(AppState.flashcards || [], idx.todayKey);
    const fcDayCards = fcSched.byDate.get(_selectedDateKey) || [];
    const fcDayBanner = fcDayCards.length > 0 ? `
        <div class="fc-route-banner" style="margin-bottom:10px;">
            <span>◈ ${fcDayCards.length} FLASHCARD${fcDayCards.length === 1 ? '' : 'S'} DUE ON ${escapeHtml(formatShortDateLabel(_selectedDateKey))}</span>
            <button type="button" class="vsched-btn is-primary" data-sched-study-fc="${escapeHtml(_selectedDateKey)}">▶ STUDY CARDS (${fcDayCards.length})</button>
        </div>` : '';

    insp.innerHTML = `
        <div class="vsched-insp-head">
            <div>
                <div class="vsched-insp-date">${escapeHtml(formatScheduleDayHeading(_selectedDateKey))}</div>
                <div class="vsched-insp-sub">${bucket ? `${bucket.doneCount}/${bucket.total} completed post-tag` : '0 scheduled'}${fcDayCards.length ? ` · ${fcDayCards.length} flashcards due` : ''}</div>
            </div>
            <button type="button" class="vsched-btn is-primary" data-sched-blitz="${escapeHtml(blitzIds.join(','))}" ${blitzIds.length ? '' : 'disabled'}>▶ SESSION DAY (${blitzIds.length})</button>
        </div>
        ${fcDayBanner}
        ${tagsHtml}
        ${renderQuestionCardsHtml(entries, tagMap)}
    `;
    try {
        insp.removeAttribute('data-math-rendered');
        if (typeof window !== 'undefined' && typeof window.processElementMath === 'function') window.processElementMath(insp);
    } catch (_) {}
    try { if (window.SelectionBar) window.SelectionBar.syncDomHighlights(); } catch (_) {}
}

function bindOverlayEvents(ov) {
    ov.addEventListener('click', async (e) => {
        if (e.target === ov) {
            close();
            return;
        }
        const closeBtn = e.target.closest('#vsched-close-btn');
        if (closeBtn) { close(); return; }

        const todayBtn = e.target.closest('#vsched-today-btn');
        if (todayBtn) {
            const tk = todayLocalKey();
            const d = parseDayKeyToNoonDate(tk) || new Date();
            _viewYear = d.getFullYear();
            _viewMonth = d.getMonth();
            _selectedDateKey = tk;
            _viewingOverdue = false;
            renderCalendar();
            return;
        }

        const prevBtn = e.target.closest('#vsched-prev-month');
        if (prevBtn) {
            _viewMonth -= 1;
            if (_viewMonth < 0) { _viewMonth = 11; _viewYear -= 1; }
            renderCalendar();
            return;
        }
        const nextBtn = e.target.closest('#vsched-next-month');
        if (nextBtn) {
            _viewMonth += 1;
            if (_viewMonth > 11) { _viewMonth = 0; _viewYear += 1; }
            renderCalendar();
            return;
        }

        const overdueBtn = e.target.closest('#vsched-overdue-btn');
        if (overdueBtn) {
            _viewingOverdue = !_viewingOverdue;
            renderCalendar();
            return;
        }

        const cell = e.target.closest('[data-sched-date]');
        if (cell) {
            _viewingOverdue = false;
            _selectedDateKey = cell.getAttribute('data-sched-date');
            renderCalendar();
            return;
        }

        const bumpBtn = e.target.closest('[data-sched-bump]');
        if (bumpBtn) {
            const tagId = bumpBtn.getAttribute('data-sched-bump');
            const tag = (AppState.studyTags || []).find(t => t && t.id === tagId);
            if (tag && tag.dueDate) {
                const nextDue = addDaysToKey(tag.dueDate, 1);
                AppState.studyTags = rescheduleStudyTag(AppState.studyTags, tagId, nextDue, Date.now());
                document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
                saveAllAsync().catch(() => {});
                await flushSaves().catch(() => {});
                renderCalendar();
            }
            return;
        }

        const unschedBtn = e.target.closest('[data-sched-unsched]');
        if (unschedBtn) {
            const tagId = unschedBtn.getAttribute('data-sched-unsched');
            AppState.studyTags = rescheduleStudyTag(AppState.studyTags, tagId, null, Date.now());
            document.dispatchEvent(new CustomEvent('jmax:study-tags-changed'));
            saveAllAsync().catch(() => {});
            await flushSaves().catch(() => {});
            renderCalendar();
            return;
        }

        const studyFcBtn = e.target.closest('[data-sched-study-fc]');
        if (studyFcBtn) {
            const dKey = studyFcBtn.getAttribute('data-sched-study-fc');
            const fcSched = buildFlashcardScheduleMap(AppState.flashcards || [], todayLocalKey());
            const cards = fcSched.byDate.get(dKey) || [];
            if (cards.length && window.Flashcards && typeof window.Flashcards.openReviewStage === 'function') {
                close();
                window.Flashcards.openReviewStage(cards, { title: `DUE ${formatShortDateLabel(dKey)}`, mode: 'SCHEDULED FSRS' });
            }
            return;
        }

        const blitzBtn = e.target.closest('[data-sched-blitz]');
        if (blitzBtn) {
            const raw = blitzBtn.getAttribute('data-sched-blitz') || '';
            const ids = raw.split(',').map(s => s.trim()).filter(Boolean);
            if (!ids.length) return;
            const title = _viewingOverdue
                ? `Overdue Blitz (${ids.length})`
                : `${formatShortDateLabel(_selectedDateKey)} Blitz (${ids.length})`;
            close();
            if (window.Chubby && typeof window.Chubby.openBlitzPreviewFromIds === 'function') {
                window.Chubby.openBlitzPreviewFromIds(ids, { title });
            } else {
                const q = (AppState.questionBank || []).find(item => item && String(item.id) === ids[0]);
                if (q && typeof window.startPracticeWithQuestion === 'function') {
                    window.startPracticeWithQuestion([q], 0);
                }
            }
            return;
        }

        const card = e.target.closest('[data-open-sched-qid]');
        if (card) {
            if (window.SelectionBar && window.SelectionBar.isActive()) return;
            const qid = card.getAttribute('data-open-sched-qid');
            const q = (AppState.questionBank || []).find(item => item && String(item.id) === qid);
            if (q && typeof window.startPracticeWithQuestion === 'function') {
                close();
                window.startPracticeWithQuestion([q], 0);
            }
        }
    });
}

export function open({ date = null } = {}) {
    ensureMounted();
    const target = (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) ? date : todayLocalKey();
    const d = parseDayKeyToNoonDate(target) || new Date();
    _selectedDateKey = target;
    _viewYear = d.getFullYear();
    _viewMonth = d.getMonth();
    _viewingOverdue = false;
    _isOpen = true;
    const ov = document.getElementById('void-schedule-overlay');
    if (ov) ov.hidden = false;
    renderCalendar();
}

export function close() {
    _isOpen = false;
    const ov = document.getElementById('void-schedule-overlay');
    if (ov) ov.hidden = true;
}

export function isOpen() {
    return _isOpen;
}

if (typeof document !== 'undefined') {
    const wireBtn = () => {
        const btn = document.getElementById('hb-schedule-btn');
        if (btn && !btn._vschedBound) {
            btn._vschedBound = true;
            btn.addEventListener('click', () => open());
        }
        refreshBadge();
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', wireBtn);
    } else {
        wireBtn();
    }
    window.addEventListener('load', refreshBadge);
    document.addEventListener('jmax:study-tags-changed', () => {
        refreshBadge();
        if (_isOpen) renderCalendar();
    });
    document.addEventListener('jmax:wipe', () => {
        refreshBadge();
        if (_isOpen) close();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && _isOpen) {
            if (window.SelectionBar && window.SelectionBar.isActive()) return;
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    }, true);
}

if (typeof window !== 'undefined') {
    window.VoidSchedule = {
        open,
        close,
        refreshBadge,
        isOpen,
    };
}
