import fs from 'fs/promises';

const INPUT_HISTORY_LIMIT = 100;
const READ_CHUNK_SIZE = 64 * 1024;

export const readInputHistory = async (historyPath: string): Promise<string[]> => {
  const file = await fs.open(historyPath, 'r');

  try {
    const history = new Set<string>();
    let inputLines: string[] = [];
    let pending = Buffer.alloc(0);
    let position = (await file.stat()).size;

    const finishInput = () => {
      const input = inputLines.reverse().join('\n').trim();
      if (input) {
        history.add(input);
      }
      inputLines = [];
    };

    const processLine = (line: string) => {
      if (line.startsWith('# ')) {
        finishInput();
      } else if (line.startsWith('+')) {
        inputLines.push(line.substring(1));
      }
    };

    while (position > 0 && history.size < INPUT_HISTORY_LIMIT) {
      const length = Math.min(READ_CHUNK_SIZE, position);
      position -= length;
      const chunk = Buffer.allocUnsafe(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await file.read(chunk, filled, length - filled, position + filled);
        if (bytesRead === 0) {
          break;
        }
        filled += bytesRead;
      }

      const buffer = Buffer.concat([chunk.subarray(0, filled), pending]);
      let end = buffer.length;
      for (let index = buffer.length - 1; index >= 0; index--) {
        if (buffer[index] === 10) {
          processLine(buffer.toString('utf8', index + 1, end));
          end = index;
          if (history.size === INPUT_HISTORY_LIMIT) {
            return [...history];
          }
        }
      }
      pending = buffer.subarray(0, end);
    }

    processLine(pending.toString('utf8'));
    finishInput();
    return [...history];
  } finally {
    await file.close();
  }
};
