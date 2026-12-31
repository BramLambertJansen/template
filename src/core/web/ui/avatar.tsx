import { cva } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { assert } from '#core/shared/assert.ts';
import { cn } from './cn.ts';
import { kindFill, type Kind } from './kind.ts';

// Initials: first letter of the first and the last word (also for the profile button of Topbar).
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');
  const first = Array.from(words[0] ?? '')[0] ?? '?';
  const last = words.length > 1 ? (Array.from(words.at(-1) ?? '')[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

const avatarVariants = cva('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full', {
  variants: {
    size: {
      sm: 'size-6 text-sm',
      md: 'size-9 text-sm',
      lg: 'size-12 text-base',
    },
  },
  defaultVariants: { size: 'md' },
});

export interface AvatarProps {
  readonly name: string;
  // Explicit undefined too: an app often passes an optional profile field.
  readonly src?: string | undefined;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly decorative?: boolean;
  readonly className?: string;
  // For a thing instead of a person: the icon in the color of its kind. Both or neither; src and initials give way.
  readonly icon?: LucideIcon;
  readonly kind?: Kind;
}

// Profile photo or initials (spec ui-weergave-basis). After a load error the initials; a new src tries again.
/** @purpose Round profile picture of someone, or the initials without one. Also: user photo, person, profile image, member. */
export function Avatar({ name, src, size = 'md', decorative = false, className, icon: Icon, kind }: AvatarProps) {
  assert(decorative || name.trim() !== '', 'Avatar needs a non-empty name unless decorative');
  assert((Icon === undefined) === (kind === undefined), 'Avatar needs an icon and a kind together');
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const classes = cn(avatarVariants({ size }), className);
  if (Icon !== undefined && kind !== undefined) {
    const named = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name };
    return (
      <span {...named} className={cn(classes, 'text-chart-foreground forced-colors:border', kindFill[kind])}>
        <Icon aria-hidden="true" className="size-1/2" />
      </span>
    );
  }
  if (src !== undefined && src !== '' && failedSource !== src) {
    return (
      <img
        src={src}
        alt={decorative ? '' : name}
        className={cn(classes, 'object-cover')}
        onError={() => {
          setFailedSource(src);
        }}
      />
    );
  }
  const label = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name };
  return (
    <span {...label} className={cn(classes, 'bg-secondary font-semibold text-secondary-foreground')}>
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  );
}
