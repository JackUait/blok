import { App } from './App';
import { Documents } from './Documents';
import { Features } from './Features';
import { Leave } from './Hooks';
import { render } from './major';

export { BoxTool, CountTool, startUndo } from './undo';

// Each takes `tools`, so they come from the same core build as the editor, and `onEditor`.

/** One editor. `withTitle` shows a page title, `withBlocks` starts with the blocks of tools.jsx. */
export const start = (target, props) => {
  render(() => <App {...props} />, target);
};

/** Two documents and a switch between them. `keyed` shows them with a keyed `Show`. */
export const startDocuments = (target, props) => {
  render(() => <Documents {...props} />, target);
};

/** A block with every hook a gesture reaches, and the props that change it live. */
export const startFeatures = (target, props) => {
  render(() => <Features {...props} />, target);
};

/** An editor of `createBlok`, `useBlocks`, `useBlokReady` and a breadcrumb bar. */
export const startHooks = (target, props) => {
  render(() => <Leave {...props} />, target);
};
