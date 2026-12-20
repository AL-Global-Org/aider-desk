import { beforeEach, describe, expect, it } from 'vitest';

import { getSessionKey, getPinnedSessionKey, useTerminalStore } from '../terminalStore';

describe('terminalStore', () => {
  const sessionKey = getSessionKey('/project', 'task-1');
  const pinnedSessionKey = getPinnedSessionKey('/project');

  beforeEach(() => {
    useTerminalStore.setState({ tabsMap: new Map(), activeTabMap: new Map(), visibleMap: new Map() });
  });

  it('adds an unpinned tab and makes it active', () => {
    const { addTab } = useTerminalStore.getState();

    const tabId = addTab(sessionKey);
    const state = useTerminalStore.getState();

    expect(state.tabsMap.get(sessionKey)).toEqual([{ id: tabId, ptyId: null, pinned: false, order: 1, number: 1 }]);
    expect(state.activeTabMap.get(sessionKey)).toBe(tabId);
  });

  it('numbers terminals across tasks of one project without renumbering surviving tabs', () => {
    const { addTab, removeTab, moveTab } = useTerminalStore.getState();
    const otherTask = getSessionKey('/project', 'task-2');
    const otherProject = getSessionKey('/project:other', 'task-1');
    const first = addTab(sessionKey);
    const shared = addTab(otherTask);
    moveTab(otherTask, pinnedSessionKey, shared, true);
    removeTab(sessionKey, first);
    addTab(sessionKey);
    addTab(otherProject);

    const { tabsMap } = useTerminalStore.getState();
    expect(tabsMap.get(pinnedSessionKey)?.[0].number).toBe(2);
    expect(tabsMap.get(sessionKey)?.[0].number).toBe(3);
    expect(tabsMap.get(otherProject)?.[0].number).toBe(1);
  });

  it('reorders mixed tabs without changing the active terminal, hidden slots, or session ownership', () => {
    const { addTab, renameTab, moveTab, reorderTab, setTabPtyId } = useTerminalStore.getState();
    const otherTask = getSessionKey('/project', 'task-2');
    const shared = addTab(sessionKey);
    setTabPtyId(sessionKey, shared, 'pty');
    renameTab(sessionKey, shared, '  Server  ');
    moveTab(sessionKey, pinnedSessionKey, shared, true);
    addTab(otherTask);
    const second = addTab(sessionKey);
    const third = addTab(sessionKey);

    reorderTab(sessionKey, shared, third);

    const { tabsMap, activeTabMap } = useTerminalStore.getState();
    expect(tabsMap.get(pinnedSessionKey)).toEqual([{ id: shared, name: 'Server', number: 1, order: 4, pinned: true, ptyId: 'pty' }]);
    expect(tabsMap.get(otherTask)?.[0].order).toBe(2);
    expect(tabsMap.get(sessionKey)).toMatchObject([
      { id: second, order: 1, number: 3 },
      { id: third, order: 3, number: 4 },
    ]);
    expect(activeTabMap.get(sessionKey)).toBe(third);

    moveTab(pinnedSessionKey, otherTask, shared, false);
    expect(
      useTerminalStore
        .getState()
        .tabsMap.get(otherTask)
        ?.find((tab) => tab.id === shared),
    ).toMatchObject({ name: 'Server', number: 1, order: 4 });
  });

  it('preserves the fallback selection when reordering pinned tabs in a new task', () => {
    const { addTab, moveTab, reorderTab } = useTerminalStore.getState();
    const otherTask = getSessionKey('/project', 'task-2');
    const first = addTab(sessionKey);
    const last = addTab(sessionKey);
    moveTab(sessionKey, pinnedSessionKey, first, true);
    moveTab(sessionKey, pinnedSessionKey, last, true);
    reorderTab(otherTask, last, first);
    expect(useTerminalStore.getState().activeTabMap.get(otherTask)).toBe(last);
  });

  it('assigns increasing order across sessions', () => {
    const { addTab } = useTerminalStore.getState();

    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(pinnedSessionKey);
    const thirdTabId = addTab(sessionKey);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.find((tab) => tab.id === firstTabId)?.order).toBe(1);
    expect(state.tabsMap.get(pinnedSessionKey)?.find((tab) => tab.id === secondTabId)?.order).toBe(2);
    expect(state.tabsMap.get(sessionKey)?.find((tab) => tab.id === thirdTabId)?.order).toBe(3);
  });

  it('removes a tab and activates the previous one', () => {
    const { addTab, removeTab } = useTerminalStore.getState();
    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(sessionKey);

    removeTab(sessionKey, secondTabId);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.map((tab) => tab.id)).toEqual([firstTabId]);
    expect(state.activeTabMap.get(sessionKey)).toBe(firstTabId);
  });

  it('clears the active tab when removing the last tab', () => {
    const { addTab, removeTab } = useTerminalStore.getState();
    const tabId = addTab(sessionKey);

    removeTab(sessionKey, tabId);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)).toEqual([]);
    expect(state.activeTabMap.get(sessionKey)).toBeNull();
  });

  it('sets the pty id for a tab', () => {
    const { addTab, setTabPtyId } = useTerminalStore.getState();
    const tabId = addTab(sessionKey);

    setTabPtyId(sessionKey, tabId, 'pty-1');

    expect(useTerminalStore.getState().tabsMap.get(sessionKey)?.[0].ptyId).toBe('pty-1');
  });

  it('clears the pty id of the tab owning an exited pty', () => {
    const { addTab, setTabPtyId, handlePtyExit } = useTerminalStore.getState();
    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(sessionKey);
    setTabPtyId(sessionKey, firstTabId, 'pty-1');
    setTabPtyId(sessionKey, secondTabId, 'pty-2');

    handlePtyExit('pty-1');

    const tabs = useTerminalStore.getState().tabsMap.get(sessionKey);
    expect(tabs?.find((tab) => tab.id === firstTabId)?.ptyId).toBeNull();
    expect(tabs?.find((tab) => tab.id === secondTabId)?.ptyId).toBe('pty-2');
  });

  it('ignores exit events for unknown ptys', () => {
    const { addTab, setTabPtyId, handlePtyExit } = useTerminalStore.getState();
    const tabId = addTab(sessionKey);
    setTabPtyId(sessionKey, tabId, 'pty-1');

    handlePtyExit('pty-unknown');

    expect(useTerminalStore.getState().tabsMap.get(sessionKey)?.[0].ptyId).toBe('pty-1');
  });

  it('keeps sessions of different tasks isolated', () => {
    const { addTab } = useTerminalStore.getState();
    const otherSessionKey = getSessionKey('/project', 'task-2');

    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(otherSessionKey);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.map((tab) => tab.id)).toEqual([firstTabId]);
    expect(state.tabsMap.get(otherSessionKey)?.map((tab) => tab.id)).toEqual([secondTabId]);
    expect(state.activeTabMap.get(sessionKey)).toBe(firstTabId);
    expect(state.activeTabMap.get(otherSessionKey)).toBe(secondTabId);
  });

  it('stores visibility per session', () => {
    const { setVisible } = useTerminalStore.getState();

    setVisible(sessionKey, true);

    expect(useTerminalStore.getState().visibleMap.get(sessionKey)).toBe(true);
    expect(useTerminalStore.getState().visibleMap.get(getSessionKey('/project', 'task-2'))).toBeUndefined();
  });

  it('moves a single tab with its pty id to the pinned session and activates it there', () => {
    const { addTab, setTabPtyId, moveTab } = useTerminalStore.getState();
    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(sessionKey);
    setTabPtyId(sessionKey, firstTabId, 'pty-1');

    moveTab(sessionKey, pinnedSessionKey, firstTabId, true);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.map((tab) => tab.id)).toEqual([secondTabId]);
    expect(state.activeTabMap.get(sessionKey)).toBe(secondTabId);
    expect(state.tabsMap.get(pinnedSessionKey)).toEqual([{ id: firstTabId, ptyId: 'pty-1', pinned: true, order: 1, number: 1 }]);
    expect(state.activeTabMap.get(pinnedSessionKey)).toBe(firstTabId);
  });

  it('keeps the display order of tabs when they move between sessions', () => {
    const { addTab, moveTab } = useTerminalStore.getState();
    const firstTabId = addTab(pinnedSessionKey);
    const secondTabId = addTab(pinnedSessionKey);

    moveTab(pinnedSessionKey, sessionKey, firstTabId, false);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.find((tab) => tab.id === firstTabId)?.order).toBe(1);
    expect(state.tabsMap.get(pinnedSessionKey)?.find((tab) => tab.id === secondTabId)?.order).toBe(2);
    // Merged display order stays [firstTabId, secondTabId] after sorting by order
    expect(
      [...(state.tabsMap.get(sessionKey) ?? []), ...(state.tabsMap.get(pinnedSessionKey) ?? [])].sort((a, b) => a.order - b.order).map((tab) => tab.id),
    ).toEqual([firstTabId, secondTabId]);
  });

  it('unpins a tab back into the task session', () => {
    const { addTab, moveTab } = useTerminalStore.getState();
    const pinnedTabId = addTab(pinnedSessionKey);
    const taskTabId = addTab(sessionKey);

    moveTab(pinnedSessionKey, sessionKey, pinnedTabId, false);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(pinnedSessionKey)).toEqual([]);
    expect(state.tabsMap.get(sessionKey)?.map((tab) => tab.id)).toEqual([taskTabId, pinnedTabId]);
    expect(state.tabsMap.get(sessionKey)?.find((tab) => tab.id === pinnedTabId)?.pinned).toBe(false);
    expect(state.activeTabMap.get(sessionKey)).toBe(pinnedTabId);
  });

  it('keeps the source active tab untouched when a non-active tab is moved', () => {
    const { addTab, moveTab } = useTerminalStore.getState();
    const firstTabId = addTab(sessionKey);
    const secondTabId = addTab(sessionKey);

    moveTab(sessionKey, pinnedSessionKey, firstTabId, true);

    const state = useTerminalStore.getState();
    expect(state.activeTabMap.get(sessionKey)).toBe(secondTabId);
    expect(state.activeTabMap.get(pinnedSessionKey)).toBe(firstTabId);
  });

  it('ignores moving an unknown tab', () => {
    const { addTab, moveTab } = useTerminalStore.getState();
    const tabId = addTab(sessionKey);

    moveTab(sessionKey, pinnedSessionKey, 'unknown-tab', true);

    const state = useTerminalStore.getState();
    expect(state.tabsMap.get(sessionKey)?.map((tab) => tab.id)).toEqual([tabId]);
    expect(state.tabsMap.get(pinnedSessionKey) ?? []).toEqual([]);
  });
});
