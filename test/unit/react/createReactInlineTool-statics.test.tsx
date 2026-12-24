import { describe, expect, it, vi } from 'vitest';
import { createReactInlineTool, type CreateReactInlineToolSpec } from '../../../packages/react/src/createReactInlineTool';

const spec: CreateReactInlineToolSpec = { type: 'tint', component: () => null };

const STATICS = {
  describe: vi.fn(() => ({ summary: 'Tint' })),
  allowCaretShortcut: true,
  replacesToolbar: true,
  tetheredMenu: true,
  nativeCaretShortcut: true,
  hydrate: vi.fn(),
};

describe('statics of createReactInlineTool', () => {
  it.each(Object.entries(STATICS))('puts %s on the tool class', (name, value) => {
    const Tool = createReactInlineTool({ ...spec, statics: { [name]: value } });

    expect(Reflect.get(Tool, name)).toBe(value);
  });

  it.each(Object.keys(STATICS))('leaves %s off when it is not given', (name) => {
    expect(name in createReactInlineTool(spec)).toBe(false);
    expect(name in createReactInlineTool({ ...spec, statics: { [name]: undefined } })).toBe(false);
  });

  it('cannot take over what the factory owns', () => {
    const statics = { isInline: false, type: 'other' } as CreateReactInlineToolSpec['statics'];
    const Tool = createReactInlineTool({ ...spec, statics });

    expect(Tool.isInline).toBe(true);
    expect(Tool.type).toBe('tint');
  });
});
