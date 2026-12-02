// Runs in the bundled Yomitan popup frame.
function observePopupContent(trackWords = false) {
  const entries = document.getElementById('dictionary-entries');
  if (!entries) return;
  const notices = ['no-results', 'no-dictionaries', 'error-extension-unloaded']
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  let previous;
  let paint;
  let lastEntry;

  function hasContent() {
    return entries.childElementCount > 0 || notices.some((notice) => !notice.hidden);
  }

  function publish(ready) {
    if (trackWords) {
      const entry = entries.firstElementChild;
      if (ready && entry && entry !== lastEntry && entry.dataset.type === 'term') {
        const term = entry.querySelector('.headword-term')?.cloneNode(true);
        if (term) {
          for (const annotation of term.querySelectorAll('rt, rp')) annotation.remove();
          window.parent.postMessage({ type: 'rewrite-yomitan-word', word: term.textContent.trim() }, '*');
        }
      }
      lastEntry = entry;
    }
    if (ready === previous) return;
    previous = ready;
    window.parent.postMessage({ type: 'rewrite-yomitan-content', ready }, '*');
  }

  function update() {
    cancelAnimationFrame(paint);
    if (!hasContent()) {
      publish(false);
      return;
    }
    paint = requestAnimationFrame(() => publish(hasContent()));
  }

  const observer = new MutationObserver(update);
  observer.observe(entries, { childList: true });
  for (const notice of notices) observer.observe(notice, { attributes: true, attributeFilter: ['hidden'] });
  update();
}

module.exports = { observePopupContent };
