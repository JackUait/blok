import {
  IconArrowDiagonal20,
  IconArrowDiagonal16,
  IconAt20,
  IconAt16,
  IconCalendar20,
  IconCalendar16,
  IconCheck20,
  IconCheck16,
  IconCheckbox20,
  IconCheckbox16,
  IconClock20,
  IconClock16,
  IconCursorButton20,
  IconCursorButton16,
  IconEmojiMap20,
  IconEmojiMap16,
  IconHash20,
  IconHash16,
  IconLetterCase20,
  IconLetterCase16,
  IconLink20,
  IconLink16,
  IconListBulleted20,
  IconListBulleted16,
  IconNumero20,
  IconNumero16,
  IconPaperclip20,
  IconPaperclip16,
  IconPeople20,
  IconPeople16,
  IconPhone20,
  IconPhone16,
  IconSearch20,
  IconSearch16,
  IconSelectCircle20,
  IconSelectCircle16,
  IconSigma20,
  IconSigma16,
  IconStatusCircle20,
  IconStatusCircle16,
  IconTextLines20,
  IconTextLines16,
  IconUserCircle20,
  IconUserCircle16,
} from '../../components/icons';
import type { PropertyDefinition, PropertyType } from './types';

export interface PropertyTypeMeta {
  icon: string;
  /** The same glyph drawn for a 16px slot. */
  icon16: string;
  labelKey: string;
}

/** Icon and label per type: Notion's glyph for each type, drawn in Blok Line. */
export const PROPERTY_TYPE_META: Readonly<Record<PropertyType, PropertyTypeMeta>> = {
  title: { icon: IconLetterCase20, icon16: IconLetterCase16, labelKey: 'tools.database.propertyTypeTitle' },
  text: { icon: IconTextLines20, icon16: IconTextLines16, labelKey: 'tools.database.propertyTypeText' },
  richText: { icon: IconTextLines20, icon16: IconTextLines16, labelKey: 'tools.database.propertyTypeText' },
  number: { icon: IconHash20, icon16: IconHash16, labelKey: 'tools.database.propertyTypeNumber' },
  select: { icon: IconSelectCircle20, icon16: IconSelectCircle16, labelKey: 'tools.database.propertyTypeSelect' },
  multiSelect: { icon: IconListBulleted20, icon16: IconListBulleted16, labelKey: 'tools.database.propertyTypeMultiSelect' },
  status: { icon: IconStatusCircle20, icon16: IconStatusCircle16, labelKey: 'tools.database.propertyTypeStatus' },
  date: { icon: IconCalendar20, icon16: IconCalendar16, labelKey: 'tools.database.propertyTypeDate' },
  person: { icon: IconPeople20, icon16: IconPeople16, labelKey: 'tools.database.propertyTypePerson' },
  files: { icon: IconPaperclip20, icon16: IconPaperclip16, labelKey: 'tools.database.propertyTypeFiles' },
  checkbox: { icon: IconCheckbox20, icon16: IconCheckbox16, labelKey: 'tools.database.propertyTypeCheckbox' },
  url: { icon: IconLink20, icon16: IconLink16, labelKey: 'tools.database.propertyTypeUrl' },
  phone: { icon: IconPhone20, icon16: IconPhone16, labelKey: 'tools.database.propertyTypePhone' },
  email: { icon: IconAt20, icon16: IconAt16, labelKey: 'tools.database.propertyTypeEmail' },
  uniqueId: { icon: IconNumero20, icon16: IconNumero16, labelKey: 'tools.database.propertyTypeUniqueId' },
  createdTime: { icon: IconClock20, icon16: IconClock16, labelKey: 'tools.database.propertyTypeCreatedTime' },
  lastEditedTime: { icon: IconClock20, icon16: IconClock16, labelKey: 'tools.database.propertyTypeLastEditedTime' },
  createdBy: { icon: IconUserCircle20, icon16: IconUserCircle16, labelKey: 'tools.database.propertyTypeCreatedBy' },
  lastEditedBy: { icon: IconUserCircle20, icon16: IconUserCircle16, labelKey: 'tools.database.propertyTypeLastEditedBy' },
  relation: { icon: IconArrowDiagonal20, icon16: IconArrowDiagonal16, labelKey: 'tools.database.propertyTypeRelation' },
  rollup: { icon: IconSearch20, icon16: IconSearch16, labelKey: 'tools.database.propertyTypeRollup' },
  formula: { icon: IconSigma20, icon16: IconSigma16, labelKey: 'tools.database.propertyTypeFormula' },
  button: { icon: IconCursorButton20, icon16: IconCursorButton16, labelKey: 'tools.database.propertyTypeButton' },
  place: { icon: IconEmojiMap20, icon16: IconEmojiMap16, labelKey: 'tools.database.propertyTypePlace' },
  verification: { icon: IconCheck20, icon16: IconCheck16, labelKey: 'tools.database.propertyTypeVerification' },
};

/** Notion's "Type" list order (measured 2026-10-25), limited to the types Blok has. Notion has no Verification. */
const ADDABLE_ORDER: readonly PropertyType[] = [
  'text', 'number', 'select', 'multiSelect', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone',
  'formula', 'relation', 'rollup', 'createdTime', 'createdBy', 'lastEditedTime', 'lastEditedBy', 'button', 'place', 'uniqueId',
  'verification',
];

/** The table header "+" picker's order (research/12 §1). Notion has no Verification there either. */
const HEADER_PICKER_ORDER: readonly PropertyType[] = [
  'text', 'number', 'select', 'multiSelect', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'phone', 'email',
  'relation', 'rollup', 'formula', 'button', 'uniqueId', 'place', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
  'verification',
];

/** The table header "+" picker's types. Person needs the host's people directory. */
export const headerPickerTypes = (hasPeople: boolean): PropertyType[] =>
  HEADER_PICKER_ORDER.filter((type) => hasPeople || type !== 'person');

/** Types a person can add or change to. Person needs the host's people directory. */
export const addablePropertyTypes = (hasPeople: boolean): PropertyType[] =>
  ADDABLE_ORDER.filter((type) => hasPeople || type !== 'person');

/**
 * A property's glyph. Filters and sorts read the value schema, where a formula or
 * rollup takes its result type; `storedType` gives back the type it was made as.
 */
export const propertyGlyph = (property: PropertyDefinition, storedType?: (propertyId: string) => PropertyType | undefined): string =>
  propertyTypeMeta(storedType?.(property.id) ?? property.type).icon;

/** `propertyGlyph` for a 16px slot. */
export const propertyGlyph16 = (property: PropertyDefinition, storedType?: (propertyId: string) => PropertyType | undefined): string =>
  propertyTypeMeta(storedType?.(property.id) ?? property.type).icon16;

/** The meta of a type, or text's for a type from a newer client. */
export const propertyTypeMeta = (type: PropertyType): PropertyTypeMeta =>
  // Own keys only: saved data can name "__proto__" or "constructor", which a plain lookup resolves to Object built-ins.
  Object.hasOwn(PROPERTY_TYPE_META, type) ? PROPERTY_TYPE_META[type] : PROPERTY_TYPE_META.text;
