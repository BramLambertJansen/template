import { useState } from 'react';
import { trialScreenTexts as texts } from '#core/web/copy/trial-screen.ts';
import { currentAppTheme, setAppTheme, type ThemeRegister } from '#core/web/lib/theme.ts';
import { useUiTexts } from '#web/ui/kit.ts';
import { ThemePicker } from './theme-picker.tsx';

// Spec trial-screen: the theme of the whole app, chosen on the trial screen. Unlike the picker of the catalogue it sets
// the theme on <html> and stores it. Without themes in the registry there is nothing (ThemePicker).
export function AppThemeChoice({ themes }: { readonly themes: ThemeRegister }) {
  const [theme, setTheme] = useState(() => currentAppTheme());
  const uiTexts = useUiTexts();
  return (
    <ThemePicker
      themes={themes}
      value={theme}
      description={texts.appThemeScope(uiTexts.defaultAppTheme)}
      onChange={(next) => {
        setAppTheme(next, themes);
        setTheme(next);
      }}
    />
  );
}
