import { useEffect, useState } from 'react';
import { copy } from '#web/copy/ui.ts';
import { useListSearch } from '#core/web/lib/list-search.ts';
import { themes } from '#web/styles/themes.ts';
import { PageHeader, Tabs, Text, ThemeScope } from '#web/ui/kit.ts';
import { ComponentIndex } from './component-index.tsx';
import { showExample, type ExampleTarget } from './example-targets.ts';
import { LookAdjuster } from './look-adjuster.tsx';
import { ThemePicker } from './theme-picker.tsx';
import { sectionPanels } from './section-panels.tsx';
import { tabs, sectionFrom } from './sections.ts';

// Catalogue of the base kit as a toolbox for the admin (framework §7, specs design-system and designsystem-toolbox),
// also in production behind guard('design-system:read'). Every component with every variant, divided over tabs; the
// open tab is in the search parameter `vak`. The texts are examples, not app texts. Sample data only and no API calls:
// the chunk is static and downloadable by everyone (design-system/AC-10). Layout and providers are demonstrated through
// the real app composition (ADR 0048); screen components have previews.

// Show first opens the tab; only when that is visible can the section get the focus.
function useCatalogueNavigation() {
  const { search, setQuery, setFilter } = useListSearch();
  const section = sectionFrom(search['vak']);
  const [pending, setPending] = useState<ExampleTarget | null>(null);
  useEffect(() => {
    if (pending?.section !== section) return;
    showExample(pending.id);
    setPending(null);
  }, [pending, section]);
  return {
    vak: section,
    query: search['q'] ?? '',
    setQuery,
    setVak: (id: string) => {
      setFilter('vak', sectionFrom(id));
    },
    show: (target: ExampleTarget) => {
      // Even without `vak` in the URL the tab gets in, so Back after Show is always one step (AC-3).
      if (search['vak'] !== target.section) setFilter('vak', target.section);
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
        The toolbox of this app: all components and styles that screens are built with, with live examples in the real
        theme. Everything here is sample data; nothing changes real data.
      </Text>
      <ComponentIndex search={nav.query} onSearchChange={nav.setQuery} onShow={nav.show} />
      <ThemePicker themes={themes} value={previewTheme} onChange={setPreviewTheme} />
      <ThemeScope theme={previewTheme}>
        <LookAdjuster themes={themes} picked={previewTheme} />
        <Tabs
          label="Components by kind"
          value={nav.vak}
          onValueChange={nav.setVak}
          items={tabs.map((section) => ({ id: section.id, label: section.label, content: sectionPanels[section.id] }))}
        />
      </ThemeScope>
    </div>
  );
}
