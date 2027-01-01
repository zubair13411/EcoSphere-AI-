import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMqttMessageBeforeAck } from './mqttWorker';

test('MQTT acknowledgement waits until persistence finishes', async () => {
  let release!: () => void;
  const persistence = new Promise<void>((resolve) => { release = resolve; });
  const acknowledgements: Array<{ error?: Error | null; reasonCode?: number }> = [];
  const handling = handleMqttMessageBeforeAck(
    'ecosphere/devices/device-1/telemetry',
    Buffer.from('{"temperature":25}'),
    async () => persistence,
    (error, reasonCode) => acknowledgements.push({ error, reasonCode }),
  );
  await Promise.resolve();
  assert.equal(acknowledgements.length, 0);
  release();
  await handling;
  assert.equal(acknowledgements.length, 1);
  assert.equal(acknowledgements[0].error, null);
  assert.equal(acknowledgements[0].reasonCode, 0);
});

test('MQTT persistence failure cannot produce a successful acknowledgement', async () => {
  const failure = new Error('storage unavailable');
  let acknowledgement: { error?: Error | null; reasonCode?: number } | undefined;
  await handleMqttMessageBeforeAck(
    'ecosphere/devices/device-1/telemetry',
    Buffer.from('{}'),
    async () => { throw failure; },
    (error, reasonCode) => { acknowledgement = { error, reasonCode }; },
  );
  assert.equal(acknowledgement?.error, failure);
  assert.equal(acknowledgement?.reasonCode, undefined);
});
