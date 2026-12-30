import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { currentTheme, setTheme } from '../lib/theme.ts';
import { Button } from './button.tsx';
import { useUiTexts } from './ui-language.tsx';

// Switch between light and dark theme (in the top bar via the shell, and on /design-system). A toggle button: the name
// stays "Donker thema", aria-pressed says whether it is on; the icon shows what you get on click.
/** @purpose Switches between the light and dark appearance. Also: dark mode, night mode, colour scheme. */
export function ThemeToggle() {
  const [dark, setDark] = useState(() => currentTheme() === 'dark');
  const uiTexts = useUiTexts();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={uiTexts.darkTheme}
      aria-pressed={dark}
      onClick={() => {
        setTheme(dark ? 'light' : 'dark');
        setDark(!dark);
      }}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}
