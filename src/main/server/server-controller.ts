import { Server } from 'http';
import path from 'path';

import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';

import {
  AgentApi,
  CommandsApi,
  ContextApi,
  McpApi,
  ProjectApi,
  PromptApi,
  ProvidersApi,
  SettingsApi,
  SystemApi,
  TodoApi,
  UsageApi,
  MemoryApi,
  VoiceApi,
  TerminalApi,
  ExtensionsApi,
  SkillsApi,
  ReadonlyApi,
} from '@/server/rest-api';
import { MCP_OAUTH_CALLBACK_PATH, READONLY_MODE, SERVER_PORT } from '@/constants';
import logger from '@/logger';
import { ProjectManager } from '@/project';
import { EventsHandler } from '@/events-handler';
import { Store } from '@/store';
import { isDev, isElectron } from '@/app';
import { PythonDependenciesInstaller } from '@/python-dependencies-installer';
import { createApiCompressionMiddleware } from '@/server/api-compression';
import { verifyBasicAuth } from '@/server/auth';
import { createCorsOriginValidator } from '@/server/cors';
import { LOOPBACK_HOST, resolveServerHost, setActiveServerHost } from '@/server/host';
import { serveRendererAssets } from '@/server/renderer-assets';
import { requestTimeoutMiddleware } from '@/server/request-timeout';

export class ServerController {
  private readonly app = express();
  private isStarted = false;
  private readonlyReady = !READONLY_MODE;
  private onServerStopped?: () => void;
  private currentBindHost?: string;
  private boundPort?: number;

  private get isReadonlyMode(): boolean {
    return READONLY_MODE || this.store.getSettings().server.readonly === true;
  }

  public isEnabled(): boolean {
    return process.env.AIDER_DESK_HEADLESS === 'true' || this.isStarted;
  }

  public getBindHost(): string | undefined {
    return this.currentBindHost;
  }

  public setOnServerStopped(callback: () => void): void {
    this.onServerStopped = callback;
  }

  constructor(
    private readonly server: Server,
    private readonly projectManager: ProjectManager,
    private readonly eventsHandler: EventsHandler,
    private readonly store: Store,
    private readonly pythonInstaller: PythonDependenciesInstaller,
    private readonly port: number = SERVER_PORT,
  ) {
    this.init();
  }

  private serverGuardMiddleware(req: Request, res: Response, next: NextFunction): void {
    // Always allow health check and OAuth callback regardless of server.enabled setting
    if (req.path === '/api/health' || req.path === MCP_OAUTH_CALLBACK_PATH) {
      next();
      return;
    }
    // In headless mode, always allow requests regardless of server.enabled setting
    if (this.isEnabled()) {
      next();
    } else {
      res.status(503).json({
        error: 'Server is not started. Enable the server in your AiderDesk -> Settings -> Server.',
      });
    }
  }

  private basicAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (req.path === MCP_OAUTH_CALLBACK_PATH) {
      next();
      return;
    }

    const authResult = verifyBasicAuth(req.headers.authorization, this.store);
    if (!authResult.authorized) {
      if (authResult.reason === 'missing') {
        res.setHeader('WWW-Authenticate', 'Basic realm="AiderDesk"');
        res.status(401).send('Authentication required');
      } else {
        res.status(401).send('Invalid credentials');
      }
      return;
    }

