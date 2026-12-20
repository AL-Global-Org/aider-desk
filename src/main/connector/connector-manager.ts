import { Server as HttpServer } from 'http';

import { ModelsData, QuestionData, TokensInfoData } from '@common/types';
import { Server, Socket } from 'socket.io';

import logger from '@/logger';
import {
  isAddFileMessage,
  isAskQuestionMessage,
  isDropFileMessage,
  isInitMessage,
  isPromptFinishedMessage,
  isResponseMessage,
  isSetModelsMessage,
  isTokensInfoMessage,
  isUpdateAutocompletionMessage,
  isUpdateContextFilesMessage,
  isUpdateRepoMapMessage,
  isUseCommandOutputMessage,
  LogMessage,
  Message,
  isAddMessageMessage,
  SubscribeEventsMessageSchema,
  isUnsubscribeEventsMessage,
  isWriteToTerminalMessage,
  isReadonlySubscribeEventsMessage,
  isReadonlyUnsubscribeEventsMessage,
} from '@/messages';
import { Connector } from '@/connector/connector';
import { ProjectManager } from '@/project';
import { EventManager } from '@/events';
import { EventsHandler } from '@/events-handler';
import { Store } from '@/store';
import { createCorsOriginValidator } from '@/server/cors';
import { timingSafeEqualString, verifyBasicAuth } from '@/server/auth';
import { READONLY_MODE } from '@/constants';
import { CONNECTOR_TOKEN } from '@/connector/connector-auth';

type SubscriptionAck = (accepted: boolean) => void;

enum SocketClientRole {
  Connector = 'connector',
  Client = 'client',
  Readonly = 'readonly',
}

export const READONLY_EVENT_TYPES = [
  'task-created',
  'task-updated',
  'task-started',
  'task-completed',
  'task-cancelled',
  'task-deleted',
  'user-message',
  'response-chunk',
  'response-completed',
  'tool',
  'tool-input-chunk',
  'log',
  'command-output',
  'clear-task',
  'message-removed',
  'extension-ui-refresh',
  'extensions-updated',
] as const;

const readonlyEventTypes = new Set<string>(READONLY_EVENT_TYPES);

export class ConnectorManager {
  private io: Server | null = null;
  private httpServer: HttpServer | null = null;
  private connectors: Connector[] = [];

  constructor(
    httpServer: HttpServer,
    private readonly projectManager: ProjectManager,
    private readonly eventManager: EventManager,
    private readonly store: Store,
    private readonly eventsHandler: EventsHandler,
    private readonly isServerEnabled: () => boolean = () => process.env.AIDER_DESK_HEADLESS === 'true' || this.store.getSettings().server.enabled,
  ) {
    this.init(httpServer);
  }

  private get isReadonlyMode(): boolean {
    return READONLY_MODE || this.store.getSettings().server.readonly === true;
  }

