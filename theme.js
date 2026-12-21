// Theme: follows the phone's light/dark setting (auto), or is forced dark or light from the header.
(() => {
  const KEY = 'fridge-day-planner-theme-v1';
  const MODES = ['auto', 'dark', 'light'];
  const LABELS = { auto: 'Theme: auto', dark: 'Theme: dark', light: 'Theme: light' };
  const query = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const root = document.documentElement;

  function readMode() {
    try {
      const saved = localStorage.getItem(KEY);
      return MODES.includes(saved) ? saved : 'auto';
    } catch {
      return 'auto';
    }
  }

  let mode = readMode();

  function apply() {
    const dark = mode === 'dark' || (mode === 'auto' && !!query && query.matches);
    root.classList.toggle('dark', dark);
    root.dataset.theme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#151a14' : '#f5f3eb');
    const button = document.querySelector('#theme-button');
    if (button) {
      button.textContent = LABELS[mode];
      button.setAttribute('aria-label', `${LABELS[mode]}. Press to change`);
    }
  }

  apply();
  if (query) {
    if (query.addEventListener) query.addEventListener('change', apply);
    else if (query.addListener) query.addListener(apply);
  }

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('#theme-button');
    apply();
    if (!button) return;
    button.addEventListener('click', () => {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      try {
        localStorage.setItem(KEY, mode);
      } catch {
        // The choice still applies until the page is closed.
      }
      apply();
      if (typeof announce === 'function') announce(LABELS[mode]);
    });
  });

  window.addEventListener('storage', event => {
    if (event.key === KEY) {
      mode = readMode();
      apply();
    }
  });
})();
