#!/usr/bin/env node
// Writes scripts/design-token-uses.json: one "when to use it" sentence per color token.
//
// Usage: node scripts/generate-design-token-uses.mjs <notion-tokens-lab dir>
//
// Reads from the lab dir (research data, not in the repo):
//   notion-tokens.json     Notion CSS name -> { names[0]: theme path, light, dark, ... }
//   usage.json             per token: live paint profile + Notion code style keys
//   lab/plain-names.json   Notion CSS name -> Blok plain name
//   lab/kinds.json         Notion CSS name -> [class, twin or alias target]
//   lab/rules.json         measured jobs: [group, [[job, path, notion, blok, evidence], ...]]
//
// Order of precedence: measured jobs (rules.json) > role templates > class
// templates > hand-written component texts > a text built from the path.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const lab = process.argv[2];

if (!lab) {
  console.error('usage: node scripts/generate-design-token-uses.mjs <notion-tokens-lab dir>');
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => JSON.parse(readFileSync(resolve(lab, file), 'utf8'));

const tokens = read('notion-tokens.json');
const usage = read('usage.json');
const plain = read('lab/plain-names.json');
const kinds = read('lab/kinds.json');
const rules = read('lab/rules.json');

const COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'red'];

// From the "What each color means" rules. Colors not listed carry no meaning.
const MEANING = {
  red: 'error, destructive action, stop',
  yellow: 'warning, pending',
  green: 'success, connected',
  blue: 'link, primary action, selection, focus',
  orange: 'light warning, type error, temporary filter',
  purple: 'automation, code, paused',
};

// One template per color role. `c` is the color word. The blue jobs from
// rules.json hold for every color: swap blue for the part's color.
const ROLE = {
  'text.primary': (c) => `Tag text in a ${c} tag or option; main text inside any ${c} part.`,
  'text.secondary': (c) => `Supporting text in ${c} parts.`,
  'text.tertiary': (c) => `Quiet text (metadata, captions) in ${c} parts.`,
  'text.disabled': (c) => `Disabled text in ${c} parts.`,
  'text.disabledTranslucent': (c) => `Placeholder in an editable ${c} field; see-through, so it works on any ${c} fill.`,
  'text.inversePrimary': (c) => `Text on a solid ${c} accent fill.`,
  'text.inverseSecondary': (c) => `Second line or hint on a solid ${c} accent fill.`,
  'text.accentPrimary': (c) => `Strong ${c} accent text.`,
  'icon.primary': (c) => `Strong icons in ${c} parts (same value as ${c} main text).`,
  'icon.secondary': (c) => `Most icons in ${c} parts.`,
  'icon.tertiary': (c) => `Quieter icons in ${c} parts.`,
  'icon.disabled': (c) => `Disabled icons in ${c} parts.`,
  'icon.accentPrimary': (c) => `Number bar and ring, status dots and accent icons in ${c}.`,
  'icon.inversePrimary': (c) => `Icons on a solid ${c} accent fill.`,
  'icon.inverseSecondary': (c) => `Quieter icons on a solid ${c} accent fill.`,
  'border.primary': (c) => `Outlines of ${c} cards and fields.`,
  'border.secondary': (c) => `Soft dividers inside ${c} parts.`,
  'border.strong': (c) => `Strong dividers in ${c} parts.`,
  'border.primaryTranslucent': (c) => `Control outlines over ${c} surfaces; see-through.`,
  'border.secondaryTranslucent': (c) => `Cell and divider lines over ${c} surfaces; see-through.`,
  'border.strongTranslucent': (c) => `Scrollbar thumb or strong line over ${c} surfaces; see-through.`,
  'border.accentPrimary': (c) => `${c} accent line: an active ${c} chip or filter outline.`,
  'border.inversePrimary': (c) => `Outline on a solid ${c} accent fill.`,
  'background.primary': (c) => `Page-level ${c} fill: a ${c} surface or banner.`,
  'background.secondary': (c) => `Soft ${c} surface fill, stronger than the ${c} page fill.`,
  'background.tertiary': (c) => `Strong ${c} fill: ${c} badges and pills.`,
  'background.elevated': (c) => `Board card on a ${c} column; any raised ${c} surface.`,
  'background.interactive': (c) => `Opaque hover fill on a ${c} surface; prefer the -overlay twin.`,
  'background.interactiveTranslucent': (c) => `Hover on a row or item inside a ${c} surface.`,
  'background.primaryTranslucent': (c) => `Board column fill in ${c}; a see-through ${c} wash.`,
  'background.secondaryTranslucent': (c) => `Hover on a ${c} button.`,
  'background.tertiaryTranslucent': (c) => `Tag fill in ${c}; press on a ${c} button.`,
  'background.accentPrimary': (c) => `Solid ${c} accent fill: a ${c} primary button or dot.`,
  'background.accentSecondary': (c) => `Softer solid ${c} accent fill.`,
};

