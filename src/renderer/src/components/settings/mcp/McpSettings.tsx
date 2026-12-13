import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useState } from 'react';
import { McpServerConfig, McpServersData, McpSkill, McpTool, ProjectData } from '@common/types';
import { extractIpcErrorMessage } from '@common/utils';
import { useTranslation } from 'react-i18next';
import { FaPlus, FaSyncAlt } from 'react-icons/fa';
import { AnimatePresence, motion } from 'framer-motion';
import { RiMenuUnfold4Line } from 'react-icons/ri';
import { HiXMark } from 'react-icons/hi2';

import { McpServerForm } from './McpServerForm';
import { McpServerSidebarItem } from './McpServerSidebarItem';
import { McpServerToolsPanel } from './McpServerToolsPanel';

import { useMcpServers } from '@/contexts/McpServersContext';
import { useApi } from '@/contexts/ApiContext';
import { useResponsive } from '@/hooks/useResponsive';
import { useBooleanState } from '@/hooks/useBooleanState';
import { getPathBasename } from '@/utils/path-utils';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { ScopeSelector } from '@/components/common/ScopeSelector';

type ServerToolsState = {
  tools: McpTool[] | null;
  loading: boolean;
  error: string | null;
};

type ServerSkillsState = {
  skills: McpSkill[] | null;
  loading: boolean;
  error: string | null;
};

type Props = {
  mcpServers?: McpServersData;
  setMcpServers?: Dispatch<SetStateAction<McpServersData>>;
  openProjects?: ProjectData[];
  selectedMcpContext?: string;
};

