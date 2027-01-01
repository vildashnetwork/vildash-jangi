import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { colors, useThemeColors } from './theme';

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
  const palette = useThemeColors();
  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh && <RefreshControl refreshing={!!loading} onRefresh={onRefresh} />}
    >
      {!!error && <Text style={[styles.error, { color: palette.danger, backgroundColor: palette.surface }]}>{error}</Text>}
      {children}
    </ScrollView>
  );
}

export const Title = ({ children }) => {
  const palette = useThemeColors();
  return <Text style={[styles.title, { color: palette.ink }]}>{children}</Text>;
};
export const Heading = ({ children }) => {
  const palette = useThemeColors();
  return <Text style={[styles.heading, { color: palette.ink }]}>{children}</Text>;
};
export const Muted = ({ children, style }) => {
  const palette = useThemeColors();
  return <Text style={[styles.muted, { color: palette.muted }, style]}>{children}</Text>;
};
export const Body = ({ children, style }) => {
  const palette = useThemeColors();
  return <Text style={[styles.body, { color: palette.ink }, style]}>{children}</Text>;
};
export const Card = ({ children, dark }) => {
  const palette = useThemeColors();
  return (
    <View style={[
      styles.card,
      { backgroundColor: dark ? palette.accentWash : palette.surface, borderColor: dark ? palette.accent : palette.line },
    ]}>
      {children}
    </View>
  );
};

export function Stat({ label, value }) {
  const palette = useThemeColors();
  return (
    <View style={[styles.stat, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Text style={[styles.muted, { color: palette.muted }]}>{label}</Text>
      <Text style={[styles.statValue, { color: palette.ink }]}>{value}</Text>
    </View>
  );
}

export function Badge({ status }) {
  const palette = useThemeColors();
  const color = ['success', 'approved', 'active'].includes(status) ? palette.success
    : ['failed', 'suspended'].includes(status) ? palette.danger
      : status === 'archived' ? palette.muted : palette.warning;
  return <Text style={[styles.badge, { color, borderColor: color }]}>{status.toUpperCase()}</Text>;
}

export function Button({ title, onPress, busy, outline, danger }) {
  const palette = useThemeColors();
  const tint = danger ? palette.danger : palette.accent;
  const foreground = danger ? '#fff' : palette.accentForeground;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[
        styles.button,
        { borderColor: outline ? palette.line : tint, backgroundColor: outline ? palette.surface : tint },
        busy && { opacity: 0.6 },
      ]}
    >
      {busy ? <ActivityIndicator color={outline ? tint : foreground} />
        : <Text style={[styles.buttonText, { color: outline ? tint : foreground }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }) {
  const palette = useThemeColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={[styles.muted, { color: palette.muted }]}>{label}</Text>
      <TextInput
        style={[styles.input, { color: palette.ink, backgroundColor: palette.background, borderColor: palette.line }]}
        placeholderTextColor={palette.muted}
        {...props}
      />
    </View>
  );
}

export function Choice({ options, value, onChange }) {
  const palette = useThemeColors();
  return (
    <View style={styles.choices}>
      {options.map(([key, label]) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityState={{ selected: value === key }}
          onPress={() => onChange(key)}
          style={[
            styles.choice,
            { backgroundColor: palette.surface, borderColor: palette.line },
            value === key && { backgroundColor: palette.ink, borderColor: palette.ink },
          ]}
        >
          <Text style={{ color: value === key ? palette.surface : palette.ink, fontWeight: '600' }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 920, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 22, gap: 16, paddingBottom: 56 },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink, letterSpacing: -0.7 },
  heading: { fontSize: 17, fontWeight: '700', color: colors.ink, letterSpacing: -0.2 },
  muted: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  body: { fontSize: 15, color: colors.ink, lineHeight: 21 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    gap: 12,
    shadowColor: '#153A47',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.045,
    shadowRadius: 12,
    elevation: 2,
  },
  dark: { borderColor: colors.accent, backgroundColor: colors.accentWash },
  stat: { flexGrow: 1, minWidth: '45%', backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 7 },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.ink },
  badge: { alignSelf: 'flex-start', fontSize: 10, letterSpacing: 0.5, fontWeight: '800', borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4, overflow: 'hidden' },
  button: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.ink, backgroundColor: '#FAFCFC' },
  choices: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  choice: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  error: { color: colors.danger, fontWeight: '600', backgroundColor: '#FEF3F2', borderRadius: 10, padding: 12 },
});
