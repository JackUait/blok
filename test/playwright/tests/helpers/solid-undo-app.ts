/**
 * The Solid twin of the inline React and Vue apps in the undo specs. JSX needs a
 * compiler, so the components live in packages/solid/test/e2e and are built by
 * scripts/build-solid-vendor.mjs. Each app here is only the start call, and each
 * object has one app per major of Solid.
 */
const forBoth = (app: (vendor: string) => string): { solid: string; solid1: string } => ({
  solid: app('/test/playwright/fixtures/vendor/solid-app.mjs?_v=1'),
  solid1: app('/test/playwright/fixtures/vendor/solid1-app.mjs?_v=1'),
});

/** A paragraph, a counter with the button `inc` and a paragraph. Sets `window.__ready`. */
export const SOLID_COMMIT_APPS = forBoth((vendor) => `
import { CountTool, startUndo } from '${vendor}';
const { Paragraph } = await import('/dist/tools.mjs?_v=1');
window.__ready = false;
startUndo(document.getElementById('root'), {
  id: 'blok',
  tools: { paragraph: { class: Paragraph }, count: { class: CountTool, config: { button: 'inc' } } },
  data: { blocks: [
    { id: 'c1', type: 'paragraph', data: { text: 'first' } },
    { id: 'k1', type: 'count', data: { count: 0 } },
    { id: 'out', type: 'paragraph', data: { text: 'outside' } },
  ] },
  onReady: (editor) => { window.blokInstance = editor; window.__ready = true; },
});
`);

/** For w4-nested: `?mode=bound` writes each save back into `data`, any other mode passes data one way. */
export const SOLID_BOUND_APPS = forBoth((vendor) => `
import { CountTool, startUndo } from '${vendor}';
const { Paragraph, Header } = await import('/dist/tools.mjs?_v=1');
window.__w4n = { renders: 0, saves: 0, ready: false };
const app = startUndo(document.getElementById('root'), {
  testid: 'editor-container',
  tools: { paragraph: { class: Paragraph }, header: { class: Header }, count: { class: CountTool, config: { button: 'rc-inc' } } },
  data: { blocks: [
    { id: 'p1', type: 'paragraph', data: { text: 'Hello from Solid' } },
    { id: 'rc', type: 'count', data: { count: 0 } },
    { id: 'p2', type: 'paragraph', data: { text: 'Second' } },
  ] },
  onReady: (editor) => {
    window.blokInstance = editor;
    const render = editor.render.bind(editor);
    editor.render = (...args) => { window.__w4n.renders++; return render(...args); };
    window.__w4n.ready = true;
  },
  ...(new URLSearchParams(location.search).get('mode') === 'bound'
    ? { onBound: (data) => { window.__w4n.saves++; window.__w4n.last = data; } }
    : {}),
});
window.__app = { setRo: app.setReadOnly, remount: () => {}, rerender: () => {} };
`);

/** For exact-cont-3: a container that writes each child's index on it. */
export const SOLID_BOX_APPS = forBoth((vendor) => `
import { BoxTool, startUndo } from '${vendor}';
const { Paragraph } = await import('/dist/tools.mjs?_v=1');
startUndo(document.getElementById('root'), {
  id: 'blok',
  tools: { paragraph: { class: Paragraph }, box: { class: BoxTool } },
  data: { blocks: [
    { id: 'vb', type: 'box', data: {}, content: ['k1', 'k2', 'k3'] },
    { id: 'k1', type: 'paragraph', data: { text: 'one' }, parent: 'vb' },
    { id: 'k2', type: 'paragraph', data: { text: 'two' }, parent: 'vb' },
    { id: 'k3', type: 'paragraph', data: { text: 'three' }, parent: 'vb' },
    { id: 'out', type: 'paragraph', data: { text: 'outside' } },
  ] },
  onReady: (editor) => { window.blokInstance = editor; window.__c3ready = true; },
});
`);
