import { z } from 'zod';

// When creating the first object schema Zod tries `new Function`; the CSP (no unsafe-eval) reports that as a
// violation, even though the throw is caught. `jitless` skips that probe. Hence a separate module that main.tsx imports
// first: ESM evaluates it before the routes that already create a `z.object` on load. The sideEffects list
// in package.json also keeps this initialisation when bundling for production.
z.config({ jitless: true });
