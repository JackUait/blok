import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inlineToolContext } from '../src/contexts';
import { useInlineTool, type InlineToolHandle } from '../src/inline-tool';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, publicConfigOf } from '../src/keys';
import { solid } from '../src/solid-runtime';
import { cleanup, renderView } from './fixtures/harness';

afterEach(cleanup);

describe('publicConfigOf', () => {
  it('hides the keys of the adapter from the tool', () => {
    const config = { level: 2, [BLOK_REGISTRY_CONFIG_KEY]: {}, [BLOK_TOOL_NAME_CONFIG_KEY]: 'x' };

    expect(publicConfigOf(config)).toEqual({ level: 2 });
  });
});

describe('useInlineTool', () => {
  it('gives the handle of the tool around the component', () => {
    const handle = {} as unknown as InlineToolHandle;
    const seen: unknown[] = [];

    renderView(() =>
      inlineToolContext.provide(handle, () =>
        solid.component(() => {
          seen.push(useInlineTool());

          return null;
        }, {})
      )
    );

    expect(seen).toEqual([handle]);
    expect(seen[0]).toBe(handle);
  });

  it('says where it works when there is no tool', () => {
    const errors: unknown[] = [];

    renderView(() =>
      solid.component(() => {
        try {
          useInlineTool();
        } catch (error) {
          errors.push(error);
        }

        return null;
      }, {})
    );

    expect(errors).toEqual([new Error('[Blok] useInlineTool() works only in a component of createSolidInlineTool.')]);
  });
});

describe('published types', () => {
  const read = (file: string): string => readFileSync(resolve(import.meta.dirname, '../types', file), 'utf8');

  it('of the two majors differ only in where JSX comes from', () => {
    expect(read('solid1.d.ts')).toBe(
      read('index.d.ts').replace("import type { JSX } from '@solidjs/web';", "import type { JSX } from 'solid-js';")
    );
  });

  it('shared by the two majors name no web package', () => {
    expect(read('common.d.ts')).not.toMatch(/@solidjs\/web|\bJSX\./);
  });
});
