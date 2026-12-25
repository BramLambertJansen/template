import type { ReactNode } from 'react';

// Signs the user out after the idle time, with a warning before (spec idle-sign-out). Stub (test plan of that spec):
// it only renders its children.
export interface IdleSignOutProps {
  readonly idleSeconds: number;
  readonly children: ReactNode;
  readonly loadPage?: (href: string) => void; // a test replaces the full page load
}

export function IdleSignOut(props: IdleSignOutProps): ReactNode {
  return props.children;
}
