/**
 * KONKOUR STUDY LOG · main.js
 * Phase 4 — Planner Module + Dashboard Upgrade
 *
 * Extends Phase 3 without removing any existing functionality.
 * Imports: db.js  (sessionDB, taskDB, utils)
 */

'use strict';

import { sessionDB, taskDB, utils } from './db.js';
import { initAnalysis, refreshAnalysis } from './analysis.js';
import { initReport, refreshReport } from './report.js';

/* ════════════════════════════════════════════════
   CONSTANTS
   ════════════════════════════════════════════════ */

const TAB_META = {
  dashboard: { title: 'داشبورد' },
  planner:   { title: 'برنامه‌ریز' },
  add:       { title: 'ثبت جلسه' },
  analysis:  { title: 'تحلیل' },
  history:   { title: 'تاریخچه' },
  report:    { title: 'گزارش' },
};

const ACTIVITY_LABEL = {
  study:  { fa: 'مطالعه',  icon: '📖' },
  review: { fa: 'مرور',    icon: '🔁' },
  test:   { fa: 'آزمون',   icon: '📝' },
  exam:   { fa: 'امتحان',  icon: '🏆' },
};

// Saturday-first Persian week
const WEEK_DAYS = [
  { key: 0, fa: 'شنبه',      short: 'ش' },
  { key: 1, fa: 'یکشنبه',    short: 'ی' },
  { key: 2, fa: 'دوشنبه',    short: 'د' },
  { key: 3, fa: 'سه‌شنبه',   short: 'س' },
  { key: 4, fa: 'چهارشنبه',  short: 'چ' },
  { key: 5, fa: 'پنجشنبه',   short: 'پ' },
  { key: 6, fa: 'جمعه',      short: 'ج' },
];

// JS getDay(): 0=Sun,1=Mon,...,6=Sat  →  map to our index (0=Sat..6=Fri)
function jsDayToPersianIdx(jsDay) {
  // Sat=6→0, Sun=0→1, Mon=1→2, Tue=2→3, Wed=3→4, Thu=4→5, Fri=5→6
  return (jsDay + 1) % 7;
}

/** Get the YYYY-MM-DD string for the day that is `offset` days from today. */
function dateForOffset(offset) {
  return utils.formatDate(Date.now() + offset * 86400_000);
}

/**
 * Get the YYYY-MM-DD dates for the current Persian week (Sat → Fri).
 * Returns array[7] indexed 0=Sat … 6=Fri.
 */
function getCurrentWeekDates() {
  const today = new Date();
  const persianIdx = jsDayToPersianIdx(today.getDay());
  // offset to Saturday of this week
  const satOffset = -persianIdx;
  return WEEK_DAYS.map((_, i) => dateForOffset(satOffset + i));
}

const SUBJECT_KEY     = 'konkour_subjects';
const NOTES_KEY       = 'konkour_weekly_notes';
const TOAST_DURATION  = 2800;

/* ════════════════════════════════════════════════
   MODULE STATE
   ════════════════════════════════════════════════ */

let subjects    = [];
let allSessions = [];
let allTasks    = [];          // in-memory task cache

let editingId       = null;
let deletingId      = null;
let deletingTaskId  = null;

let addActivityType  = '';
let editActivityType = '';

// Planner state
let plannerAddDay    = '';    // the day the add-form is targeting
let expandedDays     = new Set(); // which day sections are open

let _notesTimer      = null;

/* ════════════════════════════════════════════════
   DOM
   ════════════════════════════════════════════════ */

let navItems, screens, topbarTitle;
const $ = id => document.getElementById(id);

/* ════════════════════════════════════════════════
   SUBJECTS  (localStorage)
   ════════════════════════════════════════════════ */

function loadSubjects() {
  try {
    const raw = localStorage.getItem(SUBJECT_KEY);
    subjects  = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(subjects)) subjects = [];
  } catch { subjects = []; }
}

function saveSubjects() {
  try { localStorage.setItem(SUBJECT_KEY, JSON.stringify(subjects)); } catch {}
}

function addSubject(name) {
  const t = name.trim();
  if (!t) return false;
  if (subjects.some(s => s.toLowerCase() === t.toLowerCase())) return false;
  subjects.push(t);
  saveSubjects();
  return true;
}

