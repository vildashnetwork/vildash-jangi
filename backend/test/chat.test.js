import assert from 'node:assert/strict';
import test from 'node:test';
import { chatMessageView } from '../src/chatRealtime.js';

test('chat messages are serialized with member identity and interactive fields', async () => {
  const message = await chatMessageView({
    _id: '507f1f77bcf86cd799439011',
    sender: { _id: '507f1f77bcf86cd799439012', name: 'Jangi member' },
    text: 'Hello everyone',
    type: 'message',
    media: [],
    replyTo: null,
    reactions: { '507f1f77bcf86cd799439012': '👍' },
    readBy: ['507f1f77bcf86cd799439012'],
    poll: null,
    deletedAt: null,
    createdAt: new Date('2025-01-01T12:00:00Z'),
  });

  assert.equal(message.member.id, '507f1f77bcf86cd799439012');
  assert.equal(message.member.name, 'Jangi member');
  assert.equal(message.text, 'Hello everyone');
  assert.deepEqual(message.reactions, { '507f1f77bcf86cd799439012': '👍' });
  assert.deepEqual(message.readBy, ['507f1f77bcf86cd799439012']);
});
