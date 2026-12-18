import { createHash } from 'node:crypto';

const sanitize = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, '-') || 'unknown';

const shortHash = (value: string): string => createHash('sha1').update(value).digest('hex').slice(0, 8);

export const getDefaultSessionName = (projectDir: string, task: { id?: string } | null): string => {
  const projectName = sanitize(projectDir.split(/[\\/]/).filter(Boolean).pop() ?? '');
  const projectHash = shortHash(projectDir);
  const projectId = `${projectName}-${projectHash}`;
  const taskId = task?.id ? sanitize(task.id) : null;
  return taskId ? `${projectId}-task-${taskId}` : projectId;
};

export const buildSessionArgs = (args: string[], sessionName: string, leaveOutCommands: ReadonlySet<string>): string[] => {
  if (leaveOutCommands.has(args[0] ?? '')) {
    return [...args];
  }
  return ['--session', sessionName, ...args];
};
