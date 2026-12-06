import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelModality, ProviderProfile, SettingsData } from '@common/types';

const mockGetEffectiveEnvironmentVariable = vi.fn();

vi.mock('@/utils', () => ({
  getEffectiveEnvironmentVariable: (...args: unknown[]) => mockGetEffectiveEnvironmentVariable(...args),
}));

vi.mock('@/logger');

import { martLlmProviderStrategy } from '../martllm';

const profile = {
  id: 'martllm-test',
  provider: { name: 'martllm', apiKey: 'test-key' },
} as unknown as ProviderProfile;

const settings = { aider: { environmentVariables: '', options: '' } } as unknown as SettingsData;

describe('martllm provider', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockGetEffectiveEnvironmentVariable.mockReset();
  });

  it('maps /v1/models metadata into Model fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'deepseek/deepseek-v4.1-flash',
            type: 'chat',
            context_length: 1048576,
            max_output_tokens: 384000,
            input_modalities: ['text', 'image'],
            supports_tools: true,
            pricing: { prompt: '0.000000010797', completion: '0.000000044676', input_cache_read: '0.000000000216' },
          },
          { id: 'bare/model' },
          { id: 'some/embedding', type: 'embedding' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await martLlmProviderStrategy.loadModels!(profile, settings);

    expect(fetchMock).toHaveBeenCalledWith('https://api.martllm.com/v1/models', { headers: { Authorization: 'Bearer test-key' } });
    expect(result.success).toBe(true);
    expect(result.models).toHaveLength(2);
    expect(result.models[0]).toEqual({
      id: 'deepseek/deepseek-v4.1-flash',
      providerId: 'martllm-test',
      maxInputTokens: 1048576,
      maxOutputTokensLimit: 384000,
      inputCostPerToken: 0.000000010797,
      outputCostPerToken: 0.000000044676,
      cacheReadInputTokenCost: 0.000000000216,
      supportsTools: true,
      modalities: { input: [ModelModality.Text, ModelModality.Image], output: [ModelModality.Text] },
    });
    expect(result.models[1].maxInputTokens).toBeUndefined();
    expect(result.models[1].inputCostPerToken).toBeUndefined();
    expect(result.models[1].modalities).toBeUndefined();
  });

  it('detects MARTLLM_API_KEY from the environment', () => {
    mockGetEffectiveEnvironmentVariable.mockReturnValue({ value: 'k', source: 'env' });
    expect(martLlmProviderStrategy.hasEnvVars(settings)).toBe(true);
    mockGetEffectiveEnvironmentVariable.mockReturnValue(undefined);
    expect(martLlmProviderStrategy.hasEnvVars(settings)).toBe(false);
  });

  it('maps Aider models through the OpenAI-compatible prefix and MartLLM base URL', () => {
    const mapping = martLlmProviderStrategy.getAiderMapping(profile, 'anthropic/claude-sonnet-5.5', settings, '/project');
    expect(mapping).toEqual({
      modelName: 'openai/anthropic/claude-sonnet-5.5',
      environmentVariables: { OPENAI_API_KEY: 'test-key', OPENAI_API_BASE: 'https://api.martllm.com/v1' },
    });
  });
});
