import { describe, it, expect } from 'vitest';
import * as AngularApi from '../../../packages/angular/src/index';

describe('@bloklabs/angular exports', () => {
  it('exports BlokEditorComponent, BlokContentDirective, provideBlok, and BLOK_DEFAULT_CONFIG', () => {
    expect(AngularApi.BlokEditorComponent).toBeDefined();
    expect(AngularApi.BlokContentDirective).toBeDefined();
    expect(typeof AngularApi.provideBlok).toBe('function');
    expect(AngularApi.BLOK_DEFAULT_CONFIG).toBeDefined();
  });

  it('exports the block-authoring surface', () => {
    expect(typeof AngularApi.createAngularBlock).toBe('function');
    expect(typeof AngularApi.injectBlocks).toBe('function');
    expect(typeof AngularApi.injectBlokReady).toBe('function');
    expect(AngularApi.BLOK_BLOCK_CONTEXT).toBeDefined();
  });

  it('exports the editor-instance injection surface', () => {
    expect(typeof AngularApi.injectBlokInstance).toBe('function');
    expect(AngularApi.BLOK_EDITOR_INSTANCE).toBeDefined();
  });

  it('exports BlokTitleComponent (places the page title)', () => {
    expect(AngularApi.BlokTitleComponent).toBeDefined();
  });

  it('exports BreadcrumbsComponent (the breadcrumb bar)', () => {
    expect(AngularApi.BreadcrumbsComponent).toBeDefined();
  });
});
