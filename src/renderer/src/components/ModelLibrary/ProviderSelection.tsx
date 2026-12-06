import { LlmProviderName, AVAILABLE_PROVIDERS } from '@common/agent';
import { AvailableExtension } from '@common/types';
import { useTranslation } from 'react-i18next';
import { ComponentType, useMemo, useState } from 'react';
import { FiArrowLeft, FiBox } from 'react-icons/fi';

import { ProviderCard } from './ProviderCard';

import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { useOfficialProviderExtensions } from '@/hooks/useOfficialProviderExtensions';
import {
  AlibabaPlanIcon,
  AnthropicCompatibleIcon,
  AnthropicIcon,
  AtlasCloudIcon,
  AzureIcon,
  BedrockIcon,
  CerebrasIcon,
  ClinePassIcon,
  DeepseekIcon,
  GeminiIcon,
  GpustackIcon,
  GroqIcon,
  KimiPlanIcon,
  LitellmIcon,
  LlmApiIcon,
  LmStudioIcon,
  MartLlmIcon,
  MinimaxIcon,
  MistralIcon,
  MorseIcon,
  NeuralwattIcon,
  OllamaIcon,
  OpenAiCompatibleIcon,
  OpenAiIcon,
  OpenCodeIcon,
  OpenCodeGoIcon,
  OpenLlmIcon,
  OpenRouterIcon,
  RequestyIcon,
  SyntheticIcon,
  VertexAiIcon,
  ZaiPlanIcon,
} from '@/icons';

const PROVIDER_ICON_MAP: Record<LlmProviderName, ComponentType<{ width?: number; height?: number; className?: string }>> = {
  'alibaba-plan': AlibabaPlanIcon,
  anthropic: AnthropicIcon,
  'anthropic-compatible': AnthropicCompatibleIcon,
  atlascloud: AtlasCloudIcon,
  azure: AzureIcon,
  bedrock: BedrockIcon,
  cerebras: CerebrasIcon,
  clinepass: ClinePassIcon,
  deepseek: DeepseekIcon,
  gemini: GeminiIcon,
  gpustack: GpustackIcon,
  groq: GroqIcon,
  'kimi-plan': KimiPlanIcon,
  litellm: LitellmIcon,
  llmapi: LlmApiIcon,
  lmstudio: LmStudioIcon,
  martllm: MartLlmIcon,
  minimax: MinimaxIcon,
  mistral: MistralIcon,
  morse: MorseIcon,
  neuralwatt: NeuralwattIcon,
  ollama: OllamaIcon,
  openai: OpenAiIcon,
  'openai-compatible': OpenAiCompatibleIcon,
  opencode: OpenCodeIcon,
  'opencode-go': OpenCodeGoIcon,
  openllm: OpenLlmIcon,
  openrouter: OpenRouterIcon,
  requesty: RequestyIcon,
  synthetic: SyntheticIcon,
  'vertex-ai': VertexAiIcon,
  'zai-plan': ZaiPlanIcon,
};

type Props = {
  onSelectProvider: (provider: LlmProviderName) => void;
  onCancel?: () => void;
  showTitle?: boolean;
  /** When set, only these providers are shown initially, with a "Show all" button revealing the rest (incl. extension providers). */
  collapsedProviders?: LlmProviderName[];
};

export const ProviderSelection = ({ onSelectProvider, onCancel, showTitle = true, collapsedProviders }: Props) => {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(!collapsedProviders);
  const { providerExtensions, installingExtensionIds, installExtension } = useOfficialProviderExtensions();

  const isCollapsed = !!collapsedProviders && !showAll;
  const visibleProviders = isCollapsed ? collapsedProviders! : AVAILABLE_PROVIDERS;

  const cards = useMemo(() => {
    const nativeCards = visibleProviders.map((provider) => ({
      key: provider,
      name: t(`providers.${provider}`),
      provider,
      extension: undefined as AvailableExtension | undefined,
    }));

    if (isCollapsed) {
      return nativeCards;
    }

    const extensionCards = providerExtensions.map((extension) => ({
      key: `extension-${extension.id}`,
      name: extension.name,
      provider: undefined as LlmProviderName | undefined,
      extension,
    }));

    return [...nativeCards, ...extensionCards].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [visibleProviders, providerExtensions, t, isCollapsed]);

  const renderCard = (card: (typeof cards)[number]) => {
    if (card.extension) {
      const extension = card.extension;
      return (
        <ProviderCard
          key={card.key}
          name={extension.name}
          icon={extension.iconUrl ? <img src={extension.iconUrl} alt={extension.name} className="w-8 h-8 object-contain" /> : <FiBox size={32} />}
          badge={t('onboarding.providers.extensionChip')}
          loading={installingExtensionIds.has(extension.id)}
          loadingLabel={t('onboarding.providers.installingExtension')}
          onClick={() => void installExtension(extension)}
        />
      );
    }

    const IconComponent = PROVIDER_ICON_MAP[card.provider!];
    return <ProviderCard key={card.key} name={card.name} icon={<IconComponent width={32} height={32} />} onClick={() => onSelectProvider(card.provider!)} />;
  };

  return (
    <div className="h-full">
      <div>
        {showTitle && (
          <div className="relative flex items-center justify-center mb-6 max-w-4xl mx-auto">
            {onCancel && <IconButton icon={<FiArrowLeft size={24} />} onClick={onCancel} tooltip={t('common.back')} className="absolute left-0" />}
            <h2 className="text-md font-bold">{t('modelLibrary.selectProvider')}</h2>
          </div>
        )}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 max-w-4xl mx-auto">{cards.map(renderCard)}</div>
        {isCollapsed && (
          <div className="flex justify-center mt-4">
            <Button variant="text" onClick={() => setShowAll(true)}>
              {t('onboarding.providers.showAll')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
