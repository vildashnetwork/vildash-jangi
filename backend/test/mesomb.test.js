import assert from 'node:assert/strict';
import test from 'node:test';
import { createGateway } from '../src/mesomb.js';

test('mock MeSomb gateway simulates both directions and refuses mock mode in production', async () => {
  const gateway = await createGateway({ NODE_ENV: 'test', PAYMENTS_MODE: 'mock' });
  assert.equal(gateway.mock, true);
  assert.equal((await gateway.collect({})).status, 'success');
  assert.equal((await gateway.deposit({})).status, 'success');
  assert.equal((await gateway.check('reference')).status, 'success');
  await assert.rejects(createGateway({ NODE_ENV: 'production', PAYMENTS_MODE: 'mock' }), /PAYMENTS_MODE=live/);
});
