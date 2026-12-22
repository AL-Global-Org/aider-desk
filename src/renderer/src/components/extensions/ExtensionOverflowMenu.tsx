import { ReactNode, useRef, useState } from 'react';
import { FaEllipsisVertical } from 'react-icons/fa6';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';

import { IconButton } from '@/components/common/IconButton';
import { useClickOutside } from '@/hooks/useClickOutside';

type Props = {
  children: ReactNode;
  className?: string;
};

export const ExtensionOverflowMenu = ({ children, className }: Props) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);

  useClickOutside(
    [menuRef, buttonRef],
    () => {
      setIsMenuOpen(false);
    },
    isMenuOpen,
  );

  const handleToggleMenu = () => {
    setIsMenuOpen((prev) => !prev);
  };

  return (
    <div className={clsx('relative flex items-center', className)}>
      <div ref={buttonRef}>
        <IconButton
          icon={<FaEllipsisVertical className="h-5 w-5" />}
          tooltip={t('extensions.moreActions')}
          data-testid="extension-overflow-menu-button"
          onClick={handleToggleMenu}
          className="px-4 py-2 hover:bg-bg-tertiary-emphasis transition-colors duration-200"
        />
      </div>
      {isMenuOpen && (
        <div
          ref={menuRef}
          className="absolute right-0 top-full z-50 mt-1 max-h-[60vh] w-max max-w-[calc(100vw-16px)] overflow-y-auto bg-bg-secondary-light border border-border-default-dark rounded shadow-lg scrollbar-thin scrollbar-track-bg-primary-light scrollbar-thumb-bg-tertiary hover:scrollbar-thumb-bg-fourth"
        >
          <div className="flex flex-col gap-2 p-2">{children}</div>
        </div>
      )}
    </div>
  );
};
