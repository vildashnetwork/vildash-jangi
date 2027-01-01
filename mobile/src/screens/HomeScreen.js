import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../api';
import {
  Badge, Body, Button, Card, Choice, Field, Heading, Muted, Screen, Title,
  confirm, day, money, notify, planName, useAction, useLoad,
} from '../ui';

const load = async () => {
  const [cycles, payments, news] = await Promise.all([api('/cycles'), api('/payments/mine'), api('/announcements')]);
  return { cycles, payments, news };
};

function CycleCard({ cycle, user, reload }) {
  const [phone, setPhone] = useState(user.phone);
  const [service, setService] = useState('MTN');
  const [busy, run] = useAction();
  const { me, nextDue } = cycle;
  const post = (path, body) => run(async () => {
    await api(`/cycles/${cycle.id}${path}`, { method: 'POST', body });
    await reload();
  });

  const pay = () => confirm('Confirm payment', `${money(nextDue.amount)} from ${phone} (${service})`, () => run(async () => {
    const payment = await api(`/cycles/${cycle.id}/pay`, { method: 'POST', body: { phone, service } });
    notify(
      payment.status === 'success' ? 'Payment received' : payment.status === 'failed' ? 'Payment failed' : 'Payment pending',
      payment.status === 'pending' ? 'Approve the request on your phone. Do not pay twice.' : `Round ${payment.round}`,
    );
    await reload();
  }));

  return (
    <Card dark={cycle.status === 'active'}>
      <Heading>{cycle.name}</Heading>
      <Badge status={cycle.status} />
      <Muted>{cycle.frequency} · starts {day(cycle.startDate)} · {cycle.members.length} members</Muted>

      {cycle.status === 'open' && !me && (
        <Button title={`Join with ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}
      {cycle.status === 'open' && me && <Body>You have joined with a {planName(me.plan).toLowerCase()}. Waiting for the start.</Body>}

      {cycle.status === 'open' && me && user.plan !== me.plan && (
        <Button outline title={`Switch to ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}

      {me && cycle.status !== 'open' && (
        <>
          <Body>{planName(me.plan)} · paid {me.paidRounds} of {cycle.turns} rounds</Body>
          <Body>You collect {money(me.payout)}{me.position ? ` at turn ${me.position}` : ''}</Body>
        </>
      )}

      {cycle.status === 'active' && me && !me.position && (
        <Button title="Play: draw my turn" busy={busy} onPress={() => post('/draw')} />
      )}
      {cycle.status === 'active' && me?.position && !me.locked && (
        <>
          <Muted>Keep turn {me.position}, or shuffle one last time.</Muted>
          <Button title={`Keep turn ${me.position}`} busy={busy} onPress={() => post('/keep')} />
          <Button outline title="Shuffle again" busy={busy} onPress={() => post('/draw')} />
        </>
      )}

      {cycle.status === 'active' && nextDue && (
        <>
          <Heading>Round {nextDue.round}: {money(nextDue.amount)}</Heading>
          <Muted>Due {day(nextDue.date)}</Muted>
          <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
          <Field label="Paying number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Button title="Pay now" busy={busy} onPress={pay} />
        </>
      )}

      {cycle.status !== 'open' && (
        <View style={{ gap: 4 }}>
          <Heading>Turn order</Heading>
          {[...cycle.members].sort((a, b) => (a.position || 999) - (b.position || 999)).map((m) => (
            <Muted key={m.id}>
              {m.position ? `${m.position}.` : 'Not drawn:'} {m.name} ({planName(m.plan).toLowerCase()})
              {m.payoutStatus === 'success' ? ' · collected' : ''}
            </Muted>
          ))}
        </View>
      )}
    </Card>
  );
}

export default function HomeScreen({ user }) {
  const { data, error, loading, reload } = useLoad(load);
  const [busy, run] = useAction();
  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <Title>Welcome, {user.name.split(' ')[0]}</Title>
      {data?.news[0] && (
        <Card>
          <Heading>{data.news[0].title}</Heading>
          <Body>{data.news[0].body}</Body>
        </Card>
      )}
      {data?.cycles.length === 0 && <Muted>No cycle yet. The administrator will open one.</Muted>}
      {data?.cycles.map((c) => <CycleCard key={c.id} cycle={c} user={user} reload={reload} />)}

      {!!data?.payments.length && <Heading>My transactions</Heading>}
      {data?.payments.map((p) => (
        <Card key={p._id}>
          <Body>{p.direction === 'in' ? 'Paid' : 'Collected'} {money(p.amount)}</Body>
          <Muted>{p.cycle?.name} · round {p.round} · {day(p.createdAt)}</Muted>
          <Badge status={p.status} />
          {p.status === 'pending' && (
            <Button outline title="Check status" busy={busy} onPress={() => run(async () => {
              await api(`/payments/${p._id}/refresh`, { method: 'POST' });
              await reload();
            })} />
          )}
        </Card>
      ))}
    </Screen>
  );
}
