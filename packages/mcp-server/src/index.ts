#!/usr/bin/env node
/* eslint-disable func-style,@typescript-eslint/no-explicit-any */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import axios from 'axios';
import { z } from 'zod';

const projectDir = process.argv[2] || '.';

const AIDER_DESK_API_BASE_URL = process.env.AIDER_DESK_API_BASE_URL || 'http://localhost:24337/api';

// eslint-disable-next-line no-console
console.error(`Using AiderDesk API at: ${AIDER_DESK_API_BASE_URL} for project directory: ${projectDir}`);

export const server = new McpServer({
  name: 'aider-desk-mcp-server',
  version: '0.4.0',
});

const DEFAULT_WAIT_TIMEOUT_SECONDS = 50;
const PROGRESS_HEARTBEAT_INTERVAL_MS = 15_000;

function formatResponse(data: any): string {
  if (typeof data === 'string') {
    return data;
  }
  return JSON.stringify(data);
}

function formatError(error: any): string {
  if (error.response?.data) {
    return typeof error.response.data === 'string' ? error.response.data : JSON.stringify(error.response.data);
  }
  return error.message;
}

const projectDirSchema = z
  .string()
  .optional()
  .describe(
    `Optional project directory. Defaults to the project this server was started for (${projectDir}). Use list_projects to discover available project directories.`,
  );

const taskIdSchema = z.string().describe('The ID of the task to operate on. Use list_tasks to find available task IDs.');

const stateSchema = z
  .string()
  .optional()
  .describe(
    'Filter tasks by state. Built-in states: TODO, READY_FOR_IMPLEMENTATION, IN_PROGRESS, INTERRUPTED, DELEGATED, MORE_INFO_NEEDED, READY_FOR_REVIEW, DONE.',
  );

const dateSchema = (description: string) => z.string().optional().describe(description);

const autonomyModeSchema = z
  .enum(['manual', 'guided', 'autonomous'])
  .optional()
  .describe(
    'Controls user intervention. "manual" asks for tool and plan approvals; "guided" auto-approves tools but requires plan approval; "autonomous" proceeds without tool or plan approval pauses.',
  );

// --- Project management tools ---

