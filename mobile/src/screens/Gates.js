// Screens a new member sees before the main app.
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from '../api';
import { Body, Button, Card, Heading, Screen, Title, money, useAction } from '../ui';

export function Pending({ user, refreshUser, signOut }) {
  const [busy, run] = useAction();
  const suspended = user.status === 'suspended';
  return (
    <Screen>
      <View style={{ height: 48 }} />
      <Title>{suspended ? 'Account suspended' : 'Awaiting approval'}</Title>
      <Card>
        <Body>
          {suspended
            ? 'Please contact the administrator.'
            : 'Your account has been created. The administrator must approve it before you can enter.'}
        </Body>
        <Button title="Check again" busy={busy} onPress={() => run(refreshUser)} />
        <Button outline title="Sign out" onPress={signOut} />
      </Card>
    </Screen>
  );
}

export function ChooseName({ onChosen }) {
  // This screen can show outside navigation, so it cannot use useLoad.
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api('/amounts'));
      setError('');
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const [busy, run] = useAction();
  const choose = (plan) => run(async () => onChosen(await api('/me/plan', { method: 'PUT', body: { plan } })));
  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <View style={{ height: 32 }} />
      <Title>Choose your name</Title>
      {data && [['FULL', 'Full name'], ['HALF', 'Half name']].map(([plan, label]) => (
        <Card key={plan}>
          <Heading>{label}</Heading>
          <Body>{money(data[plan])} every round</Body>
          <Button title={`Take ${label.toLowerCase()}`} busy={busy} onPress={() => choose(plan)} />
        </Card>
      ))}
    </Screen>
  );
}
