/**
 * Regression tests cataloguing untranslated strings in blok's i18n setup.
 *
 * Three categories are covered:
 *
 *   1. Locale files missing keys that exist in `en.json` — every
 *      supported locale must contain the full key set.
 *   2. Locale values that are byte-for-byte identical to the English source.
 *      Pinned per-locale counts enforce translators finish each entry.
 *   3. Hardcoded user-facing UI strings in `src/` that bypass `api.i18n.t()`
 *      (tool `toolbox.title`, aria-label, element `title` attributes,
 *      `textContent = '...'` assignments, placeholders, notifier messages).
 *
 * Tests are written red-first: they should FAIL until the offending strings
 * are routed through i18n or translated in every locale.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { extname, join, relative, resolve } from 'path';

const REPO_ROOT = resolve(__dirname, '../../../..');
const LOCALES_DIR = resolve(REPO_ROOT, 'src/components/i18n/locales');
const SRC_DIR = resolve(REPO_ROOT, 'src');

type Messages = Record<string, string>;

const loadLocaleMessages = (locale: string): Messages =>
  JSON.parse(
    readFileSync(join(LOCALES_DIR, `${locale}.json`), 'utf-8')
  ) as Messages;

const listLocaleCodes = (): string[] =>
  readdirSync(LOCALES_DIR)
    .filter(name => name.endsWith('.json'))
    .map(name => name.slice(0, -'.json'.length))
    .sort();

// ---------------------------------------------------------------------------
// 1. Missing-key completeness
// ---------------------------------------------------------------------------

describe('locale completeness (keys match en)', () => {
  const english = loadLocaleMessages('en');
  const englishKeys = Object.keys(english).sort();
  const nonEnglish = listLocaleCodes().filter(code => code !== 'en');

  it.each(nonEnglish)('%s contains every English key', locale => {
    const messages = loadLocaleMessages(locale);
    const missing = englishKeys.filter(k => !(k in messages));

    expect(missing, `${locale} missing ${missing.length} key(s)`).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 2. Identical-to-English values
// ---------------------------------------------------------------------------

/**
 * Keys whose English value is a keyboard symbol / universal notation and may
 * legitimately stay identical in a locale (⌘/, Ctrl+/, ...). Localized key
 * names such as German `Strg+/` remain valid; the source-value binding below
 * ensures that changed English notation must be reviewed and reclassified.
 */
const UNIVERSAL_EXACT_VALUES: Readonly<Record<string, string>> = {
  'blockSettings.menuShortcutMac': '⌘/',
  'blockSettings.menuShortcutWin': 'Ctrl+/',
  'tools.image.cropRatio1to1': '1:1',
  'tools.image.cropRatio4to3': '4:3',
  'tools.image.cropRatio16to9': '16:9',
  'tools.database.propertyTypeUrl': 'URL',
  'tools.database.buttonUrl': 'URL',
  'tools.image.altButton': 'Alt',
  'tools.database.filterOperator.numberEquals': '=',
  'tools.database.filterOperator.numberDoesNotEqual': '≠',
  'tools.database.filterOperator.greaterThan': '>',
  'tools.database.filterOperator.greaterThanOrEqual': '≥',
  'tools.database.filterOperator.lessThan': '<',
  'tools.database.filterOperator.lessThanOrEqual': '≤',
  // Brand names and region codes of the Campaign Management and Content Calendar options.
  'tools.database.starterOptionInstagram': 'Instagram',
  'tools.database.starterOptionX': 'X',
  'tools.database.starterOptionTiktok': 'Tiktok',
  'tools.database.starterOptionLinkedinCampaign': 'Linkedin',
  'tools.database.starterOptionLinkedin': 'LinkedIn',
  'tools.database.starterOptionGoogle': 'Google',
  'tools.database.starterOptionYoutube': 'YouTube',
  'tools.database.starterOptionSpotify': 'Spotify',
  'tools.database.starterOptionAmer': 'AMER',
  'tools.database.starterOptionEmea': 'EMEA',
  'tools.database.starterOptionApac': 'APAC',
  'tools.database.starterOptionLatam': 'LATAM',
  'tools.database.starterOptionUk': 'UK',
  'tools.database.starterOptionFr': 'FR',
  // research/33 templates: a brand, size letter codes, acronyms, a sample @-handle, the served option "red" and an event's proper name.
  'tools.database.starterOptionTikTok': 'TikTok',
  'tools.database.starterOptionSizeXl': 'XL',
  'tools.database.starterOptionSizeL': 'L',
  'tools.database.starterOptionSizeM': 'M',
  'tools.database.starterOptionSizeS': 'S',
  'tools.database.starterOptionSizeXs': 'XS',
  'tools.database.starterOptionPrd': 'PRD',
  'tools.database.starterOptionUiUx': 'UI/UX',
  'tools.database.starterOptionAccount': '@Account{number}',
  'tools.database.starterOptionEffortRed': 'red',
  'tools.database.starterEventRow1': 'Make with Notion',
  // Two placeholders and a comma: the row menu footer's "1 word, 5 characters".
  'tools.database.rowCounts': '{words}, {characters}',
  // Placeholders plus the SI seconds symbol "s", which many locales also write as "s".
  'tools.video.statsTimeValue': '{current} / {total} s',
  'tools.video.statsSecondsValue': '{seconds} s',
};

/**
 * Per-locale allowlist of keys that legitimately share the English spelling
 * because the word is a direct cognate/loanword used by Notion and Google
 * Docs in that language. Any identical value NOT on this list is a real
 * translation gap and fails the test.
 */
