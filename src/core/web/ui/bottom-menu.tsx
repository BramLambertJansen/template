import { Ellipsis } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { navCounter } from './nav-counter.tsx';
import { navIcon } from './nav-item.tsx';
import { MORE_ACTIVE, NavLink, useIsActiveHref } from './nav-link.tsx';
import { shellMenuSheet } from './shell-menu.tsx';
import type { NavItem } from './sidebar.tsx';
import { useUiTexts } from './ui-language.tsx';

// The bar at the bottom of a phone (spec schillen, part D). CSS alone says when it shows (the variant bottom-menu) and
// how much room it takes (styles/index.css). A plain function, like those of shell-menu.tsx.

const PLACES = 4;
const PLACE = 'relative min-w-0 flex-col justify-center gap-0.5 px-1 [&_svg]:size-5';
const LABEL = 'max-w-full truncate';

interface BottomMenuOptions {
  readonly nav: readonly NavItem<string>[];
  // The name the other menu of the shell does not have.
  readonly label: string;
}

function BottomMenu({ nav, label }: BottomMenuOptions) {
  const [open, setOpen] = useState(false);
  const isActive = useIsActiveHref();
  const uiTexts = useUiTexts();
  const inBar = nav.length > PLACES ? nav.slice(0, PLACES - 1) : nav;
  const rest = nav.slice(inBar.length);
  return (
    <>
      <div
        data-bottom-menu=""
        className="pointer-events-none fixed inset-x-0 bottom-0 z-sticky hidden bg-linear-to-t from-background to-transparent bottom-menu-box bottom-menu:block print:hidden"
      >
        <nav aria-label={label} className="pointer-events-auto rounded-button glass bottom-menu-bar">
          {inBar.map((item) => (
            <NavLink key={item.href} href={item.href} className={PLACE}>
              {navIcon(item)}
              <span className={LABEL}>{item.label}</span>
              {navCounter(item.counter, 'corner')}
            </NavLink>
          ))}
          {rest.length === 0 ? null : (
            <Button
              variant="ghost"
              aria-haspopup="dialog"
              data-active={rest.some((item) => isActive(item.href)) ? 'true' : undefined}
              className={cn(PLACE, 'text-sm font-medium', MORE_ACTIVE)}
              onClick={() => {
                setOpen(true);
              }}
            >
              <Ellipsis aria-hidden="true" />
              <span className={LABEL}>{uiTexts.more}</span>
            </Button>
          )}
        </nav>
      </div>
      {/* Beside the box, not in it: the box goes when the phone turns, and it lets clicks through. */}
      {rest.length === 0 ? null : shellMenuSheet({ nav: rest, bottom: true, open, onOpenChange: setOpen })}
    </>
  );
}

export function shellBottomMenu(options: BottomMenuOptions): ReactNode {
  return options.nav.length === 0 ? null : <BottomMenu {...options} />;
}
