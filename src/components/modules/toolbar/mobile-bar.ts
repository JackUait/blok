import { Module } from '../../__module';
import { DATA_ATTR } from '../../constants/data-attributes';
import { Dom } from '../../dom';
import { BlokMobileLayoutToggled } from '../../events';
import { IconDotsHorizontal20, IconPlus20, IconTrash20, IconUndo20 } from '../../icons';
import { isMobileScreen } from '../../utils/browser';
import { askBeforeDelete, deleteAsker, holdsLockedRoot } from '../../utils/delete-confirm';
import { promoteToTopLayer, removeFromTopLayer } from '../../utils/top-layer';
import { visibleArea, watchVisibleArea } from '../../utils/visible-area';

/** The tools a finger has instead of keys. They stand on the keyboard while the caret is in the text of a phone. */
export class MobileBar extends Module {
  private bar: HTMLElement | null = null;
  private stopFitting: (() => void) | null = null;

  public prepare(): void {
    this.listeners.on(document, 'focusin', this.update);
    this.listeners.on(document, 'focusout', this.onFocusOut);
    this.eventsDispatcher.on(BlokMobileLayoutToggled, this.update);
  }

  public destroy(): void {
    this.listeners.removeAll();
    this.eventsDispatcher.off(BlokMobileLayoutToggled, this.update);
    this.hide();
  }

  private readonly update = (): void => {
    if (this.isTyping()) {
      this.show();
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

    return isMobileScreen() && !this.Blok.ReadOnly.isEnabled &&
      activeElement instanceof HTMLElement && activeElement.isContentEditable && this.Blok.UI.nodes.redactor.contains(activeElement);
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
    bar.append(
      this.tool('a11y.insertBlock', IconPlus20, () => this.Blok.Toolbar.insertBelowCurrent()),
      this.tool('tools.image.shortcutUndo', IconUndo20, () => this.Blok.HistoryAPI.press('undo')),
      this.tool('blockSettings.delete', IconTrash20, () => void this.deleteCurrent()),
      this.tool('a11y.moreOptions', IconDotsHorizontal20, () => {
        this.Blok.Toolbar.moveAndOpen();
        void this.Blok.BlockSettings.open();
      })
    );
    this.Blok.UI.nodes.wrapper.append(bar);
    promoteToTopLayer(bar);
    this.bar = bar;
    this.fit();
    this.stopFitting = watchVisibleArea(this.fit);
  }

  private hide(): void {
    this.stopFitting?.();
    this.stopFitting = null;
    if (this.bar !== null) {
      removeFromTopLayer(this.bar);
      this.bar.remove();
      this.bar = null;
    }
  }

  private readonly fit = (): void => {
    this.bar?.style.setProperty('--_blok-bar-covered', `${visibleArea().covered}px`);
  };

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

  private tool(label: string, icon: string, onPress: () => void): HTMLElement {
    const button = Dom.make('button', [], { type: 'button', 'aria-label': this.Blok.I18n.t(label) });

    button.innerHTML = icon;
    button.addEventListener('click', onPress);

    return button;
  }
}
