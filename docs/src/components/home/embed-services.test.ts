import { describe, it, expect } from 'vitest';
import * as simpleIcons from 'simple-icons';
import { EMBED_SERVICES as REGISTRY, matchEmbedService } from '../../../../src/shared/embed-registry';
import { brandMarkSlug } from '../../../../src/components/utils/brand-mark-services';
import { EMBED_SERVICES, serviceKinds } from './embed-services';

const registryTitles = [...new Set(Object.values(REGISTRY).map((service) => service.title))];
const WITHHELD = ['ARTE', 'Our World in Data', 'GeoGebra'];

const packagePath = (slug: string | undefined): { path: string; hex: string } | undefined =>
  Object.values(simpleIcons).find((icon) => icon.slug === slug);

describe('EMBED_SERVICES', () => {
  it('lists every provider name of the embed registry once', () => {
    const titles = EMBED_SERVICES.map((service) => service.title);

    expect([...titles].sort()).toEqual([...registryTitles].sort());
    expect(EMBED_SERVICES).toHaveLength(registryTitles.length);
  });

  it('gives each service the key, kind and address the real matcher returns for its link', () => {
    for (const service of EMBED_SERVICES) {
      const match = matchEmbedService(service.link);

      expect(match?.title, service.link).toBe(service.title);
      expect(match?.service, service.title).toBe(service.key);
      expect(match?.type, service.title).toBe(service.kind);
      expect(match?.embedUrl, service.title).toBe(service.src);
    }
  });

  it('resolves well-known links as Blok does', () => {
    const src = (title: string) => EMBED_SERVICES.find((service) => service.title === title)?.src;

    expect(src('YouTube')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(src('Vimeo')).toBe('https://player.vimeo.com/video/123');
    expect(src('Figma')).toBe('https://embed.figma.com/design/abc123?embed-host=blok');
    expect(src('Spotify')).toBe('https://open.spotify.com/embed/show/4rOoJ6Egrf8K2IrywzwOMk');
  });

  it('counts the kinds from the list, the most common first', () => {
    const kinds = serviceKinds();
    const fromRegistry = new Map<string, number>();

    for (const service of EMBED_SERVICES) {
      const type = REGISTRY[service.key].type;

      fromRegistry.set(type, (fromRegistry.get(type) ?? 0) + 1);
    }

    expect(Object.fromEntries(kinds.map(({ kind, count }) => [kind, count]))).toEqual(Object.fromEntries(fromRegistry));
    expect(kinds.reduce((sum, { count }) => sum + count, 0)).toBe(EMBED_SERVICES.length);
    expect(kinds.map(({ count }) => count)).toEqual(kinds.map(({ count }) => count).sort((a, b) => b - a));
    expect(kinds[0].kind).toBe('video');
  });

  it('ships no mark for ARTE, Our World in Data and GeoGebra', () => {
    for (const title of WITHHELD) {
      const service = EMBED_SERVICES.find((entry) => entry.title === title);

      expect(service?.mark, title).toBe('withheld');
      expect(service?.path, title).toBeUndefined();
      expect(service?.img, title).toBeUndefined();
      expect(service?.hex, title).toBe('#FFFFFF');
    }

    expect(EMBED_SERVICES.filter((service) => service.mark === 'withheld').map((service) => service.title).sort()).toEqual(
      [...WITHHELD].sort(),
    );
  });

  it('gives every other service a mark and a color', () => {
    for (const service of EMBED_SERVICES) {
      expect(service.hex, service.title).toMatch(/^#[0-9A-F]{6}$/);

      if (service.mark !== 'withheld') {
        expect(Boolean(service.path) !== Boolean(service.img), service.title).toBe(true);
      }
    }
  });

  it('takes simple-icons marks from the package as it is installed', () => {
    const fromPackage = EMBED_SERVICES.filter((service) => service.mark === 'simple-icons');

    expect(fromPackage.length).toBeGreaterThan(60);

    for (const service of fromPackage) {
      const icon = packagePath(service.slug);

      expect(icon?.path, service.title).toBe(service.path);
      expect(`#${icon?.hex}`, service.title).toBe(service.hex);
    }
  });

  it('marks a service as Blok’s own only when Blok bundles a mark for it', () => {
    for (const service of EMBED_SERVICES.filter((entry) => entry.mark === 'blok')) {
      expect(brandMarkSlug(service.key), service.title).not.toBeNull();
    }
  });

  it('inlines picture tiles as SVG data', () => {
    for (const service of EMBED_SERVICES.filter((entry) => entry.img)) {
      expect(service.img, service.title).toMatch(/^data:image\/svg\+xml;base64,/);
    }
  });
});
