---
title: AiderDesk as MCP Server
description: Learn how to use AiderDesk as a Model Context Protocol (MCP) server to integrate with other MCP-compatible clients.
---

AiderDesk can be used as a Model Context Protocol (MCP) server, allowing other MCP-compatible clients (like Claude Desktop, Cursor, etc.) to interact with AiderDesk's core functionalities.

## Configuration

The MCP server is available as an npm package: [`@aiderdesk/mcp-server`](https://www.npmjs.com/package/@aiderdesk/mcp-server). Add the following configuration to your MCP client settings:

```json
{
  "mcpServers": {
    "aider-desk": {
      "command": "npx",
      "args": ["-y", "@aiderdesk/mcp-server", "/path/to/project"],
      "env": {
        "AIDER_DESK_API_BASE_URL": "http://localhost:24337/api"
      }
    }
  }
}
```

Replace `/path/to/project` with the absolute path to your project directory.

If you prefer to install it globally instead of using `npx`:

```bash
npm install -g @aiderdesk/mcp-server
```

Then use this configuration:

```json
{
  "mcpServers": {
    "aider-desk": {
      "command": "aider-desk-mcp-server",
      "args": ["/path/to/project"],
      "env": {
        "AIDER_DESK_API_BASE_URL": "http://localhost:24337/api"
      }
    }
  }
}
```

## Arguments & Environment

- **Command Argument 1:** Project directory path. Tasks and context tools default to this project.
- **`AIDER_DESK_API_BASE_URL`:** Base URL of the running AiderDesk API (default: `http://localhost:24337/api`).

## Multi-Project Support

The server can work with all projects open in AiderDesk, not just the one it was started for. Most task and context tools accept an optional `projectDir` parameter to operate on a different project. Use **`list_projects`** to discover the available project directories.

## Available Tools via MCP

The server exposes these tools to MCP clients:

### Projects & Agents

- `list_projects`: List open projects in AiderDesk.
- `list_agent_profiles`: List available agent profiles (provider, model, and execution settings) that can be used when delegating work.

### Task Management

- `list_tasks`: List tasks in the project, sorted by most recently updated. Supports pagination (`offset`, `limit`) and filters: `state`, `createdAfter`/`createdBefore`, `updatedAfter`/`updatedBefore`, `nameQuery`, `parentId` (use `null` for top-level tasks), `workingMode`, `archived`, `pinned`, `provider`, `model`, and `agentProfileId`.
- `create_task`: Create a new task, optionally with an initial prompt and execution settings (`agentProfileId`, `modelId`, `mode`, `autonomyMode`, `worktree`, `executionMode`). With `executionMode: wait_for_finish` or `run_in_background`, the task runs immediately after creation. `wait_for_finish` includes the ordered context messages in `messages`.
- `get_task`: Get detailed information about a task — state, message count, context files, todo items, working mode.
- `delete_task`: Permanently delete a task, including its conversation history. This action cannot be undone.

### Context Files

- `add_context_file`: Add a file to a task's context. Requires `taskId`.
- `drop_context_file`: Remove a file from a task's context. Requires `taskId`.
- `get_context_files`: List files currently in a task's context. Requires `taskId`.
- `get_addable_files`: List project files available to add to a task's context. Requires `taskId`.
- `get_updated_files`: List files that were changed during a task. Requires `taskId`.

### Conversation History

- `get_task_message`: Get a single message from a task's conversation history. Supports negative indexing (e.g., `-1` for last message). Requires `taskId`.
- `get_context_messages`: Get conversation messages for a task with pagination. Supports negative offset (e.g., `-1` for last message, `-5` for last 5). Requires `taskId`.
- `search_task`: Semantic search within a task's conversation history — useful for finding relevant prior work. Requires `taskId`.

### Prompt Execution

- `run_prompt`: Run a prompt within an existing task (with `executionMode: wait_for_finish` or `run_in_background`), or omit the prompt to resume the task. Mode can be `code`, `ask`, `architect`, `context`, or `agent`. With a prompt and `wait_for_finish`, the result is an array of context messages, including tool calls and results.
- `interrupt_task`: Send an interrupt signal to a currently running task. Requires `taskId`.
- `answer_question`: Answer a question asked by a running task (e.g., a background task waiting for input). Requires `taskId`.
- `clear_context`: Clear the conversation context of a task. Requires `taskId`.

Synchronous `run_prompt` and `create_task` results omit SDK `providerOptions` and replace inline user images with `[Image omitted]`. Stored messages are unchanged.

## Typical Workflow

1. **`list_projects`** — discover open projects (optional; tools default to the configured project).
2. **`list_tasks`** — discover existing tasks and their IDs, or find relevant past work with **`search_task`**.
3. **`create_task`** — create a new task if needed; pass a `prompt` and `executionMode: run_in_background` to start the work right away.
4. **`get_context_files`** / **`add_context_file`** — make sure the relevant files are in context.
5. **`run_prompt`** — execute the coding task (foreground or background).
6. **`get_updated_files`** — review the changes made.

## Orchestrating from Other AI Clients

The MCP server makes AiderDesk usable as an execution backend for orchestrating agents in external clients (like Claude Desktop, Claude Code, or Cursor). A typical delegation flow:

1. Create a task with an initial prompt and `executionMode: run_in_background` (optionally with `autonomyMode: autonomous` and a specific `agentProfileId`).
2. Poll the task with **`get_task`** to check its state.
3. If the task asks a question, respond with **`answer_question`**; interrupt with **`interrupt_task`** if needed.
4. Once finished, review the result with **`get_task_message`** or **`get_context_messages`**, and inspect changed files with **`get_updated_files`**.

## Requirements

**Note:** AiderDesk must be running for its MCP server to be accessible.
