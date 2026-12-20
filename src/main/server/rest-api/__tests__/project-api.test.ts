import { createServer, Server } from 'http';
import { AddressInfo } from 'net';

import { TaskWaitStatus } from '@common/types';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ProjectApi } from '@/server/rest-api/project-api';
import { requestTimeoutMiddleware } from '@/server/request-timeout';
import { EventsHandler } from '@/events-handler';

describe('ProjectApi - commit-changes endpoint', () => {
  describe('CommitChangesSchema validation', () => {
    const CommitChangesSchema = z
      .object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        message: z.string(),
        amend: z.boolean(),
        skipGitHooks: z.boolean().optional(),
      })
      .refine((data) => data.amend || data.message.trim().length > 0, {
        message: 'Commit message is required',
        path: ['message'],
      });

    it('should reject regular commit (amend: false) with empty message', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: '',
        amend: false,
      };

      const result = CommitChangesSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('message');
        expect(result.error.issues[0].message).toBe('Commit message is required');
      }
    });

    it('should reject regular commit (amend: false) with whitespace-only message', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: '   ',
        amend: false,
      };

      const result = CommitChangesSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('message');
        expect(result.error.issues[0].message).toBe('Commit message is required');
      }
    });

    it('should validate regular commit (amend: false) with non-empty message', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: 'feat: add new feature',
        amend: false,
      };

      const result = CommitChangesSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should validate amend commit (amend: true) with empty message', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: '',
        amend: true,
      };

      const result = CommitChangesSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should validate amend commit (amend: true) with whitespace-only message', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: '   ',
        amend: true,
      };

      const result = CommitChangesSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should validate amend commit (amend: true) with non-empty message', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: 'fix: update existing commit',
        amend: true,
      };

      const result = CommitChangesSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should validate commit with skipGitHooks', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        message: 'feat: add new feature',
        amend: false,
        skipGitHooks: true,
      };

      const result = CommitChangesSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });
  });
});

describe('ProjectApi - remove-message endpoint', () => {
  beforeEach(() => {
    // Setup block can be added here if needed for future tests
  });

  describe('RemoveMessageSchema validation', () => {
    it('should validate valid request data', () => {
      const RemoveMessageSchema = z.object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        messageId: z.string().min(1, 'Message id is required'),
      });

      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        messageId: 'msg-456',
      };

      const result = RemoveMessageSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject data with missing projectDir', () => {
      const RemoveMessageSchema = z.object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        messageId: z.string().min(1, 'Message id is required'),
      });

      const invalidData = {
        taskId: 'task-123',
        messageId: 'msg-456',
      };

      const result = RemoveMessageSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('projectDir');
      }
    });

    it('should reject data with missing taskId', () => {
      const RemoveMessageSchema = z.object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        messageId: z.string().min(1, 'Message id is required'),
      });

      const invalidData = {
        projectDir: '/test/project',
        messageId: 'msg-456',
      };

      const result = RemoveMessageSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('taskId');
      }
    });

    it('should reject data with missing messageId', () => {
      const RemoveMessageSchema = z.object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        messageId: z.string().min(1, 'Message id is required'),
      });

      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
      };

      const result = RemoveMessageSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('messageId');
      }
    });

    it('should reject data with empty projectDir', () => {
      const RemoveMessageSchema = z.object({
        projectDir: z.string().min(1, 'Project directory is required'),
        taskId: z.string().min(1, 'Task id is required'),
        messageId: z.string().min(1, 'Message id is required'),
      });

      const invalidData = {
        projectDir: '',
        taskId: 'task-123',
        messageId: 'msg-456',
      };

      const result = RemoveMessageSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('Project directory is required');
      }
    });
  });
});

describe('ProjectApi - run-code-change-requests endpoint', () => {
  const ChangeRequestItemSchema = z.object({
    filename: z.string().min(1, 'Filename is required'),
    lineNumber: z.number().int().min(1, 'Line number is required'),
    userComment: z.string().min(1, 'User comment is required'),
  });

  const RunCodeChangeRequestsSchema = z.object({
    projectDir: z.string().min(1, 'Project directory is required'),
    taskId: z.string().min(1, 'Task id is required'),
    requests: z.array(ChangeRequestItemSchema).min(1, 'At least one request is required'),
    createNewTask: z.boolean().optional(),
  });

  describe('RunCodeChangeRequestsSchema validation', () => {
    it('should validate valid request data', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 42, userComment: 'Fix the bug here' }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should validate valid request data with multiple requests', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [
          { filename: 'src/utils/example.ts', lineNumber: 42, userComment: 'Fix the bug here' },
          { filename: 'src/utils/other.ts', lineNumber: 10, userComment: 'Add error handling' },
        ],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject data with missing projectDir', () => {
      const invalidData = {
        taskId: 'task-123',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 42, userComment: 'Fix the bug here' }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('projectDir');
      }
    });

    it('should reject data with missing taskId', () => {
      const invalidData = {
        projectDir: '/test/project',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 42, userComment: 'Fix the bug here' }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('taskId');
      }
    });

    it('should reject data with empty requests array', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toContain('requests');
      }
    });

    it('should reject request item with missing filename', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [{ lineNumber: 42, userComment: 'Fix the bug here' }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toEqual(expect.arrayContaining(['requests', 0, 'filename']));
      }
    });

    it('should reject request item with missing userComment', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 42 }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toEqual(expect.arrayContaining(['requests', 0, 'userComment']));
      }
    });

    it('should reject request item with invalid lineNumber', () => {
      const invalidData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 0, userComment: 'Fix the bug here' }],
      };

      const result = RunCodeChangeRequestsSchema.safeParse(invalidData);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toEqual(expect.arrayContaining(['requests', 0, 'lineNumber']));
      }
    });

    it('should accept request with createNewTask boolean at top level', () => {
      const validData = {
        projectDir: '/test/project',
        taskId: 'task-123',
        requests: [{ filename: 'src/utils/example.ts', lineNumber: 42, userComment: 'Fix the bug here' }],
        createNewTask: true,
      };

      const result = RunCodeChangeRequestsSchema.safeParse(validData);
      expect(result.success).toBe(true);
    });
  });
});

