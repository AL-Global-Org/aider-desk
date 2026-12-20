import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Server as HttpServer } from 'http';
import type { Socket } from 'socket.io';
import type { ConnectorManager } from '@/connector/connector-manager';
import type { Store } from '@/store';
import type { ProjectManager } from '@/project';
import type { EventManager } from '@/events';
import type { EventsHandler } from '@/events-handler';

const createServer = vi.fn();
const CLOSE_TIMEOUT_MS = 2000;
const TEST_CONNECTOR_TOKEN = 'a'.repeat(64);

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

type AuthMiddleware = (socket: MockSocket, next: (err?: Error) => void) => void;
type ConnectionListener = (socket: MockSocket) => void;

type MockSocket = {
  id: string;
  data: Record<string, unknown>;
  handshake: {
    auth: Record<string, unknown>;
    headers: Record<string, string | undefined>;
    query: Record<string, unknown>;
    time: string;
    address: string;
  };
  conn: {
    on: ReturnType<typeof vi.fn>;
    transport?: { name: string };
  };
  handlers: Record<string, (...args: unknown[]) => void>;
  on: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
};

const createMockSocket = (options?: {
  id?: string;
  auth?: Record<string, unknown>;
  headers?: Record<string, string | undefined>;
  clientRole?: string;
}): MockSocket => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const socket: MockSocket = {
    id: options?.id ?? 'socket-1',
    data: options?.clientRole ? { clientRole: options.clientRole } : {},
    handshake: {
      auth: options?.auth ?? {},
      headers: options?.headers ?? {},
      query: {},
      time: new Date().toISOString(),
      address: '127.0.0.1',
    },
    conn: {
      on: vi.fn(),
      transport: { name: 'websocket' },
    },
    handlers,
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      handlers[event] = cb;
    }),
    disconnect: vi.fn(),
  };
  return socket;
};

