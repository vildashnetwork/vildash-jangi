import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, Dimensions, FlatList, Image, ImageBackground, KeyboardAvoidingView, Linking, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { VideoView, useVideoPlayer } from 'expo-video';
import { io } from 'socket.io-client';
import { BASE_URL, api, getToken } from '../api';
import { useThemeColors } from '../theme';
import {
  getWebPushSubscriptionEndpoint, registerPushNotifications, registerWebPushNotifications,
  unsubscribeWebPushNotifications,
} from '../notifications';
import ChatVideoCallRoom from '../components/ChatVideoCallRoom';

const REACTIONS = ['❤️', '😂', '👍', '😮', '😢', '🙏'];
const PRESETS = [
  { id: 'classic', label: 'Jangi Green', color: '#008069' },
  { id: 'lagoon', label: 'Lagoon', color: '#128C7E' },
  { id: 'violet', label: 'Violet', color: '#7C5CE7' },
  { id: 'sunset', label: 'Sunset', color: '#E5743B' },
];
const uid = (value) => String(value?._id || value?.id || value || '');
const merge = (current, incoming) => [...new Map([...current, ...incoming].map((message) => [message._id, message])).values()]
  .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
const dateLabel = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};
const timeLabel = (value) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function VideoMedia({ url, style }) {
  const player = useVideoPlayer(url);
  return <VideoView player={player} style={style} nativeControls contentFit="contain" />;
}

function LinkPreview({ url, palette, onOpen }) {
  const [preview, setPreview] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    setPreview(null);
    setUnavailable(false);
    api('/chat/link-preview', { method: 'POST', body: { url } })
      .then(({ preview: result }) => { if (active) setPreview(result); })
      .catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [url]);
  let host = url;
  try { host = new URL(url).hostname; } catch {}
  return (
    <Pressable onPress={onOpen} style={[styles.link, { borderColor: palette.line, backgroundColor: palette.surface }]}>
      {preview?.image ? <Image source={{ uri: preview.image }} style={styles.linkImage} resizeMode="cover" /> : null}
      <View style={{ padding: 9, gap: 3 }}>
        <Text style={{ color: palette.accent, fontSize: 11, fontWeight: '700' }}>{preview?.siteName || host}</Text>
        <Text numberOfLines={2} style={{ color: palette.ink, fontWeight: '700' }}>{preview?.title || (unavailable ? 'Preview unavailable · open link' : 'Open shared link')}</Text>
        {!!preview?.description && <Text numberOfLines={2} style={{ color: palette.muted, fontSize: 11 }}>{preview.description}</Text>}
      </View>
    </Pressable>
  );
}