describe('ProjectApi - clone endpoint', () => {
  describe('CloneProjectSchema validation', () => {
    const CloneProjectSchema = z.object({
      repositoryUrl: z.string().min(1, 'Repository URL is required'),
      targetDir: z.string().optional(),
    });

    it('should validate request without target directory', () => {
      const result = CloneProjectSchema.safeParse({ repositoryUrl: 'https://github.com/owner/repo.git' });
      expect(result.success).toBe(true);
    });

    it('should validate request with blank target directory', () => {
      const result = CloneProjectSchema.safeParse({ repositoryUrl: 'https://github.com/owner/repo.git', targetDir: '   ' });
      expect(result.success).toBe(true);
    });

    it('should reject request with missing repository URL', () => {
      const result = CloneProjectSchema.safeParse({});
      expect(result.success).toBe(false);
    });
  });
});

describe('ProjectApi - wait for task endpoint', () => {
  let server: Server;
  let baseUrl: string;
  const eventsHandler = {
    waitForTaskStatus: vi.fn<EventsHandler['waitForTaskStatus']>(),
  };

  const postWait = (body: object, signal?: AbortSignal) =>
    fetch(`${baseUrl}/api/project/tasks/wait`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

  beforeEach(async () => {
    vi.resetAllMocks();
    const app = express();
    app.use(express.json());
    app.use(requestTimeoutMiddleware);
    const router = express.Router();
    new ProjectApi(eventsHandler as unknown as EventsHandler).registerRoutes(router);
    app.use('/api', router);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  it('defaults timeoutSeconds to 50 and returns wait result payload', async () => {
    const waitResult = {
      status: TaskWaitStatus.Finished,
      taskId: 'task-1',
      taskName: 'My Task',
      projectDir: '/test/project',
      agentProfileId: 'coder',
      taskState: 'READY_FOR_REVIEW',
      timestamp: '2026-01-01T00:00:00.000Z',
      lastMessage: 'Done',
      lastMessageIndex: 1,
      lastMessageTruncated: false,
      changedFilesCount: 2,
    };
    eventsHandler.waitForTaskStatus.mockResolvedValueOnce(waitResult);

    const response = await postWait({ projectDir: '/test/project', taskId: 'task-1' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(waitResult);
    expect(eventsHandler.waitForTaskStatus).toHaveBeenCalledWith('/test/project', 'task-1', 50_000, expect.any(AbortSignal));
  });

  it('passes custom timeoutSeconds in milliseconds', async () => {
    eventsHandler.waitForTaskStatus.mockResolvedValueOnce({
      status: TaskWaitStatus.StillRunning,
      taskId: 'task-1',
      projectDir: '/test/project',
      timestamp: '2026-01-01T00:00:00.000Z',
    });

    const response = await postWait({ projectDir: '/test/project', taskId: 'task-1', timeoutSeconds: 15 });

    expect(response.status).toBe(200);
    expect(eventsHandler.waitForTaskStatus).toHaveBeenCalledWith('/test/project', 'task-1', 15_000, expect.any(AbortSignal));
  });

  it('rejects negative or non-integer timeoutSeconds with 400', async () => {
    expect((await postWait({ projectDir: '/test/project', taskId: 'task-1', timeoutSeconds: -1 })).status).toBe(400);
    expect((await postWait({ projectDir: '/test/project', taskId: 'task-1', timeoutSeconds: 1.5 })).status).toBe(400);
    expect(eventsHandler.waitForTaskStatus).not.toHaveBeenCalled();
  });

  it('aborts the wait signal when the client disconnects', async () => {
    let capturedSignal: AbortSignal | undefined;
    let startedResolve = () => {};
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });

    eventsHandler.waitForTaskStatus.mockImplementationOnce(async (_dir, _id, _timeout, signal) => {
      capturedSignal = signal;
      startedResolve();
      await new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return {
        status: TaskWaitStatus.StillRunning,
        taskId: 'task-1',
        projectDir: '/test/project',
        timestamp: '2026-01-01T00:00:00.000Z',
      };
    });

    const clientController = new AbortController();
    const requestPromise = postWait({ projectDir: '/test/project', taskId: 'task-1', timeoutSeconds: 0 }, clientController.signal).catch(() => undefined);
    await started;
    expect(capturedSignal?.aborted).toBe(false);

    clientController.abort();
    await requestPromise;

    await vi.waitFor(() => {
      expect(capturedSignal?.aborted).toBe(true);
    });
  });
});
