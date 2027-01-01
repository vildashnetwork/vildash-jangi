import { randomUUID } from 'node:crypto';
import { ChatAppearance, Message, UploadPermit, User } from './models.js';
import { userFromToken } from './auth.js';

const room = 'jangi-chat';
const maxMediaBytes = 50 * 1024 * 1024;
const allowedReactions = new Set(['❤️', '😂', '👍', '😮', '😢', '🙏']);
const idOf = (value) => String(value?._id || value?.id || value || '');
let chatNamespace;

function replyPreview(message) {
  if (!message) return null;
  return {
    messageId: idOf(message._id),
    memberName: message.sender?.name || 'Jangi member',
    text: message.deletedAt ? '' : message.text || '',
    hasMedia: Boolean(message.media?.length || message.attachmentUrl),
  };
}

export async function chatMessageView(message) {
  const value = message.toObject ? message.toObject() : message;
  const [sender, parent] = await Promise.all([
    value.sender?.name ? value.sender : User.findById(value.sender).select('name'),
    value.replyTo && typeof value.replyTo === 'object' && 'text' in value.replyTo
      ? value.replyTo
      : value.replyTo ? Message.findById(value.replyTo).populate('sender', 'name').select('text sender media deletedAt') : null,
  ]);
  return {
    _id: idOf(value._id),
    member: { id: idOf(sender?._id || value.sender), name: sender?.name || 'Jangi member' },
    text: value.text || '',
    type: value.type || 'message',
    media: value.media || (value.attachmentUrl ? [{
      mediaUrl: value.attachmentUrl,
      mediaType: value.kind === 'image' ? 'image' : 'video',
    }] : []),
    replyTo: replyPreview(parent),
    reactions: value.reactions || {},
    readBy: (value.readBy || []).map(idOf),
    poll: value.poll || null,
    deletedAt: value.deletedAt || null,
    createdAt: value.createdAt,
  };
}

async function findChatMessage(messageId) {
  if (typeof messageId !== 'string' || !/^[a-f\d]{24}$/i.test(messageId)) {
    throw new Error('Message not found');
  }
  const message = await Message.findById(messageId);
  if (!message) throw new Error('Message not found');
  return message;
}

