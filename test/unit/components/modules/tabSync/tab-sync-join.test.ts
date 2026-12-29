import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Modules } from '../../../../../src/components/modules';
import { JOIN_TIMEOUT_MS, TabSync } from '../../../../../src/components/modules/tabSync';
import { resolveTabKey } from '../../../../../src/components/modules/tabSync/identity';
import type { TabMessage } from '../../../../../src/components/modules/tabSync/messages';
import type { LeaderLock, TabPlatform } from '../../../../../src/components/modules/tabSync/platform';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import { expandPersistenceConfig, persistenceVersionAccess } from '../../../../../src/components/utils/persistence';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import type { BlokConfig } from '../../../../../types';

import { createFakeBlok, createFakePlatform } from './fakes';

type FakeBlok = ReturnType<typeof createFakeBlok>;
type FakePlatform = ReturnType<typeof createFakePlatform>;

interface Tab { sync: TabSync; fake: FakeBlok; config: BlokConfig }

const CONTEXT = { loadedFromPersistence: true, isEmpty: false };

const KEY = resolveTabKey({ documentId: 'doc', recordId: null, idSource: 'host', hasSaved: false, isEmpty: false, pathname: '/' }) ?? 'missing-key';

const baseConfig = (): BlokConfig => {
  const expanded = expandPersistenceConfig({
    persistence: { load: async () => null, save: vi.fn(async () => ({ version: 'v-next' })) },
  }).persistence;

  return { documentId: 'doc', persistence: expanded };
};

/** No documentId: the key comes from the loaded record id. */
const autoConfig = (): BlokConfig => ({ persistence: baseConfig().persistence });

const makeTab = (
  platform: TabPlatform,
  options: { recordId?: string; readOnly?: boolean; config?: BlokConfig } = {}
): Tab => {
  const fake = createFakeBlok({ recordId: options.recordId, readOnly: options.readOnly });
  const config = options.config ?? baseConfig();
  const sync = new TabSync({ config, eventsDispatcher: new EventsDispatcher<BlokEventMap>() });

  sync.state = fake as unknown as BlokModules;
  sync.setPlatform(platform);

  return { sync, fake, config };
};

const startTab = async (
  platform: TabPlatform,
  options: { recordId?: string; readOnly?: boolean; config?: BlokConfig; seed?: string } = {}
): Promise<Tab> => {
  const tab = makeTab(platform, options);

  if (options.seed !== undefined) {
    tab.fake.type(options.seed);
  }
  await tab.sync.start(CONTEXT);

  return tab;
};

/** Drains the message hops between tabs without moving the fake clock. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 50; i += 1) {
    await Promise.resolve();
  }
};

/** Everything posted on KEY, seen by a bystander channel. */
const listen = (platform: FakePlatform): TabMessage[] => {
  const seen: TabMessage[] = [];

  platform.channel(KEY)?.onMessage((message) => seen.push(message));

  return seen;
};

/** Holds the lock so no tab can lead. */
const squat = async (platform: FakePlatform): Promise<LeaderLock> => {
  const lock = platform.lock(KEY);

  if (lock === null) {
    throw new Error('fake platform has no lock');
  }
  await lock.tryAcquire();

  return lock;
};

