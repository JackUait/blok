import type { ModuleConfig } from '../../../types-internal/module-config';
import { EditingModule } from '../editing';
import type * as EditingKit from '../editing/kit';
import { BlockSelectionKeys } from './composers/blockSelectionKeys';
import type { BlockEvents as EditingBlockEvents } from './index';

/**
 * Keys on blocks. A reader copies and moves a block selection with the code
 * here; every key that types or edits is in the editing kit.
 */
export class BlockEvents extends EditingModule<EditingBlockEvents> {
  private ownSelectionKeys: BlockSelectionKeys | null = null;

  /** One for reading and editing, so a selection's keys go on after a switch. */
  private get selectionKeys(): BlockSelectionKeys {
    this.ownSelectionKeys ??= new BlockSelectionKeys(this.Blok, (event) => this.extendBlockSelection(event));

    return this.ownSelectionKeys;
  }

  public get emojiTrigger(): EditingBlockEvents['emojiTrigger'] | undefined {
    return this.real?.emojiTrigger;
  }

  public get pageReferenceTrigger(): EditingBlockEvents['pageReferenceTrigger'] | undefined {
    return this.real?.pageReferenceTrigger;
  }

  public handleCommandC(event: ClipboardEvent): void {
    this.selectionKeys.handleCopy(event);
  }

  /** @returns true when an action took the key */
  public handleSelectionKey(event: KeyboardEvent): boolean {
    return this.selectionKeys.dispatch(event);
  }

  public extendBlockSelection(event: KeyboardEvent): void {
    if (this.real !== null) {
      this.real.extendBlockSelection(event);
    } else {
      this.Blok.CrossBlockSelection.toggleBlockSelectedState(event.key === 'ArrowDown');
    }
  }

  public keydown(event: KeyboardEvent): void {
    this.real?.keydown(event);
  }

  public keyup(event: KeyboardEvent): void {
    this.real?.keyup(event);
  }

  public input(event: InputEvent): void {
    this.real?.input(event);
  }

  public compositionend(event: CompositionEvent): void {
    this.real?.compositionend(event);
  }

  public handleCommandX(event: ClipboardEvent): void {
    this.real?.handleCommandX(event);
  }

  public clearCrossBlockTextSelectionForPaste(): Promise<boolean> {
    return this.real?.clearCrossBlockTextSelectionForPaste() ?? Promise.resolve(false);
  }

  protected build(kit: typeof EditingKit, options: ModuleConfig): EditingBlockEvents {
    const real = new kit.BlockEvents(options);

    real.shareSelectionKeys(this.selectionKeys);

    return real;
  }
}