  public init(httpServer: HttpServer): void {
    this.httpServer = httpServer;
    this.io = new Server(httpServer, {
      cors: {
        origin: createCorsOriginValidator(this.store),
        methods: ['GET', 'POST'],
      },
      // ws only applies the outbound threshold when server context takeover is disabled.
      perMessageDeflate: { threshold: 1024, serverNoContextTakeover: true },
      pingTimeout: 600_000, // 10 minutes
      maxHttpBufferSize: 1e8, // Increase payload size to 100 MB
    });

    this.io.use((socket, next) => {
      const connectorToken = socket.handshake.auth?.connectorToken;
      if (typeof connectorToken === 'string' && timingSafeEqualString(connectorToken, CONNECTOR_TOKEN)) {
        socket.data.clientRole = SocketClientRole.Connector;
        next();
        return;
      }

      if (!this.isServerEnabled()) {
        next(new Error('Server is not started'));
        return;
      }

      const authHeader = socket.handshake.headers?.authorization;
      const authResult = verifyBasicAuth(typeof authHeader === 'string' ? authHeader : undefined, this.store);
      if (!authResult.authorized) {
        next(new Error('Unauthorized Socket.IO client'));
        return;
      }

      if (this.isReadonlyMode) {
        if (socket.handshake.auth?.readonly === true) {
          socket.data.clientRole = SocketClientRole.Readonly;
          next();
          return;
        }
        next(new Error('Unauthorized Socket.IO client'));
        return;
      }

      socket.data.clientRole = socket.handshake.auth?.readonly === true ? SocketClientRole.Readonly : SocketClientRole.Client;
      next();
    });

    // Log when Socket.IO server is ready to accept connections
    // The 'connection' event fires after the namespace handshake is complete
    this.io.engine.on('connection_error', (err) => {
      logger.warn('Socket.IO engine connection error', { error: err.message });
    });

    this.io.on('connection', (socket) => {
      logger.info('Socket.IO client connected', {
        socketId: socket.id,
        handshake: {
          time: socket.handshake.time,
          address: socket.handshake.address,
        },
        origin: socket.handshake.headers.origin,
        transport: socket.handshake.query.transport,
        pid: socket.handshake.query.pid,
      });

      socket.conn.on('upgrade', (transport) => {
        logger.info('Socket.IO transport upgraded', { socketId: socket.id, transport: transport.name });
      });

      socket.on('message', (message, ack) => this.processMessage(socket, message, typeof ack === 'function' ? ack : undefined));
      socket.on('log', (message) => {
        if (socket.data.clientRole !== SocketClientRole.Connector) {
          logger.warn('Forcing socket disconnect: log event from non-connector client', {
            socketId: socket.id,
            address: socket.handshake?.address,
            clientRole: socket.data.clientRole,
          });
          socket.disconnect(true);
          return;
        }
        this.processLogMessage(socket, message);
      });

      socket.on('disconnect', (reason) => {
        const connector = this.findConnectorBySocket(socket);
        logger.info('Socket.IO client disconnected', {
          baseDir: connector?.baseDir,
          reason,
          socketId: socket.id,
          transport: socket.conn?.transport?.name,
        });
        this.eventManager.unsubscribe(socket);
        if (connector) {
          this.removeConnector(socket);
        }
      });
    });

    logger.info('Socket.IO server initialized');
  }

