import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { api, apiDownload, BASE_URL, getToken } from '../api';
import { useThemeColors } from '../theme';
import DatePickerField from '../components/DatePickerField';
import MonthPickerField from '../components/MonthPickerField';
import {
  Badge, Body, Button, Card, Choice, Field, Heading, Muted, Screen, Stat, Title,
  confirm, day, money, planName, useAction, useLoad,
} from '../ui';

const monthValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (value) => new Date(`${value}-01T00:00:00Z`).toLocaleDateString('en-GB', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const paymentPeriod = (payment) => {
  if (payment.direction !== 'in') return `Payout turn ${payment.round}`;
  if (payment.monthlyBreakdown?.length) {
    return payment.monthlyBreakdown.map((contribution) => monthLabel(contribution.month)).join(', ');
  }
  const rounds = payment.rounds?.length ? payment.rounds : [payment.round];
  return `Month${rounds.length === 1 ? '' : 's'} ${rounds.join(', ')}`;
};

const load = async () => {
  const [summary, members, cycles, amounts, payments, funds, fundTransactions] = await Promise.all(
    ['/admin/summary', '/admin/members', '/admin/cycles', '/amounts', '/admin/payments', '/admin/funds', '/admin/funds/transactions']
      .map((p) => api(p)),
  );
  return { summary, members, cycles, amounts, payments, funds, fundTransactions };
};

/** Shared helper: call the API, then refresh the dashboard. */
function useSend(reload) {
  const [busy, run] = useAction();
  const send = (path, method, body, after) => run(async () => {
    const result = await api(path, { method, body });
    after?.(result);
    await reload();
  });
  return [busy, send];
}

function SectionIntro({ title, description, icon }) {
  const palette = useThemeColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.accentWash }}>
        <Ionicons name={icon} size={21} color={palette.success} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Heading>{title}</Heading>
        <Muted>{description}</Muted>
      </View>
    </View>
  );
}

function EmptyState({ title, message }) {
  const palette = useThemeColors();
  return (
    <Card>
      <View style={{ alignItems: 'center', gap: 8, paddingVertical: 14 }}>
        <Ionicons name="file-tray-outline" size={28} color={palette.muted} />
        <Heading>{title}</Heading>
        <Muted>{message}</Muted>
      </View>
    </Card>
  );
}

function Overview({ data }) {
  const s = data.summary;
  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Overview" description="A clear snapshot of activity across your Jangi group." icon="grid-outline" />
      <View style={{ gap: 9 }}>
        <Heading>Members & cycles</Heading>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Stat label="Members" value={s.members} />
          <Stat label="Awaiting approval" value={s.pending} />
          <Stat label="Active cycles" value={s.activeCycles} />
          <Stat label="Pending payments" value={s.waiting} />
        </View>
      </View>
      <View style={{ gap: 9 }}>
        <Heading>Money movement</Heading>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Stat label="Collected" value={money(s.collected)} />
          <Stat label="Paid out" value={money(s.paidOut)} />
          <Stat label="Personal savings" value={money(data.funds.savings.balance)} />
          <Stat label="Assistance fund" value={money(data.funds.assistance.balance)} />
        </View>
      </View>
    </View>
  );
}

