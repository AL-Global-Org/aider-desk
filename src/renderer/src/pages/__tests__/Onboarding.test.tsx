import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentProfile, Model, ProjectData, ProviderProfile, SettingsData } from '@common/types';

import { DEFAULT_AGENT_PROFILE, DEFAULT_PROVIDER_MODELS } from '@common/agent';

import { Onboarding } from '../Onboarding';

import { useSettingsStore } from '@/stores/settingsStore';

const mocks = vi.hoisted(() => ({
  saveSettings: vi.fn(async (settings: SettingsData) => settings),
  trackOnboarding: vi.fn(async () => {}),
  getOpenProjects: vi.fn(async (): Promise<ProjectData[]> => []),
  addOpenProject: vi.fn(),
  startProject: vi.fn(),
  patchProjectSettings: vi.fn(),
  saveProvider: vi.fn(),
  isOpenDialogSupported: vi.fn(() => true),
  showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
  getFilePathSuggestions: vi.fn(async () => []),
  isProjectPath: vi.fn(async () => true),
  checkProject: vi.fn(async () => ({ agents: [], mcpServers: [], extensions: [] })),
  cloneProject: vi.fn(),
  cancelCloneProject: vi.fn(async () => {}),
  createAgentProfile: vi.fn(async (profile: AgentProfile) => profile),
  updateAgentProfile: vi.fn(async (profile: AgentProfile) => profile),
  deleteAgentProfile: vi.fn(async () => {}),
  updateAgentProfilesOrder: vi.fn(async () => {}),
  navigate: vi.fn(),
  providers: [] as ProviderProfile[],
  models: [] as Model[],
  profiles: [] as AgentProfile[],
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('@/stores/settingsStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/stores/settingsStore')>()),
  useSaveSettings: () => mocks.saveSettings,
}));
vi.mock('@/contexts/AgentsContext', () => ({
  useAgents: () => ({
    profiles: mocks.profiles,
    createProfile: mocks.createAgentProfile,
    updateProfile: mocks.updateAgentProfile,
    deleteProfile: mocks.deleteAgentProfile,
    updateProfilesOrder: mocks.updateAgentProfilesOrder,
  }),
}));
vi.mock('@/contexts/ApiContext', () => ({ useApi: () => mocks }));
vi.mock('@/contexts/ModelProviderContext', () => ({
  useModelProviders: () => ({ providers: mocks.providers, models: mocks.models, saveProvider: mocks.saveProvider }),
}));
vi.mock('@/components/ModelLibrary/ProviderHeader', () => ({ ProviderHeader: () => <div>Provider setup</div> }));
vi.mock('@/components/ModelLibrary/ProviderSelection', () => ({
  ProviderSelection: ({ onSelectProvider }: { onSelectProvider: (provider: string) => void }) => (
    <button onClick={() => onSelectProvider('anthropic')}>Choose provider</button>
  ),
}));
vi.mock('@/components/ModelLibrary/ProviderProfileForm', () => ({
  ProviderProfileForm: ({ onSave }: { onSave: (profile: ProviderProfile) => void }) => (
    <button onClick={() => onSave({ id: 'test-provider', name: 'Private profile label', provider: { name: 'anthropic' } })}>Save provider</button>
  ),
}));
vi.mock('@/components/settings/LanguageSelector', () => ({ LanguageSelector: () => null }));
vi.mock('@/components/onboarding/OnboardingAgentStep', () => ({
  OnboardingAgentStep: () => <div>Agent settings</div>,
}));
vi.mock('@/components/settings/ExtensionsSettings', () => ({
  ExtensionsSettings: () => <div>Extensions</div>,
}));
vi.mock('@/utils/notifications', () => ({ showInfoNotification: vi.fn(), showErrorNotification: vi.fn() }));
vi.mock('@/components/ModelSelector', () => ({
  ModelSelector: ({
    selectedModelId,
    labelOnNull,
    onChange,
  }: {
    selectedModelId: string | null;
    labelOnNull: string;
    onChange: (model: Model | null) => void;
  }) => (
    <select aria-label={labelOnNull} value={selectedModelId ?? ''} onChange={(event) => onChange(event.target.value ? mocks.models[0] : null)}>
      <option value="">{labelOnNull}</option>
      {mocks.models.map((model) => (
        <option key={model.id} value={`${model.providerId}/${model.id}`}>
          {model.id}
        </option>
      ))}
    </select>
  ),
}));

