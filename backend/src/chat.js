import { AppError } from './logic.js';
import { UploadPermit } from './models.js';

const resourceTypes = { image: 'image', file: 'raw', voice: 'video' };
const maxBytes = 10 * 1024 * 1024;

export async function validateChatMessage(user, value, cloudName = process.env.CLOUDINARY_CLOUD_NAME) {
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text || text.length > 2000) throw new AppError(400, 'Message is empty or too long');
    return { kind: 'text', text };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError(400, 'Invalid chat message');
  }

  const kind = value.kind;
  const resourceType = resourceTypes[kind];
  if (!resourceType) throw new AppError(400, 'Choose a valid attachment type');
  const text = typeof value.text === 'string' ? value.text.trim() : '';
  if (text.length > 2000) throw new AppError(400, 'Message is too long');
  const publicId = typeof value.publicId === 'string' ? value.publicId : '';
  const url = typeof value.url === 'string' ? value.url : '';
  const sizeBytes = Number(value.sizeBytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
    throw new AppError(400, 'Attachments must be no larger than 10 MB');
  }
  if (!cloudName) throw new AppError(503, 'Chat uploads are not configured');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new AppError(400, 'Invalid attachment URL');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com'
    || !parsed.pathname.startsWith(`/${cloudName}/${resourceType}/upload/`)) {
    throw new AppError(400, 'Attachment must be stored in the configured Cloudinary account');
  }
  const uploadedPath = parsed.pathname.split('/upload/')[1].replace(/^v\d+\//, '');
  if (uploadedPath !== publicId && !uploadedPath.startsWith(`${publicId}.`)) {
    throw new AppError(400, 'Attachment URL does not match the uploaded asset');
  }

  const permit = await UploadPermit.findOneAndDelete({
    user: user._id,
    publicId: resourceType === 'raw' ? publicId.replace(/\..*$/, '') : publicId,
    resourceType,
    expiresAt: { $gt: new Date() },
  });
  if (!permit) throw new AppError(403, 'Upload permission expired or does not belong to you');
  const fileName = typeof value.fileName === 'string' ? value.fileName.trim().slice(0, 160) : '';
  const mimeType = typeof value.mimeType === 'string' ? value.mimeType.slice(0, 120) : '';
  return { kind, text, publicId, attachmentUrl: url, fileName, mimeType, sizeBytes };
}
