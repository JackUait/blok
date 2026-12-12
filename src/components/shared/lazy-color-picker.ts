import { createColorPicker, type ColorPickerHandle, type ColorPickerOptions } from './color-picker';

/**
 * A picker built on first use. Menus build their items on every open, and the
 * toolbar asks for a block's tunes on every hover, but few opens reach the
 * swatches.
 * @param options - the picker's options
 */
export const createLazyColorPicker = (options: ColorPickerOptions): ColorPickerHandle => {
  const state: { handle: ColorPickerHandle | null } = { handle: null };
  const built = (): ColorPickerHandle => {
    state.handle ??= createColorPicker(options);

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
