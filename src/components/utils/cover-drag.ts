/** Where a cover drag starts: the image's vertical position (0–100 %) and the height a full-range drag spans. */
export interface CoverDragStart {
  position: number;
  height: number;
}

/** The height `object-fit: cover` draws the image at; the cover's own height until the image loads. */
export const shownImageHeight = (img: HTMLImageElement, cover: HTMLElement): number => {
  const box = cover.getBoundingClientRect();

  if (img.naturalWidth === 0 || img.naturalHeight === 0) {
    return box.height;
  }

  return img.naturalHeight * Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
};

/**
 * Follows a vertical cover drag on `surface`. Dragging down shows more of the
 * image's top, so it lowers the position. The position given to `move` is
 * clamped to 0–100 and not rounded. `start` returns null to ignore a press.
 * Gives back a function that removes the listeners.
 */
export const trackCoverDrag = (
  surface: HTMLElement,
  options: {
    start(event: PointerEvent): CoverDragStart | null;
    move(position: number): void;
    /**
     * Notion: Escape mid-drag freezes the image, and the release then leaves
     * reposition without saving. Without it, Escape is left alone.
     */
    cancel?(): void;
  }
): (() => void) => {
  const state: { drag: (CoverDragStart & { y: number }) | null; frozen: boolean } = { drag: null, frozen: false };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || state.drag === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    state.frozen = true;
  };

  const onPointerDown = (event: PointerEvent): void => {
    const start = event.button === 0 ? options.start(event) : null;

    if (start === null) {
      return;
    }
    event.preventDefault();
    surface.setPointerCapture?.(event.pointerId);
    state.drag = { ...start, height: start.height || 1, y: event.clientY };
    state.frozen = false;
    if (options.cancel !== undefined) {
      window.addEventListener('keydown', onKeyDown, true);
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (state.drag === null || state.frozen) {
      return;
    }
    const moved = ((event.clientY - state.drag.y) / state.drag.height) * 100;

    options.move(Math.min(100, Math.max(0, state.drag.position - moved)));
  };

  const onEnd = (): void => {
    const cancelled = state.drag !== null && state.frozen;

    state.drag = null;
    state.frozen = false;
    window.removeEventListener('keydown', onKeyDown, true);
    if (cancelled) {
      options.cancel?.();
    }
  };

  surface.addEventListener('pointerdown', onPointerDown);
  surface.addEventListener('pointermove', onPointerMove);
  surface.addEventListener('pointerup', onEnd);
  surface.addEventListener('pointercancel', onEnd);
  // A window blur mid-drag takes the capture without a pointerup.
  surface.addEventListener('lostpointercapture', onEnd);

  return (): void => {
    // Torn down, not released: no cancel.
    state.drag = null;
    onEnd();
    surface.removeEventListener('pointerdown', onPointerDown);
    surface.removeEventListener('pointermove', onPointerMove);
    surface.removeEventListener('pointerup', onEnd);
    surface.removeEventListener('pointercancel', onEnd);
    surface.removeEventListener('lostpointercapture', onEnd);
  };
};
