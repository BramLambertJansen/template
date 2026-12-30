// The route of #432: an npm package through createRequire. Reachable from .claude/hooks/stub.mjs.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const required = require('typescript');
