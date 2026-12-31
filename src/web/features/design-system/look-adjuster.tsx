import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type RefObject,
} from 'react';
import { currentTheme, type Theme, type ThemeRegister } from '#core/web/lib/theme.ts';
import { Button, CopyButton, Field, Input, Notice, Section, Select, Text, Textarea } from '#web/ui/kit.ts';
import { LOOK_CHANGED } from './component-tokens.ts';
import { hardToRead, hexToOklch, oklchToHex, textOn, type Surfaces } from './theme-color.ts';
import { ROUNDING, SPACE, themeLines, type Choices, type ChosenColor } from './theme-lines.ts';

// Spec app-thema, part E: the section "Adjust the look" on /design-system. The preview is the lines themselves, in one
// constructed stylesheet (the CSP allows no inline style); nothing is stored.

function watchHtml(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-app-theme'] });
  return () => {
    observer.disconnect();
  };
}

const themeOnDocument = () => document.documentElement.dataset['appTheme'] ?? null;

// What the page draws now, read inside the ThemeScope; '' where there is no CSS.
interface Look {
  readonly primary: string;
  readonly text: string;
  readonly surfaces: Surfaces;
}

const UNREAD: Look = { primary: '', text: '', surfaces: {} };

function readLook(element: Element): Look {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    primary: read('--primary'),
    text: read('--primary-foreground'),
    surfaces: {
      background: read('--background'),
      card: read('--card'),
      popover: read('--popover'),
      secondary: read('--secondary'),
      accent: read('--accent'),
    },
  };
}

// Puts the lines on the page while there are any, and gives what the page draws with them.
function usePreview(lines: string, mode: Theme, inside: RefObject<HTMLElement | null>): Look {
  const [sheet] = useState(() => new CSSStyleSheet());
  const [look, setLook] = useState(UNREAD);
  useLayoutEffect(() => {
    if (lines === '') return;
    sheet.replaceSync(lines);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    document.dispatchEvent(new Event(LOOK_CHANGED));
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
      document.dispatchEvent(new Event(LOOK_CHANGED));
    };
  }, [lines, sheet]);
  // After the effect above, so the values are those with the new lines.
  useLayoutEffect(() => {
    if (inside.current !== null) setLook(readLook(inside.current));
  }, [lines, mode, inside]);
  return look;
}

interface Chosen {
  readonly light?: ChosenColor;
  readonly dark?: ChosenColor;
  // '' is "As in the theme".
  readonly rounding: string;
  readonly space: string;
}

const NOTHING_CHOSEN: Chosen = { rounding: '', space: '' };

function choicesOf({ light, dark, ...chosen }: Chosen): Choices {
  const rounding = ROUNDING.find((value) => value === chosen.rounding);
  const space = SPACE.find((value) => value === chosen.space);
  return {
    ...(light === undefined ? {} : { light }),
    ...(dark === undefined ? {} : { dark }),
    ...(rounding === undefined ? {} : { rounding }),
    ...(space === undefined ? {} : { space }),
  };
}

interface ColorFieldProps {
  readonly mode: Theme;
  readonly value: string;
  readonly description: string | undefined;
  readonly onPick: (hex: string) => void;
}

function ColorField({ mode, value, description, onPick }: ColorFieldProps) {
  const id = useId();
  return (
    <Field id={id} label={`Main color in ${mode} mode`} description={description}>
      <Input
        id={id}
        type="color"
        value={value}
        aria-describedby={description === undefined ? undefined : `${id}-hulp`}
        onChange={(event) => {
          onPick(event.target.value);
        }}
      />
    </Field>
  );
}

interface ListFieldProps {
  readonly label: string;
  readonly values: readonly string[];
  readonly value: string;
  readonly onChange: (value: string) => void;
}

function ListField({ label, values, value, onChange }: ListFieldProps) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <Select
        id={id}
        options={[{ value: '', label: 'As in the theme' }, ...values.map((entry) => ({ value: entry, label: entry }))]}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}

function Lines({ lines, description }: { readonly lines: string; readonly description: string }) {
  const id = useId();
  return (
    <>
      <Field id={id} label="Lines for the theme" description={description}>
        <Textarea id={id} rows={10} readOnly value={lines} aria-describedby={`${id}-hulp`} />
      </Field>
      <CopyButton value={lines} />
    </>
  );
}

function pasteInstruction(theme: string | null, colored: boolean): string {
  const where =
    theme === null ? 'below the blocks of the app itself and above the themes.' : 'below the blocks of this theme.';
  const flat = colored
    ? ' The button gets one flat color; leave out the line with --button-background-image to keep the gradient.'
    : '';
  return `Paste these lines in src/web/styles/theme.css, ${where}${flat}`;
}

function darkTooText(theme: string | null): string {
  return theme === null
    ? 'This color also counts in dark mode and is often hard to read there. Switch to dark mode and choose a color there too.'
    : 'This color also counts in dark mode, unless this theme has its own there. Switch to dark mode to check it.';
}

function Adjust({ theme }: { readonly theme: string | null }) {
  const mode = useSyncExternalStore(watchHtml, currentTheme);
  const [chosen, setChosen] = useState(NOTHING_CHOSEN);
  const lines = themeLines(choicesOf(chosen), theme);
  const inside = useRef<HTMLDivElement>(null);
  const look = usePreview(lines, mode, inside);
  const colored = chosen.light !== undefined || chosen.dark !== undefined;
  const lightOnly = mode === 'light' && chosen.light !== undefined && chosen.dark === undefined;
  return (
    <Section
      title="Adjust the look"
      description="Try a color, rounding and space. This page looks different while you try; nothing is stored."
      framed
    >
      <div ref={inside} className="flex flex-col gap-4">
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <ColorField
            mode={mode}
            value={chosen[mode]?.hex ?? oklchToHex(look.primary) ?? '#000000'}
            description={lightOnly ? darkTooText(theme) : undefined}
            onPick={(hex) => {
              const color = hexToOklch(hex);
              if (color !== null) setChosen({ ...chosen, [mode]: { hex, text: textOn(color, look.surfaces) } });
            }}
          />
          <ListField
            label="Rounding"
            values={ROUNDING}
            value={chosen.rounding}
            onChange={(rounding) => {
              setChosen({ ...chosen, rounding });
            }}
          />
          <ListField
            label="Space"
            values={SPACE}
            value={chosen.space}
            onChange={(space) => {
              setChosen({ ...chosen, space });
            }}
          />
        </div>
        {colored && hardToRead(look.primary, look.text, look.surfaces) ? (
          <Notice tone="warning">Some text in this color is hard to read. Choose a darker or a lighter color.</Notice>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button>Example</Button>
          <Button
            variant="outline"
            onClick={() => {
              setChosen(NOTHING_CHOSEN);
            }}
          >
            Start again
          </Button>
        </div>
        {lines === '' ? (
          <Text tone="muted">Nothing chosen yet.</Text>
        ) : (
          <Lines lines={lines} description={pasteInstruction(theme, colored)} />
        )}
      </div>
    </Section>
  );
}

// picked: the choice of ThemePicker.
export function LookAdjuster({
  themes,
  picked,
}: {
  readonly themes: ThemeRegister;
  readonly picked: string | null;
}): ReactElement {
  const onDocument = useSyncExternalStore(watchHtml, themeOnDocument);
  const name = picked ?? onDocument;
  const theme = name !== null && Object.hasOwn(themes, name) ? name : null;
  // Keyed: another theme, here or on <html> (a scope inherits from it), starts with nothing chosen.
  return <Adjust key={`${onDocument ?? ''} ${theme ?? ''}`} theme={theme} />;
}
