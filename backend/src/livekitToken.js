import { AccessToken } from 'livekit-server-sdk';

export async function createLiveKitParticipantToken({ apiKey, apiSecret, roomName, memberId, memberName }) {
  const token = new AccessToken(apiKey, apiSecret, {
    identity: memberId,
    name: memberName,
    ttl: '1h',
  });
  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  return token.toJwt();
}
