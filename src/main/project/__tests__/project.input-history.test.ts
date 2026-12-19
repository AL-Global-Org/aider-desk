vi.mock('@/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));
vi.mock('@/store');
vi.mock('@/agent');
vi.mock('@/data-manager');
vi.mock('@/models');
vi.mock('@/custom-commands');
vi.mock('@/telemetry');
vi.mock('@/events');
vi.mock('@/project/migrations');
vi.mock('@/git');
vi.mock('@/memory/memory-manager');
vi.mock('@/prompts');
vi.mock('@/extensions/extension-manager');
vi.mock('@/utils');
vi.mock('fs/promises');
vi.mock('@/utils/atomic-write');
let uuidCounter = 0;
vi.mock('uuid', () => ({
  v4: vi.fn(() => `uuid-${String(uuidCounter++).padStart(8, '0')}-${Math.random()}`),
}));

import * as fs from 'fs/promises';

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SettingsData, ProjectSettings, Mode, ContextCompactionType } from '@common/types';

import { Project } from '../project';

import { DataManager } from '@/data-manager';
import { EventManager } from '@/events';
import { MemoryManager } from '@/memory/memory-manager';
import { ModelManager } from '@/models';
import { PromptsManager } from '@/prompts';
import { ExtensionManager } from '@/extensions/extension-manager';
import { Store } from '@/store';
import { Task } from '@/task';
import { TelemetryManager } from '@/telemetry';
import { determineMainModel, determineWeakModel } from '@/utils';
import { GitManager } from '@/git';
import { migrateSessionsToTasks } from '@/project/migrations';
import { AIDER_DESK_INPUT_HISTORY_FILE, LEGACY_AIDER_INPUT_HISTORY_FILE } from '@/constants';

