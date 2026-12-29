import { createAccountContracts } from '#core/shared/account/contracts.ts';
import type { AccountMailTexts } from '#core/shared/account/mail-texts.ts';
import { defineAccountPaths } from '#core/shared/account/paths.ts';
import { validationTextSets } from '#core/shared/account/validation-texts.ts';
import { APP_LANGUAGE } from './app.ts';
import { permissions } from './permissions.ts';

// The account module of core (ADR 0124) as this app registers it: its screen paths and its contracts over the role
// registry of the permission table, with the validation messages in the language of the app (spec ui-language).
export const accountPaths = defineAccountPaths({});
export const accountContracts = createAccountContracts(permissions.roles, validationTextSets[APP_LANGUAGE]);
// Own wording of the invitation mail, for the server and the recovery commands.
export const accountMailTexts: AccountMailTexts = {};
// The box "stay signed in on this device" at sign-in (spec stay-signed-in). The server and the browser both read it.
export const STAY_SIGNED_IN = true;
