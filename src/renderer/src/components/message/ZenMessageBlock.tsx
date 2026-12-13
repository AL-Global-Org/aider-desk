import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { CgSpinner } from 'react-icons/cg';
import { GroupMessage, isResponseMessage, Message, ResponseMessage, ZenGroupMessage } from '@common/types';

import { MessageBlockWrapper } from './MessageBlockWrapper';
import { ZenReasoningBlock } from './ZenReasoningBlock';
import { getZenCurrentActivity, isZenActivityRunning, splitZenResponse, summarizeZenActivity, ZenCurrentActivity } from './zenMessages';

import { Accordion } from '@/components/common/Accordion';
import { Tooltip } from '@/components/ui/Tooltip';
import { useMessageExpansionStore } from '@/stores/messageExpansionStore';

type ZenActivityEntry =
  | { kind: 'reasoning'; id: string; content: string; running: boolean }
  | { kind: 'message'; id: string; message: Message; running: boolean };

type Props = {
  baseDir: string;
  taskId: string;
  message: ZenGroupMessage;
  allFiles: string[];
  renderMarkdown: boolean;
  inProgress?: boolean;
  isLast?: boolean;
  removeMessage?: (message: Message) => void;
  removeGroup?: (group: GroupMessage) => void;
  onInterrupt?: () => void;
  onForkFromMessage?: (message: Message) => void;
  onRemoveUpToMessage?: (message: Message) => void;
};

export const ZenMessageBlock = ({ message, ...messageProps }: Props) => {
  const { t } = useTranslation();
  const expansionKey = JSON.stringify([messageProps.baseDir, messageProps.taskId, message.id]);
  const isOpen = useMessageExpansionStore((state) => state.expandedGroups.has(expansionKey));
  const setExpanded = useMessageExpansionStore((state) => state.setExpanded);
  const setIsOpen = useCallback((open: boolean) => setExpanded(expansionKey, open), [expansionKey, setExpanded]);
  const currentActivity = getZenCurrentActivity(message.children, !!messageProps.inProgress);
  const running = !!currentActivity || message.children.some(isZenActivityRunning);

  const getActivityLabel = (activity: ZenCurrentActivity): string => {
    switch (activity.kind) {
      case 'thinking':
        return t('messages.zenRunningThinking');
      case 'reading':
        return t('messages.zenRunningReading', { target: activity.target });
      case 'editing':
        return t('messages.zenRunningEditing', { target: activity.target });
      case 'writing':
        return t('messages.zenRunningWriting', { target: activity.target });
      case 'running':
        return t('messages.zenRunningRunning', { target: activity.target });
      case 'command':
        return t('messages.zenRunningCommand', { target: activity.target });
      case 'searching':
        return t('messages.zenRunningSearching', { target: activity.target });
      case 'finding':
        return t('messages.zenRunningFinding', { target: activity.target });
      case 'fetching':
        return t('messages.zenRunningFetching', { target: activity.target });
      case 'tool':
      default:
        return activity.target ? t('messages.zenRunningTool', { target: activity.target }) : t('messages.zenActivityRunning');
    }
  };

  // the last assistant answer stays visible below the activity, earlier ones are collapsed into it
  let visibleResponse: ResponseMessage | undefined;
  for (const child of message.children) {
    if (isResponseMessage(child)) {
      const { content } = splitZenResponse(child);
      if (content.trim()) {
        visibleResponse = { ...child, content, reasoning: undefined };
      }
    }
  }

  const activityMessages: Message[] = [];
  const activityEntries: ZenActivityEntry[] = [];

  for (const child of message.children) {
    if (isResponseMessage(child)) {
      const { content, reasoning } = splitZenResponse(child);
      if (reasoning.trim()) {
        const reasoningMessage: ResponseMessage = { ...child, content: reasoning, reasoning: undefined };
        activityMessages.push(reasoningMessage);
        activityEntries.push({
          kind: 'reasoning',
          id: `${child.id}-reasoning`,
          content: reasoning,
          running: child.finished === false,
        });
      }
      if (content.trim() && child.id !== visibleResponse?.id) {
        const responseMessage: ResponseMessage = { ...child, content, reasoning: undefined };
        activityMessages.push(responseMessage);
        activityEntries.push({
          kind: 'message',
          id: child.id,
          message: responseMessage,
          running: child.finished === false,
        });
      }
    } else {
      activityMessages.push(child);
      activityEntries.push({
        kind: 'message',
        id: child.id,
        message: child,
        running: isZenActivityRunning(child),
      });
    }
  }

  const summary = summarizeZenActivity(activityMessages);

  const activityTitle = (
    <>
      <span className="sr-only">{t('messages.zenActivity')}</span>
      {running ? (
        <CgSpinner className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-text-secondary" />
      ) : (
        <span className="h-2 w-2 flex-shrink-0 rounded-full border border-text-muted-light" aria-hidden="true" />
      )}
      <span className="flex min-w-0 max-w-[60%] items-center gap-1.5 truncate">
        {running ? (
          <span role="status" className="truncate font-medium text-text-secondary">
            {currentActivity ? getActivityLabel(currentActivity) : t('messages.zenActivityRunning')}
          </span>
        ) : (
          <>
            <span className="font-medium">{t('messages.zenActivitySteps', { count: summary.steps })}</span>
            {summary.editedFiles > 0 && (
              <Tooltip
                delayDuration={1000}
                maxWidth="560px"
                content={
                  <div className="flex flex-col gap-0.5 text-left">
                    {summary.editedPaths.map((path) => (
                      <span key={path} className="break-all">
                        {path}
                      </span>
                    ))}
                  </div>
                }
              >
                <span className="text-text-muted">· {t('messages.zenActivityEdited', { count: summary.editedFiles })}</span>
              </Tooltip>
            )}
          </>
        )}
      </span>
      <span className="h-px flex-1 bg-border-dark-light" aria-hidden="true" />
    </>
  );

  return (
    <div className="space-y-2">
      {(activityEntries.length > 0 || running) && (
        <div data-zen-activity className="text-xs text-text-muted-light">
          <Accordion
            title={activityTitle}
            isOpen={isOpen}
            onOpenChange={setIsOpen}
            chevronPosition="right"
            showCollapseButton={true}
            lazyMount={true}
            noMaxHeight={true}
            buttonClassName="p-0 py-1.5 text-left text-text-muted-light hover:bg-transparent hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-text-primary"
          >
            <div className="mb-1 ml-2 mt-1.5 space-y-2 border-l border-border-default pl-4">
              {activityEntries.map((entry) => (
                <div key={entry.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={clsx(
                      'absolute -left-[20.5px] top-3 h-2 w-2 rounded-full border',
                      entry.running ? 'border-text-secondary bg-bg-primary animate-pulse' : 'border-success bg-success',
                    )}
                  />
                  {entry.kind === 'reasoning' ? (
                    <ZenReasoningBlock
                      baseDir={messageProps.baseDir}
                      taskId={messageProps.taskId}
                      content={entry.content}
                      allFiles={messageProps.allFiles}
                      renderMarkdown={messageProps.renderMarkdown}
                    />
                  ) : (
                    <MessageBlockWrapper {...messageProps} isLast={false} message={entry.message} hideMessageBar={true} />
                  )}
                </div>
              ))}
            </div>
          </Accordion>
        </div>
      )}
      {visibleResponse && <MessageBlockWrapper key={visibleResponse.id} {...messageProps} message={visibleResponse} />}
    </div>
  );
};
