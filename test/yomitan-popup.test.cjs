const assert = require('node:assert/strict');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const { observePopupContent } = require('../src/yomitan-popup.cjs');

test('popup stays hidden until an entry or a Yomitan notice is ready to paint', () => {
  const entries = { childElementCount: 0 };
  const noResults = { hidden: true };
  const states = [];
  let changed;
  let frame;
  runInNewContext(`(${observePopupContent})()`, {
    document: { getElementById: (id) => ({ 'dictionary-entries': entries, 'no-results': noResults }[id]) },
    window: { parent: { postMessage: ({ ready }) => states.push(ready) } },
    MutationObserver: class {
      constructor(callback) { changed = callback; }
      observe() {}
    },
    requestAnimationFrame: (callback) => { frame = callback; },
    cancelAnimationFrame: () => { frame = undefined; },
  });

  assert.deepEqual(states, [false]);
  entries.childElementCount = 1;
  changed();
  assert.deepEqual(states, [false]);
  frame();
  assert.deepEqual(states, [false, true]);

  entries.childElementCount = 0;
  changed();
  assert.deepEqual(states, [false, true, false]);
  noResults.hidden = false;
  changed();
  frame();
  assert.deepEqual(states, [false, true, false, true]);
});

test('the word observer counts fresh result entries, including the same headword at another position', () => {
  const entries = { childElementCount: 1 };
  const words = [];
  let changed;
  let frame;
  function showWord() {
    entries.firstElementChild = {
      dataset: { type: 'term' },
      querySelector: () => ({ cloneNode: () => ({ textContent: '魔物', querySelectorAll: () => [] }) }),
    };
  }
  showWord();
  runInNewContext(`(${observePopupContent})(true)`, {
    document: { getElementById: (id) => id === 'dictionary-entries' ? entries : null },
    window: { parent: { postMessage: ({ word }) => { if (word) words.push(word); } } },
    MutationObserver: class {
      constructor(callback) { changed = callback; }
      observe() {}
    },
    requestAnimationFrame: (callback) => { frame = callback; },
    cancelAnimationFrame: () => { frame = undefined; },
  });

  frame();
  changed();
  frame();
  assert.deepEqual(words, ['魔物']);
  showWord();
  changed();
  frame();
  assert.deepEqual(words, ['魔物', '魔物']);
});
