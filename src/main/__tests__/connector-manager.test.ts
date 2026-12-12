import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server as HttpServer } from 'http';
import type { ConnectorManager } from '@/connector/connector-manager';

const CLOSE_TIMEOUT_MS = 2000;

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

let closeDeferred!: { promise: Promise<void>; resolve: () => void };
let disconnectSockets: ReturnType<typeof vi.fn>;
let closeIdleConnections: ReturnType<typeof vi.fn>;
let closeAllConnections: ReturnType<typeof vi.fn>;
let httpServer: HttpServer;
let ConnectorManagerClass: typeof ConnectorManager;
let manager: ConnectorManager;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.clearAllMocks();

  closeDeferred = createDeferred();
  disconnectSockets = vi.fn();
  closeIdleConnections = vi.fn();
  closeAllConnections = vi.fn();
  httpServer = { closeIdleConnections, closeAllConnections } as unknown as HttpServer;

  const ioMock = {
    use: vi.fn(),
    engine: {
      on: vi.fn(),
    },
    on: vi.fn(),
    close: vi.fn().mockReturnValue(closeDeferred.promise),
    disconnectSockets,
  };

  vi.doMock('socket.io', () => ({
    Server: class {
      constructor() {
        return ioMock;
      }
    },
  }));
  vi.doMock('@/logger', () => ({ default: logger }));
  vi.doMock('@/connector/connector', () => ({ Connector: class {} }));
  vi.doMock('@/project', () => ({ ProjectManager: class {} }));
  vi.doMock('@/events', () => ({ EventManager: class {} }));
  vi.doMock('@/events-handler', () => ({ EventsHandler: class {} }));
  vi.doMock('@/server/cors', () => ({ createCorsOriginValidator: vi.fn() }));
  vi.doMock('@/constants', () => ({ READONLY_MODE: false }));
  vi.doMock('@/connector/connector-auth', () => ({ CONNECTOR_TOKEN: 'token' }));

  ({ ConnectorManager: ConnectorManagerClass } = await import('@/connector/connector-manager'));
  manager = new ConnectorManagerClass(httpServer, {} as never, {} as never, {} as never, {} as never);
});

afterEach(() => {
  vi.useRealTimers();
});

const createDeferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('ConnectorManager.close', () => {
  it('closes idle connections immediately, then waits for io.close when it resolves in time', async () => {
    const closePromise = manager.close();
    await vi.advanceTimersByTimeAsync(CLOSE_TIMEOUT_MS - 1);
    closeDeferred.resolve();
    await closePromise;

    expect(closeIdleConnections).toHaveBeenCalled();
    expect(disconnectSockets).toHaveBeenCalledWith(true);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(closeAllConnections).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves and forces connection close when io.close hangs', async () => {
    const closePromise = manager.close();
    await vi.advanceTimersByTimeAsync(CLOSE_TIMEOUT_MS);

    await closePromise;

    expect(closeIdleConnections).toHaveBeenCalled();
    expect(disconnectSockets).toHaveBeenCalledWith(true);
    expect(logger.warn).toHaveBeenCalledWith('Socket.IO server did not close within timeout; forcing connection close', {
      closeTimeoutMs: CLOSE_TIMEOUT_MS,
    });
    expect(closeAllConnections).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
