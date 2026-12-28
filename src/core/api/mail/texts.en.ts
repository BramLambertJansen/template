export const mailTextsEn = {
  greeting: (name: string) => `Hello ${name},`,
  linkFallback: 'If the button does not work, open this link:',
  passwordReset: {
    subject: (appName: string) => `Set a new password for ${appName}`,
    intro: (hours: number) =>
      `An administrator requested a link for you to set a new password. The link is valid for ${String(hours)} hour${hours === 1 ? '' : 's'}.`,
    action: 'Set password',
  },
  confirmOld: {
    subject: 'Confirm the change to your email address',
    intro: (appName: string, newEmail: string) =>
      `Someone requested to change the email address for your ${appName} account to ${newEmail}. If this was you, use the button to confirm. If it was someone else, change your password immediately.`,
    action: 'Confirm change',
  },
  verifyNew: {
    subject: 'Confirm your new email address',
    intro: (appName: string) => `Confirm that this is your new email address for ${appName}.`,
    action: 'Confirm email address',
  },
  addressTaken: {
    subject: 'Your email address has not changed',
    intro: (appName: string, newEmail: string) =>
      `Someone requested to change the email address for your ${appName} account to ${newEmail}, but that address already belongs to another account. Nothing changed. If it was someone else, change your password immediately.`,
  },
  emailChanged: {
    subject: 'Your email address has changed',
    intro: (appName: string, newEmail: string) =>
      `The email address for your ${appName} account is now ${newEmail}. Your other sessions have ended. If you did not make this change, contact an administrator immediately.`,
  },
} as const;
