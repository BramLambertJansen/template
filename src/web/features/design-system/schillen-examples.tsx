import { useNavigate, useSearch } from '@tanstack/react-router';
import { copy } from '#web/copy/ui.ts';
import { schilKeuze, SCHIL_PATH, type SchilKeuze } from '#web/features/layout/schil-voorbeeld.ts';
import { RadioGroup, Section } from '#web/ui/index.ts';

const STANDAARD: SchilKeuze = { schil: 'sidebar', items: 3 };

// Spec schillen: a shell inside a shell is not possible (two main, two skip links), so the whole page switches shell.
// The choice is in the URL (?schil=topbalk&items=9); AppLayout then renders SidebarShell or TopbarShell with
// example navigation. Without a shell in the URL the ordinary navigation is there.
export function SchillenSection() {
  const navigate = useNavigate();
  const search: unknown = useSearch({ strict: false });
  // Without a shell in the URL no choice is made: the ordinary navigation, no shell ticked.
  const actief = schilKeuze(SCHIL_PATH, search, true);
  const keuze = actief ?? STANDAARD;
  const kies = (wijziging: Partial<SchilKeuze>) => {
    void navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({ ...prev, ...keuze, ...wijziging }),
    });
  };
  return (
    <Section
      id="example-schillen"
      title="Schillen"
      description="De indeling rondom elke pagina: SidebarShell met navigatie links of TopbarShell met navigatie in de balk. Beide staan op ShellFrame (skip-link, focus, offlinemelding, afdrukken)."
      framed
    >
      <div className="flex flex-col gap-6 sm:flex-row">
        <RadioGroup
          label={copy.schillen.schilLabel}
          value={actief?.schil ?? ''}
          options={[
            { value: 'sidebar', label: copy.schillen.sidebar },
            { value: 'topbalk', label: copy.schillen.topbalk },
          ]}
          onValueChange={(value) => {
            kies({ schil: value === 'topbalk' ? 'topbalk' : 'sidebar' });
          }}
        />
        <RadioGroup
          label={copy.schillen.itemsLabel}
          value={String(keuze.items)}
          options={[
            { value: '3', label: copy.schillen.items3 },
            { value: '9', label: copy.schillen.items9 },
          ]}
          onValueChange={(value) => {
            kies({ items: value === '9' ? 9 : 3 });
          }}
        />
      </div>
    </Section>
  );
}
