import assert from 'node:assert/strict';
import test from 'node:test';
import { isExpoPushToken, sendPush } from '../src/notifications.js';

test('Expo push tokens are validated without accepting arbitrary strings', () => {
  assert.equal(isExpoPushToken('ExponentPushToken[abc123]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[abc123]'), true);
  assert.equal(isExpoPushToken('abc123'), false);
  assert.equal(isExpoPushToken('ExpoPushToken[bad\nvalue]'), false);
});

test('push delivery batches at the service limit and removes stale device tokens', async () => {
  const tokens = Array.from({ length: 101 }, (_, index) => `ExponentPushToken[token${index}]`);
  const batches = [];
  const fetcher = async (_url, options) => {
    const messages = JSON.parse(options.body);
    batches.push(messages);
    return {
      ok: true,
      async json() {
        return {
          data: messages.map((message) => message.to.endsWith('100]')
            ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
            : { status: 'ok' }),
        };
      },
    };
  };
  const invalid = await sendPush(tokens, { title: 'Jangi', body: 'Update' }, fetcher);
  assert.deepEqual(batches.map((batch) => batch.length), [100, 1]);
  assert.deepEqual(invalid, [tokens[100]]);
});
