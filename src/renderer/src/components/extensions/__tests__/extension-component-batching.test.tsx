import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { ExtensionUIComponent, ExtensionUIRefreshData } from '@common/types';
import { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMockApi } from '@/__tests__/mocks/api';
import { useExtensionComponentsWrapper } from '@/components/extensions/useExtensionComponentsWrapper';
import { ApiProvider } from '@/contexts/ApiContext';
import { useExtensionUIStore } from '@/stores/extensionUIStore';

vi.mock('@/contexts/ExtensionsContext', () => ({
  useExtensions: () => ({ componentProps: { projectDir: '/project', task: { id: 'active' } } }),
}));

vi.mock('@/utils/extension-icons', () => ({ useReactIcons: () => undefined }));

const component = (placement: string, componentId: string): ExtensionUIComponent => ({
  extensionId: 'example',
  componentId,
  placement,
  jsx: '<div />',
});

const originalApi = window.api;

const setup = () => {
  const listeners = new Set<(data: ExtensionUIRefreshData) => void>();
  const api = createMockApi({
    onExtensionUIRefresh: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  window.api = api;
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider>{children}</ApiProvider>;
  return {
    api,
    wrapper,
    emit: (data: ExtensionUIRefreshData) => act(() => [...listeners].forEach((listener) => listener(data))),
  };
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

afterEach(() => {
  cleanup();
  const store = useExtensionUIStore.getState();
  store.cleanupProjectCache('/project');
  store.cleanupProjectCache('/other');
  store.invalidateData();
  useExtensionUIStore.setState({ componentsMap: new Map() });
  window.api = originalApi;
  vi.restoreAllMocks();
});

describe('batched extension component discovery', () => {
  it('shares discovery across placements and caches an empty placement without losing component order', async () => {
    const { api, wrapper } = setup();
    const first = component('task-top-bar-left', 'first');
    const second = component('task-top-bar-left', 'second');
    api.getExtensionUIComponents.mockResolvedValue([first, second]);

    const { result } = renderHook(
      () => ({
        toolbar: useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }).components,
        status: useExtensionComponentsWrapper({ placement: 'task-status-bar-left' }).components,
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current).toEqual({ toolbar: [first, second], status: [] }));
    expect(api.getExtensionUIComponents).toHaveBeenCalledExactlyOnceWith(undefined, '/project', 'active');
  });

  it('reloads only matching scopes and discovers added, moved, and removed components', async () => {
    const { api, wrapper, emit } = setup();
    const old = component('task-top-bar-left', 'old');
    const moved = component('task-status-bar-left', 'old');
    const badge = component('task-sidebar-item-badges', 'badge');
    const added = { ...component('task-top-bar-left', 'added'), extensionId: 'new-extension' };
    api.getExtensionUIComponents.mockImplementation(async (_placement, _project, taskId) => (taskId === 'row' ? [badge] : [old]));

    const { result } = renderHook(
      () => ({
        toolbar: useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }).components,
        status: useExtensionComponentsWrapper({ placement: 'task-status-bar-left' }).components,
        badge: useExtensionComponentsWrapper({ placement: 'task-sidebar-item-badges', taskId: 'row' }).components,
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).toEqual({ toolbar: [old], status: [], badge: [badge] }));
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(2);
    expect(api.getExtensionUIComponents).toHaveBeenCalledWith('task-sidebar-item-badges', '/project', 'row');

    api.getExtensionUIComponents.mockResolvedValueOnce([added]);
    emit({ extensionId: 'new-extension', projectDir: '/project', taskId: 'active', reloadComponents: true });
    await waitFor(() => expect(result.current).toEqual({ toolbar: [old, added], status: [], badge: [badge] }));
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(3);
    expect(api.getExtensionUIComponents).toHaveBeenLastCalledWith(undefined, '/project', 'active', 'new-extension');

    api.getExtensionUIComponents.mockResolvedValueOnce([moved]);
    emit({ extensionId: 'example', projectDir: '/project', taskId: 'active', reloadComponents: true });
    await waitFor(() => expect(result.current).toEqual({ toolbar: [added], status: [moved], badge: [badge] }));
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(4);
    expect(api.getExtensionUIComponents).toHaveBeenLastCalledWith(undefined, '/project', 'active', 'example');

    api.getExtensionUIComponents.mockResolvedValueOnce([]);
    emit({ projectDir: '/project', taskId: 'active', reloadComponents: true });
    await waitFor(() => expect(result.current).toEqual({ toolbar: [], status: [], badge: [badge] }));
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(5);
  });

  it('keeps existing components mounted during reload and preserves references for unchanged components', async () => {
    const { api, wrapper, emit } = setup();
    const stableToolbar: ExtensionUIComponent = {
      ...component('task-top-bar-left', 'stable'),
      extensionId: 'ext-a',
      loadData: true,
      noDataCache: true,
    };
    const otherStatus: ExtensionUIComponent = {
      ...component('task-status-bar-left', 'status-a'),
      extensionId: 'ext-a',
    };
    const reloadable: ExtensionUIComponent = {
      ...component('task-top-bar-left', 'dynamic'),
      extensionId: 'ext-b',
      jsx: '<div>v1</div>',
    };
    const updatedReloadable: ExtensionUIComponent = {
      ...reloadable,
      jsx: '<div>v2</div>',
    };

    const reloadDeferred = deferred<ExtensionUIComponent[]>();
    api.getExtensionUIComponents.mockResolvedValueOnce([stableToolbar, otherStatus, reloadable]).mockReturnValueOnce(reloadDeferred.promise);

    const { result } = renderHook(
      () => ({
        toolbar: useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }).components,
        status: useExtensionComponentsWrapper({ placement: 'task-status-bar-left' }).components,
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current).toEqual({ toolbar: [stableToolbar, reloadable], status: [otherStatus] }));
    await waitFor(() => expect(api.getUIExtensionData).toHaveBeenCalledTimes(1));

    const initialToolbarComponent = result.current.toolbar?.[0];
    const initialStatusArray = result.current.status;

    // Trigger targeted reload for ext-b while response is still pending
    emit({ extensionId: 'ext-b', projectDir: '/project', reloadComponents: true });

    // Components must stay mounted (not flip to undefined or empty) while reloading
    expect(result.current.toolbar).toEqual([stableToolbar, reloadable]);
    expect(result.current.status).toBe(initialStatusArray);

    await act(async () => reloadDeferred.resolve([updatedReloadable]));

    await waitFor(() => expect(result.current.toolbar).toEqual([stableToolbar, updatedReloadable]));
    // Unchanged sibling component and unaffected placement keep exact references
    expect(result.current.toolbar?.[0]).toBe(initialToolbarComponent);
    expect(result.current.status).toBe(initialStatusArray);
    // Unchanged noDataCache sibling must not re-fetch its data
    expect(api.getUIExtensionData).toHaveBeenCalledTimes(1);
  });

  it('supports concurrent targeted reloads for different extensions and discards stale responses', async () => {
    const { api, wrapper, emit } = setup();
    const compA1: ExtensionUIComponent = { ...component('task-top-bar-left', 'a'), extensionId: 'ext-a', jsx: '<div>a1</div>' };
    const compB1: ExtensionUIComponent = { ...component('task-status-bar-left', 'b'), extensionId: 'ext-b', jsx: '<div>b1</div>' };
    const compAStale: ExtensionUIComponent = { ...compA1, jsx: '<div>a-stale</div>' };
    const compAFresh: ExtensionUIComponent = { ...compA1, jsx: '<div>a-fresh</div>' };
    const compB2: ExtensionUIComponent = { ...compB1, jsx: '<div>b2</div>' };

    const deferredAStale = deferred<ExtensionUIComponent[]>();
    const deferredB = deferred<ExtensionUIComponent[]>();
    const deferredAFresh = deferred<ExtensionUIComponent[]>();

    api.getExtensionUIComponents
      .mockResolvedValueOnce([compA1, compB1])
      .mockReturnValueOnce(deferredAStale.promise)
      .mockReturnValueOnce(deferredB.promise)
      .mockReturnValueOnce(deferredAFresh.promise);

    const { result } = renderHook(
      () => ({
        toolbar: useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }).components,
        status: useExtensionComponentsWrapper({ placement: 'task-status-bar-left' }).components,
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current).toEqual({ toolbar: [compA1], status: [compB1] }));

    emit({ extensionId: 'ext-a', projectDir: '/project', reloadComponents: true });
    await waitFor(() => expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(2));

    emit({ extensionId: 'ext-b', projectDir: '/project', reloadComponents: true });
    emit({ extensionId: 'ext-a', projectDir: '/project', reloadComponents: true });
    await waitFor(() => expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(4));

    await act(async () => {
      deferredB.resolve([compB2]);
      deferredAFresh.resolve([compAFresh]);
    });
    await waitFor(() => expect(result.current).toEqual({ toolbar: [compAFresh], status: [compB2] }));

    await act(async () => deferredAStale.resolve([compAStale]));
    expect(result.current).toEqual({ toolbar: [compAFresh], status: [compB2] });
  });

  it('invalidates project discovery without invalidating global or other project scopes', async () => {
    const { api, emit, wrapper } = setup();
    const store = useExtensionUIStore.getState();
    const toolbar = component('task-top-bar-left', 'toolbar');
    api.getExtensionUIComponents.mockResolvedValue([toolbar]);
    renderHook(() => undefined, { wrapper });

    await Promise.all([
      store.loadComponents(api),
      store.loadComponents(api, undefined, '/project'),
      store.loadComponents(api, undefined, '/project', 'active'),
      store.loadComponents(api, undefined, '/other', 'active'),
    ]);
    emit({ projectDir: '/project', reloadComponents: true });

    expect(store.getComponents()).toEqual([toolbar]);
    expect(store.getComponents(undefined, '/project')).toBeUndefined();
    expect(store.getComponents(undefined, '/project', 'active')).toBeUndefined();
    expect(store.getComponents(undefined, '/other', 'active')).toEqual([toolbar]);
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(4);
  });

  it('ignores a stale response when an extension reloads during discovery', async () => {
    const { api, wrapper, emit } = setup();
    const stale = deferred<ExtensionUIComponent[]>();
    const updated = component('task-top-bar-left', 'updated');
    api.getExtensionUIComponents.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([updated]);

    const { result } = renderHook(() => useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }).components, { wrapper });
    await waitFor(() => expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(1));
    emit({ reloadComponents: true });
    await waitFor(() => expect(result.current).toEqual([updated]));
    await act(async () => stale.resolve([component('task-top-bar-left', 'stale')]));
    expect(result.current).toEqual([updated]);
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(2);
  });

  it('keeps targeted component data refresh independent of discovery', async () => {
    const { api, wrapper, emit } = setup();
    api.getExtensionUIComponents.mockResolvedValue([{ ...component('task-top-bar-left', 'data'), loadData: true }]);
    renderHook(() => useExtensionComponentsWrapper({ placement: 'task-top-bar-left' }), { wrapper });
    await waitFor(() => expect(api.getUIExtensionData).toHaveBeenCalledTimes(1));
    emit({ projectDir: '/project', taskId: 'active', extensionId: 'example', componentId: 'data' });
    await waitFor(() => expect(api.getUIExtensionData).toHaveBeenCalledTimes(2));
    expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(1);
  });

  it('keeps failed batches retryable and prevents pending results from restoring a cleaned-up scope', async () => {
    const { api } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = useExtensionUIStore.getState();
    const pending = deferred<ExtensionUIComponent[]>();
    const toolbar = component('task-top-bar-left', 'toolbar');
    api.getExtensionUIComponents.mockRejectedValueOnce(new Error('Unavailable')).mockReturnValueOnce(pending.promise).mockResolvedValueOnce([toolbar]);

    expect(await store.loadComponents(api, 'task-top-bar-left', '/project', 'active')).toEqual([]);
    expect(store.getComponents('task-top-bar-left', '/project', 'active')).toBeUndefined();
    const load = store.loadComponents(api, 'task-top-bar-left', '/project', 'active');
    await waitFor(() => expect(api.getExtensionUIComponents).toHaveBeenCalledTimes(2));
    store.cleanupTaskCache('/project', 'active');
    pending.resolve([toolbar]);
    await load;
    expect(store.getComponents('task-top-bar-left', '/project', 'active')).toBeUndefined();
    expect(await store.loadComponents(api, 'task-top-bar-left', '/project', 'active')).toEqual([toolbar]);
  });
});
