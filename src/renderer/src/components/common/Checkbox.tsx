import { InputHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { clsx } from 'clsx';

import { Tooltip } from '@/components/ui/Tooltip';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'onChange'> & {
  label?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
  size?: 'xs' | 'sm' | 'md';
  tooltip?: string;
};

export const Checkbox = ({ label, checked, onChange, className = '', size = 'sm', tooltip, disabled, ...props }: Props) => {
  const handleClick = () => {
    if (!disabled) {
      onChange(!checked);
    }
  };

  const handleBoxClick = (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!disabled) {
      onChange(!checked);
    }
  };

  const checkbox = (
    <div
      className={clsx(
        'flex items-center',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        {
          'text-2xs': size === 'xs',
          'text-xs': size === 'sm',
          'text-sm': size === 'md',
        },
        className,
      )}
      onClick={handleClick}
    >
      <div className="relative flex items-center justify-center" onClick={handleBoxClick}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          className="sr-only" // Hide the actual input but keep it accessible
          readOnly
          {...props}
        />
        <div
          className={clsx(
            'rounded border flex items-center justify-center transition-colors duration-200 w-4 h-4',
            checked ? 'bg-bg-fourth border-border-accent' : 'bg-bg-secondary-light border-border-default',
          )}
        >
          {checked && (
            <svg
              className={clsx('text-text-primary', {
                'w-2.5 h-2.5': size === 'xs',
                'w-3 h-3': size === 'sm',
                'w-4 h-4': size === 'md',
              })}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </div>
      </div>
      {label && <span className="ml-2">{label}</span>}
    </div>
  );

  if (tooltip) {
    return <Tooltip content={tooltip}>{checkbox}</Tooltip>;
  }

  return checkbox;
};
