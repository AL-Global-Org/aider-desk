import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MartLlmProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: MartLlmProvider;
  onChange: (updated: MartLlmProvider) => void;
};

export const MartLlmParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: martLlmKeyEnv } = useEffectiveEnvironmentVariable('MARTLLM_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://console.trymartllm.ai/" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('martllm.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('martllm.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          martLlmKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: martLlmKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'MARTLLM_API_KEY',
              })
        }
      />
    </div>
  );
};
