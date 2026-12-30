// Allowed: Node builtins (with and without `node:`) and relative imports, also to rails/hooks/lib.
import fs from 'node:fs';
import path from 'path';
import { hulp } from './helpers.mjs';
import { gedeeld } from '../../rails/hooks/lib/shared.mjs';

export const schoon = [fs, path, hulp, gedeeld];
