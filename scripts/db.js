/**
 * KONKOUR STUDY LOG · db.js
 * Phase 2 — IndexedDB Data Layer
 *
 * Single source of truth for all app data.
 * Fully offline, no external dependencies.
 *
 * Exports:
 *   DB            — raw database promise
 *   sessionDB     — CRUD API for StudySession store
 *   taskDB        — CRUD API for PlannerTask store
 *   utils         — generateId, calculateDuration, formatDate
 */

'use strict';

/* ════════════════════════════════════════════════
   CONSTANTS
   ════════════════════════════════════════════════ */

const DB_NAME    = 'konkour_db';
const DB_VERSION = 1;

const STORE = Object.freeze({
  SESSIONS: 'sessions',
  TASKS:    'tasks',
});

/* ════════════════════════════════════════════════
   DATABASE INITIALISATION
   Returns a Promise<IDBDatabase> that resolves once
   the DB is open and all schema migrations are done.
   ════════════════════════════════════════════════ */

const DB = new Promise((resolve, reject) => {
  const request = indexedDB.open(DB_NAME, DB_VERSION);

  /* ── Schema creation / migration ── */
  request.onupgradeneeded = event => {
    const db      = event.target.result;
    const oldVer  = event.oldVersion;

    // ── Version 0 → 1: initial schema ──────────────
    if (oldVer < 1) {

      // sessions store
      // Primary key: id (string UUID)
      // Indices: date, subject, activityType
      const sessionsStore = db.createObjectStore(STORE.SESSIONS, {
        keyPath: 'id',
      });
      sessionsStore.createIndex('date',         'date',         { unique: false });
      sessionsStore.createIndex('subject',      'subject',      { unique: false });
      sessionsStore.createIndex('activityType', 'activityType', { unique: false });

      // tasks store
      // Primary key: id (string UUID)
      // Indices: day, subject, status
      const tasksStore = db.createObjectStore(STORE.TASKS, {
        keyPath: 'id',
      });
      tasksStore.createIndex('day',     'day',     { unique: false });
      tasksStore.createIndex('subject', 'subject', { unique: false });
      tasksStore.createIndex('status',  'status',  { unique: false });
    }

    // Future versions: add additional `if (oldVer < N)` blocks here
  };

  request.onsuccess = event => resolve(event.target.result);
  request.onerror   = event => reject(
    new Error(`[KonkourDB] Failed to open database: ${event.target.error?.message}`)
  );
  request.onblocked = () => {
    console.warn('[KonkourDB] Database upgrade blocked. Close other tabs running this app.');
  };
});

/* ════════════════════════════════════════════════
   INTERNAL HELPERS
   ════════════════════════════════════════════════ */

/**
 * Wraps an IDBRequest in a Promise.
 * @template T
 * @param {IDBRequest} req
 * @returns {Promise<T>}
 */
function promisifyRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = event => resolve(event.target.result);
    req.onerror   = event => reject(
      new Error(`[KonkourDB] Request failed: ${event.target.error?.message}`)
    );
  });
}

/**
 * Opens a transaction and returns the named object store.
 * @param {IDBDatabase}  db
 * @param {string}       storeName
 * @param {'readonly'|'readwrite'} mode
 * @returns {IDBObjectStore}
 */
function getStore(db, storeName, mode = 'readonly') {
  return db.transaction(storeName, mode).objectStore(storeName);
}

/**
 * Collect all records from an IDBRequest that opens a cursor.
 * @param {IDBIndex|IDBObjectStore} source
 * @param {IDBKeyRange|null}        range
 * @returns {Promise<Array>}
 */
function cursorToArray(source, range = null) {
  return new Promise((resolve, reject) => {
    const results = [];
    const req     = range ? source.openCursor(range) : source.openCursor();

    req.onsuccess = event => {
      const cursor = event.target.result;
      if (cursor) {
        results.push(cursor.value);
        cursor.continue();
      } else {
        resolve(results);
      }
    };

    req.onerror = event => reject(
      new Error(`[KonkourDB] Cursor failed: ${event.target.error?.message}`)
    );
  });
}

/* ════════════════════════════════════════════════
   UTILITY FUNCTIONS
   ════════════════════════════════════════════════ */

