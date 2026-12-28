import { BUILT_IN_INLINE_DESCRIPTIONS } from '../../shared/tool-descriptions/inline';
import type { API, InlineTool } from '../../../types';
import type { MenuConfig } from '../../../types/tools';
import { IconChevronDown16 } from '../icons';
import { assistantActions } from '../modules/assistant/actions';
import { mountCharacter } from '../modules/assistant/character';
import { dressSkillIcon } from '../modules/assistant/skill-icons';
import { css as popoverItemCls } from '../utils/popover/components/popover-item/popover-item-default/popover-item-default.const';
import { PopoverItemType } from '../utils/popover';
import type { PopoverItemParams } from '../utils/popover';
import { isMobileScreen } from '../utils';
import { twMerge } from '../utils/tw';

// Same hover and keyboard-focus tints as the toolbar's own cells.
const BUTTON = 'flex items-center gap-2 h-7 px-2 rounded-(--blok-radius-inner,var(--blok-radius-control)) text-text bg-transparent border-none outline-hidden select-none can-hover:hover:cursor-pointer can-hover:hover:bg-fill-row-hover-overlay data-[blok-focused="true"]:bg-fill-row-hover-overlay mobile:h-(--blok-phone-tool)';

/**
 * "Hand it to Blok" in the inline toolbar: the card's last row. Blok stands beside
 * the button, outside it. The button opens the
 * assistant prompt bar about the selected text; the toggle folds out the
 * built-in skills, each of which opens the bar and sends its prompt at once.
 * Registered only when `agent.assistant` is configured.
 */
export class AskAiInlineTool implements InlineTool {
  public static describe = BUILT_IN_INLINE_DESCRIPTIONS.askAi;

  public static isInline = true;

  public static title = 'Ask AI';

  public static titleKey = 'askAi';

  private readonly api: API;

  /**
   * @param options - tool options
   * @param options.api - editor API
   */
  constructor({ api }: { api: API }) {
    this.api = api;
  }

  public render(): MenuConfig {
    const t = (key: string): string => this.api.i18n.t(key);
    const root = document.createElement('div');
    const row = document.createElement('div');
    const open = this.button(undefined, t('assistant.label'), () => this.run());
    const toggle = document.createElement('button');
    const skills = document.createElement('div');
    const mark = open.querySelector<HTMLElement>('[data-blok-ask-ai-glyph]');

    root.className = 'flex flex-col w-full';
    root.setAttribute('data-blok-ask-ai', '');
    row.className = 'flex items-center gap-1';
    open.className = `${BUTTON} flex-1 min-w-0`;
    open.setAttribute('data-blok-ask-ai-open', '');
    // The label never wraps: font widths differ by OS, so a long one is cut with an ellipsis.
    open.querySelector('[data-blok-ask-ai-label]')?.classList.add('min-w-0', 'truncate');
    if (mark) {
      // He fills the 24px icon box; the shared icon class would shrink his svg to 20px.
      mark.className = 'grid place-items-center w-6 h-6 shrink-0';
      // ask-ai-menu.css seats him on the label's line, beside the plate, with the grab hand over him.
      mark.setAttribute('data-blok-ask-ai-blok', '');
      // He stands outside the button, so a press on him opens nothing and his loops never cross the plate.
      row.append(mark);
      // A press on a plain element drops the selection, and the toolbar closes with it.
      mark.addEventListener('mousedown', (event) => event.preventDefault());
      // He stops by himself when the toolbar closes and he leaves the screen.
      const blok = mountCharacter(mark, 24);

      // He is outside the button, so a press on him needs its own listener.
      blok.pressOn(mark);
      blok.pressOn(open);
    }

    toggle.type = 'button';
    toggle.setAttribute('role', 'menuitem');
    toggle.className = `${BUTTON} justify-center w-7 px-0 mobile:w-(--blok-phone-tool) text-icon-soft [&[aria-expanded=true]_svg]:rotate-180 [&_svg]:transition-transform [&_svg]:size-4 [&_svg]:shrink-0`;
    toggle.setAttribute('aria-label', t('assistant.actions'));
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('data-blok-ask-ai-toggle', '');
    toggle.innerHTML = IconChevronDown16;

    skills.className = 'flex flex-col pt-1';
    skills.setAttribute('data-blok-ask-ai-skills', '');
    skills.hidden = true;
    skills.append(...assistantActions('selection', t).map(({ label, prompt, icon }, index) => {
      const skill = this.button(icon === undefined ? undefined : dressSkillIcon(icon), label, () => this.run(prompt));

      // The card is five cells wide, so a long label wraps.
      skill.className = `${BUTTON} h-auto min-h-7 py-0.5 text-left`;
      skill.setAttribute('data-blok-ask-ai-skill', '');
      skill.style.setProperty('--blok-ask-ai-index', String(index));

      return skill;
    }));

    toggle.addEventListener('click', () => {
      skills.hidden = !skills.hidden;
      toggle.setAttribute('aria-expanded', String(!skills.hidden));
    });

    if (isMobileScreen()) {
      row.append(open);
      root.append(row);

      return [{ type: PopoverItemType.Html, element: root, name: 'askAi' }, this.skillsAsSheet()];
    }
    row.append(open, toggle);
    root.append(row, skills);

    return { type: PopoverItemType.Html, element: root, name: 'askAi' };
  }

  /** The row over the keyboard has no room to fold out in. */
  private skillsAsSheet(): PopoverItemParams {
    const t = (key: string): string => this.api.i18n.t(key);

    return {
      name: 'askAiSkills',
      icon: IconChevronDown16,
      // The toolbar names a tool by its hint.
      hint: { title: t('assistant.actions') },
      children: {
        hideChevron: true,
        items: assistantActions('selection', t).map(({ label, prompt, icon }) => ({
          title: label,
          icon,
          onActivate: () => this.run(prompt),
        })),
      },
    };
  }

  /** Opens the bar, with a skill's prompt if given. The bar reads the selection before the toolbar closes. */
  private run(prompt?: string): void {
    if (prompt === undefined) {
      this.api.agent?.openAssistant();
    } else {
      this.api.agent?.openAssistant({ prompt });
    }
    this.api.inlineToolbar.close();
  }

  private button(icon: string | undefined, label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    const glyph = document.createElement('span');
    const text = document.createElement('span');

    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.className = BUTTON;
    // Grid stacks a skill's ink icon and its coloured copy. A host's own .flex would beat a CSS rule.
    glyph.className = twMerge(popoverItemCls.icon, 'grid place-items-center');
    glyph.setAttribute('aria-hidden', 'true');
    glyph.setAttribute('data-blok-ask-ai-glyph', '');
    // Icons are Blok's own SVG constants, never host input.
    glyph.innerHTML = icon ?? '';
    text.setAttribute('data-blok-ask-ai-label', '');
    text.textContent = label;
    button.append(glyph, text);
    button.addEventListener('click', onClick);

    return button;
  }
}