function populateSubjectSelect(selectEl, selectedValue = '') {
  if (!selectEl) return;
  while (selectEl.options.length > 1) selectEl.remove(1);
  subjects.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    if (s === selectedValue) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

function syncAllSubjectDropdowns(selectedInAdd = '', selectedInEdit = '') {
  populateSubjectSelect($('f-subject'),               selectedInAdd);
  populateSubjectSelect($('history-filter-subject'),  '');
  populateSubjectSelect($('e-subject'),               selectedInEdit);
  populateSubjectSelect($('pt-subject'),              '');
}

/* ════════════════════════════════════════════════
   WEEKLY NOTES  (localStorage, auto-save)
   ════════════════════════════════════════════════ */

function loadWeeklyNotes() {
  try {
    const saved = localStorage.getItem(NOTES_KEY) ?? '';
    const ta = $('planner-weekly-notes');
    if (ta) ta.value = saved;
  } catch {}
}

function initWeeklyNotes() {
  const ta   = $('planner-weekly-notes');
  const lbl  = $('planner-notes-saved-label');
  if (!ta) return;

  loadWeeklyNotes();

  ta.addEventListener('input', () => {
    clearTimeout(_notesTimer);
    _notesTimer = setTimeout(() => {
      try { localStorage.setItem(NOTES_KEY, ta.value); } catch {}
      if (lbl) {
        lbl.style.display = 'inline';
        setTimeout(() => { lbl.style.display = 'none'; }, 1600);
      }
    }, 600);
  });
}

/* ════════════════════════════════════════════════
   TOAST
   ════════════════════════════════════════════════ */

let _toastTimer = null;

function showToast(message, type = '') {
  const el = $('add-toast');
  if (!el) return;
  el.textContent = message;
  el.className   = 'toast toast--visible' + (type ? ` toast--${type}` : '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('toast--visible'), TOAST_DURATION);
}

/* ════════════════════════════════════════════════
   NAVIGATION
   ════════════════════════════════════════════════ */

function navigateTo(tabId) {
  if (!TAB_META[tabId]) return;

  navItems.forEach(item => {
    const active = item.dataset.tab === tabId;
    item.classList.toggle('nav-item--active', active);
    item.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  screens.forEach(screen =>
    screen.classList.toggle('screen--active', screen.dataset.tab === tabId)
  );
  if (topbarTitle) topbarTitle.textContent = TAB_META[tabId].title;

  const scrollArea = $('screens');
  if (scrollArea) scrollArea.scrollTop = 0;

  if (tabId === 'history')   renderHistory();
  if (tabId === 'dashboard') renderDashboard();
  if (tabId === 'planner')   renderPlanner();
  if (tabId === 'analysis')  refreshAnalysis();
  if (tabId === 'report')    refreshReport();
}

function initBottomNav() {
  const nav = $('bottom-nav');
  if (!nav) return;
  nav.addEventListener('click', e => {
    const item = e.target.closest('.nav-item[data-tab]');
    if (item) navigateTo(item.dataset.tab);
  });
}

function initGotoLinks() {
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-goto]');
    if (!btn) return;
    if (TAB_META[btn.dataset.goto]) navigateTo(btn.dataset.goto);
  });
}

/* ════════════════════════════════════════════════
   ACTIVITY GRID  (shared helper)
   ════════════════════════════════════════════════ */

function initActivityGrid(gridId, onSelect, initial = '') {
  const grid = $(gridId);
  if (!grid) return;
  grid.querySelectorAll('.activity-btn').forEach(btn => {
    if (btn.dataset.value === initial) btn.classList.add('activity-btn--active');
    btn.addEventListener('click', () => {
      grid.querySelectorAll('.activity-btn').forEach(b => b.classList.remove('activity-btn--active'));
      btn.classList.add('activity-btn--active');
      onSelect(btn.dataset.value);
    });
  });
}

function setActivityGrid(gridId, value) {
  const grid = $(gridId);
  if (!grid) return;
  grid.querySelectorAll('.activity-btn').forEach(btn =>
    btn.classList.toggle('activity-btn--active', btn.dataset.value === value)
  );
}

/* ════════════════════════════════════════════════
   UI-ONLY TOGGLES  (Analysis / Report)
   ════════════════════════════════════════════════ */

function initPeriodToggle() {
  document.querySelectorAll('.period-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('period-btn--active'));
      btn.classList.add('period-btn--active');
    });
  });
}

function initReportTypeCards() {
  document.querySelectorAll('.report-type-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.report-type-card').forEach(c => c.classList.remove('report-type-card--active'));
      card.classList.add('report-type-card--active');
    });
  });
}

/* ════════════════════════════════════════════════
   FIELD HELPERS
   ════════════════════════════════════════════════ */

const setFieldError  = (id, msg) => { const e=$(id); if(e) e.textContent = msg; };
const clearFieldError= (id)      => { const e=$(id); if(e) e.textContent = ''; };
const setInputError  = (el, has) => el?.classList.toggle('is-error', has);

/* ════════════════════════════════════════════════
   ADD SESSION FORM  (unchanged from Phase 3)
   ════════════════════════════════════════════════ */