const utils = Object.freeze({

  /**
   * Generates a collision-resistant unique ID.
   * Format: <timestamp_base36>-<random_base36>
   * Example: "m0pb3xk2-4zqr9"
   * @returns {string}
   */
  generateId() {
    const ts  = Date.now().toString(36);
    const rnd = Math.random().toString(36).slice(2, 9);
    return `${ts}-${rnd}`;
  },

  /**
   * Calculates the duration in minutes between two HH:mm time strings.
   * Handles overnight sessions (end < start crosses midnight).
   *
   * @param {string} startTime  — "HH:mm"
   * @param {string} endTime    — "HH:mm"
   * @returns {number}          — duration in minutes (≥ 0)
   *
   * @example
   *   calculateDuration("09:00", "11:30")  // → 150
   *   calculateDuration("23:30", "00:45")  // → 75  (overnight)
   */
  calculateDuration(startTime, endTime) {
    if (!startTime || !endTime) return 0;

    const toMinutes = time => {
      const [h, m] = time.split(':').map(Number);
      if (isNaN(h) || isNaN(m)) return 0;
      return h * 60 + m;
    };

    let diff = toMinutes(endTime) - toMinutes(startTime);
    if (diff < 0) diff += 24 * 60; // overnight wrap
    return diff;
  },

  /**
   * Formats a Date (or timestamp) as "YYYY-MM-DD".
   * Defaults to today when called with no arguments.
   *
   * @param {Date|number|string} [input]
   * @returns {string}  — "YYYY-MM-DD"
   *
   * @example
   *   formatDate()                      // "2026-06-08"
   *   formatDate(new Date('2025-03-01')) // "2025-03-01"
   */
  formatDate(input) {
    const d = input ? new Date(input) : new Date();
    if (isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm   = String(d.getMonth() + 1).padStart(2, '0');
    const dd   = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },

  /**
   * Formats a Date (or timestamp) as a localised Persian-friendly
   * display string: "HH:mm" in 24-hour format.
   *
   * @param {string} time  — "HH:mm"
   * @returns {string}     — e.g. "09:05"
   */
  formatTime(time) {
    if (!time) return '';
    const [h, m] = time.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return time;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },

  /**
   * Converts total minutes to "Xh Ym" display string (Persian-ready).
   * @param {number} minutes
   * @returns {string}
   *
   * @example
   *   minutesToDisplay(90)  // "1h 30m"
   *   minutesToDisplay(45)  // "45m"
   */
  minutesToDisplay(minutes) {
    if (!minutes || minutes <= 0) return '0m';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  },

});

/* ════════════════════════════════════════════════
   SESSION VALIDATORS
   ════════════════════════════════════════════════ */

const VALID_ACTIVITY_TYPES = new Set(['study', 'test', 'review', 'exam']);

/**
 * Validates and normalises a raw session object.
 * Throws a TypeError with a descriptive message on failure.
 *
 * @param {object} raw
 * @returns {object}  — clean, complete StudySession
 */
function validateSession(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new TypeError('[sessionDB] Session must be a plain object.');
  }

  const { subject, topic, startTime, endTime, activityType, date } = raw;

  if (!subject || typeof subject !== 'string' || !subject.trim()) {
    throw new TypeError('[sessionDB] "subject" is required and must be a non-empty string.');
  }
  if (!topic || typeof topic !== 'string' || !topic.trim()) {
    throw new TypeError('[sessionDB] "topic" is required and must be a non-empty string.');
  }
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) {
    throw new TypeError('[sessionDB] "startTime" must be in HH:mm format.');
  }
  if (!endTime || !/^\d{2}:\d{2}$/.test(endTime)) {
    throw new TypeError('[sessionDB] "endTime" must be in HH:mm format.');
  }
  if (!VALID_ACTIVITY_TYPES.has(activityType)) {
    throw new TypeError(
      `[sessionDB] "activityType" must be one of: ${[...VALID_ACTIVITY_TYPES].join(', ')}.`
    );
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new TypeError('[sessionDB] "date" must be in YYYY-MM-DD format.');
  }

  return {
    id:           raw.id           || utils.generateId(),
    subject:      subject.trim(),
    topic:        topic.trim(),
    startTime,
    endTime,
    duration:     utils.calculateDuration(startTime, endTime),
    activityType,
    testCount:    (typeof raw.testCount === 'number' && raw.testCount >= 0)
                    ? raw.testCount
                    : undefined,
    note:         (raw.note && typeof raw.note === 'string') ? raw.note.trim() : undefined,
    date,
  };
}

