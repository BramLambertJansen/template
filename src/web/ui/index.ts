// The only import source for features/ (framework §7): every export of the kit, plus the own components and derived
// variants of the app (derive from the base and variant map of core, do not fork). An own export must not have the name
// of a kit export: check:catalogus refuses it.
export * from './kit.ts';
