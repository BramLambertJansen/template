import type { App } from './create-app.ts';

// createApp returns only { fetch } (ADR 0040); tests send a Request to it.
export function request(app: App, path: string, init?: RequestInit): Promise<Response> {
  return app.fetch(new Request(`http://localhost${path}`, init));
}
