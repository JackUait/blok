import { TouchHold } from '../../components/utils/touch-hold';

const nothing = (): void => undefined;

/**
 * A finger on a table control that drags by pointer events: held, it drags;
 * moved first, it scrolls. It also keeps the touch from the block drag above.
 */
export class TableControlTouch {
  private readonly touchHold = new TouchHold();
  private isHeld = false;

  /**
   * @param onCancel - a second finger or the system ended the held touch. The pointer itself may live on.
   */
  constructor(private readonly onCancel: () => void) {}

  public watch(control: HTMLElement): void {
    control.addEventListener('touchstart', this.begin, { passive: true });
  }

  /**
   * True while the finger may still turn into a scroll: its moves must not drag.
   * @param e - a pointermove of the control's drag
   */
  public mayScroll(e: PointerEvent): boolean {
    return e.pointerType === 'touch' && !this.isHeld;
  }

  public cancel(): void {
    this.touchHold.cancel();
  }

  private readonly begin = (e: TouchEvent): void => {
    this.isHeld = false;
    this.touchHold.begin(e, {
      onHold: () => {
        this.isHeld = true;
      },
      onMove: nothing,
      onRelease: nothing,
      onCancel: this.onCancel,
    }, { ownMenu: true });
  };
}
