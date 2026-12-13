import { McpOAuthStatus, McpServerConfig, McpSkill, McpTool } from '@common/types';
import { clsx } from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaSyncAlt, FaTrash } from 'react-icons/fa';

import { McpOAuthControls } from './McpOAuthControls';
import { McpServerConfigEditor } from './McpServerConfigEditor';
import { McpSkillCard } from './McpSkillCard';
import { McpToolCard } from './McpToolCard';

import { IconButton } from '@/components/common/IconButton';
import { Tabs } from '@/components/common/Tabs';

type Props = {
  serverName: string;
  config: McpServerConfig;
  tools: McpTool[] | null;
  skills: McpSkill[] | null;
  loading: boolean;
  skillsLoading: boolean;
  skillsError: string | null;
  error: string | null;
  onReload: () => void;
  onRemove: () => void;
  onUpdateServer: (oldName: string, newName: string, config: McpServerConfig) => void;
};

enum ServerTab {
  Config = 'config',
  Tools = 'tools',
  Skills = 'skills',
}

export const McpServerToolsPanel = ({
  serverName,
  config,
  tools,
  skills,
  loading,
  skillsLoading,
  skillsError,
  error,
  onReload,
  onRemove,
  onUpdateServer,
}: Props) => {
  const { t } = useTranslation();
  const [oauthStatus, setOAuthStatus] = useState(McpOAuthStatus.NotRequired);
  const [oauthRefreshTrigger, setOAuthRefreshTrigger] = useState(0);
  const [activeTab, setActiveTab] = useState<ServerTab>(ServerTab.Config);

  const handleRefresh = useCallback(() => {
    onReload();
  }, [onReload]);

  const handleOAuthAuthenticated = useCallback(() => {
    onReload();
  }, [onReload]);

  const handleOAuthDisconnected = useCallback(() => {
    setOAuthRefreshTrigger((value) => value + 1);
    onReload();
  }, [onReload]);

  const handleOAuthStatusChange = useCallback((status: McpOAuthStatus) => {
    setOAuthStatus(status);
  }, []);

  // A late tools-load failure with an auth error means OAuth discovery has completed in the main
  // process; re-fetch the OAuth status so the Connect control appears without reselecting the server.
  useEffect(() => {
    if (error?.includes('McpAuthenticationRequiredError') || error?.includes('requires OAuth authentication')) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOAuthRefreshTrigger((value) => value + 1);
    }
  }, [error]);

  const isAuthError =
    oauthStatus === McpOAuthStatus.AuthenticationRequired ||
    oauthStatus === McpOAuthStatus.Authorizing ||
    !!error?.includes('McpAuthenticationRequiredError') ||
    !!error?.includes('requires OAuth authentication');

  const tabs = [
    { id: ServerTab.Config, label: t('mcp.tabs.config') },
    { id: ServerTab.Tools, label: tools ? `${t('mcp.tabs.tools')} (${tools.length})` : t('mcp.tabs.tools') },
    { id: ServerTab.Skills, label: skills ? `${t('mcp.tabs.skills')} (${skills.length})` : t('mcp.tabs.skills') },
  ];

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId as ServerTab);
  };

  return (
    <div className="flex flex-col h-full min-w-0">
      {/* Server header */}
      <div className="px-6 pt-5 pb-1">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="text-sm font-medium text-text-primary truncate">{serverName}</div>
          <div className="flex items-center gap-2">
            {loading || skillsLoading ? <span className="text-xs text-text-muted-light">{t('common.loading')}</span> : null}
            <IconButton
              icon={<FaTrash className="w-3.5 h-3.5" />}
              onClick={onRemove}
              tooltip={t('common.remove')}
              className="p-2 rounded hover:bg-bg-tertiary hover:text-error"
            />
            <IconButton
              icon={<FaSyncAlt className={clsx('w-3.5 h-3.5', (loading || skillsLoading) && 'animate-spin')} />}
              onClick={handleRefresh}
              tooltip={t('mcp.reloadServer')}
              className="p-2 rounded hover:bg-bg-tertiary"
            />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 pb-2">
        <div className="max-w-3xl mx-auto">
          <Tabs tabs={tabs} activeTabId={activeTab} onTabChange={handleTabChange} />
        </div>
      </div>

      {/* Tab content */}
      <div className="flex-1 min-h-0 overflow-hidden px-6 pb-4">
        <div className="max-w-3xl mx-auto py-2 pr-1 max-h-full overflow-y-auto scrollbar-thin scrollbar-track-transparent scrollbar-thumb-bg-tertiary">
          {activeTab === ServerTab.Config && (
            <>
              <McpOAuthControls
                serverName={serverName}
                config={config}
                refreshTrigger={oauthRefreshTrigger}
                onAuthenticated={handleOAuthAuthenticated}
                onDisconnected={handleOAuthDisconnected}
                onStatusChange={handleOAuthStatusChange}
                borderless
              />
              <div className="mt-2">
                <McpServerConfigEditor name={serverName} config={config} onSave={onUpdateServer} />
              </div>
            </>
          )}
          {activeTab === ServerTab.Tools && (
            <>
              {loading ? (
                <div className="text-xs text-text-muted p-2">{t('common.loading')}</div>
              ) : isAuthError ? (
                <div className="text-xs text-text-muted-light p-4">{t('mcp.oauthRequiredHint')}</div>
              ) : error ? (
                <div className="text-xs text-error-light p-4">{error}</div>
              ) : tools && tools.length > 0 ? (
                <div className="space-y-2">
                  {tools.map((tool) => (
                    <McpToolCard key={tool.name} tool={tool} />
                  ))}
                </div>
              ) : (
                <div className="text-xs text-text-muted p-4">{t('mcp.noToolsFound')}</div>
              )}
            </>
          )}
          {activeTab === ServerTab.Skills && (
            <>
              {skillsLoading ? (
                <div className="text-xs text-text-muted p-2">{t('common.loading')}</div>
              ) : isAuthError ? (
                <div className="text-xs text-text-muted-light p-4">{t('mcp.oauthRequiredHint')}</div>
              ) : skillsError ? (
                <div className="text-xs text-error-light p-4">{skillsError}</div>
              ) : skills === null ? (
                <div className="text-xs text-text-muted p-4">{t('mcp.noSkillsExtension')}</div>
              ) : skills.length > 0 ? (
                <div className="space-y-2">
                  {skills.map((skill) => (
                    <McpSkillCard key={skill.uri} skill={skill} />
                  ))}
                </div>
              ) : (
                <div className="text-xs text-text-muted p-4">{t('mcp.noSkillsFound')}</div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
