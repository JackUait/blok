import { describe, it, expect, vi } from 'vitest';
import { BRAND_MARK_HOST_SLUGS, BRAND_MARK_SERVICES, brandMarkElement, brandMarkSlug, brandMarkSlugForUrl } from '../../../../src/components/utils/brand-mark-services';
import { BRAND_MARK_SLUGS, brandMarkSvg, brandMarkTile } from '../../../../src/components/utils/brand-marks';
import { EMBED_SERVICES } from '../../../../src/tools/link/registry';

const slugFor = (href: string): string | null => brandMarkSlugForUrl(new URL(href));

describe('brand mark library', () => {
  it('only holds marks for providers in the embed registry', () => {
    expect(BRAND_MARK_SERVICES.filter((service) => !(service in EMBED_SERVICES))).toEqual([]);
  });

  it('covers providers across every kind of embed, not only media', () => {
    const sample = ['youtube', 'spotify', 'figma', 'googledocs', 'reddit', 'twitter', 'calendly', 'codesandbox', 'openstreetmap', 'airtable'];

    expect(sample.filter((service) => brandMarkSlug(service) === null)).toEqual([]);
    expect(BRAND_MARK_SERVICES.length).toBeGreaterThanOrEqual(78);
  });

  it('has a drawing behind every mark it names', () => {
    const missing = BRAND_MARK_SERVICES.filter((service) => {
      const slug = brandMarkSlug(service);
      return slug === null || brandMarkSvg(slug) === null;
    });

    expect(missing).toEqual([]);
  });

  it('draws near-black marks in the text colour so they read in both themes, and keeps brand colours', () => {
    expect(brandMarkSvg('tiktok')).toContain('fill="currentColor"');
    expect(brandMarkSvg('x')).toContain('fill="currentColor"');
    expect(brandMarkSvg('youtube')).toContain('fill="#FF0000"');
  });
});

describe('brand mark as an app icon tile', () => {
  it('fills the tile with the brand colour and asks for a white mark', () => {
    expect(brandMarkTile('youtube')).toEqual({ tone: 'dark', color: '#FF0000' });
    expect(brandMarkTile('airtable')?.tone).toBe('dark');
    expect(brandMarkTile('spotify')?.tone).toBe('dark');
  });

  // A white mark on these would vanish.
  it.each(['snapchat', 'tldraw', 'kick', 'beatport'])('asks for a dark mark on the light %s colour', (slug) => {
    expect(brandMarkTile(slug)?.tone).toBe('light');
  });

  it('gives near-black brands an ink tile that follows the theme', () => {
    expect(brandMarkTile('x')).toEqual({ tone: 'ink' });
    expect(brandMarkTile('tiktok')).toEqual({ tone: 'ink' });
  });

  it('has no tile for full-colour artwork or an unknown slug', () => {
    expect(brandMarkTile('rutube')).toBeNull();
    expect(brandMarkTile('no-such-brand')).toBeNull();
  });

  it('stamps the tile on the mark element once the mark arrives', async () => {
    const mark = brandMarkElement('youtube', '<svg></svg>');

    await vi.waitFor(() => expect(mark?.querySelector('[data-brand="youtube"]')).not.toBeNull());

    expect(mark?.getAttribute('data-brand-tone')).toBe('dark');
    expect(mark?.style.getPropertyValue('--_blok-brand-mark-color')).toBe('#FF0000');
  });

  it('leaves a full-colour mark element without a tile', async () => {
    const mark = brandMarkElement('rutube', '<svg></svg>');

    await vi.waitFor(() => expect(mark?.querySelector('[data-brand="rutube"]')).not.toBeNull());

    expect(mark?.hasAttribute('data-brand-tone')).toBe(false);
  });
});

