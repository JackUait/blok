/**
 * Playground page for phone and finger sizes. Token names, values and jobs are read from
 * phone-tokens.css. The parts are real editors in frames as wide as a phone, because phone
 * styles ask about the window. A frame proves the layout, not a real phone.
 */
export const PHONE_PARTS = [
  { part: 'page', label: 'A page' },
  { part: 'table', label: 'A wide table' },
  { part: 'block-menu', label: 'The block menu' },
  { part: 'insert-menu', label: 'The insert menu' },
] as const;

const PHONE = { width: 390, height: 664 };

const element = (tag: string, className: string, text = ''): HTMLElement => {
  const node = document.createElement(tag);

  node.className = className;
  node.textContent = text;

  return node;
};

const tokenRow = ([, name, value, job]: RegExpMatchArray): HTMLElement => {
  const row = element('tr', 'border-b border-line');
  const [nameCell, valueCell, jobCell] = [name, value, job].map((text) => element('td', 'py-1.5 pe-6 text-sm', text));

  row.setAttribute('data-token', name);
  valueCell.setAttribute('data-value', '');
  jobCell.setAttribute('data-job', '');
  row.append(nameCell, valueCell, jobCell);

  return row;
};

const frame = ({ part, label }: typeof PHONE_PARTS[number], theme: 'light' | 'dark'): HTMLElement => {
  const figure = element('figure', 'm-0');
  const view = document.createElement('iframe');

  view.width = String(PHONE.width);
  view.height = String(PHONE.height);
  view.title = `${label}, ${theme}`;
  view.setAttribute('loading', 'lazy');
  view.className = 'border border-line';
  view.src = `/src/playground/mobile-frame.html?part=${part}&theme=${theme}`;
  figure.append(element('figcaption', 'mb-2 text-sm text-text-soft', view.title), view);

  return figure;
};

/** @param sheet - the text of phone-tokens.css */
export const renderMobileGallery = (container: HTMLElement, sheet: string): void => {
  const table = element('table', 'mb-10 border-collapse');
  const frames = element('div', 'flex flex-wrap gap-6');

  table.append(...[...sheet.matchAll(/^\s*(--[\w-]+):\s*([^;]+);\s*(?:\/\*\s*(.*?)\s*\*\/)?/gm)].map(tokenRow));
  frames.append(...PHONE_PARTS.flatMap((part) => [frame(part, 'light'), frame(part, 'dark')]));
  container.replaceChildren(
    element('h2', 'mb-3 text-lg font-semibold', 'Sizes'), table,
    element('h2', 'mb-3 text-lg font-semibold', 'On a phone'), frames
  );
};
