import { Module } from '../../__module';
import type { Block } from '../../block';
import { DATA_ATTR } from '../../constants/data-attributes';
import { Dom } from '../../dom';
import { BlockRendered, BlokMobileLayoutToggled } from '../../events';
import { IconDotsHorizontal16 } from '../../icons';
import { isMobileScreen } from '../../utils/browser';

/** Blocks whose text, if any, is not what they are about: a tap puts no caret in them, so the bar never shows for them. */
const WITH_BUTTON = new Set([
  'image', 'video', 'audio', 'file', 'embed', 'bookmark', 'page', 'breadcrumb', 'table_of_contents', 'math', 'stub',
]);
/** These have nothing else to do on a tap. */
const OPENED_BY_TAP = new Set(['divider', 'spacer']);

/** Text of a callout, a table or columns is in blocks of their own, and the bar has the menu of those. */
const hasOwnText = (block: Block): boolean => block.inputs.some((input) => input.closest(`[${DATA_ATTR.element}]`) === block.holder);

/**
 * The buttons beside a block are for a resting pointer. By touch the bar has their work for a block with text,
 * and the block itself for one without. A block that has neither, such as one of the host, keeps them.
 * @param block - the block the buttons would stand beside
 * @returns whether they may go
 */
export const needsNoBlockButtons = (block: Block): boolean =>
  isMobileScreen() && !window.matchMedia('(any-hover: hover)').matches &&
  (hasOwnText(block) || WITH_BUTTON.has(block.name) || OPENED_BY_TAP.has(block.name));

/** The way into the menu of a block with no text on a phone, where no pointer rests on a block and shows its handle. */
export class PhoneBlockMenu extends Module {
  public prepare(): void {
    this.listeners.on(this.Blok.UI.nodes.redactor, 'click', this.onTap);
    this.eventsDispatcher.on(BlockRendered, this.onRendered);
    this.eventsDispatcher.on(BlokMobileLayoutToggled, this.updateAll);
  }

  public destroy(): void {
    this.listeners.removeAll();
    this.eventsDispatcher.off(BlockRendered, this.onRendered);
    this.eventsDispatcher.off(BlokMobileLayoutToggled, this.updateAll);
  }

  public toggleReadOnly(): void {
    this.updateAll();
  }

  private readonly onRendered = ({ blockId }: { blockId: string }): void => {
    const block = this.isOn() ? this.Blok.BlockManager.getBlockById(blockId) : undefined;

    if (block !== undefined) {
      this.addButton(block);
    }
  };

  private readonly updateAll = (): void => {
    if (this.isOn()) {
      this.Blok.BlockManager.blocks.forEach((block) => this.addButton(block));
    } else {
      this.Blok.UI.nodes.redactor.querySelectorAll(`[${DATA_ATTR.phoneBlockMenu}]`).forEach((button) => button.remove());
    }
  };

  private isOn(): boolean {
    return isMobileScreen() && !this.Blok.ReadOnly.isEnabled;
  }

  private addButton(block: Block): void {
    const { holder, name } = block;

    if (!WITH_BUTTON.has(name) || holder.querySelector(`:scope > [${DATA_ATTR.phoneBlockMenu}]`) !== null) {
      return;
    }
    const button = Dom.make('button', [], {
      [DATA_ATTR.phoneBlockMenu]: name,
      type: 'button',
      'aria-label': this.Blok.I18n.t('a11y.moreOptions'),
      'aria-haspopup': 'menu',
    });

    button.innerHTML = IconDotsHorizontal16;
    button.addEventListener('click', (event) => {
      // The tool under the button must not take the tap, a picture opens on one.
      event.stopPropagation();
      this.openMenu(block, button);
    });
    holder.append(button);
  }

  private readonly onTap = (event: Event): void => {
    if (!this.isOn() || !(event.target instanceof Element)) {
      return;
    }
    const holder = event.target.closest<HTMLElement>('[data-blok-testid="block-wrapper"]');
    const block = holder === null ? undefined : this.Blok.BlockManager.getBlock(holder);

    if (block !== undefined && OPENED_BY_TAP.has(block.name)) {
      this.openMenu(block, block.holder);
    }
  };

  private openMenu(block: Block, anchor: HTMLElement): void {
    // The delete row takes the current block, not the one the menu is for.
    this.Blok.BlockManager.setCurrentBlockByChildNode(anchor);
    void this.Blok.BlockSettings.open(block, anchor);
  }
}
