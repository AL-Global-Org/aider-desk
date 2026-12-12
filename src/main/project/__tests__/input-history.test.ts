import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readInputHistory } from '../input-history';

const formatInput = (input: string) => `\n# 2026-11-17T00:00:00.000Z\n+${input.replace(/\n/g, '\n+')}\n`;

describe('readInputHistory', () => {
  let directory: string;
  let historyPath: string;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aiderdesk-input-history-'));
    historyPath = path.join(directory, '.aider.input.history');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(directory, { recursive: true, force: true });
  });

  it('returns an empty history for an empty file', async () => {
    await fs.writeFile(historyPath, '');

    expect(await readInputHistory(historyPath)).toEqual([]);
  });

  it('keeps only the newest occurrence of each trimmed, non-empty input', async () => {
    const inputs = ['first', ' repeated ', 'second', '', '  ', 'repeated', 'third'];
    const content = inputs.map(formatInput).join('');
    await fs.writeFile(historyPath, content);

    expect(await readInputHistory(historyPath)).toEqual(['third', 'repeated', 'second', 'first']);
    expect(await fs.readFile(historyPath, 'utf8')).toBe(content);
  });

  it('limits the result to the latest 100 unique inputs rather than the latest 100 records', async () => {
    const inputs = Array.from({ length: 150 }, (_, index) => `input ${index}`);
    await fs.writeFile(historyPath, [...inputs, ...Array<string>(120).fill('input 149')].map(formatInput).join(''));

    expect(await readInputHistory(historyPath)).toEqual(inputs.slice(-100).reverse());
  });

  it('preserves multiline inputs including blank lines and history-like text', async () => {
    const input = 'first line\n\n# not a timestamp\n+plus\n  indented line\nlast line';
    await fs.writeFile(historyPath, [input, 'newest'].map(formatInput).join(''));

    expect(await readInputHistory(historyPath)).toEqual(['newest', input]);
  });

  it('handles a first entry without a header and a last entry without a trailing newline', async () => {
    await fs.writeFile(historyPath, '+first\n+second\n# timestamp\n+last');

    expect(await readInputHistory(historyPath)).toEqual(['last', 'first\nsecond']);
  });

  it('ignores non-history lines', async () => {
    await fs.writeFile(historyPath, 'ignored\n# timestamp\n+input\nignored again\n');

    expect(await readInputHistory(historyPath)).toEqual(['input']);
  });

  it('preserves UTF-8 characters and long multiline entries across chunk boundaries', async () => {
    const input = `${'🌍你好é'.repeat(20000)}\n\n${'second line\n'.repeat(10000)}end`;
    await fs.writeFile(historyPath, ['oldest', input, 'newest'].map(formatInput).join(''));

    expect(await readInputHistory(historyPath)).toEqual(['newest', input, 'oldest']);
  });

  it('stops reading once 100 unique inputs are found and closes the file', async () => {
    const inputs = Array.from({ length: 150 }, (_, index) => `input ${index}`);
    await fs.writeFile(historyPath, formatInput('old input'.repeat(100000)) + inputs.map(formatInput).join(''));
    const file = await fs.open(historyPath, 'r');
    const read = vi.spyOn(file, 'read');
    const close = vi.spyOn(file, 'close');
    vi.spyOn(fs, 'open').mockResolvedValue(file);

    expect(await readInputHistory(historyPath)).toEqual(inputs.slice(-100).reverse());
    expect(read).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledOnce();
  });

  it('closes the file when reading fails', async () => {
    await fs.writeFile(historyPath, formatInput('input'));
    const file = await fs.open(historyPath, 'r');
    vi.spyOn(file, 'read').mockRejectedValue(new Error('Read failed'));
    const close = vi.spyOn(file, 'close');
    vi.spyOn(fs, 'open').mockResolvedValue(file);

    await expect(readInputHistory(historyPath)).rejects.toThrow('Read failed');
    expect(close).toHaveBeenCalledOnce();
  });

  it('rejects a missing file so the project can handle the error', async () => {
    await expect(readInputHistory(historyPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
