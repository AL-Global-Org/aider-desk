import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createWithEqualityFn } from 'zustand/traditional';
import { shallow } from 'zustand/vanilla/shallow';
import { devtools } from 'zustand/middleware';
import { ExtensionUIComponent, ExtensionUIRefreshData } from '@common/types';
import { ExtensionDisplayAPI } from '@common/api';

type ComponentBatch = {
  all: ExtensionUIComponent[];
  byPlacement: Map<string, ExtensionUIComponent[]>;
};

const EMPTY_COMPONENTS: ExtensionUIComponent[] = [];
const pendingFullBatches = new Map<string, Promise<ComponentBatch | undefined>>();
const pendingExtensionBatches = new Map<string, Promise<ComponentBatch | undefined>>();
const activeComponentScopes = new Map<string, number>();
const SIDEBAR_BADGES_PLACEMENT = 'task-sidebar-item-badges';
const getComponentsCacheKey = (projectDir?: string, taskId?: string, placement?: string) => JSON.stringify([projectDir, taskId, placement]);
const getComponentsScope = (key: string) => JSON.parse(key) as [string | null, string | null, string | null];
const getPendingExtensionKey = (cacheKey: string, extensionId: string) => `${cacheKey}\0${extensionId}`;

const clearPendingExtensionBatches = (cacheKey: string) => {
  const prefix = `${cacheKey}\0`;
  for (const key of pendingExtensionBatches.keys()) {
    if (key.startsWith(prefix)) {
      pendingExtensionBatches.delete(key);
    }
  }
};

const getRequestedPlacement = (placement?: string) => (placement === SIDEBAR_BADGES_PLACEMENT ? placement : undefined);

const hasActiveSubscribers = (key: string): boolean => {
  if (activeComponentScopes.has(key)) {
    return true;
  }
  const [projectDir, taskId, placement] = getComponentsScope(key);
  if (placement === null) {
    return activeComponentScopes.has(getComponentsCacheKey(projectDir ?? undefined, taskId ?? undefined, SIDEBAR_BADGES_PLACEMENT));
  }
  return false;
};

const areRecordsEqual = (a?: Record<string, string>, b?: Record<string, string>): boolean => {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key]);
};

const areMessageFiltersEqual = (a?: ExtensionUIComponent['messageFilter'], b?: ExtensionUIComponent['messageFilter']): boolean => {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  if (a.serverName !== b.serverName || a.toolName !== b.toolName) {
    return false;
  }
  if (a.types === b.types) {
    return true;
  }
  if (!a.types || !b.types || a.types.length !== b.types.length) {
    return false;
  }
  return a.types.every((type, index) => type === b.types?.[index]);
};

const areComponentsEqual = (a: ExtensionUIComponent, b: ExtensionUIComponent): boolean =>
  a === b ||
  (a.extensionId === b.extensionId &&
    a.componentId === b.componentId &&
    a.name === b.name &&
    a.placement === b.placement &&
    a.jsx === b.jsx &&
    a.loadData === b.loadData &&
    a.noDataCache === b.noDataCache &&
    areRecordsEqual(a.libraries, b.libraries) &&
    areMessageFiltersEqual(a.messageFilter, b.messageFilter));

const buildComponentBatch = (incoming: ExtensionUIComponent[], previous?: ComponentBatch): ComponentBatch => {
  const previousById = new Map<string, ExtensionUIComponent>();
  if (previous) {
    for (const component of previous.all) {
      previousById.set(`${component.extensionId}\0${component.componentId}`, component);
    }
  }

  const all = incoming.map((component) => {
    const existing = previousById.get(`${component.extensionId}\0${component.componentId}`);
    return existing && areComponentsEqual(existing, component) ? existing : component;
  });

  if (previous && previous.all.length === all.length && previous.all.every((component, index) => component === all[index])) {
    return previous;
  }

  const byPlacement = new Map<string, ExtensionUIComponent[]>();
  for (const component of all) {
    const group = byPlacement.get(component.placement);
    if (group) {
      group.push(component);
    } else {
      byPlacement.set(component.placement, [component]);
    }
  }

  if (previous) {
    for (const [placement, group] of byPlacement.entries()) {
      const previousGroup = previous.byPlacement.get(placement);
      if (previousGroup && previousGroup.length === group.length && previousGroup.every((component, index) => component === group[index])) {
        byPlacement.set(placement, previousGroup);
      }
    }
  }

  return { all, byPlacement };
};

