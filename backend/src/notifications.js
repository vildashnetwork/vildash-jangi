import { createECDH } from 'node:crypto';
import * as webPush from 'web-push';
import { PushToken, WebPushSubscription } from './models.js';

const endpoint = 'https://exp.host/--/api/v2/push/send';
const allowedWebPushHosts = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);
let webPushConfigured = false;
let webPushPublicKey = '';

export function configureWebPush(env = process.env) {
  webPushConfigured = false;
  webPushPublicKey = '';
  const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim();
  if (!publicKey && !privateKey) {
    webPushConfigured = false;
    webPushPublicKey = '';
    return false;
  }
  if (!publicKey || !privateKey) throw new Error('Set both WEB_PUSH_VAPID_PUBLIC_KEY and WEB_PUSH_VAPID_PRIVATE_KEY');
  try {
    const publicPoint = Buffer.from(publicKey, 'base64url');
    if (publicPoint.length !== 65 || publicPoint[0] !== 4) throw new Error('Invalid public point');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (!ecdh.getPublicKey(null, 'uncompressed').equals(publicPoint)) throw new Error('VAPID key mismatch');
  } catch {
    throw new Error('The Web Push VAPID public and private keys are invalid or do not match');
  }
  webPush.setVapidDetails(env.WEB_PUSH_VAPID_SUBJECT || 'https://www.vildashnetwork.com', publicKey, privateKey);
  webPushConfigured = true;
  webPushPublicKey = publicKey;
  return true;
}

export function getWebPushPublicKey() {
  if (!webPushConfigured) throw new Error('Web push notifications are not configured');
  return webPushPublicKey;
}

export function validateWebPushSubscription(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid web push subscription');
  let url;
  try { url = new URL(value.endpoint); } catch { throw new Error('Invalid web push endpoint'); }
  if (url.protocol !== 'https:' || !allowedWebPushHosts.has(url.hostname.toLowerCase())
    || url.username || url.password || url.port) {
    throw new Error('Unsupported web push endpoint');
  }
  const p256dh = value.keys?.p256dh;
  const auth = value.keys?.auth;
  if (typeof p256dh !== 'string' || !/^[A-Za-z0-9_-]{80,160}$/.test(p256dh)
    || typeof auth !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(auth)) {
    throw new Error('Invalid web push encryption keys');
  }
  return { endpoint: url.href, keys: { p256dh, auth } };
}

export function isExpoPushToken(value) {
  return typeof value === 'string' && /^(Expo|Exponent)PushToken\[[^\]\r\n]{1,200}\]$/.test(value);
}

export async function sendPush(tokens, { title, body, data }, fetcher = fetch) {
  const unique = [...new Set(tokens)];
  const invalid = [];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const chunk = unique.slice(offset, offset + 100);
    const messages = chunk.map((to) => ({ to, sound: 'default', title, body, data }));
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    if (!response.ok) throw new Error(`Expo push service returned HTTP ${response.status}`);
    const result = await response.json();
    if (!Array.isArray(result.data) || result.data.length !== chunk.length) {
      throw new Error('Expo push service returned an invalid response');
    }
    result.data.forEach((ticket, index) => {
      if (ticket.status !== 'error') return;
      if (ticket.details?.error === 'DeviceNotRegistered') invalid.push(chunk[index]);
      else throw new Error('Expo rejected a push notification');
    });
  }
  return invalid;
}

export async function sendWebPush(subscriptions, payload) {
  if (!subscriptions.length) return { sent: 0, invalid: [] };
  if (!webPushConfigured) throw new Error('Web push notifications are not configured');
  const results = await Promise.allSettled(subscriptions.map((subscription) => {
    const parsed = validateWebPushSubscription(subscription);
    return webPush.sendNotification(parsed, JSON.stringify(payload));
  }));
  const invalid = [];
  const failures = [];
  let sent = 0;
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      sent += 1;
    } else if ([404, 410].includes(result.reason?.statusCode)) {
      invalid.push(subscriptions[index].endpoint);
    } else {
      failures.push(result.reason);
    }
  });
  if (invalid.length) await WebPushSubscription.deleteMany({ endpoint: { $in: invalid } });
  if (failures.length) {
    throw new AggregateError(failures, `Web push delivery failed for ${failures.length} subscription(s)`);
  }
  return { sent, invalid };
}

export async function notifyUsers(userIds, payload, suppressedUserIds = []) {
  if (!userIds.length) return;
  const suppressed = new Set(suppressedUserIds.map(String));
  const recipients = userIds.filter((id) => !suppressed.has(String(id)));
  if (!recipients.length) return;
  const isChatAlert = ['Chat', 'ChatCall'].includes(payload.data?.screen);
  const tokens = await PushToken.distinct('token', {
    user: { $in: recipients },
    ...(isChatAlert ? { $or: [{ chatEnabled: true }, { chatEnabled: { $exists: false } }] } : {}),
  });
  const subscriptions = await WebPushSubscription.find({
    user: { $in: recipients },
    ...(isChatAlert ? { $or: [{ chatEnabled: true }, { chatEnabled: { $exists: false } }] } : {}),
  }).select('endpoint keys').lean();
  const deliveries = [];
  if (tokens.length) deliveries.push(sendPush(tokens, payload).then(async (invalid) => {
    if (invalid.length) await PushToken.deleteMany({ token: { $in: invalid }, user: { $in: recipients } });
  }));
  if (subscriptions.length) deliveries.push(sendWebPush(subscriptions, payload));
  const results = await Promise.allSettled(deliveries);
  const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
  if (failures.length) throw new AggregateError(failures, `Notification delivery failed for ${failures.length} provider(s)`);
}
