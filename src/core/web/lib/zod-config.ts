import { z } from 'zod';

// When creating the first object schema Zod tries `new Function`; the CSP (no unsafe-eval) reports that as a
// violation, even though the throw is caught. `jitless` skips that probe. Hence a separate module that main.tsx imports
// first. In the production build the entry runs after the chunks it imports, so vite.config.ts keeps this module in the
// chunk of zod itself (spec account-module, AC-56). The sideEffects list in package.json keeps it in the bundle.
z.config({ jitless: true });