const mergeExtensionComponents = (
  previousAll: ExtensionUIComponent[],
  extensionId: string,
  extensionComponents: ExtensionUIComponent[],
): ExtensionUIComponent[] => {
  const insertIndex = previousAll.findIndex((component) => component.extensionId === extensionId);
  const retained = previousAll.filter((component) => component.extensionId !== extensionId);
  if (insertIndex === -1) {
    return [...retained, ...extensionComponents];
  }
  return [...retained.slice(0, insertIndex), ...extensionComponents, ...retained.slice(insertIndex)];
};

const selectComponents = (batch: ComponentBatch | undefined, placement?: string) =>
  batch && (placement ? (batch.byPlacement.get(placement) ?? EMPTY_COMPONENTS) : batch.all);

const getCachedComponents = (componentsMap: Map<string, ComponentBatch>, placement?: string, projectDir?: string, taskId?: string) => {
  const batch = componentsMap.get(getComponentsCacheKey(projectDir, taskId));
  const narrowPlacement = getRequestedPlacement(placement);
  return selectComponents(batch ?? (narrowPlacement ? componentsMap.get(getComponentsCacheKey(projectDir, taskId, narrowPlacement)) : undefined), placement);
};

export const getDataCacheKey = (extensionId: string, componentId: string, projectDir?: string, taskId?: string): string =>
  `${extensionId}:${componentId}:${projectDir || ''}:${taskId || ''}`;

interface ExtensionUIState {
  componentsMap: Map<string, ComponentBatch>;
  dataMap: Map<string, unknown>;
  dataLoadedMap: Map<string, boolean>;
  loadingData: Set<string>;
}

interface ExtensionUIActions {
  loadComponents: (api: ExtensionDisplayAPI, placement?: string, projectDir?: string, taskId?: string) => Promise<ExtensionUIComponent[]>;
  loadComponentData: (
    api: ExtensionDisplayAPI,
    extensionId: string,
    componentId: string,
    projectDir?: string,
    taskId?: string,
    forceRefresh?: boolean,
  ) => Promise<unknown>;
  handleRefreshEvent: (api: ExtensionDisplayAPI, data: ExtensionUIRefreshData) => void;
  invalidateData: (extensionId?: string, componentId?: string, projectDir?: string, taskId?: string) => void;
  getComponents: (placement?: string, projectDir?: string, taskId?: string) => ExtensionUIComponent[] | undefined;
  getComponentData: (extensionId: string, componentId: string, projectDir?: string, taskId?: string) => unknown;
  isDataLoaded: (extensionId: string, componentId: string, projectDir?: string, taskId?: string) => boolean;
  cleanupTaskCache: (projectDir: string, taskId: string) => void;
  cleanupProjectCache: (projectDir: string) => void;
}

type ExtensionUIStore = ExtensionUIState & ExtensionUIActions;

const DEVTOOLS_OPTIONS = {
  name: 'ExtensionUIStore',
  enabled: import.meta.env.DEV,
  serialize: {
    options: {
      map: true,
      set: true,
    },
  },
};

