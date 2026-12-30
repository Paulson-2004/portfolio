import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Runs the real js/custom.js against a small stand-in for the page, then replays the event sequences that
// Chromium, Firefox and WebKit produce when a press overlaps the theme cross-fade. During the fade its
// overlay covers the page, so either half of a press can land on the root element instead of the button.
const SOURCE = fs.readFileSync(new URL('../../js/custom.js', import.meta.url), 'utf8');

function makeElement(parent = null) {
  const listeners = new Map();
  const classes = new Set();
  const attributes = new Map();
  const element = {
    parent,
    dataset: {},
    style: {},
    textContent: '',
    offsetWidth: 0,
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, on = !classes.has(name)) => (on ? classes.add(name) : classes.delete(name)),
    },
    setAttribute: (name, value) => attributes.set(name, String(value)),
    getAttribute: (name) => attributes.get(name) ?? null,
    removeAttribute: (name) => attributes.delete(name),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, handler) => listeners.set(type, [...(listeners.get(type) ?? []), handler]),
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    dispatch(type, init = {}) {
      const event = { type, target: element, button: 0, clientX: 0, clientY: 0, preventDefault() {}, ...init };
      for (let node = element; node; node = node.parent) node.run(event);
    },
    run: (event) => (listeners.get(event.type) ?? []).forEach((handler) => handler(event)),
    click: () => element.dispatch('click'),
  };
  return element;
}

function loadPage({ saved = 'dark', reducedMotion = false, viewTransitions = true, storage = true, systemDark = true } = {}) {
  const document = makeElement();
  const root = makeElement(document);
  const toggle = makeElement(root);
  const label = makeElement(toggle);
  toggle.getBoundingClientRect = () => ({ left: 100, top: 10, right: 180, bottom: 50, width: 80, height: 40 });
  toggle.querySelector = (selector) => (selector === '.theme-toggle-label' ? label : null);
  root.classList.add('js');

  const pending = [];
  const store = new Map([['portfolio_theme_v1', saved]]);
  const darkQuery = Object.assign(makeElement(), { matches: systemDark });
  const window = makeElement();
  Object.assign(document, {
    documentElement: root,
    body: makeElement(root),
    readyState: 'complete',
    activeElement: null,
    getElementById: (id) => (id === 'theme-toggle' ? toggle : null),
  });
  if (viewTransitions) {
    // Like a browser, run the update later: a second activation can arrive while the first is still pending.
    document.startViewTransition = (update) => {
      pending.push(update);
      return { ready: Promise.reject(new Error('skipped')), finished: Promise.resolve() };
    };
  }
  Object.assign(window, {
    document,
    innerWidth: 1280,
    innerHeight: 800,
    scrollY: 0,
    location: { hash: '', href: 'https://example.test/' },
    localStorage: {
      getItem(key) {
        if (!storage) throw new Error('blocked');
        return store.get(key) ?? null;
      },
      setItem(key, value) {
        if (!storage) throw new Error('blocked');
        store.set(key, value);
      },
    },
    matchMedia: (query) =>
      query.includes('reduced-motion')
        ? Object.assign(makeElement(), { matches: reducedMotion })
        : query.includes('color-scheme')
          ? darkQuery
          : Object.assign(makeElement(), { matches: false }),
    requestAnimationFrame: (callback) => callback(0),
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout() {},
    console,
  });
  window.window = window;
  vm.runInNewContext(SOURCE, window);

  let activations = 0;
  toggle.addEventListener('click', () => (activations += 1));
  const inside = { clientX: 120, clientY: 30 };
  return {
    root,
    toggle,
    label,
    darkQuery,
    pending,
    inside,
    activations: () => activations,
    saved: () => store.get('portfolio_theme_v1'),
    settle: () => pending.splice(0).forEach((update) => update()),
    press({ down, up, click, at = inside, releaseAt = at, button = 0 }) {
      down.dispatch('pointerdown', { ...at, button });
      up.dispatch('pointerup', { ...releaseAt, button });
      if (click) click.dispatch('click', { ...releaseAt, button });
    },
  };
}

test('every press on the theme button activates it once, whichever half the cross-fade covers', () => {
  const sequences = {
    'uncovered press': (p) => ({ down: p.toggle, up: p.toggle, click: p.toggle }),
    'fully covered press': (p) => ({ down: p.root, up: p.root, click: p.root }),
    'fully covered press without a click event': (p) => ({ down: p.root, up: p.root }),
    'fade ends mid-press (Chromium, WebKit)': (p) => ({ down: p.root, up: p.toggle, click: p.root }),
    'fade ends mid-press (Firefox sends no click)': (p) => ({ down: p.root, up: p.toggle }),
    'fade starts mid-press': (p) => ({ down: p.toggle, up: p.root, click: p.root }),
    'fade starts mid-press (WebKit can send no click)': (p) => ({ down: p.toggle, up: p.root }),
  };
  for (const [name, sequence] of Object.entries(sequences)) {
    const page = loadPage();
    page.press(sequence(page));
    page.settle();
    assert.equal(page.activations(), 1, name);
    assert.equal(page.saved(), 'light', name);
    assert.equal(page.root.dataset.themeMode, 'light', name);
  }
});

test('presses that are not activations are ignored', () => {
  const outside = { clientX: 400, clientY: 300 };
  const cases = {
    'press elsewhere': (p) => ({ down: p.root, up: p.root, click: p.root, at: outside }),
    'dragged off the button': (p) => ({ down: p.root, up: p.root, click: p.root, releaseAt: outside }),
    'dragged onto the button': (p) => ({ down: p.root, up: p.root, click: p.root, at: outside, releaseAt: p.inside }),
    'secondary button': (p) => ({ down: p.root, up: p.root, button: 2 }),
  };
  for (const [name, build] of Object.entries(cases)) {
    const page = loadPage();
    page.press(build(page));
    assert.equal(page.activations(), 0, name);
    assert.equal(page.saved(), 'dark', name);
  }
});

test('activations that arrive before the previous theme is painted all count', () => {
  const page = loadPage();
  for (let i = 0; i < 5; i += 1) page.press({ down: page.root, up: page.root, click: page.root });
  assert.equal(page.pending.length, 5);
  page.settle();
  // dark -> light -> system -> dark -> light -> system
  assert.equal(page.saved(), 'system');
  assert.equal(page.root.dataset.themeMode, 'system');
  assert.equal(page.label.textContent, 'System');
});

test('reduced motion and browsers without view transitions switch at once', () => {
  for (const options of [{ reducedMotion: true }, { viewTransitions: false }]) {
    const page = loadPage(options);
    page.toggle.click();
    assert.equal(page.pending.length, 0);
    assert.equal(page.root.dataset.theme, 'light');
  }
});

test('the system theme is followed only in system mode, and blocked storage does not stop switching', () => {
  const page = loadPage({ saved: 'system' });
  page.darkQuery.matches = false;
  page.darkQuery.dispatch('change');
  assert.equal(page.root.dataset.theme, 'light');

  const fixed = loadPage({ saved: 'dark' });
  fixed.darkQuery.matches = false;
  fixed.darkQuery.dispatch('change');
  assert.equal(fixed.root.dataset.theme, 'dark');

  const blocked = loadPage({ storage: false });
  blocked.toggle.click();
  blocked.settle();
  assert.equal(blocked.root.dataset.theme, 'light');
});
