import assert from 'node:assert/strict';
import test from 'node:test';
import * as webPush from 'web-push';
import {
  configureWebPush, getWebPushPublicKey, isExpoPushToken, sendPush, validateWebPushSubscription,
} from '../src/notifications.js';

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

test('VAPID key configuration accepts a matching pair without returning the private key', () => {
  const keys = webPush.generateVAPIDKeys();
  assert.equal(configureWebPush({
    WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
    WEB_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
    WEB_PUSH_VAPID_SUBJECT: 'mailto:admin@example.com',
  }), true);
  assert.equal(getWebPushPublicKey(), keys.publicKey);
  assert.throws(() => configureWebPush({
    WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
    WEB_PUSH_VAPID_PRIVATE_KEY: webPush.generateVAPIDKeys().privateKey,
  }), /invalid or do not match/);
});

test('web push subscriptions are limited to HTTPS browser push services', () => {
  const valid = validateWebPushSubscription({
    endpoint: 'https://fcm.googleapis.com/fcm/send/subscription',
    keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) },
  });
  assert.equal(valid.endpoint, 'https://fcm.googleapis.com/fcm/send/subscription');
  assert.throws(() => validateWebPushSubscription({
    endpoint: 'http://127.0.0.1/admin',
    keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) },
  }), /Unsupported web push endpoint/);
});
