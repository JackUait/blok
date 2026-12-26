// The slice of the `ws` server the browser tests use. @types/ws is not installed.
declare module 'ws' {
  export interface ServerSocket {
    send(data: Uint8Array): void;
    terminate(): void;
    close(code: number, reason: string): void;
    on(event: 'message', listener: (data: Uint8Array) => void): this;
    on(event: 'close', listener: () => void): this;
  }

  export class WebSocketServer {
    constructor(options: {
      host: string;
      port: number;
      handleProtocols: (protocols: Set<string>) => string | false;
    });
    readonly clients: Set<ServerSocket>;
    address(): { port: number } | string | null;
    on(event: 'connection', listener: (socket: ServerSocket) => void): this;
    once(event: 'listening', listener: () => void): this;
    once(event: 'error', listener: (error: Error) => void): this;
    close(done: () => void): void;
  }
}
