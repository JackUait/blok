/**
 * Marks `host` `data-resting` until the next pointer move. After a drop Notion shows no hover
 * controls under the still pointer. A drop redraws the list, so the mark sits on a host that stays.
 */
export const restUntilPointerMoves = (host: HTMLElement | null): void => {
  // Already resting: its pointermove listener is still waiting.
  if (host === null || host.hasAttribute('data-resting')) return;
  host.setAttribute('data-resting', '');
  document.addEventListener('pointermove', () => host.removeAttribute('data-resting'), { once: true, capture: true });
};
