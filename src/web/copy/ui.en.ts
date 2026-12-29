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
    more: 'Load more',
    loadingMore: 'Loading more files…',
    uploaded: 'File uploaded.',
    // The upload failed after the dialog was closed.
    uploadFailed: (naam: string, fout: string) => `Could not upload "${naam}". ${fout}`,
    deleted: 'File deleted.',
    deleteDialog: {
      title: 'Delete file?',
      description: (naam: string) => `"${naam}" will be permanently deleted. This cannot be undone.`,
    },
    uploadDialog: {
      title: 'Upload file',
      field: 'File',
      help: (typen: string, grootte: string) => `Allowed: ${typen}. At most ${grootte}.`,
      // The form without a chosen file.
      required: 'Choose a file.',
      submit: 'Upload',
      cancel: 'Cancel',
    },
  },
} as const;
