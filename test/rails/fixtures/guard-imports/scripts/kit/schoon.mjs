// Allowed: Node builtins (with and without `node:`) and relative imports, also to rails/hooks/lib.
import fs from 'node:fs';
import path from 'path';
import { hulp } from './hulp.mjs';
import { gedeeld } from '../../rails/hooks/lib/gedeeld.mjs';

export const schoon = [fs, path, hulp, gedeeld];
