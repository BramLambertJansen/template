// English texts of the account screens (ADR 0124); an app overrides them in src/web/copy/ui.ts with overrideTexts. Role
// names are not here: they are of the app (roleLabels) and reach the screens through createAccountWeb.
export const accountTextsEn = {
  accounts: {
    title: 'Accounts',
    name: 'Name',
    email: 'Email address',
    role: 'Role',
    status: 'Status',
    lastLogin: 'Last signed in',
    unknownLogin: 'Unknown',
    // Heading of the column with the menu per row; for screen readers only.
    actions: 'Actions',
    statuses: {
      actief: 'Active',
      uitgenodigd: 'Invited',
      geblokkeerd: 'Blocked',
      gedeactiveerd: 'Deactivated',
    },
    // Spec mail-outbox, part C: status of the invitation mail next to 'Invited'.
    invitationQueued: 'Invited · email in the queue',
    invitationFailed: 'Invited · email failed',
    reinvite: 'Invite again',
    // Spec accountbeheer-uitbreiding: menu per row and the block dialog.
    rowActions: (naam: string) => `Actions for ${naam}`,
    block: 'Block',
    unblock: 'Unblock',
    deactivate: 'Deactivate',
    activate: 'Activate',
    blockDialog: {
      title: (naam: string) => `Block ${naam}?`,
      description: (naam: string) =>
        `${naam} is signed out everywhere at once and cannot sign in until you unblock the account.`,
    },
    blocked: (naam: string) => `${naam} is blocked.`,
    unblocked: (naam: string) => `${naam} is unblocked.`,
    deactivateDialog: {
      title: (naam: string) => `Deactivate ${naam}?`,
      description:
        'This account loses access at once. The data is kept. Activating does not lift a block that may be in place.',
    },
    deactivated: (naam: string) => `${naam} is deactivated.`,
    activated: (naam: string) => `${naam} is activated. A block that may be in place still applies.`,
    // Spec accountbeheer-uitbreiding: revoke an invitation; ALREADY_ACTIVE has its own text here (the general one stays
    // for inviting again).
    revoke: 'Revoke invitation',
    revokeDialog: {
      title: 'Revoke invitation?',
      description: (email: string) => `The link to ${email} no longer works and the account disappears from the list.`,
      confirm: 'Revoke',
      alreadyActive: 'This account is active by now; the invitation has already been used.',
    },
    revoked: (email: string) => `The invitation to ${email} is revoked.`,
    // Spec accountbeheer-uitbreiding: send a reset link (ConfirmDialog, not red); ACCOUNT_DEACTIVATED has its own
    // text here (the general one stays the login error).
    resetLink: 'Send reset link',
    resetLinkDialog: {
      title: 'Send reset link?',
      description: (naam: string) =>
        `${naam} gets an email with a link to set a new password. The current password keeps working until then.`,
      confirm: 'Send link',
      deactivated: 'This account is deactivated. Activate it first.',
    },
    resetLinkSent: (email: string) => `The reset link for ${email} is ready to be sent.`,
    // Spec privacy, part C: delete account (last row action, destructive); cancel is the default text of ConfirmDialog.
    delete: 'Delete',
    deleteDialog: {
      title: (naam: string) => `Delete the account of ${naam}?`,
      description:
        'All data of this account is deleted for good. This cannot be undone. Audit records stay until their retention period ends.',
      confirm: 'Delete for good',
    },
    deleted: (naam: string) => `${naam} is deleted.`,
    invite: 'Invite account',
    empty: 'No accounts yet.',
    more: 'Load more',
    // Spec lijstpagina: all visible text for searching, filtering and sorting.
    search: 'Search',
    searchHint: 'Search by name or email address.',
    allRoles: 'All roles',
    allStatuses: 'All statuses',
    sort: 'Sort',
    sorts: {
      newest: 'Newest first',
      oldest: 'Oldest first',
      'name-asc': 'Name A–Z',
      'name-desc': 'Name Z–A',
    },
    emptyFiltered: 'No accounts found. Change your search or filters.',
    loading: 'Loading…',
    shown: (count: number, more: boolean) => `${String(count)} accounts shown.${more ? ' There are more.' : ''}`,
  },
  inviteDialog: {
    title: 'Invite account',
    name: 'Name',
    email: 'Email address',
    role: 'Role',
    submit: 'Send invitation',
    cancel: 'Cancel',
    sent: (email: string) => `The invitation for ${email} is ready to be sent.`,
    exists: 'There is already an account with this email address.',
  },
  invitation: {
    title: 'Set password',
    passwordLabel: 'Password',
    repeat: 'Repeat password',
    help: 'At least 12 characters.',
    submit: 'Set password',
    // Spec accountbeheer-uitbreiding: the same page through a reset link (`/uitnodiging?soort=reset`).
    resetTitle: 'Set a new password',
  },
  login: {
    title: 'Sign in',
    email: 'Email address',
    passwordLabel: 'Password',
    visibilityLabel: 'Show password',
    submit: 'Sign in',
    passwordSet: 'Your password is set. Sign in to continue.',
    passwordChanged: 'Your password is changed. Sign in to continue.',
    sessionExpired: 'Your session has expired. Sign in again.',
    // Spec stay-signed-in: the box on the password form.
    staySignedIn: 'Stay signed in on this device',
    staySignedInHint:
      'You stay signed in for 7 days at most. Choose this only on a device that you share with nobody. This does not apply to administrators.',
  },
  totp: {
    title: 'Verification code',
    explanation: 'Enter the 6-digit code from your authenticator app.',
    code: 'Code',
    submit: 'Confirm',
    useBackupCode: 'Use a recovery code',
  },
  // Spec accountbeheer-uitbreiding (ADR 0113): logging in with a recovery code instead of TOTP.
  backupCode: {
    title: 'Recovery code',
    explanation: 'Enter one of your recovery codes.',
    code: 'Recovery code',
    submit: 'Confirm',
    useTotp: 'Use your authenticator app',
  },
  totpSetup: {
    title: 'Set up two-step verification',
    explanation: 'Scan the QR code with your authenticator app and then enter the code.',
    showKey: 'Cannot scan it? Show the key',
    code: 'Code',
    submit: 'Activate',
    // Accessible name of the QR code and the label of the key.
    qrLabel: 'QR code for your authenticator app',
    keyLabel: 'Key',
  },
  // The codes themselves, shown once: after enrolment and after regenerating on /account.
  backupCodes: {
    title: 'Recovery codes',
    explanation:
      'Keep these codes in a safe place. Each code works once, for when you do not have your authenticator app at hand. You see them only once.',
    saved: 'I have saved them',
  },
  // Spec eigen-account: /account, verbatim from the table "Alle zichtbare tekst".
  account: {
    title: 'My account',
    name: {
      title: 'Name',
      label: 'Name',
      submit: 'Save name',
      saved: 'Your name is saved.',
    },
    password: {
      title: 'Password',
      current: 'Current password',
      new: 'New password',
      repeat: 'Repeat new password',
      help: 'At least 12 characters. You are signed out on your other devices.',
      submit: 'Change password',
      changed: 'Your password is changed. Your other sessions have ended.',
    },
    backupCodes: {
      title: 'Recovery codes',
      explanation: 'Creating new codes makes the old ones invalid.',
      current: 'Password',
      submit: 'Create new recovery codes',
    },
    sessions: {
      title: 'Sessions',
      device: 'Device',
      createdAt: 'Signed in on',
      lastActive: 'Last active',
      current: 'This device',
      revoke: 'End',
      revokeOthers: 'End all other sessions',
      unknownDevice: 'Unknown device',
      // Heading of the column with "End"; for screen readers only.
      actions: 'Actions',
      revokeDialog: {
        title: 'End session?',
        description: (device: string) => `The device ${device} is signed out.`,
        confirm: 'End',
        done: 'The session has ended.',
      },
      revokeOthersDialog: {
        title: 'End all other sessions?',
        description: 'You stay signed in on this device only.',
        confirm: 'End',
        done: 'Your other sessions have ended.',
      },
    },
    email: {
      title: 'Email address',
      current: (email: string) => `Current email address: ${email}`,
      label: 'New email address',
      submit: 'Change email address',
      requested: (email: string) =>
        `We have sent a confirmation link to ${email}. After that, a link to the new address follows.`,
      same: 'This is already your email address.',
    },
    // Spec privacy, part B (privacy/AC-10): the export of one's own data.
    export: {
      title: 'My data',
      description: 'Download everything this app keeps about you, as a JSON file.',
      download: 'Download data',
      busy: 'Fetching your data…',
      done: 'Your data is downloaded.',
      filename: (date: string) => `my-data-${date}.json`,
    },
    confirmEmail: {
      title: 'Confirm email address',
      submit: 'Confirm',
      oldDone: 'Done. Now open the link that we have sent to your new email address.',
      newDone: 'Your email address is changed.',
      toAccount: 'Go to My account',
    },
  },
  signOut: {
    notLoaded: 'Could not sign out. Reload the page and try again.',
  },
  // Spec idle-sign-out: the warning before the automatic sign-out and the text while leaving.
  idleSignOut: {
    title: 'Are you still there?',
    description: (time: string) =>
      `You are signed out automatically at ${time}, because you have not done anything for a while. Anything you have not saved is then lost.`,
    stay: 'Stay signed in',
    signOut: 'Sign out',
    ended: 'Your session has expired. Sign in again.',
  },
} as const;
