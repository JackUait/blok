import type { ModuleConfig } from '../../../types-internal/module-config';
import type { Block } from '../../block';
import { EditingModule } from '../editing';
import type * as EditingKit from '../editing/kit';
import type { DragController } from './DragController';

/** Dragging blocks. The code is DragController, in the editing kit. */
export class DragManager extends EditingModule<DragController> {
  public get isDragging(): boolean {
    return this.real?.isDragging ?? false;
  }

  public retarget(): void {
    this.real?.retarget();
  }

  public cancelTracking(): void {
    this.real?.cancelTracking();
  }

  public setupDragHandle(dragHandle: HTMLElement, block: Block): () => void {
    return this.real?.setupDragHandle(dragHandle, block) ?? ((): void => undefined);
  }

  public trackSelectionDrag(event: MouseEvent, block: Block): void {
    this.real?.trackSelectionDrag(event, block);
  }

  public duplicateBlocksInPlace(...args: Parameters<DragController['duplicateBlocksInPlace']>): Promise<Block[]> {
    return this.real?.duplicateBlocksInPlace(...args) ?? Promise.resolve([]);
  }

  protected build(kit: typeof EditingKit, options: ModuleConfig): DragController {
    return new kit.DragController(options);
  }
}
