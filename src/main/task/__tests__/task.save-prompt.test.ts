import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultTaskState } from '@common/types';

import { Task } from '../task';

vi.mock('@/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('fs/promises', () => ({
  default: {
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue('{}'),
    stat: vi.fn().mockRejectedValue(new Error('File not found')),
    readdir: vi.fn().mockResolvedValue([]),
    rm: vi.fn().mockResolvedValue(undefined),
  },
  mkdir: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readFile: vi.fn().mockResolvedValue('{}'),
  stat: vi.fn().mockRejectedValue(new Error('File not found')),
  readdir: vi.fn().mockResolvedValue([]),
  rm: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/utils', () => ({
  fileExists: vi.fn().mockResolvedValue(false),
  filterIgnoredFiles: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/constants', () => ({
  PROBE_BINARY_PATH: '/probe',
  AIDER_DESK_TASKS_DIR: '.aider-desk/tasks',
  AIDER_DESK_DIR: '.aider-desk',
  AIDER_DESK_TODOS_FILE: 'todos.json',
  AIDER_DESK_RULES_DIR: 'rules',
  AIDER_DESK_PROJECT_RULES_DIR: '.aider-desk/rules',
  AIDER_DESK_GLOBAL_RULES_DIR: '/home/.aider-desk/rules',
  AIDER_DESK_COMMANDS_DIR: '.aider-desk/commands',
  AIDER_DESK_PROMPTS_DIR: '.aider-desk/prompts',
  AIDER_DESK_BUILTIN_PROMPTS_DIR: '/resources/prompts',
  AIDER_DESK_GLOBAL_PROMPTS_DIR: '/home/.aider-desk/prompts',
  AIDER_DESK_AGENTS_DIR: '.aider-desk/agents',
  AIDER_DESK_TMP_DIR: '.aider-desk/tmp',
  AIDER_DESK_WATCH_FILES_LOCK: '.aider-desk/watch-files.lock',
  WORKTREE_BRANCH_PREFIX: 'aider-desk/task/',
  AIDER_DESK_MEMORY_FILE: '/data/memory.db',
  LOGS_DIR: '/logs',
}));

vi.mock('@/agent', () => ({
  Agent: class {
    run = vi.fn();
    dispose = vi.fn();
  },
  McpManager: class {},
  AgentProfileManager: class {},
}));

vi.mock('@/task/aider-manager', () => ({
  AiderManager: class {
    start = vi.fn();
    stop = vi.fn();
    dispose = vi.fn();
    sendUpdateAiderModels = vi.fn();
  },
}));

vi.mock('@/prompts', () => ({
  PromptsManager: class {},
}));

vi.mock('@/data-manager', () => ({
  DataManager: class {},
}));

vi.mock('@/telemetry', () => ({
  TelemetryManager: class {},
}));

vi.mock('@/models', () => ({
  ModelManager: class {},
}));

vi.mock('@/events', () => ({
  EventManager: class {
    sendTaskUpdated = vi.fn();
    sendTaskCreated = vi.fn();
    sendTaskDeleted = vi.fn();
    sendContextFilesUpdated = vi.fn();
    sendContextInfoUpdated = vi.fn();
    sendUserMessage = vi.fn();
  },
}));

vi.mock('@/memory/memory-manager', () => ({
  MemoryManager: class {},
}));

vi.mock('@/git', () => ({
  GitManager: class {},
}));

vi.mock('@/custom-commands', () => ({
  CustomCommandManager: class {},
}));

vi.mock('@/skills/skill-manager', () => ({
  SkillManager: class {
    getSkills = vi.fn().mockResolvedValue([]);
  },
}));

vi.mock('@/store', () => ({
  Store: class {
    getSettings = vi.fn().mockReturnValue({ taskSettings: { autoGenerateTaskName: false } });
    getProjectSettings = vi.fn().mockReturnValue({ currentMode: 'agent' });
  },
}));

vi.mock('@/utils/atomic-write', () => ({
  atomicWriteJsonFile: vi.fn().mockResolvedValue(undefined),
}));

