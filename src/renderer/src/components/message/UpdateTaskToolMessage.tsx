import { useTranslation } from 'react-i18next';
import { RiCheckboxCircleFill, RiCloseCircleFill, RiErrorWarningFill } from 'react-icons/ri';
import { CgSpinner } from 'react-icons/cg';
import { LiaEditSolid } from 'react-icons/lia';
import { ToolMessage } from '@common/types';

import { getTruncatedToolResult } from './truncated-tool-result';
import { TruncatedToolResultContent } from './TruncatedToolResultContent';

import { CodeInline } from '@/components/common/CodeInline';
import { ExpandableMessageBlock } from '@/components/message/ExpandableMessageBlock';
import { TaskStateChip } from '@/components/common/TaskStateChip';
import { Tooltip } from '@/components/ui/Tooltip';

type Props = {
  message: ToolMessage;
  onRemove?: () => void;
  compact?: boolean;
  onFork?: () => void;
  onRemoveUpTo?: () => void;
  hideMessageBar?: boolean;
};

export const UpdateTaskToolMessage = ({ message, onRemove, compact = false, onFork, onRemoveUpTo, hideMessageBar }: Props) => {
  const { t } = useTranslation();

  const taskId = (message.args.taskId as string) || '';
  const content = message.content && JSON.parse(message.content);
  const truncatedResult = getTruncatedToolResult(content);
  const isError =
    content &&
    typeof content === 'string' &&
    (content.startsWith('Error updating task:') || (content.startsWith('Task with ID') && content.includes('not found')));
  const isDenied = content && typeof content === 'string' && content.startsWith('Updating task denied by user.');

  const renderStatusIcon = () => {
    if (!content) {
      return <CgSpinner className="animate-spin w-3 h-3 text-text-muted-light flex-shrink-0" />;
    }
    if (isError) {
      return (
        <Tooltip content={content}>
          <RiErrorWarningFill className="w-3 h-3 text-error shrink-0" />
        </Tooltip>
      );
    }
    if (isDenied) {
      return (
        <Tooltip content={content}>
          <RiCloseCircleFill className="w-3 h-3 text-warning shrink-0" />
        </Tooltip>
      );
    }
    return <RiCheckboxCircleFill className="w-3 h-3 text-success flex-shrink-0" />;
  };

  const title = (
    <div className="flex items-center gap-2 w-full">
      <div className="text-text-muted">
        <LiaEditSolid className="w-4 h-4" />
      </div>
      <div className="text-xs text-text-primary flex flex-wrap gap-1">
        <span>{t('toolMessage.tasks.updateTask')}</span>
        <span>
          <CodeInline className="bg-bg-primary-light">{taskId}</CodeInline>
        </span>
      </div>
      {renderStatusIcon()}
    </div>
  );

  const renderContent = () => {
    if (truncatedResult) {
      return <TruncatedToolResultContent result={truncatedResult} />;
    }

    if (isError || isDenied) {
      return (
        <div className="p-3 text-2xs text-text-tertiary bg-bg-secondary">
          <div className={isError ? 'text-error' : 'text-warning'}>{content}</div>
        </div>
      );
    }

    if (!content || typeof content !== 'object') {
      return (
        <div className="p-3 text-2xs text-text-tertiary bg-bg-secondary">
          <div className="text-success">{t('toolMessage.tasks.taskUpdated')}</div>
        </div>
      );
    }

    return (
      <div className="px-4 py-1 text-2xs text-text-tertiary bg-bg-secondary">
        <div className="space-y-3">
          <div className="border border-border-dark-light rounded bg-bg-primary-light px-3 py-2">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="font-medium text-text-secondary">{content.name}</span>
              </div>
              {content.state && <TaskStateChip state={content.state} className="-ml-0.5" />}
            </div>
            <div className="space-y-1 text-3xs text-text-muted">
              <div>
                <span className="text-text-muted">{t('toolMessage.tasks.taskId')}:</span> {content.id}
              </div>
              {content.agentProfileId && (
                <div>
                  <span className="text-text-muted">{t('toolMessage.tasks.agentProfile')}:</span> {content.agentProfileId}
                </div>
              )}
              {content.provider && content.model && (
                <div>
                  <span className="text-text-muted">{t('toolMessage.tasks.model')}:</span> {content.provider}/{content.model}
                </div>
              )}
              {content.autonomyMode && (
                <div>
                  <span className="text-text-muted">{t('toolMessage.tasks.autonomyMode')}:</span> {content.autonomyMode}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (compact) {
    return title;
  }

  return (
    <ExpandableMessageBlock
      message={message}
      title={title}
      content={renderContent()}
      usageReport={message.usageReport}
      onRemove={onRemove}
      onFork={onFork}
      onRemoveUpTo={onRemoveUpTo}
      hideMessageBar={hideMessageBar}
    />
  );
};
