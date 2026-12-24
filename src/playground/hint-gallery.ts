import { HINT_DELAY, onHover, PASSING_HINT_DELAY, TAB_HINT_DELAY } from '../components/utils/tooltip';

/** Every wait and side of a hint, on the real tooltip. */
const WAITS = [
  { kind: 'usual', wait: HINT_DELAY, label: 'Any control', why: 'Long enough that a pointer passing by opens nothing, short enough to feel ready.', options: {} },
  { kind: 'passing', wait: PASSING_HINT_DELAY, label: 'Plus and block handle', why: 'The pointer crosses these two on its way to the text, so they wait longer.', options: { delay: PASSING_HINT_DELAY } },
  { kind: 'tab', wait: TAB_HINT_DELAY, label: 'View tab', why: 'Its name already shows, so the hint is only for a pointer that rests. Start edges line up.', options: { delay: TAB_HINT_DELAY, align: 'start' } },
  { kind: 'at-once', wait: 0, label: 'Table add bar', why: 'It shows only near the pointer, so reaching it is on purpose.', options: { atOnce: true } },
  { kind: 'above', wait: HINT_DELAY, label: 'Above', why: 'Tools on a block, the selection toolbar, comments and everything in a database.', options: { placement: 'top' } },
  { kind: 'below', wait: HINT_DELAY, label: 'Below', why: 'Bars at the top of a page, the plus button and the block handle, view tabs and pickers.', options: { placement: 'bottom' } },
  { kind: 'beside', wait: HINT_DELAY, label: 'Beside', why: 'Rows of a menu or picker, and the name of a property.', options: { placement: 'right' } },
] as const;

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
    element('p', 'mb-8 max-w-xl text-sm', 'A hint shows on hover after a wait, and on Tab at once. A click never shows one, and Escape hides it. Each one waits again, also right after another, and leaves 60 ms after the pointer. Decided by the user on 2026-12-24.'),
    ...rows
  );
};
