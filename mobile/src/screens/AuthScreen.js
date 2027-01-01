import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { createPasskey, getPasskeyPlatform, supportsPasskeys } from '../passkeys';
import { signInWithPasskey as authenticateAccountWithPasskey } from '../passkey-flow';
import { useThemeColors } from '../theme';
import { Button, Card, Field, Heading, Screen, useAction } from '../ui';

export default function AuthScreen({ onSignedIn }) {
  const palette = useThemeColors();
  const [joining, setJoining] = useState(false);
  const [passwordMode, setPasswordMode] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(() => (
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.localStorage.getItem('login-phone') || ''
      : ''
  ));
  const [password, setPassword] = useState('');
  const [busy, run] = useAction();

  const updatePhone = (value) => {
    setPhone(value);
    if (Platform.OS === 'web') window.localStorage.setItem('login-phone', value);
  };

  const submitPassword = () => run(async () => {
    const path = joining ? '/auth/register' : '/auth/login';
    const result = await api(path, { method: 'POST', body: { name, phone, password } });
    await onSignedIn(result);
  });

  const signInWithPasskey = () => run(async () => {
    await onSignedIn(await authenticateAccountWithPasskey(phone));
  });

  const recoverPasskey = () => run(async () => {
    if (!supportsPasskeys()) throw new Error('Passkeys are not supported on this device or browser.');
    const { recoveryToken } = await api('/auth/passkeys/recovery', {
      method: 'POST',
      body: { phone, password },
    });
    const { challengeId, options } = await api('/auth/passkeys/recovery/options', {
      method: 'POST',
      body: { platform: getPasskeyPlatform() },
      authToken: recoveryToken,
    });
    const response = await createPasskey(options);
    const result = await api('/auth/passkeys/recovery/verify', {
      method: 'POST',
      authToken: recoveryToken,
      body: { challengeId, response },
    });
    await onSignedIn(result);
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={[styles.hero, { backgroundColor: palette.ink }]}>
          <View style={styles.brandRow}>
            <View style={[styles.brandIcon, { backgroundColor: palette.accent }]}>
              <Ionicons name="shuffle" size={22} color={palette.accentForeground} />
            </View>
            <Text style={[styles.brand, { color: palette.surface }]}>
              VILDASH<Text style={{ color: palette.accent }}> NETWORK</Text>
            </Text>
          </View>
          <Text style={[styles.heroTitle, { color: palette.surface }]}>{joining ? 'Start your Jangi journey' : 'Welcome back'}</Text>
          <Text style={[styles.heroSubtitle, { color: palette.inkSoft }]}>Save together. Take your turn. Build trust as a community.</Text>
        </View>
        <Card>
          <Heading>{joining ? 'Create your account' : 'Sign in to your account'}</Heading>
          {joining && <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />}
          <Field label="Mobile Money number" value={phone} onChangeText={updatePhone} keyboardType="phone-pad" placeholder="6XXXXXXXX" />
          {joining || passwordMode ? (
            <Field label="Password (8 characters or more)" value={password} onChangeText={setPassword} secureTextEntry />
          ) : null}
          {!joining && !passwordMode && (
            <Button title="Sign in with passkey" onPress={signInWithPasskey} busy={busy} />
          )}
          {joining || passwordMode ? (
            <Button title={joining ? 'Create account' : 'Sign in with password'} onPress={submitPassword} busy={busy} />
          ) : null}
          {!joining && passwordMode && (
            <Button outline title="Recover passkey with password" onPress={recoverPasskey} busy={busy} />
          )}
          <Button
            outline
            title={joining ? 'I already have an account' : passwordMode ? 'Use a passkey' : 'Use password or recover passkey'}
            onPress={() => {
              if (joining) {
                setJoining(false);
                setPasswordMode(false);
              } else {
                setPasswordMode(!passwordMode);
              }
            }}
          />
          {!joining && (
            <Button outline title="Create a new account" onPress={() => {
              setJoining(true);
              setPasswordMode(false);
            }} />
          )}
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { minHeight: 208, padding: 24, borderRadius: 22, justifyContent: 'space-between', gap: 18 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  brand: { fontSize: 13, fontWeight: '800', letterSpacing: 1.1 },
  heroTitle: { fontSize: 27, fontWeight: '800', letterSpacing: -0.5 },
  heroSubtitle: { fontSize: 14, lineHeight: 21, maxWidth: 420 },
});
