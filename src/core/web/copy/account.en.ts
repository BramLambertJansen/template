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
    invitationQueued: 'Invited · email queued',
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
        `${naam} will be signed out everywhere immediately and cannot sign in until you unblock the account.`,
    },
    blocked: (naam: string) => `${naam} has been blocked.`,
    unblocked: (naam: string) => `${naam} has been unblocked.`,
    deactivateDialog: {
      title: (naam: string) => `Deactivate ${naam}?`,
      description:
        'This account will lose access immediately. The data will be kept. Activating the account does not lift an existing block.',
    },
    deactivated: (naam: string) => `${naam} has been deactivated.`,
    activated: (naam: string) => `${naam} has been activated. An existing block still applies.`,
    // Spec accountbeheer-uitbreiding: revoke an invitation; ALREADY_ACTIVE has its own text here (the general one stays
    // for inviting again).
    revoke: 'Revoke invitation',
    revokeDialog: {
      title: 'Revoke invitation?',
      description: (email: string) =>
        `The link sent to ${email} will stop working and the account will disappear from the list.`,
      confirm: 'Revoke',
      alreadyActive: 'This account is already active; the invitation has been used.',
    },
    revoked: (email: string) => `The invitation for ${email} has been revoked.`,
    // Spec accountbeheer-uitbreiding: send a reset link (ConfirmDialog, not red); ACCOUNT_DEACTIVATED has its own
    // text here (the general one stays the login error).
    resetLink: 'Send reset link',
    resetLinkDialog: {
      title: 'Send reset link?',
      description: (naam: string) =>
        `${naam} will receive an email with a link to set a new password. The current password will keep working until then.`,
      confirm: 'Send link',
      deactivated: 'This account is deactivated. Activate it first.',
    },
    resetLinkSent: (email: string) => `The reset link for ${email} is ready to be sent.`,
    // Spec privacy, part C: delete account (last row action, destructive); cancel is the default text of ConfirmDialog.
    delete: 'Delete',
    deleteDialog: {
      title: (naam: string) => `Delete ${naam}’s account?`,
      description:
        'All data for this account will be permanently deleted. This cannot be undone. Audit records will be kept until their retention period ends.',
      confirm: 'Delete permanently',
    },
    deleted: (naam: string) => `${naam} has been deleted.`,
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
    passwordSet: 'Your password has been set. Sign in to continue.',
    passwordChanged: 'Your password has been changed. Sign in to continue.',
    sessionExpired: 'Your session has expired. Sign in again.',
    // Spec stay-signed-in: the box on the password form.
    staySignedIn: 'Stay signed in on this device',
    staySignedInHint:
      'You will stay signed in for up to 7 days. Only choose this on a device you do not share. This does not apply to administrators.',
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
      'Keep these codes somewhere safe. Each code works once, for when you do not have your authenticator app to hand. You will only see them once.',
    saved: 'I have saved them',
  },
  // Spec eigen-account: /account, verbatim from the table "Alle zichtbare tekst".
  account: {
    title: 'My account',
    name: {
      title: 'Name',
      label: 'Name',
      submit: 'Save name',
      saved: 'Your name has been saved.',
    },
    password: {
      title: 'Password',
      current: 'Current password',
      new: 'New password',
      repeat: 'Repeat new password',
      help: 'At least 12 characters. You will be signed out on your other devices.',
      submit: 'Change password',
      changed: 'Your password has been changed. Your other sessions have ended.',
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
        description: (device: string) => `The device ${device} will be signed out.`,
        confirm: 'End',
        done: 'The session has ended.',
      },
      revokeOthersDialog: {
        title: 'End all other sessions?',
        description: 'You will stay signed in on this device only.',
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
        `We have sent a confirmation link to ${email}. Once you have confirmed it, we will send a link to your new address.`,
      same: 'This is already your email address.',
    },
    // Spec privacy, part B (privacy/AC-10): the export of one's own data.
    export: {
      title: 'My data',
      description: 'Download everything this app keeps about you, as a JSON file.',
      download: 'Download data',
      busy: 'Fetching your data…',
      done: 'Your data has been downloaded.',
      filename: (date: string) => `my-data-${date}.json`,
    },
    confirmEmail: {
      title: 'Confirm email address',
      submit: 'Confirm',
      oldDone: 'Done. Now open the link that we have sent to your new email address.',
      newDone: 'Your email address has been changed.',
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
      `You will be signed out automatically at ${time} due to inactivity. Any unsaved changes will be lost.`,
    stay: 'Stay signed in',
    signOut: 'Sign out',
    ended: 'Your session has expired. Sign in again.',
  },
} as const;
