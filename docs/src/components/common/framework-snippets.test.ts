import { describe, it, expect } from 'vitest';
import { FRAMEWORK_IDS } from '../../contexts/FrameworkContext';
import {
  QUICK_START_SNIPPETS,
  CONFIG_SNIPPETS,
  EDITOR_ACCESS_SNIPPETS,
  TUTORIAL_MOUNT_SNIPPETS,
} from './framework-snippets';

describe('framework-snippets', () => {
  it('provides a quick-start snippet set for every framework', () => {
    for (const id of FRAMEWORK_IDS) {
      expect(QUICK_START_SNIPPETS[id]).toBeDefined();
      expect(QUICK_START_SNIPPETS[id].create.code).toContain('@bloklabs/core');
      expect(QUICK_START_SNIPPETS[id].save.code).toContain('save');
      expect(QUICK_START_SNIPPETS[id].create.language).toBeTruthy();
    }
  });

  it('provides a config snippet for every framework', () => {
    for (const id of FRAMEWORK_IDS) {
      expect(CONFIG_SNIPPETS[id].code).toBeTruthy();
      expect(CONFIG_SNIPPETS[id].language).toBeTruthy();
    }
  });

  it('provides an editor-access snippet for every framework', () => {
    for (const id of FRAMEWORK_IDS) {
      expect(EDITOR_ACCESS_SNIPPETS[id].code).toContain('editor');
      expect(EDITOR_ACCESS_SNIPPETS[id].language).toBeTruthy();
    }
  });

  it('reaches the editor the way each adapter actually exposes it', () => {
    // Vanilla holds the constructed instance directly.
    expect(EDITOR_ACCESS_SNIPPETS.vanilla.code).toContain('new Blok(');
    // React returns Blok | null, so the example guards with optional chaining.
    expect(EDITOR_ACCESS_SNIPPETS.react.code).toContain('useBlok(');
    expect(EDITOR_ACCESS_SNIPPETS.react.code).toContain('editor?.');
    // Vue returns a ref, unwrapped with .value.
    expect(EDITOR_ACCESS_SNIPPETS.vue.code).toContain('editor.value');
    // Svelte takes the config as a function and reads the editor from .current.
    expect(EDITOR_ACCESS_SNIPPETS.svelte.code).toContain('useBlok(() =>');
    expect(EDITOR_ACCESS_SNIPPETS.svelte.code).toContain('.current?.');
    // Solid takes the config as a function and returns an accessor.
    expect(EDITOR_ACCESS_SNIPPETS.solid.code).toContain('createBlok(() =>');
    expect(EDITOR_ACCESS_SNIPPETS.solid.code).toContain('editor()?.');
    // A Solid component body runs once, before the editor exists.
    expect(EDITOR_ACCESS_SNIPPETS.solid.code).toMatch(/= \(\) => editor\(\)\?\./);
    expect(EDITOR_ACCESS_SNIPPETS.solid.code).not.toMatch(/^editor\(\)/m);
    // Angular hands the instance over through its (ready) output.
    expect(EDITOR_ACCESS_SNIPPETS.angular.code).toContain('ready');
  });

  it('imports the matching adapter entry point per framework', () => {
    expect(QUICK_START_SNIPPETS.react.create.code).toContain('@bloklabs/react');
    expect(QUICK_START_SNIPPETS.vue.create.code).toContain('@bloklabs/vue');
    expect(QUICK_START_SNIPPETS.svelte.create.code).toContain('@bloklabs/svelte');
    expect(QUICK_START_SNIPPETS.solid.create.code).toContain('@bloklabs/solid');
    expect(QUICK_START_SNIPPETS.angular.create.code).toContain('@bloklabs/angular');
    // Vanilla uses the core package, not a framework adapter sub-path.
    expect(QUICK_START_SNIPPETS.vanilla.create.code).not.toContain('/react');
    expect(QUICK_START_SNIPPETS.vanilla.create.code).toContain('new Blok(');
  });

  it('keeps the Svelte document in $state.raw and binds it', () => {
    const { code } = QUICK_START_SNIPPETS.svelte.save;

    // A deep $state wraps the whole document in proxies, which makes each save slower.
    expect(code).toContain('$state.raw<OutputData>');
    expect(code).not.toMatch(/\$state[(<]/);
    expect(code).toContain('bind:data={doc}');
  });

  it('writes Solid examples as TSX for Solid 2, with a signal for the document', () => {
    const { create, save } = QUICK_START_SNIPPETS.solid;

    for (const { code, language } of [create, save, CONFIG_SNIPPETS.solid, TUTORIAL_MOUNT_SNIPPETS.solid]) {
      expect(language).toBe('tsx');
      expect(code).toContain('<BlokEditor');
      expect(code).toContain("from '@bloklabs/solid'");
      expect(code).not.toContain('className');
    }
    expect(save.code).toContain('createSignal<OutputData>()');
    expect(save.code).toContain('onSave={setData}');
    expect(save.code).toContain('data()?.blocks');
  });

  it('writes Svelte examples as .svelte files with Svelte 5 syntax', () => {
    const files = [
      QUICK_START_SNIPPETS.svelte.create,
      QUICK_START_SNIPPETS.svelte.save,
      CONFIG_SNIPPETS.svelte,
      TUTORIAL_MOUNT_SNIPPETS.svelte,
    ];

    for (const { code, language } of files) {
      expect(language).toBe('svelte');
      expect(code).toMatch(/^<script lang="ts">\n/);
      expect(code).toContain('<BlokEditor');
      expect(code).not.toMatch(/export let|on:[a-z]/);
    }
  });
});
