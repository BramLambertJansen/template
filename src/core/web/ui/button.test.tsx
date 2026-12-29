import { cleanup, render, screen } from '@testing-library/react';
import { cva } from 'class-variance-authority';
import { afterEach, describe, expect, test } from 'vitest';
import { Button, buttonBase, buttonVariantMap } from './button.tsx';

afterEach(cleanup);

describe('Button', () => {
  test('default: type="button", 44 px and focus ring from the base', () => {
    render(<Button>Opslaan</Button>);
    const button = screen.getByRole('button', { name: 'Save' });

    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('min-h-control');
    expect(button.className).toContain('focus-visible:ring-2');
    expect(button.className).toContain('bg-primary');
  });

  test('asChild: the child gets the style of a button, without a type attribute', () => {
    render(
      <Button asChild variant="outline">
        <a href="/accounts">Accounts</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Accounts' });

    expect(link.getAttribute('type')).toBeNull();
    expect(link.className).toContain('border-input');
  });

  test('an app derives a variant from base and variant map, without changing core (ADR 0040)', () => {
    // As in src/web/ui: the base (44 px, focus ring) stays, the variant map gets one more.
    const appButton = cva(buttonBase, {
      variants: { ...buttonVariantMap, variant: { ...buttonVariantMap.variant, link: 'text-primary underline' } },
      defaultVariants: { variant: 'primary', size: 'md' },
    });
    const classes = appButton({ variant: 'link' });

    expect(classes).toContain('min-h-control');
    expect(classes).toContain('focus-visible:ring-2');
    expect(classes).toContain('text-primary underline');
  });
});
