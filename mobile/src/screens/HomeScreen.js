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

function DrawTicket({ cycle, me, onDraw, reload }) {
  const palette = useThemeColors();
  const spin = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(0)).current;
  const [spinning, setSpinning] = useState(false);
  const [resultPosition, setResultPosition] = useState(me.position || null);
  const [busy, run] = useAction();

  useEffect(() => {
    if (!spinning) setResultPosition(me.position || null);
  }, [me.position, spinning]);

  const rotation = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const flip = reveal.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const turns = Math.max(1, cycle.turns || 1);
  const cardCount = Math.min(turns, 8);
  const cards = Array.from({ length: cardCount }, (_, index) => {
    const position = turns > cardCount
      ? Math.round((index * (turns - 1)) / (cardCount - 1)) + 1
      : index + 1;
    const angle = (2 * Math.PI * index) / cardCount - Math.PI / 2;
    return {
      position,
      left: 140 + Math.cos(angle) * 92 - 34,
      top: 108 + Math.sin(angle) * 54 - 40,
      tilt: `${Math.round(Math.cos(angle) * 22)}deg`,
    };
  });

  const shuffle = () => run(async () => {
    setSpinning(true);
    reveal.setValue(0);
    spin.setValue(0);
    const carousel = Animated.loop(Animated.timing(spin, {
      toValue: 1,
      duration: 760,
      easing: Easing.linear,
      useNativeDriver: true,
    }));
    carousel.start();
    try {
      const updated = await onDraw();
      const position = updated.me.position;
      carousel.stop();
      spin.stopAnimation();
      setResultPosition(position);
      Animated.timing(reveal, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      await reload();
    } finally {
      carousel.stop();
      setSpinning(false);
    }
  });

  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: 280, height: 216, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          style={{
            position: 'absolute',
            width: 280,
            height: 216,
            transform: [{ perspective: 900 }, { rotateZ: rotation }],
          }}
        >
          {cards.map((card, index) => (
            <View
              key={`${card.position}-${index}`}
              style={{
                position: 'absolute',
                left: card.left,
                top: card.top,
                width: 68,
                height: 80,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: palette.line,
                backgroundColor: palette.surface,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                transform: [{ perspective: 600 }, { rotateY: card.tilt }],
              }}
            >
              <Muted>TURN</Muted>
              <Body style={{ fontSize: 23, fontWeight: '900', color: palette.accent }}>{card.position}</Body>
            </View>
          ))}
        </Animated.View>
        <Animated.View
          style={{
            width: 112,
            height: 108,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            backgroundColor: palette.accent,
            transform: [{ perspective: 900 }, { rotateY: flip }],
          }}
        >
          {resultPosition ? (
            <>
              <Muted style={{ color: palette.accentForeground }}>YOUR TURN</Muted>
              <Animated.Text style={{ color: palette.accentForeground, fontSize: 52, lineHeight: 58, fontWeight: '900' }}>
                {resultPosition}
              </Animated.Text>
            </>
          ) : (
            <>
              <IconDot name={spinning ? 'sync' : 'shuffle'} size={42} color={palette.accent} background={palette.accentForeground} />
              <Body style={{ color: palette.accentForeground, fontWeight: '800' }}>
                {spinning ? 'Shuffling' : 'Your card'}
              </Body>
            </>
          )}
        </Animated.View>
      </Animated.View>
      <Muted>{resultPosition ? `Turn ${resultPosition} of ${cycle.turns} · your result is saved` : 'Spin the cards to reveal your payout turn.'}</Muted>
      {(!me.position || !me.locked) && (
        <Button
          title={spinning ? 'Shuffling cards…' : me.position ? 'Shuffle again' : 'Shuffle and draw my turn'}
          busy={busy}
          onPress={shuffle}
        />
      )}
    </View>
  );
}

