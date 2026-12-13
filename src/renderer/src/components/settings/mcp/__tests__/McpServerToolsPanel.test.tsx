import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpOAuthStatus } from '@common/types';

import { McpServerToolsPanel } from '../McpServerToolsPanel';

import type { ComponentProps } from 'react';

import { createMockApi } from '@/__tests__/mocks/api';
import { render } from '@/__tests__/render';
import { useApi } from '@/contexts/ApiContext';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/contexts/ApiContext', () => ({
  useApi: vi.fn(),
}));

const config = { url: 'https://mcp.example.com/mcp' };
const authError = "McpAuthenticationRequiredError: MCP server 'sentry' requires OAuth authentication.";

describe('McpServerToolsPanel', () => {
  const onReload = vi.fn();
  const onRemove = vi.fn();
  const onUpdateServer = vi.fn();

  const getConfigTextarea = (container: HTMLElement) => {
    const textarea = container.querySelector('textarea');
    if (!textarea) {
      throw new Error('Config editor textarea not found');
    }
    return textarea;
  };

  const renderPanel = (props?: Partial<ComponentProps<typeof McpServerToolsPanel>>) =>
    render(
      <McpServerToolsPanel
        serverName="sentry"
        config={config}
        tools={[]}
        skills={null}
        loading={false}
        skillsLoading={false}
        skillsError={null}
        error={null}
        onReload={onReload}
        onRemove={onRemove}
        onUpdateServer={onUpdateServer}
        {...props}
      />,
    );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the Config tab with the OAuth controls and the config editor by default', async () => {
    const api = createMockApi({
      loadMcpServerTools: vi.fn(() => Promise.resolve([])),
      getMcpOAuthStatus: vi.fn().mockResolvedValue({ status: McpOAuthStatus.NotRequired }),
    });
    vi.mocked(useApi).mockReturnValue(api);

    const { container } = renderPanel();

    await waitFor(() => expect(api.getMcpOAuthStatus).toHaveBeenCalled());
    expect(screen.getByDisplayValue('sentry')).toBeInTheDocument();
    expect(getConfigTextarea(container)).toHaveValue(JSON.stringify(config, null, 2));
  });

  it('saves an edited server config through onUpdateServer', () => {
    const api = createMockApi({
      loadMcpServerTools: vi.fn(() => Promise.resolve([])),
      getMcpOAuthStatus: vi.fn().mockResolvedValue({ status: McpOAuthStatus.NotRequired }),
    });
    vi.mocked(useApi).mockReturnValue(api);

    renderPanel();

    const { container } = renderPanel();

    const editedConfig = { url: 'https://mcp.example.com/v2', headers: { Authorization: 'Bearer token' } };
    fireEvent.change(getConfigTextarea(container), {
      target: { value: JSON.stringify(editedConfig, null, 2) },
    });
    fireEvent.click(screen.getByText('common.save', { selector: 'button:enabled' }));

    expect(onUpdateServer).toHaveBeenCalledWith('sentry', 'sentry', editedConfig);
  });

  it('disables save when the edited JSON is invalid', () => {
    const api = createMockApi({
      loadMcpServerTools: vi.fn(() => Promise.resolve([])),
      getMcpOAuthStatus: vi.fn().mockResolvedValue({ status: McpOAuthStatus.NotRequired }),
    });
    vi.mocked(useApi).mockReturnValue(api);

    const { container } = renderPanel();

    fireEvent.change(getConfigTextarea(container), {
      target: { value: '{ invalid json' },
    });
    expect(screen.getByText('common.save')).toBeDisabled();
  });

  it('shows the Connect button on the Config tab when a late tools-load error reports authentication is required', async () => {
    const api = createMockApi({
      loadMcpServerTools: vi.fn(() => Promise.resolve([])),
      getMcpOAuthStatus: vi.fn().mockResolvedValue({ status: McpOAuthStatus.AuthenticationRequired }),
    });
    vi.mocked(useApi).mockReturnValue(api);

    renderPanel({ error: authError });

    expect(await screen.findByText('mcp.oauth.connect')).toBeInTheDocument();
    // Initial OAuth status fetch + a refetch triggered by the late auth error
    expect(api.getMcpOAuthStatus).toHaveBeenCalledTimes(2);
  });

  it('shows tools and skill counts in the tab labels and renders the active tab content', () => {
    const api = createMockApi();
    vi.mocked(useApi).mockReturnValue(api);

    const tools = [
      { serverName: 'sentry', name: 'query-data', description: 'Query data', inputSchema: { type: 'object' as const } },
      { serverName: 'sentry', name: 'write-data', description: 'Write data', inputSchema: { type: 'object' as const } },
    ];
    const skills = [{ name: 'pdf-workflows', description: 'PDF workflows', uri: 'skill://pdf-workflows/SKILL.md', fileCount: 3 }];

    renderPanel({ tools, skills });

    expect(screen.getByText('mcp.tabs.tools (2)')).toBeInTheDocument();
    expect(screen.getByText('mcp.tabs.skills (1)')).toBeInTheDocument();

    fireEvent.click(screen.getByText('mcp.tabs.tools (2)'));

    expect(screen.getByText('query-data')).toBeInTheDocument();

    fireEvent.click(screen.getByText('mcp.tabs.skills (1)'));

    expect(screen.getByText('pdf-workflows')).toBeInTheDocument();
    expect(screen.getByText('skill://pdf-workflows/SKILL.md · mcp.skillFiles')).toBeInTheDocument();
    expect(screen.queryByText('query-data')).not.toBeInTheDocument();
  });

  it('shows the no-extension message when the server serves no skills', () => {
    const api = createMockApi();
    vi.mocked(useApi).mockReturnValue(api);

    renderPanel();

    fireEvent.click(screen.getByText('mcp.tabs.skills'));

    expect(screen.getByText('mcp.noSkillsExtension')).toBeInTheDocument();
  });
});
