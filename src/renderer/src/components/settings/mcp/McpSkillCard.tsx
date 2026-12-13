import { useTranslation } from 'react-i18next';
import { McpSkill } from '@common/types';

type Props = {
  skill: McpSkill;
};

export const McpSkillCard = ({ skill }: Props) => {
  const { t } = useTranslation();

  return (
    <div className="border border-border-default-dark rounded p-3">
      <div className="text-sm font-semibold text-text-primary break-all">{skill.name}</div>
      <div className="text-xs text-text-muted-light mt-1.5 leading-relaxed whitespace-pre-wrap break-words">
        {skill.description.trim() || t('tool.noDescription')}
      </div>
      <div className="text-xs text-text-muted-light mt-1.5 break-all">
        {skill.uri}
        {skill.fileCount !== null ? ` · ${t('mcp.skillFiles', { count: skill.fileCount })}` : ''}
      </div>
    </div>
  );
};
