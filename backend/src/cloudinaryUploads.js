import { createHash, randomUUID } from 'node:crypto';
import { AppError } from './logic.js';

export function signUploadParams(params, secret) {
  const canonical = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return createHash('sha1').update(`${canonical}${secret}`).digest('hex');
}

export function createUploadSignature(userId, resourceType, env = process.env, now = Date.now()) {
  const { CLOUDINARY_CLOUD_NAME: cloudName, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: secret } = env;
  if (!cloudName || !apiKey || !secret) {
    throw new AppError(503, 'Chat uploads are not configured');
  }
  if (!['image', 'raw', 'video'].includes(resourceType)) throw new AppError(400, 'Choose a valid upload type');

  const folder = `vildash-jangi/${userId}`;
  const uploadPublicId = `${folder}/${randomUUID()}`;
  const timestamp = Math.floor(now / 1000);
  const params = { public_id: uploadPublicId, timestamp };
  return {
    cloudName,
    apiKey,
    timestamp,
    signature: signUploadParams(params, secret),
    folder,
    uploadPublicId,
    publicId: uploadPublicId,
    resourceType,
  };
}
