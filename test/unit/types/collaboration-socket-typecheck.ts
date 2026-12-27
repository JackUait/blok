/**
 * Type-level tests, checked by `yarn lint:types`.
 *
 * A host whose page has no network of its own, such as an editor inside a
 * phone app, opens the live connection itself.
 */
import type { BlokConfig, DownloadOfflinePageInput } from '../../../types';

type Factory = NonNullable<DownloadOfflinePageInput['socketFactory']>;

declare const open: Factory;
const factory: Factory = (url, protocols) => open(url, protocols);

export const config: BlokConfig = {
  server: '/api/blok',
  collaboration: { doc: 'page', socketFactory: factory },
};

export const inline: BlokConfig = {
  server: '/api/blok',
  collaboration: { doc: 'page', socketFactory: (url, protocols) => open(`${url}?app=1`, protocols) },
};

export const browserSocket: BlokConfig = {
  server: '/api/blok',
  collaboration: { doc: 'page', socketFactory: (url, protocols) => new WebSocket(url, protocols) },
};

export const ownSocket: ReturnType<Factory> = {
  binaryType: 'arraybuffer',
  readyState: 1,
  protocol: '',
  onopen: null as ((event: unknown) => void) | null,
  onmessage: null as ((event: { data: unknown }) => void) | null,
  onclose: null as ((event: { code: number; reason: string }) => void) | null,
  onerror: null as ((event: unknown) => void) | null,
  send: () => undefined,
  close: () => undefined,
};

export const wrong: BlokConfig = {
  server: '/api/blok',
  // @ts-expect-error -- a socket that cannot send is no connection.
  collaboration: { doc: 'page', socketFactory: () => ({ close: () => undefined }) },
};