/* ════════════════════════════════════════════════
   TASK VALIDATORS
   ════════════════════════════════════════════════ */

const VALID_STATUSES = new Set(['done', 'pending']);

/**
 * Validates and normalises a raw task object.
 * @param {object} raw
 * @returns {object}  — clean PlannerTask
 */
function validateTask(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new TypeError('[taskDB] Task must be a plain object.');
  }

  const { day, subject, topic, status } = raw;

  if (!day || typeof day !== 'string' || !day.trim()) {
    throw new TypeError('[taskDB] "day" is required (YYYY-MM-DD or weekday string).');
  }
  if (!subject || typeof subject !== 'string' || !subject.trim()) {
    throw new TypeError('[taskDB] "subject" is required and must be a non-empty string.');
  }
  if (!topic || typeof topic !== 'string' || !topic.trim()) {
    throw new TypeError('[taskDB] "topic" is required and must be a non-empty string.');
  }
  if (status && !VALID_STATUSES.has(status)) {
    throw new TypeError(`[taskDB] "status" must be one of: ${[...VALID_STATUSES].join(', ')}.`);
  }

  return {
    id:        raw.id        || utils.generateId(),
    day:       day.trim(),
    subject:   subject.trim(),
    topic:     topic.trim(),
    status:    status || 'pending',
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

/* ════════════════════════════════════════════════
   sessionDB  —  StudySession CRUD API
   ════════════════════════════════════════════════ */

const sessionDB = Object.freeze({

  /**
   * Persist a new study session.
   * Automatically calculates duration from startTime / endTime.
   *
   * @param {object} sessionData  — see StudySession model (id optional)
   * @returns {Promise<string>}   — the stored session's id
   *
   * @example
   *   const id = await sessionDB.addSession({
   *     subject: 'ریاضی', topic: 'مشتق', startTime: '09:00',
   *     endTime: '10:30', activityType: 'study', date: '2026-06-08'
   *   });
   */
  async addSession(sessionData) {
    const session = validateSession(sessionData);
    const db      = await DB;
    const store   = getStore(db, STORE.SESSIONS, 'readwrite');
    await promisifyRequest(store.add(session));
    return session.id;
  },

  /**
   * Retrieve all sessions for a specific calendar date.
   *
   * @param {string} date  — "YYYY-MM-DD"
   * @returns {Promise<StudySession[]>}  — sorted by startTime ascending
   */
  async getSessionsByDate(date) {
    if (!date) return [];
    const db      = await DB;
    const store   = getStore(db, STORE.SESSIONS, 'readonly');
    const index   = store.index('date');
    const range   = IDBKeyRange.only(date);
    const results = await cursorToArray(index, range);
    return results.sort((a, b) => a.startTime.localeCompare(b.startTime));
  },

  /**
   * Retrieve every session in the database.
   * @returns {Promise<StudySession[]>}  — sorted by date + startTime descending (newest first)
   */
  async getAllSessions() {
    const db      = await DB;
    const store   = getStore(db, STORE.SESSIONS, 'readonly');
    const results = await cursorToArray(store);
    return results.sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      return dateCmp !== 0 ? dateCmp : b.startTime.localeCompare(a.startTime);
    });
  },

  /**
   * Retrieve sessions filtered by a specific subject.
   * @param {string} subject
   * @returns {Promise<StudySession[]>}
   */
  async getSessionsBySubject(subject) {
    if (!subject) return [];
    const db      = await DB;
    const store   = getStore(db, STORE.SESSIONS, 'readonly');
    const index   = store.index('subject');
    const range   = IDBKeyRange.only(subject);
    const results = await cursorToArray(index, range);
    return results.sort((a, b) => b.date.localeCompare(a.date));
  },

  /**
   * Retrieve sessions within an inclusive date range.
   * @param {string} fromDate  — "YYYY-MM-DD"
   * @param {string} toDate    — "YYYY-MM-DD"
   * @returns {Promise<StudySession[]>}
   */
  async getSessionsByDateRange(fromDate, toDate) {
    if (!fromDate || !toDate) return [];
    const db      = await DB;
    const store   = getStore(db, STORE.SESSIONS, 'readonly');
    const index   = store.index('date');
    const range   = IDBKeyRange.bound(fromDate, toDate);
    const results = await cursorToArray(index, range);
    return results.sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      return dateCmp !== 0 ? dateCmp : a.startTime.localeCompare(b.startTime);
    });
  },

  /**
   * Fetch a single session by its ID.
   * @param {string} id
   * @returns {Promise<StudySession|undefined>}
   */
  async getSessionById(id) {
    if (!id) return undefined;
    const db    = await DB;
    const store = getStore(db, STORE.SESSIONS, 'readonly');
    return promisifyRequest(store.get(id));
  },

  /**
   * Merge partial updates into an existing session.
   * Re-calculates duration if startTime or endTime changes.
   *
   * @param {string} id
   * @param {Partial<StudySession>} updates  — fields to overwrite
   * @returns {Promise<StudySession>}        — the updated record
   */
  async updateSession(id, updates) {
    if (!id) throw new TypeError('[sessionDB] updateSession requires an id.');
    if (!updates || typeof updates !== 'object') {
      throw new TypeError('[sessionDB] updates must be a plain object.');
    }

    const db      = await DB;
    const tx      = db.transaction(STORE.SESSIONS, 'readwrite');
    const store   = tx.objectStore(STORE.SESSIONS);
    const existing = await promisifyRequest(store.get(id));

    if (!existing) {
      throw new Error(`[sessionDB] Session with id "${id}" not found.`);
    }

    // Merge, then re-validate to guarantee data integrity
    const merged  = { ...existing, ...updates, id };
    const cleaned = validateSession(merged);

    await promisifyRequest(store.put(cleaned));
    return cleaned;
  },

  /**
   * Permanently remove a session by ID.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async deleteSession(id) {
    if (!id) throw new TypeError('[sessionDB] deleteSession requires an id.');
    const db    = await DB;
    const store = getStore(db, STORE.SESSIONS, 'readwrite');
    await promisifyRequest(store.delete(id));
  },

  /**
   * Count total sessions (optionally filtered by date).
   * @param {string} [date]  — "YYYY-MM-DD"; omit for overall count
   * @returns {Promise<number>}
   */
  async countSessions(date) {
    const db    = await DB;
    const store = getStore(db, STORE.SESSIONS, 'readonly');
    if (date) {
      const index = store.index('date');
      const range = IDBKeyRange.only(date);
      return promisifyRequest(index.count(range));
    }
    return promisifyRequest(store.count());
  },

  /**
   * Calculate total study minutes across a date range or all time.
   * @param {string} [fromDate]
   * @param {string} [toDate]
   * @returns {Promise<number>}  — total minutes
   */
  async getTotalMinutes(fromDate, toDate) {
    const sessions = (fromDate && toDate)
      ? await sessionDB.getSessionsByDateRange(fromDate, toDate)
      : await sessionDB.getAllSessions();
    return sessions.reduce((sum, s) => sum + (s.duration || 0), 0);
  },

  /**
   * Wipe all sessions (useful for dev / reset features).
   * @returns {Promise<void>}
   */
  async clearAllSessions() {
    const db    = await DB;
    const store = getStore(db, STORE.SESSIONS, 'readwrite');
    await promisifyRequest(store.clear());
  },

});

