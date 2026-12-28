import { Module } from '../../__module';
import { DATA_ATTR } from '../../constants/data-attributes';
import { Dom } from '../../dom';
import { BlockChanged, BlokMobileLayoutToggled } from '../../events';
import {
  IconArrowUp20, IconAt20, IconChevronLeft20, IconDotsHorizontal20, IconImage20, IconIndent20, IconKeyboardHide20, IconLetterCase20, IconMoveDown20, IconOutdent20, IconPlus20,
  IconRedo20, IconReplace20, IconTrash20, IconUndo20
} from '../../icons';
import { SelectionUtils } from '../../selection';
import { askBeforeDelete, deleteAsker, holdsLockedRoot } from '../../utils/delete-confirm';
import { removeFromTopLayer } from '../../utils/top-layer';
import { caretStyles, hasCaretStyles } from './caret-styles';
import { canOutdent, getIndentTarget } from '../blockEvents/composers/structural-siblings';
import { standOnKeyboard } from '../../utils/stand-on-keyboard';
import { isPhoneTouch } from '../../utils/touch-hold';
import { visibleArea } from '../../utils/visible-area';
import { findScrollableAncestor } from '../drag/utils/findScrollableAncestor';

/** The tools a finger has instead of keys. They stand on the keyboard while the caret is in the text of a phone. */
export class MobileBar extends Module {
  private bar: HTMLElement | null = null;
  private stopFitting: (() => void) | null = null;
  private stopWatching: (() => void) | null = null;
  private fittedHeight = 0;
  private refreshFrame: number | null = null;
  /** The tools that are off at times, with the rule of each. */
  private readonly changing = new Map<HTMLElement, () => boolean>();
  /** The formats of the text style row, with the rule that says which are on. */
  private readonly pressed = new Map<HTMLElement, () => boolean>();

  public prepare(): void {
    this.listeners.on(document, 'focusin', this.update);
    this.listeners.on(document, 'focusout', this.onFocusOut);
    this.eventsDispatcher.on(BlokMobileLayoutToggled, this.update);
    this.Blok.InlineToolbar.onStandsInBar = this.update;
  }

  public destroy(): void {
    this.listeners.removeAll();
    this.eventsDispatcher.off(BlokMobileLayoutToggled, this.update);
    this.hide();
  }

  private readonly update = (): void => {
    if (this.isTyping()) {
      this.show();
      this.refresh();
    } else {
      this.hide();
    }
  };

  /** Undo draws blocks again and puts the caret back in the same task. */
  private readonly onFocusOut = (): void => {
    queueMicrotask(this.update);
  };

  private isTyping(): boolean {
    const { activeElement } = document;

    return isPhoneTouch() && !this.Blok.ReadOnly.isEnabled && !this.Blok.InlineToolbar.standsInBar &&
      activeElement instanceof HTMLElement && activeElement.isContentEditable && this.Blok.UI.nodes.redactor.contains(activeElement) &&
      // A block may hold an editor of its own, which has its own bar.
      activeElement.closest(`[${DATA_ATTR.editor}]`) === this.Blok.UI.nodes.wrapper;
  }

