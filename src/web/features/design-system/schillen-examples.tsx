import { useNavigate, useSearch } from '@tanstack/react-router';
import { copy } from '#web/copy/ui.ts';
import { shellChoice, SHELL_PATH, type ShellChoice } from '#web/features/layout/schil-voorbeeld.ts';
import { RadioGroup, Section } from '#web/ui/kit.ts';

const DEFAULT_CHOICE: ShellChoice = { schil: 'sidebar', items: 3 };

// Spec schillen: a shell inside a shell is not possible (two main, two skip links), so the whole page switches shell.
// The choice is in the URL (?schil=topbalk&items=9); AppLayout then renders SidebarShell or TopbarShell with
// example navigation. Without a shell in the URL the ordinary navigation is there.
export function ShellsSection() {
  const navigate = useNavigate();
  const search: unknown = useSearch({ strict: false });
  // Without a shell in the URL no choice is made: the ordinary navigation, no shell ticked.
  const active = shellChoice(SHELL_PATH, search, true);
  const choice = active ?? DEFAULT_CHOICE;
  const choose = (change: Partial<ShellChoice>) => {
    void navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({ ...prev, ...choice, ...change }),
    });
  };
  return (
    <Section
      id="example-schillen"
      title="Shells"
      description="The layout around every page: SidebarShell with navigation on the left or TopbarShell with navigation in the bar. Both sit on ShellFrame (skip link, focus, offline notice, printing)."
      framed
    >
      <div className="flex flex-col gap-6 sm:flex-row">
        <RadioGroup
          label={copy.schillen.schilLabel}
          value={active?.schil ?? ''}
          options={[
            { value: 'sidebar', label: copy.schillen.sidebar },
            { value: 'topbalk', label: copy.schillen.topbalk },
          ]}
          onValueChange={(value) => {
            choose({ schil: value === 'topbalk' ? 'topbalk' : 'sidebar' });
          }}
        />
        <RadioGroup
          label={copy.schillen.itemsLabel}
          value={String(choice.items)}
          options={[
            { value: '3', label: copy.schillen.items3 },
            { value: '9', label: copy.schillen.items9 },
          ]}
          onValueChange={(value) => {
            choose({ items: value === '9' ? 9 : 3 });
          }}
        />
      </div>
    </Section>
  );
}
