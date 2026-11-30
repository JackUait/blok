import { DATA_ATTR } from '../../components/constants/data-attributes';

/** The selected ring's --blok-image-ring-gap in image.css. */
const RING_GAP = 6;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/**
 * The selected ring sits RING_GAP outside the picture, so it can leave the block's
 * content box. Grows the selection tint (main.css reads --_blok-selection-*) on
 * just those sides. Writes go on the content element: one inside the tool root
 * counts as a document change.
 *
 * Measured from the figure, not the ring: the ring animates out when selected.
 *
 * @param figure - The picture's `.blok-image-inner`
 * @param mediaHeight - Height of the picture alone; the ring ends there, not under the caption
 */
export function syncSelectionTint(figure: HTMLElement, mediaHeight: number): void {
  const host = figure.closest<HTMLElement>('[data-blok-tool="image"]')?.parentElement;

  if (!host?.hasAttribute(DATA_ATTR.elementContent)) return;

  // In a table cell the ring moves inside the picture.
  const gap = host.closest('[data-blok-table-cell]') === null ? RING_GAP : 0;
  const box = host.getBoundingClientRect();
  const f = figure.getBoundingClientRect();
  const overhang = {
    top: box.top - (f.top - gap),
    right: f.right + gap - box.right,
    bottom: f.top + mediaHeight + gap - box.bottom,
    left: box.left - (f.left - gap),
  };

  SIDES.forEach((side) => {
    const px = Math.ceil(overhang[side]);
    const name = `--_blok-selection-${side}`;

    if (px > 0) {
      host.style.setProperty(name, `${-px}px`);
    } else {
      host.style.removeProperty(name);
    }
  });
}

/** @param root - The image tool root */
export function clearSelectionTint(root: HTMLElement): void {
  const host = root.parentElement;

  SIDES.forEach((side) => host?.style.removeProperty(`--_blok-selection-${side}`));
}