describe('Project - legacy input history migration', () => {
  let project: Project;
  let mockEventManager: Partial<EventManager>;
  const baseDir = '/test/project';
  const legacyPath = `${baseDir}/${LEGACY_AIDER_INPUT_HISTORY_FILE}`;
  const newPath = `${baseDir}/${AIDER_DESK_INPUT_HISTORY_FILE}`;

  const statPath = (existing: string[]) =>
    vi
      .mocked(fs.stat)
      .mockImplementation(((fileName: string) =>
        existing.includes(fileName) ? Promise.resolve({ isFile: () => true }) : Promise.reject(new Error('File not found'))) as unknown as Mock);

  beforeEach(async () => {
    vi.clearAllMocks();
    uuidCounter = 0;

    const mockStore = {
      getSettings: vi.fn(
        () =>
          ({
            language: 'en',
            renderMarkdown: true,
            fullMessageRendering: true,
            aiderDeskAutoUpdate: true,
            promptBehavior: {
              suggestionMode: 'automatically',
              suggestionDelay: 0,
              requireCommandConfirmation: {
                add: false,
                readOnly: false,
                model: false,
                modeSwitching: false,
              },
              useVimBindings: false,
            },
            server: {
              enabled: false,
              readonly: false,
              basicAuth: {
                enabled: false,
                username: '',
                password: '',
              },
              cors: {
                enabled: false,
                origins: [],
              },
            },
            memory: {
              enabled: false,
              provider: 'sentence-transformers',
              model: '',
              maxDistance: 0,
            },
            taskSettings: {
              smartTaskState: true,
              autoGenerateTaskName: true,
              showTaskStateActions: true,
              worktreeSymlinkFolders: [],
              contextCompactingThreshold: { percentage: 90, tokens: 150000 },
              contextCompactionType: ContextCompactionType.Smart,
              defaultWorkingMode: 'local',
              worktreeBranchPrefix: 'aider-desk/task/',
              renameBranchOnNameGeneration: true,
            },
            aider: {
              options: '',
              environmentVariables: '',
              addRuleFiles: false,
              autoCommits: true,
              cachingEnabled: true,
              watchFiles: true,
              confirmBeforeEdit: false,
            },
            preferredModels: [],
            llmProviders: {},
            telemetryEnabled: true,
            proxy: {
              enabled: false,
              url: '',
              noProxy: '',
            },
          }) as SettingsData,
      ),
      getProviders: vi.fn(() => []),
      getProjectSettings: vi.fn(
        () =>
          ({
            mainModel: 'default-model',
            agentProfileId: 'default-profile',
            modelEditFormats: {},
            currentMode: 'agent' as Mode,
            autonomyModeLocked: false,
          }) as ProjectSettings,
      ),
    };

    const mockDataManager = { getAgentExecutions: vi.fn(() => []), saveAgentExecution: vi.fn(), deleteAgentExecution: vi.fn() };
    mockEventManager = {
      sendTaskCreated: vi.fn(),
      sendProjectStarted: vi.fn(),
      sendTaskUpdated: vi.fn(),
      sendContextFilesUpdated: vi.fn(),
      sendInputHistoryUpdated: vi.fn(),
      sendTaskDeleted: vi.fn(),
    };
    const mockModelManager = {
      getProviders: vi.fn(() => []),
      getProviderModels: vi.fn(() => Promise.resolve({ models: [] })),
      getAiderModelMapping: vi.fn(() => ({
        modelName: 'default-model',
        environmentVariables: {},
      })),
    };
    const mockGitManager = {
      close: vi.fn(() => Promise.resolve()),
      getTaskWorktree: vi.fn(() => Promise.resolve(null)),
      createWorktree: vi.fn(() => Promise.resolve({ path: '/test/worktree' })),
      removeWorktree: vi.fn(() => Promise.resolve()),
    };
    const mockAgentProfileManager = {
      initializeForProject: vi.fn(() => Promise.resolve()),
      removeProject: vi.fn(),
    };
    const mockPromptsManager = {
      watchProject: vi.fn(() => Promise.resolve()),
      unwatchProject: vi.fn(() => Promise.resolve()),
      dispose: vi.fn(),
    } as unknown as PromptsManager;
    (mockPromptsManager as any).start = vi.fn(() => Promise.resolve());
    const mockExtensionManager = {
      reloadProjectExtensions: vi.fn(() => Promise.resolve()),
      stopProjectWatcher: vi.fn(),
      dispatchEvent: vi.fn(() => Promise.resolve({} as any)),
    };

    vi.mocked(fs.readdir).mockResolvedValue([] as any);
    vi.mocked(fs.rm).mockResolvedValue(undefined);
    vi.mocked(fs.readFile).mockResolvedValue('');
    vi.mocked(fs.mkdir).mockResolvedValue(undefined);
    vi.mocked(fs.writeFile).mockResolvedValue(undefined);
    vi.mocked(fs.copyFile).mockResolvedValue(undefined);
    vi.mocked(fs.appendFile).mockResolvedValue(undefined);
    statPath([]);

    vi.mocked(determineMainModel).mockReturnValue('default-model');
    vi.mocked(determineWeakModel).mockReturnValue(null as any);

    Task.prototype['resetContext'] = vi.fn().mockResolvedValue(undefined);
    vi.mocked(migrateSessionsToTasks).mockResolvedValue(undefined);

    project = new Project(
      baseDir,
      mockStore as unknown as Store,
      {} as unknown as any,
      { initializeForProject: vi.fn(), removeProject: vi.fn() } as unknown as any,
      {} as unknown as TelemetryManager,
      mockDataManager as unknown as DataManager,
      mockEventManager as unknown as EventManager,
      mockModelManager as unknown as ModelManager,
      mockGitManager as unknown as GitManager,
      mockAgentProfileManager as unknown as any,
      {} as unknown as MemoryManager,
      mockPromptsManager,
      mockExtensionManager as unknown as ExtensionManager,
      {} as unknown as any,
    );

    await (project as any).tasksLoadingPromise;
  });

  it('copies the legacy history file before the first history write', async () => {
    statPath([legacyPath]);

    await project.addToInputHistory('first message');

    expect(fs.copyFile).toHaveBeenCalledWith(legacyPath, newPath);
    const copyOrder = vi.mocked(fs.copyFile).mock.invocationCallOrder[0];
    const appendOrder = vi.mocked(fs.appendFile).mock.invocationCallOrder[0];
    expect(copyOrder).toBeLessThan(appendOrder);
    expect(fs.appendFile).toHaveBeenCalledWith(newPath, expect.stringContaining('+first message'));
  });

  it('does not copy the legacy file when the destination already exists', async () => {
    statPath([legacyPath, newPath]);

    await project.loadInputHistory();

    expect(fs.copyFile).not.toHaveBeenCalled();
  });

  it('does not copy the legacy file when it does not exist', async () => {
    statPath([]);

    await project.loadInputHistory();

    expect(fs.copyFile).not.toHaveBeenCalled();
  });

  it('migrates only once across multiple history reads and writes', async () => {
    statPath([legacyPath]);

    await project.addToInputHistory('first message');
    await project.addToInputHistory('second message');

    expect(fs.copyFile).toHaveBeenCalledTimes(1);
  });
});
