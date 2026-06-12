/**
 * KONKOUR STUDY LOG · analysis.js
 * Phase 5 — Analysis Module
 *
 * Responsibilities:
 *   - Filter management (1D / 1W / 1M / ALL)
 *   - Pure calculation functions (no side-effects)
 *   - Chart.js rendering (trend line + subject pie)
 *   - Insights text generation
 *   - DOM rendering
 *
 * Consumes: allSessions (passed in by main.js)
 * Does NOT import db.js — all data arrives via initAnalysis(sessions, utilsRef)
 */

'use strict';

/* ════════════════════════════════════════════════
   PALETTE  (mirrors CSS tokens for Chart.js)
   ════════════════════════════════════════════════ */

const PAL = {
  accent:    '#6c63ff',
  teal:      '#38d9c0',
  amber:     '#f0a020',
  rose:      '#ff6b8a',
  purple:    '#a855f7',
  sky:       '#38bdf8',
  lime:      '#84cc16',
  textSec:   '#8b92a8',
  textMuted: '#555e78',
  border:    '#1f2436',
  bgCard:    '#181c26',
  bgOverlay: '#1f2436',
};

const SUBJECT_COLORS = [
  PAL.accent, PAL.teal, PAL.amber, PAL.rose,
  PAL.purple, PAL.sky,  PAL.lime,
];

/* ════════════════════════════════════════════════
   MODULE STATE
   ════════════════════════════════════════════════ */

let _sessions = [];   // reference set by initAnalysis
let _utils    = null; // utils from db.js
let _range    = '1w'; // active filter: '1d' | '1w' | '1m' | 'all'

/** Chart.js instances — kept so we can destroy before re-creating */
const _charts = { trend: null, dist: null };

/* ════════════════════════════════════════════════
   FILTER HELPERS
   ════════════════════════════════════════════════ */

const RANGE_LABELS = { '1d': '۱ روز', '1w': '۱ هفته', '1m': '۱ ماه', 'all': 'همه' };

/**
 * Return the ISO date string for N days before today.
 * @param {number} n
 * @returns {string} YYYY-MM-DD
 */
function daysAgo(n) {
  return _utils.formatDate(Date.now() - n * 86_400_000);
}

/**
 * Filter allSessions down to those matching the active range.
 * @param {string} range
 * @returns {object[]}
 */
function filterSessions(range) {
  const today = _utils.formatDate();
  switch (range) {
    case '1d':  return _sessions.filter(s => s.date === today);
    case '1w':  return _sessions.filter(s => s.date >= daysAgo(6)  && s.date <= today);
    case '1m':  return _sessions.filter(s => s.date >= daysAgo(29) && s.date <= today);
    case 'all':
    default:    return [..._sessions];
  }
}

/* ════════════════════════════════════════════════
   PURE CALCULATION FUNCTIONS
   ════════════════════════════════════════════════ */

/**
 * Given a session list, return a Map<date, totalMinutes>.
 * @param {object[]} sessions
 * @returns {Map<string, number>}
 */
function dailyMinutesMap(sessions) {
  const map = new Map();
  for (const s of sessions) {
    map.set(s.date, (map.get(s.date) ?? 0) + (s.duration || 0));
  }
  return map;
}

/**
 * Number of unique calendar days that have at least 1 session.
 * @param {object[]} sessions
 * @returns {number}
 */
function activeDays(sessions) {
  return new Set(sessions.map(s => s.date)).size;
}

/**
 * Total study minutes.
 * @param {object[]} sessions
 * @returns {number}
 */
function totalMinutes(sessions) {
  return sessions.reduce((a, s) => a + (s.duration || 0), 0);
}

/**
 * Total test/exam count (sum of testCount fields).
 * @param {object[]} sessions
 * @returns {number}
 */
function totalTests(sessions) {
  return sessions
    .filter(s => s.activityType === 'test' || s.activityType === 'exam')
    .reduce((a, s) => a + (s.testCount || 0), 0);
}

/**
 * Average daily study time (minutes).
 * @param {object[]} sessions
 * @returns {number}
 */
