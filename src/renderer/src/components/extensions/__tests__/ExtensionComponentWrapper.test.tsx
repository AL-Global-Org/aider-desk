import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExtensionComponentWrapper } from '../ExtensionComponentWrapper';

import { useExtensionComponentsWrapper } from '@/components/extensions/useExtensionComponentsWrapper';
import { useResponsive } from '@/hooks/useResponsive';
import { render } from '@/__tests__/render';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/components/extensions/useExtensionComponentsWrapper', () => ({
  useExtensionComponentsWrapper: vi.fn(),
}));

vi.mock('@/hooks/useResponsive', () => ({
  useResponsive: vi.fn(),
}));

vi.mock('@/stores/settingsStore', () => ({
  useSettingsStore: (selector: (store: { readonlyExtensionUi: boolean }) => boolean) => selector({ readonlyExtensionUi: true }),
}));

const mockUseExtensionComponentsWrapper = vi.mocked(useExtensionComponentsWrapper);
const mockUseResponsive = vi.mocked(useResponsive);

const mockComponents = () => [
  <div key="a" data-testid="ext-component-a">
    Component A
  </div>,
  <div key="b" data-testid="ext-component-b">
    Component B
  </div>,
];

describe('ExtensionComponentWrapper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseResponsive.mockReturnValue({ isMobile: false, isTablet: false, isDesktop: true });
  });

  it('renders components inline on desktop even with responsive menu', () => {
    mockUseExtensionComponentsWrapper.mockReturnValue({
      components: [{} as never],
      renderComponents: mockComponents,
      isEmpty: false,
    } as never);

    render(<ExtensionComponentWrapper placement="header-right" responsive="menu" />);

    expect(screen.getByTestId('ext-component-a')).toBeInTheDocument();
    expect(screen.queryByTestId('extension-overflow-menu-button')).not.toBeInTheDocument();
  });

  it('collapses components into overflow menu on mobile', () => {
    mockUseResponsive.mockReturnValue({ isMobile: true, isTablet: false, isDesktop: false });
    mockUseExtensionComponentsWrapper.mockReturnValue({
      components: [{} as never],
      renderComponents: mockComponents,
      isEmpty: false,
    } as never);

    render(<ExtensionComponentWrapper placement="header-right" responsive="menu" />);

    expect(screen.queryByTestId('ext-component-a')).not.toBeInTheDocument();
    expect(screen.getByTestId('extension-overflow-menu-button')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('extension-overflow-menu-button'));

    expect(screen.getByTestId('ext-component-a')).toBeInTheDocument();
    expect(screen.getByTestId('ext-component-b')).toBeInTheDocument();
  });

  it('closes the overflow menu on outside click', () => {
    mockUseResponsive.mockReturnValue({ isMobile: true, isTablet: false, isDesktop: false });
    mockUseExtensionComponentsWrapper.mockReturnValue({
      components: [{} as never],
      renderComponents: mockComponents,
      isEmpty: false,
    } as never);

    render(
      <div>
        <div data-testid="outside">Outside</div>
        <ExtensionComponentWrapper placement="header-right" responsive="menu" />
      </div>,
    );

    fireEvent.click(screen.getByTestId('extension-overflow-menu-button'));
    expect(screen.getByTestId('ext-component-a')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('outside'));

    expect(screen.queryByTestId('ext-component-a')).not.toBeInTheDocument();
  });

  it('renders components inline on mobile without responsive menu', () => {
    mockUseResponsive.mockReturnValue({ isMobile: true, isTablet: false, isDesktop: false });
    mockUseExtensionComponentsWrapper.mockReturnValue({
      components: [{} as never],
      renderComponents: mockComponents,
      isEmpty: false,
    } as never);

    render(<ExtensionComponentWrapper placement="header-right" />);

    expect(screen.getByTestId('ext-component-a')).toBeInTheDocument();
    expect(screen.queryByTestId('extension-overflow-menu-button')).not.toBeInTheDocument();
  });

  it('renders nothing when there are no components', () => {
    mockUseExtensionComponentsWrapper.mockReturnValue({
      components: [],
      renderComponents: () => [],
      isEmpty: true,
    } as never);

    const { container } = render(<ExtensionComponentWrapper placement="header-right" responsive="menu" renderNullOnEmpty />);

    expect(container).toBeEmptyDOMElement();
  });
});
