import { ALERT_STYLE, type AlertKind } from '../../../markdown/alerts';
import { COLOR_PRESETS } from '../../shared/color-presets';
import { parseUntrustedHtml } from '../../utils/inert-html';

import { CALLOUT_EMOJI_ATTR } from './callout-emoji-attr';
import { CODE_LANGUAGE_ATTR } from './constants';

/**
 * Pre-process Markdown that a site rendered to HTML (GitHub, HackMD) before
 * sanitization. The meaning sits in classes the sanitizer strips:
 * - an alert box (`markdown-alert-tip`, HackMD `alert-info`) becomes a callout,
 *   styled like a pasted `> [!TIP]`;
 * - GitHub's `highlight-source-js` names the code block's language.
 *
 * @param html - raw clipboard HTML
 * @returns the rewritten HTML, or the input when nothing matched
 */
export function preprocessRenderedMarkdown(html: string): string {
  if (!/markdown-alert|alert-|highlight-source-/.test(html)) {
    return html;
  }

  const wrapper = parseUntrustedHtml(html);
  const changed = [
    ...Array.from(wrapper.querySelectorAll('div.markdown-alert')).map(rewriteGitHubAlert),
    ...Array.from(wrapper.querySelectorAll('div.alert[data-startline]')).map(rewriteHackMdAlert),
    ...Array.from(wrapper.querySelectorAll('[class*="highlight-source-"]')).map(stampGitHubCodeLanguage),
  ];

  return changed.some(Boolean) ? wrapper.innerHTML : html;
}

/** HackMD's boxes are Bootstrap alerts. */
const HACKMD_ALERT_KIND: Record<string, AlertKind> = {
  info: 'note',
  success: 'tip',
  warning: 'warning',
  danger: 'caution',
};

/** GitHub's linguist scope names that are not a language Blok knows by that name. */
const GITHUB_SCOPE_LANGUAGE: Record<string, string> = {
  shell: 'bash',
};

const kindFromClass = (element: Element, prefix: string): string | null => {
  const match = Array.from(element.classList).find((name) => name.startsWith(prefix));

  return match === undefined ? null : match.slice(prefix.length);
};

const isAlertKind = (kind: string | null): kind is AlertKind => kind !== null && kind in ALERT_STYLE;

/** Replaces an alert box with an `<aside>` the callout tool reads. */
function toCallout(box: Element, kind: AlertKind, body: Node[]): void {
  const style = ALERT_STYLE[kind];
  const aside = box.ownerDocument.createElement('aside');
  const background = COLOR_PRESETS.find((preset) => preset.name === style.backgroundColor)?.bg;

  aside.setAttribute(CALLOUT_EMOJI_ATTR, style.emoji);
  if (background !== undefined) {
    aside.setAttribute('style', `background-color: ${background}`);
  }
  aside.append(...body);
  box.replaceWith(aside);
}

/** The title line ("Tip") is GitHub's label for the icon; a callout shows the icon. */
function rewriteGitHubAlert(box: Element): boolean {
  const kind = kindFromClass(box, 'markdown-alert-');

  if (!isAlertKind(kind)) {
    return false;
  }
  toCallout(box, kind, Array.from(box.childNodes).filter((node) => !(node instanceof Element && node.classList.contains('markdown-alert-title'))));

  return true;
}

function rewriteHackMdAlert(box: Element): boolean {
  const name = kindFromClass(box, 'alert-');
  const kind = name === null ? undefined : HACKMD_ALERT_KIND[name];

  if (kind === undefined) {
    return false;
  }
  toCallout(box, kind, Array.from(box.childNodes));

  return true;
}

function stampGitHubCodeLanguage(highlight: Element): boolean {
  const scope = kindFromClass(highlight, 'highlight-source-');
  const pre = highlight.querySelector('pre');

  if (scope === null || scope === '' || pre === null) {
    return false;
  }
  pre.setAttribute(CODE_LANGUAGE_ATTR, GITHUB_SCOPE_LANGUAGE[scope] ?? scope);

  return true;
}
