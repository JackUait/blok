/**
 * Core UI shows an icon at 16, 20 or 24 px. A 16 px place uses the icon's 16
 * drawing; a 24 px place keeps the line at 1.25 px.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = (path: string): string => readFileSync(resolve(__dirname, '../../../src/components', path), 'utf8');

/** The line that assigns `icon` markup, e.g. `done.innerHTML = IconCheck16;`. */
const assigns = (text: string, target: string): string[] =>
  [...text.matchAll(new RegExp(`${target}\\.innerHTML = (Icon\\w+);`, 'g'))].map(([, name]) => name);

describe('core icon size wiring', () => {
  describe('page title buttons, 16px in page-title.css', () => {
    it('Add icon draws the 16 smile', () => {
      expect(assigns(source('modules/pageTitle/icon-control.ts'), 'button')).toEqual(['IconEmojiSmile16']);
    });

    it('Add cover draws the 16 image', () => {
      expect(assigns(source('modules/pageTitle/cover-control.ts'), 'addButton')).toEqual(['IconImage16']);
    });
  });

  describe('toolbar buttons', () => {
    it.each(['modules/toolbar/plus-button.ts', 'modules/toolbar/settings-toggler.ts'])('%s shows its icon at 24px', (path) => {
      const text = source(path);

      expect(text).toContain('[&_svg]:h-6 [&_svg]:w-6');
      expect(text).not.toContain('22px');
    });

    it('the plus keeps a 1.25px line at 24px', () => {
      expect(source('modules/toolbar/plus-button.ts')).toContain('[&_svg_[stroke-width]]:[stroke-width:1.0417px]');
    });
  });

  describe('popover item', () => {
    const text = source('utils/popover/components/popover-item/popover-item-default/popover-item-default.ts');

    it('draws the submenu chevron with the 16 drawing', () => {
      expect(assigns(text, 'chevronEl')).toEqual(['IconChevronRight16']);
    });

    it('draws the more button with the 16 drawing', () => {
      expect(assigns(text, 'moreEl')).toEqual(['IconDotsHorizontal16']);
    });

    it('sizes the chevron glyph at 16px without the 20px row rule', () => {
      const chevronClass = /private getChevronClass\(\): string \{[\s\S]*?\n {2}\}/.exec(text)?.[0] ?? '';

      expect(chevronClass).toContain('[&_svg]:w-4 [&_svg]:h-4');
      expect(chevronClass).not.toContain('css.icon');
    });
  });

  it('the popover back button shows a 24px chevron with a 1.25px line', () => {
    const text = source('utils/popover/components/popover-header/popover-header.const.ts');

    expect(text).toContain('[&_svg]:w-6 [&_svg]:h-6');
    expect(text).toContain('[&_svg_[stroke-width]]:[stroke-width:1.0417px]');
    expect(text).not.toContain('[&_svg]:w-7');
  });

  it('the colour row check is the 16 drawing at 16px with the shared line', () => {
    const text = source('shared/color-picker.ts');

    expect(assigns(text, 'check')).toEqual(['IconCheck16']);
    expect(text).toContain("'flex size-4 shrink-0 text-text-primary [&>svg]:size-full'");
  });

  it('the Ask AI toggle is the 16 chevron at 16px', () => {
    const text = source('inline-tools/inline-tool-ask-ai.ts');

    expect(assigns(text, 'toggle')).toEqual(['IconChevronDown16']);
    expect(text).toContain('[&_svg]:size-4 [&_svg]:shrink-0');
  });

  it('the annotation buttons use 16 drawings', () => {
    const text = source('inline-tools/inline-tool-annotation.ts');

    expect(assigns(text, 'remove')).toEqual(['IconTrash16']);
    expect(assigns(text, 'done')).toEqual(['IconCheck16']);
  });

  it('the equation done button shows the 16 return mark at 16px', () => {
    const text = source('inline-tools/inline-tool-equation.ts');

    expect(assigns(text, 'done')).toEqual(['IconReturn16']);
    expect(text).not.toContain('[&_svg]:size-3.5');
  });

  describe('link field', () => {
    const text = source('inline-tools/inline-tool-link.ts');

    it('has no icon between the three sizes', () => {
      expect(text).not.toContain('[&_svg]:size-3.5');
    });

    it('uses 16 drawings in its 16px places', () => {
      expect(assigns(text, 'enterHint')).toEqual(['IconReturn16']);
      expect(text).toContain("iconEl.innerHTML = IconWarning16;");
      expect(text).toContain("hit.kind === 'database' ? IconTable16 : IconPage16");

      const typeInfo = /private getLinkTypeInfo[\s\S]*?\n {2}\}/.exec(text)?.[0] ?? '';

      expect(typeInfo.match(/icon: (Icon\w+)/g)).toEqual(['icon: IconMail16', 'icon: IconTableOfContents16', 'icon: IconPhone16', 'icon: IconGlobe16']);
    });

    it('keeps 20 drawings in its 20px rows', () => {
      expect(text).toContain('{ icon: IconGlobe20, titleKey');
      expect(text).toContain('this.createIcon(IconLink20, RECENT_ICON_CLASSES)');
    });
  });

  it('the link hover card uses 16 drawings', () => {
    const text = source('utils/link-hover-card.ts');

    expect(assigns(text, 'globe')).toEqual(['IconGlobe16']);
    expect(assigns(text, 'copyButton')).toEqual(['IconCopy16']);
  });

  it('the assistant bar uses 16 drawings on its 16px buttons', () => {
    const text = source('modules/assistant/assistant-bar.ts');

    expect(text).toContain('this.send.innerHTML = IconArrowUp16;');
    expect(text).toContain('this.labelledButton(ATTR.undo, IconUndo16,');
    expect(text).toContain('this.labelledButton(ATTR.keep, IconCheck16,');
  });

  it('the find bar draws its small menu chevron with the 16 drawing', () => {
    const text = source('modules/find/find-bar.ts');

    expect(text).toContain("this.makeIconButton('find.replaceAll', IconChevronDown16, 'find-replace-menu')");
    expect(text).toContain("this.makeIconButton('find.next', IconChevronDown20, 'find-next')");
  });
});
