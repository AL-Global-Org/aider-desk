import { expect, it, vi } from 'vitest';

import { TerminalManager } from '../terminal-manager';

import type { EventManager } from '@/events';

const pty = vi.hoisted(() => ({
  onData: vi.fn<(listener: (data: string) => void) => void>(),
  onExit: vi.fn<(listener: (event: { exitCode: number }) => void) => void>(),
  kill: vi.fn(),
}));
vi.mock('@homebridge/node-pty-prebuilt-multiarch', () => ({ spawn: () => pty }));
vi.mock('@/logger');

it('numbers live PTY output and buffer snapshots on the same per-terminal sequence', async () => {
  const sendTerminalData = vi.fn();
  const manager = new TerminalManager({ sendTerminalData } as unknown as EventManager);
  const first = await manager.createTerminal('/project', '/project', 'task-1');
  const second = await manager.createTerminal('/project', '/project', 'task-2');
  const output = pty.onData.mock.calls[0][0];
  output('prompt');
  const snapshot = manager.getTerminalBuffer(first);
  output('command');
  expect(snapshot).toEqual({ exists: true, data: 'prompt', sequence: 1 });
  expect(sendTerminalData).toHaveBeenLastCalledWith(expect.objectContaining({ terminalId: first, data: 'command', sequence: 2 }));
  expect(manager.getTerminalBuffer(first)).toEqual({ exists: true, data: 'promptcommand', sequence: 2 });
  expect(manager.getTerminalBuffer(second)).toEqual({ exists: true, data: '', sequence: 0 });
});

it('transfers a live terminal to the task that unpins it for events and cleanup', async () => {
  const sendTerminalData = vi.fn();
  const sendTerminalExit = vi.fn();
  const manager = new TerminalManager({ sendTerminalData, sendTerminalExit } as unknown as EventManager);
  const terminalId = await manager.createTerminal('/project', '/project', 'task-1');
  const output = pty.onData.mock.lastCall![0];
  const exit = pty.onExit.mock.lastCall![0];

  manager.setTerminalPinned(terminalId, true, 'task-1');
  manager.closeTerminalsForTask('task-1');
  expect(pty.kill).not.toHaveBeenCalled();

  manager.setTerminalPinned(terminalId, false, 'task-2');
  manager.closeTerminalsForTask('task-1');
  expect(pty.kill).not.toHaveBeenCalled();
  expect(manager.getTerminalForTask('task-2')?.id).toBe(terminalId);
  output('command');
  expect(sendTerminalData).toHaveBeenCalledWith(expect.objectContaining({ terminalId, taskId: 'task-2' }));

  manager.closeTerminalsForTask('task-2');
  expect(pty.kill).toHaveBeenCalledOnce();
  exit({ exitCode: 0 });
  expect(sendTerminalExit).toHaveBeenCalledWith(expect.objectContaining({ terminalId, taskId: 'task-2' }));
});
