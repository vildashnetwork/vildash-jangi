import { randomUUID } from 'node:crypto';

export const MAX_CHAT_CALL_PARTICIPANTS = 3;

function publicCall(call) {
  if (!call) return null;
  return {
    roomName: call.roomName,
    startedBy: call.startedBy,
    startedAt: call.startedAt,
    participants: [...call.participants.values()].map(({ member }) => member),
  };
}

export function createChatCallSessions(maxParticipants = MAX_CHAT_CALL_PARTICIPANTS) {
  let activeCall = null;

  const removeSocket = (call, memberId, socketId) => {
    const participant = call.participants.get(memberId);
    participant?.socketIds.delete(socketId);
    if (participant?.socketIds.size === 0) call.participants.delete(memberId);
    if (!call.participants.size) activeCall = null;
    else if (!call.participants.has(call.startedBy)) call.startedBy = call.participants.keys().next().value;
  };

  const addSocket = (call, member, socketId) => {
    const existing = call.participants.get(member.id);
    if (existing) {
      existing.socketIds.add(socketId);
      return;
    }
    if (call.participants.size >= maxParticipants) {
      throw new Error(`This group call is full (maximum ${maxParticipants} participants).`);
    }
    call.participants.set(member.id, {
      member: { id: member.id, name: member.name, picture: member.picture || null },
      socketIds: new Set([socketId]),
    });
  };

  return {
    start(member, socketId) {
      if (activeCall) throw new Error('A group video call is already active.');
      activeCall = {
        roomName: `jangi-${randomUUID()}`,
        startedBy: member.id,
        startedAt: new Date().toISOString(),
        participants: new Map(),
      };
      addSocket(activeCall, member, socketId);
      return publicCall(activeCall);
    },
    join(roomName, member, socketId) {
      if (!activeCall || activeCall.roomName !== roomName) throw new Error('This group video call is no longer active.');
      addSocket(activeCall, member, socketId);
      return publicCall(activeCall);
    },
    leave(roomName, memberId, socketId) {
      if (!activeCall || activeCall.roomName !== roomName) return null;
      removeSocket(activeCall, memberId, socketId);
      return publicCall(activeCall);
    },
    disconnect(memberId, socketId) {
      if (activeCall) removeSocket(activeCall, memberId, socketId);
      return publicCall(activeCall);
    },
    end(roomName, memberId) {
      if (!activeCall || activeCall.roomName !== roomName) throw new Error('This group video call is no longer active.');
      if (activeCall.startedBy !== memberId) throw new Error('Only the person who started the call can end it for everyone.');
      activeCall = null;
      return null;
    },
    getActive() {
      return publicCall(activeCall);
    },
    getForMember(roomName, memberId) {
      if (!activeCall || activeCall.roomName !== roomName || !activeCall.participants.has(memberId)) return null;
      return publicCall(activeCall);
    },
  };
}
