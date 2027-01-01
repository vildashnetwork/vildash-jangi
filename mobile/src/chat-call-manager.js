import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { io } from 'socket.io-client';
import { api, BASE_URL, getToken } from './api';
import { useThemeColors } from './theme';
import ChatVideoCallRoom from './components/ChatVideoCallRoom';

const ChatCallContext = createContext(null);
const uid = (value) => String(value?._id || value?.id || value || '');
const ringtone = require('../assets/incoming-call.wav');

export function useChatCallManager() {
  const context = useContext(ChatCallContext);
  if (!context) throw new Error('useChatCallManager must be used inside ChatCallProvider.');
  return context;
}

export function ChatCallProvider({ children, user }) {
  const palette = useThemeColors();
  const currentUserId = uid(user?.id || user?._id);
  const socketRef = useRef(null);
  const declinedRoomRef = useRef(null);
  const liveCallRef = useRef(null);
  const callLoadingRef = useRef(false);
  const handledNotificationActionsRef = useRef(new Set());
  const [callState, setCallState] = useState(null);
  const [callConnected, setCallConnected] = useState(false);
  const [callStateReceived, setCallStateReceived] = useState(false);
  const [incomingCall, setIncomingCall] = useState(null);
  const [liveCall, setLiveCall] = useState(null);
  const [callLoading, setCallLoading] = useState(false);
  const [callError, setCallError] = useState('');
  const [minimized, setMinimized] = useState(false);
  const [appActive, setAppActive] = useState(false);
  const player = useAudioPlayer(ringtone);

  liveCallRef.current = liveCall;

  const publishCallActivity = useCallback((appState) => {
    const activeState = typeof appState === 'string' ? appState : AppState.currentState;
    const appIsActive = Platform.OS === 'web'
      ? typeof document === 'undefined' || document.visibilityState === 'visible'
      : activeState === 'active';
    setAppActive(appIsActive);
    socketRef.current?.emit('chat:call:activity', { active: appIsActive });
  }, []);

  useEffect(() => {
    if (!currentUserId || !getToken()) return undefined;
    let active = true;
    const socket = io(`${BASE_URL}/chat`, { autoConnect: false, auth: { token: getToken() }, reconnection: true });
    socketRef.current = socket;
    socket.on('connect', () => {
      if (!active) return;
      setCallConnected(true);
      setCallStateReceived(false);
      setCallError('');
      publishCallActivity();
    });
    socket.on('disconnect', () => {
      if (active) {
        setCallConnected(false);
        setCallStateReceived(false);
      }
    });
    socket.on('connect_error', (error) => {
      if (active) setCallError(error.message || 'Unable to connect to call notifications.');
    });
    socket.on('chat:call:state', (call) => {
      if (!active) return;
      setCallStateReceived(true);
      setCallState(call || null);
      if (!call) {
        setIncomingCall(null);
        setLiveCall(null);
        setMinimized(false);
        declinedRoomRef.current = null;
        return;
      }
      const isParticipant = call.participants?.some((participant) => uid(participant.id || participant._id) === currentUserId);
      if (isParticipant) {
        setIncomingCall(null);
        setLiveCall((current) => current?.call?.roomName === call.roomName ? { ...current, call } : current);
        return;
      }
      setLiveCall((current) => current?.call?.roomName === call.roomName ? null : current);
      if (call.startedBy !== currentUserId && declinedRoomRef.current !== call.roomName) setIncomingCall(call);
    });
    socket.connect();

    const appStateSubscription = AppState.addEventListener('change', publishCallActivity);
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', publishCallActivity);
    return () => {
      active = false;
      appStateSubscription.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', publishCallActivity);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [currentUserId, publishCallActivity]);

  const emitCallAction = useCallback((event, payload) => new Promise((resolve, reject) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      reject(new Error('Reconnect to chat before continuing.'));
      return;
    }
    socket.timeout(10000).emit(event, payload, (timeout, result) => {
      if (timeout) reject(new Error('Call service did not respond. Try again.'));
      else if (!result?.ok) reject(new Error(result?.error || 'The call action could not be completed.'));
      else resolve(result);
    });
  }), []);

  const openCall = useCallback(async () => {
    if (liveCallRef.current) {
      setMinimized(false);
      setCallError('');
      return;
    }
    if (callLoadingRef.current) return;
    if (!callConnected || !callStateReceived) {
      setCallError('Connecting to call service. Try again in a moment.');
      return;
    }
    callLoadingRef.current = true;
    setCallLoading(true);
    setCallError('');
    let joinedCall = callState;
    let startedCall = false;
    let joinedNow = false;
    try {
      if (!joinedCall) {
        const result = await emitCallAction('chat:call:start', {});
        joinedCall = result.call;
        startedCall = true;
      } else {
        const isParticipant = joinedCall.participants?.some((participant) => uid(participant.id || participant._id) === currentUserId);
        if (!isParticipant) {
          const result = await emitCallAction('chat:call:join', { roomName: joinedCall.roomName });
          joinedCall = result.call;
          joinedNow = true;
        }
      }
      const credentials = await api('/chat/calls/token', {
        method: 'POST',
        body: { roomName: joinedCall.roomName },
      });
      setCallState(joinedCall);
      setIncomingCall(null);
      declinedRoomRef.current = null;
      setLiveCall({ ...credentials, call: joinedCall });
      setMinimized(false);
      publishCallActivity();
    } catch (error) {
      if (joinedCall && (startedCall || joinedNow)) {
        try {
          await emitCallAction(startedCall ? 'chat:call:end' : 'chat:call:leave', { roomName: joinedCall.roomName });
        } catch (cleanupError) {
          console.warn('Could not clean up failed call join:', cleanupError.message);
        }
      }
      setCallError(error.message || 'Unable to join the group call.');
    } finally {
      callLoadingRef.current = false;
      setCallLoading(false);
    }
  }, [callConnected, callState, callStateReceived, currentUserId, emitCallAction, publishCallActivity]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const action = url.searchParams.get('incomingCallAction');
    const roomName = url.searchParams.get('roomName');
    if (!roomName || !['answer', 'decline', 'open'].includes(action)) return;
    const actionKey = `${action}:${roomName}`;
    if (handledNotificationActionsRef.current.has(actionKey)) return;

    const clearAction = () => {
      url.searchParams.delete('incomingCallAction');
      url.searchParams.delete('roomName');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    };
    if (action === 'decline') {
      handledNotificationActionsRef.current.add(actionKey);
      declinedRoomRef.current = roomName;
      setIncomingCall((current) => current?.roomName === roomName ? null : current);
      clearAction();
      return;
    }
    if (!callStateReceived) return;
    if (action === 'open') {
      handledNotificationActionsRef.current.add(actionKey);
      clearAction();
      return;
    }
    if (!callConnected) return;
    if (callState?.roomName !== roomName) {
      handledNotificationActionsRef.current.add(actionKey);
      clearAction();
      return;
    }
    handledNotificationActionsRef.current.add(actionKey);
    clearAction();
    void openCall();
  }, [callConnected, callState, callStateReceived, incomingCall, openCall]);

  const closeCall = useCallback(async (endForEveryone = false) => {
    const current = liveCallRef.current;
    if (!current) return;
    setCallError('');
    declinedRoomRef.current = current.call.roomName;
    try {
      await emitCallAction(endForEveryone ? 'chat:call:end' : 'chat:call:leave', { roomName: current.call.roomName });
      setLiveCall(null);
      setMinimized(false);
      publishCallActivity();
    } catch (error) {
      setCallError(error.message || 'Unable to leave the group call.');
    }
  }, [emitCallAction, publishCallActivity]);

  const declineIncomingCall = () => {
    declinedRoomRef.current = incomingCall?.roomName || null;
    setIncomingCall(null);
  };

  const outgoingRinging = Boolean(
    liveCall
    && callState?.roomName === liveCall.call.roomName
    && callState.startedBy === currentUserId
    && callState.participants?.length === 1,
  );
  const shouldRing = appActive && Boolean(incomingCall || outgoingRinging);

  useEffect(() => {
    if (!shouldRing) {
      player.pause();
      return undefined;
    }
    let active = true;
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' })
      .then(() => {
        if (!active) return undefined;
        player.loop = true;
        player.volume = 0.45;
        return player.seekTo(0);
      })
      .then(() => {
        if (active) player.play();
      })
      .catch((error) => console.warn('Unable to play the group call ringtone:', error));
    return () => {
      active = false;
      player.pause();
    };
  }, [player, shouldRing]);

  const value = {
    activeCall: callState,
    callConnected,
    callReady: callConnected && callStateReceived,
    callLoading,
    callError,
    clearCallError: () => setCallError(''),
    liveCall,
    openCall,
    closeCall,
    minimizeCall: () => setMinimized(true),
    restoreCall: () => setMinimized(false),
  };

  const caller = incomingCall?.participants?.find((participant) => uid(participant.id || participant._id) === incomingCall.startedBy);

  return (
    <ChatCallContext.Provider value={value}>
      {children}
      {liveCall && <ChatVideoCallRoom
        visible
        minimized={minimized}
        serverUrl={liveCall.url}
        token={liveCall.token}
        call={liveCall.call}
        currentUserId={currentUserId}
        palette={palette}
        headerColor={palette.accent}
        onLeave={() => closeCall(false)}
        onEnd={() => closeCall(true)}
        onMinimize={() => setMinimized(true)}
        onRestore={() => setMinimized(false)}
      />}
      <Modal visible={Boolean(incomingCall && !liveCall)} transparent animationType="fade" onRequestClose={declineIncomingCall}>
        <View style={styles.backdrop}>
          <View style={[styles.incomingCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={[styles.callIcon, { backgroundColor: palette.accentWash }]}>
              <Ionicons name="videocam" size={27} color={palette.accent} />
            </View>
            <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>
              {caller?.name || 'Jangi member'} is calling
            </Text>
            <Text style={{ color: palette.muted, textAlign: 'center' }}>Join the Jangi group video call.</Text>
            {!!callError && <Text style={{ color: palette.danger, textAlign: 'center', fontSize: 12 }}>{callError}</Text>}
            <View style={styles.incomingActions}>
              <Pressable onPress={declineIncomingCall} style={[styles.incomingButton, { backgroundColor: palette.line }]}>
                <Ionicons name="call" size={18} color={palette.ink} style={{ transform: [{ rotate: '135deg' }] }} />
                <Text style={{ color: palette.ink, fontWeight: '800' }}>Decline</Text>
              </Pressable>
              <Pressable onPress={openCall} disabled={callLoading} style={[styles.incomingButton, { backgroundColor: palette.success }]}>
                {callLoading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="videocam" size={18} color="#fff" />}
                <Text style={{ color: '#fff', fontWeight: '800' }}>{callLoading ? 'Joining…' : 'Join call'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ChatCallContext.Provider>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.56)' },
  incomingCard: { width: '100%', maxWidth: 420, alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 22, padding: 22 },
  callIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29 },
  incomingActions: { width: '100%', flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 4 },
  incomingButton: { minWidth: 126, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 24, paddingHorizontal: 15 },
});
