import { api } from './api';
import { authenticatePasskey, getPasskeyPlatform, supportsPasskeys } from './passkeys';

export async function signInWithPasskey(phone) {
  if (!supportsPasskeys()) throw new Error('Passkeys are not supported on this device or browser.');
  const { challengeId, options } = await api('/auth/passkeys/login/options', {
    method: 'POST',
    body: { phone, platform: getPasskeyPlatform() },
  });
  const response = await authenticatePasskey(options);
  return api('/auth/passkeys/login/verify', {
    method: 'POST',
    body: { challengeId, response },
  });
}
