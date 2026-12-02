const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { ReadingSession, readOverview } = require('../src/reading-stats.cjs');

test('overviews count foreground intervals and distinct confirmed headwords across launches', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rewrite-stats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'stats.sqlite');
  let now = 0;
  const { week, ...empty } = readOverview(file);
  assert.deepEqual(empty, {
    current: null, last: null, duration: 0, words: [], history: [], selected: null, sessionWords: [],
  });
  assert.equal(week.length, 7);
  const first = new ReadingSession(file, () => now);
  first.setReading(true);
  first.record('我慢');
  first.record('我慢');
  now = 1500;
  first.setReading(false);
  first.record('無効');
  now += 10000;
  first.setReading(true);
  now += 4000;
  first.checkpoint();
  assert.equal(readOverview(file).duration, 5500);
  first.close();
  const next = new ReadingSession(file, () => now);
  next.setReading(true);
  next.record('魔物');
  const active = readOverview(file);
  assert.equal(active.current.duration, 0);
  assert.equal(active.last.duration, 5500);
  assert.equal(readOverview(file, { sessionId: active.current.id }).selected, null);
  assert.deepEqual(active.words.map(w => [w.word, w.current, w.last, w.total]),
    [['我慢', 0, 2, 2], ['魔物', 1, 0, 1]]);
  now += 500;
  next.close();
  const overview = readOverview(file);
  assert.equal(overview.duration, 6000);
  assert.equal(overview.current, null);
  assert.equal(overview.last.duration, 500);
  assert.deepEqual(overview.words.map(w => [w.word, w.current, w.last, w.total]),
    [['我慢', 0, 0, 2], ['魔物', 0, 1, 1]]);
});

test('session history returns only that session’s words and the week counts sessions by local start date', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rewrite-stats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'stats.sqlite');
  new ReadingSession(file).close();
  const db = new DatabaseSync(file);
  const addSession = db.prepare('INSERT INTO sessions (id, started, duration) VALUES (?, ?, ?)');
  addSession.run(1, new Date(2026, 10, 24, 23, 59).getTime(), 300000);
  addSession.run(2, new Date(2026, 10, 25).getTime(), 180000);
  addSession.run(3, new Date(2026, 10, 30, 23, 59).getTime(), 240000);
  addSession.run(4, new Date(2026, 10, 30, 23, 59).getTime(), 60000);
  db.exec(`INSERT INTO lookups VALUES (1, '我慢', 10), (2, '我慢', 3), (3, '我慢', 2), (3, '魔物', 1)`);
  db.close();

  const now = new Date(2026, 11, 1, 12).getTime();
  const overview = readOverview(file, { now, sessionId: 2 });
  assert.deepEqual(overview.history.map(({ id }) => id), [4, 3, 2, 1]);
  assert.equal(overview.selected.duration, 180000);
  assert.deepEqual(overview.sessionWords.map(({ word, total }) => [word, total]), [['我慢', 3]]);
  assert.equal(overview.week[0].date, new Date(2026, 10, 25).getTime());
  assert.deepEqual(overview.week.map(({ duration, lookups }) => [duration, lookups]), [
    [180000, 3], [0, 0], [0, 0], [0, 0], [0, 0], [300000, 3], [0, 0],
  ]);
  assert.deepEqual(readOverview(file, { now, sessionId: 4 }).sessionWords, []);
});

test('existing overview databases retain their history when live session tracking is added', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rewrite-stats-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'stats.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    CREATE TABLE sessions(id INTEGER PRIMARY KEY, started INTEGER NOT NULL, duration REAL NOT NULL DEFAULT 0);
    CREATE TABLE lookups(session INTEGER NOT NULL, word TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY(session, word));
    INSERT INTO sessions VALUES (1, 100, 42000);
    INSERT INTO lookups VALUES (1, '魔物', 3);
  `);
  legacy.close();
  assert.equal(readOverview(file).last.duration, 42000);
  const live = new ReadingSession(file, () => 0);
  try {
    live.setReading(true);
    const overview = readOverview(file);
    assert.equal(overview.current.id, 2);
    assert.equal(overview.last.id, 1);
    assert.equal(overview.words[0].total, 3);
  } finally {
    live.close();
  }
});
