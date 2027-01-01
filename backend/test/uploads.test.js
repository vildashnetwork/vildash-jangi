import assert from 'node:assert/strict';
import test from 'node:test';
import { validateChatMessage } from '../src/chat.js';
import { createUploadSignature, signUploadParams } from '../src/cloudinaryUploads.js';

test('Cloudinary upload signatures use sorted parameters and never expose the secret', () => {
  const params = { timestamp: 1700000000, folder: 'jangi/user', public_id: 'asset-id' };
  const signature = signUploadParams(params, 'private-secret');
  assert.equal(signature, signUploadParams({ public_id: 'asset-id', timestamp: 1700000000, folder: 'jangi/user' }, 'private-secret'));
  const upload = createUploadSignature('user-id', 'image', {
    CLOUDINARY_CLOUD_NAME: 'vildash',
    CLOUDINARY_API_KEY: 'public-key',
    CLOUDINARY_API_SECRET: 'private-secret',
  }, 1700000000000);
  assert.equal(upload.timestamp, 1700000000);
  assert.equal(upload.signature, signUploadParams({
    public_id: upload.uploadPublicId,
    timestamp: upload.timestamp,
  }, 'private-secret'));
  assert.equal(upload.publicId, 'vildash-jangi/user-id/' + upload.uploadPublicId.split('/').pop());
  assert.equal(JSON.stringify(upload).includes('private-secret'), false);
  assert.throws(() => createUploadSignature('user-id', 'image', {}), /not configured/);
});

test('chat text is normalized and media links must belong to the configured Cloudinary account', async () => {
  assert.deepEqual(await validateChatMessage({ _id: 'member' }, '  Hello  '), { kind: 'text', text: 'Hello' });
  await assert.rejects(validateChatMessage({ _id: 'member' }, '   '), /empty or too long/);
  await assert.rejects(validateChatMessage({ _id: 'member' }, {
    kind: 'image',
    publicId: 'jangi/member/asset',
    url: 'https://example.com/image.jpg',
    sizeBytes: 1024,
  }, 'vildash'), /configured Cloudinary account/);
  await assert.rejects(validateChatMessage({ _id: 'member' }, {
    kind: 'voice',
    publicId: 'jangi/member/asset',
    url: 'https://res.cloudinary.com/vildash/video/upload/voice.mp3',
    sizeBytes: 11 * 1024 * 1024,
  }, 'vildash'), /10 MB/);
  await assert.rejects(validateChatMessage({ _id: 'member' }, {
    kind: 'image',
    publicId: 'vildash-jangi/member/asset',
    url: 'https://res.cloudinary.com/vildash/image/upload/v1/vildash-jangi/member/another-asset.jpg',
    sizeBytes: 1024,
  }, 'vildash'), /does not match the uploaded asset/);
});
