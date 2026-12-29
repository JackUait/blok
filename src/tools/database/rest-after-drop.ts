import { restUntilPointerMoves } from '../../components/utils/rest-until-pointer-moves';

export { restUntilPointerMoves };

/** Rests the whole view `el` is drawn in. A drop redraws the view, so the mark sits on the container the tool keeps. */
export const restView = (el: HTMLElement | null): void =>
  restUntilPointerMoves(el?.closest<HTMLElement>('[data-blok-database-board-container]') ?? el);

/**
 * Keeps a dragged card's hover fill until the next press, wherever the pointer goes: Notion does so after
 * Escape and after a drop in the card's own column.
 */
export const holdTintUntilPress = (card: HTMLElement | null | undefined): void => {
  if (card === null || card === undefined || card.hasAttribute('data-tint-held')) return;
  card.setAttribute('data-tint-held', '');
  document.addEventListener('pointerdown', () => card.removeAttribute('data-tint-held'), { once: true, capture: true });
};

/**
 * Hides a focused card's ring until the focus leaves it: a key makes the browser show the ring of a card a press
 * focused. The focus must stay on the card. On <body> the editor sends the next Tab or Enter to the current block.
 */
export const hideRingUntilBlur = (card: HTMLElement): void => {
  if (document.activeElement !== card || card.hasAttribute('data-ring-held')) return;
  card.setAttribute('data-ring-held', '');
  card.addEventListener('blur', () => card.removeAttribute('data-ring-held'), { once: true });
};
