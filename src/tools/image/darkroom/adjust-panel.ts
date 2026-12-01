import type { ImageAdjust } from '../../../../types/tools/image';
import type { I18nInstance } from '../../../components/utils/tools';
import { ADJUST_KEYS } from '../adjust';
import { tr } from '../i18n';
import { createDial } from './dial';

type Adjust = Required<ImageAdjust>;
type Tool = keyof Adjust;

export interface AdjustPanelOptions {
  i18n?: I18nInstance;
  value: Adjust;
  onInput(a: Adjust): void;
  onCommit(a: Adjust): void;
}

export interface AdjustPanel {
  el: HTMLElement;
  /** Moves every slider without callbacks; drops pending key commits. */
  set(a: Adjust): void;
  /** Commits pending key bursts now. Call before undo, Reset or Done. */
  flush(): void;
  destroy(): void;
}

const LABEL_KEYS: Record<Tool, string> = {
  brightness: 'tools.image.adjustBrightness',
  contrast: 'tools.image.adjustContrast',
  saturation: 'tools.image.adjustSaturation',
};

const RANGE = 100;

/** Brightness, contrast and saturation, all on screen at once. */
export function createAdjustPanel(o: AdjustPanelOptions): AdjustPanel {
  const value: Adjust = { ...o.value };
  const root = document.createElement('div');

  root.className = 'blok-darkroom__adjust';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', tr(o.i18n, 'tools.image.adjustTools'));

  const dials = ADJUST_KEYS.map((t) => {
    const dial = createDial({
      min: -RANGE,
      max: RANGE,
      value: value[t],
      label: tr(o.i18n, LABEL_KEYS[t]),
      valueText: String,
      onInput: (v) => {
        value[t] = v;
        o.onInput({ ...value });
      },
      onCommit: (v) => {
        value[t] = v;
        o.onCommit({ ...value });
      },
    });

    dial.box.setAttribute('data-tool', t);
    root.appendChild(dial.box);

    return dial;
  });

  return {
    el: root,
    set(a: Adjust): void {
      Object.assign(value, a);
      ADJUST_KEYS.forEach((t, i) => dials[i].set(value[t]));
    },
    flush(): void {
      dials.forEach((d) => d.flush());
    },
    destroy(): void {
      dials.forEach((d) => d.destroy());
    },
  };
}