const defaults = {
  language: 'en',
  preferredModels: [],
  taskSettings: { defaultProjectMode: 'agent', defaultTaskMode: 'last' },
  aider: {
    options: '',
    environmentVariables: '',
    autoCommits: true,
    cachingEnabled: false,
    watchFiles: false,
    confirmBeforeEdit: false,
    addRuleFiles: true,
  },
} as unknown as SettingsData;

const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};
const next = () => click('common.next');
const chooseAider = async () => {
  await next();
  await click(/onboarding.choice.aider.title/);
  await next();
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.providers = [{ id: 'provider', name: 'Provider', provider: { name: 'anthropic' } }] as ProviderProfile[];
  mocks.models = [{ id: 'available', providerId: 'provider' }] as Model[];
  useSettingsStore.getState().setSettingsState(defaults);
});

describe('Onboarding', () => {
  it('replays a completed wizard without tracking or overwriting onboarding settings', async () => {
    useSettingsStore.getState().setSettingsState({ ...defaults, onboardingFinished: true });
    render(<Onboarding />);
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeVisible();
    await next();
    await next();
    await next();
    await next();
    await next();
    await click('onboarding.skipForNow');
    await click('onboarding.finish');
    expect(mocks.navigate).toHaveBeenCalledWith('/home', { replace: true });
    expect(mocks.trackOnboarding).not.toHaveBeenCalled();
    expect(mocks.saveSettings).not.toHaveBeenCalled();
  });

  it('preserves the chosen Aider model across navigation and saves it as a global default on finish', async () => {
    render(<Onboarding />);
    await chooseAider();
    expect(screen.getByText('Provider setup')).toBeInTheDocument();
    await next();
    expect(screen.getByRole('heading', { name: 'onboarding.aider.modelTitle' })).toBeInTheDocument();
    expect(screen.queryByText('onboarding.aider.noModels')).not.toBeInTheDocument();
    const mainModel = () => within(screen.getByRole('group', { name: 'modelSelector.mainModel' })).getByRole('combobox');
    fireEvent.change(mainModel(), { target: { value: 'provider/available' } });
    await click('common.back');
    await next();
    expect(mocks.trackOnboarding).toHaveBeenCalledWith({ type: 'step', step: 4, direction: 'back' });
    expect(mainModel()).toHaveValue('provider/available');
    await next();
    await next();
    await click('onboarding.skipForNow');
    await click('onboarding.finish');
    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          aider: { ...defaults.aider, mainModel: 'provider/available' },
          taskSettings: { ...defaults.taskSettings, defaultProjectMode: 'code' },
          onboardingFinished: true,
        }),
      ),
    );
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
  });

  it('persists agent profile changes when leaving a step instead of batching them until finish', async () => {
    mocks.profiles = [{ ...DEFAULT_AGENT_PROFILE }] as AgentProfile[];
    render(<Onboarding />);
    await next();
    await next();
    await next();
    await next();

    await waitFor(() =>
      expect(mocks.updateAgentProfile).toHaveBeenCalledWith(
        expect.objectContaining({ id: DEFAULT_AGENT_PROFILE.id, provider: 'provider', model: DEFAULT_PROVIDER_MODELS.anthropic }),
      ),
    );
    expect(mocks.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ taskSettings: expect.objectContaining({ defaultProjectMode: 'agent' }) }),
    );
    expect(mocks.trackOnboarding).not.toHaveBeenCalledWith({ type: 'finish' });
  });

  it('allows provider setup to be skipped and explains how to configure models later', async () => {
    mocks.providers = [];
    mocks.models = [];
    render(<Onboarding />);
    await chooseAider();
    await click('onboarding.skipForNow');
    expect(screen.getByText('onboarding.aider.noModels')).toBeInTheDocument();
    expect(mocks.trackOnboarding).toHaveBeenCalledWith({ type: 'providerSkipped' });
    await next();
    await next();
    await click('onboarding.skipForNow');
    await click('onboarding.finish');
    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ aider: defaults.aider, onboardingFinished: true, onboardingModelReminderPending: true }),
      ),
    );
  });

  it('asks for telemetry consent on the Finish step and saves the choice (off by default)', async () => {
    const { unmount } = render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    await click('onboarding.skipForNow');
    const consentBox = () => within(screen.getByText('onboarding.complete.telemetry.enabledLabel').parentElement!).getByRole('checkbox');
    expect(consentBox()).not.toBeChecked();
    await click('onboarding.finish');
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ telemetryEnabled: false })));
    unmount();

    vi.clearAllMocks();
    useSettingsStore.getState().setSettingsState(defaults);
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    await click('onboarding.skipForNow');
    expect(consentBox()).not.toBeChecked();
    await act(async () => {
      fireEvent.click(screen.getByText('onboarding.complete.telemetry.enabledLabel'));
    });
    expect(consentBox()).toBeChecked();
    await click('onboarding.finish');
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ telemetryEnabled: true })));
  });

  it('defaults to Agent with both choices visible and reports the default selection', async () => {
    render(<Onboarding />);
    await next();
    expect(screen.getByRole('button', { name: /onboarding.choice.agent.title/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /onboarding.choice.aider.title/ })).toHaveAttribute('aria-pressed', 'false');
    await next();
    await next();
    expect(mocks.trackOnboarding.mock.calls).toEqual([
      [{ type: 'start' }],
      [{ type: 'step', step: 1, direction: 'forward' }],
      [{ type: 'path', path: 'agent' }],
      [{ type: 'step', step: 2, direction: 'forward' }],
      [{ type: 'step', step: 3, direction: 'forward' }],
    ]);
    expect(screen.getByText('Agent settings')).toBeInTheDocument();
    expect(screen.queryByText('onboarding.aider.modelTitle')).not.toBeInTheDocument();
  });

  it('shows the Extensions step with the available list before opening the project', async () => {
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    expect(screen.getByRole('heading', { name: 'onboarding.extensions.title' })).toBeVisible();
    expect(screen.getByText('Extensions')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'onboarding.project.title' })).not.toBeInTheDocument();
    await next();
    expect(screen.getByRole('heading', { name: 'onboarding.project.title' })).toBeVisible();
  });

  it('opens the chosen project with Next before Finish and applies the chosen mode in the ready workspace', async () => {
    mocks.addOpenProject.mockResolvedValue([{ baseDir: '/project', active: true }]);
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    expect(screen.getByRole('heading', { name: 'onboarding.project.title' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'common.open' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'common.next' })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText('dialogs.projectPathPlaceholder'), { target: { value: '/project/' } });
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.next' })).toBeVisible());
    expect(screen.queryByRole('button', { name: 'onboarding.skipForNow' })).not.toBeInTheDocument();
    await next();
    expect(mocks.checkProject).toHaveBeenCalledWith('/project/');
    expect(mocks.addOpenProject).toHaveBeenCalledWith('/project/');
    expect(mocks.startProject).toHaveBeenCalledWith('/project');
    expect(screen.getByRole('heading', { name: 'onboarding.complete.title' })).toBeVisible();
    expect(mocks.trackOnboarding).toHaveBeenCalledWith({ type: 'step', step: 6, direction: 'forward' });
    expect(mocks.navigate).not.toHaveBeenCalled();
    await click('onboarding.finish');
    expect(mocks.patchProjectSettings).toHaveBeenCalledWith('/project', { currentMode: 'code' });
    expect(mocks.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ onboardingFirstAgentHintPending: true }));
    expect(mocks.navigate).toHaveBeenCalled();
  });

  it('offers Skip for now and moves on to Finish without opening a project when no folder is chosen', async () => {
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    expect(screen.queryByRole('button', { name: 'common.next' })).not.toBeInTheDocument();
    await click('onboarding.skipForNow');
    expect(screen.getByRole('heading', { name: 'onboarding.complete.title' })).toBeVisible();
    expect(mocks.checkProject).not.toHaveBeenCalled();
  });

  it('offers Skip for now instead of Next when the typed folder is not a project', async () => {
    mocks.isProjectPath.mockResolvedValue(false);
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText('dialogs.projectPathPlaceholder'), { target: { value: '/not-a-project' } });
    });
    expect(await screen.findByText('dialogs.cantOpenProject')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'common.next' })).not.toBeInTheDocument();
    await click('onboarding.skipForNow');
    expect(screen.getByRole('heading', { name: 'onboarding.complete.title' })).toBeVisible();
    expect(mocks.checkProject).not.toHaveBeenCalled();
    mocks.isProjectPath.mockResolvedValue(true);
  });

  it('clones with the Clone button and offers Next once the cloned project is ready', async () => {
    let resolveClone: ((path: string) => void) | undefined;
    mocks.cloneProject.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveClone = resolve;
        }),
    );
    mocks.addOpenProject.mockResolvedValueOnce([{ baseDir: '/cloned/project', active: true }]);
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    await click('dialogs.cloneFromGit');
    fireEvent.change(screen.getByTestId('repository-url-input'), { target: { value: 'https://github.com/owner/repo.git' } });
    expect(screen.queryByRole('button', { name: 'common.next' })).not.toBeInTheDocument();
    await click('common.clone');
    await waitFor(() => expect(screen.getByText('dialogs.cloningProject')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'onboarding.skipForNow' })).toBeDisabled();

    await act(async () => {
      resolveClone?.('/cloned/project');
    });

    await waitFor(() => expect(screen.getByText('onboarding.project.ready')).toBeVisible());
    expect(screen.queryByText('dialogs.cloningProject')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'onboarding.skipForNow' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.next' })).toBeEnabled();
    await next();
    expect(screen.getByRole('heading', { name: 'onboarding.complete.title' })).toBeVisible();
    expect(mocks.startProject).toHaveBeenCalledWith('/cloned/project');
  });

  it('opens the cloned project when cloning again after a cancelled clone', async () => {
    let resolveCancelledClone: ((path: string) => void) | undefined;
    mocks.cloneProject
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveCancelledClone = resolve;
          }),
      )
      .mockResolvedValueOnce('/cloned/project');
    mocks.addOpenProject.mockResolvedValueOnce([{ baseDir: '/cloned/project', active: true }]);
    render(<Onboarding />);
    await chooseAider();
    await next();
    await next();
    await next();
    await click('dialogs.cloneFromGit');
    fireEvent.change(screen.getByTestId('repository-url-input'), { target: { value: 'https://github.com/owner/repo.git' } });
    await click('common.clone');
    await waitFor(() => expect(screen.getByText('dialogs.cloningProject')).toBeInTheDocument());

    await click('common.cancel');
    expect(mocks.cancelCloneProject).toHaveBeenCalled();
    await act(async () => {
      resolveCancelledClone?.('/cancelled/project');
    });
    await click('common.clone');

    await waitFor(() => expect(screen.getByText('onboarding.project.ready')).toBeVisible());
    expect(screen.queryByText('dialogs.cloningProject')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.next' })).toBeEnabled();
    expect(mocks.cloneProject).toHaveBeenCalledTimes(2);
    expect(mocks.startProject).toHaveBeenCalledTimes(1);
    expect(mocks.startProject).toHaveBeenCalledWith('/cloned/project');
  });

  it('reports the provider type only when a new provider is successfully saved', async () => {
    mocks.providers = [];
    mocks.saveProvider.mockRejectedValueOnce(new Error('save failed')).mockResolvedValueOnce(undefined);
    render(<Onboarding />);
    await next();
    await next();
    await click('Choose provider');
    await click('Save provider');
    expect(mocks.trackOnboarding).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'providerAdded' }));
    await click('Save provider');
    expect(mocks.trackOnboarding).toHaveBeenCalledWith({ type: 'providerAdded', provider: 'anthropic' });
  });
});
