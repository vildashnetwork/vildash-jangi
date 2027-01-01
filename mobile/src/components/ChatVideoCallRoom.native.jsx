import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  registerGlobals,
  useParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/react-native';
import { Track, VideoPresets } from 'livekit-client';

let registered = false;

function ParticipantGrid({ palette }) {
  const participants = useParticipants();
  const cameras = new Map(
    useTracks([Track.Source.Camera])
      .filter(isTrackReference)
      .map((reference) => [reference.participant.identity, reference]),
  );
  return (
    <FlatList
      data={participants}
      key={participants.length > 1 ? 'two-columns' : 'one-column'}
      keyExtractor={(participant) => participant.identity}
      numColumns={participants.length > 1 ? 2 : 1}
      contentContainerStyle={styles.grid}
      columnWrapperStyle={participants.length > 1 ? styles.row : undefined}
      renderItem={({ item }) => {
        const camera = cameras.get(item.identity);
        return (
          <View style={[styles.tile, { backgroundColor: palette.surface }]}>
            {camera
              ? <VideoTrack trackRef={camera} style={StyleSheet.absoluteFill} objectFit="cover" mirror={camera.participant.isLocal} />
              : <View style={styles.cameraOff}>
                <Ionicons name="person-circle-outline" size={54} color={palette.muted} />
                <Text style={{ color: palette.ink, fontWeight: '700' }}>{item.name || item.identity}</Text>
                <Text style={{ color: palette.muted, fontSize: 12 }}>Camera off</Text>
              </View>}
            {camera && <Text style={styles.name}>{item.name || item.identity}{item.isLocal ? ' · You' : ''}</Text>}
          </View>
        );
      }}
      ListEmptyComponent={<View style={styles.loading}><ActivityIndicator color={palette.accent} /><Text style={{ color: palette.muted }}>Connecting to the group call…</Text></View>}
    />
  );
}