function initAddForm() {
  const updateDuration = () => {
    const s = $('f-start').value, e = $('f-end').value;
    const badge = $('duration-badge');
    if (!badge) return;
    if (s && e) {
      const m = utils.calculateDuration(s, e);
      badge.textContent = `مدت: ${utils.minutesToDisplay(m)}`;
      badge.classList.toggle('duration-badge--active', m > 0);
    } else {
      badge.textContent = 'مدت: —';
      badge.classList.remove('duration-badge--active');
    }
  };
  $('f-start')?.addEventListener('input', updateDuration);
  $('f-end')?.addEventListener('input',   updateDuration);

  initActivityGrid('activity-grid', val => {
    addActivityType = val;
    clearFieldError('err-activity');
    $('testcount-group')?.classList.toggle('hidden', val !== 'test' && val !== 'exam');
  });

  $('subject-add-btn')?.addEventListener('click', () => {
    $('new-subject-row').classList.remove('hidden');
    $('f-new-subject').focus();
  });
  $('subject-cancel-btn')?.addEventListener('click', () => {
    $('new-subject-row').classList.add('hidden');
    $('f-new-subject').value = '';
  });
  $('subject-confirm-btn')?.addEventListener('click', () => {
    const name = $('f-new-subject').value.trim();
    if (!name) return;
    const added = addSubject(name);
    syncAllSubjectDropdowns(name);
    $('new-subject-row').classList.add('hidden');
    $('f-new-subject').value = '';
    if (!added) showToast('این درس از قبل وجود دارد', 'error');
  });

  $('add-submit-btn')?.addEventListener('click', handleAddSubmit);
}

async function handleAddSubmit() {
  let valid = true;
  const subjectEl = $('f-subject'), topicEl = $('f-topic');
  const startEl   = $('f-start'),   endEl   = $('f-end');
  const subject   = subjectEl?.value?.trim();
  const topic     = topicEl?.value?.trim();
  const start     = startEl?.value, end = endEl?.value;

  if (!subject) { setFieldError('err-subject','درس را انتخاب کنید'); setInputError(subjectEl,true); valid=false; }
  else          { clearFieldError('err-subject'); setInputError(subjectEl,false); }
  if (!topic)   { setFieldError('err-topic','موضوع را وارد کنید');    setInputError(topicEl,true);  valid=false; }
  else          { clearFieldError('err-topic');  setInputError(topicEl,false); }
  if (!start)   { setFieldError('err-start','زمان شروع الزامی است');  setInputError(startEl,true);  valid=false; }
  else          { clearFieldError('err-start');  setInputError(startEl,false); }
  if (!end)     { setFieldError('err-end','زمان پایان الزامی است');   setInputError(endEl,true);    valid=false; }
  else          { clearFieldError('err-end');    setInputError(endEl,false); }
  if (!addActivityType) { setFieldError('err-activity','نوع فعالیت را انتخاب کنید'); valid=false; }
  else          { clearFieldError('err-activity'); }
  if (!valid) return;

  const btn = $('add-submit-btn');
  btn.classList.add('btn--loading');
  try {
    await sessionDB.addSession({
      subject, topic, startTime: start, endTime: end,
      activityType: addActivityType,
      testCount: (addActivityType==='test'||addActivityType==='exam')
        ? (parseInt($('f-testcount')?.value,10)||undefined) : undefined,
      note: $('f-note')?.value?.trim()||undefined,
      date: utils.formatDate(),
    });
    allSessions = await sessionDB.getAllSessions();
    showToast('جلسه با موفقیت ثبت شد ✓','success');
    resetAddForm();
    renderDashboard();
    refreshAnalysis(allSessions);
    refreshReport(allSessions, allTasks);
  } catch(err) {
    console.error('[AddSession]',err);
    showToast('خطا در ثبت جلسه. دوباره تلاش کن.','error');
  } finally { btn.classList.remove('btn--loading'); }
}

function resetAddForm() {
  $('f-subject').selectedIndex = 0;
  $('f-topic').value = $('f-start').value = $('f-end').value = '';
  $('f-testcount').value = $('f-note').value = '';
  addActivityType = '';
  $('duration-badge').textContent = 'مدت: —';
  $('duration-badge').classList.remove('duration-badge--active');
  $('testcount-group').classList.add('hidden');
  $('new-subject-row').classList.add('hidden');
  $('f-new-subject').value = '';
  document.querySelectorAll('#activity-grid .activity-btn')
    .forEach(b => b.classList.remove('activity-btn--active'));
  ['err-subject','err-topic','err-start','err-end','err-activity'].forEach(clearFieldError);
  ['f-subject','f-topic','f-start','f-end'].forEach(id => setInputError($(id),false));
}

/* ════════════════════════════════════════════════
   HISTORY  (unchanged from Phase 3)
   ════════════════════════════════════════════════ */