const ACCENT_ROLES = new Set(['text.accentPrimary', 'icon.accentPrimary', 'border.accentPrimary', 'background.accentPrimary']);

// Neutral roles no measured job covers.
const NEUTRAL = {
  'background.interactive': 'Opaque hover fill; prefer --blok-fill-hover-overlay, which works over any surface.',
  'background.primaryTranslucent': 'Clear page fill for fades and pills that must show what is under them.',
  'background.accentSecondary': 'Softer solid gray accent fill: pills.',
  'border.inversePrimary': 'Outline on a solid dark or accent fill.',
  'border.accentPrimary': 'Neutral accent line: an active chip or filter pill outline.',
  'icon.inversePrimary': 'Icons on a solid dark or accent fill (tooltip, primary button).',
  'icon.inverseSecondary': 'Quieter icons on a solid dark or accent fill.',
};

const SHADOW_SIZE = {
  sm: 'small cards, grouped buttons, text inputs',
  md: 'tooltips and page cards',
  lg: 'popups and menus',
  scrim: 'modal dialogs',
  diffuse: 'a soft, wide glow under preview cards',
};

// App component colors. Each says which part it is for.
const COMPONENT = {
  primaryBlack: 'Black in light, white in dark: strongest ink, or a black button.',
  pageTitlePlaceholderTextColor: 'Placeholder of an empty page title.',
  tableFrozenFilterDividerColor: 'Divider after frozen table columns while a filter is on.',
  tableFrozenSelectedDividerColor: 'Divider after frozen table columns while they are selected.',
  linkDecorationColor: 'Underline of a link.',
  opacityLinkDecorationColor: 'Faint underline of a link.',
  regularEmojiColor: 'Ink for emoji drawn as text.',
  sidebarSecondaryColor: 'Section labels and page icons in the sidebar.',
  sidebarItemSelectedBackground: 'Fill of the current sidebar item.',
  sidebarSecondaryBackground: 'Fill of a secondary sidebar.',
  contentBackgroundTransparent: 'Clear end of a fade over page content.',
  cardContentBackgroundTransparent: 'Clear end of a fade over card content.',
  overlaySmokescreen: 'Dim layer behind an overlay.',
  calendarItemBackground: 'Fill of a calendar item.',
  calendarItemHoveredBackground: 'Fill of a hovered calendar item.',
  calendarEventHoveredBackground: 'Fill of a hovered calendar event.',
  popoverBackground: 'Fill of a popover card.',
  popoverWaxPaperBackground: 'Frosted fill of a preview popover or shimmer.',
  boardItemDefaultBackground: 'Fill of a board card on an uncolored column.',
  collectionGalleryPreviewCardBackground: 'Fill of a gallery card preview.',
  modalUnderlayBackground: 'Dim layer under a modal.',
  beigeBannerBackground: 'Fill of a beige promo banner.',
  darkBannerBackground: 'Fill of a dark promo banner.',
  keyboardDoneBarBackground: 'Fill of the phone keyboard done bar.',
  keyboardActionBarBackground: 'Fill of the phone keyboard action bar.',
  UIUserAvatarInnerOutline: 'Inner outline of a user avatar.',
  UIUserAvatarIdleOutline: 'Outer outline of an idle user avatar.',
  suspendedUIUserAvatarBackground: 'Fill of a suspended user avatar.',
  codeBlockBackground: 'Fill of a code block.',
  codeStickyBlockBackground: 'Fill of a code block\'s sticky header.',
  tableHeaderRowColumnBackground: 'Fill of a table header row or column.',
  embedPlaceholderBackground: 'Fill of an empty embed placeholder.',
  tokenInputMenuItemBackground: 'Fill of a token (chip) in a token input.',
  hoveredDiscussionBackground: 'Highlight of commented text on hover.',
  hoveredMarginDiscussionBackground: 'Fill of a margin comment on hover.',
  selectedMarginDiscussionBackground: 'Fill of the selected margin comment.',
  buttonHoveredBackground: 'Hover fill of a plain button.',
  tableRowHoveredBackground: 'Hover fill of a table row or header cell.',
  outlineButtonHoveredBackground: 'Hover fill of an outline button.',
  outlineButtonPressedBackground: 'Press fill of an outline button.',
  buttonPressedBackground: 'Press fill of a plain button.',
  buttonPressedBackgroundLight: 'Lighter press fill of a plain button.',
  cardHoveredBackground: 'Hover fill of a card; also badges.',
  cardPressedBackground: 'Press fill of a card; also small icon plates.',
  blueButtonHoveredBackground: 'Hover fill of the blue primary button.',
  blueButtonPressedBackground: 'Press fill of the blue primary button.',
  white: 'White in light, black in dark: the page-color extreme.',
  whiteButtonBackground: 'Fill of a white (outline) button.',
  whiteButtonHoveredBackground: 'Hover fill of a white button or card.',
  whiteButtonPressedBackground: 'Press fill of a white button or card.',
  assistantCornerButtonBackground: 'Fill of the AI assistant corner button.',
  assistantCornerButtonBackgroundHovered: 'Hover fill of the AI assistant corner button.',
  assistantCornerButtonBackgroundPressed: 'Press fill of the AI assistant corner button.',
  lightGrayButtonHoveredBackground: 'Hover fill of a light gray button.',
  lightGrayButtonPressedBackground: 'Press fill of a light gray button.',
  buttonGroupBackground: 'Fill behind a group of buttons.',
  timelineBackground: 'Fill of the timeline view.',
  peekTimelineBackground: 'Fill of the timeline view in a peek.',
  timelineDarkerBackground: 'Weekend and darker bands in the timeline view.',
  topbarFavorite: 'Star icon of a favorite page in the top bar.',
  equationTemporaryPlaceholderBackground: 'Fill of an equation while it is being typed.',
  'findHighlightMatch.selectedBackground': 'Highlight of the current find match.',
  'findHighlightMatch.unselectedBackground': 'Highlight of the other find matches.',
  marketplaceStarDefault: 'Empty rating star.',
  marketplaceStarSelected: 'Filled rating star.',
  shadowColor: 'Base color for a hand-built shadow.',
  bottomActionBarShadow: 'Shadow of a bottom action bar.',
  buttonBoxShadow: 'Shadow of a raised button.',
  avatarBoxShadow: 'Ring around an avatar.',
  buttonBlueFocusRing: 'Keyboard focus ring on a button.',
  inputBlueFocusRing: 'Keyboard focus ring on a field.',
  inputRedFocusRing: 'Focus ring on a field with an error.',
  topbarAndroidShadow: 'Shadow under the Android top bar.',
  topbarAndroidShadowCollapsed: 'Shadow under the collapsed Android top bar.',
  focusedShadow: 'Shadow of a focused card or container.',
  shadowSMThickerOutline: 'Small shadow with a thicker outline ring.',
  shadowMDPrimaryOutline: 'Medium shadow with a primary outline ring.',
  shadowMDThickerOutline: 'Medium shadow with a thicker outline ring.',
  'state.hover': 'Generic hover layer for pills and filled controls.',
  'state.pressed': 'Generic press layer for pills and filled controls.',
  'glass.page': 'Frosted glass over the page.',
  'glass.wash': 'Frosted glass wash behind a modal or field.',
  popupOverlayBackground: 'Fill of a popup overlay.',
  frozenColumnDividerShadowBackground: 'Shadow after frozen table columns.',
  frozenColumnDividerShadowBackgroundFiltered: 'Shadow after frozen table columns while a filter is on.',
  switcherButtonTeackBg: 'Track of a switcher button.',
  switcherToggleDesktopTrackBg: 'Track of a desktop toggle switch.',
  switcherToggleDesktopTrackBgVariant: 'Track of a desktop toggle switch, second style.',
  embedBlockResizerInnerBg: 'Inner grip of an embed resize handle.',
  'creatorProfile.inReviewText': 'Text of an "in review" badge.',
  'creatorProfile.inReviewHoveredText': 'Text of a hovered "in review" badge.',
  'creatorProfile.inReviewBackground': 'Fill of an "in review" badge.',
  seoPreviewTitle: 'Title in a search result preview.',
  sitesBuilderBackground: 'Fill of the site builder canvas.',
  sitesInstructionStep: 'Number of an instruction step.',
  sitesPagePreviewWindowsChromeBar: 'Window bar of a page preview.',
  personalHomeBackgroundPhone: 'Fill of the home page on a phone.',
  homeScrollButtonShadow: 'Shadow of a home scroll button.',
};

