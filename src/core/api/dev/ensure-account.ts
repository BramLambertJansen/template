import { symmetricEncrypt } from 'better-auth/crypto';
import type { Auth } from '../auth/auth.ts';

// An account with a password (and optionally a fixed TOTP secret), idempotent. For the local seed (scripts/seed.mjs,
// which refuses outside APP_ENV=local) and the e2e tests in the runner. Never call it from the API.
export interface EnsureAccountInput {
  readonly email: string;
  readonly name: string;
  readonly password: string;
  // Only for an admin with TOTP: the secret as text, as Better Auth creates it (32 characters).
  readonly totpSecret?: string;
}

export async function ensureAccount(auth: Auth, input: EnsureAccountInput): Promise<{ userId: string }> {
  const context = await auth.$context;
  const existing = await context.internalAdapter.findUserByEmail(input.email);
  let userId = existing?.user.id;
  if (userId === undefined) {
    const created = await context.internalAdapter.createUser(
      { email: input.email, name: input.name, emailVerified: true },
      { method: 'admin' },
    );
    await context.internalAdapter.createAccount({
      userId: created.id,
      providerId: 'credential',
      accountId: created.id,
      password: await context.password.hash(input.password),
    });
    userId = created.id;
  }
  if (input.totpSecret !== undefined) await ensureTotp(auth, userId, input.totpSecret);
  return { userId };
}

async function ensureTotp(auth: Auth, userId: string, secret: string): Promise<void> {
  const context = await auth.$context;
  const existing = await context.adapter.findOne({ model: 'twoFactor', where: [{ field: 'userId', value: userId }] });
  if (existing !== null) return;
  await context.adapter.create({
    model: 'twoFactor',
    data: {
      userId,
      secret: await symmetricEncrypt({ key: context.secretConfig, data: secret }),
      // Encrypted like the plugin does (storeBackupCodes 'encrypted'): a plain '[]' makes symmetricDecrypt in
      // verify-backup-code throw (500) instead of INVALID_BACKUP_CODE.
      backupCodes: await symmetricEncrypt({ key: context.secretConfig, data: JSON.stringify([]) }),
      verified: true,
    },
  });
  await context.internalAdapter.updateUser(userId, { twoFactorEnabled: true });
}
