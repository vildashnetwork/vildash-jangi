import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, View } from 'react-native';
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
const dueDay = (value) => new Date(value).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Africa/Douala',
});

const load = async () => {
  const [cycles, payments, news] = await Promise.all([api('/cycles'), api('/payments/mine'), api('/announcements')]);
  return { cycles, payments, news };
};

const row = { flexDirection: 'row', alignItems: 'center', gap: 10 };
const between = { ...row, justifyContent: 'space-between', gap: 12 };

function IconDot({ name, color, background, size = 38 }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={size * 0.5} color={color} />
    </View>
  );
}

/* The signature element: one seat per monthly turn, in payout order. */
function TurnSeats({ cycle, me }) {
  const palette = useThemeColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {Array.from({ length: cycle.turns }, (_, i) => {
        const turn = i + 1;
        const member = cycle.members.find((m) => m.position === turn);
        const mine = me?.position === turn;
        const collected = member?.payoutStatus === 'success';
        return (
          <View
            key={turn}
            accessible
            accessibilityLabel={`Turn ${turn}, ${mine ? 'you' : member?.name || 'not drawn'}${collected ? ', collected' : ''}`}
            style={{
              width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
              backgroundColor: mine ? palette.accent : member ? palette.accentWash : 'transparent',
              borderWidth: mine ? 0 : 1,
              borderStyle: member ? 'solid' : 'dashed',
              borderColor: palette.line,
            }}
          >
            {collected
              ? <Ionicons name="checkmark" size={18} color={mine ? palette.accentForeground : palette.success} />
              : <Body style={{ fontWeight: '800', ...(mine && { color: palette.accentForeground }) }}>{turn}</Body>}
          </View>
        );
      })}
    </View>
  );
}