const COGNATE_RETENTIONS: Record<string, Set<string>> = {
  // Swatch labels are placeholder-only ("{default} {mode}") and read naturally
  // in the English source order, so an identical value is correct here.
  am: new Set(['tools.colorPicker.defaultSwatchLabel', 'tools.colorPicker.colorSwatchLabel']),
  az: new Set([
    'tools.image.cropRatioOval',
    'tools.database.defaultStatusProperty',
    'notifier.ok',
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
    // "Media" is the standard loanword in Azerbaijani UIs.
    'toolbox.sectionMedia',
  ]),
  bg: new Set(['notifier.ok']),
  // "Text" is a direct cognate of the English word in Czech.
  cs: new Set([
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    'tools.database.propertyTypeText',
    'tools.link.linkText',
    'notifier.ok',
  ]),
  da: new Set([
    'tools.colorPicker.color.orange',
    'toolNames.database',
    // Same Danish loanword as toolNames.database, reused as a section title.
    'toolbox.sectionDatabase',
    // "Link" is the standard loanword for a hyperlink in Danish UIs.
    'toolNames.link',
    'tools.callout.colorOrange',
    'tools.database.defaultStatusProperty',
    'searchTerms.layout',
    'notifier.ok',
    'tools.link.webLink',
    // This placeholder-only swatch label reads naturally in source order.
    'tools.colorPicker.colorSwatchLabel',
  ]),
  de: new Set([
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    // "Option" is the German UI word (groupStatusOption).
    'tools.database.seedOption',
    'tools.colorPicker.color.orange',
    'tools.callout.colorOrange',
    'toolNames.code',
    // "Link" is the standard loanword for a hyperlink in German UIs.
    'toolNames.link',
    'tools.code.codeTab',
    'tools.database.viewTypeBoard',
    'tools.database.propertyTypeText',
    'tools.database.defaultStatusProperty',
    'tools.database.defaultViewBoard',
    'notifier.ok',
    'tools.link.webLink',
    // "Text" is a direct cognate of the English word in German.
    'tools.link.linkText',
  ]),
  // Placeholder-only swatch templates contain no English lexical material;
  // Dhivehi independently requires the same modifier-before-noun token order.
  dv: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  // "OK" is the conventional compact confirmation label in Greek UIs.
  el: new Set(['notifier.ok']),
  es: new Set([
    'tools.stub.error',
    'tools.table.cellColor',
    'tools.callout.color',
    // "Color" is the standard Spanish cognate and names both marker modes.
    'toolNames.marker',
    // Same Spanish cognate reused as the toolbox Color section title.
    'toolbox.sectionColor',
    // "General" is the Spanish adjective too, and the OS name for a General section.
    'tools.image.shortcutsGeneral',
    // The same adjective heads the formula editor's General function group.
    'tools.database.formulaGroupGeneral',
  ]),
  // "Link" is the standard loanword for a hyperlink in Estonian UIs; "OK" is
  // the conventional compact confirmation label.
  et: new Set([
    'toolNames.link',
    'tools.link.webLink',
    'notifier.ok',
    // Placeholder-only swatch template; Estonian independently uses the same
    // color-before-mode token order as the English source.
    'tools.colorPicker.colorSwatchLabel',
  ]),
  // "OK" is the conventional compact confirmation label in Finnish UIs.
  // "Media" is the standard Finnish loanword for media content.
  fi: new Set(['notifier.ok', 'toolbox.sectionMedia']),
  fil: new Set([
    'tools.database.filesLimitOne',
    // "Spotlight" is the Filipino/Taglish loanword for the dim-around effect.
    'tools.image.markupSpotlight',
    'tools.code.autoDetected',
    // "Superscript"/"Subscript" are the established Filipino office terms
    // (Word's Filipino UI keeps the English labels).
    'tools.supSub.superscript',
    'tools.supSub.subscript',
    'tools.image.cropRatioOval',
    // "File"/"Link"/"Preview"/"Board"/"Embed"/"Toggle" are the standard
    // English loanwords in Filipino (Tagalog) product UIs.
    'toolNames.file',
    'toolNames.link',
    'toolNames.embed',
    'tools.code.previewTab',
    'tools.toggle.placeholder',
    'tools.file.preview',
    'tools.database.viewTypeBoard',
    'tools.database.propertyTypeCheckbox',
    'tools.database.kanbanBoard',
    'tools.database.defaultViewBoard',
    'searchTerms.layout',
    // Established Filipino editor and preview terms confirmed by current
    // Google product-language evidence.
    'searchTerms.bullet',
    'tools.file.previewRaw',
    'tools.file.previewRender',
    // "Bookmark" is the standard loanword in Filipino UIs (Tagalog).
    'toolNames.bookmark',
    // "Database", "Code", "Alt text", "header", and "heading" are established
    // contemporary Filipino/Taglish product and accessibility terms.
    'toolNames.database',
    // "Media"/"Database" are the same established Taglish loanwords reused as
    // toolbox section titles.
    'toolbox.sectionMedia',
    'toolbox.sectionDatabase',
    'tools.code.codeTab',
    'toolNames.code',
    'toolNames.inlineCode',
    'tools.image.altPlaceholder',
    'searchTerms.header',
    'searchTerms.heading',
    // YouTube's Filipino player uses the exact two-word media-control label.
    'tools.video.fullscreen',
    // "Link" (hyperlink) and "OK" are likewise the established English
    // loanwords in Filipino product UIs.
    'tools.link.webLink',
    'notifier.ok',
  ]),
  fr: new Set([
    // R-fr-114: the plural noun "pages" is the native French word.
    'tools.database.moveToPages',
    // "Note" is the native French noun for a written remark.
    'toolNames.annotation',
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    // "Suggestions" is the native French plural noun.
    'assistant.actions',
    // "Question" and "Option" are native French words.
    'tools.database.seedQuestion',
    'tools.database.seedOption',
    'tools.database.formQuestionName',
    'tools.database.formQuestionDescription',
    'tools.colorPicker.color.orange',
    'searchTerms.note',
    'tools.callout.colorOrange',
    'toolNames.code',
    'tools.code.codeTab',
    'searchTerms.code',
    'toolNames.image',
    'popover.actions',
    'tools.database.propertyTypeDate',
    'tools.file.previewRaw',
    'notifier.ok',
    // French "page" is the native noun, spelled as in English.
    'toolNames.page',
    'tools.page.unresolved',
    'tools.database.rowMenuPage',
    'tools.database.settingsSource',
  ]),
  // "Oval" is the standard Croatian geometric noun, identical to English.
  hr: new Set(['tools.image.cropRatioOval', 'tools.code.familyWeb']),
  // Placeholder-only swatch templates contain no English lexical material;
  // Hungarian independently requires the same modifier-before-noun order.
  hu: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  // Placeholder-only swatch templates contain no English lexical material;
  // Armenian independently requires the same modifier-before-noun token order.
  hy: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  id: new Set([
    'tools.database.filesLimitOne',
    'tools.image.cropRatioOval',
    'tools.database.defaultStatusProperty',
    // "Media" is the standard Indonesian loanword for media content.
    'toolbox.sectionMedia',
    // Notion's Indonesian app keeps the block name "Breadcrumb".
    'toolNames.breadcrumb',
  ]),
  it: new Set([
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    'tools.database.filesLimitOne',
    'tools.file.cardFiles_one',
    // Established Italian product and computing loanwords.
    'searchTerms.layout',
    'toolNames.file',
    'toolNames.link',
    'toolNames.database',
    // "Media"/"Database" are the same Italian loanwords reused as toolbox
    // section titles.
    'toolbox.sectionMedia',
    'toolbox.sectionDatabase',
    'tools.audio.coverLink',
    'tools.link.webLink',
    // Notion's Italian app keeps the block name "Breadcrumb".
    'toolNames.breadcrumb',
  ]),
  // "OK" is the conventional compact confirmation label in Japanese UIs.
  ja: new Set(['notifier.ok']),
  // Placeholder-only swatch templates contain no English lexical material;
  // Georgian independently requires the same modifier-before-noun order.
  ka: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  // This placeholder-only template follows Latvian modifier-before-noun order.
  lv: new Set(['tools.colorPicker.defaultSwatchLabel']),
  // "grid" is a common search keyword loanword for the table tool in Malay UIs;
  // "OK" is the conventional compact confirmation label in Malay UIs.
  ms: new Set([
    'tools.database.defaultStatusProperty',
    'searchTerms.grid',
    'notifier.ok',
    // "Media" is the standard Malay loanword for media content.
    'toolbox.sectionMedia',
  ]),
  // Placeholder-only swatch templates contain no English lexical material;
  // Burmese independently requires the same modifier-before-noun order.
  // "OK" is the conventional compact confirmation label in Burmese UIs.
  my: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
    'notifier.ok',
  ]),
  // Placeholder-only swatch templates contain no English lexical material;
  // Nepali independently requires the same modifier-before-noun order.
  ne: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  nl: new Set([
    'toolNames.link',
    'toolNames.database',
    // "Media"/"Database" are the same Dutch loanwords reused as toolbox
    // section titles.
    'toolbox.sectionMedia',
    'toolbox.sectionDatabase',
    'toolNames.code',
    'tools.code.codeTab',
    'searchTerms.code',
    'tools.database.defaultStatusProperty',
    // "Link" is the standard loanword for a hyperlink in Dutch UIs.
    'tools.link.webLink',
    // "OK" is the conventional compact confirmation label in Dutch UIs.
    'notifier.ok',
    // "Superscript"/"Subscript" are the exact Dutch office-suite terms
    // (Word and LibreOffice in Dutch use the English labels verbatim).
    'tools.supSub.superscript',
    'tools.supSub.subscript',
  ]),
  no: new Set([
    'toolNames.database',
    // Same Bokmål loanword as toolNames.database, reused as a section title.
    'toolbox.sectionDatabase',
    'tools.image.sizeFull',
    'tools.database.defaultStatusProperty',
    // Placeholder-only swatch labels follow Bokmål modifier-before-noun order.
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
    'notifier.ok',
  ]),
  // Placeholder-only swatch templates contain no English lexical material;
  // Punjabi independently requires the same modifier-before-noun order.
  pa: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  pl: new Set([
    'toolNames.link',
    'tools.database.defaultStatusProperty',
    // "Link" is the standard loanword for a hyperlink in Polish UIs.
    'tools.link.webLink',
    // "OK" is the conventional compact confirmation label in Polish UIs.
    'notifier.ok',
  ]),
  pt: new Set([
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    'toolNames.link',
    'tools.image.cropRatioOval',
    'tools.database.defaultStatusProperty',
    'searchTerms.layout',
    // "Link" is the standard loanword and "OK" the conventional compact
    // confirmation label in Brazilian Portuguese UIs.
    'tools.link.webLink',
    'notifier.ok',
  ]),
  ro: new Set([
    // "Web" is a dictionary-listed noun; see the ledger's retention row.
    'tools.code.familyWeb',
    'toolNames.text',
    'toolNames.link',
    // "Media" is the standard Romanian term for media content.
    'toolbox.sectionMedia',
    'searchTerms.separator',
    'searchTerms.program',
    'tools.image.cropRatioOval',
    'tools.database.propertyTypeText',
    // "Text" is a direct cognate of the English word in Romanian.
    'tools.link.linkText',
    // "Link" is the standard loanword for a hyperlink in Romanian UIs.
    'tools.link.webLink',
    // "OK" is the conventional compact confirmation label in Romanian UIs.
    'notifier.ok',
    // "Calendar" is the native Romanian noun.
    'tools.database.viewTypeCalendar',
    'tools.database.calendarLabel',
  ]),
  // "OK" is the conventional compact confirmation label in Slovak UIs.
  sk: new Set([
    'tools.database.propertyTypeText',
    'tools.link.linkText',
    'notifier.ok',
  ]),
  // "Media" is the standard Albanian loanword for media content.
  sq: new Set(['searchTerms.program', 'tools.image.cropRatioOval', 'toolbox.sectionMedia']),
  sv: new Set([
    // "Polygon" is the standard Swedish geometry noun.
    'tools.image.markupPolygon',
    'toolNames.text',
    // "Media" is the standard Swedish term for media content.
    'toolbox.sectionMedia',
    'tools.colorPicker.color.orange',
    'tools.callout.colorOrange',
    'tools.image.sizeFull',
    'tools.database.propertyTypeText',
    'tools.database.defaultStatusProperty',
    'searchTerms.layout',
    // "Text" is a direct cognate of the English word in Swedish.
    'tools.link.linkText',
    'notifier.ok',
  ]),
  tr: new Set(['searchTerms.program', 'tools.image.cropRatioOval']),
  // Placeholder-only swatch templates contain no English lexical material;
  // Uyghur independently requires the same modifier-before-head token order.
  ug: new Set([
    'tools.colorPicker.defaultSwatchLabel',
    'tools.colorPicker.colorSwatchLabel',
  ]),
  // "OK" is the conventional compact confirmation label in Vietnamese UIs.
  vi: new Set(['notifier.ok']),
};

