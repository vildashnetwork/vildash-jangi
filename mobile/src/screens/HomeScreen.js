import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { api } from '../api';
import { useThemeColors } from '../theme';
import {
  Badge, Body, Button, Card, Choice, Field, Heading, Muted, Screen, Title,
  confirm, day, money, notify, planName, useAction, useLoad,
} from '../ui';

const monthLabel = (value) => new Date(`${value}-01T00:00:00Z`).toLocaleDateString('en-GB', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const load = async () => {
  const [cycles, payments, news] = await Promise.all([api('/cycles'), api('/payments/mine'), api('/announcements')]);
  return { cycles, payments, news };
};

function CycleCard({ cycle, user, reload }) {
  const palette = useThemeColors();
  const [phone, setPhone] = useState(user.phone);
  const [service, setService] = useState('MTN');
  const [busy, run] = useAction();
  const { me, nextDue } = cycle;
  const flip = useRef(new Animated.Value(me?.position ? 1 : 0)).current;
  const previousPosition = useRef(me?.position);
  useEffect(() => {
    if (me?.position && previousPosition.current !== me.position) {
      flip.setValue(0);
      Animated.timing(flip, {
        toValue: 1,
        duration: 720,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (!me?.position) {
      flip.setValue(0);
    }
    previousPosition.current = me?.position;
  }, [flip, me?.position]);
  const frontRotation = flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const backRotation = flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });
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
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1, gap: 5 }}>
          <Heading>{cycle.name}</Heading>
          <Muted>{cycle.frequency[0].toUpperCase() + cycle.frequency.slice(1)} cycle</Muted>
        </View>
        <Badge status={cycle.status} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 11, borderRadius: 12, backgroundColor: palette.surface }}>
          <Ionicons name="calendar-outline" size={18} color={palette.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <Muted>{cycle.endMonth ? 'Schedule' : 'Starts'}</Muted>
            <Body>{cycle.endMonth
              ? `${monthLabel(cycle.startMonth)} – ${monthLabel(cycle.endMonth)}`
              : cycle.startMonth ? monthLabel(cycle.startMonth) : day(cycle.startDate)}</Body>
          </View>
        </View>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 11, borderRadius: 12, backgroundColor: palette.surface }}>
          <Ionicons name="people-outline" size={18} color={palette.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <Muted>Members</Muted>
            <Body>{cycle.members.length}</Body>
          </View>
        </View>
      </View>
      {cycle.status === 'open' && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: palette.surface, gap: 3 }}>
            <Muted>Estimated duration</Muted>
            <Body>{cycle.projectedTurns} month{cycle.projectedTurns === 1 ? '' : 's'}</Body>
          </View>
          <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: palette.surface, gap: 3 }}>
            <Muted>Projected payout turns</Muted>
            <Body>{cycle.projectedTurns}</Body>
          </View>
        </View>
      )}

      {cycle.status === 'open' && !me && (
        <Button title={`Join with ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}
      {cycle.status === 'open' && me && <Body>You have joined with a {planName(me.plan).toLowerCase()}. Waiting for the start.</Body>}

      {cycle.status === 'open' && me && user.plan !== me.plan && (
        <Button outline title={`Switch to ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}

      {cycle.status === 'active' && !me && !cycle.members.some((member) => member.position) && (
        <>
          <Muted>The roster is still open until the first draw. Join now to get your shuffle card.</Muted>
          <Button title={`Join and get my shuffle card · ${planName(user.plan)}`} busy={busy} onPress={() => post('/join')} />
        </>
      )}
      {cycle.status === 'active' && !me && cycle.members.some((member) => member.position) && (
        <Muted>The first draw has started and the roster is locked. Contact the administrator about joining the next cycle.</Muted>
      )}

      {me && cycle.status !== 'open' && (
        <>
          <Body>{planName(me.plan)} · paid {me.paidRounds} of {cycle.turns} rounds</Body>
          <Body>You collect {money(me.payout)}{me.position ? ` at turn ${me.position}` : ''}</Body>
        </>
      )}

      {cycle.status === 'active' && me && (
        <>
          <View style={{ height: 170, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.View
              style={{
                position: 'absolute',
                width: '100%',
                height: 158,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 20,
                borderWidth: 1,
                borderColor: palette.line,
                backgroundColor: palette.accentWash,
                backfaceVisibility: 'hidden',
                transform: [{ perspective: 900 }, { rotateY: frontRotation }],
              }}
            >
              <Ionicons name="shuffle-outline" size={28} color={palette.success} />
              <Body style={{ fontWeight: '800', marginTop: 6 }}>Your Jangi draw</Body>
              <Muted>{me.position ? 'Revealing your place…' : 'Draw to reveal your payout month'}</Muted>
            </Animated.View>
            <Animated.View
              style={{
                position: 'absolute',
                width: '100%',
                height: 158,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 20,
                backgroundColor: palette.accent,
                backfaceVisibility: 'hidden',
                transform: [{ perspective: 900 }, { rotateY: backRotation }],
              }}
            >
              <Muted style={{ color: palette.accentForeground, fontWeight: '700' }}>YOUR PAYOUT TURN</Muted>
              <Animated.Text style={{ color: palette.accentForeground, fontSize: 56, lineHeight: 66, fontWeight: '900' }}>
                {me.position || '—'}
              </Animated.Text>
              <Muted style={{ color: palette.accentForeground }}>of {cycle.turns} monthly turns</Muted>
            </Animated.View>
          </View>
          {!me.position && (
            <Button title="Shuffle and draw my turn" busy={busy} onPress={() => post('/draw')} />
          )}
          {me.position && !me.locked && (
            <>
              <Muted>Keep turn {me.position}, or use your one final reshuffle.</Muted>
              <Button title={`Keep turn ${me.position}`} busy={busy} onPress={() => post('/keep')} />
              {me.draws < 2 && <Button outline title="Shuffle again" busy={busy} onPress={() => post('/draw')} />}
            </>
          )}
          {me.locked && <Muted>Your turn is locked. Your monthly payout turn is {me.position}.</Muted>}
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
      <View style={{ gap: 5 }}>
        <Title>Welcome, {user.name.split(' ')[0]}</Title>
        <Muted>Your Jangi activity and upcoming turns.</Muted>
      </View>
      {data?.news[0] && (
        <Card dark>
          <Heading>{data.news[0].title}</Heading>
          <Body>{data.news[0].body}</Body>
        </Card>
      )}
      {data?.cycles.length === 0 && (
        <Card>
          <Heading>No open cycles yet</Heading>
          <Muted>The administrator will open a cycle when it is ready. You’ll see it here.</Muted>
        </Card>
      )}
      {data?.cycles.map((c) => <CycleCard key={c.id} cycle={c} user={user} reload={reload} />)}

      {!!data?.payments.length && (
        <View style={{ gap: 4, paddingTop: 4 }}>
          <Heading>Recent transactions</Heading>
          <Muted>Your Jangi contributions and payouts.</Muted>
        </View>
      )}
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
