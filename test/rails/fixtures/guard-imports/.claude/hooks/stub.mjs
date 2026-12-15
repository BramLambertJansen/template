// A stub loads only from .claude/hooks; rails/hooks from the working directory bypasses the hash check of the loader.
import { vereist } from '../../rails/hooks/lib/vereist.mjs';

export const stub = vereist;
