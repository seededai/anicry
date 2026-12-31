
const jsdom = require('jsdom');
const { JSDOM } = jsdom;
const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'http://localhost:3000/#house',
  runScripts: 'dangerously'
});
const { window } = dom;
window.matchMedia = () => ({ matches: false });
try {
  dom.window.eval(require('fs').readFileSync('script.js', 'utf8'));
  console.log('SUCCESS: script.js executed without top-level errors!');
} catch (e) {
  console.error('CAUGHT ERROR:', e);
}
