export interface ComponentMetadata {
  readonly naam: string;
  readonly bron: string;
  readonly publiek: boolean;
  readonly importnamen: readonly string[];
  readonly varianten: Readonly<Record<string, readonly string[]>>;
}

function requireCatalogueBuild(): readonly ComponentMetadata[] {
  throw new Error('The UI index must be built by the catalogusIndex build plugin.');
}

// The Vite plugin fills this existing module in memory from the source AST. No manual or committed copy.
export const components = requireCatalogueBuild();