export const useExtensionUIStore = createWithEqualityFn<ExtensionUIStore>()(
  devtools((set, get) => {
    const fetchFullBatch = (
      api: ExtensionDisplayAPI,
      cacheKey: string,
      requestedPlacement: string | undefined,
      projectDir: string | undefined,
      taskId: string | undefined,
      forceRefresh = false,
    ): Promise<ComponentBatch | undefined> => {
      if (!forceRefresh) {
        const existing = pendingFullBatches.get(cacheKey);
        if (existing) {
          return existing;
        }
      }

      clearPendingExtensionBatches(cacheKey);

      const request = Promise.resolve().then(async () => {
        try {
          if (pendingFullBatches.get(cacheKey) !== request) {
            return undefined;
          }

          const all = await api.getExtensionUIComponents(requestedPlacement, projectDir, taskId);
          if (pendingFullBatches.get(cacheKey) !== request) {
            return undefined;
          }

          const previous = get().componentsMap.get(cacheKey);
          const batch = buildComponentBatch(all, previous);
          if (batch !== previous) {
            set((state) => ({ componentsMap: new Map(state.componentsMap).set(cacheKey, batch) }));
          }
          return batch;
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error('Failed to load extension UI components:', error);
          return undefined;
        } finally {
          if (pendingFullBatches.get(cacheKey) === request) {
            pendingFullBatches.delete(cacheKey);
          }
        }
      });

      pendingFullBatches.set(cacheKey, request);
      return request;
    };

    const fetchExtensionBatch = (
      api: ExtensionDisplayAPI,
      cacheKey: string,
      requestedPlacement: string | undefined,
      projectDir: string | undefined,
      taskId: string | undefined,
      extensionId: string,
    ): Promise<ComponentBatch | undefined> => {
      const pendingKey = getPendingExtensionKey(cacheKey, extensionId);

      const request = Promise.resolve().then(async () => {
        try {
          if (pendingExtensionBatches.get(pendingKey) !== request) {
            return undefined;
          }

          const extensionComponents = await api.getExtensionUIComponents(requestedPlacement, projectDir, taskId, extensionId);
          if (pendingExtensionBatches.get(pendingKey) !== request) {
            return undefined;
          }

          const previous = get().componentsMap.get(cacheKey);
          if (!previous) {
            return undefined;
          }

          const mergedAll = mergeExtensionComponents(previous.all, extensionId, extensionComponents);
          const batch = buildComponentBatch(mergedAll, previous);
          if (batch !== previous) {
            set((state) => ({ componentsMap: new Map(state.componentsMap).set(cacheKey, batch) }));
          }
          return batch;
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error(`Failed to reload extension UI components for ${extensionId}:`, error);
          return undefined;
        } finally {
          if (pendingExtensionBatches.get(pendingKey) === request) {
            pendingExtensionBatches.delete(pendingKey);
          }
        }
      });

      pendingExtensionBatches.set(pendingKey, request);
      return request;
    };

    return {
      componentsMap: new Map(),
      dataMap: new Map(),
      dataLoadedMap: new Map(),
      loadingData: new Set(),

      loadComponents: async (api, placement, projectDir, taskId) => {
        const cached = getCachedComponents(get().componentsMap, placement, projectDir, taskId);
        if (cached) {
          return cached;
        }

        const requestedPlacement = getRequestedPlacement(placement);
        const cacheKey = getComponentsCacheKey(projectDir, taskId, requestedPlacement);
        const pending = fetchFullBatch(api, cacheKey, requestedPlacement, projectDir, taskId);

        return selectComponents(await pending, placement) ?? EMPTY_COMPONENTS;
      },

      loadComponentData: async (api, extensionId, componentId, projectDir, taskId, forceRefresh = false) => {
        const cacheKey = getDataCacheKey(extensionId, componentId, projectDir, taskId);
        const state = get();
        const hasCachedData = state.dataMap.has(cacheKey);
        const isLoaded = state.dataLoadedMap.get(cacheKey) || false;

        // Return cached if available and not forcing refresh
        if (hasCachedData && isLoaded && !forceRefresh) {
          return state.dataMap.get(cacheKey);
        }

        // Prevent duplicate requests (only block if no cached data to show)
        if (state.loadingData.has(cacheKey)) {
          // If we have cached data, return it immediately (stale-while-revalidate)
          if (hasCachedData && isLoaded) {
            return state.dataMap.get(cacheKey);
          }
          // Otherwise wait for the pending request
          return new Promise((resolve) => {
            const checkLoaded = () => {
              const currentState = get();
              if (!currentState.loadingData.has(cacheKey)) {
                resolve(currentState.dataMap.get(cacheKey));
              } else {
                setTimeout(checkLoaded, 50);
              }
            };
            checkLoaded();
          });
        }

        // Mark as loading
        set((state) => ({
          loadingData: new Set(state.loadingData).add(cacheKey),
        }));

        try {
          const data = await api.getUIExtensionData(extensionId, componentId, projectDir, taskId);

          set((state) => {
            const existingData = state.dataMap.get(cacheKey);
            const dataChanged = existingData === undefined || JSON.stringify(data) !== JSON.stringify(existingData);

            const newDataMap = dataChanged ? new Map(state.dataMap) : state.dataMap;
            if (dataChanged) {
              newDataMap.set(cacheKey, data);
            }
            const newDataLoadedMap = new Map(state.dataLoadedMap);
            newDataLoadedMap.set(cacheKey, true);
            const newLoadingData = new Set(state.loadingData);
            newLoadingData.delete(cacheKey);
            return {
              ...(dataChanged ? { dataMap: newDataMap } : {}),
              dataLoadedMap: newDataLoadedMap,
              loadingData: newLoadingData,
            };
          });

          return data;
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error(`Failed to load extension UI data for ${extensionId}/${componentId}:`, error);

          set((state) => {
            const newLoadingData = new Set(state.loadingData);
            newLoadingData.delete(cacheKey);
            return { loadingData: newLoadingData };
          });

          // Return cached data on error if available
          return hasCachedData ? get().dataMap.get(cacheKey) : undefined;
        }
      },

      handleRefreshEvent: (api, data) => {
        if (!data.reloadComponents) {
          return;
        }

        const matchesScope = (key: string) => {
          const [projectDir, taskId] = getComponentsScope(key);
          return (data.projectDir === undefined || data.projectDir === projectDir) && (data.taskId === undefined || data.taskId === taskId);
        };

        const matchingPendingFullKeys = [...pendingFullBatches.keys()].filter(matchesScope);
        const matchingCachedKeys = [...get().componentsMap.keys()].filter(matchesScope);
        const allMatchingKeys = new Set([...matchingPendingFullKeys, ...matchingCachedKeys]);

        const keysToDelete: string[] = [];
        const fullReloadKeys: string[] = [];
        const targetedReloadKeys: string[] = [];

        for (const key of allMatchingKeys) {
          const hasPendingFull = pendingFullBatches.has(key);
          const hasCached = get().componentsMap.has(key);
          const isSubscribed = hasActiveSubscribers(key);

          if (!isSubscribed && !hasPendingFull) {
            keysToDelete.push(key);
            continue;
          }

          if (data.extensionId !== undefined && hasCached && !hasPendingFull) {
            targetedReloadKeys.push(key);
          } else {
            fullReloadKeys.push(key);
          }
        }

        for (const key of keysToDelete) {
          pendingFullBatches.delete(key);
          clearPendingExtensionBatches(key);
        }

        if (keysToDelete.length > 0) {
          set((state) => {
            const componentsMap = new Map(state.componentsMap);
            for (const key of keysToDelete) {
              componentsMap.delete(key);
            }
            return { componentsMap };
          });
        }

        for (const key of fullReloadKeys) {
          const [projectDir, taskId, placement] = getComponentsScope(key);
          void fetchFullBatch(api, key, placement ?? undefined, projectDir ?? undefined, taskId ?? undefined, true);
        }

        if (data.extensionId !== undefined) {
          for (const key of targetedReloadKeys) {
            const [projectDir, taskId, placement] = getComponentsScope(key);
            void fetchExtensionBatch(api, key, placement ?? undefined, projectDir ?? undefined, taskId ?? undefined, data.extensionId);
          }
        }
      },

      invalidateData: (extensionId, componentId, projectDir, taskId) => {
        if (extensionId === undefined && componentId === undefined && projectDir === undefined && taskId === undefined) {
          // Clear all
          set({ dataMap: new Map(), dataLoadedMap: new Map() });
          return;
        }

        const cacheKey = getDataCacheKey(extensionId || '', componentId || '', projectDir, taskId);
        set((state) => {
          const newDataMap = new Map(state.dataMap);
          const newDataLoadedMap = new Map(state.dataLoadedMap);
          // If partial key, find all matching
          if (!extensionId || !componentId) {
            newDataMap.forEach((_, key) => {
              if ((extensionId === undefined || key.startsWith(extensionId + ':')) && (componentId === undefined || key.includes(':' + componentId + ':'))) {
                newDataMap.delete(key);
                newDataLoadedMap.delete(key);
              }
            });
          } else {
            newDataMap.delete(cacheKey);
            newDataLoadedMap.delete(cacheKey);
          }
          return { dataMap: newDataMap, dataLoadedMap: newDataLoadedMap };
        });
      },

      getComponents: (placement, projectDir, taskId) => getCachedComponents(get().componentsMap, placement, projectDir, taskId),

      getComponentData: (extensionId, componentId, projectDir, taskId) => {
        const cacheKey = getDataCacheKey(extensionId, componentId, projectDir, taskId);
        const state = get();
        const isLoaded = state.dataLoadedMap.get(cacheKey) || false;

        if (!isLoaded) {
          return undefined;
        }

        return state.dataMap.get(cacheKey);
      },

      isDataLoaded: (extensionId, componentId, projectDir, taskId) => {
        const cacheKey = getDataCacheKey(extensionId, componentId, projectDir, taskId);
        return get().dataLoadedMap.get(cacheKey) || false;
      },

      cleanupTaskCache: (projectDir, taskId) => {
        const cacheKey = getComponentsCacheKey(projectDir, taskId);
        const badgesKey = getComponentsCacheKey(projectDir, taskId, SIDEBAR_BADGES_PLACEMENT);
        pendingFullBatches.delete(cacheKey);
        pendingFullBatches.delete(badgesKey);
        clearPendingExtensionBatches(cacheKey);
        clearPendingExtensionBatches(badgesKey);
        set((state) => {
          const taskSuffix = `:${taskId}`;
          const projectPattern = `:${projectDir}:`;
          const newComponentsMap = new Map(state.componentsMap);
          newComponentsMap.delete(cacheKey);
          newComponentsMap.delete(badgesKey);
          const newDataMap = new Map(state.dataMap);
          const newDataLoadedMap = new Map(state.dataLoadedMap);

          for (const key of newDataMap.keys()) {
            if (key.endsWith(taskSuffix) && key.includes(projectPattern)) {
              newDataMap.delete(key);
              newDataLoadedMap.delete(key);
            }
          }

          return { componentsMap: newComponentsMap, dataMap: newDataMap, dataLoadedMap: newDataLoadedMap };
        });
      },

      cleanupProjectCache: (projectDir) => {
        const matchesProject = (key: string) => getComponentsScope(key)[0] === projectDir;
        for (const key of pendingFullBatches.keys()) {
          if (matchesProject(key)) {
            pendingFullBatches.delete(key);
          }
        }
        for (const key of pendingExtensionBatches.keys()) {
          const cacheKey = key.slice(0, key.indexOf('\0'));
          if (matchesProject(cacheKey)) {
            pendingExtensionBatches.delete(key);
          }
        }
        set((state) => {
          const projectPattern = `:${projectDir}:`;
          const newComponentsMap = new Map(state.componentsMap);
          const newDataMap = new Map(state.dataMap);
          const newDataLoadedMap = new Map(state.dataLoadedMap);

          for (const key of newComponentsMap.keys()) {
            if (matchesProject(key)) {
              newComponentsMap.delete(key);
            }
          }
          for (const key of newDataMap.keys()) {
            if (key.includes(projectPattern)) {
              newDataMap.delete(key);
              newDataLoadedMap.delete(key);
            }
          }

          return { componentsMap: newComponentsMap, dataMap: newDataMap, dataLoadedMap: newDataLoadedMap };
        });
      },
    };
  }, DEVTOOLS_OPTIONS),
  shallow,
);