const dataUrl = 'data:image/png;base64,AAA=';
const imageFilePart = { type: 'file', data: 'AAA=', mediaType: 'image/png' };

type TaskMocks = {
  addToInputHistory: ReturnType<typeof vi.fn>;
  addContextMessage: ReturnType<typeof vi.fn>;
  getContextMessages: ReturnType<typeof vi.fn>;
  setContextMessages: ReturnType<typeof vi.fn>;
  removeMessageById: ReturnType<typeof vi.fn>;
  removeMessagesUpToUserMessage: ReturnType<typeof vi.fn>;
  getCommand: ReturnType<typeof vi.fn>;
  addUserMessage: ReturnType<typeof vi.fn>;
  runCustomCommand: ReturnType<typeof vi.fn>;
  runPrompt: ReturnType<typeof vi.fn>;
};

const createTask = (): { task: Task; mocks: TaskMocks } => {
  const mocks = {
    addToInputHistory: vi.fn().mockResolvedValue(undefined),
    addContextMessage: vi.fn(),
    getContextMessages: vi.fn(),
    setContextMessages: vi.fn(),
    removeMessageById: vi.fn().mockReturnValue([]),
    removeMessagesUpToUserMessage: vi.fn().mockReturnValue([]),
    getCommand: vi.fn(),
    addUserMessage: vi.fn(),
    runCustomCommand: vi.fn().mockResolvedValue(undefined),
    runPrompt: vi.fn().mockResolvedValue([]),
  };

  const task = Object.assign(Object.create(Task.prototype), {
    taskId: 'save-prompt',
    taskDataPath: '/project/.aider-desk/tasks/save-prompt/settings.json',
    task: {
      id: 'save-prompt',
      name: 'Existing name',
      state: DefaultTaskState.Todo,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    project: {
      baseDir: '/project',
      addToInputHistory: mocks.addToInputHistory,
    },
    contextManager: {
      addContextMessage: mocks.addContextMessage,
      getContextMessages: mocks.getContextMessages,
      setContextMessages: mocks.setContextMessages,
      removeMessageById: mocks.removeMessageById,
      removeMessagesUpToUserMessage: mocks.removeMessagesUpToUserMessage,
    },
    eventManager: {
      sendTaskUpdated: vi.fn(),
      sendUserMessage: vi.fn(),
    },
    extensionManager: {
      dispatchEvent: vi.fn().mockResolvedValue({ task: undefined }),
      getCommands: vi.fn().mockReturnValue([]),
    },
    agent: {
      isRunning: vi.fn().mockReturnValue(false),
      interrupt: vi.fn(),
    },
    durabilityManager: {
      clear: vi.fn(),
    },
    customCommandManager: {
      getCommand: mocks.getCommand,
    },
    store: {
      getSettings: vi.fn().mockReturnValue({ taskSettings: { autoGenerateTaskName: false } }),
      getProjectSettings: vi.fn().mockReturnValue({ currentMode: 'agent' }),
    },
    fileWatchGeneration: 0,
    fileWatchHandle: null,
    initialized: true,
  }) as Task;

  task.saveTask = vi.fn().mockResolvedValue(task.task);
  task.addUserMessage = mocks.addUserMessage;
  task.runCustomCommand = mocks.runCustomCommand;
  task.runPrompt = mocks.runPrompt;
  task.updateContextInfo = vi.fn().mockResolvedValue(undefined);
  task.sendTaskMessageRemoved = vi.fn();

  return { task, mocks };
};

const createTaskWithSavedPrompt = (content: string | unknown[] = 'Saved prompt'): { task: Task; mocks: TaskMocks } => {
  const { task, mocks } = createTask();
  mocks.getContextMessages.mockResolvedValue([{ id: 'msg-1', role: 'user', content, promptContext: { id: 'ctx-1' }, timestamp: 1 }]);
  return { task, mocks };
};

describe('Task.savePromptOnly images', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('persists image parts in the context manager and emits images via addUserMessage', async () => {
    const { task, mocks } = createTask();

    await task.savePromptOnly('Look at this', true, [dataUrl]);

    expect(mocks.addContextMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        role: 'user',
        content: [{ type: 'text', text: 'Look at this' }, imageFilePart],
      }),
    );
    expect(mocks.addUserMessage).toHaveBeenCalledWith(expect.any(String), 'Look at this', undefined, [dataUrl]);
  });

  it('normalizes an empty images array to undefined', async () => {
    const { task, mocks } = createTask();

    await task.savePromptOnly('No images', true, []);

    expect(mocks.addContextMessage).toHaveBeenCalledWith(expect.objectContaining({ content: 'No images' }));
    expect(mocks.addUserMessage).toHaveBeenCalledWith(expect.any(String), 'No images', undefined, undefined);
  });

  it('keeps saving without images when images are omitted', async () => {
    const { task, mocks } = createTask();

    await task.savePromptOnly('Plain prompt');

    expect(mocks.addContextMessage).toHaveBeenCalledWith(expect.objectContaining({ content: 'Plain prompt' }));
    expect(mocks.addUserMessage).toHaveBeenCalledWith(expect.any(String), 'Plain prompt', undefined, undefined);
  });
});