    next();
  }

  private setupApiRoutes(): void {
    this.app.use('/api', createApiCompressionMiddleware());

    const readonlyRouter = express.Router();
    new ReadonlyApi(this.projectManager, this.eventsHandler, this.store, () => this.readonlyReady).registerRoutes(readonlyRouter);
    this.app.use('/api/readonly', readonlyRouter);

    this.app.use('/api', (req, res, next) => {
      if (req.path === '/health' || req.path === '/mcp/oauth/callback' || req.path.startsWith('/readonly')) {
        next();
        return;
      }
      if (this.isReadonlyMode) {
        res.status(403).json({
          error: 'This action is unavailable in readonly mode.',
          code: 'READ_ONLY_MODE',
        });
        return;
      }
      next();
    });

    // Create API router
    const apiRouter = express.Router();

    // Register all API modules
    new ContextApi(this.projectManager, this.eventsHandler).registerRoutes(apiRouter);
    new PromptApi(this.eventsHandler).registerRoutes(apiRouter);
    new SettingsApi(this.eventsHandler).registerRoutes(apiRouter);
    new ProjectApi(this.eventsHandler).registerRoutes(apiRouter);
    new CommandsApi(this.eventsHandler).registerRoutes(apiRouter);
    new UsageApi(this.eventsHandler).registerRoutes(apiRouter);
    new SystemApi(this.eventsHandler, this.pythonInstaller).registerRoutes(apiRouter);
    new TodoApi(this.eventsHandler).registerRoutes(apiRouter);
    new McpApi(this.eventsHandler).registerRoutes(apiRouter);
    new ProvidersApi(this.eventsHandler).registerRoutes(apiRouter);
    new AgentApi(this.eventsHandler).registerRoutes(apiRouter);
    new MemoryApi(this.eventsHandler).registerRoutes(apiRouter);
    new VoiceApi(this.eventsHandler).registerRoutes(apiRouter);
    new TerminalApi(this.eventsHandler).registerRoutes(apiRouter);
    new ExtensionsApi(this.eventsHandler, this.projectManager).registerRoutes(apiRouter);
    new SkillsApi(this.eventsHandler).registerRoutes(apiRouter);

    // Mount the API router globally under /api
    this.app.use('/api', apiRouter);
  }

  private setupCors(): void {
    this.app.use(cors({ origin: createCorsOriginValidator(this.store) }));
  }

  private init() {
    this.app.use(express.json({ limit: '50mb' }));
    this.setupCors();

    // Add server guard middleware as the first middleware
    this.app.use(this.serverGuardMiddleware.bind(this));

    // Set timeout for all requests
    this.app.use(requestTimeoutMiddleware);

    // Add Basic Auth
    this.app.use(this.basicAuthMiddleware.bind(this));

    this.setupApiRoutes();

    // Serve static renderer files in production (for browser access)
    if (!isElectron() || !isDev()) {
      logger.info(`Serving static renderer files on port ${SERVER_PORT}...`, {
        dirname: __dirname,
      });
      const rendererDir = process.env.AIDER_DESK_RENDERER_DIR
        ? path.isAbsolute(process.env.AIDER_DESK_RENDERER_DIR)
          ? process.env.AIDER_DESK_RENDERER_DIR
          : path.join(__dirname, process.env.AIDER_DESK_RENDERER_DIR)
        : path.join(__dirname, '../renderer');

      this.app.use(serveRendererAssets(rendererDir));
      // Handle SPA routing: serve index.html for non-API routes
      this.app.get('*', (req, res) => {
        if (this.isReadonlyMode && req.path !== '/') {
          res.redirect('/#/readonly');
          return;
        }
        res.sendFile(path.join(rendererDir, 'index.html'));
      });
    }

    logger.debug(`REST API routes registered on port ${SERVER_PORT}`);
    this.server.on('request', this.app);

    this.isStarted = this.store.getSettings().server.enabled;
  }

  private listenOnHost(host: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const onError = (err: Error) => {
        this.server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        this.server.off('error', onError);
        const address = this.server.address();
        if (address && typeof address === 'object') {
          this.boundPort = address.port;
        }
        this.currentBindHost = host;
        setActiveServerHost(host);
        resolve();
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(this.boundPort ?? this.port, host);
    });
  }

  private closeListener(): Promise<void> {
    if (!this.server.listening) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      this.server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
      this.server.closeAllConnections();
    });
  }

  private async rebind(targetHost: string): Promise<boolean> {
    if (this.server.listening && this.currentBindHost === targetHost) {
      return true;
    }

    const previousHost = this.currentBindHost;
    try {
      await this.closeListener();
      await this.listenOnHost(targetHost);
      logger.info(`AiderDesk server listening on http://${targetHost}:${this.boundPort ?? this.port}`);
      return true;
    } catch (error) {
      logger.error(`Failed to bind server to ${targetHost}:${this.boundPort ?? this.port}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      if (previousHost && previousHost !== targetHost && !this.server.listening) {
        try {
          await this.listenOnHost(previousHost);
          logger.info(`Restored AiderDesk server listener on http://${previousHost}:${this.boundPort ?? this.port}`);
        } catch (rollbackError) {
          logger.error(`Failed to restore server listener on ${previousHost}`, {
            error: rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
          });
        }
      }
      return false;
    }
  }

  async listen(): Promise<void> {
    const initialHost = this.isEnabled() ? resolveServerHost(this.store.getSettings().server?.host) : LOOPBACK_HOST;
    const bound = await this.rebind(initialHost);
    if (!bound && initialHost !== LOOPBACK_HOST) {
      this.isStarted = false;
      await this.rebind(LOOPBACK_HOST);
    }
  }

  setReadonlyReady(): void {
    this.readonlyReady = true;
  }

  async close() {
    this.server.off('request', this.app);
  }

  async startServer(host?: string, onBeforeEnable?: () => Promise<void>): Promise<boolean> {
    if (this.isStarted) {
      logger.info('Server already started');
      return false;
    }

    const targetHost = resolveServerHost(host ?? this.store.getSettings().server?.host);
    const bound = await this.rebind(targetHost);
    if (!bound) {
      return false;
    }

    if (onBeforeEnable) {
      await onBeforeEnable();
    }

    this.isStarted = true;
    logger.info('Starting server...');
    return true;
  }

  async stopServer(): Promise<boolean> {
    if (!this.isStarted) {
      logger.info('Server already stopped');
      return false;
    }

    this.isStarted = false;
    this.onServerStopped?.();
    if (process.env.AIDER_DESK_HEADLESS !== 'true') {
      await this.rebind(LOOPBACK_HOST);
    }
    logger.info('Server stopped');
    return true;
  }
}
