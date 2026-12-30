import { cva } from 'class-variance-authority';
import { useState } from 'react';
import { assert } from '#core/shared/assert.ts';
import { cn } from './cn.ts';

const imageVariants = cva('w-full rounded-lg', {
  variants: {
    ratio: {
      square: 'aspect-square',
      video: 'aspect-video',
      portrait: 'aspect-3/4',
    },
  },
  defaultVariants: { ratio: 'video' },
});

export interface ImageProps {
  readonly src: string;
  readonly alt: string;
  readonly unavailableText: string;
  readonly ratio?: 'square' | 'video' | 'portrait';
  readonly decorative?: boolean;
  readonly className?: string;
}

// A single image with a fixed aspect ratio (spec ui-weergave-basis); the error pattern follows Gallery: after an error
// the fallback with text in the same ratio, a new src tries again, no retry loop.
/** @purpose Shows one picture in a fixed shape, with a fallback when it fails to load. Also: photo, thumbnail, cover, media. */
export function Image({ src, alt, unavailableText, ratio = 'video', decorative = false, className }: ImageProps) {
  assert(decorative ? alt === '' : alt.trim() !== '', 'Image needs a non-empty alt, or an empty alt when decorative');
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const classes = imageVariants({ ratio });
  if (src === '' || failedSource === src) {
    const status = decorative ? { 'aria-hidden': true } : { role: 'status' };
    return (
      <p
        {...status}
        className={cn(classes, 'flex items-center justify-center bg-muted p-4 text-muted-foreground', className)}
      >
        {unavailableText}
      </p>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={cn(classes, 'object-cover', className)}
      onError={() => {
        setFailedSource(src);
      }}
    />
  );
}
