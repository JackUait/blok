import { DATA_ATTR } from '../constants';
import type { BlokEventMap } from '../events';
import { FakeCursorAboutToBeToggled, FakeCursorHaveBeenSet } from '../events';
import { SelectionUtils } from '../selection/index';
import { PLATE, PLATE_LEAVING } from '../utils/block-neighbors';
import { noteSelectedChange } from '../utils/selected-changes';
import { delayTogether } from '../utils/delay-together';
import type { EventsDispatcher } from '../utils/events';
import { prefersReducedMotion } from '../utils/reduced-motion';

import type { StyleManager } from './style-manager';

/** Matches the plate's fade-out in main.css. */
const FADE_OUT_MS = 200;

const afterFade = delayTogether(FADE_OUT_MS);

/**
 * Manages block selection logic including fake cursor behavior.
 * Handles selection state, content styling, and fake cursor coordination.
 */
export class SelectionManager {
  /** Mirrors the holder's attribute. Every keystroke asks every block, and a DOM read costs far more. */
  private isSelected = false;

  private cancelLeaving: (() => void) | null = null;

  /**
   * @param holder - Block's holder element
   * @param getContentElement - Getter for the content element
   * @param getStretched - Getter for stretched state
   * @param blokEventBus - Common blok event bus for fake cursor coordination
   * @param styleManager - StyleManager for content styling
   */
  constructor(
    private readonly holder: HTMLDivElement,
    private readonly getContentElement: () => HTMLElement | null,
    private readonly getStretched: () => boolean,
    private readonly blokEventBus: EventsDispatcher<BlokEventMap> | null,
    private readonly styleManager: StyleManager
  ) {}

  /**
   * Set selected state
   * @param state - true to select, false to remove selection
   */
  public set selected(state: boolean) {
    const wasSelected = this.isSelected;

    this.isSelected = state;
    if (wasSelected !== state) {
      noteSelectedChange();
    }

    // Toggle data attribute
    if (state) {
      this.holder.setAttribute(DATA_ATTR.selected, 'true');
    } else {
      this.holder.removeAttribute(DATA_ATTR.selected);
    }

    this.markPlate(state, wasSelected && !state);

    // Update content element styling via StyleManager
    this.handleFakeCursor(state);

    // Handle fake cursor add/remove
    const fakeCursorWillBeAdded = state && SelectionUtils.isRangeInsideContainer(this.holder);
    const fakeCursorWillBeRemoved = !state && SelectionUtils.isFakeCursorInsideContainer(this.holder);

    if (!fakeCursorWillBeAdded && !fakeCursorWillBeRemoved) {
      return;
    }

    // Emit mutex event
    this.blokEventBus?.emit(FakeCursorAboutToBeToggled, { state });

    if (fakeCursorWillBeAdded) {
      SelectionUtils.addFakeCursor();
    }

    if (fakeCursorWillBeRemoved) {
      SelectionUtils.removeFakeCursor(this.holder);
    }

    this.blokEventBus?.emit(FakeCursorHaveBeenSet, { state });
  }

  /**
   * Get selected state
   */
  public get selected(): boolean {
    return this.isSelected;
  }

  /**
   * Marks the content element the plate is drawn on (main.css): "in" while selected,
   * "out" for the fade-out after, then nothing. The holder carries PLATE_LEAVING for the
   * same time, so block-neighbors.ts can fade a parent's flat children with it.
   * Only recently deselected blocks keep a mark, so idle blocks have no layer.
   * @param selected - the block is selected now
   * @param leaving - the block has just been deselected
   */
  private markPlate(selected: boolean, leaving: boolean): void {
    const content = this.getContentElement();

    // A second clear during the fade lets the fade finish.
    if (!selected && !leaving && this.cancelLeaving !== null) {
      return;
    }

    if (this.cancelLeaving !== null) {
      this.cancelLeaving();
      this.cancelLeaving = null;
      this.holder.removeAttribute(PLATE_LEAVING);
    }

    const fades = leaving && !prefersReducedMotion();

    const mark = selected ? 'in' : 'out';

    if ((selected || fades) && content?.getAttribute(PLATE) !== mark) {
      content?.setAttribute(PLATE, mark);
    } else if (!selected && !fades) {
      content?.removeAttribute(PLATE);
    }

    if (!fades) {
      return;
    }

    this.holder.setAttribute(PLATE_LEAVING, '');
    this.cancelLeaving = afterFade(() => {
      this.cancelLeaving = null;
      this.holder.removeAttribute(PLATE_LEAVING);
      this.getContentElement()?.removeAttribute(PLATE);
    });
  }

  /**
   * Handle fake cursor state and content styling
   * @param state - selection state
   */
  private handleFakeCursor(state: boolean): void {
    const contentElement = this.getContentElement();
    const stretched = this.getStretched();

    if (contentElement) {
      this.styleManager.updateContentState(state, stretched);
    }
  }
}