// Code keys that carry no meaning: generic names and cut-off words.
const NOISE = new Set(['style', 'scussion', 'ssion', 'eButton', 'ntWrapper', 'aderTextPlaceholder']);

const evidence = (notion) => {
  const info = usage[notion];
  const keys = Object.keys(info?.code?.keys ?? {})
    .filter((key) => key.length > 3 && !/^style\d*$/.test(key) && !NOISE.has(key))
    .slice(0, 3);
  const code = keys.length > 0 ? `Notion code: ${keys.join(', ')}` : 'no Notion code key';
  const live = info?.live ? `seen live as ${Object.keys(info.live.props).slice(0, 2).join(', ')}` : 'not seen live';

  return `(${code}; ${live})`;
};

const words = (path) => path
  .replace(/\./g, ' ')
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  .toLowerCase()
  .replace(/\bbackground\b|\bbg\b/g, 'fill')
  .replace(/\bhovered\b/g, 'hover')
  .replace(/\s+/g, ' ')
  .trim();

const byPath = Object.fromEntries(Object.entries(tokens).map(([notion, token]) => [token.names[0], notion]));

const describe = (notion) => {
  const path = tokens[notion].names[0];
  const [kind, link] = kinds[notion];
  const parts = path.split('.');
  const colored = COLORS.includes(parts[0]) && parts.length === 3;
  const role = colored ? parts.slice(1).join('.') : path;

  if (colored && ROLE[role]) {
    const color = parts[0];
    const meaning = ACCENT_ROLES.has(role) && MEANING[color] ? ` ${color[0].toUpperCase()}${color.slice(1)} means ${MEANING[color]}.` : '';

    const seen = usage[notion]?.live ? 'by role; seen live' : 'by role; not seen live';

    return `${ROLE[role](color)}${meaning} (${seen})`;
  }
  if (NEUTRAL[path]) {
    return `${NEUTRAL[path]} ${evidence(notion)}`;
  }

  const shadow = path.match(/^shadow\.(base|outline)\.(\w+)$/);

  if (shadow) {
    const ring = shadow[1] === 'outline' ? 'with a 1px outline ring' : 'without an outline ring';

    return `Shadow ${ring} for ${SHADOW_SIZE[shadow[2]]}. ${evidence(notion)}`;
  }

  const palette = path.match(/^palette\.(\w+)\.(\d+)$/);

  if (palette) {
    return `Step ${palette[2]} of Notion's older ${words(palette[1])} scale; a new part takes a role token instead. ${evidence(notion)}`;
  }

  const select = path.match(/^selectLightGray\.(\d+)$/);

  if (select) {
    return `Step ${select[1]} of Notion's older light gray scale for selects; a new part takes a role token instead. ${evidence(notion)}`;
  }

  const pill = path.match(/^pill\.(?:(selected|hover|pressed)\.)?(?:(hover|pressed)\.)?(background|border|text|icon|outline)\.(\w+)$/);

  if (pill) {
    const state = [pill[1], pill[2]].filter(Boolean).join(' + ') || 'rest';
    const part = { background: 'fill', border: 'line', text: 'text', icon: 'icon', outline: 'focus outline' }[pill[3]];

    return `${pill[4]} pill ${part}, ${state} state (Notion's own pill, not a 10-color tag). ${evidence(notion)}`;
  }

  const editorial = path.match(/^marketplace(Editorial|Topic|EditorialIllustration)\.(.+)$/);

  if (editorial) {
    const group = { Editorial: 'editorial card', Topic: 'topic link', EditorialIllustration: 'editorial illustration' }[editorial[1]];
    const bits = editorial[2].split('.');
    const color = bits.pop();
    const part = { background: 'fill', border: 'line', icon: 'icon', illustration: 'drawing', text: 'text' }[bits[0]] ?? 'drawing';
    const state = { hover: ' on hover', pressed: ' on press', dropdownViewAll: ' in the view-all menu' }[bits[1]] ?? '';

    return `Marketplace ${group} ${part}${state}, ${color} look; app-only. ${evidence(notion)}`;
  }

  if (path.startsWith('home') || path.startsWith('aiChatButton')) {
    return `Notion app ${words(path)}; app-only, no editor job. ${evidence(notion)}`;
  }

  if (COMPONENT[path]) {
    const same = kind === 'alias' && plain[link] ? ` Same value as ${plain[link]}.` : '';

    return `${COMPONENT[path]}${same} ${evidence(notion)}`;
  }

  if (kind === 'translucent' && plain[link]) {
    return `See-through twin of ${plain[link]}, to lay over any surface. ${evidence(notion)}`;
  }

  return `Notion ${words(path)}. ${evidence(notion)}`;
};

