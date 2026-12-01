import {
  IconBookmark20,
  IconCalendar20,
  IconChart20,
  IconCode20,
  IconFile20,
  IconGlobe20,
  IconImage20,
  IconLink20,
  IconListChecklist20,
  IconMap20,
  IconMessage20,
  IconMusic20,
  IconPage20,
  IconPencil20,
  IconTable20,
  IconVideo20,
} from '../../../components/icons';
import {
  EMBED_SERVICES,
  matchEmbedService,
  resolveEmbedServiceTitle,
  type EmbedServiceType,
} from '../registry';

import type { PasteMenuActionType, PasteMenuOption } from './options';
import { brandMarkElement } from '../../../components/utils/brand-mark-services';

import type { SupportedLocale } from '../../../../types/configs/i18n-config';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';

/**
 * Minimal i18n contract the paste menu needs to translate item labels.
 */
export interface PasteMenuI18n {
  t(key: string): string;
  getLocale?(): SupportedLocale;
}

/**
 * Called when the user picks a paste-menu action.
 */
export type PasteMenuSelectHandler = (type: PasteMenuActionType) => void;

/**
 * Per-type presentation: the i18n label key and the icon to display.
 */
interface PasteMenuItemPresentation {
  labelKey: string;
  icon: string;
}

/**
 * Per link-type presentation of the embed item: the icon and the i18n key of an
 * action template with a `{provider}` placeholder (e.g. "Embed a video from {provider}"),
 * so the menu reads as "what this link will become".
 */
const EMBED_TYPE_PRESENTATION: Record<EmbedServiceType, { icon: string; labelKey: string }> = {
  video: { icon: IconVideo20, labelKey: 'tools.linkPaste.embedVideo' },
  audio: { icon: IconMusic20, labelKey: 'tools.linkPaste.embedAudio' },
  image: { icon: IconImage20, labelKey: 'tools.linkPaste.embedImage' },
  social: { icon: IconMessage20, labelKey: 'tools.linkPaste.embedSocial' },
  document: { icon: IconFile20, labelKey: 'tools.linkPaste.embedDocument' },
  table: { icon: IconTable20, labelKey: 'tools.linkPaste.embedTable' },
  form: { icon: IconListChecklist20, labelKey: 'tools.linkPaste.embedForm' },
  code: { icon: IconCode20, labelKey: 'tools.linkPaste.embedCode' },
  design: { icon: IconPencil20, labelKey: 'tools.linkPaste.embedDesign' },
  chart: { icon: IconChart20, labelKey: 'tools.linkPaste.embedChart' },
  map: { icon: IconMap20, labelKey: 'tools.linkPaste.embedMap' },
  calendar: { icon: IconCalendar20, labelKey: 'tools.linkPaste.embedCalendar' },
};

/** The icon for a provider's link type, shared with the embed tool's empty state. */
export const embedTypeIcon = (type: EmbedServiceType): string => EMBED_TYPE_PRESENTATION[type].icon;

/**
 * Resolves the label key and icon for a paste-menu action type.
 * Switch has no `default` branch so the compiler enforces exhaustiveness.
 */
const presentationFor = (type: PasteMenuActionType): PasteMenuItemPresentation => {
  switch (type) {
    case 'plain':
      return { labelKey: 'tools.linkPaste.plain', icon: IconLink20 };
    case 'bookmark':
      return { labelKey: 'tools.linkPaste.bookmark', icon: IconBookmark20 };
    case 'embed':
      return { labelKey: 'tools.linkPaste.embed', icon: IconGlobe20 };
    case 'mention':
      // Only a page link is offered a mention.
      return { labelKey: 'tools.linkPaste.mention', icon: IconPage20 };
  }
};

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
};

/**
 * Maps paste-menu options to Popover item params, preserving order.
 * Each item closes the popover on activation and reports its type to `onSelect`.
 *
 * When `url` matches a registered embed provider, the embed item is titled with
 * the provider's link-type action template (e.g. "Embed a video from YouTube") and
 * shows the provider's brand mark (link-type icon until it loads, or when none
 * is bundled) instead of the generic globe. A media embed is titled the same
 * way, with the link's host as the provider.
 */
export function buildPasteMenuItems(
  options: PasteMenuOption[],
  i18n: PasteMenuI18n,
  onSelect: PasteMenuSelectHandler,
  url?: string
): PopoverItemParams[] {
  return options.map(({ type, media }) => {
    const { labelKey, icon } = presentationFor(type);
    const embedMatch = type === 'embed' && media === undefined && url !== undefined ? matchEmbedService(url) : null;
    const typed = media !== undefined ? EMBED_TYPE_PRESENTATION[media] : embedMatch && EMBED_TYPE_PRESENTATION[embedMatch.type];
    const providerTitle = embedMatch
      ? resolveEmbedServiceTitle(EMBED_SERVICES[embedMatch.service], i18n.getLocale?.())
      : media !== undefined && url !== undefined && hostOf(url);

    return {
      name: `paste-menu-${type}`,
      title: typed && providerTitle
        ? i18n.t(typed.labelKey).replace('{provider}', providerTitle)
        : i18n.t(labelKey),
      icon: typed && embedMatch
        ? brandMarkElement(embedMatch.service, typed.icon) ?? typed.icon
        : typed?.icon ?? icon,
      closeOnActivate: true,
      onActivate: (): void => {
        onSelect(type);
      },
    };
  });
}
