import { dynamisch } from './lib/dynamisch.mjs';
import { kaal } from './lib/kaal.mjs';
// Resolves in the repo, but the loader unpacks only rails/hooks: at runtime this file is missing.
import { onbekend } from '../../scripts/kit/onbekend.mjs';

export const haak = [dynamisch, kaal, onbekend];
