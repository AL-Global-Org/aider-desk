/**
 * Tests for Task.waitForIdle and the queued prompt handoff.
 * When a prompt is queued while another run is executing, waitForIdle must not
 * resolve in the gap between the current run finishing and the queued prompt starting.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    isRunning = vi.fn(() => false);
    interrupt = vi.fn();
  },
  McpManager: class {},
  AgentProfileManager: class {},
}));

vi.mock('@/task/aider-manager', () => ({
  AiderManager: class {
    start = vi.fn();
    stop = vi.fn();
    dispose = vi.fn();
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
  },
}));

vi.mock('@/memory/memory-manager', () => ({
  MemoryManager: class {},
}));

vi.mock('@/git', () => ({
  GitManager: class {},
  GitError: class GitError extends Error {},
}));

vi.mock('@/custom-commands', () => ({
  CustomCommandManager: class {
    getCommand = vi.fn();
    processCommandTemplate = vi.fn();
  },
}));

vi.mock('@/store', () => ({
  Store: class {},
}));

vi.mock('uuid', () => ({
  v4: vi.fn(() => `test-uuid-${Math.random()}`),
}));

import { Task } from '../task';

describe('Task - waitForIdle with queued prompt handoff', () => {
  const baseDir = '/test/project';

  let mockProject: any;

  const createTask = () =>
    new Task(
      mockProject,
      'test-task-id',
      { getSettings: vi.fn(() => ({ language: 'en' })) } as any,
      {} as any,
      {} as any,
      {} as any,
      { getProfile: vi.fn(() => null) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { isInitialized: vi.fn(() => false) } as any,
      {} as any,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    mockProject = {
      baseDir,
      addToInputHistory: vi.fn().mockResolvedValue(undefined),
    };
  });

  it('resolves waitForIdle only after a queued prompt that starts during the handoff completes', async () => {
    const t = createTask();
    vi.spyOn(t as any, 'addLogMessage').mockImplementation(() => undefined);
    vi.spyOn(t as any, 'saveTask').mockResolvedValue(undefined as any);
    vi.spyOn(t as any, 'addUserMessage').mockImplementation(() => undefined);
    (t as any).eventManager.sendQueuedPromptsUpdated = vi.fn();

    // Simulate the state right after the current run finished: nothing running,
    // one prompt still queued (not yet shifted out by the drain)
    const isPromptRunningSpy = vi.spyOn(t as any, 'isPromptRunning').mockReturnValue(false);
    (t as any).queuedPrompts.push({ id: 'q1', text: 'queued prompt', mode: 'code', timestamp: Date.now() });

    const order: string[] = [];
    const runPromptSpy = vi.spyOn(t as any, 'runPrompt').mockImplementation(async () => {
      // Simulate the queued prompt executing without flipping isPromptRunning,
      // mimicking the real async gap before currentPromptContext is set
      await new Promise((resolve) => setTimeout(resolve, 50));
      order.push('queued-prompt-completed');
      return [];
    });

    const idle = t.waitForIdle();
    void idle.then(() => order.push('idle-resolved'));

    const drained = await (t as any).runNextQueuedPrompt();
    await idle;

    expect(drained).toEqual([]);
    expect(runPromptSpy).toHaveBeenCalledWith('queued prompt', 'code', true, 'q1', false, undefined);
    expect(isPromptRunningSpy).toHaveBeenCalled();
    expect(order).toEqual(['queued-prompt-completed', 'idle-resolved']);
  });

  it('resolves immediately when nothing runs and nothing is queued', async () => {
    const t = createTask();
    vi.spyOn(t as any, 'isPromptRunning').mockReturnValue(false);

    await expect(t.waitForIdle()).resolves.toBeUndefined();
  });
});