server.tool(
  'list_projects',
  'List open projects in AiderDesk. Use this to discover project directories for other tools that accept a projectDir parameter.',
  {},
  async () => {
    try {
      const response = await axios.get(`${AIDER_DESK_API_BASE_URL}/projects`);
      const result = (response.data as any[]).map((p) => ({
        baseDir: p.baseDir,
        active: Boolean(p.active),
      }));
      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'list_agent_profiles',
  'List available agent profiles in AiderDesk. Agent profiles define how tasks are executed (provider, model, tools). Use an id in create_task or run_prompt when delegating work.',
  {},
  async () => {
    try {
      const response = await axios.get(`${AIDER_DESK_API_BASE_URL}/agent-profiles`);
      const result = (response.data as any[]).map((p) => ({
        id: p.id,
        name: p.name,
        provider: p.provider,
        model: p.model,
        ...(p.projectDir && { projectDir: p.projectDir }),
      }));
      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

// --- Task management tools ---

server.tool(
  'list_tasks',
  'List tasks in the AiderDesk project, sorted by most recently updated first. Use this to discover task IDs. Supports filtering by state, dates, name, and task hierarchy.',
  {
    projectDir: projectDirSchema,
    offset: z.number().optional().describe('Number of tasks to skip for pagination (default: 0)'),
    limit: z.number().optional().describe('Maximum number of tasks to return'),
    state: stateSchema,
    createdAfter: dateSchema('Include tasks created at or after this date or ISO 8601 timestamp'),
    createdBefore: dateSchema('Include tasks created at or before this date or ISO 8601 timestamp'),
    updatedAfter: dateSchema('Include tasks updated at or after this date or ISO 8601 timestamp'),
    updatedBefore: dateSchema('Include tasks updated at or before this date or ISO 8601 timestamp'),
    workingMode: z.enum(['local', 'worktree']).optional().describe('Filter tasks by working mode'),
    archived: z.boolean().optional().describe('Filter tasks by archived status'),
    pinned: z.boolean().optional().describe('Filter tasks by pinned status'),
    parentId: z.string().nullable().optional().describe('Filter by parent task ID; use null for top-level tasks'),
    nameQuery: z.string().optional().describe('Case-insensitive substring to match in task names'),
    agentProfileId: z.string().optional().describe('Filter tasks by agent profile ID'),
    provider: z.string().optional().describe('Filter tasks by model provider'),
    model: z.string().optional().describe('Filter tasks by model'),
  },
  async (params) => {
    try {
      const response = await axios.get(`${AIDER_DESK_API_BASE_URL}/project/tasks`, {
        params: { projectDir: params.projectDir ?? projectDir },
      });

      let tasks: any[] = response.data;

      const createdAfterTime = params.createdAfter ? Date.parse(params.createdAfter) : undefined;
      const createdBeforeTime = params.createdBefore ? Date.parse(params.createdBefore) : undefined;
      const updatedAfterTime = params.updatedAfter ? Date.parse(params.updatedAfter) : undefined;
      const updatedBeforeTime = params.updatedBefore ? Date.parse(params.updatedBefore) : undefined;
      const normalizedNameQuery = params.nameQuery?.toLocaleLowerCase();

      tasks = tasks.filter((t) => {
        const createdAt = t.createdAt ? Date.parse(t.createdAt) : undefined;
        const updatedAt = t.updatedAt ? Date.parse(t.updatedAt) : undefined;

        return (
          (!params.state || t.state === params.state) &&
          (createdAfterTime === undefined || (createdAt !== undefined && createdAt >= createdAfterTime)) &&
          (createdBeforeTime === undefined || (createdAt !== undefined && createdAt <= createdBeforeTime)) &&
          (updatedAfterTime === undefined || (updatedAt !== undefined && updatedAt >= updatedAfterTime)) &&
          (updatedBeforeTime === undefined || (updatedAt !== undefined && updatedAt <= updatedBeforeTime)) &&
          (!params.workingMode || t.workingMode === params.workingMode) &&
          (params.archived === undefined || Boolean(t.archived) === params.archived) &&
          (params.pinned === undefined || Boolean(t.pinned) === params.pinned) &&
          (params.parentId === undefined || (params.parentId === null ? t.parentId == null : t.parentId === params.parentId)) &&
          (!normalizedNameQuery || t.name.toLocaleLowerCase().includes(normalizedNameQuery)) &&
          (!params.agentProfileId || t.agentProfileId === params.agentProfileId) &&
          (!params.provider || t.provider === params.provider) &&
          (!params.model || t.model === params.model)
        );
      });

      tasks.sort((a, b) => {
        const dateA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const dateB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return dateB - dateA;
      });

      const offset = Math.max(0, params.offset ?? 0);
      const limit = params.limit ?? tasks.length;
      const paginated = tasks.slice(offset, offset + limit);

      const result = paginated.map((t) => {
        const subtaskIds = tasks.filter((subtask) => subtask.parentId === t.id).map((s) => s.id);
        return {
          id: t.id,
          name: t.name,
          state: t.state,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
          ...(t.parentId && { parentId: t.parentId }),
          ...(subtaskIds.length > 0 && { subtaskIds }),
          ...(t.workingMode !== undefined && { workingMode: t.workingMode }),
          ...(t.archived !== undefined && { archived: t.archived }),
          ...(t.pinned !== undefined && { pinned: t.pinned }),
          ...(t.provider !== undefined && { provider: t.provider }),
          ...(t.model !== undefined && { model: t.model }),
          ...(t.agentProfileId !== undefined && { agentProfileId: t.agentProfileId }),
        };
      });

      return { content: [{ type: 'text', text: formatResponse({ total: tasks.length, offset, limit, tasks: result }) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'create_task',
  'Create a new task in the AiderDesk project. Optionally provide an initial prompt and executionMode to immediately run the task (e.g. delegate coding work). Returns the new task ID and name.',
  {
    projectDir: projectDirSchema,
    prompt: z.string().optional().describe('The initial prompt for the new task. Required when executionMode is wait_for_finish or run_in_background.'),
    name: z.string().optional().describe('Optional concise name for the new task. If omitted, a default name will be generated.'),
    agentProfileId: z
      .string()
      .optional()
      .describe(
        'Optional agent profile ID or name to execute the task with. Use list_agent_profiles to discover available agents. Use only when explicitly requested by the user.',
      ),
    modelId: z
      .string()
      .optional()
      .describe('Optional model ID in the format `provider/model` to use for the task. Use only when explicitly requested by the user.'),
    mode: z
      .string()
      .optional()
      .describe('Optional mode to use for the task (e.g. "code", "ask", "architect", "context", "agent"). Use only when explicitly requested by the user.'),
    autonomyMode: autonomyModeSchema,
    worktree: z
      .boolean()
      .optional()
      .describe(
        'Controls the working mode of the new task. If true, the task runs in a new git worktree; if false, it runs locally. Omit to use the project default. Use only when explicitly requested by the user.',
      ),
    activate: z.boolean().optional().describe('Whether to make the new task the active one in the AiderDesk UI. Default: true.'),
    executionMode: z
      .enum(['create_only', 'wait_for_finish', 'run_in_background'])
      .optional()
      .describe(
        'How to run the new task. create_only (default): only create the task and save the initial prompt without executing it. wait_for_finish: create the task, run the prompt, and return the ordered context messages in the messages field. run_in_background: create the task, run the prompt, and return right away.',
      ),
  },
  async (params) => {
    try {
      const resolvedProjectDir = params.projectDir ?? projectDir;
      const executionMode = params.executionMode ?? 'create_only';
      const activate = params.activate ?? true;

      if (executionMode !== 'create_only' && !params.prompt) {
        return { content: [{ type: 'text', text: 'prompt is required when executionMode is wait_for_finish or run_in_background' }] };
      }

      const createResponse = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/new`, {
        projectDir: resolvedProjectDir,
        name: params.name,
        activate,
        ...(params.agentProfileId !== undefined && { agentProfileId: params.agentProfileId }),
        ...(params.modelId !== undefined && { model: params.modelId }),
        ...(params.autonomyMode !== undefined && { autonomyMode: params.autonomyMode }),
        ...(params.worktree !== undefined && { workingMode: params.worktree ? 'worktree' : 'local' }),
        ...(params.mode !== undefined && { mode: params.mode }),
      });

      const newTask = createResponse.data;

      if (executionMode === 'create_only') {
        if (params.prompt) {
          await axios.post(`${AIDER_DESK_API_BASE_URL}/save-prompt`, {
            projectDir: resolvedProjectDir,
            taskId: newTask.id,
            prompt: params.prompt,
          });
        }
        return {
          content: [{ type: 'text', text: formatResponse({ ...newTask, result: 'Task created successfully' }) }],
        };
      }

      const runResponse = await axios.post(
        `${AIDER_DESK_API_BASE_URL}/run-prompt`,
        {
          projectDir: resolvedProjectDir,
          taskId: newTask.id,
          prompt: params.prompt,
          executionMode,
          ...(params.mode !== undefined && { mode: params.mode }),
          ...(params.autonomyMode !== undefined && { autonomyMode: params.autonomyMode }),
        },
        { headers: { Accept: 'application/json' } },
      );

      const result =
        executionMode === 'wait_for_finish'
          ? { ...newTask, result: 'Task has been created and executed successfully', messages: runResponse.data }
          : { ...newTask, result: 'Task created and started in the background' };

      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'get_task',
  'Get detailed information about a specific task, including state, context files, and message count.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const resolvedProjectDir = params.projectDir ?? projectDir;

      const loadResponse = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/load`, {
        projectDir: resolvedProjectDir,
        id: params.taskId,
      });

      const taskData = loadResponse.data;

      let taskMetadata: any = null;
      try {
        const listResponse = await axios.get(`${AIDER_DESK_API_BASE_URL}/project/tasks`, {
          params: { projectDir: resolvedProjectDir },
        });
        taskMetadata = (listResponse.data as any[]).find((t) => t.id === params.taskId) ?? null;
      } catch {
        // Metadata is optional; task details are still returned without it
      }

      const result = {
        id: params.taskId,
        ...(taskMetadata && {
          name: taskMetadata.name,
          state: taskMetadata.state,
          createdAt: taskMetadata.createdAt,
          updatedAt: taskMetadata.updatedAt,
          ...(taskMetadata.parentId && { parentId: taskMetadata.parentId }),
          ...(taskMetadata.workingMode !== undefined && { workingMode: taskMetadata.workingMode }),
          ...(taskMetadata.archived !== undefined && { archived: taskMetadata.archived }),
          ...(taskMetadata.pinned !== undefined && { pinned: taskMetadata.pinned }),
          ...(taskMetadata.provider !== undefined && { provider: taskMetadata.provider }),
          ...(taskMetadata.model !== undefined && { model: taskMetadata.model }),
          ...(taskMetadata.agentProfileId !== undefined && { agentProfileId: taskMetadata.agentProfileId }),
        }),
        messages: taskData.messages?.length ?? 0,
        contextFiles: (taskData.files ?? []).map((f: any) => ({ path: f.path, readOnly: f.readOnly })),
        todoItems: taskData.todoItems?.length ?? 0,
        workingMode: taskData.workingMode,
        question: taskData.question ?? null,
      };

      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'delete_task',
  'Permanently delete a task in the AiderDesk project, including all its conversation history. This action cannot be undone.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/delete`, {
        projectDir: params.projectDir ?? projectDir,
        id: params.taskId,
      });
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'wait_for_task',
  'Wait until a running AiderDesk task finishes, needs plan or tool approval, asks a question, fails with an error, is interrupted, or is deleted. Returns immediately if the task already has an actionable state or is idle. Returns "still_running" if the timeout expires so you can call it again.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    timeoutSeconds: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Maximum seconds to wait before returning "still_running". Defaults to 50. Use 0 to wait indefinitely.'),
  },
  async (params, extra) => {
    const progressToken = extra?._meta?.progressToken;
    let progressTick = 0;
    const heartbeatTimer =
      progressToken !== undefined
        ? setInterval(() => {
            progressTick += 1;
            void extra
              .sendNotification({
                method: 'notifications/progress',
                params: {
                  progressToken,
                  progress: progressTick,
                  message: 'Waiting for task...',
                },
              })
              .catch(() => {});
          }, PROGRESS_HEARTBEAT_INTERVAL_MS)
        : undefined;

    try {
      const requestBody = {
        projectDir: params.projectDir ?? projectDir,
        taskId: params.taskId,
        timeoutSeconds: params.timeoutSeconds ?? DEFAULT_WAIT_TIMEOUT_SECONDS,
      };
      const requestConfig = extra?.signal ? { signal: extra.signal } : undefined;
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/wait`, requestBody, requestConfig);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      if (error.response?.status === 404) {
        return {
          content: [
            {
              type: 'text',
              text: 'The wait_for_task endpoint is not available on this AiderDesk server. Please upgrade AiderDesk to >= 0.97.0.',
            },
          ],
        };
      }
      return { content: [{ type: 'text', text: formatError(error) }] };
    } finally {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
      }
    }
  },
);

// --- Context file tools ---

server.tool(
  'add_context_file',
  'Add a file to the context of an AiderDesk task.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    path: z
      .string()
      .describe('File path to add to context. Relative to the project directory when not read-only. Absolute path should be used when read-only.'),
    readOnly: z.boolean().default(false).describe('Whether the file is read-only'),
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/add-context-file`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'drop_context_file',
  'Remove a file from the context of an AiderDesk task.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    path: z.string().describe('File path to remove from context'),
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/drop-context-file`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'get_context_files',
  'Get all files currently in the context for an AiderDesk task.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/get-context-files`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'get_addable_files',
  'Get files that can be added to the context for an AiderDesk task.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    searchRegex: z.string().optional().describe('Optional regex to filter addable files'),
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/get-addable-files`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'get_updated_files',
  'Get files that were changed (created, modified, or deleted) during an AiderDesk task.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/get-updated-files`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

// --- Context message tools ---

server.tool(
  'get_task_message',
  'Get a single message from the conversation history of an AiderDesk task. Cheaper than get_context_messages when you need just one message. Use negative numbers to count from the end: -1 for last message, -2 for second to last, etc.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    messageIndex: z
      .number()
      .describe('The index of the message to retrieve (0-based). Use negative numbers to count from the end: -1 for last message, -2 for second to last, etc.'),
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/load`, {
        projectDir: params.projectDir ?? projectDir,
        id: params.taskId,
      });

      const messages: any[] = response.data.messages ?? [];

      let actualIndex = params.messageIndex;
      if (params.messageIndex < 0) {
        actualIndex = messages.length + params.messageIndex;
      }

      if (actualIndex < 0 || actualIndex >= messages.length) {
        return {
          content: [
            {
              type: 'text',
              text: `Message index ${params.messageIndex} out of range. Task has ${messages.length} messages (0-${messages.length - 1}, or -1 to -${messages.length})`,
            },
          ],
        };
      }

      const message = messages[actualIndex];
      const result = {
        index: actualIndex,
        originalIndex: params.messageIndex,
        role: message.role,
        content: typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
        ...(message.usageReport && { usageReport: message.usageReport }),
      };

      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'get_context_messages',
  'Get context messages (conversation history) for an AiderDesk task with pagination. Use negative offset to retrieve messages from the end (e.g., -1 for the last message, -5 for the last 5).',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    offset: z.number().optional().describe('Number of messages to skip. Negative values count from the end (e.g., -1 = last message). Default: 0'),
    limit: z.number().optional().describe('Maximum number of messages to return'),
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/load`, {
        projectDir: params.projectDir ?? projectDir,
        id: params.taskId,
      });

      const messages: any[] = response.data.messages ?? [];
      const offset = params.offset ?? 0;
      const limit = params.limit ?? messages.length;

      let actualOffset: number;
      if (offset < 0) {
        actualOffset = Math.max(0, messages.length + offset);
      } else {
        actualOffset = offset;
      }

      const actualLimit = Math.max(0, limit);
      const sliced = messages.slice(actualOffset, actualOffset + actualLimit);

      const result = {
        total: messages.length,
        offset: actualOffset,
        limit: actualLimit,
        messages: sliced.map((msg, i) => ({
          index: actualOffset + i,
          role: msg.role,
          content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
          ...(msg.usageReport && { usageReport: msg.usageReport }),
        })),
      };

      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'search_task',
  'Search within the conversation history of an AiderDesk task using semantic search. Useful for finding relevant prior work or details in past tasks. Use + for important terms in the query.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    query: z.string().describe('Search query with Elasticsearch syntax. Use + for important terms.'),
    maxTokens: z.number().optional().describe('Maximum number of tokens to return in the search results. Default: 10000'),
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/tasks/search`, {
        projectDir: params.projectDir ?? projectDir,
        taskId: params.taskId,
        query: params.query,
        ...(params.maxTokens !== undefined && { maxTokens: params.maxTokens }),
      });
      return { content: [{ type: 'text', text: formatResponse(response.data.results ?? response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

// --- Prompt tools ---

server.tool(
  'run_prompt',
  'Run a prompt in an existing AiderDesk task, or resume the task without a new prompt. This is the main tool for interacting with AiderDesk. Make sure the necessary files are in context first.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    prompt: z.string().min(1).optional().describe('Optional new instructions. Omit to resume the existing task without adding a new prompt.'),
    mode: z
      .string()
      .optional()
      .describe(
        'Mode for the action: "code" for coding tasks, "ask" for questions, "architect" for planning, "context" to auto-identify files, or "agent" for autonomous agent mode.',
      ),
    autonomyMode: autonomyModeSchema,
    executionMode: z
      .enum(['wait_for_finish', 'run_in_background'])
      .optional()
      .describe(
        'wait_for_finish (default): with a prompt, return the ordered context messages, including tool calls and results. run_in_background: start execution and return immediately. Use with autonomyMode="autonomous" for unattended execution.',
      ),
  },
  async (params) => {
    try {
      const resolvedProjectDir = params.projectDir ?? projectDir;
      const executionMode = params.executionMode ?? 'wait_for_finish';

      if (params.prompt === undefined) {
        const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/resume-task`, {
          projectDir: resolvedProjectDir,
          taskId: params.taskId,
        });
        return { content: [{ type: 'text', text: formatResponse(response.data) }] };
      }

      const response = await axios.post(
        `${AIDER_DESK_API_BASE_URL}/run-prompt`,
        {
          projectDir: resolvedProjectDir,
          taskId: params.taskId,
          prompt: params.prompt,
          executionMode,
          ...(params.mode !== undefined && { mode: params.mode }),
          ...(params.autonomyMode !== undefined && { autonomyMode: params.autonomyMode }),
        },
        { headers: { Accept: 'application/json' } },
      );

      const result =
        executionMode === 'run_in_background' ? { taskId: params.taskId, result: 'Task has been started in the background', ...response.data } : response.data;

      return { content: [{ type: 'text', text: formatResponse(result) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'interrupt_task',
  'Interrupt a currently running AiderDesk task by sending an interrupt signal.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/interrupt`, {
        projectDir: params.projectDir ?? projectDir,
        taskId: params.taskId,
      });
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'answer_question',
  'Answer a question asked by a running AiderDesk task. Use when a background task asks a question and waits for an answer.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
    answer: z.string().min(1).describe('The answer to submit to the task'),
  },
  async (params) => {
    try {
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/answer-question`, {
        projectDir: params.projectDir ?? projectDir,
        taskId: params.taskId,
        answer: params.answer,
      });
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

server.tool(
  'clear_context',
  'Clear the context messages of an AiderDesk task. Useful when you want to start a new conversation with clean context.',
  {
    projectDir: projectDirSchema,
    taskId: taskIdSchema,
  },
  async (params) => {
    try {
      const requestParams = { ...params, projectDir: params.projectDir ?? projectDir };
      const response = await axios.post(`${AIDER_DESK_API_BASE_URL}/project/clear-context`, requestParams);
      return { content: [{ type: 'text', text: formatResponse(response.data) }] };
    } catch (error: any) {
      return { content: [{ type: 'text', text: formatError(error) }] };
    }
  },
);

// Start the server
export async function main() {
  // eslint-disable-next-line no-console
  console.log('Starting AiderDesk MCP server...');
  try {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    // eslint-disable-next-line no-console
    console.error('AiderDesk MCP server started on stdio');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Error during startup:', error);
    process.exit(1);
  }
}

if (process.env.AIDER_DESK_MCP_TESTING !== 'true') {
  main().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Fatal error in main():', error);
    process.exit(1);
  });
}
