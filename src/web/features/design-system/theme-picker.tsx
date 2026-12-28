import { useId } from 'react';
import { themeOptions, type ThemeRegister } from '#core/web/lib/theme.ts';
import { Field, Select, useUiTexts } from '#web/ui/kit.ts';

// Spec app-thema (AC-16, AC-17): chooses the theme in which the examples on /design-system are. This page only and not
// stored; <html> does not change. Without themes in the registry there is no picker.
export function ThemePicker({
  themes,
  value,
  onChange,
}: {
  readonly themes: ThemeRegister;
  readonly value: string | null;
  readonly onChange: (theme: string | null) => void;
}) {
  const id = useId();
  const uiTexts = useUiTexts();
  const options = themeOptions(themes, uiTexts);
  if (options.length === 0) return null;
  return (
    <div className="max-w-xs">
      <Field id={id} label={uiTexts.appTheme}>
        <Select
          id={id}
          options={options}
          value={value ?? ''}
          onChange={(event) => {
            onChange(event.target.value === '' ? null : event.target.value);
          }}
        />
      </Field>
    </div>
  );
}
