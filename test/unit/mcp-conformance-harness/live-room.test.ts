// @vitest-environment node
import { once } from 'node:events';
import { connect, createServer, Socket, type Server } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';

import { FrameProxy } from '../mcp-conformance/live-room';

/** A close with code 1000, as a client sends it: masked, with a zero key. */
const CLIENT_CLOSE = Buffer.from([0x88, 0x82, 0, 0, 0, 0, 0x03, 0xe8]);
const HOST_CLOSE = Buffer.from([0x88, 0x02, 0x03, 0xe8]);

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

const listen = async (server: Server): Promise<number> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('the host has no port');
  }

  return address.port;
};

/** Upgrades each socket, and hands it over with what it sent after that. */
const startHost = async (onFrame: (socket: Socket) => void): Promise<{ port: number; sockets: Socket[] }> => {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on('error', () => undefined);
    socket.once('data', () => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\n\r\n');
      socket.once('data', () => onFrame(socket));
    });
  });
  const port = await listen(server);

  cleanups.push(() => {
    sockets.forEach((socket) => socket.destroy());
    server.close();
  });

  return { port, sockets };
};

const joinThrough = async (hostPort: number): Promise<{ proxy: FrameProxy; client: Socket }> => {
  const proxy = new FrameProxy({ host: '127.0.0.1', port: hostPort });
  const port = await proxy.start();

  cleanups.push(() => proxy.close());
  const client = connect(port, '127.0.0.1');

  client.on('error', () => undefined);
  cleanups.push(() => {
    client.destroy();
  });
  client.write('GET /sync/doc HTTP/1.1\r\nUpgrade: websocket\r\n\r\n');
  await once(client, 'data');

  return { proxy, client };
};

it('logs the answer of the host to a close when the client is already gone', async () => {
  const gone = { yet: false };
  const host = await startHost((socket) => {
    const answer = setInterval(() => {
      if (gone.yet) {
        clearInterval(answer);
        socket.end(HOST_CLOSE);
      }
    }, 10);

    cleanups.push(() => clearInterval(answer));
  });
  const { proxy, client } = await joinThrough(host.port);

  client.end(CLIENT_CLOSE);
  await vi.waitFor(() => expect(proxy.connections[0].client.destroyed).toBe(true));
  gone.yet = true;

  await vi.waitFor(() => expect(proxy.log).toEqual([
    { conn: 0, dir: 'out', close: 1000 },
    { conn: 0, dir: 'in', close: 1000 },
  ]));
});

it('drops the host side at once when the client goes without a close', async () => {
  const host = await startHost(() => undefined);
  const { client } = await joinThrough(host.port);

  client.destroy();

  await vi.waitFor(() => expect(host.sockets[0].destroyed).toBe(true));
});

it('sends small frames on at once, in both directions', async () => {
  const setNoDelay = vi.spyOn(Socket.prototype, 'setNoDelay');
  const host = await startHost(() => undefined);
  const { proxy } = await joinThrough(host.port);
  const { client, upstream } = proxy.connections[0];
  const atOnce = setNoDelay.mock.contexts.filter((_, call) => setNoDelay.mock.calls[call][0] !== false);

  expect(atOnce).toContain(client);
  expect(atOnce).toContain(upstream);
});
