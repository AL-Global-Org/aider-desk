import { arrayMove } from '@dnd-kit/sortable';
import { useShallow } from 'zustand/react/shallow';
import { createWithEqualityFn } from 'zustand/traditional';
import { shallow } from 'zustand/vanilla/shallow';
import { devtools } from 'zustand/middleware';
import { v4 as uuidv4 } from 'uuid';

export type TerminalTab = {
  id: string;
  ptyId: string | null;
  pinned: boolean;
  number: number;
  name?: string;
  order: number;
};

const EMPTY_TABS: TerminalTab[] = [];

const getProjectKey = (sessionKey: string) => sessionKey.slice(0, sessionKey.lastIndexOf(':'));

const getNextTabValues = (tabsMap: Map<string, TerminalTab[]>, sessionKey: string) => {
  const projectKey = getProjectKey(sessionKey);
  let maxNumber = 0;
  let maxOrder = 0;
  for (const [key, tabs] of tabsMap) {
    if (getProjectKey(key) !== projectKey) {
      continue;
    }
    for (const tab of tabs) {
      maxOrder = Math.max(maxOrder, tab.order);
      maxNumber = Math.max(maxNumber, tab.number);
    }
  }
  return { order: maxOrder + 1, number: maxNumber + 1 };
};

export const getSessionKey = (baseDir: string, taskId: string): string => `${baseDir}:${taskId}`;

export const PINNED_SESSION_ID = '__pinned__';

export const getPinnedSessionKey = (baseDir: string): string => getSessionKey(baseDir, PINNED_SESSION_ID);

interface TerminalState {
  tabsMap: Map<string, TerminalTab[]>;
  activeTabMap: Map<string, string | null>;
  visibleMap: Map<string, boolean>;
}

interface TerminalActions {
  addTab: (sessionKey: string) => string;
  removeTab: (sessionKey: string, tabId: string) => void;
  renameTab: (sessionKey: string, tabId: string, name: string) => void;
  reorderTab: (taskSessionKey: string, tabId: string, targetId: string) => void;
  setActiveTab: (sessionKey: string, tabId: string) => void;
  setVisible: (sessionKey: string, visible: boolean) => void;
  setTabPtyId: (sessionKey: string, tabId: string, ptyId: string | null) => void;
  moveTab: (fromSessionKey: string, toSessionKey: string, tabId: string, pinned: boolean) => void;
  handlePtyExit: (ptyId: string) => void;
}

type TerminalStore = TerminalState & TerminalActions;

const DEVTOOLS_OPTIONS = {
  name: 'TerminalStore',
  enabled: import.meta.env.DEV,
  serialize: {
    options: {
      map: true,
      set: true,
    },
  },
};

