import { PushToken } from './models.js';

const endpoint = 'https://exp.host/--/api/v2/push/send';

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
  const invalid = await sendPush(tokens, payload);
  if (invalid.length) {
    await PushToken.deleteMany({ token: { $in: invalid }, user: { $in: recipients } });
  }
}
