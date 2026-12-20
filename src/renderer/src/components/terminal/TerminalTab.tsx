import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { clsx } from 'clsx';
import { FocusEvent, KeyboardEvent, MouseEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IoMdClose } from 'react-icons/io';
import { MdPushPin } from 'react-icons/md';

import { useContextMenu } from '@/contexts/ContextMenuContext';
import { renameTerminalTab, reorderTerminalTab, setActiveTerminalTab, TerminalTab as TerminalTabData } from '@/stores/terminalStore';

export type DisplayTab = TerminalTabData & { sessionKey: string };

type Props = {
  tab: DisplayTab;
  taskSessionKey: string;
  active: boolean;
  onTogglePin: (tab: DisplayTab) => void;
  onClose: (tab: DisplayTab) => void;
};

export const TerminalTab = ({ tab, taskSessionKey, active, onTogglePin, onClose }: Props) => {
  const { t } = useTranslation();
  const { showMenu } = useContextMenu();
  const [editing, setEditing] = useState(false);
  const label = tab.name ?? `${t('terminal.tabLabel')} ${tab.number}`;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, index, items } = useSortable({ id: tab.id, disabled: editing });
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) {
      buttonRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [active, index]);

  const handleSelect = () => setActiveTerminalTab(taskSessionKey, tab.id);
  const handleClose = () => onClose(tab);
  const handleRename = () => setEditing(true);
  const handleFocus = (event: FocusEvent<HTMLInputElement>) => event.currentTarget.select();
  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value.trim();
    if (value !== label) {
      renameTerminalTab(tab.sessionKey, tab.id, value);
    }
    setEditing(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.currentTarget.value = label;
      event.currentTarget.blur();
    } else if (event.key === 'Enter') {
      event.currentTarget.blur();
    }
  };

  const handleContextMenu = (event: MouseEvent) => {
    if (editing) {
      return;
    }
    event.preventDefault();
    showMenu(
      event.clientX,
      event.clientY,
      [
        { label: t('terminal.rename'), action: handleRename },
        { label: tab.pinned ? t('terminal.unpinTerminal') : t('terminal.pinTerminal'), action: () => onTogglePin(tab) },
        { label: t('terminal.moveLeft'), action: () => reorderTerminalTab(taskSessionKey, tab.id, String(items[index - 1])), disabled: index === 0 },
        {
          label: t('terminal.moveRight'),
          action: () => reorderTerminalTab(taskSessionKey, tab.id, String(items[index + 1])),
          disabled: index === items.length - 1,
        },
        { label: t('contextMenu.close'), action: handleClose },
      ],
      event.currentTarget,
    );
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx(
        'flex shrink-0 items-center mt-1 pr-2 text-xs rounded-t-sm transition-colors',
        active ? 'bg-bg-secondary text-text-primary' : 'bg-bg-primary-light text-text-muted-light hover:bg-bg-secondary-light hover:text-text-secondary',
        isDragging && 'relative z-10 opacity-60',
      )}
      data-custom-context-menu={!editing || undefined}
      onContextMenu={handleContextMenu}
    >
      {editing ? (
        <input
          autoFocus
          aria-label={t('terminal.rename')}
          className="w-32 mx-2 my-1 px-1 bg-bg-primary text-text-primary rounded-sm"
          defaultValue={label}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
      ) : (
        <button
          ref={buttonRef}
          {...attributes}
          {...listeners}
          className="flex items-center gap-1 pl-3 pr-2 py-1 touch-none select-none"
          onClick={handleSelect}
          onDoubleClick={handleRename}
          title={label}
        >
          {tab.pinned && <MdPushPin size={14} className="rotate-45" aria-label={t('terminal.pinned')} />}
          <span className="truncate max-w-[120px]">{label}</span>
        </button>
      )}
      <button onClick={handleClose} aria-label={`${t('contextMenu.close')} ${label}`} className="text-text-muted hover:text-text-secondary transition-colors">
        <IoMdClose size={14} />
      </button>
    </div>
  );
};