export default function ChatScreen({ user }) {
  const palette = useThemeColors();
  const isFocused = useIsFocused();
  const headerHeight = useHeaderHeight();
  const listRef = useRef(null);
  const socket = useRef(null);
  const focused = useRef(isFocused);
  const nearBottom = useRef(true);
  const currentUserId = uid(user?.id || user?._id);
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [onlineMembers, setOnlineMembers] = useState([]);
  const [typingMembers, setTypingMembers] = useState([]);
  const [text, setText] = useState('');
  const [mentionSearch, setMentionSearch] = useState(null);
  const [connection, setConnection] = useState('connecting');
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [showMembers, setShowMembers] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [sharedMedia, setSharedMedia] = useState([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [appearance, setAppearance] = useState({ preset: 'classic', backgroundImage: null });
  const [showAppearance, setShowAppearance] = useState(false);
  const [showChatSettings, setShowChatSettings] = useState(false);
  const [chatNotificationsEnabled, setChatNotificationsEnabled] = useState(true);
  const [chatNotificationsRegistered, setChatNotificationsRegistered] = useState(false);
  const [notificationToggleBusy, setNotificationToggleBusy] = useState(false);
  const [notificationTestBusy, setNotificationTestBusy] = useState(false);
  const [notificationTestStatus, setNotificationTestStatus] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [mediaCursor, setMediaCursor] = useState(null);
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [viewerItems, setViewerItems] = useState([]);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerZoomed, setViewerZoomed] = useState(false);
  const [readersMessage, setReadersMessage] = useState(null);
  const [memberSummary, setMemberSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [activeCall, setActiveCall] = useState(null);
  const [callRoom, setCallRoom] = useState(null);
  const [callLoading, setCallLoading] = useState(false);
  const [pollVisible, setPollVisible] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [multipleVotes, setMultipleVotes] = useState(false);
  const [highlightedId, setHighlightedId] = useState(null);
  const isAdmin = user?.role === 'admin';
  const presetColor = PRESETS.find((item) => item.id === appearance.preset)?.color || PRESETS[0].color;
  const headerColor = appearance.preset === 'classic' ? presetColor : presetColor;
  const ownBubble = palette.accentWash;

  useEffect(() => {
    focused.current = isFocused;
    if (socket.current?.connected) {
      socket.current.emit('chat:activity', { active: isFocused && AppState.currentState === 'active' });
    }
  }, [isFocused]);

  const loadHistory = async (before) => {
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    return api(`/chat/messages${query}`);
  };

  useEffect(() => {
    let active = true;
    const s = io(`${BASE_URL}/chat`, { autoConnect: false, auth: { token: getToken() }, reconnection: true });
    socket.current = s;
    Promise.all([loadHistory(), api('/chat/members'), api('/chat/appearance')])
      .then(([history, directory, savedAppearance]) => {
        if (!active) return;
        setMessages(history.messages || []);
        setHasMore(Boolean(history.hasMore));
        setCursor(history.nextCursor || null);
        setMembers(directory.members || []);
        setAppearance(savedAppearance || { preset: 'classic', backgroundImage: null });
        const unreadIds = (history.messages || [])
          .filter((message) => uid(message.member?.id) !== currentUserId)
          .map((message) => message._id);
        if (unreadIds.length) s.once('connect', () => s.emit('chat:read', { messageIds: unreadIds }));
        s.connect();
        requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: false }));
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    s.on('connect', () => {
      if (!active) return;
      setConnection('live');
      setError('');
      s.emit('chat:activity', { active: focused.current && AppState.currentState === 'active' });
    });
    s.on('disconnect', () => { if (active) { setConnection('reconnecting'); setTypingMembers([]); } });
    s.on('connect_error', (connectError) => {
      if (!active) return;
      setConnection('offline');
      setError(connectError.message === 'Membership not approved' ? 'Your account is not approved to use group chat.' : 'Chat connection failed. Check your connection and try again.');
    });
    s.on('chat:presence', (online) => { if (active) setOnlineMembers(online || []); });
    s.on('chat:last-seen:update', ({ memberId, lastSeenAt }) => {
      if (active) setMembers((current) => current.map((member) => uid(member.id) === uid(memberId) ? { ...member, lastSeenAt } : member));
    });
    s.on('chat:typing:update', (update) => {
      if (!active || uid(update.userId) === currentUserId) return;
      setTypingMembers((current) => update.typing
        ? current.some((member) => uid(member.userId) === uid(update.userId)) ? current : [...current, update]
        : current.filter((member) => uid(member.userId) !== uid(update.userId)));
    });
    s.on('chat:message:new', (message) => {
      if (!active) return;
      setMessages((current) => merge(current, [message]));
      if (uid(message.member?.id) !== currentUserId) s.emit('chat:read', { messageIds: [message._id] });
      if (nearBottom.current) requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
    });
    s.on('chat:message:update', (message) => {
      if (active) setMessages((current) => current.map((item) => item._id === message._id ? message : item));
    });
    s.on('chat:message:hidden', ({ messageId }) => {
      if (active) setMessages((current) => current.filter((item) => item._id !== messageId));
    });
    s.on('chat:read:update', ({ memberId, messageIds, readAt }) => {
      if (!active) return;
      const readIds = new Set(messageIds || []);
      setMessages((current) => current.map((item) => readIds.has(item._id)
        ? {
          ...item,
          readBy: [...new Set([...(item.readBy || []).map(uid), uid(memberId)])],
          readReceipts: [
            ...(item.readReceipts || []).filter((receipt) => uid(receipt.memberId) !== uid(memberId)),
            { memberId: uid(memberId), readAt },
          ],
        }
        : item));
    });
    s.on('chat:appearance:update', (saved) => { if (active) setAppearance(saved); });
    s.on('chat:call:state', (call) => {
      if (!active) return;
      setActiveCall(call || null);
      setCallRoom((current) => {
        if (!call) {
          if (current) s.emit('chat:call:activity', { active: false });
          return null;
        }
        return current?.call?.roomName === call.roomName ? { ...current, call } : current;
      });
    });
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (s.connected) s.emit('chat:activity', { active: focused.current && state === 'active' });
    });
    return () => {
      active = false;
      appStateSubscription.remove();
      s.disconnect();
      socket.current = null;
    };
  }, [currentUserId]);

  const runAction = (event, payload) => new Promise((resolve, reject) => {
    if (!socket.current?.connected) return reject(new Error('Reconnect to chat before continuing.'));
    socket.current.timeout(10000).emit(event, payload, (timeout, result) => {
      if (timeout) reject(new Error('Chat did not respond. Try again.'));
      else if (!result?.ok) reject(new Error(result?.error || 'Chat action could not be completed.'));
      else resolve(result);
    });
  });

  const joinOrStartCall = async () => {
    if (callLoading) return;
    setCallLoading(true);
    setError('');
    let joinedCall = null;
    try {
      const event = activeCall ? 'chat:call:join' : 'chat:call:start';
      const result = await runAction(event, activeCall ? { roomName: activeCall.roomName } : {});
      joinedCall = result.call;
      const credentials = await api('/chat/calls/token', {
        method: 'POST',
        body: { roomName: joinedCall.roomName },
      });
      setActiveCall(joinedCall);
      setCallRoom({ ...credentials, call: joinedCall });
      socket.current?.emit('chat:call:activity', { active: true });
    } catch (callError) {
      if (joinedCall) {
        await runAction('chat:call:leave', { roomName: joinedCall.roomName }).catch(() => {});
      }
      setError(callError.message || 'Unable to join the group call.');
    } finally {
      setCallLoading(false);
    }
  };

  const leaveCall = async () => {
    if (!callRoom) return;
    try { await runAction('chat:call:leave', { roomName: callRoom.call.roomName }); }
    catch (callError) { setError(callError.message); }
    finally {
      socket.current?.emit('chat:call:activity', { active: false });
      setCallRoom(null);
    }
  };

  const endCall = async () => {
    if (!callRoom) return;
    try { await runAction('chat:call:end', { roomName: callRoom.call.roomName }); }
    catch (callError) { setError(callError.message); }
    finally {
      socket.current?.emit('chat:call:activity', { active: false });
      setCallRoom(null);
    }
  };

  const openChatSettings = async () => {
    setShowChatSettings(true);
    setNotificationTestStatus('');
    try {
      const result = await api('/notifications/chat');
      setChatNotificationsRegistered(Boolean(result.registered));
      setChatNotificationsEnabled(Boolean(result.registered && result.enabled));
    } catch (settingsError) { setError(settingsError.message); }
  };

  const toggleChatNotifications = async (enabled) => {
    const previous = chatNotificationsEnabled;
    setNotificationToggleBusy(true);
    setChatNotificationsEnabled(enabled);
    try {
      if (Platform.OS === 'web' && enabled) {
        const { publicKey } = await api('/notifications/web-vapid-key');
        const subscription = await registerWebPushNotifications(publicKey);
        await api('/notifications/web-subscription', { method: 'POST', body: subscription });
        setChatNotificationsRegistered(true);
      } else if (Platform.OS === 'web') {
        const endpoint = await getWebPushSubscriptionEndpoint();
        if (endpoint) await api('/notifications/web-subscription', { method: 'DELETE', body: { endpoint } });
        await unsubscribeWebPushNotifications();
        setChatNotificationsRegistered(false);
      } else if (enabled) {
        const token = await registerPushNotifications();
        if (!token) throw new Error('Allow notifications on a physical device and ensure the EAS project ID is configured.');
        await api('/notifications/token', { method: 'POST', body: { token } });
        setChatNotificationsRegistered(true);
      }
      await api('/notifications/chat', { method: 'PUT', body: { enabled } });
    }
    catch (settingsError) {
      setChatNotificationsEnabled(previous);
      setError(settingsError.message);
    } finally {
      setNotificationToggleBusy(false);
    }
  };

  const sendTestNotification = async () => {
    setNotificationTestBusy(true);
    setNotificationTestStatus('');
    try {
      const result = await api('/notifications/chat/test', { method: 'POST', body: {} });
      setNotificationTestStatus(`Test sent to ${result.sent} registered device${result.sent === 1 ? '' : 's'}.`);
    } catch (testError) { setNotificationTestStatus(testError.message); }
    finally { setNotificationTestBusy(false); }
  };

  const loadMemberSummary = async (member) => {
    setShowMembers(false);
    setSummaryLoading(true);
    setMemberSummary({ member, loading: true });
    try {
      const summary = await api(`/chat/members/${encodeURIComponent(uid(member.id))}/jangi-summary`);
      setMemberSummary(summary);
    } catch (summaryError) {
      setMemberSummary({ member, error: summaryError.message });
    } finally { setSummaryLoading(false); }
  };

  const selectMention = (member) => {
    if (!mentionSearch) return;
    setText(`${text.slice(0, mentionSearch.start)}@${member.name} `);
    setMentionSearch(null);
  };

  const sendMessage = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError('');
    try {
      await runAction('chat:message', { text: value, ...(replyingTo ? { replyToId: replyingTo._id } : {}) });
      setText('');
      setMentionSearch(null);
      setReplyingTo(null);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 40);
    } catch (sendError) { setError(sendError.message); }
    finally { setSending(false); }
  };

  const uploadAsset = async (asset, onProgress = () => {}) => {
    const mediaType = asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
    const signature = await api('/chat/uploads/signature', { method: 'POST', body: { resourceType: mediaType } });
    const url = `https://api.cloudinary.com/v1_1/${signature.cloudName}/${mediaType}/upload`;
    const fields = {
      api_key: signature.apiKey,
      timestamp: String(signature.timestamp),
      signature: signature.signature,
      public_id: signature.uploadPublicId,
    };
    let uploaded;
    if (Platform.OS === 'web') {
      if (!asset.file) throw new Error('This browser cannot access the selected media file.');
      const form = new FormData();
      form.append('file', asset.file, asset.fileName || asset.name || 'chat-upload');
      Object.entries(fields).forEach(([key, value]) => form.append(key, value));
      uploaded = await new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', url);
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) onProgress(event.loaded / event.total);
        };
        request.onload = () => {
          let result;
          try { result = JSON.parse(request.responseText); } catch { result = {}; }
          if (request.status < 200 || request.status >= 300) reject(new Error(result.error?.message || 'Media upload failed.'));
          else resolve(result);
        };
        request.onerror = () => reject(new Error('Media upload failed. Check your connection and try again.'));
        request.send(form);
      });
    } else {
      const task = FileSystem.createUploadTask(url, asset.uri, {
        fieldName: 'file',
        httpMethod: 'POST',
        mimeType: asset.mimeType || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        parameters: fields,
      }, ({ totalBytesSent, totalBytesExpectedToSend }) => {
        if (totalBytesExpectedToSend) onProgress(totalBytesSent / totalBytesExpectedToSend);
      });
      const response = await task.uploadAsync();
      try {
        uploaded = JSON.parse(response.body);
      } catch {
        throw new Error('Cloudinary returned an unreadable upload response.');
      }
      if (response.status < 200 || response.status >= 300) {
        throw new Error(uploaded.error?.message || 'Media upload failed.');
      }
    }
    if (!uploaded.public_id || !uploaded.secure_url || !Number.isSafeInteger(uploaded.bytes) || uploaded.bytes < 1) {
      throw new Error('Cloudinary returned incomplete media details.');
    }
    return {
      mediaUrl: uploaded.secure_url,
      mediaType,
      publicId: uploaded.public_id,
      sizeBytes: uploaded.bytes,
      ...(mediaType === 'video' ? {
        thumbnailUrl: uploaded.secure_url
          .replace('/video/upload/', '/video/upload/so_0,w_640,h_640,c_fill/')
          .replace(/\.[^/.]+$/, '.jpg'),
      } : {}),
    };
  };

  const chooseMedia = async () => {
    setError('');
    try {
      const permission = Platform.OS === 'web' ? { granted: true } : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow photo library access to share media.');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 5, quality: 0.9,
      });
      if (result.canceled || !result.assets?.length) return;
      if (result.assets.some((asset) => asset.fileSize > 50 * 1024 * 1024)) throw new Error('Each image or video must be under 50 MB.');
      setUploading(true);
      setUploadProgress(0);
      const media = [];
      const assets = result.assets.slice(0, 5);
      for (const [index, asset] of assets.entries()) {
        media.push(await uploadAsset(asset, (progress) => setUploadProgress(
          Math.floor(((index + progress) / assets.length) * 100),
        )));
      }
      await runAction('chat:message', { text: text.trim(), media, ...(replyingTo ? { replyToId: replyingTo._id } : {}) });
      setText('');
      setMentionSearch(null);
      setReplyingTo(null);
    } catch (uploadError) { setError(uploadError.message); }
    finally { setUploading(false); setUploadProgress(0); }
  };

  const loadEarlier = async () => {
    if (!hasMore || !cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await loadHistory(cursor);
      setMessages((current) => merge(page.messages || [], current));
      setHasMore(Boolean(page.hasMore));
      setCursor(page.nextCursor || null);
    } catch (loadError) { setError(loadError.message); }
    finally { setLoadingOlder(false); }
  };

  const runMessageAction = async (event, payload) => {
    try { await runAction(event, payload); setActionMessage(null); }
    catch (actionError) { setError(actionError.message); }
  };

  const createPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (!question || options.length < 2) { setError('Add a poll question and at least two options.'); return; }
    try {
      await runAction('chat:message', { type: 'poll', poll: { question, options, allowMultiple: multipleVotes } });
      setPollVisible(false); setPollQuestion(''); setPollOptions(['', '']); setMultipleVotes(false); setError('');
    } catch (pollError) { setError(pollError.message); }
  };

  const votePoll = async (message, optionIds) => {
    try { await runAction('chat:poll:vote', { messageId: message._id, optionIds }); }
    catch (voteError) { setError(voteError.message); }
  };

  const loadSharedMedia = async () => {
    setShowMedia(true);
    setMediaLoading(true);
    try {
      const result = await api('/chat/media');
      setSharedMedia(result.media || []);
      setMediaCursor(result.nextCursor || null);
      setMediaHasMore(Boolean(result.hasMore));
    }
    catch (mediaError) { setError(mediaError.message); }
    finally { setMediaLoading(false); }
  };

  const loadOlderSharedMedia = async () => {
    if (!mediaCursor || !mediaHasMore || mediaLoading) return;
    setMediaLoading(true);
    try {
      const result = await api(`/chat/media?before=${encodeURIComponent(mediaCursor)}`);
      setSharedMedia((current) => [...current, ...(result.media || [])]);
      setMediaCursor(result.nextCursor || null);
      setMediaHasMore(Boolean(result.hasMore));
    } catch (mediaError) { setError(mediaError.message); }
    finally { setMediaLoading(false); }
  };

  const openGallery = (item, items) => {
    const list = items.length ? items : [item];
    const index = Math.max(0, list.findIndex((entry) => entry.mediaUrl === item.mediaUrl));
    setViewerItems(list);
    setViewerIndex(index);
  };

  const saveAppearance = async (preset) => {
    try {
      const saved = await api('/chat/appearance', { method: 'PUT', body: { ...appearance, preset } });
      setAppearance(saved);
    } catch (appearanceError) { setError(appearanceError.message); }
  };

  const chooseChatBackground = async () => {
    try {
      const permission = Platform.OS === 'web' ? { granted: true } : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow photo library access to choose a chat background.');
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (result.canceled || !result.assets?.[0]) return;
      setUploading(true);
      setUploadProgress(0);
      const image = await uploadAsset(result.assets[0], (progress) => setUploadProgress(Math.floor(progress * 100)));
      const saved = await api('/chat/appearance', {
        method: 'PUT',
        body: { ...appearance, backgroundImage: image.mediaUrl },
      });
      setAppearance(saved);
    } catch (appearanceError) { setError(appearanceError.message); }
    finally { setUploading(false); setUploadProgress(0); }
  };

  const clearChatBackground = async () => {
    try {
      const saved = await api('/chat/appearance', {
        method: 'PUT',
        body: { ...appearance, backgroundImage: null },
      });
      setAppearance(saved);
    } catch (appearanceError) { setError(appearanceError.message); }
  };

  const openUrl = async (url) => {
    try { await Linking.openURL(url); }
    catch (openError) { setError(openError.message); }
  };

  const typingText = typingMembers.length === 1 ? `${typingMembers[0].name} is typing…`
    : typingMembers.length > 1 ? `${typingMembers.length} members are typing…` : '';
  const onlineIds = new Set(onlineMembers.map((member) => uid(member.id || member._id)));
  const mentionSuggestions = mentionSearch
    ? members.filter((member) => member.name.toLocaleLowerCase().includes(mentionSearch.query.toLocaleLowerCase())).slice(0, 6)
    : [];
  const mediaOnly = messages.flatMap((message) => (message.media || []).map((media) => ({
    ...media, _id: `${message._id}-${media.mediaUrl}`, member: message.member, createdAt: message.createdAt,
  })));

  const renderMessage = ({ item, index }) => {
    const mine = uid(item.member?.id) === currentUserId;
    const previous = messages[index - 1];
    const showDate = !previous || dateLabel(previous.createdAt) !== dateLabel(item.createdAt);
    const seenBy = (item.readBy || []).map(uid).filter((id) => id !== currentUserId).length;
    const recipientCount = Math.max(0, members.length - 1);
    const reactions = Object.entries(item.reactions || {}).reduce((groups, [memberId, emoji]) => {
      groups[emoji] = [...(groups[emoji] || []), memberId];
      return groups;
    }, {});
    const votes = item.poll?.votes || {};
    const voterCount = Object.keys(votes).length;
    const link = item.text?.match(/https?:\/\/[^\s]+/i)?.[0]?.replace(/[),.!;:]+$/, '');
    return (
      <View>
        {showDate && <View style={styles.dateDivider}><Text style={[styles.datePill, { color: palette.muted, backgroundColor: palette.surface }]}>{dateLabel(item.createdAt)}</Text></View>}
        <View style={[styles.messageRow, mine && { justifyContent: 'flex-end' }]}>
          <Pressable onLongPress={() => setActionMessage(item)} delayLongPress={350}
            style={[styles.bubble, mine ? { backgroundColor: ownBubble } : { backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1 }, mine ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 }, highlightedId === item._id && { borderWidth: 2, borderColor: palette.accent }]}>
            {!mine && (!previous || uid(previous.member?.id) !== uid(item.member?.id)) && <Text style={{ color: palette.success, fontWeight: '800', fontSize: 12 }}>{item.member?.name || 'Jangi member'}</Text>}
            {item.deletedAt ? <Text style={{ color: palette.muted, fontStyle: 'italic' }}>This message was deleted</Text> : (
              <>
                {item.replyTo && <Pressable onPress={() => {
                  const target = messages.findIndex((message) => message._id === item.replyTo.messageId);
                  if (target >= 0) { listRef.current?.scrollToIndex({ index: target, animated: true, viewPosition: 0.5 }); setHighlightedId(item.replyTo.messageId); setTimeout(() => setHighlightedId(null), 2000); }
                }} style={[styles.replyPreview, { borderLeftColor: palette.accent, backgroundColor: palette.background }]}>
                  <Text style={{ color: palette.accent, fontWeight: '800', fontSize: 11 }}>{item.replyTo.memberName}</Text>
                  <Text numberOfLines={2} style={{ color: palette.muted, fontSize: 11 }}>{item.replyTo.text || (item.replyTo.hasMedia ? 'Photo or video' : 'Message')}</Text>
                </Pressable>}
                {!!item.text && <Text style={{ color: mine ? palette.ink : palette.ink, fontSize: 14, lineHeight: 20 }}>{item.text}</Text>}
                {link && <LinkPreview url={link} palette={palette} onOpen={() => openUrl(link)} />}
                {item.poll && <View style={{ gap: 8, paddingTop: 4 }}>
                  <Text style={{ color: palette.ink, fontSize: 15, fontWeight: '800' }}>{item.poll.question}</Text>
                  {item.poll.options.map((option) => {
                    const count = Object.values(votes).filter((ids) => ids.includes(option.id)).length;
                    const selected = (votes[currentUserId] || []).includes(option.id);
                    const percentage = voterCount ? Math.round((count / voterCount) * 100) : 0;
                    return <Pressable key={option.id} disabled={Boolean(item.poll.closedAt)}
                      onPress={() => votePoll(item, item.poll.allowMultiple
                        ? selected ? (votes[currentUserId] || []).filter((id) => id !== option.id) : [...(votes[currentUserId] || []), option.id]
                        : [option.id])}
                      style={[styles.pollOption, { borderColor: palette.line }]}>
                      <View style={styles.rowBetween}><Text style={{ color: palette.ink, flex: 1 }}>{selected ? '◉ ' : '○ '}{option.text}</Text><Text style={{ color: palette.muted, fontSize: 11 }}>{count} · {percentage}%</Text></View>
                      <View style={{ height: 4, backgroundColor: palette.line, borderRadius: 4 }}><View style={{ width: `${percentage}%`, height: '100%', backgroundColor: palette.accent, borderRadius: 4 }} /></View>
                    </Pressable>;
                  })}
                  <Text style={{ color: palette.muted, fontSize: 10 }}>{item.poll.closedAt ? 'Poll closed' : `${voterCount} voter${voterCount === 1 ? '' : 's'}${item.poll.allowMultiple ? ' · Choose all that apply' : ''}`}</Text>
                </View>}
                {!!item.media?.length && <View style={styles.mediaGrid}>{item.media.map((asset) => <Pressable key={asset.mediaUrl} onPress={() => openGallery(asset, mediaOnly)}>
                  <View style={[styles.mediaTile, { backgroundColor: palette.background }]}>
                    {asset.mediaType === 'image' ? <Image source={{ uri: asset.mediaUrl }} style={styles.mediaImage} resizeMode="cover" />
                      : <View style={styles.videoPlaceholder}><Ionicons name="play-circle" size={40} color={palette.accent} /><Text style={{ color: palette.ink }}>Video</Text></View>}
                  </View>
                </Pressable>)}</View>}
              </>
            )}
            <View style={styles.messageFooter}><Text style={{ color: palette.muted, fontSize: 10 }}>{timeLabel(item.createdAt)}</Text>{mine && <Pressable onPress={() => setReadersMessage(item)}><Text style={{ color: seenBy ? '#1686B0' : palette.muted, fontSize: 10 }}>✓{seenBy ? '✓' : ''} {seenBy}/{recipientCount}</Text></Pressable>}</View>
            {Object.entries(reactions).length > 0 && <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>{Object.entries(reactions).map(([emoji, ids]) =>
              <Pressable key={emoji} onPress={() => runMessageAction('chat:reaction', { messageId: item._id, emoji })} style={[styles.reactionChip, { backgroundColor: palette.surface }]}><Text>{emoji} {ids.length}</Text></Pressable>)}</View>}
            {item.poll && !item.poll.closedAt && uid(item.member?.id) === currentUserId && <Pressable onPress={() => runMessageAction('chat:poll:close', { messageId: item._id })}><Text style={{ color: palette.accent, fontSize: 11, fontWeight: '700' }}>Close poll</Text></Pressable>}
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: palette.background }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={headerHeight}>
      <View style={[styles.header, { backgroundColor: headerColor }]}>
        <Pressable style={styles.headerGroup} onPress={() => setShowMembers(true)}>
          <View style={styles.groupAvatar}><Ionicons name="people" size={22} color="#fff" /></View>
          <View style={{ flex: 1 }}><Text style={styles.headerTitle}>Jangi members</Text><Text style={styles.headerSubtitle}>{connection === 'live' ? `${onlineMembers.length} online` : connection}</Text></View>
        </Pressable>
        <Pressable style={styles.headerButton} onPress={loadSharedMedia} accessibilityLabel="Shared photos and videos"><Ionicons name="images-outline" size={21} color="#fff" /></Pressable>
        <Pressable style={styles.headerButton} onPress={() => setPollVisible(true)} accessibilityLabel="Create a poll"><Ionicons name="stats-chart-outline" size={20} color="#fff" /></Pressable>
        {isAdmin && <Pressable style={styles.headerButton} onPress={() => setShowAppearance(true)} accessibilityLabel="Chat appearance"><Ionicons name="color-palette-outline" size={20} color="#fff" /></Pressable>}
        <Pressable style={[styles.headerButton, { opacity: callLoading || callRoom ? 0.55 : 1 }]} disabled={callLoading || Boolean(callRoom)} onPress={joinOrStartCall} accessibilityLabel={activeCall ? 'Join group video call' : 'Start group video call'}>
          {callLoading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name={activeCall ? 'videocam' : 'videocam-outline'} size={21} color="#fff" />}
        </Pressable>
        <Pressable style={styles.headerButton} onPress={openChatSettings} accessibilityLabel="Chat settings"><Ionicons name="settings-outline" size={20} color="#fff" /></Pressable>
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator color={palette.accent} /><Text style={{ color: palette.muted }}>Opening group chat…</Text></View> : (
        <>
          {!!error && <Pressable onPress={() => setError('')} style={[styles.errorBanner, { backgroundColor: palette.surface }]}><Text style={{ color: palette.danger }}>{error}  ×</Text></Pressable>}
          <ImageBackground source={appearance.backgroundImage ? { uri: appearance.backgroundImage } : undefined}
            style={{ flex: 1 }} imageStyle={{ opacity: 0.12 }}>
          <FlatList ref={listRef} data={messages} keyExtractor={(item) => item._id} renderItem={renderMessage}
            contentContainerStyle={[styles.messageList, !messages.length && { flexGrow: 1, justifyContent: 'center' }]}
            maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
            keyboardShouldPersistTaps="handled"
            onScroll={(event) => {
              const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
              nearBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 120;
            }}
            scrollEventThrottle={100}
            onContentSizeChange={() => { if (nearBottom.current && !loadingOlder) listRef.current?.scrollToEnd({ animated: false }); }}
            ListHeaderComponent={hasMore ? <Pressable disabled={loadingOlder} onPress={loadEarlier} style={styles.loadEarlier}>
              {loadingOlder ? <ActivityIndicator size="small" color={palette.accent} /> : <Ionicons name="chevron-up" size={16} color={palette.accent} />}
              <Text style={{ color: palette.accent, fontWeight: '700' }}>Load earlier messages</Text>
            </Pressable> : null}
            ListEmptyComponent={<View style={styles.center}><Ionicons name="chatbubbles-outline" size={34} color={palette.muted} /><Text style={{ color: palette.ink, fontWeight: '800' }}>Start the conversation</Text><Text style={{ color: palette.muted }}>Share an update with your Jangi group.</Text></View>}
          />
          </ImageBackground>
          {!!typingText && <Text style={[styles.typing, { color: palette.accent }]}>{typingText}</Text>}
          {mentionSearch && <View style={[styles.mentionSuggestions, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            {mentionSuggestions.map((member) => <Pressable key={uid(member.id)} onPress={() => selectMention(member)} style={[styles.mentionRow, { borderBottomColor: palette.line }]}>
              <View style={[styles.memberAvatar, { backgroundColor: palette.accentWash }]}><Text style={{ color: palette.accent, fontWeight: '800' }}>{member.name?.[0]?.toUpperCase() || 'J'}</Text></View>
              <Text style={{ color: palette.ink, fontWeight: '700', flex: 1 }}>{member.name}</Text>
              <Text style={{ color: onlineIds.has(uid(member.id)) ? palette.success : palette.muted, fontSize: 10 }}>{onlineIds.has(uid(member.id)) ? 'Online' : 'Member'}</Text>
            </Pressable>)}
            {!mentionSuggestions.length && <Text style={{ color: palette.muted, padding: 12, fontSize: 12 }}>No members match that mention.</Text>}
          </View>}
          <View style={[styles.composer, { backgroundColor: palette.background, borderColor: palette.line }]}>
            {replyingTo && <View style={[styles.replyBar, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <View style={{ flex: 1 }}><Text style={{ color: palette.accent, fontSize: 11, fontWeight: '800' }}>Replying to {replyingTo.member?.name}</Text><Text numberOfLines={1} style={{ color: palette.muted, fontSize: 11 }}>{replyingTo.text || 'Media message'}</Text></View>
              <Pressable onPress={() => setReplyingTo(null)}><Ionicons name="close" size={19} color={palette.muted} /></Pressable>
            </View>}
            <View style={styles.composerRow}>
              <Pressable onPress={chooseMedia} disabled={sending || uploading} style={styles.attachButton} accessibilityLabel="Attach photo or video">{uploading ? <Text style={{ color: palette.accent, fontSize: 10 }}>{uploadProgress}%</Text> : <Ionicons name="add" size={25} color={palette.muted} />}</Pressable>
              <TextInput style={[styles.input, { backgroundColor: palette.surface, color: palette.ink }]} value={text}
                onChangeText={(value) => {
                  setText(value);
                  const match = value.match(/(?:^|\s)@([^\n@]*)$/);
                  setMentionSearch(match ? { start: value.length - match[1].length - 1, query: match[1] } : null);
                  socket.current?.emit('chat:typing', { typing: Boolean(value.trim()) });
                }}
                onBlur={() => socket.current?.emit('chat:typing', { typing: false })}
                placeholder="Message everyone…" placeholderTextColor={palette.muted} multiline maxLength={2000} accessibilityLabel="Group chat message" />
              <Pressable onPress={sendMessage} disabled={sending || !text.trim()} style={[styles.sendButton, { backgroundColor: palette.accent, opacity: sending || !text.trim() ? 0.5 : 1 }]}>
                {sending ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="arrow-up" size={22} color="#fff" />}
              </Pressable>
            </View>
            <Text style={{ color: palette.muted, fontSize: 9, textAlign: 'center', marginTop: 4 }}>Share up to 5 photos or videos · Long-press a message for options</Text>
          </View>
        </>
      )}

      <Modal visible={Boolean(actionMessage)} transparent animationType="slide" onRequestClose={() => setActionMessage(null)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setActionMessage(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <Text numberOfLines={2} style={{ color: palette.ink, fontWeight: '700' }}>{actionMessage?.text || 'Message options'}</Text>
            <View style={styles.reactionChoices}>{REACTIONS.map((emoji) => <Pressable key={emoji} onPress={() => runMessageAction('chat:reaction', { messageId: actionMessage._id, emoji })} style={styles.reactionButton}><Text style={{ fontSize: 23 }}>{emoji}</Text></Pressable>)}</View>
            <Pressable style={styles.actionRow} onPress={() => { setReplyingTo(actionMessage); setActionMessage(null); }}><Ionicons name="return-up-back-outline" size={20} color={palette.accent} /><Text style={{ color: palette.ink }}>Reply</Text></Pressable>
            <Pressable style={styles.actionRow} onPress={() => runMessageAction('chat:delete-for-me', { messageId: actionMessage._id })}><Ionicons name="eye-off-outline" size={20} color={palette.muted} /><Text style={{ color: palette.ink }}>Delete for me</Text></Pressable>
            {(uid(actionMessage?.member?.id) === currentUserId || isAdmin) && <Pressable style={styles.actionRow} onPress={() => runMessageAction('chat:delete-for-everyone', { messageId: actionMessage._id })}><Ionicons name="trash-outline" size={20} color={palette.danger} /><Text style={{ color: palette.danger }}>Delete for everyone</Text></Pressable>}
          </View>
        </View>
      </Modal>

      <Modal visible={pollVisible} transparent animationType="slide" onRequestClose={() => setPollVisible(false)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setPollVisible(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface, gap: 10 }]}>
            <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '800' }}>Create a poll</Text>
            <TextInput value={pollQuestion} onChangeText={setPollQuestion} placeholder="Ask a question" placeholderTextColor={palette.muted} style={[styles.input, { backgroundColor: palette.background, color: palette.ink }]} />
            {pollOptions.map((option, index) => <View key={index} style={styles.composerRow}>
              <TextInput value={option} onChangeText={(value) => setPollOptions((current) => current.map((item, i) => i === index ? value : item))} placeholder={`Option ${index + 1}`} placeholderTextColor={palette.muted} style={[styles.input, { backgroundColor: palette.background, color: palette.ink }]} />
              {pollOptions.length > 2 && <Pressable onPress={() => setPollOptions((current) => current.filter((_, i) => i !== index))}><Ionicons name="close-circle" size={21} color={palette.muted} /></Pressable>}
            </View>)}
            {pollOptions.length < 10 && <Pressable onPress={() => setPollOptions((current) => [...current, ''])}><Text style={{ color: palette.accent, fontWeight: '700' }}>＋ Add option</Text></Pressable>}
            <Pressable onPress={() => setMultipleVotes((current) => !current)} style={styles.actionRow}><Ionicons name={multipleVotes ? 'checkbox' : 'square-outline'} size={20} color={palette.accent} /><Text style={{ color: palette.ink }}>Allow multiple answers</Text></Pressable>
            <Pressable onPress={createPoll} style={[styles.primaryAction, { backgroundColor: palette.accent }]}><Text style={{ color: '#fff', fontWeight: '800' }}>Create poll</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={showMembers} transparent animationType="slide" onRequestClose={() => setShowMembers(false)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setShowMembers(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface, maxHeight: '80%' }]}>
            <View style={styles.rowBetween}><View><Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>Jangi members</Text><Text style={{ color: palette.muted }}>{onlineMembers.length} online · {members.length} total</Text></View><Pressable onPress={() => setShowMembers(false)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable></View>
            <FlatList data={[...members].sort((a, b) => Number(onlineIds.has(uid(b.id))) - Number(onlineIds.has(uid(a.id))))} keyExtractor={(member) => uid(member.id)}
              renderItem={({ item }) => <Pressable onPress={() => loadMemberSummary(item)} style={[styles.memberRow, { borderBottomColor: palette.line }]}>
                {item.picture
                  ? <Image source={{ uri: item.picture }} style={styles.memberAvatar} />
                  : <View style={[styles.memberAvatar, { backgroundColor: palette.accentWash }]}><Text style={{ color: palette.accent, fontWeight: '800' }}>{item.name?.[0]?.toUpperCase() || 'J'}</Text></View>}
                <Text style={{ color: palette.ink, flex: 1 }}>{item.name}</Text>
                <View style={[styles.onlineDot, { backgroundColor: onlineIds.has(uid(item.id)) ? '#55C98B' : palette.muted }]} />
                <Text style={{ color: palette.muted, fontSize: 11 }}>{onlineIds.has(uid(item.id)) ? 'Online' : item.lastSeenAt ? `Seen ${new Date(item.lastSeenAt).toLocaleDateString()}` : 'Offline'}</Text>
                <Ionicons name="chevron-forward" size={16} color={palette.muted} />
              </Pressable>}
              ListEmptyComponent={<Text style={{ color: palette.muted, padding: 18 }}>Member list is unavailable.</Text>} />
          </View>
        </View>
      </Modal>

      <Modal visible={showMedia} transparent animationType="slide" onRequestClose={() => setShowMedia(false)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setShowMedia(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface, maxHeight: '84%' }]}>
            <View style={styles.rowBetween}><Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>Shared media</Text><Pressable onPress={() => setShowMedia(false)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable></View>
            <FlatList data={sharedMedia} keyExtractor={(item) => `${item.mediaUrl}-${item.createdAt}`} numColumns={3} contentContainerStyle={{ gap: 5, paddingVertical: 12 }}
              onEndReached={loadOlderSharedMedia} onEndReachedThreshold={0.4}
              renderItem={({ item }) => <Pressable onPress={() => openGallery(item, sharedMedia)} style={[styles.galleryTile, { backgroundColor: palette.background }]}>
                {item.mediaType === 'image' ? <Image source={{ uri: item.mediaUrl }} style={styles.galleryImage} />
                  : item.thumbnailUrl
                    ? <Image source={{ uri: item.thumbnailUrl }} style={styles.galleryImage} />
                    : <Ionicons name="play-circle" size={34} color={palette.accent} />}
              </Pressable>}
              ListFooterComponent={mediaHasMore ? <Pressable disabled={mediaLoading} onPress={loadOlderSharedMedia} style={styles.loadEarlier}>
                {mediaLoading ? <ActivityIndicator size="small" color={palette.accent} /> : <Text style={{ color: palette.accent }}>Load older shared media</Text>}
              </Pressable> : null}
              ListEmptyComponent={<Text style={{ color: palette.muted, padding: 18 }}>No shared photos or videos yet.</Text>} />
          </View>
        </View>
      </Modal>

      <Modal visible={viewerItems.length > 0} transparent animationType="fade" onRequestClose={() => { setViewerItems([]); setViewerZoomed(false); }}>
        <View style={styles.viewerBackdrop}>
          <Pressable style={styles.viewerClose} onPress={() => { setViewerItems([]); setViewerZoomed(false); }}><Ionicons name="close" size={27} color="#fff" /></Pressable>
          <Text style={styles.viewerCounter}>{viewerIndex + 1} / {viewerItems.length}</Text>
          <FlatList
            key={`viewer-${viewerItems.length}`}
            data={viewerItems}
            horizontal
            pagingEnabled
            initialScrollIndex={viewerIndex}
            getItemLayout={(_data, index) => ({ length: Dimensions.get('window').width, offset: Dimensions.get('window').width * index, index })}
            keyExtractor={(item) => item.mediaUrl}
            onMomentumScrollEnd={(event) => {
              const nextIndex = Math.round(event.nativeEvent.contentOffset.x / Dimensions.get('window').width);
              setViewerIndex(nextIndex);
              setViewerZoomed(false);
            }}
            renderItem={({ item }) => <View style={{ width: Dimensions.get('window').width, flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {item.mediaType === 'video'
                ? <VideoMedia url={item.mediaUrl} style={styles.viewerMedia} />
                : <Pressable onPress={() => setViewerZoomed((current) => !current)} style={styles.viewerImageFrame}>
                  <Image source={{ uri: item.mediaUrl }} resizeMode="contain" style={[styles.viewerMedia, viewerZoomed && styles.viewerZoomed]} />
                </Pressable>}
              <Text style={styles.viewerMember}>{item.member?.name || 'Jangi member'} · {dateLabel(item.createdAt)}</Text>
            </View>}
          />
        </View>
      </Modal>

      <Modal visible={showAppearance} transparent animationType="slide" onRequestClose={() => setShowAppearance(false)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setShowAppearance(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <View style={styles.rowBetween}><Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>Group chat appearance</Text><Pressable onPress={() => setShowAppearance(false)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable></View>
            <Text style={{ color: palette.muted }}>Choose a color theme for everyone.</Text>
            {PRESETS.map((preset) => <Pressable key={preset.id} onPress={() => saveAppearance(preset.id)} style={styles.actionRow}><View style={[styles.swatch, { backgroundColor: preset.color }]} /><Text style={{ color: palette.ink, flex: 1 }}>{preset.label}</Text>{appearance.preset === preset.id && <Ionicons name="checkmark-circle" size={20} color={palette.accent} />}</Pressable>)}
            <Pressable onPress={chooseChatBackground} disabled={uploading} style={styles.actionRow}>
              <Ionicons name="image-outline" size={20} color={palette.accent} />
              <Text style={{ color: palette.ink, flex: 1 }}>{uploading ? `Uploading background ${uploadProgress}%` : 'Choose shared background image'}</Text>
              {uploading && <ActivityIndicator size="small" color={palette.accent} />}
            </Pressable>
            {!!appearance.backgroundImage && <Pressable onPress={clearChatBackground} style={styles.actionRow}>
              <Ionicons name="trash-outline" size={20} color={palette.danger} />
              <Text style={{ color: palette.danger }}>Remove shared background</Text>
            </Pressable>}
          </View>
        </View>
      </Modal>

      <Modal visible={showChatSettings} transparent animationType="slide" onRequestClose={() => setShowChatSettings(false)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setShowChatSettings(false)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
            <View style={styles.rowBetween}><Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>Chat notifications</Text><Pressable onPress={() => setShowChatSettings(false)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable></View>
            <Pressable disabled={notificationToggleBusy} onPress={() => toggleChatNotifications(!chatNotificationsEnabled)} style={styles.actionRow}>
              {notificationToggleBusy
                ? <ActivityIndicator size="small" color={palette.accent} />
                : <Ionicons name={chatNotificationsEnabled ? 'notifications' : 'notifications-off'} size={21} color={palette.accent} />}
              <Text style={{ color: palette.ink, flex: 1 }}>Message and call alerts</Text>
              <Ionicons name={chatNotificationsEnabled ? 'checkbox' : 'square-outline'} size={22} color={palette.accent} />
            </Pressable>
            {!chatNotificationsRegistered && <Text style={{ color: palette.warning, fontSize: 12 }}>
              No device is registered yet. Turn alerts on to register this browser or device.
            </Text>}
            <Text style={{ color: palette.muted, fontSize: 12 }}>Alerts are suppressed while you are actively using the chat.</Text>
            <Pressable disabled={!chatNotificationsRegistered || !chatNotificationsEnabled || notificationTestBusy}
              onPress={sendTestNotification} style={[styles.primaryAction, { backgroundColor: palette.accent, opacity: !chatNotificationsRegistered || !chatNotificationsEnabled || notificationTestBusy ? 0.55 : 1 }]}>
              {notificationTestBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>Send test notification</Text>}
            </Pressable>
            {!!notificationTestStatus && <Text style={{ color: notificationTestStatus.includes('sent') ? palette.success : palette.danger, fontSize: 12 }}>{notificationTestStatus}</Text>}
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(readersMessage)} transparent animationType="slide" onRequestClose={() => setReadersMessage(null)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setReadersMessage(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface, maxHeight: '75%' }]}>
            <View style={styles.rowBetween}><Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>Message read by</Text><Pressable onPress={() => setReadersMessage(null)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable></View>
            <Text style={{ color: palette.muted }}>{readersMessage?.text || 'Photo, video, or poll'}</Text>
            <ScrollView>
              {(readersMessage?.readReceipts || []).filter((receipt) => uid(receipt.memberId) !== currentUserId).map((receipt) => {
                const member = members.find((candidate) => uid(candidate.id) === uid(receipt.memberId));
                return <View key={uid(receipt.memberId)} style={styles.actionRow}>
                  <Ionicons name="checkmark-done" size={20} color={palette.success} />
                  <Text style={{ color: palette.ink, flex: 1 }}>{member?.name || 'Jangi member'}</Text>
                  <Text style={{ color: palette.muted, fontSize: 11 }}>{receipt.readAt ? timeLabel(receipt.readAt) : ''}</Text>
                </View>;
              })}
              {!(readersMessage?.readReceipts || []).some((receipt) => uid(receipt.memberId) !== currentUserId)
                && <Text style={{ color: palette.muted, paddingVertical: 12 }}>No one else has read this message yet.</Text>}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(memberSummary)} transparent animationType="slide" onRequestClose={() => setMemberSummary(null)}>
        <View style={styles.modalBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setMemberSummary(null)} />
          <View style={[styles.sheet, { backgroundColor: palette.surface, maxHeight: '85%' }]}>
            <View style={styles.rowBetween}>
              <Text style={{ color: palette.ink, fontWeight: '800', fontSize: 18 }}>{memberSummary?.member?.name || 'Jangi member'}</Text>
              <Pressable onPress={() => setMemberSummary(null)}><Ionicons name="close" size={22} color={palette.muted} /></Pressable>
            </View>
            {(summaryLoading || memberSummary?.loading) && <ActivityIndicator color={palette.accent} />}
            {!!memberSummary?.error && <Text style={{ color: palette.danger }}>{memberSummary.error}</Text>}
            {memberSummary?.cycle && <ScrollView>
              <Text style={{ color: palette.muted }}>{memberSummary.cycle.name} · {memberSummary.cycle.status}</Text>
              <Text style={{ color: palette.ink, marginTop: 8 }}>{memberSummary.isParticipant ? 'Member of this Jangi cycle' : 'Not in the current cycle'}</Text>
              {memberSummary.draw && <Text style={{ color: palette.ink, marginTop: 6 }}>Payout position: {memberSummary.draw.position} {memberSummary.draw.finalized ? '· confirmed' : '· not confirmed'}</Text>}
              {memberSummary.visibility?.contributions && <>
                <Text style={[styles.summaryHeading, { color: palette.ink }]}>Monthly contributions</Text>
                {(memberSummary.contributions || []).map((contribution) => <View key={contribution.month} style={styles.summaryRow}>
                  <Text style={{ color: palette.ink, flex: 1 }}>{contribution.month}</Text>
                  <Text style={{ color: palette.muted }}>{contribution.status} · {Number(contribution.expectedAmount || 0).toLocaleString()} XAF</Text>
                </View>)}
              </>}
              {memberSummary.visibility?.payouts && <>
                <Text style={[styles.summaryHeading, { color: palette.ink }]}>Payouts</Text>
                {(memberSummary.payouts || []).map((payout) => <Text key={payout.position} style={{ color: palette.muted, paddingVertical: 3 }}>
                  Position {payout.position} · {Number(payout.amount || 0).toLocaleString()} XAF · {payout.status}
                </Text>)}
              </>}
              {memberSummary.savings && <Text style={{ color: palette.ink, marginTop: 10 }}>Savings balance: {Number(memberSummary.savings.balance || 0).toLocaleString()} XAF</Text>}
            </ScrollView>}
            {memberSummary && !memberSummary.cycle && !memberSummary.loading && !memberSummary.error && <Text style={{ color: palette.muted }}>There is no current Jangi cycle.</Text>}
          </View>
        </View>
      </Modal>

      <ChatVideoCallRoom
        visible={Boolean(callRoom)}
        serverUrl={callRoom?.url}
        token={callRoom?.token}
        call={callRoom?.call}
        currentUserId={currentUserId}
        palette={palette}
        headerColor={headerColor}
        onLeave={leaveCall}
        onEnd={endCall}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 7 },
  headerGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 5 },
  groupAvatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  headerTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  headerSubtitle: { color: '#E1F2EE', fontSize: 11, marginTop: 2 },
  headerButton: { width: 39, height: 42, alignItems: 'center', justifyContent: 'center' },
  messageList: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 12 },
  dateDivider: { alignItems: 'center', marginVertical: 10 },
  datePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, fontSize: 10, overflow: 'hidden' },
  messageRow: { flexDirection: 'row', marginBottom: 5 },
  bubble: { maxWidth: '84%', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7, gap: 5 },
  messageFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7 },
  replyPreview: { borderLeftWidth: 3, padding: 7, gap: 3, borderRadius: 5 },
  mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, paddingTop: 3 },
  mediaTile: { width: 190, height: 138, borderRadius: 9, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  mediaImage: { width: '100%', height: '100%' },
  videoPlaceholder: { alignItems: 'center', gap: 3 },
  link: { width: 210, borderWidth: 1, borderRadius: 9, overflow: 'hidden' },
  linkImage: { width: '100%', height: 100 },
  pollOption: { padding: 8, borderWidth: 1, borderRadius: 9, gap: 5 },
  reactionChip: { borderRadius: 20, paddingHorizontal: 7, paddingVertical: 2 },
  typing: { paddingHorizontal: 14, paddingVertical: 4, fontSize: 11, fontWeight: '700' },
  composer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 7 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  attachButton: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 42, maxHeight: 110, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  replyBar: { flexDirection: 'row', alignItems: 'center', borderLeftWidth: 3, borderWidth: 1, borderRadius: 9, padding: 8, marginBottom: 7 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  errorBanner: { padding: 8, alignItems: 'center' },
  loadEarlier: { alignSelf: 'center', minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.48)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 24, gap: 8 },
  reactionChoices: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
  reactionButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  actionRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  primaryAction: { minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  memberRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  memberAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  mentionSuggestions: { maxHeight: 220, borderWidth: 1, borderRadius: 12, marginHorizontal: 10, marginBottom: 6, overflow: 'hidden' },
  mentionRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  onlineDot: { width: 7, height: 7, borderRadius: 4 },
  galleryTile: { width: '31%', aspectRatio: 1, margin: '1%', alignItems: 'center', justifyContent: 'center', borderRadius: 8, overflow: 'hidden' },
  galleryImage: { width: '100%', height: '100%' },
  swatch: { width: 22, height: 22, borderRadius: 11 },
  viewerBackdrop: { flex: 1, backgroundColor: '#05090D' },
  viewerClose: { position: 'absolute', zIndex: 2, top: 16, left: 16, width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)' },
  viewerCounter: { position: 'absolute', zIndex: 2, top: 27, right: 18, color: '#fff', fontSize: 13, fontWeight: '700' },
  viewerMedia: { width: '100%', height: '82%' },
  viewerImageFrame: { width: '100%', flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  viewerZoomed: { transform: [{ scale: 1.8 }] },
  viewerMember: { position: 'absolute', bottom: 18, color: '#fff', backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, fontSize: 12 },
  summaryHeading: { fontWeight: '800', fontSize: 15, marginTop: 16, marginBottom: 5 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DCE6E8' },
});
