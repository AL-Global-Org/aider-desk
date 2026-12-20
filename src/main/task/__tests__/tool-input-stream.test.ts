import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TOOL_INPUT_FLUSH_INTERVAL_MS, ToolInputStream } from '../tool-input-stream';

import type { ToolInputChunkData } from '@common/types';
import type { Socket } from 'socket.io';
import type { WindowManager } from '@/window-manager';

import { EventManager } from '@/events/event-manager';

vi.mock('@/logger');

const metadata = { baseDir: '/project', taskId: 'task', toolCallId: 'call', serverName: 'power', toolName: 'file_write' };
const tick = () => vi.advanceTimersByTimeAsync(TOOL_INPUT_FLUSH_INTERVAL_MS);

const subscribe = (manager: EventManager, id: string, toolInputDeltas = false) => {
  const chunks: ToolInputChunkData[] = [];
  const socket = { id, emit: (_type: string, event: { data: ToolInputChunkData }) => chunks.push(event.data) } as unknown as Socket;
  manager.subscribe(socket, { eventTypes: ['tool-input-chunk'], toolInputDeltas });
  return chunks;
};

describe('ToolInputStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces updates, appends only new text and does not repeat unchanged fields or idle ticks', async () => {
    const send = vi.fn();
    const stream = new ToolInputStream(metadata, send);
    expect(send.mock.calls[0][0]).toEqual({ ...metadata, partialArgs: {}, isComplete: false });
    stream.append('{"filePath":"a.ts",');
    stream.append('"content":"one');
    expect(send).toHaveBeenCalledTimes(1);
    await tick();
    expect(send.mock.calls[1][1].delta).toEqual({ set: { filePath: 'a.ts', content: 'one' } });
    await tick();
    expect(vi.getTimerCount()).toBe(0);
    stream.append(' two"');
    await tick();
    expect(send.mock.calls[2][1].delta).toEqual({ append: { content: ' two' } });
    stream.append('}');
    await tick();
    expect(send).toHaveBeenCalledTimes(3);
    await stream.finish();
    expect(send.mock.calls[3][0]).toMatchObject({ isComplete: true, partialArgs: { filePath: 'a.ts', content: 'one two' } });
    expect(send.mock.calls[3][1].delta).toEqual({});
  });

  it('replaces corrected fields and changed structured values, including the last pending update', async () => {
    const send = vi.fn();
    const stream = new ToolInputStream(metadata, send);
    stream.append('{"path":"old","options":{"flags":[1');
    await tick();
    stream.append(',2]},"path":"new","overwrite":false}');
    await stream.finish();
    expect(send.mock.calls[2][1].delta).toEqual({ set: { path: 'new', options: { flags: [1, 2] }, overwrite: false } });
    expect(send.mock.calls[2][0].isComplete).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('completes once even with malformed input and ignores later deltas', async () => {
    const send = vi.fn();
    const stream = new ToolInputStream(metadata, send);
    stream.append('not json');
    await tick();
    await stream.finish();
    await stream.finish();
    stream.append('ignored');
    await tick();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toMatchObject({ isComplete: true, partialArgs: {} });
  });

  it('discards pending and in-flight work on cancellation without affecting another call', async () => {
    const send = vi.fn();
    const first = new ToolInputStream(metadata, send);
    const second = new ToolInputStream({ ...metadata, toolCallId: 'second' }, send);
    first.append('{"content":"cancelled');
    vi.advanceTimersByTime(TOOL_INPUT_FLUSH_INTERVAL_MS);
    first.append(' too');
    first.cancel();
    second.append('{"content":"kept"}');
    await second.finish();
    await tick();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][0]).toMatchObject({ toolCallId: 'second', partialArgs: { content: 'kept' }, isComplete: true });
  });

  it('keeps serialized preview traffic proportional to the generated file rather than the sum of its prefixes', async () => {
    const manager = new EventManager();
    const browser = subscribe(manager, 'browser', true);
    const legacy = subscribe(manager, 'legacy');
    const stream = new ToolInputStream(metadata, manager.sendToolInputChunk.bind(manager));
    const block = 'x'.repeat(1024);
    stream.append('{"filePath":"a.ts","content":"');
    for (let index = 0; index < 100; index++) {
      stream.append(block);
      await tick();
    }
    stream.append('"}');
    await stream.finish();
    const bytes = (chunks: ToolInputChunkData[]) =>
      chunks.reduce((sum, data) => sum + Buffer.byteLength(JSON.stringify({ type: 'tool-input-chunk', data })), 0);
    expect(browser).toHaveLength(102);
    expect(legacy.at(-1)?.partialArgs).toEqual({ filePath: 'a.ts', content: block.repeat(100) });
    expect(bytes(browser)).toBeLessThan(150 * 1024);
    expect(bytes(browser)).toBeLessThan(bytes(legacy) / 30);
  });

  it('sends a fresh baseline when opening a background task and resumes deltas after it', async () => {
    const manager = new EventManager();
    const browser = subscribe(manager, 'browser', true);
    const stream = new ToolInputStream(metadata, manager.sendToolInputChunk.bind(manager));
    stream.append('{"filePath":"a.ts","content":"first');
    await tick();
    stream.requestSnapshot();
    stream.append(' second');
    await tick();
    expect(browser.at(-1)?.partialArgs).toEqual({ filePath: 'a.ts', content: 'first second' });
    stream.append(' third');
    await tick();
    expect(browser.at(-1)?.argsDelta).toEqual({ append: { content: ' third' } });
    stream.requestSnapshot();
    await stream.finish();
    expect(browser.at(-1)).toMatchObject({ isComplete: true, partialArgs: { filePath: 'a.ts', content: 'first second third' } });
  });

  it('does not send a stale preview after the final flush', async () => {
    const send = vi.fn();
    const stream = new ToolInputStream(metadata, send);
    stream.append('{"content":"part');
    vi.advanceTimersByTime(TOOL_INPUT_FLUSH_INTERVAL_MS);
    stream.append('ial"}');
    await stream.finish();
    await tick();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toMatchObject({ isComplete: true, partialArgs: { content: 'partial' } });
  });

  it('uses deltas for IPC and opted-in sockets, snapshots on reconnect and full arguments for legacy sockets and SSE replay', async () => {
    const ipc = vi.fn();
    const webContents = { mainFrame: {}, isDestroyed: () => false, isCrashed: () => false, send: ipc };
    const manager = new EventManager({ getAllWindows: () => [{ isDestroyed: () => false, webContents }] } as unknown as WindowManager);
    const browser = subscribe(manager, 'browser', true);
    const legacy = subscribe(manager, 'legacy');
    const sse = vi.fn();
    manager.subscribeSSE('cli', sse);
    const stream = new ToolInputStream(metadata, manager.sendToolInputChunk.bind(manager));
    stream.append('{"content":"abc');
    await tick();
    stream.append('def');
    await tick();
    expect(browser[2].partialArgs).toBeUndefined();
    expect(browser[2].argsDelta).toEqual({ append: { content: 'def' } });
    expect(ipc).toHaveBeenLastCalledWith('tool-input-chunk', browser[2]);
    webContents.mainFrame = {};
    const reconnected = subscribe(manager, 'browser', true);
    stream.append('ghi');
    await tick();
    expect(reconnected[0].partialArgs).toEqual({ content: 'abcdefghi' });
    expect(ipc).toHaveBeenLastCalledWith('tool-input-chunk', reconnected[0]);
    stream.append('j"}');
    await stream.finish();
    expect(reconnected[1]).toMatchObject({ isComplete: true, argsDelta: { append: { content: 'j' } } });
    expect(legacy.map((chunk) => chunk.partialArgs)).toEqual([
      {},
      { content: 'abc' },
      { content: 'abcdef' },
      { content: 'abcdefghi' },
      { content: 'abcdefghij' },
    ]);
    const replay = vi.fn();
    manager.subscribeSSE('replay', replay, true);
    expect(replay.mock.calls).toEqual(sse.mock.calls);
    expect(sse.mock.calls.map(([event]) => event.data)).toEqual(legacy);
  });
});
