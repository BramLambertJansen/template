// AppShell is the name of the shell from before the spec schillen; it points to SidebarShell, so existing apps need not
// change anything (spec schillen, OV-3). New code picks SidebarShell or TopbarShell.
export { SidebarShell as AppShell } from './sidebar-shell.tsx';
