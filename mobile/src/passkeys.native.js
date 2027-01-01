import { Platform } from 'react-native';
import { Passkey } from 'react-native-passkey';

let promptActive = false;
const withPrompt = async (operation) => {
  promptActive = true;
  try {
    return await operation();
  } finally {
    promptActive = false;
  }
};

export const supportsPasskeys = () => Passkey.isSupported();
export const getPasskeyPlatform = () => Platform.OS;
export const isPasskeyPromptActive = () => promptActive;
const withPlatform = (response) => ({
  ...response,
  type: response.type || 'public-key',
  clientExtensionResults: response.clientExtensionResults || {},
});
export const createPasskey = (options) => withPrompt(async () => withPlatform(await Passkey.create(options)));
export const authenticatePasskey = (options) => withPrompt(async () => withPlatform(await Passkey.get(options)));
