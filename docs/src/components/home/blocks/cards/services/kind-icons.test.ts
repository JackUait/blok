import { describe, it, expect } from 'vitest';
import {
  IconCalendar20,
  IconChart20,
  IconCode20,
  IconFile20,
  IconImage20,
  IconListChecklist20,
  IconMap20,
  IconMessage20,
  IconMusic20,
  IconPencil20,
  IconTable20,
  IconVideo20,
} from '../../../../../../../src/components/icons';
import { embedTypeIcon } from '../../../../../../../src/tools/link/paste-menu/items';
import type { ServiceKind } from '../../../embed-services';
import { KIND_ICONS } from './kind-icons';

const collapse = (svg: string): string => svg.replace(/\s+/g, ' ').trim();

const OWN: Record<ServiceKind, string> = {
  video: IconVideo20,
  audio: IconMusic20,
  image: IconImage20,
  social: IconMessage20,
  document: IconFile20,
  table: IconTable20,
  form: IconListChecklist20,
  code: IconCode20,
  design: IconPencil20,
  chart: IconChart20,
  map: IconMap20,
  calendar: IconCalendar20,
};

describe('KIND_ICONS', () => {
  it.each(Object.entries(OWN))('draws %s as Blok’s own icon', (kind, icon) => {
    expect(KIND_ICONS[kind as ServiceKind]).toBe(collapse(icon));
  });

  it.each(Object.keys(OWN))('uses the icon Blok’s paste menu shows for %s', (kind) => {
    expect(collapse(embedTypeIcon(kind as ServiceKind))).toBe(KIND_ICONS[kind as ServiceKind]);
  });
});