  public async close() {
    logger.info('Closing Socket.IO server');
    this.httpServer?.closeIdleConnections();
    this.connectors.forEach((connector) => connector.socket.disconnect());
    if (!this.io) {
      return;
    }
    this.io.disconnectSockets(true);

    const closeTimeoutMs = 2000;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<boolean>((resolve) => {
      timeoutId = setTimeout(() => resolve(false), closeTimeoutMs);
    });
    try {
      const closedInTime = await Promise.race([this.io.close().then(() => true), timedOut]);
      if (!closedInTime) {
        logger.warn('Socket.IO server did not close within timeout; forcing connection close', { closeTimeoutMs });
        this.httpServer?.closeAllConnections();
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  public disconnectNonConnectorClients(): void {
    this.io?.sockets?.sockets?.forEach((socket) => {
      if (socket.data.clientRole !== SocketClientRole.Connector) {
        socket.disconnect(true);
      }
    });
  }

  private processMessage = (socket: Socket, message: Message, ack?: SubscriptionAck) => {
    try {
      const clientRole = socket.data.clientRole as SocketClientRole | undefined;

      if (clientRole !== SocketClientRole.Connector) {
        if (!this.isServerEnabled()) {
          logger.warn('Forcing socket disconnect: message from non-connector client while server is stopped', {
            socketId: socket.id,
            address: socket.handshake?.address,
            clientRole,
          });
          socket.disconnect(true);
          return;
        }

        if (clientRole === SocketClientRole.Readonly || this.isReadonlyMode) {
          if (clientRole !== SocketClientRole.Readonly) {
            logger.warn('Forcing socket disconnect: non-readonly client active in readonly mode', {
              socketId: socket.id,
              address: socket.handshake?.address,
              clientRole,
            });
            socket.disconnect(true);
            return;
          }
          this.processReadonlyMessage(socket, message);
          return;
        }

        if (clientRole === SocketClientRole.Client) {
          this.processClientMessage(socket, message, ack);
          return;
        }

        logger.warn('Forcing socket disconnect: unknown client role', {
          socketId: socket.id,
          address: socket.handshake?.address,
        });
        socket.disconnect(true);
        return;
      }

      logger.debug('Message:', {
        message: JSON.stringify(message).slice(0, 1000),
      });

      this.processConnectorMessage(socket, message);
    } catch (error) {
      logger.error('Socket.IO message parsing error:', { error });
    }
  };

  private processReadonlyMessage = (socket: Socket, message: Message) => {
    if (isReadonlySubscribeEventsMessage(message)) {
      const project = this.projectManager.getOpenProject(message.projectDir);
      const validEventTypes = message.eventTypes.every((eventType) => readonlyEventTypes.has(eventType));
      if (!project || project.baseDir !== message.projectDir || !validEventTypes) {
        logger.warn('Forcing socket disconnect: invalid readonly subscribe message', {
          socketId: socket.id,
          address: socket.handshake?.address,
          projectFound: !!project,
          baseDirMatch: project ? project.baseDir === message.projectDir : undefined,
          invalidEventTypes: validEventTypes ? undefined : message.eventTypes.filter((eventType) => !readonlyEventTypes.has(eventType)),
        });
        socket.disconnect(true);
        return;
      }
      this.eventManager.subscribe(socket, {
        eventTypes: message.eventTypes,
        baseDirs: [message.projectDir],
        readonly: true,
      });
      return;
    }
    if (isReadonlyUnsubscribeEventsMessage(message)) {
      this.eventManager.unsubscribe(socket);
      return;
    }
    logger.warn('Forcing socket disconnect: unsupported message from readonly client', {
      socketId: socket.id,
      address: socket.handshake?.address,
      action: (message as { action?: string })?.action,
    });
    socket.disconnect(true);
  };

  private processClientMessage = (socket: Socket, message: Message, ack?: SubscriptionAck) => {
    if (message.action === 'subscribe-events') {
      const parsed = SubscribeEventsMessageSchema.safeParse(message);
      if (!parsed.success) {
        logger.warn('Invalid event subscription', { socketId: socket.id });
        ack?.(false);
        return;
      }
      const { eventTypes, baseDirs, eventScopes, toolInputDeltas } = parsed.data;
      this.eventManager.subscribe(socket, { eventTypes, baseDirs, eventScopes, toolInputDeltas });
      ack?.(true);
      return;
    }
    if (isUnsubscribeEventsMessage(message)) {
      logger.info('Unsubscribing from events');
      this.eventManager.unsubscribe(socket);
      return;
    }
    if (isWriteToTerminalMessage(message)) {
      this.eventsHandler.writeToTerminal(message.terminalId, message.data);
      return;
    }
    logger.warn('Forcing socket disconnect: unauthorized action from client', {
      socketId: socket.id,
      address: socket.handshake?.address,
      action: (message as { action?: string })?.action,
    });
    socket.disconnect(true);
  };

  private processConnectorMessage = (socket: Socket, message: Message) => {
    if (isInitMessage(message)) {
      logger.info('Initializing connector for base directory:', {
        baseDir: message.baseDir,
        taskId: message.taskId,
        listenTo: message.listenTo,
      });

      // Check if there's an existing connector with the same baseDir and taskId
      // This can happen on reconnection when the old connector wasn't properly cleaned up
      const existingConnector = this.connectors.find((c) => c.baseDir === message.baseDir && c.taskId === message.taskId);
      if (existingConnector) {
        logger.info('Removing existing connector before creating new one', {
          baseDir: message.baseDir,
          taskId: message.taskId,
        });
        this.removeConnector(existingConnector.socket);
      }

      const connector = new Connector(socket, message.baseDir, message.taskId, message.source, message.listenTo, message.inputHistoryFile);
      this.connectors.push(connector);

      const project = this.projectManager.getProject(message.baseDir);
      void project.addConnector(connector);

      message.contextFiles?.forEach((file) => project.getTask(connector.taskId)?.addFiles(file));
      logger.info('Socket.IO registered project for base directory:', {
        baseDir: message.baseDir,
        taskId: message.taskId,
      });
    } else if (isResponseMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      void this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.processResponseMessage(message);
    } else if (isAddFileMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      logger.info('Adding file in project', { baseDir: connector.baseDir });
      const project = this.projectManager.getProject(connector.baseDir);
      if (connector.taskId) {
        project.getTask(connector.taskId)?.addFiles({
          path: message.path,
          readOnly: message.readOnly,
        });
      } else {
        project.forEachTask((task) =>
          task.addFiles({
            path: message.path,
            readOnly: message.readOnly,
          }),
        );
        project.getInternalTask()?.addFiles({
          path: message.path,
          readOnly: message.readOnly,
        });
      }
    } else if (isDropFileMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      logger.info('Dropping file in project', { baseDir: connector.baseDir });
      const project = this.projectManager.getProject(connector.baseDir);
      if (connector.taskId) {
        project.getTask(connector.taskId)?.dropFile(message.path);
      } else {
        project.forEachTask((task) => task.dropFile(message.path));
        project.getInternalTask()?.dropFile(message.path);
      }
    } else if (isUpdateAutocompletionMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }

      logger.debug('Updating autocompletion', { baseDir: connector.baseDir });
      if (connector.taskId) {
        const project = this.projectManager.getProject(connector.baseDir);
        const task = project.getTask(connector.taskId);
        if (task) {
          void task.updateAutocompletionData(message.words);
        }
      } else {
        // Handle the case where taskId is not available, e.g., log an error or apply to all tasks
        logger.warn('Received update-autocompletion message from a connector without a taskId.');
      }
    } else if (isAskQuestionMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      if (!connector.taskId) {
        logger.error('Connector taskId is undefined, cannot ask question', { baseDir: connector.baseDir });
        return;
      }
      const questionData: QuestionData = {
        baseDir: connector.baseDir,
        taskId: connector.taskId,
        text: message.question,
        subject: message.subject,
        defaultAnswer: message.defaultAnswer,
        isGroupQuestion: message.isGroupQuestion,
      };
      void this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.askQuestion(questionData, false);
    } else if (isSetModelsMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      const modelsData: ModelsData = {
        baseDir: connector.baseDir,
        taskId: connector.taskId!,
        ...message,
      };

      this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.updateAiderModels(modelsData);
    } else if (isUpdateContextFilesMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.updateContextFiles(message.files);
    } else if (isUseCommandOutputMessage(message)) {
      logger.info('Use command output', { ...message });

      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      const project = this.projectManager.getProject(connector.baseDir);
      if (message.finished) {
        project.getTask(connector.taskId)?.closeCommandOutput(message.addToContext);
      } else {
        project.getTask(connector.taskId)?.openCommandOutput(message.command);
      }
    } else if (isTokensInfoMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }

      const data: TokensInfoData = {
        baseDir: connector.baseDir,
        taskId: connector.taskId!,
        ...message.info,
      };
      this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.updateTokensInfo(data);
    } else if (isPromptFinishedMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      logger.info('Prompt finished', {
        baseDir: connector.baseDir,
        promptId: message.promptId,
      });
      this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.promptFinished(message.promptId);
    } else if (isUpdateRepoMapMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      logger.debug('Updating repo map', { baseDir: connector.baseDir });
      this.projectManager.getProject(connector.baseDir).getTask(connector.taskId)?.updateRepoMapFromConnector(message.repoMap);
    } else if (isAddMessageMessage(message)) {
      const connector = this.findConnectorBySocket(socket);
      if (!connector) {
        return;
      }
      void this.projectManager
        .getProject(connector.baseDir)
        .getTask(connector.taskId)
        ?.addRoleContextMessage(message.role, message.content, message.usageReport);
    } else {
      logger.warn('Unknown message type: ', message);
    }
  };

  private processLogMessage = (socket: Socket, message: LogMessage) => {
    if (socket.data.clientRole !== SocketClientRole.Connector) {
      logger.warn('Forcing socket disconnect: log message from non-connector client', {
        socketId: socket.id,
        address: socket.handshake?.address,
        clientRole: socket.data.clientRole,
      });
      socket.disconnect(true);
      return;
    }
    logger.debug('Received log message from connector', { message });
    const connector = this.findConnectorBySocket(socket);
    if (!connector) {
      return;
    }

    const project = this.projectManager.getProject(connector.baseDir);
    project.getTask(connector.taskId)?.addLogMessage(message.level, message.message, message.finished, message.promptContext);
  };

  private removeConnector = (socket: Socket) => {
    const connector = this.findConnectorBySocket(socket);
    if (!connector) {
      return;
    }

    const project = this.projectManager.getProject(connector.baseDir);
    project.removeConnector(connector);

    this.connectors = this.connectors.filter((c) => c !== connector);
  };

  private findConnectorBySocket = (socket: Socket): Connector | undefined => {
    const connector = this.connectors.find((c) => c.socket === socket);
    if (!connector) {
      logger.warn('Connector not found');
    }
    return connector;
  };
}
