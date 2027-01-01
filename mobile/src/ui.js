import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { colors } from './theme';

export const money = (n) => `${Number(n || 0).toLocaleString('fr-FR')} FCFA`;
export const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const planName = (p) => (p === 'FULL' ? 'Full name' : p === 'HALF' ? 'Half name' : 'Not chosen');

export function notify(title, message) {
  if (Platform.OS === 'web') window.alert(`${title}\n${message || ''}`);
  else Alert.alert(title, message);
}

export function confirm(title, message, action) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) action();
    return;
  }
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: action }]);
}

/** Loads data each time the screen is opened. */
export function useLoad(loader) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await loader());
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return { data, error, loading, reload };
}

/** Runs one action at a time, shows errors, and blocks double taps. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      notify('Could not complete', e.message);
    } finally {
      setBusy(false);
    }
  };
  return [busy, run];
}

export function Screen({ children, loading, onRefresh, error }) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh && <RefreshControl refreshing={!!loading} onRefresh={onRefresh} />}
    >
      {!!error && <Text style={styles.error}>{error}</Text>}
      {children}
    </ScrollView>
  );
}

export const Title = ({ children }) => <Text style={styles.title}>{children}</Text>;
export const Heading = ({ children }) => <Text style={styles.heading}>{children}</Text>;
export const Muted = ({ children }) => <Text style={styles.muted}>{children}</Text>;
export const Body = ({ children }) => <Text style={styles.body}>{children}</Text>;
export const Card = ({ children, dark }) => <View style={[styles.card, dark && styles.dark]}>{children}</View>;

export function Stat({ label, value }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

export function Badge({ status }) {
  const color = ['success', 'approved', 'active'].includes(status) ? colors.success
    : ['failed', 'suspended'].includes(status) ? colors.danger : colors.warning;
  return <Text style={[styles.badge, { color, borderColor: color }]}>{status.toUpperCase()}</Text>;
}

export function Button({ title, onPress, busy, outline, danger }) {
  const tint = danger ? colors.danger : colors.accent;
  const foreground = danger ? '#fff' : colors.accentForeground;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.button, { borderColor: tint, backgroundColor: outline ? 'transparent' : tint }, busy && { opacity: 0.6 }]}
    >
      {busy ? <ActivityIndicator color={outline ? tint : foreground} />
        : <Text style={[styles.buttonText, { color: outline ? tint : foreground }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.muted}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor={colors.muted} {...props} />
    </View>
  );
}

export function Choice({ options, value, onChange }) {
  return (
    <View style={styles.choices}>
      {options.map(([key, label]) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityState={{ selected: value === key }}
          onPress={() => onChange(key)}
          style={[styles.choice, value === key && styles.chosen]}
        >
          <Text style={{ color: value === key ? '#fff' : colors.ink, fontWeight: '600' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  title: { fontSize: 24, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  heading: { fontSize: 16, fontWeight: '700', color: colors.ink },
  muted: { fontSize: 13, color: colors.muted },
  body: { fontSize: 15, color: colors.ink, lineHeight: 21 },
  card: { backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 10 },
  dark: { borderColor: colors.accent, borderWidth: 2 },
  stat: { flexGrow: 1, minWidth: '45%', backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.line, padding: 12 },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.ink },
  badge: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '700', borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  button: { borderWidth: 1.5, borderRadius: 8, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 12, fontSize: 16, color: colors.ink, backgroundColor: colors.surface },
  choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  choice: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  chosen: { backgroundColor: colors.ink, borderColor: colors.ink },
  error: { color: colors.danger, fontWeight: '600' },
});