function renderHistory() {
  const list       = $('history-list');
  const searchVal  = $('history-search')?.value?.trim().toLowerCase() ?? '';
  const subjFilter = $('history-filter-subject')?.value ?? '';
  if (!list) return;

  let sessions = allSessions.filter(s => {
    if (subjFilter && s.subject !== subjFilter) return false;
    if (searchVal) {
      if (!`${s.subject} ${s.topic} ${s.note??''}`.toLowerCase().includes(searchVal)) return false;
    }
    return true;
  });

  if (!sessions.length) {
    list.innerHTML = `<div class="empty-state"><span class="empty-state__icon">🔍</span>
      <p class="empty-state__text">هیچ جلسه‌ای یافت نشد</p>
      <button class="btn btn--primary btn--sm empty-state__cta" data-goto="add">ثبت جلسه جدید</button></div>`;
    return;
  }

  const groups = new Map();
  sessions.forEach(s => {
    if (!groups.has(s.date)) groups.set(s.date, []);
    groups.get(s.date).push(s);
  });

  const html = [];
  groups.forEach((list_, date) => {
    html.push(`<span class="history-date-label">${formatDateLabel(date)}</span>`);
    list_.forEach(s => html.push(buildSessionCard(s)));
  });
  list.innerHTML = html.join('');

  list.querySelectorAll('.session-card__summary').forEach(summary =>
    summary.addEventListener('click', () =>
      summary.closest('.session-card').classList.toggle('session-card--open')
    )
  );
  list.querySelectorAll('[data-action="edit"]').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); openEditModal(btn.dataset.id); })
  );
  list.querySelectorAll('[data-action="delete"]').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); openDeleteModal(btn.dataset.id); })
  );
}

function formatDateLabel(dateStr) {
  const today     = utils.formatDate();
  const yesterday = utils.formatDate(Date.now() - 86400_000);
  if (dateStr === today)     return 'امروز';
  if (dateStr === yesterday) return 'دیروز';
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d)) return dateStr;
  const days = ['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
  return `${days[d.getDay()]} · ${d.getDate()} / ${d.getMonth()+1} / ${d.getFullYear()}`;
}

