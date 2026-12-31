import { useSyncExternalStore } from 'react';
import { Section, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useUiTexts } from '#web/ui/kit.ts';
import { COMPONENT_TOKENS, LOOK_CHANGED } from './component-tokens.ts';

// Spec app-thema (AC-7): the section "Componenttokens" with token, component, default and the computed value.

// The computed value on <html>; empty in an environment without CSS (vitest).
function computedValue(token: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim();
}

// Render again when light/dark or the app theme on <html> changes, or "Adjust the look", so the value follows.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-app-theme'] });
  document.addEventListener(LOOK_CHANGED, onChange);
  return () => {
    observer.disconnect();
    document.removeEventListener(LOOK_CHANGED, onChange);
  };
}

// One string, so React sees whether a value changed; NUL cannot be part of a CSS value.
const allValues = () => COMPONENT_TOKENS.map(({ token }) => computedValue(token)).join('\0');

export function ComponentTokensExamples() {
  const values = useSyncExternalStore(subscribe, allValues).split('\0');
  const uiTexts = useUiTexts();
  return (
    <Section
      id="example-componenttokens"
      title={uiTexts.componentTokens}
      description={uiTexts.componentTokensIntro}
      framed
    >
      <Table label={uiTexts.componentTokensTable}>
        <TableHeader>
          <TableRow>
            <TableHead>{uiTexts.tokenColumn}</TableHead>
            <TableHead>{uiTexts.componentColumn}</TableHead>
            <TableHead>{uiTexts.defaultColumn}</TableHead>
            <TableHead>{uiTexts.valueColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {COMPONENT_TOKENS.map(({ token, component, standard }, index) => (
            <TableRow key={token}>
              <TableCell>{token}</TableCell>
              <TableCell>{component}</TableCell>
              <TableCell>{standard}</TableCell>
              <TableCell>{values[index]}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}