describe('TabSync — roles, leader lock and join', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('stays solo and posts nothing while the document holds a part of the page', async () => {
    const platform = createFakePlatform();
    const seen = listen(platform);
    const tab = makeTab(platform);

    Object.assign(tab.fake.YjsManager, { isPartial: true });
    await tab.sync.start(CONTEXT);
    await settle();

    expect(tab.sync.role).toBe('solo');
    expect(seen).toEqual([]);

    Object.assign(tab.fake.YjsManager, { isPartial: false });
    await tab.sync.start(CONTEXT);

    expect(tab.sync.role).toBe('leader');
  });

  it('stays solo, posts nothing and reports no role when tab sync cannot run', async () => {
    const platform = createFakePlatform();
    const seen = listen(platform);
    const cases: Array<{ name: string; config: BlokConfig; context: typeof CONTEXT; platform: TabPlatform }> = [
      { name: 'tabSync: false', config: { ...baseConfig(), tabSync: false }, context: CONTEXT, platform },
      { name: 'collaboration', config: { ...baseConfig(), collaboration: { doc: 'shared' } }, context: CONTEXT, platform },
      { name: 'no key', config: { persistence: baseConfig().persistence }, context: { loadedFromPersistence: false, isEmpty: false }, platform },
      { name: 'no channel', config: baseConfig(), context: CONTEXT, platform: { ...platform, channel: () => null } },
      { name: 'no lock', config: baseConfig(), context: CONTEXT, platform: { ...platform, lock: () => null } },
    ];

    for (const testCase of cases) {
      const tab = makeTab(testCase.platform, { config: testCase.config });

      await tab.sync.start(testCase.context);
      await settle();

      expect(tab.sync.role, testCase.name).toBe('solo');
      expect(tab.fake.ModificationsObserver.onRoleChanged, testCase.name).not.toHaveBeenCalled();
      expect(tab.fake.BlockManager.setRemoteOriginLabel, testCase.name).not.toHaveBeenCalled();
    }
    expect(seen).toEqual([]);
    expect(platform.holders.size).toBe(0);
  });

  it('the first tab leads and labels incoming changes as tab changes', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A' });

    expect(a.sync.role).toBe('leader');
    expect(a.fake.BlockManager.setRemoteOriginLabel).toHaveBeenCalledWith('tab');
    expect(a.fake.ModificationsObserver.onRoleChanged).toHaveBeenCalledWith('leader');
  });

  it('a second tab joins with an empty hello and only it takes the answer', async () => {
    const platform = createFakePlatform();
    const seen = listen(platform);
    const a = await startTab(platform, { recordId: 'A' });
    // Both join at once, so each sees the other's answer while still joining.
    const [b, c] = await Promise.all([startTab(platform, { recordId: 'B' }), startTab(platform, { recordId: 'C' })]);

    await settle();

    const hellos = seen.filter((m) => m.kind === 'hello');

    expect(hellos).toHaveLength(2);
    expect(hellos[1]).toMatchObject({ kind: 'hello', stateVector: null });
    expect(seen.filter((m) => m.kind === 'state')).toHaveLength(2);
    expect(b.fake.YjsManager.applyRemoteUpdate).toHaveBeenCalledTimes(1);
    expect(c.fake.YjsManager.applyRemoteUpdate).toHaveBeenCalledTimes(1);
    expect(b.sync.role).toBe('follower');
    expect(c.sync.role).toBe('follower');
    expect(a.fake.YjsManager.applyRemoteUpdate).not.toHaveBeenCalled();
  });

  it('the leader lands buffered typing before it encodes the answer', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A' });
    const encode = vi.spyOn(a.fake.YjsManager, 'encodeStateAsUpdate');

    await startTab(platform, { recordId: 'B' });
    await settle();

    expect(encode).toHaveBeenCalledTimes(1);
    expect(a.fake.YjsManager.flushPendingBlockWrites).toHaveBeenCalled();
    expect(a.fake.YjsManager.flushPendingBlockWrites.mock.invocationCallOrder[0])
      .toBeLessThan(encode.mock.invocationCallOrder[0]);
  });

  it('the joiner adopts the leader document, id and version, then waits to lead', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A', seed: 'leader text' });

    persistenceVersionAccess(a.config.persistence)?.set('v-leader');
    const b = makeTab(platform, { recordId: 'B' });

    persistenceVersionAccess(b.config.persistence)?.set('v-old');
    b.fake.type('stale load');
    await b.sync.start(CONTEXT);
    await settle();

    expect(b.sync.role).toBe('follower');
    expect(b.fake.text()).toBe('leader text');
    expect(b.fake.Saver.adoptDocumentRecordId).toHaveBeenCalledWith('A');
    expect(b.fake.Saver.getDocumentRecordId()).toBe('A');
    expect(persistenceVersionAccess(b.config.persistence)?.get()).toBe('v-leader');
    expect(b.fake.ModificationsObserver.onRoleChanged).toHaveBeenLastCalledWith('follower');

    a.sync.destroy();
    await settle();

    expect(b.sync.role).toBe('leader');
    expect(b.fake.ModificationsObserver.onRoleChanged).toHaveBeenLastCalledWith('leader');
  });

  it('a joiner that shows the leader document already keeps its blocks and still takes the document', async () => {
    const platform = createFakePlatform();

    await startTab(platform, { recordId: 'A', seed: 'leader text' });
    const b = makeTab(platform, { recordId: 'B' });

    b.fake.YjsManager.holdsSameBlocks.mockReturnValue(true);
    await b.sync.start(CONTEXT);
    await settle();

    expect(b.sync.role).toBe('follower');
    expect(b.fake.BlockManager.clear).not.toHaveBeenCalled();
    expect(b.fake.YjsManager.resetForRelineage).toHaveBeenCalledTimes(1);
    expect(b.fake.text()).toBe('leader text');
  });

  it('a joiner nobody answers goes solo after the timeout and keeps its content', async () => {
    const platform = createFakePlatform();

    await squat(platform);
    const b = await startTab(platform, { recordId: 'B', seed: 'mine' });

    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS - 1);
    expect(b.sync.role).toBe('joining');

    await vi.advanceTimersByTimeAsync(1);
    expect(b.sync.role).toBe('solo');
    expect(b.fake.ModificationsObserver.onRoleChanged).toHaveBeenLastCalledWith('solo');
    expect(b.fake.text()).toBe('mine');
    expect(b.fake.YjsManager.resetForRelineage).not.toHaveBeenCalled();
  });

  it('a joiner that typed before the answer stays solo and keeps its typing', async () => {
    const platform = createFakePlatform();

    await startTab(platform, { recordId: 'A', seed: 'leader text' });
    const b = makeTab(platform, { recordId: 'B' });
    const started = b.sync.start(CONTEXT);

    b.fake.type('x');
    await started;
    await settle();

    expect(b.sync.role).toBe('solo');
    expect(b.fake.text()).toBe('x');
    expect(b.fake.YjsManager.resetForRelineage).not.toHaveBeenCalled();
    expect(b.fake.Saver.adoptDocumentRecordId).not.toHaveBeenCalled();
  });

  it('a solo tab with no edits rejoins once when a thawed leader speaks', async () => {
    const platform = createFakePlatform();
    const squatter = await squat(platform);
    const b = await startTab(platform, { recordId: 'B', seed: 'stale' });

    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);
    expect(b.sync.role).toBe('solo');
    const resync = vi.spyOn(b.sync, 'resync');

    squatter.release();
    const a = await startTab(platform, { recordId: 'A', seed: 'leader' });

    expect(a.sync.role).toBe('leader');
    a.fake.type(' one');
    a.fake.type(' two');
    await settle();

    expect(resync).toHaveBeenCalledTimes(1);
    expect(b.sync.role).toBe('follower');
    expect(b.fake.text()).toBe('leader one two');
  });

  it('a solo tab with edits ignores a thawed leader', async () => {
    const platform = createFakePlatform();
    const squatter = await squat(platform);
    const b = await startTab(platform, { recordId: 'B' });

    await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);
    b.fake.type('mine');
    const resync = vi.spyOn(b.sync, 'resync');

    squatter.release();
    const a = await startTab(platform, { recordId: 'A' });

    a.fake.type('leader');
    await settle();

    expect(resync).not.toHaveBeenCalled();
    expect(b.sync.role).toBe('solo');
    expect(b.fake.text()).toBe('mine');
  });

  it('a read-only tab follows without posting edits or competing for the lock', async () => {
    const platform = createFakePlatform();
    const locks = vi.spyOn(platform, 'lock');
    const a = await startTab(platform, { recordId: 'A' });
    const b = await startTab(platform, { recordId: 'B', readOnly: true });
    const lock = locks.mock.results[1]?.value;

    if (lock === null || lock === undefined) {
      throw new Error('the read-only tab opened no lock');
    }
    const tryAcquire = vi.spyOn(lock, 'tryAcquire');
    const queue = vi.spyOn(lock, 'queue');

    await settle();
    expect(b.sync.role).toBe('follower');

    a.fake.type('from leader');
    await settle();
    expect(b.fake.text()).toBe('from leader');

    b.fake.type('!');
    await settle();
    expect(a.fake.YjsManager.applyRemoteUpdate).not.toHaveBeenCalled();
    expect(tryAcquire).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();

    a.sync.destroy();
    await settle();
    expect(b.sync.role).toBe('follower');
  });

  it('two tabs started in the same tick end with exactly one leader', async () => {
    const platform = createFakePlatform();
    const a = makeTab(platform, { recordId: 'A' });
    const b = makeTab(platform, { recordId: 'B' });

    await Promise.all([a.sync.start(CONTEXT), b.sync.start(CONTEXT)]);
    await settle();

    expect([a.sync.role, b.sync.role].sort()).toEqual(['follower', 'leader']);
  });

  it('a hello that lands while the lock winner is still entering is answered once it leads', async () => {
    const platform = createFakePlatform();
    const grant: { open: () => void } = { open: () => undefined };
    const gate = new Promise<void>((resolve) => {
      grant.open = resolve;
    });
    // A takes the lock at once, but hears about it only when the gate opens.
    const slowGrant: TabPlatform = {
      ...platform,
      lock: (key) => {
        const lock = platform.lock(key);

        return lock === null ? null : { ...lock, tryAcquire: async () => {
          const acquired = await lock.tryAcquire();

          await gate;

          return acquired;
        } };
      },
    };
    const a = makeTab(slowGrant, { recordId: 'A' });
    const aStarted = a.sync.start(CONTEXT);

    await settle();
    const b = await startTab(platform, { recordId: 'B' });

    await settle();
    expect(a.sync.role).toBe('solo');

    grant.open();
    await aStarted;
    await settle();

    expect(a.sync.role).toBe('leader');
    expect(b.sync.role).toBe('follower');
  });

  it('destroying the leader frees the lock and stops listening', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A' });

    expect(platform.openChannels(KEY)).toBe(1);
    a.sync.destroy();
    expect(platform.holders.size).toBe(0);
    expect(platform.openChannels(KEY)).toBe(0);
    // Destroy itself flushes once; the probe below must not cause another.
    a.fake.YjsManager.flushPendingBlockWrites.mockClear();

    const probe = platform.channel(KEY);

    probe?.post({ kind: 'hello', from: 'probe', stateVector: null });
    await settle();
    expect(a.fake.YjsManager.flushPendingBlockWrites).not.toHaveBeenCalled();

    const seen = listen(platform);

    a.fake.type('after');
    await settle();
    expect(seen).toEqual([]);
  });

  it('with an explicit documentId, a new record id under a follower keeps it in sync', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A' });
    const b = await startTab(platform, { recordId: 'B' });

    await settle();
    expect(b.sync.role).toBe('follower');

    // A render() of data without an id mints a new record id.
    b.fake.Saver.adoptDocumentRecordId('another-record');
    a.fake.type('to b');
    await settle();
    b.fake.type(' and back');
    await settle();

    expect(b.sync.role).toBe('follower');
    expect(b.fake.text()).toBe('to b and back');
    expect(a.fake.text()).toBe('to b and back');
  });

  it('in auto mode, a tab whose document changes under it leaves the session', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'R', config: autoConfig() });
    const b = await startTab(platform, { recordId: 'R', config: autoConfig() });

    await settle();
    expect(b.sync.role).toBe('follower');

    b.fake.Saver.adoptDocumentRecordId('another-document');
    a.fake.type('for A only');
    await settle();

    expect(b.sync.role).toBe('solo');
    expect(b.fake.text()).toBe('');
    expect(b.fake.YjsManager.applyRemoteUpdate).toHaveBeenCalledTimes(1);
  });

  it('applies leader edits that arrive while the joiner is still adopting', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A', seed: 'one' });
    const b = makeTab(platform, { recordId: 'B' });
    const gate: { open: () => void } = { open: () => undefined };

    b.fake.BlockManager.clear.mockImplementationOnce(() => new Promise<void>((resolve) => {
      gate.open = resolve;
    }));
    await b.sync.start(CONTEXT);
    await settle();
    expect(b.sync.role).toBe('joining');

    a.fake.type(' two');
    await settle();
    gate.open();
    await settle();

    expect(b.sync.role).toBe('follower');
    expect(b.fake.text()).toBe('one two');
  });

  it('a tab destroyed while it asks for the lock takes no role', async () => {
    const platform = createFakePlatform();
    const a = makeTab(platform, { recordId: 'A' });
    const started = a.sync.start(CONTEXT);

    a.sync.destroy();
    await started;
    await settle();

    expect(a.sync.role).toBe('solo');
    expect(a.fake.ModificationsObserver.onRoleChanged).not.toHaveBeenCalled();
    expect(platform.holders.size).toBe(0);
  });

  it('destroying a follower that waits in line cancels its wait cleanly', async () => {
    const platform = createFakePlatform();
    const a = await startTab(platform, { recordId: 'A' });
    const b = await startTab(platform, { recordId: 'B' });

    await settle();
    b.sync.destroy();
    a.sync.destroy();
    await settle();

    expect(b.sync.role).toBe('solo');
    expect(platform.holders.size).toBe(0);
  });

  it('is destroyed after Collaboration and ModificationsObserver, before the document dies', () => {
    const names = Object.keys(Modules);
    const at = (name: string): number => names.indexOf(name);

    expect(at('TabSync')).toBeGreaterThan(at('Collaboration'));
    expect(at('TabSync')).toBeGreaterThan(at('ModificationsObserver'));
    expect(at('TabSync')).toBeLessThan(at('YjsManager'));
  });

  describe('fix round 1', () => {
    it('a joiner keeps a follower edit that reaches it before the answer', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A', seed: 'base' });
      const f = await startTab(platform, { recordId: 'F' });

      await settle();
      expect(f.fake.text()).toBe('base');

      // F types right after B's hello leaves, so A answers before it sees 'u'.
      const typeAfterHello: TabPlatform = {
        ...platform,
        channel: (key) => {
          const channel = platform.channel(key);

          return channel === null ? null : {
            ...channel,
            post: (message) => {
              channel.post(message);
              if (message.kind === 'hello') {
                f.fake.type('u');
              }
            },
          };
        },
      };
      const b = makeTab(typeAfterHello, { recordId: 'B' });

      await b.sync.start(CONTEXT);
      await settle();

      expect(a.fake.text()).toBe('baseu');
      expect(b.sync.role).toBe('follower');
      expect(b.fake.text()).toBe('baseu');

      f.fake.type('v');
      await settle();
      expect(b.fake.text()).toBe('baseuv');
    });

    it('a joiner with typing still in its write buffer keeps it and stays solo', async () => {
      const platform = createFakePlatform();

      await startTab(platform, { recordId: 'A', seed: 'leader' });
      const b = makeTab(platform, { recordId: 'B' });
      const started = b.sync.start(CONTEXT);

      b.fake.typeBuffered('x');
      await started;
      await settle();

      expect(b.sync.role).toBe('solo');
      expect(b.fake.text()).toBe('x');
      expect(b.fake.YjsManager.resetForRelineage).not.toHaveBeenCalled();
    });

    it('a held update that fails to apply drops the joiner to solo and frees its place in line', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A', seed: 'one' });
      const b = makeTab(platform, { recordId: 'B' });
      const gate: { open: () => void } = { open: () => undefined };
      const apply = b.fake.YjsManager.applyRemoteUpdate.getMockImplementation();

      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      b.fake.BlockManager.clear.mockImplementationOnce(() => new Promise<void>((resolve) => {
        gate.open = resolve;
      }));
      b.fake.YjsManager.applyRemoteUpdate.mockImplementation((update: Uint8Array, origin: unknown) => {
        if (b.fake.YjsManager.applyRemoteUpdate.mock.calls.length > 1) {
          throw new Error('bad update');
        }
        apply?.(update, origin);
      });
      await b.sync.start(CONTEXT);
      await settle();
      a.fake.type(' two');
      await settle();
      gate.open();
      await settle();

      expect(b.sync.role).toBe('solo');
      a.sync.destroy();
      await settle();
      expect(platform.holders.size).toBe(0);
    });

    it('a read-only leader hands the lock to an editable follower', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A' });
      const b = await startTab(platform, { recordId: 'B' });

      await settle();
      a.fake.ModificationsObserver.hasUnsavedChanges = true;
      a.fake.ReadOnly.isEnabled = true;
      a.sync.toggleReadOnly(true);
      await settle();

      expect(a.sync.role).toBe('follower');
      expect(b.sync.role).toBe('leader');
      // Its unsaved edit is its own; the observer keeps it.
      expect(a.fake.ModificationsObserver.onRoleChanged).toHaveBeenLastCalledWith('follower', { keepPendingSave: true });

      a.fake.ReadOnly.isEnabled = false;
      a.sync.toggleReadOnly(false);
      b.sync.destroy();
      await settle();
      expect(a.sync.role).toBe('leader');
    });

    it('a read-only leader with nothing unsaved keeps no edit', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A' });

      await startTab(platform, { recordId: 'B' });
      await settle();
      a.fake.ReadOnly.isEnabled = true;
      a.sync.toggleReadOnly(true);
      await settle();

      expect(a.fake.ModificationsObserver.onRoleChanged).toHaveBeenLastCalledWith('follower');
    });

    it('a read-only follower that becomes editable queues to lead', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A' });
      const b = await startTab(platform, { recordId: 'B', readOnly: true });

      await settle();
      b.fake.ReadOnly.isEnabled = false;
      b.sync.toggleReadOnly(false);
      a.sync.destroy();
      await settle();

      expect(b.sync.role).toBe('leader');
    });

    it('a solo tab that becomes editable tries to lead', async () => {
      const platform = createFakePlatform();
      const squatter = await squat(platform);
      const b = await startTab(platform, { recordId: 'B', readOnly: true });

      await vi.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);
      expect(b.sync.role).toBe('solo');

      squatter.release();
      b.fake.ReadOnly.isEnabled = false;
      b.sync.toggleReadOnly(false);
      await settle();

      expect(b.sync.role).toBe('leader');
    });

    it('in auto mode, a follower promoted after its document changed leaves instead of leading', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'R', config: autoConfig() });
      const b = await startTab(platform, { recordId: 'R', config: autoConfig() });

      await settle();
      b.fake.Saver.adoptDocumentRecordId('another-document');
      a.sync.destroy();
      await settle();

      expect(b.sync.role).toBe('solo');
      expect(platform.holders.size).toBe(0);
    });

    it('destroy during adopt leaves the observer off and the document alone', async () => {
      const platform = createFakePlatform();

      await startTab(platform, { recordId: 'A', seed: 'leader' });
      const b = makeTab(platform, { recordId: 'B' });
      const gate: { open: () => void } = { open: () => undefined };

      b.fake.BlockManager.clear.mockImplementationOnce(() => new Promise<void>((resolve) => {
        gate.open = resolve;
      }));
      await b.sync.start(CONTEXT);
      await settle();
      b.sync.destroy();
      gate.open();
      await settle();

      expect(b.fake.ModificationsObserver.disable).toHaveBeenCalledTimes(1);
      expect(b.fake.ModificationsObserver.enable).not.toHaveBeenCalled();
      expect(b.fake.YjsManager.resetForRelineage).not.toHaveBeenCalled();
    });

    it('leaving tab sync labels incoming changes as remote again', async () => {
      const platform = createFakePlatform();
      const a = await startTab(platform, { recordId: 'A' });

      a.sync.destroy();

      expect(a.fake.BlockManager.setRemoteOriginLabel).toHaveBeenLastCalledWith('remote');
    });
  });
});