export const useTerminalStore = createWithEqualityFn<TerminalStore>()(
  devtools(
    (set, get) => ({
      tabsMap: new Map(),
      activeTabMap: new Map(),
      visibleMap: new Map(),

      addTab: (sessionKey) => {
        const tabId = uuidv4();

        set((state) => {
          const newTabsMap = new Map(state.tabsMap);
          newTabsMap.set(sessionKey, [
            ...(state.tabsMap.get(sessionKey) ?? []),
            { id: tabId, ptyId: null, pinned: false, ...getNextTabValues(state.tabsMap, sessionKey) },
          ]);
          const newActiveTabMap = new Map(state.activeTabMap);
          newActiveTabMap.set(sessionKey, tabId);
          return { tabsMap: newTabsMap, activeTabMap: newActiveTabMap };
        });

        return tabId;
      },

      removeTab: (sessionKey, tabId) => {
        set((state) => {
          const tabs = state.tabsMap.get(sessionKey) ?? [];
          const newTabs = tabs.filter((tab) => tab.id !== tabId);

          const newTabsMap = new Map(state.tabsMap);
          newTabsMap.set(sessionKey, newTabs);

          const newActiveTabMap = new Map(state.activeTabMap);
          if (state.activeTabMap.get(sessionKey) === tabId) {
            newActiveTabMap.set(sessionKey, newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null);
          }

          return { tabsMap: newTabsMap, activeTabMap: newActiveTabMap };
        });
      },

      renameTab: (sessionKey, tabId, name) => {
        set((state) => {
          const tabs = state.tabsMap.get(sessionKey);
          if (!tabs) {
            return state;
          }
          const newTabs = tabs.map((tab) => (tab.id === tabId ? { ...tab, name: name.trim() || undefined } : tab));
          return { tabsMap: new Map(state.tabsMap).set(sessionKey, newTabs) };
        });
      },

      reorderTab: (taskSessionKey, tabId, targetId) => {
        set((state) => {
          const pinnedSessionKey = getPinnedSessionKey(getProjectKey(taskSessionKey));
          const taskTabs = state.tabsMap.get(taskSessionKey) ?? EMPTY_TABS;
          const pinnedTabs = state.tabsMap.get(pinnedSessionKey) ?? EMPTY_TABS;
          const visible = [...taskTabs, ...pinnedTabs].sort((a, b) => a.order - b.order);
          const from = visible.findIndex((tab) => tab.id === tabId);
          const to = visible.findIndex((tab) => tab.id === targetId);
          if (from === -1 || to === -1 || from === to) {
            return state;
          }

          // Reuse only visible order slots so hidden task tabs keep their positions.
          const orders = new Map(arrayMove(visible, from, to).map((tab, index) => [tab.id, visible[index].order]));
          const tabsMap = new Map(state.tabsMap);
          for (const key of [taskSessionKey, pinnedSessionKey]) {
            const tabs = state.tabsMap.get(key);
            if (tabs?.some((tab) => tab.order !== orders.get(tab.id))) {
              tabsMap.set(
                key,
                tabs.map((tab) => ({ ...tab, order: orders.get(tab.id) ?? tab.order })),
              );
            }
          }
          const activeTabMap = new Map(state.activeTabMap);
          if (!visible.some((tab) => tab.id === activeTabMap.get(taskSessionKey))) {
            activeTabMap.set(taskSessionKey, visible[visible.length - 1].id);
          }
          return { tabsMap, activeTabMap };
        });
      },

      setActiveTab: (sessionKey, tabId) => {
        set((state) => {
          const newActiveTabMap = new Map(state.activeTabMap);
          newActiveTabMap.set(sessionKey, tabId);
          return { activeTabMap: newActiveTabMap };
        });
      },

      setVisible: (sessionKey, visible) => {
        set((state) => {
          const newVisibleMap = new Map(state.visibleMap);
          newVisibleMap.set(sessionKey, visible);
          return { visibleMap: newVisibleMap };
        });
      },

      setTabPtyId: (sessionKey, tabId, ptyId) => {
        set((state) => {
          const tabs = state.tabsMap.get(sessionKey);
          if (!tabs) {
            return state;
          }

          const newTabs = tabs.map((tab) => (tab.id === tabId ? { ...tab, ptyId } : tab));
          const newTabsMap = new Map(state.tabsMap);
          newTabsMap.set(sessionKey, newTabs);
          return { tabsMap: newTabsMap };
        });
      },

      moveTab: (fromSessionKey, toSessionKey, tabId, pinned) => {
        set((state) => {
          const tabs = state.tabsMap.get(fromSessionKey) ?? [];
          const tab = tabs.find((candidate) => candidate.id === tabId);
          if (!tab) {
            return state;
          }

          const remainingTabs = tabs.filter((candidate) => candidate.id !== tabId);
          const newTabsMap = new Map(state.tabsMap);
          newTabsMap.set(fromSessionKey, remainingTabs);
          newTabsMap.set(toSessionKey, [...(state.tabsMap.get(toSessionKey) ?? []), { ...tab, pinned }]);

          const newActiveTabMap = new Map(state.activeTabMap);
          if (!pinned && state.activeTabMap.get(fromSessionKey) === tabId) {
            newActiveTabMap.set(fromSessionKey, remainingTabs.length > 0 ? remainingTabs[remainingTabs.length - 1].id : null);
          }
          newActiveTabMap.set(toSessionKey, tabId);

          return { tabsMap: newTabsMap, activeTabMap: newActiveTabMap };
        });
      },

      handlePtyExit: (ptyId) => {
        const state = get();

        for (const [sessionKey, tabs] of state.tabsMap.entries()) {
          const tab = tabs.find((candidate) => candidate.ptyId === ptyId);
          if (tab) {
            get().setTabPtyId(sessionKey, tab.id, null);
          }
        }
      },
    }),
    DEVTOOLS_OPTIONS,
  ),
  shallow,
);

// Module-level action functions (no hook subscription required)
export const addTerminalTab = (sessionKey: string) => useTerminalStore.getState().addTab(sessionKey);

export const removeTerminalTab = (sessionKey: string, tabId: string) => useTerminalStore.getState().removeTab(sessionKey, tabId);

export const renameTerminalTab = (sessionKey: string, tabId: string, name: string) => useTerminalStore.getState().renameTab(sessionKey, tabId, name);

export const reorderTerminalTab = (taskSessionKey: string, tabId: string, targetId: string) =>
  useTerminalStore.getState().reorderTab(taskSessionKey, tabId, targetId);

export const setActiveTerminalTab = (sessionKey: string, tabId: string) => useTerminalStore.getState().setActiveTab(sessionKey, tabId);

export const setTerminalVisible = (sessionKey: string, visible: boolean) => useTerminalStore.getState().setVisible(sessionKey, visible);

export const toggleTerminalVisible = (sessionKey: string) =>
  useTerminalStore.getState().setVisible(sessionKey, !useTerminalStore.getState().visibleMap.get(sessionKey));

export const setTabPtyId = (sessionKey: string, tabId: string, ptyId: string | null) => useTerminalStore.getState().setTabPtyId(sessionKey, tabId, ptyId);

export const moveTerminalTab = (fromSessionKey: string, toSessionKey: string, tabId: string, pinned: boolean) =>
  useTerminalStore.getState().moveTab(fromSessionKey, toSessionKey, tabId, pinned);

export const handlePtyExit = (ptyId: string) => useTerminalStore.getState().handlePtyExit(ptyId);

// Selector hooks for optimized re-renders
export const useTerminalTabs = (sessionKey: string): TerminalTab[] => useTerminalStore(useShallow((state) => state.tabsMap.get(sessionKey) ?? EMPTY_TABS));

export const useActiveTerminalTabId = (sessionKey: string): string | null => useTerminalStore((state) => state.activeTabMap.get(sessionKey) ?? null);

export const useTerminalVisible = (sessionKey: string): boolean => useTerminalStore((state) => state.visibleMap.get(sessionKey) ?? false);
