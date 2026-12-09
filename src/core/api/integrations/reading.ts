import { INTEGRATION_SWITCH_MAX_AGE_MS } from '../../shared/limits.ts';
import { readIntegrationSwitch } from '../db/integration-switch.ts';
import type { Tx } from '../db/types.ts';
import { OutboundUsageError } from '../outbound/errors.ts';
import { outboundForbidden } from '../outbound/marker.ts';
import type { SwitchReading } from './types.ts';

// The reading of the switch (spec koppelingsregister, Read). Only an object from readSwitch is in this WeakSet:
// a copy or a forged object (also through unsafeCast) is not valid.
const issued = new WeakSet<SwitchReading>();

// Reads the state in the transaction of withUser; only under the marker (route or guardWithUser), otherwise
// OutboundUsageError without a reading.
export async function readSwitch(tx: Tx, name: string): Promise<SwitchReading> {
  if (!outboundForbidden()) {
    throw new OutboundUsageError('readSwitch: only inside withUser (route or guardWithUser)');
  }
  const enabled = await readIntegrationSwitch(tx, name);
  const reading: SwitchReading = Object.freeze({ name, enabled, readAt: performance.now() });
  issued.add(reading);
  return reading;
}

// Check 2 of IntegrationClient.call: the reading comes from readSwitch, belongs to this integration and is not too old.
export function assertReading(reading: SwitchReading, name: string): void {
  if (!issued.has(reading)) throw new OutboundUsageError('client.call: the reading does not come from readSwitch');
  if (reading.name !== name)
    throw new OutboundUsageError(`client.call: the reading does not belong to integration '${name}'`);
  if (performance.now() - reading.readAt > INTEGRATION_SWITCH_MAX_AGE_MS) {
    throw new OutboundUsageError('client.call: the reading is older than INTEGRATION_SWITCH_MAX_AGE_MS');
  }
}
