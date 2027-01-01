import { randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { AppError } from './logic.js';
import { PasskeyChallenge, User } from './models.js';

export function passkeyConfig() {
  const rpID = process.env.PASSKEY_RP_ID?.trim();
  const origins = (process.env.PASSKEY_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
  if (!rpID || !origins.length) {
    throw new AppError(503, 'Passkey sign-in is not configured on the server');
  }
  return { rpID, origins, androidOrigin: process.env.PASSKEY_ANDROID_ORIGIN?.trim() || null };
}

export function validatePasskeyPlatform(platform) {
  const config = passkeyConfig();
  if (!['web', 'android', 'ios'].includes(platform)) {
    throw new AppError(400, 'Passkey platform is invalid');
  }
  if (platform === 'android' && !config.androidOrigin) {
    throw new AppError(503, 'Android passkey sign-in is not configured');
  }
  return platform;
}

function expectedOrigin(platform, config) {
  return platform === 'android' ? config.androidOrigin : config.origins;
}

async function saveChallenge(user, purpose, platform, challenge) {
  const challengeId = randomBytes(32).toString('base64url');
  await PasskeyChallenge.create({
    challengeId,
    challenge,
    user: user._id,
    purpose,
    platform,
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  return challengeId;
}

export async function registrationOptions(user, purpose = 'register', platform = 'web') {
  validatePasskeyPlatform(platform);
  const { rpID } = passkeyConfig();
  if (purpose !== 'recovery' && (user.passkeys || []).length >= 5) {
    throw new AppError(409, 'Remove an unused passkey before adding another');
  }
  const options = await generateRegistrationOptions({
    rpName: 'Vildash Network Jangi',
    rpID,
    userID: Buffer.from(String(user._id)),
    userName: user.phone,
    userDisplayName: user.name,
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
      authenticatorAttachment: 'platform',
    },
    excludeCredentials: (purpose === 'recovery' ? [] : user.passkeys || []).map((passkey) => ({
      id: passkey.credentialId,
      transports: passkey.transports,
    })),
  });
  const challengeId = await saveChallenge(user, purpose, platform, options.challenge);
  return { challengeId, options };
}

export async function authenticationOptions(user, platform = 'web') {
  validatePasskeyPlatform(platform);
  const { rpID } = passkeyConfig();
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: user.passkeys.map((passkey) => ({
      id: passkey.credentialId,
      transports: passkey.transports,
    })),
    userVerification: 'required',
  });
  const challengeId = await saveChallenge(user, 'login', platform, options.challenge);
  return { challengeId, options };
}

export async function consumeChallenge(challengeId, purpose) {
  if (typeof challengeId !== 'string' || challengeId.length > 100) {
    throw new AppError(400, 'Passkey challenge is invalid or expired');
  }
  const challenge = await PasskeyChallenge.findOneAndDelete({
    challengeId,
    purpose,
    expiresAt: { $gt: new Date() },
  });
  if (!challenge) throw new AppError(400, 'Passkey challenge is invalid or expired');
  return challenge;
}

export async function verifyAuthentication(user, challenge, response) {
  const config = passkeyConfig();
  const origin = expectedOrigin(challenge.platform, config);
  const credentialId = response?.id || response?.rawId;
  const passkey = user.passkeys.find((item) => item.credentialId === credentialId);
  if (!passkey) throw new AppError(401, 'Passkey authentication failed');
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: config.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: Buffer.from(passkey.publicKey, 'base64url'),
        counter: passkey.counter,
        transports: passkey.transports,
      },
    });
  } catch {
    throw new AppError(401, 'Passkey authentication failed');
  }
  if (!verification.verified) throw new AppError(401, 'Passkey authentication failed');
  passkey.counter = verification.authenticationInfo.newCounter;
  passkey.lastUsedAt = new Date();
  await user.save();
  return user;
}

export async function verifyRegistration(user, challenge, response) {
  const config = passkeyConfig();
  const origin = expectedOrigin(challenge.platform, config);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: config.rpID,
      requireUserVerification: true,
    });
  } catch {
    throw new AppError(400, 'Passkey registration failed. Try again on this device.');
  }
  if (!verification.verified || !verification.registrationInfo) {
    throw new AppError(400, 'Passkey registration could not be verified');
  }
  const { credential } = verification.registrationInfo;
  if (await User.exists({ 'passkeys.credentialId': credential.id, _id: { $ne: user._id } })) {
    throw new AppError(409, 'This passkey is already registered');
  }
  if (challenge.purpose === 'recovery') user.passkeys = [];
  user.passkeys.push({
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports || response.response?.transports || [],
  });
  user.passkeyRequired = true;
  await user.save();
  return user;
}
