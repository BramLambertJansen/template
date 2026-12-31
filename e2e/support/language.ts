import type { Page } from '@playwright/test';
import { UI_LOCALES } from '../../src/core/shared/language.ts';
import { uiTextSets } from '../../src/core/web/copy/ui.ts';
import { createFormat } from '../../src/core/web/lib/format.ts';
import { APP_LANGUAGE } from '../../src/shared/app.ts';

// What core shows in the running app: main.tsx gives the provider the set and locale of APP_LANGUAGE (spec
// ui-language, point 8), so no spec pins a language.
export const coreTexts = uiTextSets[APP_LANGUAGE];
export const format = createFormat(UI_LOCALES[APP_LANGUAGE]);

// The name of the profile button without the initials of the user.
export const profileMenu = coreTexts.profileMenuLabel('').trim();

/** A text of a set as a literal part of a regular expression. */
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The main menu of the app, whichever it is (menuPlace in src/web/lib/nav.ts): a test of a screen pins neither.
const MAIN_MENU_NAME = new RegExp(`^(${escapeRegExp(coreTexts.mainMenu)}|${escapeRegExp(coreTexts.mainNavigation)})$`);
export const mainMenu = (page: Page) => page.getByRole('navigation', { name: MAIN_MENU_NAME });

// What holds the main menu on a wide screen: the column of the side menu, or the bar of the top menu.
export const menuHolder = (page: Page) =>
  page.locator('xpath=//div[aside and header] | //header[following-sibling::main]');