export const McpSettings = ({ mcpServers, setMcpServers, openProjects = [], selectedMcpContext }: Props) => {
  const { t } = useTranslation();
  const api = useApi();
  const { getScopedServers, addServer, updateServer, removeServer } = useMcpServers();
  const { isMobile } = useResponsive();
  const [isListSidebarOpen, , hideListSidebar, toggleListSidebar] = useBooleanState();

  const [isAddingServer, setIsAddingServer] = useState(false);
  const [selectedServerName, setSelectedServerName] = useState<string | null>(null);
  const [toolsReloadTrigger, setToolsReloadTrigger] = useState(0);
  const [serversTools, setServersTools] = useState<Record<string, ServerToolsState>>({});
  const [selectedServerSkills, setSelectedServerSkills] = useState<ServerSkillsState>({ skills: null, loading: false, error: null });

  const contexts = useMemo(() => ['global', ...openProjects.map((p) => p.baseDir)], [openProjects]);
  const [mcpContext, setMcpContext] = useState<string>(selectedMcpContext || 'global');

  useEffect(() => {
    if (selectedMcpContext !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMcpContext(selectedMcpContext);
    }
  }, [selectedMcpContext]);

  const handleContextChange = (nextContext: string) => {
    setMcpContext(nextContext);
    setServersTools({});
  };

  const getContextDisplayName = () => {
    if (mcpContext === 'global') {
      return 'Global';
    }
    const project = openProjects.find((p) => p.baseDir === mcpContext);
    return project ? getPathBasename(project.baseDir) : mcpContext;
  };

  const projectDir = mcpContext !== 'global' ? mcpContext : undefined;
  const servers = useMemo(() => {
    if (mcpServers) {
      return projectDir ? mcpServers.projectServers[projectDir] || {} : mcpServers.global;
    }
    return getScopedServers(projectDir);
  }, [mcpServers, projectDir, getScopedServers]);
  const serverEntries = Object.entries(servers);

  // Fall back to the first server when the selection is invalid or missing
  const selectedServerNameEffective =
    selectedServerName && servers[selectedServerName] ? selectedServerName : serverEntries.length > 0 ? serverEntries[0][0] : null;
  const selectedServer = useMemo(
    () => (selectedServerNameEffective ? { name: selectedServerNameEffective, config: servers[selectedServerNameEffective] } : null),
    [selectedServerNameEffective, servers],
  );
  const selectedServerInfo = selectedServer;
  const activeServerName = selectedServer?.name ?? null;

  // Load tools for all servers in the current context to reflect their status
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      Object.entries(servers).map(async ([name, config]) => {
        try {
          const loadedTools = await api.loadMcpServerTools(name, config, projectDir);
          if (!cancelled) {
            setServersTools((prev) => ({
              ...prev,
              [name]: { tools: loadedTools, loading: false, error: null },
            }));
          }
        } catch (loadError) {
          if (!cancelled) {
            const errorMessage = extractIpcErrorMessage(loadError);
            setServersTools((prev) => ({
              ...prev,
              [name]: { tools: null, loading: false, error: errorMessage },
            }));
          }
        }
      }),
    );
    return () => {
      cancelled = true;
    };
  }, [api, projectDir, servers, toolsReloadTrigger]);

  // Load skills for the selected server only — skills/list is per-server and not needed for the sidebar
  useEffect(() => {
    if (!selectedServerInfo) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedServerSkills({ skills: null, loading: false, error: null });
      return;
    }
    const { name, config } = selectedServerInfo;
    let cancelled = false;
    setSelectedServerSkills({ skills: null, loading: true, error: null });
    void api
      .loadMcpServerSkills(name, config, projectDir)
      .then((loadedSkills) => {
        if (!cancelled) {
          setSelectedServerSkills({ skills: loadedSkills, loading: false, error: null });
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setSelectedServerSkills({ skills: null, loading: false, error: extractIpcErrorMessage(loadError) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, projectDir, selectedServerInfo, toolsReloadTrigger]);

  const handleAddServer = useCallback(
    (name: string, config: McpServerConfig) => {
      if (setMcpServers) {
        setMcpServers((prev) =>
          projectDir
            ? {
                ...prev,
                projectServers: {
                  ...prev.projectServers,
                  [projectDir]: {
                    ...(prev.projectServers[projectDir] || {}),
                    [name]: config,
                  },
                },
              }
            : { ...prev, global: { ...prev.global, [name]: config } },
        );
      } else {
        void addServer(name, config, projectDir);
      }
    },
    [setMcpServers, projectDir, addServer],
  );

  const handleUpdateServer = useCallback(
    (oldName: string, name: string, config: McpServerConfig) => {
      if (setMcpServers) {
        setMcpServers((prev) => {
          if (projectDir) {
            const scoped = { ...(prev.projectServers[projectDir] || {}) };
            delete scoped[oldName];
            scoped[name] = config;
            return {
              ...prev,
              projectServers: { ...prev.projectServers, [projectDir]: scoped },
            };
          }
          const global = { ...prev.global };
          delete global[oldName];
          global[name] = config;
          return { ...prev, global };
        });
      } else {
        void updateServer(oldName, name, config, projectDir);
      }
    },
    [setMcpServers, projectDir, updateServer],
  );

  const handleRemoveServer = useCallback(
    (name: string) => {
      if (setMcpServers) {
        setMcpServers((prev) => {
          if (projectDir) {
            const scoped = { ...(prev.projectServers[projectDir] || {}) };
            delete scoped[name];
            return {
              ...prev,
              projectServers: { ...prev.projectServers, [projectDir]: scoped },
            };
          }
          const global = { ...prev.global };
          delete global[name];
          return { ...prev, global };
        });
      } else {
        void removeServer(name, projectDir);
      }
    },
    [setMcpServers, projectDir, removeServer],
  );

  const handleReloadServer = useCallback(
    (name: string) => {
      const config = servers[name];
      if (!config) {
        return;
      }
      setServersTools((prev) => ({
        ...prev,
        [name]: { tools: null, loading: true, error: null },
      }));
      void api
        .reloadMcpServer(name, config)
        .then((loadedTools) => {
          setServersTools((prev) => ({
            ...prev,
            [name]: { tools: loadedTools, loading: false, error: null },
          }));
        })
        .catch((reloadError) => {
          const errorMessage = extractIpcErrorMessage(reloadError);
          setServersTools((prev) => ({
            ...prev,
            [name]: { tools: null, loading: false, error: errorMessage },
          }));
        });
      setToolsReloadTrigger((prev) => prev + 1);
    },
    [api, servers],
  );

  const handleReload = () => {
    void api.reloadMcpServers(projectDir, true);
    setServersTools(Object.fromEntries(serverEntries.map(([name]) => [name, { tools: null, loading: true, error: null }])));
    setToolsReloadTrigger((prev) => prev + 1);
  };

  const handleRemove = (name: string) => {
    handleRemoveServer(name);
  };

  const handleSave = (savedServers: Record<string, McpServerConfig>) => {
    if (isAddingServer) {
      Object.entries(savedServers).forEach(([name, config]) => handleAddServer(name, config));
    }

    setIsAddingServer(false);
  };

  const handleCancel = () => {
    setIsAddingServer(false);
  };

  if (isAddingServer) {
    return <McpServerForm onSave={handleSave} onCancel={handleCancel} />;
  }

  const selectedServerData = selectedServer ? serversTools[selectedServer.name] : undefined;

  const handleSelectServer = (name: string) => {
    setSelectedServerName(name);
    if (isMobile) {
      hideListSidebar();
    }
  };

  const listPane = (
    <>
      {/* Context switcher */}
      <div className="p-3 border-b border-border-default">
        <ScopeSelector contexts={contexts} value={mcpContext} onChange={handleContextChange} getDisplayName={getContextDisplayName} />
      </div>

      {/* Server list */}
      <div className="flex-1 overflow-y-auto p-1 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-bg-tertiary">
        {serverEntries.length === 0 ? (
          <div className="h-full px-8 text-center flex items-center justify-center py-8 text-text-muted-light text-xs">
            {t('settings.agent.noServersConfigured')}
          </div>
        ) : (
          serverEntries.map(([serverName]) => (
            <McpServerSidebarItem
              key={serverName}
              serverName={serverName}
              isSelected={activeServerName === serverName}
              error={serversTools[serverName]?.error ?? null}
              onClick={handleSelectServer}
              onRefresh={handleReloadServer}
              onRemove={handleRemove}
            />
          ))
        )}
      </div>

      {/* Sidebar actions */}
      <div className="p-2 border-t border-border-default flex items-center justify-center gap-1">
        <Button onClick={() => setIsAddingServer(true)} variant="text" size="sm" color="primary" className="text-xs">
          <FaPlus className="mr-1.5 w-3 h-3" /> {t('settings.agent.addMcpServer')}
        </Button>
        {serverEntries.length > 0 && (
          <IconButton
            icon={<FaSyncAlt className="w-3.5 h-3.5" />}
            onClick={handleReload}
            tooltip={t('settings.agent.reloadServers')}
            className="p-2 rounded hover:bg-bg-tertiary"
          />
        )}
      </div>
    </>
  );

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Left List Pane */}
      {!isMobile && <div className="w-[260px] flex-shrink-0 border-r border-border-default flex flex-col">{listPane}</div>}

      {/* Mobile list drawer */}
      {isMobile && (
        <AnimatePresence>
          {isListSidebarOpen && (
            <motion.div
              initial={{ x: '-100%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '-100%', opacity: 0 }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
              className="fixed inset-y-0 left-0 w-full h-full bg-bg-primary z-[1000] shadow-xl flex flex-col"
            >
              <div className="flex items-center justify-between p-2 h-10 bg-bg-primary-light border-b border-border-dark-light flex-shrink-0">
                <h3 className="text-sm font-semibold uppercase">{t('settings.tabs.mcpServers')}</h3>
                <button className="p-1 rounded-md hover:bg-bg-tertiary transition-colors" onClick={hideListSidebar}>
                  <HiXMark className="w-5 h-5 text-text-primary" />
                </button>
              </div>
              <div className="flex-1 min-h-0 flex flex-col">{listPane}</div>
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Right Details Pane */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {isMobile && (
          <div className="flex items-center px-2 py-1.5 border-b border-border-default-dark bg-bg-primary-light flex-shrink-0">
            <button className="p-1 rounded-md hover:bg-bg-tertiary transition-colors mr-3" onClick={toggleListSidebar}>
              <RiMenuUnfold4Line className="w-5 h-5 text-text-primary" />
            </button>
            <span className="text-sm font-medium uppercase truncate">{selectedServer?.name || t('mcp.selectServer')}</span>
          </div>
        )}
        {selectedServer ? (
          <McpServerToolsPanel
            key={selectedServer.name}
            serverName={selectedServer.name}
            config={selectedServer.config}
            tools={selectedServerData?.tools ?? null}
            skills={selectedServerSkills.skills}
            loading={selectedServerData?.loading ?? true}
            skillsLoading={selectedServerSkills.loading}
            skillsError={selectedServerSkills.error}
            error={selectedServerData?.error ?? null}
            onReload={() => handleReloadServer(selectedServer.name)}
            onRemove={() => handleRemove(selectedServer.name)}
            onUpdateServer={handleUpdateServer}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-xs">
            <p className="text-text-muted">{t('mcp.selectServer')}</p>
          </div>
        )}
      </div>
    </div>
  );
};