function Members({ data, reload }) {
  const palette = useThemeColors();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busy, send] = useSend(reload);
  const [resetting, setResetting] = useState(null);
  const [password, setPassword] = useState('');
  const pending = data.members.filter((member) => member.status === 'pending').length;
  const approvedMembers = data.members.filter((member) => member.status === 'approved').length;
  const query = search.trim().toLowerCase();
  const members = data.members.filter((member) =>
    (filter === 'all' || member.status === filter)
    && (!query || `${member.name} ${member.phone}`.toLowerCase().includes(query)));

  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Members" description="Review access and manage member accounts." icon="people-outline" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Stat label="Total members" value={data.members.length} />
        <Stat label="Awaiting review" value={pending} />
        <Stat label="Approved" value={approvedMembers} />
      </View>
      <Field label="Search members" value={search} onChangeText={setSearch} placeholder="Name or phone number" />
      <Choice
        options={[
          ['all', `All (${data.members.length})`],
          ['pending', `Pending (${pending})`],
          ['approved', `Approved (${approvedMembers})`],
          ['suspended', 'Suspended'],
        ]}
        value={filter}
        onChange={setFilter}
      />
      {members.length === 0 && (
        <EmptyState title="No members found" message={query ? 'Try another name or phone number.' : 'Members matching this status will appear here.'} />
      )}
      {members.map((m) => (
        <Card key={m.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
            <View style={{ width: 42, height: 42, borderRadius: 15, backgroundColor: palette.accentWash, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: palette.success, fontWeight: '800', fontSize: 16 }}>{m.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Heading>{m.name}{m.role === 'admin' ? ' · Admin' : ''}</Heading>
              <Muted>{m.phone} · {planName(m.plan)}</Muted>
            </View>
            <Badge status={m.status} />
          </View>
          {m.role !== 'admin' && (
            <View style={{ gap: 9, paddingTop: 4 }}>
              {m.status !== 'approved' && (
                <Button
                  title={m.status === 'pending' ? 'Approve member' : 'Restore access'}
                  busy={busy}
                  onPress={() => send(`/admin/members/${m.id}/status`, 'POST', { status: 'approved' })}
                />
              )}
              {m.status === 'approved' && (
                <Button danger outline title="Suspend member" busy={busy} onPress={() => confirm('Suspend member', m.name,
                  () => send(`/admin/members/${m.id}/status`, 'POST', { status: 'suspended' }))} />
              )}
              {resetting === m.id ? (
                <>
                  <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry />
                  <Button title="Save password" busy={busy} onPress={() => send(`/admin/members/${m.id}/password`, 'POST', { password },
                    () => { setResetting(null); setPassword(''); })} />
                </>
              ) : <Button outline title="Reset password" onPress={() => { setResetting(m.id); setPassword(''); }} />}
            </View>
          )}
        </Card>
      ))}
    </View>
  );
}

