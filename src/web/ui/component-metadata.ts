export interface ComponentMetadata {
  readonly name: string;
  readonly source: string;
  readonly public: boolean;
  readonly importNames: readonly string[];
  readonly variants: Readonly<Record<string, readonly string[]>>;
  /** The `@purpose` line; null for a component that only the kit itself uses. */
  readonly purpose: string | null;
}

function requireCatalogueBuild(): readonly ComponentMetadata[] {
  throw new Error('The UI index must be built by the catalogusIndex build plugin.');
}

// The Vite plugin fills this existing module in memory from the source AST. No manual or committed copy.
export const components = requireCatalogueBuild();