const basicHeader = (username: string, password: string): string => `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;

const createDeferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let closeDeferred!: { promise: Promise<void>; resolve: () => void };
let disconnectSockets: ReturnType<typeof vi.fn>;
let closeIdleConnections: ReturnType<typeof vi.fn>;
let closeAllConnections: ReturnType<typeof vi.fn>;
let httpServer: HttpServer;
let ConnectorManagerClass: typeof ConnectorManager;
let manager: ConnectorManager;
let authMiddleware: AuthMiddleware;
let connectionListener: ConnectionListener;
let connectedSockets: Map<string, MockSocket>;
let serverSettings: {
  enabled: boolean;
  readonly: boolean;
  basicAuth: {
    enabled: boolean;
    username: string;
    password: string;
  };
};
let storeMock: Store;
let projectManagerMock: {
  getOpenProject: ReturnType<typeof vi.fn>;
  getProject: ReturnType<typeof vi.fn>;
};
let eventManagerMock: {
  subscribe: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
};
let eventsHandlerMock: {
  writeToTerminal: ReturnType<typeof vi.fn>;
};
let addConnectorMock: ReturnType<typeof vi.fn>;
let addLogMessageMock: ReturnType<typeof vi.fn>;
let originalHeadlessEnv: string | undefined;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.clearAllMocks();

  originalHeadlessEnv = process.env.AIDER_DESK_HEADLESS;
  delete process.env.AIDER_DESK_HEADLESS;

  serverSettings = {
    enabled: false,
    readonly: false,
    basicAuth: {
      enabled: false,
      username: '',
      password: '',
    },
  };

  storeMock = {
    getSettings: () => ({ server: serverSettings }),
  } as unknown as Store;

  addConnectorMock = vi.fn();
  addLogMessageMock = vi.fn();
  const projectStub = {
    baseDir: '/projects/demo',
    addConnector: addConnectorMock,
    removeConnector: vi.fn(),
    getTask: vi.fn(() => ({
      addFiles: vi.fn(),
      addLogMessage: addLogMessageMock,
    })),
  };

  projectManagerMock = {
    getOpenProject: vi.fn((dir: string) => (dir === '/projects/demo' ? projectStub : undefined)),
    getProject: vi.fn(() => projectStub),
  };

  eventManagerMock = {
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };

  eventsHandlerMock = {
    writeToTerminal: vi.fn(),
  };

  closeDeferred = createDeferred();
  disconnectSockets = vi.fn();
  closeIdleConnections = vi.fn();
  closeAllConnections = vi.fn();
  httpServer = { closeIdleConnections, closeAllConnections } as unknown as HttpServer;
  connectedSockets = new Map();

  const ioMock = {
    use: vi.fn((mw: AuthMiddleware) => {
      authMiddleware = mw;
    }),
    engine: {
      on: vi.fn(),
    },
    on: vi.fn((event: string, listener: ConnectionListener) => {
      if (event === 'connection') {
        connectionListener = listener;
      }
    }),
    sockets: {
      sockets: connectedSockets,
    },
    close: vi.fn().mockReturnValue(closeDeferred.promise),
    disconnectSockets,
  };

  vi.doMock('socket.io', () => ({
    Server: class {
      constructor(server: HttpServer, options: unknown) {
        createServer(server, options);
        return ioMock;
      }
    },
  }));
  vi.doMock('@/logger', () => ({ default: logger }));
  vi.doMock('@/connector/connector', () => ({
    Connector: class {
      constructor(
        public socket: Socket,
        public baseDir: string,
        public taskId?: string,
      ) {}
    },
  }));
  vi.doMock('@/project', () => ({ ProjectManager: class {} }));
  vi.doMock('@/events', () => ({ EventManager: class {} }));
  vi.doMock('@/events-handler', () => ({ EventsHandler: class {} }));
  vi.doMock('@/server/cors', () => ({ createCorsOriginValidator: vi.fn() }));
  vi.doMock('@/constants', () => ({
    READONLY_MODE: false,
    AUTH_USERNAME: undefined,
    AUTH_PASSWORD: undefined,
  }));
  vi.doMock('@/connector/connector-auth', () => ({ CONNECTOR_TOKEN: TEST_CONNECTOR_TOKEN }));

  ({ ConnectorManager: ConnectorManagerClass } = await import('@/connector/connector-manager'));
  manager = new ConnectorManagerClass(
    httpServer,
    projectManagerMock as unknown as ProjectManager,
    eventManagerMock as unknown as EventManager,
    storeMock,
    eventsHandlerMock as unknown as EventsHandler,
  );
});

afterEach(() => {
  if (originalHeadlessEnv === undefined) {
    delete process.env.AIDER_DESK_HEADLESS;
  } else {
    process.env.AIDER_DESK_HEADLESS = originalHeadlessEnv;
  }
  vi.useRealTimers();
});

const runHandshake = (socket: MockSocket): Error | undefined => {
  let error: Error | undefined;
  authMiddleware(socket, (err?: Error) => {
    error = err;
  });
  return error;
};

it('enables WebSocket compression with an effective threshold for small streaming events', () => {
  expect(createServer).toHaveBeenCalledWith(
    httpServer,
    expect.objectContaining({
      perMessageDeflate: { threshold: 1024, serverNoContextTakeover: true },
    }),
  );
});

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

describe('ConnectorManager handshake auth', () => {
  it('allows connector with valid CONNECTOR_TOKEN even when server is disabled, readonly, and Basic Auth is enabled', () => {
    serverSettings.enabled = false;
    serverSettings.readonly = true;
    serverSettings.basicAuth = { enabled: true, username: 'admin', password: 'secret' };

    const socket = createMockSocket({ auth: { connectorToken: TEST_CONNECTOR_TOKEN } });
    expect(runHandshake(socket)).toBeUndefined();
    expect(socket.data.clientRole).toBe('connector');
  });

  it('rejects non-connector clients and invalid connector tokens when server is disabled', () => {
    serverSettings.enabled = false;

    const browserSocket = createMockSocket();
    expect(runHandshake(browserSocket)?.message).toBe('Server is not started');

    const readonlySocket = createMockSocket({ auth: { readonly: true } });
    expect(runHandshake(readonlySocket)?.message).toBe('Server is not started');

    const badConnectorSocket = createMockSocket({ auth: { connectorToken: 'b'.repeat(64) } });
    expect(runHandshake(badConnectorSocket)?.message).toBe('Server is not started');
  });

  it('allows non-connector clients in headless mode even when server.enabled is false', () => {
    process.env.AIDER_DESK_HEADLESS = 'true';
    serverSettings.enabled = false;

    const socket = createMockSocket();
    expect(runHandshake(socket)).toBeUndefined();
    expect(socket.data.clientRole).toBe('client');
  });

  it('enforces Basic Auth for standard and readonly clients', () => {
    serverSettings.enabled = true;
    serverSettings.basicAuth = { enabled: true, username: 'admin', password: 'p:a:s:s' };

    const unauthClient = createMockSocket();
    expect(runHandshake(unauthClient)?.message).toBe('Unauthorized Socket.IO client');

    const wrongPassClient = createMockSocket({
      headers: { authorization: basicHeader('admin', 'wrong') },
    });
    expect(runHandshake(wrongPassClient)?.message).toBe('Unauthorized Socket.IO client');

    const validClient = createMockSocket({
      headers: { authorization: basicHeader('admin', 'p:a:s:s') },
    });
    expect(runHandshake(validClient)).toBeUndefined();
    expect(validClient.data.clientRole).toBe('client');

    // Toggle readonly mode at runtime on the same ConnectorManager instance
    serverSettings.readonly = true;

    const unauthReadonly = createMockSocket({ auth: { readonly: true } });
    expect(runHandshake(unauthReadonly)?.message).toBe('Unauthorized Socket.IO client');

    const authNonReadonly = createMockSocket({
      headers: { authorization: basicHeader('admin', 'p:a:s:s') },
    });
    expect(runHandshake(authNonReadonly)?.message).toBe('Unauthorized Socket.IO client');

    const authReadonly = createMockSocket({
      auth: { readonly: true },
      headers: { authorization: basicHeader('admin', 'p:a:s:s') },
    });
    expect(runHandshake(authReadonly)).toBeUndefined();
    expect(authReadonly.data.clientRole).toBe('readonly');
  });
});

describe('ConnectorManager role-based message enforcement', () => {
  it('allows authenticated client to subscribe, unsubscribe, and write-to-terminal, but blocks connector actions and log', () => {
    serverSettings.enabled = true;
    const socket = createMockSocket();
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);

    socket.handlers.message({ action: 'subscribe-events', eventTypes: ['log'] });
    expect(eventManagerMock.subscribe).toHaveBeenCalledWith(socket, { eventTypes: ['log'], baseDirs: undefined });

    socket.handlers.message({ action: 'write-to-terminal', terminalId: 'term-1', data: 'ls\n' });
    expect(eventsHandlerMock.writeToTerminal).toHaveBeenCalledWith('term-1', 'ls\n');

    socket.handlers.message({ action: 'unsubscribe-events' });
    expect(eventManagerMock.unsubscribe).toHaveBeenCalledWith(socket);

    // Connector-only action must disconnect client even in standard mode
    socket.handlers.message({ action: 'init', baseDir: '/projects/demo', taskId: 'task-1' });
    expect(addConnectorMock).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledWith(true);

    // Log event must disconnect non-connector client in standard mode
    socket.disconnect.mockClear();
    socket.handlers.log({ level: 'info', message: 'spoofed' });
    expect(addLogMessageMock).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('acknowledges scoped subscriptions only after applying them', () => {
    serverSettings.enabled = true;
    const socket = createMockSocket();
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);
    const ack = vi.fn();
    const eventScopes = { log: { tasks: [{ baseDir: '/project', taskId: 'task-1' }] } };
    socket.handlers.message({ action: 'subscribe-events', eventTypes: ['log'], eventScopes, toolInputDeltas: true }, ack);
    expect(eventManagerMock.subscribe).toHaveBeenCalledWith(socket, { eventTypes: ['log'], eventScopes, toolInputDeltas: true });
    expect(eventManagerMock.subscribe).toHaveBeenCalledBefore(ack);
    expect(ack).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each([
    { eventTypes: 'log' },
    { baseDirs: [null] },
    { eventScopes: { log: { baseDirs: [7] } } },
    { eventScopes: { log: { tasks: [null] } } },
    { eventScopes: { log: { taskDirs: [{ baseDir: '/project' }] } } },
  ])('rejects invalid subscriptions without replacing the active filters: %j', (invalid) => {
    serverSettings.enabled = true;
    const socket = createMockSocket();
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);
    const ack = vi.fn();
    socket.handlers.message({ action: 'subscribe-events', ...invalid }, ack);
    expect(eventManagerMock.subscribe).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('disconnects pre-existing client socket if server is stopped or readonly mode is enabled at runtime', () => {
    serverSettings.enabled = true;
    const socket = createMockSocket();
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);

    serverSettings.readonly = true;
    socket.handlers.message({ action: 'write-to-terminal', terminalId: 'term-1', data: 'id\n' });
    expect(eventsHandlerMock.writeToTerminal).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledWith(true);

    socket.disconnect.mockClear();
    serverSettings.readonly = false;
    serverSettings.enabled = false;
    socket.handlers.message({ action: 'subscribe-events', eventTypes: ['log'] });
    expect(eventManagerMock.subscribe).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('allows connector role to send init and log in all modes including when server is disabled', () => {
    serverSettings.enabled = false;
    serverSettings.readonly = true;

    const socket = createMockSocket({ auth: { connectorToken: TEST_CONNECTOR_TOKEN } });
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);

    socket.handlers.message({ action: 'init', baseDir: '/projects/demo', taskId: 'task-1' });
    expect(addConnectorMock).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).not.toHaveBeenCalled();

    socket.handlers.log({ level: 'info', message: 'hello' });
    expect(addLogMessageMock).toHaveBeenCalledWith('info', 'hello', undefined, undefined);
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('restricts readonly role to allowlisted readonly events only', () => {
    serverSettings.enabled = true;
    serverSettings.readonly = true;

    const socket = createMockSocket({ auth: { readonly: true } });
    expect(runHandshake(socket)).toBeUndefined();
    connectionListener(socket);

    socket.handlers.message({
      action: 'readonly-subscribe-events',
      projectDir: '/projects/demo',
      eventTypes: ['task-updated', 'log'],
    });
    expect(eventManagerMock.subscribe).toHaveBeenCalledWith(socket, {
      eventTypes: ['task-updated', 'log'],
      baseDirs: ['/projects/demo'],
      readonly: true,
    });

    socket.handlers.message({ action: 'write-to-terminal', terminalId: 'term-1', data: 'whoami\n' });
    expect(eventsHandlerMock.writeToTerminal).not.toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});

describe('ConnectorManager.disconnectNonConnectorClients', () => {
  it('disconnects client and readonly sockets while preserving connector sockets', () => {
    const connectorSocket = createMockSocket({ id: 's-conn', clientRole: 'connector' });
    const clientSocket = createMockSocket({ id: 's-client', clientRole: 'client' });
    const readonlySocket = createMockSocket({ id: 's-ro', clientRole: 'readonly' });

    connectedSockets.set(connectorSocket.id, connectorSocket);
    connectedSockets.set(clientSocket.id, clientSocket);
    connectedSockets.set(readonlySocket.id, readonlySocket);

    manager.disconnectNonConnectorClients();

    expect(connectorSocket.disconnect).not.toHaveBeenCalled();
    expect(clientSocket.disconnect).toHaveBeenCalledWith(true);
    expect(readonlySocket.disconnect).toHaveBeenCalledWith(true);
  });
});
