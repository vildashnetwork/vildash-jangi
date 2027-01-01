import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

export default function ChatVideoCallRoom({ visible, call, palette, headerColor, onLeave }) {
  if (!call) return null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onLeave}>
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <View style={[styles.header, { backgroundColor: headerColor }]}>
          <Text style={styles.title}>Jangi group call</Text>
          <Pressable onPress={onLeave}><Ionicons name="close" size={24} color="#fff" /></Pressable>
        </View>
        <View style={styles.content}>
          <Ionicons name="videocam-outline" size={44} color={palette.accent} />
          <Text style={[styles.heading, { color: palette.ink }]}>Video calls need the mobile app</Text>
          <Text style={{ color: palette.muted, textAlign: 'center' }}>
            This call has {call.participants.length} of 3 members. Join from the installed Android or iOS build to use your camera and microphone.
          </Text>
          <Pressable onPress={onLeave} style={[styles.button, { backgroundColor: palette.danger }]}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>Leave call</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  heading: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  button: { minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, marginTop: 8 },
});
