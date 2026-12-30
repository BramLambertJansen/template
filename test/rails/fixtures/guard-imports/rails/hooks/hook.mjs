import { dynamic } from './lib/dynamic.mjs';
import { bare } from './lib/bare.mjs';
// Resolves in the repo, but the loader unpacks only rails/hooks: at runtime this file is missing.
import { unknown } from '../../scripts/kit/unknown.mjs';

export const hook = [dynamic, bare, unknown];
