import { useId } from 'react';
import { themeOptions, type ThemeRegister } from '#core/web/lib/theme.ts';
import { Field, Select, useUiTexts } from '#web/ui/kit.ts';

// Spec app-thema (AC-16, AC-17): a select over the themes of a registry. It only reports the choice; what it changes is up
// to the caller (the catalogue previews, AppThemeChoice sets the app theme). Without themes there is no picker.
export function ThemePicker({
  themes,
  value,
  onChange,
  description,
}: {
  readonly themes: ThemeRegister;
  readonly value: string | null;
  readonly onChange: (theme: string | null) => void;
  readonly description?: string;
}) {
  const id = useId();
  const uiTexts = useUiTexts();
  const options = themeOptions(themes, uiTexts);
  if (options.length === 0) return null;
  return (
    <div className="max-w-xs">
      <Field id={id} label={uiTexts.appTheme} description={description}>
        <Select
          id={id}
          aria-describedby={description === undefined ? undefined : `${id}-hulp`}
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
