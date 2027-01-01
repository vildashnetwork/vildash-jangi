import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { AppError } from './logic.js';
import { User } from './models.js';

const derive = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

export const signToken = (user) =>
  jwt.sign({ sub: String(user._id), v: user.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '30d' });

export const signRecoveryToken = (user) =>
  jwt.sign(
    { sub: String(user._id), v: user.tokenVersion, scope: 'passkey-recovery' },
    process.env.JWT_SECRET,
    { expiresIn: '5m' },
  );

/** Reads the user on every call, so suspension takes effect immediately. */
async function userFromScopedToken(token, scope) {
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'Please sign in again');
  }
  if (payload.scope !== scope) throw new AppError(401, 'Please sign in again');
  const user = await User.findById(payload.sub);
  if (!user || user.tokenVersion !== payload.v || user.status === 'suspended') {
    throw new AppError(401, 'Please sign in again');
  }
  return user;
}

export const userFromToken = (token) => userFromScopedToken(token, undefined);
export const userFromRecoveryToken = (token) => userFromScopedToken(token, 'passkey-recovery');

export async function signedIn(req, _res, next) {
  req.user = await userFromToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  next();
}

export function approved(req, _res, next) {
  if (req.user.status !== 'approved') throw new AppError(403, 'Waiting for the administrator to approve you');
  next();
}

export function admin(req, _res, next) {
  if (req.user.role !== 'admin') throw new AppError(403, 'Administrators only');
  next();
}
