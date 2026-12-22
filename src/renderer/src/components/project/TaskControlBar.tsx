import { AIDER_MODES, AutonomyMode, DEFAULT_AUTONOMY_MODE, Mode, TaskData } from '@common/types';
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FaInfoCircle } from 'react-icons/fa';
import { MdPlaylistRemove, MdUndo } from 'react-icons/md';
import { VscTerminal } from 'react-icons/vsc';
import { clsx } from 'clsx';

import { AgentSelector, AgentSelectorRef } from '@/components/AgentSelector';
import { ModeSelector } from '@/components/PromptField/ModeSelector';
import { AutonomySelector } from '@/components/PromptField/AutonomySelector';
import { Button } from '@/components/common/Button';
import { ExtensionComponentWrapper } from '@/components/extensions/ExtensionComponentWrapper';
import { useProjectSettings } from '@/contexts/ProjectSettingsContext';
import { getSessionKey, getPinnedSessionKey, useTerminalTabs } from '@/stores/terminalStore';

export type TaskControlBarRef = {
  openAgentProfileSelector: () => void;
};

type Props = {
  baseDir: string;
  task: TaskData;
  isActive: boolean;
  mode: Mode;
  onModeChanged: (mode: Mode) => void;
  clearMessages: () => void;
  toggleTerminal?: () => void;
  terminalVisible?: boolean;
  showTaskInfoPanel?: boolean;
  onToggleTaskInfoPanel?: () => void;
  onAutonomyModeChanged?: (mode: AutonomyMode) => void;
  canUndoContextChange?: boolean;
  onUndoContextChange?: () => void;
};

export const TaskControlBar = forwardRef<TaskControlBarRef, Props>(
  (
    {
      baseDir,
      task,
      isActive,
      mode,
      onModeChanged,
      clearMessages,
      toggleTerminal,
      terminalVisible = false,
      showTaskInfoPanel = false,
      onToggleTaskInfoPanel,
      onAutonomyModeChanged,
      canUndoContextChange,
      onUndoContextChange,
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const { projectSettings, saveProjectSettings } = useProjectSettings();
    const agentSelectorRef = useRef<AgentSelectorRef>(null);
    const taskSessionKey = getSessionKey(baseDir, task.id);
    const pinnedSessionKey = getPinnedSessionKey(baseDir);
    const taskTabs = useTerminalTabs(taskSessionKey);
    const pinnedTabs = useTerminalTabs(pinnedSessionKey);
    const openTerminalCount = taskTabs.length + pinnedTabs.length;

    useImperativeHandle(ref, () => ({
      openAgentProfileSelector: () => agentSelectorRef.current?.open(),
    }));

    const handleAutonomyLockChanged = (locked: boolean) => {
      void saveProjectSettings({
        autonomyModeLocked: locked,
      });
    };

    return (
      <div className="flex w-full flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-1.5">
          <ModeSelector baseDir={baseDir} mode={mode} onModeChange={onModeChanged} />
          {!AIDER_MODES.includes(mode) && <AgentSelector ref={agentSelectorRef} projectDir={baseDir} task={task} isActive={isActive} />}
        </div>

        <div className="flex flex-1 items-center gap-1.5">
          <AutonomySelector
            mode={task.autonomyMode ?? DEFAULT_AUTONOMY_MODE}
            locked={projectSettings?.autonomyModeLocked ?? false}
            onChange={onAutonomyModeChanged}
            onLockChange={handleAutonomyLockChanged}
          />
          <ExtensionComponentWrapper placement="task-input-toolbar-left" />
          <div className="ml-auto flex items-center gap-1">
            <ExtensionComponentWrapper placement="task-input-toolbar-right" />
            {toggleTerminal && (
              <Button variant="text" color="tertiary" onClick={toggleTerminal} className={terminalVisible ? 'bg-bg-secondary-light' : ''} size="xs">
                <span className="relative mr-1 flex items-center">
                  <VscTerminal className="w-3.5 h-3.5 text-text-secondary" />
                  {openTerminalCount > 0 && (
                    <span className="absolute -top-1 -right-1.5 flex h-2.5 min-w-2.5 items-center justify-center rounded-full bg-bg-tertiary px-0.5 text-[8px] leading-none font-semibold text-text-secondary">
                      {openTerminalCount}
                    </span>
                  )}
                </span>
                <span className="hidden sm:inline text-2xs text-text-secondary">{t('terminal.tabLabel')}</span>
              </Button>
            )}
            {canUndoContextChange && onUndoContextChange ? (
              <Button variant="text" color="primary" onClick={onUndoContextChange} size="xs" tooltip={t('promptField.undoContextChange')}>
                <MdUndo className="w-4 h-4" />
                <span className="hidden sm:inline ml-1 text-2xs">{t('common.undo')}</span>
              </Button>
            ) : (
              <Button variant="text" color="tertiary" onClick={() => clearMessages()} size="xs">
                <MdPlaylistRemove className="w-4 h-4 text-text-secondary" />
                <span className="hidden sm:inline ml-1 text-2xs text-text-secondary">{t('promptField.clearChat')}</span>
              </Button>
            )}
            {onToggleTaskInfoPanel && (
              <Button
                variant="text"
                onClick={onToggleTaskInfoPanel}
                className={clsx('py-1.5', showTaskInfoPanel && 'bg-bg-secondary-light')}
                size="xs"
                color="tertiary"
                tooltip={t('promptField.taskInfo')}
              >
                <FaInfoCircle className={clsx('w-3.5 h-3.5', showTaskInfoPanel ? 'text-text-secondary' : 'text-text-tertiary')} />
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  },
);

TaskControlBar.displayName = 'TaskControlBar';
