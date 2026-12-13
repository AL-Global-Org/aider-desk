import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Accordion } from '../Accordion';

type ControlledAccordionProps = {
  lazyMount?: boolean;
  children: string;
};

const ControlledAccordion = ({ lazyMount, children }: ControlledAccordionProps) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Accordion title={<span>Toggle</span>} isOpen={isOpen} onOpenChange={setIsOpen} lazyMount={lazyMount} showCollapseButton={true}>
      <div>{children}</div>
    </Accordion>
  );
};

describe('Accordion', () => {
  it('renders children while collapsed by default', () => {
    render(<ControlledAccordion>content</ControlledAccordion>);
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('does not render children while collapsed with lazyMount', () => {
    render(<ControlledAccordion lazyMount>content</ControlledAccordion>);
    expect(screen.queryByText('content')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /toggle/i }));
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('keeps children mounted after collapsing with lazyMount', () => {
    render(<ControlledAccordion lazyMount>content</ControlledAccordion>);

    fireEvent.click(screen.getByRole('button', { name: /toggle/i }));
    expect(screen.getByText('content')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    expect(screen.getByText('content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /toggle/i })).toHaveAttribute('aria-expanded', 'false');
  });

  it('calls onOpenChange on toggle with lazyMount even before mounting', () => {
    const onOpenChange = vi.fn();
    render(
      <Accordion title={<span>Toggle</span>} isOpen={false} onOpenChange={onOpenChange} lazyMount={true}>
        <div>content</div>
      </Accordion>,
    );

    fireEvent.click(screen.getByRole('button', { name: /toggle/i }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('does not mount children when a controlled parent rejects the open', () => {
    render(
      <Accordion title={<span>Toggle</span>} isOpen={false} onOpenChange={() => {}} lazyMount={true}>
        <div>content</div>
      </Accordion>,
    );

    fireEvent.click(screen.getByRole('button', { name: /toggle/i }));
    expect(screen.queryByText('content')).not.toBeInTheDocument();
  });

  it('mounts children when a controlled parent opens via props', () => {
    const { rerender } = render(
      <Accordion title={<span>Toggle</span>} isOpen={false} onOpenChange={() => {}} lazyMount={true}>
        <div>content</div>
      </Accordion>,
    );
    expect(screen.queryByText('content')).not.toBeInTheDocument();

    rerender(
      <Accordion title={<span>Toggle</span>} isOpen={true} onOpenChange={() => {}} lazyMount={true}>
        <div>content</div>
      </Accordion>,
    );
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('supports lazyMount when uncontrolled', () => {
    render(
      <Accordion title={<span>Toggle</span>} defaultOpen={false} lazyMount={true}>
        <div>content</div>
      </Accordion>,
    );
    expect(screen.queryByText('content')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /toggle/i }));
    expect(screen.getByText('content')).toBeInTheDocument();
  });
});
