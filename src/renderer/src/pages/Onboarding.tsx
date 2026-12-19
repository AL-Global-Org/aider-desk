import { useCallback, useEffect, useRef, useState } from 'react';
import { HiArrowRight, HiArrowLeft } from 'react-icons/hi2';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { isEqual } from 'lodash';
import { DEFAULT_AGENT_PROFILE, DEFAULT_AGENT_PROFILES, DEFAULT_PROVIDER_MODELS } from '@common/agent';
import { ProjectSettings, SettingsData } from '@common/types';
import { ONBOARDING_STEP_NAMES, OnboardingPath } from '@common/onboarding';
import { findDefaultAiderModel } from '@common/aider';

import { useApi } from '@/contexts/ApiContext';
import { useOnboardingTelemetry } from '@/hooks/useOnboardingTelemetry';
import { useSaveSettings, useSettingsStore } from '@/stores/settingsStore';
import { useAgents } from '@/contexts/AgentsContext';
import { useModelProviders } from '@/contexts/ModelProviderContext';
import { AiderSettings } from '@/components/settings/AiderSettings';
import { LanguageSelector } from '@/components/settings/LanguageSelector';
import { OnboardingProviderSetup } from '@/components/onboarding/OnboardingProviderSetup';
import { OnboardingPathChoice } from '@/components/onboarding/OnboardingPathChoice';
import { OnboardingAgentStep } from '@/components/onboarding/OnboardingAgentStep';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { OnboardingProjectStep, OnboardingProjectStepRef } from '@/components/onboarding/OnboardingProjectStep';
import { OnboardingStepper } from '@/components/onboarding/OnboardingStepper';
import { ExtensionsSettings } from '@/components/settings/ExtensionsSettings';
import { ROUTES } from '@/utils/routes';
import { showErrorNotification, showInfoNotification } from '@/utils/notifications';

