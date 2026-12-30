export interface TrialPort {
  readonly item: (id: string) => Promise<string | null>;
}
