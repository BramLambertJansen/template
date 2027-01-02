import { uiTexts } from '../copy/ui.ts';
// @vitest-environment jsdom
// In the unit project (file name from the spec, .ts) but with a DOM: <html> and localStorage.
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  applyStoredTheme,
  currentAppTheme,
  currentTheme,
  defineThemes,
  setAppTheme,
  setTheme,
  themeOptions,
} from './theme.ts';

// Spec app-thema, part C: the app theme on <html> (data-app-theme), stored under `app-thema`, separate from light/dark
// (`thema`). A registry from the test, not the app's (core never imports app code, R-LAYER-02).
const themes = defineThemes({ a: { label: 'A' }, 'b-two': { label: 'B' } });
const html = document.documentElement;

afterEach(() => {
  localStorage.clear();
  delete html.dataset['theme'];
  delete html.dataset['appTheme'];
  vi.restoreAllMocks();
});

describe('setAppTheme and applyStoredTheme', () => {
  test('app-thema/AC-13: setAppTheme sets data-app-theme and the choice is back after a reload', () => {
    setAppTheme('a', themes);
    expect(html.getAttribute('data-app-theme')).toBe('a');
    expect(localStorage.getItem('app-thema')).toBe('a');

    // Reload: the attribute is gone until applyStoredTheme puts it back.
    delete html.dataset['appTheme'];
    applyStoredTheme(themes);
    expect(html.getAttribute('data-app-theme')).toBe('a');
  });

  test('app-thema/AC-13: currentAppTheme reads the theme on <html>, and null without one', () => {
    expect(currentAppTheme()).toBeNull();
    setAppTheme('b-two', themes);
    expect(currentAppTheme()).toBe('b-two');
    setAppTheme(null, themes);
    expect(currentAppTheme()).toBeNull();
  });

  test('app-thema/AC-13: setAppTheme(null) removes the attribute and clears the choice', () => {
    setAppTheme('b-two', themes);
    setAppTheme(null, themes);
    expect(html.hasAttribute('data-app-theme')).toBe(false);
    expect(localStorage.getItem('app-thema')).toBeNull();
  });

  test('app-thema/AC-13: a stored name outside the registry is ignored and cleared', () => {
    localStorage.setItem('app-thema', 'removed');
    applyStoredTheme(themes);
    expect(html.hasAttribute('data-app-theme')).toBe(false);
    expect(localStorage.getItem('app-thema')).toBeNull();

    // An inherited key of an object does not count as a theme either.
    setAppTheme('constructor', themes);
    expect(html.hasAttribute('data-app-theme')).toBe(false);
  });

  test('app-thema/AC-13: without localStorage the theme holds until a reload', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    setAppTheme('a', themes);
    expect(html.getAttribute('data-app-theme')).toBe('a');
    applyStoredTheme(themes);
    expect([html.hasAttribute('data-app-theme'), html.getAttribute('data-theme')]).toStrictEqual([false, 'light']);
  });

  test('app-thema/AC-13: defineThemes refuses a name that is not kebab-case', () => {
    expect(() => defineThemes({ Strak: { label: 'Strak' } })).toThrow('Strak');
    expect(() => defineThemes({ 'two words': { label: 'x' } })).toThrow('two words');
  });
});

describe('light/dark next to the app theme', () => {
  test('app-thema/AC-15: setTheme switches light/dark without touching the app theme, with their own keys', () => {
    setAppTheme('a', themes);
    setTheme('dark');
    expect([currentTheme(), html.getAttribute('data-app-theme')]).toStrictEqual(['dark', 'a']);
    expect([localStorage.getItem('thema'), localStorage.getItem('app-thema')]).toStrictEqual(['dark', 'a']);

    setAppTheme(null, themes);
    expect([currentTheme(), localStorage.getItem('thema')]).toStrictEqual(['dark', 'dark']);
    setTheme('light');
    applyStoredTheme(themes);
    expect([html.getAttribute('data-theme'), html.hasAttribute('data-app-theme')]).toStrictEqual(['light', false]);
  });

  test('app-thema/AC-15: applyStoredTheme restores both axes from their own key', () => {
    localStorage.setItem('thema', 'dark');
    localStorage.setItem('app-thema', 'b-two');
    applyStoredTheme(themes);
    expect([html.getAttribute('data-theme'), html.getAttribute('data-app-theme')]).toStrictEqual(['dark', 'b-two']);
  });
});

describe('empty registry', () => {
  test('app-thema/AC-17: with defineThemes({}) applyStoredTheme sets no data-app-theme', () => {
    localStorage.setItem('app-thema', 'a');
    applyStoredTheme(defineThemes({}));
    expect(html.hasAttribute('data-app-theme')).toBe(false);
    applyStoredTheme();
    expect(html.hasAttribute('data-app-theme')).toBe(false);
  });

  test('app-thema/AC-17: without themes there are no picker options (the catalog then renders no picker)', () => {
    expect(themeOptions(defineThemes({}))).toStrictEqual([]);
    expect(themeOptions(themes)).toStrictEqual([
      { value: '', label: uiTexts.defaultAppTheme },
      { value: 'a', label: 'A' },
      { value: 'b-two', label: 'B' },
    ]);
  });
});
