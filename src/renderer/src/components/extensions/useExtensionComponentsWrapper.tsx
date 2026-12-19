import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExtensionUIComponent } from '@common/types';

import { ExtensionComponentRenderer } from './ExtensionComponentRenderer';

import { useExtensionApi } from '@/contexts/ExtensionApiContext';
import { useExtensions } from '@/contexts/ExtensionsContext';
import { isExtensionUIDataLoaded, loadExtensionComponentData, loadExtensionUIComponents, useExtensionComponents } from '@/stores/extensionUIStore';
import { useReactIcons } from '@/utils/extension-icons';
import { loadAllLibraries } from '@/utils/extension-library-loader';

type UseExtensionComponentsWrapperProps = {
  placement: string;
  additionalProps?: Record<string, unknown>;
  projectDir?: string;
  taskId?: string;
  actionProjectDir?: string;
  actionTaskId?: string;
};

export const useExtensionComponentsWrapper = ({
  placement,
  additionalProps,
  projectDir,
  taskId,
  actionProjectDir,
  actionTaskId,
}: UseExtensionComponentsWrapperProps) => {
  const { componentProps } = useExtensions();
  const api = useExtensionApi();
  const icons = useReactIcons();
  const currentProjectDir = projectDir ?? componentProps.projectDir;
  const currentTaskId = taskId ?? componentProps.task?.id;
  const currentActionProjectDir = actionProjectDir ?? currentProjectDir;
  const currentActionTaskId = actionTaskId ?? currentTaskId;

  const components = useExtensionComponents(placement, currentProjectDir, currentTaskId);

  // Track which component definition instances have been loaded in this mount to prevent infinite loops with noDataCache
  const loadedComponentsRef = useRef<Map<string, ExtensionUIComponent>>(new Map());

  // Load libraries for all components that declare them
  const [libraries, setLibraries] = useState<Record<string, Record<string, unknown>>>({});

  useEffect(() => {
    if (!components) {
      return;
    }

    const mergedLibraries: Record<string, string> = {};
    for (const comp of components) {
      if (comp.libraries) {
        Object.assign(mergedLibraries, comp.libraries);
      }
    }
    if (Object.keys(mergedLibraries).length === 0) {
      return;
    }

    let cancelled = false;
    void loadAllLibraries(api, mergedLibraries)
      .then((loaded) => {
        if (!cancelled) {
          setLibraries(loaded);
        }
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[ExtensionLibLoader] Failed to load libraries:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [api, components]);

  // Load components list if not yet loaded
  useEffect(() => {
    if (components === undefined) {
      void loadExtensionUIComponents(api, placement, currentProjectDir, currentTaskId);
    }
  }, [api, currentProjectDir, placement, components, currentTaskId]);

  // Load data for each component individually
  useEffect(() => {
    if (!components) {
      loadedComponentsRef.current.clear();
      return;
    }

    const activeComponentKeys = new Set<string>();
    const componentsWithData = components.filter((comp) => comp.loadData);

    componentsWithData.forEach((comp) => {
      const componentKey = `${comp.extensionId}:${comp.componentId}:${currentProjectDir}:${currentTaskId}`;
      activeComponentKeys.add(componentKey);
      const isLoaded = isExtensionUIDataLoaded(comp.extensionId, comp.componentId, currentProjectDir, currentTaskId);
      const hasBeenLoadedThisMount = loadedComponentsRef.current.get(componentKey) === comp;

      // For noDataCache components, only load once per mount/definition change (unless explicitly refreshed)
      // For normal components, only load if not already loaded
      const shouldLoad = comp.noDataCache ? !hasBeenLoadedThisMount : !isLoaded;

      if (shouldLoad) {
        loadedComponentsRef.current.set(componentKey, comp);
        void loadExtensionComponentData(api, comp.extensionId, comp.componentId, currentProjectDir, currentTaskId, comp.noDataCache);
      }
    });

    for (const key of loadedComponentsRef.current.keys()) {
      if (!activeComponentKeys.has(key)) {
        loadedComponentsRef.current.delete(key);
      }
    }
  }, [api, currentProjectDir, currentTaskId, components]);

  useEffect(() => {
    return api.onExtensionUIRefresh((data) => {
      if (data.projectDir !== undefined && data.projectDir !== currentProjectDir) {
        return;
      }

      if (data.reloadComponents || (data.taskId !== undefined && data.taskId !== currentTaskId)) {
        return;
      }

      if (!components) {
        return;
      }

      const affectedComponents = components.filter((c) => {
        if (data.extensionId !== undefined && data.extensionId !== c.extensionId) {
          return false;
        }
        if (data.componentId !== undefined && data.componentId !== c.componentId) {
          return false;
        }
        return c.loadData;
      });

      if (affectedComponents.length > 0) {
        affectedComponents.forEach((comp) => {
          const componentKey = `${comp.extensionId}:${comp.componentId}:${currentProjectDir}:${currentTaskId}`;
          loadedComponentsRef.current.set(componentKey, comp);

          void loadExtensionComponentData(
            api,
            comp.extensionId,
            comp.componentId,
            currentProjectDir,
            currentTaskId,
            true, // forceRefresh
          );
        });
      }
    });
  }, [api, currentProjectDir, currentTaskId, components]);

  const componentLibraries = useMemo(() => ({ ...componentProps.libraries, ...libraries }), [componentProps.libraries, libraries]);

  const renderComponents = useCallback(() => {
    if (!components) {
      return [];
    }

    if (!icons) {
      return [];
    }

    return components.map((comp) => (
      <ExtensionComponentRenderer
        key={`${comp.extensionId}-${comp.componentId}`}
        component={comp}
        componentProps={componentProps}
        additionalProps={additionalProps}
        libraries={componentLibraries}
        currentProjectDir={currentProjectDir}
        currentTaskId={currentTaskId}
        currentActionProjectDir={currentActionProjectDir}
        currentActionTaskId={currentActionTaskId}
        api={api}
      />
    ));
  }, [
    components,
    componentProps,
    additionalProps,
    componentLibraries,
    currentProjectDir,
    currentTaskId,
    currentActionProjectDir,
    currentActionTaskId,
    api,
    icons,
  ]);

  return {
    components,
    renderComponents,
    isEmpty: !components || components.length === 0,
    componentProps,
    componentLibraries,
    api,
    currentProjectDir,
    currentTaskId,
    currentActionProjectDir,
    currentActionTaskId,
  };
};
