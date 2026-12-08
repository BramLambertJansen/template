// Stub (ADR 0045 point 3): runs rails/hooks/werkstraat.mjs as it is on main of the remote, never the worktree version.
import { draai } from './laden.mjs';

draai('werkstraat', true);
