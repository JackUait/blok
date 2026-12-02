import { describe, it, expect, vi } from 'vitest';
import { mapMetadata, readTrackMetadata, resolveCover } from '../../../../src/tools/audio/metadata';

describe('mapMetadata', () => {
  it('extracts title and artist from common tags', () => {
    const meta = mapMetadata({ common: { title: 'Midnight City', artist: 'M83', picture: [] } });
    expect(meta).toEqual({ title: 'Midnight City', artist: 'M83' });
  });

  it('extracts the first embedded picture as a cover', () => {
    const data = new Uint8Array([1, 2, 3]);
    const meta = mapMetadata({ common: { picture: [{ data, format: 'image/jpeg' }] } });
    expect(meta.cover).toEqual({ data, mimeType: 'image/jpeg' });
  });

  it('returns an empty object when nothing is present', () => {
    expect(mapMetadata({ common: {} })).toEqual({});
    expect(mapMetadata({})).toEqual({});
  });
});

describe('resolveCover', () => {
  const cover = { data: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' };

  it('re-uploads via the host uploader when present', async () => {
    const uploadByFile = vi.fn().mockResolvedValue({ url: 'https://cdn/cover.jpg' });
    const uploader = { uploadByFile, isConfigured: (): boolean => true };
    await expect(resolveCover(cover, uploader)).resolves.toBe('https://cdn/cover.jpg');
    expect(uploadByFile).toHaveBeenCalled();
  });

  it('falls back to a data URL when no uploader and under the cap', async () => {
    const url = await resolveCover(cover, undefined);
    expect(url?.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('returns undefined when over the cap and no uploader', async () => {
    const big = { data: new Uint8Array(200 * 1024), mimeType: 'image/jpeg' };
    await expect(resolveCover(big, undefined)).resolves.toBeUndefined();
  });
});

/**
 * A tiny MP3: an ID3v2.3 tag (title, artist, PNG cover) and two silent
 * MPEG-1 Layer III frames. Built by hand so the test needs no fixture file.
 */
const id3Frame = (id: string, body: number[]): number[] => {
  const size = body.length;

  return [
    ...Array.from(id, (c) => c.charCodeAt(0)),
    (size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff,
    0, 0,
    ...body,
  ];
};
const latin1 = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const COVER_BYTES = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4];

const taggedMp3 = (type = 'audio/mpeg'): File => {
  const frames = [
    ...id3Frame('TIT2', [0, ...latin1('Midnight City')]),
    ...id3Frame('TPE1', [0, ...latin1('M83')]),
    ...id3Frame('APIC', [0, ...latin1('image/png'), 0, 3, 0, ...COVER_BYTES]),
  ];
  const size = frames.length;
  // ID3v2 tag size is synchsafe: 7 bits per byte.
  const header = [
    ...latin1('ID3'), 3, 0, 0,
    (size >>> 21) & 0x7f, (size >>> 14) & 0x7f, (size >>> 7) & 0x7f, size & 0x7f,
  ];
  // 128 kbps, 44.1 kHz, no padding: 417 bytes per frame.
  const mpegFrame = [0xff, 0xfb, 0x90, 0x64, ...new Array<number>(413).fill(0)];
  const bytes = new Uint8Array([...header, ...frames, ...mpegFrame, ...mpegFrame]);

  return new File([bytes], 'track.mp3', { type });
};

describe('readTrackMetadata with the real music-metadata parser', () => {
  // readTrackMetadata swallows parser errors, so an API break in a new
  // music-metadata major would only show up here.
  it('reads title, artist and cover from an ID3 tag', async () => {
    const meta = await readTrackMetadata(taggedMp3());

    expect(meta.title).toBe('Midnight City');
    expect(meta.artist).toBe('M83');
    expect(meta.cover?.mimeType).toBe('image/png');
    expect(Array.from(meta.cover?.data ?? [])).toEqual(COVER_BYTES);
  });

  // The type is only a hint: browsers leave it empty for some files and
  // guess wrong for others, so the tags must still come from the bytes.
  it.each(['', 'application/octet-stream', 'audio/mp4'])('reads the tags when the file type is %j', async (type) => {
    const meta = await readTrackMetadata(taggedMp3(type));

    expect(meta.title).toBe('Midnight City');
    expect(meta.artist).toBe('M83');
  });
});
