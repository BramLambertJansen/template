import { Ellipsis, type LucideIcon } from 'lucide-react';
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { DropdownMenu, type MenuItem } from './dropdown-menu.tsx';
import { TIP_BUBBLE, tipFocusHandlers, tipHoverHandlers, useNavTip, type NavTip } from './tip.tsx';
import { useUiTexts } from './ui-language.tsx';

export interface RowAction {
  readonly label: string; // the accessible name and the tip
  readonly icon: LucideIcon;
  readonly onSelect: () => void;
  readonly busy?: boolean;
}

export interface RowActionsProps {
  readonly label: string; // the accessible name of the dots: starts with the core text `rowActions`, then the row
  readonly shown?: readonly RowAction[]; // as icons, the most used action first
  readonly menu?: readonly MenuItem[]; // behind the three dots
  readonly busy?: boolean; // the whole row
  readonly menuButtonRef?: Ref<HTMLButtonElement>;
}

// The id of the tip of the dots; an action always has a label.
const DOTS = '';

// The menu button is busy while the list refreshes (search, filter, after a mutation) or an action is running, not
// `disabled`: a disabled button loses focus in the browser (focus fixup), and it does not return when it is enabled
// again. That is how the focus sometimes fell on body after closing a dialog (accounts/AC-16, focus order). Button
// `busy` sets aria-disabled and stops click, Enter and space; Radix also opens the menu on pointerdown and arrow down:
// a preventDefault in the child's own handler skips that of Radix (composeEventHandlers).
function keepMenuShut(blocked: boolean) {
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (blocked) event.preventDefault();
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (blocked && event.key === 'ArrowDown') event.preventDefault();
    },
  };
}

interface TipWrap {
  readonly tip: NavTip;
  readonly id: string;
  readonly text: string;
}

// The tip stands beside the button, not inside it: a button that shrinks on a press would move a fixed tip inside it.
function withTip({ tip, id, text }: TipWrap, button: ReactNode): ReactNode {
  return (
    <span key={id} className="tip-above inline-flex" {...tipHoverHandlers(tip, id)}>
      {button}
      {tip.tip?.id === id ? (
        <span aria-hidden="true" className={cn(TIP_BUBBLE, 'px-2 py-0.5')}>
          {text}
        </span>
      ) : null}
    </span>
  );
}

/** @purpose Puts what can be done with one item of a table in icon buttons with a tip. Also: line commands, view, download. */
export function RowActions({ label, shown = [], menu = [], busy = false, menuButtonRef }: RowActionsProps) {
  const uiTexts = useUiTexts();
  const tip = useNavTip({ anchored: true });
  const dots = useRef<HTMLButtonElement | null>(null);
  if (shown.length === 0 && menu.length === 0) return null;
  const setDots = (button: HTMLButtonElement | null) => {
    dots.current = button;
    if (typeof menuButtonRef === 'function') void menuButtonRef(button);
    else if (menuButtonRef) menuButtonRef.current = button;
  };
  // The focus goes to the dots first, so a dialog that the action opens gives it back there.
  const items = menu.map((item) => ({
    ...item,
    disabled: busy || item.disabled === true,
    onSelect: () => {
      dots.current?.focus();
      // The pointer is on the menu, which goes without telling the wrapper that it left.
      tip.leave('hover');
      item.onSelect();
    },
  }));
  return (
    <div className="flex items-center gap-1">
      {shown.map((action) =>
        withTip(
          { tip, id: action.label, text: action.label },
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label={action.label}
            busy={busy || action.busy === true}
            onClick={action.onSelect}
            {...tipFocusHandlers(tip, action.label)}
          >
            <action.icon aria-hidden="true" />
          </Button>,
        ),
      )}
      {menu.length === 0
        ? null
        : withTip(
            { tip, id: DOTS, text: uiTexts.rowActions },
            <DropdownMenu
              trigger={
                <Button
                  ref={setDots}
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground"
                  aria-label={label}
                  busy={busy}
                  {...keepMenuShut(busy)}
                  {...tipFocusHandlers(tip, DOTS)}
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              }
              items={items}
            />,
          )}
    </div>
  );
}
