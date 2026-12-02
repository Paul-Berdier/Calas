import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConferenceRetentionRunner } from '../apps/web/src/server/conference-retention-runner';

test('conference maintenance is opt-in and does not access the database on startup', async () => {
  let called = 0;
  const runner = createConferenceRetentionRunner({ enabled: false, run: async () => { called++; }, close: async () => { called++; }, schedule: () => { throw new Error('No scheduling when disabled'); } });
  await runner.stop(); assert.equal(called, 0);
});
test('maintenance is deferred, recovers from failures, drains and closes once', async () => {
  const callbacks: Array<() => void> = [], delays: number[] = [];
  let calls = 0, closed = 0, failed = 0;
  const runner = createConferenceRetentionRunner({ enabled: true,
    run: async () => { calls++; if(calls === 1) throw new Error('private-detail'); }, close: async () => { closed++; }, failure: () => { failed++; },
    schedule: (callback, delay) => { callbacks.push(callback); delays.push(delay); return callbacks.length as unknown as ReturnType<typeof setTimeout>; }, clear: () => {},
  });
  assert.equal(calls, 0); assert.deepEqual(delays, [60_000]);
  callbacks.shift()!(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(failed, 1); assert.equal(delays[1], 3_600_000);
  callbacks.shift()!(); await runner.stop(); await runner.stop();
  assert.equal(calls, 2); assert.equal(closed, 1);
});
