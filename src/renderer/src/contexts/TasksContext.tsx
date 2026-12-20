import { createContext, memo, ReactNode, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { usePrevious } from '@reactuses/core';
import { DefaultTaskState, TaskData, TodoItem, ModelsData, isLoadingMessage, Message } from '@common/types';

import { setMessages, setTodoItems, setAiderModelsData, updateTaskState, unloadTask, useTaskStore, useTaskLoaded } from '@/stores/taskStore';
import { setProjectTasks, useProjectStore } from '@/stores/projectStore';
import { useApi } from '@/contexts/ApiContext';
import { releaseTaskFiles } from '@/stores/taskFilesStore';
import { cleanupTaskCache } from '@/stores/extensionUIStore';
import { cleanupProcessingResponseMessage, useTaskResponseHandlers } from '@/hooks/useTaskResponseHandlers';
import { useTaskToolHandlers } from '@/hooks/useTaskToolHandlers';
import { useTaskLogHandlers } from '@/hooks/useTaskLogHandlers';
import { useTaskCommandHandlers } from '@/hooks/useTaskCommandHandlers';
import { useTaskDataHandlers } from '@/hooks/useTaskDataHandlers';
import { useTaskMessageHandlers } from '@/hooks/useTaskMessageHandlers';
import { useTaskLifecycleHandlers } from '@/hooks/useTaskLifecycleHandlers';
import { useTaskActions } from '@/hooks/useTaskActions';

const TASK_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const INACTIVITY_CHECK_INTERVAL_MS = 60 * 1000; // Check every minute

interface TaskEventSubscriberProps {
  baseDir: string;
  taskId: string;
}

const TaskEventSubscriber = memo(function TaskEventSubscriber({ baseDir, taskId }: TaskEventSubscriberProps) {
  useTaskResponseHandlers(baseDir, taskId);
  useTaskToolHandlers(baseDir, taskId);
  useTaskLogHandlers(baseDir, taskId);
  useTaskCommandHandlers(baseDir, taskId);
  useTaskDataHandlers(baseDir, taskId);
  useTaskMessageHandlers(baseDir, taskId);
  useTaskLifecycleHandlers(baseDir, taskId);

  return null;
});

const TaskEventSubscriberWrapper = memo(function TaskEventSubscriberWrapper({
  baseDir,
  taskId,
  state,
  isActive,
}: {
  baseDir: string;
  taskId: string;
  state?: string;
  isActive: boolean;
}) {
  const loaded = useTaskLoaded(taskId);
  const inProgress = state === DefaultTaskState.InProgress;
  const previousState = usePrevious(state);

  useEffect(() => {
    if (previousState === DefaultTaskState.InProgress && !inProgress) {
      setMessages(taskId, (prevMessages) => prevMessages.filter((message) => !isLoadingMessage(message)));
    }
  }, [previousState, inProgress, taskId]);

  if (!isActive && !inProgress && !loaded) {
    return null;
  }

  return <TaskEventSubscriber baseDir={baseDir} taskId={taskId} />;
});

TaskEventSubscriberWrapper.displayName = 'TaskEventSubscriberWrapper';

export interface TaskContextType {
  loadTask: (taskId: string) => void;
  clearSession: (taskId: string, messagesOnly: boolean) => void;
  resetTask: (taskId: string) => void;
  restartAiderConnector: (taskId: string) => void;
  setMessages: (taskId: string, updateMessages: (prevState: Message[]) => Message[]) => void;
  setTodoItems: (taskId: string, updateTodoItems: (prev: TodoItem[]) => TodoItem[]) => void;
  setAiderModelsData: (taskId: string, modelsData: ModelsData | null) => void;
  answerQuestion: (taskId: string, answer: string) => void;
  interruptResponse: (taskId: string, interruptId?: string) => void;
  updateTaskAgentProfile: (taskId: string, agentProfileId: string, provider: string, model: string) => void;
  refreshAllFiles: (taskId: string, useGit?: boolean) => Promise<void>;
  refreshContextFiles: (taskId: string) => Promise<void>;
  markTaskActive: (taskId: string) => void;
}

const TasksContext = createContext<TaskContextType | null>(null);

type Props = {
  baseDir: string;
  tasks: TaskData[];
  activeTaskId?: string | null;
  showArchived?: boolean;
  children: ReactNode;
};

export const TasksProvider = ({ baseDir, tasks, activeTaskId, showArchived = false, children }: Props) => {
  const taskActions = useTaskActions({ baseDir });
  const api = useApi();
  const inactivityCheckIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const markTaskActive = useCallback((taskId: string) => {
    const state = useTaskStore.getState().taskStateMap.get(taskId);
    if (!state?.loaded) {
      return;
    }

    updateTaskState(taskId, { lastActiveAt: new Date() });
  }, []);

  const checkAndUnloadInactiveTasks = useCallback(() => {
    const now = Date.now();
    const taskStateMap = useTaskStore.getState().taskStateMap;

    for (const [taskId, state] of taskStateMap) {
      if (!state.loaded || !state.lastActiveAt) {
        continue;
      }

      if (taskId === activeTaskId) {
        continue;
      }

      const projectTasks = useProjectStore.getState().projectTasksMap.get(baseDir) || [];
      const task = projectTasks.find((t) => t.id === taskId);
      if (!task) {
        // Task belongs to another open project — its own TasksProvider handles it
        continue;
      }
      if (task.state === DefaultTaskState.InProgress) {
        continue;
      }

      const inactiveTime = now - state.lastActiveAt.getTime();
      if (inactiveTime >= TASK_INACTIVITY_TIMEOUT_MS) {
        unloadTask(taskId);
        releaseTaskFiles(taskId);
        cleanupTaskCache(baseDir, taskId);
        cleanupProcessingResponseMessage(taskId);
      }
    }
  }, [baseDir, activeTaskId]);

  useEffect(() => {
    inactivityCheckIntervalRef.current = setInterval(checkAndUnloadInactiveTasks, INACTIVITY_CHECK_INTERVAL_MS);

    return () => {
      if (inactivityCheckIntervalRef.current) {
        clearInterval(inactivityCheckIntervalRef.current);
        inactivityCheckIntervalRef.current = null;
      }
    };
  }, [checkAndUnloadInactiveTasks]);

  // Resync after a socket reconnect: events emitted while disconnected are lost forever, so
  // refetch task metadata and reload already-loaded tasks to bring the UI back in sync.
  useEffect(() => {
    let generation = 0;
    const resyncAfterReconnect = async () => {
      const current = ++generation;
      try {
        const actualTasks = await api.getTasks(baseDir, showArchived);
        if (current !== generation) {
          return;
        }
        setProjectTasks(baseDir, actualTasks);

        const taskStateMap = useTaskStore.getState().taskStateMap;
        await Promise.all(actualTasks.filter((task) => taskStateMap.get(task.id)?.loaded).map((task) => taskActions.loadTask(task.id)));
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to resync state after reconnect:', error);
      }
    };

    const unsubscribe = api.addSocketReconnectListener(() => {
      void resyncAfterReconnect();
    });
    return () => {
      generation++;
      unsubscribe();
    };
  }, [api, baseDir, taskActions, showArchived]);

  const contextValue = useMemo(
    () => ({
      ...taskActions,
      setTodoItems,
      setMessages,
      setAiderModelsData,
      markTaskActive,
    }),
    [taskActions, markTaskActive],
  );

  return (
    <TasksContext.Provider value={contextValue}>
      {tasks.map((task) => (
        <TaskEventSubscriberWrapper key={task.id} baseDir={baseDir} taskId={task.id} state={task.state} isActive={task.id === activeTaskId} />
      ))}
      {children}
    </TasksContext.Provider>
  );
};

export const useTask = (): TaskContextType => {
  const context = useContext(TasksContext);
  if (context === null) {
    throw new Error('useTask must be used within a TaskProvider');
  }
  return context;
};
