import { type ReactElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { MAX_SEARCH_LENGTH } from '#core/shared/limits.ts';
import { Button } from './button.tsx';
import { useUiTexts } from './ui-language.tsx';
import { Field } from './field.tsx';
import { Input } from './input.tsx';
import { Combobox, type ComboboxOption } from './combobox.tsx';
import { assert } from '#core/shared/assert.ts';
import { Select, type SelectOption } from './select.tsx';

export interface ListToolbarFilter {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly ComboboxOption[];
  readonly searchable?: boolean;
  readonly onChange: (value: string) => void;
}

export interface ListToolbarProps {
  readonly searchLabel: string;
  readonly showActiveFilters?: boolean;
  readonly searchHint?: string | undefined;
  // What is wrong with the search term, below the field.
  readonly searchError?: string | undefined;
  readonly query: string;
  readonly onQueryChange: (q: string) => void;
  readonly filters?: readonly ListToolbarFilter[];
  readonly sortLabel: string;
  readonly sort: string;
  readonly sortOptions: readonly SelectOption[];
  readonly onSortChange: (sort: string) => void;
  readonly onClear: () => void;
}

const DEBOUNCE_MS = 300;
// Filters and sort field: a select is as wide as its chosen text, and the bar would move with each choice.
const fixedWidth = 'md:w-56';

// The field shows what the user types right away; the URL follows after DEBOUNCE_MS of quiet. A new `query` prop
// (clear, Back) cancels outdated input. The echo of our own input leaves further typing and trailing spaces in place.
function useDebouncedQuery(query: string, onQueryChange: (q: string) => void) {
  const [value, setValue] = useState(query);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const previous = useRef(query);
  const submitted = useRef<string | undefined>(undefined);
  const notify = useRef(onQueryChange);
  useLayoutEffect(() => {
    notify.current = onQueryChange;
  }, [onQueryChange]);
  useEffect(() => {
    if (previous.current === query) return;
    previous.current = query;
    if (submitted.current === query) {
      submitted.current = undefined;
      return;
    }
    clearTimeout(timer.current);
    timer.current = undefined;
    submitted.current = undefined;
    setValue((current) => (query === current.trim() ? current : query));
  }, [query]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const change = (next: string) => {
    setValue(next);
    cancel();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      submitted.current = next.trim();
      notify.current(next);
    }, DEBOUNCE_MS);
  };
  const reset = () => {
    cancel();
    submitted.current = undefined;
    setValue('');
  };
  return { value, change, reset };
}

// The ids of the hint and the error that Field puts below the search field.
function describedByIds(id: string, { searchHint, searchError }: ListToolbarProps): string | undefined {
  const ids = [searchHint === undefined ? null : `${id}-hulp`, searchError === undefined ? null : `${id}-fout`];
  return ids.filter((part) => part !== null).join(' ') || undefined;
}

// From md the parts of the toolbar start at one height; an invisible line in place of a label brings the button to the
// height of the fields.
function clearButton(label: string, onClick: () => void): ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="invisible hidden text-base font-semibold md:block">
        {'\u00a0'}
      </span>
      <Button variant="secondary" onClick={onClick}>
        {label}
      </Button>
    </div>
  );
}

// Layout block for list pages (spec lijstpagina): search field, filters, sorting and "Filters wissen"; stacked at 375
// px.
/** @purpose Bar above a list to search, filter, order and reset it. Also: search box, sorting, clear filters. */
export function ListToolbar(props: ListToolbarProps): ReactElement {
  const { value, change, reset } = useDebouncedQuery(props.query, props.onQueryChange);
  const base = useId();
  const uiTexts = useUiTexts();
  const searchId = `${base}-zoeken`;
  const sortId = `${base}-sorteren`;
  const searchRef = useRef<HTMLInputElement>(null);
  const filters = props.filters ?? [];
  const filterIds = filters.map((filter) => filter.id);
  assert(
    filterIds.every((id) => id !== '') && new Set(filterIds).size === filterIds.length,
    'Filter ids must be unique and non-empty',
  );
  const active = props.query !== '' || value.trim() !== '' || filters.some((filter) => filter.value !== '');
  const clear = () => {
    reset();
    props.onClear();
    searchRef.current?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      {/* At the top, not the bottom: a hint or error below the search field does not move the fields beside it. */}
      <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-start">
        <div className="md:min-w-64 md:flex-1">
          <Field id={searchId} label={props.searchLabel} description={props.searchHint} error={props.searchError}>
            <Input
              ref={searchRef}
              id={searchId}
              type="search"
              maxLength={MAX_SEARCH_LENGTH}
              value={value}
              aria-invalid={props.searchError === undefined ? undefined : true}
              aria-describedby={describedByIds(searchId, props)}
              onChange={(event) => {
                change(event.target.value);
              }}
            />
          </Field>
        </div>
        {filters.map((filter) => (
          <div key={filter.id} className={fixedWidth}>
            <Field id={`${base}-filter-${encodeURIComponent(filter.id)}`} label={filter.label}>
              {filter.searchable === true ? (
                <Combobox
                  id={`${base}-filter-${encodeURIComponent(filter.id)}`}
                  value={filter.value}
                  options={filter.options.filter((option) => option.value !== '')}
                  placeholder={filter.options.find((option) => option.value === '')?.label}
                  clearable
                  clearLabel={uiTexts.removeFilter(filter.label)}
                  onValueChange={filter.onChange}
                />
              ) : (
                <Select
                  id={`${base}-filter-${encodeURIComponent(filter.id)}`}
                  value={filter.value}
                  options={filter.options}
                  onChange={(event) => {
                    filter.onChange(event.target.value);
                  }}
                />
              )}
            </Field>
          </div>
        ))}
        <div className={fixedWidth}>
          <Field id={sortId} label={props.sortLabel}>
            <Select
              id={sortId}
              value={props.sort}
              options={props.sortOptions}
              onChange={(event) => {
                props.onSortChange(event.target.value);
              }}
            />
          </Field>
        </div>
        {active ? clearButton(uiTexts.clearFilters, clear) : null}
      </div>
      {props.showActiveFilters === true ? (
        <ul aria-label={uiTexts.activeFilters} className="flex flex-wrap gap-2">
          {props.query === '' ? null : (
            <li>
              <Button
                variant="outline"
                aria-label={uiTexts.removeFilter(`${props.searchLabel}: ${props.query}`)}
                onClick={() => {
                  reset();
                  props.onQueryChange('');
                  searchRef.current?.focus();
                }}
              >
                {props.searchLabel}: {props.query}
              </Button>
            </li>
          )}
          {filters
            .filter((filter) => filter.value !== '')
            .map((filter) => {
              const text = `${filter.label}: ${filter.options.find((option) => option.value === filter.value)?.label ?? filter.value}`;
              return (
                <li key={filter.id}>
                  <Button
                    variant="outline"
                    aria-label={uiTexts.removeFilter(text)}
                    onClick={() => {
                      filter.onChange('');
                      document.getElementById(`${base}-filter-${encodeURIComponent(filter.id)}`)?.focus();
                    }}
                  >
                    {text}
                  </Button>
                </li>
              );
            })}
        </ul>
      ) : null}
    </div>
  );
}