function avgDailyMinutes(sessions) {
  const days = activeDays(sessions);
  if (!days) return 0;
  return Math.round(totalMinutes(sessions) / days);
}

/**
 * Average tests per active study day.
 * @param {object[]} sessions
 * @returns {number}
 */
function avgDailyTests(sessions) {
  const days = activeDays(sessions);
  if (!days) return 0;
  return parseFloat((totalTests(sessions) / days).toFixed(1));
}

/**
 * Build subject → totalMinutes map, sorted descending.
 * @param {object[]} sessions
 * @returns {Array<{subject:string, minutes:number}>}
 */
function subjectMinutes(sessions) {
  const map = new Map();
  for (const s of sessions) {
    map.set(s.subject, (map.get(s.subject) ?? 0) + (s.duration || 0));
  }
  return [...map.entries()]
    .map(([subject, minutes]) => ({ subject, minutes }))
    .sort((a, b) => b.minutes - a.minutes);
}

/**
 * Build subject → totalTests map.
 * @param {object[]} sessions
 * @returns {Array<{subject:string, tests:number}>}
 */
function subjectTests(sessions) {
  const map = new Map();
  for (const s of sessions.filter(s => s.activityType === 'test' || s.activityType === 'exam')) {
    map.set(s.subject, (map.get(s.subject) ?? 0) + (s.testCount || 0));
  }
  return [...map.entries()]
    .map(([subject, tests]) => ({ subject, tests }))
    .sort((a, b) => b.tests - a.tests);
}

/**
 * Top-5 subjects + "Other" bucket for pie chart.
 * @param {Array<{subject:string,minutes:number}>} sorted  — from subjectMinutes()
 * @returns {{labels:string[], values:number[], colors:string[]}}
 */
function pieData(sorted) {
  const TOP = 5;
  const top = sorted.slice(0, TOP);
  const rest = sorted.slice(TOP);
  const otherMins = rest.reduce((a, x) => a + x.minutes, 0);

  const labels = top.map(x => x.subject);
  const values = top.map(x => x.minutes);
  const colors = top.map((_, i) => SUBJECT_COLORS[i % SUBJECT_COLORS.length]);

  if (otherMins > 0) {
    labels.push('سایر');
    values.push(otherMins);
    colors.push(PAL.textMuted);
  }

  return { labels, values, colors };
}

/* ── Trend chart data builders ── */

/**
 * 1D: one data point per session in chronological order (cumulative).
 * X = session endTime label, Y = cumulative minutes.
 */
function trendData1D(sessions) {
  const today = _utils.formatDate();
  const todaySessions = sessions
    .filter(s => s.date === today)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  let cumulative = 0;
  const labels = [];
  const values = [];

  for (const s of todaySessions) {
    cumulative += s.duration || 0;
    labels.push(s.endTime);
    values.push(Math.round(cumulative));
  }
  return { labels, values };
}

/**
 * 1W / 1M: one data point per calendar day in range.
 * X = date label, Y = total minutes that day.
 */
function trendDataDays(sessions, days) {
  const today = _utils.formatDate();
  const dailyMap = dailyMinutesMap(sessions);
  const labels = [];
  const values = [];

  for (let i = days - 1; i >= 0; i--) {
    const date = _utils.formatDate(Date.now() - i * 86_400_000);
    const d = new Date(date + 'T00:00:00');
    labels.push(`${d.getDate()}/${d.getMonth() + 1}`);
    values.push(Math.round(dailyMap.get(date) ?? 0));
  }
  return { labels, values };
}

/**
 * ALL: group by ISO week (Mon–Sun), sum minutes.
 */
