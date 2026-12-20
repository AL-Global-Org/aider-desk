import { ToolInputArgsDelta, ToolInputChunkData } from '@common/types';
import { parsePartialJson } from 'ai';
import { isEqual } from 'lodash';

export const TOOL_INPUT_FLUSH_INTERVAL_MS = 50;

export type ToolInputChange = {
  previous: ToolInputChunkData;
  delta: ToolInputArgsDelta;
};

const isArgsObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const getArgsDelta = (previous: unknown, next: unknown): ToolInputArgsDelta | undefined => {
  if (!isArgsObject(previous) || !isArgsObject(next) || Object.keys(previous).some((key) => !Object.hasOwn(next, key))) {
    return undefined;
  }

  const delta: ToolInputArgsDelta = {};
  for (const [key, value] of Object.entries(next)) {
    const before = previous[key];
    if (typeof value === 'string' && typeof before === 'string' && value.startsWith(before)) {
      if (value.length > before.length) {
        (delta.append ??= Object.create(null))[key] = value.slice(before.length);
      }
    } else if (!isEqual(value, before)) {
      (delta.set ??= Object.create(null))[key] = value;
    }
  }
  return delta;
};

export class ToolInputStream {
  private snapshot: ToolInputChunkData;
  private input = '';
  private parsedLength = 0;
  private timer?: NodeJS.Timeout;
  private snapshotRequested = false;
  private finished = false;
  private cancelled = false;

  constructor(
    metadata: Omit<ToolInputChunkData, 'partialArgs' | 'argsDelta' | 'isComplete'>,
    private readonly send: (data: ToolInputChunkData, change?: ToolInputChange) => void,
  ) {
    this.snapshot = { ...metadata, partialArgs: {}, isComplete: false };
    this.send(this.snapshot);
  }

  requestSnapshot(): void {
    this.snapshotRequested = true;
  }

  append(delta: string): void {
    if (this.finished || this.cancelled || !delta) {
      return;
    }
    this.input += delta;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.flush(false);
    }, TOOL_INPUT_FLUSH_INTERVAL_MS);
  }

  async finish(): Promise<void> {
    if (this.finished || this.cancelled) {
      return;
    }
    this.finished = true;
    clearTimeout(this.timer);
    await this.flush(true);
  }

  cancel(): void {
    this.cancelled = true;
    clearTimeout(this.timer);
  }

  private async flush(isComplete: boolean): Promise<void> {
    const input = this.input;
    let partialArgs = this.snapshot.partialArgs;
    if (input.length > this.parsedLength) {
      try {
        const result = await parsePartialJson(input);
        if (result.state !== 'failed-parse' && result.state !== 'undefined-input') {
          partialArgs = result.value;
        }
      } catch {
        // Keep the last valid preview until the authoritative tool call arrives.
      }
    }

    if (this.cancelled || (!isComplete && (this.finished || input.length <= this.parsedLength))) {
      return;
    }
    this.parsedLength = input.length;
    const previous = this.snapshot;
    let delta: ToolInputArgsDelta | undefined;
    if (!this.snapshotRequested) {
      delta = getArgsDelta(previous.partialArgs, partialArgs);
      const unchanged = delta ? !delta.set && !delta.append : isEqual(previous.partialArgs, partialArgs);
      if (unchanged && !isComplete) {
        return;
      }
    }
    this.snapshotRequested = false;
    this.snapshot = { ...previous, partialArgs, isComplete };
    this.send(this.snapshot, delta && { previous, delta });
  }
}
