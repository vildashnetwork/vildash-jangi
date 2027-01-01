import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatCallSessions } from '../src/chatCallSessions.js';

const member = (id) => ({ id, name: `Member ${id}`, picture: null });

test('group calls allow three members and do not count a member twice for multiple sockets', () => {
  const calls = createChatCallSessions();
  const first = calls.start(member('one'), 'socket-one');
  calls.join(first.roomName, member('one'), 'socket-one-device-two');
  calls.join(first.roomName, member('two'), 'socket-two');
  const full = calls.join(first.roomName, member('three'), 'socket-three');

  assert.equal(full.participants.length, 3);
  assert.throws(() => calls.join(first.roomName, member('four'), 'socket-four'), /maximum 3/);
  assert.equal(calls.getForMember(first.roomName, 'one').participants.length, 3);
});

test('only the call starter can end a call; disconnecting all sockets clears it', () => {
  const calls = createChatCallSessions();
  const call = calls.start(member('owner'), 'socket-owner');
  calls.join(call.roomName, member('guest'), 'socket-guest');

  assert.throws(() => calls.end(call.roomName, 'guest'), /Only the person who started/);
  calls.disconnect('owner', 'socket-owner');
  assert.equal(calls.getActive().startedBy, 'guest');
  calls.disconnect('guest', 'socket-guest');
  assert.equal(calls.getActive(), null);
});