function CycleCard({ cycle, user, reload }) {
  const palette = useThemeColors();
  const [phone, setPhone] = useState(user.phone);
  const [service, setService] = useState('MTN');
  const [showMembers, setShowMembers] = useState(false);
  const [selectedRounds, setSelectedRounds] = useState([]);
  const [busy, run] = useAction();
  const { me } = cycle;
  const monthlyContributions = cycle.monthlyContributions || [];
  const drawStarted = cycle.members.some((m) => m.position);
  const open = cycle.status === 'open';
  const active = cycle.status === 'active';

  useEffect(() => {
    const selectable = new Set(monthlyContributions
      .filter((contribution) => contribution.status === 'unpaid')
      .map((contribution) => contribution.round));
    setSelectedRounds((current) => {
      const retained = current.filter((round) => selectable.has(round));
      if (retained.length) return retained;
      const preferred = monthlyContributions.find((contribution) =>
        contribution.round === cycle.currentRound && selectable.has(contribution.round));
      const firstAvailable = monthlyContributions.find((contribution) =>
        selectable.has(contribution.round));
      const initial = preferred || firstAvailable;
      return initial ? [initial.round] : [];
    });
  }, [cycle.id, cycle.currentRound, monthlyContributions]);

  const post = (path, body) => run(async () => {
    await api(`/cycles/${cycle.id}${path}`, { method: 'POST', body });
    await reload();
  });

  const selectedContributions = monthlyContributions.filter((contribution) =>
    selectedRounds.includes(contribution.round) && contribution.status === 'unpaid');
  const paymentTotals = selectedContributions.reduce((totals, contribution) => ({
    contribution: totals.contribution + contribution.amount,
    serviceFee: totals.serviceFee + contribution.serviceFee,
    lateFee: totals.lateFee + contribution.lateFee,
    total: totals.total + contribution.total,
  }), { contribution: 0, serviceFee: 0, lateFee: 0, total: 0 });
  const toggleMonth = (round) => setSelectedRounds((current) =>
    current.includes(round)
      ? current.filter((selected) => selected !== round)
      : [...current, round].sort((a, b) => a - b));
  const pay = () => {
    if (!selectedContributions.length) return;
    const selectedMonths = selectedContributions.map((contribution) => monthLabel(contribution.month)).join(', ');
    const details = [
      `Months: ${selectedMonths}`,
      `Jangi contributions: ${money(paymentTotals.contribution)}`,
      `MeSomb charges: ${money(paymentTotals.serviceFee)}`,
      `Late fines: ${money(paymentTotals.lateFee)}`,
      `Total: ${money(paymentTotals.total)}`,
      '',
      `One payment request for ${phone} (${service}).`,
    ].join('\n');
    confirm(`Confirm ${selectedContributions.length} month${selectedContributions.length === 1 ? '' : 's'}`, details, () => run(async () => {
      const payment = await api(`/cycles/${cycle.id}/pay`, {
        method: 'POST',
        body: { phone, service, rounds: selectedContributions.map((contribution) => contribution.round) },
      });
      const paidMonths = (payment.rounds || [payment.round])
        .map((round) => monthlyContributions.find((contribution) => contribution.round === round)?.month)
        .filter(Boolean)
        .map(monthLabel)
        .join(', ');
      notify(
        payment.status === 'success' ? 'Payment received' : payment.status === 'failed' ? 'Payment failed' : 'Payment pending',
        payment.status === 'pending'
          ? 'Approve this single request on your phone. Selected months are locked while it is pending.'
          : `Months: ${paidMonths}`,
      );
      await reload();
    }));
  };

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
          <DrawTicket
            cycle={cycle}
            me={me}
            onDraw={() => api(`/cycles/${cycle.id}/draw`, { method: 'POST' })}
            reload={reload}
          />
          {me.position && !me.locked && (
            <>
              <Muted>Keep turn {me.position}, or use your one final reshuffle.</Muted>
              <Button title={`Keep turn ${me.position}`} busy={busy} onPress={() => post('/keep')} />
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

      {active && me && monthlyContributions.length > 0 && (
        <View style={panel}>
          <View style={{ gap: 4 }}>
            <Heading>Monthly contributions</Heading>
            <Muted>Select one or more unpaid months. A month can only be paid once; pending months stay locked until confirmed.</Muted>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {monthlyContributions.map((contribution) => {
              const selected = selectedRounds.includes(contribution.round);
              const isCurrent = contribution.round === cycle.currentRound;
              const locked = contribution.status !== 'unpaid';
              const baseAmount = contribution.amount ?? cycle.amounts[me.plan];
              return (
                <Pressable
                  key={contribution.round}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${monthLabel(contribution.month)}, ${contribution.status}${isCurrent ? ', current month' : ''}`}
                  accessibilityState={{ checked: selected, disabled: locked }}
                  disabled={locked}
                  onPress={() => toggleMonth(contribution.round)}
                  style={{
                    flexGrow: 1,
                    flexBasis: '30%',
                    minWidth: 96,
                    padding: 10,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: contribution.status === 'paid' ? palette.success
                      : contribution.status === 'pending' ? palette.warning
                        : selected ? palette.accent : palette.line,
                    backgroundColor: selected ? palette.accentWash : palette.background,
                    gap: 5,
                    opacity: locked ? 0.78 : 1,
                  }}
                >
                  <View style={between}>
                    <Body style={{ fontWeight: '800' }}>{monthLabel(contribution.month)}</Body>
                    <Ionicons
                      name={contribution.status === 'paid' ? 'checkmark-circle' : contribution.status === 'pending' ? 'time-outline' : selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={17}
                      color={contribution.status === 'paid' ? palette.success : contribution.status === 'pending' ? palette.warning : palette.accent}
                    />
                  </View>
                  {isCurrent && <Muted>Current month</Muted>}
                  <Muted>{contribution.status === 'paid' ? 'Paid' : contribution.status === 'pending' ? 'Processing' : `Due ${dueDay(contribution.date)}`}</Muted>
                  <Body style={{ fontWeight: '700' }}>
                    {contribution.status === 'unpaid' ? money(contribution.total) : money(baseAmount)}
                  </Body>
                </Pressable>
              );
            })}
          </View>
          {selectedContributions.length > 0 ? (
            <View style={{ gap: 6, paddingTop: 4 }}>
              <Muted>{selectedContributions.length} month{selectedContributions.length === 1 ? '' : 's'} selected</Muted>
              <View style={between}>
                <Muted>Jangi contributions</Muted>
                <Body>{money(paymentTotals.contribution)}</Body>
              </View>
              <View style={between}>
                <Muted>MeSomb charges</Muted>
                <Body>{money(paymentTotals.serviceFee)}</Body>
              </View>
              <View style={between}>
                <Muted>Late fines</Muted>
                <Body>{money(paymentTotals.lateFee)}</Body>
              </View>
              <View style={{ ...between, paddingTop: 8, borderTopWidth: 1, borderColor: palette.line }}>
                <Body style={{ fontWeight: '800' }}>Total to pay</Body>
                <Title>{money(paymentTotals.total)}</Title>
              </View>
            </View>
          ) : <Muted>Select an unpaid month to see the total.</Muted>}
          <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
          <Field label="Paying number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          {selectedContributions.length > 0 && (
            <Button
              title={`Pay ${selectedContributions.length === 1 ? 'selected month' : `${selectedContributions.length} selected months`} · ${money(paymentTotals.total)}`}
              busy={busy}
              onPress={pay}
            />
          )}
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
                      <Muted>{p.cycle?.name}, {paid ? `month${(p.rounds?.length || 1) === 1 ? '' : 's'} ${(p.rounds || [p.round]).join(', ')}` : `payout turn ${p.round}`}</Muted>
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