function CycleAdmin({ cycle, reload, adminPlan, user, onUserChange }) {
  const palette = useThemeColors();
  const [busy, send] = useSend(reload);
  const [service, setService] = useState('MTN');
  const [showMembers, setShowMembers] = useState(false);
  const base = `/admin/cycles/${cycle.id}`;
  const undrawn = cycle.members.filter((m) => !m.position).length;
  const ordered = [...cycle.members].sort((a, b) => (a.position || 999) - (b.position || 999));
  const schedule = cycle.startMonth
    ? `${monthLabel(cycle.startMonth)} to ${monthLabel(cycle.endMonth)}`
    : `Starts ${day(cycle.startDate)}`;
  const payoutInterval = cycle.payoutIntervalMonths || cycle.estimatedPayoutIntervalMonths;
  const halfGroupSize = cycle.amounts.FULL / cycle.amounts.HALF;
  const incompleteHalfCount = cycle.halfMembers % halfGroupSize;
  const startIssue = cycle.members.length < 2
    ? 'Add at least two members before starting.'
    : incompleteHalfCount
      ? `Add ${halfGroupSize - incompleteHalfCount} more half name${halfGroupSize - incompleteHalfCount === 1 ? '' : 's'} to complete a ${halfGroupSize}-share group.`
      : !cycle.months
        ? 'Choose the cycle start and end months.'
        : `The ${cycle.months}-month range cannot be split evenly across ${cycle.projectedTurns} payout turns. Adjust the range or roster.`;
  return (
    <Card>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Heading>{cycle.name}</Heading>
          <Badge status={cycle.status} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 }}>
          {cycle.isCurrent && <Muted>Current Jangi cycle</Muted>}
          <Muted>Monthly · {schedule}</Muted>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: palette.background, gap: 4 }}>
          <Muted>Contribution term</Muted>
          <Body style={{ fontWeight: '700' }}>{cycle.months || '—'} months</Body>
        </View>
        <View style={{ flex: 1, padding: 11, borderRadius: 12, backgroundColor: palette.background, gap: 4 }}>
          <Muted>Payout interval</Muted>
          <Body style={{ fontWeight: '700' }}>{payoutInterval ? `Every ${payoutInterval} months` : 'Needs adjustment'}</Body>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[
          ['Full name · monthly', cycle.amounts.FULL],
          ['Half name · monthly', cycle.amounts.HALF],
        ].map(([label, amount]) => (
          <View key={label} style={{ flex: 1, minWidth: 130, padding: 11, borderRadius: 12, backgroundColor: palette.accentWash, gap: 3 }}>
            <Muted>{label}</Muted>
            <Body style={{ fontWeight: '800' }}>{money(amount)}</Body>
          </View>
        ))}
      </View>
      <Muted>
        {cycle.members.length} members · {cycle.fullMembers} full · {cycle.halfMembers} half · {cycle.projectedTurns} payout turns
      </Muted>

      {cycle.status === 'active' && undrawn === 0 && (
        <View style={{ gap: 8, paddingTop: 2 }}>
          <Muted>All payouts are sent by MeSomb to the member’s registered number.</Muted>
          <Choice options={[['MTN', 'MTN MoMo'], ['ORANGE', 'Orange Money']]} value={service} onChange={setService} />
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showMembers }}
        onPress={() => setShowMembers((expanded) => !expanded)}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderTopWidth: 1, borderColor: palette.line, paddingTop: 8 }}
      >
        <View style={{ flex: 1, gap: 3 }}>
          <Body style={{ fontWeight: '800' }}>{showMembers ? 'Hide member roster' : 'View member roster'}</Body>
          <Muted>{cycle.members.length} members · contribution progress and payout status</Muted>
        </View>
        <Ionicons name={showMembers ? 'chevron-up' : 'chevron-down'} size={20} color={palette.accent} />
      </Pressable>

      {showMembers && ordered.map((m) => (
        <View key={m.id} style={{ padding: 11, borderRadius: 14, backgroundColor: palette.background, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: palette.accentWash, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: palette.success, fontWeight: '800' }}>{m.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Body style={{ fontWeight: '700' }}>{m.name}</Body>
              <Muted>{planName(m.plan)}{m.position ? ` · Turn ${m.position}` : ' · Not drawn'}</Muted>
            </View>
            {m.payoutStatus && <Badge status={m.payoutStatus} />}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 }}>
            <Muted>Paid {m.paidRounds}/{cycle.months || 0} months</Muted>
            {m.payoutAfterMonth && <Muted>Payout after month {m.payoutAfterMonth} · {day(m.payoutDate)}</Muted>}
            {!m.payoutStatus && !m.payoutReady && m.payoutAfterMonth && (
              <Muted>Waiting for contributions through month {m.payoutAfterMonth}</Muted>
            )}
          </View>
          {cycle.status === 'active' && undrawn === 0 && !m.payoutStatus && m.payoutReady && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Pay ${m.name} ${money(m.payout)}`}
              disabled={busy}
              onPress={() => confirm(
                'Send payout through MeSomb',
                `${money(m.payout)} to ${m.name} using ${service}. The payout will be sent to the member’s registered mobile number.`,
                () => send(`${base}/payout`, 'POST', { userId: m.id, service }),
              )}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 42, borderRadius: 10, backgroundColor: palette.accentWash, opacity: busy ? 0.5 : 1 }}
            >
              <Ionicons name="phone-portrait-outline" size={19} color={palette.success} />
              <Text style={{ color: palette.success, fontWeight: '700' }}>MeSomb · {money(m.payout)}</Text>
            </Pressable>
          )}
        </View>
      ))}
      {cycle.status === 'open' && (
        <>
          {cycle.rosterReady
            ? <Button title="Start cycle" busy={busy} onPress={() => confirm('Start cycle', 'Members can still join until the first draw. After the first draw, the roster locks.',
              () => send(`${base}/start`, 'POST', { adminPlan }, (result) => {
                onUserChange?.({ ...user, plan: result.me?.plan || adminPlan });
              }))} />
            : (
              <View style={{ padding: 12, borderRadius: 12, backgroundColor: palette.background, gap: 4 }}>
                <Body style={{ fontWeight: '800', color: palette.warning }}>Cycle not ready to start</Body>
                <Muted>{startIssue}</Muted>
              </View>
            )}
          <Button danger outline title="Delete" busy={busy} onPress={() => confirm('Delete cycle', cycle.name,
            () => send(base, 'DELETE'))} />
        </>
      )}
      {cycle.status === 'active' && undrawn > 0 && (
        <Button outline title={`Draw for the ${undrawn} remaining`} busy={busy} onPress={() => send(`${base}/draw-rest`, 'POST')} />
      )}
    </Card>
  );
}

function Cycles({ data, reload, user, onUserChange }) {
  const palette = useThemeColors();
  const [busy, send] = useSend(reload);
  const [name, setName] = useState('');
  const [adminPlan, setAdminPlan] = useState(user?.plan || 'FULL');
  const activeCycleExists = data.cycles.some((cycle) => cycle.status === 'active');
  const [filter, setFilter] = useState(() =>
    data.cycles.some((cycle) => cycle.status === 'active') ? 'active' : 'all');
  const [createExpanded, setCreateExpanded] = useState(() =>
    !activeCycleExists && !data.cycles.some((cycle) => cycle.status === 'open'));
  const [startMonth, setStartMonth] = useState(() => {
    const now = new Date();
    return monthValue(now);
  });
  const [endMonth, setEndMonth] = useState(() => {
    const now = new Date();
    return monthValue(new Date(now.getFullYear(), now.getMonth() + 11, 1));
  });
  useEffect(() => setAdminPlan(user?.plan || 'FULL'), [user?.plan]);
  const counts = {
    open: data.cycles.filter((cycle) => cycle.status === 'open').length,
    active: data.cycles.filter((cycle) => cycle.status === 'active').length,
    completed: data.cycles.filter((cycle) => cycle.status === 'completed').length,
    archived: data.cycles.filter((cycle) => cycle.status === 'archived').length,
  };
  const cycles = data.cycles.filter((cycle) => filter === 'all' || cycle.status === filter);
  return (
    <>
      <SectionIntro title="Cycles" description="Manage the schedule, member contributions, and payouts." icon="sync-outline" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Stat label="Open" value={counts.open} />
        <Stat label="Active" value={counts.active} />
        <Stat label="Completed" value={counts.completed} />
      </View>
      <Card>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: createExpanded, disabled: activeCycleExists }}
          disabled={activeCycleExists}
          onPress={() => setCreateExpanded((expanded) => !expanded)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: activeCycleExists ? 0.7 : 1 }}
        >
          <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.accentWash }}>
            <Ionicons name={activeCycleExists ? 'lock-closed-outline' : 'add-circle-outline'} size={23} color={palette.success} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Heading>Create a cycle</Heading>
            <Muted>{activeCycleExists ? 'Finish the active cycle before opening another.' : 'Choose the contribution period and your name.'}</Muted>
          </View>
          <Ionicons name={createExpanded ? 'chevron-up' : 'chevron-down'} size={19} color={palette.muted} />
        </Pressable>
        {createExpanded && (
          <View style={{ gap: 14, paddingTop: 4 }}>
            <Field label="Cycle name" value={name} onChangeText={setName} placeholder="e.g. January Jangi" />
            <View style={{ gap: 7 }}>
              <Muted>Your name in this Jangi · you will be added as a member</Muted>
              <Choice
                options={[
                  ['FULL', `Full name · ${money(data.amounts.FULL)}`],
                  ['HALF', `Half name · ${money(data.amounts.HALF)}`],
                ]}
                value={adminPlan}
                onChange={setAdminPlan}
              />
            </View>
            <MonthPickerField
              label="Start month"
              value={startMonth}
              onChange={(month) => {
                setStartMonth(month);
                if (month > endMonth) setEndMonth(month);
              }}
            />
            <MonthPickerField
              label="End month"
              value={endMonth}
              onChange={(month) => {
                setEndMonth(month);
                if (month < startMonth) setStartMonth(month);
              }}
            />
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: palette.background, gap: 4 }}>
              <Heading>Contribution and payout schedule</Heading>
              <Muted>The selected range sets the number of monthly contributions. Payout turns are spread evenly across it; 3 turns in 12 months means a payout every 4 months.</Muted>
            </View>
            <Button
              title="Create current cycle"
              busy={busy}
              onPress={() => send('/admin/cycles', 'POST', { name, startMonth, endMonth, adminPlan }, (result) => {
                setName('');
                setCreateExpanded(false);
                setFilter('all');
                onUserChange?.({ ...user, plan: result.me?.plan || adminPlan });
              })}
            />
          </View>
        )}
      </Card>
      <View style={{ gap: 10 }}>
        <Heading>Manage cycles</Heading>
        <Choice
          options={[
            ['all', `All (${data.cycles.length})`],
            ['open', `Open (${counts.open})`],
            ['active', `Active (${counts.active})`],
            ['completed', `Completed (${counts.completed})`],
            ['archived', `Archived (${counts.archived})`],
          ]}
          value={filter}
          onChange={setFilter}
        />
      </View>
      {cycles.length === 0 ? (
        <EmptyState
          title={data.cycles.length === 0 ? 'No cycles created' : `No ${filter} cycles`}
          message={data.cycles.length === 0 ? 'Create your first Jangi cycle above.' : 'Choose another status to see more cycles.'}
        />
      ) : cycles.map((cycle) => (
        <CycleAdmin
          key={cycle.id}
          cycle={cycle}
          reload={reload}
          adminPlan={adminPlan}
          user={user}
          onUserChange={onUserChange}
        />
      ))}
    </>
  );
}

function Payments({ data, reload }) {
  const palette = useThemeColors();
  const [filter, setFilter] = useState('all');
  const [busy, send] = useSend(reload);
  const [notes, setNotes] = useState({});
  const counts = {
    pending: data.payments.filter((payment) => payment.status === 'pending').length,
    success: data.payments.filter((payment) => payment.status === 'success').length,
    failed: data.payments.filter((payment) => payment.status === 'failed').length,
  };
  const payments = data.payments.filter((payment) => filter === 'all' || payment.status === filter);

  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Payments" description="Review member contributions and resolve pending transactions." icon="card-outline" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Stat label="Pending" value={counts.pending} />
        <Stat label="Successful" value={counts.success} />
        <Stat label="Failed" value={counts.failed} />
      </View>
      <Choice
        options={[
          ['all', `All (${data.payments.length})`],
          ['pending', `Pending (${counts.pending})`],
          ['success', `Successful (${counts.success})`],
          ['failed', `Failed (${counts.failed})`],
        ]}
        value={filter}
        onChange={setFilter}
      />
      {payments.length === 0 && (
        <EmptyState
          title={data.payments.length === 0 ? 'No payments yet' : `No ${filter} payments`}
          message={data.payments.length === 0 ? 'Member payments will appear here when a cycle begins.' : 'Select another status to see transactions.'}
        />
      )}
      {payments.map((payment) => (
        <Card key={payment._id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: payment.direction === 'in' ? palette.accentWash : palette.background }}>
              <Ionicons name={payment.direction === 'in' ? 'arrow-down-outline' : 'arrow-up-outline'} size={19} color={payment.direction === 'in' ? palette.success : palette.muted} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Heading>{payment.user?.name || 'Member'}</Heading>
              <Muted>{payment.direction === 'in' ? 'Contribution received' : 'Payout sent'}</Muted>
            </View>
            <Badge status={payment.status} />
          </View>
          <Text style={{ color: palette.ink, fontSize: 22, fontWeight: '800' }}>{money(payment.amount)}</Text>
          <Muted>{payment.cycle?.name || 'Jangi cycle'} · {paymentPeriod(payment)} · {payment.service}</Muted>
          {payment.direction === 'in' && (
            <View style={{ gap: 3 }}>
              {payment.contributionAmount != null && <Muted>Jangi contributions: {money(payment.contributionAmount)}</Muted>}
              <Muted>MeSomb charges: {money(payment.serviceFee || 0)}</Muted>
              <Muted>Late fines: {money(payment.lateFee || 0)}</Muted>
            </View>
          )}
          <Muted>{day(payment.createdAt)} · Ref: {payment.reference}</Muted>
          {!!payment.note && <Muted>{payment.note}</Muted>}
          {payment.status === 'pending' && (
            <View style={{ gap: 9 }}>
              <Button outline title="Check payment status" busy={busy} onPress={() => send(`/payments/${payment._id}/refresh`, 'POST')} />
              <Field
                label="Reason for manual resolution"
                value={notes[payment._id] || ''}
                onChangeText={(value) => setNotes((current) => ({ ...current, [payment._id]: value }))}
              />
              {['success', 'failed'].map((status) => (
                <Button key={status} outline danger={status === 'failed'} title={`Mark ${status}`} busy={busy}
                  onPress={() => confirm(`Mark ${status}`, 'Check MeSomb first. This resolution is final.',
                    () => send(`/admin/payments/${payment._id}/resolve`, 'POST', { status, note: notes[payment._id] || '' },
                      () => setNotes((current) => ({ ...current, [payment._id]: '' }))))} />
              ))}
            </View>
          )}
        </Card>
      ))}
    </View>
  );
}

function Settings({ data, reload }) {
  const palette = useThemeColors();
  const [busy, send] = useSend(reload);
  const [full, setFull] = useState(String(data.amounts.FULL));
  const [half, setHalf] = useState(String(data.amounts.HALF));
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Settings" description="Configure contribution prices and communicate with members." icon="settings-outline" />
      <Card>
        <Heading>Contribution pricing</Heading>
        <Field label="Full name (FCFA)" value={full} onChangeText={setFull} keyboardType="number-pad" />
        <Field label="Half name (FCFA)" value={half} onChangeText={setHalf} keyboardType="number-pad" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, backgroundColor: palette.background, borderRadius: 12, padding: 12, gap: 4 }}>
            <Muted>Full name per month</Muted>
            <Body>{money(Number(full))}</Body>
          </View>
          <View style={{ flex: 1, backgroundColor: palette.background, borderRadius: 12, padding: 12, gap: 4 }}>
            <Muted>Half name per month</Muted>
            <Body>{money(Number(half))}</Body>
          </View>
        </View>
        <Muted>New prices apply to cycles created from now on. Existing cycles keep their original amounts.</Muted>
        <Button title="Save amounts" busy={busy} onPress={() => send('/admin/amounts', 'PUT', { FULL: full, HALF: half })} />
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="megaphone-outline" size={20} color={palette.accent} />
          <Heading>Group announcement</Heading>
        </View>
        <Muted>Send an update to your members. It will appear in the in-app notifications panel.</Muted>
        <Field label="Announcement title" value={title} onChangeText={setTitle} placeholder="What members should know" />
        <Field label="Message" value={body} onChangeText={setBody} multiline textAlignVertical="top" />
        <Button title="Publish" busy={busy} onPress={() => send('/admin/announcements', 'POST', { title, body },
          () => { setTitle(''); setBody(''); })} />
      </Card>
    </View>
  );
}

function Reports() {
  const palette = useThemeColors();
  const now = new Date();
  const localDate = (date) => {
    const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return adjusted.toISOString().slice(0, 10);
  };
  const [from, setFrom] = useState(() => localDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(() => localDate(now));
  const [busy, run] = useAction();

  const exportReport = () => run(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      throw new Error('Choose a valid date range');
    }
    const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const path = `/admin/reports/transactions.csv?${query}`;
    const filename = `vildash-jangi-${from}-${to}.csv`;
    if (Platform.OS === 'web') {
      const blob = await apiDownload(path);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
    const uri = `${FileSystem.cacheDirectory}${filename}`;
    const file = await FileSystem.downloadAsync(`${BASE_URL}/api${path}`, uri, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Share transaction report' });
  });

  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Reports" description="Export a date-filtered record of Jangi transactions." icon="bar-chart-outline" />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.accentWash }}>
            <Ionicons name="document-text-outline" size={20} color={palette.success} />
          </View>
          <Heading>Transaction report</Heading>
        </View>
        <Muted>Choose a date range to include successful, pending, and failed transactions in a CSV file.</Muted>
        <DatePickerField label="From" value={from} onChange={setFrom} />
        <DatePickerField label="To" value={to} onChange={setTo} />
        <Button title="Export CSV report" busy={busy} onPress={exportReport} />
      </Card>
    </View>
  );
}

function Funds({ data, reload }) {
  const palette = useThemeColors();
  const [filter, setFilter] = useState('all');
  const [busy, send] = useSend(reload);
  const [notes, setNotes] = useState({});
  const transactions = data.fundTransactions.filter((transaction) => filter === 'all' || transaction.status === filter);
  const counts = {
    pending: data.fundTransactions.filter((transaction) => transaction.status === 'pending').length,
    success: data.fundTransactions.filter((transaction) => transaction.status === 'success').length,
    failed: data.fundTransactions.filter((transaction) => transaction.status === 'failed').length,
  };
  return (
    <View style={{ gap: 14 }}>
      <SectionIntro title="Community funds" description="Monitor personal savings and assistance contributions." icon="wallet-outline" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Stat label="Personal savings" value={money(data.funds.savings.balance)} />
        <Stat label="Savings reserved" value={money(data.funds.savings.reserved)} />
        <Stat label="Assistance balance" value={money(data.funds.assistance.balance)} />
      </View>
      <Card>
        <Heading>Contribution activity</Heading>
        <Muted>Review fund payments and reconcile pending transactions after checking MeSomb.</Muted>
      </Card>
      <Choice
        options={[
          ['all', `All (${data.fundTransactions.length})`],
          ['pending', `Pending (${counts.pending})`],
          ['success', `Successful (${counts.success})`],
          ['failed', `Failed (${counts.failed})`],
        ]}
        value={filter}
        onChange={setFilter}
      />
      {transactions.length === 0 && (
        <EmptyState
          title={data.fundTransactions.length === 0 ? 'No fund activity yet' : `No ${filter} contributions`}
          message={data.fundTransactions.length === 0 ? 'Member savings and assistance contributions will appear here.' : 'Select another status to see transactions.'}
        />
      )}
      {transactions.map((transaction) => (
        <Card key={transaction._id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.accentWash }}>
              <Ionicons name={transaction.direction === 'in' ? 'arrow-down-outline' : 'arrow-up-outline'} size={19} color={palette.success} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Heading>{transaction.user?.name || 'Member'}</Heading>
              <Muted>{transaction.fund === 'savings' ? 'Personal savings' : 'Community assistance'}</Muted>
            </View>
            <Badge status={transaction.status} />
          </View>
          <Text style={{ color: palette.ink, fontSize: 22, fontWeight: '800' }}>
            {transaction.direction === 'in' ? '+' : '−'}{money(transaction.amount)}
          </Text>
          <Muted>{transaction.service} · {transaction.reference}</Muted>
          {!!transaction.note && <Muted>{transaction.note}</Muted>}
          {transaction.status === 'pending' && (
            <>
              <Field label="Reason for manual resolution" value={notes[transaction._id] || ''}
                onChangeText={(value) => setNotes((current) => ({ ...current, [transaction._id]: value }))} />
              {['success', 'failed'].map((status) => (
                <Button key={status} outline danger={status === 'failed'} title={`Mark ${status}`} busy={busy}
                  onPress={() => confirm(`Mark ${status}`, 'Check the MeSomb dashboard before resolving.',
                    () => send(`/admin/funds/transactions/${transaction._id}/resolve`, 'POST',
                      { status, note: notes[transaction._id] || '' }))} />
              ))}
            </>
          )}
        </Card>
      ))}
    </View>
  );
}

const sections = {
  overview: Overview, members: Members, cycles: Cycles, payments: Payments,
  funds: Funds, reports: Reports, settings: Settings,
};
const sectionIcons = {
  overview: 'grid-outline',
  members: 'people-outline',
  cycles: 'sync-outline',
  payments: 'card-outline',
  funds: 'wallet-outline',
  reports: 'bar-chart-outline',
  settings: 'settings-outline',
};

export default function AdminScreen({ user, onUserChange }) {
  const palette = useThemeColors();
  const { data, error, loading, reload } = useLoad(load);
  const [tab, setTab] = useState('overview');
  const Section = sections[tab];
  return (
    <Screen error={error} loading={loading} onRefresh={reload}>
      <View style={{ gap: 5 }}>
        <Title>Dashboard</Title>
        <Muted>Manage your Jangi community from one place.</Muted>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 20 }}>
        {Object.keys(sections).map((key) => {
          const selected = tab === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setTab(key)}
              style={{
                minHeight: 42,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 7,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: selected ? palette.ink : palette.line,
                backgroundColor: selected ? palette.ink : palette.surface,
                paddingHorizontal: 13,
              }}
            >
              <Ionicons name={sectionIcons[key]} size={16} color={selected ? palette.surface : palette.muted} />
              <Text style={{ color: selected ? palette.surface : palette.ink, fontSize: 13, fontWeight: '700' }}>
                {key[0].toUpperCase() + key.slice(1)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {data && <Section data={data} reload={reload} user={user} onUserChange={onUserChange} />}
    </Screen>
  );
}
