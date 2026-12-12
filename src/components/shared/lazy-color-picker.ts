import type { ColorPickerHandle } from './color-picker';

/**
 * A picker built on first use. Menus build their items on every open, and the
 * toolbar asks for a block's tunes on every hover, but few opens reach the
 * swatches.
 * @param build - makes the picker; callers keep the createColorPicker call, which the color laws scan for
 */
export const lazyColorPicker = (build: () => ColorPickerHandle): ColorPickerHandle => {
  const state: { handle: ColorPickerHandle | null } = { handle: null };
  const built = (): ColorPickerHandle => {
    state.handle ??= build();

    return state.handle;
  };

  return {
    get element() {
      return built().element;
    },
    setActiveColor: (color, modeKey) => built().setActiveColor(color, modeKey),
    reset: () => built().reset(),
    focusActiveSwatch: () => built().focusActiveSwatch(),
  };
};