function buildSessionCard(s) {
  const act   = ACTIVITY_LABEL[s.activityType] ?? { fa: s.activityType, icon: '•' };
  const dur   = utils.minutesToDisplay(s.duration);
  const testRow = (s.activityType==='test'||s.activityType==='exam') && s.testCount!=null
    ? `<div class="detail-item"><div class="detail-item__label">تعداد سؤال</div><div class="detail-item__value">${s.testCount}</div></div>` : '';
  const noteRow = s.note ? `<div class="detail-note">${escapeHtml(s.note)}</div>` : '';

  return `<div class="session-card" data-id="${s.id}">
    <div class="session-card__summary">
      <div class="session-card__left">
        <div class="session-card__subject">${escapeHtml(s.subject)}</div>
        <div class="session-card__topic">${escapeHtml(s.topic)}</div>
      </div>
      <div class="session-card__right">
        <span class="session-card__duration">${dur}</span>
        <span class="session-card__time">${s.startTime} – ${s.endTime}</span>
        <span class="activity-tag activity-tag--${s.activityType}">${act.icon} ${act.fa}</span>
      </div>
      <svg class="session-card__chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>
    </div>
    <div class="session-card__detail">
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-item__label">درس</div><div class="detail-item__value">${escapeHtml(s.subject)}</div></div>
        <div class="detail-item"><div class="detail-item__label">موضوع</div><div class="detail-item__value">${escapeHtml(s.topic)}</div></div>
        <div class="detail-item"><div class="detail-item__label">شروع</div><div class="detail-item__value">${s.startTime}</div></div>
        <div class="detail-item"><div class="detail-item__label">پایان</div><div class="detail-item__value">${s.endTime}</div></div>
        <div class="detail-item"><div class="detail-item__label">مدت</div><div class="detail-item__value">${dur}</div></div>
        <div class="detail-item"><div class="detail-item__label">نوع فعالیت</div><div class="detail-item__value"><span class="activity-tag activity-tag--${s.activityType}">${act.icon} ${act.fa}</span></div></div>
        ${testRow}
      </div>
      ${noteRow}
      <div class="session-card__actions">
        <button class="btn btn--ghost btn--sm" data-action="edit" data-id="${s.id}" style="flex:1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          ویرایش
        </button>
        <button class="btn btn--danger btn--sm" data-action="delete" data-id="${s.id}" style="flex:1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
          حذف
        </button>
      </div>
    </div>
  </div>`;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function initHistoryFilters() {
  $('history-search')?.addEventListener('input',  renderHistory);
  $('history-filter-subject')?.addEventListener('change', renderHistory);
}

/* ════════════════════════════════════════════════
   EDIT MODAL  (unchanged from Phase 3)
   ════════════════════════════════════════════════ */

function initEditModal() {
  const backdrop  = $('edit-modal-backdrop');
  const closeModal = () => backdrop.classList.add('hidden');

  $('edit-modal-close')?.addEventListener('click',  closeModal);
  $('edit-modal-cancel')?.addEventListener('click', closeModal);
  backdrop?.addEventListener('click', e => { if(e.target===backdrop) closeModal(); });

  const calcEditDuration = () => {
    const s=$('e-start').value, e=$('e-end').value, badge=$('e-duration-badge');
    if(!badge) return;
    if(s&&e){ const m=utils.calculateDuration(s,e); badge.textContent=`مدت: ${utils.minutesToDisplay(m)}`; badge.classList.toggle('duration-badge--active',m>0); }
    else { badge.textContent='مدت: —'; badge.classList.remove('duration-badge--active'); }
  };
  $('e-start')?.addEventListener('input', calcEditDuration);
  $('e-end')?.addEventListener('input',   calcEditDuration);

  initActivityGrid('e-activity-grid', val => {
    editActivityType = val;
    clearFieldError('e-err-activity');
    $('e-testcount-group')?.classList.toggle('hidden', val!=='test'&&val!=='exam');
  });

  $('edit-modal-save')?.addEventListener('click', handleEditSave);
}

function openEditModal(id) {
  const session = allSessions.find(s => s.id === id);
  if (!session) return;
  editingId = id;
  editActivityType = session.activityType;
  populateSubjectSelect($('e-subject'), session.subject);
  $('e-topic').value = session.topic;
  $('e-start').value = session.startTime;
  $('e-end').value   = session.endTime;
  $('e-note').value  = session.note ?? '';
  if ($('e-testcount')) $('e-testcount').value = session.testCount ?? '';
  $('e-testcount-group')?.classList.toggle('hidden', session.activityType!=='test'&&session.activityType!=='exam');
  const badge = $('e-duration-badge');
  if(badge){ badge.textContent=`مدت: ${utils.minutesToDisplay(session.duration)}`; badge.classList.add('duration-badge--active'); }
  setActivityGrid('e-activity-grid', session.activityType);
  ['e-err-subject','e-err-topic','e-err-activity'].forEach(clearFieldError);
  $('edit-modal-backdrop').classList.remove('hidden');
}

async function handleEditSave() {
  if (!editingId) return;
  const subject = $('e-subject')?.value?.trim();
  const topic   = $('e-topic')?.value?.trim();
  let valid = true;
  if(!subject){ setFieldError('e-err-subject','درس را انتخاب کنید'); valid=false; }
  if(!topic)  { setFieldError('e-err-topic','موضوع را وارد کنید');   valid=false; }
  if(!editActivityType){ setFieldError('e-err-activity','نوع فعالیت الزامی است'); valid=false; }
  if(!valid) return;

  const saveBtn = $('edit-modal-save');
  saveBtn.classList.add('btn--loading');
  try {
    await sessionDB.updateSession(editingId, {
      subject, topic, startTime: $('e-start').value, endTime: $('e-end').value,
      activityType: editActivityType,
      testCount: (editActivityType==='test'||editActivityType==='exam')
        ? (parseInt($('e-testcount')?.value,10)||undefined) : undefined,
      note: $('e-note')?.value?.trim()||undefined,
    });
    allSessions = await sessionDB.getAllSessions();
    $('edit-modal-backdrop').classList.add('hidden');
    renderHistory();
    renderDashboard();
    refreshAnalysis(allSessions);
    refreshReport(allSessions, allTasks);
    showToast('جلسه ویرایش شد ✓','success');
  } catch(err) {
    console.error('[EditSession]',err);
    showToast('خطا در ویرایش جلسه','error');
  } finally { saveBtn.classList.remove('btn--loading'); editingId=null; }
}

/* ════════════════════════════════════════════════
   SESSION DELETE MODAL  (unchanged)
   ════════════════════════════════════════════════ */

function initDeleteModal() {
  const backdrop  = $('delete-modal-backdrop');
  const closeModal = () => { backdrop.classList.add('hidden'); deletingId=null; };
  $('delete-modal-cancel')?.addEventListener('click', closeModal);
  backdrop?.addEventListener('click', e => { if(e.target===backdrop) closeModal(); });

  $('delete-modal-confirm')?.addEventListener('click', async () => {
    if (!deletingId) return;
    const btn = $('delete-modal-confirm');
    btn.classList.add('btn--loading');
    try {
      await sessionDB.deleteSession(deletingId);
      allSessions = await sessionDB.getAllSessions();
      syncAllSubjectDropdowns();
      renderHistory();
      renderDashboard();
      refreshAnalysis(allSessions);
      refreshReport(allSessions, allTasks);
      showToast('جلسه حذف شد','');
    } catch(err) { console.error('[DeleteSession]',err); showToast('خطا در حذف جلسه','error'); }
    finally { btn.classList.remove('btn--loading'); closeModal(); }
  });
}

function openDeleteModal(id) {
  deletingId = id;
  $('delete-modal-backdrop').classList.remove('hidden');
}

/* ════════════════════════════════════════════════
   PLANNER — TASK ADD FORM
   ════════════════════════════════════════════════ */

function initPlannerAddForm() {
  // Planner new-subject inline flow
  $('pt-subject-add-btn')?.addEventListener('click', () => {
    $('pt-new-subject-row').classList.remove('hidden');
    $('pt-new-subject').focus();
  });
  $('pt-subject-cancel-btn')?.addEventListener('click', () => {
    $('pt-new-subject-row').classList.add('hidden');
    $('pt-new-subject').value = '';
  });
  $('pt-subject-confirm-btn')?.addEventListener('click', () => {
    const name = $('pt-new-subject').value.trim();
    if (!name) return;
    const added = addSubject(name);
    syncAllSubjectDropdowns();
    populateSubjectSelect($('pt-subject'), name);
    $('pt-new-subject-row').classList.add('hidden');
    $('pt-new-subject').value = '';
    if (!added) showToast('این درس از قبل وجود دارد','error');
  });

  $('pt-save-btn')?.addEventListener('click',   handlePlannerAddSave);
  $('pt-cancel-btn')?.addEventListener('click',  closePlannerAddForm);
}

function openPlannerAddForm(day) {
  plannerAddDay = day;
  const card = $('planner-add-card');
  const title = $('planner-add-card-title');
  if (!card) return;

  // Reset fields
  $('pt-subject').selectedIndex = 0;
  populateSubjectSelect($('pt-subject'), '');
  $('pt-topic').value = '';
  $('pt-new-subject-row').classList.add('hidden');
  $('pt-new-subject').value = '';
  clearFieldError('pt-err-subject');
  clearFieldError('pt-err-topic');

  // Set title
  const dayInfo = WEEK_DAYS.find(d => {
    const weekDates = getCurrentWeekDates();
    return weekDates[d.key] === day;
  }) || WEEK_DAYS[0];
  if (title) title.textContent = `افزودن وظیفه — ${dayInfo.fa}`;

  card.classList.remove('hidden');

  // Scroll into view
  setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
}

function closePlannerAddForm() {
  $('planner-add-card')?.classList.add('hidden');
  plannerAddDay = '';
}

async function handlePlannerAddSave() {
  const subject = $('pt-subject')?.value?.trim();
  const topic   = $('pt-topic')?.value?.trim();
  let valid = true;

  if (!subject) { setFieldError('pt-err-subject','درس را انتخاب کنید'); valid = false; }
  else          { clearFieldError('pt-err-subject'); }
  if (!topic)   { setFieldError('pt-err-topic','موضوع را وارد کنید');   valid = false; }
  else          { clearFieldError('pt-err-topic'); }
  if (!valid)   return;

  const btn = $('pt-save-btn');
  btn.classList.add('btn--loading');
  try {
    await taskDB.addTask({ day: plannerAddDay, subject, topic });
    allTasks = await taskDB.getAllTasks();
    closePlannerAddForm();
    renderPlanner();
    renderDashboard();
    refreshReport(allSessions, allTasks);
    showToast('وظیفه اضافه شد ✓','success');
  } catch(err) {
    console.error('[AddTask]',err);
    showToast('خطا در افزودن وظیفه','error');
  } finally { btn.classList.remove('btn--loading'); }
}

/* ════════════════════════════════════════════════
   PLANNER — TASK DELETE MODAL
   ════════════════════════════════════════════════ */

function initTaskDeleteModal() {
  const backdrop   = $('task-delete-modal-backdrop');
  const closeModal = () => { backdrop.classList.add('hidden'); deletingTaskId = null; };

  $('task-delete-modal-cancel')?.addEventListener('click', closeModal);
  backdrop?.addEventListener('click', e => { if(e.target===backdrop) closeModal(); });

  $('task-delete-modal-confirm')?.addEventListener('click', async () => {
    if (!deletingTaskId) return;
    const btn = $('task-delete-modal-confirm');
    btn.classList.add('btn--loading');
    try {
      await taskDB.deleteTask(deletingTaskId);
      allTasks = await taskDB.getAllTasks();
      renderPlanner();
      renderDashboard();
      refreshReport(allSessions, allTasks);
      showToast('وظیفه حذف شد','');
    } catch(err) {
      console.error('[DeleteTask]',err);
      showToast('خطا در حذف وظیفه','error');
    } finally { btn.classList.remove('btn--loading'); closeModal(); }
  });
}

function openTaskDeleteModal(id) {
  deletingTaskId = id;
  $('task-delete-modal-backdrop').classList.remove('hidden');
}

/* ════════════════════════════════════════════════
   PLANNER — MAIN RENDER
   ════════════════════════════════════════════════ */

async function renderPlanner() {
  const weekDates = getCurrentWeekDates();  // [0]=Sat .. [6]=Fri

  /* ── Week summary bar ── */
  const weekBar = $('planner-week-bar');
  if (weekBar) {
    weekBar.innerHTML = WEEK_DAYS.map((day, idx) => {
      const date       = weekDates[idx];
      const dayTasks   = allTasks.filter(t => t.day === date);
      const done       = dayTasks.filter(t => t.status === 'done').length;
      const total      = dayTasks.length;
      const today      = date === utils.formatDate();
      const hasAny     = total > 0;
      return `<button
        class="week-day-chip${today ? ' week-day-chip--today' : ''}${hasAny ? ' week-day-chip--has-tasks' : ''}"
        data-planner-day="${date}"
        title="${day.fa} · ${date}"
      >
        <span class="week-day-chip__short">${day.short}</span>
        ${hasAny ? `<span class="week-day-chip__count">${done}/${total}</span>` : ''}
      </button>`;
    }).join('');

    weekBar.querySelectorAll('[data-planner-day]').forEach(btn => {
      btn.addEventListener('click', () => {
        const date = btn.dataset.plannerDay;
        if (expandedDays.has(date)) expandedDays.delete(date);
        else expandedDays.add(date);
        renderPlannerDaysList(weekDates);
      });
    });
  }

  renderPlannerDaysList(weekDates);
}

function renderPlannerDaysList(weekDates) {
  const container = $('planner-days-list');
  if (!container) return;

  const today = utils.formatDate();

  const html = WEEK_DAYS.map((day, idx) => {
    const date       = weekDates[idx];
    const dayTasks   = allTasks.filter(t => t.day === date)
                               .sort((a,b) => a.createdAt.localeCompare(b.createdAt));
    const done       = dayTasks.filter(t => t.status === 'done').length;
    const total      = dayTasks.length;
    const isToday    = date === today;
    const isExpanded = expandedDays.has(date) || isToday;

    const taskRows = dayTasks.length > 0
      ? dayTasks.map(t => buildTaskRow(t)).join('')
      : `<div class="task-empty">وظیفه‌ای برای این روز ثبت نشده</div>`;

    return `
      <div class="planner-day-section${isToday ? ' planner-day-section--today' : ''}${isExpanded ? ' planner-day-section--open' : ''}" data-day="${date}">
        <div class="planner-day-header" data-toggle-day="${date}">
          <div class="planner-day-header__left">
            <span class="planner-day-header__name">${day.fa}</span>
            ${isToday ? '<span class="planner-day-badge">امروز</span>' : ''}
            ${total > 0 ? `<span class="planner-day-header__count">${done}/${total}</span>` : ''}
          </div>
          <div class="planner-day-header__right">
            <button class="planner-add-task-btn" data-add-day="${date}" title="افزودن وظیفه">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
            <svg class="planner-day-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
        </div>
        <div class="planner-day-body">
          ${taskRows}
        </div>
      </div>`;
  }).join('');

  container.innerHTML = html;

  /* ── Attach events ── */

  // Toggle expand/collapse
  container.querySelectorAll('[data-toggle-day]').forEach(header => {
    header.addEventListener('click', e => {
      if (e.target.closest('[data-add-day]')) return; // don't toggle when clicking +
      const date = header.dataset.toggleDay;
      const section = container.querySelector(`.planner-day-section[data-day="${date}"]`);
      if (!section) return;
      const isOpen = section.classList.toggle('planner-day-section--open');
      if (isOpen) expandedDays.add(date);
      else        expandedDays.delete(date);
    });
  });

  // + add button
  container.querySelectorAll('[data-add-day]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      openPlannerAddForm(btn.dataset.addDay);
    });
  });

  // Toggle task done / pending
  container.querySelectorAll('[data-task-toggle]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.taskToggle;
      try {
        await taskDB.toggleTaskStatus(id);
        allTasks = await taskDB.getAllTasks();
        renderPlanner();
        renderDashboard();
        refreshReport(allSessions, allTasks);
      } catch(err) { console.error('[ToggleTask]',err); }
    });
  });

  // Delete task
  container.querySelectorAll('[data-task-delete]').forEach(btn => {
    btn.addEventListener('click', () => openTaskDeleteModal(btn.dataset.taskDelete));
  });
}

