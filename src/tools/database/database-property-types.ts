import {
  IconArrowDiagonal,
  IconArrowDiagonal16,
  IconAt,
  IconAt16,
  IconCalendar,
  IconCalendar16,
  IconCheck,
  IconCheck16,
  IconCheckbox,
  IconCheckbox16,
  IconClock,
  IconClock16,
  IconCursorButton,
  IconCursorButton16,
  IconEmojiMap,
  IconEmojiMap16,
  IconHash,
  IconHash16,
  IconLetterCase,
  IconLetterCase16,
  IconLink,
  IconLink16,
  IconListBulleted,
  IconListBulleted16,
  IconNumero,
  IconNumero16,
  IconPaperclip,
  IconPaperclip16,
  IconPeople,
  IconPeople16,
  IconPhone,
  IconPhone16,
  IconSearch,
  IconSearch16,
  IconSelectCircle,
  IconSelectCircle16,
  IconSigma,
  IconSigma16,
  IconStatusCircle,
  IconStatusCircle16,
  IconTextLines,
  IconTextLines16,
  IconUserCircle,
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
  title: { icon: IconLetterCase, icon16: IconLetterCase16, labelKey: 'tools.database.propertyTypeTitle' },
  text: { icon: IconTextLines, icon16: IconTextLines16, labelKey: 'tools.database.propertyTypeText' },
  richText: { icon: IconTextLines, icon16: IconTextLines16, labelKey: 'tools.database.propertyTypeText' },
  number: { icon: IconHash, icon16: IconHash16, labelKey: 'tools.database.propertyTypeNumber' },
  select: { icon: IconSelectCircle, icon16: IconSelectCircle16, labelKey: 'tools.database.propertyTypeSelect' },
  multiSelect: { icon: IconListBulleted, icon16: IconListBulleted16, labelKey: 'tools.database.propertyTypeMultiSelect' },
  status: { icon: IconStatusCircle, icon16: IconStatusCircle16, labelKey: 'tools.database.propertyTypeStatus' },
  date: { icon: IconCalendar, icon16: IconCalendar16, labelKey: 'tools.database.propertyTypeDate' },
  person: { icon: IconPeople, icon16: IconPeople16, labelKey: 'tools.database.propertyTypePerson' },
  files: { icon: IconPaperclip, icon16: IconPaperclip16, labelKey: 'tools.database.propertyTypeFiles' },
  checkbox: { icon: IconCheckbox, icon16: IconCheckbox16, labelKey: 'tools.database.propertyTypeCheckbox' },
  url: { icon: IconLink, icon16: IconLink16, labelKey: 'tools.database.propertyTypeUrl' },
  phone: { icon: IconPhone, icon16: IconPhone16, labelKey: 'tools.database.propertyTypePhone' },
  email: { icon: IconAt, icon16: IconAt16, labelKey: 'tools.database.propertyTypeEmail' },
  uniqueId: { icon: IconNumero, icon16: IconNumero16, labelKey: 'tools.database.propertyTypeUniqueId' },
  createdTime: { icon: IconClock, icon16: IconClock16, labelKey: 'tools.database.propertyTypeCreatedTime' },
  lastEditedTime: { icon: IconClock, icon16: IconClock16, labelKey: 'tools.database.propertyTypeLastEditedTime' },
  createdBy: { icon: IconUserCircle, icon16: IconUserCircle16, labelKey: 'tools.database.propertyTypeCreatedBy' },
  lastEditedBy: { icon: IconUserCircle, icon16: IconUserCircle16, labelKey: 'tools.database.propertyTypeLastEditedBy' },
  relation: { icon: IconArrowDiagonal, icon16: IconArrowDiagonal16, labelKey: 'tools.database.propertyTypeRelation' },
  rollup: { icon: IconSearch, icon16: IconSearch16, labelKey: 'tools.database.propertyTypeRollup' },
  formula: { icon: IconSigma, icon16: IconSigma16, labelKey: 'tools.database.propertyTypeFormula' },
  button: { icon: IconCursorButton, icon16: IconCursorButton16, labelKey: 'tools.database.propertyTypeButton' },
  place: { icon: IconEmojiMap, icon16: IconEmojiMap16, labelKey: 'tools.database.propertyTypePlace' },
  verification: { icon: IconCheck, icon16: IconCheck16, labelKey: 'tools.database.propertyTypeVerification' },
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
