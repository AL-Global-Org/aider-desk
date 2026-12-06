import { Model, ModelModality, ProviderProfile, SettingsData } from '@common/types';
import { isMartLlmProvider, MartLlmProvider } from '@common/agent';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

import { getDefaultModelInfo, getDefaultUsageReport } from './default';

import type { LanguageModel } from 'ai';

import { AIDER_DESK_TITLE, AIDER_DESK_WEBSITE } from '@/constants';
import { AiderModelMapping, LlmProviderStrategy, LoadModelsResponse } from '@/models';
import logger from '@/logger';
import { getEffectiveEnvironmentVariable } from '@/utils';

const MARTLLM_BASE_URL = 'https://api.martllm.com/v1';

interface MartLlmPricing {
  prompt?: string;
  completion?: string;
  input_cache_read?: string;
}

interface MartLlmModel {
  id: string;
  type?: string;
  context_length?: number;
  max_output_tokens?: number;
  input_modalities?: string[];
  supports_tools?: boolean;
  pricing?: MartLlmPricing;
}

interface MartLlmModelsResponse {
  data?: MartLlmModel[];
}

// Prices are USD per token as decimal strings (the cheapest offer at load time)
const parsePrice = (value: string | undefined): number | undefined => {
  const price = Number(value);
  return value !== undefined && Number.isFinite(price) && price > 0 ? price : undefined;
};

const MODALITY_MAP: Record<string, ModelModality> = {
  text: ModelModality.Text,
  image: ModelModality.Image,
  audio: ModelModality.Audio,
  video: ModelModality.Video,
  file: ModelModality.Pdf,
};

const parseModalities = (values: string[] | undefined): ModelModality[] =>
  (values ?? []).map((value) => MODALITY_MAP[value]).filter((value): value is ModelModality => value !== undefined);

const toModel = (model: MartLlmModel, profileId: string): Model => {
  const input = parseModalities(model.input_modalities);

  return {
    id: model.id,
    providerId: profileId,
    maxInputTokens: model.context_length,
    maxOutputTokensLimit: model.max_output_tokens,
    inputCostPerToken: parsePrice(model.pricing?.prompt),
    outputCostPerToken: parsePrice(model.pricing?.completion),
    cacheReadInputTokenCost: parsePrice(model.pricing?.input_cache_read),
    supportsTools: model.supports_tools,
    modalities: input.length > 0 ? { input, output: [ModelModality.Text] } : undefined,
  } satisfies Model;
};

const loadMartLlmModels = async (profile: ProviderProfile, settings: SettingsData): Promise<LoadModelsResponse> => {
  if (!isMartLlmProvider(profile.provider)) {
    return { models: [], success: false };
  }

  const provider = profile.provider as MartLlmProvider;
  const apiKey = provider.apiKey || '';

  const apiKeyEnv = getEffectiveEnvironmentVariable('MARTLLM_API_KEY', settings);

  const effectiveApiKey = apiKey || apiKeyEnv?.value;

  if (!effectiveApiKey) {
    return { models: [], success: false };
  }

  try {
    const response = await fetch(`${MARTLLM_BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${effectiveApiKey}` },
    });
    if (!response.ok) {
      const errorMsg = `MartLLM models API response failed: ${response.status} ${response.statusText} ${await response.text()}`;
      logger.debug(errorMsg);
      return { models: [], success: false, error: errorMsg };
    }

    const data = (await response.json()) as MartLlmModelsResponse;
    const models = data.data?.filter((model) => !model.type || model.type === 'chat').map((model) => toModel(model, profile.id)) || [];

    logger.info(`Loaded ${models.length} MartLLM models for profile ${profile.id}`);
    return { models, success: true };
  } catch (error) {
    const errorMsg = typeof error === 'string' ? error : error instanceof Error ? error.message : 'Unknown error loading MartLLM models';
    logger.warn('Failed to fetch MartLLM models via API:', error);
    return { models: [], success: false, error: errorMsg };
  }
};

const hasMartLlmEnvVars = (settings: SettingsData): boolean => {
  return !!getEffectiveEnvironmentVariable('MARTLLM_API_KEY', settings)?.value;
};

const getMartLlmAiderMapping = (provider: ProviderProfile, modelId: string, settings: SettingsData, projectDir: string): AiderModelMapping => {
  const martLlmProvider = provider.provider as MartLlmProvider;
  const envVars: Record<string, string> = {};

  if (martLlmProvider.apiKey) {
    envVars.OPENAI_API_KEY = martLlmProvider.apiKey;
  } else {
    const effectiveVar = getEffectiveEnvironmentVariable('MARTLLM_API_KEY', settings, projectDir);
    if (effectiveVar) {
      envVars.OPENAI_API_KEY = effectiveVar.value;
    }
  }

  envVars.OPENAI_API_BASE = MARTLLM_BASE_URL;

  return {
    modelName: `openai/${modelId}`,
    environmentVariables: envVars,
  };
};

const createMartLlmLlm = (profile: ProviderProfile, model: Model, settings: SettingsData, projectDir: string): LanguageModel => {
  const provider = profile.provider as MartLlmProvider;
  let apiKey = provider.apiKey;

  if (!apiKey) {
    const effectiveVar = getEffectiveEnvironmentVariable('MARTLLM_API_KEY', settings, projectDir);
    if (effectiveVar) {
      apiKey = effectiveVar.value;
      logger.debug(`Loaded MARTLLM_API_KEY from ${effectiveVar.source}`);
    }
  }

  if (!apiKey) {
    throw new Error(`API key is required for ${provider.name}. Check Providers settings or Aider environment variables (MARTLLM_API_KEY).`);
  }

  const compatibleProvider = createOpenAICompatible({
    name: provider.name,
    apiKey,
    baseURL: MARTLLM_BASE_URL,
    headers: {
      ...profile.headers,
      'HTTP-Referer': AIDER_DESK_WEBSITE,
      'X-Title': AIDER_DESK_TITLE,
    },
    includeUsage: true,
  });
  return compatibleProvider(model.id);
};

export const martLlmProviderStrategy: LlmProviderStrategy = {
  createLlm: createMartLlmLlm,
  getUsageReport: getDefaultUsageReport,

  loadModels: loadMartLlmModels,
  hasEnvVars: hasMartLlmEnvVars,
  getAiderMapping: getMartLlmAiderMapping,
  getModelInfo: getDefaultModelInfo,
};
