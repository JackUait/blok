import { DATA_ATTR } from '../../../constants';
import { getElementDirection } from '../../../utils/direction';
import type { Block } from '../../../block';
import { NEST_END_STEP } from './nestLevel';

/** Must match the `blok-drop-parent-out` animation in main.css. */
export const DROP_PARENT_FADE_OUT_MS = 100;

const LEAVING = 'leaving';

/** Notion's parent halo sits 2px inside its block's box. */
export const HALO_INSET = 2;

/** Notion's title row of a toggle in a toggle is 30px; Blok's holder starts 4px above it. */
const NESTED_TOGGLE_TOP = 4;

/**
 * A toggle inside a toggle or a list item takes no plate inset (main.css
 * "Block selection"), and its holder holds the space that closes its level.
 * Notion's halo is its box 2px in: from its top to its last shown child's
 * bottom. Undefined for any other block: its halo is the plate's box.
 * @param block - the tinted container
 * @param getById - the block lookup
 */
export const nestedToggleHalo = (block: Block, getById: (id: string) => Block | undefined): { top: number; bottom: number } | undefined => {
  const parent = block.parentId === null ? undefined : getById(block.parentId);

  if (block.name !== 'toggle' || (parent?.name !== 'toggle' && parent?.name !== 'list')) {
    return undefined;
  }
  const shown = Array.from(block.holder.querySelectorAll<HTMLElement>(`[${DATA_ATTR.element}]`))
    .filter(holder => holder.getBoundingClientRect().height > 0);
  const last = shown[shown.length - 1] as HTMLElement | undefined;

  if (last === undefined) {
    return undefined;
  }

  const top = parent?.name === 'toggle' ? NESTED_TOGGLE_TOP + HALO_INSET : HALO_INSET;

  return { top, bottom: block.holder.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom + HALO_INSET };
};

/**
 * Tints the container a drag would drop into, as Notion does. The tint is the
 * holder's ::after (main.css). A container that stops being the target fades
 * out before its mark is removed, so two can show at once for a moment.
 */
export class DropParentTint {
  private current: HTMLElement | null = null;
  private readonly leaving = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  /** The holder the tint shows on now, or null. */
  public get target(): HTMLElement | null {
    return this.current;
  }

  /**
   * Shows the tint on `holder`, or on nothing when it is null.
   * @param holder - the drop parent's holder
   * @param level - how many blocks the container is nested in: Notion's box ends 6px further in per level
   * @param startIndent - how far in from its content the container's own box starts (a list item's row)
   * @param extendBottom - how far below the holder the box ends (a list item's flat children)
   * @param box - the halo's own insets from the holder's top and bottom, where they are not the plate's
   */
  public show(holder: HTMLElement | null, level = 0, startIndent = 0, extendBottom = 0, box?: { top?: number; bottom?: number }): void {
    if (holder === this.current) {
      return;
    }

    if (this.current !== null) {
      this.fadeOut(this.current);
    }

    this.current = holder;

    if (holder === null) {
      return;
    }

    const timer = this.leaving.get(holder);

    if (timer !== undefined) {
      clearTimeout(timer);
      this.leaving.delete(holder);
    }

    const content = holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);
    const holderRect = holder.getBoundingClientRect();
    const contentRect = content instanceof HTMLElement ? content.getBoundingClientRect() : holderRect;

    const endInset = level * NEST_END_STEP;
    const isRtl = getElementDirection(holder) === 'rtl';

    holder.style.setProperty('--drop-parent-left', `${contentRect.left - holderRect.left + (isRtl ? endInset : startIndent)}px`);
    holder.style.setProperty('--drop-parent-right', `${holderRect.right - contentRect.right + (isRtl ? startIndent : endInset)}px`);
    holder.style.setProperty('--drop-parent-extend', `${extendBottom}px`);
    if (box?.top === undefined) {
      holder.style.removeProperty('--drop-parent-top');
    } else {
      holder.style.setProperty('--drop-parent-top', `${box.top}px`);
    }
    if (box?.bottom === undefined) {
      holder.style.removeProperty('--drop-parent-bottom');
    } else {
      holder.style.setProperty('--drop-parent-bottom', `${box.bottom}px`);
    }
    holder.setAttribute(DATA_ATTR.dropParent, '');
  }

  /** Removes every mark at once, with no fade. */
  public clear(): void {
    if (this.current !== null) {
      this.remove(this.current);
      this.current = null;
    }

    for (const [holder, timer] of this.leaving) {
      clearTimeout(timer);
      this.remove(holder);
    }

    this.leaving.clear();
  }

  private fadeOut(holder: HTMLElement): void {
    holder.setAttribute(DATA_ATTR.dropParent, LEAVING);
    this.leaving.set(holder, setTimeout(() => {
      this.leaving.delete(holder);
      this.remove(holder);
    }, DROP_PARENT_FADE_OUT_MS));
  }

  private remove(holder: HTMLElement): void {
    holder.removeAttribute(DATA_ATTR.dropParent);
    holder.style.removeProperty('--drop-parent-left');
    holder.style.removeProperty('--drop-parent-right');
    holder.style.removeProperty('--drop-parent-extend');
    holder.style.removeProperty('--drop-parent-top');
    holder.style.removeProperty('--drop-parent-bottom');
  }
}
