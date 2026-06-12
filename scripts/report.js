/**
 * KONKOUR STUDY LOG · report.js
 * Phase 6 — Report Module
 *
 * Responsibilities:
 *   - User name persistence (localStorage)
 *   - Date selection → auto-render preview
 *   - Read-only preview: header, KPIs, timeline, tasks, sessions
 *   - PDF export via jsPDF (RTL, multi-page, no clipping)
 *
 * Public API:
 *   initReport(sessions, tasks, utilsRef)
 *   refreshReport(sessions, tasks)
 */

'use strict';

/* ════════════════════════════════════════════════
   CONSTANTS
   ════════════════════════════════════════════════ */

const USER_NAME_KEY = 'konkour_user_name';

const ACTIVITY_FA = {
  study:  'مطالعه',
  review: 'مرور',
  test:   'آزمون',
  exam:   'امتحان',
};

/* ════════════════════════════════════════════════
   MODULE STATE
   ════════════════════════════════════════════════ */

let _sessions = [];
let _tasks    = [];
let _utils    = null;
let _date     = '';
let _hasData  = false;

/* ════════════════════════════════════════════════
   DOM SHORTCUT
   ════════════════════════════════════════════════ */

const $  = id => document.getElementById(id);
const esc = str => String(str || '')
  .replace(/&/g,'&amp;').replace(/</g,'&lt;')
  .replace(/>/g,'&gt;').replace(/"/g,'&quot;');

/* ════════════════════════════════════════════════
   USER NAME
   ════════════════════════════════════════════════ */

function loadName() {
  return (localStorage.getItem(USER_NAME_KEY) || '').trim();
}

function saveName(name) {
  localStorage.setItem(USER_NAME_KEY, name.trim());
}

function renderNameUI() {
  const name       = loadName();
  const displayRow = $('rp-name-display');
  const inputRow   = $('rp-name-input-row');
  const nameText   = $('rp-name-text');

  if (name) {
    displayRow.classList.remove('hidden');
    inputRow.classList.add('hidden');
    if (nameText) nameText.textContent = name;
  } else {
    displayRow.classList.add('hidden');
    inputRow.classList.remove('hidden');
  }
}

function initNameUI() {
  const saveBtn  = $('rp-name-save-btn');
  const editBtn  = $('rp-name-edit-btn');
  const inputEl  = $('rp-name-input');
  const inputRow = $('rp-name-input-row');
  const display  = $('rp-name-display');
  const nameText = $('rp-name-text');

  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const val = (inputEl ? inputEl.value : '').trim();
      if (!val) return;
      saveName(val);
      if (nameText) nameText.textContent = val;
      display.classList.remove('hidden');
      inputRow.classList.add('hidden');
      if (_hasData) renderPreview();
    });
  }

  if (editBtn) {
    editBtn.addEventListener('click', () => {
      const cur = loadName();
      if (inputEl) inputEl.value = cur;
      display.classList.add('hidden');
      inputRow.classList.remove('hidden');
      if (inputEl) inputEl.focus();
    });
  }

  if (inputEl) {
    inputEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && saveBtn) saveBtn.click();
    });
  }
}

/* ════════════════════════════════════════════════
   DATE SELECTOR
   ════════════════════════════════════════════════ */

function initDatePicker() {
  const input = $('rp-date-input');
  if (!input) return;

  _date = _utils.formatDate();
  input.value = _date;
  input.max   = _date;

  input.addEventListener('change', () => {
    _date = input.value;
    renderPreview();
  });
}

/* ════════════════════════════════════════════════
   DATA HELPERS
   ════════════════════════════════════════════════ */

