import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TerminalView } from '../TerminalView';

import { createMockApi } from '@/__tests__/mocks/api';
import { useApi } from '@/contexts/ApiContext';
import { ContextMenuProvider } from '@/contexts/ContextMenuContext';
import { getSessionKey, useTerminalStore } from '@/stores/terminalStore';

vi.mock('../Terminal', () => ({ Terminal: () => null }));
vi.mock('@/contexts/ApiContext', () => ({ useApi: vi.fn() }));

const sessionKey = getSessionKey('/project', 'task');
const api = createMockApi();
const view = (taskId = 'task') => (
  <ContextMenuProvider>
    <TerminalView baseDir="/project" taskId={taskId} visible onClose={vi.fn()} />
  </ContextMenuProvider>
);
const first = 'terminal.tabLabel 1';
const second = 'terminal.tabLabel 2';
const labels = () => screen.getAllByText(/^terminal.tabLabel /).map((label) => label.textContent);
const menuAction = (label: string, option: string) => {
  fireEvent.contextMenu(screen.getByText(label));
  fireEvent.click(screen.getByText(option));
};

describe('TerminalView tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useApi).mockReturnValue(api);
    useTerminalStore.setState({ tabsMap: new Map(), activeTabMap: new Map(), visibleMap: new Map() });
  });

  afterEach(cleanup);

  it('renames inline, cancels with Escape, and restores the original number for a blank name', () => {
    render(view());
    fireEvent.doubleClick(screen.getByText(first));
    const input = screen.getByRole('textbox');
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: ' Dev Server ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    menuAction('Dev Server', 'terminal.rename');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ignored' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    fireEvent.doubleClick(screen.getByText('Dev Server'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  ' } });
    fireEvent.blur(screen.getByRole('textbox'));
    expect(screen.getByText(first)).toBeInTheDocument();
  });

  it('shares renamed tabs, unpins into the current task and closes the same PTY', () => {
    const { addTab, setTabPtyId } = useTerminalStore.getState();
    const id = addTab(sessionKey);
    const { rerender } = render(view());
    fireEvent.contextMenu(screen.getByText(first));
    act(() => setTabPtyId(sessionKey, id, 'pty'));
    fireEvent.click(screen.getByText('terminal.pinTerminal'));
    expect(api.setTerminalPinned).toHaveBeenCalledWith('pty', true, 'task');
    expect(screen.getByLabelText('terminal.pinned')).toBeInTheDocument();
    menuAction(first, 'terminal.rename');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Logs' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    rerender(view('other'));
    menuAction('Logs', 'terminal.unpinTerminal');
    expect(api.setTerminalPinned).toHaveBeenCalledWith('pty', false, 'other');
    expect(screen.queryByLabelText('terminal.pinned')).toBeNull();
    menuAction('Logs', 'contextMenu.close');
    expect(api.closeTerminal).toHaveBeenCalledWith('pty');
    expect(screen.queryByText('Logs')).toBeNull();
  });

  it('moves across pinned tabs, disables moves at the edges and preserves the active terminal', () => {
    const { addTab } = useTerminalStore.getState();
    addTab(sessionKey);
    const active = addTab(sessionKey);
    render(view());
    menuAction(second, 'terminal.pinTerminal');
    fireEvent.contextMenu(screen.getByText(second));
    expect(screen.getByText('terminal.moveRight')).toBeDisabled();
    fireEvent.click(screen.getByText('terminal.moveLeft'));
    expect(labels()).toEqual([second, first]);
    fireEvent.contextMenu(screen.getByText(second));
    expect(screen.getByText('terminal.moveLeft')).toBeDisabled();
    fireEvent.click(screen.getByText('terminal.moveRight'));
    expect(labels()).toEqual([first, second]);
    expect(useTerminalStore.getState().activeTabMap.get(sessionKey)).toBe(active);
  });

  it('reorders by dragging without changing labels', async () => {
    const { addTab } = useTerminalStore.getState();
    addTab(sessionKey);
    addTab(sessionKey);
    render(view());
    const button = screen.getByTitle(first);
    vi.spyOn(button.parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 30));
    vi.spyOn(screen.getByTitle(second).parentElement!, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 100, 30));
    fireEvent.keyDown(button, { code: 'Space' });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.keyDown(document, { code: 'ArrowRight' });
    fireEvent.keyDown(document, { code: 'Space' });
    await waitFor(() => expect(labels()).toEqual([second, first]));
  });
});
