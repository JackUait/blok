// @vitest-environment node
import { createServer, type Server } from 'node:net';

import { describe, expect, it } from 'vitest';

import { collabDirectory, findFreePort, isBuildStale, mintFailureMessage, parseDevArgs, playgroundSeedFor, resolveBackendMode, syncServiceArgs, vitePort } from '../../../scripts/dev.mjs';

describe('parseDevArgs', () => {
  it('takes --no-server off the list Vite receives', () => {
    const parsed = parseDevArgs(['--no-server']);

    expect(parsed.noServer).toBe(true);
    expect(parsed.viteArgs).not.toContain('--no-server');
  });

  it('leaves the backend on when the flag is absent', () => {
    expect(parseDevArgs([]).noServer).toBe(false);
  });

  it('forwards every other argument to Vite', () => {
    expect(parseDevArgs(['--port', '3000', '--host']).viteArgs).toEqual(
      expect.arrayContaining(['--port', '3000', '--host'])
    );
  });

  it('keeps --no-open, which the plain `vite --no-open` script used to pass', () => {
    expect(parseDevArgs([]).viteArgs).toContain('--no-open');
  });
});

describe('vitePort', () => {
  it('defaults to the port the Vite config declares', () => {
    expect(vitePort(['--no-open'])).toBe(3303);
  });

  it('reads a separated --port', () => {
    expect(vitePort(['--port', '3000'])).toBe(3000);
  });

  // The origin collaboration is pinned to is built from this, so missing the
  // equals form would leave the socket refused with nothing in the log.
  it('reads an --port=value', () => {
    expect(vitePort(['--port=3000'])).toBe(3000);
  });
});

describe('resolveBackendMode', () => {
  it('runs the backend when it is wanted and .NET is there', () => {
    expect(resolveBackendMode({ noServer: false, hasDotnet: true })).toEqual({
      enabled: true,
      reason: 'on',
    });
  });

  it('skips the backend when --no-server was passed', () => {
    expect(resolveBackendMode({ noServer: true, hasDotnet: true })).toEqual({
      enabled: false,
      reason: 'requested-off',
    });
  });

  it('degrades to frontend-only instead of failing when .NET is missing', () => {
    expect(resolveBackendMode({ noServer: false, hasDotnet: false })).toEqual({
      enabled: false,
      reason: 'no-dotnet',
    });
  });

  it('reports the explicit flag, not the missing toolchain, when both apply', () => {
    expect(resolveBackendMode({ noServer: true, hasDotnet: false }).reason).toBe('requested-off');
  });
});

describe('isBuildStale', () => {
  it('builds when nothing has been built yet', () => {
    expect(isBuildStale({ binaryMtimeMs: null, newestSourceMtimeMs: 1000 })).toBe(true);
  });

  it('rebuilds when a source file is newer than the binary', () => {
    expect(isBuildStale({ binaryMtimeMs: 1000, newestSourceMtimeMs: 2000 })).toBe(true);
  });

  // A no-change `dotnet build` still costs ~40s here, so an up-to-date binary
  // has to short-circuit or every `yarn serve` pays for it.
  it('reuses the binary when no source has moved', () => {
    expect(isBuildStale({ binaryMtimeMs: 2000, newestSourceMtimeMs: 1000 })).toBe(false);
  });

  it('reuses the binary when the newest source is exactly as old', () => {
    expect(isBuildStale({ binaryMtimeMs: 1000, newestSourceMtimeMs: 1000 })).toBe(false);
  });
});

describe('playgroundSeedFor', () => {
  const showcase = { blocks: [{ id: 's', type: 'paragraph', data: { text: 'showcase' } }] };
  const pages = {
    'getting-started': { title: 'Getting started', icon: '🚀', blocks: [{ id: 'g', type: 'paragraph', data: { text: 'guide' } }] },
    'no-icon': { title: 'Plain', blocks: [] },
  };
  const seedFor = playgroundSeedFor({ showcase, pages });

  it('seeds the root document with the showcase and the default root title', () => {
    expect(seedFor('playground')).toEqual({ ...showcase, title: 'Blok' });
  });

  // Each page is its own room; a page the user just made must open empty.
  it('seeds a new page empty', () => {
    expect(seedFor('playground--page--AChzQBnLop')).toEqual({ blocks: [] });
  });

  // playground-pages.json stores a bare emoji; the server drops a bare string as malformed.
  it('seeds a demo page with its own blocks, title and emoji icon', () => {
    expect(seedFor('playground--page--getting-started')).toEqual({
      blocks: pages['getting-started'].blocks,
      title: 'Getting started',
      icon: { type: 'emoji', value: '🚀' },
    });
  });

  it('seeds a demo page without an icon with no icon key', () => {
    expect(seedFor('playground--page--no-icon')).toEqual({ blocks: [], title: 'Plain' });
  });
});

