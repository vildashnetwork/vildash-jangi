import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Room, RoomEvent, Track } from 'livekit-client';

function ParticipantTile({ participant, isLocal, palette }) {
  const videoRef = useRef(null);
  const videoTrack = participant.getTrackPublication(Track.Source.Camera)?.track;

  useEffect(() => {
    const element = videoRef.current;
    if (!videoTrack || !element) return undefined;
    videoTrack.attach(element);
    return () => {
      videoTrack.detach(element);
    };
  }, [videoTrack]);

  return (
    <View style={[styles.tile, { backgroundColor: palette.surface }]}>
      {videoTrack
        ? <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal}
          style={{ ...styles.video, ...(isLocal ? styles.mirror : {}) }}
        />
        : <View style={styles.cameraOff}>
          <Ionicons name="person-circle-outline" size={54} color={palette.muted} />
          <Text style={{ color: palette.ink, fontWeight: '700' }}>{participant.name || participant.identity}</Text>
          <Text style={{ color: palette.muted, fontSize: 12 }}>Camera off</Text>
        </View>}
      <Text style={styles.name}>
        {participant.name || participant.identity}{isLocal ? ' · You' : ''}
      </Text>
    </View>
  );
}

function RemoteAudio({ track, onPlaybackBlocked }) {
  const audioRef = useRef(null);
  useEffect(() => {
    const element = audioRef.current;
    if (!track || !element) return undefined;
    element.autoplay = true;
    element.muted = false;
    track.attach(element);
    element.play().catch(onPlaybackBlocked);
    return () => track.detach(element);
  }, [track, onPlaybackBlocked]);
  return <audio ref={audioRef} autoPlay style={styles.audio} />;
}

function mediaErrorText(error, device) {
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
    return `Allow ${device} access in your browser settings, then rejoin the call.`;
  }
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
    return `No ${device} was found. Connect a device and try again.`;
  }
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
    return `The ${device} is in use by another app. Close it and try again.`;
  }
  return error?.message || `Unable to use the ${device}. Check browser permissions and device availability.`;
}

