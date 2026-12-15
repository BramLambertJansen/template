// Spec koppelingsvorm: the contract test factory uses vitest, the fake partner, guardWithUser, readSwitch, the register and
// readEnv; it breaks no rule itself.
import { describe, test } from 'vitest';
import { readEnv } from '../env.ts';
import { guardWithUser } from '../outbound/index.ts';
import { startFakePartner } from '../outbound/testing.ts';
import { readSwitch, registerIntegrations } from './index.ts';
export const testing = [describe, test, readEnv, guardWithUser, startFakePartner, readSwitch, registerIntegrations];