// Module-level action functions (no hook subscription required)
export const loadExtensionUIComponents = (api: ExtensionDisplayAPI, placement?: string, projectDir?: string, taskId?: string) =>
  useExtensionUIStore.getState().loadComponents(api, placement, projectDir, taskId);

export const loadExtensionComponentData = (
  api: ExtensionDisplayAPI,
  extensionId: string,
  componentId: string,
  projectDir?: string,
  taskId?: string,
  forceRefresh?: boolean,
) => useExtensionUIStore.getState().loadComponentData(api, extensionId, componentId, projectDir, taskId, forceRefresh);

export const subscribeToExtensionComponentReloads = (api: ExtensionDisplayAPI) =>
  api.onExtensionUIRefresh((data) => useExtensionUIStore.getState().handleRefreshEvent(api, data));

export const isExtensionUIDataLoaded = (extensionId: string, componentId: string, projectDir?: string, taskId?: string) =>
  useExtensionUIStore.getState().isDataLoaded(extensionId, componentId, projectDir, taskId);

export const getExtensionComponentData = (extensionId: string, componentId: string, projectDir?: string, taskId?: string) =>
  useExtensionUIStore.getState().getComponentData(extensionId, componentId, projectDir, taskId);

// Selector hooks for optimized re-renders
export const useExtensionComponents = (placement?: string, projectDir?: string, taskId?: string): ExtensionUIComponent[] | undefined => {
  useEffect(() => {
    const cacheKey = getComponentsCacheKey(projectDir, taskId, getRequestedPlacement(placement));
    activeComponentScopes.set(cacheKey, (activeComponentScopes.get(cacheKey) ?? 0) + 1);
    return () => {
      const count = (activeComponentScopes.get(cacheKey) ?? 0) - 1;
      if (count <= 0) {
        activeComponentScopes.delete(cacheKey);
      } else {
        activeComponentScopes.set(cacheKey, count);
      }
    };
  }, [placement, projectDir, taskId]);

  return useExtensionUIStore(useShallow((state) => getCachedComponents(state.componentsMap, placement, projectDir, taskId)));
};

export const useExtensionComponentData = (extensionId: string, componentId: string, projectDir?: string, taskId?: string): unknown => {
  const cacheKey = getDataCacheKey(extensionId, componentId, projectDir, taskId);
  return useExtensionUIStore((state) => state.dataMap.get(cacheKey));
};

export const cleanupTaskCache = (projectDir: string, taskId: string) => useExtensionUIStore.getState().cleanupTaskCache(projectDir, taskId);

export const cleanupProjectCache = (projectDir: string) => useExtensionUIStore.getState().cleanupProjectCache(projectDir);