const uses = {};

for (const notion of Object.keys(tokens)) {
  uses[plain[notion]] = describe(notion);
}

// Measured jobs win. A token with two jobs keeps both. The colored-part jobs
// (tags, board columns, colored buttons) hold for every color, and ROLE
// already says them, so those rows are skipped here.
// The color-meaning rows say what a color means, not where it goes, so the role text follows them.
const MEANING_JOB = /^(Error|Warning|Success|Link|Light warning|Automation),/;
const GENERAL = /colored button|colored column|^Tag |^Board |^Number bar/;
const measured = {};

for (const [, rows] of rules) {
  for (const [job, path] of rows) {
    if (GENERAL.test(job)) {
      continue;
    }

    const name = plain[byPath[path]];

    measured[name] = measured[name] ? `${measured[name]}; ${job.charAt(0).toLowerCase()}${job.slice(1)}` : job;
  }
}

for (const [name, job] of Object.entries(measured)) {
  const notion = Object.keys(plain).find((key) => plain[key] === name);
  const parts = tokens[notion].names[0].split('.');
  const role = parts.slice(1).join('.');
  const template = COLORS.includes(parts[0]) && ROLE[role] ? ROLE[role](parts[0]) : '';

  uses[name] = template && MEANING_JOB.test(job) ? `${job}; ${template.charAt(0).toLowerCase()}${template.slice(1)}` : `${job}.`;
}