/* ════════════════════════════════════════════════
   taskDB  —  PlannerTask CRUD API
   ════════════════════════════════════════════════ */

const taskDB = Object.freeze({

  /**
   * Persist a new planner task.
   *
   * @param {object} taskData   — see PlannerTask model (id optional)
   * @returns {Promise<string>} — the stored task's id
   *
   * @example
   *   const id = await taskDB.addTask({
   *     day: '2026-06-08', subject: 'فیزیک', topic: 'نیروی گرانش'
   *   });
   */
  async addTask(taskData) {
    const task  = validateTask(taskData);
    const db    = await DB;
    const store = getStore(db, STORE.TASKS, 'readwrite');
    await promisifyRequest(store.add(task));
    return task.id;
  },

  /**
   * Retrieve all tasks for a specific day.
   * @param {string} day  — "YYYY-MM-DD" or weekday string
   * @returns {Promise<PlannerTask[]>}  — sorted by createdAt ascending
   */
  async getTasksByDate(day) {
    if (!day) return [];
    const db      = await DB;
    const store   = getStore(db, STORE.TASKS, 'readonly');
    const index   = store.index('day');
    const range   = IDBKeyRange.only(day);
    const results = await cursorToArray(index, range);
    return results.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  /**
   * Retrieve all tasks regardless of day.
   * @returns {Promise<PlannerTask[]>}  — sorted by day then createdAt
   */
  async getAllTasks() {
    const db      = await DB;
    const store   = getStore(db, STORE.TASKS, 'readonly');
    const results = await cursorToArray(store);
    return results.sort((a, b) => {
      const dayCmp = a.day.localeCompare(b.day);
      return dayCmp !== 0 ? dayCmp : a.createdAt.localeCompare(b.createdAt);
    });
  },

  /**
   * Fetch a single task by ID.
   * @param {string} id
   * @returns {Promise<PlannerTask|undefined>}
   */
  async getTaskById(id) {
    if (!id) return undefined;
    const db    = await DB;
    const store = getStore(db, STORE.TASKS, 'readonly');
    return promisifyRequest(store.get(id));
  },

  /**
   * Retrieve all pending tasks (across all days).
   * @returns {Promise<PlannerTask[]>}
   */
  async getPendingTasks() {
    const db      = await DB;
    const store   = getStore(db, STORE.TASKS, 'readonly');
    const index   = store.index('status');
    const range   = IDBKeyRange.only('pending');
    return cursorToArray(index, range);
  },

  /**
   * Merge partial updates into an existing task.
   * @param {string} id
   * @param {Partial<PlannerTask>} updates
   * @returns {Promise<PlannerTask>}  — the updated record
   */
  async updateTask(id, updates) {
    if (!id) throw new TypeError('[taskDB] updateTask requires an id.');
    if (!updates || typeof updates !== 'object') {
      throw new TypeError('[taskDB] updates must be a plain object.');
    }

    const db       = await DB;
    const tx       = db.transaction(STORE.TASKS, 'readwrite');
    const store    = tx.objectStore(STORE.TASKS);
    const existing = await promisifyRequest(store.get(id));

    if (!existing) {
      throw new Error(`[taskDB] Task with id "${id}" not found.`);
    }

    const merged  = { ...existing, ...updates, id };
    const cleaned = validateTask(merged);

    await promisifyRequest(store.put(cleaned));
    return cleaned;
  },

  /**
   * Convenience: flip a task's status between "done" and "pending".
   * @param {string} id
   * @returns {Promise<PlannerTask>}  — the updated record
   */
  async toggleTaskStatus(id) {
    const task   = await taskDB.getTaskById(id);
    if (!task) throw new Error(`[taskDB] Task "${id}" not found.`);
    const next   = task.status === 'done' ? 'pending' : 'done';
    return taskDB.updateTask(id, { status: next });
  },

  /**
   * Permanently remove a task by ID.
   * @param {string} id
   * @returns {Promise<void>}
   */
  async deleteTask(id) {
    if (!id) throw new TypeError('[taskDB] deleteTask requires an id.');
    const db    = await DB;
    const store = getStore(db, STORE.TASKS, 'readwrite');
    await promisifyRequest(store.delete(id));
  },

  /**
   * Count tasks for a given day, optionally filtered by status.
   * @param {string}           day
   * @param {'done'|'pending'} [status]
   * @returns {Promise<number>}
   */
  async countTasksByDate(day, status) {
    const tasks    = await taskDB.getTasksByDate(day);
    if (!status) return tasks.length;
    return tasks.filter(t => t.status === status).length;
  },

  /**
   * Wipe all tasks (useful for dev / reset features).
   * @returns {Promise<void>}
   */
  async clearAllTasks() {
    const db    = await DB;
    const store = getStore(db, STORE.TASKS, 'readwrite');
    await promisifyRequest(store.clear());
  },

});

/* ════════════════════════════════════════════════
   PUBLIC API
   ════════════════════════════════════════════════ */

export { DB, sessionDB, taskDB, utils, STORE };
