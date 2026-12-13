import { McpServerConfig, McpServerScope } from '@common/types';
import { useMemo, ChangeEvent, useState } from 'react';
import { z } from 'zod/v3';
import { useTranslation } from 'react-i18next';

import { TextArea } from '@/components/common/TextArea';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';

const ServerConfigRecordSchema = z.record(
  z.union([
    z.object({
      command: z.string(),
      args: z.array(z.string()).readonly().optional(),
      env: z.record(z.string()).readonly().optional(),
      url: z.undefined().optional(),
      scope: z.nativeEnum(McpServerScope).optional(),
    }),
    z.object({
      url: z.string().url(),
      headers: z.record(z.string()).readonly().optional(),
      scope: z.nativeEnum(McpServerScope).optional(),
    }),
  ]),
);

type Props = {
  name: string;
  config: McpServerConfig;
  onSave: (oldName: string, newName: string, config: McpServerConfig) => void;
};

export const McpServerConfigEditor = ({ name, config, onSave }: Props) => {
  const { t } = useTranslation();
  const [serverName, setServerName] = useState(name);
  const [configJSON, setConfigJSON] = useState(() => JSON.stringify(config, null, 2));

  const parseConfig = (text: string) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  };

  const validity = useMemo((): { isValid: false; reason: 'name' | 'json' } | { isValid: true; config: McpServerConfig } => {
    if (!serverName.trim()) {
      return { isValid: false, reason: 'name' };
    }
    const parsed = parseConfig(configJSON);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { isValid: false, reason: 'json' };
    }
    const result = ServerConfigRecordSchema.safeParse({ [serverName.trim()]: parsed });
    if (!result.success) {
      return { isValid: false, reason: 'json' };
    }
    const savedConfig = (result.data as Record<string, McpServerConfig>)[serverName.trim()];
    if (!savedConfig) {
      return { isValid: false, reason: 'json' };
    }
    return { isValid: true, config: savedConfig };
  }, [serverName, configJSON]);

  const handleNameChange = (e: ChangeEvent<HTMLInputElement>) => {
    setServerName(e.target.value);
  };

  const handleConfigChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setConfigJSON(e.target.value);
  };

  const handleSave = () => {
    if (validity.isValid) {
      onSave(name, serverName.trim(), validity.config);
    }
  };

  const hasChanges = serverName !== name || configJSON !== JSON.stringify(config, null, 2);

  return (
    <div className="border border-border-default-dark rounded p-3">
      <div className="space-y-2">
        <Input
          label={<span className="text-xs">{t('mcp.serverName')}</span>}
          value={serverName}
          onChange={handleNameChange}
          size="sm"
          wrapperClassName="max-w-sm"
        />
        <TextArea
          value={configJSON}
          onChange={handleConfigChange}
          rows={10}
          className={`w-full p-2 font-mono text-xs ${!validity.isValid && validity.reason === 'json' ? 'border-error-emphasis focus:border-error-emphasis' : ''}`}
          wrapperClassName="max-h-[400px]"
        />
        <div className="text-2xs text-text-secondary">
          <p>{t('mcpServer.additionalProperties')}:</p>
          <div className="mt-1">
            {/* eslint-disable-next-line i18next/no-literal-string -- JSON property name */}
            <span className="font-semibold text-text-primary">scope</span>
            <span> — {t('mcpServer.scopeDescription')}</span>
            <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
              <li>{t('mcpServer.scopeProject')}</li>
              <li>{t('mcpServer.scopeTask')}</li>
              <li>{t('mcpServer.scopeGlobal')}</li>
            </ul>
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={handleSave} variant="contained" disabled={!validity.isValid || !hasChanges} size="sm">
            {t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  );
};
