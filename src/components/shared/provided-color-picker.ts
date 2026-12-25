import type { createColorPicker } from './color-picker';

type CreateColorPicker = typeof createColorPicker;

const provided: { create: CreateColorPicker | null } = { create: null };

/**
 * The editor hands its picker to the tools. A tool that imported the picker
 * itself would put it, and the hints it uses, into an app that takes one tool.
 * @param create - the editor's picker factory
 */
export const provideColorPicker = (create: CreateColorPicker): void => {
  provided.create = create;
};

/** The editor's picker factory, or null where no editor runs. */
export const providedColorPicker = (): CreateColorPicker | null => provided.create;
