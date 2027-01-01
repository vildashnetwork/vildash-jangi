import { useHeaderHeight } from '@react-navigation/elements';
import { useEffect, useRef, useState } from 'react';
import {
  FlatList, Image, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { io } from 'socket.io-client';
import { BASE_URL, api, getToken } from '../api';
import { colors } from '../theme';
import { notify } from '../ui';

const merge = (a, b) => [...new Map([...a, ...b].map((m) => [m._id, m])).values()]
  .sort((x, y) => y.createdAt.localeCompare(x.createdAt));

export default function ChatScreen({ user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [online, setOnline] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [chatError, setChatError] = useState('');
  const socket = useRef(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const headerHeight = useHeaderHeight();

  useEffect(() => {
    const s = io(BASE_URL, { auth: { token: getToken() }, transports: ['websocket'] });
    socket.current = s;
    s.on('connect', () => {
      setOnline(true);
      // Fetch after every (re)connect so nothing sent while away is lost.
      api('/messages')
        .then((old) => { setMessages((now) => merge(now, old)); setChatError(''); })
        .catch((error) => setChatError(error.message));
    });
    s.on('disconnect', () => setOnline(false));
    s.on('message', (m) => setMessages((now) => merge(now, [m])));
    return () => s.disconnect();
  }, []);

  const send = () => {
    const value = text.trim();
    if (!value || !online) return;
    setText('');
    socket.current.emit('message', value, (reply) => {
      if (reply?.error) {
        setText(value);
        notify('Not sent', reply.error);
      }
    });
  };

  const sendAttachment = async (asset, kind) => {
    if (!online || uploading) return;
    const fileName = asset.name || asset.fileName || `${kind}-${Date.now()}`;
    const size = asset.size || asset.fileSize;
    if (size && size > 10 * 1024 * 1024) throw new Error('Attachments must be no larger than 10 MB');
    setUploading(true);
    try {
      const resourceType = kind === 'image' ? 'image' : kind === 'voice' ? 'video' : 'raw';
      const signature = await api('/chat/uploads/signature', {
        method: 'POST',
        body: { resourceType },
      });
      const url = `https://api.cloudinary.com/v1_1/${signature.cloudName}/${resourceType}/upload`;
      const fields = {
        api_key: signature.apiKey,
        timestamp: String(signature.timestamp),
        signature: signature.signature,
        public_id: signature.uploadPublicId,
      };
      let uploaded;
      if (Platform.OS === 'web') {
        if (!asset.file) throw new Error('This browser cannot access the selected file');
        const form = new FormData();
        form.append('file', asset.file, fileName);
        Object.entries(fields).forEach(([key, value]) => form.append(key, value));
        const response = await fetch(url, { method: 'POST', body: form });
        uploaded = await response.json();
        if (!response.ok) throw new Error(uploaded.error?.message || 'Cloudinary upload failed');
      } else {
        const response = await FileSystem.uploadAsync(url, asset.uri, {
          fieldName: 'file',
          httpMethod: 'POST',
          mimeType: asset.mimeType || 'application/octet-stream',
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          parameters: fields,
        });
        uploaded = JSON.parse(response.body);
        if (response.status < 200 || response.status >= 300) {
          throw new Error(uploaded.error?.message || 'Cloudinary upload failed');
        }
      }
      if (!uploaded.public_id || !uploaded.secure_url || !uploaded.bytes) {
        throw new Error('Cloudinary returned incomplete upload details');
      }
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Chat did not confirm the attachment')), 20_000);
        socket.current.emit('message', {
          kind,
          publicId: uploaded.public_id,
          url: uploaded.secure_url,
          fileName,
          mimeType: asset.mimeType || uploaded.resource_type,
          sizeBytes: uploaded.bytes,
        }, (reply) => {
          clearTimeout(timeout);
          if (reply?.error) reject(new Error(reply.error));
          else resolve();
        });
      });
    } finally {
      setUploading(false);
    }
  };

  const pickImage = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow photo library access to attach an image');
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!result.canceled) await sendAttachment(result.assets[0], 'image');
    } catch (error) {
      notify('Could not attach image', error.message);
    }
  };

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (!result.canceled) {
        const asset = result.assets[0];
        await sendAttachment({ ...asset, mimeType: asset.mimeType }, asset.mimeType?.startsWith('audio/') ? 'voice' : 'file');
      }
    } catch (error) {
      notify('Could not attach file', error.message);
    }
  };

  const recordVoice = async () => {
    try {
      if (!recording) {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error('Allow microphone access to record a voice message');
        await recorder.prepareToRecordAsync();
        recorder.record();
        setRecording(true);
        return;
      }
      await recorder.stop();
      setRecording(false);
      if (!recorder.uri) throw new Error('No voice recording was created');
      const info = await FileSystem.getInfoAsync(recorder.uri);
      await sendAttachment({
        uri: recorder.uri,
        name: `voice-${Date.now()}.m4a`,
        mimeType: 'audio/mp4',
        size: info.exists ? info.size : 0,
      }, 'voice');
    } catch (error) {
      setRecording(false);
      notify('Could not record voice message', error.message);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={headerHeight}
    >
      {!online && <Text style={styles.offline}>Connecting…</Text>}
      {!!chatError && <Text style={styles.offline}>{chatError}</Text>}
      <FlatList
        inverted
        data={messages}
        keyExtractor={(m) => m._id}
        contentContainerStyle={{ padding: 12, gap: 8 }}
        renderItem={({ item }) => {
          const mine = item.sender?._id === user.id;
          return (
            <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
              {!mine && <Text style={styles.sender}>{item.sender?.name}</Text>}
              {!!item.text && <Text style={{ color: mine ? '#fff' : colors.ink, fontSize: 15 }}>{item.text}</Text>}
              {item.kind === 'image' && (
                <Pressable onPress={() => Linking.openURL(item.attachmentUrl).catch((error) => notify('Could not open image', error.message))}>
                  <Image source={{ uri: item.attachmentUrl }} style={styles.image} resizeMode="cover" />
                </Pressable>
              )}
              {(item.kind === 'file' || item.kind === 'voice') && (
                <Pressable onPress={() => Linking.openURL(item.attachmentUrl).catch((error) => notify('Could not open attachment', error.message))}>
                  <Text style={[styles.attachment, mine && { color: '#fff' }]}>
                    {item.kind === 'voice' ? '▶ Voice message' : `↗ ${item.fileName || 'Open attachment'}`}
                  </Text>
                </Pressable>
              )}
              <Text style={{ color: mine ? '#dbe4ff' : colors.muted, fontSize: 10, alignSelf: 'flex-end' }}>
                {new Date(item.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
          );
        }}
      />
      <View style={styles.bar}>
        <View style={styles.attachments}>
          <Pressable accessibilityRole="button" disabled={!online || uploading} onPress={pickImage} style={styles.attachButton}>
            <Text style={styles.attachLabel}>Photo</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!online || uploading} onPress={pickFile} style={styles.attachButton}>
            <Text style={styles.attachLabel}>File / audio</Text>
          </Pressable>
          {Platform.OS !== 'web' && (
            <Pressable accessibilityRole="button" disabled={!online || uploading} onPress={recordVoice} style={styles.attachButton}>
              <Text style={[styles.attachLabel, recording && { color: colors.danger }]}>{recording ? 'Stop recording' : 'Record voice'}</Text>
            </Pressable>
          )}
        </View>
        <View style={styles.composer}>
          <TextInput style={styles.input} value={text} onChangeText={setText} placeholder="Message the group" maxLength={2000} multiline />
          <Pressable accessibilityRole="button" disabled={!online || uploading} onPress={send} style={[styles.send, (!online || uploading) && { opacity: 0.5 }]}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>{uploading ? 'Uploading…' : 'Send'}</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  offline: { textAlign: 'center', padding: 4, color: colors.warning },
  bubble: { maxWidth: '82%', borderRadius: 10, padding: 10, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.accent },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  sender: { fontWeight: '700', color: colors.accent, fontSize: 12 },
  bar: { gap: 8, padding: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.line },
  attachments: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  attachButton: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.background },
  attachLabel: { color: colors.ink, fontSize: 12, fontWeight: '600' },
  composer: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, maxHeight: 100, borderWidth: 1, borderColor: colors.line, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, color: colors.ink },
  send: { justifyContent: 'center', paddingHorizontal: 18, borderRadius: 8, backgroundColor: colors.ink },
  image: { width: 200, height: 180, borderRadius: 8 },
  attachment: { color: colors.ink, textDecorationLine: 'underline', fontWeight: '600' },
});
