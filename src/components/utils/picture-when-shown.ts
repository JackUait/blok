/** Puts the picture into its control, once. Reads no style, so a loop may call it. */
const putPicture = (control: HTMLElement, draw: () => string | SVGElement): { picture: SVGElement; isNew: boolean } => {
  const drawn = control.querySelector('svg');

  if (drawn !== null) {
    return { picture: drawn, isNew: false };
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

  return { picture: added, isNew: true };
};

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
  const { picture, isNew } = putPicture(control, draw);

  if (fades && isNew) {
    getComputedStyle(picture).opacity;
  }

  return picture;
};

/** On a picture drawn late: never saved, so drawing it is no edit (`utils/mutations.ts`). */
export const LATE_PICTURE = 'data-blok-late-picture';

/** Controls with no picture yet. A `cloneNode` copy is not in here: draw the pictures before the copy is made. */
const waiting = new WeakMap<Element, string>();
const shown = new WeakSet<Element>();

const elementOf = (icon: string): SVGElement => {
  const template = document.createElement('div');

  template.innerHTML = icon;
  const picture = template.querySelector('svg');

  if (picture === null) {
    throw new Error('The picture of a control must be an svg');
  }
  picture.setAttribute(LATE_PICTURE, '');

  return picture;
};

/**
 * Leaves out the picture of a control in a row or card until {@link watchPictures} or {@link drawPictures} asks for it.
 * @param control - a button, or a span right inside one
 */
export const pictureOnFirstShow = (control: HTMLElement, icon: string): void => {
  waiting.set(control, icon);
};

/** Draws every picture left out inside a row, card or cell. For what shows its controls without a pointer or focus. */
export const drawPictures = (part: Element): void => {
  shown.add(part);
  part.querySelectorAll<HTMLElement>('button, button > span').forEach((control) => {
    const icon = waiting.get(control);

    if (icon === undefined) {
      return;
    }
    waiting.delete(control);
    putPicture(control, () => elementOf(icon));
  });
};

/** True once a row or card has its pictures: what is built into it later must draw its own at once. */
export const picturesShown = (holder: Element | null): boolean => holder !== null && shown.has(holder);

/**
 * Draws a row's or card's pictures when the pointer, a finger or focus first comes into it.
 * @param root - the view; it lives as long as its listeners
 * @param holder - selector of a row or card
 */
export const watchPictures = (root: HTMLElement, holder: string): void => {
  const draw = ({ target }: Event): void => {
    const found = target instanceof Element ? target.closest(holder) : null;

    if (found !== null && !shown.has(found)) {
      drawPictures(found);
    }
  };

  // Capture: the view's own listeners measure the control, so its picture must be in.
  root.addEventListener('pointerover', draw, true);
  root.addEventListener('focusin', draw, true);
};