function buildTaskRow(task) {
  const isDone = task.status === 'done';
  return `
    <div class="task-row${isDone ? ' task-row--done' : ''}" data-task-id="${task.id}">
      <button class="task-toggle-btn" data-task-toggle="${task.id}" title="${isDone ? 'علامت‌گذاری به‌عنوان ناتمام' : 'علامت‌گذاری به‌عنوان انجام‌شده'}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          ${isDone
            ? '<circle cx="12" cy="12" r="10" fill="var(--teal)" stroke="var(--teal)"/><polyline points="8 12 11 15 16 9" stroke="white" stroke-width="2.2"/>'
            : '<circle cx="12" cy="12" r="10"/>'}
        </svg>
      </button>
      <div class="task-row__body">
        <span class="task-row__subject">${escapeHtml(task.subject)}</span>
        <span class="task-row__topic">${escapeHtml(task.topic)}</span>
      </div>
      <button class="task-delete-btn" data-task-delete="${task.id}" title="حذف وظیفه">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
      </button>
    </div>`;
}

/* ════════════════════════════════════════════════
   DASHBOARD  (Phase 4 upgrade)
   ════════════════════════════════════════════════ */

async function renderDashboard() {
  const today = utils.formatDate();

  /* ── Sessions ── */
  const todaySessions = allSessions
    .filter(s => s.date === today)
    .sort((a, b) => b.startTime.localeCompare(a.startTime)); // newest first

  const todayMins  = todaySessions.reduce((acc, s) => acc + (s.duration || 0), 0);
  const todayTests = todaySessions
    .filter(s => s.activityType === 'test' || s.activityType === 'exam')
    .reduce((acc, s) => acc + (s.testCount || 0), 0);

  /* ── Tasks ── */
  const todayTasks   = allTasks.filter(t => t.day === today);
  const doneTasks    = todayTasks.filter(t => t.status === 'done').length;
  const pendingTasks = todayTasks.filter(t => t.status === 'pending');

  /* ── Streak ── */
  const streak = calcStreak(allSessions);

  /* ── Set KPI values ── */
  const set = (id, val) => { const e=$(id); if(e) e.textContent = val; };

  set('dash-streak',     streak);
  set('dash-today',      todayMins ? utils.minutesToDisplay(todayMins) : '—');
  set('dash-tests',      todayTests > 0 ? todayTests : '—');

  // Task KPI: "done / total"
  const taskTotal = todayTasks.length;
  set('dash-tasks-done',  taskTotal > 0 ? `${doneTasks}/${taskTotal}` : '—');
  set('dash-tasks-label', 'وظایف امروز');

  /* ── Pending tasks card ── */
  const pendingEl = $('dash-pending-tasks');
  if (pendingEl) {
    if (pendingTasks.length === 0) {
      pendingEl.innerHTML = todayTasks.length === 0
        ? `<div class="empty-state"><span class="empty-state__icon">🗓</span><p class="empty-state__text">برنامه‌ای برای امروز ثبت نشده</p></div>`
        : `<div class="empty-state"><span class="empty-state__icon">🎉</span><p class="empty-state__text">همه وظایف امروز انجام شد!</p></div>`;
    } else {
      pendingEl.innerHTML = pendingTasks.map(t => `
        <div class="dash-task-row">
          <span class="dash-task-dot"></span>
          <div class="dash-task-body">
            <span class="dash-task-subject">${escapeHtml(t.subject)}</span>
            <span class="dash-task-topic">${escapeHtml(t.topic)}</span>
          </div>
          <button class="dash-task-done-btn" data-task-toggle="${t.id}" title="انجام شد">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
        </div>`).join('');

      // Quick-toggle from dashboard
      pendingEl.querySelectorAll('[data-task-toggle]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await taskDB.toggleTaskStatus(btn.dataset.taskToggle);
            allTasks = await taskDB.getAllTasks();
            renderDashboard();
            refreshReport(allSessions, allTasks);
            if ($('screen-planner').classList.contains('screen--active')) renderPlanner();
          } catch(err) { console.error('[DashToggleTask]',err); }
        });
      });
    }
  }

  /* ── Mini timeline: today's sessions, newest first, max 5 ── */
  const timelineEl = $('dash-timeline');
  if (timelineEl) {
    const top5 = todaySessions.slice(0, 5);
    if (top5.length === 0) {
      timelineEl.innerHTML = `<div class="empty-state"><span class="empty-state__icon">📖</span><p class="empty-state__text">هنوز جلسه‌ای امروز ثبت نشده</p></div>`;
    } else {
      const DOT = { study:'var(--accent)', review:'var(--teal)', test:'var(--amber)', exam:'var(--rose)' };
      timelineEl.innerHTML = top5.map(s => `
        <div class="timeline-row">
          <div class="timeline-row__time">
            <span>${s.startTime}</span>
            <span class="timeline-row__time-sep">–</span>
            <span>${s.endTime}</span>
          </div>
          <div class="timeline-row__dot" style="background:${DOT[s.activityType]||'var(--text-muted)'}"></div>
          <div class="timeline-row__body">
            <span class="timeline-row__subject">${escapeHtml(s.subject)}</span>
            <span class="timeline-row__topic">${escapeHtml(s.topic)}</span>
          </div>
          <span class="timeline-row__dur">${utils.minutesToDisplay(s.duration)}</span>
        </div>`).join('');
    }
  }
}

