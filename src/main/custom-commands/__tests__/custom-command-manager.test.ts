import { describe, expect, it, vi } from 'vitest';

import { CustomCommandManager } from '../custom-command-manager';

import type { Project } from '@/project';
import type { EventManager } from '@/events';
import type { ExtensionManager } from '@/extensions';
import type { Store } from '@/store';

import { execWithShellPath } from '@/utils/shell';

vi.mock('@/utils/shell', () => ({ execWithShellPath: vi.fn() }));
vi.mock('@/logger', () => ({ default: { info: vi.fn(), error: vi.fn() } }));
vi.mock('@/constants', () => ({ AIDER_DESK_COMMANDS_DIR: 'commands', AIDER_DESK_HOME_DIR: '/mock' }));

describe('CustomCommandManager', () => {
  it('runs ! lines with the shell PATH in the task directory and preserves execution limits', async () => {
    const manager = new CustomCommandManager({ baseDir: '/project' } as Project, {} as EventManager, {} as ExtensionManager, {} as Store);
    vi.mocked(execWithShellPath).mockResolvedValue({ stdout: '11.0.0', stderr: '' });

    const result = await manager.processCommandTemplate({ name: 'version', description: '', arguments: [], template: '!npm --version' }, [], '/task');

    expect(execWithShellPath).toHaveBeenCalledWith('npm --version', { cwd: '/task', timeout: 30000, maxBuffer: 10 * 1024 * 1024 });
    expect(result).toContain('11.0.0');
  });
});
