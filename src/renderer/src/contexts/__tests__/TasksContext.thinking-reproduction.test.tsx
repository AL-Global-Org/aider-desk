import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultTaskState, LogData, ResponseCompletedData, TaskData } from '@common/types';

import { TasksProvider } from '../TasksContext';

import { createMockApi } from '@/__tests__/mocks/api';
import { useApi } from '@/contexts/ApiContext';
import { useTaskActions } from '@/hooks/useTaskActions';
import { cleanupProcessingResponseMessage } from '@/hooks/useTaskResponseHandlers';
import { clearProjectTasks, useProjectStore } from '@/stores/projectStore';
import { setMessages, updateTaskState, useTaskStore } from '@/stores/taskStore';

vi.mock('@/contexts/ApiContext', () => ({ useApi: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: () => 'Thinking...' }) }));

const baseDir = '/thinking-reproduction';
const taskId = 'remote-task';
const task: TaskData = {
  id: taskId,
  baseDir,
  name: 'Task run from another client',
  state: DefaultTaskState.InProgress,
  mainModel: '',
  aiderTotalCost: 0,
  agentTotalCost: 0,
};

const response: ResponseCompletedData = {
  type: 'response-completed',
  baseDir,
  taskId,
  messageId: 'response-1',
  content: 'Finished response',
  timestamp: 1,
};

const messages = () => useTaskStore.getState().taskMessagesMap.get(taskId) || [];

const mountClient = (activeTaskId: string | null) =>
  render(
    <TasksProvider baseDir={baseDir} tasks={[task]} activeTaskId={activeTaskId}>
      <div />
    </TasksProvider>,
  );

describe('remote task completion: loading cleanup', () => {
  const api = createMockApi();
  let logListener: ((data: LogData) => void) | undefined;
  let responseListener: ((data: ResponseCompletedData) => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    api.getTasks.mockReset();
    vi.mocked(useApi).mockReturnValue(api);
    useTaskStore.getState().unloadTask(taskId);
    setMessages(taskId, () => []);
    logListener = undefined;
    responseListener = undefined;
    api.addLogListener.mockImplementation((_baseDir, _taskId, callback) => {
      logListener = callback;
      return () => {
        logListener = undefined;
      };
    });
    api.addResponseCompletedListener.mockImplementation((_baseDir, _taskId, callback) => {
      responseListener = callback;
      return () => {
        responseListener = undefined;
      };
    });
    api.loadTask.mockResolvedValue({
      messages: [{ ...response, type: 'response-completed' }],
      files: [],
      todoItems: [],
      queuedPrompts: [],
      question: null,
      workingMode: 'local',
    });
  });

  afterEach(() => {
    cleanup();
    clearProjectTasks(baseDir);
    cleanupProcessingResponseMessage(taskId);
  });

  const sendFinalAgentStep = async () => {
    act(() => {
      responseListener?.(response);
      logListener?.({ baseDir, taskId, level: 'loading', timestamp: 2 });
    });
    await waitFor(() => expect(messages().some((message) => message.type === 'loading')).toBe(true));
  };

  it('does not buffer events for a previously unopened task and shows no Thinking after opening', async () => {
    const client = mountClient(null);
    act(() => {
      responseListener?.(response);
      logListener?.({ baseDir, taskId, level: 'loading', timestamp: 2 });
    });
    // events for a task that was never opened are dropped instead of buffered
    expect(messages()).toEqual([]);

    const completedTask = { ...task, state: DefaultTaskState.ReadyForReview };
    client.rerender(
      <TasksProvider baseDir={baseDir} tasks={[completedTask]} activeTaskId={null}>
        <div />
      </TasksProvider>,
    );
    expect(logListener).toBeUndefined();

    client.rerender(
      <TasksProvider baseDir={baseDir} tasks={[completedTask]} activeTaskId={taskId}>
        <div />
      </TasksProvider>,
    );
    const actions = renderHook(() => useTaskActions({ baseDir }));
    await act(async () => {
      await actions.result.current.loadTask(taskId);
    });

    expect(useTaskStore.getState().taskStateMap.get(taskId)?.loaded).toBe(true);
    await waitFor(() => expect(messages().find((message) => message.id === response.messageId)).toMatchObject({ finished: true }));
    await waitFor(() => expect(messages().some((message) => message.type === 'loading')).toBe(false));
  });

  it.each([null, taskId])('clears Thinking for an already-loaded task with activeTaskId=%s', async (activeTaskId) => {
    updateTaskState(taskId, { loaded: true });
    const client = mountClient(activeTaskId);
    await sendFinalAgentStep();

    client.rerender(
      <TasksProvider baseDir={baseDir} tasks={[{ ...task, state: DefaultTaskState.ReadyForReview }]} activeTaskId={activeTaskId}>
        <div />
      </TasksProvider>,
    );

    expect(logListener).toBeDefined();
    await waitFor(() => expect(messages().some((message) => message.type === 'loading')).toBe(false));
  });

  it('reloads a missed final response when a failed reconnect is followed immediately by a successful one', async () => {
    updateTaskState(taskId, { loaded: true });
    mountClient(taskId);
    const reconnect = api.addSocketReconnectListener.mock.calls.at(-1)![0];
    const completed = { ...task, state: DefaultTaskState.ReadyForReview };
    api.getTasks.mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValueOnce([completed]);

    await act(async () => reconnect());
    await act(async () => reconnect());

    expect(useProjectStore.getState().projectTasksMap.get(baseDir)).toEqual([completed]);
    expect(api.loadTask).toHaveBeenCalledExactlyOnceWith(baseDir, taskId);
    await waitFor(() => expect(messages()).toMatchObject([{ id: response.messageId, content: response.content, finished: true }]));
  });

  it('ignores a stale task list that arrives after a newer reconnect', async () => {
    updateTaskState(taskId, { loaded: true });
    mountClient(taskId);
    const reconnect = api.addSocketReconnectListener.mock.calls.at(-1)![0];
    const stale = Promise.withResolvers<TaskData[]>();
    const completed = { ...task, state: DefaultTaskState.ReadyForReview };
    api.getTasks.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([completed]);

    act(() => reconnect());
    await act(async () => reconnect());
    await act(async () => stale.resolve([task]));

    expect(useProjectStore.getState().projectTasksMap.get(baseDir)).toEqual([completed]);
    expect(api.loadTask).toHaveBeenCalledOnce();
  });

  it('clears pending loading messages even when completion arrives before the animation frame', async () => {
    updateTaskState(taskId, { loaded: true });
    const client = mountClient(null);

    act(() => {
      responseListener?.(response);
      logListener?.({ baseDir, taskId, level: 'loading', timestamp: 2 });
    });
    client.rerender(
      <TasksProvider baseDir={baseDir} tasks={[{ ...task, state: DefaultTaskState.ReadyForReview }]} activeTaskId={null}>
        <div />
      </TasksProvider>,
    );

    await waitFor(() => {
      expect(messages().find((message) => message.id === response.messageId)).toMatchObject({ finished: true });
      expect(messages().some((message) => message.type === 'loading')).toBe(false);
    });
  });
});
