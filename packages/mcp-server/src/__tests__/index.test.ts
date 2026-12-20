import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';

import { server } from '../index';

vi.mock('axios');

const mockedAxios = vi.mocked(axios);

const getTool = (name: string) => {
  // @ts-expect-error - accessing private/protected property for verification
  return server._registeredTools[name];
};

describe('AiderDesk MCP Server', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should be initialized with correct metadata', () => {
    // @ts-expect-error - accessing private/protected property for verification
    const serverInfo = server.server._serverInfo;
    expect(serverInfo.name).toBe('aider-desk-mcp-server');
    expect(serverInfo.version).toBe('0.4.0');
  });

  it('should have all 19 tools registered', () => {
    // @ts-expect-error - accessing private/protected property for verification
    const registeredTools = server._registeredTools;
    const toolNames = Object.keys(registeredTools);

    expect(toolNames).toContain('list_projects');
    expect(toolNames).toContain('list_agent_profiles');
    expect(toolNames).toContain('list_tasks');
    expect(toolNames).toContain('create_task');
    expect(toolNames).toContain('get_task');
    expect(toolNames).toContain('delete_task');
    expect(toolNames).toContain('wait_for_task');
    expect(toolNames).toContain('add_context_file');
    expect(toolNames).toContain('drop_context_file');
    expect(toolNames).toContain('get_context_files');
    expect(toolNames).toContain('get_addable_files');
    expect(toolNames).toContain('get_updated_files');
    expect(toolNames).toContain('get_task_message');
    expect(toolNames).toContain('get_context_messages');
    expect(toolNames).toContain('search_task');
    expect(toolNames).toContain('run_prompt');
    expect(toolNames).toContain('interrupt_task');
    expect(toolNames).toContain('answer_question');
    expect(toolNames).toContain('clear_context');
  });

  // --- Project management ---

  it('list_projects should call GET /projects', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { baseDir: '/home/user/project-a', active: true },
        { baseDir: '/home/user/project-b', active: false },
      ],
    });

    const result = await getTool('list_projects').handler({});

    expect(mockedAxios.get).toHaveBeenCalledWith(expect.stringContaining('/projects'));
    expect(JSON.parse(result.content[0].text)).toEqual([
      { baseDir: '/home/user/project-a', active: true },
      { baseDir: '/home/user/project-b', active: false },
    ]);
  });

  it('list_agent_profiles should call GET /agent-profiles', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { id: 'p1', name: 'coder', provider: 'anthropic', model: 'claude-sonnet-4' },
        { id: 'p2', name: 'reviewer', provider: 'openai', model: 'gpt-4o', projectDir: '/home/user/project-a' },
      ],
    });

    const result = await getTool('list_agent_profiles').handler({});

    expect(mockedAxios.get).toHaveBeenCalledWith(expect.stringContaining('/agent-profiles'));
    expect(JSON.parse(result.content[0].text)).toEqual([
      { id: 'p1', name: 'coder', provider: 'anthropic', model: 'claude-sonnet-4' },
      { id: 'p2', name: 'reviewer', provider: 'openai', model: 'gpt-4o', projectDir: '/home/user/project-a' },
    ]);
  });

  // --- Task management ---

  it('list_tasks should call GET /project/tasks with pagination and sorting', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { id: '1', name: 'Old', updatedAt: '2025-01-01T00:00:00Z' },
        { id: '2', name: 'New', updatedAt: '2025-06-01T00:00:00Z' },
      ],
    });

    const result = await getTool('list_tasks').handler({ offset: 0, limit: 1 });

    expect(mockedAxios.get).toHaveBeenCalledWith(expect.stringContaining('/project/tasks'), expect.objectContaining({ params: { projectDir: '.' } }));
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.total).toBe(2);
    expect(parsed.tasks[0].name).toBe('New');
    expect(parsed.tasks).toHaveLength(1);
  });

  it('list_tasks should filter by state and name query', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { id: '1', name: 'Fix login', state: 'DONE', updatedAt: '2025-01-01T00:00:00Z' },
        { id: '2', name: 'Fix signup', state: 'IN_PROGRESS', updatedAt: '2025-06-01T00:00:00Z' },
        { id: '3', name: 'Refactor', state: 'IN_PROGRESS', updatedAt: '2025-05-01T00:00:00Z' },
      ],
    });

    const result = await getTool('list_tasks').handler({ state: 'IN_PROGRESS', nameQuery: 'fix' });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.total).toBe(1);
    expect(parsed.tasks[0].id).toBe('2');
  });

  it('list_tasks should filter top-level tasks with null parentId', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: [
        { id: '1', name: 'Parent', updatedAt: '2025-01-01T00:00:00Z' },
        { id: '2', name: 'Child', parentId: '1', updatedAt: '2025-06-01T00:00:00Z' },
      ],
    });

    const result = await getTool('list_tasks').handler({ parentId: null });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.total).toBe(1);
    expect(parsed.tasks[0].id).toBe('1');
  });

  it('list_tasks should accept an explicit projectDir', async () => {
    mockedAxios.get.mockResolvedValueOnce({ data: [] });

    const _result = await getTool('list_tasks').handler({ projectDir: '/other/project' });

    expect(mockedAxios.get).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks'),
      expect.objectContaining({ params: { projectDir: '/other/project' } }),
    );
  });

  it('create_task should POST to /project/tasks/new', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'abc', name: 'My Task' } });

    const result = await getTool('create_task').handler({ name: 'My Task' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks/new'),
      expect.objectContaining({ projectDir: '.', name: 'My Task', activate: true }),
    );
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.id).toBe('abc');
    expect(parsed.result).toBe('Task created successfully');
  });

  it('create_task should pass modelId and worktree to task creation', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'abc', name: 'My Task' } });

    const _result = await getTool('create_task').handler({ name: 'My Task', modelId: 'anthropic/claude-sonnet-4', worktree: true });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks/new'),
      expect.objectContaining({ model: 'anthropic/claude-sonnet-4', workingMode: 'worktree' }),
    );
  });

  it('create_task should save the prompt without executing when executionMode is create_only', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'abc', name: 'My Task' } }).mockResolvedValueOnce({ data: { message: 'Prompt saved successfully' } });

    const result = await getTool('create_task').handler({ name: 'My Task', prompt: 'Do the work' });

    expect(mockedAxios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/save-prompt'),
      expect.objectContaining({ projectDir: '.', taskId: 'abc', prompt: 'Do the work' }),
    );
    expect(JSON.parse(result.content[0].text).result).toBe('Task created successfully');
  });

  it('create_task should run the prompt and wait when executionMode is wait_for_finish', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { id: 'abc', name: 'My Task' } }).mockResolvedValueOnce({ data: [{ role: 'assistant', content: 'done' }] });

    const result = await getTool('create_task').handler({ prompt: 'Do the work', executionMode: 'wait_for_finish' });

    expect(mockedAxios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/run-prompt'),
      expect.objectContaining({ projectDir: '.', taskId: 'abc', prompt: 'Do the work', executionMode: 'wait_for_finish' }),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.result).toBe('Task has been created and executed successfully');
    expect(parsed.messages).toEqual([{ role: 'assistant', content: 'done' }]);
  });

  it('create_task should run the prompt in background when executionMode is run_in_background', async () => {
    mockedAxios.post
      .mockResolvedValueOnce({ data: { id: 'abc', name: 'My Task' } })
      .mockResolvedValueOnce({ status: 202, data: { taskId: 'abc', requestId: 'req-1' } });

    const result = await getTool('create_task').handler({ prompt: 'Do the work', executionMode: 'run_in_background' });

    expect(mockedAxios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/run-prompt'),
      expect.objectContaining({ executionMode: 'run_in_background' }),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(JSON.parse(result.content[0].text).result).toBe('Task created and started in the background');
  });

  it('create_task should reject missing prompt for background execution', async () => {
    const result = await getTool('create_task').handler({ executionMode: 'run_in_background' });

    expect(result.content[0].text).toBe('prompt is required when executionMode is wait_for_finish or run_in_background');
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  it('get_task should return task summary with message count and metadata', async () => {
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        messages: [{ role: 'user' }, { role: 'assistant' }],
        files: [{ path: 'src/index.ts', readOnly: false }],
        todoItems: [{ text: 'todo' }],
        workingMode: 'local',
        question: null,
      },
    });
    mockedAxios.get.mockResolvedValueOnce({
      data: [{ id: 'task-1', name: 'My Task', state: 'IN_PROGRESS', workingMode: 'local' }],
    });

    const result = await getTool('get_task').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(expect.stringContaining('/project/tasks/load'), expect.objectContaining({ projectDir: '.', id: 'task-1' }));
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.messages).toBe(2);
    expect(parsed.contextFiles).toHaveLength(1);
    expect(parsed.todoItems).toBe(1);
    expect(parsed.state).toBe('IN_PROGRESS');
    expect(parsed.name).toBe('My Task');
  });

  it('delete_task should POST to /project/tasks/delete', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'Task deleted' } });

    const result = await getTool('delete_task').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(expect.stringContaining('/project/tasks/delete'), expect.objectContaining({ projectDir: '.', id: 'task-1' }));
    expect(JSON.parse(result.content[0].text)).toEqual({ message: 'Task deleted' });
  });

  // --- Context file tools (now with taskId) ---

  it('add_context_file should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'File added to context' } });

    const result = await getTool('add_context_file').handler({ taskId: 'task-1', path: 'test.txt', readOnly: false });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/add-context-file'),
      expect.objectContaining({ taskId: 'task-1', path: 'test.txt', readOnly: false, projectDir: '.' }),
    );
    expect(JSON.parse(result.content[0].text)).toEqual({ message: 'File added to context' });
  });

  it('drop_context_file should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'File dropped from context' } });

    const _result = await getTool('drop_context_file').handler({ taskId: 'task-1', path: 'test.txt' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/drop-context-file'),
      expect.objectContaining({ taskId: 'task-1', path: 'test.txt', projectDir: '.' }),
    );
  });

  it('get_context_files should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: [{ path: 'test.txt', readOnly: false }] });

    const _result = await getTool('get_context_files').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/get-context-files'),
      expect.objectContaining({ taskId: 'task-1', projectDir: '.' }),
    );
  });

  it('get_addable_files should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: ['other.txt'] });

    const _result = await getTool('get_addable_files').handler({ taskId: 'task-1', searchRegex: '.*' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/get-addable-files'),
      expect.objectContaining({ taskId: 'task-1', searchRegex: '.*', projectDir: '.' }),
    );
  });

  it('get_updated_files should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: [{ path: 'modified.ts' }] });

    const _result = await getTool('get_updated_files').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/get-updated-files'),
      expect.objectContaining({ taskId: 'task-1', projectDir: '.' }),
    );
  });

  // --- Context messages ---

  it('get_task_message should return a single message by index', async () => {
    const messages = Array.from({ length: 5 }, (_, i) => ({ role: 'user', content: `msg-${i}` }));
    mockedAxios.post.mockResolvedValueOnce({ data: { messages } });

    const result = await getTool('get_task_message').handler({ taskId: 'task-1', messageIndex: 2 });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.index).toBe(2);
    expect(parsed.originalIndex).toBe(2);
    expect(parsed.content).toBe('msg-2');
  });

  it('get_task_message should support negative indexing from the end', async () => {
    const messages = Array.from({ length: 5 }, (_, i) => ({ role: 'user', content: `msg-${i}` }));
    mockedAxios.post.mockResolvedValueOnce({ data: { messages } });

    const result = await getTool('get_task_message').handler({ taskId: 'task-1', messageIndex: -1 });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.index).toBe(4);
    expect(parsed.originalIndex).toBe(-1);
    expect(parsed.content).toBe('msg-4');
  });

  it('get_task_message should report out-of-range indices', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { messages: [{ role: 'user', content: 'only' }] } });

    const result = await getTool('get_task_message').handler({ taskId: 'task-1', messageIndex: 5 });

    expect(result.content[0].text).toContain('Message index 5 out of range. Task has 1 messages');
  });

  it('get_context_messages should paginate with positive offset', async () => {
    const messages = Array.from({ length: 10 }, (_, i) => ({ role: 'user', content: `msg-${i}` }));
    mockedAxios.post.mockResolvedValueOnce({ data: { messages } });

    const result = await getTool('get_context_messages').handler({ taskId: 'task-1', offset: 2, limit: 3 });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.total).toBe(10);
    expect(parsed.offset).toBe(2);
    expect(parsed.messages).toHaveLength(3);
    expect(parsed.messages[0].index).toBe(2);
    expect(parsed.messages[0].content).toBe('msg-2');
  });

  it('get_context_messages should support negative offset from end', async () => {
    const messages = Array.from({ length: 10 }, (_, i) => ({ role: 'user', content: `msg-${i}` }));
    mockedAxios.post.mockResolvedValueOnce({ data: { messages } });

    const result = await getTool('get_context_messages').handler({ taskId: 'task-1', offset: -3 });

    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.total).toBe(10);
    expect(parsed.offset).toBe(7);
    expect(parsed.messages).toHaveLength(3);
    expect(parsed.messages[0].index).toBe(7);
    expect(parsed.messages[2].content).toBe('msg-9');
  });

  it('search_task should POST to /project/tasks/search', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { results: 'found: relevant snippet' } });

    const result = await getTool('search_task').handler({ taskId: 'task-1', query: 'refactor +utils' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks/search'),
      expect.objectContaining({ projectDir: '.', taskId: 'task-1', query: 'refactor +utils' }),
    );
    expect(result.content[0].text).toBe('found: relevant snippet');
  });

  // --- Prompt tools ---

  it('run_prompt should include taskId and return structured messages in order', async () => {
    const messages = [
      { id: 'user', role: 'user', content: 'hello' },
      { id: 'call', role: 'assistant', content: [{ type: 'tool-call', toolName: 'read', toolCallId: '1', input: {} }] },
      { id: 'result', role: 'tool', content: [{ type: 'tool-result', toolName: 'read', toolCallId: '1', output: { type: 'text', value: 'hello' } }] },
      { id: 'reply', role: 'assistant', content: 'done' },
    ];
    mockedAxios.post.mockResolvedValueOnce({ data: messages });

    const result = await getTool('run_prompt').handler({ taskId: 'task-1', prompt: 'hello', mode: 'agent' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/run-prompt'),
      expect.objectContaining({ taskId: 'task-1', prompt: 'hello', mode: 'agent', projectDir: '.', executionMode: 'wait_for_finish' }),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(JSON.parse(result.content[0].text)).toEqual(messages);
  });

  it('run_prompt should run in background when executionMode is run_in_background', async () => {
    mockedAxios.post.mockResolvedValueOnce({ status: 202, data: { taskId: 'task-1', requestId: 'req-1' } });

    const result = await getTool('run_prompt').handler({ taskId: 'task-1', prompt: 'hello', executionMode: 'run_in_background' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/run-prompt'),
      expect.objectContaining({ executionMode: 'run_in_background' }),
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
    expect(JSON.parse(result.content[0].text).result).toBe('Task has been started in the background');
  });

  it('run_prompt should resume the task when prompt is omitted', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'Task resumed' } });

    const result = await getTool('run_prompt').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/resume-task'),
      expect.objectContaining({ projectDir: '.', taskId: 'task-1' }),
    );
    expect(JSON.parse(result.content[0].text)).toEqual({ message: 'Task resumed' });
  });

  it('interrupt_task should POST to /project/interrupt', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'Interrupt signal sent' } });

    const result = await getTool('interrupt_task').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/interrupt'),
      expect.objectContaining({ projectDir: '.', taskId: 'task-1' }),
    );
    expect(JSON.parse(result.content[0].text)).toEqual({ message: 'Interrupt signal sent' });
  });

  it('answer_question should POST to /project/answer-question', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'Answer submitted' } });

    const result = await getTool('answer_question').handler({ taskId: 'task-1', answer: 'Use TypeScript' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/answer-question'),
      expect.objectContaining({ projectDir: '.', taskId: 'task-1', answer: 'Use TypeScript' }),
    );
    expect(JSON.parse(result.content[0].text)).toEqual({ message: 'Answer submitted' });
  });

  it('clear_context should include taskId in request', async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { message: 'Context cleared' } });

    const _result = await getTool('clear_context').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/clear-context'),
      expect.objectContaining({ taskId: 'task-1', projectDir: '.' }),
    );
  });

  // --- Error handling ---

  it('should handle API errors gracefully', async () => {
    mockedAxios.post.mockRejectedValueOnce({ message: 'API Error' });

    const result = await getTool('run_prompt').handler({ taskId: 'task-1', prompt: 'hello', mode: 'ask' });

    expect(result.content[0].text).toBe('API Error');
  });

  it('should stringify error response data', async () => {
    mockedAxios.post.mockRejectedValueOnce({
      response: { data: { error: 'Not found' } },
      message: 'Request failed',
    });

    const result = await getTool('run_prompt').handler({ taskId: 'task-1', prompt: 'hello', mode: 'ask' });

    expect(result.content[0].text).toBe(JSON.stringify({ error: 'Not found' }));
  });

  // --- wait_for_task ---

  it('wait_for_task should call POST /project/tasks/wait with default timeoutSeconds of 50', async () => {
    const waitResponse = {
      status: 'finished',
      taskId: 'task-1',
      taskName: 'Implement feature',
      projectDir: '.',
      agentProfileId: 'coder',
      taskState: 'READY_FOR_REVIEW',
      timestamp: '2026-01-01T00:00:00.000Z',
      lastMessage: 'Done implementing',
      lastMessageIndex: 3,
      changedFilesCount: 2,
    };
    mockedAxios.post.mockResolvedValueOnce({ data: waitResponse });

    const result = await getTool('wait_for_task').handler({ taskId: 'task-1' });

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks/wait'),
      {
        projectDir: '.',
        taskId: 'task-1',
        timeoutSeconds: 50,
      },
      undefined,
    );
    expect(JSON.parse(result.content[0].text)).toEqual(waitResponse);
  });

  it('wait_for_task should forward custom projectDir, timeoutSeconds, and AbortSignal', async () => {
    const controller = new AbortController();
    mockedAxios.post.mockResolvedValueOnce({
      data: { status: 'plan_approval_needed', taskId: 'task-1', projectDir: '/other/project' },
    });

    const result = await getTool('wait_for_task').handler(
      { taskId: 'task-1', projectDir: '/other/project', timeoutSeconds: 120 },
      { signal: controller.signal },
    );

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('/project/tasks/wait'),
      {
        projectDir: '/other/project',
        taskId: 'task-1',
        timeoutSeconds: 120,
      },
      { signal: controller.signal },
    );
    expect(JSON.parse(result.content[0].text)).toEqual({
      status: 'plan_approval_needed',
      taskId: 'task-1',
      projectDir: '/other/project',
    });
  });

  it('wait_for_task should return a clear upgrade message on 404 from older servers', async () => {
    mockedAxios.post.mockRejectedValueOnce({
      response: { status: 404, data: 'Cannot POST /api/project/tasks/wait' },
    });

    const result = await getTool('wait_for_task').handler({ taskId: 'task-1' });

    expect(result.content[0].text).toContain('upgrade AiderDesk to >= 0.97.0');
  });

  it('wait_for_task should send progress heartbeats when progressToken is provided', async () => {
    vi.useFakeTimers();
    try {
      let resolvePost!: (value: { data: object }) => void;
      mockedAxios.post.mockReturnValueOnce(
        new Promise((resolve) => {
          resolvePost = resolve;
        }) as never,
      );
      const sendNotification = vi.fn().mockResolvedValue(undefined);

      const pending = getTool('wait_for_task').handler({ taskId: 'task-1' }, { _meta: { progressToken: 'tok-1' }, sendNotification });

      await vi.advanceTimersByTimeAsync(30_000);
      expect(sendNotification).toHaveBeenCalledTimes(2);
      expect(sendNotification).toHaveBeenNthCalledWith(1, {
        method: 'notifications/progress',
        params: { progressToken: 'tok-1', progress: 1, message: 'Waiting for task...' },
      });

      resolvePost({ data: { status: 'finished', taskId: 'task-1' } });
      const result = await pending;
      expect(JSON.parse(result.content[0].text)).toEqual({ status: 'finished', taskId: 'task-1' });

      await vi.advanceTimersByTimeAsync(30_000);
      expect(sendNotification).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
