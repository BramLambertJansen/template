import type { TextsOf } from '../../shared/override-texts.ts';
import type { mailTextsEn } from './texts.en.ts';

export const mailTextsNl = {
  greeting: (name: string) => `Hallo ${name},`,
  linkFallback: 'Werkt de knop niet? Open dan deze link:',
  passwordReset: {
    subject: (appName: string) => `Nieuw wachtwoord instellen voor ${appName}`,
    intro: (hours: number) =>
      `Een beheerder heeft een link voor je aangevraagd om een nieuw wachtwoord in te stellen. De link is ${String(hours)} uur geldig.`,
    action: 'Wachtwoord instellen',
  },
  confirmOld: {
    subject: 'Bevestig de wijziging van je e-mailadres',
    intro: (appName: string, newEmail: string) =>
      `Iemand wil het e-mailadres van je account bij ${appName} wijzigen in ${newEmail}. Was jij dat? Bevestig dan met de knop. Was jij het niet? Wijzig direct je wachtwoord.`,
    action: 'Wijziging bevestigen',
  },
  verifyNew: {
    subject: 'Bevestig je nieuwe e-mailadres',
    intro: (appName: string) => `Bevestig dat dit je nieuwe e-mailadres is voor ${appName}.`,
    action: 'E-mailadres bevestigen',
  },
  addressTaken: {
    subject: 'Je e-mailadres is niet gewijzigd',
    intro: (appName: string, newEmail: string) =>
      `Iemand wilde het e-mailadres van je account bij ${appName} wijzigen in ${newEmail}, maar dat adres hoort al bij een ander account. Er is niets gewijzigd. Was jij het niet? Wijzig direct je wachtwoord.`,
  },
  emailChanged: {
    subject: 'Je e-mailadres is gewijzigd',
    intro: (appName: string, newEmail: string) =>
      `Het e-mailadres van je account bij ${appName} is nu ${newEmail}. Je andere sessies zijn beëindigd. Was jij het niet? Neem direct contact op met een beheerder.`,
  },
} as const satisfies TextsOf<typeof mailTextsEn>;