/**
 * Video tool cognates. "Video", "Upload", "Link" and "URL" are the standard
 * loanwords in these locales — identical to the English source for the same
 * reason their already-retained image/file siblings are. Merged in additively
 * so the per-locale sets above stay readable.
 */
const VIDEO_COGNATE_RETENTIONS: Record<string, string[]> = {
  az: ['toolNames.video'],
  bs: ['toolNames.video'],
  cs: ['toolNames.video'],
  da: ['toolNames.video', 'tools.video.pause'],
  // "Autoplay" is the native loanword for the setting in German UIs.
  de: ['toolNames.video', 'tools.video.autoplay'],
  et: ['toolNames.video', 'tools.video.emptyUrlAria'],
  fi: ['toolNames.video'],
  // "Autoplay"/"Loop" are the standard English loanwords in Filipino (Tagalog) UIs.
  fil: ['toolNames.video', 'tools.video.autoplay', 'tools.video.loop', 'tools.video.volume', 'tools.video.theater', 'tools.video.pip'],
  // "Pause"/"Volume" are the standard loanwords used by Notion/YouTube in French.
  fr: ['tools.video.pause', 'tools.video.volume'],
  hr: ['toolNames.video'],
  id: ['toolNames.video', 'tools.video.volume', 'tools.video.pip'],
  it: ['toolNames.video', 'tools.video.volume', 'tools.video.pip'],
  lv: ['toolNames.video', 'tools.video.emptyUrlAria'],
  ms: ['toolNames.video'],
  nl: ['toolNames.video', 'tools.video.volume'],
  no: ['toolNames.video', 'tools.video.pause'],
  pt: ['tools.video.volume'],
  sk: ['toolNames.video'],
  sl: ['toolNames.video'],
  sq: ['toolNames.video'],
  sv: ['toolNames.video'],
  sw: ['toolNames.video'],
  tr: ['toolNames.video'],
  vi: ['toolNames.video'],
};

