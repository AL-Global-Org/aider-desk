import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as createClient, Socket as ClientSocket } from 'socket.io-client';

import { ServerController } from '@/server/server-controller';
import { ConnectorManager } from '@/connector/connector-manager';
import { Store } from '@/store';
import { ProjectManager } from '@/project';
import { EventsHandler } from '@/events-handler';
import { PythonDependenciesInstaller } from '@/python-dependencies-installer';
import { EventManager } from '@/events';

vi.mock('@/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('@/app', () => ({
  isDev: () => true,
  isElectron: () => true,
  getElectronApp: () => ({
    getPath: () => '/tmp',
    setPath: vi.fn(),
  }),
}));

const createStoreMock = (overrides?: {
  enabled?: boolean;
  host?: string;
  readonly?: boolean;
  basicAuth?: { enabled: boolean; username: string; password: string };
}) => {
  const settings = {
    server: {
      enabled: overrides?.enabled ?? false,
      host: overrides?.host ?? '0.0.0.0',
      readonly: overrides?.readonly ?? false,
      basicAuth: overrides?.basicAuth ?? { enabled: false, username: '', password: '' },
      cors: { enabled: false, origins: [] as string[] },
    },
  };
  return {
    settings,
    store: {
      getSettings: () => settings,
    } as unknown as Store,
  };
};

const createMinimalDeps = () => {
  const projectManager = {
    getProjects: () => [],
    getProject: vi.fn(),
  } as unknown as ProjectManager;
  const eventsHandler = {} as unknown as EventsHandler;
  const pythonInstaller = {} as unknown as PythonDependenciesInstaller;
  const eventManager = {
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    subscribeReadonly: vi.fn(),
    unsubscribeReadonly: vi.fn(),
  } as unknown as EventManager;
  return { projectManager, eventsHandler, pythonInstaller, eventManager };
};

const connectSocket = (url: string): Promise<ClientSocket> =>
  new Promise((resolve, reject) => {
    const client = createClient(url, {
      reconnection: false,
      transports: ['polling', 'websocket'],
    });
    client.once('connect', () => resolve(client));
    client.once('connect_error', (err) => {
      client.disconnect();
      reject(err);
    });
  });

describe('ServerController live rebinding', () => {
  const openServers: HttpServer[] = [];
  const openClients: ClientSocket[] = [];
  const openConnectors: ConnectorManager[] = [];

  afterEach(async () => {
    delete process.env.AIDER_DESK_HEADLESS;
    for (const client of openClients.splice(0)) {
      client.disconnect();
    }
    for (const cm of openConnectors.splice(0)) {
      await cm.close();
    }
    for (const server of openServers.splice(0)) {
      if (server.listening) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      }
    }
  });

  it('binds to 127.0.0.1 while stopped, rebinds on startServer, keeps Express + Socket.IO working, and rebinds back on stopServer', async () => {
    const { store } = createStoreMock({ enabled: false, host: '0.0.0.0' });
    const { projectManager, eventsHandler, pythonInstaller, eventManager } = createMinimalDeps();
    const httpServer = createServer();
    openServers.push(httpServer);

    const controller = new ServerController(httpServer, projectManager, eventsHandler, store, pythonInstaller, 0);
    const connectorManager = new ConnectorManager(httpServer, projectManager, eventManager, store, eventsHandler, () => controller.isEnabled());
    openConnectors.push(connectorManager);
    controller.setOnServerStopped(() => connectorManager.disconnectNonConnectorClients());

    await controller.listen();
    expect(controller.getBindHost()).toBe('127.0.0.1');
    const port = (httpServer.address() as AddressInfo).port;

    const healthStopped = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthStopped.status).toBe(200);

    let enabledDuringCallback: boolean | undefined;
    const started = await controller.startServer('0.0.0.0', async () => {
      enabledDuringCallback = controller.isEnabled();
    });

    expect(started).toBe(true);
    expect(enabledDuringCallback).toBe(false);
    expect(controller.isEnabled()).toBe(true);
    expect(controller.getBindHost()).toBe('0.0.0.0');
    expect((httpServer.address() as AddressInfo).address).toBe('0.0.0.0');

    const healthStarted = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthStarted.status).toBe(200);

    const client = await connectSocket(`http://127.0.0.1:${port}`);
    openClients.push(client);
    expect(client.connected).toBe(true);

    const disconnectedPromise = new Promise<void>((resolve) => {
      client.once('disconnect', () => resolve());
    });

    const stopped = await controller.stopServer();
    expect(stopped).toBe(true);
    expect(controller.isEnabled()).toBe(false);
    expect(controller.getBindHost()).toBe('127.0.0.1');
    expect((httpServer.address() as AddressInfo).address).toBe('127.0.0.1');

    await disconnectedPromise;

    const healthAfterStop = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthAfterStop.status).toBe(200);
  });

  it('rolls back to 127.0.0.1 and keeps server stopped when startServer fails to bind an invalid host', async () => {
    const { store } = createStoreMock({ enabled: false, host: '0.0.0.0' });
    const { projectManager, eventsHandler, pythonInstaller } = createMinimalDeps();
    const httpServer = createServer();
    openServers.push(httpServer);

    const controller = new ServerController(httpServer, projectManager, eventsHandler, store, pythonInstaller, 0);
    await controller.listen();
    const port = (httpServer.address() as AddressInfo).port;
    expect(controller.getBindHost()).toBe('127.0.0.1');

    const onBeforeEnable = vi.fn().mockResolvedValue(undefined);
    const started = await controller.startServer('203.0.113.1', onBeforeEnable);

    expect(started).toBe(false);
    expect(onBeforeEnable).not.toHaveBeenCalled();
    expect(controller.isEnabled()).toBe(false);
    expect(controller.getBindHost()).toBe('127.0.0.1');

    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthRes.status).toBe(200);
  });
});
