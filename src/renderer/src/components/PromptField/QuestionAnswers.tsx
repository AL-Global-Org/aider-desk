import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { QuestionData } from '@common/types';

type Props = {
  question: QuestionData;
  selectedAnswer: string | null;
  answerQuestion: (answer: string) => void;
  isMobile: boolean;
};

export const QuestionAnswers = memo(({ question, selectedAnswer, answerQuestion, isMobile }: Props) => {
  const { t } = useTranslation();

  const answers = question.answers || [];
  const useSingleColumn = isMobile || answers.length > 4 || answers.some((answer) => answer.text.length > 40);

  return (
    <div className="mb-2 p-3 bg-gradient-to-b from-bg-primary to-bg-primary-light rounded-md border border-border-default-dark text-sm">
      <div className="text-text-primary text-sm mb-2 whitespace-pre-wrap">{question.text}</div>
      {question.subject && (
        <div className="text-text-muted-light text-xs mb-3 whitespace-pre-wrap max-h-[50vh] overflow-y-auto scrollbar-thin scrollbar-thumb-bg-tertiary scrollbar-track-bg-primary-light scrollbar-rounded">
          {question.subject}
        </div>
      )}
      <div className={useSingleColumn ? 'flex flex-col items-start gap-2' : 'flex flex-wrap gap-2'}>
        {answers.length > 0 ? (
          answers.map((answer, index) => (
            <button
              key={index}
              onClick={() => answerQuestion(answer.shortkey)}
              className={`px-2 py-0.5 text-xs rounded hover:bg-bg-tertiary border border-border-default ${useSingleColumn ? 'text-left' : ''} ${
                selectedAnswer === answer.shortkey ? 'bg-bg-tertiary border-border-light' : 'bg-bg-secondary'
              }`}
            >
              {answer.text}
            </button>
          ))
        ) : (
          <>
            <button
              onClick={() => answerQuestion('y')}
              className={`px-2 py-0.5 text-xs rounded hover:bg-bg-tertiary border border-border-default ${
                selectedAnswer === 'y' ? 'bg-bg-tertiary border-accent-secondary' : 'bg-bg-secondary'
              }`}
              title="Yes (Y)"
            >
              {t('promptField.answers.yes')}
            </button>
            <button
              onClick={() => answerQuestion('n')}
              className={`px-2 py-0.5 text-xs rounded hover:bg-bg-tertiary border border-border-default ${
                selectedAnswer === 'n' ? 'bg-bg-tertiary border-border-light' : 'bg-bg-secondary'
              }`}
              title={t('promptField.answers.no')}
            >
              {t('promptField.answers.no')}
            </button>
            <button
              onClick={() => answerQuestion('a')}
              className={`px-2 py-0.5 text-xs rounded hover:bg-bg-tertiary border border-border-default ${
                selectedAnswer === 'a' ? 'bg-bg-tertiary border-border-light' : 'bg-bg-secondary'
              }`}
              title={t('promptField.answers.always')}
            >
              {t('promptField.answers.always')}
            </button>
            <button
              onClick={() => answerQuestion('d')}
              className={`px-2 py-0.5 text-xs rounded hover:bg-bg-tertiary border border-border-default ${
                selectedAnswer === 'd' ? 'bg-bg-tertiary border-border-light' : 'bg-bg-secondary'
              }`}
              title={t('promptField.answers.dontAsk')}
            >
              {t('promptField.answers.dontAsk')}
            </button>
          </>
        )}
      </div>
    </div>
  );
});

QuestionAnswers.displayName = 'QuestionAnswers';
