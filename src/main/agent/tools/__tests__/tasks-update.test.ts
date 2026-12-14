import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('Tasks Tools - update_task', () => {
  const TASKS_TOOL_GROUP_NAME = 'tasks';
  const TOOL_GROUP_NAME_SEPARATOR = '---';
  const TASKS_TOOL_UPDATE_TASK = 'update_task';

  let createTasksToolset: any;
  let mockTask: any;
  let mockProject: any;
  let mockProfile: any;
  let mockSettings: any;
  let mockPromptContext: any;

  const getUpdateTaskTool = () => {
    const tools = createTasksToolset(mockSettings, mockTask, mockProfile, mockPromptContext);
    return tools[`${TASKS_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${TASKS_TOOL_UPDATE_TASK}`];
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    mockProject = {
      getTask: vi.fn(),
      getTasks: vi.fn().mockResolvedValue([]),
      getAgentProfiles: vi.fn(() => []),
      getTaskStateDefinitions: vi.fn().mockReturnValue([{ id: 'TODO' }, { id: 'DONE' }, { id: 'IN_PROGRESS' }, { id: 'CUSTOM_STATE' }]),
      resolveAgentProfile: vi.fn(),
    };

    mockTask = {
      taskId: 'current-task-id',
      getProject: vi.fn(() => mockProject),
      addToolMessage: vi.fn(),
      addLogMessage: vi.fn(),
      task: {
        parentId: null,
      },
    };

    mockProfile = {
      toolApprovals: {},
      toolSettings: {},
    };

    mockSettings = {
      taskSettings: {
        autoGenerateTaskName: true,
      },
    };

    mockPromptContext = { id: 'test-prompt-context' };

    const tasksModule = await import('../tasks');
    createTasksToolset = tasksModule.createTasksToolset;
  });

  it('should have update task tool registered', () => {
    const updateTaskTool = getUpdateTaskTool();

    expect(updateTaskTool).toBeDefined();
    expect(updateTaskTool.description).toContain('Update an existing task');
  });

  it('should require at least one updatable field besides taskId', () => {
    const updateTaskTool = getUpdateTaskTool();

    expect(() => updateTaskTool.inputSchema.parse({ taskId: 'task-1' })).toThrow('Provide at least one field to update besides taskId');
    expect(() => updateTaskTool.inputSchema.parse({ taskId: 'task-1', archived: true })).not.toThrow();
  });

  it('should return error if task not found', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    mockProject.getTask.mockReturnValue(null);

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'missing-task', name: 'New name' }, { toolCallId: 'tool-call-123' });

    expect(result).toBe('Task with ID missing-task not found');
  });

  it('should return denial message when user denies', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([false, 'not allowed'] as never);

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'task-1', archived: true }, { toolCallId: 'tool-call-123' });

    expect(result).toBe('Updating task denied by user. Reason: not allowed');
  });

  it('should apply updates and return updated task summary', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    const targetTask = {
      init: vi.fn().mockResolvedValue(undefined),
      updateTask: vi.fn().mockResolvedValue({
        id: 'task-1',
        name: 'Renamed task',
        state: 'DONE',
        archived: true,
        pinned: false,
        autonomyMode: 'guided',
        agentProfileId: 'profile-1',
        provider: 'anthropic',
        model: 'claude-sonnet',
      }),
    };
    mockProject.getTask.mockReturnValue(targetTask);
    mockProject.resolveAgentProfile.mockReturnValue({ id: 'profile-1' });

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute(
      {
        taskId: 'task-1',
        name: 'Renamed task',
        state: 'DONE',
        archived: true,
        pinned: false,
        autonomyMode: 'guided',
        agentProfileId: 'profile-1',
        modelId: 'anthropic/claude-sonnet',
      },
      { toolCallId: 'tool-call-123' },
    );

    expect(targetTask.init).toHaveBeenCalled();
    expect(targetTask.updateTask).toHaveBeenCalledWith({
      name: 'Renamed task',
      state: 'DONE',
      archived: true,
      pinned: false,
      autonomyMode: 'guided',
      agentProfileId: 'profile-1',
      provider: 'anthropic',
      model: 'claude-sonnet',
      mainModel: 'anthropic/claude-sonnet',
    });
    expect(result).toEqual({
      id: 'task-1',
      name: 'Renamed task',
      state: 'DONE',
      archived: true,
      pinned: false,
      autonomyMode: 'guided',
      agentProfileId: 'profile-1',
      provider: 'anthropic',
      model: 'claude-sonnet',
    });
  });

  it('should reject lifecycle-managed states', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    mockProject.getTask.mockReturnValue({ init: vi.fn(), updateTask: vi.fn() });

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'task-1', state: 'IN_PROGRESS' }, { toolCallId: 'tool-call-123' });

    expect(result).toContain('Cannot set state manually to IN_PROGRESS');
  });

  it('should return error with valid states for unknown state', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    mockProject.getTask.mockReturnValue({ init: vi.fn(), updateTask: vi.fn() });

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'task-1', state: 'BOGUS' }, { toolCallId: 'tool-call-123' });

    expect(result).toContain('Invalid state "BOGUS"');
    expect(result).toContain('CUSTOM_STATE');
  });

  it('should return error when agent profile is not found', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    mockProject.getTask.mockReturnValue({ init: vi.fn(), updateTask: vi.fn() });
    mockProject.resolveAgentProfile.mockReturnValue(null);

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'task-1', agentProfileId: 'missing-profile' }, { toolCallId: 'tool-call-123' });

    expect(result).toBe("Agent profile 'missing-profile' not found. Available profiles: ");
  });

  it('should return error for invalid model ID format', async () => {
    const { ApprovalManager } = await import('../approval-manager');
    vi.spyOn(ApprovalManager.prototype, 'handleToolApproval').mockResolvedValue([true, undefined] as never);

    mockProject.getTask.mockReturnValue({ init: vi.fn(), updateTask: vi.fn() });

    const updateTaskTool = getUpdateTaskTool();
    const result = await updateTaskTool.execute({ taskId: 'task-1', modelId: 'invalid-model' }, { toolCallId: 'tool-call-123' });

    expect(result).toBe('Invalid model ID "invalid-model". Use the format "provider/model".');
  });
});