describe('brand mark for a site address', () => {
  it('knows a provider by its bare site address', () => {
    expect(slugFor('https://youtube.com/')).toBe('youtube');
    expect(slugFor('https://www.spotify.com/')).toBe('spotify');
    expect(slugFor('https://figma.com')).toBe('figma');
    expect(slugFor('https://t.me/')).toBe('telegram');
  });

  it('knows a provider by any of its subdomains', () => {
    expect(slugFor('https://music.youtube.com/')).toBe('youtube');
    expect(slugFor('https://acme.typeform.com/')).toBe('typeform');
    expect(slugFor('https://someone.substack.com/')).toBe('substack');
  });

  it('tells apart products that share one host by their first path segment', () => {
    expect(slugFor('https://docs.google.com/spreadsheets/u/0/')).toBe('googlesheets');
    expect(slugFor('https://docs.google.com/presentation/')).toBe('googleslides');
    expect(slugFor('https://docs.google.com/forms/')).toBe('googleforms');
    expect(slugFor('https://docs.google.com/')).toBe('googledocs');
    expect(slugFor('https://drive.google.com/')).toBe('googledrive');
  });

  it('never gives a shared parent domain one product\'s mark', () => {
    expect(slugFor('https://google.com/')).toBeNull();
    expect(slugFor('https://www.apple.com/')).toBeNull();
    expect(slugFor('https://mit.edu/')).toBeNull();
    expect(slugFor('https://163.com/')).toBeNull();
  });

  it('knows every provider with a mark by each site address its embed pattern names', () => {
    // docs.google.com products are told apart by path (tested above).
    const unknown = BRAND_MARK_SERVICES.flatMap((service) =>
      [...EMBED_SERVICES[service].regex.source.matchAll(/[a-z0-9-]+(?:\\\.[a-z0-9-]+)+/g)]
        .map((match) => match[0].replace(/\\\./g, '.'))
        // music.yandex ends in an alternation of country domains (tested below).
        .filter((host) => !host.endsWith('.php') && host !== 'docs.google.com' && host !== 'music.yandex')
        .filter((host) => slugFor(`https://${host}/`) !== brandMarkSlug(service))
        .map((host) => `${service}: ${host}`)
    );

    expect(unknown).toEqual([]);
  });

  it('knows the providers whose embed pattern spells the domain as an alternation', () => {
    expect(slugFor('https://pinterest.com/')).toBe('pinterest');
    expect(slugFor('https://threads.net/')).toBe('threads');
    expect(slugFor('https://twitter.com/')).toBe('x');
    expect(slugFor('https://x.com/')).toBe('x');
    expect(slugFor('https://fast.wistia.net/')).toBe('wistia');
  });

  it('knows nothing of other sites, even ones that end like a provider', () => {
    expect(slugFor('https://example.com/')).toBeNull();
    expect(slugFor('https://notyoutube.com/')).toBeNull();
  });

  it('has a drawing behind every mark a site address can name', () => {
    expect(BRAND_MARK_HOST_SLUGS.filter((slug) => brandMarkSvg(slug) === null)).toEqual([]);
  });
});

