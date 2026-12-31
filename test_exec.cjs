
const fs = require('fs');
// Mock minimal browser environment
global.window = global;
const _store = {};
global.document = {
  body: {
    className: '',
    style: { setProperty: () => {}, removeProperty: () => {} },
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    appendChild: () => {},
    insertAdjacentHTML: () => {}
  },
  head: { appendChild: () => {} },
  documentElement: {
    style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => '' },
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false }
  },
  createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} }, appendChild: () => {}, remove: () => {} }),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  removeEventListener: () => {}
};
global.localStorage = {
  getItem: (k) => _store[k] || null,
  setItem: (k, v) => { _store[k] = String(v); },
  removeItem: (k) => { delete _store[k]; }
};
global.sessionStorage = {
  getItem: (k) => _store[k] || null,
  setItem: (k, v) => { _store[k] = String(v); },
  removeItem: (k) => { delete _store[k]; }
};
global.location = {
  hash: '#house',
  protocol: 'https:',
  hostname: 'localhost',
  href: 'https://localhost:3000/#house'
};
global.navigator = { userAgent: 'Mozilla/5.0' };
global.matchMedia = () => ({ matches: false });
global.addEventListener = () => {};

try {
  require('./script.js');
  console.log('SUCCESS: script.js executed without top-level errors!');
} catch (e) {
  console.error('CAUGHT TOP-LEVEL ERROR:', e);
}
