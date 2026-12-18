import { spawn } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AgentBrowserExtension from '../index.ts';
import { buildSessionArgs, getDefaultSessionName } from '../session.ts';

const LEAVE_OUT_COMMANDS = new Set(['install', 'doctor', 'mcp', 'skills', 'upgrade']);

type MockChild = {
  stdout: { on: (event: string, cb: (chunk: Buffer) => void) => void };
  stderr: { on: (event: string, cb: (chunk: Buffer) => void) => void };
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  kill: () => void;
};

const spawnMock = vi.mocked(spawn);

let closeCallbacks: Array<(code: number) => void>;

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}));

const makeContext = (options: { projectDir?: string; taskId?: string } = {}) => ({
  getProjectDir: () => options.projectDir ?? '/home/u/Projects/demo',
  getTaskContext: () => (options.taskId ? { data: { id: options.taskId } } : null),
  log: () => {},
});

const runTool = async (toolName: string, input: Record<string, unknown>, context: ReturnType<typeof makeContext>) => {
  const extension = new AgentBrowserExtension();
  const tool = extension.getTools().find((t) => t.name === toolName);
  if (!tool) {
    throw new Error(`tool ${toolName} not found`);
  }
  closeCallbacks = [];
  const promise = tool.execute(input, undefined, context as never);
  await Promise.resolve();
  closeCallbacks.forEach((cb) => cb(0));
  return promise;
};

const getSessionArg = (callIndex = 0): string | undefined => {
  const args = spawnMock.mock.calls[callIndex]?.[1] as string[] | undefined;
  const sessionFlagIndex = args?.indexOf('--session') ?? -1;
  return sessionFlagIndex >= 0 ? args?.[sessionFlagIndex + 1] : undefined;
};

describe('getDefaultSessionName', () => {
  it('scopes the session to the task so two tasks in the same project never share one', () => {
    const projectDir = '/home/u/Projects/demo';
    const first = getDefaultSessionName(projectDir, { id: 'task-one' });
    const second = getDefaultSessionName(projectDir, { id: 'task-two' });
    expect(first).not.toBe(second);
    expect(first).toContain('task-one');
    expect(second).toContain('task-two');
  });

  it('is stable for the same task so commands within a task keep browser continuity', () => {
    const projectDir = '/home/u/Projects/demo';
    expect(getDefaultSessionName(projectDir, { id: '2b5d8ab5' })).toBe(getDefaultSessionName(projectDir, { id: '2b5d8ab5' }));
  });

  it('distinguishes same-named projects in different directories', () => {
    const first = getDefaultSessionName('/home/alice/demo', { id: 'task-1' });
    const second = getDefaultSessionName('/home/bob/demo', { id: 'task-1' });
    expect(first).not.toBe(second);
    expect(first).toContain('demo');
    expect(second).toContain('demo');
  });

  it('falls back to a stable project-scoped name when task identity is unavailable', () => {
    const projectDir = '/home/u/Projects/demo';
    expect(getDefaultSessionName(projectDir, null)).toBe(getDefaultSessionName(projectDir, null));
    expect(getDefaultSessionName(projectDir, null)).not.toContain('task-');
  });

  it('produces CLI-safe names for non-ASCII project and task identifiers', () => {
    const name = getDefaultSessionName('/home/u/Projects/mój projekt?', { id: 'task/../../x' });
    expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe('buildSessionArgs', () => {
  it('injects the session name into regular commands', () => {
    const args = buildSessionArgs(['open', 'https://example.com'], 'demo-task-1', LEAVE_OUT_COMMANDS);
    expect(args).toEqual(['--session', 'demo-task-1', 'open', 'https://example.com']);
  });

  it('leaves sessionless commands (install, doctor, mcp, skills, upgrade) untouched', () => {
    for (const command of LEAVE_OUT_COMMANDS) {
      expect(buildSessionArgs([command], 'demo-task-1', LEAVE_OUT_COMMANDS)).toEqual([command]);
    }
  });
});

describe('extension tools session wiring', () => {
  beforeEach(() => {
    spawnMock.mockImplementation(() => {
      const child: MockChild = {
        stdout: { on: () => {} },
        stderr: { on: () => {} },
        on: (event: string, cb: (...args: unknown[]) => void) => {
          if (event === 'close') {
            closeCallbacks.push(cb as (code: number) => void);
          }
        },
        kill: () => {},
      };
      return child as never;
    });
    vi.stubEnv('AGENT_BROWSER_BIN', process.execPath);
  });

  afterEach(() => {
    spawnMock.mockReset();
    vi.unstubAllEnvs();
  });

  it('runs execute commands with a session scoped to the current project and task', async () => {
    const context = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-1' });
    const result = await runTool('agent_browser_execute', { args: ['get', 'url'] }, context);
    expect(result.isError).toBeUndefined();
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(getSessionArg()).toBe(getDefaultSessionName('/home/u/Projects/demo', { id: 'task-1' }));
  });

  it('gives two tasks in the same project different session arguments', async () => {
    const contextA = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-a' });
    const contextB = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-b' });
    await runTool('agent_browser_execute', { args: ['get', 'url'] }, contextA);
    await runTool('agent_browser_execute', { args: ['get', 'url'] }, contextB);
    const sessionA = getSessionArg(0);
    const sessionB = getSessionArg(1);
    expect(sessionA).toBeTruthy();
    expect(sessionA).not.toBe(sessionB);
  });

  it('closes only the current task session, leaving other tasks alone', async () => {
    const contextA = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-a' });
    const contextB = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-b' });
    await runTool('agent_browser_close', {}, contextA);
    await runTool('agent_browser_close', {}, contextB);
    const closeA = getSessionArg(0);
    const closeB = getSessionArg(1);
    expect(closeA).toBe(getDefaultSessionName('/home/u/Projects/demo', { id: 'task-a' }));
    expect(closeA).not.toBe(closeB);
    expect(spawnMock.mock.calls[0][1]).toContain('close');
  });

  it('passes an explicit session through unchanged, overriding the task default', async () => {
    const context = makeContext({ projectDir: '/home/u/Projects/demo', taskId: 'task-1' });
    await runTool('agent_browser_execute', { args: ['get', 'url'], session: 'electron-cdp' }, context);
    expect(getSessionArg()).toBe('electron-cdp');
  });

  it('falls back to the project-scoped session when no task identity is available', async () => {
    const context = makeContext({ projectDir: '/home/u/Projects/demo' });
    await runTool('agent_browser_execute', { args: ['get', 'url'] }, context);
    expect(getSessionArg()).toBe(getDefaultSessionName('/home/u/Projects/demo', null));
  });
});