for (const [locale, keys] of Object.entries(VIDEO_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Audio tool cognates. "Audio", "Upload", "Link", "Loop", and "URL" are the
 * standard loanwords in these locales — identical to the English source for the
 * same reason their video/image/file siblings are already retained.
 * Merged in additively so the per-locale sets above stay readable.
 */
const AUDIO_COGNATE_RETENTIONS: Record<string, string[]> = {
  az: ['toolNames.audio'],
  bs: ['toolNames.audio'],
  cs: ['toolNames.audio'],
  da: ['tools.audio.coverUpload', 'tools.audio.coverLink', 'tools.audio.pause'],
  de: ['toolNames.audio', 'tools.audio.coverLink'],
  es: ['toolNames.audio'],
  et: ['tools.audio.coverLink'],
  // "Audio"/"Loop"/"Link" are the standard English loanwords in Filipino (Tagalog) UIs.
  fil: ['toolNames.audio', 'tools.audio.loop', 'tools.audio.coverLink', 'tools.audio.volume'],
  fr: ['toolNames.audio', 'tools.audio.pause', 'tools.audio.volume'],
  id: ['toolNames.audio', 'tools.audio.volume'],
  it: ['toolNames.audio', 'tools.audio.volume'],
  lv: ['toolNames.audio', 'tools.audio.emptyUrlAria'],
  ms: ['toolNames.audio'],
  nl: ['toolNames.audio', 'tools.audio.coverLink', 'tools.audio.volume'],
  no: ['tools.audio.pause'],
  pl: ['toolNames.audio', 'tools.audio.coverLink'],
  pt: ['tools.audio.coverLink', 'tools.audio.volume'],
  ro: ['toolNames.audio', 'tools.audio.coverLink'],
  sk: ['toolNames.audio'],
  sq: ['toolNames.audio'],
  vi: ['toolNames.audio'],
};

/** The table files picker's Upload / Link tabs reuse the audio cover tabs' words. */
const FILES_TAB_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.filesTabUpload', 'tools.database.filesTabLink'],
  de: ['tools.database.filesTabLink'],
  et: ['tools.database.filesTabLink'],
  fil: ['tools.database.filesTabLink'],
  it: ['tools.database.filesTabLink'],
  nl: ['tools.database.filesTabLink'],
  pl: ['tools.database.filesTabLink'],
  pt: ['tools.database.filesTabLink'],
  ro: ['tools.database.filesTabLink'],
};

/** The page cover picker's Upload / Link tabs reuse the audio cover tabs' words. */
const PAGE_COVER_TAB_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['title.coverUpload', 'title.coverLink'],
  de: ['title.coverLink'],
  et: ['title.coverLink'],
  fil: ['title.coverLink'],
  it: ['title.coverLink'],
  nl: ['title.coverLink'],
  pl: ['title.coverLink'],
  pt: ['title.coverLink'],
  ro: ['title.coverLink'],
};

/** The formula editor's "Type: {type}" uses the native noun spelled as in English. */
const FORMULA_TYPE_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.formulaType'],
  nl: ['tools.database.formulaType'],
  no: ['tools.database.formulaType'],
};

for (const [locale, keys] of [
  ...Object.entries(AUDIO_COGNATE_RETENTIONS),
  ...Object.entries(FILES_TAB_COGNATE_RETENTIONS),
  ...Object.entries(PAGE_COVER_TAB_COGNATE_RETENTIONS),
  ...Object.entries(FORMULA_TYPE_COGNATE_RETENTIONS),
]) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Database table view cognates: the native word is spelled the same as
 * English in these locales. Each entry needs a matching ledger retention row.
 */
const DATABASE_TABLE_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.calcSum', 'tools.database.calcMedian'],
  de: ['tools.database.calcMedian'],
  fr: ['tools.database.calcDate'],
  id: ['tools.database.tableFilter', 'tools.database.calcMedian'],
  ms: ['tools.database.calcMedian'],
  no: ['tools.database.calcSum', 'tools.database.calcMedian'],
  sv: ['tools.database.calcMedian'],
};

