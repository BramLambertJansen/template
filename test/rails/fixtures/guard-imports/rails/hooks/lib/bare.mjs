// node:module without the prefix counts too.
import { createRequire } from 'module';

export const bare = createRequire;
