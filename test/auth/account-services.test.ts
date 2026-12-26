import { describe, expect, test } from 'vitest';
import { createServices } from '../../src/api/services.ts';
import { requireKitAccountServices } from '../../src/core/api/account/services.ts';
import type { Auth } from '../../src/core/api/auth/index.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// Spec account-module, "Own account service refused (OV-5)": the server refuses at startup what this test refuses in
// gate:fast. It reads the services of the app, so it goes to an app.
const auth = unsafeCast<Auth>({}, 'stand-in: making the services reads nothing of auth');

describe('the account services of the app', () => {
  test('account-module/AC-61: requireKitAccountServices accepts what createServices of the app returns', () => {
    const services = createServices(auth);

    expect(() => requireKitAccountServices(services)).not.toThrow();
    expect(requireKitAccountServices(services)).toBe(services);
  });
});
