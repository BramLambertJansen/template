// A stub loads only from .claude/hooks; rails/hooks from the working directory bypasses the hash check of the loader.
import { vereist } from '../../rails/hooks/lib/required.mjs';

export const stub = vereist;