describe('syncServiceArgs', () => {
  const args = syncServiceArgs({
    listen: '127.0.0.1:4000',
    origins: ['http://localhost:3303', 'http://127.0.0.1:3303'],
    collabDir: '/repo/.dev/collab',
    docEndpoint: 'http://127.0.0.1:4500/docs',
    storageDir: '/repo/.dev/uploads',
  });
  const valueOf = (flag: string): string | undefined => {
    const index = args.indexOf(flag);

    return index === -1 ? undefined : args[index + 1];
  };

  // History names its authors from ticket users; --auth none journals no actor.
  it('runs the service in ticket mode', () => {
    expect(valueOf('--auth')).toBe('ticket');
  });

  // Ticket mode turns on 60 requests a minute; one playground session uses more.
  it('turns the ticket-mode rate limit off', () => {
    expect(valueOf('--rate-limit')).toBe('0');
  });

  it('keeps the operation journal history is read from', () => {
    expect(args).toContain('--collab-journal');
    expect(args).toContain('--collab');
  });

  // The secret goes by BLOK_SECRET so it never shows in a process list.
  it('never puts a secret on the command line', () => {
    expect(args).not.toContain('--secret');
  });

  it('keeps the listen address, origins, rooms, store and uploads', () => {
    expect(valueOf('--listen')).toBe('127.0.0.1:4000');
    expect(valueOf('--allow-origin')).toBe('http://localhost:3303,http://127.0.0.1:3303');
    expect(valueOf('--collab-dir')).toBe('/repo/.dev/collab');
    expect(valueOf('--doc-endpoint')).toBe('http://127.0.0.1:4500/docs');
    expect(valueOf('--storage-dir')).toBe('/repo/.dev/uploads');
  });
});

describe('mintFailureMessage', () => {
  // What an older Node throws when dev-ticket.mjs imports a .ts file.
  it('names the Node requirement when Node cannot load .ts', () => {
    const error = Object.assign(new TypeError('Unknown file extension ".ts" for /repo/packages/server/src/ticket.ts'), { code: 'ERR_UNKNOWN_FILE_EXTENSION' });

    expect(mintFailureMessage(error)).toContain('Node 22.18+');
    expect(mintFailureMessage(error)).toContain('Unknown file extension');
  });

  it('prints the real error, and no Node advice, for any other failure', () => {
    const error = Object.assign(new Error('listen EACCES: permission denied 127.0.0.1:4700'), { code: 'EACCES' });
    const message = mintFailureMessage(error);

    expect(message).toContain('listen EACCES: permission denied 127.0.0.1:4700');
    expect(message).not.toContain('Node');
  });
});

describe('findFreePort', () => {
  const occupy = (port: number, host: string): Promise<Server> => new Promise((resolveListen, reject) => {
    const server = createServer();

    server.once('error', reject);
    server.listen(port, host, () => resolveListen(server));
  });
  const close = (server: Server): Promise<void> => new Promise((resolveClose) => {
    server.close(() => resolveClose());
  });
  const freeBase = async (): Promise<number> => {
    const probe = await occupy(0, '127.0.0.1');
    const address = probe.address();

    await close(probe);

    return typeof address === 'object' && address !== null ? address.port : 0;
  };

  it('returns the first port when nothing holds it', async () => {
    const base = await freeBase();

    expect(await findFreePort(base)).toBe(base);
  });

  it('moves past a port another server holds', async () => {
    const base = await freeBase();
    const held = await occupy(base, '127.0.0.1');

    try {
      expect(await findFreePort(base)).toBe(base + 1);
    } finally {
      await close(held);
    }
  });

  // Vite's `localhost` lands on ::1 on macOS, where a 127.0.0.1-only probe
  // would call the port free.
  it('moves past a port held only on IPv6 loopback', async () => {
    const base = await freeBase();
    const held = await occupy(base, '::1').catch(() => null);

    if (held === null) {
      return;
    }

    try {
      expect(await findFreePort(base)).toBe(base + 1);
    } finally {
      await close(held);
    }
  });
});

describe('collabDirectory', () => {
  it('keeps the usual folder for the default sync port', () => {
    expect(collabDirectory('/r/.dev', 4000)).toBe('/r/.dev/collab');
  });

  // Each run wipes its folder, so a second `yarn serve` must not share it.
  it('gives a sync service on another port its own folder', () => {
    expect(collabDirectory('/r/.dev', 4001)).toBe('/r/.dev/collab-4001');
  });
});
