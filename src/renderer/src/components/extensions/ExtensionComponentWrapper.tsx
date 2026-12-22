import { memo } from 'react';
import { twMerge } from 'tailwind-merge';

import { ExtensionOverflowMenu } from '@/components/extensions/ExtensionOverflowMenu';
import { useExtensionComponentsWrapper } from '@/components/extensions/useExtensionComponentsWrapper';
import { useResponsive } from '@/hooks/useResponsive';
import { useSettingsStore } from '@/stores/settingsStore';

type Props = {
  placement: string;
  className?: string;
  direction?: 'horizontal' | 'vertical';
  responsive?: 'menu';
  additionalProps?: Record<string, unknown>;
  renderNullOnEmpty?: boolean;
  projectDir?: string;
  taskId?: string;
  actionProjectDir?: string;
  actionTaskId?: string;
};

const ExtensionComponentWrapperInner = ({
  placement,
  className,
  direction = 'horizontal',
  responsive,
  additionalProps,
  renderNullOnEmpty = false,
  projectDir,
  taskId,
  actionProjectDir,
  actionTaskId,
}: Props) => {
  const readonlyExtensionUi = useSettingsStore((store) => store.readonlyExtensionUi);
  const { isMobile, isTablet } = useResponsive();

  const { isEmpty, renderComponents } = useExtensionComponentsWrapper({ placement, additionalProps, projectDir, taskId, actionProjectDir, actionTaskId });

  const shouldCollapseToMenu = responsive === 'menu' && (isMobile || isTablet);

  if (readonlyExtensionUi === false) {
    return renderNullOnEmpty ? null : <div></div>;
  }

  if (isEmpty) {
    return renderNullOnEmpty ? null : <div></div>;
  }

  if (shouldCollapseToMenu) {
    return <ExtensionOverflowMenu className={className}>{renderComponents()}</ExtensionOverflowMenu>;
  }

  return <div className={twMerge('flex items-center flex-wrap', direction === 'horizontal' ? 'flex-row' : 'flex-col', className)}>{renderComponents()}</div>;
};

export const ExtensionComponentWrapper = memo(ExtensionComponentWrapperInner);