describe('Task.saveEditedPrompt images', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('persists edited prompt with image parts and emits images', async () => {
    const { task, mocks } = createTaskWithSavedPrompt();

    await task.saveEditedPrompt('msg-1', 'Edited prompt', [dataUrl]);

    expect(mocks.setContextMessages).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'msg-1', content: [{ type: 'text', text: 'Edited prompt' }, imageFilePart] }),
    ]);
    expect(mocks.addUserMessage).toHaveBeenCalledWith('msg-1', 'Edited prompt', { id: 'ctx-1' }, [dataUrl]);
  });

  it('removes images when they are cleared on edit', async () => {
    const { task, mocks } = createTaskWithSavedPrompt([{ type: 'text', text: 'Saved prompt' }, imageFilePart]);

    await task.saveEditedPrompt('msg-1', 'Edited prompt without images', []);

    expect(mocks.setContextMessages).toHaveBeenCalledWith([expect.objectContaining({ content: 'Edited prompt without images' })]);
    expect(mocks.addUserMessage).toHaveBeenCalledWith('msg-1', 'Edited prompt without images', { id: 'ctx-1' }, undefined);
  });
});

describe('Task custom command image preservation', () => {
  const commandMessage = (content: string | unknown[]) => ({ id: 'msg-1', role: 'user', content, timestamp: 1 });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes extracted images to runCustomCommand when resuming a saved custom command', async () => {
    const { task, mocks } = createTask();
    mocks.getContextMessages.mockResolvedValue([commandMessage([{ type: 'text', text: '/mycommand arg1' }, imageFilePart])]);
    mocks.getCommand.mockReturnValue({ name: 'mycommand' });

    await task.resumeTask('agent');

    expect(mocks.runCustomCommand).toHaveBeenCalledWith('mycommand', ['arg1'], 'agent', [dataUrl]);
  });

  it('passes extracted images to runCustomCommand when redoing a saved custom command', async () => {
    const { task, mocks } = createTask();
    mocks.removeMessagesUpToUserMessage.mockReturnValue([commandMessage([{ type: 'text', text: '/mycommand' }, imageFilePart])]);
    mocks.getCommand.mockReturnValue({ name: 'mycommand' });

    await task.redoUserPrompt('msg-1', 'agent');

    expect(mocks.runCustomCommand).toHaveBeenCalledWith('mycommand', [], 'agent', [dataUrl]);
  });

  it('runs non-command prompts with the extracted images on resume', async () => {
    const { task, mocks } = createTask();
    mocks.getContextMessages.mockResolvedValue([]);
    mocks.removeMessagesUpToUserMessage.mockReturnValue([commandMessage([{ type: 'text', text: 'Plain prompt' }, imageFilePart])]);

    await task.redoUserPrompt('msg-1', 'agent');

    expect(mocks.runPrompt).toHaveBeenCalledWith('Plain prompt', 'agent', false, 'msg-1', true, [dataUrl]);
  });
});