// A standing user decision beats Notion. Keep in step with the list in
// src/styles/COLOR-TOKENS.md.
const USER_OVERRIDES = {
  '--blok-fill-hover-overlay': 'In Blok, a row hover uses --blok-item-hover-bg (warm gray, user decision).',
  '--blok-text-soft': 'In Blok, supporting text uses --blok-text-secondary (#6b6a65 warm gray, user decision).',
  '--blok-blue-line-accent': 'In Blok, a selected or current item is never blue: mark it neutral (user decision).',
  '--blok-blue-text-accent': 'In Blok, a selected or current item is never blue; links and focus stay blue (user decision).',
  '--blok-button-blue-focus-ring': 'In Blok, every keyboard focus ring reads --blok-focus-ring (user decision).',
  '--blok-input-blue-focus-ring': 'In Blok, every keyboard focus ring reads --blok-focus-ring (user decision).',
};

for (const [name, note] of Object.entries(USER_OVERRIDES)) {
  uses[name] = `${uses[name]} ${note}`;
}

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// Dropped tokens (old palette, duplicates) get no use: scripts/notion-token-tiers.json.
const tiers = JSON.parse(readFileSync(resolve(root, 'scripts/notion-token-tiers.json'), 'utf8'));
const sorted = Object.fromEntries(Object.keys(uses).filter((name) => tiers[name]?.tier !== 'dropped').sort().map((name) => [name, capital(uses[name])]));

writeFileSync(resolve(root, 'scripts/design-token-uses.json'), `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`wrote ${Object.keys(sorted).length} uses`);
