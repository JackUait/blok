import { vi } from 'vitest';
import type { API, BlockAPI, BlockToolConstructorOptions } from '@/types';
import { createBlockPortalRegistry, type BlockPortalRegistry } from '../../src/block-portal-registry.svelte.js';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY } from '../../src/keys.js';

/** A child block with core's holder and content wrapper. */
export const makeChild = (id: string): BlockAPI => {
  const holder = document.createElement('div');
  const content = document.createElement('div');

  holder.setAttribute('data-blok-id', id);
  content.setAttribute('data-blok-element-content', '');
  holder.appendChild(content);

  return { id, holder } as unknown as BlockAPI;
};

export interface FakeEditor {
  registry: BlockPortalRegistry;
  detach: () => void;
  drag: { active: boolean };
  children: Record<string, BlockAPI[]>;
  emit: ReturnType<typeof vi.fn>;
  options(input?: {
    id?: string;
    data?: Record<string, unknown>;
    readOnly?: boolean;
    config?: Record<string, unknown>;
    origin?: BlockToolConstructorOptions['origin'];
    replaySource?: BlockToolConstructorOptions['replaySource'];
    toolName?: string;
  }): BlockToolConstructorOptions & { block: BlockAPI; dispatchChange: ReturnType<typeof vi.fn> };
}

/** What core and the adapter hand to a tool, with a live registry. */
export const fakeEditor = (context: Map<unknown, unknown> = new Map()): FakeEditor => {
  const registry = createBlockPortalRegistry();
  const detach = registry.attach(context);
  const drag = { active: false };
  const children: Record<string, BlockAPI[]> = {};
  const emit = vi.fn();
  const api = {
    blocks: {
      getChildren: (id: string) => children[id] ?? [],
      getById: () => null,
      get isPointerDragActive() {
        return drag.active;
      },
    },
    events: { emit, on: vi.fn(), off: vi.fn() },
  } as unknown as API;

  return {
    registry,
    detach,
    drag,
    children,
    emit,
    options: ({ id = 'b1', data = {}, readOnly = false, config = {}, origin, replaySource, toolName = 'tool' } = {}) => {
      const dispatchChange = vi.fn();
      const block = { id, dispatchChange, getChildren: () => children[id] ?? [] } as unknown as BlockAPI;

      return {
        data,
        block,
        api,
        readOnly,
        config: { ...config, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: toolName },
        ...(origin === undefined ? {} : { origin }),
        ...(replaySource === undefined ? {} : { replaySource }),
        dispatchChange,
      };
    },
  };
};