describe('brand marks drawn from other sources', () => {
  it('names the providers Simple Icons lacks with their own marks', () => {
    const services = ['codepen', 'linkedin', 'tunein', 'rutube', 'soop', 'buzzsprout', 'transistor', 'tally', 'jotform', 'genially'];

    expect(services.filter((service) => {
      const slug = brandMarkSlug(service);
      return slug === null || brandMarkSvg(slug) === null;
    })).toEqual([]);
    expect(slugFor('https://codepen.io/')).toBe('codepen');
    expect(slugFor('https://www.linkedin.com/')).toBe('linkedin');
    expect(slugFor('https://tunein.com/')).toBe('tunein');
    expect(slugFor('https://rutube.ru/')).toBe('rutube');
    expect(slugFor('https://vod.afreecatv.com/')).toBe('soop');
    expect(slugFor('https://www.buzzsprout.com/')).toBe('buzzsprout');
    expect(slugFor('https://share.transistor.fm/')).toBe('transistor');
    expect(slugFor('https://tally.so/')).toBe('tally');
    expect(slugFor('https://form.jotform.com/')).toBe('jotform');
    expect(slugFor('https://view.genial.ly/')).toBe('genially');
  });

  it('names the providers whose only mark is on their own site', () => {
    const services = ['streamable', 'whimsical', 'flourish', 'wakelet', 'pollev', 'infogram', 'datawrapper', 'desmos'];

    expect(services.filter((service) => {
      const slug = brandMarkSlug(service);
      return slug === null || brandMarkSvg(slug) === null;
    })).toEqual([]);
    expect(slugFor('https://streamable.com/')).toBe('streamable');
    expect(slugFor('https://whimsical.com/')).toBe('whimsical');
    expect(slugFor('https://public.flourish.studio/')).toBe('flourish');
    expect(slugFor('https://wakelet.com/')).toBe('wakelet');
    expect(slugFor('https://pollev.com/')).toBe('polleverywhere');
    expect(slugFor('https://infogram.com/')).toBe('infogram');
    expect(slugFor('https://datawrapper.dwcdn.net/')).toBe('datawrapper');
    expect(slugFor('https://www.datawrapper.de/')).toBe('datawrapper');
    expect(slugFor('https://www.desmos.com/')).toBe('desmos');
  });

  it('shows a one-colour site mark as a white mark on its brand tile, and a black one as ink', () => {
    expect(brandMarkTile('streamable')).toEqual({ tone: 'dark', color: '#0F90FA' });
    expect(brandMarkTile('polleverywhere')).toEqual({ tone: 'dark', color: '#007ACC' });
    expect(brandMarkTile('flourish')).toEqual({ tone: 'ink' });
    expect(brandMarkTile('datawrapper')).toEqual({ tone: 'ink' });
    expect(brandMarkTile('desmos')).toBeNull();
  });

  it('names the providers whose marks come from their own files, logo files, or a drawing of their icon', () => {
    const services = ['vidyard', 'coub', 'yandexmusic', 'felt', 'mentimeter', 'anghami', 'boomplay', 'kakaotv', 'vidio', 'tencentvideo', 'smotrim', 'acast', 'bitchute', 'podbean', 'kinescope', 'youku', 'plunker'];

    expect(services.filter((service) => brandMarkSlug(service) !== service || brandMarkSvg(service) === null)).toEqual([]);
    expect(slugFor('https://share.vidyard.com/')).toBe('vidyard');
    expect(slugFor('https://coub.com/')).toBe('coub');
    expect(slugFor('https://www.felt.com/')).toBe('felt');
    expect(slugFor('https://www.mentimeter.com/')).toBe('mentimeter');
    expect(slugFor('https://play.anghami.com/')).toBe('anghami');
    expect(slugFor('https://www.boomplay.com/')).toBe('boomplay');
    expect(slugFor('https://tv.kakao.com/')).toBe('kakaotv');
    expect(slugFor('https://www.vidio.com/')).toBe('vidio');
    expect(slugFor('https://m.v.qq.com/')).toBe('tencentvideo');
    expect(slugFor('https://smotrim.ru/')).toBe('smotrim');
    expect(slugFor('https://shows.acast.com/')).toBe('acast');
    expect(slugFor('https://www.bitchute.com/')).toBe('bitchute');
    expect(slugFor('https://www.podbean.com/')).toBe('podbean');
    expect(slugFor('https://kinescope.io/')).toBe('kinescope');
    expect(slugFor('https://v.youku.com/')).toBe('youku');
    expect(slugFor('https://embed.plnkr.co/')).toBe('plunker');
  });

  it('knows Yandex Music on each country domain, and never gives all of Yandex or Kakao or QQ its mark', () => {
    expect(['ru', 'com', 'kz', 'by', 'uz'].map((tld) => slugFor(`https://music.yandex.${tld}/`))).toEqual(Array(5).fill('yandexmusic'));
    expect(slugFor('https://yandex.ru/')).toBeNull();
    expect(slugFor('https://kakao.com/')).toBeNull();
    expect(slugFor('https://qq.com/')).toBeNull();
  });

  it('shows the new one-colour marks on their brand tiles', () => {
    expect(brandMarkTile('vidio')).toEqual({ tone: 'dark', color: '#FC0F3A' });
    expect(brandMarkTile('coub')).toEqual({ tone: 'dark', color: '#0332FF' });
    expect(brandMarkTile('kakaotv')).toEqual({ tone: 'light', color: '#FAE100' });
    expect(brandMarkTile('acast')).toEqual({ tone: 'ink' });
    expect(brandMarkTile('youku')).toBeNull();
  });

  it('keeps the holes of a mark whose shapes are cut out by the even-odd rule', () => {
    expect(brandMarkSvg('coub')).toContain('fill-rule="evenodd"');
    expect(brandMarkSvg('acast')).toContain('fill-rule="evenodd"');
    expect(brandMarkSvg('vidio')).not.toContain('fill-rule');
  });

  it('holds only inert shapes, so a bundled drawing can never run code or load anything', () => {
    const allowedTags = new Set(['path', 'g', 'circle', 'ellipse', 'rect', 'polygon', 'polyline', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath']);
    const allowedAttrs = new Set(['d', 'fill', 'fill-rule', 'clip-rule', 'transform', 'opacity', 'fill-opacity', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'points', 'x1', 'y1', 'x2', 'y2', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'id', 'clip-path', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']);
    const bad = BRAND_MARK_SLUGS.flatMap((slug) => {
      const svg = new DOMParser().parseFromString(brandMarkSvg(slug) ?? '', 'image/svg+xml').documentElement;
      return [...svg.querySelectorAll('*')].flatMap((el) => [
        ...(allowedTags.has(el.tagName) ? [] : [`${slug}: <${el.tagName}>`]),
        ...[...el.attributes].filter((a) => !allowedAttrs.has(a.name)).map((a) => `${slug}: ${el.tagName}[${a.name}]`),
        ...[...el.attributes].filter((a) => /url\((?!#)/.test(a.value)).map((a) => `${slug}: external ${a.name}`),
      ]);
    });

    expect(bad).toEqual([]);
  });

  it('keeps element ids unique to their mark, so two marks on one page never share a gradient', () => {
    const ids = BRAND_MARK_SLUGS.flatMap((slug) => [...(brandMarkSvg(slug) ?? '').matchAll(/\sid="([^"]+)"/g)].map((m) => [slug, m[1]]));

    expect(ids.filter(([slug, id]) => !id.startsWith(`blok-brand-${slug}-`))).toEqual([]);
  });
});
