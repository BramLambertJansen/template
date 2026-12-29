import path from 'node:path';
import type { Plugin } from 'vite';
// Types only, erased from the build: adds the `configureVitest` hook to Vite's `Plugin`.
import type {} from 'vitest/config';
import { components } from './catalogus.mjs';
import { isUiFile, relativeFile } from './catalogus-source.ts';

// The fields of ComponentMetadata (src/web/ui/component-metadata.ts); the generator keeps its own until it is renamed.
function componentMetadata(root: string) {
  return components(root).map(({ name, source, isPublic, variants, importNames }) => ({
    name: name,
    source: source,
    public: isPublic,
    importNames: importNames,
    variants: variants,
  }));
}

// Build time: the browser gets exclusively the compact index, never TypeScript or scripts/ bundled along.
export function catalogueIndex(root: string): Plugin {
  const source = path.join(root, 'src/web/ui/component-metadata.ts');
  const isSource = (id: string): boolean => path.resolve(id.split('?')[0] ?? id) === source;
  return {
    name: 'ui-catalogue',
    transform(_code, id) {
      return isSource(id) ? `export const components = ${JSON.stringify(componentMetadata(root))};` : null;
    },
    // The component list comes from other files, while Vitest's module cache keys on this module's own text.
    configureVitest({ defineCacheKeyGenerator }) {
      defineCacheKeyGenerator(({ id }) => (isSource(id) ? false : undefined));
    },
    configureServer(server) {
      server.watcher.add([path.join(root, 'src/core/web/ui'), path.join(root, 'src/web/ui')]);
      server.watcher.on('all', (_event, file) => {
        if (!isUiFile(relativeFile(root, file)) || file.includes('.test.')) return;
        const modules = server.moduleGraph.getModulesByFile(source);
        if (modules !== undefined) for (const module of modules) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
