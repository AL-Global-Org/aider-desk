import * as os from 'os';

import * as pty from '@homebridge/node-pty-prebuilt-multiarch';
import { v4 as uuidv4 } from 'uuid';

import type { TerminalBufferData } from '@common/types';

import logger from '@/logger';
import { TelemetryManager } from '@/telemetry';
import { EventManager } from '@/events';

const MAX_OUTPUT_BUFFER_LENGTH = 100_000;

export interface TerminalInstance {
  id: string;
  baseDir: string;
  taskId: string;
  pinned: boolean;
  ptyProcess: pty.IPty;
  cols: number;
  rows: number;
  outputBuffer: string;
  sequence: number;
}

export class TerminalManager {
  private terminals: Map<string, TerminalInstance> = new Map();

  constructor(
    private readonly eventManager: EventManager,
    private readonly telemetryManager?: TelemetryManager,
  ) {}

  private getShellCommand(): string {
    const platform = os.platform();

    if (platform === 'win32') {
      // Try PowerShell first, fallback to cmd
      return process.env.SHELL || 'powershell.exe';
    } else {
      // Unix-like systems (Linux, macOS)
      return process.env.SHELL || '/bin/bash';
    }
  }

  private getShellArgs(): string[] {
    const platform = os.platform();

    if (platform === 'win32') {
      const shell = this.getShellCommand();
      if (shell.includes('powershell')) {
        return ['-NoLogo'];
      }
      return [];
    }

    return [];
  }

  public async createTerminal(
    baseDir: string,
    taskDir: string,
    taskId: string,
    cols: number = 80,
    rows: number = 24,
    pinned: boolean = false,
  ): Promise<string> {
    const terminalId = uuidv4();

    try {
      const cwd = taskDir;
      const shell = this.getShellCommand();
      const args = this.getShellArgs();

      logger.info('Creating terminal:', { terminalId, baseDir, cwd, shell, args, cols, rows });

      const ptyProcess = pty.spawn(shell, args, {
        name: 'xterm-color',
        cols,
        rows,
        cwd,
        env: {
          ...process.env,
          TERM: 'xterm-256color',
        },
      });

      const terminal: TerminalInstance = {
        id: terminalId,
        baseDir,
        taskId,
        pinned,
        ptyProcess,
        cols,
        rows,
        outputBuffer: '',
        sequence: 0,
      };

      this.terminals.set(terminalId, terminal);

      // Handle data from terminal
      ptyProcess.onData((data) => {
        const trackedTerminal = this.terminals.get(terminalId);
        if (!trackedTerminal) {
          return;
        }
        trackedTerminal.outputBuffer = (trackedTerminal.outputBuffer + data).slice(-MAX_OUTPUT_BUFFER_LENGTH);
        trackedTerminal.sequence++;

        this.eventManager.sendTerminalData({
          sequence: trackedTerminal.sequence,
          terminalId,
          baseDir,
          taskId: trackedTerminal.taskId,
          data,
        });
      });

      // Handle terminal exit
      ptyProcess.onExit(({ exitCode, signal }) => {
        logger.info('Terminal exited:', { terminalId, exitCode, signal });
        this.terminals.delete(terminalId);
        this.eventManager.sendTerminalExit({
          terminalId,
          baseDir,
          taskId: terminal.taskId,
          exitCode,
          signal,
        });
      });

      logger.info('Terminal created successfully:', { terminalId, baseDir });

      // Capture telemetry event for terminal creation
      this.telemetryManager?.captureTerminalCreated();

      return terminalId;
    } catch (error) {
      this.terminals.delete(terminalId);
      logger.error('Failed to create terminal:', { baseDir, error });
      throw error;
    }
  }

  public writeToTerminal(terminalId: string, data: string): boolean {
    const terminal = this.terminals.get(terminalId);
    if (!terminal) {
      logger.warn('Terminal not found for write:', { terminalId });
      return false;
    }

    logger.debug('Writing to terminal:', { terminalId, data });

    try {
      terminal.ptyProcess.write(data);
      return true;
    } catch (error) {
      logger.error('Failed to write to terminal:', { terminalId, error });
      return false;
    }
  }

  public resizeTerminal(terminalId: string, cols: number, rows: number): boolean {
    const terminal = this.terminals.get(terminalId);
    if (!terminal) {
      logger.warn('Terminal not found for resize:', { terminalId });
      return false;
    }

    try {
      terminal.ptyProcess.resize(cols, rows);
      terminal.cols = cols;
      terminal.rows = rows;
      logger.debug('Terminal resized:', { terminalId, cols, rows });
      return true;
    } catch (error) {
      logger.error('Failed to resize terminal:', { terminalId, error });
      return false;
    }
  }

  public closeTerminal(terminalId: string): boolean {
    const terminal = this.terminals.get(terminalId);
    if (!terminal) {
      logger.warn('Terminal not found for close:', { terminalId });
      return false;
    }

    try {
      terminal.ptyProcess.kill();
      this.terminals.delete(terminalId);
      logger.info('Terminal closed:', { terminalId });
      return true;
    } catch (error) {
      logger.error('Failed to close terminal:', { terminalId, error });
      return false;
    }
  }

  public getTerminalBuffer(terminalId: string): TerminalBufferData {
    const terminal = this.terminals.get(terminalId);
    if (!terminal) {
      return { exists: false, data: '' };
    }

    return { exists: true, data: terminal.outputBuffer, sequence: terminal.sequence };
  }

  public closeTerminalForProject(baseDir: string): void {
    const terminalsToClose = Array.from(this.terminals.values()).filter((terminal) => terminal.baseDir === baseDir);

    for (const terminal of terminalsToClose) {
      this.closeTerminal(terminal.id);
    }
  }

  public closeTerminalsForTask(taskId: string): void {
    const terminalsToClose = Array.from(this.terminals.values()).filter((terminal) => terminal.taskId === taskId && !terminal.pinned);

    for (const terminal of terminalsToClose) {
      this.closeTerminal(terminal.id);
    }
  }

  public setTerminalPinned(terminalId: string, pinned: boolean, taskId: string): boolean {
    const terminal = this.terminals.get(terminalId);
    if (!terminal) {
      logger.warn('Terminal not found for set pinned:', { terminalId });
      return false;
    }

    terminal.pinned = pinned;
    if (!pinned) {
      terminal.taskId = taskId;
    }
    return true;
  }

  public getTerminalForTask(taskId: string): TerminalInstance | undefined {
    return Array.from(this.terminals.values()).find((terminal) => terminal.taskId === taskId);
  }

  public getTerminalsForTask(taskId: string): TerminalInstance[] {
    return Array.from(this.terminals.values()).filter((terminal) => terminal.taskId === taskId);
  }

  public close(): void {
    logger.info('Closing all terminals');
    const terminalIds = Array.from(this.terminals.keys());
    for (const terminalId of terminalIds) {
      this.closeTerminal(terminalId);
    }
  }
}