function CallControls({ palette, microphoneEnabled, cameraEnabled, audioPlaybackBlocked, connectionState, onEnableAudio, onMicrophone, onCamera, onLeave, onEnd, busy, call, currentUserId }) {
  return (
    <View style={[styles.controlsPanel, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {audioPlaybackBlocked && (
        <Pressable onPress={onEnableAudio} style={[styles.enableAudio, { borderColor: palette.accent }]}>
          <Ionicons name="volume-high" size={18} color={palette.accent} />
          <Text style={{ color: palette.accent, fontWeight: '800' }}>Enable call audio</Text>
        </Pressable>
      )}
      <View style={styles.controls}>
        <Pressable
          disabled={busy || connectionState !== 'connected'}
          onPress={onMicrophone}
          style={[styles.control, { backgroundColor: microphoneEnabled ? palette.background : palette.danger }]}
        >
          <Ionicons name={microphoneEnabled ? 'mic' : 'mic-off'} size={21} color={microphoneEnabled ? palette.ink : '#fff'} />
        </Pressable>
        <Pressable
          disabled={busy || connectionState !== 'connected'}
          onPress={onCamera}
          style={[styles.control, { backgroundColor: cameraEnabled ? palette.background : palette.danger }]}
        >
          <Ionicons name={cameraEnabled ? 'videocam' : 'videocam-off'} size={21} color={cameraEnabled ? palette.ink : '#fff'} />
        </Pressable>
        <Pressable onPress={onLeave} style={[styles.leave, { backgroundColor: palette.danger }]}>
          <Ionicons name="call" size={18} color="#fff" />
          <Text style={styles.leaveText}>Leave</Text>
        </Pressable>
      </View>
      {call.startedBy === currentUserId && (
        <Pressable onPress={onEnd} style={[styles.endCall, { borderColor: palette.danger }]}>
          <Text style={{ color: palette.danger, fontWeight: '800' }}>End call for everyone</Text>
        </Pressable>
      )}
    </View>
  );
}

export default function ChatVideoCallRoom({ visible, minimized = false, serverUrl, token, call, currentUserId, palette, headerColor, onLeave, onEnd, onMinimize, onRestore }) {
  const [room, setRoom] = useState(null);
  const [connectionState, setConnectionState] = useState('Disconnected');
  const [revision, setRevision] = useState(0);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const roomRef = useRef(null);

  useEffect(() => {
    if (!visible) {
      setRoom(null);
      setConnectionState('Disconnected');
      setMicrophoneEnabled(false);
      setCameraEnabled(false);
      setAudioPlaybackBlocked(false);
      setError('');
      return undefined;
    }

    if (!serverUrl || !token) {
      setConnectionState('Unavailable');
      setError('Call credentials are missing. Leave and rejoin the call.');
      return undefined;
    }

    if (
      typeof navigator === 'undefined'
      || !navigator.mediaDevices?.getUserMedia
      || typeof RTCPeerConnection === 'undefined'
    ) {
      setConnectionState('Unavailable');
      setError('This browser does not support camera and microphone calls. Use a recent browser over HTTPS.');
      return undefined;
    }

    let active = true;
    const liveRoom = new Room({ adaptiveStream: true, dynacast: true });
    const refresh = () => {
      if (active) setRevision((value) => value + 1);
    };
    const updateConnection = (state) => {
      if (active) setConnectionState(state);
    };
    const updateAudioPlayback = (canPlayback) => {
      if (active) setAudioPlaybackBlocked(!canPlayback);
    };
    const onDisconnected = () => {
      updateConnection('Disconnected');
      if (active) setError('The call connection ended. Leave and rejoin to reconnect.');
    };
    const events = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackPublished,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnpublished,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
    ];

    roomRef.current = liveRoom;
    setRoom(liveRoom);
    setConnectionState('Connecting');
    setMicrophoneEnabled(false);
    setCameraEnabled(false);
    setAudioPlaybackBlocked(false);
    setError('');
    events.forEach((event) => liveRoom.on(event, refresh));
    liveRoom.on(RoomEvent.ConnectionStateChanged, updateConnection);
    liveRoom.on(RoomEvent.AudioPlaybackStatusChanged, updateAudioPlayback);
    liveRoom.on(RoomEvent.Disconnected, onDisconnected);

    const connect = async () => {
      try {
        await liveRoom.connect(serverUrl, token);
        if (!active) return;
        refresh();

        const mediaErrors = [];
        try {
          await liveRoom.localParticipant.setMicrophoneEnabled(true);
        } catch (mediaError) {
          mediaErrors.push(mediaErrorText(mediaError, 'microphone'));
        }
        if (!active) return;
        try {
          await liveRoom.localParticipant.setCameraEnabled(true);
        } catch (mediaError) {
          mediaErrors.push(mediaErrorText(mediaError, 'camera'));
        }
        if (!active) return;

        setMicrophoneEnabled(liveRoom.localParticipant.isMicrophoneEnabled);
        setCameraEnabled(liveRoom.localParticipant.isCameraEnabled);
        if (mediaErrors.length) {
          setError(`Connected, but media could not be started. ${mediaErrors.join(' ')}`);
        }
        refresh();
      } catch (connectError) {
        if (active) {
          setConnectionState('Connection failed');
          setError(connectError.message || 'Unable to connect to the group call. Check your network and try again.');
        }
      }
    };

    void connect();
    return () => {
      active = false;
      events.forEach((event) => liveRoom.off(event, refresh));
      liveRoom.off(RoomEvent.ConnectionStateChanged, updateConnection);
      liveRoom.off(RoomEvent.AudioPlaybackStatusChanged, updateAudioPlayback);
      liveRoom.off(RoomEvent.Disconnected, onDisconnected);
      if (roomRef.current === liveRoom) roomRef.current = null;
      void liveRoom.disconnect();
    };
  }, [visible, serverUrl, token]);

  const participants = room
    ? [room.localParticipant, ...room.remoteParticipants.values()]
    : [];
  const connectedCount = Math.max(participants.length, call?.participants?.length || 0);
  const audioTracks = room
    ? [...room.remoteParticipants.values()]
      .map((participant) => participant.getTrackPublication(Track.Source.Microphone))
      .filter((publication) => publication?.track && !publication.isMuted)
      .map((publication) => publication.track)
    : [];
  const isConnecting = ['connecting', 'reconnecting'].includes(String(connectionState).toLowerCase());
  const handleAudioPlaybackBlocked = useCallback(() => setAudioPlaybackBlocked(true), []);

  const toggleMicrophone = async () => {
    if (!roomRef.current) return;
    setBusy(true);
    setError('');
    try {
      const localParticipant = roomRef.current.localParticipant;
      await localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
      setMicrophoneEnabled(localParticipant.isMicrophoneEnabled);
    } catch (mediaError) {
      setError(mediaErrorText(mediaError, 'microphone'));
    } finally {
      setBusy(false);
    }
  };

  const toggleCamera = async () => {
    if (!roomRef.current) return;
    setBusy(true);
    setError('');
    try {
      const localParticipant = roomRef.current.localParticipant;
      await localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled);
      setCameraEnabled(localParticipant.isCameraEnabled);
    } catch (mediaError) {
      setError(mediaErrorText(mediaError, 'camera'));
    } finally {
      setBusy(false);
    }
  };

  const enableAudioPlayback = async () => {
    if (!roomRef.current) return;
    try {
      await roomRef.current.startAudio();
      setAudioPlaybackBlocked(false);
      setError('');
    } catch (audioError) {
      setError(audioError.message || 'Unable to enable call audio. Check your browser audio settings.');
    }
  };

  if (!call) return null;

  return (
    <>
      <View style={styles.audioLayer} pointerEvents="none">
        {audioTracks.map((track) => <RemoteAudio key={track.sid} track={track} onPlaybackBlocked={handleAudioPlaybackBlocked} />)}
      </View>
      {visible && minimized && <View style={[styles.miniCall, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Pressable onPress={onRestore} style={styles.miniCallMain}>
          <Ionicons name="videocam" size={18} color={palette.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '800' }}>Jangi group call</Text>
            <Text style={{ color: palette.muted, fontSize: 10 }}>{connectedCount} participants · Tap to return</Text>
          </View>
          <Ionicons name="chevron-up" size={18} color={palette.muted} />
        </Pressable>
        <Pressable onPress={onLeave} style={styles.miniLeave} accessibilityLabel="Leave minimized call">
          <Ionicons name="call" size={18} color="#fff" />
        </Pressable>
      </View>}
      <Modal visible={visible && !minimized} animationType="slide" onRequestClose={onLeave}>
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <View style={[styles.header, { backgroundColor: headerColor }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{call.startedBy === currentUserId && connectedCount < 2 ? 'Calling Jangi members' : 'Jangi group call'}</Text>
            <Text style={styles.subtitle}>{connectedCount} of 3 participants · {connectionState}</Text>
          </View>
          <Pressable onPress={onMinimize} style={styles.close} accessibilityLabel="Minimize call">
            <Ionicons name="chevron-down" size={24} color="#fff" />
          </Pressable>
          <Pressable onPress={onLeave} style={styles.close}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
        </View>
        {!!error && <Text style={[styles.error, { color: palette.danger }]}>{error}</Text>}
        {isConnecting && (
          <View style={styles.connecting}>
            <ActivityIndicator color={palette.accent} />
            <Text style={{ color: palette.muted }}>{String(connectionState).toLowerCase() === 'reconnecting' ? 'Reconnecting to the group call…' : 'Connecting to the group call…'}</Text>
          </View>
        )}
        <ScrollView contentContainerStyle={styles.grid}>
          {participants.map((participant) => (
            <ParticipantTile
              key={participant.identity}
              participant={participant}
              isLocal={participant.identity === currentUserId}
              palette={palette}
            />
          ))}
          {!participants.length && !isConnecting && !error && (
            <Text style={{ color: palette.muted }}>Waiting for call participants…</Text>
          )}
        </ScrollView>
        <CallControls
          palette={palette}
          microphoneEnabled={microphoneEnabled}
          cameraEnabled={cameraEnabled}
          audioPlaybackBlocked={audioPlaybackBlocked}
          connectionState={connectionState}
          onEnableAudio={enableAudioPlayback}
          onMicrophone={toggleMicrophone}
          onCamera={toggleCamera}
          onLeave={onLeave}
          onEnd={onEnd}
          busy={busy}
          call={call}
          currentUserId={currentUserId}
        />
      </View>
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800' },
  subtitle: { color: '#E1F2EE', fontSize: 12 },
  close: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  audioLayer: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  miniCall: { position: 'absolute', zIndex: 1000, elevation: 24, right: 14, bottom: 18, width: 290, minHeight: 62, flexDirection: 'row', alignItems: 'center', borderRadius: 17, borderWidth: 1, padding: 7, shadowColor: '#000', shadowOpacity: 0.24, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  miniCallMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 8, paddingVertical: 6 },
  miniLeave: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 23, backgroundColor: '#D73A49' },
  error: { paddingHorizontal: 16, paddingVertical: 10, textAlign: 'center' },
  connecting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 12 },
  enableAudio: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 9 },
  grid: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 10, padding: 12 },
  tile: { position: 'relative', width: '48%', minHeight: 200, aspectRatio: 1.15, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  video: { position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', backgroundColor: '#111' },
  mirror: { transform: 'scaleX(-1)' },
  cameraOff: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 12 },
  audio: { display: 'none' },
  name: { position: 'absolute', left: 8, bottom: 8, maxWidth: '90%', overflow: 'hidden', borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff', paddingHorizontal: 9, paddingVertical: 5, fontSize: 11, fontWeight: '700' },
  controlsPanel: { gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 22 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  control: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26 },
  leave: { minWidth: 98, height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 25, paddingHorizontal: 14 },
  leaveText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  endCall: { alignSelf: 'center', borderWidth: 1, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 8 },
});
