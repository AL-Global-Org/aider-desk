import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Checkbox } from '../Checkbox';

describe('Checkbox', () => {
  it('calls onChange when clicked while enabled', () => {
    const onChange = vi.fn();
    render(<Checkbox label="Enable feature" checked={false} onChange={onChange} />);

    fireEvent.click(screen.getByText('Enable feature'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('does not call onChange when clicked while disabled', () => {
    const onChange = vi.fn();
    render(<Checkbox label="Enable feature" checked={false} onChange={onChange} disabled />);

    const label = screen.getByText('Enable feature');
    fireEvent.click(label);
    const input = screen.getByRole('checkbox');
    expect(input).toBeDisabled();
    fireEvent.click(input.parentElement!);

    expect(onChange).not.toHaveBeenCalled();
  });
});
