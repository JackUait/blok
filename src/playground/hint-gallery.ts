import { HINT_DELAY, onHover, PASSING_HINT_DELAY } from '../components/utils/tooltip';

/** Both waits of a hint, on the real tooltip. */
const WAITS = [
  { kind: 'usual', wait: HINT_DELAY, label: 'Any control', why: 'Long enough that a pointer passing by opens nothing, short enough to feel ready.', options: {} },
  { kind: 'passing', wait: PASSING_HINT_DELAY, label: 'Plus and block handle', why: 'The pointer crosses these two on its way to the text, so they wait longer.', options: { delay: PASSING_HINT_DELAY } },
];

const element = (tag: string, className: string, text: string): HTMLElement => {
  const node = document.createElement(tag);

  node.className = className;
  node.textContent = text;

  return node;
};

export const renderHintGallery = (container: HTMLElement): void => {
  const rows = WAITS.map(({ kind, wait, label, why, options }) => {
    const row = element('section', 'mb-8', '');
    const button = element('button', 'mb-2 rounded-lg border border-line px-3 py-1.5 text-sm', `${label}: ${wait} ms`);

    button.setAttribute('data-hint-demo', kind);
    onHover(button, label, options);
    row.append(button, element('p', 'm-0 text-sm text-text-soft', why));

    return row;
  });

  container.replaceChildren(
    element('p', 'mb-8 max-w-xl text-sm', 'A hint shows on hover only. Each one waits again, also right after another, and leaves 60 ms after the pointer. Decided by the user on 2026-12-24.'),
    ...rows
  );
};
