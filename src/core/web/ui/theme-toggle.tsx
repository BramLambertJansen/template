import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { uiTexts } from '../copy/ui.ts';
import { currentTheme, setTheme } from '../lib/theme.ts';
import { Button } from './button.tsx';

// Switch between light and dark theme (in the top bar via the shell, and on /design-system). A toggle button: the name
// stays "Donker thema", aria-pressed says whether it is on; the icon shows what you get on click.
export function ThemeToggle() {
  const [dark, setDark] = useState(() => currentTheme() === 'dark');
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
