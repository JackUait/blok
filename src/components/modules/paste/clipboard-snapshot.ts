import { BLOK_MIME_TYPE, NEXT_SPACE_MIMES, NOTION_BLOCKS_V3_MIME } from './constants';

const snapshots = new WeakSet<DataTransfer>();

/**
 * A copy of a DataTransfer that stays readable after its event is over.
 * Reads every listed type plus the flavours the pipeline asks for by name,
 * since `types` does not always list them.
 * @param dataTransfer - the event's clipboard or drop data
 */
export const snapshotOf = (dataTransfer: DataTransfer): DataTransfer => {
  // One paste keeps one copy: the pipeline knows by it what the paste was prepared with.
  if (snapshots.has(dataTransfer)) {
    return dataTransfer;
  }

  const types = Array.from(dataTransfer.types ?? []);
  const named = ['text/plain', 'text/html', BLOK_MIME_TYPE, NOTION_BLOCKS_V3_MIME, ...NEXT_SPACE_MIMES];
  const data = new Map([...new Set([...types, ...named])].filter(type => type !== 'Files').map(type => [type, dataTransfer.getData(type)]));
  const files = Array.from(dataTransfer.files ?? []);
  const items = Array.from(dataTransfer.items ?? []).map((item) => {
    const file = item.kind === 'file' ? item.getAsFile() : null;

    return { kind: item.kind, type: item.type, getAsFile: (): File | null => file };
  });
  // FilesHandler checks for setData to tell a DataTransfer from other data.
  const parts = { types, files, items, getData: (type: string): string => data.get(type) ?? '', setData: (): void => undefined };

  const snapshot = parts as unknown as DataTransfer;

  snapshots.add(snapshot);

  return snapshot;
};
