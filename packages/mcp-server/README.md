# @aiderdesk/mcp-server

MCP server that exposes [AiderDesk](https://aiderdesk.dev)'s functionality to external MCP-compatible clients (like Claude Desktop, Cursor, etc.).

## Installation

```bash
npm install -g @aiderdesk/mcp-server
```

Or run directly without installing:

```bash
npx @aiderdesk/mcp-server /path/to/project
```

## Usage

Add the following configuration to your MCP client settings:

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

### Arguments

- **Command Argument 1** (required): Project directory path.

### Environment Variables

- `AIDER_DESK_API_BASE_URL` — Base URL of the running AiderDesk API (default: `http://localhost:24337/api`).

### Requirements

AiderDesk must be running for the MCP server to communicate with it. `wait_for_task` requires AiderDesk `>= 0.97.0`.

## Available Tools

| Tool | Description |
|------|-------------|
| `list_projects` | List open projects in AiderDesk. |
| `list_agent_profiles` | List available agent profiles. |
| `list_tasks` | List tasks with filtering and pagination. |
| `create_task` | Create a task. `wait_for_finish` includes the run’s context messages in `messages`. |
| `get_task` | Get detailed task information (state, context files, message count). |
| `delete_task` | Permanently delete a task. |
| `wait_for_task` | Wait until a task finishes, needs plan/tool approval, asks a question, errors, is interrupted, or is deleted. |
| `get_task_message` | Get a single message from a task's conversation history. |
| `get_context_messages` | Get a task's conversation history with pagination. |
| `search_task` | Semantic search within a task's conversation history. |
| `add_context_file` | Add a file to a task's context. |
| `drop_context_file` | Remove a file from a task's context. |
| `get_context_files` | List files currently in a task's context. |
| `get_addable_files` | List project files available to be added to the context. |
| `get_updated_files` | List files changed during a task. |
| `run_prompt` | Run a prompt or resume a task. With a prompt, `wait_for_finish` returns an array of context messages including tool calls and results. |
| `interrupt_task` | Interrupt a running task. |
| `answer_question` | Answer a question asked by a running task. |
| `clear_context` | Clear a task's context messages. |

Most task and context tools accept an optional `projectDir` parameter to operate on a different open project; they default to the project directory passed as the server's first argument.

Synchronous `run_prompt` and `create_task` results omit SDK `providerOptions` and replace inline user images with `[Image omitted]`. Stored messages are unchanged.

### Waiting for Background Tasks

Use `wait_for_task` after starting a task with `executionMode: "run_in_background"` (or resuming a task) instead of polling `get_task` repeatedly. It blocks until one of the following statuses occurs:

- `finished` — the run completed (includes `lastMessage` preview, `lastMessageIndex` for `get_task_message`, and `changedFilesCount`).
- `plan_approval_needed` — the agent paused for plan approval in Guided mode (includes `lastMessage` preview, `lastMessageIndex`, and `changedFilesCount`).
- `question_asked` — the agent asked a question (includes `question` details; respond with `answer_question`).
- `tool_approval_needed` — the agent paused for tool approval in Manual mode (includes `question` details; respond with `answer_question`).
- `error` — the run failed (includes `error`).
- `interrupted` — the task was interrupted.
- `task_deleted` — the task was deleted or no longer exists.
- `still_running` — `timeoutSeconds` (default `50`) elapsed with no status change; call `wait_for_task` again to keep waiting.

## Development

```bash
# Build
npm run build --workspace=packages/mcp-server

# Type check
npm run typecheck --workspace=packages/mcp-server
```

## License

MIT