function DrawTicket({ cycle, me }) {
  const palette = useThemeColors();
  const flip = useRef(new Animated.Value(me.position ? 1 : 0)).current;
  const previous = useRef(me.position);

  useEffect(() => {
    if (me.position && previous.current !== me.position) {
      flip.setValue(0);
      Animated.timing(flip, { toValue: 1, duration: 720, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    } else if (!me.position) {
      flip.setValue(0);
    }
    previous.current = me.position;
  }, [flip, me.position]);

  const face = (from, to, background) => ({
    position: 'absolute', width: '100%', height: 180, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center', gap: 4,
    backgroundColor: background, backfaceVisibility: 'hidden',
    transform: [{ perspective: 900 }, { rotateY: flip.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
  });
  const onAccent = { color: palette.accentForeground };

  return (
    <View style={{ height: 180 }}>
      <Animated.View style={[face('0deg', '180deg', palette.accentWash), { borderWidth: 2, borderStyle: 'dashed', borderColor: palette.accent }]}>
        <IconDot name="shuffle" size={52} color={palette.accentForeground} background={palette.accent} />
        <Heading>Your Jangi draw</Heading>
        <Muted>Draw to reveal your payout turn</Muted>
      </Animated.View>
      <Animated.View style={face('180deg', '360deg', palette.accent)}>
        <Muted style={{ ...onAccent, fontWeight: '700' }}>Your payout turn</Muted>
        <Animated.Text style={{ ...onAccent, fontSize: 72, lineHeight: 82, fontWeight: '900' }}>
          {me.position || '—'}
        </Animated.Text>
        <Muted style={onAccent}>of {cycle.turns} payout turns</Muted>
      </Animated.View>
    </View>
  );
}

function CycleCard({ cycle, user, reload }) {
  const palette = useThemeColors();
  const [phone, setPhone] = useState(user.phone);
  const [service, setService] = useState('MTN');
  const [showMembers, setShowMembers] = useState(false);
  const [busy, run] = useAction();
  const { me, nextDue } = cycle;
  const drawStarted = cycle.members.some((m) => m.position);
  const open = cycle.status === 'open';
  const active = cycle.status === 'active';

  const post = (path, body) => run(async () => {
    await api(`/cycles/${cycle.id}${path}`, { method: 'POST', body });
    await reload();
  });

  const paymentBreakdown = nextDue && [
    `Jangi name: ${money(nextDue.amount)}`,
    `MeSomb charge: ${money(nextDue.serviceFee)} (100 FCFA per 1,000)`,
    `Late fine: ${money(nextDue.lateFee)} (${nextDue.lateDays} day${nextDue.lateDays === 1 ? '' : 's'})`,
    `Total to pay: ${money(nextDue.total)}`,
  ].join('\n');
  const pay = () => confirm('Confirm payment', `${paymentBreakdown}\n\n${phone} (${service})`, () => run(async () => {
    const payment = await api(`/cycles/${cycle.id}/pay`, { method: 'POST', body: { phone, service } });
    notify(
      payment.status === 'success' ? 'Payment received' : payment.status === 'failed' ? 'Payment failed' : 'Payment pending',
      payment.status === 'pending' ? 'Approve the request on your phone. Do not pay twice.' : `Round ${payment.round}`,
    );
    await reload();
  }));

  const schedule = cycle.endMonth
    ? `${monthLabel(cycle.startMonth)} to ${monthLabel(cycle.endMonth)}`
    : `Starts ${cycle.startMonth ? monthLabel(cycle.startMonth) : day(cycle.startDate)}`;
  const payoutInterval = cycle.payoutIntervalMonths || cycle.estimatedPayoutIntervalMonths;
  const progress = me && cycle.months ? Math.min(me.paidRounds / cycle.months, 1) : 0;
  const panel = { padding: 14, borderRadius: 18, backgroundColor: palette.surface, gap: 12 };

  const fact = (icon, text) => (
    <View style={{ ...row, gap: 6 }}>
      <Ionicons name={icon} size={16} color={palette.accent} />
      <Muted>{text}</Muted>
    </View>
  );

  return (
    <Card dark={active}>
      <View style={{ ...between, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 8 }}>
          <Heading>{cycle.name}</Heading>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
            {fact('repeat', cycle.frequency[0].toUpperCase() + cycle.frequency.slice(1))}
            {fact('people', `${cycle.members.length} member${cycle.members.length === 1 ? '' : 's'}`)}
            {fact('calendar', schedule)}
            {payoutInterval && fact('hourglass-outline', `Payout every ${payoutInterval} months`)}
          </View>
        </View>
        <Badge status={cycle.status} />
      </View>

      {me && !open && (
        <View style={panel}>
          <View style={{ gap: 2 }}>
            <Muted>You collect{me.position ? ` at turn ${me.position}` : ''}</Muted>
            <Title>{money(me.payout)}</Title>
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: cycle.months, now: me.paidRounds }}
            style={{ height: 10, borderRadius: 5, backgroundColor: palette.accentWash, overflow: 'hidden' }}
          >
            <View style={{ width: `${progress * 100}%`, height: '100%', borderRadius: 5, backgroundColor: palette.success }} />
          </View>
          <View style={between}>
            <Muted>{me.paidRounds} of {cycle.months} monthly contributions paid</Muted>
            <Muted>{planName(me.plan)}</Muted>
          </View>
        </View>
      )}

      {open && (
        <View style={{ ...panel, ...row }}>
          <IconDot name="hourglass-outline" color={palette.accent} background={palette.accentWash} />
          <View style={{ flex: 1, gap: 2 }}>
            <Body style={{ fontWeight: '700' }}>
              {cycle.months} monthly contributions · {cycle.projectedTurns} payout turns
              {cycle.estimatedPayoutIntervalMonths ? ` · payout every ${cycle.estimatedPayoutIntervalMonths} months` : ''}
            </Body>
            <Muted>{me ? `You joined with a ${planName(me.plan).toLowerCase()}. Waiting for the start.` : 'Estimate based on who has joined.'}</Muted>
          </View>
        </View>
      )}

      {open && !me && (
        <Button title={`Join with ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}
      {open && me && user.plan !== me.plan && (
        <Button outline title={`Switch to ${planName(user.plan).toLowerCase()}`} busy={busy} onPress={() => post('/join')} />
      )}

      {active && !me && !drawStarted && (
        <>
          <Muted>The roster is still open until the first draw. Join now to get your shuffle card.</Muted>
          <Button title={`Join and get my shuffle card · ${planName(user.plan)}`} busy={busy} onPress={() => post('/join')} />
        </>
      )}
      {active && !me && drawStarted && (
        <Muted>The first draw has started and the roster is locked. Contact the administrator about joining the next cycle.</Muted>
      )}

      {active && me && (
        <>
          <DrawTicket cycle={cycle} me={me} />
          {!me.position && <Button title="Shuffle and draw my turn" busy={busy} onPress={() => post('/draw')} />}
          {me.position && !me.locked && (
            <>
              <Muted>Keep turn {me.position}, or use your one final reshuffle.</Muted>
              <Button title={`Keep turn ${me.position}`} busy={busy} onPress={() => post('/keep')} />
              {me.draws < 2 && <Button outline title="Shuffle again" busy={busy} onPress={() => post('/draw')} />}
            </>
          )}
          {me.locked && (
            <View style={{ ...row, justifyContent: 'center' }}>
              <Ionicons name="lock-closed" size={16} color={palette.success} />
              <Muted>Turn {me.position} is locked in.</Muted>
            </View>
          )}
        </>
      )}

      {active && nextDue && (
        <View style={panel}>
          <View style={between}>
            <View style={{ flex: 1, gap: 2 }}>
              <Muted>Round {nextDue.round} · due by the 27th ({dueDay(nextDue.date)})</Muted>
              <Title>{money(nextDue.total)}</Title>
            </View>
            <IconDot name="wallet" size={44} color={palette.accent} background={palette.accentWash} />
          </View>
          <View style={{ gap: 4 }}>
            <Muted>Jangi contribution: {money(nextDue.amount)}</Muted>
            <Muted>MeSomb charge (100 per 1,000): {money(nextDue.serviceFee)}</Muted>
            <Muted>
              Late fine: {money(nextDue.lateFee)} · {nextDue.lateDays} late day{nextDue.lateDays === 1 ? '' : 's'} at 100/day
            </Muted>
            <Muted>After the 27th, a further 100 FCFA fine accrues for each day until this round is paid.</Muted>
          </View>
          <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
          <Field label="Paying number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Button title={`Pay total ${money(nextDue.total)}`} busy={busy} onPress={pay} />
        </View>
      )}

      {!open && (
        <View style={{ gap: 12 }}>
          <Heading>Turn order</Heading>
          <TurnSeats cycle={cycle} me={me} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showMembers }}
            onPress={() => setShowMembers((v) => !v)}
            style={{ ...between, minHeight: 44 }}
          >
            <Body style={{ fontWeight: '700' }}>{showMembers ? 'Hide members' : 'Show members'}</Body>
            <Ionicons name={showMembers ? 'chevron-up' : 'chevron-down'} size={18} color={palette.accent} />
          </Pressable>
          {showMembers && [...cycle.members].sort((a, b) => (a.position || 999) - (b.position || 999)).map((m) => (
            <View key={m.id} style={{ ...between, paddingBottom: 8, borderBottomWidth: 1, borderColor: palette.line }}>
              <View style={{ flex: 1 }}>
                <Body>{m.name}</Body>
                <Muted>{planName(m.plan)}{m.payoutStatus === 'success' ? ', collected' : ''}</Muted>
              </View>
              <Muted>{m.position ? `Turn ${m.position}` : 'Not drawn'}</Muted>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

export default function HomeScreen({ user }) {
  const palette = useThemeColors();
  const { data, error, loading, reload } = useLoad(load);
  const [busy, run] = useAction();
  const news = data?.news[0];

  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <View style={row}>
        <IconDot name="person" size={48} color={palette.accentForeground} background={palette.accent} />
        <View style={{ flex: 1, gap: 2 }}>
          <Title>Welcome, {user.name.split(' ')[0]}</Title>
          <Muted>Your Jangi activity and upcoming turns.</Muted>
        </View>
      </View>

      {news && (
        <View style={{ ...row, alignItems: 'flex-start', padding: 16, borderRadius: 18, backgroundColor: palette.accentWash }}>
          <Ionicons name="megaphone" size={22} color={palette.accent} />
          <View style={{ flex: 1, gap: 4 }}>
            <Heading>{news.title}</Heading>
            <Body>{news.body}</Body>
          </View>
        </View>
      )}

      {data?.cycles.length === 0 && (
        <Card>
          <Heading>No open cycles yet</Heading>
          <Muted>The administrator will open a cycle when it is ready. You’ll see it here.</Muted>
        </Card>
      )}
      {data?.cycles.map((c) => <CycleCard key={c.id} cycle={c} user={user} reload={reload} />)}

      {!!data?.payments.length && (
        <>
          <Heading>Recent transactions</Heading>
          <Card>
            {data.payments.map((p, i) => {
              const paid = p.direction === 'in';
              return (
                <View key={p._id} style={{ gap: 10, ...(i > 0 && { paddingTop: 12, borderTopWidth: 1, borderColor: palette.line }) }}>
                  <View style={row}>
                    <IconDot name={paid ? 'arrow-up' : 'arrow-down'} color={paid ? palette.accent : palette.success} background={palette.accentWash} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Body style={{ fontWeight: '700' }}>{paid ? 'Paid' : 'Collected'} {money(p.amount)}</Body>
                      <Muted>{p.cycle?.name}, round {p.round}</Muted>
                      <Muted>{day(p.createdAt)}</Muted>
                    </View>
                    <Badge status={p.status} />
                  </View>
                  {p.status === 'pending' && (
                    <Button outline title="Check status" busy={busy} onPress={() => run(async () => {
                      await api(`/payments/${p._id}/refresh`, { method: 'POST' });
                      await reload();
                    })} />
                  )}
                </View>
              );
            })}
          </Card>
        </>
      )}
    </Screen>
  );
}