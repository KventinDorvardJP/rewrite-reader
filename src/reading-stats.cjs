const { DatabaseSync } = require('node:sqlite');
const { existsSync } = require('node:fs');

class ReadingSession {
  constructor(path, clock = () => performance.now()) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY, started INTEGER NOT NULL, duration REAL NOT NULL DEFAULT 0,
        owner_pid INTEGER
      );
      CREATE TABLE IF NOT EXISTS lookups (
        session INTEGER NOT NULL, word TEXT NOT NULL, count INTEGER NOT NULL,
        PRIMARY KEY(session, word)
      );
    `);
    const columns = this.db.prepare('PRAGMA table_info(sessions)').all();
    if (!columns.some(column => column.name === 'owner_pid')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN owner_pid INTEGER');
    }
    // The overlay holds a single-instance lock. Any prior owner can be retired.
    this.db.exec('UPDATE sessions SET owner_pid = NULL WHERE owner_pid IS NOT NULL');
    this.clock = clock;
    this.since = null;
  }

  setReading(active) {
    if (active === (this.since !== null)) return;
    if (active) {
      this.id ??= this.db.prepare('INSERT INTO sessions(started, owner_pid) VALUES (?, ?)')
        .run(Date.now(), process.pid).lastInsertRowid;
      this.since = this.clock();
    } else {
      this.checkpoint();
      this.since = null;
    }
  }

  checkpoint() {
    if (this.since === null) return;
    const now = this.clock();
    this.db.prepare('UPDATE sessions SET duration = duration + ? WHERE id = ?').run(now - this.since, this.id);
    this.since = now;
  }

  record(word) {
    if (this.since === null || typeof word !== 'string' || !word.length || word.length > 256) return;
    this.db.prepare(`INSERT INTO lookups(session, word, count) VALUES (?, ?, 1)
      ON CONFLICT(session, word) DO UPDATE SET count = count + 1`).run(this.id, word);
  }

  close() {
    try {
      this.setReading(false);
      if (this.id !== undefined) this.db.prepare('UPDATE sessions SET owner_pid = NULL WHERE id = ?').run(this.id);
    } finally {
      this.db.close();
    }
  }
}

function isRunning(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function recentDays(now) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(midnight);
    date.setDate(date.getDate() - (6 - index));
    return { date: date.getTime(), duration: 0, lookups: 0 };
  });
}

function readOverview(path, { sessionId = 0, now = Date.now() } = {}) {
  const week = recentDays(now);
  if (!existsSync(path)) {
    return { current: null, last: null, duration: 0, words: [], history: [], selected: null, sessionWords: [], week };
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('BEGIN');
    const hasOwner = db.prepare('PRAGMA table_info(sessions)').all().some(column => column.name === 'owner_pid');
    const sessions = db.prepare(`SELECT id, started, duration, ${hasOwner ? 'owner_pid' : 'NULL'} AS owner
      FROM sessions ORDER BY id DESC`).all();
    const [newest] = sessions;
    const current = isRunning(newest?.owner) ? newest : null;
    const history = current ? sessions.slice(1) : sessions;
    const last = history[0] ?? null;
    const selected = history.find(session => session.id === sessionId) ?? null;
    const duration = sessions.reduce((sum, session) => sum + session.duration, 0);
    const words = db.prepare(`SELECT word, SUM(count) AS total,
      SUM(CASE WHEN session = ? THEN count ELSE 0 END) AS current,
      SUM(CASE WHEN session = ? THEN count ELSE 0 END) AS last
      FROM lookups GROUP BY word ORDER BY total DESC, word`).all(current?.id ?? 0, last?.id ?? 0);
    const sessionWords = selected ? db.prepare(`SELECT word, count AS total
      FROM lookups WHERE session = ? ORDER BY count DESC, word`).all(selected.id) : [];
    const recent = db.prepare(`SELECT started, duration,
      (SELECT COALESCE(SUM(count), 0) FROM lookups WHERE session = sessions.id) AS lookups
      FROM sessions WHERE started BETWEEN ? AND ?`).all(week[0].date, now);
    const days = new Map(week.map(day => [day.date, day]));
    for (const session of recent) {
      // The database stores session totals, so attribute them to the start day.
      const date = new Date(session.started).setHours(0, 0, 0, 0);
      const day = days.get(date);
      if (day) {
        day.duration += session.duration;
        day.lookups += session.lookups;
      }
    }
    return { current, last, duration, words, history, selected, sessionWords, week };
  } finally {
    db.close();
  }
}

module.exports = { ReadingSession, readOverview };
