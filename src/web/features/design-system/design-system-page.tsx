import { useEffect, useState } from 'react';
import { copy } from '#web/copy/ui.ts';
import { useListSearch } from '#core/web/lib/list-search.ts';
import { themes } from '#web/styles/themes.ts';
import { PageHeader, Tabs, Text, ThemeScope } from '#web/ui/index.ts';
import { ComponentIndex } from './component-index.tsx';
import { showExample, type ExampleTarget } from './example-targets.ts';
import { ThemePicker } from './theme-picker.tsx';
import { vakPanels } from './vak-panels.tsx';
import { vakFrom, vakken } from './vakken.ts';

// Catalogue of the base kit as a toolbox for the admin (framework §7, specs design-system and designsystem-toolbox),
// also in production behind guard('design-system:read'). Every component with every variant, divided over tabs; the
// open tab is in the search parameter `vak`. The texts are examples, not app texts. Sample data only and no API calls:
// the chunk is static and downloadable by everyone (design-system/AC-10). Layout and providers are demonstrated through
// the real app composition (ADR 0048); screen components have previews.

// Toon first opens the tab; only when that is visible can the section get the focus.
function useCatalogueNavigation() {
  const { search, setQuery, setFilter } = useListSearch();
  const vak = vakFrom(search['vak']);
  const [pending, setPending] = useState<ExampleTarget | null>(null);
  useEffect(() => {
    if (pending?.vak !== vak) return;
    showExample(pending.id);
    setPending(null);
  }, [pending, vak]);
  return {
    vak,
    query: search['q'] ?? '',
    setQuery,
    setVak: (id: string) => {
      setFilter('vak', vakFrom(id));
    },
    show: (target: ExampleTarget) => {
      // Even without `vak` in the URL the tab gets in, so Back after Toon is always one step (AC-3).
      if (search['vak'] !== target.vak) setFilter('vak', target.vak);
      setPending(target);
    },
  };
}

export function DesignSystemPage() {
  const nav = useCatalogueNavigation();
  // Spec app-thema (AC-16): the examples in a chosen theme; this page only, not stored.
  const [previewTheme, setPreviewTheme] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-10">
      <PageHeader title={copy.designSystem.title} />
      <Text tone="muted">
        De gereedschapskist van deze app: alle onderdelen en stijlen waarmee schermen worden gebouwd, met live
        voorbeelden in het echte thema. Alles hier is voorbeelddata; niets wijzigt echte gegevens.
      </Text>
      <ComponentIndex search={nav.query} onSearchChange={nav.setQuery} onShow={nav.show} />
      <ThemePicker themes={themes} value={previewTheme} onChange={setPreviewTheme} />
      <ThemeScope theme={previewTheme}>
        <Tabs
          label="Onderdelen per soort"
          value={nav.vak}
          onValueChange={nav.setVak}
          items={vakken.map((vak) => ({ id: vak.id, label: vak.label, content: vakPanels[vak.id] }))}
        />
      </ThemeScope>
    </div>
  );
}
