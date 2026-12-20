import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolData, ToolInputChunkData } from '@common/types';

import { useTaskToolHandlers } from '../useTaskToolHandlers';

import { createMockApi } from '@/__tests__/mocks/api';
import { useApi } from '@/contexts/ApiContext';
import { updateTaskState, useTaskStore } from '@/stores/taskStore';

vi.mock('@/contexts/ApiContext', () => ({ useApi: vi.fn() }));

const metadata = { baseDir: '/project', taskId: 'task', serverName: 'power', toolName: 'file_write' };
const messages = () => useTaskStore.getState().taskMessagesMap.get(metadata.taskId);

describe('useTaskToolHandlers incremental arguments', () => {
  let onChunk: (data: ToolInputChunkData) => void;
  let onTool: (data: ToolData) => void;

  beforeEach(() => {
    const api = createMockApi();
    vi.mocked(useApi).mockReturnValue(api);
    vi.mocked(api.addToolInputChunkListener).mockImplementation((_baseDir, _taskId, callback) => {
      onChunk = callback;
      return vi.fn();
    });
    vi.mocked(api.addToolListener).mockImplementation((_baseDir, _taskId, callback) => {
      onTool = callback;
      return vi.fn();
    });
    useTaskStore.getState().unloadTask(metadata.taskId);
    updateTaskState(metadata.taskId, { loaded: true });
    renderHook(() => useTaskToolHandlers(metadata.baseDir, metadata.taskId));
  });

  it('reconstructs interleaved calls without mutating previously rendered previews', async () => {
    const first = { ...metadata, toolCallId: 'first', isComplete: false };
    const second = { ...metadata, toolCallId: 'second', isComplete: false };
    act(() => {
      onChunk({ ...first, partialArgs: {} });
      onChunk({ ...first, argsDelta: { set: { filePath: 'a', content: 'one' } } });
      onChunk({ ...second, argsDelta: { set: { content: 'other' } } });
    });
    await waitFor(() => expect(messages()).toHaveLength(2));
    const before = messages()?.[0];
    act(() => {
      onChunk({ ...first, argsDelta: { set: { filePath: 'b' }, append: { content: ' two' } } });
      onChunk({ ...second, argsDelta: { append: { content: ' call' } } });
      onChunk({ ...first, argsDelta: {}, isComplete: true });
    });
    await waitFor(() => expect(messages()?.[0]).toMatchObject({ args: { filePath: 'b', content: 'one two' }, isStreaming: false }));
    expect(messages()?.[1]).toMatchObject({ args: { content: 'other call' }, isStreaming: true });
    expect(before).toMatchObject({ args: { filePath: 'a', content: 'one' }, isStreaming: true });
  });

  it('replaces stale previews with a snapshot on reconnect and treats the actual tool call as authoritative', async () => {
    const chunk = { ...metadata, toolCallId: 'call', isComplete: false };
    act(() => {
      onChunk({ ...chunk, partialArgs: { stale: true, content: 'a' } });
      onChunk({ ...chunk, partialArgs: { content: 'abcdef' } });
      onChunk({ ...chunk, argsDelta: { append: { content: 'g' } }, isComplete: true });
    });
    await waitFor(() => expect(messages()?.[0]).toMatchObject({ args: { content: 'abcdefg' }, isStreaming: false }));
    expect(messages()?.[0]).not.toHaveProperty('args.stale');
    act(() => {
      onTool({ ...metadata, type: 'tool', id: 'call', args: { content: 'corrected' }, response: 'done', finished: true });
    });
    await waitFor(() => expect(messages()?.[0]).toMatchObject({ args: { content: 'corrected' }, content: 'done', finished: true, isStreaming: false }));
    expect(messages()).toHaveLength(1);
  });
});
