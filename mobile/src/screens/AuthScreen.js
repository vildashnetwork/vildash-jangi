import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { api } from '../api';
import { colors } from '../theme';
import { Button, Card, Field, Muted, Screen, useAction } from '../ui';

export default function AuthScreen({ onSignedIn }) {
  const [joining, setJoining] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, run] = useAction();

  const submit = () => run(async () => {
    const path = joining ? '/auth/register' : '/auth/login';
    const result = await api(path, { method: 'POST', body: { name, phone, password } });
    await onSignedIn(result);
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={{ paddingVertical: 32, gap: 6 }}>
          <Text style={{ fontSize: 34, fontWeight: '900', color: colors.ink, letterSpacing: -1 }}>
            VILDASH<Text style={{ color: colors.accent }}>.</Text>
          </Text>
          <Muted>Network Jangi. Save together, collect in turn.</Muted>
        </View>
        <Card>
          {joining && <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />}
          <Field label="Mobile Money number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="6XXXXXXXX" />
          <Field label="Password (8 characters or more)" value={password} onChangeText={setPassword} secureTextEntry />
          <Button title={joining ? 'Create account' : 'Sign in'} onPress={submit} busy={busy} />
          <Button outline title={joining ? 'I already have an account' : 'Create a new account'} onPress={() => setJoining(!joining)} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