function calcStreak(sessions) {
  if (!sessions.length) return 0;
  const days = new Set(sessions.map(s => s.date));
  let streak = 0, cursor = Date.now();
  while (true) {
    const d = utils.formatDate(cursor);
    if (days.has(d)) { streak++; cursor -= 86400_000; }
    else break;
  }
  return streak;
}

/* ════════════════════════════════════════════════
   BOOT
   ════════════════════════════════════════════════ */

async function init() {
  navItems    = document.querySelectorAll('.nav-item[data-tab]');
  screens     = document.querySelectorAll('.screen[data-tab]');
  topbarTitle = $('topbar-title');

  initBottomNav();
  initGotoLinks();
  initReportTypeCards();

  loadSubjects();
  syncAllSubjectDropdowns();

  initAddForm();
  initHistoryFilters();
  initEditModal();
  initDeleteModal();

  initPlannerAddForm();
  initTaskDeleteModal();
  initWeeklyNotes();

  // Expand today's day in planner by default
  expandedDays.add(utils.formatDate());

  try {
    [allSessions, allTasks] = await Promise.all([
      sessionDB.getAllSessions(),
      taskDB.getAllTasks(),
    ]);
  } catch(err) {
    console.error('[Init] DB load error:', err);
    allSessions = [];
    allTasks    = [];
  }

  // Analysis module — init after sessions are loaded
  initAnalysis(allSessions, utils);

  // Report module — init after both sessions and tasks are loaded
  initReport(allSessions, allTasks, utils);

  navigateTo('dashboard');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