function Controls({ palette, call, currentUserId, onLeave, onEnd }) {
  const room = useRoomContext();
  const [microphoneEnabled, setMicrophoneEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = async (device) => {
    setBusy(true);
    setError('');
    try {
      if (device === 'microphone') {
        const enabled = !room.localParticipant.isMicrophoneEnabled;
        await room.localParticipant.setMicrophoneEnabled(enabled);
        setMicrophoneEnabled(enabled);
      } else {
        const enabled = !room.localParticipant.isCameraEnabled;
        await room.localParticipant.setCameraEnabled(enabled);
        setCameraEnabled(enabled);
      }
    } catch (deviceError) {
      setError(deviceError.message || `Unable to change ${device} settings.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[styles.controlsPanel, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      {!!error && <Text style={{ color: palette.danger, textAlign: 'center' }}>{error}</Text>}
      <View style={styles.controls}>
        <Pressable disabled={busy} onPress={() => toggle('microphone')} style={[styles.control, { backgroundColor: microphoneEnabled ? palette.background : palette.danger }]}>
          <Ionicons name={microphoneEnabled ? 'mic' : 'mic-off'} size={21} color={microphoneEnabled ? palette.ink : '#fff'} />
        </Pressable>
        <Pressable disabled={busy} onPress={() => toggle('camera')} style={[styles.control, { backgroundColor: cameraEnabled ? palette.background : palette.danger }]}>
          <Ionicons name={cameraEnabled ? 'videocam' : 'videocam-off'} size={21} color={cameraEnabled ? palette.ink : '#fff'} />
        </Pressable>
        <Pressable onPress={onLeave} style={[styles.leave, { backgroundColor: palette.danger }]}>
          <Ionicons name="call" size={18} color="#fff" /><Text style={styles.leaveText}>Leave</Text>
        </Pressable>
      </View>
      {call.startedBy === currentUserId && <Pressable onPress={onEnd} style={[styles.endCall, { borderColor: palette.danger }]}>
        <Text style={{ color: palette.danger, fontWeight: '800' }}>End call for everyone</Text>
      </Pressable>}
    </View>
  );
}

export default function ChatVideoCallRoom({ visible, minimized = false, serverUrl, token, call, currentUserId, palette, headerColor, onLeave, onEnd, onMinimize, onRestore }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!visible || ready) return;
    try {
      if (!registered) {
        registerGlobals();
        registered = true;
      }
      setReady(true);
    } catch (registerError) {
      setError(registerError.message || 'Install the native development build to use video calls.');
    }
  }, [visible, ready]);
  useEffect(() => {
    if (!ready) return undefined;
    let active = true;
    AudioSession.startAudioSession().catch((audioError) => {
      if (active) setError(audioError.message || 'Unable to start call audio.');
    });
    return () => {
      active = false;
      AudioSession.stopAudioSession().catch((audioError) => console.warn('Unable to stop call audio:', audioError));
    };
  }, [ready]);
  if (!call) return null;
  return (
    <>
    {visible && minimized && <View style={[styles.miniCall, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Pressable onPress={onRestore} style={styles.miniCallMain}>
        <Ionicons name="videocam" size={18} color={palette.accent} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '800' }}>Jangi group call</Text>
          <Text style={{ color: palette.muted, fontSize: 10 }}>{call.participants.length} participants · Tap to return</Text>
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
            <Text style={styles.headerTitle}>{call.startedBy === currentUserId && call.participants.length < 2 ? 'Calling Jangi members' : 'Jangi group call'}</Text>
            <Text style={styles.headerSubtitle}>{call.participants.length} of 3 participants</Text>
          </View>
          <Pressable onPress={onMinimize} style={styles.close} accessibilityLabel="Minimize call"><Ionicons name="chevron-down" size={24} color="#fff" /></Pressable>
          <Pressable onPress={onLeave} style={styles.close}><Ionicons name="close" size={24} color="#fff" /></Pressable>
        </View>
        {!!error && <Text style={{ color: palette.danger, padding: 12 }}>{error}</Text>}
        {ready
          ? <LiveKitRoom
            serverUrl={serverUrl}
            token={token}
            connect={visible}
            audio
            video={{ resolution: VideoPresets.h720.resolution }}
            options={{ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true }}
            onError={(roomError) => setError(roomError.message || 'Unable to connect to the call server.')}
            onMediaDeviceFailure={() => setError('Camera or microphone permission was denied. Check app permissions.')}
          >
            <ParticipantGrid palette={palette} />
            <Controls palette={palette} call={call} currentUserId={currentUserId} onLeave={onLeave} onEnd={onEnd} />
          </LiveKitRoom>
          : <View style={styles.loading}>{error ? <Text style={{ color: palette.danger }}>{error}</Text> : <ActivityIndicator color={palette.accent} />}</View>}
      </View>
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 72, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10 },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  headerSubtitle: { color: '#E1F2EE', fontSize: 12 },
  close: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  miniCall: { position: 'absolute', zIndex: 1000, elevation: 24, right: 14, bottom: 18, width: 290, minHeight: 62, flexDirection: 'row', alignItems: 'center', borderRadius: 17, borderWidth: 1, padding: 7 },
  miniCallMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 8, paddingVertical: 6 },
  miniLeave: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 23, backgroundColor: '#D73A49' },
  grid: { flexGrow: 1, justifyContent: 'center', gap: 8, padding: 10 },
  row: { gap: 8 },
  tile: { flex: 1, aspectRatio: 0.78, minHeight: 190, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  cameraOff: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 12 },
  name: { position: 'absolute', left: 8, bottom: 8, maxWidth: '90%', overflow: 'hidden', borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.65)', color: '#fff', paddingHorizontal: 9, paddingVertical: 5, fontSize: 11, fontWeight: '700' },
  loading: { flex: 1, minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 12 },
  controlsPanel: { gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 22 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  control: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26 },
  leave: { minWidth: 98, height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 25, paddingHorizontal: 14 },
  leaveText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  endCall: { alignSelf: 'center', borderWidth: 1, borderRadius: 99, paddingHorizontal: 16, paddingVertical: 8 },
});