function getSessionsForDate(date) {
  return _sessions
    .filter(s => s.date === date)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function getTasksForDate(date) {
  return _tasks.filter(t => t.day === date);
}

function minsToStr(m) {
  if (!m || m <= 0) return '۰ دقیقه';
  const h = Math.floor(m / 60), rem = m % 60;
  if (h && rem) return h + 'h ' + rem + 'm';
  if (h)        return h + 'h';
  return rem + 'm';
}

function humanDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return dateStr;
  const days = ['یکشنبه','دوشنبه','سه\u200cشنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
  return days[d.getDay()] + '  ' + d.getDate() + '/' + (d.getMonth()+1) + '/' + d.getFullYear();
}

/* ════════════════════════════════════════════════
   PREVIEW RENDERER
   ════════════════════════════════════════════════ */

function renderPreview() {
  if (!_date) return;

  const sessions  = getSessionsForDate(_date);
  const tasks     = getTasksForDate(_date);
  const emptyEl   = $('rp-empty');
  const contentEl = $('rp-content');
  const exportBtn = $('rp-export-btn');

  _hasData = sessions.length > 0 || tasks.length > 0;

  if (!_hasData) {
    if (emptyEl)   emptyEl.classList.remove('hidden');
    if (contentEl) contentEl.classList.add('hidden');
    if (exportBtn) exportBtn.disabled = true;
    return;
  }

  if (emptyEl)   emptyEl.classList.add('hidden');
  if (contentEl) contentEl.classList.remove('hidden');
  if (exportBtn) exportBtn.disabled = false;

  /* 1. Header */
  const name = loadName() || '—';
  const hdrName = $('rp-hdr-name');
  const hdrDate = $('rp-hdr-date');
  if (hdrName) hdrName.textContent = name;
  if (hdrDate) hdrDate.textContent = humanDate(_date);

  /* 2. KPIs */
  const totalMins  = sessions.reduce((a, s) => a + (s.duration || 0), 0);
  const totalTests = sessions
    .filter(s => s.activityType === 'test' || s.activityType === 'exam')
    .reduce((a, s) => a + (s.testCount || 0), 0);

  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('rp-kpi-time',     minsToStr(totalMins));
  set('rp-kpi-tests',    totalTests > 0 ? String(totalTests) : '—');
  set('rp-kpi-sessions', String(sessions.length));

  /* 3. Timeline */
  const timelineEl = $('rp-timeline');
  if (timelineEl) {
    if (!sessions.length) {
      timelineEl.innerHTML = '<p class="rp-no-data">جلسه\u200cای ثبت نشده</p>';
    } else {
      timelineEl.innerHTML = sessions.map((s, i) =>
        '<div class="rp-timeline-row">' +
          '<div class="rp-timeline-marker">' +
            '<div class="rp-timeline-dot"></div>' +
            (i < sessions.length - 1 ? '<div class="rp-timeline-line"></div>' : '') +
          '</div>' +
          '<div class="rp-timeline-body">' +
            '<span class="rp-timeline-time">' + esc(s.startTime) + ' \u2013 ' + esc(s.endTime) + '</span>' +
            '<span class="rp-timeline-subject">' + esc(s.subject) + '</span>' +
            '<span class="rp-timeline-topic">' + esc(s.topic) + '</span>' +
          '</div>' +
        '</div>'
      ).join('');
    }
  }

  /* 4. Planner tasks */
  const tasksEl = $('rp-tasks');
  if (tasksEl) {
    if (!tasks.length) {
      tasksEl.innerHTML = '<p class="rp-no-data">وظیفه\u200cای برای این روز ثبت نشده</p>';
    } else {
      const done    = tasks.filter(t => t.status === 'done');
      const pending = tasks.filter(t => t.status === 'pending');

      const renderGroup = (list, label, cls) => {
        if (!list.length) return '';
        return '<div class="rp-task-group">' +
          '<span class="rp-task-group__label ' + cls + '">' + label + ' (' + list.length + ')</span>' +
          list.map(t =>
            '<div class="rp-task-row rp-task-row--' + t.status + '">' +
              '<span class="rp-task-status-icon">' + (t.status === 'done' ? '✓' : '○') + '</span>' +
              '<div class="rp-task-body">' +
                '<span class="rp-task-subject">' + esc(t.subject) + '</span>' +
                '<span class="rp-task-topic">' + esc(t.topic) + '</span>' +
              '</div>' +
            '</div>'
          ).join('') +
        '</div>';
      };

      tasksEl.innerHTML =
        renderGroup(done,    'انجام\u200cشده',  'rp-task-group__label--done') +
        renderGroup(pending, 'باقی\u200cمانده', 'rp-task-group__label--pending');
    }
  }

  /* 5. Session details */
  const sessionsEl = $('rp-sessions');
  if (sessionsEl) {
    if (!sessions.length) {
      sessionsEl.innerHTML = '<p class="rp-no-data">جلسه\u200cای ثبت نشده</p>';
    } else {
      sessionsEl.innerHTML = sessions.map(s => {
        const act  = ACTIVITY_FA[s.activityType] || s.activityType;
        const tc   = (s.activityType === 'test' || s.activityType === 'exam') && s.testCount
          ? '<span class="rp-session-badge rp-session-badge--test">' + s.testCount + ' سؤال</span>' : '';
        return '<div class="rp-session-card">' +
          '<div class="rp-session-card__header">' +
            '<div class="rp-session-card__title">' +
              '<span class="rp-session-subject">' + esc(s.subject) + '</span>' +
              '<span class="rp-session-topic">' + esc(s.topic) + '</span>' +
            '</div>' +
            '<div class="rp-session-card__meta">' +
              '<span class="rp-session-badge rp-session-badge--act rp-session-badge--' + s.activityType + '">' + act + '</span>' +
              tc +
            '</div>' +
          '</div>' +
          '<div class="rp-session-card__footer">' +
            '<span class="rp-session-time">' + esc(s.startTime) + ' \u2013 ' + esc(s.endTime) + '</span>' +
            '<span class="rp-session-dur">' + minsToStr(s.duration) + '</span>' +
          '</div>' +
        '</div>';
      }).join('');
    }
  }
}

/* ════════════════════════════════════════════════
   PDF EXPORT  (jsPDF)
   ════════════════════════════════════════════════ */

function exportPDF() {
  if (!_hasData || !_date) return;

  var jsPDFCtor = (window.jspdf && window.jspdf.jsPDF) || window.jsPDF;
  if (!jsPDFCtor) { console.error('[Report] jsPDF not available'); return; }

  var sessions = getSessionsForDate(_date);
  var tasks    = getTasksForDate(_date);
  var name     = loadName() || '—';

  var doc = new jsPDFCtor({ orientation: 'p', unit: 'mm', format: 'a4' });

  /* Page geometry */
  var PW = 210, PH = 297, ML = 15, MR = 15, MT = 18, MB = 18;
  var CW = PW - ML - MR;

  /* Colour palette (dark theme) */
  var C = {
    bg:      [13,  15,  20],
    card:    [24,  28,  38],
    accent:  [108, 99,  255],
    teal:    [56,  217, 192],
    amber:   [240, 160, 32],
    rose:    [255, 107, 138],
    text:    [236, 238, 244],
    textSec: [139, 146, 168],
    textMut: [85,  94,  120],
    border:  [31,  36,  54],
  };

  var cy = MT;

  function newPage() {
    doc.addPage();
    /* Repaint background on new page */
    doc.setFillColor.apply(doc, C.bg);
    doc.rect(0, 0, PW, PH, 'F');
    cy = MT;
  }

  function chk(need) { if (cy + need > PH - MB) newPage(); }

  function fillRect(x, y, w, h, col) {
    doc.setFillColor.apply(doc, col);
    doc.rect(x, y, w, h, 'F');
  }

  function tR(txt, x, y) { doc.text(String(txt || ''), x, y, { align: 'right' }); }
  function tL(txt, x, y) { doc.text(String(txt || ''), x, y, { align: 'left'  }); }

  function sectionTitle(label) {
    chk(12);
    cy += 3;
    fillRect(ML, cy, CW, 7, C.card);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor.apply(doc, C.accent);
    tR(label, ML + CW - 3, cy + 5);
    cy += 11;
  }

  /* ── Full-page dark background (page 1) ── */
  fillRect(0, 0, PW, PH, C.bg);

  /* ── Header band ── */
  fillRect(0, 0, PW, 30, C.card);

  /* Logo */
  doc.setFillColor.apply(doc, C.accent);
  doc.circle(ML + 6, 15, 5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  tL('K', ML + 3.8, 17.5);

  /* Title */
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor.apply(doc, C.text);
  tR('گزارش مطالعه روزانه', ML + CW, 13);

  /* Name + date */
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor.apply(doc, C.textSec);
  tR(name, ML + CW, 21);
  tR(humanDate(_date), ML + CW, 27);

  cy = 38;

  /* ── KPI row ── */
  var totalMins  = sessions.reduce(function(a,s){ return a + (s.duration||0); }, 0);
  var totalTests = sessions
    .filter(function(s){ return s.activityType==='test'||s.activityType==='exam'; })
    .reduce(function(a,s){ return a + (s.testCount||0); }, 0);

  var kpiW = (CW - 6) / 3;
  var kpis = [
    [minsToStr(totalMins), 'زمان مطالعه',  C.accent],
    [totalTests > 0 ? String(totalTests) : '—', 'سؤال آزمون', C.teal],
    [String(sessions.length), 'جلسه',        C.amber],
  ];
  kpis.forEach(function(kpi, i) {
    var kx = ML + i * (kpiW + 3);
    fillRect(kx, cy, kpiW, 16, C.card);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor.apply(doc, kpi[2]);
    tR(kpi[0], kx + kpiW - 3, cy + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor.apply(doc, C.textSec);
    tR(kpi[1], kx + kpiW - 3, cy + 14);
  });
  cy += 22;

  /* ── Timeline ── */
  if (sessions.length > 0) {
    sectionTitle('خط زمانی جلسات');
    sessions.forEach(function(s, i) {
      chk(14);
      /* connector dot */
      doc.setFillColor.apply(doc, C.accent);
      doc.circle(ML + CW - 3, cy + 2.5, 1.8, 'F');
      if (i < sessions.length - 1) {
        doc.setDrawColor.apply(doc, C.border);
        doc.setLineWidth(0.35);
        doc.line(ML + CW - 3, cy + 4.3, ML + CW - 3, cy + 13);
      }
      /* time */
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor.apply(doc, C.textMut);
      tR(s.startTime + ' \u2013 ' + s.endTime, ML + CW - 7, cy + 3.5);
      /* subject */
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor.apply(doc, C.text);
      tR(s.subject, ML + CW - 26, cy + 3.5);
      /* topic */
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor.apply(doc, C.textSec);
      tR(s.topic, ML + CW - 26, cy + 9);
      cy += 13;
    });
    cy += 4;
  }

  /* ── Planner tasks ── */
  if (tasks.length > 0) {
    sectionTitle('وظایف برنامه');

    var done    = tasks.filter(function(t){ return t.status === 'done'; });
    var pending = tasks.filter(function(t){ return t.status === 'pending'; });

    function renderTaskGroup(list, label, col) {
      if (!list.length) return;
      chk(10);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor.apply(doc, col);
      tR(label, ML + CW, cy);
      cy += 5;
      list.forEach(function(t) {
        chk(10);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor.apply(doc, C.textMut);
        tR(t.status === 'done' ? '\u2713' : '\u25CB', ML + CW, cy + 1);
        doc.setTextColor.apply(doc, C.text);
        tR(t.subject, ML + CW - 7, cy + 1);
        doc.setTextColor.apply(doc, C.textSec);
        tR(t.topic, ML + CW - 7, cy + 6.5);
        cy += 10;
      });
    }

    renderTaskGroup(done,    '\u0627\u0646\u062c\u0627\u0645\u200c\u0634\u062f\u0647 (' + done.length + ')',       C.teal);
    renderTaskGroup(pending, '\u0628\u0627\u0642\u06cc\u200c\u0645\u0627\u0646\u062f\u0647 (' + pending.length + ')', C.amber);
    cy += 4;
  }

  /* ── Session detail cards ── */
  if (sessions.length > 0) {
    sectionTitle('جزئیات جلسات');

    sessions.forEach(function(s) {
      chk(22);
      fillRect(ML, cy, CW, 19, C.card);

      /* Activity badge */
      var badgeCol =
        s.activityType === 'study'  ? C.accent :
        s.activityType === 'review' ? C.teal   :
        s.activityType === 'test'   ? C.amber  : C.rose;
      fillRect(ML + 2, cy + 2.5, 20, 6, badgeCol);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor.apply(doc, C.bg);
      tR(ACTIVITY_FA[s.activityType] || s.activityType, ML + 21, cy + 7);

      /* Subject */
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor.apply(doc, C.text);
      tR(s.subject, ML + CW - 3, cy + 7);

      /* Topic */
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor.apply(doc, C.textSec);
      tR(s.topic, ML + CW - 3, cy + 12.5);

      /* Duration */
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor.apply(doc, C.accent);
      tR(minsToStr(s.duration), ML + 30, cy + 7);

      /* Time range */
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor.apply(doc, C.textMut);
      tR(s.startTime + ' \u2013 ' + s.endTime, ML + 30, cy + 12.5);

      /* Test count */
      if ((s.activityType === 'test' || s.activityType === 'exam') && s.testCount) {
        doc.setTextColor.apply(doc, C.amber);
        doc.setFontSize(7.5);
        tR(s.testCount + ' \u0633\u0624\u0627\u0644', ML + 30, cy + 17.5);
      }

      cy += 22;
    });
  }

  /* ── Page footers ── */
  var pageCount = doc.getNumberOfPages();
  for (var p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    fillRect(0, PH - 10, PW, 10, C.card);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor.apply(doc, C.textMut);
    tR('Konkour Study Log', ML + CW, PH - 4);
    tL(p + ' / ' + pageCount, ML, PH - 4);
  }

  doc.save('report-' + _date + '.pdf');
}

/* ════════════════════════════════════════════════
   EXPORT BUTTON
   ════════════════════════════════════════════════ */

function initExportButton() {
  var btn = $('rp-export-btn');
  if (!btn) return;
  btn.addEventListener('click', function() {
    if (!btn.disabled) exportPDF();
  });
}

/* ════════════════════════════════════════════════
   PUBLIC API
   ════════════════════════════════════════════════ */

export function initReport(sessions, tasks, utilsRef) {
  _sessions = sessions;
  _tasks    = tasks;
  _utils    = utilsRef;

  renderNameUI();
  initNameUI();
  initDatePicker();
  initExportButton();
  renderPreview();
}

export function refreshReport(sessions, tasks) {
  if (sessions !== undefined) _sessions = sessions;
  if (tasks    !== undefined) _tasks    = tasks;
  if (_date) renderPreview();
}
