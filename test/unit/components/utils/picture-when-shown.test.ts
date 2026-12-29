import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IconPlus16 } from '../../../../src/components/icons';
import { pictureOnFirstShow, pictureWhenShown, watchPictures } from '../../../../src/components/utils/picture-when-shown';

describe('pictureWhenShown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws an icon once and hands back the same picture after that', () => {
    const control = document.createElement('button');
    const draw = vi.fn(() => IconPlus16);
    const first = pictureWhenShown(control, draw);

    expect(control.querySelectorAll('svg')).toHaveLength(1);
    expect(pictureWhenShown(control, draw)).toBe(first);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('takes an element made for the control', () => {
    const control = document.createElement('button');
    const picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    expect(pictureWhenShown(control, () => picture)).toBe(picture);
    expect(picture.parentElement).toBe(control);
  });

  it('shows the picture at rest to the browser only when it fades right after', () => {
    const read = vi.spyOn(window, 'getComputedStyle');

    pictureWhenShown(document.createElement('button'), () => IconPlus16);
    expect(read).not.toHaveBeenCalled();

    const fading = document.createElement('button');
    const picture = pictureWhenShown(fading, () => IconPlus16, { fades: true });

    expect(read).toHaveBeenCalledWith(picture);
    pictureWhenShown(fading, () => IconPlus16, { fades: true });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('pictures of a row redrawn under a pointer at rest', () => {
  const frame = { reports: [] as Array<() => void> };
  const under = vi.fn<(x: number, y: number) => Element | null>();

  const paint = (): void => {
    frame.reports.splice(0).forEach((report) => report());
  };

  const view = (): HTMLElement => {
    const root = document.createElement('div');

    watchPictures(root, '[data-row]');
    document.body.append(root);

    return root;
  };

  const rowIn = (root: Element): HTMLElement => {
    const row = document.createElement('div');
    const button = document.createElement('button');

    row.setAttribute('data-row', '');
    pictureOnFirstShow(button, IconPlus16);
    row.append(button);
    root.append(row);

    return row;
  };

  const send = (target: Element, type: string, pointerType: string, clientX = 30): void => {
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY: 40 }), { pointerType }));
  };

  const rest = (target: Element, x?: number): void => {
    send(target, 'pointermove', 'mouse', x);
    send(target, 'mousemove', 'mouse', x);
  };

  /** Rows drawn from here on ask only because of where the mouse is. */
  const settle = (): void => {
    paint();
    under.mockClear();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    frame.reports = [];
    under.mockReset().mockReturnValue(null);
    vi.stubGlobal('ResizeObserver', class {
      private readonly report: () => void;

      constructor(report: () => void) {
        this.report = report;
      }

      public observe(): void {
        frame.reports.push(this.report);
      }

      public disconnect(): void {
        frame.reports = frame.reports.filter((report) => report !== this.report);
      }
    });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: under });
  });

  afterEach(() => {
    paint();
    Reflect.deleteProperty(document, 'elementFromPoint');
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws them before the paint, with no event, also when the whole view is new', () => {
    const old = view();

    rest(rowIn(old));
    paint();
    old.remove();

    const root = view();
    const [row, other] = [rowIn(root), rowIn(root)];

    under.mockReturnValue(row);
    expect(row.querySelector('svg')).toBeNull();
    paint();

    expect(under).toHaveBeenLastCalledWith(30, 40);
    expect(row.querySelectorAll('svg')).toHaveLength(1);
    expect(other.querySelector('svg')).toBeNull();
  });

  it('draws them in a card and in the card around it', () => {
    const outer = rowIn(view());
    const inner = document.createElement('div');

    outer.append(inner);
    watchPictures(inner, '[data-row]');
    rest(outer);
    const row = rowIn(inner);

    under.mockReturnValue(row);
    paint();

    expect(row.querySelectorAll('svg')).toHaveLength(1);
    expect(outer.querySelectorAll(':scope > button > svg')).toHaveLength(1);
  });

  it('asks what is under the pointer once for all rows, and not while they are built', () => {
    const root = view();

    rest(rowIn(root));
    settle();
    Array.from({ length: 50 }, () => rowIn(root));

    expect(under).not.toHaveBeenCalled();
    paint();
    expect(under).toHaveBeenCalledTimes(1);
  });

  it('asks nothing while the mouse is outside the views', () => {
    const root = view();
    const page = document.createElement('div');

    document.body.append(page);
    rest(rowIn(root));
    rest(page);
    under.mockReturnValue(page);
    settle();
    rowIn(root);
    rowIn(view());
    paint();

    expect(under).not.toHaveBeenCalled();
  });

  it('asks once when what the mouse was on is gone, then knows that it is outside', () => {
    const old = view();
    const root = view();

    settle();
    rest(rowIn(old));
    settle();
    old.remove();
    under.mockReturnValue(document.body);
    rowIn(root);
    paint();
    rowIn(root);
    paint();

    expect(under).toHaveBeenCalledTimes(1);
  });

  it('asks nothing after the mouse left the page', () => {
    const root = view();

    rest(rowIn(root));
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    settle();
    rowIn(root);
    paint();

    expect(under).not.toHaveBeenCalled();
  });

  it('asks nothing after a tap, though the browser sends a mouse move for it', () => {
    const root = view();
    const row = rowIn(root);

    rest(row);
    send(row, 'pointerdown', 'touch');
    send(row, 'mousemove', '');
    settle();
    rowIn(root);
    paint();

    expect(under).not.toHaveBeenCalled();
  });
});
