import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { Setting, User } from '../src/models.js';
import { createRouter } from '../src/routes.js';

test('health endpoint reports mock payment mode', async () => {
  const app = express();
  app.use('/api', createRouter({ mock: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, payments: 'simulated' });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('the first registered account becomes the administrator regardless of ADMIN_PHONE', async () => {
  const original = {
    userExists: User.exists,
    userCreate: User.create,
    userSave: User.prototype.save,
    settingCreate: Setting.create,
    jwtSecret: process.env.JWT_SECRET,
    adminPhone: process.env.ADMIN_PHONE,
  };
  let adminId;
  User.exists = async () => false;
  User.create = async (data) => new User(data);
  User.prototype.save = async function save() { return this; };
  Setting.create = async ({ value }) => {
    if (adminId) {
      const error = new Error('Duplicate administrator setting');
      error.code = 11000;
      throw error;
    }
    adminId = String(value);
  };
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-registration';
  process.env.ADMIN_PHONE = '699123456';

  const app = express();
  app.use(express.json());
  app.use('/api', createRouter({ mock: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const register = (phone) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Jangi member', phone, password: 'secure-pass-123' }),
    });
    const first = await (await register('650000001')).json();
    const second = await (await register('650000002')).json();
    assert.equal(first.user.role, 'admin');
    assert.equal(first.user.status, 'approved');
    assert.equal(second.user.role, 'member');
    assert.equal(second.user.status, 'pending');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    User.exists = original.userExists;
    User.create = original.userCreate;
    User.prototype.save = original.userSave;
    Setting.create = original.settingCreate;
    if (original.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original.jwtSecret;
    if (original.adminPhone === undefined) delete process.env.ADMIN_PHONE;
    else process.env.ADMIN_PHONE = original.adminPhone;
  }
});
