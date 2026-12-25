import type { RouteSample } from '../fixtures.ts';
import type { ResourceRegel, RouteKlasse } from '../resources.ts';

// The app part of the security suite (spec kit-and-app-parts): the class of every own route, one row per own table with
// an owner, and the samples that the suite cannot derive. Written by hand; the generator finds the constants by name.

export const APP_ROUTES: Readonly<Record<string, RouteKlasse>> = {};

export const APP_RESOURCES: Readonly<Record<string, ResourceRegel>> = {};

export const APP_SAMPLES: Readonly<Record<string, RouteSample>> = {};