function trendDataWeekly(sessions) {
  if (!sessions.length) return { labels: [], values: [] };

  /** Get ISO week key "YYYY-Www" for a date string */
  function isoWeek(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const jan4 = new Date(d.getFullYear(), 0, 4);
    const dayOfYear = Math.floor((d - jan4) / 86_400_000);
    const week = Math.ceil((dayOfYear + jan4.getDay() + 1) / 7);
    return `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
  }

  const weekMap = new Map();
  for (const s of sessions) {
    const wk = isoWeek(s.date);
    weekMap.set(wk, (weekMap.get(wk) ?? 0) + (s.duration || 0));
  }

  const sortedWeeks = [...weekMap.keys()].sort();
  const labels = sortedWeeks.map(wk => {
    const [yr, w] = wk.split('-W');
    return `هفته ${w}`;
  });
  const values = sortedWeeks.map(wk => Math.round(weekMap.get(wk)));
  return { labels, values };
}

/**
 * Dispatch trend data building by range.
 */
function buildTrendData(sessions, range) {
  switch (range) {
    case '1d':  return trendData1D(sessions);
    case '1w':  return trendDataDays(sessions, 7);
    case '1m':  return trendDataDays(sessions, 30);
    case 'all':
    default:    return trendDataWeekly(sessions);
  }
}

/* ════════════════════════════════════════════════
   CHART.JS RENDERING
   ════════════════════════════════════════════════ */

/** Common Chart.js global defaults for dark RTL */
function applyChartDefaults() {
  if (!window.Chart) return;
  Chart.defaults.color          = PAL.textSec;
  Chart.defaults.borderColor    = PAL.border;
  Chart.defaults.font.family    = "'Vazirmatn', system-ui, sans-serif";
  Chart.defaults.font.size      = 11;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.rtl    = true;
  Chart.defaults.plugins.tooltip.backgroundColor = '#1f2436';
  Chart.defaults.plugins.tooltip.borderColor      = PAL.border;
  Chart.defaults.plugins.tooltip.borderWidth      = 1;
  Chart.defaults.plugins.tooltip.titleColor       = '#eceef4';
  Chart.defaults.plugins.tooltip.bodyColor        = PAL.textSec;
  Chart.defaults.plugins.tooltip.padding          = 10;
  Chart.defaults.plugins.tooltip.cornerRadius     = 8;
}

/**
 * Safely destroy an existing chart before re-creating.
 * @param {'trend'|'dist'} key
 */
function destroyChart(key) {
  if (_charts[key]) {
    try { _charts[key].destroy(); } catch {}
    _charts[key] = null;
  }
}

/**
 * Render the trend line chart.
 * @param {{labels:string[], values:number[]}} data
 */
function renderTrendChart(data) {
  const canvas = document.getElementById('an-trend-canvas');
  const emptyEl = document.getElementById('an-trend-empty');
  if (!canvas || !emptyEl) return;

  destroyChart('trend');

  const hasData = data.values.some(v => v > 0);
  canvas.parentElement.classList.toggle('hidden', !hasData);
  emptyEl.classList.toggle('hidden', hasData);
  if (!hasData) return;

  const ctx = canvas.getContext('2d');

  // Gradient fill
  const gradient = ctx.createLinearGradient(0, 0, 0, 160);
  gradient.addColorStop(0,   '#6c63ff44');
  gradient.addColorStop(1,   '#6c63ff00');

  _charts.trend = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.labels,
      datasets: [{
        data:            data.values,
        borderColor:     PAL.accent,
        backgroundColor: gradient,
        borderWidth:     2,
        pointBackgroundColor: PAL.accent,
        pointRadius:     3,
        pointHoverRadius: 5,
        tension:         0.35,
        fill:            true,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: false,
      animation:           { duration: 400 },
      interaction:         { mode: 'index', intersect: false },
      scales: {
        x: {
          grid:   { color: PAL.border, drawBorder: false },
          ticks:  { color: PAL.textMuted, maxRotation: 0, maxTicksLimit: 7 },
        },
        y: {
          beginAtZero: true,
          grid:   { color: PAL.border, drawBorder: false },
          ticks:  {
            color: PAL.textMuted,
            callback: v => v >= 60 ? `${Math.round(v/60)}h` : `${v}m`,
          },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: ctx => {
              const m = ctx.parsed.y;
              if (!m) return ' ۰ دقیقه';
              const h = Math.floor(m / 60), min = m % 60;
              return h ? ` ${h}h ${min}m` : ` ${min}m`;
            },
          },
        },
      },
    },
  });
}

/**
 * Render the subject distribution pie chart + legend.
 * @param {{labels:string[], values:number[], colors:string[]}} data
 */
function renderDistChart(data) {
  const canvas  = document.getElementById('an-dist-canvas');
  const legendEl= document.getElementById('an-dist-legend');
  const emptyEl = document.getElementById('an-dist-empty');
  const pieWrap = document.querySelector('.an-pie-wrap');
  if (!canvas || !legendEl || !emptyEl) return;

  destroyChart('dist');

  const hasData = data.values.some(v => v > 0);
  if (pieWrap)  pieWrap.classList.toggle('hidden', !hasData);
  legendEl.classList.toggle('hidden', !hasData);
  emptyEl.classList.toggle('hidden', hasData);
  if (!hasData) return;

  const totalMins = data.values.reduce((a, v) => a + v, 0);

  _charts.dist = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels:   data.labels,
      datasets: [{
        data:            data.values,
        backgroundColor: data.colors,
        borderColor:     PAL.bgCard,
        borderWidth:     3,
        hoverOffset:     6,
      }],
    },
    options: {
      responsive:          true,
      maintainAspectRatio: false,
      animation:           { duration: 400 },
      cutout:              '60%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = totalMins ? Math.round((ctx.parsed / totalMins) * 100) : 0;
              const m = ctx.parsed;
              const h = Math.floor(m / 60), min = m % 60;
              const dur = h ? `${h}h ${min}m` : `${min}m`;
              return ` ${dur} (${pct}%)`;
            },
          },
        },
      },
    },
  });

  // Build custom legend
  legendEl.innerHTML = data.labels.map((label, i) => {
    const m    = data.values[i];
    const pct  = totalMins ? Math.round((m / totalMins) * 100) : 0;
    const h    = Math.floor(m / 60), min = m % 60;
    const dur  = h ? `${h}h ${min}m` : `${min}m`;
    return `
      <div class="an-legend-row">
        <span class="an-legend-dot" style="background:${data.colors[i]}"></span>
        <span class="an-legend-label">${escHtml(label)}</span>
        <span class="an-legend-val">${dur}</span>
        <span class="an-legend-pct">${pct}%</span>
      </div>`;
  }).join('');
}

/* ════════════════════════════════════════════════
   INSIGHTS RENDERER
   ════════════════════════════════════════════════ */

/**
 * Render insight cards into #an-insights-body.
 * @param {object[]} sessions  — filtered sessions
 */
function renderInsights(sessions) {
  const body = document.getElementById('an-insights-body');
  if (!body) return;

  if (!sessions.length) {
    body.innerHTML = `
      <div class="an-insights-empty">
        <span class="empty-state__icon">💡</span>
        <p class="empty-state__text">داده کافی وجود ندارد</p>
      </div>`;
    return;
  }

  const bySubject = subjectMinutes(sessions);        // sorted desc by minutes
  const byTests   = subjectTests(sessions);           // sorted desc by test count

  const mostStudied = bySubject[0] ?? null;
  const leastStudied = bySubject.length > 1 ? bySubject[bySubject.length - 1] : null;
  const mostTested  = byTests[0] ?? null;

  const insightCards = [];

  if (mostStudied) {
    const h = Math.floor(mostStudied.minutes / 60);
    const m = mostStudied.minutes % 60;
    const dur = h ? `${h}h ${m}m` : `${m}m`;
    insightCards.push(buildInsightCard(
      '📖', 'بیشترین مطالعه',
      escHtml(mostStudied.subject),
      dur,
      PAL.accent
    ));
  }

  if (leastStudied) {
    const h = Math.floor(leastStudied.minutes / 60);
    const m = leastStudied.minutes % 60;
    const dur = h ? `${h}h ${m}m` : `${m}m`;
    insightCards.push(buildInsightCard(
      '⚠️', 'کمترین مطالعه (فعال)',
      escHtml(leastStudied.subject),
      dur,
      PAL.amber
    ));
  }

  if (mostTested && mostTested.tests > 0) {
    insightCards.push(buildInsightCard(
      '🏆', 'بیشترین آزمون',
      escHtml(mostTested.subject),
      `${mostTested.tests} سؤال`,
      PAL.teal
    ));
  }

  if (!insightCards.length) {
    body.innerHTML = `
      <div class="an-insights-empty">
        <span class="empty-state__icon">💡</span>
        <p class="empty-state__text">داده کافی وجود ندارد</p>
      </div>`;
    return;
  }

  body.innerHTML = `<div class="an-insights-grid">${insightCards.join('')}</div>`;
}

function buildInsightCard(icon, label, subject, value, color) {
  return `
    <div class="an-insight-card" style="--insight-color:${color}">
      <span class="an-insight-icon">${icon}</span>
      <span class="an-insight-label">${label}</span>
      <span class="an-insight-subject">${subject}</span>
      <span class="an-insight-value">${value}</span>
    </div>`;
}

/* ════════════════════════════════════════════════
   KPI + TREND LABEL RENDERER
   ════════════════════════════════════════════════ */

function renderKPIs(sessions) {
  const days  = activeDays(sessions);
  const avgM  = avgDailyMinutes(sessions);
  const avgT  = avgDailyTests(sessions);

  const h = Math.floor(avgM / 60), m = avgM % 60;
  const avgStr = avgM === 0 ? '—' : (h ? `${h}h ${m}m` : `${m}m`);

  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('an-kpi-avg-study',   avgStr);
  set('an-kpi-avg-tests',   avgT > 0 ? String(avgT) : '—');
  set('an-kpi-active-days', days > 0 ? String(days) : '—');
  const tl = document.getElementById('an-trend-label');
  if (tl) tl.textContent = RANGE_LABELS[_range] ?? '';
}

/* ════════════════════════════════════════════════
   FULL RENDER ORCHESTRATOR
   ════════════════════════════════════════════════ */

/**
 * Re-render the entire analysis screen for the current _range.
 * Called on tab enter and on filter button click.
 */
function renderAnalysis() {
  const sessions   = filterSessions(_range);
  const trendRaw   = buildTrendData(sessions, _range);
  const subjData   = subjectMinutes(sessions);
  const pie        = pieData(subjData);

  renderKPIs(sessions);
  renderTrendChart(trendRaw);
  renderDistChart(pie);
  renderInsights(sessions);
}

/* ════════════════════════════════════════════════
   FILTER BAR INIT
   ════════════════════════════════════════════════ */

function initFilterBar() {
  const bar = document.getElementById('an-filter-bar');
  if (!bar) return;

  bar.addEventListener('click', e => {
    const btn = e.target.closest('[data-range]');
    if (!btn) return;
    const range = btn.dataset.range;
    if (range === _range) return;

    _range = range;

    bar.querySelectorAll('.an-filter-btn').forEach(b =>
      b.classList.toggle('an-filter-btn--active', b.dataset.range === range)
    );

    renderAnalysis();
  });
}

/* ════════════════════════════════════════════════
   UTILITY
   ════════════════════════════════════════════════ */

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ════════════════════════════════════════════════
   PUBLIC API
   ════════════════════════════════════════════════ */

/**
 * Called once by main.js during boot.
 * @param {object[]}  sessions  — reference to allSessions array
 * @param {object}    utilsRef  — utils from db.js
 */
export function initAnalysis(sessions, utilsRef) {
  _sessions = sessions;
  _utils    = utilsRef;
  applyChartDefaults();
  initFilterBar();
}

/**
 * Called by main.js navigateTo when switching to 'analysis' tab,
 * and whenever allSessions is mutated (add / edit / delete).
 * @param {object[]} [sessions]  — optional new reference; updates internal cache
 */
export function refreshAnalysis(sessions) {
  if (sessions) _sessions = sessions;
  renderAnalysis();
}
