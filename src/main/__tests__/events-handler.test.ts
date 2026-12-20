import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_TASK_STATE_DEFINITIONS } from '@common/task-states';
import { DefaultTaskState, QuestionData, TaskWaitStatus } from '@common/types';

import { EventsHandler } from '../events-handler';

import type { AgentProfileManager } from '@/agent';
import type { Store } from '@/store';
import type { ModelManager } from '@/models';
import type { TelemetryManager } from '@/telemetry';
import type { ProjectData } from '@common/types';
import type { ProjectManager } from '@/project';
import type { ExtensionManager } from '@/extensions';

describe('EventsHandler', () => {
  it('uses the default agent profile when the active project profile is scoped to another project', async () => {
    const activeProject = {
      baseDir: '/previous-project',
      active: true,
      settings: {
        agentProfileId: 'previous-project-profile',
      },
    } as unknown as ProjectData;
    const store = {
      getOpenProjects: vi.fn(() => [activeProject]),
      setOpenProjects: vi.fn(),
    } as unknown as Store;
    const modelManager = {
      getProviderModels: vi.fn().mockResolvedValue({ models: [] }),
    } as unknown as ModelManager;
    const telemetryManager = {
      captureProjectOpened: vi.fn(),
      captureFirstProjectAdded: vi.fn(),
    } as unknown as TelemetryManager;
    const agentProfileManager = {
      getDefaultAgentProfileId: vi.fn(() => 'default-profile'),
      getProfile: vi.fn(() => ({ id: 'previous-project-profile', projectDir: '/previous-project' })),
    } as unknown as AgentProfileManager;
    const eventsHandler = new EventsHandler(
      {} as never,
      store,
      {} as never,
      {} as never,
      {} as never,
      modelManager,
      telemetryManager,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      agentProfileManager,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await eventsHandler.addOpenProject('/new-project');

    expect(store.setOpenProjects).toHaveBeenCalledWith([
      { ...activeProject, active: false },
      expect.objectContaining({
        baseDir: '/new-project',
        active: true,
        settings: expect.objectContaining({ agentProfileId: 'default-profile' }),
      }),
    ]);
  });
});

describe('EventsHandler task-state metadata', () => {
  it.each([undefined, '/known', '/missing'])('resolves scope %s without creating projects', (scope) => {
    const project = { baseDir: '/known' };
    const getOpenProject = vi.fn((dir: string) => (dir === project.baseDir ? project : undefined));
    const getProject = vi.fn();
    const definitions = [{ id: 'custom', name: 'Custom', color: '#abc', priority: 25 }];
    const getTaskStateDefinitions = vi.fn(() => definitions);
    const handler = new EventsHandler(
      { getOpenProject, getProject } as unknown as ProjectManager,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { getTaskStateDefinitions } as unknown as ExtensionManager,
      {} as never,
      {} as never,
    );

    if (scope === '/missing') {
      expect(() => handler.getTaskStateDefinitions(scope)).toThrow('Project not found');
      expect(getTaskStateDefinitions).not.toHaveBeenCalled();
    } else {
      expect(handler.getTaskStateDefinitions(scope)).toEqual([
        ...BUILT_IN_TASK_STATE_DEFINITIONS.slice(0, 2),
        ...definitions,
        ...BUILT_IN_TASK_STATE_DEFINITIONS.slice(2),
      ]);
      expect(getTaskStateDefinitions).toHaveBeenCalledExactlyOnceWith(scope === undefined ? undefined : project);
    }
    if (scope === undefined) {
      expect(getOpenProject).not.toHaveBeenCalled();
    } else {
      expect(getOpenProject).toHaveBeenCalledExactlyOnceWith(scope);
    }
    expect(getProject).not.toHaveBeenCalled();
  });
});

describe('EventsHandler.waitForTaskStatus', () => {
  const createMockTask = (overrides?: {
    name?: string;
    agentProfileId?: string | null;
    state?: string;
    busy?: boolean;
    closed?: boolean;
    question?: QuestionData | null;
    lastRunError?: string | null;
    preview?: { content: string; index: number; truncated: boolean } | null;
    updatedFiles?: unknown[];
  }) => {
    const listeners = new Set<() => void>();
    const state = {
      busy: overrides?.busy ?? false,
      closed: overrides?.closed ?? false,
      question: overrides?.question ?? null,
      lastRunError: overrides?.lastRunError ?? null,
      taskData: {
        name: overrides?.name ?? 'Test Task',
        agentProfileId: overrides?.agentProfileId !== undefined ? overrides.agentProfileId : 'coder',
        state: overrides?.state ?? DefaultTaskState.ReadyForReview,
      },
    };

    const task = {
      task: state.taskData,
      isBusy: vi.fn(() => state.busy),
      isClosed: vi.fn(() => state.closed),
      getCurrentQuestion: vi.fn(() => state.question),
      getLastRunError: vi.fn(() => state.lastRunError),
      getLastAssistantMessagePreview: vi.fn(() => overrides?.preview ?? { content: 'All done!', index: 3, truncated: false }),
      getUpdatedFiles: vi.fn(async () => overrides?.updatedFiles ?? [{ path: 'src/a.ts' }]),
      subscribeStatusChange: vi.fn((listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }),
      notify: () => {
        for (const listener of [...listeners]) {
          listener();
        }
      },
      state,
      listeners,
    };

    return task;
  };

  const createHandler = (openProject?: { getTask: (id: string) => unknown }) => {
    const getOpenProject = vi.fn(() => openProject);
    const getProject = vi.fn();
    const handler = new EventsHandler(
      { getOpenProject, getProject } as unknown as ProjectManager,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { handler, getOpenProject, getProject };
  };

  it('returns task_deleted without instantiating a project when project is not open', async () => {
    const { handler, getOpenProject, getProject } = createHandler(undefined);

    const result = await handler.waitForTaskStatus('/unknown', 'task-1', 1000);

    expect(result.status).toBe(TaskWaitStatus.TaskDeleted);
    expect(result.taskId).toBe('task-1');
    expect(result.projectDir).toBe('/unknown');
    expect(getOpenProject).toHaveBeenCalledWith('/unknown');
    expect(getProject).not.toHaveBeenCalled();
  });

  it('returns finished immediately with preview and changedFilesCount when task is idle', async () => {
    const mockTask = createMockTask({
      name: 'Build feature',
      agentProfileId: 'coder',
      state: DefaultTaskState.ReadyForReview,
      preview: { content: 'Implemented feature', index: 5, truncated: true },
      updatedFiles: [{ path: 'a.ts' }, { path: 'b.ts' }],
    });
    const { handler } = createHandler({ getTask: () => mockTask });

    const result = await handler.waitForTaskStatus('/project', 'task-1', 1000);

    expect(result).toMatchObject({
      status: TaskWaitStatus.Finished,
      taskId: 'task-1',
      taskName: 'Build feature',
      projectDir: '/project',
      agentProfileId: 'coder',
      taskState: DefaultTaskState.ReadyForReview,
      lastMessage: 'Implemented feature',
      lastMessageIndex: 5,
      lastMessageTruncated: true,
      changedFilesCount: 2,
    });
  });

  it('returns plan_approval_needed when idle in ReadyForImplementation state', async () => {
    const mockTask = createMockTask({
      state: DefaultTaskState.ReadyForImplementation,
      preview: { content: 'Plan step 1', index: 1, truncated: false },
    });
    const { handler } = createHandler({ getTask: () => mockTask });

    const result = await handler.waitForTaskStatus('/project', 'task-1', 1000);

    expect(result).toMatchObject({
      status: TaskWaitStatus.PlanApprovalNeeded,
      taskState: DefaultTaskState.ReadyForImplementation,
      lastMessage: 'Plan step 1',
      lastMessageIndex: 1,
    });
  });

  it('returns interrupted when idle in Interrupted state', async () => {
    const mockTask = createMockTask({ state: DefaultTaskState.Interrupted });
    const { handler } = createHandler({ getTask: () => mockTask });

    const result = await handler.waitForTaskStatus('/project', 'task-1', 1000);

    expect(result.status).toBe(TaskWaitStatus.Interrupted);
  });

  it('returns error when lastRunError is set', async () => {
    const mockTask = createMockTask({
      state: DefaultTaskState.ReadyForImplementation,
      lastRunError: 'Provider rate limit exceeded',
    });
    const { handler } = createHandler({ getTask: () => mockTask });

    const result = await handler.waitForTaskStatus('/project', 'task-1', 1000);

    expect(result).toMatchObject({
      status: TaskWaitStatus.Error,
      error: 'Provider rate limit exceeded',
    });
  });

  it('distinguishes tool_approval_needed from question_asked', async () => {
    const toolQuestion: QuestionData = {
      baseDir: '/project',
      taskId: 'task-1',
      text: 'Run bash command?',
      subject: 'rm -rf /tmp/foo',
      defaultAnswer: 'y',
      isToolApproval: true,
    };
    const mockTask = createMockTask({ busy: true, question: toolQuestion });
    const { handler } = createHandler({ getTask: () => mockTask });

    const toolResult = await handler.waitForTaskStatus('/project', 'task-1', 1000);
    expect(toolResult).toMatchObject({
      status: TaskWaitStatus.ToolApprovalNeeded,
      question: toolQuestion,
    });

    const userQuestion: QuestionData = {
      baseDir: '/project',
      taskId: 'task-1',
      text: 'Which database should I use?',
      defaultAnswer: 'y',
    };
    mockTask.state.question = userQuestion;

    const questionResult = await handler.waitForTaskStatus('/project', 'task-1', 1000);
    expect(questionResult).toMatchObject({
      status: TaskWaitStatus.QuestionAsked,
      question: userQuestion,
    });
  });

  it('wakes up immediately when a busy task finishes', async () => {
    const mockTask = createMockTask({ busy: true, state: DefaultTaskState.InProgress });
    const { handler } = createHandler({ getTask: () => mockTask });

    const waitPromise = handler.waitForTaskStatus('/project', 'task-1', 5000);
    expect(mockTask.listeners.size).toBe(1);

    mockTask.state.busy = false;
    mockTask.state.taskData.state = DefaultTaskState.ReadyForReview;
    mockTask.notify();

    const result = await waitPromise;
    expect(result.status).toBe(TaskWaitStatus.Finished);
    expect(mockTask.listeners.size).toBe(0);
  });

  it('wakes up with task_deleted when a task is closed mid-wait', async () => {
    const mockTask = createMockTask({ busy: true, state: DefaultTaskState.InProgress });
    const { handler } = createHandler({ getTask: () => mockTask });

    const waitPromise = handler.waitForTaskStatus('/project', 'task-1', 5000);

    mockTask.state.closed = true;
    mockTask.notify();

    const result = await waitPromise;
    expect(result.status).toBe(TaskWaitStatus.TaskDeleted);
    expect(mockTask.listeners.size).toBe(0);
  });

  it('returns still_running when timeout expires while busy', async () => {
    const mockTask = createMockTask({ busy: true, state: DefaultTaskState.InProgress });
    const { handler } = createHandler({ getTask: () => mockTask });

    const result = await handler.waitForTaskStatus('/project', 'task-1', 20);

    expect(result.status).toBe(TaskWaitStatus.StillRunning);
    expect(mockTask.listeners.size).toBe(0);
  });

  it('exits and cleans up when AbortSignal aborts even with timeoutMs = 0', async () => {
    const mockTask = createMockTask({ busy: true, state: DefaultTaskState.InProgress });
    const { handler } = createHandler({ getTask: () => mockTask });
    const controller = new AbortController();

    const waitPromise = handler.waitForTaskStatus('/project', 'task-1', 0, controller.signal);
    expect(mockTask.listeners.size).toBe(1);

    controller.abort();

    const result = await waitPromise;
    expect(result.status).toBe(TaskWaitStatus.StillRunning);
    expect(mockTask.listeners.size).toBe(0);
  });
});
