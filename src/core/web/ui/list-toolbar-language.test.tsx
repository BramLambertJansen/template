import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { UI_LOCALES } from '../../shared/language.ts';
import { uiTextSets, type UiTexts } from '../copy/ui.ts';
import { ListToolbar } from './list-toolbar.tsx';
import { UiLanguageProvider } from './ui-language.tsx';

afterEach(cleanup);

const own: UiTexts = { ...uiTextSets.en, activeFilters: 'own-active', removeFilter: (name) => `own-remove ${name}` };

describe('ui-language: the chips of the list toolbar read their texts from the provider', () => {
  test.each([
    ['en', uiTextSets.en],
    ['nl', uiTextSets.nl],
    ['own', own],
  ] as const)('%s', (_, texts) => {
    render(
      <UiLanguageProvider locale={UI_LOCALES.en} texts={texts}>
        <ListToolbar
          searchLabel="Find"
          showActiveFilters
          query="anna"
          onQueryChange={() => undefined}
          filters={[
            {
              id: 'role',
              label: 'Role',
              value: 'a',
              searchable: true,
              options: [{ value: 'a', label: 'Admin' }],
              onChange: () => undefined,
            },
          ]}
          sortLabel="Sort"
          sort="x"
          sortOptions={[{ value: 'x', label: 'X' }]}
          onSortChange={() => undefined}
          onClear={() => undefined}
        />
      </UiLanguageProvider>,
    );

    expect(screen.getByRole('list', { name: texts.activeFilters })).toBeDefined();
    expect(screen.getByRole('button', { name: texts.removeFilter('Find: anna') })).toBeDefined();
    expect(screen.getByRole('button', { name: texts.removeFilter('Role: Admin') })).toBeDefined();
    // The clear button of a searchable filter.
    expect(screen.getByRole('button', { name: texts.removeFilter('Role') })).toBeDefined();
  });
});
