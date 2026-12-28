/**
 * The picture of a control that only shows on hover, drawn the first time it is
 * asked for. For a control that every row or card has: the pictures nobody sees
 * otherwise make each change of a long list slower. The control itself, its
 * name and its size must not wait for the picture.
 * @param control - the button that holds the picture and nothing else drawn
 * @param draw - an icon, or an element made for this control
 * @param fades - the picture changes right after: the browser must see it at rest first, or it skips the fade
 */
export const pictureWhenShown = (control: HTMLElement, draw: () => string | SVGElement, { fades = false } = {}): SVGElement => {
  const drawn = control.querySelector('svg');

  if (drawn !== null) {
    return drawn;
  }
  const picture = draw();

  if (typeof picture === 'string') {
    control.insertAdjacentHTML('beforeend', picture);
  } else {
    control.appendChild(picture);
  }
  const added = control.querySelector('svg');

  if (added === null) {
    throw new Error('The picture of a control must be an svg');
  }
  if (fades) {
    getComputedStyle(added).opacity;
  }

  return added;
};
