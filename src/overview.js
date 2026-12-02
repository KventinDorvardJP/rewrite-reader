const byId = id => document.getElementById(id);
const formatCount = new Intl.NumberFormat();
const formatDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const wordOrder = new Intl.Collator('ja');
const historySelect = byId('history');
const wordSearch = byId('word-search');
const wordSort = byId('word-sort');
const unavailable = '—';

function duration(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function lookupCount(words, column = 'total') {
  return words.reduce((sum, entry) => sum + entry[column], 0);
}

function formatLookups(count) {
  return `${formatCount.format(count)} ${count === 1 ? 'lookup' : 'lookups'}`;
}

function renderSummary({ current, last, duration: total, words }) {
  const session = current ?? last;
  byId('status').textContent = session
    ? `${current ? 'Current session' : 'Last completed session'} started ${new Date(session.started).toLocaleString()}`
    : 'No sessions recorded yet. Play Rewrite+ with the live overlay to begin.';
  byId('current-time').textContent = current ? duration(current.duration) : unavailable;
  byId('last-time').textContent = last ? duration(last.duration) : unavailable;
  byId('total-time').textContent = duration(total);
  for (const [column, active] of Object.entries({ current, last, total: true })) {
    byId(`${column}-count`).textContent = active ? formatCount.format(lookupCount(words, column)) : unavailable;
    byId(`${column}-words`).textContent = active
      ? formatCount.format(words.filter(entry => entry[column] > 0).length) : unavailable;
  }
}

function renderWeek(week) {
  const time = week.reduce((sum, day) => sum + day.duration, 0);
  const lookups = week.reduce((sum, day) => sum + day.lookups, 0);
  byId('week-total').textContent = `${duration(time)} · ${formatLookups(lookups)}`;
  const body = byId('week-days');
  body.replaceChildren();
  for (const day of week) {
    const row = body.insertRow();
    row.insertCell().textContent = formatDay.format(day.date);
    row.insertCell().textContent = duration(day.duration);
    row.insertCell().textContent = formatCount.format(day.lookups);
  }
}

let historyKey;
function renderHistory({ history, selected, sessionWords }) {
  const key = JSON.stringify(history.map(({ id, started }) => [id, started]));
  if (key !== historyKey) {
    historyKey = key;
    historySelect.replaceChildren(new Option('All sessions', ''));
    for (const { id, started } of history) {
      historySelect.add(new Option(new Date(started).toLocaleString(), id));
    }
  }
  historySelect.disabled = history.length === 0;
  historySelect.value = selected?.id ?? '';
  const description = byId('history-status');
  description.hidden = !selected;
  if (selected) {
    description.textContent = `${duration(selected.duration)} reading · ${formatLookups(lookupCount(sessionWords))} · ${formatCount.format(sessionWords.length)} distinct words`;
  }
}

const normalizeWord = text => text.normalize('NFKC').toLowerCase();
let snapshot;
let wordsKey;
function renderWords() {
  if (!snapshot) return;
  const { current, last, selected, words, sessionWords } = snapshot;
  const source = selected ? sessionWords : words;
  const query = normalizeWord(wordSearch.value.trim());
  wordSort.options.namedItem('sort-all').textContent = selected ? 'Session lookups' : 'All-time lookups';
  for (const option of [wordSort.options[1], wordSort.options[2]]) {
    option.hidden = Boolean(selected);
    option.disabled = Boolean(selected);
  }
  if (selected && wordSort.selectedOptions[0]?.disabled) wordSort.value = 'total';
  const sortBy = wordSort.value;
  const key = JSON.stringify([current?.id, last?.id, selected?.id, source, query, sortBy]);
  if (key === wordsKey) return;
  wordsKey = key;
  const matches = source.filter(({ word }) => normalizeWord(word).includes(query));
  matches.sort((a, b) => {
    const byCount = sortBy === 'word' ? 0 : b[sortBy] - a[sortBy];
    return byCount || wordOrder.compare(a.word, b.word);
  });
  byId('empty').textContent = query ? 'No words match your search.'
    : selected ? 'No lookups in this session.' : 'Your first word lookup will appear here.';
  byId('empty').hidden = matches.length > 0;
  byId('words').hidden = matches.length === 0;
  byId('word-current').hidden = Boolean(selected);
  byId('word-last').hidden = Boolean(selected);
  byId('word-total').textContent = selected ? 'Lookups' : 'All time';
  const body = byId('words').tBodies[0];
  body.replaceChildren();
  for (const entry of matches) {
    const row = body.insertRow();
    const cell = row.insertCell();
    cell.lang = 'ja';
    cell.textContent = entry.word;
    if (!selected) {
      row.insertCell().textContent = current ? formatCount.format(entry.current) : unavailable;
      row.insertCell().textContent = last ? formatCount.format(entry.last) : unavailable;
    }
    row.insertCell().textContent = formatCount.format(entry.total);
  }
}

let refreshing = false;
async function refresh() {
  if (refreshing || document.hidden) return;
  const selectedId = Number(historySelect.value);
  refreshing = true;
  try {
    const data = await window.readOverview(selectedId);
    if (Number(historySelect.value) !== selectedId) return;
    snapshot = data;
    renderSummary(data);
    renderWeek(data.week);
    renderHistory(data);
    renderWords();
  } catch (error) {
    byId('status').textContent = 'Could not read local statistics. ' + error.message;
  } finally {
    refreshing = false;
    if (Number(historySelect.value) !== selectedId) void refresh();
  }
}

refresh();
historySelect.addEventListener('change', refresh);
wordSearch.addEventListener('input', renderWords);
wordSort.addEventListener('change', renderWords);
window.addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5000);