function validateMediaUrl(media, cloudName) {
  if (!media || !['image', 'video'].includes(media.mediaType)) throw new Error('Unsupported media type');
  const publicId = typeof media.publicId === 'string' ? media.publicId : '';
  const url = typeof media.mediaUrl === 'string' ? media.mediaUrl : '';
  const sizeBytes = Number(media.sizeBytes);
  if (!publicId || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxMediaBytes) {
    throw new Error('Media must be under 50 MB');
  }
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Invalid media URL'); }
  const resourceType = media.mediaType === 'video' ? 'video' : 'image';
  if (!cloudName || parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com'
    || !parsed.pathname.startsWith(`/${cloudName}/${resourceType}/upload/`)) {
    throw new Error('Media must be stored in the configured Cloudinary account');
  }
  const uploadedPath = parsed.pathname.split('/upload/')[1].replace(/^v\d+\//, '');
  if (uploadedPath !== publicId && !uploadedPath.startsWith(`${publicId}.`)) {
    throw new Error('Media URL does not match the uploaded asset');
  }
  return { mediaUrl: url, mediaType: resourceType, publicId, sizeBytes };
}

export function attachChatNamespace(io) {
  const chat = io.of('/chat');
  chatNamespace = chat;
  chat.use((socket, next) => {
    userFromToken(socket.handshake.auth?.token).then((user) => {
      if (user.status !== 'approved') throw new Error('Membership not approved');
      socket.data.user = user;
      next();
    }).catch(next);
  });

  const emitPresence = async () => {
    const active = await chat.in(room).fetchSockets();
    const ids = new Set(active.map((socket) => idOf(socket.data.user?._id)));
    const users = await User.find({ _id: { $in: [...ids] }, status: 'approved' }).select('name lastSeenAt');
    await emitToApproved('chat:presence', users.map((user) => ({
      id: idOf(user._id), name: user.name, lastSeenAt: user.lastSeenAt || null,
    })));
  };
  const emitToApproved = async (event, payload) => {
    for (const recipient of await chat.in(room).fetchSockets()) {
      try {
        const user = await userFromToken(recipient.handshake.auth?.token);
        if (user.status !== 'approved') throw new Error('Membership not approved');
        recipient.emit(event, payload);
      } catch {
        recipient.disconnect(true);
      }
    }
  };

  chat.on('connection', (socket) => {
    socket.join(room);
    const checkedUser = async () => {
      try {
        const user = await userFromToken(socket.handshake.auth?.token);
        if (user.status !== 'approved') throw new Error('Membership not approved');
        return user;
      } catch (error) {
        socket.disconnect(true);
        throw error;
      }
    };
    User.findByIdAndUpdate(socket.data.user._id, { $set: { lastSeenAt: null } }).catch((error) =>
      console.error('Could not update chat presence:', error.message));
    emitPresence().catch((error) => console.error('Could not broadcast chat presence:', error.message));
    let recent = [];
    const acknowledge = (callback, error) => {
      if (typeof callback === 'function') callback(error ? { ok: false, error: error.message } : { ok: true });
    };

    socket.on('chat:message', async (value, callback) => {
      try {
        const user = await checkedUser();
        recent = recent.filter((time) => Date.now() - time < 10_000);
        if (recent.length >= 8) throw new Error('You are sending too fast');
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid message');
        const text = typeof value.text === 'string' ? value.text.trim() : '';
        if (text.length > 2000) throw new Error('Message is too long');
        const pollInput = value.type === 'poll' ? value.poll : null;
        const mediaInput = Array.isArray(value.media) ? value.media : [];
        if (!text && !pollInput && !mediaInput.length) throw new Error('Message is empty');
        if (mediaInput.length > 5) throw new Error('Share up to five photos or videos at a time');
        const media = mediaInput.map((item) => validateMediaUrl(item, process.env.CLOUDINARY_CLOUD_NAME));
        if (media.length) {
          const permits = await UploadPermit.find({
            user: user._id,
            $or: media.map((item) => ({
              publicId: item.publicId,
              resourceType: item.mediaType === 'video' ? 'video' : 'image',
            })),
            expiresAt: { $gt: new Date() },
          });
          if (permits.length !== media.length) throw new Error('Upload permission expired or does not belong to you');
          await UploadPermit.deleteMany({ _id: { $in: permits.map((permit) => permit._id) } });
        }
        let poll = null;
        if (pollInput) {
          const question = typeof pollInput.question === 'string' ? pollInput.question.trim() : '';
          const options = Array.isArray(pollInput.options) ? pollInput.options : [];
          if (question.length < 1 || question.length > 200 || options.length < 2 || options.length > 10) {
            throw new Error('Polls need a question and 2 to 10 options');
          }
          const cleanOptions = options.map((option) => String(option).trim()).filter((option) => option && option.length <= 80);
          if (cleanOptions.length !== options.length) throw new Error('Poll options must be 1 to 80 characters');
          poll = {
            question,
            options: cleanOptions.map((option) => ({ id: randomUUID(), text: option })),
            allowMultiple: Boolean(pollInput.allowMultiple),
            votes: {},
            closedAt: null,
          };
        }
        let replyTo;
        if (value.replyToId) {
          const parent = await findChatMessage(value.replyToId);
          if (parent.deletedAt) throw new Error('This message is no longer available to reply to');
          replyTo = parent._id;
        }
        const saved = await Message.create({
          sender: user._id,
          text,
          type: poll ? 'poll' : 'message',
          media,
          poll,
          replyTo,
          readBy: [user._id],
        });
        recent.push(Date.now());
        const shaped = await chatMessageView(saved);
        await emitToApproved('chat:message:new', shaped);
        acknowledge(callback);
      } catch (error) {
        acknowledge(callback, error);
      }
    });

    socket.on('chat:typing', (value) => {
      checkedUser().then((user) => emitToApproved('chat:typing:update', {
        userId: idOf(user._id), name: user.name, typing: Boolean(value?.typing),
      })).catch(() => socket.disconnect(true));
    });

    socket.on('chat:read', async (value) => {
      try {
        const user = await checkedUser();
        const messageIds = Array.isArray(value?.messageIds) ? value.messageIds.filter((id) => /^[a-f\d]{24}$/i.test(id)).slice(0, 100) : [];
        if (!messageIds.length) return;
        await Message.updateMany({ _id: { $in: messageIds }, sender: { $ne: user._id } }, { $addToSet: { readBy: user._id } });
        await emitToApproved('chat:read:update', { memberId: idOf(user._id), messageIds, readAt: new Date() });
      } catch (error) {
        console.error('Could not save chat read receipts:', error.message);
      }
    });

    socket.on('chat:reaction', async (value, callback) => {
      try {
        const user = await checkedUser();
        if (!allowedReactions.has(value?.emoji)) throw new Error('Choose a supported reaction');
        const message = await findChatMessage(value?.messageId);
        if (message.deletedAt) throw new Error('This message was deleted');
        const reactions = { ...(message.reactions || {}) };
        const memberId = idOf(user._id);
        if (reactions[memberId] === value.emoji) delete reactions[memberId];
        else reactions[memberId] = value.emoji;
        message.reactions = reactions;
        await message.save();
        await emitToApproved('chat:message:update', await chatMessageView(message));
        acknowledge(callback);
      } catch (error) { acknowledge(callback, error); }
    });

    socket.on('chat:poll:vote', async (value, callback) => {
      try {
        const user = await checkedUser();
        const message = await findChatMessage(value?.messageId);
        const poll = message.poll;
        if (!poll || poll.closedAt) throw new Error('This poll is closed');
        const optionIds = Array.isArray(value.optionIds) ? [...new Set(value.optionIds)] : [];
        const available = new Set(poll.options.map((option) => option.id));
        if (!optionIds.length || optionIds.some((id) => !available.has(id)) || (!poll.allowMultiple && optionIds.length !== 1)) {
          throw new Error('Choose a valid poll option');
        }
        message.poll = { ...poll, votes: { ...(poll.votes || {}), [idOf(user._id)]: optionIds } };
        await message.save();
        await emitToApproved('chat:message:update', await chatMessageView(message));
        acknowledge(callback);
      } catch (error) { acknowledge(callback, error); }
    });

    socket.on('chat:poll:close', async (value, callback) => {
      try {
        const user = await checkedUser();
        const message = await findChatMessage(value?.messageId);
        if (!message.poll) throw new Error('Poll not found');
        if (idOf(message.sender) !== idOf(user._id) && user.role !== 'admin') {
          throw new Error('Only the poll creator or administrator can close it');
        }
        message.poll = { ...message.poll, closedAt: new Date() };
        await message.save();
        await emitToApproved('chat:message:update', await chatMessageView(message));
        acknowledge(callback);
      } catch (error) { acknowledge(callback, error); }
    });

    socket.on('chat:delete-for-me', async (value, callback) => {
      try {
        const user = await checkedUser();
        const message = await findChatMessage(value?.messageId);
        await Message.updateOne({ _id: message._id }, { $addToSet: { deletedFor: user._id } });
        socket.emit('chat:message:hidden', { messageId: idOf(message._id) });
        acknowledge(callback);
      } catch (error) { acknowledge(callback, error); }
    });

    socket.on('chat:delete-for-everyone', async (value, callback) => {
      try {
        const user = await checkedUser();
        const message = await findChatMessage(value?.messageId);
        if (idOf(message.sender) !== idOf(user._id) && user.role !== 'admin') {
          throw new Error('You cannot delete this message');
        }
        message.deletedAt = new Date();
        message.text = '';
        message.media = [];
        message.poll = null;
        await message.save();
        await emitToApproved('chat:message:update', await chatMessageView(message));
        acknowledge(callback);
      } catch (error) { acknowledge(callback, error); }
    });

    socket.on('disconnect', async () => {
      const remaining = await chat.in(room).fetchSockets();
      if (remaining.some((item) => idOf(item.data.user?._id) === idOf(socket.data.user._id))) {
        emitPresence().catch((error) => console.error('Could not broadcast chat presence:', error.message));
        return;
      }
      const lastSeenAt = new Date();
      await User.findByIdAndUpdate(socket.data.user._id, { $set: { lastSeenAt } }).catch((error) =>
        console.error('Could not save chat last seen:', error.message));
      await emitToApproved('chat:last-seen:update', { memberId: idOf(socket.data.user._id), lastSeenAt });
      emitPresence().catch((error) => console.error('Could not broadcast chat presence:', error.message));
    });
  });
  return chat;
}

export function broadcastChatAppearance(appearance) {
  if (chatNamespace) chatNamespace.to(room).emit('chat:appearance:update', appearance);
}

export async function getChatAppearance() {
  const saved = await ChatAppearance.findById('group').lean();
  return saved ? { preset: saved.preset, backgroundImage: saved.backgroundImage || null }
    : { preset: 'classic', backgroundImage: null };
}
