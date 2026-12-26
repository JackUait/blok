import { vi } from 'vitest';
import type { API, BlockAPI, Blok, BlockToolConstructorOptions } from '@/types';
import { createBlockRegistry, type BlockRegistry } from '../../src/block-registry';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY } from '../../src/keys';
import type { Scope } from '../../src/runtime-contract';
import { solid } from '../../src/solid-runtime';
import { provideTheme, renderView } from './harness';

/** The scope of a component that shows an editor. `cleanup` ends its app. */
export const appScope = (theme?: string): Scope => {
  const taken: Scope[] = [];
  const take = (): unknown => {
    taken.push(solid.scope());

    return null;
  };

  renderView(() => (theme === undefined ? take() : provideTheme(theme, take)));

  return taken[0];
};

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
  registry: BlockRegistry;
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
export const fakeEditor = (context: { theme?: string; editor?: Blok } = {}): FakeEditor => {
  const registry = createBlockRegistry();
  const detach = registry.attach(appScope(context.theme), () => context.editor ?? null);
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
        config: { ...config, [BLOK_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: toolName },
        ...(origin === undefined ? {} : { origin }),
        ...(replaySource === undefined ? {} : { replaySource }),
        dispatchChange,
      };
    },
  };
};
