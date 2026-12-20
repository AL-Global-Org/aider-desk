import { useRef, useEffect, forwardRef, useImperativeHandle, useCallback, useMemo } from 'react';
import { IoMdAdd, IoMdRemove } from 'react-icons/io';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { BiCopy } from 'react-icons/bi';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';

import type { DragEndEvent } from '@dnd-kit/core';

import { Terminal as TerminalComponent, TerminalRef } from '@/components/terminal/Terminal';
import { IconButton } from '@/components/common/IconButton';
import { DisplayTab, TerminalTab } from '@/components/terminal/TerminalTab';
import {
  getSessionKey,
  getPinnedSessionKey,
  useTerminalStore,
  useTerminalTabs,
  useActiveTerminalTabId,
  addTerminalTab,
  removeTerminalTab,
  reorderTerminalTab,
  moveTerminalTab,
} from '@/stores/terminalStore';
import { useApi } from '@/contexts/ApiContext';

export type TerminalViewRef = {
  resize: () => void;
};

type Props = {
  baseDir: string;
  taskId: string;
  visible: boolean;
  className?: string;
  onClose: () => void;
  onCopyOutput?: (output: string) => void;
};

export const TerminalView = forwardRef<TerminalViewRef, Props>(({ baseDir, taskId, visible, className, onClose, onCopyOutput }, ref) => {
  const { t } = useTranslation();
  const api = useApi();
  const taskSessionKey = getSessionKey(baseDir, taskId);
  const pinnedSessionKey = getPinnedSessionKey(baseDir);
  const taskTabs = useTerminalTabs(taskSessionKey);
  const pinnedTabs = useTerminalTabs(pinnedSessionKey);
  const storedActiveTabId = useActiveTerminalTabId(taskSessionKey);
  const terminalRefs = useRef<Record<string, TerminalRef | null>>({});

  // Pinned tabs are shared across all tasks of the project; tabs keep their position via their stable order
  const displayTabs = useMemo(
    (): DisplayTab[] =>
      [...pinnedTabs.map((tab) => ({ ...tab, sessionKey: pinnedSessionKey })), ...taskTabs.map((tab) => ({ ...tab, sessionKey: taskSessionKey }))].sort(
        (a, b) => a.order - b.order,
      ),
    [pinnedTabs, taskTabs, pinnedSessionKey, taskSessionKey],
  );

  const activeTabId = displayTabs.find((tab) => tab.id === storedActiveTabId)?.id ?? displayTabs.at(-1)?.id;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) {
      reorderTerminalTab(taskSessionKey, String(active.id), String(over.id));
    }
  };

  useImperativeHandle(ref, () => ({
    resize: () => {
      // Resize all terminal instances
      Object.values(terminalRefs.current).forEach((terminalRef) => {
        terminalRef?.resize();
      });
    },
  }));

  // Create a new terminal tab
  const addTab = useCallback(() => {
    addTerminalTab(taskSessionKey);
  }, [taskSessionKey]);

  const getRemainingTabCount = useCallback(
    () => (useTerminalStore.getState().tabsMap.get(taskSessionKey)?.length ?? 0) + (useTerminalStore.getState().tabsMap.get(pinnedSessionKey)?.length ?? 0),
    [taskSessionKey, pinnedSessionKey],
  );

  // The PTY may finish connecting while the context menu is open.
  const getCurrentPtyId = (tab: DisplayTab) =>
    useTerminalStore
      .getState()
      .tabsMap.get(tab.sessionKey)
      ?.find((item) => item.id === tab.id)?.ptyId;

  const toggleTabPin = (tab: DisplayTab) => {
    const nextPinned = tab.sessionKey === taskSessionKey;
    const targetKey = nextPinned ? pinnedSessionKey : taskSessionKey;
    const ptyId = getCurrentPtyId(tab);

    moveTerminalTab(tab.sessionKey, targetKey, tab.id, nextPinned);

    if (ptyId) {
      // Unpinning re-homes the terminal to this task so its events and cleanup target it
      void api.setTerminalPinned(ptyId, nextPinned, taskId);
    }
  };

  // Close a terminal tab and kill its PTY process
  const closeTerminalTab = (tab: DisplayTab) => {
    const ptyId = getCurrentPtyId(tab);
    if (ptyId) {
      void api.closeTerminal(ptyId);
    }

    removeTerminalTab(tab.sessionKey, tab.id);
    delete terminalRefs.current[tab.id];

    if (getRemainingTabCount() === 0) {
      onClose();
    }
  };

  // Close the tab when its PTY exits (e.g. shell ended via Ctrl+D or exit command)
  const handlePtyExit = useCallback(
    (removedTab: DisplayTab) => {
      removeTerminalTab(removedTab.sessionKey, removedTab.id);
      delete terminalRefs.current[removedTab.id];

      if (getRemainingTabCount() === 0) {
        onClose();
      }
    },
    [getRemainingTabCount, onClose],
  );

  // Ensure there is at least one tab when the terminal view becomes visible
  useEffect(() => {
    if (visible && getRemainingTabCount() === 0) {
      addTab();
    }
    // Only react to visibility changes, not to tab count changes
  }, [visible, addTab, getRemainingTabCount]);

  // Focus the active terminal when the terminal view becomes visible
  useEffect(() => {
    if (!visible || !activeTabId) {
      return undefined;
    }
    const timer = setTimeout(() => {
      if (!(document.activeElement instanceof HTMLInputElement)) {
        terminalRefs.current[activeTabId]?.focus();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [visible, activeTabId]);

  // Handle copying terminal output
  const handleCopyOutput = () => {
    const activeRef = activeTabId && terminalRefs.current[activeTabId];
    if (activeRef && onCopyOutput) {
      const output = activeRef.getOutput();
      onCopyOutput(output);
    }
  };

  return (
    <div className={clsx('flex flex-col', visible ? 'block' : 'hidden', className)}>
      {/* Tab bar */}
      <div className="flex items-center justify-between pl-1 pr-2 bg-bg-primary-light border-b border-border-dark-light">
        <div className="flex min-w-0 items-center">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={displayTabs} strategy={horizontalListSortingStrategy}>
                {displayTabs.map((tab) => (
                  <TerminalTab
                    key={tab.id}
                    tab={tab}
                    taskSessionKey={taskSessionKey}
                    active={activeTabId === tab.id}
                    onTogglePin={toggleTabPin}
                    onClose={closeTerminalTab}
                  />
                ))}
              </SortableContext>
            </DndContext>
          </div>
          <IconButton icon={<IoMdAdd size={16} />} onClick={addTab} tooltip={t('terminal.addTerminal')} className="shrink-0 px-2 mt-0.5" />
        </div>
        <div className="flex shrink-0 items-center space-x-3">
          <IconButton icon={<BiCopy size={16} />} onClick={handleCopyOutput} tooltip={t('terminal.copyOutput')} />
          <IconButton icon={<IoMdRemove size={16} />} onClick={onClose} tooltip={t('terminal.minimize')} />
        </div>
      </div>

      {/* Terminal content */}
      <div className="flex-grow relative">
        {displayTabs.map((tab) => (
          <div key={tab.id} className={clsx('absolute inset-0')}>
            <TerminalComponent
              key={tab.id}
              ref={(ref) => {
                terminalRefs.current[tab.id] = ref;
              }}
              sessionKey={tab.sessionKey}
              tabId={tab.id}
              baseDir={baseDir}
              taskId={taskId}
              pinned={tab.pinned}
              visible={activeTabId === tab.id && visible}
              ptyId={tab.ptyId}
              onClose={() => handlePtyExit(tab)}
            />
          </div>
        ))}
      </div>
    </div>
  );
});

TerminalView.displayName = 'TerminalView';