for (const [locale, keys] of Object.entries(DATABASE_TABLE_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Emoji picker chip cognates: the short chip label is the native loanword
 * spelled as in English. Each entry needs a matching ledger retention row.
 */
const EMOJI_CHIP_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.callout.emojiChipPeople'],
  de: ['tools.callout.emojiChipPeople'],
  fr: ['tools.callout.emojiChipPeople', 'tools.callout.emojiChipNature'],
  nl: ['tools.callout.emojiChipPeople'],
  sv: ['tools.callout.emojiChipPeople'],
};

for (const [locale, keys] of Object.entries(EMOJI_CHIP_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Database property system cognates and loanwords: the native word (or the
 * CLDR currency name) is spelled the same as English in these locales. Each
 * entry needs a matching ledger retention row.
 */
const DATABASE_PROPERTY_COGNATE_RETENTIONS: Record<string, string[]> = {
  az: ['tools.database.propertyTypeStatus', 'tools.database.numberFormat.bitcoin'],
  bs: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  cs: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  da: ['tools.database.propertyTypeStatus', 'tools.database.propertyTypePerson', 'tools.database.propertyTypeUniqueId', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  de: ['tools.database.propertyTypeStatus', 'tools.database.propertyTypePerson', 'tools.database.propertyTypeUniqueId', 'tools.database.showAs.ring', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  es: ['tools.database.numberColor', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  et: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  fi: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin', 'tools.database.numberFormat.nigerian_naira'],
  fil: ['tools.database.propertyTypeEmail', 'tools.database.statusDisplayAs.checkbox', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  fr: ['tools.database.propertyTypeUniqueId', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  hr: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  hu: ['tools.database.numberFormat.bitcoin'],
  id: ['tools.database.propertyTypeStatus', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  it: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  ja: ['tools.database.propertyTypeUniqueId'],
  ms: ['tools.database.propertyTypeStatus', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  nl: ['tools.database.propertyTypeStatus', 'tools.database.showAs.ring', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin', 'tools.database.numberFormat.vietnamese_dong'],
  no: ['tools.database.propertyTypeStatus', 'tools.database.propertyTypePerson', 'tools.database.propertyTypeUniqueId', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  pl: ['tools.database.propertyTypeStatus', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  pt: ['tools.database.propertyTypeStatus', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  ro: ['tools.database.idPrefix', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.real', 'tools.database.numberFormat.forint', 'tools.database.numberFormat.bitcoin'],
  sk: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  sl: ['tools.database.numberFormat.bitcoin'],
  sq: ['tools.database.numberFormat.bitcoin'],
  sv: ['tools.database.propertyTypeStatus', 'tools.database.propertyTypePerson', 'tools.database.propertyTypeUniqueId', 'tools.database.idPrefix', 'tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  sw: ['tools.database.numberFormat.bitcoin'],
  tr: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
  vi: ['tools.database.numberFormat.euro', 'tools.database.numberFormat.bitcoin'],
};

for (const [locale, keys] of Object.entries(DATABASE_PROPERTY_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Database view settings cognates: the native word is spelled the same as
 * English in these locales. Each entry needs a matching ledger retention row.
 */
const DATABASE_VIEW_SETTINGS_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.colorOrange'],
  de: ['tools.database.colorOrange', 'tools.database.groupStatusOption'],
  fr: ['tools.database.settingsLoadLimitPages', 'tools.database.colorOrange'],
  id: ['tools.database.settingsFilter'],
  nl: ['tools.database.groupDateWeek', 'tools.database.settingsFiltersTitle'],
  sv: ['tools.database.colorOrange'],
};

for (const [locale, keys] of Object.entries(DATABASE_VIEW_SETTINGS_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Image editor cognates: the native word is spelled the same as English in
 * these locales. Each entry needs a matching ledger retention row.
 */
const IMAGE_EDIT_COGNATE_RETENTIONS: Record<string, string[]> = {
  cs: ['tools.image.filterRetro'],
  da: ['tools.image.filterNone', 'tools.image.filterSepia'],
  de: ['tools.image.filterNone', 'tools.image.filterWarm', 'tools.image.filterSepia'],
  es: ['tools.image.filterNone', 'tools.image.filterSepia'],
  fi: ['tools.image.filterRetro'],
  fr: ['tools.image.adjustSaturation', 'tools.image.filterNone'],
  nl: ['tools.image.editModeFilters', 'tools.image.adjustContrast', 'tools.image.filterPresets', 'tools.image.filterWarm', 'tools.image.filterSepia'],
  no: ['tools.image.filterNone'],
  pl: ['tools.image.filterSepia', 'tools.image.filterRetro'],
  pt: ['tools.image.filterNone'],
  ro: ['tools.image.adjustContrast', 'tools.image.filterSepia'],
  sl: ['tools.image.filterRetro'],
  sv: ['tools.image.filterNone'],
};

for (const [locale, keys] of Object.entries(IMAGE_EDIT_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Image markup cognates: the native word is spelled the same as English in
 * these locales. Each entry needs a matching ledger retention row.
 */
const IMAGE_MARKUP_COGNATE_RETENTIONS: Record<string, string[]> = {
  cs: ['tools.image.markupText'],
  da: ['tools.image.markupPen', 'tools.image.markupEllipse'],
  de: ['tools.image.markupText', 'tools.image.markupEllipse'],
  fr: ['tools.image.markupRectangle', 'tools.image.markupEllipse'],
  nl: ['tools.image.markupPen'],
  no: ['tools.image.markupEllipse'],
  ro: ['tools.image.markupText'],
  sk: ['tools.image.markupText'],
  sv: ['tools.image.markupText'],
};

for (const [locale, keys] of Object.entries(IMAGE_MARKUP_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

// Filipino, Indonesian and Malay borrow "tab" as the UI word for a tab, so
// "Tab" / "Tab {number}" stay as-is.
const TABS_COGNATE_RETENTIONS: Record<string, string[]> = {
  fil: ['toolNames.tab', 'tools.tabs.defaultTitle'],
  id: ['toolNames.tab', 'tools.tabs.defaultTitle'],
  ms: ['toolNames.tab', 'tools.tabs.defaultTitle'],
};

for (const [locale, keys] of Object.entries(TABS_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Relation, rollup and formula cognates: the native word is spelled the same
 * as English. Rollup functions reuse each locale's calc* value. Each entry
 * needs a matching ledger retention row.
 */
const DATABASE_RELATION_ROLLUP_FORMULA_COGNATE_RETENTIONS: Record<string, string[]> = {
  bs: ['tools.database.propertyTypeFormula', 'tools.database.formulaLabel'],
  da: ['tools.database.propertyTypeRelation', 'tools.database.rollupRelation', 'tools.database.rollupFn.sum', 'tools.database.rollupFn.median'],
  de: ['tools.database.rollupFn.median'],
  fr: ['tools.database.propertyTypeRelation', 'tools.database.rollupRelation', 'tools.database.relationLimitOne'],
  hr: ['tools.database.propertyTypeFormula', 'tools.database.formulaLabel'],
  id: ['tools.database.rollupFn.median'],
  it: ['tools.database.propertyTypeFormula', 'tools.database.formulaLabel'],
  lv: ['tools.database.propertyTypeFormula', 'tools.database.formulaLabel'],
  ms: ['tools.database.rollupFn.median'],
  no: ['tools.database.rollupFn.sum', 'tools.database.rollupFn.median'],
  sl: ['tools.database.propertyTypeFormula', 'tools.database.formulaLabel'],
  sv: ['tools.database.rollupFn.median'],
};

for (const [locale, keys] of Object.entries(DATABASE_RELATION_ROLLUP_FORMULA_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Chart, feed and CSV cognates: the native word is spelled the same as
 * English. Each entry needs a matching ledger retention row.
 */
const DATABASE_CHART_CSV_COGNATE_RETENTIONS: Record<string, string[]> = {
  de: ['tools.database.viewTypeFeed', 'tools.database.chartGridHorizontal'],
  es: ['tools.database.viewTypeFeed'],
  fr: ['tools.database.chartDrilldownCount'],
  nl: ['tools.database.viewTypeFeed'],
  pt: ['tools.database.viewTypeFeed'],
};

for (const [locale, keys] of Object.entries(DATABASE_CHART_CSV_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Database automation builder cognates. Each entry needs a matching ledger retention row.
 */
const DATABASE_AUTOMATION_COGNATE_RETENTIONS: Record<string, string[]> = {
  fil: ['tools.database.automationTarget'],
  nl: ['tools.database.automationMode', 'tools.database.templateRepeatPresetWeek', 'tools.database.templateRepeatUnitWeek_one', 'tools.database.filterUnitOneWeek'],
};

for (const [locale, keys] of Object.entries(DATABASE_AUTOMATION_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Page layout and form cognates. Each entry needs a matching ledger retention row.
 */
const DATABASE_LAYOUT_FORM_COGNATE_RETENTIONS: Record<string, string[]> = {
  fr: ['tools.database.layoutStructureSimple'],
  tr: ['tools.database.viewTypeForm'],
};

for (const [locale, keys] of Object.entries(DATABASE_LAYOUT_FORM_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Button property cognates. Each entry needs a matching ledger retention row.
 */
const DATABASE_BUTTON_COGNATE_RETENTIONS: Record<string, string[]> = {
  cs: ['tools.database.buttonBlockText'],
  de: ['tools.database.buttonBlockText', 'tools.database.buttonVariableName', 'tools.database.defaultSourceTitleProperty'],
  es: ['tools.database.buttonVariableName'],
  fr: ['tools.database.buttonActionUnknown', 'tools.database.buttonVariableName', 'tools.database.buttonMessage'],
  ro: ['tools.database.buttonBlockText'],
  sk: ['tools.database.buttonBlockText'],
  sv: ['tools.database.buttonBlockText'],
};

for (const [locale, keys] of Object.entries(DATABASE_BUTTON_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Edit property options heading cognates. Each entry needs a matching ledger retention row.
 */
const DATABASE_OPTIONS_COGNATE_RETENTIONS: Record<string, string[]> = {
  fr: ['tools.database.editOptions'],
};

for (const [locale, keys] of Object.entries(DATABASE_OPTIONS_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Person property Edit property cognates. Each entry needs a matching ledger retention row.
 */
const DATABASE_PERSON_COGNATE_RETENTIONS: Record<string, string[]> = {
  fr: ['tools.database.personNotifications'],
};

for (const [locale, keys] of Object.entries(DATABASE_PERSON_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Suggested database template loanwords (Team, Budget, Bug, Gantt…). Each entry needs a matching ledger retention row.
 */
const DATABASE_STARTER_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.starterTeam', 'tools.database.starterBudget', 'tools.database.starterTags'],
  de: ['tools.database.starterTeam', 'tools.database.starterBudget'],
  fil: ['tools.database.starterOptionBug', 'tools.database.starterViewChecklist'],
  fr: ['tools.database.starterOptionBug', 'tools.database.starterBudget', 'tools.database.starterDocuments'],
  id: ['tools.database.starterOptionBug'],
  it: ['tools.database.starterOptionBug', 'tools.database.starterTeam', 'tools.database.starterBudget'],
  km: ['tools.database.starterViewGantt'],
  lo: ['tools.database.starterViewGantt'],
  lv: ['tools.database.starterProgress'],
  my: ['tools.database.starterViewGantt'],
  nl: ['tools.database.starterOptionBug', 'tools.database.starterViewChecklist', 'tools.database.starterTeam', 'tools.database.starterBudget', 'tools.database.starterTags'],
  no: ['tools.database.starterTeam'],
  pt: ['tools.database.starterOptionBug'],
  sv: ['tools.database.starterTeam', 'tools.database.starterBudget'],
};

/** Campaign Management, Content Calendar and Goals Tracker words that are native in the locale (Blog, Platform…). Each has a ledger retention row. */
const DATABASE_ROUND11_COGNATE_RETENTIONS: Record<string, string[]> = {
  bs: ['tools.database.starterOptionBlog'],
  cs: ['tools.database.starterOptionBlog', 'tools.database.starterOptionPodcastVideo'],
  da: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform', 'tools.database.starterOptionPodcastVideo'],
  de: ['tools.database.starterOptionQuarter', 'tools.database.starterOptionBlog'],
  es: ['tools.database.starterOptionBlog', 'tools.database.starterOptionIdea'],
  fi: ['tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionIdea'],
  fil: ['tools.database.starterOptionBlog', 'tools.database.starterOptionEmail', 'tools.database.starterOptionBlogWebsite'],
  fr: ['tools.database.starterOptionBlog', 'tools.database.starterOptionPodcastAudio'],
  hr: ['tools.database.starterOptionBlog'],
  hu: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform'],
  id: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform', 'tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionPodcastAudio'],
  it: ['tools.database.starterOptionBlog', 'tools.database.starterOptionEmail', 'tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionPodcastAudio', 'tools.database.starterOptionIdea'],
  ms: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform', 'tools.database.starterOptionIdea'],
  nl: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform', 'tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionPodcastAudio', 'tools.database.starterOptionBlogWebsite'],
  pl: ['tools.database.starterOptionBlog', 'tools.database.starterOptionPodcastAudio'],
  pt: ['tools.database.starterOptionBlog'],
  ro: ['tools.database.starterOptionBlog', 'tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionPodcastAudio'],
  sk: ['tools.database.starterOptionBlog', 'tools.database.starterOptionPodcastVideo', 'tools.database.starterOptionPodcastAudio'],
  sl: ['tools.database.starterOptionBlog'],
  sq: ['tools.database.starterOptionBlog'],
  tr: ['tools.database.starterOptionBlog', 'tools.database.starterPlatform'],
  vi: ['tools.database.starterOptionBlog'],
};

/** research/33 template words that are native in the locale (Webinar, Video, Logo…). Each has a ledger retention row. */
const DATABASE_ROUND12_COGNATE_RETENTIONS: Record<string, string[]> = {
  az: ['tools.database.starterOptionVideo'],
  bs: ['tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterOptionPartner'],
  cs: ['tools.database.starterOptionWorkshop', 'tools.database.starterOptionText', 'tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterPortfolio', 'tools.database.starterOptionPartner', 'tools.database.starterRegion'],
  da: ['tools.database.starterFormat', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionWorkshop', 'tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionStory', 'tools.database.starterOptionSegment', 'tools.database.starterType', 'tools.database.propertyTypeListHeading', 'tools.database.starterOptionAi', 'tools.database.starterOptionPartner', 'tools.database.starterRegion', 'tools.database.starterOptionIllustration', 'tools.database.starterOptionBranding', 'tools.database.starterOptionHardware', 'tools.database.starterOptionPlatformTeam', 'tools.database.starterDesigner', 'tools.database.starterOptionLogo', 'tools.database.starterOptionAnimation'],
  de: ['tools.database.starterFormat', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionWorkshop', 'tools.database.starterOptionText', 'tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionStory', 'tools.database.starterOptionSegment', 'tools.database.starterOptionBacklog', 'tools.database.starterPortfolio', 'tools.database.starterOptionPartner', 'tools.database.starterRegion', 'tools.database.starterOptionIllustration', 'tools.database.starterOptionHardware', 'tools.database.starterDesigner', 'tools.database.starterOptionLogo', 'tools.database.starterOptionAnimation'],
  es: ['tools.database.starterOptionVirtual', 'tools.database.starterOptionHardware', 'tools.database.starterOptionColor'],
  et: ['tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionLogo'],
  fi: ['tools.database.starterOptionVideo', 'tools.database.starterOptionLogo'],
  fil: ['tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionLogo'],
  fr: ['tools.database.starterNotes', 'tools.database.starterFormat', 'tools.database.starterType', 'tools.database.propertyTypeListHeading', 'tools.database.starterOptionMobile', 'tools.database.starterOptionGuide', 'tools.database.starterOptionArchitecture', 'tools.database.starterOptionIllustration', 'tools.database.starterOptionPhoto', 'tools.database.starterOptionLogo', 'tools.database.starterOptionAnimation'],
  hr: ['tools.database.starterOptionVideo', 'tools.database.starterOptionPartner'],
  id: ['tools.database.starterOptionWebinar', 'tools.database.starterOptionVideo', 'tools.database.starterOptionAi', 'tools.database.starterOptionPlatformTeam', 'tools.database.starterOptionLogo'],
  it: ['tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionPartner', 'tools.database.starterDesigner', 'tools.database.starterOptionLogo'],
  ja: ['tools.database.starterOptionAi'],
  lv: ['tools.database.starterOptionVideo'],
  ml: ['tools.database.starterOptionAi'],
  mn: ['tools.database.starterOptionAi'],
  mr: ['tools.database.starterOptionAi'],
  ms: ['tools.database.starterFormat', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionVideo', 'tools.database.starterViewKanban', 'tools.database.starterOptionAi', 'tools.database.starterPortfolio', 'tools.database.starterOptionPlatformTeam', 'tools.database.starterOptionLogo'],
  my: ['tools.database.starterOptionAi'],
  ne: ['tools.database.starterOptionAi'],
  nl: ['tools.database.starterAccounts', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionWorkshop', 'tools.database.starterOptionVideo', 'tools.database.starterOptionLink', 'tools.database.starterOptionSegment', 'tools.database.starterIssue', 'tools.database.starterOptionOpen', 'tools.database.starterOptionAi', 'tools.database.starterOptionPartner', 'tools.database.starterOptionWebsite', 'tools.database.starterOptionPlatformTeam', 'tools.database.starterOptionLogo'],
  no: ['tools.database.starterFormat', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionWorkshop', 'tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterType', 'tools.database.propertyTypeListHeading', 'tools.database.starterOptionPartner', 'tools.database.starterRegion', 'tools.database.starterDesigner', 'tools.database.starterOptionLogo'],
  pa: ['tools.database.starterOptionAi'],
  pl: ['tools.database.starterOptionWebinar', 'tools.database.starterOptionLink', 'tools.database.starterOptionSegment', 'tools.database.starterOptionBacklog', 'tools.database.starterViewKanban', 'tools.database.starterOptionPartner', 'tools.database.starterRegion', 'tools.database.starterOptionLogo'],
  pt: ['tools.database.starterOptionVirtual', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionLink', 'tools.database.starterOptionBacklog', 'tools.database.starterViewKanban', 'tools.database.starterOptionHardware', 'tools.database.starterDesigner'],
  ro: ['tools.database.starterFormat', 'tools.database.starterOptionVirtual', 'tools.database.starterOptionWebinar', 'tools.database.starterOptionText', 'tools.database.starterOptionLink', 'tools.database.starterOptionBacklog', 'tools.database.starterViewKanban', 'tools.database.starterOptionHardware', 'tools.database.starterDesigner', 'tools.database.starterOptionLogo'],
  sk: ['tools.database.starterOptionWorkshop', 'tools.database.starterOptionText', 'tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterOptionBacklog', 'tools.database.starterViewKanban', 'tools.database.starterOptionPartner', 'tools.database.starterOptionLogo'],
  sl: ['tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterViewKanban', 'tools.database.starterOptionPartner'],
  sq: ['tools.database.starterOptionVirtual', 'tools.database.starterOptionVideo', 'tools.database.starterViewKanban', 'tools.database.starterOptionPartner', 'tools.database.starterOptionLogo'],
  sv: ['tools.database.starterFormat', 'tools.database.starterOptionWorkshop', 'tools.database.starterOptionText', 'tools.database.starterOptionVideo', 'tools.database.starterOptionSegment', 'tools.database.starterOptionAi', 'tools.database.starterRegion', 'tools.database.starterOptionIllustration'],
  sw: ['tools.database.starterOptionVideo'],
  ta: ['tools.database.starterOptionAi'],
  te: ['tools.database.starterOptionAi'],
  th: ['tools.database.starterOptionAi'],
  tr: ['tools.database.starterOptionVideo', 'tools.database.starterOptionPlatformTeam', 'tools.database.starterOptionLogo'],
  ug: ['tools.database.starterOptionAi'],
  ur: ['tools.database.starterOptionAi'],
  vi: ['tools.database.starterOptionVideo', 'tools.database.starterOptionAi'],
  yi: ['tools.database.starterOptionAi'],
  zh: ['tools.database.starterOptionAi'],
  'zh-TW': ['tools.database.starterOptionAi'],
};

for (const [locale, keys] of Object.entries(DATABASE_ROUND12_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

for (const [locale, keys] of Object.entries(DATABASE_ROUND11_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/** "More templates" words that are native in the locale (Idea, Planning, Presentation…). Each has a ledger retention row. */
const DATABASE_GALLERY_COGNATE_RETENTIONS: Record<string, string[]> = {
  es: ['tools.database.starterIdea'],
  fi: ['tools.database.starterIdea'],
  fr: ['tools.database.starterOptionActivation', 'tools.database.starterOptionConversion'],
  id: ['tools.database.starterOptionProposal'],
  it: ['tools.database.starterIdea'],
  ms: ['tools.database.starterIdea'],
  nl: ['tools.database.starterOptionPlanning'],
  sv: ['tools.database.starterOptionPresentation'],
};

for (const [locale, keys] of Object.entries(DATABASE_GALLERY_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

for (const [locale, keys] of Object.entries(DATABASE_STARTER_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/** The Dashboard view name where the locale uses the loanword. Each has a ledger retention row. */
const DASHBOARD_COGNATE_RETENTIONS: Record<string, string[]> = {
  da: ['tools.database.viewTypeDashboard'],
  de: ['tools.database.viewTypeDashboard'],
  fil: ['tools.database.viewTypeDashboard'],
  it: ['tools.database.viewTypeDashboard'],
  nl: ['tools.database.viewTypeDashboard'],
};

for (const [locale, keys] of Object.entries(DASHBOARD_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/** File preview labels where the locale's own word is spelled as in English. Each has a ledger retention row. */
const FILE_PREVIEW_COGNATE_RETENTIONS: Record<string, string[]> = {
  cs: ['tools.file.previewTypeText'],
  da: ['tools.file.previewSum'],
  de: ['tools.file.previewTypeText'],
  fil: ['tools.file.cardSheets_one', 'tools.file.cardSlides_one', 'tools.file.cardFiles_one'],
  fr: [
    'tools.file.previewPdfPageN',
    'tools.file.cardPages_one',
    'tools.file.cardPages_other',
  ],
  id: ['tools.file.previewSlideN', 'tools.file.cardSlides_one'],
  no: ['tools.file.previewSum'],
  pt: [
    'tools.file.previewSlideN',
    'tools.file.cardSlides_one',
    'tools.file.cardSlides_other',
  ],
  ro: ['tools.file.previewTypeText'],
  sk: ['tools.file.previewTypeText'],
  sv: ['tools.file.previewTypeText'],
};

for (const [locale, keys] of Object.entries(FILE_PREVIEW_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

/**
 * Math block search alias: lowercase "formula" is the native word, spelled
 * the same as English. Each entry needs a matching ledger retention row.
 */
const MATH_COGNATE_RETENTIONS: Record<string, string[]> = {
  bs: ['searchTerms.formula'],
  hr: ['searchTerms.formula'],
  it: ['searchTerms.formula'],
  lv: ['searchTerms.formula'],
  ms: ['searchTerms.formula'],
  sl: ['searchTerms.formula'],
};

for (const [locale, keys] of Object.entries(MATH_COGNATE_RETENTIONS)) {
  const set = COGNATE_RETENTIONS[locale] ?? (COGNATE_RETENTIONS[locale] = new Set<string>());
  for (const key of keys) set.add(key);
}

describe('locale values are translated (identical-to-en only when cognate)', () => {
  const english = loadLocaleMessages('en');
  const nonEnglish = listLocaleCodes().filter(code => code !== 'en');

  it('keeps every locale-specific allowlist entry exact to English', () => {
    const staleEntries = Object.entries(COGNATE_RETENTIONS).flatMap(
      ([locale, keys]) => {
        const messages = loadLocaleMessages(locale);

        return [...keys]
          .filter(key => messages[key] !== english[key])
          .map(key => `${locale}:${key}`);
      }
    );

    expect(
      staleEntries,
      'non-exact allowlist entries could admit a future English regression'
    ).toEqual([]);
  });

  it('keeps universal exemptions bound to their reviewed source notation', () => {
    const sourceDrift = Object.entries(UNIVERSAL_EXACT_VALUES)
      .filter(([key, expected]) => english[key] !== expected)
      .map(([key]) => key);

    expect(
      sourceDrift,
      'a changed source value must be reclassified before remaining universal'
    ).toEqual([]);
  });

  // Non-vacuity floor. `nonEnglish` comes from a directory scan whose entry filter
  // swallows `statSync` errors, so a relocated/flattened locales tree yields `[]`
  // and the per-locale `it.each` below generates ZERO tests. Unlike the
  // completeness describe above (whose only member is an `it.each`, so Vitest
  // fails it with "No test found in suite"), this describe has sibling tests that
  // keep it non-empty — the disappearance would be completely silent.
  // The floor is well under the ~70 locales shipped today: it catches a collapse,
  // not the addition or removal of a single locale.
  it('generates a case per non-English locale (guard: the scan is not empty)', () => {
    expect(
      nonEnglish.length,
      `only ${nonEnglish.length} non-English locale(s) found under ${LOCALES_DIR} — the per-locale checks silently stopped being generated`
    ).toBeGreaterThan(30);
  });

  it.each(nonEnglish)(
    '%s has no unexpected identical-to-English values',
    locale => {
      const messages = loadLocaleMessages(locale);
      const allowed = COGNATE_RETENTIONS[locale] ?? new Set<string>();
      const offenders = Object.keys(english).filter(key => {
        if (key in UNIVERSAL_EXACT_VALUES) return false;
        if (allowed.has(key)) return false;

        return key in messages && messages[key] === english[key];
      });

      expect(
        offenders,
        `${locale} has ${offenders.length} unexpected identical-to-en value(s)`
      ).toEqual([]);
    }
  );
});

// ---------------------------------------------------------------------------
// 3. Hardcoded user-facing strings bypassing i18n
// ---------------------------------------------------------------------------

const TS_FILES_IGNORE = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  'types-internal',
]);

const walkTsFiles = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    if (TS_FILES_IGNORE.has(entry)) continue;
    const full = join(dir, entry);
    const info = statSync(full);

    if (info.isDirectory()) {
      walkTsFiles(full, acc);
    } else if (extname(full) === '.ts' && !full.endsWith('.d.ts')) {
      acc.push(full);
    }
  }

  return acc;
};

const _STRING_LITERAL = /(['"`])((?:\\.|(?!\1).){1,200})\1/g;
const _ENGLISH_WORD = /^[A-Z][A-Za-z0-9 ,.'’\-–—!?&()…/·:]{1,}$/;
const _LOOKS_LIKE_CODE = /^[a-z][A-Za-z0-9]*$/; // camelCase identifiers
const _SKIP_VALUES = new Set([
  'true', 'false', 'null', 'undefined',
  'button', 'textbox', 'checkbox', 'radio', 'menu', 'menuitem',
  'dialog', 'listbox', 'option', 'tab', 'tabpanel', 'tablist',
  'application', 'presentation', 'combobox', 'grid', 'row', 'cell',
]);

/**
 * Minimum catalogue of known offenders (path + short context fragment).
 * If any of these are cleaned up the test should be updated downward —
 * never let it silently go green because scanning missed a case.
 */
const KNOWN_HARDCODED_STRINGS: Array<{ file: string; needle: string }> = [
  { file: 'src/tools/image/ui.ts', needle: 'Edit alt text' },
  { file: 'src/tools/image/ui.ts', needle: 'Image preview' },
  { file: 'src/tools/image/ui.ts', needle: 'More options' },
  { file: 'src/tools/image/ui.ts', needle: 'Alignment' },
  { file: 'src/tools/image/uploading-state.ts', needle: 'Cancel upload' },
  { file: 'src/tools/image/darkroom/index.ts', needle: 'Crop image' },
  { file: 'src/tools/image/empty-state.ts', needle: 'Add an image' },
  { file: 'src/tools/image/empty-state.ts', needle: 'Drop an image here' },
  { file: 'src/tools/image/empty-state.ts', needle: 'Stock images' },
  { file: 'src/tools/image/error-state.ts', needle: 'Retry' },
  { file: 'src/tools/image/error-state.ts', needle: 'Replace' },
  { file: 'src/tools/image/index.ts', needle: "title: 'Image'" },
  { file: 'src/tools/image/index.ts', needle: "'Download original'" },
  { file: 'src/tools/image/index.ts', needle: "'Copy URL'" },
  { file: 'src/tools/code/index.ts', needle: "title: 'Code'" },
  { file: 'src/tools/quote/index.ts', needle: "title: 'Quote'" },
  { file: 'src/tools/paragraph/index.ts', needle: "title: 'Text'" },
  { file: 'src/tools/table/index.ts', needle: "title: 'Table'" },
  { file: 'src/tools/toggle/index.ts', needle: "title: 'Toggle list'" },
  { file: 'src/tools/callout/index.ts', needle: "title: 'Callout'" },
  { file: 'src/tools/database/index.ts', needle: "title: 'Database'" },
  { file: 'src/tools/database/index.ts', needle: "title: 'Board'" },
  { file: 'src/tools/list/style-config.ts', needle: "title: 'Bulleted list'" },
  { file: 'src/tools/list/style-config.ts', needle: "title: 'Numbered list'" },
  { file: 'src/tools/list/style-config.ts', needle: "title: 'To-do list'" },
  { file: 'src/tools/database/database-list-view.ts', needle: 'List view' },
  { file: 'src/tools/database/database-board-view.ts', needle: 'Kanban board' },
  { file: 'src/tools/database/database-card-drawer.ts', needle: 'Card details' },
  { file: 'src/tools/database/database-card-drawer.ts', needle: 'Card title' },
  { file: 'src/tools/database/database-card-drawer.ts', needle: "setAttribute('aria-label', 'Close')" },
  { file: 'src/tools/database/database-tab-bar.ts', needle: "title: 'Rename'" },
  { file: 'src/tools/database/database-tab-bar.ts', needle: "title: 'Duplicate'" },
  { file: 'src/tools/database/database-tab-bar.ts', needle: "title: 'Delete'" },
  { file: 'src/tools/database/database-view-popover.ts', needle: 'Add view' },
  { file: 'src/tools/database/database-view-popover.ts', needle: 'Visualize work as columns' },
  { file: 'src/tools/database/database-property-type-popover.ts', needle: 'Property type' },
  { file: 'src/tools/database/database-model.ts', needle: "'Not started'" },
  { file: 'src/tools/database/database-model.ts', needle: "'In progress'" },
  { file: 'src/tools/database/database-model.ts', needle: "'Done'" },
  { file: 'src/components/block-tunes/block-tune-copy-link.ts', needle: 'Link copied to clipboard' },
  { file: 'src/components/block-tunes/block-tune-copy-link.ts', needle: 'Could not copy link to block' },
  { file: 'src/tools/header/index.ts', needle: 'Heading 1' },
];

describe('hardcoded user-facing strings bypass i18n', () => {
  it.each(KNOWN_HARDCODED_STRINGS)(
    'does not contain hardcoded copy "$needle" in $file',
    ({ file, needle }) => {
      const abs = resolve(REPO_ROOT, file);
      const src = readFileSync(abs, 'utf-8');

      expect(
        src.includes(needle),
        `${file} still hardcodes "${needle}" — route through api.i18n.t()`
      ).toBe(false);
    }
  );

  it('sweep: tool toolbox titles use titleKey, not hardcoded title', () => {
    const offenders: string[] = [];
    const toolIndex = walkTsFiles(join(SRC_DIR, 'tools'));

    for (const file of toolIndex) {
      const text = readFileSync(file, 'utf-8');
      // Match `static get toolbox` returning object with literal `title: '...'`
      const m = text.match(/static\s+get\s+toolbox[\s\S]{0,600}?title\s*:\s*['"]([^'"]+)['"]/);

      if (m) {
        offenders.push(`${relative(REPO_ROOT, file)} → title: "${m[1]}"`);
      }
    }

    expect(offenders, 'toolbox titles must use titleKey for i18n').toEqual([]);
  });

  it('sweep: built-in inline-tool titleKeys exist in the English dictionary', () => {
    const english = loadLocaleMessages('en');
    const offenders: string[] = [];
    const inlineTools = walkTsFiles(join(SRC_DIR, 'components', 'inline-tools'));

    for (const file of inlineTools) {
      const text = readFileSync(file, 'utf-8');
      const titleKeyPattern =
        /(?:public\s+)?static\s+titleKey\s*=\s*(['"])([^'"]+)\1/gu;
      const missingKeys = Array.from(
        text.matchAll(titleKeyPattern),
        match => match[2]
      )
        .filter((shortKey): shortKey is string => shortKey !== undefined)
        .map(shortKey =>
          shortKey.includes('.') ? shortKey : `toolNames.${shortKey}`
        )
        .filter(key => !(key in english));

      offenders.push(
        ...missingKeys.map(
          key => `${relative(REPO_ROOT, file)} → ${key}`
        )
      );
    }

    expect(
      offenders,
      'inline-tool titleKeys must resolve through the locale dictionary'
    ).toEqual([]);
  });
});