  private show(): void {
    if (this.bar !== null) {
      return;
    }
    const bar = Dom.make('div', [], {
      [DATA_ATTR.mobileBar]: '',
      role: 'toolbar',
      'aria-label': this.Blok.I18n.t('a11y.textFormatting'),
    });

    // A press that takes the focus closes the keyboard.
    bar.addEventListener('mousedown', (event) => event.preventDefault());
    const row = Dom.make('div', [], { [DATA_ATTR.mobileBarTools]: '' });

    this.showTools(row);
    bar.append(row, this.tool('mobileBar.hideKeyboard', IconKeyboardHide20, () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }));
    this.Blok.UI.nodes.wrapper.append(bar);
    this.bar = bar;
    this.stopFitting = standOnKeyboard(bar, this.fit);
    this.stopWatching = this.watchContent();
  }

  private clearRow(row: HTMLElement): void {
    this.changing.clear();
    this.pressed.clear();
    row.replaceChildren();
    row.scrollTo({ left: 0, behavior: 'instant' });
  }

  private showTools(row: HTMLElement): void {
    const { BlockManager, HistoryAPI, YjsManager } = this.Blok;
    const image = this.Blok.Tools.blockTools.has('image')
      ? [this.tool('toolNames.image', IconImage20, () => void this.insertImage())]
      : [];

    this.clearRow(row);
    row.append(
      this.tool('a11y.insertBlock', IconPlus20, () => this.Blok.Toolbar.insertBesideCurrent()),
      this.tool('tools.image.markupTextStyles', IconLetterCase20, () => this.showStyles(row), () => {
        const { currentBlock } = BlockManager;

        return currentBlock !== undefined && hasCaretStyles(currentBlock, document.activeElement);
      }),
      ...image,
      this.tool('popover.convertTo', IconReplace20, () => void this.openMenu('convert-to')),
      this.tool('tools.image.shortcutUndo', IconUndo20, () => HistoryAPI.press('undo'), () => YjsManager.canUndo()),
      this.tool('tools.image.shortcutRedo', IconRedo20, () => HistoryAPI.press('redo'), () => YjsManager.canRedo()),
      this.tool('tools.linkPaste.mention', IconAt20, () => this.writeMention()),
      this.tool('blockSettings.delete', IconTrash20, () => void this.deleteCurrent(), () => this.canDelete()),
      this.tool('mobileBar.indent', IconIndent20, () => this.pressTab(false), () => this.canIndent()),
      this.tool('mobileBar.outdent', IconOutdent20, () => this.pressTab(true), () => this.canOutdent()),
      this.tool('tools.database.layoutMoveUp', IconArrowUp20, () => BlockManager.moveCurrentBlockUp(), () => BlockManager.canMoveCurrentBlock('up')),
      this.tool('tools.database.layoutMoveDown', IconMoveDown20, () => BlockManager.moveCurrentBlockDown(), () => BlockManager.canMoveCurrentBlock('down')),
      this.tool('a11y.moreOptions', IconDotsHorizontal20, () => void this.openMenu())
    );
  }

  /** Formats for the text that is typed next. */
  private showStyles(row: HTMLElement): void {
    const { currentBlock } = this.Blok.BlockManager;

    if (currentBlock === undefined) {
      return;
    }
    const styles = caretStyles(currentBlock);

    this.clearRow(row);
    row.append(this.tool('a11y.back', IconChevronLeft20, () => {
      this.showTools(row);
      this.refresh();
    }));
    styles.forEach((style) => {
      const button = this.tool(style.titleKey, style.icon, () => {
        style.toggle();
        this.refresh();
      });

      this.pressed.set(button, style.isActive);
      row.append(button);
    });
    this.refresh();
  }

  private hide(): void {
    this.stopFitting?.();
    this.stopFitting = null;
    this.stopWatching?.();
    this.stopWatching = null;
    this.changing.clear();
    this.pressed.clear();
    this.fittedHeight = 0;
    if (this.bar !== null) {
      removeFromTopLayer(this.bar);
      this.bar.remove();
      this.bar = null;
    }
  }

  private readonly fit = (): void => {
    const { height } = visibleArea();

    // A page the person scrolls fires here too, with the same height, and must not be pulled back.
    if (height !== this.fittedHeight) {
      this.fittedHeight = height;
      this.keepLineSeen();
    }
  };

  private watchContent(): () => void {
    // Typed text reaches the history a moment after the block says that it changed.
    const stopDocument = this.Blok.YjsManager.onBlocksChanged(this.refreshSoon);

    this.eventsDispatcher.on(BlockChanged, this.refreshSoon);
    document.addEventListener('selectionchange', this.refreshSoon);

    return () => {
      stopDocument();
      this.eventsDispatcher.off(BlockChanged, this.refreshSoon);
      document.removeEventListener('selectionchange', this.refreshSoon);
      if (this.refreshFrame !== null) {
        cancelAnimationFrame(this.refreshFrame);
        this.refreshFrame = null;
      }
    };
  }

  private readonly refreshSoon = (): void => {
    this.refreshFrame ??= requestAnimationFrame(() => {
      this.refreshFrame = null;
      this.refresh();
      this.keepLineSeen();
    });
  };

  private refresh(): void {
    this.changing.forEach((isOn, button) => {
      const off = String(!isOn());

      if (button.getAttribute('aria-disabled') !== off) {
        button.setAttribute('aria-disabled', off);
      }
    });
    this.pressed.forEach((isActive, button) => {
      const on = String(isActive());

      if (button.getAttribute('aria-pressed') !== on) {
        button.setAttribute('aria-pressed', on);
      }
    });
  }

  /** The browser keeps the caret above the keyboard, but it does not know about the bar. */
  private keepLineSeen(): void {
    const field = document.activeElement;

    if (this.bar === null || !(field instanceof HTMLElement)) {
      return;
    }
    const caret = SelectionUtils.rect;
    // An empty line has no box of the caret.
    const line = caret.height > 0 ? caret : field.getBoundingClientRect();
    const { top } = this.bar.getBoundingClientRect();
    const hidden = line.bottom + line.height - top;

    // A line far under the bar was scrolled away by the person.
    if (hidden > 0 && line.top < window.innerHeight) {
      (findScrollableAncestor(field) ?? window).scrollBy({ top: hidden, behavior: 'instant' });
    }
  }

  private async insertImage(): Promise<void> {
    const { BlockManager, BlocksAPI } = this.Blok;
    const { currentBlock } = BlockManager;

    if (currentBlock !== undefined) {
      await BlocksAPI.create('image', { parentId: currentBlock.parentId, position: { after: currentBlock.id }, focus: true });
    }
  }

  /** Written as typed text, so its list opens by the same path as from the keyboard. */
  private writeMention(): void {
    const field = document.activeElement;
    const selection = SelectionUtils.get();

    if (field === null || selection === null || selection.rangeCount === 0) {
      return;
    }
    const before = document.createRange();

    before.selectNodeContents(field);
    before.setEnd(selection.getRangeAt(0).startContainer, selection.getRangeAt(0).startOffset);
    const sign = /\S$/.test(before.toString()) ? ' @' : '@';

    // eslint-disable-next-line @typescript-eslint/no-deprecated -- no other API inserts text as a user edit
    document.execCommand('insertText', false, sign);
  }

  private async openMenu(page?: string): Promise<void> {
    this.Blok.Toolbar.moveAndOpen();
    await this.Blok.BlockSettings.open();
    if (page !== undefined) {
      this.Blok.BlockSettings.openPage(page);
    }
  }

  private canDelete(): boolean {
    const { currentBlock } = this.Blok.BlockManager;

    return currentBlock !== undefined && !holdsLockedRoot([currentBlock]);
  }

  /** Where Tab does something else than indent the block, the tools follow the key: code indents its line, a cell goes on to the next one. */
  private canIndent(): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock } = BlockManager;

    return currentBlock !== undefined && !this.isInCell(currentBlock.holder) &&
      (currentBlock.tool.isLineBreaksEnabled || getIndentTarget(BlockManager, currentBlock) !== null);
  }

  private canOutdent(): boolean {
    const { BlockManager } = this.Blok;
    const { currentBlock } = BlockManager;

    return currentBlock !== undefined && !this.isInCell(currentBlock.holder) &&
      (currentBlock.tool.isLineBreaksEnabled || canOutdent(BlockManager, currentBlock));
  }

  private isInCell(holder: HTMLElement): boolean {
    return holder.closest('[data-blok-table-cell-blocks]') !== null;
  }

  /** The key itself, because lists and code have their own answer to it. */
  private pressTab(shiftKey: boolean): void {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey, bubbles: true, cancelable: true }));
  }

  private async deleteCurrent(): Promise<void> {
    const { BlockManager, BlocksAPI } = this.Blok;
    const block = BlockManager.currentBlock;

    if (block === undefined || holdsLockedRoot([block])) {
      return;
    }
    const asker = deleteAsker([block]);

    if (asker !== undefined && !await askBeforeDelete(this.Blok, asker, [block])) {
      return;
    }
    await BlocksAPI.delete(BlockManager.getBlockIndex(block));
  }

  private tool(label: string, icon: string, onPress: () => void, isOn?: () => boolean): HTMLElement {
    const button = Dom.make('button', [], { type: 'button', 'aria-label': this.Blok.I18n.t(label) });

    button.innerHTML = icon;
    // Not `disabled`: a press on a disabled button would go through to the page.
    button.addEventListener('click', () => {
      if (isOn?.() ?? true) {
        onPress();
      }
    });
    if (isOn !== undefined) {
      this.changing.set(button, isOn);
    }

    return button;
  }
}
