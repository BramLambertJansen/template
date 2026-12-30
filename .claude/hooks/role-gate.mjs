// Stub (ADR 0045 point 3): runs rails/hooks/role-gate.mjs as it is on main of the remote, never the worktree version.
import { run } from './loader.mjs';

run('role-gate', true);
