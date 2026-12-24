import { describe, expect, it } from 'vitest';

import type { I18nDictionary } from '../../../../types/configs/i18n-dictionary';
import { LightweightI18n } from '../../../../src/components/i18n/lightweight-i18n';
import { I18n } from '../../../../src/components/modules/i18n';
import { EventsDispatcher } from '../../../../src/components/utils/events';

const NAMES = ['constructor', 'toString', '__proto__'];

describe('a key that every object has is no translation', () => {
  it.each(NAMES)('t(%s) returns the key', (key) => {
    const i18n = new LightweightI18n({ hello: 'Hello' });

    expect(i18n.has(key)).toBe(false);
    expect(i18n.t(key)).toBe(key);

    i18n.setDictionary({ bye: 'Bye' });

    expect(i18n.has(key)).toBe(false);
    expect(i18n.t(key)).toBe(key);
  });

  it('a dictionary may still use such a key', () => {
    const i18n = new LightweightI18n({ hello: 'Hello' });

    i18n.setDictionary({ constructor: 'Builder' });

    expect(i18n.t('constructor')).toBe('Builder');
  });

  it('an empty override from a host without types keeps the base text', () => {
    const i18n = new LightweightI18n({ hello: 'Hello' });

    i18n.setDictionary(JSON.parse('{"hello":null}') as I18nDictionary);

    expect(i18n.t('hello')).toBe('Hello');
  });

  it('a placeholder with such a name and no value stays as written', () => {
    const i18n = new LightweightI18n({ hello: 'Hello {constructor} {name}' });

    expect(i18n.t('hello', { name: 'Ann' })).toBe('Hello {constructor} Ann');
  });

  it.each(NAMES)('getEnglishTranslation(%s) returns an empty string', (key) => {
    const i18n = new I18n({ config: {}, eventsDispatcher: new EventsDispatcher() });

    expect(i18n.getEnglishTranslation(key)).toBe('');
  });
});