export const Onboarding = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const api = useApi();
  const originalSettings = useSettingsStore((state) => state.settings);
  const [isReplay] = useState(() => originalSettings?.onboardingFinished === true);
  const track = useOnboardingTelemetry(!isReplay);
  const saveSettings = useSaveSettings();
  const { profiles: originalAgentProfiles, createProfile, updateProfile, deleteProfile, updateProfilesOrder } = useAgents();
  const { providers, models } = useModelProviders();
  const [localSettings, setLocalSettings] = useState<SettingsData | null>(originalSettings);
  const [agentProfiles, setAgentProfiles] = useState(originalAgentProfiles);
  const [selectedPath, setSelectedPath] = useState<OnboardingPath>('agent');
  const [step, setStep] = useState(1);
  const [isNavigating, setIsNavigating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isStepBusy, setIsStepBusy] = useState(false);
  const [telemetryConsent, setTelemetryConsent] = useState(false);
  const [openedProjectDir, setOpenedProjectDir] = useState<string>();
  const [isProjectStepReady, setIsProjectStepReady] = useState(false);
  const projectStepRef = useRef<OnboardingProjectStepRef>(null);
  const navigationDisabled = isNavigating || isSaving || isStepBusy;
  const hasProvider = providers.some((provider) => !provider.disabled);
  const canSkipStep = (step === 3 && !hasProvider) || (step === 6 && !isProjectStepReady);

  useEffect(() => {
    if (originalSettings) {
      setLocalSettings(originalSettings);
    }
  }, [originalSettings]);

  useEffect(() => {
    setAgentProfiles(originalAgentProfiles);
  }, [originalAgentProfiles]);

  // Point the untouched default agent profile to the first provider configured during onboarding,
  // so the agent doesn't keep a hardcoded provider the user never set up.
  useEffect(() => {
    const primaryProvider = providers.find((provider) => !provider.disabled);
    if (!primaryProvider) {
      return;
    }

    setAgentProfiles((prevProfiles) => {
      let changed = false;
      const nextProfiles = prevProfiles.map((profile) => {
        if (!DEFAULT_AGENT_PROFILES.some((defaultProfile) => defaultProfile.id === profile.id)) {
          return profile;
        }
        if (profile.provider !== DEFAULT_AGENT_PROFILE.provider || profile.model !== DEFAULT_AGENT_PROFILE.model) {
          return profile;
        }

        const providerModels = models.filter((model) => model.providerId === primaryProvider.id);
        const defaultModel = DEFAULT_PROVIDER_MODELS[primaryProvider.provider.name] ?? providerModels[0]?.id;
        if (!defaultModel) {
          return profile;
        }

        changed = true;
        return { ...profile, provider: primaryProvider.id, model: defaultModel };
      });

      return changed ? nextProfiles : prevProfiles;
    });
  }, [providers, models, originalAgentProfiles]);

  const branchStepTitle = selectedPath === 'aider' ? t('onboarding.steps.aider') : t('onboarding.steps.agent');

  const steps = [
    { title: t('onboarding.steps.welcome') },
    { title: t('onboarding.steps.choosePath') },
    { title: t('onboarding.steps.connectModel') },
    { title: branchStepTitle },
    { title: t('onboarding.steps.extensions') },
    { title: t('onboarding.steps.openProject') },
    { title: t('onboarding.steps.finish') },
  ];

  const StepHeading = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <div className="sticky -top-4 z-10 bg-bg-primary-light pt-4 pb-4 text-center">
      <h2 className="text-xl font-bold text-text-primary uppercase">{title}</h2>
      {subtitle && <p className="text-text-tertiary text-sm mt-2">{subtitle}</p>}
    </div>
  );

  // Persist step edits (agent profiles + settings) as soon as the user leaves a step.
  // Main-process broadcasts (e.g. project open on step 6) can reset local state mid-flow,
  // so waiting for Finish to batch-save would silently lose the user's choices.
  const persistStepProgress = async () => {
    if (isReplay || !localSettings) {
      return;
    }

    try {
      const originalProfileIds = new Set(originalAgentProfiles.map((p) => p.id));
      const currentProfileIds = new Set(agentProfiles.map((p) => p.id));

      for (const profileId of originalProfileIds) {
        if (!currentProfileIds.has(profileId)) {
          await deleteProfile(profileId);
        }
      }

      for (const profile of agentProfiles) {
        if (!originalProfileIds.has(profile.id)) {
          await createProfile(profile);
        } else {
          const originalProfile = originalAgentProfiles.find((p) => p.id === profile.id);
          if (originalProfile && !isEqual(originalProfile, profile)) {
            await updateProfile(profile);
          }
        }
      }

      if (
        !isEqual(
          agentProfiles.map((p) => p.id),
          originalAgentProfiles.map((p) => p.id),
        )
      ) {
        await updateProfilesOrder(agentProfiles);
      }

      const mode = selectedPath === 'aider' ? 'code' : 'agent';
      await saveSettings({
        ...localSettings,
        taskSettings: {
          ...localSettings.taskSettings,
          defaultProjectMode: mode,
          defaultTaskMode: 'last',
        },
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to persist onboarding step progress:', error);
    }
  };

  const handleNext = async () => {
    if (navigationDisabled) {
      return;
    }

    try {
      setIsNavigating(true);

      if (step === 6 && !(await projectStepRef.current?.openSelectedProject())) {
        return;
      }

      if (step === 2) {
        void track({ type: 'path', path: selectedPath });
      } else if (step === 3 && !hasProvider) {
        void track({ type: 'providerSkipped' });
      }
      await track({ type: 'step', step, direction: 'forward' });
      setStep(step + 1);
      void persistStepProgress();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Navigation error:', error);
      showErrorNotification(t('onboarding.errors.navigationFailed'));
    } finally {
      setIsNavigating(false);
    }
  };

  const handleBack = async () => {
    if (navigationDisabled || step <= 1) {
      return;
    }

    try {
      setIsNavigating(true);
      await track({ type: 'step', step, direction: 'back' });
      setStep(step - 1);
      void persistStepProgress();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Navigation error:', error);
      showErrorNotification(t('onboarding.errors.navigationFailed'));
    } finally {
      setIsNavigating(false);
    }
  };

  const handleExitReplay = () => navigate(ROUTES.Home, { replace: true });

  const handleFinish = async () => {
    if (navigationDisabled) {
      return;
    }
    if (isReplay) {
      handleExitReplay();
      return;
    }

    try {
      setIsSaving(true);

      if (!localSettings) {
        throw new Error('Settings not available');
      }

      const mode = selectedPath === 'aider' ? 'code' : 'agent';
      if (openedProjectDir) {
        const projectSettings: Partial<ProjectSettings> = { currentMode: mode };
        if (selectedPath === 'aider' && localSettings.aider.mainModel) {
          projectSettings.mainModel = localSettings.aider.mainModel;
        }
        await api.patchProjectSettings(openedProjectDir, projectSettings);
      }

      // Save agent profile changes
      try {
        // Find profiles that were added, updated, or deleted
        const originalProfileIds = new Set(originalAgentProfiles.map((p) => p.id));
        const currentProfileIds = new Set(agentProfiles.map((p) => p.id));

        // Handle deleted profiles
        for (const profileId of originalProfileIds) {
          if (!currentProfileIds.has(profileId)) {
            await deleteProfile(profileId);
          }
        }

        // Handle added and updated profiles
        for (const profile of agentProfiles) {
          if (!originalProfileIds.has(profile.id)) {
            // New profile
            await createProfile(profile);
          } else {
            // Updated profile - check if it actually changed
            const originalProfile = originalAgentProfiles.find((p) => p.id === profile.id);
            if (originalProfile && !isEqual(originalProfile, profile)) {
              await updateProfile(profile);
            }
          }
        }

        // Update profile order if needed
        if (
          !isEqual(
            agentProfiles.map((p) => p.id),
            originalAgentProfiles.map((p) => p.id),
          )
        ) {
          await updateProfilesOrder(agentProfiles);
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to save agent profiles:', error);
      }

      const updatedSettings = await api.saveSettings({
        ...localSettings,
        taskSettings: {
          ...localSettings.taskSettings,
          defaultProjectMode: mode,
          defaultTaskMode: 'last',
        },
        telemetryEnabled: telemetryConsent,
        onboardingFinished: true,
        onboardingFirstAgentHintPending: true,
        onboardingModelReminderPending: !hasProvider,
      });
      useSettingsStore.getState().setSettingsState(updatedSettings);

      showInfoNotification(t('onboarding.complete.success'));
      navigate(ROUTES.Home);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to finish onboarding:', error);
      showErrorNotification(t('onboarding.errors.finishFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLanguageChange = useCallback(
    async (language: string) => {
      const newSettings = { ...localSettings!, language };
      setLocalSettings(newSettings);
      await saveSettings(newSettings);
    },
    [localSettings, saveSettings],
  );

  const handleSelectPath = (path: OnboardingPath) => {
    setSelectedPath(path);
  };

  const handleProviderAdded = (provider: string) => {
    void track({ type: 'providerAdded', provider });
  };

  const renderStep = () => {
    switch (step) {
      case 1:
        return (
          <div className="flex flex-col space-y-4">
            <StepHeading title={t('onboarding.title')} subtitle={t('onboarding.subtitle')} />
            {!isReplay && (
              <div className="w-64">
                <LanguageSelector language={localSettings?.language || 'en'} onChange={handleLanguageChange} hideLabel />
              </div>
            )}
            <p className="text-text-tertiary text-sm">{t('onboarding.description')}</p>
            <ul className="list-disc list-inside text-text-tertiary space-y-2 text-sm">
              <li>{t('onboarding.features.1')}</li>
              <li>{t('onboarding.features.2')}</li>
              <li>{t('onboarding.features.3')}</li>
              <li>{t('onboarding.features.4')}</li>
              <li>{t('onboarding.features.5')}</li>
            </ul>
            <p className="text-text-tertiary text-sm">{t('onboarding.getStarted')}</p>
          </div>
        );
      case 2:
        return (
          <div className="space-y-4">
            <StepHeading title={t('onboarding.choice.title')} subtitle={t('onboarding.choice.description')} />
            <OnboardingPathChoice selectedPath={selectedPath} onSelectPath={handleSelectPath} hideHeading />
          </div>
        );
      case 3:
        return (
          <div className="space-y-4">
            <StepHeading title={t('onboarding.providers.connectTitle')} subtitle={t('onboarding.providers.connectDescription')} />
            <OnboardingProviderSetup onProviderAdded={handleProviderAdded} onBusyChange={setIsStepBusy} />
            <div className="p-3 bg-info-subtle rounded-lg border border-info-light-emphasis">
              <p className="text-xs text-info-lightest">{t('onboarding.providers.setupLater')}</p>
            </div>
          </div>
        );
      case 4:
        if (selectedPath === 'aider') {
          return (
            <div className="space-y-6">
              <StepHeading title={t('onboarding.aider.modelTitle')} subtitle={t('onboarding.aider.modelDescription')} />
              {!findDefaultAiderModel(providers, models) && (
                <div className="p-3 bg-info-subtle rounded-lg border border-info-light-emphasis">
                  <p className="text-xs text-info-lightest">{t('onboarding.aider.noModels')}</p>
                </div>
              )}
              <AiderSettings settings={localSettings!} setSettings={setLocalSettings} onboarding />
              <div className="p-3 bg-info-subtle rounded-lg border border-info-light-emphasis">
                <p className="text-xs text-info-lightest">{t('onboarding.aider.agentSwitchNote')}</p>
              </div>
            </div>
          );
        }

        return (
          <div className="space-y-6">
            <StepHeading title={t('onboarding.agent.configureTitle')} subtitle={t('onboarding.agent.configureDescription')} />

            <OnboardingAgentStep settings={localSettings!} setSettings={setLocalSettings} agentProfiles={agentProfiles} setAgentProfiles={setAgentProfiles} />
          </div>
        );
      case 5:
        return (
          <div className="space-y-4">
            <StepHeading title={t('onboarding.extensions.title')} subtitle={t('onboarding.extensions.description')} />
            <ExtensionsSettings settings={localSettings!} setSettings={setLocalSettings} onboarding />
          </div>
        );
      case 6:
        return (
          <div className="space-y-4">
            <StepHeading title={t('onboarding.project.title')} />
            <OnboardingProjectStep
              ref={projectStepRef}
              onProjectOpened={setOpenedProjectDir}
              onBusyChange={setIsStepBusy}
              onReadyChange={setIsProjectStepReady}
              onRequestNext={handleNext}
              allowAdditionalProject={isReplay}
            />
          </div>
        );
      case 7:
        return (
          <div className="space-y-4">
            <StepHeading title={t('onboarding.complete.title')} subtitle={t('onboarding.complete.description')} />
            <div className="p-3 bg-bg-secondary rounded-lg border border-border-default space-y-2">
              <Checkbox label={t('onboarding.complete.telemetry.enabledLabel')} checked={telemetryConsent} onChange={setTelemetryConsent} size="md" />
              <p className="text-xs text-text-tertiary">{t('onboarding.complete.telemetry.description')}</p>
              <p className="text-xs text-text-tertiary">{t('onboarding.complete.telemetry.funnelNote')}</p>
            </div>
            <div className="space-y-3 pt-2">
              <div>
                <h3 className="text-sm font-semibold text-text-primary">{t('onboarding.complete.customizeTitle')}</h3>
                <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.customizeDescription')}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.general.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.general.description')}</p>
                </div>
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.tasks.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.tasks.description')}</p>
                </div>
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.memory.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.memory.description')}</p>
                </div>
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.mcp.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.mcp.description')}</p>
                </div>
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.voice.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.voice.description')}</p>
                </div>
                <div className="p-3 bg-bg-secondary rounded-lg border border-border-default">
                  <span className="text-xs font-medium text-text-primary">{t('onboarding.complete.usage.title')}</span>
                  <p className="text-xs text-text-tertiary mt-1">{t('onboarding.complete.usage.description')}</p>
                </div>
              </div>
            </div>
            <p className="text-text-tertiary text-sm text-center pt-4">{t('onboarding.complete.ready')}</p>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col h-full p-[4px] bg-bg-primary-light">
      <div className="flex flex-col flex-1 border-2 border-border-default relative overflow-hidden">
        {/* Stepper */}
        <div className="shrink-0 px-4 pt-8">
          <div className="w-full max-w-4xl mx-auto">
            <OnboardingStepper steps={steps} currentStep={step} />
          </div>
        </div>

        {/* Step Content */}
        <div className="flex-1 flex flex-col overflow-hidden px-4">
          <div className="w-full max-w-4xl mx-auto flex-1 min-h-0 flex flex-col overflow-y-auto p-4 scrollbar-thin scrollbar-track-bg-secondary scrollbar-thumb-bg-tertiary hover:scrollbar-thumb-bg-fourth">
            <div className="w-full my-auto">{renderStep()}</div>
          </div>
        </div>

        {/* Navigation Buttons */}
        <div className="shrink-0 px-4 pb-8 pt-2">
          <div className="w-full max-w-4xl mx-auto">
            <div className="flex justify-between">
              <div className="flex gap-2">
                {isReplay && (
                  <Button onClick={handleExitReplay} variant="text" disabled={navigationDisabled}>
                    {t('common.cancel')}
                  </Button>
                )}
                {step > 1 && (
                  <Button onClick={handleBack} variant="text" className="gap-2" disabled={navigationDisabled}>
                    <HiArrowLeft className="w-4 h-4" />
                    {t('common.back')}
                  </Button>
                )}
              </div>
              {step < ONBOARDING_STEP_NAMES.length && (
                <Button onClick={handleNext} className="gap-2" disabled={navigationDisabled}>
                  {isNavigating ? t('common.loading') : canSkipStep ? t('onboarding.skipForNow') : t('common.next')}
                  {!isNavigating && <HiArrowRight className="w-4 h-4" />}
                </Button>
              )}
              {step === ONBOARDING_STEP_NAMES.length && (
                <Button onClick={handleFinish} className="gap-2" disabled={navigationDisabled}>
                  {isSaving ? t('common.loading') : t('onboarding.finish')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
