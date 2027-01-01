// The texts the template ships for its own screens and labels; ui.ts picks the set of APP_LANGUAGE. The English set is
// the source of the keys (spec ui-language). Texts of screens of your own go in ui.ts, in one language.
export const appUiTextsEn = {
  // Name per role (accounts, role switcher); a role without a name shows its own name.
  roleLabels: { user: 'User', admin: 'Administrator' },
  // Name per allowed file type (spec bestandsopslag).
  fileTypeLabels: { 'application/pdf': 'PDF' },
  // Label per sample theme (src/web/styles/themes.ts).
  themeLabels: { strak: 'Crisp', zacht: 'Soft' },
  nav: { home: 'Home', dashboard: 'Dashboard', files: 'Files' },
  menu: { account: 'My account', logout: 'Sign out' },
  // The example menu with groups and counters on /design-system?items=groups (spec schillen, part C).
  exampleGroups: {
    building: 'Building blocks',
    pages: 'Pages',
    newActions: '2 new actions',
    tables: '120 tables',
    cards: '7 cards to check',
  },
  home: { title: 'Home' },
  dashboard: { title: 'Dashboard', accounts: 'Accounts', designSystem: 'Design system' },
  files: {
    title: 'Files',
    upload: 'Upload file',
    name: 'Name',
    size: 'Size',
    uploadedAt: 'Uploaded on',
    // Heading of the column with the row buttons; for screen readers only.
    actions: 'Actions',
    empty: 'You have no files yet.',
    download: 'Download',
    delete: 'Delete',
    // The accessible name of the three dots of a row.
    rowActions: (filename: string) => `Actions for ${filename}`,
    uploaded: 'File uploaded.',
    // The upload failed after the dialog was closed.
    uploadFailed: (name: string, error: string) => `Could not upload "${name}". ${error}`,
    deleted: 'File deleted.',
    deleteDialog: {
      title: 'Delete file?',
      description: (name: string) => `"${name}" will be permanently deleted. This cannot be undone.`,
    },
    uploadDialog: {
      title: 'Upload file',
      field: 'File',
      help: (types: string, size: string) => `Allowed: ${types}. At most ${size}.`,
      // The form without a chosen file.
      required: 'Choose a file.',
      submit: 'Upload',
      cancel: 'Cancel',
    },
  },
} as const;
