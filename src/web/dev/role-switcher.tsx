import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { UserCog, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { roles } from '#shared/roles.ts';
import { roleLabels } from '#web/copy/ui.ts';
import { Button, cn, Notice, useErrorText } from '#web/ui/index.ts';
import { useCurrentRole } from './queries.ts';
import { switchRole } from './switch-role.ts';
import { devTexts } from './texts.ts';

// Dev role switcher (spec accounts/AC-8, owner decision 2026-10-10): on every screen, also when logged in, a small tab
// on the right; a click slides in a panel with a button per role from the registry (src/shared/roles.ts). A new role is
// therefore there automatically (seed account and name are Record<Role, …>). Local only: src/web/dev is empty in the
// production bundle. The texts are therefore in texts.{en,nl}.ts here and not in src/web/copy.

const PANEL_ID = 'dev-rolwisselaar';
// roleLabels is Record<Role, …>; read here by name, because the registry gives its names as text.
const labels: Readonly<Record<string, string>> = roleLabels;

export function DevRoleSwitcher() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const current = useCurrentRole();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  // Open: focus goes to the first role. Esc closes and puts the focus back on the tab.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (role: string) => {
    setError(null);
    switchRole(role, queryClient, navigate).then(
      () => {
        setOpen(false);
      },
      (failure: unknown) => {
        setError(errorText(failure));
      },
    );
  };

  return (
    <>
      <Button
        ref={trigger}
        variant="outline"
        size="icon"
        aria-label={devTexts.open}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        className="fixed top-1/2 right-0 z-overlay -translate-y-1/2 rounded-e-none border-e-0 bg-popover shadow-md"
        onClick={() => {
          setOpen(!open);
        }}
      >
        <UserCog aria-hidden="true" />
      </Button>
      <aside
        id={PANEL_ID}
        ref={panel}
        aria-label={devTexts.panel}
        inert={!open}
        className={cn(
          'fixed top-1/2 right-0 z-modal flex w-64 max-w-[calc(100vw-1rem)] -translate-y-1/2 flex-col gap-3 rounded-s-lg',
          'border border-e-0 bg-popover p-4 text-popover-foreground shadow-lg transition-transform duration-normal',
          open ? 'translate-x-0' : 'invisible translate-x-full',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{devTexts.title}</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label={devTexts.close}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        {error === null ? null : <Notice tone="error">{error}</Notice>}
        <div className="flex flex-col gap-2">
          {roles.names.map((role) => (
            <Button
              key={role}
              variant={role === current ? 'primary' : 'outline'}
              aria-pressed={role === current}
              onClick={() => {
                choose(role);
              }}
            >
              {labels[role] ?? role}
            </Button>
          ))}
        </div>
      </aside>
    </>
  );
}
