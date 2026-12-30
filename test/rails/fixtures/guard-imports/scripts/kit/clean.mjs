// Allowed: Node builtins (with and without `node:`) and relative imports, also to rails/hooks/lib.
import fs from 'node:fs';
import path from 'path';
import { helper } from './helpers.mjs';
import { shared } from '../../rails/hooks/lib/shared.mjs';

export const clean = [fs, path, helper, shared];
