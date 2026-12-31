import type { UiLanguage } from '#core/shared/language.ts';
import type { TextsOf } from '#core/shared/override-texts.ts';
import { accountTextSets } from '#core/web/copy/account.ts';
import { designSystemTexts } from '#core/web/copy/design-system.ts';
import { overrideTexts } from '#core/web/copy/override.ts';
import { APP_LANGUAGE } from '#shared/app.ts';
import type { FILE_LIMITS } from '#shared/limits.ts';
import type { Role } from '#shared/roles.ts';
import { appUiTextsEn } from '#web/copy/ui.en.ts';
import { appUiTextsNl } from '#web/copy/ui.nl.ts';

// Screen texts, including accessible names and validation. The template's own texts are in ui.en.ts and ui.nl.ts and
// follow APP_LANGUAGE (spec ui-language); add texts of your own here, in the language of your app. Specs and feature
// descriptions fix the corresponding behaviour.
const sets = { en: appUiTextsEn, nl: appUiTextsNl } satisfies Record<UiLanguage, TextsOf<typeof appUiTextsEn>>;
const texts = sets[APP_LANGUAGE];

// Name per role: Record<Role, …>, so a new role in the registry (src/shared/roles.ts) without a name is a type error.
export const roleLabels = { ...texts.roleLabels } as const satisfies Record<Role, string>;

// Name per allowed file type (spec bestandsopslag): a complete map of FILE_LIMITS.allowedTypes, so a new type without a
// name is a type error. {typen} in the help text follows the order of allowedTypes.
export const fileTypeLabels = { ...texts.fileTypeLabels } as const satisfies Record<
  (typeof FILE_LIMITS.allowedTypes)[number],
  string
>;

// Label per theme of src/web/styles/themes.ts.
export const themeLabels = { ...texts.themeLabels };

// The account texts of the kit in the language of the app (spec ui-language).
const accountTexts = accountTextSets[APP_LANGUAGE];

export const copy = {
  // The texts of the kit screens (/design-system); put an own text in the second argument.
  ...overrideTexts(designSystemTexts, {}),
  // The texts of the account screens; put an own text in the second argument.
  ...overrideTexts(accountTexts, {}),
  nav: texts.nav,
  menu: texts.menu,
  exampleGroups: texts.exampleGroups,
  home: texts.home,
  dashboard: texts.dashboard,
  files: texts.files,
} as const;
