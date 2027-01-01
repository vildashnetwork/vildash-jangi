import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import {
  hashPassword, signRecoveryToken, signToken, userFromToken,
} from '../src/auth.js';
import { User } from '../src/models.js';
import { createRouter } from '../src/routes.js';
import { validatePasskeyPlatform } from '../src/passkeys.js';

test('sign-in tokens remain valid for 30 days', () => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-auth';
  try {
    const token = signToken({ _id: 'member-id', tokenVersion: 0 });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    assert.equal(payload.exp - payload.iat, 30 * 24 * 60 * 60);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('passkey recovery tokens cannot be used as ordinary app sessions', async () => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-auth';
  try {
    const token = signRecoveryToken({ _id: 'member-id', tokenVersion: 0 });
    assert.equal(jwt.verify(token, process.env.JWT_SECRET).scope, 'passkey-recovery');
    await assert.rejects(userFromToken(token), { message: 'Please sign in again' });
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('password recovery for passkey accounts does not issue a regular app session', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindOne = User.findOne;
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-auth';
  const user = {
    _id: 'member-id',
    phone: '650000001',
    name: 'Jangi member',
    role: 'member',
    status: 'approved',
    plan: 'FULL',
    tokenVersion: 0,
    passkeyRequired: true,
    passkeys: [{ credentialId: 'credential-id' }],
    passwordHash: await hashPassword('secure-pass-123'),
  };
  User.findOne = () => ({ select: async () => user });

  const app = express();
  app.use(express.json());
  app.use('/api', createRouter({ mock: true }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api`;
    const passwordLogin = await fetch(`${url}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone: user.phone, password: 'secure-pass-123' }),
    });
    assert.equal(passwordLogin.status, 403);

    const recovery = await fetch(`${url}/auth/passkeys/recovery`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone: user.phone, password: 'secure-pass-123' }),
    });
    assert.equal(recovery.status, 200);
    const { recoveryToken } = await recovery.json();

    const protectedRequest = await fetch(`${url}/me`, {
      headers: { authorization: `Bearer ${recoveryToken}` },
    });
    assert.equal(protectedRequest.status, 401);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    User.findOne = originalFindOne;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('passkey platform configuration rejects Android until its app origin is set', () => {
  const keys = ['PASSKEY_RP_ID', 'PASSKEY_ORIGINS', 'PASSKEY_ANDROID_ORIGIN'];
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.PASSKEY_RP_ID = 'vildash-jangi-web.onrender.com';
  process.env.PASSKEY_ORIGINS = 'https://vildash-jangi-web.onrender.com';
  delete process.env.PASSKEY_ANDROID_ORIGIN;
  try {
    assert.equal(validatePasskeyPlatform('web'), 'web');
    assert.throws(validatePasskeyPlatform.bind(null, 'android'), {
      message: 'Android passkey sign-in is not configured',
    });
    process.env.PASSKEY_ANDROID_ORIGIN = 'android:apk-key-hash:certificatehash';
    assert.equal(validatePasskeyPlatform('android'), 'android');
  } finally {
    keys.forEach((key) => {
      if (originals[key] === undefined) delete process.env[key];
      else process.env[key] = originals[key];
    });
  }
});
