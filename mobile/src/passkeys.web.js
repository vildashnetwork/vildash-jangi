import {
  browserSupportsWebAuthn, startAuthentication, startRegistration,
} from '@simplewebauthn/browser';

let promptActive = false;
const withPrompt = async (operation) => {
  promptActive = true;
  try {
    return await operation();
  } finally {
    promptActive = false;
  }
};

export const supportsPasskeys = () => browserSupportsWebAuthn();
export const getPasskeyPlatform = () => 'web';
export const isPasskeyPromptActive = () => promptActive;
export const createPasskey = (options) => withPrompt(() => startRegistration({ optionsJSON: options }));
export const authenticatePasskey = (options) => withPrompt(() => startAuthentication({ optionsJSON: options }));
